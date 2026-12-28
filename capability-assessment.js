/* 肿瘤专科综合评估管理：综合评分与对标报告工作台（生成 / 查询 / 详情 / 导出）。 */
(function () {
  'use strict';
  if (window.CapAssessment) return;
  var ROUTE = 'cap-assessment';
  var SCOPE_KEY = 'jx.cap.assessment.scope.v1';
  var state = {
    filters: { orgCode: null, period: null },
    modal: null, resumeId: '', resumeForm: null, notice: null
  };
  function loadScope() {
    try {
      var s = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SCOPE_KEY);
      if (!s) return;
      var o = JSON.parse(s);
      if (!o || typeof o !== 'object') return;
      if (typeof o.orgCode === 'string') state.filters.orgCode = o.orgCode;
      if (typeof o.period === 'string') state.filters.period = o.period;
    } catch (e) {}
  }
  function saveScope() {
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SCOPE_KEY, JSON.stringify(state.filters));
    } catch (e) {}
  }
  loadScope();
  var lastTrigger = null;

  /* ── 基础工具 ─────────────────────────────────────────────────────── */
  function data() {
    var d = window.CAWData;
    if (!d || !d.A4) throw new Error('评估数据未加载，请刷新页面。');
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
  function number(v, digits) {
    if (v == null || v === '' || !isFinite(Number(v))) return '—';
    return Number(v).toFixed(digits == null ? 1 : digits);
  }
  function button(action, label, style, id, extra) {
    return '<button type="button" class="btn ' + (style || 'btn-ghost') + '" data-cpa="' + action + '"' +
      (id ? ' data-report="' + esc(id) + '"' : '') + (extra || '') + '>' + esc(label) + '</button>';
  }
  function toast(message, error) {
    if (typeof window.toast === 'function') window.toast(message, error ? 'error' : 'success');
  }
  function fail(e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
  function setNotice(msg, error) {
    state.notice = msg ? { text: msg, error: !!error } : null;
  }

  /* ── 数据筛选与选项 ───────────────────────────────────────────────── */
  function listReports(q) {
    q = q || {};
    return data().A4.listReports({}).filter(function (r) {
      return r.scheme !== 'profile' && (!q.orgCode || r.orgCode === q.orgCode) && (!q.period || r.period === q.period);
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
  function orgNameOf(code) {
    try { return data().orgName(code) || code || '—'; } catch (e) { return code || '—'; }
  }
  function orgItems(o) {
    return o.orgs.map(function (r) { return { value: r.orgCode, label: r.name || r.orgCode }; });
  }
  function periodItems(o) {
    return o.periods.map(function (p) { return { value: p, label: p }; });
  }
  function selectHtml(items, selected, allLabel) {
    var html = allLabel != null ? '<option value=""' + (selected === '' || selected == null ? ' selected' : '') + '>' + esc(allLabel) + '</option>' : '';
    return html + items.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(selected) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');
  }
  function ensureSelection(o) {
    if (state.filters.orgCode == null) state.filters.orgCode = '';
    if (state.filters.period == null) state.filters.period = '';
  }
  function exactEvidence(kind, org, period) {
    return data().A3.list(kind, {}).filter(function (r) {
      if (String(r.orgCode) !== String(org)) return false;
      if (kind === 'complex') {
        var m = /^(\d{4})-(\d{2})/.exec(String(r.admitDate || ''));
        if (m) return (m[1] + 'Q' + Math.ceil(Number(m[2]) / 3)) === String(period);
        return String(r.period) === String(period);
      }
      return String(r.period) === String(period);
    });
  }
  function checkFor(org, period) {
    var d = data(), v = d.A4.validate(org, period);
    var t = exactEvidence('tech', org, period), q = exactEvidence('quality', org, period), c = exactEvidence('complex', org, period);
    var cases = 0;
    for (var i = 0; i < t.length; i++) cases += Number(t[i].caseCount) || 0;
    return {
      ok: v.ok, missing: v.missing, orgCode: org, period: period,
      stats: { techRows: t.length, cases: cases, quality: q.length, complex: c.length, insufficient: cases < 20 || c.length < 5 }
    };
  }
  function evidenceLinks(includeCatalog) {
    return '<div class="cpa-source-links">' +
      (includeCatalog ? button('evidence', '技术目录', 'btn-ghost btn-sm', '', ' data-kind="catalog"') : '') +
      button('evidence', '技术开展记录', 'btn-ghost btn-sm', '', ' data-kind="tech"') +
      button('evidence', '质量指标明细', 'btn-ghost btn-sm', '', ' data-kind="quality"') +
      button('evidence', '疑难病例', 'btn-ghost btn-sm', '', ' data-kind="complex"') +
      '</div>';
  }
  /* ── 样式（仅作用于本页与弹窗）──────────────────────────────────── */
  function injectStyle() {
    if (document.getElementById('cpa-style')) return;
    var s = document.createElement('style');
    s.id = 'cpa-style';
    s.textContent = `
#pageContainer .cpa-page{display:flex;flex-direction:column;gap:12px;min-width:0;font-size:var(--fs-sm);color:var(--color-text-body)}
#pageContainer .cpa-page button,#pageContainer .cpa-mask button{font-family:inherit}
#pageContainer .cpa-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;padding:2px 2px 0}
#pageContainer .cpa-eyebrow{margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:.08em;color:var(--primary)}
#pageContainer .cpa-title{margin:0;font-size:18px;font-weight:700;color:var(--color-text-title);line-height:1.3}
#pageContainer .cpa-desc{margin:2px 0 0;font-size:12px;line-height:1.65;color:var(--muted);max-width:760px}
#pageContainer .cpa-panel{background:#fff;border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-xs);overflow:hidden;min-width:0}
#pageContainer .cpa-panel-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;padding:14px 20px;border-bottom:1px solid var(--border)}
#pageContainer .cpa-panel-head h2{margin:0;font-size:16px;font-weight:700;color:var(--color-text-title);line-height:1.4}
#pageContainer .cpa-panel-sub{margin:3px 0 0;font-size:12px;color:#7c899b;line-height:1.6}
#pageContainer .cpa-panel-body{padding:20px}
#pageContainer .cpa-notice{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 14px;border-radius:8px;font-size:12px;line-height:1.7;border:1px solid}
#pageContainer .cpa-notice.is-ok{background:var(--color-success-bg);border-color:var(--color-success-border);color:var(--color-success-fg)}
#pageContainer .cpa-notice.is-error{background:var(--color-danger-bg);border-color:var(--color-danger-border);color:var(--color-danger-fg)}
#pageContainer .cpa-notice-close{border:0;background:none;color:inherit;font-size:16px;line-height:1;cursor:pointer;padding:0 2px;opacity:.7}
#pageContainer .cpa-notice-close:hover{opacity:1}
#pageContainer .cpa-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 12px;padding:12px 20px}
#pageContainer .cpa-filters .form-group{flex:0 1 190px;min-width:140px;margin:0}
#pageContainer .cpa-filters .form-group label{display:block;margin-bottom:5px;font-size:12px;font-weight:600;color:#475569}
#pageContainer .cpa-page select,#pageContainer .cpa-mask select,#pageContainer .cpa-mask textarea{width:100%;box-sizing:border-box;height:36px;padding:0 10px;border:1px solid #d1d8e0;border-radius:5px;background:#fff;color:#1e293b;font-size:13px;outline:none}
#pageContainer .cpa-mask textarea{height:auto;min-height:78px;padding:8px 10px;line-height:1.65;resize:vertical}
#pageContainer .cpa-page select:focus,#pageContainer .cpa-mask select:focus,#pageContainer .cpa-mask textarea:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(61,90,128,.14)}
#pageContainer .cpa-query-actions{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}
#pageContainer .cpa-query-actions .btn{height:36px}
#pageContainer .cpa-ready{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:8px 20px 10px;border-top:1px dashed #e2e8f0;font-size:12px;color:#64748b;line-height:1.7}
#pageContainer .cpa-ready-state{display:inline-flex;align-items:center;gap:6px;font-weight:700;white-space:nowrap}
#pageContainer .cpa-ready-state::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;flex:0 0 7px}
#pageContainer .cpa-ready-state.ok{color:var(--color-success-fg)}
#pageContainer .cpa-ready-state.warn{color:var(--color-warning-fg)}
#pageContainer .cpa-ready b{color:#334155;font-weight:600}
#pageContainer .cpa-ready em{font-style:normal;color:#94a3b8;margin-left:2px}
#pageContainer .cpa-ready-note{color:var(--color-warning-fg);font-weight:600}
#pageContainer .cpa-ready-links{margin-left:auto;display:flex;flex-wrap:wrap;gap:10px}
#pageContainer .cpa-link{border:0;background:none;padding:0;color:var(--primary);font-size:12px;cursor:pointer;font-weight:600;line-height:1.6}
#pageContainer .cpa-link:hover{text-decoration:underline}
#pageContainer .cpa-gaps{width:100%;margin-top:2px}
#pageContainer .cpa-gaps summary{cursor:pointer;color:var(--color-warning-fg);font-size:12px;font-weight:600;padding:2px 0}
#pageContainer .cpa-gaps ul{margin:6px 0 4px;padding-left:20px;color:#7a4a00;line-height:1.8}
#pageContainer .cpa-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
#pageContainer .cpa-kpi{position:relative;padding:12px 14px 11px;background:#fff;border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-xs);overflow:hidden}
#pageContainer .cpa-kpi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--primary)}
#pageContainer .cpa-kpi.pending::before{background:#dd6b20}
#pageContainer .cpa-kpi.archived::before{background:#2e7d32}
#pageContainer .cpa-kpi.rejected::before{background:#c0392b}
#pageContainer .cpa-kpi-label{display:block;font-size:12px;font-weight:600;color:#64748b}
#pageContainer .cpa-kpi-value{display:block;margin-top:3px;font-size:24px;font-weight:700;line-height:1.2;color:var(--color-text-title);font-variant-numeric:tabular-nums}
#pageContainer .cpa-kpi-sub{display:block;margin-top:2px;font-size:11px;color:#94a3b8}
#pageContainer .cpa-org-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:17px;font-weight:700;color:#1e293b;line-height:1.4}
#pageContainer .cpa-period-chip{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:999px;background:var(--primary-soft);color:var(--primary-strong);font-size:12px;font-weight:700}
#pageContainer .cpa-tag{display:inline-flex;align-items:center;height:21px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap}
#pageContainer .cpa-tag-score{background:#eef4fa;color:var(--primary-strong)}
#pageContainer .cpa-tag-legacy{background:#f1f5f9;color:#64748b;border:1px dashed #cbd5e1}
#pageContainer .cpa-head-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#pageContainer .cpa-current-body{padding:0}
#pageContainer .cpa-embed-pad{padding:16px 20px 0}
#pageContainer .cpa-embed-pad-b{padding:12px 20px 0}
#pageContainer .cpa-score-row{display:grid;grid-template-columns:290px minmax(0,1fr);gap:16px;padding:16px 20px}
#pageContainer .cpa-score-hero{display:flex;flex-direction:column;gap:5px;padding:16px;border:1px solid #d8e3ee;border-radius:10px;background:linear-gradient(155deg,#f7fafc 0%,#edf3f9 100%);min-width:0}
#pageContainer .cpa-score-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
#pageContainer .cpa-score-label{font-size:12px;font-weight:700;color:#64748b;letter-spacing:.04em}
#pageContainer .cpa-score-value{margin-top:2px;font-size:46px;font-weight:800;line-height:1.05;letter-spacing:-.02em;color:var(--primary-strong);font-variant-numeric:tabular-nums}
#pageContainer .cpa-score-unit{margin-left:6px;font-size:13px;font-weight:500;color:#94a3b8;letter-spacing:0}
#pageContainer .cpa-score-rank{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;font-size:12px;color:#64748b}
#pageContainer .cpa-rank-pos{font-size:15px;font-weight:800;color:#1e293b}
#pageContainer .cpa-hero-facts{display:flex;flex-direction:column;gap:6px;margin:8px 0 0;padding-top:10px;border-top:1px dashed #c3d0de}
#pageContainer .cpa-hero-facts>div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:12px}
#pageContainer .cpa-hero-facts dt{color:#7c899b;flex:0 0 auto}
#pageContainer .cpa-hero-facts dd{margin:0;color:#1e293b;font-weight:600;text-align:right;overflow-wrap:anywhere}
#pageContainer .cpa-dims{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-content:stretch}
#pageContainer .cpa-dim-card{display:flex;flex-direction:column;gap:6px;padding:12px 13px;border:1px solid var(--border);border-radius:10px;background:#fff;min-width:0}
#pageContainer .cpa-dim-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12px;color:#64748b}
#pageContainer .cpa-dim-name{font-size:13px;font-weight:700;color:#334155}
#pageContainer .cpa-dim-weight{white-space:nowrap;color:#94a3b8;font-size:11px}
#pageContainer .cpa-dim-score{font-size:28px;font-weight:800;line-height:1.15;color:var(--primary-strong);font-variant-numeric:tabular-nums}
#pageContainer .cpa-dim-score span{margin-left:3px;font-size:11px;font-weight:500;color:#94a3b8}
#pageContainer .cpa-dim-bar{position:relative;height:8px;border-radius:999px;background:#eaf0f6;margin:2px 0}
#pageContainer .cpa-dim-bar>i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#6b89ad,#3d5a80);max-width:100%}
#pageContainer .cpa-dim-bar>b{position:absolute;top:-3px;width:2px;height:14px;border-radius:1px;background:#c2872b;transform:translateX(-1px)}
#pageContainer .cpa-dim-meta{font-size:11px;color:#7c899b;line-height:1.6}
#pageContainer .cpa-dim-meta strong{color:#475569;font-weight:600}
#pageContainer .cpa-dim-extra{margin-top:auto;padding-top:7px;border-top:1px dashed #e2e8f0;font-size:11px;color:#7c899b;line-height:1.6}
#pageContainer .cpa-actions-inline{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#pageContainer .cpa-callout{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:11px 14px;border:1px solid;border-radius:8px;font-size:12px;line-height:1.75}
#pageContainer .cpa-callout strong{font-weight:700}
#pageContainer .cpa-callout.neutral{margin:0;background:#f4f8fc;border-color:#cfe0f5;color:#334155}
#pageContainer .cpa-callout-hint{margin-top:4px;font-size:11px;opacity:.85}
#pageContainer .cpa-chip-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
#pageContainer .cpa-chip{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;background:#fff;border:1px solid currentColor;font-size:11px;font-weight:600;line-height:1.7;overflow-wrap:anywhere}
#pageContainer .cpa-charts{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:14px;padding:0 20px 20px}
#pageContainer .cpa-chart-card{min-width:0;padding:16px;border:1px solid var(--border);border-radius:10px;background:#fbfcfe}
#pageContainer .cpa-chart-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:8px}
#pageContainer .cpa-chart-head h3{margin:0;font-size:13px;font-weight:700;color:#334155}
#pageContainer .cpa-chart-head span{font-size:11px;color:#94a3b8}
#pageContainer .cpa-radar{display:block;width:100%;height:auto;max-height:250px}
#pageContainer .cpa-radar-grid{fill:none;stroke:#e2e8f0;stroke-width:1}
#pageContainer .cpa-radar-grid.outer{fill:#f8fafc}
#pageContainer .cpa-radar-axis{stroke:#e2e8f0;stroke-width:1}
#pageContainer .cpa-radar-self{fill:rgba(61,90,128,.18);stroke:#3d5a80;stroke-width:2;stroke-linejoin:round}
#pageContainer .cpa-radar-bench{fill:none;stroke:#c2872b;stroke-width:1.8;stroke-dasharray:5 4;stroke-linejoin:round}
#pageContainer .cpa-radar-avg{fill:none;stroke:#17879a;stroke-width:1.5;stroke-dasharray:2 3;stroke-linejoin:round}
#pageContainer .cpa-radar-dot{fill:#3d5a80;stroke:#fff;stroke-width:1.5}
#pageContainer .cpa-radar-label{font-size:11px;font-weight:600;fill:#475569;font-family:inherit}
#pageContainer .cpa-legend{display:flex;flex-wrap:wrap;gap:5px 14px;margin-top:4px;font-size:11px;color:#64748b;line-height:1.7}
#pageContainer .cpa-legend>span{display:inline-flex;align-items:center;gap:5px}
#pageContainer .cpa-legend b{color:#334155;font-weight:600}
#pageContainer .cpa-swatch{display:inline-block;flex:0 0 10px;width:10px;height:10px;border-radius:2px}
#pageContainer .cpa-swatch.self{background:rgba(61,90,128,.28);border:1.5px solid #3d5a80}
#pageContainer .cpa-swatch.bench{background:#fff;border:1.5px dashed #c2872b}
#pageContainer .cpa-swatch.avg{background:#fff;border:1.5px dotted #17879a}
#pageContainer .cpa-compare{padding:4px 0 0}
#pageContainer .cpa-compare-legend{margin:0 0 10px}
#pageContainer .cpa-compare-chart{display:block;width:100%;max-width:700px;height:auto}
#pageContainer .cpa-compare-label{font-size:12px;font-weight:600;fill:#475569}
#pageContainer .cpa-compare-value{font-size:12px;font-weight:700;fill:#334155}
#pageContainer .cpa-compare-track{fill:#eaf0f6}
#pageContainer .cpa-compare-self{fill:#3d5a80}
#pageContainer .cpa-compare-bench{fill:#d5a042}
#pageContainer .cpa-rank{list-style:none;display:flex;flex-direction:column;gap:7px;margin:0;padding:0}
#pageContainer .cpa-rank-item{display:grid;grid-template-columns:22px minmax(92px,160px) minmax(56px,1fr) 46px;align-items:center;gap:8px;padding:3px 4px;border-radius:6px;font-size:12px;line-height:1.5}
#pageContainer .cpa-rank-item.is-self{background:#eef4fa}
#pageContainer .cpa-rank-no{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#eaf0f6;color:#64748b;font-size:11px;font-weight:700}
#pageContainer .cpa-rank-no.top{background:var(--primary);color:#fff}
#pageContainer .cpa-rank-org{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:#334155}
#pageContainer .cpa-rank-org em{font-style:normal;margin-left:5px;padding:1px 6px;border-radius:999px;background:var(--primary-soft);color:var(--primary-strong);font-size:10px;font-weight:700}
#pageContainer .cpa-rank-org em.bench{background:#fdf3e3;color:#9a5b00}
#pageContainer button.cpa-rank-org{border:0;background:none;padding:0;text-align:left;font:inherit;font-weight:600;color:var(--primary);cursor:pointer;max-width:100%}
#pageContainer button.cpa-rank-org:hover{text-decoration:underline}
#pageContainer .cpa-rank-track{height:8px;border-radius:999px;background:#e7edf4;overflow:hidden}
#pageContainer .cpa-rank-track>i{display:block;height:100%;border-radius:999px;background:#b9c8da}
#pageContainer .cpa-rank-track>i.self{background:linear-gradient(90deg,#3d5a80,#6b89ad)}
#pageContainer .cpa-rank-track>i.bench{background:linear-gradient(90deg,#c2872b,#e0a84a)}
#pageContainer .cpa-rank-score{text-align:right;font-weight:700;color:#334155;font-variant-numeric:tabular-nums}
#pageContainer .cpa-current-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid var(--border);background:#fbfcfe}
#pageContainer .cpa-foot-facts{font-size:12px;color:#7c899b;line-height:1.7}
#pageContainer .cpa-foot-facts b{color:#475569;font-weight:600}
#pageContainer .cpa-empty-card{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:40px 20px;text-align:center}
#pageContainer .cpa-empty-card h3{margin:0;font-size:15px;font-weight:700;color:#334155}
#pageContainer .cpa-empty-card p{margin:0;max-width:520px;font-size:12px;line-height:1.8;color:#7c899b}
#pageContainer .cpa-empty-art{width:52px;height:52px;border-radius:14px;background:var(--primary-soft);color:var(--primary);display:flex;align-items:center;justify-content:center}
#pageContainer .cpa-empty-art svg{width:28px;height:28px}
#pageContainer .cpa-empty-inline{display:flex;flex-direction:column;align-items:center;gap:4px;padding:30px 16px;color:#7c899b;font-size:12px;text-align:center;white-space:normal}
#pageContainer .cpa-empty-inline strong{font-size:13px;color:#475569}
#pageContainer .cpa-empty-mini{padding:14px 6px;text-align:center;font-size:12px;color:#94a3b8}
#pageContainer .cpa-table-hint{font-size:11px;color:#94a3b8;line-height:1.7;max-width:420px;text-align:right}
#pageContainer .cpa-table{min-width:1120px;font-size:12px}
#pageContainer .cpa-table th,#pageContainer .cpa-table td{height:48px;padding:7px 9px}
#pageContainer .cpa-table td{vertical-align:middle}
#pageContainer .cpa-table .num{text-align:right;font-variant-numeric:tabular-nums}
#pageContainer .cpa-table .center{text-align:center}
#pageContainer .cpa-table th.num{text-align:right}
#pageContainer .cpa-table th.center{text-align:center}
#pageContainer .cpa-table tbody tr:hover{background:#f4f8fc}
#pageContainer .cpa-org-cell{display:flex;flex-direction:column;gap:1px;line-height:1.45}
#pageContainer .cpa-org-cell strong{font-size:12.5px;font-weight:600;color:#1e293b;white-space:nowrap}
#pageContainer .cpa-org-cell span{font-size:11px;color:#94a3b8}
#pageContainer .cpa-ver{font-weight:700;color:#334155}
#pageContainer .cpa-latest{display:inline-block;margin-left:5px;padding:1px 6px;border-radius:999px;background:var(--primary-soft);color:var(--primary-strong);font-size:10px;font-weight:700;vertical-align:1px}
#pageContainer .cpa-table .cpa-tag{margin-left:5px;vertical-align:1px}
#pageContainer .cpa-total{font-weight:700;color:var(--primary-strong);font-size:13px}
#pageContainer .cpa-sub{display:block;font-size:11px;color:#94a3b8;font-weight:500}
#pageContainer .cpa-ops{display:flex;justify-content:center;gap:2px;white-space:nowrap}
#pageContainer .cpa-ops .btn{height:28px;padding:0 7px;border:0;background:transparent;color:var(--primary);font-size:12px}
#pageContainer .cpa-ops .btn:hover{background:var(--primary-soft);text-decoration:underline}
#pageContainer .cpa-ops .btn.cpa-op-primary{font-weight:700}
#pageContainer .cpa-mask{padding:20px;z-index:1300;background:rgba(15,23,42,.5)}
#pageContainer .cpa-dialog{width:min(760px,100%);max-height:92vh;border-radius:12px;box-shadow:0 24px 64px rgba(15,23,42,.32)}
#pageContainer .cpa-dialog.narrow{width:min(680px,100%)}
#pageContainer .cpa-dialog .cp-modal-head{padding:15px 22px;gap:12px}
#pageContainer .cpa-dialog .cp-modal-title{font-size:16px;font-weight:700;color:#1e293b}
#pageContainer .cpa-dialog .cp-close{width:30px;height:30px;border-radius:6px;font-size:20px}
#pageContainer .cpa-dialog .cp-close:hover{background:#f1f5f9;color:var(--danger)}
#pageContainer .cpa-dialog .cp-modal-body{padding:18px 22px;background:#f8fafc;color:var(--color-text-body);font-size:13px}
#pageContainer .cpa-dialog .cp-modal-foot{display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 22px;background:#fff}
#pageContainer .cpa-dialog .cp-modal-foot .btn{height:34px}
#pageContainer .cpa-detail{display:flex;flex-direction:column;gap:12px}
#pageContainer .cpa-detail-card{padding:16px 18px;background:#fff;border:1px solid var(--border);border-radius:10px;min-width:0}
#pageContainer .cpa-detail-card>h3{display:flex;align-items:center;gap:8px;margin:0 0 12px;font-size:13px;font-weight:700;color:#334155}
#pageContainer .cpa-detail-card>h3::before{content:"";width:3px;height:14px;border-radius:2px;background:var(--primary)}
#pageContainer .cpa-detail .cpa-callout{margin:0 0 12px}
#pageContainer .cpa-detail .cpa-score-row{padding:0 0 14px}
#pageContainer .cpa-detail .cpa-charts{padding:0}
#pageContainer .cpa-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 12px;margin:0}
#pageContainer .cpa-meta.two{grid-template-columns:repeat(2,minmax(0,1fr))}
#pageContainer .cpa-meta-item{min-width:0;padding:8px 10px;border:1px solid #e8edf3;border-radius:6px;background:#f8fafc}
#pageContainer .cpa-meta-item dt{margin:0 0 2px;font-size:11px;color:#94a3b8;line-height:1.5}
#pageContainer .cpa-meta-item dd{margin:0;font-size:12px;font-weight:600;color:#1e293b;line-height:1.55;overflow-wrap:anywhere}
#pageContainer .cpa-table-wrap{overflow:auto;max-width:100%}
#pageContainer .cpa-data{width:100%;border-collapse:collapse;font-size:12px}
#pageContainer .cpa-data th{padding:8px 10px;text-align:left;background:#f8fafc;color:#5b6673;font-weight:600;border-bottom:1px solid var(--border);white-space:nowrap}
#pageContainer .cpa-data td{padding:8px 10px;border-bottom:1px solid #eef2f7;color:#334155;vertical-align:top;line-height:1.65;overflow-wrap:anywhere}
#pageContainer .cpa-data tr:last-child td{border-bottom:0}
#pageContainer .cpa-data .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
#pageContainer .cpa-data th.num{text-align:right}
#pageContainer .cpa-data td:first-child,#pageContainer .cpa-data th:first-child{white-space:nowrap}
#pageContainer .cpa-formula-table td:nth-child(2),#pageContainer .cpa-formula-table td:nth-child(3),#pageContainer .cpa-formula-table td:nth-child(4),#pageContainer .cpa-formula-table th:nth-child(2),#pageContainer .cpa-formula-table th:nth-child(3),#pageContainer .cpa-formula-table th:nth-child(4){white-space:nowrap}
#pageContainer .cpa-data tr.is-self td{background:#f2f7fc;font-weight:600}
#pageContainer .cpa-data tr.is-bench td{background:#fdf8ef}
#pageContainer .cpa-data tr.is-self.is-bench td{background:#f2f7fc}
#pageContainer .cpa-data .cpa-cell-badge{white-space:nowrap}
#pageContainer .cpa-formula-table{min-width:820px}
#pageContainer .cpa-evidence-details summary{cursor:pointer;font-size:13px;font-weight:700;color:#334155;line-height:1.7}
#pageContainer .cpa-evidence-details[open] summary{margin-bottom:8px}
#pageContainer .cpa-evidence-group{margin-top:10px}
#pageContainer .cpa-evidence-group h4{margin:0 0 6px;font-size:12px;font-weight:600;color:#475569}
#pageContainer .cpa-foot-note{margin:8px 0 0;font-size:11px;color:#94a3b8;line-height:1.7}
#pageContainer .cpa-warn-line{margin:0 0 12px;padding:8px 11px;border-radius:6px;background:#fff8ea;border:1px solid #f2cf73;color:#6b4a00;font-size:12px;line-height:1.7}
#pageContainer .cpa-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}
#pageContainer .cpa-form-grid .full{grid-column:1/-1}
#pageContainer .cpa-mask .form-group{margin:0}
#pageContainer .cpa-mask .form-group label{display:block;margin-bottom:5px;font-size:12px;font-weight:600;color:#475569}
#pageContainer .cpa-mask .form-group label .required{color:var(--danger);margin-left:2px}
#pageContainer .cpa-field-hint{margin:4px 0 0;font-size:11px;color:#94a3b8;line-height:1.6}
#pageContainer .cpa-check{margin-top:14px;padding:12px 14px;border:1px solid;border-radius:8px;font-size:12px;line-height:1.75}
#pageContainer .cpa-check.ok{background:#eff8f0;border-color:#a5d6a7;color:#235c28}
#pageContainer .cpa-check.warn{background:#fff8ea;border-color:#f2cf73;color:#6b4a00}
#pageContainer .cpa-check-head{display:flex;align-items:center;gap:7px;font-weight:700;margin-bottom:5px}
#pageContainer .cpa-check-dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex:0 0 8px}
#pageContainer .cpa-check-stats{display:flex;flex-wrap:wrap;gap:3px 14px;margin-bottom:3px;font-size:11.5px;color:#475569}
#pageContainer .cpa-check-stats b{color:#334155;font-weight:700}
#pageContainer .cpa-checklist{margin:4px 0 6px;padding-left:19px}
#pageContainer .cpa-checklist li{margin-bottom:2px}
#pageContainer .cpa-source-links{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
#pageContainer .cpa-source-links .btn{height:28px;padding:0 10px;font-size:12px;background:#fff}
#pageContainer .cpa-form-note{margin:12px 0 0;padding:9px 12px;border:1px dashed #d6e0ea;border-radius:6px;background:#f8fafc;font-size:11.5px;line-height:1.75;color:#64748b}
#pageContainer .cpa-error{padding:10px 12px;border:1px solid var(--color-danger-border);border-radius:6px;background:var(--color-danger-bg);color:var(--color-danger-fg);font-size:12px;line-height:1.75;overflow-wrap:anywhere}
#pageContainer .cpa-error ul{margin:4px 0 0;padding-left:18px}
#pageContainer .cpa-error .cpa-source-links{margin-top:6px}
#pageContainer .cpa-error .cpa-source-links .btn{color:var(--color-danger-fg);border-color:var(--color-danger-border);background:#fff}
#pageContainer .cpa-form-error{margin-top:12px}
#pageContainer .cpa-mask [hidden]{display:none!important}
#pageContainer .cpa-detail .table-wrap,#pageContainer .cpa-panel .table-wrap{max-width:100%}
#pageContainer .cpa-page button:focus-visible,#pageContainer .cpa-page select:focus-visible,#pageContainer .cpa-mask button:focus-visible,#pageContainer .cpa-mask select:focus-visible,#pageContainer .cpa-mask textarea:focus-visible,#pageContainer .cpa-mask input:focus-visible,#pageContainer .cpa-mask summary:focus-visible,#pageContainer .cpa-mask .table-wrap:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
@media(max-width:1100px){
#pageContainer .cpa-score-row{grid-template-columns:minmax(0,1fr)}
#pageContainer .cpa-charts{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:860px){
#pageContainer .cpa-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
#pageContainer .cpa-meta{grid-template-columns:repeat(2,minmax(0,1fr))}
#pageContainer .cpa-table-hint{text-align:left}
#pageContainer .cpa-filters .form-group{flex:1 1 160px}
#pageContainer .cpa-query-actions{margin-left:0}
}
@media(max-width:640px){
#pageContainer .cpa-panel-head{padding:14px 16px}
#pageContainer .cpa-filters{padding:12px 16px}
#pageContainer .cpa-ready{padding:9px 16px 11px}
#pageContainer .cpa-score-row{padding:14px}
#pageContainer .cpa-dims{grid-template-columns:minmax(0,1fr)}
#pageContainer .cpa-charts{padding:0 14px 14px}
#pageContainer .cpa-current-foot{padding:11px 14px}
#pageContainer .cpa-mask{padding:10px}
#pageContainer .cpa-dialog{max-height:94vh;border-radius:10px}
#pageContainer .cpa-dialog .cp-modal-head{padding:12px 14px}
#pageContainer .cpa-dialog .cp-modal-body{padding:12px}
#pageContainer .cpa-dialog .cp-modal-foot{padding:10px 12px}
#pageContainer .cpa-detail-card{padding:13px 12px}
#pageContainer .cpa-detail .cpa-score-row{padding:0 0 12px}
#pageContainer .cpa-form-grid{grid-template-columns:minmax(0,1fr)}
#pageContainer .cpa-meta{grid-template-columns:repeat(2,minmax(0,1fr))}
#pageContainer .cpa-score-value{font-size:40px}
#pageContainer .cpa-page .btn,#pageContainer .cpa-mask .cp-modal-foot .btn{min-height:36px}
}
@media(max-width:400px){
#pageContainer .cpa-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
#pageContainer .cpa-rank-item{grid-template-columns:22px minmax(80px,1fr) minmax(42px,.8fr) 40px;gap:6px}
#pageContainer .cpa-meta{grid-template-columns:minmax(0,1fr)}
}
/* 简洁工作台布局 */
#pageContainer .cpa-page{gap:10px}
#pageContainer .cpa-hero{padding:0 2px}
#pageContainer .cpa-title{font-size:16px}
#pageContainer .cpa-desc{margin-top:2px;font-size:12px;max-width:none}
#pageContainer .cpa-panel-head{padding:12px 16px;align-items:center}
#pageContainer .cpa-panel-head h2{font-size:15px}
#pageContainer .cpa-panel-sub{margin-top:2px;font-size:11.5px}
#pageContainer .cpa-filters{padding:10px 16px 8px;gap:8px 10px}
#pageContainer .cpa-filters .form-group{flex:0 1 180px}
#pageContainer .cpa-filters .form-group label{margin-bottom:3px;font-size:11.5px}
#pageContainer .cpa-page select{height:34px}
#pageContainer .cpa-query-actions .btn{height:34px}
#pageContainer .cpa-ready{padding:6px 16px 8px;gap:4px 12px;font-size:11.5px;line-height:1.65}
#pageContainer .cpa-gaps{padding:0 16px 8px!important}
#pageContainer .cpa-ready-links{gap:8px}
#pageContainer .cpa-link{font-size:11.5px}
#pageContainer .cpa-org-title{font-size:15.5px;gap:6px}
#pageContainer .cpa-period-chip{height:21px;padding:0 8px;font-size:11px}
#pageContainer .cpa-head-actions{gap:6px}
#pageContainer .cpa-head-actions .btn{height:32px;padding:0 10px;font-size:12px}
#pageContainer .cpa-current-body{padding:0}
#pageContainer .cpa-score-strip{display:flex;align-items:stretch;flex-wrap:wrap;gap:12px 16px;padding:12px 16px}
#pageContainer .cpa-score-main{flex:0 0 150px;display:flex;flex-wrap:wrap;align-items:baseline;align-content:center;gap:2px 4px;padding:8px 12px;border:1px solid #d8e3ee;border-radius:8px;background:#f7fafc;min-width:0}
#pageContainer .cpa-score-main .cpa-score-label{flex:1 0 100%;font-size:11.5px;font-weight:600;color:#64748b}
#pageContainer .cpa-score-num{font-size:32px;font-weight:800;line-height:1.1;color:var(--primary-strong);font-variant-numeric:tabular-nums}
#pageContainer .cpa-score-main .cpa-score-unit{margin-left:2px;font-size:11px;font-weight:500;color:#94a3b8}
#pageContainer .cpa-facts{flex:1 1 480px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 18px;margin:0;min-width:0}
#pageContainer .cpa-facts>div{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12px;line-height:1.7}
#pageContainer .cpa-facts dt{flex:0 0 74px;color:#7c899b}
#pageContainer .cpa-facts dd{margin:0;color:#1e293b;font-weight:600;overflow-wrap:anywhere}
#pageContainer .cpa-current .cpa-callout{margin:0 16px 12px;padding:8px 11px;border-radius:6px;font-size:11.5px;line-height:1.65}
#pageContainer .cpa-old-note{margin:0 16px 10px;padding:7px 10px;border:1px dashed #d6e0ea;border-radius:6px;background:#f8fafc;font-size:11.5px;line-height:1.65;color:#64748b}
#pageContainer .cpa-empty-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:16px}
#pageContainer .cpa-empty-row h2{margin:0;font-size:14px;color:#334155}
#pageContainer .cpa-empty-row p{margin:3px 0 0;font-size:12px;line-height:1.65;color:#7c899b}
#pageContainer .cpa-empty-card{padding:24px 16px}
#pageContainer .cpa-empty-art{display:none}
#pageContainer .cpa-period-body{padding:12px 16px}
#pageContainer .cpa-counts{margin-left:4px;font-size:11.5px;font-weight:500;color:#64748b}
#pageContainer .cpa-table{min-width:0;width:100%;font-size:12px}
#pageContainer .cpa-table th,#pageContainer .cpa-table td{height:40px;padding:6px 8px}
#pageContainer .cpa-table .cpa-total{font-weight:700;color:#1e293b}
#pageContainer .cpa-period-cell{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
#pageContainer .cpa-fold{border:1px solid var(--border);border-radius:8px;background:#fff;overflow:hidden}
#pageContainer .cpa-fold>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 13px;background:#fbfcfe;font-size:12.5px;font-weight:700;color:#334155;cursor:pointer;list-style:none}
#pageContainer .cpa-fold>summary::-webkit-details-marker{display:none}
#pageContainer .cpa-fold>summary::after{content:"展开";flex:0 0 auto;font-size:11px;font-weight:600;color:var(--primary)}
#pageContainer .cpa-fold[open]>summary::after{content:"收起"}
#pageContainer .cpa-fold-body{padding:0 13px 12px}
#pageContainer .cpa-fold-body>.cpa-detail-card{padding:8px 0 0;border:0;border-radius:0;background:transparent}
#pageContainer .cpa-fold-body>.cpa-detail-card>h3{display:none}
/* 机构评估列表 */
#pageContainer .cpa-org-list{display:flex;flex-direction:column}
#pageContainer .cpa-org-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 18px;width:100%;box-sizing:border-box;padding:11px 16px;border:0;border-bottom:1px solid #eef2f7;background:#fff;text-align:left;cursor:default;font:inherit;color:inherit}
#pageContainer .cpa-org-row:last-child{border-bottom:0}
#pageContainer .cpa-org-row:hover{background:#f8fbff}
#pageContainer .cpa-org-row-empty{cursor:pointer;justify-content:flex-start}
#pageContainer .cpa-org-row-empty:hover{background:#f4f8fc}
#pageContainer .cpa-org-row-name{flex:1 1 190px;min-width:0;display:flex;align-items:center;flex-wrap:wrap;gap:5px 7px}
#pageContainer .cpa-org-row-name strong{flex:1 0 100%;font-size:13.5px;font-weight:700;color:#1e293b;line-height:1.5}
#pageContainer .cpa-org-row-name>span{font-size:11.5px;color:#94a3b8;line-height:1.5}
#pageContainer .cpa-org-row-name .cpa-ver{color:#64748b;font-weight:600}
#pageContainer .cpa-org-scores{flex:2 1 440px;min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 14px}
#pageContainer .cpa-org-cell2{display:flex;flex-direction:column;gap:1px;min-width:0}
#pageContainer .cpa-org-cell2>span{font-size:11px;color:#94a3b8;line-height:1.5}
#pageContainer .cpa-org-cell2 strong{font-size:13px;font-weight:700;color:#1e293b;line-height:1.55;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#pageContainer .cpa-org-cell2 em{font-style:normal;font-size:10.5px;color:#94a3b8;line-height:1.5}
#pageContainer .cpa-org-ops{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
#pageContainer .cpa-org-ops .btn{height:28px;padding:0 9px;font-size:11.5px}
#pageContainer .cpa-org-row-state{flex:1 1 auto;font-size:12.5px;font-weight:600;color:#64748b}
#pageContainer .cpa-org-row-state.cpa-muted{font-size:11.5px;color:#7c899b;line-height:1.6}
#pageContainer .cpa-org-row-empty .cpa-org-row-state{flex:1 1 200px;color:#94a3b8}
#pageContainer .cpa-org-row-go{flex:0 0 auto;font-size:12px;font-weight:600;color:var(--primary)}
#pageContainer .cp-page .filter-toolbar{margin-bottom:14px}
#pageContainer .cpa-filterbar .form-group{flex:0 0 180px}
#pageContainer .cpa-filterbar .filter-actions{margin-left:auto}
#pageContainer .cpa-count-line{margin-bottom:8px;font-size:13px;color:#667085}
#pageContainer .cpa-page .cp-table-wrap{overflow:auto;max-width:100%}
#pageContainer .cpa-page .cp-table{width:100%;min-width:1040px;border-collapse:collapse}
#pageContainer .cpa-page .cp-table th{height:40px;padding:0 11px;text-align:left;background:#f8fafc;color:#5b6673;font-size:12px;font-weight:600;border-bottom:1px solid var(--border);white-space:nowrap;vertical-align:middle}
#pageContainer .cpa-page .cp-table td{padding:8px 11px;border-bottom:1px solid var(--border);color:#334155;font-size:13px;vertical-align:middle}
#pageContainer .cpa-page .cp-table tbody tr:hover{background:#f5f9ff}
#pageContainer .cpa-page .cp-table th.ops,#pageContainer .cpa-page .cp-table td.ops{text-align:center;white-space:nowrap}
#pageContainer .cpa-page .cp-table .cpa-org-name{font-weight:600;color:#1e293b;white-space:nowrap}
#pageContainer .cpa-page .cp-table .cpa-org-code{margin-top:1px;font-size:11.5px;color:#94a3b8}
#pageContainer .cpa-page .cp-table .cpa-total{font-weight:700;color:#1e293b}
#pageContainer .cpa-page .cp-table .cpa-tag{margin-left:6px}
#pageContainer .cpa-page .cp-empty{padding:28px 16px;text-align:center;font-size:13px;color:#94a3b8}
@media(max-width:640px){
#pageContainer .cpa-panel-head{padding:10px 12px}
#pageContainer .cpa-filters{padding:10px 12px 8px}
#pageContainer .cpa-ready{padding:6px 12px 8px}
#pageContainer .cpa-gaps{padding:0 12px 8px!important}
#pageContainer .cpa-score-strip{padding:10px 12px;gap:8px}
#pageContainer .cpa-score-main{flex:1 1 100%}
#pageContainer .cpa-facts{grid-template-columns:minmax(0,1fr);flex-basis:100%}
#pageContainer .cpa-current .cpa-callout{margin:0 12px 10px}
#pageContainer .cpa-old-note{margin:0 12px 8px}
#pageContainer .cpa-head-actions .btn{min-height:32px}
#pageContainer .cpa-table{min-width:620px}
#pageContainer .cpa-org-row{padding:10px 12px;gap:8px 10px}
#pageContainer .cpa-org-row-name{flex:1 1 100%}
#pageContainer .cpa-org-scores{flex:1 1 100%;gap:6px 10px}
#pageContainer .cpa-org-row-empty .cpa-org-row-state{flex:1 1 100%}
#pageContainer .cpa-filterbar .form-group{flex:1 1 100%}
#pageContainer .cpa-filterbar .filter-actions{margin-left:0}
}
`;
    document.head.appendChild(s);
  }
  /* ── 通用呈现组件 ─────────────────────────────────────────────────── */
  function HtmlCell(html) { this.html = html; }
  var NUMERIC = /^(权重|维度得分|加权得分|归一化系数|归一化值|计分贡献|总评分|技术能力|医疗质量|收治难度|同周期排名|排名|实际值|参考基准|分值)$/;
  function dataTable(headers, rows, cls, label) {
    var head = headers.map(function (h) { return '<th' + (NUMERIC.test(h) ? ' class="num"' : '') + '>' + esc(h) + '</th>'; }).join('');
    var body = rows.length ? rows.map(function (r) {
      return '<tr>' + r.map(function (v, i) {
        var cell = v instanceof HtmlCell ? v.html : esc(text(v));
        return '<td' + (NUMERIC.test(headers[i]) ? ' class="num"' : '') + '>' + cell + '</td>';
      }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + headers.length + '" class="cpa-empty-inline">暂无记录</td></tr>';
    return '<div class="table-wrap" tabindex="0" aria-label="' + esc(label || '明细') + '"><table class="cpa-data ' + (cls || '') + '"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function metaGrid(items, cls) {
    return '<dl class="cpa-meta' + (cls ? ' ' + cls : '') + '">' + items.map(function (p) {
      return '<div class="cpa-meta-item"><dt>' + esc(p[0]) + '</dt><dd>' + (p[1] instanceof HtmlCell ? p[1].html : esc(text(p[1]))) + '</dd></div>';
    }).join('') + '</dl>';
  }
  function chartData(r) {
    var snap = r.snapshot || {}, peers = (snap.peers || []).slice();
    peers.sort(function (a, b) {
      return (Number(b.total) || 0) - (Number(a.total) || 0) || String(a.orgCode || '').localeCompare(String(b.orgCode || ''));
    });
    var bench = null;
    for (var i = 0; i < peers.length; i++) if (peers[i].orgCode === r.benchmarkOrg) { bench = peers[i]; break; }
    if (!bench && peers.length) bench = peers[0];
    return {
      self: { orgCode: r.orgCode, orgName: r.orgName || orgNameOf(r.orgCode), total: r.totalScore, dimensions: r.dimensions || {} },
      bench: bench ? { orgCode: bench.orgCode, orgName: bench.orgName || orgNameOf(bench.orgCode), total: bench.total, dimensions: bench.dimensions || {} } : null,
      peers: peers, benchmarkOrg: r.benchmarkOrg || (bench && bench.orgCode) || '',
      rank: r.rank, rankTotal: r.rankTotal
    };
  }
  /* ── 页面区块 ─────────────────────────────────────────────────────── */
  function noticeHtml() {
    if (!state.notice) return '';
    return '<div class="cpa-notice ' + (state.notice.error ? 'is-error' : 'is-ok') + '" role="' + (state.notice.error ? 'alert' : 'status') + '"><span>' + esc(state.notice.text) + '</span>' +
      '<button type="button" class="cpa-notice-close" data-cpa="dismiss" aria-label="关闭提示">×</button></div>';
  }
  function filterPanel(o) {
    var q = state.filters;
    return '<div class="filter-toolbar cpa-filterbar">' +
        '<div class="form-group"><label for="cpa-filter-org">机构名称</label><select id="cpa-filter-org" data-cpa-range name="orgCode">' + selectHtml(orgItems(o), q.orgCode, '全部机构') + '</select></div>' +
        '<div class="form-group"><label for="cpa-filter-period">统计周期</label><select id="cpa-filter-period" data-cpa-range name="period">' + selectHtml(periodItems(o), q.period, '全部周期') + '</select></div>' +
        '<div class="filter-actions">' +
          button('reset', '重置', 'btn-ghost btn-sm') + button('generate', '生成评估报告', 'btn-primary btn-sm cpa-generate') +
        '</div>' +
      '</div>';
  }
  function reportTable(reports) {
    var rows = reports.map(function (r) {
      var ops = button('detail', '详情', 'btn-ghost btn-xs', r.reportId) + button('export', '导出 Word', 'btn-ghost btn-xs', r.reportId) + button('export-pdf', '导出 PDF', 'btn-ghost btn-xs', r.reportId);
      var bench = r.benchmarkOrg ? orgNameOf(r.benchmarkOrg) : '—';
      return '<tr data-cpa-report="' + esc(r.reportId) + '">' +
        '<td class="txt"><div class="cpa-org-name">' + esc(r.orgName || orgNameOf(r.orgCode)) + '</div><div class="cpa-org-code">' + esc(r.orgCode) + '</div></td>' +
        '<td class="txt cp-nowrap">' + esc(r.period) + '</td>' +
        '<td class="num cpa-total">' + number(r.totalScore) + '</td>' +
        '<td class="num">' + (r.rank == null ? '—' : esc(r.rank) + ' / ' + esc(r.rankTotal)) + '</td>' +
        '<td class="txt cp-nowrap">' + esc(bench) + '</td>' +
        '<td class="txt cp-nowrap">' + esc(time(r.generatedAt)) + '</td>' +
        '<td class="ops"><div class="cpa-ops">' + ops + '</div></td>' +
      '</tr>';
    }).join('');
    var head = '<thead><tr><th class="txt">机构名称</th><th class="txt">统计周期</th><th class="num">总评分</th><th class="num">同周期排名</th><th class="txt">对标标杆机构</th><th class="txt">生成时间</th><th class="ops">操作</th></tr></thead>';
    return '<div class="cp-table-wrap" tabindex="0" aria-label="评估报告列表"><table class="cp-table cpa-table" aria-label="评估报告列表">' + head + '<tbody>' +
      (rows || '<tr><td colspan="7"><div class="cp-empty">暂无符合条件的评估报告，请调整筛选条件或点击「生成评估报告」</div></td></tr>') +
    '</tbody></table></div>';
  }
  function render() {
    try {
      var o = options();
      ensureSelection(o);
      var q = state.filters;
      var list = listReports({ orgCode: q.orgCode, period: q.period });
      return '<div class="cpa-page">' + noticeHtml() + filterPanel(o) +
        '<div class="panel"><div class="panel-body">' +
          '<div class="cpa-count-line">共 ' + list.length + ' 条记录</div>' +
          reportTable(list) +
        '</div></div></div>';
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
  /* ── 详情内容 ─────────────────────────────────────────────────────── */
  function comparisonChart(r) {
    var cd = chartData(r), dims = cd.self.dimensions || {}, bdims = (cd.bench && cd.bench.dimensions) || {};
    var defs = [['tech', '技术能力'], ['quality', '医疗质量'], ['complexity', '收治难度']];
    var rows = defs.map(function (d, i) {
      var value = Math.max(0, Math.min(100, Number(dims[d[0]]) || 0));
      var bench = cd.bench ? Math.max(0, Math.min(100, Number(bdims[d[0]]) || 0)) : null;
      var y = 42 + i * 48;
      return '<text x="76" y="' + (y + 17) + '" class="cpa-compare-label">' + d[1] + '</text>' +
        '<rect x="132" y="' + y + '" width="300" height="12" rx="3" class="cpa-compare-track"/>' +
        '<rect x="132" y="' + y + '" width="' + (value * 3).toFixed(1) + '" height="12" rx="3" class="cpa-compare-self"/>' +
        (bench == null ? '' : '<rect x="132" y="' + (y + 16) + '" width="300" height="12" rx="3" class="cpa-compare-track"/>' +
          '<rect x="132" y="' + (y + 16) + '" width="' + (bench * 3).toFixed(1) + '" height="12" rx="3" class="cpa-compare-bench"/>') +
        '<text x="442" y="' + (y + 10) + '" class="cpa-compare-value">' + number(dims[d[0]]) + '</text>' +
        (bench == null ? '' : '<text x="492" y="' + (y + 26) + '" class="cpa-compare-value">' + number(bdims[d[0]]) + '</text>');
    }).join('');
    var aria = '本机构与标杆维度得分对比';
    return '<div class="cpa-compare"><div class="cpa-legend cpa-compare-legend">' +
      '<span><i class="cpa-swatch self"></i>本机构</span>' +
      (cd.bench ? '<span><i class="cpa-swatch bench"></i>标杆 ' + esc(cd.bench.orgName || cd.bench.orgCode) + '</span>' : '') +
      '</div>' +
      (cd.bench ? '<svg class="cpa-compare-chart" viewBox="0 0 540 194" role="img" aria-label="' + esc(aria) + '">' + rows + '</svg>' :
        '<div class="cpa-empty-mini">暂无同周期标杆机构可供对比</div>') +
      '</div>';
  }
  function scoringDetail(r) {
    var html = '<section class="cpa-detail-card"><h3>报告信息</h3>' + metaGrid([
      ['机构', r.orgName || orgNameOf(r.orgCode)],
      ['统计周期', r.period],
      ['总评分', number(r.totalScore) + ' / 100'],
      ['同周期排名', r.rank == null ? '—' : '第 ' + r.rank + ' 名 / 共 ' + r.rankTotal + ' 家'],
      ['对标标杆机构', r.benchmarkOrg ? orgNameOf(r.benchmarkOrg) + ' · ' + number(r.benchmarkScore) + ' 分' : '—'],
      ['生成时间', time(r.generatedAt)]
    ], 'two') + '</section>';
    var cd = chartData(r), bdims = (cd.bench && cd.bench.dimensions) || {}, dims = r.dimensions || {};
    html += '<section class="cpa-detail-card"><h3>各维度得分</h3>' +
      dataTable(['维度', '本机构得分', '标杆得分'], [
        ['技术能力', number(dims.tech), cd.bench ? number(bdims.tech) : '—'],
        ['医疗质量', number(dims.quality), cd.bench ? number(bdims.quality) : '—'],
        ['收治难度', number(dims.complexity), cd.bench ? number(bdims.complexity) : '—']
      ], '', '维度得分') + '</section>';
    html += '<section class="cpa-detail-card"><h3>对比图表</h3>' + comparisonChart(r) + '</section>';
    return html;
  }
  function details(r) {
    return '<div class="cpa-detail">' + scoringDetail(r) + '</div>';
  }
  /* ── 业务动作 ─────────────────────────────────────────────────────── */
  function generateReport(orgCode, period) {
    try { return data().A4.generate(orgCode, period); } catch (e) { return fail(e); }
  }
  function remember(el) {
    lastTrigger = el ? { action: el.getAttribute('data-cpa'), id: el.getAttribute('data-report') || '' } : null;
  }
  function openGenerate(el) {
    try {
      var o = options();
      var seedOrg = el && el.getAttribute && el.getAttribute('data-org');
      var seedPeriod = el && el.getAttribute && el.getAttribute('data-period');
      var org = seedOrg || state.filters.orgCode || (o.orgs[0] && o.orgs[0].orgCode) || '';
      var period = seedPeriod || state.filters.period || o.periods[0] || '';
      state.modal = { type: 'generate', form: { orgCode: org, period: period } };
      refresh();
    } catch (e) { toast(e.message, true); }
  }
  function openDetail(id) {
    try {
      if (!data().A4.getReport(id)) { toast('报告不存在。', true); return; }
      state.modal = { type: 'detail', id: id };
      refresh();
    } catch (e) { toast(e.message, true); }
  }
  function closeModal(restore) {
    state.modal = null;
    document.querySelectorAll('#pageContainer .cpa-mask').forEach(function (m) { m.remove(); });
    if (restore !== false) {
      state.resumeId = ''; state.resumeForm = null;
      var choices = document.querySelectorAll('#pageContainer [data-cpa]'), focusEl = null;
      Array.prototype.some.call(choices, function (el) {
        if (lastTrigger && el.getAttribute('data-cpa') === lastTrigger.action && (el.getAttribute('data-report') || '') === lastTrigger.id) { focusEl = el; return true; }
        return false;
      });
      focusEl = focusEl || document.querySelector('#pageContainer [data-cpa="generate"]');
      if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
    }
  }
  function focusModal() {
    var dialog = document.querySelector('#pageContainer .cpa-dialog');
    if (!dialog || typeof dialog.focus !== 'function') return;
    var m = state.modal || {}, target = null;
    if (m.type === 'generate') target = dialog.querySelector('.cp-modal-body select:not([disabled])');
    if (target && typeof target.focus === 'function') { target.focus(); return; }
    dialog.focus();
  }
  function showError(res, correction) {
    var box = document.getElementById('cpa-form-error');
    if (!box) { toast(res.error || (res.missing && res.missing[0]) || '操作失败。', true); return; }
    var messages = res.missing && res.missing.length ? res.missing : [res.error || '操作失败。'];
    box.hidden = false;
    box.innerHTML = messages.length === 1 ? esc(messages[0]) : '<ul>' + messages.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (correction) box.innerHTML += evidenceLinks(messages.some(function (s) { return /基线|技术ID/.test(s); }));
  }
  function values(form) {
    var result = {};
    if (!form || !form.querySelectorAll) return result;
    form.querySelectorAll('[name]').forEach(function (el) {
      if (el.type === 'radio' || el.type === 'checkbox') {
        if (el.checked) result[el.name] = el.value;
        else if (!(el.name in result)) result[el.name] = '';
      } else {
        result[el.name] = el.value;
      }
    });
    return result;
  }
  function completed(report, message) {
    state.filters.orgCode = report.orgCode;
    state.filters.period = report.period;
    saveScope();
    state.modal = null; state.resumeId = ''; state.resumeForm = null;
    setNotice(message || '');
    refresh();
    try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e) {}
  }
  function goEvidence(kind) {
    var m = state.modal;
    var report = m && m.id ? data().A4.getReport(m.id) : null;
    var live = m && m.type === 'generate' ? values(document.getElementById('cpa-generation')) : {};
    var form = Object.assign({}, (m && m.form) || {}, live);
    var orgCode = report ? report.orgCode : (form.orgCode || state.filters.orgCode || '');
    var period = report ? report.period : (form.period || state.filters.period || '');
    var targets = { catalog: 'cap-catalog', tech: 'cap-records', quality: 'cap-quality', complex: 'cap-complex' };
    var target = targets[kind] || 'cap-catalog';
    state.resumeId = report ? report.reportId : '';
    state.resumeForm = (m && m.type === 'generate') ? { orgCode: orgCode || '', period: period || '' } : null;
    closeModal(false);
    try { history.replaceState(null, '', '#' + target); } catch (e) {}
    if (typeof window.navigateTo === 'function') window.navigateTo(target);
    else if (typeof window.renderPage === 'function') window.renderPage(target);
  }
  function downloadReport(id) {
    try {
      var result = data().A4.exportDoc(id, { omitAudit: true });
      if (!result.ok) { toast(result.error, true); return result; }
      var blob = new Blob([result.html], { type: 'application/msword;charset=utf-8' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = result.filename; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1000);
      setNotice('已导出 Word：' + result.filename);
      toast('已导出：' + result.filename);
      if (!state.modal) refresh();
      return result;
    } catch (e) { toast('导出失败：' + e.message, true); return fail(e); }
  }
  function printDocHtml(html) {
    var style = `<style>
@page{size:A4;margin:14mm 12mm}
html,body{margin:0;padding:0;background:#fff}
body{font-family:"Songti SC","SimSun",serif;font-size:11pt;line-height:1.75;color:#1f2937}
h2{font-size:18pt;text-align:center;margin:0 0 10pt;color:#111}
h3{font-size:13pt;margin:16pt 0 6pt;padding-bottom:3pt;border-bottom:1px solid #cbd5e1;color:#1f3a5f}
h4{font-size:11.5pt;margin:12pt 0 5pt;color:#334155}
p{margin:4pt 0}
table{border-collapse:collapse;width:100%;margin:6pt 0 10pt;font-size:9.5pt}
th,td{border:1px solid #94a3b8;padding:4pt 6pt;text-align:left;vertical-align:top;word-break:break-word}
th{background:#eef2f7}
tr{page-break-inside:avoid}
</style>`;
    if (html.indexOf('</head>') >= 0) return html.replace('</head>', style + '</head>');
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' + style + '</head><body>' + html + '</body></html>';
  }
  function downloadPdf(id) {
    try {
      var r = data().A4.getReport(id);
      if (!r) { toast('报告不存在。', true); return { ok: false, error: '报告不存在。' }; }
      var result = data().A4.exportDoc(id, { omitAudit: true });
      if (!result.ok) { toast(result.error, true); return result; }
      var html = printDocHtml(result.html);
      if (typeof window.open !== 'function') return { ok: false, error: '当前环境不支持打开打印预览' };
      var w = window.open('', '_blank');
      if (!w) { toast('浏览器拦截了弹窗，请允许弹窗后重试。', true); return { ok: false, error: '浏览器拦截了弹窗' }; }
      w.document.write(html);
      w.document.close();
      try { if (typeof w.focus === 'function') w.focus(); } catch (e) {}
      setTimeout(function () { try { if (typeof w.print === 'function') w.print(); } catch (e) {} }, 320);
      setNotice('已打开打印预览，可选择「另存为 PDF」：' + r.orgCode + ' / ' + r.period + ' / ' + r.version);
      toast('已打开 PDF 打印预览');
      if (!state.modal) refresh();
      return { ok: true, html: html, filename: '专科能力综合评分与对标报告_' + r.orgCode + '_' + r.period + '_' + r.version + '.pdf' };
    } catch (e) { toast('导出 PDF 失败：' + e.message, true); return fail(e); }
  }

  /* ── 弹窗 ─────────────────────────────────────────────────────────── */
  function renderModal() {
    var m = state.modal, title = '评估报告', body = '', foot = '', narrow = m.type !== 'detail';
    var r = m.id ? data().A4.getReport(m.id) : null;
    if (m.id && !r) {
      title = '评估报告'; narrow = true;
      body = '<div class="cpa-error" role="alert">报告不存在或已被删除。</div>';
      foot = button('close', '关闭');
    } else if (m.type === 'detail') {
      title = '评估报告详情';
      body = details(r);
      foot = button('close', '关闭') + button('export', '导出 Word', 'btn-ghost', r.reportId) + button('export-pdf', '导出 PDF', 'btn-ghost', r.reportId);
    } else if (m.type === 'generate') {
      title = '生成评估报告';
      body = '<form id="cpa-generation" data-cpa-form="generate" novalidate>';
      var f = m.form || {}, o = options();
      body += '<div class="cpa-form-grid">' +
        '<div class="form-group"><label for="cpa-gen-org">评估机构 <span class="required">*</span></label><select required id="cpa-gen-org" data-cpa-field="orgCode" name="orgCode">' + selectHtml(orgItems(o), f.orgCode, '请选择机构') + '</select></div>' +
        '<div class="form-group"><label for="cpa-gen-period">统计周期 <span class="required">*</span></label><select required id="cpa-gen-period" data-cpa-field="period" name="period">' + selectHtml(periodItems(o), f.period, '请选择周期') + '</select></div>' +
      '</div>';
      body += '<div id="cpa-form-error" class="cpa-error cpa-form-error" role="alert" hidden></div>';
      body += '</form>';
      foot = button('close', '取消') + '<button type="submit" form="cpa-generation" class="btn btn-primary">生成报告</button>';
    }
    return '<div class="cp-modal-mask cpa-mask" data-cpa="mask"><div class="cp-modal cpa-dialog' + (narrow ? ' narrow' : '') + '" role="dialog" aria-modal="true" aria-labelledby="cpa-modal-title" tabindex="-1">' +
      '<div class="cp-modal-head"><h2 class="cp-modal-title" id="cpa-modal-title">' + esc(title) + '</h2>' + button('close', '×', 'cp-close', '', ' aria-label="关闭弹窗"') + '</div>' +
      '<div class="cp-modal-body">' + body + '</div><div class="cp-modal-foot">' + foot + '</div></div></div>';
  }
  /* ── 交互与事件 ───────────────────────────────────────────────────── */
  function readFilterDom() {
    var f = { orgCode: state.filters.orgCode, period: state.filters.period };
    var org = document.getElementById('cpa-filter-org'), period = document.getElementById('cpa-filter-period');
    if (org) f.orgCode = org.value;
    if (period) f.period = period.value;
    return f;
  }
  function resetFilters() {
    state.filters = { orgCode: null, period: null };
    try { ensureSelection(options()); } catch (e) {}
    saveScope();
    state.notice = null;
    refresh();
  }
  function fieldChanged(ev) {
    var el = ev.target, key = el && el.getAttribute && el.getAttribute('data-cpa-field');
    if (!key || !state.modal) return;
    state.modal.form = state.modal.form || {};
    state.modal.form[key] = el.value;
    var error = document.getElementById('cpa-form-error');
    if (error) error.hidden = true;
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-cpa]') : null;
    if (!el || !document.querySelector('#pageContainer .cpa-page')) return;
    var action = el.getAttribute('data-cpa'), id = el.getAttribute('data-report');
    if (action === 'mask' && ev.target !== el) return;
    ev.preventDefault();
    if (action === 'generate' || action === 'detail') remember(el);
    if (action === 'generate') openGenerate(el);
    else if (action === 'detail') openDetail(id);
    else if (action === 'export') downloadReport(id);
    else if (action === 'export-pdf') downloadPdf(id);
    else if (action === 'evidence') goEvidence(el.getAttribute('data-kind'));
    else if (action === 'pick-org') {
      state.filters.orgCode = el.getAttribute('data-org') || '';
      if (!state.filters.period) { try { state.filters.period = options().periods[0] || ''; } catch (e) {} }
      state.notice = null;
      saveScope();
      refresh();
      try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e) {}
    } else if (action === 'query') {
      state.filters = readFilterDom();
      saveScope();
      state.notice = null;
      refresh();
    } else if (action === 'reset') resetFilters();
    else if (action === 'dismiss') { state.notice = null; refresh(); }
    else if (action === 'close' || action === 'mask') closeModal();
  });
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute || el.getAttribute('data-cpa-range') === null) return;
    var key = el.getAttribute('name');
    if (key !== 'orgCode' && key !== 'period') return;
    state.filters[key] = el.value;
    state.notice = null;
    saveScope();
    refresh();
  });
  document.addEventListener('change', fieldChanged);
  document.addEventListener('input', fieldChanged);
  document.addEventListener('submit', function (ev) {
    var form = ev.target, type = form && form.getAttribute && form.getAttribute('data-cpa-form');
    if (!type) return;
    ev.preventDefault();
    if (!state.modal) return;
    var f = values(form);
    var submit = document.querySelector('#pageContainer button[form="' + form.id + '"]');
    if (submit) submit.disabled = true;
    try {
      if (type === 'generate') {
        var res = generateReport(f.orgCode || '', f.period || '', '');
        if (!res.ok) { showError(res, true); return; }
        completed(res.report, '报告已生成，可查看或导出。');
      }
    } catch (e) { showError(fail(e), false); }
    finally { if (submit) submit.disabled = false; }
  });
  document.addEventListener('keydown', function (ev) {
    var dialog = document.querySelector('#pageContainer .cpa-dialog');
    if (!state.modal || !dialog) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeModal(); return; }
    if (ev.key !== 'Tab') return;
    var focusable = Array.prototype.filter.call(
      dialog.querySelectorAll('button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), summary, [tabindex="0"]'),
      function (n) { return n.offsetParent !== null; }
    );
    if (!focusable.length) { ev.preventDefault(); dialog.focus(); return; }
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  /* ── 路由接管 ─────────────────────────────────────────────────────── */
  var baseRender = typeof window.renderPage === 'function' ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === ROUTE) {
      var entering = !document.querySelector('#pageContainer .cpa-page');
      if (entering) {
        state.modal = null;
        if (state.resumeForm) {
          var rf = state.resumeForm;
          state.modal = { type: 'generate', form: { orgCode: rf.orgCode || '', period: rf.period || '' } };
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
    listReports: listReports, generateReport: generateReport, checkFor: checkFor,
    openGenerate: openGenerate, openDetail: openDetail,
    closeModal: closeModal,
    downloadReport: downloadReport, downloadPdf: downloadPdf
  };
})();
