/*
 * 专科能力评估预警 · 数据层 / 多智能体业务总线
 * 纯前端原型：无后端，localStorage + 内存兜底；本文件不碰 DOM，可直接在 node 里跑冒烟测试。
 *
 * ── 多智能体身份与职责（代码内具名业务模块，边界不重叠）────────────────────
 * A1 Governor         架构评审官   开发前 gate（独立 subagent 流程，不在本文件）
 * A2 Catalog Steward  基线主管     肿瘤诊疗技术项目目录：定义「评什么」，只写 catalog
 * A3 Evidence Collector 证据归集员 三类记录 CRUD / 查询 / CSV 导出：定义「拿什么评」，只写 evidence
 * A4 Scoring Engine   评分引擎     校验 → 三维打分 → 总分/排名/标杆 → 报告生成/查询/详情/导出
 *                                 只消费 A2.enabled() 与 A3.list()，不读 A5、不写 A3 原始数据
 * A5 Audit Gatekeeper 审核闭环官   通过归档 / 驳回(意见+待补清单) / 驳回回流再生成
 *                                 只消费 A4 报告，不直接改 A3 证据、不消费 A2
 * A6 Verifier         验收官       实现后独立验收（独立 subagent 流程，不在本文件）
 *
 * 依赖方向（单向，A6 核对点）：A2 → 无；A3 → A2(只读校验)；A4 → A2/A3(只读)；A5 → A4(读写报告状态)
 * 禁止：A4 读 A5、A5 直接改 A3 证据、A2 消费 A4。
 *
 * 闭环：启用基线 → 三类证据按 (机构编码,统计周期) 归集 → 生成(待审核)
 *       → 通过(已归档,终态) / 驳回(已驳回,必填意见+待补清单)
 *       → 证据归集补录/编辑 → 重新生成(新报告记录+新证据快照) → 待审核 → 再审核
 *       → 任意状态均可导出 Word 兼容文件
 */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  if (root.CAWData) return;

  var SCHEMA = 2, KEY = 'jx.caw.db.v1';
  var MEM = {}, CACHE = null, SEQ = 0;

  /* ── 工具 ───────────────────────────────────────────────────────────── */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function uid(p) { SEQ += 1; return p + '-' + Date.now().toString(36) + '-' + SEQ; }
  function now() { return new Date().toISOString(); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function csvCell(v) {
    if (v === null || v === undefined) return '""';
    if (typeof v === 'boolean') v = v ? '是' : '否';
    if (typeof v === 'object') v = JSON.stringify(v);
    return '"' + String(v).replace(/"/g, '""') + '"';
  }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d === undefined ? 0 : d); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }
  // 占比字段兼容 0~1 与 0~100 两种录入习惯；仅用于评分归一化，不改写落库原值
  function normRatio(v) { var n = num(v, 0); if (n > 1) n = n / 100; return clamp(n, 0, 1); }
  function arr(v) { return Object.prototype.toString.call(v) === '[object Array]' ? v : (v ? String(v).split(/[,，;；\s]+/).filter(Boolean) : []); }
  function fmt(v) { return v === null || v === undefined || v === '' ? '—' : String(v); }
  // 字符串 'false' 直接 !! 会得到 true，统一走严格解析（表单 select / CSV 回填都安全）
  function boolVal(v, d) {
    if (v === true || v === 'true' || v === 1 || v === '1' || v === '是') return true;
    if (v === false || v === 'false' || v === 0 || v === '0' || v === '否' || v === '' || v === undefined || v === null) return false;
    return d === undefined ? !!v : d;
  }

  /* ── 用户字段清单（逐字保留；表单 / CSV 表头 / Word 正文逐项对应）────── */
  var FIELDS = {
    catalog: [
      ['techId', '技术ID'], ['name', '名称'], ['category', '分类'],
      ['code', 'ICD-9-CM-3或CPT编码'], ['highDifficulty', '是否高难度'],
      ['enabled', '启用状态'], ['cancers', '适用癌种'], ['firstOrg', '首次开展机构'],
      ['includedAt', '纳入能力评估体系时间']
    ],
    tech: [
      ['_id', '开展记录ID(内部主键)'], ['orgCode', '机构编码'], ['deptId', '科室ID'],
      ['techId', '技术ID'], ['period', '统计周期'], ['caseCount', '开展例数'],
      ['complicationCount', '并发症发生例数'], ['complicationTypes', '并发症类型'],
      ['operatorTitles', '技术操作者职称分布'], ['source', '数据来源']
    ],
    quality: [
      ['indicatorId', '指标ID'], ['orgCode', '机构编码'], ['deptId', '科室ID'],
      ['period', '统计周期'], ['indicatorType', '指标类型'], ['value', '指标值'],
      ['benchmark', '参考基准值'], ['formulaVersion', '计算公式版本']
    ],
    /* 疑难病例收治特征记录：一条疑难杂症 = 一条记录（个案事实表）。
     * 设计原则：个案上只有事实，没有例数/占比——四级手术、MDT、外转回流均为「是/否」，
     * 严重度记客观分期，疑难判定挂具体特征；统计周期由收治日期派生，不单独填写；
     * 来源仅两个受控值（手动上传 / 全民平台），由录入入口带入，表单不可填。
     * 机构×周期的占比、CMI 均值、罕见癌种数等指标由评分引擎从个案即时聚合。 */
    complex: [
      ['featureId', '特征记录ID'], ['orgCode', '机构编码'],
      ['patientName', '患者姓名'], ['patientId', '病案号'],
      ['sex', '性别'], ['age', '年龄'], ['admitDate', '收治日期'],
      ['icd10', '诊断编码'], ['diagnosis', '诊断名称'], ['stage', '临床分期'],
      ['factors', '疑难特征'], ['isLevel4', '四级手术'], ['isMdt', 'MDT讨论'],
      ['isReferredBack', '外转回流'], ['cmi', 'CMI值'], ['source', '数据来源']
    ]
  };
  var LEGACY_COMPLEX_FIELDS = [
    ['featureId', '特征记录ID'], ['orgCode', '机构编码'], ['period', '统计周期'],
    ['criteriaVersion', '疑难判定标准版本'], ['difficultCaseCount', '疑难病例数'],
    ['advancedStageRatio', '晚期(III~IV期)占比'], ['mdtRate', 'MDT讨论率'],
    ['level4Ratio', '四级手术占比'], ['rareCancerCount', '收治罕见癌种数'],
    ['referredBackRate', '外转回流占比'], ['cmiMean', 'CMI均值'], ['source', '数据来源']
  ];
  function snapshotFields(kind, rows) {
    rows = rows || [];
    var legacy = kind === 'complex' && rows.some(function (r) { return r.difficultCaseCount !== undefined && !r.admitDate; });
    var fields = clone(legacy ? LEGACY_COMPLEX_FIELDS : (FIELDS[kind] || []));
    if (kind === 'quality' && rows.some(function (r) { return r.sourceSystem !== undefined; }) && !fields.some(function (f) { return f[0] === 'sourceSystem'; })) fields.push(['sourceSystem', '数据来源系统']);
    return fields;
  }
  var REQUIRED = {
    catalog: ['techId', 'name', 'category', 'code', 'cancers', 'firstOrg', 'includedAt'],
    tech: ['orgCode', 'deptId', 'techId', 'period', 'caseCount', 'complicationCount', 'source'],
    quality: ['indicatorId', 'orgCode', 'deptId', 'period', 'indicatorType', 'value', 'benchmark', 'formulaVersion'],
    complex: ['featureId', 'orgCode', 'patientName', 'patientId', 'sex', 'age', 'admitDate', 'icd10', 'diagnosis', 'stage', 'factors', 'isLevel4', 'isMdt', 'isReferredBack', 'cmi', 'source']
  };
  var PK = { catalog: 'techId', tech: '_id', quality: 'indicatorId', complex: 'featureId' };
  /* 个案数据来源受控字典：只有两个值，录入入口带入，其他任何值在数据层拒绝 */
  var COMPLEX_SOURCES = ['手动上传', '全民平台'];

  /* ── 计算公式字典：指标类型 + 计算公式版本 → 公式正文（不得用版本号顶替）── */
  var FORMULA_LIB = {
    '术后30天死亡率': {
      'v1.0': { text: '术后30天内死亡例数 ÷ 同期手术出院例数 × 100%', direction: 'lower' },
      'v1.1': { text: '(术后30天内死亡例数 ÷ 同期手术出院例数) × 100%，按科室风险标化', direction: 'lower' }
    },
    '切缘阴性率': {
      'v1.0': { text: '肿瘤切除标本切缘阴性例数 ÷ 同期肿瘤切除例数 × 100%', direction: 'higher' },
      'v1.1': { text: '(切缘阴性例数 ÷ 肿瘤切除例数) × 100%，排除姑息性切除', direction: 'higher' }
    },
    '平均住院日': {
      'v1.0': { text: '同期出院患者占用总床日数 ÷ 同期出院例数（天）', direction: 'lower' }
    },
    'MDT完成率': {
      'v1.0': { text: '已完成MDT讨论的疑难病例数 ÷ 应行MDT讨论病例数 × 100%', direction: 'higher' }
    }
  };
  function formulaOf(type, version) {
    var g = FORMULA_LIB[String(type || '')];
    var v = String(version || 'v1.0');
    var f = g && (g[v] || g['v1.0']);
    if (f) return { text: f.text, direction: f.direction, version: v, builtin: true };
    // 兜底仍是完整计算式，不是只回显版本号
    return {
      text: '按《' + String(type || '自定义指标') + '》' + v + ' 口径：以「指标值 ÷ 参考基准值」归一化（越低越优指标取倒数）后参与同周期机构横向对标；归一化结果上限 1.20。',
      direction: 'higher', version: v, builtin: false
    };
  }
  function ratioOf(indicatorType, value, benchmark, version) {
    var f = formulaOf(indicatorType, version);
    var v = num(value, 0), b = num(benchmark, 0);
    if (b <= 0) return null;
    var r = f.direction === 'lower' ? (v > 0 ? b / v : 1.2) : v / b;
    return clamp(r, 0, 1.2);
  }

  /* ── 评分权重（可解释，禁止硬编码分数）───────────────────────────────── */
  var WEIGHTS = { tech: 0.40, quality: 0.35, complexity: 0.25 };
  var WEIGHT_TEXT = '技术能力 0.40 + 医疗质量 0.35 + 收治难度 0.25 = 总评分（百分制，加权和）';
  /* 方案A达标清单口径说明（报告、口径页共用同一句话） */
  var PROFILE_METHOD = '达标清单口径：质量指标按参考基准判定达标/未达标，不合成总分、不做排名；技术开展画像为覆盖与规模描述，并发症率为监测项；病例结构仅用于结果解读，不参与评价。';

  /* ── 演示种子：≥2 个机构同周期，保证排名/标杆不退化 ─────────────────── */
  function seedBase() {
    var ORGS = [
      { orgCode: 'JX-A01', name: '省肿瘤医院' },
      { orgCode: 'JX-A02', name: '市第一人民医院' },
      { orgCode: 'JX-A03', name: '县中心医院' }
    ];
    var P = '2026Q1', D = 'D-ONC';
    var catalog = [
      { techId: 'T-001', name: '腹腔镜胃癌根治术', category: '微创手术', code: 'ICD-9-CM-3 43.99', highDifficulty: true, enabled: true, cancers: '胃癌', firstOrg: 'JX-A01', includedAt: '2024-03-01' },
      { techId: 'T-002', name: '达芬奇机器人食管癌切除', category: '机器人手术', code: 'ICD-9-CM-3 42.41', highDifficulty: true, enabled: true, cancers: '食管癌', firstOrg: 'JX-A01', includedAt: '2024-09-01' },
      { techId: 'T-003', name: '影像引导调强放疗', category: '放射治疗', code: 'CPT 77385', highDifficulty: false, enabled: true, cancers: '肺癌,乳腺癌', firstOrg: 'JX-A02', includedAt: '2023-06-01' },
      { techId: 'T-004', name: '术中放疗（历史停用）', category: '放射治疗', code: 'CPT 77469', highDifficulty: false, enabled: false, cancers: '胰腺癌', firstOrg: 'JX-A03', includedAt: '2022-01-15' }
    ];
    var tech = [], quality = [], complex = [];
    var prof = [
      { o: 0, cases: [86, 42], comp: [3, 2], qv: [0.018, 0.94, 9.2],
        pn: ['陈志远', '刘桂芳'], sx: ['男', '女'], ag: [67, 54],
        icd: ['C34.1', 'C22.0'], dx: ['左肺上叶鳞癌（双原发）', '肝癌复发伴门静脉癌栓'], st: ['II期', 'III期'],
        fa: ['多原发癌,重度合并症', '复发转移再治疗,挽救性手术/再次手术'], l4f: [true, true], bk: [true, false], cm: [1.92, 2.05],
        src: ['手动上传', '全民平台'] },
      { o: 1, cases: [54, 18], comp: [4, 3], qv: [0.026, 0.88, 11.6],
        pn: ['王丽华', '张永强'], sx: ['女', '男'], ag: [39, 82],
        icd: ['C53.9', 'C18.7'], dx: ['宫颈小细胞神经内分泌癌', '乙状结肠癌合并肾功能不全'], st: ['IV期', 'III期'],
        fa: ['罕见病理类型,IV期/晚期转诊', '高龄（≥80岁）,重度合并症'], l4f: [false, true], bk: [true, false], cm: [1.48, 1.35],
        src: ['手动上传', '全民平台'] },
      { o: 2, cases: [21, 0], comp: [3, 1], qv: [0.038, 0.79, 14.1],
        pn: ['赵春梅', '孙德胜'], sx: ['女', '男'], ag: [73, 61],
        icd: ['C16.0', 'C15.5'], dx: ['胃食管结合部癌伴重度营养不良', '食管下段癌放化疗后残留'], st: ['III期', 'II期'],
        fa: ['重度合并症,高龄（≥80岁）', '挽救性手术/再次手术'], l4f: [true, true], bk: [false, true], cm: [1.12, 1.28],
        src: ['全民平台', '手动上传'] }
    ];
    for (var i = 0; i < prof.length; i++) {
      var p = prof[i], oc = ORGS[p.o].orgCode;
      tech.push({ _id: 'TR-' + oc + '-1', orgCode: oc, deptId: D, techId: 'T-001', period: P, caseCount: p.cases[0], complicationCount: p.comp[0], complicationTypes: '吻合口漏,出血', operatorTitles: '正高2/副高4/主治3', source: '病案首页' });
      tech.push({ _id: 'TR-' + oc + '-2', orgCode: oc, deptId: D, techId: 'T-002', period: P, caseCount: p.cases[1], complicationCount: p.comp[1], complicationTypes: '喉返神经损伤', operatorTitles: '正高1/副高2', source: '手术麻醉系统' });
      quality.push({ indicatorId: 'QI-' + oc + '-1', orgCode: oc, deptId: D, period: P, indicatorType: '术后30天死亡率', value: p.qv[0], benchmark: 0.02, formulaVersion: 'v1.0' });
      quality.push({ indicatorId: 'QI-' + oc + '-2', orgCode: oc, deptId: D, period: P, indicatorType: '切缘阴性率', value: p.qv[1], benchmark: 0.90, formulaVersion: 'v1.0' });
      quality.push({ indicatorId: 'QI-' + oc + '-3', orgCode: oc, deptId: D, period: P, indicatorType: '平均住院日', value: p.qv[2], benchmark: 10, formulaVersion: 'v1.0' });
      complex.push({ featureId: 'CF-' + oc + '-1', orgCode: oc, patientName: p.pn[0], patientId: 'BA-' + oc + '-001', sex: p.sx[0], age: p.ag[0], admitDate: '2026-01-1' + p.o, icd10: p.icd[0], diagnosis: p.dx[0], stage: p.st[0], factors: p.fa[0], isLevel4: p.l4f[0], isMdt: true, isReferredBack: p.bk[0], cmi: p.cm[0], source: p.src[0] });
      complex.push({ featureId: 'CF-' + oc + '-2', orgCode: oc, patientName: p.pn[1], patientId: 'BA-' + oc + '-002', sex: p.sx[1], age: p.ag[1], admitDate: '2026-02-2' + p.o, icd10: p.icd[1], diagnosis: p.dx[1], stage: p.st[1], factors: p.fa[1], isLevel4: p.l4f[1], isMdt: p.o === 0, isReferredBack: false, cmi: p.cm[1], source: p.src[1] });
    }
    /* 第三例（省肿瘤医院）：2025Q4 个案，供日期区间筛选与跨周期验证 */
    complex.push({ featureId: 'CF-JX-A01-3', orgCode: 'JX-A01', patientName: '周建国', patientId: 'BA-JX-A01-003', sex: '男', age: 77, admitDate: '2025-11-20', icd10: 'C16.2', diagnosis: '胃食管结合部腺癌复发', stage: 'III期', factors: '复发转移再治疗,重度合并症', isLevel4: true, isMdt: true, isReferredBack: false, cmi: 1.66, source: '全民平台' });
    // 历史值：上一周期同 (机构编码, 科室ID, 指标类型) 的指标值序列
    quality.push({ indicatorId: 'QI-JX-A01-1-H', orgCode: 'JX-A01', deptId: D, period: '2025Q4', indicatorType: '术后30天死亡率', value: 0.024, benchmark: 0.02, formulaVersion: 'v1.0' });
    quality.push({ indicatorId: 'QI-JX-A01-1-H2', orgCode: 'JX-A01', deptId: D, period: '2025Q3', indicatorType: '术后30天死亡率', value: 0.029, benchmark: 0.02, formulaVersion: 'v1.0' });

    return { schema: SCHEMA, orgs: ORGS, catalog: catalog, tech: tech, quality: quality, complex: complex, reports: [] };
  }

  /* ── 存储 ───────────────────────────────────────────────────────────── */
  function read() {
    var s;
    try { s = root.localStorage && root.localStorage.getItem(KEY); }
    catch (e) { if (!Object.prototype.hasOwnProperty.call(MEM, KEY)) throw new Error('评估存储不可用，原数据未改动。'); }
    if (s === undefined || s === null) s = MEM[KEY];
    if (s === undefined || s === null) return null;
    try {
      var parsed = JSON.parse(s);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('不是评估数据库对象');
      MEM[KEY] = s; return parsed;
    } catch (e) { throw new Error('评估数据无法读取，原数据未改动。'); }
  }
  function persist() {
    var s = JSON.stringify(CACHE);
    try { if (root.localStorage) root.localStorage.setItem(KEY, s); }
    catch (e) { throw new Error('保存失败，评估数据未保存：' + e.message); }
    MEM[KEY] = s;
  }
  var seeding = false;
  function DB() {
    if (!CACHE) {
      var raw = read();
      if (raw) {
        var supported = raw.schema === 1 || raw.schema === SCHEMA;
        var valid = ['catalog', 'tech', 'quality', 'complex', 'reports'].every(function (key) { return Array.isArray(raw[key]); });
        if (!supported || !valid) throw new Error('评估数据版本或结构不兼容，原数据未改动。');
        CACHE = raw;
        /* 个案模型迁移：旧聚合结构的 complex 记录（无收治日期）与新字段集不兼容，
         * 已录入的个案保留；若无任何个案，则替换为当前个案种子，保证示例数据可见。 */
        if (CACHE.complex.some(function (r) { return !r.admitDate; })) {
          CACHE.complex = CACHE.complex.filter(function (r) { return !!r.admitDate; });
          if (!CACHE.complex.length) CACHE.complex = seedBase().complex;
          save();
        }
        if (CACHE.schema !== SCHEMA) { CACHE.schema = SCHEMA; save(); }
      } else {
        CACHE = seedBase();
        persist();
        if (!seeding) { seeding = true; try { seedReports(); } finally { seeding = false; } }
      }
    }
    return CACHE;
  }
  function save() {
    try { persist(); }
    catch (e) { CACHE = MEM[KEY] ? JSON.parse(MEM[KEY]) : null; throw e; }
  }

  /* ── 查询过滤（各实体按用户功能点的筛选条件）────────────────────────── */
  function like(v, q) {
    if (q === undefined || q === null || q === '') return true;
    return String(v === null || v === undefined ? '' : v).toLowerCase().indexOf(String(q).toLowerCase()) >= 0;
  }
  function matchCatalog(r, q) {
    q = q || {};
    return like(r.techId, q.techId) && like(r.name, q.name) && like(r.category, q.category) && like(r.cancers, q.cancers);
  }
  function matchTech(r, q) {
    q = q || {};
    return like(r.orgCode, q.orgCode) && like(r.deptId, q.deptId) && like(r.techId, q.techId) && like(r.period, q.period);
  }
  function matchQuality(r, q) {
    q = q || {};
    return like(r.orgCode, q.orgCode) && like(r.deptId, q.deptId) && like(r.indicatorType, q.indicatorType) && like(r.period, q.period);
  }
  /* 个案记录无独立统计周期：由收治日期派生所在季度（YYYYQn）参与匹配 */
  function periodOfAdmit(d) {
    var m = /^(\d{4})-(\d{2})/.exec(String(d == null ? '' : d));
    if (!m) return '';
    return m[1] + 'Q' + Math.ceil(Number(m[2]) / 3);
  }
  function matchComplex(r, q) {
    q = q || {};
    return like(r.orgCode, q.orgCode) && (!q.period || periodOfAdmit(r.admitDate) === String(q.period));
  }
  function matchReport(r, q) {
    q = q || {};
    return like(r.orgCode, q.orgCode) && like(r.period, q.period) && (!q.auditStatus || r.auditStatus === q.auditStatus);
  }
  var MATCHERS = { catalog: matchCatalog, tech: matchTech, quality: matchQuality, complex: matchComplex };
  var COLLECTION = { catalog: 'catalog', tech: 'tech', quality: 'quality', complex: 'complex' };

  function validateRecord(kind, rec, isCreate, existing) {
    var missing = [], req = REQUIRED[kind] || [];
    for (var i = 0; i < req.length; i++) {
      var k = req[i], v = rec[k];
      if (v === undefined || v === null || String(v) === '') missing.push(k);
    }
    if (missing.length) return { ok: false, missing: missing };
    var col = DB()[COLLECTION[kind]], pk = PK[kind], id = String(rec[pk]);
    for (var j = 0; j < col.length; j++) {
      if (String(col[j][pk]) === id && (!existing || col[j] !== existing)) return { ok: false, missing: [], duplicate: pk };
    }
    // 关联键约束：技术开展记录的技术ID 必须存在于技术项目目录
    if (kind === 'tech' && !isCreate) {
      // 编辑时主键只读，不做额外关联校验（保留历史数据的可编辑性）
    }
    return { ok: true, missing: [] };
  }

  /* ══ A2 · Catalog Steward 基线主管 ══════════════════════════════════
   * 职责：肿瘤诊疗技术项目目录（新增/编辑/删除/查询/详情查看），维护启用基线。
   * 只写 catalog；不消费 A4、不写 reports。 */
  var A2 = {
    id: 'A2', name: 'Catalog Steward', title: '基线主管',
    duty: '肿瘤诊疗技术项目目录：定义「评什么」，维护启用状态基线',
    list: function (q) { return DB().catalog.filter(function (r) { return matchCatalog(r, q); }).map(clone); },
    get: function (id) { var a = DB().catalog; for (var i = 0; i < a.length; i++) if (a[i].techId === id) return clone(a[i]); return null; },
    // 详情查看：技术项目 9 字段全量 + 被证据引用情况（只读视图）
    detail: function (id) {
      var r = A2.get(id); if (!r) return null;
      var db = DB(), refs = 0, periods = {};
      for (var i = 0; i < db.tech.length; i++) if (db.tech[i].techId === id) { refs += 1; periods[db.tech[i].period] = 1; }
      r.formula = null;
      r.usage = { evidenceCount: refs, periods: Object.keys(periods).sort() };
      return r;
    },
    enabled: function () { return DB().catalog.filter(function (r) { return !!r.enabled; }).map(clone); },
    create: function (rec) {
      var v = validateRecord('catalog', rec, true, null);
      if (!v.ok) return { ok: false, error: v.duplicate ? '技术ID 已存在：' + rec.techId : '必填项未填写：' + v.missing.join('、') };
      var r = clone(rec);
      r.highDifficulty = boolVal(r.highDifficulty, false); r.enabled = r.enabled === undefined ? true : boolVal(r.enabled, true);
      DB().catalog.push(r); save();
      return { ok: true, record: clone(r) };
    },
    update: function (id, rec) {
      var db = DB(), hit = null;
      for (var i = 0; i < db.catalog.length; i++) if (db.catalog[i].techId === id) { hit = db.catalog[i]; break; }
      if (!hit) return { ok: false, error: '技术项目不存在：' + id };
      var v = validateRecord('catalog', rec, false, hit);
      if (!v.ok) return { ok: false, error: '必填项未填写：' + v.missing.join('、') };
      var pk = rec.techId; // 主键只读，编辑不允许改技术ID
      for (var k in rec) if (Object.prototype.hasOwnProperty.call(rec, k) && k !== 'techId') hit[k] = rec[k];
      hit.techId = pk;
      hit.highDifficulty = boolVal(hit.highDifficulty, false); hit.enabled = boolVal(hit.enabled, true);
      save(); return { ok: true, record: clone(hit) };
    },
    remove: function (id) {
      var db = DB(), n = db.catalog.length;
      db.catalog = db.catalog.filter(function (r) { return r.techId !== id; });
      if (db.catalog.length === n) return { ok: false, error: '技术项目不存在：' + id };
      save(); return { ok: true, removed: id };
    },
    fields: FIELDS.catalog
  };

  /* ══ A3 · Evidence Collector 证据归集员 ══════════════════════════════
   * 职责：机构技术开展 / 医疗质量核心指标 / 疑难病例收治特征 三类记录
   *       创建·编辑·删除·查询 + 机构技术开展/疑难病例记录导出 CSV；
   *       医疗质量核心指标另提供「详情查看」(公式正文/数据来源/历史值)。
   * 只写 evidence；不写 catalog、不写 reports。 */
  var A3 = {
    id: 'A3', name: 'Evidence Collector', title: '证据归集员',
    duty: '三类证据记录 CRUD / 查询 / CSV 导出：定义「拿什么评」',
    kinds: ['tech', 'quality', 'complex'],
    labels: { tech: '机构技术开展与熟练度记录', quality: '医疗质量核心指标', complex: '疑难病例收治特征记录' },
    fields: FIELDS,
    list: function (kind, q) {
      var col = DB()[COLLECTION[kind]]; if (!col) return [];
      return col.filter(function (r) { return !(kind === 'complex' && !r.admitDate && r.difficultCaseCount !== undefined) && MATCHERS[kind](r, q); }).map(clone);
    },
    get: function (kind, id) {
      var col = DB()[COLLECTION[kind]] || [], pk = PK[kind];
      for (var i = 0; i < col.length; i++) if (String(col[i][pk]) === String(id)) return clone(col[i]);
      return null;
    },
    // 详情查看仅对「医疗质量核心指标」开放（实体2/4 第5动作是导出，不得误加详情）
    detail: function (kind, id) {
      if (kind !== 'quality') return null;
      var r = A3.get(kind, id); if (!r) return null;
      var f = formulaOf(r.indicatorType, r.formulaVersion);
      var hist = A3.list('quality', { orgCode: r.orgCode, deptId: r.deptId, indicatorType: r.indicatorType });
      hist.sort(function (a, b) { return String(a.period).localeCompare(String(b.period)); });
      return {
        record: r,
        formulaText: f.text,
        formulaVersion: r.formulaVersion,
        direction: f.direction === 'lower' ? '越低越优（归一化取 基准值 ÷ 指标值）' : '越高越优（归一化取 指标值 ÷ 基准值）',
        history: hist.map(function (h) { return { period: h.period, value: h.value, benchmark: h.benchmark, formulaVersion: h.formulaVersion }; })
      };
    },
    create: function (kind, rec) {
      if (COLLECTION[kind] === undefined || kind === 'catalog') return { ok: false, error: '未知证据类型：' + kind };
      if (kind === 'tech' && !rec._id) rec = clone(rec), rec._id = uid('TR');
      /* 个案来源不由用户填写：新建入口默认「手动上传」，全民平台同步的记录由同步侧带入；
       * 传入其他任何值一律拒绝（受控字典，防止同步侧脏值入库） */
      if (kind === 'complex') {
        rec = clone(rec);
        if (!rec.source) rec.source = '手动上传';
        else if (COMPLEX_SOURCES.indexOf(rec.source) < 0) return { ok: false, error: '数据来源仅允许：手动上传 / 全民平台（收到：' + rec.source + '）' };
      }
      var v = validateRecord(kind, rec, true, null);
      if (!v.ok) return { ok: false, error: v.duplicate ? '主键已存在：' + rec[PK[kind]] : '必填项未填写：' + v.missing.join('、') };
      var r = clone(rec);
      DB()[COLLECTION[kind]].push(r); save();
      return { ok: true, record: clone(r) };
    },
    update: function (kind, id, rec) {
      var col = DB()[COLLECTION[kind]] || [], pk = PK[kind], hit = null;
      for (var i = 0; i < col.length; i++) if (String(col[i][pk]) === String(id)) { hit = col[i]; break; }
      if (!hit) return { ok: false, error: '记录不存在：' + id };
      rec = clone(rec); rec[pk] = hit[pk];
      /* 个案来源为系统字段：编辑表单不提供，更新时保留原值；传值越界同样拒绝 */
      if (kind === 'complex') {
        if (!rec.source) rec.source = hit.source;
        else if (COMPLEX_SOURCES.indexOf(rec.source) < 0) return { ok: false, error: '数据来源仅允许：手动上传 / 全民平台（收到：' + rec.source + '）' };
      }
      var v = validateRecord(kind, rec, false, hit);
      if (!v.ok) return { ok: false, error: '必填项未填写：' + v.missing.join('、') };
      for (var k in rec) if (Object.prototype.hasOwnProperty.call(rec, k)) hit[k] = rec[k];
      save(); return { ok: true, record: clone(hit) };
    },
    remove: function (kind, id) {
      var db = DB(), col = db[COLLECTION[kind]] || [], pk = PK[kind], n = col.length;
      db[COLLECTION[kind]] = col.filter(function (r) { return String(r[pk]) !== String(id); });
      if (db[COLLECTION[kind]].length === n) return { ok: false, error: '记录不存在：' + id };
      save(); return { ok: true, removed: id };
    },
    // 记录类导出：仅「机构技术开展与熟练度记录」与「疑难病例收治特征记录」→ CSV
    exportCsv: function (kind, q) {
      if (kind !== 'tech' && kind !== 'complex') return { ok: false, error: '该实体不提供导出（功能点为记录类 CSV / 报告类 Word）' };
      var rows = A3.list(kind, q || {}), f = FIELDS[kind], lines = [];
      lines.push(f.map(function (x) { return csvCell(x[1]); }).join(','));
      for (var i = 0; i < rows.length; i++) {
        lines.push(f.map(function (x) { return csvCell(rows[i][x[0]]); }).join(','));
      }
      return {
        ok: true,
        filename: (kind === 'tech' ? '机构技术开展与熟练度记录' : '疑难病例收治特征记录') + '_' + new Date().toISOString().slice(0, 10) + '.csv',
        csv: '\uFEFF' + lines.join('\r\n'),
        count: rows.length
      };
    },
    formulaOf: formulaOf
  };

  /* 评分读取同模块现有目录，按技术ID合并，不推断名称或编码映射。
   * 原A2维护与历史报告不变；不另建目录或改写原始证据。 */
  function evaluationCatalog() {
    var byId = Object.create(null), order = [], main = root.techCatalog;
    var rows = A2.list({}).concat(Array.isArray(main) ? main : []);
    rows.forEach(function (r) {
      if (!r || !r.techId) return;
      var id = String(r.techId);
      if (!Object.prototype.hasOwnProperty.call(byId, id)) order.push(id);
      byId[id] = r;
    });
    return order.map(function (id) { return byId[id]; })
      .filter(function (r) { return boolVal(r.enabled, false); }).map(clone);
  }
  function evaluationEvidence(kind, orgCode, period) {
    if (kind !== 'complex') return A3.list(kind, {}).filter(function (r) {
      return String(r.orgCode) === String(orgCode) && String(r.period) === String(period);
    });
    var rows = DB().complex.filter(function (r) { return String(r.orgCode) === String(orgCode); });
    var cases = rows.filter(function (r) { return r.admitDate && periodOfAdmit(r.admitDate) === String(period); });
    // 有当前个案时只取个案；否则读取旧汇总。旧数据不改写，不伪造患者记录。
    return (cases.length ? cases : rows.filter(function (r) {
      return !r.admitDate && r.difficultCaseCount !== undefined && String(r.period) === String(period);
    })).map(clone);
  }
  function hasNumber(v) {
    return (typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && isFinite(Number(v));
  }

  /* ══ A4 · Scoring Engine 评分引擎 ════════════════════════════════════
   * 职责：按 (机构编码,统计周期) 做生成前置校验 → 三维可解释打分 → 总分/排名/标杆
   *       → 报告生成 / 查询 / 详情查看 / Word 兼容文件导出。
   * 只消费 A2.enabled() 与 A3.list()；不读 A5 审核结果、不写 A3 证据、不写 A2 目录。 */
  var A4 = {
    id: 'A4', name: 'Scoring Engine', title: '评分引擎',
    duty: '校验 + 三维打分 + 总分/排名/标杆 + 报告生成/查询/详情/导出',
    weights: WEIGHTS, weightText: WEIGHT_TEXT,

    // 生成前置校验：任一不满足即拒绝，输出待补数据清单，禁止默认值/0 分补齐
    validate: function (orgCode, period) {
      var missing = [];
      if (!orgCode || !String(orgCode).trim()) missing.push('请选择机构');
      if (!period || !String(period).trim()) missing.push('请选择统计周期');
      var enabled = evaluationCatalog();
      if (!enabled.length) missing.push('启用状态的技术项目基线为空（评估基线 → 新增并启用技术项目）');
      var enabledIds = Object.create(null); for (var i = 0; i < enabled.length; i++) enabledIds[enabled[i].techId] = 1;

      var t = evaluationEvidence('tech', orgCode, period);
      var q = evaluationEvidence('quality', orgCode, period);
      var c = evaluationEvidence('complex', orgCode, period);
      if (!t.length) missing.push('机构技术开展与熟练度记录为空（' + orgCode + ' / ' + period + '，证据归集 → 创建）');
      if (!q.length) missing.push('医疗质量核心指标为空（' + orgCode + ' / ' + period + '，证据归集 → 新增）');
      if (!c.length) missing.push('疑难病例收治特征记录为空（' + orgCode + ' / ' + period + '，证据归集 → 创建）');
      for (var j = 0; j < t.length; j++) {
        if (!enabledIds[t[j].techId]) missing.push('开展记录 ' + fmt(t[j][PK.tech]) + ' 的技术ID ' + fmt(t[j].techId) + ' 不在启用基线内');
        if (!hasNumber(t[j].caseCount) || !hasNumber(t[j].complicationCount) || Number(t[j].caseCount) < 0 || Number(t[j].complicationCount) < 0 || Number(t[j].caseCount) % 1 !== 0 || Number(t[j].complicationCount) % 1 !== 0) missing.push('开展记录 ' + fmt(t[j][PK.tech]) + ' 的开展及并发症例数须为非负整数');
      }
      for (var k = 0; k < q.length; k++) {
        var r = q[k], lib = FORMULA_LIB[r.indicatorType];
        if (!hasNumber(r.benchmark) || Number(r.benchmark) <= 0 || !r.formulaVersion) {
          missing.push('指标 ' + fmt(r.indicatorId) + ' 缺参考基准值或计算公式版本，无法归一化对标');
        }
        if (!hasNumber(r.value) || Number(r.value) < 0) missing.push('指标 ' + fmt(r.indicatorId) + ' 的指标值须为有效非负数');
        if (!lib || !Object.prototype.hasOwnProperty.call(lib, r.formulaVersion)) missing.push('指标 ' + fmt(r.indicatorId) + ' 的指标类型或计算公式版本没有对应评分口径');
      }
      /* 个案口径校验：收治日期可派生周期、年龄/CMI 为有效数值、分期与特征已登记 */
      var stageSet = ['I期', 'II期', 'III期', 'IV期', '不详'];
      var legacyNumeric = ['difficultCaseCount', 'advancedStageRatio', 'mdtRate', 'level4Ratio', 'rareCancerCount', 'referredBackRate', 'cmiMean'];
      for (var n = 0; n < c.length; n++) {
        var cc = c[n];
        if (!cc.admitDate && cc.difficultCaseCount !== undefined) {
          var absent = legacyNumeric.filter(function (key) { return !hasNumber(cc[key]) || Number(cc[key]) < 0; });
          if (absent.length) missing.push('历史疑难收治汇总 ' + fmt(cc.featureId) + ' 缺有效数值：' + absent.map(function (key) { var f = LEGACY_COMPLEX_FIELDS.filter(function (x) { return x[0] === key; })[0]; return f ? f[1] : key; }).join('、'));
          if (!cc.criteriaVersion) missing.push('历史疑难收治汇总 ' + fmt(cc.featureId) + ' 缺疑难判定标准版本');
          continue;
        }
        if (!periodOfAdmit(cc.admitDate)) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 缺有效收治日期（YYYY-MM-DD），无法归属统计周期');
        if (!hasNumber(cc.age) || Number(cc.age) < 0) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 缺有效年龄');
        if (!hasNumber(cc.cmi) || Number(cc.cmi) < 0) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 缺有效CMI值');
        if (stageSet.indexOf(cc.stage) < 0) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 缺有效临床分期');
        if (!String(cc.factors || '').trim()) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 未登记疑难特征');
        ['isLevel4', 'isMdt', 'isReferredBack'].forEach(function (key) {
          if ([true, false, 0, 1, '0', '1', 'true', 'false', '是', '否'].indexOf(cc[key]) < 0) missing.push('疑难病例个案 ' + fmt(cc.featureId) + ' 的是/否字段缺失：' + key);
        });
      }
      return { ok: missing.length === 0, missing: missing, orgCode: orgCode, period: period };
    },

    // 三维可解释打分：全部来自当前证据原始值，维度得分/权重/参与条数可追溯
    computeScores: function (orgCode, period) {
      var t = evaluationEvidence('tech', orgCode, period);
      var q = evaluationEvidence('quality', orgCode, period);
      var c = evaluationEvidence('complex', orgCode, period);
      var enabled = evaluationCatalog(), hardIds = Object.create(null);
      for (var i = 0; i < enabled.length; i++) if (enabled[i].highDifficulty) hardIds[enabled[i].techId] = 1;

      // 维度① 技术能力：规模分40 + 高难度覆盖分30 + 安全分30
      var caseTotal = 0, compTotal = 0, hardCount = 0;
      for (var a = 0; a < t.length; a++) {
        caseTotal += num(t[a].caseCount, 0); compTotal += num(t[a].complicationCount, 0);
        if (hardIds[t[a].techId]) hardCount += 1;
      }
      var compRate = caseTotal > 0 ? compTotal / caseTotal : 0;
      var techScore = 40 * clamp(caseTotal / 100, 0, 1)
        + 30 * (t.length ? hardCount / t.length : 0)
        + 30 * (1 - clamp(compRate / 0.15, 0, 1));
      var techRaw = { recordCount: t.length, caseTotal: caseTotal, complicationCount: compTotal, complicationRate: round1(compRate * 1000) / 10, highDifficultyCount: hardCount, formula: '40×min(开展例数/100,1) + 30×(高难度技术开展条数/开展记录条数) + 30×(1-min(并发症率/0.15,1))' };

      // 维度② 医疗质量：各指标归一化比率均值 × 100（方向由公式字典决定）
      var qSum = 0, qDetails = [], qInvalid = 0;
      for (var b = 0; b < q.length; b++) {
        var rr = q[b], ratio = ratioOf(rr.indicatorType, rr.value, rr.benchmark, rr.formulaVersion);
        if (ratio === null) { qInvalid += 1; continue; }
        qSum += ratio;
        qDetails.push({ indicatorId: rr.indicatorId, indicatorType: rr.indicatorType, value: rr.value, benchmark: rr.benchmark, formulaVersion: rr.formulaVersion, formulaText: formulaOf(rr.indicatorType, rr.formulaVersion).text, normalized: round1(ratio * 100) / 100 });
      }
      var qualityScore = qDetails.length ? clamp(100 * (qSum / qDetails.length), 0, 100) : 0;
      var qualityRaw = { recordCount: q.length, comparableCount: qDetails.length, invalidCount: qInvalid, avgNormalized: qDetails.length ? round1((qSum / qDetails.length) * 100) / 100 : null, formula: '100 × avg(clamp(指标值÷参考基准值, 0, 1.2))，越低越优指标取倒数；公式正文见指标详情', details: qDetails };

      // 维度③ 收治难度：从个案即时聚合出六个率，归一化后等权均值 × 100
      // 口径原则：一条疑难杂症 = 一条记录；四级/MDT/回流按「是」例数占比，
      // 晚期按 III~IV 期占比；罕见癌种数取 RARE 特征病例的 ICD-10 前三位去重数 /20；
      // CMI 均值以 3.0 为参照封顶。
      var n4 = 0, nMdt = 0, nAdv = 0, nBack = 0, cmiSum = 0;
      var rareSet = {};
      for (var d = 0; d < c.length; d++) {
        var cc = c[d];
        if (boolVal(cc.isLevel4)) n4 += 1;
        if (boolVal(cc.isMdt)) nMdt += 1;
        if (boolVal(cc.isReferredBack)) nBack += 1;
        if (cc.stage === 'III期' || cc.stage === 'IV期') nAdv += 1;
        cmiSum += num(cc.cmi, 0);
        if (String(cc.factors || '').indexOf('罕见病理类型') >= 0) {
          var pre = String(cc.icd10 || '').substring(0, 3);
          if (pre) rareSet[pre] = 1;
        }
      }
      var parts = {
        adv: c.length ? nAdv / c.length : 0,
        mdt: c.length ? nMdt / c.length : 0,
        level4: c.length ? n4 / c.length : 0,
        rare: clamp(Object.keys(rareSet).length / 20, 0, 1),
        back: c.length ? nBack / c.length : 0,
        cmi: clamp(c.length ? cmiSum / c.length / 3 : 0, 0, 1)
      };
      var one = (parts.adv + parts.mdt + parts.level4 + parts.rare + parts.back + parts.cmi) / 6;
      var cParts = [{ featureId: '聚合(' + c.length + ' 例个案)', normalized: round1(one * 100) / 100, parts: parts }];
      var complexityScore = c.length ? clamp(100 * one, 0, 100) : 0;
      var complexityRaw = { recordCount: c.length, formula: '100 × avg[ 晚期(III~IV期)例占比, MDT讨论例占比, 四级手术例占比, min(罕见癌种数/20,1), 外转回流例占比, min(CMI均值/3,1) ] 六者均值（由个案即时聚合）', details: cParts };
      if (c.length && !c[0].admitDate && c[0].difficultCaseCount !== undefined) {
        var legacySum = 0, legacyParts = [];
        c.forEach(function (row) {
          var p = { adv: normRatio(row.advancedStageRatio), mdt: normRatio(row.mdtRate), level4: normRatio(row.level4Ratio), rare: clamp(num(row.rareCancerCount, 0) / 20, 0, 1), back: normRatio(row.referredBackRate), cmi: clamp(num(row.cmiMean, 0) / 3, 0, 1) };
          var value = (p.adv + p.mdt + p.level4 + p.rare + p.back + p.cmi) / 6;
          legacySum += value; legacyParts.push({ featureId: row.featureId, normalized: round1(value * 100) / 100, parts: p });
        });
        complexityScore = clamp(100 * legacySum / c.length, 0, 100);
        complexityRaw = { recordCount: c.length, formula: '100 × avg[ 晚期(III~IV期)占比, MDT讨论率, 四级手术占比, min(罕见癌种数/20,1), 外转回流占比, min(CMI均值/3,1) ] 六者均值', details: legacyParts };
      }

      var dimensions = {
        tech: round1(clamp(techScore, 0, 100)),
        quality: round1(clamp(qualityScore, 0, 100)),
        complexity: round1(clamp(complexityScore, 0, 100))
      };
      var total = round1(WEIGHTS.tech * dimensions.tech + WEIGHTS.quality * dimensions.quality + WEIGHTS.complexity * dimensions.complexity);
      return { dimensions: dimensions, total: total, weights: clone(WEIGHTS), raw: { tech: techRaw, quality: qualityRaw, complexity: complexityRaw } };
    },

    // 达标清单口径（方案A）：不合成总分、不排名；并发症率为监测项；病例结构仅作解读
    computeProfile: function (orgCode, period) {
      var t = evaluationEvidence('tech', orgCode, period);
      var q = evaluationEvidence('quality', orgCode, period);
      var c = evaluationEvidence('complex', orgCode, period);
      var enabled = evaluationCatalog();
      var covered = Object.create(null), caseTotal = 0, compTotal = 0;
      t.forEach(function (r) {
        covered[String(r.techId)] = 1;
        caseTotal += num(r.caseCount, 0); compTotal += num(r.complicationCount, 0);
      });
      var coveredCount = Object.keys(covered).length, highDiffTotal = 0, highDiffCovered = 0;
      enabled.forEach(function (r) {
        if (!boolVal(r.highDifficulty, false)) return;
        highDiffTotal += 1;
        if (covered[String(r.techId)]) highDiffCovered += 1;
      });
      var legacy = c.length > 0 && !c[0].admitDate && c[0].difficultCaseCount !== undefined;
      var complexCount = 0, nAdv = 0, nMdt = 0, n4 = 0, nBack = 0, cmiSum = 0, rareSet = {};
      if (legacy) {
        c.forEach(function (row) {
          var diff = num(row.difficultCaseCount, 0);
          complexCount += diff;
          nAdv += normRatio(row.advancedStageRatio) * diff;
          nMdt += normRatio(row.mdtRate) * diff;
          n4 += normRatio(row.level4Ratio) * diff;
          nBack += normRatio(row.referredBackRate) * diff;
          cmiSum += num(row.cmiMean, 0);
        });
      } else {
        complexCount = c.length;
        c.forEach(function (cc) {
          if (cc.stage === 'III期' || cc.stage === 'IV期') nAdv += 1;
          if (boolVal(cc.isMdt)) nMdt += 1;
          if (boolVal(cc.isLevel4)) n4 += 1;
          if (boolVal(cc.isReferredBack)) nBack += 1;
          cmiSum += num(cc.cmi, 0);
          if (String(cc.factors || '').indexOf('罕见病理类型') >= 0) {
            var pre = String(cc.icd10 || '').substring(0, 3);
            if (pre) rareSet[pre] = 1;
          }
        });
      }
      var share = function (n) { return complexCount ? round2(n / complexCount) : null; };
      var items = [], noncomparable = [];
      q.forEach(function (r) {
        var f = formulaOf(r.indicatorType, r.formulaVersion);
        if (!f.builtin || !hasNumber(r.value) || !hasNumber(r.benchmark) || Number(r.benchmark) <= 0) {
          noncomparable.push({ indicatorId: r.indicatorId, reason: !f.builtin ? '无对应评分口径' : '缺有效指标值或参考基准值' });
          return;
        }
        items.push({
          indicatorId: r.indicatorId, indicatorType: r.indicatorType, value: r.value, benchmark: r.benchmark,
          direction: f.direction === 'lower' ? '越低越优' : '越高越优',
          formulaText: f.text, formulaVersion: r.formulaVersion,
          pass: f.direction === 'lower' ? Number(r.value) <= Number(r.benchmark) : Number(r.value) >= Number(r.benchmark)
        });
      });
      var insufficient = caseTotal < 20 || complexCount < 5;
      return {
        scheme: 'profile',
        methodText: PROFILE_METHOD,
        sample: {
          techRecords: t.length, caseTotal: caseTotal, complicationCount: compTotal,
          complicationRate: caseTotal ? round2(compTotal / caseTotal) : null,
          complexCases: complexCount, qualityIndicators: q.length,
          insufficient: insufficient,
          note: insufficient ? '样本量不足（手术例数<20 或疑难病例<5），结果供参考。' : ''
        },
        tech: {
          baselineCount: enabled.length, coveredCount: coveredCount,
          coverage: enabled.length ? round2(coveredCount / enabled.length) : null,
          highDifficultyTotal: highDiffTotal, highDifficultyCovered: highDiffCovered
        },
        quality: {
          items: items, comparableCount: items.length, reportedCount: q.length,
          complianceRate: items.length ? round2(items.filter(function (x) { return x.pass; }).length / items.length) : null,
          noncomparable: noncomparable
        },
        structure: {
          advancedStageRatio: share(nAdv), mdtRate: share(nMdt), level4Ratio: share(n4),
          referredBackRate: share(nBack),
          cmiMean: complexCount ? round2(cmiSum / complexCount) : null,
          rareCancerCount: legacy ? null : Object.keys(rareSet).length,
          legacySummary: legacy
        }
      };
    },

    // 同周期所有「可评分」机构（真实计算，不硬编码）
    periodScores: function (period) {
      var db = DB(), orgs = {}, out = [], i;
      function collect(col) { for (var j = 0; j < col.length; j++) if (String(col[j].period) === String(period)) orgs[col[j].orgCode] = 1; }
      collect(db.tech); collect(db.quality); collect(db.complex);
      var keys = Object.keys(orgs).sort();
      for (i = 0; i < keys.length; i++) {
        var v = A4.validate(keys[i], period);
        if (!v.ok) continue;
        var s = A4.computeScores(keys[i], period);
        out.push({ orgCode: keys[i], orgName: orgName(keys[i]), total: s.total, dimensions: s.dimensions });
      }
      out.sort(function (x, y) { return y.total - x.total || String(x.orgCode).localeCompare(String(y.orgCode)); });
      return out;
    },

    // 生成：每次都产出新报告记录 + 新证据快照，保留被驳回件
    generate: function (orgCode, period, basedOn) {
      var v = A4.validate(orgCode, period);
      if (!v.ok) return { ok: false, missing: v.missing };
      var scores = A4.computeScores(orgCode, period);
      var peers = A4.periodScores(period);
      var rank = 0, benchmarkOrg = '', benchmarkScore = null;
      for (var i = 0; i < peers.length; i++) {
        if (peers[i].orgCode === orgCode) rank = i + 1;
      }
      if (!rank && peers.length) { rank = peers.length; } // 理论不触发（validate 已通过）
      if (peers.length) { benchmarkOrg = peers[0].orgCode; benchmarkScore = peers[0].total; }
      var db = DB();
      var sameKey = db.reports.filter(function (r) { return r.orgCode === orgCode && r.period === period; });
      var version = 'v' + (sameKey.length + 1);
      var snapshot = {
        orgCode: orgCode, period: period, generatedAt: now(),
        weights: clone(WEIGHTS), weightText: WEIGHT_TEXT,
        evidenceCounts: { tech: scores.raw.tech.recordCount, quality: scores.raw.quality.recordCount, complexity: scores.raw.complexity.recordCount },
        // 原始证据快照（深拷贝），禁止复用旧快照分数
        evidence: {
          tech: evaluationEvidence('tech', orgCode, period),
          quality: evaluationEvidence('quality', orgCode, period),
          complex: evaluationEvidence('complex', orgCode, period)
        },
        baseline: evaluationCatalog(),
        raw: clone(scores.raw),
        peers: peers
      };
      snapshot.fields = { catalog: snapshotFields('catalog', snapshot.baseline), tech: snapshotFields('tech', snapshot.evidence.tech), quality: snapshotFields('quality', snapshot.evidence.quality), complex: snapshotFields('complex', snapshot.evidence.complex) };
      var rec = {
        reportId: uid('RPT'), orgCode: orgCode, orgName: orgName(orgCode), period: period,
        dimensions: scores.dimensions, totalScore: scores.total, rank: rank,
        rankTotal: peers.length, benchmarkOrg: benchmarkOrg, benchmarkScore: benchmarkScore,
        generatedAt: snapshot.generatedAt, auditStatus: '待审核',
        auditOpinion: '', auditedAt: '', missingList: [],
        version: version, basedOn: basedOn || '', snapshot: snapshot
      };
      db.reports.push(rec); save();
      return { ok: true, report: clone(rec) };
    },

    // 方案A报告生成：与 generate 同一校验与快照纪律，产出达标清单型报告（无总分、无排名）
    generateProfile: function (orgCode, period, basedOn) {
      var v = A4.validate(orgCode, period);
      if (!v.ok) return { ok: false, missing: v.missing };
      var profile = A4.computeProfile(orgCode, period);
      var db = DB();
      var sameKey = db.reports.filter(function (r) { return r.orgCode === orgCode && r.period === period; });
      var snapshot = {
        orgCode: orgCode, period: period, generatedAt: now(),
        scheme: 'profile', methodText: profile.methodText, profile: clone(profile),
        evidenceCounts: { tech: profile.sample.techRecords, quality: profile.sample.qualityIndicators, complexity: profile.sample.complexCases },
        evidence: {
          tech: evaluationEvidence('tech', orgCode, period),
          quality: evaluationEvidence('quality', orgCode, period),
          complex: evaluationEvidence('complex', orgCode, period)
        },
        baseline: evaluationCatalog()
      };
      snapshot.fields = { catalog: snapshotFields('catalog', snapshot.baseline), tech: snapshotFields('tech', snapshot.evidence.tech), quality: snapshotFields('quality', snapshot.evidence.quality), complex: snapshotFields('complex', snapshot.evidence.complex) };
      var rec = {
        reportId: uid('RPT'), orgCode: orgCode, orgName: orgName(orgCode), period: period,
        scheme: 'profile', complianceRate: profile.quality.complianceRate,
        generatedAt: snapshot.generatedAt, auditStatus: '待审核',
        auditOpinion: '', auditedAt: '', missingList: [],
        version: 'v' + (sameKey.length + 1), basedOn: basedOn || '', snapshot: snapshot
      };
      db.reports.push(rec); save();
      return { ok: true, report: clone(rec) };
    },

    // 查询：按机构、评估周期（+审核状态）筛选
    listReports: function (q) {
      return DB().reports.filter(function (r) { return matchReport(r, q); })
        .sort(function (a, b) { return String(b.generatedAt).localeCompare(String(a.generatedAt)); }).map(clone);
    },
    getReport: function (id) {
      var a = DB().reports; for (var i = 0; i < a.length; i++) if (a[i].reportId === id) return clone(a[i]);
      return null;
    },
    // 详情查看：各维度得分 + 对比图数据(本机构 vs 标杆 vs 同周期排名) + 审核意见
    reportDetail: function (id) {
      var r = A4.getReport(id); if (!r) return null;
      return {
        report: r,
        weightText: r.snapshot && r.snapshot.weightText || WEIGHT_TEXT,
        weights: clone(r.snapshot && r.snapshot.weights || WEIGHTS),
        chart: {
          self: { orgCode: r.orgCode, orgName: r.orgName, total: r.totalScore, dimensions: r.dimensions },
          benchmark: r.benchmarkOrg ? { orgCode: r.benchmarkOrg, orgName: orgName(r.benchmarkOrg), total: r.benchmarkScore } : null,
          rank: r.rank, rankTotal: r.rankTotal,
          peers: (r.snapshot && r.snapshot.peers ? r.snapshot.peers : []).slice()
        },
        formula: { weights: r.snapshot && r.snapshot.weightText || WEIGHT_TEXT, dimensions: (r.snapshot && r.snapshot.raw ? r.snapshot.raw : {}) },
        history: DB().reports.filter(function (x) { return x.orgCode === r.orgCode && x.period === r.period && x.reportId !== r.reportId; })
          .map(function (x) { return { reportId: x.reportId, version: x.version, totalScore: x.totalScore, complianceRate: x.complianceRate, auditStatus: x.auditStatus, auditOpinion: x.auditOpinion, generatedAt: x.generatedAt }; })
          .sort(function (a, b) { return String(a.version).localeCompare(String(b.version)); })
      };
    },

    // 导出：Word 兼容文件（.doc = HTML + application/msword），全状态可导出
    exportDoc: function (id, opts) {
      var r = A4.getReport(id); if (!r) return { ok: false, error: '报告不存在：' + id };
      if (r.scheme === 'profile') return exportProfileDoc(r);
      var omitAudit = !!(opts && opts.omitAudit);
      var sec = 0, cn = ['一', '二', '三', '四', '五', '六', '七'];
      var s = r.snapshot || {}, h = [], f = {};
      ['catalog', 'tech', 'quality', 'complex'].forEach(function (kind) {
        var rows = kind === 'catalog' ? s.baseline || [] : s.evidence && s.evidence[kind] || [];
        f[kind] = s.fields && s.fields[kind] || snapshotFields(kind, rows);
      });
      h.push('<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' + esc('专科能力综合评分与对标报告 ' + r.reportId) + '</title></head><body style="font-family:SimSun,serif;font-size:12pt">');
      h.push('<h2 style="text-align:center">专科能力综合评分与对标报告</h2>');
      h.push('<p>报告编号：' + esc(r.reportId) + '　版本：' + esc(r.version) + (!omitAudit && r.basedOn ? '　（基于被驳回件 ' + esc(r.basedOn) + ' 重新生成）' : '') + '</p>');
      h.push('<h3>' + cn[sec++] + '、报告基本信息</h3>');
      var baseInfo = [
        ['机构编码', r.orgCode], ['机构名称', r.orgName], ['评估周期/统计周期', r.period],
        ['各维度得分', '技术能力 ' + r.dimensions.tech + ' / 医疗质量 ' + r.dimensions.quality + ' / 收治难度 ' + r.dimensions.complexity],
        ['总评分', r.totalScore], ['排名', r.rank + ' / ' + r.rankTotal],
        ['对标标杆机构', r.benchmarkOrg ? r.benchmarkOrg + '（' + r.benchmarkScore + ' 分）' : '—'],
        ['生成时间', r.generatedAt]
      ];
      if (!omitAudit) baseInfo.push(['审核状态', r.auditStatus]);
      h.push(table(baseInfo));
      if (!omitAudit) {
        h.push('<h3>' + cn[sec++] + '、审核结论</h3>');
        h.push(table([['审核意见', r.auditOpinion || '（未审核）'], ['待补数据清单', (r.missingList || []).length ? esc(arr(r.missingList).join('；')) : '（无）'], ['审核时间', r.auditedAt || '—']]));
      }
      h.push('<h3>' + cn[sec++] + '、评分口径（可解释，禁止硬编码分数）</h3>');
      h.push('<p>' + esc(s.weightText || WEIGHT_TEXT) + '</p>');
      var raw = s.raw || {};
      h.push(table([
        ['技术能力维度公式', raw.tech && raw.tech.formula], ['参与开展记录条数', raw.tech && raw.tech.recordCount],
        ['医疗质量维度公式', raw.quality && raw.quality.formula], ['参与指标条数', raw.quality && raw.quality.comparableCount],
        ['收治难度维度公式', raw.complexity && raw.complexity.formula], ['参与特征记录条数', raw.complexity && raw.complexity.recordCount]
      ]));
      h.push('<h3>' + cn[sec++] + '、同周期机构对标（本机构 vs 标杆）</h3>');
      var peers = s.peers || [], pl = ['<table border="1" cellspacing="0" cellpadding="4"><tr><th>机构编码</th><th>机构名称</th><th>总评分</th><th>技术能力</th><th>医疗质量</th><th>收治难度</th></tr>'];
      for (var i = 0; i < peers.length; i++) {
        var p = peers[i];
        pl.push('<tr><td>' + esc(p.orgCode) + '</td><td>' + esc(p.orgName) + '</td><td>' + esc(p.total) + '</td><td>' + esc(p.dimensions.tech) + '</td><td>' + esc(p.dimensions.quality) + '</td><td>' + esc(p.dimensions.complexity) + '</td></tr>');
      }
      pl.push('</table>'); h.push(pl.join(''));
      h.push('<h3>' + cn[sec++] + '、证据快照（逐项对应用户字段清单）</h3>');
      h.push('<h4>' + sec + '.1 启用技术基线（' + ((s.baseline || []).length) + ' 条）</h4>' + evidenceTable(f.catalog, s.baseline || []));
      h.push('<h4>' + sec + '.2 机构技术开展与熟练度记录（' + ((s.evidence && s.evidence.tech || []).length) + ' 条）</h4>' + evidenceTable(f.tech, (s.evidence && s.evidence.tech) || []));
      h.push('<h4>' + sec + '.3 医疗质量核心指标（' + ((s.evidence && s.evidence.quality || []).length) + ' 条）</h4>' + evidenceTable(f.quality, (s.evidence && s.evidence.quality) || []));
      h.push('<h4>' + sec + '.4 疑难病例收治特征记录（' + ((s.evidence && s.evidence.complex || []).length) + ' 条）</h4>' + evidenceTable(f.complex, (s.evidence && s.evidence.complex) || []));
      h.push('<p style="color:#666">说明：本报告为纯前端原型导出的 Word 兼容文件（.doc），可由 Microsoft Word / WPS 直接打开；快照为生成时的原始证据，重新生成将产出新报告与新快照' + (omitAudit ? '。' : '，被驳回件及审核意见保留。') + '</p>');
      h.push('</body></html>');
      return { ok: true, filename: '专科能力综合评分与对标报告_' + r.orgCode + '_' + r.period + '_' + r.version + '.doc', html: h.join('') };
    }
  };

  function orgName(code) {
    var o = DB().orgs || []; for (var i = 0; i < o.length; i++) if (o[i].orgCode === code) return o[i].name;
    return code || '—';
  }
  function table(pairs) {
    var s = ['<table border="1" cellspacing="0" cellpadding="4">'];
    for (var i = 0; i < pairs.length; i++) s.push('<tr><th align="left">' + esc(pairs[i][0]) + '</th><td>' + esc(fmt(pairs[i][1])) + '</td></tr>');
    s.push('</table>'); return s.join('');
  }
  function evidenceTable(fields, rows) {
    var s = ['<table border="1" cellspacing="0" cellpadding="3"><tr>'];
    for (var i = 0; i < fields.length; i++) s.push('<th>' + esc(fields[i][1]) + '</th>');
    s.push('</tr>');
    for (var j = 0; j < rows.length; j++) {
      s.push('<tr>');
      for (var k = 0; k < fields.length; k++) {
        var v = rows[j][fields[k][0]];
        s.push('<td>' + esc(typeof v === 'boolean' ? (v ? '是' : '否') : fmt(v)) + '</td>');
      }
      s.push('</tr>');
    }
    s.push('</table>'); return s.join('');
  }

  /* 方案A达标清单报告导出：基本信息、审核结论、技术画像、达标清单、病例结构、数据说明、证据快照 */
  function exportProfileDoc(r) {
    var s = r.snapshot || {}, pr = s.profile || {}, sample = pr.sample || {}, tech = pr.tech || {}, quality = pr.quality || {}, st = pr.structure || {};
    var pct = function (v) { return v === null || v === undefined || v === '' ? '—' : Math.round(Number(v) * 1000) / 10 + '%'; };
    var h = [];
    h.push('<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' + esc('肿瘤专科综合评估报告 ' + r.reportId) + '</title></head><body style="font-family:SimSun,serif;font-size:12pt">');
    h.push('<h2 style="text-align:center">肿瘤专科综合评估报告</h2>');
    h.push('<p>报告编号：' + esc(r.reportId) + '　版本：' + esc(r.version) + (r.basedOn ? '　（基于被驳回件 ' + esc(r.basedOn) + ' 重新生成）' : '') + '</p>');
    h.push('<h3>一、基本信息</h3>');
    h.push(table([
      ['机构编码', r.orgCode], ['机构名称', r.orgName], ['统计周期', r.period],
      ['生成时间', r.generatedAt], ['审核状态', r.auditStatus], ['结果口径', '达标清单（不合成总分、不排名）']
    ]));
    h.push('<h3>二、审核结论</h3>');
    h.push(table([['审核意见', r.auditOpinion || '（未审核）'], ['待补数据清单', (r.missingList || []).length ? esc(arr(r.missingList).join('；')) : '（无）'], ['审核时间', r.auditedAt || '—']]));
    h.push('<h3>三、技术开展画像</h3>');
    h.push(table([
      ['启用基线技术数', tech.baselineCount], ['已覆盖技术数', tech.coveredCount], ['技术覆盖率', pct(tech.coverage)],
      ['高难度技术覆盖', fmt(tech.highDifficultyCovered) + ' / ' + fmt(tech.highDifficultyTotal)],
      ['开展例数', sample.caseTotal], ['并发症例数（监测项）', sample.complicationCount], ['并发症率（监测项）', pct(sample.complicationRate)]
    ]));
    h.push('<h3>四、质量达标清单</h3>');
    var items = quality.items || [], ql = ['<table border="1" cellspacing="0" cellpadding="3"><tr><th>指标</th><th>实际值</th><th>参考基准</th><th>方向</th><th>结论</th></tr>'];
    items.forEach(function (x) {
      ql.push('<tr><td>' + esc(fmt(x.indicatorType)) + '</td><td>' + esc(fmt(x.value)) + '</td><td>' + esc(fmt(x.benchmark)) + '</td><td>' + esc(x.direction) + '</td><td>' + (x.pass ? '达标' : '未达标') + '</td></tr>');
    });
    (quality.noncomparable || []).forEach(function (x) {
      ql.push('<tr><td>' + esc(fmt(x.indicatorId)) + '</td><td>—</td><td>—</td><td>—</td><td>' + esc(x.reason) + '</td></tr>');
    });
    ql.push('</table>'); h.push(ql.join(''));
    h.push('<p>达标率：' + items.filter(function (x) { return x.pass; }).length + ' / ' + items.length + '（' + pct(quality.complianceRate) + '）</p>');
    h.push('<h3>五、病例结构（不计分，仅作解读）</h3>');
    h.push(table([
      ['疑难病例数', sample.complexCases], ['晚期(III~IV期)占比', pct(st.advancedStageRatio)], ['MDT讨论率', pct(st.mdtRate)],
      ['四级手术占比', pct(st.level4Ratio)], ['外转回流占比', pct(st.referredBackRate)],
      ['CMI均值', fmt(st.cmiMean)], ['罕见癌种数', st.legacySummary ? '汇总口径不适用' : fmt(st.rareCancerCount)]
    ]));
    h.push('<h3>六、数据说明</h3>');
    h.push(table([
      ['结果口径', pr.methodText || s.methodText],
      ['样本量提示', sample.note || '无'],
      ['参与证据', '技术开展 ' + fmt(sample.techRecords) + ' 条 / 质量指标 ' + fmt(sample.qualityIndicators) + ' 条 / 疑难病例 ' + fmt(sample.complexCases) + ' 例'],
      ['快照说明', '证据为生成时冻结内容；重新生成将产出新报告与新快照，被驳回件及审核意见保留']
    ]));
    h.push('<h3>七、证据快照</h3>');
    var f = {};
    ['catalog', 'tech', 'quality', 'complex'].forEach(function (kind) {
      var rows = kind === 'catalog' ? s.baseline || [] : s.evidence && s.evidence[kind] || [];
      f[kind] = s.fields && s.fields[kind] || snapshotFields(kind, rows);
    });
    h.push('<h4>7.1 启用技术基线（' + ((s.baseline || []).length) + ' 条）</h4>' + evidenceTable(f.catalog, s.baseline || []));
    h.push('<h4>7.2 机构技术开展与熟练度记录（' + ((s.evidence && s.evidence.tech || []).length) + ' 条）</h4>' + evidenceTable(f.tech, (s.evidence && s.evidence.tech) || []));
    h.push('<h4>7.3 医疗质量核心指标（' + ((s.evidence && s.evidence.quality || []).length) + ' 条）</h4>' + evidenceTable(f.quality, (s.evidence && s.evidence.quality) || []));
    h.push('<h4>7.4 疑难病例收治特征记录（' + ((s.evidence && s.evidence.complex || []).length) + ' 条）</h4>' + evidenceTable(f.complex, (s.evidence && s.evidence.complex) || []));
    h.push('<p style="color:#666">说明：本报告为纯前端原型导出的 Word 兼容文件（.doc），可由 Microsoft Word / WPS 直接打开。</p>');
    h.push('</body></html>');
    return { ok: true, filename: '肿瘤专科综合评估报告_' + r.orgCode + '_' + r.period + '_' + r.version + '.doc', html: h.join('') };
  }

  /* ══ A5 · Audit Gatekeeper 审核闭环官 ════════════════════════════════
   * 职责：待审核 → 通过(已归档,终态) / 驳回(已驳回,必填审核意见+待补数据清单)；
   *       已驳回 → 回流证据归集补录/编辑 → 重新生成新报告 → 待审核 → 再审核。
   * 只消费 A4 报告；不直接改 A3 证据、不写 A2 目录、不原地覆盖已审核报告。 */
  var A5 = {
    id: 'A5', name: 'Audit Gatekeeper', title: '审核闭环官',
    duty: '通过归档 / 驳回(意见+待补清单) / 驳回回流再生成，保证无悬挂状态',
    review: function (id, payload) {
      payload = payload || {};
      var db = DB(), hit = null;
      for (var i = 0; i < db.reports.length; i++) if (db.reports[i].reportId === id) { hit = db.reports[i]; break; }
      if (!hit) return { ok: false, error: '报告不存在：' + id };
      if (hit.auditStatus !== '待审核') return { ok: false, error: '仅「待审核」报告可审核，当前状态：' + hit.auditStatus };
      var decision = payload.decision;
      if (decision !== '通过' && decision !== '驳回') return { ok: false, error: '审核结论必须为「通过」或「驳回」' };
      var opinion = String(payload.opinion || '').trim();
      var missingList = arr(payload.missingList).map(function (v) { return String(v == null ? '' : v).trim(); }).filter(Boolean);
      if (decision === '驳回') {
        if (!opinion) return { ok: false, error: '驳回必须填写审核意见' };
        if (!missingList.length) return { ok: false, error: '驳回必须填写待补数据清单（至少 1 项）' };
      }
      hit.auditStatus = decision === '通过' ? '已归档' : '已驳回';
      hit.auditOpinion = opinion;
      hit.missingList = decision === '驳回' ? missingList : [];
      hit.auditedAt = now();
      save();
      return { ok: true, report: clone(hit) };
    },
    // 驳回回流：基于当前证据快照产出新报告记录，保留被驳回件与审核意见
    regenerate: function (rejectedId, orgCode, period) {
      var old = A4.getReport(rejectedId);
      if (!old) return { ok: false, error: '被驳回报告不存在：' + rejectedId };
      if (old.auditStatus !== '已驳回') return { ok: false, error: '仅「已驳回」报告可回流再生成，当前状态：' + old.auditStatus };
      var oc = orgCode || old.orgCode, p = period || old.period;
      if (old.scheme === 'profile') return A4.generateProfile(oc, p, rejectedId);
      return A4.generate(oc, p, rejectedId);
    },
    // 供 UI 判断可用出口（无悬挂状态）
    exits: function (status) {
      if (status === '待审核') return ['通过', '驳回'];
      if (status === '已驳回') return ['补录证据并重新生成', '导出'];
      return ['导出']; // 已归档终态
    }
  };

  /* ── 种子报告：全部经 A4.generate 真实计算，不硬编码分数 ─────────────── */
  function seedReports() {
    var g1 = A4.generate('JX-A01', '2026Q1');
    var g2 = A4.generate('JX-A02', '2026Q1');
    if (g1.ok) A5.review(g1.report.reportId, { decision: '通过', opinion: '证据完整，评分口径可追溯，同意归档。' });
    // g2 保持「待审核」，让用户一进入即可走审核/驳回闭环
  }

  /* ── 暴露：独立命名空间，不覆盖 window.QCM 等其它模块 ────────────────── */
  var CAWData = {
    version: SCHEMA,
    agents: { A2: A2, A3: A3, A4: A4, A5: A5 },
    A2: A2, A3: A3, A4: A4, A5: A5,
    FIELDS: FIELDS, REQUIRED: REQUIRED, PK: PK, WEIGHTS: WEIGHTS, WEIGHT_TEXT: WEIGHT_TEXT,
    COMPLEX_SOURCES: COMPLEX_SOURCES,
    PROFILE_METHOD: PROFILE_METHOD,
    evaluationCatalog: evaluationCatalog,
    FORMULA_LIB: FORMULA_LIB, formulaOf: formulaOf, snapshotFields: snapshotFields,
    orgName: orgName, esc: esc, csvCell: csvCell, now: now, clone: clone,
    // 概览（页签徽标）
    overview: function () {
      var db = DB(), st = { '待审核': 0, '已归档': 0, '已驳回': 0 };
      for (var i = 0; i < db.reports.length; i++) if (st[db.reports[i].auditStatus] !== undefined) st[db.reports[i].auditStatus] += 1;
      return { catalog: db.catalog.length, enabled: A2.enabled().length, tech: db.tech.length, quality: db.quality.length, complex: db.complex.length, reports: db.reports.length, audit: st, orgs: clone(db.orgs) };
    },
    // 生成参数候选（下拉用）
    periodKeys: function () {
      var db = DB(), m = {};
      function c(col, derive) {
        for (var i = 0; i < col.length; i++) {
          var p = derive ? periodOfAdmit(col[i].admitDate) : col[i].period;
          if (p) m[p] = 1;
        }
      }
      c(db.tech); c(db.quality); c(db.complex, true);
      return Object.keys(m).sort();
    },
    orgKeys: function () { return clone(DB().orgs || []); },
    // 仅测试使用：重置为种子态
    _reset: function () { CACHE = null; try { if (root.localStorage) root.localStorage.removeItem(KEY); } catch (e) {} MEM = {}; return DB(); }
  };
  root.CAWData = CAWData;

  // 首次访问即完成初始化（A2–A5 均已就绪，不会递归）
  try { DB(); } catch (e) { CAWData.initError = e.message; }
})();
