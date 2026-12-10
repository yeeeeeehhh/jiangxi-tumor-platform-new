/* ============================================================================
 * qc-center-events.js — 数据质控中心 · 偏差事件（发现 → 分发 → 修正 → 验证 → 关闭）
 *
 * 13 条功能点在本模块的落点：
 *    1 记录偏差事件        → 手工登记弹窗（evNew）+ 画像同步（qc-center-sources.js）
 *    2 指定处理责任人      → 详情抽屉内的指派面板（地区 › 机构 › 处理人）
 *    3 设置处理时限        → 「时限与升级设置」弹窗按严重程度配默认值；
 *                            指派时可对这一条单独改时限
 *    4 配置升级机制        → 同一弹窗：超时是否升级 / 是否通知督办 / 两倍超时是否上报
 *    5 派发为任务          → QCC.transition('assign') 写通知，责任人待办里出现
 *    6 问题快速响应        → 顶部状态概览条，点一下即筛
 *    7 闭环                → 状态机在壳层；本页只编排「当前该做的那一个动作」
 *    8 修正前后值          → QCC.submitCorrection({before, after})
 *    9 修正原因说明        → 同上 reason
 *   10 修正后验证结论      → QCC.transition('verify', {pass})
 *   11 AI 模型反馈优化     → qc-center-knowledge.js 的优化建议（按修正数据聚合）
 *   12 沉淀为知识库        → 同上，采纳建议 / 修正记录沉淀
 *   13 处理与修正日志查询  → qcc-center-knowledge.js 的 qcc-logs
 *
 * 页面形态：列表 + 右侧详情抽屉。
 *   旧版把修正记录、时间线、当前动作全塞在展开的表格行里，列宽被撑到没法看，
 *   动作表单（治疗方式六项、附件上传）挤在表格中间也没法操作。
 *   现在行内只留一行摘要，点「处理」开抽屉：左边是事件全貌，右边按状态给动作。
 *
 * 业务口径：
 *   · 状态机、时限、权限、Diff、时间线一律走 qc-center-shell.js，本文件不重复实现。
 *   · 数据范围：处理人负责整条闭环，全部事件可见（不做按角色收敛）。
 *   · 时限倒计时走 QCC.countdown()：剩余 ≤2 小时黄色、已超时红色。
 *   · 修正记录只增不改；验证通过与不通过都会回写最后一条修正日志。
 *   · 抽屉是「当前该做的动作 + 留痕」的唯一场所，列表上不再有任何写操作。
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

  /* 详情抽屉：一次只开一条，drawer 是壳层返回的句柄（{el, close}） */
  var OPEN_ID = '';
  var drawer = null;

  /* 抽屉内的临时表单状态。选中态必须记在这里而不是只靠 DOM：
     切地区 / 机构会重绘抽屉，只认 DOM 的话刚选的人会被重置回「系统推荐」。 */
  var assignState = { eventId: '', orgName: '', selId: '', hours: '' };

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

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

  /* ---------------- 表单校验 ----------------
     早先这里直接调 clearErrors / formError / focusFirstError，但它们只定义在
     qc-center-terminal.js 的模块作用域里，本文件取不到——点「提交修正」走到校验
     分支就抛 ReferenceError，提交静默失败。现在在本文件内自带一份。 */
  function formError(root, fieldId, msg) {
    if (!root) return;
    var grp = root.querySelector('.form-group[data-field="' + fieldId + '"]');
    if (!grp) return;
    grp.classList.add('invalid');
    var err = grp.querySelector('.field-error');
    if (err) err.textContent = msg;
  }
  function clearErrors(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('.form-group.invalid'), function (g) {
      g.classList.remove('invalid');
      var err = g.querySelector('.field-error');
      if (err) err.textContent = '';
    });
  }
  function focusFirstError(root) {
    if (!root) return;
    var bad = root.querySelector('.form-group.invalid');
    if (!bad) return;
    if (typeof bad.scrollIntoView === 'function') bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var ctl = bad.querySelector('input,select,textarea');
    if (ctl && typeof ctl.focus === 'function') ctl.focus();
  }
  /* 校验失败时的统一出口：贴错误 + 聚焦第一个，返回 false */
  function fail(root, fieldId, msg) {
    formError(root, fieldId, msg);
    focusFirstError(root);
    return false;
  }

  /* ---------------- 专科画像数据（specialty-portrait.js 暴露），本模块加载时可能尚未定义，惰性取 ---------------- */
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

  /* 无责任人且可指派的事件：待分配，或待分配超时后的「已升级 + 无责任人」 */
  function isAssignable(e) {
    return !!e && !e.ownerId && (e.status === '待分配' || e.status === '已升级');
  }
  function isClosed(e) { return !!e && e.status === '关闭'; }

  /* 同一患者的问题按人聚在一起：画像接入后，一位患者往往一次命中 5–10 条
     （缺年龄、缺分期、缺随访…），若只按创建时间排，首页会被同一个人占满，
     看不到「全队列有哪些人待处理」。排序时把患者作为第一关键字。 */
  function patientKeyOf(e) {
    var ref = e.recordRef || {};
    return String(ref.cardNo || ref.patient || ref.recordId || '') || '~';
  }

  /* 当前停在哪个环节、该谁动（壳层 stageOf）。列表的「待办方」列据此显示。 */
  var ACTOR = {
    assign: '待指派', verify: '待验证', close: '待关闭',
    transfer: '待审批', extend: '待审批'
  };
  function actorOf(e) {
    if (isClosed(e)) return '已归档';
    if (!e.ownerId) return '待指派';
    var st = QCC.stageOf(e);
    if (st && st.kind !== 'assign') return ACTOR[st.kind] || '待处理';
    return e.ownerName || '责任人';
  }

  function filteredEvents() {
    var list = scopedEvents();
    /* 搜索：事件编号 / 偏差原因 / 责任人姓名 / 患者，任一命中即可 */
    var kw = String(LIST_F.evSearch || '').trim().toLowerCase();
    if (kw) {
      list = list.filter(function (e) {
        var ref = e.recordRef || {};
        return [e.id, e.summary, e.ownerName, e.dept, ref.patient, ref.cardNo].join(' ').toLowerCase().indexOf(kw) >= 0;
      });
    }
    if (LIST_F.evfStatus) list = list.filter(function (e) { return e.status === LIST_F.evfStatus; });
    if (LIST_F.evfOverdue) list = list.filter(function (e) { return e.status === '已升级'; });
    if (LIST_F.evfSev) list = list.filter(function (e) { return e.severity === LIST_F.evfSev; });
    if (LIST_F.evfOwner) list = list.filter(function (e) { return e.ownerId === LIST_F.evfOwner; });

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
    /* 第一关键字是患者：同一患者的多条问题挨在一起 */
    list.sort(function (a, b) {
      var pa = patientKeyOf(a), pb = patientKeyOf(b);
      if (pa === pb) return 0;
      return pa > pb ? 1 : -1;
    });
    return list;
  }

  /* ============================================================================
   * 列表
   *
   * 原先列表顶部有一条「全部 / 待指派 / 待修正 / …」的状态概览条，2026-12-09 按需求整条去掉：
   * 按状态筛选的能力仍在下面的筛选条里（状态下拉），列表数据不受影响。
   * ========================================================================== */

  /* 筛选条：一个搜索框 + 状态 / 超时 / 严重程度 / 责任人。
     科室筛选去掉——责任人的科室已经写在责任人单元格里，按人筛更直接。 */
  function listFilters() {
    return '<div class="filter-bar qcc-filter">' +
        '<div class="form-group wide"><label>搜索</label>' +
          '<input id="evSearch" type="search" value="' + E(LIST_F.evSearch || '') + '"' +
          ' placeholder="事件编号 / 偏差原因 / 责任人 / 患者" oninput="QCC.evSearch(this)"></div>' +
        '<div class="form-group"><label>状态</label>' + statusSelect() + '</div>' +
        '<div class="form-group"><label>超时</label>' + overdueSelect() + '</div>' +
        '<div class="form-group"><label>严重程度</label>' + sevSelect() + '</div>' +
        '<div class="form-group"><label>责任人</label>' + ownerSelect() + '</div>' +
        '<div class="sp-filter-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evFilterReset">重置筛选</button>' +
        '</div>' +
      '</div>';
  }

  /* 下拉都按「全部 + 选项」生成，选中态从 LIST_F 读，不另存一份 */
  function selectHtml(id, opts, value) {
    return '<select id="' + E(id) + '" onchange="QCC.evFilter(this)">' +
      '<option value="">全部</option>' +
      opts.map(function (o) {
        return '<option value="' + E(o.value) + '"' + (String(o.value) === String(value || '') ? ' selected' : '') + '>' +
          E(o.label) + '</option>';
      }).join('') + '</select>';
  }
  function statusSelect() {
    return selectHtml('evfStatus', QCC.STATUSES.map(function (s) { return { value: s, label: s }; }), LIST_F.evfStatus);
  }
  function overdueSelect() {
    return selectHtml('evfOverdue', [{ value: '1', label: '仅已超时' }], LIST_F.evfOverdue);
  }
  function sevSelect() {
    return selectHtml('evfSev', QCC.SEVERITIES.map(function (s) { return { value: s, label: s }; }), LIST_F.evfSev);
  }
  function ownerSelect() {
    return selectHtml('evfOwner',
      QCC.STAFF.map(function (s) { return { value: s.id, label: s.name + '（' + s.dept + '）' }; }),
      LIST_F.evfOwner);
  }

  function sortTh(label, key) {
    var mark = LIST_SORT.key === key ? (LIST_SORT.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="qce-th-sort" data-qcc="evSort" data-arg="' + E(key) + '">' + E(label) + mark + '</th>';
  }

  /* 列表行的责任人只写姓名。原先姓名前挂了一个「姓首字」圆头像，
     2026-12-09 按需求去掉——一列全是同款圆点，占位不增信息。 */
  function ownerCell(e) {
    if (!e.ownerId) return '<span class="badge badge-muted">待分配</span>';
    return E(e.ownerName || e.ownerId);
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

  /* 列表行：只放一行摘要，不含任何写操作。
     操作列按事件是否闭环区分：未关闭 → 处理，已关闭 → 查看。
     两者都是开同一个抽屉，区别只在措辞——闭环后是只读的。 */
  function listRow(e) {
    var ref = e.recordRef || {};
    var patient = (ref.patient || ref.cardNo)
      ? E(ref.patient || '—') + (ref.cardNo ? '<span class="qce-sub-inline">' + E(ref.cardNo) + '</span>' : '')
      : '<span class="qcc-muted">—</span>';
    var closed = isClosed(e);
    var act = opBtn(closed ? '查看' : '处理', 'evOpenDrawer', e.id, closed ? 'btn-ghost' : 'btn-primary');
    return '<tr class="qce-row' + (e.status === '已升级' ? ' qcc-row-high' : '') + (OPEN_ID === e.id ? ' is-open' : '') + '">' +
      '<td class="qcc-nowrap"><span class="qcc-mono qce-id">' + E(e.id) + '</span></td>' +
      '<td class="qce-td-sum" title="' + E(e.summary) + '">' + E(e.summary) + '</td>' +
      '<td>' + QCC.sevBadge(e.severity) + '</td>' +
      '<td class="qce-td-patient">' + patient + '</td>' +
      '<td class="qce-td-dept">' + E(e.dept || '—') + '</td>' +
      '<td>' + ownerCell(e) + '</td>' +
      '<td>' + QCC.statusBadge(e.status) + '</td>' +
      '<td class="qce-nowrap">' + dueCell(e) + '</td>' +
      '<td class="qcc-nowrap qce-td-actor">' + E(actorOf(e)) + '</td>' +
      '<td class="qcc-nowrap qcc-mono qce-sub">' + E(e.createdAt) + '</td>' +
      '<td class="qcc-nowrap">' + act + '</td>' +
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

    /* 三个入口：手工登记（画像之外发现的问题）、时限与升级设置、导出。
       「同步画像问题」只在该能力存在时出现——测试环境没加载接入层时不该有个点不动的按钮。 */
    var actions = '<button type="button" class="btn btn-primary btn-sm" data-qcc="evNew">登记偏差事件</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evSlaCfg">时限与升级设置</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evExport">导出</button>';
    if (QCC.sources && typeof QCC.sources.sync === 'function') {
      actions += '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evSyncSource">同步画像问题</button>';
    }

    var body = listFilters() +
      (rows
        ? '<div class="table-wrap"><table class="data-table qce-table"><thead><tr>' +
            sortTh('事件编号', 'id') +
            '<th>偏差原因</th>' + sortTh('严重程度', 'severity') +
            '<th>患者 / 来源记录</th><th>责任科室</th>' +
            '<th>责任人</th><th>状态</th>' + sortTh('处理时限', 'dueAt') +
            '<th>待办方</th>' +
            sortTh('创建时间', 'createdAt') + '<th>操作</th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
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
   * 详情抽屉：事件全貌 + 当前动作 + 修正记录 + 时间线
   *
   * 版式分两层，不再把十几个字段平铺成两列小字：
   *   ① 抬头（hero）：严重程度 / 当前状态两个徽标 + 偏差原因当标题
   *   ② 分节：事件信息（4 个字段 + 画像源状态）→ 问题描述 → 当前动作
   *   ③ 有修正记录才出现修正记录；状态变更时间线收进可展开的一行
   * 长文本（偏差原因、问题描述）都走整宽，不再挤在半列里换行。
   * ========================================================================== */

  /* 字段卡：标签在上、值在下。两列铺开，行距给足 */
  function kv(label, valueHtml) {
    return '<div class="qce-fact"><span class="qce-kv-l">' + E(label) + '</span>' +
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
    /* 整行铺开：这是「能不能验证通过」的关键证据，不该和普通字段挤在半列里 */
    return '<div class="qce-src"><span class="qce-src-l">画像源状态</span>' + badgeHtml + open + '</div>';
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

  /* 抬头只留两样：多严重 / 到哪一步（两个徽标），以及「是什么事」（偏差原因当标题）。
     创建时间、发现人、来源这类背景信息不在这里铺开——真要看，展开底部的流转记录。 */
  function heroBlock(e) {
    return '<div class="qce-hero">' +
      '<div class="qce-hero-tags">' + QCC.sevBadge(e.severity) + QCC.statusBadge(e.status) + '</div>' +
      '<h2 class="qce-hero-title">' + E(e.summary) + '</h2>' +
      '</div>';
  }

  function infoBlock(e) {
    var ref = e.recordRef || {};
    return '<div class="qce-info">' +
      kv('责任科室', E(e.dept || '—')) +
      kv('责任人', e.ownerId ? E(e.ownerName) + (e.hospital ? ' <span class="qcc-muted">（' + E(e.hospital) + '）</span>' : '')
        : '<span class="badge badge-muted">待分配</span>') +
      kv('患者 / 报告卡', (ref.patient || ref.cardNo)
        ? E(ref.patient || '—') + (ref.cardNo ? ' <span class="qcc-mono qcc-muted">' + E(ref.cardNo) + '</span>' : '')
        : '<span class="qcc-muted">—</span>') +
      kv('处理时限', (e.status === '已验证' || e.status === '关闭')
        ? dueCell(e)
        : (e.slaHours ? E(e.slaHours) + ' 小时 · ' : '') + '<span class="qcc-mono">' + E(e.dueAt) + '</span> ' + dueCell(e)) +
      sourceStateRow(e, ref) +
      '</div>';
  }

  /* 修正记录卡：逐条列出本次闭环的修正与验证结论 */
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

  /* 抽屉正文：默认只给「当前要做什么」需要的东西。
     修正记录只在真有记录时出现（处理中的事件一条都没有，不必挂个空框）；
     状态变更时间线收进可展开的一行，默认不占版面。 */
  function drawerBody(e) {
    var corrList = QCC.eventCorrections(e.id);
    var tlCount = (e.timeline || []).length;
    var desc = (e.description && e.description !== e.summary) ? e.description : '';
    return '<div class="qce-drawer">' +
      heroBlock(e) +
      '<section class="qce-sec"><div class="qce-sec-hd">事件信息</div>' + infoBlock(e) + '</section>' +
      (desc
        ? '<section class="qce-sec"><div class="qce-sec-hd">问题描述</div>' +
            '<p class="qce-desc">' + E(desc) + '</p></section>'
        : '') +
      '<section class="qce-sec"><div class="qce-sec-hd">当前动作</div>' +
        '<div class="qce-act">' + rowActionHtml(e) + '</div></section>' +
      (corrList.length
        ? '<section class="qce-sec"><div class="qce-sec-hd">修正记录<span class="qce-sec-n">' +
            corrList.length + '</span></div>' + corrList.map(correctionCard).join('') + '</section>'
        : '') +
      '<details class="qce-log"><summary>状态变更时间线<span class="qce-sec-n">' + tlCount + '</span></summary>' +
        '<div class="qce-tl">' + QCC.timeline(e.timeline) + '</div></details>' +
      '</div>';
  }

  /* 抽屉里的动作区：按状态永远只有一个动作组，不会出现空态
       待分配 / 已升级无责任人 → 指派表单（地区/机构/处理人 + 本次时限）
       处理中 / 已升级        → 提交修正表单
       已修正                 → 验证通过 / 验证不通过
       已验证                 → 关闭事件
       关闭                   → 只读 */
  function rowActionHtml(e) {
    if (isAssignable(e)) {
      return '<div class="qce-act-title">指定处理责任人</div>' + assignPanelBody(e) +
        '<div class="qce-act-btns"><button type="button" class="btn btn-primary" ' +
          'data-qcc="evAssignOk" data-arg="' + E(e.id) + '">确认指派</button></div>';
    }
    if (e.status === '处理中' || e.status === '已升级') return fixForm(e);
    if (e.status === '已修正') {
      return '<div class="qcc-hint">对照上面的修正记录与画像源状态核实：通过则进入「已验证」，不通过则退回「处理中」重新修正。</div>' +
        '<div class="qce-act-btns">' +
        opBtn('验证通过', 'evVerifyPass', e.id, 'btn-primary') + ' ' +
        opBtn('验证不通过', 'evVerifyFail', e.id, 'btn-danger') + '</div>';
    }
    if (e.status === '已验证') {
      return '<div class="qcc-hint">验证已通过。关闭后事件转为只读，整条时间线作为闭环记录长期留存。</div>' +
        '<div class="qce-act-btns">' + opBtn('关闭事件', 'evClose', e.id, 'btn-primary') + '</div>';
    }
    return '<div class="qcc-muted">事件已闭环，只读。</div>';
  }

  /* ---------------- 指派面板：地区 › 机构 › 处理人 + 本次时限 ---------------- */

  function assignCtxOf(e) {
    if (assignState.eventId !== e.id) assignState = { eventId: e.id, orgName: '', selId: '', hours: '' };
    var dept = e.dept || '';
    var rec = dept ? QCC.recommendOwner({ dept: dept, hospital: e.hospital || '' }) : null;
    return {
      single: e, dept: dept, hospital: e.hospital || '',
      rec: rec, orgName: assignState.orgName, selId: assignState.selId, hours: assignState.hours
    };
  }

  /* 当前选中的接收人：优先用户显式选的，否则系统推荐 */
  function pickCheckedId(c) {
    if (c.selId) return c.selId;
    return c.rec && c.rec.staff ? c.rec.staff.id : '';
  }

  /* 数据来源：人员目录 QCC.STAFF 决定有哪些人；机构归属优先查机构目录
     （hospitalData.regionPath），查不到的按机构名前缀在地区树里推断所属市，
     实在推断不出就归到省级。 */
  var _orgRegion = null;
  function regionTree() {
    try {
      var r = (0, eval)('regionData');
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }
  function inferRegionPath(name) {
    var tree = regionTree();
    for (var i = 0; i < tree.length; i++) {
      var cities = tree[i].children || [];
      for (var j = 0; j < cities.length; j++) {
        if (String(name).indexOf(cities[j].label) === 0) return [tree[i].label, cities[j].label];
      }
    }
    /* 地区树取不到（测试环境 / 数据未加载）时用固定的一档兜底，
       下拉框照样能选出机构与人员，不至于整个面板不可用 */
    return tree.length ? [tree[0].label] : ['全部机构'];
  }
  /* 机构 → 地区路径。只在第一次取时算一遍，人员目录是静态的 */
  function orgRegions() {
    if (_orgRegion) return _orgRegion;
    var hosp = [];
    try {
      var h = (0, eval)('hospitalData');
      if (Array.isArray(h)) hosp = h;
    } catch (e) { hosp = []; }
    var byName = {};
    hosp.forEach(function (x) { byName[x.name] = x; });
    var map = {};
    QCC.STAFF.forEach(function (s) {
      if (!s.hospital || map[s.hospital]) return;
      var h2 = byName[s.hospital];
      map[s.hospital] = (h2 && h2.regionPath && h2.regionPath.length)
        ? h2.regionPath.slice(0, 2)
        : inferRegionPath(s.hospital);
    });
    _orgRegion = map;
    return _orgRegion;
  }
  function regionKeyOf(path) { return (path || []).join('/'); }
  function regionList() {
    var map = orgRegions();
    var seen = {}, out = [];
    Object.keys(map).forEach(function (org) {
      var key = regionKeyOf(map[org]);
      if (seen[key]) return;
      seen[key] = 1;
      out.push({ key: key, label: map[org].join(' › ') });
    });
    return out.sort(function (a, b) { return a.label < b.label ? -1 : 1; });
  }
  function orgsInRegion(key) {
    var map = orgRegions();
    return Object.keys(map).filter(function (org) { return regionKeyOf(map[org]) === key; })
      .sort(function (a, b) { return a < b ? -1 : 1; });
  }
  function staffInOrg(org, recId) {
    return QCC.STAFF.filter(function (s) { return s.hospital === org; }).sort(function (a, b) {
      /* 推荐的人排第一：下拉框第一眼就能看到该派给谁 */
      var ra = a.id === recId ? 0 : 1, rb = b.id === recId ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return String(a.name) < String(b.name) ? -1 : 1;
    });
  }

  /* 打开面板时定位到哪个地区 / 机构：优先推荐人所在的机构，其次事件机构，
     最后退到第一个机构。这样「系统推荐」与下拉框里选中的是同一人。 */
  function defaultOrgOf(c) {
    if (c.orgName && orgRegions()[c.orgName]) return c.orgName;
    var recStaff = c.rec && c.rec.staff;
    if (recStaff && recStaff.hospital && orgRegions()[recStaff.hospital]) return recStaff.hospital;
    if (c.hospital && orgRegions()[c.hospital]) return c.hospital;
    var all = Object.keys(orgRegions()).sort();
    return all[0] || '';
  }

  function pickPeopleBlock(c) {
    var eid = c.single ? c.single.id : '';
    var regions = regionList();
    if (!regions.length) return QCC.alert('人员目录为空，无法选择处理人。', 'danger');
    var org = defaultOrgOf(c);
    var regionKey = regionKeyOf(orgRegions()[org]);
    var orgs = orgsInRegion(regionKey);
    var people = staffInOrg(org, c.rec && c.rec.staff ? c.rec.staff.id : '');
    var selId = pickCheckedId(c);
    /* 选中的人必须落在当前机构里；否则（例如刚切了机构）落到该机构第一个人 */
    if (!people.some(function (s) { return s.id === selId; })) {
      var first = people.filter(function (s) { return QCC.isOnDuty(s); })[0] || people[0];
      selId = first ? first.id : '';
      c.selId = selId;
    }
    c.orgName = org;
    assignState.orgName = org;
    assignState.selId = c.selId;
    var regionOpts = regions.map(function (r) {
      return '<option value="' + E(r.key) + '"' + (r.key === regionKey ? ' selected' : '') + '>' + E(r.label) + '</option>';
    }).join('');
    var orgOpts = orgs.map(function (o) {
      return '<option value="' + E(o) + '"' + (o === org ? ' selected' : '') + '>' + E(o) + '</option>';
    }).join('');
    var userOpts = people.map(function (s) {
      var off = !QCC.isOnDuty(s);
      var recId = c.rec && c.rec.staff ? c.rec.staff.id : '';
      var tail = [s.dept, s.title].filter(Boolean).join(' · ');
      return '<option value="' + E(s.id) + '"' + (s.id === selId ? ' selected' : '') + (off ? ' disabled' : '') + '>' +
        E(s.name) + '（' + E(tail) + (s.id === recId ? ' · 推荐' : '') + (off ? ' · 休假中' : '') + '）</option>';
    }).join('');
    var sel = staffById(selId);
    /* 跨科室要提前说清：指派后责任科室会跟着人走，审核与绩效都按新科室算 */
    var cross = !!(sel && c.dept && sel.dept !== c.dept);
    return '<div class="qce-pick-grid">' +
        '<div class="form-group qce-pick-region"><label>地区（省 › 市）</label>' +
          '<select id="evPickRegion" onchange="QCC.evAssignRegion(\'' + E(eid) + '\', this.value)">' + regionOpts + '</select></div>' +
        '<div class="form-group"><label>机构</label>' +
          '<select id="evPickOrg" onchange="QCC.evAssignOrg(\'' + E(eid) + '\', this.value)">' + orgOpts + '</select></div>' +
        '<div class="form-group"><label>处理人</label>' +
          '<select id="evPickUser" onchange="QCC.evAssignSelect(\'' + E(eid) + '\', this.value)">' + userOpts + '</select></div>' +
      '</div>' +
      (cross ? '<div class="qcc-hint qce-pick-cross">跨科室指派：责任科室将变更为「' + E(sel.dept) + '」</div>' : '') +
      (people.length && !people.some(function (s) { return QCC.isOnDuty(s); })
        ? '<div class="qcc-hint qce-pick-cross">该机构人员全部休假中，请换一个机构或改选其他科室</div>' : '');
  }

  /* 推荐说明：只在「需要提醒」时出现——跨科室代管 / 无人可派。
     正常推荐时下拉框里已经标了「· 推荐」，不再重复一整段说明。 */
  function pickRecAlert(c) {
    if (!c.dept) return '';                       /* 责任科室为空时下面照常可选人，不必解释 */
    if (!c.rec) {
      return QCC.alert('责任科室「' + (c.dept || '—') + '」无在岗人员，请跨科室指定；指定后责任科室同步变更。', 'danger');
    }
    var r = c.rec;
    if (!r.crossDept) return '';                  /* 正常推荐不占版面 */
    return QCC.alert('责任科室「' + E(c.dept) + '」无在岗人员。建议由 <b>' + E(r.staff.name) + '</b>（' +
      E(r.staff.dept) + ' · 在办 ' + QCC.loadOf(r.staff.id).open + '）跨科室代管，责任科室将同步变更。', 'danger');
  }

  /* 本次处理时限 + 升级规则（功能点 3 / 4）：
     默认取该严重程度的配置值，这里可以对这一条单独改；
     升级规则全局只有一份，在「时限与升级设置」里配，这里只读展示「超时会怎样」。 */
  function pickEscBlock(c) {
    var sev = c.single ? c.single.severity : '一般';
    var hours = c.hours ? Number(c.hours) : QCC.slaOf(sev);
    var esc = QCC.escalationCfg();
    var sevCls = (QCC.SEVERITY_META[sev] || {}).cls || 'badge-neutral';
    var note = '超过时限' + (esc.onOverdue
      ? '自动升级' + (esc.notifyReviewer ? '并通知督办人' : '并置顶标红')
      : '不升级（仅记录）') +
      (esc.remindAt2x ? '；超时达两倍上报管理员' : '');
    return '<div class="qce-esc-mark">' +
        '<span class="badge ' + sevCls + '">' + E(sev) + '</span>' +
        '<span class="qce-esc-state ' + (esc.onOverdue ? 'is-on' : 'is-off') + '">' +
          (esc.onOverdue ? '超时自动升级' : '超时不升级') + '</span>' +
      '</div>' +
      '<div class="qcc-form-grid qce-esc-grid">' +
        '<div class="form-group qcc-field" data-field="evPickHours">' +
          '<label for="evPickHours"><span class="qcc-req">*</span>本次处理时限（小时）</label>' +
          '<input id="evPickHours" type="number" min="1" max="720" step="1" value="' + E(hours) + '"' +
            ' oninput="QCC.evAssignHours(\'' + E(c.single ? c.single.id : '') + '\', this.value)">' +
          '<div class="qcc-hint">默认按「' + E(sev) + '」取 ' + E(QCC.slaOf(sev)) + ' 小时，可对这一条单独调整</div>' +
          '<div class="field-error"></div>' +
        '</div>' +
        '<div class="form-group qcc-field">' +
          '<label>升级机制</label>' +
          '<div class="qce-readonly">' + note + '</div>' +
          '<div class="qcc-hint">全局配置，<a href="javascript:void(0)" class="qcc-op-link" data-qcc="evSlaCfg">点此修改</a></div>' +
        '</div>' +
      '</div>';
  }

  function assignPanelBody(e) {
    var c = assignCtxOf(e);
    return pickEscBlock(c) + pickRecAlert(c) + pickPeopleBlock(c);
  }

  /* ---------------- 提交修正表单 ---------------- */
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
        placeholder: '填写修正后的准确值',
        hint: '提交后与「当前值」逐项对照留痕，如「形态码 8041/3（小细胞癌）」'
      });
    }

    return '<div class="qce-fix-panel">' +
      (e.sourceLane === 'missing'
        ? QCC.alert('这条事件来自画像字段缺失：修正值会直接写入画像（' +
            (meta ? meta.dim + ' ▸ ' + meta.label : e.sourceRule) +
            '），写入后画像侧的缺失判定即消失，审核人才能验证通过。', 'info')
        : '') +
      /* 旧值只留一行「当前值」，不再单独占一张只读框——处理人真正要填的是修正后数据 */
      '<div class="qce-cur"><span class="qce-cur-l">当前值</span><span class="qce-cur-v">' +
        E(meta ? ('「' + meta.label + '」未记录') : recordSnapshot(e)) + '</span></div>' +
      '<div class="qcc-form-grid">' +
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
        '<button type="button" class="btn btn-primary" data-qcc="evFixSubmit" data-arg="' + E(e.id) + '">提交修正</button>' +
      '</div></div>';
  }

  /* ============================================================================
   * 功能点 1：登记偏差事件
   * 画像同步只覆盖「画像算得出来」的问题。登记、随访、病案环节人工发现的问题
   * （报告卡串号、纸质原件与系统不符…）没有画像规则可命中，必须能手工登记，
   * 否则这些偏差在这套系统里连记都记不下来。
   * ========================================================================== */
  var SOURCE_OPTIONS = ['登记报告卡', '随访记录', '病理报告', '影像报告', '病案首页', '死亡登记', '其他'];

  QCC.evNew = function () {
    var deptOpts = QCC.DEPTS.map(function (d) {
      return '<option value="' + E(d) + '">' + E(d) + '</option>';
    }).join('');
    var srcOpts = SOURCE_OPTIONS.map(function (s) {
      return '<option value="' + E(s) + '">' + E(s) + '</option>';
    }).join('');
    var m = QCC.modal({
      wide: true,
      title: '登记偏差事件',
      body:
        '<div class="qcc-hint qce-new-hint">登记后事件进入「待分配」，按严重程度自动定时限，' +
          '并通知审核人指派责任人。画像能自动发现的问题不必手工登记，用「同步画像问题」。</div>' +
        '<div class="qcc-form-grid">' +
          QCC.field({
            id: 'evNewSummary', label: '偏差原因', required: true, wide: true,
            placeholder: '一句话说清哪里不对，例如「病理分级与病理报告原文不一致」'
          }) +
          QCC.field({
            id: 'evNewDesc', label: '问题描述', type: 'textarea', wide: true,
            placeholder: '具体是哪个字段、当前值与应为的值、依据是什么'
          }) +
          '<div class="form-group qcc-field" data-field="evNewSeverity">' +
            '<label><span class="qcc-req">*</span>严重程度</label>' +
            '<div class="qcc-radio-group">' +
              QCC.SEVERITIES.map(function (s, i) {
                return '<label class="qcc-radio"><input type="radio" name="evNewSeverity" value="' + E(s) + '"' +
                  (i === 0 ? ' checked' : '') + ' onchange="QCC.evNewSev(this.value)">' + E(s) + '</label>';
              }).join('') +
            '</div>' +
            '<div class="qcc-hint">处理时限 <b id="evNewSla">' + E(QCC.slaOf('一般')) + '</b> 小时（可在「时限与升级设置」调整）</div>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewDept">' +
            '<label for="evNewDept">责任科室</label>' +
            '<select id="evNewDept"><option value="">待定（由审核人指派时确定）</option>' + deptOpts + '</select>' +
            '<div class="qcc-hint">留空则由审核人按问题内容判断</div>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewSource">' +
            '<label for="evNewSource">数据来源</label>' +
            '<select id="evNewSource">' + srcOpts + '</select>' +
          '</div>' +
          QCC.field({ id: 'evNewPatient', label: '患者姓名', placeholder: '如 陈建国' }) +
          QCC.field({ id: 'evNewCard', label: '报告卡编号', placeholder: '如 JX-2026-000318' }) +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evNewOk">登记并提交</button>',
      onClose: function () { newModal = null; }
    });
    newModal = m;
  };
  var newModal = null;

  /* 切严重程度时同步下面的时限小时数：登记人要知道这一条多久要办完 */
  QCC.evNewSev = function (sev) {
    var b = el('evNewSla');
    if (b) b.textContent = String(QCC.slaOf(sev));
  };

  QCC.evNewOk = function () {
    if (!newModal) return;
    var root = newModal.el;
    clearErrors(root);
    var summary = (el('evNewSummary').value || '').trim();
    if (!summary) { fail(root, 'evNewSummary', '请填写偏差原因'); return; }
    var sevEl = root.querySelector('input[name="evNewSeverity"]:checked');
    var severity = sevEl ? sevEl.value : '一般';
    var patient = (el('evNewPatient').value || '').trim();
    var cardNo = (el('evNewCard').value || '').trim();
    /* 患者与报告卡至少给一个：都不填的事件没法回查，等于只记了一句话 */
    if (!patient && !cardNo) { fail(root, 'evNewPatient', '患者姓名与报告卡编号至少填写一项'); return; }

    var e = QCC.createEvent({
      summary: summary,
      description: (el('evNewDesc').value || '').trim() || summary,
      severity: severity,
      dept: el('evNewDept').value || '',
      source: el('evNewSource').value || '登记报告卡',
      recordRef: { patient: patient, cardNo: cardNo, recordId: '' }
    });
    newModal.close();
    QCC.toast('已登记 ' + e.id + '，处理时限至 ' + e.dueAt + '，等待指派责任人');
    /* 登记完直接打开这条的抽屉：登记人多半顺手就要指派，省一次翻列表 */
    LIST_F = {};
    LIST_PAGE = 1;
    QCC.rerender();
    QCC.evOpenDrawer(e.id);
  };

  /* ============================================================================
   * 功能点 3 / 4：时限与升级设置
   * 壳层早就提供了 QCC.saveSlaCfg / saveEscalationCfg，但一直没有任何页面入口，
   * 这两项配置事实上是写死的。现在补上弹窗，改完立即对后续建单与指派生效。
   * ========================================================================== */
  var slaModal = null;

  QCC.evSlaCfg = function () {
    var sla = QCC.slaCfg();
    var esc = QCC.escalationCfg();
    var hoursFields = QCC.SEVERITIES.map(function (s) {
      return '<div class="form-group qcc-field" data-field="sla_' + E(s) + '">' +
        '<label for="sla_' + E(s) + '"><span class="qcc-req">*</span>' + E(s) + '</label>' +
        '<input id="sla_' + E(s) + '" type="number" min="1" max="720" step="1" value="' + E(sla[s]) + '">' +
        '<div class="qcc-hint">小时</div>' +
        '<div class="field-error"></div></div>';
    }).join('');
    var checks = [
      ['escOverdue', 'onOverdue', '超过处理时限自动升级', '超时事件状态转「已升级」，并通知责任人'],
      ['escNotify', 'notifyReviewer', '升级时通知督办人', '不勾选则只置顶标红，不发通知'],
      ['esc2x', 'remindAt2x', '超时达两倍上报管理员', '审核侧环节（验证 / 关闭）超时同样适用']
    ].map(function (c) {
      return '<label class="qcc-check"><input type="checkbox" id="' + c[0] + '"' + (esc[c[1]] ? ' checked' : '') + '>' +
        '<span><b>' + E(c[2]) + '</b><i>' + E(c[3]) + '</i></span></label>';
    }).join('');

    slaModal = QCC.modal({
      wide: true,
      title: '时限与升级设置',
      body:
        '<div class="qce-cfg-sec"><div class="qce-cfg-hd">处理时限（按严重程度）</div>' +
          '<div class="qcc-hint">建单与指派时按这里的小时数定时限；指派时可对单条事件单独调整。范围 1–720 小时。</div>' +
          '<div class="qce-sla-grid">' + hoursFields + '</div></div>' +
        '<div class="qce-cfg-sec"><div class="qce-cfg-hd">升级机制</div>' +
          '<div class="qcc-hint">决定超过处理时限后系统怎么处置。关闭自动升级后，超时事件只留在时间线上，不再改状态。</div>' +
          '<div class="qce-check-list">' + checks + '</div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-ghost" data-qcc="evSlaReset">恢复默认</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evSlaSave">保存设置</button>',
      onClose: function () { slaModal = null; }
    });
  };

  /* 写复选框：与 isChecked 对称，浏览器与模拟 DOM 都能正确落值 */
  function setChecked(node, on) {
    if (!node) return;
    node.checked = !!on;
    if (on) node.setAttribute('checked', 'checked');
    else node.removeAttribute('checked');
  }

  function readSlaForm(root) {
    var obj = {};
    QCC.SEVERITIES.forEach(function (s) {
      obj[s] = Number((root.querySelector('#sla_' + s) || {}).value);
    });
    return obj;
  }

  /* 读复选框：浏览器里 .checked 是布尔值；linkedom 等模拟 DOM 只认 checked 属性，
     读出来是 undefined。两种都兼容，测试与真实页面走同一套口径。 */
  function isChecked(node) {
    if (!node) return false;
    if (typeof node.checked === 'boolean') return node.checked;
    return node.hasAttribute('checked');
  }

  QCC.evSlaSave = function () {
    if (!slaModal) return;
    var root = slaModal.el;
    clearErrors(root);
    var vals = readSlaForm(root);
    var bad = QCC.SEVERITIES.filter(function (s) {
      return !(isFinite(vals[s]) && vals[s] >= 1 && vals[s] <= 720);
    });
    if (bad.length) {
      fail(root, 'sla_' + bad[0], '请填写 1–720 之间的小时数');
      return;
    }
    QCC.saveSlaCfg(vals);
    QCC.saveEscalationCfg({
      onOverdue: isChecked(el('escOverdue')),
      notifyReviewer: isChecked(el('escNotify')),
      remindAt2x: isChecked(el('esc2x'))
    });
    slaModal.close();
    QCC.toast('时限与升级设置已保存，后续建单与指派按新配置执行');
    QCC.rerender();
  };

  QCC.evSlaReset = function () {
    if (!slaModal) return;
    var root = slaModal.el;
    QCC.SEVERITIES.forEach(function (s) {
      var box = root.querySelector('#sla_' + s);
      if (box) box.value = String(QCC.SLA_DEFAULT[s]);
    });
    setChecked(root.querySelector('#escOverdue'), !!QCC.ESCALATE_DEFAULT.onOverdue);
    setChecked(root.querySelector('#escNotify'), !!QCC.ESCALATE_DEFAULT.notifyReviewer);
    setChecked(root.querySelector('#esc2x'), !!QCC.ESCALATE_DEFAULT.remindAt2x);
    QCC.toast('已填入默认值，点「保存设置」生效');
  };

  /* ============================================================================
   * 抽屉开关
   * ========================================================================== */
  function closeDrawer() {
    if (drawer) { var d = drawer; drawer = null; d.close(); }
    OPEN_ID = '';
  }

  /* 句柄是否还挂在文档里。切页（navigateTo 重绘 #pageContainer）会把抽屉节点一起清掉，
     但模块里的句柄还在——这时不能只往脱树的节点里写内容，否则「点了没反应」。 */
  function drawerAlive() {
    return !!(drawer && drawer.el && document.body.contains(drawer.el));
  }

  function paintDrawer() {
    if (!OPEN_ID) return;
    var e = QCC.findEvent(OPEN_ID);
    if (!e) { closeDrawer(); return; }
    if (!drawerAlive()) {
      drawer = QCC.drawer({
        title: '偏差事件 · ' + OPEN_ID,
        body: '',
        onClose: function () { drawer = null; OPEN_ID = ''; rerenderList(); }
      });
    }
    drawer.el.querySelector('.qcc-drawer-body').innerHTML = drawerBody(e);
  }

  /* 重绘列表但不重开抽屉：抽屉是独立挂载的节点，挂在 #pageContainer 里，
     直接整页重绘会把浮层一起抹掉。所以重绘前把浮层摘出来，重绘后再挂回去。
     （早先先建抽屉再重绘，抽屉当场就被 innerHTML 覆盖掉了，表现为「点了没反应」。） */
  function rerenderList() {
    var host = document.getElementById('pageContainer');
    if (!host || !QCC.currentPageId) return;
    var floats = Array.prototype.slice.call(host.querySelectorAll(':scope > .qcc-mask'));
    floats.forEach(function (m) { host.removeChild(m); });
    host.innerHTML = QCC.renderPage(QCC.currentPageId);
    floats.forEach(function (m) { host.appendChild(m); });
    QCC.syncBell();
  }

  /* 打开 / 刷新抽屉。事件不在当前筛选结果里时清掉筛选，否则跳过来看不到它 */
  QCC.evOpenDrawer = function (id) {
    var e = QCC.findEvent(id);
    if (!e) { QCC.toast('事件不存在', 'error'); return; }
    QCC.markEventRead(id, QCC.inboxOwner ? QCC.inboxOwner() : '');
    if (OPEN_ID !== id) assignState = { eventId: '', orgName: '', selId: '', hours: '' };
    OPEN_ID = id;
    paintDrawer();
    rerenderList();
  };
  QCC.evCloseDrawer = function () { closeDrawer(); rerenderList(); };

  /* 外部各处（通知、知识库、绩效、终末、待办）跳「qcc-event|<id>」统一落到列表并打开抽屉 */
  QCC.evOpen = function (id) {
    if (!id) return;
    LIST_F = {};
    LIST_PAGE = 1;
    var e = QCC.findEvent(id);
    if (e) {
      var idx = scopedEvents().indexOf(e);
      LIST_PAGE = Math.max(1, Math.floor(idx / PAGE_SIZE) + 1);
    }
    go('qcc-events');
    setTimeout(function () { QCC.evOpenDrawer(id); }, 60);
  };
  QCC.evBack = function () { closeDrawer(); go('qcc-events'); };

  /* ============================================================================
   * 列表交互
   * ========================================================================== */

  /* 筛选状态：下拉直接读 value */
  QCC.evFilter = function (node) {
    if (!node || !node.id) return;
    LIST_F[node.id] = node.value;
    LIST_PAGE = 1;
    QCC.rerender();
  };

  /* 搜索：边打边筛。整页重绘会丢焦点，所以重绘后把焦点与光标位置放回搜索框。 */
  var searchTimer = null, searchFocusPos = 0;
  QCC.evSearch = function (node) {
    if (!node) return;
    LIST_F.evSearch = node.value;
    searchFocusPos = node.selectionStart || 0;
    LIST_PAGE = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      QCC.rerender();
      var box = document.getElementById('evSearch');
      if (!box) return;
      box.focus();
      try { box.setSelectionRange(searchFocusPos, searchFocusPos); } catch (e) {}
    }, 200);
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
    LIST_F.evfStatus = status || '';
    LIST_PAGE = 1;
  };

  /* 兼容旧调用：快捷范围已并进筛选条，「已超时」现在是一个筛选项 */
  QCC.evQuick = function (key) {
    LIST_F.evfOverdue = key === 'overdue' ? '1' : '';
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

  QCC.evExport = function () {
    var list = filteredEvents();
    var rows = [['事件编号', '偏差原因', '来源', '患者', '报告卡', '责任科室', '责任人', '严重程度', '状态', '处理时限', '创建时间']];
    list.forEach(function (e) {
      var ref = e.recordRef || {};
      rows.push([
        e.id, e.summary, e.source || '', ref.patient || '', ref.cardNo || '',
        e.dept, e.ownerName || '待分配', e.severity, e.status,
        QCC.countdown(e.dueAt).text, e.createdAt
      ]);
    });
    downloadCsv('偏差事件_' + QCC.today() + '.csv', rows);
    QCC.toast('已导出 ' + list.length + ' 条事件');
  };

  /* ============================================================================
   * 指派交互
   * ========================================================================== */

  /* 换地区：机构下拉跟着换，处理人回到该地区第一个机构的第一位在岗人员 */
  QCC.evAssignRegion = function (eventId, key) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    assignCtxOf(e);
    var orgs = orgsInRegion(String(key || ''));
    assignState.orgName = orgs[0] || '';
    assignState.selId = '';
    paintDrawer();
  };
  /* 换机构：处理人下拉跟着换，并自动选中该机构第一位在岗人员（省一次点选） */
  QCC.evAssignOrg = function (eventId, org) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    assignCtxOf(e);
    assignState.orgName = String(org || '');
    assignState.selId = '';
    paintDrawer();
  };
  QCC.evAssignSelect = function (eventId, id) {
    var e = QCC.findEvent(eventId);
    if (!e || !id) return;
    assignCtxOf(e);
    assignState.selId = String(id);
    paintDrawer();                                 /* 重绘一次，让跨科室提示与下拉同步 */
  };
  /* 本次时限：只记状态，不重绘——输入框边打边重绘会丢焦点与光标 */
  QCC.evAssignHours = function (eventId, val) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    assignCtxOf(e);
    assignState.hours = String(val == null ? '' : val);
  };

  QCC.evAssignOk = function (eventId) {
    var e = QCC.findEvent(eventId);
    if (!e) return;
    var root = drawer ? drawer.el : document;
    clearErrors(root);

    var pickId = selectValue(el('evPickUser')) || assignState.selId || '';
    if (!pickId) { QCC.toast('请选择责任人', 'error'); return; }
    var who = staffById(pickId);

    /* 本次时限：空 = 按严重程度默认值；填了就必须是 1–720 的整数 */
    var hoursBox = el('evPickHours');
    var rawHours = hoursBox ? String(hoursBox.value || '').trim() : '';
    var hours = QCC.slaOf(e.severity);
    if (rawHours !== '') {
      var n = Number(rawHours);
      if (!isFinite(n) || n < 1 || n > 720 || Math.round(n) !== n) {
        fail(root, 'evPickHours', '请填写 1–720 之间的整数小时');
        return;
      }
      hours = n;
    }

    var res = QCC.transition(e.id, 'assign', { ownerId: pickId, hours: hours });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    assignState = { eventId: '', orgName: '', selId: '', hours: '' };
    QCC.toast('已指派给 ' + who.name + '（' + who.dept + '），处理时限 ' + hours + ' 小时，至 ' + res.event.dueAt);
    paintDrawer();
    rerenderList();
  };

  /* ============================================================================
   * 修正 / 验证 / 关闭
   * ========================================================================== */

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

    /* 校验：修正后数据、原因都必填，错误提示贴在对应字段下 */
    var root = drawer ? drawer.el : document;
    clearErrors(root);
    var bad = false;
    if (isModes) { if (!after) bad = fail(root, 'evFixModes', '请至少填写一项治疗方式') || bad; }
    else if (!after) bad = fail(root, 'evFixAfter', '请填写修正后数据') || bad;
    if (!reason) bad = fail(root, 'evFixReason', '请填写修正原因') || bad;
    if (bad) return;

    var e = QCC.findEvent(eventId);

    /* 缺失字段类事件：修正值必须落进画像，否则问题仍在、审核永远过不了。
       这一步写进 spQcSuppSet，spProfileRead 立即读到新值，回查 hasIssue 变 false。
       写完必须回读确认——补录值被 spProfileRead 判为仍缺失（如写了「不详」），
       说明这个值没用，不能让它带着「已修正」的状态流到审核人那里。 */
    if (e && e.sourceLane === 'missing' && window.SP_QC_API && window.SP_QC_API.supplement) {
      var evId = (e.recordRef || {}).recordId;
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
    QCC.toast(e && e.sourceLane === 'missing'
      ? '已补录到画像并提交，事件状态流转为「已修正」，等待审核'
      : '修正已提交，事件状态流转为「已修正」，等待审核');
    paintDrawer();
    rerenderList();
  };

  QCC.evVerifyPass = function (eventId) {
    var e0 = QCC.findEvent(eventId);
    if (!e0) return;
    /* 单一身份下「提交人 = 验证人」是常态，不再按角色判断是否提醒；
       改为按事件实际的责任人是否就是当前处理人来提示。 */
    var selfReview = !!(e0.ownerId && e0.ownerId === QCC.currentOwnerId());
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
        paintDrawer();
        rerenderList();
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
    if (!reason) { fail(root, 'evReject', '请填写驳回原因'); return; }
    var res = QCC.transition(id, 'verify', { pass: false, rejectReason: reason });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    verifyModal.close();
    QCC.toast('已驳回，事件退回「处理中」');
    paintDrawer();
    rerenderList();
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
        paintDrawer();
        rerenderList();
        return true;
      }
    });
  };

  /* ============================================================================
   * 来源联动
   * ========================================================================== */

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

  QCC.evGoPatient = function (recordId) {
    /* 优先按记录定位患者，取不到时退到专科画像患者列表 */
    var rec = findRecord(recordId);
    if (rec && typeof window._spGoPatient === 'function') {
      window._spGoPatient(rec.id);
      return;
    }
    go('sp-patients');
  };

  /* 全局委托只认 QCC.actions；把本页的 data-qcc 动作名登记进去 */
  ['evOpen', 'evBack', 'evQuick', 'evNew', 'evNewOk', 'evNewSev',
    'evSlaCfg', 'evSlaSave', 'evSlaReset',
    'evFilterReset', 'evPage', 'evSort', 'evExport',
    'evOpenDrawer', 'evCloseDrawer',
    'evAssignRegion', 'evAssignOrg', 'evAssignSelect', 'evAssignHours', 'evAssignOk',
    'evFixSubmit', 'evVerifyPass', 'evVerifyFail', 'evVerifyFailOk', 'evClose',
    'evGoPatient', 'evOpenOrigin', 'evSyncSource'
  ].forEach(function (name) {
    QCC.actions[name] = function (arg) { QCC[name](arg); };
  });
  /* 这两个是内联 onchange 调的，参数是 DOM 节点不是 id */
  QCC.actions.evFilter = function () {};
  QCC.actions.evSearch = function () {};

  /* ============================================================================
   * 路由注册与样式
   * ========================================================================== */
  QCC.register('qcc-events', renderEvents);
  /* 旧链接兼容：qcc-event|<id> 一律回到列表并打开该条的抽屉 */
  QCC.registerPrefix('qcc-event|', function (pageId) {
    var id = String(pageId).slice(String(pageId).indexOf('|') + 1);
    QCC.currentPageId = 'qcc-events';
    var html = QCC.renderPage('qcc-events');
    setTimeout(function () { QCC.evOpenDrawer(id); }, 0);
    return html;
  });

  var CSS = [
    /* 已闭环事件的时限列显示实际用时，不再挂红色超时 */
    '.qcc-cd-done{color:#5b6b7f;font-size:12.5px}',

    /* ---- 列表 ---- */
    '.qce-table{width:100%;table-layout:auto}',
    '.qce-table th.qce-th-sort{cursor:pointer;user-select:none}',
    '.qce-table th.qce-th-sort:hover{color:var(--primary)}',
    '.qce-td-sum{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qce-id{font-size:12.5px;color:var(--color-text-body)}',
    '.qce-td-patient{font-size:13px;max-width:140px;line-height:1.35}',
    '.qce-td-dept{font-size:13px;color:var(--color-text-body);white-space:nowrap}',
    '.qce-td-actor{font-size:12.5px;color:#64748b;white-space:nowrap}',
    '.qce-row:hover>td{background:#f8fafc}',
    '.qce-row.is-open>td{background:var(--primary-soft)}',
    '.qce-sub-inline{display:block;margin-top:1px;font-size:11px;color:#94a3b8;font-family:var(--font-num,monospace)}',
    '.qce-pagination .void-pagination-controls button.is-active{background:var(--primary-soft);' +
      'border-color:var(--primary);color:var(--primary);font-weight:600}',

    /* ---- 抽屉 ---- */
    /* 版式：抬头 → 分节；节与节之间只靠留白分隔，不再每节都压一条分割线 */
    '.qce-drawer{display:flex;flex-direction:column;gap:26px;padding:2px 0 8px}',
    '.qce-hero{padding-bottom:20px;border-bottom:1px solid var(--border)}',
    '.qce-hero-tags{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}',
    '.qce-hero-title{margin:0;font-size:17px;font-weight:600;line-height:1.55;color:var(--color-text-title)}',
    '.qce-sec{margin:0}',
    '.qce-sec-hd{display:flex;align-items:center;gap:8px;margin-bottom:14px;' +
      'font-size:13px;font-weight:600;color:var(--color-text-title)}',
    '.qce-sec-hd:before{content:"";flex:0 0 3px;width:3px;height:13px;border-radius:2px;background:var(--primary)}',
    '.qce-sec-n{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;' +
      'padding:0 6px;border-radius:9px;background:#eef2f7;color:#64748b;font-size:11.5px;font-weight:600}',
    /* 字段卡：标签在上、值在下，两列，行距 18 / 列距 28 */
    '.qce-info{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 28px}',
    '@media(max-width:560px){.qce-info{grid-template-columns:1fr}}',
    '.qce-fact{min-width:0}',
    '.qce-kv-l{display:block;margin-bottom:3px;font-size:12px;color:#8a94a3}',
    '.qce-kv-v{display:block;font-size:13.5px;line-height:1.65;color:var(--color-text-title);word-break:break-word}',
    '.qce-src{grid-column:1/-1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;' +
      'padding:10px 12px;border-radius:8px;background:#f8fafc}',
    '.qce-src-l{font-size:12px;color:#8a94a3}',
    /* 长文本整宽铺开，行高放宽到 1.95 */
    '.qce-desc{margin:0;padding:14px 16px;border-radius:8px;background:#f8fafc;' +
      'font-size:13.5px;line-height:1.95;color:var(--color-text-body)}',
    '.qce-act{padding:0}',
    /* 旧值：一行带过 */
    '.qce-cur{display:flex;gap:8px;margin-bottom:14px;font-size:12.5px;line-height:1.7;color:#5b6673}',
    '.qce-cur-l{flex:0 0 auto;color:#94a3b8}',
    '.qce-cur-v{min-width:0;word-break:break-word}',
    /* 流转记录：默认收起，一行标题占位 */
    '.qce-log{border-top:1px solid var(--border);padding-top:16px;margin-top:2px}',
    '.qce-log>summary{display:flex;align-items:center;gap:8px;cursor:pointer;list-style:none;' +
      'font-size:13px;font-weight:600;color:var(--color-text-title)}',
    '.qce-log>summary::-webkit-details-marker{display:none}',
    '.qce-log>summary:after{content:"⌄";margin-left:auto;color:#94a3b8;font-weight:400}',
    '.qce-log[open]>summary:after{transform:rotate(180deg)}',
    '.qce-log>summary:hover{color:var(--primary)}',
    '.qce-log .qce-tl{margin-top:14px}',
    '.qce-tl{max-height:420px;overflow:auto;padding-right:2px}',
    '.qce-act-title{font-size:13px;font-weight:600;color:var(--color-text-title);margin-bottom:10px}',
    '.qce-act-btns{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}',
    '.qce-act .qcc-hint{margin-bottom:4px}',
    '.qce-correction{padding:14px 16px;margin-bottom:10px;border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qce-correction:last-child{margin-bottom:0}',
    '.qce-cx-head{display:flex;align-items:center;gap:10px;margin-bottom:6px;font-size:12px}',
    '.qce-cx-diff{font-size:13px;line-height:1.85}',
    '.qce-cx-reason{font-size:12.5px;line-height:1.7;color:var(--color-text-body);margin-top:6px}',
    '.qce-cx-meta{font-size:12px;color:var(--color-text-muted);margin-top:6px}',
    '.qce-cx-reject{font-size:12.5px;color:#842029;background:#fde7ea;border-radius:4px;padding:6px 9px;margin-top:6px}',

    /* ---- 指派面板 ---- */
    '.qce-esc-mark{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '.qce-esc-state{font-size:12px;font-weight:600;padding:1px 8px;border-radius:9px}',
    '.qce-esc-state.is-on{background:#fff4e5;color:#8a6100}',
    '.qce-esc-state.is-off{background:#f1f5f9;color:#64748b}',
    '.qce-esc-grid{margin-bottom:12px}',
    '.qce-pick-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin-top:12px}',
    '@media(max-width:640px){.qce-pick-grid{grid-template-columns:1fr}}',
    '.qce-pick-region{grid-column:1/-1}',
    '.qce-pick-grid .form-group label{font-size:12px;color:#667085;font-weight:600}',
    '.qce-pick-grid select{width:100%;min-width:0;height:36px;padding:0 10px;border:1px solid #d1d8e0;' +
      'border-radius:5px;background:#fff;color:#1f2937;font-size:13px}',
    '.qce-pick-cross{margin-top:8px;color:#8a6100}',

    /* ---- 修正表单 ---- */
    '.qce-fix-panel{padding:0}',
    /* 修正表单改成单列：只剩「修正后数据 / 原因 / 附件」三项，两列会留出半边空白 */
    '.qce-fix-panel .qcc-form-grid{grid-template-columns:1fr}',
    '.qce-readonly{min-height:36px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:4px;background:#f1f5f9;' +
      'color:#475569;font-size:13px;line-height:1.6}',
    '.qce-mode-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 14px;padding-top:6px}',
    '@media(max-width:900px){.qce-mode-grid{grid-template-columns:1fr}}',
    '.qce-mode-row{display:flex;align-items:center;gap:8px}',
    '.qce-mode-name{flex:0 0 44px;font-size:13px;color:#334155}',
    '.qce-mode-row select{flex:1;height:32px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:13px;padding:0 8px}',

    /* ---- 登记弹窗 / 设置弹窗 ---- */
    '.qce-new-hint{margin-bottom:14px}',
    /* 设置弹窗：三个时限横排一行，别各占一整行把弹窗撑得老高 */
    '.qce-sla-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 14px;margin-top:10px}',
    '@media(max-width:640px){.qce-sla-grid{grid-template-columns:1fr}}',
    '.qce-sla-grid .qcc-hint{margin-top:2px}',
    '.qce-cfg-sec{padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid var(--border)}',
    '.qce-cfg-sec:last-child{border-bottom:0;margin-bottom:0;padding-bottom:0}',
    '.qce-cfg-hd{font-size:13px;font-weight:600;color:#1f2937;margin-bottom:6px}',
    '.qce-check-list{display:flex;flex-direction:column;gap:10px;margin-top:10px}',
    '.qcc-check{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--border);' +
      'border-radius:6px;background:#fff;cursor:pointer}',
    '.qcc-check input{margin-top:3px;flex:0 0 auto}',
    '.qcc-check span{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '.qcc-check b{font-size:13px;font-weight:600;color:var(--color-text-title)}',
    '.qcc-check i{font-style:normal;font-size:12px;color:#64748b}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qce-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  if (typeof console !== 'undefined') console.log('[qc-center-events] loaded');
})();
