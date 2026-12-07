/* ============================================================================
 * qc-center-events.js — 数据质控中心 · 偏差事件与修正日志（window.QCC 之上的业务页）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案_001.docx》
 *   第二章（P01 列表 / P02 详情 / P03 新建弹窗 / P04 我的待办）
 *   第三章 3.1（修正提交表单内嵌在详情页，不跳页）
 *
 * 业务口径：
 *   · 事件状态机、处理时限、权限、Diff、时间线一律走 qc-center-shell.js，
 *     本文件只负责页面组装与交互编排，不重复实现组件。
 *   · 数据范围按角色收敛（方案 1.3）：
 *       审核人 / 管理员 → 全部
 *       责任人         → 仅分配给自己的（当前责任人由页面顶部下拉决定，原型阶段无登录态）
 *       发现人 / 录入人 → 仅自己录入的（种子数据里 createdBy 含「登记处」的即为县级录入）
 *   · 处理时限倒计时由 QCC.countdown() 计算：剩余 ≤2 小时黄色、已超时红色（方案 2.2）。
 *   · 修正记录只增不改：验证通过与不通过都会回写最后一条修正日志（QCC.transition 内处理）。
 *   · 派单闭环（定责 → 接单 → 转派）：
 *       责任人候选由壳层 QCC.recommendOwner 推荐（责任科室优先 → 同机构优先 → 在岗且在办最少）；
 *       选人弹窗同时给出每人的在办量与在岗状态，转派时不能选到当前责任人；
 *       待分配事件可勾选后批量指派，或按责任科室一键自动匹配；
 *       责任人自己走不了「转派」（那是审核人的权限），改为「申请转派」→ 审核人同意 / 驳回。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-events] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  var E = QCC.E;

  /* ---------------- 模块内状态 ---------------- */
  var PAGE_SIZE = 10;

  var LIST_F = {};                            /* 列表筛选，key 即控件 id */
  var LIST_PAGE = 1;
  var LIST_SORT = { key: 'createdAt', dir: 'desc' };
  var SELECTED = {};                          /* 列表勾选：eventId → true（仅无责任人的事件可勾选） */

  var p03 = null;                             /* 新建事件弹窗的临时表单状态 */
  var p03Modal = null;
  var pickModal = null;                       /* 人员选择弹窗句柄 */
  var pickCtx = null;                         /* 选人弹窗上下文，见 openPick */
  var trModal = null;                         /* 申请转派 / 驳回弹窗句柄 */
  var rbModal = null;                         /* 负载再平衡弹窗句柄 */
  var fixOpenFor = '';                        /* 当前展开修正表单的事件 id，一次只展开一个 */

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function downloadCsv(name, rows) {
    var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  function opBtn(label, action, arg, cls) {
    return '<button type="button" class="btn btn-sm ' + (cls || 'btn-ghost') +
      '" data-qcc="' + E(action) + '" data-arg="' + E(arg) + '">' + E(label) + '</button>';
  }

  function staffById(id) {
    return QCC.STAFF.filter(function (s) { return s.id === id; })[0] || null;
  }

  /* 下拉框读写统一走 value。
     注意：只设目标项 selected=true（浏览器会自动取消同级其他项），
     不要对同级显式写 selected=false——部分 DOM 实现会因此清空整个选择。 */
  function setSelect(sel, value) {
    if (!sel) return;
    value = value == null ? '' : String(value);
    var opts = Array.prototype.slice.call(sel.options || []);
    var hit = null;
    opts.forEach(function (o) { if (!hit && o.value === value) hit = o; });
    if (!hit && opts.length) hit = opts[0];
    if (hit) {
      hit.selected = true;
      hit.setAttribute('selected', 'selected');
    }
    try { sel.value = hit ? hit.value : ''; } catch (e) {}
  }
  function selectValue(sel) {
    if (!sel) return '';
    var opts = Array.prototype.slice.call(sel.options || []);
    var i;
    for (i = 0; i < opts.length; i++) {
      if (opts[i].selected || opts[i].hasAttribute('selected')) return opts[i].value;
    }
    if (typeof sel.value === 'string') return sel.value;
    return '';
  }

  /* 当前责任人：原型阶段用本地记录 + 下拉切换，默认第一位；真实环境应取登录账号。
     读写都走壳层，与待办页、顶栏铃铛共用同一份，不再各读一遍 localStorage。 */
  function currentOwnerId() { return QCC.currentOwnerId(); }
  function setCurrentOwner(id) { QCC.setCurrentOwnerId(id); }
  function currentOwner() {
    return staffById(currentOwnerId()) || QCC.STAFF[0];
  }
  function isMyEvent(e) {
    return !!e && e.ownerId === currentOwnerId();
  }

  /* ---------------- 人员状态标签 ----------------
     选人时每行都要带在办量与在岗状态：只看姓名和科室，
     审核人无从判断该派给谁，最后总是派给最熟的那一个。 */
  function loadHtml(load) {
    var lv = QCC.loadLevel(load.open);
    return '<span class="qce-load">在办 <b>' + load.open + '</b>' +
      (load.escalated ? ' · 已升级 <b class="qce-load-esc">' + load.escalated + '</b>' : '') + '</span>' +
      (lv.key !== 'ok' ? '<span class="qce-load-tag is-' + lv.key + '">' + lv.label + '</span>' : '');
  }
  function staffTags(s, ctx) {
    var html = '';
    if (ctx && ctx.rec && ctx.rec.staff && ctx.rec.staff.id === s.id) html += '<span class="qce-tag-rec">推荐</span>';
    if (ctx && ctx.currentId && s.id === ctx.currentId) html += '<span class="qce-tag-cur">当前责任人</span>';
    if (!QCC.isOnDuty(s)) html += '<span class="qce-tag-off">休假中</span>';
    if (ctx && ctx.dept && s.dept !== ctx.dept) html += '<span class="qce-tag-x">跨科室</span>';
    return html;
  }
  function staffMeta(s) {
    return E(s.dept + ' · ' + s.hospital + (s.title ? ' · ' + s.title : ''));
  }

  /* 无责任人且可指派的事件：待分配，或待分配超时后的「已升级 + 无责任人」 */
  function isAssignable(e) {
    return !!e && !e.ownerId && (e.status === '待分配' || e.status === '已升级');
  }
  /* 勾选集合：只保留当前仍可指派的，已派出去的自动剔除 */
  function selectedIds() {
    return Object.keys(SELECTED).filter(function (id) { return isAssignable(QCC.findEvent(id)); });
  }

  /* 专科画像数据（specialty-portrait.js 暴露），本模块加载时可能尚未定义，惰性取 */
  function records() {
    var list = window.tumorEvents;
    return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
  }
  function findRecord(recordId) {
    if (!recordId) return null;
    return records().filter(function (r) { return r.id === recordId; })[0] || null;
  }

  /* ---------------- 数据范围 ---------------- */
  /* createdBy 形如「发现人 · 登记处」/「管理员 · 某机构」：取「·」前一段比对角色简称。
     画像同步来的事件一并纳入：它们源于登记报告卡数据，录入方需要看得到自己数据上的问题。
     早先这类事件能否出现在发现人视图，取决于谁先打开页面触发了同步（创建人记成了那个账号），
     同一批数据换个入口结果就不一样，不是一条规则。 */
  function isReporterAuthored(e) {
    if (e.sourceModule === 'specialty-portrait') return true;
    var label = String(e.createdBy || '');
    var head = label.split('·')[0].trim();
    return head === '发现人' || head === '录入人' || label.indexOf('县级') >= 0;
  }

  function scopedEvents() {
    var list = QCC.db.events.slice();
    if (QCC.can('event.viewAll')) return list;           /* 审核人 / 管理员 */
    if (QCC.role() === 'owner') {                        /* 责任人只看自己的 */
      return list.filter(function (e) { return isMyEvent(e); });
    }
    /* 发现人 / 录入人：只看县级录入来源的事件。
       判定口径是「创建人标签的角色前缀」而不是机构名——机构名里也可能出现「登记处」，
       按机构名匹配会把管理员建的事件误放进发现人视图。 */
    return list.filter(function (e) { return isReporterAuthored(e); });
  }

  function filteredEvents() {
    var list = scopedEvents();
    var st = LIST_F.evfStatus || [];
    if (st.length) list = list.filter(function (e) { return st.indexOf(e.status) >= 0; });
    if (LIST_F.evfSev) list = list.filter(function (e) { return e.severity === LIST_F.evfSev; });
    if (LIST_F.evfDept) list = list.filter(function (e) { return e.dept === LIST_F.evfDept; });
    if (LIST_F.evfOwner) list = list.filter(function (e) { return e.ownerId === LIST_F.evfOwner; });
    if (LIST_F.evfFrom) list = list.filter(function (e) { return String(e.createdAt).slice(0, 10) >= LIST_F.evfFrom; });
    if (LIST_F.evfTo) list = list.filter(function (e) { return String(e.createdAt).slice(0, 10) <= LIST_F.evfTo; });

    var key = LIST_SORT.key, dir = LIST_SORT.dir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var va, vb;
      if (key === 'id') {
        va = String(a.id || ''); vb = String(b.id || '');
      } else if (key === 'severity') {
        va = (QCC.SEVERITY_META[a.severity] || {}).order || 0;
        vb = (QCC.SEVERITY_META[b.severity] || {}).order || 0;
      } else if (key === 'dueAt') {
        va = String(a.dueAt || ''); vb = String(b.dueAt || '');
      } else {
        va = String(a.createdAt || ''); vb = String(b.createdAt || '');
      }
      if (va === vb) return 0;
      return va > vb ? dir : -dir;
    });
    /* 第一关键字是患者：同一患者的多条问题挨在一起，首页才能看到多个人 */
    list.sort(function (a, b) {
      var pa = patientKeyOf(a), pb = patientKeyOf(b);
      if (pa === pb) return 0;
      return pa > pb ? 1 : -1;
    });
    return list;
  }

  /* ============================================================================
   * P01 偏差事件列表页
   * ========================================================================== */

  /* 责任人的数据范围依赖「当前责任人」，因此头部要给出可见的切换入口 */
  function ownerPicker(label) {
    return '<select class="qcc-rolebar" onchange="QCC.evOwnerSwitch(this.value)" title="原型演示：切换当前责任人">' +
      QCC.STAFF.map(function (s) {
        var text = label ? label + ' · ' + s.name : s.name + '（' + s.dept + '）';
        return '<option value="' + E(s.id) + '"' + (s.id === currentOwnerId() ? ' selected' : '') + '>' +
          E(text) + '</option>';
      }).join('') + '</select>';
  }

  function listFilters() {
    return QCC.filterBar([
      {
        id: 'evfStatus', label: '状态', type: 'multi', options: QCC.STATUSES,
        value: LIST_F.evfStatus || [], onchange: 'QCC.evFilter(this)'
      },
      {
        id: 'evfSev', label: '严重程度', type: 'select', options: QCC.SEVERITIES,
        value: LIST_F.evfSev, onchange: 'QCC.evFilter(this)'
      },
      {
        id: 'evfDept', label: '科室', type: 'select', options: QCC.DEPTS,
        value: LIST_F.evfDept, onchange: 'QCC.evFilter(this)'
      },
      {
        id: 'evfOwner', label: '责任人', type: 'select',
        options: QCC.STAFF.map(function (s) { return { value: s.id, label: s.name }; }),
        value: LIST_F.evfOwner, onchange: 'QCC.evFilter(this)'
      },
      {
        id: 'evfFrom', label: '创建起始日', type: 'date',
        value: LIST_F.evfFrom, onchange: 'QCC.evFilter(this)'
      },
      {
        id: 'evfTo', label: '创建截止日', type: 'date',
        value: LIST_F.evfTo, onchange: 'QCC.evFilter(this)'
      }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evFilterReset">重置筛选</button>'
    });
  }

  function sortTh(label, key) {
    var mark = LIST_SORT.key === key ? (LIST_SORT.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="qce-th-sort" data-qcc="evSort" data-arg="' + E(key) + '">' + E(label) + mark + '</th>';
  }

  function ownerCell(e) {
    if (!e.ownerId) return '<span class="badge badge-muted">待分配</span>';
    return '<span class="qce-owner"><span class="qce-avatar">' + E(String(e.ownerName || '').slice(0, 1)) + '</span>' +
      E(e.ownerName || e.ownerId) + '</span>';
  }

  /* 同一患者的问题按人聚在一起：画像接入后，一位患者往往一次命中 5–10 条
     （缺年龄、缺分期、缺随访…），若只按创建时间排，首页会被同一个人占满，
    看不到「全队列有哪些人待处理」。排序时把患者作为第一关键字。 */
  function patientKeyOf(e) {
    var ref = e.recordRef || {};
    return String(ref.cardNo || ref.patient || ref.recordId || '') || '~';
  }

  /* 时限列：未闭环看倒计时，已闭环看实际用时。
     「已验证 + 已超时 199 小时」这种红字会让人以为还要处理，实际早已结束。 */
  function dueCell(e) {
    if (e.status === '已验证' || e.status === '关闭') {
      var start = QCC.parseTime(e.createdAt);
      var doneAt = '';
      if (e.status === '关闭') {
        var closeLog = (e.timeline || []).filter(function (t) { return t.type === '关闭'; })[0];
        doneAt = closeLog ? closeLog.t : '';
      } else {
        var verLog = (e.timeline || []).filter(function (t) { return t.type === '验证通过'; }).slice(-1)[0];
        doneAt = verLog ? verLog.t : '';
      }
      var end = doneAt ? (QCC.parseTime(doneAt) || new Date()) : new Date();
      var hours = Math.max(0, Math.round((end - start) / 3600000));
      return '<span class="qcc-cd-done">用时 ' + hours + ' 小时</span>';
    }
    var cd = QCC.countdown(e.dueAt);
    return '<span class="' + cd.cls + '">' + E(cd.text) + '</span>';
  }

  /* 摘要前的来源标签：分派依据与绩效归因都按来源看，不能只靠摘要文字猜。 */
  function laneTag(e) {
    var map = { missing: ['缺失', 'qce-lane-missing'], abnormal: ['异常', 'qce-lane-abnormal'], verify: ['核验', 'qce-lane-verify'] };
    var m = map[e.sourceLane];
    if (!m) return '';
    return '<span class="qce-lane ' + m[1] + '">' + m[0] + '</span>';
  }

  /* 勾选列：只有审核人 / 管理员可见，且只有「无责任人」的行能勾——批量操作只做批量指派 */
  function checkCell(e) {
    if (!QCC.can('event.assign') || !isAssignable(e)) return '<td class="qce-td-check"></td>';
    return '<td class="qce-td-check"><input type="checkbox"' + (SELECTED[e.id] ? ' checked' : '') +
      ' onchange="QCC.evCheck(\'' + E(e.id) + '\', this.checked)" aria-label="选择事件 ' + E(e.id) + '"></td>';
  }

  function listRow(e) {
    var canAssign = isAssignable(e) && QCC.can('event.assign');
    var canReassign = !!e.ownerId && (e.status === '处理中' || e.status === '已升级') && QCC.can('event.assign');
    return '<tr class="' + (e.status === '已升级' ? 'qcc-row-high' : '') + (SELECTED[e.id] ? ' is-selected' : '') + '">' +
      checkCell(e) +
      '<td><a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="evOpen" data-arg="' + E(e.id) + '">' + E(e.id) + '</a></td>' +
      '<td class="qce-td-sum" title="' + E(e.summary) + '">' + laneTag(e) + E(e.summary) + '</td>' +
      '<td><div class="qce-dept">' + E(e.dept || '—') + '</div></td>' +
      '<td>' + QCC.sevBadge(e.severity) + '</td>' +
      '<td>' + ownerCell(e) + '</td>' +
      '<td>' + QCC.statusBadge(e.status) + '</td>' +
      '<td class="qcc-nowrap">' + dueCell(e) + '</td>' +
      '<td class="qcc-nowrap qcc-mono qce-sub">' + E(e.createdAt) + '</td>' +
      '<td class="qcc-nowrap">' + opBtn('查看', 'evOpen', e.id) +
        (canAssign ? ' ' + opBtn('快速分配', 'evQuickAssign', e.id, 'btn-primary') : '') +
        (canReassign ? ' ' + opBtn('转派', 'evReassign', e.id) : '') + '</td>' +
      '</tr>';
  }

  function pagination(total) {
    var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (LIST_PAGE > pages) LIST_PAGE = pages;
    var nums = '';
    for (var i = 1; i <= pages; i++) {
      nums += '<button type="button" class="' + (i === LIST_PAGE ? 'is-active' : '') +
        '" data-qcc="evPage" data-arg="' + i + '">' + i + '</button>';
    }
    return '<div class="void-pagination qce-pagination">' +
      '<span class="void-pagination-info">共 ' + total + ' 条记录，第 ' + LIST_PAGE + '/' + pages + ' 页</span>' +
      '<div class="void-pagination-controls">' +
        '<button type="button" data-qcc="evPage" data-arg="1"' + (LIST_PAGE === 1 ? ' disabled' : '') + '>首页</button>' +
        '<button type="button" data-qcc="evPage" data-arg="' + (LIST_PAGE - 1) + '"' + (LIST_PAGE === 1 ? ' disabled' : '') + '>‹</button>' +
        nums +
        '<button type="button" data-qcc="evPage" data-arg="' + (LIST_PAGE + 1) + '"' + (LIST_PAGE >= pages ? ' disabled' : '') + '>›</button>' +
        '<button type="button" data-qcc="evPage" data-arg="' + pages + '"' + (LIST_PAGE >= pages ? ' disabled' : '') + '>尾页</button>' +
      '</div></div>';
  }

  /* ---------------- 派单：提示条 / 勾选条 ---------------- */

  /* 无责任人的事件（当前角色可见范围内） */
  function unassignedEvents() {
    return scopedEvents().filter(isAssignable);
  }
  function unassignedIds() {
    return unassignedEvents().map(function (e) { return e.id; });
  }

  /* 休假人员名下还压着在办事件：没有交接就休了假，这些事件只能等到超时升级 */
  function dutyStuckText() {
    var stuck = 0, names = [];
    QCC.STAFF.forEach(function (s) {
      if (QCC.isOnDuty(s)) return;
      var n = QCC.openEventsOf(s.id).length;
      if (!n) return;
      stuck += n;
      names.push(s.name + ' ' + n + ' 条');
    });
    return stuck ? '休假人员名下在办 ' + stuck + ' 条（' + names.join('、') + '），需交接' : '';
  }
  /* 休假到期：填了预计返岗日期、日期已过、还没恢复在岗。不自动恢复，只提醒人确认 */
  function leaveDueText() {
    var due = QCC.leaveDue ? QCC.leaveDue() : [];
    if (!due.length) return '';
    return due.length === 1
      ? due[0].staff.name + ' 的休假已到期（预计 ' + due[0].until.slice(5) + ' 返岗），请确认是否恢复在岗'
      : due.length + ' 人休假已到期（' + due.map(function (d) { return d.staff.name; }).join('、') + '），请确认是否恢复在岗';
  }
  /* 标记休假时可选填的返岗日期 */
  function leaveUntilInput() {
    return '<div class="form-group qcc-field" data-field="evLeaveUntil"><label for="evLeaveUntil">预计返岗日期（可选）</label>' +
      '<input type="date" id="evLeaveUntil" min="' + QCC.today() + '">' +
      '<div class="qcc-hint">到期仍未恢复在岗时，派单条与「人员与在岗」会提醒确认；不填则不提醒。</div></div>';
  }
  function leaveUntilValue() { return (el('evLeaveUntil') && el('evLeaveUntil').value) || ''; }
  /* 返岗日期不能早于今天；不合法时提示并返回 false */
  function leaveUntilValid() {
    var until = leaveUntilValue();
    if (until && until < QCC.today()) { QCC.toast('预计返岗日期不能早于今天', 'error'); return false; }
    return true;
  }

  /* 派单提示条：审核人进列表第一眼要知道「还有多少没派出去、卡在哪」，
     这些数原先要靠状态筛选一条条点出来。 */
  function dispatchBar() {
    if (!QCC.can('event.assign')) return '';
    var un = unassignedEvents();
    var moves = QCC.rebalancePlan().length;
    var rebalanceBtn = '<button type="button" class="btn btn-sm ' + (moves ? 'btn-primary' : 'btn-ghost') +
      '" data-qcc="evRebalance">负载再平衡' + (moves ? '（建议调整 ' + moves + ' 条）' : '') + '</button>';
    /* 在岗状态在这里改：人休没休假直接决定「能不能派给他」，入口要挨着派单动作 */
    var staffBtn = '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evStaff">人员与在岗</button>';
    var stuck = dutyStuckText();
    var stuckHtml = stuck ? '<span class="qcc-src-warn is-danger">' + E(stuck) + '</span>' : '';
    var leaveDueHtml = leaveDueText() ? '<span class="qcc-src-warn is-danger">' + E(leaveDueText()) + '</span>' : '';
    if (!un.length) {
      /* 没有待指派的事件时这条也不能整个消失：「负载再平衡」与待指派无关，
         事件全部派完之后它仍要可达。 */
      return '<div class="qcc-src-bar qce-dispatch is-clear">' +
        '<span class="qcc-src-label">派单</span>' +
        '<span>当前没有待指派的事件</span>' + stuckHtml + leaveDueHtml +
        '<span class="qce-dispatch-ops">' + rebalanceBtn + staffBtn + '</span></div>';
    }
    var overdue = un.filter(function (e) { return e.status === '已升级'; }).length;
    var noStaff = un.filter(function (e) {
      return !QCC.STAFF.some(function (s) { return s.dept === e.dept && QCC.isOnDuty(s); });
    }).length;
    /* 过载：责任科室的人都到了负荷预警线。照常推荐最空的那个，但要让人看见 */
    var over = QCC.overloadedDepts(un);
    var overCount = over.reduce(function (a, o) { return a + o.count; }, 0);
    var sel = selectedIds().length;
    return '<div class="qcc-src-bar qce-dispatch">' +
      '<span class="qcc-src-label">待指派</span>' +
      '<span><b>' + un.length + '</b> 条事件尚无责任人</span>' +
      (overdue ? '<span class="qcc-src-warn">已超时未指派 ' + overdue + ' 条</span>' : '') +
      (noStaff ? '<span class="qcc-src-warn is-danger">' + noStaff + ' 条责任科室无在岗人员</span>' : '') +
      (overCount ? '<span class="qcc-src-warn" title="' + E(over.map(function (o) { return o.dept + '：在岗人员在办均 ≥ ' + o.minLoad; }).join('；')) + '">' +
        overCount + ' 条的责任科室已全员过载</span>' : '') +
      stuckHtml + leaveDueHtml +
      '<span class="qce-dispatch-ops">' +
        '<button type="button" class="btn btn-primary btn-sm" data-qcc="evAutoDispatch">智能派单</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="qceBatchBtn" data-qcc="evBatchAssign"' +
          (sel ? '' : ' disabled') + '>批量分配' + (sel ? '（已选 ' + sel + '）' : '（先勾选）') + '</button>' +
        rebalanceBtn + staffBtn +
      '</span></div>';
  }

  function selectionBar() {
    var ids = selectedIds();
    if (!ids.length) return '';
    var depts = {};
    ids.forEach(function (id) {
      var e = QCC.findEvent(id);
      if (e) depts[e.dept || '—'] = (depts[e.dept || '—'] || 0) + 1;
    });
    var keys = Object.keys(depts);
    var deptText = keys.length === 1
      ? '，责任科室：' + keys[0]
      : '，分属 ' + keys.length + ' 个责任科室（' + keys.map(function (k) { return k + ' ' + depts[k]; }).join('、') + '）';
    return '<div class="qce-selbar" id="qceSelBar">' +
      '<span>已选 <b>' + ids.length + '</b> 条' + E(deptText) + '</span>' +
      '<span class="qcc-muted">可统一指定给一人，或按责任科室自动匹配</span>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qcc="evBatchAssign">批量分配</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evCheckClear">清空勾选</button>' +
      '</div>';
  }

  /* 勾选变化只刷新勾选条与相关按钮，不整页重渲染——
     整页重渲染会把列表滚回顶部，跨页勾选时每勾一条就得重新找位置。 */
  function syncSelectionUi() {
    var bar = el('qceSelBar');
    var html = selectionBar();
    if (bar) {
      if (html) bar.outerHTML = html;
      else bar.parentNode.removeChild(bar);
    } else if (html) {
      var anchor = document.querySelector('.qcc-page .table-wrap');
      if (anchor && anchor.parentNode) anchor.insertAdjacentHTML('beforebegin', html);
    }
    var n = selectedIds().length;
    var btn = el('qceBatchBtn');
    if (btn) {
      btn.disabled = !n;
      btn.textContent = '批量分配' + (n ? '（已选 ' + n + '）' : '（先勾选）');
    }
    var all = el('qceCheckAll');
    if (all) {
      var pageIds = pageCheckableIds();
      all.checked = pageIds.length > 0 && pageIds.every(function (id) { return !!SELECTED[id]; });
      all.indeterminate = !all.checked && pageIds.some(function (id) { return !!SELECTED[id]; });
    }
  }
  function pageCheckableIds() {
    var start = (LIST_PAGE - 1) * PAGE_SIZE;
    return filteredEvents().slice(start, start + PAGE_SIZE).filter(isAssignable).map(function (e) { return e.id; });
  }

  function renderEvents() {
    QCC.reload();

    var list = filteredEvents();
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (LIST_PAGE > pages) LIST_PAGE = pages;
    var start = (LIST_PAGE - 1) * PAGE_SIZE;
    var rows = list.slice(start, start + PAGE_SIZE).map(listRow).join('');
    var canAssign = QCC.can('event.assign');
    var pageIds = pageCheckableIds();
    var allChecked = pageIds.length > 0 && pageIds.every(function (id) { return !!SELECTED[id]; });

    var actions = '';
    if (QCC.can('event.create')) {
      actions += '<button type="button" class="btn btn-primary btn-sm" data-qcc="evNew">新建事件</button>';
    }
    actions += '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evExport">导出</button>';
    /* 来源同步入口：事件不是凭空来的，页面要能说清「从专科画像拉了什么、什么时候拉的」 */
    if (QCC.sources && typeof QCC.sources.sync === 'function') {
      actions += '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evSyncSource">同步画像问题</button>';
    }
    if (QCC.role() === 'owner') actions += ownerPicker('当前责任人');

    var body = (QCC.sources ? sourceStatusBar() : '') + dispatchBar() + listFilters() + selectionBar() +
      (rows
        ? '<div class="table-wrap"><table class="data-table qce-table"><thead><tr>' +
            (canAssign
              ? '<th class="qce-td-check"><input type="checkbox" id="qceCheckAll"' + (allChecked ? ' checked' : '') +
                ' onchange="QCC.evCheckAll(this.checked)" aria-label="全选本页可指派事件"></th>'
              : '<th class="qce-td-check"></th>') +
            '<th class="qce-th-sort" data-qcc="evSort" data-arg="id">事件编号</th>' +
            '<th>描述摘要</th><th>责任科室</th>' + sortTh('严重程度', 'severity') +
            '<th>责任人</th><th>状态</th>' + sortTh('处理时限', 'dueAt') + sortTh('创建时间', 'createdAt') +
            '<th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          pagination(list.length)
        : QCC.empty('当前筛选条件下没有偏差事件'));

    return QCC.page({
      id: 'qcc-events',
      title: '偏差事件',
      sub: '登记、随访、病理等环节发现的字段级偏差，按严重程度分级并限时闭环。' +
        (QCC.can('event.viewAll') ? '' : '当前角色仅显示与我相关的事件。'),
      actions: actions,
      body: body
    });
  }

  /* ============================================================================
   * P02 事件详情页
   * ========================================================================== */

  function kv(label, valueHtml) {
    return '<div class="qce-kv"><span class="qce-kv-l">' + E(label) + '</span>' +
      '<span class="qce-kv-v">' + valueHtml + '</span></div>';
  }

  /* 来源状态条：列表页顶部一行，说明这批事件的来源与最近同步时间。
     没有这一行，用户会以为事件是手工录入的，闭环也就断在了第一环。 */
  function sourceStatusBar() {
    var last = QCC.sources.lastSync ? QCC.sources.lastSync() : '';
    var fromPortrait = QCC.db.events.filter(function (e) {
      return e.sourceModule === 'specialty-portrait';
    }).length;
    var fixed = QCC.db.events.filter(function (e) {
      return e.sourceModule === 'specialty-portrait' && e.sourceFixed;
    }).length;
    return '<div class="qcc-src-bar">' +
      '<span class="qcc-src-label">来源</span>' +
      '<span>专科画像 · 字段缺失 / 内置异常规则 / 采集核验规则</span>' +
      '<span class="qcc-src-sep">｜</span>' +
      '<span>已接入 <b>' + fromPortrait + '</b> 条</span>' +
      (fixed ? '<span class="qcc-src-warn">画像中已修复 ' + fixed + ' 条，待验证</span>' : '') +
      '<span class="qcc-src-sep">｜</span>' +
      '<span class="qcc-muted">最近同步 ' + E(last || '—') + '</span>' +
      '</div>';
  }

  /* 来源状态：事件来自专科画像时，实时回查画像里该问题还在不在。
     这一行是闭环的关键证据——审核人据此判断能不能验证通过，
     责任人据此确认自己改的是不是同一处数据。 */
  function sourceStateRow(e, ref) {
    var S = QCC.sources;
    if (!S || !S.isPortraitEvent(e)) return '';
    var st = S.sourceState(e);
    var badgeHtml = !st ? '<span class="badge badge-muted">无法回查</span>'
      : st.stillThere
        ? '<span class="badge badge-danger">画像中仍存在</span>'
        : '<span class="badge badge-success">画像中已修复</span>';
    var open = ref && ref.recordId
      ? ' <a href="javascript:void(0)" class="qcc-op-link" data-qcc="evOpenOrigin" data-arg="' + E(e.id) + '">查看原始数据</a>'
      : '';
    return kv('画像源状态', badgeHtml + open);
  }

  /* 谁可以提交修正（方案 2.3）：
       处理中 → 仅责任人本人接单处理；
       已升级 → 责任人本人，或上级（审核人 / 管理员）代处理。 */
  /* 提交修正的资格：只有「责任人本人」或「管理员」能改数据。
     先前的分支让「已升级 + 审核人」也能提交修正，等于审核人替责任人改数据，
     与方案 2.3 的状态-按钮映射不符，已去掉。 */
  function canSubmitFix(e) {
    if (!e || (e.status !== '处理中' && e.status !== '已升级')) return false;
    if (QCC.role() === 'admin') return true;
    if (QCC.role() === 'owner' && isMyEvent(e)) return true;
    return false;
  }

  /* 责任人下拉：详情页里随时可切换「当前以谁的身份在看」。
     没有它，默认角色（发现人）打开详情只能看到「无可执行操作」，
     用户会以为页面不能处理——权限是对的，但入口不该藏起来。 */
  function ownerSwitchInline() {
    return '<select class="qcc-rolebar" onchange="QCC.evOwnerSwitch(this.value)" title="原型演示：切换当前责任人">' +
      QCC.STAFF.map(function (s) {
        return '<option value="' + E(s.id) + '"' + (s.id === currentOwnerId() ? ' selected' : '') + '>' +
          E('责任人 · ' + s.name + '（' + s.dept + '）') + '</option>';
      }).join('') + '</select>';
  }

  /* ---------------- 详情页：流转指引 / 责任人 / 转派申请 ---------------- */

  /* 流转指引：五个状态排成一行，标出当前走到哪、下一步由谁做什么。
     没有它，责任人要点开时间线才知道「现在是不是轮到我」。 */
  var FLOW = [
    { st: '待分配', who: '审核人指派' },
    { st: '处理中', who: '责任人修正' },
    { st: '已修正', who: '审核人验证' },
    { st: '已验证', who: '管理员关闭' },
    { st: '关闭', who: '闭环归档' }
  ];
  function flowStepper(e) {
    /* 「已升级」不是独立环节：有责任人的是处理中超时，没有责任人的是待分配超时，
       后者仍卡在「待分配」——标成「处理中」会让人以为已经有责任人在处理。 */
    var cur = e.status === '已升级' ? (e.ownerId ? '处理中' : '待分配') : e.status;
    var idx = -1;
    FLOW.forEach(function (f, i) { if (f.st === cur) idx = i; });
    var steps = FLOW.map(function (f, i) {
      var cls = i < idx ? ' is-done' : (i === idx ? ' is-current' : '');
      var mark = i < idx ? '✓' : (i === idx && e.status === '已升级' ? '!' : String(i + 1));
      return '<div class="qce-flow-step' + cls + '">' +
        '<span class="qce-flow-dot">' + mark + '</span>' +
        '<span class="qce-flow-name">' + E(f.st) + '</span>' +
        '<span class="qce-flow-who">' + E(f.who) + '</span></div>';
    }).join('<span class="qce-flow-arrow">→</span>');
    /* 指引说的是「本环节该谁做」，而不是下一环节是谁：
       待分配的事件在审核人指派之前，责任人什么都做不了，写「下一步：责任人修正」是在误导。 */
    var next = '';
    if (idx === FLOW.length - 1) {
      next = '事件已闭环，全程只读';
    } else if (idx >= 0) {
      next = '本环节由 ' + FLOW[idx].who + (e.ownerId && idx === 1 ? '（' + e.ownerName + '）' : '');
    }
    return '<div class="qce-flow' + (e.status === '已升级' ? ' is-escalated' : '') + '">' +
      '<div class="qce-flow-steps">' + steps + '</div>' +
      '<div class="qce-flow-next">' +
        (e.status === '已升级' ? '<span class="qcc-cd-over">已超时升级</span> · ' : '') + E(next) +
      '</div></div>';
  }

  /* 责任人取值：姓名 + 科室 / 机构 / 岗位 + 在办量；未指派时说明责任科室以及有没有人可派 */
  function ownerValueHtml(e) {
    if (!e.ownerId) {
      var hasStaff = QCC.STAFF.some(function (s) { return s.dept === e.dept && QCC.isOnDuty(s); });
      return '<span class="badge badge-neutral">待分配</span>' +
        '<span class="qcc-muted"> 责任科室：' + E(e.dept || '—') + '</span>' +
        (e.dept && !hasStaff ? '<div class="qce-warn-inline">该科室无在岗人员，需跨科室指定</div>' : '');
    }
    var s = staffById(e.ownerId) || { name: e.ownerName, dept: e.dept };
    var l = QCC.loadOf(e.ownerId);
    return '<div class="qce-owner-line"><span class="qce-owner"><span class="qce-avatar">' +
      E(String(s.name || e.ownerName || '').slice(0, 1)) + '</span><b>' + E(s.name || e.ownerName) + '</b></span>' +
      staffTags(s, null) + '</div>' +
      '<div class="qcc-muted">' + E(staffMeta(s) || '') + '</div>' +
      '<div class="qce-owner-load">' + loadHtml(l) + '</div>';
  }

  /* 未指派提示：把系统推荐直接写出来，审核人不必再点开选人弹窗才知道该派谁 */
  function unassignedAlert(e) {
    if (!isAssignable(e)) return '';
    var rec = QCC.recommendOwner({ dept: e.dept, hospital: e.hospital });
    var txt = '该事件尚无责任人' + (e.status === '已升级' ? '，且已超过待分配时限' : '') +
      '。责任科室「' + (e.dept || '—') + '」';
    if (rec) {
      txt += '，系统推荐 ' + rec.staff.name + '（' + rec.staff.dept + '，在办 ' + QCC.loadOf(rec.staff.id).open + '）' +
        (rec.crossDept ? '：' + rec.reason + '，指定后责任科室将同步变更'
          : rec.byReviewer ? '：' + rec.reason : '');
    } else {
      txt += '，暂无可推荐人员，需人工指定';
    }
    if (!QCC.can('event.assign')) txt += '。等待审核人或管理员分配';
    return QCC.alert(txt, 'info');
  }

  /* 转派申请卡片：责任人提出 → 审核人同意 / 驳回，全过程留在详情页里 */
  var TRANSFER_STATUS = { approved: '已通过', rejected: '已驳回', cancelled: '已撤回', superseded: '已失效' };
  function trRow(label, valueHtml) {
    return '<div class="qce-tr-row"><span class="qce-kv-l">' + E(label) + '</span><span class="qce-tr-v">' + valueHtml + '</span></div>';
  }
  function transferCard(e) {
    var t = e.transfer;
    if (!t) return '';
    var isMine = QCC.role() === 'owner' && isMyEvent(e);
    var canResolve = QCC.can('event.assign');
    var pending = t.status === 'pending';
    var head = '转派申请' + (pending ? '（待处理）' : '（' + (TRANSFER_STATUS[t.status] || t.status) + '）');
    var body = trRow('申请转给', E(t.toName || '未指定，由审核人安排')) +
      trRow('申请理由', E((t.category ? t.category + '：' : '') + t.reason)) +
      trRow('申请人 / 时间', E(t.by + ' · ' + t.at));
    var foot = '';
    if (pending) {
      if (isMine) {
        foot = '<span class="qcc-muted">等待审核人处理，期间事件仍由你负责</span>' +
          opBtn('撤回申请', 'evTransferCancel', e.id);
      }
      if (canResolve) {
        foot = '<span class="qcc-muted">请核对申请理由后决定接收人</span>' +
          opBtn('同意并转派', 'evTransferApprove', e.id, 'btn-primary') +
          opBtn('驳回申请', 'evTransferReject', e.id, 'btn-danger');
      }
    } else {
      var result = t.status === 'approved' ? '已转派给 ' + (t.finalToName || t.toName || '—')
        : t.status === 'rejected' ? '驳回原因：' + (t.rejectNote || '—')
        : t.status === 'cancelled' ? '申请人主动撤回'
        : '事件已由其他途径流转，本申请自动失效';
      body += trRow('处理结果', E(result));
      if (t.resolvedBy) body += trRow('处理人 / 时间', E(t.resolvedBy + ' · ' + t.resolvedAt));
    }
    return '<div class="panel qce-transfer is-' + E(t.status) + '"><div class="panel-header"><span>' + E(head) + '</span>' +
      '<span class="qce-tr-foot">' + foot + '</span></div><div class="panel-body">' + body + '</div></div>';
  }

  /* 审核侧环节的时限提示：事件停在审核人 / 管理员手里时，写明该环节的时限到哪、是否已超。
     只给能办这个环节的身份看；待指派由下面的未指派提示覆盖，不重复。 */
  var STAGE_WAIT = { verify: '修正已提交，等待验证', close: '已验证，等待关闭', transfer: '转派申请待处理', extend: '延期申请待审批' };
  function stageAlert(e) {
    var st = QCC.stageOf(e);
    if (!st || st.kind === 'assign' || !QCC.canHandleStage(st)) return '';
    var cd = QCC.countdown(st.dueAt);
    if (cd.cls === 'qcc-cd-over') {
      return QCC.alert(STAGE_WAIT[st.kind] + '：已超过' + st.label + '时限（' + cd.text + '），请尽快处理。', 'danger');
    }
    var extra = st.kind === 'extend' ? '；审批时限内超过原处理时限暂不升级，逾期未批则照常升级'
      : st.kind === 'transfer' ? '；申请期间事件仍由 ' + (e.ownerName || '责任人') + ' 负责' : '';
    return QCC.alert(STAGE_WAIT[st.kind] + '：' + st.label + '时限至 ' + st.dueAt + '（' + cd.text + '）' + extra + '。', 'info');
  }

  function detailActionBar(e) {
    if (e.status === '关闭') return '<span class="qcc-muted">事件已关闭，只读</span>';
    var role = QCC.role();
    var btns = [];
    var unassigned = isAssignable(e);
    var hasPendingTransfer = !!(e.transfer && e.transfer.status === 'pending');

    if (unassigned) {
      /* 「已升级 + 无责任人」是待分配超时后的形态，同样走指定责任人 */
      if (QCC.can('event.assign')) btns.push(opBtn('指定责任人', 'evAssign', e.id, 'btn-primary'));
    } else if (e.status === '处理中' || e.status === '已升级') {
      if (canSubmitFix(e)) btns.push(opBtn('提交修正', 'evFixToggle', e.id, 'btn-primary'));
      /* 责任人自己走不了「转派」（那是审核人的权限），给他一条申请路径 */
      if (role === 'owner' && isMyEvent(e) && !hasPendingTransfer) {
        btns.push(opBtn('申请转派', 'evTransferNew', e.id));
      }
      /* 时限内办不完：申请延期，由审核人定 */
      if (canRequestExtend(e)) btns.push(opBtn('申请延期', 'evExtendNew', e.id));
      if (QCC.can('event.assign')) btns.push(opBtn('转派', 'evReassign', e.id));
      if (e.status === '处理中' && QCC.can('event.escalate')) btns.push(opBtn('手动升级', 'evEscalate', e.id));
    } else if (e.status === '已修正' && QCC.can('event.verify')) {
      btns.push(opBtn('验证通过', 'evVerifyPass', e.id, 'btn-primary'));
      btns.push(opBtn('验证不通过', 'evVerifyFail', e.id, 'btn-danger'));
    } else if (e.status === '已验证' && QCC.can('event.close')) {
      /* 关闭仅管理员（方案 2.3）；QCC.can('event.close') 只在 admin 的 * 权限下成立 */
      btns.push(opBtn('关闭事件', 'evClose', e.id, 'btn-primary'));
    }

    if (!btns.length) {
      /* 没权限时不要只说「无可执行操作」：说明为什么、以及怎么切到能处理的身份 */
      var why = unassigned
        ? '事件尚未指定责任人，等待审核人或管理员分配'
        : (e.status === '已修正'
          ? '等待审核人验证修正结果'
          : (e.status === '已验证' ? '等待管理员关闭事件'
            : (role === 'owner' && e.ownerId
              ? '该事件的责任人是 ' + e.ownerName + '，不是当前身份'
              : '需以责任人或管理员身份处理')));
      return '<span class="qcc-muted">' + E('当前角色（' + (QCC.ROLES[role] || {}).short + '）：' + why) + '</span>' +
        ' ' + ownerSwitchInline();
    }
    /* 责任人角色下有按钮时也要能换人：否则看别人名下的事件只能退回列表页去切身份 */
    return btns.join(' ') + (role === 'owner' ? ' ' + ownerSwitchInline() : '');
  }

  function correctionCard(c) {
    var flag = c.result === '通过' ? 'badge-success' : (c.result === '不通过' ? 'badge-danger' : 'badge-neutral');
    return '<div class="qce-correction">' +
      '<div class="qce-cx-head"><span class="qcc-mono qcc-muted">' + E(c.id) + '</span>' +
        QCC.badge(c.result || '待验证', flag) + '</div>' +
      '<div class="qce-cx-diff">' + QCC.diffValue(c.before, c.after) + '</div>' +
      '<div class="qce-cx-reason">原因：' + E(c.reason || '—') + '</div>' +
      (c.attachment ? '<div class="qce-cx-meta">附件：' + E(c.attachment) + '</div>' : '') +
      (c.rejectReason ? '<div class="qce-cx-reject">驳回原因：' + E(c.rejectReason) + '</div>' : '') +
      '<div class="qce-cx-meta">提交人：' + E(c.by) + ' · ' + E(c.at) +
        (c.verifier ? ' ｜ 验证人：' + E(c.verifier) + ' · ' + E(c.verifiedAt) : '') + '</div>' +
      '</div>';
  }

  /* 修正前数据的取值口径：以关联记录当前的字段快照作为「修正前」，取不到记录时退回患者/报告卡 */
  function recordSnapshot(e) {
    var rec = findRecord(e.recordRef && e.recordRef.recordId);
    if (rec) {
      return '患者：' + (rec.patient || '—') +
        '；病理：' + (rec.path || '—') +
        '；分级：' + (rec.grade || '—') +
        '；分期：' + (rec.stage || '—');
    }
    var ref = e.recordRef || {};
    return '患者：' + (ref.patient || '—') + '；报告卡：' + (ref.cardNo || '—');
  }

  function fixForm(e) {
    /* 缺失字段类：目标是「把画像里空的那个字段补上」，所以表单要明确
       补哪个字段、该字段取值怎么填（有字典就给下拉），而不是让责任人猜。 */
    var meta = null;
    if (e.sourceLane === 'missing' && e.sourceRule && window.SP_QC_API && window.SP_QC_API.fieldMeta) {
      meta = window.SP_QC_API.fieldMeta(e.sourceRule);
    }

    /* 「治疗方式（六类）」是六个模式位的合并项，没有单一取值可填。
       早期这里给了个普通输入框，提交必然失败（画像拒绝非对象值），
       等于这条路一开始就走不通。改成六行逐选：每类「有 / 明确无」。 */
    if (e.sourceLane === 'missing' && e.sourceRule === '__modes') {
      var modes = ['手术', '放疗', '化疗', '靶向', '免疫', '内分泌'];
      var rows = modes.map(function (m, i) {
        return '<div class="qce-mode-row" data-mode-row="mode' + i + '">' +
          '<span class="qce-mode-name">' + E(m) + '</span>' +
          '<select id="evFixMode' + i + '">' +
            '<option value="">未记录</option>' +
            '<option value="有">有</option>' +
            '<option value="明确无">明确无</option>' +
          '</select></div>';
      }).join('');
      return '<div class="qce-fix-panel">' +
        QCC.alert('这条事件来自画像「治疗方式（六类）」缺失：六类治疗均未记录。' +
          '请逐类核对治疗执行记录——已开展选「有」，确认未开展选「明确无」。' +
          '六类全部记录后，画像缺失判定才消失，审核人才能验证通过。', 'info') +
        '<div class="qcc-form-grid">' +
          '<div class="form-group qcc-field qcc-field-wide" data-field="evFixModes">' +
            '<label><span class="qcc-req">*</span>治疗方式（六类）</label>' +
            '<div class="qce-mode-grid">' + rows + '</div>' +
            '<div class="field-error"></div>' +
          '</div>' +
          QCC.field({
            id: 'evFixReason', label: '修正原因说明', type: 'textarea', required: true, wide: true,
            placeholder: '说明依据（治疗执行记录、出院小结等），便于审核人复核'
          }) +
        '</div>' +
        '<div class="qcc-form-foot">' +
          '<button type="button" class="btn btn-ghost" data-qcc="evFixCancel" data-arg="' + E(e.id) + '">取消</button>' +
          '<button type="button" class="btn btn-primary" data-qcc="evFixSubmit" data-arg="' + E(e.id) + '">提交修正</button>' +
        '</div></div>';
    }

    var afterField;
    if (meta && meta.options && meta.options.length) {
      afterField = QCC.field({
        id: 'evFixAfter', label: '补录「' + meta.label + '」', type: 'select', required: true,
        options: meta.options, placeholder: '请选择',
        hint: '写入画像该字段；提交后画像侧缺失判定随即消失'
      });
    } else if (meta) {
      afterField = QCC.field({
        id: 'evFixAfter', label: '补录「' + meta.label + '」', required: true,
        placeholder: meta.kind === 'date' ? 'YYYY-MM-DD' : '填写该字段的准确值',
        hint: '写入画像该字段；提交后画像侧缺失判定随即消失'
      });
    } else {
      afterField = QCC.field({
        id: 'evFixAfter', label: '修正后数据', required: true,
        placeholder: '填写修正后的准确值，例如「形态码 8041/3（小细胞癌）」',
        hint: '提交后与左侧逐项对照留痕'
      });
    }

    return '<div class="qce-fix-panel">' +
      (e.sourceLane === 'missing'
        ? QCC.alert('这条事件来自画像字段缺失：修正值会直接写入画像（' +
            (meta ? meta.dim + ' ▸ ' + meta.label : e.sourceRule) +
            '），写入后画像侧的缺失判定即消失，审核人才能验证通过。', 'info')
        : '') +
      /* 修正前 / 修正后并排对比（方案 3.1），其余字段通栏 */
      '<div class="qcc-form-grid">' +
        '<div class="form-group qcc-field" data-field="evFixBefore">' +
          '<label>修正前数据</label>' +
          '<div class="qce-readonly">' + E(meta ? ('「' + meta.label + '」当前未记录') : recordSnapshot(e)) + '</div>' +
          '<div class="qcc-hint">' +
            E(meta ? '画像字段当前为空' : '来自来源数据记录的当前值，只读。') + '</div>' +
        '</div>' +
        afterField +
        QCC.field({
          id: 'evFixReason', label: '修正原因说明', type: 'textarea', required: true, wide: true,
          placeholder: '说明依据（原始报告、身份证原件等），便于审核人复核'
        }) +
        '<div class="form-group qcc-field qcc-field-wide" data-field="evFixFile">' +
          '<label>上传附件（可选）</label>' +
          '<input id="evFixFile" type="file">' +
          '<div class="qcc-hint">支持截图 / 文档作为修正依据，原型阶段仅记录文件名。</div>' +
        '</div>' +
      '</div>' +
      '<div class="qcc-form-foot">' +
        '<button type="button" class="btn btn-ghost" data-qcc="evFixCancel" data-arg="' + E(e.id) + '">取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evFixSubmit" data-arg="' + E(e.id) + '">提交修正</button>' +
      '</div></div>';
  }

  function renderDetail(pageId) {
    QCC.reload();
    var id = String(pageId).slice(String(pageId).indexOf('|') + 1);
    var e = QCC.findEvent(id);

    var back = '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evBack">返回列表</button>';
    if (!e) {
      return QCC.page({
        id: pageId, title: '偏差事件详情', actions: back,
        body: QCC.empty('事件不存在或已被删除')
      });
    }

    var cd = QCC.countdown(e.dueAt);
    var ref = e.recordRef || {};
    var corrList = QCC.eventCorrections(e.id);
    var canFix = canSubmitFix(e);
    var fixOpen = fixOpenFor === e.id && canFix;

    /* 「提交修正」只在顶部操作栏出现一次（方案 9 的「一个动作一个入口」）。
       面板头部不再重复放同一个按钮——同一页两个同名按钮，用户无法判断点哪个、
       测试也无法稳定定位。 */
    var correctionsPanel = QCC.panel(
      '修正记录（' + corrList.length + '）',
      (fixOpen ? fixForm(e) : '') +
        (corrList.length ? corrList.map(correctionCard).join('') : QCC.empty('暂无修正记录'))
    );

    var body =
      (e.status === '已升级'
        ? (e.ownerId
          ? QCC.alert('该事件已超过处理时限并升级为高优先级，须立即处理：责任人请尽快提交修正，审核人 / 管理员可介入跟进。', 'danger')
          : QCC.alert('该事件超过待分配时限仍未指定责任人。请审核人 / 管理员尽快指定；指派后处理时限从接单时刻重新起算。', 'danger'))
        : '') +
      '<div class="qce-head-info">' +
        '<span class="qce-hi-id qcc-mono">' + E(e.id) + '</span>' +
        QCC.statusBadge(e.status) +
        QCC.sevBadge(e.severity) +
        (e.extension && e.extension.status === 'pending' ? '<span class="qce-hi-ext" title="延期申请待审批：审批时限内超过原处理时限暂不升级">延期申请待审批</span>' : '') +
        /* 顶部的时限跟着「现在该谁动」走：事件停在审核侧（待验证 / 待关闭 / 待审批）时显示该环节的时限。
           对一条「已修正」还写着「处理时限：已超时 87 小时」，会和下面「验证时限：已超时 64 小时」打架。 */
        (function () {
          var stg = QCC.stageOf(e);
          var head = stg && stg.kind !== 'assign'
            ? { label: stg.label + '时限', cd: QCC.countdown(stg.dueAt) }
            : { label: stg ? '待指派时限' : '处理时限', cd: cd };
          return '<span class="' + head.cd.cls + ' qce-hi-cd">' + E(head.label) + '：' + E(head.cd.text) + '</span>';
        })() +
      '</div>' +
      flowStepper(e) +
      stageAlert(e) +
      unassignedAlert(e) +
      QCC.panel('基本信息',
        '<div class="qce-kvgrid">' +
          kv('事件描述', E(e.description || e.summary)) +
          kv('来源数据记录',
            (ref.patient || ref.cardNo)
              ? '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="evGoPatient" data-arg="' + E(ref.recordId || '') + '">' +
                  E((ref.patient || '—') + ' ｜ ' + (ref.cardNo || '—')) + '</a>'
              : '<span class="qcc-muted">未关联记录</span>') +
          /* 未指派时没有责任医生：种子里的医生字段是「拟由谁处理」，不能当成已有人负责 */
          kv('责任科室 / 责任医生',
            E((e.dept || '—') + ' / ' + (e.ownerId ? (e.doctor || e.ownerName || '—') : '待指派'))) +
          kv('创建人 / 时间', E((e.createdBy || '—') + ' · ' + e.createdAt)) +
          kv('责任人', ownerValueHtml(e)) +
          kv('来源', E(e.source || '—')) +
          sourceStateRow(e, ref) +
        '</div>') +
      transferCard(e) +
      extensionCard(e) +
      correctionsPanel +
      QCC.panel('状态变更时间线', QCC.timeline(e.timeline));

    return QCC.page({
      id: pageId,
      title: '偏差事件详情',
      sub: e.summary,
      actions: back + ' ' + detailActionBar(e),
      body: body
    });
  }

  /* ============================================================================
   * P03 新建事件弹窗
   * ========================================================================== */

  function recResults(q) {
    q = String(q || '').trim();
    if (!q) return '';
    var hits = records().filter(function (r) {
      return (String(r.patient || '') + String(r.reportCardNo || '') + String(r.id || '')).indexOf(q) >= 0;
    }).slice(0, 6);
    if (!hits.length) return '<div class="qcc-empty">没有匹配的数据记录</div>';
    return hits.map(function (r) {
      return '<button type="button" class="qce-rec-item" data-qcc="evRecPick" data-arg="' + E(r.id) + '">' +
        '<b>' + E(r.patient || '—') + '</b>' +
        '<span class="qcc-muted">' + E((r.reportCardNo || '—') + ' · ' + (r.id || '')) + '</span>' +
        '<span class="qcc-muted qce-rec-more">' + E((r.site || '') + ' ' + (r.path || '') + ' · ' + (r.hospital || '')) + '</span>' +
        '</button>';
    }).join('');
  }

  /* 责任人下拉选项：选中态直接写在 HTML 上（selected 属性），不依赖脚本二次设值。
     选了所属科室就把该科室的人放在第一组，其他科室收在第二组并标明「跨科室」——
     责任科室是派单依据，下拉里平铺全院的人，等于让填表人自己再做一次派单。
     每个选项带在办量与在岗状态，与选人弹窗同一口径。 */
  function ownerOptions(q, keepId, dept) {
    q = String(q || '').trim();
    var list = QCC.STAFF.filter(function (s) {
      return !q || (s.name + s.dept + s.hospital + (s.title || '')).indexOf(q) >= 0;
    });
    var hasKeep = !!keepId && list.some(function (s) { return s.id === keepId; });
    function opt(s) {
      var l = QCC.loadOf(s.id);
      return '<option value="' + E(s.id) + '"' + (s.id === keepId ? ' selected' : '') + '>' +
        E(s.name + '（' + s.dept + ' · 在办 ' + l.open + (QCC.isOnDuty(s) ? '' : ' · 休假中') + '）') + '</option>';
    }
    var html = '';
    if (dept) {
      var same = list.filter(function (s) { return s.dept === dept; });
      var others = list.filter(function (s) { return s.dept !== dept; });
      if (same.length) html += '<optgroup label="责任科室 · ' + E(dept) + '">' + same.map(opt).join('') + '</optgroup>';
      if (others.length) html += '<optgroup label="其他科室（跨科室指派）">' + others.map(opt).join('') + '</optgroup>';
    } else {
      html += list.map(opt).join('');
    }
    return '<option value=""' + (hasKeep ? '' : ' selected') + '>不指定（保存为待分配）</option>' + html;
  }

  /* 责任人字段下方的推荐说明：说明「为什么推荐这个人」，而不是只给一个按钮 */
  function ownerHintHtml(dept, selectedId, hospital) {
    if (!dept) return '先选所属科室，再从该科室人员中指定；留空则保存为「待分配」，由审核人指派。';
    var rec = QCC.recommendOwner({ dept: dept, hospital: hospital || '' });
    var txt = '';
    if (!rec) {
      txt = '责任科室「' + dept + '」及其代管科室均无在岗人员，请跨科室指定或留空待分配。';
    } else if (rec.crossDept) {
      txt = '责任科室「' + dept + '」无在岗人员。推荐由 <b>' + E(rec.staff.name) + '</b>（' + E(rec.staff.dept) +
        '，在办 ' + QCC.loadOf(rec.staff.id).open + '）跨科室代管，保存后责任科室同步变更为其所属科室。';
    } else {
      txt = '推荐 <b>' + E(rec.staff.name) + '</b>（在办 ' + QCC.loadOf(rec.staff.id).open + '）：' + E(rec.reason) + '。';
    }
    if (selectedId) {
      var s = staffById(selectedId);
      if (s) {
        txt += ' 当前选择：' + s.name;
        if (s.dept !== dept) txt += '（跨科室，保存后责任科室变更为「' + s.dept + '」）';
        if (!QCC.isOnDuty(s)) txt += ' <span class="qcc-cd-over">该人员休假中，不能接单</span>';
      }
    }
    return txt;
  }
  /* 关联了数据记录时，按记录所在机构推荐同机构的人 */
  function p03Hospital() {
    var rid = p03 && p03.recordRef ? p03.recordRef.recordId : '';
    var rec0 = findRecord(rid);
    return rec0 && rec0.hospital ? rec0.hospital : '';
  }
  function syncOwnerHint() {
    var box = el('evOwnerHint');
    if (box) box.innerHTML = ownerHintHtml(selectValue(el('evDept')), selectValue(el('evOwnerSel')), p03Hospital());
  }

  function openCreate() {
    p03 = { record: null, severity: '一般', recordRef: null };
    var sevRadios = QCC.SEVERITIES.map(function (s) {
      return '<label class="qcc-radio"><input type="radio" name="evSev" value="' + E(s) + '"' +
        (s === '一般' ? ' checked' : '') + ' onchange="QCC.evSevHint(this)">' + E(s) + '</label>';
    }).join('');

    var body = '<div class="qcc-form-grid">' +
      '<div class="form-group qcc-field qcc-field-wide" data-field="evRec">' +
        '<label>关联数据记录</label>' +
        '<input id="evRecSearch" type="text" placeholder="输入患者姓名 / 报告卡编号 / 记录编号搜索" oninput="QCC.evRecSearch(this.value)">' +
        '<div id="evRecResults" class="qce-rec-results"></div>' +
        '<div id="evRecPicked" class="qce-picked qcc-muted">未关联记录（可不填）</div>' +
        '<div class="field-error"></div>' +
      '</div>' +
      QCC.field({
        id: 'evDept', label: '所属科室', type: 'select', options: QCC.DEPTS,
        placeholder: '请选择科室', onchange: 'QCC.evDeptChange(this.value)'
      }) +
      QCC.field({
        id: 'evDoctor', label: '医生', type: 'select', options: [],
        placeholder: '请先选择科室'
      }) +
      QCC.field({
        id: 'evDesc', label: '事件描述', type: 'textarea', required: true, wide: true,
        placeholder: '写清哪个字段、与什么来源不一致、可能造成的影响'
      }) +
      '<div class="form-group qcc-field qcc-field-wide" data-field="evSev">' +
        '<label><span class="qcc-req">*</span>严重程度</label>' +
        '<div class="qce-sev-row">' +
          '<div class="qcc-radio-group">' + sevRadios + '</div>' +
          '<div class="qce-sla" id="evSlaHint"></div>' +
        '</div>' +
        '<div class="field-error"></div>' +
      '</div>' +
      '<div class="form-group qcc-field qcc-field-wide" data-field="evOwner">' +
        '<label>责任人（可留空）</label>' +
        '<div class="qce-owner-row">' +
          '<input id="evOwnerFilter" type="text" placeholder="搜索姓名 / 科室" oninput="QCC.evOwnerFilter(this.value)">' +
          '<select id="evOwnerSel" onchange="QCC.evOwnerPick()">' + ownerOptions('', '', '') + '</select>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evAutoAssign">自动分配</button>' +
        '</div>' +
        '<div class="qcc-hint" id="evOwnerHint">' + ownerHintHtml('', '') + '</div>' +
        '<div class="field-error"></div>' +
      '</div>' +
      '</div>';

    p03Modal = QCC.modal({
      title: '新建偏差事件',
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evCreateOk">提交</button>',
      onMount: function () { QCC.evSevHint(null); },
      onClose: function () { p03 = null; p03Modal = null; }
    });
  }

  /* 读单选组当前值：以 .checked 属性为准（浏览器与轻量 DOM 一致），
     都没有时再看初始 checked 属性——不能先看属性，否则用户改选后仍会读到旧值。 */
  function checkedValue(root, name) {
    if (!root) return '';
    var all = root.querySelectorAll('input[name="' + name + '"]');
    var i;
    for (i = 0; i < all.length; i++) if (all[i].checked) return all[i].value;
    for (i = 0; i < all.length; i++) if (all[i].hasAttribute('checked')) return all[i].value;
    return '';
  }

  function readSev() {
    return checkedValue(document.querySelector('.qcc-modal'), 'evSev') || '一般';
  }

  function formError(root, fieldId, msg) {
    var grp = root.querySelector('.form-group[data-field="' + fieldId + '"]');
    if (!grp) return;
    grp.classList.add('invalid');
    var err = grp.querySelector('.field-error');
    if (err) err.textContent = msg;
  }
  function clearErrors(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.form-group.invalid'), function (g) {
      g.classList.remove('invalid');
      var err = g.querySelector('.field-error');
      if (err) err.textContent = '';
    });
  }
  function focusFirstError(root) {
    var bad = root.querySelector('.form-group.invalid');
    if (!bad) return;
    if (typeof bad.scrollIntoView === 'function') bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var ctl = bad.querySelector('input,select,textarea');
    if (ctl && typeof ctl.focus === 'function') ctl.focus();
  }

  function doCreate() {
    var root = p03Modal ? p03Modal.el : null;
    if (!root) return;
    clearErrors(root);

    var desc = (el('evDesc') && el('evDesc').value || '').trim();
    if (!desc) {
      formError(root, 'evDesc', '请填写事件描述');
      focusFirstError(root);
      return;
    }

    var dept = selectValue(el('evDept'));
    var doctor = selectValue(el('evDoctor'));
    var ownerId = selectValue(el('evOwnerSel'));
    var st = ownerId ? staffById(ownerId) : null;
    /* 休假的人不能接单：下拉里标了「休假中」，但不能只靠填表人留意 */
    if (st && !QCC.isOnDuty(st)) {
      formError(root, 'evOwner', st.name + '休假中，暂不能接单；请选择其他人员，或留空保存为待分配');
      focusFirstError(root);
      return;
    }
    var ref = p03 && p03.recordRef ? p03.recordRef : { patient: '', cardNo: '', recordId: '' };

    var created = QCC.createEvent({
      summary: desc.length > 40 ? desc.slice(0, 40) + '…' : desc,
      description: desc,
      recordRef: ref,
      dept: dept,
      /* 责任医生：没单独选医生时取责任人，避免「责任人是甲、责任医生是空」 */
      doctor: doctor || (st ? st.name : ''),
      hospital: st ? st.hospital : '',
      severity: readSev(),
      ownerId: ownerId,
      source: '登记报告卡'
    });

    if (p03Modal) p03Modal.close();
    QCC.toast(st
      ? '事件 ' + created.id + ' 已创建，并指派给 ' + st.name + '（' + st.dept + '）'
      : '事件 ' + created.id + ' 已创建，等待审核人指派责任人');
    go('qcc-event|' + created.id);
  }

  /* ============================================================================
   * P04 我的待办
   * ========================================================================== */

  function todoRow(e) {
    var cd = QCC.countdown(e.dueAt);
    var warn = cd.cls === 'qcc-cd-warn' || cd.cls === 'qcc-cd-over';
    return '<div class="qce-todo-item' + (warn ? ' is-warn' : '') + '">' +
      '<div class="qce-todo-main">' +
        '<div class="qce-todo-title">' +
          (e.status === '已升级' ? '<span class="qcc-unread-dot"></span>' : '') +
          '<a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="evOpen" data-arg="' + E(e.id) + '">' + E(e.id) + '</a>' +
          QCC.sevBadge(e.severity) + QCC.statusBadge(e.status) +
        '</div>' +
        '<div class="qce-todo-sum">' + E(e.summary) + '</div>' +
        '<div class="qce-todo-meta">' + E((e.dept || '—') + ' / ' + (e.doctor || '—') + ' · 创建于 ' + e.createdAt) + '</div>' +
      '</div>' +
      '<div class="qce-todo-side">' +
        '<div class="' + cd.cls + ' qce-todo-cd">' + E(cd.text) + '</div>' +
        opBtn('查看', 'evOpen', e.id) +
      '</div></div>';
  }

  function renderTodo() {
    QCC.reload();
    var me = currentOwner();
    var list = QCC.db.events.filter(function (e) {
      return e.ownerId === me.id && (e.status === '处理中' || e.status === '已升级');
    });
    /* 已升级优先，其次按处理时限升序（最紧的排最前） */
    list.sort(function (a, b) {
      var ea = a.status === '已升级' ? 0 : 1;
      var eb = b.status === '已升级' ? 0 : 1;
      if (ea !== eb) return ea - eb;
      return String(a.dueAt || '') < String(b.dueAt || '') ? -1 : 1;
    });

    var escalated = list.filter(function (e) { return e.status === '已升级'; }).length;

    var body =
      '<div class="qce-todo-bar">' +
        '<label class="qce-todo-label">当前责任人</label>' +
        ownerPicker('') +
        '<span class="qcc-muted">待处理 ' + list.length + ' 件' +
          (escalated ? '，其中已升级 ' + escalated + ' 件' : '') + '</span>' +
      '</div>' +
      (list.length
        ? '<div class="qce-todo-list">' + list.map(todoRow).join('') + '</div>'
        : QCC.empty('当前责任人暂无待处理事件'));

    return QCC.page({
      id: 'qcc-todo',
      title: '我的待办',
      sub: '状态为「处理中 / 已升级」且责任人为当前人员的事件；剩余不足 2 小时整项标黄，已升级带红点。',
      body: body
    });
  }

  /* ============================================================================
   * 交互：统一挂到 QCC.actions（全局委托），换页/重渲染走 QCC.rerender
   * ========================================================================== */

  QCC.evOpen = function (id) {
    if (!id) return;
    /* 从列表打开详情也算「看过」：与待办页的「处理」、铃铛的点击同一口径，通知红点随之清掉 */
    QCC.markEventRead(id, QCC.inboxOwner ? QCC.inboxOwner() : '');
    go('qcc-event|' + id);
  };
  QCC.evBack = function () { go('qcc-events'); };
  QCC.evNew = function () { openCreate(); };

  /* 筛选状态：多选要先把 shell 的「全部」勾选态同步回摘要再读值 */
  QCC.evFilter = function (node) {
    if (!node) return;
    var ms = node.closest ? node.closest('.qcc-ms') : null;
    if (ms && ms.id) {
      QCC.multiSync(ms.id);
      LIST_F[ms.id] = QCC.multiValue(ms.id);
    } else if (node.id) {
      LIST_F[node.id] = node.value;
    }
    LIST_PAGE = 1;
    QCC.rerender();
  };
  QCC.evFilterReset = function () {
    LIST_F = {};
    LIST_PAGE = 1;
    QCC.rerender();
  };
  QCC.evPage = function (n) {
    var p = parseInt(n, 10);
    if (!p || p < 1) return;
    LIST_PAGE = p;
    QCC.rerender();
  };
  QCC.evSort = function (key) {
    if (LIST_SORT.key === key) LIST_SORT.dir = LIST_SORT.dir === 'asc' ? 'desc' : 'asc';
    else LIST_SORT = { key: key, dir: 'desc' };
    LIST_PAGE = 1;
    QCC.rerender();
  };
  QCC.evOwnerSwitch = function (id) {
    setCurrentOwner(id);
    LIST_PAGE = 1;
    QCC.rerender();
  };

  QCC.evExport = function () {
    var list = filteredEvents();
    var rows = [['事件编号', '描述摘要', '科室', '医生', '严重程度', '责任人', '状态', '处理时限', '创建时间']];
    list.forEach(function (e) {
      rows.push([
        e.id, e.summary, e.dept, e.doctor, e.severity,
        e.ownerName || '待分配', e.status, QCC.countdown(e.dueAt).text, e.createdAt
      ]);
    });
    downloadCsv('偏差事件_' + QCC.today() + '.csv', rows);
    QCC.toast('已导出 ' + list.length + ' 条事件');
  };

  /* ---- 人员选择弹窗 ----
     指定责任人 / 快速分配 / 转派 / 转派申请通过 / 批量分配 共用。
     pickCtx：
       mode      assign（首派）| reassign（转派）| approve（转派申请通过）| batch（批量）
       ids       目标事件
       single    单条模式下的事件
       dept      责任科室；批量时各事件责任科室一致才有值
       currentId 当前责任人（转派 / 通过时不可选）
       rec       系统推荐（QCC.recommendOwner 的结果）
       view      pick（选一个人）| auto（按责任科室自动匹配，仅批量）
       q / scope 搜索词与范围过滤                                            */
  function buildPickCtx(mode, ids) {
    var evs = (ids || []).map(function (id) { return QCC.findEvent(id); }).filter(Boolean);
    var single = evs.length === 1 ? evs[0] : null;
    var depts = [];
    evs.forEach(function (e) { if (e.dept && depts.indexOf(e.dept) < 0) depts.push(e.dept); });
    var dept = depts.length === 1 ? depts[0] : '';
    var currentId = single ? (single.ownerId || '') : '';
    var rec = null, recNote = '';
    if (mode === 'approve') {
      /* 转派申请通过：默认落在申请人指定的人身上，审核人可以改选 */
      var want = QCC.staffOf(single.transfer.toId);
      if (want && QCC.isOnDuty(want)) {
        rec = { staff: want, crossDept: want.dept !== single.dept, reason: '申请人指定' };
      } else if (want) {
        recNote = '申请人指定的 ' + want.name + ' 当前休假中，请改选其他接收人。';
      }
    }
    /* 申请人没有指定接收人（或指定的人已休假）时，按常规口径给出推荐：
       不能让推荐为空——空推荐会被当成「责任科室无人可派」，提示就错了。 */
    if (!rec && dept) {
      rec = QCC.recommendOwner({
        dept: dept, hospital: single ? single.hospital : '',
        excludeId: (mode === 'reassign' || mode === 'approve') ? currentId : ''
      });
    }
    return {
      mode: mode, ids: evs.map(function (e) { return e.id; }), events: evs, single: single,
      dept: dept, depts: depts, hospital: single ? (single.hospital || '') : '',
      currentId: currentId, rec: rec, recNote: recNote,
      view: 'pick', q: '', scope: 'all', plan: null, notice: '', selId: ''
    };
  }

  /* 弹窗里当前选中的接收人。选中态必须记在状态里而不是只靠 HTML 的 checked 属性：
     搜索会重绘列表，只认属性的话用户刚选的人会被重置回「系统推荐」。 */
  function pickCheckedId(c) {
    if (c.selId) return c.selId;
    return c.rec && c.rec.staff ? c.rec.staff.id : '';
  }

  function alertRaw(html, kind) {
    return '<div class="qcc-alert' + (kind ? ' qcc-alert-' + kind : '') + '">' + html + '</div>';
  }

  /* 选人列表的一行：推荐 / 当前责任人 / 休假 / 跨科室 四种标签把「能不能选、为什么选」说清楚 */
  function pickItemHtml(s, c) {
    var isCur = !!c.currentId && s.id === c.currentId;
    var off = !QCC.isOnDuty(s);
    var dis = isCur || off;
    var isRec = !!(c.rec && c.rec.staff && c.rec.staff.id === s.id && !dis);
    return '<label class="qce-pick-item' + (dis ? ' is-disabled' : '') + (s.dept === c.dept ? ' is-dept' : '') + '">' +
      '<input type="radio" name="evPickOwner" value="' + E(s.id) + '"' + (dis ? ' disabled' : '') +
        (s.id === pickCheckedId(c) ? ' checked' : '') + ' onchange="QCC.evPickSelect(this.value)">' +
      '<span class="qce-avatar">' + E(String(s.name).slice(0, 1)) + '</span>' +
      '<span class="qce-pick-main">' +
        '<span class="qce-pick-name">' + E(s.name) + '</span>' + staffTags(s, isRec ? c : null) +
        '<span class="qce-pick-meta">' + staffMeta(s) + '</span>' +
      '</span>' +
      '<span class="qce-pick-load">' + loadHtml(QCC.loadOf(s.id)) + '</span>' +
      '</label>';
  }

  function pickListHtml() {
    var c = pickCtx;
    if (!c) return '';
    var q = String(c.q || '').toLowerCase();
    var list = QCC.STAFF.filter(function (s) {
      if (q && (s.name + s.dept + s.hospital + (s.title || '')).toLowerCase().indexOf(q) < 0) return false;
      if (c.scope === 'dept' && s.dept !== c.dept) return false;
      if (c.scope === 'other' && s.dept === c.dept) return false;
      return true;
    });
    /* 排序与推荐口径一致：推荐的人排第一，其后责任科室优先、同机构优先，再按在办量升序。
       只按在办量排会把别的机构、在办更少的人顶到第一行，看上去和「系统推荐」相互矛盾。 */
    var recId = c.rec && c.rec.staff ? c.rec.staff.id : '';
    list.sort(function (a, b) {
      var ra = a.id === recId ? 0 : 1, rb = b.id === recId ? 0 : 1;
      if (ra !== rb) return ra - rb;
      var da = a.dept === c.dept ? 0 : 1, db = b.dept === c.dept ? 0 : 1;
      if (da !== db) return da - db;
      var ha = a.hospital === c.hospital ? 0 : 1, hb = b.hospital === c.hospital ? 0 : 1;
      if (ha !== hb) return ha - hb;
      var la = QCC.loadOf(a.id).open, lb = QCC.loadOf(b.id).open;
      if (la !== lb) return la - lb;
      return QCC.STAFF.indexOf(a) - QCC.STAFF.indexOf(b);
    });
    if (!list.length) return QCC.empty('没有匹配的人员');
    return list.map(function (s) { return pickItemHtml(s, c); }).join('');
  }

  /* 推荐说明：同科室正常推荐 / 责任科室无人需跨科室代管 / 完全无人可派，三种情形分开讲 */
  function pickRecAlert() {
    var c = pickCtx;
    if (!c.dept && c.mode !== 'approve') {
      /* 没有责任科室有两种情况：单条事件没填（发现人上报常见），或多条事件分属不同科室 */
      return c.single
        ? QCC.alert('该事件未填写责任科室，系统无法给出推荐。请直接选择责任人；指定后责任科室按该人员所属科室登记。', 'info')
        : QCC.alert('所选事件分属多个责任科室，无法给出统一推荐。建议改用「按责任科室自动匹配」，或为它们指定同一个人。', 'info');
    }
    if (!c.rec) {
      return QCC.alert('责任科室「' + (c.dept || '—') + '」及其代管科室均无在岗人员，请跨科室指定；指定后责任科室同步变更为该人员所属科室。', 'danger');
    }
    var r = c.rec;
    var load = r ? QCC.loadOf(r.staff.id).open : '';
    var head = c.recNote ? alertRaw(E(c.recNote), 'danger') : '';
    if (r.crossDept) {
      return head + alertRaw('责任科室「' + E(c.dept) + '」无在岗人员。建议由 <b>' + E(r.staff.name) + '</b>（' +
        E(r.staff.dept) + ' · 在办 ' + load + '）跨科室代管。指定后责任科室将同步变更为「' + E(r.staff.dept) + '」。', 'danger');
    }
    return head + alertRaw('系统推荐 <b>' + E(r.staff.name) + '</b>（' + E(r.staff.dept) + ' · 在办 ' + load + '）：' +
      E(r.reason) + '。可改选其他人。', 'info');
  }

  /* 批量自动匹配的预览表：每条事件将派给谁、依据是什么。只算不改，确认后才派发 */
  function autoMatchTable() {
    var c = pickCtx;
    c.plan = QCC.autoAssignPlan(c.events);
    var okN = c.plan.filter(function (p) { return !!p.staff; }).length;
    var rows = c.plan.map(function (p) {
      return '<tr class="' + (p.staff ? '' : 'qcc-row-high') + '">' +
        '<td class="qcc-mono qcc-nowrap">' + E(p.event.id) + '</td>' +
        '<td class="qce-td-sum" title="' + E(p.event.summary) + '">' + E(p.event.summary) + '</td>' +
        '<td>' + E(p.event.dept || '—') + '</td>' +
        '<td class="qcc-nowrap">' + (p.staff
          ? '<b>' + E(p.staff.name) + '</b><span class="qcc-muted">（' + E(p.staff.dept) + ' · 在办 ' + QCC.loadOf(p.staff.id).open + '）</span>'
          : '<span class="badge badge-danger">无法匹配</span>') + '</td>' +
        '<td class="qce-sub">' + E(p.reason) + '</td></tr>';
    }).join('');
    return QCC.alert('按「责任科室优先 → 同机构优先 → 在岗且在办最少」逐条匹配，可派发 ' + okN + ' / ' + c.plan.length + ' 条' +
        (okN < c.plan.length ? '；其余事件的责任科室及其代管科室均无在岗人员，保持待分配，可切到「统一指定给一人」人工指派' : '') +
        '。确认后才会派发，每条事件各自产生派发通知。', 'info') +
      '<div class="table-wrap"><table class="data-table qce-plan-table"><thead><tr>' +
        '<th>事件编号</th><th>描述摘要</th><th>责任科室</th><th>将派给</th><th>依据</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function pickDueText() {
    var c = pickCtx;
    var sla = c.single ? QCC.SEVERITY_META[c.single.severity].sla : '';
    if (c.mode === 'reassign') {
      return '转派后处理时限从现在重算：' + sla + ' 小时，升级态解除；原责任人与新责任人都会收到通知。';
    }
    if (c.mode === 'approve') {
      return '沿用原截止时间（至 ' + E(c.single.dueAt) + '），升级态解除；申请人与新责任人都会收到通知。';
    }
    if (c.mode === 'batch') {
      return '每条事件的处理时限自各自接单时刻起算；跨科室指派时，责任科室同步变更为该人员所属科室。';
    }
    return '指定后处理时限自接单起算：' + sla + ' 小时' +
      (c.single.status === '已升级' ? '；该事件已超时，指派后升级态解除。' : '。');
  }

  function pickBody() {
    var c = pickCtx;
    var html = '';
    /* 事件上下文：选人前先看清这是哪个科室、哪家机构、多严重的事 */
    if (c.single) {
      html += '<div class="qce-pick-ctx">' +
        '<div class="qce-pick-ctxsum">' + laneTag(c.single) + E(c.single.summary) + '</div>' +
        '<div class="qce-pick-ctxmeta">' +
          '<span>责任科室 <b>' + E(c.single.dept || '—') + '</b></span>' +
          (c.single.hospital ? '<span>' + E(c.single.hospital) + '</span>' : '') +
          QCC.sevBadge(c.single.severity) + QCC.statusBadge(c.single.status) +
        '</div></div>';
    } else {
      var cnt = {};
      c.events.forEach(function (x) { var k = x.dept || '—'; cnt[k] = (cnt[k] || 0) + 1; });
      html += '<div class="qce-pick-ctx"><div class="qce-pick-ctxsum">已选 <b>' + c.events.length + '</b> 条待指派事件</div>' +
        '<div class="qce-pick-ctxmeta">' + Object.keys(cnt).map(function (k) {
          return '<span>' + E(k) + ' <b>' + cnt[k] + '</b></span>';
        }).join('') + '</div></div>';
    }
    if (c.mode === 'batch') {
      html += '<div class="qce-pick-modes">' +
        '<button type="button" class="qce-pick-mode' + (c.view === 'pick' ? ' is-active' : '') +
          '" data-qcc="evPickView" data-arg="pick">统一指定给一人</button>' +
        '<button type="button" class="qce-pick-mode' + (c.view === 'auto' ? ' is-active' : '') +
          '" data-qcc="evPickView" data-arg="auto">按责任科室自动匹配</button></div>';
    }
    /* 承接提示（例如自动派单后剩下的无法匹配事件）：两个视图都要看得见，
       只放在自动匹配视图里，人一转过来就不知道为什么被带到这 */
    if (c.notice) html += QCC.alert(c.notice, 'danger');
    if (c.view === 'auto') return html + autoMatchTable();

    html += pickRecAlert();
    html += '<div class="qce-pick-tools">' +
      '<input id="evPickSearch" class="qce-pick-search" type="text" value="' + E(c.q) + '"' +
        ' placeholder="搜索姓名 / 科室 / 机构" oninput="QCC.evPickSearch(this.value)">';
    if (c.dept) {
      html += '<div class="qce-pick-scope">' + [['all', '全部'], ['dept', '责任科室'], ['other', '其他科室']].map(function (it) {
        return '<button type="button" class="qce-pick-scope-btn' + (c.scope === it[0] ? ' is-active' : '') +
          '" data-qcc="evPickScope" data-arg="' + it[0] + '">' + it[1] + '</button>';
      }).join('') + '</div>';
    }
    html += '</div>';
    html += '<div class="qce-pick-list" id="evPickList">' + pickListHtml() + '</div>';
    /* 选中回显：搜索把选中的人滤出视图时，用户仍要看得见「提交的会是谁」 */
    var sel = pickCheckedId(c) ? staffById(pickCheckedId(c)) : null;
    if (sel) {
      html += '<div class="qce-pick-sel">已选择：<b>' + E(sel.name) + '</b>' +
        E('（' + sel.dept + ' · 在办 ' + QCC.loadOf(sel.id).open + '）') +
        (c.dept && sel.dept !== c.dept ? E('，跨科室指派，责任科室将变更为「' + sel.dept + '」') : '') + '</div>';
    }

    var needNote = c.mode === 'reassign';
    var noteLabel = c.mode === 'reassign' ? '转派原因'
      : c.mode === 'approve' ? '审批意见（可选）' : '派单说明（可选）';
    var notePh = c.mode === 'reassign' ? '说明为什么要换人，例如：原责任人休假 / 该问题属其他科室职责。双方都会看到'
      : c.mode === 'approve' ? '可补充对接收人的要求' : '可补充处理要求或注意事项，随通知一起发给责任人';
    html += '<div class="form-group" data-field="evPickNote">' +
      '<label>' + (needNote ? '<span class="qcc-req">*</span>' : '') + noteLabel + '</label>' +
      '<textarea id="evPickNote" rows="2" placeholder="' + E(notePh) + '"></textarea>' +
      '<div class="field-error"></div></div>';
    html += '<div class="qce-pick-due">' + E(pickDueText()) + '</div>';
    return html;
  }

  function pickFoot() {
    var c = pickCtx;
    if (c.view === 'auto') {
      var okN = c.plan.filter(function (p) { return !!p.staff; }).length;
      return '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evPickAutoOk"' + (okN ? '' : ' disabled') +
          '>执行自动派单（' + okN + ' 条）</button>';
    }
    var label = c.mode === 'reassign' ? '确认转派'
      : c.mode === 'approve' ? '确认并转派'
      : c.mode === 'batch' ? '批量指派给所选人员' : '确认指定';
    return '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
      '<button type="button" class="btn btn-primary" data-qcc="evPickOk">' + label + '</button>';
  }

  /* 切换视图 / 范围后重绘弹窗内容与底部按钮，不关弹窗 */
  function refreshPick() {
    if (!pickModal || !pickCtx) return;
    var body = pickModal.el.querySelector('.qcc-modal-body');
    var foot = pickModal.el.querySelector('.qcc-modal-foot');
    if (body) body.innerHTML = pickBody();
    if (foot) foot.innerHTML = pickFoot();
  }

  /* 搜索只重绘列表，输入框不重建——整块重绘会让输入框失焦，只能敲一个字 */
  QCC.evPickSearch = function (q) {
    if (!pickCtx) return;
    pickCtx.q = String(q || '');
    var box = el('evPickList');
    if (box) box.innerHTML = pickListHtml();
  };
  QCC.evPickSelect = function (id) {
    if (!pickCtx || !id) return;
    pickCtx.selId = String(id);
    /* 选中后整块重绘一次，让「已选择」回显与列表同步；此时焦点在单选框上，重绘无感 */
    refreshPick();
  };
  QCC.evPickScope = function (scope) {
    if (!pickCtx) return;
    pickCtx.scope = scope || 'all';
    refreshPick();
  };
  QCC.evPickView = function (view) {
    if (!pickCtx) return;
    pickCtx.view = view === 'auto' ? 'auto' : 'pick';
    refreshPick();
  };

  QCC.evPickOk = function () {
    var c = pickCtx;
    if (!c) return;
    var box = pickModal ? pickModal.el : null;
    var r = box ? box.querySelector('input[name="evPickOwner"]:checked') : null;
    var pickId = r ? r.value : (c.selId || '');
    var note = (el('evPickNote') && el('evPickNote').value || '').trim();
    if (!pickId) { QCC.toast('请选择责任人', 'error'); return; }
    if (c.mode === 'reassign' && !note) {
      var grp = box.querySelector('.form-group[data-field="evPickNote"]');
      if (grp) {
        grp.classList.add('invalid');
        var fe = grp.querySelector('.field-error');
        if (fe) fe.textContent = '请填写转派原因，原责任人与新责任人都会看到';
      }
      if (el('evPickNote')) el('evPickNote').focus();
      return;
    }
    var who = staffById(pickId);
    if (c.mode === 'assign' || c.mode === 'batch') {
      var res = QCC.assignMany(c.ids, pickId, { note: note });
      pickModal.close();
      SELECTED = {};
      QCC.toast('已将 ' + res.done + ' 条事件指派给 ' + who.name + '（' + who.dept + '）' +
        (res.failed.length ? '；' + res.failed.length + ' 条未成功：' + res.failed[0].msg : ''),
        res.failed.length ? 'error' : 'success');
    } else if (c.mode === 'reassign') {
      var rr = QCC.transition(c.ids[0], 'reassign', { ownerId: pickId, reason: note });
      if (!rr.ok) { QCC.toast(rr.msg, 'error'); return; }
      pickModal.close();
      QCC.toast('已转派给 ' + who.name + '，处理时限重算至 ' + rr.event.dueAt);
    } else {
      var ar = QCC.transition(c.ids[0], 'transferResolve', { approve: true, ownerId: pickId, note: note });
      if (!ar.ok) { QCC.toast(ar.msg, 'error'); return; }
      pickModal.close();
      QCC.toast('转派申请已通过，事件转给 ' + who.name);
    }
    QCC.rerender();
  };

  /* 自动派单：匹配不到的保持待分配，并就地转到「统一指定」让审核人接着处理，
     不要让人派完一半再回列表里找剩下的那几条。 */
  QCC.evPickAutoOk = function () {
    var c = pickCtx;
    if (!c) return;
    var res = QCC.runAutoAssign(c.events);
    pickModal.close();
    SELECTED = {};
    if (res.skipped.length) {
      QCC.toast('已自动派发 ' + res.done + ' 条；' + res.skipped.length + ' 条无法自动匹配，请人工指定', 'error');
      openBatchPick(res.skipped.map(function (e) { return e.id; }), 'pick',
        '以下 ' + res.skipped.length + ' 条事件的责任科室及其代管科室均无在岗人员，未能自动派发，请跨科室指定责任人。');
      return;
    }
    QCC.toast('自动派单完成：已派发 ' + res.done + ' 条' +
      (res.failed.length ? '，' + res.failed.length + ' 条失败：' + res.failed[0].msg : ''),
      res.failed.length ? 'error' : 'success');
    QCC.rerender();
  };

  function mountPick(title, ctx, wide) {
    pickCtx = ctx;
    pickModal = QCC.modal({
      title: title,
      wide: !!wide,
      body: pickBody(),
      foot: pickFoot(),
      onClose: function () { pickModal = null; pickCtx = null; }
    });
  }

  /* 单条：首派 / 快速分配 / 转派 / 转派申请通过，共用同一个选人弹窗，只差确认时走哪个流转动作 */
  function openPick(eventId, title, mode) {
    var ctx = buildPickCtx(mode || 'assign', [eventId]);
    if (!ctx.events.length) { QCC.toast('事件不存在', 'error'); return; }
    mountPick(title || '指定责任人', ctx, false);
  }
  /* 批量：统一指定给一人，或按责任科室自动匹配 */
  function openBatchPick(ids, view, notice) {
    var ctx = buildPickCtx('batch', ids);
    if (!ctx.events.length) { QCC.toast('没有可指派的事件', 'error'); return; }
    ctx.view = view === 'auto' ? 'auto' : 'pick';
    ctx.notice = notice || '';
    mountPick('批量分配 · 已选 ' + ctx.events.length + ' 条事件', ctx, true);
  }

  QCC.evAssign = function (eventId) { openPick(eventId, '指定责任人 · ' + eventId); };
  QCC.evQuickAssign = function (eventId) { openPick(eventId, '快速分配 · ' + eventId); };
  QCC.evReassign = function (eventId) {
    var e = QCC.findEvent(eventId);
    var s = e && e.ownerId ? staffById(e.ownerId) : null;
    openPick(eventId, '转派 · 当前责任人：' + (e && e.ownerName || '—') +
      (s ? '（' + s.dept + ' · 在办 ' + QCC.loadOf(s.id).open + '）' : ''), 'reassign');
  };

  /* ---- 列表勾选与批量入口 ---- */
  QCC.evCheck = function (id, on, node) {
    if (on) { if (isAssignable(QCC.findEvent(id))) SELECTED[id] = true; }
    else delete SELECTED[id];
    if (node && node.closest) {
      var tr = node.closest('tr');
      if (tr) tr.classList.toggle('is-selected', !!on);
    }
    syncSelectionUi();
  };
  QCC.evCheckAll = function (on) {
    pageCheckableIds().forEach(function (id) { if (on) SELECTED[id] = true; else delete SELECTED[id]; });
    Array.prototype.forEach.call(document.querySelectorAll('.qce-table tbody .qce-td-check input[type=checkbox]'), function (c) {
      c.checked = !!on;
      var tr = c.closest ? c.closest('tr') : null;
      if (tr) tr.classList.toggle('is-selected', !!on);
    });
    syncSelectionUi();
  };
  QCC.evCheckClear = function () { SELECTED = {}; QCC.rerender(); };

  /* 智能派单：对当前可见的全部无责任人事件做自动匹配，先预览再确认 */
  QCC.evAutoDispatch = function () {
    var ids = unassignedIds();
    if (!ids.length) { QCC.toast('当前没有待指派的事件', 'error'); return; }
    openBatchPick(ids, 'auto');
  };
  QCC.evBatchAssign = function () {
    var ids = selectedIds();
    if (!ids.length) { QCC.toast('请先勾选待指派的事件', 'error'); return; }
    openBatchPick(ids, 'pick');
  };

  /* ---- 转派申请（责任人提出，审核人处理） ---- */
  var TR_CATS = ['休假 / 外出', '非本专业范围', '岗位职责调整', '工作量无法承担', '其他'];

  function transferToOptions(e) {
    var same = QCC.STAFF.filter(function (s) { return QCC.isOnDuty(s) && s.dept === e.dept && s.id !== e.ownerId; });
    var others = QCC.STAFF.filter(function (s) { return QCC.isOnDuty(s) && s.dept !== e.dept; });
    function opt(s) {
      return '<option value="' + E(s.id) + '">' +
        E(s.name + '（' + s.dept + ' · 在办 ' + QCC.loadOf(s.id).open + '）') + '</option>';
    }
    return '<option value="">不指定，由审核人安排</option>' +
      (same.length ? '<optgroup label="本科室">' + same.map(opt).join('') + '</optgroup>' : '') +
      '<optgroup label="其他科室">' + others.map(opt).join('') + '</optgroup>';
  }

  QCC.evTransferNew = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e || !e.ownerId) return;
    if (e.transfer && e.transfer.status === 'pending') { QCC.toast('已有待处理的转派申请', 'error'); return; }
    var s = staffById(e.ownerId);
    var body = '<div class="qce-pick-ctx"><div class="qce-pick-ctxsum">' + E(e.summary) + '</div>' +
      '<div class="qce-pick-ctxmeta"><span>当前责任人 <b>' + E(e.ownerName) + '</b>' +
        (s ? E('（' + s.dept + ' · 在办 ' + QCC.loadOf(s.id).open + '）') : '') + '</span>' +
        QCC.statusBadge(e.status) + '<span>处理时限至 ' + E(e.dueAt) + '</span></div></div>' +
      '<div class="qcc-form-grid">' +
        QCC.field({
          id: 'evTrCat', label: '申请原因类型', type: 'select', required: true,
          options: TR_CATS, placeholder: '请选择'
        }) +
        '<div class="form-group qcc-field" data-field="evTrTo">' +
          '<label for="evTrTo">期望转给（可选）</label>' +
          '<select id="evTrTo">' + transferToOptions(e) + '</select>' +
          '<div class="qcc-hint">同科室人员排在前面；留空则由审核人指定接收人。</div>' +
          '<div class="field-error"></div></div>' +
        QCC.field({
          id: 'evTrReason', label: '具体说明', type: 'textarea', required: true, wide: true,
          placeholder: '说明为什么这条事件不应由你处理、依据是什么，便于审核人判断该转给谁'
        }) +
      '</div>' +
      QCC.alert('提交后事件仍在你的待办中，直到审核人同意转派；期间请继续跟进，避免超时升级。', 'info');
    trModal = QCC.modal({
      title: '申请转派 · ' + e.id,
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evTransferSubmit" data-arg="' + E(e.id) + '">提交申请</button>',
      onClose: function () { trModal = null; }
    });
  };
  QCC.evTransferSubmit = function (eventId) {
    var root = trModal ? trModal.el : null;
    if (!root) return;
    clearErrors(root);
    var cat = selectValue(el('evTrCat'));
    var reason = (el('evTrReason') && el('evTrReason').value || '').trim();
    if (!cat) formError(root, 'evTrCat', '请选择申请原因类型');
    if (!reason) formError(root, 'evTrReason', '请填写具体说明');
    if (!cat || !reason) { focusFirstError(root); return; }
    var res = QCC.transition(eventId, 'transferRequest', {
      category: cat, reason: reason, toId: selectValue(el('evTrTo'))
    });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    trModal.close();
    QCC.toast('转派申请已提交，等待审核人处理；期间事件仍由你负责');
    QCC.rerender();
  };
  QCC.evTransferCancel = function (eventId) {
    QCC.confirm({
      title: '撤回转派申请',
      body: '<div>撤回后事件继续由你负责，之后可再次发起申请。是否撤回？</div>',
      okText: '确认撤回',
      onOk: function () {
        var res = QCC.transition(eventId, 'transferCancel', {});
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('转派申请已撤回');
        QCC.rerender();
        return true;
      }
    });
  };
  /* 同意：打开选人弹窗，默认落在申请人指定的人，审核人可改选 */
  QCC.evTransferApprove = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e || !e.transfer || e.transfer.status !== 'pending') { QCC.toast('没有待处理的转派申请', 'error'); return; }
    openPick(eventId, '转派申请通过 · ' + eventId, 'approve');
  };
  QCC.evTransferReject = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e || !e.transfer || e.transfer.status !== 'pending') { QCC.toast('没有待处理的转派申请', 'error'); return; }
    trModal = QCC.modal({
      title: '驳回转派申请 · ' + e.id,
      body: '<div class="form-group" data-field="evTrReject"><label><span class="qcc-req">*</span>驳回原因</label>' +
        '<textarea id="evTrRejectNote" placeholder="说明为什么不予转派，例如：该问题属本科室职责范围。责任人会看到这段话"></textarea>' +
        '<div class="field-error"></div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="evTransferRejectOk" data-arg="' + E(eventId) + '">确认驳回</button>',
      onClose: function () { trModal = null; }
    });
  };
  QCC.evTransferRejectOk = function (eventId) {
    var root = trModal ? trModal.el : null;
    if (!root) return;
    var box = el('evTrRejectNote');
    var note = (box && box.value || '').trim();
    if (!note) {
      var grp = root.querySelector('.form-group[data-field="evTrReject"]');
      if (grp) {
        grp.classList.add('invalid');
        var err = grp.querySelector('.field-error');
        if (err) err.textContent = '请填写驳回原因';
      }
      if (box) box.focus();
      return;
    }
    var res = QCC.transition(eventId, 'transferResolve', { approve: false, note: note });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    trModal.close();
    QCC.toast('转派申请已驳回，事件仍由 ' + res.event.ownerName + ' 负责');
    QCC.rerender();
  };

  /* ---- 延期申请（责任人 → 审核人） ----
     时限内确实办不完的事总要有个正规出口：等原始资料、需随访核实。
     没有它，责任人只能看着事件超时升级，审核人也分不清「拖着不办」和「确实办不完」。 */
  var EXT_CATS = ['等待原始资料', '需患者随访核实', '需跨科室协同', '系统或数据问题', '其他'];
  var EXT_STATUS = { approved: '已批准', rejected: '已驳回', cancelled: '已撤回', superseded: '已失效' };
  function canRequestExtend(e) {
    return !!e && e.ownerId && QCC.role() === 'owner' && isMyEvent(e) &&
      (e.status === '处理中' || e.status === '已升级') &&
      !(e.extension && e.extension.status === 'pending') &&
      (e.extensionCount || 0) < QCC.EXTEND_MAX;
  }
  function extensionCard(e) {
    var x = e.extension;
    if (!x) return '';
    var isMine = QCC.role() === 'owner' && isMyEvent(e);
    var canResolve = QCC.can('event.verify');
    var pending = x.status === 'pending';
    var head = '延期申请' + (pending ? '（待审批）' : '（' + (EXT_STATUS[x.status] || x.status) + '）');
    var body = trRow('申请延长', E(x.hours + ' 小时') +
        '<span class="qcc-muted">（' + (x.until ? '新时限至 ' + E(x.until) : '批准后从批准时刻起算') + '）</span>') +
      trRow('申请事由', E((x.category ? x.category + '：' : '') + x.reason)) +
      trRow('申请人 / 时间', E(x.by + ' · ' + x.at));
    var foot = '';
    if (pending) {
      if (isMine) {
        foot = '<span class="qcc-muted">等待审核人审批；审批时限内超时暂不升级，事件仍由你负责</span>' +
          opBtn('撤回申请', 'evExtendCancel', e.id);
      }
      if (canResolve) {
        foot = '<span class="qcc-muted">请核对申请事由后决定</span>' +
          opBtn('批准延期', 'evExtendApprove', e.id, 'btn-primary') +
          opBtn('驳回申请', 'evExtendReject', e.id, 'btn-danger');
      }
    } else {
      var result = x.status === 'approved' ? '已批准，处理时限延至 ' + (x.until || '—')
        : x.status === 'rejected' ? '驳回原因：' + (x.rejectNote || '—')
        : x.status === 'cancelled' ? '申请人主动撤回'
        : '事件已转派或已提交修正，本申请自动失效';
      body += trRow('处理结果', E(result));
      if (x.resolvedBy) body += trRow('处理人 / 时间', E(x.resolvedBy + ' · ' + x.resolvedAt));
    }
    return '<div class="panel qce-transfer is-' + E(x.status) + '"><div class="panel-header"><span>' + E(head) + '</span>' +
      '<span class="qce-tr-foot">' + foot + '</span></div><div class="panel-body">' + body + '</div></div>';
  }
  QCC.evExtendNew = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    /* 入口与数据层同一口径；被挡下时说清楚是哪一条不满足 */
    if (!e.ownerId || QCC.role() !== 'owner' || !isMyEvent(e)) { QCC.toast('只有事件的责任人本人可以申请延期', 'error'); return; }
    if (e.status !== '处理中' && e.status !== '已升级') { QCC.toast('仅「处理中 / 已升级」事件可申请延期', 'error'); return; }
    if (e.extension && e.extension.status === 'pending') { QCC.toast('已有待审批的延期申请，请等待审核人处理', 'error'); return; }
    if ((e.extensionCount || 0) >= QCC.EXTEND_MAX) { QCC.toast('同一事件最多申请延期 ' + QCC.EXTEND_MAX + ' 次', 'error'); return; }
    var used = e.extensionCount || 0;
    var body = '<div class="qce-pick-ctx"><div class="qce-pick-ctxsum">' + E(e.summary) + '</div>' +
      '<div class="qce-pick-ctxmeta"><span>当前时限至 <b>' + E(e.dueAt) + '</b></span>' + QCC.statusBadge(e.status) +
        QCC.sevBadge(e.severity) + '<span>责任人 <b>' + E(e.ownerName) + '</b></span></div></div>' +
      '<div class="qcc-form-grid">' +
        QCC.field({
          id: 'evExHours', label: '申请延长', type: 'select', required: true, placeholder: '请选择',
          options: QCC.EXTEND_HOURS.map(function (h) { return { value: String(h), label: '延长 ' + h + ' 小时' }; }),
          hint: '批准后，新时限 = 批准时刻 + 延长时长'
        }) +
        QCC.field({ id: 'evExCat', label: '事由类型', type: 'select', required: true, options: EXT_CATS, placeholder: '请选择' }) +
        QCC.field({
          id: 'evExReason', label: '具体说明', type: 'textarea', required: true, wide: true,
          placeholder: '说明为什么在时限内办不完、已经做了哪些工作、预计何时能完成'
        }) +
      '</div>' +
      QCC.alert('提交后事件仍在你的待办中；审核人审批时限为 ' + QCC.STAGE_SLA.extend + ' 小时，期间超过原处理时限暂不升级；' +
        '逾期仍未批准的，事件照常升级。驳回后若已超时，同样会被升级。' +
        '同一事件最多申请 ' + QCC.EXTEND_MAX + ' 次（已申请 ' + used + ' 次）。', 'info');
    trModal = QCC.modal({
      title: '申请延期 · ' + e.id,
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evExtendSubmit" data-arg="' + E(e.id) + '">提交申请</button>',
      onClose: function () { trModal = null; }
    });
  };
  QCC.evExtendSubmit = function (eventId) {
    var root = trModal ? trModal.el : null;
    if (!root) return;
    clearErrors(root);
    var hours = selectValue(el('evExHours'));
    var cat = selectValue(el('evExCat'));
    var reason = (el('evExReason') && el('evExReason').value || '').trim();
    if (!hours) formError(root, 'evExHours', '请选择需要延长的时间');
    if (!cat) formError(root, 'evExCat', '请选择事由类型');
    if (!reason) formError(root, 'evExReason', '请填写具体说明');
    if (!hours || !cat || !reason) { focusFirstError(root); return; }
    var res = QCC.transition(eventId, 'extendRequest', { hours: Number(hours), category: cat, reason: reason });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    trModal.close();
    QCC.toast('延期申请已提交，等待审核人审批；期间超时暂不升级');
    QCC.rerender();
  };
  QCC.evExtendCancel = function (eventId) {
    QCC.confirm({
      title: '撤回延期申请',
      body: '<div>撤回后事件按原时限计算，已接近或超过时限的会被升级。是否撤回？</div>',
      okText: '确认撤回',
      onOk: function () {
        var res = QCC.transition(eventId, 'extendCancel', {});
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('延期申请已撤回');
        QCC.rerender();
        return true;
      }
    });
  };
  /* 批准：可填审批意见；弹窗里直接写出批准后的新时限，避免批的人不知道自己批了什么 */
  QCC.evExtendApprove = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e || !e.extension || e.extension.status !== 'pending') { QCC.toast('没有待审批的延期申请', 'error'); return; }
    var until = QCC.fmt(new Date(Date.now() + e.extension.hours * 3600000));
    var esc = e.status === '已升级';
    trModal = QCC.modal({
      title: '批准延期 · ' + e.id,
      body: '<div class="qce-pick-ctx"><div class="qce-pick-ctxsum">' + E(e.summary) + '</div>' +
        '<div class="qce-pick-ctxmeta"><span>申请延长 <b>' + E(e.extension.hours) + ' 小时</b></span>' +
        '<span>事由：' + E((e.extension.category ? e.extension.category + '：' : '') + e.extension.reason) + '</span></div></div>' +
        QCC.alert('批准后处理时限延至 ' + E(until) + (esc ? '，事件的升级态随之解除' : '') + '。', 'info') +
        '<div class="form-group" data-field="evExNote"><label>审批意见（可选）</label>' +
        '<textarea id="evExNote" placeholder="例如：同意，请于新时限前提交修正"></textarea></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evExtendApproveOk" data-arg="' + E(eventId) + '">确认批准</button>',
      onClose: function () { trModal = null; }
    });
  };
  QCC.evExtendApproveOk = function (eventId) {
    var note = el('evExNote') && el('evExNote').value || '';
    var res = QCC.transition(eventId, 'extendResolve', { approve: true, note: note.trim() });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    trModal.close();
    QCC.toast('已批准延期，处理时限延至 ' + res.event.dueAt + '，已通知 ' + res.event.ownerName);
    QCC.rerender();
  };
  QCC.evExtendReject = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e || !e.extension || e.extension.status !== 'pending') { QCC.toast('没有待审批的延期申请', 'error'); return; }
    var overdue = QCC.countdown(e.dueAt).cls === 'qcc-cd-over';
    trModal = QCC.modal({
      title: '驳回延期申请 · ' + e.id,
      body: '<div class="qce-pick-ctx"><div class="qce-pick-ctxsum">' + E(e.summary) + '</div>' +
        '<div class="qce-pick-ctxmeta"><span>申请延长 <b>' + E(e.extension.hours) + ' 小时</b></span>' +
        '<span>事由：' + E((e.extension.category ? e.extension.category + '：' : '') + e.extension.reason) + '</span></div></div>' +
        (overdue ? QCC.alert('该事件已超过原时限。驳回后，下一次超时扫描会将它升级并通知责任人与督办人。', 'danger') : '') +
        '<div class="form-group" data-field="evExReject"><label><span class="qcc-req">*</span>驳回原因</label>' +
        '<textarea id="evExRejectNote" placeholder="说明为什么不同意延期，例如：该问题可在原时限内处理完毕。责任人会看到这段话"></textarea>' +
        '<div class="field-error"></div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="evExtendRejectOk" data-arg="' + E(eventId) + '">确认驳回</button>',
      onClose: function () { trModal = null; }
    });
  };
  QCC.evExtendRejectOk = function (eventId) {
    var root = trModal ? trModal.el : null;
    if (!root) return;
    var box = el('evExRejectNote');
    var note = (box && box.value || '').trim();
    if (!note) {
      var grp = root.querySelector('.form-group[data-field="evExReject"]');
      if (grp) {
        grp.classList.add('invalid');
        var err = grp.querySelector('.field-error');
        if (err) err.textContent = '请填写驳回原因';
      }
      if (box) box.focus();
      return;
    }
    var res = QCC.transition(eventId, 'extendResolve', { approve: false, note: note });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    trModal.close();
    QCC.toast('延期申请已驳回，已通知 ' + res.event.ownerName);
    QCC.rerender();
  };

  /* ---- 负载再平衡（审核人 / 管理员） ---- */
  var rbMoves = [];
  /* 在岗操作：休假的人名下若还压着在办事件，给出「交接」入口 */
  function dutyCell(s) {
    if (!QCC.isOnDuty(s)) {
      var open = QCC.openEventsOf(s.id).length;
      return (open ? '<button type="button" class="btn btn-ghost btn-xs" data-qcc="evHandoverOpen" data-arg="' + E(s.id) +
        '">交接在办 ' + open + ' 条</button> ' : '') +
        '<button type="button" class="btn btn-ghost btn-xs" data-qcc="evDutyOn" data-arg="' + E(s.id) + '">恢复在岗</button>';
    }
    return '<button type="button" class="btn btn-ghost btn-xs" data-qcc="evDutyLeave" data-arg="' + E(s.id) + '">标记休假</button>';
  }
  function loadTableHtml() {
    var rows = '', groups = {};
    QCC.STAFF.forEach(function (s) {
      var k = s.dept + '|' + s.hospital;
      (groups[k] = groups[k] || []).push(s);
    });
    Object.keys(groups).forEach(function (k) {
      var dept = k.split('|')[0], hosp = k.split('|')[1];
      groups[k].forEach(function (s, i) {
        var l = QCC.loadOf(s.id);
        var lv = QCC.loadLevel(l.open);
        var off = !QCC.isOnDuty(s);
        /* 休假的人不接新单，但名下可能还压着旧的：要照实显示，不能记成「—」 */
        var stuck = off ? QCC.openEventsOf(s.id).length : 0;
        /* 填了预计返岗日期的写出来；日期已过还没恢复在岗的标「已到期」 */
        var lvInfo = off ? (QCC.db.staffLeave || {})[s.id] : null;
        var leaveInfo = lvInfo && lvInfo.until
          ? '<span class="qcc-muted"> 至 ' + E(lvInfo.until.slice(5)) + '</span>' +
            (lvInfo.until < QCC.today() ? ' <span class="badge badge-danger">已到期，请确认</span>' : '')
          : '';
        var state = off ? '<span class="qce-tag-off">休假中</span>' + leaveInfo +
            (stuck ? ' <span class="badge badge-danger">在办 ' + stuck + ' 条待交接</span>' : '')
          : (lv.key === 'ok' ? '<span class="badge badge-success">正常</span>'
            : '<span class="badge ' + (lv.key === 'max' ? 'badge-danger' : 'badge-orange') + '">' + lv.label + '</span>');
        rows += '<tr' + (lv.key === 'max' || stuck ? ' class="qcc-row-high"' : '') + '>' +
          (i === 0 ? '<td rowspan="' + groups[k].length + '">' + E(dept) + '</td>' +
            '<td rowspan="' + groups[k].length + '">' + E(hosp) + '</td>' : '') +
          '<td>' + E(s.name) + (s.title ? '<span class="qcc-muted"> · ' + E(s.title) + '</span>' : '') + '</td>' +
          '<td class="qcc-mono">' + (off && !stuck ? '—' : l.open) + '</td>' +
          '<td class="qcc-mono">' + (off && !stuck ? '—' : l.escalated) + '</td>' +
          '<td>' + state + '</td>' +
          '<td class="qcc-nowrap">' + dutyCell(s) + '</td></tr>';
      });
    });
    return '<div class="table-wrap"><table class="data-table qce-load-table"><thead><tr>' +
      '<th>科室</th><th>机构</th><th>责任人</th><th>在办</th><th>已升级</th><th>状态</th><th>在岗</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="qcc-hint">休假的人不会被派新事件；标记休假时，系统会列出其名下在办事件并建议接收人。</div>';
  }
  function movesTableHtml(moves) {
    return '<div class="table-wrap"><table class="data-table qce-plan-table"><thead><tr>' +
      '<th>事件编号</th><th>描述摘要</th><th>原责任人</th><th>转给</th><th>处理时限</th>' +
      '</tr></thead><tbody>' + moves.map(function (m) {
        return '<tr><td class="qcc-mono qcc-nowrap">' + E(m.event.id) + '</td>' +
          '<td class="qce-td-sum" title="' + E(m.event.summary) + '">' + E(m.event.summary) + '</td>' +
          '<td>' + E(m.from.name) + '<span class="qcc-muted">（当前在办 ' + QCC.loadOf(m.from.id).open + '）</span></td>' +
          '<td><b>' + E(m.to.name) + '</b><span class="qcc-muted">（当前在办 ' + QCC.loadOf(m.to.id).open + '）</span></td>' +
          '<td class="qcc-nowrap">' + E(m.event.dueAt) + '<span class="qcc-muted">（不变）</span></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  /* ---- 人员与在岗（审核人 / 管理员） ----
     在岗状态原先写死在人员目录里，界面上改不了：人休没休假直接决定能不能派给他，
     这个入口要和派单动作挨着。标记休假时若名下有在办事件，先进交接弹窗。 */
  var stModal = null;
  QCC.evStaff = function () {
    if (!QCC.can('event.assign')) return;
    var body = '';
    var stuck = dutyStuckText();
    if (stuck) body += QCC.alert(stuck + '。在「在岗」一列点「交接在办」。', 'danger');
    var leaveDue = leaveDueText();
    if (leaveDue) body += QCC.alert(leaveDue + '。在「在岗」一列点「恢复在岗」。', 'danger');
    var over = QCC.overloadedDepts(unassignedEvents());
    if (over.length) {
      body += QCC.alert('以下责任科室的在岗人员都已到负荷预警线（在办 ≥ ' + QCC.LOAD_WARN + '）：' +
        over.map(function (o) { return o.dept + '（待指派 ' + o.count + ' 条）'; }).join('、') +
        '。系统仍会派给其中最空的人，如需跨科室分流请在选人时改选。');
    }
    body += '<div class="qce-rb-title">人员负载（在办 = 处理中 + 已升级）</div>' + loadTableHtml();
    if (stModal) stModal.close();
    stModal = QCC.modal({
      title: '人员与在岗',
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>',
      onClose: function () { stModal = null; }
    });
  };
  QCC.evDutyLeave = function (staffId) {
    var s = staffById(staffId);
    if (!s) return;
    if (!QCC.openEventsOf(staffId).length) {
      QCC.confirm({
        title: '标记休假 · ' + s.name,
        body: '<div>' + E(s.name + '（' + s.dept + '）名下没有在办事件。标记后不会再派新事件给他，直到恢复在岗。') + '</div>' +
          leaveUntilInput(),
        okText: '确认标记休假',
        onOk: function () {
          if (!leaveUntilValid()) return false;
          var until = leaveUntilValue();
          QCC.setDuty(staffId, 'leave', until);
          QCC.toast(s.name + ' 已标记为休假' + (until ? '，预计 ' + until.slice(5) + ' 返岗' : ''));
          QCC.rerender();
          return true;
        }
      });
      return;
    }
    openHandover(s, true);
  };
  QCC.evDutyOn = function (staffId) {
    var s = staffById(staffId);
    if (!s) return;
    var open = QCC.openEventsOf(staffId).length;
    QCC.confirm({
      title: '恢复在岗 · ' + s.name,
      body: '<div>恢复后可以接单' + (open ? '；其名下仍有 ' + open + ' 条在办事件，会重新进入他的待办' : '') + '。</div>',
      okText: '确认恢复在岗',
      onOk: function () {
        QCC.setDuty(staffId, '');
        QCC.toast(s.name + ' 已恢复在岗，可以接单');
        QCC.rerender();
        return true;
      }
    });
  };
  QCC.evHandoverOpen = function (staffId) {
    var s = staffById(staffId);
    if (s) openHandover(s, false);
  };

  /* 交接弹窗：逐条列出在办事件与建议接收人，可改选，也可留空（暂不交接） */
  var hoModal = null, hoStaff = null, hoMarkLeave = false;
  function handoverOptions(staffId, e, selectedId) {
    var others = function (o) { return QCC.isOnDuty(o) && o.id !== staffId; };
    var byLoad = function (a, b) { return QCC.loadOf(a.id).open - QCC.loadOf(b.id).open; };
    var same = QCC.STAFF.filter(function (o) { return others(o) && o.dept === e.dept && o.hospital === e.hospital; }).sort(byLoad);
    var dept = QCC.STAFF.filter(function (o) { return others(o) && o.dept === e.dept && o.hospital !== e.hospital; }).sort(byLoad);
    var fbDepts = QCC.DEPT_FALLBACK[e.dept] || [];
    var fb = QCC.STAFF.filter(function (o) { return others(o) && fbDepts.indexOf(o.dept) >= 0; }).sort(byLoad);
    var rest = QCC.STAFF.filter(function (o) {
      return others(o) && o.dept !== e.dept && fbDepts.indexOf(o.dept) < 0;
    }).sort(byLoad);
    var opt = function (o) {
      return '<option value="' + E(o.id) + '"' + (o.id === selectedId ? ' selected' : '') + '>' +
        E(o.name + '（' + o.dept + ' · 在办 ' + QCC.loadOf(o.id).open + '）') + '</option>';
    };
    var grp = function (label, list) { return list.length ? '<optgroup label="' + E(label) + '">' + list.map(opt).join('') + '</optgroup>' : ''; };
    return '<option value="">暂不交接（保留在 ' + E(QCC.staffOf(staffId).name) + ' 名下）</option>' +
      grp('同科室 · 同机构', same) + grp('本科室 · 其他机构', dept) + grp('代管科室', fb) + grp('其他科室', rest);
  }
  /* 交接行下方只留推荐理由里「例外」的那半句（过载 / 代管 / 审核人兜底），
     「在办最少」是默认规则，每行都写一遍只会把表格撑高 */
  function shortReason(reason) {
    var parts = String(reason || '').split('；');
    if (parts.length > 1 && /在办最少$/.test(parts[0])) parts.shift();
    return parts.join('；') || '在办最少';
  }
  function openHandover(s, markLeave) {
    var plan = QCC.handoverPlan(s.id);
    hoStaff = s;
    hoMarkLeave = markLeave;
    var rows = plan.map(function (p) {
      return '<tr><td class="qcc-mono qcc-nowrap">' + E(p.event.id) + '</td>' +
        '<td class="qce-td-sum" title="' + E(p.event.summary) + '">' + E(p.event.summary) + '</td>' +
        '<td>' + QCC.statusBadge(p.event.status) + ' ' + QCC.sevBadge(p.event.severity) + '</td>' +
        '<td class="qce-ho-cell"><select class="qce-ho-sel" data-ev="' + E(p.event.id) + '">' +
          handoverOptions(s.id, p.event, p.staff ? p.staff.id : '') + '</select>' +
          '<div class="qcc-muted">' + E(shortReason(p.reason)) + '</div></td></tr>';
    }).join('');
    var lead = markLeave
      ? s.name + ' 名下有 ' + plan.length + ' 条在办事件。休假期间需要有同事接手：确认后事件转给接收人，' +
        '处理时限从交接时刻重新起算，升级态解除，双方都会收到通知。'
      : s.name + ' 正在休假，名下仍有 ' + plan.length + ' 条在办事件，建议交接给同事。';
    hoModal = QCC.modal({
      title: (markLeave ? '休假交接' : '交接在办') + ' · ' + s.name,
      wide: true,
      body: QCC.alert(lead) +
        (markLeave ? leaveUntilInput() : '') +
        '<div class="table-wrap"><table class="data-table qce-plan-table qce-ho-table"><thead><tr>' +
        '<th>事件编号</th><th>描述摘要</th><th>状态</th><th>接收人</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        (markLeave ? '<button type="button" class="btn btn-ghost" data-qcc="evHandoverSkip">直接休假，暂不交接</button>' : '') +
        '<button type="button" class="btn btn-primary" data-qcc="evHandoverOk">确认交接</button>',
      onClose: function () { hoModal = null; hoStaff = null; }
    });
  }
  function handoverMoves() {
    var moves = [];
    if (!hoModal) return moves;
    Array.prototype.slice.call(hoModal.el.querySelectorAll('.qce-ho-sel')).forEach(function (sel) {
      moves.push({ eventId: sel.getAttribute('data-ev'), toId: sel.value || '' });
    });
    return moves;
  }
  QCC.evHandoverOk = function () {
    if (!hoStaff) return;
    if (!leaveUntilValid()) return;
    var until = leaveUntilValue();
    var moves = handoverMoves();
    var staffId = hoStaff.id, name = hoStaff.name, mark = hoMarkLeave;
    var res = QCC.runHandover(staffId, moves, mark, until);
    hoModal.close();
    if (stModal) stModal.close();
    QCC.toast('已交接 ' + res.done + ' 条' + (res.kept ? '，' + res.kept + ' 条仍留在 ' + name + ' 名下' : '') +
      (mark ? '；' + name + ' 已标记为休假' + (until ? '，预计 ' + until.slice(5) + ' 返岗' : '') : '') +
      (res.failed.length ? '；' + res.failed.length + ' 条未成功：' + res.failed[0].msg : ''),
      res.failed.length ? 'error' : 'success');
    QCC.rerender();
  };
  QCC.evHandoverSkip = function () {
    if (!hoStaff) return;
    if (!leaveUntilValid()) return;
    var until = leaveUntilValue();
    var staffId = hoStaff.id, name = hoStaff.name;
    hoModal.close();
    if (stModal) stModal.close();
    QCC.setDuty(staffId, 'leave', until);
    QCC.toast(name + ' 已标记为休假；其名下的在办事件仍保留，可在「人员与在岗」里交接', 'error');
    QCC.rerender();
  };

  QCC.evRebalance = function () {
    if (!QCC.can('event.assign')) return;
    var moves = QCC.rebalancePlan();
    /* 可操作的内容放前面：调整建议在上，负载总览作为依据在下 */
    var body = '';
    if (moves.length) {
      body += '<div class="qce-rb-title">建议调整 ' + moves.length + ' 条</div>' +
        QCC.alert('只调整「处理中」事件：不重算处理时限，原责任人与新责任人都会收到通知；已升级、有待处理转派申请的事件不参与。', 'info') +
        movesTableHtml(moves);
    } else {
      body += '<div class="qce-rb-title">调整建议</div>' +
        QCC.alert('同一科室、同一机构内的在岗责任人负载已均衡，无需调整。', 'info');
    }
    body += '<div class="qce-rb-title">责任人负载（在办 = 处理中 + 已升级）</div>' + loadTableHtml();
    rbMoves = moves;
    rbModal = QCC.modal({
      title: '负载再平衡',
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>' + (moves.length ? '取消' : '关闭') + '</button>' +
        (moves.length ? '<button type="button" class="btn btn-primary" data-qcc="evRebalanceOk">确认调整 ' + moves.length + ' 条</button>' : ''),
      onClose: function () { rbModal = null; rbMoves = []; }
    });
  };
  QCC.evRebalanceOk = function () {
    var res = QCC.runRebalance(rbMoves);
    rbModal.close();
    QCC.toast('负载再平衡完成：已调整 ' + res.done + ' 条' +
      (res.failed.length ? '，' + res.failed.length + ' 条未成功：' + res.failed[0].msg : ''),
      res.failed.length ? 'error' : 'success');
    QCC.rerender();
  };

  /* ---- 详情页状态流转 ---- */
  QCC.evFixToggle = function (eventId) {
    fixOpenFor = fixOpenFor === eventId ? '' : eventId;
    QCC.rerender();
  };
  QCC.evFixCancel = function () {
    fixOpenFor = '';
    QCC.rerender();
  };
  QCC.evFixSubmit = function (eventId) {
    var ev0 = QCC.findEvent(eventId);
    var isModes = !!(ev0 && ev0.sourceLane === 'missing' && ev0.sourceRule === '__modes');

    var after = (el('evFixAfter') && el('evFixAfter').value || '').trim();
    var reason = (el('evFixReason') && el('evFixReason').value || '').trim();
    var fileEl = el('evFixFile');
    var attach = fileEl && fileEl.files && fileEl.files[0] ? fileEl.files[0].name : '';

    /* 六类治疗方式：逐项收集，至少填一项 */
    var modesVal = null;
    if (isModes) {
      modesVal = {};
      var modeLabels = ['手术', '放疗', '化疗', '靶向', '免疫', '内分泌'];
      var picked = [];
      for (var i = 0; i < 6; i++) {
        var sel = el('evFixMode' + i);
        var v = sel ? String(sel.value || '').trim() : '';
        if (v) { modesVal['mode' + i] = v; picked.push(modeLabels[i] + '：' + v); }
      }
      after = picked.join('，');
    }

    var page = document.querySelector('.qcc-page');
    /* 校验：修正后数据、原因都必填，错误提示贴在对应字段下 */
    if (page) {
      clearErrors(page);
      if (isModes && !after) formError(page, 'evFixModes', '请至少填写一项治疗方式');
      if (!isModes && !after) formError(page, 'evFixAfter', '请填写修正后数据');
      if (!reason) formError(page, 'evFixReason', '请填写修正原因');
      if (!after || !reason) { focusFirstError(page); return; }
    }
    if (!after || !reason) { QCC.toast('修正后数据与原因均必填', 'error'); return; }

    var e = QCC.findEvent(eventId);

    /* 缺失字段类事件：修正值必须落进画像，否则问题仍在、审核永远过不了。
       这一步写进 spQcSuppSet，spProfileRead 立即读到新值，回查 hasIssue 变 false。
       写完必须回读确认——补录值被 spProfileRead 判为仍缺失（如写了「不详」），
       说明这个值没用，不能让它带着「已修正」的状态流到审核人那里。 */
    if (e && e.sourceLane === 'missing' && window.SP_QC_API && window.SP_QC_API.supplement) {
      var evId = (e.recordRef || {}).recordId;
      /* __modes 传对象（六项），其余传单值 */
      var writeVal = isModes ? modesVal : after;
      var wr = window.SP_QC_API.supplement(evId, e.sourceRule, writeVal, { by: QCC.currentUserLabel() });
      if (!wr.ok) { QCC.toast(wr.msg, 'error'); return; }
      if (wr.state === 'missing') {
        QCC.toast(wr.text || '该值写入后仍被判为未记录，请填写有效值后重试', 'error');
        return;
      }
    }

    var res = QCC.submitCorrection(eventId, {
      before: e ? recordSnapshot(e) : '',
      after: after,
      reason: reason,
      attachment: attach
    });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    fixOpenFor = '';
    QCC.toast(e && e.sourceLane === 'missing'
      ? '已补录到画像并提交，事件状态流转为「已修正」，等待审核'
      : '修正已提交，事件状态流转为「已修正」，等待审核');
    QCC.rerender();
  };

  QCC.evEscalate = function (eventId) {
    QCC.confirm({
      title: '手动升级事件',
      danger: true,
      body: '<div>升级后该事件将标记为高优先级，并触发上级通知；状态由「处理中」变为「已升级」。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">事件：' + E(eventId) + '</div>',
      okText: '确认升级',
      onOk: function () {
        var res = QCC.transition(eventId, 'escalate', { note: '人工升级，触发上级通知' });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('事件已升级');
        QCC.rerender();
        return true;
      }
    });
  };

  QCC.evVerifyPass = function (eventId) {
    var e0 = QCC.findEvent(eventId);
    /* 职责分离的提醒：审核人验证自己提交的修正，等于自己审自己。
       原型阶段不硬拦（种子数据里就有这类历史记录），但必须让操作人看见并留痕。 */
    var selfReview = !!(e0 && e0.ownerId && QCC.role() === 'reviewer' && e0.ownerId === QCC.REVIEWER_ID);
    QCC.confirm({
      title: '验证通过',
      body: '<div>确认本次修正已核实无误？通过后事件状态变为「已验证」，由管理员关闭归档。</div>' +
        (selfReview ? QCC.alert('注意：这条修正由你本人（' + E(e0.ownerName) +
          '）提交。按职责分离原则应由他人验证；继续操作将在时间线上记为「本人复核」。', 'danger') : ''),
      okText: '验证通过',
      onOk: function () {
        var res = QCC.transition(eventId, 'verify', {
          pass: true, note: selfReview ? '本人复核：提交人与验证人相同' : '修正内容核实无误'
        });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('验证通过');
        QCC.rerender();
        return true;
      }
    });
  };

  var verifyModal = null;
  QCC.evVerifyFail = function (eventId) {
    verifyModal = QCC.modal({
      title: '验证不通过',
      body: '<div class="form-group" data-field="evReject"><label><span class="qcc-req">*</span>驳回原因</label>' +
        '<textarea id="evRejectReason" placeholder="说明不通过的原因，退回责任人重新修正"></textarea>' +
        '<div class="field-error"></div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="evVerifyFailOk" data-arg="' + E(eventId) + '">确认驳回</button>',
      onClose: function () { verifyModal = null; }
    });
  };
  QCC.evVerifyFailOk = function (id) {
    if (!verifyModal) return;
    var root = verifyModal.el;
    var box = el('evRejectReason');
    var reason = (box && box.value || '').trim();
    if (!reason) {
      var grp = root.querySelector('.form-group[data-field="evReject"]');
      if (grp) {
        grp.classList.add('invalid');
        var err = grp.querySelector('.field-error');
        if (err) err.textContent = '请填写驳回原因';
      }
      if (box) box.focus();
      return;
    }
    var res = QCC.transition(id, 'verify', { pass: false, rejectReason: reason });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    verifyModal.close();
    QCC.toast('已驳回，事件退回「处理中」');
    QCC.rerender();
  };

  QCC.evClose = function (eventId) {
    QCC.confirm({
      title: '关闭事件',
      body: '<div>关闭后该事件转为只读，整条时间线作为闭环记录长期留存。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">事件：' + E(eventId) + '</div>',
      okText: '关闭事件',
      onOk: function () {
        var res = QCC.transition(eventId, 'close', { note: '闭环归档' });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('事件已关闭');
        QCC.rerender();
        return true;
      }
    });
  };

  QCC.evGoPatient = function (recordId) {
    /* 优先按记录定位患者，取不到时退到专科画像患者列表 */
    var rec = findRecord(recordId);
    if (rec && typeof window._spGoPatient === 'function') {
      window._spGoPatient(rec.id);
      return;
    }
    go('sp-patients');
  };

  /* 手动触发来源同步：责任人补完数据后不必等下次切页 */
  QCC.evSyncSource = function () {
    if (!QCC.sources) return;
    var r = QCC.sources.sync();
    QCC.toast('同步完成：新增 ' + (r.created || 0) + ' 条' +
      (r.reopened ? '，重新打开 ' + r.reopened + ' 条' : '') +
      (r.failed ? '，失败 ' + r.failed + ' 条' : ''));
    QCC.rerender();
  };

  /* 打开画像原始数据：定位到该瘤例的「数据质检与补录」抽屉，
     责任人据此核对到底哪条原始记录有问题，而不是只看事件描述。 */
  QCC.evOpenOrigin = function (eventId) {
    if (!QCC.sources || typeof QCC.sources.openOrigin !== 'function') {
      QCC.toast('接入层未加载，无法跳转原始数据', 'error');
      return;
    }
    if (!QCC.sources.openOrigin(eventId)) QCC.toast('该事件未关联可回查的画像记录', 'error');
  };

  /* ---- P03 表单联动 ---- */
  QCC.evSevHint = function (node) {
    var sev = node && node.value ? node.value : readSev();
    var sla = (QCC.SEVERITY_META[sev] || {}).sla || 72;
    var box = el('evSlaHint');
    if (!box) return;
    box.className = 'qce-sla' + (sev === '严重' ? ' is-danger' : (sev === '重要' ? ' is-warn' : ''));
    box.innerHTML = '处理时限：<b>' + sla + ' 小时</b>' + (sev === '严重' ? '（严重事件立即通知）' : '');
  };

  QCC.evRecSearch = function (q) {
    var box = el('evRecResults');
    if (box) box.innerHTML = recResults(q);
  };

  QCC.evRecPick = function (recordId) {
    var rec = findRecord(recordId);
    if (!rec || !p03) return;
    p03.recordRef = { patient: rec.patient || '', cardNo: rec.reportCardNo || '', recordId: rec.id || '' };
    var picked = el('evRecPicked');
    if (picked) {
      picked.className = 'qce-picked';
      picked.innerHTML = '已关联：<b>' + E(rec.patient || '—') + '</b>' +
        '<span class="qcc-muted"> ｜ 报告卡 ' + E(rec.reportCardNo || '—') + ' ｜ ' + E(rec.hospital || '') + '</span>';
    }
    var results = el('evRecResults');
    if (results) results.innerHTML = '';
    var search = el('evRecSearch');
    if (search) search.value = '';
    var dept = el('evDept');
    /* 关联记录后给科室一个默认值（用户可改）：缺病理依据 → 病理科；
       否则取该就诊机构的第一位人员所属科室。 */
    if (!selectValue(dept)) {
      var sameHosp = QCC.STAFF.filter(function (s) { return s.hospital === rec.hospital; });
      var guessDept = !rec.path ? '病理科' : (sameHosp.length ? sameHosp[0].dept : '');
      if (guessDept) { setSelect(dept, guessDept); QCC.evDeptChange(guessDept); }
    }
  };

  QCC.evDeptChange = function (dept) {
    var sel = el('evDoctor');
    if (!sel) return;
    var list = QCC.STAFF.filter(function (s) { return s.dept === dept; });
    sel.innerHTML = '<option value="">' + (list.length ? '请选择医生' : '该科室暂无医生') + '</option>' +
      list.map(function (s) {
        return '<option value="' + E(s.name) + '">' + E(s.name + '（' + s.hospital + '）') + '</option>';
      }).join('');
    /* 责任人候选随科室联动：换了科室，原先选的人可能根本不属于这个科室，
       留着不动就等于悄悄做了一次跨科室指派。 */
    var owner = el('evOwnerSel');
    if (owner) {
      var keep = selectValue(owner);
      var keepStaff = keep ? staffById(keep) : null;
      owner.innerHTML = ownerOptions('', keepStaff && keepStaff.dept === dept ? keep : '', dept);
    }
    var filter = el('evOwnerFilter');
    if (filter) filter.value = '';
    syncOwnerHint();
  };

  QCC.evOwnerFilter = function (q) {
    var sel = el('evOwnerSel');
    if (!sel) return;
    var keep = selectValue(sel);
    sel.innerHTML = ownerOptions(q, keep, selectValue(el('evDept')));
    if (keep) setSelect(sel, keep);
  };

  /* 选了责任人后刷新说明：跨科室、休假这些后果要在提交前讲清楚 */
  QCC.evOwnerPick = function () { syncOwnerHint(); };

  QCC.evAutoAssign = function () {
    var dept = selectValue(el('evDept'));
    if (!dept) { QCC.toast('请先选择所属科室，再自动分配', 'error'); return; }
    /* 早先直接取科室第一个人：同一科室的事件全压给同一个人，另一些人一直闲着。
       改为走壳层推荐：责任科室优先 → 在岗 → 在办最少。 */
    var rec = QCC.recommendOwner({ dept: dept, hospital: p03Hospital() });
    if (!rec) { QCC.toast('「' + dept + '」及其代管科室均无在岗人员，请手动指定或留空待分配', 'error'); return; }
    var filter = el('evOwnerFilter');
    if (filter) filter.value = '';
    var sel = el('evOwnerSel');
    if (sel) sel.innerHTML = ownerOptions('', rec.staff.id, dept);
    syncOwnerHint();
    QCC.toast('已自动分配：' + rec.staff.name + '（' + rec.staff.dept + ' · 在办 ' +
      QCC.loadOf(rec.staff.id).open + '）' + (rec.crossDept ? '，跨科室代管' : ''));
  };

  QCC.evCreateOk = function () {
    var sev = readSev();
    if (sev === '严重') {
      QCC.confirm({
        title: '严重事件确认',
        danger: true,
        body: '<div>严重事件将立即触发通知，是否继续？</div>',
        okText: '继续提交',
        onOk: function () { doCreate(); }
      });
      return;
    }
    doCreate();
  };

  /* 全局委托只认 QCC.actions；把本页的 data-qcc 动作名登记进去 */
  var ACTIONS = {
    evOpen: 'evOpen', evBack: 'evBack', evNew: 'evNew',
    evFilterReset: 'evFilterReset', evPage: 'evPage', evSort: 'evSort', evExport: 'evExport',
    evAssign: 'evAssign', evQuickAssign: 'evQuickAssign', evReassign: 'evReassign', evPickOk: 'evPickOk',
    evFixToggle: 'evFixToggle', evFixCancel: 'evFixCancel', evFixSubmit: 'evFixSubmit',
    evEscalate: 'evEscalate', evVerifyPass: 'evVerifyPass', evVerifyFail: 'evVerifyFail',
    evVerifyFailOk: 'evVerifyFailOk', evClose: 'evClose', evGoPatient: 'evGoPatient',
    evOpenOrigin: 'evOpenOrigin', evSyncSource: 'evSyncSource',
    evRecPick: 'evRecPick', evAutoAssign: 'evAutoAssign', evCreateOk: 'evCreateOk',
    /* 派单闭环：批量 / 智能派单 / 再平衡 / 转派申请 */
    evCheckClear: 'evCheckClear', evAutoDispatch: 'evAutoDispatch', evBatchAssign: 'evBatchAssign',
    evRebalance: 'evRebalance', evRebalanceOk: 'evRebalanceOk',
    evPickView: 'evPickView', evPickScope: 'evPickScope', evPickAutoOk: 'evPickAutoOk',
    evTransferNew: 'evTransferNew', evTransferSubmit: 'evTransferSubmit', evTransferCancel: 'evTransferCancel',
    evTransferApprove: 'evTransferApprove', evTransferReject: 'evTransferReject', evTransferRejectOk: 'evTransferRejectOk',
    /* 人员与在岗 / 休假交接 */
    evStaff: 'evStaff', evDutyLeave: 'evDutyLeave', evDutyOn: 'evDutyOn',
    evHandoverOpen: 'evHandoverOpen', evHandoverOk: 'evHandoverOk', evHandoverSkip: 'evHandoverSkip',
    /* 延期申请 */
    evExtendNew: 'evExtendNew', evExtendSubmit: 'evExtendSubmit', evExtendCancel: 'evExtendCancel',
    evExtendApprove: 'evExtendApprove', evExtendApproveOk: 'evExtendApproveOk',
    evExtendReject: 'evExtendReject', evExtendRejectOk: 'evExtendRejectOk'
  };
  Object.keys(ACTIONS).forEach(function (name) {
    QCC.actions[name] = function (arg) { QCC[ACTIONS[name]](arg); };
  });

  /* ============================================================================
   * 路由注册与样式
   * ========================================================================== */
  QCC.register('qcc-events', renderEvents);
  QCC.register('qcc-todo', renderTodo);
  QCC.registerPrefix('qcc-event|', renderDetail);

    var CSS = [
    /* 摘要前的来源标签：缺失 / 异常 / 核验，分派与绩效都按来源看 */
    '.qce-lane{display:inline-block;margin-right:6px;padding:1px 7px;border-radius:9px;font-size:11.5px;font-weight:600;vertical-align:1px}',
    '.qce-lane-missing{background:#eef4ff;color:#2b5fb8}',
    '.qce-lane-abnormal{background:#fdecec;color:#c0392b}',
    '.qce-lane-verify{background:#fff4e5;color:#8a6100}',
    /* 已闭环事件的时限列显示实际用时，不再挂红色超时 */
    '.qcc-cd-done{color:#5b6b7f;font-size:12.5px}',
    /* 治疗方式六项逐选 */
    '.qce-mode-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 14px;padding-top:6px}',
    '.qce-mode-row{display:flex;align-items:center;gap:8px}',
    '.qce-mode-name{flex:0 0 44px;font-size:13px;color:#334155}',
    '.qce-mode-row select{flex:1;height:32px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:13px;padding:0 8px}',
    '@media(max-width:900px){.qce-mode-grid{grid-template-columns:1fr}}',
    /* 来源状态条 */
    '.qcc-src-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 14px;margin-bottom:12px;' +
      'background:#f6f9fd;border:1px solid #dbe4ef;border-left:3px solid var(--primary);border-radius:6px;font-size:12.5px;color:#475569}',
    '.qcc-src-label{font-weight:600;color:var(--color-text-title)}',
    '.qcc-src-bar b{color:var(--primary);font-family:var(--font-num,monospace)}',
    '.qcc-src-sep{color:#c7d2e0}',
    '.qcc-src-warn{margin-left:6px;padding:1px 7px;border-radius:9px;background:#fff4e5;color:#8a6100;font-weight:600}',
    '.qcc-src-warn.is-danger{background:#fde7ea;color:#b42335}',
    /* 派单提示条：待指派数与三个入口；无待指派时收成一条精简状态条 */
    '.qce-dispatch{background:#f4f8ff}',
    '.qce-dispatch.is-clear{background:#f8fafc;border-left-color:#c7d2e0}',
    '.qce-dispatch-ops{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}',
    '.qce-dispatch-ops .btn[disabled]{opacity:.5;cursor:not-allowed}',
    /* 勾选条 */
    '.qce-selbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;padding:8px 14px;' +
      'background:var(--primary-soft);border:1px solid #c9dbf2;border-radius:6px;font-size:13px;color:var(--color-text-body)}',
    '.qce-td-check{width:36px;text-align:center}',
    '.qce-td-check input{margin:0;vertical-align:middle;cursor:pointer}',
    '.qce-table tbody tr.is-selected td{background:#f4f8ff}',
    /* 列表 */
    '.qce-table{min-width:1180px}',
    '.qce-table th.qce-th-sort{cursor:pointer;user-select:none}',
    '.qce-table th.qce-th-sort:hover{color:var(--primary)}',
    '.qce-td-sum{max-width:320px;overflow:hidden;text-overflow:ellipsis}',
    '.qce-dept{color:var(--color-text-body)}',
    '.qce-sub{font-size:12px}',
    '.qce-owner{display:inline-flex;align-items:center;gap:6px}',
    '.qce-avatar{flex:0 0 20px;width:20px;height:20px;border-radius:50%;background:#eef2f7;color:#56637a;' +
      'font-size:11px;display:inline-flex;align-items:center;justify-content:center}',
    '.qce-pagination .void-pagination-controls button.is-active{background:var(--primary-soft);border-color:var(--primary);color:var(--primary);font-weight:600}',
    /* 详情头部 */
    '.qce-head-info{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;' +
      'border:1px solid var(--border);border-radius:6px;background:#f8fafc}',
    '.qce-hi-id{font-size:14px;font-weight:700;color:var(--color-text-title)}',
    '.qce-hi-cd{margin-left:auto;font-size:13px;color:var(--color-text-body)}',
    '.qce-hi-ext{padding:1px 8px;border-radius:10px;background:#fff1f0;color:#c0392b;border:1px solid #f3b4bd;font-size:12px}',
    '.qce-kvgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}',
    '.qce-kv{display:flex;gap:10px;min-width:0;font-size:13px;line-height:1.7}',
    '.qce-kv-l{flex:0 0 132px;white-space:nowrap;color:#64748b}',
    '.qce-kv-v{flex:1;min-width:0;color:var(--color-text-body);word-break:break-word}',
    /* 修正记录 */
    '.qce-correction{border:1px solid var(--border);border-radius:6px;padding:12px 14px;margin-bottom:10px;background:#fff}',
    '.qce-cx-head{display:flex;align-items:center;gap:10px;margin-bottom:6px;font-size:12px}',
    '.qce-cx-diff{font-size:13px;line-height:1.8}',
    '.qce-cx-reason{font-size:13px;color:var(--color-text-body);margin-top:6px;line-height:1.7}',
    '.qce-cx-meta{font-size:12px;color:var(--color-text-muted);margin-top:5px}',
    '.qce-cx-reject{font-size:12.5px;color:#842029;background:#fde7ea;border-radius:4px;padding:6px 8px;margin-top:6px}',
    '.qce-fix-panel{border:1px dashed #cbd5e1;border-radius:6px;padding:14px;margin-bottom:14px;background:#fbfcfe}',
    '.qce-readonly{min-height:36px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:4px;background:#f1f5f9;' +
      'color:#475569;font-size:13px;line-height:1.6}',
    /* 新建弹窗 */
    '.qce-rec-results:not(:empty){margin-top:6px;border:1px solid var(--border);border-radius:6px;overflow:hidden}',
    '.qce-rec-item{display:flex;flex-wrap:wrap;gap:4px 10px;width:100%;padding:8px 10px;border:0;border-bottom:1px solid var(--border);' +
      'background:#fff;text-align:left;font-size:13px;cursor:pointer}',
    '.qce-rec-item:last-child{border-bottom:0}',
    '.qce-rec-item:hover{background:var(--primary-soft)}',
    '.qce-rec-more{flex:1 1 100%;font-size:12px}',
    '.qce-picked{margin-top:6px;font-size:13px;color:var(--color-text-body)}',
    '.qce-sev-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}',
    '.qce-sev-row .qcc-radio-group{padding-top:0}',
    '.qce-sla{font-size:12.5px;color:var(--color-text-body)}',
    '.qce-sla.is-warn{color:#8a6100}',
    '.qce-sla.is-danger{color:#b42335}',
    '.qce-owner-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.qce-owner-row input{flex:1 1 160px}',
    '.qce-owner-row select{flex:1 1 220px}',
    /* 人员选择 */
    '.qce-pick-search{width:100%;margin-bottom:10px}',
    '.qce-pick-list{max-height:360px;overflow:auto;border:1px solid var(--border);border-radius:6px}',
    '.qce-pick-item{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border);cursor:pointer;font-size:13px}',
    '.qce-pick-item:last-child{border-bottom:0}',
    '.qce-pick-item:hover{background:var(--primary-soft)}',
    '.qce-pick-item.is-dept{background:#fbfdff}',
    '.qce-pick-item.is-disabled{cursor:not-allowed;background:#f8fafc;color:#94a3b8}',
    '.qce-pick-item.is-disabled .qce-pick-meta,.qce-pick-item.is-disabled .qce-load{color:#b0bbc9}',
    '.qce-pick-main{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
    '.qce-pick-meta{flex-basis:100%;font-size:12px}',
    '.qce-pick-name{font-weight:600;color:var(--color-text-title)}',
    '.qce-pick-item.is-disabled .qce-pick-name{color:inherit}',
    '.qce-pick-load{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:2px;font-size:12px}',
    /* 选人弹窗顶部的事件上下文 / 模式切换 / 范围 / 时限说明 */
    '.qce-pick-ctx{padding:10px 12px;margin-bottom:12px;border:1px solid var(--border);border-left:3px solid var(--primary);' +
      'border-radius:6px;background:#f8fafc}',
    '.qce-pick-ctxsum{font-size:13.5px;font-weight:600;color:var(--color-text-title);line-height:1.6}',
    '.qce-pick-ctxmeta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px;font-size:12.5px;color:var(--color-text-body)}',
    '.qce-pick-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.qce-pick-tools .qce-pick-search{flex:1 1 200px;margin-bottom:10px}',
    '.qce-pick-scope{display:flex;margin-bottom:10px;border:1px solid var(--border);border-radius:4px;overflow:hidden}',
    '.qce-pick-scope-btn{height:34px;padding:0 12px;border:0;background:#fff;color:#475569;font-size:12.5px;cursor:pointer}',
    '.qce-pick-scope-btn.is-active{background:var(--primary);color:#fff;font-weight:600}',
    '.qce-pick-modes{display:flex;gap:0;margin-bottom:12px;border:1px solid var(--border);border-radius:6px;overflow:hidden}',
    '.qce-pick-mode{flex:1;height:38px;border:0;background:#fff;color:#475569;font-size:13px;cursor:pointer}',
    '.qce-pick-mode.is-active{background:var(--primary-soft);color:var(--primary);font-weight:600}',
    '.qce-pick-due{margin-top:10px;font-size:12px;color:var(--color-text-muted);line-height:1.6}',
    '.qce-pick-sel{margin-top:8px;font-size:12.5px;color:var(--color-text-body)}',
    '.qce-pick-sel b{color:var(--primary)}',
    '.qce-plan-table{min-width:720px}',
    /* 人员状态标签与在办量 */
    '.qce-tag-rec,.qce-tag-cur,.qce-tag-off,.qce-tag-x{display:inline-block;padding:0 7px;border-radius:9px;font-size:11.5px;font-weight:600;line-height:18px}',
    '.qce-tag-rec{background:#e8f5e9;color:#2e7d32}',
    '.qce-tag-cur{background:#eef2f7;color:#56637a}',
    '.qce-tag-off{background:#fff0f0;color:#c0392b}',
    '.qce-tag-x{background:#fff4e5;color:#8a6100}',
    '.qce-load{font-size:12px;color:#64748b;white-space:nowrap}',
    '.qce-load b{font-family:var(--font-num,monospace);color:var(--color-text-title)}',
    '.qce-load .qce-load-esc{color:#b42335}',
    '.qce-load-tag{display:block;font-size:11px;font-weight:600}',
    '.qce-load-tag.is-warn{color:#8a6100}',
    '.qce-load-tag.is-max{color:#b42335}',
    '.qce-owner-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:2px}',
    '.qce-owner-load{margin-top:4px}',
    '.qce-warn-inline{margin-top:2px;font-size:12px;color:#b42335}',
    /* 流转指引条 */
    '.qce-flow{padding:12px 16px;margin-bottom:14px;border:1px solid var(--border);border-radius:6px;background:#fff}',
    '.qce-flow-steps{display:flex;align-items:flex-start;gap:6px}',
    '.qce-flow-step{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px;text-align:center}',
    '.qce-flow-dot{width:24px;height:24px;border-radius:50%;background:#eef2f7;color:#8593a6;font-size:12px;font-weight:600;' +
      'display:flex;align-items:center;justify-content:center}',
    '.qce-flow-name{font-size:12.5px;color:#8593a6}',
    '.qce-flow-who{font-size:11.5px;color:#aab4c2}',
    '.qce-flow-arrow{flex:0 0 auto;padding-top:5px;color:#cbd5e1}',
    '.qce-flow-step.is-done .qce-flow-dot{background:#e8f5e9;color:#2e7d32}',
    '.qce-flow-step.is-done .qce-flow-name{color:#2e7d32}',
    '.qce-flow-step.is-current .qce-flow-dot{background:var(--primary);color:#fff;box-shadow:0 0 0 4px var(--primary-soft)}',
    '.qce-flow-step.is-current .qce-flow-name{color:var(--color-text-title);font-weight:600}',
    '.qce-flow-step.is-current .qce-flow-who{color:var(--color-text-body);font-weight:600}',
    '.qce-flow.is-escalated .qce-flow-step.is-current .qce-flow-dot{background:#dc3545;box-shadow:0 0 0 4px #fde7ea}',
    '.qce-flow-next{margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);font-size:12.5px;color:var(--color-text-body)}',
    /* 转派申请卡片 */
    '.qce-transfer .panel-header{gap:12px;flex-wrap:wrap}',
    '.qce-transfer.is-pending{border-color:#f2cf73}',
    '.qce-transfer.is-pending .panel-header{background:#fff8e6}',
    '.qce-tr-foot{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.qce-tr-row{display:flex;gap:10px;font-size:13px;line-height:1.7}',
    '.qce-tr-row .qce-kv-l{flex:0 0 110px}',
    '.qce-tr-v{flex:1;min-width:0;color:var(--color-text-body);word-break:break-word}',
    /* 负载再平衡弹窗 */
    '.qce-rb-title{font-size:13.5px;font-weight:600;color:var(--color-text-title);margin:0 0 8px}',
    '.qce-rb-title+.table-wrap{margin-bottom:16px}',
    '.qce-load-table{min-width:720px}',
    /* 休假交接弹窗：接收人下拉 + 推荐理由 */
    '.qce-ho-cell{min-width:240px}',
    '.qce-ho-cell select{min-width:220px;margin-bottom:4px}',
    '.qce-ho-cell .qcc-muted{font-size:12px;line-height:1.5}',
    '@media(max-width:900px){.qce-flow-who{display:none}.qce-pick-load{display:none}}',
    /* 我的待办 */
    '.qce-todo-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;font-size:13px}',
    '.qce-todo-label{font-size:13px;color:#64748b}',
    '.qce-todo-list{display:flex;flex-direction:column;gap:10px}',
    '.qce-todo-item{display:flex;gap:16px;justify-content:space-between;align-items:center;padding:14px 16px;' +
      'border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qce-todo-item.is-warn{background:#fff8e6;border-color:#f2cf73}',
    '.qce-todo-main{min-width:0}',
    '.qce-todo-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px}',
    '.qce-todo-sum{font-size:13.5px;color:var(--color-text-body);margin-top:6px;line-height:1.6}',
    '.qce-todo-meta{font-size:12px;color:var(--color-text-muted);margin-top:4px}',
    '.qce-todo-side{display:flex;align-items:center;gap:12px;flex:0 0 auto}',
    '.qce-todo-cd{font-size:12.5px;white-space:nowrap}',
    '@media(max-width:900px){.qce-kvgrid{grid-template-columns:1fr}.qce-todo-item{flex-direction:column;align-items:flex-start}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qce-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  if (typeof console !== 'undefined') console.log('[qc-center-events] loaded');
})();
