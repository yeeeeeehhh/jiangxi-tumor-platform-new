/* ============================================================================
 * death-consistency-log.js — 死亡信息管理 ▸ 一致性核验日志
 *
 * 依据：《死亡—发病一致性核验日志产品方案》（本会话上一轮交付）
 *   · 入口放在「死亡信息管理」分组内，菜单由脚本幂等注入
 *   · 单页 3 视图（方案中的 2 个业务页面 + 1 个配置页面，原型以同路由视图落地，
 *     共享筛选/选中/下钻上下文，避免跨页重新查找）：
 *       work     一致性核验工作台   —— 日志清单、病例核对、更新处理状态、报告、清单导出
 *       analysis 冲突分析           —— 按机构/地区/癌种统计冲突发生率、下钻明细、结构化导出
 *       config   核验配置           —— 字典维护、既有角色访问权限、只读 API 契约
 *
 *   三个视图的服务目标 / 独立存在理由 / 跨页衔接：
 *     work    服务「核对与追溯一致性冲突」；独立存在是因为它围绕单病例核对与报告，
 *             不承担统计与低频配置；与分析页通过「下钻明细」双向衔接（携带维度+分组值，
 *             返回保留维度与筛选），与死亡信息列表通过 deathId 带参跳转。
 *             本页是日志清单：核验事实只读；行内「处理」弹窗可见全字段并标记处理状态。
 *     analysis服务「审计与分析冲突」任务；独立存在是因为它重结果与维度对比，
 *             不与日常核对混成巨型单页；选中分组后带参进入 work 的明细，
 *             导出范围与当前分析范围一致。
 *     config  服务低频「访问与元数据配置」；独立存在是因为字典与权限属于管理动作，
 *             不进入日常核对路径；字典变更即时作用于 work 的筛选项，
 *             权限变更即时作用于 work / analysis 的导出与报告、以及 API 契约说明。
 *
 * 需求覆盖（原需求无编号，按出现顺序 F01—F13，仅作追溯用）：
 *   F01 记录核验日志              上游自动写入；核验事实在清单与报告中只读展示
 *   F02 查询某病例的核验记录      work 筛选「病例查询」按死亡ID/关联发病ID/核验ID
 *   F03 按逻辑矛盾类型筛选        work/analysis 筛选条，选项取字典
 *   F04 按处理状态筛选            work/analysis 筛选条，选项取字典
 *   F05 输出核验日志清单          work 工具栏导出表格（当前结果 / 全部可访问日志）
 *   F06 统计冲突发生率            analysis 按机构/地区/癌种展示分子、分母、率
 *   F07 导出核验日志报表          analysis 导出结构化 CSV（英文键名，与 API 一致）
 *   F08 更新处理状态              「处理」弹窗内标记处理状态：需 update 权限，只选目标状态，
 *                                操作人与处理时间由系统写入，并保留处理记录历史
 *   F09 关联核验日志与死亡事件    写入时按 deathId 自动关联，无手工关联按钮
 *   F10 设置核验日志权限          config ▸ 访问权限（沿用既有角色，不新增权限体系）
 *   F11 提供核验日志API接口       config ▸ API 接口（只读查询契约，原型无真实网关）
 *   F12 生成冲突处理报告          弹窗内生成范围汇总 A4 报告（处理人 / 时间 / 状态等）
 *   F13 建立核验规则字典          config ▸ 字典（逻辑矛盾类型 / 处理状态）
 *                                两类均为元数据字典；核验判定由上游核验服务执行，页面不维护判定规则
 *
 * 边界与假设（如实标注，不宣称生产闭环）：
 *   · 全量数据为固定种子模拟数据，localStorage 持久化；未对接死亡事件、发病记录、
 *     上游核验服务与外部系统，API 仅提供契约文档，无真实网关与鉴权实现。
 *   · 冲突发生率口径假设：存在冲突日志的死亡事件数 ÷ 已完成核验的死亡事件总数，
 *     同一死亡事件多条日志按 deathId 去重；机构/地区/癌种取死亡事件主记录字段。
 *   · 日志写入与死亡事件关联是自动行为，由上游核验结果驱动；页面不提供模拟写入入口。
 *   · 核验事实字段只读（核验ID / 死亡ID / 关联发病ID / 末次随访时间 / 存活状态冲突 /
 *     逻辑矛盾类型），由上游核验结果写入，页面不提供修改入口。
 *   · 处理结果字段可人工维护（F08）：处理状态 / 处理人 / 处理时间在「处理」弹窗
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
  var PAGE = 'death-consistency';
  var LS_KEY = 'dcl-db-v1';
  var CURRENT_USER = '张明';            /* 模拟登录人：导出人留痕用 */

  /* ---------- 维度与字典（不新增业务对象，只取死亡事件主记录已有信息） ---------- */
  /* 机构与地区是同一地理维度的两级：每个机构固定归属一个地区，
     统计表才能「地区 → 机构」逐级下钻。每个地区下挂多个机构。 */
  var REGION_ORGS = {
    '东湖区': ['市第一医院', '市第二医院', '东湖社区卫生服务中心'],
    '西湖区': ['市妇幼保健院', '西湖区人民医院', '西湖社区卫生服务中心'],
    '青山湖区': ['青山湖区人民医院', '青山湖区中医院'],
    '青云谱区': ['省肿瘤医院', '青云谱区人民医院'],
    '新建区': ['县人民医院', '县中医院'],
    '南昌县': ['南昌县人民医院', '南昌县中医院', '南昌县妇幼保健院']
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
  var DICT_GROUPS = [
    { key: 'conflictTypes', label: '逻辑矛盾类型', hint: '分类标签；F03 筛选项与日志分类取值，判定由上游核验服务负责' },
    { key: 'handleStatuses', label: '处理状态', hint: 'F04 筛选项；标记处理状态时从此处取值' }
  ];
  var PERM_COLS = [
    { key: 'view', label: '查看日志' },
    { key: 'export', label: '导出清单/报表' },
    { key: 'update', label: '更新处理状态' },
    { key: 'resolve', label: '生成处理报告' },
    { key: 'config', label: '配置字典与权限' }
  ];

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
  function nowStr() { return stampOf(new Date()); }
  function stamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
  }
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(filename, content) {
    var blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ==================== 判定规则引擎 ====================
     「逻辑矛盾类型」自带一组判定条件，由 {字段, 运算符, 值} 组成，
     多条条件用 且(and) / 或(or) 组合。核验时对死亡事件求值，命中即判为该类型冲突。

     可用字段取自「死亡事件主记录 + 末次随访」的真实字段，运算符覆盖
     等值 / 不等 / 包含 / 时间先后 / 空值判断。值可以是常量，也可以是
     另一个字段名（以 @ 开头），用于字段间比较。

     编辑器只提供语义成立的组合：日期不比字面量（只能比另一个日期字段或固定日期），
     枚举只能选自身枚举值，文本才能用「包含」。 */
  var RULE_FIELDS = [
    { key: 'followupStatus', label: '末次随访存活状态', type: 'enum', options: ['存活', '死亡'] },
    { key: 'deathDate', label: '死亡日期', type: 'date' },
    { key: 'lastFollowup', label: '末次随访时间', type: 'date' },
    { key: 'gender', label: '性别', type: 'enum', options: ['男', '女'] },
    { key: 'cancer', label: '癌种', type: 'text' },
    { key: 'org', label: '机构', type: 'text' },
    { key: 'region', label: '地区', type: 'text' },
    { key: 'incidenceId', label: '关联发病ID', type: 'text' }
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
  /* 预置规则模板：新增矛盾类型时一键填入，避免每次从零配条件 */
  var RULE_PRESETS = [
    {
      name: '存活状态冲突',
      desc: '末次随访记为存活，但死亡事件已登记死亡',
      join: 'and',
      conditions: [
        { field: 'followupStatus', op: 'eq', value: '存活' },
        { field: 'deathDate', op: 'hasValue', value: '' }
      ]
    },
    {
      name: '时间顺序矛盾',
      desc: '死亡日期早于末次随访时间（时间先后不成立）',
      join: 'and',
      conditions: [
        { field: 'deathDate', op: 'lt', value: '@lastFollowup' }
      ]
    },
    {
      name: '死亡—发病关联缺失',
      desc: '死亡事件未关联到发病记录',
      join: 'and',
      conditions: [
        { field: 'incidenceId', op: 'empty', value: '' }
      ]
    },
    {
      name: '性别与癌种组合异常',
      desc: '示例：按性别 + 癌种组合筛查（可按业务调整）',
      join: 'and',
      conditions: [
        { field: 'gender', op: 'eq', value: '男' },
        { field: 'cancer', op: 'eq', value: '乳腺' }
      ]
    }
  ];
  function fieldMeta(key) {
    for (var i = 0; i < RULE_FIELDS.length; i++) if (RULE_FIELDS[i].key === key) return RULE_FIELDS[i];
    return null;
  }
  function opMeta(op) {
    for (var i = 0; i < RULE_OPS.length; i++) if (RULE_OPS[i].op === op) return RULE_OPS[i];
    return null;
  }
  /* 某字段类型允许的运算符：日期只比先后，枚举只比等值，文本才能包含。
     这是「死亡日期不能等于存活」这类非法组合的根防线。
     需要比较值的运算符排在前面——默认项必须能真正表达条件，
     不能落到「有值 / 为空」这种不需要比较值的项上（那样等于没设条件）。 */
  function opsOfField(fieldKey) {
    var f = fieldMeta(fieldKey);
    var t = f ? f.type : 'text';
    return RULE_OPS.filter(function (o) {
      if (o.kind === 'none') return true;                  /* 有值 / 为空：全部字段 */
      if (o.kind === 'any') return t !== 'date';           /* 等于 / 不等于：日期不比字面量 */
      if (o.kind === 'date') return t === 'date';          /* 早于 / 晚于：仅日期 */
      if (o.kind === 'text') return t === 'text';          /* 包含：仅文本 */
      return false;
    }).sort(function (a, b) {
      return (a.kind === 'none' ? 1 : 0) - (b.kind === 'none' ? 1 : 0);
    });
  }
  /* 把一条条件修正为合法且完整的组合，返回新对象：
     · 运算符不在该字段允许集合内 → 换成该字段第一个「需要比较值」的运算符
     · 比较值缺失或不合法 → 按字段类型给出默认值（枚举首项、日期取另一个日期字段、文本保持空待填） */
  function fixCond(c) {
    var out = {
      field: c.field,
      op: c.op,
      value: c.value == null ? '' : String(c.value)
    };
    var ops = opsOfField(out.field);
    if (!ops.some(function (o) { return o.op === out.op; })) out.op = ops[0].op;
    var om = opMeta(out.op);
    if (!om || om.kind === 'none') { out.value = ''; return out; }
    var f = fieldMeta(out.field);
    if (f && f.type === 'enum') {
      var opts = f.options || [];
      if (opts.indexOf(out.value) < 0) out.value = opts[0] || '';
    } else if (f && f.type === 'date') {
      var v = out.value;
      var vf = v.charAt(0) === '@' ? fieldMeta(v.slice(1)) : null;
      var okRef = !!vf && vf.type === 'date' && vf.key !== out.field;
      var okLit = /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (!okRef && !okLit) {
        var others = RULE_FIELDS.filter(function (x) { return x.type === 'date' && x.key !== out.field; });
        out.value = others.length ? '@' + others[0].key : '';
      }
    }
    return out;
  }
  /* 该字段该运算符下的比较值是否合法；用于保存校验与预览前判断 */
  function condValueOk(cond) {
    var f = fieldMeta(cond.field), o = opMeta(cond.op);
    if (!f || !o) return false;
    if (opsOfField(cond.field).every(function (x) { return x.op !== cond.op; })) return false;
    if (o.kind === 'none') return true;
    var v = String(cond.value == null ? '' : cond.value).trim();
    if (!v) return false;
    if (o.kind === 'date') {
      if (v.charAt(0) === '@') {
        var vf = fieldMeta(v.slice(1));
        return !!vf && vf.type === 'date' && vf.key !== cond.field;
      }
      return /^\d{4}-\d{2}-\d{2}$/.test(v);
    }
    if (o.kind === 'any') {
      if (f.type === 'enum') return (f.options || []).indexOf(v) >= 0;
      return true;
    }
    return true;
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
  /* 反查某死亡事件命中了哪些矛盾类型（按字典顺序，取第一个用于日志分类） */
  function matchConflictTypes(d) {
    return (DB.dict.conflictTypes || []).filter(function (t) {
      return t.conditions && t.conditions.length && evalRule(t, d);
    });
  }
  /* 某类型在样本上的命中数（列表展示用）；无条件的类型返回 -1 */
  function typeHits(t, base) {
    if (!t.conditions || !t.conditions.length) return -1;
    return base.filter(function (d) { return evalRule(t, d); }).length;
  }

  /* ==================== 演示数据（确定性种子，刷新不乱跳） ==================== */
  /* 字典两类：逻辑矛盾类型（分类标签 + 判定条件）与处理状态。
     矛盾类型自带判定条件，核验时按条件求值判定归属。 */
  function seedDict() {
    return {
      conflictTypes: [
        {
          code: 'CT01', name: '存活状态冲突',
          desc: '末次随访记为存活，但死亡事件已登记死亡',
          join: 'and',
          conditions: [
            { field: 'followupStatus', op: 'eq', value: '存活' },
            { field: 'deathDate', op: 'hasValue', value: '' }
          ]
        },
        {
          code: 'CT02', name: '时间顺序矛盾',
          desc: '死亡日期早于末次随访时间（时间先后不成立）',
          join: 'and',
          conditions: [
            { field: 'deathDate', op: 'lt', value: '@lastFollowup' }
          ]
        }
      ],
      handleStatuses: [
        { code: 'HS01', name: '待处理', desc: '已记录冲突，尚未有人受理' },
        { code: 'HS02', name: '待解决', desc: '已受理并核实中，冲突尚未消除' },
        { code: 'HS03', name: '已处理', desc: '已完成人工核对并登记处理结果' },
        { code: 'HS04', name: '已解决', desc: '冲突已确认消除' }
      ]
    };
  }
  function seedPerms() {
    return [
      { role: '系统管理员', view: true, export: true, update: true, resolve: true, config: true, scope: '全部' },
      { role: '数据质量管理岗', view: true, export: true, update: true, resolve: true, config: false, scope: '全部' },
      { role: '疾控审核员', view: true, export: true, update: true, resolve: false, config: false, scope: '本机构' },
      { role: '报告卡录入员', view: true, export: false, update: false, resolve: false, config: false, scope: '本人' },
      { role: '上级平台（只读）', view: true, export: true, update: false, resolve: false, config: false, scope: '全部' }
    ];
  }
  /* ---------- 种子数据 ---------- */
  function buildSeed() {
    var r = rngOf(20261121);
    var SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑'.split('');
    var GIVEN_M = ['建国', '志强', '海涛', '文斌', '小明', '家豪', '国强', '振华', '伟东', '永强'];
    var GIVEN_F = ['秀英', '丽华', '桂兰', '淑珍', '小燕', '雪梅', '春花', '雅婷', '慧敏', '红梅'];
    var HANDLERS = ['张明', '李静', '王海燕', '陈志强'];
    var deaths = [], i;
    for (i = 0; i < 120; i++) {
      var gender = r() > 0.46 ? '男' : '女';
      var lastFollowup = shiftDay('2026-10-15', -Math.floor(20 + r() * 300));
      var deathDate = shiftDay(lastFollowup, Math.floor(1 + r() * 45));
      /* 约 18% 造「时间顺序矛盾」：死亡日期早于末次随访时间 */
      if (r() < 0.18) deathDate = shiftDay(lastFollowup, -(1 + Math.floor(r() * 20)));
      var seedOrg = pick(r, ORGS);
      deaths.push({
        deathId: 'JX-D2026' + pad(i + 1, 5),
        incidenceId: 'JX-I2026' + pad(i + 1, 5),
        name: pick(r, SURNAMES) + (gender === '男' ? pick(r, GIVEN_M) : pick(r, GIVEN_F)),
        gender: gender,
        org: seedOrg, region: ORG_REGION[seedOrg], cancer: pick(r, CANCERS),
        lastFollowup: lastFollowup, deathDate: deathDate,
        followupStatus: r() > 0.42 ? '存活' : '死亡',   /* 末次随访记录的存活状态 */
        verified: r() > 0.1                              /* 已完成死亡—发病一致性核验 */
      });
    }
    var logs = [], seq = 0;
    /* 演示日志的分类用内置判定条件（存活状态冲突 / 时间顺序矛盾）求值，
       与「矛盾类型」里维护的条件同源，改条件后种子判定也跟着变。 */
    var seedTypes = seedDict().conflictTypes;
    function seedHitOf(t, dd) {
      return !!t.conditions && t.conditions.length > 0 && evalRule(t, dd);
    }
    for (i = 0; i < deaths.length; i++) {
      var d = deaths[i];
      if (!d.verified) continue;
      var hit = seedTypes.filter(function (t) { return seedHitOf(t, d); });
      if (!hit.length) continue;
      if (r() > 0.62) continue;   /* 并非每条潜在矛盾都已被核验记录 */
      seq++;
      var ct = hit[0].name;
      var sc = hit[0].name === '存活状态冲突'
        ? '末次随访（' + d.lastFollowup + '）记录为「存活」，但死亡事件已于 ' + d.deathDate + ' 登记死亡'
        : '死亡日期（' + d.deathDate + '）早于末次随访时间（' + d.lastFollowup + '）；存活状态与死亡登记一致';
      var roll = r();
      /* 四态分布：待处理 42% / 待解决 18% / 已处理 22% / 已解决 18% */
      var hs = roll < 0.42 ? '待处理' : (roll < 0.60 ? '待解决' : (roll < 0.82 ? '已处理' : '已解决'));
      /* 「待解决」是已受理但未闭环：有处理人 / 处理时间，尚无处理结果原因 */
      var handled = hs === '已处理' || hs === '已解决';
      var accepted = handled || hs === '待解决';
      logs.push({
        verifyId: 'HY2026' + pad(seq, 4),
        deathId: d.deathId,                 /* F09：写入时自动关联死亡事件主记录 */
        incidenceId: d.incidenceId,
        lastFollowup: d.lastFollowup,
        survivalConflict: sc,
        conflictType: ct,
        handleStatus: hs,
        operator: accepted ? pick(r, HANDLERS) : '—',
        handleTime: accepted ? stampOf(new Date(new Date().getTime() - Math.floor(r() * 20) * 86400000)) : '',
        /* F08：处理记录历史，最早一条为上游核验结果写入，之后每次人工更新追加一条 */
        history: []
      });
    }
    return { deaths: deaths, logs: logs, dict: seedDict(), perms: seedPerms() };
  }
  function loadDb() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.deaths && d.deaths.length && d.logs && d.dict && d.perms) {
          if (!d.dict.conflictTypes) d.dict.conflictTypes = seedDict().conflictTypes;
          if (!d.dict.handleStatuses) d.dict.handleStatuses = seedDict().handleStatuses;
          /* 旧库兼容：
             · 早期版本把判定条件放在「核验规则」里，类型只有 ruleCode —— 已下线，这里把条件还原回类型自身；
             · 更早/更晚的版本类型可能没有条件 —— 按名称补回内置条件，自定义类型留空待用户补。 */
          if (d.dict.rules) {
            (d.dict.conflictTypes || []).forEach(function (t) {
              if (t.ruleCode) {
                var r = null;
                d.dict.rules.forEach(function (x) { if (x.code === t.ruleCode) r = x; });
                if (r && r.conditions && r.conditions.length && !(t.conditions && t.conditions.length)) {
                  t.join = r.join || 'and';
                  t.conditions = JSON.parse(JSON.stringify(r.conditions));
                }
              }
              if (t.ruleCode !== undefined) delete t.ruleCode;
            });
            delete d.dict.rules;
          }
          (d.dict.conflictTypes || []).forEach(function (t) {
            if (t.conditions && t.conditions.length) return;
            /* 按名称补回内置条件，不擅自猜测自定义类型的业务含义 */
            var s = null;
            seedDict().conflictTypes.forEach(function (x) { if (x.name === t.name) s = x; });
            if (s) {
              t.join = s.join;
              t.conditions = JSON.parse(JSON.stringify(s.conditions));
            } else {
              t.join = 'and';
              t.conditions = [];
            }
          });
          /* 处理状态迁移：旧库只有 待处理/已处理/已解决，补入中间态「待解决」。
             按名称判重，用户自己删过的不再强行加回；重排 code 保持 待处理→待解决→已处理→已解决 的流转顺序。 */
          if (d.dict.handleStatuses) {
            var hasPendingResolve = d.dict.handleStatuses.some(function (x) { return x.name === '待解决'; });
            var known = { '待处理': 1, '已处理': 1, '已解决': 1 };
            /* 只在字典仍是「标准三态」时自动补，避免干扰用户自定义过的字典 */
            var isStd = d.dict.handleStatuses.length && d.dict.handleStatuses.every(function (x) { return known[x.name]; });
            if (!hasPendingResolve && isStd) {
              d.dict.handleStatuses.push({ code: 'HS02', name: '待解决', desc: '已受理并核实中，冲突尚未消除' });
              var order = { '待处理': 0, '待解决': 1, '已处理': 2, '已解决': 3 };
              /* 注意 0 是合法序号，不能用 `|| 9` 兜底，否则「待处理」会被排到末尾 */
              d.dict.handleStatuses.sort(function (a, b) {
                var ia = order.hasOwnProperty(a.name) ? order[a.name] : 9;
                var ib = order.hasOwnProperty(b.name) ? order[b.name] : 9;
                return ia - ib;
              });
              d.dict.handleStatuses.forEach(function (x, i) { x.code = 'HS' + ('0' + (i + 1)).slice(-2); });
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
          d.logs.forEach(function (l) { if (!l.history) l.history = []; });
          return d;
        }
      }
    } catch (e) { /* 损坏则重建 */ }
    return buildSeed();
  }
  /* 死亡核对日志只保留「在途 + 最近处理完」的记录，防止无上限增长撑爆配额 */
  function trimLogs(list, cap) {
    var live = [], done = [];
    (list || []).forEach(function (l) {
      if (String((l && l.handleStatus) || '').indexOf('待') === 0) live.push(l); else done.push(l);
    });
    if (done.length > cap) done = done.slice(-cap);
    return live.concat(done);
  }
  function save() {
    DB.logs = trimLogs(DB.logs, 300);
    try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e) {
      /* 配额仍不足：已处理日志再收到 50 条重试一次，本轮未处理完的记录不动 */
      try { DB.logs = trimLogs(DB.logs, 50); localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e2) { /* 超限降级为内存态 */ }
    }
  }
  var DB = loadDb();

  /* ==================== 页面状态（模块级，跨视图保留上下文） ==================== */
  var ST = {
    view: 'work',                 /* work | analysis | config */
    page: 1,
    role: '数据质量管理岗',       /* 模拟权限视角：切换后权限即时生效 */
    tab: 'dict',                 /* config 内页签：dict | perm | api */
    dictGroup: 'conflictTypes',  /* 字典子分组 */
    exportScope: 'current',      /* 清单导出范围：current | all */
    filters: { caseId: '', conflictType: '', handleStatus: '' },
    /* 分析页独立筛选：只保留 机构 / 地区 / 癌种 / 年度（四维交叉），
       与工作台的病例定位筛选互不影响（两者服务不同任务）。 */
    af: { org: '', region: '', cancer: '', year: '' },
    /* 分析表里被收起的地区（默认全部展开） */
    collapsed: {}
  };
  var PER = 10;

  /* ==================== 查询与统计 ==================== */
  function deathOf(id) {
    for (var i = 0; i < DB.deaths.length; i++) if (DB.deaths[i].deathId === id) return DB.deaths[i];
    return null;
  }
  function logOf(id) {
    for (var i = 0; i < DB.logs.length; i++) if (DB.logs[i].verifyId === id) return DB.logs[i];
    return null;
  }
  function dictNames(key) {
    return (DB.dict[key] || []).map(function (x) { return x.name; });
  }
  function permOf(role) {
    for (var i = 0; i < DB.perms.length; i++) if (DB.perms[i].role === role) return DB.perms[i];
    return { role: role, view: false, export: false, update: false, resolve: false, config: false, scope: '本人' };
  }
  function currentPerm() { return permOf(ST.role); }
  /* 日志 + 关联的死亡事件主记录上下文（不新增对象，仅补齐展示/统计维度字段） */
  function joined(l) {
    var o = {}, k, d = deathOf(l.deathId) || {};
    for (k in l) if (Object.prototype.hasOwnProperty.call(l, k)) o[k] = l[k];
    o.org = d.org || '—'; o.region = d.region || '—'; o.cancer = d.cancer || '—';
    o.name = d.name || '—'; o.deathDate = d.deathDate || '—'; o.followupStatus = d.followupStatus || '—';
    return o;
  }
  function applyFilters(list) {
    var f = ST.filters, kw = String(f.caseId || '').trim().toLowerCase();
    return list.filter(function (l) {
      if (f.conflictType && l.conflictType !== f.conflictType) return false;
      if (f.handleStatus && l.handleStatus !== f.handleStatus) return false;
      if (kw) {
        if (l.deathId.toLowerCase().indexOf(kw) < 0 &&
          l.incidenceId.toLowerCase().indexOf(kw) < 0 &&
          l.verifyId.toLowerCase().indexOf(kw) < 0) return false;
      }
      return true;
    });
  }
  function filteredList() { return applyFilters(DB.logs); }
  /* 按分析筛选过滤死亡事件（分母候选）。分析页只保留 机构 / 地区 / 癌种 / 年度 四维 */
  function deathsInScope() {
    var f = ST.af;
    return DB.deaths.filter(function (d) {
      if (!d.verified) return false;
      if (f.org && d.org !== f.org) return false;
      if (f.region && d.region !== f.region) return false;
      if (f.cancer && d.cancer !== f.cancer) return false;
      if (f.year && String(d.deathDate || '').slice(0, 4) !== f.year) return false;
      return true;
    });
  }
  /* 按分析筛选过滤冲突日志（分子 + 日志条数） */
  function logsInScope() {
    var f = ST.af;
    return DB.logs.filter(function (l) {
      var j = joined(l);
      if (f.org && j.org !== f.org) return false;
      if (f.region && j.region !== f.region) return false;
      if (f.cancer && j.cancer !== f.cancer) return false;
      if (f.year && String(j.deathDate || '').slice(0, 4) !== f.year) return false;
      return true;
    });
  }
  /* 当前分析范围：套分析筛选（机构/地区/癌种/年度）。
     报表导出与页面表格同源，避免「看到的」和「导出的」不一致。 */
  function analysisRows() {
    return logsInScope();
  }
  /* 工作台的筛选口径（清单导出用） */
  function scopeText() {
    var f = ST.filters;
    return [
      '病例=' + (f.caseId || '全部'),
      '逻辑矛盾类型=' + (f.conflictType || '全部'),
      '处理状态=' + (f.handleStatus || '全部')
    ].filter(Boolean).join('；');
  }
  /* 分析页筛选口径（报表 / 汇总报告用）——只含机构/地区/癌种/年度 */
  function analysisScopeText() {
    var a = ST.af;
    return [
      a.org ? '机构=' + a.org : '',
      a.region ? '地区=' + a.region : '',
      a.cancer ? '癌种=' + a.cancer : '',
      a.year ? '年度=' + a.year : ''
    ].filter(Boolean).join('；') || '全部已完成核验的死亡事件';
  }

  /* ==================== 样式（dcl- 前缀，限定 #pageContainer） ==================== */
  var CSS = [
    '#pageContainer .dcl-wrap{min-width:0;font-size:13px}',
    '#pageContainer .dcl-head{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:10px 14px 0;margin-bottom:12px}',
    '#pageContainer .dcl-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding-bottom:8px}',
    '#pageContainer .dcl-title{font-size:16px;font-weight:600;color:var(--color-text-title)}',
    '#pageContainer .dcl-title small{display:block;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:3px}',
    '#pageContainer .dcl-head-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--muted)}',
    '#pageContainer .dcl-head-acts select{padding:4px 6px;font-size:12px;border:1px solid var(--border);border-radius:5px;background:#fff}',
    '#pageContainer .dcl-vtabs{display:flex;gap:4px;flex-wrap:wrap}',
    '#pageContainer .dcl-vtab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:9px 15px;cursor:pointer;border-bottom:2px solid transparent;border-radius:4px 4px 0 0}',
    '#pageContainer .dcl-vtab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
    '#pageContainer .dcl-filter{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}',
    '#pageContainer .dcl-filter .form-group{margin:0;min-width:150px}',
    '#pageContainer .dcl-filter .form-group label{font-size:11.5px;color:#475569;font-weight:600;margin-bottom:4px;display:block}',
    '#pageContainer .dcl-filter input,#pageContainer .dcl-filter select{width:100%;padding:6px 8px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;background:#fff;box-sizing:border-box}',
    '#pageContainer .dcl-filter .form-group.f-plain{padding-top:21px;min-width:0}',
    /* 筛选条里的按钮组不许被窄容器压缩变形 */
    '#pageContainer .dcl-filter .form-group.f-plain .btn{white-space:nowrap;flex:0 0 auto}',
    '#pageContainer .dcl-work{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);overflow:hidden}',
    '#pageContainer .dcl-main{padding:12px 14px 14px;min-width:0}',
    '#pageContainer .dcl-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .dcl-count{font-size:12px;color:var(--muted)}',
    '#pageContainer .dcl-count b{color:var(--color-text-title)}',
    '#pageContainer .dcl-banner{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--color-danger-bg);border:1px solid var(--color-danger-border);border-radius:6px;padding:7px 11px;margin-bottom:10px;font-size:12px;color:#8a2533}',
    '#pageContainer .dcl-tbl{width:100%;border-collapse:collapse;font-size:12.5px}',
    '#pageContainer .dcl-tbl th{text-align:left;background:#f8fafc;color:#5b6673;font-weight:600;font-size:12px;padding:6px 7px;border-bottom:1px solid var(--border);white-space:nowrap}',
    '#pageContainer .dcl-tbl td{padding:6px 7px;border-bottom:1px solid #eef2f7;vertical-align:top;line-height:1.6}',
    '#pageContainer .dcl-tbl tr:last-child td{border-bottom:0}',
    '#pageContainer .dcl-tbl .mono{font-family:Consolas,Menlo,monospace;font-size:11.5px;white-space:nowrap}',
    '#pageContainer .dcl-tbl .clip{max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}',
    '#pageContainer .dcl-pager{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--muted)}',
    '#pageContainer .dcl-sec{border:1px solid var(--border);border-radius:6px;margin-bottom:10px;overflow:hidden;background:#fff}',
    '#pageContainer .dcl-sec-hd{padding:8px 12px;background:#f8fafc;border-bottom:1px solid var(--border);font-size:12.5px;font-weight:600;color:var(--color-text-title);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}',
    '#pageContainer .dcl-sec-hd .hint{font-weight:400;font-size:11.5px;color:var(--muted)}',
    '#pageContainer .dcl-sec-bd{padding:12px}',
    '#pageContainer .dcl-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 18px;font-size:13px}',
    '#pageContainer .dcl-kv>div{display:flex;gap:8px;min-width:0}',
    '#pageContainer .dcl-kv .k{flex:0 0 88px;color:var(--muted);font-size:12px;line-height:1.75}',
    '#pageContainer .dcl-kv .v{color:var(--color-text-title);font-weight:500;line-height:1.75;word-break:break-all}',
    '#pageContainer .dcl-kv .wide{grid-column:1/-1}',
    '#pageContainer .dcl-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--border);padding:10px 12px;background:#fbfcfe}',
    '#pageContainer .dcl-acts .hint{font-size:11.5px;color:var(--muted)}',
    '#pageContainer .dcl-empty{padding:44px 18px;text-align:center;color:var(--muted);font-size:13px;line-height:2;background:#fff;border:1px solid var(--border);border-radius:var(--radius-md)}',
    '#pageContainer .dcl-empty .big{display:block;font-size:15px;font-weight:600;color:var(--color-text-title);margin-bottom:6px}',
    '#pageContainer .dcl-dim{border:1px solid var(--border);background:#fff;border-radius:20px;padding:5px 14px;font:inherit;font-size:12.5px;color:var(--muted);cursor:pointer}',
    '#pageContainer .dcl-dim.on{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}',
    '#pageContainer .dcl-rate{font-size:11.5px;color:var(--muted);line-height:1.9;margin-top:8px}',
    '#pageContainer .dcl-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:12px}',
    '#pageContainer .dcl-kpi{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:12px 14px}',
    '#pageContainer .dcl-kpi .l{font-size:12px;color:var(--muted);margin-bottom:6px}',
    '#pageContainer .dcl-kpi .v{font-size:20px;font-weight:700;color:var(--color-text-title);line-height:1.2}',
    '#pageContainer .dcl-scope{font-size:12px;color:var(--muted);line-height:1.8;background:#fff;border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin-bottom:12px}',
    '#pageContainer .dcl-scope.on{background:var(--color-primary-50);border-color:var(--color-primary-200);color:var(--color-primary-800)}',
    /* 地区—机构两级表：展开按钮、层级缩进、癌种列、合计行 */
    '#pageContainer .dcl-dimtbl thead th{position:sticky;top:0;z-index:2}',
    '#pageContainer .dcl-dimtbl tbody td.mono{text-align:left}',
    '#pageContainer .dcl-expand{border:0;background:none;cursor:pointer;font-size:12px;color:var(--primary);padding:0 6px 0 0;line-height:1;vertical-align:middle}',
    '#pageContainer .dcl-rowhint{color:var(--muted);font-size:11px;margin-left:6px;font-weight:400}',
    '#pageContainer .dcl-dimtbl tr.dcl-region-row td{background:#f8fafc}',
    '#pageContainer .dcl-dimtbl tr.dcl-region-row td:first-child{font-weight:600}',
    '#pageContainer .dcl-dimtbl tr.dcl-org-row td{color:#334155}',
    '#pageContainer .dcl-dimtbl tr.dcl-total-row td{background:#eef2f7;border-top:2px solid var(--color-border-strong)}',
    '@media (max-width:1100px){#pageContainer .dcl-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '#pageContainer .dcl-brow{display:grid;grid-template-columns:112px minmax(0,1fr) 84px;gap:10px;align-items:center;padding:5px 0;font-size:12px}',
    '#pageContainer .dcl-brow>.nm{color:var(--color-text-title);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#pageContainer .dcl-brow>.track{height:10px;background:#eff3f8;border-radius:5px;overflow:hidden}',
    '#pageContainer .dcl-brow>.track>i{display:block;height:100%;border-radius:5px;background:var(--primary)}',
    '#pageContainer .dcl-brow>.val{text-align:right;color:var(--color-text-title);font-weight:600}',
    '#pageContainer .dcl-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:12px;flex-wrap:wrap}',
    '#pageContainer .dcl-tab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:8px 13px;cursor:pointer;border-bottom:2px solid transparent;border-radius:4px 4px 0 0}',
    '#pageContainer .dcl-tab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
    '#pageContainer .dcl-subtabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .dcl-note{font-size:11.5px;color:var(--muted);line-height:1.8;background:#fbfcfe;border:1px dashed var(--color-border-strong);border-radius:6px;padding:8px 10px;margin-top:12px}',
    '#pageContainer .dcl-api{border:1px solid var(--border);border-radius:6px;margin-bottom:10px;overflow:hidden}',
    '#pageContainer .dcl-api-hd{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px 12px;background:#f8fafc;border-bottom:1px solid var(--border)}',
    '#pageContainer .dcl-api-m{font-family:Consolas,Menlo,monospace;font-size:11px;font-weight:700;padding:1px 6px;border-radius:3px;background:var(--color-success-bg);color:var(--color-success-fg)}',
    '#pageContainer .dcl-api-p{font-family:Consolas,Menlo,monospace;font-size:12px;color:var(--color-text-title)}',
    '#pageContainer .dcl-api-bd{padding:10px 12px;font-size:12px;line-height:1.8}',
    '#pageContainer .dcl-param{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0 10px}',
    '#pageContainer .dcl-param th{text-align:left;background:#f8fafc;color:#5b6673;padding:5px 8px;border-bottom:1px solid var(--border);font-weight:600;white-space:nowrap}',
    '#pageContainer .dcl-param td{padding:5px 8px;border-bottom:1px solid #eef2f7}',
    '#pageContainer .dcl-code{font-family:Consolas,Menlo,monospace;font-size:11.5px;background:#0f172a;color:#d8e2f0;border-radius:6px;padding:11px 13px;overflow:auto;max-height:260px;line-height:1.65;white-space:pre;margin:0}',
    '#pageContainer .dcl-switch{position:relative;display:inline-block;width:36px;height:19px;vertical-align:middle;cursor:pointer}',
    '#pageContainer .dcl-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:2}',
    '#pageContainer .dcl-switch i{position:absolute;inset:0;background:#cbd5e1;border-radius:20px;transition:.2s;pointer-events:none}',
    '#pageContainer .dcl-switch i:before{content:"";position:absolute;left:2px;top:2px;width:15px;height:15px;background:#fff;border-radius:50%;transition:.2s}',
    '#pageContainer .dcl-switch input:checked+i{background:var(--primary)}',
    '#pageContainer .dcl-switch input:checked+i:before{transform:translateX(17px)}',
    '#pageContainer .dcl-form{display:grid;gap:10px;font-size:13px}',
    '#pageContainer .dcl-form .form-group label{font-size:12px;color:#475569;font-weight:600;display:block;margin-bottom:4px}',
    '#pageContainer .dcl-form input,#pageContainer .dcl-form select,#pageContainer .dcl-form textarea{width:100%;padding:7px 9px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;box-sizing:border-box;font-family:inherit}',
    '#pageContainer .dcl-req{color:var(--color-danger-fg)}',
    '#pageContainer .dcl-err{font-size:11.5px;color:var(--color-danger-fg);margin-top:4px}',
    '@media (max-width:1100px){#pageContainer .dcl-kv{grid-template-columns:repeat(2,minmax(0,1fr))}}'
  ].join('');
  function injectCss() {
    if (document.getElementById('dcl-style')) return;
    var s = document.createElement('style');
    s.id = 'dcl-style';
    /* 样式表按 #pageContainer 作用域编写；处理弹窗挂在 body 下（不被容器裁剪），
       因此再生成一份 .cd-overlay 作用域的副本，两处样式完全一致。 */
    var inModal = CSS.split('#pageContainer').join('.cd-overlay');
    s.textContent = CSS + inModal;
    document.head.appendChild(s);
  }

  /* ==================== 小部件 ==================== */
  /* 按钮 / 链接统一自渲染成 data-dcl：宿主 qcUI.btn/link 生成的是 data-qc 属性，
     与本模块的事件委托不一致，不能复用（badge 同理，避免 tone 映射差异）。 */
  function badge(text, tone) {
    var t = { danger: 'danger', warning: 'warning', success: 'success', info: 'info', orange: 'warning', neutral: 'neutral' }[tone] || 'neutral';
    return '<span class="badge badge-' + t + '">' + E(text) + '</span>';
  }
  function statusBadge(s) {
    var map = { '待处理': 'danger', '待解决': 'orange', '已处理': 'warning', '已解决': 'success' };
    return badge(s, map[s] || 'neutral');
  }
  function typeBadge(s) {
    return badge(s, s === '存活状态冲突' ? 'danger' : 'orange');
  }
  function btn(text, action, cls) {
    return '<button class="btn ' + (cls || 'btn-ghost btn-sm') + '" data-dcl="' + E(action) + '">' + E(text) + '</button>';
  }
  function link(text, action) {
    return '<button class="btn btn-link btn-xs" data-dcl="' + E(action) + '">' + E(text) + '</button>';
  }
  function kv(k, v, wide) {
    return '<div' + (wide ? ' class="wide"' : '') + '><span class="k">' + E(k) + '</span><span class="v">' + (v == null || v === '' ? '—' : E(v)) + '</span></div>';
  }

  /* ==================== 渲染：页头 / KPI / 筛选 ==================== */
  function renderHead() {
    var vt = [
      { id: 'work', label: '一致性核验工作台' },
      { id: 'analysis', label: '冲突分析' },
      { id: 'config', label: '核验配置' }
    ].map(function (t) {
      return '<button class="dcl-vtab' + (ST.view === t.id ? ' on' : '') + '" data-dcl="dcl:view:' + t.id + '">' + t.label + '</button>';
    }).join('');
    var roles = DB.perms.map(function (p) {
      return '<option' + (p.role === ST.role ? ' selected' : '') + '>' + E(p.role) + '</option>';
    }).join('');
    return '<div class="dcl-head">' +
      '<div class="dcl-head-top">' +
        '<div class="dcl-title">死亡—发病一致性核验日志</div>' +
        '<div class="dcl-head-acts">' +
          '<label>权限视角</label><select data-dcl-filter="role">' + roles + '</select>' +
        '</div>' +
      '</div>' +
      '<div class="dcl-vtabs">' + vt + '</div>' +
    '</div>';
  }
  function optionsOf(values, cur, allLabel) {
    return '<option value="">' + allLabel + '</option>' + values.map(function (v) {
      return '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
  }
  /* 筛选项从死亡事件主记录实际取值派生（并集，排序稳定），避免常量与数据脱节 */
  function distinctOf(key) {
    var seen = {}, out = [];
    DB.deaths.forEach(function (d) {
      var v = d[key];
      if (v && !seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  }
  /* 分析页筛选条：与项目其他分析页一致（维度 + 机构/地区/癌种 + 性别 + 时间 + 类型/状态 + 重置/导出）。
     工作台的筛选条保持轻量（病例定位 + 类型 + 状态 + 导出），两者各服务各的任务。 */
  function renderAnalysisFilter() {
    var f = ST.af;
    var sel = function (key, label, opts, allLabel) {
      return '<div class="form-group"><label>' + label + '</label><select data-dcl-afilter="' + key + '">' +
        optionsOf(opts, f[key], allLabel) + '</select></div>';
    };
    var years = {};
    DB.deaths.forEach(function (d) {
      var y = String(d.deathDate || '').slice(0, 4);
      if (y) years[y] = 1;
    });
    var yearOpts = Object.keys(years).sort().reverse();
    /* 只保留四个统计维度作为筛选：机构（最左）/ 地区 / 癌种 / 年度。
       机构/地区/癌种同时是三张分布表的分组键，年度只做范围收窄。 */
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-body dcl-filter">' +
      sel('org', '机构', distinctOf('org'), '全部机构') +
      sel('region', '地区', distinctOf('region'), '全部地区') +
      sel('cancer', '癌种', distinctOf('cancer'), '全部癌种') +
      sel('year', '年度', yearOpts, '全部年度') +
      '<div class="form-group f-plain">' + btn('重置', 'dcl:areset', 'btn-ghost btn-sm') + '</div>' +
      '<div class="form-group f-plain">' + btn('生成冲突处理报告', 'dcl:report:scope', 'btn-primary btn-sm') + '</div>' +
      '<div class="form-group f-plain">' + btn('导出核验日志报表', 'dcl:export:report', 'btn-outline btn-sm') + '</div>' +
    '</div></div>';
  }
  /* 工作台筛选条：病例定位 + 类型 + 状态 + 导出（轻量，服务「找到这条日志」） */
  function renderWorkFilter() {
    var f = ST.filters;
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-body dcl-filter">' +
      '<div class="form-group f-plain" style="min-width:230px">' +
        '<input data-dcl-filter="caseId" value="' + E(f.caseId) + '" placeholder="死亡ID / 关联发病ID / 核验ID"></div>' +
      '<div class="form-group"><label>矛盾类型</label><select data-dcl-filter="conflictType">' +
        optionsOf(dictNames('conflictTypes'), f.conflictType, '全部类型') + '</select></div>' +
      '<div class="form-group"><label>处理状态</label><select data-dcl-filter="handleStatus">' +
        optionsOf(dictNames('handleStatuses'), f.handleStatus, '全部状态') + '</select></div>' +
      '<div class="form-group"><label>导出范围</label><select data-dcl-filter="exportScope">' +
        '<option value="current"' + (ST.exportScope === 'current' ? ' selected' : '') + '>当前查询结果</option>' +
        '<option value="all"' + (ST.exportScope === 'all' ? ' selected' : '') + '>全部可访问日志</option></select></div>' +
      '<div class="form-group f-plain">' + btn('重置', 'dcl:reset', 'btn-ghost btn-sm') + '</div>' +
      '<div class="form-group f-plain">' + btn('导出核验日志清单', 'dcl:export:list', 'btn-outline btn-sm') + '</div>' +
    '</div></div>';
  }
  /* ==================== 渲染：工作台（清单 + 处理弹窗） ==================== */
  /* 未闭环状态（待处理 / 待解决）按末次随访时间升序，积压最久的冲突排前面便于追溯 */
  function renderWork() {
    var list = filteredList();
    if (ST.filters.handleStatus === '待处理' || ST.filters.handleStatus === '待解决') {
      list = list.slice().sort(function (a, b) {
        return a.lastFollowup < b.lastFollowup ? -1 : a.lastFollowup > b.lastFollowup ? 1 : 0;
      });
    }
    return '<div class="dcl-work"><section class="dcl-main">' +
      renderList(list) +
    '</section></div>';
  }
  function renderList(list) {
    var total = list.length, pages = Math.max(1, Math.ceil(total / PER));
    if (ST.page > pages) ST.page = pages;
    var start = (ST.page - 1) * PER, rows = list.slice(start, start + PER).map(function (x) { return joined(x); });
    var body = rows.length ? rows.map(function (l) {
      /* 列表不放详情页：核验ID 为纯文本，「处理」弹窗承载完整字段与状态更新 */
      return '<tr>' +
        '<td class="mono">' + E(l.verifyId) + '</td>' +
        '<td>' + E(l.name) + '</td>' +
        '<td class="mono">' + E(l.deathId) + '</td>' +
        '<td class="mono">' + E(l.incidenceId) + '</td>' +
        '<td class="mono">' + E(l.lastFollowup) + '</td>' +
        '<td>' + typeBadge(l.conflictType) + '</td>' +
        '<td>' + statusBadge(l.handleStatus) + '</td>' +
        '<td>' + E(l.operator) + '</td>' +
        '<td class="mono">' + E(l.handleTime ? l.handleTime.slice(0, 16) : '—') + '</td>' +
        '<td style="white-space:nowrap">' + link('处理', 'dcl:handle:' + E(l.verifyId)) + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="10"><div class="dcl-empty">当前筛选条件下没有核验日志<br>可点击「重置」恢复全部，或调整病例 / 类型 / 状态条件</div></td></tr>';
    var pager = '<div class="dcl-pager">共 <b>' + total + '</b> 条　第 ' + ST.page + '/' + pages + ' 页　' +
      btn('上一页', 'dcl:page:' + Math.max(1, ST.page - 1), 'btn-ghost btn-xs') +
      btn('下一页', 'dcl:page:' + Math.min(pages, ST.page + 1), 'btn-ghost btn-xs') + '</div>';
    return '<div class="table-wrap"><table class="data-table dcl-tbl"><thead><tr>' +
      '<th>核验ID</th><th>患者姓名</th><th>死亡ID</th><th>关联发病ID</th><th>末次随访时间</th>' +
      '<th>逻辑矛盾类型</th><th>处理状态</th><th>操作人</th><th>处理时间</th>' +
      '<th style="width:104px">操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager;
  }
  /* ==================== F08 审核弹窗：只做处理状态标记 ==================== */
  /* 列表不提供详情页，也不在弹窗里铺字段：行内点「处理」只弹出审核表单
     （只选处理状态），确认后回到清单看结果。核验事实在列表与报告中查看。 */
  function openHandle(id) {
    var l = logOf(id);
    if (!l) { toast('未找到该核验日志', 'error'); return; }
    var p = currentPerm();
    if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
    var canEdit = !!p.update;

    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:600px">' +
      '<div class="cd-header"><span>审核核验日志 · ' + E(l.verifyId) + '</span>' +
        '<span class="cd-close" data-dcl-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:14px 16px;background:#f7f9fc">' +
        (canEdit ? renderDispose(l, p) : renderNoPerm()) +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        '<button class="btn btn-ghost btn-sm" data-dcl-close="1">取消</button>' +
        (canEdit ? btn('保存处理状态', 'dcl:saveStatus:' + E(l.verifyId), 'btn-primary btn-sm') : '') +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-dcl-close'))) overlay.remove();
    });
  }
  function renderNoPerm() {
    return '<div class="dcl-sec" style="margin-bottom:0"><div class="dcl-sec-hd"><span>处理状态</span>' +
      '<span class="hint">当前角色无更新权限</span></div>' +
      '<div class="dcl-sec-bd" style="color:#8a2533;font-size:12.5px">' +
      '当前角色「' + E(ST.role) + '」没有更新处理状态权限，只能查看。可在「核验配置 ▸ 访问权限」中开启「更新处理状态」。</div></div>';
  }
  /* F08：手动更新处理状态。需 update 权限；处理人取当前登录人，处理时间取提交时刻，均由系统写入。
     目标状态取「处理状态」字典，默认按下一状态推进。 */
  function renderDispose(l, p) {
    if (!p.update) return renderNoPerm();
    var choices = dictNames('handleStatuses').filter(function (n) { return n !== l.handleStatus; });
    if (!choices.length) {
      return '<div class="dcl-sec" style="margin-bottom:0"><div class="dcl-sec-hd"><span>处理状态</span></div>' +
        '<div class="dcl-sec-bd" style="color:var(--muted);font-size:12.5px">' +
        '「处理状态」字典中已没有其他可切换的状态，无法更新（当前为「' + E(l.handleStatus) + '」）。</div></div>';
    }
    /* 默认推进到下一状态：待处理→待解决、待解决→已解决、已处理/已解决→已解决；
       下一状态不在字典中时退回第一个可选项 */
    var NEXT = { '待处理': '待解决', '待解决': '已解决', '已处理': '已解决' };
    var want = NEXT[l.handleStatus] || '已解决';
    var def = choices.indexOf(want) >= 0 ? want : choices[0];
    var opts = choices.map(function (n) {
      return '<option value="' + E(n) + '"' + (n === def ? ' selected' : '') + '>' + E(n) + '</option>';
    }).join('');
    return '<div class="dcl-sec" id="dcl-dispose" style="margin-bottom:0">' +
      '<div class="dcl-sec-hd"><span>标记处理状态</span>' +
        '<span class="hint">处理人自动记为 ' + E(CURRENT_USER) + '，处理时间取提交时刻</span></div>' +
      '<div class="dcl-sec-bd"><div class="dcl-form">' +
        '<div class="form-group"><label>处理状态 <span class="dcl-req">*</span>' +
          '<span style="font-weight:400;color:var(--muted);margin-left:8px">当前「' + E(l.handleStatus) + '」</span></label>' +
          '<select data-dcl-input="handleStatus">' + opts + '</select>' +
          '<div class="dcl-err" id="dcl-status-err"></div></div>' +
      '</div></div></div>';
  }
  /* ==================== 渲染：冲突分析 ==================== */
  /* 一张表：地区 → 机构 是同一维度的两级（地区可展开/收起，机构为明细行）。
     只统计总数：已核验数 / 冲突数 / 冲突发生率，不分癌种。
     筛选条在页头下方统一渲染（renderAnalysisFilter），此处只负责结果。 */
  function renderAnalysis() {
    var base = deathsInScope();
    var logs = logsInScope();

    /* 冲突事件集合（按 deathId 去重） */
    var conflictIds = {};
    logs.forEach(function (l) { conflictIds[l.deathId] = 1; });

    /* 汇总一行：已核验数 / 冲突数 / 发生率 */
    function aggRow(groupDeaths) {
      var total = groupDeaths.length, conf = 0;
      groupDeaths.forEach(function (d) { if (conflictIds[d.deathId]) conf += 1; });
      return {
        total: total, conflict: conf,
        rate: total ? Number((conf / total * 100).toFixed(2)) : 0
      };
    }

    /* 按地区分组，地区下再按机构分组 */
    var byRegion = {};
    base.forEach(function (d) {
      var rg = d.region || '—', og = d.org || '—';
      if (!byRegion[rg]) byRegion[rg] = { name: rg, orgs: {}, deaths: [] };
      byRegion[rg].deaths.push(d);
      if (!byRegion[rg].orgs[og]) byRegion[rg].orgs[og] = { name: og, deaths: [] };
      byRegion[rg].orgs[og].deaths.push(d);
    });

    /* 展开状态：默认全部展开 */
    ST.collapsed = ST.collapsed || {};

    var regionKeys = Object.keys(byRegion).sort();
    var rowHtml = '';
    regionKeys.forEach(function (rk) {
      var r = byRegion[rk];
      var ra = aggRow(r.deaths);
      var isCollapsed = !!ST.collapsed[rk];
      rowHtml += '<tr class="dcl-region-row">' +
        '<td style="white-space:nowrap">' +
          '<button class="dcl-expand" data-dcl="dcl:regtoggle:' + encodeURIComponent(rk) + '" title="展开/收起该地区下属机构">' +
            (isCollapsed ? '▸' : '▾') + '</button>' +
          '<b>' + E(r.name) + '</b>' +
          '<span class="dcl-rowhint">' + Object.keys(r.orgs).length + ' 个机构</span>' +
        '</td>' +
        '<td class="mono">' + ra.total + '</td>' +
        '<td class="mono">' + ra.conflict + '</td>' +
        '<td class="mono">' + ra.rate.toFixed(2) + '%</td>' +
      '</tr>';
      if (isCollapsed) return;
      Object.keys(r.orgs).sort().forEach(function (ok) {
        var o = r.orgs[ok];
        var oa = aggRow(o.deaths);
        rowHtml += '<tr class="dcl-org-row">' +
          '<td style="padding-left:34px;white-space:nowrap">' + E(o.name) + '</td>' +
          '<td class="mono">' + oa.total + '</td>' +
          '<td class="mono">' + oa.conflict + '</td>' +
          '<td class="mono">' + oa.rate.toFixed(2) + '%</td>' +
        '</tr>';
      });
    });

    /* 合计行 */
    var tot = aggRow(base);
    rowHtml += '<tr class="dcl-total-row">' +
      '<td><b>合计</b></td>' +
      '<td class="mono"><b>' + tot.total + '</b></td>' +
      '<td class="mono"><b>' + tot.conflict + '</b></td>' +
      '<td class="mono"><b>' + tot.rate.toFixed(2) + '%</b></td>' +
    '</tr>';

    var table = '<div class="panel"><div class="panel-header">冲突发生率（地区 → 机构）</div>' +
      '<div class="panel-body"><div class="table-wrap"><table class="data-table dcl-tbl dcl-dimtbl"><thead><tr>' +
      '<th>地区 / 机构</th><th>已核验数</th><th>冲突数</th><th>冲突发生率</th>' +
      '</tr></thead><tbody>' + rowHtml + '</tbody></table></div>' +
      '</div></div>';

    return table;
  }

  /* ==================== 渲染：核验配置 ==================== */
  function renderConfig() {
    var tabs = [
      { id: 'dict', label: '核验规则字典' },
      { id: 'perm', label: '访问权限' },
      { id: 'api', label: 'API 接口' }
    ].map(function (t) {
      return '<button class="dcl-tab' + (ST.tab === t.id ? ' on' : '') + '" data-dcl="dcl:tab:' + t.id + '">' + t.label + '</button>';
    }).join('');
    var body = ST.tab === 'dict' ? renderDict() : (ST.tab === 'perm' ? renderPerm() : renderApi());
    var roNote = currentPerm().config ? '' :
      '<div class="dcl-note" style="margin:0 0 10px">当前角色「' + E(ST.role) +
      '」无配置权限（只读），切换顶部「权限视角」至系统管理员可维护。</div>';
    return '<div class="panel"><div class="panel-body"><div class="dcl-tabs">' + tabs + '</div>' + roNote + body + '</div></div>';
  }
  function renderDict() {
    var sub = DICT_GROUPS.map(function (g) {
      return '<button class="dcl-dim' + (ST.dictGroup === g.key ? ' on' : '') + '" data-dcl="dcl:dictgroup:' + g.key + '">' + g.label + '</button>';
    }).join('');
    var g = null;
    DICT_GROUPS.forEach(function (x) { if (x.key === ST.dictGroup) g = x; });
    if (!g) g = DICT_GROUPS[0];
    var items = DB.dict[g.key] || [];
    var isTypeGroup = g.key === 'conflictTypes';
    var verified = DB.deaths.filter(function (d) { return d.verified; });
    var rows = items.map(function (it) {
      var used = 0;
      DB.logs.forEach(function (l) {
        if (isTypeGroup && l.conflictType === it.name) used += 1;
        if (g.key === 'handleStatuses' && l.handleStatus === it.name) used += 1;
      });
      /* 矛盾类型额外展示判定条件与按条件试算的命中数；处理状态只显示引用数 */
      var extra = isTypeGroup
        ? '<td style="font-size:11.5px;line-height:1.7">' + E(ruleText(it)) + '</td>' +
          '<td class="mono">' + (function (h) { return h < 0 ? '—' : h; })(typeHits(it, verified)) + '</td>'
        : '';
      return '<tr><td class="mono">' + E(it.code) + '</td><td>' + E(it.name) + '</td>' +
        '<td>' + E(it.desc) + '</td>' + extra + '<td class="mono">' + used + '</td>' +
        '<td style="white-space:nowrap">' +
          link('编辑', 'dcl:dict:edit:' + E(it.code)) +
          link('删除', 'dcl:dict:del:' + E(it.code)) + '</td></tr>';
    }).join('');
    var head = isTypeGroup
      ? '<th>编码</th><th>名称</th><th>说明</th><th>判定条件（命中即冲突）</th><th>样本命中</th><th>被日志引用</th><th style="width:110px">操作</th>'
      : '<th>编码</th><th>名称</th><th>说明</th><th>被日志引用</th><th style="width:110px">操作</th>';
    var colCount = isTypeGroup ? 7 : 5;
    var note = isTypeGroup
      ? '<div class="dcl-note" style="margin:0 0 10px">' +
        '矛盾类型不只是标签：每个类型挂一组判定条件（字段 / 运算符 / 值，可多条用「且 / 或」组合）。' +
        '保存时会对已核验样本实时试算，直接看出哪些病例算这类冲突。新增时可从<strong>预置规则模板</strong>一键填入。</div>'
      : '';
    return '<div class="dcl-subtabs">' + sub + '</div>' + note +
      '<div class="dcl-bar"><div class="dcl-count"><b>' + E(g.label) + '</b>　共 ' + items.length + ' 项</div>' +
        btn('新增字典项', 'dcl:dict:new', 'btn-primary btn-sm') + '</div>' +
      '<div class="table-wrap"><table class="data-table dcl-tbl"><thead><tr>' +
      head +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="' + colCount + '"><div class="dcl-empty">该分组暂无字典项</div></td></tr>') + '</tbody></table></div>';
  }
  function renderPerm() {
    var head = PERM_COLS.map(function (c) { return '<th>' + c.label + '</th>'; }).join('');
    var rows = DB.perms.map(function (p) {
      return '<tr><td>' + E(p.role) + '<div style="font-size:11px;color:var(--muted)">数据范围：' + E(p.scope) + '</div></td>' +
        PERM_COLS.map(function (c) {
          return '<td><label class="dcl-switch"><input type="checkbox" data-dcl-perm="' + E(p.role + '|' + c.key) + '"' +
            (p[c.key] ? ' checked' : '') + '><i></i></label></td>';
        }).join('') + '</tr>';
    }).join('');
    return '<div class="dcl-note" style="margin:0 0 10px">' +
      '沿用<strong>系统既有角色</strong>与数据范围，不新增角色、不建立第二套权限体系；改动即时生效。</div>' +
      '<div class="table-wrap"><table class="data-table dcl-tbl"><thead><tr><th>既有角色</th>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function renderApi() {
    var params = [
      ['deathId', 'string', '否', '死亡 ID，查询指定死亡事件的核验日志'],
      ['incidenceId', 'string', '否', '关联发病 ID，按病例查询'],
      ['verifyId', 'string', '否', '核验 ID，获取单条日志'],
      ['conflictType', 'string', '否', '逻辑矛盾类型'],
      ['handleStatus', 'string', '否', '处理状态'],
      ['page / pageSize', 'integer', '否', '分页，默认 1 / 20']
    ].map(function (p) {
      return '<tr><td class="mono">' + p[0] + '</td><td>' + p[1] + '</td><td>' + p[2] + '</td><td>' + p[3] + '</td></tr>';
    }).join('');
    var sample = '{\n' +
      '  "code": 0,\n' +
      '  "page": 1, "pageSize": 20, "total": 1,\n' +
      '  "items": [{\n' +
      '    "verifyId": "HY20260001",\n' +
      '    "deathId": "JX-D202600001",\n' +
      '    "incidenceId": "JX-I202600001",\n' +
      '    "lastFollowup": "2026-03-18",\n' +
      '    "survivalConflict": "末次随访记录为存活，但死亡事件已登记死亡",\n' +
      '    "conflictType": "存活状态冲突",\n' +
      '    "handleStatus": "待处理",\n' +
      '    "operator": "—",\n' +
      '    "handleTime": ""\n' +
      '  }]\n' +
      '}';
    return '<div class="dcl-note" style="margin:0 0 10px">' +
      '<strong>只读查询</strong>接口 · 沿用既有身份认证与访问权限；外部系统只能查询，状态更新仅在页面内经 update 权限人工完成。' +
      '<strong>原型仅契约文档，无真实网关、路由与鉴权实现，未对接外部系统。</strong></div>' +
      '<div class="dcl-api"><div class="dcl-api-hd">' +
        '<span class="dcl-api-m">GET</span><span class="dcl-api-p">/api/death-consistency/logs</span></div>' +
        '<div class="dcl-api-bd">' +
          '<div style="font-weight:600;margin-bottom:4px">请求参数</div>' +
          '<table class="dcl-param"><thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead><tbody>' + params + '</tbody></table>' +
          '<div style="font-weight:600;margin-bottom:4px">响应示例</div>' +
          '<pre class="dcl-code" id="dcl-api-code">' + E(sample) + '</pre>' +
          '<div style="margin-top:8px">' + btn('复制示例响应', 'dcl:copyapi', 'btn-ghost btn-sm') + '</div>' +
        '</div></div>';
  }

  /* ==================== 页面装配 ==================== */
  function renderPage() {
    var p = currentPerm(), body;
    if (!p.view) {
      body = '<div class="dcl-empty"><span class="big">当前角色「' + E(ST.role) + '」没有核验日志查看权限</span>' +
        '可在「核验配置 ▸ 访问权限」调整该角色的查看权限，或用顶部「权限视角（模拟）」切换角色。</div>';
    } else if (ST.view === 'config') {
      body = renderConfig();
    } else if (ST.view === 'analysis') {
      body = renderAnalysis();
    } else {
      body = renderWork();
    }
    var filterBar = '';
    if (p.view && ST.view === 'work') filterBar = renderWorkFilter();
    else if (p.view && ST.view === 'analysis') filterBar = renderAnalysisFilter();
    /* 底部说明块已按需求移除；页面只保留头部、筛选条与主体内容 */
    return '<div class="dcl-wrap">' + renderHead() + filterBar + body + '</div>';
  }
  function refresh() {
    var box = document.getElementById('pageContainer');
    if (!box) return;
    var top = box.scrollTop;
    box.innerHTML = renderPage();
    injectCss();
    if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
    box.scrollTop = top;
  }

  /* ==================== 导出 / 报告 ==================== */
  function exportList() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「核验配置 ▸ 访问权限」调整）', 'error'); return; }
    var list = ST.exportScope === 'all' ? DB.logs.slice() : filteredList();
    if (!list.length) { toast('当前范围内没有记录可导出', 'error'); return; }
    var head = ['核验ID', '患者姓名', '死亡ID', '关联发病ID', '末次随访时间', '存活状态冲突', '逻辑矛盾类型',
      '处理状态', '操作人', '处理时间'];
    var lines = [
      '# 死亡—发病一致性核验日志清单',
      '# 导出人：' + CURRENT_USER + '（模拟登录人）',
      '# 导出时间：' + nowStr(),
      '# 导出范围：' + (ST.exportScope === 'all' ? '全部可访问日志' : '当前查询结果'),
      '# 筛选条件：' + scopeText(),
      '# 记录数：' + list.length,
      head.map(csvCell).join(',')
    ].concat(list.map(function (l) {
      var j = joined(l);
      return [l.verifyId, j.name, l.deathId, l.incidenceId, l.lastFollowup, l.survivalConflict, l.conflictType,
        l.handleStatus, l.operator, l.handleTime].map(csvCell).join(',');
    }));
    download('一致性核验日志清单_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出 ' + list.length + ' 条（表格清单，Excel 可直接打开）');
  }
  function exportReport() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「核验配置 ▸ 访问权限」调整）', 'error'); return; }
    var list = analysisRows();
    if (!list.length) { toast('当前分析范围内没有记录可导出', 'error'); return; }
    var head = ['verifyId', 'deathId', 'incidenceId', 'lastFollowup', 'survivalConflict', 'conflictType',
      'handleStatus', 'operator', 'handleTime', 'org', 'region', 'cancer'];
    var lines = [
      '# 死亡—发病一致性核验日志报表（结构化，供数据分析）',
      '# 导出人：' + CURRENT_USER + '（模拟登录人）',
      '# 导出时间：' + nowStr(),
      '# 统计维度：机构 / 地区 / 癌种（三个维度并列统计）',
      '# 分析范围：' + analysisScopeText(),
      '# 筛选条件：' + analysisScopeText(),
      '# 记录数：' + list.length,
      head.join(',')
    ].concat(list.map(function (l) {
      var j = joined(l);
      return [l.verifyId, l.deathId, l.incidenceId, l.lastFollowup, l.survivalConflict, l.conflictType,
        l.handleStatus, l.operator, l.handleTime,
        j.org, j.region, j.cancer].map(csvCell).join(',');
    }));
    download('一致性核验日志报表_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出 ' + list.length + ' 条（结构化报表，字段名与 API 一致）');
  }

  /* ---------- F12 冲突处理报告（一份总报告，A4 打印） ---------- */
  /* 只保留「一份总的处理报告」：覆盖当前筛选范围内全部冲突日志，
     逐条列出处理人 / 处理时间 / 处理状态，不做单条病例报告。 */
  function openReport() {
    openScopeReport();
  }
  /* 报告弹窗骨架：A4 版面预览 + 导出 PDF */
  function showReportOverlay(title, html, printTitle, extraBtns) {
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:880px"><div class="cd-header">' +
      '<span>' + E(title) + '</span>' +
      '<span class="cd-close" data-dcl-close="1">×</span></div>' +
      '<div class="cd-body" style="background:#f3f6fa;padding:16px">' +
        '<div style="width:794px;max-width:100%;margin:0 auto;background:#fff;border:1px solid #d8dee7;padding:26px 28px;' +
          'font-family:\'Microsoft YaHei\',sans-serif;font-size:12px;line-height:1.75;color:#1b2432">' + html + '</div>' +
      '</div>' +
      '<div style="padding:10px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px">' +
        (extraBtns || '') +
        '<button class="btn btn-ghost btn-sm" data-dcl-close="1">关闭</button>' +
        '<button class="btn btn-primary btn-sm" id="dcl-print">导出 PDF</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-dcl-close'))) overlay.remove();
    });
    overlay.querySelector('#dcl-print').onclick = function () { printHtml(html, printTitle); };
    return overlay;
  }
  /* ---------- F12 范围汇总：按当前分析筛选生成「数据一致性冲突处理报告」 ----------
     报告对象是「处理结果」而非单条冲突事实：处理人、处理时间、处理状态逐条列出，
     并给出处理进度统计与按处理人 / 处理状态的分布，用于审计与问题追溯。 */
  function openScopeReport() {
    var p = currentPerm();
    if (!p.resolve) { toast('当前角色没有生成处理报告的权限（可在「核验配置 ▸ 访问权限」调整）', 'error'); return; }
    var list = analysisRows();
    if (!list.length) { toast('当前筛选范围内没有核验日志，无法生成报告', 'error'); return; }
    showReportOverlay('数据一致性冲突处理报告 · 按当前筛选范围', buildScopeReportHtml(list),
      '数据一致性冲突处理报告');
  }
  function buildScopeReportHtml(list) {
    var bd = 'border:1px solid #b9c2cd;padding:5px 7px;vertical-align:top;word-break:break-word';
    var th = ' style="' + bd + ';background:#eef2f7;text-align:left;font-weight:600;white-space:nowrap"';
    var h2 = function (t) { return '<h2 style="font-size:13px;margin:16px 0 6px;padding-left:7px;border-left:3px solid #3d5a80">' + E(t) + '</h2>'; };
    var f = ST.af;
    var rows = list.map(function (l) { return joined(l); });

    /* 一、处理进度统计
       口径：待处理 = 未受理；待解决 = 已受理但冲突未消除；已处理 / 已解决 = 已闭环。
       未闭环数 = 待处理 + 待解决；完成率按「已闭环 ÷ 总数」，避免把中间态算成已完成。 */
    var byStatus = {}, byOperator = {}, closed = 0, open = 0, untouched = 0, inProgress = 0;
    var typeMap = {};
    rows.forEach(function (j) {
      var s = j.handleStatus;
      byStatus[s] = (byStatus[s] || 0) + 1;
      typeMap[j.conflictType] = (typeMap[j.conflictType] || 0) + 1;
      if (s === '待处理') { open += 1; untouched += 1; }
      else if (s === '待解决') { open += 1; inProgress += 1; }
      else { closed += 1; byOperator[j.operator] = (byOperator[j.operator] || 0) + 1; }
    });
    var statRows = [
      ['报告范围', scopeText()],
      ['冲突日志条数', list.length + ' 条'],
      ['已闭环 / 未闭环', closed + ' / ' + open + ' 条'],
      ['其中：未受理（待处理）', untouched + ' 条'],
      ['其中：处理中（待解决）', inProgress + ' 条'],
      ['处理完成率', (list.length ? (closed / list.length * 100).toFixed(2) : '0.00') + '%（已闭环 ÷ 总数）'],
      ['报告生成人', CURRENT_USER],
      ['报告生成时间', nowStr()]
    ].map(function (kvp) {
      return '<tr><th' + th + ' style="' + bd + ';background:#eef2f7;width:170px">' + E(kvp[0]) + '</th>' +
        '<td style="' + bd + '">' + E(kvp[1]) + '</td></tr>';
    }).join('');

    /* 状态分布按字典顺序输出，而不是按名称排序（保持 待处理→待解决→已处理→已解决 的可读顺序） */
    var statusOrder = dictNames('handleStatuses');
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
    }).join('') : '<tr><td colspan="3" style="' + bd + ';color:#8a2533">该范围内暂无已闭环记录，处理人为空</td></tr>';

    /* 五、明细：逐条列出处理人 / 时间 / 状态，这是报告的核心诉求 */
    var detailRows = rows.map(function (j) {
      return '<tr>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.verifyId) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.name) + '</td>' +
        '<td style="' + bd + '">' + E(j.org) + '</td>' +
        '<td style="' + bd + '">' + E(j.conflictType) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.handleStatus) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.operator) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.handleTime || '—') + '</td>' +
      '</tr>';
    }).join('');

    /* 三、处理记录流水（多次处理的完整留痕，按时间倒序） */
    var histRows = [];
    rows.forEach(function (j) {
      (j.history || []).forEach(function (h) {
        histRows.push({ verifyId: j.verifyId, name: j.name, status: h.handleStatus, op: h.operator, at: h.handleTime });
      });
    });
    histRows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    var histTable = histRows.length
      ? '<table style="border-collapse:collapse;width:100%;font-size:11.5px"><thead><tr>' +
        '<th' + th + '>核验ID</th><th' + th + '>患者</th><th' + th + '>处理状态</th>' +
        '<th' + th + '>处理人</th><th' + th + '>处理时间</th></tr></thead><tbody>' +
        histRows.map(function (h) {
          return '<tr><td style="' + bd + '">' + E(h.verifyId) + '</td><td style="' + bd + '">' + E(h.name) +
            '</td><td style="' + bd + '">' + E(h.status) + '</td><td style="' + bd + '">' + E(h.op) +
            '</td><td style="' + bd + '">' + E(h.at) + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<div style="font-size:11.5px;color:var(--muted)">该范围内暂无人工处理记录；当前处理结果均由上游核验结果写入。</div>';

    return '<h1 style="font-size:18px;text-align:center;margin:0 0 14px">数据一致性冲突处理报告</h1>' +
      '<div style="border:1px solid #d8dee7;background:#f7f9fc;padding:8px 12px;margin-bottom:12px;font-size:11.5px;line-height:1.9">' +
        '数据来源：死亡—发病一致性核验日志　·　统计口径：冲突发生率按死亡 ID 去重　·　原型演示数据' +
      '</div>' +
      h2('一、报告范围与处理进度') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px">' + statRows + '</table>' +
      h2('二、按处理状态分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">处理状态</th><th' + th + '>条数</th><th' + th + '>占比</th>' +
        '</tr></thead><tbody>' + statusRows + '</tbody></table>' +
      h2('三、按矛盾类型分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">逻辑矛盾类型</th><th' + th + '>条数</th>' +
        '</tr></thead><tbody>' + typeRows + '</tbody></table>' +
      h2('四、按处理人工作量') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">处理人</th><th' + th + '>已处理条数</th><th' + th + '>占已处理比例</th>' +
        '</tr></thead><tbody>' + opRows + '</tbody></table>' +
      h2('五、冲突处理明细（含处理人 / 时间 / 状态）') +
      '<table style="border-collapse:collapse;width:100%;font-size:11px;table-layout:fixed">' +
      '<colgroup><col style="width:13%"><col style="width:9%"><col style="width:16%"><col style="width:18%">' +
        '<col style="width:11%"><col style="width:11%"><col style="width:22%"></colgroup>' +
      '<thead><tr>' +
        '<th' + th + '>核验ID</th><th' + th + '>患者</th><th' + th + '>机构</th><th' + th + '>矛盾类型</th>' +
        '<th' + th + '>处理状态</th><th' + th + '>处理人</th>' +
        '<th' + th + '>处理时间</th>' +
        '</tr></thead><tbody>' + detailRows + '</tbody></table>' +
      h2('六、处理记录流水（多次处理留痕）') +
      histTable +
      '<div style="margin-top:26px;display:flex;justify-content:flex-end;gap:40px;font-size:12px">' +
        '<span>制表人：' + E(CURRENT_USER) + '</span><span>审核人：</span><span>日期：' + E(nowStr().slice(0, 10)) + '</span></div>';
  }
  function printHtml(html, title) {
    var frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    var doc = frame.contentDocument;
    if (!doc) { document.body.removeChild(frame); return; }
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + E(title) + '</title><style>' +
      '@page{size:A4;margin:14mm}body{font-family:"Microsoft YaHei",sans-serif;color:#1b2432;font-size:12px;line-height:1.7}' +
      'h1{font-size:18px;text-align:center;margin:0 0 12px}h2{font-size:13px}' +
      /* 长表格跨页时表头重复、行不撕开，避免汇总报告第二页起看不到列名 */
      'table{border-collapse:collapse;width:100%;font-size:12px}' +
      'thead{display:table-header-group}tr{page-break-inside:avoid}' +
      'th,td{border:1px solid #b9c2cd;padding:6px 8px;vertical-align:top;word-break:break-word}th{background:#eef2f7;font-weight:600;text-align:left}' +
      '</style></head><body>' + html + '</body></html>');
    doc.close();
    frame.onload = function () {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); }
      finally { setTimeout(function () { if (frame.parentNode) frame.parentNode.removeChild(frame); }, 1000); }
    };
  }

  /* ==================== F08 手动更新处理状态 ==================== */
  /* 只改处理结果字段（处理状态 / 操作人 / 处理时间），核验事实字段不变；
     每次更新向 l.history 追加一条记录，历史不覆盖。 */
  function saveStatus(id) {
    var l = logOf(id);
    if (!l) { toast('未找到该核验日志', 'error'); return; }
    var p = currentPerm();
    if (!p.update) { toast('当前角色没有更新处理状态权限（可在「核验配置 ▸ 访问权限」调整）', 'error'); return; }
    var box = document.getElementById('dcl-dispose');
    if (!box) { toast('更新区未渲染，请重新打开该日志', 'error'); return; }
    var sel = box.querySelector('[data-dcl-input="handleStatus"]');
    var err = box.querySelector('#dcl-status-err');
    var status = sel ? sel.value : '';
    if (!status) { if (err) err.textContent = '请选择处理状态'; return; }
    if (status === l.handleStatus) { if (err) err.textContent = '目标状态与当前状态相同，请选择其他状态'; return; }
    if (err) err.textContent = '';
    /* 处理时间只取一次，保证处理记录与主字段时间一致 */
    var at = nowStr();
    l.history = l.history || [];
    l.history.push({
      handleStatus: status, operator: CURRENT_USER, handleTime: at
    });
    l.handleStatus = status;
    l.operator = CURRENT_USER;
    l.handleTime = at;
    save();
    /* 保存后关闭弹窗并刷新清单，行内处理状态与操作人 / 时间即时更新 */
    var ov = document.querySelectorAll('.cd-overlay');
    for (var i = 0; i < ov.length; i++) if (ov[i].querySelector('#dcl-dispose')) ov[i].remove();
    refresh();
    toast('已标记为「' + status + '」，处理人与处理时间已留痕');
  }

  /* ==================== 确认对话框（字典删除用） ==================== */
  function confirmDo(title, message, onOk) {
    if (typeof window.showConfirm === 'function') { window.showConfirm(title, message, onOk); return; }
    if (window.confirm(title + '\n\n' + message)) onOk();
  }
  /* ---------- 字典维护弹窗（F13） ----------
     处理状态只维护元数据；逻辑矛盾类型额外提供判定条件编辑器
     （字段 / 运算符 / 值，多条用 且/或 组合，保存前对样本实时试算），
     并支持从「预置规则模板」一键填入常用条件。 */
  function openDictModal(code) {
    if (!currentPerm().config) { toast('当前角色没有配置权限（可在「访问权限」调整）', 'error'); return; }
    var items = DB.dict[ST.dictGroup] || [];
    var it = null;
    items.forEach(function (x) { if (x.code === code) it = x; });
    var isNew = !it;
    var isTypeGroup = ST.dictGroup === 'conflictTypes';
    var groupLabel = (DICT_GROUPS.filter(function (g) { return g.key === ST.dictGroup; })[0] || {}).label || '';
    /* 编辑状态下复制一份条件到本地，取消则不影响字典 */
    var conds = (it && it.conditions ? it.conditions : []).map(function (c) {
      return { field: c.field, op: c.op, value: c.value == null ? '' : c.value };
    });
    var join = (it && it.join) || 'and';

    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:' + (isTypeGroup ? '820px' : '520px') + '"><div class="cd-header">' +
      '<span>' + (isNew ? '新增' : '编辑') + '字典项 · ' + E(groupLabel) + '</span>' +
      '<span class="cd-close" data-dcl-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:16px"><div class="dcl-form">' +
        '<div class="form-group"><label>编码 <span class="dcl-req">*</span></label>' +
          '<input id="dcl-d-code" value="' + E(it ? it.code : '') + '"' + (isNew ? '' : ' readonly') + ' placeholder="' + (isTypeGroup ? '如 CT03' : '如 HS05') + '"></div>' +
        '<div class="form-group"><label>名称 <span class="dcl-req">*</span></label>' +
          '<input id="dcl-d-name" value="' + E(it ? it.name : '') + '" placeholder="字典项显示名称"></div>' +
        '<div class="form-group"><label>说明</label>' +
          '<textarea id="dcl-d-desc" rows="2" placeholder="业务含义 / 使用说明">' + E(it ? it.desc : '') + '</textarea></div>' +
        (isTypeGroup ? presetHtml() : '') +
        (isTypeGroup ? ruleEditorHtml(conds, join) : '') +
        '<div class="dcl-err" id="dcl-d-err"></div>' +
      '</div></div>' +
      '<div style="padding:10px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px">' +
        '<button class="btn btn-ghost btn-sm" data-dcl-close="1">取消</button>' +
        '<button class="btn btn-primary btn-sm" id="dcl-d-save">保存</button></div></div>';
    document.body.appendChild(overlay);

    var errEl = overlay.querySelector('#dcl-d-err');

    /* 预置模板：选中后把名称 / 说明 / 条件一并填入（名称可再改） */
    var presetSel = overlay.querySelector('#dcl-d-preset');
    if (presetSel) {
      presetSel.onchange = function () {
        var p = null;
        RULE_PRESETS.forEach(function (x) { if (x.name === presetSel.value) p = x; });
        if (!p) return;
        var nameEl = overlay.querySelector('#dcl-d-name');
        var descEl = overlay.querySelector('#dcl-d-desc');
        if (nameEl && !nameEl.value.trim()) nameEl.value = p.name;
        if (descEl && !descEl.value.trim()) descEl.value = p.desc;
        join = p.join;
        conds = p.conditions.map(function (c) { return { field: c.field, op: c.op, value: c.value }; });
        redraw();
        var jsel = overlay.querySelector('[data-cond-join]');
        if (jsel) jsel.value = join;
        if (errEl) errEl.textContent = '';
      };
    }

    /* 条件区重绘（新增/删除行后） */
    function redraw() {
      var host = overlay.querySelector('#dcl-rule-conds');
      if (host) host.innerHTML = condRowsHtml(conds);
      bindCondInputs();
      runPreview();
    }
    /* 把界面上的条件读回 conds 数组。
       日期字段可能由「字段引用下拉」或「固定日期输入框」提供值，优先取已填的固定日期。 */
    function syncConds() {
      var rows = overlay.querySelectorAll('[data-cond-row]');
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var f = row.querySelector('[data-cond-field]');
        var o = row.querySelector('[data-cond-op]');
        var v = row.querySelector('[data-cond-value]');
        var dateInput = row.querySelector('[data-cond-date]');
        if (!f || !o) continue;
        var val = v ? v.value : '';
        if (dateInput && dateInput.value) val = dateInput.value;
        out.push({ field: f.value, op: o.value, value: val });
      }
      conds = out;
    }
    /* 字段/运算符变化时把该行修正为合法且完整的组合（非法运算符回退、比较值补默认），
       绝不让旧值（如枚举的「存活」）跨字段残留。 */
    function normalizeRow(rowIdx) {
      var c = conds[rowIdx];
      if (!c) return;
      conds[rowIdx] = fixCond(c);
    }
    function bindCondInputs() {
      var jsel = overlay.querySelector('[data-cond-join]');
      if (jsel) jsel.onchange = function () { join = jsel.value; runPreview(); };
      var dels = overlay.querySelectorAll('[data-cond-del]');
      for (var i = 0; i < dels.length; i++) {
        dels[i].onclick = (function (idx) {
          return function () { syncConds(); conds.splice(idx, 1); redraw(); };
        })(Number(dels[i].getAttribute('data-cond-del')));
      }
      var rows = overlay.querySelectorAll('[data-cond-row]');
      for (var r = 0; r < rows.length; r++) {
        (function (rowIdx) {
          var row = rows[rowIdx];
          var fEl = row.querySelector('[data-cond-field]');
          var oEl = row.querySelector('[data-cond-op]');
          var vEl = row.querySelector('[data-cond-value]');
          var dEl = row.querySelector('[data-cond-date]');
          if (fEl) fEl.onchange = function () {
            syncConds();
            conds[rowIdx].field = fEl.value;
            normalizeRow(rowIdx);
            redraw();
          };
          if (oEl) oEl.onchange = function () {
            syncConds();
            conds[rowIdx].op = oEl.value;
            normalizeRow(rowIdx);
            redraw();
          };
          if (vEl) vEl.onchange = function () { syncConds(); runPreview(); refreshRowMarks(); };
          if (dEl) dEl.onchange = function () { syncConds(); redraw(); };
        })(r);
      }
    }
    /* 值变化后只刷新「该组合不成立」的标记，不重绘整行（避免打断输入） */
    function refreshRowMarks() {
      var rows = overlay.querySelectorAll('[data-cond-row]');
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var c = conds[i];
        if (!c) continue;
        var om = opMeta(c.op);
        var need = om && om.kind !== 'none';
        var bad = need && !condValueOk(c);
        row.style.background = bad ? '#fff5f5' : '';
        row.style.borderRadius = bad ? '4px' : '';
        row.style.padding = bad ? '2px 4px' : '';
        var warn = row.querySelector('[data-cond-warn]');
        if (bad && !warn) {
          var w = document.createElement('span');
          w.setAttribute('data-cond-warn', '1');
          w.style.cssText = 'flex:0 0 auto;color:#8a2533;font-size:11.5px';
          w.textContent = '该组合不成立';
          row.insertBefore(w, row.querySelector('[data-cond-del]'));
        } else if (!bad && warn) {
          warn.parentNode.removeChild(warn);
        }
      }
    }
    /* 实时试算：用当前条件跑一遍样本，列出命中与不命中 */
    function runPreview() {
      var box = overlay.querySelector('#dcl-rule-preview');
      if (!box) return;
      syncConds();
      var rule = { join: join, conditions: conds };
      var invalid = conds.filter(function (c) { return !condValueOk(c); });
      var valid = conds.length > 0 && !invalid.length;
      var base = DB.deaths.filter(function (d) { return d.verified; });
      var hit = valid ? base.filter(function (d) { return evalRule(rule, d); }) : [];
      var miss = base.length - hit.length;
      var samples = hit.slice(0, 5).map(function (d) {
        return '<tr><td class="mono">' + E(d.deathId) + '</td><td>' + E(d.name) + '</td>' +
          '<td class="mono">' + E(d.lastFollowup) + '</td><td class="mono">' + E(d.deathDate) + '</td>' +
          '<td>' + E(d.followupStatus) + '</td></tr>';
      }).join('');
      box.innerHTML = '<div class="dcl-sec-hd"><span>判定预览</span>' +
        '<span class="hint">按当前条件对 ' + base.length + ' 条已核验样本实时试算</span></div>' +
        '<div class="dcl-sec-bd">' +
          (valid
            ? '<div class="dcl-rate" style="margin:0 0 8px">判定规则：<b>' + E(ruleText(rule)) + '</b></div>' +
              '<div style="font-size:12.5px;margin-bottom:8px">命中 <b>' + hit.length + '</b> 条 · 不命中 <b>' + miss + '</b> 条' +
              (hit.length ? '（展示前 5 条）' : '　<span style="color:#8a2533">当前条件没有任何病例命中，请检查条件是否过严</span>') + '</div>' +
              (hit.length ? '<div class="table-wrap"><table class="data-table dcl-tbl"><thead><tr>' +
                '<th>死亡ID</th><th>姓名</th><th>末次随访</th><th>死亡日期</th><th>随访存活状态</th>' +
                '</tr></thead><tbody>' + samples + '</tbody></table></div>' : '')
            : '<div style="font-size:12.5px;color:var(--muted)">请先补全判定条件（字段、运算符、比较值都不能缺），才能试算。</div>') +
        '</div>';
    }

    bindCondInputs();
    runPreview();
    overlay.querySelector('[data-cond-add]') && (overlay.querySelector('[data-cond-add]').onclick = function () {
      syncConds();
      conds.push(fixCond({ field: 'followupStatus', op: 'eq', value: '存活' }));
      redraw();
    });

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-dcl-close'))) overlay.remove();
    });
    overlay.querySelector('#dcl-d-save').onclick = function () {
      var c = overlay.querySelector('#dcl-d-code').value.trim();
      var n = overlay.querySelector('#dcl-d-name').value.trim();
      var d = overlay.querySelector('#dcl-d-desc').value.trim();
      if (!c || !n) { errEl.textContent = '编码与名称均为必填'; return; }
      var dup = items.some(function (x) { return x.code === c && (!it || x.code !== it.code); });
      if (dup) { errEl.textContent = '编码已存在'; return; }
      var ruleConds = [], ruleJoin = join;
      if (isTypeGroup) {
        syncConds();
        if (!conds.length) { errEl.textContent = '逻辑矛盾类型至少需要一条判定条件（否则无法判定何种数据算冲突）'; return; }
        /* 逐条校验：字段/运算符/比较值必须构成合法组合
           （如「死亡日期 等于 存活」「枚举字段 早于 X」都属非法，直接拒绝保存） */
        var badIdx = -1, badWhy = '';
        conds.forEach(function (x, i) {
          if (badIdx >= 0) return;
          if (!x.field || !x.op) { badIdx = i; badWhy = '缺少字段或运算符'; return; }
          if (!condValueOk(x)) {
            badIdx = i;
            var o = opMeta(x.op), f = fieldMeta(x.field);
            if (o && opsOfField(x.field).every(function (y) { return y.op !== x.op; })) {
              badWhy = '「' + (f ? f.label : x.field) + '」不支持「' + (o ? o.label : x.op) + '」';
            } else if (o && o.kind === 'date') {
              badWhy = '「' + (f ? f.label : x.field) + '」的比较对象必须是另一个日期字段或 yyyy-MM-dd 日期';
            } else {
              badWhy = '「' + (f ? f.label : x.field) + '」缺少合法比较值';
            }
          }
        });
        if (badIdx >= 0) {
          errEl.textContent = '第 ' + (badIdx + 1) + ' 条条件不成立：' + badWhy + '。请重新选择运算符与比较值';
          return;
        }
        ruleConds = conds.map(function (x) { return { field: x.field, op: x.op, value: x.value }; });
      }
      if (isNew) {
        var rec = { code: c, name: n, desc: d };
        if (isTypeGroup) { rec.join = ruleJoin; rec.conditions = ruleConds; }
        items.push(rec);
      } else {
        it.name = n; it.desc = d;
        if (isTypeGroup) { it.join = ruleJoin; it.conditions = ruleConds; }
      }
      save(); overlay.remove(); refresh();
      toast(isNew ? '字典项已新增，判定规则已生效' : '字典项已更新，判定规则已生效');
    };
  }
  /* 预置规则模板下拉（新增矛盾类型时一键填入名称/说明/条件） */
  function presetHtml() {
    var opts = RULE_PRESETS.map(function (p) {
      return '<option value="' + E(p.name) + '">' + E(p.name + '　—　' + p.desc) + '</option>';
    }).join('');
    return '<div class="form-group"><label>预置规则模板' +
        '<span style="font-weight:400;color:var(--muted);margin-left:8px">选一条常用规则，自动填入名称与判定条件（可再改）</span></label>' +
        '<select id="dcl-d-preset"><option value="">不用模板，从空白开始配置</option>' + opts + '</select></div>';
  }
  /* 条件编辑器 HTML（字段 / 运算符 / 值 + 且或切换 + 预览区） */
  function ruleEditorHtml(conds, join) {
    return '<div class="dcl-sec" style="margin:4px 0 0">' +
      '<div class="dcl-sec-hd"><span>判定条件（何种数据算冲突）</span>' +
        '<span class="hint">多条条件用「且 / 或」组合</span></div>' +
      '<div class="dcl-sec-bd">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:12.5px">' +
          '<span>条件之间</span>' +
          '<select data-cond-join style="width:auto;padding:4px 8px">' +
            '<option value="and"' + (join === 'and' ? ' selected' : '') + '>全部满足（且）</option>' +
            '<option value="or"' + (join === 'or' ? ' selected' : '') + '>满足任一（或）</option>' +
          '</select>' +
          '<span style="color:var(--muted);font-size:11.5px">命中即判为该类型冲突</span>' +
        '</div>' +
        '<div id="dcl-rule-conds">' + condRowsHtml(conds) + '</div>' +
        '<div style="margin-top:8px">' + btn('＋ 添加条件', 'x', 'btn-outline btn-sm').replace('data-dcl="x"', 'data-cond-add="1" type="button"') + '</div>' +
      '</div>' +
      '<div class="dcl-sec" id="dcl-rule-preview" style="border:0;border-top:1px solid var(--border);border-radius:0"></div>' +
    '</div>';
  }
  /* 单条条件行：字段 → 运算符 → 比较值 三级联动。
     运算符集合由字段类型决定（日期只比先后，枚举只比等值），
     比较值控件也按字段类型给出，避免出现「死亡日期 等于 存活」这类非法组合。 */
  function condRowsHtml(conds) {
    if (!conds.length) {
      return '<div style="font-size:12.5px;color:var(--muted);padding:6px 0">尚未设置判定条件</div>';
    }
    return conds.map(function (c, i) {
      c = fixCond(c);   /* 渲染前先修正，保证这一行是完整条件 */
      var f = fieldMeta(c.field) || RULE_FIELDS[0];
      var ftype = f.type;
      var fieldSel = '<select data-cond-field style="flex:0 0 168px">' + RULE_FIELDS.map(function (x) {
        return '<option value="' + x.key + '"' + (x.key === c.field ? ' selected' : '') + '>' + E(x.label) + '</option>';
      }).join('') + '</select>';
      var ops = opsOfField(c.field);
      var curOp = c.op;
      var opSel = '<select data-cond-op style="flex:0 0 130px">' + ops.map(function (o) {
        return '<option value="' + o.op + '"' + (o.op === curOp ? ' selected' : '') + '>' + E(o.label) + '</option>';
      }).join('') + '</select>';
      var om = opMeta(curOp);
      var needValue = om && om.kind !== 'none';
      var curVal = c.value;
      var valHtml;
      if (!needValue) {
        valHtml = '<span style="flex:1;color:var(--muted);font-size:12px">（不需要比较值）</span>';
      } else if (ftype === 'enum') {
        var opts = f.options || [];
        var sel = opts.indexOf(curVal) >= 0 ? curVal : '';
        valHtml = '<select data-cond-value style="flex:1">' +
          (sel ? '' : '<option value="" selected>（选择比较值）</option>') +
          opts.map(function (o) {
            return '<option value="' + E(o) + '"' + (o === sel ? ' selected' : '') + '>' + E(o) + '</option>';
          }).join('') + '</select>';
      } else if (ftype === 'date') {
        var dateFields = RULE_FIELDS.filter(function (x) { return x.type === 'date' && x.key !== c.field; });
        var isFieldRef = curVal.charAt(0) === '@' && dateFields.some(function (x) { return '@' + x.key === curVal; });
        var isDateLit = /^\d{4}-\d{2}-\d{2}$/.test(curVal);
        valHtml = '<span style="flex:1;display:flex;gap:6px">' +
          '<select data-cond-value style="flex:1">' +
            (!isFieldRef && !isDateLit ? '<option value="" selected>（选择比较对象）</option>' : '') +
            dateFields.map(function (x) {
              return '<option value="@' + x.key + '"' + (curVal === '@' + x.key ? ' selected' : '') + '>字段：' + E(x.label) + '</option>';
            }).join('') +
            (isDateLit ? '<option value="' + E(curVal) + '" selected>日期：' + E(curVal) + '</option>' : '') +
          '</select>' +
          '<input data-cond-date type="date" value="' + E(isDateLit ? curVal : '') + '" title="或选择固定日期" ' +
            'style="flex:0 0 150px;padding:4px 6px;font-size:12px;border:1px solid var(--border);border-radius:4px"></span>';
      } else {
        valHtml = '<input data-cond-value style="flex:1" value="' + E(curVal) + '" placeholder="比较值">';
      }
      var bad = !condValueOk({ field: c.field, op: curOp, value: curVal });
      var warn = bad && needValue
        ? '<span data-cond-warn="1" style="flex:0 0 auto;color:#8a2533;font-size:11.5px">该组合不成立</span>' : '';
      return '<div data-cond-row style="display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:12.5px' +
          (bad ? ';background:#fff5f5;border-radius:4px;padding:2px 4px' : '') + '">' +
        '<span style="flex:0 0 22px;color:var(--muted)">' + (i === 0 ? '当' : (i + 1) + '.') + '</span>' +
        fieldSel + opSel + valHtml + warn +
        '<button class="btn btn-link btn-xs" type="button" data-cond-del="' + i + '" style="flex:0 0 auto">删除</button>' +
      '</div>';
    }).join('');
  }

  /* ==================== 事件委托 ==================== */
  function onAction(act) {
    var parts = act.split(':'), cmd = parts[1];
    var p = currentPerm();

    if (cmd === 'view') {
      ST.view = parts[2]; ST.page = 1; refresh(); return;
    }
    if (cmd === 'reset') {
      ST.filters = { caseId: '', conflictType: '', handleStatus: '' };
      ST.page = 1; refresh(); return;
    }
    if (cmd === 'regtoggle') {
      var rk = decodeURIComponent(parts.slice(2).join(':'));
      ST.collapsed = ST.collapsed || {};
      if (ST.collapsed[rk]) delete ST.collapsed[rk];
      else ST.collapsed[rk] = 1;
      refresh();
      return;
    }
    if (cmd === 'areset') {
      ST.af = { org: '', region: '', cancer: '', year: '' };
      ST.page = 1; refresh();
      toast('已重置分析筛选条件');
      return;
    }
    if (cmd === 'handle') {
      if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
      openHandle(parts.slice(2).join(':'));
      return;
    }
    if (cmd === 'page') { ST.page = Number(parts[2]) || 1; refresh(); return; }
    if (cmd === 'report') { openReport(); return; }
    if (cmd === 'export') {
      if (parts[2] === 'list') exportList(); else exportReport();
      return;
    }
    if (cmd === 'saveStatus') { saveStatus(parts.slice(2).join(':')); return; }
    if (cmd === 'tab') { ST.tab = parts[2]; refresh(); return; }
    if (cmd === 'dictgroup') { ST.dictGroup = parts[2]; refresh(); return; }
    if (cmd === 'dict') {
      if (parts[2] === 'new') { openDictModal(''); return; }
      if (parts[2] === 'edit') { openDictModal(parts[3]); return; }
      if (parts[2] === 'del') {
        var items = DB.dict[ST.dictGroup] || [], it = null;
        items.forEach(function (x) { if (x.code === parts[3]) it = x; });
        if (!it) return;
        var used = DB.logs.filter(function (l) {
          return (ST.dictGroup === 'conflictTypes' && l.conflictType === it.name) ||
            (ST.dictGroup === 'handleStatuses' && l.handleStatus === it.name);
        }).length;
        confirmDo('删除字典项', it.name + (used ? '（已被 ' + used + ' 条日志引用，历史日志保留原值）' : '') +
          '。删除后不再作为筛选项与处置选项。', function () {
          DB.dict[ST.dictGroup] = items.filter(function (x) { return x.code !== it.code; });
          save(); refresh(); toast('字典项已删除');
        });
        return;
      }
    }
    if (cmd === 'copyapi') {
      var code = document.getElementById('dcl-api-code');
      if (code && navigator.clipboard) {
        navigator.clipboard.writeText(code.textContent).then(function () { toast('示例响应已复制'); },
          function () { toast('复制失败，请手动选择', 'error'); });
      }
      return;
    }
    if (cmd === 'todeath') {
      /* 携带死亡ID跳转到既有「死亡信息列表」；返回本页时模块内筛选与选中记录仍在 */
      var deathId = parts.slice(2).join(':');
      window.deathInfoState = window.deathInfoState || {};
      window.deathInfoState.view = 'list';
      window.deathInfoState.keyword = deathId;
      window.deathInfoState.reportCardId = '';
      if (typeof window.navigateTo === 'function') window.navigateTo('death-info');
      else if (typeof window.renderPage === 'function') window.renderPage('death-info');
      toast('已携带死亡ID ' + deathId + ' 打开死亡信息列表；从左侧菜单返回本页时筛选与选中记录保留');
      return;
    }
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-dcl]') : null;
    if (!el) return;
    var act = el.getAttribute('data-dcl') || '';
    if (act.indexOf('dcl:') !== 0) return;
    e.preventDefault();
    onAction(act);
  });
  var caseIdTimer = null;
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var f = el.getAttribute('data-dcl-filter');
    /* 分析页筛选（机构/地区/癌种/性别/年度/日期口径/类型/状态）——写入 ST.af，
       与工作台筛选（ST.filters）互不影响 */
    var af = el.getAttribute('data-dcl-afilter');
    if (af) {
      ST.af[af] = el.value;
      ST.page = 1;
      refresh();
      return;
    }
    if (f === 'conflictType' || f === 'handleStatus' || f === 'exportScope') {
      if (f === 'exportScope') ST.exportScope = el.value;
      else ST.filters[f] = el.value;
      ST.page = 1; refresh(); return;
    }
    if (f === 'role') {
      ST.role = el.value; refresh();
      toast('已切换为「' + el.value + '」，访问权限按矩阵即时生效');
      return;
    }
    var pm = el.getAttribute('data-dcl-perm');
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
    if (!el || !el.getAttribute || el.getAttribute('data-dcl-filter') !== 'caseId') return;
    clearTimeout(caseIdTimer);
    var v = el.value;
    caseIdTimer = setTimeout(function () {
      ST.filters.caseId = v; ST.page = 1; refresh();
      var again = document.querySelector('[data-dcl-filter="caseId"]');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    }, 320);
  });

  /* ==================== 菜单注入 + 路由接管 ==================== */
  function injectMenu() {
    if (typeof menuData === 'undefined' || !menuData) return;
    var g = null;
    for (var i = 0; i < menuData.length; i++) if (menuData[i] && menuData[i].id === 'death-management') { g = menuData[i]; break; }
    if (!g) return;
    if (!g.children) g.children = [];
    for (var j = 0; j < g.children.length; j++) if (g.children[j].id === PAGE) return;
    g.children.push({ id: PAGE, label: '一致性核验日志' });
  }
  injectMenu();

  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    var sid = String(id);
    if (sid === PAGE || sid.indexOf(PAGE + '|') === 0) {
      /* 深链 death-consistency|<deathId>：从死亡事件带参进入时自动定位该病例 */
      var tail = sid.slice(PAGE.length + 1);
      if (tail) {
        ST.filters.caseId = tail;
        ST.view = 'work'; ST.page = 1;
      }
      var box = document.getElementById('pageContainer');
      if (box) box.innerHTML = renderPage();
      injectCss();
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE);
      if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE);
      if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent');
      if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* 深链直达（#death-consistency 或 #death-consistency|<deathId>） */
  document.addEventListener('DOMContentLoaded', function () {
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) window.renderPage(h);
  });
  /* 同文档内改 hash（地址栏直达 / 跨模块带参跳转）也要能定位病例 */
  window.addEventListener('hashchange', function () {
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) window.renderPage(h);
  });

  /* 全局出口：供其它模块「从死亡事件带参进入核验日志」 */
  window.DCL = {
    pageId: PAGE,
    state: ST,
    db: function () { return DB; },
    render: renderPage,
    jump: function (deathId) {
      ST.filters.caseId = deathId || '';
      ST.view = 'work'; ST.page = 1;
      if (typeof window.navigateTo === 'function') window.navigateTo(PAGE + (deathId ? '|' + deathId : ''));
      else window.renderPage(PAGE);
    }
  };
})();

