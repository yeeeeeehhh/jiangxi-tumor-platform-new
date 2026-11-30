/* death-stats.js — 死亡信息管理 ▸ 死亡统计报表与分析报告
 *
 * 挂载：death-module.js 的「死亡信息列表」工具栏 → view='report'（单页两页签，不新增菜单）
 *   Tab1 统计报表   ：各地区 / 各癌种的死亡统计报表（含关键指标值），只反映当前筛选范围，不落库；
 *                     顶部「生成报告」就地展开文字版分析报告（模板 + 数据填充，可导出 Word / 打印存 PDF）
 *   Tab2 报告记录   ：文字版分析报告留痕（报告ID/名称/统计周期/生成时间/生成人）
 *                     报告记录栏 = 分析报告正文留痕（报告ID/正文快照/结论/快照版本，可回看详情、导出 Word）
 *                     「生成报告」直接落这里
 *
 * 口径（与死亡信息列表完全同源，不另起数据）：
 *   行集 = window.deathStatsSource.rows()，即 dccCurrentRows()（列表当前筛选后的死亡记录）
 *   分母 = window.DKH_DATA（全站唯一人口事实源）：11 个设区市常住人口（万人）
 *   率   = 死亡数 ÷ 人口 × 10 万（粗死亡率）
 *   肿瘤相关死亡率 = 判定「是」例数 ÷ 该维度全部死亡例数（构成比，不是人口标化率）
 *
 * 限制（如实标注，不编造）：
 *   1. DKH_DATA 只到市级。区县人口未入台账 → 区县行的「死亡率」显示「—」，
 *      只出例数与构成比。UI 明示原因。
 *   2. 无年龄别人口 → 只出粗率，不出中标率 / 世标率。报告中注明。
 */
