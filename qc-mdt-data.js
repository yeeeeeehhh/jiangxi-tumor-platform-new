/* ============================================================================
 * qc-mdt-data.js — MDT 多学科诊疗质控 · 数据脊柱（2026-10-26 精简）
 *
 * 定位：只做 MDT 一个模块，两个对外指标（页面见 qc-mdt.js），三个质控点。
 *      不做过程指标的堆砌，不建第二套交互范式。
 *
 * 两个对外指标（与「六大绩效质控」一指标一页对齐）：
 *   指标一 MDT 讨论率     = 有效讨论病例 / 应讨论病例          （质控点 P1）
 *   指标二 MDT 结论执行率 = 治疗符合结论病例 / 已讨论且结论明确且已治疗
 *                                                              （质控点 P3）
 *      其中「结论是否落到具体方案」（质控点 P2）是指标二的前置判定，
 *      不单独占页面，其分子分母随指标二同屏给出。
 *
 * 三个质控点（全部来自可核实文件，见每条 rule 的 basis / grade）：
 *   P1 该讨论的讨论了没   —— 命中入组规则的病例须有有效 MDT 记录
 *       依据：B 档《国家医疗质量安全改进目标》配套指标「疑难病例讨论完成率」
 *   P2 结论是否落到具体方案 —— 结论须含明确治疗方式，不能是"建议进一步检查"
 *       依据：A 档《病历书写基本规范》「疑难病例讨论记录须记载具体讨论意见及主持人小结意见」
 *   P3 结论执行了没       —— 实际治疗须与结论一致，不一致须有变更说明
 *       依据：A 档 T/CHAS 10-3-6—2023《多学科联合诊疗(MDT)》5.3「方案实施与随访」
 *
 *   · 两个指标：
 *       MDT 讨论率   = 有效讨论病例 / 应讨论病例        （B 档）
 *       MDT 结论执行率 = 治疗符合结论病例 / 已讨论病例   （A 档）
 *
 * 重要声明（不回避）：
 *   · 国家层面尚未发布肿瘤 MDT 专项质控指标（国家癌症中心 2026 年工作要点第八条
 *     仍在"开展全国性调研"），本模块两个指标借的是「疑难病例讨论」口径，
 *     与肿瘤 MDT 不完全等同，界面必须标注。
 *   · 入组规则（ENTER_RULES）为院级口径，须经院内质控委员会确认并报省质控中心，
 *     不得当作国家规定使用。代码里 grade:'C' 即此意。
 *
 * 数据来源：确定性种子生成（同 qc-data.js 口径），接真实 EMR 后由后台替换
 *   本文件的 CASES 构造段，对外 API 不变。
 *
 * 暴露：window.qcMdt
 * ========================================================================== */
