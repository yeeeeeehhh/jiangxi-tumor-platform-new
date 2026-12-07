/* ============================================================================
 * reg-qc-hub.js — 质控管理 ▸ 登记质控对账（合并外壳）
 *
 * 把两个原本并列的模块合成**一个入口、一条页签栏、一份权限**：
 *   registration-qc.js        提供 审核记录 / 审核效率 / 规则字典 / API
 *   multi-source-recon-log.js 提供 多源对账 / 冲突分析 / 对账字典 / API
 *
 * 外壳只做五件事，不碰任何业务渲染：
 *   1. 菜单：摘掉「多源数据对账日志」独立项，把「登记质控」改名并接管
 *   2. 页头：标题 + 权限视角（切一次，两个模块同时生效）
 *   3. 页签栏：2 个平铺页签（错卡对账 / 审核记录），分发到对应模块的 renderBody()
 *   4. 共用权限矩阵：一张 5 角色 × 5 项，写 window.__QC_PERMS__
 *   5. 路由：registration-qc / registration-qc|xxx / multi-source-recon|xxx
 *
 * 设计约束：
 *   · 两个模块的 renderPage() 仍保留（可单独跑），但外壳存在时 refresh 走外壳
 *   · 外壳不复制任何业务数据：两模块共用同一个错卡池（qc-badcard-pool.js 的 QC_POOL，
 *     报告卡列表中「警告 / 错误」的 4 张卡），对账与审核看的是同一批人
 * ========================================================================== */
