/* 预警检测 · 死亡监测工作台（death-monitor.js）
 *
 * 承载 React + antd + echarts 实现的「肿瘤死亡监测」模块
 * （death-monitor/ 子目录；源码 src/，产物 death-monitor/dist/index.html）。
 * 挂载于「预警检测 / 死亡监测工作台」子菜单之下（page id death-surv）。
 *
 * 与「发病监测工作台」（tumor-monitor.js）的关系：
 *   两个工程结构一一对应，只是业务口径不同（发病 ↔ 死亡），是本模块的直接对照物。
 *   两者页面 id、holder id、iframe 实例、localStorage 存储键完全独立：
 *     · page id   tumor-surv   ↔ death-surv
 *     · holder    #tsvHolder   ↔ #dsvHolder
 *     · 存储键    tumor-monitor-db-v2 ↔ death-monitor-db-v1
 *   因此两个工作台可同时打开、各自保留状态，互不覆盖数据。
 *
 * 为什么用 iframe 而不是原生重写：与发病版同因 —— 原工程是完整 React 工程
 * （echarts 图表、xlsx / jspdf / html2canvas 导出、批次级同步引擎、规则评估），
 * 原生重写等于把已验收的逻辑重抄一遍。这里只统一「外壳」。
 *
 * 契约：
 *   · 页面 id：death-surv（单页；组件内部的模块用顶部页签切换）
 *   · 包装 window.renderPage / window.navigateTo，只认本模块 id，其余原样透传
 *   · iframe 永不移动：作为 #mainContent 下与 #pageContainer 平级的常驻节点
 *     （#dsvHolder），只用 display 控制显隐。
 *     任何 appendChild 跨父节点搬动都等于「先从文档摘除、再插入」，
 *     Chromium 会销毁 browsing context 并在插入时重载 —— 3 MB 的包会重跑一遍，
 *     React 状态、当前路由、滚动位置全丢。因此一次入文档后永不移动。
 *   · 同源（http）时按内容高度自适应，滚动交给宿主 mainContent；
 *     file:// 等跨源场景退化为固定高度，iframe 内部自己滚动。
 */