(function () {
  'use strict';

  var REC_LS = 'jx.death-stats.records.v1';
  var REPORT_LS = 'jx.death-stats.reports.v1'; // 分析报告留痕（趋势报告快照）
  var SNAP_PREFIX = 'DV-';
  var SNAP_LS = 'jx.death-stats.snapshots.v1'; // 指纹→(序号,年份) 映射：同批数据恒定、任一变化即新号（需求 2.9）

  /* ==================== 工具 ==================== */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { n = String(n); while (n.length < 3) n = '0' + n; return n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function dateStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }
  /** 生成人（需求 3.4）：顶栏用户名剥掉「（角色）」后缀取姓名；取不到时「当前用户」 */
  function currentUserName() {
    var t = String((document.getElementById('currentUserName') || {}).textContent || '');
    t = t.replace(/（[^）]*）|\([^)]*\)/g, '').trim();
    return t || '当前用户';
  }
  window.currentUserName = currentUserName;
  function toastMsg(m, t) { if (typeof window.toast === 'function') window.toast(m, t || 'success'); }
  function elVal(id) { var el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value) : ''; }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCsv(rows) {
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }
  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) {
      toastMsg('导出失败，请重试', 'error');
      return false;
    }
  }

  /* ==================== 行政区划 ==================== */
  /* 名称 → 编码。市用 DKH_DATA.adcode 为准（与本表一致）；
     区县用 GB/T 2260 标准码，仅覆盖死亡记录中实际出现的 12 个区县。 */
  var REGION_CODES = {
    '江西省': '360000',
    '南昌市': '360100', '景德镇市': '360200', '萍乡市': '360300', '九江市': '360400',
    '新余市': '360500', '鹰潭市': '360600', '赣州市': '360700', '吉安市': '360800',
    '宜春市': '360900', '抚州市': '361000', '上饶市': '361100',
    '东湖区': '360102', '西湖区': '360103', '青云谱区': '360104', '青山湖区': '360111',
    '浔阳区': '360403', '章贡区': '360702', '信州区': '361102', '袁州区': '360902',
    '临川区': '361002', '吉州区': '360802', '珠山区': '360203', '安源区': '360302'
  };

  /** 「南昌市东湖区」→「南昌市」；「南昌市」→「南昌市」；其余原样返回 */
  function cityOf(regionName) {
    var s = String(regionName || '');
    var m = s.match(/^(.+?市)/);
    return m ? m[1] : s;
  }

  /** 名称 → 编码；区县取区县码，市取市码 */
  function regionCodeOf(regionName) {
    var s = String(regionName || '');
    if (!s) return '';
    if (REGION_CODES[s]) return REGION_CODES[s];
    var city = cityOf(s);
    if (city !== s) {
      var county = s.slice(city.length);
      if (REGION_CODES[county]) return REGION_CODES[county];
    }
    return REGION_CODES[city] || '';
  }

  /** 编码层级：省市县 */
  function codeLevel(code) {
    var c = String(code || '');
    if (c.length !== 6) return '';
    if (c.slice(2) === '0000') return 'prov';
    if (c.slice(4) === '00') return 'city';
    return 'county';
  }

  /* ==================== 人口分母（唯一事实源 DKH_DATA） ==================== */
  var _cityPop = null;
  function cityPopMap() {
    if (_cityPop) return _cityPop;
    _cityPop = {};
    var d = window.DKH_DATA;
    if (d && d.base && d.base.length) {
      d.base.forEach(function (b) {
        var p = Number(b.pop);
        if (isFinite(p) && p > 0) _cityPop[b.name] = Math.round(p * 10000); // 万人 → 人
      });
    }
    return _cityPop;
  }
  function provPop() {
    var d = window.DKH_DATA;
    var p = d && d.prov ? Number(d.prov.pop) : NaN;
    return isFinite(p) && p > 0 ? Math.round(p * 10000) : null;
  }

  /**
   * 取分母。level='prov' 取全省；否则按所属设区市取。
   * 区县无独立人口台账 → 返回 null（调用方据此把率置「—」并说明原因）
   */
  function popOf(regionName, level) {
    if (level === 'prov') return provPop();
    return cityPopMap()[cityOf(regionName)] || null;
  }

  /* ==================== 数据源（与列表同源） ==================== */
  function srcRows() {
    var s = window.deathStatsSource;
    if (s && typeof s.rows === 'function') return s.rows();
    /* 兜底：deathStatsSource 未暴露时退回随访主表，保证页面不白屏 */
    var store = (typeof window.ensureFollowupStore === 'function') ? window.ensureFollowupStore() : (window.followupData || []);
    return (store || []).filter(function (r) { return r.status === '死亡' && !r.voided; });
  }
  function ageGroupOfRow(r) {
    var s = window.deathStatsSource;
    if (s && typeof s.ageGroupOf === 'function') return s.ageGroupOf(r);
    return '未知';
  }
  function isRelated(r) {
  var s = window.deathStatsSource;
  if (s && typeof s.isRelated === 'function') return s.isRelated(r);
  return false;
}
  function rowDate(r) {
    return String((r && (r.deathDate || r.lastContact)) || '');
  }
  function periodOf(r) {
    var d = rowDate(r);
    return d.length >= 4 ? d.slice(0, 4) : '';
  }

  /* ==================== 状态 ==================== */
  var state = window.deathStatsState = window.deathStatsState || {
    tab: 'report',     // report | doc | records
    recView: 'report', // 兼容保留：记录页现在只有报告记录
    period: '',        // '' = 全部时间；YYYY-MM = 该自然月（年前缀 YYYY 也生效）
    region: '',        // '' = 全省（按设区市汇总）；设区市名 = 该市按区县汇总
    rootCat: '',       // 根本死因类别（肿瘤 / 心脑血管疾病 / 呼吸系统疾病 / 其他 / 死因不详）
    cancer: '',        // 限定癌种（仅当根本死因=肿瘤时可用；只过滤行，不改变按地区分组）
    ageGroup: '',      // '' = 全部年龄组（限定年龄分组，桶与 death-module ageGroupOf 一致）
    sex: '',           // '' = 合计（限定性别）
    highlight: '',     // 结果表行高亮（点行切换）
    docOpen: false,    // 兼容保留：文字报告已不再就地展开，正文只在「报告记录」详情里看
    trendOpen: false,  // 统计报表页内：趋势图（独立按钮「生成趋势图」）是否已展开
    trendView: 'cards',// cards | compare | table
    trendSpan: '5',    // 趋势跨度（年）
    trendHidden: []    // 标准化对比中隐藏的指标 key
  };
  /* 旧版状态残留清理：分组维度（dim）已按需求移除，地区层级（level）并入地区选择（region） */
  delete state.dim; delete state.level;
  if (typeof state.region !== 'string') state.region = '';
  function refresh() {
    if (typeof window.renderPage === 'function') window.renderPage('death-info');
  }
  /* 根本死因变化：离开「肿瘤」时清空癌种，避免残留无效筛选 */
  window.deathStatsSetRootCat = function (v) {
    state.rootCat = v || '';
    if (state.rootCat !== '肿瘤') state.cancer = '';
    refresh();
  };
  window.deathStatsSet = function (k, v) {
    state[k] = v;
    /* 趋势面板随筛选实时重算（与数据中心▸统计分析行为一致），无需清空重生成 */
    refresh();
  };

  /* ==================== 行集切分 ==================== */
  var AGE_GROUPS = ['0-44岁', '45-59岁', '60-69岁', '70岁以上', '未知']; // 与 death-module.ageGroupOf 分桶一致
  var SEX_OPTIONS = ['男', '女'];
  function scopedRows() {
    var rows = srcRows();
    var out = rows.filter(function (r) {
      /* 时间选择组件给 YYYY-MM（也可手工清成空）；按死亡日期前缀匹配，年前缀同样生效 */
      if (state.period && rowDate(r).slice(0, state.period.length) !== state.period) return false;
      if (state.region && cityOf(String(r.region || '')) !== state.region) return false;
      if (state.rootCat && rootCatOfRow(r) !== state.rootCat) return false;
      /* 癌种只在根本死因为「肿瘤」时有意义（其他类别下癌种下拉不可用） */
      if (state.cancer && state.rootCat === '肿瘤' && String(r.site || '') !== state.cancer) return false;
      if (state.ageGroup && ageGroupOfRow(r) !== state.ageGroup) return false;
      if (state.sex && String(r.sex || '') !== state.sex) return false;
      return true;
    });
    return out;
  }
  function rootCatOfRow(r) {
    var src = window.deathStatsSource;
    if (src && typeof src.rootCatOf === 'function') return src.rootCatOf(r) || '';
    return '';
  }
  function rootCatOptions() {
    var src = window.deathStatsSource;
    var list = (src && typeof src.rootCategories === 'function' && src.rootCategories()) ||
      ['肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];
    return list;
  }
  function cancersOf(rows) {
    var m = {};
    rows.forEach(function (r) { var s = String(r.site || '').trim(); if (s) m[s] = 1; });
    return Object.keys(m).sort();
  }
  /* 地区选择组件的市列表：jx-geo 的 11 个设区市为准，数据里出现的不在名单内的市补在后面 */
  function citiesOf(rows) {
    var list = [], seen = {};
    var geo = (typeof window !== 'undefined' && window.JX_GEO && window.JX_GEO.cities) || [];
    geo.forEach(function (c) { if (c && c.full && !seen[c.full]) { seen[c.full] = 1; list.push(c.full); } });
    rows.forEach(function (r) {
      var c = cityOf(String(r.region || ''));
      if (c && !seen[c]) { seen[c] = 1; list.push(c); }
    });
    return list;
  }

  /** 分组键：全省视图按设区市汇总；选定市后按区县汇总 */
  function keyOf(r) {
    var rg = String(r.region || '未知地区');
    return state.region ? rg : cityOf(rg);
  }

  /* ==================== 报表计算 ==================== */
  /**
   * @returns {{ rows:Array, total:Object, scope:Object, snapshotId:string }}
   * 每行：{ key, code, icd, level, n, related, pop, rate, share, relatedRate }
   * icd：该分组内死因 ICD10 前 3 位（类目）出现最多的一个，供「统计分析同款表」首列展示
   */
  function buildReport() {
    var rows = scopedRows();
    var agg = {};
    rows.forEach(function (r) {
      var k = keyOf(r);
      if (!agg[k]) agg[k] = { key: k, n: 0, related: 0, byIcd: {} };
      agg[k].n += 1;
      if (isRelated(r)) agg[k].related += 1;
      var icd = String(r.icd10 || '').trim().slice(0, 3).toUpperCase();
      if (icd) agg[k].byIcd[icd] = (agg[k].byIcd[icd] || 0) + 1;
    });

    var totalN = rows.length;
    var list = Object.keys(agg).map(function (k) {
      var a = agg[k];
      var code = regionCodeOf(a.key);
      var lv = state.region ? 'county' : 'city';
      /* 需求 2.6：区县无人口台账，行级分母强制为空 → 率为「—」、排序按例数、
         记录落「死亡数」类型、CSV 率格留空、报告不出地区差异结论。
         popOf 对区县会回退所属市人口（供别处复用），这里必须显式拦掉。 */
      var pop = state.region ? null : popOf(a.key, 'city');
      var icdKeys = Object.keys(a.byIcd).sort(function (x, y) { return a.byIcd[y] - a.byIcd[x] || (x < y ? -1 : 1); });
      return {
        key: a.key,
        code: code,
        icd: icdKeys.length ? icdKeys[0] : '',
        level: lv,
        n: a.n,
        related: a.related,
        pop: pop,
        rate: pop ? Number((a.n / pop * 100000).toFixed(2)) : null,
        share: totalN ? Number((a.n / totalN * 100).toFixed(1)) : 0,
        relatedRate: a.n ? Number((a.related / a.n * 100).toFixed(1)) : 0
      };
    });

    /* 排序（需求 4.3）：有率的按率降序（率同按例数降序），无率的按例数降序；
       例数再相同按名称升序兜底 */
    list.sort(function (a, b) {
      function byName(x, y) { return x.key < y.key ? -1 : x.key > y.key ? 1 : 0; }
      if (a.rate != null && b.rate != null) return b.rate - a.rate || b.n - a.n || byName(a, b);
      if (a.rate != null) return -1;
      if (b.rate != null) return 1;
      return b.n - a.n || byName(a, b);
    });

    var total = { n: totalN, related: rows.filter(isRelated).length };
    total.pop = state.region ? null : provPop();
    /* 空集不给 0.00/10万：「没有数据」与「零死亡」是两件事，前者必须是 null（渲染成「—」） */
    total.rate = (total.pop && totalN > 0) ? Number((totalN / total.pop * 100000).toFixed(2)) : null;
    total.relatedRate = totalN ? Number((total.related / totalN * 100).toFixed(1)) : null;

    return { rows: list, total: total, snapshotId: dataSnapshotId(rows), scoped: rows };
  }

  /** 数据版本号（需求 2.9）：输入 = 记录条数 | 最近修改时间 | 最近死亡日期。
   *  同三项 → 查映射表复用同一 (序号,年份)；任一变化 → 新指纹分配下一序号。
   *  序号用满 999 后淘汰最小序号（最旧指纹）复用，保证格式恒为三位。 */
  function dataSnapshotId(rows) {
    var maxU = '', maxD = '';
    rows.forEach(function (r) {
      var u = String(r.updateTime || r.createTime || '');
      if (u > maxU) maxU = u;
      var d = String(r.deathDate || '');
      if (d > maxD) maxD = d;
    });
    var fp = rows.length + '|' + maxU + '|' + maxD;
    var map = {};
    try { map = JSON.parse(localStorage.getItem(SNAP_LS) || '{}') || {}; } catch (e) { map = {}; }
    if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
    if (!map[fp]) {
      var max = 0;
      Object.keys(map).forEach(function (k) { var s = map[k] && map[k].s; if (s > max) max = s; });
      var seq = max + 1;
      if (seq > 999) {
        var minK = null;
        Object.keys(map).forEach(function (k) { if (minK === null || map[k].s < map[minK].s) minK = k; });
        if (minK !== null) { seq = map[minK].s; delete map[minK]; } else seq = 999;
      }
      map[fp] = { s: seq, y: new Date().getFullYear() };
      try { localStorage.setItem(SNAP_LS, JSON.stringify(map)); } catch (e) {}
    }
    return SNAP_PREFIX + map[fp].y + '-' + pad3(map[fp].s);
  }

  /* ==================== 统计口径（不落库） ====================
     2026-11-30：统计记录（逐行元数据留痕）整体取消。统计只反映「当前筛选范围」，
     不保存、不留痕；报表表格本身就是当期口径，报告记录只由「生成报告」产生。
     这里保留 loadRecords/saveRecords 作为空壳（兼容旧调用与历史 localStorage 清理）。 */
  function loadRecords() { return []; }
  function saveRecords() {}
  /* 兼容旧调用：不再保存，改为提示「统计不落库」 */
  window.deathStatsSave = function () {
    toastMsg('统计报表只反映当前筛选范围，不再单独保存统计记录；如需留痕请点「生成报告」');
  };
  window.deathStatsDelRecord = function () {};
  window.deathStatsClearRecords = function () {};
  window.deathStatsExportRecords = function () {};

  /* ==================== 分析报告留痕（趋势报告快照） ==================== */
  function loadReports() {
    try {
      var a = JSON.parse(localStorage.getItem(REPORT_LS) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function saveReports(list) {
    try { localStorage.setItem(REPORT_LS, JSON.stringify(list.slice(0, 200))); } catch (e) {}
  }
  function nextReportSeq() {
    var max = 0;
    loadReports().forEach(function (r) {
      var id = String(r.reportId || '');
      var i = id.lastIndexOf('-');
      if (i < 0) return;
      var n = parseInt(id.slice(i + 1), 10);
      if (n > max) max = n;
    });
    return max + 1;
  }

  /**
   * 「生成报告」= 直接生成一份文字版分析报告并存入「报告记录」，
   * 不在统计报表页下方就地展开正文（2026-11-30 交互调整）。
   * 存的是模板填充后的完整正文数据（抬头、总体情况、明细、年度趋势、结论），
   * 不只是筛选条件，所以数据后续变化也能回看当时报告长什么样、导出当时的 Word。
   * 旧版只看趋势图的快照（无 doc 字段）仍可详情查看，只是不能导出正文。
   */
  function generateReportRecord(silent) {
    var data = dsBuildTrendData();
    var doc = buildDocReport();
    if (!data.rows.length && !doc.totals.n) {
      toastMsg('当前条件下没有可生成的分析报告数据', 'error'); return null;
    }
    var list = loadReports();
    var rec = {
      reportId: 'DRP-' + dateStamp() + '-' + pad3(nextReportSeq()),
      title: doc.title,
      period: state.period || '全部时间',
      region: state.region || '',
      cancer: state.cancer || '全部癌种',
      ageGroup: state.ageGroup || '全部年龄组',
      sex: state.sex || '合计',
      span: dsTrendSpanYears(),
      startYear: doc.startYear,
      endYear: doc.endYear,
      snapshotId: doc.snapshotId,
      filterSnapshot: filterSnapshotText(),
      summary: '死亡 ' + doc.totals.n + ' 例 / 肿瘤相关 ' + doc.totals.related + ' 例 / 肿瘤相关率 ' +
        (doc.totals.relatedRate == null ? '—' : doc.totals.relatedRate.toFixed(1) + '%'),
      doc: doc,
      metrics: DS_TREND_METRICS.map(function (m) {
        return { key: m.key, name: m.name, unit: m.unit, kind: m.kind };
      }),
      rows: data.rows.map(function (r) {
        return { year: r.year, death: r.death, deathCrude: r.deathCrude, related: r.related, relatedRate: r.relatedRate };
      }),
      createdAt: nowStr(),
      createdBy: currentUserName()
    };
    list.unshift(rec);
    saveReports(list);
    return rec;
  }

  /* 工具栏「生成报告」：按当前筛选范围生成报告，直接弹出预览（可导出 Word / 打印），不落库 */
  window.deathStatsGenerateReport = function () {
    var doc = buildDocReport();
    if (!doc.totals.n) { toastMsg('当前条件下没有可纳入的死亡记录，无法生成报告', 'error'); return; }
    var head =
      '<dl class="ds-kv">' +
      kvRow('报告名称', esc(doc.title)) +
      kvRow('统计周期 / 范围', esc(doc.period || '全部时间') + '　/　' +
        (doc.region ? ('按地区 · ' + esc(doc.region) + '（区县）') : '按地区 · 全省（设区市）')) +
      kvRow('癌种 / 年龄组 / 性别', esc(doc.cancer || '全部癌种') + '　/　' + esc(doc.ageGroup || '全部年龄组') +
        '　/　' + esc(doc.sex || '合计')) +
      kvRow('数据快照版本ID', '<span class="code">' + esc(doc.snapshotId) + '</span>') +
      kvRow('统计口径', esc(doc.filterSnapshot || '—')) +
      kvRow('生成时间 / 生成人', esc(doc.builtAt || nowStr()) + '　/　' + esc(currentUserName())) +
      '</dl>';
    var body = head +
      '<div class="ds-modal-sec"><h4>报告正文</h4>' +
      '<div class="ds-doc-paper ds-doc-paper--modal">' + docReportHtml(doc) + '</div></div>';
    dsModal('分析报告预览', body,
      '<button class="btn btn-outline btn-sm" onclick="deathStatsExportDoc(\'print\')">打印 / 存为 PDF</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathStatsExportDoc(\'word\')">导出 Word</button>');
    window.__dsLastDoc = doc;
  };

  window.deathStatsDelReport = function (id) {
    saveReports(loadReports().filter(function (r) { return r.reportId !== id; }));
    toastMsg('分析报告已删除');
    refresh();
  };
  window.deathStatsClearReports = function () {
    var n = loadReports().length;
    if (!n) { toastMsg('暂无分析报告可清空', 'error'); return; }
    var doClear = function () { saveReports([]); toastMsg('分析报告已清空'); refresh(); };
    if (typeof window.showConfirm === 'function') {
      window.showConfirm('清空分析报告', '将删除全部 ' + n + ' 份分析报告留痕，不可恢复。确定继续？', doClear);
      return;
    }
    if (window.confirm('确定清空全部分析报告？')) doClear();
  };

  function filterSnapshotText() {
    var parts = [];
    parts.push('时间 ' + (state.period || '全部'));
    parts.push(state.region ? ('地区 ' + state.region + '·按区县') : '地区 全省·按设区市');
    if (state.rootCat) parts.push('根本死因 ' + state.rootCat);
    if (state.rootCat === '肿瘤' && state.cancer) parts.push('限定癌种 ' + state.cancer);
    if (state.ageGroup) parts.push('年龄 ' + state.ageGroup);
    if (state.sex) parts.push('性别 ' + state.sex);
    var st = window.deathInfoState || {};
    if (st.region) parts.push('区划 ' + st.region);
    if (st.rootCat) parts.push('根本死因 ' + st.rootCat);
    if (st.judgement) parts.push('判定 ' + st.judgement);
    if (st.auditStatus) parts.push('审核 ' + st.auditStatus);
    if (st.keyword) parts.push('检索「' + st.keyword + '」');
    return parts.join(' · ');
  }

  /* ==================== 样式（自注入，不依赖 stats-module 是否被访问过） ==================== */
  function ensureStyle() {
    var id = 'death-stats-style';
    var s = document.getElementById(id);
    if (s && s.textContent) return;
    if (!s) {
      s = document.createElement('style');
      s.id = id;
    }
    s.textContent = [
      '/* —— 死亡统计报表与分析报告（death-stats.js 自有样式） —— */',
      '.ds-tabs{display:flex;flex-wrap:nowrap;gap:0;overflow-x:auto;padding:0 14px;background:#fff;border-bottom:1px solid #e5e6eb;scrollbar-width:thin}',
      '.ds-tab{padding:11px 16px;border:0;background:transparent;color:#4e5969;font-weight:500;font-size:13px;cursor:pointer;position:relative;white-space:nowrap;flex:0 0 auto;font-family:inherit}',
      '.ds-tab:hover{color:#165dff}',
      '.ds-tab.active{color:#165dff;font-weight:600}',
      '.ds-tab.active:after{content:"";position:absolute;left:16px;right:16px;bottom:0;height:2px;background:#165dff;border-radius:1px}',
      '.ds-wrap .data-table th.num{text-align:right}',
      '.ds-wrap .data-table td.num{text-align:right;font-variant-numeric:tabular-nums}',
      '.ds-wrap .data-table th.code,.ds-wrap .data-table td.code{font-family:ui-monospace,SFMono-Regular,Consolas,Menlo,monospace;font-size:12.5px;color:#475569}',
      '.da-dim{color:#94a3b8}',
      /* —— 统计报表结果表（自带样式，不依赖 analysis.js 的 da-styles 是否已注入） —— */
      '.ds-wrap .da-table-wrap{overflow:auto;max-height:none;border:1px solid #e5e7eb;border-radius:6px}',
      '.ds-wrap .da-table-wrap .data-table{width:100%!important;min-width:0!important;max-width:none;table-layout:fixed;border-collapse:separate!important;border-spacing:0!important;margin:0;font-size:13px}',
      '.ds-wrap .da-table-wrap th,.ds-wrap .da-table-wrap td{padding:9px 14px!important;height:auto!important;min-height:0;line-height:1.45;vertical-align:middle;border-bottom:1px solid #eef2f7;white-space:nowrap;width:auto!important}',
      '.ds-wrap .da-table-wrap th{background:#f8fafc;color:#475569;font-weight:600;font-size:12.5px;border-bottom:1px solid #e2e8f0}',
      '.ds-wrap .da-table-wrap tbody tr:last-child td{border-bottom:0}',
      '.ds-wrap .da-table-wrap tr.row-click{cursor:pointer}',
      '.ds-wrap .da-table-wrap tr.row-click:hover td{background:#f1f7ff}',
      '.ds-wrap .da-table-wrap tr.row-hl td{background:#e8f2ff!important}',
      '.ds-wrap .da-table-wrap tr.total td{background:#eef4fd!important;font-weight:700;color:#1e293b}',
      '.ds-wrap .da-table-wrap th.txt,.ds-wrap .da-table-wrap td.txt{text-align:left}',      '.ds-wrap .da-table-wrap th.num,.ds-wrap .da-table-wrap td.num{text-align:right;font-variant-numeric:tabular-nums}',
      '.ds-wrap .da-table-wrap td.code{font-family:ui-monospace,SFMono-Regular,Consolas,Menlo,monospace;font-size:12.5px;color:#475569}',
      '.ds-wrap .da-table-hint{margin:0 0 8px;font-size:12px;color:#94a3b8;line-height:1.6}',
      '.ds-unit{font-size:10px;color:#94a3b8;font-weight:400;margin-left:2px}',
      /* —— 筛选条：统一控件高度与基线，避免标签高低不齐 —— */
      '.ds-wrap .filter-toolbar{gap:10px 14px;align-items:flex-end}',
      '.ds-wrap .filter-toolbar .form-group{flex:0 0 auto;min-width:0}',
      '.ds-wrap .filter-toolbar .form-group label{display:block;margin-bottom:5px;font-size:12.5px;color:#64748b;line-height:1.2}',
      '.ds-wrap .filter-toolbar select,.ds-wrap .filter-toolbar input[type=month]{height:32px!important;box-sizing:border-box;border:1px solid #d1d8e0;border-radius:4px;background:#fff;color:#1f2937;font-size:13px;font-family:inherit;padding:0 8px}',
      '.ds-wrap .filter-toolbar input[type=month]{width:150px;min-width:150px}',
      '.ds-wrap .filter-toolbar select{min-width:120px}',
      '.ds-wrap .filter-toolbar select:disabled{background:#f1f5f9;color:#9aa8b8;cursor:not-allowed;border-color:#e2e8f0}',
      '.ds-wrap .filter-toolbar select:disabled+span,.ds-wrap .filter-toolbar .fg-tip{font-size:11px;color:#94a3b8}',
      '.ds-chip{display:inline-block;vertical-align:middle;max-width:620px;height:28px;line-height:26px;padding:0 10px;border-radius:4px;background:#f1f5f9;border:1px solid #e2e8f0;font-size:12px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.ds-chip b{font-weight:600;color:#1f2937}',
      '.ds-chip.snap{background:#eff6ff;border-color:#bfdbfe;color:#1d4ed8}',
      '.ds-chip.snap b{color:#1d4ed8}',
      '/* —— 趋势报告（复制自 analysis.js da-trend，类名 ds- 前缀） —— */',
      '.ds-trend{border:1px solid #e5e7eb;border-radius:6px;background:#fff;padding:12px 14px;display:flex;flex-direction:column;gap:12px}',
      '.ds-trend-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}',
      '.ds-trend-title{font-size:14px;font-weight:700;color:#1e293b}',
      '.ds-trend-sub{font-size:12px;color:#94a3b8;margin-top:2px;line-height:1.5}',
      '.ds-trend-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.ds-trend-tools select{height:30px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:12px;color:#1f2937;padding:0 6px}',
      '.ds-trend-tools .btn{height:30px;font-size:12px}',
      '.ds-trend-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:12px}',
      '.ds-trend-card{border:1px solid #e5e7eb;border-radius:6px;background:#fff;padding:10px 12px}',
      '.ds-trend-card h4{margin:0 0 6px;font-size:13px;color:#1e293b;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.ds-trend-hint{font-size:11px;color:#94a3b8;font-weight:400;margin-left:8px}',
      '.ds-trend-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:2px 0 6px;font-size:12px;color:#475569}',
      '.ds-trend-legend label{display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}',
      '.ds-trend-legend input[type=checkbox]{width:13px;height:13px;margin:0;accent-color:#165dff}',
      '.ds-trend-legend i{display:inline-block;width:14px;height:3px;border-radius:2px}',
      '.ds-trend-svg{width:100%;height:auto;display:block}',
      '.ds-trend-empty{padding:34px 0;text-align:center;color:#94a3b8;font-size:12px}',
      '.ds-trend-table .data-table{min-width:860px!important}',
      '.ds-trend-unit{font-size:10px;color:#94a3b8;font-weight:400;margin-left:2px}',
      '.ds-trend-note{font-size:12px;color:#94a3b8;line-height:1.6}',
      '.ds-seg{display:inline-flex;border:1px solid #e5e7eb;border-radius:4px;overflow:hidden}',
      '.ds-seg button{height:30px;padding:0 12px;border:0;background:#fff;color:#4e5969;font-size:12px;cursor:pointer;font-family:inherit}',
      '.ds-seg button.active{background:#f1f6ff;color:#165dff;font-weight:600}',
      '/* 统计记录页：统计记录 / 报告记录 切换栏 */',
      '.ds-recbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:6px}',
      '.ds-recbar .ds-seg{background:#fff}',
      '.ds-recbar .ds-seg button{height:28px;padding:0 14px;font-size:12.5px}',
      '.ds-recbar-title{font-size:13px;color:#1e293b;font-weight:600}',
      '.ds-recbar-title b{color:#165dff;font-weight:600}',
      '@media(max-width:1100px){.ds-trend-grid{grid-template-columns:1fr}}',
      '/* —— 统计记录详情弹窗（自注入，不依赖其它模块的弹窗样式是否已加载） —— */',
      '.ds-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:1200;display:flex;align-items:flex-start;justify-content:center;padding:6vh 16px;overflow:auto}',
      '.ds-modal{background:#fff;border-radius:8px;width:min(820px,96vw);box-shadow:0 8px 32px rgba(0,0,0,.2);overflow:hidden}',
      '.ds-modal-h{padding:14px 18px;border-bottom:1px solid #e2e8f0;font-weight:600;font-size:14px;color:#1e293b;display:flex;justify-content:space-between;align-items:center;gap:10px}',
      '.ds-modal-b{padding:16px 18px;max-height:68vh;overflow:auto}',
      '.ds-modal-f{padding:12px 18px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px}',
      '.ds-modal-close{cursor:pointer;font-size:20px;line-height:1;color:#94a3b8;padding:0 4px;background:transparent;border:0}',
      '.ds-modal-close:hover{color:#475569}',
      '.ds-kv{display:grid;grid-template-columns:136px minmax(0,1fr);border:1px solid #e5e7eb;border-radius:6px;overflow:hidden}',
      '.ds-kv dt{padding:9px 12px;background:#f8fafc;border-bottom:1px solid #eef2f7;font-size:12.5px;color:#64748b;font-weight:400}',
      '.ds-kv dd{padding:9px 12px;border-bottom:1px solid #eef2f7;font-size:13px;color:#1f2937;margin:0;word-break:break-word}',
      '.ds-kv dt:last-of-type,.ds-kv dd:last-of-type{border-bottom:0}',
      '.ds-modal-sec{margin-top:16px}',
      '.ds-modal-sec h4{margin:0 0 8px;font-size:13px;color:#1e293b;font-weight:600}',
      '.ds-tag{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;border:1px solid}',
      '.ds-tag.unit{color:#1d4ed8;background:#eff6ff;border-color:#bfdbfe}',
      '.ds-tag.report{color:#7c3aed;background:#f5f3ff;border-color:#ddd6fe}',
      '/* —— 文字版分析报告（模板 + 数据填充） —— */',
      '.ds-doc{border:1px solid #e5e7eb;border-radius:6px;background:#f1f5f9;overflow:hidden}',
      '.ds-doc-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;background:#fff;border-bottom:1px solid #e5e7eb}',
      '.ds-doc-bar-t{font-size:13px;font-weight:600;color:#1e293b}',
      '.ds-doc-bar .btn{height:30px;font-size:12px}',
      '.ds-doc-paper{background:#fff;margin:12px;padding:26px 32px;border:1px solid #e5e7eb;border-radius:4px;max-width:960px}',
      '.ds-doc-paper--modal{margin:0;max-width:none;padding:18px 20px;font-size:12.5px}',
      '.ds-doc-chart{margin:0 12px 12px}',
      '.ds-doc-body{color:#1f2937;font-size:13px;line-height:1.75}',
      '.ds-doc-body table{width:100%;border-collapse:collapse}',
      '.ds-doc-body td,.ds-doc-body th{border:1px solid #e5e7eb}',
      '@media(max-width:760px){.ds-doc-paper{margin:8px;padding:16px 14px}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ==================== 统计报表（单视图） ====================
     2026-11-30：统计记录、报告记录两个页签均取消——统计只反映当前筛选范围；
     「生成报告」改为直接弹出报告预览弹窗，可导出 Word，不再落库。 */
  function tabBar() { return ''; }

  function backBar() {
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'stats\';renderPage(\'death-info\')">分布统计</button>' +
      '</div></div>';
  }

  function filterBar() {
    var rows = srcRows();
    var cancers = cancersOf(rows);
    var cities = citiesOf(rows);
    var opts = function (list, cur, allText) {
      return ['<option value=""' + (cur === '' ? ' selected' : '') + '>' + allText + '</option>'].concat(
        list.map(function (v) {
          return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(v) + '</option>';
        })
      ).join('');
    };
    return '<div class="filter-toolbar" style="margin-bottom:12px">' +
      '<div class="form-group"><label>统计时间</label>' +
      '<input type="month" value="' + esc(state.period) + '" onchange="deathStatsSet(\'period\',this.value)" ' +
      'style="height:32px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;color:#1f2937;font-family:inherit" ' +
      'title="留空 = 全部时间；选定年月后按死亡日期的年月过滤"></div>' +
      '<div class="form-group"><label>统计地区</label><select onchange="deathStatsSet(\'region\',this.value)" title="' +
      (state.region ? '该市按区县汇总' : '全省按设区市汇总') + '">' +
      opts(cities, state.region, '全省（按设区市汇总）') + '</select></div>' +
      '<div class="form-group"><label>根本死因</label><select onchange="deathStatsSetRootCat(this.value)" title="按根本死因类别筛选；选「肿瘤」后才可选择癌种">' +
      opts(rootCatOptions(), state.rootCat, '全部根本死因') + '</select></div>' +
      /* 癌种：只有根本死因=肿瘤时才出现，否则置灰并提示 */
      '<div class="form-group"><label>限定癌种</label><select' +
      (state.rootCat === '肿瘤' ? ' onchange="deathStatsSet(\'cancer\',this.value)"' : ' disabled') +
      ' title="' + (state.rootCat === '肿瘤' ? '限定癌种（只过滤行，不改变按地区分组）' : '请先在「根本死因」中选择「肿瘤」') + '">' +
      opts(state.rootCat === '肿瘤' ? cancers : [], state.rootCat === '肿瘤' ? state.cancer : '',
        state.rootCat === '肿瘤' ? '全部癌种' : '需先选「肿瘤」') +
      '</select></div>' +
      '<div class="form-group"><label>年龄分组</label><select onchange="deathStatsSet(\'ageGroup\',this.value)">' +
      opts(AGE_GROUPS, state.ageGroup, '全部年龄组') + '</select></div>' +
      '<div class="form-group"><label>性别</label><select onchange="deathStatsSet(\'sex\',this.value)">' +
      opts(SEX_OPTIONS, state.sex, '合计') + '</select></div>' +
      '</div>';
  }

  function renderReportTab() {
    var rep = buildReport();
    var noPop = !!state.region;
    var head =
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
      '<span style="flex:1"></span>' +
      '<button class="btn btn-outline btn-sm" onclick="deathStatsExportCsv()">导出 CSV</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathStatsGenerateReport()">生成报告</button>' +
      /* 2026-11-30：「生成趋势图」入口暂时隐藏（逻辑保留，后续放开只需恢复这两个按钮） */
      '</div>';

    var warn = noPop
      ? '<div style="margin-bottom:10px;padding:9px 12px;border-radius:6px;background:#fff8e6;border:1px solid #f5d999;font-size:12.5px;color:#8a6d2f">' +
        esc(state.region) + '按区县汇总：区县人口未纳入人口台账，本视图只出死亡例数与构成比；需要死亡率请把「统计地区」切回「全省」。</div>'
      : '';

    /* 表格列（2026-11-30 定稿）：地区编码 / 地区 / 死亡数 / 肿瘤相关例数 / 人口数 /
       肿瘤相关率 / 计算结果 / 粗死亡率(1/10万) / 构成比。
       已删除「指标类型」「分子值」两列；「分母值」更名「人口数」并紧跟肿瘤相关例数；
       「计算结果」在肿瘤相关率之后。 */
    var isRegion = true;
    var colCount = 9;

    var body = rep.rows.map(function (r) {
      var cls = 'row-click' + (state.highlight === r.key ? ' row-hl' : '');
      var firstCell = '<td class="code">' + esc(isRegion ? (r.code || '—') : (r.icd || '—')) + '</td>';
      var nameCell = '<td class="txt" title="' + esc(r.key) + '">' + esc(r.key) + '</td>';
      var rateCell = '<td class="num">' +
        (r.rate == null ? '<span class="da-dim">—</span>' : Number(r.rate).toFixed(2)) + '</td>';
      var relCell = '<td class="num">' +
        (r.relatedRate == null ? '<span class="da-dim">—</span>' : r.relatedRate.toFixed(1) + '%') + '</td>';
      /* 计算结果：粗死亡率 2 位小数 + 单位；无分母（区县）时为死亡数 + 例 */
      var calcCell = r.rate != null
        ? '<td class="num"><b>' + Number(r.rate).toFixed(2) + '</b><span class="ds-unit">1/10万</span></td>'
        : '<td class="num"><b>' + dsNum(r.n) + '</b><span class="ds-unit">例</span></td>';
      var popCell = '<td class="num">' + (r.pop == null ? '<span class="da-dim">—</span>' : dsNum(r.pop)) + '</td>';
      return '<tr class="' + cls + '" onclick="deathStatsHighlight(\'' + esc(r.key) + '\')">' + firstCell + nameCell +
        '<td class="num">' + dsNum(r.n) + '</td>' +
        '<td class="num">' + dsNum(r.related) + '</td>' +
        popCell +
        relCell +
        calcCell +
        rateCell +
        '<td class="num">' + r.share.toFixed(1) + '%</td></tr>';
    }).join('') ||
      '<tr><td colspan="' + colCount + '" style="text-align:center;padding:36px;color:#98a3b8">当前条件下没有死亡记录</td></tr>';

    var totalShare = rep.total.n ? '100.0%' : '<span class="da-dim">—</span>';
    var totalRate = rep.total.rate == null ? '<span class="da-dim">—</span>' : Number(rep.total.rate).toFixed(2);
    var totalRel = rep.total.relatedRate == null ? '<span class="da-dim">—</span>' : rep.total.relatedRate.toFixed(1) + '%';
    var totalCalc = rep.total.rate != null
      ? '<td class="num"><b>' + Number(rep.total.rate).toFixed(2) + '</b><span class="ds-unit">1/10万</span></td>'
      : '<td class="num"><b>' + dsNum(rep.total.n) + '</b><span class="ds-unit">例</span></td>';
    var totalPop = '<td class="num">' + (rep.total.pop == null ? '<span class="da-dim">—</span>' : dsNum(rep.total.pop)) + '</td>';
    var totalRow = '<tr class="total">' +
      '<td class="code">' + (isRegion ? '360000' : '—') + '</td>' +
      '<td class="txt">合计</td>' +
      '<td class="num">' + dsNum(rep.total.n) + '</td>' +
      '<td class="num">' + dsNum(rep.total.related) + '</td>' +
      totalPop +
      '<td class="num">' + totalRel + '</td>' +
      totalCalc +
      '<td class="num">' + totalRate + '</td>' +
      '<td class="num">' + totalShare + '</td>' +
      '</tr>';

    var headRow = '<th class="txt" title="' + (isRegion ? 'GB/T 2260 六位行政区划代码' : '死因 ICD-10 三位类目') + '">' +
      (isRegion ? '地区编码' : 'ICD 组') + '</th>' +
      '<th class="txt">' + (isRegion ? '地区' : '癌种') + '</th>' +
      '<th class="num">死亡数</th>' +
      '<th class="num">肿瘤相关例数</th>' +
      '<th class="num" title="该地区常住人口（粗死亡率分母）">人口数</th>' +
      '<th class="num">肿瘤相关率</th>' +
      '<th class="num">计算结果</th>' +
      '<th class="num">粗死亡率(1/10万)</th>' +
      '<th class="num">构成比</th>';

    /* 列宽（百分比）：编码 10 / 地区 13 / 死亡数 8 / 相关例数 10 / 人口数 14 /
       相关率 10 / 计算结果 12 / 粗死亡率 13 / 构成比 10 */
    var colgroup = '<colgroup>' +
      '<col style="width:10%"><col style="width:13%"><col style="width:8%"><col style="width:10%">' +
      '<col style="width:14%"><col style="width:10%"><col style="width:12%">' +
      '<col style="width:13%"><col style="width:10%"></colgroup>';

    return head + warn +
      '<div class="da-table-wrap"><table class="data-table ds-report-table da-burden-table">' + colgroup +
      '<thead><tr>' + headRow + '</tr></thead><tbody>' + body + totalRow + '</tbody></table></div>' +
      /* 2026-11-30：「生成报告」改为直接落报告记录，不再在列表下方就地展开正文；
         「生成趋势图」是独立按钮，趋势面板独立展开，与报告无耦合。 */
      (state.trendOpen ? '<div style="margin-top:16px">' + dsRenderTrendPanel() + '</div>' : '');
  }

  /* 行点击高亮定位（与统计分析结果表一致的交互） */
  window.deathStatsHighlight = function (key) {
    state.highlight = state.highlight === key ? '' : key;
    refresh();
  };

  window.deathStatsExportCsv = function () {
    var rep = buildReport();
    var rows = [['地区', '地区编码', '死亡数', '肿瘤相关例数', '人口数', '肿瘤相关率(%)', '计算结果',
      '粗死亡率(1/10万)', '构成比(%)']];
    rep.rows.forEach(function (r) {
      rows.push([r.key, r.code, r.n, r.related,
        r.pop == null ? '' : r.pop,
        r.relatedRate == null ? '' : r.relatedRate,
        r.rate == null ? r.n + ' 例' : Number(r.rate).toFixed(2) + ' 1/10万',
        r.rate == null ? '' : r.rate, r.share]);
    });
    rows.push(['合计', '360000', rep.total.n, rep.total.related,
      rep.total.pop == null ? '' : rep.total.pop,
      rep.total.relatedRate == null ? '' : rep.total.relatedRate,
      rep.total.rate == null ? rep.total.n + ' 例' : Number(rep.total.rate).toFixed(2) + ' 1/10万',
      rep.total.rate == null ? '' : rep.total.rate, 100]);
    rows.push([]);
    rows.push(['统计口径', filterSnapshotText(), '数据快照', rep.snapshotId, '导出时间', nowStr()]);
    var name = '死亡统计报表_' + (state.period || '全部时间') + '_' + (state.region ? state.region + '区县' : '全省设区市') + '.csv';
    if (download(name, toCsv(rows))) toastMsg('已导出 ' + name);
  };

  /* ==================== Tab2 分析报告（死亡统计指标时间趋势） ====================
     复制自「数据中心 ▸ 统计分析」的生成趋势分析（analysis.js），按钮改名「生成报告」，
     指标与数据源换成死亡统计口径（死亡数 / 粗死亡率 / 肿瘤相关例数 / 肿瘤相关率）。 */
  var DS_TREND_METRICS = [
    { key: 'death', name: '死亡数', unit: '例', kind: 'count', color: '#ef4444' },
    { key: 'deathCrude', name: '粗死亡率', unit: '/10万', kind: 'rate', color: '#dc2626' },
    { key: 'related', name: '肿瘤相关例数', unit: '例', kind: 'count', color: '#8b5cf6' },
    { key: 'relatedRate', name: '肿瘤相关率', unit: '%', kind: 'pct', color: '#10b981' }
  ];

  function dsTrendSpanYears() {
    var n = parseInt(state.trendSpan, 10);
    if (isNaN(n)) n = 5;
    return Math.max(3, Math.min(12, n));
  }
  function dsTrendEndYear() {
    var rows = srcRows(), max = 0;
    rows.forEach(function (r) { var y = parseInt(periodOf(r), 10); if (y > max) max = y; });
    return max || new Date().getFullYear();
  }
  /* 趋势行集：癌种 / 年龄分组 / 性别筛选生效；年度由趋势跨度自行展开，不受「统计时间」筛选限制 */
  function dsTrendRows() {
    return srcRows().filter(function (r) {
      if (state.rootCat && rootCatOfRow(r) !== state.rootCat) return false;
      if (state.cancer && state.rootCat === '肿瘤' && String(r.site || '') !== state.cancer) return false;
      if (state.ageGroup && ageGroupOfRow(r) !== state.ageGroup) return false;
      if (state.sex && String(r.sex || '') !== state.sex) return false;
      return true;
    });
  }
  function dsBuildTrendData() {
    var end = dsTrendEndYear(), span = dsTrendSpanYears();
    var years = [];
    for (var i = span - 1; i >= 0; i--) years.push(end - i);
    var rowsAll = dsTrendRows();
    var pop = provPop();
    var rows = years.map(function (y) {
      var sel = rowsAll.filter(function (r) { return periodOf(r) === String(y); });
      var death = sel.length;
      var related = sel.filter(isRelated).length;
      return {
        year: y,
        death: death,
        /* 与报表口径一致：死亡数为 0 时不显示 0.00/10万（率置空渲染「—」） */
        deathCrude: (pop && death > 0) ? Number((death / pop * 100000).toFixed(2)) : null,
        related: related,
        relatedRate: death ? Number((related / death * 100).toFixed(2)) : null
      };
    });
    return { years: years, rows: rows };
  }
  function dsTrendMeta(key) {
    for (var i = 0; i < DS_TREND_METRICS.length; i++) if (DS_TREND_METRICS[i].key === key) return DS_TREND_METRICS[i];
    return null;
  }
  function dsNum(n) { return Math.round(n).toLocaleString('zh-CN'); }
  function dsTrendValue(key, v) {
    var m = dsTrendMeta(key);
    if (v == null || isNaN(v)) return '—';
    if (m && m.kind === 'count') return dsNum(v);
    if (m && m.kind === 'pct') return Number(v).toFixed(2) + '%';
    return Number(v).toFixed(2);
  }
  function dsTrendAxisFmt(key, v, dec) {
    var m = dsTrendMeta(key);
    if (m && m.kind === 'count') return Math.abs(v) >= 10000 ? (v / 10000).toFixed(1) + '万' : String(Math.round(v));
    /* 刻度精度随步长走：小量级指标（如粗死亡率 0.11/10万）否则会出现 0.1/0.1 重复刻度 */
    if (dec != null && isFinite(dec)) return Number(v).toFixed(dec);
    return Math.abs(v) >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString();
  }
  function dsTrendNice(v) {
    if (!(v > 0)) return 1;
    var ex = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    var m = v / ex;
    var s = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    return s * ex;
  }
  /* 折线图：单指标卡片与多指标对比共用（viewBox 自适应宽度） */
  function dsTrendSvg(o) {
    var labels = o.labels || [];
    var series = (o.series || []).filter(function (s) { return s.values && s.values.length; });
    if (!labels.length || !series.length) return '<div class="ds-trend-empty">暂无可用于趋势分析的年度数据</div>';
    var W = o.w || 460, H = o.h || 132;
    var pl = 46, pr = 14, pt = 12, pb = 22;
    var iw = W - pl - pr, ih = H - pt - pb;
    var all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (v != null && !isNaN(v)) all.push(v); }); });
    if (!all.length) return '<div class="ds-trend-empty">暂无可用于趋势分析的年度数据</div>';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var yMin, yMax;
    if (o.symmetric) {
      var mag = dsTrendNice(Math.max(Math.abs(lo), Math.abs(hi)) * 1.08);
      yMin = -mag; yMax = mag;
    } else {
      yMin = o.zeroBase === false ? lo - (hi - lo) * 0.12 : 0;
      yMax = dsTrendNice(hi * 1.06 || 1);
      if (yMax <= yMin) yMax = yMin + 1;
    }
    var X = function (i) { return labels.length === 1 ? pl + iw / 2 : pl + i * iw / (labels.length - 1); };
    var Y = function (v) { return pt + ih - (v - yMin) / (yMax - yMin) * ih; };
    var g = [];
    var tickStep = (yMax - yMin) / 4;
    /* 刻度精度随步长走：步长非整数时保留 1 位小数，否则小量级指标会出现重复/取整错位刻度
       （如 12.5 被取整成 13，或 0.05 的步长全显示 0.1） */
    var tickDec = tickStep >= 1
      ? (Math.abs(tickStep - Math.round(tickStep)) < 1e-9 ? 0 : 1)
      : tickStep >= 0.1 ? 1 : 2;
    for (var t = 0; t <= 4; t++) {
      var vy = yMin + (yMax - yMin) * t / 4, yy = Y(vy);
      g.push('<line x1="' + pl + '" y1="' + yy + '" x2="' + (W - pr) + '" y2="' + yy + '" stroke="' + (t ? '#f1f5f9' : '#cbd5e1') + '"/>');
      g.push('<text x="' + (pl - 6) + '" y="' + (yy + 3.5) + '" text-anchor="end" font-size="10" fill="#94a3b8">' +
        esc(o.yfmt ? o.yfmt(vy, tickDec) : String(Math.round(vy))) + '</text>');
    }
    if (o.symmetric) {
      g.push('<line x1="' + pl + '" y1="' + Y(0) + '" x2="' + (W - pr) + '" y2="' + Y(0) + '" stroke="#94a3b8" stroke-dasharray="3 3"/>');
    }
    var step = labels.length > 8 ? 2 : 1;
    labels.forEach(function (lab, i) {
      if (i % step) return;
      g.push('<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" fill="#64748b">' + esc(lab) + '</text>');
    });
    series.forEach(function (s) {
      var pts = [], d = '';
      s.values.forEach(function (v, i) {
        if (v == null || isNaN(v)) return;
        pts.push([X(i), Y(v), v, i]);
      });
      if (!pts.length) return;
      pts.forEach(function (p, k) { d += (k ? ' L' : 'M') + p[0] + ' ' + p[1]; });
      if (o.area && pts.length > 1) {
        g.push('<path d="' + d + ' L' + pts[pts.length - 1][0] + ' ' + Y(yMin) + ' L' + pts[0][0] + ' ' + Y(yMin) + ' Z" fill="' +
          s.color + '" fill-opacity=".08"/>');
      }
      g.push('<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + (o.strokeWidth || 2) +
        '" stroke-linejoin="round" stroke-linecap="round"/>');
      pts.forEach(function (p) {
        g.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (o.r || 2.8) + '" fill="#fff" stroke="' + s.color +
          '" stroke-width="' + (o.series.length > 1 ? 1.6 : 2) + '"><title>' +
          esc(labels[p[3]]) + ' · ' + esc(s.name) + '：' +
          esc(o.vfmt ? o.vfmt(p[2]) : String(p[2])) + '</title></circle>');
      });
    });
    return '<svg class="ds-trend-svg" id="' + (o.id || '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(o.title || '统计指标趋势') + '">' + g.join('') + '</svg>';
  }
  function dsTrendDeltaHtml(key, vals) {
    var seq = vals.filter(function (v) { return v != null && !isNaN(v); });
    if (seq.length < 2) return '<span class="ds-trend-unit">—</span>';
    var a = seq[seq.length - 2], b = seq[seq.length - 1];
    if (!a) return '<span class="ds-trend-unit">—</span>';
    var pct = (b - a) / Math.abs(a) * 100;
    var up = pct > 0.005, down = pct < -0.005;
    var color = up ? '#dc2626' : down ? '#16a34a' : '#64748b';
    var arrow = up ? '▲' : down ? '▼' : '—';
    return '<span style="color:' + color + ';font-weight:600">' + arrow + ' ' + (up || down ? Math.abs(pct).toFixed(1) + '%' : '持平') +
      '</span><span class="ds-trend-unit">同比</span>';
  }

  function dsTrendCards(data) {
    var labels = data.rows.map(function (r) { return r.year + '年'; });
    return '<div class="ds-trend-grid">' + DS_TREND_METRICS.map(function (m) {
      var vals = data.rows.map(function (r) { return r[m.key]; });
      var last = vals[vals.length - 1];
      return '<div class="ds-trend-card">' +
        '<h4>' + esc(m.name) + '<span class="ds-trend-unit">' + esc(m.unit) + '</span>' +
        '<span class="ds-trend-hint">' + dsTrendDeltaHtml(m.key, vals) + '</span></h4>' +
        '<div style="font-size:17px;font-weight:700;color:' + m.color + ';font-variant-numeric:tabular-nums;margin:-2px 0 4px">' +
        dsTrendValue(m.key, last) + '</div>' +
        dsTrendSvg({
          labels: labels, title: m.name + '趋势', w: 460, h: 126, area: true,
          series: [{ name: m.name, color: m.color, values: vals }],
          yfmt: function (v, dec) { return dsTrendAxisFmt(m.key, v, dec); },
          vfmt: function (v) { return dsTrendValue(m.key, v); }
        }) +
        '</div>';
    }).join('') + '</div>';
  }
  function dsZscoreSeries(vals) {
    if (!vals || !vals.length) return [];
    var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    var variance = vals.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / vals.length;
    var sd = Math.sqrt(variance) || 1;
    return vals.map(function (v) { return +((v - mean) / sd).toFixed(3); });
  }
  function dsTrendHiddenSet() {
    return Array.isArray(state.trendHidden) ? state.trendHidden : [];
  }
  function dsTrendCompare(data) {
    var labels = data.rows.map(function (r) { return r.year + '年'; });
    var hidden = dsTrendHiddenSet();
    var shown = DS_TREND_METRICS.filter(function (m) { return hidden.indexOf(m.key) < 0; });
    var series = shown.map(function (m) {
      var raw = data.rows.map(function (r) { return r[m.key]; });
      return { name: m.name, color: m.color, values: dsZscoreSeries(raw) };
    });
    var legend = DS_TREND_METRICS.map(function (m) {
      var on = hidden.indexOf(m.key) < 0;
      return '<label><input type="checkbox"' + (on ? ' checked' : '') +
        ' onchange="deathStatsToggleTrendSeries(\'' + m.key + '\')"><i style="background:' + m.color + '"></i>' +
        esc(m.name) + '</label>';
    }).join('');
    return '<div class="ds-trend-legend">' + legend + '</div>' +
      (series.length ? dsTrendSvg({
        labels: labels, title: '多指标标准化对比（Z-score）', w: 1000, h: 320, symmetric: true, id: 'dsTrendMainSvg',
        series: series, strokeWidth: 2,
        yfmt: function (v) { return v.toFixed(1); },
        vfmt: function (v) { return v.toFixed(2); }
      }) : '<div class="ds-trend-empty">请至少勾选一个指标</div>') +
      '<div class="ds-trend-note">各指标量纲不同（例 / 每10万 / %），纵轴为按该指标自身均值与标准差标准化后的 Z-score；' +
      '曲线走势可直接比较相对变化幅度与拐点，Z=0 为该指标本区间的平均水平。</div>';
  }
  function dsTrendTable(data) {
    var head = '<tr><th class="txt">统计指标</th>' + data.rows.map(function (r) {
      return '<th class="num">' + r.year + ' 年</th>';
    }).join('') + '<th class="num">区间变化</th></tr>';
    var body = DS_TREND_METRICS.map(function (m) {
      var vals = data.rows.map(function (r) { return r[m.key]; });
      var valid = vals.filter(function (v) { return v != null && !isNaN(v); });
      var first = valid[0], last = valid[valid.length - 1];
      var chg = (first && last != null) ? (last - first) / Math.abs(first) * 100 : null;
      return '<tr><td class="txt"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' +
        m.color + ';margin-right:6px"></i>' + esc(m.name) + '<span class="ds-trend-unit">' + esc(m.unit) + '</span></td>' +
        vals.map(function (v) { return '<td class="num">' + dsTrendValue(m.key, v) + '</td>'; }).join('') +
        '<td class="num" style="color:' + (chg == null ? '#64748b' : chg > 0 ? '#dc2626' : chg < 0 ? '#16a34a' : '#64748b') + ';font-weight:600">' +
        (chg == null ? '—' : (chg > 0 ? '+' : '') + chg.toFixed(1) + '%') + '</td></tr>';
    }).join('');
    return '<div class="ds-trend-table table-wrap"><table class="data-table"><thead>' + head +
      '</thead><tbody>' + body + '</tbody></table></div>';
  }
  function dsTrendCsvRows(data) {
    var rows = [['统计年度'].concat(DS_TREND_METRICS.map(function (m) {
      return m.name + (m.unit ? '(' + m.unit + ')' : '');
    }))];
    data.rows.forEach(function (r) {
      rows.push([r.year].concat(DS_TREND_METRICS.map(function (m) {
        var v = r[m.key];
        return v == null || isNaN(v) ? '' : (m.kind === 'count' ? Math.round(v) : Number(v).toFixed(4));
      })));
    });
    return rows;
  }

  /* 趋势面板：复制自 analysis.js renderTrendPanel（数据中心 ▸ 统计分析），口径换死亡统计 */
  function dsRenderTrendPanel() {
    var data = dsBuildTrendData();
    var view = state.trendView || 'cards';
    var seg = '<div class="ds-seg">' + [
      { v: 'cards', l: '分指标趋势' }, { v: 'compare', l: '标准化对比' }, { v: 'table', l: '数据表' }
    ].map(function (o) {
      return '<button type="button" class="' + (view === o.v ? 'active' : '') +
        '" onclick="deathStatsSet(\'trendView\',\'' + o.v + '\')">' + o.l + '</button>';
    }).join('') + '</div>';
    var spanSel = '<select onchange="deathStatsSet(\'trendSpan\',this.value)" title="趋势时间跨度">' +
      [3, 5, 8, 10, 12].map(function (n) {
        return '<option value="' + n + '"' + (String(dsTrendSpanYears()) === String(n) ? ' selected' : '') + '>近 ' + n + ' 年</option>';
      }).join('') + '</select>';
    var note = '口径：' + esc(filterSnapshotText()) +
      '；按死亡日期年度逐年统计（趋势跨度独立于「统计时间」筛选），年度分母统一取全省常住人口台账（数据年度 2026），肿瘤相关率为构成比口径。';
    var body = view === 'compare' ? dsTrendCompare(data) : view === 'table' ? dsTrendTable(data) : dsTrendCards(data);
    var tools = spanSel + seg +
      '<button class="btn btn-outline btn-sm" onclick="deathStatsExportTrendCsv()">导出CSV</button>' +
      (view === 'compare' ? '<button class="btn btn-outline btn-sm" onclick="deathStatsExportTrendPng()">导出PNG</button>' : '') +
      '';
    return '<div class="ds-trend" id="dsTrendPanel">' +
      '<div class="ds-trend-head"><div>' +
      '<div class="ds-trend-title">死亡统计指标时间趋势</div>' +
      '<div class="ds-trend-sub">' + note + '</div></div>' +
      '<div class="ds-trend-tools">' + tools + '</div></div>' +
      body + '</div>';
  }

  window.deathStatsToggleTrendSeries = function (key) {
    var list = dsTrendHiddenSet().slice();
    var i = list.indexOf(key);
    if (i >= 0) list.splice(i, 1); else list.push(key);
    state.trendHidden = list;
    refresh();
  };
  window.deathStatsExportTrendCsv = function () {
    var data = dsBuildTrendData();
    var name = '死亡统计指标时间趋势_' + data.years[0] + '-' + data.years[data.years.length - 1] + '.csv';
    if (download(name, toCsv(dsTrendCsvRows(data)))) toastMsg('已导出趋势数据 CSV');
  };
  window.deathStatsExportTrendPng = function () {
    var svg = document.getElementById('dsTrendMainSvg');
    if (!svg) { toastMsg('请先切换到「标准化对比」视图', 'error'); return; }
    try {
      var xml = new XMLSerializer().serializeToString(svg);
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = 2000; canvas.height = 640;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          if (!blob) { toastMsg('PNG 导出失败', 'error'); return; }
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = '死亡统计指标标准化趋势.png';
          document.body.appendChild(a); a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); if (a.remove) a.remove(); }, 300);
          toastMsg('已下载趋势图 PNG');
        }, 'image/png');
      };
      img.onerror = function () { toastMsg('图表导出失败', 'error'); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    } catch (e) { toastMsg('图表导出失败：' + e.message, 'error'); }
  };

  /* ==================== 文字分析报告（模板 + 数据填充） ====================
     需求：「生成报告」产出的是文字版分析报告，不是图表堆叠。
     报告结构与数值全部来自 buildReport() / dsBuildTrendData()，与统计报表页同源；
     模板固定为「标题 → 抬头 → 一、总体情况 → 二、分地区明细 → 三、年度趋势 → 四、结论与建议 → 页脚」，
     每段只做数据填充，结论按数据条件逐条生成，不写死。 */
  function docPeriodLabel() { return state.period ? state.period : '全部时间'; }
  function docScopeLabel() {
    return state.region ? ('按地区 · ' + state.region + '（区县）') : '按地区 · 全省（设区市）';
  }
  function docDetailTitle() { return state.region ? '二、分区县明细' : '二、分设区市明细'; }
  function docFmtRate(v) { return v == null ? '—' : Number(v).toFixed(2); }
  function docFmtPct(v) { return v == null ? '—' : Number(v).toFixed(1) + '%'; }

  function buildDocReport() {
    var rep = buildReport();
    var trend = dsBuildTrendData();
    var pop = provPop();
    var popWan = pop ? Number((pop / 10000).toFixed(1)) : null;

    /* —— 一、总体情况 —— */
    var overview = [
      {
        k: '肿瘤死亡记录数', v: dsNum(rep.total.n) + ' 例',
        note: '随访结局=死亡的记录（不含作废），与死亡信息列表当前筛选一致'
      },
      {
        k: '肿瘤相关死亡例数', v: dsNum(rep.total.related) + ' 例',
        note: '判定结果=是；「否」「待定」不计入'
      },
      {
        k: '肿瘤相关率', v: docFmtPct(rep.total.relatedRate),
        note: '肿瘤相关例数 ÷ 全部死亡例数（构成比，非人口标化率）'
      },
      {
        k: '粗死亡率',
        v: rep.total.rate == null ? '—' : Number(rep.total.rate).toFixed(2) + ' /10万',
        note: popWan ? ('死亡数 ÷ 全省常住人口 ' + popWan + ' 万 × 10 万（人口台账数据年度 2026）')
          : '人口台账缺失，未计算粗死亡率'
      }
    ];

    /* —— 二、明细（按地区：设区市 / 区县） —— */
    var detailRows = rep.rows.map(function (r) {
      return [r.key, r.code || '—', dsNum(r.n), dsNum(r.related),
        docFmtRate(r.rate), docFmtPct(r.share), docFmtPct(r.relatedRate)];
    });
    var detail = {
      title: docDetailTitle(),
      head: ['地区', '地区编码', '死亡数', '肿瘤相关例数', '粗死亡率(1/10万)', '构成比', '肿瘤相关率'],
      rows: detailRows,
      total: ['合计', state.region ? '—' : '360000', dsNum(rep.total.n), dsNum(rep.total.related),
        docFmtRate(rep.total.rate), rep.total.n ? '100.0%' : '—', docFmtPct(rep.total.relatedRate)],
      note: state.region
        ? '说明：区县人口未纳入人口台账，本表只提供例数与构成比，粗死亡率一列显示「—」，不借用所属设区市人口出率。'
        : '说明：粗死亡率分母取该设区市常住人口；合计行分母取全省常住人口，按合计死亡数重算，不取各行均值。'
    };

    /* —— 三、年度趋势（按死亡日期年度逐年统计，独立于「统计时间」筛选） —— */
    var trendRows = trend.rows.map(function (r) {
      return [r.year + ' 年', dsNum(r.death), docFmtRate(r.deathCrude),
        dsNum(r.related), docFmtPct(r.relatedRate)];
    });
    var section = {
      title: '三、年度趋势',
      head: ['统计年度', '死亡数', '粗死亡率(1/10万)', '肿瘤相关例数', '肿瘤相关率'],
      rows: trendRows,
      note: '说明：按死亡日期所属年度逐年统计，时间跨度近 ' + trend.rows.length +
        ' 年（独立于报表页「统计时间」筛选）；年度分母统一取全省常住人口，死亡数为 0 的年份粗死亡率显示「—」。'
    };

    /* —— 四、结论与建议（按条件逐条生成） —— */
    var cl = [];
    if (!rep.total.n) {
      cl.push('当前筛选条件下没有可纳入的死亡记录，无法生成分析结论。');
    } else {
      cl.push('本次统计共纳入肿瘤死亡记录 ' + rep.total.n + ' 例，其中经判定为肿瘤相关死亡 ' +
        rep.total.related + ' 例，肿瘤相关率 ' + rep.total.relatedRate.toFixed(1) + '%。');
      if (rep.total.rate != null) {
        cl.push('按全省常住人口 ' + popWan + ' 万计算，粗死亡率为 ' +
          Number(rep.total.rate).toFixed(2) + '/10 万。');
      }
      var rated = rep.rows.filter(function (r) { return r.rate != null; });
      if (rated.length >= 2) {
        var sorted = rated.slice().sort(function (a, b) { return b.rate - a.rate; });
        var hi = sorted[0], lo = sorted[sorted.length - 1];
        var avg = rated.reduce(function (a, b) { return a + b.rate; }, 0) / rated.length;
        cl.push('地区差异：' + hi.key + ' 粗死亡率最高（' + Number(hi.rate).toFixed(2) + '/10 万），' +
          lo.key + ' 最低（' + Number(lo.rate).toFixed(2) + '/10 万），' +
          (hi.rate > avg * 1.2
            ? '最高值高出地区均值 20% 以上，建议核查该地区死亡报告完整性或人口基数口径。'
            : '各地率值分布较为均衡，未出现极端离群。'));
      } else if (state.region) {
        cl.push('地区差异：本视图为「' + state.region + '」按区县汇总，区县人口未纳入人口台账，' +
          '只提供例数与构成比，不做区县间死亡率比较。');
      }
      var byN = rep.rows.slice().sort(function (a, b) { return b.n - a.n || (a.key < b.key ? -1 : 1); });
      var top3 = byN.slice(0, Math.min(3, byN.length));
      var top3n = top3.reduce(function (a, b) { return a + b.n; }, 0);
      cl.push((state.region ? '区县' : '设区市') + '顺位：死亡数最多的是「' + byN[0].key + '」' + byN[0].n +
        ' 例，占全部死亡的 ' + byN[0].share.toFixed(1) + '%；前三位合计 ' + top3n + ' 例，占 ' +
        (top3n / rep.total.n * 100).toFixed(1) + '%。');
      var weak = rep.rows.filter(function (r) { return r.n >= 5 && r.relatedRate < 60; }).slice(0, 3);
      if (weak.length) {
        cl.push('判定质量提示：' + weak.map(function (r) {
          return r.key + '（' + r.relatedRate.toFixed(1) + '%）';
        }).join('、') + ' 的肿瘤相关率低于 60%，建议复核根本死因编码与判定依据。');
      }
      var tv = trend.rows.filter(function (r) { return r.death > 0; });
      if (tv.length >= 2) {
        var first = tv[0], last = tv[tv.length - 1];
        var dir = last.death > first.death ? '上升' : (last.death < first.death ? '下降' : '持平');
        var peak = trend.rows.slice().sort(function (a, b) { return b.death - a.death; })[0];
        cl.push('年度趋势：有死亡记录的年度为 ' + first.year + '—' + last.year + ' 年，死亡数由 ' + first.death +
          ' 例变为 ' + last.death + ' 例，整体呈「' + dir + '」态势；峰值出现在 ' + peak.year +
          ' 年（' + peak.death + ' 例）。');
      } else if (tv.length === 1) {
        cl.push('年度趋势：近 ' + trend.rows.length + ' 个年度中仅 ' + tv[0].year + ' 年有死亡记录（' +
          tv[0].death + ' 例），其余年度为 0 例，数据跨度不足以刻画趋势，建议按年度补齐既往死亡登记后重新生成。');
      }
      var undecided = rep.total.n - rep.total.related;
      if (undecided > 0) {
        cl.push('待完善提示：' + undecided + ' 例（占 ' + (undecided / rep.total.n * 100).toFixed(1) +
          '%）未判定为肿瘤相关死亡，如其中含「待定」记录，建议完成人工复核后重新生成本报告。');
      }
    }

    var builtAt = nowStr();
    return {
      title: '江西省肿瘤死亡统计与死亡率分析报告',
      header: [
        '统计周期：' + docPeriodLabel() + '　｜　统计范围：' + docScopeLabel(),
        '年龄分组：' + (state.ageGroup || '全部年龄组') + '　｜　性别：' + (state.sex || '合计'),
        '数据快照：' + rep.snapshotId + '　｜　生成时间：' + builtAt,
        '筛选口径：' + filterSnapshotText()
      ],
      overview: overview,
      detail: detail,
      trendSection: section,
      conclusions: cl,
      footer: '本报告由「死亡信息管理 ▸ 死亡信息列表 ▸ 统计报表 ▸ 生成报告」基于死亡记录与肿瘤相关死亡判定结果自动生成。' +
        '数据快照 ' + rep.snapshotId + '，口径与当期统计报表一致。',
      snapshotId: rep.snapshotId,
      builtAt: builtAt,
      filterSnapshot: filterSnapshotText(),
      period: state.period || '',
      region: state.region || '',
      rootCat: state.rootCat || '',
      cancer: (state.rootCat === '肿瘤' ? state.cancer : '') || '',
      ageGroup: state.ageGroup || '',
      sex: state.sex || '',
      startYear: trend.rows.length ? trend.rows[0].year : '',
      endYear: trend.rows.length ? trend.rows[trend.rows.length - 1].year : '',
      totals: { n: rep.total.n, related: rep.total.related, rate: rep.total.rate, relatedRate: rep.total.relatedRate }
    };
  }

  /* 报告正文 HTML：页面内嵌、详情弹窗、Word 导出、打印共用同一份模板 */
  function docReportHtml(m) {
    if (!m) return '';
    var c = 'style="border:1px solid #e5e7eb;padding:6px 8px;font-size:12.5px"';
    var cNum = 'style="border:1px solid #e5e7eb;padding:6px 8px;font-size:12.5px;text-align:right"';
    var th = 'style="border:1px solid #e5e7eb;padding:6px 8px;background:#f2f4f7;font-size:12.5px;text-align:left;font-weight:600"';
    var thNum = 'style="border:1px solid #e5e7eb;padding:6px 8px;background:#f2f4f7;font-size:12.5px;text-align:right;font-weight:600"';
    var h2 = 'style="font-size:15px;margin:18px 0 8px;border-left:3px solid #165dff;padding-left:8px;color:#1f2937"';

    function table(head, rows, total, emptyText) {
      var hr = '<tr>' + head.map(function (h, i) {
        return '<th ' + (i >= 2 ? thNum : th) + '>' + esc(h) + '</th>';
      }).join('') + '</tr>';
      var body = rows.map(function (r) {
        return '<tr>' + r.map(function (v, i) {
          return '<td ' + (i >= 2 ? cNum : c) + '>' + esc(v) + '</td>';
        }).join('') + '</tr>';
      }).join('');
      if (!rows.length && emptyText) {
        body = '<tr><td colspan="' + head.length + '" ' + c + ' style="text-align:center;color:#98a3b8">' +
          esc(emptyText) + '</td></tr>';
      }
      var tr = total ? '<tr style="font-weight:700;background:#f8fafc">' + total.map(function (v, i) {
        return '<td ' + (i >= 2 ? cNum : c) + '>' + esc(v) + '</td>';
      }).join('') + '</tr>' : '';
      return '<table style="width:100%;border-collapse:collapse;font-size:12.5px">' +
        '<thead>' + hr + '</thead><tbody>' + body + tr + '</tbody></table>';
    }

    var ov = '<table style="width:100%;border-collapse:collapse;font-size:12.5px">' +
      '<thead><tr><th ' + th + '>指标</th><th ' + th + '>数值</th><th ' + th + '>口径说明</th></tr></thead><tbody>' +
      (m.overview || []).map(function (o) {
        return '<tr><td ' + c + '>' + esc(o.k) + '</td><td ' + c + '><b>' + esc(o.v) + '</b></td><td ' + c + '>' +
          esc(o.note) + '</td></tr>';
      }).join('') + '</tbody></table>';

    return '<div class="ds-doc-body">' +
      '<h1 style="text-align:center;font-size:20px;margin:0 0 10px;color:#111827">' + esc(m.title) + '</h1>' +
      '<div style="text-align:center;font-size:12px;color:#667085;line-height:1.9;margin-bottom:16px">' +
      (m.header || []).map(function (l) { return esc(l); }).join('<br>') + '</div>' +
      '<h2 ' + h2 + '>一、总体情况</h2>' + ov +
      '<div style="font-size:11.5px;color:#94a3b8;margin-top:6px;line-height:1.6">' +
      '注：人口来源常住人口台账（数据年度 2026）；因未纳入年龄别人口，本报告只出粗率，未计算中标率 / 世标率。</div>' +
      '<h2 ' + h2 + '>' + esc(m.detail.title) + '</h2>' +
      table(m.detail.head, m.detail.rows, m.detail.total, '当前条件下没有死亡记录') +
      '<div style="font-size:11.5px;color:#94a3b8;margin-top:6px;line-height:1.6">' + esc(m.detail.note) + '</div>' +
      '<h2 ' + h2 + '>' + esc(m.trendSection.title) + '</h2>' +
      table(m.trendSection.head, m.trendSection.rows, null, '该跨度内没有可统计的年度数据') +
      '<div style="font-size:11.5px;color:#94a3b8;margin-top:6px;line-height:1.6">' + esc(m.trendSection.note) + '</div>' +
      '<h2 ' + h2 + '>四、结论与建议</h2>' +
      '<ol style="font-size:13px;line-height:1.9;padding-left:22px;margin:0">' +
      (m.conclusions || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>' +
      '<div style="margin-top:22px;padding-top:10px;border-top:1px dashed #e5e7eb;font-size:11.5px;color:#94a3b8;line-height:1.7">' +
      esc(m.footer || '') + '</div></div>';
  }

  /* 2026-11-30：报告面板（dsRenderDocPanel / #dsDocPanel）已整体移除。
     「生成报告」直接落「报告记录」，正文只在报告详情弹窗里看；
     「生成趋势图」是工具栏上的独立按钮，与报告无耦合。 */
  window.deathStatsOpenReport = function () {
    /* 兼容旧调用：不再展开面板，改为直接生成报告记录 */
    return window.deathStatsGenerateReport();
  };
  window.deathStatsOpenTrend = function () {
    state.trendOpen = !state.trendOpen;
    refresh();
  };
  /* 兼容旧调用名（旧测试脚本里的 deathStatsToggleTrend 指向趋势面板） */
  window.deathStatsToggleTrend = window.deathStatsOpenTrend;

  /** 导出当前报告 / 指定报告记录：fmt = 'word' | 'print' */
  window.deathStatsExportDoc = function (fmt, id) {
    var m, base;
    if (id) {
      var rec = loadReports().filter(function (r) { return r.reportId === id; })[0];
      if (!rec) { toastMsg('报告记录不存在，可能已被删除', 'error'); return; }
      m = rec.doc || null;
      if (!m) { toastMsg('该记录为旧版趋势快照，暂不支持正文导出', 'error'); return; }
      base = '死亡率分析报告_' + (rec.period || '全部年度') + '_' + dateStamp();
    } else {
      /* 优先用刚在弹窗里预览的那份，保证导出内容 = 看到的内容 */
      m = window.__dsLastDoc || buildDocReport();
      base = '死亡率分析报告_' + (state.period || '全部年度') + '_' + dateStamp();
    }
    var css = 'body{font-family:"Microsoft YaHei",sans-serif;margin:24px;color:#1f2937}' +
      'h1{font-size:20px}h2{font-size:15px}' +
      'table{width:100%;border-collapse:collapse;font-size:12.5px}' +
      'td,th{border:1px solid #e5e7eb;padding:6px 8px}th{background:#f2f4f7}';
    if (fmt === 'word') {
      var doc = '<html><head><meta charset="utf-8"><title>' + esc(base) + '</title>' +
        '<style>' + css + 'td,th{border:1px solid #ccc}</style></head><body>' +
        docReportHtml(m) + '</body></html>';
      if (download(base + '.doc', doc, 'application/msword')) toastMsg('已导出 Word：' + base + '.doc');
      return;
    }
    var w = window.open('', '_blank');
    if (!w) { toastMsg('浏览器拦截了弹窗，请允许后重试', 'error'); return; }
    w.document.write('<html><head><meta charset="utf-8"><title>' + esc(base) + '</title><style>' + css +
      '@media print{@page{size:A4;margin:14mm}}' +
      '.print-tip{font-size:12px;color:#b45309;margin-top:14px}' +
      '@media print{.print-tip{display:none}}' +
      '</style></head><body>' + docReportHtml(m) +
      '<div class="print-tip">打印提示：按 Ctrl+P → 目标选择「另存为 PDF」即可保存（本提示不会打印）</div>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
  };

  /* ==================== Tab2 报告记录 ====================
     2026-11-30：原「统计记录（逐行元数据留痕）」整栏取消（统计只反映当前筛选范围，不落库）；
     这里只剩「报告记录」——由「生成报告」直接生成的文字报告留痕。 */
  function renderRecordsTab() {
    var reports = loadReports();
    var out = '';

    out += '<div class="ds-recbar">' +
      '<div class="ds-recbar-title">报告记录 <b>（' + reports.length + '）</b></div>' +
      '<span style="flex:1"></span>' +
      (reports.length
        ? '<button class="btn btn-outline btn-sm" onclick="deathStatsExportReports()">导出 CSV</button>' +
          '<button class="btn btn-ghost btn-sm" onclick="deathStatsClearReports()">清空</button>'
        : '') +
      '</div>';

    out += '<div class="ds-modal-sec" style="margin-top:12px">';
    if (!reports.length) {
      out += '<div style="padding:26px 16px;text-align:center;color:#98a3b8;font-size:13px;border:1px dashed #e2e8f0;border-radius:6px">' +
        '暂无报告记录。在「统计报表」页按当前筛选范围点「生成报告」，会把这份文字报告整份留痕' +
        '（含报告ID、抬头与筛选口径、总体情况、明细表、年度趋势、结论与建议、数据快照版本ID），' +
        '之后可随时回看详情或导出 Word。</div>';
    } else {
      var rrows = reports.map(function (r) {
        var isDoc = !!r.doc;
        return '<tr>' +
          '<td class="code">' + esc(r.reportId) + '</td>' +
          '<td class="txt" title="' + esc(r.title) + '">' + esc(r.title || '死亡率分析报告') +
          (isDoc ? '' : ' <span class="ds-tag" style="color:#b45309;background:#fffbeb;border-color:#fde68a">旧版</span>') + '</td>' +
          '<td class="code">' + esc(r.period || '全部时间') + '</td>' +
          '<td class="code">' + esc(r.createdAt) + '</td>' +
          '<td class="code">' + esc(r.createdBy || '—') + '</td>' +
          '<td class="sticky-col" style="white-space:nowrap">' +
          '<button class="btn btn-ghost btn-xs" onclick="deathStatsReportDetail(\'' + esc(r.reportId) + '\')">详情</button>' +
          (isDoc ? '<button class="btn btn-outline btn-xs" style="margin-left:6px" onclick="deathStatsExportDoc(\'word\',\'' +
            esc(r.reportId) + '\')">导出 Word</button>' : '') +
          '<button class="btn btn-danger btn-xs" style="margin-left:6px" onclick="deathStatsDelReport(\'' + esc(r.reportId) + '\')">删除</button>' +
          '</td></tr>';
      }).join('');
      out += '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1000px"><thead><tr>' +
        '<th class="code">报告ID</th><th class="txt">报告名称</th><th class="code">统计周期</th>' +
        '<th class="code">生成时间</th><th class="code">生成人</th><th class="sticky-col">操作</th>' +
        '</tr></thead><tbody>' + rrows + '</tbody></table></div>';
    }
    out += '</div>';

    return out;
  }

  /* ==================== 详情弹窗（统计记录 / 分析报告） ==================== */
  function closeDsModals() {
    document.querySelectorAll('.ds-modal-mask').forEach(function (el) { el.remove(); });
  }
  window.deathStatsCloseDetail = closeDsModals;

  function dsModal(title, bodyHtml, footerHtml) {
    closeDsModals();
    var wrap = document.createElement('div');
    wrap.className = 'ds-modal-mask';
    wrap.setAttribute('data-ds', 'detail');
    wrap.onclick = function (e) { if (e.target === wrap) closeDsModals(); };
    wrap.innerHTML = '<div class="ds-modal" role="dialog" aria-modal="true">' +
      '<div class="ds-modal-h"><span>' + esc(title) + '</span>' +
      '<button type="button" class="ds-modal-close" title="关闭" onclick="deathStatsCloseDetail()">×</button></div>' +
      '<div class="ds-modal-b">' + bodyHtml + '</div>' +
      '<div class="ds-modal-f">' + (footerHtml || '') +
      '<button class="btn btn-ghost btn-sm" onclick="deathStatsCloseDetail()">关闭</button></div>' +
      '</div>';
    document.body.appendChild(wrap);
    return wrap;
  }

  function kvRow(k, v) {
    return '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>';
  }

  window.deathStatsReportDetail = function (id) {
    var rep = loadReports().filter(function (r) { return r.reportId === id; })[0];
    if (!rep) { toastMsg('报告记录不存在，可能已被删除', 'error'); return; }
    /* 新版报告记录：存的是模板填充后的整份正文，直接呈现文字报告 */
    if (rep.doc) {
      var docBody =
        '<dl class="ds-kv">' +
        kvRow('报告ID', '<span class="code">' + esc(rep.reportId) + '</span>') +
        kvRow('报告名称', esc(rep.title || '死亡率分析报告')) +
        kvRow('统计周期 / 范围', esc(rep.period || '全部时间') + '　/　' +
          (rep.region ? ('按地区 · ' + esc(rep.region) + '（区县）') : '按地区 · 全省（设区市）')) +
        kvRow('癌种 / 年龄组 / 性别', esc(rep.cancer || '全部癌种') + '　/　' + esc(rep.ageGroup || '全部年龄组') +
          '　/　' + esc(rep.sex || '合计')) +
        kvRow('数据快照版本ID', '<span class="code">' + esc(rep.snapshotId) + '</span>') +
        kvRow('统计口径', esc(rep.filterSnapshot || '—')) +
        kvRow('生成时间 / 生成人', esc(rep.createdAt) + '　/　' + esc(rep.createdBy || '—')) +
        '</dl>' +
        '<div class="ds-modal-sec"><h4>报告正文</h4>' +
        '<div class="ds-doc-paper ds-doc-paper--modal">' + docReportHtml(rep.doc) + '</div></div>' +
        '<div class="ds-trend-note" style="margin-top:10px">本报告为保存当时的快照留痕，正文与数值均按当时数据填充，' +
        '不随源数据变化而改变；如需最新口径，请回「统计报表」页重新点「生成报告」并保存。</div>';
      dsModal('报告记录详情 · ' + rep.reportId, docBody,
        '<button class="btn btn-outline btn-sm" onclick="deathStatsExportDoc(\'print\',\'' + esc(rep.reportId) + '\')">打印 / 存为 PDF</button>' +
        '<button class="btn btn-primary btn-sm" onclick="deathStatsExportDoc(\'word\',\'' + esc(rep.reportId) + '\')">导出 Word</button>');
      return;
    }
    /* 兼容旧版趋势快照（无 doc 字段） */
    var metrics = Array.isArray(rep.metrics) && rep.metrics.length ? rep.metrics : DS_TREND_METRICS;
    function fmt(kind, v) {
      if (v == null || isNaN(v)) return '—';
      if (kind === 'count') return dsNum(v);
      if (kind === 'pct') return Number(v).toFixed(2) + '%';
      return Number(v).toFixed(2);
    }
    var head = '<tr><th class="code">年度</th>' + metrics.map(function (m) {
      return '<th class="num">' + esc(m.name) + (m.unit ? '<span class="ds-trend-unit">' + esc(m.unit) + '</span>' : '') + '</th>';
    }).join('') + '</tr>';
    var trs = (rep.rows || []).map(function (r) {
      return '<tr><td class="code">' + esc(r.year) + '</td>' + metrics.map(function (m) {
        return '<td class="num">' + fmt(m.kind, r[m.key]) + '</td>';
      }).join('') + '</tr>';
    }).join('') ||
      '<tr><td colspan="' + (metrics.length + 1) + '" style="text-align:center;color:#98a3b8;padding:24px">该报告无年度数据</td></tr>';
    /* 曲线取「有效年度最多」的指标（并列取靠前的计数类），避免选中只有个别年度有值的指标画出空图 */
    var chartMetric = metrics[0];
    var best = -1;
    metrics.forEach(function (m) {
      var cnt = (rep.rows || []).filter(function (r) { return r[m.key] != null && !isNaN(r[m.key]); }).length;
      if (cnt > best) { best = cnt; chartMetric = m; }
    });
    var chartVals = (rep.rows || []).map(function (r) { return r[chartMetric.key]; });
    var validPts = chartVals.filter(function (v) { return v != null && !isNaN(v); }).length;
    var chart = validPts >= 2
      ? dsTrendSvg({
        labels: (rep.rows || []).map(function (r) { return r.year + '年'; }),
        title: chartMetric.name,
        w: 720, h: 200, area: true,
        series: [{ name: chartMetric.name, color: '#10b981', values: chartVals }],
        yfmt: function (v) { return dsTrendAxisFmt(chartMetric.key, v); },
        vfmt: function (v) { return dsTrendValue(chartMetric.key, v); }
      })
      : '<div class="ds-trend-note">该报告有效年度数据不足 2 个（' + validPts + ' 个），不足以绘制趋势曲线；明细见上表。</div>';
    var body =
      '<dl class="ds-kv">' +
      kvRow('报告ID', '<span class="code">' + esc(rep.reportId) + '</span>') +
      kvRow('报告名称', esc(rep.title || '死亡率分析报告')) +
      kvRow('时间跨度', esc(rep.startYear + '-' + rep.endYear) + '（近 ' + esc(rep.span) + ' 年）') +
      kvRow('癌种 / 年龄组 / 性别', esc(rep.cancer || '—') + '　/　' + esc(rep.ageGroup || '—') + '　/　' + esc(rep.sex || '—')) +
      kvRow('数据快照版本ID', '<span class="code">' + esc(rep.snapshotId) + '</span>') +
      kvRow('统计口径', esc(rep.filterSnapshot || '—')) +
      kvRow('生成时间 / 生成人', esc(rep.createdAt) + '　/　' + esc(rep.createdBy || '—')) +
      '</dl>' +
      '<div class="ds-modal-sec"><h4>年度指标明细</h4>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:680px"><thead>' + head + '</thead><tbody>' + trs + '</tbody></table></div></div>' +
      '<div class="ds-modal-sec"><h4>趋势曲线</h4>' + chart + '</div>' +
      '<div class="ds-trend-note" style="margin-top:10px">本报告为保存当时的快照留痕，不随源数据变化而改变；' +
      '如需最新口径，请回「统计报表」页重新点「生成报告」并保存。</div>';
    dsModal('报告记录详情（旧版趋势快照） · ' + rep.reportId, body,
      '<button class="btn btn-outline btn-sm" onclick="deathStatsExportReportCsv(\'' + esc(rep.reportId) + '\')">导出 CSV</button>');
  };

  /* 报告记录 CSV：单份导出与全部导出共用。新版带 doc 时导正文结构，旧版退趋势快照 */
  function reportCsvRows(rep) {
    var metrics = Array.isArray(rep.metrics) && rep.metrics.length ? rep.metrics : DS_TREND_METRICS;
    var rows = [
      ['报告ID', rep.reportId],
      ['报告名称', rep.title || '死亡率分析报告'],
      ['统计周期', rep.period || '全部时间'],
      ['统计范围', rep.region ? ('按地区 · ' + rep.region + '（区县）') : '按地区 · 全省（设区市）'],
      ['时间跨度', rep.startYear + '-' + rep.endYear],
      ['癌种', rep.cancer || '全部癌种'],
      ['年龄组', rep.ageGroup || '全部年龄组'],
      ['性别', rep.sex || '合计'],
      ['统计口径', rep.filterSnapshot],
      ['数据快照版本ID', rep.snapshotId],
      ['生成时间', rep.createdAt],
      ['生成人', rep.createdBy],
      []
    ];
    var d = rep.doc;
    if (d) {
      rows.push(['一、总体情况']);
      rows.push(['指标', '数值', '口径说明']);
      (d.overview || []).forEach(function (o) { rows.push([o.k, o.v, o.note]); });
      rows.push([]);
      rows.push([d.detail.title]);
      rows.push(d.detail.head);
      (d.detail.rows || []).forEach(function (r) { rows.push(r); });
      rows.push(d.detail.total);
      rows.push([]);
      rows.push([d.trendSection.title]);
      rows.push(d.trendSection.head);
      (d.trendSection.rows || []).forEach(function (r) { rows.push(r); });
      rows.push([]);
      rows.push(['四、结论与建议']);
      (d.conclusions || []).forEach(function (t, i) { rows.push([String(i + 1), t]); });
      rows.push([]);
      rows.push([d.footer]);
      return rows;
    }
    rows.push(['年度'].concat(metrics.map(function (m) { return m.name + (m.unit ? '(' + m.unit + ')' : ''); })));
    (rep.rows || []).forEach(function (r) {
      rows.push([r.year].concat(metrics.map(function (m) {
        var v = r[m.key];
        return v == null || isNaN(v) ? '' : (m.kind === 'count' ? Math.round(v) : Number(v).toFixed(4));
      })));
    });
    return rows;
  }
  window.deathStatsExportReportCsv = function (id) {
    var rep = loadReports().filter(function (r) { return r.reportId === id; })[0];
    if (!rep) { toastMsg('报告记录不存在，可能已被删除', 'error'); return; }
    if (download('分析报告_' + rep.reportId + '.csv', toCsv(reportCsvRows(rep)))) {
      toastMsg('已导出报告记录 ' + rep.reportId);
    }
  };
  window.deathStatsExportReports = function () {
    var list = loadReports();
    if (!list.length) { toastMsg('暂无报告记录可导出', 'error'); return; }
    var rows = [['报告ID', '报告名称', '统计周期', '生成时间', '生成人']];
    list.forEach(function (r) {
      rows.push([r.reportId, r.title, r.period || '', r.createdAt, r.createdBy]);
    });
    list.forEach(function (r) {
      rows.push([]);
      reportCsvRows(r).forEach(function (line) { rows.push(line); });
    });
    if (download('报告记录留痕_' + dateStamp() + '.csv', toCsv(rows))) {
      toastMsg('已导出 ' + list.length + ' 份报告记录');
    }
  };

  /* ==================== 入口 ==================== */
  window.renderDeathStatsReport = function () {
    ensureStyle();
    return backBar() +
      '<div class="panel ds-wrap"><div class="panel-body">' +
      '<div style="font-size:15px;font-weight:600;color:#1f2937;margin-bottom:12px">死亡统计报表与分析报告</div>' +
      filterBar() +
      renderReportTab() +
      '</div></div>';
  };

  /* 对外暴露计算层，供测试与其他模块复用 */
  window.DeathStats = {
    buildReport: buildReport,
    buildDocReport: buildDocReport,
    docReportHtml: docReportHtml,
    buildTrendData: dsBuildTrendData,
    trendMetrics: DS_TREND_METRICS,
    regionCodeOf: regionCodeOf,
    cityOf: cityOf,
    popOf: popOf,
    loadRecords: loadRecords,
    saveRecords: saveRecords,
    loadReports: loadReports,
    saveReports: saveReports,
    _state: state
  };
})();