(function () {
  'use strict';

  var E = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var PAGE = 'registration-qc';       /* 保留原名：深链与角色权限树不用改 */
  var OLD_PAGE = 'multi-source-recon';/* 旧入口：只做删除与重定向，不再出现在菜单 */
  var TITLE = '登记质控对账';

  /* ---------- 页签定义：一处声明，导航与装配共用 ----------
     2026-11-26 页签收窄（5→3）：业务定义 = 多元对账只放报错的卡，审核记录审这些错卡。
       · 原「审核效率」并入「审核记录」页顶部统计区（F07/F13 功能不丢，只是不再单列页签）
       · 原「冲突分析」并入「错卡对账」页顶部统计区（F07 同理）
     2026-12-02 整改工单闭环融入「错卡对账」（不设独立页签）：列表新增「整改工单」列
       （发起审核 / 状态徽标+查看），顶部为按登录账号隔离的待办区，均由 card-audit-ticket.js 提供。
     默认落在「错卡对账」：先看哪错了，再看怎么处理。 */
  var TABS = [
    { id: 'recon', label: '错卡对账', mod: 'mrl', hint: '报错卡的逐来源对账 + 整改工单：对不上就派单，处理人接单整改、复核人结单（card-audit-ticket.js）' },
    { id: 'dict', label: '字典维护', mod: 'rqc', hint: '维护处理状态 / 问题类型' },
    { id: 'api', label: 'API 对接', mod: 'rqc', hint: '对外只读查询契约 + 页面内试运行，字段与 JSON 导出一致' }
  ];
  /* 页签 → 各模块内部视图。
     2026-12-04：「审核记录」页签已下线——审核记录不再单独占入口，
     改为在错卡对账行内「审核」弹窗里按病例只读展示（card-audit-ticket.js recordsSectionHtml）。
     旧深链 registration-qc|records 一律回落到错卡对账。 */
  var RQC_SECTION = { dict: 'dict', api: 'api' };
  var MRL_VIEW = { recon: 'work' };

  var ST = { tab: 'recon', role: '系统管理员' };

  /* 权限矩阵 UI（「规则与权限」页签）已于 2026-11-27 整块下线；
     权限数据本身仍保留：页头的「权限视角」切换与 renderBody 的查看/更新判断还在用它。 */
  /* 系统既有角色（与权限矩阵同一套口径）：个人审核员只能查看，不能导出/更新/生成报告。
     角色名里的「复审员 / 初审员」已于 2026-12-02 随多级审核概念删除，
     改为按数据范围命名：省级审核员 / 市级审核员。 */
  var DEFAULT_PERMS = [
    { role: '系统管理员', view: true, export: true, update: true, resolve: true, config: true },
    { role: '省级审核员', view: true, export: true, update: true, resolve: true, config: false },
    { role: '市级审核员', view: true, export: true, update: true, resolve: false, config: false },
    { role: '医院质控员', view: true, export: false, update: false, resolve: false, config: false },
    { role: '个人审核员', view: true, export: false, update: false, resolve: false, config: false }
  ];

  function sharedPerms() {
    if (!window.__QC_PERMS__ || !window.__QC_PERMS__.length) {
      window.__QC_PERMS__ = JSON.parse(JSON.stringify(DEFAULT_PERMS));
    }
    return window.__QC_PERMS__;
  }
  function savePerms() {
    try { localStorage.setItem('qchub-perms-v1', JSON.stringify(sharedPerms())); } catch (e) {}
  }
  function loadPerms() {
    var seed = null;
    try { seed = JSON.parse(localStorage.getItem('qchub-perms-v1') || 'null'); } catch (e) {}
    window.__QC_PERMS__ = (seed && seed.length) ? seed : JSON.parse(JSON.stringify(DEFAULT_PERMS));
    return window.__QC_PERMS__;
  }
  function permOf(role) {
    var list = sharedPerms();
    for (var i = 0; i < list.length; i++) if (list[i].role === role) return list[i];
    return { role: role, view: false, export: false, update: false, resolve: false, config: false };
  }

  /* ---------- 菜单：摘掉旧入口，改写本入口 ---------- */
  function rewriteMenu() {
    if (typeof menuData === 'undefined' || !menuData) return false;
    /* 1. 递归摘掉「多源数据对账日志」——它现在是本页的一个页签，不再单独占位 */
    (function strip(list) {
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] && list[i].id === OLD_PAGE) { list.splice(i, 1); continue; }
        if (list[i] && list[i].children) strip(list[i].children);
      }
    })(menuData);
    /* 2. 本入口改名为「登记质控对账」，保持在「质控管理」之前的一级位置 */
    var found = false;
    menuData.forEach(function (m) {
      if (m && m.id === PAGE) { m.label = TITLE; found = true; }
    });
    if (!found) {
      var item = { id: PAGE, label: TITLE, icon: '●' };
      var at = -1;
      menuData.forEach(function (m, i) { if (m && m.id === 'quality-control') at = i; });
      if (at >= 0) menuData.splice(at, 0, item); else menuData.push(item);
    }
    /* 3. 角色权限树同步：删旧项、改本项名称 */
    if (typeof roleMenuTree !== 'undefined' && roleMenuTree && roleMenuTree.length) {
      roleMenuTree.forEach(function (g) {
        if (!g || !g.children) return;
        for (var i = g.children.length - 1; i >= 0; i--) {
          if (g.children[i] && g.children[i].id === OLD_PAGE) g.children.splice(i, 1);
        }
        g.children.forEach(function (c) { if (c && c.id === PAGE) c.label = TITLE; });
      });
    }
    return true;
  }
  function rebuildSidebar() {
    var box = document.getElementById('sidebarMenu');
    if (box && typeof buildMenu === 'function' && typeof menuData !== 'undefined') {
      box.innerHTML = '';
      try { buildMenu(menuData, box); } catch (e) {}
    }
  }

  /* ---------- 页头 ---------- */
  function toastOf(msg, kind) {
    if (typeof window.toast === 'function') { try { window.toast(msg, kind); return; } catch (e) {} }
    console.log('[qc-hub] ' + msg);
  }
  function renderHead() {
    var roles = sharedPerms().map(function (p) {
      return '<option' + (p.role === ST.role ? ' selected' : '') + '>' + E(p.role) + '</option>';
    }).join('');
    var tabs = TABS.map(function (t) {
      return '<button class="qch-vtab' + (ST.tab === t.id ? ' on' : '') + '" data-qch="qch:tab:' + t.id + '"' +
        ' title="' + E(t.hint) + '">' + E(t.label) + '</button>';
    }).join('');
    return '<div class="qch-head">' +
      '<div class="qch-head-top">' +
        '<div class="qch-title">' + E(TITLE) + '</div>' +
        '<div class="qch-head-acts">' +
          '<label>权限视角</label><select data-qch="qch:role">' + roles + '</select>' +
        '</div>' +
      '</div>' +
      '<div class="qch-vtabs">' + tabs + '</div>' +
    '</div>';
  }

  /* ---------- 样式 ---------- */
  var CSS = [
    '#pageContainer .qch-head{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:10px 14px 0;margin-bottom:12px}',
    '#pageContainer .qch-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding-bottom:8px}',
    '#pageContainer .qch-title{font-size:15px;font-weight:600;color:#1b2432}',
    '#pageContainer .qch-head-acts{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted)}',
    '#pageContainer .qch-head-acts select{height:30px;min-width:150px}',
    '#pageContainer .qch-vtabs{display:flex;gap:2px;flex-wrap:wrap;border-top:1px solid #eef2f7}',
    '#pageContainer .qch-vtab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:9px 14px;cursor:pointer;border-bottom:2px solid transparent}',
    '#pageContainer .qch-vtab:hover{color:var(--color-primary-800)}',
    '#pageContainer .qch-vtab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
  ].join('\n');
  function injectCss() {
    if (document.getElementById('qch-style')) return;
    var s = document.createElement('style');
    s.id = 'qch-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------- 装配 ---------- */
  function renderBody() {
    if (!permOf(ST.role).view) {
      return '<div class="rqc-empty">当前角色「' + E(ST.role) + '」没有查看权限</div>';
    }
    /* 兜底：ST.tab 若来自旧状态（records / tickets 等已下线页签），一律回落到错卡对账。 */
    normalizeTab();
    if (ST.tab === 'recon') {
      return (window.MRL && window.MRL.renderBody) ? window.MRL.renderBody('work') :
        '<div class="rqc-empty">多源对账模块未加载</div>';
    }
    /* 改派工单已并入错卡对账：行内「审核」+ 顶部待办区，由 CAT 提供 */
    return (window.RQC && window.RQC.renderBody) ? window.RQC.renderBody(RQC_SECTION[ST.tab]) :
      '<div class="rqc-empty">登记质控模块未加载</div>';
  }
  /* 页签兜底：ST.tab 若来自旧状态 / 旧深链（records、tickets 等已下线页签），
     一律回落到错卡对账。必须在 renderHead 之前调用，否则页签高亮会落空。 */
  function normalizeTab() {
    var known = false;
    TABS.forEach(function (t) { if (t.id === ST.tab) known = true; });
    if (!known) ST.tab = 'recon';
    return ST.tab;
  }
  function renderPage() {
    normalizeTab();
    return '<div class="qch-wrap">' + renderHead() + renderBody() + '</div>';
  }
  function refresh() {
    var box = document.getElementById('pageContainer');
    if (!box) return;
    var top = box.scrollTop;
    /* 重绘前先摘掉容器内的焦点：直接 innerHTML 替换「正处于事件派发中的焦点节点」时，
       Chrome 会抛 NotFoundError（关键词框防抖重绘必现），先 blur 一次即可规避。 */
    try {
      var ae = document.activeElement;
      if (ae && ae !== document.body && box.contains(ae) && ae.blur) ae.blur();
    } catch (e) {}
    box.innerHTML = renderPage();
    injectCss();
    ensureModuleCss();
    syncRoleToModules();
    if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE);
    var tabLabel = '';
    TABS.forEach(function (t) { if (t.id === ST.tab) tabLabel = t.label; });
    if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE, tabLabel);
    if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
    box.scrollTop = top;
  }
  /* 权限视角是共用状态：外壳持有一份，切完推给两个模块 */
  function syncRoleToModules() {
    try { if (window.RQC && window.RQC.setRole) window.RQC.setRole(ST.role); } catch (e) {}
    try { if (window.MRL && window.MRL.setRole) window.MRL.setRole(ST.role); } catch (e) {}
  }

  /* ---------- 路由 ---------- */
  /* 初始 hash 必须在脚本执行期（早于 DOMContentLoaded）就捕获：
     app.html 的 initApp 会先 navigateTo()，那一步可能改写 hash，
     等 DOMContentLoaded 再读就已经读不到旧深链了。 */
  var BOOT_HASH = '';
  try { BOOT_HASH = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}

  var TAB_OF_ROUTE = {
    'registration-qc': 'recon',
    'registration-qc|records': 'recon',   /* 2026-12-04 审核记录页签已下线，旧深链回落错卡对账 */
    'registration-qc|analysis': 'recon',
    'registration-qc|efficiency': 'recon',
    'registration-qc|recon': 'recon',
    'registration-qc|tickets': 'recon',   /* 2026-12-02 合并：整改工单已并入错卡对账，旧深链回落 */
    'multi-source-recon': 'recon',
    'multi-source-recon|work': 'recon',
    'multi-source-recon|analysis': 'recon',
    'multi-source-recon|config': 'recon'
  };
  function route(sid) {
    var s = String(sid || '');
    var parts = s.split('|');
    var tail = parts.length > 1 ? parts.slice(1).join('|') : '';
    var tab = TAB_OF_ROUTE[s] || null;
    /* 带参深链：registration-qc|<病例ID> / multi-source-recon|<病例ID> 都是「定位这个病例」 */
    if (!tab && tail) tab = 'recon';
    if (tab) ST.tab = tab;
    /* 视图名（work / analysis / config / records）不是病例ID，必须先剔掉，
       否则深链 multi-source-recon|work 会被当成「限定病例 work」（既有 bug，2026-11-27 修） */
    if (tail === 'work' || tail === 'analysis' || tail === 'config' || tail === 'records' || tail === 'tickets' || tail === 'recon') tail = '';
    if (tail) {
      /* 病例ID：两个模块都支持按病例限定 */
      try { if (window.RQC && window.RQC.state) { window.RQC.state.filters.caseId = tail; window.RQC.state.page = 1; } } catch (e) {}
      try { if (window.MRL && window.MRL.state) { window.MRL.state.filters.caseId = tail; window.MRL.state.page = 1; } } catch (e) {}
      if (parts[0] === OLD_PAGE) ST.tab = 'recon';
    }
    open(ST.tab, true);
  }
  function open(tab, silent) {
    if (tab) ST.tab = tab;
    var box = document.getElementById('pageContainer');
    if (box) {
      try {
        var ae = document.activeElement;
        if (ae && ae !== document.body && box.contains(ae) && ae.blur) ae.blur();
      } catch (e) {}
      box.innerHTML = renderPage(); injectCss(); ensureModuleCss();
    }
    syncRoleToModules();
    if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE);
    /* 面包屑用「首页 ▸ 登记质控对账 ▸ <页签名>」，与页签栏一致；
       直接调 updateBreadcrumb(PAGE) 只会拿到菜单里的标签，看不出当前在哪一页签。 */
    var tabLabel = '';
    TABS.forEach(function (t) { if (t.id === ST.tab) tabLabel = t.label; });
    if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE, tabLabel);
    if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
    var mc = document.getElementById('mainContent');
    if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
    if (!silent) { /* 切页签不必弹提示，靠页签高亮即可 */ }
  }
  /* 两个模块的样式由各自的 injectCss 注入（按 #pageContainer / .cd-overlay 作用域），
     外壳直接渲染它们的 body 时必须显式补一次，否则表格/徽章/开关全裸奔。 */
  function ensureModuleCss() {
    try { if (window.RQC && window.RQC.injectCss) window.RQC.injectCss(); } catch (e) {}
    try { if (window.MRL && window.MRL.injectCss) window.MRL.injectCss(); } catch (e) {}
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-qch]') : null;
    if (!el || !document.getElementById('pageContainer').contains(el)) return;
    var act = el.getAttribute('data-qch') || '';
    if (act.indexOf('qch:tab:') === 0) { open(act.slice(8)); return; }
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.getAttribute('data-qch') === 'qch:role') {
      ST.role = el.value;
      syncRoleToModules();
      refresh();
      toastOf('已切换为「' + el.value + '」，审核与对账的权限同时生效');
      return;
    }
  });

  /* ---------- 接管路由 ---------- */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    var sid = String(id);
    if (sid === PAGE || sid.indexOf(PAGE + '|') === 0) { route(sid); return; }
    if (sid === OLD_PAGE || sid.indexOf(OLD_PAGE + '|') === 0) { route(sid); return; }
    return baseRender.apply(this, arguments);
  };
  /* 旧入口已不在 menuData 里，宿主 navigateTo 走完会把面包屑清成只剩「首页」。
     在脚本执行期（早于任何 DOMContentLoaded 导航）就包住 navigateTo，
     把旧 id 翻译成合并后的入口，面包屑/菜单高亮才不会空。 */
  var baseNav = (typeof window.navigateTo === 'function') ? window.navigateTo : null;
  if (baseNav) {
    window.navigateTo = function (id) {
      var sid = String(id);
      if (sid === OLD_PAGE || sid.indexOf(OLD_PAGE + '|') === 0) {
        route(sid);
        try { history.replaceState(null, '', '#' + PAGE + (sid.indexOf('|') > 0 ? '|' + sid.split('|').slice(1).join('|') : '')); } catch (e) {}
        return;
      }
      return baseNav.apply(this, arguments);
    };
  }

  document.addEventListener('DOMContentLoaded', function () {
    loadPerms();
    rewriteMenu();
    rebuildSidebar();
    syncRoleToModules();
    injectCss();
    var h = BOOT_HASH;
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) route(h);
    else if (h === OLD_PAGE || h.indexOf(OLD_PAGE + '|') === 0) {
      /* 旧深链重定向到新页签：先按旧路由解析（保留病例定位），再把地址栏改成新 hash */
      route(h);
      var tail = h.split('|').slice(1).join('|');
      try { history.replaceState(null, '', '#' + PAGE + (tail ? '|' + tail : '')); } catch (e) {}
    }
  });
  window.addEventListener('hashchange', function () {
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) { route(h); return; }
    /* 旧深链：同文档内只改 hash 不会重载文档，必须在这里也接住并改写地址栏 */
    if (h === OLD_PAGE || h.indexOf(OLD_PAGE + '|') === 0) {
      route(h);
      var tail = h.split('|').slice(1).join('|');
      try { history.replaceState(null, '', '#' + PAGE + (tail ? '|' + tail : '')); } catch (e) {}
    }
  });

  window.QC_HUB = {
    pageId: PAGE,
    title: TITLE,
    state: ST,
    tabs: TABS,
    permOf: permOf,
    render: renderPage,
    refresh: refresh,
    open: open,
    route: route,
    /* 是否处于「外壳接管」状态：两个模块用它决定自己要不要自绘整页 */
    embedded: function () { return true; },
    /* 页签互跳（2026-12-04 收窄）：审核记录已并入错卡对账的审核弹窗，
       这里只支持切到错卡对账并限定病例——旧调用传 'records' 也回落过来，不报错。 */
    go: function (tabId, params) {
      var cid = params && params.caseId ? String(params.caseId) : '';
      tabId = tabId || 'recon';
      try {
        if (window.MRL && window.MRL.state) {
          window.MRL.state.filters.caseId = cid; window.MRL.state.page = 1; window.MRL.state.view = 'work';
        }
      } catch (e) {}
      open(tabId);
      if (cid && typeof window.toast === 'function') {
        try { window.toast('已定位病例 ' + cid); } catch (e) {}
      }
    }
  };
})();
