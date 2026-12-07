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

  var p03 = null;                             /* 新建事件弹窗的临时表单状态 */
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

  /* 当前处理人：只用于留痕与「现在以谁的名义操作」的展示，不再决定数据范围。
     读写都走壳层，与待办页、顶栏铃铛共用同一份。 */
  function currentOwnerId() { return QCC.currentOwnerId(); }
  function setCurrentOwner(id) { QCC.setCurrentOwnerId(id); }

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

  /* 专科画像数据（specialty-portrait.js 暴露），本模块加载时可能尚未定义，惰性取 */
  function records() {
    var list = window.tumorEvents;
    return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
  }
  function findRecord(recordId) {
    if (!recordId) return null;
    return records().filter(function (r) { return r.id === recordId; })[0] || null;
  }

  /* 数据范围：处理人看全部事件。
     早先按角色收敛（责任人只看自己的、发现人只看自己报的），
     结果同一批问题要换身份才看得全；现在一个人负责整条闭环，全部可见。 */
  function scopedEvents() {
    return QCC.db.events.slice();
  }

  function filteredEvents() {
    var list = scopedEvents();
    /* 快捷范围（原「我的待办」页并入这里）：
         mine    待我处理 —— 待分配 / 处理中 / 已升级 / 已修正 / 已验证 都算，
                 即「还没走完、且当前轮到我动」的事件
         overdue 已超时   —— 状态为已升级
       两者互斥，与下面的细粒度筛选叠加生效。 */
    if (LIST_F.quick === 'mine') {
      list = list.filter(function (e) { return e.status !== '关闭'; });
    } else if (LIST_F.quick === 'overdue') {
      list = list.filter(function (e) { return e.status === '已升级'; });
    }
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

  /* 快捷范围切换：全部 / 待我处理 / 已超时。原「我的待办」页就是这三个筛选，
     合并后不再单独占一个菜单项。计数直接算，不另存一份状态。 */
  function quickBar() {
    var all = QCC.db.events;
    var mine = all.filter(function (e) { return e.status !== '关闭'; }).length;
    var overdue = all.filter(function (e) { return e.status === '已升级'; }).length;
    var cur = LIST_F.quick || '';
    var item = function (key, label, n) {
      return '<button type="button" class="qce-quick' + (cur === key ? ' is-active' : '') +
        '" data-qcc="evQuick" data-arg="' + key + '">' + label +
        '<span class="qce-quick-n">' + n + '</span></button>';
    };
    return '<div class="qce-quickbar">' +
      item('', '全部', all.length) +
      item('mine', '待我处理', mine) +
      item('overdue', '已超时', overdue) +
      '</div>';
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

  function listRow(e) {
    var canAssign = isAssignable(e);
    return '<tr class="' + (e.status === '已升级' ? 'qcc-row-high' : '') + '">' +
      '<td><a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="evOpen" data-arg="' + E(e.id) + '">' + E(e.id) + '</a></td>' +
      '<td class="qce-td-sum" title="' + E(e.summary) + '">' + laneTag(e) + E(e.summary) + '</td>' +
      '<td><div class="qce-dept">' + E(e.dept || '—') + '</div></td>' +
      '<td>' + QCC.sevBadge(e.severity) + '</td>' +
      '<td>' + ownerCell(e) + '</td>' +
      '<td>' + QCC.statusBadge(e.status) + '</td>' +
      '<td class="qcc-nowrap">' + dueCell(e) + '</td>' +
      '<td class="qcc-nowrap qcc-mono qce-sub">' + E(e.createdAt) + '</td>' +
      '<td class="qcc-nowrap">' + opBtn('查看', 'evOpen', e.id) +
        (canAssign ? ' ' + opBtn('指派', 'evAssign', e.id, 'btn-primary') : '') + '</td>' +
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

  function renderEvents() {
    QCC.reload();

    var list = filteredEvents();
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (LIST_PAGE > pages) LIST_PAGE = pages;
    var start = (LIST_PAGE - 1) * PAGE_SIZE;
    var rows = list.slice(start, start + PAGE_SIZE).map(listRow).join('');
    /* 事件只由专科画像同步产生（2026-12-07 收敛）：不再提供手工新建入口。
       画像之外的临时问题走对应业务模块的质控页面，不在这里造单。 */
    var actions = '';
    /* 时限与升级配置：功能点 3 / 4 的入口。壳层仍按这里的配置决定建单时限与自动升级，
       入口从已删除的派单提示条挪到页头，避免为了一个按钮保留整条状态条。 */
    if (QCC.slaCfg && QCC.escalationCfg) {
      var cfg = QCC.slaCfg();
      actions += '<button type="button" class="btn btn-outline btn-sm qce-sla-btn" data-qcc="evSlaCfg" ' +
        'title="严重 ' + cfg['严重'] + 'h / 重要 ' + cfg['重要'] + 'h / 一般 ' + cfg['一般'] + 'h；点击配置升级机制">' +
        '时限与升级 <span class="qce-sla-brief">' + cfg['严重'] + '/' + cfg['重要'] + '/' + cfg['一般'] + 'h</span></button>';
    }
    actions += '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evExport">导出</button>';
    /* 来源同步入口：事件不是凭空来的，页面要能说清「从专科画像拉了什么、什么时候拉的」 */
    if (QCC.sources && typeof QCC.sources.sync === 'function') {
      actions += '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evSyncSource">同步画像问题</button>';
    }
    /* 身份标识由页面外壳统一给出（QCC.page），这里不再重复放一个 */

    /* 顶部两条状态条（来源接入 / 待指派）已按页面精简要求移除：
       来源证据保留在详情页的「画像源状态」，待指派在列表行内「指派」按钮与详情页提示中体现。 */
    var body = quickBar() + listFilters() +
      (rows
        ? '<div class="table-wrap"><table class="data-table qce-table"><thead><tr>' +
            '<th class="qce-th-sort" data-qcc="evSort" data-arg="id">事件编号</th>' +
            '<th>描述摘要</th><th>责任科室</th>' + sortTh('严重程度', 'severity') +
            '<th>责任人</th><th>状态</th>' + sortTh('处理时限', 'dueAt') + sortTh('创建时间', 'createdAt') +
            '<th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          pagination(list.length)
        : QCC.empty('当前筛选条件下没有偏差事件'));

    return QCC.page({
      id: 'qcc-events',
      title: '偏差事件',
      sub: '登记、随访、病理等环节发现的字段级偏差，按严重程度分级并限时闭环。',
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
  /* 单一身份：处理中 / 已升级的事件都可以直接提交修正。 */
  function canSubmitFix(e) {
    return !!e && (e.status === '处理中' || e.status === '已升级');
  }

  /* 详情页不再放身份切换器：只有一类身份，按钮由事件状态直接给出。 */


  /* ---------------- 详情页：流转指引 / 责任人 / 转派申请 ---------------- */

  /* 流转指引：五个状态排成一行，标出当前走到哪、下一步由谁做什么。
     没有它，责任人要点开时间线才知道「现在是不是轮到我」。 */
  var FLOW = [
    { st: '待分配', who: '指定处理人' },
    { st: '处理中', who: '提交修正' },
    { st: '已修正', who: '验证' },
    { st: '已验证', who: '关闭' },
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

  /* 未指派提示：推荐人 + 理由 + 在办量直接写在页面上，并给一个「按推荐指派」按钮。
     早先只有一句灰字，要派人还得点开选人弹窗再确认；现在一步到位，
     想换人再点旁边的「指定责任人」展开完整名单。 */
  function unassignedAlert(e) {
    if (!isAssignable(e)) return '';
    var rec = QCC.recommendOwner({ dept: e.dept, hospital: e.hospital });
    var txt = '该事件尚无责任人' + (e.status === '已升级' ? '，且已超过待分配时限' : '') +
      '。责任科室「' + (e.dept || '—') + '」';
    var btn = '';
    if (rec) {
      txt += '，系统推荐 <b>' + E(rec.staff.name) + '</b>（' + E(rec.staff.dept) + '，在办 ' +
        QCC.loadOf(rec.staff.id).open + '）' +
        (rec.crossDept ? '：' + E(rec.reason) + '，指定后责任科室将同步变更'
          : rec.byReviewer ? '：' + E(rec.reason) : '');
      btn = ' <button type="button" class="btn btn-primary btn-sm" data-qcc="evAssignRec" data-arg="' +
        E(e.id) + '">按推荐指派给' + E(rec.staff.name) + '</button>';
    } else {
      txt += '，暂无可推荐人员，需人工指定';
    }
    /* 这段要带按钮与加粗，不能用 QCC.alert（它会把 HTML 转义） */
    return '<div class="qcc-alert qcc-alert-info qce-unassigned">' + txt + btn + '</div>';
  }

  /* 环节时限提示：事件停在验证 / 关闭环节时，写明该环节的时限到哪、是否已超。
     待指派由下面的未指派提示覆盖，不重复。 */
  var STAGE_WAIT = { verify: '修正已提交，等待验证', close: '已验证，等待关闭' };
  function stageAlert(e) {
    var st = QCC.stageOf(e);
    if (!st || !STAGE_WAIT[st.kind] || !QCC.canHandleStage(st)) return '';
    var cd = QCC.countdown(st.dueAt);
    if (cd.cls === 'qcc-cd-over') {
      return QCC.alert(STAGE_WAIT[st.kind] + '：已超过' + st.label + '时限（' + cd.text + '），请尽快处理。', 'danger');
    }
    return QCC.alert(STAGE_WAIT[st.kind] + '：' + st.label + '时限至 ' + st.dueAt + '（' + cd.text + '）。', 'info');
  }

  /* 详情页操作栏：按钮完全由事件当前状态决定。
       待分配        → 指定责任人
       处理中/已升级 → 提交修正
       已修正        → 验证通过 / 验证不通过
       已验证        → 关闭事件
       关闭          → 只读 */
  function detailActionBar(e) {
    if (e.status === '关闭') return '<span class="qcc-muted">事件已关闭，只读</span>';
    var btns = [];

    if (isAssignable(e)) {
      /* 「已升级 + 无责任人」是待分配超时后的形态，同样走指定责任人 */
      btns.push(opBtn('指定责任人', 'evAssign', e.id, 'btn-primary'));
    } else if (e.status === '处理中' || e.status === '已升级') {
      btns.push(opBtn('提交修正', 'evFixToggle', e.id, 'btn-primary'));
    } else if (e.status === '已修正') {
      btns.push(opBtn('验证通过', 'evVerifyPass', e.id, 'btn-primary'));
      btns.push(opBtn('验证不通过', 'evVerifyFail', e.id, 'btn-danger'));
    } else if (e.status === '已验证') {
      btns.push(opBtn('关闭事件', 'evClose', e.id, 'btn-primary'));
    }

    if (!btns.length) return '<span class="qcc-muted">当前状态没有可执行的操作</span>';
    return btns.join(' ');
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

  /* 表单校验的三个小工具：转派申请、延期申请、修正提交共用 */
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
  /* 供其他页面跳转时预设状态筛选（如绩效页的实时监控磁贴）。
     LIST_F 是模块私有状态，外部只能通过这个入口写，避免直接改内部变量。 */
  QCC.evPresetStatus = function (status) {
    /* 预设的含义是「只看这个信号」，不能叠加上一页留下的筛选：
       否则从绩效页点「待验证」进来，会带着上次的科室 / 状态条件，出现空列表。 */
    LIST_F = {};
    LIST_F.evfStatus = status ? [status] : [];
    LIST_PAGE = 1;
  };

  /* 快捷范围切换：只改 quick，其余筛选保留 */
  QCC.evQuick = function (key) {
    LIST_F.quick = key || '';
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
  /* 选人弹窗的上下文：只服务「给一条事件指定责任人」这一种场景。
     推荐人由 QCC.recommendOwner 给出（责任科室 → 同机构 → 在岗 → 在办最少）。 */
  function buildPickCtx(ids) {
    var evs = (ids || []).map(function (id) { return QCC.findEvent(id); }).filter(Boolean);
    var single = evs.length === 1 ? evs[0] : null;
    var dept = single ? (single.dept || '') : '';
    var rec = dept ? QCC.recommendOwner({ dept: dept, hospital: single.hospital || '' }) : null;
    return {
      ids: evs.map(function (e) { return e.id; }), events: evs, single: single,
      dept: dept, hospital: single ? (single.hospital || '') : '',
      currentId: single ? (single.ownerId || '') : '',
      rec: rec, recNote: '',
      q: '', scope: 'all', selId: ''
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
    if (!c.dept) {
      return QCC.alert('该事件未填写责任科室，系统无法给出推荐。请直接选择责任人；指定后责任科室按该人员所属科室登记。', 'info');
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

  function pickDueText() {
    var c = pickCtx;
    var sev = c.single ? c.single.severity : '一般';
    return '处理时限自接单时刻起算；超过即自动升级并通知督办人。' +
      (c.single && c.single.status === '已升级' ? '该事件已超时，指派后升级态解除。' : '');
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
    }
    /* 处理时限：默认取该严重程度的配置值，指派时可以按这一条的实际难度改一次。
       放在推荐说明之后、人员列表之前——打开弹窗第一眼就能看到要定多久。 */
    var sev = c.single ? c.single.severity : '一般';
    var defHours = c.hours || QCC.slaOf(sev);
    html += '<div class="qce-pick-due-box">' +
      '<label class="qce-pick-due-label">处理时限</label>' +
      '<div class="qce-pick-due-row">' +
        '<input id="evPickHours" type="number" min="1" max="720" step="1" value="' + E(defHours) + '">' +
        '<span class="qce-sla-unit">小时</span>' +
        '<span class="qcc-muted qce-pick-due-hint">按「' + E(sev) + '」默认 ' + QCC.slaOf(sev) +
          ' 小时，可只改这一次</span>' +
      '</div></div>';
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

    html += '<div class="form-group" data-field="evPickNote">' +
      '<label>派单说明（可选）</label>' +
      '<textarea id="evPickNote" rows="2" placeholder="可补充处理要求或注意事项，随通知一起发给责任人"></textarea>' +
      '<div class="field-error"></div></div>';
    html += '<div class="qce-pick-due">' + E(pickDueText()) + '</div>';
    return html;
  }

  function pickFoot() {
    return '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
      '<button type="button" class="btn btn-primary" data-qcc="evPickOk">确认指定</button>';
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

  QCC.evPickOk = function () {
    var c = pickCtx;
    if (!c) return;
    var box = pickModal ? pickModal.el : null;
    var r = box ? box.querySelector('input[name="evPickOwner"]:checked') : null;
    var pickId = r ? r.value : (c.selId || '');
    var note = (el('evPickNote') && el('evPickNote').value || '').trim();
    if (!pickId) { QCC.toast('请选择责任人', 'error'); return; }
    var who = staffById(pickId);
    /* 处理时限：读输入框；非法值按默认值兜底，不让一次手滑把时限写成 0 */
    var hoursEl = el('evPickHours');
    var hours = hoursEl ? Number(hoursEl.value) : 0;
    if (!isFinite(hours) || hours < 1 || hours > 720) {
      if (hoursEl) { hoursEl.focus(); }
      QCC.toast('处理时限应为 1–720 小时', 'error');
      return;
    }
    /* 只有一个动作：给这一条事件指定责任人 */
    var res = QCC.transition(c.ids[0], 'assign', { ownerId: pickId, note: note, hours: hours });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    pickModal.close();
    QCC.toast('已指派给 ' + who.name + '（' + who.dept + '），处理时限至 ' + res.event.dueAt);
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

  /* 选人弹窗：给一条事件指定责任人 */
  function openPick(eventId, title) {
    var ctx = buildPickCtx([eventId]);
    if (!ctx.events.length) { QCC.toast('事件不存在', 'error'); return; }
    mountPick(title || '指定责任人', ctx, false);
  }
  QCC.evAssign = function (eventId) { openPick(eventId, '指定责任人 · ' + eventId); };
  /* 按系统推荐一步指派：详情页未指派提示里的按钮。
     推荐算过一遍就存下来？不存——这里重算一次，与弹窗里看到的推荐保持一致，
     避免「按钮上写李慧敏、点下去派给王建国」。 */
  QCC.evAssignRec = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    var rec = QCC.recommendOwner({ dept: e.dept, hospital: e.hospital });
    if (!rec) { QCC.toast('责任科室暂无可推荐人员，请手动指定', 'error'); openPick(eventId, '指定责任人 · ' + eventId); return; }
    var r = QCC.transition(eventId, 'assign', {
      ownerId: rec.staff.id,
      note: '按系统推荐指派',
      reason: rec.reason
    });
    if (!r.ok) { QCC.toast(r.msg, 'error'); return; }
    QCC.toast('已指派给 ' + rec.staff.name + '（' + rec.staff.dept + '），处理时限至 ' + r.event.dueAt);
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

  QCC.evVerifyPass = function (eventId) {
    var e0 = QCC.findEvent(eventId);
    /* 职责分离的提醒：审核人验证自己提交的修正，等于自己审自己。
       原型阶段不硬拦（种子数据里就有这类历史记录），但必须让操作人看见并留痕。 */
    /* 单一身份下「提交人 = 验证人」是常态，不再按角色判断是否提醒；
       改为按事件实际的责任人是否就是当前处理人来提示。 */
    var selfReview = !!(e0 && e0.ownerId && e0.ownerId === QCC.currentOwnerId());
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

  /* ---- 时限与升级设置 ----
     功能点 3 / 4：三档处理时限 + 三个升级开关。配置本身存在壳层
     （QCC.slaCfg / escalationCfg），建单、指派与超时扫描都读同一份。 */
  var slaModal = null;
  QCC.evSlaCfg = function () {
    var sla = QCC.slaCfg();
    var esc = QCC.escalationCfg();
    var numField = function (sev, hint) {
      return '<div class="form-group qcc-field" data-field="sla' + sev + '">' +
        '<label for="sla' + sev + '">' + E(sev) + '</label>' +
        '<div class="qce-sla-row"><input id="sla' + sev + '" type="number" min="1" max="720" step="1" value="' +
          E(sla[sev]) + '"><span class="qce-sla-unit">小时</span></div>' +
        '<div class="qcc-hint">' + E(hint) + '</div></div>';
    };
    var chk = function (id, label, on, hint) {
      return '<label class="qce-chk"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '>' +
        '<span>' + E(label) + '</span></label>' +
        (hint ? '<div class="qcc-hint" style="margin:-4px 0 8px 24px">' + E(hint) + '</div>' : '');
    };
    var body =
      QCC.panel('处理时限',
        '<div class="qcc-hint" style="margin-bottom:10px">从接单时刻起算，严重程度越高时限越短。</div>' +
        '<div class="qce-sla-grid">' +
          numField('严重', '例如 24 小时：严重偏差须当天处理完') +
          numField('重要', '例如 48 小时') +
          numField('一般', '例如 72 小时') +
        '</div>') +
      '<div style="height:12px"></div>' +
      QCC.panel('升级机制',
        chk('escOverdue', '超过处理时限自动升级', esc.onOverdue,
          '升级后状态变为「已升级」，在列表和待办里置顶标红') +
        chk('escNotify', '升级时通知督办人', esc.notifyReviewer,
          '督办人收到升级通知，可介入指派或催办') +
        chk('esc2x', '超时达到时限两倍时上报管理员', esc.remindAt2x,
          '第二档催办，只在超过两倍时限时发一次'));

    slaModal = QCC.modal({
      title: '时限与升级设置',
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc="evSlaReset">恢复默认</button>' +
        '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evSlaSave">保存</button>',
      onClose: function () { slaModal = null; }
    });
  };
  QCC.evSlaSave = function () {
    var box = slaModal ? slaModal.el : null;
    if (!box) return;
    var get = function (id) { var n = box.querySelector('#' + id); return n ? n.value : ''; };
    var checked = function (id) { var n = box.querySelector('#' + id); return !!(n && n.checked); };
    var obj = {}, bad = null;
    QCC.SEVERITIES.forEach(function (sev) {
      var v = Number(get('sla' + sev));
      if (!isFinite(v) || v < 1 || v > 720) { bad = sev; return; }
      obj[sev] = v;
    });
    if (bad) { QCC.toast('「' + bad + '」的时限应为 1–720 小时', 'error'); return; }
    QCC.saveSlaCfg(obj);
    QCC.saveEscalationCfg({
      onOverdue: checked('escOverdue'),
      notifyReviewer: checked('escNotify'),
      remindAt2x: checked('esc2x')
    });
    if (slaModal) { slaModal.close(); slaModal = null; }
    QCC.toast('已保存：严重 ' + obj['严重'] + 'h / 重要 ' + obj['重要'] + 'h / 一般 ' + obj['一般'] + 'h');
    QCC.rerender();
  };
  QCC.evSlaReset = function () {
    QCC.saveSlaCfg(QCC.SLA_DEFAULT);
    QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
    if (slaModal) { slaModal.close(); slaModal = null; }
    QCC.toast('已恢复默认时限');
    QCC.rerender();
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

  /* 全局委托只认 QCC.actions；把本页的 data-qcc 动作名登记进去 */
  var ACTIONS = {
    evOpen: 'evOpen', evBack: 'evBack', evQuick: 'evQuick',
    evFilterReset: 'evFilterReset', evPage: 'evPage', evSort: 'evSort', evExport: 'evExport',
    evSlaCfg: 'evSlaCfg', evSlaSave: 'evSlaSave', evSlaReset: 'evSlaReset',
    evAssign: 'evAssign', evAssignRec: 'evAssignRec', evPickOk: 'evPickOk',
    evPickScope: 'evPickScope',
    evFixToggle: 'evFixToggle', evFixCancel: 'evFixCancel', evFixSubmit: 'evFixSubmit',
    evVerifyPass: 'evVerifyPass', evVerifyFail: 'evVerifyFail', evVerifyFailOk: 'evVerifyFailOk',
    evClose: 'evClose', evGoPatient: 'evGoPatient',
    evOpenOrigin: 'evOpenOrigin', evSyncSource: 'evSyncSource'
  };
  Object.keys(ACTIONS).forEach(function (name) {
    QCC.actions[name] = function (arg) { QCC[ACTIONS[name]](arg); };
  });

  /* ============================================================================
   * 路由注册与样式
   * ========================================================================== */
  QCC.register('qcc-events', renderEvents);
  QCC.registerPrefix('qcc-event|', renderDetail);

    var CSS = [
    /* 摘要前的来源标签：缺失 / 异常 / 核验，分派与绩效都按来源看 */
    '.qce-lane{display:inline-block;margin-right:6px;padding:1px 7px;border-radius:9px;font-size:11.5px;font-weight:600;vertical-align:1px}',
    /* 快捷范围切换：原「我的待办」页并进列表后的三个按钮 */
    '.qce-quickbar{display:flex;gap:8px;margin:0 0 12px}',
    '.qce-quick{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border:1px solid var(--border);border-radius:16px;background:#fff;color:var(--color-text-body);font-size:13px;cursor:pointer;transition:all .15s}',
    '.qce-quick:hover{border-color:var(--color-primary);color:var(--color-primary)}',
    '.qce-quick.is-active{background:var(--color-primary);border-color:var(--color-primary);color:#fff}',
    '.qce-quick-n{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:rgba(0,0,0,.08);font-size:11.5px;font-weight:600}',
    '.qce-quick.is-active .qce-quick-n{background:rgba(255,255,255,.25)}',
    /* 指派弹窗里的处理时限：输入框 + 单位同行，后面跟一句默认值说明 */
    '.qce-pick-due-box{margin:12px 0;padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:#f8fafc}',
    '.qce-pick-due-label{display:block;font-size:12.5px;color:#64748b;margin-bottom:6px}',
    '.qce-pick-due-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.qce-pick-due-row .qce-pick-due-hint{flex:1 1 100%;margin-top:2px;line-height:1.5}',
    '.qcc-modal .qce-pick-due-row input:not([type=checkbox]):not([type=radio]){flex:0 0 auto;width:96px;min-width:0;height:34px;padding:0 10px;border:1px solid var(--border);border-radius:4px;font-size:14px}',
    '.qce-sla-unit{flex:0 0 auto;color:var(--color-text-muted);font-size:13px;white-space:nowrap}',
    '.qce-pick-due-hint{font-size:12px}',
    /* 「时限与升级」按钮与设置弹窗 */
    '.qce-sla-btn{display:inline-flex;align-items:center;gap:6px}',
    '.qce-sla-brief{font-family:var(--font-num,monospace);font-size:11.5px;color:#64748b;' +
      'background:rgba(15,23,42,.06);padding:1px 5px;border-radius:3px}',
    '.qce-sla-btn:hover .qce-sla-brief{color:inherit;background:rgba(15,23,42,.10)}',
    '.qce-sla-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 16px}',
    '@media(max-width:900px){.qce-sla-grid{grid-template-columns:1fr}}',
    '.qce-sla-row{display:flex;align-items:center;gap:8px;flex-wrap:nowrap}',
    '.qcc-modal .qce-sla-row input:not([type=checkbox]):not([type=radio]){flex:0 0 auto;width:96px;min-width:0;' +
      'height:34px;padding:0 10px;border:1px solid var(--border);border-radius:4px;font-size:14px}',
    '.qce-chk{display:flex;align-items:center;gap:8px;font-size:13.5px;margin:8px 0 2px;cursor:pointer}',
    '.qce-chk input{width:15px;height:15px}',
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
