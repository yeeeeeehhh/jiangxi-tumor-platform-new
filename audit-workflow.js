/* 发病登记审核流程 —— 宿主外壳（audit-workflow.js）
 *
 * 承载 React 工程 audit-workflow/ 的 4 个页面（同一 iframe）：
 *   aw-workbench 审核工作台 / aw-trace 审核追溯台 /
 *   aw-analysis 审核效能分析 / aw-config 审核配置中心
 *
 * 为什么用 iframe：与 tumor-monitor.js / death-monitor.js / report-card-log.js 同构，
 *   宿主其余页面是原生 JS 渲染，iframe 只统一外壳，React 工程零改动。
 *
 * 契约：
 *   · 4 个页面 id 共用同一个 iframe（#awHolder）和同一份 React store —— 页面切换不重建文档，
 *     筛选、详情、统计上下文天然保留（三层整合之「操作/数据状态整合」）。
 *   · iframe 永不跨父节点搬动；只切 display，避免 Chromium 销毁 browsing context 丢状态。
 *   · 动态 hash #<pageId> 传到 iframe，iframe 内的 store 监听 hashchange 切页。
 *   · 菜单注入到「质控管理」下（幂等），宿主 app.html 末尾加一行 script 即可。
 */
(function () {
  'use strict';

  var PAGES = ['aw-workbench', 'aw-trace', 'aw-analysis', 'aw-config'];
  var SRC = 'audit-workflow/dist/index.html';
  var FALLBACK_H = 'calc(100vh - 152px)';
  var MIN_H = 620;
  var HOLDER_ID = 'awHolder';
  var GROUP_ID = 'aw-audit-group';

  function isMine(id) { return PAGES.indexOf(id) >= 0; }

  /* ---------------- 菜单注入（幂等） ----------------
     作为一级菜单注入（紧随「质控管理」之后），下面挂 4 个页面。
     原先挂在「质控管理」下形成三级菜单，默认折叠、用户找不到入口，
     故提升为一级提高可发现性（仅入口重组，不新增业务）。 */
  function injectMenu() {
    if (typeof menuData === 'undefined' || !menuData) return;
    for (var k = 0; k < menuData.length; k++) {
      if (menuData[k] && menuData[k].id === GROUP_ID) return; // 幂等
    }
    var group = {
      id: GROUP_ID, label: '发病登记审核', icon: '●', children: [
        { id: 'aw-workbench', label: '审核工作台' },
        { id: 'aw-trace', label: '审核追溯台' },
        { id: 'aw-analysis', label: '审核效能分析' },
        { id: 'aw-config', label: '审核配置中心' },
      ],
    };
    var qcIndex = -1;
    for (var i = 0; i < menuData.length; i++) {
      if (menuData[i] && menuData[i].id === 'quality-control') { qcIndex = i; break; }
    }
    if (qcIndex >= 0) menuData.splice(qcIndex + 1, 0, group);
    else menuData.push(group);
  }
  injectMenu();

  var frame = null;
  var holderEl = null;
  var settleTimer = null;
  var currentPage = 'aw-workbench';

  function holder() {
    if (holderEl && holderEl.isConnected) return holderEl;
    var main = document.getElementById('mainContent');
    var h = document.getElementById(HOLDER_ID);
    if (!h) { h = document.createElement('div'); h.id = HOLDER_ID; }
    h.style.cssText = 'display:none;height:' + FALLBACK_H + ';min-height:' + MIN_H + 'px';
    if (main && h.parentNode !== main) main.appendChild(h);
    holderEl = h;
    return h;
  }

  function syncHeight() {
    if (!frame || !holderEl || holderEl.style.display === 'none') return;
    var doc = null;
    try { doc = frame.contentDocument; } catch (e) { doc = null; }
    if (!doc || !doc.documentElement) { holderEl.style.height = FALLBACK_H; return; }
    var h = Math.max(doc.documentElement.scrollHeight || 0, doc.body ? doc.body.scrollHeight : 0);
    if (!h) { holderEl.style.height = FALLBACK_H; return; }
    var target = Math.max(h, MIN_H);
    if (target > (parseFloat(holderEl.style.height) || 0)) {
      holderEl.style.height = target + 'px';
      var win = null;
      try { win = frame.contentWindow; } catch (e) { win = null; }
      var recheck = function () {
        if (!frame || !holderEl) return;
        var d2 = null;
        try { d2 = frame.contentDocument; } catch (e) { return; }
        if (!d2 || !d2.documentElement) return;
        var h2 = Math.max(d2.documentElement.scrollHeight || 0, d2.body ? d2.body.scrollHeight : 0);
        if (h2 > target) holderEl.style.height = Math.max(h2, MIN_H) + 'px';
      };
      if (win && win.requestAnimationFrame) {
        win.requestAnimationFrame(recheck);
        win.setTimeout(recheck, 200);
        win.setTimeout(recheck, 600);
      }
    } else {
      holderEl.style.height = target + 'px';
    }
  }

  /** 把页面 id 传到 iframe：改 iframe 自己的 hash，iframe 内 store 监听后切页。 */
  function pushPageToFrame(page) {
    if (!frame) return;
    try {
      var fw = frame.contentWindow;
      var fdoc = frame.contentDocument;
      if (fw && fdoc && fw.location.hash !== '#' + page) {
        fw.history.replaceState(null, '', '#' + page);
        // replaceState 不触发 hashchange，手动派发让 store 同步
        try { fw.dispatchEvent(new fw.Event('hashchange')); } catch (e) { /* noop */ }
      }
    } catch (e) { /* 跨源忽略 */ }
  }

  function watch() {
    syncHeight();
    try {
      var win = frame.contentWindow;
      var doc = frame.contentDocument;
      if (!win || !doc) return;
      win.addEventListener('hashchange', function () { setTimeout(syncHeight, 60); });
      ['pushState', 'replaceState'].forEach(function (k) {
        var orig = win.history[k];
        if (typeof orig !== 'function') return;
        win.history[k] = function () {
          var r = orig.apply(this, arguments);
          win.setTimeout(syncHeight, 60);
          return r;
        };
      });
      if (win.ResizeObserver) {
        var ro = new win.ResizeObserver(function () { win.requestAnimationFrame(syncHeight); });
        [doc.getElementById('root'), doc.body, doc.documentElement].forEach(function (t) {
          if (t) { try { ro.observe(t); } catch (e) {} }
        });
      }
      // iframe 首次加载完，把当前页面 id 推给它
      pushPageToFrame(currentPage);
    } catch (e) { /* 跨源：保留 CSS 兜底 */ }
  }

  function ensureFrame() {
    if (frame) return frame;
    var f = document.createElement('iframe');
    f.className = 'aw-frame';
    f.title = '发病登记审核流程';
    f.setAttribute('frameborder', '0');
    f.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#f3f6fa';
    f.addEventListener('load', watch);
    f.src = SRC;
    holder().appendChild(f);
    frame = f;
    return f;
  }

  function park() {
    if (holderEl && holderEl.isConnected) holderEl.style.display = 'none';
  }
  function parkSiblings() {
    var main = document.getElementById('mainContent');
    if (!main) return;
    for (var i = 0; i < main.children.length; i++) {
      var el = main.children[i];
      if (el === holderEl) continue;
      if (el.id && /Holder$/.test(el.id)) el.style.display = 'none';
    }
  }

  function go(page) {
    currentPage = isMine(page) ? page : 'aw-workbench';
    var h = holder();
    ensureFrame();
    parkSiblings();
    h.style.display = 'block';
    holderEl = h;

    var pc = document.getElementById('pageContainer');
    if (pc) pc.innerHTML = '';

    pushPageToFrame(currentPage);
    if (typeof window.setActiveMenu === 'function') window.setActiveMenu(currentPage);
    if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(currentPage);
    syncHeight();

    if (settleTimer) clearInterval(settleTimer);
    var settleUntil = Date.now() + 8000;
    var lastH = parseFloat(h.style.height) || 0;
    var stable = 0;
    settleTimer = setInterval(function () {
      if (!holderEl || holderEl.style.display === 'none' || Date.now() > settleUntil) {
        clearInterval(settleTimer); settleTimer = null; return;
      }
      syncHeight();
      var cur = parseFloat(holderEl.style.height) || 0;
      if (cur === lastH) { if (++stable >= 8) { clearInterval(settleTimer); settleTimer = null; } }
      else { stable = 0; lastH = cur; }
    }, 200);

    var mc = document.getElementById('mainContent');
    if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
    try { if (location.hash !== '#' + currentPage) history.replaceState(null, '', '#' + currentPage); } catch (e) {}
  }

  /* ---------------- 接管路由 ---------------- */
  var baseNavigate = window.navigateTo;
  var baseRender = window.renderPage;
  window.navigateTo = function (id) { if (isMine(id)) return go(id); park(); return baseNavigate.apply(this, arguments); };
  window.renderPage = function (id) { if (isMine(id)) return go(id); park(); return baseRender.apply(this, arguments); };
  window.addEventListener('hashchange', function () {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    if (isMine(id)) go(id); else park();
  });

  /* ---------------- 兜底守卫（防延迟包装器绕过） ---------------- */
  var guardTimer = null;
  function armGuard() {
    if (guardTimer) return;
    guardTimer = setInterval(function () {
      var h = document.getElementById(HOLDER_ID);
      if (!h) return;
      var pc = document.getElementById('pageContainer');
      var othersRendering = !!(pc && pc.innerHTML.trim() !== '');
      if (othersRendering) { if (h.style.display !== 'none') h.style.display = 'none'; return; }
      var routed = '';
      try { routed = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
      if (isMine(routed)) {
        if (h.style.display === 'none') { go(routed); return; }
        syncHeight();
        return;
      }
      if (h.style.display !== 'none' && routed) h.style.display = 'none';
    }, 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armGuard);
  else armGuard();
  setTimeout(armGuard, 300);

  try { var deep = decodeURIComponent(location.hash.slice(1)); if (isMine(deep)) go(deep); } catch (e) {}

  window.AuditWorkflow = {
    pages: PAGES,
    src: SRC,
    go: go,
    matches: isMine,
    frame: function () { return frame; },
    reload: function () {
      if (!frame) return;
      try { frame.contentWindow.location.reload(); } catch (e) { frame.src = SRC; }
    },
  };
})();