(function () {
  'use strict';

  var S = window.qcSpine;

  /* ==================== 1. 入组规则（分母唯一来源） ==================== */
  /* 每条规则：cancer 癌种 / cond 条件描述 / basis 依据 / grade 依据档
     改入组规则只改这张表，MDT 讨论率的分母随之变化。 */
  var ENTER_RULES = [
    { id: 'EN-LC-1', cancer: 'C34', name: 'III 期及以上', cond: '临床分期 ≥ IIIA', basis: '《原发性肺癌诊疗指南》多学科诊疗推荐', grade: 'A' },
    { id: 'EN-LC-2', cancer: 'C34', name: '拟行新辅助治疗', cond: '治疗意图 = 新辅助', basis: '同上', grade: 'A' },
    { id: 'EN-LC-3', cancer: 'C34', name: '寡转移需局部治疗决策', cond: 'IV 期且转移灶 ≤3', basis: '院级口径（待确认）', grade: 'C' },
    { id: 'EN-BC-1', cancer: 'C50', name: '拟行新辅助治疗', cond: '治疗意图 = 新辅助', basis: '《CSCO 乳腺癌诊疗指南》', grade: 'A' },
    { id: 'EN-BC-2', cancer: 'C50', name: 'HER2 阳性或三阴性', cond: '分子分型 ∈ {HER2+, TNBC}', basis: '《CSCO 乳腺癌诊疗指南》', grade: 'A' },
    { id: 'EN-BC-3', cancer: 'C50', name: '局部晚期', cond: '临床分期 ≥ IIIA', basis: '同上', grade: 'A' },
    { id: 'EN-CRC-1', cancer: 'C18', name: '直肠癌局部进展期', cond: '部位=直肠 且 (T3/T4 或 N+)', basis: '《CSCO 结直肠癌诊疗指南》', grade: 'A' },
    { id: 'EN-CRC-2', cancer: 'C18', name: '肝/肺转移可切除性判断', cond: '存在可切除或潜在可切除转移灶', basis: '同上', grade: 'A' },
    { id: 'EN-GC-1', cancer: 'C16', name: '拟行新辅助治疗', cond: '治疗意图 = 新辅助', basis: '《CSCO 胃癌诊疗指南》', grade: 'A' },
    { id: 'EN-GC-2', cancer: 'C16', name: '腹膜转移', cond: '存在腹膜转移', basis: '同上', grade: 'A' },
    { id: 'EN-HCC-1', cancer: 'C22', name: '超出手术切除标准', cond: '不可切除或需在 TACE/靶向/消融间决策', basis: '《原发性肝癌诊疗指南》', grade: 'A' },
    { id: 'EN-EC-1', cancer: 'C15', name: '拟行新辅助治疗', cond: '治疗意图 = 新辅助', basis: '《CSCO 食管癌诊疗指南》', grade: 'A' },
    { id: 'EN-EC-2', cancer: 'C15', name: '颈段/上段食管癌', cond: '部位 ∈ {颈段, 上段}', basis: '同上', grade: 'A' },
    { id: 'EN-ALL-1', cancer: '*', name: '非计划再次手术', cond: '本次住院存在非计划再次手术', basis: '《国家医疗质量安全改进目标》疑难病例讨论要求', grade: 'B' },
    { id: 'EN-ALL-2', cancer: '*', name: '死亡病例讨论', cond: '住院死亡', basis: '《医疗质量安全核心制度》死亡病例讨论制度', grade: 'A' }
  ];

  /* ==================== 2. 质控点定义 ==================== */
  /* 三个质控点。P1 = 指标一（MDT 讨论率）；P2 是指标二的前置判定；
     P3 = 指标二（MDT 结论执行率）。id 用于详情页规则块展示，short 用于表格列头。 */
  var POINTS = [
    {
      id: 'P1', key: 'entered', short: '讨论率', name: '该讨论的讨论了没',
      metric: 'MDT 讨论率',
      num: '完成有效 MDT 讨论的应讨论病例数',
      den: '命中入组规则的应讨论病例总数',
      grade: 'B',
      basis: '《国家医疗质量安全改进目标》配套指标「疑难病例讨论完成率」；国家癌症中心 2026 年工作要点推进 MDT 规范化',
      rule: { code: 'QC-MDT-001', name: '应讨论病例须完成 MDT 讨论', cond: '命中入组规则 ⇒ 存在有效 MDT 讨论记录（含主持人小结）', field: '入组条件 / MDT 记录 / 主持人小结' },
      note: '国家尚未发布肿瘤 MDT 专项指标，本率借用「疑难病例讨论完成率」口径'
    },
    {
      id: 'P2', key: 'conclusion', short: '结论明确率', name: '结论靠不靠得住',
      metric: 'MDT 结论明确率',
      num: '结论落到具体治疗方案的病例数',
      den: '已完成 MDT 讨论的病例数',
      grade: 'A',
      basis: '《病历书写基本规范》：疑难病例讨论记录须记载具体讨论意见及主持人小结意见',
      rule: { code: 'QC-MDT-002', name: '结论须落到具体治疗方案', cond: '结论含治疗方式（手术/化疗/放疗/靶向/免疫/内分泌/观察）且非空泛表述', field: 'MDT 结论 / 主持人小结' },
      note: '空泛表述示例：「建议进一步检查」「建议积极治疗」「完善检查后诊治」'
    },
    {
      id: 'P3', key: 'executed', short: '执行率', name: '结论执行了没',
      metric: 'MDT 结论执行率',
      num: '实际治疗与结论一致（或变更已说明）的病例数',
      den: '已完成 MDT 讨论且已有治疗记录的病例数',
      grade: 'A',
      basis: 'T/CHAS 10-3-6—2023《中国医院质量安全管理 第3-6部分：医疗保障 多学科联合诊疗(MDT)》5.3 方案实施与随访',
      rule: { code: 'QC-MDT-003', name: '结论须被执行', cond: '实际治疗 = 结论方案；不一致时须有变更说明与再讨论记录', field: 'MDT 结论 / 治疗记录 / 变更说明' },
      note: '未到治疗阶段的病例不进分母（分母 = 已有治疗记录者）'
    }
  ];

  /* 对外指标：只保留「MDT 讨论率」一个（2026-12-08 按需求删除结论执行率）。
     P2/P3 的判定仍在 judgeRecord 里保留 —— 病例详情页要展示讨论质量，
     但不再作为对外指标出现在统计页与明细清单里。 */
  var IND = [
    { id: 'MDT-01', point: 'P1', name: 'MDT 讨论率', short: '讨论率', dir: 'up', ref: 80 }
  ];
  /* 按指标 id 或质控点 id 查（渲染层两种都会传：P.ind 是指标 id，
     详情页按质控点查）。传入 'P1'/'P3' 时按 point 匹配，'MDT-0x' 时按 id 匹配。 */
  function indOf(x) {
    if (!x) return null;
    for (var i = 0; i < IND.length; i++) if (IND[i].id === x || IND[i].point === x) return IND[i];
    return null;
  }
  function pointOf(indId) {
    for (var i = 0; i < IND.length; i++) if (IND[i].id === indId) return IND[i].point;
    return 'P1';
  }

  /* ==================== 3. 判定四态（沿用全站口径，不新增第五态） ==================== */
  var V = { OK: 'ok', BAD: 'bad', MISS: 'miss', ABN: 'abn' };
  var V_LABEL = { ok: '符合', bad: '不符合', miss: '数据缺失', abn: '数据异常' };

  /* 缺陷归属：申请质控 / 结论质控。报表分开统计时只认这张表，
     不按字段猜（新增缺陷码必须在这里归类，否则默认计入申请侧）。 */
  var DEFECT_SCOPE = {
    QUESTION: 'application', URGENCY: 'application', DEPT: 'application',
    TIMEOUT: 'application', TIMEOUT_PENDING: 'application',
    PLACE: 'application', BASIS: 'application', CONTENT: 'application',
    POINTS: 'conclusion', FOLLOWUP: 'conclusion', GUIDELINE: 'conclusion', RESULT: 'conclusion',
    RECOMMEND: 'conclusion'
  };
  function defectScope(code) { return DEFECT_SCOPE[code] || 'application'; }

  /* ==================== 3b. 必填项清单（详情页标注缺失的唯一依据） ====================
   * 2026-12-09 明确「MDT 病例质控详情」哪些字段必填：
   *   申请时（6 项）：临床问题摘要、紧急程度、申请科室（白名单）、诊断依据、会议地点、会诊内容
   *   会诊后（5 项）：讨论要点、会诊结论、推荐方案、指南依据、随访计划
   * 「申请科室」不是空值判断，而是白名单校验（不在白名单 = 不合格）；
   * 「会诊时限」是规则校验（超 48 小时），不属必填项，单列为问题。
   * 详情页按这张表给字段打「缺失」标记，缺陷清单也由它生成，两处口径一致。 */
  var REQUIRED = {
    application: [
      { code: 'QUESTION', key: 'applyReason', label: '临床问题摘要' },
      { code: 'URGENCY', key: 'urgency', label: '紧急程度' },
      { code: 'DEPT', key: 'applyDept', label: '申请科室（须在白名单内）', type: 'whitelist' },
      { code: 'BASIS', key: 'diagBasis', label: '诊断依据' },
      { code: 'PLACE', key: 'place', label: '会议地点' },
      { code: 'CONTENT', key: 'content', label: '会诊内容' }
    ],
    conclusion: [
      { code: 'POINTS', key: 'discussionPoints', label: '讨论要点' },
      { code: 'RESULT', key: 'conclusion', label: '会诊结论' },
      { code: 'RECOMMEND', key: 'recommendation', label: '推荐方案' },
      { code: 'GUIDELINE', key: 'guideline', label: '指南依据' },
      { code: 'FOLLOWUP', key: 'followUpPlan', label: '随访计划' }
    ]
  };
  /* 某字段是否算「缺失」——详情页标注与缺陷清单共用 */
  function requiredMissing(r, item) {
    if (item.type === 'whitelist') return !r.applyDeptAuthorized;
    if (item.code === 'GUIDELINE') return !(r.guideline && r.guideline.name);
    if (item.code === 'BASIS') return !(r.mdtInfo && r.mdtInfo.diagBasis);
    if (item.code === 'PLACE') return !(r.mdtInfo && r.mdtInfo.place);
    if (item.code === 'CONTENT') return !(r.mdtInfo && r.mdtInfo.content);
    if (item.code === 'RECOMMEND') return !r.conclusion;
    var v = r[item.key];
    return v == null || String(v).trim() === '';
  }
  /* 该病例缺哪些必填项（按 申请时 → 会诊后 顺序） */
  function requiredList(r) {
    var out = [];
    REQUIRED.application.forEach(function (it) { if (requiredMissing(r, it)) out.push({ code: it.code, field: it.label, side: 'application' }); });
    REQUIRED.conclusion.forEach(function (it) { if (requiredMissing(r, it)) out.push({ code: it.code, field: it.label, side: 'conclusion' }); });
    return out;
  }

  /* ==================== 4. 确定性生成工具 ==================== */
  function hash(s) {
    var h = 2166136261, i;
    s = String(s == null ? '' : s);
    for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function rnd01(s) { return (hash(s) % 100000) / 100000; }
  function rndInt(s, a, b) { return a + (hash(s) % (b - a + 1)); }
  function pick(list, s) { return list[hash(s) % list.length]; }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /* ==================== 4b. 报告期（统计年度）绑定 ====================
     与 qcSpine.setPeriod 同一套语义：所有种子键都带报告期，换年度数字确实变化；
     病例诊断日期落在报告期年内。渲染层每次渲染前调用 setPeriod(P.year)。 */
  var PERIOD = '2026';
  function setPeriod(y) {
    y = String(y == null ? '' : y);
    if (!/^\d{4}$/.test(y)) return false;
    if (y === PERIOD) return true;
    PERIOD = y;
    POOL = null; POOL_KEY = '';      /* 池子含年度种子，必须整体作废 */
    return true;
  }
  function getPeriod() { return PERIOD; }
  /* 以指定年度口径求一次结果，返回后还原（纯函数用法，供同比调用） */
  function forYear(year, fn) {
    var old = PERIOD; PERIOD = String(year);
    try { return fn(); } finally { PERIOD = old; }
  }
  /* 种子键统一入口：所有生成种子都从这里过，保证年度一定进键 */
  function sk() {
    var parts = [PERIOD];
    for (var i = 0; i < arguments.length; i++) parts.push(arguments[i]);
    return parts.join('|');
  }

  /* ==================== 5. MDT 记录构造 ==================== */
  var SURNAMES = ['赵', '钱', '孙', '李', '周', '吴', '郑', '王', '陈', '林', '黄', '徐', '邓', '罗'];
  var GIVEN = ['建国', '秀英', '志强', '桂英', '海燕', '文博', '玉梅', '云飞', '雅琴', '俊杰', '淑珍', '明辉'];
  var EXPERTS = ['王振华', '李国平', '张明远', '陈立新', '刘雅琴', '黄志强', '周文博', '吴海燕'];
  var DEPT_OF_CANCER = {
    C34: ['胸外科', '肿瘤内科', '放疗科', '影像科', '病理科'],
    C50: ['乳腺外科', '肿瘤内科', '放疗科', '影像科', '病理科'],
    C18: ['胃肠外科', '肿瘤内科', '放疗科', '影像科', '病理科'],
    C16: ['胃肠外科', '肿瘤内科', '影像科', '病理科'],
    C22: ['肝胆外科', '肿瘤内科', '介入科', '影像科', '病理科'],
    C15: ['胸外科', '肿瘤内科', '放疗科', '影像科', '病理科']
  };
  /* 申请理由按癌种取，避免「肺癌病例写乳腺癌新辅助」这类自相矛盾的证据链 */
  var REASON_OF_CANCER = {
    C34: ['明确 III 期肺癌新辅助方案选择', '肺癌寡转移局部治疗与系统治疗顺序', '明确不可手术肺癌的放疗与靶向衔接'],
    C50: ['乳腺癌新辅助方案与手术时机', 'HER2 阳性乳腺癌靶向方案选择', '三阴性乳腺癌术后辅助方案'],
    C18: ['直肠癌局部进展期是否需要术前放化疗', '结直肠癌肝转移可切除性判断', '结直肠癌术后辅助化疗方案'],
    C16: ['胃癌腹膜转移综合治疗策略', '胃癌新辅助化疗方案与手术范围', '晚期胃癌免疫治疗指征'],
    C22: ['肝癌不可切除需在 TACE 与靶向间决策', '肝癌转化治疗与手术时机', '肝癌消融与手术切除的取舍'],
    C15: ['食管癌新辅助与手术范围', '颈段食管癌根治性放化疗方案', '食管癌术后吻合口并发症处理策略']
  };
  /* 治疗方式字典（结论必须落到这里面的某一项） */
  var TREAT_MODES = ['手术切除', '新辅助化疗', '辅助化疗', '同步放化疗', '根治性放疗', '靶向治疗', '免疫治疗', '内分泌治疗', 'TACE', '消融治疗', '最佳支持治疗'];
  /* 空泛结论文本（用于生成不合格记录，判为「不符合」） */
  var VAGUE_CONCLUSIONS = [
    '建议进一步检查后明确诊治方案',
    '建议积极治疗后随访观察',
    '完善相关检查后进一步诊治',
    '同意各科意见，继续目前治疗'
  ];
  /* 随访计划字典：结论必须带随访安排（功能点⑩「必要要素」之一） */
  var FOLLOWUP_PLANS = ['3 个月复查胸腹 CT，6 个月评估疗效', '每 3 个月随访 1 次，共 2 年', '术后 1 个月门诊复查，之后每 3 个月随访', '治疗后 4 周评估疗效，此后每 2 个月随访'];
  /* 会议地点字典（MDT 信息表单的「会议地点」） */
  var MEETING_PLACES = ['门诊楼 5 层 MDT 会诊中心', '住院部 12 层多学科讨论室', '远程会诊中心 A 室', '肿瘤中心会议室'];
  /* 会诊内容字典（MDT 信息表单的「会诊内容」：本次讨论覆盖的具体议题） */
  var CONSULT_CONTENTS = [
    '审阅影像与病理资料，评估病灶范围、可切除性及手术风险；讨论是否需要新辅助治疗及周期数。',
    '结合分期、驱动基因与 PD-L1 结果，讨论一线系统治疗方案及局部治疗介入时机。',
    '评估转移灶分布与数量，讨论系统治疗与局部治疗（手术/放疗/消融）的先后顺序。',
    '讨论术后辅助治疗方案、放疗靶区与剂量，以及随访复查项目。'
  ];
  /* 诊断依据字典（MDT 信息表单的「诊断依据」） */
  var DIAG_BASIS = [
    '影像（增强 CT/PET-CT）示占位性病变，病理活检证实恶性肿瘤，免疫组化符合原发灶来源。',
    '术后病理证实，pTNM 分期明确；影像未见远处转移。',
    '影像提示多发转移灶，结合肿瘤标志物升高与病理结果支持诊断。',
    '内镜活检病理确诊，影像评估局部浸润范围与区域淋巴结状态。'
  ];
  /* 推荐方案的指南依据：癌种 → 指南名与条款（功能点⑪的「指南依据」要素） */
  var GUIDELINE_OF_CANCER = {
    C34: { name: '《原发性肺癌诊疗指南（2022 年版）》', ver: '2022', ref: 'IV 期驱动基因阳性者一线优先靶向治疗；III 期可切除者推荐新辅助+手术' },
    C50: { name: '《CSCO 乳腺癌诊疗指南》', ver: '2024', ref: 'HER2 阳性者推荐抗 HER2 靶向治疗；三阴性推荐含蒽环/紫杉方案' },
    C18: { name: '《CSCO 结直肠癌诊疗指南》', ver: '2024', ref: '局部进展期直肠癌推荐术前放化疗；肝转移可切除者推荐同期或分期切除' },
    C16: { name: '《CSCO 胃癌诊疗指南》', ver: '2024', ref: '局部进展期推荐新辅助化疗；腹膜转移者以系统治疗为主' },
    C22: { name: '《原发性肝癌诊疗指南（2022 年版）》', ver: '2022', ref: '不可切除者推荐 TACE 联合靶向/免疫；转化成功后评估手术' },
    C15: { name: '《CSCO 食管癌诊疗指南》', ver: '2024', ref: '可切除者推荐新辅助放化疗；颈段者首选根治性放化疗' }
  };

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

  /* 命中入组规则：按癌种 + 期别判定。每个「机构×癌种×序号」确定性命中。 */
  function enterRulesOf(cancerId, seq) {
    return ENTER_RULES.filter(function (r) {
      if (r.cancer !== '*' && r.cancer !== cancerId) return false;
      /* 全癌种规则（再次手术/死亡）命中率约 8% / 5% */
      if (r.cancer === '*') {
        var p = r.id === 'EN-ALL-1' ? 0.08 : 0.05;
        return rnd01(sk('allrule', r.id, seq)) < p;
      }
      /* 癌种规则：约 62% 的病例命中至少一条（局部晚期占比的粗略近似） */
      return rnd01(sk('ent', r.id, seq)) < 0.62;
    });
  }

  /* 单条 MDT 记录的判定：三个质控点各自四态
     entered  ：是否完成有效讨论（P1，仅对应讨论病例有意义）
     conclusion：结论是否明确（P2）
     executed ：是否执行（P3）
     overall  ：三者的合成结论，供列表「质控结果」列使用 */
  function judgeRecord(rec) {
    var out = {};

    /* P1：是否完成有效讨论 = 有记录 且 有主持人小结
       （基本规范强制项：无主持人小结视为讨论未有效完成）
       只有命中入组规则的病例才进 P1 分母 —— 未命中却自选了 MDT 的病例属"多做"，
       不评价其讨论质量，也不进 P2/P3，否则会把分子撑到比分母还大。 */
    if (!rec.hasRecord) {
      out.entered = { v: rec.enteredRuleHit ? V.MISS : V.OK, reason: rec.enteredRuleHit ? '命中入组规则但无 MDT 讨论记录' : '' };
    } else if (!rec.hasSummary) {
      out.entered = { v: rec.enteredRuleHit ? V.MISS : V.OK, reason: rec.enteredRuleHit ? 'MDT 记录缺少主持人小结意见' : '' };
    } else {
      out.entered = { v: V.OK, reason: '' };
    }

    /* P2：结论是否明确 —— 只评价命中入组规则且已完成有效讨论的病例 */
    var inP2 = rec.enteredRuleHit && out.entered.v === V.OK;
    if (!inP2) {
      out.conclusion = { v: V.OK, reason: '' };   /* 不进 P2 分母 */
    } else if (!rec.conclusion) {
      out.conclusion = { v: V.MISS, reason: '未填写 MDT 结论' };
    } else if (rec.vague) {
      out.conclusion = { v: V.BAD, reason: '结论过于空泛，未落到具体治疗方案：' + rec.conclusion };
    } else {
      out.conclusion = { v: V.OK, reason: '' };
    }

    /* P3：结论是否执行 —— 只评价 P2 通过且已到治疗阶段的病例 */
    var inP3 = inP2 && out.conclusion.v === V.OK && rec.treated;
    if (!inP3) {
      out.executed = { v: V.OK, reason: '' };
    } else if (rec.execMismatch) {
      out.executed = { v: rec.hasChangeNote ? V.ABN : V.BAD, reason: rec.hasChangeNote ? '治疗与结论不一致，已附变更说明（待复核）' : '实际治疗与 MDT 结论不一致，且无变更说明' };
    } else {
      out.executed = { v: V.OK, reason: '' };
    }

    /* 合成：取最严重的那个（缺失 > 不符合 > 异常，异常单列） */
    var order = [out.entered, out.conclusion, out.executed];
    var bad = order.filter(function (x) { return x.v === V.BAD; })[0];
    var miss = order.filter(function (x) { return x.v === V.MISS; })[0];
    var abn = order.filter(function (x) { return x.v === V.ABN; })[0];
    var top = miss || bad || abn;
    out.overall = top ? top.v : V.OK;
    out.reason = top ? top.reason : '';
    return out;
  }

  /* ==================== 5b. MDT 科室白名单（可配置） ====================
   * 功能点③「验证申请科室权限」的唯一配置源，按「医院 × 科室」两级维护：
   * 同一科室在不同医院可以有不同的授权状态，不能拿一张全局科室表顶替。
   * 存储：localStorage(jx.mdt.whitelist.v1)，{ version, updatedAt, orgs: { 机构ID: [科室] } }。
   * 未配置的医院取 DEFAULT_WL_DEPTS（与原全局白名单同一口径，历史口径不变）。
   * 改配置后必须作废病例池：授权判定与 DEPT 缺陷都在 buildPool 里算。 */
  var WL_KEY = 'jx.mdt.whitelist.v1';
  /* 允许发起 MDT 的科室候选（配置页勾选用；不在候选里也可手工新增） */
  var WL_DEPT_CANDIDATES = ['肿瘤内科', '肿瘤外科', '胸外科', '放疗科', '呼吸内科', '乳腺外科', '胃肠外科', '肝胆外科', '介入科', '妇科', '泌尿外科', '神经外科', '头颈外科', '血液内科', '消化内科', '内分泌科', '疼痛科', '康复科', '营养科', '心理科', '影像科', '病理科'];
  var DEFAULT_WL_DEPTS = ['肿瘤内科', '肿瘤外科', '胸外科', '放疗科', '呼吸内科', '乳腺外科', '胃肠外科', '肝胆外科', '介入科'];
  var WL = null, WL_ERR = '';

  function whitelistStore() {
    if (WL) return WL;
    var out = { version: 1, updatedAt: '', orgs: {} };
    try {
      var raw = window.localStorage.getItem(WL_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object' && o.orgs && typeof o.orgs === 'object') {
          Object.keys(o.orgs).forEach(function (k) {
            if (!Array.isArray(o.orgs[k])) return;
            out.orgs[k] = o.orgs[k].map(function (x) { return String(x == null ? '' : x).trim(); })
              .filter(function (x, i, xs) { return x && xs.indexOf(x) === i; });
          });
          out.updatedAt = String(o.updatedAt || '');
        }
      }
      WL_ERR = '';
    } catch (e) {
      WL_ERR = '读取白名单配置失败：' + e.message;
      out.orgs = {};
    }
    WL = out;
    return WL;
  }
  function whitelistSave() {
    var s = whitelistStore();
    s.updatedAt = nowText();
    try { window.localStorage.setItem(WL_KEY, JSON.stringify(s)); return { ok: true, updatedAt: s.updatedAt }; }
    catch (e) { return { ok: false, error: '保存白名单失败：' + e.message }; }
  }
  /* 该医院当前授权科室；没配置过就回默认口径 */
  function deptsOfOrg(orgId) {
    var s = whitelistStore();
    if (Object.prototype.hasOwnProperty.call(s.orgs, orgId)) return s.orgs[orgId].slice();
    return DEFAULT_WL_DEPTS.slice();
  }
  function isOrgConfigured(orgId) {
    return Object.prototype.hasOwnProperty.call(whitelistStore().orgs, orgId);
  }
  function deptAuthorizedOf(orgId, dept) {
    var d = String(dept == null ? '' : dept).trim();
    if (!d) return false;
    return deptsOfOrg(orgId).indexOf(d) >= 0;
  }
  /* 保存某医院的授权科室（全量覆盖）。空数组 = 该院暂不允许任何科室发起。 */
  function saveWhitelist(orgId, depts) {
    var org = (window.qcSpine && window.qcSpine.org) ? window.qcSpine.org(orgId) : null;
    if (!org) return { ok: false, error: '未找到该医院，请刷新后重试' };
    var list = (Array.isArray(depts) ? depts : []).map(function (x) { return String(x == null ? '' : x).trim(); })
      .filter(function (x, i, xs) { return x && xs.indexOf(x) === i; });
    if (list.length > 60) return { ok: false, error: '单个医院的授权科室不能超过 60 个' };
    if (list.some(function (x) { return x.length > 40; })) return { ok: false, error: '科室名称不能超过 40 个字符' };
    var s = whitelistStore();
    s.orgs[orgId] = list;
    var sv = whitelistSave();
    if (!sv.ok) { delete s.orgs[orgId]; return sv; }
    POOL = null; POOL_KEY = '';
    return { ok: true, orgId: orgId, count: list.length, updatedAt: sv.updatedAt };
  }
  /* 恢复默认：传机构ID只清该院，不传清全部（回到 DEFAULT_WL_DEPTS） */
  function resetWhitelist(orgId) {
    var s = whitelistStore();
    if (orgId) delete s.orgs[orgId]; else s.orgs = {};
    var sv = whitelistSave();
    if (!sv.ok) return sv;
    POOL = null; POOL_KEY = '';
    return { ok: true, orgId: orgId || '' };
  }
  /* 白名单总览：医院维度 + 该院申请数 / 未授权申请数（口径与病例池一致） */
  function whitelistRows() {
    var orgs = (window.qcSpine && window.qcSpine.ORGS) || [];
    var app = Object.create(null);
    pool().forEach(function (r) {
      if (!r.hasRecord) return;
      var k = r.org;
      if (!app[k]) app[k] = { total: 0, unauthorized: 0, depts: Object.create(null) };
      app[k].total += 1;
      if (!r.applyDeptAuthorized) app[k].unauthorized += 1;
      if (r.applyDept) app[k].depts[r.applyDept] = (app[k].depts[r.applyDept] || 0) + 1;
    });
    return orgs.map(function (o) {
      var a = app[o.id] || { total: 0, unauthorized: 0, depts: {} };
      var city = (window.qcSpine && window.qcSpine.cityName) ? window.qcSpine.cityName(o.city) : o.city;
      return {
        orgId: o.id, code: o.code, name: o.name, short: o.short, level: o.level, type: o.type,
        city: o.city, cityName: city, county: o.county,
        depts: deptsOfOrg(o.id), configured: isOrgConfigured(o.id),
        appCount: a.total, unauthorized: a.unauthorized,
        applyDepts: Object.keys(a.depts).sort(function (x, y) { return a.depts[y] - a.depts[x]; })
      };
    });
  }
  function whitelistStats() {
    var rows = whitelistRows();
    var configured = 0, entries = 0, unauthorized = 0, appCount = 0, uncovered = [];
    rows.forEach(function (r) {
      if (r.configured) configured += 1;
      entries += r.depts.length;
      unauthorized += r.unauthorized;
      appCount += r.appCount;
      if (!r.depts.length) uncovered.push(r.name);
    });
    return {
      orgs: rows.length, configured: configured, defaulted: rows.length - configured,
      entries: entries, appCount: appCount, unauthorized: unauthorized,
      unauthorizedRate: appCount ? Math.round(unauthorized / appCount * 1000) / 10 : null,
      uncovered: uncovered, updatedAt: whitelistStore().updatedAt, error: WL_ERR
    };
  }

  /* ==================== 6. 病例池构造 ==================== */
  /* 每个「机构 × 癌种 × 序号」是一条候选病例；
     命中入组规则的进入分母，其中一部分真的开了 MDT。
     规模控制在页面可渲染的范围（每机构每癌种 24 条）。 */
  var PER_CELL = 24;
  var POOL = null;
  var POOL_KEY = '';

  function buildPool() {
    var orgs = S.ORGS, cancers = S.CANCERS;
    var out = [];
    orgs.forEach(function (o) {
      cancers.forEach(function (c) {
        /* MDT 只覆盖有明确指南推荐的癌种（其余癌种命中率极低，不入池） */
        var hasRules = ENTER_RULES.some(function (r) { return r.cancer === c.id || r.cancer === '*'; });
        if (!hasRules) return;
        for (var s = 0; s < PER_CELL; s++) {
          /* key 只标识「机构×癌种×序号」这个病例位，不带年度；
             所有随机种子一律走 sk()，年度进键，换年度数字确实变化。 */
          var key = 'MDT|' + o.id + '|' + c.id + '|' + s;
          var hits = enterRulesOf(c.id, key);
          var hit = hits.length > 0;
          /* 命中入组规则的病例，约 86% 真的开了 MDT（剩下的是"应讨论未讨论"） */
          var hasRecord = hit ? rnd01(sk('has', key)) < 0.86 : rnd01(sk('has', key)) < 0.05;
          if (!hasRecord && !hit) continue;   /* 既不该讨论也没讨论：不进池 */

          var diagDate = dateStr(sk('dg', key), +PERIOD, +PERIOD);
          var applyDate = addDays(diagDate, rndInt(sk('ap', key), 2, 9));
          /* 会诊时长：约 85% 在 48 小时时限内（0—2 天），其余 15% 超时（3—9 天）。
             超时比例过高会让「超时预警」失去诊断价值，故按院内实际达标率分布。 */
          var lateSession = rnd01(sk('late', key)) < 0.15;
          var sessionGap = lateSession ? rndInt(sk('ss', key), 3, 9) : rndInt(sk('ss', key), 0, 2);
          var sessionDate = addDays(applyDate, sessionGap);
          var treatDate = addDays(sessionDate, rndInt(sk('td', key), 3, 20));

          /* ---- 会诊是否完成（功能点④ 时限口径的前置状态）----
             约 6% 的申请按「待会诊」生成：用于演示「超过 48 小时仍未完成会诊」的
             在途超时预警；其余为「已完成」，只有耗时超时限才算超时完成。 */
          var TIMEOUT_H = 48;
          var pendingConsult = hasRecord && rnd01(sk('pend', key)) < 0.06;

          /* 记录是否真有 —— 各质控点的不合格比例。
             待会诊（pendingConsult）的记录还没开会诊：不算完成有效讨论，
             结论、随访、专家确认等一概为空，否则详情页会自相矛盾。 */
          var hasSummary = hasRecord && !pendingConsult ? rnd01(sk('sum', key)) >= 0.10 : false;
          var vague = hasRecord && !pendingConsult ? rnd01(sk('vg', key)) < 0.17 : false;
          var conclIdx = rndInt(sk('ci', key), 0, TREAT_MODES.length - 1);
          var conclusion = hasRecord && !pendingConsult
            ? (vague ? pick(VAGUE_CONCLUSIONS, sk('vg', key)) : TREAT_MODES[conclIdx])
            : '';
          /* 已到治疗阶段的比例（约 78%），决定 P3 是否进分母 */
          var treated = hasRecord && !pendingConsult && rnd01(sk('tr', key)) < 0.78;
          var execMismatch = treated && rnd01(sk('em', key)) < 0.14;
          var hasChangeNote = execMismatch && rnd01(sk('cn', key)) < 0.40;

          /* ---- 申请要素（功能点①）：临床问题摘要 / 紧急程度 / 科室授权 ----
             这些是「申请记录本身的完整性」，独立于讨论率口径：
             缺失只作为详情页的核查项与整改依据，不改变讨论率分子分母。 */
          var depts = DEPT_OF_CANCER[c.id] || ['肿瘤内科', '影像科', '病理科'];
          var attendN = rndInt(sk('an', key), 3, depts.length);
          /* 申请科室只能是临床科室：影像科/病理科属参与科室，不发起 MDT */
          var applyDepts = depts.filter(function (d) { return d !== '影像科' && d !== '病理科'; });
          if (!applyDepts.length) applyDepts = ['肿瘤内科'];
          var applyDeptVal = pick(applyDepts, sk('ad', key));
          /* 少量非授权科室发起（约 5%）：功能点③的校验路径要有可核对的样本，
             不能只写规则却永远命中 100% 白名单。 */
          if (hasRecord && rnd01(sk('deptbad', key)) < 0.05) applyDeptVal = '健康管理中心';

          var questionMissing = hasRecord && rnd01(sk('qmiss', key)) < 0.07;
          var urgencyMissing = hasRecord && rnd01(sk('umiss', key)) < 0.09;
          var urgency = urgencyMissing ? '' : (rnd01(sk('urg', key)) < 0.22 ? '紧急' : '普通');
          var applyReason = hasRecord && !questionMissing
            ? pick(REASON_OF_CANCER[c.id] || ['明确治疗方案与手术时机'], sk('ar', key))
            : '';
          /* 科室白名单：按「医院 × 科室」取配置（配置页可维护，未配置的医院回默认口径） */
          var deptAuthorized = deptAuthorizedOf(o.id, applyDeptVal);

          /* ---- 结论要素（功能点⑩⑪）：讨论要点 / 推荐方案 / 随访计划 / 指南依据 ----
             待会诊的记录还没有会诊结论，这些要素一律为空（由必填项检查判为缺失）。 */
          var pointsMissing = hasRecord && !pendingConsult && !vague && rnd01(sk('pmiss', key)) < 0.06;
          var followupMissing = hasRecord && !pendingConsult && !vague && rnd01(sk('fmiss', key)) < 0.10;
          var guidelineMissing = hasRecord && !pendingConsult && !vague && rnd01(sk('gmiss', key)) < 0.08;
          var guide = GUIDELINE_OF_CANCER[c.id] || { name: '《肿瘤诊疗规范》', ver: '2024', ref: '按分期与体能状态选择治疗方式' };
          var discussionPoints = hasRecord && !pendingConsult && !pointsMissing
            ? pick([
              '结合影像与病理，病灶可切除性、切缘与淋巴结清扫范围已达成一致',
              '围绕分期依据、驱动基因状态与体能评分讨论一线治疗选择',
              '就新辅助方案周期数、手术时机与术后辅助策略达成一致',
              '讨论转移灶处理顺序：先系统治疗再评估局部治疗'
            ], sk('dp', key))
            : '';
          var followUpPlan = hasRecord && !pendingConsult && !followupMissing ? pick(FOLLOWUP_PLANS, sk('fp', key)) : '';
          var followUpAt = followUpPlan ? addDays(sessionDate, 90) : '';
          var followUpOwner = followUpPlan ? (pick(EXPERTS, sk('fo', key)) + '（随访责任人）') : '';
          var guideline = {
            name: hasRecord && !pendingConsult && !guidelineMissing ? guide.name : '',
            ver: hasRecord && !pendingConsult && !guidelineMissing ? guide.ver : '',
            ref: hasRecord && !pendingConsult && !guidelineMissing ? guide.ref : '',
            /* 方案适用性：结论落到具体治疗方式即为「符合指南方向」，空泛结论不判合规 */
            applicable: hasRecord && !pendingConsult && !vague && !guidelineMissing
          };

          /* ---- 时限（功能点④）：申请 → 会诊完成的小时数，超 48h 即超时。
             2026-12-09 区分两种超时，详情页分别提示：
               超时未完成（overduePending）：还没完成会诊且已超时限 → 需要干预；
               超时完成（overdueDone）      ：已完成但耗时超时限 → 纳入考核。 */
          var elapsedHours = hasRecord && !pendingConsult ? dayDiff(applyDate, sessionDate) * 24 : null;
          /* 待会诊：申请至报告期末的小时数（用于判断是否已超时限） */
          var pendingHours = pendingConsult ? dayDiff(applyDate, PERIOD + '-12-31') * 24 : null;
          var overdueDone = hasRecord && !pendingConsult && elapsedHours != null && elapsedHours > TIMEOUT_H;
          var overduePending = pendingConsult && pendingHours != null && pendingHours > TIMEOUT_H;
          var overdue = overdueDone || overduePending;
          var consultStatus = !hasRecord ? '' : (pendingConsult ? '待会诊' : '已完成');
          var consultElapsed = pendingConsult ? pendingHours : elapsedHours;

          /* 列表口径（2026-12-08 与「六大绩效质控 · 被质控数据」完全对齐）：
             身份证、科室/医生、业务日期都按病例位确定性派生，刷新不变。
             身份种子带 MDT 前缀，避免与六大绩效的同键患者混成同一人。 */
          var ageVal = rndInt(sk('age', key), 36, 80);
          var sexVal = ['C50', 'C53'].indexOf(c.id) >= 0 ? '女' : '男';
          var ps = 'MDT|' + o.id + '|' + c.id + '|' + s;
          var birth = S.birthOf(ps, ageVal);
          var dInfo = S.doctorOf(ps);

          /* ---- MDT 信息表单（2026-12-08 按登记系统 MDT 信息表补全）----
             字段：发起时间 / 主管医生 / 发起科室 / 参会科室 / 参会医生 / 会议地点 /
                   初步诊断 / 诊断依据 / 会诊目的 / 会诊内容 / 会诊结果。
             与上面的质控要素一一对应，详情页按表单顺序展示，便于和 HIS 表单核对。 */
          var meetMissing = hasRecord && rnd01(sk('mmiss', key)) < 0.08;
          var contentMissing = hasRecord && rnd01(sk('cmiss', key)) < 0.07;
          var basisMissing = hasRecord && rnd01(sk('bmiss', key)) < 0.09;
          var resultMissing = hasRecord && !vague && rnd01(sk('rmiss', key)) < 0.06;
          /* 参会医生：每个科室一位专家，同一人只出现一次（专家池只有 8 人） */
          var usedDoc = {};
          var attendDoctors = hasRecord ? depts.slice(0, attendN).map(function (d, di) {
            var nm = pick(EXPERTS, sk('adoc', key, di));
            if (usedDoc[nm]) {
              var alt = EXPERTS.filter(function (x) { return !usedDoc[x]; })[0] || nm;
              nm = alt;
            }
            usedDoc[nm] = 1;
            return nm + '（' + d + '）';
          }) : [];
          var mdtInfo = {
            /* 发起时间：精确到时分秒（表单里是 datetime，不是日期） */
            startedAt: hasRecord ? (applyDate + ' ' + pad(rndInt(sk('sh', key), 8, 11)) + ':' + pad(rndInt(sk('sm', key), 0, 59)) + ':00') : '',
            /* 主管医生：患者的主管医师（与申请医生区分） */
            attendingDoctor: hasRecord ? dInfo.name : '',
            /* 发起科室 = 申请科室 */
            startDept: applyDeptVal,
            /* 参会科室（与 attendDepts 同源） */
            attendDepts: hasRecord ? depts.slice(0, attendN) : [],
            /* 参会医生：专家 + 所属科室 */
            attendDoctors: attendDoctors,
            /* 会议地点 */
            place: hasRecord && !meetMissing ? pick(MEETING_PLACES, sk('mp', key)) : '',
            /* 初步诊断：癌种 + 分期（分期与 rec.stage 同源，不再各算一遍） */
            preliminaryDx: hasRecord ? (c.name + '（' + pick(['IA', 'IB', 'IIA', 'IIB', 'IIIA', 'IIIB', 'IIIC', 'IV'], sk('st', key)) + ' 期）') : '',
            /* 诊断依据 */
            diagBasis: hasRecord && !basisMissing ? pick(DIAG_BASIS, sk('db', key)) : '',
            /* 会诊目的 = 临床问题摘要 */
            purpose: applyReason,
            /* 会诊内容 */
            content: hasRecord && !contentMissing ? pick(CONSULT_CONTENTS, sk('cc', key)) : '',
            /* 会诊结果 = 讨论结论 / 推荐方案 */
            result: hasRecord && !resultMissing ? conclusion : ''
          };

          var rec = {
            key: key,
            id: 'JX' + rndInt(sk('no', key), 100000, 999999),
            mrn: 'MRN' + rndInt(sk('mr', key), 1000000, 9999999),
            ipNo: 'ZY' + rndInt(sk('ip', key), 200000, 299999),
            name: pick(SURNAMES, sk('sn', key)) + pick(GIVEN, sk('gn', key)),
            sex: sexVal,
            age: ageVal,
            birth: birth,
            idNo: S.idNoOf(ps, o.city, birth, sexVal),
            /* 科室 = 实际发起 MDT 的申请科室；医生 = 申请医生（工号同六大绩效规则） */
            dept: applyDeptVal, deptCode: rndInt(sk('adc', key), 801, 2199),
            doctor: dInfo.name, doctorCode: dInfo.code,
            bizDate: S.bizDateOf(ps),
            org: o.id, orgName: o.name, orgCode: o.code, orgShort: o.short,
            city: o.city, cityName: S.cityName(o.city),
            cancer: c.id, cancerName: c.name,
            diagDate: diagDate,
            stage: pick(['IA', 'IB', 'IIA', 'IIB', 'IIIA', 'IIIB', 'IIIC', 'IV'], sk('st', key)),
            /* 入组相关 */
            enteredRuleHit: hit,
            enteredRules: hits.map(function (r) { return r.name; }),
            enteredRuleIds: hits.map(function (r) { return r.id; }),
            /* MDT 申请记录（功能点①：患者ID/申请科室/医生/时间/临床问题摘要/紧急程度） */
            hasRecord: hasRecord,
            mdtNo: hasRecord ? ('MDT' + rndInt(sk('mn', key), 20260000, 20269999)) : '',
            patientId: 'JX' + rndInt(sk('no', key), 100000, 999999),
            applyDate: hasRecord ? applyDate : '',
            applyDept: applyDeptVal,
            applyDeptAuthorized: deptAuthorized,
            applyReason: applyReason,
            urgency: urgency,
            /* MDT 会诊结论（功能点⑨：参与科室/专家/讨论结论/推荐方案/报告ID/生成时间） */
            sessionDate: hasRecord && !pendingConsult ? sessionDate : '',
            host: hasRecord ? pick(EXPERTS, sk('hs', key)) + '（' + pick(['主任医师', '副主任医师'], sk('ht', key)) + '）' : '',
            attendDepts: hasRecord ? depts.slice(0, attendN) : [],
            hasSummary: hasSummary,
            summary: hasSummary ? '主持人意见：经各学科讨论，结合患者分期与体能状态，形成上述一致意见' : '',
            discussionPoints: discussionPoints,
            conclusion: conclusion,
            vague: vague,
            /* 结论必要要素（功能点⑩⑪）：随访计划 + 指南依据 */
            followUpPlan: followUpPlan,
            followUpAt: followUpAt,
            followUpOwner: followUpOwner,
            guideline: guideline,
            /* 时限（功能点④）：申请→会诊完成的耗时，超 48h 为超时。
               待会诊的记录没有完成时间，用「申请至今」算在途耗时。 */
            consultStatus: consultStatus,
            elapsedHours: consultElapsed,
            completedHours: elapsedHours,
            pendingHours: pendingHours,
            overdue: overdue,
            overdueDone: overdueDone,
            overduePending: overduePending,
            timeoutHours: TIMEOUT_H,
            /* 执行 */
            treated: treated,
            treatDate: treated ? treatDate : '',
            actualTreat: treated ? (execMismatch ? pick(TREAT_MODES.filter(function (m) { return m !== conclusion; }), sk('at', key)) : conclusion) : '',
            execMismatch: execMismatch,
            hasChangeNote: hasChangeNote,
            changeNote: hasChangeNote ? '患者拒绝原方案，经再次讨论调整为现方案' : '',
            /* MDT 信息表单（发起时间/主管医生/发起科室/参会科室/参会医生/会议地点/
               初步诊断/诊断依据/会诊目的/会诊内容/会诊结果），详情页按表单顺序展示 */
            mdtInfo: mdtInfo
          };
          /* 申请/结论要素的缺失项（功能点②⑩⑪）：详情页逐条列出并给整改建议。
             2026-12-09 起统一由 REQUIRED 必填项清单生成，保证「字段上打的缺失标记」
             与「要素核查里的缺陷条目」是同一份判定，不会一处说缺一处说齐。 */
          rec.defects = [];
          if (hasRecord) {
            rec.requiredMissing = requiredList(rec);
            var MSG = {
              QUESTION: 'MDT 申请未填写临床问题摘要',
              URGENCY: 'MDT 申请未填写紧急程度',
              DEPT: '申请科室不在允许发起 MDT 的白名单内：' + applyDeptVal,
              BASIS: 'MDT 信息未填写诊断依据',
              PLACE: 'MDT 信息未填写会议地点',
              CONTENT: 'MDT 信息未填写会诊内容',
              POINTS: '会诊结论缺少讨论要点',
              RESULT: '会诊结论未填写会诊结论',
              RECOMMEND: '会诊结论未填写推荐方案',
              GUIDELINE: '会诊结论缺少指南名称/版本/条款依据',
              FOLLOWUP: '会诊结论缺少随访计划'
            };
            rec.requiredMissing.forEach(function (m) {
              rec.defects.push({ code: m.code, field: m.field, msg: MSG[m.code] || ('未填写' + m.field) });
            });
            /* 会诊时限属规则校验，不属必填项，单列。
               两种超时分别措辞：未完成 = 需干预；已完成 = 纳入考核。 */
            if (overduePending) {
              rec.defects.push({ code: 'TIMEOUT_PENDING', field: '会诊时限', msg: '申请已 ' + pendingHours + ' 小时仍未完成会诊，超过 ' + rec.timeoutHours + ' 小时时限，需干预' });
            } else if (overdueDone) {
              rec.defects.push({ code: 'TIMEOUT', field: '会诊时限', msg: '申请至会诊完成耗时 ' + elapsedHours + ' 小时，超过 ' + rec.timeoutHours + ' 小时时限' });
            }
          }
          /* 申请 / 结论缺陷分栏：申请报表只数申请侧，结论分析只数结论侧 */
          rec.applyDefects = rec.defects.filter(function (d) { return defectScope(d.code) === 'application'; });
          rec.conclusionDefects = rec.defects.filter(function (d) { return defectScope(d.code) === 'conclusion'; });
          /* 低质量结论（功能点⑯）：结论空泛，或有结论但缺指南依据。
             只做可核对的质量标记，不等同临床方案合规判定。 */
          rec.lowQuality = hasRecord && !!conclusion && (vague || !guideline.name);
          rec.lowQualityReason = !rec.lowQuality ? ''
            : vague ? '结论过于笼统，未落到具体治疗方案'
            : '推荐方案缺少指南名称/版本/条款依据';
          /* 指南依据核查（功能点⑪）：系统只校验依据是否齐备、方案是否落到
             治疗方式字典；方案临床合理性由责任专家确认，不做自动临床判定。 */
          rec.guidelineCheck = {
            hasGuideline: !!(hasRecord && guideline.name),
            conclusionSpecific: !!(hasRecord && conclusion && !vague),
            status: !hasRecord ? 'na' : (vague ? 'low' : (!guideline.name ? 'missing' : 'ok'))
          };

          rec.judge = judgeRecord(rec);
          rec.v = rec.judge.overall;
          rec.verdictText = V_LABEL[rec.v];
          rec.reason = rec.judge.reason;

          /* ---- 质控闭环留痕（功能点⑥⑧⑬⑭⑫）----
             口径：讨论率只认「有记录 + 有主持人小结」；下面这些是过程留痕，
             供详情页做审计追溯，不参与讨论率分子分母。
             2026-12-08：opinion / owner / deadline 改由 reviewOf() 按实际写入回填，
             这里只放与质控动作无关的静态部分（专家确认 / 修改记录 / 多次会诊）。 */
          var hostName = String(rec.host || '').split('（')[0];
          rec.closure = {
            status: '待质控',
            opinion: null,
            owner: '',
            deadline: '',
            comments: [],
            submissions: [],
            review: null,
            /* ⑬ 责任专家确认（结论明确且要素齐备才有） */
            confirmation: (hasRecord && !vague && guideline.name && followUpPlan) ? {
              actor: hostName,
              at: (rec.sessionDate || '') + ' 16:20:00',
              note: '方案与指南适用性、临床合理性经本专业确认；同意按上述推荐方案执行。',
              consistencyNote: ''
            } : null,
            /* ⑬ 修改记录（约 18% 有版本修订） */
            revisions: [],
            /* ⑫ 同患者多次会诊（约 12% 有第二次，用于一致性评估） */
            second: null
          };
          if (hasRecord && rnd01(sk('rev', key)) < 0.18) {
            rec.closure.revisions.push({
              version: 1,
              at: (rec.sessionDate || '') + ' 10:15:00',
              actor: hostName,
              field: '会诊结果',
              before: pick(TREAT_MODES.filter(function (m) { return m !== conclusion; }), sk('oldc', key)),
              after: conclusion,
              reason: '结合病理与分子检测结果，调整推荐方案'
            });
            if (rec.closure.confirmation) rec.closure.confirmation.consistencyNote = '本次修订基于新增病理证据，与上一版本结论方向一致，非矛盾建议。';
          }
          /* 同患者第二次会诊：待会诊的记录还没开过会，不存在第二次，跳过 */
          if (hasRecord && !pendingConsult && rnd01(sk('sec', key)) < 0.12) {
            var secChanged = rnd01(sk('secchg', key)) < 0.45;
            rec.closure.second = {
              mdtNo: 'MDT' + rndInt(sk('mn2', key), 20260000, 20269999),
              date: addDays(rec.sessionDate, rndInt(sk('secg', key), 10, 45)),
              conclusion: secChanged ? pick(TREAT_MODES.filter(function (m) { return m !== conclusion; }), sk('secc', key)) : conclusion,
              changed: secChanged
            };
          }
          out.push(rec);
        }
      });
    });
    return out;
  }

  function pool() {
    /* 缓存键必须带报告期：setPeriod 已作废 POOL，这里是第二道保险 */
    var k = PERIOD + '|' + S.ORGS.length + 'x' + S.CANCERS.length;
    if (!POOL || POOL_KEY !== k) { POOL = buildPool(); POOL_KEY = k; }
    return POOL;
  }

  /* ==================== 6b. 分母归属（唯一判定口径） ====================
   * 谁进哪个质控点的分母，全模块只认这三个函数，避免列表 / 页签计数 / 指标 /
   * 交叉表各写一套条件导致数字对不上。
   *   inP1: 命中入组规则                     → 应该讨论
   *   inP2: inP1 且完成有效讨论（含主持人小结） → 可以评价结论质量
   *   inP3: inP2 且结论明确且已到治疗阶段      → 可以评价执行
   * 未命中入组规则却自选了 MDT 的病例（"多做"），不进任何分母。 */
  function inP1(r) { return !!r.enteredRuleHit; }
  function inP2(r) { return inP1(r) && r.judge.entered.v === V.OK; }
  function inP3(r) { return inP2(r) && r.judge.conclusion.v === V.OK && !!r.treated; }

  /* ==================== 7. 查询 API ==================== */
  function matchScope(r, opt) {
    opt = opt || {};
    if (opt.city && r.city !== opt.city) return false;
    if (opt.county && r.county !== opt.county) return false;
    if (opt.orgIds && opt.orgIds.length && opt.orgIds.indexOf(r.org) < 0) return false;
    if (opt.cancerIds && opt.cancerIds.length && opt.cancerIds.indexOf(r.cancer) < 0) return false;
    return true;
  }

  /* 单指标（对外两个）：value + 分子分母 + 达标判定。
     pass 走参考线 ref（本模块无国家专项指标，ref 是院内参考值，
     界面只给「达标 / 未达标」结论，不展示参考线来源）。 */
  function indAgg(indId, orgIds, cancerIds) {
    var m = metrics({ orgIds: orgIds || null, cancerIds: cancerIds || null });
    var d = m[pointOf(indId)];
    var meta = indOf(pointOf(indId));
    return {
      ind: indId, num: d.num, den: d.den, value: d.value,
      period: PERIOD,
      pass: d.value != null && !!meta && d.value >= meta.ref
    };
  }

  /* 指标计算：按质控点分别算分子分母。分母归属见 6b。 */
  function metrics(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });

    /* P1 讨论率 */
    var p1den = rows.filter(inP1);
    var p1num = p1den.filter(function (r) { return r.judge.entered.v === V.OK; });

    /* P2 结论明确率 */
    var p2den = rows.filter(inP2);
    var p2num = p2den.filter(function (r) { return r.judge.conclusion.v === V.OK; });

    /* P3 执行率：分母 = 已讨论 + 结论明确 + 已到治疗阶段；分子 = 治疗一致 */
    var p3den = p2num.filter(function (r) { return r.treated; });
    var p3num = p3den.filter(function (r) { return r.judge.executed.v === V.OK; });

    function rate(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : null; }

    return {
      P1: { num: p1num.length, den: p1den.length, value: rate(p1num.length, p1den.length) },
      P2: { num: p2num.length, den: p2den.length, value: rate(p2num.length, p2den.length) },
      P3: { num: p3num.length, den: p3den.length, value: rate(p3num.length, p3den.length) },
      total: rows.length
    };
  }

  /* 列表：按质控点或判定态筛选，带分页 */
  function cases(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    if (opt.point) {
      var pk = { P1: 'entered', P2: 'conclusion', P3: 'executed' }[opt.point];
      if (pk) {
        /* 只看该质控点真正进分母的病例（口径见 6b，与指标计算同一套判定） */
        var inDen = { P1: inP1, P2: inP2, P3: inP3 }[opt.point];
        if (inDen) rows = rows.filter(inDen);
        if (opt.verdict && opt.verdict !== 'ALL') rows = rows.filter(function (r) { return r.judge[pk].v === opt.verdict; });
      }
    } else if (opt.verdict && opt.verdict !== 'ALL') {
      rows = rows.filter(function (r) { return r.v === opt.verdict; });
    }
    /* 只看应讨论未讨论（最高优先级的问题清单） */
    if (opt.missingOnly) rows = rows.filter(function (r) { return r.judge.entered.v === V.MISS; });
    /* 排序：异常优先，其次诊断日期倒序 */
    rows = rows.slice().sort(function (a, b) {
      var av = a.v === V.OK ? 1 : 0, bv = b.v === V.OK ? 1 : 0;
      if (av !== bv) return av - bv;
      return a.diagDate < b.diagDate ? 1 : -1;
    });
    var total = rows.length;
    var page = opt.page || 1, per = opt.per || 20;
    var start = (page - 1) * per;
    return { rows: rows.slice(start, start + per), total: total, page: page, per: per, all: rows };
  }

  /* 各判定态计数（页签用） */
  function verdictCounts(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    var point = opt.point || 'overall';
    var pk = { P1: 'entered', P2: 'conclusion', P3: 'executed' }[point];
    var inDen2 = { P1: inP1, P2: inP2, P3: inP3 }[point];
    if (inDen2) rows = rows.filter(inDen2);
    var m = { ALL: rows.length, ok: 0, bad: 0, miss: 0, abn: 0 };
    rows.forEach(function (r) {
      var v = pk ? r.judge[pk].v : r.v;
      m[v] = (m[v] || 0) + 1;
    });
    return m;
  }

  /* ==================== 明细合并清单（2026-12-08 对齐六大绩效） ====================
   * 六大绩效的「被质控数据」是跨指标合并台账，明细页因此与它同列同口径
   * （居民/身份证、指标/编码、科室/医生、业务日期）。
   *
   * 2026-12-08 只保留讨论率一个对外指标后，明细清单只出行 MDT-01（取 P1 判定）：
   * 不进该指标分母的病例不出行（与指标分子分母严格同源，不另立条件）。
   */
  var MIX_INDS = ['MDT-01'];
  function indCodeOf(indId) { return indId; }
  /* 列表「质控状态」三值口径：
       通过   = 复核通过；
       需整改 = 自动检查或审核意见认定有缺陷、待责任人补正（reviewOf().status === '需整改'）；
       不通过 = 其余（待质控 / 待复核）。
     与详情页「质控处置」的 QC_STATUS 四态同源（reviewOf），不另立一套判定。 */
  function qcStateOf(r) {
    var st = reviewOf(r).status;
    if (st === '通过') return '通过';
    if (st === '需整改') return '需整改';
    return '不通过';
  }
  function mixMatch(r, indId, kw) {
    kw = String(kw || '').trim();
    if (!kw) return true;
    var meta = indOf(indId) || {};
    var hay = [
      r.name, r.id, r.mrn, r.ipNo,
      r.orgName, r.orgShort, r.orgCode,
      r.cancerName, r.dept, r.deptCode, r.doctor, r.doctorCode,
      meta.name, meta.short, indId
    ].join(' ');
    if (hay.indexOf(kw) >= 0) return true;
    var id = String(r.idNo || '');
    return id.indexOf(kw) >= 0 || S.maskIdNo(id).indexOf(kw) >= 0;
  }
  function mixCases(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    var out = [];
    rows.forEach(function (r) {
      if (inP1(r)) out.push({ r: r, ind: 'MDT-01', point: 'P1', v: r.judge.entered.v, reason: r.judge.entered.reason, qc: qcStateOf(r) });
    });
    /* 业务日期倒序；同日按诊断日期倒序，再按键稳定排序，保证翻页不跳行 */
    out.sort(function (a, b) {
      if (a.r.bizDate !== b.r.bizDate) return a.r.bizDate < b.r.bizDate ? 1 : -1;
      if (a.r.diagDate !== b.r.diagDate) return a.r.diagDate < b.r.diagDate ? 1 : -1;
      return a.r.key < b.r.key ? 1 : -1;
    });
    var counts = { ALL: out.length, ok: 0, bad: 0, miss: 0, abn: 0 };
    out.forEach(function (e) { counts[e.v] = (counts[e.v] || 0) + 1; });
    /* 质控状态计数：通过 / 需整改 / 其他（待质控、待复核）。
       需整改单列，是质控员最常筛的处置队列（2026-12-09 按需求加）。 */
    var qcCounts = { ALL: out.length, pass: 0, rectify: 0, fail: 0 };
    out.forEach(function (e) {
      if (e.qc === '通过') qcCounts.pass++;
      else if (e.qc === '需整改') qcCounts.rectify++;
      else qcCounts.fail++;
    });
    var want = opt.verdict || 'ALL';
    var wantQc = opt.qc || 'ALL';
    var wantTo = opt.timeout || 'ALL';
    var list = out;
    if (want !== 'ALL' || wantQc !== 'ALL' || wantTo !== 'ALL' || opt.keyword || opt.ind) {
      list = out.filter(function (e) {
        if (opt.ind && e.ind !== opt.ind) return false;
        if (want !== 'ALL' && e.v !== want) return false;
        if (wantQc !== 'ALL' && e.qc !== ({ pass: '通过', rectify: '需整改', fail: '不通过' }[wantQc] || '')) return false;
        /* 是否超时：yes 超时（含在途未完成与已完成）/ no 未超时 */
        if (wantTo === 'yes' && !e.r.overdue) return false;
        if (wantTo === 'no' && e.r.overdue) return false;
        if (opt.keyword && !mixMatch(e.r, e.ind, opt.keyword)) return false;
        return true;
      });
    }
    var limit = opt.limit || 20;
    var offset = Math.max(0, opt.offset || 0);
    var n = Math.min(limit, Math.max(0, list.length - offset));
    var page = [];
    for (var i = 0; i < n; i++) page.push(list[offset + i]);
    return { rows: page, total: list.length, offset: offset, limit: limit, counts: counts, qcCounts: qcCounts };
  }

  /* 按维度汇总（癌种 / 机构 / 设区市），三个质控点各一组率 */
  function byDim(dim, opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    var groups = {};
    rows.forEach(function (r) {
      var k, label;
      if (dim === 'cancer') { k = r.cancer; label = r.cancerName; }
      else if (dim === 'org') { k = r.org; label = r.orgName; }
      else { k = r.city; label = r.cityName; }
      if (!groups[k]) groups[k] = { key: k, label: label, rows: [] };
      groups[k].rows.push(r);
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k], rs = g.rows;
      var p1den = rs.filter(inP1);
      var p1num = p1den.filter(function (r) { return r.judge.entered.v === V.OK; });
      var p2den = rs.filter(inP2);
      var p2num = p2den.filter(function (r) { return r.judge.conclusion.v === V.OK; });
      var p3den = rs.filter(inP3);
      var p3num = p3den.filter(function (r) { return r.judge.executed.v === V.OK; });
      function rate(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : null; }
      return {
        key: g.key, label: g.label,
        p1: { num: p1num.length, den: p1den.length, value: rate(p1num.length, p1den.length) },
        p2: { num: p2num.length, den: p2den.length, value: rate(p2num.length, p2den.length) },
        p3: { num: p3num.length, den: p3den.length, value: rate(p3num.length, p3den.length) },
        missing: p1den.filter(function (r) { return r.judge.entered.v === V.MISS; }).length,
        total: rs.length
      };
    });
  }

  /* 单个病例（详情页用） */
  function byKey(key) {
    var all = pool();
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return withReview(all[i]);
    return null;
  }

  /* ==================== 交叉汇总（行维度 × 列维度） ====================
   * 一张表看两维交叉：例如 行=设区市、列=癌种，格子是该组合下的三个率之一。
   * 行/列单元格各自只限定自己那一维，其余条件由 opt 传入的范围约束。
   * 维度支持：city 设区市 / org 医疗机构 / cancer 癌种 / none（不拆分）。 */
  var DIM_VALUES = {
    city: function () {
      return S.CITIES.map(function (c) { return { key: c.code, label: c.name, scope: { city: c.code } }; });
    },
    org: function (opt) {
      return S.ORGS.filter(function (o) {
        if (opt && opt.city && o.city !== opt.city) return false;
        if (opt && opt.county && o.county !== opt.county) return false;
        return true;
      }).map(function (o) {
        return { key: o.id, label: o.name, sub: o.county || o.level, scope: { org: o.id } };
      });
    },
    cancer: function () {
      /* 只列真正有 MDT 数据的癌种（入组规则覆盖的） */
      var has = {};
      pool().forEach(function (r) { has[r.cancer] = 1; });
      return S.CANCERS.filter(function (c) { return has[c.id]; }).map(function (c) {
        return { key: c.id, label: c.name, sub: c.icd, scope: { cancer: c.id } };
      });
    }
  };

  function axisOf(dim, opt) {
    if (!dim || dim === 'none') return [{ key: '__all__', label: '全部', scope: {} }];
    var fn = DIM_VALUES[dim];
    return fn ? fn(opt) : [];
  }

  /* 求交：两个轴单元 + 外部范围。空交集必须返回 ['__none__']，否则 agg 会当"不限" */
  function both(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    var out = a.filter(function (x) { return b.indexOf(x) >= 0; });
    return out.length ? out : ['__none__'];
  }

  /* 某维度值 → orgIds / cancerIds 过滤条件 */
  function scopeFilters(scope) {
    scope = scope || {};
    var ofs = null, cfs = null;
    if (scope.org) ofs = [scope.org];
    else if (scope.city) {
      ofs = S.ORGS.filter(function (o) { return o.city === scope.city; }).map(function (o) { return o.id; });
      if (!ofs.length) ofs = ['__none__'];
    }
    if (scope.cancer) cfs = [scope.cancer];
    return { ofs: ofs, cfs: cfs };
  }

  /* 单个交叉格：三个质控点各自分子分母 */
  function crossCell(rowScope, colScope, opt) {
    opt = opt || {};
    var r = scopeFilters(rowScope), c = scopeFilters(colScope);
    var ofs = both(both(r.ofs, c.ofs), opt.orgIds || null);
    var cfs = both(both(r.cfs, c.cfs), opt.cancerIds || null);
    return metrics({ orgIds: ofs, cancerIds: cfs });
  }

  /* 交叉表整表：返回行标签、列标签、单元格矩阵 + 行列合计 */
  function crossTable(rowDim, colDim, opt) {
    opt = opt || {};
    /* opt.city 是"设区市范围"，要换算成机构集合，否则 grand / 合计仍按全省算 */
    var scopeOrg = opt.orgIds || null;
    if (!scopeOrg && opt.city) {
      scopeOrg = S.ORGS.filter(function (o) {
        return o.city === opt.city && (!opt.county || o.county === opt.county);
      }).map(function (o) { return o.id; });
      if (!scopeOrg.length) scopeOrg = ['__none__'];
    }
    var base = { orgIds: scopeOrg, cancerIds: opt.cancerIds || null };

    var rows = axisOf(rowDim, opt);
    var cols = axisOf(colDim, opt);
    var body = rows.map(function (r) {
      return {
        key: r.key, label: r.label, sub: r.sub,
        cells: cols.map(function (c) { return crossCell(r.scope, c.scope, base); }),
        total: crossCell(r.scope, {}, base)
      };
    });
    var colTotals = cols.map(function (c) { return crossCell({}, c.scope, base); });
    var grand = metrics(base);
    return {
      rowDim: rowDim, colDim: colDim,
      rows: rows, cols: cols, body: body, colTotals: colTotals, grand: grand
    };
  }

  /* 入组规则按癌种分组（规则配置页展示用） */
  function enterRulesByCancer() {
    var m = {};
    ENTER_RULES.forEach(function (r) {
      var k = r.cancer;
      if (!m[k]) m[k] = [];
      m[k].push(r);
    });
    return m;
  }

  /* 同比：上一报告期同口径。无基期返回 null（不编数）。 */
  function yoy(indId, orgIds, cancerIds) {
    var cur = indAgg(indId, orgIds, cancerIds).value;
    var prev = forYear((+PERIOD) - 1, function () { return indAgg(indId, orgIds, cancerIds).value; });
    if (cur == null || prev == null) return null;
    return Math.round((cur - prev) * 10) / 10;
  }

  /* 病例级整改：与六大绩效同一台账（qcSpine.problems / addCaseProblems）。
     本模块病例不在 qcSpine 的病例池里，因此不复用 addCaseProblems（它按
     指标+病例键查 qcSpine），改走通用的 addProblemItem —— 同一存储、
     同一幂等键、同一状态流转，「整改问题」页无需区分来源。 */
  var FIX_STORE = [];
  function addProblemItem(item) {
    var idem = item.idemKey;
    for (var i = 0; i < FIX_STORE.length; i++) {
      if (FIX_STORE[i].idemKey === idem) {
        return { created: 0, existed: 1, code: FIX_STORE[i].code, total: FIX_STORE.length };
      }
    }
    var now = new Date();
    var at = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' +
      pad(now.getHours()) + ':' + pad(now.getMinutes());
    var it = {
      idemKey: idem,
      code: 'RMD' + (900000 + FIX_STORE.length + 1),
      layer: 'L1', module: 'MDT质控 · 病例整改',
      type: item.type, obj: item.obj, objId: item.objId,
      org: item.org, orgName: item.orgName, city: item.city, cityName: item.cityName,
      cancer: item.cancer, cancerName: item.cancerName,
      desc: item.desc, rule: item.rule,
      count: 1, foundDate: at.slice(0, 10), dueDate: addDays(at.slice(0, 10), 14),
      status: '待处理',
      statusLog: [{ at: at, actor: '质控人员（演示账号）', action: '纳入整改：由 MDT 病例明细创建病例级问题' }],
      severity: '预警', source: 'case',
      caseKey: item.caseKey, patient: item.patient, mrn: item.mrn, ipNo: item.ipNo
    };
    FIX_STORE.push(it);
    if (window.qcSpine && window.qcSpine.registerExternalProblems) {
      window.qcSpine.registerExternalProblems(FIX_STORE);
    }
    return { created: 1, existed: 0, code: it.code, total: FIX_STORE.length };
  }
  /* 「纳入整改」：判定为非 ok 的病例才入账；同一病例只建一条（幂等）。 */
  function remediate(caseKey) {
    var r = byKey(caseKey);
    if (!r) return { created: 0, existed: 0, total: FIX_STORE.length, error: '未找到该病例' };
    if (r.v === 'ok') return { created: 0, existed: 0, total: FIX_STORE.length, error: '该病例判定为符合，无需整改' };
    var top = judgeTop(r);
    return addProblemItem({
      idemKey: 'FIX|' + r.key,
      type: r.verdictText,
      obj: top.metric, objId: top.id,
      org: r.org, orgName: r.orgName, city: r.city, cityName: r.cityName,
      cancer: r.cancer, cancerName: r.cancerName,
      desc: r.reason || '质控判定不符合',
      rule: top.rule,
      caseKey: r.key, patient: r.name, mrn: r.mrn, ipNo: r.ipNo
    });
  }
  /* 该病例最严重的那个质控点（整改条目挂到它名下） */
  function judgeTop(r) {
    var j = r.judge || {};
    var order = [POINTS[0], POINTS[1], POINTS[2]].filter(function (pt) {
      var v = j[pt.key];
      return v && (v.v === V.MISS || v.v === V.BAD || v.v === V.ABN);
    });
    return order.length ? order[0] : POINTS[0];
  }

  /* ==================== 8. 病例级质控留痕（功能点⑥⑧落地）====================
   * 之前 closure.opinion / owner / deadline 是造数据时写死的"演示值"：
   * 界面能看、点不动。现在改成真实可写台账 —— 质控员在病例详情里提交审核意见、
   * 指派责任人与期限，写进同一个池子，列表/待办/报表/导出全部读它。
   *
   * 存储：localStorage（键 jx.mdt.review.v1），按病例 key 存增量；
   * 合并进 byKey()/pool() 的返回记录，字段与原 closure 完全同名，
   * 所以渲染层、整改台账、导出都不用改口径。
   *
   * 状态机（与「整改问题」台账同一套词，不新增第五态）：
   *   待质控 → 需整改（提交意见并要求整改 / 判定非符合自动）→ 待复核（责任人补录）
   *   → 通过（质控员复核通过）/ 需整改（退回）
   * 判定为符合的病例默认「待质控」，质控员可直接复核通过。 */
  var REVIEW_KEY = 'jx.mdt.review.v1';
  var REVIEW = null;            /* key → { status, opinion, owner, deadline, ... } */
  var REVIEW_ERR = '';
  var QC_STATUS = ['待质控', '需整改', '待复核', '通过'];

  function reviewStore() {
    if (REVIEW) return REVIEW;
    REVIEW = {};
    try {
      var raw = window.localStorage.getItem(REVIEW_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') REVIEW = o;
      }
      REVIEW_ERR = '';
    } catch (e) {
      REVIEW_ERR = '读取质控留痕失败：' + e.message;
      REVIEW = {};
    }
    return REVIEW;
  }
  function reviewSave() {
    try {
      window.localStorage.setItem(REVIEW_KEY, JSON.stringify(REVIEW));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: '质控留痕保存失败：' + e.message };
    }
  }
  function nowText() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function actorName(p) {
    var n = p && (p.actor || p.name);
    n = String(n == null ? '' : n).trim();
    return n || '质控人员';
  }
  function addDaysText(dateText, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateText || ''));
    var d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
    d.setDate(d.getDate() + (Number(n) || 0));
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* 病例的质控留痕：没写过就按判定给默认态，不编造人工意见 */
  function reviewOf(r) {
    var saved = reviewStore()[r.key];
    if (saved) return saved;
    var bad = r.v !== V.OK;
    return {
      status: bad ? '需整改' : '待质控',
      /* 自动判定出的缺陷不是"人工意见"，opinion 留空，界面上区分开 */
      opinion: null,
      opinionTarget: '',
      owner: bad ? (r.doctor || '') : '',
      deadline: bad ? addDaysText(r.sessionDate || r.applyDate || r.bizDate, 3) : '',
      comments: [],
      submissions: [],
      review: null,
      confirmation: null,
      auto: true
    };
  }
  function withReview(r) {
    if (!r) return r;
    var rv = reviewOf(r);
    r.closure = r.closure || {};
    r.closure.status = rv.status;
    r.closure.opinion = rv.opinion;
    r.closure.opinionTarget = rv.opinionTarget || '';
    r.closure.owner = rv.owner || '';
    r.closure.deadline = rv.deadline || '';
    r.closure.comments = rv.comments || [];
    r.closure.submissions = rv.submissions || [];
    r.closure.review = rv.review || null;
    /* 专家确认：人工新确认优先；没有则保留数据层的历史确认（演示留痕） */
    r.closure.confirmation = rv.confirmation || r.closure.confirmation || null;
    /* 低质量：人工标记（质控员勾选）与自动判定合并成一个读取口径。
       注意 autoLowQuality 保存「自动判定原值」——否则 withReview 每次把合并结果写回
       r.lowQuality，撤销人工标记时就永远撤不掉（旧值已被污染）。 */
    if (r.autoLowQuality === undefined) r.autoLowQuality = !!r.lowQuality;
    r.closure.lowQualityMark = !!rv.lowQualityMark;
    r.closure.lowQualityActor = rv.lowQualityActor || '';
    r.closure.lowQualityAt = rv.lowQualityAt || '';
    r.closure.autoLowQuality = r.autoLowQuality;
    r.lowQuality = !!(rv.lowQualityMark || r.autoLowQuality);
    return r;
  }
  function emptyReview(r) {
    var rv = reviewOf(r);
    return {
      status: rv.status,
      opinion: rv.opinion ? { actor: rv.opinion.actor, at: rv.opinion.at, note: rv.opinion.note, target: rv.opinion.target || 'application' } : null,
      opinionTarget: rv.opinionTarget || '',
      owner: rv.owner || '', deadline: rv.deadline || '',
      comments: (rv.comments || []).slice(),
      submissions: (rv.submissions || []).slice(),
      review: rv.review || null,
      confirmation: rv.confirmation || null,
      auto: !!rv.auto
    };
  }

  /* ⑥ 提交质控审核意见。needsRectification=true 时同时置「需整改」并要求指派责任人。 */
  function submitOpinion(caseKey, p) {
    var r = byKey(caseKey);
    if (!r) return { ok: false, error: '未找到该病例' };
    var note = String((p && p.note) || '').trim();
    if (!note) return { ok: false, error: '请填写质控审核意见' };
    var who = actorName(p), at = nowText();
    var target = (p && p.target === 'conclusion') ? 'conclusion' : 'application';
    var rv = emptyReview(r);
    rv.opinion = { actor: who, at: at, note: note, target: target };
    rv.opinionTarget = target;
    rv.comments.push({ actor: who, role: '质控员', at: at, note: (target === 'conclusion' ? '结论修正意见：' : '') + note });
    rv.auto = false;
    /* 低质量结论标记：质控员在提交意见时手工勾选，与自动判定（lowQuality）分开记账，
       自动判定随数据变化，人工标记一旦落下就保留，直到再次提交时取消勾选。 */
    if (p && Object.prototype.hasOwnProperty.call(p, 'lowQuality')) {
      rv.lowQualityMark = !!p.lowQuality;
      rv.lowQualityActor = rv.lowQualityMark ? who : '';
      rv.lowQualityAt = rv.lowQualityMark ? at : '';
    }
    if (p && p.needsRectification) {
      rv.status = '需整改';
      var owner = String(p.owner || '').trim() || rv.owner || r.doctor || '';
      if (!owner) return { ok: false, error: '标记需整改时必须指派责任人' };
      rv.owner = owner;
      rv.deadline = String(p.deadline || '').trim() || rv.deadline || addDaysText(at, 3);
    }
    if (r.v !== V.OK && rv.status === '待质控') rv.status = '需整改';
    reviewStore()[caseKey] = rv;
    var sv = reviewSave();
    if (!sv.ok) { delete reviewStore()[caseKey]; return sv; }
    withReview(r);
    return { ok: true, status: rv.status, opinion: rv.opinion, owner: rv.owner, deadline: rv.deadline, lowQualityMark: !!rv.lowQualityMark };
  }
  /* 人工低质量标记的读取口径：人工标记 ∪ 自动判定 */
  function isLowQuality(r) {
    var rv = reviewOf(r);
    return !!(rv.lowQualityMark || r.lowQuality);
  }

  /* 会诊专家名单（去掉科室后缀；主持人也计入）。 */
  function expertNames(r) {
    var list = ((r.mdtInfo && r.mdtInfo.attendDoctors) || []).map(function (x) {
      return String(x).split('（')[0].trim();
    });
    var host = String(r.host || '').split('（')[0].trim();
    if (host && list.indexOf(host) < 0) list.unshift(host);
    return list.filter(function (x, i, xs) { return x && xs.indexOf(x) === i; });
  }

  /* ⑭ 结论质控修正意见 / 方案合理性提交责任专家确认。
     系统只记「谁、何时、依据什么确认」，不代替专家做临床判断。 */
  function confirmExpert(caseKey, p) {
    var r = byKey(caseKey);
    if (!r) return { ok: false, error: '未找到该病例' };
    if (!r.hasRecord || !r.conclusion) return { ok: false, error: '该病例没有可确认的会诊结论' };
    var expert = String((p && p.expert) || '').trim();
    if (!expert) return { ok: false, error: '请选择本次会诊的责任专家' };
    var names = expertNames(r);
    if (!names.length) return { ok: false, error: '缺少参会专家名单，无法确认' };
    if (names.indexOf(expert) < 0) return { ok: false, error: '确认人必须在本次会诊专家名单内' };
    var note = String((p && p.note) || '').trim();
    if (!note) return { ok: false, error: '请填写方案、指南适用性与临床合理性判断' };
    var consistencyNote = String((p && p.consistencyNote) || '').trim();
    var sec = r.closure && r.closure.second;
    if (sec && sec.changed && !consistencyNote) return { ok: false, error: '两次会诊方案存在差异，请填写一致性判断及差异理由' };
    var rv = emptyReview(r), at = nowText();
    rv.confirmation = { actor: expert, at: at, note: note, consistencyNote: consistencyNote };
    rv.comments.push({ actor: expert, role: '责任专家', at: at, note: '方案确认：' + note + (consistencyNote ? '；一致性：' + consistencyNote : '') });
    rv.auto = false;
    reviewStore()[caseKey] = rv;
    var sv = reviewSave();
    if (!sv.ok) { delete reviewStore()[caseKey]; return sv; }
    withReview(r);
    return { ok: true, confirmation: rv.confirmation };
  }

  /* ⑧ 指派 / 调整责任人及整改期限（需整改或待复核的记录都可改） */
  function assignOwner(caseKey, p) {
    var r = byKey(caseKey);
    if (!r) return { ok: false, error: '未找到该病例' };
    var rv = emptyReview(r);
    if (rv.status === '通过') return { ok: false, error: '已复核通过的记录不能直接改责任人，请先退回整改' };
    var owner = String((p && p.owner) || '').trim();
    if (!owner) return { ok: false, error: '请填写责任人姓名' };
    var deadline = String((p && p.deadline) || '').trim();
    if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return { ok: false, error: '整改期限格式为 YYYY-MM-DD' };
    rv.owner = owner;
    rv.deadline = deadline || rv.deadline || addDaysText(nowText(), 3);
    if (rv.status === '待质控') rv.status = '需整改';
    rv.auto = false;
    rv.comments.push({ actor: actorName(p), role: '质控员', at: nowText(), note: '指派责任人：' + owner + '，期限 ' + rv.deadline });
    reviewStore()[caseKey] = rv;
    var sv = reviewSave();
    if (!sv.ok) { delete reviewStore()[caseKey]; return sv; }
    withReview(r);
    return { ok: true, status: rv.status, owner: rv.owner, deadline: rv.deadline };
  }

  /* 责任人补录整改说明与证据 → 待复核 */
  function submitRectification(caseKey, p) {
    var r = byKey(caseKey);
    if (!r) return { ok: false, error: '未找到该病例' };
    var rv = emptyReview(r);
    if (rv.status !== '需整改') return { ok: false, error: '只有「需整改」的记录可以提交整改复核' };
    var evidence = String((p && p.evidence) || '').trim();
    if (!evidence) return { ok: false, error: '请填写整改说明与可核对证据' };
    rv.submissions.push({ actor: actorName(p), role: '责任人', at: nowText(), evidence: evidence });
    rv.status = '待复核';
    rv.auto = false;
    reviewStore()[caseKey] = rv;
    var sv = reviewSave();
    if (!sv.ok) { delete reviewStore()[caseKey]; return sv; }
    withReview(r);
    return { ok: true, status: rv.status };
  }

  /* 质控员复核：通过 / 退回。退回必须写原因并回到「需整改」。 */
  function reviewCase(caseKey, p) {
    var r = byKey(caseKey);
    if (!r) return { ok: false, error: '未找到该病例' };
    var rv = emptyReview(r);
    if (rv.status !== '待复核') return { ok: false, error: '只有「待复核」的记录可以复核，请先让责任人提交整改' };
    var decision = (p && p.decision) === '退回' ? '退回' : '通过';
    var note = String((p && p.note) || '').trim();
    if (!note) return { ok: false, error: decision === '通过' ? '请填写复核通过依据' : '请填写退回原因与整改要求' };
    /* ⑪⑭ 结论闭环：有结论的病例必须先由本例专家确认方案与指南适用性。
       没有结论的病例不设此门（无法确认，按缺陷整改）。 */
    if (decision === '通过' && r.conclusion && !(rv.confirmation || (r.closure && r.closure.confirmation))) {
      return { ok: false, error: '结论尚未经责任专家确认，请先提交责任专家确认后再复核通过' };
    }
    var who = actorName(p);
    rv.review = { actor: who, at: nowText(), decision: decision, note: note };
    rv.comments.push({ actor: who, role: '质控员', at: nowText(), note: '复核' + decision + '：' + note });
    rv.status = decision === '通过' ? '通过' : '需整改';
    if (decision === '退回' && !rv.owner) rv.owner = r.doctor || '';
    rv.auto = false;
    reviewStore()[caseKey] = rv;
    var sv = reviewSave();
    if (!sv.ok) { delete reviewStore()[caseKey]; return sv; }
    withReview(r);
    return { ok: true, status: rv.status, review: rv.review };
  }

  /* ④ 超时预警清单：超过时限仍未完成会诊的申请（在途，需要干预）。
     已完成的超时不再进预警清单 —— 那是「超时完成」，属考核口径，见 overdueDoneList。 */
  function overdueList(opt) {
    opt = opt || {};
    return pool().filter(function (r) { return matchScope(r, opt) && r.overduePending; });
  }
  /* 超时完成清单：已完成但耗时超时限，用于考核与原因追溯 */
  function overdueDoneList(opt) {
    opt = opt || {};
    return pool().filter(function (r) { return matchScope(r, opt) && r.overdueDone; });
  }

  /* ② 质控待办队列：按质控状态分组，用同一批病例（不再有第二套数据） */
  function reviewQueues(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    var q = { '待质控': [], '需整改': [], '待复核': [], '通过': [], '超时预警': [] };
    rows.forEach(function (r) {
      withReview(r);
      q[r.closure.status].push(r);
      if (r.overduePending) q['超时预警'].push(r);
    });
    return q;
  }

  /* ⑦ 报表统计：通过率 / 超时率 / 问题类型分布（按当前筛选范围，同一批病例） */
  function reviewStats(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt); });
    var st = { '待质控': 0, '需整改': 0, '待复核': 0, '通过': 0 };
    var applied = 0, late = 0, types = {}, manual = 0;
    rows.forEach(function (r) {
      withReview(r);
      st[r.closure.status] = (st[r.closure.status] || 0) + 1;
      if (r.hasRecord) {
        applied++;
        if (r.overdue) late++;
      }
      (r.defects || []).forEach(function (d) { types[d.field] = (types[d.field] || 0) + 1; });
      if (r.closure.opinion) manual++;
    });
    function rate(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : null; }
    return {
      total: rows.length,
      status: st,
      passRate: { num: st['通过'], den: rows.length, value: rate(st['通过'], rows.length) },
      timeoutRate: { num: late, den: applied, value: rate(late, applied) },
      overdue: late,
      applied: applied,
      withOpinion: manual,
      problemTypes: Object.keys(types).map(function (k) { return { field: k, count: types[k] }; })
        .sort(function (a, b) { return b.count - a.count; })
    };
  }

  function rateOf(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : null; }

  /* ②③④⑦ 申请质控统计：完整性 / 科室授权 / 超时 / 复核通过率 / 问题分布 */
  function applicationStats(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt) && r.hasRecord; });
    var st = { '待质控': 0, '需整改': 0, '待复核': 0, '通过': 0 };
    var complete = 0, authorized = 0, overdue = 0, passed = 0, types = {};
    rows.forEach(function (r) {
      withReview(r);
      var c = r.closure || {};
      st[c.status] = (st[c.status] || 0) + 1;
      /* 完整性只看必填项（临床问题摘要、紧急程度）；科室权限与超时分别统计 */
      var missing = (r.applyDefects || []).filter(function (d) { return d.code === 'QUESTION' || d.code === 'URGENCY'; });
      if (!missing.length) complete++;
      if (r.applyDeptAuthorized) authorized++;
      if (r.overdue) overdue++;
      if (c.status === '通过') passed++;
      (r.applyDefects || []).forEach(function (d) { types[d.field] = (types[d.field] || 0) + 1; });
    });
    return {
      total: rows.length, status: st,
      completeRate: { num: complete, den: rows.length, value: rateOf(complete, rows.length) },
      authorizedRate: { num: authorized, den: rows.length, value: rateOf(authorized, rows.length) },
      timeoutRate: { num: overdue, den: rows.length, value: rateOf(overdue, rows.length) },
      passRate: { num: passed, den: rows.length, value: rateOf(passed, rows.length) },
      problemTypes: Object.keys(types).map(function (k) { return { field: k, count: types[k] }; })
        .sort(function (a, b) { return b.count - a.count; })
    };
  }

  /* ⑮ 结论质控分析：指南依据 / 方案合规（专家确认）/ 专家参与度 / 修改频率 / 低质量 */
  function conclusionStats(opt) {
    opt = opt || {};
    var rows = pool().filter(function (r) { return matchScope(r, opt) && r.hasRecord && !!r.conclusion; });
    var st = { '待质控': 0, '需整改': 0, '待复核': 0, '通过': 0 };
    var confirmed = 0, guideline = 0, compliant = 0, modified = 0, changes = 0, low = 0, consistency = 0, passed = 0;
    var experts = {}, participation = 0, types = {};
    rows.forEach(function (r) {
      withReview(r);
      var c = r.closure || {};
      st[c.status] = (st[c.status] || 0) + 1;
      if (c.status === '通过') passed++;
      if (r.guideline && r.guideline.name) guideline++;
      if (c.confirmation) confirmed++;
      /* 方案合规 = 指南依据齐备 且 结论落到具体治疗方式（非空泛）。
         专家确认单独统计，不混进“合规”分母，避免两个比率恒等。 */
      if (!r.lowQuality && r.guideline && r.guideline.name) compliant++;
      if (r.lowQuality) low++;
      if (c.second && c.second.changed) consistency++;
      var revs = c.revisions || [];
      if (revs.length) { modified++; changes += revs.length; }
      var names = expertNames(r);
      participation += names.length;
      names.forEach(function (n) { experts[n] = (experts[n] || 0) + 1; });
      (r.conclusionDefects || []).forEach(function (d) { types[d.field] = (types[d.field] || 0) + 1; });
    });
    var top = Object.keys(experts).map(function (n) { return { name: n, count: experts[n] }; })
      .sort(function (a, b) { return b.count - a.count; });
    return {
      total: rows.length, status: st,
      guidelineRate: { num: guideline, den: rows.length, value: rateOf(guideline, rows.length) },
      complianceRate: { num: compliant, den: rows.length, value: rateOf(compliant, rows.length) },
      confirmRate: { num: confirmed, den: rows.length, value: rateOf(confirmed, rows.length) },
      modificationRate: { num: modified, den: rows.length, value: rateOf(modified, rows.length) },
      modificationCount: changes, lowQuality: low, consistencyDiff: consistency,
      expertParticipation: { unique: top.length, total: participation, perCase: rows.length ? Math.round(participation / rows.length * 10) / 10 : null, top: top.slice(0, 8) },
      problemTypes: Object.keys(types).map(function (k) { return { field: k, count: types[k] }; })
        .sort(function (a, b) { return b.count - a.count; })
    };
  }

  /* ⑦ 申请质控结果报表：统计口径写在表头，明细按申请侧字段列出 */
  function exportApplicationReport(opt) {
    opt = opt || {};
    var st = applicationStats(opt), rows = pool().filter(function (r) { return matchScope(r, opt) && r.hasRecord; });
    var out = [
      ['MDT 申请质控结果报表'],
      ['导出时间', nowText()],
      ['申请记录数', st.total],
      ['完整性合格率（临床问题摘要/紧急程度齐全）', st.completeRate.value == null ? '—' : st.completeRate.value + '%'],
      ['科室授权率', st.authorizedRate.value == null ? '—' : st.authorizedRate.value + '%'],
      ['会诊超时率（>48 小时）', st.timeoutRate.value == null ? '—' : st.timeoutRate.value + '%'],
      ['复核通过率', st.passRate.value == null ? '—' : st.passRate.value + '%'],
      ['质控状态分布', st.status],
      ['问题类型分布', st.problemTypes],
      ['说明', '通过率 = 复核通过 / 全部申请；超时率 = 申请至会诊完成超 48 小时 / 全部申请；数据来自同一质控病例池。'],
      []
    ];
    out.push(['申请编号', '患者ID', '姓名', '医院', '癌种', '分期', '申请科室', '申请医生', '申请时间',
      '临床问题摘要', '紧急程度', '科室白名单', '申请侧缺陷', '会诊完成时间', '会诊耗时(小时)', '是否超时',
      '质控状态', '责任人', '整改期限', '审核意见', '审核人', '审核时间']);
    rows.forEach(function (r) {
      withReview(r);
      var c = r.closure || {}, op = c.opinion;
      out.push([r.mdtNo || '', r.patientId || r.id, r.name, r.orgName, r.cancerName, r.stage,
        r.applyDept || '', r.doctor || '', r.applyDate || '', r.applyReason || '', r.urgency || '',
        r.applyDeptAuthorized ? '白名单内' : '未授权',
        (r.applyDefects || []).map(function (d) { return d.field + '：' + d.msg; }).join('；'),
        r.sessionDate || '', r.elapsedHours == null ? '' : r.elapsedHours, r.overdue ? '是' : '否',
        c.status || '', c.owner || '', c.deadline || '', op ? op.note : '', op ? op.actor : '', op ? op.at : '']);
    });
    return { rows: out, count: rows.length, filename: 'MDT申请质控结果_' + PERIOD + '.csv' };
  }

  /* ⑮ 结论质控分析报表：方案合规率 / 专家参与度 / 修改频率 / 低质量 / 一致性 */
  function exportConclusionReport(opt) {
    opt = opt || {};
    var st = conclusionStats(opt), rows = pool().filter(function (r) { return matchScope(r, opt) && r.hasRecord && !!r.conclusion; });
    var out = [
      ['MDT 结论质控分析报表'],
      ['导出时间', nowText()],
      ['结论记录数', st.total],
      ['指南依据齐备率', st.guidelineRate.value == null ? '—' : st.guidelineRate.value + '%'],
      ['方案合规率（指南依据齐备且结论具体）', st.complianceRate.value == null ? '—' : st.complianceRate.value + '%'],
      ['责任专家确认率', st.confirmRate.value == null ? '—' : st.confirmRate.value + '%'],
      ['专家参与度（人次 / 人均）', st.expertParticipation.total + ' / ' + st.expertParticipation.perCase],
      ['专家参与次数 Top', st.expertParticipation.top],
      ['修改频率（有修订记录 / 结论数）', st.modificationRate.value == null ? '—' : st.modificationRate.value + '%（共 ' + st.modificationCount + ' 次修订）'],
      ['低质量结论数', st.lowQuality],
      ['同患者多次会诊存在差异', st.consistencyDiff],
      ['质控状态分布', st.status],
      ['问题类型分布', st.problemTypes],
      ['说明', '方案合规率中的“合规”仅指指南依据齐备且结论落到具体治疗方式，不代表系统自动判定临床方案；专家确认率单独统计；修改频率 = 有修订记录结论 / 全部结论。'],
      []
    ];
    out.push(['报告ID / 申请编号', '患者ID', '姓名', '医院', '癌种', '分期', '参与科室', '专家名单',
      '讨论要点', '讨论结论', '推荐方案', '随访计划', '指南名称', '指南版本', '指南条款', '方案适用性',
      '责任专家确认', '质控状态', '低质量结论', '修改次数', '一致性差异', '结论侧缺陷', '审核意见', '责任人', '整改期限']);
    rows.forEach(function (r) {
      withReview(r);
      var c = r.closure || {}, op = c.opinion, cf = c.confirmation;
      var g = r.guideline || {};
      out.push([r.mdtNo || '', r.patientId || r.id, r.name, r.orgName, r.cancerName, r.stage,
        (r.mdtInfo && r.mdtInfo.attendDepts ? r.mdtInfo.attendDepts : []).join('、'),
        (r.mdtInfo && r.mdtInfo.attendDoctors ? r.mdtInfo.attendDoctors : []).join('；'),
        r.discussionPoints || '', r.conclusion || '', r.conclusion || '', r.followUpPlan || '',
        g.name || '', g.ver || '', g.ref || '', g.applicable ? '适用' : '待确认',
        cf ? (cf.actor + ' ' + (cf.at || '')) : '未确认', c.status || '',
        r.lowQuality ? '是（' + (r.lowQualityReason || '') + '）' : '否',
        (c.revisions || []).length, (c.second && c.second.changed) ? '是' : '否',
        (r.conclusionDefects || []).map(function (d) { return d.field + '：' + d.msg; }).join('；'),
        op ? op.note : '', c.owner || '', c.deadline || '']);
    });
    return { rows: out, count: rows.length, filename: 'MDT结论质控分析_' + PERIOD + '.csv' };
  }

  /* ⑫ 结论一致性评估报告：同患者多次会诊 + 修改版本逐字段比对 */
  function consistencyReport(caseKey) {
    var r = byKey(caseKey);
    if (!r) return null;
    withReview(r);
    var c = r.closure || {}, sec = c.second || null;
    var out = [
      ['MDT 结论一致性评估报告'],
      ['患者ID', r.patientId || r.id],
      ['患者', r.name],
      ['医院', r.orgName],
      ['本次会诊', (r.mdtNo || '') + ' ' + (r.sessionDate || '')],
      ['本次结论', r.conclusion || ''],
      ['指南依据', (r.guideline && r.guideline.name ? r.guideline.name + ' ' + r.guideline.ver : '未填写')],
      ['责任专家确认', c.confirmation ? c.confirmation.actor + ' ' + (c.confirmation.at || '') : '未确认'],
      []
    ];
    if (sec) {
      out.push(['对比会诊', sec.mdtNo + ' ' + (sec.date || '')]);
      out.push(['对比结论', sec.conclusion || '']);
      out.push(['一致性判定', sec.changed ? '存在差异（需专家说明调整依据）' : '前后一致']);
      out.push(['评估说明', '两次方案不同可能为病情进展或疗效评估后的合理调整，也可能是矛盾建议；须由责任专家结合时间与病情判断。']);
    } else {
      out.push(['一致性判定', '同患者暂无第二条 MDT 会诊记录，无需比对']);
    }
    out.push([]);
    out.push(['会诊结论修改记录']);
    out.push(['版本', '时间', '操作人', '字段', '修改前', '修改后', '原因']);
    (c.revisions || []).forEach(function (x) {
      out.push(['v' + x.version, x.at, x.actor, x.field, x.before || '', x.after || '', x.reason || '']);
    });
    if (!(c.revisions || []).length) out.push(['无修订记录', '', '', '', '', '', '']);
    out.push([]);
    out.push(['意见与反馈']);
    out.push(['时间', '操作人', '角色', '内容']);
    (c.comments || []).forEach(function (x) { out.push([x.at, x.actor, x.role || '', x.note]); });
    return { rows: out, filename: 'MDT一致性评估_' + (r.mdtNo || r.id) + '.csv' };
  }

  /* ⑦ 导出明细（CSV）：口径与界面统计同源 */
  function reviewExport(opt) {
    var rows = pool().filter(function (r) { return matchScope(r, opt || {}); });
    var head = ['患者ID', '姓名', '身份证', '医院', '癌种', '分期', '申请科室', '申请医生', '申请时间',
      '临床问题摘要', '紧急程度', '科室白名单', '会诊完成时间', '会诊耗时(小时)', '是否超时',
      '质控判定', '判定原因', '质控状态', '责任人', '整改期限',
      '审核意见', '审核人', '审核时间', '缺陷清单'];
    var out = [head];
    rows.forEach(function (r) {
      withReview(r);
      var c = r.closure || {};
      out.push([r.id, r.name, r.idNo, r.orgName, r.cancerName, r.stage,
        r.applyDept || '', r.doctor || '', r.applyDate || '',
        r.applyReason || '', r.urgency || '', r.applyDeptAuthorized ? '白名单内' : '未授权',
        r.sessionDate || '', r.elapsedHours == null ? '' : r.elapsedHours, r.overdue ? '是' : '否',
        r.verdictText, r.reason || '', c.status, c.owner || '', c.deadline || '',
        c.opinion ? c.opinion.note : '', c.opinion ? c.opinion.actor : '', c.opinion ? c.opinion.at : '',
        (r.defects || []).map(function (d) { return d.field + '：' + d.msg; }).join('；')]);
    });
    return out;
  }

  window.qcMdt = {
    IND: IND, indOf: indOf, pointOf: pointOf,
    ENTER_RULES: ENTER_RULES,
    enterRulesByCancer: enterRulesByCancer,
    POINTS: POINTS,
    V: V, V_LABEL: V_LABEL,
    metrics: metrics, indAgg: indAgg, yoy: yoy,
    cases: cases, verdictCounts: verdictCounts, mixCases: mixCases, MIX_INDS: MIX_INDS, indCodeOf: indCodeOf,
    qcStateOf: qcStateOf,
    byDim: byDim, byKey: byKey,
    crossTable: crossTable, crossCell: crossCell, axisOf: axisOf,
    pool: pool,
    /* 整改闭环：病例级幂等入「整改问题」台账（与六大绩效同一存储） */
    remediate: remediate, remediationCount: function () { return FIX_STORE.length; },
    /* 病例级质控留痕（⑥审核意见 / ⑧责任人期限 / 整改复核），与指标统计同一批病例 */
    QC_STATUS: QC_STATUS,
    reviewStatus: function () { return { error: REVIEW_ERR, count: Object.keys(reviewStore()).length }; },
    reviewOf: function (key) { var r = byKey(key); return r ? emptyReview(r) : null; },
    submitOpinion: submitOpinion, assignOwner: assignOwner, confirmExpert: confirmExpert,
    isLowQuality: isLowQuality,
    submitRectification: submitRectification, reviewCase: reviewCase,
    overdueList: overdueList, overdueDoneList: overdueDoneList, reviewQueues: reviewQueues,
    reviewStats: reviewStats, reviewExport: reviewExport,
    applicationStats: applicationStats, conclusionStats: conclusionStats,
    exportApplicationReport: exportApplicationReport, exportConclusionReport: exportConclusionReport,
    consistencyReport: consistencyReport,
    /* ③ 科室白名单（医院 × 科室，配置页 qc-mdt-whitelist） */
    whitelistRows: whitelistRows, whitelistStats: whitelistStats,
    /* 必填项清单（详情页标注缺失、缺陷清单生成共用） */
    REQUIRED: REQUIRED, requiredList: requiredList, requiredMissing: requiredMissing,
    deptsOfOrg: deptsOfOrg, deptAuthorizedOf: deptAuthorizedOf, isOrgConfigured: isOrgConfigured,
    saveWhitelist: saveWhitelist, resetWhitelist: resetWhitelist,
    whitelistCandidates: function () { return WL_DEPT_CANDIDATES.slice(); },
    whitelistDefaults: function () { return DEFAULT_WL_DEPTS.slice(); },
    clearWhitelist: function () { WL = null; try { window.localStorage.removeItem(WL_KEY); } catch (e) {} POOL = null; POOL_KEY = ''; },
    clearReviews: function () { REVIEW = {}; try { window.localStorage.removeItem(REVIEW_KEY); } catch (e) {} },
    setPeriod: setPeriod, getPeriod: getPeriod,
    _reset: function () { POOL = null; POOL_KEY = ''; FIX_STORE.length = 0; }
  };
})();
