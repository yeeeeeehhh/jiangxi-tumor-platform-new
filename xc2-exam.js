/* ============================================================================
 * xc2-exam.js — 筛查中心2 · 筛查检查结果明细（检查结果业务闭环）
 *
 * 清单 15 字段（姓名/性别/年龄/身份证号/手机号/问卷评估编号/问卷评估时间/
 * 问卷评估机构/参与评估癌种/评估结果/筛查时间/筛查机构/肺癌筛查结果/
 * 结肠镜结果/结直肠癌病理结果）为居民登记、AI 辅助判读与人工审核结果的
 * 唯一承载口径；本页不新增清单外业务字段。
 *
 * 功能：结果导入与登记、AI 辅助判读汇总与人工审核比对、医生审核确认、
 * 居民登记自动关联、多维完成率/阳性率统计与时间趋势、结果导出。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, ENUMS = XC2.DOCKING_ENUMS, FIELDS = XC2.FIELDS;

  var RESULT_KEYS = ['lungResult', 'colonoscopyResult', 'colorectalPathology'];
  var RESULT_LABELS = { lungResult: '肺癌筛查结果', colonoscopyResult: '结肠镜结果', colorectalPathology: '结直肠癌病理结果' };
  var EXAM_TYPES = [
    { label: '肺癌筛查', key: 'lungResult' },
    { label: '结肠镜结果', key: 'colonoscopyResult' },
    { label: '结直肠癌病理', key: 'colorectalPathology' }
  ];
  var STORE = 'xc2-exam-v2';
  var F = { keyword: '', examType: '', screeningOrg: '', dateFrom: '', dateTo: '' };
  if (XC2.db.ui && XC2.db.ui.exmF2) F = Object.assign(F, XC2.db.ui.exmF2);
  delete F.reviewStatus; delete F.compareResult;
  var TAB = (XC2.db.ui && XC2.db.ui.exmTab2) || 'list';
  if (TAB === 'stats' || TAB === 'trend') TAB = 'list';
  var DIM = (XC2.db.ui && XC2.db.ui.exmDim2) || 'cancerType';
  var STAT_VAL = '', STAT_GRAN = 'month', STAT_FROM = '', STAT_TO = '';

  function saveUi() { XC2.db.ui = XC2.db.ui || {}; XC2.db.ui.exmF2 = F; XC2.db.ui.exmTab2 = TAB; XC2.db.ui.exmDim2 = DIM; XC2.save(); }
  function changeF(k, v) { F[k] = v; saveUi(); XR2.rerender(); }
  function clearF() { XR2.clearFilter(F); saveUi(); XR2.rerender(); }
  function tabTo(t) {
    if (t === 'stats') { openStatsModal(); return; }
    if (t === 'trend') { openTrendModal(); return; }
    TAB = t; saveUi(); XR2.rerender();
  }
  function dimTo(d) {
    DIM = d; saveUi();
    STAT_VAL = '';
    if (statsModalEl && statsModalEl.el) {
      var box = statsModalEl.el.querySelector('#xc2-stats-modal-body');
      if (box) { box.innerHTML = statsPanelHtml(); return; }
    }
    XR2.rerender();
  }
  function redrawStats() {
    var box = document.querySelector('#xc2-stats-modal-body');
    if (box) box.innerHTML = statsPanelHtml();
  }
  function redrawTrend() {
    var box = document.querySelector('#xc2-trend-modal-body');
    if (box) box.innerHTML = trendPanelHtml();
  }
  window.xc2ExmStat = function (k, v) {
    if (k === 'val') STAT_VAL = v;
    else if (k === 'gran') STAT_GRAN = v;
    else if (k === 'from') STAT_FROM = v;
    else if (k === 'to') STAT_TO = v;
    redrawStats();
  };
  window.xc2ExmTrend = function (k, v) {
    if (k === 'gran') STAT_GRAN = v;
    else if (k === 'from') STAT_FROM = v;
    else if (k === 'to') STAT_TO = v;
    redrawTrend();
  };
  window.xc2ExmFilter = changeF;
  window.xc2ExmFilterClear = clearF;
  window.xc2ExmTab = tabTo;
  window.xc2ExmDim = dimTo;

  /* ---------- 本地辅助视图数据（仅用于 AI 判读模拟与人工审核，不写入业务 15 字段） ---------- */
  function loadAux() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || '{}');
      return {
        ai: d.ai && typeof d.ai === 'object' ? d.ai : {},
        reviews: d.reviews && typeof d.reviews === 'object' ? d.reviews : {}
      };
    } catch (e) { return { ai: {}, reviews: {} }; }
  }
  var AUX = loadAux();
  function saveAux() { try { localStorage.setItem(STORE, JSON.stringify(AUX)); } catch (e) { console.warn('[xc2-exam] 辅助视图保存失败', e); } }
  window.xc2ExamReset = function (no) {
    if (!no) return;
    delete AUX.ai[no];
    delete AUX.reviews[no];
    saveAux();
  }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s\u3000（）()·、，,+]+/g, ''); }
  function enumVal(key, v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var list = ENUMS[key] || [];
    if (list.indexOf(s) >= 0) return s;
    var n = normKey(s);
    for (var i = 0; i < list.length; i++) if (normKey(list[i]) === n) return list[i];
    return s;
  }
  function ruleAi(key, val) {
    if (!val) return '';
    if (/正常|镜下无异常|非阳性/.test(val)) return key === 'lungResult' ? ENUMS.lungResult[0] : (ENUMS[key] ? ENUMS[key][0] : val);
    if (/疑似肺癌/.test(val)) return ENUMS.lungResult[2];
    if (/阳性结节/.test(val)) return ENUMS.lungResult[1];
    if (/息肉\/疑似癌/.test(val)) return ENUMS.colonoscopyResult[1];
    if (/炎症性肠病/.test(val)) return ENUMS.colonoscopyResult[2];
    if (/结直肠癌（含神经内分泌瘤）/.test(val)) return ENUMS.colorectalPathology[2];
    if (/癌前病变/.test(val)) return ENUMS.colorectalPathology[1];
    if (/腺瘤性息肉/.test(val)) return ENUMS.colorectalPathology[3];
    return val;
  }
  function aiFor(r) {
    var no = r.assessmentNo;
    if (!AUX.ai[no]) {
      var obj = {};
      RESULT_KEYS.forEach(function (k) { obj[k] = ruleAi(k, r[k]); });
      AUX.ai[no] = obj;
      saveAux();
    }
    return AUX.ai[no];
  }
  function reviewFor(r) {
    var no = r.assessmentNo;
    if (!AUX.reviews[no]) {
      var obj = { status: '待审核', decision: '', items: {}, by: '', at: '' };
      RESULT_KEYS.forEach(function (k) { obj.items[k] = { result: aiFor(r)[k] || '', diff: '' }; });
      AUX.reviews[no] = obj;
      saveAux();
    }
    return AUX.reviews[no];
  }
  function reviewStatus(r) { return reviewFor(r).status; }
  /* 审核结论：通过 / 不通过 / 待审核；兼容旧数据中的「采纳 / 不采纳」 */
  function decisionOf(r) {
    var rv = reviewFor(r);
    if (rv.decision === '通过' || rv.decision === '采纳') return '通过';
    if (rv.decision === '不通过' || rv.decision === '不采纳') return '不通过';
    if (rv.status !== '已审核') return '待审核';
    var ai = aiFor(r);
    var same = RESULT_KEYS.every(function (k) { return normKey(ai[k]) === normKey(rv.items[k].result); });
    return same ? '通过' : '不通过';
  }
  /* 直接记录审核结论：通过（保留 AI 判读结果）/ 不通过 */
  function setDecision(r, pass) {
    var rv = reviewFor(r), ai = aiFor(r);
    rv.decision = pass ? '通过' : '不通过';
    rv.status = '已审核';
    rv.by = XC2.role();
    rv.at = XC2.nowIso();
    RESULT_KEYS.forEach(function (k) {
      rv.items[k].result = pass ? (ai[k] || '') : '';
      rv.items[k].diff = '';
    });
    saveAux();
  }
  /* 审核结论：通过 / 不通过 / 待审核 */
  function isDiff(r) { return decisionOf(r) === '不通过'; }
  function screened(r) { return !!(r.screeningTime || r.screeningOrg || r.lungResult || r.colonoscopyResult || r.colorectalPathology); }
  function projectOf(r) { return String(r.cancerType || '').trim() || '未填'; }
  function orgOf(r) { return String(r.screeningOrg || '').trim() || '未填'; }
  function monthOf(r) { return String(r.screeningTime || '').slice(0, 7); }
  function regionOf(r) { return xaRegionName(String(r.screeningOrg || r.assessmentOrg || '').trim()); }
  function xaRegionName(org) {
    if (!org) return '未填';
    var m = /([\u4e00-\u9fa5]{2,6}(?:区|县|旗))/.exec(org);
    return m ? m[1] : org;
  }
  function periodKey(month, gran) {
    if (!month) return '未填';
    if (gran === 'year') return month.slice(0, 4);
    if (gran === 'quarter') return month.slice(0, 4) + '-Q' + (Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1);
    return month;
  }
  function isPositive(v) {
    if (!v) return false;
    if (/正常|镜下无异常|非阳性/.test(v)) return false;
    return /阳性|疑似|癌|病变|息肉|异常/.test(v);
  }
  function positiveOf(r) { return RESULT_KEYS.some(function (k) { return isPositive(r[k]); }); }
  function badge(v) {
    if (!v) return '<span class="xc2-muted">—</span>';
    if (/正常|镜下无异常|非阳性/.test(v)) return XR2.badge(v, 'badge-success');
    if (/疑似肺癌|结直肠癌|息肉\/疑似癌/.test(v)) return XR2.badge(v, 'badge-danger');
    return XR2.badge(v, 'badge-warning');
  }
  function orgs() { return Array.from(new Set(XC2.db.records.map(orgOf).filter(function (x) { return x !== '未填'; }))).sort(); }
  function projects() { return Array.from(new Set(XC2.db.records.map(projectOf).filter(function (x) { return x !== '未填'; }))).sort(); }
  function matched(r) {
    if (!screened(r)) return false;
    if (F.keyword) {
      var kw = F.keyword.trim().toLowerCase();
      var hay = [r.name, r.idCard, r.phone, r.assessmentNo, r.screeningOrg, r.assessmentOrg].join(' ').toLowerCase();
      if (hay.indexOf(kw) < 0) return false;
    }
    if (F.examType) {
      var et = EXAM_TYPES.filter(function (t) { return t.label === F.examType; })[0];
      if (!et || !r[et.key]) return false;
    }
    if (F.screeningOrg && orgOf(r) !== F.screeningOrg) return false;
    var month = monthOf(r);
    if (F.dateFrom && (!month || month < F.dateFrom)) return false;
    if (F.dateTo && (!month || month > F.dateTo)) return false;
    return true;
  }

  /* ---------- 汇总统计 ---------- */
  function groupStats(list, dimFn) {
    var m = {};
    list.forEach(function (r) {
      var k = dimFn(r), g = m[k] || (m[k] = { key: k, total: 0, done: 0, positive: 0, reviewed: 0, diff: 0 });
      g.total++;
      if (screened(r)) g.done++;
      if (positiveOf(r)) g.positive++;
      if (decisionOf(r) !== '待审核') g.reviewed++;
      if (isDiff(r)) g.diff++;
    });
    return Object.keys(m).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); }).map(function (k) { return m[k]; });
  }
  function trendStats(list, gran) {
    var m = {};
    list.forEach(function (r) {
      var k = periodKey(monthOf(r), gran || 'month');
      var g = m[k] || (m[k] = { key: k, total: 0, done: 0, positive: 0, reviewed: 0 });
      g.total++;
      if (screened(r)) g.done++;
      if (positiveOf(r)) g.positive++;
      if (decisionOf(r) !== '待审核') g.reviewed++;
    });
    return Object.keys(m).sort().map(function (k) { return m[k]; });
  }
  function pctBar(p) { return '<span class="xc2-mini-track"><i style="width:' + Math.round(p * 100) + '%"></i></span>'; }
  function statTable(groups) {
    var head = ['维度', '评估人数', '已完成检查', '完成率', '阳性人数', '阳性率', '已审核', '不通过'];
    var body = groups.map(function (g) {
      var doneRate = g.done / (g.total || 1), posRate = g.positive / (g.done || 1);
      return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.total + '</td><td>' + g.done + '</td>' +
        '<td>' + XC2.fmtPercent(doneRate) + ' ' + pctBar(doneRate) + '</td><td>' + g.positive + '</td>' +
        '<td>' + XC2.fmtPercent(posRate) + ' ' + pctBar(posRate) + '</td><td>' + g.reviewed + '</td><td>' + g.diff + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table"><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function trendTable(rows) {
    var body = rows.map(function (g) {
      var doneRate = g.done / (g.total || 1), posRate = g.positive / (g.done || 1);
      return '<tr><td>' + E(g.key) + '</td><td>' + g.total + '</td><td>' + g.done + '</td><td>' + XC2.fmtPercent(doneRate) +
        '</td><td>' + g.positive + '</td><td>' + XC2.fmtPercent(posRate) + '</td><td>' + g.reviewed + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table"><thead><tr><th>周期</th><th>评估人数</th><th>已完成检查</th>' +
      '<th>完成率</th><th>阳性人数</th><th>阳性率</th><th>已审核</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function filterBar(perm) {
    var fields = [
      { id: 'keyword', label: '姓名/身份证/编号', ph: '模糊搜索', wide: true },
      { id: 'examType', label: '检查类型', type: 'select', options: EXAM_TYPES.map(function (t) { return t.label; }) },
      { id: 'screeningOrg', label: '检查机构', type: 'select', options: orgs() },
      { id: 'dateFrom', label: '检查时间（起）', type: 'month' },
      { id: 'dateTo', label: '检查时间（止）', type: 'month' }
    ];
    var actions = '<button class="btn btn-outline btn-sm" data-xc2="exmExport">导出表格</button>' +
      '<button class="btn btn-outline btn-sm" data-xc2="exmTab" data-arg="stats">完成率 / 阳性率统计</button>' +
      '<button class="btn btn-outline btn-sm" data-xc2="exmTab" data-arg="trend">时间趋势分析</button>';
    return XR2.filterBar(fields, F, 'xc2ExmFilter', actions);
  }
  function statCards(all) {
    var reviewed = all.filter(function (r) { return decisionOf(r) !== '待审核'; }).length;
    var rejected = all.filter(function (r) { return decisionOf(r) === '不通过'; }).length;
    var pairs = [
      ['已筛查记录', all.length], ['结果需关注', all.filter(positiveOf).length],
      ['筛查完成率', XC2.fmtPercent(all.length / (XC2.db.records.length || 1))],
      ['已人工审核', reviewed], ['不通过', rejected], ['涉及筛查机构', orgs().length]
    ];
    return '<div class="xc2-stat-cards">' + pairs.map(function (p) {
      return '<div class="xc2-stat-card"><div class="xc2-stat-label">' + E(p[0]) + '</div><div class="xc2-stat-value">' + E(p[1]) + '</div></div>';
    }).join('') + '</div>';
  }

  function renderList() {
    var all = XC2.db.records.filter(screened), rows = all.filter(matched), perm = XC2.perm();
    var resultItems = [
      { key: 'lungResult', label: '肺癌筛查结果' },
      { key: 'colonoscopyResult', label: '结肠镜结果' },
      { key: 'colorectalPathology', label: '结直肠癌病理结果' }
    ];
    var flatRows = [];
    rows.forEach(function (r) {
      var items = resultItems.filter(function (it) { return !!r[it.key]; });
      if (!items.length) flatRows.push({ r: r, item: null });
      else items.forEach(function (it) { flatRows.push({ r: r, item: it }); });
    });
    var tbody = flatRows.map(function (entry, i) {
      var r = entry.r, it = entry.item;
      var ops = '<div class="xc2-actions-cell">' +
        '<button class="btn btn-ghost btn-xs" data-xc2="exmDetail" data-arg="' + E(r.assessmentNo) + '">详情</button>' +
        '</div>';
      var itemCell = it ? E(it.label) : '<span class="xc2-muted">—</span>';
      var resultCell = it ? badge(r[it.key]) : '<span class="xc2-muted">—</span>';
      return '<tr><td>' + (i + 1) + '</td><td><b>' + E(r.name) + '</b></td>' +
        '<td class="code">' + E(r.idCard) + '</td><td class="code">' + E(r.assessmentNo) + '</td>' +
        '<td>' + E(r.cancerType) + '</td><td class="code">' + E(XC2.fmtDateTime(r.screeningTime)) + '</td>' +
        '<td>' + E(r.screeningOrg) + '</td><td>' + itemCell + '</td><td>' + resultCell + '</td>' +
        '<td>' + ops + '</td></tr>';
    }).join('');
    var headers = ['序号', '姓名', '身份证号', '问卷评估编号', '参与评估癌种', '筛查时间', '筛查机构',
      '筛查项目', '筛查结果', '操作'];
    var table = rows.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + tbody + '</tbody></table></div>' :
      XR2.empty('暂无已筛查记录');
    return filterBar(perm) + XR2.panel('筛查管理（' + rows.length + '/' + all.length + '）', table);
  }

  function dimButtons() {
    var dims = [['cancerType', '按项目'], ['screeningOrg', '按机构'], ['region', '按地区'], ['month', '按时间']];
    return dims.map(function (d) {
      return '<button type="button" class="btn btn-' + (DIM === d[0] ? 'primary' : 'outline') + ' btn-sm" data-xc2="exmDim" data-arg="' + d[0] + '">' + E(d[1]) + '</button>';
    }).join(' ');
  }
  function statDimKey(r) {
    if (DIM === 'screeningOrg') return orgOf(r);
    if (DIM === 'region') return regionOf(r);
    if (DIM === 'month') return periodKey(monthOf(r), STAT_GRAN);
    return projectOf(r);
  }
  function statRawKey(r) {
    if (DIM === 'screeningOrg') return orgOf(r);
    if (DIM === 'region') return regionOf(r);
    if (DIM === 'month') return monthOf(r);
    return projectOf(r);
  }
  function statValueOptions() {
    var all = XC2.db.records;
    if (DIM === 'cancerType') return projects();
    if (DIM === 'screeningOrg') return orgs();
    if (DIM === 'region') return Array.from(new Set(all.map(regionOf))).sort();
    return [];
  }
  function statFilterBar() {
    if (DIM === 'month') {
      return '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' +
        '<div class="form-group"><label>统计粒度</label><select onchange="xc2ExmStat(\'gran\',this.value)">' +
        [['month', '按月'], ['quarter', '按季度'], ['year', '按年']].map(function (o) {
          return '<option value="' + o[0] + '"' + (STAT_GRAN === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="form-group"><label>开始月份</label><input type="month" value="' + E(STAT_FROM) + '" onchange="xc2ExmStat(\'from\',this.value)"></div>' +
        '<div class="form-group"><label>结束月份</label><input type="month" value="' + E(STAT_TO) + '" onchange="xc2ExmStat(\'to\',this.value)"></div></div>';
    }
    var label = DIM === 'screeningOrg' ? '机构' : (DIM === 'region' ? '地区' : '项目');
    var opts = '<option value="">全部' + label + '</option>' + statValueOptions().map(function (o) {
      return '<option value="' + E(o) + '"' + (o === STAT_VAL ? ' selected' : '') + '>' + E(o) + '</option>';
    }).join('');
    return '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' +
      '<div class="form-group"><label>' + label + '</label><select onchange="xc2ExmStat(\'val\',this.value)">' + opts + '</select></div></div>';
  }
  function statList() {
    return XC2.db.records.filter(function (r) {
      if (DIM !== 'month' && STAT_VAL && statRawKey(r) !== STAT_VAL) return false;
      if (DIM === 'month') {
        var mth = monthOf(r);
        if (STAT_FROM && (!mth || mth < STAT_FROM)) return false;
        if (STAT_TO && (!mth || mth > STAT_TO)) return false;
      }
      return true;
    });
  }
  /* 统计弹窗：维度切换后直接展示完成率、阳性率柱状图与明细表，不再嵌套「查看图表」弹窗 */
  function rateOf(part, total) { return total ? Number((part / total * 100).toFixed(1)) : 0; }
  function chartCell(title, html) {
    return '<div class="xc2-chart-cell"><div class="xc2-chart-cell-title">' + E(title) + '</div>' + html + '</div>';
  }
  function statsPanelHtml() {
    var groups = groupStats(statList(), statDimKey);
    var dimLabel = DIM === 'screeningOrg' ? '按机构' : (DIM === 'region' ? '按地区' : (DIM === 'month' ? '按时间' : '按项目'));
    var title = '检查完成率与阳性率统计（' + dimLabel + '）';
    var doneChart = XR2.columnChart(groups.map(function (g) { return { key: g.key, n: rateOf(g.done, g.total) }; }), { title: '检查完成率(%)' });
    var posChart = XR2.columnChart(groups.map(function (g) { return { key: g.key, n: rateOf(g.positive, g.done) }; }), { title: '检查阳性率(%)' });
    return '<div style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap">' + dimButtons() + '</div>' +
      statFilterBar() +
      '<div class="xc2-chart-cell-title" style="margin-bottom:8px">' + E(title) + '</div>' +
      '<div class="xc2-callout">完成率＝已完成检查人数 / 评估人数；阳性率＝阳性人数 / 已完成检查人数，用于绩效评估。</div>' +
      '<div class="xc2-chart-grid">' + chartCell('检查完成率（%）', doneChart) + chartCell('检查阳性率（%）', posChart) + '</div>' +
      '<div style="margin-top:14px">' + (groups.length ? statTable(groups) : XR2.empty('暂无符合条件的评估记录')) + '</div>';
  }
  /* 趋势弹窗：直接展示两个指标的趋势图和明细表 */
  function trendPanelHtml() {
    var all = XC2.db.records.filter(function (r) {
      var mth = monthOf(r);
      if (STAT_FROM && (!mth || mth < STAT_FROM)) return false;
      if (STAT_TO && (!mth || mth > STAT_TO)) return false;
      return true;
    });
    var rows = trendStats(all, STAT_GRAN);
    var doneSeries = rows.map(function (g) { return { key: g.key, n: rateOf(g.done, g.total) }; });
    var posSeries = rows.map(function (g) { return { key: g.key, n: rateOf(g.positive, g.done) }; });
    var granLabel = STAT_GRAN === 'year' ? '按年' : (STAT_GRAN === 'quarter' ? '按季度' : '按月');
    var controls = '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' +
      '<div class="form-group"><label>统计粒度</label><select onchange="xc2ExmTrend(\'gran\',this.value)">' +
      [['month', '按月'], ['quarter', '按季度'], ['year', '按年']].map(function (o) {
        return '<option value="' + o[0] + '"' + (STAT_GRAN === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-group"><label>开始月份</label><input type="month" value="' + E(STAT_FROM) + '" onchange="xc2ExmTrend(\'from\',this.value)"></div>' +
      '<div class="form-group"><label>结束月份</label><input type="month" value="' + E(STAT_TO) + '" onchange="xc2ExmTrend(\'to\',this.value)"></div></div>';
    return controls +
      '<div class="xc2-chart-cell-title" style="margin-bottom:8px">检查完成率、阳性率随时间变化趋势（' + granLabel + '）</div>' +
      '<div class="xc2-callout">按筛查时间所属周期统计完成率与阳性率变化（当前' + granLabel + '）。</div>' +
      '<div class="xc2-chart-cell" style="margin-bottom:14px"><div class="xc2-chart-cell-title">检查完成率随时间变化（%）</div>' +
      XR2.trendChart(doneSeries, { title: '完成率趋势' }) + '</div>' +
      '<div class="xc2-chart-cell" style="margin-bottom:14px"><div class="xc2-chart-cell-title">检查阳性率随时间变化（%）</div>' +
      XR2.trendChart(posSeries, { title: '阳性率趋势' }) + '</div>' +
      (rows.length ? trendTable(rows) : XR2.empty('暂无趋势数据'));
  }
  var statsModalEl = null, trendModalEl = null;
  function openStatsModal() {
    if (trendModalEl) { if (trendModalEl.close) trendModalEl.close(); trendModalEl = null; }
    statsModalEl = QCC.modal({ title: '完成率 / 阳性率统计', wide: true, body: '<div id="xc2-stats-modal-body">' + statsPanelHtml() + '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>',
      onClose: function () { statsModalEl = null; } });
  }
  function openTrendModal() {
    if (statsModalEl) { if (statsModalEl.close) statsModalEl.close(); statsModalEl = null; }
    trendModalEl = QCC.modal({ title: '时间趋势分析', wide: true, body: '<div id="xc2-trend-modal-body">' + trendPanelHtml() + '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>',
      onClose: function () { trendModalEl = null; } });
  }
  function renderListPage() {
    return XR2.page({ id: 'xc2-exam', title: '筛查管理', body: renderList() });
  }

  /* ---------- 表单与弹窗 ---------- */
  function toLocalInput(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s.slice(0, 16);
    return s.length >= 16 && s.indexOf(' ') > 0 ? s.slice(0, 16).replace(' ', 'T') : '';
  }
  function formHtml(d, recOpts) {
    function sel(key, cur) {
      return '<option value="">—</option>' + (ENUMS[key] || []).map(function (o) {
        return '<option value="' + E(o) + '"' + (o === cur ? ' selected' : '') + '>' + E(o) + '</option>';
      }).join('');
    }
    return '<div class="xc2-form-grid">' +
      '<div class="full"><label class="req">关联居民登记 / 问卷评估记录</label><select id="xc2x-no">' + recOpts + '</select></div>' +
      '<div><label>筛查时间</label><input id="xc2x-time" type="datetime-local" value="' + E(toLocalInput(d.screeningTime)) + '"></div>' +
      '<div><label>筛查机构</label><input id="xc2x-org" value="' + E(d.screeningOrg) + '" placeholder="实施筛查的机构"></div>' +
      '<div><label>肺癌筛查结果</label><select id="xc2x-lung">' + sel('lungResult', d.lungResult) + '</select></div>' +
      '<div><label>结肠镜结果</label><select id="xc2x-colon">' + sel('colonoscopyResult', d.colonoscopyResult) + '</select></div>' +
      '<div class="full"><label>结直肠癌病理结果</label><select id="xc2x-path">' + sel('colorectalPathology', d.colorectalPathology) + '</select></div>' +
      '</div>';
  }
  function openForm(existing) {
    var isNew = !existing;
    if (isNew && !XC2.db.records.length) { toast('请先在「高危因素评估明细」添加评估记录', 'error'); return; }
    var d = existing || { assessmentNo: '', screeningTime: '', screeningOrg: '', lungResult: '', colonoscopyResult: '', colorectalPathology: '' };
    var recOpts = XC2.db.records.map(function (r) {
      return '<option value="' + E(r.assessmentNo) + '"' + (r.assessmentNo === d.assessmentNo ? ' selected' : '') + '>' +
        E(r.assessmentNo + ' · ' + r.name + ' · ' + r.idCard + ' · ' + r.cancerType) + '</option>';
    }).join('');
    var m = QCC.modal({
      title: isNew ? '登记筛查结果' : '编辑筛查结果 · ' + d.assessmentNo, wide: true, body: formHtml(d, recOpts),
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2x-save">保存</button>'
    });
    m.el.querySelector('#xc2x-save').addEventListener('click', function () {
      var no = m.el.querySelector('#xc2x-no').value;
      var rec = XC2.db.records.filter(function (r) { return r.assessmentNo === no; })[0];
      if (!rec) { toast('请选择评估记录', 'error'); return; }
      rec.screeningTime = m.el.querySelector('#xc2x-time').value.replace('T', ' ');
      rec.screeningOrg = m.el.querySelector('#xc2x-org').value.trim();
      rec.lungResult = m.el.querySelector('#xc2x-lung').value;
      rec.colonoscopyResult = m.el.querySelector('#xc2x-colon').value;
      rec.colorectalPathology = m.el.querySelector('#xc2x-path').value;
      rec.updatedAt = XC2.nowIso(); rec.updatedBy = XC2.role();
      XC2.upsertRecord(rec);
      window.xc2ExamReset(no);
      toast('已保存筛查结果并重新生成 AI 辅助判读');
      m.close(); XR2.rerender();
    });
  }
  /* 居民登记自动关联：以身份证号归并同一居民的问答/筛查记录；无身份证号时按问卷评估编号单列，手机号仅作辅助核对 */
  function residentRecords(r) {
    var same = r.idCard
      ? XC2.db.records.filter(function (x) { return x.idCard === r.idCard; })
      : XC2.db.records.filter(function (x) { return x.assessmentNo === r.assessmentNo; });
    return same.length ? same : [r];
  }
  function byAssessmentTime(a, b) { return String(a.assessmentTime || '').localeCompare(String(b.assessmentTime || '')); }
  function phonePending(r) {
    return r.phone ? XC2.db.records.filter(function (x) {
      return x.assessmentNo !== r.assessmentNo && x.phone === r.phone && x.idCard !== r.idCard;
    }) : [];
  }
  function sectionTitle(text, hint) {
    return '<div style="display:flex;align-items:baseline;gap:8px;margin:16px 0 6px"><span style="font-size:13px;font-weight:600;color:#1e293b">' + E(text) + '</span>' +
      (hint ? '<span class="xc2-muted" style="font-size:12px">' + E(hint) + '</span>' : '') + '</div>';
  }
  function screeningSection(r, list) {
    var rs = list.filter(screened).sort(byAssessmentTime);
    var body = rs.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      ['序号', '问卷评估编号', '筛查时间', '筛查机构', '肺癌筛查结果', '结肠镜结果', '结直肠癌病理结果', '标记'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rs.map(function (x, i) {
        return '<tr' + (x === r ? ' style="background:#f0f6ff"' : '') + '><td>' + (i + 1) + '</td><td class="code">' + E(x.assessmentNo) + '</td>' +
          '<td class="code">' + E(XC2.fmtDateTime(x.screeningTime) || '—') + '</td><td>' + E(x.screeningOrg || '—') + '</td>' +
          '<td>' + badge(x.lungResult) + '</td><td>' + badge(x.colonoscopyResult) + '</td><td>' + badge(x.colorectalPathology) + '</td>' +
          '<td>' + (x === r ? XR2.badge('当前检查', 'badge-success') : XR2.badge('关联记录', 'badge-orange')) + '</td></tr>';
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
  function pendingHtml(r) {
    var list = phonePending(r);
    if (!list.length) return '';
    return sectionTitle('手机号待核对记录（' + list.length + ' 条）', '手机号相同但身份证号不同，仅供参考，不自动关联') +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>问卷评估编号</th><th>姓名</th><th>身份证号</th><th>问卷评估时间</th><th>评估结果</th><th>筛查机构</th></tr></thead><tbody>' +
      list.map(function (x) {
        return '<tr><td class="code">' + E(x.assessmentNo) + '</td><td>' + E(x.name) + '</td><td class="code">' + E(x.idCard) + '</td>' +
          '<td>' + E(XC2.fmtDateTime(x.assessmentTime)) + '</td><td>' + E(x.assessmentResult) + '</td><td>' + E(x.screeningOrg) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function openDetail(no) {
    var r = XC2.db.records.filter(function (x) { return x.assessmentNo === no; })[0];
    if (!r) return;
    var ai = aiFor(r), rv = reviewFor(r), dec = decisionOf(r);
    var fields = [
      { label: '姓名', value: r.name || '—' }, { label: '性别', value: r.gender || '—' },
      { label: '年龄', value: r.age || '—' }, { label: '身份证号', value: r.idCard || '—' },
      { label: '手机号', value: r.phone || '—' },
      { label: '关联方式', value: r.idCard ? '身份证号自动关联居民登记' : '无身份证号，按问卷评估编号单列' }
    ];
    fields.push({ label: 'AI辅助判读', html: '<span>' + E(RESULT_KEYS.map(function (k) { return RESULT_LABELS[k] + '：' + (ai[k] || '—'); }).join('；')) + '</span>' +
      '<span style="display:inline-flex;gap:6px;margin-left:8px;vertical-align:middle">' +
      '<button type="button" class="btn ' + (dec === '通过' ? 'btn-primary' : 'btn-outline') + ' btn-xs" id="xc2-detail-pass">通过</button>' +
      '<button type="button" class="btn ' + (dec === '不通过' ? 'btn-danger' : 'btn-outline') + ' btn-xs" id="xc2-detail-reject">不通过</button>' +
      '</span>' });
    fields.push({ label: 'AI审核结论', value: dec + (rv.by ? '（' + rv.by + ' · ' + XC2.fmtDateTime(rv.at) + '）' : '') });
    var body = '<dl class="xc2-kv">' + fields.map(function (p) {
      return '<dt>' + E(p.label) + '</dt><dd>' + (p.html != null ? p.html : E(p.value)) + '</dd>';
    }).join('') + '</dl>';
    var resident = residentRecords(r);
    body += screeningSection(r, resident) + questionnaireSection(r, resident) + pendingHtml(r);
    QCC.modal({ title: '筛查结果详情 · ' + r.name, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button><button class="btn btn-primary" data-xc2="exmGoReg">前往居民登记</button>',
      onMount: function (box, close) {
        function decide(pass) {
          setDecision(r, pass);
          toast(pass ? '已通过 AI 辅助判读' : '已标记为不通过');
          close();
          XR2.rerender();
          openDetail(no);
        }
        var passBtn = box.querySelector('#xc2-detail-pass');
        var rejectBtn = box.querySelector('#xc2-detail-reject');
        if (passBtn) passBtn.addEventListener('click', function () { decide(true); });
        if (rejectBtn) rejectBtn.addEventListener('click', function () { decide(false); });
      } });
  }
  /* ---------- 动作 ---------- */
  var A = XR2.actions;
  A.exmCreate = function () { openForm(null); };
  A.exmEdit = function (no) { openForm(XC2.db.records.filter(function (r) { return r.assessmentNo === no; })[0]); };
  A.exmDetail = function (no) { openDetail(no); };
  /* 页面动作 */
  A.exmGoReg = function () { XR2.go('xc2-registration'); };
  A.exmTab = tabTo;
  A.exmDim = dimTo;
  A.exmDelete = function (no) {
    showConfirm('清除筛查结果', '确定清除问卷评估编号 ' + no + ' 的筛查时间、筛查机构与三项结果吗？', function () {
      var r = XC2.db.records.filter(function (x) { return x.assessmentNo === no; })[0];
      if (!r) return;
      RESULT_KEYS.concat(['screeningTime', 'screeningOrg']).forEach(function (k) { r[k] = ''; });
      r.updatedAt = XC2.nowIso(); r.updatedBy = XC2.role();
      XC2.upsertRecord(r); window.xc2ExamReset(no);
      toast('已清除筛查结果'); XR2.rerender();
    });
  };
  A.exmImport = function () { if (XR2.actions.asmImport) XR2.actions.asmImport(); };
  A.exmExport = function () {
    var rs = XC2.db.records.filter(matched);
    var heads = FIELDS.map(function (f) { return f.label; }).concat(['AI辅助判读(肺癌)', 'AI辅助判读(结肠镜)', 'AI辅助判读(病理)', 'AI审核结论', '审核人', '审核时间']);
    var rows = rs.map(function (r) {
      var ai = aiFor(r), rv = reviewFor(r);
      return FIELDS.map(function (f) { return r[f.key] || ''; }).concat([
        ai.lungResult || '', ai.colonoscopyResult || '', ai.colorectalPathology || '', decisionOf(r),
        rv.by || '', rv.at ? XC2.fmtDateTime(rv.at) : ''
      ]);
    });
    XC2.toCsv('筛查检查结果明细.csv', heads, rows);
    toast('已导出 ' + rs.length + ' 条');
  };

  XR2.register('xc2-exam', renderListPage);
})();
