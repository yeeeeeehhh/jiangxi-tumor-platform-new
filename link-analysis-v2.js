/* link-analysis-v2.js — 死亡与发病对照分析工作台（V2）
 *
 * 定位
 *   围绕一次「分析任务」：圈定死亡与发病数据，按年度/季度计算死亡数、发病数、
 *   病死率，形成结果、审核并导出报告。
 *   「关联」= 两类数据的群体对照分析，不做患者级一对一配对。
 *
 * 页面结构（两个视图 + 一个弹窗）
 *   任务列表页：所有已生成任务一览（查询 / 状态筛选 / 新建分析任务）
 *   任务详情页：列表点「查看」进入，即一份对照分析报告（审核 / 导出 / 报告 / 编辑 / 删除）
 *   新建/编辑：弹窗表单，保存即计算
 *
 * 业务主线（最小闭环）
 *   新建分析任务 → 自动计算 → 任务列表 → 查看结果 → 审核确认 → 导出 / 综合报告
 *
 * 口径（系统内置）
 *   死亡数 = 统计时间内死于肿瘤的死亡记录数（按死亡日期纳入）
 *   发病数 = 统计时间内的发病报告卡数（按确诊日期纳入）
 *   病死率 = 死亡数 ÷ 发病数 × 100%
 *
 * 数据来源
 *   宿主 deathCausePool / reportCardListData（只读）
 *   + 本页演示数据补充（2022-2026 × 10 癌种 × 9 地区，保证任意筛选组合都有数据，
 *     仅在计算时并入，不写入宿主全局池，不影响其他页面）
 *   任务存储 localStorage 'jx.link-analysis-v2.v2'
 */
