/* ============================================================================
 * card-pathology-qc-link.js — 报告卡病理质控 · 联动层（window.CPQL）
 *
 * 把「报告卡病理质控」（pathology-qc.js / window.PQD）的质控结果回写到
 * 「报告卡管理」三处，全部用包装实现，不改任何现有文件内部代码：
 *
 *   ① 列表页 datamgmt-card：新增「病理质控」列（评分/等级/问题数徽章，点击直达质控详情）
 *   ② 报告卡详情 cardListDetail：新增「病理质控结果」导航项 + section
 *      （评分、问题清单、附件、版本历史、进入质控台、按问题修正报告卡）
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

  /* ==================== ② 报告卡详情加 section ==================== */
  var baseCardListDetail = window.cardListDetail;
  if (typeof baseCardListDetail === 'function') {
    window.cardListDetail = function (id) {
      var ret = baseCardListDetail.apply(this, arguments);
      if (!ready()) return ret;
      var q = qcOf(id);
      /* 合并卡会重定向到 group.final，取实际展示的卡 */
      if (!q) {
        try {
          var cards = window.reportCardListData || [];
          var cur = cards.find(function (c) { return c.id === id; });
          if (cur && typeof getMergeGroup === 'function') {
            var g = getMergeGroup(cur);
            if (g && g.final) q = qcOf(g.final.id);
          }
        } catch (e) {}
      }
      var targetId = id;
      try {
        var card = (window.reportCardListData || []).find(function (c) { return c.id === id; });
        if (card && typeof getMergeGroup === 'function') {
          var grp = getMergeGroup(card);
          if (grp && grp.final) targetId = grp.final.id;
        }
      } catch (e) {}

      var nav = document.querySelector('.card-detail-nav');
      var main = document.getElementById('card-detail-main');
      if (!nav || !main) return ret;

      /* 导航项（用 report-data-management.js 的全局 helper，缺失时手写同款） */
      if (!nav.querySelector('[data-section="report-card-pathology-qc"]')) {
        var count = q ? q.probs.length : 0;
        var navHtml = typeof cardDetailNavItem === 'function'
          ? cardDetailNavItem('report-card-pathology-qc', '病理质控结果', count)
          : '<button type="button" data-section="report-card-pathology-qc" onclick="scrollCardDetailSection(\'report-card-pathology-qc\')"><span>病理质控结果</span>' + (count ? '<span class="nav-count">' + count + '</span>' : '') + '</button>';
        nav.insertAdjacentHTML('beforeend', navHtml);
      }

      /* section 内容 */
      var sec = document.getElementById('report-card-pathology-qc');
      if (sec) sec.remove();
      var html = q ? buildSection(q, targetId) : buildEmptySection(targetId);
      var tumor = document.getElementById('report-card-tumor');
      if (tumor) tumor.insertAdjacentHTML('afterend', html);
      else main.insertAdjacentHTML('beforeend', html);
      return ret;
    };
  }

  function buildEmptySection(cardId) {
    return '<section class="card-detail-section" id="report-card-pathology-qc"><div class="card-detail-section-title">病理质控结果</div>' +
      '<div class="card-detail-empty">该报告卡尚未接收病理质控。</div>' +
      '<div style="margin-top:10px"><button class="btn btn-primary btn-sm" onclick="window.PQD.receiveBatch(\'报告卡列表\',1);window.PQ.openCase(\'' + esc(cardId) + '\')">接收并开始质控</button></div></section>';
  }

  function buildSection(q, cardId) {
    var r = q.rep, sc = q.sc, probs = q.probs;
    var U = window.qcUI;
    var fields = typeof cardDetailField === 'function' ? cardDetailField : function (k, v) {
      return '<div style="background:#f8fafc;border:1px solid #eef2f7;border-radius:8px;padding:10px 12px"><div style="font-size:12px;color:#64748b">' + esc(k) + '</div><div style="font-weight:600;font-size:13px;color:#1f2937">' + (v == null ? '-' : esc(v)) + '</div></div>';
    };
    var grid = '<div class="tumor-form-grid">' +
      fields('质量评分', sc.total + ' 分 / ' + q.grade + ' 级') +
      fields('字段填写率', sc.completeness.pct + '%（阈值 ' + window.PQD.stats().threshold + '%）') +
      fields('待修复问题', probs.length + ' 条') +
      fields('质控状态', r.qcState) +
      fields('数据版本', 'v' + r.ver) +
      fields('病理报告号', r.reportNo || '—') +
      fields('组织学类型(WHO)', r.histo || '—') +
      fields('分子标志物', r.markers.length ? r.markers.join('、') : '缺失') +
      '</div>';

    /* 问题清单 */
    var probHtml = probs.length
      ? '<div class="table-wrap" style="margin-top:12px"><table class="data-table" style="min-width:640px"><thead><tr><th>异常ID</th><th>字段</th><th>异常详情</th><th>建议值</th><th>操作</th></tr></thead><tbody>' +
        probs.map(function (p) {
          return '<tr><td class="code">' + esc(p.id) + '</td><td class="txt">' + esc(p.field) + '</td><td class="txt">' + esc(p.detail) + '</td><td class="code">' + esc(p.suggest || '—') + '</td>' +
            '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="window.PQ.openCase(\'' + esc(cardId) + '\')">去修复</button></td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div style="margin-top:10px;color:#2e7d32;font-size:13px">✓ 该报告卡无待修复的病理质控问题</div>';

    /* 附件摘要 */
    var atts = window.PQD.attachments(cardId);
    var attHtml = atts.length
      ? '<div style="margin-top:12px;font-size:12.5px;color:#475569;line-height:1.9"><b>关联附件（' + atts.length + '）</b><br>' +
        atts.slice(0, 6).map(function (a) {
          var t = window.PQD.ATT_TYPES.filter(function (x) { return x.id === a.type; })[0];
          return (t ? t.icon + ' ' + t.name : a.type) + '：' +
            '<a href="' + esc(a.url) + '" target="_blank" rel="noopener" style="color:#244765">' + esc(a.url) + '</a> ' +
            (a.status === '有效' ? '<span class="badge badge-success">有效</span>' : '<span class="badge badge-danger">失效</span>');
        }).join('<br>') + (atts.length > 6 ? '<br>… 其余 ' + (atts.length - 6) + ' 条见质控台' : '') + '</div>'
      : '<div style="margin-top:10px;color:#94a3b8;font-size:12.5px">暂无关联附件，需补充病理报告原文 / 显微图像 / 染色图谱</div>';

    /* 版本历史 */
    var verHtml = (r.verLog || []).length
      ? '<div style="margin-top:12px;font-size:12px;color:#475569;line-height:1.9"><b>版本历史</b><br>' +
        r.verLog.slice(0, 5).map(function (v) { return esc(v.at) + ' · ' + esc(v.who) + '：' + esc(v.what); }).join('<br>') + '</div>'
      : '';

    var acts = '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-primary btn-sm" onclick="window.PQ.openCase(\'' + esc(cardId) + '\')">进入报告卡病理质控</button>' +
      (probs.length ? '<button class="btn btn-outline btn-sm" onclick="window.CPQL.fixByProblems(\'' + esc(cardId) + '\')">按问题修正报告卡</button>' : '') +
      '<button class="btn btn-ghost btn-sm" onclick="window.PQD.exportJson(\'病理质控结果_' + esc(cardId) + '\',{cardId:\'' + esc(cardId) + '\',score:' + sc.total + ',problems:' + probs.length + ',version:' + r.ver + '})">导出质控结果</button>' +
      '</div>';

    return '<section class="card-detail-section" id="report-card-pathology-qc"><div class="card-detail-section-title">病理质控结果' +
      (probs.length ? '<span style="font-weight:400;font-size:12px;color:#b42335;margin-left:8px">' + probs.length + ' 条待修复</span>' : '') + '</div>' +
      grid + probHtml + attHtml + verHtml + acts + '</section>';
  }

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
