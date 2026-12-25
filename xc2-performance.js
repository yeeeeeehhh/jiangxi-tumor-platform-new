/* ============================================================================
 * xc2-performance.js — 筛查中心2 · 筛查绩效统计分析
 *
 * 参考「数据中心 ▸ 综合部位数据分析」的白底报告式布局：
 *   · 顶部筛选区（问卷评估机构 / 参与评估癌种 / 评估结果 / 筛查进度）
 *   · 主结果卡：默认展示「地区 × 问卷评估机构」绩效明细表
 *   · 次级视图：绩效指标时间趋势
 *   · 结果字段取值口径：4 个结果字段 16 个约定取值及当前记录数
 * 仅使用对接清单业务字段做观察性统计，不新增清单外字段或外部参考阈值。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, ENUMS = XC2.DOCKING_ENUMS, CODE = XC2.ENUM_CODE;
  var RESULT_FIELDS = ['lungResult', 'colonoscopyResult', 'colorectalPathology'];
  var CITY_NAMES = ['南昌市', '景德镇市', '萍乡市', '九江市', '新余市', '鹰潭市', '赣州市', '吉安市', '宜春市', '抚州市', '上饶市'];
  var VIEWS = [
    { key: 'detail', label: '绩效明细' },
    { key: 'trend', label: '时间趋势' }
  ];
  var DETAIL_KEYS = { idx: 1, period: 1, region: 1, org: 1, total: 1, high: 1, highRate: 1, screened: 1, completion: 1, pos: 1, posRate: 1, referred: 1, refRate: 1 };

  /* 仅本页使用的样式，统一 pf- 前缀，不覆盖公共类 */
  var CSS = [
    '.pf-page{display:flex;flex-direction:column;gap:14px}',
    /* 顶部口径切换 */
    '.pf-section-tabs{display:inline-flex;align-items:center;gap:2px;padding:3px;background:#eef3f9;border:1px solid #dfe7f1;border-radius:7px}',
    '.pf-section-tab{height:28px;padding:0 12px;border:0;border-radius:5px;background:transparent;color:#5c6570;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap}',
    '.pf-section-tab:hover{color:#165dff}',
    '.pf-section-tab.active{background:#fff;color:#165dff;font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.08)}',
    '.pf-section-tab:focus-visible,.pf-viewtab:focus-visible,.pf-seg-btn:focus-visible,.pf-note-btn:focus-visible{outline:2px solid #165dff;outline-offset:1px}',
    /* 筛选区 */
    '.pf-filter-compact{padding:11px 14px;margin-bottom:0;background:#fff;gap:8px 10px;align-items:flex-end}',
    '.pf-filter-compact .form-group{flex:1 1 76px;width:auto;max-width:136px;gap:4px;min-width:0}',
    '.pf-filter-compact .form-group label{font-size:12px;color:#64748b;line-height:1.2}',
    '.pf-filter-compact .form-group select{height:32px;font-size:12.5px;padding:0 8px}',
    '.pf-filter-compact .form-group select:disabled{background:#f5f7fa;color:#a3a9b3;cursor:not-allowed}',
    '.pf-filter-compact .xc2-clear-filter{height:32px;flex:0 0 auto}',
    '.pf-filter-compact .pf-casc-group{position:relative;flex:1.35 1 132px;max-width:185px}',
    '.pf-filter-compact .pf-casc-group .region-cascader-input{height:32px;font-size:12.5px;padding:0 32px 0 8px;border-color:#d9dee5;color:#1f2329}',
    '.pf-filter-compact .pf-casc-group .region-cascader-input.placeholder{color:#9aa8b8}',
    '.pf-filter-compact .pf-casc-group .region-cascader-panel{z-index:1200}',
    '.pf-casc-x{position:absolute;right:24px;top:25px;border:0;background:transparent;color:#94a3b8;font-size:14px;cursor:pointer;line-height:1;padding:2px}',
    '.pf-casc-x:hover{color:#4e5969}',
    '.pf-filter-compact .filter-actions{gap:6px;align-items:center;margin-left:auto;flex:0 0 auto}',
    '.pf-filter-compact .btn{height:32px;border-radius:4px;padding:0 12px}',
    /* 结果卡 */
    '.pf-card{background:#fff;border:1px solid #e5e9ef;border-radius:6px;overflow:clip;min-width:0}',
    '.pf-card-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:8px 12px;padding:11px 16px;border-bottom:1px solid #f0f2f5;flex-wrap:wrap}',
    '.pf-card-title{display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:1 1 420px;min-width:0;font-size:13.5px;font-weight:600;color:#1f2329;line-height:1.45}',
    '.pf-card-title .pf-sub{font-weight:400;color:#86909c;font-size:12px;line-height:1.55}',
    '.pf-card-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto}',
    '.pf-viewtabs{display:inline-flex;align-items:center;border:1px solid #e2e6ec;border-radius:4px;overflow:hidden;background:#fff}',
    '.pf-viewtab{height:28px;padding:0 11px;border:0;border-right:1px solid #eef1f5;background:#fff;color:#4e5969;font-size:12px;cursor:pointer;white-space:nowrap}',
    '.pf-viewtab:last-child{border-right:0}',
    '.pf-viewtab:hover{color:#165dff;background:#f7faff}',
    '.pf-viewtab.active{color:#165dff;background:#edf4ff;font-weight:600}',
    '.pf-note-btn{height:26px;padding:0 9px;font-size:12px;color:#4e5969;background:#fff;border:1px solid #e2e6ec;border-radius:4px;cursor:pointer;white-space:nowrap}',
    '.pf-note-btn:hover{color:#165dff;border-color:#165dff}',
    '.pf-note-btn.on{color:#165dff;border-color:#165dff;background:#edf4ff}',
    /* 指标说明抽屉 */
    '.pf-note{display:none;padding:11px 16px;background:#f8fafc;border-bottom:1px solid #f0f2f5;font-size:12px;color:#4e5969;line-height:1.65}',
    '.pf-note.open{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:26px;row-gap:4px}',
    '.pf-note-row{display:grid;grid-template-columns:124px 1fr;gap:9px;align-items:baseline;min-width:0}',
    '.pf-note-row b{color:#1f2329;font-weight:600}',
    '.pf-note-row span{min-width:0}',
    /* 视图工具条 */
    '.pf-viewbar{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;padding:9px 16px;border-bottom:1px solid #f4f6f9;font-size:12px;color:#86909c;flex-wrap:wrap;background:#fff}',
    '.pf-viewbar b{color:#4e5969;font-weight:600}',
    '.pf-seg{display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap}',
    '.pf-seg-label{color:#86909c;margin-right:2px}',
    '.pf-seg-btn{height:26px;padding:0 11px;border:1px solid #e2e6ec;border-radius:4px;background:#fff;color:#4e5969;font-size:12px;cursor:pointer;white-space:nowrap}',
    '.pf-seg-btn:hover{color:#165dff;border-color:#165dff}',
    '.pf-seg-btn.active{background:#edf4ff;border-color:#165dff;color:#165dff;font-weight:600}',
    /* 表格 */
    '.pf-table-wrap{overflow:auto;max-height:calc(100vh - 430px)}',
    '.pf-table{width:100%;min-width:720px;border-collapse:separate;border-spacing:0;font-size:13px}',
    '.pf-table--detail{min-width:0;table-layout:fixed}',
    '.pf-table--detail thead th,.pf-table--detail tbody td{padding:8px 5px;font-size:12px}',
    '.pf-table--detail thead th.pf-sort .pf-ar{width:9px;margin-left:1px;font-size:8px}',
    '.pf-table--detail td.pf-org{overflow:hidden;text-overflow:ellipsis}',
    '.pf-query-meta{display:flex;align-items:center;justify-content:flex-end;gap:18px;margin-top:-6px;padding:0 4px;font-size:12px;color:#64748b}',
    '.pf-query-meta b{color:#1f2329;font-weight:600}',
    '.pf-has-calc{cursor:help}',
    'td.pf-has-calc,b.pf-has-calc{text-decoration:underline dotted rgba(22,93,255,.5);text-underline-offset:3px}',
    '.pf-calc-tip{position:fixed;z-index:9999;display:none;pointer-events:none;max-width:360px;padding:10px 12px;border-radius:6px;background:#1f2937;color:#f8fafc;font-size:12px;line-height:1.6;box-shadow:0 8px 24px rgba(15,23,42,.28);text-align:left}',
    '.pf-calc-tip.show{display:block}',
    '.pf-calc-tip .pf-ct-hd{font-weight:600;font-size:12.5px;margin-bottom:4px;color:#fff}',
    '.pf-calc-tip .pf-ct-row{display:flex;justify-content:space-between;gap:24px}',
    '.pf-calc-tip .pf-ct-row span{color:#cbd5e1}',
    '.pf-calc-tip .pf-ct-row b{font-variant-numeric:tabular-nums;color:#fff}',
    '.pf-calc-tip .pf-ct-line{margin-top:5px;padding-top:5px;border-top:1px solid rgba(255,255,255,.18);color:#fff;font-weight:600;white-space:nowrap}',
    '.pf-calc-tip .pf-ct-note{margin-top:3px;color:#cbd5e1;font-size:11.5px;white-space:normal}',
    '.pf-tr-wrap{padding:4px 0 12px}',
    '.pf-tr-chart-title{padding:12px 16px 0;font-size:13px;font-weight:600;color:#1f2329}',
    '.pf-tr-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px 16px}',
    '.pf-tr-card{background:#fff;border:1px solid #e8ecf2;border-radius:6px;padding:12px 14px 6px;min-width:0}',
    '.pf-tr-card-hd{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:#1f2329}',
    '.pf-tr-badge{font-size:11px;padding:1px 7px;border-radius:10px;font-weight:400}',
    '.pf-tr-badge.ok{color:#15803d;background:#dcfce7}',
    '.pf-tr-badge.warn{color:#b45309;background:#fef3c7}',
    '.pf-tr-badge.muted{color:#64748b;background:#f1f5f9}',
    '.pf-tr-card-val{display:flex;align-items:baseline;gap:10px;margin-top:8px}',
    '.pf-tr-card-val span{font-size:24px;font-weight:700;color:#1f2329}',
    '.pf-tr-card-val em{font-style:normal;font-size:12px;font-weight:600}',
    '.pf-tr-card-val em.up{color:#16a34a}.pf-tr-card-val em.down{color:#dc2626}.pf-tr-card-val em.flat{color:#86909c}',
    '.pf-tr-card-meta{margin-top:3px;font-size:11.5px;color:#86909c}',
    '.pf-tbars{display:flex;align-items:flex-end;gap:8px;padding:16px 2px 2px;margin-top:6px;border-bottom:1px solid #e8edf4}',
    '.pf-tbar-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center}',
    '.pf-tbar-track{position:relative;width:100%;height:118px;display:flex;align-items:flex-end;justify-content:center}',
    '.pf-tbar-plan{position:absolute;left:0;right:0;border-top:1px dashed #94a3b8;height:0;pointer-events:none}',
    '.pf-tbar-fill{position:relative;width:min(34px,60%);min-height:2px;border-radius:4px 4px 0 0;transition:height .2s}',
    '.pf-tbar-fill span{position:absolute;left:50%;top:-18px;transform:translateX(-50%);font-size:11.5px;font-weight:600;color:#1f2329;white-space:nowrap}',
    '.pf-tbar-x{padding-top:5px;font-size:11px;color:#64748b;white-space:nowrap}',
    '.pf-tr-tbl-title{padding:8px 16px;font-size:13px;font-weight:600;color:#1f2329}',
    '.pf-tr-table-wrap{max-height:none;padding:0 16px}',
    '.pf-tr-summary{margin:12px 16px 0;padding:10px 12px;background:#f8fafc;border:1px solid #eef2f7;border-radius:4px;font-size:12px;color:#475569;line-height:1.7}',
    '.pf-table thead th{position:sticky;top:0;z-index:2;background:#f7f9fb;color:#5c6570;font-weight:600;font-size:12px;text-align:left;padding:8px 12px;border-bottom:1px solid #e5e9ef;white-space:nowrap}',
    '.pf-table thead tr.pf-g1 th{top:0;text-align:center;color:#86909c;font-weight:500;border-bottom:1px solid #eef1f5}',
    '.pf-table thead tr.pf-g1 th.grp-eval,.pf-table thead tr.pf-g1 th.grp-screen{color:#4e5969}',
    '.pf-table thead tr.pf-g2 th{top:32px}',
    '.pf-table thead th.pf-idx{text-align:center}',
    '.pf-table thead th.pf-sort{cursor:pointer;user-select:none}',
    '.pf-table thead th.pf-sort:hover{color:#165dff}',
    '.pf-table thead th .pf-ar{display:inline-block;width:10px;margin-left:3px;color:#c9ced6;font-size:9px;vertical-align:1px}',
    '.pf-table thead th.pf-sort.active .pf-ar{color:#165dff}',
    '.pf-table th.pf-num,.pf-table td.pf-num{text-align:right;font-variant-numeric:tabular-nums;letter-spacing:-.01em}',
    '.pf-table tbody td{padding:9px 12px;border-bottom:1px solid #f4f6f9;color:#1f2329;white-space:nowrap;background:#fff;vertical-align:middle}',
    '.pf-table tbody tr[data-xc2]{cursor:pointer}',
    '.pf-table tbody tr:hover td{background:#f5f9ff}',
    '.pf-table tbody tr.pf-hl td{background:#e8f2ff!important}',
    '.pf-table td.pf-idx{width:42px;text-align:center;color:#a3a9b3;font-variant-numeric:tabular-nums}',
    '.pf-table td.pf-org{font-weight:500}',
    '.pf-table td.pf-date{font-variant-numeric:tabular-nums;color:#4e5969}',
    '.pf-table td.pf-strong{color:#165dff;font-weight:600}',
    '.pf-table td.pf-muted{color:#a3a9b3}',
    '.pf-table td.pf-good{color:#15803d;font-weight:600}',
    '.pf-table td.pf-watch{color:#d97706;font-weight:600}',
    '.pf-table tbody td.pf-total-label{font-weight:700}',
    '.pf-table tr.pf-total td{position:sticky;bottom:0;z-index:2;background:#eef4ff;font-weight:700;border-top:1px solid #d6e2f5;border-bottom:none;box-shadow:0 -1px 0 #d6e2f5}',
    /* 底部图例 */
    '.pf-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:9px 16px;border-top:1px solid #f0f2f5;font-size:11.5px;color:#86909c;line-height:1.6}',
    '.pf-legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:0}',
    /* 取值口径 */
    '.pf-enum-list{display:flex;flex-wrap:wrap;gap:5px 8px}',
    '.pf-enum{display:inline-flex;align-items:center;gap:5px;padding:3px 7px;border:1px solid #e5e9ef;border-radius:4px;background:#f8fafc;font-size:12px;color:#4e5969;white-space:nowrap}',
    '.pf-enum b{color:#1f2329;font-weight:600}',
    '.pf-enum em{font-style:normal;color:#165dff;font-weight:600;font-variant-numeric:tabular-nums}',
    '.pf-enum small{font-size:10.5px;color:#94a3b8}',
    '.pf-code{display:block;margin-top:1px;font-size:10.5px;font-weight:400;color:#94a3b8;font-family:Consolas,Monaco,monospace}',
    '@media(max-width:1100px){.pf-filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:900px){.pf-table-wrap{max-height:none}.pf-note.open{grid-template-columns:1fr}}',
    '@media(max-width:640px){.pf-filter-grid{grid-template-columns:1fr}.pf-card-hd{align-items:flex-start}.pf-viewtabs{flex-wrap:wrap}.pf-viewtab{border-bottom:1px solid #eef1f5}}'
  ].join('\n');
  var styleEl = document.getElementById('xc2-perf-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'xc2-perf-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = CSS;

  /* ---------------- 统计口径 ---------------- */
  /* 地区：按问卷评估机构名称识别所在设区市 */
  function regionOf(org) {
    var s = String(org || '').trim();
    if (!s) return '未填写';
    for (var i = 0; i < CITY_NAMES.length; i++) { if (s.indexOf(CITY_NAMES[i]) >= 0) return CITY_NAMES[i]; }
    var m = /([\u4e00-\u9fa5]{2,4}市)/.exec(s);
    if (m) return m[1];
    return /^江西省/.test(s) ? '省直' : '其他';
  }
  function pct(v) { return (Math.round(v * 10) / 10).toFixed(1) + '%'; }
  function fmtNum(n) { return Number(n || 0).toLocaleString('zh-CN'); }
  function rateOf(part, total) { return total ? part / total * 100 : 0; }
  /* 统计周期：由问卷评估时间归属到月度（YYYY-MM）或季度（YYYYQn） */
  function periodKeyOf(timeStr, type) {
    var s = String(timeStr || '');
    if (!/^\d{4}-\d{2}/.test(s)) return '';
    var m = Number(s.slice(5, 7));
    if (!m || m < 1 || m > 12) return '';
    if (type === 'quarter') return s.slice(0, 4) + 'Q' + (Math.floor((m - 1) / 3) + 1);
    return s.slice(0, 7);
  }
  function periodLabel(key, type) {
    if (!key) return '';
    if (type === 'quarter') return key.slice(0, 4) + '年第' + key.slice(-1) + '季度（' + key + '）';
    return key.slice(0, 4) + '年' + Number(key.slice(5, 7)) + '月（' + key + '）';
  }
  function periodShow(key) {
    return String(key || '').replace(/^(\d{4})-(\d{2})$/, '$1/$2').replace(/^(\d{4})Q(\d)$/, '$1 Q$2');
  }
  function periodTypeLabel(type) {
    return type === 'month' ? '月度' : type === 'quarter' ? '季度' : '';
  }
  function periodSummary() {
    if (!SF.periodType) return '';
    return periodTypeLabel(SF.periodType) + ' · ' + (SF.periodValue ? periodLabel(SF.periodValue, SF.periodType) : '全部' + periodTypeLabel(SF.periodType));
  }
  function periodOptions(type) {
    var map = {};
    XC2.db.records.forEach(function (r) {
      var k = periodKeyOf(r.assessmentTime, type);
      if (k) map[k] = 1;
    });
    return Object.keys(map).sort().reverse();
  }
  /* 已发起转诊集合：与转诊记录页一致（xc2-referral-v2 中状态非「待转诊」） */
  function referredSet() {
    try {
      var d = JSON.parse(localStorage.getItem('xc2-referral-v2') || '{}');
      var set = {};
      (d.tracks || []).forEach(function (t) { if (t.assessmentNo && t.status && t.status !== '待转诊') set[t.assessmentNo] = 1; });
      return set;
    } catch (e) { return {}; }
  }
  /* 绩效明细：按地区 × 问卷评估机构聚合；选了统计周期类型时再加周期维度
     阳性率 = 阳性人数 ÷ 已筛查人数；转诊率 = 已发起转诊人数 ÷ 阳性人数 */
  function perfRows(rows) {
    var map = {}, usePeriod = SF.periodType === 'month' || SF.periodType === 'quarter', refSet = referredSet();
    rows.forEach(function (r) {
      var org = r.assessmentOrg || '未填写', region = regionOf(org);
      var period = usePeriod ? periodKeyOf(r.assessmentTime, SF.periodType) : '';
      if (usePeriod && !period) return;
      var key = (usePeriod ? period + '\u0001' : '') + region + '\u0001' + org;
      var g = map[key] || (map[key] = { key: key, period: period, region: region, org: org, total: 0, high: 0, screened: 0, pos: 0, referred: 0 });
      g.total++;
      if (r.assessmentResult === '高危') g.high++;
      if (XC2.screeningStage(r) === '已筛查') g.screened++;
      if (XC2.isPositiveFinding(r)) { g.pos++; if (refSet[r.assessmentNo]) g.referred++; }
    });
    return Object.keys(map).map(function (k, i) {
      var g = map[k];
      g.idx = i + 1;
      g.highRate = rateOf(g.high, g.total);
      g.completion = rateOf(g.screened, g.total);
      g.posRate = rateOf(g.pos, g.screened);
      g.refRate = rateOf(g.referred, g.pos);
      return g;
    });
  }
  function totalsOf(rows) {
    var t = { total: 0, high: 0, screened: 0, pos: 0, referred: 0 }, refSet = referredSet();
    rows.forEach(function (r) {
      t.total++;
      if (r.assessmentResult === '高危') t.high++;
      if (XC2.screeningStage(r) === '已筛查') t.screened++;
      if (XC2.isPositiveFinding(r)) { t.pos++; if (refSet[r.assessmentNo]) t.referred++; }
    });
    t.highRate = rateOf(t.high, t.total);
    t.completion = rateOf(t.screened, t.total);
    t.posRate = rateOf(t.pos, t.screened);
    t.refRate = rateOf(t.referred, t.pos);
    return t;
  }
  function dist(list, getter) {
    var map = {};
    list.forEach(function (r) { var k = getter(r) || '未填写'; map[k] = (map[k] || 0) + 1; });
    return Object.keys(map).sort().map(function (k) { return { key: k, n: map[k] }; });
  }
  /* ---------------- 页面状态 ---------------- */
  var ST = { section: 'stats' };
  /* SF 为已生效筛选条件，DF 为筛选区当前草稿；点击「查询统计」后一次性生效 */
  var SF = { periodType: '', periodValue: '', region: '', assessmentOrg: '' };
  var DF = { periodType: '', periodValue: '', region: '', assessmentOrg: '' };
  var REG_CASC_KEY = 'pfStatRegion';
  var PV = { view: 'detail', sortKey: 'total', sortDir: 'desc', hl: '', note: false, queryBy: '', queryAt: '' };
  function operatorName() {
    var role = XC2.role ? XC2.role() : '系统管理员';
    return role === '系统管理员' ? '系统管理员' : String(role || '').replace(/\s+/g, '');
  }
  function nowStamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  /* ---------- 占比悬浮：显示计算过程（分子 ÷ 分母 × 100%） ---------- */
  var RATE_CALC = {
    highRate: { label: '高危占比', num: '高危人数', numKey: 'high', den: '评估人数', denKey: 'total' },
    completion: { label: '筛查完成率', num: '已筛查人数', numKey: 'screened', den: '评估人数', denKey: 'total' },
    posRate: { label: '阳性率', num: '阳性人数', numKey: 'pos', den: '已筛查人数', denKey: 'screened' },
    refRate: { label: '转诊率', num: '已转诊人数', numKey: 'referred', den: '阳性人数', denKey: 'pos' }
  };
  var TREND_CALC = {
    '参与率': { num: '完成问卷评估人数', den: '计划应评估人数' },
    '筛查完成率': { num: '已完成筛查人数', den: '问卷评估高危人数' },
    '阳性率': { num: '筛查结果阳性/需关注人数', den: '已筛查人数' },
    '转诊率': { num: '已发起转诊的阳性人数', den: '筛查阳性人数' }
  };
  function calcAttr(o) { return ' data-pf-calc="' + encodeURIComponent(JSON.stringify(o)) + '"'; }
  function rateCalcAttr(kind, num, den, valText) {
    var m = RATE_CALC[kind];
    var o = { t: m.label, sub: '计算过程', rows: [[m.num, fmtNum(num)], [m.den, fmtNum(den)]], line: fmtNum(num) + ' ÷ ' + fmtNum(den) + ' × 100% = ' + valText };
    if (!den) o.note = '分母为 0，占比按 0.0% 计';
    return calcAttr(o);
  }
  function kpiCalcAttr(type, m, valText) {
    var d = TREND_CALC[type] || { num: '分子', den: '分母' };
    var num = Number(m && m.num) || 0, den = Number(m && m.den) || 0;
    var o = { t: type, sub: '计算过程', rows: [['分子合计（' + d.num + '）', fmtNum(num)], ['分母合计（' + d.den + '）', fmtNum(den)]], line: fmtNum(num) + ' ÷ ' + fmtNum(den) + ' × 100% = ' + valText, note: '按所选周期各指标快照的分子、分母分别合计后相除，不是各快照百分比的简单平均' };
    if (!den) o.note = '分母合计为 0，占比按 0.0% 计';
    return calcAttr(o);
  }
  function ensurePfCalcTip() {
    if (document.getElementById('pfCalcTip')) return;
    var tip = document.createElement('div');
    tip.id = 'pfCalcTip'; tip.className = 'pf-calc-tip'; tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    var cur = null;
    function hide() { cur = null; tip.classList.remove('show'); }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function place(ev) {
      var w = tip.offsetWidth, h = tip.offsetHeight, pad = 10;
      var x = ev.clientX + 16, y = ev.clientY + 16;
      if (x + w > window.innerWidth - pad) x = ev.clientX - w - 16;
      if (y + h > window.innerHeight - pad) y = ev.clientY - h - 16;
      if (x < pad) x = pad;
      if (y < pad) y = pad;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    }
    function show(el, ev) {
      var raw = el.getAttribute('data-pf-calc'), o = null;
      try { o = JSON.parse(decodeURIComponent(raw)); } catch (e) { o = null; }
      if (!o) { hide(); return; }
      var htm = '<div class="pf-ct-hd">' + esc(o.t) + (o.sub ? ' <span style="font-weight:400;color:#cbd5e1">· ' + esc(o.sub) + '</span>' : '') + '</div>';
      (o.rows || []).forEach(function (r) { htm += '<div class="pf-ct-row"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; });
      htm += '<div class="pf-ct-line">' + esc(o.line) + '</div>';
      if (o.note) htm += '<div class="pf-ct-note">' + esc(o.note) + '</div>';
      tip.innerHTML = htm; tip.classList.add('show'); place(ev);
    }
    document.addEventListener('mouseover', function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest('[data-pf-calc]') : null;
      if (!el) { hide(); return; }
      cur = el; show(el, ev);
    });
    document.addEventListener('mousemove', function (ev) {
      if (!cur) return;
      var el = ev.target && ev.target.closest ? ev.target.closest('[data-pf-calc]') : null;
      if (el !== cur) { hide(); return; }
      place(ev);
    });
    document.addEventListener('mouseout', function (ev) {
      if (!cur) return;
      if (!ev.relatedTarget || !cur.contains(ev.relatedTarget)) hide();
    });
    window.addEventListener('scroll', function () { if (cur) hide(); }, true);
  }
  window.xc2SetSection = function (s) {
    if (s !== 'stats' && s !== 'enums') return;
    ST.section = s;
    XR2.rerender();
  };
  window.xc2StatDraft = function (k, v) { if (Object.prototype.hasOwnProperty.call(DF, k)) DF[k] = v; };
  window.xc2StatFilter = function (k, v) {
    if (!Object.prototype.hasOwnProperty.call(SF, k)) return;
    DF[k] = v; SF[k] = v; XR2.rerender();
  };
  function clearRegionSel() { if (typeof setRegionSelected === 'function') setRegionSelected(REG_CASC_KEY, []); }
  window.xc2StatFilterClear = function () {
    Object.keys(SF).forEach(function (k) { SF[k] = ''; DF[k] = ''; });
    clearRegionSel();
    XR2.rerender();
  };
  function ensureStatCascHook() {
    if (typeof onRegionChange !== 'function' || window.__pfStatCascHooked) return;
    onRegionChange(REG_CASC_KEY, function () {
      var oldBox = document.getElementById('regionCascader_' + REG_CASC_KEY);
      var wasOpen = !!(oldBox && oldBox.classList.contains('open'));
      var labels = (typeof getRegionSelected === 'function' ? getRegionSelected(REG_CASC_KEY) : []).map(function (r) { return r.label; });
      var sel = typeof getRegionSelected === 'function' ? getRegionSelected(REG_CASC_KEY) : [];
      var leaf = sel.length && !(sel[sel.length - 1].children && sel[sel.length - 1].children.length);
      DF.region = labels.join(' / ');
      if (DF.assessmentOrg && !regionLabelsMatchOrg(DF.assessmentOrg, labels)) DF.assessmentOrg = '';
      XR2.rerender();
      if (wasOpen && !leaf && typeof renderRegionColumns === 'function') {
        setTimeout(function () {
          var box = document.getElementById('regionCascader_' + REG_CASC_KEY);
          if (box) { box.classList.add('open'); renderRegionColumns(REG_CASC_KEY); }
        }, 0);
      }
    });
    window.__pfStatCascHooked = true;
  }
  function regionDistrictMatches(org, labels) {
    /* 机构未写区县名时，可按其所在区县（regionOfOrg 编码映射到区名）匹配 */
    var s = String(org || '');
    if (labels[3]) return s.indexOf(labels[3]) >= 0;
    var dist = labels[2] || '';
    if (!dist) return true;
    if (s.indexOf(dist) >= 0) return true;
    var shortD = dist.replace(/[区市县区]$/, '');
    var code = regionCodeOfOrg(org);
    return code && shortD && code.slice(0, 6) !== '360100' && (regionData[0].children || []).some(function (c) {
      return c.value === '360100' && (c.children || []).some(function (d) { return d.value === code && d.label === dist; });
    });
  }
  function regionCodeOfOrg(org) {
    var s = String(org || '');
    var map = [['东湖', '360102'], ['西湖', '360103'], ['青云谱', '360104'], ['青山湖', '360111'], ['赣州', '360700'], ['九江', '360400']];
    for (var i = 0; i < map.length; i++) if (s.indexOf(map[i][0]) >= 0) return map[i][1];
    return '';
  }
  function regionLabelsMatchOrg(org, labels) {
    if (!labels.length || (labels.length === 1 && labels[0] === '江西省')) return true;
    var s = String(org || '');
    if (labels[1] && s.indexOf(labels[1]) < 0) return false;
    if (labels.length === 1 && s.indexOf(labels[0]) < 0 && regionOf(s) !== labels[0]) return false;
    if (labels[2]) {
      var shortD = labels[2].replace(/区$/, '');
      if (s.indexOf(labels[2]) < 0 && s.indexOf(shortD) < 0) {
        /* 机构名不含该区字样：若机构含其他区名则排除（如选东湖区时排除西湖区） */
        if (labels[1] && s.indexOf(labels[1]) < 0 && s.indexOf(labels[1].replace(/市$/, '')) < 0) return false;
        if (labels[1] && s.indexOf(labels[1]) >= 0) {
          var known = ['东湖区', '西湖区', '青云谱区', '青山湖区', '红谷滩区', '新建区', '南昌县', '进贤县', '安义县'];
          for (var i = 0; i < known.length; i++) if (known[i] !== labels[2] && s.indexOf(known[i]) >= 0) return false;
        }
      }
    }
    return true;
  }
  window.xc2StatPeriodType = function (v) {
    DF.periodType = (v === 'month' || v === 'quarter') ? v : '';
    DF.periodValue = '';
    XR2.rerender();
  };
  window.xc2StatField = function (k, v) {
    if (k === 'periodType') { window.xc2StatPeriodType(v); return; }
    window.xc2StatDraft(k, v);
  };
  window.xc2StatFieldClear = function () {
    window.xc2StatFilterClear();
  };
  window.xc2StatRegionClear = function () {
    clearRegionSel(); DF.region = ''; SF.region = '';
    if (DF.assessmentOrg) SF.assessmentOrg = '';
    XR2.rerender();
  };
  function matched(r) {
    if (SF.periodType) {
      var pk = periodKeyOf(r.assessmentTime, SF.periodType);
      if (!pk) return false;
      if (SF.periodValue && pk !== SF.periodValue) return false;
    }
    if (SF.region) {
      var rl = SF.region.split(' / ').filter(Boolean);
      if (!regionLabelsMatchOrg(r.assessmentOrg, rl)) return false;
      if (rl.length >= 3 && !regionDistrictMatches(r.assessmentOrg, rl)) return false;
    }
    if (SF.assessmentOrg && r.assessmentOrg !== SF.assessmentOrg) return false;
    return true;
  }
  function uniq(getter) {
    return Array.from(new Set(XC2.db.records.map(getter).filter(Boolean))).sort();
  }

  /* ---------------- 视图：绩效明细 ---------------- */
  function pfArrow(key) {
    if (PV.sortKey !== key) return '⇅';
    return PV.sortDir === 'desc' ? '▼' : '▲';
  }
  function sortTh(key, label, cls, rowspan) {
    return '<th' + (rowspan ? ' rowspan="' + rowspan + '"' : '') + ' class="pf-sort' +
      (PV.sortKey === key ? ' active' : '') + (cls || '') + '" data-xc2="pfSort" data-arg="' + key + '">' +
      E(label) + '<span class="pf-ar">' + pfArrow(key) + '</span></th>';
  }
  function sortPerfRows(list) {
    var key = PV.sortKey, dir = PV.sortDir === 'asc' ? 1 : -1;
    return list.slice().sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (key === 'period') return String(va).localeCompare(String(vb)) * dir || a.region.localeCompare(b.region, 'zh-CN') || a.org.localeCompare(b.org, 'zh-CN');
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va).localeCompare(String(vb), 'zh-CN') * dir ||
          a.region.localeCompare(b.region, 'zh-CN') || a.org.localeCompare(b.org, 'zh-CN');
      }
      return (va - vb) * dir || a.region.localeCompare(b.region, 'zh-CN') || a.org.localeCompare(b.org, 'zh-CN');
    });
  }
  function detailQualityCell(value, kind, g) {
    var tone = '';
    if (kind === 'completion') tone = value >= 100 ? 'pf-good' : 'pf-watch';
    else if (kind === 'posRate') tone = value > 0 ? 'pf-watch' : 'pf-muted';
    else tone = value > 0 ? 'pf-strong' : 'pf-muted';
    var meta = RATE_CALC[kind] || { numKey: '', denKey: '' };
    var num = g ? (Number(g[meta.numKey]) || 0) : 0, den = g ? (Number(g[meta.denKey]) || 0) : 0;
    return '<td class="pf-num pf-has-calc ' + tone + '"' + rateCalcAttr(kind, num, den, pct(value)) + '>' + pct(value) + '</td>';
  }
  function viewDetail(rows) {
    var usePeriod = SF.periodType === 'month' || SF.periodType === 'quarter';
    var list = sortPerfRows(perfRows(rows));
    var t = totalsOf(rows);
    var title = '筛查绩效明细';
    if (!list.length) return { title: title, sub: (usePeriod ? periodSummary() + ' · ' : '') + '当前筛选范围内暂无评估记录', body: XR2.empty('当前筛选范围内暂无评估记录'), legend: '' };
    var sub = (usePeriod ? periodSummary() + ' · ' : '') + '按' + (usePeriod ? (SF.periodType === 'quarter' ? '季度 × ' : '月度 × ') : '') + '地区 × 问卷评估机构汇总 · 共 ' + fmtNum(t.total) + ' 条评估，高危 ' + fmtNum(t.high) +
      ' 人（' + pct(t.highRate) + '），已筛查 ' + fmtNum(t.screened) + ' 人（完成率 ' + pct(t.completion) +
      '），阳性 ' + fmtNum(t.pos) + ' 人（阳性率 ' + pct(t.posRate) + '），已转诊 ' + fmtNum(t.referred) + ' 人（转诊率 ' + pct(t.refRate) + '）';
    var bodyRows = list.map(function (g, i) {
      var trCls = PV.hl === g.key ? ' class="pf-hl"' : '';
      return '<tr' + trCls + ' data-xc2="pfRow" data-arg="' + encodeURIComponent(g.key) + '">' +
        '<td class="pf-idx">' + (i + 1) + '</td>' +
        (usePeriod ? '<td class="pf-date"><b>' + E(g.period) + '</b></td>' : '') +
        '<td>' + E(g.region) + '</td>' +
        '<td class="pf-org" title="' + E(g.org) + '">' + E(g.org) + '</td>' +
        '<td class="pf-num">' + fmtNum(g.total) + '</td>' +
        '<td class="pf-num ' + (g.high > 0 ? 'pf-strong' : 'pf-muted') + '">' + fmtNum(g.high) + '</td>' +
        detailQualityCell(g.highRate, 'highRate', g) +
        '<td class="pf-num ' + (g.screened > 0 ? 'pf-strong' : 'pf-muted') + '">' + fmtNum(g.screened) + '</td>' +
        detailQualityCell(g.completion, 'completion', g) +
        '<td class="pf-num ' + (g.pos > 0 ? 'pf-watch' : 'pf-muted') + '">' + fmtNum(g.pos) + '</td>' +
        detailQualityCell(g.posRate, 'posRate', g) +
        '<td class="pf-num ' + (g.referred > 0 ? 'pf-strong' : 'pf-muted') + '">' + fmtNum(g.referred) + '</td>' +
        detailQualityCell(g.refRate, 'refRate', g) +
        '</tr>';
    }).join('');
    var totalRow = '<tr class="pf-total">' +
      '<td class="pf-idx">—</td>' + (usePeriod ? '<td>全部周期</td>' : '') + '<td colspan="2">合计</td>' +
      '<td class="pf-num">' + fmtNum(t.total) + '</td>' +
      '<td class="pf-num' + (t.high > 0 ? ' pf-strong' : '') + '">' + fmtNum(t.high) + '</td>' +
      detailQualityCell(t.highRate, 'highRate', t) +
      '<td class="pf-num ' + (t.screened > 0 ? 'pf-strong' : 'pf-muted') + '">' + fmtNum(t.screened) + '</td>' +
      detailQualityCell(t.completion, 'completion', t) +
      '<td class="pf-num">' + fmtNum(t.pos) + '</td>' +
      detailQualityCell(t.posRate, 'posRate', t) +
      '<td class="pf-num">' + fmtNum(t.referred) + '</td>' +
      detailQualityCell(t.refRate, 'refRate', t) +
      '</tr>';
    var colgroup = usePeriod
      ? '<colgroup><col style="width:3.5%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:16.5%"><col style="width:6.5%"><col style="width:6.5%"><col style="width:8%"><col style="width:7.5%"><col style="width:8.5%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"></colgroup>'
      : '<colgroup><col style="width:3.5%"><col style="width:8%"><col style="width:19%"><col style="width:7%"><col style="width:7%"><col style="width:8.5%"><col style="width:8%"><col style="width:9%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:7.5%"></colgroup>';
    var table = '<div class="pf-table-wrap"><table class="pf-table pf-table--detail">' + colgroup + '<thead>' +
      '<tr class="pf-g1">' +
      sortTh('idx', '序号', ' pf-idx', 2) +
      (usePeriod ? sortTh('period', SF.periodType === 'quarter' ? '统计周期（季度）' : '统计周期（月度）', '', 2) : '') +
      sortTh('region', '地区', '', 2) +
      sortTh('org', '问卷评估机构', '', 2) +
      '<th colspan="3" class="grp-eval">评估与高危</th>' +
      '<th colspan="2" class="grp-screen">筛查完成情况</th>' +
      '<th colspan="2" class="grp-eval">筛查阳性</th>' +
      '<th colspan="2" class="grp-screen">阳性转诊</th>' +
      '</tr><tr class="pf-g2">' +
      sortTh('total', '评估人数', ' pf-num') +
      sortTh('high', '高危人数', ' pf-num') +
      sortTh('highRate', '高危占比', ' pf-num') +
      sortTh('screened', '已筛查人数', ' pf-num') +
      sortTh('completion', '筛查完成率', ' pf-num') +
      sortTh('pos', '阳性人数', ' pf-num') +
      sortTh('posRate', '阳性率', ' pf-num') +
      sortTh('referred', '转诊人数', ' pf-num') +
      sortTh('refRate', '转诊率', ' pf-num') +
      '</tr></thead><tbody>' + bodyRows + totalRow + '</tbody></table></div>';
    var legend = '<div class="pf-legend">' +
      '<span>筛查完成率 = 已筛查人数 ÷ 评估人数</span>' +
      '<span>阳性率 = 阳性人数 ÷ 已筛查人数</span>' +
      '<span>转诊率 = 已发起转诊人数 ÷ 阳性人数</span>' +
      '<span style="margin-left:auto">点击表头排序 · 点击行高亮 · 悬停占比查看计算过程 · 单位：人 / %</span></div>';
    return { title: title, sub: sub, body: table, legend: legend };
  }

  /* ---------------- 视图：绩效指标时间趋势（多指标可视化） ---------------- */
  var TREND_KPIS = [
    { type: '参与率', color: '#2563eb', soft: '#dbeafe', label: '参与率' },
    { type: '筛查完成率', color: '#16a34a', soft: '#dcfce7', label: '筛查完成率' },
    { type: '阳性率', color: '#d97706', soft: '#fef3c7', label: '阳性率' },
    { type: '转诊率', color: '#7c3aed', soft: '#ede9fe', label: '转诊率' }
  ];
  var KPI_REGION_NAME = { '360102': '东湖区', '360103': '西湖区', '360104': '青云谱区', '360111': '青山湖区', '360400': '九江市', '360700': '赣州市' };
  if (!PV.trendPType) { PV.trendPType = 'month'; PV.trendTypes = {}; TREND_KPIS.forEach(function (k) { PV.trendTypes[k.type] = true; }); }

  var KPI_STORE_KEY = 'xc2-kpi-meta-v1';
  var KPI_SEED_MONTHS = [
    { period: '2026-09', v: { '参与率': [780, 1000, 85], '筛查完成率': [540, 780, 80], '阳性率': [42, 540, 8], '转诊率': [30, 42, 85] } },
    { period: '2026-10', v: { '参与率': [820, 1000, 85], '筛查完成率': [610, 820, 80], '阳性率': [50, 610, 8], '转诊率': [40, 50, 85] } },
    { period: '2026-11', v: { '参与率': [860, 1000, 85], '筛查完成率': [680, 860, 80], '阳性率': [54, 680, 8], '转诊率': [46, 54, 85] } },
    { period: '2026-12', v: { '参与率': [900, 1000, 85], '筛查完成率': [760, 900, 80], '阳性率': [63, 760, 8], '转诊率': [55, 63, 85] } }
  ];
  function kpiSeedItems() {
    var items = [], quarters = {};
    KPI_SEED_MONTHS.forEach(function (m) {
      var q = m.period.slice(0, 4) + 'Q' + (Math.floor((Number(m.period.slice(5, 7)) - 1) / 3) + 1);
      TREND_KPIS.forEach(function (k) {
        var v = m.v[k.type];
        if (!v) return;
        items.push({ periodType: 'month', period: m.period, cancerType: '全部癌种', regionCode: '360000', orgName: '全省汇总',
          type: k.type, numerator: v[0], denominator: v[1], plan: v[2] });
        var qg = quarters[q] || (quarters[q] = {});
        var qs = qg[k.type] || (qg[k.type] = { num: 0, den: 0, plan: v[2] });
        qs.num += v[0]; qs.den += v[1]; qs.plan = v[2];
      });
    });
    Object.keys(quarters).sort().forEach(function (q) {
      TREND_KPIS.forEach(function (k) {
        var s = quarters[q][k.type];
        if (!s) return;
        items.push({ periodType: 'quarter', period: q, cancerType: '全部癌种', regionCode: '360000', orgName: '全省汇总',
          type: k.type, numerator: s.num, denominator: s.den, plan: s.plan });
      });
    });
    return items;
  }
  function kpiStoreItems() {
    try {
      var raw = localStorage.getItem(KPI_STORE_KEY);
      if (!raw) {
        var seed = kpiSeedItems();
        localStorage.setItem(KPI_STORE_KEY, JSON.stringify({ items: seed }));
        return seed;
      }
      var db = JSON.parse(raw);
      return (db && Array.isArray(db.items)) ? db.items : [];
    } catch (e) { return []; }
  }
  function trendItemMatchesRegion(it, labels) {
    if (!labels || !labels.length) return true;
    var start = labels[0] === '江西省' ? 1 : 0;
    if (start >= labels.length) return true;
    var rn = KPI_REGION_NAME[it.regionCode] || '';
    var org = it.orgName || '';
    for (var i = start; i < labels.length; i++) {
      var lab = labels[i];
      if (/市$/.test(lab) && !/自治州/.test(lab)) {
        var short = lab.slice(0, -1);
        if (org.indexOf(short) < 0 && rn.indexOf(short) < 0) return false;
      } else if (org.indexOf(lab) < 0 && rn !== lab) {
        return false;
      }
    }
    return true;
  }
  function trendData() {
    var ptype = PV.trendPType || 'month';
    var labels = typeof getRegionSelected === 'function' ? getRegionSelected(REG_CASC_KEY).map(function (r) { return r.label; }) : [];
    var items = kpiStoreItems().filter(function (it) {
      if (it.periodType !== ptype) return false;
      if (SF.region && !trendItemMatchesRegion(it, labels)) return false;
      return true;
    });
    var pmap = {};
    items.forEach(function (it) {
      var g = pmap[it.period] || (pmap[it.period] = { period: it.period, sum: {} });
      var s = g.sum[it.type] || (g.sum[it.type] = { num: 0, den: 0, plan: it.plan || 0 });
      s.num += Number(it.numerator) || 0;
      s.den += Number(it.denominator) || 0;
    });
    /* 若按所选地区筛选后无历史快照，则退回全部地区汇总并提示 */
    var scoped = Object.keys(pmap).length > 0;
    if (!scoped) {
      items = kpiStoreItems().filter(function (it) { return it.periodType === ptype; });
      items.forEach(function (it) {
        var g = pmap[it.period] || (pmap[it.period] = { period: it.period, sum: {} });
        var s = g.sum[it.type] || (g.sum[it.type] = { num: 0, den: 0, plan: it.plan || 0 });
        s.num += Number(it.numerator) || 0;
        s.den += Number(it.denominator) || 0;
      });
    }
    var periods = Object.keys(pmap).sort();
    var rows = periods.map(function (p) {
      var g = pmap[p], vals = {}, meta = {};
      TREND_KPIS.forEach(function (k) {
        var s = g.sum[k.type];
        vals[k.type] = s && s.den ? Math.round(s.num / s.den * 1000) / 10 : null;
        meta[k.type] = s ? { num: s.num, den: s.den, plan: s.plan } : null;
      });
      return { period: p, vals: vals, meta: meta };
    });
    return { rows: rows, scoped: scoped, ptype: ptype };
  }
  function trendBarChart(k, rows) {
    var plan = 0;
    rows.forEach(function (r) { if (r.meta[k.type] && r.meta[k.type].plan > 0) plan = r.meta[k.type].plan; });
    var cols = rows.map(function (r) {
      var v = r.vals[k.type];
      var h = v === null ? 0 : Math.max(0, Math.min(100, v));
      var m = r.meta[k.type];
      var tip = k.type + ' · ' + periodShow(r.period) + '：' + (v !== null ? v.toFixed(1) + '%' : '—') + (m && m.den ? '（' + m.num + '/' + m.den + ' 人）' : '');
      var label = periodShow(r.period);
      return '<div class="pf-tbar-col pf-has-calc" aria-label="' + E(tip) + '"' + (m ? kpiCalcAttr(k.type, m, v !== null ? v.toFixed(1) + '%' : '—') : '') + '>' +
        '<div class="pf-tbar-track">' +
        (plan > 0 ? '<i class="pf-tbar-plan" style="bottom:' + plan + '%"></i>' : '') +
        '<div class="pf-tbar-fill" style="height:' + h + '%;background:' + k.color + '">' +
        '<span>' + (v !== null ? v.toFixed(1) + '%' : '—') + '</span></div></div>' +
        '<div class="pf-tbar-x">' + E(label) + '</div></div>';
    }).join('');
    return '<div class="pf-tbars">' + cols + '</div>';
  }
  function trendMainSvg(rows, activeTypes) {
    var W = 940, H = 300, L = 46, R = 92, T = 22, B = 40, pw = W - L - R, ph = H - T - B;
    var n = rows.length, x = function (i) { return n <= 1 ? L + pw / 2 : L + pw * i / (n - 1); };
    var y = function (v) { return T + ph - Math.max(0, Math.min(100, v)) / 100 * ph; };
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" class="pf-tr-svg" role="img" aria-label="各绩效指标随时间变化趋势图">'];
    [0, 20, 40, 60, 80, 100].forEach(function (t) {
      var yy = y(t);
      out.push('<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R + 6) + '" y2="' + yy + '" stroke="' + (t === 0 ? '#cbd5e1' : '#e8edf4') + '" stroke-width="1"/>');
      out.push('<text x="' + (L - 9) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="11" fill="#86909c">' + t + '%</text>');
    });
    rows.forEach(function (r, i) {
      var label = r.period.replace(/^(\d{4})-(\d{2})$/, '$1/$2').replace(/^(\d{4})Q(\d)$/, '$1 Q$2');
      out.push('<text x="' + x(i) + '" y="' + (H - 14) + '" text-anchor="middle" font-size="11.5" fill="#4e5969">' + E(label) + '</text>');
      if (i < n - 1) out.push('<line x1="' + x(i) + '" y1="' + T + '" x2="' + x(i) + '" y2="' + (T + ph) + '" stroke="#f3f6fa"/>');
    });
    var endLabels = [];
    TREND_KPIS.forEach(function (k, ki) {
      if (!activeTypes[k.type]) return;
      var pts = [], lastIdx = -1;
      rows.forEach(function (r, i) {
        var v = r.vals[k.type];
        if (v !== null) { pts.push(x(i).toFixed(1) + ',' + y(v).toFixed(1)); lastIdx = i; }
      });
      if (!pts.length) return;
      out.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + k.color + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>');
      rows.forEach(function (r, i) {
        var v = r.vals[k.type];
        if (v === null) return;
        var m = r.meta[k.type];
        var tip = k.type + ' · ' + r.period + '：' + v.toFixed(1) + '%' + (m && m.den ? '（' + m.num + '/' + m.den + ' 人）' : '');
        out.push('<circle cx="' + x(i) + '" cy="' + y(v) + '" r="4.2" fill="' + k.color + '" stroke="#fff" stroke-width="1.6"><title>' + E(tip) + '</title></circle>');
      });
      var lastV = rows[lastIdx].vals[k.type];
      endLabels.push({ ly: y(lastV), color: k.color, text: k.label + ' ' + lastV.toFixed(1) + '%', lineY: y(lastV) });
    });
    endLabels.sort(function (a, b) { return a.ly - b.ly; });
    for (var ei = 1; ei < endLabels.length; ei++) {
      if (endLabels[ei].ly - endLabels[ei - 1].ly < 14) endLabels[ei].ly = endLabels[ei - 1].ly + 14;
    }
    if (endLabels.length && endLabels[endLabels.length - 1].ly > T + ph - 2) {
      var shift = endLabels[endLabels.length - 1].ly - (T + ph - 2);
      endLabels.forEach(function (lb) { lb.ly -= shift; });
    }
    endLabels.forEach(function (lb) {
      if (Math.abs(lb.ly - lb.lineY) > 5) out.push('<line x1="' + (x(rows.length - 1) + 4) + '" y1="' + lb.lineY + '" x2="' + (x(rows.length - 1) + 9) + '" y2="' + lb.ly + '" stroke="' + lb.color + '" stroke-width=".8" opacity=".6"/>');
      out.push('<text x="' + (x(rows.length - 1) + 11) + '" y="' + (lb.ly + 3.5) + '" font-size="11" font-weight="600" fill="' + lb.color + '">' + E(lb.text) + '</text>');
    });
    out.push('</svg>');
    return out.join('');
  }
  function trendMiniSvg(k, rows) {
    var W = 250, H = 88, L = 8, R = 32, T = 12, B = 20, pw = W - L - R, ph = H - T - B;
    var vals = rows.map(function (r) { return r.vals[k.type]; }).filter(function (v) { return v !== null; });
    if (!vals.length) return '';
    var planVal = (rows[0].meta[k.type] && rows[0].meta[k.type].plan > 0) ? rows[0].meta[k.type].plan : 100;
    var minAll = Math.min.apply(null, vals.concat([planVal]));
    var lo = Math.max(0, (Math.floor((minAll - 8) / 10)) * 10);
    var hi = 100;
    var x = function (i) { return rows.length <= 1 ? L + pw / 2 : L + pw * i / (rows.length - 1); };
    var y = function (v) { return T + ph - (v - lo) / (hi - lo) * ph; };
    var plan = rows[rows.length - 1].meta[k.type] ? rows[rows.length - 1].meta[k.type].plan : 0;
    var pts = [], out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" class="pf-tr-mini" aria-hidden="true">'];
    out.push('<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (W - R) + '" y2="' + (T + ph) + '" stroke="#e5e9ef"/>');
    if (plan > 0) out.push('<line x1="' + L + '" y1="' + y(plan) + '" x2="' + (W - R) + '" y2="' + y(plan) + '" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 3"><title>目标值 ' + plan + '%</title></line>');
    rows.forEach(function (r, i) {
      var v = r.vals[k.type];
      if (v === null) return;
      pts.push(x(i).toFixed(1) + ',' + y(v).toFixed(1));
    });
    if (pts.length > 1) out.push('<polygon points="' + L + ',' + (T + ph) + ' ' + pts.join(' ') + ' ' + (W - R) + ',' + (T + ph) + '" fill="' + k.soft + '" opacity=".45"/>');
    out.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + k.color + '" stroke-width="2"/>');
    rows.forEach(function (r, i) {
      var v = r.vals[k.type];
      if (v === null) return;
      var m = r.meta[k.type];
      var tip = k.type + ' · ' + r.period + '：' + v.toFixed(1) + '%' + (m && m.den ? '（' + m.num + '/' + m.den + ' 人）' : '') + (plan > 0 ? ' · 目标 ' + plan + '%' : '');
      out.push('<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3.2" fill="' + k.color + '"><title>' + E(tip) + '</title></circle>');
    });
    var lastV = vals[vals.length - 1];
    out.push('<text x="' + (W - R + 2) + '" y="' + (y(lastV) + 4) + '" font-size="10" font-weight="600" fill="' + k.color + '">' + lastV.toFixed(1) + '</text>');
    out.push('<text x="' + L + '" y="' + (H - 4) + '" font-size="9.5" fill="#94a3b8">' + E(rows[0].period) + '</text>');
    out.push('<text x="' + (W - R) + '" y="' + (H - 4) + '" text-anchor="end" font-size="9.5" fill="#94a3b8">' + E(rows[rows.length - 1].period) + '</text>');
    out.push('</svg>');
    return out.join('');
  }
  function trendSummaryText(rows, activeTypes) {
    if (rows.length < 2) return '';
    var first = rows[0], last = rows[rows.length - 1];
    var parts = [];
    TREND_KPIS.forEach(function (k) {
      if (!activeTypes[k.type]) return;
      var a = first.vals[k.type], b = last.vals[k.type];
      if (a === null || b === null) return;
      var diff = b - a;
      var bestRow = rows.reduce(function (best, r) { return (r.vals[k.type] !== null && (best === null || r.vals[k.type] > best.vals[k.type])) ? r : best; }, null);
      var trendWord = diff > 0.05 ? '上升' : diff < -0.05 ? '下降' : '基本持平';
      parts.push(k.type + '由 ' + a.toFixed(1) + '% ' + trendWord + ' ' + Math.abs(diff).toFixed(1) + ' 个百分点至 ' + b.toFixed(1) + '%' + (bestRow ? '（峰值 ' + bestRow.vals[k.type].toFixed(1) + '%，' + periodShow(bestRow.period) + '）' : ''));
    });
    return '趋势小结（' + periodShow(first.period) + ' → ' + periodShow(last.period) + '）：' + parts.join('；') + '。';
  }
  function viewTrend() {
    var td = trendData(), rows = td.rows, ptype = td.ptype;
    var activeTypes = {};
    TREND_KPIS.forEach(function (k) { activeTypes[k.type] = !!PV.trendTypes[k.type]; });
    var anyOn = TREND_KPIS.some(function (k) { return activeTypes[k.type]; });
    if (!anyOn) { TREND_KPIS.forEach(function (k) { activeTypes[k.type] = true; }); anyOn = true; }

    var seg = '<span class="pf-seg"><span class="pf-seg-label">时间粒度</span>' +
      [['month', '月度'], ['quarter', '季度']].map(function (t) {
        return '<button type="button" class="pf-seg-btn' + (ptype === t[0] ? ' active' : '') + '" data-xc2="pfTrendType" data-arg="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</span>';

    if (!rows.length) {
      return { title: '绩效指标时间趋势', sub: '当前筛选范围内暂无指标快照数据', body: seg + XR2.empty('暂无趋势数据'), legend: '' };
    }

    /* 四指标卡片（每个指标一张柱状图，避免多线挤在一起） */
    var cardsHtml = '<div class="pf-tr-cards">' + TREND_KPIS.filter(function (k) { return activeTypes[k.type]; }).map(function (k) {
      var lastR = rows[rows.length - 1], prevR = rows.length > 1 ? rows[rows.length - 2] : null;
      var v = lastR.vals[k.type], pv = prevR ? prevR.vals[k.type] : null;
      var m = lastR.meta[k.type], plan = m ? m.plan : 0;
      var diff = (v !== null && pv !== null) ? v - pv : null;
      var badge = plan > 0 && v !== null
        ? (v >= plan ? '<span class="pf-tr-badge ok">达标</span>' : '<span class="pf-tr-badge warn">未达标</span>')
        : '<span class="pf-tr-badge muted">监测指标</span>';
      var peak = rows.reduce(function (b, r) { return (r.vals[k.type] !== null && (b === null || r.vals[k.type] > b.vals[k.type])) ? r : b; }, null);
      return '<div class="pf-tr-card" style="border-top:3px solid ' + k.color + '">' +
        '<div class="pf-tr-card-hd"><b>' + k.label + '</b>' + badge + '</div>' +
        '<div class="pf-tr-card-val"><span' + (v !== null && m ? kpiCalcAttr(k.type, m, v.toFixed(1) + '%') + ' class="pf-has-calc"' : '') + '>' + (v !== null ? v.toFixed(1) + '%' : '—') + '</span>' +
          (diff !== null ? '<em class="' + (Math.abs(diff) < 0.05 ? 'flat' : diff > 0 ? 'up' : 'down') + '">' + (diff >= 0 ? '+' : '') + diff.toFixed(1) + ' pp</em>' : '') + '</div>' +
        '<div class="pf-tr-card-meta">' + (plan > 0 ? '目标 ' + plan + '%（虚线）· ' : '') + (m && m.den ? '分子 ' + m.num + ' / 分母 ' + m.den + ' 人' : '暂无分子分母') +
          (peak ? ' · 峰值 ' + peak.vals[k.type].toFixed(1) + '%（' + periodShow(peak.period) + '）' : '') + '</div>' +
        trendBarChart(k, rows) + '</div>';
    }).join('') + '</div>';

    /* 明细表 */
    var thead = '<thead><tr><th>统计周期</th>' + TREND_KPIS.filter(function (k) { return activeTypes[k.type]; }).map(function (k) {
      return '<th class="pf-num">' + k.label + '</th><th class="pf-num">环比</th>';
    }).join('') + '</tr></thead>';
    var tbody = rows.map(function (r, i) {
      var prev = i > 0 ? rows[i - 1] : null;
      return '<tr><td class="pf-date"><b>' + E(periodShow(r.period)) + '</b></td>' + TREND_KPIS.filter(function (k) { return activeTypes[k.type]; }).map(function (k) {
        var v = r.vals[k.type], m = r.meta[k.type];
        var diff = (prev && v !== null && prev.vals[k.type] !== null) ? v - prev.vals[k.type] : null;
        var cls = diff === null || Math.abs(diff) < 0.05 ? 'pf-muted' : diff > 0 ? 'pf-good' : 'pf-watch';
        return '<td class="pf-num"><b' + (m ? kpiCalcAttr(k.type, m, v !== null ? v.toFixed(1) + '%' : '—') + ' class="pf-has-calc"' : '') + '>' + (v !== null ? v.toFixed(1) + '%' : '—') + '</b></td>' +
          '<td class="pf-num ' + cls + '">' + (diff !== null && Math.abs(diff) >= 0.05 ? (diff > 0 ? '+' : '') + diff.toFixed(1) + ' pp' : '—') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var table = '<div class="pf-tr-tbl-title">各期绩效指标与环比变化</div><div class="pf-table-wrap pf-tr-table-wrap"><table class="pf-table">' + thead + '<tbody>' + tbody + '</tbody></table></div>';

    var scopeNote = !td.scoped ? ' · 所选地区暂无历史指标批次，展示全部地区汇总' : '';
    var body = '<div class="pf-viewbar">' + seg +
      '<span style="flex:1;min-width:0">数据来源：绩效指标库' + (ptype === 'month' ? '月度' : '季度') + '快照' + (SF.region ? ' · 地区：' + E(SF.region) : '') + scopeNote + '</span>' +
      '<button type="button" class="btn btn-outline btn-sm" data-xc2="pfTrendExport">导出趋势 CSV</button></div>' +
      '<div class="pf-tr-wrap">' +
      '<div class="pf-tr-chart-title">各绩效指标随时间变化（柱高 = 指标值，虚线 = 目标值，悬停柱体或占比查看计算过程）</div>' +
      cardsHtml + table +
      '<div class="pf-tr-summary">' + E(trendSummaryText(rows, activeTypes)) + '</div>' +
      '</div>';
    return {
      title: '绩效指标时间趋势',
      sub: '按' + (ptype === 'month' ? '月度' : '季度') + '对比参与率、筛查完成率、阳性率、转诊率的变化趋势与目标达成情况',
      body: body, legend: ''
    };
  }

  /* ---------------- 页面：绩效统计 ---------------- */
  function renderStats() {
    ensureStatCascHook();
    ensurePfCalcTip();
    var rows = XC2.db.records.filter(matched);
    var periodTypeOpts = [['', '全部'], ['month', '月度'], ['quarter', '季度']];
    var periodValues = DF.periodType ? periodOptions(DF.periodType) : [];
    var labels = typeof getRegionSelected === 'function' ? getRegionSelected(REG_CASC_KEY).map(function (r) { return r.label; }) : [];
    DF.region = labels.join(' / ');
    var orgOpts = uniq(function (r) { return r.assessmentOrg; }).filter(function (o) { return regionLabelsMatchOrg(o, labels); });
    var fields = [
      { id: 'periodType', label: '统计周期类型', options: periodTypeOpts },
      { id: 'periodValue', label: '统计周期', options: periodValues.map(function (p) { return [p, periodLabel(p, DF.periodType)]; }) },
      { id: 'regionCasc', label: '所属地区', custom: true },
      { id: 'assessmentOrg', label: '问卷评估机构', options: orgOpts }
    ];
    var activeDraft = fields.filter(function (f) { return DF[f.id]; }).length + (DF.region ? 1 : 0);
    var cascHtml = typeof renderRegionCascader === 'function'
      ? renderRegionCascader(REG_CASC_KEY)
      : '<select><option value="">全部地区</option></select>';
    var filters = '<div class="filter-bar xc2-filter pf-filter-compact">' + fields.map(function (f) {
      if (f.custom) return '<div class="form-group pf-casc-group"><label>' + E(f.label) + '</label>' + cascHtml + '</div>';
      var cur = DF[f.id] || '';
      var allLabel = f.id === 'periodValue' && !DF.periodType ? '先选周期类型' : f.id === 'periodValue' ? '全部' + periodTypeLabel(DF.periodType) : '全部';
      var optsHtml = '<option value="">' + E(allLabel) + '</option>' + f.options.map(function (o) {
        var val = Array.isArray(o) ? o[0] : o, label = Array.isArray(o) ? o[1] : o;
        return '<option value="' + E(val) + '"' + (String(val) === String(cur) ? ' selected' : '') + '>' + E(label) + '</option>';
      }).join('');
      return '<div class="form-group"><label for="pf-' + f.id + '">' + E(f.label) + '</label>' +
        '<select id="pf-' + f.id + '"' + (f.id === 'periodValue' && !DF.periodType ? ' disabled' : '') +
        ' onchange="xc2StatField(\'' + f.id + '\',this.value)">' + optsHtml + '</select></div>';
    }).join('') +
      (activeDraft ? '<button type="button" class="xc2-clear-filter" onclick="xc2StatFieldClear()">清除筛选</button>' : '') +
      '<div class="filter-actions">' +
      '<button type="button" class="btn btn-outline" data-xc2="pfReset" title="统计周期按问卷评估时间归属月度（YYYY-MM）或季度（YYYYQn）统计">重置</button>' +
      '<button type="button" class="btn btn-primary" data-xc2="pfQuery">查询统计</button>' +
      '<button type="button" class="btn btn-outline" data-xc2="idxExport">导出明细</button>' +
      '</div></div>';

    var def = VIEWS.filter(function (v) { return v.key === PV.view; })[0] || VIEWS[0];
    var built = def.key === 'detail' ? viewDetail(rows) : viewTrend(rows);
    var tabs = '<div class="pf-viewtabs" role="tablist" aria-label="统计视图">' + VIEWS.map(function (v) {
      var on = v.key === def.key;
      return '<button type="button" role="tab" aria-selected="' + on + '" class="pf-viewtab' + (on ? ' active' : '') +
        '" data-xc2="pfView" data-arg="' + v.key + '">' + E(v.label) + '</button>';
    }).join('') + '</div>';
    var queryMeta = PV.queryAt
      ? '<div class="pf-query-meta"><span>查询人：<b>' + E(PV.queryBy || '—') + '</b></span><span>查询时间：<b>' + E(PV.queryAt) + '</b></span></div>'
      : '';
    var card = '<div class="pf-card"><div class="pf-card-hd"><div class="pf-card-title">' + E(built.title) +
      '<span class="pf-sub">' + E(built.sub) + '</span></div><div class="pf-card-tools">' + tabs + '</div></div>' +
      built.body + built.legend + '</div>';
    return '<div class="pf-page">' + filters + queryMeta + card + '</div>';
  }

  /* ---------------- 页面：结果字段取值口径 ---------------- */
  function renderEnums() {
    var records = XC2.db.records;
    var labels = { assessmentResult: '评估结果', lungResult: '肺癌筛查结果', colonoscopyResult: '结肠镜结果', colorectalPathology: '结直肠癌病理结果' };
    var keys = Object.keys(ENUMS);
    var totalVals = 0, rows = keys.map(function (key) {
      var vals = ENUMS[key] || [];
      totalVals += vals.length;
      var chips = vals.map(function (v) {
        var n = records.filter(function (r) { return r[key] === v; }).length;
        return '<span class="pf-enum"><b>' + E(v) + '</b><small>' + E(CODE[key + '|' + v] || '') + '</small><em>' + n + ' 条</em></span>';
      }).join('');
      return '<tr><td><b>' + E(labels[key] || key) + '</b><small class="pf-code">' + E(key) + '</small></td>' +
        '<td class="pf-num">' + vals.length + '</td><td><div class="pf-enum-list">' + chips + '</div></td></tr>';
    }).join('');
    var table = '<div class="pf-table-wrap"><table class="pf-table pf-table--enums"><thead><tr>' +
      '<th>结果字段</th><th class="pf-num">约定取值数</th><th>约定取值 · 参考码 · 当前记录数</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    var legend = '<div class="pf-legend"><span>共 ' + keys.length + ' 个结果字段、' + totalVals + ' 个约定取值</span>' +
      '<span>P01–P16 为对接清单序号占位参考码，接口编码由双方最终确认</span>' +
      '<span style="margin-left:auto">当前记录 ' + fmtNum(records.length) + ' 条</span></div>';
    return '<div class="pf-page"><div class="pf-card"><div class="pf-card-hd"><div class="pf-card-title">结果字段取值口径' +
      '<span class="pf-sub">清单约定的 4 个结果字段取值参考与当前全量记录中的取值条数</span></div></div>' + table + legend + '</div></div>';
  }

  function sectionTabsHtml() {
    var tabs = [{ key: 'stats', label: '绩效统计' }, { key: 'enums', label: '取值口径' }];
    return '<div class="pf-section-tabs" role="tablist" aria-label="页面分区">' + tabs.map(function (t) {
      var on = ST.section === t.key;
      return '<button type="button" role="tab" aria-selected="' + on + '" class="pf-section-tab' + (on ? ' active' : '') +
        '" data-xc2="pfSection" data-arg="' + t.key + '">' + t.label + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 操作 ---------------- */
  var A = XR2.actions = XR2.actions || {};
  A.pfSection = function (s) {
    if (s !== 'stats' && s !== 'enums') return;
    ST.section = s;
    XR2.rerender();
  };
  A.pfView = function (v) {
    if (!VIEWS.some(function (it) { return it.key === v; })) return;
    PV.view = v; PV.hl = '';
    XR2.rerender();
  };
  A.pfSort = function (k) {
    if (!DETAIL_KEYS[k]) return;
    if (PV.sortKey === k) PV.sortDir = PV.sortDir === 'desc' ? 'asc' : 'desc';
    else { PV.sortKey = k; PV.sortDir = 'desc'; }
    XR2.rerender();
  };
  A.pfRow = function (arg) {
    var key = arg;
    try { key = decodeURIComponent(arg); } catch (e) { /* 保持原值 */ }
    PV.hl = PV.hl === key ? '' : key;
    XR2.rerender();
  };
  A.pfTrendType = function (t) {
    if (t !== 'month' && t !== 'quarter') return;
    PV.trendPType = t;
    XR2.rerender();
  };
  A.pfTrendToggle = function (type) {
    if (!PV.trendTypes) PV.trendTypes = {};
    var count = 0;
    Object.keys(PV.trendTypes).forEach(function (k) { if (PV.trendTypes[k]) count++; });
    if (PV.trendTypes[type] && count <= 1) { toast('至少保留一个对比指标'); return; }
    PV.trendTypes[type] = !PV.trendTypes[type];
    XR2.rerender();
  };
  A.pfTrendExport = function () {
    var rows = trendData().rows;
    var active = TREND_KPIS.filter(function (k) { return !PV.trendTypes || PV.trendTypes[k.type]; });
    var headers = ['统计周期'];
    active.forEach(function (k) { headers.push(k.label, '分子人数', '分母人数', '环比(pp)', '目标值(%)'); });
    var data = rows.map(function (r, i) {
      var prev = i > 0 ? rows[i - 1] : null;
      var line = [r.period];
      active.forEach(function (k) {
        var v = r.vals[k.type], m = r.meta[k.type];
        var diff = (prev && v !== null && prev.vals[k.type] !== null) ? (v - prev.vals[k.type]).toFixed(1) : '';
        line.push(v !== null ? v.toFixed(1) : '', m ? m.num : '', m ? m.den : '', diff, m && m.plan ? m.plan : '');
      });
      return line;
    });
    XC2.toCsv('绩效指标时间趋势.csv', headers, data);
    toast('已导出绩效指标趋势');
  };

  A.pfQuery = function () {
    Object.keys(SF).forEach(function (k) { SF[k] = DF[k] || ''; });
    PV.hl = '';
    PV.queryBy = operatorName();
    PV.queryAt = nowStamp();
    XR2.rerender();
    toast('已按当前条件查询（查询人：' + PV.queryBy + '，查询时间：' + PV.queryAt + '）');
  };
  A.pfReset = function () {
    Object.keys(SF).forEach(function (k) { SF[k] = ''; DF[k] = ''; });
    clearRegionSel();
    PV.hl = '';
    PV.queryBy = '';
    PV.queryAt = '';
    XR2.rerender();
    toast('筛选条件已重置');
  };
  A.idxExport = function () {
    var rows = XC2.db.records.filter(matched);
    var list = sortPerfRows(perfRows(rows));
    var t = totalsOf(rows);
    var usePeriod = SF.periodType === 'month' || SF.periodType === 'quarter';
    var headers = (usePeriod ? ['统计周期'] : []).concat(['序号', '地区', '问卷评估机构', '评估人数', '高危人数', '高危占比', '已筛查人数', '筛查完成率', '阳性人数', '阳性率', '转诊人数', '转诊率']);
    var data = list.map(function (g, i) {
      return (usePeriod ? [g.period] : []).concat([i + 1, g.region, g.org, g.total, g.high, pct(g.highRate), g.screened, pct(g.completion), g.pos, pct(g.posRate), g.referred, pct(g.refRate)]);
    });
    data.push((usePeriod ? ['全部周期'] : []).concat(['—', '合计', '—', t.total, t.high, pct(t.highRate), t.screened, pct(t.completion), t.pos, pct(t.posRate), t.referred, pct(t.refRate)]));
    XC2.toCsv('筛查绩效统计分析' + (SF.periodValue ? '_' + SF.periodValue : '') + '.csv', headers, data);
    toast('已导出 ' + list.length + ' 条绩效明细');
  };

  /* ---------------- 保存统计（保存筛选条件 + 统计结果快照） ---------------- */
  var SAVED_STAT_KEY = 'xc2-pf-saved-stats-v1';
  function savedStatsLoad() {
    try {
      var arr = JSON.parse(localStorage.getItem(SAVED_STAT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function savedStatsSave(arr) {
    try { localStorage.setItem(SAVED_STAT_KEY, JSON.stringify(arr.slice(0, 50))); return true; }
    catch (e) { toast('本地存储空间不足，保存失败', 'error'); return false; }
  }
  function currentDraftFilters() {
    var f = {};
    Object.keys(DF).forEach(function (k) { f[k] = DF[k] || ''; });
    if (typeof getRegionSelected === 'function') f.region = getRegionSelected(REG_CASC_KEY).map(function (r) { return r.label; }).join(' / ');
    return f;
  }
  function filterSummaryText(f) {
    var names = { periodType: '周期类型', periodValue: '统计周期', region: '所属地区', assessmentOrg: '评估机构' };
    var labels = { month: '月度', quarter: '季度' };
    var parts = [];
    Object.keys(names).forEach(function (k) {
      if (!f[k]) return;
      parts.push(names[k] + '：' + (k === 'periodType' ? (labels[f[k]] || f[k]) : f[k]));
    });
    return parts.length ? parts.join('；') : '全部条件（未设置筛选）';
  }
  function currentDataSourceBatch() {
    var records = XC2.db.records || [];
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes());
    return {
      batchId: 'XC2-' + stamp,
      recordCount: records.length,
      capturedAt: now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes())
    };
  }
  function savedStatBatch(it) {
    var b = it && it.snapshot && it.snapshot.batch;
    if (b && b.batchId) return b.batchId + '（数据源 ' + (b.recordCount || 0) + ' 条评估记录）';
    var t = String(it && it.time || '').replace(/[^0-9]/g, '').slice(0, 12);
    var n = it && it.snapshot && it.snapshot.summary ? it.snapshot.summary.total : 0;
    return (t ? 'XC2-' + t : '未记录') + '（数据源 ' + (n || 0) + ' 条评估记录）';
  }
  function snapshotOfFilters(f, viewKey, batch) {
    var prevSF = SF;
    SF = {};
    Object.keys(prevSF).forEach(function (k) { SF[k] = f[k] || ''; });
    try {
      var rows = XC2.db.records.filter(matched);
      var t = totalsOf(rows);
      var detail = sortPerfRows(perfRows(rows));
      return {
        view: viewKey || PV.view || 'detail',
        detailVersion: 'region-org',
        batch: batch || currentDataSourceBatch(),
        summary: { total: t.total, high: t.high, highRate: pct(t.highRate), screened: t.screened, completion: pct(t.completion), pos: t.pos, posRate: pct(t.posRate), referred: t.referred, refRate: pct(t.refRate) },
        detail: detail.map(function (g) {
          return [g.period || '—', g.region, g.org, g.total, g.high, pct(g.highRate), g.screened, pct(g.completion), g.pos, pct(g.posRate), g.referred, pct(g.refRate)];
        }),
        trendText: '',
        trendRows: (function () {
          var items = kpiStoreItems().filter(function (it) { return it.periodType === 'month'; });
          return items.length ? trendData().rows : [];
        })()
      };
    } finally {
      SF = prevSF;
    }
  }
  A.pfSaveStat = function () {
    var f = currentDraftFilters(), batch = currentDataSourceBatch(), snap = snapshotOfFilters(f, null, batch);
    var viewLabel = ({ detail: '绩效明细', trend: '时间趋势' })[snap.view] || '绩效明细';
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var defaultName = '全部癌种_' + (f.periodValue || (f.periodType ? (f.periodType === 'month' ? '全部月度' : '全部季度') : '全部周期')) + '_' + pad(now.getHours()) + pad(now.getMinutes());
    var body = '<div style="display:flex;flex-direction:column;gap:12px;font-size:13px;color:#1f2329">' +
      '<div class="form-group"><label style="font-weight:600">统计名称</label><input id="pss-name" type="text" maxlength="60" value="' + E(defaultName) + '" placeholder="给这组统计起个名字" style="height:34px"></div>' +
      '<div><div style="color:#64748b;margin-bottom:4px;font-size:12px">保存的筛选条件</div><div style="padding:8px 10px;background:#f8fafc;border-radius:4px;line-height:1.6">' + E(filterSummaryText(f)) + '</div></div>' +
      '<div style="font-size:12px;color:#64748b">数据源批次：<b>' + E(batch.batchId) + '</b>（数据源 ' + batch.recordCount + ' 条评估记录）</div>' +
      '<div><div style="color:#64748b;margin-bottom:4px;font-size:12px">当前统计结果快照（' + viewLabel + '）</div>' +
      '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center">' +
      [['评估人数', snap.summary.total], ['高危人数', snap.summary.high], ['已筛查人数', snap.summary.screened], ['阳性率', snap.summary.posRate]].map(function (it) {
        return '<div style="padding:8px 4px;background:#f0f6ff;border-radius:4px"><div style="font-size:12px;color:#64748b">' + it[0] + '</div><b style="font-size:17px;color:#165dff">' + E(String(it[1])) + '</b></div>';
      }).join('') + '</div></div>' +
      '<div style="font-size:12px;color:#86909c">提示：上方筛选下拉框刚改过但未点「查询统计」的，也会按当前下拉框内容保存。</div></div>';
    var m = QCC.modal({
      title: '保存统计', body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button><button type="button" class="btn btn-primary" id="pss-ok">确认保存</button>',
      onMount: function (box) {
        box.querySelector('#pss-ok').addEventListener('click', function () {
          var name = String(box.querySelector('#pss-name').value || '').trim();
          if (!name) { toast('请填写统计名称', 'error'); return; }
          var arr = savedStatsLoad();
          arr.unshift({
            id: 'PS' + Date.now().toString(36),
            name: name,
            time: now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()),
            filters: f, snapshot: snap
          });
          if (savedStatsSave(arr)) {
            m.close();
            XR2.rerender();
            toast('已保存统计「' + name + '」，可在右上角「已保存统计」中查看');
          }
        });
      }
    });
  };
  A.pfSavedList = function () {
    var arr = savedStatsLoad();
    var body = arr.length
      ? '<div style="display:flex;flex-direction:column;gap:10px">' + arr.map(function (it) {
          var s = it.snapshot && it.snapshot.summary || {};
          return '<div style="border:1px solid #e5e9ef;border-radius:6px;padding:10px 12px;background:#fff" data-pss-row="' + E(it.id) + '">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><b style="font-size:13.5px;color:#1f2329">' + E(it.name) + '</b>' +
            '<span style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button type="button" class="btn btn-primary btn-xs" data-pss-act="apply" data-pss-id="' + E(it.id) + '">应用到当前页</button>' +
            '<button type="button" class="btn btn-outline btn-xs" data-pss-act="view" data-pss-id="' + E(it.id) + '">查看快照</button>' +
            '<button type="button" class="btn btn-outline btn-xs" data-pss-act="export" data-pss-id="' + E(it.id) + '">导出</button>' +
            '<button type="button" class="btn btn-danger btn-xs" data-pss-act="del" data-pss-id="' + E(it.id) + '">删除</button></span></div>' +
            '<div style="margin-top:6px;font-size:12px;color:#64748b">保存时间：' + E(it.time) + ' · ' + E(filterSummaryText(it.filters || {})) + '</div>' +
            '<div style="margin-top:5px;font-size:12px;color:#64748b">数据源批次：<b>' + E(savedStatBatch(it)) + '</b></div>' +
            '<div style="margin-top:5px;font-size:12px;color:#4e5969">快照结果：评估 ' + (s.total || 0) + ' 人 · 高危 ' + (s.high || 0) + ' 人（' + E(s.highRate || '0%') + '）· 已筛查 ' + (s.screened || 0) + ' 人 · 阳性率 ' + E(s.posRate || '0%') + '</div></div>';
        }).join('') + '</div>'
      : '<div style="padding:28px 0;text-align:center;color:#86909c">暂无已保存的统计。设置好筛选条件后，点击「★ 保存统计」即可保存。</div>';
    var m = QCC.modal({
      title: '已保存统计（' + arr.length + '）', wide: true, body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>',
      onMount: function (box) {
        box.addEventListener('click', function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest('[data-pss-act]') : null;
          if (!b) return;
          var id = b.getAttribute('data-pss-id'), act = b.getAttribute('data-pss-act');
          var list = savedStatsLoad(), it = list.filter(function (x) { return x.id === id; })[0];
          if (!it) return;
          if (act === 'del') {
            list = list.filter(function (x) { return x.id !== id; });
            savedStatsSave(list); m.close(); A.pfSavedList(); XR2.rerender();
          } else if (act === 'apply') {
            var f = it.filters || {};
            Object.keys(DF).forEach(function (k) { DF[k] = f[k] || ''; });
            Object.keys(SF).forEach(function (k) { SF[k] = f[k] || ''; });
            clearRegionSel();
            if (f.region && typeof setRegionSelected === 'function') {
              setRegionSelected(REG_CASC_KEY, f.region.split(' / ').map(function (lb) { return { label: lb, value: lb }; }));
            }
            if (it.snapshot && it.snapshot.view) PV.view = it.snapshot.view;
            PV.queryBy = operatorName();
            PV.queryAt = nowStamp();
            ST.section = 'stats';
            m.close(); XR2.rerender();
            toast('已应用保存的统计「' + it.name + '」');
          } else if (act === 'view') {
            var det = (it.snapshot && it.snapshot.detail) || [];
            var isRegionOrg = !!(it.snapshot && it.snapshot.detailVersion === 'region-org');
            var hasCancerCol = !isRegionOrg && det.length && det[0].length >= 12;
            var hasRegionCol = isRegionOrg;
            var numStart = (hasRegionCol || hasCancerCol) ? 3 : 2;
            var snapHead = '<tr><th>周期</th>' + (hasRegionCol ? '<th>地区</th>' : '') + '<th>问卷评估机构</th>' + (hasCancerCol ? '<th>癌种</th>' : '') + '<th>评估人数</th><th>高危人数</th><th>高危占比</th><th>已筛查</th><th>完成率</th><th>阳性人数</th><th>阳性率</th><th>转诊人数</th><th>转诊率</th></tr>';
            var vBody = '<div style="margin-bottom:10px;font-size:12.5px;color:#475569">数据源批次：<b>' + E(savedStatBatch(it)) + '</b><br>筛选条件：' + E(filterSummaryText(it.filters || {})) + '<br>保存时间：' + E(it.time) + '</div>' +
              (det.length ? '<div style="overflow:auto;max-height:380px"><table class="pf-table" style="min-width:860px"><thead>' + snapHead + '</thead><tbody>' +
                det.map(function (r) { return '<tr>' + r.map(function (c, ci) { return '<td' + (ci >= numStart ? ' class="pf-num"' : '') + '>' + E(String(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<div style="color:#86909c">保存时筛选范围内无明细记录</div>');
            QCC.modal({ title: '统计快照 · ' + it.name, wide: true, body: vBody, foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' });
          } else if (act === 'export') {
            var det2 = (it.snapshot && it.snapshot.detail) || [];
            var isRegionOrg2 = !!(it.snapshot && it.snapshot.detailVersion === 'region-org');
            var hasCancerCol2 = !isRegionOrg2 && det2.length && det2[0].length >= 12;
            var hasRegionCol2 = isRegionOrg2;
            var expHead = ['周期'].concat(hasRegionCol2 ? ['地区'] : [], ['问卷评估机构'], hasCancerCol2 ? ['参与评估癌种'] : [], ['评估人数', '高危人数', '高危占比', '已筛查人数', '筛查完成率', '阳性人数', '阳性率', '转诊人数', '转诊率']);
            XC2.toCsv('保存的统计_' + it.name + '.csv', expHead, det2);
          }
        });
      }
    });
  };

  /* ---------------- 页面注册 ---------------- */
  XR2.register('xc2-performance', function () {
    var enums = ST.section === 'enums';
    var body = enums ? renderEnums() : renderStats();
    var sub = enums
      ? '4 个结果字段的约定取值与当前记录量，接口编码以双方最终确认为准。'
      : '按地区、问卷评估机构与人群特征对比高危检出及筛查完成情况，用于绩效横向比较与改进排序。';
    var saveBtns = '<button type="button" class="btn btn-primary btn-sm" data-xc2="pfSaveStat">★ 保存统计</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-xc2="pfSavedList">已保存统计（' + savedStatsLoad().length + '）</button>';
    return XR2.page({
      id: 'xc2-performance', title: '统计分析', sub: sub,
      actions: '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">' + saveBtns + sectionTabsHtml() + '</div>', body: body
    });
  });
})();