(function () {
  'use strict';
  if (window.__LINK_ANALYSIS_V2__) return;
  window.__LINK_ANALYSIS_V2__ = true;

  var PAGE_ID = 'link-analysis-v2';
  var KEY = 'jx.link-analysis-v2.v5';
  var BUILD = '20261120y';

  /* ==================== 工具 ==================== */
  function $(id) { return document.getElementById(id); }
  var ESCMAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESCMAP[c]; }); }
  function pct(v) {
    var n = Number(v);
    if (v == null || !isFinite(n)) return '—';
    return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '') + '%';
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { n = String(n); while (n.length < 3) n = '0' + n; return n; }
  function pad4(n) { n = String(n); while (n.length < 4) n = '0' + n; return n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function dateStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }
  function inRange(s, f, t) {
    s = String(s || '');
    return s.length >= 10 && (!f || s >= f) && (!t || s <= t);
  }
  function toastMsg(msg, type) {
    if (typeof window.toast === 'function') window.toast(msg, type || 'success');
  }
  function confirmBox(title, text, onOk) {
    if (typeof window.showConfirm === 'function') { window.showConfirm(title, text, onOk); return; }
    if (window.confirm(text)) onOk();
  }
  function ageOf(birth, atDate) {
    if (!birth) return null;
    var b = new Date(birth + 'T00:00:00');
    var d = atDate ? new Date(atDate + 'T00:00:00') : new Date();
    if (isNaN(b.getTime()) || isNaN(d.getTime())) return null;
    var a = d.getFullYear() - b.getFullYear();
    var m = d.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && d.getDate() < b.getDate())) a--;
    return a >= 0 && a < 130 ? a : null;
  }
  function ageGroupOf(age) {
    if (age == null) return '未知';
    if (age < 15) return '0-14 岁';
    if (age < 45) return '15-44 岁';
    if (age < 65) return '45-64 岁';
    return '65 岁及以上';
  }
  /** ICD 前 3 位：C34.9 与 C34.1 归为同一肿瘤大类 */
  function icd3(code) { return String(code || '').trim().slice(0, 3).toUpperCase(); }
  function icd3Name(code3) {
    function in_(a, b) { return code3 >= a && code3 <= b; }
    if (in_('C00', 'C14')) return '口腔和咽喉癌';
    if (code3 === 'C15') return '食管癌';
    if (code3 === 'C16') return '胃癌';
    if (code3 === 'C17') return '小肠肿瘤';
    if (in_('C18', 'C21')) return '结直肠癌';
    if (code3 === 'C22') return '肝癌';
    if (in_('C23', 'C24')) return '胆囊胆管癌';
    if (code3 === 'C25') return '胰腺癌';
    if (in_('C30', 'C31')) return '鼻腔鼻窦肿瘤';
    if (code3 === 'C32') return '喉癌';
    if (in_('C33', 'C34')) return '肺癌';
    if (in_('C37', 'C39')) return '胸腔内器官肿瘤';
    if (in_('C40', 'C41')) return '骨肿瘤';
    if (code3 === 'C43') return '皮肤黑色素瘤';
    if (code3 === 'C44') return '皮肤其他肿瘤';
    if (code3 === 'C45') return '间皮瘤';
    if (in_('C46', 'C49')) return '软组织肿瘤';
    if (code3 === 'C50') return '乳腺癌';
    if (in_('C51', 'C52')) return '外阴阴道肿瘤';
    if (code3 === 'C53') return '宫颈癌';
    if (in_('C54', 'C55')) return '子宫体癌';
    if (code3 === 'C56') return '卵巢癌';
    if (in_('C57', 'C58')) return '其他女性生殖肿瘤';
    if (code3 === 'C60') return '阴茎癌';
    if (in_('C61', 'C63')) return '前列腺及其他男性生殖肿瘤';
    if (in_('C64', 'C66')) return '肾及上尿路肿瘤';
    if (code3 === 'C67') return '膀胱癌';
    if (in_('C68', 'C69')) return '泌尿器官及眼肿瘤';
    if (in_('C70', 'C72')) return '脑及中枢神经系统肿瘤';
    if (code3 === 'C73') return '甲状腺癌';
    if (in_('C74', 'C75')) return '肾上腺及其他内分泌肿瘤';
    if (in_('C76', 'C80')) return '部位不明或继发肿瘤';
    if (in_('C81', 'C96')) return '淋巴瘤及白血病';
    if (code3 === 'C97') return '独立多部位肿瘤';
    return code3 || '其他';
  }
  function cancerOfDeath(d) {
    var i3 = icd3(d.causeIcd);
    if (i3 && i3.charAt(0) === 'C') return icd3Name(i3);
    return i3 || '其他';
  }
  function cancerOfCard(c) {
    var i3 = icd3(c.icd10);
    if (i3 && i3.charAt(0) === 'C') return icd3Name(i3);
    return c.site || i3 || '其他';
  }
  function deathScopeText(t) { return t.deathScope === 'matched' ? '死于所报癌种' : '全部肿瘤死亡'; }
  function timeScopeText(t) {
    if (t.timeScope === 'onset') return '按发病时间（登记队列）';
    if (t.timeScope === 'report') return '按上报时间';
    return '按死亡时间';
  }
  /** 上报日期：优先取上报/录入时间，缺省回退临床事件日期，统一归一为 YYYY-MM-DD */
  function reportDateOf(rec, kind) {
    var ev = kind === 'death' ? rec.deathDate : rec.diagnosisDate;
    var raw = kind === 'death'
      ? (rec.reportDate || rec.importTime || ev)
      : (rec.reportDate || rec.uploadDate || ev);
    var s = String(raw || '').replace(/[\/\.]/g, '-');
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    return m ? m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]) : '';
  }
  /** 统计时间锚点：按上报时间口径取上报日期，其余口径取临床事件日期 */
  function timeAnchor(rec, kind, timeScope) {
    if (timeScope === 'report') return reportDateOf(rec, kind);
    return String((kind === 'death' ? rec.deathDate : rec.diagnosisDate) || '');
  }
  /** 统计时间向趋势周期对齐：起点吸附到年度/季度/月度首日，终点吸附到对应末日 */
  function snapStart(dateStr, period) {
    var s = String(dateStr || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var y = s.slice(0, 4), m = parseInt(s.slice(5, 7), 10);
    if (period === 'quarter') return y + '-' + pad2(Math.floor((m - 1) / 3) * 3 + 1) + '-01';
    if (period === 'month') return y + '-' + pad2(m) + '-01';
    return y + '-01-01';
  }
  function snapEnd(dateStr, period) {
    var s = String(dateStr || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var y = parseInt(s.slice(0, 4), 10), m = parseInt(s.slice(5, 7), 10);
    if (period === 'quarter') {
      var lastM = Math.floor((m - 1) / 3) * 3 + 3;
      return y + '-' + pad2(lastM) + '-' + pad2(new Date(y, lastM, 0).getDate());
    }
    if (period === 'month') return y + '-' + pad2(m) + '-' + pad2(new Date(y, m, 0).getDate());
    return y + '-12-31';
  }
  /** 趋势粒度随统计时间跨度自动判定：>480 天按年，>100 天按季，否则按月 */
  function inferPeriod(f, to) {
    var d1 = new Date(f + 'T00:00:00'), d2 = new Date(to + 'T00:00:00');
    var days = (d2 - d1) / 86400000;
    if (!isFinite(days)) return 'year';
    if (days > 480) return 'year';
    if (days > 100) return 'quarter';
    return 'month';
  }
  /** 地区显示：市级值显示为「XX市（全市）」 */
  function fmtRegion(v) {
    var s = String(v || '');
    return s.charAt(s.length - 1) === '市' ? s + '（全市）' : s;
  }
  function cancerText(t) {
    return (t.cancerVals && t.cancerVals.length) ? t.cancerVals.join('、') : '全部癌种';
  }
  function regionText(t) {
    return (t.regionVals && t.regionVals.length) ? t.regionVals.map(fmtRegion).join('、') : '全部地区';
  }

  /* ==================== 演示数据补充 ====================
   * 覆盖 2022-2026 × 10 癌种 × 9 地区 × 两性 × 各年龄组：
   * 无论新建任务时选什么癌种、地区、年份范围，都能算出非空结果。
   * 仅在 loadDeaths/loadCards 时并入，不污染宿主全局数据池。 */
  var DEMO_CANCERS = [
    ['食管癌', 'C15.9', '食管'], ['胃癌', 'C16.9', '胃'], ['结直肠癌', 'C18.9', '结肠'],
    ['肝癌', 'C22.9', '肝'], ['胰腺癌', 'C25.9', '胰腺'], ['肺癌', 'C34.9', '肺'],
    ['乳腺癌', 'C50.9', '乳房'], ['宫颈癌', 'C53.9', '宫颈'],
    ['前列腺癌', 'C61.9', '前列腺'], ['甲状腺癌', 'C73.9', '甲状腺'],
  ];
  var DEMO_REGIONS = ['南昌市东湖区', '南昌市西湖区', '南昌市青云谱区', '南昌市青山湖区', '南昌市红谷滩区', '南昌市南昌县', '南昌市进贤县', '南昌市安义县', '赣州市章贡区'];
  var DEMO_YEARS = [2022, 2023, 2024, 2025, 2026];
  var DEMO_NAMES = ['陈建国', '刘志强', '王芳', '李秀英', '张敏', '周涛', '吴丽', '郑强', '孙艳', '钱进',
    '许丹', '何军', '宋梅', '马超', '朱琳', '胡兵', '林霞', '高翔', '黄蕾', '徐刚',
    '罗静', '梁波', '宋佳', '唐雪', '韩磊', '冯媛', '曹阳', '彭飞', '程琳', '杜鹃'];
  function demoSex(cancerName, i) {
    if (cancerName === '乳腺癌' || cancerName === '宫颈癌') return '女';
    if (cancerName === '前列腺癌') return '男';
    return i % 2 === 0 ? '男' : '女';
  }
  function demoIdNo(k, birth) {
    return '3601' + pad2((k % 12) + 1) + String(birth).replace(/-/g, '') + pad4(1000 + (k * 37) % 8900);
  }
  /* 演示数据构成（每个 年份×癌种）：
     死亡×2（其一「登记后死于该癌」：同人同癌种发病卡，确诊早于死亡一年；其二无对应发病卡）
     + 独立发病卡×2（该患者无死亡记录）。
     保证「全部肿瘤死亡」与「死于所报癌种」两种口径下，任意癌种/地区/年份组合都有数据。 */
  var DEMO_DEATHS = [], DEMO_CARDS = [];
  (function () {
    var kd = 0, km = 0, ks = 0;
    DEMO_YEARS.forEach(function (y, yi) {
      DEMO_CANCERS.forEach(function (cc, ci) {
        for (var s = 0; s < 2; s++) {
          kd++;
          var sex = demoSex(cc[0], kd);
          var region = DEMO_REGIONS[(ci + yi * 3 + s * 5) % DEMO_REGIONS.length];
          var age = 36 + ((kd * 13) % 46);
          var birth = (y - age) + '-' + pad2((kd % 12) + 1) + '-' + pad2((kd * 7 % 27) + 1);
          var idNo = demoIdNo(kd + 500, birth);
          var month = ((ci + s + yi) % 4) * 3 + (kd % 3) + 1;
          var day = 3 + (kd * 11) % 25;
          DEMO_DEATHS.push({
            mid: 'DC-D' + pad3(kd), name: DEMO_NAMES[kd % DEMO_NAMES.length], idNo: idNo,
            sex: sex, birth: birth, region: region,
            deathDate: y + '-' + pad2(month) + '-' + pad2(day),
            cause: '肿瘤', causeIcd: cc[1], place: '医院',
            diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配', validation: '通过',
            linkedCardId: '', importTime: y + '-' + pad2(month) + '-' + pad2(day) + ' 10:00', unit: '疾控演示数据',
            doctor: '演示', sourceType: '死因上传', fileName: 'demo.csv', rowNo: kd, voided: false,
          });
          if (s === 0) {
            /* 「死于所报癌种」：同一人、同一癌种的发病卡，确诊早于同年的死亡日期，
               使该死亡可被归入同年登记的发病队列 */
            km++;
            var dMonth = month, dDay = 1 + (kd % 2);
            DEMO_CARDS.push({
              id: 'JX-' + y + '-0009' + pad3(km), name: DEMO_NAMES[kd % DEMO_NAMES.length],
              idNo: idNo, sex: sex, birth: birth,
              site: cc[2], pathology: km % 2 ? '腺癌' : '鳞状细胞癌', icd10: cc[1],
              diagnosisDate: y + '-' + pad2(dMonth) + '-' + pad2(dDay),
              reportUnit: '演示医院', sourceType: '门诊', uploadDate: y + '-' + pad2(dMonth) + '-' + pad2(dDay),
              region: region,
              cardType: '<span class="badge badge-info">原始卡</span>',
              checkStatus: '<span class="badge badge-success">通过</span>',
              auditStatus: '<span class="badge badge-muted">未核对</span>', errors: [],
            });
          }
        }
        for (var t = 0; t < 2; t++) {
          /* 独立发病卡：该患者无对应死亡记录（存活 / 尚未死亡） */
          ks++;
          var sex2 = demoSex(cc[0], ks + 3);
          var region2 = DEMO_REGIONS[(ci * 2 + t + yi) % DEMO_REGIONS.length];
          var age2 = 32 + ((ks * 17) % 52);
          var birth2 = (y - age2) + '-' + pad2((ks % 12) + 1) + '-' + pad2((ks * 5 % 27) + 1);
          var month2 = ((t + ci * 2) % 4) * 3 + (ks % 3) + 1;
          var day2 = 2 + (ks * 5) % 26;
          DEMO_CARDS.push({
            id: 'JX-' + y + '-0008' + pad3(ks), name: DEMO_NAMES[(ks + 9) % DEMO_NAMES.length],
            idNo: demoIdNo(ks + 900, birth2), sex: sex2, birth: birth2,
            site: cc[2], pathology: ks % 2 ? '腺癌' : '鳞状细胞癌', icd10: cc[1],
            diagnosisDate: y + '-' + pad2(month2) + '-' + pad2(day2),
            reportUnit: '演示医院', sourceType: '门诊', uploadDate: y + '-' + pad2(month2) + '-' + pad2(day2),
            region: region2,
            cardType: '<span class="badge badge-info">原始卡</span>',
            checkStatus: '<span class="badge badge-success">通过</span>',
            auditStatus: '<span class="badge badge-muted">未核对</span>', errors: [],
          });
        }
      });
    });
  })();

  /* ==================== 数据源 ==================== */
  function loadDeaths() {
    var pool = window.deathCausePool;
    if (!Array.isArray(pool) && typeof window.renderDeathCause === 'function') {
      try { window.renderDeathCause(); } catch (e) { /* ignore */ }
      pool = window.deathCausePool;
    }
    var host = Array.isArray(pool) ? pool : [];
    var seen = {};
    host.forEach(function (d) { seen[d.mid] = true; });
    return host.filter(function (x) { return !x.voided; })
      .concat(DEMO_DEATHS.filter(function (d) { return !seen[d.mid]; }));
  }
  function loadCards() {
    if (typeof window.ensureReportCardListData === 'function') {
      try { window.ensureReportCardListData(); } catch (e) { /* ignore */ }
    }
    var list = window.reportCardListData;
    var host = Array.isArray(list) ? list : [];
    var seen = {};
    host.forEach(function (c) { seen[c.id] = true; });
    return host.concat(DEMO_CARDS.filter(function (c) { return !seen[c.id]; }));
  }
  function isTumorDeath(d) {
    if (String(d.causeIcd || '').toUpperCase().charAt(0) === 'C') return true;
    return d.diseaseType === '肿瘤' || d.cause === '肿瘤';
  }
  function allCancers() {
    var m = {};
    loadDeaths().forEach(function (d) { if (!d.voided && isTumorDeath(d)) m[cancerOfDeath(d)] = true; });
    loadCards().forEach(function (c) { m[cancerOfCard(c)] = true; });
    return Object.keys(m).sort();
  }
  function allRegions() {
    var m = {};
    loadDeaths().forEach(function (d) { if (d.region) m[d.region] = true; });
    loadCards().forEach(function (c) { if (c.region) m[c.region] = true; });
    return Object.keys(m).sort();
  }
  /** 地区 → 所属市（取首个「市」字前缀）；无前缀的地名原样返回 */
  function cityOfRegion(region) {
    var s = String(region || '');
    var i = s.indexOf('市');
    return i > -1 ? s.slice(0, i + 1) : s;
  }
  /** 地区按市分组，供多选菜单的市级全选用 */
  function regionGroups() {
    var groups = [], byCity = {};
    allRegions().forEach(function (r) {
      var c = cityOfRegion(r);
      if (!byCity[c]) { byCity[c] = { city: c, regions: [] }; groups.push(byCity[c]); }
      byCity[c].regions.push(r);
    });
    return groups;
  }
  function latestDataYear() {
    var y = 0;
    loadDeaths().forEach(function (d) {
      if (!d.voided && isTumorDeath(d)) {
        var v = parseInt(String(d.deathDate || '').slice(0, 4), 10);
        if (isFinite(v) && v > y) y = v;
      }
    });
    return y || new Date().getFullYear();
  }

  /* ==================== 任务存储 ==================== */
  var S = { tasks: [] };
  var STORE_READY = false;
  function ensureStore() {
    if (STORE_READY) return;
    STORE_READY = true;
    try {
      var raw = JSON.parse(window.localStorage.getItem(KEY) || 'null');
      if (raw && Array.isArray(raw.tasks)) {
        /* 旧版单维度 scope/scopeVals → 双筛选 cancerVals/regionVals 迁移 */
        raw.tasks.forEach(function (t) {
          if (!t.title) t.title = defaultTitle(t);
          if (!Array.isArray(t.cancerVals)) {
            t.cancerVals = t.scope === 'cancer' ? (t.scopeVals || []) : [];
            t.regionVals = t.scope === 'region' ? (t.scopeVals || []) : [];
          }
        });
        S = raw;
        return;
      }
    } catch (e) { /* 损坏则重建 */ }
    S = buildSeed();
    persist();
  }
  function persist() {
    try { window.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
  }
  /** 兜底标题：历史任务没有 title 时按统计时间生成 */
  function defaultTitle(t) {
    var y = String((t && t.dateFrom) || '').slice(0, 4) || '未标注年份';
    return y + ' 年度死亡与发病对照分析';
  }
  /** 任务标题文本 */
  function titleText(t) { return String((t && t.title) || defaultTitle(t || {})); }

  function findTask(id) {
    return S.tasks.filter(function (t) { return t.id === id; })[0] || null;
  }
  function nextId(year) {
    var pre = 'FA-' + year + '-';
    var n = 0;
    S.tasks.forEach(function (t) {
      if (String(t.id).indexOf(pre) === 0) {
        var k = parseInt(String(t.id).slice(pre.length), 10);
        if (isFinite(k) && k > n) n = k;
      }
    });
    return pre + pad3(n + 1);
  }
  /** 初始任务：取最近一个有肿瘤死亡的年份建一个年度任务，避免列表为空 */
  function buildSeed() {
    var y = latestDataYear();
    var t = {
      id: 'FA-' + y + '-001',
      title: y + ' 年度死亡与发病对照分析',
      period: 'year',
      dateFrom: y + '-01-01',
      dateTo: y + '-12-31',
      cancerVals: [],
      regionVals: [],
      deathScope: 'all',
      timeScope: 'death',
      status: '待审核',
      calcAt: nowStr(),
      result: null,
    };
    t.result = computeTask(t);
    return { tasks: [t] };
  }

  /* ==================== 计算 ==================== */
  function buckets(t) {
    var out = [];
    var f = String(t.dateFrom || ''), to = String(t.dateTo || '');
    if (f.length < 10 || to.length < 10) return out;
    if (t.period === 'quarter') {
      var y = parseInt(f.slice(0, 4), 10), q = Math.floor((parseInt(f.slice(5, 7), 10) - 1) / 3) + 1;
      var y2 = parseInt(to.slice(0, 4), 10), q2 = Math.floor((parseInt(to.slice(5, 7), 10) - 1) / 3) + 1;
      if (!isFinite(y) || !isFinite(y2)) return out;
      while (y < y2 || (y === y2 && q <= q2)) {
        var mf = (q - 1) * 3 + 1, mt = q * 3;
        out.push({
          key: y + 'Q' + q,
          label: y + ' Q' + q,
          from: y + '-' + pad2(mf) + '-01',
          to: y + '-' + pad2(mt) + '-' + pad2(new Date(y, mt, 0).getDate()),
        });
        q++; if (q > 4) { q = 1; y++; }
        if (out.length > 60) break;
      }
    } else if (t.period === 'month') {
      var my = parseInt(f.slice(0, 4), 10), mm = parseInt(f.slice(5, 7), 10);
      var my2 = parseInt(to.slice(0, 4), 10), mm2 = parseInt(to.slice(5, 7), 10);
      if (!isFinite(my) || !isFinite(my2)) return out;
      while (my < my2 || (my === my2 && mm <= mm2)) {
        out.push({
          key: my + '-' + pad2(mm),
          label: my + '-' + pad2(mm),
          from: my + '-' + pad2(mm) + '-01',
          to: my + '-' + pad2(mm) + '-' + pad2(new Date(my, mm, 0).getDate()),
        });
        mm++; if (mm > 12) { mm = 1; my++; }
        if (out.length > 60) break;
      }
    } else {
      var ya = parseInt(f.slice(0, 4), 10), yb = parseInt(to.slice(0, 4), 10);
      if (!isFinite(ya) || !isFinite(yb)) return out;
      for (var yy = ya; yy <= yb; yy++) {
        out.push({ key: '' + yy, label: '' + yy, from: yy + '-01-01', to: yy + '-12-31' });
        if (out.length > 60) break;
      }
    }
    return out;
  }
  function computeTask(t) {
    var allDeaths = loadDeaths();
    var allCards = loadCards();
    var deaths = allDeaths.filter(function (d) {
      return !d.voided && isTumorDeath(d) && inRange(timeAnchor(d, 'death', t.timeScope), t.dateFrom, t.dateTo);
    });
    var cards = allCards.filter(function (c) {
      return inRange(timeAnchor(c, 'card', t.timeScope), t.dateFrom, t.dateTo);
    });
    if (t.cancerVals && t.cancerVals.length) {
      deaths = deaths.filter(function (d) { return t.cancerVals.indexOf(cancerOfDeath(d)) > -1; });
      cards = cards.filter(function (c) { return t.cancerVals.indexOf(cancerOfCard(c)) > -1; });
    }
    if (t.regionVals && t.regionVals.length) {
      deaths = deaths.filter(function (d) {
        var r = d.region || '';
        return t.regionVals.some(function (v) {
          return v === r || (v.charAt(v.length - 1) === '市' && r.indexOf(v) === 0);
        });
      });
      cards = cards.filter(function (c) {
        var r = c.region || '';
        return t.regionVals.some(function (v) {
          return v === r || (v.charAt(v.length - 1) === '市' && r.indexOf(v) === 0);
        });
      });
    }
    /* 统计时间口径：按死亡时间（死亡锚，默认）/ 按发病时间（发病队列锚——
       仅统计统计时间内已登记病例所发生的死亡） */
    if (t.timeScope === 'onset') {
      var cohortIds = {};
      cards.forEach(function (c) { cohortIds[c.idNo] = true; });
      deaths = deaths.filter(function (d) { return cohortIds[d.idNo]; });
    }
    /* 逐卡核对死亡结局：该患者（身份证一致）是否存在死因 ICD 前 3 位
       与本人发病卡一致、且死亡日期在统计时间内的死亡记录 */
    var dIdx = {};
    allDeaths.forEach(function (d) {
      if (d.voided || !isTumorDeath(d)) return;
      var i3 = icd3(d.causeIcd);
      if (!i3) return;
      if (!dIdx[d.idNo]) dIdx[d.idNo] = [];
      dIdx[d.idNo].push(i3);
    });
    var cardMatched = {};
    var matchedDeaths = {};
    cards.forEach(function (c) {
      var i3 = icd3(c.icd10);
      if (!i3 || !(dIdx[c.idNo] || []).length) return;
      for (var i = 0; i < allDeaths.length; i++) {
        var d = allDeaths[i];
        if (d.voided || !isTumorDeath(d) || d.idNo !== c.idNo) continue;
        if (icd3(d.causeIcd) !== i3 || !inRange(timeAnchor(d, 'death', t.timeScope), t.dateFrom, t.dateTo)) continue;
        cardMatched[c.id] = true;
        matchedDeaths[d.mid] = d;
        break;
      }
    });
    if (t.deathScope === 'matched') {
      /* 死于所报癌种：从发病队列出发——统计时间内登记的病例中，
         死于「所登记的那个癌种」的人。
         死亡数 ÷ 发病数 = 队列中癌种一致死亡的比例（死亡数 ⊆ 发病数） */
      deaths = Object.keys(matchedDeaths).map(function (k) { return matchedDeaths[k]; });
    }
    var recDeaths = [], recCards = [];
    var series = buckets(t).map(function (b) {
      var dc = 0, cc = 0;
      deaths.forEach(function (d) {
        if (inRange(timeAnchor(d, 'death', t.timeScope), b.from, b.to)) {
          dc++;
          recDeaths.push({
            id: d.mid, cancer: cancerOfDeath(d), bucket: b.label,
            name: d.name || '', sex: d.sex || '', age: ageOf(d.birth, d.deathDate),
            region: d.region || '', date: d.deathDate || '', icd: d.causeIcd || '',
          });
        }
      });
      cards.forEach(function (c) {
        if (inRange(timeAnchor(c, 'card', t.timeScope), b.from, b.to)) {
          cc++;
          recCards.push({
            id: c.id, cancer: cancerOfCard(c), bucket: b.label,
            name: c.name || '', sex: c.sex || '', age: ageOf(c.birth, c.diagnosisDate),
            region: c.region || '', date: c.diagnosisDate || '', icd: c.icd10 || '',
            matched: !!cardMatched[c.id],
          });
        }
      });
      return { key: b.key, label: b.label, deaths: dc, cards: cc, cfr: cc > 0 ? dc / cc * 100 : null };
    });
    recDeaths.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); });
    recCards.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); });
    var nD = deaths.length, nC = cards.length;
    var overall = nC > 0 ? nD / nC * 100 : null;
    var cmap = {};
    deaths.forEach(function (d) { var k = cancerOfDeath(d); if (!cmap[k]) cmap[k] = { cancer: k, deaths: 0, cards: 0 }; cmap[k].deaths++; });
    cards.forEach(function (c) { var k = cancerOfCard(c); if (!cmap[k]) cmap[k] = { cancer: k, deaths: 0, cards: 0 }; cmap[k].cards++; });
    var cancers = Object.keys(cmap).map(function (k) {
      var x = cmap[k];
      x.cfr = x.cards > 0 ? x.deaths / x.cards * 100 : null;
      return x;
    }).sort(function (a, b) { return b.deaths - a.deaths || b.cards - a.cards || (a.cancer < b.cancer ? -1 : 1); });
    var r = {
      total: { deaths: nD, cards: nC, cfr: overall },
      cohort: { cards: nC, matched: Object.keys(cardMatched).length },
      series: series,
      cancers: cancers,
      records: { deaths: recDeaths, cards: recCards },
    };
    r.report = buildReportSections(t, r);
    return r;
  }
  /* 分析报告模板：四节结构，全部由计算结果填充 */
  function buildReportSections(t, r) {
    var secs = [];
    /* 一、分析概况 */
    secs.push({
      t: '一、分析概况',
      p: [
        '本次分析「' + titleText(t) + '」（任务编号 ' + t.id + '）的统计时间为 ' + t.dateFrom + ' 至 ' + t.dateTo +
        '，' + timeScopeText(t) + '统计。限定地区：' + regionText(t) +
        '；限定癌种：' + cancerText(t) + '；死亡口径：' + deathScopeText(t) + '。',
        '共纳入发病 ' + r.total.cards + ' 例、死亡 ' + r.total.deaths + ' 例，病死率 ' + pct(r.total.cfr) +
        (r.total.cards === 0 ? '。范围内无发病记录，病死率无法计算。' : '。') +
        (t.manual && r.base ? '总体数值经人工修正（口径计算值：死亡 ' + r.base.deaths + ' / 发病 ' + r.base.cards + '）。' : ''),
        t.deathScope !== 'matched' && r.cohort
          ? '发病队列中死于所报癌种 ' + r.cohort.matched + ' 例，占队列 ' +
            pct(r.cohort.cards > 0 ? r.cohort.matched / r.cohort.cards * 100 : null) + '。'
          : '',
      ].filter(Boolean),
    });
    /* 二、癌种分布 */
    var canP = ['共涉及 ' + r.cancers.length + ' 个癌种。'];
    var maxD = null, maxC = null, maxF = null;
    r.cancers.forEach(function (c) {
      if (!maxD || c.deaths > maxD.deaths) maxD = c;
      if (!maxC || c.cards > maxC.cards) maxC = c;
      if (c.deaths > 0 && c.cards > 0 && (!maxF || c.cfr > maxF.cfr)) maxF = c;
    });
    var canBody = [];
    if (maxD && maxD.deaths > 0) canBody.push('死亡数最多的癌种为「' + maxD.cancer + '」（' + maxD.deaths + ' 例）');
    if (maxC && maxC.cards > 0) canBody.push('发病数最多的癌种为「' + maxC.cancer + '」（' + maxC.cards + ' 例）');
    if (maxF) canBody.push('病死率最高的癌种为「' + maxF.cancer + '」（' + pct(maxF.cfr) + '，死亡 ' + maxF.deaths + ' / 发病 ' + maxF.cards + '）');
    if (canBody.length) canP.push(canBody.join('；') + '。');
    secs.push({ t: '二、癌种分布', p: canP });
    /* 三、结论与建议 */
    var conclP = ['综合本次分析，统计时间内发病 ' + r.total.cards + ' 例、死亡 ' + r.total.deaths + ' 例，病死率 ' + pct(r.total.cfr) +
      (maxF ? '，其中「' + maxF.cancer + '」病死率相对最高' : '') + '。'];
    conclP.push('建议持续关注登记完整性与随访质量，积累更多数据后再行评估。');
    conclP.push('如需对外上报，请以审核通过后的导出材料为准。');
    secs.push({ t: '三、结论与建议', p: conclP });
    return secs;
  }

  /* ==================== 视图状态 ==================== */
  var VIEW = { mode: 'list', taskId: '' };
  var Q = { kw: '', status: '' };
  var FORM = { open: false, editing: null };
  var WORK_R = [];                      /* 弹窗内正在编辑的地区值（保存时生效） */
  var CASC = { open: false, city: '' }; /* 地区级联面板状态 */

  function matchTask(t) {
    if (Q.status && t.status !== Q.status) return false;
    var kw = String(Q.kw || '').trim().toLowerCase();
    if (!kw) return true;
    if (titleText(t).toLowerCase().indexOf(kw) > -1) return true;
    if (String(t.id).toLowerCase().indexOf(kw) > -1) return true;
    if ((t.dateFrom + '~' + t.dateTo).toLowerCase().indexOf(kw) > -1) return true;
    var rec = t.result && t.result.records;
    if (rec) {
      for (var i = 0; i < rec.deaths.length; i++) if (String(rec.deaths[i].id).toLowerCase() === kw) return true;
      for (var j = 0; j < rec.cards.length; j++) if (String(rec.cards[j].id).toLowerCase() === kw) return true;
    }
    return false;
  }
  /** ID 反查定位：输入的死亡ID / 发病ID 在本任务结果中的位置 */
  function locateIn(t) {
    var kw = String(Q.kw || '').trim().toLowerCase();
    if (!kw || kw.length < 2 || !t.result || !t.result.records) return null;
    var rec = t.result.records, i;
    for (i = 0; i < rec.deaths.length; i++) {
      if (String(rec.deaths[i].id).toLowerCase() === kw) {
        return { id: rec.deaths[i].id, kind: '死亡记录', cancer: rec.deaths[i].cancer, bucket: rec.deaths[i].bucket };
      }
    }
    for (i = 0; i < rec.cards.length; i++) {
      if (String(rec.cards[i].id).toLowerCase() === kw) {
        return { id: rec.cards[i].id, kind: '发病记录', cancer: rec.cards[i].cancer, bucket: rec.cards[i].bucket };
      }
    }
    return null;
  }

  /* ==================== 渲染 ==================== */
  function badge(t) {
    return '<span class="lav2-badge ' + (t.status === '已审核' ? 'lav2-ok' : 'lav2-wait') + '">' + esc(t.status) + '</span>';
  }
  function topBarHtml() {
    var back = VIEW.mode === 'detail'
      ? '<button class="btn btn-ghost btn-sm" onclick="LAV2.backToList()">← 返回任务列表</button>' : '';
    var statusSel = VIEW.mode === 'list'
      ? '<select class="lav2-status" onchange="LAV2.setStatus(this.value)">' +
        ['全部状态', '待审核', '已审核'].map(function (s) {
          var v = s === '全部状态' ? '' : s;
          return '<option value="' + esc(v) + '"' + (Q.status === v ? ' selected' : '') + '>' + s + '</option>';
        }).join('') + '</select>'
      : '';
    return '<div class="lav2-top">' + back + statusSel +
      '<input id="lav2Kw" class="lav2-kw" value="' + esc(Q.kw) + '" placeholder="查询：任务编号 / 死亡ID / 发病ID" oninput="LAV2.setKw(this.value)">' +
      '<div class="lav2-top-sp"></div>' +
      '<button class="btn btn-primary btn-sm" onclick="LAV2.openForm(\'\')">＋ 新建分析任务</button>' +
      '</div>';
  }

  /* ---- 任务列表页 ---- */
  function listHtml() {
    var items = S.tasks.filter(matchTask);
    var count = '<div class="lav2-count">共 ' + items.length + ' 个分析任务<span class="lav2-build">构建 ' + BUILD + '</span></div>';
    if (!S.tasks.length) {
      return count + '<div class="lav2-panel lav2-empty"><b>还没有分析任务</b>' +
        '<button class="btn btn-primary btn-sm" onclick="LAV2.openForm(\'\')">＋ 新建分析任务</button></div>';
    }
    if (!items.length) {
      return count + '<div class="lav2-panel lav2-empty"><b>没有命中的分析任务</b></div>';
    }
    var rows = items.map(function (t) {
      var r = t.result || {};
      var total = r.total || { deaths: 0, cards: 0, cfr: null };
      return '<tr onclick="LAV2.open(\'' + esc(t.id) + '\')" class="lav2-rowlink">' +
        '<td class="lav2-title">' + esc(titleText(t)) + '</td>' +
        '<td><a href="javascript:void(0)" onclick="event.stopPropagation();LAV2.open(\'' + esc(t.id) + '\')">' + esc(t.id) + '</a></td>' +
        '<td>' + badge(t) + '</td>' +
        '<td>' + esc(t.dateFrom) + ' ~ ' + esc(t.dateTo) + '</td>' +
        '<td>' + esc(regionText(t)) + '</td>' +
        '<td>' + esc(cancerText(t)) + '</td>' +
        '<td>' + esc(deathScopeText(t)) + '</td>' +
        '<td>' + total.deaths + '</td>' +
        '<td>' + total.cards + '</td>' +
        '<td class="lav2-cfr">' + pct(total.cfr) + '</td>' +
        '<td>' + esc(t.calcAt) + '</td>' +
        '<td class="lav2-ops">' +
        '<button class="btn btn-outline btn-xs" onclick="event.stopPropagation();LAV2.open(\'' + esc(t.id) + '\')">查看</button>' +
        '<button class="btn btn-ghost btn-xs" onclick="event.stopPropagation();LAV2.openForm(\'' + esc(t.id) + '\')">编辑</button>' +
        '<button class="btn btn-ghost btn-xs lav2-del" onclick="event.stopPropagation();LAV2.delTask(\'' + esc(t.id) + '\')">删除</button>' +
        '</td></tr>';
    }).join('');
    return count +
      '<div class="lav2-panel"><div class="table-wrap"><table class="data-table lav2-mini">' +
      '<thead><tr><th>标题</th><th>关联ID</th><th>状态</th><th>统计时间</th><th>限定地区</th><th>限定癌种</th><th>死亡口径</th>' +
      '<th>死亡数</th><th>发病数</th><th>病死率</th><th>计算时间</th><th>操作</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  /* ---- 任务详情页（报告） ---- */
  function headHtml(t, loc) {
    var locked = t.status !== '已审核';
    var ops =
      (locked ? '<button class="btn btn-primary btn-sm" onclick="LAV2.auditTask(\'' + esc(t.id) + '\')">审核通过</button>' : '') +
      '<span class="lav2-menu-wrap">' +
      '<button class="btn btn-outline btn-sm"' + (locked ? ' disabled title="审核通过后可导出"' : ' onclick="LAV2.toggleMenu(event,\'exp\')"') + '>导出结果 ▾</button>' +
      '<div class="lav2-menu" id="lav2MenuExp" hidden>' +
      '<button onclick="LAV2.menuAct(\'csv\')">结果表格（CSV）</button>' +
      '<button onclick="LAV2.menuAct(\'pdf\')">结果 PDF</button>' +
      '</div></span>' +
      '<span class="lav2-menu-wrap">' +
      '<button class="btn btn-outline btn-sm"' + (locked ? ' disabled title="审核通过后可生成"' : ' onclick="LAV2.toggleMenu(event,\'rpt\')"') + '>综合报告 ▾</button>' +
      '<div class="lav2-menu" id="lav2MenuRpt" hidden>' +
      '<button onclick="LAV2.menuAct(\'rpdf\')">综合报告 PDF</button>' +
      '<button onclick="LAV2.menuAct(\'rword\')">综合报告 Word</button>' +
      '</div></span>';
    var strip = loc
      ? '<div class="lav2-locate">定位 <b>' + esc(loc.id) + '</b>（' + esc(loc.kind) + '）· 癌种「' + esc(loc.cancer) + '」· ' + esc(loc.bucket) +
        '<button onclick="LAV2.setKwFromLoc()">清除</button></div>'
      : '';
    return '<div class="lav2-panel lav2-head-panel">' +
      '<div class="lav2-dhead">' +
      '<div><div class="lav2-dtitle"><b>' + esc(titleText(t)) + '</b>' + badge(t) + '</div>' +
      '<div class="lav2-dmeta">' + esc(t.id) + ' · ' + esc(t.dateFrom) + ' ~ ' + esc(t.dateTo) + ' · ' +
      '限定地区：' + esc(regionText(t)) + ' · 限定癌种：' + esc(cancerText(t)) + ' · ' + esc(deathScopeText(t)) + ' · ' + esc(timeScopeText(t)) + ' · 计算 ' + esc(t.calcAt) + '</div></div>' +
      '<div class="lav2-dops">' + ops + '</div>' +
      '</div>' +
      '</div>' + strip;
  }
  function statsHtml(t, r) {
    var coh = r.cohort || { cards: r.total.cards, matched: 0 };
    var cohPct = coh.cards > 0 ? coh.matched / coh.cards * 100 : null;
    return '<div class="lav2-stats">' +
      '<div class="lav2-stat"><b>' + r.total.deaths + '</b><span>死亡数</span></div>' +
      '<div class="lav2-stat"><b>' + r.total.cards + '</b><span>发病数</span></div>' +
      '<div class="lav2-stat hot"><b>' + pct(r.total.cfr) + '</b><span>病死率 = 死亡数 ÷ 发病数</span></div>' +
      '<div class="lav2-stat ok"><b>' + coh.matched + '</b><span>死于所报癌种 · 占队列 ' + pct(cohPct) + '</span></div>' +
      '</div>' +
      (t.manual && r.base
        ? '<div class="lav2-manual">总体数值已人工修正（口径计算值：死亡 ' + r.base.deaths + ' · 发病 ' + r.base.cards + '）</div>'
        : '');
  }
  function cancerHtml(r, loc) {
    var maxD = 1;
    r.cancers.forEach(function (c) { if (c.deaths > maxD) maxD = c.deaths; });
    var rows = r.cancers.length ? r.cancers.map(function (c) {
      var hot = loc && loc.cancer === c.cancer ? ' class="lav2-rowhot"' : '';
      return '<tr' + hot + '><td>' + esc(c.cancer) + '</td>' +
        '<td><span class="lav2-ratio"><i style="width:' + Math.round(c.deaths / maxD * 100) + '%"></i></span>' + c.deaths + '</td>' +
        '<td>' + c.cards + '</td><td>' + pct(c.cfr) + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="lav2-none">—</td></tr>';
    return '<div class="lav2-panel"><div class="lav2-bt">癌种对照</div>' +
      '<table class="data-table lav2-mini"><thead><tr><th>癌种</th><th>死亡数</th><th>发病数</th><th>病死率</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '</div>';
  }
  /* ---- 纳入清单：本次任务实际纳入的死亡 / 发病病例明细 ---- */
  function recTableHtml(rows, isDeath, loc) {
    var head = '<thead><tr><th>' + (isDeath ? '死亡ID' : '报告卡号') + '</th><th>姓名</th><th>性别</th><th>年龄</th><th>地区</th><th>癌种</th><th>ICD</th><th>' +
      (isDeath ? '死亡日期' : '确诊日期') + '</th>' + (isDeath ? '' : '<th>死亡结局</th>') + '</tr></thead>';
    var body = rows.length ? rows.map(function (x) {
      var hot = loc && loc.id === x.id ? ' class="lav2-rowhot"' : '';
      return '<tr' + hot + '><td>' + esc(x.id) + '</td><td>' + esc(x.name || '—') + '</td><td>' + esc(x.sex || '—') + '</td>' +
        '<td>' + (x.age == null ? '—' : x.age) + '</td><td>' + esc(x.region || '—') + '</td>' +
        '<td>' + esc(x.cancer) + '</td><td>' + esc(x.icd || '—') + '</td><td>' + esc(x.date || '—') + '</td>' +
        (isDeath ? '' : '<td class="lav2-match">' + (x.matched ? '死于所报癌种' : '—') + '</td>') +
        '</tr>';
    }).join('') : '<tr><td colspan="' + (isDeath ? 8 : 9) + '" class="lav2-none">—</td></tr>';
    return '<table class="data-table lav2-mini">' + head + '<tbody>' + body + '</tbody></table>';
  }
  function listPanelHtml(t, r, loc) {
    var recs = r.records || { deaths: [], cards: [] };
    return '<div class="lav2-panel">' +
      '<div class="lav2-bt">纳入清单<span class="lav2-bt-sub">死亡病例 ' + recs.deaths.length + ' · 发病病例 ' + recs.cards.length + '</span></div>' +
      '<div class="lav2-recs">' +
      '<div class="lav2-bt2">死亡病例</div>' + recTableHtml(recs.deaths, true, loc) +
      '<div class="lav2-bt2 lav2-recs-gap">发病病例</div>' + recTableHtml(recs.cards, false, loc) +
      '</div></div>';
  }
  function reportHtml(r) {
    var secs = r.report || [];
    return secs.length ? secs.map(function (s) {
      return '<div class="lav2-rsec"><div class="lav2-rst">' + esc(s.t) + '</div>' +
        s.p.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';
    }).join('') : '<div class="lav2-none">—</div>';
  }
  function plainReportText(r) {
    return (r.report || []).map(function (s) { return s.t + '：' + s.p.join(''); }).join('\n');
  }
  function reportConclusion(r) {
    var secs = r.report || [];
    return secs.length ? secs[secs.length - 1].p.join('') : '';
  }
  function detailHtml(t) {
    var r = t.result || {
      total: { deaths: 0, cards: 0, cfr: null }, series: [], cancers: [],
      records: { deaths: [], cards: [] },
      cohort: { cards: 0, matched: 0 }, report: [], summary: '',
    };
    var loc = locateIn(t);
return headHtml(t, loc) + statsHtml(t, r) +
      cancerHtml(r, loc) +
      listPanelHtml(t, r, loc) +
      '<div class="lav2-panel"><div class="lav2-bt">分析报告</div><div class="lav2-report">' + reportHtml(r) + '</div></div>';
  }
  function paint() {
    ensureStore();
    var box = $('pageContainer');
    if (!box) return;
    var body = VIEW.mode === 'detail' && findTask(VIEW.taskId)
      ? detailHtml(findTask(VIEW.taskId))
      : listHtml();
    if (VIEW.mode === 'detail' && !findTask(VIEW.taskId)) VIEW.mode = 'list';
    box.innerHTML = '<div class="lav2-page">' + topBarHtml() + body + '</div>' + (FORM.open ? formModalHtml() : '');
  }

  /* ==================== 新建 / 编辑（弹窗） ==================== */
  function openForm(id) {
    var et = id ? findTask(id) : null;
    FORM = { open: true, editing: id || null };
    WORK_R = (et ? (et.regionVals || []) : []).slice();
    CASC = { open: false, city: '' };
    paint();
    var f = $('lav2Title');
    if (f) f.focus();
  }
  function closeForm() {
    FORM = { open: false, editing: null };
    paint();
  }
  function formModalHtml() {
    var editingTask = FORM.editing ? findTask(FORM.editing) : null;
    var t = editingTask || { period: 'year', dateFrom: '', dateTo: '' };
    if (!editingTask) {
      var y = latestDataYear();
      t.dateFrom = y + '-01-01';
      t.dateTo = y + '-12-31';
    }
    t.period = inferPeriod(t.dateFrom, t.dateTo) || t.period || 'year';
    var ds = t.deathScope === 'matched' ? 'matched' : 'all';
    var pickC = (editingTask && editingTask.cancerVals) || [];
    var nameVal = editingTask ? titleText(editingTask) : (t.dateFrom.slice(0, 4) + ' 年度死亡与发病对照分析');

    /* 编辑态：仅标题可改，其余条件只读展示 */
    if (editingTask) {
      return '<div class="lav2-overlay" id="lav2Overlay">' +
        '<div class="lav2-modal lav2-modal-sm">' +
        '<div class="lav2-mhead"><span>修改任务标题</span>' +
        '<button class="lav2-x" onclick="LAV2.closeForm()">×</button></div>' +
        '<div class="lav2-mbody">' +
        '<div class="lav2-frow"><span class="lav2-fl">标题</span>' +
        '<div class="lav2-selcol"><input id="lav2Title" class="lav2-inp" maxlength="50" value="' + esc(nameVal) + '" placeholder="请输入任务标题">' +
        '<div class="lav2-numhint">必填，最多 50 字。任务创建后仅标题可修改。</div></div></div>' +
        '<div class="lav2-fdiv"></div>' +
        '<div class="lav2-readonly">' +
        '<div><span>关联ID</span><b>' + esc(editingTask.id) + '</b></div>' +
        '<div><span>统计时间</span><b>' + esc(editingTask.dateFrom) + ' ~ ' + esc(editingTask.dateTo) + '</b></div>' +
        '<div><span>统计口径</span><b>' + esc(timeScopeText(editingTask)) + '</b></div>' +
        '<div><span>限定地区</span><b>' + esc(regionText(editingTask)) + '</b></div>' +
        '<div><span>限定癌种</span><b>' + esc(cancerText(editingTask)) + '</b></div>' +
        '<div><span>死亡口径</span><b>' + esc(deathScopeText(editingTask)) + '</b></div>' +
        '<div><span>结果</span><b>死亡 ' + editingTask.result.total.deaths + ' · 发病 ' + editingTask.result.total.cards + ' · 病死率 ' + pct(editingTask.result.total.cfr) + '</b></div>' +
        '<div><span>状态</span><b>' + esc(editingTask.status) + '</b></div>' +
        '</div>' +
        '</div>' +
        '<div class="lav2-mfoot">' +
        '<button class="btn btn-ghost btn-sm" onclick="LAV2.closeForm()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="LAV2.saveForm()">保存标题</button>' +
        '</div></div></div>';
    }

    /* 新建态：标题 + 全部条件 */
    return '<div class="lav2-overlay" id="lav2Overlay">' +
      '<div class="lav2-modal">' +
      '<div class="lav2-mhead"><span>新建分析任务</span>' +
      '<button class="lav2-x" onclick="LAV2.closeForm()">×</button></div>' +
      '<div class="lav2-mbody">' +
      '<div class="lav2-frow"><span class="lav2-fl">标题</span>' +
      '<div class="lav2-selcol"><input id="lav2Title" class="lav2-inp" maxlength="50" value="' + esc(nameVal) + '" placeholder="请输入任务标题">' +
      '<div class="lav2-numhint">必填，最多 50 字，用于列表与导出。</div></div></div>' +
      '<div class="lav2-fdiv"></div>' +
      '<div class="lav2-frow lav2-ftop"><span class="lav2-fl">统计时间</span>' +
      '<div class="lav2-timecol">' +
      '<div class="lav2-quickrow">' +
      '<button type="button" class="lav2-qchip" onclick="LAV2.quickPeriod(\'year\')">本年</button>' +
      '<button type="button" class="lav2-qchip" onclick="LAV2.quickPeriod(\'quarter\')">本季度</button>' +
      '<button type="button" class="lav2-qchip" onclick="LAV2.quickPeriod(\'month\')">本月</button>' +
      '</div>' +
      '<div class="lav2-daterow">' +
      '<input type="date" id="lav2From" value="' + esc(t.dateFrom) + '" onchange="LAV2.snapDate(\'from\')">' +
      '<span class="lav2-msep">至</span>' +
      '<input type="date" id="lav2To" value="' + esc(t.dateTo) + '" onchange="LAV2.snapDate(\'to\')">' +
      '</div>' +
      '<div class="lav2-tsrow"><span class="lav2-tslab">统计口径</span>' +
      '<label class="lav2-rchip"><input type="radio" name="lav2TimeScope" value="death" checked>按死亡时间</label>' +
      '<label class="lav2-rchip"><input type="radio" name="lav2TimeScope" value="onset">按发病时间</label>' +
      '<label class="lav2-rchip"><input type="radio" name="lav2TimeScope" value="report">按上报时间</label>' +
      '</div>' +
      '<div class="lav2-numhint">快捷填充对应自然年 / 季 / 月，日期可微调（自动对齐边界）；按上报时间口径以病例上报（录入）日期归集</div>' +
      '</div></div>' +
      '<div class="lav2-frow lav2-ftop"><span class="lav2-fl">限定癌种</span>' +
      '<div class="lav2-selcol"><button type="button" id="lav2MsBtnC" class="lav2-ms-btn" onclick="LAV2.toggleMs(event,\'c\')">' +
      '<span id="lav2MsTxtC">' + esc(msBtnText(pickC)) + '</span><span class="lav2-caret">▾</span></button>' +
      '<div class="lav2-ms-menu" id="lav2MsC" hidden>' +
      allCancers().map(function (v) {
        return '<label><input type="checkbox" class="lav2-ms-item" value="' + esc(v) + '"' + (pickC.indexOf(v) > -1 ? ' checked' : '') + ' onchange="LAV2.msLabel(\'c\')">' + esc(v) + '</label>';
      }).join('') +
      '</div></div></div>' +
      '<div class="lav2-frow lav2-ftop"><span class="lav2-fl">限定地区</span>' +
      '<div class="lav2-selcol">' +
      '<button type="button" id="lav2RBtn" class="lav2-ms-btn" onclick="LAV2.toggleCascade()">' +
      '<span id="lav2RTxt">' + esc(WORK_R.length ? '已选 ' + WORK_R.length + ' 项' : '不限') + '</span><span class="lav2-caret">▾</span></button>' +
      '<div class="lav2-casc" id="lav2RCasc" hidden>' +
      '<div class="lav2-casc-cols">' +
      '<div class="lav2-casc-col">' + cascCityListHtml() + '</div>' +
      '<div class="lav2-casc-col" id="lav2RCList">' + cascCountyHtml() + '</div>' +
      '</div>' +
      '<div class="lav2-casc-foot"><button type="button" class="btn btn-ghost btn-xs" onclick="LAV2.toggleCascade()">完成</button></div>' +
      '</div>' +
      '<div class="lav2-tags" id="lav2RTags">' + regionTagsHtml() + '</div>' +
      '</div></div>' +
      '<div class="lav2-frow"><span class="lav2-fl">死亡口径</span>' +
      '<div class="lav2-radios">' +
      '<label class="lav2-rchip"><input type="radio" name="lav2DeathScope" value="all" checked>全部肿瘤死亡</label>' +
      '<label class="lav2-rchip"><input type="radio" name="lav2DeathScope" value="matched">死于所报癌种</label>' +
      '</div></div>' +
      '</div>' +
      '<div class="lav2-mfoot">' +
      '<button class="btn btn-ghost btn-sm" onclick="LAV2.closeForm()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="LAV2.saveForm()">保存并计算</button>' +
      '</div></div></div>';
  }
  /* 多选菜单：癌种（平铺勾选）；地区（级联选择 + 已选标签） */
  function msBtnText(vals) {
    if (!vals || !vals.length) return '不限';
    return vals.length === 1 ? vals[0] : '已选 ' + vals.length + ' 项';
  }
  function toggleMs(e, kind) {
    if (e && e.stopPropagation) e.stopPropagation();
    var m = $(kind === 'c' ? 'lav2MsC' : 'lav2MsR');
    if (m) m.hidden = !m.hidden;
  }
  function closeMs() {
    var m = $('lav2MsC');
    if (m && !m.hidden) m.hidden = true;
  }
  function msLabel(kind) {
    var box = $(kind === 'c' ? 'lav2MsC' : 'lav2MsR');
    if (!box) return;
    var vals = Array.prototype.map.call(box.querySelectorAll('input.lav2-ms-item:checked'), function (i) { return i.value; });
    var txt = $(kind === 'c' ? 'lav2MsTxtC' : 'lav2MsTxtR');
    if (txt) txt.textContent = msBtnText(vals);
  }
  /* 地区级联 */
  function cascCityListHtml() {
    return regionGroups().map(function (g) {
      return '<div class="lav2-casc-item' + (CASC.city === g.city ? ' on' : '') + '" onclick="LAV2.cascCity(\'' + esc(g.city) + '\')">' + esc(g.city) + '<span class="lav2-casc-n">' + g.regions.length + '</span></div>';
    }).join('');
  }
  function cascCountyHtml() {
    if (!CASC.city) return '<div class="lav2-none" style="padding:10px 12px">← 先选择市</div>';
    var g = regionGroups().filter(function (x) { return x.city === CASC.city; })[0];
    if (!g) return '';
    var out = '<div class="lav2-casc-item' + (WORK_R.indexOf(g.city) > -1 ? ' on' : '') + '" onclick="LAV2.cascPick(\'' + esc(g.city) + '\')">' + esc(g.city) + '（全市）</div>';
    g.regions.forEach(function (r) {
      if (r === g.city) return;
      out += '<div class="lav2-casc-item' + (WORK_R.indexOf(r) > -1 ? ' on' : '') + '" onclick="LAV2.cascPick(\'' + esc(r) + '\')">' + esc(r.replace(g.city, '')) + '</div>';
    });
    return out;
  }
  function regionTagsHtml() {
    if (!WORK_R.length) return '<span class="lav2-none">不限（未选择地区）</span>';
    return WORK_R.map(function (v) {
      return '<span class="lav2-tag">' + esc(fmtRegion(v)) + '<i onclick="LAV2.rmvRegion(\'' + esc(v) + '\')">×</i></span>';
    }).join('');
  }
  function refreshRegionSel() {
    var txt = $('lav2RTxt');
    if (txt) txt.textContent = WORK_R.length ? '已选 ' + WORK_R.length + ' 项' : '不限';
    var tags = $('lav2RTags');
    if (tags) tags.innerHTML = regionTagsHtml();
    var cities = document.querySelector('#lav2RCasc .lav2-casc-col');
    if (cities) cities.innerHTML = cascCityListHtml();
    var list = $('lav2RCList');
    if (list) list.innerHTML = cascCountyHtml();
  }
  function cascCity(city) {
    CASC.city = city;
    refreshRegionSel();
  }
  function cascPick(v) {
    var i = WORK_R.indexOf(v);
    if (i > -1) WORK_R.splice(i, 1); else WORK_R.push(v);
    refreshRegionSel();
  }
  function rmvRegion(v) {
    var i = WORK_R.indexOf(v);
    if (i > -1) WORK_R.splice(i, 1);
    refreshRegionSel();
  }
  function toggleCascade() {
    CASC.open = !CASC.open;
    var panel = $('lav2RCasc');
    if (panel) panel.hidden = !CASC.open;
    if (CASC.open && !CASC.city && regionGroups().length) CASC.city = regionGroups()[0].city;
    refreshRegionSel();
  }
  function closeCascade() {
    CASC.open = false;
    var panel = $('lav2RCasc');
    if (panel) panel.hidden = true;
  }
  function saveForm() {
    /* 标题：新建与编辑都必须通过校验 */
    var title = String(($('lav2Title') || {}).value || '').trim();
    if (!title) { toastMsg('请填写任务标题', 'error'); return; }
    if (title.length > 50) { toastMsg('任务标题不能超过 50 字', 'error'); return; }

    /* 编辑态：只更新标题，其余条件不动、不重算 */
    if (FORM.editing) {
      var ex = findTask(FORM.editing);
      if (ex) {
        ex.title = title;
        persist();
        toastMsg('标题已保存');
      }
      FORM = { open: false, editing: null };
      paint();
      return;
    }

    /* 新建态：读取全部条件 */
    var f = ($('lav2From') || {}).value || '';
    var to = ($('lav2To') || {}).value || '';
    var cancerVals = Array.prototype.map.call(document.querySelectorAll('#lav2MsC input.lav2-ms-item:checked'), function (i) { return i.value; });
    var regionVals = WORK_R.slice();
    var deathScope = (document.querySelector('input[name="lav2DeathScope"]:checked') || {}).value || 'all';
    var timeScope = (document.querySelector('input[name="lav2TimeScope"]:checked') || {}).value || 'death';
    if (!f || !to) { toastMsg('请填写完整的统计时间', 'error'); return; }
    if (f > to) { toastMsg('开始日期不能晚于结束日期', 'error'); return; }

    /* 统计时间对齐 + 粒度随跨度自动判定 */
    var period = inferPeriod(f, to);
    f = snapStart(f, period);
    to = snapEnd(to, period);
    period = inferPeriod(f, to);
    f = snapStart(f, period);
    to = snapEnd(to, period);

    var cond = {
      title: title, period: period, dateFrom: f, dateTo: to,
      cancerVals: cancerVals, regionVals: regionVals,
      deathScope: deathScope, timeScope: timeScope
    };
    var probe = computeTask(cond);
    if (probe.total.deaths === 0 && probe.total.cards === 0) {
      toastMsg('该范围内没有死亡和发病数据，请调整统计时间、限定地区或限定癌种', 'error');
      return;
    }
    var task = Object.assign({ id: nextId(f.slice(0, 4)), status: '待审核', calcAt: nowStr(), result: probe, manual: null }, cond);
    S.tasks.push(task);
    persist();
    FORM = { open: false, editing: null };
    VIEW = { mode: 'detail', taskId: task.id };
    paint();
    toastMsg('分析完成：' + task.id);
  }

  /* ==================== 操作 ==================== */
  function open(id) {
    VIEW = { mode: 'detail', taskId: id };
    paint();
    window.scrollTo(0, 0);
    var mc = document.querySelector('.main-content');
    if (mc) mc.scrollTop = 0;
  }
  function backToList() {
    VIEW = { mode: 'list', taskId: '' };
    paint();
  }
  function setKw(v) {
    Q.kw = v;
    paint();
    var el = $('lav2Kw');
    if (el) { el.focus(); try { el.setSelectionRange(v.length, v.length); } catch (e) { /* ignore */ } }
  }
  function setKwFromLoc() { setKw(''); }
  function setStatus(v) { Q.status = v; paint(); }
  function auditTask(id) {
    var t = findTask(id);
    if (!t) return;
    confirmBox('审核确认', '确认 ' + id + ' 的分析结果无误并通过审核？通过后可导出结果与生成综合报告。', function () {
      t.status = '已审核';
      persist();
      paint();
      toastMsg(id + ' 已审核');
    });
  }
  function delTask(id) {
    var dt = findTask(id);
    confirmBox('删除确认', '将删除分析任务「' + (dt ? titleText(dt) : id) + '」（' + id + '）及其全部结果，删除后不可恢复。', function () {
      S.tasks = S.tasks.filter(function (t) { return t.id !== id; });
      if (VIEW.taskId === id) VIEW = { mode: 'list', taskId: '' };
      persist();
      paint();
      toastMsg(id + ' 已删除');
    });
  }
  function toggleMenu(e, which) {
    if (e && e.stopPropagation) e.stopPropagation();
    var m = $(which === 'rpt' ? 'lav2MenuRpt' : 'lav2MenuExp');
    var o = $(which === 'rpt' ? 'lav2MenuExp' : 'lav2MenuRpt');
    if (o && !o.hidden) o.hidden = true;
    if (m) m.hidden = !m.hidden;
  }
  function closeMenu() {
    ['lav2MenuExp', 'lav2MenuRpt'].forEach(function (id) {
      var m = $(id);
      if (m && !m.hidden) m.hidden = true;
    });
  }
  function menuAct(kind) {
    closeMenu();
    var t = VIEW.mode === 'detail' ? findTask(VIEW.taskId) : null;
    if (!t) { toastMsg('请先进入任务详情', 'error'); return; }
    if (t.status !== '已审核') { toastMsg('审核通过后才能导出结果与生成综合报告', 'error'); return; }
    if (kind === 'csv') exportCsv(t);
    else if (kind === 'pdf') exportPdf(t);
    else if (kind === 'rpdf') reportPdf(t);
    else if (kind === 'rword') reportWord(t);
  }
  /** 弹窗内结果数值修正时的病死率实时预览 */
  function cfrPrev() {
    var d = parseInt(($('lav2NumDeaths') || {}).value || '0', 10);
    var c = parseInt(($('lav2NumCards') || {}).value || '0', 10);
    var el = $('lav2CfrPrev');
    if (el) el.textContent = pct(isFinite(d) && isFinite(c) && c > 0 ? d / c * 100 : null);
  }
  /** 日期选择时，把统计时间吸附到当前跨度对应的周期边界 */
  function snapDate(which) {
    var f = ($('lav2From') || {}).value || '';
    var to = ($('lav2To') || {}).value || '';
    var el = $(which === 'from' ? 'lav2From' : 'lav2To');
    if (!el || !el.value) return;
    var period = inferPeriod(which === 'from' ? el.value : (f || el.value), which === 'to' ? el.value : (to || el.value));
    el.value = which === 'from' ? snapStart(el.value, period) : snapEnd(el.value, period);
  }
  /** 快捷周期：本年 / 本季度 / 本月（按今天所在的自然周期填充） */
  function quickPeriod(kind) {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth() + 1;
    var f, to;
    if (kind === 'quarter') {
      var q = Math.floor((m - 1) / 3);
      var s = q * 3 + 1, e = q * 3 + 3;
      f = y + '-' + pad2(s) + '-01';
      to = y + '-' + pad2(e) + '-' + pad2(new Date(y, e, 0).getDate());
    } else if (kind === 'month') {
      f = y + '-' + pad2(m) + '-01';
      to = y + '-' + pad2(m) + '-' + pad2(new Date(y, m, 0).getDate());
    } else {
      f = y + '-01-01';
      to = y + '-12-31';
    }
    var a = $('lav2From'), b = $('lav2To');
    if (a) a.value = f;
    if (b) b.value = to;
  }
  /* ==================== 导出 ==================== */
  function cohortRow(t) {
    var coh = t.result && t.result.cohort;
    if (!coh) return ['死于所报癌种（队列）', '—'];
    return ['死于所报癌种（队列）', coh.matched + ' 例，占队列 ' + pct(coh.cards > 0 ? coh.matched / coh.cards * 100 : null)];
  }
  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) { toastMsg('导出失败，请重试', 'error'); return false; }
  }
  function exportCsv(t) {
    var r = t.result;
    var rows = [
      ['死亡与发病对照分析结果'],
      ['标题', titleText(t)],
      ['关联ID', t.id],
      ['统计时间', t.dateFrom + ' ~ ' + t.dateTo],
      ['限定地区', regionText(t)],
      ['限定癌种', cancerText(t)],
      ['死亡口径', deathScopeText(t)],
      ['统计口径', timeScopeText(t)],
      cohortRow(t),
      ['计算时间', t.calcAt],
      ['审核状态', t.status],
      (t.manual && t.result.base ? ['数值修正', '死亡 ' + t.result.base.deaths + ' → ' + t.manual.deaths + '，发病 ' + t.result.base.cards + ' → ' + t.manual.cards + '（人工修正）'] : []),
      [],
      ['总体', '死亡数', '发病数', '病死率'],
      ['', r.total.deaths, r.total.cards, pct(r.total.cfr)],
    ];
    rows.push([]); rows.push(['癌种', '死亡数', '发病数', '病死率']);
    r.cancers.forEach(function (c) { rows.push([c.cancer, c.deaths, c.cards, pct(c.cfr)]); });
    rows.push([]); rows.push(['分析报告', plainReportText(r)]);
    var csv = '\uFEFF' + rows.map(function (r2) { return r2.map(csvCell).join(','); }).join('\r\n');
    if (download('对照分析_' + t.id + '_' + dateStamp() + '.csv', csv)) toastMsg('已导出结果表格');
  }

  function docCss() {
    return 'body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;font-size:13px;line-height:1.8;color:#1f2329;padding:28px 34px}' +
      'h1{font-size:19px;text-align:center;margin:0 0 4px}' +
      '.meta{text-align:center;color:#64748b;font-size:12px;margin-bottom:16px}' +
      'h3{font-size:14px;margin:16px 0 8px;padding-left:8px;border-left:3px solid #2f6feb}' +
      'table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0}' +
      'th,td{border:1px solid #cbd5e1;padding:6px 9px;text-align:left}' +
      'th{background:#f1f5f9;font-weight:600}' +
      'td.k{background:#f8fafc;width:110px}' +
      '.concl{background:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #2f6feb;padding:10px 12px}';
  }
  function hTable(head, rows) {
    return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }
  function kvTable(pairs) {
    return '<table><tbody>' + pairs.map(function (p) {
      return '<tr><td class="k">' + esc(p[0]) + '</td><td>' + esc(p[1]) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function docHead(title) {
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(title) +
      '</title><style>' + docCss() + '</style></head><body>';
  }
  function kvWithManual(t, r, kv) {
    if (t.manual && r.base) {
      kv.push(['数值修正', '死亡 ' + r.base.deaths + ' → ' + t.manual.deaths + '，发病 ' + r.base.cards + ' → ' + t.manual.cards + '（人工修正）']);
    }
    return kv;
  }
  function resultDocHtml(t) {
    var r = t.result;
    return docHead('死亡与发病对照分析结果') +
      '<h1>死亡与发病对照分析结果</h1>' +
      '<div class="meta">' + esc(t.id) + ' · ' + esc(t.dateFrom) + ' ~ ' + esc(t.dateTo) +
      ' · 计算 ' + esc(t.calcAt) + ' · ' + esc(t.status) + '</div>' +
      '<h3>总体结果</h3>' + kvTable(kvWithManual(t, r, [
        ['统计时间', t.dateFrom + ' ~ ' + t.dateTo],
        ['限定地区', regionText(t)],
        ['限定癌种', cancerText(t)],
        ['死亡口径', deathScopeText(t)],
        ['统计口径', timeScopeText(t)],
        cohortRow(t),
        ['死亡数 / 发病数 / 病死率', r.total.deaths + ' / ' + r.total.cards + ' / ' + pct(r.total.cfr)],
        ['计算时间', t.calcAt],
        ['审核状态', t.status],
      ])) +
      '<h3>癌种对照</h3>' + hTable(['癌种', '死亡数', '发病数', '病死率'],
        r.cancers.map(function (c) { return [c.cancer, c.deaths, c.cards, pct(c.cfr)]; })) +
      '<h3>分析结论</h3><div class="concl">' + esc(reportConclusion(r)) + '</div>' +
      '</body></html>';
  }
  function reportDocHtml(t) {
    var r = t.result;
    return docHead('死亡与发病对照分析综合报告') +
      '<h1>死亡与发病对照分析综合报告</h1>' +
      '<div class="meta">' + esc(t.id) + ' · 生成时间 ' + esc(nowStr()) + '</div>' +
      '<h3>一、分析概况</h3>' + kvTable(kvWithManual(t, r, [
        ['标题', titleText(t)],
        ['关联ID', t.id],
        ['统计时间', t.dateFrom + ' ~ ' + t.dateTo],
        ['限定地区', regionText(t)],
        ['限定癌种', cancerText(t)],
        ['死亡口径', deathScopeText(t)],
        ['统计口径', timeScopeText(t)],
        cohortRow(t),
        ['死亡数 / 发病数 / 病死率', r.total.deaths + ' / ' + r.total.cards + ' / ' + pct(r.total.cfr)],
        ['计算时间', t.calcAt],
        ['审核状态', t.status],
      ])) +
      '<h3>三、结论与建议</h3><div class="concl">' + esc(reportConclusion(r)) + '</div>' +
      '</body></html>';
  }

  function loadPdfLibs() {
    if (window.__lav2PdfReady) return window.__lav2PdfReady;
    window.__lav2PdfReady = new Promise(function (resolve, reject) {
      var base = '/death-monitor/node_modules/';
      var urls = [base + 'html2canvas/dist/html2canvas.min.js', base + 'jspdf/dist/jspdf.umd.min.js'];
      var n = 0;
      urls.forEach(function (u) {
        var s = document.createElement('script');
        s.src = u;
        s.onload = function () { if (++n === urls.length) resolve(); };
        s.onerror = reject;
        document.head.appendChild(s);
      });
    });
    return window.__lav2PdfReady;
  }
  function htmlToPdfFile(html, filename) {
    toastMsg('正在生成 PDF…');
    return loadPdfLibs().then(function () {
      var holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:720px;background:#fff;' +
        'color:#111;font:13px/1.75 "Microsoft YaHei",sans-serif;padding:24px';
      holder.innerHTML = html.replace(/^[\s\S]*<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
      document.body.appendChild(holder);
      return window.html2canvas(holder, { scale: 2, backgroundColor: '#ffffff' }).then(function (canvas) {
        document.body.removeChild(holder);
        var Ctor = window.jspdf && window.jspdf.jsPDF;
        if (!Ctor) throw new Error('jsPDF 未就绪');
        var pdf = new Ctor({ unit: 'pt', format: 'a4' });
        var pageW = pdf.internal.pageSize.getWidth();
        var pageH = pdf.internal.pageSize.getHeight();
        var imgW = pageW - 48;
        var imgH = canvas.height * (imgW / canvas.width);
        var img = canvas.toDataURL('image/jpeg', 0.92);
        var rendered = 0, page = 0;
        while (rendered < imgH - 1) {
          if (page > 0) pdf.addPage();
          pdf.addImage(img, 'JPEG', 24, 24 - rendered, imgW, imgH);
          rendered += pageH - 48;
          page++;
          if (page > 30) break;
        }
        pdf.save(filename);
        return true;
      });
    }).catch(function () {
      toastMsg('PDF 生成失败，请重试', 'error');
      return false;
    });
  }
  function exportPdf(t) {
    htmlToPdfFile(resultDocHtml(t), '对照分析_' + t.id + '_' + dateStamp() + '.pdf')
      .then(function (ok) { if (ok) toastMsg('已导出结果 PDF'); });
  }
  function reportPdf(t) {
    htmlToPdfFile(reportDocHtml(t), '对照分析报告_' + t.id + '_' + dateStamp() + '.pdf')
      .then(function (ok) { if (ok) toastMsg('已导出综合报告 PDF'); });
  }
  function reportWord(t) {
    if (download('对照分析报告_' + t.id + '_' + dateStamp() + '.doc', reportDocHtml(t), 'application/msword')) {
      toastMsg('已导出综合报告 Word');
    }
  }

  /* ==================== 样式 ==================== */
  function injectStyle() {
    if ($('lav2-style')) return;
    var style = document.createElement('style');
    style.id = 'lav2-style';
    style.textContent = [
      '.lav2-page{display:flex;flex-direction:column;gap:12px}',

      /* 顶部栏 */
      '.lav2-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '.lav2-top-sp{flex:1}',
      '.lav2-kw{flex:1;min-width:220px;max-width:420px;padding:6px 10px;border:1px solid #d0d7de;border-radius:6px;font-size:13px}',
      '.lav2-inp{width:100%;max-width:520px;padding:6px 10px;border:1px solid #d0d7de;border-radius:6px;font-size:13px}',
      '.lav2-title{font-weight:600;color:#1f2329;max-width:320px}',
      '.lav2-modal-sm{width:560px}',
      '.lav2-readonly{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;font-size:12.5px}',
      '.lav2-readonly>div{display:flex;gap:8px;align-items:baseline}',
      '.lav2-readonly span{flex:0 0 64px;color:#8b949e}',
      '.lav2-readonly b{font-weight:500;color:#1f2329}',
      '.lav2-status{padding:6px;border:1px solid #d0d7de;border-radius:6px;font-size:13px;background:#fff}',
      '.lav2-count{font-size:12.5px;color:#57606a}',
      '.lav2-build{color:#b9c2cc;font-size:11px;margin-left:10px}',

      /* 任务列表 */
      '.lav2-rowlink{cursor:pointer}',
      '.lav2-rowlink:hover{background:#f6f9fd}',
      '.lav2-ops{white-space:nowrap}',
      '.lav2-mini{font-size:12.5px}',
      '.lav2-cfr{font-weight:600;color:#c2410c}',

      /* 报告头 */
      '.lav2-panel{background:#fff;border:1px solid #d0d7de;border-radius:8px;padding:14px 16px}',
      '.lav2-head-panel{padding:12px 16px}',
      '.lav2-dhead{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}',
      '.lav2-dtitle{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:650}',
      '.lav2-dmeta{font-size:12.5px;color:#57606a;margin-top:4px}',
      '.lav2-dops{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '.lav2-del{color:#c0392b}',
      '.lav2-badge{font-size:11px;padding:1px 8px;border-radius:10px;white-space:nowrap}',
      '.lav2-ok{background:#e6f6ec;color:#1a7f37}',
      '.lav2-wait{background:#fff4d6;color:#9a6700}',
      '.lav2-locate{background:#eef4ff;border:1px solid #c9dcf8;border-radius:6px;padding:7px 10px;font-size:12.5px;color:#244765;display:flex;gap:10px;align-items:center;flex-wrap:wrap;width:fit-content}',
      '.lav2-locate button{border:0;background:none;color:#2f6feb;cursor:pointer;font-size:12.5px;padding:0}',

      /* 指标带 */
      '.lav2-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}',
      '.lav2-stat{background:#fff;border:1px solid #d0d7de;border-radius:8px;padding:16px 18px}',
      '.lav2-stat b{font-size:30px;font-weight:700;letter-spacing:.5px}',
      '.lav2-stat span{display:block;font-size:12.5px;color:#57606a;margin-top:4px}',
      '.lav2-stat.hot{border-color:#f3c6ad;background:#fffaf7}',
      '.lav2-stat.hot b{color:#c2410c}',
      '.lav2-stat.ok{border-color:#bfe3cd;background:#f7fcf9}',
      '.lav2-stat.ok b{color:#1a7f37}',

      /* 表格区 */
      '.lav2-bt{font-size:14px;font-weight:600;margin-bottom:8px}',
      '.lav2-bt-sub{font-weight:400;font-size:12px;color:#8b949e;margin-left:8px}',
      '.lav2-cnum{font-weight:600}',
      '.lav2-cbar{display:block;width:120px;max-width:100%;height:4px;background:#eef1f4;border-radius:2px;margin-top:4px}',
      '.lav2-cbar i{display:block;height:100%;border-radius:2px}',
      '.lav2-cbar.d i{background:#2f6feb}',
      '.lav2-cbar.c i{background:#2ea44f}',
      '.lav2-chart{width:100%;height:auto;display:block;margin-top:2px}',
      '.lav2-legend{display:flex;gap:16px;font-size:12px;color:#57606a;margin:0 0 6px 4px}',
      '.lav2-legend span{display:flex;align-items:center;gap:5px}',
      '.lav2-legend i{width:10px;height:10px;border-radius:2px;display:block}',
      '.lav2-legend i.bd{background:#2f6feb}',
      '.lav2-legend i.bc{background:#2ea44f}',
      '.lav2-legend i.bl{background:#c2410c;height:3px;width:14px;border-radius:0}',
      '.lav2-ratio{display:inline-block;width:64px;height:6px;background:#eef1f4;border-radius:3px;margin-right:6px;vertical-align:2px;position:relative}',
      '.lav2-ratio i{position:absolute;left:0;top:0;bottom:0;background:#2f6feb;border-radius:3px;display:block}',
      '.lav2-rowhot{background:#fff8e1!important}',
      '.lav2-dim{color:#8b949e;font-size:12px;white-space:nowrap}',
      '.lav2-none{color:#8b949e;font-size:12.5px}',
      '.lav2-match{color:#1a7f37;font-weight:500}',
      '.lav2-recs{max-height:480px;overflow:auto;border:1px solid #eef1f4;border-radius:6px;padding:10px 12px}',
      '.lav2-recs .lav2-bt2{margin:0 0 6px}',
      '.lav2-recs-gap{margin-top:16px!important}',
      '.lav2-duo{display:grid;grid-template-columns:1.1fr .9fr;gap:12px;align-items:start}',
      '@media (max-width:1100px){.lav2-duo{grid-template-columns:1fr}}',
      '.lav2-report{display:flex;flex-direction:column;gap:10px}',
      '.lav2-rst{font-size:13px;font-weight:600;margin-bottom:4px}',
      '.lav2-report p{margin:0 0 6px;font-size:13px;line-height:1.9;color:#1f2329}',
      '.lav2-empty{padding:64px 20px;text-align:center;color:#8b949e}',
      '.lav2-empty b{display:block;font-size:15px;color:#57606a;margin-bottom:16px;font-weight:500}',

      /* 导出菜单 */
      '.lav2-menu-wrap{position:relative}',
      '.lav2-menu{position:absolute;right:0;top:110%;background:#fff;border:1px solid #d0d7de;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.14);min-width:150px;z-index:60;overflow:hidden;display:flex;flex-direction:column}',
      '.lav2-menu[hidden]{display:none}',
      '.lav2-menu button{border:0;background:none;text-align:left;padding:9px 14px;font-size:13px;cursor:pointer}',
      '.lav2-menu button:hover{background:#f3f6fa}',

      /* 弹窗 */
      '.lav2-overlay{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:200;display:flex;align-items:center;justify-content:center}',
      '.lav2-modal{width:860px;max-width:94vw;background:#fff;border-radius:10px;overflow:hidden;display:flex;flex-direction:column;max-height:90vh}',
      '.lav2-mhead{display:flex;justify-content:space-between;align-items:center;padding:13px 18px;border-bottom:1px solid #eef1f4;font-weight:600;font-size:15px}',
      '.lav2-mbody{padding:16px 18px;display:flex;flex-direction:column;gap:16px;overflow:auto}',
      '.lav2-timecol{display:flex;flex-direction:column;gap:8px;flex:1;min-width:0;align-items:flex-start}',
      '.lav2-quickrow{display:flex;gap:6px}',
      '.lav2-qchip{padding:4px 14px;border:1px solid #d0d7de;border-radius:14px;background:#fff;font-size:12.5px;cursor:pointer;color:#244765}',
      '.lav2-qchip:hover{border-color:#2f6feb;color:#2f6feb}',
      '.lav2-daterow{display:flex;gap:8px;align-items:center}',
      '.lav2-tsrow{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '.lav2-tslab{font-size:12.5px;color:#8b949e;margin-right:2px}',
      '.lav2-frow{display:flex;align-items:center;gap:14px;flex-wrap:wrap}',
      '.lav2-frow.ftop{align-items:flex-start}',
      '.lav2-fl{flex:0 0 76px;font-size:13px;color:#57606a;text-align:right}',
      '.lav2-radios{display:flex;gap:8px}',
      '.lav2-rchip{display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border:1px solid #d0d7de;border-radius:6px;font-size:13px;cursor:pointer;background:#fff}',
      '.lav2-rchip:has(input:checked){border-color:#2f6feb;background:#f3f8ff;color:#1d4ed8;font-weight:600}',
      '.lav2-mbody input[type=date]{padding:6px;border:1px solid #d0d7de;border-radius:6px}',
      '.lav2-msep{color:#8b949e;font-size:12px}',
      '.lav2-scope-col{display:flex;flex-direction:column;gap:8px;flex:1;min-width:0;align-items:flex-start}',
      '.lav2-selcol{display:flex;flex-direction:column;align-items:flex-start;gap:0;flex:1;min-width:0}',
      '.lav2-ms-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:280px;max-width:100%;padding:6px 12px;border:1px solid #d0d7de;border-radius:6px;background:#fff;font-size:13px;cursor:pointer}',
      '.lav2-ms-btn:hover{border-color:#2f6feb}',
      '.lav2-ms-menu{margin-top:8px;border:1px solid #d0d7de;border-radius:8px;background:#fff;padding:6px;width:100%;max-width:560px;display:grid;grid-template-columns:repeat(3,1fr);gap:2px}',
      '.lav2-ms-menu[hidden]{display:none}',
      '.lav2-ms-menu label{display:flex;align-items:center;gap:6px;padding:6px 8px;font-size:12.5px;border-radius:6px;cursor:pointer}',
      '.lav2-ms-menu label:hover{background:#f3f6fa}',
      '.lav2-casc{margin-top:8px;border:1px solid #d0d7de;border-radius:8px;background:#fff;width:100%;max-width:560px;display:flex;flex-direction:column;overflow:hidden}',
      '.lav2-casc-cols{display:flex;min-height:190px}',
      '.lav2-casc-col{flex:1;max-height:220px;overflow:auto;border-right:1px solid #eef1f4}',
      '.lav2-casc-col:last-child{border-right:0}',
      '.lav2-casc-item{padding:8px 12px;font-size:13px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px}',
      '.lav2-casc-item:hover{background:#f3f6fa}',
      '.lav2-casc-item.on{background:#eef4ff;color:#1d4ed8;font-weight:600}',
      '.lav2-casc-n{color:#8b949e;font-size:11.5px}',
      '.lav2-casc-foot{border-top:1px solid #eef1f4;padding:8px 10px;text-align:right}',
      '.lav2-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
      '.lav2-tag{display:inline-flex;align-items:center;gap:6px;background:#eef4ff;color:#244765;border:1px solid #c9dcf8;border-radius:12px;padding:3px 10px;font-size:12.5px}',
      '.lav2-tag i{cursor:pointer;color:#57606a;font-style:normal}',
      '.lav2-tag i:hover{color:#c0392b}',
      '.lav2-fnote{font-size:12px;color:#9a6700;background:#fff8e6;border-radius:6px;padding:7px 10px;margin:0}',
      '.lav2-fdiv{height:1px;background:#eef1f4;margin:2px 0}',
      '.lav2-numrow{display:flex;gap:16px;align-items:center;flex-wrap:wrap}',
      '.lav2-num{display:flex;align-items:center;gap:6px;font-size:13px;color:#57606a}',
      '.lav2-num input{width:90px;padding:6px;border:1px solid #d0d7de;border-radius:6px}',
      '.lav2-cfrprev{font-size:13px;color:#57606a}',
      '.lav2-cfrprev b{color:#c2410c;font-weight:650}',
      '.lav2-numhint{font-size:12px;color:#8b949e}',
      '.lav2-manual{background:#fff8e6;border:1px solid #f3e2b3;border-radius:6px;padding:6px 10px;font-size:12.5px;color:#9a6700}',
      '.lav2-mfoot{padding:12px 18px;border-top:1px solid #eef1f4;display:flex;justify-content:flex-end;gap:8px}',
      '.lav2-x{border:0;background:none;font-size:18px;color:#8b949e;cursor:pointer}',
    ].join('');
    document.head.appendChild(style);
  }

  /* ==================== 路由接入 ==================== */
  injectStyle();
  var baseRender = window.renderPage;
  window.renderPage = function (id) {
    if (id === PAGE_ID) { paint(); return; }
    return baseRender ? baseRender.apply(this, arguments) : undefined;
  };
  window.addEventListener('hashchange', function () {
    if (decodeURIComponent(location.hash.slice(1)) === PAGE_ID) {
      if (typeof window.navigateTo === 'function') window.navigateTo(PAGE_ID);
      else paint();
    }
  });
  document.addEventListener('click', function (e) {
    var el = e.target;
    var inSel = !!(el && el.closest && el.closest('.lav2-selcol'));
    if (!(el && el.closest && el.closest('.lav2-menu-wrap'))) closeMenu();
    if (!inSel) { closeMs(); closeCascade(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      /* 面板打开时 Esc 只关面板，不误关整个弹窗 */
      var casc = $('lav2RCasc');
      if (casc && !casc.hidden) { closeCascade(); return; }
      var cm = $('lav2MsC');
      if (cm && !cm.hidden) { closeMs(); return; }
      if (FORM.open) closeForm();
      else closeMenu();
    }
  });

  /* ==================== 对外 API ==================== */
  window.LAV2 = {
    open: open,
    backToList: backToList,
    openForm: openForm,
    closeForm: closeForm,
    toggleMs: toggleMs,
    msLabel: msLabel,
    toggleCascade: toggleCascade,
    cascCity: cascCity,
    cascPick: cascPick,
    rmvRegion: rmvRegion,
    saveForm: saveForm,
    setKw: setKw,
    setKwFromLoc: setKwFromLoc,
    setStatus: setStatus,
    auditTask: auditTask,
    delTask: delTask,
    toggleMenu: toggleMenu,
    menuAct: menuAct,
    cfrPrev: cfrPrev,
    snapDate: snapDate,
    quickPeriod: quickPeriod,
    exportCsv: exportCsv,
    exportPdf: exportPdf,
    reportPdf: reportPdf,
    reportWord: reportWord,
    paint: paint,
    /* 调试 / 自动化测试用（只读） */
    _debug: {
      getTasks: function () { ensureStore(); return S.tasks; },
      computeTask: computeTask,
      loadDeaths: loadDeaths,
      loadCards: loadCards,
      demoDeaths: function () { return DEMO_DEATHS.length; },
      demoCards: function () { return DEMO_CARDS.length; },
      resetStore: function () {
        try { window.localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
        S = buildSeed(); persist();
        VIEW = { mode: 'list', taskId: '' }; Q = { kw: '', status: '' };
        paint();
      },
    },
  };
})();