/* ============================================================================
   MDT质控工作台（window.MDTC）—— 2026-11-26 架构重构版
   ----------------------------------------------------------------------------
   与全站质控工作台（tq- / rcq- / dcq- 等）同一套架构：
     数据/规则层：window.qcMdt.workflow（qc-mdt-workflow.js，localStorage 单一事实源）
     渲染层    ：本文件，同步直调工作流，零网络请求——file:// 双击 app.html 即可用，
                 不再依赖 _srv.js / 8017 端口 / 会话，"服务不可达"这类故障从根上消失。
     路由      ：菜单页 mdt-qc + 隐藏详情页 mdt-qc-case|<kind>|<id>（hash 深链，
                 刷新不丢位置）；旧菜单 id qc-tnm 在本模块入口重定向。
     身份      ：免登录原型的演示身份（质控员/责任医生/责任专家），仅本地状态，
                 工作流事务仍按角色守卫，越权操作会被拒绝。
   样式件    ：window.qcUI（qc-ui.js），只复用；本模块仅补身份切换与弹窗表单两处样式。
   动作前缀  ：data-qc="mdtw:*"，文档级代理只认自己的前缀。
   ========================================================================== */
(function () {
  'use strict';
  var U = window.qcUI;
  var W = function () { return window.qcMdt && window.qcMdt.workflow; };
  if (!U || !W()) return;

  var ST = {
    tab: 'todo',            /* todo 待办处理 | report 质控报表 */
    detail: null,           /* { kind, id } 病例质控详情 */
    retTab: 'todo',         /* 进详情前的页签，返回时恢复 */
    filters: {},
    report: { department: '', from: monthStart(), to: today() },
    exportKind: 'application',
    groupPages: {}, scroll: 0,
    who: (function () { try { return localStorage.getItem('jx.mdt.qc.who.v1') || ''; } catch (e) { return ''; } })()
  };
  /* 演示身份（原服务端 seed 用户；本地原型仅用于角色流程走通，非鉴权） */
  var IDENTS = [
    { username: 'zhangmin', name: '张质控', role: '质控员', department: '质控办' },
    { username: 'liuwei', name: '刘质控', role: '质控员', department: '质控办' },
    { username: 'wangdoctor', name: '王医生', role: '责任医生', department: '肿瘤内科' },
    { username: 'lidoctor', name: '李医生', role: '责任医生', department: '呼吸内科' },
    { username: 'zhdoctor', name: '赵医生', role: '责任医生', department: '胸外科' },
    { username: 'chenexpert', name: '陈专家', role: '责任专家', department: '肿瘤内科' }
  ];
  var LIMIT = 8, modal = null, busy = false;

  /* ---------- 基础小工具 ---------- */
  function e(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* qcUI.table 对字符串单元格做转义，只有 {h:html} 才原样输出；带样式片段必须包 H()。 */
  function H(html) { return { h: html }; }
  function mbtn(label, action, attrs, primary) {
    return '<button type="button" class="btn ' + (primary ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-qc="mdtw:' + e(action) + '" ' + (attrs || '') + '>' + e(label) + '</button>';
  }
  function stamp(s) { if (!s) return '—'; var raw = String(s).trim(); if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(raw)) raw = raw.replace(' ', 'T') + '+08:00'; var d = new Date(raw); return isNaN(d.getTime()) ? String(s) : d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }); }
  function percentage(r) { return !r || r.value == null ? '—' : r.value.toFixed(1) + '%'; }
  function fraction(r) { return r ? r.numerator + ' / ' + r.denominator : '0 / 0'; }
  function sBadge(s) { return U.badge(s, s === '通过' ? 'success' : s === '需整改' ? 'danger' : s === '待复核' ? 'accent' : s === '待质控' ? 'caution' : 'neutral'); }
  function who() {
    var cur = IDENTS.filter(function (x) { return x.username === ST.who; })[0] || IDENTS[0];
    return { username: cur.username, name: cur.name, role: cur.role, department: cur.department };
  }
  function permission(role) { return who().role === role; }
  function ownerRole(kind) { return kind === 'application' ? '责任医生' : '责任专家'; }
  function ownerOf(kind, r) { var u = who(); return u.name === r.qc.owner && u.role === ownerRole(kind); }
  function disabled(allowed, reason) { return allowed ? '' : 'disabled title="' + e(reason || '当前角色或状态不允许该操作') + '"'; }
  function validConfirmation(r) { return !!(r.qc.confirmation && r.qc.confirmation.version === r.version); }
  function localDate(ms) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function today() { return localDate(Date.now()); }
  function daysAgo(n) { return localDate(Date.now() - n * 86400000); }
  function monthStart() { return today().slice(0, 8) + '01'; }
  function downloadText(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  /* 字段样例：直接从工作流字段表生成，接入字段与服务端校验永远一致 */
  function templateJson() {
    function pick(kind) { return W().fields[kind].reduce(function (o, f) { o[f.key] = f.type === 'list' ? [] : ''; return o; }, {}); }
    return JSON.stringify({ snapshots: [pick('snapshot')], applications: [pick('application')], conclusions: [pick('conclusion')] }, null, 2);
  }
  function departments(st) {
    var out = (st.config.allowedDepartments || []).slice();
    st.applications.concat(st.conclusions).forEach(function (r) {
      var xs = (r.data.department ? [r.data.department] : []).concat(r.data.departments || []);
      xs.forEach(function (x) { if (x && out.indexOf(x) < 0) out.push(x); });
    });
    return out;
  }
  function multiCount(rf) {
    var cons = W().list('conclusion', rf), seen = {};
    cons.forEach(function (r) { var p = r.data.patientId; if (p) seen[p] = (seen[p] || 0) + 1; });
    return Object.keys(seen).filter(function (p) { return seen[p] >= 2; }).length;
  }

  /* ---------- 同步取数 ---------- */
  function caseDataOf(kind, id) {
    var opened = W().get(kind, id);
    if (!opened) return null;
    var pid = opened.data.patientId || '';
    var apps = pid ? W().list('application', {}).filter(function (r) { return r.data.patientId === pid; }) : [];
    var cons = pid ? W().list('conclusion', {}).filter(function (r) { return r.data.patientId === pid; }) : [];
    var consistency = {};
    cons.forEach(function (r) { consistency[r.id] = W().consistency(r.id); });
    var snapshot = opened.data.snapshotId ? W().getSnapshot(opened.data.snapshotId) : null;
    var st = W().state(), ids = {};
    apps.concat(cons).forEach(function (r) { ids[r.id] = 1; }); ids[opened.id] = 1;
    return {
      opened: opened, apps: apps, cons: cons, consistency: consistency, snapshot: snapshot,
      audit: st.audit.filter(function (x) { return ids[x.recordId]; }),
      notifications: st.notifications.filter(function (n) { return ids[n.recordId]; })
    };
  }

  /* ---------- 路由（mdt-qc / mdt-qc-case|kind|id，旧 qc-tnm 重定向） ---------- */
  function routeId() { return ST.detail ? 'mdt-qc-case|' + ST.detail.kind + '|' + ST.detail.id : 'mdt-qc'; }
  function refresh() {
    if (ST.detail) { if (typeof window.renderPage === 'function') window.renderPage(routeId()); return; }
    /* 主入口已并入「MDT指标统计」：本模块视图变化时同步宿主页签，再重绘宿主页 */
    if (window.qcMdtPage && window.qcMdtPage.state) window.qcMdtPage.state.tab = ST.tab;
    if (typeof window.qcRender === 'function' && window.qcMdtPage) { window.qcRender('qc-mdt'); return; }
    if (typeof window.renderPage === 'function') window.renderPage(routeId());
  }
  function todoHtml() { return todoView() + boundaryNote(); }
  function reportHtml() { return reportView() + boundaryNote(); }
  function renderPageId(id) {
    if (typeof id === 'string' && id.indexOf('mdt-qc-case|') === 0) {
      var parts = id.slice('mdt-qc-case|'.length).split('|');
      return '<div class="qc-page mdt-qc-page">' + detailView(parts[0], parts[1]) + '</div>';
    }
    if (ST.detail) return '<div class="qc-page mdt-qc-page">' + detailView(ST.detail.kind, ST.detail.id) + '</div>';
    return '<div class="qc-page mdt-qc-page">' + pageHead() + tabs() + (ST.tab === 'report' ? reportView() : todoView()) + boundaryNote() + '</div>';
  }
  function openDetail(kind, id) {
    var main = document.getElementById('mainContent'); ST.scroll = main ? main.scrollTop : 0;
    if (!ST.detail) ST.retTab = ST.tab;
    ST.detail = { kind: kind, id: id };
    refresh();
  }
  function backFromDetail() {
    ST.detail = null; ST.tab = ST.retTab || 'todo';
    refresh();
    var main = document.getElementById('mainContent');
    if (main && ST.scroll) setTimeout(function () { main.scrollTop = ST.scroll; }, 0);
  }
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === 'mdt-qc' || id === 'qc-tnm') {
      /* 旧链接兜底：主入口已并入「MDT指标统计」，有宿主页时直接落到它的待办处理页签 */
      ST.detail = null;
      if (window.qcMdtPage && window.qcMdtPage.setTab) { window.qcMdtPage.setTab(ST.tab === 'report' ? 'report' : 'todo'); return; }
      var pc0 = document.getElementById('pageContainer');
      if (pc0) pc0.innerHTML = renderPageId('mdt-qc');
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu('qc-mdt');
      if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb('qc-mdt', ST.tab === 'report' ? '质控报表' : '待办处理');
      return;
    }
    if (typeof id === 'string' && id.indexOf('mdt-qc-case|') === 0) {
      var parts = id.slice('mdt-qc-case|'.length).split('|');
      if (W().get(parts[0], parts[1])) ST.detail = { kind: parts[0], id: parts[1] };
      else ST.detail = null;
      if (window.qcMdtPage && window.qcMdtPage.state) window.qcMdtPage.state.tab = 'todo';
      var pc = document.getElementById('pageContainer');
      if (pc) pc.innerHTML = renderPageId(id);
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu('qc-mdt');
      if (typeof window.updateBreadcrumb === 'function') {
        var cd = ST.detail ? W().get(ST.detail.kind, ST.detail.id) : null;
        window.updateBreadcrumb('qc-mdt', ST.detail ? '病例质控详情 · ' + ((cd && cd.data.patientId) || ST.detail.id) : '待办处理');
      }
      var mc = document.getElementById('mainContent');
      if (mc) mc.scrollTop = 0;
      try {
        var want = '#' + routeId();
        if (decodeURIComponent((location.hash || '').replace(/^#/, '')) !== want.slice(1)) history.replaceState(null, '', want);
      } catch (err) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* ---------- 页头 / 页签 ---------- */
  /* 工作台工具条：身份切换 + 加载/示例/规则/样例/刷新（供本模块独立壳与
     MDT指标统计宿主页共用；宿主页把它放进自己的页头，不重复出现第二个标题）。 */
  function toolbarHtml() {
    var u = who();
    var who2 = IDENTS.map(function (x) {
      return '<option value="' + e(x.username) + '"' + (x.username === u.username ? ' selected' : '') + '>' + e(x.name + '（' + x.role + '）') + '</option>';
    }).join('');
    return '<label class="mdtw-who" title="切换演示身份（免登录原型）"><span>' + e(u.role) + '</span>' +
      '<select id="mdtw-who" data-mdtw-who aria-label="切换身份">' + who2 + '</select></label>' +
      (permission('质控员') ? mbtn('加载数据', 'import', '', true) + mbtn('示例数据', 'demo') + mbtn('规则配置', 'rules') : '') +
      mbtn('字段样例', 'template') + mbtn('刷新', 'refresh');
  }
  function pageHead() {
    var st = W().state(), err = W().status().error;
    return U.head('MDT质控',
      '会诊申请与结论闭环质控 · 在库申请 ' + st.applications.length + ' 条 / 结论 ' + st.conclusions.length + ' 条 · 质控规则 v' + st.config.version + ' · 数据版本 r' + st.revision +
      (err ? ' · ' + e(err) : ''),
      '', false, toolbarHtml());
  }
  function tabs() {
    return '<div class="qc-tabs">' +
      [['todo', '待办处理'], ['report', '质控报表']].map(function (v) {
        return '<button type="button" role="tab" aria-selected="' + (ST.tab === v[0]) + '" class="' + (ST.tab === v[0] ? 'on' : '') + '" data-qc="mdtw:view" data-view="' + v[0] + '">' + v[1] + '</button>';
      }).join('') + '</div>';
  }
  function boundaryNote() {
    return U.note('数据边界：数据经「加载数据」接入（HIS 对接后替换为接口推送）；方案合理性由人工确认留痕，系统不做临床合规自动判定；通知为系统站内待办。');
  }
  /* ---------- 待办处理 ---------- */
  function workload(st) {
    var apps = st.applications, cons = st.conclusions;
    var u = who(), name = u.name, role = u.role, seen = {}, pending = 0;
    function count(kind, r) { var k = kind + ':' + r.id; if (!seen[k]) { seen[k] = 1; pending++; } }
    if (role === '质控员') {
      apps.forEach(function (r) { if (r.qc.status === '待质控' || r.qc.status === '待复核') count('application', r); });
      cons.forEach(function (r) { if (r.qc.status === '待质控' || r.qc.status === '待复核') count('conclusion', r); });
    } else if (role === '责任医生') {
      apps.forEach(function (r) { if (r.qc.owner === name && r.qc.status === '需整改') count('application', r); });
    } else {
      cons.forEach(function (r) { if (r.qc.owner === name && (r.qc.status === '需整改' || (r.qc.status === '待复核' && !validConfirmation(r)))) count('conclusion', r); });
    }
    var rate = W().stats('application', { from: daysAgo(7), to: today() }).passRate;
    return { pending: pending, overdue: apps.filter(function (r) { return r.isOverdue; }).length, rate: rate };
  }
  function filterBar(st) {
    var f = ST.filters;
    function sel(key, label, values) {
      return '<div class="fg"><label>' + e(label) + '</label><select data-mdtw-filter="' + key + '"><option value="">全部</option>' +
        values.map(function (v) { return '<option ' + (v === f[key] ? 'selected' : '') + '>' + e(v) + '</option>'; }).join('') + '</select></div>';
    }
    return '<div class="qc-filter">' +
      '<div class="fg"><label>记录查询</label><input type="text" data-mdtw-filter="search" value="' + e(f.search || '') + '" placeholder="申请 / 会诊ID、患者ID、责任人或摘要"></div>' +
      sel('status', '质控状态', W().statuses) +
      sel('department', '科室', departments(st)) +
      sel('source', '数据来源', ['导入', '演示']) +
      '<div class="fg"><label>开始日期</label><input type="date" data-mdtw-filter="from" value="' + e(f.from || '') + '"></div>' +
      '<div class="fg"><label>结束日期</label><input type="date" data-mdtw-filter="to" value="' + e(f.to || '') + '"></div>' +
      '<div class="acts">' + mbtn('重置', 'reset') + mbtn('查询', 'filter', '', true) + '</div></div>';
  }
  function activeFilters() {
    var f = ST.filters, parts = [];
    if (f.onlyOverdue) parts.push('超时预警');
    if (f.status) parts.push('状态=' + f.status);
    if (f.department) parts.push('科室=' + f.department);
    if (f.source) parts.push('来源=' + f.source);
    if (f.from || f.to) parts.push('时间 ' + (f.from || '起') + ' ~ ' + (f.to || '今'));
    if (f.search) parts.push('检索“' + f.search + '”');
    if (!parts.length) return '';
    return U.note('当前筛选：' + e(parts.join('；')) + '　' + U.link('清除筛选', 'mdtw:clear-filters'), true);
  }
  function onboarding(st) {
    if (st.applications.length || st.conclusions.length) return '';
    return U.card('尚未加载MDT数据',
      U.note('通过「加载数据」接入申请、结论与快照 JSON 后开始质控；缺项加载后自动进入整改流程。演示可直接点「示例数据」。') +
      '<div class="mdtw-acts">' + mbtn('加载数据', 'import', disabled(permission('质控员')), true) + mbtn('示例数据', 'demo', disabled(permission('质控员'))) + mbtn('下载字段样例', 'template') + '</div>', '', '', true);
  }
  function queues(st) {
    var name = who().name, role = who().role;
    var apps = st.applications.map(function (r) { return { kind: 'application', r: r }; });
    var cons = st.conclusions.map(function (r) { return { kind: 'conclusion', r: r }; });
    function pick(entries, kind, pred) { return entries.filter(function (en) { return en.kind === kind && pred(en.r); }); }
    var groups = [];
    if (role === '质控员') {
      groups.push({ key: 'app-wait', title: '待质控申请', empty: '没有待质控的会诊申请', entries: pick(apps, 'application', function (r) { return r.qc.status === '待质控'; }) });
      groups.push({ key: 'con-wait', title: '待质控结论', empty: '没有待质控的会诊结论', entries: pick(cons, 'conclusion', function (r) { return r.qc.status === '待质控'; }) });
      groups.push({ key: 'rectifying', title: '整改中（责任人补正）', empty: '没有整改中的记录', entries: pick(apps, 'application', function (r) { return r.qc.status === '需整改'; }).concat(pick(cons, 'conclusion', function (r) { return r.qc.status === '需整改'; })) });
      groups.push({ key: 'review', title: '待复核（申请+结论）', empty: '没有待复核记录', entries: pick(apps, 'application', function (r) { return r.qc.status === '待复核'; }).concat(pick(cons, 'conclusion', function (r) { return r.qc.status === '待复核'; })) });
    } else if (role === '责任医生') {
      groups.push({ key: 'doc-rectify', title: '待整改申请', empty: '当前没有待整改的申请', entries: pick(apps, 'application', function (r) { return r.qc.owner === name && r.qc.status === '需整改'; }) });
    } else {
      groups.push({ key: 'exp-rectify', title: '待整改结论', empty: '当前没有待整改的结论', entries: pick(cons, 'conclusion', function (r) { return r.qc.owner === name && r.qc.status === '需整改'; }) });
      groups.push({ key: 'exp-confirm', title: '待确认结论', empty: '当前没有待确认的结论', entries: pick(cons, 'conclusion', function (r) { return r.qc.owner === name && r.qc.status === '待复核' && !validConfirmation(r); }) });
    }
    var overduePred = role === '质控员' ? function (r) { return r.isOverdue; } : function (r) { return r.isOverdue && r.qc.owner === name; };
    groups.push({ key: 'overdue', title: '超时预警（超时限未完成会诊）', empty: role === '质控员' ? '当前没有超过时限未完成会诊的申请' : '当前没有涉及自己的超时申请', entries: pick(apps, 'application', overduePred) });
    return groups;
  }
  var QUEUE_COLS = ['申请 / 会诊', '科室 / 人员', '时间 / 进度', '质控状态', '问题', '责任人 / 期限', '操作'];
  function queueRow(kind, r) {
    var d = r.data;
    var progress = kind === 'application'
      ? (r.completedAt ? '已完成 · ' : '未完成 · ') + (r.elapsedHours == null ? '耗时不可计算' : r.elapsedHours.toFixed(1) + ' 小时')
      : '报告 ' + (d.reportId || '缺失');
    return [
      H('<strong>' + e(r.id) + '</strong><div class="mdtw-sub-line">患者 ' + e(d.patientId || '缺失') + '</div>' + U.badge(r.source, r.source === '演示' ? 'neutral' : 'info')),
      H(e(kind === 'application' ? (d.department || '科室缺失') : (d.departments.join('、') || '参与科室缺失')) + '<div class="mdtw-sub-line">' + e(kind === 'application' ? (d.doctor || '申请医生缺失') : (d.experts.join('、') || '专家缺失')) + '</div>'),
      H(e(stamp(kind === 'application' ? d.requestedAt : d.reportAt)) + '<div class="mdtw-sub-line">' + e(progress) + '</div>'),
      H(sBadge(r.qc.status) + (r.isOverdue ? '<div class="mdtw-sub-line mdtw-bad">会诊超时</div>' : '') + (kind === 'conclusion' ? '<div class="mdtw-sub-line">' + (validConfirmation(r) ? '专家已确认' : '专家待确认') + '</div>' : '')),
      H(r.qc.issues.length
        ? '<span class="mdtw-bad">' + r.qc.issues.length + ' 项问题</span><div class="mdtw-sub-line" title="' + e(r.qc.issues.map(function (i) { return i.message; }).join('；')) + '">' + e(r.qc.issues[0].message) + '</div>'
        : '<span class="mdtw-ok">资料检查无缺项</span>'),
      H(e(r.qc.owner) + '<div class="mdtw-sub-line">' + (r.qc.deadline ? e(stamp(r.qc.deadline)) : '未下发整改期限') + '</div>'),
      H(U.link('详情', 'mdtw:open:' + kind + '|' + r.id))
    ];
  }
  function groupCard(g) {
    var pages = Math.max(1, Math.ceil(g.entries.length / LIMIT));
    var page = Math.min(Math.max(1, ST.groupPages[g.key] || 1), pages);
    ST.groupPages[g.key] = page;
    var body;
    if (!g.entries.length) body = '<div class="qc-empty">' + e(g.empty) + '</div>';
    else {
      body = U.table(QUEUE_COLS, g.entries.slice((page - 1) * LIMIT, page * LIMIT).map(function (en) { return queueRow(en.kind, en.r); }), { fit: true });
      if (pages > 1) body += U.pager(g.entries.length, page, LIMIT, 'mdtw:grp:' + g.key);
    }
    return U.card(g.title + (g.entries.length ? '（' + g.entries.length + ' 条）' : ''), body, '', '', true);
  }
  function noticesCard(st) {
    var u = who();
    var all = st.notifications.filter(function (n) { return !n.resolvedAt && (u.role === '质控员' || n.owner === u.name); });
    if (!all.length) return '';
    var rows = all.slice(-10).reverse().map(function (n) {
      return [
        { h: '<strong>' + e(n.owner) + '</strong>' },
        e(n.recordId),
        H(e(n.message) + '<div class="mdtw-sub-line">' + e(stamp(n.at)) + '</div>'),
        H(n.readAt ? U.badge('已读', 'neutral') : U.link('标记已读', 'mdtw:ack:' + n.id))
      ];
    });
    return U.card('系统待办', U.table(['责任人', '记录', '内容', '操作'], rows, { fit: true }), '', '', true);
  }
  function todoView() {
    var st = W().state(), w = workload(st);
    var body = U.kpis([
      { l: '待处理', v: w.pending, unit: '件', tone: 'info', m: '当前身份名下的待质控 / 待复核 / 需整改', action: 'mdtw:chip:pending' },
      { l: '超时预警', v: w.overdue, unit: '件', tone: w.overdue ? 'bad' : 'up', m: '超过 ' + st.config.timeoutHours + ' 小时未完成会诊', action: 'mdtw:chip:overdue' },
      { l: '近7日通过率', v: percentage(w.rate), tone: 'info', m: '复核通过 / 全部：' + fraction(w.rate), action: 'mdtw:chip:rate' }
    ], 3) + filterBar(st) + activeFilters() + onboarding(st);
    queues(st).forEach(function (g) { body += groupCard(g); });
    body += noticesCard(st);
    return body;
  }

  /* ---------- 质控报表 ---------- */
  function reportView() {
    var rf = ST.report, st = W().state();
    var body = '<div class="qc-filter">' +
      '<div class="fg"><label>开始日期</label><input type="date" data-mdtw-report-filter="from" value="' + e(rf.from || '') + '"></div>' +
      '<div class="fg"><label>结束日期</label><input type="date" data-mdtw-report-filter="to" value="' + e(rf.to || '') + '"></div>' +
      '<div class="fg"><label>科室</label><select data-mdtw-report-filter="department"><option value="">全部</option>' + departments(st).map(function (v) { return '<option ' + (v === rf.department ? 'selected' : '') + '>' + e(v) + '</option>'; }).join('') + '</select></div>' +
      '<div class="acts">' + mbtn('重置', 'report-reset') + mbtn('查询', 'report-filter', '', true) + '</div></div>';
    var as = W().stats('application', rf), cs = W().stats('conclusion', rf), multi = multiCount(rf);
    body += '<div class="mdtw-acts">' +
      mbtn('导出申请报表', 'export', 'data-report-kind="application" ' + disabled(!!as.total, '当前筛选范围内没有申请记录可导出'), true) +
      mbtn('导出结论报表', 'export', 'data-report-kind="conclusion" ' + disabled(!!cs.total, '当前筛选范围内没有结论记录可导出')) +
      '</div>';
    body += U.card('申请质控统计', U.kpis([
      { l: '复核通过率', v: percentage(as.passRate), tone: 'info', m: '通过 / 全部：' + fraction(as.passRate) },
      { l: '未完成超时预警', v: as.overdue, unit: '条', tone: as.overdue ? 'bad' : 'up', m: '历史超时率 ' + percentage(as.timeoutRate) + '（' + fraction(as.timeoutRate) + '）' },
      { l: '需整改', v: as.rectification, unit: '条', tone: as.rectification ? 'bad' : '', m: '待质控 / 待复核 ' + as.pending + ' 条' },
      { l: '范围内记录', v: as.total, unit: '条', tone: 'neutral', m: '问题类型分布：' + (as.problemTypes.map(function (p) { return p.type + ' ' + p.count + ' 条'; }).join('；') || '无未解决问题') }
    ], 4) +
      '<div class="mdtw-acts">' + U.link('查看超时清单', 'mdtw:report-drill:overdue') + U.link('查看需整改清单', 'mdtw:report-drill:rectify') + '</div>' +
      U.note('口径：超时率 = 历史超时（含已完成）/ 全部有效申请；通过率分母含历史超时。'), '', '', true);
    body += U.card('结论质控统计', U.kpis([
      { l: '方案合规率（人工确认）', v: percentage(cs.complianceRate), tone: 'info', m: '专家确认且复核通过 / 全部：' + fraction(cs.complianceRate) },
      { l: '修改过的结论', v: cs.modifiedRecords, unit: '条', tone: 'neutral', m: '占比 ' + fraction(cs.modificationRate) + '；共 ' + cs.modificationCount + ' 次版本变更' },
      { l: '多结论一致性病例', v: multi, unit: '例', tone: 'neutral', m: '同患者 ≥2 条会诊结论；差异对照在病例详情内嵌显示' }
    ], 3) + U.note('专家参与度：' + ((cs.expertParticipation || []).map(function (p) { return e(p.name) + ' ' + p.count + ' 次'; }).join('；') || '—') +
      '<br>合规 = 要素齐备且经专家确认；参与度为参与次数，无分母不推算参与率。'), '', '', true);
    return body;
  }

  /* ---------- 病例质控详情 ---------- */
  function value(v, links) {
    if (Array.isArray(v)) {
      if (!v.length) return '<span class="mdtw-dim">未填写</span>';
      return v.map(function (x) { return links && /^https?:\/\//i.test(x) && !/[\s<>]/.test(x) ? '<a href="' + e(x) + '" target="_blank" rel="noopener noreferrer">' + e(x) + '</a>' : e(x); }).join('<br>');
    }
    return v ? e(v) : '<span class="mdtw-dim">未填写</span>';
  }
  function dataGrid(kind, d) {
    return U.kv(W().fields[kind].map(function (f) { return [f.label, value(d[f.key], f.key === 'imageLinks')]; }), 3);
  }
  function confirmBlock(r) {
    var q = r.qc;
    if (q.confirmation) {
      return U.note('<b>当前版本专家确认：</b>' + e(q.confirmation.actor) + '　' + e(stamp(q.confirmation.at)) +
        '<br>' + e(q.confirmation.note) +
        (q.confirmation.consistencyNote ? '<br>一致性判断：' + e(q.confirmation.consistencyNote) : '') +
        (validConfirmation(r) ? '' : '<br><b>以上确认对应旧版本资料，修改后须重新确认。</b>'), !validConfirmation(r));
    }
    return U.note('责任专家尚未确认当前版本；未经确认不能复核通过。', true);
  }
  function consistencyBlock(r, c) {
    if (!c) return '';
    if (c.records.length < 2) return U.note('一致性评估：同患者暂无第二条会诊结论。');
    var diffs = c.hasDifferences
      ? U.table(['对比', '字段', '前值', '后值'], c.differences.reduce(function (rows, pair) {
        return rows.concat(pair.fields.map(function (f) { return [e(pair.fromId) + ' → ' + e(pair.toId), e(f.label), e(f.before || '（空）'), e(f.after || '（空）')]; }));
      }, []), { fit: true })
      : U.note('一致性评估：无文本差异（非临床合规判定）。');
    return '<div class="mdtw-subhead">一致性评估 · 同患者 ' + c.records.length + ' 条结论' + (c.hasDifferences ? ' · 文本差异 ' + c.differences.length + ' 组' : '') + '</div>' +
      U.note(e(c.note)) + diffs +
      '<div class="mdtw-acts">' + U.link('导出一致性报告', 'mdtw:consistency-export:' + r.id) + '</div>';
  }
  function logSection(q, r) {
    var out = '';
    out += '<div class="mdtw-subhead">意见及复核反馈（' + q.comments.length + ' 条）</div>';
    out += q.comments.length
      ? U.table(['时间', '操作人', '意见'], q.comments.map(function (x) { return [e(stamp(x.at)), e(x.actor) + (x.role ? '（' + e(x.role) + '）' : ''), e(x.note)]; }), { fit: true })
      : U.note('暂无人工意见。');
    if (q.review) out += U.note('<b>最近复核 ' + e(q.review.decision) + '：</b>' + e(q.review.actor) + '；' + e(q.review.note), q.review.decision === '退回');
    out += '<div class="mdtw-subhead">整改证据（' + q.submissions.length + ' 次）</div>';
    out += q.submissions.length
      ? U.table(['时间', '责任人', '资料版本', '整改说明与证据'], q.submissions.map(function (x) { return [e(stamp(x.at)), e(x.actor), 'v' + x.version, e(x.evidence)]; }), { fit: true })
      : U.note('暂无整改证据。');
    out += '<div class="mdtw-subhead">资料版本（' + r.history.length + ' 个）</div>';
    out += U.table(['版本', '时间', '操作人', '变更原因'], r.history.map(function (x) { return ['v' + x.version, e(stamp(x.at)), e(x.actor), e(x.reason)]; }), { fit: true });
    return out;
  }
  function recordSection(kind, r, focus, consistencyMap) {
    var q = r.qc, qcRole = permission('质控员'), own = ownerOf(kind, r);
    var canReview = qcRole && who().name !== q.owner && q.status === '待复核';
    var ctx = 'data-kind="' + kind + '" data-id="' + e(r.id) + '"';
    var meta = U.kv([
      ['质控状态', sBadge(q.status) + (kind === 'application' && r.isOverdue ? ' ' + U.badge('会诊超时', 'danger') : '')],
      ['责任人', e(q.owner) || '—'],
      ['整改期限', q.deadline ? e(stamp(q.deadline)) : '未下发'],
      ['上次检查', e(stamp(q.checkedAt))],
      ['资料版本', 'v' + r.version + (r.source ? ' · ' + e(r.source) : '')],
      ['规则版本', 'v' + q.ruleVersion + '（当前规则 v' + W().state().config.version + '）']
    ], 3);
    var issues = q.issues.length
      ? U.table(['类型', '问题', '处理建议'], q.issues.map(function (i) { return [e(i.type || ''), { h: '<b>' + e(i.message) + '</b>' }, e(i.suggestion || '')]; }), { fit: true })
      : U.note('自动资料检查无缺项。');
    var advis = (q.advisories || []).map(function (a) { return U.note(e(a.message)); }).join('');
    var actions = '<div class="mdtw-acts">' +
      mbtn('重新检查', 'run-one', ctx + ' ' + disabled(qcRole)) +
      mbtn('提交质控意见', 'opinion', ctx + ' ' + disabled(qcRole && !own)) +
      mbtn('指派责任 / 期限', 'assign', ctx + ' ' + disabled(qcRole && q.status !== '通过')) +
      mbtn('补录整改资料', 'edit', ctx + ' ' + disabled(own)) +
      mbtn('提交整改复核', 'submit', ctx + ' ' + disabled(own && q.status === '需整改'), true) +
      (kind === 'conclusion' ? mbtn('专家确认', 'confirm', ctx + ' ' + disabled(own && q.status === '待复核')) : '') +
      mbtn('复核通过', 'review-pass', ctx + ' ' + disabled(canReview)) +
      mbtn('复核退回', 'review-return', ctx + ' ' + disabled(canReview)) +
      '</div>';
    var extra = kind === 'conclusion' ? confirmBlock(r) + consistencyBlock(r, consistencyMap && consistencyMap[r.id]) : '';
    var body = meta + '<div class="mdtw-subhead">自动检查问题（' + q.issues.length + ' 项）</div>' + issues + advis + actions + extra +
      '<div class="mdtw-subhead">原始资料</div>' + dataGrid(kind, r.data) + logSection(q, r);
    return U.card((kind === 'application' ? 'MDT会诊申请' : 'MDT会诊结论') + ' · ' + e(r.id) + (focus ? '（当前打开）' : ''), body, '', '', true);
  }
  function auditTable(audit) {
    return U.table(['时间', '记录', '操作', '操作人', '说明', '状态流转'], audit.map(function (x) {
      return [e(stamp(x.at)), e(x.recordId || '—'), e(x.action), e(x.actor) + ' / ' + e(x.role), e(x.note || ''), e((x.fromStatus || '') + ' → ' + (x.toStatus || ''))];
    }), { fit: true });
  }
  function detailView(kind, id) {
    var cd = caseDataOf(kind, id);
    if (!cd) {
      return U.head('病例质控详情', '', '', false, mbtn('← 返回待办', 'back')) +
        U.card('关联数据缺失', U.note('库内找不到记录 <b>' + e(id) + '</b>（可能来自其他标签页的删除或筛选重置后失效）。已清空当前选择，请返回列表重新选择。', true), '', '', true);
    }
    var opened = cd.opened, pid = opened.data.patientId || '';
    var out = U.head('病例质控详情', (pid || opened.id) + ' · 打开对象 ' + e(opened.id), '', false,
      mbtn('← 返回' + (ST.retTab === 'report' ? '报表' : '待办'), 'back'));
    out += U.note('同一病例的申请 / 结论 / 快照分段质控；修改结论或快照会使旧专家确认失效。');
    out += '<div class="mdtw-subhead">会诊申请（' + cd.apps.length + '）</div>';
    out += cd.apps.length
      ? cd.apps.map(function (r) { return recordSection('application', r, ST.detail && ST.detail.kind === 'application' && r.id === ST.detail.id, null); }).join('')
      : U.note('本病例暂无会诊申请记录。');
    out += '<div class="mdtw-subhead">会诊结论（' + cd.cons.length + '）</div>';
    out += cd.cons.length
      ? cd.cons.map(function (r) { return recordSection('conclusion', r, ST.detail && ST.detail.kind === 'conclusion' && r.id === ST.detail.id, cd.consistency); }).join('')
      : U.note('本病例暂无会诊结论记录。');
    var sn = cd.snapshot;
    out += U.card('患者全景数据快照' + (sn ? ' · ' + e(sn.id) : ''),
      sn ? U.note('快照 v' + sn.version + '；修改会使关联记录旧确认失效。') + dataGrid('snapshot', sn.data)
        : U.note('打开对象未关联有效快照，请导入或在补录整改资料中补齐。', true), '', '', true);
    out += U.card('操作审计', cd.audit && cd.audit.length ? auditTable(cd.audit) : U.note('本病例暂无审计记录。'), '', '', true);
    out += noticesCard({ notifications: cd.notifications });
    return out;
  }
  /* ---------- 弹窗表单 ---------- */
  function fld(key, label, val, type, options, locked) {
    var content = '', attrs = ' name="' + e(key) + '" ' + (locked ? 'readonly' : '');
    if (type === 'select' && !locked) content = '<select' + attrs + '><option value="">请选择</option>' + (options || []).map(function (o) { return '<option ' + (o === val ? 'selected' : '') + '>' + e(o) + '</option>'; }).join('') + '</select>';
    else if (type === 'textarea' || type === 'list') content = '<textarea' + attrs + ' rows="3">' + e(Array.isArray(val) ? val.join('\n') : val || '') + '</textarea>';
    else content = '<input' + attrs + ' type="' + (type === 'number' ? 'number' : 'text') + '" value="' + e(val || '') + '" ' + (type === 'datetime' ? 'placeholder="2026-11-13T16:00:00+08:00"' : '') + '>';
    return '<label class="mdtw-f' + (type === 'textarea' || type === 'list' ? ' wide' : '') + '"><span>' + e(label) + '</span>' + content + '</label>';
  }
  function openModal(title, body, submitLabel, type, rec) {
    modal = { type: type, kind: rec ? rec.kind : (ST.exportKind || 'application'), id: rec ? rec.id : '', version: rec ? rec.version : null };
    var mask = U.modal(title, '<form class="mdtw-form" id="mdtw-form" novalidate>' + body + '<div id="mdtw-form-error" class="mdtw-err" role="alert" hidden></div></form>',
      mbtn('取消', 'modal-close') + (submitLabel ? mbtn(submitLabel, 'modal-save', '', true) : ''));
    mask.classList.add('mdtw-modal');
    var box = mask.querySelector('.qc-modal'); if (box) { box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title); }
    var first = mask.querySelector('input:not([readonly]),textarea,select,button'); if (first) first.focus();
  }
  function inputs(form) { var p = {}; form.querySelectorAll('[name]').forEach(function (el) { p[el.name] = el.type === 'checkbox' ? el.checked : el.value; }); return p; }
  function snapshotFields(id, patientId) {
    var sn = W().getSnapshot(id);
    var mismatch = sn && sn.data.patientId !== patientId;
    var d = sn && !mismatch ? sn.data : {};
    return '<div class="mdtw-sub">关联快照资料</div>' + (mismatch ? '<div class="mdtw-hint">快照属于其他患者，请先更正快照ID，禁止覆盖他人资料。</div>' : '') +
      W().fields.snapshot.filter(function (f) { return f.key !== 'id' && f.key !== 'patientId'; }).map(function (f) {
        return fld('snapshot.' + f.key, f.key === 'imageLinks' ? f.label + '（每行一条）' : f.label, d[f.key], f.type, f.options, mismatch);
      }).join('');
  }
  function operationModal(type, kind, id) {
    var r = (kind && id) ? W().get(kind, id) : null;
    var q = r && r.qc;
    if (!r && ['import', 'rules', 'export'].indexOf(type) < 0) return;
    var rec = r ? { id: r.id, version: r.version, kind: kind } : null;
    if (type === 'import') {
      openModal('加载数据（MDT数据接入）',
        '<div class="mdtw-hint">接入申请、结论与快照 JSON（标准字段或中文字段名，单批 1–1000 条）；缺项加载后进入整改。HIS 对接后此入口替换为接口推送。</div>' +
        '<label class="mdtw-f wide"><span>选择JSON文件</span><input type="file" id="mdtw-file" accept=".json,application/json"></label>' +
        fld('json', '或粘贴JSON数据', '', 'textarea') +
        '<div class="mdtw-hint"><button type="button" class="btn btn-ghost btn-sm" data-qc="mdtw:template">下载字段样例</button></div>',
        '加载并自动质控', 'import', rec);
    } else if (type === 'rules') {
      var cfg = W().state().config;
      openModal('MDT质控规则 v' + cfg.version,
        fld('allowedDepartments', '授权申请科室（每行一个）', cfg.allowedDepartments, 'list') +
        fld('timeoutHours', '未完成会诊时限（1–168小时）', cfg.timeoutHours, 'number') +
        fld('rectificationDays', '默认整改期限（1–30天）', cfg.rectificationDays, 'number') +
        fld('defaultOwner', '缺失医生 / 专家时的默认责任人', cfg.defaultOwner) +
        fld('minConclusionChars', '结论 / 方案最少字数（1–200）', cfg.minConclusionChars, 'number') +
        '<div class="mdtw-hint">修改规则将重新质控全部记录，旧确认失效。</div>',
        '保存规则并重新质控', 'rules', rec);
    } else if (type === 'edit') {
      var body = '<div class="mdtw-hint">修改结论或快照会使旧专家确认失效。</div><div class="mdtw-sub">' + (kind === 'application' ? '申请资料' : '结论资料') + '</div>';
      body += W().fields[kind].map(function (f) { return fld('data.' + f.key, f.label, r.data[f.key], f.type, f.options, f.key === 'id' || (f.key === 'patientId' && !!r.data.patientId)); }).join('');
      body += '<div id="mdtw-snapshot-editor" class="wide">' + snapshotFields(r.data.snapshotId, r.data.patientId) + '</div>';
      openModal('补录整改资料 · ' + e(r.id), body, '保存补录资料', 'edit', rec);
    } else if (type === 'opinion' || type === 'assign') {
      var correction = type === 'opinion' && kind === 'conclusion' && permission('质控员');
      openModal(type === 'assign' ? '指派责任人与整改期限' : '提交质控修正意见',
        fld('note', type === 'assign' ? '指派 / 期限调整原因（必填）' : '质控意见（必填）', '', 'textarea') +
        (type === 'opinion' ? (correction
          ? '<div class="mdtw-hint">结论修正意见将自动标记需整改并通知责任专家；重新确认后才能复核。</div>'
          : '<label class="mdtw-f wide"><span style="display:flex;align-items:center;gap:6px;font-weight:400"><input type="checkbox" name="needsRectification" style="width:auto"> 标记需整改（重新开启记录）</span></label>') : '') +
        fld('owner', '责任人姓名', q ? q.owner : '') +
        fld('deadline', '整改期限（完整时间）', new Date(Date.now() + W().state().config.rectificationDays * 86400000).toISOString(), 'datetime'),
        type === 'assign' ? '保存责任指派' : '提交意见', type, rec);
    } else if (type === 'submit') {
      openModal('提交整改复核', fld('evidence', '整改说明与可核对证据（必填）', '', 'textarea'), '提交整改复核', 'submit', rec);
    } else if (type === 'confirm') {
      var c = W().consistency(r.id);
      openModal('责任专家确认当前方案',
        fld('note', '方案、指南适用性及临床合理性判断（必填）', '', 'textarea') +
        fld('consistencyNote', c && c.hasDifferences ? '跨次 / 修改版本一致性判断及差异原因（必填）' : '一致性判断（可选）', '', 'textarea') +
        '<div class="mdtw-hint">' + e(c ? c.note : '') + (c && c.differences.length ? '；共 ' + c.differences.length + ' 组差异' : '') + '。确认后仍需另一位质控复核。</div>',
        '确认当前版本方案', 'confirm', rec);
    } else if (type === 'review-pass' || type === 'review-return') {
      openModal(type === 'review-pass' ? '质控复核通过' : '质控复核退回',
        fld('note', type === 'review-pass' ? '复核通过依据（必填）' : '退回原因与整改要求（必填）', '', 'textarea') +
        (type === 'review-pass' ? '<div class="mdtw-hint">结论须已有当前版本专家确认。</div>' : ''),
        type === 'review-pass' ? '复核通过' : '退回整改', type, rec);
    } else if (type === 'export') {
      var st = W().stats(ST.exportKind === 'conclusion' ? 'conclusion' : 'application', ST.report);
      openModal('导出范围确认',
        '<div class="mdtw-hint"><b>导出内容 = 界面统计口径</b><br>' +
        '对象类型：' + (ST.exportKind === 'conclusion' ? 'MDT会诊结论' : 'MDT会诊申请') + '<br>' +
        '时间：' + e(ST.report.from || '不限') + ' ~ ' + e(ST.report.to || '不限') + '<br>' +
        '科室：' + e(ST.report.department || '全部') + '<br>' +
        '将导出 ' + st.total + ' 条明细与汇总指标（含口径说明行），不会额外包含范围外数据。</div>',
        '确认导出', 'export', rec);
    }
  }
  function displayError(msg, inForm) { var node = inForm && document.getElementById('mdtw-form-error'); if (node) { node.hidden = false; node.textContent = msg; node.scrollIntoView({ block: 'nearest' }); } else { U.toast(msg); } }
  function act(fn, message, isForm) {
    if (busy) return;
    busy = true;
    function finish(r) {
      busy = false;
      if (!r || !r.ok) {
        displayError(r && r.error || '操作未成功，请核对数据后重试。', isForm);
        if (r && (r.code === 'STORAGE_CONFLICT' || r.code === 'STORAGE_UNAVAILABLE' || r.code === 'VERSION_CONFLICT')) refresh();
        return;
      }
      if (isForm) { U.closeModal(); modal = null; }
      refresh();
      if (message) U.toast(typeof message === 'function' ? message(r) : message);
    }
    try {
      var out = fn();
      if (out && typeof out.then === 'function') out.then(finish, function (err) { busy = false; displayError('操作失败：' + (err && err.message || err), isForm); });
      else finish(out);
    } catch (err) { busy = false; displayError('操作失败：' + err.message, isForm); }
  }
  function saveModal() {
    if (!modal) return;
    var form = document.getElementById('mdtw-form'); if (!form) return;
    var m = modal, p = inputs(form), fn, message = '已保存，流程与审计已同步更新。';
    if (m.type === 'import') {
      fn = function () { return W().importBatch(p.json, who()); };
      message = function (r) { return '加载完成：新增' + r.created + '、更新' + r.updated + '、跳过' + r.skipped + '条。'; };
    } else if (m.type === 'rules') fn = function () { return W().configure(p, who()); };
    else if (m.type === 'edit') {
      var d = {}, s = {};
      Object.keys(p).forEach(function (k) { if (k.indexOf('data.') === 0) d[k.slice(5)] = p[k]; else if (k.indexOf('snapshot.') === 0) s[k.slice(9)] = p[k]; });
      s.id = d.snapshotId; s.patientId = d.patientId;
      fn = function () { return W().saveDraft(m.kind, m.id, d, s, who(), m.version); };
    }
    else if (m.type === 'opinion') fn = function () { return W().opinion(m.kind, m.id, p, who(), m.version); };
    else if (m.type === 'assign') fn = function () { return W().assign(m.kind, m.id, p, who(), m.version); };
    else if (m.type === 'submit') fn = function () { return W().submitRectification(m.kind, m.id, p, who(), m.version); };
    else if (m.type === 'confirm') fn = function () { return W().confirm(m.id, p, who(), m.version); };
    else if (m.type.indexOf('review-') === 0) fn = function () { return W().review(m.kind, m.id, { decision: m.type === 'review-pass' ? '通过' : '退回', note: p.note }, who(), m.version); };
    else if (m.type === 'export') {
      fn = function () { return W().exportReport(m.kind, ST.report, who()); };
      message = function (r) { downloadText(r.csv, r.filename); return '已按确认范围导出，内容与报表口径一致。'; };
    }
    if (fn) act(fn, message, true);
  }

  /* ---------- 事件（只认 mdtw: 前缀） ---------- */
  function onAction(a, el) {
    if (a === 'mdtw:modal-save') { saveModal(); return; }
    if (a === 'mdtw:modal-close') { U.closeModal(); modal = null; return; }
    if (a === 'mdtw:template') { downloadText(templateJson(), 'MDT_数据接入字段样例.json', 'application/json;charset=utf-8'); U.toast('字段样例已下载'); return; }
    if (a === 'mdtw:refresh') { refresh(); return; }
    if (a === 'mdtw:view') {
      ST.tab = el.getAttribute('data-view') === 'report' ? 'report' : 'todo';
      ST.detail = null; refresh(); return;
    }
    if (a === 'mdtw:back') { backFromDetail(); return; }
    var m;
    if ((m = /^mdtw:open:(application|conclusion)\|(.+)$/.exec(a))) { openDetail(m[1], m[2]); return; }
    if ((m = /^mdtw:grp:(.+):page:(\d+)$/.exec(a))) { ST.groupPages[m[1]] = +m[2]; refresh(); return; }
    if (a === 'mdtw:reset' || a === 'mdtw:clear-filters') { ST.filters = {}; ST.groupPages = {}; refresh(); return; }
    if ((m = /^mdtw:chip:(pending|overdue|rate)$/.exec(a))) {
      var chip = m[1];
      if (chip === 'pending') ST.filters = {};
      else if (chip === 'overdue') ST.filters = { onlyOverdue: true };
      else { ST.tab = 'report'; ST.detail = null; ST.report = { department: '', from: daysAgo(7), to: today() }; }
      ST.groupPages = {};
      refresh(); return;
    }
    if (a === 'mdtw:filter') {
      var f = { onlyOverdue: !!ST.filters.onlyOverdue };
      document.querySelectorAll('[data-mdtw-filter]').forEach(function (node) { f[node.getAttribute('data-mdtw-filter')] = node.value.trim(); });
      if (f.from && f.to && f.from > f.to) { U.toast('开始日期不能晚于结束日期。'); return; }
      ST.filters = f; ST.groupPages = {}; refresh(); return;
    }
    if (a === 'mdtw:report-filter') {
      var rf = { department: ST.report.department };
      document.querySelectorAll('[data-mdtw-report-filter]').forEach(function (node) { rf[node.getAttribute('data-mdtw-report-filter')] = node.value.trim(); });
      if (rf.from && rf.to && rf.from > rf.to) { U.toast('开始日期不能晚于结束日期。'); return; }
      ST.report = rf; refresh(); return;
    }
    if (a === 'mdtw:report-reset') { ST.report = { department: '', from: monthStart(), to: today() }; refresh(); return; }
    if ((m = /^mdtw:report-drill:(overdue|rectify)$/.exec(a))) {
      ST.tab = 'todo'; ST.detail = null;
      ST.filters = { department: ST.report.department, from: ST.report.from, to: ST.report.to };
      if (m[1] === 'overdue') ST.filters.onlyOverdue = true;
      ST.groupPages = {}; refresh(); return;
    }
    if ((m = /^mdtw:ack:(.+)$/.exec(a))) { var nid = m[1]; act(function () { return W().acknowledge(nid, who()); }, '待办已标记为已读。'); return; }
    if ((m = /^mdtw:consistency-export:(.+)$/.exec(a))) {
      var cid = m[1];
      act(function () { return W().exportConsistency(cid, who()); },
        function (r) { downloadText(r.csv, r.filename); return '已生成一致性报告并登记审计。'; });
      return;
    }
    if ((m = /^mdtw:(import|rules|edit|opinion|assign|submit|confirm|review-pass|review-return)$/.exec(a))) {
      var kind = el.getAttribute('data-kind') || (ST.detail && ST.detail.kind);
      var id = el.getAttribute('data-id') || (ST.detail && ST.detail.id);
      operationModal(m[1], kind, id); return;
    }
    if (a === 'mdtw:export') { ST.exportKind = el.getAttribute('data-report-kind') || 'application'; operationModal('export'); return; }
    if (a === 'mdtw:demo') {
      act(function () { return W().importBatch(W().demoBatch(), who()); },
        function (r) { return '示例数据加载：新增' + r.created + '、更新' + r.updated + '、跳过' + r.skipped + '条。'; });
      return;
    }
    if (a === 'mdtw:run-one') {
      var rKind = el.getAttribute('data-kind') || (ST.detail && ST.detail.kind), rId = el.getAttribute('data-id') || (ST.detail && ST.detail.id);
      act(function () { return W().run(rKind, [rId], who()); }, function (r) { return '已检查 ' + r.checked + ' 条记录。'; });
      return;
    }
  }
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el || el.disabled) return;
    var a = el.getAttribute('data-qc');
    if (!a || a.indexOf('mdtw:') !== 0) return;
    onAction(a, el);
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t && t.getAttribute && t.getAttribute('data-mdtw-who') !== null) {
      if (t.value) {
        ST.who = t.value;
        try { localStorage.setItem('jx.mdt.qc.who.v1', ST.who); } catch (e2) {}
        ST.detail = null; ST.groupPages = {}; refresh();
      }
      return;
    }
    if (modal && modal.type === 'edit' && t && t.name && (t.name === 'data.snapshotId' || t.name === 'data.patientId')) {
      var form = document.getElementById('mdtw-form'), area = document.getElementById('mdtw-snapshot-editor');
      if (form && area) area.innerHTML = snapshotFields(form.querySelector('[name="data.snapshotId"]').value.trim(), form.querySelector('[name="data.patientId"]').value.trim());
      return;
    }
    if (!t || t.id !== 'mdtw-file') return;
    var f = t.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { displayError('JSON文件超过5MB，请拆分后加载。', true); return; }
    var reader = new FileReader();
    reader.onload = function () { var area = document.querySelector('#mdtw-form [name="json"]'); if (area) area.value = reader.result; };
    reader.onerror = function () { displayError('文件读取失败，请重新选择。', true); };
    reader.readAsText(f, 'UTF-8');
  });
  document.addEventListener('submit', function (ev) { if (ev.target.id === 'mdtw-form') { ev.preventDefault(); saveModal(); } });
  document.addEventListener('keydown', function (ev) {
    var container = document.querySelector('.mdtw-modal .qc-modal'); if (!container || ev.key !== 'Tab') return;
    var nodes = Array.from(container.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]')).filter(function (x) { return x.getClientRects().length; });
    if (!nodes.length) return;
    if (ev.shiftKey && document.activeElement === nodes[0]) { ev.preventDefault(); nodes[nodes.length - 1].focus(); }
    else if (!ev.shiftKey && document.activeElement === nodes[nodes.length - 1]) { ev.preventDefault(); nodes[0].focus(); }
  });

  /* ---------- 本模块补充样式（只补 qc-ui 未覆盖的身份切换与弹窗表单） ---------- */
  (function injectCss() {
    if (document.getElementById('mdtwStyle')) return;
    var s = document.createElement('style');
    s.id = 'mdtwStyle';
    s.textContent = [
      '#pageContainer .mdtw-who{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#334155;background:#eef4fb;border:1px solid #c7d8ea;border-radius:14px;padding:5px 12px}',
      '#pageContainer .mdtw-who select{border:0;background:transparent;font:inherit;color:#24364b;max-width:200px;outline:none;cursor:pointer}',
      '#pageContainer .mdtw-sub-line{font-size:11.5px;color:#94a3b8;margin-top:2px;line-height:1.5}',
      '#pageContainer .mdtw-bad{color:#b42335;font-weight:600}',
      '#pageContainer .mdtw-ok{color:#15803d;font-weight:600}',
      '#pageContainer .mdtw-dim{color:#94a3b8}',
      '#pageContainer .mdtw-subhead{font-size:12.5px;font-weight:700;color:#334155;margin:14px 0 8px}',
      '#pageContainer .mdtw-acts{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;align-items:center}',
      '.qc-modal .mdtw-form{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}',
      '.qc-modal .mdtw-form .wide{grid-column:1/-1}',
      '.qc-modal .mdtw-f{display:flex;flex-direction:column;gap:5px;margin-bottom:12px;min-width:0}',
      '.qc-modal .mdtw-f>span{font-size:12px;font-weight:600;color:#475569}',
      '.qc-modal .mdtw-f input,.qc-modal .mdtw-f select,.qc-modal .mdtw-f textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #d1d8e0;border-radius:5px;font-size:13px;font-family:inherit;color:#1f2937;background:#fff}',
      '.qc-modal .mdtw-f textarea{min-height:72px;resize:vertical;line-height:1.6}',
      '.qc-modal .mdtw-sub{margin:14px 0 8px;font-size:12.5px;font-weight:700;color:#334155;grid-column:1/-1}',
      '.qc-modal .mdtw-hint{grid-column:1/-1;font-size:12px;color:#64748b;line-height:1.7;margin-bottom:10px}',
      '.qc-modal .mdtw-err{grid-column:1/-1;color:#9f263b;border:1px solid #f1cbd2;background:#fff5f6;border-radius:5px;padding:8px 10px;line-height:1.7;margin:6px 0 10px;overflow-wrap:anywhere}',
      '.qc-modal .mdtw-form [hidden]{display:none!important}'
    ].join('\n');
    document.head.appendChild(s);
  })();

  /* ---------- 启动：超时自动落账（静默）+ 跨标签页同步 ---------- */
  (function boot() {
    var x = W().checkTimeouts();
    if (x && x.then) x.then(function (r) { if (r && r.checked && document.querySelector('.mdt-qc-page')) refresh(); });
    if (window.addEventListener) window.addEventListener('storage', function (ev) { if (ev && ev.key === 'jx.mdt.workflow.v1') refresh(); });
  })();

  /* 深链冷启动修正：initApp 先按 hash 走过一遍路由，宿主的 navigateTo 通用分支在 renderPage
     之后还会用原始详情 id 调一次 updateBreadcrumb，findPath 找不到就只剩「首页」。
     这里在 DOMContentLoaded 时补正菜单高亮与面包屑（不重复渲染）。 */
  document.addEventListener('DOMContentLoaded', function () {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
    if (h.indexOf('mdt-qc-case|') !== 0 || !ST.detail) return;
    if (typeof window.setActiveMenu === 'function') window.setActiveMenu('qc-mdt');
    if (typeof window.updateBreadcrumb === 'function') {
      var cd = W().get(ST.detail.kind, ST.detail.id);
      window.updateBreadcrumb('qc-mdt', '病例质控详情 · ' + ((cd && cd.data.patientId) || ST.detail.id));
    }
  });

  window.MDTC = {
    state: ST, renderPageId: renderPageId, refresh: refresh, openDetail: openDetail, back: backFromDetail,
    /* 供「MDT指标统计」宿主页嵌入：去掉独立页头/页签，只给视图本体 */
    todoHtml: todoHtml, reportHtml: reportHtml, toolbarHtml: toolbarHtml
  };
})();
