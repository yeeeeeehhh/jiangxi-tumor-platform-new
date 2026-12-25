/* ============================================================================
 * course-qc-data.js — 专病病程质控 · 数据层（window.DCQD）
 *
 * 对照《专病病程质控》3 张信息表 / 21 个功能点：
 *   1) 专病病程记录 {病程ID, 患者ID, 癌种类型, 手术方式, 手术日期, 麻醉方式, 切口愈合等级,
 *      术后30天并发症, 记录时间, 记录人}（另含手术日期，支撑 30 天窗口校验）
 *   2) 病程模板配置 {模板ID, 模板名称, 癌种适用范围, 动态字段配置, 默认值规则}
 *   3) 病程关联数据索引 {关联TNM分期ID, 关联病理ID, 关联用药记录ID}
 *      TNM / 病理 / 用药为模拟外部系统的种子实体，接真实系统时只替换本文件。
 *
 * 纯前端原型：localStorage（jx.dcq.*.v1），schema 不符整组重播种。
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具 ==================== */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function now() { var d = new Date(); return dateStr(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function today() { return dateStr(new Date()); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* 日期差（天）：b - a */
  function dayDiff(a, b) {
    if (!a || !b) return null;
    var da = new Date(String(a).replace(/-/g, '/').replace('T', ' ').slice(0, 10));
    var db = new Date(String(b).replace(/-/g, '/').replace('T', ' ').slice(0, 10));
    if (isNaN(da.getTime()) || isNaN(db.getTime())) return null;
    return Math.round((db - da) / 86400000);
  }

  /* ==================== localStorage ==================== */
  var SCHEMA = 3; /* v3：癌种目录与六大绩效质控对齐（6 → 10 个癌种，模板同步补齐） */
  var K = {
    meta: 'jx.dcq.meta.v1', courses: 'jx.dcq.courses.v1', templates: 'jx.dcq.templates.v1',
    links: 'jx.dcq.links.v1', tnm: 'jx.dcq.tnm.v1', paths: 'jx.dcq.paths.v1',
    meds: 'jx.dcq.meds.v1', logs: 'jx.dcq.logs.v1', linkBlock: 'jx.dcq.linkBlock.v1'
  };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }

  /* ==================== 枚举 ==================== */
  /* 癌种口径与「六大绩效质控」共用同一份目录（qc-data.js 的 CANCERS，10 个癌种）。
     本模块按简称展示（肺 / 乳腺 / …），正好是绩效质控的 short 字段，一一对应。
     直接从 qcSpine 取，避免两处硬编码再次漂移；测试环境没有 qcSpine 时退回同一份字面量。 */
  var CANCERS = (function () {
    var spine = (typeof window !== 'undefined' && window.qcSpine && window.qcSpine.CANCERS) || null;
    if (spine && spine.length) return spine.map(function (c) { return c.short; });
    return ['乳腺', '肺', '肝', '宫颈', '胃', '结直肠', '食管', '甲状腺', '前列腺', '肾'];
  })();
  /* 与病理信息质控（pathology-qc-data.js）保持同一手术方式口径，便于交叉比对 */
  var SURGERY = ['根治性切除', '扩大根治切除', '姑息性切除', '局部切除', '活检', '未手术'];
  var THERAPY = ['未开始', '术前新辅助化疗', '术后辅助化疗', '同步放化疗', '单纯放疗', '靶向治疗', '免疫治疗', '不适用'];
  var QC_STATES = ['待质控', '需重新审核', '校验通过'];
  var TPL_STATES = ['启用', '停用'];
  var LINK_STATES = ['有效', '无效'];
  var FIELD_CN = {
    cancerType: '癌种类型', surgery: '手术方式',
    therapy: '放化疗方案', complication: '术后30天并发症', recorder: '记录人',
    operDate: '手术日期', recordTime: '记录时间',
    anesMode: '麻醉方式', healingGrade: '切口愈合等级',
    pathDiag: '病理诊断名称', dischargeDiag: '出院主要诊断', leaveWay: '离院方式'
  };
  var BA_SOURCE = {
    surgery: 'inpatient_operation.surgical_operation_name',
    operDate: 'inpatient_operation.surgical_operation_time',
    complication: 'inpatient_record_home.complication_name',
    anesMode: 'inpatient_operation.anes_mode_name',
    healingGrade: 'inpatient_operation.healing_grade_name',
    pathDiag: 'inpatient_record_home.pathology_disease_name',
    dischargeDiag: 'inpatient_record_home.discharge_diagnosis_name',
    leaveWay: 'inpatient_record_home.leave_hospital_way_name'
  };
  /* 扩展字段的取值口径（动态字段表单用下拉，避免自由文本导致完整性检查口径漂移） */
  /* 扩展字段口径已清空：
     原 margin / hilarHandling / stoma / anastomosis / axillaryLymph / pelvicLymph / recovery
     七个字段在《江西省全民健康信息平台数据接口规范 V3.1》病案首页（CDR_6001 / inpatient_operation）
     与病理相关表中都没有对应节点，属于演示期虚构字段，正式场景无法取数，故全部移除。
 病理信息取自病案首页 pathology_disease_name / pathology_disease_code，规范中无独立病理报告数据集、也无切缘节点。 */
  var EXTRA_OPTIONS = {};
  /* 可纳入模板的扩展字段（动态字段可配置的「显示字段」全集）：
     只放有明确取值口径的字段，这样动态字段填写与默认值都能用下拉，不必手打 */
  var EXTRA_FIELDS = [];
 /* 扩展字段已清空，EXTRA_REQUIRED 保持空数组（无「条件命中即必填」的扩展字段）。
     其余扩展字段属于补充登记，条件命中后出现在表单但不强制计入完整性（避免整类病例被刷成缺失）。 */
  var EXTRA_REQUIRED = [];
  /* 动态显示规则的操作符：
     等于 / 不等于 —— 与字段的某个可选值比较；
     为空 / 不为空 —— 只判断该字段有没有填，不需要任何取值
     这四种足够表达「A 为空则 B 不显示」「A 显示则 B 显示」这类联动。 */
  var OPS = ['等于', '不等于', '为空', '不为空'];
  /* 需要「条件值」的操作符（为空 / 不为空 不需要选值） */
  var OPS_NEED_VALUE = ['等于', '不等于'];
  /* 动态规则作用的对象：显示（条件满足时出现）或隐藏（条件满足时消失） */
  var RULE_ACTIONS = ['显示', '隐藏'];
  /* 各字段的可选值集合：条件值下拉、默认值下拉、动态字段填写下拉共用同一份口径
     （COMPLICATION_STD 在下方定义，这里用 builtinOptions 惰性取用，避免声明顺序耦合） */
  var ANES_MODES = ['全身麻醉', '椎管内麻醉', '局部麻醉', '神经阻滞麻醉', '复合麻醉', '无'];
  var HEALING_GRADES = ['甲级愈合', '乙级愈合', '丙级愈合', '其他', '非手术切口'];
  var LEAVE_WAYS = ['医嘱离院', '医嘱转院', '医嘱转社区/乡镇卫生院', '非医嘱离院', '死亡', '其他'];
  var FIELD_OPTIONS = {
    cancerType: CANCERS,
    surgery: SURGERY,
    therapy: THERAPY,
    margin: EXTRA_OPTIONS.margin,
    hilarHandling: EXTRA_OPTIONS.hilarHandling,
    stoma: EXTRA_OPTIONS.stoma,
    anastomosis: EXTRA_OPTIONS.anastomosis,
    anesMode: ANES_MODES, healingGrade: HEALING_GRADES, leaveWay: LEAVE_WAYS,
    axillaryLymph: EXTRA_OPTIONS.axillaryLymph,
    pelvicLymph: EXTRA_OPTIONS.pelvicLymph,
    recovery: EXTRA_OPTIONS.recovery
  };
  /* 条件可以引用的字段：只列有枚举取值的字段（各字段的条件值都能下拉选，规则才配得下去） */
  var COND_FIELDS = ['cancerType', 'surgery', 'therapy', 'complication']
    .concat(EXTRA_FIELDS).map(function (k) { return FIELD_CN[k]; });
  /* 默认展示内容可配置的字段：字段没有数据时，页面上默认显示什么
     （不是回填数据，只影响展示；有枚举取值的字段才配得下取值） */
  var DEFAULT_FIELDS = ['id', 'patientId', 'patientName', 'cancerType', 'surgery', 'operDate',
    'therapy', 'complication', 'recordTime', 'recorder', 'primaryFeature'].concat(EXTRA_FIELDS);
  /* 模板可控制「是否显示」的字段：
     ① 详情页「病程记录」卡片的字段（病程ID / 患者ID / 患者姓名 / 癌种类型 / TNM分期 / 分期版本 /
 手术方式 / 手术日期 / 麻醉方式 / 切口愈合等级 / 放化疗方案 / 术后30天并发症 / 病理诊断名称 /
 出院主要诊断 / 离院方式 / 记录时间 / 记录人 / 质控状态；不再包含已取消的质量评分）。
 当前无扩展字段（原演示字段在接口规范中无对应节点，已移除）。 */
  var TPL_CORE_FIELDS = ['id', 'patientId', 'patientName', 'cancerType', 'tnm', 'tnmVersion',
    'surgery', 'operDate', 'anesMode', 'healingGrade', 'therapy', 'complication',
    'pathDiag', 'dischargeDiag', 'leaveWay', 'recordTime', 'recorder', 'qcState'];
  var TPL_FIELDS = TPL_CORE_FIELDS.concat(EXTRA_FIELDS);
  /* 字段键 → 详情页上的中文名（TPL_FIELDS 里既有病程字段键，也有只用于展示的系统字段键） */
  var TPL_FIELD_CN = {
    id: '病程ID', patientId: '患者ID', patientName: '患者姓名',
    tnm: 'TNM 分期', tnmVersion: '分期版本', qcState: '质控状态'
  };
  function tplFieldLabel(k) { return TPL_FIELD_CN[k] || FIELD_CN[k] || k; }
  /* 详情页（01–04 区块）实际展示的标量字段，顺序与页面完全一致。
     模板配置「① 字段显示」列出这些字段，勾掉后详情页对应单元格不显示。
     注意：这与 TPL_CORE_FIELDS（完整性检查口径）是两套字段，互不影响。
     值直接用页面上的中文标签，dCell 渲染时按标签判断是否隐藏。 */
  var DETAIL_FIELDS = [
    /* 01 患者基础 */
    '患者姓名', '身份证号', 'MPL_ID', '癌种', '性别', '确诊时年龄',
    '户籍地', '就诊机构', '医保类型', '审核状态', '更新日期',
    '筛查机构', '筛查项目', '筛查时间', '筛查结果', '筛查建议',
    /* 02 肿瘤特征 */
    '原发部位', '病理类型', 'ICD-10', 'ICD-O-3 部位码', 'ICD-O-3 形态码', '分级',
    'TNM', '分期期别', '确诊日期', '诊断依据',
    /* 03 诊疗过程（与专科画像详情对齐：仅治疗方式 6 项） */
    '手术', '放疗', '化疗', '靶向', '免疫', '内分泌',
    /* 04 随访与结局 */
    '生存状态', '随访状态', '末次随访日期', '观察时长（推算）',
    '死亡日期', '死亡原因', '死因分类', '肿瘤相关性',
    /* 05 手术信息（手术名称 / 时间 / 机构 / 是否并发症） */
    '手术名称', '时间', '机构', '是否并发症'
  ];
  /* 已从详情页字段清单移除的历史标签（保留旧模板兼容：保存/启用时不因残留项报错，页面也不再渲染这些字段） */
  var LEGACY_DETAIL_FIELDS = ['首次治疗日期', '确诊至首次治疗', 'MDT',
    '手术方式', '手术日期', '麻醉方式', '切口愈合等级', '是否有并发症', '术后30天并发症'];
  /* 模板是否隐藏某详情页字段（detailHidden 空 = 全部显示） */
  function detailFieldHidden(tpl, label) {
    return !!(tpl && tpl.detailHidden && tpl.detailHidden.indexOf(label) >= 0);
  }
  /* 质控状态流转：待质控、需重新审核经人工审核可转校验通过；校验通过为终态。
     人工驳回不改变「需重新审核」状态本身（可更新驳回意见）；已通过后若系统复校发现新的阻塞问题，自动退回需重新审核。 */
  var QC_FLOW = { '待质控': ['需重新审核', '校验通过'], '需重新审核': ['校验通过'], '校验通过': [] };
  var ACTOR = '病程质控员（演示账号）';

  /* 各癌种术后 30 天常见并发症白名单（演示口径，依据临床常见模式整理）。
     覆盖面与癌种目录一致：十个癌种都要有白名单，否则新增癌种的并发症判定
     会全部落到「不在常见模式内」的警告里。 */
  var COMPLICATION_STD = {
    '肺': ['肺部感染', '胸腔积液', '气胸', '支气管胸膜瘘', '肺不张', '呼吸衰竭', '心律失常', '切口感染'],
    '乳腺': ['皮下积液', '皮瓣坏死', '上肢淋巴水肿', '腋窝血肿', '切口感染', '皮下血肿'],
    '结直肠': ['吻合口瘘', '肠梗阻', '切口感染', '吻合口出血', '腹腔感染', '腹泻'],
    '胃': ['吻合口瘘', '倾倒综合征', '腹腔感染', '吻合口狭窄', '胃排空障碍', '反流性食管炎'],
    '肝': ['腹腔出血', '肝功能衰竭', '胆瘘', '腹水', '胸腔积液', '切口感染'],
    '宫颈': ['尿潴留', '淋巴囊肿', '输尿管损伤', '下肢淋巴水肿', '膀胱阴道瘘', '切口感染'],
    '食管': ['吻合口瘘', '肺部感染', '胸腔积液', '乳糜胸', '喉返神经损伤', '心律失常', '切口感染'],
    '甲状腺': ['喉返神经损伤', '甲状旁腺功能减退', '术后出血', '切口感染', '声音嘶哑', '皮下积液'],
    '前列腺': ['尿失禁', '尿道狭窄', '膀胱颈挛缩', '淋巴囊肿', '下肢静脉血栓', '切口感染'],
    '肾': ['腹腔出血', '尿瘘', '肾功能不全', '胸腔积液', '切口感染', '下肢静脉血栓']
  };
  var CORE_FIELDS = [
    ['cancerType', '癌种类型'],
    ['surgery', '手术方式'], ['operDate', '手术日期'], ['anesMode', '麻醉方式'], ['healingGrade', '切口愈合等级'],
    ['therapy', '放化疗方案'], ['complication', '术后30天并发症'],
    ['pathDiag', '病理诊断名称'], ['dischargeDiag', '出院主要诊断'], ['leaveWay', '离院方式'],
    ['recorder', '记录人']
  ];
  /* 并发症可选值：各癌种白名单去重（「无」置首），条件值与默认值都从这里选 */
  var ALL_COMPLICATIONS = (function () {
    var out = ['无'], seen = { '无': 1 };
    Object.keys(COMPLICATION_STD).forEach(function (c) {
      COMPLICATION_STD[c].forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
    });
    return out;
  })();
  FIELD_OPTIONS.complication = ALL_COMPLICATIONS;
  /* 某字段的可选值（无枚举口径的字段返回空数组，UI 据此决定用下拉还是文本框） */
  function optionsOf(key) { return FIELD_OPTIONS[key] || []; }
  /* 中文标签 → 病程字段键（动态字段条件求值用） */
  function fieldKeyOf(label) {
    var keys = Object.keys(FIELD_CN);
    for (var i = 0; i < keys.length; i++) if (FIELD_CN[keys[i]] === label) return keys[i];
    return '';
  }
  /* 模板是否隐藏某标准字段（hiddenFields 为空 = 全部显示） */
  function fieldHidden(tpl, key) {
    return !!(tpl && tpl.hiddenFields && tpl.hiddenFields.indexOf(key) >= 0);
  }

  /* ==================== 模板规则：匹配 / 动态字段 / 默认值 ==================== */
  function tplById(id) { return templatesArr().filter(function (t) { return t.id === id; })[0] || null; }
  /* 病程当前适用的启用模板：显式指定 → 该病程当初套用的 → 按癌种取最新的启用模板 */
  function templateFor(cOrCancer, tplId) {
    var id = tplId || (cOrCancer && cOrCancer.tplId) || '';
    if (id) {
      var t = tplById(id);
      /* 病程当初套用的模板即使已停用，也保留其历史版本规则（停用只影响新套用，不改写历史复校口径） */
      if (t) return t;
    }
    var cancer = cOrCancer && cOrCancer.cancerType ? cOrCancer.cancerType : (typeof cOrCancer === 'string' ? cOrCancer : '');
    if (!cancer) return null;
    var list = templatesOfCancer(cancer);
    if (!list.length) return null;
    return list.sort(function (a, b) { return Number(b.version) - Number(a.version); })[0];
  }
  /* 规则求值：cond 字段的值 满足 op / value 时返回 true。
     为空 / 不为空 只看该字段有没有填，不需要条件值（这就是「某值为空则另一个不显示」的表达方式）。 */
  function ruleHit(rule, ctx) {
    ctx = ctx || {};
    /* condField 可能存「中文字段名」或「字段键」，两种都兼容 */
    var key = fieldKeyOf(rule.condField) || (FIELD_CN[rule.condField] ? rule.condField : '');
    var actual = key ? String(ctx[key] == null ? '' : ctx[key]).trim() : '';
    if (rule.op === '为空') return !actual;
    if (rule.op === '不为空') return !!actual;
    if (!actual) return false;                     /* 字段为空时 等于/不等于 一律不成立 */
    var v = String(rule.value == null ? '' : rule.value).trim();
    if (rule.op === '不等于') return actual !== v;
    return actual === v;
  }
  /* 规则里「被控制显示/隐藏的那个字段」的键 */
  function ruleTargetKey(d) {
    if (!d) return '';
    var k = fieldKeyOf(d.show);
    return k || (FIELD_CN[d.show] ? d.show : '');
  }
  /* 字段在当前病程下是否显示：模板的「字段显示」开关 + 动态规则共同决定。
     · 扩展字段：必须被某条「显示」规则命中才出现（扩展字段本来就靠规则引入）
     · 核心字段：模板勾了显示、且没有被「隐藏」规则命中 → 显示 */
  function fieldVisibleInCourse(c, tpl, key) {
    tpl = tpl || templateFor(c);
    if (!key) return false;
    if (fieldHidden(tpl, key)) return false;
    var rules = (tpl && tpl.dynamicFields) || [];
    var mine = rules.filter(function (d) { return ruleTargetKey(d) === key; });
    if (EXTRA_FIELDS.indexOf(key) >= 0) {
      /* 扩展字段：任一条「显示」规则命中即出现 */
      return mine.some(function (d) { return (d.action || '显示') === '显示' && ruleHit(d, c); });
    }
    /* 核心字段：命中「隐藏」规则不显示；若配置了「显示」类规则，则须至少一条条件命中才显示
       （如 DCT-01：当手术方式不等于「活检」才显示切口愈合等级；活检时该字段不出现、不计入完整性） */
    var hiddenByRule = mine.some(function (d) { return (d.action || '显示') === '隐藏' && ruleHit(d, c); });
    if (hiddenByRule) return false;
    var showRules = mine.filter(function (d) { return (d.action || '显示') === '显示'; });
    if (showRules.length) return showRules.some(function (d) { return ruleHit(d, c); });
    return true;
  }
  /* 返回该病程应当显示的动态字段 [{key,label,rule,required}]，
     供详情页把「因规则出现的字段」并进字段表。 */
  function activeDynamicFields(c, tpl) {
    tpl = tpl || templateFor(c);
    if (!tpl || !tpl.dynamicFields || !tpl.dynamicFields.length) return [];
    var seen = {}, out = [];
    tpl.dynamicFields.forEach(function (d) {
      var key = ruleTargetKey(d);
      if (!key || seen[key]) return;
      if (!fieldVisibleInCourse(c, tpl, key)) return;
      seen[key] = 1;
      out.push({ key: key, label: tplFieldLabel(key), rule: d, required: EXTRA_REQUIRED.indexOf(key) >= 0 });
    });
    return out;
  }
  /* 模板配置的「默认展示内容」：字段没有数据时页面显示什么。
     结构从早期的 {字段: 值} 对象升级为规则数组 [{field, text}]，与界面上的「添加/删除规则」一一对应。
     兼容旧数据：对象形态会被读成规则数组。
     注意这不是回填数据——病程字段值本身不会被改写，只影响详情页/表单的展示。 */
  function defaultRules(tpl) {
    var d = tpl && tpl.defaults;
    if (!d) return [];
    if (Array.isArray(d)) {
      return d.filter(function (r) { return r && r.field; }).map(function (r) {
        return { field: String(r.field), text: r.text == null ? '' : String(r.text) };
      });
    }
    /* 旧形态：{ therapy: '未开始', ... } */
    return Object.keys(d).map(function (k) { return { field: k, text: d[k] == null ? '' : String(d[k]) }; });
  }
  /* 取某字段配置的默认展示文本（同字段多条时取第一条非空） */
  function defaultOf(tpl, key) {
    var hit = defaultRules(tpl).filter(function (r) { return r.field === key; })[0];
    return hit ? String(hit.text || '') : '';
  }
  /* 取字段的展示文本：有值就显示值；没有值时用模板配置的默认展示内容；
     两者都没有才返回空字符串（由调用方决定显示「缺失」还是空白）。 */
  function displayValue(c, tpl, key) {
    tpl = tpl || (c ? templateFor(c) : null);
    var v = c ? c[key] : '';
    if (v != null && String(v).trim() !== '') return { text: String(v), isDefault: false };
    var d = defaultOf(tpl, key);
    if (d) return { text: d, isDefault: true };
    return { text: '', isDefault: false };
  }
  /* 兼容旧调用名：返回「哪些字段空着、将展示成什么」的清单，不修改记录 */
  function applyDefaults(rec, tpl) {
    var out = [];
    defaultRules(tpl).forEach(function (r) {
      if (fieldHidden(tpl, r.field)) return;
      var empty = rec[r.field] == null || String(rec[r.field]).trim() === '';
      if (empty && r.text) out.push(tplFieldLabel(r.field) + '（空→展示「' + r.text + '」）');
    });
    return out;
  }
  /* ==================== 病程完整性 / 并发症 / 及时性提醒 ==================== */
  /* 完整性口径：可见的核心字段（被模板隐藏的不算）+ 需计入完整性的动态字段。
 动态字段全部来自标准字段（EXTRA_FIELDS 已清空），命中即出现在字段表并参与显示控制。
     coreMiss / dynMiss 分开返回，UI 才能分别提示「核心字段缺失」与「模板动态字段缺失」。 */
  function completeness(c, tpl) {
    var full = tpl === undefined;
    tpl = full ? templateFor(c) : tpl;
    function keyOk(k) { return c[k] != null && String(c[k]).trim() !== ''; }
    /* 核心字段是否计入：模板勾了显示，且没有被「隐藏」规则命中 */
    var shownCore = CORE_FIELDS.filter(function (f) { return fieldVisibleInCourse(c, tpl, f[0]); });
    var core = shownCore.filter(function (f) { return keyOk(f[0]); });
 /* 动态字段：EXTRA_FIELDS 为空，dynList 恒为空（保留结构以兼容模板规则） */
    var dynList = activeDynamicFields(c, tpl).filter(function (f) { return f.required; });
    var dynOk = dynList.filter(function (f) { return keyOk(f.key); });
    var total = shownCore.length + dynList.length, filled = core.length + dynOk.length;
    return {
      filled: filled, total: total, pct: total ? Math.round(filled / total * 1000) / 10 : 100,
      miss: shownCore.filter(function (f) { return !keyOk(f[0]); }).map(function (f) { return f[1]; })
        .concat(dynList.filter(function (f) { return dynOk.indexOf(f) < 0; }).map(function (f) { return f.label; })),
      coreMiss: shownCore.filter(function (f) { return !keyOk(f[0]); }).map(function (f) { return f[1]; }),
      dynMiss: dynList.filter(function (f) { return dynOk.indexOf(f) < 0; }).map(function (f) { return f.label; }),
      hidden: CORE_FIELDS.filter(function (f) { return fieldHidden(tpl, f[0]) || !fieldVisibleInCourse(c, tpl, f[0]); })
        .map(function (f) { return f[1]; }),
      tpl: tpl
    };
  }
  /* 术后并发症合理性：
     · 未手术却记录术后并发症 → 矛盾（强提示）
     · 活检 + 并发症 → 警告（活检创伤小，需核实）
     · 并发症不在该癌种常见白名单 → 警告（需人工核实）
     返回 level: 正常 | 矛盾 | 警告 | 缺失 */
  function validateComplication(c) {
    var v = String(c.complication == null ? '' : c.complication).trim();
    if (!v) return { ok: false, level: '缺失', reason: '术后30天并发症未记录', suggest: '补录并发症情况；无并发症请填写「无」' };
    if (v === '无') {
      if (c.surgery === '未手术') return { ok: true, level: '正常', reason: '', suggest: '' };
      return { ok: true, level: '正常', reason: '', suggest: '' };
    }
    if (c.surgery === '未手术') {
      return { ok: false, level: '矛盾', reason: '手术方式为「未手术」却记录了术后并发症「' + v + '」', suggest: '核对手术记录与并发症记录，修正手术方式或并发症' };
    }
    if (c.surgery === '活检') {
      return { ok: false, level: '警告', reason: '手术方式为「活检」但记录了并发症「' + v + '」', suggest: '核实并发症与活检操作的关联性' };
    }
    var std = COMPLICATION_STD[c.cancerType] || [];
    var hit = std.filter(function (x) { return v.indexOf(x) >= 0; })[0];
    if (!hit) {
      return { ok: false, level: '警告', reason: '「' + v + '」不在' + (c.cancerType || '该癌种') + '术后30天常见并发症模式内', suggest: '常见模式：' + (std.join(' / ') || '—') };
    }
    if (!c.operDate) {
      return { ok: false, level: '警告', reason: '记录了术后并发症「' + v + '」但手术日期缺失，无法核验是否发生在术后 30 天窗口内', suggest: '补录手术日期，核对并发症发生时间' };
    }
    return { ok: true, level: '正常', reason: '', suggest: '' };
  }
  /* 记录及时性：只判断是否超过术后 7 天，不再分档计分，也不参与任何评分。 */
  function timeliness(c) {
    if (!c.operDate) return { days: null, note: '手术日期缺失，无法判断是否在术后 7 天内完成记录' };
    var d = dayDiff(c.operDate, c.recordTime);
    if (d == null) return { days: null, note: '日期格式异常，无法判断是否在术后 7 天内完成记录' };
    if (d < 0) return { days: d, note: '记录时间早于手术日期，时序异常' };
    if (d > 7) return { days: d, note: '术后 ' + d + ' 天完成记录，超过 7 天' };
    return { days: d, note: '' };
  }

  /* ==================== 关联数据一致性 / 缺失预警 ==================== */
  function tnmById(id) { return tnmArr().filter(function (x) { return x.id === id; })[0] || null; }
  function pathById(id) { return pathsArr().filter(function (x) { return x.id === id; })[0] || null; }
  function medById(id) { return medsArr().filter(function (x) { return x.id === id; })[0] || null; }
  function courseById(id) { return coursesArr().filter(function (x) { return x.id === id; })[0] || null; }
  function linkOf(courseId) { return linksArr().filter(function (x) { return x.courseId === courseId && x.state === '有效'; })[0] || null; }
  function linkByCourseAny(courseId) { return linksArr().filter(function (x) { return x.courseId === courseId; })[0] || null; }

  /* 校验一条关联（TNM / 病理 / 用药）与病程之间的一致性 */
  function consistencyIssues(link) {
    var out = [];
    if (!link) return out;
    if (link.state !== '有效') {
      out.push({ kind: 'link', level: '矛盾', detail: '关联记录「' + link.id + '」状态为无效' + (link.invalidReason ? '（' + link.invalidReason + '）' : '') + '，需管理员确认删除或重新绑定有效记录' });
    }
    var c = courseById(link.courseId);
    if (!c) return out;
    function chk(kind, ent, label) {
      if (!ent) return;
      if (ent.patientId !== c.patientId) {
        out.push({ kind: kind, level: '矛盾', detail: label + '「' + ent.id + '」患者ID为 ' + ent.patientId + '，与病程患者 ' + c.patientId + ' 不一致' });
      }
    }
    if (link.tnmId) {
      var t = tnmById(link.tnmId);
      chk('tnm', t, 'TNM分期记录');
      if (t) {
        var latest = tnmArr().filter(function (x) { return x.patientId === t.patientId; })
          .sort(function (a, b) { return Number(b.version) - Number(a.version); })[0];
        if (latest && Number(latest.version) > Number(t.version)) {
          out.push({ kind: 'tnm', level: '警告', detail: 'TNM分期绑定的是 v' + t.version + '（' + t.stage + '），该患者已有 v' + latest.version + '（' + latest.stage + '）更新版本' });
        }
        /* 手术方式与分期匹配：根治性手术通常不适用于 IV 期（M1） */
        var radicalSurg = c.surgery === '根治性切除' || c.surgery === '扩大根治切除';
        var lateStage = /^IV/i.test(String(t.stage || '')) || /M1/i.test(String(t.tnm || ''));
        if (radicalSurg && lateStage) {
          out.push({ kind: 'tnm', level: '矛盾', detail: '手术方式为「' + c.surgery + '」但关联 TNM 分期 ' + t.tnm + '（' + t.stage + ' 期）属晚期/远处转移，手术方式与分期不匹配，需核对分期或术式记录' });
        }
      }
    }
    if (link.pathId) {
      var p = pathById(link.pathId);
      chk('path', p, '病理诊断');
      if (p && dayDiff(c.recordTime, p.reportAt) != null && dayDiff(c.recordTime, p.reportAt) > 0) {
        out.push({ kind: 'path', level: '警告', detail: '病理诊断「' + p.id + '」报告日期 ' + p.reportAt + ' 晚于病程记录时间 ' + c.recordTime });
      }
    }
    if (link.medId) {
      var m = medById(link.medId);
      chk('med', m, '用药记录');
      if (m && String(c.therapy).indexOf('未开始') >= 0) {
        out.push({ kind: 'med', level: '矛盾', detail: '病程方案为「未开始」，但存在关联用药记录「' + m.id + '」（' + m.drugName + '，用药 ' + m.days + ' 天）' });
      }
    }
    return out;
  }

  /* 缺失预警：列出缺少关键关联数据的病程 */
  function missingLinks() {
    var out = [];
    coursesArr().forEach(function (c) {
      var link = linkOf(c.id), miss = [];
      var hasT = link && link.tnmId, hasP = link && link.pathId, hasM = link && link.medId;
      /* 实体瘤均应有 TNM 分期 */
      if (!hasT) miss.push('TNM分期');
      /* 手术（非未手术）应有病理佐证 */
      if (c.surgery && c.surgery !== '未手术' && !hasP) miss.push('病理诊断');
      /* 方案已开始应有用药记录 */
      if (c.therapy && c.therapy.indexOf('未开始') < 0 && c.therapy !== '不适用' && !hasM) miss.push('用药记录');
      if (miss.length) out.push({
        courseId: c.id, patientId: c.patientId, patientName: c.patientName, cancerType: c.cancerType,
        missing: miss
      });
    });
    return out;
  }

  /* 病程全量问题清单：完整性 + 动态字段 + 并发症 + 及时性 + 关联一致性/缺失
     每条问题带 fix 字段，指向能直接修好它的动作（闭环用）：
       fix = 'edit'    → 修正病程表单（EMR 补录）
       fix = 'bind'    → 在详情页「该病程的全部关联数据」里绑定对应数据（bind = tnm | path | med）
       fix = 'link'    → 打开该病程的关联记录（更换/解绑） */
  function checkCourse(c) {
    var issues = [];
    var comp = completeness(c);
    comp.coreMiss.forEach(function (m) { issues.push({ type: '完整性', level: '缺失', detail: m + '缺失', suggest: '补录' + m, fix: 'edit' }); });
    comp.dynMiss.forEach(function (m) { issues.push({ type: '动态字段', level: '缺失', detail: '模板动态字段「' + m + '」条件满足但未填写', suggest: '补录' + m, fix: 'edit' }); });
    var cv = validateComplication(c);
    if (!cv.ok) issues.push({ type: '并发症合理性', level: cv.level, detail: cv.reason, suggest: cv.suggest, fix: 'edit' });
    var tl = timeliness(c);
    if (tl.days != null && tl.days > 7) issues.push({ type: '记录及时性', level: '警告', detail: tl.note, suggest: '术后 7 天内完成病程记录', fix: 'edit' });
    if (tl.days != null && tl.days < 0) issues.push({ type: '记录及时性', level: '警告', detail: tl.note, suggest: '核对手术日期与记录时间', fix: 'edit' });
    if (tl.days == null && !c.operDate) issues.push({ type: '记录及时性', level: '警告', detail: '手术日期缺失，无法判断是否在术后 7 天内完成记录', suggest: '补录手术日期', fix: 'edit' });
    var link = linkOf(c.id) || linkByCourseAny(c.id);
    if (link) consistencyIssues(link).forEach(function (x) {
      issues.push({ type: '关联一致性', level: x.level, detail: x.detail, suggest: '核对并修正关联关系', fix: 'link', bind: x.kind });
    });
    missingLinks().filter(function (m) { return m.courseId === c.id; }).forEach(function (m) {
      issues.push({
        type: '关联缺失', level: '提示', detail: '缺少关键关联数据：' + m.missing.join('、'), fix: 'bind',
        bind: m.missing.indexOf('TNM分期') >= 0 ? 'tnm' : m.missing.indexOf('病理诊断') >= 0 ? 'path' : 'med',
        suggest: '在病程详情页「该病程的全部关联数据」中补绑'
      });
    });
    return issues;
  }

  /* ==================== 种子：病程记录（12 条） ==================== */
 /* 字段：id 病程ID / patientId / patientName / cancerType 癌种类型 / surgery 手术方式 /
     surgery 手术方式 / therapy 放化疗方案 / complication 术后30天并发症 / operDate 手术日期 /
     recordTime 记录时间 / recorder 记录人 / tplId 套用的病程模板 / 扩展字段（margin 等）/
     qcState 质控状态 / reaudit* 重审留痕（不再保存质量评分）
     操作留痕只存一份（全局 logs 表，按 courseId 归属），不再在病程对象里冗余一份 */
  function mkCourse(r) {
    var c = {
      id: r.id, patientId: r.patientId, patientName: r.patientName, cancerType: r.cancerType,
      surgery: r.surgery, therapy: r.therapy,
      complication: r.complication, operDate: r.operDate, recordTime: r.recordTime,
      anesMode: r.anesMode || '', healingGrade: r.healingGrade || '',
      pathDiag: r.pathDiag || '', dischargeDiag: r.dischargeDiag || '', leaveWay: r.leaveWay || '',
      recorder: r.recorder, tplId: r.tplId || '',
      qcState: r.qcState || '待质控', reauditNote: r.reauditNote || '',
      reauditAt: r.reauditAt || '', reauditBy: r.reauditBy || '', reauditSource: r.reauditSource || '',
      /* 人工质控留痕：与系统复校/重审通知字段分开，重新进入页面或系统复校都不会覆盖最近一次质控意见 */
      qcOpinion: r.qcOpinion || '', qcResult: r.qcResult || '', qcReviewer: r.qcReviewer || '', qcReviewedAt: r.qcReviewedAt || ''
    };
    /* EXTRA_FIELDS 已清空：不再写入演示扩展字段 */
    return c;
  }
  var seedCourses = [
 /* 标准数据（逻辑全通过）；其余病例故意留部分字段空 → 复校时提示缺失 */
    { id: 'DC-20260812-0001', patientId: 'P-31001', patientName: '王建国', cancerType: '肺', surgery: '根治性切除', therapy: '术后辅助化疗（TP 方案×4 周期）', complication: '无', operDate: '2026-08-10', recordTime: '2026-08-12 09:30', recorder: '王病程', tplId: 'DCT-01', qcState: '校验通过', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '浸润性腺癌', dischargeDiag: '左肺上叶恶性肿瘤', leaveWay: '医嘱离院',},
    { id: 'DC-20260819-0002', patientId: 'P-31002', patientName: '李秀英', cancerType: '乳腺', surgery: '根治性切除', therapy: '未开始', complication: '皮下积液', operDate: '2026-08-17', recordTime: '2026-08-19 15:10', recorder: '李病程', qcState: '校验通过', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '浸润性导管癌', dischargeDiag: '左乳恶性肿瘤', leaveWay: '医嘱离院',},
    { id: 'DC-20260902-0003', patientId: 'P-31003', patientName: '陈志强', cancerType: '结直肠', surgery: '根治性切除', therapy: '术后辅助化疗（XELOX×6 周期）', complication: '吻合口瘘', operDate: '2026-08-30', recordTime: '2026-09-02 11:20', recorder: '陈病程', qcState: '校验通过', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '乙状结肠腺癌', dischargeDiag: '乙状结肠恶性肿瘤', leaveWay: '医嘱离院',},
    /* 字段缺失 */
    { id: 'DC-20260915-0004', patientId: 'P-31004', patientName: '周敏', cancerType: '肺', surgery: '根治性切除', therapy: '', complication: '无', operDate: '2026-09-13', recordTime: '2026-09-15 10:00', recorder: '周病程', anesMode: '', healingGrade: '', pathDiag: '', dischargeDiag: '', leaveWay: '',},
    /* 并发症矛盾（未手术 + 术后并发症） */
    { id: 'DC-20260928-0005', patientId: 'P-31005', patientName: '张伟', cancerType: '胃', surgery: '未手术', therapy: '术前新辅助化疗（SOX×3 周期）', complication: '吻合口瘘', operDate: '', recordTime: '2026-09-28 09:40', recorder: '张病程', qcState: '需重新审核', reauditNote: '并发症与手术方式矛盾，需核实手术记录', anesMode: '', healingGrade: '', pathDiag: '', dischargeDiag: '胃窦恶性肿瘤', leaveWay: '医嘱离院',},
    /* 关联矛盾：用药已开始但方案未开始 + TNM 版本过期 */
    { id: 'DC-20261003-0006', patientId: 'P-31006', patientName: '冯刚', cancerType: '肝', surgery: '局部切除', therapy: '未开始', complication: '无', operDate: '2026-10-01', recordTime: '2026-10-03 14:20', recorder: '冯病程', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '肝细胞癌', dischargeDiag: '', leaveWay: '医嘱离院',},
    /* 及时性差（手术后 20 天记录） */
    { id: 'DC-20261008-0007', patientId: 'P-31007', patientName: '郑丽', cancerType: '乳腺', surgery: '扩大根治切除', therapy: '术后辅助化疗（AC-T 方案）', complication: '无', operDate: '2026-09-18', recordTime: '2026-10-08 16:30', recorder: '郑病程', anesMode: '全身麻醉', healingGrade: '乙级愈合', pathDiag: '浸润性导管癌', dischargeDiag: '右乳恶性肿瘤', leaveWay: '医嘱离院',},
    /* 并发症不在常见模式 */
    { id: 'DC-20261012-0008', patientId: 'P-31008', patientName: '曹阳', cancerType: '宫颈', surgery: '根治性切除', therapy: '同步放化疗', complication: '不明原因发热', operDate: '2026-10-10', recordTime: '2026-10-12 08:50', recorder: '曹病程', anesMode: '椎管内麻醉', healingGrade: '乙级愈合', pathDiag: '宫颈鳞状细胞癌', dischargeDiag: '宫颈恶性肿瘤', leaveWay: '医嘱离院',},
    /* 缺用药关联（方案已开始但未绑用药） */
    { id: 'DC-20261015-0009', patientId: 'P-31009', patientName: '谢芳', cancerType: '肺', surgery: '根治性切除', therapy: '术后辅助化疗（培美曲塞+铂类）', complication: '无', operDate: '2026-10-13', recordTime: '2026-10-15 10:30', recorder: '谢病程', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '浸润性腺癌', dischargeDiag: '左肺下叶恶性肿瘤', leaveWay: '医嘱离院',},
    /* 缺并发症 + 缺记录人 */
    { id: 'DC-20261021-0010', patientId: 'P-31010', patientName: '徐勇', cancerType: '结直肠', surgery: '姑息性切除', therapy: '靶向治疗（贝伐珠单抗）', complication: '', operDate: '2026-10-19', recordTime: '2026-10-21 13:00', recorder: '', anesMode: '全身麻醉', healingGrade: '', pathDiag: '升结肠腺癌', dischargeDiag: '升结肠恶性肿瘤', leaveWay: '医嘱离院',},
    { id: 'DC-20261025-0011', patientId: 'P-31011', patientName: '高峰', cancerType: '胃', surgery: '根治性切除', therapy: '术后辅助化疗（FOLFOX）', complication: '无', operDate: '2026-10-23', recordTime: '2026-10-25 09:15', recorder: '高病程', qcState: '校验通过', anesMode: '全身麻醉', healingGrade: '甲级愈合', pathDiag: '贲门腺癌', dischargeDiag: '贲门恶性肿瘤', leaveWay: '医嘱离院',},
    /* 缺手术日期 + 病理诊断报告日期晚于记录（时序矛盾） */
    { id: 'DC-20261028-0012', patientId: 'P-31012', patientName: '吕婷', cancerType: '肺', surgery: '活检', therapy: '未开始', complication: '无', operDate: '', recordTime: '2026-10-28 15:40', recorder: '吕病程', anesMode: '局部麻醉', healingGrade: '非手术切口', pathDiag: '', dischargeDiag: '右肺中叶恶性肿瘤', leaveWay: '医嘱离院',}
  ];

  /* ==================== 种子：病程模板（11 条，10 癌种全覆盖 + 肺癌旧版过渡） ==================== */
  /* 字段：id / name / cancerTypes 癌种适用范围 / version / state 启用状态 /
     dynamicFields 动态字段配置 [{show,condField,op,value}] / defaults 默认值规则 {字段:默认值} /
     hiddenFields 隐藏的标准字段（空 = 全部显示） */
  var seedTemplates = [
    {
      id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
      dynamicFields: [
        /* 根治性切除才需要看切口愈合等级；活检/未手术不适用 */
        { show: '切口愈合等级', condField: '手术方式', op: '不等于', value: '活检', action: '显示' }
      ],
      defaults: [ { field: 'therapy', text: '未开始' }, { field: 'complication', text: '无' } ],
      hiddenFields: [],
      updatedAt: '2026-09-20', desc: '适用于肺癌根治性切除术后的病程记录。'
    },
    {
      id: 'DCT-02', name: '肺癌姑息治疗病程模板', cancerTypes: ['肺'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-08-15', desc: '适用于晚期肺癌姑息治疗与随访期病程记录。'
    },
    {
      id: 'DCT-03', name: '乳腺癌改良根治病程模板', cancerTypes: ['乳腺'], version: 2, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-09-28', desc: '适用于乳腺癌改良根治术后的病程记录。'
    },
    {
      id: 'DCT-04', name: '消化道肿瘤通用病程模板', cancerTypes: ['结直肠', '胃'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' } ],
      hiddenFields: [],
      updatedAt: '2026-07-12', desc: '结直肠癌 / 胃癌通用病程模板。'
    },
    {
      id: 'DCT-06', name: '肝癌切除术病程模板', cancerTypes: ['肝'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-07-20', desc: '肝癌切除术后专用病程模板。'
    },
    {
      id: 'DCT-07', name: '宫颈癌根治术后病程模板', cancerTypes: ['宫颈'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-08-02', desc: '宫颈癌根治性切除术后专用病程模板。'
    },
    {
      id: 'DCT-05', name: '肺癌病程模板（旧版）', cancerTypes: ['肺'], version: 1, state: '停用',
      dynamicFields: [],
      defaults: [ { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-03-01', desc: '已被 DCT-01 v3 取代，保留用于历史病程追溯（停用状态）。'
    },
    /* 与六大绩效质控癌种目录对齐后新增的 4 个癌种模板：
       癌种目录扩到 10 个，每个癌种都要有可套用的启用模板，否则该癌种的病程
       取不到模板（字段显示 / 联动 / 默认值全部失效）。 */
    {
      id: 'DCT-08', name: '食管癌根治病程模板', cancerTypes: ['食管'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-09-05', desc: '食管癌根治性切除术后专用病程模板。'
    },
    {
      id: 'DCT-09', name: '甲状腺癌手术病程模板', cancerTypes: ['甲状腺'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-09-05', desc: '甲状腺癌手术（含腺叶切除 / 全切）术后病程模板。'
    },
    {
      id: 'DCT-10', name: '前列腺癌根治病程模板', cancerTypes: ['前列腺'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-09-05', desc: '前列腺癌根治性切除术后专用病程模板。'
    },
    {
      id: 'DCT-11', name: '肾癌切除术病程模板', cancerTypes: ['肾'], version: 1, state: '启用',
      dynamicFields: [],
      defaults: [ { field: 'complication', text: '无' }, { field: 'therapy', text: '未开始' } ],
      hiddenFields: [],
      updatedAt: '2026-09-05', desc: '肾癌根治性 / 部分切除术后专用病程模板。'
    }
  ];

  /* ==================== 种子：关联实体（模拟外部系统） ==================== */
  /* TNM 分期记录：同一患者可有多个版本（用于"分期版本不一致"校验） */
  var seedTnm = [
    { id: 'TNM-20260808-01', patientId: 'P-31001', tnm: 'cT1bN0M0', stage: 'IA', version: 1, assessedAt: '2026-08-08' },
    { id: 'TNM-20260816-01', patientId: 'P-31002', tnm: 'cT1N0M0', stage: 'IA', version: 1, assessedAt: '2026-08-16' },
    { id: 'TNM-20260828-01', patientId: 'P-31003', tnm: 'cT3N1M0', stage: 'IIIB', version: 1, assessedAt: '2026-08-28' },
    { id: 'TNM-20260911-01', patientId: 'P-31004', tnm: 'cT2N1M0', stage: 'IIA', version: 1, assessedAt: '2026-09-11' },
    { id: 'TNM-20260920-01', patientId: 'P-31005', tnm: 'cT3N0M0', stage: 'IIB', version: 1, assessedAt: '2026-09-20' },
    { id: 'TNM-20260930-02', patientId: 'P-31005', tnm: 'cT4aN2M0', stage: 'IIIC', version: 2, assessedAt: '2026-09-30' },
    { id: 'TNM-20260929-01', patientId: 'P-31006', tnm: 'cT2N0M0', stage: 'IB', version: 1, assessedAt: '2026-09-29' },
    { id: 'TNM-20261020-02', patientId: 'P-31006', tnm: 'cT3N1M0', stage: 'IIIA', version: 2, assessedAt: '2026-10-20' },
    { id: 'TNM-20260916-01', patientId: 'P-31007', tnm: 'cT2N1M0', stage: 'IIB', version: 1, assessedAt: '2026-09-16' },
    { id: 'TNM-20261009-01', patientId: 'P-31008', tnm: 'cT2N0M0', stage: 'IB', version: 1, assessedAt: '2026-10-09' },
    { id: 'TNM-20261012-01', patientId: 'P-31009', tnm: 'cT1aN0M0', stage: 'IA1', version: 1, assessedAt: '2026-10-12' },
    { id: 'TNM-20261017-01', patientId: 'P-31010', tnm: 'cT3N1M0', stage: 'IIIB', version: 1, assessedAt: '2026-10-17' },
    { id: 'TNM-20261021-01', patientId: 'P-31011', tnm: 'cT3N0M0', stage: 'IIB', version: 1, assessedAt: '2026-10-21' },
    { id: 'TNM-20261026-01', patientId: 'P-31012', tnm: 'cT1bN0M0', stage: 'IA', version: 1, assessedAt: '2026-10-26' }
  ];
  var seedPaths = [
    { id: 'BL-20260811-0031', patientId: 'P-31001', histo: '8140/3', histoName: '浸润性腺癌', reportAt: '2026-08-11' },
    { id: 'BL-20260818-0044', patientId: 'P-31002', histo: '8500/3', histoName: '浸润性导管癌', reportAt: '2026-08-18' },
    { id: 'BL-20260901-0017', patientId: 'P-31003', histo: '8140/3', histoName: '腺癌', reportAt: '2026-09-01' },
    { id: 'BL-20260914-0062', patientId: 'P-31004', histo: '8070/3', histoName: '鳞状细胞癌', reportAt: '2026-09-14' },
    { id: 'BL-20260820-0038', patientId: 'P-31006', histo: '8170/3', histoName: '肝细胞癌', reportAt: '2026-08-20' },
    { id: 'BL-20260927-0028', patientId: 'P-31007', histo: '8500/3', histoName: '浸润性导管癌', reportAt: '2026-09-27' },
    { id: 'BL-20261007-0059', patientId: 'P-31008', histo: '8070/3', histoName: '鳞状细胞癌', reportAt: '2026-10-07' },
    { id: 'BL-20261013-0067', patientId: 'P-31009', histo: '8140/3', histoName: '浸润性腺癌', reportAt: '2026-10-13' },
    { id: 'BL-20261024-0052', patientId: 'P-31011', histo: '8140/3', histoName: '腺癌', reportAt: '2026-10-24' },
    { id: 'BL-20261102-0071', patientId: 'P-31012', histo: '8140/3', histoName: '浸润性腺癌', reportAt: '2026-11-02' }
  ];
    /* 用药记录：字段口径对齐《江西省全民健康信息平台数据接口规范 V3.1》
     治疗记录-用药（treatment_drug）：药物代码 / 药物名称 / 药物用法 / 药物使用天数 / 药物不良反应标志。
     规范里没有「方案名 / 周期数 / 用药状态」节点，故不再保留这三个字段。 */
  var seedMeds = [
    { id: 'MED-20260820-01', patientId: 'P-31001', drugName: '紫杉醇', usage: '静脉滴注', days: 3, adverse: false, startAt: '2026-08-20' },
    { id: 'MED-20260905-02', patientId: 'P-31003', drugName: '奥沙利铂', usage: '静脉滴注', days: 2, adverse: true, startAt: '2026-09-05' },
    { id: 'MED-20261005-03', patientId: 'P-31006', drugName: '仑伐替尼', usage: '口服', days: 14, adverse: false, startAt: '2026-10-05' },
    { id: 'MED-20260925-04', patientId: 'P-31007', drugName: '多柔比星', usage: '静脉注射', days: 1, adverse: false, startAt: '2026-09-25' },
    { id: 'MED-20261015-05', patientId: 'P-31008', drugName: '顺铂', usage: '静脉滴注', days: 5, adverse: true, startAt: '2026-10-15' },
    { id: 'MED-20260910-09', patientId: 'P-31005', drugName: '替吉奥', usage: '口服', days: 14, adverse: false, startAt: '2026-09-10' },
    { id: 'MED-20261018-06', patientId: 'P-31009', drugName: '培美曲塞二钠', usage: '静脉滴注', days: 1, adverse: false, startAt: '2026-10-18' },
    { id: 'MED-20261022-07', patientId: 'P-31010', drugName: '贝伐珠单抗', usage: '静脉滴注', days: 1, adverse: false, startAt: '2026-10-22' },
    { id: 'MED-20261028-08', patientId: 'P-31011', drugName: '奥沙利铂', usage: '静脉滴注', days: 2, adverse: false, startAt: '2026-10-28' }
  ];

  /* ==================== 种子：关联索引（10 条，含无效关联与各类矛盾） ==================== */
  function mkLink(r) {
    return {
      id: r.id, courseId: r.courseId, tnmId: r.tnmId || '', pathId: r.pathId || '', medId: r.medId || '',
      state: r.state || '有效', invalidReason: r.invalidReason || '',
      /* 人工解绑过的字段：autoBind 不再自动补回来（否则用户删掉、下次进页又出现） */
      skip: (r.skip || []).slice()
    };
  }
  var seedLinks = [
    { id: 'DCL-001', courseId: 'DC-20260812-0001', tnmId: 'TNM-20260808-01', pathId: 'BL-20260811-0031', medId: 'MED-20260820-01' },
    { id: 'DCL-002', courseId: 'DC-20260819-0002', tnmId: 'TNM-20260816-01', pathId: 'BL-20260818-0044' },
    { id: 'DCL-003', courseId: 'DC-20260902-0003', pathId: 'BL-20260901-0017', medId: 'MED-20260905-02' },
    { id: 'DCL-004', courseId: 'DC-20260915-0004', tnmId: 'TNM-20260911-01' },
    /* 患者ID 不一致：误绑了 P-31004 的 TNM 分期给 P-31005 */
    { id: 'DCL-005', courseId: 'DC-20260928-0005', tnmId: 'TNM-20260911-01', medId: 'MED-20260910-09' },
    /* TNM 版本过期（绑定 v1，已有 v2）+ 用药状态矛盾（方案未开始，用药进行中） */
    { id: 'DCL-006', courseId: 'DC-20261003-0006', tnmId: 'TNM-20260929-01', pathId: 'BL-20260820-0038', medId: 'MED-20261005-03' },
    { id: 'DCL-007', courseId: 'DC-20261008-0007', tnmId: 'TNM-20260916-01', pathId: 'BL-20260927-0028', medId: 'MED-20260925-04' },
    /* 无效关联：误绑定他人病理诊断 */
    { id: 'DCL-008', courseId: 'DC-20261012-0008', tnmId: 'TNM-20261009-01', pathId: 'BL-20261013-0067', state: '无效', invalidReason: '误绑定他人病理诊断记录' },
    /* 缺用药关联（方案已开始，外部系统存在 MED-20261018-06 但未绑定） */
    { id: 'DCL-009', courseId: 'DC-20261015-0009', tnmId: 'TNM-20261012-01' },
    /* 病理诊断报告日期晚于病程记录（时序矛盾） */
    { id: 'DCL-010', courseId: 'DC-20261028-0012', tnmId: 'TNM-20261026-01', pathId: 'BL-20261102-0071' },
    /* 全关联（TNM + 病理 + 用药，一致性通过） */
    { id: 'DCL-011', courseId: 'DC-20261025-0011', tnmId: 'TNM-20261021-01', pathId: 'BL-20261024-0052', medId: 'MED-20261028-08' }
  ];

  /* ==================== 存储读写 ==================== */
  var MEM = { courses: null, templates: null, links: null, tnm: null, paths: null, meds: null, logs: null, linkBlock: null };
  function metaOk() { var m = lsGet(K.meta, null); return !!(m && m.schema === SCHEMA); }
  function resetAll() {
    MEM.courses = MEM.templates = MEM.links = MEM.tnm = MEM.paths = MEM.meds = MEM.logs = null;
    MEM.linkBlock = null;
    try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {}
  }
  function seedAll() {
    var courses = seedCourses.map(mkCourse);
    var templates = clone(seedTemplates);
    var links = seedLinks.map(mkLink);
    var logs = [];
    courses.forEach(function (c) { logs.push({ at: c.recordTime, courseId: c.id, patientId: c.patientId, actor: c.recorder || '系统', action: '新建病程记录', note: '来源：EMR 病程模块（演示）' }); });
    logs.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    setCourses(courses); setTemplates(templates); setLinks(links);
    setTnm(clone(seedTnm)); setPaths(clone(seedPaths)); setMeds(clone(seedMeds)); setLogs(logs);
    setLinkBlock([]);
    try { localStorage.setItem(K.meta, JSON.stringify({ schema: SCHEMA, seededAt: now() })); } catch (e) {}
    MEM.courses = courses; MEM.templates = templates; MEM.links = links;
    MEM.tnm = lsGet(K.tnm, []); MEM.paths = lsGet(K.paths, []); MEM.meds = lsGet(K.meds, []); MEM.logs = logs; MEM.linkBlock = [];
    clearLegacyScores();
  }
  function boot() {
    if (!metaOk()) { resetAll(); seedAll(); return; }
    MEM.courses = lsGet(K.courses, null); MEM.templates = lsGet(K.templates, null);
    MEM.links = lsGet(K.links, null); MEM.tnm = lsGet(K.tnm, null);
    MEM.paths = lsGet(K.paths, null); MEM.meds = lsGet(K.meds, null); MEM.logs = lsGet(K.logs, null);
    MEM.linkBlock = lsGet(K.linkBlock, []);
    if (!MEM.courses || !MEM.templates || !MEM.links || !MEM.tnm || !MEM.paths || !MEM.meds || !MEM.logs) { resetAll(); seedAll(); return; }
    clearLegacyScores();
  }
  boot();
  function coursesArr() { return MEM.courses || (MEM.courses = lsGet(K.courses, [])); }
  function templatesArr() { return MEM.templates || (MEM.templates = lsGet(K.templates, [])); }
  function linksArr() { return MEM.links || (MEM.links = lsGet(K.links, [])); }
  function tnmArr() { return MEM.tnm || (MEM.tnm = lsGet(K.tnm, [])); }
  function pathsArr() { return MEM.paths || (MEM.paths = lsGet(K.paths, [])); }
  function medsArr() { return MEM.meds || (MEM.meds = lsGet(K.meds, [])); }
  function logsArr() { return MEM.logs || (MEM.logs = lsGet(K.logs, [])); }
  function linkBlockArr() { return MEM.linkBlock || (MEM.linkBlock = lsGet(K.linkBlock, [])); }
  function setLinkBlock(v) { MEM.linkBlock = v; lsSet(K.linkBlock, v); }
  function setCourses(v) { MEM.courses = v; lsSet(K.courses, v); }
  function setTemplates(v) { MEM.templates = v; lsSet(K.templates, v); }
  function setLinks(v) { MEM.links = v; lsSet(K.links, v); }
  function setTnm(v) { MEM.tnm = v; lsSet(K.tnm, v); }
  function setPaths(v) { MEM.paths = v; lsSet(K.paths, v); }
  function setMeds(v) { MEM.meds = v; lsSet(K.meds, v); }
  function setLogs(v) { MEM.logs = v; lsSet(K.logs, v); }
  function saveCourses() { lsSet(K.courses, coursesArr()); }
  function saveTemplates() { lsSet(K.templates, templatesArr()); }
  function saveLinks() { lsSet(K.links, linksArr()); }
  function addLog(courseId, action, note) {
    var c = courseId ? courseById(courseId) : null;
    logsArr().unshift({ at: now(), courseId: courseId || '', patientId: c ? c.patientId : '', actor: ACTOR, action: action, note: note || '' });
    setLogs(logsArr());
  }
  /* 清理旧版本遗留在浏览器存储中的评分字段，避免历史缓存继续携带已取消的数据。 */
  function clearLegacyScores() {
    var changed = false;
    coursesArr().forEach(function (c) {
      if (Object.prototype.hasOwnProperty.call(c, 'score')) { delete c.score; changed = true; }
    });
    if (changed) saveCourses();
  }

  /* ==================== 闭环判定 ==================== */
  /* 复校：按当前数据重算问题清单，并按 D6 自动标记「需重新审核」：
       · 发现字段缺失 / 逻辑矛盾 / 记录滞后（阻塞项）且状态还不是「需重新审核」→ 自动标记并通知记录人
       · 阻塞项清零后状态不动，等质控员点「审核通过」确认闭环（人工确认，系统不自动放行）
     这就是 D6 的「系统自动标记并通知」，不需要人工去点「标记重审」。 */
  function reconcile(c, opt) {
    opt = opt || {};
    var issues = checkCourse(c);
    var blocking = issues.filter(function (x) { return x.level === '矛盾' || x.level === '缺失'; });
    var before = c.qcState, changed = false;
    if (blocking.length) {
      /* 已标记但通知信息不全（无时间/无责任人/无原因）也要补齐：
         否则「需重新审核」只是一句状态，责任人收不到通知，闭环就断了 */
      var manualHold = c.reauditSource === 'manual' || /^人工驳回：/.test(c.reauditNote || '');
      if (before !== '需重新审核') {
        c.qcState = '需重新审核';
        changed = true;
      }
      if (!manualHold) {
        var sysNote = '系统校验发现 ' + blocking.length + ' 项阻塞问题：' + blocking.slice(0, 2).map(function (x) { return x.detail; }).join('；');
        if (c.reauditNote !== sysNote) { c.reauditNote = sysNote; changed = true; }
        if (c.reauditSource !== 'system') { c.reauditSource = 'system'; changed = true; }
      }
      if (!c.reauditAt) { c.reauditAt = now(); changed = true; }
      /* 通知责任人：记录人就是这条病程的责任人；未填时留空由页面提示补录 */
      if (!opt.keepOwner && !c.reauditBy) { c.reauditBy = c.recorder || ''; changed = true; }
      /* 通知责任人：真实系统里对应站内信/待办推送；此处落一条可追溯的通知留痕，避免只改状态不通知 */
      var notifyTo = c.reauditBy || c.recorder || '质控管理员（记录人未填，转交管理员）';
      if (c.reauditNotifyTo !== notifyTo) {
        c.reauditNotifyTo = notifyTo;
        addLog(c.id, '通知责任人重新审核', '通知对象：' + notifyTo + '；原因：' + c.reauditNote);
        changed = true;
      }
    }
    return { issues: issues, blocking: blocking, changed: changed, from: before, to: c.qcState, tpl: completeness(c).tpl };
  }

  /* ==================== 病程记录操作（页签①） ==================== */
  /* 进入页面时自动复校（不是按钮动作）：把问题数、状态一致性刷新到最新。
     校验是系统后台行为，用户不需要「点一下才开始校验」；返回汇总供页面提示。 */
  function reconcileAll() {
    var courses = coursesArr();
    var downgraded = 0, issueCount = 0;
    courses.forEach(function (c) {
      var rec = reconcile(c);
      if (rec.changed) downgraded++;
      c.issueCount = rec.issues.length;
      issueCount += rec.issues.length;
    });
    saveCourses();
    return { courses: courses.length, downgraded: downgraded, issues: issueCount };
  }

  /* D6 的标记由 reconcile 自动完成（系统发现错误即标记并通知责任人），不再提供人工标记入口 */
  /* 某病程的「当前模板 + 动态字段显示状态」，详情页与表单共用 */
  /* 新建空白模板（管理员为新增癌种创建专用模板）：未指定癌种时默认首个；字段显示/联动/默认值保存后仍可在编辑弹窗中配置 */
  function createTemplate() {
    return {
      id: '', name: '', cancerTypes: [], version: 1, state: '停用',
      dynamicFields: [], defaults: [], hiddenFields: [], detailHidden: [], desc: '', updatedAt: today()
    };
  }
  function templateView(c) {
    var tpl = templateFor(c);
    if (!tpl) return { tpl: null, fields: [], inactive: [] };
    var fields = activeDynamicFields(c, tpl);
    var inactive = (tpl.dynamicFields || []).filter(function (d) {
      return !fields.some(function (f) { return f.rule === d; });
    }).map(function (d) {
      var key = ruleTargetKey(d);
      return { label: d.show, rule: d, reason: TPL_FIELDS.indexOf(key) < 0 ? '该字段未接入病程表单（仅提示规则）' : '条件不满足（' + d.condField + d.op + '「' + d.value + '」）' };
    });
    return { tpl: tpl, fields: fields, inactive: inactive };
  }

  /* ==================== 模板配置操作（页签②） ==================== */
  /* 模板规则校验：动态字段/默认值里出现未接入病程表单的字段时，保存即报错，
     避免「规则配置了但永远不生效」这类假配置。 */
  function validateTemplate(tpl) {
    var errs = [];
    if (!tpl.name || !String(tpl.name).trim()) errs.push({ field: 'name', msg: '请填写模板名称' });
    if (!tpl.cancerTypes || !tpl.cancerTypes.length) errs.push({ field: 'cancerTypes', msg: '请至少选择一个癌种适用范围' });
    var dup = {};
    (tpl.dynamicFields || []).forEach(function (d, i) {
      var key = ruleTargetKey(d);
      var tag = '第 ' + (i + 1) + ' 条规则';
      /* 被控制显示的字段必须在「字段显示」清单里，否则配了也不会生效 */
      if (TPL_FIELDS.indexOf(key) < 0) errs.push({ field: 'dyn', msg: tag + '要显示的字段「' + d.show + '」不在模板字段清单内，可选：' + TPL_FIELDS.map(function (k) { return tplFieldLabel(k); }).join('、') });
      if (OPS.indexOf(d.op) < 0) errs.push({ field: 'dyn', msg: tag + '的关系「' + d.op + '」不支持，可选：' + OPS.join(' / ') });
      if (RULE_ACTIONS.indexOf(d.action || '显示') < 0) errs.push({ field: 'dyn', msg: tag + '的动作只能是 ' + RULE_ACTIONS.join(' / ') });
      var ckey = fieldKeyOf(d.condField) || (FIELD_CN[d.condField] ? d.condField : '');
      if (TPL_FIELDS.indexOf(ckey) < 0) errs.push({ field: 'dyn', msg: tag + '的条件字段「' + d.condField + '」不在模板字段清单内' });
      /* 只有 等于/不等于 才需要条件值，且必须是该条件字段的合法取值 */
      if (OPS_NEED_VALUE.indexOf(d.op) >= 0) {
        var val = String(d.value == null ? '' : d.value).trim();
        if (!val) errs.push({ field: 'dyn', msg: tag + '条件值未选择' });
        else {
          var allowed = ckey ? optionsOf(ckey) : [];
          if (allowed.length && allowed.indexOf(val) < 0) {
            errs.push({ field: 'dyn', msg: tag + '条件值「' + val + '」不是「' + d.condField + '」的可选值，可选：' + allowed.join(' / ') });
          }
        }
      }
      if (key) {
        var sig = key + '|' + (d.action || '显示');
        if (dup[sig]) errs.push({ field: 'dyn', msg: '字段「' + tplFieldLabel(key) + '」的同类规则重复配置' });
        dup[sig] = 1;
      }
    });
    /* 默认展示内容规则：字段必须在模板字段清单里，且同字段不重复 */
    var defSeen = {};
    defaultRules(tpl).forEach(function (r, i) {
      /* 默认展示内容只针对「① 字段显示」里的字段：这些才是详情页上会呈现的标准字段 */
      if (TPL_CORE_FIELDS.indexOf(r.field) < 0) {
        errs.push({ field: 'def', msg: '第 ' + (i + 1) + ' 条默认展示规则的字段「' + r.field + '」不在字段显示清单内' });
        return;
      }
      if (!String(r.text || '').trim()) errs.push({ field: 'def', msg: '第 ' + (i + 1) + ' 条默认展示规则（' + tplFieldLabel(r.field) + '）未填写展示内容' });
      if (defSeen[r.field]) errs.push({ field: 'def', msg: '字段「' + tplFieldLabel(r.field) + '」的默认展示内容重复配置' });
      defSeen[r.field] = 1;
    });
    (tpl.hiddenFields || []).forEach(function (k) {
      if (TPL_FIELDS.indexOf(k) < 0) errs.push({ field: 'hide', msg: '隐藏字段「' + k + '」不在标准字段范围内' });
    });
    (tpl.detailHidden || []).forEach(function (label) {
      /* 历史模板里已移除字段（如 03 诊疗过程对齐画像后去掉的「首次治疗日期」等）视为过期残留，忽略不报错 */
      if (DETAIL_FIELDS.indexOf(label) < 0 && LEGACY_DETAIL_FIELDS.indexOf(label) < 0) errs.push({ field: 'detailHide', msg: '详情页隐藏字段「' + label + '」不在详情页字段清单内' });
    });
    return errs;
  }
  /* 同一癌种同一时刻只允许一个启用版本：启用新版时自动停用同癌种其它启用模板 */
  function supersedeSiblings(t) {
    var closed = [];
    templatesArr().forEach(function (o) {
      if (o.id === t.id || o.state !== '启用') return;
      var overlap = (o.cancerTypes || []).some(function (c) { return (t.cancerTypes || []).indexOf(c) >= 0; });
      if (overlap) { o.state = '停用'; o.updatedAt = today(); closed.push(o.id); }
    });
    return closed;
  }
  function saveTemplate(tpl) {
    var errs = validateTemplate(tpl);
    if (errs.length) return { ok: false, msg: errs[0].msg, errors: errs, field: errs[0].field };
    var list = templatesArr();
    if (tpl.id) {
      var old = list.filter(function (t) { return t.id === tpl.id; })[0];
      if (!old) return { ok: false, msg: '模板不存在' };
      var beforeState = old.state, beforeVer = old.version, beforeHidden = clone(old.hiddenFields || []);
      Object.keys(tpl).forEach(function (k) { if (k !== 'id') old[k] = tpl[k]; });
      /* 默认展示内容若挂在被隐藏字段上等于死配置（字段不出现），保存时剥掉 */
      if (Array.isArray(old.defaults)) {
        old.defaults = old.defaults.filter(function (r) { return r && r.field && !fieldHidden(old, r.field); });
      }
      old.updatedAt = today();
      var closed2 = old.state === '启用' ? supersedeSiblings(old) : [];
      setTemplates(list);
      addLog('', '编辑病程模板', old.id + ' · ' + old.name +
        ' v' + beforeVer + '→v' + old.version + '；状态 ' + beforeState + '→' + old.state +
        '；完整性字段显示 ' + (beforeHidden.join('/') || '全部') + '→' + ((old.hiddenFields || []).join('/') || '全部') +
        '；联动规则 ' + (old.dynamicFields || []).length + ' 条；默认展示 ' + defaultRules(old).length + ' 条' +
        (closed2.length ? '；同癌种旧版本自动停用：' + closed2.join('、') : ''));
      return { ok: true, msg: '模板已保存（' + old.id + ' v' + old.version + '）' + (closed2.length ? '，同癌种旧版本已自动停用' : ''), closed: closed2, tpl: old };
    }
    var maxNo = 0;
    list.forEach(function (t) { var n = parseInt(String(t.id).replace('DCT-', ''), 10); if (n > maxNo) maxNo = n; });
    tpl.id = 'DCT-' + String(maxNo + 1).padStart(2, '0');
    tpl.version = Number(tpl.version) || 1;
    tpl.state = tpl.state || '停用';
    tpl.updatedAt = today();
    var closed3 = tpl.state === '启用' ? supersedeSiblings(tpl) : [];
    list.push(tpl); setTemplates(list);
    addLog('', '新建病程模板', tpl.id + ' · ' + tpl.name + '（' + (tpl.cancerTypes || []).join('/') + '）' + (closed3.length ? '；同癌种旧版本自动停用：' + closed3.join('、') : ''));
    return { ok: true, msg: '模板已创建（' + tpl.id + '，' + (tpl.state === '启用' ? '已启用' : '默认停用') + '）', tpl: tpl };
  }
  function toggleTemplate(id) {
    var t = templatesArr().filter(function (x) { return x.id === id; })[0];
    if (!t) return null;
    var closed = [];
    if (t.state === '停用') {
      var errs = validateTemplate(t);
      if (errs.length) return { error: errs[0].msg };
      t.state = '启用';
      closed = supersedeSiblings(t);
    } else {
      t.state = '停用';
    }
    t.updatedAt = today(); saveTemplates();
    addLog('', (t.state === '启用' ? '启用' : '停用') + '病程模板', id + ' · ' + t.name + ' v' + t.version + (closed.length ? '；同癌种旧版本自动停用：' + closed.join('、') : ''));
    return { state: t.state, closed: closed };
  }
  /* 模板一经启用于病程，停用不影响历史记录（记录自身留有 tplId，复校仍按其规则计算），
     删除前必须确认没有病程引用。 */
  function deleteTemplate(id) {
    var list = templatesArr(), idx = list.findIndex(function (t) { return t.id === id; });
    if (idx < 0) return { ok: false, msg: '模板不存在' };
    if (list[idx].state === '启用') return { ok: false, msg: '启用中的模板不可删除，请先停用' };
    var used = coursesArr().filter(function (c) { return c.tplId === id; });
    if (used.length) return { ok: false, msg: '该模板已被 ' + used.length + ' 份病程引用，不可删除（保留用于历史复校）', used: used.map(function (c) { return c.id; }) };
    var old = list[idx]; list.splice(idx, 1); setTemplates(list);
    addLog('', '删除病程模板', old.id + ' · ' + old.name);
    return { ok: true, msg: '模板已删除' };
  }
  /* 复制现有模板生成新版本（T7）：版本号 +1，新版本默认停用待启用 */
  function copyTemplate(id) {
    var list = templatesArr();
    var src = list.filter(function (t) { return t.id === id; })[0];
    if (!src) return { ok: false, msg: '模板不存在' };
    var maxNo = 0;
    list.forEach(function (t) { var n = parseInt(String(t.id).replace('DCT-', ''), 10); if (n > maxNo) maxNo = n; });
    var nv = clone(src);
    nv.id = 'DCT-' + String(maxNo + 1).padStart(2, '0');
    nv.name = src.name.replace(/（旧版）$/, '').replace(/ V\d+$/, '') + ' V' + (Number(src.version) + 1);
    nv.version = Number(src.version) + 1;
    nv.state = '停用';
    nv.updatedAt = today();
    list.push(nv); setTemplates(list);
    addLog('', '复制模板生成新版本', src.id + ' → ' + nv.id + '（v' + nv.version + '，默认停用，启用前请核对字段）');
    return { ok: true, msg: '已复制生成 ' + nv.id + '（v' + nv.version + '），请核对后启用', tpl: nv };
  }
  function templatesOfCancer(cancer) {
    return templatesArr().filter(function (t) { return t.state === '启用' && (t.cancerTypes || []).indexOf(cancer) >= 0; });
  }

  /* ==================== 人工审核（质控闭环的出口） ====================
     系统只负责「发现问题 → 自动标记需重新审核」（reconcile 里做）；「整改完成、复核通过」
     必须由质控员确认，不能让系统自己放行。本组接口就是这个人工出口。

     流转（QC_FLOW）：
       待质控 / 需重新审核 → 人工通过（校验通过）或人工驳回（需重新审核）
       校验通过 → 不可人工驳回；仅当系统复校发现新的阻塞问题时自动退回「需重新审核」

     人工质控结果单独保存在 qcResult / qcOpinion / qcReviewer / qcReviewedAt；
     重审原因与责任人通知保存在 reaudit* 字段，两者互不覆盖。
     关键约束：置「校验通过」前必须重新算一遍阻塞项，有阻塞就不许放行。 */
  function blockedOf(c) {
    return checkCourse(c).filter(function (x) { return x.level === '矛盾' || x.level === '缺失'; });
  }
  function reviewCourse(courseId, opt) {
    opt = opt || {};
    var c = courseById(courseId);
    if (!c) return { ok: false, msg: '病程记录不存在' };
    var target = opt.to || '校验通过';
    if (target !== '校验通过') return { ok: false, msg: '审核通过仅支持转为「校验通过」' };
    if ((QC_FLOW[c.qcState] || []).indexOf(target) < 0) {
      return { ok: false, msg: '当前状态「' + c.qcState + '」不能审核通过' };
    }
    var blocking = blockedOf(c);
    if (blocking.length) {
      return {
        ok: false, blocking: blocking.length,
        msg: '仍有 ' + blocking.length + ' 项阻塞问题（' + blocking.slice(0, 2).map(function (x) { return x.detail; }).join('；') + '），不能通过'
      };
    }
    var note = String(opt.note || '').trim();
    if (!note) return { ok: false, msg: '请填写审核意见' };
    var before = c.qcState, at = now(), actor = opt.actor || ACTOR;
    c.qcState = target;
    /* 人工质控结果独立落库：系统后续复校只改 reauditNote / 状态，不会覆盖已填写的质控意见 */
    c.qcOpinion = note;
    c.qcResult = '通过';
    c.qcReviewer = actor;
    c.qcReviewedAt = at;
    /* 当前问题已清零并经人工复核，清除上一轮系统重审留痕，下一次发现问题可重新触发通知 */
    c.reauditNote = ''; c.reauditSource = ''; c.reauditAt = ''; c.reauditBy = ''; c.reauditNotifyTo = '';
    saveCourses();
    addLog(courseId, '人工审核通过：' + before + ' → ' + target,
      '质控意见：' + note + '（阻塞问题 0 项）');
    return { ok: true, from: before, to: target, note: c.qcOpinion, msg: '审核通过，质控意见已记录' };
  }
  function rejectCourse(courseId, note, opt) {
    opt = opt || {};
    var c = courseById(courseId);
    if (!c) return { ok: false, msg: '病程记录不存在' };
    if (c.qcState !== '待质控' && c.qcState !== '需重新审核') {
      return { ok: false, msg: '当前状态「' + c.qcState + '」已审核通过，不可再驳回重审' };
    }
    var txt = String(note || '').trim();
    if (!txt) return { ok: false, msg: '请填写驳回原因' };
    var before = c.qcState, at = now(), actor = opt.actor || ACTOR;
    var notifyTo = c.recorder || '质控管理员（记录人未填，转交管理员）';
    c.qcState = '需重新审核';
    c.qcOpinion = txt;
    c.qcResult = '驳回重审';
    c.qcReviewer = actor;
    c.qcReviewedAt = at;
    c.reauditSource = 'manual';
    c.reauditNote = '人工驳回：' + txt;
    c.reauditAt = at;
    c.reauditBy = c.recorder || '';
    c.reauditNotifyTo = notifyTo;
    saveCourses();
    addLog(courseId, '人工驳回：' + before + ' → 需重新审核', '质控意见：' + txt);
    addLog(courseId, '通知责任人重新审核', '通知对象：' + notifyTo + '；原因：' + c.reauditNote);
    return { ok: true, from: before, to: c.qcState, note: c.qcOpinion, msg: '已驳回重审，质控意见已记录' };
  }
  /* 列表/详情共用的审核入口：校验通过后只读查看；其余状态均可进入「质控」弹窗（填写意见后通过或驳回） */
  function reviewActionsOf(c) {
    if (!c) return [];
    if (c.qcState === '校验通过') return [{ key: 'view', label: '查看质控', enabled: true, reason: '' }];
    var blocking = blockedOf(c).length;
    return [{ key: 'qc', label: '质控', enabled: true, reason: '' }];
  }

  /* ==================== 关联数据操作（详情页「该病程的全部关联数据」卡） ==================== */
  var LINK_LABEL = { tnmId: 'TNM分期记录', pathId: '病理诊断', medId: '用药记录' };
  var LINK_FIELDS = ['tnmId', 'pathId', 'medId'];
  /* 关联任何写操作后都复校一次：质控状态必须跟着数据走，否则「绑完不用改状态」的假闭环 */
  function recheckAfterLink(courseId, action, note) {
    var c = courseById(courseId);
    if (!c) return { changed: false };
    var rec = reconcile(c);
    saveCourses();
    if (rec.changed) {
      addLog(courseId, '复校自动标记为需重新审核', rec.to === '需重新审核' ? c.reauditNote : action + '：' + note);
    } else {
      addLog(courseId, '复校', action + '（阻塞问题 ' + rec.blocking.length + ' 项）');
    }
    return rec;
  }
  /* 自动绑定（R1/R2/R3 的实现口径）：
     「接收并绑定当前病程与对应的 TNM / 病理 / 用药记录」是系统行为——
     按患者ID从外部系统数据里匹配，同名患者只有一条时直接绑上，多条时取最新版本（TNM 取最高版本）。
     不需要人工点「+ 绑定X」再选下拉；人工介入只保留 R7「删除误建的无效关联」。 */
  function autoBind(courseId) {
    var c = courseById(courseId);
    if (!c) return { ok: false, msg: '病程记录不存在' };
    /* 管理员删除过无效关联的病程不再自动补建关联，避免刷新后“删了又出现”；
       只挡自动绑定，管理员仍可通过详情页「+ 添加」手工重选。 */
    if (linkBlockArr().indexOf(courseId) >= 0) {
      return { ok: true, picked: [], link: linksArr().filter(function (x) { return x.courseId === courseId; })[0] || null, blocked: true };
    }
    var links = linksArr();
    var link = links.filter(function (x) { return x.courseId === courseId; })[0];
    if (!link) {
      var maxNo = 0;
      links.forEach(function (x) { var n = parseInt(String(x.id).replace('DCL-', ''), 10); if (n > maxNo) maxNo = n; });
      link = mkLink({ id: 'DCL-' + String(maxNo + 1).padStart(3, '0'), courseId: courseId });
      links.push(link);
    }
    /* 无效关联（历史误绑）保留给管理员在详情页删除或人工重选，
       系统自动绑定不得把它补成「有效」，否则 R7 的删除入口永远不会出现；
       setLinkField 的人工重新选择会把 state 恢复为有效（视为已修正）。 */
    if (link.state === '无效') return { ok: true, picked: [], link: link };
    var picked = [];
    /* 人工解绑过的字段不再自动补绑：否则用户在详情页删掉，下次进页又出现 */
    var skip = link.skip || (link.skip = []);
    function skipOf(f) { return skip.indexOf(f) >= 0; }
    /* TNM：该患者最新版本（版本号最大） */
    var tnms = tnmArr().filter(function (x) { return x.patientId === c.patientId; })
      .sort(function (a, b) { return Number(b.version) - Number(a.version); });
    if (!link.tnmId && !skipOf('tnmId') && tnms.length) { link.tnmId = tnms[0].id; picked.push('TNM分期 ' + tnms[0].id); }
    /* 病理：该患者最新签发的报告 */
    var paths = pathsArr().filter(function (x) { return x.patientId === c.patientId; })
      .sort(function (a, b) { return String(b.reportAt).localeCompare(String(a.reportAt)); });
    if (!link.pathId && !skipOf('pathId') && paths.length) { link.pathId = paths[0].id; picked.push('病理诊断 ' + paths[0].id); }
    /* 用药：该患者最近一条记录（进行中优先） */
    var meds = medsArr().filter(function (x) { return x.patientId === c.patientId; })
      .sort(function (a, b) { return String(b.startAt || '').localeCompare(String(a.startAt || '')); });
    if (!link.medId && !skipOf('medId') && meds.length) { link.medId = meds[0].id; picked.push('用药记录 ' + meds[0].id); }
    if (picked.length) {
      link.state = '有效'; link.invalidReason = '';
      setLinks(links);
      addLog(courseId, '自动绑定关联数据', picked.join('；'));
    }
    return { ok: true, picked: picked, link: link };
  }
  /* 全部病程自动绑定：进入页面时随复校一起跑，保证「关联关系」始终由系统维护 */
  function autoBindAll() {
    var picked = 0;
    coursesArr().forEach(function (c) {
      var r = autoBind(c.id);
      if (r.picked && r.picked.length) picked += r.picked.length;
    });
    return { bound: picked };
  }

  /* 删除关联关系（R7）：整条移除并留痕 */
  function removeLink(linkId, reason) {
    var links = linksArr(), idx = links.findIndex(function (x) { return x.id === linkId; });
    if (idx < 0) return { ok: false, msg: '关联记录不存在' };
    var old = links[idx];
    links.splice(idx, 1); setLinks(links);
    /* R7：只有管理员删除“无效关联”时才写入不再自动补建标记；
       删除有效关联仍沿用自动按患者ID重建（F8 闭环）。 */
    if (old.state === '无效') {
      var blockedNow = linkBlockArr();
      if (blockedNow.indexOf(old.courseId) < 0) { blockedNow.push(old.courseId); setLinkBlock(blockedNow); }
    }
    addLog(old.courseId, '删除关联关系', old.id + '（' + (reason || '无效关联') + '）');
    var rec = recheckAfterLink(old.courseId, '删除关联关系', old.id);
    return { ok: true, recheck: rec, msg: '关联关系已删除；已复校（剩余 ' + rec.blocking.length + ' 项阻塞问题）' };
  }

  /* ---------------------------------------------------------------- 单条关联的增删（详情页「该病程的全部关联数据」用）
     与 R7 的区别：removeLink 删整条关联记录（三类一起消失）；
     这里只解绑**其中一个字段**，其余两类保留 —— 详情页是按「TNM / 病理 / 用药」
     一条一条操作的，删一条不该把另外两条也带走。 */

  /* 该病程可选的关联对象（按患者ID过滤，排除已被占用的） */
  function linkCandidates(courseId, field) {
    var c = courseById(courseId);
    if (!c || LINK_FIELDS.indexOf(field) < 0) return [];
    var arr = field === 'tnmId' ? tnmArr() : field === 'pathId' ? pathsArr() : medsArr();
    var list = arr.filter(function (x) { return x.patientId === c.patientId; });
    if (field === 'tnmId') list = list.sort(function (a, b) { return Number(b.version) - Number(a.version); });
    if (field === 'pathId') list = list.sort(function (a, b) { return String(b.reportAt).localeCompare(String(a.reportAt)); });
    if (field === 'medId') list = list.sort(function (a, b) {
      /* 最近的用药在前：按开始日期倒序（用药记录已无「状态」字段，不能按进行中排序） */
      return String(b.startAt || '').localeCompare(String(a.startAt || ''));
    });
    return list.map(function (x) {
      return {
        id: x.id,
        label: field === 'tnmId' ? x.id + ' · ' + x.tnm + ' · ' + x.stage + ' 期 · v' + x.version
          : field === 'pathId' ? x.id + ' · ' + x.histoName + '（' + x.histo + '）· ' + x.reportAt
            : x.id + ' · ' + x.drugName + ' · ' + x.usage + ' · ' + x.days + ' 天' + (x.adverse ? ' · 有不良反应' : '')
      };
    });
  }

  /* 绑定/更换单个关联字段。传空 id 等于解绑该字段。
     `manual` 为 true 时留痕写「人工绑定」，与系统自动绑定区分开。 */
  function setLinkField(courseId, field, entId, opt) {
    opt = opt || {};
    var c = courseById(courseId);
    if (!c) return { ok: false, msg: '病程记录不存在' };
    if (LINK_FIELDS.indexOf(field) < 0) return { ok: false, msg: '不支持的关联类型' };
    entId = String(entId || '').trim();
    /* 只能绑该患者的记录：跨患者绑定会立刻被一致性校验判为矛盾，
       在入口处拦住比事后报警更有用 */
    if (entId) {
      var cands = linkCandidates(courseId, field);
      if (!cands.some(function (x) { return x.id === entId; })) {
        return { ok: false, msg: '该记录不属于患者 ' + c.patientId + '，不可关联' };
      }
    }
    var links = linksArr();
    /* 管理员手工重选后恢复该病程的自动绑定资格 */
    if (entId) {
      var blockedNow = linkBlockArr().filter(function (id) { return id !== courseId; });
      if (blockedNow.length !== linkBlockArr().length) setLinkBlock(blockedNow);
    }
    var link = links.filter(function (x) { return x.courseId === courseId; })[0];
    if (!link) {
      var maxNo = 0;
      links.forEach(function (x) { var n = parseInt(String(x.id).replace('DCL-', ''), 10); if (n > maxNo) maxNo = n; });
      link = mkLink({ id: 'DCL-' + String(maxNo + 1).padStart(3, '0'), courseId: courseId });
      links.push(link);
    }
    var before = link[field] || '';
    if (before === entId) return { ok: true, changed: false, msg: '关联未变化' };
    link[field] = entId;
    /* 人工解绑 → 记进 skip，autoBind 以后不再自动补回；
       人工绑定 → 从 skip 移除，恢复系统自动绑定能力 */
    link.skip = link.skip || [];
    var si = link.skip.indexOf(field);
    if (entId) { if (si >= 0) link.skip.splice(si, 1); }
    else if (si < 0) link.skip.push(field);
    /* 改动即恢复为有效关联：无效态只用于标记历史误绑，用户重新选择后应视为已修正 */
    link.state = '有效'; link.invalidReason = '';
    /* 三类全空时整条记录没有存在意义，直接移除，避免留下空壳 */
    if (!link.tnmId && !link.pathId && !link.medId) {
      links.splice(links.indexOf(link), 1); setLinks(links);
    } else {
      setLinks(links);
    }
    addLog(courseId, entId ? (opt.manual ? '人工绑定' + LINK_LABEL[field] : '绑定' + LINK_LABEL[field])
      : '解绑' + LINK_LABEL[field],
      (before ? before + ' → ' : '') + (entId || '（空）') + (opt.reason ? '；原因：' + opt.reason : ''));
    var rec = recheckAfterLink(courseId, entId ? '绑定' + LINK_LABEL[field] : '解绑' + LINK_LABEL[field], entId || before);
    return {
      ok: true, changed: true, before: before, after: entId, recheck: rec,
      msg: (entId ? '已关联 ' + LINK_LABEL[field] : '已解除 ' + LINK_LABEL[field] + ' 关联') +
        '；已复校（剩余 ' + rec.blocking.length + ' 项阻塞问题）'
    };
  }
  /* 手工补录关联实体（外部系统尚未同步时的唯一出路）
     ——原实现里「没有候选记录」只能提示「请先去来源系统补录」，然后关掉弹窗，
     用户在这个页面里根本走不下去。这里允许质控侧直接补录一条，补完立即绑定。

     三类实体的字段与校验各不同，集中在 ENTITY_SPEC 里，避免散落在渲染层。 */
  var TNM_STAGES = ['IA1', 'IA', 'IB', 'IIA', 'IIB', 'IIIA', 'IIIB', 'IIIC', 'IV'];
  var PATH_MARGINS = ['阴性', '阳性', '不确定'];
  var MED_STATUS = ['未开始', '进行中', '已完成', '已中止'];
  var TNM_RE = /^[cp]t(is|[0-4][a-h]?)n([0-3][a-c]?)m([01][a-b]?)$/i;
  var ENTITY_SPEC = {
    tnmId: {
      label: 'TNM分期记录', prefix: 'TNM',
      arr: function () { return tnmArr(); }, save: function (v) { setTnm(v); },
      fields: [
        { key: 'tnm', label: 'TNM 组合码', type: 'text', ph: '如 cT1bN0M0（不写前缀按 c 处理）' },
        { key: 'stage', label: '期别', type: 'select', options: TNM_STAGES },
        { key: 'version', label: '版本号', type: 'number', ph: '1' },
        { key: 'assessedAt', label: '评估日期', type: 'date' }
      ],
      validate: function (f) {
        var errs = [];
        var code = String(f.tnm || '').trim();
        if (!code) errs.push('请填写 TNM 组合码');
        else {
          if (!/^[cp]/i.test(code)) code = 'c' + code;
          if (!TNM_RE.test(code)) errs.push('TNM 组合码格式不正确，应形如 cT1bN0M0');
        }
        if (!String(f.stage || '').trim()) errs.push('请选择期别');
        return errs;
      },
      make: function (pid, f) {
        var code = String(f.tnm || '').trim();
        if (!/^[cp]/i.test(code)) code = 'c' + code;
        return {
          patientId: pid, tnm: code, stage: String(f.stage || '').trim(),
          version: Number(f.version) || 1, assessedAt: String(f.assessedAt || '').trim() || today()
        };
      },
      summary: function (e) { return e.tnm + ' · ' + e.stage + ' 期 · v' + e.version; }
    },
    pathId: {
      label: '病理诊断', prefix: 'BL',
      arr: function () { return pathsArr(); }, save: function (v) { setPaths(v); },
      /* 字段 = 病案首页病理三项：pathology_id / pathology_disease_code / pathology_disease_name */
      fields: [
        { key: 'histoName', label: '病理诊断名称', type: 'text', ph: '如 浸润性腺癌' },
        { key: 'histo', label: '病理诊断编码', type: 'text', ph: '如 8140/3（ICD-10，可留空）' },
        { key: 'reportAt', label: '报告日期', type: 'date' }
      ],
      validate: function (f) {
        var errs = [];
        if (!String(f.histoName || '').trim()) errs.push('请填写病理诊断名称');
        var h = String(f.histo || '').trim();
        if (h && !/^\d{4}\/\d$/.test(h)) errs.push('病理诊断编码应形如 8140/3');
        return errs;
      },
      make: function (pid, f) {
        return {
          patientId: pid, histo: String(f.histo || '').trim(),
          histoName: String(f.histoName || '').trim(),
          reportAt: String(f.reportAt || '').trim() || today()
        };
      },
      summary: function (e) { return e.histoName + (e.histo ? '（' + e.histo + '）' : ''); }
    },
    medId: {
      label: '用药记录', prefix: 'MED',
      arr: function () { return medsArr(); }, save: function (v) { setMeds(v); },
      /* 字段 = 治疗记录-用药（treatment_drug）：药物名称 / 药物用法 / 药物使用天数 / 药物不良反应标志 */
      fields: [
        { key: 'drugName', label: '药物名称', type: 'text', ph: '如 紫杉醇' },
        { key: 'usage', label: '药物用法', type: 'text', ph: '如 静脉滴注 / 口服' },
        { key: 'days', label: '用药天数', type: 'number', ph: '0' },
        { key: 'adverse', label: '有无药物不良反应', type: 'select', options: ['无', '有'] }
      ],
      validate: function (f) {
        var errs = [];
        if (!String(f.drugName || '').trim()) errs.push('请填写药物名称');
        if (!String(f.usage || '').trim()) errs.push('请填写药物用法');
        return errs;
      },
      make: function (pid, f) {
        return {
          patientId: pid, drugName: String(f.drugName || '').trim(), usage: String(f.usage || '').trim(),
          days: Number(f.days) || 0, adverse: String(f.adverse || '') === '有',
          startAt: today()
        };
      },
      summary: function (e) { return e.drugName + ' · ' + e.usage + ' · ' + e.days + ' 天' + (e.adverse ? ' · 有不良反应' : ''); }
    }
  };
  function entitySpec(field) { return ENTITY_SPEC[field] || null; }
  /* 生成新实体ID：同日前缀序号自增，避免与种子/历史记录撞号 */
  function nextEntityId(field) {
    var spec = ENTITY_SPEC[field];
    var base = spec.prefix + '-' + today().replace(/-/g, '') + '-';
    var max = 0;
    spec.arr().forEach(function (x) {
      var id = String(x.id || '');
      if (id.indexOf(base) === 0) {
        var n = parseInt(id.slice(base.length), 10);
        if (n > max) max = n;
      }
    });
    return base + String(max + 1).padStart(2, '0');
  }
  /* 补录一条实体（不绑定）：返回 { ok, ent } 或 { ok:false, errors } */
  function createLinkEntity(field, patientId, fields) {
    var spec = ENTITY_SPEC[field];
    if (!spec) return { ok: false, errors: ['不支持的关联类型'] };
    var pid = String(patientId || '').trim();
    if (!pid) return { ok: false, errors: ['缺少患者ID'] };
    var errs = spec.validate(fields || {});
    if (errs.length) return { ok: false, errors: errs };
    var arr = spec.arr();
    var ent = spec.make(pid, fields || {});
    ent.id = nextEntityId(field);
    arr.push(ent);
    spec.save(arr);
    return { ok: true, ent: ent };
  }
  /* 补录 + 立即绑定到该病程（UI 一次动作完成，用户不必再点一次「+ 添加」） */
  function createAndLink(courseId, field, fields) {
    var c = courseById(courseId);
    if (!c) return { ok: false, msg: '病程记录不存在' };
    var made = createLinkEntity(field, c.patientId, fields);
    if (!made.ok) return { ok: false, msg: made.errors[0], errors: made.errors };
    var spec = ENTITY_SPEC[field];
    addLog(courseId, '手工补录' + spec.label, made.ent.id + ' · ' + spec.summary(made.ent) + '（外部系统未同步，质控侧补录）');
    var bound = setLinkField(courseId, field, made.ent.id, { manual: true });
    return {
      ok: bound.ok, ent: made.ent, msg: '已补录并关联 ' + spec.label + ' ' + made.ent.id +
        (bound.ok ? '；已复校（剩余 ' + bound.recheck.blocking.length + ' 项阻塞问题）' : '')
    };
  }

  /* ==================== 统计 / 导出 ==================== */
  /* 只统计页面真正展示的维度（模板页 / 关联页 KPI 与缺失预警）。
     病程页的 KPI 卡已删除，对应的 wait/reaudit/passed/avgScore/compMiss/dynMiss 等口径一并去掉。 */
  function stats() {
    var courses = coursesArr(), templates = templatesArr(), links = linksArr();
    var miss = missingLinks();
    return {
      total: courses.length,
      tplTotal: templates.length,
      tplOn: templates.filter(function (t) { return t.state === '启用'; }).length,
      tplOff: templates.filter(function (t) { return t.state === '停用'; }).length,
      dynRules: templates.reduce(function (s, t) { return s + (t.dynamicFields || []).length; }, 0),
      defRules: templates.reduce(function (s, t) { return s + defaultRules(t).length; }, 0),
      cancerNoTpl: CANCERS.filter(function (c) { return !templatesOfCancer(c).length; }),
      linkTotal: links.length,
      linkValid: links.filter(function (x) { return x.state === '有效'; }).length,
      linkInvalid: links.filter(function (x) { return x.state === '无效'; }).length,
      missTnm: miss.filter(function (m) { return m.missing.indexOf('TNM分期') >= 0; }).length,
      missPath: miss.filter(function (m) { return m.missing.indexOf('病理诊断') >= 0; }).length,
      missMed: miss.filter(function (m) { return m.missing.indexOf('用药记录') >= 0; }).length
    };
  }
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function download(name, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function exportCsv(name, headers, rows) {
    var out = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n');
    download(name + '.csv', '\ufeff' + headers.map(csvCell).join(',') + '\n' + out);
  }
  /* Excel 导出：整站通用做法是把 HTML 表格存成 .xls（Excel 可直开、保留表头底色），
     不引第三方库。单元格统一走 esc，避免自由文本里的 & < > 破坏表格结构。 */
  function exportXls(name, headers, rows) {
    var cell = function (v) { return '<td>' + esc(v) + '</td>'; };
    var html = '<table border="1"><thead><tr>' +
      headers.map(function (h) { return '<th style="background:#eef2f7">' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(cell).join('') + '</tr>'; }).join('') +
      '</tbody></table>';
    download(name + '.xls', '\ufeff' + html, 'application/vnd.ms-excel;charset=utf-8');
  }
  /* 某病程「全部关联数据」的导出载荷：一行一类，缺哪类一眼看见 */
  function exportLinkFields(courseId) {
    var c = courseById(courseId);
    if (!c) return null;
    var link = linkOf(courseId) || {};
    var tnm = link.tnmId ? tnmById(link.tnmId) : null;
    var path = link.pathId ? pathById(link.pathId) : null;
    var med = link.medId ? medById(link.medId) : null;
    var cons = consistencyIssues(linkOf(courseId));
    function issueOf(kind) {
      var hit = cons.filter(function (x) { return x.kind === kind; });
      return hit.length ? hit.map(function (x) { return x.level + '：' + x.detail; }).join('；') : '通过';
    }
    return {
      course: c,
      rows: [
        ['TNM分期记录', link.tnmId || '未关联', tnm ? tnm.tnm + ' · ' + tnm.stage + ' 期 · v' + tnm.version : '—',
          tnm ? '评估于 ' + tnm.assessedAt : '外部系统无该患者分期记录', issueOf('tnm')],
        ['病理诊断', link.pathId || '未关联', path ? path.id + ' · ' + path.histoName + (path.histo ? '（' + path.histo + '）' : '') : '—',
          path ? '报告日期 ' + path.reportAt + '（病案首页病理诊断）' : '病案首页无病理诊断', issueOf('path')],
        ['用药记录', link.medId || '未关联', med ? med.id + ' · ' + med.drugName + ' · ' + med.usage + ' · ' + med.days + ' 天' : '—',
          med ? (med.adverse ? '有药物不良反应' : '无药物不良反应') + '（治疗记录-用药）' : '治疗记录中无该患者用药', issueOf('med')]
      ]
    };
  }
  /* 关联缺失预警：详情页要能直接看到缺什么（与页签③的 missingLinks 同一口径） */
  function courseMissing(courseId) {
    return missingLinks().filter(function (m) { return m.courseId === courseId; })[0] || null;
  }
  /* ==================== 画像对齐详情档案（courseProfileOf） ====================
     将每条病程记录映射到与「专科画像 ▸ 患者详情」一致的完整字段集合，供详情页展示：
     ① 患者基础（10项） ② 肿瘤特征（10项） ③ 诊疗过程（治疗方式6项） ④ 随访与结局（8项）
     ⑤ 医疗费用概览 ⑥ 检查检验记录 ⑦ 治疗机构变化 ⑧ 画像时间线
     ⑨ 临床文档中心 ⑩ 生存结局与疗效评价 ⑪ 个性化诊疗方案（localStorage 按病程留存）。 */
  var PROFILE_META = {
    'DC-20260812-0001': {
      idNo: '360102196305121234', mplId: 'MPI-05121234', sex: '男', age: 62, region: '南昌市东湖区',
      hospitals: ['南昌市第一医院', '江西省肿瘤医院'], insurance: '职工医保',
      screen: { org: '东湖区董家窑街道社区卫生服务中心', type: '低剂量螺旋 CT 肺癌筛查', date: '2026-07-15', result: '左肺上叶结节 18mm', advice: '建议胸外科进一步明确诊断，必要时穿刺活检' },
      site: '左肺上叶', icd10: 'C34', topo: 'C34.1', morph: '8140/3', grade: '中分化', diagDate: '2026-08-05', diagBasis: '病理学诊断',
      mdt: '已开展', modes: { '手术': '有', '放疗': '未记录', '化疗': '有', '靶向': '未记录', '免疫': '未记录', '内分泌': '未记录' },
      vital: '存活', followState: '随访中', lastFu: '2026-11-28', obsMonths: 3.8,
      deathDate: '不适用', deathCause: '不适用', deathCauseType: '不适用', deathTumorRel: '不适用',
      cost: { asOf: '2026-11-28', total: 86420, self: 22650, hospAvg: 44800, hospCount: 1, outProv: 0,
        pay: [['医保基金支付', 58970], ['个人支付', 22650], ['其他保障支付', 4800]],
        cat: [['药品费', 34200], ['手术费', 18600], ['检查检验费', 13900], ['耗材费', 11200], ['治疗费', 6320], ['其他费用', 2200]],
        visit: [['住院', 44800], ['门诊慢特病', 39820], ['普通门急诊', 1800]],
        region: [['省内就医', 86420], ['省外就医', 0]] },
      exams: [
        { date: '2026-07-22', kind: '检查', name: '胸部CT增强扫描', org: '南昌市第一医院', result: '左肺上叶周围型占位（2.1×1.8cm），纵隔淋巴结未见明显肿大', abn: true, conf: '高', score: 94 },
        { date: '2026-08-05', kind: '检验', name: '肿瘤标志物（CEA/CYFRA21-1）', org: '江西省肿瘤医院', result: 'CEA 8.4 ng/mL ↑；CYFRA21-1 4.1 ng/mL ↑', abn: true, conf: '高', score: 92 },
        { date: '2026-08-11', kind: '检查', name: '术后病理诊断（石蜡切片）', org: '江西省肿瘤医院', result: '左肺上叶浸润性腺癌（中分化），支气管切缘阴性', abn: true, conf: '高', score: 96 }
      ],
      transfers: [
        { date: '2026-08-03', from: '南昌市第一医院', fromDate: '2026-07-22', to: '江西省肿瘤医院', toDate: '2026-08-10', basis: '检查确诊 → 根治性切除', plan: '左肺上叶癌 · 胸腔镜根治术', src: '治疗执行记录' }
      ],
      docs: [
        { id: 'DOC-01', name: '影像检查原始序列（胸部CT增强）', fmt: 'DICOM', path: 'cloud://jx-archive/P-31001/2026-07-22-ct.dcm', event: '2026-07-22 胸部CT增强', size: '132 MB', perm: '仅医生', date: '2026-07-22' },
        { id: 'DOC-02', name: '病理切片扫描件（左肺上叶）', fmt: 'SVS', path: 'cloud://jx-pathology/P-31001/2026-08-11-slide.svs', event: '2026-08-11 病理确诊', size: '1.1 GB', perm: '医生+病理科', date: '2026-08-11' },
        { id: 'DOC-03', name: '出院小结扫描件', fmt: 'PDF', path: 'cloud://jx-emr/P-31001/2026-08-16-discharge.pdf', event: '2026-08-16 住院出院', size: '1.8 MB', perm: '仅医生', date: '2026-08-16' }
      ],
      recist: 'CR'
    },
    'DC-20260819-0002': {
      idNo: '360103197108242345', mplId: 'MPI-08242345', sex: '女', age: 55, region: '南昌市西湖区',
      hospitals: ['南昌大学第一附属医院'], insurance: '职工医保',
      screen: { org: '西湖区妇幼保健院', type: '乳腺超声 + 钼靶筛查', date: '2026-07-28', result: '左乳外上象限 BI-RADS 4C 结节', advice: '建议穿刺活检明确病理' },
      site: '左乳外上象限', icd10: 'C50', topo: 'C50.4', morph: '8500/3', grade: '中分化', diagDate: '2026-08-12', diagBasis: '病理学诊断',
      mdt: '已开展', modes: { '手术': '有', '放疗': '未记录', '化疗': '明确无', '靶向': '未记录', '免疫': '未记录', '内分泌': '有' },
      vital: '存活', followState: '随访中', lastFu: '2026-11-20', obsMonths: 3.3,
      deathDate: '不适用', deathCause: '不适用', deathCauseType: '不适用', deathTumorRel: '不适用',
      cost: { asOf: '2026-11-20', total: 52340, self: 14120, hospAvg: 38600, hospCount: 1, outProv: 0,
        pay: [['医保基金支付', 35100], ['个人支付', 14120], ['其他保障支付', 3120]],
        cat: [['手术费', 16200], ['药品费', 14800], ['检查检验费', 9840], ['耗材费', 7600], ['治疗费', 2900], ['其他费用', 1000]],
        visit: [['住院', 38600], ['门诊慢特病', 12440], ['普通门急诊', 1300]],
        region: [['省内就医', 52340], ['省外就医', 0]] },
      exams: [
        { date: '2026-08-08', kind: '检查', name: '乳腺MRI增强', org: '南昌大学第一附属医院', result: '左乳外上象限不规则强化灶 2.3cm，腋窝未见肿大淋巴结', abn: true, conf: '高', score: 93 },
        { date: '2026-08-18', kind: '检验', name: '免疫组化（ER/PR/HER2）', org: '南昌大学第一附属医院', result: 'ER(+,80%)，PR(+,60%)，HER2(1+)，Ki-67(15%)', abn: false, conf: '高', score: 95 }
      ],
      transfers: [],
      docs: [
        { id: 'DOC-11', name: '乳腺MRI增强原始序列', fmt: 'DICOM', path: 'cloud://jx-archive/P-31002/2026-08-08-mri.dcm', event: '2026-08-08 乳腺MRI', size: '96 MB', perm: '仅医生', date: '2026-08-08' },
        { id: 'DOC-12', name: '免疫组化报告单', fmt: 'PDF', path: 'cloud://jx-pathology/P-31002/2026-08-18-ihc.pdf', event: '2026-08-18 免疫组化', size: '540 KB', perm: '医生+病理科', date: '2026-08-18' }
      ],
      recist: 'CR'
    }
  };
  var CANCER_DEFAULTS = {
    '肺': { icd10: 'C34', topo: 'C34.9', morph: '8140/3', site: '肺（未特指）', screenType: '低剂量螺旋 CT 肺癌筛查', hosp: '江西省肿瘤医院' },
    '乳腺': { icd10: 'C50', topo: 'C50.9', morph: '8500/3', site: '乳腺（未特指）', screenType: '乳腺超声 + 钼靶筛查', hosp: '南昌大学第一附属医院' },
    '结直肠': { icd10: 'C18', topo: 'C18.7', morph: '8140/3', site: '乙状结肠', screenType: '结肠镜 + 便潜血筛查', hosp: '南昌大学第二附属医院' },
    '胃': { icd10: 'C16', topo: 'C16.3', morph: '8140/3', site: '胃窦', screenType: '胃镜早癌筛查', hosp: '南昌大学第一附属医院' },
    '肝': { icd10: 'C22', topo: 'C22.0', morph: '8170/3', site: '肝右叶', screenType: '腹部超声 + AFP 筛查', hosp: '江西省肿瘤医院' },
    '宫颈': { icd10: 'C53', topo: 'C53.9', morph: '8070/3', site: '宫颈', screenType: 'TCT + HPV 联合筛查', hosp: '江西省妇幼保健院' },
    '食管': { icd10: 'C15', topo: 'C15.4', morph: '8070/3', site: '食管中段', screenType: '上消化道内镜筛查', hosp: '江西省肿瘤医院' },
    '甲状腺': { icd10: 'C73', topo: 'C73.9', morph: '8260/3', site: '甲状腺右叶', screenType: '甲状腺高频超声筛查', hosp: '南昌大学第二附属医院' },
    '前列腺': { icd10: 'C61', topo: 'C61.9', morph: '8140/3', site: '前列腺外周带', screenType: 'PSA + 经直肠超声筛查', hosp: '南昌大学第一附属医院' },
    '肾': { icd10: 'C64', topo: 'C64.9', morph: '8312/3', site: '右肾', screenType: '泌尿系超声筛查', hosp: '南昌大学第一附属医院' }
  };
  var PLAN_KEY = 'jx.dcq.plan.v1';
  function getPlan(courseId) {
    var all = lsGet(PLAN_KEY, {});
    return all[courseId] || { text: '', at: '' };
  }
  function savePlan(courseId, text) {
    var all = lsGet(PLAN_KEY, {});
    all[courseId] = { text: String(text || ''), at: now() };
    lsSet(PLAN_KEY, all);
    addLog(courseId, '保存个性化诊疗方案', '字数 ' + all[courseId].text.length + ' 字');
    return all[courseId];
  }
  function courseProfileOf(courseId) {
    var c = courseById(courseId);
    if (!c) return null;
    var link = linkOf(c.id);
    var tnmEnt = link && link.tnmId ? tnmById(link.tnmId) : null;
    var pathEnt = link && link.pathId ? pathById(link.pathId) : null;
    var medEnt = link && link.medId ? medById(link.medId) : null;
    var preset = PROFILE_META[c.id];
    var def = CANCER_DEFAULTS[c.cancerType] || CANCER_DEFAULTS['肺'];
    var num = parseInt(String(c.patientId || '').replace(/\D/g, ''), 10) || 31001;
    var baseDate = c.operDate || String(c.recordTime || '').slice(0, 10) || '2026-09-01';
    function shiftDays(ymd, delta) {
      var d = new Date(String(ymd).replace(/-/g, '/'));
      if (isNaN(d.getTime())) return ymd;
      d.setDate(d.getDate() + delta);
      return dateStr(d);
    }
    var diagDate = preset ? preset.diagDate : shiftDays(baseDate, -5);
    var firstTreat = c.operDate || (medEnt ? medEnt.startAt : '');
    var d2t = (diagDate && firstTreat) ? dayDiff(diagDate, firstTreat) : null;
    var hasSurg = !!(c.surgery && c.surgery !== '未手术' && c.surgery !== '活检');
    var th = String(c.therapy || '');
    var modes = preset ? preset.modes : {
      '手术': hasSurg ? '有' : (c.surgery === '未手术' ? '明确无' : '未记录'),
      '放疗': /放疗/.test(th) ? '有' : '未记录',
      '化疗': /化疗/.test(th) ? '有' : (th === '未开始' ? '明确无' : '未记录'),
      '靶向': /靶向/.test(th) ? '有' : '未记录',
      '免疫': /免疫/.test(th) ? '有' : '未记录',
      '内分泌': /内分泌/.test(th) ? '有' : '未记录'
    };
    var regions = ['南昌市东湖区', '南昌市西湖区', '赣州市章贡区', '九江市浔阳区', '上饶市信州区', '宜春市袁州区'];
    var idNo = preset ? preset.idNo : ('36010219' + String(56 + (num % 24)) + '0' + String(1 + (num % 9)) + '1' + String(num % 9) + String(1000 + (num % 8999)));
    var mplId = preset ? preset.mplId : ('MPI-' + String(num).padStart(8, '0'));
    var lastFu = preset ? preset.lastFu : '2026-11-30';
    var obsM = preset ? preset.obsMonths : (diagDate ? Math.max(0.5, Math.round(dayDiff(diagDate, lastFu) / 30.4 * 10) / 10) : null);
    var hospList = preset ? preset.hospitals : [def.hosp];
    var totalCost = preset ? preset.cost.total : (32000 + (num % 7) * 8600);
    var selfCost = preset ? preset.cost.self : Math.round(totalCost * 0.27);
    var fundCost = totalCost - selfCost - 2400;
    var cost = preset ? preset.cost : {
      asOf: lastFu, total: totalCost, self: selfCost, hospAvg: Math.round(totalCost * 0.62), hospCount: 1, outProv: 0,
      pay: [['医保基金支付', fundCost], ['个人支付', selfCost], ['其他保障支付', 2400]],
      cat: [['药品费', Math.round(totalCost * 0.38)], ['手术费', Math.round(totalCost * 0.22)], ['检查检验费', Math.round(totalCost * 0.16)], ['耗材费', Math.round(totalCost * 0.13)], ['治疗费', Math.round(totalCost * 0.08)], ['其他费用', totalCost - Math.round(totalCost * 0.38) - Math.round(totalCost * 0.22) - Math.round(totalCost * 0.16) - Math.round(totalCost * 0.13) - Math.round(totalCost * 0.08)]],
      visit: [['住院', Math.round(totalCost * 0.62)], ['门诊慢特病', Math.round(totalCost * 0.34)], ['普通门急诊', totalCost - Math.round(totalCost * 0.62) - Math.round(totalCost * 0.34)]],
      region: [['省内就医', totalCost], ['省外就医', 0]]
    };
    var exams = preset ? preset.exams : [
      { date: shiftDays(diagDate, -4), kind: '检查', name: (c.cancerType || '') + '影像增强检查', org: hospList[0], result: (c.dischargeDiag || def.site + '占位性病变') + '，建议结合病理', abn: true, conf: '高', score: 91 },
      { date: pathEnt ? pathEnt.reportAt : diagDate, kind: '检验', name: '病理组织学检验', org: hospList[0], result: (pathEnt ? pathEnt.histoName + (pathEnt.histo ? '（' + pathEnt.histo + '）' : '') : (c.pathDiag || '待病理回报')), abn: !!(pathEnt || c.pathDiag), conf: '高', score: pathEnt || c.pathDiag ? 95 : 72 }
    ];
    var transfers = preset ? preset.transfers : [];
    var docs = preset ? preset.docs : [
      { id: 'DOC-' + num + '-1', name: '影像检查原始序列', fmt: 'DICOM', path: 'cloud://jx-archive/' + c.patientId + '/' + shiftDays(diagDate, -4) + '.dcm', event: shiftDays(diagDate, -4) + ' 影像检查', size: '116 MB', perm: '仅医生', date: shiftDays(diagDate, -4) },
      { id: 'DOC-' + num + '-2', name: '病理诊断报告单', fmt: 'PDF', path: 'cloud://jx-pathology/' + c.patientId + '/' + (pathEnt ? pathEnt.reportAt : diagDate) + '-path.pdf', event: (pathEnt ? pathEnt.reportAt : diagDate) + ' 病理诊断', size: '480 KB', perm: '医生+病理科', date: pathEnt ? pathEnt.reportAt : diagDate },
      { id: 'DOC-' + num + '-3', name: '住院出院小结', fmt: 'JPEG', path: 'cloud://jx-emr/' + c.patientId + '/' + String(c.recordTime || '').slice(0, 10) + '-out.jpg', event: String(c.recordTime || '').slice(0, 10) + ' 病程记录', size: '1.9 MB', perm: '仅医生', date: String(c.recordTime || '').slice(0, 10) }
    ];
    var timeline = [];
    timeline.push({ d: shiftDays(diagDate, -14), c: '首诊 · ' + hospList[0], type: '首诊', src: '登记报告卡', conf: '高' });
    timeline.push({ d: diagDate, c: '明确诊断 · ' + (c.cancerType || '') + '癌 ' + (tnmEnt ? tnmEnt.stage + '期' : '分期待补'), type: '诊断', src: 'TNM分期质控', conf: '高' });
    if (c.operDate) timeline.push({ d: c.operDate, c: '手术 · ' + (c.surgery || '手术治疗') + (c.anesMode ? '（' + c.anesMode + '）' : ''), type: '治疗', src: '治疗执行记录', conf: '高' });
    if (medEnt) timeline.push({ d: medEnt.startAt || baseDate, c: '用药 · ' + medEnt.drugName + ' ' + medEnt.usage + ' × ' + medEnt.days + '天', type: '治疗', src: '治疗执行记录', conf: '中' });
    exams.forEach(function (ex) { timeline.push({ d: ex.date, c: ex.kind + ' · ' + ex.name + '：' + ex.result, type: ex.kind, src: ex.kind === '检查' ? '影像系统' : '检验系统', conf: ex.conf, t: 1 }); });
    transfers.forEach(function (tr) { timeline.push({ d: tr.date, c: '治疗机构变化 · ' + tr.from + ' → ' + tr.to, type: '机构变化', src: '治疗执行记录', conf: '中', t: 2 }); });
    timeline.push({ d: lastFu, c: '最近随访 · ' + (preset ? preset.followState : '随访中'), type: '随访', src: '随访管理数据', conf: '中' });
    timeline.sort(function (a, b) { return String(a.d) < String(b.d) ? -1 : 1; });

    var peers = coursesArr().filter(function (x) { return x.cancerType === c.cancerType; });
    var crN = Math.max(1, Math.floor(peers.length / 2));
    var prN = Math.floor(peers.length / 3);
    var unkN = Math.max(0, peers.length - crN - prN);
    var eff = [{ mode: hasSurg ? '手术' : (th && th !== '未开始' ? '药物/放化疗' : '观察/未治疗'), count: peers.length,
      dist: 'CR ' + crN + ' / PR ' + prN + ' / SD 0 / PD 0' + (unkN ? ' / 未评价 ' + unkN : ''),
      median: (obsM || 3.5) + ' 个月', self: true }];

    return {
      idNo: idNo, mplId: mplId,
      sex: preset ? preset.sex : (num % 2 === 0 ? '女' : '男'),
      age: preset ? preset.age : (48 + (num % 24)),
      region: preset ? preset.region : regions[num % regions.length],
      hospitals: hospList,
      insurance: preset ? preset.insurance : (num % 3 === 0 ? '城乡居民医保' : '职工医保'),
      screen: preset ? preset.screen : { org: regions[num % regions.length] + '社区卫生服务中心', type: def.screenType, date: shiftDays(diagDate, -20), result: def.site + '可疑病灶', advice: '建议上级医院进一步明确诊断' },
      site: preset ? preset.site : (c.dischargeDiag ? c.dischargeDiag.replace(/恶性肿瘤$/, '') : def.site),
      pathType: c.pathDiag || (pathEnt ? pathEnt.histoName : ''),
      icd10: preset ? preset.icd10 : def.icd10,
      topo: preset ? preset.topo : def.topo,
      morph: pathEnt && pathEnt.histo ? pathEnt.histo : (preset ? preset.morph : def.morph),
      grade: preset ? preset.grade : '中分化',
      tnm: tnmEnt ? tnmEnt.tnm : '',
      stage: tnmEnt ? (tnmEnt.stage + '期') : '',
      diagDate: diagDate,
      diagBasis: (pathEnt || c.pathDiag) ? '病理学诊断' : '临床诊断',
      firstTreat: firstTreat,
      diagToTreat: d2t,
      mdt: preset ? preset.mdt : (hasSurg ? '已开展' : '未记录'),
      modes: modes,
      vital: preset ? preset.vital : '存活',
      followState: preset ? preset.followState : '随访中',
      lastFu: lastFu,
      obsMonths: obsM,
      deathDate: preset ? preset.deathDate : '不适用',
      deathCause: preset ? preset.deathCause : '不适用',
      deathCauseType: preset ? preset.deathCauseType : '不适用',
      deathTumorRel: preset ? preset.deathTumorRel : '不适用',
      cost: cost,
      exams: exams,
      transfers: transfers,
      timeline: timeline,
      docs: docs,
      eff: eff,
      peersCount: peers.length,
      plan: getPlan(c.id),
      firstDate: shiftDays(diagDate, -14)
    };
  }
  /* ==================== 对外出口 ==================== */
  window.DCQD = {
    SCHEMA: SCHEMA,
    CANCERS: CANCERS, SURGERY: SURGERY, THERAPY: THERAPY, QC_STATES: QC_STATES,
    TPL_STATES: TPL_STATES, LINK_STATES: LINK_STATES, FIELD_CN: FIELD_CN, QC_FLOW: QC_FLOW,
    COMPLICATION_STD: COMPLICATION_STD, CORE_FIELDS: CORE_FIELDS, ACTOR: ACTOR,
    EXTRA_FIELDS: EXTRA_FIELDS, EXTRA_OPTIONS: EXTRA_OPTIONS, OPS: OPS, OPS_NEED_VALUE: OPS_NEED_VALUE, RULE_ACTIONS: RULE_ACTIONS, TPL_FIELDS: TPL_FIELDS, TPL_CORE_FIELDS: TPL_CORE_FIELDS,
    DETAIL_FIELDS: DETAIL_FIELDS, detailFieldHidden: detailFieldHidden,
    TPL_FIELD_CN: TPL_FIELD_CN, tplFieldLabel: tplFieldLabel,
    FIELD_OPTIONS: FIELD_OPTIONS, optionsOf: optionsOf,
    BA_SOURCE: BA_SOURCE, ANES_MODES: ANES_MODES, HEALING_GRADES: HEALING_GRADES, LEAVE_WAYS: LEAVE_WAYS,
    EXTRA_REQUIRED: EXTRA_REQUIRED, fieldHidden: fieldHidden, fieldVisibleInCourse: fieldVisibleInCourse, ruleTargetKey: ruleTargetKey,
    COND_FIELDS: COND_FIELDS, DEFAULT_FIELDS: DEFAULT_FIELDS,
    courses: coursesArr, courseById: courseById, templates: templatesArr, links: linksArr,
    tnm: tnmArr, paths: pathsArr, meds: medsArr, logs: logsArr,
    tplById: tplById, templateFor: templateFor, templateView: templateView,
    activeDynamicFields: activeDynamicFields, applyDefaults: applyDefaults, defaultRules: defaultRules,
    defaultOf: defaultOf, displayValue: displayValue,
    validateTemplate: validateTemplate, fieldKeyOf: fieldKeyOf,
    tnmById: tnmById, pathById: pathById, medById: medById, linkOf: linkOf, linkByCourseAny: linkByCourseAny,
    stats: stats, completeness: completeness, validateComplication: validateComplication,
    timeliness: timeliness, consistencyIssues: consistencyIssues,
    missingLinks: missingLinks, checkCourse: checkCourse, dayDiff: dayDiff,
    reconcile: reconcile, reconcileAll: reconcileAll,
    reviewCourse: reviewCourse, rejectCourse: rejectCourse, reviewActionsOf: reviewActionsOf, blockedOf: blockedOf,
        saveTemplate: saveTemplate, toggleTemplate: toggleTemplate, deleteTemplate: deleteTemplate,
    createTemplate: createTemplate,
    copyTemplate: copyTemplate, templatesOfCancer: templatesOfCancer,
    autoBind: autoBind, autoBindAll: autoBindAll, removeLink: removeLink,
    linkCandidates: linkCandidates, setLinkField: setLinkField, LINK_LABEL: LINK_LABEL,
    entitySpec: entitySpec, createLinkEntity: createLinkEntity, createAndLink: createAndLink,
    /* 详情页「该病程的全部关联数据」导出：Excel（.xls，HTML 表格法，与全站其它导出同口径） */
    exportLinkFields: exportLinkFields, courseMissing: courseMissing, exportXls: exportXls,
    exportCsv: exportCsv,
    courseProfileOf: courseProfileOf, getPlan: getPlan, savePlan: savePlan,
    reset: function () { resetAll(); seedAll(); },
    esc: esc, now: now, today: today
  };
})();
