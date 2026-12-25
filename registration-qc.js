/* ============================================================================
 * registration-qc.js — 质控管理 ▸ 登记质控
 *
 * 依据：《登记质控产品方案》
 *   · 入口放在「质控管理」分组内，菜单由脚本幂等注入
 *   · 页面结构 1:1 复刻 death-consistency-log.js（一致性核验日志），仅替换业务字段：
 *     deaths→cases / logs→records / 核验ID→审核ID / 报告卡号→病例ID /
 *     死亡ID→报告机构 / 关联发病ID→诊断 / ICD-10 / 末次随访时间→发病日期 /
 *     逻辑矛盾类型→问题类型 / 需人工干预→处理状态 / 处理状态→处理状态 /
 *     操作人→审核人 / 处理时间→审核时间 / 处理原因→审核意见
 *   · 单页 3 视图（共享筛选/选中/下钻上下文，避免跨页重新查找）：
 *       work     审核流程工作台   —— 清单、审核弹窗、报告、清单导出
 *       analysis 审核效率分析           —— 按机构/地区/癌种统计问题发生率、下钻明细、结构化导出
 *       config   规则与权限配置           —— 字典维护、既有角色访问权限、只读 API 契约
 *
 *   三个视图的服务目标 / 独立存在理由 / 跨页衔接：
 *     work    服务「核对与追溯一致性问题」；独立存在是因为它围绕单病例核对与报告，
 *             不承担统计与低频配置；与分析页通过「下钻明细」双向衔接（携带维度+分组值，
 *             返回保留维度与筛选），与死亡信息列表通过 caseId 带参跳转。
 *             本页是日志清单：审核事实只读；行内「处理」弹窗可见全字段并标记处理状态。
 *     analysis服务「审计与分析问题」任务；独立存在是因为它重结果与维度对比，
 *             不与日常核对混成巨型单页；选中分组后带参进入 work 的明细，
 *             导出范围与当前分析范围一致。
 *     config  服务低频「访问与元数据配置」；独立存在是因为字典与权限属于管理动作，
 *             不进入日常核对路径；字典变更即时作用于 work 的筛选项，
 *             权限变更即时作用于 work / analysis 的导出与报告、以及 API 契约说明。
 *
 * 需求覆盖（原需求无编号，按出现顺序 F01—F13，仅作追溯用）：
 *   F01 记录审核记录              上游自动写入；「处理」弹窗完整展示 10 个字段（+审核意见）
 *   F02 查询某病例的审核记录      work 筛选「病例查询」按报告机构/诊断 / ICD-10/审核ID
 *   F03 按问题类型筛选        work/analysis 筛选条，选项取字典
 *   F04 按处理状态筛选            work/analysis 筛选条，选项取字典
 *   F05 输出审核记录清单          work 工具栏导出表格（当前结果 / 全部可访问日志）
 *   F06 统计问题发生率            analysis 按机构/地区/癌种展示分子、分母、率
 *   F07 导出审核记录报表          analysis 导出结构化 CSV（英文键名，与 API 一致）
 *   F08 更新处理状态              「处理」弹窗内标记处理状态：需 update 权限，选目标状态 + 必填审核意见，
 *                                审核人与审核时间由系统写入，并保留处理记录历史
 *   F09 关联审核记录与病例    写入时按 caseId 自动关联，无手工关联按钮
 *   F10 设置审核记录权限          config ▸ 访问权限（沿用既有角色，不新增权限体系）
 *   F11 提供审核记录API接口       config ▸ API 接口（只读查询契约，原型无真实网关）
 *   F12 生成问题处理报告          弹窗内生成单病例 A4 报告（审核人/时间/原因等）
 *   F13 建立审核规则字典          config ▸ 字典（问题类型 / 处理状态）
 *
 * 边界与假设（如实标注，不宣称生产闭环）：
 *   · 全量数据为固定种子模拟数据，localStorage 持久化；未对接病例、发病记录、
 *     上游登记服务与外部系统，API 仅提供契约文档，无真实网关与鉴权实现。
 *   · 问题发生率口径假设：存在问题日志的病例数 ÷ 已完成审核的病例总数，
 *     同一病例多条日志按 caseId 去重；机构/地区/癌种取病例主记录字段。
 *   · 「审核意见」为 F12 报告所需但 F01 未明确的字段（假设）。
 *   · 日志写入与病例关联是自动行为；「模拟上游登记」仅为原型演示入口，不是业务按钮。
 *   · 审核事实字段只读（审核ID / 报告机构 / 诊断 / ICD-10 / 发病日期 / 审核结论 /
 *     问题类型），由上游登记结果写入，页面不提供修改入口。
 *   · 处理结果字段可人工维护（F08）：处理状态 / 审核人 / 审核时间 / 审核意见在「处理」弹窗
 *     「更新处理状态」中变更，需 update 权限；每次变更追加一条处理记录，历史留痕不覆盖。
 * ========================================================================== */
