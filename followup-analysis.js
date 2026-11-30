/* ============================================================================
 * 随访分析模块（followup-analysis.js）
 * 挂载为「随访结局管理 ▸ 术后随访」子视图（page id: followup-analysis，不在左侧导航；
 * 入口：术后随访页工具栏「随访分析」按钮，navigateTo 分支把菜单高亮/面包屑落在术后随访）
 * 功能：随访率（按癌种·分期·治疗线·地区·机构·随访员）/ RECIST 疗效评估（BOR，按治疗方案）/
 *       科研数据集导出 / 分析报告生成与导出（PDF·表格，含中位生存期 Kaplan-Meier）
 * 样式：对齐「数据中心 ▸ 统计分析」工作台观感（fa- 前缀，自带样式，不依赖 stats-module）
 * 存储：报告快照持久化于 localStorage（fa-store-v1）
 * ==========================================================================*/
(function () {
  'use strict';

  /* ============================== 基础常量 ============================== */
  var SITES = [
    { id: 'C34', cn: '肺癌',     site: '肺',     base: 0.42, cycle: 6 },
    { id: 'C50', cn: '乳腺癌',   site: '乳腺',   base: 0.78, cycle: 12 },
    { id: 'C16', cn: '胃癌',     site: '胃',     base: 0.48, cycle: 6 },
    { id: 'C18', cn: '结直肠癌', site: '结直肠', base: 0.62, cycle: 6 },
    { id: 'C22', cn: '肝癌',     site: '肝',     base: 0.28, cycle: 3 }
  ];
  var STAGES = [
    { id: 'I',   name: 'Ⅰ期', f: 2.6 },
    { id: 'II',  name: 'Ⅱ期', f: 1.8 },
    { id: 'III', name: 'Ⅲ期', f: 1.15 },
    { id: 'IV',  name: 'Ⅳ期', f: 0.55 }
  ];
  var LINES = [
    { id: 'L1', name: '一线',        f: 1.0 },
    { id: 'L2', name: '二线',        f: 0.8 },
    { id: 'L3', name: '三线及以上',  f: 0.62 }
  ];
  var REGIONS_FA = ['南昌市东湖区', '南昌市西湖区', '南昌市青云谱区', '赣州市章贡区', '九江市浔阳区', '上饶市信州区', '宜春市袁州区', '吉安市吉州区'];
  // 随访机构：从属于地区（真实记录的上报机构名沿用 followup-module.js 的 unit 值）
  var ORGS_FA = [
    { name: '南昌市东湖区疾控', region: '南昌市东湖区' }, { name: '东湖区人民医院', region: '南昌市东湖区' },
    { name: '南昌市西湖区疾控', region: '南昌市西湖区' }, { name: '西湖区人民医院', region: '南昌市西湖区' },
    { name: '南昌市青云谱区疾控', region: '南昌市青云谱区' }, { name: '青云谱区人民医院', region: '南昌市青云谱区' },
    { name: '赣州市章贡区卫健委', region: '赣州市章贡区' }, { name: '章贡区人民医院', region: '赣州市章贡区' },
    { name: '九江市浔阳区疾控', region: '九江市浔阳区' }, { name: '浔阳区人民医院', region: '九江市浔阳区' },
    { name: '上饶市信州区疾控', region: '上饶市信州区' }, { name: '信州区人民医院', region: '上饶市信州区' },
    { name: '宜春市袁州区疾控', region: '宜春市袁州区' }, { name: '袁州区人民医院', region: '宜春市袁州区' },
    { name: '吉安市吉州区疾控', region: '吉安市吉州区' }, { name: '吉州区人民医院', region: '吉安市吉州区' }
  ];
  var ORGS_OF = {}; ORGS_FA.forEach(function (o) { (ORGS_OF[o.region] = ORGS_OF[o.region] || []).push(o.name); });
  // 随访员（用户）：从属机构，每家机构 2~3 名（确定性分配，姓名全局唯一）
  var STAFF_POOL = ['王丽华', '李建国', '张敏', '刘志强', '陈晓东', '赵静', '孙伟', '周婷', '吴刚', '郑小红', '冯磊', '蒋春梅', '韩雪', '杨帆', '朱海燕', '徐志明', '黄丽娟', '林国强', '马晓燕', '郭建平', '罗春花', '胡雪梅', '邓伟', '肖静', '万芳', '程志刚', '袁海燕', '金晓东', '曾丽', '贺建国', '欧阳春梅', '文雪', '钟伟东', '廖小红', '田磊', '段春梅', '余雪梅', '尹建华', '卢国强', '蔡晓燕'];
  var ORG_STAFF = {};
  (function () {
    var cur = 0;
    ORGS_FA.forEach(function (o) {
      var n = 2 + (hash('staff:' + o.name) % 2); // 2~3 名
      var arr = [];
      for (var k = 0; k < n && cur < STAFF_POOL.length; k++) { arr.push(STAFF_POOL[cur++]); }
      ORG_STAFF[o.name] = arr;
    });
    // 真实随访记录的执行人并入其机构名册（保持真实 doctor 姓名）
    (window.followupData || []).forEach(function (r) {
      if (r.unit && r.doctor && ORG_STAFF[r.unit] && ORG_STAFF[r.unit].indexOf(r.doctor) < 0) {
        ORG_STAFF[r.unit].push(r.doctor);
      }
    });
  })();
  var TREATS = ['手术', '化疗', '放疗', '靶向', '免疫'];
  var CUTOFF = '2026-10-31';          // 随访截止日
  var SYNTH_N = 848;                  // 原型合成随访档案例数（确定性可复现）
  var STORE_KEY = 'fa-store-v1';
  var SITE_NAME = {}; var SITE_MAP = {}; SITES.forEach(function (s) { SITE_NAME[s.id] = s.cn; SITE_MAP[s.id] = s; });
  var STAGE_NAME = {}; STAGES.forEach(function (s) { STAGE_NAME[s.id] = s.name; });
  var LINE_NAME = {}; LINES.forEach(function (s) { LINE_NAME[s.id] = s.name; });

  var SURNAMES = ['张', '王', '李', '刘', '陈', '杨', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗', '郑'];
  var GIVEN = ['伟', '芳', '娜', '敏', '静', '丽', '强', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '秀英', '霞', '平', '刚', '桂英', '文轩', '晓燕', '建华', '国强', '春花', '志强', '海燕', '雪梅'];

  var state = {
    tab: 'quality',
    ready: false,
    cohort: [],
    q: { year: '全部', site: 'ALL', stage: 'ALL', line: 'ALL', region: '全部', org: '全部' },
    eff: { site: 'ALL' },
    ds: { f: { year: '全部', site: 'ALL', stage: 'ALL', line: 'ALL', status: '全部', region: '全部', org: '全部' }, fields: { pid: 1, sex: 1, age: 1, siteName: 1, stageName: 1, lineName: 1, treat: 1, diagDate: 1, lastDate: 1, fu: 1, status: 1, effName: 1 } },
    rep: { year: '2025', site: 'ALL' },
    store: { reports: [] },
    reportSeq: 1
  };

  /* ============================== 工具函数 ============================== */
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rnd(seed) { return (hash(String(seed)) % 100000) / 100000; } // [0,1)
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateOf(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
  function addMonths(dateStr, months) {
    var p = dateStr.split('-'); var y = +p[0], m = +p[1] - 1, d = +p[2];
    var t = new Date(y, m + months, d);
    return t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
  }
  function monthsBetween(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    var da = new Date(+pa[0], +pa[1] - 1, +pa[2]), db = new Date(+pb[0], +pb[1] - 1, +pb[2]);
    return Math.max(0, (db - da) / (30.44 * 864e5));
  }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function median(arr) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function pct(x, digits) { return x == null || isNaN(x) ? '—' : (x * 100).toFixed(digits == null ? 1 : digits) + '%'; }
  function sum(arr) { return arr.reduce(function (s, x) { return s + x; }, 0); }
  function erf(x) {
    var s = x < 0 ? -1 : 1; x = Math.abs(x);
    var a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
    var t = 1 / (1 + p * x);
    var y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
    return s * y;
  }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  function chi2P(x, df) { // Wilson-Hilferty 近似
    if (x <= 0 || df <= 0) return 1;
    var z = (Math.pow(x / df, 1 / 3) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
    return Math.min(1, Math.max(0.0001, 1 - normCdf(z)));
  }
  function siteOf(nameOrId) {
    for (var i = 0; i < SITES.length; i++) {
      if (SITES[i].id === nameOrId || SITES[i].site === nameOrId || SITES[i].cn === nameOrId) return SITES[i];
    }
    return SITES[0];
  }

  /* ============================ 随访档案数据 ============================ */
  /* 原型数据策略：以「随访信息管理」真实在册记录打底，确定性补齐分期/治疗线/疗效等
     分析字段（与统计模块同一 hash 手法，可复现）；不足时按癌种分布合成档案补足。 */
  function pick(list, u) { return list[Math.min(list.length - 1, Math.floor(u * list.length))]; }
  function pickW(items, u) { // items: [[value, weight], ...]
    var total = 0; items.forEach(function (it) { total += it[1]; });
    var acc = 0, x = u * total;
    for (var i = 0; i < items.length; i++) { acc += items[i][1]; if (x < acc) return items[i][0]; }
    return items[items.length - 1][0];
  }
  function treatByStage(stageId, u) {
    if (stageId === 'I') return pickW([['手术', 70], ['化疗', 12], ['放疗', 8], ['靶向', 5], ['免疫', 5]], u);
    if (stageId === 'II') return pickW([['手术', 55], ['化疗', 20], ['放疗', 10], ['靶向', 8], ['免疫', 7]], u);
    if (stageId === 'III') return pickW([['手术', 30], ['化疗', 30], ['放疗', 15], ['靶向', 13], ['免疫', 12]], u);
    return pickW([['手术', 5], ['化疗', 35], ['放疗', 8], ['靶向', 27], ['免疫', 25]], u);
  }
  function lineByStage(stageId, u) {
    if (stageId === 'I') return pickW([['L1', 85], ['L2', 12], ['L3', 3]], u);
    if (stageId === 'II') return pickW([['L1', 80], ['L2', 15], ['L3', 5]], u);
    if (stageId === 'III') return pickW([['L1', 60], ['L2', 30], ['L3', 10]], u);
    return pickW([['L1', 45], ['L2', 35], ['L3', 20]], u);
  }
  function effByLine(lineId, u) {
    if (lineId === 'L1') return pickW([['CR', 10], ['PR', 36], ['SD', 38], ['PD', 12], ['NE', 4]], u);
    if (lineId === 'L2') return pickW([['CR', 6], ['PR', 30], ['SD', 40], ['PD', 18], ['NE', 6]], u);
    return pickW([['CR', 4], ['PR', 24], ['SD', 40], ['PD', 26], ['NE', 6]], u);
  }
  function enrichPatient(p, seed) {
    // 归一化：随访模块执行随访时会把「迁出」写为「移居/迁居」，统一按迁出入口径处理
    if (p.status === '移居' || p.status === '迁居') p.status = '迁出';
    // 随访机构：真实记录用上报机构（须属于本地区县机构库），合成档案按所属地区确定
    if (!p.org || !ORGS_OF[p.region] || ORGS_OF[p.region].indexOf(p.org) < 0) {
      p.org = pick(ORGS_OF[p.region] || ['南昌市东湖区疾控'], rnd(seed + ':org'));
    }
    // 随访员（用户）：从属机构（机构关联），真实记录用原执行人（不在名册时按名册重指派）
    if (!p.user || !ORG_STAFF[p.org] || ORG_STAFF[p.org].indexOf(p.user) < 0) {
      p.user = pick(ORG_STAFF[p.org] || STAFF_POOL, rnd(seed + ':fu'));
    }
    var u3 = rnd(seed + ':trt'), u4 = rnd(seed + ':eff');
    var u1 = rnd(seed + ':stg'), u2 = rnd(seed + ':lin');
    var st = pick(STAGES, u1);
    p.stage = st.id; p.stageName = st.name;
    var lnObj = lineByStage(st.id, u2);
    p.line = lnObj; p.lineName = LINE_NAME[lnObj];
    p.treat = treatByStage(st.id, u3);
    p.age = 28 + Math.floor(rnd(seed + ':age') * 58);
    if (p.status === '失访' || p.status === '迁出') { p.effName = 'NE'; }
    else if (p.treat === '手术' && p.stage !== 'IV' && u4 < 0.5) { p.effName = 'CR'; }
    else { p.effName = effByLine(p.line, u4); }
    // 末次随访日期（随访质量口径用，区别于生存分析观察时长 fu）：
    // 存活 = 近期随访日分布（多数落在周期内，少数逾期）；失访/迁出 = 较久未联系；死亡 = 死亡核实日（死亡 + 上报滞后）
    var obM = monthsBetween(p.diagDate, CUTOFF);
    if (p.status === '死亡') {
      var dl = addMonths(p.diagDate, Math.min(p.fu, obM) + Math.floor(rnd(seed + ':lag') * 2));
      p.lastDate = dl > CUTOFF ? CUTOFF : dl;
    } else if (p.status === '失访' || p.status === '迁出') {
      var gl = 13 + Math.floor(rnd(seed + ':gap') * 18);
      var ld = addMonths(CUTOFF, -gl);
      p.lastDate = ld < p.diagDate ? p.diagDate : ld;
    } else {
      var u5 = rnd(seed + ':gap2');
      var g2 = u5 < 0.8 ? Math.floor(rnd(seed + ':g1') * 8) : u5 < 0.94 ? 8 + Math.floor(rnd(seed + ':g2') * 4) : 12 + Math.floor(rnd(seed + ':g3') * 10);
      var ld2 = addMonths(CUTOFF, -g2);
      p.lastDate = ld2 < p.diagDate ? p.diagDate : ld2;
    }
    return p;
  }
  function buildCohort() {
    var list = [], seq = 1;
    var siteWeights = SITES.map(function (s, i) { return [i, [34, 22, 16, 15, 13][i]]; });
    // 1) 真实在册随访记录打底
    (window.followupData || []).forEach(function (r, idx) {
      var sd = siteOf(r.site);
      var diag = /^\d{4}-\d{2}-\d{2}$/.test(r.diagDate || '') ? r.diagDate : '2024-06-01';
      var obs = monthsBetween(diag, CUTOFF);
      var fu, ev = 0, status = r.status || '存活';
      if (status === '移居' || status === '迁居') status = '迁出';
      if (status === '死亡') { fu = r.deathDate && /^\d{4}-\d{2}-\d{2}$/.test(r.deathDate) ? monthsBetween(diag, r.deathDate) : obs; ev = 1; }
      else if (status === '失访') { fu = Math.max(1, obs * (0.25 + rnd('rl' + idx) * 0.5)); }
      else { fu = obs; }
      list.push(enrichPatient({
        pid: r.id || ('JXFU' + pad2(0) + String(seq++).padStart(4, '0')),
        name: r.name || '在册' + (idx + 1), sex: r.sex || '男', siteId: sd.id, siteName: sd.cn,
        region: r.region || REGIONS_FA[idx % REGIONS_FA.length], diagDate: diag,
        org: r.unit || '', user: r.doctor || '',
        fu: Math.min(fu, obs || fu), ev: ev, status: status, real: 1
      }, 'real:' + (r.id || idx)));
    });
    // 2) 确定性合成档案
    for (var i = 0; i < SYNTH_N; i++) {
      var seed = 'fa:' + i;
      var sd = SITES[pickW(siteWeights, rnd(seed + ':site'))];
      var sex = rnd(seed + ':sex') < 0.54 ? '男' : '女';
      var st = pick(STAGES, rnd(seed + ':stg'));
      var y = 2019 + Math.floor(rnd(seed + ':y') * 7);        // 2019-2025
      var m = 1 + Math.floor(rnd(seed + ':m') * 12);
      if (y === 2025) m = 1 + Math.floor(rnd(seed + ':m2') * 10);
      var diag = dateOf(y, m, 1 + Math.floor(rnd(seed + ':d') * 28));
      var obs = monthsBetween(diag, CUTOFF);
      var lnObj = lineByStage(st.id, rnd(seed + ':lin'));
      var lambda = 0.018 / (sd.base * st.f * LINES.filter(function (l) { return l.id === lnObj; })[0].f);
      var raw = -Math.log(Math.max(1e-9, rnd(seed + ':surv'))) / lambda;   // 指数分布生存时间
      var uLos = rnd(seed + ':los');
      var status, fu, ev = 0;
      if (uLos < 0.028) { status = '失访'; fu = Math.max(1, Math.min(raw, obs) * (0.3 + rnd(seed + ':lf') * 0.6)); }
      else if (uLos < 0.045) { status = '迁出'; fu = Math.max(1, Math.min(raw, obs) * (0.4 + rnd(seed + ':tf') * 0.5)); }
      else if (raw <= obs) { status = '死亡'; fu = raw; ev = 1; }
      else { status = '存活'; fu = obs; }
      list.push(enrichPatient({
        pid: 'JXFU' + String(1000 + i), name: pick(SURNAMES, rnd(seed + ':sn')) + pick(GIVEN, rnd(seed + ':gn')),
        sex: sex, siteId: sd.id, siteName: sd.cn, region: pick(REGIONS_FA, rnd(seed + ':rg')),
        diagDate: diag, fu: fu, ev: ev, status: status
      }, seed));
    }
    state.cohort = list;
    state.ready = true;
  }
  function filteredCohort(f) {
    return state.cohort.filter(function (p) {
      if (f.year !== '全部' && p.diagDate.slice(0, 4) !== String(f.year)) return false;
      if (f.site !== 'ALL' && p.siteId !== f.site) return false;
      if (f.stage && f.stage !== 'ALL' && p.stage !== f.stage) return false;
      if (f.line && f.line !== 'ALL' && p.line !== f.line) return false;
      if (f.region !== '全部' && p.region !== f.region) return false;
      if (f.org && f.org !== '全部' && p.org !== f.org) return false;
      if (f.status && f.status !== '全部' && p.status !== f.status) return false;
      return true;
    });
  }

  /* ========================= KM 统计核心（分析报告用） ========================= */
  function kmOf(patients, maxM) {
    var pts = [{ t: 0, s: 1, se: 0 }];
    var s = 1, v = 0;
    var rows = patients.map(function (p) { return { t: Math.min(p.fu, maxM), ev: p.ev }; });
    var uniq = [];
    rows.forEach(function (r) { if (uniq.indexOf(r.t) < 0) uniq.push(r.t); });
    uniq.sort(function (a, b) { return a - b; });
    uniq.forEach(function (t) {
      var atR = 0, d = 0;
      rows.forEach(function (r) { if (r.t >= t - 1e-9) atR++; if (r.ev && Math.abs(r.t - t) < 1e-9) d++; });
      if (d > 0 && atR > 0) { s *= (1 - d / atR); v += d / (atR * (atR - d)); pts.push({ t: t, s: s, se: Math.sqrt(Math.max(0, v)) * s }); }
    });
    return pts;
  }
  function survAt(pts, m) { var s = 1; pts.forEach(function (p) { if (p.t <= m + 1e-9) s = p.s; }); return s; }
  function seAt(pts, m) { var se = 0; pts.forEach(function (p) { if (p.t <= m + 1e-9) se = p.se || 0; }); return se; }
  function medianSurv(pts) {
    for (var i = 1; i < pts.length; i++) { if (pts[i].s <= 0.5) return pts[i].t; }
    return null; // 观察期内未达到
  }

  /* ============================== 存储层 ============================== */
  /* 仅持久化分析报告（随访率改为按地区/机构即时查询统计，不再做指标入库） */
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && o.reports) state.store.reports = o.reports;
      }
    } catch (e) { /* 忽略坏档 */ }
    state.store.reports.forEach(function (r) { state.reportSeq = Math.max(state.reportSeq, r.seq || 0); });
  }
  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.store)); } catch (e) { /* 存储不可用时仅在会话内保留 */ }
  }

  /* ============================== 样式注入 ============================== */
  function injectStyles() {
    var s = document.getElementById('fa-styles');
    if (!s) { s = document.createElement('style'); s.id = 'fa-styles'; document.head.appendChild(s); }
    s.textContent = [
      '.fa-page{display:flex;flex-direction:column;background:#f5f7fa;margin:-4px -4px 0;padding:0 0 16px;min-height:calc(100vh - 120px)}',
      '.fa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px 0}',
      '.fa-head h3{margin:0;font-size:16px;font-weight:600;color:#1f2329;letter-spacing:.02em}',
      '.fa-head-meta{font-size:12px;color:#86909c;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.fa-head-meta .dot{width:3px;height:3px;border-radius:50%;background:#c9cdd4}',
      '.fa-tabs{display:flex;flex-wrap:nowrap;gap:0;overflow-x:auto;padding:0 14px;background:#fff;border-bottom:1px solid #e5e6eb;scrollbar-width:thin}',
      '.fa-tab{padding:11px 16px;border:0;background:transparent;color:#4e5969;font-weight:500;font-size:13px;cursor:pointer;position:relative;white-space:nowrap;flex:0 0 auto}',
      '.fa-tab:hover{color:#165dff}',
      '.fa-tab.active{color:#165dff;font-weight:600}',
      '.fa-tab.active:after{content:"";position:absolute;left:16px;right:16px;bottom:0;height:2px;background:#165dff;border-radius:1px}',
      '.fa-body{display:flex;flex-direction:column;gap:10px;padding:12px 14px 0}',
      '.fa-filter{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;padding:10px 12px;background:#fff;border:1px solid #e5e6eb;border-radius:2px}',
      '.fa-filter .form-group{margin:0;width:112px;position:relative}',
      '.fa-filter .form-group label{font-size:12px;color:#86909c;line-height:1.2;margin-bottom:2px;display:block}',
      '.fa-filter select,.fa-filter input:not([type=checkbox]):not([type=radio]){width:100%;height:30px;padding:0 8px;font-size:13px;box-sizing:border-box;border:1px solid #e5e6eb;border-radius:2px;background:#fff;color:#1f2329}',
      '.fa-filter select:focus{outline:none;border-color:#165dff;box-shadow:0 0 0 2px rgba(22,93,255,.12)}',
      '.fa-actions{display:flex;gap:6px;margin-left:auto;align-items:center}',
      '.fa-actions .btn{height:30px;border-radius:2px;font-size:13px}',
      '.fa-alert{padding:8px 12px;border:1px solid #ffe4ba;background:#fff7e8;border-radius:2px;color:#d25f00;font-size:12px;line-height:1.6}',
      '.fa-note{font-size:12px;color:#86909c;line-height:1.6}',
      '.fa-metrics{display:flex;flex-wrap:wrap;background:#fff;border:1px solid #e5e6eb;border-radius:2px;padding:2px 0}',
      '.fa-metric{flex:1 1 0;min-width:100px;padding:10px 14px;position:relative}',
      '.fa-metric + .fa-metric:before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:1px;background:#f2f3f5}',
      '.fa-metric .l{font-size:12px;color:#86909c;line-height:1.2}',
      '.fa-metric .l .tip{cursor:help;border-bottom:1px dashed #c9cdd4}',
      '.fa-metric .v{font-size:20px;font-weight:600;color:#1f2329;margin-top:4px;font-variant-numeric:tabular-nums;letter-spacing:-.02em;line-height:1.25}',
      '.fa-metric .v.accent{color:#165dff}',
      '.fa-metric .v.warn{color:#f53f3f}',
      '.fa-metric .v.orange{color:#ff7d00}',
      '.fa-metric .v.good{color:#00b42a}',
      '.fa-metric-tag{display:inline-block;font-size:11px;color:#86909c;background:#f2f3f5;padding:1px 6px;border-radius:2px;margin-bottom:6px}',
      '.fa-panel{background:#fff;border:1px solid #e5e6eb;border-radius:2px;display:flex;flex-direction:column;min-width:0}',
      '.fa-panel-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-bottom:1px solid #f2f3f5;min-height:40px}',
      '.fa-panel-title{font-size:13px;font-weight:600;color:#1f2329;display:flex;align-items:center;gap:8px}',
      '.fa-panel-title .sub{font-weight:400;color:#86909c;font-size:12px}',
      '.fa-panel-tools{display:flex;align-items:center;gap:8px}',
      '.fa-panel-bd{padding:0;min-width:0}',
      '.fa-panel-bd.pad{padding:12px}',
      '.fa-panel-bd .table-wrap{border:0;border-radius:0}',
      '.fa-panel-bd .data-table{margin:0}',
      '.fa-page .data-table thead th{background:#f7f8fa;color:#4e5969;font-weight:600;font-size:12px;border-bottom:1px solid #e5e6eb}',
      '.fa-page .data-table td,.fa-page .data-table th{padding:8px 10px;border-color:#f2f3f5}',
      '.fa-page .data-table tbody tr:hover{background:#f7f8fa}',
      '.fa-page .data-table tr.total{background:#f7f8fa;font-weight:600}',

      '.fa-rate{display:flex;align-items:center;gap:8px;min-width:120px}',
      '.fa-rate .track{flex:1;height:6px;background:#f2f3f5;border-radius:1px;overflow:hidden}',
      '.fa-rate .fill{height:100%;border-radius:1px}',
      '.fa-rate .num{font-variant-numeric:tabular-nums;font-weight:500;color:#1f2329;min-width:46px;text-align:right}',
      '.fa-seg{display:inline-flex;height:26px;border:1px solid #e5e6eb;border-radius:2px;overflow:hidden;background:#fff}',
      '.fa-seg button{height:26px;padding:0 10px;border:0;border-right:1px solid #e5e6eb;background:#fff;color:#4e5969;font-size:12px;cursor:pointer}',
      '.fa-seg button:last-child{border-right:0}',
      '.fa-seg button:hover{color:#165dff}',
      '.fa-seg button.on{background:#e8f3ff;color:#165dff;font-weight:600}',
      '.fa-chips{display:flex;flex-wrap:wrap;gap:8px}',
      '.fa-ds-group{margin-bottom:10px}',
      '.fa-ds-gname{font-size:12px;font-weight:600;color:#1f2329;margin-bottom:6px}',
      '.fa-ds-gops{margin-left:10px;font-weight:400}',
      '.fa-ds-gops a{color:#165dff;cursor:pointer;margin-left:10px;text-decoration:none}',
      '.fa-ds-gops a:hover{text-decoration:underline}',
      '.fa-ds-hit{margin-left:auto;color:#165dff;font-weight:600;white-space:nowrap}',
      '.fa-ds-hit b{font-size:15px}',
      '.fa-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid #e5e6eb;border-radius:2px;background:#fff;font-size:12px;color:#4e5969;cursor:pointer;user-select:none}',
      '.fa-chip:hover{border-color:#165dff;color:#165dff}',
      '.fa-chip input{accent-color:#165dff;margin:0}',
      '.fa-chip.on{border-color:#165dff;color:#165dff;background:#e8f3ff}',
      '.fa-report-outline{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:8px 20px}',
      '.fa-report-outline .fa-ro-item{display:flex;flex-direction:column;gap:3px;padding:8px 12px;background:#fafbfc;border-left:3px solid #165dff;border-radius:2px}',
      '.fa-report-outline .fa-ro-item b{font-size:13px;color:#1f2329;font-weight:600}',
      '.fa-report-outline .fa-ro-item span{font-size:12px;color:#86909c;line-height:1.6}',
      '.fa-modal-mask{position:fixed;inset:0;background:rgba(29,33,41,.45);z-index:240;display:flex;align-items:center;justify-content:center}',
      '.fa-modal{background:#fff;border-radius:4px;width:760px;max-width:94vw;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,.18)}',
      '.fa-modal-h{padding:14px 18px;border-bottom:1px solid #e5e6eb;font-weight:600;display:flex;justify-content:space-between;align-items:center;font-size:14px}',
      '.fa-modal-b{padding:16px 18px;overflow:auto;flex:1}',
      '.fa-modal-f{padding:12px 18px;border-top:1px solid #e5e6eb;display:flex;justify-content:flex-end;gap:8px}',
      '.fa-danger{color:#f53f3f;font-weight:600}',
      '.fa-ok{color:#00b42a;font-weight:600}',
      '.fa-toast{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);background:rgba(29,33,41,.92);color:#fff;font-size:13px;padding:9px 18px;border-radius:4px;z-index:300;box-shadow:0 6px 18px rgba(0,0,0,.25);animation:faFade .18s ease}',
      '@keyframes faFade{from{opacity:0;transform:translateX(-50%) translateY(8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}',
      '.fa-report{font-size:13px;color:#1f2329;line-height:1.7}',
      '.fa-report h1{font-size:17px;text-align:center;margin:4px 0 2px;letter-spacing:.04em}',
      '.fa-report .r-meta{text-align:center;color:#86909c;font-size:12px;margin-bottom:12px}',
      '.fa-report h2{font-size:14px;margin:16px 0 8px;padding-left:8px;border-left:3px solid #165dff}',
      '.fa-report .r-note{font-size:12px;color:#86909c;background:#f7f8fa;border-left:2px solid #c9cdd4;padding:6px 10px;margin:4px 0 6px}',
      '.fa-report table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0}',
      '.fa-report table th,.fa-report table td{border:1px solid #e5e6eb;padding:6px 10px;text-align:left}',
      '.fa-report table th{background:#f7f8fa;font-weight:600}',
      '.fa-report ul{margin:6px 0;padding-left:18px}',
      '.fa-report li{margin:4px 0}',
      '.fa-report .r-foot{margin-top:18px;padding-top:10px;border-top:1px solid #f2f3f5;color:#86909c;font-size:12px;text-align:center}',
    ].join('');
  }

  /* ============================== 视图骨架 ============================== */
  function fmtNum(n) { return n == null ? '—' : (Number.isInteger(n) ? String(n) : n.toFixed(1)); }
  function tipItem(label, tip, valueHtml, cls) {
    return '<div class="fa-metric"><div class="l"><span class="tip" title="' + esc(tip) + '">' + label + '</span></div><div class="v' + (cls ? ' ' + cls : '') + '">' + valueHtml + '</div></div>';
  }
  function panel(title, tools, body, pad) {
    return '<div class="fa-panel"><div class="fa-panel-hd"><div class="fa-panel-title">' + title +
      '</div><div class="fa-panel-tools">' + (tools || '') + '</div></div>' +
      '<div class="fa-panel-bd' + (pad ? ' pad' : '') + '">' + body + '</div></div>';
  }
  function rateBar(p, digits) {
    if (p == null) return '—';
    var pc = p * 100;
    var color = pc >= 90 ? '#00b42a' : pc >= 80 ? '#ff7d00' : '#f53f3f';
    return '<div class="fa-rate"><div class="track"><div class="fill" style="width:' + Math.min(100, pc).toFixed(1) + '%;background:' + color + '"></div></div><span class="num">' + pc.toFixed(digits == null ? 1 : digits) + '%</span></div>';
  }
  function selOptions(items, selected) { // items: [[value,label],...]
    return items.map(function (it) {
      return '<option value="' + esc(it[0]) + '"' + (String(it[0]) === String(selected) ? ' selected' : '') + '>' + esc(it[1]) + '</option>';
    }).join('');
  }
  function head() {
    return '<div class="fa-head"><h3>随访分析</h3><div class="fa-head-meta">' +
      '<span>随访截止 ' + CUTOFF + '</span><span class="dot"></span><span>随访档案 ' + state.cohort.length + ' 例</span>' +
      '<span class="dot"></span><span>分析报告 ' + state.store.reports.length + ' 份</span></div></div>';
  }
  var TABS = [
    { id: 'quality', label: '随访质量' },
    { id: 'efficacy', label: '疗效评估' },
    { id: 'dataset', label: '科研数据集' },
    { id: 'report', label: '分析报告' }
  ];
  function tabs() {
    return '<div class="fa-tabs">' + TABS.map(function (t) {
      return '<button type="button" class="fa-tab' + (state.tab === t.id ? ' active' : '') + '" onclick="FA.tab(\'' + t.id + '\')">' + t.label + '</button>';
    }).join('') + '</div>';
  }
  function view() {
    var body = '';
    if (state.tab === 'quality') body = renderQuality();
    else if (state.tab === 'efficacy') body = renderEfficacy();
    else if (state.tab === 'dataset') body = renderDataset();
    else body = renderReport();
    return '<div class="fa-page">' + head() + tabs() + '<div class="fa-body">' + body + '</div>' +
      '<div id="faModalWrap"></div></div>';
  }
  function renderFa() {
    injectStyles();
    if (!state.ready) { loadStore(); buildCohort(); }
    var box = document.getElementById('pageContainer');
    if (!box) return;
    box.innerHTML = view();
    var main = document.getElementById('mainContent');
    if (main) main.scrollTop = 0;
  }

  /* ============================== Tab 1 随访质量 ============================== */
  function qualityRows(patients, byUser) {
    // 分组统计：地区→机构→随访员（用户）三级联动；
    // 机构与随访员均未指定时按机构统计，选定机构（或随访员）后按随访员统计（随访员从属机构）。
    // 口径：应随访 = 建档且确诊满 1 年、随访截止时在册（不含死亡与迁出，结局已明确者不再随访）；
    // 实际随访 = 截止前 12 个月内完成随访；失访率 = 失访/应随访；
    // 及时率按每例自身癌种的随访周期（+2 个月）判定，周期参考「随访周期管理」配置
    if (byUser == null) byUser = state.q.org !== '全部';
    function rowOf(ps, name, org, user) {
      var due = ps.filter(function (p) {
        return monthsBetween(p.diagDate, CUTOFF) >= 12 && p.status !== '迁出' && p.status !== '死亡';
      });
      var contacted = due.filter(function (p) { return monthsBetween(p.lastDate, CUTOFF) <= 12; });
      var timely = contacted.filter(function (p) {
        var cyc = (SITE_MAP[p.siteId] && SITE_MAP[p.siteId].cycle) || 6;
        return monthsBetween(p.lastDate, CUTOFF) <= cyc + 2;
      });
      var lost = due.filter(function (p) { return p.status === '失访'; });
      return {
        name: name, org: org, user: user, region: (ps[0] || {}).region || '',
        inReg: ps.length, due: due.length, contacted: contacted.length, lost: lost.length, timely: timely.length,
        followRate: due.length ? contacted.length / due.length : null,
        lostRate: due.length ? lost.length / due.length : null,
        timelyRate: contacted.length ? timely.length / contacted.length : null
      };
    }
    var seen = {};
    patients.forEach(function (p) { seen[p.org] = 1; });
    var orgs = ORGS_FA.map(function (o) { return o.name; }).filter(function (n) { return seen[n]; });
    if (!byUser) {
      return orgs.map(function (orgName) {
        return rowOf(patients.filter(function (p) { return p.org === orgName; }), orgName, orgName, null);
      });
    }
    // 按随访员统计（随访员从属机构，逐机构列名册内实际有档案者）
    var out = [];
    orgs.forEach(function (orgName) {
      var ps = patients.filter(function (p) { return p.org === orgName; });
      var roster = (ORG_STAFF[orgName] || []).slice();
      ps.forEach(function (p) { if (roster.indexOf(p.user) < 0) roster.push(p.user); });
      roster.forEach(function (u) {
        var ups = ps.filter(function (p) { return p.user === u; });
        if (ups.length) out.push(rowOf(ups, u, orgName, u));
      });
    });
    return out;
  }
  function qualityTotals(rows) {
    var due = sum(rows.map(function (r) { return r.due; }));
    var contacted = sum(rows.map(function (r) { return r.contacted; }));
    var lost = sum(rows.map(function (r) { return r.lost; }));
    var timely = sum(rows.map(function (r) { return r.timely; }));
    return {
      due: due, contacted: contacted, lost: lost, timely: timely,
      followRate: due ? contacted / due : null,
      lostRate: due ? lost / due : null,
      timelyRate: contacted ? timely / contacted : null
    };
  }
  function orgOptions() {
    // 机构选项随地区联动：地区=全部时列出全部机构，否则仅列该区县机构
    var list = state.q.region === '全部' ? ORGS_FA : ORGS_FA.filter(function (o) { return o.region === state.q.region; });
    return [['全部', '全部机构']].concat(list.map(function (o) { return [o.name, o.name]; }));
  }
  function qualityScopeLabel() {
    return (state.q.year === '全部' ? '全部年度' : state.q.year + ' 年') + ' · ' + (state.q.site === 'ALL' ? '全部癌种' : SITE_NAME[state.q.site]) + ' · ' + (state.q.stage === 'ALL' ? '全部分期' : STAGE_NAME[state.q.stage]) + ' · ' + (state.q.line === 'ALL' ? '全部治疗线' : LINE_NAME[state.q.line]) + ' · ' + (state.q.region === '全部' ? '全部地区' : state.q.region) + ' · ' + (state.q.org === '全部' ? '全部机构' : state.q.org);
  }
  function renderQuality() {
    var patients = filteredCohort(state.q);
    var rows = qualityRows(patients);
    var tot = qualityTotals(rows);

    var filter = '<div class="fa-filter">' +
      '<div class="form-group"><label>确诊年度</label><select onchange="FA.set(\'q.year\',this.value)">' +
      selOptions([['全部', '全部年度'], ['2024', '2024'], ['2025', '2025'], ['2026', '2026']], state.q.year) + '</select></div>' +
      '<div class="form-group"><label>癌种</label><select onchange="FA.set(\'q.site\',this.value)">' +
      selOptions([['ALL', '全部癌种']].concat(SITES.map(function (s) { return [s.id, s.cn]; })), state.q.site) + '</select></div>' +
      '<div class="form-group"><label>分期</label><select onchange="FA.set(\'q.stage\',this.value)">' +
      selOptions([['ALL', '全部分期']].concat(STAGES.map(function (s) { return [s.id, s.name]; })), state.q.stage) + '</select></div>' +
      '<div class="form-group"><label>治疗线</label><select onchange="FA.set(\'q.line\',this.value)">' +
      selOptions([['ALL', '全部治疗线']].concat(LINES.map(function (l) { return [l.id, l.name]; })), state.q.line) + '</select></div>' +
      '<div class="form-group"><label>地区</label><select onchange="FA.set(\'q.region\',this.value)">' +
      selOptions([['全部', '全部地区']].concat(REGIONS_FA.map(function (r) { return [r, r]; })), state.q.region) + '</select></div>' +
      '<div class="form-group"><label>机构</label><select onchange="FA.set(\'q.org\',this.value)">' +
      selOptions(orgOptions(), state.q.org) + '</select></div>' +
      '<div class="fa-actions"><button class="btn btn-ghost btn-sm" onclick="FA.set(\'q.reset\',1)">重置</button>' +
      '<button class="btn btn-primary btn-sm" onclick="FA.refresh()">查询</button>' +
      '<button class="btn btn-outline btn-sm" onclick="FA.exportQuality()">导出表格</button></div></div>';

    var kpis = '<div class="fa-metrics">' +
      tipItem('应随访人数', '建档且确诊满1年、随访截止（' + CUTOFF + '）时在册的患者数（不含死亡与迁出，结局已明确者不再随访）', fmtNum(tot.due)) +
      tipItem('实际随访人数', '随访截止前12个月内完成至少一次随访（末次随访在期内）的患者数', fmtNum(tot.contacted)) +
      tipItem('随访率', '随访率 = 实际随访人数 ÷ 应随访人数 × 100%（质控目标 ≥90%）', pct(tot.followRate), tot.followRate == null ? '' : tot.followRate >= 0.9 ? 'good' : tot.followRate >= 0.8 ? 'orange' : 'warn') +
      tipItem('失访率', '失访率 = 失访人数 ÷ 应随访人数 × 100%', pct(tot.lostRate), tot.lostRate != null && tot.lostRate > 0.1 ? 'warn' : '') +
      tipItem('及时随访率', '实际随访中，末次随访距截止不超过该癌种随访周期+2个月的比例', pct(tot.timelyRate)) +
      '</div>';

    var byUser = state.q.org !== '全部'; // 选中机构后明细自动按随访员逐行
    var headCells = '<th class="txt">地区</th><th class="txt">机构</th>' + (byUser ? '<th class="txt">随访员</th>' : '') +
      '<th class="num">应随访</th><th class="num">实际随访</th><th class="num" style="min-width:150px">随访率</th><th class="num">失访</th><th class="num">失访率</th><th class="num">及时率</th>';
    var body = '<div class="table-wrap"><table class="data-table" style="min-width:' + (byUser ? 980 : 900) + 'px"><thead><tr>' + headCells + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="txt">' + esc(r.region) + '</td><td class="txt">' + esc(r.org || r.name) + '</td>' + (byUser ? '<td class="txt">' + esc(r.user || '—') + '</td>' : '') + '<td class="num">' + r.due + '</td><td class="num">' + r.contacted + '</td>' +
          '<td class="num">' + rateBar(r.followRate) + '</td><td class="num">' + r.lost + '</td>' +
          '<td class="num' + (r.lostRate != null && r.lostRate > 0.1 ? ' fa-danger' : '') + '">' + pct(r.lostRate) + '</td>' +
          '<td class="num">' + pct(r.timelyRate) + '</td></tr>';
      }).join('') +
      '<tr class="total"><td class="txt" colspan="' + (byUser ? 3 : 2) + '">合计</td><td class="num">' + tot.due + '</td><td class="num">' + tot.contacted + '</td>' +
      '<td class="num">' + pct(tot.followRate) + '</td><td class="num">' + tot.lost + '</td><td class="num">' + pct(tot.lostRate) + '</td><td class="num">' + pct(tot.timelyRate) + '</td></tr>' +
      '</tbody></table></div>';

    return filter +
      kpis +
      panel('随访率明细（' + (state.q.org !== '全部' ? '按随访员' : '按机构') + '）', '<span class="fa-note">数据范围：' + esc(qualityScopeLabel()) + '</span>', body, false);
  }

  /* ============================== Tab 3 疗效评估 ============================== */
  function effStats(patients) {
    var pool = patients.filter(function (p) { return p.treat !== '支持治疗'; });
    var cnt = { CR: 0, PR: 0, SD: 0, PD: 0, NE: 0 };
    pool.forEach(function (p) { if (cnt[p.effName] != null) cnt[p.effName]++; });
    var n = pool.length;
    var nEval = n - cnt.NE; // 可评价例数：RECIST 1.1 口径，NE（无法评价）不计入 ORR/DCR 分母
    var rate = function (k) { return nEval > 0 ? cnt[k] / nEval : null; };
    return {
      n: n, nEval: nEval, cnt: cnt,
      cr: rate('CR'), pr: rate('PR'), sd: rate('SD'),
      pd: rate('PD'), ne: n ? cnt.NE / n : null,
      orr: nEval > 0 ? (cnt.CR + cnt.PR) / nEval : null,
      dcr: nEval > 0 ? (cnt.CR + cnt.PR + cnt.SD) / nEval : null
    };
  }
  function renderEfficacy() {
    var f = { year: '全部', region: '全部', site: state.eff.site };
    var patients = filteredCohort(f);
    var st = effStats(patients);

    var filter = '<div class="fa-filter">' +
      '<div class="form-group"><label>癌种</label><select onchange="FA.set(\'eff.site\',this.value)">' +
      selOptions([['ALL', '全部癌种']].concat(SITES.map(function (s) { return [s.id, s.cn]; })), state.eff.site) + '</select></div>' +
      '<div class="fa-actions"><button class="btn btn-outline btn-sm" onclick="FA.exportEff()">导出表格</button></div></div>';

    var kpis = '<div class="fa-metrics">' +
      tipItem('评估例数', '接受抗肿瘤治疗（支持治疗除外）且有疗效评估记录的随访患者（含 NE 无法评价）', String(st.n)) +
      tipItem('可评价例数', '可评价例数 = 评估例数 − NE。行业通用口径：ORR / DCR 以可评价例数为分母', String(st.nEval)) +
      tipItem('ORR 客观缓解率', 'ORR =（CR + PR）÷ 可评价例数 × 100%，RECIST 1.1 最佳总体疗效（BOR）', pct(st.orr), 'accent') +
      tipItem('DCR 疾病控制率', 'DCR =（CR + PR + SD）÷ 可评价例数 × 100%', pct(st.dcr), 'good') +
      tipItem('CR 完全缓解', 'CR 率 = CR ÷ 可评价例数 × 100%', pct(st.cr)) +
      tipItem('PR 部分缓解', 'PR 率 = PR ÷ 可评价例数 × 100%', pct(st.pr)) +
      tipItem('SD 疾病稳定', 'SD 率 = SD ÷ 可评价例数 × 100%', pct(st.sd)) +
      tipItem('PD 疾病进展', 'PD 率 = PD ÷ 可评价例数 × 100%', pct(st.pd), st.pd != null && st.pd > 0.2 ? 'warn' : '') +
      '</div>';

    function effRowTable(rows) {
      return '<div class="table-wrap"><table class="data-table" style="min-width:880px"><thead><tr>' +
        '<th class="txt">分组</th><th class="num">评估</th><th class="num">可评价</th><th class="num">CR</th><th class="num">PR</th><th class="num">SD</th><th class="num">PD</th><th class="num">NE</th><th class="num" style="min-width:150px">ORR</th><th class="num">DCR</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td class="txt">' + esc(r.name) + '</td><td class="num">' + r.n + '</td><td class="num">' + r.nEval + '</td>' +
            '<td class="num">' + r.cnt.CR + '</td><td class="num">' + r.cnt.PR + '</td><td class="num">' + r.cnt.SD + '</td><td class="num">' + r.cnt.PD + '</td><td class="num">' + r.cnt.NE + '</td>' +
            '<td class="num">' + rateBar(r.orr) + '</td><td class="num">' + pct(r.dcr) + '</td></tr>';
        }).join('') +
        '<tr class="total"><td class="txt">合计</td><td class="num">' + st.n + '</td><td class="num">' + st.nEval + '</td>' +
        '<td class="num">' + st.cnt.CR + '</td><td class="num">' + st.cnt.PR + '</td><td class="num">' + st.cnt.SD + '</td><td class="num">' + st.cnt.PD + '</td><td class="num">' + st.cnt.NE + '</td>' +
        '<td class="num">' + pct(st.orr) + '</td><td class="num">' + pct(st.dcr) + '</td></tr>' +
        '</tbody></table></div>';
    }
    var byTreat = TREATS.map(function (t) {
      var s2 = effStats(patients.filter(function (p) { return p.treat === t; }));
      s2.name = t; return s2;
    });

    return filter +
      kpis +
      panel('疗效评估（按治疗方案）', '<span class="fa-note">当前范围：' + esc(state.eff.site === 'ALL' ? '全部癌种' : SITE_NAME[state.eff.site]) + '</span>', effRowTable(byTreat), false);
  }

  /* ============================== Tab 4 科研数据集 ============================== */
  var DS_FIELDS = [
    { k: 'pid', label: '登记编号', type: '文本', desc: '随访档案唯一编号（关联报告卡）', domain: 'JXFU+流水号' },
    { k: 'sex', label: '性别', type: '分类', desc: '男 / 女', domain: '男；女' },
    { k: 'age', label: '确诊年龄', type: '数值', desc: '诊断时年龄（岁）', domain: '28-85' },
    { k: 'siteName', label: '癌种', type: '分类', desc: 'ICD-10 部位归类癌种', domain: '肺/乳腺/胃/结直肠/肝' },
    { k: 'stageName', label: '临床分期', type: '分类', desc: 'AJCC 临床分期（补充字段）', domain: 'Ⅰ/Ⅱ/Ⅲ/Ⅳ期' },
    { k: 'lineName', label: '治疗线', type: '分类', desc: '全身治疗线数（补充字段）', domain: '一线/二线/三线及以上' },
    { k: 'treat', label: '治疗方式', type: '分类', desc: '主要抗肿瘤治疗方式', domain: '手术/化疗/放疗/靶向/免疫' },
    { k: 'diagDate', label: '确诊日期', type: '日期', desc: '病理/临床确诊日期', domain: '2019-01 ~ 2025-10' },
    { k: 'lastDate', label: '末次随访日期', type: '日期', desc: '末次有效随访或死亡日期', domain: '确诊日 ~ 随访截止' },
    { k: 'fu', label: '随访时长(月)', type: '数值', desc: '确诊至末次随访/死亡的月数', domain: '≥0' },
    { k: 'status', label: '生存结局', type: '分类', desc: '随访结局状态', domain: '存活/死亡/失访/迁出' },
    { k: 'effName', label: '疗效评估', type: '分类', desc: 'RECIST 1.1 疗效（补充字段）', domain: 'CR/PR/SD/PD/NE' }
  ];
  function datasetRows() {
    var keys = DS_FIELDS.filter(function (f) { return state.ds.fields[f.k]; }).map(function (f) { return f.k; });
    var rows = filteredCohort(state.ds.f);
    return { keys: keys, rows: rows, n: rows.length };
  }
  function dsOrgOptions() {
    var list = state.ds.f.region === '全部' ? ORGS_FA : ORGS_FA.filter(function (o) { return o.region === state.ds.f.region; });
    return [['全部', '全部机构']].concat(list.map(function (o) { return [o.name, o.name]; }));
  }
  function dsScopeLabel() {
    var f = state.ds.f;
    return (f.year === '全部' ? '全部年度' : f.year + ' 年') + ' · ' + (f.site === 'ALL' ? '全部癌种' : SITE_NAME[f.site]) + ' · ' + (f.stage === 'ALL' ? '全部分期' : STAGE_NAME[f.stage]) + ' · ' + (f.line === 'ALL' ? '全部治疗线' : LINE_NAME[f.line]) + ' · ' + (f.status === '全部' ? '全部结局' : f.status) + ' · ' + (f.region === '全部' ? '全部地区' : f.region) + ' · ' + (f.org === '全部' ? '全部机构' : f.org);
  }
  var DS_GROUPS = [
    { name: '基本信息', keys: ['pid', 'sex', 'age'] },
    { name: '诊断与治疗', keys: ['siteName', 'stageName', 'lineName', 'treat', 'diagDate'] },
    { name: '随访结局', keys: ['lastDate', 'fu', 'status', 'effName'] }
  ];
  function dsDictHtml() {
    return '<div class="table-wrap"><table class="data-table" style="min-width:640px"><thead><tr>' +
      '<th class="txt">字段</th><th class="txt">类型</th><th class="txt">说明</th><th class="txt">取值域</th></tr></thead><tbody>' +
      DS_FIELDS.map(function (f) {
        return '<tr><td class="txt">' + esc(f.label) + '</td><td class="txt">' + esc(f.type) + '</td><td class="txt">' + esc(f.desc) + '</td><td class="txt">' + esc(f.domain) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function renderDataset() {
    var ds = datasetRows();
    var hit = '<span class="fa-ds-hit">命中 <b>' + ds.n + '</b> 例</span>';
    var filter = '<div class="fa-filter">' +
      '<div class="form-group"><label>确诊年度</label><select onchange="FA.set(\'ds.f.year\',this.value)">' +
      selOptions([['全部', '全部年度']].concat(['2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026'].map(function (y) { return [y, y]; })), state.ds.f.year) + '</select></div>' +
      '<div class="form-group"><label>癌种</label><select onchange="FA.set(\'ds.f.site\',this.value)">' +
      selOptions([['ALL', '全部癌种']].concat(SITES.map(function (s) { return [s.id, s.cn]; })), state.ds.f.site) + '</select></div>' +
      '<div class="form-group"><label>分期</label><select onchange="FA.set(\'ds.f.stage\',this.value)">' +
      selOptions([['ALL', '全部分期']].concat(STAGES.map(function (s) { return [s.id, s.name]; })), state.ds.f.stage) + '</select></div>' +
      '<div class="form-group"><label>治疗线</label><select onchange="FA.set(\'ds.f.line\',this.value)">' +
      selOptions([['ALL', '全部治疗线']].concat(LINES.map(function (l) { return [l.id, l.name]; })), state.ds.f.line) + '</select></div>' +
      '<div class="form-group"><label>随访结局</label><select onchange="FA.set(\'ds.f.status\',this.value)">' +
      selOptions([['全部', '全部结局'], ['存活', '存活'], ['死亡', '死亡'], ['失访', '失访'], ['迁出', '迁出']], state.ds.f.status) + '</select></div>' +
      '<div class="form-group"><label>地区</label><select onchange="FA.set(\'ds.f.region\',this.value)">' +
      selOptions([['全部', '全部地区']].concat(REGIONS_FA.map(function (r) { return [r, r]; })), state.ds.f.region) + '</select></div>' +
      '<div class="form-group"><label>机构</label><select onchange="FA.set(\'ds.f.org\',this.value)">' +
      selOptions(dsOrgOptions(), state.ds.f.org) + '</select></div>' +
      '<div class="fa-actions"><button class="btn btn-ghost btn-sm" onclick="FA.set(\'ds.f.reset\',1)">重置队列</button>' +
      '<button class="btn btn-primary btn-sm" onclick="FA.refresh()">应用</button>' +
      '<button class="btn btn-outline btn-sm" onclick="FA.exportDataset()">导出 CSV</button></div></div>';

    var chipsHtml = DS_GROUPS.map(function (g) {
      var chips = g.keys.map(function (k) {
        var f = DS_FIELDS.filter(function (x) { return x.k === k; })[0];
        var on = !!state.ds.fields[k];
        return '<label class="fa-chip' + (on ? ' on' : '') + '"><input type="checkbox"' + (on ? ' checked' : '') + ' onchange="FA.setField(\'' + k + '\',this.checked)">' + esc(f.label) + '</label>';
      }).join('');
      return '<div class="fa-ds-group"><div class="fa-ds-gname">' + g.name +
        '<span class="fa-ds-gops"><a onclick="FA.dsGroup(\'' + g.name + '\',1)">全选</a><a onclick="FA.dsGroup(\'' + g.name + '\',0)">清空</a></span></div>' +
        '<div class="fa-chips">' + chips + '</div></div>';
    }).join('');

    var headCells = DS_FIELDS.filter(function (f) { return state.ds.fields[f.k]; });
    var preview = '<div class="table-wrap" style="max-height:360px;overflow:auto"><table class="data-table" style="min-width:' + (headCells.length * 96 + 80) + 'px"><thead><tr>' +
      headCells.map(function (f) { return '<th class="txt">' + esc(f.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      ds.rows.slice(0, 12).map(function (p) {
        return '<tr>' + headCells.map(function (f) {
          var v = p[f.k];
          if (f.k === 'fu') v = Number(v).toFixed(1);
          return '<td class="txt">' + esc(v) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';

    return panel('① 研究队列（取数范围）', '<span class="fa-note">' + esc(dsScopeLabel()) + '</span>' + hit, filter, false) +
      panel('② 导出字段（变量选择）', '<button class="btn btn-ghost btn-sm" onclick="FA.dsDict()">字段说明</button>', chipsHtml, true) +
      panel('③ 数据预览（前 12 例）', '<span class="fa-note">随访截止 ' + CUTOFF + '</span>', preview, true);
  }

  /* ============================== Tab 5 分析报告 ============================== */
  function buildReportData(year, siteId) {
    var f = { year: year, region: '全部', site: siteId };
    var patients = filteredCohort(f).filter(function (p) { return p.status !== '迁出'; });
    var q = qualityTotals(qualityRows(patients, false)); // 报告口径固定按机构汇总，不受随访质量页筛选残留影响
    // 观察窗：取不超过「入组病例最长随访」的最大标准时点（1/3/5 年），避免在非标准时点上做不稳定估计
    var maxObs = patients.reduce(function (m, p) { return Math.max(m, p.fu); }, 0);
    var maxM = maxObs >= 60 ? 60 : maxObs >= 36 ? 36 : maxObs >= 12 ? 12 : Math.max(1, Math.floor(maxObs));
    var horizonLabel = maxM >= 60 ? '5 年' : maxM >= 36 ? '3 年' : maxM >= 12 ? '1 年' : maxM + ' 个月';
    var horizonFull = maxM >= 60;
    var bySite = SITES.map(function (sd) {
      var ps = patients.filter(function (p) { return p.siteId === sd.id; });
      var pts = kmOf(ps, maxM);
      return { name: sd.cn, n: ps.length, median: medianSurv(pts), rate5: survAt(pts, maxM), ciLo: Math.max(0, survAt(pts, maxM) - 1.96 * seAt(pts, maxM)), ciHi: Math.min(1, survAt(pts, maxM) + 1.96 * seAt(pts, maxM)) };
    }).filter(function (x) { return x.n > 0; });
    var medianAll = medianSurv(kmOf(patients, maxM));
    var medEdge = medianAll != null && medianAll > maxM * 0.9;

    var conclusion = [];
    if (q.followRate == null) conclusion.push('当前筛选范围暂无满足「应随访」条件的患者，请扩大年度/癌种范围。');
    else {
      conclusion.push('随访率 ' + pct(q.followRate) + (q.followRate >= 0.9 ? '，达到≥90%的质控优良水平。' : q.followRate >= 0.8 ? '，处于80%~90%基本达标区间，建议持续加强主动随访。' : '，低于80%质控线，建议结合失访追踪任务开展专项找回。'));
      if (q.lostRate != null && q.lostRate > 0.1) conclusion.push('失访率 ' + pct(q.lostRate) + ' 超过 10% 警戒线，将直接影响生存估计的代表性，建议启动「失访追踪」并与死因监测数据比对补全。');
      conclusion.push('全组中位生存期' + (medianAll == null ? '在 ' + horizonLabel + '观察期内未达到，提示总体预后较好或观察时间不足。' : '为 ' + medianAll.toFixed(1) + ' 个月' + (medEdge ? '（已接近 ' + horizonLabel + '观察窗上限，该估计稳定性有限，建议延长随访后复核）。' : '。')));
      conclusion.push('本报告数据可直接导出为科研数据集（见「科研数据集」页签），支持按癌种/分期/治疗线进一步分层分析。');    }
    return {
      year: year, siteId: siteId, siteName: siteId === 'ALL' ? '全部癌种' : SITE_NAME[siteId],
      q: q, bySite: bySite, medianAll: medianAll, medEdge: medEdge,
      maxObs: maxObs, maxM: maxM, horizonLabel: horizonLabel, horizonFull: horizonFull,
      n: patients.length, conclusion: conclusion
    };
  }
  function reportHtml(rep, rec) {
    var h = '<div class="fa-report">' +
      '<h1>随访质量与生存分析报告</h1>' +
      '<div class="r-meta">报告编号：' + esc(rec.rid) + ' ｜ 生成时间：' + esc(rec.time) + ' ｜ 数据范围：' + esc(rec.year) + ' 年 · ' + esc(rep.siteName) + ' ｜ 随访截止：' + CUTOFF + '</div>' +
      '<h2>一、随访质量指标</h2>' +
      '<table><tr><th>指标</th><th>数值</th><th>口径</th></tr>' +
      '<tr><td>随访档案例数</td><td>' + rep.n + '</td><td>筛选范围内在册随访档案</td></tr>' +
      '<tr><td>应随访人数</td><td>' + rep.q.due + '</td><td>确诊满1年且截止在册（不含死亡与迁出）</td></tr>' +
      '<tr><td>实际随访人数</td><td>' + rep.q.contacted + '</td><td>截止前12个月内完成随访</td></tr>' +
      '<tr><td><b>随访率</b></td><td><b>' + pct(rep.q.followRate) + '</b></td><td>实际随访 ÷ 应随访</td></tr>' +
      '<tr><td>失访率</td><td>' + pct(rep.q.lostRate) + '</td><td>失访 ÷ 应随访</td></tr>' +
      '<tr><td>及时随访率</td><td>' + pct(rep.q.timelyRate) + '</td><td>末次随访距截止≤癌种周期+2个月</td></tr>' +
      '</table>' +
      '<h2>二、生存分析（中位生存期）</h2>' +
      '<div class="r-note">观察窗：' + esc(rep.horizonLabel) + '（入组病例最长随访 ' + rep.maxObs.toFixed(1) + ' 个月' + (rep.horizonFull ? '' : '，不足 5 年，生存率按实际观察窗计算，不外推') + '）；中位生存期「未达到」表示观察期内生存概率未降至 50%。</div>' +
      '<table><tr><th>癌种</th><th>例数</th><th>中位生存期(月)</th><th>' + (rep.horizonFull ? '5年' : rep.horizonLabel) + '观察生存率</th><th>95%CI</th></tr>' +
      rep.bySite.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + r.n + '</td><td>' + (r.median == null ? '未达到' : r.median.toFixed(1)) + '</td><td>' + pct(r.rate5) + '</td><td>' + pct(r.ciLo) + ' ~ ' + pct(r.ciHi) + '</td></tr>';
      }).join('') +
      '<tr><td><b>全组</b></td><td><b>' + rep.n + '</b></td><td><b>' + (rep.medianAll == null ? '未达到' : rep.medianAll.toFixed(1)) + '</b></td><td colspan="2">按癌种分层详见上表</td></tr>' +
      '</table>' +
      '<h2>三、结论与建议</h2><ul>' +
      rep.conclusion.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' +
      '<div class="r-foot">本报告由「随访结局管理 ▸ 随访分析」模块基于随访档案自动生成，供登记质控与科研参考。</div></div>';
    return h;
  }
  function renderReport() {
    var filter = '<div class="fa-filter">' +
      '<div class="form-group"><label>统计年度</label><select onchange="FA.set(\'rep.year\',this.value)">' +
      selOptions([['2024', '2024'], ['2025', '2025'], ['2026', '2026'], ['全部', '全部年度']], state.rep.year) + '</select></div>' +
      '<div class="form-group"><label>癌种范围</label><select onchange="FA.set(\'rep.site\',this.value)">' +
      selOptions([['ALL', '全部癌种']].concat(SITES.map(function (s) { return [s.id, s.cn]; })), state.rep.site) + '</select></div>' +
      '<div class="fa-actions"><button class="btn btn-primary btn-sm" onclick="FA.genReport()">生成分析报告</button></div></div>';

    var list = '<div class="table-wrap"><table class="data-table" style="min-width:780px"><thead><tr>' +
      '<th class="txt">报告编号</th><th class="txt">生成时间</th><th class="txt">数据范围</th><th class="num">随访率</th><th class="num">中位生存期</th><th class="txt" style="width:210px">操作</th></tr></thead><tbody>' +
      (state.store.reports.length ? state.store.reports.map(function (r) {
        return '<tr><td class="txt">' + esc(r.rid) + '</td><td class="txt">' + esc(r.time) + '</td><td class="txt">' + esc(r.year) + ' 年 · ' + esc(r.siteName) + '</td>' +
          '<td class="num">' + pct(r.kpi.followRate) + '</td>' +
          '<td class="num">' + (r.kpi.medianAll == null ? '未达到' : r.kpi.medianAll.toFixed(1) + '月') + '</td>' +
          '<td class="txt"><a href="javascript:void(0)" onclick="FA.viewReport(\'' + r.rid + '\')">预览</a>&nbsp;&nbsp;' +
          '<a href="javascript:void(0)" onclick="FA.exportReportPdf(\'' + r.rid + '\')">导出PDF</a>&nbsp;&nbsp;' +
          '<a href="javascript:void(0)" onclick="FA.exportReportCsv(\'' + r.rid + '\')">导出表格</a>&nbsp;&nbsp;' +
          '<a href="javascript:void(0)" class="fa-danger" onclick="FA.delReport(\'' + r.rid + '\')">删除</a></td></tr>';
      }).join('') : '<tr><td class="txt" colspan="6" style="color:#86909c;text-align:center;padding:18px 0">暂无报告。选择统计年度与癌种范围后点击「生成分析报告」，将自动汇总随访质量与生存分析结果并生成报告文档，可导出 PDF 或表格。</td></tr>') +
      '</tbody></table></div>';

    var outline = '<div class="fa-report-outline">' +
      '<div class="fa-ro-item"><b>① 随访质量指标</b><span>随访率 / 失访率 / 及时率，含完整统计口径说明</span></div>' +
      '<div class="fa-ro-item"><b>② 生存分析</b><span>各癌种中位生存期、观察期生存率（Kaplan-Meier + 95%CI，含观察窗说明）</span></div>' +
      '<div class="fa-ro-item"><b>③ 结论与建议</b><span>按质控阈值（随访率 90% 预警 / 80% 不合格、失访率 10%）自动判定并给出改进建议</span></div>' +
      '</div>';
    return filter +
      panel('报告生成', '<span class="fa-note">范围：' + esc(state.rep.year) + ' 年 · ' + esc(state.rep.site === 'ALL' ? '全部癌种' : SITE_NAME[state.rep.site]) + '</span>', outline, true) +
      panel('报告列表', '<span class="fa-note">共 ' + state.store.reports.length + ' 份</span>', list, false);
  }

  /* ============================== 交互方法 ============================== */
  function refreshPage() { renderFa(); }
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'fa-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2200);
  }
  function downloadCsv(name, rows) {
    var csv = '\ufeff' + rows.map(function (r) {
      return r.map(function (c) {
        c = c == null ? '' : String(c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  }
  function printHtml(title, inner) {
    var f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open();
    d.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' +
      'body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#1f2329;padding:28px 34px;font-size:12px}' +
      '.fa-report h1{font-size:18px;text-align:center;margin:4px 0 2px;letter-spacing:.04em}' +
      '.fa-report .r-meta{text-align:center;color:#666;font-size:11px;margin-bottom:14px}' +
      '.fa-report h2{font-size:14px;margin:16px 0 8px;padding-left:8px;border-left:3px solid #165dff}' +
      '.fa-report .r-note{font-size:11px;color:#555;background:#f5f5f5;border-left:2px solid #ccc;padding:5px 9px;margin:4px 0 6px}' +
      '.fa-report table{width:100%;border-collapse:collapse;font-size:11px;margin:6px 0}' +
      '.fa-report table th,.fa-report table td{border:1px solid #999;padding:5px 9px;text-align:left}' +
      '.fa-report table th{background:#f0f0f0;font-weight:600}' +
      '.fa-report ul{margin:6px 0;padding-left:18px;line-height:1.8}' +
      '.fa-report li{margin:4px 0}' +
      '.fa-report .r-foot{margin-top:18px;padding-top:10px;border-top:1px solid #bbb;color:#666;font-size:11px;text-align:center}' +
      '@page{margin:14mm}' + '</style></head><body>' + inner + '</body></html>');
    d.close();
    setTimeout(function () {
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* 打印被拦截时静默 */ }
      setTimeout(function () { f.remove(); }, 1500);
    }, 300);
  }
  function showModal(title, bodyHtml, footHtml) {
    var wrap = document.getElementById('faModalWrap');
    if (!wrap) return;
    wrap.innerHTML = '<div class="fa-modal-mask" onclick="if(event.target===this)FA.closeModal()">' +
      '<div class="fa-modal"><div class="fa-modal-h"><span>' + esc(title) + '</span>' +
      '<button class="btn btn-ghost btn-sm" onclick="FA.closeModal()">关闭 ✕</button></div>' +
      '<div class="fa-modal-b">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="fa-modal-f">' + footHtml + '</div>' : '') + '</div></div>';
  }
  function closeModal() {
    var wrap = document.getElementById('faModalWrap');
    if (wrap) wrap.innerHTML = '';
  }

  var FA = {
    /* 导航与状态 */
    tab: function (t) { state.tab = t; refreshPage(); },
    set: function (key, v) {
      if (key === 'q.reset') { state.q = { year: '全部', site: 'ALL', stage: 'ALL', line: 'ALL', region: '全部', org: '全部' }; refreshPage(); return; }
      if (key === 'ds.f.reset') { state.ds.f = { year: '全部', site: 'ALL', stage: 'ALL', line: 'ALL', status: '全部', region: '全部', org: '全部' }; refreshPage(); return; }
      var parts = key.split('.');
      if (parts.length === 3) {
        if (!state[parts[0]][parts[1]] || typeof state[parts[0]][parts[1]] !== 'object') state[parts[0]][parts[1]] = {};
        state[parts[0]][parts[1]][parts[2]] = v;
      } else if (parts.length === 2) state[parts[0]][parts[1]] = v;
      else state[key] = v;
      if (key === 'q.region' && state.q.org !== '全部') state.q.org = '全部'; // 地区切换后机构联动归位
      if (key === 'ds.f.region' && state.ds.f.org !== '全部') state.ds.f.org = '全部';
      refreshPage();
    },
    dsGroup: function (gname, on) {
      var g = DS_GROUPS.filter(function (x) { return x.name === gname; })[0];
      if (!g) return;
      g.keys.forEach(function (k) { state.ds.fields[k] = on ? 1 : 0; });
      if (!DS_FIELDS.some(function (f) { return state.ds.fields[f.k]; })) state.ds.fields[g.keys[0]] = 1; // 至少保留一个字段
      refreshPage();
    },
    dsDict: function () { showModal('字段说明（变量字典）', dsDictHtml()); },
    setField: function (k, on) {
      state.ds.fields[k] = on ? 1 : 0;
      if (!DS_FIELDS.some(function (f) { return state.ds.fields[f.k]; })) state.ds.fields[k] = 1; // 至少保留一个字段
      refreshPage();
    },
    refresh: function () { refreshPage(); },

    /* 导出 */
    exportQuality: function () {
      var rows = qualityRows(filteredCohort(state.q));
      var out = [['地区', '机构', '随访员', '应随访', '实际随访', '随访率(%)', '失访', '失访率(%)', '及时率(%)']];
      rows.forEach(function (r) {
        out.push([r.region, r.org || r.name, r.user || '—', r.due, r.contacted, r.followRate == null ? '' : (r.followRate * 100).toFixed(1), r.lost, r.lostRate == null ? '' : (r.lostRate * 100).toFixed(1), r.timelyRate == null ? '' : (r.timelyRate * 100).toFixed(1)]);
      });
      downloadCsv('随访率明细_' + CUTOFF + '.csv', out);
      toast('随访率明细已导出（当前筛选：' + qualityScopeLabel() + '）');
    },
    exportEff: function () {
      var f = { year: '全部', region: '全部', site: state.eff.site };
      var patients = filteredCohort(f);
      var st = effStats(patients);
      var out = [['治疗方案', '评估例数', '可评价例数', 'CR', 'PR', 'SD', 'PD', 'NE', 'ORR(%)', 'DCR(%)']];
      var pushRow = function (name, r) {
        out.push([name, r.n, r.nEval, r.cnt.CR, r.cnt.PR, r.cnt.SD, r.cnt.PD, r.cnt.NE,
          r.orr == null ? '' : (r.orr * 100).toFixed(1), r.dcr == null ? '' : (r.dcr * 100).toFixed(1)]);
      };
      pushRow('全部方案（总体）', st);
      TREATS.forEach(function (t) {
        pushRow(t, effStats(patients.filter(function (p) { return p.treat === t; })));
      });
      downloadCsv('疗效评估_RECIST.csv', out);
      toast('疗效评估表已导出');
    },
    exportDataset: function () {
      var ds = datasetRows();
      if (!ds.keys.length) { toast('请至少选择一个字段'); return; }
      if (!ds.n) { toast('当前队列未命中任何病例，请调整取数范围'); return; }
      var labels = DS_FIELDS.filter(function (f) { return state.ds.fields[f.k]; }).map(function (f) { return f.label; });
      var out = [labels];
      ds.rows.forEach(function (p) {
        out.push(ds.keys.map(function (k) {
          var v = p[k];
          return k === 'fu' ? Number(v).toFixed(1) : v;
        }));
      });
      downloadCsv('随访科研数据集_命中' + ds.n + '例_' + CUTOFF + '.csv', out);
      toast('已导出 ' + ds.n + ' 例 × ' + ds.keys.length + ' 字段（队列：' + dsScopeLabel() + '）');
    },

    /* 报告 */
    genReport: function () {
      var rep = buildReportData(state.rep.year, state.rep.site);
      state.reportSeq += 1;
      var rec = {
        rid: 'FAR-' + Date.now() + '-' + (state.reportSeq % 1000), seq: state.reportSeq, time: nowStr(),
        year: state.rep.year, siteId: state.rep.site, siteName: rep.siteName,
        kpi: { followRate: rep.q.followRate, lostRate: rep.q.lostRate, due: rep.q.due, contacted: rep.q.contacted, medianAll: rep.medianAll, n: rep.n },
        rep: rep
      };
      state.store.reports.unshift(rec);
      if (state.store.reports.length > 30) state.store.reports.length = 30;
      saveStore();
      toast('分析报告已生成（' + rec.rid + '）');
      refreshPage();
      FA.viewReport(rec.rid);
    },
    findReport: function (rid) { return state.store.reports.filter(function (r) { return r.rid === rid; })[0]; },
    viewReport: function (rid) {
      var rec = FA.findReport(rid);
      if (!rec) return;
      var html = reportHtml(rec.rep, rec);
      showModal('分析报告 · ' + rec.rid, html,
        '<button class="btn btn-ghost btn-sm" onclick="FA.closeModal()">关闭</button>' +
        '<button class="btn btn-outline btn-sm" onclick="FA.exportReportCsv(\'' + rec.rid + '\')">导出表格</button>' +
        '<button class="btn btn-primary btn-sm" onclick="FA.exportReportPdf(\'' + rec.rid + '\')">导出 PDF</button>');
    },
    exportReportPdf: function (rid) {
      var rec = FA.findReport(rid);
      if (!rec) return;
      printHtml('随访质量与生存分析报告_' + rec.rid, reportHtml(rec.rep, rec));
      toast('已调起打印，选择「另存为 PDF」即可导出');
    },
    exportReportCsv: function (rid) {
      var rec = FA.findReport(rid);
      if (!rec) return;
      var rep = rec.rep;
      var out = [['随访质量与生存分析报告', rec.rid], ['生成时间', rec.time], ['数据范围', rec.year + ' 年 · ' + rep.siteName], ['随访截止', CUTOFF], [],
      ['一、随访质量指标'], ['指标', '数值'],
      ['随访档案例数', rep.n], ['应随访人数', rep.q.due], ['实际随访人数', rep.q.contacted],
      ['随访率(%)', rep.q.followRate == null ? '' : (rep.q.followRate * 100).toFixed(1)],
      ['失访率(%)', rep.q.lostRate == null ? '' : (rep.q.lostRate * 100).toFixed(1)],
      ['及时随访率(%)', rep.q.timelyRate == null ? '' : (rep.q.timelyRate * 100).toFixed(1)], [],
      ['二、生存分析（Kaplan-Meier）'], ['观察窗', rep.horizonLabel + '（最长随访 ' + rep.maxObs.toFixed(1) + ' 个月' + (rep.horizonFull ? '' : '，不足5年按实际观察窗计算') + '）'], ['癌种', '例数', '中位生存期(月)', (rep.horizonFull ? '5年' : rep.horizonLabel) + '观察生存率(%)', '95%CI下限(%)', '95%CI上限(%)']];
      rep.bySite.forEach(function (r) {
        out.push([r.name, r.n, r.median == null ? '未达到' : r.median.toFixed(1), (r.rate5 * 100).toFixed(1), (r.ciLo * 100).toFixed(1), (r.ciHi * 100).toFixed(1)]);
      });
      out.push(['全组', rep.n, rep.medianAll == null ? '未达到' : rep.medianAll.toFixed(1), '', '', '']);
      out.push([]); out.push(['三、结论与建议']);
      rep.conclusion.forEach(function (c) { out.push([c]); });
      downloadCsv('随访分析报告_' + rec.rid + '.csv', out);
      toast('报告表格已导出');
    },
    delReport: function (rid) {
      state.store.reports = state.store.reports.filter(function (r) { return r.rid !== rid; });
      saveStore();
      toast('报告已删除');
      refreshPage();
    },
    closeModal: closeModal,
    _state: state
  };
  window.FA = FA;

  /* ============================ 路由挂载 ============================ */
  /* followup-analysis 不在左侧导航：菜单高亮/面包屑由 app.html navigateTo 专属分支
     落在「术后随访」（setActiveMenu('postop-followup') + updateBreadcrumb(…,'随访分析')），
     这里只负责页面本体渲染。入口：术后随访页工具栏「随访分析」按钮。 */
  var _faOrigPage = window.renderPage;
  window.renderPage = function (id) {
    if (id === 'followup-analysis') { renderFa(); return; }
    return _faOrigPage.apply(this, arguments);
  };
})();
