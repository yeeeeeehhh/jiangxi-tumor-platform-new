/* ============================================================================
 * card-pathology-qc-link.js — 报告卡病理质控 · 联动层（window.CPQL）
 *
 * 把「报告卡病理质控」（pathology-qc.js / window.PQD）的质控结果回写到
 * 「报告卡管理」，用包装实现，不改任何现有文件内部代码：
 *
 *   ① 列表页 datamgmt-card：新增「病理质控」列（评分/等级/问题数徽章，点击直达质控详情）
 *   ② 报告卡详情 cardListDetail：~~新增「病理质控结果」导航项 + section~~
 *      2026-12-10 已按需求下线，详情页不再展示该导航项与区块。
 *   ③ 问题回写：把该卡待修复的质控问题写进 card.errors，
 *      经 cardListEdit → window.editCardErrors → 录入表单 errorBlock / jumpToErrorField
 *
 * 加载位置：app.html script 列表最末（所有 cardCells / cardListDetail / renderPage
 * 包装之后），保证我们的包装在最外层且不会被旧包装截断列。
 * ========================================================================== */
(function () {
  'use strict';

  function ready() { return !!(window.PQD && window.PQ && window.qcUI); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qcOf(cardId) {
    var rep = window.PQD.reportById(cardId);
    if (!rep) return null;
    var probs = window.PQD.problems().filter(function (p) { return p.reportId === cardId && p.status === '待修复'; });
    var sc = window.PQD.scoreOf(rep);
    return { rep: rep, probs: probs, sc: sc, grade: sc.total >= 90 ? 'A' : sc.total >= 80 ? 'B' : sc.total >= 70 ? 'C' : sc.total >= 60 ? 'D' : 'E' };
  }
  function tone(score) { return score >= 85 ? 'badge-success' : score >= 70 ? 'badge-warning' : 'badge-danger'; }

  /* ==================== ① 列表加列 ====================
     不用包装 window.cardCells：实测 app.html 顶层的 cardCells 函数声明并未挂到
     window（window.cardCells 为 undefined），包装不可靠。改为「渲染后 DOM 补丁」：
     表头与每一行都在 renderPage('datamgmt-card') 完成后直接插入，
     彻底避开 app.html:3525-3537 那个会删 >16 格最后一格的旧包装。 */

  /* 表头 + 每行数据：统一用渲染后 DOM 补丁 */
  var baseRenderPage = window.renderPage;
  window.renderPage = function (id) {
    var ret = baseRenderPage.apply(this, arguments);
    if (id === 'datamgmt-card' && ready()) {
      try {
        var host = document.getElementById('pageContainer');
        if (!host) return ret;
        var table = host.querySelector('table.data-table');
        if (!table) return ret;
        var head = table.querySelector('thead tr');
        if (head && !head.querySelector('th[data-cpq-th]')) {
          var th = document.createElement('th');
          th.setAttribute('data-cpq-th', '1');
          th.textContent = '病理质控';
          var last = head.querySelector('th.sticky-col');
          if (last) head.insertBefore(th, last); else head.appendChild(th);
        }
        /* 逐行插单元格：从首列链接里取报告卡编号（cardCells 首列 onclick="cardListDetail('xxx')"） */
        var rows = table.querySelectorAll('tbody tr');
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (row.querySelector('td[data-cpq-td]')) continue;
          var link = row.querySelector('td a[onclick*="cardListDetail"]');
          var m = link && /cardListDetail\('([^']+)'\)/.exec(link.getAttribute('onclick') || '');
          var cardId = m ? m[1] : (link ? link.textContent.trim() : '');
          var q = cardId ? qcOf(cardId) : null;
          var td = document.createElement('td');
          td.setAttribute('data-cpq-td', '1');
          td.innerHTML = q
            ? '<a href="javascript:void(0)" style="text-decoration:none" onclick="window.PQ.openCase(\'' + esc(cardId) + '\')" title="点击查看该报告卡的病理质控详情">' +
              '<span class="badge ' + tone(q.sc.total) + '">' + q.sc.total + '分 ' + q.grade + '级</span>' +
              (q.probs.length ? ' <span class="badge badge-danger">' + q.probs.length + ' 问题</span>' : ' <span class="badge badge-success">无问题</span>') +
              '</a>'
            : '<span class="badge badge-muted">未接收</span>';
          var opCell = row.querySelector('td.sticky-col');
          if (opCell) row.insertBefore(td, opCell); else row.appendChild(td);
        }
        /* 表格最小宽度同步放宽，避免新增列被挤 */
        if (table.style && table.style.minWidth) {
          var w = parseInt(table.style.minWidth, 10);
          if (!isNaN(w) && w < 2080) table.style.minWidth = '2080px';
        }
      } catch (e) { /* 联动失败不影响主页面 */ }
    }
    return ret;
  };

  /* ==================== ② 报告卡详情 section（已按需求下线） ====================
     2026-12-10：报告卡详情不再插入「病理质控结果」导航项与区块，
     也不包装 window.cardListDetail。保留 ① 列表列 与 ③ 问题回写（fixByProblems）。 */

  /* ==================== ③ 问题回写 → 录入表单 ==================== */
  function fixByProblems(cardId) {
    if (!ready()) { if (window.toast) window.toast('质控模块未加载', 'error'); return; }
    var res = window.PQD.syncCardErrors(cardId);
    if (window.toast) window.toast(res.msg, res.ok ? 'success' : 'error');
    if (!res.ok) return;
    /* cardListEdit 会检查 cardCanEdit：合并卡 / 已核对不可编辑。
       原型里仍允许跳到录入页查看问题清单（用 cardListAdd 的等价预填），
       这里优先走标准通道，失败则直接进录入页并带出错误清单。 */
    try {
      if (typeof cardListEdit === 'function') cardListEdit(cardId);
    } catch (e) {
      var card = (window.reportCardListData || []).find(function (c) { return c.id === cardId; });
      window.editCardId = cardId; window.editCardData = card || null;
      window.editCardErrors = (card && card.errors) || []; window.editCardSource = 'card';
      if (typeof navigateTo === 'function') navigateTo('collection-entry');
    }
  }

  /* 对外出口（调试 / 内联 onclick） */
  window.CPQL = {
    qcOf: qcOf,
    fixByProblems: fixByProblems,
    goQC: function (cardId) { if (window.PQ) window.PQ.openCase(cardId); }
  };
})();