(function () {
  'use strict';

  var E = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var U = window.qcUI || null;
  var PAGE = "registration-qc";
  /* 构建标记（2026-11-27）：不再显示在界面上（页脚说明条已删），
     需要确认浏览器加载的是哪一版时，在控制台执行 window.RQC_BUILD。 */
  var RQC_BUILD = 'rqc-20261127-32';
  var LS_KEY = 'rqc-db-v6';   /* v6（2026-11-26）：病例池收窄为错卡池（QC_POOL，4 条警告/错误卡），
                                审核记录只收错卡；干净卡（通过）不再生成审核记录。旧库不兼容，直接重建 */
  var CURRENT_USER = '张明';            /* 模拟登录人：导出人留痕用 */

  /* ---------- 维度与字典（不新增业务对象，只取病例主记录已有信息） ---------- */
  /* 机构与地区是同一地理维度的两级：每个机构固定归属一个地区，
     统计表才能「地区 → 机构」逐级下钻。每个地区下挂多个机构。 */
  var REGION_ORGS = {
    '南昌市': ['江西省肿瘤医院', '南昌大学第一附属医院', '南昌市第一医院', '江西省妇幼保健院'],
    '赣州市': ['赣州市肿瘤医院', '赣南医学院第一附属医院'],
    '九江市': ['九江市第一人民医院', '九江市肿瘤医院'],
    '上饶市': ['上饶市人民医院', '上饶市肿瘤医院'],
    '宜春市': ['宜春市人民医院', '宜春市第二人民医院'],
    '抚州市': ['抚州市第一人民医院', '抚州市肿瘤医院']
  };
  var REGIONS = Object.keys(REGION_ORGS);
  var ORG_REGION = (function () {
    var m = {};
    REGIONS.forEach(function (rg) {
      REGION_ORGS[rg].forEach(function (o) { m[o] = rg; });
    });
    return m;
  })();
  var ORGS = Object.keys(ORG_REGION);
  var CANCERS = ['肺', '胃', '结直肠', '乳腺', '肝', '食管', '甲状腺'];
  /* DICT_GROUPS / PERM_COLS 已随「规则与权限」整块下线（2026-11-27）：
     字典维护与权限矩阵的 UI 都没了，常量留着只会误导后续维护。 */

  /* ---------- 小工具 ---------- */
  function pad(n, len) { return String(n).padStart(len || 2, '0'); }
  function rngOf(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(r, arr) { return arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))]; }
  function shiftDay(ymd, days) {
    var d = new Date(String(ymd).replace(/-/g, '/'));
    if (isNaN(d.getTime())) return ymd;
    d.setDate(d.getDate() + days);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function stampOf(d) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function ymdStr(d) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function todayStr() { return ymdStr(new Date()); }
  function nowStr() { return stampOf(new Date()); }
  function stamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
  }
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /* mime 为空 = CSV 表格（加 BOM 让 Excel 认出 UTF-8 中文）；
     JSON 结构化文件不能带 BOM，部分解析器会当成非法字符（与对账侧同实现）。 */
  function download(filename, content, mime) {
    var blob = new Blob([mime ? content : '\uFEFF' + content], { type: mime || 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ==================== 判定规则引擎 ====================
     「问题类型」不再只是标签：每个类型挂一组判定条件，条件由
     {字段, 运算符, 值} 组成，多条条件用 且(and) / 或(or) 组合。
     审核时用同一套条件对病例求值，命中即判为该类型问题。

     可用字段取自「病例主记录 + 发病」的真实字段，运算符覆盖
     等值 / 不等 / 包含 / 时间先后 / 空值判断。值可以是常量，也可以是
     另一个字段名（NE 用 field 形式表达字段间比较）。 */
  var RULE_FIELDS = [
    { key: 'reportDate', label: '报告日期', type: 'date' },
    { key: 'incidenceDate', label: '发病日期', type: 'date' },
    { key: 'gender', label: '性别', type: 'enum', options: ['男', '女'] },
    { key: 'cancer', label: '癌种', type: 'text' },
    { key: 'org', label: '机构', type: 'text' },
    { key: 'region', label: '地区', type: 'text' },
    { key: 'icd10', label: '诊断 / ICD-10', type: 'text' },
    { key: 'caseId', label: '病例ID', type: 'text' }
  ];
  var RULE_OPS = [
    { op: 'eq', label: '等于', kind: 'any' },
    { op: 'ne', label: '不等于', kind: 'any' },
    { op: 'hasValue', label: '有值（非空）', kind: 'none' },
    { op: 'empty', label: '为空', kind: 'none' },
    { op: 'lt', label: '早于（小于）', kind: 'date' },
    { op: 'gt', label: '晚于（大于）', kind: 'date' },
    { op: 'contains', label: '包含', kind: 'text' }
  ];
  function fieldMeta(key) {
    for (var i = 0; i < RULE_FIELDS.length; i++) if (RULE_FIELDS[i].key === key) return RULE_FIELDS[i];
    return null;
  }
  function opMeta(op) {
    for (var i = 0; i < RULE_OPS.length; i++) if (RULE_OPS[i].op === op) return RULE_OPS[i];
    return null;
  }
  /* 取字段值；value 若以 @ 开头视为「另一字段」，用于字段间比较 */
  function condValue(cond, d) {
    var v = cond.value;
    if (typeof v === 'string' && v.charAt(0) === '@') return d[v.slice(1)] == null ? '' : d[v.slice(1)];
    return v == null ? '' : v;
  }
  /* 单条件求值 */
  function evalCond(cond, d) {
    var left = d[cond.field];
    left = left == null ? '' : String(left);
    var op = cond.op;
    if (op === 'hasValue') return left !== '';
    if (op === 'empty') return left === '';
    var right = String(condValue(cond, d));
    if (op === 'eq') return left === right;
    if (op === 'ne') return left !== right;
    if (op === 'contains') return left.indexOf(right) >= 0;
    if (op === 'lt' || op === 'gt') {
      /* 日期按 yyyy-MM-dd 字符串比较；任一侧为空视为不命中 */
      if (!left || !right) return false;
      return op === 'lt' ? left < right : left > right;
    }
    return false;
  }
  /* 整条规则求值：conditions 之间用 join（and / or）组合 */
  function evalRule(rule, d) {
    var conds = (rule && rule.conditions) || [];
    if (!conds.length) return false;
    var results = conds.map(function (c) { return evalCond(c, d); });
    return rule.join === 'or' ? results.some(Boolean) : results.every(Boolean);
  }
  /* 可读化的规则描述，用于列表与报告 */
  function ruleText(rule) {
    var conds = (rule && rule.conditions) || [];
    if (!conds.length) return '未设置判定条件';
    var joiner = rule.join === 'or' ? ' 或 ' : ' 且 ';
    return conds.map(function (c) {
      var f = fieldMeta(c.field);
      var o = opMeta(c.op);
      var flabel = f ? f.label : c.field;
      var olabel = o ? o.label : c.op;
      if (c.op === 'hasValue' || c.op === 'empty') return flabel + ' ' + olabel;
      var v = c.value;
      if (typeof v === 'string' && v.charAt(0) === '@') {
        var vf = fieldMeta(v.slice(1));
        v = vf ? vf.label : v.slice(1);
      }
      return flabel + ' ' + olabel + ' ' + (v === '' ? '（空）' : v);
    }).join(joiner);
  }
  /* 反查某病例命中了哪些问题类型（按字典顺序，取第一个用于日志分类） */
  function matchConflictTypes(d) {
    return (DB.dict.problemTypes || []).filter(function (t) {
      return t.conditions && t.conditions.length && evalRule(t, d);
    });
  }

  /* ==================== 演示数据（确定性种子，刷新不乱跳） ==================== */
  function seedDict() {
    return {
      problemTypes: [
        {
          code: 'PT01', name: '编码错误',
          desc: 'ICD-10 编码与病理描述不一致（肺部位编码段需复核）',
          join: 'and',
          conditions: [
            { field: 'icd10', op: 'contains', value: 'C34' }
          ]
        },
        {
          code: 'PT02', name: '日期逻辑异常',
          desc: '发病日期晚于报告日期',
          join: 'and',
          conditions: [
            { field: 'incidenceDate', op: 'gt', value: '@reportDate' }
          ]
        },
        {
          code: 'PT03', name: '诊断依据不足',
          desc: '乳腺与甲状腺需核对病理学依据',
          join: 'or',
          conditions: [
            { field: 'cancer', op: 'eq', value: '乳腺' },
            { field: 'cancer', op: 'eq', value: '甲状腺' }
          ]
        }
      ],
      statuses: [
        { code: 'HS01', name: '待定', desc: '已记录问题，尚未有人受理' },
        { code: 'HS02', name: '驳回', desc: '审核未通过，需修正后重新上报' },
        { code: 'HS03', name: '通过', desc: '审核通过，问题已确认消除' }
      ]
      /* 原「审核轮次」（初审轮/复审轮/终审轮）与「审核人角色」（初审员/复审员/终审员）
         已于 2026-12-02 删除：本模块审核为单级审核，不再有多级轮次与角色分级。 */
    };
  }
  function seedPerms() {
    /* 角色名里的「复审员 / 初审员」已于 2026-12-02 随多级审核概念一起删除，
       改为按数据范围命名：省级审核员 / 市级审核员。 */
    return [
      { role: '系统管理员', view: true, export: true, update: true, resolve: true, config: true, scope: '全部' },
      { role: '省级审核员', view: true, export: true, update: true, resolve: true, config: false, scope: '全部' },
      { role: '市级审核员', view: true, export: true, update: true, resolve: false, config: false, scope: '本机构' },
      { role: '医院质控员', view: true, export: false, update: false, resolve: false, config: false, scope: '本人' },
      { role: '个人审核员', view: true, export: false, update: false, resolve: false, config: false, scope: '本人' }
    ];
  }
  /* ---------- 常用审核意见（种子与「审核」弹窗共用） ---------- */
  var REASONS = [
    'ICD-10 编码与病理描述不一致，请核对后重新上报',
    '发病日期晚于报告日期，日期逻辑异常，需修正',
    '诊断依据仅填「临床」，缺少病理学依据，请补充',
    '解剖部位与形态学编码不匹配，请核实 ICD-O-3',
    '报告卡缺少联系人及户籍详细地址，请补全关键信息',
    '该病例与历史登记记录疑似重复，请核实是否重卡'
  ];
  /* ==================== 演示数据（确定性种子，刷新不乱跳） ====================
     病例池 = **错卡池**（qc-badcard-pool.js 的 QC_POOL.badCards()，4 条：警告 2 / 错误 2）。
     业务定义：多元对账只放报错的卡，审核记录就是审这些错卡的记录——
     干净卡（报告卡状态「通过」）不进本模块，也不生成审核记录。
     QC_POOL 优先读宿主报告卡列表（window.reportCardListData），未渲染时用内置镜像兜底，
     保证任何时候进页面都是同一批错卡，且与「多源对账」页的池子完全一致。 */
  function buildSeed() {
    var r = rngOf(20261124);
    var AUDITORS = ['张三', '李四', '王芳', '周敏', '赵敏', '刘洋'];
    var DIAG = { '肺': '肺恶性肿瘤', '胃': '胃恶性肿瘤', '结直肠': '结直肠恶性肿瘤', '乳腺': '乳腺恶性肿瘤', '肝': '肝恶性肿瘤', '食管': '食管恶性肿瘤', '甲状腺': '甲状腺恶性肿瘤' };
    var cases = (window.QC_POOL ? window.QC_POOL.badCards() : []).map(function (c) {
      return {
        caseId: c.caseId,
        reportCardId: c.reportCardId,
        name: c.name,
        gender: c.gender,
        org: c.org,
        region: c.region,
        cancer: c.cancer,
        incidenceDate: c.diagnosisDate || '2026-01-01',
        reportDate: c.reportDate || shiftDay(c.diagnosisDate || '2026-01-01', 3),
        icd10: c.icd10 || '',
        diagnosis: DIAG[c.cancer] || (c.cancer + '恶性肿瘤'),
        cardStatus: c.cardStatus,
        auditStatus: c.auditStatus || '未核对',
        verified: true
      };
    });
    var records = [], seq = 0;
    /* 用规则引擎判定问题类型（与「新增/编辑问题类型」里配置的条件同源） */
    var seedTypes = seedDict().problemTypes;
    cases.forEach(function (d, ci) {
      var hit = seedTypes.filter(function (t) { return evalRule(t, d); });
      /* 单级审核（2026-12-02 删除多级轮次后）：每张错卡一条审核记录。
         状态按卡片下标确定性分配，刷新不乱跳：
           ci==1 → 通过（修正后审核通过，错卡流程的合法终态）；
           ci%3==0 → 驳回（退回修正）；
           其余 → 待定（未受理）。 */
      var ct = hit.length ? hit[0].name : '编码错误';
      var sc;
      if (ct === '日期逻辑异常') sc = '发病日期（' + d.incidenceDate + '）晚于报告日期（' + d.reportDate + '）';
      else sc = '诊断 ' + d.diagnosis + '，ICD-10 编码 ' + d.icd10 + '，需核实';
      var hs = (ci === 1 ? '通过' : (ci % 3 === 0 ? '驳回' : '待定'));
      var handled = hs !== '待定';
      /* 处理人（整改责任人）只在「驳回」时挂上——通过 / 待定 没有整改动作 */
      var HANDLERS = ['王建国', '李静', '陈志强', '张明'];
      seq++;
      records.push({
        auditId: 'AUD-2026-' + pad(seq, 5),
        caseId: d.caseId,                 /* F09：写入时自动关联病例主记录 */
        icd10: d.icd10,
        incidenceDate: d.incidenceDate,
        diagnosis: sc,
        problemType: ct,
        status: hs,
        handler: hs === '驳回' ? pick(r, HANDLERS) : '',
        auditor: handled ? pick(r, AUDITORS) : '—',
        auditTime: handled ? stampOf(new Date(new Date().getTime() - Math.floor(r() * 20) * 86400000)) : '',
        opinion: handled ? pick(r, REASONS) : '',
        durationH: handled ? Math.round((1 + r() * 72) * 10) / 10 : 0,
        history: []
      });
    });
    return { cases: cases, records: records, dict: seedDict(), perms: seedPerms() };
  }
  function loadDb() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.cases && d.cases.length && d.records && d.dict && d.perms) {
          /* 字典键名迁移：旧库可能用 conflictTypes/handleStatuses，统一为新键名 */
          if (!d.dict.problemTypes) { d.dict.problemTypes = d.dict.conflictTypes || seedDict().problemTypes; delete d.dict.conflictTypes; }
          if (!d.dict.statuses) { d.dict.statuses = d.dict.handleStatuses || seedDict().statuses; delete d.dict.handleStatuses; }
          /* 2026-12-02：删除「审核轮次」「审核人角色」两组字典（含旧键名 rules/auditorRoles） */
          delete d.dict.rounds; delete d.dict.rules; delete d.dict.auditorRoles;
          /* 问题类型迁移：旧库可能没有判定条件，按名称补回内置条件 */
          if (d.dict.problemTypes) {
            var seedTypes = seedDict().problemTypes;
            d.dict.problemTypes.forEach(function (t) {
              if (t.conditions && t.conditions.length) return;
              var s = null;
              seedTypes.forEach(function (x) { if (x.name === t.name) s = x; });
              if (s) { t.join = s.join; t.conditions = JSON.parse(JSON.stringify(s.conditions)); }
              else { t.join = 'and'; t.conditions = []; }
            });
          }
          /* 处理状态改名迁移（2026-12-04）：旧库里的 待审核 / 已驳回 / 已通过
             统一换成 待定 / 驳回 / 通过（记录、字典、历史三处都要改，否则筛选与徽标对不上）。 */
          var RENAME = { '待审核': '待定', '已驳回': '驳回', '已通过': '通过' };
          (d.records || []).forEach(function (l) {
            if (RENAME[l.status]) l.status = RENAME[l.status];
            (l.history || []).forEach(function (h) { if (RENAME[h.status]) h.status = RENAME[h.status]; });
          });
          if (d.dict && d.dict.statuses) {
            d.dict.statuses.forEach(function (x) { if (RENAME[x.name]) x.name = RENAME[x.name]; });
          }
          /* 处理状态迁移：旧库可能是四态（含待解决），统一为三态（待定/驳回/通过） */
          if (d.dict.statuses) {
            var known3 = { '待定': 1, '驳回': 1, '通过': 1 };
            var isStd4 = d.dict.statuses.length && d.dict.statuses.every(function (x) { return known3[x.name]; });
            if (!isStd4) {
              var order3 = { '待定': 0, '驳回': 1, '通过': 2 };
              d.dict.statuses.sort(function (a, b) {
                var ia = order3.hasOwnProperty(a.name) ? order3[a.name] : 9;
                var ib = order3.hasOwnProperty(b.name) ? order3[b.name] : 9;
                return ia - ib;
              });
              d.dict.statuses.forEach(function (x, i) { x.code = 'HS' + ('0' + (i + 1)).slice(-2); });
            }
          }
          /* F08 迁移：旧库无 update 权限列与处理历史，按种子补默认值，不改变已有日志内容 */
          var seed = seedPerms();
          d.perms.forEach(function (p) {
            if (p.update === undefined) {
              var s = null;
              seed.forEach(function (x) { if (x.role === p.role) s = x; });
              p.update = s ? s.update : false;
            }
          });
          d.records.forEach(function (l) {
            if (!l.history) l.history = [];
            /* 2026-12-02：删除「审核轮次 / 审核人角色」——记录上的旧字段一并清掉 */
            delete l.roundCode; delete l.role;
            /* 2026-12-03：处理人只在「驳回」时保留，其余状态清掉 */
            if (l.status !== '驳回') l.handler = '';
            if (l.durationH === undefined) l.durationH = l.status === '待定' ? 0 : Math.round((1 + Math.random() * 72) * 10) / 10;
          });
          /* 错卡池保险：剔除不在 QC_POOL 错卡集合内的病例及其审核记录
             （v6 换库后正常不会命中；防的是将来 QC_POOL 变化时出现半新半旧的库） */
          if (window.QC_POOL) {
            var badIds = window.QC_POOL.badCaseIds();
            d.cases = d.cases.filter(function (c) { return badIds[c.caseId]; });
            d.records = d.records.filter(function (l) { return badIds[l.caseId]; });
            if (!d.cases.length || !d.records.length) return buildSeed();
          }
          /* 审核状态迁移（2026-11-27）：旧库的 cases 没有 auditStatus 字段，
             而该字段来自报告卡（QC_POOL 每次现算），这里按报告卡回填，
             否则新加的「审核状态」筛选对老库恒为 0 条。 */
          try {
            var pool = window.QC_POOL ? window.QC_POOL.badCards() : [];
            var byId = {};
            pool.forEach(function (c) { byId[c.caseId] = c; });
            d.cases.forEach(function (c) {
              var src = byId[c.caseId];
              if (src) {
                c.auditStatus = src.auditStatus || c.auditStatus || '未核对';
                if (!c.reportCardId) c.reportCardId = src.reportCardId;
              }
              if (!c.auditStatus) c.auditStatus = '未核对';
            });
          } catch (e3) { /* 报告卡池未就绪时保留原值 */ }
          return d;
        }
      }
    } catch (e) { /* 损坏则重建 */ }
    return buildSeed();
  }
  /* 写入审核记录库。之前超限时静默失败（catch 里什么都不做），调用方以为写成功了，
     结果「内存里有、磁盘上没有」——刷新后数据回退，工单反复补记录直到把配额撑爆。
     现在改成：超限时先裁剪旧的审核历史再写，仍失败则明确暴露失败，让调用方知道。 */
  function save() {
    var raw;
    try { raw = JSON.stringify(DB); } catch (e) { return false; }
    try { localStorage.setItem(LS_KEY, raw); return true; }
    catch (e) {
      /* 配额不足：裁剪审核历史的冗余（history 只留最近 3 条；records 超过 200 条裁最早的），
         再写一次。这是本模块自己能安全丢的数据：历史明细与超量旧记录。 */
      try {
        DB.records.forEach(function (l) {
          if (l.history && l.history.length > 3) l.history = l.history.slice(-3);
        });
        if (DB.records.length > 200) DB.records = DB.records.slice(-200);
        localStorage.setItem(LS_KEY, JSON.stringify(DB));
        return true;
      } catch (e2) {
        try { console.warn('[rqc] 审核记录库写入失败（本地存储空间不足）', e2); } catch (e3) {}
        return false;
      }
    }
  }
  var DB = loadDb();

  /* ==================== 页面状态（模块级，跨视图保留上下文） ==================== */
  var ST = {
    section: 'records',           /* 分区：records | analysis | config | api */
    page: 1,
    role: '系统管理员',            /* 模拟权限视角：切换后权限即时生效 */
    dictGroup: 'problemTypes',  /* 字典分组：problemTypes | statuses */
    exportScope: 'current',      /* 清单导出范围：current | all */
    /* 全页唯一一份筛选条件：清单与统计共用，保证「看到的」与「导出的」一致。
       键名与清单列一一对应（2026-11-27 对齐）：审核ID/病例ID/患者/机构/诊断 → caseId 关键词，
       发病日期 → year，问题类型 → problemType，处理状态 → status，
       审核人 → auditor，审核时间 → auditStart/auditEnd。 */
    filters: { caseId: '', problemType: '', status: '', org: '', region: '', cancer: '', year: '', auditor: '',
      auditStatus: '', range: '全部', auditStart: '', auditEnd: '' },
    /* 统计表里被收起的地区（默认全部展开） */
    dim: 'org',                  /* F07 统计维度：org | auditor | caseId */
    collapsed: {}
  };
  /* 分区定义：一处声明，导航与装配共用。
     2026-11-26：统计耗时（F07）、效率报告（F13）并入「审核记录」页顶部；
     2026-11-27：「规则与权限」整块下线，只剩审核记录一个分区（独立运行时用）。 */
  var SECTIONS = [
    { id: 'records', label: '审核记录' }
  ];
  var PER = 10;
  /* 字典分组（2026-12-02 精简）：审核状态、问题类型两组。
     原有的「审核人角色」（初审员/复审员/终审员）与「审核轮次」（初审轮/复审轮/终审轮）
     已整体删除——本模块的审核是单级审核，由「发起人 → 处理人 → 复核人」三角色在工单里流转，
     不再有初审/复审/终审的多级轮次概念。 */
  var DICT_GROUPS = [
    { key: 'statuses', label: '处理状态', hint: '待定 / 驳回 / 通过，审核结论的取值来源', code: 'HS' },
    { key: 'problemTypes', label: '问题类型', hint: '上游规则判定的问题分类，带判定条件', code: 'PT' }
  ];
  /* AUDIT_STATUSES 已随「审核状态」筛选与列一起删除（2026-11-27）：
     该字段（未核对/已核对/需复核）仍留在数据层，供 API/JSON 导出带出，只是界面不再展示。 */

  /* ==================== 查询与统计 ==================== */
  function caseById(id) {
    for (var i = 0; i < DB.cases.length; i++) if (DB.cases[i].caseId === id) return DB.cases[i];
    return null;
  }
  function recordOf(id) {
    for (var i = 0; i < DB.records.length; i++) if (DB.records[i].auditId === id) return DB.records[i];
    return null;
  }
  function dictNames(key) {
    return (DB.dict[key] || []).map(function (x) { return x.name; });
  }
  /* 合并后权限矩阵由外壳统一持有（window.__QC_PERMS__），两模块读同一份；
     外壳不在时退回本模块副本。scoped 的「数据范围」不参与判定，仅为旧数据兼容。 */
  function permOf(role) {
    var shared = window.__QC_PERMS__;
    var list = (shared && shared.length) ? shared : DB.perms;
    for (var i = 0; i < list.length; i++) if (list[i].role === role) return list[i];
    return { role: role, view: false, export: false, update: false, resolve: false, config: false };
  }
  function currentPerm() { return permOf(ST.role); }
  /* 日志 + 关联的病例主记录上下文（不新增对象，仅补齐展示/统计维度字段） */
  function joined(l) {
    var o = {}, k, d = caseById(l.caseId) || {};
    for (k in l) if (Object.prototype.hasOwnProperty.call(l, k)) o[k] = l[k];
    o.org = d.org || '—'; o.region = d.region || '—'; o.cancer = d.cancer || '—';
    o.name = d.name || '—'; o.incidenceDate = d.incidenceDate || '—'; o.reportDate = d.reportDate || '—';
    o.caseId = d.caseId || '—';
    /* 报告卡ID 挂在病例主记录上：不补这一行，JSON 导出与 API 里的 reportCardId 恒为 null */
    o.reportCardId = d.reportCardId || l.reportCardId || '';
    /* 审核状态 = 报告卡的核对状态（未核对 / 已核对 / 需复核），不在审核流水上另存一份 */
    o.auditStatus = d.auditStatus || '';
    return o;
  }
  /* 全页唯一筛选入口：清单与统计共用同一组条件。
     审核时间范围 = 常驻「审核起 / 审止」两个日期框（需求 A05 点名「按审核时间范围筛选」，
     与对账侧 F05 同口径：起止常驻，快捷区间只负责一次填好；不能只有快捷下拉）。
     2026-11-27 对齐表头：每个条件都能在清单里找到同名列——
       关键词 → 审核ID / 病例ID / 患者标识 / 报告机构 / 诊断·ICD-10 五列模糊
       机构·地区 → 「报告机构 / 地区」列；癌种 → 「诊断 / ICD-10」列；年度 → 「发病日期」列；
       问题类型 / 处理状态 / 审核人角色 / 审核人 / 审核时间 → 各自同名列。 */
  function applyFilters(list) {
    var f = ST.filters, kw = String(f.caseId || '').trim().toLowerCase();
    var days = { '近7天': 7, '近30天': 30, '近90天': 90 }[f.range] || 0;
    var since = days ? new Date(Date.now() - days * 86400000) : null;
    return list.filter(function (l) {
      var j = joined(l);
      if (f.problemType && l.problemType !== f.problemType) return false;
      if (f.status && l.status !== f.status) return false;
      if (f.auditor && l.auditor !== f.auditor) return false;
      if (f.auditStatus && j.auditStatus !== f.auditStatus) return false;
      if (f.range && f.range !== '全部' && !since) return false;  /* 未知区间值视同全部 */
      if (since && l.auditTime && new Date(l.auditTime.replace(/-/g, '/')) < since) return false;
      /* 常驻起止日期：按 auditTime 的日期部分闭区间过滤 */
      var d = String(l.auditTime || '').slice(0, 10);
      if (f.auditStart && d && d < f.auditStart) return false;
      if (f.auditEnd && d && d > f.auditEnd) return false;
      if (f.org && j.org !== f.org) return false;
      if (f.region && j.region !== f.region) return false;
      if (f.cancer && j.cancer !== f.cancer) return false;
      if (f.year && String(j.incidenceDate || '').slice(0, 4) !== f.year) return false;
      if (kw) {
        /* 关键词匹配范围：审核ID / 病例ID / 患者 / 机构 / 诊断·ICD-10 / 审核人 / 审核意见 */
        var hay = [l.caseId, l.auditId, j.name, j.org, l.icd10, j.diagnosis, l.auditor, l.opinion];
        var hit = false;
        for (var i = 0; i < hay.length; i++) {
          if (String(hay[i] == null ? '' : hay[i]).toLowerCase().indexOf(kw) >= 0) { hit = true; break; }
        }
        if (!hit) return false;
      }
      return true;
    });
  }
  /* 清单排序（2026-11-27）：按审核时间倒序，无审核时间（待定）的记录排末尾。
     需求文档「审核记录 · 需求文档.md」第 4 节明确要求该排序。 */
  function filteredList() {
    return applyFilters(DB.records).slice().sort(function (a, b) {
      var ta = String(a.auditTime || ''), tb = String(b.auditTime || '');
      if (!ta && !tb) return 0;
      if (!ta) return 1;
      if (!tb) return -1;
      return ta < tb ? 1 : ta > tb ? -1 : 0;
    });
  }
  /* 分母候选：已审核病例，同样套用全页筛选 */
  function deathsInScope() {
    var f = ST.filters;
    return DB.cases.filter(function (d) {
      if (!d.verified) return false;
      if (f.org && d.org !== f.org) return false;
      if (f.region && d.region !== f.region) return false;
      if (f.cancer && d.cancer !== f.cancer) return false;
      if (f.year && String(d.incidenceDate || '').slice(0, 4) !== f.year) return false;
      return true;
    });
  }
  function logsInScope() { return filteredList(); }
  function analysisRows() { return filteredList(); }
  /* 当前筛选口径（清单导出 / 报表 / 报告共用） */
  function scopeText() {
    var f = ST.filters;
    return [
      f.caseId ? '病例=' + f.caseId : '',
      f.org ? '机构=' + f.org : '',
      f.region ? '地区=' + f.region : '',
      f.cancer ? '癌种=' + f.cancer : '',
      f.year ? '年度=' + f.year : '',
      f.problemType ? '问题类型=' + f.problemType : '',
      f.status ? '处理状态=' + f.status : '',
      f.auditor ? '审核人=' + f.auditor : '',
      f.auditStatus ? '审核状态=' + f.auditStatus : '',
      (f.auditStart || f.auditEnd)
        ? '审核时间=' + ((f.auditStart || '不限') + ' ~ ' + (f.auditEnd || '不限')) : ''
    ].filter(Boolean).join('；') || '全部';
  }
  function analysisScopeText() { return scopeText(); }

  /* ==================== 样式（rqc- 前缀，限定 #pageContainer） ==================== */
  var CSS = [
    '#pageContainer .rqc-wrap{min-width:0;font-size:13px}',
    '#pageContainer .rqc-head{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:10px 14px 0;margin-bottom:12px}',
    '#pageContainer .rqc-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding-bottom:8px}',
    '#pageContainer .rqc-title{font-size:16px;font-weight:600;color:var(--color-text-title)}',
    '#pageContainer .rqc-title small{display:block;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:3px}',
    '#pageContainer .rqc-head-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--muted)}',
    '#pageContainer .rqc-head-acts select{padding:4px 6px;font-size:12px;border:1px solid var(--border);border-radius:5px;background:#fff}',
    '#pageContainer .rqc-vtabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--border);margin-top:2px}',
    '#pageContainer .rqc-vtab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:10px 18px;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px;border-radius:4px 4px 0 0}',
    '#pageContainer .rqc-vtab:hover{color:var(--primary);background:var(--color-primary-50)}',
    '#pageContainer .rqc-vtab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
    /* 分区内的分组标题（层级第二级） */
    '#pageContainer .rqc-group{margin:0 0 6px;font-size:12px;font-weight:600;color:#64748b;letter-spacing:.3px}',
    '#pageContainer .rqc-group-sec{margin-bottom:14px}',
    /* 汇总条样式已随该区块删除（2026-11-27） */
    '#pageContainer .rqc-filter{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}',
    /* 2026-11-27 三改：筛选条与「错卡对账」页**结构完全一致**——一条行、7 个控件：
       关键词 / 问题类型 / 处理状态 / 审核状态 / 审核起 / 审核止 / 快捷区间。
       原来塞了 13 个条件（机构、地区、癌种、年度、审核人、角色…），挤成两行、
       第二行右边空一大块，与对账页的整齐单行完全不是一个观感。
       宽度也照抄对账页：关键词 250、下拉 150、日期 134，容器 1323 下正好一行排满。
       （机构 / 地区 / 癌种 / 发病年度 / 审核人 / 审核人角色 的筛选逻辑仍在 applyFilters 里，
         深链与接口仍可传；只是按「与对账页一致」的要求不再占筛选条的位置。） */
    /* 2026-11-27 四改：7 项（关键词 + 4 下拉 + 2 日期 + 快捷区间/重置组）要在常见宽度下排成一行。
       容器 1323px（1605 屏）：220 + 145×4 + 106×2 + (145+62+9) + 7×9 ≈ 1290，能容下。
       窄屏仍会换行，这是预期的（控件不被压到不可用）。 */
    '#pageContainer .rqc-filter{display:flex;gap:9px;align-items:flex-end;flex-wrap:wrap}',
    '#pageContainer .rqc-filter .form-group{margin:0;min-width:130px;flex:0 1 138px}',
    '#pageContainer .rqc-filter .form-group label{font-size:11.5px;color:#475569;font-weight:600;margin-bottom:4px;display:block;white-space:nowrap}',
    '#pageContainer .rqc-filter input,#pageContainer .rqc-filter select{width:100%;padding:6px 8px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;background:#fff;box-sizing:border-box}',
    '#pageContainer .rqc-filter .form-group.f-plain{padding-top:21px;min-width:0}',
    /* 筛选条里的按钮组不许被窄容器压缩变形 */
    '#pageContainer .rqc-filter .form-group.f-plain .btn{white-space:nowrap;flex:0 0 auto}',
    /* 关键词框 250、日期框 120——与对账页同宽（日期框略收，让 7 项在 1605 下排成一行） */
    /* 关键词框 + 角色范围框合成一个控件：整体 385px（角色 130 + 关键词 255） */
    '#pageContainer .rqc-filter .form-group.rqc-f-search{min-width:370px;flex:0 0 370px}',
    /* 搜索框（2026-11-27 二改）：单一输入框，角色不再单独下拉，直接在框里打字 */
    '#pageContainer .rqc-filter .form-group.rqc-f-search{min-width:420px;flex:1 1 420px}',
    '#pageContainer .rqc-search-kw{width:100%}',
    /* 区块标题栏里的按钮组：靠右对齐（2026-11-27） */
    '#pageContainer .rqc-head-btns{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
    '#pageContainer .rqc-filter .form-group.rqc-f-date{min-width:106px;flex:0 1 106px}',
    /* 快捷区间 + 重置合成一格：外层仍是 form-group（保持与其它项同高基线），
       内层横排，label/select/按钮各就位 */
    '#pageContainer .rqc-filter .form-group.rqc-f-range{min-width:0;flex:0 0 auto}',
    '#pageContainer .rqc-filter .rqc-f-range-in{display:flex;align-items:flex-end;gap:8px}',
    '#pageContainer .rqc-filter .rqc-f-range-sel{flex:0 0 132px;min-width:132px}',
    '#pageContainer .rqc-filter .rqc-f-range-btn{padding-bottom:1px;flex:0 0 auto}',
    /* 「已筛条件」条的样式随该区块一起删除（2026-11-27），筛选条只剩一行控件 */
    /* 审核耗时统计表（2026-11-27 补回） */
    '#pageContainer .rqc-effbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .rqc-dim{border:1px solid var(--border);background:#fff;border-radius:20px;padding:4px 13px;font:inherit;font-size:12.5px;color:var(--muted);cursor:pointer}',
    '#pageContainer .rqc-dim:hover{border-color:var(--color-primary-200);color:var(--color-primary-800)}',
    '#pageContainer .rqc-dim.on{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}',
    '#pageContainer .rqc-effsum{margin-left:auto;font-size:12px;color:var(--muted)}',
    '#pageContainer .rqc-effsum b{color:var(--color-text-title);font-size:13px}',
    '#pageContainer .rqc-efftbl{min-width:0}',
    '#pageContainer .rqc-efftbl th.num,#pageContainer .rqc-efftbl td.num{text-align:right;white-space:nowrap}',
    /* 字典维护（2026-11-27） */
    '#pageContainer .rqc-dictsub{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .rqc-dim-n{display:inline-block;margin-left:6px;font-size:11px;color:var(--muted);background:#eef2f7;border-radius:8px;padding:0 6px}',
    '#pageContainer .rqc-dim.on .rqc-dim-n{background:rgba(255,255,255,.25);color:#fff}',
    '#pageContainer .rqc-dicttbl th.num,#pageContainer .rqc-dicttbl td.num{text-align:right;white-space:nowrap}',
    /* API 对接页（2026-11-27） */
    '#pageContainer .rqc-api-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .rqc-api-tab{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border);background:#fff;border-radius:6px;padding:6px 11px;font:inherit;font-size:12.5px;color:#475569;cursor:pointer}',
    '#pageContainer .rqc-api-tab:hover{border-color:var(--color-primary-200);color:var(--color-primary-800)}',
    '#pageContainer .rqc-api-tab.on{background:var(--color-primary-50);border-color:var(--primary);color:var(--color-primary-800);font-weight:600}',
    '#pageContainer .rqc-api-tab .m{font-family:Consolas,Menlo,monospace;font-size:10.5px;font-weight:700;color:#15803d;background:#dcfce7;border-radius:3px;padding:1px 4px}',
    '#pageContainer .rqc-api-url{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#0f172a;border-radius:6px;padding:8px 11px;margin-bottom:8px}',
    '#pageContainer .rqc-api-url .m{font-family:Consolas,Menlo,monospace;font-size:10.5px;font-weight:700;color:#86efac;background:rgba(134,239,172,.14);border-radius:3px;padding:1px 5px}',
    '#pageContainer .rqc-api-url code{font-family:Consolas,Menlo,monospace;font-size:12px;color:#d8e2f0;word-break:break-all}',
    '#pageContainer .rqc-api-url .btn{color:#cbd5e1;border-color:rgba(203,213,225,.35)}',
    '#pageContainer .rqc-api-desc{font-size:12.5px;color:#475569;line-height:1.8;margin-bottom:6px}',
    '#pageContainer .rqc-api-form{margin-top:4px}',
    /* 试运行表单比筛选条多一个按钮：把关键词框与日期框收窄一点，
       1280 宽度下也能挤成一行，按钮不会孤零零掉到第二行 */
    '#pageContainer .rqc-api-form .form-group{min-width:120px}',
    '#pageContainer .rqc-api-form .form-group.rqc-f-kw{min-width:210px;flex:0 1 210px}',
    '#pageContainer .rqc-api-form .form-group.rqc-f-date{min-width:128px}',
    '#pageContainer .rqc-work{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);overflow:hidden}',
    '#pageContainer .rqc-main{padding:12px 14px 14px;min-width:0}',
    '#pageContainer .rqc-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .rqc-count{font-size:12px;color:var(--muted)}',
    '#pageContainer .rqc-count b{color:var(--color-text-title)}',
    '#pageContainer .rqc-banner{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--color-danger-bg);border:1px solid var(--color-danger-border);border-radius:6px;padding:7px 11px;margin-bottom:10px;font-size:12px;color:#8a2533}',
    '#pageContainer .rqc-tbl{width:100%;border-collapse:collapse;font-size:12.5px}',
    '#pageContainer .rqc-tbl th{text-align:left;background:#f8fafc;color:#5b6673;font-weight:600;font-size:12px;padding:6px 7px;border-bottom:1px solid var(--border);white-space:nowrap}',
    '#pageContainer .rqc-tbl td{padding:6px 7px;border-bottom:1px solid #eef2f7;vertical-align:top;line-height:1.6}',
    '#pageContainer .rqc-tbl tr:last-child td{border-bottom:0}',
    '#pageContainer .rqc-tbl .mono{font-family:Consolas,Menlo,monospace;font-size:11.5px;white-space:nowrap}',
    '#pageContainer .rqc-tbl .clip{max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}',
    /* 单元格内的次级信息（地区 / 癌种 / ICD-10 / 审核人角色）：与主值同列，不另开列 */
    '#pageContainer .rqc-tbl .rqc-sub{display:block;font-size:11px;color:var(--muted);line-height:1.5;margin-top:1px}',
    '#pageContainer .rqc-tbl .rqc-cell-org{min-width:150px}',
    '#pageContainer .rqc-tbl .rqc-cell-auditor{min-width:86px}',
    /* 可点跳转的病例ID / 报告卡ID（与错卡对账页的 .mrl-clink 完全同款：#2f6feb 蓝色下划线） */
    '#pageContainer .rqc-clink{background:none;border:0;padding:0;margin:0;font:inherit;color:#2f6feb;cursor:pointer;' +
      'text-decoration:underline;text-decoration-color:rgba(47,111,235,.4);text-underline-offset:2px}',
    '#pageContainer .rqc-clink:hover{text-decoration-color:#2f6feb;color:#1d4ed8}',
    /* 操作列固定在右侧：11 列在窄屏（≤1366）会横向滚动，不固定的话「审核」按钮要拖到底才点得到 */
    '#pageContainer .rqc-tbl th.rqc-col-op,#pageContainer .rqc-tbl td.rqc-col-op{position:sticky;right:0;z-index:1;background:#fff;box-shadow:-6px 0 6px -6px rgba(15,23,42,.2)}',
    '#pageContainer .rqc-tbl th.rqc-col-op{background:#f8fafc}',
    '#pageContainer .rqc-pager{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--muted)}',
    '#pageContainer .rqc-sec{border:1px solid var(--border);border-radius:6px;margin-bottom:10px;overflow:hidden;background:#fff}',
    '#pageContainer .rqc-sec-hd{padding:8px 12px;background:#f8fafc;border-bottom:1px solid var(--border);font-size:12.5px;font-weight:600;color:var(--color-text-title);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}',
    '#pageContainer .rqc-sec-hd .hint{font-weight:400;font-size:11.5px;color:var(--muted)}',
    '#pageContainer .rqc-sec-bd{padding:12px}',
    '#pageContainer .rqc-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 18px;font-size:13px}',
    '#pageContainer .rqc-kv>div{display:flex;gap:8px;min-width:0}',
    '#pageContainer .rqc-kv .k{flex:0 0 88px;color:var(--muted);font-size:12px;line-height:1.75}',
    '#pageContainer .rqc-kv .v{color:var(--color-text-title);font-weight:500;line-height:1.75;word-break:break-all}',
    '#pageContainer .rqc-kv .wide{grid-column:1/-1}',
    '#pageContainer .rqc-quote{padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-left:3px solid var(--primary);border-radius:4px;font-size:13px;line-height:1.75;color:var(--color-text-title);white-space:pre-wrap;word-break:break-word}',
    /* 审核记录详情弹窗挂在 body 上，不在 #pageContainer 内，需另给一份无前缀样式 */
    '.cd-overlay .rqc-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 18px;font-size:13px}',
    '.cd-overlay .rqc-kv>div{display:flex;gap:8px;min-width:0}',
    '.cd-overlay .rqc-kv .k{flex:0 0 88px;color:var(--muted);font-size:12px;line-height:1.75}',
    '.cd-overlay .rqc-kv .v{color:var(--color-text-title);font-weight:500;line-height:1.75;word-break:break-all}',
    '.cd-overlay .rqc-quote{padding:10px 12px;background:#fff;border:1px solid var(--border);border-left:3px solid var(--primary);border-radius:4px;font-size:13px;line-height:1.75;color:var(--color-text-title);white-space:pre-wrap;word-break:break-word}',
    '.cd-overlay .rqc-sec{border:1px solid var(--border);border-radius:6px;overflow:hidden;background:#fff}',
    '.cd-overlay .rqc-sec-hd{padding:8px 12px;background:#f8fafc;border-bottom:1px solid var(--border);font-size:12.5px;font-weight:600;color:var(--color-text-title);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}',
    '.cd-overlay .rqc-sec-bd{padding:12px}',
    '#pageContainer .rqc-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--border);padding:10px 12px;background:#fbfcfe}',
    '#pageContainer .rqc-acts .hint{font-size:11.5px;color:var(--muted)}',
    '#pageContainer .rqc-empty{padding:44px 18px;text-align:center;color:var(--muted);font-size:13px;line-height:2;background:#fff;border:1px solid var(--border);border-radius:var(--radius-md)}',
    '#pageContainer .rqc-empty .big{display:block;font-size:15px;font-weight:600;color:var(--color-text-title);margin-bottom:6px}',
    '#pageContainer .rqc-rate{font-size:11.5px;color:var(--muted);line-height:1.9;margin-top:8px}',
    '#pageContainer .rqc-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:12px}',
    '#pageContainer .rqc-kpi{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:12px 14px}',
    '#pageContainer .rqc-kpi .l{font-size:12px;color:var(--muted);margin-bottom:6px}',
    '#pageContainer .rqc-kpi .v{font-size:20px;font-weight:700;color:var(--color-text-title);line-height:1.2}',
    '#pageContainer .rqc-scope{font-size:12px;color:var(--muted);line-height:1.8;background:#fff;border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin-bottom:12px}',
    '#pageContainer .rqc-scope.on{background:var(--color-primary-50);border-color:var(--color-primary-200);color:var(--color-primary-800)}',
    '@media (max-width:1100px){#pageContainer .rqc-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '#pageContainer .rqc-brow{display:grid;grid-template-columns:112px minmax(0,1fr) 84px;gap:10px;align-items:center;padding:5px 0;font-size:12px}',
    '#pageContainer .rqc-brow>.nm{color:var(--color-text-title);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#pageContainer .rqc-brow>.track{height:10px;background:#eff3f8;border-radius:5px;overflow:hidden}',
    '#pageContainer .rqc-brow>.track>i{display:block;height:100%;border-radius:5px;background:var(--primary)}',
    '#pageContainer .rqc-brow>.val{text-align:right;color:var(--color-text-title);font-weight:600}',
    '#pageContainer .rqc-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:12px;flex-wrap:wrap}',
    '#pageContainer .rqc-tab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:8px 13px;cursor:pointer;border-bottom:2px solid transparent;border-radius:4px 4px 0 0}',
    '#pageContainer .rqc-tab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
    '#pageContainer .rqc-subtabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .rqc-note{font-size:11.5px;color:var(--muted);line-height:1.8;background:#fbfcfe;border:1px dashed var(--color-border-strong);border-radius:6px;padding:8px 10px;margin-top:12px}',
    '#pageContainer .rqc-api{border:1px solid var(--border);border-radius:6px;margin-bottom:10px;overflow:hidden}',
    '#pageContainer .rqc-api-hd{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px 12px;background:#f8fafc;border-bottom:1px solid var(--border)}',
    '#pageContainer .rqc-api-m{font-family:Consolas,Menlo,monospace;font-size:11px;font-weight:700;padding:1px 6px;border-radius:3px;background:var(--color-success-bg);color:var(--color-success-fg)}',
    '#pageContainer .rqc-api-p{font-family:Consolas,Menlo,monospace;font-size:12px;color:var(--color-text-title)}',
    '#pageContainer .rqc-api-bd{padding:10px 12px;font-size:12px;line-height:1.8}',
    '#pageContainer .rqc-param{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0 10px}',
    '#pageContainer .rqc-param th{text-align:left;background:#f8fafc;color:#5b6673;padding:5px 8px;border-bottom:1px solid var(--border);font-weight:600;white-space:nowrap}',
    '#pageContainer .rqc-param td{padding:5px 8px;border-bottom:1px solid #eef2f7}',
    '#pageContainer .rqc-code{font-family:Consolas,Menlo,monospace;font-size:11.5px;background:#0f172a;color:#d8e2f0;border-radius:6px;padding:11px 13px;overflow:auto;max-height:260px;line-height:1.65;white-space:pre;margin:0}',
    '#pageContainer .rqc-switch{position:relative;display:inline-block;width:36px;height:19px;vertical-align:middle;cursor:pointer}',
    '#pageContainer .rqc-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:2}',
    '#pageContainer .rqc-switch i{position:absolute;inset:0;background:#cbd5e1;border-radius:20px;transition:.2s;pointer-events:none}',
    '#pageContainer .rqc-switch i:before{content:"";position:absolute;left:2px;top:2px;width:15px;height:15px;background:#fff;border-radius:50%;transition:.2s}',
    '#pageContainer .rqc-switch input:checked+i{background:var(--primary)}',
    '#pageContainer .rqc-switch input:checked+i:before{transform:translateX(17px)}',
    '#pageContainer .rqc-form{display:grid;gap:10px;font-size:13px}',
    '#pageContainer .rqc-form .form-group label{font-size:12px;color:#475569;font-weight:600;display:block;margin-bottom:4px}',
    '#pageContainer .rqc-form input,#pageContainer .rqc-form select,#pageContainer .rqc-form textarea{width:100%;padding:7px 9px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;box-sizing:border-box;font-family:inherit}',
    '#pageContainer .rqc-req{color:var(--color-danger-fg)}',
    '#pageContainer .rqc-err{font-size:11.5px;color:var(--color-danger-fg);margin-top:4px}',
    '@media (max-width:1100px){#pageContainer .rqc-kv{grid-template-columns:repeat(2,minmax(0,1fr))}}'
  ].join('');
  function injectCss() {
    if (document.getElementById('rqc-style')) return;
    var s = document.createElement('style');
    s.id = 'rqc-style';
    /* 样式表按 #pageContainer 作用域编写；处理弹窗挂在 body 下（不被容器裁剪），
       因此再生成一份 .cd-overlay 作用域的副本，两处样式完全一致。 */
    var inModal = CSS.split('#pageContainer').join('.cd-overlay');
    s.textContent = CSS + inModal;
    document.head.appendChild(s);
  }

  /* ==================== 小部件 ==================== */
  /* 按钮 / 链接统一自渲染成 data-rqc：宿主 qcUI.btn/link 生成的是 data-qc 属性，
     与本模块的事件委托不一致，不能复用（badge 同理，避免 tone 映射差异）。 */
  function badge(text, tone) {
    var t = { danger: 'danger', warning: 'warning', success: 'success', info: 'info', orange: 'warning', neutral: 'neutral' }[tone] || 'neutral';
    return '<span class="badge badge-' + t + '">' + E(text) + '</span>';
  }
  function statusBadge(s) {
    var map = { '待定': 'orange', '驳回': 'danger', '通过': 'success' };
    return badge(s, map[s] || 'neutral');
  }
  function typeBadge(s) {
    return badge(s, s === '编码错误' ? 'danger' : 'orange');
  }
  /* auditStatusBadge 随「审核状态」列一起删除（2026-11-27）：列已不在页面上，徽章函数没有调用点 */
  function btn(text, action, cls) {
    return '<button class="btn ' + (cls || 'btn-ghost btn-sm') + '" data-rqc="' + E(action) + '">' + E(text) + '</button>';
  }
  function link(text, action) {
    return '<button class="btn btn-link btn-xs" data-rqc="' + E(action) + '">' + E(text) + '</button>';
  }
  /* 病例ID / 报告卡ID 的跳转链接（2026-11-27）：
     与「错卡对账」页同一套行为——病例ID → 上报数据管理 ▸ 该卡对应源数据；
     报告卡ID → 报告卡列表 ▸ 该卡详情。用蓝色链接样式，和普通文本区分开。 */
  function caseLink(id) {
    if (!id) return '—';
    return '<button class="rqc-clink" data-rqc="rqc:src:' + E(id) + '" title="打开上报数据详情">' + E(id) + '</button>';
  }
  function cardLink(id) {
    if (!id) return '—';
    return '<button class="rqc-clink" data-rqc="rqc:card:' + E(id) + '" title="打开报告卡详情">' + E(id) + '</button>';
  }
  function kv(k, v, wide) {
    return '<div' + (wide ? ' class="wide"' : '') + '><span class="k">' + E(k) + '</span><span class="v">' + (v == null || v === '' ? '—' : E(v)) + '</span></div>';
  }

  /* 汇总条已按用户要求删除（2026-11-27）：平均耗时 / 最长耗时 / 记录数 / 驳回率
     不再在筛选条下方常驻。这些指标在「审核耗时统计」弹窗的报告里仍然有，
     需要时从清单头部的「审核耗时统计」按钮进去看。 */

  function renderHead() {
    var roles = DB.perms.map(function (p) {
      return '<option' + (p.role === ST.role ? ' selected' : '') + '>' + E(p.role) + '</option>';
    }).join('');
    var nav = SECTIONS.map(function (s) {
      return '<button class="rqc-vtab' + (ST.section === s.id ? ' on' : '') + '" data-rqc="rqc:section:' + s.id + '">' + E(s.label) + '</button>';
    }).join('');
    return '<div class="rqc-head">' +
      '<div class="rqc-head-top">' +
        '<div class="rqc-title">登记质控</div>' +
        '<div class="rqc-head-acts">' +
          '<label>权限视角</label><select data-rqc-filter="role">' + roles + '</select>' +
          btn('模拟上游登记', 'rqc:push', 'btn-ghost btn-sm') +
        '</div>' +
      '</div>' +
      '<div class="rqc-vtabs">' + nav + '</div>' +
    '</div>';
  }
  function optionsOf(values, cur, allLabel) {
    return '<option value="">' + allLabel + '</option>' + values.map(function (v) {
      return '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
  }
  /* 筛选项从病例主记录实际取值派生（并集，排序稳定），避免常量与数据脱节 */
  function distinctOf(key) {
    var seen = {}, out = [];
    DB.cases.forEach(function (d) {
      var v = d[key];
      if (v && !seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  }
  /* 全页唯一筛选条：清单与统计共用，导出范围即界面所见。
     2026-11-27 三改（用户点名「和错卡对账的一致，再加一个审核状态」）：
     结构与「错卡对账」页完全相同——一条行、同样的控件尺寸、同样的顺序：
       关键词 → 问题类型 → 处理状态 → 审核状态（新增）→ 审核起 → 审核止 → 快捷区间
     机构 / 地区 / 癌种 / 发病年度 / 审核人 / 审核人角色 不再占筛选条位置
     （它们的过滤逻辑仍保留在 applyFilters 里，深链与接口照样能传）。 */
  function renderFilter() {
    var f = ST.filters;
    var sel = function (key, label, opts, allLabel, cls) {
      return '<div class="form-group' + (cls ? ' ' + cls : '') + '"><label>' + label + '</label><select data-rqc-filter="' + key + '">' +
        optionsOf(opts, f[key], allLabel) + '</select></div>';
    };
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-body rqc-filter">' +
      /* ① 单一搜索框（2026-11-27 二改）：不再有角色下拉，角色直接在框里打字。
         关键词同时模糊匹配：审核ID / 病例ID / 患者 / 机构 / ICD-10 / 审核人 / 审核人角色 */
      '<div class="form-group f-plain rqc-f-search">' +
        '<input class="rqc-search-kw" data-rqc-filter="caseId" value="' + E(f.caseId) + '" ' +
          'placeholder="审核ID / 病例ID / 患者 / 机构 / ICD-10 / 审核人 / 角色" ' +
          'title="模糊匹配：审核ID、患者标识、病例ID、报告机构、诊断 / ICD-10、审核人、审核意见">' +
      '</div>' +
      /* ② 其余筛选项（与对账页同宽同序）：问题类型 / 处理状态 / 时间起止 */
      sel('problemType', '问题类型', dictNames('problemTypes'), '全部类型') +
      sel('status', '处理状态', dictNames('statuses'), '全部状态') +
      '<div class="form-group rqc-f-date"><label>审核起</label>' +
        '<input type="date" data-rqc-filter="auditStart" value="' + E(f.auditStart) + '"></div>' +
      '<div class="form-group rqc-f-date"><label>审核止</label>' +
        '<input type="date" data-rqc-filter="auditEnd" value="' + E(f.auditEnd) + '"></div>' +
      /* 快捷区间 + 重置：合成一格（组内横排），否则 7 格 + 按钮在 1323px 容器里放不下 */
      '<div class="form-group rqc-f-range">' +
        '<div class="rqc-f-range-in">' +
          '<div class="rqc-f-range-sel"><label>快捷区间</label>' +
            '<select data-rqc-filter="range">' +
              ['全部', '近7天', '近30天', '近90天'].map(function (v) {
                return '<option value="' + v + '"' + (f.range === v ? ' selected' : '') + '>' + v + '</option>';
              }).join('') + '</select></div>' +
          '<div class="rqc-f-range-btn">' + btn('重置', 'rqc:reset', 'btn-ghost btn-sm') + '</div>' +
        '</div>' +
      '</div>' +
    '</div></div>';
  }
  /* 「已筛条件」条已于 2026-11-27 按用户要求删除：
     筛选条本身就一行 6 个控件、选中状态一眼可见，再摊一条条件条只是重复占高。
     activeChips() 仍保留——空态提示与导出口径说明还要用它判断「有没有筛选」。 */
  function activeChips() {
    var f = ST.filters, out = [];
    var add = function (key, label, val) { out.push({ key: key, label: label, value: val }); };
    if (f.caseId) add('caseId', '关键词', f.caseId);
    if (f.org) add('org', '报告机构', f.org);
    if (f.region) add('region', '地区', f.region);
    if (f.cancer) add('cancer', '癌种', f.cancer);
    if (f.year) add('year', '发病年度', f.year);
    if (f.problemType) add('problemType', '问题类型', f.problemType);
    if (f.status) add('status', '处理状态', f.status);
    if (f.auditor) add('auditor', '审核人', f.auditor);
    if (f.auditStatus) add('auditStatus', '审核状态', f.auditStatus);
    if (f.auditStart || f.auditEnd) add('auditTime', '审核时间', (f.auditStart || '不限') + ' ~ ' + (f.auditEnd || '不限'));
    return out;
  }
  /* 页脚说明条已于 2026-11-27 按用户要求删除（含版本标记那一行）。
     RQC_BUILD 常量保留但不再显示：需要确认浏览器加载的是哪一版时，
     在控制台执行 window.RQC_BUILD 即可（调试用，不占界面）。 */
  function renderNote() { return ''; }
  /* ==================== 渲染：审核记录（清单 + 审核弹窗） ====================
      2026-11-27 列与筛选对齐：表头列 = 筛选条件能落到的那一列，一个不多一个不少。
        · 「报告机构 / 诊断」列把地区、癌种做成同格小字——地区 / 癌种筛选看的就是这里；
        · 「审核人」列把审核人角色做成小字——角色筛选看的就是这里；
        · 「上报日期」列取报告卡的上报日期（reportDate），不是确诊/发病日期——
          审核要判的是「这张卡什么时候报上来的」，发病日期在报错框里出现即可；
        · 关键词框匹配前 5 列（审核ID / 患者 / 病例ID / 机构 / 诊断·ICD-10）。 */
  function renderRecord() {
    var list = filteredList();
    var total = list.length, pages = Math.max(1, Math.ceil(total / PER));
    if (ST.page > pages) ST.page = pages;
    var start = (ST.page - 1) * PER, rows = list.slice(start, start + PER).map(function (x) { return joined(x); });
    var sub = function (t) { return '<span class="rqc-sub">' + E(t) + '</span>'; };
    var body = rows.length ? rows.map(function (l) {
      return '<tr>' +
        '<td class="mono">' + E(l.auditId) + '</td>' +
        '<td>' + E(l.name) + '</td>' +
        /* 病例ID / 报告卡ID 做成可点链接（与「错卡对账」页同一套跳转）：
           病例ID → 上报数据管理 ▸ 该卡对应源数据；报告卡ID → 报告卡列表 ▸ 该卡详情 */
        '<td class="mono">' + caseLink(l.caseId) + '</td>' +
        '<td class="mono">' + cardLink(l.reportCardId) + '</td>' +
        /* 报告机构：只留机构 + 地区（2026-11-27 用户要求去掉诊断那一行） */
        '<td class="rqc-cell-org"><div>' + E(l.org) + '</div>' +
          sub(E(l.region || '—')) + '</td>' +
        /* 上报日期（2026-11-27 由「发病日期」改为「上报日期」）：取报告卡上报日期，
           发病/确诊日期不进清单，审核弹窗的报错框里仍然能看到 */
        '<td class="mono">' + E(l.reportDate || '—') + '</td>' +
        /* 问题类型：徽章 + 审核意见摘要（工单派单时的意见，与工单详情同一份文本） */
        '<td title="' + E(l.opinion || '—') + '">' + typeBadge(l.problemType) +
          (l.opinion ? '<div class="rqc-sub" style="max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + E(l.opinion) + '</div>' : '') + '</td>' +
        /* 处理人：只有「驳回」才需要整改，才显示责任人；
           通过 / 待定 没有整改动作，一律显示「—」（2026-12-03 按用户要求收紧） */
        '<td>' + (l.status === '驳回' && l.handler ? E(l.handler) : '<span style="color:#98a2b3">—</span>') + '</td>' +
        '<td>' + statusBadge(l.status) + '</td>' +
        /* 审核人：只留姓名（2026-11-27 用户要求去掉角色小字） */
        '<td>' + E(l.auditor || '—') + '</td>' +
        '<td class="mono">' + E(l.auditTime ? l.auditTime.slice(0, 16) : '—') + '</td>' +
        /* 耗时（F07）：审核耗时小时数，待定为 0 显示「—」 */
        '<td class="mono">' + (Number(l.durationH) > 0 ? Number(l.durationH).toFixed(1) + ' h' : '—') + '</td>' +
        /* 操作列按钮文案（2026-11-27）：由「审核」改为「审核记录」，
           点开是该病例的审核历史 + 处理状态表单，叫「审核记录」更贴切 */
        '<td class="rqc-col-op" style="white-space:nowrap">' +
          link('审核记录', 'rqc:handle:' + E(l.auditId)) + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="13"><div class="rqc-empty">当前筛选条件下没有审核记录' +
      (activeChips().length ? '<br>可点筛选条右侧「重置」恢复全部' : '') + '</div></td></tr>';
    var pager = '<div class="rqc-pager">共 <b>' + total + '</b> 条　第 ' + ST.page + '/' + pages + ' 页　' +
      btn('上一页', 'rqc:page:' + Math.max(1, ST.page - 1), 'btn-ghost btn-xs') +
      btn('下一页', 'rqc:page:' + Math.min(pages, ST.page + 1), 'btn-ghost btn-xs') + '</div>';
    /* 清单头部（2026-11-27）：标题在左，按钮组右对齐；
       「导出结构化（JSON）」按钮已删除（外部取数走「API 对接」页签的接口） */
    return '<div class="panel"><div class="panel-header"><span>审核记录</span>' +
      '<span class="rqc-head-btns">' +
        btn('审核耗时统计', 'rqc:effstat', 'btn-outline btn-sm') +
        btn('导出表格（CSV）', 'rqc:export:list', 'btn-outline btn-sm') +
      '</span></div><div class="panel-body">' +
      '<div class="table-wrap" style="max-height:396px;overflow:auto"><table class="data-table rqc-tbl" id="rqc-records"><thead><tr>' +
      '<th>审核ID</th><th>患者标识</th><th>病例ID</th><th>报告卡ID</th><th>报告机构</th><th>上报日期</th>' +
      '<th>问题类型</th><th>处理人</th><th>处理状态</th><th>审核人</th><th>审核时间</th><th>耗时</th><th class="rqc-col-op" style="width:80px">操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager + '</div></div>';
  }
  /* 审核记录全量清单弹窗（openRecordsArchive）已删除（2026-12-04 用户要求）：
     它唯一入口是审核效率分析报告页脚的「审核记录清单」按钮，按钮已删，函数随之移除。
     审核耗时统计 / 导出表格（CSV）仍由「审核记录」清单头部按钮提供，功能点不受影响。 */
  /* 「审核记录」详情弹窗（2026-12-03 改为纯只读）：
     审核记录是对账与审核过程的审计流水，只能看、不能改——处理状态由工单流转自动写入
     （派单→待定、复核通过→通过、复核退回→驳回），不提供人工改状态的入口。
     弹窗内容：本条记录的事实 + 该病例的完整审核历史 + 处理留痕。 */
  function openHandle(id) {
    var l = recordOf(id);
    if (!l) { toast('未找到该审核记录', 'error'); return; }
    var p = currentPerm();
    if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
    var j = joined(l);
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:860px">' +
      '<div class="cd-header"><span>审核记录 · ' + E(l.auditId) + '</span>' +
        '<span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:14px 16px;background:#f7f9fc;max-height:74vh;overflow:auto">' +
        /* 记录信息：字段与顺序严格等于审核记录清单的 12 列，不多加一项。
           报告机构带上归属地区小字（与清单「报告机构」列的 sub 一致）。 */
        '<div class="rqc-sec" style="margin-bottom:12px">' +
          '<div class="rqc-sec-hd"><span>记录信息</span>' +
            '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">只读 · 由对账与审核流转自动写入</span></div>' +
          '<div class="rqc-sec-bd"><div class="rqc-kv">' +
            kv('审核ID', l.auditId) +
            kv('患者标识', j.name) +
            kv('病例ID', j.caseId) +
            kv('报告卡ID', j.reportCardId || '—') +
            kv('报告机构', j.org) +
            kv('归属地区', j.region) +
            kv('上报日期', j.reportDate) +
            kv('问题类型', l.problemType) +
            kv('处理人', (l.status === '驳回' && l.handler) ? l.handler : '—') +
            kv('处理状态', l.status) +
            kv('审核人', l.auditor || '—') +
            kv('审核时间', l.auditTime ? String(l.auditTime).slice(0, 16) : '—') +
            kv('耗时', Number(l.durationH) > 0 ? Number(l.durationH).toFixed(1) + ' h' : '—') +
          '</div>' +
          '<div class="rqc-sec-bd" style="padding-top:10px">' +
            '<div style="font-size:12px;color:var(--muted);margin-bottom:4px">审核意见</div>' +
            '<div class="rqc-quote">' + (l.opinion ? E(l.opinion) : '（无）') + '</div>' +
          '</div></div></div>' +
        renderCaseHistory(l) +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        btn('导出该病例审核历史', 'rqc:exportCase:' + E(l.caseId), 'btn-outline btn-sm') +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">关闭</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
  }
  /* ==================== 跳转：报告卡详情 / 上报数据源记录 ====================
     与「错卡对账」页同一套实现（那边叫 openCardDetailById / openSourceOfCard）：
     宿主提供 openReportCardDetail / openSourceDataDetail 时直接调，
     没有就退回 navigateTo + 在列表里按患者姓名定位并高亮。 */
  function gotoCardDetail(cardId) {
    if (!cardId) { toast('该记录未关联报告卡', 'error'); return; }
    if (typeof window.openReportCardDetail === 'function') {
      try { window.openReportCardDetail(cardId); return; } catch (e) { /* 退回导航 */ }
    }
    if (typeof window.navigateTo !== 'function') { toast('无法跳转报告卡', 'error'); return; }
    window.navigateTo('collection-batch');
    setTimeout(function () {
      if (typeof window.showCardDetail === 'function') {
        try { window.showCardDetail(cardId); return; } catch (e) { /* 继续按行定位 */ }
      }
      var trs = document.querySelectorAll('.data-table tbody tr');
      for (var i = 0; i < trs.length; i++) {
        if (trs[i].innerText.indexOf(cardId) < 0) continue;
        trs[i].scrollIntoView({ block: 'center' });
        trs[i].style.background = '#fff7e6';
        trs[i].style.outline = '2px solid #f0a020';
        trs[i].style.outlineOffset = '-2px';
        return;
      }
      toast('报告卡列表里没有找到 ' + cardId, 'warning');
    }, 320);
  }
  function gotoSourceOfCard(cardId, name) {
    var rec = null;
    try {
      var list = window.sourceDataRecords || [];
      for (var i = 0; i < list.length; i++) {
        var lc = list[i] && list[i].linkedCards;
        if (lc && cardId && lc.indexOf(cardId) >= 0) { rec = list[i]; break; }
      }
    } catch (e) { rec = null; }
    if (rec && typeof window.openSourceDataDetail === 'function') {
      try { window.openSourceDataDetail(rec.id); return; } catch (e) { /* 退回导航 */ }
    }
    if (typeof window.navigateTo !== 'function') { toast('无法跳转上报数据', 'error'); return; }
    window.navigateTo('datamgmt-source');
    setTimeout(function () {
      var trs = document.querySelectorAll('.data-table tbody tr');
      for (var k = 0; k < trs.length; k++) {
        if (!name || trs[k].innerText.indexOf(name) < 0) continue;
        trs[k].scrollIntoView({ block: 'center' });
        trs[k].style.background = '#fff7e6';
        trs[k].style.outline = '2px solid #f0a020';
        trs[k].style.outlineOffset = '-2px';
        toast('未找到该卡对应的源数据，已按患者「' + name + '」定位到上报数据列表', 'warning');
        return;
      }
      toast('上报数据里没有该患者的记录', 'warning');
    }, 320);
  }
  /* 单病例完整审核流程（需求 2）：
     主入口是「审核」弹窗上半部分的 renderCaseHistory（点任意一行「审核」即可看到全部记录）。
     这个独立弹窗不再挂按钮（2026-11-27 删掉行内「轨迹」，避免重复入口），
     仅保留供控制台 / 其它模块调用：window.RQC.trace(caseId)。 */
  function openTrace(caseId) {
    var c = caseById(caseId);
    if (!c) { toast('未找到该病例', 'error'); return; }
    if (!currentPerm().view) { toast('当前角色没有查看权限', 'error'); return; }
    var rows = DB.records.filter(function (x) { return x.caseId === caseId; })
      .sort(function (a, b) { return String(a.auditTime) < String(b.auditTime) ? 1 : -1; });
    var hist = [];
    rows.forEach(function (x) {
      (x.history || []).forEach(function (h) {
        hist.push({ auditId: x.auditId, status: h.status, who: h.auditor, at: h.auditTime, op: h.opinion });
      });
    });
    hist.sort(function (a, b) { return String(b.at) > String(a.at) ? 1 : -1; });
    var cur = window.RQC_API && window.RQC_API.auditInfoOf ? (window.RQC_API.auditInfoOf(caseId) || {}) : {};
    var roundRows = rows.map(function (x) {
      return '<tr>' +
        '<td class="mono">' + E(x.auditId) + '</td>' +
        '<td>' + statusBadge(x.status) + '</td>' +
        '<td>' + E(x.auditor || '—') + '</td>' +
        '<td class="mono">' + E(x.auditTime ? x.auditTime.slice(0, 16) : '—') + '</td>' +
        '<td class="num mono">' + (Number(x.durationH) > 0 ? Number(x.durationH).toFixed(1) + ' h' : '—') + '</td>' +
        '<td>' + E(x.problemType || '—') + '</td>' +
        '<td class="clip" title="' + E(x.opinion || '') + '">' + E(x.opinion || '—') + '</td>' +
      '</tr>';
    }).join('');
    var histRows = hist.length ? hist.map(function (h) {
      return '<tr><td class="mono">' + E(h.auditId) + '</td>' +
        '<td>' + statusBadge(h.status) + '</td><td>' + E(h.who || '—') + '</td>' +
        '<td class="mono">' + E(String(h.at || '—').slice(0, 16)) + '</td>' +
        '<td class="clip" title="' + E(h.op || '') + '">' + E(h.op || '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="5"><div class="rqc-empty">该病例暂无人工处理留痕（当前结论由上游登记结果写入）</div></td></tr>';
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:1000px">' +
      '<div class="cd-header"><span>审核轨迹 · ' + E(caseId) + '</span>' +
        '<span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:14px 16px;background:#f7f9fc;max-height:76vh;overflow:auto">' +
        '<div class="rqc-sec" style="margin-bottom:10px"><div class="rqc-sec-hd">' +
          '<span>病例 ' + E(caseId) + '</span>' +
          '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">' +
            E(c.name || '—') + '　·　' + E(c.org || '—') + '　·　当前「' + E(cur.status || '无审核记录') + '」</span></div>' +
          '<div class="rqc-sec-bd" style="padding:0"><div class="table-wrap"><table class="data-table rqc-tbl">' +
          '<thead><tr><th>审核ID</th><th>处理状态</th><th>审核人</th>' +
          '<th>审核时间</th><th class="num">耗时</th><th>问题类型</th><th>审核意见</th></tr></thead>' +
          '<tbody>' + (roundRows || '<tr><td colspan="7"><div class="rqc-empty">暂无审核记录</div></td></tr>') + '</tbody></table></div></div></div>' +
        '<div class="rqc-sec"><div class="rqc-sec-hd"><span>处理留痕（每次状态变更）</span>' +
          '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">共 ' + hist.length + ' 次</span></div>' +
          '<div class="rqc-sec-bd" style="padding:0"><div class="table-wrap"><table class="data-table rqc-tbl">' +
          '<thead><tr><th>审核ID</th><th>变更后状态</th><th>操作人</th><th>操作时间</th><th>意见</th></tr></thead>' +
          '<tbody>' + histRows + '</tbody></table></div></div></div>' +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">关闭</button></div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
  }
  /* F02：该病例的完整审核流程记录（按审核时间倒序），含每次审核人/意见/状态变更 */
  function renderCaseHistory(cur) {
    var rows = DB.records.filter(function (x) { return x.caseId === cur.caseId; })
      .sort(function (a, b) { return String(a.auditTime) < String(b.auditTime) ? 1 : -1; });
    var body = rows.map(function (x) {
      return '<tr>' +
        '<td>' + statusBadge(x.status) + '</td>' +
        '<td>' + E(x.auditor || '—') + '</td>' +
        '<td class="mono">' + E(x.auditTime ? x.auditTime.slice(0, 16) : '—') + '</td>' +
        '<td class="clip" title="' + E(x.opinion || '') + '">' + E(x.opinion || '—') + '</td>' +
      '</tr>';
    }).join('');
    return '<div class="rqc-sec" style="margin-bottom:10px">' +
      '<div class="rqc-sec-hd"><span>审核历史 · ' + E(cur.caseId) + '</span>' +
        '<span style="display:flex;align-items:center;gap:10px">' +
          '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">共 ' + rows.length + ' 次</span>' +
          /* 导出该病例的完整审核历史（2026-11-27 新增）：CSV，字段与本表一致 */
          btn('导出', 'rqc:exportCase:' + E(cur.caseId), 'btn-outline btn-xs') +
        '</span></div>' +
      '<div class="rqc-sec-bd" style="padding:0">' +
        '<div class="table-wrap"><table class="data-table rqc-tbl" id="rqc-history"><thead><tr>' +
        '<th>处理状态</th><th>审核人</th><th>审核时间</th><th>审核意见</th>' +
        '</tr></thead><tbody>' + (body || '<tr><td colspan="4"><div class="rqc-empty">暂无审核记录</div></td></tr>') +
        '</tbody></table></div>' +
      '</div></div>';
  }
  /* ==================== 页面装配 ==================== */
  /* 内容只出「筛选条 + 内容 + 页脚说明」；页头（标题 / 页签 / 权限视角）归外壳。
     合并进「登记质控对账」后，本模块不再自己画标题与页签。 */
  function renderBody(section) {
    if (section) ST.section = section;
    var p = currentPerm();
    if (!p.view) {
      return '<div class="rqc-empty">当前角色「' + E(ST.role) + '」没有查看权限</div>';
    }
    /* API 对接（api）：只读查询契约 + 页面内试运行，供外部系统对接取数。
       2026-11-27 新增：原先 API 契约随「规则与权限」一起下线了，
       但外部系统要取审核记录只能靠它，所以单独作为一个页签放回来。 */
    if (ST.section === 'api') return renderApi();
    /* 字典维护（dict）：维护处理状态 / 问题类型，
       与「一致性核验日志」的字典页同构（编码 / 名称 / 说明 + 增删改）。 */
    if (ST.section === 'dict') return renderDict();
    /* 审核记录（records）：筛选条 + 汇总条 + 清单。
       字典 / 权限 页已随「规则与权限」整块下线（2026-11-27）；
       审核耗时统计不再内联占页面（2026-11-27），改由清单头部按钮弹窗打开。 */
    /* 审核记录（records）：筛选条 + 清单。
       汇总条 2026-11-27 按用户要求删除；耗时统计改由清单头部按钮弹窗打开。 */
    return renderFilter() + renderRecord() + renderNote();
  }

  /* ==================== 审核耗时统计（按机构 / 按审核人） ====================
     「按病例」维度已于 2026-11-27 按用户要求删除：单卡耗时在清单「耗时」列已经逐条可见，
     统计表里按病例铺开等于把清单再列一遍，没有额外决策价值。
     口径（与汇总条一致，不另造一套）：
       · 只统计 durationH > 0 的记录（待定的记录还没耗时，算进去会把均值拉低）
       · 平均耗时 = 该分组内 durationH 之和 ÷ 有耗时的条数
       · 驳回率   = 该分组内「驳回」条数 ÷ 该分组总条数（含待定，按全量算才有意义）
       · 最长耗时 = 该分组内最大 durationH，用来看个案卡点 */
  var EFF_DIM = 'org';   /* org | auditor */
  function effRows() {
    var list = filteredList(), groups = {}, order = [];
    list.forEach(function (l) {
      var j = joined(l);
      var key = EFF_DIM === 'auditor'
        ? (l.auditor && l.auditor !== '—' ? l.auditor : '（未审核）')
        : (j.org || '—');
      var g = groups[key];
      if (!g) { g = groups[key] = { key: key, n: 0, hn: 0, sum: 0, max: 0, rej: 0, pass: 0, wait: 0 }; order.push(key); }
      g.n += 1;
      var d = Number(l.durationH) || 0;
      if (d > 0) { g.hn += 1; g.sum += d; if (d > g.max) g.max = d; }
      if (l.status === '驳回') g.rej += 1;
      else if (l.status === '通过') g.pass += 1;
      else g.wait += 1;
    });
    return order.map(function (k) { return groups[k]; });
  }
  /* 统计表不再内联占页面（2026-11-27 用户要求）：改成弹窗，由清单头部的
     「审核耗时统计」按钮打开。函数仍返回同一份 HTML，只是被放进 .cd-overlay 里渲染。 */
  function renderEffStat() {
    var rows = effRows();
    if (!rows.length) {
      return '<div class="rqc-empty">当前筛选范围内没有可统计的审核记录</div>';
    }
    var totalN = 0, totalSum = 0, totalHn = 0, totalRej = 0;
    rows.forEach(function (g) { totalN += g.n; totalSum += g.sum; totalHn += g.hn; totalRej += g.rej; });
    var dimBtn = function (k, label) {
      return '<button class="rqc-dim' + (EFF_DIM === k ? ' on' : '') + '" data-rqc="rqc:effdim:' + k + '">' + label + '</button>';
    };
    var body = rows.sort(function (a, b) {
      var aa = a.hn ? a.sum / a.hn : -1, bb = b.hn ? b.sum / b.hn : -1;
      return bb - aa;   /* 平均耗时高的排前面：卡点先看 */
    }).map(function (g) {
      var avg = g.hn ? (g.sum / g.hn).toFixed(1) : '—';
      var rate = g.n ? (g.rej / g.n * 100).toFixed(1) : '0.0';
      return '<tr>' +
        '<td>' + E(g.key) + '</td>' +
        '<td class="num">' + g.n + '</td>' +
        '<td class="num">' + (g.hn ? g.hn : '—') + '</td>' +
        '<td class="num"><b>' + avg + '</b>' + (g.hn ? ' h' : '') + '</td>' +
        '<td class="num">' + (g.max ? g.max.toFixed(1) + ' h' : '—') + '</td>' +
        '<td class="num">' + g.pass + '</td>' +
        '<td class="num">' + g.rej + '</td>' +
        '<td class="num">' + g.wait + '</td>' +
        '<td class="num">' + rate + '%</td>' +
      '</tr>';
    }).join('');
    var gAvg = totalHn ? (totalSum / totalHn).toFixed(1) : '—';
    var gRate = totalN ? (totalRej / totalN * 100).toFixed(1) : '0.0';
    return '<div class="rqc-effbar">' + dimBtn('org', '按机构') + dimBtn('auditor', '按审核人') +
        '<span class="rqc-effsum">整体平均 <b>' + gAvg + '</b> h　·　驳回率 <b>' + gRate + '</b> %　·　' +
        '共 <b>' + totalN + '</b> 条（有耗时 ' + totalHn + ' 条）</span></div>' +
      '<div class="table-wrap"><table class="data-table rqc-tbl rqc-efftbl" id="rqc-eff">' +
        '<thead><tr><th>' + (EFF_DIM === 'auditor' ? '审核人' : '报告机构') + '</th>' +
        '<th class="num">记录数</th><th class="num">有耗时</th><th class="num">平均耗时</th><th class="num">最长耗时</th>' +
        '<th class="num">通过</th><th class="num">驳回</th><th class="num">待定</th><th class="num">驳回率</th>' +
        '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  /* 打开「审核耗时统计」弹窗 */
  /* 叠层时的 z-index（2026-12-15）：本弹窗可能从「发起审核」弹窗（.cat-overlay，z-index 1200）
     里点开，而 .cd-overlay 全局只有 200，会被整层盖住。打开时取当前所有遮罩层的最高层级再 +100，
     保证新弹窗永远在最上层；没有其它遮罩时回落基础值 200，行为与原来一致。 */
  function topZIndex() {
    var base = 200, max = 0;
    var ovs = document.querySelectorAll('.cd-overlay,.cat-overlay,.cd-mask');
    for (var i = 0; i < ovs.length; i++) {
      var z = parseInt(getComputedStyle(ovs[i]).zIndex, 10);
      if (isFinite(z) && z > max) max = z;
    }
    return max >= base ? max + 100 : base;
  }
  function openEffStat() {
    if (!currentPerm().view) { toast('当前角色没有查看权限', 'error'); return; }
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.style.zIndex = String(topZIndex());
    overlay.innerHTML = '<div class="cd-dialog" style="width:1080px">' +
      '<div class="cd-header"><span>审核耗时统计</span>' +
        '<span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:14px 16px;background:#f7f9fc;max-height:74vh;overflow:auto">' +
        '<div class="rqc-sec" style="margin-bottom:0"><div class="rqc-sec-hd"><span>按维度统计审核耗时</span>' +
          '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">按当前筛选范围统计 · 待定记录无耗时，不计入均值</span></div>' +
          '<div class="rqc-sec-bd" id="rqc-eff-body">' + renderEffStat() + '</div></div>' +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        btn('生成报告', 'rqc:effReport', 'btn-primary btn-sm') +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">关闭</button></div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
  }

  /* 审核耗时统计报告（2026-11-27）：
     从「审核耗时统计」弹窗点「生成报告」，把三个维度的耗时/驳回率打成一份 A4 报告，
     可直接打印或存 PDF。统计口径与弹窗内一致（同一个 effRows），不另算一套。 */
  function openEffReport() {
    var p = currentPerm();
    if (!p.resolve) { toast('当前角色没有生成报告的权限', 'error'); return; }
    var list = filteredList();
    if (!list.length) { toast('当前筛选范围内没有审核记录，无法生成报告', 'error'); return; }
    showReportOverlay('审核耗时统计报告 · 按当前筛选范围', buildEffReportHtml(), '审核耗时统计报告');
  }
  function buildEffReportHtml() {
    var bd = 'border:1px solid #b9c2cd;padding:5px 7px;vertical-align:top;word-break:break-word';
    var th = ' style="' + bd + ';background:#eef2f7;text-align:left;font-weight:600;white-space:nowrap"';
    var h2 = function (t) { return '<h2 style="font-size:13px;margin:16px 0 6px;padding-left:7px;border-left:3px solid #3d5a80">' + E(t) + '</h2>'; };
    var list = filteredList();
    /* 三个维度各算一遍：临时切 EFF_DIM，算完复原，避免影响用户当前选中的维度 */
    var saved = EFF_DIM;
    var dims = [['org', '按报告机构'], ['auditor', '按审核人'], ['caseId', '按病例']];
    var sections = dims.map(function (d) {
      EFF_DIM = d[0];
      var rows = effRows().sort(function (a, b) {
        var aa = a.hn ? a.sum / a.hn : -1, bb = b.hn ? b.sum / b.hn : -1;
        return bb - aa;
      });
      if (!rows.length) return h2(d[1]) + '<div style="font-size:11.5px;color:#8a2533">该维度暂无数据</div>';
      var body = rows.map(function (g) {
        var avg = g.hn ? (g.sum / g.hn).toFixed(1) : '—';
        var rate = g.n ? (g.rej / g.n * 100).toFixed(1) : '0.0';
        return '<tr>' +
          '<td style="' + bd + '">' + E(g.key) + '</td>' +
          '<td style="' + bd + ';text-align:right">' + g.n + '</td>' +
          '<td style="' + bd + ';text-align:right">' + (g.hn || '—') + '</td>' +
          '<td style="' + bd + ';text-align:right;font-weight:600">' + avg + (g.hn ? ' h' : '') + '</td>' +
          '<td style="' + bd + ';text-align:right">' + (g.max ? g.max.toFixed(1) + ' h' : '—') + '</td>' +
          '<td style="' + bd + ';text-align:right">' + g.pass + '</td>' +
          '<td style="' + bd + ';text-align:right">' + g.rej + '</td>' +
          '<td style="' + bd + ';text-align:right">' + g.wait + '</td>' +
          '<td style="' + bd + ';text-align:right">' + rate + '%</td>' +
        '</tr>';
      }).join('');
      var tn = 0, ts = 0, thn = 0, tr = 0;
      rows.forEach(function (g) { tn += g.n; ts += g.sum; thn += g.hn; tr += g.rej; });
      var totalRow = '<tr style="background:#f7f9fc;font-weight:600">' +
        '<td style="' + bd + '">合计</td>' +
        '<td style="' + bd + ';text-align:right">' + tn + '</td>' +
        '<td style="' + bd + ';text-align:right">' + thn + '</td>' +
        '<td style="' + bd + ';text-align:right">' + (thn ? (ts / thn).toFixed(1) + ' h' : '—') + '</td>' +
        '<td style="' + bd + ';text-align:right">—</td>' +
        '<td style="' + bd + ';text-align:right">—</td>' +
        '<td style="' + bd + ';text-align:right">' + tr + '</td>' +
        '<td style="' + bd + ';text-align:right">—</td>' +
        '<td style="' + bd + ';text-align:right">' + (tn ? (tr / tn * 100).toFixed(1) + '%' : '—') + '</td>' +
      '</tr>';
      return h2(d[1]) +
        '<table style="border-collapse:collapse;width:100%;font-size:11px;table-layout:fixed">' +
        '<colgroup><col style="width:26%"><col style="width:8%"><col style="width:8%"><col style="width:11%">' +
        '<col style="width:11%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:12%"></colgroup>' +
        '<thead><tr><th' + th + '>' + (d[0] === 'auditor' ? '审核人' : d[0] === 'caseId' ? '病例ID' : '报告机构') + '</th>' +
        '<th' + th + ' style="text-align:right">记录数</th><th' + th + ' style="text-align:right">有耗时</th>' +
        '<th' + th + ' style="text-align:right">平均耗时</th><th' + th + ' style="text-align:right">最长耗时</th>' +
        '<th' + th + ' style="text-align:right">通过</th><th' + th + ' style="text-align:right">驳回</th>' +
        '<th' + th + ' style="text-align:right">待定</th><th' + th + ' style="text-align:right">驳回率</th>' +
        '</tr></thead><tbody>' + body + totalRow + '</tbody></table>';
    }).join('');
    EFF_DIM = saved;

    /* 汇总：整体平均耗时、最长、驳回率、审核进度 */
    var sum = 0, cnt = 0, max = 0, rej = 0, pass = 0, wait = 0;
    list.forEach(function (l) {
      var d = Number(l.durationH) || 0;
      if (d > 0) { sum += d; cnt += 1; if (d > max) max = d; }
      if (l.status === '驳回') rej += 1;
      else if (l.status === '通过') pass += 1;
      else wait += 1;
    });
    var statRows = [
      ['报告范围', scopeText()],
      ['审核记录条数', list.length + ' 条'],
      ['有耗时记录', cnt + ' 条（待定记录无耗时，不计入均值）'],
      ['整体平均耗时', (cnt ? (sum / cnt).toFixed(1) : '—') + ' h'],
      ['最长单条耗时', (max ? max.toFixed(1) + ' h' : '—')],
      ['通过 / 驳回 / 待定', pass + ' / ' + rej + ' / ' + wait + ' 条'],
      ['驳回率', (list.length ? (rej / list.length * 100).toFixed(2) : '0.00') + '%（驳回 ÷ 总数）'],
      ['审核完成率', (list.length ? (pass / list.length * 100).toFixed(2) : '0.00') + '%（通过 ÷ 总数）'],
      ['报告生成人', CURRENT_USER],
      ['报告生成时间', nowStr()]
    ].map(function (kvp) {
      return '<tr><th' + th + ' style="width:170px">' + E(kvp[0]) + '</th><td style="' + bd + '">' + E(kvp[1]) + '</td></tr>';
    }).join('');

    return '<h1 style="font-size:18px;text-align:center;margin:0 0 14px">审核耗时统计报告</h1>' +
      '<div style="border:1px solid #d8dee7;background:#f7f9fc;padding:8px 12px;margin-bottom:12px;font-size:11.5px;line-height:1.9">' +
        '数据来源：登记质控 · 审核记录　·　统计口径：平均耗时只计有耗时记录，驳回率按全量记录　·　原型演示数据' +
      '</div>' +
      h2('一、总体指标') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px">' + statRows + '</table>' +
      sections +
      '<div style="margin-top:26px;display:flex;justify-content:flex-end;gap:40px;font-size:12px">' +
        '<span>制表人：' + E(CURRENT_USER) + '</span><span>审核人：</span><span>日期：' + E(nowStr().slice(0, 10)) + '</span></div>';
  }

  /* ==================== 字典维护（2026-11-27） ====================
     参考「死亡—发病一致性核验日志」的字典页：分组按钮 + 列表 + 新增/编辑弹窗。
     两组字典：处理状态 / 问题类型。
     字段统一为 {code, name, desc}，问题类型额外带 {join, conditions}。
     改字典即时生效：筛选条选项、审核弹窗的状态下拉、问题类型判定都读同一份 DB.dict。 */
  var DICT_GROUP = 'statuses';   /* 当前选中的字典分组 */
  function dictUsedCount(key, name) {
    var n = 0;
    DB.records.forEach(function (l) {
      if (key === 'statuses' && l.status === name) n += 1;
      else if (key === 'problemTypes' && l.problemType === name) n += 1;
    });
    return n;
  }
  /* 问题类型的判定条件写成一行可读文本（与规则引擎同源） */
  /* 问题类型行的「关联逻辑校验规则」列文案（2026-12-04）：
     优先显示字典项上挂的 logicRules（来自「字典管理 ▸ 逻辑字典」）；
     没有关联时退回旧的 conditions 文本，再没有就是「未关联」。
     规则本身由逻辑字典维护，这里只按 id 反查名称，规则改名会自动跟着变。 */
  function logicRulesText(it) {
    var ids = (it && it.logicRules) || [];
    if (!ids.length) {
      var legacy = condText(it || {});
      return E(legacy === '未设置判定条件' ? '未关联' : legacy);
    }
    var rules = [];
    try { rules = (typeof dictLogicData !== 'undefined' && dictLogicData) ? dictLogicData : []; } catch (e) { rules = []; }
    var names = ids.map(function (id) {
      var hit = null;
      rules.forEach(function (r) { if (String(r.id) === String(id)) hit = r; });
      return hit
        ? (String(hit.anatomy || '') + ' × ' + String(hit.pathology || '') + (hit.status === '启用' ? '' : '（已禁用）'))
        : ('#' + id + '（规则已删除）');
    });
    return E(names.join('；'));
  }
  function condText(t) {
    if (!t.conditions || !t.conditions.length) return '未设置判定条件';
    return t.conditions.map(function (c) {
      var fm = fieldMeta(c.field), om = opMeta(c.op);
      var v = c.value == null ? '' : String(c.value);
      if (om && om.kind === 'none') return (fm ? fm.label : c.field) + ' ' + (om ? om.label : c.op);
      return (fm ? fm.label : c.field) + ' ' + (om ? om.label : c.op) + ' 「' + v + '」';
    }).join(t.join === 'or' ? ' 或 ' : ' 且 ');
  }
  function renderDict() {
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === DICT_GROUP) g = x; });
    if (!g) { DICT_GROUP = 'statuses'; g = DICT_GROUPS[0]; }
    var items = DB.dict[g.key] || [];
    var isType = g.key === 'problemTypes';
    var canCfg = !!currentPerm().config;
    var sub = DICT_GROUPS.map(function (x) {
      return '<button class="rqc-dim' + (DICT_GROUP === x.key ? ' on' : '') +
        '" data-rqc="rqc:dictgroup:' + x.key + '">' + E(x.label) +
        '<span class="rqc-dim-n">' + ((DB.dict[x.key] || []).length) + '</span></button>';
    }).join('');
    var rows = items.map(function (it) {
      var used = dictUsedCount(g.key, it.name);
      return '<tr>' +
        '<td class="mono">' + E(it.code) + '</td>' +
        '<td><b>' + E(it.name) + '</b></td>' +
        '<td>' + E(it.desc || '—') + '</td>' +
        (isType ? '<td style="font-size:11.5px;line-height:1.7">' + logicRulesText(it) + '</td>' : '') +
        '<td class="num">' + used + '</td>' +
        '<td style="white-space:nowrap">' +
          link('编辑', 'rqc:dict:edit:' + E(it.code)) +
          (canCfg ? '<span style="color:#e2e8f0;margin:0 4px">|</span>' + link('删除', 'rqc:dict:del:' + E(it.code)) : '') +
        '</td></tr>';
    }).join('');
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-header"><span>字典维护</span>' +
        '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">' + E(g.hint) + '</span>' +
        (canCfg ? btn('新增字典项', 'rqc:dict:new', 'btn-primary btn-sm') : '') +
      '</div><div class="panel-body">' +
        '<div class="rqc-dictsub">' + sub + '</div>' +
        '<div class="rqc-count" style="margin-bottom:8px">共 <b>' + items.length + '</b> 项' +
          (canCfg ? '' : '　·　当前角色「' + E(ST.role) + '」没有配置权限，只能查看') + '</div>' +
        '<div class="table-wrap"><table class="data-table rqc-tbl" id="rqc-dict">' +
          '<thead><tr><th>编码</th><th>名称</th><th>说明</th>' +
          (isType ? '<th>关联逻辑校验规则</th>' : '') +
          '<th class="num">被引用</th><th style="width:110px">操作</th></tr></thead>' +
          '<tbody>' + (rows || '<tr><td colspan="' + (isType ? 6 : 5) + '"><div class="rqc-empty">该分组暂无字典项</div></td></tr>') +
        '</tbody></table></div>' +
      '</div></div>' +
      '<div class="rqc-note">字典改动即时生效：筛选条选项、审核弹窗的处理状态下拉、问题类型判定都读同一份字典。' +
        '「被引用」是当前审核记录里用到该名称的条数，删除前请先确认。</div>';
  }
  /* 新增 / 编辑字典项弹窗 */
  function openDictModal(code) {
    if (!currentPerm().config) { toast('当前角色没有配置权限', 'error'); return; }
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === DICT_GROUP) g = x; });
    if (!g) return;
    var items = DB.dict[g.key] || [];
    var it = null;
    if (code) items.forEach(function (x) { if (x.code === code) it = x; });
    var isNew = !it;
    var isType = g.key === 'problemTypes';
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:560px">' +
      '<div class="cd-header"><span>' + (isNew ? '新增' : '编辑') + '字典项 · ' + E(g.label) + '</span>' +
        '<span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:16px;background:#f7f9fc">' +
        '<div class="rqc-form">' +
          '<div class="form-group"><label>编码 <span class="rqc-req">*</span></label>' +
            '<input id="rqc-d-code" value="' + E(it ? it.code : '') + '"' + (isNew ? '' : ' readonly') +
            ' placeholder="如 ' + g.code + '04"></div>' +
          '<div class="form-group"><label>名称 <span class="rqc-req">*</span></label>' +
            '<input id="rqc-d-name" value="' + E(it ? it.name : '') + '" placeholder="字典项显示名称"></div>' +
          '<div class="form-group"><label>说明</label>' +
            '<textarea id="rqc-d-desc" rows="2" placeholder="业务含义 / 使用说明">' + E(it ? it.desc || '' : '') + '</textarea></div>' +
          (isType ? (function () {
            /* 逻辑校验字典关联（2026-12-04 用户要求）：
               原来是只读提示「判定条件由规则引擎维护…」，现在改成下拉多选，
               直接关联「字典管理 ▸ 逻辑字典」里的规则（window.dictLogicData）。
               选中的规则 id 存在字典项的 logicRules 字段，随字典一起落库；
               规则本身仍由逻辑字典页面维护，这里只做关联，不复制条件。 */
            var picked = (it && it.logicRules) || [];
            var rules = [];
            try { rules = (typeof dictLogicData !== 'undefined' && dictLogicData) ? dictLogicData : []; } catch (e) { rules = []; }
            var enabled = rules.filter(function (r) { return r && r.status === '启用'; });
            var opts = enabled.map(function (r) {
              var id = String(r.id);
              var label = String(r.anatomy || '') + ' × ' + String(r.pathology || '');
              var on = picked.map(String).indexOf(id) >= 0;
              return '<option value="' + E(id) + '"' + (on ? ' selected' : '') + '>' +
                E(label) + (r.version ? '（' + E(r.version) + '）' : '') + '</option>';
            }).join('');
            return '<div class="form-group"><label>关联逻辑校验规则' +
                '<span style="font-weight:400;font-size:11.5px;color:#94a3b8;margin-left:6px">可多选（Ctrl / ⌘ 点选）</span></label>' +
              '<select id="rqc-d-rules" multiple size="' + Math.max(4, Math.min(8, enabled.length || 4)) + '" ' +
                'style="width:100%;min-height:96px;border:1px solid #d1d8e0;border-radius:5px;padding:4px;font-size:12.5px">' +
                opts + '</select>' +
              '<div style="margin-top:4px;font-size:11.5px;color:#94a3b8">' +
                (enabled.length
                  ? '来自「字典管理 ▸ 逻辑字典」，只列出启用中的规则；规则内容请在那边维护。'
                  : '逻辑字典里暂无启用中的规则，请先到「字典管理 ▸ 逻辑字典」新增。') +
                (picked.length ? '　已关联 ' + picked.length + ' 条。' : '') +
              '</div></div>' +
              (picked.length ? '<div class="rqc-note" style="margin:0">已关联规则：' +
                E(picked.map(function (id) {
                  var hit = null;
                  rules.forEach(function (r) { if (String(r.id) === String(id)) hit = r; });
                  return hit ? (hit.anatomy + ' × ' + hit.pathology) : ('#' + id);
                }).join('；')) + '</div>' : '');
          })() : '') +
          '<div class="rqc-err" id="rqc-d-err"></div>' +
        '</div>' +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">取消</button>' +
        btn('保存', 'rqc:dict:save:' + (isNew ? '__new__' : E(code)), 'btn-primary btn-sm') +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
    var inp = overlay.querySelector('#rqc-d-code');
    if (inp && isNew) setTimeout(function () { inp.focus(); }, 50);
  }
  function saveDictItem(code) {
    if (!currentPerm().config) { toast('当前角色没有配置权限', 'error'); return; }
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === DICT_GROUP) g = x; });
    if (!g) return;
    var box = document.querySelector('.cd-overlay');
    if (!box) return;
    var cEl = box.querySelector('#rqc-d-code'), nEl = box.querySelector('#rqc-d-name'), dEl = box.querySelector('#rqc-d-desc');
    var rEl = box.querySelector('#rqc-d-rules');
    var errEl = box.querySelector('#rqc-d-err');
    var cd = cEl ? String(cEl.value || '').trim() : '';
    var nm = nEl ? String(nEl.value || '').trim() : '';
    var ds = dEl ? String(dEl.value || '').trim() : '';
    /* 关联的逻辑校验规则 id 列表（仅问题类型分组有该控件） */
    var logicRules = null;
    if (rEl) {
      logicRules = Array.prototype.slice.call(rEl.options)
        .filter(function (o) { return o.selected; })
        .map(function (o) { return o.value; });
    }
    var isNew = code === '__new__';
    if (!isNew) cd = code;   /* 编码是主键，编辑时不允许改 */
    if (!cd) { if (errEl) errEl.textContent = '编码不能为空'; return; }
    if (!nm) { if (errEl) errEl.textContent = '名称不能为空'; return; }
    var items = DB.dict[g.key] || (DB.dict[g.key] = []);
    var dup = null;
    items.forEach(function (x) { if (x.code === cd && (isNew || x.code !== code)) dup = x; });
    if (dup) { if (errEl) errEl.textContent = '编码「' + cd + '」已存在'; return; }
    var nameDup = null;
    items.forEach(function (x) { if (x.name === nm && x.code !== code) nameDup = x; });
    if (nameDup) { if (errEl) errEl.textContent = '名称「' + nm + '」已被 ' + nameDup.code + ' 使用'; return; }
    if (isNew) {
      var fresh = { code: cd, name: nm, desc: ds, join: 'and', conditions: [] };
      if (logicRules) fresh.logicRules = logicRules;
      items.push(fresh);
    } else {
      var t = null;
      items.forEach(function (x) { if (x.code === code) t = x; });
      if (!t) { toast('未找到该字典项', 'error'); return; }
      /* 改名要同步已落库的记录，否则筛选与统计会对不上 */
      if (t.name !== nm) {
        DB.records.forEach(function (l) {
          if (g.key === 'statuses' && l.status === t.name) l.status = nm;
          else if (g.key === 'problemTypes' && l.problemType === t.name) l.problemType = nm;
        });
      }
      t.name = nm; t.desc = ds;
      /* 关联的逻辑校验规则：只在问题类型分组、且弹窗里确实渲染了该控件时才覆盖 */
      if (logicRules) t.logicRules = logicRules;
    }
    save();
    box.remove();
    refresh();
    toast('已保存字典项「' + nm + '」');
  }
  function delDictItem(code) {
    if (!currentPerm().config) { toast('当前角色没有配置权限', 'error'); return; }
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === DICT_GROUP) g = x; });
    if (!g) return;
    var items = DB.dict[g.key] || [];
    var it = null;
    items.forEach(function (x) { if (x.code === code) it = x; });
    if (!it) { toast('未找到该字典项', 'error'); return; }
    var used = dictUsedCount(g.key, it.name);
    if (used > 0) { toast('「' + it.name + '」已被 ' + used + ' 条审核记录引用，不能删除', 'error'); return; }
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:420px">' +
      '<div class="cd-header"><span>删除字典项</span><span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:18px;font-size:13px;line-height:1.9">' +
        '确定删除「<b>' + E(it.name) + '</b>」（' + E(it.code) + '）吗？<br>' +
        '<span style="color:var(--muted);font-size:12px">删除后筛选条与下拉里不再出现该项，已落库的记录不受影响。</span></div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end">' +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">取消</button>' +
        btn('确认删除', 'rqc:dict:delok:' + E(code), 'btn-primary btn-sm') + '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
  }
  function delDictConfirm(code) {
    if (!currentPerm().config) { toast('当前角色没有配置权限', 'error'); return; }
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === DICT_GROUP) g = x; });
    if (!g) return;
    var items = DB.dict[g.key] || [];
    var idx = -1;
    items.forEach(function (x, i) { if (x.code === code) idx = i; });
    if (idx < 0) { toast('未找到该字典项', 'error'); return; }
    var nm = items[idx].name;
    items.splice(idx, 1);
    save();
    document.querySelectorAll('.cd-overlay').forEach(function (o) { o.remove(); });
    refresh();
    toast('已删除字典项「' + nm + '」');
  }

  /* ==================== API 对接（只读契约 + 试运行） ====================
     对外只暴露「查」：外部系统（省级平台 / 数据共享 / 报表工具）按病例、状态、
     时间范围拉审核记录，字段与 JSON 导出完全一致（同一个 apiItems 映射），
     这样「页面上导出的文件」和「接口返回的结构」不会各写一套而对不上。
     原型阶段没有真实网关：下面每个端点都是契约说明 + 用当前库真跑一次，
     返回的就是真数据，只是不过 HTTP。 */
  var API_ENDPOINTS = [
    {
      id: 'list', method: 'GET', path: '/api/registration-qc/records',
      title: '审核记录列表（分页）',
      desc: '按病例 / 状态 / 问题类型 / 审核时间范围查询审核记录，返回分页结果。',
      params: [
        ['caseId', 'string', '否', '病例ID，精确匹配'],
        ['status', 'string', '否', '处理状态：待定 / 驳回 / 通过'],
        ['problemType', 'string', '否', '问题类型（取问题类型字典）'],
        ['auditStart', 'date', '否', '审核时间起（含），YYYY-MM-DD'],
        ['auditEnd', 'date', '否', '审核时间止（含），YYYY-MM-DD'],
        ['page', 'int', '否', '页码，默认 1'],
        ['pageSize', 'int', '否', '每页条数，默认 20，上限 200']
      ]
    },
    {
      id: 'one', method: 'GET', path: '/api/registration-qc/records/{auditId}',
      title: '单条审核记录',
      desc: '按审核ID取单条记录，含处理历史（多次处理的完整留痕）。',
      params: [['auditId', 'string', '是', '审核ID，形如 AUD-2026-00001']]
    },
    {
      id: 'byCase', method: 'GET', path: '/api/registration-qc/cases/{caseId}/audits',
      title: '某病例的审核轨迹',
      desc: '按病例ID取该病例全部审核记录，按审核时间倒序。',
      params: [['caseId', 'string', '是', '病例ID，形如 JX-C000091']]
    },
    {
      id: 'stats', method: 'GET', path: '/api/registration-qc/stats',
      title: '审核进度统计',
      desc: '按处理状态汇总条数与占比，用于外部看板。',
      params: [
        ['auditStart', 'date', '否', '审核时间起（含）'],
        ['auditEnd', 'date', '否', '审核时间止（含）']
      ]
    }
  ];
  function apiBase() {
    try { return location.origin; } catch (e) { return ''; }
  }
  /* 试运行：把页面上的筛选条件当请求参数，直接在当前库上跑一遍 */
  function apiRun(id, q) {
    var kw = String((q && q.caseId) || '').trim();
    var st = (q && q.status) || '';
    var pt = (q && q.problemType) || '';
    var ds = (q && q.auditStart) || '';
    var de = (q && q.auditEnd) || '';
    var hit = DB.records.filter(function (l) {
      if (kw && String(l.caseId).toLowerCase().indexOf(kw.toLowerCase()) < 0 &&
        String(l.auditId).toLowerCase().indexOf(kw.toLowerCase()) < 0) return false;
      if (st && l.status !== st) return false;
      if (pt && l.problemType !== pt) return false;
      var d = String(l.auditTime || '').slice(0, 10);
      if (ds && d && d < ds) return false;
      if (de && d && d > de) return false;
      return true;
    });
    var page = Math.max(1, Number((q && q.page) || 1));
    var size = Math.min(200, Math.max(1, Number((q && q.pageSize) || 20)));
    var base = {
      traceId: 'req-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4),
      generatedAt: nowStr(),
      note: '原型试运行：数据来自本页内存库，未经 HTTP 网关与鉴权'
    };
    if (id === 'list') {
      var start = (page - 1) * size;
      return Object.assign({}, base, {
        total: hit.length, page: page, pageSize: size,
        items: apiItems(hit.slice(start, start + size))
      });
    }
    if (id === 'one') {
      var one = recordOf(kw) || null;
      return Object.assign({}, base, one ? { item: apiItems([one])[0] } : { item: null, error: '未找到该审核记录：' + (kw || '(空)') });
    }
    if (id === 'byCase') {
      var rows = hit.slice().sort(function (a, b) {
        return String(b.auditTime || '') > String(a.auditTime || '') ? 1 : -1;
      });
      return Object.assign({}, base, {
        caseId: kw || null, total: rows.length, items: apiItems(rows)
      });
    }
    /* stats */
    var by = {}, order = dictNames('statuses');
    hit.forEach(function (l) { by[l.status] = (by[l.status] || 0) + 1; });
    return Object.assign({}, base, {
      total: hit.length,
      byStatus: order.filter(function (s) { return by[s]; }).map(function (s) {
        return { status: s, count: by[s], ratio: hit.length ? Number((by[s] / hit.length * 100).toFixed(2)) : 0 };
      })
    });
  }
  /* 试运行表单里的当前值（模块级，切换端点时保留） */
  var API_Q = { caseId: '', status: '', problemType: '', auditStart: '', auditEnd: '', page: 1, pageSize: 20 };
  var API_ACTIVE = 'list';
  var API_OUT = '';
  function renderApi() {
    var ep = null;
    API_ENDPOINTS.forEach(function (x) { if (x.id === API_ACTIVE) ep = x; });
    if (!ep) { API_ACTIVE = 'list'; ep = API_ENDPOINTS[0]; }
    var tabs = API_ENDPOINTS.map(function (x) {
      return '<button class="rqc-api-tab' + (x.id === API_ACTIVE ? ' on' : '') + '" data-rqc="rqc:api:' + x.id + '">' +
        '<span class="m">' + x.method + '</span>' + E(x.path.replace('/api/registration-qc', '')) + '</button>';
    }).join('');
    var params = ep.params.map(function (r) {
      return '<tr><td class="mono">' + E(r[0]) + '</td><td>' + E(r[1]) + '</td>' +
        '<td>' + (r[2] === '是' ? '<span class="rqc-req">必填</span>' : '选填') + '</td><td>' + E(r[3]) + '</td></tr>';
    }).join('');
    var statusOpts = '<option value="">不限</option>' + dictNames('statuses').map(function (n) {
      return '<option value="' + E(n) + '"' + (API_Q.status === n ? ' selected' : '') + '>' + E(n) + '</option>';
    }).join('');
    var typeOpts = '<option value="">不限</option>' + dictNames('problemTypes').map(function (n) {
      return '<option value="' + E(n) + '"' + (API_Q.problemType === n ? ' selected' : '') + '>' + E(n) + '</option>';
    }).join('');
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-header"><span>API 对接</span>' +
        '<span style="font-weight:400;font-size:11.5px;color:var(--muted)">只读查询 · 字段与「导出结构化（JSON）」完全一致</span></div>' +
      '<div class="panel-body">' +
        '<div class="rqc-api-tabs">' + tabs + '</div>' +
        '<div class="rqc-api-url"><span class="m">' + ep.method + '</span>' +
          '<code>' + E(apiBase()) + E(ep.path) + '</code>' +
          '<button class="btn btn-ghost btn-xs" data-rqc="rqc:apiCopy">复制地址</button></div>' +
        '<div class="rqc-api-desc">' + E(ep.title) + '：' + E(ep.desc) + '</div>' +
        '<table class="rqc-param"><thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead>' +
          '<tbody>' + params + '</tbody></table>' +
        '<div class="rqc-group">试运行（用当前库真实数据跑一次，不经过网关）</div>' +
        '<div class="rqc-filter rqc-api-form">' +
          '<div class="form-group rqc-f-kw"><label>病例ID / 审核ID</label>' +
            '<input data-rqc-apif="caseId" value="' + E(API_Q.caseId) + '" placeholder="' + (ep.id === 'one' ? 'AUD-2026-00001' : 'JX-C000091') + '"></div>' +
          '<div class="form-group"><label>处理状态</label><select data-rqc-apif="status">' + statusOpts + '</select></div>' +
          '<div class="form-group"><label>问题类型</label><select data-rqc-apif="problemType">' + typeOpts + '</select></div>' +
          '<div class="form-group rqc-f-date"><label>审核起</label><input type="date" data-rqc-apif="auditStart" value="' + E(API_Q.auditStart) + '"></div>' +
          '<div class="form-group rqc-f-date"><label>审核止</label><input type="date" data-rqc-apif="auditEnd" value="' + E(API_Q.auditEnd) + '"></div>' +
          '<div class="form-group f-plain"><button class="btn btn-primary btn-sm" data-rqc="rqc:apiRun">发送请求</button></div>' +
        '</div>' +
        (API_OUT ? '<div class="rqc-group">响应（JSON）</div>' +
          '<pre class="rqc-code" id="rqc-api-out">' + E(API_OUT) + '</pre>' : '') +
      '</div></div>' +
    '<div class="rqc-note">原型说明：本页只提供接口契约与页面内试运行，未部署真实网关、鉴权与限流；' +
      '接入时按同一路径与字段实现即可，返回结构与 JSON 导出一致（schema: dsh.registration-qc.record/v1）。</div>';
  }
  /* 独立运行（不挂外壳）时的整页渲染 */
  function renderPage() {
    return '<div class="rqc-wrap">' + renderHead() + renderBody() + '</div>';
  }
  function refresh() {
    /* 嵌入外壳时重绘权归外壳，否则会覆盖它的页头与页签 */
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) {
      window.QC_HUB.refresh(); return;
    }
    var box = document.getElementById('pageContainer');
    if (!box) return;
    var top = box.scrollTop;
    box.innerHTML = renderPage();
    injectCss();
    if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
    box.scrollTop = top;
  }

  /* ==================== 导出 / 报告 ==================== */
  /* 导出单个病例的完整审核历史：
     「审核」弹窗里点「导出」把该病例的全部审核记录存成 CSV。
     列与弹窗里的历史表一致（状态 / 审核人 / 时间 / 意见），
     另补 审核ID、病例ID、耗时、问题类型，方便审计时直接对账。
     2026-12-02：删除「审核轮次」「审核人角色」列（多级审核概念已下线）。 */
  function exportCaseHistory(caseId) {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限', 'error'); return; }
    var c = caseById(caseId);
    if (!c) { toast('未找到该病例', 'error'); return; }
    var rows = DB.records.filter(function (x) { return x.caseId === caseId; })
      .sort(function (a, b) { return String(a.auditTime) < String(b.auditTime) ? 1 : -1; });
    if (!rows.length) { toast('该病例暂无审核记录可导出', 'error'); return; }
    var head = ['审核ID', '病例ID', '患者标识', '报告机构',
      '处理状态', '审核人', '审核时间', '耗时(h)', '问题类型', '审核意见'];
    var lines = [
      '# 单病例审核历史',
      '# 病例ID：' + caseId + '　患者：' + (c.name || '—') + '　机构：' + (c.org || '—'),
      '# 导出人：' + CURRENT_USER + '　导出时间：' + nowStr(),
      '# 记录数：' + rows.length,
      head.map(csvCell).join(',')
    ].concat(rows.map(function (x) {
      return [x.auditId, caseId, c.name || '', c.org || '',
        x.status, x.auditor, x.auditTime, Number(x.durationH) || '', x.problemType, x.opinion].map(csvCell).join(',');
    }));
    download('审核历史_' + caseId + '_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出该病例 ' + rows.length + ' 条审核历史');
  }
  /* ==================== 审核流程记录导出（管理分析用） ====================
     一行 = 一次处理流转（记录 × 其 history 里的一次状态变更），不是一行一条记录。
     这样才能分析「平均几次审核才通过」「谁退回最多」「各环节停留多久」。
     CSV 与 JSON 字段完全一致，两份可交叉核对。 */
  function flowRowsOf(list) {
    var out = [];
    list.forEach(function (l) {
      var j = joined(l);
      var hist = (l.history && l.history.length) ? l.history : [];
      if (!hist.length) {
        /* 没有留痕的记录仍然出一行（当前状态即结论），否则总量会对不上 */
        out.push({
          auditId: l.auditId, caseId: j.caseId, reportCardId: j.reportCardId, patient: j.name,
          org: j.org, region: j.region, problemType: l.problemType,
          handler: (l.status === '驳回' && l.handler) ? l.handler : '',
          status: l.status, auditor: l.auditor || '', auditTime: l.auditTime || '',
          opinion: l.opinion || '', step: 1, stepCount: 1, durationH: Number(l.durationH) || 0,
          woId: l.woId || ''
        });
        return;
      }
      hist.forEach(function (h, i) {
        out.push({
          auditId: l.auditId, caseId: j.caseId, reportCardId: j.reportCardId, patient: j.name,
          org: j.org, region: j.region, problemType: l.problemType,
          handler: (h.status === '驳回' && l.handler) ? l.handler : '',
          status: h.status || '', auditor: h.auditor || '', auditTime: h.auditTime || '',
          opinion: h.opinion || '', step: i + 1, stepCount: hist.length,
          durationH: Number(l.durationH) || 0, woId: l.woId || ''
        });
      });
    });
    out.sort(function (a, b) {
      var x = String(a.auditTime || ''), y = String(b.auditTime || '');
      if (!x && !y) return 0;
      if (!x) return 1;
      if (!y) return -1;
      return x < y ? 1 : x > y ? -1 : 0;
    });
    return out;
  }
  function exportAuditFlowCsv() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = filteredList();
    if (!list.length) { toast('当前筛选范围内没有审核记录可导出', 'error'); return; }
    var rows = flowRowsOf(list);
    var head = ['审核ID', '病例ID', '报告卡ID', '患者标识', '报告机构', '归属地区', '问题类型',
      '处理人', '流转状态', '审核人', '审核时间', '审核意见', '第几步', '本轮共几步', '记录耗时(h)', '来源工单'];
    var lines = [
      '# 审核流程记录（管理分析用）',
      '# 一行 = 一次流转；同一审核ID出现多行表示被多次退回 / 复核',
      '# 导出人：' + CURRENT_USER + '　导出时间：' + nowStr(),
      '# 筛选条件：' + scopeText(),
      '# 审核记录数：' + list.length + ' 条　流转记录数：' + rows.length + ' 行',
      head.map(csvCell).join(',')
    ].concat(rows.map(function (r) {
      return [r.auditId, r.caseId, r.reportCardId, r.patient, r.org, r.region, r.problemType,
        r.handler, r.status, r.auditor, r.auditTime, r.opinion, r.step, r.stepCount,
        r.durationH || '', r.woId].map(csvCell).join(',');
    }));
    download('审核流程记录_' + stamp() + '.csv', lines.join(String.fromCharCode(13) + String.fromCharCode(10)));
    toast('已导出 ' + rows.length + ' 行流转记录（' + list.length + ' 条审核记录）');
  }
  function exportAuditFlowJson() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = filteredList();
    if (!list.length) { toast('当前筛选范围内没有审核记录可导出', 'error'); return; }
    var rows = flowRowsOf(list);
    var byStatus = {}, byAuditor = {}, byOrg = {}, retry = 0;
    rows.forEach(function (r) {
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      if (r.auditor) byAuditor[r.auditor] = (byAuditor[r.auditor] || 0) + 1;
      byOrg[r.org] = (byOrg[r.org] || 0) + 1;
    });
    list.forEach(function (l) { if ((l.history || []).length > 1) retry += 1; });
    var payload = {
      schema: 'dsh.registration-qc.audit-flow/v1',
      exportedBy: CURRENT_USER,
      exportedAt: nowStr(),
      range: scopeText(),
      totalRecords: list.length,
      totalFlows: rows.length,
      summary: {
        byStatus: byStatus, byAuditor: byAuditor, byOrg: byOrg,
        retriedRecords: retry,
        avgSteps: list.length ? Number((rows.length / list.length).toFixed(2)) : 0
      },
      items: rows
    };
    download('审核流程记录_' + stamp() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('已导出 ' + rows.length + ' 行流转记录（含聚合摘要）');
  }
  /* 报告 / 清单弹窗底部的「导出流程记录（CSV / JSON）」按钮已删除（2026-12-04 用户要求）：
     报告页脚只剩「关闭」+「导出 Word」，exportBtnsHtml 随之移除。
     exportAuditFlowCsv / exportAuditFlowJson 保留——「审核记录」清单头部仍可能调用，
     且是独立功能点，不随按钮一起删。 */

  function exportList() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = ST.exportScope === 'all' ? DB.records.slice() : filteredList();
    if (!list.length) { toast('当前范围内没有记录可导出', 'error'); return; }
    /* CSV 列与页面清单保持一致（2026-11-27：「发病日期」→「上报日期」，
       取值换成报告卡上报日期；发病/确诊日期另列一栏，审计时两个都要能查到） */
    var head = ['审核ID', '病例ID', '患者标识', '报告机构', '诊断 / ICD-10', '上报日期', '发病日期', '问题类型',
      '处理状态', '审核状态', '审核人', '审核时间', '审核意见'];
    var lines = [
      '# 登记质控清单',
      '# 导出人：' + CURRENT_USER + '（模拟登录人）',
      '# 导出时间：' + nowStr(),
      '# 导出范围：' + (ST.exportScope === 'all' ? '全部可访问日志' : '当前查询结果'),
      '# 筛选条件：' + scopeText(),
      '# 记录数：' + list.length,
      head.map(csvCell).join(',')
    ].concat(list.map(function (l) {
      var j = joined(l);
      return [l.auditId, j.caseId, j.name, j.org, l.icd10, j.reportDate, j.incidenceDate, l.problemType,
        l.status, j.auditStatus, l.auditor, l.auditTime, l.opinion].map(csvCell).join(',');
    }));
    download('登记质控清单_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出 ' + list.length + ' 条（表格清单，Excel 可直接打开）');
  }
  /* 一条审核记录的对外结构：JSON 导出与 A12 查询接口共用同一映射，
     保证「导出的结构化文件」与「接口返回」字段完全一致（与对账侧 apiItems 同思路）。 */
  function apiItems(list) {
    return list.map(function (l) {
      var j = joined(l);
      return {
        auditId: l.auditId,
        caseId: l.caseId,
        reportCardId: j.reportCardId || null,
        patientName: j.name,
        problemType: l.problemType,
        status: l.status,
        auditStatus: j.auditStatus || null,
        auditor: l.auditor === '—' ? null : (l.auditor || null),
        auditTime: l.auditTime || null,
        opinion: l.opinion || null,
        durationH: Number(l.durationH) || 0,
        handleHistory: (l.history || []).map(function (h) {
          return { status: h.status, operator: h.operator, time: h.handleTime || h.auditTime, reason: h.opinion || h.reason };
        }),
        caseRef: {
          org: j.org, region: j.region, cancer: j.cancer,
          icd10: l.icd10, reportDate: j.reportDate || null,
          incidenceDate: l.incidenceDate, diagnosis: j.diagnosis || null
        }
      };
    });
  }
  /* A08 结构化文件导出（JSON）：与 A05 的 CSV 表格是两件事。
     CSV 给人看/审计留档，JSON 给程序读（无 BOM、无 # 注释行，JSON.parse 直接吃）。
     scope='analysis' 按分析筛选范围导出，'work' 按工作台导出范围。 */
  function exportJson(scope) {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var isAf = scope === 'analysis';
    var list = isAf ? analysisRows() : (ST.exportScope === 'all' ? DB.records.slice() : filteredList());
    if (!list.length) { toast(isAf ? '当前分析范围内没有记录可导出' : '当前范围内没有记录可导出', 'error'); return; }
    var items = apiItems(list);
    var payload = {
      schema: 'dsh.registration-qc.record/v1',
      exportedBy: CURRENT_USER,
      exportedAt: nowStr(),
      range: isAf
        ? ('分析范围：' + analysisScopeText())
        : ('工作台：' + (ST.exportScope === 'all' ? '全部可访问记录' : '当前查询结果') + '；' + scopeText()),
      total: items.length,
      items: items
    };
    download('登记审核记录_' + stamp() + '.json',
      JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    toast('已导出 ' + items.length + ' 条（JSON 结构化文件，可直接用于管理分析）');
  }
    /* 分析页的结构化导出（按分析范围，JSON）——原 CSV 版已废：
     「结构化文件」的验收标准是程序能直接解析，带 # 注释行的 CSV 不满足。 */
  function exportReport() { exportJson('analysis'); }

/* ---------- F12 问题处理报告（一份总报告，A4 打印） ---------- */
  /* 只保留「一份总的处理报告」：覆盖当前筛选范围内全部问题日志，
     逐条列出审核人 / 审核时间 / 审核意见，不做单条病例报告。 */
  function openReport() {
    openScopeReport();
  }
  /* 报告弹窗骨架：A4 版面预览 + 导出 Word（2026-12-04 用户要求，原「导出 PDF」改为导出 Word） */
  function showReportOverlay(title, html, printTitle, extraBtns) {
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.style.zIndex = String(topZIndex());
    overlay.innerHTML = '<div class="cd-dialog" style="width:880px"><div class="cd-header">' +
      '<span>' + E(title) + '</span>' +
      '<span class="cd-close" data-rqc-close="1">×</span></div>' +
      '<div class="cd-body" style="background:#f3f6fa;padding:16px">' +
        '<div style="width:794px;max-width:100%;margin:0 auto;background:#fff;border:1px solid #d8dee7;padding:26px 28px;' +
          'font-family:\'Microsoft YaHei\',sans-serif;font-size:12px;line-height:1.75;color:#1b2432">' + html + '</div>' +
      '</div>' +
      '<div style="padding:10px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px">' +
        (extraBtns || '') +
        '<button class="btn btn-ghost btn-sm" data-rqc-close="1">关闭</button>' +
        '<button class="btn btn-primary btn-sm" id="rqc-word">导出 Word</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-rqc-close'))) overlay.remove();
    });
    overlay.querySelector('#rqc-word').onclick = function () { exportWord(html, printTitle); };
    return overlay;
  }

  /* 导出 Word（.doc）：把报告 HTML 套上 Word 认的 MIME 头，浏览器下载后用 Word 打开即是正常文档。
     不依赖任何第三方库，表格边框 / 表头底色 / 分页规则都写在样式里，Word 能识别。
     生成的是 HTML-in-doc 形式（Word 官方支持的兼容格式），不是 OOXML，但打开与另存 .docx 都正常。 */
  function exportWord(html, title) {
    var css =
      '@page{size:A4;margin:14mm}' +
      'body{font-family:"Microsoft YaHei",sans-serif;color:#1b2432;font-size:12px;line-height:1.7}' +
      'h1{font-size:18px;text-align:center;margin:0 0 12px}' +
      'h2{font-size:13px;margin:16px 0 6px;padding-left:7px;border-left:3px solid #3d5a80}' +
      'table{border-collapse:collapse;width:100%;font-size:12px}' +
      'thead{display:table-header-group}tr{page-break-inside:avoid}' +
      'th,td{border:1px solid #b9c2cd;padding:6px 8px;vertical-align:top;word-break:break-word}' +
      'th{background:#eef2f7;font-weight:600;text-align:left}';
    /* \ufeff BOM：Word 打开中文才不会乱码 */
    var doc = '\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta charset="utf-8"><title>' + E(title || '报告') + '</title>' +
      '<style>' + css + '</style></head><body>' + html + '</body></html>';
    var name = String(title || '报告').replace(/[\\/:*?"<>|]/g, '_') + '_' +
      (function () {
        var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
      })() + '.doc';
    try {
      var blob = new Blob([doc], { type: 'application/msword;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
      toast('已导出 Word：' + name);
    } catch (e) {
      toast('导出 Word 失败：' + (e && e.message ? e.message : e), 'error');
    }
  }
  /* ---------- F12 范围汇总：按当前分析筛选生成「数据一致性问题处理报告」 ----------
     报告对象是「处理结果」而非单条问题事实：审核人、审核时间、审核意见逐条列出，
     并给出审核进度统计与按审核人 / 处理状态的分布，用于审计与问题追溯。 */
  function openScopeReport() {
    var p = currentPerm();
    if (!p.resolve) { toast('当前角色没有生成处理报告的权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = analysisRows();
    if (!list.length) { toast('当前筛选范围内没有审核记录，无法生成报告', 'error'); return; }
    /* 报告页脚按钮（2026-12-04 用户要求）：
       「审核记录清单」「导出流程记录（CSV）」「导出流程记录（JSON）」三个按钮全部删除，
       页脚只留「关闭」+「导出 Word」。 */
    showReportOverlay('审核效率分析报告 · 按当前筛选范围', buildScopeReportHtml(list),
      '审核效率分析报告', '');
  }
  function buildScopeReportHtml(list) {
    var bd = 'border:1px solid #b9c2cd;padding:5px 7px;vertical-align:top;word-break:break-word';
    var th = ' style="' + bd + ';background:#eef2f7;text-align:left;font-weight:600;white-space:nowrap"';
    var h2 = function (t) { return '<h2 style="font-size:13px;margin:16px 0 6px;padding-left:7px;border-left:3px solid #3d5a80">' + E(t) + '</h2>'; };
    var rows = list.map(function (l) { return joined(l); });

    /* 一、审核进度统计
       口径：待定 = 未受理；驳回 = 已受理但未通过；通过 = 已闭环。
       未闭环数 = 待定 + 驳回；完成率按「已闭环 ÷ 总数」，避免把中间态算成已完成。 */
    var byStatus = {}, byOperator = {}, closed = 0, open = 0, untouched = 0, inProgress = 0;
    var typeMap = {};
    rows.forEach(function (j) {
      var s = j.status;
      byStatus[s] = (byStatus[s] || 0) + 1;
      typeMap[j.problemType] = (typeMap[j.problemType] || 0) + 1;
      if (s === '待定') { open += 1; untouched += 1; }
      else if (s === '驳回') { open += 1; inProgress += 1; }
      else { closed += 1; byOperator[j.auditor] = (byOperator[j.auditor] || 0) + 1; }
    });
    var statRows = [
      ['报告范围', scopeText()],
      ['审核记录条数', list.length + ' 条'],
      ['已闭环 / 未闭环', closed + ' / ' + open + ' 条'],
      ['其中：未受理（待定）', untouched + ' 条'],
      ['其中：处理中（驳回）', inProgress + ' 条'],
      ['审核完成率', (list.length ? (closed / list.length * 100).toFixed(2) : '0.00') + '%（已闭环 ÷ 总数）'],
      ['报告生成人', CURRENT_USER],
      ['报告生成时间', nowStr()]
    ].map(function (kvp) {
      return '<tr><th' + th + ' style="' + bd + ';background:#eef2f7;width:170px">' + E(kvp[0]) + '</th>' +
        '<td style="' + bd + '">' + E(kvp[1]) + '</td></tr>';
    }).join('');

    /* 状态分布按字典顺序输出，而不是按名称排序（保持 待定→驳回→通过 的可读顺序） */
    var statusOrder = dictNames('statuses');
    var statusRows = Object.keys(byStatus).sort(function (a, b) {
      var ia = statusOrder.indexOf(a), ib = statusOrder.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + byStatus[k] + '</td>' +
        '<td style="' + bd + '">' + (list.length ? (byStatus[k] / list.length * 100).toFixed(2) : '0.00') + '%</td></tr>';
    }).join('');
    var typeRows = Object.keys(typeMap).sort().map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + typeMap[k] + '</td></tr>';
    }).join('');
    var opKeys = Object.keys(byOperator).sort(function (a, b) { return byOperator[b] - byOperator[a]; });
    var opRows = opKeys.length ? opKeys.map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + byOperator[k] + '</td>' +
        '<td style="' + bd + '">' + (closed ? (byOperator[k] / closed * 100).toFixed(2) : '0.00') + '%</td></tr>';
    }).join('') : '<tr><td colspan="3" style="' + bd + ';color:#8a2533">该范围内暂无已闭环记录，审核人为空</td></tr>';

    /* 五、明细：逐条列出审核人 / 时间 / 原因，这是报告的核心诉求 */
    var detailRows = rows.map(function (j) {
      return '<tr>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.auditId) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.name) + '</td>' +
        '<td style="' + bd + '">' + E(j.org) + '</td>' +
        '<td style="' + bd + '">' + E(j.problemType) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.status) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.auditor) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.auditTime || '—') + '</td>' +
        '<td style="' + bd + '">' + E(j.opinion || '—') + '</td>' +
      '</tr>';
    }).join('');

    /* 三、处理记录流水（多次处理的完整留痕，按时间倒序） */
    var histRows = [];
    rows.forEach(function (j) {
      (j.history || []).forEach(function (h) {
        histRows.push({ auditId: j.auditId, name: j.name, status: h.status, op: h.auditor, at: h.auditTime, reason: h.opinion });
      });
    });
    histRows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    var histTable = histRows.length
      ? '<table style="border-collapse:collapse;width:100%;font-size:11.5px"><thead><tr>' +
        '<th' + th + '>审核ID</th><th' + th + '>患者</th><th' + th + '>处理状态</th>' +
        '<th' + th + '>审核人</th><th' + th + '>审核时间</th><th' + th + '>审核意见</th></tr></thead><tbody>' +
        histRows.map(function (h) {
          return '<tr><td style="' + bd + '">' + E(h.auditId) + '</td><td style="' + bd + '">' + E(h.name) +
            '</td><td style="' + bd + '">' + E(h.status) + '</td><td style="' + bd + '">' + E(h.op) +
            '</td><td style="' + bd + '">' + E(h.at) + '</td><td style="' + bd + '">' + E(h.reason || '—') + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<div style="font-size:11.5px;color:var(--muted)">该范围内暂无人工处理记录；当前处理结果均由上游登记结果写入。</div>';

    return '<h1 style="font-size:18px;text-align:center;margin:0 0 14px">审核效率分析报告</h1>' +
      '<div style="border:1px solid #d8dee7;background:#f7f9fc;padding:8px 12px;margin-bottom:12px;font-size:11.5px;line-height:1.9">' +
        '数据来源：登记质控　·　统计口径：问题发生率按病例 ID 去重　·　原型演示数据' +
      '</div>' +
      h2('一、报告范围与审核进度') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px">' + statRows + '</table>' +
      h2('二、按处理状态分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">处理状态</th><th' + th + '>条数</th><th' + th + '>占比</th>' +
        '</tr></thead><tbody>' + statusRows + '</tbody></table>' +
      h2('三、按问题类型分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">问题类型</th><th' + th + '>条数</th>' +
        '</tr></thead><tbody>' + typeRows + '</tbody></table>' +
      h2('四、按审核人工作量') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">审核人</th><th' + th + '>通过条数</th><th' + th + '>占通过比例</th>' +
        '</tr></thead><tbody>' + opRows + '</tbody></table>' +
      h2('五、审核明细（含审核人 / 时间 / 意见）') +
      '<table style="border-collapse:collapse;width:100%;font-size:11px;table-layout:fixed">' +
      '<colgroup><col style="width:10%"><col style="width:7%"><col style="width:12%"><col style="width:13%">' +
        '<col style="width:7%"><col style="width:7%"><col style="width:17%"><col style="width:27%"></colgroup>' +
      '<thead><tr>' +
        '<th' + th + '>审核ID</th><th' + th + '>患者标识</th><th' + th + '>机构</th><th' + th + '>问题类型</th>' +
        '<th' + th + '>处理状态</th><th' + th + '>审核人</th>' +
        '<th' + th + '>审核时间</th><th' + th + '>审核意见</th>' +
        '</tr></thead><tbody>' + detailRows + '</tbody></table>' +
      h2('六、处理记录流水（多次处理留痕）') +
      histTable +
      '<div style="margin-top:26px;display:flex;justify-content:flex-end;gap:40px;font-size:12px">' +
        '<span>制表人：' + E(CURRENT_USER) + '</span><span>审核人：</span><span>日期：' + E(nowStr().slice(0, 10)) + '</span></div>';
  }
  /* printHtml 已删除（2026-12-04）：报告页脚改为「导出 Word」，不再走打印对话框。
     其它模块（死亡一致性 / 多源对账 / 随访分析）各自有独立的同名函数，不受影响。 */


  /* ==================== 供外部无界面写审核结论 ====================
     多源对账页的「审核」弹窗走这里：与 saveStatus 同一套规则（只改处理结果字段、
     history 追加不覆盖、「通过」联动 MRL 冲突结案），只是不依赖 DOM 表单。 */
  function auditByCase(caseId, status, opinion, who) {
    if (!caseId) return { ok: false, msg: '缺少病例ID' };
    if (status !== '待定' && status !== '通过' && status !== '驳回') {
      return { ok: false, msg: '不支持的审核结论：' + status };
    }
    var l = null;
    DB.records.forEach(function (r) {
      if (String(r.caseId) !== String(caseId)) return;
      if (!l) { l = r; return; }
      /* auditTime 为空 = 尚未审核过的记录，不能当成「最新」：
         否则一张卡同时有「驳回（有时间）」和「待定（无时间）」时，
         会写到待定那条上，驳回那条的历史就断了。 */
      var a = String(r.auditTime || ''), b = String(l.auditTime || '');
      if (a && (!b || a >= b)) l = r;
    });
    if (!l) return { ok: false, msg: '该病例在审核记录中没有对应记录，无法写入审核结论' };
    var reason = String(opinion || '').trim();
    if (status === l.status) return { ok: false, msg: '审核结论与当前状态相同（当前「' + l.status + '」）' };
    var at = nowStr();
    var actor = who || CURRENT_USER;
    /* 审核意见选填（2026-11-27）：留空时按结论自动补一句，history 与报告不留空 */
    var txt = reason || (status === '通过' ? '审核通过，以主记录为准'
      : status === '驳回' ? '退回机构修正后重报' : '退回未审核，等待复核受理');
    l.history = l.history || [];
    l.history.push({ status: status, auditor: actor, auditTime: at, opinion: txt });
    l.status = status;
    l.auditor = actor;
    l.auditTime = at;
    l.opinion = txt;
    /* 处理人只在「驳回」（需整改）时有意义：通过 / 待定一律清空，
       避免清单里出现「通过还给某人挂着整改责任」的错位（2026-12-03） */
    if (status !== '驳回') l.handler = '';
    save();
    var resolved = 0;
    if (status === '通过' && window.MRL_API && window.MRL_API.resolveByCase) {
      try { resolved = window.MRL_API.resolveByCase(l.caseId, '审核通过，以主记录为准', actor) || 0; } catch (e2) { resolved = 0; }
    }
    return { ok: true, status: status, auditTime: at, resolved: resolved };
  }
  /* ==================== F09 演示：模拟上游登记写入并自动关联 ==================== */
  /* 判定改用当前字典里的判定规则（与「问题类型」配置同源），
     所以新增/编辑问题类型条件后，这个入口的判定结果也随之变化。 */
  function pushUpstream() {
    var logged = {};
    DB.records.forEach(function (l) { logged[l.caseId] = 1; });
    var candidates = DB.cases.filter(function (d) {
      if (!d.verified || logged[d.caseId]) return false;
      return matchConflictTypes(d).length > 0;
    });
    if (!candidates.length) {
      toast('当前没有待写入的模拟登记结果（按现有判定规则，已登记事件均已覆盖）', 'error');
      return;
    }
    var d = candidates[0];
    var hits = matchConflictTypes(d);
    var seq = DB.records.length + 1;
    var newLog = {
      auditId: 'AUD-2026-' + pad(seq, 5),
      caseId: d.caseId, icd10: d.icd10,
      incidenceDate: d.incidenceDate,
      diagnosis: hits[0].name === '日期逻辑异常'
        ? '发病日期（' + d.incidenceDate + '）晚于报告日期（' + d.reportDate + '）'
        : '诊断 ' + d.diagnosis + '，ICD-10 编码 ' + d.icd10 + '，需核实',
      problemType: hits[0].name,
      status: dictNames('statuses')[0] || '待定',
      auditor: '—', auditTime: '', opinion: '',
      history: []
    };
    DB.records.push(newLog);
    save();
    ST.page = 1;
    refresh();
    toast('已写入 ' + newLog.auditId + '，关联 ' + d.caseId);
  }

  /* ==================== 事件委托 ==================== */
  function onAction(act) {
    var parts = act.split(':'), cmd = parts[1];
    var p = currentPerm();

    if (cmd === 'section') {
      ST.section = parts[2]; ST.page = 1; refresh(); return;
    }
    /* API 对接页：切端点 / 发送试运行 / 复制地址 */
    if (cmd === 'api') {
      API_ACTIVE = parts[2] || 'list';
      API_OUT = '';
      refresh(); return;
    }
    if (cmd === 'apiRun') {
      var ep = null;
      API_ENDPOINTS.forEach(function (x) { if (x.id === API_ACTIVE) ep = x; });
      var q = JSON.parse(JSON.stringify(API_Q));
      var res = apiRun(API_ACTIVE, q);
      API_OUT = JSON.stringify(res, null, 2);
      refresh();
      toast('试运行完成：' + (res.total != null ? res.total + ' 条' : (res.item ? '命中 1 条' : '无结果')) +
        '（原型试运行，未经网关）');
      return;
    }
    if (cmd === 'apiCopy') {
      var epc = null;
      API_ENDPOINTS.forEach(function (x) { if (x.id === API_ACTIVE) epc = x; });
      var url = apiBase() + (epc ? epc.path : '');
      var ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url); ok = true; }
      } catch (e) { ok = false; }
      if (!ok) {
        try {
          var ta = document.createElement('textarea');
          ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
          ok = true;
        } catch (e2) { ok = false; }
      }
      toast(ok ? '接口地址已复制：' + url : '复制失败，请手动选中地址复制', ok ? 'success' : 'error');
      return;
    }
    if (cmd === 'reset') {
      ST.filters = { caseId: '', problemType: '', status: '', org: '', region: '', cancer: '', year: '', auditor: '',
        auditStatus: '', range: '全部', auditStart: '', auditEnd: '' };
      ST.page = 1; refresh(); return;
    }
    /* unfilter 分支已随「已筛条件」条删除（2026-11-27）：只保留整条「重置」 */
    /* 审核耗时统计的维度切换：按机构 / 按审核人（「按病例」已删，2026-11-27）。
       统计在弹窗里，切换后只重绘弹窗内部，不动整页（否则弹窗会被页面重绘冲掉）。 */
    /* 字典维护：分组切换 / 新增 / 编辑 / 删除 */
    if (cmd === 'dictgroup') { DICT_GROUP = parts[2] || 'statuses'; refresh(); return; }
    if (cmd === 'dict') {
      var sub2 = parts[2];
      if (sub2 === 'new') { openDictModal(''); return; }
      if (sub2 === 'edit') { openDictModal(parts.slice(3).join(':')); return; }
      if (sub2 === 'del') { delDictItem(parts.slice(3).join(':')); return; }
      if (sub2 === 'save') { saveDictItem(parts.slice(3).join(':')); return; }
      if (sub2 === 'delok') { delDictConfirm(parts.slice(3).join(':')); return; }
      return;
    }
    if (cmd === 'effstat') { openEffStat(); return; }
    /* 审核记录全量清单弹窗已删除（2026-12-04 用户要求），cmd=archive 不再有入口 */
    /* 审核耗时统计报告：从统计弹窗点「生成报告」 */
    if (cmd === 'effReport') { openEffReport(); return; }
    if (cmd === 'effdim') {
      EFF_DIM = parts[2] === 'auditor' ? 'auditor' : 'org';
      var body = document.getElementById('rqc-eff-body');
      if (body) body.innerHTML = renderEffStat();
      else refresh();
      return;
    }
    if (cmd === 'handle') {
      if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
      openHandle(parts.slice(2).join(':'));
      return;
    }
    /* 行内「轨迹」入口已删除（2026-11-27）：需求原文只要求「查看指定病例的完整审核流程记录」，
       「审核」弹窗上半部分（renderCaseHistory）已经逐条列出该病例的状态/审核人/时间/意见，
       再加一个按钮属于重复入口，还占操作列宽度。openTrace 保留但不再挂按钮，
       需要时可从控制台 window.RQC.trace(caseId) 调用。 */
    /* 病例ID / 报告卡ID 跳转（2026-11-27，与错卡对账页同一套行为）：
       先关掉可能挂着的弹窗，再按目标页定位，避免弹窗盖在详情页上。 */
    if (cmd === 'src' || cmd === 'card') {
      var arg = parts.slice(2).join(':');
      var ovs = document.querySelectorAll('.cd-overlay');
      for (var oi = 0; oi < ovs.length; oi++) ovs[oi].remove();
      if (cmd === 'card') { gotoCardDetail(arg); return; }
      var cc = caseById(arg) || {};
      gotoSourceOfCard(cc.reportCardId || '', cc.name || '');
      return;
    }
    if (cmd === 'page') { ST.page = Number(parts[2]) || 1; refresh(); return; }
    if (cmd === 'report') { openReport(); return; }
    if (cmd === 'export') {
      /* 2026-11-27：「导出结构化（JSON）」按钮已从页面删除（外部取数走「API 对接」页签），
         这里只保留清单 CSV 与报告两条路径 */
      if (parts[2] === 'list') exportList();
      else exportReport();
      return;
    }
    /* 单病例审核历史导出：动作名是 rqc:exportCase:<caseId>，
       按 ':' 拆开后 cmd = 'exportCase'（不是 'export'），必须单独一支，否则落空 */
    if (cmd === 'exportCase') { exportCaseHistory(parts.slice(2).join(':')); return; }
    /* 审核流程记录导出（管理分析用）：CSV 给 Excel 透视，JSON 给 BI */
    if (cmd === 'flowCsv') { exportAuditFlowCsv(); return; }
    if (cmd === 'flowJson') { exportAuditFlowJson(); return; }
    if (cmd === 'push') { pushUpstream(); return; }
    /* 行内「对账明细」：切到外壳「错卡对账」页签并限定该病例 */
    if (cmd === 'torecon') {
      if (window.QC_HUB && window.QC_HUB.go) window.QC_HUB.go('recon', { caseId: parts.slice(2).join(':') });
      return;
    }
    /* saveStatus 分支已删除（2026-12-03）：审核记录改为纯只读，不再提供人工改状态入口 */
    /* dictgroup / dict / runapi / copyapi 四个分支已随「规则与权限」下线删除（2026-11-27） */
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-rqc]') : null;
    if (!el) return;
    var act = el.getAttribute('data-rqc') || '';
    if (act.indexOf('rqc:') !== 0) return;
    e.preventDefault();
    onAction(act);
  });
  var caseIdTimer = null;
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var f = el.getAttribute('data-rqc-filter');
    if (f === 'role') {
      ST.role = el.value; refresh();
      toast('已切换为「' + el.value + '」，访问权限按矩阵即时生效');
      return;
    }
    if (f === 'exportScope') { ST.exportScope = el.value; return; }
    /* API 对接页的试运行参数：只记值，不重绘（重绘会丢焦点、把刚填的框清掉） */
    var af = el.getAttribute('data-rqc-apif');
    if (af) { API_Q[af] = el.value; return; }
    if (f === 'range') {
      /* 快捷区间只负责一次填好起止日期框；选回「全部」时清掉起止与 since 语义 */
      var days = { '近7天': 7, '近30天': 30, '近90天': 90 }[el.value] || 0;
      ST.filters.range = el.value;
      if (days) {
        ST.filters.auditStart = ymdStr(new Date(Date.now() - days * 86400000));
        ST.filters.auditEnd = todayStr();
      } else {
        ST.filters.auditStart = '';
        ST.filters.auditEnd = '';
      }
      ST.page = 1; refresh(); return;
    }
    if (f === 'auditStart' || f === 'auditEnd') {
      /* 手改日期即离开快捷区间，下拉回到「全部」避免显示与实际区间不一致 */
      ST.filters[f] = el.value;
      ST.filters.range = '全部';
      ST.page = 1; refresh(); return;
    }
    if (f) { ST.filters[f] = el.value; ST.page = 1; refresh(); return; }
    var pm = el.getAttribute('data-rqc-perm');
    if (pm) {
      if (!currentPerm().config) {
        el.checked = !el.checked;
        toast('当前角色没有配置权限，权限矩阵只读', 'error'); return;
      }
      var bits = pm.split('|'), key = bits.pop(), role = bits.join('|');
      var row = null;
      DB.perms.forEach(function (x) { if (x.role === role) row = x; });
      if (row) { row[key] = !!el.checked; save(); toast('已更新「' + role + '」的' + key + '权限，即时生效'); }
      return;
    }
  });
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var af = el.getAttribute('data-rqc-apif');
    if (af) { API_Q[af] = el.value; return; }
    if (el.getAttribute('data-rqc-filter') !== 'caseId') return;
    clearTimeout(caseIdTimer);
    var v = el.value;
    caseIdTimer = setTimeout(function () {
      /* 只在值真的变了才重绘：否则每敲一个字都整块重绘，
         既打断输入（光标要手动复位），也会让焦点节点在派发途中被移除而报 NotFoundError。 */
      if (String(ST.filters.caseId || '') === String(v)) return;
      var box = document.getElementById('pageContainer');
      if (box) { try { if (el.blur) el.blur(); } catch (e1) {} }
      ST.filters.caseId = v; ST.page = 1; refresh();
      var again = document.querySelector('[data-rqc-filter="caseId"]');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    }, 320);
  });

  /* ==================== 菜单注入 + 路由接管 ==================== */
  function injectMenu() {
    if (typeof menuData === 'undefined' || !menuData) return;
    /* 合并后菜单由外壳（reg-qc-hub.js）统一注入，本模块不再自己动手，
       否则会出现「登记质控」+「多源数据对账日志」两个入口并存 */
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    /* 幂等：先摘掉任何已存在的同名项（含历史遗留的一级项或错挂分组） */
    function strip(list) {
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] && list[i].id === PAGE) { list.splice(i, 1); continue; }
        if (list[i] && list[i].children) strip(list[i].children);
      }
    }
    strip(menuData);
    /* 作为一级菜单注入，插在「质控管理」之前：
       ① 二级菜单藏在默认折叠的分组里，用户多次反馈找不到；
       ② 插在「质控管理」之后会被它展开的十余个子项挤到首屏之外，故放在其前面。 */
    var item = { id: PAGE, label: '登记质控对账', icon: '●' };
    var qcIdx = -1;
    for (var i = 0; i < menuData.length; i++) if (menuData[i] && menuData[i].id === 'quality-control') { qcIdx = i; break; }
    if (qcIdx >= 0) menuData.splice(qcIdx, 0, item);
    else menuData.push(item);
    /* 同步角色权限树（只读沿用既有角色体系，不新增角色） */
    if (typeof roleMenuTree !== 'undefined' && roleMenuTree && roleMenuTree.length) {
      for (var k = 0; k < roleMenuTree.length; k++) {
        var grp = roleMenuTree[k];
        if (!grp || !grp.children) continue;
        for (var m = grp.children.length - 1; m >= 0; m--) if (grp.children[m] && grp.children[m].id === PAGE) grp.children.splice(m, 1);
        if (grp.group === '审核质控') grp.children.push({ id: PAGE, label: '登记质控对账' });
      }
    }
  }
  injectMenu();

  /* 入口已在首屏可见区（插在「质控管理」之前），不再自动展开任何分组，
     避免展开的十余个子项把入口挤出视口。 */
  function expandParentMenu() { /* 保留空实现：历史调用点仍引用此函数名 */ return true; }

  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    var sid = String(id);
    if (sid === PAGE || sid.indexOf(PAGE + '|') === 0) {
      /* 合并后路由唯一入口是外壳：本模块不自绘整页，交给 QC_HUB 决定页签 */
      if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) {
        window.QC_HUB.route(sid);
        return;
      }
      /* 深链 registration-qc|<caseId>：从病例带参进入时自动定位该病例 */
      var tail = sid.slice(PAGE.length + 1);
      if (tail) {
        ST.filters.caseId = tail;
        ST.page = 1;
      }
      var box = document.getElementById('pageContainer');
      if (box) box.innerHTML = renderPage();
      injectCss();
      expandParentMenu();
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE);
      if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE);
      if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent');
      if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* 深链直达：外壳在时全部交给外壳（避免两处解析 hash 互相覆盖） */
  document.addEventListener('DOMContentLoaded', function () {
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) window.renderPage(h);
    setTimeout(expandParentMenu, 0);
    setTimeout(expandParentMenu, 200);
    setTimeout(expandParentMenu, 600);
  });
  window.addEventListener('hashchange', function () {
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) window.renderPage(h);
  });

  /* 全局出口：供其它模块「从病例带参进入审核记录」 */
  window.RQC_API = {
    /* 演示重置（2026-12-21）：剔除这些病例的审核记录并还原为确定性种子，
       不保留演示派单 / 审核 / 复核写入的真实状态；字典、权限等其它数据不动。 */
    resetDemoCases: function (caseIds) {
      var ids = {};
      (caseIds || []).forEach(function (id) { ids[String(id)] = 1; });
      if (!Object.keys(ids).length) return false;
      var fresh = buildSeed().records.filter(function (l) { return ids[String(l.caseId)]; });
      DB.records = DB.records.filter(function (l) { return !ids[String(l.caseId)]; }).concat(fresh);
      return save();
    },
    /* 该病例最新一条审核记录的处理状态（按审核时间倒序取第一条）；无记录返回 ''。
       「多源对账」列表的「审核状态」列由它派生，不落库、只读展示。 */
    latestStatusOf: function (caseId) {
      var best = null;
      DB.records.forEach(function (l) {
        if (String(l.caseId) !== String(caseId)) return;
        if (!best) { best = l; return; }
        /* auditTime 为空 = 尚未审核，不能盖掉有时间的审核结论 */
        var a = String(l.auditTime || ''), b = String(best.auditTime || '');
        if (a && (!b || a >= b)) best = l;
      });
      return best ? best.status : '';
    },
    /* 该病例最新审核记录的审核时间（yyyy-MM-dd HH:mm:ss）；无记录返回 ''。
       供错卡对账按「审核时间」维度筛选使用。 */
    latestAuditTimeOf: function (caseId) {
      var best = null;
      DB.records.forEach(function (l) {
        if (String(l.caseId) !== String(caseId)) return;
        if (!l.auditTime) return;
        if (!best || String(l.auditTime) >= String(best.auditTime)) best = l;
      });
      return best ? String(best.auditTime) : '';
    },
    /* 该病例的全部审核记录（2026-12-04：审核记录不再是独立页签，
       改为在错卡对账的审核弹窗里按病例展示）。只回展示所需事实。 */
    recordsOfCase: function (caseId) {
      var out = [];
      if (!caseId) return out;
      DB.records.forEach(function (l) {
        if (String(l.caseId) !== String(caseId)) return;
        out.push({
          auditId: l.auditId,
          /* 来源整改工单号：审核弹窗用它把「处理状态」对齐到工单当前节点 */
          woId: l.woId || '',
          status: l.status || '待定',
          problemType: l.problemType || '',
          /* 处理人只在「驳回」时才有意义，其它状态一律不带 */
          handler: (l.status === '驳回' && l.handler) ? l.handler : '',
          auditor: l.auditor || '',
          auditTime: l.auditTime || '',
          durationH: Number(l.durationH) || 0,
          opinion: l.opinion || '',
          traceCount: (l.history || []).length
        });
      });
      out.sort(function (a, b) { return String(a.auditTime) < String(b.auditTime) ? 1 : -1; });
      return out;
    },
    /* 逻辑字典规则的执行统计（2026-12-10：「字典管理 ▸ 逻辑字典 ▸ 质控统计」读取）。
       口径：只有「问题类型」字典项上挂了 int.logicRules 的规则才有真实命中源——
       该问题类型下的每条审核记录给关联规则计一次触发；
       处理状态为「通过」（问题已确认消除）计已修复，待定 / 驳回计为现存待修复。
       同一 auditId 对同一条规则只计一次（同一规则可被多个问题类型关联）。
       返回 { 规则ID: {hits, open, fixed, types:['问题类型名']} }；
       未出现在返回值里的规则 = 没被任何问题类型关联，调用方自行决定是否兜底。 */
    logicRuleStats: function () {
      var out = {};
      var types = (DB.dict && DB.dict.problemTypes) || [];
      types.forEach(function (t) {
        if (!t || !t.name) return;
        var ids = t.logicRules || [];
        if (!ids.length) return;
        var recs = DB.records.filter(function (l) { return String(l.problemType) === String(t.name); });
        ids.forEach(function (id) {
          var key = String(id);
          var st = out[key];
          if (!st) { st = out[key] = { hits: 0, open: 0, fixed: 0, types: [], seen: {} }; }
          if (st.types.indexOf(t.name) < 0) st.types.push(t.name);
          recs.forEach(function (l) {
            if (st.seen[l.auditId]) return;
            st.seen[l.auditId] = 1;
            st.hits += 1;
            if (l.status === '通过') st.fixed += 1; else st.open += 1;
          });
        });
      });
      Object.keys(out).forEach(function (k) { delete out[k].seen; });
      return out;
    },
    /* 该病例最新审核记录的完整事实 + 处理历史（对账页审核弹窗只读展示用）
       history 直接返回落库数组，不做「补当前记录」的猜测：
       种子数据 history 为空是事实（那条记录还没有任何处理动作），
       硬补一条会让「历史条数」与真实留痕数对不上，也会让审计看不出留痕起点。 */
    auditInfoOf: function (caseId) {
      var best = null;
      DB.records.forEach(function (l) {
        if (String(l.caseId) !== String(caseId)) return;
        if (!best) { best = l; return; }
        /* 同 auditByCase：auditTime 为空视为「尚未审核」，排在有时间的记录之后 */
        var a = String(l.auditTime || ''), b = String(best.auditTime || '');
        if (a && (!b || a >= b)) best = l;
      });
      if (!best) return {};
      return {
        status: best.status, auditor: best.auditor, auditTime: best.auditTime,
        opinion: best.opinion,
        auditId: best.auditId,
        history: (best.history || []).slice()
      };
    },
    /* 写入审核结论（对账页「审核」弹窗的唯一写入口，返回 {ok, msg, resolved}） */
    audit: function (caseId, status, opinion, operator) {
      return auditByCase(caseId, status, opinion, operator);
    },
    /* 新增一条审核记录（整改工单派单时调用）：返回新审计ID或 null。
       与 audit 的区别：audit 改现有记录的状态，createRecord 往列表里加一行，
       这样「审核记录」页签能直接看到本次派单产生的新审核。
       woId = 来源整改工单号，用于幂等（同一工单重复调用不会再加行）。
       info = 工单上的补充字段（处理人 / 涉及字段 / 机校结果 / 轮次 / 审核意见），
       让审核记录清单与工单详情显示同一套事实，不各存一份。 */
    createRecord: function (caseId, status, opinion, who, problemType, woId, info) {
      if (!caseId) return null;
      /* 幂等：该工单已有记录就直接返回它的审计号，不重复建 */
      if (woId) {
        var hit = null;
        DB.records.forEach(function (r) { if (r.woId === woId) hit = r; });
        if (hit) return hit.auditId;
      }
      var c = null;
      DB.cases.forEach(function (x) { if (String(x.caseId) === String(caseId)) c = x; });
      if (!c) return null;
      info = info || {};
      var seq = DB.records.length + 1;
      var at = nowStr();
      var actor = who || CURRENT_USER;
      var txt = String(opinion || '').trim() || '审核派单，待整改后复核';
      var rec = {
        auditId: 'AUD-2026-' + pad(seq, 5),
        caseId: c.caseId,
        woId: woId || '',
        /* 以下几项来自整改工单，让审核记录与工单详情显示同一事实 */
        handler: info.handler || '',
        handlerAccount: info.handlerAccount || '',
        icd10: c.icd10,
        incidenceDate: c.incidenceDate,
        diagnosis: '诊断 ' + (c.diagnosis || '—') + '，ICD-10 编码 ' + (c.icd10 || '—') + '，需核实',
        problemType: problemType || '编码错误',
        status: status || '待定',
        auditor: actor,
        auditTime: at,
        opinion: txt,
        durationH: 0,
        history: [{ status: status || '待定', auditor: actor, auditTime: at, opinion: txt }]
      };
      DB.records.push(rec);
      var ok = save();
      /* 需求 9.4：审核结论为「通过」时，该病例所有「存在冲突」的对账日志
         自动置「已解决」。派单时就选「通过」也走同一条规则，不能只在复核通过时结案。 */
      if (ok && (status === '通过') && window.MRL_API && window.MRL_API.resolveByCase) {
        try { window.MRL_API.resolveByCase(c.caseId, '审核通过，以主记录为准', actor); } catch (e) {}
      }
      return ok ? rec.auditId : null;
    },
    /* 只在「驳回」时设置处理人，其余状态传空字符串清空。
       工单复核通过 / 退回时调用，保证清单里的责任人跟状态一致。 */
    setHandler: function (caseId, handlerName) {
      if (!caseId) return false;
      var hit = false;
      DB.records.forEach(function (r) {
        if (String(r.caseId) !== String(caseId)) return;
        r.handler = handlerName || '';
        hit = true;
      });
      if (hit) save();
      return hit;
    }
  };
  window.RQC = {
    pageId: PAGE,
    build: RQC_BUILD,
    state: ST,
    db: function () { return DB; },
    render: renderPage,
    /* 合并后的对外接口：外壳（reg-qc-hub.js）只调这几个 */
    renderBody: renderBody,
    injectCss: injectCss,
    setSection: function (s) { if (s) ST.section = s; ST.page = 1; },
    setRole: function (r) { if (r) ST.role = r; },
    role: function () { return ST.role; },
    section: function () { return ST.section; },
    perms: function () { return DB.perms; },
    save: save,
    /* 单病例完整审核流程（只读弹窗）。行内按钮已删，留给控制台/其它模块调用 */
    trace: function (caseId) { openTrace(caseId); },
    /* 审核耗时统计弹窗（F14）：原入口「审核记录」清单头部按钮随页签下线消失，
       现由审核记录区块（card-audit-ticket.js recordsSectionHtml）调用。 */
    openEffStat: function () { openEffStat(); },
    jump: function (caseId) {
      ST.filters.caseId = caseId || '';
      ST.page = 1;
      /* 2026-12-04：审核记录页签已下线，定位病例改为落到错卡对账页；
         该病例的审核记录在对账行内「审核 / 审核中」弹窗里就能看到。 */
      if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) {
        if (typeof window.QC_HUB.go === 'function') window.QC_HUB.go('recon', { caseId: caseId || '' });
        return;
      }
      if (typeof window.navigateTo === 'function') window.navigateTo(PAGE + (caseId ? '|' + caseId : ''));
      else window.renderPage(PAGE);
    }
  };
})();

