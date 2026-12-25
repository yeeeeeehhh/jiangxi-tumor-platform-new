/* ============================================================================
 * xc2-assessment.js — 筛查中心2 · 问卷评估与高危人群筛查明细
 *
 * 严格按《江西省癌症筛查平台数据对接清单 V1.0》的 15 个业务字段设计：
 *   序号 / 姓名 / 性别 / 年龄 / 身份证号 / 手机号 / 问卷评估编号 /
 *   问卷评估时间 / 问卷评估机构 / 参与评估癌种 / 评估结果 /
 *   筛查时间 / 筛查机构 / 肺癌筛查结果 / 结肠镜结果 / 结直肠癌病理结果 / 操作
 * 以「问卷评估编号」为唯一键，支持 CSV 导入、下载模板、新增/编辑、详情、导出。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, FIELDS = XC2.FIELDS, ENUMS = XC2.DOCKING_ENUMS;

  /* 三个检查项目（评估维度）与结果字段一一对应 */
  var PROJECTS = [
    { value: 'lungResult', label: '肺癌筛查' },
    { value: 'colonoscopyResult', label: '结肠镜' },
    { value: 'colorectalPathology', label: '结直肠癌病理' }
  ];
  var F = { keyword: '', project: '', mode: '' };
  if (XC2.db.ui && XC2.db.ui.asmF2) {
    ['keyword', 'project', 'mode'].forEach(function (k) {
      if (typeof XC2.db.ui.asmF2[k] === 'string') F[k] = XC2.db.ui.asmF2[k];
    });
  }
  if (F.project && !PROJECTS.some(function (p) { return p.value === F.project; })) F.project = '';
  if (F.mode !== '问卷' && F.mode !== '筛查') F.mode = '';
  /* 高危因素分析 · 热力图列维度（年龄组 / 性别 / 地区） */
  var XA = { heatDim: 'age', groupsDim: 'region', groupsVal: '', trendGran: 'month', trendFrom: '', trendTo: '' };
  var xaModal = null;
  if (XC2.db.ui && ['age', 'gender', 'region'].indexOf(XC2.db.ui.asmHeatDim) >= 0) XA.heatDim = XC2.db.ui.asmHeatDim;
  function saveF() { XC2.db.ui = XC2.db.ui || {}; XC2.db.ui.asmF2 = F; XC2.save(); }
  function changeF(k, v) { F[k] = v; saveF(); XR2.rerender(); }
  function clearF() { XR2.clearFilter(F); saveF(); XR2.rerender(); }
  window.xc2AsmFilter = changeF;
  window.xc2AsmFilterClear = clearF;

  function enterPool(r) {
    return r.assessmentResult === '高危' || XC2.isScreeningHighRisk(r);
  }
  function poolRecords() {
    return XC2.db.records.filter(enterPool);
  }

  function matched(r) {
    if (F.keyword) {
      var kw = F.keyword.trim().toLowerCase();
      var hay = [r.name, r.idCard, r.phone, r.assessmentNo, r.assessmentOrg, r.screeningOrg].join(' ').toLowerCase();
      if (hay.indexOf(kw) < 0) return false;
    }
    if (F.project && !String(r[F.project] || '').trim()) return false;
    if (F.mode === '问卷') {
      if (!r.assessmentResult) return false;
    } else if (F.mode === '筛查') {
      if (!XC2.hasScreeningRecord(r)) return false;
    }
    return true;
  }
  function cancerTypes() {
    return Array.from(new Set(XC2.db.records.map(function (r) { return r.cancerType; }).filter(Boolean))).sort();
  }
  function resultBadge(v) {
    if (!v) return '<span class="xc2-muted">—</span>';
    return XR2.badge(v, v === '高危' ? 'badge-danger' : 'badge-success');
  }
  /* 高危依据：筛查结果命中任一高风险值优先记为「筛查」；否则问卷评估为高危记为「问卷」；均不满足则无 */
  function highRiskBasis(r) {
    if (XC2.isScreeningHighRisk(r)) return '筛查';
    if (r.assessmentResult === '高危') return '问卷';
    return '';
  }
  function highRiskBasisBadge(r) {
    var b = highRiskBasis(r);
    if (!b) return '<span class="xc2-muted">—</span>';
    return XR2.badge(b, b === '筛查' ? 'badge-warning' : 'badge-info');
  }
  /* 修正评估结果入口对所有角色直接开放；每次修正记录修改人、时间与修正前后取值 */
  function openResultFix(no) {
    var r = XC2.db.records.filter(function (x) { return x.assessmentNo === no; })[0];
    if (!r) return;
    var opts = ENUMS.assessmentResult.map(function (o) {
      return '<option value="' + E(o) + '"' + (o === r.assessmentResult ? ' selected' : '') + '>' + E(o) + '</option>';
    }).join('');
    var body = '<div class="xc2-callout" style="margin:0 0 12px">保存后将记录修改人、修改时间及修正前后取值。</div>' +
      '<dl class="xc2-kv" style="margin-bottom:12px"><dt>姓名</dt><dd>' + E(r.name) + '</dd>' +
      '<dt>问卷评估编号</dt><dd>' + E(r.assessmentNo) + '</dd>' +
      '<dt>当前评估结果</dt><dd>' + resultBadge(r.assessmentResult) + '</dd>' +
      (r.assessmentResultEditedAt ? '<dt>最近修正</dt><dd>' + E((r.assessmentResultEditedBy || '—') + ' · ' + XC2.fmtDateTime(r.assessmentResultEditedAt)) + '</dd>' : '') + '</dl>' +
      '<div class="xc2-form-grid"><div><label class="req">修正为</label><select id="xc2a-fix-result">' + opts + '</select></div>' +
      '<div class="full"><label>修正原因（选填）</label><textarea id="xc2a-fix-reason" style="min-height:70px" placeholder="如：录入错误、问卷复核后更正"></textarea></div></div>';
    var m = QCC.modal({
      title: '修正评估结果 · ' + r.assessmentNo, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2a-fix-save">保存修正</button>'
    });
    m.el.querySelector('#xc2a-fix-save').addEventListener('click', function () {
      var nv = m.el.querySelector('#xc2a-fix-result').value;
      var reason = String(m.el.querySelector('#xc2a-fix-reason').value || '').trim();
      if (!nv || nv === r.assessmentResult) { toast('新评估结果与当前一致，无需修正', 'error'); return; }
      var old = r.assessmentResult || '';
      var at = XC2.nowIso(), by = XC2.role();
      var logs = Array.isArray(r.assessmentResultChangeLog) ? r.assessmentResultChangeLog.slice() : [];
      logs.push({ from: old, to: nv, by: by, at: at, reason: reason });
      r.assessmentResultChangeLog = logs;
      r.assessmentResultEditedBy = by;
      r.assessmentResultEditedAt = at;
      r.updatedBy = by;
      r.updatedAt = at;
      r.assessmentResult = nv;
      XC2.upsertRecord(r);
      toast('评估结果已由「' + old + '」修正为「' + nv + '」，已记录修改人和时间');
      m.close();
      XR2.rerender();
    });
  }
  function cell(v, cls) {
    if (v == null || v === '') return '<td class="' + (cls || '') + '"><span class="xc2-muted">—</span></td>';
    return '<td class="' + (cls || '') + '">' + E(v) + '</td>';
  }

  /* ================= 高危因素分析（趋势 / 人群占比 / 热力分布） ================= */
  var XA_AGE_ORDER = ['45岁以下', '45–54岁', '55–64岁', '65–74岁', '75岁及以上', '未填写'];
  var XA_GENDER_ORDER = ['男', '女', '未填写'];
  var XA_HEAT_DIMS = [{ key: 'age', label: '年龄组' }, { key: 'gender', label: '性别' }, { key: 'region', label: '地区' }];
  var XA_PALETTE = ['#2563eb', '#14b8a6', '#f59e0b', '#8b5cf6', '#ec4899', '#0ea5e9', '#84cc16'];

  function injectAnalyticsCss() {
    if (document.getElementById('xa-style')) return;
    var st = document.createElement('style');
    st.id = 'xa-style';
    st.textContent = [
      '.xa-analytics{display:flex;flex-direction:column;gap:14px;margin-bottom:14px}',
      '.xa-analytics>.panel{margin-bottom:0}',
      '.xa-launch{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;margin-bottom:14px;border:1px solid var(--border,#e2e8f0);border-radius:10px;background:linear-gradient(90deg,#f8fbff,#fff)}',
      '.xa-launch-title{font-size:13px;font-weight:700;color:#1e293b}',
      '.xa-launch-hint{font-size:12px;color:#64748b;margin-top:3px}',
      '.xa-launch-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.xa-note{font-size:12px;color:#64748b;line-height:1.65;margin:0 0 9px}',
      '.xa-legend{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;font-size:12px;color:#475569;margin:0 0 4px}',
      '.xa-legend span{display:inline-flex;align-items:center;white-space:nowrap}',
      '.xa-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px}',
      '.xa-legend .xa-line{display:inline-block;width:20px;height:0;border-top:2px solid #16426b;margin-right:5px;position:relative}',
      '.xa-legend .xa-line:after{content:"";position:absolute;left:7px;top:-4px;width:6px;height:6px;border-radius:50%;background:#16426b}',
      '.xa-chart{width:100%;overflow-x:auto}',
      '.xa-svg{display:block;width:100%;min-width:640px;height:auto}',
      '.xa-dim-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}',
      '.xa-dim-card{border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:12px 14px;background:linear-gradient(180deg,#fbfdff,#fff);min-width:0}',
      '.xa-dim-head{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-bottom:11px}',
      '.xa-dim-title{font-size:13px;font-weight:700;color:#1e293b;white-space:nowrap}',
      '.xa-dim-sub{font-size:11px;color:#94a3b8;white-space:nowrap}',
      '.xa-rate-row{margin-bottom:10px}',
      '.xa-rate-row:last-child{margin-bottom:0}',
      '.xa-rate-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:4px}',
      '.xa-rate-name{color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}',
      '.xa-rate-val{color:#16426b;font-weight:700;font-family:var(--font-num,monospace);white-space:nowrap;flex:none}',
      '.xa-rate-track{height:8px;background:#eef2f7;border-radius:999px;overflow:hidden}',
      '.xa-rate-fill{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#60a5fa,#1d4ed8);transition:width .35s ease}',
      '.xa-rate-meta{font-size:11px;color:#94a3b8;margin-top:3px}',
      '.xa-heat-tools{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
      '.xa-seg{display:inline-flex;gap:4px;padding:3px;border-radius:8px;background:#f1f5f9}',
      '.xa-seg button{height:26px;padding:0 12px;border:0;border-radius:6px;background:transparent;color:#64748b;font-size:12px;cursor:pointer}',
      '.xa-seg button.active{background:#fff;color:#16426b;font-weight:700;box-shadow:0 1px 3px rgba(15,23,42,.12)}',
      '.xa-heat-wrap{overflow-x:auto}',
      '.xa-heat{width:100%;border-collapse:separate;border-spacing:4px;table-layout:fixed;min-width:560px}',
      '.xa-heat th{font-size:12px;font-weight:600;color:#475569;padding:6px 4px;text-align:center;white-space:nowrap}',
      '.xa-heat th.xa-heat-rowh{width:132px;text-align:left;padding-left:8px}',
      '.xa-heat td,.xa-heat th.xa-heat-row{padding:0;height:58px;border-radius:8px;vertical-align:middle}',
      '.xa-heat th.xa-heat-row{font-weight:600;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;padding:0 10px;text-align:left;white-space:normal;line-height:1.35}',
      '.xa-heat td{text-align:center;border:1px solid rgba(148,163,184,.18)}',
      '.xa-heat .xa-heat-cell{cursor:default;transition:transform .15s ease,box-shadow .15s ease}',
      '.xa-heat .xa-heat-cell:hover{box-shadow:0 0 0 2px rgba(37,99,235,.35);transform:translateY(-1px)}',
      '.xa-heat-num{display:block;font-size:16px;font-weight:800;line-height:1.1;font-family:var(--font-num,monospace)}',
      '.xa-heat-rate{display:block;font-size:10.5px;line-height:1.2;margin-top:3px;opacity:.92}',
      '.xa-heat-empty{color:#cbd5e1;font-size:14px}',
      '.xa-heat .xa-heat-total{background:#f8fafc!important;color:#16426b!important;border:1px dashed #cbd5e1}',
      '.xa-scale{display:flex;align-items:center;gap:7px;font-size:11px;color:#64748b;white-space:nowrap}',
      '.xa-scale-bar{width:110px;height:8px;border-radius:999px;background:linear-gradient(90deg,#eff6ff,#93c5fd,#3b82f6,#1e3a8a)}',
      '.xa-insight{margin-top:11px;padding:9px 12px;border-radius:8px;border-left:3px solid #2563eb;background:#f0f6ff;color:#1e3a5f;font-size:12px;line-height:1.7}',
      '@media(max-width:1050px){.xa-dim-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media(max-width:640px){.xa-dim-grid{grid-template-columns:1fr}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function xaHigh(r) { return r && r.assessmentResult === '高危'; }
  function xaPct(v) { return (v * 100).toFixed(1) + '%'; }
  function xaF1(n) { return Math.round(n * 10) / 10; }
  function xaNiceMax(v) { if (v <= 4) return 4; return Math.ceil(v / 4) * 4; }
  function xaRegionOf(org) {
    var s = String(org || '').trim();
    if (!s) return '未填写';
    var m = /([\u4e00-\u9fa5]{2,6}(?:区|县|旗))/.exec(s);
    return m ? m[1] : s;
  }
  function xaAgeGroupOf(age) {
    var s = String(age == null ? '' : age).trim();
    if (!s) return '未填写';
    var m = s.match(/\d+(?:\.\d+)?/);
    if (!m) return '未填写';
    var n = Number(m[0]);
    if (n < 45) return '45岁以下';
    if (n < 55) return '45–54岁';
    if (n < 65) return '55–64岁';
    if (n < 75) return '65–74岁';
    return '75岁及以上';
  }
  function xaGenderOf(r) { return r.gender || '未填写'; }
  function xaFactorOf(r) { return String(r.cancerType || '').trim() || '未填写'; }
  function xaDimKey(r, dim) {
    if (dim === 'gender') return xaGenderOf(r);
    if (dim === 'region') return xaRegionOf(r.assessmentOrg);
    return xaAgeGroupOf(r.age);
  }
  function xaPeriodKey(month, gran) {
    if (!month) return '未填写';
    if (gran === 'year') return month.slice(0, 4);
    if (gran === 'quarter') return month.slice(0, 4) + '-Q' + (Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1);
    return month;
  }
  function xaMonthOf(r) { return String(r.assessmentTime || '').trim().slice(0, 7); }
  function xaPctBar(p) { return '<span class="xc2-mini-track"><i style="width:' + Math.round(p * 100) + '%"></i></span>'; }
  function xaGroupRates(list, keyOf, order) {
    var map = {};
    list.forEach(function (r) {
      var k = keyOf(r) || '未填写';
      if (!map[k]) map[k] = { key: k, total: 0, high: 0 };
      map[k].total++;
      if (xaHigh(r)) map[k].high++;
    });
    var arr = Object.keys(map).map(function (k) {
      var g = map[k]; g.rate = g.total ? g.high / g.total : 0; return g;
    });
    arr.sort(function (a, b) {
      if (order) {
        var ia = order.indexOf(a.key), ib = order.indexOf(b.key);
        if (ia < 0) ia = 999;
        if (ib < 0) ib = 999;
        if (ia !== ib) return ia - ib;
      } else {
        if (b.high !== a.high) return b.high - a.high;
        if (b.rate !== a.rate) return b.rate - a.rate;
        if (b.total !== a.total) return b.total - a.total;
      }
      return a.key.localeCompare(b.key, 'zh-CN');
    });
    return arr;
  }
  function xaHeatColor(high, maxHigh) {
    if (!high) return { bg: '#f8fafc', fg: '#64748b' };
    var t = Math.pow(maxHigh ? high / maxHigh : 0, 0.72);
    var a = [239, 246, 255], b = [30, 58, 138], c = [];
    for (var i = 0; i < 3; i++) c.push(Math.round(a[i] + (b[i] - a[i]) * t));
    return { bg: 'rgb(' + c.join(',') + ')', fg: t >= 0.45 ? '#ffffff' : '#16426b' };
  }

  function renderTrend(rows) {
    var controls = '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' +
      '<div class="form-group"><label>统计粒度</label><select onchange="xc2AsmTrend(\'gran\',this.value)">' +
      [['month', '按月'], ['quarter', '按季度'], ['year', '按年']].map(function (o) {
        return '<option value="' + o[0] + '"' + (XA.trendGran === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-group"><label>开始月份</label><input type="month" value="' + E(XA.trendFrom) + '" onchange="xc2AsmTrend(\'from\',this.value)"></div>' +
      '<div class="form-group"><label>结束月份</label><input type="month" value="' + E(XA.trendTo) + '" onchange="xc2AsmTrend(\'to\',this.value)"></div></div>';
    var dated = rows.filter(function (r) {
      var t = String(r.assessmentTime || '').trim();
      if (!/^\d{4}-\d{2}/.test(t)) return false;
      var m = t.slice(0, 7);
      if (XA.trendFrom && m < XA.trendFrom) return false;
      if (XA.trendTo && m > XA.trendTo) return false;
      return true;
    });
    if (!dated.length) return controls + XR2.empty('当前筛选范围暂无可用于趋势分析的评估时间数据');
    var periods = {}, factorCount = {}, highTotal = 0;
    dated.forEach(function (r) {
      var key = xaPeriodKey(xaMonthOf(r), XA.trendGran);
      if (!periods[key]) periods[key] = { key: key, total: 0, high: 0, by: {} };
      var p = periods[key]; p.total++;
      if (xaHigh(r)) {
        var f = xaFactorOf(r);
        p.high++; p.by[f] = (p.by[f] || 0) + 1;
        factorCount[f] = (factorCount[f] || 0) + 1; highTotal++;
      }
    });
    var keys = Object.keys(periods).sort();
    keys.forEach(function (k) { periods[k].rate = periods[k].total ? periods[k].high / periods[k].total : 0; });
    var factors = Object.keys(factorCount).sort(function (a, b) { return factorCount[b] - factorCount[a] || a.localeCompare(b, 'zh-CN'); });
    var maxCount = 0;
    keys.forEach(function (k) { if (periods[k].high > maxCount) maxCount = periods[k].high; });
    var countMax = xaNiceMax(maxCount);
    var W = 960, H = 258, L = 48, R = 52, T = 28, B = 54;
    var plotW = W - L - R, plotH = H - T - B, base = H - B, band = plotW / keys.length;
    var bw = Math.max(10, Math.min(46, band * 0.46));
    var parts = ['<svg class="xa-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="高危因素随时间变化趋势组合图">'];
    for (var g = 0; g <= 4; g++) {
      var gy = T + plotH * g / 4;
      parts.push('<line x1="' + L + '" y1="' + xaF1(gy) + '" x2="' + (W - R) + '" y2="' + xaF1(gy) + '" stroke="' + (g === 4 ? '#cbd5e1' : '#e8eef6') + '"/>');
      parts.push('<text x="' + (L - 8) + '" y="' + xaF1(gy + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + Math.round(countMax * (1 - g / 4)) + '</text>');
      parts.push('<text x="' + (W - R + 8) + '" y="' + xaF1(gy + 4) + '" font-size="10" fill="#94a3b8">' + Math.round(100 * (1 - g / 4)) + '%</text>');
    }
    keys.forEach(function (k, i) {
      var p = periods[k], cx = L + band * (i + 0.5), acc = 0;
      factors.forEach(function (f, fi) {
        var v = p.by[f] || 0; if (!v) return;
        var h = plotH * v / countMax, y = base - acc - h;
        parts.push('<rect x="' + xaF1(cx - bw / 2) + '" y="' + xaF1(y) + '" width="' + xaF1(bw) + '" height="' + Math.max(1, xaF1(h)) + '" rx="2" fill="' + XA_PALETTE[fi % XA_PALETTE.length] + '"><title>' + E(k + ' · ' + f + '：高危 ' + v + ' 人') + '</title></rect>');
        acc += h;
      });
      parts.push('<text x="' + xaF1(cx) + '" y="' + (H - 28) + '" text-anchor="middle" font-size="11" fill="#475569">' + E(k) + '</text>');
      parts.push('<text x="' + xaF1(cx) + '" y="' + (H - 11) + '" text-anchor="middle" font-size="10" fill="#94a3b8">高危 ' + p.high + '/' + p.total + '</text>');
    });
    var pts = keys.map(function (k, i) {
      var p = periods[k], cx = L + band * (i + 0.5), cy = T + plotH * (1 - p.rate);
      return { x: cx, y: cy, rate: p.rate, key: k };
    });
    if (pts.length > 1) parts.push('<polyline points="' + pts.map(function (q) { return xaF1(q.x) + ',' + xaF1(q.y); }).join(' ') + '" fill="none" stroke="#16426b" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>');
    pts.forEach(function (q) {
      parts.push('<circle cx="' + xaF1(q.x) + '" cy="' + xaF1(q.y) + '" r="3.8" fill="#fff" stroke="#16426b" stroke-width="2"><title>' + E(q.key + '：高危检出率 ' + xaPct(q.rate)) + '</title></circle>');
      if (keys.length <= 16) parts.push('<text x="' + xaF1(q.x) + '" y="' + xaF1(q.y - 9) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#16426b" stroke="#ffffff" stroke-width="3" paint-order="stroke" stroke-linejoin="round">' + xaPct(q.rate) + '</text>');
    });
    parts.push('</svg>');
    var legend = factors.map(function (f, i) { return '<span><i style="background:' + XA_PALETTE[i % XA_PALETTE.length] + '"></i>' + E(f) + ' 高危</span>'; }).join('') +
      '<span><i class="xa-line"></i>高危检出率（%，右轴）</span>';
    var granLabel = XA.trendGran === 'year' ? '按年' : (XA.trendGran === 'quarter' ? '按季度' : '按月');
    var table = '<div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th>周期</th><th>评估人数</th><th>高危人数</th><th>高危检出率</th></tr></thead><tbody>' +
      keys.map(function (k) {
        var p = periods[k];
        return '<tr><td><b>' + E(k) + '</b></td><td>' + p.total + '</td><td>' + p.high + '</td><td>' + xaPct(p.rate) + ' ' + xaPctBar(p.rate) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var body = '<div class="xa-note">当前筛选范围内有评估时间的记录共 ' + dated.length + ' 条，其中高危 ' + highTotal + ' 人，高危率 ' + xaPct(dated.length ? highTotal / dated.length : 0) + '；' + granLabel + '聚合（' + E(keys[0]) + (keys.length > 1 ? ' 至 ' + E(keys[keys.length - 1]) : '') + '），柱为各癌种高危人数（堆叠，左轴：人），折线为当期高危检出率。</div>' +
      '<div class="xa-legend">' + legend + '</div><div class="xa-chart">' + parts.join('') + '</div>' + table;
    return controls + body;
  }

  function xaRateCard(title, items) {
    if (!items.length) return '<div class="xa-dim-card"><div class="xa-dim-head"><span class="xa-dim-title">' + E(title) + '</span></div>' + XR2.empty('暂无数据') + '</div>';
    var rows = items.map(function (g) {
      var pct = Math.round(g.rate * 1000) / 10;
      return '<div class="xa-rate-row"><div class="xa-rate-top"><span class="xa-rate-name" title="' + E(g.key) + '">' + E(g.key) + '</span><span class="xa-rate-val">' + pct.toFixed(1) + '%</span></div>' +
        '<div class="xa-rate-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + E(title + ' ' + g.key + ' 高危占比') + '"><i class="xa-rate-fill" style="width:' + pct + '%"></i></div>' +
        '<div class="xa-rate-meta">高危 ' + g.high + ' / 评估 ' + g.total + '</div></div>';
    }).join('');
    return '<div class="xa-dim-card"><div class="xa-dim-head"><span class="xa-dim-title">' + E(title) + '</span><span class="xa-dim-sub">高危人数 / 评估人数</span></div>' + rows + '</div>';
  }

  var XA_GROUP_DIMS = [
    { key: 'region', label: '按地区' },
    { key: 'age', label: '按年龄组' },
    { key: 'gender', label: '按性别' },
    { key: 'cancer', label: '按癌种' }
  ];
  function xaGroupKeyOf(r, dim) {
    if (dim === 'age') return xaAgeGroupOf(r.age);
    if (dim === 'gender') return xaGenderOf(r);
    if (dim === 'cancer') return xaFactorOf(r);
    return xaRegionOf(r.assessmentOrg);
  }
  function xaGroupOrder(dim) {
    if (dim === 'age') return XA_AGE_ORDER;
    if (dim === 'gender') return XA_GENDER_ORDER;
    return null;
  }
  function renderProportions(rows) {
    if (!rows.length) return XR2.empty('当前筛选范围暂无评估记录');
    var dim = XA.groupsDim;
    var dimButtons = '<div style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap">' + XA_GROUP_DIMS.map(function (d) {
      return '<button type="button" class="btn btn-' + (dim === d.key ? 'primary' : 'outline') + ' btn-sm" data-xc2="asmGrpDim" data-arg="' + d.key + '">' + d.label + '</button>';
    }).join('') + '</div>';
    var vals = Array.from(new Set(rows.map(function (r) { return xaGroupKeyOf(r, dim); }).filter(Boolean))).sort(function (a, b) { return String(a).localeCompare(String(b), 'zh-CN'); });
    var opts = '<option value="">全部</option>' + vals.map(function (v) {
      return '<option value="' + E(v) + '"' + (String(v) === XA.groupsVal ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
    var filterBar = '<div class="filter-bar xc2-filter" style="margin-bottom:12px"><div class="form-group"><label>筛选维度值</label>' +
      '<select onchange="xc2AsmGrp(\'val\',this.value)">' + opts + '</select></div></div>';
    var list = XA.groupsVal ? rows.filter(function (r) { return String(xaGroupKeyOf(r, dim)) === XA.groupsVal; }) : rows;
    var groups = xaGroupRates(list, function (r) { return xaGroupKeyOf(r, dim); }, xaGroupOrder(dim));
    var label = '按地区';
    XA_GROUP_DIMS.forEach(function (d) { if (d.key === dim) label = d.label; });
    var chart = XR2.columnChart(groups.map(function (g) { return { key: g.key, n: Math.round(g.rate * 1000) / 10 }; }), { title: '高危人群占比（%）' });
    var table = '<div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th>维度</th><th>评估人数</th><th>高危人数</th><th>高危占比</th></tr></thead><tbody>' +
      groups.map(function (g) {
        return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.total + '</td><td>' + g.high + '</td><td>' + xaPct(g.rate) + ' ' + xaPctBar(g.rate) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return dimButtons + filterBar +
      '<div class="xa-note">高危人群占比 = 组内评估结果为「高危」的人数 ÷ 该组评估人数；当前按' + E(label.replace(/^按/, '')) + '统计。地区按问卷评估机构所在区县归并。</div>' +
      '<div class="xc2-chart-cell"><div class="xc2-chart-cell-title">高危人群占比（%）· ' + E(label.replace(/^按/, '')) + '</div>' + chart + '</div>' + table;
  }

  function xaHeatCols(rows, dim) {
    var present = {}, totals = {};
    rows.forEach(function (r) {
      var k = xaDimKey(r, dim); present[k] = 1; totals[k] = (totals[k] || 0) + 1;
    });
    var fixed = dim === 'age' ? XA_AGE_ORDER : (dim === 'gender' ? XA_GENDER_ORDER : null);
    if (fixed) {
      var cols = fixed.filter(function (k) { return present[k]; });
      Object.keys(present).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); });
      return cols;
    }
    return Object.keys(present).sort(function (a, b) { return totals[b] - totals[a] || a.localeCompare(b, 'zh-CN'); });
  }

  function renderHeatmap(rows) {
    if (!rows.length) return XR2.empty('当前筛选范围暂无评估记录');
    var dim = XA.heatDim, cols = xaHeatCols(rows, dim);
    var dimLabel = '年龄组';
    XA_HEAT_DIMS.forEach(function (d) { if (d.key === dim) dimLabel = d.label; });
    var map = {};
    rows.forEach(function (r) {
      var f = xaFactorOf(r), c = xaDimKey(r, dim);
      if (!map[f]) map[f] = { key: f, total: 0, high: 0, byCol: {} };
      var g = map[f];
      if (!g.byCol[c]) g.byCol[c] = { total: 0, high: 0 };
      g.total++; g.byCol[c].total++;
      if (xaHigh(r)) { g.high++; g.byCol[c].high++; }
    });
    var factors = Object.keys(map).sort(function (a, b) {
      var ga = map[a], gb = map[b];
      return gb.high - ga.high || (gb.total ? gb.high / gb.total : 0) - (ga.total ? ga.high / ga.total : 0) || gb.total - ga.total || a.localeCompare(b, 'zh-CN');
    });
    var maxHigh = 0, highAll = 0;
    factors.forEach(function (f) {
      var g = map[f]; g.rate = g.total ? g.high / g.total : 0; highAll += g.high;
      cols.forEach(function (c) { var cell = g.byCol[c]; if (cell && cell.high > maxHigh) maxHigh = cell.high; });
    });
    var colTotals = {};
    cols.forEach(function (c) {
      colTotals[c] = { total: 0, high: 0 };
      factors.forEach(function (f) {
        var cell = map[f].byCol[c];
        if (cell) { colTotals[c].total += cell.total; colTotals[c].high += cell.high; }
      });
    });
    var tools = '<div class="xa-heat-tools"><div style="display:flex;gap:8px;flex-wrap:wrap" role="tablist" aria-label="热力图列维度">' +
      XA_HEAT_DIMS.map(function (d) {
        return '<button type="button" role="tab" aria-selected="' + (d.key === dim ? 'true' : 'false') + '" class="btn btn-' + (d.key === dim ? 'primary' : 'outline') + ' btn-sm" data-xc2="asmHeatDim" data-arg="' + d.key + '">按' + d.label + '</button>';
      }).join('') + '</div>' +
      '<div class="xa-scale"><span>低</span><span class="xa-scale-bar"></span><span>高</span><span style="margin-left:4px">颜色越深，高危人数越多</span></div></div>';
    var table = ['<div class="xa-heat-wrap"><table class="xa-heat"><thead><tr><th class="xa-heat-rowh" scope="col">高危因素（癌种）</th>'];
    cols.forEach(function (c) { table.push('<th scope="col">' + E(c) + '</th>'); });
    table.push('<th scope="col">合计</th></tr></thead><tbody>');
    factors.forEach(function (f) {
      var g = map[f];
      table.push('<tr><th scope="row" class="xa-heat-row" title="' + E(f) + '">' + E(f) + '</th>');
      cols.forEach(function (c) {
        var cell = g.byCol[c];
        if (!cell || !cell.total) {
          table.push('<td class="xa-heat-cell" style="background:#f8fafc;color:#cbd5e1" title="' + E(f + ' · ' + c + '：暂无评估记录') + '"><span class="xa-heat-empty">—</span></td>');
        } else {
          var color = xaHeatColor(cell.high, maxHigh);
          var tip = f + ' · ' + c + '：高危 ' + cell.high + ' 人 / 评估 ' + cell.total + ' 人（' + xaPct(cell.high / cell.total) + '）';
          table.push('<td class="xa-heat-cell" style="background:' + color.bg + ';color:' + color.fg + '" title="' + E(tip) + '"><span class="xa-heat-num">' + cell.high + '</span><span class="xa-heat-rate">' + xaPct(cell.high / cell.total) + '</span></td>');
        }
      });
      table.push('<td class="xa-heat-cell xa-heat-total" title="' + E(f + '：高危 ' + g.high + ' 人 / 评估 ' + g.total + ' 人（' + xaPct(g.rate) + '）') + '"><span class="xa-heat-num">' + g.high + '</span><span class="xa-heat-rate">' + xaPct(g.rate) + '</span></td></tr>');
    });
    table.push('<tr><th scope="row" class="xa-heat-row">列合计</th>');
    cols.forEach(function (c) {
      var t = colTotals[c], rate = t.total ? t.high / t.total : 0;
      table.push('<td class="xa-heat-cell xa-heat-total" title="' + E(c + '：高危 ' + t.high + ' 人 / 评估 ' + t.total + ' 人（' + xaPct(rate) + '）') + '"><span class="xa-heat-num">' + t.high + '</span><span class="xa-heat-rate">' + xaPct(rate) + '</span></td>');
    });
    table.push('<td class="xa-heat-cell xa-heat-total" title="' + E('全部评估：高危 ' + highAll + ' 人 / 评估 ' + rows.length + ' 人（' + xaPct(rows.length ? highAll / rows.length : 0) + '）') + '"><span class="xa-heat-num">' + highAll + '</span><span class="xa-heat-rate">' + xaPct(rows.length ? highAll / rows.length : 0) + '</span></td></tr></tbody></table></div>');
    var best = null;
    factors.forEach(function (f) {
      cols.forEach(function (c) {
        var cell = map[f].byCol[c]; if (!cell || !cell.high) return;
        var rate = cell.total ? cell.high / cell.total : 0;
        var bestRate = best && best.total ? best.high / best.total : 0;
        if (!best || cell.high > best.high || (cell.high === best.high && rate > bestRate)) best = { factor: f, col: c, high: cell.high, total: cell.total };
      });
    });
    var insight;
    if (best && highAll) {
      var top = map[factors[0]];
      insight = '<div class="xa-insight"><b>决策提示：</b>高危人数最多的因素为 ' + E(top.key) + '（高危 ' + top.high + ' 人，占全部高危 ' + xaPct(top.high / highAll) + '）；按「' + E(dimLabel) + '」观察，高危人数最多的组合为 ' + E(best.factor) + ' × ' + E(best.col) + '（高危 ' + best.high + ' 人 / 评估 ' + best.total + ' 人，高危率 ' + xaPct(best.high / best.total) + '）。</div>';
    } else {
      insight = '<div class="xa-insight">当前筛选范围暂无高危评估记录，热力图仅展示各因素的评估人数分布。</div>';
    }
    var note = '<div class="xa-note">行为参与评估癌种（高危因素），列为' + E(dimLabel) + '；单元格主数字为高危人数，下方为组内高危率。可切换列维度观察不同人群，悬停单元格查看明细。</div>';
    return note + tools + table.join('') + insight;
  }

  var XA_VIEWS = {
    trend: { title: '高危因素时间趋势', label: '高危因素时间趋势' },
    groups: { title: '高危人群占比', label: '高危人群占比' },
    heat: { title: '高危因素分布热力图', label: '高危因素分布热力图' }
  };

  function refreshXaModal() {
    var host = document.querySelector('#xa-modal-content');
    if (!host) return;
    var key = host.getAttribute('data-xa-key');
    var rows = poolRecords().filter(matched);
    host.innerHTML = key === 'trend' ? renderTrend(rows) : (key === 'groups' ? renderProportions(rows) : renderHeatmap(rows));
  }
  window.xc2AsmTrend = function (k, v) {
    if (k === 'gran') XA.trendGran = v;
    else if (k === 'from') XA.trendFrom = v;
    else if (k === 'to') XA.trendTo = v;
    refreshXaModal();
  };
  window.xc2AsmGrp = function (k, v) {
    if (k === 'val') XA.groupsVal = v;
    refreshXaModal();
  };

  function openAnalysis(key) {
    var def = XA_VIEWS[key];
    if (!def) return;
    if (!window.QCC || !QCC.modal) { toast('弹窗组件不可用', 'error'); return; }
    injectAnalyticsCss();
    if (xaModal && xaModal.close) xaModal.close();
    var rows = poolRecords().filter(matched);
    var content = key === 'trend' ? renderTrend(rows) : (key === 'groups' ? renderProportions(rows) : renderHeatmap(rows));
    var modal = QCC.modal({
      title: def.title, wide: true,
      body: '<div id="xa-modal-content" data-xa-key="' + key + '">' + content + '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>',
      onClose: function () { if (xaModal === modal) xaModal = null; }
    });
    xaModal = modal;
  }

  function renderList() {
    var all = poolRecords();
    var rows = all.filter(matched);
    var perm = XC2.perm();

    var fields = [
      { id: 'keyword', label: '姓名/身份证/手机号', ph: '模糊搜索', wide: true },
      { id: 'project', label: '评估维度（检查项目）', type: 'select', options: PROJECTS },
      { id: 'mode', label: '评估方式', type: 'select', options: ['问卷', '筛查'] }
    ];
    var actions = (perm.exportAll ? '<button class="btn btn-outline btn-sm" data-xc2="asmExport">导出数据</button>' : '') +
      ['trend', 'groups', 'heat'].map(function (key) {
        return '<button type="button" class="btn btn-outline btn-sm" data-xc2="asmAnalysis" data-arg="' + key + '" aria-haspopup="dialog">' + E(XA_VIEWS[key].label) + '</button>';
      }).join('');

    var tbody = rows.map(function (r, i) {
      var ops = '<div class="xc2-actions-cell">' +
        '<button class="btn btn-ghost btn-xs" data-xc2="asmDetail" data-arg="' + E(r.assessmentNo) + '">详情</button>' +
        '<button class="btn btn-primary btn-xs" type="button" data-xc2="asmFixResult" data-arg="' + E(r.assessmentNo) + '">修正评估结果</button>' +
        '</div>';
      var editedTip = r.assessmentResultEditedAt ? ' title="评估结果已由 ' + E(r.assessmentResultEditedBy || '—') + ' 于 ' + E(XC2.fmtDateTime(r.assessmentResultEditedAt)) + ' 修正"' : '';
      return '<tr><td>' + (i + 1) + '</td>' +
        '<td>' + (r.name ? '<b>' + E(r.name) + '</b>' : '<span class="xc2-muted">—</span>') + '</td>' +
        cell(r.gender) + cell(r.age) +
        '<td class="code">' + (r.idCard ? E(r.idCard) : '<span class="xc2-muted">—</span>') + '</td>' +
        cell(r.phone) + cell(r.cancerType) +
        '<td' + editedTip + '>' + resultBadge(r.assessmentResult) + (r.assessmentResultEditedAt ? ' <span class="xc2-muted" style="font-size:11px">已修正</span>' : '') + '</td>' +
        '<td>' + highRiskBasisBadge(r) + '</td>' +
        '<td class="xc2-pin-ops">' + ops + '</td></tr>';
    }).join('');

    var headers = ['序号', '姓名', '性别', '年龄', '身份证号', '手机号', '参与评估癌种', '评估结果',
      '高危依据', '操作'];
    var table = rows.length ? '<div class="table-wrap"><table class="data-table xc2-fit-table"><thead><tr>' +
      headers.map(function (h, i) { return '<th' + (i === headers.length - 1 ? ' class="xc2-pin-ops"' : '') + '>' + E(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + tbody + '</tbody></table></div>' : XR2.empty('暂无对接数据');

    var body = XR2.filterBar(fields, F, 'xc2AsmFilter', actions) +
      XR2.panel('高风险管理（' + rows.length + '/' + all.length + '）', table);
    return XR2.page({ id: 'xc2-assessment', title: '高风险管理', body: body });
  }

  function emptyForm() {
    var r = {};
    FIELDS.forEach(function (f) { r[f.key] = ''; });
    r.assessmentNo = XC2.nextSeqNo('Q' + new Date().getFullYear(), 6);
    r.gender = '女';
    return r;
  }
  function selectHtml(key, cur, withBlank) {
    var opts = ENUMS[key] || [];
    return (withBlank ? '<option value="">—</option>' : '') + opts.map(function (o) {
      return '<option value="' + E(o) + '"' + (o === cur ? ' selected' : '') + '>' + E(o) + '</option>';
    }).join('');
  }
  function formHtml(d) {
    function input(key, ph, extra) {
      return '<div><label' + (extra || '') + '>' + E(XC2.FIELD_MAP[key].label) + '</label>' +
        '<input id="xc2a-' + key + '" value="' + E(d[key]) + '"' + (ph ? ' placeholder="' + E(ph) + '"' : '') + '></div>';
    }
    return '<div class="xc2-form-grid">' +
      input('name', '', ' class="req"') +
      '<div><label>性别</label><select id="xc2a-gender">' + ['', '男', '女'].map(function (g) {
        return '<option' + (g === d.gender ? ' selected' : '') + '>' + (g || '—') + '</option>';
      }).join('') + '</select></div>' +
      input('age', '周岁') +
      input('idCard', '18位身份证号', ' class="req"') +
      input('phone', '联系手机号') +
      input('assessmentNo', '', ' class="req"') +
      '<div><label class="req">问卷评估时间</label><input id="xc2a-assessmentTime" type="datetime-local" value="' + E(toLocalInput(d.assessmentTime)) + '"></div>' +
      input('assessmentOrg', '开展问卷评估的机构') +
      '<div><label>参与评估癌种</label><input id="xc2a-cancerType" value="' + E(d.cancerType) + '" list="xc2a-cancer-list" placeholder="如肺癌、结直肠癌">' +
        '<datalist id="xc2a-cancer-list">' + cancerTypes().map(function (c) { return '<option value="' + E(c) + '">'; }).join('') + '</datalist></div>' +
      '<div><label>评估结果</label><select id="xc2a-assessmentResult">' + selectHtml('assessmentResult', d.assessmentResult, true) + '</select></div>' +
      '<div><label>筛查时间</label><input id="xc2a-screeningTime" type="datetime-local" value="' + E(toLocalInput(d.screeningTime)) + '"></div>' +
      input('screeningOrg', '实施筛查的机构') +
      '<div><label>肺癌筛查结果</label><select id="xc2a-lungResult">' + selectHtml('lungResult', d.lungResult, true) + '</select></div>' +
      '<div><label>结肠镜结果</label><select id="xc2a-colonoscopyResult">' + selectHtml('colonoscopyResult', d.colonoscopyResult, true) + '</select></div>' +
      '<div class="full"><label>结直肠癌病理结果</label><select id="xc2a-colorectalPathology">' + selectHtml('colorectalPathology', d.colorectalPathology, true) + '</select></div>' +
      '</div>';
  }
  function toLocalInput(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s.slice(0, 16);
    return s.length >= 16 && s.indexOf(' ') > 0 ? s.slice(0, 16).replace(' ', 'T') : '';
  }
  function fromLocalInput(v) { return v ? v.replace('T', ' ') : ''; }

  function openForm(existing) {
    var d = existing ? Object.assign({}, existing) : emptyForm();
    var isNew = !existing;
    var oldNo = d.assessmentNo;
    var m = QCC.modal({
      title: isNew ? '新增评估记录' : '编辑评估记录 · ' + d.assessmentNo, wide: true, body: formHtml(d),
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2a-save">保存</button>'
    });
    m.el.querySelector('#xc2a-save').addEventListener('click', function () {
      var out = {};
      FIELDS.forEach(function (f) {
        var el = m.el.querySelector('#xc2a-' + f.key);
        out[f.key] = el ? String(el.value || '').trim() : '';
      });
      if (!out.name || !out.idCard || !out.assessmentNo) { toast('姓名、身份证号、问卷评估编号为必填项', 'error'); return; }
      var dup = XC2.db.records.filter(function (x) { return x.assessmentNo === out.assessmentNo && x.assessmentNo !== oldNo; })[0];
      if (dup) { toast('问卷评估编号已存在：' + out.assessmentNo, 'error'); return; }
      out.assessmentTime = fromLocalInput(out.assessmentTime);
      out.screeningTime = fromLocalInput(out.screeningTime);
      var rec = XC2.normalizeRec(out, 0);
      if (!isNew) { rec.createdAt = d.createdAt; rec.updatedAt = XC2.nowIso(); rec.updatedBy = XC2.role(); }
      if (!rec.assessmentResult) rec.assessmentResult = '非高危';
      XC2.upsertRecord(rec);
      toast(isNew ? '已新增评估记录：' + rec.assessmentNo : '已保存：' + rec.assessmentNo);
      m.close();
      XR2.rerender();
    });
  }

  /* 与「筛查结果详情」弹窗同款的居民关联表格：按身份证号归并同一居民的历次问卷/筛查记录 */
  function valueBadge(v) {
    if (!v) return '<span class="xc2-muted">—</span>';
    if (/正常|镜下无异常|非阳性/.test(v)) return XR2.badge(v, 'badge-success');
    if (/疑似肺癌|结直肠癌|息肉\/疑似癌/.test(v)) return XR2.badge(v, 'badge-danger');
    return XR2.badge(v, 'badge-warning');
  }
  function residentRecords(r) {
    return r.idCard ? XC2.db.records.filter(function (x) { return x.idCard === r.idCard; }) : [r];
  }
  function byAssessmentTime(a, b) { return String(a.assessmentTime || '').localeCompare(String(b.assessmentTime || '')); }
  function sectionTitle(text, hint) {
    return '<div style="display:flex;align-items:baseline;gap:8px;margin:16px 0 6px"><span style="font-size:13px;font-weight:600;color:#1e293b">' + E(text) + '</span>' +
      (hint ? '<span class="xc2-muted" style="font-size:12px">' + E(hint) + '</span>' : '') + '</div>';
  }
  function screeningSection(r, list) {
    var rs = list.filter(function (x) { return XC2.hasScreeningRecord(x); }).sort(byAssessmentTime);
    var body = rs.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      ['序号', '问卷评估编号', '筛查时间', '筛查机构', '肺癌筛查结果', '结肠镜结果', '结直肠癌病理结果', '标记'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rs.map(function (x, i) {
        return '<tr' + (x === r ? ' style="background:#f0f6ff"' : '') + '><td>' + (i + 1) + '</td><td class="code">' + E(x.assessmentNo) + '</td>' +
          '<td class="code">' + E(XC2.fmtDateTime(x.screeningTime) || '—') + '</td><td>' + E(x.screeningOrg || '—') + '</td>' +
          '<td>' + valueBadge(x.lungResult) + '</td><td>' + valueBadge(x.colonoscopyResult) + '</td><td>' + valueBadge(x.colorectalPathology) + '</td>' +
          '<td>' + (x === r ? XR2.badge('当前记录', 'badge-success') : XR2.badge('关联记录', 'badge-orange')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="xc2-muted" style="font-size:12.5px">暂无筛查记录</div>';
    return sectionTitle('筛查记录（' + rs.length + ' 条）', '以问卷评估编号唯一标识每次检查，按身份证号自动关联同一居民的历次筛查') + body;
  }
  function questionnaireSection(r, list) {
    var qs = list.slice().sort(byAssessmentTime);
    var body = qs.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      ['序号', '问卷评估编号', '问卷评估时间', '问卷评估机构', '参与评估癌种', '评估结果', '标记'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + qs.map(function (x, i) {
        return '<tr' + (x === r ? ' style="background:#f0f6ff"' : '') + '><td>' + (i + 1) + '</td><td class="code">' + E(x.assessmentNo) + '</td>' +
          '<td class="code">' + E(XC2.fmtDateTime(x.assessmentTime) || '—') + '</td><td>' + E(x.assessmentOrg || '—') + '</td>' +
          '<td>' + E(x.cancerType || '—') + '</td><td>' + XR2.badge(x.assessmentResult || '未填', x.assessmentResult === '高危' ? 'badge-danger' : 'badge-success') + '</td>' +
          '<td>' + (x === r ? XR2.badge('当前记录', 'badge-success') : XR2.badge('关联记录', 'badge-orange')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="xc2-muted" style="font-size:12.5px">暂无问卷记录</div>';
    return sectionTitle('问卷记录（' + qs.length + ' 条）', '同一居民的历次高危因素问卷评估记录') + body;
  }

  function openDetail(no) {
    var r = XC2.db.records.filter(function (x) { return x.assessmentNo === no; })[0];
    if (!r) return;
    var basic = FIELDS.filter(function (f) { return f.group === '人员基本信息'; });
    var body = '<div style="margin-bottom:16px"><div style="font-size:13px;font-weight:600;color:#16426b;margin-bottom:8px;padding-bottom:5px;border-bottom:1px solid var(--border)">人员基本信息</div>' +
      '<dl class="xc2-kv">' + basic.map(function (f) {
        return '<dt>' + E(f.label) + '</dt><dd>' + E(r[f.key] || '—') + '</dd>';
      }).join('') +
      '<dt>评估结果修正人</dt><dd>' + E(r.assessmentResultEditedBy || '—') + '</dd>' +
      '<dt>评估结果修正时间</dt><dd>' + E(r.assessmentResultEditedAt ? XC2.fmtDateTime(r.assessmentResultEditedAt) : '—') + '</dd>' +
      '</dl></div>';
    var resident = residentRecords(r);
    body += screeningSection(r, resident) + questionnaireSection(r, resident);
    var logs = Array.isArray(r.assessmentResultChangeLog) ? r.assessmentResultChangeLog : [];
    if (logs.length) {
      var list = logs.slice().reverse();
      body += sectionTitle('评估结果修正记录（' + list.length + ' 条）', '每次修正记录修改人、时间及修正前后取值') +
        '<div class="table-wrap"><table class="data-table"><thead><tr>' +
        ['序号', '修正时间', '修改人', '修正前', '修正后', '修正原因'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + list.map(function (g, i) {
          return '<tr><td>' + (i + 1) + '</td><td class="code">' + E(XC2.fmtDateTime(g.at) || '—') + '</td><td>' + E(g.by || '—') + '</td>' +
            '<td>' + E(g.from || '—') + '</td><td>' + E(g.to || '—') + '</td><td>' + E(g.reason || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    QCC.modal({ title: '评估详情 · ' + r.assessmentNo, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
  }

  function downloadTemplate() {
    XC2.toCsv('癌症筛查平台数据对接模板.csv', FIELDS.map(function (f) { return f.label; }), [
      ['张桂英', '女', '70', '360102195608120028', '13807910001', 'Q2026120001', '2026-12-10 09:20',
        '南昌市东湖区社区卫生服务中心', '肺癌', '高危', '2026-12-16 10:00', '南昌市第一医院', '阳性结节', '', ''],
      ['刘美华', '女', '52', '360102197405166624', '13807910041', 'Q2026120005', '2026-12-12 09:10',
        '南昌市青云谱区社区卫生服务中心', '结直肠癌', '高危', '2026-12-19 09:00', '南昌市第二医院', '', '息肉/疑似癌', '腺瘤性息肉']
    ]);
  }
  function openImport() {
    var body = '<div class="xc2-callout" style="margin:0 0 12px">导入 CSV 文件（UTF-8 / GBK 均可，首行需为清单 15 个字段名称，列顺序不限）。按「问卷评估编号」去重：同编号覆盖，新编号追加。也可直接粘贴 CSV 文本。</div>' +
      '<div class="xc2-form-grid"><div class="full"><label>选择 CSV 文件</label><input type="file" id="xc2a-file" accept=".csv,text/csv"></div>' +
      '<div class="full"><label>或粘贴 CSV 内容</label><textarea id="xc2a-paste" style="min-height:110px" placeholder="姓名,性别,年龄,身份证号,手机号,问卷评估编号,…."></textarea></div></div>' +
      '<div id="xc2a-import-msg" style="font-size:12.5px;color:#64748b;margin-top:10px"></div>';
    var m = QCC.modal({
      title: '对接数据导入（15 字段）', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button class="btn btn-outline" id="xc2a-tpl">下载模板</button>' +
        '<button class="btn btn-primary" id="xc2a-doimport">开始导入</button>'
    });
    m.el.querySelector('#xc2a-tpl').addEventListener('click', downloadTemplate);
    var fileInput = m.el.querySelector('#xc2a-file');
    var paste = m.el.querySelector('#xc2a-paste');
    var msg = m.el.querySelector('#xc2a-import-msg');
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        paste.value = String(reader.result || '');
        msg.textContent = '已读取文件：' + f.name + '（' + paste.value.length + ' 字符），点击「开始导入」确认。';
      };
      reader.readAsText(f, 'UTF-8');
    });
    m.el.querySelector('#xc2a-doimport').addEventListener('click', function () {
      var txt = paste.value.trim();
      if (!txt) { toast('请先选择 CSV 文件或粘贴内容', 'error'); return; }
      var parsed = XC2.parseTable(XC2.parseCsv(txt));
      if (parsed.missing.length) {
        toast('表头缺少字段：' + parsed.missing.join('、'), 'error');
        msg.textContent = '缺少字段：' + parsed.missing.join('、') + '。请下载模板核对表头。';
        return;
      }
      if (!parsed.records.length) { toast('未解析到有效数据行', 'error'); return; }
      parsed.records.forEach(function (r) {
        XC2.upsertRecord(r);
        if (typeof window.xc2ExamReset === 'function') {
          try { window.xc2ExamReset(r.assessmentNo); } catch (e) {}
        }
      });
      toast('导入成功：' + parsed.records.length + ' 条' + (parsed.skipped ? '，跳过空行 ' + parsed.skipped : ''));
      m.close();
      XR2.rerender();
    });
  }

  var A = XR2.actions;
  A.asmCreate = function () { openForm(null); };
  A.asmEdit = function (no) { openForm(XC2.db.records.filter(function (x) { return x.assessmentNo === no; })[0]); };
  A.asmDetail = function (no) { openDetail(no); };
  A.asmFixResult = function (no) { openResultFix(no); };
  A.asmImport = function () { openImport(); };
  A.asmAnalysis = function (key) { openAnalysis(key); };
  A.asmGrpDim = function (dim) {
    if (!XA_GROUP_DIMS.some(function (d) { return d.key === dim; })) return;
    XA.groupsDim = dim;
    XA.groupsVal = '';
    refreshXaModal();
  };
  A.asmHeatDim = function (dim) {
    if (['age', 'gender', 'region'].indexOf(dim) < 0) return;
    XA.heatDim = dim;
    XC2.db.ui = XC2.db.ui || {};
    XC2.db.ui.asmHeatDim = dim;
    XC2.save();
    var host = document.querySelector('#xa-modal-content[data-xa-key="heat"]');
    if (host) {
      host.innerHTML = renderHeatmap(poolRecords().filter(matched));
      return;
    }
    var mc = document.getElementById('mainContent'), top = mc ? mc.scrollTop : 0;
    XR2.rerender();
    if (mc) mc.scrollTop = top;
  };
  A.asmDelete = function (no) {
    showConfirm('删除评估记录', '确定删除问卷评估编号 ' + no + ' 吗？', function () {
      XC2.removeRecord(no); toast('已删除'); XR2.rerender();
    });
  };
  A.asmExport = function () {
    var rows = poolRecords().filter(matched);
    XC2.toCsv('癌症筛查平台对接明细.csv', FIELDS.map(function (f) { return f.label; }),
      rows.map(function (r) { return FIELDS.map(function (f) { return r[f.key] || ''; }); }));
    toast('已导出 ' + rows.length + ' 条');
  };

  XR2.register('xc2-assessment', renderList);
})();
