/* 肿瘤专科综合评估管理：单页报告台账，复用 CAWData 的评分、快照和审核。 */
(function () {
  'use strict';
  if (window.CapAssessment) return;
  var ROUTE = 'cap-assessment';
  var state = { filters: { orgCode: '', period: '' }, archiveOpen: false, modal: null, resumeId: '', notice: null };
  var SCOPE_KEY = 'jx.cap.assessment.scope.v1';
  function loadScope() {
    try {
      var s = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SCOPE_KEY);
      if (!s) return;
      var o = JSON.parse(s);
      if (o && o.orgCode && o.period) state.filters = { orgCode: o.orgCode, period: o.period };
    } catch (e) {}
  }
  function saveScope() {
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SCOPE_KEY, JSON.stringify(state.filters)); } catch (e) {}
  }
  loadScope();
  var lastTrigger = null;

  function data() {
    var d = window.CAWData;
    if (!d || !d.A4 || !d.A5) throw new Error('评估数据未加载，请刷新页面。');
    return d;
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function text(v) {
    if (v === undefined || v === null || v === '') return '—';
    if (Array.isArray(v)) return v.join('、');
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  function time(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (!isFinite(d.getTime())) return text(v);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function number(v) { return v == null || v === '' || !isFinite(Number(v)) ? '—' : Number(v).toFixed(1); }
  function pct(v) { return v == null || v === '' || !isFinite(Number(v)) ? '—' : Math.round(Number(v) * 1000) / 10 + '%'; }
  function passBadge(v) { return '<span class="badge ' + (v ? 'badge-success' : 'badge-danger') + '">' + (v ? '达标' : '未达标') + '</span>'; }
  function button(action, label, style, id, extra) {
    return '<button type="button" class="btn ' + (style || 'btn-ghost') + '" data-cpa="' + action + '"' +
      (id ? ' data-report="' + esc(id) + '"' : '') + (extra || '') + '>' + esc(label) + '</button>';
  }
  function status(v) {
    var cls = v === '已归档' ? 'badge-success' : v === '已驳回' ? 'badge-danger' : 'badge-warning';
    return '<span class="badge ' + cls + '">' + esc(v) + '</span>';
  }
  function listReports(q) {
    q = q || {};
    return data().A4.listReports({}).filter(function (r) {
      return (!q.orgCode || r.orgCode === q.orgCode) && (!q.period || r.period === q.period) &&
        (!q.auditStatus || r.auditStatus === q.auditStatus);
    });
  }
  function options() {
    var d = data(), orgs = d.orgKeys().slice(), periods = d.periodKeys().slice(), known = {};
    orgs.forEach(function (o) { known[o.orgCode] = true; });
    listReports().forEach(function (r) {
      if (!known[r.orgCode]) { orgs.push({ orgCode: r.orgCode, name: r.orgName || r.orgCode }); known[r.orgCode] = true; }
      if (periods.indexOf(r.period) < 0) periods.push(r.period);
    });
    ['tech', 'quality', 'complex'].forEach(function (kind) {
      d.A3.list(kind, {}).forEach(function (r) {
        if (!known[r.orgCode]) { orgs.push({ orgCode: r.orgCode, name: d.orgName(r.orgCode) }); known[r.orgCode] = true; }
      });
    });
    return { orgs: orgs, periods: periods.sort().reverse() };
  }
  function select(items, selected, all) {
    var html = all ? '<option value="">' + esc(all) + '</option>' : '';
    return html + items.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(selected) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');
  }
  function orgItems(o) { return o.orgs.map(function (r) { return { value: r.orgCode, label: r.name || r.orgCode }; }); }
  function periodItems(o) { return o.periods.map(function (p) { return { value: p, label: p }; }); }
  function toast(message, error) { if (typeof window.toast === 'function') window.toast(message, error ? 'error' : 'success'); }
  function fail(e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
  function generateReport(orgCode, period, basedOn) {
    try {
      var d = data();
      if (!basedOn) return d.A4.generateProfile(orgCode, period);
      var old = d.A4.getReport(basedOn);
      if (!old) return { ok: false, error: '报告不存在。' };
      if (old.auditStatus !== '已驳回') return { ok: false, error: '仅已驳回报告可重新生成。' };
      if (old.scheme !== 'profile') return { ok: false, error: '该报告为旧评分口径，请在原评估工作台处理。' };
      return d.A5.regenerate(basedOn, old.orgCode, old.period);
    } catch (e) { return fail(e); }
  }
  function reviewReport(id, payload) {
    try { return data().A5.review(id, payload); } catch (e) { return fail(e); }
  }

  function injectStyle() {
    if (document.getElementById('cpa-style')) return;
    var s = document.createElement('style'); s.id = 'cpa-style';
    s.textContent = `
#pageContainer .cpa-page{font-size:var(--fs-sm);color:var(--color-text-body)}
#pageContainer .cpa-page .panel{box-shadow:none}
#pageContainer .cpa-filters{display:flex;align-items:flex-end;flex-wrap:wrap;gap:var(--space-3);padding:var(--space-4);border-bottom:1px solid var(--border)}
#pageContainer .cpa-filters .form-group{flex:0 1 210px;min-width:130px}
#pageContainer .cpa-query-actions{display:flex;gap:var(--space-2);align-items:center}
#pageContainer .cpa-generate{margin-left:auto}
#pageContainer .cpa-table{min-width:780px;font-size:var(--fs-sm)}
#pageContainer .cpa-table th,#pageContainer .cpa-table td{height:48px;padding:8px 16px}
#pageContainer .cpa-table .num{text-align:right;font-variant-numeric:tabular-nums}
#pageContainer .cpa-table .center{text-align:center}
#pageContainer .cpa-table .cpa-org{white-space:normal;min-width:160px;max-width:300px;overflow-wrap:anywhere}
#pageContainer .cpa-total{font-weight:var(--fw-semibold);color:var(--primary-strong)}
#pageContainer .cpa-old{font-weight:var(--fw-regular);color:var(--muted);font-size:var(--fs-2xs);margin-left:4px}
#pageContainer .cpa-ready{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:var(--fs-xs);color:var(--muted);padding:0 var(--space-4) var(--space-3)}
#pageContainer .cpa-ready .ok{color:var(--color-success-fg);font-weight:var(--fw-semibold)}
#pageContainer .cpa-ready .warn{color:var(--color-warning-fg);font-weight:var(--fw-semibold)}
#pageContainer .cpa-gaps{padding:0 var(--space-4) var(--space-4)}
#pageContainer .cpa-gaps summary{cursor:pointer;font-size:var(--fs-xs);color:var(--primary)}
#pageContainer .cpa-gaps .cpa-note{margin-top:var(--space-2)}
#pageContainer .cpa-card-head{display:flex;align-items:center;justify-content:space-between;gap:var(--space-3);flex-wrap:wrap;margin-bottom:var(--space-3)}
#pageContainer .cpa-card-head h3{font-size:var(--fs-body);font-weight:var(--fw-semibold);color:var(--color-text-title);margin:0}
#pageContainer .cpa-archive-toggle{border:0;background:transparent;padding:6px 0;font-size:var(--fs-sm);font-weight:var(--fw-semibold);color:var(--color-text-title);cursor:pointer}
#pageContainer .cpa-archive-toggle .cpa-caret{margin-left:6px;color:var(--muted)}
#pageContainer .cpa-note{background:var(--color-warning-bg);border:1px solid var(--color-warning-border);color:var(--color-warning-fg);border-radius:var(--radius-xs);padding:10px 12px;font-size:var(--fs-xs);margin:var(--space-4) 0 0;line-height:1.8}
#pageContainer .cpa-ok{background:var(--color-success-bg);border:1px solid var(--color-success-border);color:var(--color-success-fg);border-radius:var(--radius-xs);padding:10px 12px;font-size:var(--fs-xs);margin:var(--space-4) 0 0;line-height:1.8}
#pageContainer .cpa-bar{height:8px;border-radius:var(--radius-pill);background:var(--color-gray-100);overflow:hidden;min-width:120px}
#pageContainer .cpa-bar>i{display:block;height:100%;background:var(--primary)}
#pageContainer .cpa-mask .cpa-bar{margin-top:var(--space-2)}
#pageContainer .cpa-ops{display:flex;justify-content:center;gap:var(--space-2);white-space:nowrap}
#pageContainer .cpa-ops .btn{border:0;background:transparent;color:var(--primary);padding:0 4px;font-size:var(--fs-sm)}
#pageContainer .cpa-ops .btn:hover{background:var(--primary-soft)}
#pageContainer .cpa-count{padding:var(--space-3) var(--space-4);color:var(--muted);font-size:var(--fs-xs)}
#pageContainer .cpa-empty{text-align:center;padding:36px 16px!important;color:var(--muted)}
#pageContainer .cpa-mask{padding:20px;z-index:1300}
#pageContainer .cpa-dialog{width:min(1040px,100%)}
#pageContainer .cpa-dialog.narrow{width:min(640px,100%)}
#pageContainer .cpa-dialog .cp-modal-body{padding:var(--space-5);color:var(--color-text-body);font-size:var(--fs-sm)}
#pageContainer .cpa-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-4)}
#pageContainer .cpa-form-grid .full{grid-column:1/-1}
#pageContainer .cpa-mask [hidden]{display:none!important}
#pageContainer .cpa-error{padding:10px 12px;color:var(--color-danger-fg);background:var(--color-danger-bg);border:1px solid var(--color-danger-border);border-radius:var(--radius-xs);line-height:1.8;overflow-wrap:anywhere}
#pageContainer .cpa-error ul,#pageContainer .cpa-fix-list{padding-left:20px}
#pageContainer .cpa-form-error{margin-top:var(--space-4)}
#pageContainer .cpa-source-links{display:flex;flex-wrap:wrap;gap:var(--space-2);margin-top:var(--space-3)}
#pageContainer .cpa-meta{display:grid;grid-template-columns:100px minmax(0,1fr) 100px minmax(0,1fr);gap:10px 12px;line-height:1.7;margin-bottom:var(--space-5)}
#pageContainer .cpa-meta dt{color:var(--muted)}
#pageContainer .cpa-meta dd{margin:0;min-width:0;overflow-wrap:anywhere}
#pageContainer .cpa-meta.single{grid-template-columns:100px minmax(0,1fr)}
#pageContainer .cpa-section{margin-top:var(--space-5)}
#pageContainer .cpa-section h3,#pageContainer .cpa-section summary{font-size:var(--fs-body);font-weight:var(--fw-semibold);color:var(--color-text-title);margin-bottom:var(--space-3)}
#pageContainer .cpa-section summary{cursor:pointer;padding:8px 0;border-bottom:1px solid var(--border)}
#pageContainer .cpa-detail-table{min-width:680px}
#pageContainer .cpa-detail-table td{white-space:normal;overflow-wrap:anywhere;line-height:1.7}
#pageContainer .cpa-evidence{min-width:1200px}
#pageContainer .cpa-evidence td{white-space:normal;min-width:95px;overflow-wrap:anywhere}
#pageContainer .cpa-snapshot-group{margin:var(--space-4) 0}
#pageContainer .cpa-snapshot-group h4{font-size:var(--fs-sm);font-weight:var(--fw-semibold);margin-bottom:var(--space-2)}
#pageContainer .cpa-page button:focus-visible,#pageContainer .cpa-page select:focus-visible,#pageContainer .cpa-mask button:focus-visible,#pageContainer .cpa-mask select:focus-visible,#pageContainer .cpa-mask textarea:focus-visible,#pageContainer .cpa-mask summary:focus-visible,#pageContainer .cpa-mask .table-wrap:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
#pageContainer .cpa-page .btn:disabled,#pageContainer .cpa-mask .btn:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:780px){#pageContainer .cpa-filters .form-group{flex:1 1 160px}#pageContainer .cpa-generate{margin-left:0}#pageContainer .cpa-mask{padding:12px}#pageContainer .cpa-form-grid{grid-template-columns:minmax(0,1fr)}#pageContainer .cpa-meta{grid-template-columns:84px minmax(0,1fr)}#pageContainer .cpa-mask .cp-modal-body{padding:16px}}
@media(max-width:520px){#pageContainer .cpa-filters .btn,#pageContainer .cpa-mask .cp-modal-foot .btn{min-height:40px}#pageContainer .cpa-dialog .form-group label,#pageContainer .cpa-dialog .form-group select,#pageContainer .cpa-dialog .form-group textarea{font-size:14px}}
`;
    document.head.appendChild(s);
  }
  function setNotice(text, error) { state.notice = text ? { text: text, error: !!error } : null; }
  function ensureSelection(o) {
    if (!state.filters.orgCode) state.filters.orgCode = (o.orgs[0] && o.orgs[0].orgCode) || '';
    if (!state.filters.period) state.filters.period = o.periods[0] || '';
  }
  function readiness(d, orgCode, period) {
    var techRows = exactEvidence('tech', orgCode, period);
    var cases = techRows.reduce(function (n, r) { return n + (Number(r.caseCount) || 0); }, 0);
    var quality = exactEvidence('quality', orgCode, period).length;
    var complex = exactEvidence('complex', orgCode, period).length;
    var check = d.A4.validate(orgCode, period);
    var insufficient = cases < 20 || complex < 5;
    var html = '<div class="cpa-ready"><span class="' + (check.missing.length ? 'warn' : 'ok') + '">' + (check.missing.length ? '缺 ' + check.missing.length + ' 项' : '数据齐备') + '</span>' +
      '<span>技术开展 ' + techRows.length + ' 条（' + cases + ' 例）</span><span>质量指标 ' + quality + ' 条</span><span>疑难病例 ' + complex + ' 例</span>' +
      (insufficient ? '<span class="warn">样本量不足，结果供参考</span>' : '') + '</div>';
    if (check.missing.length) {
      html += '<details class="cpa-gaps"><summary>查看缺项与维护入口</summary><div class="cpa-note"><ul class="cpa-fix-list">' +
        check.missing.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' + evidenceLinks(true) + '</details>';
    }
    return html;
  }
  function reportCard(orgCode, period) {
    var list = listReports({ orgCode: orgCode, period: period });
    var latest = list[0];
    var actions;
    if (latest) {
      actions = button('generate', '生成新版本', 'btn-ghost') + button('export', '导出Word', 'btn-ghost', latest.reportId);
      if (latest.auditStatus === '待审核') actions += button('audit', '审核', 'btn-primary', latest.reportId);
      if (latest.auditStatus === '已驳回' && latest.scheme === 'profile') actions += button('regenerate', '重新生成', 'btn-primary', latest.reportId);
    } else {
      actions = button('generate', '生成评估报告', 'btn-primary');
    }
    var body = latest ? reportBody(latest) : '<div class="cpa-empty">该机构与周期暂无评估报告</div>';
    var marker = latest && latest.scheme !== 'profile' ? '<span class="cpa-old">旧评分口径</span>' : '';
    return '<section class="cpa-card"><div class="cpa-card-head"><h3>当前评估' + marker + '</h3><div class="cpa-ops">' + actions + '</div></div>' + body + '</section>';
  }
  function historyPanel(orgCode, period) {
    var list = listReports({ orgCode: orgCode, period: period });
    var rest = list.slice(list.length ? 1 : 0);
    var active = rest.filter(function (r) { return r.scheme === 'profile'; });
    var legacy = rest.filter(function (r) { return r.scheme !== 'profile'; });
    var resultCell = function (r) {
      var pr = (r.snapshot && r.snapshot.profile) || {}, qc = pr.quality || {}, items = qc.items || [];
      var passed = items.filter(function (x) { return x.pass; }).length;
      return r.scheme === 'profile' ? (items.length ? passed + ' / ' + items.length + '（' + pct(qc.complianceRate) + '）' : '—')
        : (r.totalScore != null ? number(r.totalScore) + '<span class="cpa-old">旧口径</span>' : '—');
    };
    var rowHtml = function (r) {
      var ops = button('detail', '详情', 'btn-xs', r.reportId) + button('export', '导出Word', 'btn-xs', r.reportId);
      return '<tr data-cpa-report="' + esc(r.reportId) + '"><td class="center">' + esc(r.version) + '</td><td class="num cpa-total">' + resultCell(r) + '</td>' +
        '<td class="center">' + status(r.auditStatus) + '</td><td>' + esc(time(r.generatedAt)) + '</td><td><div class="cpa-ops">' + ops + '</div></td></tr>';
    };
    var head = '<thead><tr><th class="center">版本</th><th class="num">结果</th><th class="center">审核状态</th><th>生成时间</th><th class="center">操作</th></tr></thead>';
    var html = '<section class="cpa-section"><h3>报告历史</h3><div class="table-wrap"><table class="data-table cpa-table cpa-detail-table" aria-label="报告历史">' + head +
      '<tbody>' + (active.length ? active.map(rowHtml).join('') : '<tr><td colspan="5" class="cpa-empty">暂无更早版本</td></tr>') + '</tbody></table></div>';
    if (legacy.length) {
      html += '<section class="cpa-section"><button type="button" class="cpa-archive-toggle" data-cpa="archive" aria-expanded="' + (!!state.archiveOpen) + '">历史归档（旧评分口径，' + legacy.length + ' 条）<span class="cpa-caret">' + (state.archiveOpen ? '▾' : '▸') + '</span></button>' +
        (state.archiveOpen ? '<div class="table-wrap"><table class="data-table cpa-table cpa-detail-table" aria-label="历史归档">' + head + '<tbody>' + legacy.map(rowHtml).join('') + '</tbody></table></div>' : '') + '</section>';
    }
    return html + '</section>';
  }
  function render() {
    try {
      var d = data(), o = options();
      ensureSelection(o);
      var q = state.filters;
      var notice = state.notice ? '<div class="' + (state.notice.error ? 'cpa-note' : 'cpa-ok') + '">' + esc(state.notice.text) + '</div>' : '';
      var range = '<div class="cpa-filters">' +
        '<div class="form-group"><label for="cpa-filter-org">机构</label><select id="cpa-filter-org" data-cpa-range name="orgCode">' + select(orgItems(o), q.orgCode) + '</select></div>' +
        '<div class="form-group"><label for="cpa-filter-period">统计周期</label><select id="cpa-filter-period" data-cpa-range name="period">' + select(periodItems(o), q.period) + '</select></div>' +
        '<div class="cpa-query-actions">' + button('generate', '生成评估报告', 'btn-primary cpa-generate') + '</div></div>';
      return '<div class="cpa-page">' + notice +
        '<div class="panel"><div class="panel-body cpa-panel">' + range + readiness(d, q.orgCode, q.period) + '</div></div>' +
        '<div class="panel"><div class="panel-body cpa-panel">' + reportCard(q.orgCode, q.period) + '</div></div>' +
        '<div class="panel"><div class="panel-body cpa-panel">' + historyPanel(q.orgCode, q.period) + '</div></div>' +
        '</div>';
    } catch (e) {
      return '<div class="cpa-page"><div class="cpa-error" role="alert">' + esc(e.message) + '</div></div>';
    }
  }
  function refresh() {
    injectStyle();
    var pc = document.getElementById('pageContainer');
    if (!pc) return;
    pc.innerHTML = render() + (state.modal ? renderModal() : '');
    if (state.modal) focusModal();
  }

  function meta(pairs, single) {
    return '<dl class="cpa-meta' + (single ? ' single' : '') + '">' + pairs.map(function (p) {
      return '<dt>' + esc(p[0]) + '</dt><dd>' + (p[2] ? p[1] : esc(text(p[1]))) + '</dd>';
    }).join('') + '</dl>';
  }
  function HtmlCell(html) { this.html = html; }
  function table(headers, rows, cls, label) {
    var numeric = function (h) { return /^(技术能力|医疗质量|收治难度|总评分|达标率|实际值|参考基准|同周期排名|参与记录数|开展例数|并发症例数|并发症例数（监测）|并发症率（监测）|疑难病例数|晚期(III~IV期)占比|MDT讨论率|四级手术占比|外转回流占比|CMI均值|收治罕见癌种数|罕见癌种数)$/.test(h); };
    return '<div class="table-wrap" tabindex="0" aria-label="' + esc(label || '报告明细') + '"><table class="data-table cpa-table ' + (cls || 'cpa-detail-table') + '"><thead><tr>' +
      headers.map(function (h) { return '<th' + (numeric(h) ? ' class="num"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) { return '<tr>' + r.map(function (v, i) { return '<td' + (numeric(headers[i]) ? ' class="num"' : '') + '>' + (v instanceof HtmlCell ? v.html : esc(text(v))) + '</td>'; }).join('') + '</tr>'; }).join('') : '<tr><td colspan="' + headers.length + '" class="cpa-empty">暂无记录</td></tr>') +
      '</tbody></table></div>';
  }
  function evidenceLinks(includeCatalog) {
    return '<div class="cpa-source-links">' + (includeCatalog ? button('evidence', '技术目录', 'btn-ghost btn-sm', '', ' data-kind="catalog"') : '') +
      button('evidence', '技术开展记录', 'btn-ghost btn-sm', '', ' data-kind="tech"') +
      button('evidence', '质量指标明细', 'btn-ghost btn-sm', '', ' data-kind="quality"') +
      button('evidence', '疑难收治特征', 'btn-ghost btn-sm', '', ' data-kind="complex"') + '</div>';
  }
  function auditInfo(r) {
    var html = '<section class="cpa-section"><h3>审核信息</h3>' + meta([['审核意见', r.auditOpinion], ['审核时间', r.auditedAt ? time(r.auditedAt) : '—']], true);
    if (r.missingList && r.missingList.length) html += '<h3>待补数据</h3><ul class="cpa-fix-list">' + r.missingList.map(function (v) { return '<li>' + esc(v) + '</li>'; }).join('') + '</ul>';
    return html + '</section>';
  }
  function reportBody(r) {
    return r.scheme === 'profile' ? profileDetails(r) : legacyDetails(r);
  }
  function details(r) {
    return reportBody(r) + historySection(data().A4.reportDetail(r.reportId));
  }
  function evidenceSection(snap) {
    var d = data(), html = '<details class="cpa-section"><summary>证据快照</summary>';
    [['catalog', '技术基线', snap.baseline || []], ['tech', '技术开展记录', snap.evidence && snap.evidence.tech || []], ['quality', '质量指标记录', snap.evidence && snap.evidence.quality || []], ['complex', '疑难收治特征', snap.evidence && snap.evidence.complex || []]].forEach(function (x) {
      var fields = snap.fields && snap.fields[x[0]] || (typeof d.snapshotFields === 'function' ? d.snapshotFields(x[0], x[2]) : d.FIELDS[x[0]]) || [];
      html += '<section class="cpa-snapshot-group"><h4>' + x[1] + '</h4>' + table(fields.map(function (f) { return f[1].replace('(内部主键)', ''); }), x[2].map(function (r2) {
        return fields.map(function (f) { return typeof r2[f[0]] === 'boolean' ? (r2[f[0]] ? '是' : '否') : r2[f[0]]; });
      }), 'cpa-evidence', x[1]) + '</section>';
    });
    return html + '</details>';
  }
  function historySection(detail) {
    if (!detail || !detail.history.length) return '';
    return '<details class="cpa-section"><summary>历史版本</summary>' + table(['版本', '结果', '审核状态', '审核意见', '生成时间', '操作'], detail.history.slice().sort(function (a, b) {
      return String(b.generatedAt).localeCompare(String(a.generatedAt)) || String(b.version).localeCompare(String(a.version), undefined, { numeric: true });
    }).map(function (h) {
      var result = h.totalScore != null ? number(h.totalScore) : pct(h.complianceRate);
      return [h.version, result, new HtmlCell(status(h.auditStatus)), h.auditOpinion, time(h.generatedAt), new HtmlCell(button('detail', '详情', 'btn-ghost btn-xs', h.reportId))];
    }), 'cpa-detail-table', '历史版本') + '</details>';
  }
  function profileDetails(r) {
    var snap = r.snapshot || {}, pr = snap.profile || {}, sample = pr.sample || {}, tech = pr.tech || {}, quality = pr.quality || {}, st = pr.structure || {};
    var items = quality.items || [];
    var passed = items.filter(function (x) { return x.pass; }).length;
    var html = meta([['机构', r.orgName || r.orgCode], ['统计周期', r.period], ['报告编号', r.reportId], ['版本', r.version], ['生成时间', time(r.generatedAt)], ['审核状态', status(r.auditStatus), true]]);
    html += table(['达标指标', '参与指标', '达标率'], [[passed + ' / ' + items.length, items.length, pct(quality.complianceRate)]], 'cpa-detail-table', '评估结果');
    if (quality.complianceRate != null) html += '<div class="cpa-bar" role="img" aria-label="达标率 ' + pct(quality.complianceRate) + '"><i style="width:' + Math.round(quality.complianceRate * 100) + '%"></i></div>';
    html += '<section class="cpa-section"><h3>技术开展画像</h3>' + table(['项目', '数值'], [
      ['启用基线技术数', tech.baselineCount], ['已覆盖技术数', tech.coveredCount], ['技术覆盖率', pct(tech.coverage)],
      ['高难度技术覆盖', text(tech.highDifficultyCovered) + ' / ' + text(tech.highDifficultyTotal)],
      ['开展例数', sample.caseTotal], ['并发症例数（监测）', sample.complicationCount], ['并发症率（监测）', pct(sample.complicationRate)]
    ], 'cpa-detail-table', '技术开展画像') + '</section>';
    html += '<section class="cpa-section"><h3>质量达标清单</h3>' + table(['指标', '实际值', '参考基准', '方向', '结论'],
      items.map(function (x) { return [x.indicatorType, x.value, x.benchmark, x.direction, new HtmlCell(passBadge(x.pass))]; })
        .concat((quality.noncomparable || []).map(function (x) { return [x.indicatorId, '—', '—', '—', x.reason]; })),
      'cpa-detail-table', '质量达标清单') + '</section>';
    html += '<section class="cpa-section"><h3>病例结构（不计分）</h3>' + table(['项目', '数值'], [
      ['疑难病例数', sample.complexCases], ['晚期(III~IV期)占比', pct(st.advancedStageRatio)], ['MDT讨论率', pct(st.mdtRate)],
      ['四级手术占比', pct(st.level4Ratio)], ['外转回流占比', pct(st.referredBackRatio || st.referredBackRate)], ['CMI均值', st.cmiMean == null ? '—' : st.cmiMean],
      ['罕见癌种数', st.legacySummary ? '汇总口径不适用' : st.rareCancerCount]
    ], 'cpa-detail-table', '病例结构') + '</section>';
    html += '<section class="cpa-section"><h3>数据说明</h3>' + meta([
      ['结果口径', pr.methodText], ['样本量提示', sample.note || '无'],
      ['参与证据', '技术开展 ' + text(sample.techRecords) + ' 条 / 质量指标 ' + text(sample.qualityIndicators) + ' 条 / 疑难病例 ' + text(sample.complexCases) + ' 例']
    ], true) + '</section>';
    html += auditInfo(r);
    if (r.basedOn) html += '<div class="cpa-section">' + button('detail', '查看上一版', 'btn-ghost btn-sm', r.basedOn) + '</div>';
    html += evidenceSection(snap);
    return html;
  }
  function legacyDetails(r) {
    var d = data(), snap = r.snapshot || {}, raw = snap.raw || {}, weights = snap.weights || {};
    var dims = r.dimensions || {}, benchmark = (snap.peers || []).filter(function (p) { return p.orgCode === r.benchmarkOrg; })[0];
    var html = meta([['机构', r.orgName || r.orgCode], ['统计周期', r.period], ['报告编号', r.reportId], ['版本', r.version], ['生成时间', time(r.generatedAt)], ['审核状态', status(r.auditStatus), true]]);
    html += table(['技术能力', '医疗质量', '收治难度', '总评分', '同周期排名', '标杆机构'], [[number(dims.tech), number(dims.quality), number(dims.complexity), number(r.totalScore), text(r.rank) + ' / ' + text(r.rankTotal), r.benchmarkOrg ? ((benchmark && benchmark.orgName) || r.benchmarkOrg) + '（' + number(r.benchmarkScore) + '）' : '—']], 'cpa-detail-table', '评估结果');
    html += auditInfo(r);
    if (r.basedOn) html += '<div class="cpa-section">' + button('detail', '查看上一版', 'btn-ghost btn-sm', r.basedOn) + '</div>';
    var formulas = [['tech', '技术能力'], ['quality', '医疗质量'], ['complexity', '收治难度']].map(function (x) {
      var part = raw[x[0]] || {};
      return [x[1], weights[x[0]] == null ? '—' : Number(weights[x[0]]) * 100 + '%', part.formula, part.recordCount];
    });
    html += '<details class="cpa-section"><summary>评分口径</summary>' + table(['维度', '权重', '计算公式', '参与记录数'], formulas, 'cpa-detail-table', '评分口径') + '</details>';
    html += '<details class="cpa-section"><summary>同周期对标</summary>' + table(['机构', '总评分', '技术能力', '医疗质量', '收治难度'], (snap.peers || []).map(function (p) {
      return [p.orgName || p.orgCode, number(p.total), number(p.dimensions && p.dimensions.tech), number(p.dimensions && p.dimensions.quality), number(p.dimensions && p.dimensions.complexity)];
    }), 'cpa-detail-table', '同周期对标') + '</details>';
    html += evidenceSection(snap);
    return html;
  }
  function checkBox(check) {
    if (!check) return '';
    if (check.ok) return '<div class="cpa-ok">前置校验通过：证据齐备，可生成。</div>';
    return '<div class="cpa-note"><b>待补数据清单</b><ul class="cpa-fix-list">' + check.missing.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
  }
  function exactEvidence(kind, org, period) {
    return data().A3.list(kind, {}).filter(function (r) {
      if (String(r.orgCode) !== String(org)) return false;
      if (kind === 'complex') {
        var m = /^(\d{4})-(\d{2})/.exec(String(r.admitDate || ''));
        return m ? (m[1] + 'Q' + Math.ceil(Number(m[2]) / 3)) === String(period) : false;
      }
      return String(r.period) === String(period);
    });
  }
  function runGenerateCheck() {
    var gm = state.modal;
    if (!gm || gm.type !== 'generate') return;
    var fv = Object.assign({}, gm.form || {}, values(document.getElementById('cpa-generation')));
    var v = data().A4.validate(fv.orgCode, fv.period);
    gm.check = { ok: v.ok, missing: v.missing };
    refresh();
  }
  function renderModal() {
    var m = state.modal, title = '', body = '', foot = '', narrow = m.type !== 'detail';
    var r = m.id ? data().A4.getReport(m.id) : null;
    if (m.id && !r) {
      title = '评估报告'; body = '<div class="cpa-error" role="alert">报告不存在。</div>'; foot = button('close', '关闭');
    } else if (m.type === 'detail') {
      title = '评估报告详情'; body = details(r);
      foot = button('close', '关闭') + button('export', '导出Word', 'btn-ghost', r.reportId);
      if (r.auditStatus === '待审核') foot += button('audit', '审核', 'btn-primary', r.reportId);
      if (r.auditStatus === '已驳回') foot += button('regenerate', '重新生成', 'btn-primary', r.reportId);
    } else if (m.type === 'generate' || m.type === 'regenerate') {
      title = m.type === 'generate' ? '生成评估报告' : '重新生成评估报告';
      body = '<form id="cpa-generation" data-cpa-form="generate" novalidate>';
      if (m.type === 'regenerate') {
        body += meta([['机构', r.orgName || r.orgCode], ['统计周期', r.period], ['版本', r.version]], true) + auditInfo(r) + evidenceLinks(false);
      } else {
        var o = options(), f = m.form || {};
        body += '<div class="cpa-form-grid"><div class="form-group"><label for="cpa-gen-org">机构</label><select required id="cpa-gen-org" data-cpa-field="orgCode" name="orgCode">' + select(orgItems(o), f.orgCode, '请选择机构') + '</select></div>' +
          '<div class="form-group"><label for="cpa-gen-period">统计周期</label><select required id="cpa-gen-period" data-cpa-field="period" name="period">' + select(periodItems(o), f.period, '请选择周期') + '</select></div></div>';
      }
      body += '<div id="cpa-form-error" class="cpa-error cpa-form-error" role="alert" hidden></div>' + (m.type === 'generate' ? '<div id="cpa-gen-check">' + checkBox(m.check) + '</div>' : '') + '</form>';
      foot = button('close', '取消') + (m.type === 'generate' ? button('gen-check', '前置校验') : '') + '<button type="submit" form="cpa-generation" class="btn btn-primary">' + (m.type === 'regenerate' ? '重新生成' : '生成') + '</button>';
    } else if (m.type === 'audit') {
      title = '审核评估报告';
      if (r.auditStatus !== '待审核') {
        body = '<div class="cpa-error" role="alert">仅待审核报告可审核。</div>'; foot = button('close', '关闭');
      } else {
        var form = m.form || {}, reject = form.decision === '驳回';
        body = meta([['机构', r.orgName || r.orgCode], ['统计周期', r.period], ['版本', r.version]], true) +
          '<form id="cpa-review" data-cpa-form="audit" novalidate><div class="cpa-form-grid">' +
          '<div class="form-group full"><label for="cpa-decision">审核结论</label><select id="cpa-decision" name="decision" data-cpa-field="decision"><option' + (!reject ? ' selected' : '') + '>通过</option><option' + (reject ? ' selected' : '') + '>驳回</option></select></div>' +
          '<div class="form-group full"><label for="cpa-opinion">审核意见 <span class="required" id="cpa-opinion-required"' + (!reject ? ' hidden' : '') + '>*</span></label><textarea id="cpa-opinion" name="opinion" data-cpa-field="opinion" rows="3"' + (reject ? ' required' : '') + '>' + esc(form.opinion || '') + '</textarea></div>' +
          '<div class="form-group full" id="cpa-missing-group"' + (!reject ? ' hidden' : '') + '><label for="cpa-missing">待补数据清单 <span class="required">*</span></label><textarea id="cpa-missing" name="missingList" data-cpa-field="missingList" rows="3"' + (reject ? ' required' : '') + '>' + esc(form.missingList || '') + '</textarea></div></div>' +
          '<div id="cpa-form-error" class="cpa-error cpa-form-error" role="alert" hidden></div></form>';
        foot = button('close', '取消') + '<button type="submit" form="cpa-review" class="btn btn-primary">提交审核</button>';
      }
    }
    return '<div class="cp-modal-mask cpa-mask" data-cpa="mask"><div class="cp-modal cpa-dialog' + (narrow ? ' narrow' : '') + '" role="dialog" aria-modal="true" aria-labelledby="cpa-modal-title" tabindex="-1">' +
      '<div class="cp-modal-head"><h2 class="cp-modal-title" id="cpa-modal-title">' + esc(title) + '</h2>' + button('close', '×', 'cp-close', '', ' aria-label="关闭弹窗"') + '</div>' +
      '<div class="cp-modal-body">' + body + '</div><div class="cp-modal-foot">' + foot + '</div></div></div>';
  }

  function remember(el) {
    lastTrigger = el ? { action: el.getAttribute('data-cpa'), id: el.getAttribute('data-report') || '' } : null;
  }
  function focusModal() {
    var dialog = document.querySelector('#pageContainer .cpa-dialog');
    if (!dialog) return;
    var first = dialog.querySelector('select:not([disabled]), textarea:not([disabled])') || dialog.querySelector('button:not([disabled])') || dialog;
    if (first && typeof first.focus === 'function') first.focus();
  }
  function closeModal(restore) {
    state.modal = null;
    document.querySelectorAll('#pageContainer .cpa-mask').forEach(function (m) { m.remove(); });
    if (restore !== false) {
      state.resumeId = ''; state.resumeForm = null;
      var choices = document.querySelectorAll('#pageContainer [data-cpa]'), focus = null;
      Array.prototype.some.call(choices, function (el) {
        if (lastTrigger && el.getAttribute('data-cpa') === lastTrigger.action && (el.getAttribute('data-report') || '') === lastTrigger.id) { focus = el; return true; }
        return false;
      });
      focus = focus || document.querySelector('#pageContainer [data-cpa="generate"]');
      if (focus && typeof focus.focus === 'function') focus.focus();
    }
  }
  function openGenerate() {
    try {
      var o = options();
      state.modal = { type: 'generate', form: { orgCode: state.filters.orgCode || (o.orgs[0] && o.orgs[0].orgCode) || '', period: state.filters.period || o.periods[0] || '' } };
      refresh();
    } catch (e) { toast(e.message, true); }
  }
  function openDetail(id) {
    try {
      if (!data().A4.getReport(id)) { toast('报告不存在。', true); return; }
      state.modal = { type: 'detail', id: id }; refresh();
    } catch (e) { toast(e.message, true); }
  }
  function openAudit(id) {
    try {
      var r = data().A4.getReport(id);
      if (!r || r.auditStatus !== '待审核') { toast('仅待审核报告可审核。', true); return; }
      state.modal = { type: 'audit', id: id, form: { decision: '通过', opinion: '', missingList: '' } }; refresh();
    } catch (e) { toast(e.message, true); }
  }
  function openRegenerate(id) {
    try {
      var r = data().A4.getReport(id);
      if (!r || r.auditStatus !== '已驳回') { toast('仅已驳回报告可重新生成。', true); return; }
      state.modal = { type: 'regenerate', id: id }; refresh();
    } catch (e) { toast(e.message, true); }
  }
  function showError(res, correction) {
    var box = document.getElementById('cpa-form-error');
    if (!box) { toast(res.error || '操作失败。', true); return; }
    var messages = res.missing || [res.error || '操作失败。'];
    box.hidden = false;
    box.innerHTML = messages.length === 1 ? esc(messages[0]) : '<ul>' + messages.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (correction) box.innerHTML += evidenceLinks(messages.some(function (s) { return /基线|技术ID/.test(s); }));
  }
  function values(form) {
    var result = {};
    if (!form || !form.querySelectorAll) return result;
    form.querySelectorAll('[name]').forEach(function (el) { result[el.name] = el.value; });
    return result;
  }
  function completed(report, message) {
    state.filters = { orgCode: report.orgCode, period: report.period };
    saveScope();
    state.modal = null; state.resumeId = ''; state.resumeForm = null;
    setNotice(message || '');
    refresh();
  }
  function goEvidence(kind) {
    var m = state.modal;
    if (!m && !state.filters.orgCode && !state.filters.period) { toast('请先选择机构和统计周期。', true); return; }
    var report = m && m.id ? data().A4.getReport(m.id) : null;
    var form = m && m.type === 'generate' ? values(document.getElementById('cpa-generation')) : {};
    var orgCode = report ? report.orgCode : (form.orgCode || state.filters.orgCode);
    var period = report ? report.period : (form.period || state.filters.period);
    var target = kind === 'tech' ? 'cap-records' : kind === 'complex' ? 'cap-complex' : 'ca-workbench';
    if (kind === 'catalog') {
      var current = Array.isArray(window.techCatalog) ? window.techCatalog : [];
      var tech = data().A3.list('tech', {}).filter(function (r) { return r.orgCode === orgCode && r.period === period; });
      var currentFault = tech.some(function (r) { return current.some(function (t) { return t.techId === r.techId && !t.enabled; }); });
      var legacyFault = tech.some(function (r) { var inCurrent = current.some(function (t) { return t.techId === r.techId; }); var old = data().A2.get(r.techId); return !inCurrent && old && !old.enabled; });
      target = legacyFault && !currentFault ? 'ca-workbench' : 'cap-catalog';
    }
    if (target === 'ca-workbench') {
      if (!window.CAW || !window.CAW.state) { toast('数据补录入口未加载，请刷新页面。', true); return; }
      window.CAW.state.tab = kind === 'catalog' ? 'baseline' : 'evidence';
      window.CAW.state.sub = 'quality';
      window.CAW.state.q = kind === 'catalog' ? {} : { orgCode: orgCode || '', period: period || '' };
      window.CAW.state.modal = null; window.CAW.state.notice = '';
    }
    state.resumeId = report ? report.reportId : '';
    state.resumeForm = report ? null : (m && m.type === 'generate' ? { orgCode: orgCode || '', period: period || '' } : null);
    closeModal(false);
    try { history.replaceState(null, '', '#' + target); } catch (e) {}
    if (typeof window.navigateTo === 'function') window.navigateTo(target); else window.renderPage(target);
  }
  function downloadReport(id) {
    try {
      var result = data().A4.exportDoc(id);
      if (!result.ok) { toast(result.error, true); return result; }
      var blob = new Blob([result.html], { type: 'application/msword;charset=utf-8' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = result.filename; a.style.display = 'none'; document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1000);
      setNotice('已导出：' + result.filename);
      if (!state.modal) refresh();
      return result;
    } catch (e) { toast('导出失败：' + e.message, true); return fail(e); }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-cpa]') : null;
    if (!el || !document.querySelector('#pageContainer .cpa-page')) return;
    var action = el.getAttribute('data-cpa'), id = el.getAttribute('data-report');
    if (action === 'mask' && ev.target !== el) return;
    ev.preventDefault();
    if (action === 'generate' || action === 'detail' || action === 'audit' || action === 'regenerate') remember(el);
    if (action === 'archive') { state.archiveOpen = !state.archiveOpen; refresh(); }
    else if (action === 'generate') openGenerate();
    else if (action === 'gen-check') runGenerateCheck();
    else if (action === 'detail') openDetail(id);
    else if (action === 'audit') openAudit(id);
    else if (action === 'regenerate') openRegenerate(id);
    else if (action === 'export') downloadReport(id);
    else if (action === 'reset') { state.filters = { orgCode: '', period: '' }; refresh(); }
    else if (action === 'close' || action === 'mask') closeModal();
    else if (action === 'evidence') goEvidence(el.getAttribute('data-kind'));
  });
  document.addEventListener('submit', function (ev) {
    var form = ev.target, type = form && form.getAttribute('data-cpa-form');
    if (!type) return;
    ev.preventDefault();
    var f = values(form);
    if (type === 'query') { state.filters = f; refresh(); return; }
    if (!state.modal) return;
    var submit = document.querySelector('#pageContainer button[form="' + form.id + '"]');
    if (submit) submit.disabled = true;
    try {
      if (type === 'generate') {
        var m = state.modal, id = m.type === 'regenerate' ? m.id : '';
        var res = generateReport(f.orgCode || '', f.period || '', id);
        if (!res.ok) { showError(res, true); return; }
        completed(res.report, id ? '报告已重新生成（待审核），可在列表执行审核。' : '报告已生成（待审核），可在列表执行审核。');
      } else if (type === 'audit') {
        var missing = String(f.missingList || '').split(/[,，;；\r\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        var reviewed = reviewReport(state.modal.id, { decision: f.decision, opinion: f.opinion, missingList: missing });
        if (!reviewed.ok) { showError(reviewed, false); return; }
        completed(reviewed.report, reviewed.report.auditStatus === '已归档' ? '审核通过，报告已归档（终态），可导出 Word。' : '已驳回：补录证据后可重新生成。');
      }
    } catch (e) { showError(fail(e), false); }
    finally { if (submit) submit.disabled = false; }
  });
  function fieldChanged(ev) {
    var el = ev.target, key = el && el.getAttribute('data-cpa-field');
    if (!key || !state.modal) return;
    state.modal.form = state.modal.form || {}; state.modal.form[key] = el.value;
    var error = document.getElementById('cpa-form-error'); if (error) error.hidden = true;
    if (key === 'decision') {
      var reject = el.value === '驳回';
      document.getElementById('cpa-missing-group').hidden = !reject;
      document.getElementById('cpa-missing').required = reject;
      document.getElementById('cpa-opinion').required = reject;
      document.getElementById('cpa-opinion-required').hidden = !reject;
    }
  }
  document.addEventListener('change', fieldChanged);
  document.addEventListener('input', fieldChanged);
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute || el.getAttribute('data-cpa-range') === null) return;
    var key = el.getAttribute('name');
    if (key !== 'orgCode' && key !== 'period') return;
    state.filters[key] = el.value;
    saveScope();
    state.archiveOpen = false;
    state.notice = null;
    refresh();
  });
  document.addEventListener('keydown', function (ev) {
    var dialog = document.querySelector('#pageContainer .cpa-dialog');
    if (!state.modal || !dialog) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeModal(); return; }
    if (ev.key !== 'Tab') return;
    var focusable = Array.prototype.filter.call(dialog.querySelectorAll('button:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]'), function (el) { return el.offsetParent !== null; });
    if (!focusable.length) { ev.preventDefault(); dialog.focus(); return; }
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  var baseRender = typeof window.renderPage === 'function' ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === ROUTE) {
      var entering = !document.querySelector('#pageContainer .cpa-page');
      if (entering) {
        state.modal = null;
        if (state.resumeId) {
          try {
            var resume = data().A4.getReport(state.resumeId);
            if (resume && resume.auditStatus === '已驳回') state.modal = { type: 'regenerate', id: resume.reportId };
          } catch (e) { state.modal = null; }
        } else if (state.resumeForm) {
          state.modal = { type: 'generate', form: state.resumeForm };
        }
        state.resumeId = ''; state.resumeForm = null;
      }
      try { if (location.hash !== '#' + ROUTE) history.replaceState(null, '', '#' + ROUTE); } catch (e) {}
      refresh();
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu(ROUTE);
      if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(ROUTE);
      return;
    }
    if (state.modal && document.querySelector('#pageContainer .cpa-mask')) closeModal(false);
    return baseRender.apply(this, arguments);
  };
  window.CapAssessment = {
    route: ROUTE, state: state, render: render, refresh: refresh, setNotice: setNotice,
    listReports: listReports, generateReport: generateReport, reviewReport: reviewReport,
    runGenerateCheck: runGenerateCheck,
    openGenerate: openGenerate, openDetail: openDetail, openAudit: openAudit, openRegenerate: openRegenerate,
    closeModal: closeModal, downloadReport: downloadReport
  };
})();
