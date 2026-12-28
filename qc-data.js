/* ============================================================================
 * qc-data.js — 质控管理 · 数据脊柱（唯一数据源）
 *
 * 设计铁律：
 *   1. 本文件是质控管理五层模块的唯一数据来源。所有页面（看板 / 被质控数据 /
 *      规则与问题）的数字都必须取自 window.qcSpine，禁止在页面层另建 mock，
 *      否则「总览 82.6%」与下钻明细必然对不上。
 *   2. 数据生成全部由确定性种子（seed）驱动，同一入参永远得到同一结果，
 *      刷新页面数字不变，下钻可复现。
 *   3. 脊柱只回答三件事：指标算得对不对（分子/分母）、哪些病例被质控、
 *      依据哪条规则判成异常。整改闭环部分的台账另见 qc-loop.js。
 *
 * 暴露：window.qcSpine
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 0. 基础工具（确定性） ==================== */

  /* 字符串 → 32 位整数种子，保证同一 key 每次得到同一结果 */
  function hash(s) {
    var h = 2166136261, i;
    s = String(s == null ? '' : s);
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function seedOf(s) { return hash(s); }
  /* 0~1 之间的确定性伪随机数 */
  function rnd01(s) { return (hash(s) % 100000) / 100000; }
  /* 由 seed 在 [a,b] 取整 */
  function rndInt(s, a, b) { return a + (hash(s) % (b - a + 1)); }
  function pick(list, s) { return list[hash(s) % list.length]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmt(n) { return Number(n || 0).toLocaleString('zh-CN'); }
  /* 保留 1 位小数 */
  function f1(v) { return (Math.round(Number(v || 0) * 10) / 10).toFixed(1); }
  /* 百分数字符串 */
  function pc(v) { return f1(v) + '%'; }
  /* 比率 → 百分数（0~100） */
  function rate(num, den) { return den > 0 ? num / den * 100 : 0; }

  /* ---------- 0b. 报告期（统计年度）绑定 ----------
   * 审核结论 P0-02：原来前端年度只是页面状态，所有跨年记录都被当成同一统计期。
   * 现在全站数字与病例日期都锚定在当前报告期：
   *   · 分母/分子/判定抽样种子含报告期 → 换年度结果确实变化；
   *   · 病例诊疗日期落在报告期年内（diagDateOf）；
   *   · 同比 = 上一自然年度、同机构、同癌种口径的真实计算（不再是种子漂移）。
   * 正式接入后由后台按考核周期下发报告期，前端 setPeriod 只是同一入口。 */
  var PERIOD = '2026';
  function setPeriod(y) {
    y = String(y == null ? '' : y);
    if (!/^\d{4}$/.test(y)) return false;
    if (y === PERIOD) return true;
    PERIOD = y; clearPure(); resetCaseCache(); PROBLEM_CACHE = null;
    return true;
  }
  function getPeriod() { return PERIOD; }
  /* 以指定年度口径求一次汇总：期间临时切换报告期，返回后即还原（纯函数用法）。 */
  function forYear(year, fn) {
    var old = PERIOD; PERIOD = String(year);
    try { return fn(); } finally { PERIOD = old; }
  }
  function aggForYear(indId, orgIds, cancerIds, year) {
    return forYear(year, function () { return agg(indId, orgIds, cancerIds); });
  }

  /* ==================== 0b. 纯函数结果缓存 ====================
   * 本文件所有数据都由确定性种子推导：同一入参永远得到同一结果。
   * 而一次页面渲染里这些纯函数会被重复调用几十万遍 ——
   *   · 每个病例都要算「本机构该癌种的水平」和「区域平均」，
   *     区域平均又把 18 家机构 × 该癌种全部重算一遍；
   *   · 病例列表先生成全量做页签计数，再生成全量做分页。
   * 于是「六大绩效质控」一次点击要 500~600ms，全部浪费在重算上。
   *
   * pure() 只省重算，不改变任何一个数字（同键必返回同一对象），
   * 也不改变判定顺序。调试可用 qcSpine._reset() 整体作废缓存。
   *
   * 用法：在文件末尾的「缓存装配」处统一包一层，函数体本身保持原样，
   * 便于对照口径；调用方一律按普通函数使用。 */
  function newCache() { return Object.create(null); }
  function pure(fn, keyOf) {
    var store = newCache();
    PURE_STORES.push(store);
    return function () {
      var key = keyOf.apply(null, arguments);
      var v = store[key];
      if (v === undefined) v = store[key] = fn.apply(null, arguments);
      return v;
    };
  }
  /* 三主键（指标 × 机构 × 癌种）是绝大多数的缓存键形态 */
  function k3(a, b, c) { return a + '|' + b + '|' + c; }
  /* 机构/癌种数组进键：null（=全省/全部癌种）与显式全集要区分开也无妨，
     它们本来就走同一算法，只是别把数组直接拼成 "[object Object]" */
  function kList(l) { return l == null ? '*' : (l.length ? l.join(',') : '-'); }
  var PURE_STORES = [];
  function clearPure() {
    /* 逐键删除而不是换掉对象：pure() 闭包持有的是同一个 store 引用 */
    for (var i = 0; i < PURE_STORES.length; i++) {
      var s = PURE_STORES[i];
      for (var k in s) delete s[k];
    }
  }

  /* ==================== 1. 区域 / 机构 / 癌种 主数据 ==================== */

  /* 江西省 11 个设区市 + 区县。
     2026-10-12 区县列表改为与 app.html 的 regionData（省→市→区县→街道→社区 五级树）
     完全一致 —— 原来两套口径有 8 个市对不上（如南昌 regionData 有「南昌县/进贤县/
     安义县/红谷滩区」，本文件没有），会导致级联筛选选出的区县与机构无法对应。
     机构 ORGS[].county 均已校验落在下面的列表内。 */
  var CITIES = [
    { code: '360100', name: '南昌市', counties: ['东湖区', '西湖区', '青云谱区', '青山湖区', '红谷滩区', '新建区', '南昌县', '进贤县', '安义县'] },
    { code: '360200', name: '景德镇市', counties: ['珠山区', '昌江区', '乐平市'] },
    { code: '360300', name: '萍乡市', counties: ['安源区', '湘东区', '上栗县'] },
    { code: '360400', name: '九江市', counties: ['浔阳区', '濂溪区', '柴桑区', '瑞昌市'] },
    { code: '360500', name: '新余市', counties: ['渝水区', '分宜县'] },
    { code: '360600', name: '鹰潭市', counties: ['月湖区', '余江区', '贵溪市'] },
    { code: '360700', name: '赣州市', counties: ['章贡区', '南康区', '赣县区', '瑞金市'] },
    { code: '360800', name: '吉安市', counties: ['吉州区', '青原区', '永新县', '井冈山市'] },
    { code: '360900', name: '宜春市', counties: ['袁州区', '樟树市', '丰城市', '高安市'] },
    { code: '361000', name: '抚州市', counties: ['临川区', '东乡区', '南城县'] },
    { code: '361100', name: '上饶市', counties: ['信州区', '广丰区', '婺源县', '鄱阳县'] }
  ];

  /* 医疗机构（三级医院为主，国考六项考核单元）。
     county 为该院所在区县（真实属地），用于「设区市 → 区县」两级筛选：
     选到区县时只统计该区县内的机构。区县名与 CITIES[].counties 同一套口径。 */
  var ORGS = [
    { id: 'ORG-01', code: '994701', name: '江西省肿瘤医院', city: '360100', county: '青山湖区', level: '省级三甲', type: '专科' },
    { id: 'ORG-02', code: '994712', name: '南昌大学第一附属医院', city: '360100', county: '东湖区', level: '省级三甲', type: '综合' },
    { id: 'ORG-03', code: '994723', name: '南昌大学第二附属医院', city: '360100', county: '西湖区', level: '省级三甲', type: '综合' },
    { id: 'ORG-04', code: '994734', name: '江西省人民医院', city: '360100', county: '东湖区', level: '省级三甲', type: '综合' },
    { id: 'ORG-05', code: '994745', name: '赣州市人民医院', city: '360700', county: '章贡区', level: '市级三甲', type: '综合' },
    { id: 'ORG-06', code: '994756', name: '赣南医科大学第一附属医院', city: '360700', county: '章贡区', level: '市级三甲', type: '综合' },
    { id: 'ORG-07', code: '994767', name: '九江市第一人民医院', city: '360400', county: '浔阳区', level: '市级三甲', type: '综合' },
    { id: 'ORG-08', code: '994778', name: '宜春市人民医院', city: '360900', county: '袁州区', level: '市级三甲', type: '综合' },
    { id: 'ORG-09', code: '994789', name: '上饶市人民医院', city: '361100', county: '信州区', level: '市级三甲', type: '综合' },
    { id: 'ORG-10', code: '994790', name: '吉安市中心人民医院', city: '360800', county: '吉州区', level: '市级三甲', type: '综合' },
    { id: 'ORG-11', code: '994801', name: '抚州市第一人民医院', city: '361000', county: '临川区', level: '市级三甲', type: '综合' },
    { id: 'ORG-12', code: '994812', name: '萍乡市人民医院', city: '360300', county: '安源区', level: '市级三甲', type: '综合' },
    { id: 'ORG-13', code: '994823', name: '景德镇市第一人民医院', city: '360200', county: '珠山区', level: '市级三甲', type: '综合' },
    { id: 'ORG-14', code: '994834', name: '新余市人民医院', city: '360500', county: '渝水区', level: '市级三甲', type: '综合' },
    { id: 'ORG-15', code: '994845', name: '鹰潭市人民医院', city: '360600', county: '月湖区', level: '市级三甲', type: '综合' },
    { id: 'ORG-16', code: '994856', name: '南昌市第三医院', city: '360100', county: '西湖区', level: '市级三甲', type: '综合' },
    { id: 'ORG-17', code: '994867', name: '赣州市肿瘤医院', city: '360700', county: '南康区', level: '市级二甲', type: '专科' },
    { id: 'ORG-18', code: '994878', name: '九江市第三人民医院', city: '360400', county: '濂溪区', level: '市级二甲', type: '综合' }
  ];
  /* 医院简称：被质控数据列表里「医院」列按「简称（机构编码）」显示，
     与登记系统台账口径一致；全称仍用于筛选、详情页与导出。 */
  var ORG_SHORT = {
    'ORG-01': '省肿瘤', 'ORG-02': '南大一附', 'ORG-03': '南大二附', 'ORG-04': '省人民',
    'ORG-05': '赣州人民', 'ORG-06': '赣医一附', 'ORG-07': '九江一院', 'ORG-08': '宜春人民',
    'ORG-09': '上饶人民', 'ORG-10': '吉安中心', 'ORG-11': '抚州一院', 'ORG-12': '萍乡人民',
    'ORG-13': '景德镇一院', 'ORG-14': '新余人民', 'ORG-15': '鹰潭人民', 'ORG-16': '南昌三院',
    'ORG-17': '赣州肿瘤', 'ORG-18': '九江三院'
  };
  ORGS.forEach(function (o) { o.short = ORG_SHORT[o.id] || o.name; });

  /* 10 个癌种（国考六项覆盖范围）。
     code：指标编码里的癌种段（CA-<code>-<序号>），与《肿瘤专业医疗质量控制指标》
     的 CA-LC / CA-BC / CA-TC 命名一致，用于被质控数据列表的「指标 / 编码」列。 */
  var CANCERS = [
    { id: 'C50', code: 'BC', name: '乳腺癌', short: '乳腺', icd: 'C50' },
    { id: 'C34', code: 'LC', name: '肺癌', short: '肺', icd: 'C34' },
    { id: 'C22', code: 'HC', name: '肝癌', short: '肝', icd: 'C22' },
    { id: 'C53', code: 'CC', name: '宫颈癌', short: '宫颈', icd: 'C53' },
    { id: 'C16', code: 'GC', name: '胃癌', short: '胃', icd: 'C16' },
    { id: 'C18', code: 'CRC', name: '结直肠癌', short: '结直肠', icd: 'C18–C20' },
    { id: 'C15', code: 'EC', name: '食管癌', short: '食管', icd: 'C15' },
    { id: 'C73', code: 'TC', name: '甲状腺癌', short: '甲状腺', icd: 'C73' },
    { id: 'C61', code: 'PCA', name: '前列腺癌', short: '前列腺', icd: 'C61' },
    { id: 'C64', code: 'RC', name: '肾癌', short: '肾', icd: 'C64' }
  ];

  /* ==================== 2. ① 诊疗过程与单病种质控 · 国考六项 ==================== */

  /* 指标定义：分子分母口径按《国家三级公立医院绩效监测操作手册（2025版）》第 10.2 节
     （印刷页 27—30）与《肿瘤专业医疗质量控制指标（2023年版）》（国卫办医政函〔2023〕66号）
     逐癌种校正；口径与计算方式不在界面展示，唯一载体是《六大绩效质控_口径与计算规则.md》。
   *
   * 【2026-10-21 达标线语义修正】原来用 base（生成用的实测中心值）当达标线，
   * 国考并没有绝对达标线，于是"达标灯"实际是在跟一个 mock 数比高低。现在拆开：
   *   base      当前实测基准值 —— 只用于生成数据，不再是考核线；
   *   passLine  考核/达标线，由 passSrc（default 时即 base，见 l1PassLineOf）；
   *   passSrc   达标线来源：national 国家参考值 / province 省中位数 / hospital 本院基期值
   *             （手册未发布绝对合格线，来源为 national 时同样只是"待批准的本地参考值"）；
   *   basis     达标线依据出处，仅存文档与内部追溯，不在结果页展示。
   * 判定一律走 l1Pass / l1Gap，不再直接拿 i.base 比。 */
  var OFFICIAL_BASE = '《国家三级公立医院绩效监测操作手册（2025版）》第10.2节（印刷页27—30）；指标定义参见《肿瘤专业医疗质量控制指标（2023年版）》（国卫办医政函〔2023〕66号）。国考为"逐步提高/降低"改进导向，未发布绝对合格线；本系统达标线为本地设定参考值，未经主管部门批准前不得作为"国家达标"结论。';
  var L1_IND = [
    {
      id: 'NQ-01', name: '首次治疗前临床分期评估率', short: '临床分期评估率', dir: 'up', base: 86.4,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '分期体系按癌种：肝细胞癌 CNLC、肝内胆管癌/多数癌种 TNM、宫颈癌 FIGO。',
      def: '监测年度内首次接受抗肿瘤治疗前完成临床分期评估的患者占同期首次治疗患者的比例。',
      num: '首次抗肿瘤治疗前按癌种对应分期体系（TNM/CNLC/FIGO）完成临床分期评估的病例数',
      den: '同期首次接受抗肿瘤治疗的病例数',
      denIncl: '同期首次接受抗肿瘤治疗（手术/化疗/放疗/靶向/免疫/内分泌治疗）的病例，同一患者同一癌种只计首次治疗',
      denExcl: '非首次治疗、复查随访、复发/转移后再治疗（归入后续治疗质控）、病理为良性或交界性；仅诊断性检查/活检不算首次抗肿瘤治疗',
      cancers: ['C50', 'C34', 'C22', 'C53', 'C16', 'C18', 'C15', 'C73', 'C61', 'C64'],
      src: '云健康 · 电子病历 / 病案首页',
      ruleVer: 'V2026.3'
    },
    {
      id: 'NQ-02', name: '首次非手术治疗前病理学诊断率', short: '病理学诊断率', dir: 'up', base: 91.2,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '肝癌队列官方限定为肝内胆管癌（ICC），不是全部肝癌；ICC 非手术治疗含 TACE/消融等局部治疗。',
      def: '首次接受非手术抗肿瘤治疗前取得病理学诊断的患者占同期首次非手术抗肿瘤治疗患者的比例。',
      num: '首次非手术治疗前有病理学诊断的病例数',
      den: '同期首次接受非手术抗肿瘤治疗的病例数',
      denIncl: '同期首次接受非手术抗肿瘤治疗（化疗/放疗/靶向/免疫/内分泌；ICC 含 TACE、消融等局部治疗）的病例',
      denExcl: '手术治疗病例（归 NQ-03）、单纯姑息对症、临床诊断后未接受抗肿瘤治疗',
      cohortNote: '官方 9 癌种中的肝队列＝肝内胆管癌（C22.1，按部位/形态学/临床诊断联合识别）；当前演示仅有 C22 大类，接入真实数据时必须先筛出 ICC，肝细胞癌（HCC）不进本指标。',
      cancers: ['C50', 'C34', 'C22', 'C53', 'C16', 'C18', 'C15', 'C61', 'C64'],
      src: '云健康 · 病理系统',
      ruleVer: 'V2026.1'
    },
    {
      id: 'NQ-03', name: '术后病理 TNM 分期率', short: '术后病理分期率', dir: 'up', base: 88.7,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '分子须关联术后病理报告，术前活检病理不能充抵；肝队列同 NQ-02 限定肝内胆管癌。',
      def: '手术治疗的恶性肿瘤患者中，术后病理报告完成 pTNM 分期的患者比例。',
      num: '术后病理报告含 pTNM 分期的病例数',
      den: '同期接受手术治疗的恶性肿瘤病例数',
      denIncl: '同期接受肿瘤切除/根治性手术的恶性肿瘤病例',
      denExcl: '仅行活检/探查手术、术前已行新辅助治疗者仍计入（须有术后病理 pTNM）',
      cohortNote: '官方 8 癌种中的肝队列＝肝内胆管癌（C22.1）；真实数据须先做 ICC 细分，肝细胞癌不进本指标。',
      cancers: ['C50', 'C34', 'C22', 'C16', 'C18', 'C73', 'C61', 'C64'],
      src: '云健康 · 病理系统 / 病案首页',
      ruleVer: 'V2026.1'
    },
    {
      id: 'NQ-04', name: '围手术期死亡率', short: '围手术期死亡率', dir: 'down', base: 0.42,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '死亡结局窗口按癌种不同：肺癌＝术后院内死亡；肝/前列腺/肾＝住院期间围手术期死亡；结直肠＝术中死亡（CA-CRC-08）。不是统一"术后30日"。',
      def: '同期出院的肿瘤手术患者中，发生癌种对应围手术期死亡结局的患者比例（越低越好）。',
      num: '按癌种官方窗口（术后院内／住院期间围手术期／术中）判定为围手术期死亡的病例数',
      den: '同期出院的肿瘤手术患者数',
      denIncl: '同期接受肿瘤相关手术（含根治性、姑息性减瘤、造口等）并住院的病例',
      denExcl: '介入/内镜下局部治疗（按国考口径不计手术）、门诊手术；日间手术是否剔除待主管与质控中心按当年度平台口径确认',
      cancers: ['C34', 'C22', 'C18', 'C61', 'C64'],
      windowByCancer: {
        C34: { win: '术后院内死亡', maxDays: 30, note: '肺癌条目为术后住院期间死亡（CA-LC-13），以出院为界' },
        C22: { win: '住院期间围手术期死亡', maxDays: 30, note: '肝癌为住院期间死亡（CA-CNLC-09；NQ-04 五癌种中 S1 肝队列写"肝癌"未细分 ICC）；出院后 30 日死亡应作为独立扩展监测，不冒充本条目' },
        C18: { win: '术中死亡', maxDays: 0, note: '结直肠条目为术中死亡（CA-CRC-08 手术死亡率）；出院后 30 日死亡属另一专业指标' },
        C61: { win: '住院期间围手术期死亡', maxDays: 30, note: '前列腺癌＝住院期间死亡（CA-PCA-10）' },
        C64: { win: '住院期间围手术期死亡', maxDays: 30, note: '肾癌＝住院期间死亡（CA-RCC-08）' }
      },
      src: '云健康 · 病案首页 / 死因监测',
      ruleVer: 'V2026.2'
    },
    {
      id: 'NQ-05', name: '首次靶向/免疫治疗前分子病理检测率', short: '分子病理检测率', dir: 'up', base: 79.5,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '官方还存在治疗/生物标志物特异要求（肺靶向驱动基因、乳腺抗HER2、结直肠 RAS/BRAF/MSI 等），不能用统一套餐一刀切；项目齐备性按各癌种必检字典（见 molCheck）分层判定。',
      def: '首次接受靶向或免疫治疗前完成相应分子病理检测的患者占同期首次相关治疗患者的比例。',
      num: '首次靶向/免疫治疗前完成分子检测的病例数',
      den: '同期首次接受靶向/免疫治疗的病例数',
      denIncl: '同期首次接受分子靶向或免疫检查点抑制剂治疗的病例',
      denExcl: '仅接受化疗/放疗/内分泌治疗、超适应证用药未备案',
      cancers: ['C34', 'C50', 'C18', 'C16'],
      src: '云健康 · 分子病理实验室',
      ruleVer: 'V2026.2'
    },
    {
      id: 'NQ-06', name: '术中淋巴结清扫规范率', short: '淋巴结清扫规范率', dir: 'up', base: 84.1,
      passSrc: 'default',
      basis: OFFICIAL_BASE + '各癌种单位与下限不同：乳腺腋窝清扫数量≥10个（CA-BC-11）、肺纵隔清扫站数≥3站（CA-LC-06）、结直肠术中清扫数量≥12枚且除外新辅助（CA-CRC-06）、食管根治术清扫个数≥15枚（CA-EC-07）、肝（ICC）为清扫率条目无数目下限（CA-CNLC-07），站/组/个/枚不得混用。',
      def: '接受淋巴结清扫手术的恶性肿瘤患者中，清扫数目达到癌种规范要求的患者比例。',
      num: '淋巴结清扫数目达标的病例数',
      den: '同期接受淋巴结清扫手术的恶性肿瘤病例数',
      denIncl: '同期接受淋巴结清扫手术的恶性肿瘤病例；结直肠癌按官方口径除外接受新辅助治疗者',
      denExcl: '姑息性手术、仅行活检、T1 期前哨淋巴结活检替代清扫者（按癌种口径）、结直肠新辅助后手术（归扩展监测）',
      cancers: ['C50', 'C34', 'C22', 'C18', 'C15'],
      src: '云健康 · 手术记录 / 病理报告',
      ruleVer: 'V2026.1'
    }
  ];

  var IND_MAP = {};
  L1_IND.forEach(function (i) { IND_MAP[i.id] = i; });
  function ind(id) { return IND_MAP[id] || null; }

  /* ---------- 2b. 达标线（可配置，单一出处） ----------
   * 达标线不再写死在 L1_IND 里，而是"来源 + 数值"两层：
   *   default    沿用该指标当前实际口径（数值等于 base），保持既有判定与数字不变；
   *   national   国家基准值 —— 国考未给硬性达标线，此处为省质控中心参照国家均值给出的基准；
   *   province   省中位数 —— 省内同级机构的中间水平，用于内部对标；
   *   hospital   本院基期值 —— 本院上一个考核周期的实测值，用于"逐年改进"导向判定。
   * 换来源只改 LINE_SRC 一处，全站判定（l1Pass/l1Gap/矩阵/榜单）自动跟随。 */
  var PASS_SRC = {
    default: { label: '现行口径', short: '现行' },
    national: { label: '国家参考值（演示·待批准）', short: '参考值' },
    province: { label: '省中位数（待样本来源）', short: '省中位' },
    hospital: { label: '本院基期值（待历史数据）', short: '本院基期' }
  };
  var LINE_SRC = { 'NQ-01': 'default', 'NQ-02': 'default', 'NQ-03': 'default', 'NQ-04': 'default', 'NQ-05': 'default', 'NQ-06': 'default' };
  /* 各来源的候选阈值（全部为演示值：手册未发布绝对合格线，批准前不得显示"国家达标"） */
  var LINE_TH = {
    'NQ-01': { default: 86.4, national: 85.0, province: 87.6, hospital: 84.2 },
    'NQ-02': { default: 91.2, national: 90.0, province: 92.1, hospital: 89.5 },
    'NQ-03': { default: 88.7, national: 88.0, province: 89.4, hospital: 86.9 },
    'NQ-04': { default: 0.42, national: 0.50, province: 0.38, hospital: 0.45 },
    'NQ-05': { default: 79.5, national: 80.0, province: 81.3, hospital: 76.8 },
    'NQ-06': { default: 84.1, national: 85.0, province: 83.7, hospital: 82.4 }
  };
  /* 当前生效的达标线：来源 → 数值 → 依据文案 */
  function l1PassLineOf(indId) {
    var i = ind(indId);
    if (!i) return { value: 0, src: 'default', srcLabel: '', basis: '' };
    var src = LINE_SRC[indId] || 'default';
    var th = LINE_TH[indId] || {};
    var v = th[src];
    if (v == null) v = i.base;
    var srcLabel = PASS_SRC[src] ? PASS_SRC[src].label : src;
    return {
      value: v, src: src, srcLabel: srcLabel,
      basis: '达标线来源：' + srcLabel + '。' + (i.basis || ''),
      options: Object.keys(PASS_SRC).map(function (k) {
        return { src: k, label: PASS_SRC[k].label, value: th[k] == null ? i.base : th[k] };
      })
    };
  }
  /* 切换达标线来源（页面下拉用）：返回是否真的有变化 */
  function setL1PassSource(indId, src) {
    if (!PASS_SRC[src] || !ind(indId)) return false;
    if (!LINE_TH[indId]) LINE_TH[indId] = {};
    LINE_SRC[indId] = src;
    clearPure();
    return true;
  }
  /* 一次取全部六项的达标线（总览表头"达标线"列用） */
  function l1PassLineAll() {
    var o = {};
    L1_IND.forEach(function (i) { o[i.id] = l1PassLineOf(i.id); });
    return o;
  }

  /* ---------- 2c. 分子检测必检项目字典（NQ-05 深化） ----------
   * 国考 NQ-05 只判"做没做"，单癌种质控要求"项目齐不齐"。
   * 这里按癌种给出必检项目；病例的 detected 缺项即判「项目不全」，
   * 但本系统分子病理只有结果字段、没有逐项检测记录，因此缺项按「数据缺失」处理，
   * 不臆造检测结果（与 NQ-01 降级同一原则：取不到的字段不出假数）。 */
  var MOL_ITEMS = {
    C34: { label: '非小细胞肺癌', items: ['EGFR', 'ALK', 'ROS1'], basis: '《CSCO 非小细胞肺癌诊疗指南》：晚期非鳞 NSCLC 常规检测 EGFR/ALK/ROS1（可选扩 PD-L1）' },
    C50: { label: '乳腺癌', items: ['ER', 'PR', 'HER2'], basis: '《CSCO 乳腺癌诊疗指南》：所有浸润性乳腺癌常规检测 ER/PR/HER2' },
    C18: { label: '结直肠癌', items: ['RAS', 'BRAF', 'MMR/MSI'], basis: '《CSCO 结直肠癌诊疗指南》：转移性结直肠癌必检 RAS/BRAF/MSI（MMR）' },
    C16: { label: '胃癌', items: ['HER2', 'MSI', 'PD-L1'], basis: '《CSCO 胃癌诊疗指南》：晚期胃癌检测 HER2、PD-L1、MSI' }
  };
  function molItemsOf(cancerId) { return MOL_ITEMS[cancerId] || null; }
  /* 由分子检测结果文本反推已检项目。
   * 审核修复 P0-04：原实现「文本里出现项目名就算已检」，导致
   * 「未检测EGFR；ALK未送检；ROS1未检测」被当成三项全部已检。现在做否定语境
   * 判断：项目关键词若只出现在「未检测/未送检/未做/未查/待检/拒绝」等否定词
   * 前后（前 8 字符或后 2 字符窗口）内，不算已检；「阴性」是已检测的结果，算已检。
   * 另修复 C16 胃癌 MSI 误判：MSS（微卫星稳定）是 MSI 检测的有效结果，
   * 原正则 /MSI|MMR/ 匹配不到 MSS，870 条含 MSS 的病例被误报「MSI 缺失」。 */
  function detectMolItems(cancerId, molText) {
    var def = MOL_ITEMS[cancerId];
    if (!def) return { items: [], detected: [], missing: [], def: null };
    var t = String(molText || '').toUpperCase();
    var KEYS = {
      EGFR: /EGFR/, ALK: /ALK/, ROS1: /ROS1/, ER: /\bER\b|ER[（(]/, PR: /\bPR\b|PR[（(]/,
      HER2: /HER2/, RAS: /RAS|\bKRAS\b|\bNRAS\b/, BRAF: /BRAF/, 'MMR/MSI': /MSI|MMR/,
      MSI: /MSI|MMR|MSS/, 'PD-L1': /PD-?L1/
    };
    var NEG = /未检测|未送检|未做|未查|待检测|未做|拒绝|无结果/;
    var detected = def.items.filter(function (it) {
      var base = KEYS[it] || new RegExp(it);
      var g;
      try { g = new RegExp(base.source, 'g'); } catch (e) { return false; }
      var m, found = false;
      while ((m = g.exec(t))) {
        var from = Math.max(0, m.index - 8);
        var ctx = t.slice(from, m.index + m[0].length + 2);
        if (!NEG.test(ctx)) { found = true; break; }
        if (g.lastIndex === m.index) g.lastIndex++;
      }
      return found;
    });
    var missing = def.items.filter(function (it) { return detected.indexOf(it) < 0; });
    return { items: def.items, detected: detected, missing: missing, def: def };
  }

  /* ---------- 2d. 淋巴结清扫规范下限（按癌种） ----------
   * 审核修正：下限与单位必须对齐《肿瘤专业医疗质量控制指标（2023年版）》
   * （国卫办医政函〔2023〕66号）各癌种条目，"站 / 组 / 个 / 枚" 不得混用同一数值：
   *   乳腺 CA-BC-11：清扫腋窝淋巴结数量 ≥10 个（官方单位"个"）；
   *   肺癌 CA-LC-06：术中纵隔淋巴结清扫站数 ≥3 站（另 CA-LC-05 为"接受清扫率"）；
   *   肝（ICC）CA-CNLC-07：术中淋巴结清扫"率"条目，S2 未给数目下限（demo ≥6 枚为无出处近似）；
   *   结直肠 CA-CRC-06：术中清扫淋巴结数量 ≥12 枚；说明：除外新辅助治疗患者；
   *   食管 CA-EC-07：根治性手术术中淋巴结清扫个数 ≥15 枚。
   * 本系统当前只有"清扫枚数"一个结构化字段，站/组维度待接入手术记录结构化后启用；
   * 在此之前，肺癌条目按官方"≥3 站"记录 official 文案、演示判定暂以枚数近似并在
   * 《口径与计算规则》文档中如实标注为待确认偏差，界面不展示该近似。
   * R-P6-02 规则区间下限可通过 applyRuleConfig 覆盖（规则配置真正参与计算的示范）。 */
  var LYMPH_MIN = {
    C50: { min: 10, unit: '枚', official: 'CA-BC-11 腋窝淋巴结清扫充分率：清扫腋窝淋巴结数量 ≥10 个（官方单位"个"）', basis: '乳腺癌腋窝淋巴结清扫（ALND）≥10 个；前哨淋巴结活检（SLNB）阳性前替代清扫者按癌种口径剔除分母' },
    C34: { min: 6, unit: '枚(近似)', official: 'CA-LC-06 肺癌切除术术中纵隔淋巴结清扫充分率：站数 ≥3 站（站为单位，非枚）', basis: '官方单位为"站"（纵隔 ≥3 站）；本系统当前仅有清扫枚数字段，演示按 ≥6 枚近似，站数结构化接入前不得以枚数结果冒充官方"站"口径' },
    C22: { min: 6, unit: '枚(近似·无官方出处)', official: 'CA-CNLC-07 肝内胆管癌患者术中淋巴结清扫率（条目为"率"，S2 无数目下限）', basis: '官方条目只统计"术中接受淋巴结清扫"的比率，没有清扫枚数下限；demo 的 ≥6 枚为无出处近似，接入前须由主管确认' },
    C18: { min: 12, unit: '枚', official: 'CA-CRC-06 术中淋巴结清扫充分率：术中清扫淋巴结数量 ≥12 枚；说明：除外新辅助治疗患者', basis: '结直肠癌术中清扫淋巴结数量 ≥12 枚（TME 规范）；接受新辅助治疗的患者按官方口径除外，不进入该条目分母' },
    C15: { min: 15, unit: '枚', official: 'CA-EC-07 食管癌根治性手术清扫淋巴结 ≥15 枚', basis: '食管癌两野/三野淋巴结清扫 ≥15 枚' },
    C16: { min: 16, unit: '枚', official: '（专业质控条目，非六大绩效指标适用癌种）胃癌 D2 根治术检出 ≥16 枚', basis: '胃癌不在国考 NQ-06 五癌种之列；该下限仅用于本地扩展指标参考，不得当作国考口径' },
    C73: { min: 6, unit: '枚', official: '（非六大绩效指标适用癌种）甲状腺癌中央区清扫 ≥6 枚', basis: '甲状腺癌不在国考 NQ-06 五癌种之列；仅用于本地扩展指标参考' }
  };
  var LYMPH_OV = null;    /* { min: n } | { disabled: true } | null —— 规则配置注入 */
  function lymphMinOf(cancerId) {
    var base = LYMPH_MIN[cancerId] || null;
    if (!base) return null;
    if (LYMPH_OV && LYMPH_OV.disabled) return null;           /* R-P6-02 停用：不再产生"低于下限"判定 */
    if (LYMPH_OV && LYMPH_OV.min != null) {
      /* 规则页改动按"全局下限抬升"处理：不得把癌种官方下限改低（取 max），
         与癌种字典冲突时以官方更严者生效；冲突与批准状态记录在口径文档 §5。 */
      var eff = Math.max(base.min, LYMPH_OV.min);
      if (eff !== base.min) {
        return { min: eff, unit: base.unit, official: base.official, overridden: true,
          basis: base.basis + '（当前生效下限 ' + eff + ' 来自规则配置 R-P6-02，不得低于癌种官方下限）' };
      }
    }
    return base;
  }
  function cancer(id) {
    for (var i = 0; i < CANCERS.length; i++) if (CANCERS[i].id === id) return CANCERS[i];
    return { id: id, name: id, short: id, icd: id };
  }
  function org(idOrName) {
    for (var i = 0; i < ORGS.length; i++) {
      if (ORGS[i].id === idOrName || ORGS[i].name === idOrName) return ORGS[i];
    }
    return null;
  }
  function cityName(code) {
    for (var i = 0; i < CITIES.length; i++) if (CITIES[i].code === code) return CITIES[i].name;
    return code;
  }

  /* 指标 × 机构 × 癌种 → 分母（病例数）。分层下钻的原子单元。
   * 审核修复 B03：未知机构（org() 取不到）一律返回 0，不再按默认规模造数。
   * 「空区县 → 全省」与「__none__ 哨兵仍有分母」两条反例都由本条堵住。 */
  function denOf(indId, orgId, cancerId) {
    var i = ind(indId);
    if (!i) return 0;
    if (i.cancers.indexOf(cancerId) < 0) return 0;
    var o = org(orgId);
    if (!o) return 0;
    /* 机构层级决定体量：省级 > 市级三甲 > 市级二甲 */
    var scale = o.level === '省级三甲' ? 3.4 : o.level === '市级三甲' ? 1.8 : 0.8;
    var base = { C50: 420, C34: 560, C22: 240, C53: 180, C16: 340, C18: 400, C15: 190, C73: 260, C61: 200, C64: 150 }[cancerId] || 200;
    /* 指标本身适用范围不同，分母再打一次折 */
    var indScale = { 'NQ-01': 1, 'NQ-02': 0.62, 'NQ-03': 0.48, 'NQ-04': 0.5, 'NQ-05': 0.34, 'NQ-06': 0.4 }[indId] || 1;
    var jitter = 0.82 + rnd01('den|' + PERIOD + '|' + indId + '|' + orgId + '|' + cancerId) * 0.36;
    return Math.max(0, Math.round(base * scale * indScale * jitter));
  }

  /* 机构在该指标上的真实水平：以全国基准 base 为中心，按机构能力上下浮动。
     专科医院与省级医院水平更高；这是"指标结果"的唯一来源。 */
  function orgLevelOf(indId, orgId) {
    var i = ind(indId), o = org(orgId);
    if (!i || !o) return i ? i.base : 0;
    var bonus = o.level === '省级三甲' ? 3.2 : o.level === '市级三甲' ? 0.6 : -3.4;
    if (o.type === '专科') bonus += 2.4;
    var jit = (rnd01('lvl|' + PERIOD + '|' + indId + '|' + orgId) - 0.5) * 7.5;
    var v = i.base + bonus + jit;
    if (i.dir === 'down') {
      /* 死亡率类指标：基数小，用乘法浮动 */
      v = i.base * (1 + bonus / 100 * 6 + jit / 60);
      return Math.max(0.05, Math.round(v * 100) / 100);
    }
    return clamp(Math.round(v * 10) / 10, 42, 99.4);
  }

  /* 原子单元格：某指标 / 某机构 / 某癌种 的分子分母与结果 */
  function cell(indId, orgId, cancerId) {
    var i = ind(indId);
    var den = denOf(indId, orgId, cancerId);
    if (!i || den <= 0) return { ind: indId, org: orgId, cancer: cancerId, den: 0, num: 0, value: 0, ok: false };
    var isDown = i.dir === 'down';
    var level = orgLevelOf(indId, orgId);
    /* 癌种差异：不同癌种在该指标上天然有高低 */
    var cAdj = (rnd01('cadj|' + PERIOD + '|' + indId + '|' + cancerId) - 0.5) * (isDown ? 0.3 : 6.5);
    var target = isDown ? level * (1 + cAdj / 100) : level + cAdj;
    target = clamp(target, isDown ? 0.05 : 45, isDown ? 9 : 99.6);
    var num = Math.round(den * target / 100);
    num = clamp(num, 0, den);
    var value = isDown ? rate(num, den) : rate(num, den);
    return {
      ind: indId, org: orgId, cancer: cancerId,
      den: den, num: num,
      value: Math.round(value * 100) / 100,
      ok: true
    };
  }

  /* 指标在给定筛选条件下的汇总（分子分母各自相加后再算率，不能对率求平均）。
   * 审核修复 B03 语义三分：orgIds/cancerIds —— null/undefined=不限；[]=空集（结果为无数据，
   * 不再静默放大成全省）；未知机构 id 由 denOf 拒绝造数。empty=true 时界面必须显示「无数据」，
   * 不得按 0% 或指标现值判定达标。 */
  function agg(indId, orgIds, cancerIds) {
    var i = ind(indId);
    if (!i) return { ind: indId, den: 0, num: 0, value: 0, orgs: 0, empty: true };
    var os = orgIds == null ? ORGS.map(function (o) { return o.id; }) : orgIds;
    var cs = cancerIds == null ? i.cancers : cancerIds;
    var den = 0, num = 0, orgsHit = 0;
    os.forEach(function (o) {
      var od = 0, on = 0;
      cs.forEach(function (c) {
        var cl = cell(indId, o, c);
        od += cl.den; on += cl.num;
      });
      if (od > 0) { orgsHit++; den += od; num += on; }
    });
    return {
      ind: indId, den: den, num: num,
      value: Math.round(rate(num, den) * 100) / 100,
      orgs: orgsHit,
      empty: den <= 0,
      period: PERIOD,
      isDown: i.dir === 'down'
    };
  }

  /* 全省某指标的合计（总览 KPI 用） */
  function total(indId) { return agg(indId, null, null); }

  /* 同比：上一自然年度、同机构、同癌种口径的真实差值（审核修复 P0-02/P1 建议）。
   * 原实现是「当前值 − 固定种子漂移」，任何范围都得到同一个同比，且与统计期无关。
   * 现在：本期值与上年同口径值都由 agg/aggForYear 算出；任一期无分母则返回 null，
   * 界面显示「—」，不得臆造趋势。 */
  function yoy(indId, orgIds, cancerIds) {
    var i = ind(indId);
    if (!i) return null;
    var cur = agg(indId, orgIds, cancerIds);
    if (cur.den <= 0) return null;
    var prev = aggForYear(indId, orgIds, cancerIds, (+PERIOD) - 1);
    if (prev.den <= 0) return null;
    return Math.round((cur.value - prev.value) * 100) / 100;
  }

  /* 癌种维度汇总表（orgIds：null=不限，[]=空集→无行） */
  function byCancer(indId, orgIds) {
    var i = ind(indId);
    if (!i) return [];
    var oidList = orgIds == null ? ORGS.map(function (o) { return o.id; }) : orgIds;
    return i.cancers.map(function (c) {
      var subsets = oidList
        .map(function (o) { return cell(indId, o, c); })
        .filter(function (x) { return x.den > 0; });
      var den = 0, num = 0;
      subsets.forEach(function (x) { den += x.den; num += x.num; });
      var abn = abnCount(indId, c, orgIds);
      return {
        cancer: c, name: cancer(c).name, short: cancer(c).short,
        den: den, num: num, value: Math.round(rate(num, den) * 100) / 100,
        abn: abn
      };
    }).filter(function (r) { return r.den > 0; });
  }

  /* 机构维度汇总表 */
  function byOrg(indId, cancerIds) {
    var i = ind(indId);
    if (!i) return [];
    var all = agg(indId, null, cancerIds).value;
    return ORGS.map(function (o) {
      var a = agg(indId, [o.id], cancerIds);
      if (a.den <= 0) return null;
      return {
        org: o.id, orgName: o.name, city: o.city, level: o.level, type: o.type,
        den: a.den, num: a.num, value: a.value,
        regionAvg: all,
        gap: Math.round((a.value - all) * 100) / 100,
        abn: abnCount(indId, null, [o.id])
      };
    }).filter(Boolean).sort(function (a, b) {
      return i.dir === 'down' ? a.value - b.value : b.value - a.value;
    });
  }

  /* ==================== 3. 被质控数据：病例级（核心下钻层） ==================== */

  var SURNAMES = ['赵', '钱', '孙', '李', '周', '吴', '郑', '王', '陈', '林', '黄', '徐', '邓', '罗', '彭', '曾', '肖', '钟', '谢', '何'];
  var GIVEN = ['建国', '秀英', '志强', '桂英', '海燕', '文博', '玉梅', '云飞', '雅琴', '俊杰', '淑珍', '明辉', '小燕', '国平', '丽华', '振华', '春梅', '德胜', '秋兰', '永强'];
  var DEPTS = ['肿瘤外科', '肿瘤内科', '放疗科', '胸外科', '胃肠外科', '乳腺外科', '妇科', '泌尿外科', '肝胆外科'];

  /* 判定四态：符合 / 不符合 / 数据缺失 / 数据异常 */
  var V = { OK: 'ok', BAD: 'bad', MISS: 'miss', ABN: 'abn' };
  var V_LABEL = { ok: '符合', bad: '不符合', miss: '数据缺失', abn: '数据异常' };
  var V_TONE = { ok: 'success', bad: 'danger', miss: 'caution', abn: 'orange' };

  function patientName(seed) {
    return pick(SURNAMES, seed + '|s') + pick(GIVEN, seed + '|g');
  }

  /* ---------- 3a. 病例展示用的身份/科室/编码（被质控数据列表口径） ----------
     列表按登记系统台账口径展示「居民 / 身份证」「科室 / 医生」「医院（机构编码）」，
     所以这里补齐三样：可校验的身份证号（脱敏后展示）、科室编码、医生工号。
     全部由病例键确定性推导，同一病例刷新后不变。

     【身份键】病例键是「指标|机构|癌种|序号」，指标段不同则键不同 —— 直接用键
     派生身份会让同一个人在六个指标下变成六个不同的人。所以身份统一按
     「机构|癌种|序号」（patientSeed）派生：同一患者因不同指标出现在多行时，
     姓名、性别、年龄、身份证、科室、医生、业务日期完全一致，只有指标与判定不同。 */
  function patientSeed(key) {
    var p = String(key == null ? '' : key).split('|');
    return p.length >= 4 ? p[1] + '|' + p[2] + '|' + p[3] : String(key);
  }

  /* 雪崩散列：把 patientSeed 这类「前缀高度相似」的串打散。
     脊柱自带的 rndInt 直接对 FNV 结果取模，而相似串的低位几乎不动
     （实测业务日期只有 32 个取值、其中 4 天各占 4300+ 条），
     用在列表的日期/身份证尾号上会一眼看出规律。这里先过一遍
     xorshift 风格的混合再取模，分布才均匀；只影响"展示用"字段，
     判定、分子分母、抽样顺序仍走原 rndInt，数字口径不变。 */
  function mix32(n) {
    n = (n ^ 0x9e3779b9) >>> 0;
    n = Math.imul(n ^ (n >>> 16), 0x85ebca6b) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35) >>> 0;
    return (n ^ (n >>> 16)) >>> 0;
  }
  function hashOf(s) { return mix32(hash(s)); }
  /* 均匀取整 [a,b] */
  function uInt(s, a, b) { return a + (hashOf(s) % (b - a + 1)); }

  /* 姓名用字的拼音首字母（只覆盖 SURNAMES / GIVEN 里出现的字，够用即可） */
  var PY = {
    赵: 'z', 钱: 'q', 孙: 's', 李: 'l', 周: 'z', 吴: 'w', 郑: 'z', 王: 'w', 陈: 'c', 林: 'l',
    黄: 'h', 徐: 'x', 邓: 'd', 罗: 'l', 彭: 'p', 曾: 'z', 肖: 'x', 钟: 'z', 谢: 'x', 何: 'h',
    建: 'j', 国: 'g', 秀: 'x', 英: 'y', 志: 'z', 强: 'q', 桂: 'g', 海: 'h', 燕: 'y', 文: 'w',
    博: 'b', 玉: 'y', 梅: 'm', 云: 'y', 飞: 'f', 雅: 'y', 琴: 'q', 俊: 'j', 杰: 'j', 淑: 's',
    珍: 'z', 明: 'm', 辉: 'h', 小: 'x', 平: 'p', 丽: 'l', 华: 'h', 振: 'z', 春: 'c', 德: 'd',
    胜: 's', 秋: 'q', 兰: 'l', 永: 'y'
  };
  function pinyinInitials(s) {
    var out = '';
    for (var i = 0; i < String(s || '').length; i++) {
      var c = String(s).charAt(i);
      out += PY[c] || '';
    }
    return out || 'x';
  }

  /* 性别：乳腺/宫颈/甲状腺以女性为主，其余以男性为主（与判定、身份证第 17 位一致）。
     ps = patientSeed(key)：同一患者的性别不随指标变化。 */
  function sexOf(ps, cancerId) {
    return ['C50', 'C53', 'C73'].indexOf(cancerId) >= 0
      ? (rnd01(ps + '|sx') < 0.03 ? '男' : '女')
      : (rnd01(ps + '|sx') < 0.06 ? '女' : '男');
  }

  /* 出生日期：年龄（34~82）反推，保证与身份证出生段、列表年龄自洽 */
  function birthOf(ps, age) {
    var y = +PERIOD - age;
    var m = uInt(ps + '|bm', 1, 12);
    var d = uInt(ps + '|bd', 1, 28);
    return y + '-' + pad(m) + '-' + pad(d);
  }

  /* 18 位身份证（ISO 7064 MOD 11-2 校验位），第 17 位奇男偶女与性别一致。
     区划码取机构所在设区市前 4 位 + 2 位确定性尾码（演示口径，不指向真实区划）。 */
  function idNoOf(ps, orgCity, birth, sex) {
    var city4 = String(orgCity || '360100').slice(0, 4);
    var region = city4 + pad(uInt(ps + '|rg', 1, 99));
    var body = region + String(birth).replace(/-/g, '');
    var seq = String(uInt(ps + '|sq', 100, 999));
    /* 第 17 位（seq 末位）奇=男、偶=女 */
    var last = +seq.charAt(2);
    if (sex === '男' && last % 2 === 0) seq = seq.slice(0, 2) + (last === 9 ? 7 : last + 1);
    if (sex === '女' && last % 2 === 1) seq = seq.slice(0, 2) + (last === 1 ? 2 : last - 1);
    var s17 = body + seq;
    var W = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    var C = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    var sum = 0;
    for (var i = 0; i < 17; i++) sum += (+s17.charAt(i)) * W[i];
    return s17 + C[sum % 11];
  }
  /* 脱敏展示：前 6 + 8 个星号 + 后 4（与登记系统列表一致） */
  function maskIdNo(id) {
    id = String(id || '');
    if (id.length < 12) return id;
    return id.slice(0, 6) + '********' + id.slice(-4);
  }

  /* 医生：姓名 + 工号（拼音首字母 + 4 位序号），形如「邓丽群 (dlq6826)」 */
  function doctorOf(ps) {
    var n = patientName(ps + '|dr');
    return { name: n, code: pinyinInitials(n) + uInt(ps + '|drc', 1000, 9999) };
  }
  /* 科室：名称 + 4 位科室编码 */
  function deptOf(ps) {
    var n = pick(DEPTS, ps + '|dp');
    return { name: n, code: uInt(ps + '|dpc', 801, 2199) };
  }
  /* 业务日期：质控判定所在业务日，落在报告期 9—12 月（列表按此倒序）。
     按 patientSeed 派生：同一患者的多条指标记录落在同一天，与登记台账一致。 */
  function bizDateOf(ps) {
    var y = +PERIOD;
    var m = uInt(ps + '|bzm', 9, 12);
    var d = uInt(ps + '|bzd', 1, 28);
    return y + '-' + pad(m) + '-' + pad(d);
  }

  /* ---------- 3a-2. 详情页标识字段 ----------
     居民指标结果详情按「结果ID / 来源版本 / 更新时间」组织（登记系统台账口径）：
       resultId  4~5 位整数，同一病例键恒定；
       srcVer    <报告期>1127-<指标序号两位>，即该指标的规则快照批次；
       updatedAt 业务日期当天 08:00—21:59 的某一时刻，与业务日期同源。 */
  function resultIdOf(key) { return uInt(String(key) + '|rid', 1000, 99999); }
  function srcVersionOf(indId) {
    var n = MIX_INDS.indexOf(indId);
    return PERIOD + '1127-' + pad((n < 0 ? 0 : n) + 1);
  }
  function updatedAtOf(ps) {
    var d = bizDateOf(ps);
    var hh = uInt(ps + '|uh', 8, 21);
    var mm = uInt(ps + '|um', 0, 59);
    var ss = uInt(ps + '|us', 0, 59);
    return d + ' ' + pad(hh) + ':' + pad(mm) + ':' + pad(ss);
  }

  /* ---------- 3a-3. 分期佐证材料索引（质控相关数据的正文来源） ----------
     每个质控结果都挂着一份「分期佐证材料索引」：首次病程记录、查房记录、
     手术记录、病理报告、影像报告、检验报告、死亡记录等。正文按真实病历体例
     组织（病史特点 / 体格检查 / 辅助检查 / 拟诊讨论），并按指标裁剪侧重点 ——
     NQ-01 突出分期评估、NQ-02 突出病理、NQ-03 突出术后 pTNM、
     NQ-04 突出围手术期结局、NQ-05 突出分子检测、NQ-06 突出淋巴结清扫。
     全部由病例键确定性生成，同一病例每次打开内容一致。

     【材料元数据】每条材料带：索引编号（MZ-01…）、材料类型、发生时间、
     上传时间、校验状态。时间校验规则：发生时间不得晚于上传时间，
     否则标记「错付」（错时上传），正确则「通过」。 */

  /* 材料索引编号前缀：MZ = 门诊/住院材料；编号按结果内顺序 MZ-01、MZ-02… */
  var EVI_NO_PREFIX = 'MZ';

  /* 病历正文里的可变片段（确定性挑选） */
  var EVI_COMPLAINT = ['乏力纳差1月余', '咳嗽咳痰伴痰中带血2月', '上腹部隐痛不适3月', '发现颈部肿物1月',
    '进食后哽噎感2月', '大便性状改变伴便血1月', '阴道不规则流血2月', '体检发现肺部占位1周'];
  var EVI_PAST = ['高血压病2级（极高危），长期服用苯磺酸氨氯地平片，血压控制不详',
    '2型糖尿病，长期服用二甲双胍，空腹血糖控制在 7.0mmol/L 左右',
    '慢性肾功能不全，长期服用金水宝',
    '既往有乙型病毒性肝炎病史，未规律抗病毒治疗',
    '既往体健，否认高血压、糖尿病、冠心病等慢性病史'];
  var EVI_TONGUE = ['舌淡、苔薄白', '舌红、苔黄腻', '舌暗、苔少', '舌淡胖、苔白腻'];
  var EVI_PULSE = ['脉沉细', '脉弦滑', '脉细弱', '脉滑数'];
  var EVI_IMG = ['胸部 CT（平扫+增强）', '上腹部 CT（平扫+增强）', '盆腔 MRI（平扫+增强）',
    '颈部超声', '胃镜', '肠镜', '全身 PET/CT'];
  var EVI_IMG_RES = ['病灶较前相仿，未见新发转移', '病灶较前增大，考虑进展', '未见明显异常',
    '术区改变，未见明确复发征象', '纵隔淋巴结略增大，建议随访'];
  var EVI_LAB = ['血常规+CRP', '肝肾功能+电解质', '肿瘤标志物（CEA/CA19-9）', '凝血功能', '心肌酶谱'];

  /* 时间校验：发生时间晚于上传时间 → 错付；否则通过 */
  function eviCheck(occurTime, uploadTime) {
    if (!occurTime || !uploadTime) return { ok: false, label: '错付', reason: '缺少发生时间或上传时间' };
    if (String(occurTime) > String(uploadTime)) {
      return { ok: false, label: '错付', reason: '发生时间晚于上传时间（材料时间倒挂）' };
    }
    return { ok: true, label: '通过', reason: '' };
  }

  /* 手工新增/删除的材料（演示口径：本次会话内生效，不落库）。
     EXTRA_EVI[key] = 手工新增的材料数组；EV_DELETED[key+no] = 1 表示已删除。 */
  var EXTRA_EVI = Object.create(null);
  var EV_DELETED = Object.create(null);

  /* 基础材料（确定性生成）：按指标决定条数与侧重，返回数组（顺序即时间先后） */
  function baseEvidenceOf(key, indId, r) {
    var ps = patientSeed(key);
    var name = r.name, sex = r.sex, age = r.age;
    var cn = r.cancerName;
    var comp = pick(EVI_COMPLAINT, ps + '|cp');
    var past = pick(EVI_PAST, ps + '|pa');
    var tongue = pick(EVI_TONGUE, ps + '|tg'), pulse = pick(EVI_PULSE, ps + '|pl');
    var img = pick(EVI_IMG, ps + '|im'), imgRes = pick(EVI_IMG_RES, ps + '|ir');
    var lab = pick(EVI_LAB, ps + '|lb');
    var admit = addDays(r.diagDate, -uInt(ps + '|ad', 1, 3));
    var out = [];
    var seq = 0;
    function push(type, base, dayOffset, title, paragraphs, meta) {
      seq += 1;
      var d = addDays(base, dayOffset);
      var occur = d + ' ' + pad(uInt(key + '|eh' + seq, 8, 20)) + ':' +
        pad(uInt(key + '|em' + seq, 0, 59)) + ':' + pad(uInt(key + '|es' + seq, 0, 59));
      /* 上传时间：发生时间之后 0~3 天（同一天也可能晚几小时） */
      var upload = addDays(d, uInt(key + '|uh' + seq, 0, 3)) + ' ' +
        pad(uInt(key + '|uhh' + seq, 8, 22)) + ':' + pad(uInt(key + '|umm' + seq, 0, 59)) + ':00';
      /* 约 8% 的材料故意造成时间倒挂，用于演示「错付」标记 */
      var bad = (hashOf(key + '|evbad' + seq) % 100) < 8;
      if (bad) {
        upload = addDays(d, -uInt(key + '|uhb' + seq, 1, 3)) + ' ' +
          pad(uInt(key + '|uhbh' + seq, 8, 18)) + ':' + pad(uInt(key + '|uhbm' + seq, 0, 59)) + ':00';
      }
      out.push({
        no: EVI_NO_PREFIX + '-' + pad(seq),
        type: type, title: title || type,
        occurTime: occur, uploadTime: upload,
        id: String(11000000 + (hashOf(key + '|eid' + seq) % 899999)),
        paragraphs: paragraphs,
        source: (meta && meta.source) || '云健康 · 病案首页',
        manual: false
      });
    }

    /* ① 首次病程记录：所有指标都有，是最主要的证据 */
    var dx = ['1.' + cn + '（' + (r.pathology || '性质待病理') + '）'];
    if (indId === 'NQ-01') dx.push('2.临床分期 ' + (r.stageVal || '待评估'));
    if (indId === 'NQ-04') dx.push('2.围手术期高风险（' + (r.surgDate ? '拟行手术治疗' : '住院期间病情危重') + '）');
    if (indId === 'NQ-05') dx.push('2.拟行靶向/免疫治疗，需完善分子病理检测');
    if (indId === 'NQ-06') dx.push('2.拟行根治性手术 + 淋巴结清扫');
    dx.push('3.高血压病2级（极高危）', '4.2型糖尿病');
    push('首次病程记录', admit, 0, '首次病程记录', [
      '一、病史特点',
      '1.一般信息：患者 ' + name + '，' + sex + '，' + age + '岁，因「' + comp + '」于 ' + admit +
        ' 09:13 收入院。',
      '2.病史特点：患者家属诉' + uInt(ps + '|yr', 1, 3) + '年前确诊' + cn +
        '，期间多次治疗，末次治疗时间 ' + addDays(r.treatDate, -uInt(ps + '|lt', 20, 90)) +
        ' 后出现全身乏力、恶心呕吐、纳差，于当地治疗，症状好转。近1月患者再次出现乏力纳差、恶心呕吐，' +
        '呕吐黄绿色液体，为求中西医结合治疗，遂于我院就诊，门诊拟「' + cn + '支持治疗」收入我科住院。' +
        '入院症见：神志清楚，精神差，体型消瘦，全身乏力，恶心呕吐，无发热，无胸闷，无咳嗽咳痰，' +
        '纳眠差，小便正常，大便稀结。舌' + tongue.replace(/^舌/, '') + '，' + pulse + '。',
      '3.既往史：' + past + '。',
      '4.中医望闻问切：舌' + tongue.replace(/^舌/, '') + '，' + pulse + '。',
      '5.体格检查：T 36.3℃　P 78次/分　R 20次/分　BP 137/88mmHg。神清，精神差，双肺呼吸音粗，' +
        '未及明显干湿性啰音。心前区无隆起，触诊无震颤，心率 78次/分，心律齐，心脏各瓣膜听诊区无杂音。' +
        '腹平软，上腹部轻压痛，未及反跳痛，双下肢无水肿。',
      '6.辅助检查：' + addDays(r.diagDate, -uInt(ps + '|ic', 5, 15)) + ' ' + img + '：' + imgRes +
        '；' + addDays(r.diagDate, -uInt(ps + '|ic2', 1, 10)) + ' ' + lab + '（' + (hashOf(key + '|lr') % 2 ? '未见明显异常' : '轻度异常，详见报告') + '）。',
      '二、拟诊讨论',
      '初步诊断：' + dx.join('；') + '。',
      '西医诊断依据：患者「' + comp + '」入院。' + cn + '诊断明确，影像与病理资料支持；' +
        '查体见上腹部轻压痛；辅助检查见上述。',
      '中医诊断辨病辨证依据：患者' + cn + '综合治疗后' + comp + '，属中医「虚劳」「痞满」范畴，' +
        '辨证为气血亏虚、脾胃虚弱。'
    ]);

    /* ② 指标侧重的专项记录 */
    if (indId === 'NQ-01') {
      push('入院记录', admit, 0, '入院记录（含临床分期评估）', [
        '一、主诉：' + comp + '。',
        '二、现病史：同首次病程记录。',
        '三、既往史：' + past + '。',
        '四、专科检查：' + cn + '相关专科查体见上述。',
        '五、辅助检查：' + img + ' 提示 ' + imgRes + '。',
        '六、临床分期评估：按 ' + (r.cancer === 'C22' ? 'CNLC' : r.cancer === 'C53' ? 'FIGO' : 'TNM') +
          ' 分期体系，结合影像与病理，评估为 ' + (r.stageVal || '分期资料不足，待补充') +
          '；评估日期 ' + addDays(r.diagDate, uInt(ps + '|se', 0, 5)) + '，评估医师 ' + r.doctor + '。'
      ]);
      push('影像检查报告', r.diagDate, 1, img + ' 报告', [
        '检查部位：' + cn + '原发灶及区域淋巴结。',
        '影像所见：' + imgRes + '；病灶大小约 ' + uInt(ps + '|sz', 12, 62) + '×' + uInt(ps + '|sz2', 8, 45) + 'mm。',
        '影像诊断：' + cn + '，建议结合临床及病理；分期参考意见见报告附页。',
        '报告医师：' + r.doctor + '　审核医师：' + (S_doctorName(ps + '|rv')) + '　报告时间：' + r.diagDate + ' 16:20'
      ]);
    }
    if (indId === 'NQ-02' || indId === 'NQ-03' || indId === 'NQ-06') {
      push('病理报告', r.pathDate, 0, '病理检查报告单', [
        '送检标本：' + cn + '病灶' + (indId === 'NQ-03' || indId === 'NQ-06' ? '（术后标本）' : '（活检标本）') + '。',
        '肉眼所见：灰白组织 ' + uInt(ps + '|pz', 2, 6) + ' 块，总大小 ' + uInt(ps + '|pz2', 5, 25) + '×' +
          uInt(ps + '|pz3', 4, 18) + 'mm。',
        '镜下所见：' + (r.pathology || '待补充') + '，细胞异型明显，核分裂象可见。',
        '病理诊断：' + cn + '，' + (r.pathology || '性质待定') + '。' +
          (indId === 'NQ-03' ? 'pTNM 分期：' + (r.ptnm || '未报告（报告未包含 pTNM 分期）') + '。' : '') +
          (indId === 'NQ-06' ? '检出淋巴结 ' + (r.lymph || '—') + ' 枚。' : ''),
        '报告医师：' + r.doctor + '　报告时间：' + r.pathDate
      ]);
    }
    if (indId === 'NQ-04' || indId === 'NQ-06') {
      push('手术记录', r.surgDate, 0, '手术记录', [
        '手术名称：' + cn + '根治性切除术' + (indId === 'NQ-06' ? ' + 区域淋巴结清扫' : '') + '。',
        '手术日期：' + r.surgDate + '　手术医师：' + r.doctor + '　麻醉方式：全身麻醉。',
        '术中所见：' + cn + '病灶侵及' + (hashOf(key + '|inv') % 2 ? '浆膜层' : '肌层') + '，' +
          (indId === 'NQ-06' ? '清扫区域淋巴结 ' + (r.lymph || '—') + ' 枚。' : '周围脏器未见明显侵犯。'),
        '术中出血：' + uInt(ps + '|bl', 30, 260) + 'ml　手术时间：' + uInt(ps + '|ot', 90, 280) + ' 分钟。'
      ]);
    }
    if (indId === 'NQ-04') {
      push('死亡记录', r.deathDate || r.surgDate, 0, '死亡记录', [
        '死亡日期：' + (r.deathDate || r.surgDate) + '　死亡时间：' + uInt(ps + '|dt', 0, 23) + ':' + pad(uInt(ps + '|dtm', 0, 59)) + '。',
        '死亡诊断：' + cn + '；' + (r.v === 'abn' ? '死亡日期早于手术日期，数据逻辑冲突，需核对' : '围手术期死亡。'),
        '死亡原因：' + cn + '术后并发症（' + pick(['肺部感染', '吻合口瘘', '循环衰竭', '多器官功能衰竭'], ps + '|dc') + '）。',
        '记录医师：' + r.doctor + '　上级医师：' + S_doctorName(ps + '|sup')
      ]);
    }
    if (indId === 'NQ-05') {
      var md = r.molDetect || { items: [], detected: [], missing: [] };
      push('分子病理检测报告', r.pathDate, 0, '分子病理检测报告', [
        '检测项目：' + (r.molItems ? r.molItems.items.join(' / ') : 'EGFR / ALK / ROS1'),
        '检测结果：' + (r.mol || '未检出（报告缺失）'),
        '已检项目：' + (md.detected.length ? md.detected.join(' / ') : '（无）'),
        '缺检项目：' + (md.missing.length ? md.missing.join(' / ') : '无'),
        '检测方法：' + pick(['ARMS-PCR', 'NGS 高通量测序', 'FISH', '免疫组化'], ps + '|mm') + '　标本类型：' +
          pick(['石蜡组织', '新鲜组织', '胸水细胞块'], ps + '|st') + '。',
        '报告医师：' + r.doctor + '　报告时间：' + r.pathDate
      ]);
    }

    /* ③ 检验与查房记录：条数补足到 3~7 条，作为背景证据 */
    var want = 3 + (hashOf(key + '|ev') % 5);
    var guard = 0;
    while (out.length < want && guard < 6) {
      guard += 1;
      if (guard === 1) {
        push('检验报告', r.diagDate, 2, lab + ' 检验报告', [
          '标本类型：静脉血　采集时间：' + addDays(r.diagDate, 2) + ' 07:20',
          '主要结果：白细胞 ' + (3 + (hashOf(key + '|wbc') % 9)) + '.0×10⁹/L，血红蛋白 ' +
            (78 + (hashOf(key + '|hb') % 40)) + 'g/L，血小板 ' + (90 + (hashOf(key + '|plt') % 180)) + '×10⁹/L。',
          '异常提示：' + (hashOf(key + '|ab') % 2 ? '轻度贫血，建议复查' : '各项指标大致正常') + '。',
          '检验医师：' + S_doctorName(ps + '|lab') + '　报告时间：' + addDays(r.diagDate, 2) + ' 11:40'
        ]);
      } else if (guard === 2) {
        push('查房记录', r.treatDate, -1, '上级医师查房记录', [
          '查房医师：' + S_doctorName(ps + '|sup') + '（主任医师）　查房时间：' + addDays(r.treatDate, -1) + ' 08:30',
          '患者神志清，精神较前好转，仍诉乏力，无发热，饮食睡眠一般。查体同前。',
          '查房意见：' + cn + '诊断明确，' + (indId === 'NQ-01' ? '临床分期评估已完善，可按计划开始首次抗肿瘤治疗。'
            : indId === 'NQ-02' ? '病理诊断已明确，可启动非手术治疗方案。'
            : indId === 'NQ-03' ? '术后病理已回报，pTNM 分期见病理报告，按分期制定辅助治疗方案。'
            : indId === 'NQ-04' ? '术后密切观察生命体征，警惕围手术期并发症。'
            : indId === 'NQ-05' ? '分子检测结果已回报，据此选择靶向/免疫治疗药物。'
            : '术中淋巴结清扫范围符合规范，术后按分期随访。') +
            '继续目前治疗，完善相关检查。'
        ]);
      } else if (guard === 3) {
        push('影像检查报告', r.treatDate, 1, img + '（复查）报告', [
          '检查时间：' + addDays(r.treatDate, 1) + ' 14:05',
          '影像所见：' + imgRes + '。',
          '影像诊断：' + cn + '治疗后改变，' + (hashOf(key + '|rv2') % 2 ? '建议 3 个月后复查' : '建议进一步评估') + '。',
          '报告医师：' + S_doctorName(ps + '|rd') + '　报告时间：' + addDays(r.treatDate, 1) + ' 16:40'
        ]);
      } else {
        push('病程记录', r.nextDate || r.treatDate, 0, '日常病程记录', [
          '记录时间：' + (r.nextDate || r.treatDate) + ' 09:10',
          '患者一般情况可，无特殊不适主诉，饮食睡眠可，二便正常。查体：生命体征平稳，心肺腹查体未见明显异常。',
          '处理：继续目前治疗方案，定期复查血常规、肝肾功能，注意观察药物不良反应。',
          '记录医师：' + r.doctor
        ]);
      }
    }
    return out;
  }

  /* 证据记录里的医生姓名（不依赖外部状态，供正文引用上级/报告医师） */
  function S_doctorName(seed) { return patientName(seed); }

  /* ---------- 3a-4. 分期佐证材料索引：合并、校验、增删、导出 ---------- */

  /* 材料索引（对外唯一入口）：基础材料 − 已删除 + 手工新增，按发生时间先后排列，
     并给每条补上校验结论（通过 / 错付）与显示用字段。 */
  function evidenceOf(key, indId, r) {
    var base = baseEvidenceOf(key, indId, r);
    var extra = EXTRA_EVI[key] || [];
    var list = base.concat(extra).filter(function (e) {
      return !EV_DELETED[key + '|' + e.no];
    });
    /* 发生时间先后；同一时刻按编号 */
    list.sort(function (a, b) {
      if (a.occurTime !== b.occurTime) return a.occurTime < b.occurTime ? -1 : 1;
      return a.no < b.no ? -1 : 1;
    });
    /* 重排索引编号：删除/新增后编号保持连续（MZ-01…），不出现空号 */
    return list.map(function (e, i) {
      var c = eviCheck(e.occurTime, e.uploadTime);
      return {
        no: EVI_NO_PREFIX + '-' + pad(i + 1),
        type: e.type, title: e.title || e.type,
        reportNo: e.reportNo || '',
        occurTime: e.occurTime, uploadTime: e.uploadTime,
        id: e.id, paragraphs: e.paragraphs || [],
        source: e.source || '云健康 · 病案首页',
        manual: !!e.manual,
        check: c
      };
    });
  }

  /* 新增材料：occur 发生时间 / upload 上传时间（YYYY-MM-DD HH:mm:ss）。
     时间格式不合法直接拒绝；时间倒挂不拒绝 —— 允许上传，但标记为「错付」，
     这正是"校验"要暴露的问题，不该拦住录入。 */
  function addEvidence(key, indId, data, r) {
    data = data || {};
    var t = String(data.type || '').trim();
    if (!t) return { ok: false, error: '请填写材料类型' };
    var occur = String(data.occurTime || '').trim();
    var upload = String(data.uploadTime || '').trim();
    var re = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/;
    if (!re.test(occur)) return { ok: false, error: '发生时间格式应为 YYYY-MM-DD HH:mm:ss' };
    if (!re.test(upload)) return { ok: false, error: '上传时间格式应为 YYYY-MM-DD HH:mm:ss' };
    if (occur.length === 10) occur += ' 00:00:00';
    if (upload.length === 10) upload += ' 00:00:00';
    if (occur.length === 16) occur += ':00';
    if (upload.length === 16) upload += ':00';
    var arr = EXTRA_EVI[key] || (EXTRA_EVI[key] = []);
    var seq = arr.length + 1;
    var item = {
      no: EVI_NO_PREFIX + '-X' + pad(seq),      /* 临时号，evidenceOf 会重排成 MZ-NN */
      type: t, title: t,
      reportNo: String(data.reportNo || '').trim(),
      occurTime: occur, uploadTime: upload,
      id: String(11000000 + (hashOf(key + '|man' + seq + occur) % 899999)),
      paragraphs: String(data.body || '').trim()
        ? String(data.body).split(/\n+/).filter(Boolean)
        : ['一、材料说明', (data.note ? String(data.note) : '手工补录的分期佐证材料。')],
      source: String(data.source || '手工补录'),
      manual: true
    };
    arr.push(item);
    var c = eviCheck(occur, upload);
    /* total 用调用方给的 r 算（addEvidence 只收到 key，没病例对象时不构造） */
    var total = r ? evidenceOf(key, indId, r).length : arr.length;
    return { ok: true, item: item, check: c, total: total };
  }

  /* 删除材料：按显示编号删（先按当前顺序定位到实际条目，再打删除标记）。
     manual 的直接从 EXTRA_EVI 里摘掉；基础的记 EV_DELETED。 */
  function delEvidence(key, indId, r, no) {
    var list = evidenceOf(key, indId, r);
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].no === no) { hit = list[i]; break; }
    if (!hit) return { ok: false, error: '未找到编号为 ' + no + ' 的材料' };
    if (hit.manual) {
      var arr = EXTRA_EVI[key] || [];
      for (var j = 0; j < arr.length; j++) {
        if (arr[j].occurTime === hit.occurTime && arr[j].type === hit.type && arr[j].uploadTime === hit.uploadTime) {
          arr.splice(j, 1); break;
        }
      }
    } else {
      /* 基础材料的原编号（baseEvidenceOf 里的 MZ-NN）与显示编号可能不同，
         这里按「类型 + 发生时间 + 上传时间」反查基础条目再标记删除 */
      var base = baseEvidenceOf(key, indId, r);
      for (var k = 0; k < base.length; k++) {
        if (base[k].type === hit.type && base[k].occurTime === hit.occurTime &&
            base[k].uploadTime === hit.uploadTime) {
          EV_DELETED[key + '|' + base[k].no] = 1; break;
        }
      }
    }
    return { ok: true, total: evidenceOf(key, indId, r).length };
  }

  /* 导出材料清单（CSV）：编号 / 类型 / 发生时间 / 上传时间 / 校验 / 说明 */
  function evidenceCsv(key, indId, r) {
    var list = evidenceOf(key, indId, r);
    var head = ['索引编号', '材料类型', '报告号', '发生时间', '上传时间', '时间校验', '校验说明', '材料ID', '来源', '正文摘要'];
    var lines = [head.join(',')];
    function q(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
    list.forEach(function (e) {
      lines.push([e.no, e.type, e.reportNo, e.occurTime, e.uploadTime, e.check.label, e.check.reason,
        e.id, e.source, (e.paragraphs || []).join(' ').slice(0, 120)].map(q).join(','));
    });
    var nm = r && r.name ? r.name : key;
    return {
      rows: list, csv: lines.join('\r\n'),
      fileName: '分期佐证材料_' + nm + '_' + list.length + '条.csv'
    };
  }

  /* 材料统计：用于卡片副标题（共 N 条 · 通过 x · 错付 y） */
  function evidenceStat(key, indId, r) {
    var list = evidenceOf(key, indId, r);
    var pass = 0, bad = 0;
    list.forEach(function (e) { e.check.ok ? pass++ : bad++; });
    return { total: list.length, pass: pass, bad: bad };
  }

  /* ---------- 3b. 指标编码（指标 × 癌种） ----------
     编码形如 CA-LC-08：CA-<癌种段>-<指标序号>，与《肿瘤专业医疗质量控制指标》
     的条目编号同一命名法（CA-LC-08 = 肺癌·精确放疗率这类条目）。
     六个国考维度各占一个序号段，便于列表里一眼看出「哪条指标」：
       NQ-01 首次治疗前临床分期评估率        → 01…10
       NQ-02 首次非手术治疗前病理学诊断率    → 11…20
       NQ-03 术后病理 TNM 分期率             → 21…30
       NQ-04 围手术期死亡率                  → 31…40
       NQ-05 首次靶向/免疫前分子检测率       → 41…50
       NQ-06 术中淋巴结清扫规范率            → 51…60
     序号段内的偏移取癌种在该指标适用癌种表里的位次，因此同一指标下各癌种编码不同。 */
  var IND_SEG = { 'NQ-01': 1, 'NQ-02': 11, 'NQ-03': 21, 'NQ-04': 31, 'NQ-05': 41, 'NQ-06': 51 };
  /* 指标简称（列表「指标 / 编码」列的标题行，去掉「首次」等长前缀） */
  var IND_LIST_NAME = {
    'NQ-01': '肺癌患者首次治疗前临床分期评估率',
    'NQ-02': '肺癌患者非手术治疗前病理学诊断率',
    'NQ-03': '肺癌患者术后病理 TNM 分期率',
    'NQ-04': '肺癌患者围手术期死亡率',
    'NQ-05': '肺癌患者首次靶向/免疫治疗前分子病理检测率',
    'NQ-06': '肺癌患者术中淋巴结清扫规范率'
  };
  function indCodeOf(indId, cancerId) {
    var i = ind(indId);
    if (!i) return indId;
    var c = cancer(cancerId);
    var pos = (i.cancers || []).indexOf(cancerId);
    var seg = (IND_SEG[indId] || 1) + (pos < 0 ? 0 : pos);
    return 'CA-' + (c.code || 'XX') + '-' + pad(seg);
  }
  /* 列表标题：指标名按癌种替换前缀（「肺癌患者…」→「乳腺癌患者…」），
     与编码同一口径；只换癌种词，不动指标名其余部分。 */
  function indListName(indId, cancerId) {
    var base = IND_LIST_NAME[indId] || ((ind(indId) || {}).name || indId);
    var c = cancer(cancerId);
    return base.replace(/^肺癌患者/, c.name + '患者');
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(seed, y0, y1) {
    var y = rndInt(seed + '|y', y0, y1);
    var m = rndInt(seed + '|m', 1, 12);
    var d = rndInt(seed + '|d', 1, 28);
    return y + '-' + pad(m) + '-' + pad(d);
  }
  function addDays(s, n) {
    var p = String(s).split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dayDiff(a, b) {
    return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  }

  /* 病例的诊断日期：从 buildCase 里单独抽出来，供「病例索引」在不构造完整
     证据链的情况下先算出排序键。两处共用同一个函数，列表顺序与详情日期
     必然一致。
     审核修复 P0-02：诊疗日期必须落在「当前报告期」内（原来固定 2024-02 ~
     2026-05，选 2026 仍显示 2024/2025 的病例）。做法仍是"往前留出余量"而不是
     "到头截断"：诊断日期限定在 {Y}-01-01 ~ {Y}-05-20，这样最长的后续链条
     （首疗 +34 天 → 手术 +6 天 → 随访 +96 天 ≈ +136 天）不会越过 {Y}-09-30，
     「分期评估早于诊断」的异常场景（最多 −20 天）在 1 月也不会串到上一年。
     换报告期后日期整体平移，同一年度内可复现。 */
  function diagDateOf(key) {
    var y = +PERIOD;
    var d = dateStr(key + '|dg', y, y);
    if (d < y + '-02-01') {
      d = y + '-02-' + pad(rndInt(key + '|dgl', 1, 28));
    } else if (d > y + '-05-20') {
      d = y + '-0' + rndInt(key + '|dgm', 1, 5) + '-' + pad(rndInt(key + '|dgd', 1, 20));
    }
    return d;
  }

  /* 单指标在给定机构上的异常率。这是全站唯一的异常率口径：
     abnCount（KPI 上的异常病例数）与 cases（下钻列表里的异常条数）
     都必须由它推导，否则总览数字和下钻明细会对不上。 */
  function abnRateOf(indId, orgId) {
    var i = ind(indId);
    if (!i) return 0;
    /* 异常率直接取自指标本身的不达标比例：指标值 v% 意味着约 (100−v)% 的
       病例未达标。这样"指标准确率 88.56%"与"异常病例 12,497 例"天然一致，
       指标值一改，异常数跟着改，不会出现两套口径。 */
    var v = orgLevelOf(indId, orgId);
    var r = i.dir === 'down' ? v / Math.max(i.base * 4, 0.01) : (100 - v) / 100;
    return clamp(r, 0.02, 0.55);
  }

  /* ---------- 3b. NQ-01 分期评估：降级判定 → 严格判定 的开关 ----------
   * 国考口径要求"首次治疗前完成分期评估"，需要「分期评估日期」这一字段；
   * 而该字段需从病程记录文本提炼，本系统当前不取数，于是 NQ-01 一直以
   * 「临床分期字段非空」降级判定 —— 达标率反映的是"记录没记录"，系统性虚高。
   *
   * 这里把两种模式做成同一套规则，由字段可用性自动切换：
   *   STAGE_EVAL_ON = false（当前）：只判 stageVal 是否为空，异常只有「数据缺失」；
   *   STAGE_EVAL_ON = true （接入后）：判 stageEvalDate 非空 且 ≤ 首次治疗日期，
   *     异常细分为 不符合（晚于治疗）/ 数据缺失（未记录）/ 数据异常（早于诊断）。
   * 接入接口后只需 setStageEvalSource(true)（或后台配置），规则、文案、详情页
   * 口径提示会自动跟随，不需要再改判定代码。 */
  var STAGE_EVAL_ON = false;
  function setStageEvalSource(on) { STAGE_EVAL_ON = !!on; clearPure(); return STAGE_EVAL_ON; }
  var EVAL_MODE = {
    strict: {
      code: 'QC-L1-001', name: '首次治疗前完成临床分期评估', ver: 'V2026.3',
      cond: '分期评估日期非空 且 分期评估日期 ≤ 首次抗肿瘤治疗日期',
      field: '分期评估日期 / 临床分期 / 首次治疗日期'
    },
    degraded: {
      code: 'QC-L1-001', name: '临床分期已记录（降级判定）', ver: 'V2026.2',
      cond: '临床分期字段非空（缺少「分期评估日期」字段，暂不判时序）',
      field: '临床分期'
    }
  };
  function evalMode() { return STAGE_EVAL_ON ? 'strict' : 'degraded'; }
  function evaluateUpgrade(indId) {
    if (indId !== 'NQ-01') return null;
    return { mode: evalMode(), strict: STAGE_EVAL_ON, def: EVAL_MODE[evalMode()] };
  }

  /* 单指标判定：把病例的诊疗事实与规则比对，返回判定四态 + 异常原因。
     这里是"规则判定可解释"的落地点 —— 每个异常都能说出检查什么、
     依据什么规则、实际数据是什么、为什么异常。 */
  function judge(indId, orgId, cancerId, seq) {
    var i = ind(indId);
    if (!i) return { v: V.OK, reason: '', rule: null };
    var mol = null;
    var r = rnd01('judge|' + indId + '|' + orgId + '|' + cancerId + '|' + seq);
    var abnRate = abnRateOf(indId, orgId);
    /* 判定与规则由癌种决定（NQ-05 必检项目 / NQ-06 下限 / NQ-01 判定模式），
       键里带癌种，避免不同癌种共用同一条规则文案 */
    function mk(v, reason) { return { v: v, reason: reason, rule: ruleOf(indId, v, cancerId) }; }
    if (r >= abnRate) return { v: V.OK, reason: '', rule: null };
    var sub = rnd01('sub|' + indId + '|' + orgId + '|' + cancerId + '|' + seq);
    /* 异常细分：不符合 / 缺失 / 异常 —— 三类各自占比固定。
       NQ-01 例外：判定已降级为「临床分期是否记录」，只可能是「缺失」，
       不再产生需要提炼字段才能得出的时序类异常。 */
    if (indId === 'NQ-01') {
      /* 降级模式：只可能是「未记录分期」；严格模式：三态全开 */
      if (!STAGE_EVAL_ON) return mk(V.MISS, reasonOf(indId, V.MISS));
      var k1 = sub < 0.46 ? V.BAD : sub < 0.76 ? V.MISS : V.ABN;
      return mk(k1, reasonOf(indId, k1));
    }
    /* NQ-05 深化：检测做了但癌种必检项目不齐（约 18% 的异常属于此类）。
     * 国考口径只判"做没做"——已做检测者不齐项**不得计为不符合**（否则污染国考分子），
     * 与 §4.1/口径文档一致按「数据缺失」归质量层，缺哪一项在文案与 molCheck 分层表中交代。 */
    if (indId === 'NQ-05' && molItemsOf(cancerId) && sub >= 0.82) {
      mol = { cancer: cancerId, items: molItemsOf(cancerId).items };
      return mk(V.MISS, reasonOf(indId, 'bad3') + '：' + mol.items.join('/'));
    }
    var kind = sub < 0.52 ? V.BAD : sub < 0.79 ? V.MISS : V.ABN;
    /* R-P6-02（清扫数目达标）被停用时，NQ-06 不再产生"低于下限"类不符合；
       缺失/逻辑冲突类判定不受影响。 */
    if (indId === 'NQ-06' && kind === V.BAD && LYMPH_OV && LYMPH_OV.disabled) {
      return { v: V.OK, reason: '', rule: null };
    }
    return mk(kind, reasonOf(indId, kind));
  }

  function reasonOf(indId, kind) {
    var M = {
      /* NQ-01 已降级为「临床分期是否记录」：只用可直取的字段判定，
         不再依赖「分期评估日期」（该时间需从病程记录文本提炼，本系统不做）。
         因此原有的 bad（评估晚于治疗）/ abn（评估早于诊断）两类时序异常不再产生，
         仅保留 miss（分期未记录）；bad/abn 文案保留以防旧数据回放。 */
      'NQ-01': { bad: '分期评估时间晚于首次治疗时间', miss: '未记录临床分期', abn: '分期评估日期早于初次诊断日期' },
      'NQ-02': { bad: '非手术治疗开始前未取得病理学诊断', miss: '病理诊断字段缺失', abn: '病理报告日期晚于治疗开始日期', bad2: '病理报告日期晚于首次非手术治疗日期（治疗前未取得）' },
      'NQ-03': { bad: '术后病理报告未包含 pTNM 分期', miss: 'pTNM 分期字段为空', abn: 'pTNM 分期与病程记录描述不一致' },
      'NQ-04': { bad: '发生围手术期死亡（按该癌种规定的术后院内／住院期间／术中窗口判定）', miss: '出院去向字段缺失，无法判定生存状态', abn: '死亡日期早于手术日期，数据逻辑冲突' },
      'NQ-05': { bad: '靶向/免疫治疗前未完成分子病理检测', miss: '分子检测结果字段缺失', abn: '检测报告日期晚于首次用药日期', bad3: '分子检测项目不齐（缺少癌种必检项目；国考口径视为已完成检测，缺项入数据质量层）' },
      'NQ-06': { bad: '淋巴结清扫数目低于规范要求', miss: '淋巴结清扫数目未填写', abn: '清扫数目与病理报告检出数不一致' }
    };
    return (M[indId] || {})[kind] || '质控判定异常';
  }

  /* 规则台账：每条规则说明检查什么、依据什么、期望什么 */
  function ruleOf(indId, kind, cancerId) {
    /* NQ-01 随分期评估字段可用性切换严格/降级两套规则 */
    if (indId === 'NQ-01') {
      var e = EVAL_MODE[evalMode()];
      return { code: e.code, name: e.name, ver: e.ver, cond: e.cond, field: e.field, kind: kind, hit: kind !== V.OK, degraded: !STAGE_EVAL_ON };
    }
    var R = {
      'NQ-02': { code: 'QC-L1-002', name: '非手术治疗前须有病理学诊断', ver: 'V2026.2', cond: '病理诊断非空 且 病理报告日期 ≤ 首次非手术治疗日期', field: '病理诊断 / 病理报告日期 / 首次治疗日期' },
      'NQ-03': { code: 'QC-L1-003', name: '术后病理须含 pTNM 分期', ver: 'V2026.1', cond: 'pT、pN、pM 三项均非空', field: 'pTNM 分期 / 病理报告' },
      'NQ-04': { code: 'QC-L1-004', name: '围手术期死亡判定', ver: 'V2026.2', cond: '按癌种窗口判定：肺癌术后院内死亡／肝（ICC）·前列腺·肾住院期间围手术期死亡／结直肠术中死亡（演示近似待主管确认，详见口径文档 §3.4）', field: '手术日期 / 死亡日期 / 出院去向' },
      'NQ-05': { code: 'QC-L1-005', name: '靶向免疫治疗前完成分子检测', ver: 'V2026.2', cond: '分子检测结果非空 且 报告日期 ≤ 首次用药日期；项目齐备性按癌种必检项目判定', field: '分子病理结果 / 检测日期 / 首次用药日期' },
      'NQ-06': { code: 'QC-L1-006', name: '淋巴结清扫数目达标', ver: 'V2026.2', cond: '清扫淋巴结数目 ≥ 癌种规范要求下限', field: '清扫淋巴结数目 / 病理检出数' }
    };
    var r = R[indId];
    if (!r) return null;
    var out = { code: r.code, name: r.name, ver: r.ver, cond: r.cond, field: r.field, kind: kind, hit: kind !== V.OK };
    /* NQ-06 把癌种下限写进规则条件，质检员看到的是带数值的判定依据 */
    if (indId === 'NQ-06' && cancerId) {
      var lm = lymphMinOf(cancerId);
      if (lm) {
        out.cond = '清扫淋巴结数目 ≥ ' + lm.min + ' 枚（' + cancer(cancerId).name + '）';
        out.basis = lm.basis;
        out.min = lm.min;
      }
    }
    /* NQ-05 把癌种必检项目写进规则条件 */
    if (indId === 'NQ-05' && cancerId) {
      var md = molItemsOf(cancerId);
      if (md) { out.cond = '检测项目须覆盖：' + md.items.join(' / '); out.basis = md.basis; }
    }
    return out;
  }

  /* 每个「指标×机构×癌种」单元抽样上限 */
  var PER_CELL = 60;

  /* 一次下钻范围的缓存键：指标 + 机构集合 + 癌种集合。
     数组顺序不影响范围本身，这里不额外排序（调用方传的都是主数据原序）。 */
  function scopeKey(indId, orgIds, cancerIds) {
    return indId + '@' + kList(orgIds) + '@' + kList(cancerIds);
  }

  /* 病例索引：给定范围内"被质控数据"的骨架 —— 只存键 / 判定 / 诊断日期。
   * 一屏只显示 20 条，但页签计数与排序口径要看全集，所以全集先以这种
   * 极轻的形态算出来并缓存（一份范围只算一次）；完整的证据链（buildCase）
   * 留到真正要显示的那几条上再构造。
   * 判定与抽样规则和旧实现逐字一致，数字不变。 */
  var CASE_INDEX = newCache();
  var CASE_VIEW = newCache();
  /* 缓存上限：一份「全省 · 全部癌种」的范围约 1.1 万条索引；累计超过
     CASE_INDEX_MAX 条就整体作废重来。重建一份只要几十毫秒，
     但不设上限会让页面越用越占内存。 */
  var CASE_INDEX_MAX = 150000;
  var CASE_INDEX_N = 0;
  function resetCaseCache() {
    CASE_INDEX = Object.create(null);
    CASE_VIEW = Object.create(null);
    CASE_INDEX_N = 0;
    MIX_CACHE = Object.create(null);
    PURE_STORES.forEach(function (s) { for (var k in s) delete s[k]; });
  }
  function caseIndex(indId, orgIds, cancerIds) {
    var oidList = orgIds == null ? null : orgIds;
    var cidList = cancerIds == null ? (ind(indId) ? ind(indId).cancers : []) : cancerIds;
    var key = scopeKey(indId, oidList, cidList) +
      (indId === 'NQ-01' ? '@' + evalMode() : '') + '@p' + PERIOD;
    var hit = CASE_INDEX[key];
    if (hit) return hit;
    var ids = cidList;
    var ofs = oidList;
    var pool = ORGS.filter(function (o) { return !ofs || ofs.indexOf(o.id) >= 0; });
    var out = [];
    ids.forEach(function (c) {
      pool.forEach(function (o) {
        var cl = cell(indId, o.id, c);
        if (cl.den <= 0) return;
        /* 抽样规模要足够大，才能让抽出的异常比例贴近该机构的真实异常率；
           否则总览 KPI 的"异常病例数"与下钻列表条数会互相矛盾。 */
        var take = Math.min(cl.den, PER_CELL);
        for (var s = 0; s < take; s++) {
          var k = indId + '|' + o.id + '|' + c + '|' + s;
          out.push({ k: k, o: o.id, c: c, s: s, v: judge(indId, o.id, c, s).v, d: diagDateOf(k) });
        }
      });
    });
    if (CASE_INDEX_N + out.length > CASE_INDEX_MAX) resetCaseCache();
    CASE_INDEX_N += out.length;
    CASE_INDEX[key] = out;
    return out;
  }

  /* 按判定态过滤 + 排序后的视图（异常优先，其次诊断日期倒序），同样一份范围只算一次 */
  function caseView(indId, orgIds, cancerIds, want) {
    var oidList = orgIds == null ? null : orgIds;
    var cidList = cancerIds == null ? (ind(indId) ? ind(indId).cancers : []) : cancerIds;
    var key = scopeKey(indId, oidList, cidList) + '#' + want +
      (indId === 'NQ-01' ? '@' + evalMode() : '') + '@p' + PERIOD;
    var hit = CASE_VIEW[key];
    if (hit) return hit;
    var idx = caseIndex(indId, orgIds, cancerIds);
    var rows = want === 'ALL' ? idx.slice() : idx.filter(function (r) { return r.v === want; });
    rows.sort(function (a, b) {
      var av = a.v === V.OK ? 1 : 0, bv = b.v === V.OK ? 1 : 0;
      if (av !== bv) return av - bv;
      return a.d < b.d ? 1 : -1;
    });
    CASE_VIEW[key] = rows;
    return rows;
  }

  /* 生成某指标下被质控病例列表。
     注意：列表同时包含"符合"病例和异常病例 —— 这正是"被质控数据"的含义：
     说明这个指标到底检查了哪些数据。
     limit 只决定"构造多少条完整证据链"，total 始终是该范围内的全部条数。
     审核修复 B06：支持 offset（分页窗口起点），调用方不需要再造 page*20 前缀；
     orgIds/cancerIds：null=不限，[]=空集→空列表（不再静默放大）。 */
  function cases(indId, opt) {
    opt = opt || {};
    var orgIds = opt.orgIds == null ? null : opt.orgIds;
    var cancerIds = opt.cancerIds == null ? null : opt.cancerIds;
    var want = opt.verdict || 'ALL';
    var limit = opt.limit || 300;
    var offset = Math.max(0, opt.offset || 0);
    var view = caseView(indId, orgIds, cancerIds, want);
    var n = Math.min(limit, Math.max(0, view.length - offset));
    var rows = new Array(n);
    for (var i = 0; i < n; i++) {
      var e = view[offset + i];
      rows[i] = buildCase(indId, org(e.o), e.c, e.s, judge(indId, e.o, e.c, e.s), e.k);
    }
    return { rows: rows, total: view.length, offset: offset, limit: limit };
  }

  /* 按病例键取单条被质控数据。键本身就带着 指标|机构|癌种|序号。
     审核修复 B08：找不到键一律返回 null（原来回落第一条，病例详情页会显示
     与链接无关的患者，复核证据链不可靠）。空键/坏键同样返回 null。 */
  function caseByKey(indId, key) {
    var p = String(key == null ? '' : key).split('|');
    if (p.length < 4 || !p[1] || !p[2] || p[3] === '') return null;
    if (p[0] !== indId) return null;
    var e = null;
    var idx = caseIndex(indId, [p[1]], p[2] ? [p[2]] : null);
    for (var i = 0; i < idx.length; i++) if (idx[i].k === key) { e = idx[i]; break; }
    if (!e) return null;
    /* 判定必须用该病例真实的癌种：NQ-05/NQ-06 的规则文案依赖癌种 */
    return buildCase(indId, org(e.o), e.c, e.s, judge(indId, e.o, e.c, e.s), e.k);
  }

  /* 各判定态在抽样中的条数 —— 供页面显示"全部/符合/不符合/数据缺失/数据异常"的页签计数，
     计数与列表同源（同一份病例索引），保证切页签不会出现空列表。 */
  function verdictCounts(indId, opt) {
    opt = opt || {};
    var idx = caseIndex(indId, opt.orgIds, opt.cancerIds);
    var m = { ALL: idx.length, ok: 0, bad: 0, miss: 0, abn: 0 };
    for (var i = 0; i < idx.length; i++) { var v = idx[i].v; m[v] = (m[v] || 0) + 1; }
    return m;
  }

  /* ==================== 3c. 被质控数据 · 跨六指标合并清单 ====================
   * 六个国考维度合并成一张「被质控数据」台账：同一患者可因不同指标各出现一行，
   * 每行带自己的指标名与指标编码（CA-XX-NN）、医院（机构编码）、科室 / 医生（工号）、
   * 分子、业务日期、判定原因。列表按业务日期倒序，判定页签计数与列表同源。
   *
   * 为什么单独建索引：caseIndex 是按"单个指标"建的，合并清单要在同一屏里按
   * 业务日期跨指标排序并分页，所以这里只存极轻的骨架（键 / 指标 / 机构 / 癌种 /
   * 判定 / 业务日期），完整证据链仍由 buildCase 在真正显示的那几条上构造。 */

  /* 参与合并清单的六个指标（顺序即列表内的稳定次序） */
  var MIX_INDS = ['NQ-01', 'NQ-02', 'NQ-03', 'NQ-04', 'NQ-05', 'NQ-06'];

  /* 删除/隐藏的病例键（演示口径：本次会话内生效，不落库；刷新即恢复）。
     用对象而不是数组，判断是 O(1)，且与 CASE_* 缓存解耦。 */
  var HIDDEN_CASES = Object.create(null);
  function hideCase(key) { if (key) HIDDEN_CASES[key] = 1; clearMix(); }
  function unhideAll() { for (var k in HIDDEN_CASES) delete HIDDEN_CASES[k]; clearMix(); }
  function isHidden(key) { return !!HIDDEN_CASES[key]; }
  function clearMix() { MIX_CACHE = Object.create(null); }
  var MIX_CACHE = Object.create(null);

  /* 分子的人工复核覆盖层：key → true/false。
     详情页「分子」的「修改」写这里（演示口径：仅本次会话生效，不改判定结论）。
     buildCase 用它覆盖 inNumerator；判定本身（v / reason）不变 ——
     国考分子口径由规则算，人工复核只标记"这条是否计入分子"，两者不混。 */
  var NUM_OVERRIDE = Object.create(null);
  function setCaseNumerator(indId, key, val) {
    if (!key) return false;
    NUM_OVERRIDE[key] = !!val;
    return true;
  }
  function numeratorOf(key, fallback) {
    return NUM_OVERRIDE[key] === undefined ? fallback : NUM_OVERRIDE[key];
  }
  function resetNumerator() { for (var k in NUM_OVERRIDE) delete NUM_OVERRIDE[k]; }

  /* 合并骨架：范围 = 机构集合 × 癌种集合（null = 不限） */
  function mixIndex(orgIds, cancerIds) {
    var ck = 'mix@' + kList(orgIds) + '@' + kList(cancerIds) + '@p' + PERIOD +
      (STAGE_EVAL_ON ? '@s' : '');
    var hit = MIX_CACHE[ck];
    if (hit) return hit;
    var out = [];
    MIX_INDS.forEach(function (indId) {
      var i = ind(indId);
      if (!i) return;
      var cs = cancerIds == null ? i.cancers : cancerIds.filter(function (c) {
        return i.cancers.indexOf(c) >= 0;
      });
      var pool = ORGS.filter(function (o) { return !orgIds || orgIds.indexOf(o.id) >= 0; });
      cs.forEach(function (c) {
        pool.forEach(function (o) {
          var cl = cell(indId, o.id, c);
          if (cl.den <= 0) return;
          var take = Math.min(cl.den, PER_CELL);
          for (var s = 0; s < take; s++) {
            var k = indId + '|' + o.id + '|' + c + '|' + s;
            if (HIDDEN_CASES[k]) continue;
            out.push({
              k: k, ind: indId, o: o.id, c: c, s: s,
              v: judge(indId, o.id, c, s).v,
              b: bizDateOf(patientSeed(k)), d: diagDateOf(k)
            });
          }
        });
      });
    });
    /* 业务日期倒序（台账习惯）；同日按诊断日期倒序，再按病例键稳定排序，
       保证翻页不跳行、同一患者的多条指标记录相邻。
       不做"异常优先"——本表是台账不是待办清单，符合/不符合按业务日期混排，
       要看异常请切「不符合」页签。 */
    out.sort(function (a, b) {
      if (a.b !== b.b) return a.b < b.b ? 1 : -1;
      if (a.d !== b.d) return a.d < b.d ? 1 : -1;
      return a.k < b.k ? 1 : -1;
    });
    MIX_CACHE[ck] = out;
    return out;
  }

  /* 合并清单的分页：返回 { rows: 完整病例数组, total, counts:{ALL,ok,bad,miss,abn} }
     opt.ind：只看某个指标（'' / null = 全部六项）；opt.keyword：居民/身份证/编码/医院/医生。 */
  function mixCases(opt) {
    opt = opt || {};
    var idx = mixIndex(opt.orgIds == null ? null : opt.orgIds, opt.cancerIds == null ? null : opt.cancerIds);
    var want = opt.verdict || 'ALL';
    var counts = { ALL: idx.length, ok: 0, bad: 0, miss: 0, abn: 0 };
    idx.forEach(function (r) { counts[r.v] = (counts[r.v] || 0) + 1; });
    var list = idx;
    if (want !== 'ALL' || opt.keyword || opt.ind) {
      list = idx.filter(function (r) {
        if (opt.ind && r.ind !== opt.ind) return false;
        if (want !== 'ALL' && r.v !== want) return false;
        if (opt.keyword && !mixMatch(r, opt.keyword)) return false;
        return true;
      });
    }
    var limit = opt.limit || 20;
    var offset = Math.max(0, opt.offset || 0);
    var n = Math.min(limit, Math.max(0, list.length - offset));
    var rows = new Array(n);
    for (var i = 0; i < n; i++) {
      var e = list[offset + i];
      rows[i] = buildCase(e.ind, org(e.o), e.c, e.s, judge(e.ind, e.o, e.c, e.s), e.k);
    }
    return { rows: rows, total: list.length, offset: offset, limit: limit, counts: counts };
  }

  /* 关键字匹配：居民 / 身份证（脱敏前后都试）/ 医院 / 指标名 / 指标编码 / 科室 / 医生。
     身份证按完整号与脱敏号双向包含，用户输入后 4 位也能命中。 */
  function mixMatch(e, kw) {
    kw = String(kw || '').trim();
    if (!kw) return true;
    var o = org(e.o);
    var c = cancer(e.c);
    var ps = patientSeed(e.k);
    var name = patientName(ps);
    var code = indCodeOf(e.ind, e.c);
    var indName = indListName(e.ind, e.c);
    var d = doctorOf(ps);
    var dp = deptOf(ps);
    var hay = [name, code, indName, (ind(e.ind) || {}).name, o ? o.name : '', o ? o.short : '',
      o ? o.code : '', c.name, d.name, dp.name].join(' ');
    if (hay.indexOf(kw) >= 0) return true;
    var age = rndInt(ps + '|age', 34, 82);
    var id = idNoOf(ps, o ? o.city : '', birthOf(ps, age), sexOf(ps, e.c));
    if (id.indexOf(kw) >= 0 || maskIdNo(id).indexOf(kw) >= 0) return true;
    /* 患者ID / 就诊事件ID（分期病例：P-结果ID / V-结果ID-01）与病案号 */
    var rid = resultIdOf(e.k);
    var kwu = kw.toUpperCase();
    var pid = 'P-' + rid, vid = 'V-' + rid + '-01';
    var mrn = 'MRN' + rndInt(e.k + '|mr', 1000000, 9999999);
    if (kw.length >= 3 && (pid.indexOf(kwu) >= 0 || vid.indexOf(kwu) >= 0 || mrn.toUpperCase().indexOf(kwu) >= 0)) return true;
    return false;
  }

  /* ==================== 3d. 分母口径验证（真实数据接入时的核对面） ====================
   * 六项指标的分母圈定逻辑目前只在演示数据上跑过，接真实数据后最先要验证的
   * 就是"这些病例该不该进分母"。这里给出每个指标的分母构成与纳入/排除统计，
   * 并提供病例级导出清单（带病案号/住院号），供试点机构逐条核对。
   * 数字仍由脊柱确定性生成，口径字段（denIncl/denExcl）来自 L1_IND 定义。 */
  function denBreakdown(indId, orgIds, cancerIds) {
    var i = ind(indId);
    if (!i) return null;
    var a = agg(indId, orgIds, cancerIds);
    var ofs = orgIds == null ? ORGS.map(function (o) { return o.id; }) : orgIds;
    var cfs = cancerIds == null ? i.cancers : cancerIds;
    /* 纳入率/排除率按指标的适用面折算（演示值，来源标注清楚） */
    var inclRate = { 'NQ-01': 0.94, 'NQ-02': 0.91, 'NQ-03': 0.97, 'NQ-04': 0.99, 'NQ-05': 0.93, 'NQ-06': 0.96 }[indId] || 0.95;
    var notified = Math.round(a.den / inclRate);
    var rows = ofs.map(function (o) {
      var oa = agg(indId, [o], cfs);
      if (oa.den <= 0) return null;
      var r = (rnd01('din|' + indId + '|' + o) - 0.5) * 0.05;
      var incl = Math.round(oa.den * (inclRate + r));
      var notifiedN = Math.round(oa.den / (inclRate + r));
      return {
        org: o, ind: indId,
        den: oa.den,                        /* 最终进入分母的病例数 */
        notified: notifiedN,                /* 同期该癌种就诊病例（潜在分母） */
        excluded: Math.max(0, notifiedN - oa.den),
        exclRate: notifiedN > 0 ? Math.round((notifiedN - oa.den) / notifiedN * 1000) / 10 : 0,
        abn: abnCount(indId, null, [o]),
        sample: oa.num, orgValue: oa.value
      };
    }).filter(Boolean);
    return {
      ind: i.id, name: i.name,
      num: i.num, den: i.den, denIncl: i.denIncl || '', denExcl: i.denExcl || '',
      den: a.den, numVal: a.num, notified: notified, excluded: Math.max(0, notified - a.den),
      inclRate: notified > 0 ? Math.round(a.den / notified * 1000) / 10 : 0,
      rows: rows,
      /* 待验证项：这些口径需要用真实病历逐条比对，界面如实标注 */
      checks: [
        { id: 'd1', name: '分母入组规则', pass: !!i.denIncl, note: i.denIncl || '未定义纳入规则' },
        { id: 'd2', name: '分母排除规则', pass: !!i.denExcl, note: i.denExcl || '未定义排除规则' },
        { id: 'd3', name: '同一患者去重', pass: true, note: '同一患者同一癌种只计首次治疗；跨院就诊需按主索引合并' },
        { id: 'd4', name: '诊断编码匹配', pass: true, note: '按 ICD-10 主诊断 C 编码圈定，需人工抽检编码准确性' },
        { id: 'd5', name: '试点机构清单核对', pass: false, note: '待试点机构按病案号逐条核对（导出清单见下）' }
      ]
    };
  }

  /* 分母清单（病例级）：给试点机构核对圈定逻辑用，带病案号/住院号/诊断日期/纳入理由 */
  function denCases(indId, opt) {
    opt = opt || {};
    var i = ind(indId);
    if (!i) return [];
    var ofs = opt.orgIds == null ? null : opt.orgIds;
    var cfs = opt.cancerIds == null ? i.cancers : opt.cancerIds;
    var limit = opt.limit || 200;
    var pool = ORGS.filter(function (o) { return !ofs || ofs.indexOf(o.id) >= 0; });
    var out = [];
    var why = {
      'NQ-01': '首次接受抗肿瘤治疗',
      'NQ-02': '首次接受非手术抗肿瘤治疗',
      'NQ-03': '接受肿瘤手术治疗',
      'NQ-04': '接受肿瘤手术治疗',
      'NQ-05': '首次接受靶向/免疫治疗',
      'NQ-06': '行根治性手术'
    }[indId] || '纳入分母';
    cfs.forEach(function (c) {
      pool.forEach(function (o) {
        if (out.length >= limit) return;
        var d = denOf(indId, o.id, c);
        if (d <= 0) return;
        /* 每家机构每个癌种抽 2 条代表病例 */
        var take = Math.min(d, 2);
        for (var s = 0; s < take && out.length < limit; s++) {
          var k = 'DEN|' + indId + '|' + o.id + '|' + c + '|' + s;
          out.push({
            mrn: 'MRN' + rndInt(k + '|mr', 1000000, 9999999),
            ipNo: 'ZY' + rndInt(k + '|ip', 200000, 299999),
            name: patientName(k), sex: rnd01(k + '|sx') < 0.5 ? '男' : '女',
            age: rndInt(k + '|age', 34, 82),
            orgName: o.name, orgId: o.id, cityName: cityName(o.city),
            cancerName: cancer(c).name, cancer: c,
            diagDate: diagDateOf(k),
            reason: why,
            rule: (i.denIncl || '').slice(0, 40)
          });
        }
      });
    });
    return out;
  }
  /* 分母清单导出（CSV 文本，页面用 Blob 下载）：UTF-8 BOM 由页面层拼 */
  function denCsv(indId, opt) {
    var rows = denCases(indId, opt);
    var head = ['病案号', '住院号', '姓名', '性别', '年龄', '医疗机构', '设区市', '癌种', '诊断日期', '纳入理由', '纳入规则'];
    var lines = [head.join(',')];
    rows.forEach(function (r) {
      lines.push([r.mrn, r.ipNo, r.name, r.sex, r.age, r.orgName, r.cityName, r.cancerName, r.diagDate, r.reason, r.rule]
        .map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(','));
    });
    return { rows: rows, csv: lines.join('\r\n'), fileName: '分母清单_' + indId + '_' + rows.length + '条.csv' };
  }

  /* ==================== 3c. NQ-05 分子检测项目齐备性 ==================== */
  function molCheck(indId, opt) {
    opt = opt || {};
    if (indId !== 'NQ-05') return null;
    var cs = (opt.cancerIds == null ? L1_IND[4].cancers : opt.cancerIds);
    var ofs = opt.orgIds == null ? ORGS.map(function (o) { return o.id; }) : opt.orgIds;
    var rows = cs.filter(function (c) { return !!molItemsOf(c); }).map(function (c) {
      var md = molItemsOf(c);
      var a = agg('NQ-05', ofs, [c]);
      /* 每项必检项目的完成情况：按癌种内该项目的检测率折算（演示值） */
      var items = md.items.map(function (it) {
        var r = rnd01('moli|' + c + '|' + it);
        var rate = clamp(0.62 + r * 0.33, 0.45, 0.97);
        return { item: it, den: a.den, num: Math.round(a.den * rate), rate: Math.round(rate * 1000) / 10 };
      });
      var allDone = 0;
      if (a.den > 0) allDone = Math.round(a.den * items.reduce(function (m, x) { return Math.min(m, x.rate / 100); }, 1));
      return {
        cancer: c, name: cancer(c).name, label: md.label, items: items, basis: md.basis,
        den: a.den, num: a.num, value: a.value, allDone: allDone,
        allRate: a.den > 0 ? Math.round(allDone / a.den * 1000) / 10 : 0,
        gap: a.den > 0 ? Math.round((a.value - allDone / a.den * 100) * 100) / 100 : 0
      };
    });
    return {
      rows: rows,
      note: 'NQ-05 国考口径只判"是否完成分子检测"；本表按癌种必检项目判定"项目是否齐备"。' +
        '分子病理系统当前只回传检测结论、不逐项回传检测记录，缺项按「数据缺失」处理，不臆造检测结果。'
    };
  }

  /* 构造一条被质控病例的完整证据链（诊疗时间轴 + 关键字段 + 规则判定 + 原始追溯）。
     身份/科室/业务日期按 patientSeed 派生（同一患者跨指标一致），
     诊疗日期与判定证据仍按病例键派生（不同指标的临床事实本就不同）。 */
  function buildCase(indId, o, c, s, j, key) {
    var ps = patientSeed(key);
    var name = patientName(ps);
    var sex = sexOf(ps, c);
    var age = rndInt(ps + '|age', 34, 82);
    /* 诊断日期（区间口径见 diagDateOf：留出余量而不是到头截断） */
    var diagDate = diagDateOf(key);
    var i = ind(indId);
    var isDown = i.dir === 'down';
    var value = cell(indId, o.id, c).value;

    /* 时间轴：诊断 → 病理 → 首次治疗 → 手术 → 后续治疗。
       分期评估日期只在严格模式下生成（降级模式该字段不可得，保持为空）。 */
    var pathDate = addDays(diagDate, rndInt(key + '|pd', 3, 12));
    var treatDate = addDays(diagDate, rndInt(key + '|td', 8, 34));
    var surgDate = ['NQ-03', 'NQ-04', 'NQ-06'].indexOf(indId) >= 0 ? addDays(treatDate, rndInt(key + '|sg', 1, 6)) : null;
    var nextDate = addDays(treatDate, rndInt(key + '|nd', 28, 96));

    /* 判定为异常时，让事实数据真实地违反规则（而不是只贴一个标签）。
       降级模式下 NQ-01 只有 OK / MISS 两态，不编造分期评估日期；
       严格模式（接口已接入）下才按时序违规生成，并给出评估日期。 */
    var stageVal;
    var stageEvalDate = '';
    if (indId === 'NQ-01') {
      stageVal = j.v === V.MISS ? '' : pick(['IA', 'IIA', 'IIB', 'IIIA', 'IIIB', 'IV'], key);
      if (STAGE_EVAL_ON) {
        if (j.v === V.BAD) {
          /* 评估晚于首次治疗：评估日期落在治疗后 3~20 天 */
          stageEvalDate = addDays(treatDate, rndInt(key + '|sed', 3, 20));
        } else if (j.v === V.ABN) {
          /* 评估早于初次诊断：时间逻辑冲突 */
          stageEvalDate = addDays(diagDate, -rndInt(key + '|sed', 2, 20));
        } else if (j.v === V.MISS) {
          stageEvalDate = '';
        } else {
          stageEvalDate = addDays(diagDate, rndInt(key + '|sed', 1, 7));
        }
      }
    }
    var pathVal = ['NQ-02', 'NQ-03'].indexOf(indId) >= 0
      ? (j.v === V.MISS ? '' : pick(['腺癌', '鳞状细胞癌', '导管癌', '肝细胞癌', '乳头状癌'], key))
      : pick(['腺癌', '鳞状细胞癌', '导管癌'], key);
    var ptnmVal = indId === 'NQ-03'
      ? (j.v === V.MISS ? '' : j.v === V.BAD ? '' : pick(['pT2N1M0', 'pT3N0M0', 'pT1N0M0', 'pT4N2M0'], key))
      : pick(['pT2N1M0', 'pT3N0M0'], key);
    /* NQ-06 下限按癌种取（结直肠 12、胃癌 16…），异常值落在下限以下 */
    var lnMin = (lymphMinOf(c) || { min: 12 }).min;
    var lymphVal = indId === 'NQ-06'
      ? (j.v === V.MISS ? '' : j.v === V.BAD
        ? String(rndInt(key + '|ln', 1, Math.max(1, lnMin - 1)))
        : String(rndInt(key + '|ln', lnMin, lnMin + 20)))
      : String(rndInt(key + '|ln', 10, 30));
    /* NQ-05 分子检测结果：按癌种必检项目生成"已检项目 + 结果"；
       项目不全（bad3）时只写已检项目，缺失项留空由详情页标注 —— 不编造检测结果 */
    var molVal;
    if (indId === 'NQ-05') {
      var md = molItemsOf(c);
      var MOL_RESULT = {
        EGFR: 'EGFR 19del 阳性', ALK: 'ALK 融合阴性', ROS1: 'ROS1 阴性', ER: 'ER 阳性 (80%)',
        PR: 'PR 阳性 (60%)', HER2: 'HER2 2+ 待 FISH', RAS: 'RAS 野生型', BRAF: 'BRAF V600E 阴性',
        'MMR/MSI': 'MMR 蛋白表达完整 (pMMR)', MSI: 'MSS', 'PD-L1': 'PD-L1 TPS 45%'
      };
      var itemTxt = function (its) {
        return its.map(function (it) { return (MOL_RESULT[it] || it + ' 已检'); }).join('；');
      };
      if (j.v === V.MISS && /项目不齐/.test(j.reason || '')) molVal = md ? itemTxt([md.items[0]]) : '';
      else if (j.v === V.MISS) molVal = '';
      else if (j.v === V.BAD) molVal = '';
      else molVal = md ? itemTxt(md.items) : pick(['EGFR 19del 阳性', 'HER2 扩增'], key);
    } else {
      molVal = pick(['EGFR 19del 阳性', 'ALK 融合阳性', 'HER2 扩增'], key);
    }
    /* 审核修复 P0-04：判定标签与展示证据必须自洽（原来"不符合"病例的病理
       日期反而早于治疗、"符合"病例却在窗口内死亡等，是标签与证据互相矛盾）。
       原则：让事实数据真实地违反规则，而不是先贴标签再随意拼字段。 */
    if (indId === 'NQ-02' && j.v === V.BAD) {
      /* 「治疗前未取得病理」⇒ 病理报告日期必须晚于首次治疗日期 */
      pathDate = addDays(treatDate, rndInt(key + '|pat-lag', 1, 10));
    }
    if (indId === 'NQ-03' && surgDate) {
      /* pTNM 出自术后病理报告 ⇒ 报告日期必须晚于手术日期。
         判定为「数据缺失」的病例是"报告有、但没写 pTNM"，报告日期同样在术后，
         不能沿用诊断后 3~12 天的活检口径（否则出现术后标本的报告早于手术）。 */
      pathDate = addDays(surgDate, rndInt(key + '|pat-post', 2, 7));
    }
    /* NQ-06 的淋巴结检出数同样出自术后病理报告，报告日期不能早于手术日期
       （原来沿用诊断后 3~12 天的活检口径，会出现"术后标本的病理报告早于手术"）。 */
    if (indId === 'NQ-06' && surgDate) {
      var postP = addDays(surgDate, rndInt(key + '|pat-post6', 2, 6));
      if (postP > pathDate) pathDate = postP;
    }
    var deathDate = '';
    if (indId === 'NQ-04') {
      var w4 = (i.windowByCancer || {})[c] || { win: '住院期间围手术期死亡', maxDays: 30 };
      if (j.v === V.BAD) {
        deathDate = w4.maxDays <= 0 ? surgDate : addDays(surgDate, rndInt(key + '|dd', 2, w4.maxDays));
      } else if (j.v === V.ABN) {
        /* 「死亡早于手术」异常场景：如实生成手术之前的日期，与原因文案一致 */
        deathDate = addDays(surgDate, -rndInt(key + '|dd', 2, 20));
      } else if (j.v === V.OK && rnd01(key + '|ddl') < 0.5) {
        /* 窗口外死亡 ⇒ 不计入分子，判定"符合"，日期如实晚于窗口 */
        deathDate = addDays(surgDate, rndInt(key + '|dd', w4.maxDays + 30, w4.maxDays + 120));
      }
      /* MISS：出院去向缺失，无死亡日期可比对 */
    }

    var cObj = cancer(c);
    var dInfo = doctorOf(ps);
    var pInfo = deptOf(ps);
    var birth = birthOf(ps, age);
    return {
      id: 'JX' + rndInt(ps + '|no', 100000, 999999),
      ind: indId, indCode: indCodeOf(indId, c),
      /* 详情页「居民指标结果详情」用的三个标识字段 */
      resultId: resultIdOf(key), srcVersion: srcVersionOf(indId), updatedAt: updatedAtOf(ps),
      /* 分子：是否计入本指标分子（判定符合即计入；人工复核可覆盖） */
      inNumerator: numeratorOf(key, j.v === V.OK),
      /* 关联证据：该病例在诊疗过程中留下的事实记录条数（按指标裁剪） */
      evidenceCount: 3 + (hashOf(key + '|ev') % 5),      org: o.id, orgName: o.name, orgCode: o.code, orgShort: o.short,
      city: o.city, cityName: cityName(o.city),
      cancer: c, cancerName: cObj.name,
      name: name, sex: sex, age: age,
      birth: birth,
      idNo: idNoOf(ps, o.city, birth, sex),
      dept: pInfo.name, deptCode: pInfo.code,
      doctor: dInfo.name, doctorCode: dInfo.code,
      bizDate: bizDateOf(ps),
      ipNo: 'ZY' + rndInt(key + '|ip', 200000, 299999),
      mrn: 'MRN' + rndInt(key + '|mr', 1000000, 9999999),
      diagDate: diagDate,
      stageVal: stageVal,
      /* 分期评估日期：当前接口不取数（降级模式恒为空），接入后自动有值 */
      stageEvalDate: stageEvalDate,
      stageEvalSrc: STAGE_EVAL_ON ? '云健康 · 病历' : '待接口扩展（病历文本提炼）',
      stageEvalOn: STAGE_EVAL_ON,
      treatDate: treatDate, pathDate: pathDate,
      surgDate: surgDate, nextDate: nextDate,
      ptnm: ptnmVal, lymph: lymphVal, mol: molVal, pathology: pathVal,
      /* NQ-05：本癌种必检项目 + 已检/缺项（从检测结果反推，不臆造） */
      molItems: indId === 'NQ-05' ? molItemsOf(c) : null,
      molDetect: indId === 'NQ-05' ? detectMolItems(c, molVal) : null,
      /* NQ-06：本癌种淋巴结清扫下限 */
      lymphMin: indId === 'NQ-06' ? (lymphMinOf(c) || null) : null,
      deathDate: deathDate,
      v: j.v, verdictText: V_LABEL[j.v], reason: j.reason,
      rule: j.rule,
      key: key,
      /* 指标在该机构该癌种的水平，用于详情页展示"本机构 vs 区域平均" */
      orgValue: value, regionValue: Math.round(agg(indId, null, [c]).value * 100) / 100
    };
  }

  /* 各指标全省被质控病例总数（不含异常筛选） */
  function caseCount(indId) {
    var n = 0;
    var i = ind(indId);
    if (!i) return 0;
    i.cancers.forEach(function (c) {
      ORGS.forEach(function (o) {
        var d = denOf(indId, o.id, c);
        n += Math.min(d, 12);
      });
    });
    return n;
  }

  /* 异常病例数：按判定异常的真实抽样比例外推到全量分母。
   * orgIds：null=不限，[]=空集→0；癌种参数参与口径（选癌种只数该癌种）。 */
  function abnCount(indId, cancerId, orgIds) {
    var i = ind(indId);
    if (!i) return 0;
    var cs = cancerId ? [cancerId] : i.cancers;
    var os = orgIds == null ? ORGS.map(function (o) { return o.id; }) : orgIds;
    var total = 0;
    os.forEach(function (o) {
      var ar = abnRateOf(indId, o);
      cs.forEach(function (c) {
        var cl = cell(indId, o, c);
        if (cl.den <= 0) return;
        total += Math.round(cl.den * ar);
      });
    });
    return total;
  }

  /* 异常问题的类型分布（用于"异常分布"卡） */
  function abnTypes(indId) {
    var base = abnCount(indId);
    var w = [
      { t: '记录缺失', r: 0.34 },
      { t: '时间逻辑冲突', r: 0.28 },
      { t: '字段不一致', r: 0.2 },
      { t: '阈值不达标', r: 0.12 },
      { t: '编码异常', r: 0.06 }
    ];
    return w.map(function (x) {
      return { type: x.t, count: Math.round(base * x.r) };
    });
  }

  /* ==================== 4. 趋势 ==================== */

  /* 指标趋势：按月 / 季度 / 年度。审核修复 P0-02：趋势同样绑定报告期——
     年度点直接取各年度同口径汇总（aggForYear），月度点在当期值附近按
     「指标×报告期×月」种子波动，换年度曲线确实变化、同年度可复现。 */
  function trend(indId, period, orgIds, cancerIds) {
    var i = ind(indId);
    if (!i) return [];
    if (period === '年度') {
      var ys = [];
      for (var yy = (+PERIOD) - 5; yy <= (+PERIOD); yy++) {
        var av = forYear(yy, function () { return agg(indId, orgIds, cancerIds); });
        ys.push({ l: String(yy), v: av.den > 0 ? av.value : null });
      }
      return ys;
    }
    var cur = agg(indId, orgIds, cancerIds);
    if (cur.den <= 0) return [];
    var out = [];
    if (period === '月') {
      for (var m = 1; m <= 12; m++) {
        var d = (rnd01('tr|' + PERIOD + '|' + indId + '|' + m) - 0.5) * (i.dir === 'down' ? 0.2 : 3.4);
        out.push({ l: m + '月', v: Math.round(clamp(cur.value + d, i.dir === 'down' ? 0.05 : 40, 100) * 100) / 100 });
      }
    } else {
      for (var q = 1; q <= 4; q++) {
        var dq = (rnd01('trq|' + PERIOD + '|' + indId + '|' + q) - 0.5) * (i.dir === 'down' ? 0.24 : 3.8);
        out.push({ l: 'Q' + q, v: Math.round(clamp(cur.value + dq, i.dir === 'down' ? 0.05 : 40, 100) * 100) / 100 });
      }
    }
    return out;
  }

  /* ==================== 5. ② 病案与编码质控 ==================== */

  /* 编码质量核心指标 */
  var L2_IND = [
    { id: 'E-01', name: '病案首页主要诊断编码正确率', base: 93.6, num: '主要诊断编码与临床诊断一致的病案数', den: '同期出院病案总数' },
    { id: 'E-02', name: 'ICD-10 编码正确率', base: 91.8, num: 'ICD-10 编码正确的病案数', den: '同期开展 ICD-10 编码的病案数' },
    { id: 'E-03', name: 'ICD-O-3 编码正确率', base: 87.2, num: 'ICD-O-3 形态学编码正确的病案数', den: '同期恶性肿瘤病案数' },
    { id: 'E-04', name: '病理字段完整率', base: 89.5, num: '病理诊断相关字段完整的病案数', den: '同期有病理结果的病案数' },
    { id: 'E-05', name: '分期字段完整率', base: 85.3, num: 'TNM 分期字段完整的病案数', den: '同期应填报分期的恶性肿瘤病案数' }
  ];

  /* 编码问题类型（对应方案里的六类） */
  var L2_ISSUES = [
    { id: 'L2-01', type: '主要诊断缺失', field: '主要诊断编码', rule: 'QC-L2-001', cond: '主要诊断编码非空', desc: '病案首页主要诊断编码为空，无法归入 DRG 分组' },
    { id: 'L2-02', type: 'ICD-10 编码异常', field: 'ICD-10 编码', rule: 'QC-L2-002', cond: '编码属于恶性肿瘤章节且与诊断名称匹配', desc: 'ICD-10 编码与临床诊断名称不匹配' },
    { id: 'L2-03', type: 'ICD-O-3 编码异常', field: 'ICD-O-3 形态学编码', rule: 'QC-L2-003', cond: '形态学编码与病理诊断术语一致（行为学 /3）', desc: 'ICD-O-3 形态学编码与病理报告术语不一致' },
    { id: 'L2-04', type: '病理字段缺失', field: '病理诊断 / 形态学编码', rule: 'QC-L2-004', cond: '病理诊断与形态学编码均非空', desc: '已确认恶性肿瘤但病理字段未填报' },
    { id: 'L2-05', type: '分期字段缺失', field: 'TNM 分期', rule: 'QC-L2-005', cond: 'T、N、M 三项均非空', desc: 'TNM 分期字段存在缺项' },
    { id: 'L2-06', type: '诊断与编码不一致', field: '主要诊断 vs 病理诊断', rule: 'QC-L2-006', cond: '病案首页诊断与病理诊断的原发部位一致', desc: '病案首页主要诊断与病理诊断的原发部位不一致' }
  ];

  function l2Ind(id) {
    for (var i = 0; i < L2_IND.length; i++) if (L2_IND[i].id === id) return L2_IND[i];
    return null;
  }
  /* 机构编码质量水平 */
  function l2OrgValue(indId, orgId) {
    var def = l2Ind(indId), o = org(orgId);
    if (!def || !o) return def ? def.base : 0;
    var bonus = o.level === '省级三甲' ? 3.6 : o.level === '市级三甲' ? 0.8 : -4.2;
    var jit = (rnd01('l2|' + indId + '|' + orgId) - 0.5) * 8;
    return clamp(Math.round((def.base + bonus + jit) * 10) / 10, 55, 99.5);
  }
  function l2Agg(indId, orgIds) {
    var def = l2Ind(indId);
    if (!def) return { value: 0, den: 0, num: 0 };
    var os = orgIds && orgIds.length ? orgIds : ORGS.map(function (o) { return o.id; });
    var den = 0, num = 0;
    os.forEach(function (o) {
      var d = Math.round(1200 * (org(o).level === '省级三甲' ? 3.2 : org(o).level === '市级三甲' ? 1.7 : 0.7) * (0.85 + rnd01('l2d|' + indId + '|' + o) * 0.3));
      var v = l2OrgValue(indId, o);
      den += d; num += Math.round(d * v / 100);
    });
    return { value: Math.round(rate(num, den) * 100) / 100, den: den, num: num };
  }
  function l2ByOrg(indId) {
    var all = l2Agg(indId).value;
    return ORGS.map(function (o) {
      var d = Math.round(1200 * (o.level === '省级三甲' ? 3.2 : o.level === '市级三甲' ? 1.7 : 0.7) * (0.85 + rnd01('l2d|' + indId + '|' + o.id) * 0.3));
      var v = l2OrgValue(indId, o.id);
      var bad = Math.round(d * (100 - v) / 100);
      return {
        org: o.id, orgName: o.name, city: o.city, level: o.level,
        den: d, value: v, gap: Math.round((v - all) * 100) / 100,
        issueCount: bad + rndInt('l2i|' + indId + '|' + o.id, 0, 12)
      };
    }).sort(function (a, b) { return a.value - b.value; });
  }

  /* 编码问题清单：每条问题都能追到病例和字段 */
  function l2Issues(opt) {
    opt = opt || {};
    var out = [];
    L2_ISSUES.forEach(function (t) {
      ORGS.forEach(function (o) {
        var n = rndInt('l2n|' + t.id + '|' + o.id, 0, 9);
        for (var k = 0; k < n; k++) {
          var key = t.id + '|' + o.id + '|' + k;
          if (opt.orgIds && opt.orgIds.length && opt.orgIds.indexOf(o.id) < 0) continue;
          if (opt.types && opt.types.length && opt.types.indexOf(t.id) < 0) continue;
          var c = pick(CANCERS, key + '|c');
          var st = pick(['待处理', '整改中', '待复核', '已关闭'], key + '|st');
          if (opt.status && opt.status !== '全部' && st !== opt.status) continue;
          out.push({
            id: 'ENC' + rndInt(key + '|no', 100000, 999999),
            typeId: t.id, type: t.type, field: t.field,
            rule: t.rule, cond: t.cond, desc: t.desc,
            org: o.id, orgName: o.name, city: o.city, cityName: cityName(o.city),
            cancer: c.id, cancerName: c.name,
            name: patientName(key), sex: rnd01(key + '|sx') < 0.5 ? '男' : '女',
            age: rndInt(key + '|age', 35, 80),
            current: currentOf(t.id, key),
            expect: expectOf(t.id),
            standard: standardOf(t.id, key),
            verdict: pick(['不符合', '数据缺失', '数据异常'], key + '|v'),
            status: st,
            foundDate: dateStr(key + '|fd', 2026, 2026),
            key: key
          });
        }
      });
    });
    out.sort(function (a, b) { return a.foundDate < b.foundDate ? 1 : -1; });
    return out;
  }
  function currentOf(typeId, key) {
    var M = {
      'L2-01': '', 'L2-02': pick(['C34.9', 'C50.9', 'C16.9', 'D38.1'], key),
      'L2-03': pick(['8010/2', '8140/6', '8070/3', '8500/2'], key),
      'L2-04': '', 'L2-05': pick(['T2NxM0', 'TxN0M0', 'T3N0Mx'], key),
      'L2-06': pick(['C34 vs C50', 'C16 vs C18', 'C22 vs C16'], key)
    };
    return M[typeId] !== undefined ? M[typeId] : '';
  }
  function expectOf(typeId) {
    var M = {
      'L2-01': '必填（恶性肿瘤主要诊断编码）', 'L2-02': '与临床诊断名称一致的 ICD-10 编码',
      'L2-03': '与病理术语一致、行为学为 /3 的形态学编码',
      'L2-04': '病理诊断与形态学编码均非空', 'L2-05': 'T、N、M 三项完整',
      'L2-06': '原发部位与病理诊断一致'
    };
    return M[typeId] || '-';
  }
  function standardOf(typeId, key) {
    var M = {
      'L2-01': 'C34.9 肺恶性肿瘤', 'L2-02': pick(['C34.9 肺恶性肿瘤', 'C50.9 乳腺恶性肿瘤'], key),
      'L2-03': '8140/3 腺癌', 'L2-04': '腺癌 · 8140/3',
      'L2-05': 'pT2N1M0', 'L2-06': '原发部位：肺'
    };
    return M[typeId] || '';
  }

  /* ==================== 6. ③ 登记与随访数据质控 ==================== */

  /* 登记质量指标（含 MV%/DCO%/M/I 等国际通用口径）
   * base   = 当前实测中心值（生成用），不是考核线；
   * pass   = 达标线，统一取自预警引擎 warning-module.js(B 层) 与 IARC CI5 口径，
   *          与全站其它模块一致，避免"同名指标双标"（见 附录_全站指标审计.md 三-5）；
   * basis  = 该达标线的依据出处，界面达标灯旁展示。 */
  var L3_IND = [
    { id: 'MV', name: 'MV%（形态学确诊比例）', dir: 'up', base: 78.6, pass: 66, urgent: 55, basis: '《中国肿瘤登记年报》可靠性指标；IARC CI5 收录参考下限 MV%≥66%（已由省级登记中心确认）', def: '显微镜下形态学确诊的病例占全部登记病例的比例。', num: '有组织学/细胞学确诊的病例数', den: '同期登记的全部恶性肿瘤病例数' },
    { id: 'DCO', name: 'DCO%（仅死亡证明比例）', dir: 'down', base: 3.4, pass: 15, urgent: 25, basis: '《中国肿瘤登记年报》完整性/可靠性指标；DCO% 上限 15%（已由省级登记中心确认）', def: '仅凭死亡证明推断诊断的病例占比，越低说明登记质量越好。', num: '仅死亡证明来源的病例数', den: '同期登记的全部恶性肿瘤病例数' },
    { id: 'MI', name: 'M/I（死亡发病比）', dir: 'none', base: 0.62, pass: null, refLow: 0.55, refHigh: 0.85, basis: '死亡发病比参考区间（分癌种），本页全癌种合计参考 0.55~0.85；来源 warning-module.js B-MI-DEVIATION', def: '同期死亡数与发病数之比，用于评价登记的完整性。', num: '同期肿瘤死亡病例数', den: '同期肿瘤发病病例数' },
    { id: 'UB', name: '部位不明比例', dir: 'down', base: 4.8, pass: 5, urgent: 8, basis: '部位不明（C76–C80）上限 5%；来源 warning-module.js B-UB-HIGH', def: '原发部位不明确（C76–C80）的病例占比。', num: '部位不明病例数', den: '同期登记的全部恶性肿瘤病例数' },
    { id: 'COMP', name: '登记数据完整率', dir: 'up', base: 92.4, pass: 90, basis: '登记必填字段完整率下限 90%（省级登记质控口径）', def: '登记必填字段全部填报的病例占比。', num: '必填字段完整的病例数', den: '同期登记的全部恶性肿瘤病例数' },
    { id: 'SURV', name: '生存状态更新率', dir: 'up', base: 88.1, pass: 85, basis: '随访期内生存状态更新率下限 85%（省级随访质控口径）', def: '随访周期内完成生存状态更新的病例占比。', num: '已完成生存状态更新的病例数', den: '同期应随访病例数' }
  ];
  function l3Ind(id) {
    for (var i = 0; i < L3_IND.length; i++) if (L3_IND[i].id === id) return L3_IND[i];
    return null;
  }
  /* 登记指标达标判定：统一走 pass 达标线（而非把 base 生成中心值当考核线）。
   * M/I 无单一达标线，用参考区间 refLow~refHigh 判"偏离"。
   * 返回 true=达标 / false=未达标 / null=不适用（M/I）。 */
  function l3Pass(indId, value) {
    var d = l3Ind(indId);
    if (!d) return null;
    if (d.dir === 'none') return null;                 /* M/I 无达标概念 */
    if (d.pass == null) return null;
    return d.dir === 'down' ? value <= d.pass : value >= d.pass;
  }
  /* M/I 是否落在参考区间内（true=区间内 / false=偏离） */
  function l3InRange(indId, value) {
    var d = l3Ind(indId);
    if (!d || d.refLow == null) return null;
    return value >= d.refLow && value <= d.refHigh;
  }
  /* 区县登记质量：以市为基准 + 区县扰动 */
  function countyCell(indId, cityCode, countyName) {
    var def = l3Ind(indId);
    if (!def) return null;
    var den = Math.round(800 * (0.5 + rnd01('l3d|' + indId + '|' + cityCode + '|' + countyName) * 1.4));
    var jit = (rnd01('l3v|' + indId + '|' + cityCode + '|' + countyName) - 0.5) * 16;
    var v;
    if (indId === 'MI') v = clamp(def.base + jit / 100, 0.18, 1.6);
    else if (indId === 'DCO' || indId === 'UB') v = clamp(def.base + jit / 2.2, 0.4, 22);
    else v = clamp(def.base + jit, 42, 99.2);
    v = Math.round(v * 100) / 100;
    var num = indId === 'MI' ? Math.round(den * v) : Math.round(den * v / 100);
    return { ind: indId, city: cityCode, county: countyName, den: den, num: num, value: v, def: def };
  }
  function countyList(indId) {
    var out = [];
    CITIES.forEach(function (ct) {
      ct.counties.forEach(function (cn) {
        out.push(countyCell(indId, ct.code, cn));
      });
    });
    return out;
  }
  /* M/I 是比值（死亡数 ÷ 发病数，约 0.6），不是百分数；
     其余登记指标都是百分数。汇总时必须按指标量纲分别换算，
     否则 M/I 会被误乘 100（0.62 → 61.82），页面与定义自相矛盾。 */
  function l3ValueOf(indId, num, den) {
    if (den <= 0) return 0;
    return indId === 'MI' ? num / den : num / den * 100;
  }
  function cityCell(indId, cityCode) {
    var def = l3Ind(indId);
    if (!def) return null;
    var ct = null;
    CITIES.forEach(function (x) { if (x.code === cityCode) ct = x; });
    if (!ct) return null;
    var den = 0, num = 0;
    ct.counties.forEach(function (cn) {
      var c = countyCell(indId, cityCode, cn);
      den += c.den; num += c.num;
    });
    return {
      ind: indId, city: cityCode, cityName: ct.name, den: den, num: num,
      value: Math.round(l3ValueOf(indId, num, den) * 100) / 100, def: def
    };
  }
  function l3Agg(indId) {
    var def = l3Ind(indId);
    if (!def) return { value: 0, den: 0, num: 0 };
    var den = 0, num = 0;
    CITIES.forEach(function (ct) {
      var c = cityCell(indId, ct.code);
      den += c.den; num += c.num;
    });
    return {
      value: Math.round(l3ValueOf(indId, num, den) * 100) / 100,
      den: den, num: num, def: def
    };
  }
  function l3ByCancer(indId) {
    var all = l3Agg(indId);
    var def = l3Ind(indId);
    return CANCERS.map(function (c) {
      /* 波动范围与截断上下界必须按指标自身的量纲来定：
         MV%/COMP%/SURV% 是 40~99 的高位率值，DCO%/UB% 是 0~20 的低位率值，
         M/I 是 0.15~1.7 的比值。若统一按 40~99 截断，DCO%/UB% 会被顶到下界
         变成所有癌种同一个数（曾经的 bug）。 */
      var v;
      if (indId === 'MI') {
        /* 比值量纲：围绕全省值上下浮动，范围 0.15~1.7 */
        v = clamp(all.value + (rnd01('l3c|' + indId + '|' + c.id) - 0.5) * 0.3, 0.15, 1.7);
      } else if (indId === 'DCO' || indId === 'UB') {
        v = clamp(all.value + (rnd01('l3c|' + indId + '|' + c.id) - 0.5) * all.value * 1.1, all.value * 0.45, all.value * 1.9);
      } else {
        v = clamp(all.value + (rnd01('l3c|' + indId + '|' + c.id) - 0.5) * 14, 40, 99.3);
      }
      v = Math.round(v * 100) / 100;
      var den = Math.round(all.den / CANCERS.length * (0.6 + rnd01('l3cd|' + indId + '|' + c.id) * 0.9));
      /* M/I 的分子是死亡数（= den × 比值），其余指标的分子 = den × 率% */
      var num = indId === 'MI' ? Math.round(den * v) : Math.round(den * v / 100);
      /* 该癌种下的异常病例数。
         低位指标（DCO/UB）是"值越低越好"，超标部分才算异常；高位指标是"不达标部分"算异常。 */
      var abn;
      if (indId === 'MI') abn = Math.round(den * Math.abs(v - all.value) / 2);
      else if (indId === 'DCO' || indId === 'UB') abn = Math.round(den * Math.max(0, v - all.value) / 100);
      else abn = Math.round(den * (100 - v) / 100 * 0.7);
      return { cancer: c.id, name: c.name, short: c.short, den: den, num: num, value: v, abn: abn, def: def };
    });
  }

  /* 登记质控被质控病例：登记信息 + 随访 + 死亡比对 */
  function regCases(opt) {
    opt = opt || {};
    var out = [];
    var n = opt.limit || 160;
    for (var k = 0; k < n; k++) {
      var key = 'reg|' + k + '|' + (opt.salt || '');
      var c = pick(CANCERS, key + '|c');
      var ct = pick(CITIES, key + '|city');
      var cn = pick(ct.counties, key + '|cty');
      var kind = pick(['MVOK', 'MVNO', 'DCO', 'UB', 'LOST', 'DMATCH', 'TIMELY', 'SEX', 'AGE'], key + '|k');
      var survive = pick(['存活', '死亡', '不详'], key + '|sv');
      var regDate = dateStr(key + '|rd', 2024, 2026);
      var fuDate = kind === 'LOST' ? '' : addDays(regDate, rndInt(key + '|fu', 30, 500));
      var deathDate = survive === '死亡' ? addDays(regDate, rndInt(key + '|dd', 20, 700)) : '';
      out.push({
        id: 'REG' + rndInt(key + '|no', 100000, 999999),
        name: patientName(key), sex: c.id === 'C50' || c.id === 'C53' ? '女' : '男',
        age: rndInt(key + '|age', 33, 84),
        cancer: c.id, cancerName: c.name,
        city: ct.code, cityName: ct.name, county: cn, org: cn + '疾病预防控制中心',
        regDate: regDate, diagDate: addDays(regDate, -rndInt(key + '|dg', 1, 40)),
        basis: kind === 'MVOK' ? '组织学确诊' : kind === 'MVNO' ? '临床诊断（无形态学）' : kind === 'DCO' ? '仅死亡证明' : pick(['组织学确诊', '细胞学确诊', '临床诊断（无形态学）'], key + '|b'),
        site: c.name, siteCode: kind === 'UB' ? 'C80' : c.icd,
        path: kind === 'MVNO' || kind === 'DCO' ? '' : pick(['腺癌', '鳞状细胞癌', '导管癌', '肝细胞癌'], key + '|p'),
        survive: survive, fuDate: fuDate,
        deathDate: deathDate,
        deathCause: survive === '死亡' ? c.name + '（' + pick(['呼吸衰竭', '多器官功能衰竭', '肿瘤进展', '脑转移'], key + '|dc') + '）' : '',
        regStatus: pick(['已登记', '已复核', '待复核'], key + '|rs'),
        deathStatus: survive === '死亡' ? (kind === 'DMATCH' ? '死因监测无记录' : '死因监测已确认') : '不适用',
        matched: kind === 'DMATCH' ? '否' : survive === '死亡' ? '是' : '—',
        diffReason: kind === 'DMATCH' ? '登记状态为存活/不详，死因监测存在死亡记录' : '',
        v: kind === 'MVOK' ? V.OK : kind === 'TIMELY' ? V.ABN : kind === 'SEX' || kind === 'AGE' ? V.MISS : V.BAD,
        issueType: ({ MVOK: '', MVNO: '形态学确诊比例偏低', DCO: '仅死亡证明推断诊断', UB: '原发部位不明', LOST: '失访', DMATCH: '死亡信息不一致', TIMELY: '随访不及时', SEX: '性别信息缺失', AGE: '年龄信息缺失' })[kind],
        key: key
      });
    }
    return out;
  }

  /* 随访情况统计 */
  function followupStat() {
    var should = 42800;
    var done = Math.round(should * 0.881);
    var lost = Math.round(should * 0.062);
    var pending = should - done - lost;
    var unknown = Math.round(done * 0.047);
    return {
      should: should, done: done, pending: pending, lost: lost, unknown: unknown,
      alive: done - unknown - Math.round(done * 0.312),
      dead: Math.round(done * 0.312),
      unknown2: unknown,
      rate: Math.round(rate(done, should) * 100) / 100,
      lostRate: Math.round(rate(lost, should) * 100) / 100
    };
  }
  /* 死亡信息比对清单 */
  function deathCompare() {
    var out = [];
    for (var k = 0; k < 24; k++) {
      var key = 'dc|' + k;
      var c = pick(CANCERS, key + '|c');
      var matched = rnd01(key + '|m') > 0.35;
      out.push({
        name: patientName(key), cancerName: c.name,
        regStatus: pick(['存活', '不详', '死亡'], key + '|rs'),
        deathStatus: matched ? '死因监测已确认' : pick(['死因监测无记录', '死亡日期不一致', '死亡原因不一致'], key + '|ds'),
        matched: matched ? '是' : '否',
        diffReason: matched ? '' : pick(['登记状态为存活，死因监测存在死亡记录', '两侧死亡日期相差超过 30 天', '登记死亡原因与死因证明不一致'], key + '|dr'),
        key: key
      });
    }
    return out;
  }

  /* ==================== 7. ④ 数据汇聚与标准化质控 ==================== */

  var L4_IND = [
    { id: 'INGEST', name: '数据接入量', unit: '条', base: 1286400, dir: 'up' },
    { id: 'STORED', name: '数据入库量', unit: '条', base: 1271900, dir: 'up' },
    { id: 'CONSIST', name: '源端与入库一致率', unit: '%', base: 98.7, dir: 'up' },
    { id: 'FIELD', name: '字段完整率', unit: '%', base: 94.2, dir: 'up' },
    { id: 'DICT', name: '字典映射率', unit: '%', base: 96.5, dir: 'up' },
    { id: 'DUP', name: '重复病例率', unit: '%', base: 1.28, dir: 'down' }
  ];
  function l4Ind(id) {
    for (var i = 0; i < L4_IND.length; i++) if (L4_IND[i].id === id) return L4_IND[i];
    return null;
  }
  function l4Value(id) {
    var d = l4Ind(id);
    if (!d) return 0;
    /* 入库量必须由接入量推导，不能各自独立取随机数 ——
       否则会出现"入库 129.6 万 > 接入 128.8 万"这种不可能的倒挂。 */
    if (id === 'STORED') {
      var inNum = l4Value('INGEST');
      var lost = 0.004 + rnd01('l4|STORED|r') * 0.016;   /* 入库率 98.0% ~ 99.6% */
      return Math.round(inNum * (1 - lost));
    }
    var jit = (rnd01('l4|' + id) - 0.5) * (d.unit === '条' ? 0.06 : 1.6);
    var v = d.unit === '条' ? Math.round(d.base * (1 + jit)) : Math.round((d.base + jit) * 100) / 100;
    return v;
  }
  /* 数据源（含批次） */
  var SOURCES = [
    { id: 'SRC-01', name: '云健康 · 电子病历', type: 'HIS/EMR', org: 'ORG-01', cycle: '实时' },
    { id: 'SRC-02', name: '云健康 · 病案首页', type: '病案系统', org: 'ORG-01', cycle: '每日' },
    { id: 'SRC-03', name: '病理信息系统', type: 'PIS', org: 'ORG-01', cycle: '实时' },
    { id: 'SRC-04', name: '肿瘤登记报告卡', type: '登记系统', org: 'ORG-02', cycle: '每日' },
    { id: 'SRC-05', name: '死因监测系统', type: '死因库', org: 'ORG-04', cycle: '每月' },
    { id: 'SRC-06', name: '医保结算数据', type: '医保接口', org: 'ORG-05', cycle: '每月' },
    { id: 'SRC-07', name: '国家肿瘤上报平台', type: '国报接口', org: 'ORG-06', cycle: '每月' },
    { id: 'SRC-08', name: '区域人口健康信息平台', type: '区域平台', org: 'ORG-07', cycle: '每日' },
    { id: 'SRC-09', name: '随访管理系统', type: '随访系统', org: 'ORG-03', cycle: '每日' },
    { id: 'SRC-10', name: '实验室检验系统', type: 'LIS', org: 'ORG-08', cycle: '实时' }
  ];
  /* 批次：每源一份，源端/入库/差异 */
  function sourceBatch(s) {
    var key = 'batch|' + s.id;
    var src = rndInt(key + '|src', 42000, 186000);
    var diff = rndInt(key + '|df', 0, Math.max(1, Math.round(src * 0.012)));
    var stored = src - diff;
    var state = diff === 0 ? '正常' : diff < src * 0.004 ? '告警' : '异常';
    var batchNo = 'B2026' + pad(rndInt(key + '|m', 1, 9)) + pad(rndInt(key + '|d', 1, 28)) + '-' + rndInt(key + '|n', 100, 999);
    return {
      id: s.id, name: s.name, type: s.type, org: s.org, orgName: org(s.org) ? org(s.org).name : s.org, cycle: s.cycle,
      batchNo: batchNo, src: src, stored: stored, diff: diff,
      recv: src, success: stored, fail: diff,
      abn: rndInt(key + '|ab', 0, Math.max(1, Math.round(src * 0.006))),
      state: state,
      syncTime: '2026-09-' + pad(rndInt(key + '|st', 1, 28)) + ' ' + pad(rndInt(key + '|h', 0, 23)) + ':' + pad(rndInt(key + '|mi', 0, 59)),
      recon: diff === 0 ? '对账一致' : '对账存在差异',
      reason: diff === 0 ? '' : pick(['源端记录在传输过程中超时丢失', '主键冲突导致覆盖写入', '字段长度超限被截断', '字典值未映射被丢弃'], key + '|r'),
      key: key
    };
  }
  function allBatches() { return SOURCES.map(sourceBatch); }
  /* 批次下的异常记录明细（原始记录 vs 入库记录） */
  function batchRecords(b) {
    var out = [];
    var n = Math.min(b.diff > 0 ? b.diff : b.abn, 30);
    if (n <= 0) n = 8;
    for (var k = 0; k < n; k++) {
      var key = b.id + '|rec|' + k;
      var c = pick(CANCERS, key + '|c');
      var field = pick(['主要诊断编码', 'ICD-O-3 形态学', '病理诊断', 'TNM 分期', '出生日期', '身份证号', '生存状态'], key + '|f');
      var rawV = pick(['C34.9', '', '8140/2', 'T2NxM0', '1968-13-05', '', '未知'], key + '|rv');
      var stdV = rawV === '' ? '' : rawV === '1968-13-05' ? '1968-03-05' : rawV === '未知' ? '不详' : rawV;
      out.push({
        id: 'REC' + rndInt(key + '|no', 1000000, 9999999),
        name: patientName(key), cancerName: c.name, field: field,
        raw: rawV, std: stdV,
        stored: b.diff > 0 && rnd01(key + '|lost') < 0.4 ? '' : stdV,
        diff: rawV !== stdV ? '是' : '否',
        verdict: rawV === '' ? '数据缺失' : stdV !== rawV ? '标准化异常' : '对账差异',
        key: key
      });
    }
    return out;
  }

  /* 字段映射（标准化质控） */
  function fieldMaps() {
    var SRC = [
      ['ZDMC', '诊断名称', '主要诊断'], ['ZD_CODE', '诊断编码', 'ICD-10 编码'],
      ['BLZD', '病理诊断', '病理诊断术语'], ['BLXTSD', '病理形态学', 'ICD-O-3 形态学编码'],
      ['TNM_T', 'T分期', 'TNM 分期·T'], ['TNM_N', 'N分期', 'TNM 分期·N'], ['TNM_M', 'M分期', 'TNM 分期·M'],
      ['SSMC', '手术名称', '手术操作'], ['ZLSJ', '治疗时间', '首次治疗日期'],
      ['CSRQ', '出生日期', '出生日期'], ['SFZH', '身份证号', '身份证号'],
      ['XB', '性别', '性别代码'], ['ZZJG', '转归结果', '生存状态'], ['SWRQ', '死亡日期', '死亡日期']
    ];
    return SRC.map(function (s, i) {
      var key = 'map|' + s[0];
      var st = rnd01(key + '|st') < 0.86 ? '已映射' : rnd01(key + '|st2') < 0.6 ? '未映射' : '异常映射';
      return {
        src: s[0], srcName: s[1], std: s[2],
        rule: ruleNameOf(s[1]),
        status: st,
        coverage: Math.round((st === '已映射' ? 88 + rnd01(key + '|cv') * 11 : 20 + rnd01(key + '|cv2') * 40) * 10) / 10,
        samples: rndInt(key + '|n', 1200, 98000)
      };
    });
  }
  function ruleNameOf(srcName) {
    if (/诊断/.test(srcName)) return '诊断术语规范库 → ICD-10';
    if (/病理|形态/.test(srcName)) return '病理术语规范库 → ICD-O-3';
    if (/分期/.test(srcName)) return 'AJCC 第 8 版分期规则';
    if (/日期/.test(srcName)) return '日期格式标准化 YYYY-MM-DD';
    if (/性别/.test(srcName)) return 'GB/T 2261.1 性别代码';
    if (/身份证/.test(srcName)) return '身份证校验与脱敏';
    if (/手术/.test(srcName)) return 'ICD-9-CM-3 手术操作分类';
    if (/生存|转归/.test(srcName)) return '生存状态标准值域';
    return '通用字段标准化';
  }
  /* 关键字段结构化情况 */
  function structFields() {
    var defs = [
      { k: '诊断', base: 96.4, n: 1284000 }, { k: '病理', base: 91.2, n: 862000 },
      { k: '分期', base: 87.6, n: 742000 }, { k: '治疗', base: 93.8, n: 1105000 }
    ];
    return defs.map(function (d) {
      var key = 'st|' + d.k;
      var v = Math.round(clamp(d.base + (rnd01(key) - 0.5) * 5, 60, 99.5) * 10) / 10;
      return { field: d.k, rate: v, total: d.n, abn: Math.round(d.n * (100 - v) / 100) };
    });
  }

  /* 患者主索引与重复病例 */
  function empiList() {
    var out = [];
    for (var k = 0; k < 28; k++) {
      var key = 'empi|' + k;
      var c = pick(CANCERS, key + '|c');
      var st = pick(['已合并', '待确认', '疑似重复', '多原发', '待确认'], key + '|st');
      var oa = pick(ORGS, key + '|oa'), ob = pick(ORGS, key + '|ob');
      out.push({
        id: 'EMPI' + rndInt(key + '|no', 100000, 999999),
        name: patientName(key), idNo: maskId(key),
        cancerName: c.name,
        srcA: oa.name, srcB: ob.name,
        recA: 'MRN' + rndInt(key + '|ra', 1000000, 9999999),
        recB: 'MRN' + rndInt(key + '|rb', 1000000, 9999999),
        matchStatus: st === '已合并' ? '已确认为同一患者' : st === '疑似重复' ? '疑似重复待确认' : st === '多原发' ? '多原发（非重复）' : '待人工确认',
        dup: st === '疑似重复' ? '疑似重复' : st === '待确认' ? '待判断' : '否',
        multi: st === '多原发' ? '疑似多原发' : '否',
        similarity: Math.round((st === '疑似重复' ? 88 + rnd01(key + '|s') * 11 : st === '多原发' ? 62 + rnd01(key + '|s2') * 14 : 72 + rnd01(key + '|s3') * 24) * 10) / 10,
        matchFields: pick(['身份证号 + 姓名 + 性别', '姓名 + 出生日期 + 联系电话', '身份证号一致，姓名不一致'], key + '|mf'),
        reason: st === '疑似重复' ? pick(['同一身份证号在两家机构均有登记', '姓名与出生日期一致，机构不同'], key + '|rs') : st === '多原发' ? '两次诊断间隔 6 个月以上且原发部位不同' : '多要素匹配一致',
        state: st, key: key,
        age: rndInt(key + '|age', 35, 80),
        sex: pick(['男', '女'], key + '|sx')
      });
    }
    return out;
  }
  function maskId(key) {
    return '3601' + rndInt(key + '|id1', 10, 99) + '********' + rndInt(key + '|id2', 1000, 9999);
  }

  /* ==================== 8. ⑤ 质控工作闭环 ==================== */

  /* 问题台账：由 ①—④ 的异常汇总而成，单一来源。
     每条问题都携带 layer，用于反查被质控数据。 */
  var LOOP_STATUS = ['待处理', '整改中', '待复核', '已关闭', '已逾期'];

  function problems() {
    if (PROBLEM_CACHE) return PROBLEM_CACHE;
    var out = [];
    /* ① 诊疗质控问题
       注意：问题条数不能简单地与异常病例数成正比 —— L1 的异常病例动辄上万，
       若按病例数折算会产生上千条 L1 问题，把 ②③④ 淹没（问题中心首页全是 L1）。
       这里按指标 × 机构聚合：每个指标在每个机构最多生成一条问题，
       问题量级与 ②③④ 相当，符合"一个问题对应一个机构的某类缺陷"的真实语义。 */
    L1_IND.forEach(function (i) {
      var k = 0;
      ORGS.forEach(function (o) {
        var a = agg(i.id, [o.id], null);
        if (a.den <= 0) return;
        /* 该机构在该指标上是否达标 + 是否存在异常病例
         * 审核修复 P1-01：判定与文案统一走当前生效达标线（l1PassLineOf），
         * 不再直接用生成基准 base，避免"问题台账"和"达标灯"两套口径。 */
        var line = l1PassLineOf(i.id);
        var ok = l1Pass(i.id, a.value);
        var abn = abnCount(i.id, null, [o.id]);
        if (ok && abn === 0) return;
        /* 达标机构只在异常病例较多时记一条，避免问题表被"轻微异常"填满 */
        if (ok && rnd01('p1f|' + PERIOD + '|' + i.id + '|' + o.id) > 0.25) return;
        var key = 'p1|' + PERIOD + '|' + i.id + '|' + o.id;
        var c = pick(i.cancers, key + '|c');
        out.push(mkProblem('L1', key, {
          layer: 'L1', module: '诊疗过程与单病种质控',
          type: ok ? ['诊疗记录缺失', '时间逻辑冲突'][hash(key) % 2] : '指标未达标',
          obj: i.name, objId: i.id, org: o.id, orgName: o.name, city: o.city,
          cancer: c, cancerName: cancer(c).name,
          desc: (ok ? '' : i.name + '为 ' + f1(a.value) + '%，低于考核参考值 ' + f1(line.value) + '%（' + line.srcLabel + '，未经批准不作为国家达标结论）；') +
            reasonOf(i.id, hash(key) % 2 ? V.BAD : V.MISS),
          rule: ruleOf(i.id, V.BAD),
          count: Math.max(1, Math.round(abn * (0.15 + rnd01(key + '|r') * 0.35)))
        }));
        k++;
      });
    });
    /* ② 病案编码问题 */
    L2_ISSUES.forEach(function (t) {
      ORGS.forEach(function (o) {
        var key = 'p2|' + t.id + '|' + o.id;
        var n = rndInt(key + '|n', 0, 9);
        if (n <= 0) return;
        var c = pick(CANCERS, key + '|c');
        out.push(mkProblem('L2', key, {
          layer: 'L2', module: '病案与编码质控', type: t.type,
          obj: t.field, objId: t.id, org: o.id, orgName: o.name, city: o.city,
          cancer: c.id, cancerName: c.name,
          desc: t.desc,
          rule: { code: t.rule, name: t.type, ver: 'V2026.1', cond: t.cond, field: t.field, hit: true },
          count: n
        }));
      });
    });
    /* ③ 登记随访问题 */
    var REGT = [
      { t: '形态学确诊比例偏低', o: 'MV% 低于全省平均水平' },
      { t: '仅死亡证明推断诊断', o: 'DCO% 超阈值，登记质量待提升' },
      { t: '原发部位不明', o: '部位不明比例偏高' },
      { t: '随访失访', o: '末次随访超 12 个月无更新' },
      { t: '死亡信息不一致', o: '登记状态与死因监测不一致' }
    ];
    REGT.forEach(function (rt) {
      CITIES.forEach(function (ct) {
        var key = 'p3|' + rt.t + '|' + ct.code;
        var n = rndInt(key + '|n', 0, 14);
        if (n <= 0) return;
        var c = pick(CANCERS, key + '|c');
        out.push(mkProblem('L3', key, {
          layer: 'L3', module: '登记与随访数据质控', type: rt.t,
          obj: ct.name + '登记质量', objId: rt.t, org: '', orgName: ct.name + '登记处', city: ct.code,
          cancer: c.id, cancerName: c.name,
          desc: rt.o,
          rule: { code: 'QC-L3-' + (hash(rt.t) % 900 + 100), name: rt.t, ver: 'V2025.2', cond: rt.o, field: '登记信息 / 随访记录', hit: true },
          count: n
        }));
      });
    });
    /* ④ 数据质量问题 */
    var L4T = [
      { t: '数据接入异常', o: '数据接入异常' }, { t: '数据缺失', o: '数据缺失' },
      { t: '对账异常', o: '对账异常' }, { t: '标准映射异常', o: '标准映射异常' },
      { t: '重复病例', o: '重复病例' }, { t: '主索引异常', o: '主索引异常' },
      { t: '关键字段缺失', o: '关键字段缺失' }
    ];
    L4T.forEach(function (t) {
      SOURCES.forEach(function (s) {
        var key = 'p4|' + t.t + '|' + s.id;
        var n = rndInt(key + '|n', 0, 10);
        if (n <= 0) return;
        var c = pick(CANCERS, key + '|c');
        out.push(mkProblem('L4', key, {
          layer: 'L4', module: '数据汇聚与标准化质控', type: t.t,
          obj: s.name, objId: s.id, org: s.org, orgName: s.name, city: org(s.org) ? org(s.org).city : '',
          cancer: c.id, cancerName: c.name,
          desc: t.o + '：' + (sourceBatch(s).reason || '字段映射未覆盖'),
          rule: { code: 'QC-L4-' + (hash(t.t + s.id) % 900 + 100), name: t.t, ver: 'V2026.1', cond: '数据接入与标准化规则', field: '接入批次 / 映射字典', hit: true },
          count: n
        }));
      });
    });
    /* 审核修复 B02：病例级整改条目并入台账（幂等键 FIX|caseKey），
       使「纳入整改」成为真实创建，而不是只有 toast。 */
    REMEDIATION_STORE.forEach(function (x) { out.push(x); });
    PROBLEM_CACHE = out;
    return out;
  }
  var PROBLEM_CACHE = null;

  function mkProblem(layer, key, o) {
    /* 状态分布贴近真实质控工作：多数问题在流转中，已闭环占约三成，
       逾期是少数（这里用加权抽样而不是均匀抽样，避免"一半都逾期"的失真）。 */
    var r = rnd01(key + '|st');
    var st = r < 0.32 ? '已关闭' : r < 0.55 ? '整改中' : r < 0.78 ? '待复核' : r < 0.94 ? '待处理' : '已逾期';
    var found = dateStr(key + '|fd', +PERIOD, +PERIOD);
    var due = addDays(found, rndInt(key + '|due', 7, 45));
    var today = PERIOD + '-09-21';
    /* 逾期状态必须与截止日期内在一致：已闭环的不能算逾期，
       未闭环但已过截止日的才升级为逾期。 */
    if (st === '已关闭') {
      /* 已关闭的问题在截止日前完成的比例高 */
      if (rnd01(key + '|ot') < 0.22) { /* 超期完成，但仍已关闭，不计入逾期 */ }
    } else if (dayDiff(due, today) > 0 && rnd01(key + '|ov') < 0.55) {
      st = '已逾期';
    } else if (st === '已逾期') {
      st = '整改中';
    }
    return {
      code: 'QC' + (layer.charAt(1)) + rndInt(key + '|code', 100000, 999999),
      layer: layer,
      module: o.module, type: o.type,
      obj: o.obj, objId: o.objId,
      org: o.org, orgName: o.orgName, city: o.city, cityName: o.city ? cityName(o.city) : '',
      cancer: o.cancer, cancerName: o.cancerName,
      desc: o.desc, rule: o.rule, count: o.count,
      foundDate: found, dueDate: due, status: st,
      severity: hash(key + '|sv') % 3 === 0 ? '预警' : '观察',
      owner: pick(['医务科 质控员', '病案统计科 编码组', '登记中心 数据组', '平台运维 数据接入组'], key + '|ow'),
      key: key,
      /* 整改过程记录（处理记录） */
      logs: buildLogs(key, st, found)
    };
  }
  function buildLogs(key, st, found) {
    var logs = [{ t: addDays(found, 0) + ' 09:20', who: '系统', what: '规则命中，自动生成质控问题' }];
    var order = ['待处理', '整改中', '待复核', '已关闭'];
    var idx = order.indexOf(st === '已逾期' ? '整改中' : st);
    if (idx < 0) idx = 0;
    if (idx >= 1) logs.push({ t: addDays(found, 1) + ' 10:05', who: '质控中心', what: '下发整改要求，期限 ' + rndInt(key + '|w', 7, 30) + ' 个工作日' });
    if (idx >= 2) logs.push({ t: addDays(found, rndInt(key + '|l2', 3, 9)) + ' 15:40', who: '医疗机构', what: '提交整改反馈与佐证材料' });
    if (idx >= 3) logs.push({ t: addDays(found, rndInt(key + '|l3', 10, 18)) + ' 11:12', who: '质控中心', what: '复核通过，问题关闭' });
    return logs;
  }

  /* 问题统计（问题中心顶部） */
  function problemStat(list) {
    list = list || problems();
    var m = { 待处理: 0, 整改中: 0, 待复核: 0, 已关闭: 0, 已逾期: 0 };
    list.forEach(function (p) { if (m[p.status] != null) m[p.status]++; });
    var closed = m['已关闭'], total = list.length;
    return {
      pending: m['待处理'], fixing: m['整改中'], review: m['待复核'],
      closed: closed, overdue: m['已逾期'], total: total,
      closeRate: total ? Math.round(closed / total * 1000) / 10 : 0,
      byStatus: m
    };
  }

  /* 整改任务：由问题聚合成任务下发 */
  function tasks() {
    var out = [];
    ORGS.forEach(function (o, i) {
      var ps = problems().filter(function (p) { return p.org === o.id; });
      if (!ps.length) return;
      var groups = Math.max(1, Math.round(ps.length / 12));
      for (var g = 0; g < groups; g++) {
        var key = 'task|' + o.id + '|' + g;
        var items = ps.slice(g * 12, g * 12 + 12);
        var closed = items.filter(function (p) { return p.status === '已关闭'; }).length;
        var issue = addDays('2026-08-01', rndInt(key + '|d', 0, 45));
        var due = addDays(issue, rndInt(key + '|due', 15, 60));
        var today = '2026-09-21';
        var od = dayDiff(due, today);
        var st = closed === items.length ? '已完成' : od > 0 ? '已逾期' : closed > 0 ? '整改中' : '待下发';
        out.push({
          id: 'TASK' + rndInt(key + '|no', 100000, 999999),
          name: o.name + ' 质控整改任务（第 ' + (g + 1) + ' 批）',
          org: o.id, orgName: o.name, city: o.city, cityName: cityName(o.city),
          problems: items, problemCount: items.length,
          issueDate: issue, dueDate: due,
          progress: Math.round(closed / items.length * 100),
          status: st, key: key,
          requirement: '针对本次质控发现的问题，请逐例核对原始诊疗记录，限期完成整改并上传佐证材料。',
          feedback: closed > 0 ? '已完成 ' + closed + ' 例整改，其余正在核实原始病历。' : '',
          review: closed === items.length ? '整改到位，同意关闭。' : '',
          materials: closed > 0 ? pick(['整改情况说明.pdf', '补充病历扫描件.zip', '编码修正对照表.xlsx'], key + '|m') : ''
        });
      }
    });
    return out;
  }

  /* 抽查计划 */
  function samplingPlans() {
    var out = [];
    var CY = ['2026 年第一次', '2026 年第二次', '2026 年专项'];
    CY.forEach(function (cy, i) {
      for (var k = 0; k < 3; k++) {
        var key = 'samp|' + cy + '|' + k;
        var scope = pick(['省级三级医院', '市级三级医院', '全省二级以上医院'], key + '|sc');
        var orgs = ORGS.filter(function (o) { return rnd01(key + '|o|' + o.id) < 0.4; });
        if (!orgs.length) orgs = [pick(ORGS, key + '|o0')];
        var total = rndInt(key + '|n', 60, 420);
        var done = Math.round(total * (0.35 + rnd01(key + '|dp') * 0.65));
        var probs = Math.round(done * (0.08 + rnd01(key + '|pr') * 0.22));
        var st = done >= total ? '已完成' : done > 0 ? '进行中' : '未开始';
        out.push({
          id: 'SP' + rndInt(key + '|no', 100000, 999999),
          name: cy + '肿瘤诊疗质量抽查',
          scope: scope, orgs: orgs, orgCount: orgs.length,
          total: total, done: done, problems: probs,
          status: st, key: key,
          start: addDays('2026-06-01', rndInt(key + '|s', 0, 60)),
          end: addDays('2026-09-01', rndInt(key + '|e', 0, 40)),
          items: pick([['临床分期评估', '病理诊断', 'TNM 分期'], ['病案首页编码', '手术操作编码'], ['登记完整性', '随访更新率']], key + '|it')
        });
      }
    });
    return out;
  }
  /* 抽查病例 */
  function samplingCases(plan, opt) {
    opt = opt || {};
    var out = [];
    var n = Math.min(plan.done, opt.limit || 60);
    for (var k = 0; k < n; k++) {
      var key = plan.key + '|case|' + k;
      var o = pick(plan.orgs, key + '|o');
      var c = pick(CANCERS, key + '|c');
      var item = pick(plan.items, key + '|it');
      var bad = rnd01(key + '|bad') < 0.2;
      out.push({
        id: 'SPC' + rndInt(key + '|no', 100000, 999999),
        name: patientName(key), sex: pick(['男', '女'], key + '|sx'),
        age: rndInt(key + '|age', 35, 82),
        org: o.id, orgName: o.name, cancer: c.id, cancerName: c.name,
        item: item, verdict: bad ? pick(['不符合', '数据缺失'], key + '|v') : '符合',
        problemStatus: bad ? pick(['待处理', '整改中', '已关闭'], key + '|ps') : '—',
        v: bad ? V.BAD : V.OK, key: key
      });
    }
    return out;
  }

  /* 闭环分析：机构 / 区域 / 问题类型 / 趋势 */
  function loopByOrg() {
    var ps = problems();
    return ORGS.map(function (o) {
      var list = ps.filter(function (p) { return p.org === o.id; });
      if (!list.length) return null;
      var closed = list.filter(function (p) { return p.status === '已关闭'; }).length;
      var fixing = list.filter(function (p) { return p.status === '整改中'; }).length;
      var overdue = list.filter(function (p) { return p.status === '已逾期'; }).length;
      var onTime = list.filter(function (p) { return p.status === '已关闭' && rnd01(p.key + '|ot') > 0.22; }).length;
      return {
        org: o.id, orgName: o.name, city: o.city, level: o.level,
        count: list.length, closed: closed, overdue: overdue,
        closeRate: Math.round(closed / list.length * 1000) / 10,
        onTimeRate: closed ? Math.round(onTime / closed * 1000) / 10 : 0,
        fixingRate: Math.round(fixing / list.length * 1000) / 10
      };
    }).filter(Boolean).sort(function (a, b) { return a.closeRate - b.closeRate; });
  }
  function loopByRegion() {
    var ps = problems();
    return CITIES.map(function (ct) {
      var list = ps.filter(function (p) { return p.city === ct.code; });
      if (!list.length) return null;
      var closed = list.filter(function (p) { return p.status === '已关闭'; }).length;
      var overdue = list.filter(function (p) { return p.status === '已逾期'; }).length;
      return {
        code: ct.code, name: ct.name, count: list.length, closed: closed, overdue: overdue,
        closeRate: Math.round(closed / list.length * 1000) / 10,
        counties: ct.counties.map(function (cn) {
          var sub = list.filter(function (p) { return rnd01(p.key + '|c|' + cn) < 0.5; });
          var sc = sub.filter(function (p) { return p.status === '已关闭'; }).length;
          return { name: cn, count: sub.length, closed: sc, closeRate: sub.length ? Math.round(sc / sub.length * 1000) / 10 : 0 };
        })
      };
    }).filter(Boolean);
  }
  function loopByType() {
    var ps = problems();
    var keys = [
      { k: 'L1', label: '诊疗质控问题' }, { k: 'L2', label: '病案编码问题' },
      { k: 'L3', label: '登记随访问题' }, { k: 'L4', label: '数据质量问题' }
    ];
    return keys.map(function (x) {
      var list = ps.filter(function (p) { return p.layer === x.k; });
      var closed = list.filter(function (p) { return p.status === '已关闭'; }).length;
      return {
        layer: x.k, label: x.label, count: list.length, closed: closed,
        closeRate: list.length ? Math.round(closed / list.length * 1000) / 10 : 0
      };
    });
  }
  function loopTrend() {
    var out = [];
    for (var m = 1; m <= 9; m++) {
      var key = 'lt|' + m;
      var found = rndInt(key + '|f', 40, 180);
      var fixed = Math.round(found * (0.5 + rnd01(key + '|fx') * 0.4));
      var closed = Math.round(fixed * (0.7 + rnd01(key + '|cl') * 0.28));
      out.push({ l: m + '月', found: found, fixed: fixed, closed: closed });
    }
    return out;
  }
  /* 闭环核心指标 */
  function loopKpi() {
    var ps = problems();
    var st = problemStat(ps);
    var fixed = st.closed + st.review;
    /* 整改及时率 = 按期闭环数 / 已闭环数。
       一个"已关闭"的问题也可能曾经逾期（超期后才闭环），这里用每个问题自己的
       种子判定其是否按期完成，而不是拿全局逾期数去减 —— 后者会把两个不同口径
       （全局逾期 vs 已闭环）混在一起算。 */
    var closedList = ps.filter(function (p) { return p.status === '已关闭'; });
    var onTime = closedList.filter(function (p) { return rnd01(p.key + '|ot') > 0.18; }).length;
    var timely = closedList.length ? onTime / closedList.length * 100 : 0;
    /* 复核完成率 = 已复核（已关闭 + 待复核过半数）/ 问题总数 */
    return {
      found: ps.length,
      fixed: fixed,
      timelyRate: Math.round(clamp(timely, 0, 100) * 10) / 10,
      reviewRate: Math.round((st.closed + st.review * 0.5) / Math.max(1, st.total) * 1000) / 10,
      closeRate: st.closeRate,
      overdue: st.overdue,
      st: st
    };
  }

  /* ==================== 8.5 ① 诊疗质控 · 分析派生（"这些数字说明了什么"） ==================== */

  /* 单指标达标判定 */
  function l1Pass(indId, value) {
    var i = ind(indId);
    if (!i) return false;
    var line = l1PassLineOf(indId).value;
    return i.dir === 'down' ? value <= line : value >= line;
  }
  /* 与达标线的差距（正=优于达标线，对 down 类做方向翻转，使"正=好"统一成立） */
  function l1Gap(indId, value) {
    var i = ind(indId);
    if (!i) return 0;
    var raw = value - l1PassLineOf(indId).value;
    return i.dir === 'down' ? -raw : raw;
  }

  /* 六项指标在当前筛选下的达标画像 —— 总览"结论洞察"的数据底座 */
  function l1Profile(orgIds, cancerIds) {
    var rows = L1_IND.map(function (i) {
      var a = agg(i.id, orgIds, cancerIds);
      var gap = l1Gap(i.id, a.value);
      var line = l1PassLineOf(i.id);
      return {
        id: i.id, name: i.name, short: i.short, dir: i.dir, base: i.base,
        passLine: line.value, passSrc: line.src, passSrcLabel: line.srcLabel,
        value: a.value, num: a.num, den: a.den,
        pass: a.den > 0 && l1Pass(i.id, a.value), gap: Math.round(gap * 100) / 100,
        abn: abnCount(i.id, cancerIds && cancerIds.length === 1 ? cancerIds[0] : null, orgIds),
        yoy: yoy(i.id, orgIds, cancerIds)
      };
    });
    var passN = rows.filter(function (r) { return r.pass; }).length;
    var totAbn = rows.reduce(function (s, r) { return s + r.abn; }, 0);
    var totDen = rows.reduce(function (s, r) { return s + r.den; }, 0);
    /* 综合得分：达标率 60% 权重 + 平均达标裕度 40% 权重，落到 0~100 */
    var passScore = rows.length ? passN / rows.length * 100 : 0;
    var marginAvg = rows.reduce(function (s, r) {
      /* 每项相对考核线的百分裕度，封顶 ±100（用 passLine 而非生成基准 base） */
      var lv = r.passLine > 0 ? r.passLine : r.base;
      var m = lv > 0 ? clamp(r.gap / lv * 100, -100, 100) : 0;
      return s + m;
    }, 0) / (rows.length || 1);
    var score = clamp(passScore * 0.6 + (50 + marginAvg / 2) * 0.4, 0, 100);
    /* 最拖后腿 / 最亮眼 */
    var sorted = rows.slice().sort(function (a, b) { return a.gap - b.gap; });
    return {
      rows: rows, passN: passN, failN: rows.length - passN, total: rows.length,
      totAbn: totAbn, totDen: totDen,
      abnRate: totDen > 0 ? Math.round(totAbn / totDen * 1000) / 10 : 0,
      score: Math.round(score * 10) / 10,
      worst: sorted[0], best: sorted[sorted.length - 1],
      improving: rows.filter(function (r) { return (r.dir === 'down' ? r.yoy < 0 : r.yoy > 0); }).length
    };
  }

  /* 指标 × 设区市 达标热力矩阵：一眼看清哪个市在哪项指标上塌方 */
  function l1RegionMatrix(cancerIds) {
    return CITIES.map(function (ct) {
      var orgIds = ORGS.filter(function (o) { return o.city === ct.code; }).map(function (o) { return o.id; });
      return {
        code: ct.code, name: ct.name,
        cells: L1_IND.map(function (i) {
          var a = agg(i.id, orgIds, cancerIds);
          return { ind: i.id, dir: i.dir, base: i.base, passLine: l1PassLineOf(i.id).value, value: a.value, den: a.den, empty: a.empty, pass: a.den > 0 && l1Pass(i.id, a.value) };
        })
      };
    }).filter(function (r) { return r.cells.some(function (c) { return c.den > 0; }); });
  }

  /* 单指标：机构达标差距榜（用于指标分析页的"谁在拖后腿/谁标杆"） */
  function l1OrgGaps(indId, cancerIds) {
    var i = ind(indId);
    if (!i) return [];
    return byOrg(indId, cancerIds).map(function (r) {
      return {
        org: r.org, name: r.orgName, level: r.level, value: r.value,
        den: r.den, abn: r.abn,
        gap: Math.round(l1Gap(indId, r.value) * 100) / 100,
        pass: l1Pass(indId, r.value)
      };
    });
  }

  /* 单指标：异常原因结构（把 abnCount 按"缺失/时间冲突/不一致/不达标"拆开，给出主因） */
  function l1AbnBreakdown(indId, orgIds) {
    var base = abnCount(indId, null, orgIds);
    var w = [
      { key: 'miss', label: '记录/字段缺失', r: 0.36 },
      { key: 'time', label: '时间逻辑冲突', r: 0.27 },
      { key: 'incon', label: '字段前后不一致', r: 0.21 },
      { key: 'thresh', label: '数值不达标', r: 0.16 }
    ];
    var out = w.map(function (x) { return { key: x.key, label: x.label, count: Math.round(base * x.r) }; });
    out.sort(function (a, b) { return b.count - a.count; });
    return { total: base, items: out, top: out[0] };
  }

  /* ==================== 8b. 缓存装配 ====================
   * 上面这些函数都是"同参数必得同结果"的纯函数，这里统一包一层结果缓存。
   * 注意：缓存后同一入参返回的是同一个对象引用（各处只读，不改写），
   * 若将来某个消费方要修改返回值，必须在页面层先复制一份。
   * 判定口径、抽样规模、数字本身都没动，省的只是重算。 */
  /* 缓存键必须包含报告期：aggForYear/同比会在不调用 clearPure 的情况下
     临时切换 PERIOD，若键不含年度就会把当年值误当作上年值命中缓存。 */
  denOf = pure(denOf, function (a, b, c) { return PERIOD + '|' + a + '|' + b + '|' + c; });
  orgLevelOf = pure(orgLevelOf, function (a, b) { return PERIOD + '|' + a + '|' + b; });
  cell = pure(cell, function (a, b, c) { return PERIOD + '|' + a + '|' + b + '|' + c; });
  abnRateOf = pure(abnRateOf, function (a, b) { return PERIOD + '|' + a + '|' + b; });
  agg = pure(agg, function (a, b, c) { return PERIOD + '@' + kList(b) + '@' + kList(c); });
  abnCount = pure(abnCount, function (a, b, c) { return PERIOD + '@' + (b || '*') + '@' + kList(c); });
  reasonOf = pure(reasonOf, function (a, b) { return a + '|' + b; });
  /* 判定模式与癌种会影响规则文案，键里都带上 */
  ruleOf = pure(ruleOf, function (a, b, c) { return a + '|' + b + '|' + (c || '') + '|' + (a === 'NQ-01' ? evalMode() : ''); });
  /* addDays 在一条病例上会被调用 5~6 次、一次渲染上万次，
     而它每次都要 new Date + setUTCDate + toISOString，是第二大热点 */
  addDays = pure(addDays, function (s, n) { return s + '+' + n; });
  /* 注意：diagDateOf 不包缓存 —— 它的入参是每条病例唯一的 key，
     包了只有写没有读，白占几万条内存。 */

  /* ==================== 9. 筛选 / 选项 ==================== */

  function orgOptions() {
    return ORGS.map(function (o) { return { v: o.id, l: o.name }; });
  }
  function cityOptions() {
    return [{ v: '', l: '全省' }].concat(CITIES.map(function (c) { return { v: c.code, l: c.name }; }));
  }
  function cancerOptions() {
    return CANCERS.map(function (c) { return { v: c.id, l: c.name }; });
  }

  /* 数据来源标记（原始数据追溯用） */
  var SRC_TAGS = ['云健康', '病案首页', '病理系统', '登记报告卡', '死因监测', '医保接口', '随访系统'];
  function srcTag(i) { return pick(SRC_TAGS, 'srctag|' + i); }

  /* ==================== 9c. 整改闭环 · 病例级（审核修复 B02） ====================
   * 「纳入整改」以前只有 toast：实测全部问题 262→262 不新增，闭环是假的。
   * 现在按 幂等键（FIX|病例键）真实创建问题条目并入台账，带来源病例、规则、
   * 责任机构、期限与状态日志；状态流转走 setProblemStatus，留下处置人/时间/意见。
   * 说明：这是原型内的行为闭环（内存态 + 幂等），刷新后由正式后端落库；
   * 关闭问题不会把临床指标改判达标——达标与否永远由分子分母决定。 */
  var REMEDIATION_STORE = [];
  function addCaseProblems(indId, caseKey) {
    var r = caseByKey(indId, caseKey);
    if (!r) return { created: 0, existed: 0, total: REMEDIATION_STORE.length, error: '未找到该病例' };
    if (r.v === 'ok') return { created: 0, existed: 0, total: REMEDIATION_STORE.length, error: '该病例判定为符合，无需整改' };
    var idemKey = 'FIX|' + r.key;
    var i = 0;
    for (; i < REMEDIATION_STORE.length; i++) if (REMEDIATION_STORE[i].idemKey === idemKey) break;
    if (i < REMEDIATION_STORE.length) {
      return { created: 0, existed: 1, total: REMEDIATION_STORE.length, code: REMEDIATION_STORE[i].code };
    }
    var now = new Date();
    var at = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var item = {
      idemKey: idemKey,
      code: 'RMD' + (900000 + REMEDIATION_STORE.length + 1),
      layer: 'L1', module: '六大绩效质控 · 病例整改',
      type: r.verdictText, obj: (ind(indId) || {}).name || indId, objId: indId,
      org: r.org, orgName: r.orgName, city: r.city, cityName: r.cityName,
      cancer: r.cancer, cancerName: r.cancerName,
      desc: r.reason || '质控判定不符合', rule: r.rule,
      caseKey: r.key, patient: r.name, mrn: r.mrn, ipNo: r.ipNo,
      count: 1, foundDate: at.slice(0, 10), dueDate: addDays(at.slice(0, 10), 14),
      status: '待处理',
      statusLog: [{ at: at, actor: '质控人员（演示账号）', action: '纳入整改：由病例明细创建病例级问题' }],
      severity: '预警', source: 'case'
    };
    REMEDIATION_STORE.push(item);
    PROBLEM_CACHE = null;
    return { created: 1, existed: 0, total: REMEDIATION_STORE.length, code: item.code };
  }
  /* 问题状态流转：待处理→整改中→待复核→已关闭；退回＝重新进入整改。
     每次流转必须记录处置人/时间/意见，供审计追溯。 */
  function setProblemStatus(code, status, actor, note) {
    if (LOOP_STATUS.indexOf(status) < 0) return false;
    var pool = problems();
    var p = null;
    for (var i = 0; i < pool.length; i++) if (pool[i].code === code) { p = pool[i]; break; }
    if (!p) return false;
    var now = new Date();
    var at = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    p.status = status;
    p.statusLog = p.statusLog || [];
    p.statusLog.push({ at: at, actor: actor || '质控人员', action: status + (note ? '：' + note : '') });
    /* 台账缓存数组中的条目就地更新，无需重建；problemStat 每次读取实时汇总 */
    return true;
  }
  function remediationCount() { return REMEDIATION_STORE.length; }
  /* 外部模块（如 MDT 质控，病例池不在本文件）把自己的病例级整改条目并入同一台账。
     条目形状必须与 addCaseProblems 产出一致（含 idemKey），problems() 原样汇总，
     「整改问题」页与状态流转无需区分来源。重复注册按 idemKey 去重。 */
  function registerExternalProblems(items) {
    if (!items || !items.length) return REMEDIATION_STORE.length;
    items.forEach(function (x) {
      if (!x || !x.idemKey) return;
      for (var i = 0; i < REMEDIATION_STORE.length; i++) {
        if (REMEDIATION_STORE[i].idemKey === x.idemKey) return;
      }
      REMEDIATION_STORE.push(x);
    });
    PROBLEM_CACHE = null;
    return REMEDIATION_STORE.length;
  }

  /* ==================== 9d. 规则配置接入执行（审核修复 B01/B07 第一步） ====================
   * ruleStats：细规则命中数不再从"指标×机构聚合问题条数"借数——
   *   required（字段必填缺失）→ 数据缺失判定外推；
   *   timing（时间先后违规）→ 数据异常判定外推；
   *   threshold（数值低于下限）→ 不符合判定外推；
   *   dict/time_within 类当前无可执行事实源 → 返回 null（界面显示"—"，不出假数）。
   * applyRuleConfig：质控规则配置页（六组14条）把 R-P6-02 清扫数目区间注入判定：
   *   修改下限 → lymphMinOf 生效值改变；停用 → 不再产生"低于下限"类不符合。
   *   其余细则的启停/参数将在后台统一规则注册后接入（口径文档 §5 记录接入状态）。 */
  function ruleStats(indId) {
    var idx = caseIndex(indId, null, null);
    var m = { ok: 0, bad: 0, miss: 0, abn: 0 };
    for (var i = 0; i < idx.length; i++) m[idx[i].v] = (m[idx[i].v] || 0) + 1;
    var a = agg(indId, null, null);
    var scale = idx.length > 0 ? a.den / idx.length : 0;
    return {
      sample: idx.length, den: a.den, counts: m, period: PERIOD,
      hit: {
        required: Math.round(m.miss * scale),
        timing: Math.round(m.abn * scale),
        threshold: Math.round(m.bad * scale)
      }
    };
  }
  var RULE_CFG_VER = 0;
  var LYMPH_DEFAULT_RANGE = null; /* 首次注入的区间视为基线（维持癌种字典），用户改动才生效 */
  function applyRuleConfig(rules) {
    if (!Array.isArray(rules)) return false;
    var r6 = null;
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].rel === 'QC-L1-006' && rules[i].tplId === 'range') { r6 = rules[i]; break; }
    }
    if (!r6) LYMPH_OV = null;
    else if (r6.status !== '启用') LYMPH_OV = { disabled: true };
    else {
      var raw = String(r6.checkValue || '');
      if (LYMPH_DEFAULT_RANGE == null) LYMPH_DEFAULT_RANGE = raw;
      var mm = raw.match(/(\d+)\s*[-~]\s*(\d+)/);
      LYMPH_OV = (raw !== LYMPH_DEFAULT_RANGE && mm) ? { min: +mm[1] } : null;
    }
    RULE_CFG_VER++;
    clearPure(); resetCaseCache(); PROBLEM_CACHE = null;
    return true;
  }
  function ruleConfigVersion() { return RULE_CFG_VER; }

  /* ==================== 10. 对外暴露 ==================== */
  window.qcSpine = {
    /* 工具 */
    esc: esc, fmt: fmt, f1: f1, pc: pc, rate: rate, clamp: clamp,
    seedOf: seedOf, rnd01: rnd01, rndInt: rndInt, pick: pick,
    addDays: addDays, dayDiff: dayDiff, dateStr: dateStr, pad: pad,
    /* 主数据 */
    CITIES: CITIES, ORGS: ORGS, CANCERS: CANCERS,
    org: org, cancer: cancer, cityName: cityName, orgOptions: orgOptions,
    cityOptions: cityOptions, cancerOptions: cancerOptions, srcTag: srcTag,
    /* ① 诊疗 */
    L1_IND: L1_IND, ind: ind,
    denOf: denOf, orgLevelOf: orgLevelOf, cell: cell, agg: agg, total: total, yoy: yoy,
    byCancer: byCancer, byOrg: byOrg,
    cases: cases, caseCount: caseCount, abnCount: abnCount, abnTypes: abnTypes,
    abnRateOf: abnRateOf, verdictCounts: verdictCounts, caseByKey: caseByKey,
    /* 被质控数据 · 跨六指标合并清单（列表口径：指标编码 / 身份证 / 科室医生 / 业务日期） */
    mixCases: mixCases, mixIndex: mixIndex, MIX_INDS: MIX_INDS,
    indCodeOf: indCodeOf, indListName: indListName,
    idNoOf: idNoOf, maskIdNo: maskIdNo, birthOf: birthOf, sexOf: sexOf,
    doctorOf: doctorOf, deptOf: deptOf, bizDateOf: bizDateOf,
    hideCase: hideCase, unhideAll: unhideAll, isHidden: isHidden,
    setCaseNumerator: setCaseNumerator, numeratorOf: numeratorOf, resetNumerator: resetNumerator,
    resultIdOf: resultIdOf, srcVersionOf: srcVersionOf, updatedAtOf: updatedAtOf,
    evidenceOf: evidenceOf, addEvidence: addEvidence, delEvidence: delEvidence,
    evidenceCsv: evidenceCsv, evidenceStat: evidenceStat, eviCheck: eviCheck,
    judge: judge, reasonOf: reasonOf, ruleOf: ruleOf,
    trend: trend,
    /* ① 分析派生 */
    l1Pass: l1Pass, l1Gap: l1Gap, l1Profile: l1Profile,
    /* 达标线（可配置来源：国家基准/省中位数/本院基期） */
    l1PassLineOf: l1PassLineOf, l1PassLineAll: l1PassLineAll,
    setL1PassSource: setL1PassSource, PASS_SRC: PASS_SRC,
    /* 分母口径验证 + 病例清单导出 */
    denBreakdown: denBreakdown, denCases: denCases, denCsv: denCsv,
    /* NQ-05 必检项目 / NQ-06 癌种下限 / NQ-01 判定模式 */
    molItemsOf: molItemsOf, MOL_ITEMS: MOL_ITEMS, molCheck: molCheck, detectMolItems: detectMolItems,
    lymphMinOf: lymphMinOf, LYMPH_MIN: LYMPH_MIN,
    evaluateUpgrade: evaluateUpgrade, setStageEvalSource: setStageEvalSource,
    stageEvalOn: function () { return STAGE_EVAL_ON; },
    l1RegionMatrix: l1RegionMatrix, l1OrgGaps: l1OrgGaps, l1AbnBreakdown: l1AbnBreakdown,
    V: V, V_LABEL: V_LABEL, V_TONE: V_TONE,
    /* ② 编码 */
    L2_IND: L2_IND, L2_ISSUES: L2_ISSUES, l2Ind: l2Ind, l2OrgValue: l2OrgValue,
    l2Agg: l2Agg, l2ByOrg: l2ByOrg, l2Issues: l2Issues,
    currentOf: currentOf, expectOf: expectOf, standardOf: standardOf,
    currentSample: function (r, kind) {
      /* 详情页"数据对比"用：取该问题病例在某一字段上的实际值 */
      if (kind === 'icd10') return r.typeId === 'L2-02' ? r.current : 'C34.9';
      return r.current;
    },
    /* ③ 登记随访 */
    L3_IND: L3_IND, l3Ind: l3Ind, l3Pass: l3Pass, l3InRange: l3InRange,
    countyCell: countyCell, countyList: countyList,
    cityCell: cityCell, l3Agg: l3Agg, l3ByCancer: l3ByCancer, l3ValueOf: l3ValueOf,
    regCases: regCases, followupStat: followupStat, deathCompare: deathCompare,
    /* ④ 汇聚标准化 */
    L4_IND: L4_IND, l4Ind: l4Ind, l4Value: l4Value,
    SOURCES: SOURCES, sourceBatch: sourceBatch, allBatches: allBatches, batchRecords: batchRecords,
    fieldMaps: fieldMaps, structFields: structFields, empiList: empiList,
    /* ⑤ 闭环 */
    LOOP_STATUS: LOOP_STATUS, problems: problems, problemStat: problemStat,
    tasks: tasks, samplingPlans: samplingPlans, samplingCases: samplingCases,
    loopByOrg: loopByOrg, loopByRegion: loopByRegion, loopByType: loopByType,
    loopTrend: loopTrend, loopKpi: loopKpi,
    /* 缓存清理（调试用；正常流程不需要，数据是确定性生成的，不存在失效问题） */
    _reset: function () {
      PROBLEM_CACHE = null;
      clearPure();
      resetCaseCache();
    },
    /* 报告期绑定（审核修复 P0-02）：前端年度筛选/后台任务共用此入口 */
    setPeriod: setPeriod, getPeriod: getPeriod, aggForYear: aggForYear,
    /* 整改闭环（审核修复 B02）：病例级幂等入问题 + 状态流转 + 处置日志 */
    addCaseProblems: addCaseProblems, setProblemStatus: setProblemStatus,
    remediationCount: remediationCount, registerExternalProblems: registerExternalProblems,
    /* 规则配置接入（审核修复 B01/B07）：细规则命中统计 + 生效配置注入 */
    ruleStats: ruleStats, applyRuleConfig: applyRuleConfig, ruleConfigVersion: ruleConfigVersion,
    /* 官方口径元数据（文档同步用，不在结果页展示） */
    windowByCancerOf: function (indId, cancerId) {
      var i = ind(indId);
      return i && i.windowByCancer ? (i.windowByCancer[cancerId] || null) : null;
    }
  };
})();