(function () {
  'use strict';

  var PAGE_ID = 'death-surv';
  var SRC = 'death-monitor/dist/index.html';
  /* 宿主骨架：topbar56 + mainContent padding20*2 + breadcrumb(40+16) = 152 */
  var FALLBACK_H = 'calc(100vh - 152px)';
  var MIN_H = 560;
  var HOLDER_ID = 'dsvHolder';

  function matches(id) {
    return id === PAGE_ID;
  }

  var frame = null;
  var holderEl = null;
  var settleTimer = null;   // 切回本页后的高度稳定轮询

  /* ---------------- 常驻停靠点 ----------------
     挂在 #mainContent 里、#pageContainer 之后：pageContainer 被别人
     innerHTML 重写时碰不到它，iframe 因此始终在文档中，文档永不重建。 */
  function holder() {
    if (holderEl && holderEl.isConnected) return holderEl;

    var main = document.getElementById('mainContent');
    var h = document.getElementById(HOLDER_ID);
    if (!h) {
      h = document.createElement('div');
      h.id = HOLDER_ID;
    }
    h.style.cssText = 'display:none;height:' + FALLBACK_H + ';min-height:' + MIN_H + 'px';
    if (main && h.parentNode !== main) main.appendChild(h);
    holderEl = h;
    return h;
  }

  /* ---------------- iframe 高度自适应 ---------------- */
  function syncHeight() {
    if (!frame || !holderEl || holderEl.style.display === 'none') return;
    var doc = null;
    try { doc = frame.contentDocument; } catch (e) { doc = null; }   // 跨源抛 SecurityError
    if (!doc || !doc.documentElement) { holderEl.style.height = FALLBACK_H; return; }

    /* 只认 scrollHeight。
       #root 有 height:100%（css），它的 border-box 恒等于 iframe 当前高度，
       内容变多只会让 scrollHeight 变大 —— 所以拿 #root 或 documentElement.clientHeight
       当依据会永远测不到增长。 */
    var h = Math.max(
      doc.documentElement.scrollHeight || 0,
      doc.body ? doc.body.scrollHeight : 0
    );
    if (!h) { holderEl.style.height = FALLBACK_H; return; }
    var target = Math.max(h, MIN_H);

    /* 复检：内容比当前高度还高时，说明本次量到的是「尚未撑开」的中间态
       （离开再回来时 echarts 正在异步 resize，实测先 794 后 847）。
       隔一帧再量一次，取两次的较大值，避免停在偏小的高度上。 */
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

  function watch() {
    syncHeight();
    try {
      var win = frame.contentWindow;
      var doc = frame.contentDocument;
      if (!win || !doc) return;

      /* 触发点一：hashchange（React Router 的 HashRouter 会改 hash） */
      win.addEventListener('hashchange', function () { setTimeout(syncHeight, 60); });

      /* 触发点二：拦截 pushState / replaceState。
         HashRouter 的编程式导航（点模块页签）走 history.pushState，
         它**不触发 hashchange**，height 因此不会更新。 */
      ['pushState', 'replaceState'].forEach(function (k) {
        var orig = win.history[k];
        if (typeof orig !== 'function') return;
        win.history[k] = function () {
          var r = orig.apply(this, arguments);
          win.setTimeout(syncHeight, 60);
          return r;
        };
      });

      /* 触发点三：ResizeObserver。
         注意要观察真正随内容长大的节点（React 的 #root），
         只观察 documentElement / body 是无效的 —— 它们的盒高被 iframe 自身
         高度锁住（clientHeight 恒等于 iframe 高），内容变多只增大 scrollHeight，
         不改变被观察元素的 border-box，回调永远不触发。
         （2026-11-18 实测：接入页 → 趋势页内容 748 → 794，holder 一直停在 748。） */
      if (win.ResizeObserver) {
        var ro = new win.ResizeObserver(function () {
          win.requestAnimationFrame(syncHeight);
        });
        var targets = [doc.getElementById('root'), doc.body, doc.documentElement];
        for (var i = 0; i < targets.length; i++) {
          if (targets[i]) { try { ro.observe(targets[i]); } catch (e) {} }
        }
      }
    } catch (e) { /* 跨源：保留 CSS 兜底高度 */ }
  }

  function ensureFrame() {
    if (frame) return frame;
    var f = document.createElement('iframe');
    f.className = 'dsv-frame';
    f.title = '肿瘤死亡监测工作台';
    f.setAttribute('frameborder', '0');
    f.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#f3f6fa';
    f.addEventListener('load', watch);
    f.src = SRC;
    holder().appendChild(f);   // 仅在创建时入文档一次
    frame = f;
    return f;
  }

  /* ---------------- 离开本页：只隐藏，不搬动 ---------------- */
  function park() {
    if (holderEl && holderEl.isConnected) holderEl.style.display = 'none';
  }

  /* ---------------- 与同类工作台互斥 ----------------
     本工程与「发病监测工作台」（#tsvHolder）并列挂在同一 #mainContent 下。
     两边各自只负责显隐自己：进入本页时若不隐藏对方，两个 iframe 会同时
     display:block —— 后插入的那个排在文档流下方，用户看到的是上下两个工作台。
     这里只切 display，不动 DOM 结构（搬动 = 销毁 browsing context）。
     通用口径：mainContent 下凡是以 Holder 结尾的兄弟节点，除自己外一律隐藏。 */
  function parkSiblings() {
    var main = document.getElementById('mainContent');
    if (!main) return;
    for (var i = 0; i < main.children.length; i++) {
      var el = main.children[i];
      if (el === holderEl) continue;
      if (el.id && /Holder$/.test(el.id)) el.style.display = 'none';
    }
  }

  function go() {
    var h = holder();
    ensureFrame();
    parkSiblings();
    h.style.display = 'block';
    holderEl = h;

    /* holder 在 pageContainer 之后，清空 pageContainer 即独占整个内容区 */
    var pc = document.getElementById('pageContainer');
    if (pc) pc.innerHTML = '';

    if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE_ID);
    if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE_ID);
    syncHeight();

    /* 离开再回来时 holder 的 display 由 none 切回 block：
       iframe 内的 echarts 在 display:none 期间宽高为 0，切回后要等浏览器重新布局
       才完成 resize —— 实测内容高度在**回归后 4s 左右**才从 794 长到 847，
       比固定 500ms/1s 的补算晚得多。因此做长达 8s 的轮询，只在高度连续多次
       不变时才提前收敛（正常情况 1s 内就稳定，不会真的跑满 8s）。
       轮询只写 holder 的 style.height，不搬动 DOM。 */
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
      if (cur === lastH) {
        /* 连续 8 次（约 1.6s）不变才停：给 echarts resize 留出余量 */
        if (++stable >= 8) { clearInterval(settleTimer); settleTimer = null; }
      } else {
        stable = 0; lastH = cur;
      }
    }, 200);

    var mc = document.getElementById('mainContent');
    if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
    try { if (location.hash !== '#' + PAGE_ID) history.replaceState(null, '', '#' + PAGE_ID); } catch (e) {}
  }

  /* ---------------- 接管路由 ----------------
     接住安装时刻的 window.renderPage / navigateTo（不能用早先快照，
     否则会抹掉此前模块的整条包装链）。 */
  var baseNavigate = window.navigateTo;
  var baseRender = window.renderPage;

  window.navigateTo = function (id) {
    if (matches(id)) return go();
    park();
    return baseNavigate.apply(this, arguments);
  };

  window.renderPage = function (id) {
    if (matches(id)) return go();
    park();
    return baseRender.apply(this, arguments);
  };

  window.addEventListener('hashchange', function () {
    var id = decodeURIComponent(location.hash.slice(1));
    if (matches(id)) go();
    else park();
  });

  /* ---------------- 路由包装被绕过时的兜底 ----------------
     不能只依赖包装 window.navigateTo / renderPage：
     宿主里存在「延迟安装」的包装器（postop-followup.js 用 setTimeout(install,0/200)
     在页面加载后再包一层），它保存的 prevNav 快照早于本文件，
     调 prevNav 时就跳过了本文件的包装 —— 实测点菜单进入本页时
     go() 计数为 0，holder 虽显示出来，但高度不会被校正（图表页停在 794/847 的旧高度）。

     兜底用低成本的定点检查，而不是 MutationObserver（后者会在宿主频繁重排时
     反复触发 syncHeight，得不偿失）：
       · 路由是本页但 holder 还是 none → 说明导航被旁路，补一次 go()
       · holder 已显示 → 只需保证高度跟随；由 settleTimer 的短周期轮询承担
     每 400ms 一次，仅在页面可见时工作，开销可忽略。 */
  var guardTimer = null;
  function armGuard() {
    if (guardTimer) return;
    guardTimer = setInterval(function () {
      var h = document.getElementById(HOLDER_ID);
      if (!h) return;

      /* 判据（两条都要，缺一不可）：
         ① pageContainer 有内容 → 别的模块正在渲染，本页必须让位。
            这是宿主真实约定：大部分页面（首页/数据看板/报告卡列表）走 navigateTo
            后渲染进 pageContainer，**且不更新 location.hash**，所以 hash 不能当判据。
         ② hash 指本页 → 才允许在 holder 被隐藏时补 go()。 */
      var pc = document.getElementById('pageContainer');
      var othersRendering = !!(pc && pc.innerHTML.trim() !== '');
      if (othersRendering) {
        if (h.style.display !== 'none') h.style.display = 'none';
        return;
      }

      var routed = false;
      try { routed = decodeURIComponent(location.hash.slice(1)) === PAGE_ID; } catch (e) {}

      /* pageContainer 空且 hash 指本页：确认停在本页 */
      if (routed) {
        if (h.style.display === 'none') { go(); return; }
        syncHeight();
        return;
      }

      /* pageContainer 空但 hash 不指本页：可能刚离开（其他模块还没渲染）或本页无 hash。
         只在 holder 仍显示、且 hash 明确指向别的模块时才隐藏；hash 为空（file:// 等）
         时保持现状，避免误藏。 */
      if (h.style.display !== 'none') {
        var hid = '';
        try { hid = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
        if (hid && hid !== PAGE_ID) h.style.display = 'none';
      }
    }, 400);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armGuard);
  } else {
    armGuard();
  }
  setTimeout(armGuard, 300);

  /* 深链：直接落在 #death-surv（外部链接或刷新） */
  try {
    if (decodeURIComponent(location.hash.slice(1)) === PAGE_ID) go();
  } catch (e) {}

  window.DeathMonitor = {
    pageId: PAGE_ID,
    src: SRC,
    go: go,
    matches: matches,
    frame: function () { return frame; },
    reload: function () {
      if (!frame) return;
      try { frame.contentWindow.location.reload(); } catch (e) { frame.src = SRC; }
    }
  };
})();
