/* ============================================================================
 * multi-source-recon-log.js — 质控管理 ▸ 多源数据对账日志
 *
 * 与「死亡—发病一致性核验日志」（death-consistency-log.js）同构实现：
 *   · 入口放在「质控管理」分组内，菜单由脚本幂等注入（同时写入 roleMenuTree）
 *   · 单页 3 视图，同路由、共享筛选/选中/下钻上下文，不新增隐藏页面：
 *       work     对账日志工作台   —— 病例定位、来源/状态/时间筛选、日志清单、清单导出、
 *                                   按病例汇总、更新冲突状态、单条处理报告
 *       analysis 冲突分析         —— 按「来源系统 → 字段类型」统计冲突发生率、范围汇总报告、
 *                                   结构化报表导出
 *       config   对账配置         —— 对账规则字典（来源系统 / 字段映射 / 冲突检测规则 / 冲突状态）、
 *                                   既有角色访问权限、只读 API 契约
 *
 * 需求覆盖（原需求无编号，按出现顺序 F01—F14，仅作追溯用）：
 *   F01 记录多源数据对账日志   上游采集/对账自动写入；字段含 对账ID / 病例ID / 来源系统类型 /
 *                              原始记录ID / 采集时间 / 字段映射关系 / 冲突检测结果 / 是否人工干预 / 操作人
 *   F02 查询某病例的对账记录   work：点列表里的「病例ID」即限定该病例，看它全部来源的对账日志
 * *                            （顶部显示限定态 + 一键查看全部）；搜索框也按 病例ID / 对账ID /
 *                              报告卡号 / 原始记录ID / 姓名 定位
 *   F03 按来源系统筛选日志     work 筛选条，选项取「来源系统」字典
 *   F04 按冲突状态筛选日志     work 筛选条（无冲突 / 存在冲突 / 已解决），选项取字典
 *   F05 按采集时间范围筛选     work 筛选条：常驻采集起 / 采集止日期框 + 快捷区间下拉
 *   F06 输出对账日志清单       work 工具栏「导出表格（CSV）」（当前结果 / 全部可访问日志），中文列名
 *   F07 统计冲突发生率         analysis 双维度：默认「地区 → 机构」（同参考页），可切
 *                              「错误原因 → 字段类型」（按命中的冲突检测规则归类）
 *   F08 导出文件               work「导出表格（CSV）」+ 统计弹窗「导出统计表」；
 *                              结构化 JSON 按钮已于 2026-11-27 下线（字段映射 apiItems 保留给接口契约）
 *   F09 更新冲突处理状态       行内「标记」弹窗：需 update 权限，选目标状态 + 必填处理原因，
 *                              处理人与处理时间由系统写入，每次追加一条处理记录
 *   F10 关联对账日志与病例     写入时按病例ID自动关联病例主记录；列表/统计/导出取主记录字段，
 *                              无手工关联按钮
 *   F11 设置对账日志权限       config ▸ 访问权限：5 个既有角色 × 5 项开关，改动即时生效
 *   F12 提供对账日志API接口    config ▸ API 接口：只读查询契约 + 「试运行」用本页数据真查一次
 *                              （原型无真实网关 / 路由 / 鉴权）
 *   F13 生成冲突处理报告       行内「报告」→ 单条 A4 报告；analysis「生成冲突处理报告」→
 *                              按当前筛选范围汇总（含处理人 / 时间 / 原因）
 *   F14 建立对账规则字典       config ▸ 对账规则字典：来源系统 / 字段映射关系 /
 *                              冲突检测规则（带可试算的判定条件）/ 冲突状态
 *
 * 边界与假设（如实标注，不宣称生产闭环）：
 *   · 全部数据为固定种子模拟数据（localStorage 持久化）；未对接省级/国家平台、
 *     机构端上报接口、随访与死因回流等真实渠道，未实现真实采集与对账网关。
 *   · API 仅提供契约文档与页面内「试运行」（用本页数据按契约返回），无真实路由、鉴权、限流实现。
 *   · 冲突检测规则只在原型内对「源值 vs 病例主记录值」试算，用于生成与演示冲突结果；
 *     真实对账由数据接入服务按同一套元数据执行。
 *   · 冲突发生率两种口径并存：「错误原因 → 字段类型」= 冲突条数 ÷ 命中规则的条数；
 *     「地区 → 机构」= 有冲突日志的病例数 ÷ 病例数（与参考页「已核验数 / 冲突数」一致）。
 *     已解决的冲突仍计入历史冲突，未解决单独列示。需业务确认以哪种为准。
 *   · 「处理原因」为 F13 报告所需但 F01 未点名的字段（假设）。
 *   · 对账事实字段（对账ID / 病例ID / 来源系统 / 原始记录ID / 采集时间 / 字段映射 /
 *     源值 / 主记录值 / 冲突检测结果 / 冲突检测规则）只读，由上游采集与对账结果写入；
 *     冲突状态 / 是否人工干预 / 操作人 / 处理时间 / 处理原因可经「处理」弹窗人工维护。
 * ========================================================================== */
(function () {
  'use strict';

  var E = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var PAGE = 'multi-source-recon';
  var LS_KEY = 'msrl-db-v3';   /* v2：病例池收窄为错卡池（QC_POOL，4 条警告/错误卡），与审核侧共用同一批病例；
                                  v3（2026-11-26）：来源系统字典从 HIS/EMR/LIS 等院内系统改为上报渠道
                                  （全面平台 / 手动上报 / 批量上传 / 随访上报 / 死因上报），旧库不兼容，直接重建 */
  var CURRENT_USER = '张明';            /* 模拟登录人：导出人 / 处理人留痕用 */

  /* ---------- 维度（沿用项目既有机构—地区归属，不新增业务对象） ---------- */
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
  function ymd(d) { var p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function shiftDay(base, days) {
    var d = new Date(String(base).replace(/-/g, '/'));
    if (isNaN(d.getTime())) return base;
    d.setDate(d.getDate() + days);
    return ymd(d);
  }
  function today() { return ymd(new Date()); }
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
  /* mime 为空 = CSV 表格（加 BOM 让 Excel 认出 UTF-8 中文）；
     JSON 结构化文件不能带 BOM，部分解析器会当成非法字符。 */
  function download(filename, content, mime) {
    var blob = new Blob([mime ? content : '\uFEFF' + content], { type: mime || 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ==================== 冲突检测规则引擎 ====================
     冲突检测规则不是标签：每条规则挂一组判定条件（字段 / 运算符 / 值），
     多条用「且 / 或」组合。对账样本 = 一次「来源字段值 vs 病例主记录值」比对，
     字段取源值、主记录值、字段类型、来源系统与病例主记录信息。
     核验时用同一套条件求值，命中即判为该规则冲突。值可写 @字段名 表示字段间比较。 */
  /* valueField: 值型字段——存的是被对账的真实数据值，可互为比较对象（来源值 vs 主记录值）。
     其余字段是对账的元信息（字段类型 / 来源系统 / 机构 …），只能比字面量：
     让它们引用 `@caseValue` 会构成「字段类型 ≠ 病例主记录值」这种恒真假条件，
     把全部记录都判成冲突。日期字段另行处理（日期之间可互比先后）。 */
  var RULE_FIELDS = [
    { key: 'srcValue', label: '来源字段值', type: 'text', valueField: true },
    { key: 'caseValue', label: '病例主记录值', type: 'text', valueField: true },
    { key: 'fieldType', label: '字段类型', type: 'text' },
    { key: 'sourceType', label: '来源系统', type: 'text' },
    { key: 'cancer', label: '癌种', type: 'text' },
    { key: 'org', label: '机构', type: 'text' },
    { key: 'region', label: '地区', type: 'text' },
    { key: 'gender', label: '性别', type: 'enum', options: ['男', '女'] },
    { key: 'diagnosisDate', label: '确诊日期', type: 'date' },
    /* 采集时间也是日期：与确诊日期互为比较对象，日期比较才有可选项（只有一个日期字段时
       「早于 / 晚于」的比较对象下拉会是空的，日期条件实际配不出来）。 */
    { key: 'collectDate', label: '采集时间（日期部分）', type: 'date' }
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
  /* 预置规则模板：新增冲突检测规则时一键填入，避免每次从零配条件。
     取多源对账最常见的四类冲突形态。 */
  var RULE_PRESETS = [
    {
      name: '值不一致',
      desc: '来源字段值与病例主记录值不一致（归一化后仍不同）',
      join: 'and',
      conditions: [
        { field: 'srcValue', op: 'hasValue', value: '' },
        { field: 'srcValue', op: 'ne', value: '@caseValue' }
      ]
    },
    {
      name: '源端缺失',
      desc: '来源系统该字段为空，病例主记录有值',
      join: 'and',
      conditions: [
        { field: 'srcValue', op: 'empty', value: '' },
        { field: 'caseValue', op: 'hasValue', value: '' }
      ]
    },
    {
      name: '关键标识跨源冲突',
      desc: '身份证号属于主索引关键标识，任何不一致都必须人工核实',
      join: 'and',
      conditions: [
        { field: 'fieldType', op: 'eq', value: '身份证号' },
        { field: 'srcValue', op: 'ne', value: '@caseValue' }
      ]
    },
    {
      name: '采集滞后于确诊',
      desc: '示例：采集时间晚于确诊日期一年以上（可按业务调整）',
      join: 'and',
      conditions: [
        { field: 'collectDate', op: 'gt', value: '@diagnosisDate' },
        { field: 'srcValue', op: 'empty', value: '' }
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
     这是「日期 等于 存活」这类非法组合的根防线。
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
     · 比较值缺失或不合法 → 按字段类型给出默认值（枚举首项、日期取另一个日期字段）
     换字段时旧比较值绝不能残留：枚举的「男」不能带到文本字段，`@caseValue` 这类字段引用
     也不能留在「字段类型」这种只能比字面量的字段上（否则规则会变成「字段类型 ≠ 病例主记录值」
     这种恒真的假条件，把全部记录都判成冲突）。 */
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
    var isRef = out.value.charAt(0) === '@';
    if (f && f.type === 'enum') {
      var opts = f.options || [];
      if (opts.indexOf(out.value) < 0) out.value = opts[0] || '';
      return out;
    }
    if (f && f.type === 'date') {
      var v = out.value;
      var vf = isRef ? fieldMeta(v.slice(1)) : null;
      var okRef = !!vf && vf.type === 'date' && vf.key !== out.field;
      var okLit = /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (!okRef && !okLit) {
        var others = RULE_FIELDS.filter(function (x) { return x.type === 'date' && x.key !== out.field; });
        out.value = others.length ? '@' + others[0].key : '';
      }
      return out;
    }
    /* 文本 / 其他字段：字段引用只在两个「值型字段」之间有意义（来源值 ↔ 主记录值）。
       引用目标不是值型字段、或引用了自己 → 清空，等用户重新填。 */
    if (isRef) {
      var tf = fieldMeta(out.value.slice(1));
      if (!tf || !tf.valueField || !(f && f.valueField) || tf.key === out.field) out.value = '';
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
    }
    /* 字段引用必须指向另一个值型字段：`@caseValue` 挂在「字段类型」上属非法组合 */
    if (v.charAt(0) === '@') {
      var tf = fieldMeta(v.slice(1));
      return !!tf && !!tf.valueField && !!f.valueField && tf.key !== cond.field;
    }
    return true;
  }
  function condValue(cond, s) {
    var v = cond.value;
    if (typeof v === 'string' && v.charAt(0) === '@') return s[v.slice(1)] == null ? '' : s[v.slice(1)];
    return v == null ? '' : v;
  }
  function evalCond(cond, s) {
    var left = s[cond.field];
    left = left == null ? '' : String(left);
    var op = cond.op;
    if (op === 'hasValue') return left.trim() !== '';
    if (op === 'empty') return left.trim() === '';
    var right = String(condValue(cond, s));
    if (op === 'eq') return left === right;
    if (op === 'ne') return left !== right;
    if (op === 'contains') return left.indexOf(right) >= 0;
    if (op === 'lt' || op === 'gt') {
      if (!left || !right) return false;
      return op === 'lt' ? left < right : left > right;
    }
    return false;
  }
  function evalRule(rule, s) {
    var conds = (rule && rule.conditions) || [];
    if (!conds.length) return false;
    var results = conds.map(function (c) { return evalCond(c, s); });
    return rule.join === 'or' ? results.some(Boolean) : results.every(Boolean);
  }
  function ruleText(rule) {
    var conds = (rule && rule.conditions) || [];
    if (!conds.length) return '未设置判定条件';
    var joiner = rule.join === 'or' ? ' 或 ' : ' 且 ';
    return conds.map(function (c) {
      var f = fieldMeta(c.field), o = opMeta(c.op);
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
  /* 某规则按「当前条件」在样本上的命中数（字典列表展示用）。
     不能拿 l.conflictRule 计数：那是落库时的历史判定，条件改过以后不再反映当前规则；
     无条件的规则返回 -1。 */
  function ruleHits(rule, base) {
    if (!rule.conditions || !rule.conditions.length) return -1;
    return base.filter(function (l) {
      var j = joined(l);
      return evalRule(rule, logSample(l, j));
    }).length;
  }
  /* 一条日志的规则判定样本（试算 / 命中统计共用同一形状，避免两处口径漂移） */
  function logSample(l, j) {
    j = j || joined(l);
    return {
      srcValue: l.srcValue, caseValue: l.caseValue, fieldType: l.fieldType, sourceType: l.sourceType,
      cancer: j.cancer, org: j.org, region: j.region, gender: j.gender,
      diagnosisDate: j.diagnosisDate, collectDate: String(l.collectTime || '').slice(0, 10)
    };
  }

  /* ==================== 演示数据（确定性种子，刷新不乱跳） ==================== */
  function seedDict() {
    return {
      /* 来源系统 = **上报渠道**（与宿主「上报数据管理」的 sourceType 同一套口径：
         手工登记 / 批量导入 / 死因上传 / 门诊 / 住院），不是 HIS、EMR 这类院内业务系统。
         对账问的是「这张卡从哪条渠道进来的、哪个渠道的值跟主记录对不上」，
         所以渠道口径才对得上业务；各渠道负责比对的字段见 SRC_FIELDS。 */
      sourceTypes: [
        { code: 'ST01', name: '全面平台', desc: '省级/国家肿瘤登记平台对接下发；字段最全，是主记录的主要来源' },
        { code: 'ST02', name: '手动上报', desc: '机构端逐条手工填写上报；人口学与诊断字段以录入值为准' },
        { code: 'ST03', name: '批量上传', desc: 'Excel 批量导入（批量登记 / 病案首页）；整批字段一次进入' },
        { code: 'ST04', name: '随访上报', desc: '随访结局系统回流；提供最后接触状态与死亡日期' },
        { code: 'ST05', name: '死因上报', desc: '死因监测数据回流；提供死亡日期与根本死因' }
      ],
      mappings: [
        { code: 'FM01', name: '病案号', srcField: 'ZYH', stdField: 'inpatientNo', desc: '住院号映射为病例病案号，去除前缀空格后比对' },
        { code: 'FM02', name: '姓名', srcField: 'XM', stdField: 'name', desc: '患者姓名，去除首尾与中间空格后比对' },
        { code: 'FM03', name: '性别', srcField: 'XB', stdField: 'gender', desc: '性别代码 1/2 归一为 男/女 后比对' },
        { code: 'FM04', name: '出生日期', srcField: 'CSRQ', stdField: 'birth', desc: '统一为 YYYY-MM-DD；8 位数字自动补分隔符' },
        { code: 'FM05', name: '身份证号', srcField: 'SFZH', stdField: 'idNo', desc: '含 X 的校验位统一大写后比对' },
        { code: 'FM06', name: '诊断名称', srcField: 'ZDMC', stdField: 'diagnosis', desc: '诊断名称按标准词表归一后比对' },
        { code: 'FM07', name: 'ICD10编码', srcField: 'ICD10', stdField: 'icd10', desc: 'ICD-10 四位/三位码统一为三位点分格式' },
        { code: 'FM08', name: '病理类型', srcField: 'BLX', stdField: 'pathology', desc: '病理类型取病理报告结论，映射至形态学名称' },
        { code: 'FM09', name: '确诊日期', srcField: 'QZRQ', stdField: 'diagnosisDate', desc: '确诊日期取首次诊断日期，统一为 YYYY-MM-DD' },
        { code: 'FM10', name: '死亡日期', srcField: 'SWRQ', stdField: 'deathDate', desc: '死亡日期取死亡证明书登记日期' },
        { code: 'FM11', name: '联系电话', srcField: 'LXDH', stdField: 'phone', desc: '去除分隔符，保留 11 位手机号' },
        { code: 'FM12', name: '户籍地址', srcField: 'HJDZ', stdField: 'address', desc: '地址按省/市/区/街道四级拆解后比对' }
      ],
      rules: [
        {
          code: 'RC01', name: '关键标识跨源冲突',
          desc: '身份证号是主索引关键标识，任何不一致（含源端为空）都必须人工核实',
          join: 'and',
          conditions: [
            { field: 'fieldType', op: 'eq', value: '身份证号' },
            { field: 'srcValue', op: 'ne', value: '@caseValue' }
          ]
        },
        {
          code: 'RC02', name: '源端缺失',
          desc: '来源系统该字段为空，病例主记录有值',
          join: 'and',
          conditions: [
            { field: 'srcValue', op: 'empty', value: '' },
            { field: 'caseValue', op: 'hasValue', value: '' }
          ]
        },
        {
          code: 'RC03', name: '值不一致',
          desc: '来源字段值与病例主记录值不一致（归一化后仍不同）',
          join: 'and',
          conditions: [
            { field: 'srcValue', op: 'hasValue', value: '' },
            { field: 'srcValue', op: 'ne', value: '@caseValue' }
          ]
        }
      ],
      statuses: [
        { code: 'CS01', name: '无冲突', desc: '来源字段值与病例主记录一致，无需处理' },
        { code: 'CS02', name: '存在冲突', desc: '检测到值不一致或源端缺失，尚未人工核实' },
        { code: 'CS03', name: '已解决', desc: '已完成人工核实并登记处理结果，冲突消除' }
      ]
    };
  }
  /* 权限模型只有「操作权限」5 项，不含数据可见范围：
     原型无真实登录态，角色与机构不是一对一，无法可靠按机构/本人过滤；
     需求 F11 也只要求"配置不同角色对对账日志的访问权限"（操作层），不涉及数据范围。 */
  function seedPerms() {
    return [
      { role: '系统管理员', view: true, export: true, update: true, resolve: true, config: true },
      { role: '数据质量管理岗', view: true, export: true, update: true, resolve: true, config: false },
      { role: '疾控审核员', view: true, export: true, update: true, resolve: false, config: false },
      { role: '报告卡录入员', view: true, export: false, update: false, resolve: false, config: false },
      { role: '上级平台（只读）', view: true, export: true, update: false, resolve: false, config: false }
    ];
  }
  /* 常用处理原因（种子与「处理」弹窗共用） */
  var REASONS = [
    '已与来源系统核对原始记录，确认以病例主记录为准',
    '来源值录入错误，已在来源系统更正后重新采集',
    '两个来源含义不同（门诊号 / 住院号），已补充映射规则',
    '与报告卡录入员核实，确认为同名同姓误匹配，已解除关联',
    '跨院就诊导致的病案号差异，已按主索引合并',
    '确诊日期差异在容差范围内，标记为可接受差异'
  ];
  /* 字段类型 → 病例主记录字段（用于生成「来源值 vs 主记录值」样本） */
  var FIELD_CASE_KEY = {
    '病案号': 'inpatientNo', '姓名': 'name', '性别': 'gender', '出生日期': 'birth',
    '身份证号': 'idNo', '诊断名称': 'diagnosis', 'ICD10编码': 'icd10', '病理类型': 'pathology',
    '确诊日期': 'diagnosisDate', '死亡日期': 'deathDate', '联系电话': 'phone', '户籍地址': 'address'
  };
  /* 字段映射关系文本：来源系统.源字段 → 标准字段。
     种子阶段 DB 尚未赋值，必须显式传入字典（dictArg），页面运行时才回落到 DB.dict。 */
  function mappingText(sourceType, fieldType, dictArg) {
    var list = (dictArg || DB.dict).mappings || [], m = null;
    for (var i = 0; i < list.length; i++) if (list[i].name === fieldType) { m = list[i]; break; }
    if (!m || !m.srcField) return sourceType + '.? → ?';
    return sourceType + '.' + m.srcField + ' → ' + m.stdField;
  }
  /* 差异源值生成：种子与「模拟上游采集对账」共用同一套形态，
     避免同一字段在两处出现不同的「假差异」写法。 */
  function diffValue(fieldType, caseValue, r, cancer) {
    var paths = {
      '肺': ['腺癌', '鳞状细胞癌', '小细胞癌'], '胃': ['腺癌', '印戒细胞癌'],
      '结直肠': ['腺癌', '黏液腺癌'], '乳腺': ['浸润性导管癌', '小叶癌'],
      '肝': ['肝细胞癌', '胆管细胞癌'], '食管': ['鳞状细胞癌', '腺癌'],
      '甲状腺': ['乳头状癌', '滤泡状癌']
    };
    var cv = caseValue == null ? '' : String(caseValue);
    if (fieldType === '性别') return cv === '男' ? '女' : '男';
    if (fieldType === '出生日期' || fieldType === '确诊日期' || fieldType === '死亡日期') {
      if (!cv) return shiftDay('2026-06-01', -Math.floor(r() * 200));
      return shiftDay(cv, (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 20)));
    }
    if (fieldType === '姓名') return cv ? cv.charAt(0) + (r() < 0.6 ? '晓' : '小') + cv.slice(-1) : '无名';
    if (fieldType === '诊断名称') return cv.replace('恶性肿瘤', '癌');
    if (fieldType === '病理类型') return pick(r, paths[cancer] || ['腺癌', '鳞状细胞癌']);
    if (fieldType === 'ICD10编码') return cv.slice(0, 1) + pad(Math.floor(r() * 90) + 10, 2) + (r() < 0.5 ? '.9' : '');
    if (fieldType === '病案号') return cv.replace(/^ZY/, r() < 0.5 ? 'ZY0' : 'ZY9');
    /* 身份证末位（校验位）差异是主索引最典型的跨源冲突形态 */
    if (fieldType === '身份证号') return cv.slice(0, -1) + (cv.slice(-1) === 'X' ? '8' : 'X');
    if (fieldType === '联系电话') return cv.slice(0, -1) + (r() < 0.5 ? '0' : '9');
    if (fieldType === '户籍地址') {
      /* 主记录地址常以「/」结尾（省/市/区/ 后没有门牌），拼门牌前先去掉尾斜杠，
         否则会生成「东湖区//街道90号」这种双斜杠，报错信息里一眼就是脏数据 */
      var base = cv.replace(/\/+$/, '');
      if (!base) return cv;
      return /\/街道\d+号$/.test(base) ? base.replace(/\/街道\d+号$/, '/街道' + (Math.floor(r() * 90) + 10) + '号') : base + '/街道' + (Math.floor(r() * 90) + 10) + '号';
    }
    return cv.slice(0, -1);
  }
  /* 来源渠道 → 原始记录ID 前缀 */
  var SRC_PREFIX = {
    '全面平台': 'PT', '手动上报': 'SD', '批量上传': 'PL',
    '随访上报': 'SF', '死因上报': 'SW'
  };
  function prefixOf(st) { return SRC_PREFIX[st] || 'SRC'; }

  /* ==================== 对账池的病例来源 ====================
     对账日志不是凭空造的：它的病例池 = **错卡池**（qc-badcard-pool.js 的 QC_POOL.badCards()，
     即报告卡列表里状态为「警告 / 错误」的病例）。只有数据有问题的病例才需要多源对账，
     干净的病例不进池子——审核记录审的也是这同一批错卡。
     QC_POOL 优先读宿主报告卡列表（window.reportCardListData，渲染过「报告卡列表」后即存在），
     未渲染时用其内置的同源镜像兜底，保证任何时候进本页都是同一批异常病例。 */
  function abnormalPatients() {
    return window.QC_POOL ? window.QC_POOL.badCards() : [];
  }

  function buildSeed() {
    var r = rngOf(20261124);
    var SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑'.split('');
    var GIVEN_M = ['建国', '志强', '海涛', '文斌', '小明', '家豪', '国强', '振华', '伟东', '永强'];
    var GIVEN_F = ['秀英', '丽华', '桂兰', '淑珍', '小燕', '雪梅', '春花', '雅婷', '慧敏', '红梅'];
    var HANDLERS = ['张明', '李静', '王海燕', '陈志强'];
    var dict = seedDict();
    /* 病例池 = 患者列表（报告卡列表）中状态为「警告 / 错误」的病例，不再随机造 45 个病人 */
    var cases = abnormalPatients();
    var DIAG = { '肺': '肺恶性肿瘤', '胃': '胃恶性肿瘤', '结直肠': '结直肠恶性肿瘤', '乳腺': '乳腺恶性肿瘤', '肝': '肝恶性肿瘤', '食管': '食管恶性肿瘤', '甲状腺': '甲状腺恶性肿瘤' };
    var PATH = { '肺': ['腺癌', '鳞状细胞癌', '小细胞癌'], '胃': ['腺癌', '印戒细胞癌'], '结直肠': ['腺癌', '黏液腺癌'], '乳腺': ['浸润性导管癌', '小叶癌'], '肝': ['肝细胞癌', '胆管细胞癌'], '食管': ['鳞状细胞癌', '腺癌'], '甲状腺': ['乳头状癌', '滤泡状癌'] };
    cases.forEach(function (c) {
      /* 诊断名与病理残缺时按癌种补齐；已有的（报告卡带过来的）保留原值 */
      if (!c.diagnosis) c.diagnosis = DIAG[c.cancer] || (c.cancer + '恶性肿瘤');
      if (!c.pathology) c.pathology = pick(r, PATH[c.cancer] || ['腺癌']);
    });
    /* 字段候选：不同上报渠道带来的字段不同（贴近真实）：
       全面平台是主数据来源、字段最全；手动上报只有录入的表单字段；
       批量上传走 Excel 模板（病案号/诊断/ICD 等结构化列）；
       随访、死因渠道只回流末次接触与死亡相关信息。 */
    var SRC_FIELDS = {
      '全面平台': ['病案号', '姓名', '性别', '出生日期', '身份证号', '诊断名称', 'ICD10编码', '确诊日期', '联系电话', '户籍地址'],
      '手动上报': ['姓名', '性别', '出生日期', '身份证号', '联系电话', '户籍地址'],
      '批量上传': ['病案号', '姓名', '诊断名称', 'ICD10编码', '确诊日期'],
      '随访上报': ['联系电话', '死亡日期', '户籍地址'],
      '死因上报': ['死亡日期', '身份证号', '姓名', '户籍地址']
    };
    var sources = dict.sourceTypes.map(function (s) { return s.name; });

    var logs = [], seq = 0;
    function makeSample(c, sourceType, fieldType, srcValue, collectDate) {
      var key = FIELD_CASE_KEY[fieldType];
      var s = { srcValue: srcValue, caseValue: c[key] == null ? '' : c[key] };
      s.fieldType = fieldType; s.sourceType = sourceType;
      s.cancer = c.cancer; s.org = c.org; s.region = c.region;
      s.gender = c.gender; s.diagnosisDate = c.diagnosisDate;
      s.collectDate = collectDate || '';   /* 采集时间（日期部分），供日期类判定条件使用 */
      return s;
    }
    function conflictOf(sample) {
      var hits = dict.rules.filter(function (t) { return evalRule(t, sample); });
      return hits;
    }
    cases.forEach(function (c, ci) {
      /* 每个病例都要覆盖**全部来源系统**（对账本来就是逐来源核对），
         每个来源取其负责字段中该病例有值的 1—2 个。
         池子只放异常病例（数量少），若再随机挑来源，会出现「筛某个来源一条都没有」的假空态。 */
      sources.forEach(function (st) {
        var fields = (SRC_FIELDS[st] || []).slice();
        /* 该病例没有的字段跳过（如没死亡日期就不同死因上报渠道核对死亡日期） */
        fields = fields.filter(function (ft) {
          var key = FIELD_CASE_KEY[ft];
          return key && String(c[key] == null ? '' : c[key]).length > 0;
        });
        if (!fields.length) return;
        var nField = Math.min(fields.length, 1 + Math.floor(r() * 2));
        for (var f = 0; f < nField && fields.length; f++) {
          var idx = Math.floor(r() * fields.length);
          var fieldType = fields.splice(idx, 1)[0];
          var key = FIELD_CASE_KEY[fieldType];
          var caseValue = c[key] == null ? '' : c[key];
          /* 源值：多数与主记录一致；约 22% 制造差异；约 6% 源端缺失。
             差异形态由 diffValue 统一生成（同音字 / 日期偏移 / 校验位不同），
             与「模拟上游采集对账」共用同一套写法，便于人工一眼看出是哪类冲突。 */
          /* 源值生成：池子里全是**患者列表判为警告/错误的病例**，所以冲突是常态而不是少数：
             ~45% 来源值与主记录不一致，~10% 源端缺失，其余一致。
             （若按普通人群的 22% 生成，会出现「一池异常病历却几乎查不出冲突」的矛盾观感。） */
          var roll = r(), srcValue = caseValue;
          if (roll < 0.45) {
            srcValue = diffValue(fieldType, caseValue, r, c.cancer);
          } else if (roll < 0.55) {
            srcValue = '';
          }
          /* 采集时间先确定：它既是日志字段，也是日期类判定条件的可比对象 */
          var collectAt = new Date(new Date().getTime() - Math.floor(r() * 110) * 86400000 - Math.floor(r() * 82800) * 1000);
          var sample = makeSample(c, st, fieldType, srcValue, ymd(collectAt));
          var hits = conflictOf(sample);
          var statusName, operator = '—', handleTime = '', handleReason = '', history = [], manual = false;
          if (hits.length) {
            if (r() < 0.38) {
              statusName = '已解决';
              manual = true;
              operator = pick(r, HANDLERS);
              handleTime = stampOf(new Date(new Date().getTime() - Math.floor(r() * 25) * 86400000));
              handleReason = pick(r, REASONS);
              history = [{ conflictStatus: '存在冲突', operator: pick(r, HANDLERS), handleTime: handleTime, handleReason: '已受理，待来源系统回函' }];
              history.push({ conflictStatus: '已解决', operator: operator, handleTime: handleTime, handleReason: handleReason });
            } else {
              statusName = '存在冲突';
            }
          } else {
            statusName = '无冲突';
          }
          seq++;
          logs.push({
            reconId: 'DZ2026' + pad(seq, 5),
            caseId: c.caseId,                                  /* F10：写入时自动关联病例主记录 */
            sourceType: st,
            sourceRecordId: prefixOf(st) + '-' + String(ymd(collectAt)).replace(/-/g, '') + '-' + pad(Math.floor(r() * 9000) + 1000, 4),
            collectTime: stampOf(collectAt),
            fieldType: fieldType,
            fieldMapping: mappingText(st, fieldType, dict),
            srcValue: srcValue,
            caseValue: caseValue,
            conflictDetail: hits.length
              ? hits[0].name + '：' + (String(srcValue).trim() === '' ? '来源值为空，主记录为「' + caseValue + '」' : '来源值「' + srcValue + '」≠ 主记录「' + caseValue + '」')
              : '一致',
            conflictRule: hits.length ? hits[0].name : '',
            conflictStatus: statusName,
            manual: manual,
            operator: operator,
            handleTime: handleTime,
            handleReason: handleReason,
            history: history
          });
        }
      });
    });
    return { cases: cases, logs: logs, dict: dict, perms: seedPerms() };
  }
  function loadDb() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.cases && d.cases.length && d.logs && d.dict && d.perms) {
          var seed = seedDict();
          if (!d.dict.sourceTypes) d.dict.sourceTypes = seed.sourceTypes;
          if (!d.dict.mappings) d.dict.mappings = seed.mappings;
          if (!d.dict.rules) d.dict.rules = seed.rules;
          if (!d.dict.statuses) d.dict.statuses = seed.statuses;
          /* 冲突检测规则迁移：旧库规则只有编码/名称/说明时，按名称补回内置标准条件；
             自定义规则留空（列表显示「未设置判定条件」），由用户自行补条件 */
          d.dict.rules.forEach(function (t) {
            if (t.conditions && t.conditions.length) return;
            var s = null;
            seed.rules.forEach(function (x) { if (x.name === t.name) s = x; });
            if (s) { t.join = s.join; t.conditions = JSON.parse(JSON.stringify(s.conditions)); }
            else { t.join = 'and'; t.conditions = []; }
          });
          /* 字段映射迁移：缺 srcField / stdField 的旧项留空，不猜业务含义 */
          d.dict.mappings.forEach(function (m) {
            if (m.srcField === undefined) m.srcField = '';
            if (m.stdField === undefined) m.stdField = '';
          });
          /* F09 迁移：旧库无 update 权限列与处理历史，按种子补默认值，不改已有日志内容 */
          var sp = seedPerms();
          d.perms.forEach(function (p) {
            if (p.update === undefined) {
              var s2 = null;
              sp.forEach(function (x) { if (x.role === p.role) s2 = x; });
              p.update = s2 ? s2.update : false;
            }
            /* 清掉旧库里的 scope：该字段从未参与查询过滤，留着会让人误以为有数据范围控制 */
            if (p.scope !== undefined) delete p.scope;
          });
          d.logs.forEach(function (l) {
            if (!l.history) l.history = [];
            if (l.manual === undefined) l.manual = !!(l.operator && l.operator !== '—');
            if (l.conflictRule === undefined) l.conflictRule = '';
            if (l.srcValue === undefined) l.srcValue = '';
            if (l.caseValue === undefined) l.caseValue = '';
            if (l.fieldType === undefined) l.fieldType = '';
            /* 地址类源值清洗：旧版 diffValue 在主记录地址以「/」结尾时会拼出「//街道90号」，
               已落库的库不会因代码修复自动变好，这里把连续斜杠归一（只影响展示与导出，语义不变） */
            if (l.srcValue && String(l.srcValue).indexOf('//') >= 0) l.srcValue = String(l.srcValue).replace(/\/{2,}/g, '/');
          });
          /* 错卡池保险：剔除不在 QC_POOL 错卡集合内的病例及其对账日志
             （v2 换库后正常不会命中；防的是将来 QC_POOL 变化时出现半新半旧的库） */
          if (window.QC_POOL) {
            var badIds = window.QC_POOL.badCaseIds();
            d.cases = d.cases.filter(function (c) { return badIds[c.caseId]; });
            d.logs = d.logs.filter(function (l) { return badIds[l.caseId]; });
            if (!d.cases.length || !d.logs.length) return buildSeed();
            /* 增量补齐（2026-12-21）：错卡池新增病例时，旧库不重建，只为新病例补生成对账日志，
               已有病例的日志与人工处理结果原样保留；新对账ID顺延在旧库最大序号之后。 */
            var haveCase = {};
            d.cases.forEach(function (c) { haveCase[c.caseId] = 1; });
            var missing = window.QC_POOL.badCards().filter(function (c) { return badIds[c.caseId] && !haveCase[c.caseId]; });
            if (missing.length) {
              var full = buildSeed(), missIds = {};
              missing.forEach(function (c) { missIds[c.caseId] = 1; });
              full.cases.forEach(function (c) { if (missIds[c.caseId]) d.cases.push(c); });
              var maxSeq = 0;
              d.logs.forEach(function (l) {
                var mm = /^DZ2026(\d+)$/.exec(l.reconId || '');
                if (mm && parseInt(mm[1], 10) > maxSeq) maxSeq = parseInt(mm[1], 10);
              });
              full.logs.forEach(function (l) {
                if (!missIds[l.caseId]) return;
                maxSeq++; l.reconId = 'DZ2026' + pad(maxSeq, 5); d.logs.push(l);
              });
              try { localStorage.setItem(LS_KEY, JSON.stringify(d)); } catch (e) { /* 配额不足时仅在内存展示，下次 save 落盘 */ }
            }
          }
          return d;
        }
      }
    } catch (e) { /* 损坏则重建 */ }
    return buildSeed();
  }
  /* 对账日志只保留「在途 + 最近处理完」的记录，防止无上限增长撑爆配额 */
  function trimLogs(list, cap) {
    var live = [], done = [];
    (list || []).forEach(function (l) {
      var st = String((l && l.conflictStatus) || '');
      /* 「存在冲突」是在途状态，永远保留；只有已解决/无冲突的日志才按条数裁剪 */
      if (st === '存在冲突' || st.indexOf('待') === 0) live.push(l); else done.push(l);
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
    exportScope: 'current',       /* 兼容旧库字段：导出范围筛选已下线（2026-11-27），清单固定导出当前查询结果 */
    filters: { caseId: '', sourceType: '', conflictType: '', conflictStatus: '',
      /* auditStatus：按「审核状态」列筛选（待定 / 驳回 / 通过），口径与列表同一函数派生 */
      auditStatus: '',
      /* timeDim：时间维度——collect = 按采集时间（默认）、audit = 按审核时间 */
      timeDim: 'collect', collectStart: '', collectEnd: '' },
    /* 分析页独立筛选：机构 / 地区 / 癌种 / 采集年度（与参考页一致），
       dim 是统计维度切换：org = 地区 → 机构（默认，同参考页）、
       rule = 错误原因 → 字段类型（按命中的冲突检测规则归类） */
    af: { dim: 'org', org: '', region: '', cancer: '', year: '' },
    collapsed: {}                 /* 分析表里被收起的分组（默认全部展开） */
  };
  /* 每页 20 条（2026-12-04：原 10 条只覆盖 3 张错卡，第 4 张卡的操作列状态被挤到第 2 页，
     列表里看不全「审核 / 审核中 / 已核实」三态；错卡池只有 4 张卡、31 条日志，20 条一页刚好铺满）。 */
  var PER = 20;

  /* ==================== 查询与统计 ==================== */
  function caseOf(id) {
    for (var i = 0; i < DB.cases.length; i++) if (DB.cases[i].caseId === id) return DB.cases[i];
    return null;
  }
  function logOf(id) {
    for (var i = 0; i < DB.logs.length; i++) if (DB.logs[i].reconId === id) return DB.logs[i];
    return null;
  }
  function dictNames(key) { return (DB.dict[key] || []).map(function (x) { return x.name; }); }
  /* 合并进「登记质控」后，权限矩阵由外壳统一持有（window.__QC_PERMS__）：
     两个渲染器读同一份，避免「审核页能改、对账页不能改」。外壳不在时退回本模块副本。 */
  function permOf(role) {
    var shared = window.__QC_PERMS__;
    var list = (shared && shared.length) ? shared : DB.perms;
    for (var i = 0; i < list.length; i++) if (list[i].role === role) return list[i];
    return { role: role, view: false, export: false, update: false, resolve: false, config: false };
  }
  function currentPerm() { return permOf(ST.role); }
  /* 日志 + 自动关联的病例主记录上下文（不新增对象，只补齐展示 / 统计维度字段） */
  function joined(l) {
    var o = {}, k, c = caseOf(l.caseId) || {};
    for (k in l) if (Object.prototype.hasOwnProperty.call(l, k)) o[k] = l[k];
    o.name = c.name || '—'; o.reportCardId = c.reportCardId || '—';
    o.org = c.org || '—'; o.region = c.region || '—'; o.cancer = c.cancer || '—';
    o.gender = c.gender || '—'; o.diagnosis = c.diagnosis || '—'; o.diagnosisDate = c.diagnosisDate || '—';
    return o;
  }
  /* 时间维度取值：按采集时间取日志自身的 collectTime；
     按审核时间取该病例最新一条审核记录的 auditTime（审核记录模块未加载时视为无审核时间，
     这类行在「按审核时间」筛选下不出现——不能拿采集时间冒充审核时间）。 */
  function timeValueOf(l, dim) {
    if (dim === 'audit') {
      try {
        if (window.RQC_API && window.RQC_API.latestAuditTimeOf) {
          return String(window.RQC_API.latestAuditTimeOf(l.caseId) || '');
        }
      } catch (e) { /* 审核模块未加载 */ }
      return '';
    }
    return String(l.collectTime || '');
  }
  function inCollectRange(l) {
    var f = ST.filters, d = timeValueOf(l, f.timeDim || 'collect').slice(0, 10);
    if (f.collectStart && d && d < f.collectStart) return false;
    if (f.collectEnd && d && d > f.collectEnd) return false;
    /* 选了时间区间但该行在所选维度上没有时间（如按审核时间、但这条卡还没审过）→ 排除 */
    if (!d && (f.collectStart || f.collectEnd)) return false;
    return true;
  }
  /* 关键词是否命中该条日志（病例ID / 对账ID / 报告卡号 / 原始记录ID / 姓名 / 报告机构 / 审核人） */
  function kwMatchesLog(l, c, kw) {
    var hay = [
      l.caseId, l.reconId, l.sourceRecordId,
      c.reportCardId || '', c.name || '', c.org || ''
    ];
    for (var i = 0; i < hay.length; i++) {
      if (String(hay[i] == null ? '' : hay[i]).toLowerCase().indexOf(kw) >= 0) return true;
    }
    /* 审核人：从审核记录派生（与「审核状态」列同一数据源），任一审核人命中即算命中 */
    try {
      if (window.RQC_API && window.RQC_API.recordsOfCase) {
        var recs = window.RQC_API.recordsOfCase(l.caseId) || [];
        for (var j = 0; j < recs.length; j++) {
          if (String(recs[j].auditor || '').toLowerCase().indexOf(kw) >= 0) return true;
        }
      }
    } catch (e) { /* 审核模块未加载：只按其余字段匹配 */ }
    return false;
  }
  function applyFilters(list) {
    var f = ST.filters, kw = String(f.caseId || '').trim().toLowerCase();
    return list.filter(function (l) {
      if (f.sourceType && l.sourceType !== f.sourceType) return false;
      /* 冲突类型 = 命中的冲突检测规则名（值不一致 / 源端缺失 / 关键标识跨源冲突）。
         未命中任何规则（无冲突）的日志 conflictRule 为空，任何规则筛选下都不出现。 */
      if (f.conflictType && l.conflictRule !== f.conflictType) return false;
      if (f.conflictStatus && l.conflictStatus !== f.conflictStatus) return false;
      /* 审核状态：取该卡当前审核状态（与列表那一列同一函数），空值按「待定」处理 */
      if (f.auditStatus) {
        var c0 = caseOf(l.caseId) || {};
        var as0 = '';
        if (window.CAT && window.CAT.cardAuditStatus) {
          as0 = window.CAT.cardAuditStatus(c0.reportCardId, l.caseId) || '';
        } else {
          try { as0 = (window.RQC_API && window.RQC_API.latestStatusOf) ? (window.RQC_API.latestStatusOf(l.caseId) || '') : ''; } catch (e0) { as0 = ''; }
        }
        if (!as0) as0 = '待定';
        if (as0 !== f.auditStatus) return false;
      }
      if (!inCollectRange(l)) return false;
      if (kw) {
        /* 关键词命中范围（与搜索框占位文案逐项对应，写进去的每一项都必须真能筛到）：
           病例ID / 对账ID / 报告卡号 / 原始记录ID / 姓名 / 报告机构 / 审核人。
           审核人取该病例审核记录里的审核人——同一病例可能被不同人审过，任一命中即保留。 */
        var c = caseOf(l.caseId) || {};
        if (kwMatchesLog(l, c, kw)) return true;
        return false;
      }
      return true;
    });
  }
  function filteredList() { return applyFilters(DB.logs); }

  function analysisFiltersActive() {
    var f = ST.af;
    return !!(f.org || f.region || f.cancer || f.year);
  }
  /* 病例是否在当前分析范围（机构 / 地区 / 癌种维度都取病例主记录） */
  function caseInAf(c) {
    var f = ST.af;
    if (f.org && c.org !== f.org) return false;
    if (f.region && c.region !== f.region) return false;
    if (f.cancer && c.cancer !== f.cancer) return false;
    return true;
  }
  /* 日志是否在当前分析范围：靠所属病例过机构/地区/癌种，年度看采集时间 */
  function logInAf(l) {
    var f = ST.af, j = joined(l);
    if (f.org && j.org !== f.org) return false;
    if (f.region && j.region !== f.region) return false;
    if (f.cancer && j.cancer !== f.cancer) return false;
    if (f.year && String(l.collectTime || '').slice(0, 4) !== f.year) return false;
    return true;
  }
  function logsInScope() { return DB.logs.filter(logInAf); }
  /* 范围内的病例（地区→机构维度的分母）：只算池内病例，且其日志至少一条落在年度范围内 */
  function casesInScope() {
    var inYear = {};
    DB.logs.forEach(function (l) {
      if (ST.af.year && String(l.collectTime || '').slice(0, 4) !== ST.af.year) return;
      inYear[l.caseId] = 1;
    });
    return DB.cases.filter(function (c) { return caseInAf(c) && inYear[c.caseId]; });
  }
  /* 冲突发生率：冲突条数 ÷ 对账条数。已解决的冲突仍计入历史冲突，未解决单独列示。 */
  function aggOf(list) {
    var total = list.length, conflict = 0, open = 0, closed = 0;
    list.forEach(function (l) {
      if (l.conflictStatus === '无冲突') return;
      conflict += 1;
      if (l.conflictStatus === '已解决') closed += 1; else open += 1;
    });
    return {
      total: total, conflict: conflict, open: open, closed: closed,
      rate: total ? Number((conflict / total * 100).toFixed(2)) : 0
    };
  }
  /* 按病例汇总：分母 = 病例数，分子 = 其中有冲突日志的病例数（按 caseId 去重）。
     这是「地区 → 机构」维度的口径，与参考页「已核验事件数 / 冲突事件数」一致。 */
  function aggCases(cases, conflictCaseIds) {
    var total = cases.length, conflict = 0;
    cases.forEach(function (c) { if (conflictCaseIds[c.caseId]) conflict += 1; });
    return {
      total: total, conflict: conflict,
      rate: total ? Number((conflict / total * 100).toFixed(2)) : 0
    };
  }
  function statsTotal() { return aggOf(logsInScope()); }
  /* 工作台筛选口径（清单导出用） */
  function scopeText() {
    var f = ST.filters;
    var parts = [
      '病例=' + (f.caseId || '全部'),
      '来源系统=' + (f.sourceType || '全部'),
      '冲突类型=' + (f.conflictType || '全部'),
      '冲突状态=' + (f.conflictStatus || '全部'),
      '审核状态=' + (f.auditStatus || '全部'),
      '时间维度=' + (f.timeDim === 'audit' ? '审核时间' : '采集时间'),
      (f.timeDim === 'audit' ? '审核时间=' : '采集时间=') + ((f.collectStart || f.collectEnd)
        ? ((f.collectStart || '不限') + ' ~ ' + (f.collectEnd || '不限')) : '全部')
    ];
    return parts.join('；');
  }
  /* 分析页筛选口径（报表 / 汇总报告用） */
  function analysisScopeText() {
    var a = ST.af;
    return [
      a.org ? '机构=' + a.org : '',
      a.region ? '地区=' + a.region : '',
      a.cancer ? '癌种=' + a.cancer : '',
      a.year ? '采集年度=' + a.year : ''
    ].filter(Boolean).join('；') || '全部对账日志';
  }

  /* ==================== 样式（mrl- 前缀，限定 #pageContainer） ==================== */
  var CSS = [
    '#pageContainer .mrl-wrap{min-width:0;font-size:13px}',
    '#pageContainer .mrl-head{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:10px 14px 0;margin-bottom:12px}',
    '#pageContainer .mrl-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding-bottom:8px}',
    '#pageContainer .mrl-title{font-size:16px;font-weight:600;color:var(--color-text-title)}',
    '#pageContainer .mrl-title small{display:block;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:3px}',
    '#pageContainer .mrl-head-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--muted)}',
    '#pageContainer .mrl-head-acts select{padding:4px 6px;font-size:12px;border:1px solid var(--border);border-radius:5px;background:#fff}',
    '#pageContainer .mrl-vtabs{display:flex;gap:4px;flex-wrap:wrap}',
    '#pageContainer .mrl-vtab{border:0;background:none;font:inherit;font-size:13px;color:var(--muted);padding:9px 15px;cursor:pointer;border-bottom:2px solid transparent;border-radius:4px 4px 0 0}',
    '#pageContainer .mrl-vtab.on{background:var(--color-primary-50);color:var(--color-primary-800);font-weight:600;border-bottom-color:var(--primary)}',
    '#pageContainer .mrl-filter{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}',
    '#pageContainer .mrl-filter .form-group{margin:0;min-width:150px}',
    '#pageContainer .mrl-filter .form-group label{font-size:11.5px;color:#475569;font-weight:600;margin-bottom:4px;display:block}',
    '#pageContainer .mrl-filter input,#pageContainer .mrl-filter select{width:100%;padding:6px 8px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;background:#fff;box-sizing:border-box}',
    '#pageContainer .mrl-filter .form-group.f-plain{padding-top:21px;min-width:0}',
    '#pageContainer .mrl-filter .form-group.f-plain .btn{white-space:nowrap;flex:0 0 auto}',
    '#pageContainer .mrl-work{background:#fff;border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);overflow:hidden}',
    '#pageContainer .mrl-main{padding:12px 14px 14px;min-width:0}',
    '#pageContainer .mrl-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '#pageContainer .mrl-count{font-size:12px;color:var(--muted)}',
    '#pageContainer .mrl-count b{color:var(--color-text-title)}',
    '#pageContainer .mrl-tbl{width:100%;border-collapse:collapse;font-size:12.5px}',
    /* 病例ID 是 F02 的入口：做成看得见可点的链接样式，而不是像标签一样的小方块 */
    '#pageContainer .mrl-clink{background:none;border:0;padding:0;margin:0;font:inherit;color:#2f6feb;cursor:pointer;' +
      'text-decoration:underline;text-decoration-color:rgba(47,111,235,.4);text-underline-offset:2px}',
    '#pageContainer .mrl-clink:hover{text-decoration-color:#2f6feb;color:#1d4ed8}',
    '#pageContainer .mrl-tbl th{text-align:left;background:#f8fafc;color:#5b6673;font-weight:600;font-size:12px;padding:6px 7px;border-bottom:1px solid var(--border);white-space:nowrap}',
    '#pageContainer .mrl-tbl td{padding:6px 7px;border-bottom:1px solid #eef2f7;vertical-align:top;line-height:1.6}',
    '#pageContainer .mrl-tbl tr:last-child td{border-bottom:0}',
    '#pageContainer .mrl-tbl .mono{font-family:Consolas,Menlo,monospace;font-size:11.5px;white-space:nowrap}',
    '#pageContainer .mrl-tbl .clip{max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}',
    /* 日志级列表：未解决冲突的行左侧加一道红边，扫一眼就知道哪些还没闭环 */
    '#pageContainer .mrl-log-row td{background:#fff}',
    '#pageContainer .mrl-log-row.mrl-log-open td:first-child{box-shadow:inset 3px 0 0 #d64545}',
    '#pageContainer .mrl-logtbl{table-layout:fixed}',
    /* 基础样式 .data-table td 是 nowrap，长句会把整表撑开、压到相邻列上；
       这里只对本表放开换行，编号类列仍由 .mono 保持不换行。 */
    '#pageContainer .mrl-logtbl td{white-space:normal;word-break:break-all;line-height:1.5}',
    '#pageContainer .mrl-logtbl td.mono{white-space:nowrap;word-break:normal}',
    '#pageContainer .mrl-subtbl{background:#fff;border:1px solid var(--border);border-radius:6px;overflow:hidden;min-width:1180px}',
    '#pageContainer .mrl-subtbl th{background:#eef2f7;font-size:11.5px;white-space:nowrap}',
    '#pageContainer .mrl-subtbl td{font-size:12px;vertical-align:top}',
    /* F01 对账事实只读区：两列键值，长值可换行 */
    '#pageContainer .mrl-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;font-size:12.5px}',
    '#pageContainer .mrl-kv>div{display:flex;gap:8px;min-width:0}',
    '#pageContainer .mrl-kv .k{flex:0 0 96px;color:var(--muted);font-size:12px;line-height:1.75}',
    '#pageContainer .mrl-kv .v{color:var(--color-text-title);font-weight:500;line-height:1.75;word-break:break-all}',
    '@media (max-width:1100px){#pageContainer .mrl-kv{grid-template-columns:minmax(0,1fr)}}',
    /* 审核弹窗顶部的一行病例摘要（2026-11-27）：只留审核人真正要认人的 5 项，
       用 · 串起来单行排布，窄了自动换行；不占键值表格的高度。 */
    '#pageContainer .mrl-ctxline,.cd-overlay .mrl-ctxline{font-size:12.5px;line-height:1.9;color:#334155;padding:7px 12px;background:#f8fafc;border-bottom:1px solid var(--border);word-break:break-all}',
    '#pageContainer .mrl-ctxline b,.cd-overlay .mrl-ctxline b{color:var(--color-text-title);font-weight:600}',
    '#pageContainer .mrl-ctxline .sep,.cd-overlay .mrl-ctxline .sep{color:#cbd5e1;margin:0 7px}',
    '#pageContainer .mrl-pager{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--muted)}',
    '#pageContainer .mrl-sec{border:1px solid var(--border);border-radius:6px;margin-bottom:10px;overflow:hidden;background:#fff}',
    '#pageContainer .mrl-sec-hd{padding:8px 12px;background:#f8fafc;border-bottom:1px solid var(--border);font-size:12.5px;font-weight:600;color:var(--color-text-title);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}',
    '#pageContainer .mrl-sec-hd .hint{font-weight:400;font-size:11.5px;color:var(--muted)}',
    '#pageContainer .mrl-sec-bd{padding:12px}',
    '#pageContainer .mrl-empty{padding:44px 18px;text-align:center;color:var(--muted);font-size:13px;line-height:2;background:#fff;border:1px solid var(--border);border-radius:var(--radius-md)}',
    '#pageContainer .mrl-empty .big{display:block;font-size:15px;font-weight:600;color:var(--color-text-title);margin-bottom:6px}',
    '#pageContainer .mrl-dim{border:1px solid var(--border);background:#fff;border-radius:20px;padding:5px 14px;font:inherit;font-size:12.5px;color:var(--muted);cursor:pointer}',
    '#pageContainer .mrl-dim.on{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}',
    '#pageContainer .mrl-rate{font-size:11.5px;color:var(--muted);line-height:1.9;margin-top:8px}',
    /* 来源系统—字段类型两级表 */
    '#pageContainer .mrl-dimtbl thead th{position:sticky;top:0;z-index:2}',
    /* 统计表只有 4 列，基础样式 .data-table 的 min-width:1100px 会把它撑出弹窗、
       把最后一列（冲突发生率 / 已解决）裁掉，这里按容器宽度自适应。 */
    '#pageContainer .mrl-dimtbl{min-width:0}',
    '#pageContainer .mrl-expand{border:0;background:none;cursor:pointer;font-size:12px;color:var(--primary);padding:0 6px 0 0;line-height:1;vertical-align:middle}',
    '#pageContainer .mrl-rowhint{color:var(--muted);font-size:11px;margin-left:6px;font-weight:400}',
    '#pageContainer .mrl-dimtbl tr.mrl-src-row td{background:#f8fafc}',
    '#pageContainer .mrl-dimtbl tr.mrl-src-row td:first-child{font-weight:600}',
    '#pageContainer .mrl-dimtbl tr.mrl-field-row td{color:#334155}',
    '#pageContainer .mrl-dimtbl tr.mrl-total-row td{background:#eef2f7;border-top:2px solid var(--color-border-strong)}',
    '#pageContainer .mrl-note{font-size:11.5px;color:var(--muted);line-height:1.8;background:#fbfcfe;border:1px dashed var(--color-border-strong);border-radius:6px;padding:8px 10px;margin-top:12px}',
    '#pageContainer .mrl-form{display:grid;gap:10px;font-size:13px}',
    '#pageContainer .mrl-form .form-group label{font-size:12px;color:#475569;font-weight:600;display:block;margin-bottom:4px}',
    '#pageContainer .mrl-form input,#pageContainer .mrl-form select,#pageContainer .mrl-form textarea{width:100%;padding:7px 9px;font-size:12.5px;border:1px solid var(--border);border-radius:5px;box-sizing:border-box;font-family:inherit}',
    '#pageContainer .mrl-req{color:var(--color-danger-fg)}',
    '#pageContainer .mrl-err{font-size:11.5px;color:var(--color-danger-fg);margin-top:4px}',
    '@media (max-width:1100px){#pageContainer .mrl-filter .form-group{min-width:130px}}'
  ].join('');
  function injectCss() {
    if (document.getElementById('mrl-style')) return;
    var s = document.createElement('style');
    s.id = 'mrl-style';
    /* 样式按 #pageContainer 作用域编写；弹窗挂在 body 下，另生成 .cd-overlay 作用域副本 */
    s.textContent = CSS + CSS.split('#pageContainer').join('.cd-overlay');
    document.head.appendChild(s);
  }

  /* ==================== 小部件 ==================== */
  function badge(text, tone) {
    var t = { danger: 'danger', warning: 'warning', success: 'success', info: 'info', orange: 'warning', neutral: 'neutral' }[tone] || 'neutral';
    return '<span class="badge badge-' + t + '">' + E(text) + '</span>';
  }
  function statusBadge(s) {
    var map = { '无冲突': 'success', '存在冲突': 'danger', '已解决': 'success', '处理中': 'orange' };
    /* 已解决用 info 与「无冲突」区分：两者都无待办，但已解决是人工介入过 */
    if (s === '已解决') return badge(s, 'info');
    return badge(s, map[s] || 'neutral');
  }
  /* 审核状态徽章：与审核侧 statusBadge 同色系（待定橙 / 驳回红 / 通过绿） */
  function auditBadge(s) {
    var map = { '待定': 'orange', '驳回': 'danger', '通过': 'success' };
    return badge(s, map[s] || 'neutral');
  }
  /* 该病例最新审核状态（只读派生）：读 RQC_API，审核模块未加载时返回 '' */
  function auditStatusOf(caseId) {
    try {
      if (window.RQC_API && window.RQC_API.latestStatusOf) return window.RQC_API.latestStatusOf(caseId) || '';
    } catch (e) {}
    return '';
  }
  function btn(text, action, cls) {
    return '<button class="btn ' + (cls || 'btn-ghost btn-sm') + '" data-mrl="' + E(action) + '">' + E(text) + '</button>';
  }
  function link(text, action) {
    return '<button class="btn btn-link btn-xs" data-mrl="' + E(action) + '">' + E(text) + '</button>';
  }

  /* ==================== 渲染：页头 / 筛选 ==================== */
  function renderHead() {
    var vt = [
      { id: 'work', label: '对账日志工作台' },
      { id: 'analysis', label: '冲突分析' },
      { id: 'config', label: '对账配置' }
    ].map(function (t) {
      return '<button class="mrl-vtab' + (ST.view === t.id ? ' on' : '') + '" data-mrl="mrl:view:' + t.id + '">' + t.label + '</button>';
    }).join('');
    var roles = DB.perms.map(function (p) {
      return '<option' + (p.role === ST.role ? ' selected' : '') + '>' + E(p.role) + '</option>';
    }).join('');
    return '<div class="mrl-head">' +
      '<div class="mrl-head-top">' +
        '<div class="mrl-title">多源数据对账日志</div>' +
        '<div class="mrl-head-acts">' +
          '<label>权限视角</label><select data-mrl-filter="role">' + roles + '</select>' +
        '</div>' +
      '</div>' +
      '<div class="mrl-vtabs">' + vt + '</div>' +
    '</div>';
  }
  function optionsOf(values, cur, allLabel) {
    return '<option value="">' + allLabel + '</option>' + values.map(function (v) {
      return '<option value="' + E(v) + '"' + (v === cur ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
  }
  /* 筛选项从数据实际取值派生（并集，排序稳定），避免常量与数据脱节 */
  function distinctOfLog(key) {
    var seen = {}, out = [];
    DB.logs.forEach(function (l) {
      var v = l[key];
      if (v && !seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  }
  function distinctCases(key) {
    var seen = {}, out = [];
    DB.cases.forEach(function (c) {
      var v = c[key];
      if (v && !seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  }
  /* 工作台筛选条（对标「一致性核验日志」：病例定位 + 类型 + 状态 + 导出范围 + 重置 + 导出）：
     按需求多出两项必要筛选——来源系统（F03）与时间范围（F05）。
     时间范围给**常驻起止日期框**（不能藏在二级下拉里），
     前面的「时间维度」决定这两个日期框按哪个时间算：
       按采集时间（默认）→ 日志自身的 collectTime；
       按审核时间       → 该病例最新一条审核记录的 auditTime。
     2026-12-04：原「快捷区间」下拉按用户要求改为「时间维度」下拉。 */
  function renderWorkFilter() {
    var f = ST.filters;
    var dim = f.timeDim === 'audit' ? 'audit' : 'collect';
    var startLabel = dim === 'audit' ? '审核起' : '采集起';
    var endLabel = dim === 'audit' ? '审核止' : '采集止';
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-body mrl-filter">' +
      '<div class="form-group f-plain" style="min-width:300px">' +
        '<input data-mrl-filter="caseId" value="' + E(f.caseId) + '" placeholder="病例ID / 对账ID / 报告卡号 / 姓名 / 审核人"></div>' +
      /* 标签与表头同口径（2026-11-27 对齐）：表头叫「数据来源 / 冲突状态 / 采集时间」，
         筛选条就照抄这些列名，不再自造「来源系统」这套叫法。
         2026-11-27 二次调整：去掉「· xx列」小字标注，与「审核记录」页的简洁标签保持一致。 */
      '<div class="form-group"><label>数据来源</label><select data-mrl-filter="sourceType">' +
        optionsOf(dictNames('sourceTypes'), f.sourceType, '全部来源') + '</select></div>' +
      '<div class="form-group"><label>冲突类型</label><select data-mrl-filter="conflictType">' +
        optionsOf(dictNames('rules'), f.conflictType, '全部类型') + '</select></div>' +
      '<div class="form-group"><label>冲突状态</label><select data-mrl-filter="conflictStatus">' +
        optionsOf(dictNames('statuses'), f.conflictStatus, '全部状态') + '</select></div>' +
      /* 审核状态：选项直接取字典维护里的处理状态三项，与列表徽标同一套取值 */
      '<div class="form-group"><label>审核状态</label><select data-mrl-filter="auditStatus">' +
        '<option value="">全部审核状态</option>' +
        ['待定', '驳回', '通过'].map(function (v) {
          return '<option value="' + E(v) + '"' + (f.auditStatus === v ? ' selected' : '') + '>' + E(v) + '</option>';
        }).join('') + '</select></div>' +
      /* 时间维度：选哪个，后面两个日期框就按哪个时间过滤 */
      '<div class="form-group"><label>时间维度</label><select data-mrl-filter="timeDim">' +
        '<option value="collect"' + (dim === 'collect' ? ' selected' : '') + '>按采集时间</option>' +
        '<option value="audit"' + (dim === 'audit' ? ' selected' : '') + '>按审核时间</option>' +
      '</select></div>' +
      '<div class="form-group" style="min-width:134px"><label>' + startLabel + '</label>' +
        '<input type="date" data-mrl-filter="collectStart" value="' + E(f.collectStart) + '"></div>' +
      '<div class="form-group" style="min-width:134px"><label>' + endLabel + '</label>' +
        '<input type="date" data-mrl-filter="collectEnd" value="' + E(f.collectEnd) + '"></div>' +
      /* 两个按钮同组：分成两组时窄屏会把「导出表格」挤到下一行单独占一行 */
      '<div class="form-group f-plain" style="display:flex;flex-direction:row;align-items:center;gap:8px;min-width:0">' +
        btn('重置', 'mrl:reset', 'btn-ghost btn-sm') +
        btn('导出表格（CSV）', 'mrl:export:list', 'btn-outline btn-sm') +
        btn('冲突统计', 'mrl:stats', 'btn-outline btn-sm') +
        /* 按用户要求改名与改行为（2026-12-04）：按钮就是「生成审核报告」，
           点了直接出 A4 报告；报告弹窗底部保留「审核记录清单」入口，
           全量清单 / 导出 CSV / 耗时统计都从那里进，功能点不丢。 */
        '<button class="btn btn-outline btn-sm" data-rqc="rqc:report" ' +
          'title="按当前筛选范围生成审核报告（A4，可导出 PDF）">生成审核报告</button>' +
        /* 审核耗时统计（2026-12-15 用户要求从卡片弹窗挪到这里）：
           与「生成审核报告」同排同风格，统计的是全部审核记录的按机构 / 按审核人耗时与驳回率。 */
        '<button class="btn btn-outline btn-sm" data-rqc="rqc:effstat" ' +
          'title="按机构 / 按审核人统计审核耗时与驳回率">审核耗时统计</button></div>' +
    '</div></div>';
  }
  /* 分析页筛选条：来源系统 / 字段类型 / 机构 / 采集年度 + 重置 + 报告 + 报表 */
  /* 统计维度切换按钮（筛选条与表格标题行共用） */
  function dimBtnHtml(k, label, tip) {
    return '<button class="mrl-dim' + (ST.af.dim === k ? ' on' : '') + '" data-mrl="mrl:adim:' + k + '"' +
      (tip ? ' title="' + E(tip) + '"' : '') + '>' + label + '</button>';
  }

  /* 分析页筛选条（机构 / 地区 / 癌种 / 采集年度 + 重置 / 报告 / 导出）。
     2026-11-26 冲突分析并入对账页顶部后，本条不再默认渲染（renderBody 只出工作台筛选条）；
     保留函数供独立运行 / 后续恢复独立视图时复用。 */
  function renderAnalysisFilter() {
    var f = ST.af;
    var sel = function (key, label, opts, allLabel) {
      return '<div class="form-group"><label>' + label + '</label><select data-mrl-afilter="' + key + '">' +
        optionsOf(opts, f[key], allLabel) + '</select></div>';
    };
    var years = {};
    DB.logs.forEach(function (l) {
      var y = String(l.collectTime || '').slice(0, 4);
      if (y) years[y] = 1;
    });
    var yearOpts = Object.keys(years).sort().reverse();
    var dimBtn = function (k, label, tip) { return dimBtnHtml(k, label, tip); };
    return '<div class="panel" style="margin-bottom:12px"><div class="panel-body mrl-filter">' +
      sel('org', '机构', distinctCases('org'), '全部机构') +
      sel('region', '地区', distinctCases('region'), '全部地区') +
      sel('cancer', '癌种', distinctCases('cancer'), '全部癌种') +
      sel('year', '采集年度', yearOpts, '全部年度') +
      '<div class="form-group f-plain">' + btn('重置', 'mrl:areset', 'btn-ghost btn-sm') + '</div>' +
      '<div class="form-group f-plain">' + btn('生成冲突处理报告', 'mrl:report:scope', 'btn-primary btn-sm') + '</div>' +
    '</div></div>';
  }
  /* 底部只留「能力边界」这一行必须声明的事实：口径由分析页口径条承担，
     只读/可改字段由弹窗自己的提示承担，不在页脚重复。 */
  function renderNote() {
    return '<div class="mrl-note">' +
      '模拟数据 · 未对接全面平台 / 手动上报 / 批量上传 / 随访上报 / 死因上报的真实接口，未实现真实采集与对账网关；' +
      '日志写入与病例关联为自动行为，API 为契约文档 + 页面内试运行（无真实路由与鉴权），非生产闭环。' +
    '</div>';
  }

  /* ==================== 渲染：错卡对账（日志级列表） ====================
     业务定义：多元对账只放报错的卡，但列表按**对账日志**逐条铺开——
     一条日志 = 一次「某来源某字段的值 vs 主记录值」的比对，是需求 F01 点名的事实粒度。
     按卡聚合会丢掉「哪个来源、哪个字段、什么时间、错成什么」这些审核真正要看的信息，
     所以不再按 caseId 归并：同一病例有几条日志就出现几行。
     日志级筛选（来源系统 / 冲突状态 / 采集时间 / 病例定位）直接作用于日志。 */
  /* 日志级列表：一条对账日志一行。列按 F01 的对账事实字段铺开——
     对账ID / 病例ID / 数据来源 / 采集时间 /
     冲突检测结果 / 冲突状态 / 审核状态 / 处理状态 / 上报单位 / 审核时间 / 操作。 */
  function renderWork() {
    var list = filteredList().slice();
    /* 排序：未解决冲突在前（最该处理的先看到），同状态按采集时间倒序 */
    list.sort(function (a, b) {
      var ao = a.conflictStatus === '存在冲突' ? 1 : 0;
      var bo = b.conflictStatus === '存在冲突' ? 1 : 0;
      if (ao !== bo) return bo - ao;
      return String(b.collectTime) > String(a.collectTime) ? 1 : -1;
    });
    return '<div class="mrl-work"><section class="mrl-main">' + renderList(list) + '</section></div>';
  }
  function renderList(list) {
    var total = list.length, pages = Math.max(1, Math.ceil(total / PER));
    if (ST.page > pages) ST.page = pages;
    var start = (ST.page - 1) * PER;
    var rows = list.slice(start, start + PER);
    /* 每个病例的冲突条数（按全量日志统计，不受当前筛选影响）：
       列表里同一病例会出现多行，但「这张卡有几条冲突」是卡级事实，每行都显示同一个数。
       （原先还在这里算过「涉及错卡 / 未解决冲突 / 已人工干预」三项汇总，随统计条一起删除） */
    var conflictOfCase = {};
    DB.logs.forEach(function (l) {
      if (l.conflictStatus === '无冲突') return;
      var g = conflictOfCase[l.caseId] || (conflictOfCase[l.caseId] = { all: 0, open: 0 });
      g.all += 1;
      if (l.conflictStatus === '存在冲突') g.open += 1;
    });

    var body = rows.length ? rows.map(function (l) {
      var j = joined(l);
      var isOpen = l.conflictStatus === '存在冲突';
      var cardId = j.reportCardId && j.reportCardId !== '—' ? j.reportCardId : '';
      /* 病例ID → 上报数据管理 ▸ 该卡对应的源数据详情；找不到源数据时按患者姓名定位列表 */
      var caseCell = '<button class="mrl-clink" data-mrl="mrl:src:' + E(l.caseId) + '" title="打开上报数据详情">' + E(l.caseId) + '</button>';
      /* 冲突检测结果只给条数：完整差异描述在各卡「审核」弹窗的报错信息里看；
         字段类型挂成悬停提示（列已删除，信息不丢） */
      var cf = conflictOfCase[l.caseId] || { all: 0, open: 0 };
      var cfTip = (l.fieldType ? '字段类型：' + l.fieldType + '\n' : '') + (l.conflictDetail || '');
      var cfCell = '<span title="' + E(cfTip) + '">' + (cf.all
        ? badge(cf.all + ' 条冲突' + (cf.open ? '' : '（已结案）'), cf.open ? 'danger' : 'info')
        : badge('无冲突', 'success')) + '</span>';
      /* 2026-12-02：行内「审核」改走整改工单闭环（card-audit-ticket.js）——
         点「审核」弹报告卡派单弹窗（地区›机构›人员 + 审核意见），派单后变「审核中」，
         再点看进度/接单/复核，全程按工单流转；不再写 RQC 审核记录。
         病例未关联报告卡时退回旧的对账审核弹窗（无卡无法派单）。 */
      var auditCell;
      if (cardId && window.CAT && window.CAT.rowActionHtml) {
        auditCell = window.CAT.rowActionHtml(cardId);
      } else {
        auditCell = link('审核', 'mrl:audit:' + E(l.caseId));
      }
      /* 审核状态（2026-12-04 补回）：审批流已并入错卡对账，状态由工单闭环派生——
         有在途工单取工单审核状态，已结单取结单状态，都没有再退到该病例最新审核记录。
         无卡（无法派单）的行没有工单，直接显示「—」，不硬凑「待定」。 */
      var auCell = '—';
      if (cardId && window.CAT && window.CAT.cardAuditStatus) {
        auCell = auditBadge(window.CAT.cardAuditStatus(cardId, l.caseId) || '待定');
      } else {
        var legacy = auditStatusOf(l.caseId);
        if (legacy) auCell = auditBadge(legacy);
      }
      /* 处理状态（2026-12-04）：走工单节点，与「审核状态」是两件事——
         审核状态说结论（待定 / 驳回 / 通过），处理状态说工单走到哪一步
         （待处理 / 待复核 / 已完成 / 已撤销）。没有工单的行显示「—」。 */
      var hdCell = '<span style="color:#98a2b3">—</span>';
      if (cardId && window.CAT && window.CAT.cardHandleStatus) {
        var hs = window.CAT.cardHandleStatus(cardId);
        if (hs) hdCell = auditBadge(hs);
      }
      /* 审核时间（2026-12-04）：已审核显示最新一条审核记录的审核时间，未审核显示「-」 */
      var atCell = '<span style="color:#98a2b3">-</span>';
      if (window.CAT && window.CAT.cardAuditTime) {
        var at = window.CAT.cardAuditTime(cardId, l.caseId);
        if (at) atCell = '<span class="mono">' + E(at) + '</span>';
      }
      return '<tr class="mrl-log-row' + (isOpen ? ' mrl-log-open' : '') + '">' +
        '<td class="mono">' + E(l.reconId) + '</td>' +
        '<td class="mono">' + caseCell + '</td>' +
        '<td>' + E(l.sourceType || '—') + '</td>' +
        '<td class="mono">' + E(String(l.collectTime || '').slice(0, 16) || '—') + '</td>' +
        /* 2026-11-27：「字段类型」列已删除（用户点名去掉）。
           字段类型不再单列，改为挂在「冲突检测结果」徽章的 title 上（悬停可见），
           这样信息不丢，又不占一列宽度。 */
        '<td>' + cfCell + '</td>' +
        '<td>' + statusBadge(l.conflictStatus) + '</td>' +
        '<td>' + auCell + '</td>' +
        '<td>' + hdCell + '</td>' +
        '<td>' + E(j.org || '—') + '</td>' +
        '<td>' + atCell + '</td>' +
        '<td style="white-space:nowrap">' + auditCell + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="11"><div class="mrl-empty">当前筛选条件下没有对账日志<br>可点击「重置」恢复全部，或调整来源系统 / 冲突状态 / 采集时间</div></td></tr>';

    /* 分页条（需求 5.5）：首 / 末页对应按钮置灰（disabled），不只是换个页码 */
    var pager = '<div class="mrl-pager">共 <b>' + total + '</b> 条对账日志　第 ' + ST.page + '/' + pages + ' 页　' +
      '<button class="btn btn-ghost btn-xs" data-mrl="mrl:page:' + Math.max(1, ST.page - 1) + '"' +
        (ST.page <= 1 ? ' disabled title="已是第一页"' : '') + '>上一页</button>' +
      '<button class="btn btn-ghost btn-xs" data-mrl="mrl:page:' + Math.min(pages, ST.page + 1) + '"' +
        (ST.page >= pages ? ' disabled title="已是最后一页"' : '') + '>下一页</button></div>';
    /* 2026-11-27：列表上方的统计条（对账日志 N 条 · 涉及错卡 · 未解决冲突 · 已人工干预）已删除，
       这些数在下方分页行与「冲突统计」弹窗里都能看到，留在表头上只是重复占高。
       「冲突统计」按钮已并入筛选条右侧；这一行只在「已限定病例」时出现，否则整行不出。 */
    var bar = ST.filters.caseId
      ? '<div class="mrl-bar"><div class="mrl-count">已限定病例 <b>' + E(ST.filters.caseId) + '</b>' +
        btn('查看全部', 'mrl:uncase', 'btn-ghost btn-xs') + '</div></div>'
      : '';
    /* 11 列固定版式（「字段类型」列 2026-11-27 删除；「审核状态」「处理状态」「审核时间」列 2026-12-04 补回；「报告卡ID」列 2026-12-04 删除）：
       编号/时间/状态类列给足最小宽度（否则徽章会被压成两行），「冲突条数」只放徽章，不再需要宽列。 */
    var table = '<div class="table-wrap"><table class="data-table mrl-tbl mrl-logtbl" style="min-width:1036px">' +
      '<colgroup><col style="width:104px"><col style="width:104px">' +
      '<col style="width:80px"><col style="width:120px">' +
      '<col style="width:118px"><col style="width:88px">' +
      '<col style="width:88px"><col style="width:88px">' +
      '<col style="width:132px"><col style="width:112px"><col style="width:86px"></colgroup><thead><tr>' +
      '<th>对账ID</th><th>病例ID</th><th>数据来源</th><th>采集时间</th>' +
      '<th>冲突检测结果</th><th>冲突状态</th><th>审核状态</th><th>处理状态</th>' +
      '<th>上报单位</th><th>审核时间</th><th style="width:86px">操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager;
    return bar + table;
  }
  /* 报告卡号 → 上报数据管理里对应那条源数据。
     匹配顺序：
       ① 源数据 linkedCards 直接关联该卡，且其「发病部位」与该卡一致（最能代表这张卡的来源行）；
       ② linkedCards 命中但部位不同（同一患者的多张卡共用一条源数据，取第一条兜底）；
       ③ 按身份证号匹配（源数据可能挂在同患者的另一张卡上，如补报卡 / 合并卡）。
     都找不到返回 null，由调用方退回「打开上报数据列表并按患者定位」。 */
  function cardById(cardId) {
    try {
      var cards = window.reportCardListData || [];
      for (var i = 0; i < cards.length; i++) if (cards[i] && cards[i].id === cardId) return cards[i];
    } catch (e) { /* 报告卡列表未渲染 */ }
    return null;
  }
  function sourceRecordOfCard(cardId) {
    var list = [];
    try { list = window.sourceDataRecords || []; } catch (e) { return null; }
    var card = cardById(cardId) || {};
    var site = String(card.site || '');
    var i, hits = [];
    for (i = 0; i < list.length; i++) {
      var lc = list[i] && list[i].linkedCards;
      if (lc && lc.indexOf(cardId) >= 0) hits.push(list[i]);
    }
    if (hits.length) {
      if (site) {
        for (i = 0; i < hits.length; i++) {
          if (String((hits[i].current || {}).site || '') === site) return hits[i];
        }
      }
      return hits[0];
    }
    var idNo = card.idNo || '';
    if (idNo) {
      for (i = 0; i < list.length; i++) if (list[i] && list[i].idNo === idNo) return list[i];
    }
    return null;
  }
  function openCardDetailById(cardId) {
    if (!cardId) { toast('该病例未关联报告卡', 'error'); return; }
    if (typeof window.navigateTo !== 'function') { toast('无法跳转报告卡详情', 'error'); return; }
    window.navigateTo('datamgmt-card');
    setTimeout(function () {
      if (typeof window.cardListDetail === 'function') window.cardListDetail(cardId);
      else toast('报告卡详情模块未加载', 'error');
    }, 320);
  }
  /* 打开上报数据：有对应源数据就进它的详情页，没有就打开列表并按患者姓名定位 */
  function openSourceOfCard(cardId, name) {
    var rec = sourceRecordOfCard(cardId);
    if (rec && typeof window.openSourceDataDetail === 'function') { window.openSourceDataDetail(rec.id); return; }
    if (typeof window.navigateTo !== 'function') { toast('无法跳转上报数据', 'error'); return; }
    window.navigateTo('datamgmt-source');
    setTimeout(function () {
      var trs = document.querySelectorAll('.data-table tbody tr');
      for (var i = 0; i < trs.length; i++) {
        if (!name || trs[i].innerText.indexOf(name) < 0) continue;
        trs[i].scrollIntoView({ block: 'center' });
        trs[i].style.background = '#fff7e6';
        trs[i].style.outline = '2px solid #f0a020';
        trs[i].style.outlineOffset = '-2px';
        toast('未找到该卡对应的源数据，已按患者「' + name + '」定位到上报数据列表', 'warning');
        return;
      }
      toast('上报数据里没有该患者的记录', 'warning');
    }, 320);
  }
  /* ==================== 冲突统计弹窗（原独立分析页的统计口径，改为按需查看） ====================
     不铺在列表页上：错卡池本身就是「全是问题卡」，把 100% 的冲突率摊在列表下面
     既占版面又没有决策价值。需要审计视角时点「冲突统计」打开这里。 */
  function openStatsModal() {
    var p = currentPerm();
    if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:960px">' +
      '<div class="cd-header"><span>冲突统计 · 当前筛选范围</span>' +
        '<span class="cd-close" data-mrl-close="1">×</span></div>' +
      '<div class="cd-body" id="mrl-stats-body" style="padding:14px 16px;background:#f7f9fc;max-height:74vh;overflow:auto">' +
        renderAnalysis() +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        btn('生成冲突处理报告', 'mrl:report:scope', 'btn-primary btn-sm') +
        btn('导出统计表', 'mrl:export:stats', 'btn-outline btn-sm') +
        '<button class="btn btn-ghost btn-sm" data-mrl-close="1">关闭</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-mrl-close'))) overlay.remove();
    });
  }
  /* 弹窗内切换统计维度后重画弹窗正文：refresh() 只重绘页面容器，
     弹窗是挂在 body 上的独立节点，不单独重画就会出现「点了没反应」。
     弹窗已关闭时什么都不做，维度选择留给下一次打开时生效。 */
  function refreshStatsModal() {
    var body = document.getElementById('mrl-stats-body');
    if (!body) return false;
    body.innerHTML = renderAnalysis();
    body.scrollTop = 0;
    return true;
  }

  /* ==================== 审核弹窗（错卡结论的唯一入口） ====================
     2026-11-27 收敛：明细行不再提供「处理 / 标记」，对账只负责查清哪里不一致；
     结论一律走这里：看报错 → 选审核结论 → 写审核意见 → 提交，写入审核记录。
     审核「通过」时该卡所有「存在冲突」的对账日志自动置为「已解决」（RQC 侧闭环）；
     「驳回」与「退回未审核」不动对账日志——冲突还要机构修正，对账侧无结论可写。 */
  var AUDIT_OPTIONS = [
    { value: '待定', label: '未审核（退回待受理）' },
    { value: '通过', label: '已审核 · 通过（以主记录为准，冲突结案）' },
    { value: '驳回', label: '已审核 · 驳回（退回机构修正后重报）' }
  ];
  /* 审核弹窗「报错信息」：与报告卡详情里的「校验错误」同一份数据（card.errors），
     版式也照抄——红框里一行一条，不排队号、不做表格：
       ⚠ 校验错误：JX-2026-000118 - 王强
       [发病人口信息] 身份证号：身份证号校验位不通过，请重新核对 → 立即定位
     对账日志只是"哪个来源哪个字段对不上"，审核要判的是"这张卡违反了哪条校验规则"；
     卡上没有校验错误时，用对账冲突按同一版式兜底（把来源值 / 主记录值写成一句人话）。 */
  function cardErrorsOf(cardId) {
    if (!cardId) return [];
    var list = [];
    try { list = window.reportCardListData || []; } catch (e) { return []; }
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === cardId) return (list[i].errors || []).slice();
    }
    return [];
  }
  function stepNameOf(step) {
    return step === 0 ? '发病人口信息' : (step === 1 ? '肿瘤报告信息' : '随访报告信息');
  }
  function errTable(list, cardId, name) {
    var errs = cardErrorsOf(cardId);
    var lines = [];
    if (errs.length) {
      lines = errs.map(function (e) {
        var field = e.field || '系统校验';
        return {
          tag: stepNameOf(e.step),
          field: field,
          msg: e.msg || '',
          jump: field !== '系统校验'
        };
      });
    } else if (list.length) {
      /* 没有卡级校验错误时，把字段级冲突写成同构的一行：
         [数据来源] 字段类型：来源值「X」≠ 主记录「Y」 */
      lines = list.map(function (l) {
        var src = String(l.srcValue == null ? '' : l.srcValue);
        var cv = String(l.caseValue == null ? '' : l.caseValue);
        var msg = src === ''
          ? '来源值为空，主记录为「' + (cv || '—') + '」'
          : ('来源值「' + src + '」≠ 主记录「' + cv + '」');
        return { tag: l.sourceType || '对账', field: l.fieldType || '—', msg: msg, jump: !!cardId };
      });
    }
    if (!lines.length) {
      return '<div style="padding:14px 12px;color:var(--muted);font-size:12.5px">' +
        '该病例暂无校验错误，也没有对账记录</div>';
    }
    var rows = lines.map(function (x) {
      var jump = x.jump
        ? ' <button class="mrl-clink" data-mrl="mrl:card:' + E(cardId) + '" title="打开报告卡详情定位该字段">→ 立即定位</button>'
        : '';
      return '<div style="padding:3px 0"><b style="color:#b91c1c">[' + E(x.tag) + '] ' + E(x.field) + '：</b>' +
        E(x.msg) + jump + '</div>';
    }).join('');
    return '<div style="background:#fee2e2;border:1px solid #fca5a5;border-radius:6px;padding:10px 12px;color:#7f1d1d;font-size:12px;line-height:1.9">' +
      '<div style="color:#b91c1c;font-weight:600;font-size:12.5px;margin-bottom:4px">' +
        '⚠ 校验错误：' + E(cardId || '—') + (name ? ' - ' + E(name) : '') + '</div>' +
      rows + '</div>';
  }
  /* 审核弹窗顶部的一行病例摘要（2026-11-27）：只留 5 项，格式照用户指定——
     病例ID · 患者 · 报告卡 · 机构 · 时间（机构与时间之间用空格，不加标签）。
     原先那行还有卡状态 / 癌种 / 对账条数 / 最近审核人，审核时用不上，删掉。 */
  function caseCtxLine(c, info) {
    var items = [
      '病例ID <b>' + E(c.caseId || '—') + '</b>',
      '患者 <b>' + E(c.name || '—') + '</b>',
      '报告卡 <b>' + E(c.reportCardId || '—') + '</b>',
      '<b>' + E(c.org || '—') + '</b>'
    ];
    var at = String((info && info.auditTime) || '').slice(0, 16);
    return items.join('<span class="sep">·</span>') +
      (at ? '<span class="sep">·</span><b>' + E(at) + '</b>' : '');
  }
  function openAuditModal(caseId) {
    var c = caseOf(caseId);
    if (!c) { toast('未找到该病例', 'error'); return; }
    var p = currentPerm();
    if (!p.view) { toast('当前角色没有查看权限', 'error'); return; }
    var logs = DB.logs.filter(function (l) { return l.caseId === caseId; });
    var openCnt = logs.filter(function (l) { return l.conflictStatus === '存在冲突'; }).length;
    /* 报错信息只列真正对不上的日志：无冲突的比对结果对审核没有意义，
       但全部无冲突时仍保留整表（由 errTable 给出空态说明）。 */
    var errLogs = logs.filter(function (l) { return l.conflictStatus !== '无冲突'; });
    if (!errLogs.length) errLogs = logs.slice();
    /* 卡上的校验错误（与报告卡详情同一份数据）；有就优先展示，没有才回退字段级冲突 */
    var cardErrs = cardErrorsOf(c.reportCardId).length;
    var info = {};
    try { if (window.RQC_API && window.RQC_API.auditInfoOf) info = window.RQC_API.auditInfoOf(caseId) || {}; } catch (e) { info = {}; }
    var cur = info.status || '';
    var canEdit = !!p.update;
    var hist = (info.history || []).slice(-4).reverse().map(function (h) {
      return '<tr><td>' + E(h.status || '—') + '</td><td>' + E(h.auditor || '—') + '</td>' +
        '<td class="mono">' + E(String(h.auditTime || '—').slice(0, 16)) + '</td>' +
        '<td>' + E(h.opinion || '—') + '</td></tr>';
    }).join('');
    var opts = AUDIT_OPTIONS.map(function (o) {
      return '<option value="' + E(o.value) + '"' + (o.value === cur ? ' selected' : '') + '>' + E(o.label) + '</option>';
    }).join('');
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:820px">' +
      /* 标题只留「审核 · 病例ID」（2026-11-27 用户点名）：患者姓名已在下方摘要行里，
         标题重复一遍反而抢眼；姓名只出现在摘要行与报错框里。 */
      '<div class="cd-header"><span>审核 · ' + E(caseId) + '</span>' +
        '<span class="cd-close" data-mrl-close="1">×</span></div>' +
      '<div class="cd-body" style="padding:14px 16px;background:#f7f9fc;max-height:74vh;overflow:auto">' +
        /* 2026-11-27 改版：原「病例与对账概况」12 项键值里，病例基础信息在弹窗标题与列表里已有，
           审核真正要看的是「这张卡到底错在哪」——改为「报错信息」：抬头一行带病例上下文，
           正文逐条列出字段级冲突（字段 / 来源 / 来源值 → 主记录值 / 状态）。
           2026-11-27 二次调整：抬头那行只保留 5 项认人用的信息
           （病例ID · 患者 · 报告卡 · 机构 · 最近审核时间），卡状态 / 癌种 / 对账条数 / 最近审核人全部去掉。 */
        '<div class="mrl-sec" style="margin-bottom:10px">' +
          '<div class="mrl-sec-hd"><span>报错信息</span>' +
            '<span class="hint">' + (cardErrs
              ? '校验错误 ' + cardErrs + ' 项'
              : ('字段级冲突 ' + errLogs.length + ' 条　·　未解决 ' + openCnt + ' 条')) +
              (cur ? '　·　当前审核状态「' + E(cur) + '」' : '') + '</span></div>' +
          '<div class="mrl-ctxline" id="mrl-ctx">' + caseCtxLine(c, info) + '</div>' +
          '<div class="mrl-sec-bd">' +
            errTable(errLogs, c.reportCardId, c.name) +
          '</div></div>' +
        (hist ? '<div class="mrl-sec" style="margin-bottom:10px"><div class="mrl-sec-hd"><span>审核历史（最近 4 次）</span></div>' +
          '<div class="mrl-sec-bd"><div class="table-wrap"><table class="data-table mrl-tbl mrl-subtbl"><thead><tr>' +
          '<th>结论</th><th>审核人</th><th>审核时间</th><th>审核意见</th></tr></thead><tbody>' + hist + '</tbody></table></div></div></div>' : '') +
        '<div class="mrl-sec" id="mrl-audit" data-cur="' + E(cur) + '" style="margin-bottom:0">' +
          '<div class="mrl-sec-hd"><span>提交审核结论</span>' +
            '<span class="hint">审核人自动记为 ' + E(CURRENT_USER) + '，审核时间取提交时刻</span></div>' +
          '<div class="mrl-sec-bd">' +
            (canEdit ? '<div class="mrl-form">' +
              '<div class="form-group"><label>审核结论 <span class="mrl-req">*</span>' +
                (cur ? '<span style="font-weight:400;color:var(--muted);margin-left:8px">当前「' + E(cur) + '」</span>' : '') +
                '</label><select data-mrl-input="auditStatus">' + opts + '</select></div>' +
              '<div class="form-group"><label>审核意见<span style="font-weight:400;color:var(--muted);margin-left:8px">选填</span></label>' +
                '<textarea data-mrl-input="auditOpinion" rows="3" maxlength="200" placeholder="填写审核依据与结论（选填；留空时按结论自动记录）"></textarea></div>' +
              '<div class="mrl-err" id="mrl-audit-err"></div></div>'
              : '<div style="color:#8a2533;font-size:12.5px;line-height:1.7">当前角色「' + E(ST.role) + '」没有审核权限，只能查看。' +
                '可在「规则与权限 ▸ 访问权限（共用）」中为其开启「更新处理状态」。</div>') +
          '</div></div>' +
      '</div>' +
      '<div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;background:#fff">' +
        '<button class="btn btn-ghost btn-sm" data-mrl-close="1">取消</button>' +
        (canEdit ? btn('提交审核', 'mrl:auditSubmit:' + E(caseId), 'btn-primary btn-sm') : '') +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-mrl-close'))) overlay.remove();
    });
  }
  /* 提交审核结论：校验 → 写审核记录（RQC_API.audit）→ 关弹窗 → 刷新列表与审核状态列 */
  function submitAudit(caseId) {
    var p = currentPerm();
    if (!p.update) { toast('当前角色没有审核权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var box = document.getElementById('mrl-audit');
    if (!box) { toast('审核区未渲染，请重新打开该卡的审核弹窗', 'error'); return; }
    var sel = box.querySelector('[data-mrl-input="auditStatus"]');
    var ta = box.querySelector('[data-mrl-input="auditOpinion"]');
    var err = box.querySelector('#mrl-audit-err');
    var status = sel ? sel.value : '';
    var cur = box.getAttribute('data-cur') || '';
    var opinion = ta ? String(ta.value || '').trim() : '';
    if (!status) { if (err) err.textContent = '请选择审核结论'; return; }
    if (status === cur) { if (err) err.textContent = '审核结论与当前状态相同，无需重复提交'; return; }
    /* 审核意见选填（2026-11-27）：留空时由 RQC 侧按结论自动补一句 */
    if (!window.RQC_API || !window.RQC_API.audit) {
      if (err) err.textContent = '审核模块未加载，无法写入审核记录';
      return;
    }
    var r = null;
    try { r = window.RQC_API.audit(caseId, status, opinion, CURRENT_USER); }
    catch (e) { r = { ok: false, msg: '写入审核记录失败：' + (e && e.message ? e.message : e) }; }
    if (!r || !r.ok) { if (err) err.textContent = (r && r.msg) || '写入审核记录失败'; return; }
    var ov = document.querySelectorAll('.cd-overlay');
    for (var i = 0; i < ov.length; i++) if (ov[i].querySelector('#mrl-audit')) ov[i].remove();
    refresh();
    toast('已提交审核结论「' + status + '」' +
      (r.resolved ? '；该卡 ' + r.resolved + ' 条冲突已随审核通过置为已解决' : ''), 'success');
  }
  /* ==================== 渲染：冲突分析 ====================
     两个维度，都是「两级可收起」的一张表：
       org  地区 → 机构      分母 = 病例数，分子 = 有冲突日志的病例数（与「一致性核验日志」同构）
       rule 错误原因 → 字段   分母 = 对账条数，分子 = 冲突条数（看哪类错、错在哪个字段最集中）
     筛选条在页头下方统一渲染（renderAnalysisFilter），此处只负责结果。 */
  function renderAnalysis() {
    /* 维度切换放在表格标题行：这是「看哪张表」的开关，不属于筛选条件 */
    var bar = '<div class="mrl-bar" style="margin-bottom:10px">' +
      '<div class="mrl-count" style="font-size:12.5px;color:#475569;font-weight:600">统计维度</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        dimBtnHtml('org', '地区 → 机构', '按地区与上报机构看冲突病例占比') +
        dimBtnHtml('rule', '错误原因 → 字段类型', '按冲突检测规则看哪类错误、错在哪个字段最集中') +
      '</div></div>';
    return bar + (ST.af.dim === 'rule' ? renderAnalysisByRule() : renderAnalysisByOrg());
  }

  /* ---------- 维度一：地区 → 机构（默认，与「一致性核验日志」同构） ----------
     分母 = 范围内的病例数，分子 = 其中有冲突日志的病例数（按 caseId 去重）。
     地区为上级、机构为下级，可收起展开，末行合计。 */
  function renderAnalysisByOrg() {
    var base = casesInScope();
    var logs = logsInScope();
    var conflictCaseIds = {};
    logs.forEach(function (l) { if (l.conflictStatus !== '无冲突') conflictCaseIds[l.caseId] = 1; });

    var byRegion = {};
    base.forEach(function (c) {
      var rg = c.region || '—', og = c.org || '—';
      if (!byRegion[rg]) byRegion[rg] = { name: rg, orgs: {}, cases: [] };
      byRegion[rg].cases.push(c);
      if (!byRegion[rg].orgs[og]) byRegion[rg].orgs[og] = { name: og, cases: [] };
      byRegion[rg].orgs[og].cases.push(c);
    });
    ST.collapsed = ST.collapsed || {};
    var rowHtml = '';
    Object.keys(byRegion).sort().forEach(function (rk) {
      var r = byRegion[rk], ra = aggCases(r.cases, conflictCaseIds);
      var isCollapsed = !!ST.collapsed[rk];
      rowHtml += '<tr class="mrl-src-row">' +
        '<td style="white-space:nowrap">' +
          '<button class="mrl-expand" data-mrl="mrl:srctoggle:' + encodeURIComponent(rk) + '" title="展开/收起该地区下属机构">' +
            (isCollapsed ? '▸' : '▾') + '</button>' +
          '<b>' + E(r.name) + '</b>' +
          '<span class="mrl-rowhint">' + Object.keys(r.orgs).length + ' 个机构</span>' +
        '</td>' +
        '<td class="mono">' + ra.total + '</td>' +
        '<td class="mono">' + ra.conflict + '</td>' +
        '<td class="mono">' + ra.rate.toFixed(2) + '%</td>' +
      '</tr>';
      if (isCollapsed) return;
      Object.keys(r.orgs).sort().forEach(function (ok) {
        var o = r.orgs[ok], oa = aggCases(o.cases, conflictCaseIds);
        rowHtml += '<tr class="mrl-field-row">' +
          '<td style="padding-left:34px;white-space:nowrap">' + E(o.name) + '</td>' +
          '<td class="mono">' + oa.total + '</td>' +
          '<td class="mono">' + oa.conflict + '</td>' +
          '<td class="mono">' + oa.rate.toFixed(2) + '%</td>' +
        '</tr>';
      });
    });
    var tot = aggCases(base, conflictCaseIds);
    rowHtml += '<tr class="mrl-total-row">' +
      '<td><b>合计</b></td>' +
      '<td class="mono"><b>' + tot.total + '</b></td>' +
      '<td class="mono"><b>' + tot.conflict + '</b></td>' +
      '<td class="mono"><b>' + tot.rate.toFixed(2) + '%</b></td>' +
    '</tr>';
    /* 未解决数不占列，放在口径条里：池内全是异常病例，冲突率高是预期，
       真正要盯的是「还有多少没闭环」。 */
    var openCnt = logs.filter(function (l) { return l.conflictStatus === '存在冲突'; }).length;
    var scope = '<div class="mrl-rate" style="margin:0 0 8px">当前范围：' + E(analysisScopeText()) +
      '　·　口径：有冲突日志的病例数 ÷ 病例数（同一病例多条日志按病例ID去重）' +
      '　·　未解决冲突 <b>' + openCnt + '</b> 条' +
      '　·　对账池本身只收「警告 / 错误」病例，故冲突率天然偏高</div>';
    return '<div class="panel"><div class="panel-header">冲突发生率（地区 → 机构）</div>' +
      '<div class="panel-body">' + scope +
      '<div class="table-wrap"><table class="data-table mrl-tbl mrl-dimtbl"><thead><tr>' +
      '<th>地区 / 机构</th><th>病例数</th><th>冲突病例数</th><th>冲突发生率</th>' +
      '</tr></thead><tbody>' +
      (base.length ? rowHtml : '<tr><td colspan="4"><div class="mrl-empty">当前范围内没有病例</div></td></tr>') +
      '</tbody></table></div></div></div>';
  }

  /* ---------- 维度二：错误原因 → 字段类型 ----------
     错误原因 = 命中的冲突检测规则（值不一致 / 源端缺失 / 关键标识跨源冲突），
     也就是「这张卡为什么报错」。分母 = 对账条数，分子 = 冲突条数；
     无冲突的日志不属于任何错误原因，不参与本维度（它们本来就不是报错）。
     比「来源系统」更有决策价值：来源告诉你数据从哪来，错误原因告诉你要修什么。 */
  function renderAnalysisByRule() {
    var logs = logsInScope();
    var ruleOrder = dictNames('rules');           /* 字典顺序：关键标识跨源冲突 → 源端缺失 → 值不一致 */
    var byRule = {}, other = [];
    logs.forEach(function (l) {
      /* conflictRule 为空 = 未命中任何规则（无冲突），不进本维度 */
      var rn = l.conflictRule || '';
      if (!rn) return;
      if (!byRule[rn]) byRule[rn] = { name: rn, logs: [], fields: {}, fieldOrder: [] };
      var g = byRule[rn];
      g.logs.push(l);
      var ft = l.fieldType || '—';
      if (!g.fields[ft]) { g.fields[ft] = { name: ft, logs: [] }; g.fieldOrder.push(ft); }
      g.fields[ft].logs.push(l);
    });
    /* 字典里没登记的历史规则值也要出现，排在末尾，不吞数据 */
    Object.keys(byRule).forEach(function (k) { if (ruleOrder.indexOf(k) < 0) ruleOrder.push(k); });
    var ruleKeys = ruleOrder.filter(function (k) { return !!byRule[k]; });

    ST.collapsed = ST.collapsed || {};
    var rowHtml = '';
    ruleKeys.forEach(function (rk) {
      var g = byRule[rk], ga = aggOf(g.logs);
      var isCollapsed = !!ST.collapsed['rule:' + rk];
      rowHtml += '<tr class="mrl-src-row">' +
        '<td style="white-space:nowrap">' +
          '<button class="mrl-expand" data-mrl="mrl:srctoggle:' + encodeURIComponent('rule:' + rk) + '"' +
            ' title="展开/收起该类错误涉及的字段类型">' +
            (isCollapsed ? '▸' : '▾') + '</button>' +
          '<b>' + E(g.name) + '</b>' +
          '<span class="mrl-rowhint">' + g.fieldOrder.length + ' 个字段类型</span>' +
        '</td>' +
        '<td class="mono">' + ga.total + '</td>' +
        '<td class="mono">' + ga.open + '</td>' +
        '<td class="mono">' + ga.closed + '</td>' +
      '</tr>';
      if (isCollapsed) return;
      /* 字段类型按字段映射字典顺序输出，同一原因下最常出错的字段排前面 */
      var mapOrder = dictNames('mappings');
      g.fieldOrder.slice().sort(function (a, b) {
        var na = g.fields[a].logs.length, nb = g.fields[b].logs.length;
        if (na !== nb) return nb - na;
        var ia = mapOrder.indexOf(a), ib = mapOrder.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      }).forEach(function (fk) {
        var o = g.fields[fk], oa = aggOf(o.logs);
        rowHtml += '<tr class="mrl-field-row">' +
          '<td style="padding-left:34px;white-space:nowrap">' + E(o.name) + '</td>' +
          '<td class="mono">' + oa.total + '</td>' +
          '<td class="mono">' + oa.open + '</td>' +
          '<td class="mono">' + oa.closed + '</td>' +
        '</tr>';
      });
    });
    var all = logs.filter(function (l) { return !!l.conflictRule; });
    var tot = aggOf(all);
    rowHtml += '<tr class="mrl-total-row">' +
      '<td><b>合计</b></td>' +
      '<td class="mono"><b>' + tot.total + '</b></td>' +
      '<td class="mono"><b>' + tot.open + '</b></td>' +
      '<td class="mono"><b>' + tot.closed + '</b></td>' +
    '</tr>';
    var scope = '<div class="mrl-rate" style="margin:0 0 8px">当前范围：' + E(analysisScopeText()) +
      '　·　口径：按命中的冲突检测规则归类，一条日志只计入它实际命中的那一类' +
      '　·　未解决冲突 <b>' + tot.open + '</b> 条　·　已解决 <b>' + tot.closed + '</b> 条' +
      '　·　无冲突的比对结果不属于错误原因，不计入本表</div>';
    return '<div class="panel"><div class="panel-header">错误原因分布（错误原因 → 字段类型）</div>' +
      '<div class="panel-body">' + scope +
      '<div class="table-wrap"><table class="data-table mrl-tbl mrl-dimtbl"><thead><tr>' +
      '<th>错误原因 / 字段类型</th><th>冲突条数</th><th>未解决</th><th>已解决</th>' +
      '</tr></thead><tbody>' +
      (ruleKeys.length ? rowHtml : '<tr><td colspan="4"><div class="mrl-empty">当前范围内没有命中冲突规则的日志</div></td></tr>') +
      '</tbody></table></div></div></div>';
  }

  /* ---------- 统计表导出 ----------
     导出的是「当前弹窗里正在看的那张统计表」本身，不是原始日志清单：
     一级（地区 / 错误原因）带小计、二级（机构 / 字段类型）缩进，末行合计，
     与页面所见一致，直接给汇报/留档用。 */
  function statsRows() {
    var head, rows = [], title;
    if (ST.af.dim === 'rule') {
      title = '错误原因分布（错误原因 → 字段类型）';
      head = ['错误原因', '字段类型', '冲突条数', '未解决', '已解决'];
      var logs = logsInScope();
      var ruleOrder = dictNames('rules'), byRule = {};
      logs.forEach(function (l) {
        var rn = l.conflictRule || '';
        if (!rn) return;
        if (!byRule[rn]) byRule[rn] = { name: rn, logs: [], fields: {}, fieldOrder: [] };
        var g = byRule[rn];
        g.logs.push(l);
        var ft = l.fieldType || '—';
        if (!g.fields[ft]) { g.fields[ft] = { name: ft, logs: [] }; g.fieldOrder.push(ft); }
        g.fields[ft].logs.push(l);
      });
      Object.keys(byRule).forEach(function (k) { if (ruleOrder.indexOf(k) < 0) ruleOrder.push(k); });
      var mapOrder = dictNames('mappings');
      ruleOrder.filter(function (k) { return !!byRule[k]; }).forEach(function (rk) {
        var g = byRule[rk], ga = aggOf(g.logs);
        rows.push([g.name, ga.total, ga.open, ga.closed]);
        g.fieldOrder.slice().sort(function (a, b) {
          var na = g.fields[a].logs.length, nb = g.fields[b].logs.length;
          if (na !== nb) return nb - na;
          var ia = mapOrder.indexOf(a), ib = mapOrder.indexOf(b);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        }).forEach(function (fk) {
          var o = g.fields[fk], oa = aggOf(o.logs);
          rows.push(['　└ ' + o.name, oa.total, oa.open, oa.closed]);
        });
      });
      var tot = aggOf(logs.filter(function (l) { return !!l.conflictRule; }));
      rows.push(['合计', tot.total, tot.open, tot.closed]);
      head = ['错误原因 / 字段类型', '冲突条数', '未解决', '已解决'];
    } else {
      title = '冲突发生率（地区 → 机构）';
      head = ['地区 / 机构', '病例数', '冲突病例数', '冲突发生率'];
      var base = casesInScope(), allLogs = logsInScope();
      var conflictCaseIds = {};
      allLogs.forEach(function (l) { if (l.conflictStatus !== '无冲突') conflictCaseIds[l.caseId] = 1; });
      var byRegion = {};
      base.forEach(function (c) {
        var rg = c.region || '—', og = c.org || '—';
        if (!byRegion[rg]) byRegion[rg] = { name: rg, orgs: {}, cases: [] };
        byRegion[rg].cases.push(c);
        if (!byRegion[rg].orgs[og]) byRegion[rg].orgs[og] = { name: og, cases: [] };
        byRegion[rg].orgs[og].cases.push(c);
      });
      Object.keys(byRegion).sort().forEach(function (rk) {
        var r = byRegion[rk], ra = aggCases(r.cases, conflictCaseIds);
        rows.push([r.name, ra.total, ra.conflict, ra.rate.toFixed(2) + '%']);
        Object.keys(r.orgs).sort().forEach(function (ok) {
          var o = r.orgs[ok], oa = aggCases(o.cases, conflictCaseIds);
          rows.push(['　└ ' + o.name, oa.total, oa.conflict, oa.rate.toFixed(2) + '%']);
        });
      });
      var t = aggCases(base, conflictCaseIds);
      rows.push(['合计', t.total, t.conflict, t.rate.toFixed(2) + '%']);
    }
    return { title: title, head: head, rows: rows };
  }
  function exportStats() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var s = statsRows();
    if (!s.rows.length) { toast('当前统计维度没有数据可导出', 'error'); return; }
    var lines = [
      '# ' + s.title,
      '# 导出人：' + CURRENT_USER + '（模拟登录人）',
      '# 导出时间：' + nowStr(),
      '# 统计范围：' + analysisScopeText(),
      s.head.map(csvCell).join(',')
    ].concat(s.rows.map(function (r) { return r.map(csvCell).join(','); }));
    download('冲突统计表_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出统计表（' + (s.rows.length - 1) + ' 行明细 + 合计）');
  }

  /* ==================== 页面装配 ==================== */
  /* 内容只出「筛选条 + 内容 + 页脚说明」，页头（标题 / 页签 / 权限视角）由外壳持有。
     合并进「登记质控」后，本模块只负责 body，不再自己画标题和页签。 */
  function renderBody(view) {
    if (view) ST.view = view;
    var p = currentPerm();
    if (!p.view) {
      return '<div class="mrl-empty"><span class="big">当前角色「' + E(ST.role) + '」没有对账日志查看权限</span>' +
        '可在「规则与权限 ▸ 访问权限」调整该角色的查看权限，或用顶部「权限视角（模拟）」切换角色。</div>';
    }
    /* 2026-11-27：「对账配置」整块下线，本模块只剩卡级对账列表（work）。
       冲突统计改为工具栏弹窗，analysis 仅独立运行时可显式调用。
       2026-12-02：顶部加「我的待办 + 发起新审核」（整改工单闭环，card-audit-ticket.js）。 */
    var catHead = '';
    try { if (window.CAT && window.CAT.renderTodoBlock) catHead = window.CAT.renderTodoBlock(); } catch (e) {}
    return catHead + renderWorkFilter() + renderWork() + renderNote();
  }
  /* 独立运行（不挂外壳）时的整页渲染：仍保留页头，便于单模块自测 */
  function renderPage() {
    return '<div class="mrl-wrap">' + renderHead() + renderBody() + '</div>';
  }
  function refresh() {
    /* 嵌入外壳时，重绘权交给外壳：否则会把外壳的页头/页签一起覆盖掉 */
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
  function exportList() {
    var p = currentPerm();
    if (!p.export) { toast('当前角色没有导出权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = filteredList();
    if (!list.length) { toast('当前范围内没有记录可导出', 'error'); return; }
    var head = ['对账ID', '报告卡号', '患者姓名', '病例ID', '来源系统类型', '原始记录ID', '采集时间', '字段类型',
      '字段映射关系', '来源值', '主记录值', '冲突检测结果', '冲突检测规则', '冲突状态', '是否人工干预', '操作人', '处理时间', '处理原因'];
    var lines = [
      '# 多源数据对账日志清单',
      '# 导出人：' + CURRENT_USER + '（模拟登录人）',
      '# 导出时间：' + nowStr(),
      '# 导出范围：当前查询结果',
      '# 筛选条件：' + scopeText(),
      '# 记录数：' + list.length,
      head.map(csvCell).join(',')
    ].concat(list.map(function (l) {
      var j = joined(l);
      return [l.reconId, j.reportCardId, j.name, l.caseId, l.sourceType, l.sourceRecordId, l.collectTime,
        l.fieldType, l.fieldMapping, l.srcValue, l.caseValue, l.conflictDetail, l.conflictRule, l.conflictStatus,
        l.conflictStatus === '无冲突' ? '否' : (l.manual ? '是' : '否'), l.operator, l.handleTime, l.handleReason].map(csvCell).join(',');
    }));
    download('多源数据对账日志清单_' + stamp() + '.csv', lines.join('\r\n'));
    toast('已导出 ' + list.length + ' 条（表格清单，Excel 可直接打开）');
  }
  /* 一条日志的对外结构：字段名与 API 契约一致（JSON 导出按钮已下线，此映射保留给接口契约用）。 */
  function apiItems(list) {
    return list.map(function (l) {
      var j = joined(l);
      return {
        reconId: l.reconId,
        caseId: l.caseId,
        reportCardId: j.reportCardId,
        patientName: j.name,
        sourceType: l.sourceType,
        sourceRecordId: l.sourceRecordId,
        collectTime: l.collectTime,
        fieldType: l.fieldType,
        fieldMapping: l.fieldMapping,
        srcValue: l.srcValue,
        caseValue: l.caseValue,
        conflictDetect: {
          rule: l.conflictRule || null,
          detail: l.conflictDetail,
          status: l.conflictStatus
        },
        manual: !!l.manual,
        operator: l.operator === '—' ? null : (l.operator || null),
        handleTime: l.handleTime || null,
        handleReason: l.handleReason || null,
        handleHistory: (l.history || []).map(function (h) {
          return { status: h.conflictStatus, operator: h.operator, time: h.handleTime, reason: h.handleReason };
        }),
        caseRef: {
          org: j.org, region: j.region, cancer: j.cancer,
          diagnosis: j.diagnosis, diagnosisDate: j.diagnosisDate
        }
      };
    });
  }


  /* ---------- F13 冲突处理报告 ---------- */
  function openReport(id) {
    if (id === 'scope') { openScopeReport(); return; }
    var l = logOf(id);
    if (!l) { toast('未找到该对账日志', 'error'); return; }
    showReportOverlay('冲突处理报告 · ' + l.reconId, buildReportHtml(l), '冲突处理报告 ' + l.reconId);
  }
  function showReportOverlay(title, html, printTitle) {
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay';
    overlay.innerHTML = '<div class="cd-dialog" style="width:880px"><div class="cd-header">' +
      '<span>' + E(title) + '</span>' +
      '<span class="cd-close" data-mrl-close="1">×</span></div>' +
      '<div class="cd-body" style="background:#f3f6fa;padding:16px;max-height:72vh;overflow:auto">' +
        '<div style="width:794px;max-width:100%;margin:0 auto;background:#fff;border:1px solid #d8dee7;padding:26px 28px;' +
          'font-family:\'Microsoft YaHei\',sans-serif;font-size:12px;line-height:1.75;color:#1b2432">' + html + '</div>' +
      '</div>' +
      '<div style="padding:10px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px">' +
        '<button class="btn btn-ghost btn-sm" data-mrl-close="1">关闭</button>' +
        '<button class="btn btn-primary btn-sm" id="mrl-print">导出 PDF</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || (e.target.getAttribute && e.target.getAttribute('data-mrl-close'))) overlay.remove();
    });
    overlay.querySelector('#mrl-print').onclick = function () { printHtml(html, printTitle); };
    return overlay;
  }
  function openScopeReport() {
    var p = currentPerm();
    if (!p.resolve) { toast('当前角色没有生成处理报告的权限（可在「规则与权限 ▸ 访问权限（共用）」调整）', 'error'); return; }
    var list = logsInScope();
    if (!list.length) { toast('当前筛选范围内没有对账日志，无法生成报告', 'error'); return; }
    showReportOverlay('数据冲突处理报告 · 按当前筛选范围', buildScopeReportHtml(list), '数据冲突处理报告');
  }
  function buildScopeReportHtml(list) {
    var bd = 'border:1px solid #b9c2cd;padding:5px 7px;vertical-align:top;word-break:break-word';
    var th = ' style="' + bd + ';background:#eef2f7;text-align:left;font-weight:600;white-space:nowrap"';
    var h2 = function (t) { return '<h2 style="font-size:13px;margin:16px 0 6px;padding-left:7px;border-left:3px solid #3d5a80">' + E(t) + '</h2>'; };
    var rows = list.map(function (l) { return joined(l); });
    var byStatus = {}, byOperator = {}, bySource = {}, closed = 0, open = 0;
    rows.forEach(function (j) {
      var s = j.conflictStatus;
      byStatus[s] = (byStatus[s] || 0) + 1;
      bySource[j.sourceType] = (bySource[j.sourceType] || 0) + 1;
      if (s === '存在冲突') open += 1;
      else if (s === '已解决') { closed += 1; byOperator[j.operator] = (byOperator[j.operator] || 0) + 1; }
    });
    var conflict = open + closed;
    var statRows = [
      ['报告范围', analysisScopeText()],
      ['对账日志条数', list.length + ' 条'],
      ['冲突条数 / 其中已解决', conflict + ' / ' + closed + ' 条'],
      ['未解决冲突', open + ' 条'],
      ['人工干预条数', rows.filter(function (j) { return j.manual; }).length + ' 条'],
      ['冲突解决率', (conflict ? (closed / conflict * 100).toFixed(2) : '0.00') + '%（已解决 ÷ 冲突条数）'],
      ['报告生成人', CURRENT_USER],
      ['报告生成时间', nowStr()]
    ].map(function (kvp) {
      return '<tr><th' + th + ' style="' + bd + ';background:#eef2f7;width:180px">' + E(kvp[0]) + '</th>' +
        '<td style="' + bd + '">' + E(kvp[1]) + '</td></tr>';
    }).join('');
    var statusOrder = dictNames('statuses');
    var statusRows = Object.keys(byStatus).sort(function (a, b) {
      var ia = statusOrder.indexOf(a), ib = statusOrder.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + byStatus[k] + '</td>' +
        '<td style="' + bd + '">' + (list.length ? (byStatus[k] / list.length * 100).toFixed(2) : '0.00') + '%</td></tr>';
    }).join('');
    var srcKeys = Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a]; });
    var srcRows = srcKeys.map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + bySource[k] + '</td>' +
        '<td style="' + bd + '">' + (list.length ? (bySource[k] / list.length * 100).toFixed(2) : '0.00') + '%</td></tr>';
    }).join('');
    var opKeys = Object.keys(byOperator).sort(function (a, b) { return byOperator[b] - byOperator[a]; });
    var opRows = opKeys.length ? opKeys.map(function (k) {
      return '<tr><td style="' + bd + '">' + E(k) + '</td><td style="' + bd + '">' + byOperator[k] + '</td>' +
        '<td style="' + bd + '">' + (closed ? (byOperator[k] / closed * 100).toFixed(2) : '0.00') + '%</td></tr>';
    }).join('') : '<tr><td colspan="3" style="' + bd + ';color:#8a2533">该范围内暂无已解决冲突，处理人为空</td></tr>';
    var detailRows = rows.map(function (j) {
      return '<tr>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.reconId) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.name) + '</td>' +
        '<td style="' + bd + '">' + E(j.sourceType) + '</td>' +
        '<td style="' + bd + '">' + E(j.fieldType) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.conflictStatus) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.operator) + '</td>' +
        '<td style="' + bd + ';white-space:nowrap">' + E(j.handleTime || '—') + '</td>' +
        '<td style="' + bd + '">' + E(j.handleReason || '—') + '</td>' +
      '</tr>';
    }).join('');
    var histRows = [];
    rows.forEach(function (j) {
      (j.history || []).forEach(function (h) {
        histRows.push({ reconId: j.reconId, name: j.name, status: h.conflictStatus, op: h.operator, at: h.handleTime, reason: h.handleReason });
      });
    });
    histRows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    var histTable = histRows.length
      ? '<table style="border-collapse:collapse;width:100%;font-size:11.5px"><thead><tr>' +
        '<th' + th + '>对账ID</th><th' + th + '>患者</th><th' + th + '>冲突状态</th>' +
        '<th' + th + '>处理人</th><th' + th + '>处理时间</th><th' + th + '>处理原因</th></tr></thead><tbody>' +
        histRows.map(function (h) {
          return '<tr><td style="' + bd + '">' + E(h.reconId) + '</td><td style="' + bd + '">' + E(h.name) +
            '</td><td style="' + bd + '">' + E(h.status) + '</td><td style="' + bd + '">' + E(h.op) +
            '</td><td style="' + bd + '">' + E(h.at) + '</td><td style="' + bd + '">' + E(h.reason || '—') + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<div style="font-size:11.5px;color:var(--muted)">该范围内暂无人工处理记录；当前冲突状态均由上游对账结果写入。</div>';
    return '<h1 style="font-size:18px;text-align:center;margin:0 0 14px">多源数据冲突处理报告</h1>' +
      '<div style="border:1px solid #d8dee7;background:#f7f9fc;padding:8px 12px;margin-bottom:12px;font-size:11.5px;line-height:1.9">' +
        '数据来源：多源数据对账日志　·　统计口径：冲突条数 ÷ 对账条数，已解决计入历史冲突　·　原型演示数据' +
      '</div>' +
      h2('一、报告范围与处理进度') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px">' + statRows + '</table>' +
      h2('二、按冲突状态分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">冲突状态</th><th' + th + '>条数</th><th' + th + '>占比</th>' +
        '</tr></thead><tbody>' + statusRows + '</tbody></table>' +
      h2('三、按来源系统分布') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">来源系统</th><th' + th + '>对账条数</th><th' + th + '>占比</th>' +
        '</tr></thead><tbody>' + srcRows + '</tbody></table>' +
      h2('四、按处理人工作量') +
      '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
        '<th' + th + ' style="width:42%">处理人</th><th' + th + '>已解决条数</th><th' + th + '>占已解决比例</th>' +
        '</tr></thead><tbody>' + opRows + '</tbody></table>' +
      h2('五、冲突处理明细（含处理人 / 时间 / 原因）') +
      '<table style="border-collapse:collapse;width:100%;font-size:11px;table-layout:fixed">' +
      '<colgroup><col style="width:12%"><col style="width:7%"><col style="width:11%"><col style="width:11%">' +
        '<col style="width:8%"><col style="width:7%"><col style="width:16%"><col style="width:28%"></colgroup>' +
      '<thead><tr>' +
        '<th' + th + '>对账ID</th><th' + th + '>患者</th><th' + th + '>来源系统</th><th' + th + '>字段类型</th>' +
        '<th' + th + '>冲突状态</th><th' + th + '>处理人</th><th' + th + '>处理时间</th><th' + th + '>处理原因</th>' +
        '</tr></thead><tbody>' + detailRows + '</tbody></table>' +
      h2('六、处理记录流水（多次处理留痕）') +
      histTable +
      '<div style="margin-top:26px;display:flex;justify-content:flex-end;gap:40px;font-size:12px">' +
        '<span>制表人：' + E(CURRENT_USER) + '</span><span>审核人：</span><span>日期：' + E(nowStr().slice(0, 10)) + '</span></div>';
  }
  function buildReportHtml(l) {
    var j = joined(l);
    var bd = 'border:1px solid #b9c2cd;padding:6px 8px;vertical-align:top;word-break:break-word';
    var row = function (k, v) {
      return '<tr><th style="' + bd + ';background:#eef2f7;text-align:left;width:130px">' + E(k) + '</th>' +
        '<td style="' + bd + '">' + (v == null || v === '' ? '—' : E(v)) + '</td></tr>';
    };
    return '<h1 style="font-size:18px;text-align:center;margin:0 0 14px">多源数据冲突处理报告</h1>' +
      '<div style="border:1px solid #d8dee7;background:#f7f9fc;padding:8px 12px;margin-bottom:12px;font-size:12px;line-height:1.9">' +
        '<div>报告生成时间：' + E(new Date().toLocaleString('zh-CN', { hour12: false })) + '</div>' +
        '<div>数据来源：多源数据对账日志（对账ID ' + E(l.reconId) + '）　·　原型演示数据</div>' +
      '</div>' +
      '<h2 style="font-size:13px;margin:0 0 6px;padding-left:7px;border-left:3px solid #3d5a80">一、对账与关联信息</h2>' +
      '<table style="border-collapse:collapse;width:100%;font-size:12px;margin-bottom:14px">' +
        row('对账ID', l.reconId) + row('报告卡号', j.reportCardId) + row('病例ID', l.caseId) + row('患者姓名', j.name) +
        row('机构', j.org) + row('地区', j.region) + row('癌种', j.cancer) +
        row('来源系统类型', l.sourceType) + row('原始记录ID', l.sourceRecordId) + row('采集时间', l.collectTime) +
        row('字段类型', l.fieldType) + row('字段映射关系', l.fieldMapping) +
      '</table>' +
      '<h2 style="font-size:13px;margin:0 0 6px;padding-left:7px;border-left:3px solid #3d5a80">二、冲突检测事实</h2>' +
      '<table style="border-collapse:collapse;width:100%;font-size:12px;margin-bottom:14px">' +
        row('来源值', l.srcValue === '' ? '（空）' : l.srcValue) +
        row('主记录值', l.caseValue) +
        row('冲突检测结果', l.conflictDetail) +
        row('冲突检测规则', l.conflictRule || '未命中规则') +
      '</table>' +
      '<h2 style="font-size:13px;margin:0 0 6px;padding-left:7px;border-left:3px solid #3d5a80">三、处理情况</h2>' +
      '<table style="border-collapse:collapse;width:100%;font-size:12px">' +
        row('冲突状态', l.conflictStatus) +
        row('是否人工干预', l.manual ? '是' : '否') +
        row('处理人', l.operator) +
        row('处理时间', l.handleTime) +
        row('处理原因', l.handleReason || (l.conflictStatus === '存在冲突' ? '待处理，暂无处理记录' : '无冲突，无需处理')) +
      '</table>' +
      (l.conflictStatus === '存在冲突'
        ? '<div style="margin-top:8px;font-size:11.5px;color:#8a2533">该日志仍为「存在冲突」，尚无处理结果；可在对账日志列表行内「标记」弹窗中标记冲突状态。</div>'
        : '') +
      ((l.history && l.history.length)
        ? '<h2 style="font-size:13px;margin:14px 0 6px;padding-left:7px;border-left:3px solid #3d5a80">四、处理记录</h2>' +
          '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' +
          '<th style="' + bd + ';background:#eef2f7;text-align:left;width:110px">冲突状态</th>' +
          '<th style="' + bd + ';background:#eef2f7;text-align:left;width:90px">处理人</th>' +
          '<th style="' + bd + ';background:#eef2f7;text-align:left;width:150px">处理时间</th>' +
          '<th style="' + bd + ';background:#eef2f7;text-align:left">处理原因</th></tr></thead><tbody>' +
          l.history.map(function (h) {
            return '<tr><td style="' + bd + '">' + E(h.conflictStatus) + '</td><td style="' + bd + '">' + E(h.operator) +
              '</td><td style="' + bd + '">' + E(h.handleTime) + '</td><td style="' + bd + '">' + (h.handleReason ? E(h.handleReason) : '—') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '') +
      '<div style="margin-top:26px;display:flex;justify-content:flex-end;gap:40px;font-size:12px">' +
        '<span>制表人：</span><span>审核人：</span><span>日期：</span></div>';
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

  /* ==================== 事件委托 ==================== */
  function onAction(act) {
    var parts = act.split(':'), cmd = parts[1];
    var p = currentPerm();

    /* 2026-11-27：config（对账配置）已下线，只接受 work */
    if (cmd === 'view') { ST.view = 'work'; ST.page = 1; refresh(); return; }
    if (cmd === 'reset') {
      ST.filters = { caseId: '', sourceType: '', conflictType: '', conflictStatus: '',
        auditStatus: '', timeDim: 'collect', collectStart: '', collectEnd: '' };
      ST.page = 1; refresh(); return;
    }
    if (cmd === 'areset') {
      ST.af = { dim: ST.af.dim, org: '', region: '', cancer: '', year: '' };
      ST.page = 1; refresh();
      toast('已重置分析筛选条件');
      return;
    }
    if (cmd === 'adim') {
      /* 切换统计维度：地区→机构（默认）或 错误原因→字段类型。
         弹窗开着时必须就地重画弹窗正文，否则页面上什么都不会变，看起来像「点了没反应」。 */
      ST.af.dim = parts[2] === 'rule' ? 'rule' : 'org';
      if (refreshStatsModal()) return;
      refresh();
      return;
    }
    if (cmd === 'srctoggle') {
      var sk = decodeURIComponent(parts.slice(2).join(':'));
      ST.collapsed = ST.collapsed || {};
      if (ST.collapsed[sk]) delete ST.collapsed[sk];
      else ST.collapsed[sk] = 1;
      /* 弹窗内点展开/收起同理：必须就地重画弹窗正文 */
      if (refreshStatsModal()) return;
      refresh();
      return;
    }
    if (cmd === 'case') {
      ST.filters.caseId = parts.slice(2).join(':');
      ST.page = 1;
      var ovs = document.querySelectorAll('.cd-overlay');
      for (var oi = 0; oi < ovs.length; oi++) ovs[oi].remove();
      refresh();
      toast('已定位病例 ' + ST.filters.caseId);
      return;
    }
    /* 报告卡ID 跳转：报告卡列表 ▸ 该卡详情页（先关掉挂着的弹窗，否则会盖在详情页上） */
    if (cmd === 'card') {
      var cid = parts.slice(2).join(':');
      var ovc = document.querySelectorAll('.cd-overlay');
      for (var ci = 0; ci < ovc.length; ci++) ovc[ci].remove();
      openCardDetailById(cid);
      return;
    }
    /* 病例ID 跳转：上报数据管理 ▸ 该卡对应源数据的详情页（找不到就按患者定位列表） */
    if (cmd === 'src') {
      var caseIdArg = parts.slice(2).join(':');
      var cc = caseOf(caseIdArg) || {};
      var ovs2 = document.querySelectorAll('.cd-overlay');
      for (var si = 0; si < ovs2.length; si++) ovs2[si].remove();
      openSourceOfCard(cc.reportCardId || '', cc.name || '');
      return;
    }
    if (cmd === 'uncase') {
      /* 只解除病例限定，保留来源系统 / 状态 / 时间等其他筛选条件 */
      ST.filters.caseId = ''; ST.page = 1; refresh(); return;
    }
    /* 冲突统计：统计不占列表版面，点按钮弹窗看（原独立分析页的统计口径全保留） */
    if (cmd === 'stats') { openStatsModal(); return; }
    /* 卡级「审核」：弹窗给结论（已审核通过 / 驳回 / 退回未审核），写入审核记录 */
    if (cmd === 'audit') { openAuditModal(parts.slice(2).join(':')); return; }
    if (cmd === 'auditSubmit') { submitAudit(parts.slice(2).join(':')); return; }
    if (cmd === 'page') { ST.page = Number(parts[2]) || 1; refresh(); return; }
    if (cmd === 'report') { openReport(parts[2]); return; }
    if (cmd === 'export') {
      /* 2026-11-27：「导出结构化（JSON）」按钮已下线，导出只剩清单 CSV 与统计表两种 */
      if (parts[2] === 'list') exportList();
      else if (parts[2] === 'stats') exportStats();
      return;
    }
    /* dict / dictgroup / runapi / copyapi / tab 五个分支已随「对账配置」下线删除（2026-11-27） */
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-mrl]') : null;
    if (!el) return;
    var act = el.getAttribute('data-mrl') || '';
    if (act.indexOf('mrl:') !== 0) return;
    e.preventDefault();
    onAction(act);
  });
  var caseIdTimer = null;
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var f = el.getAttribute('data-mrl-filter');
    var af = el.getAttribute('data-mrl-afilter');
    if (af) { ST.af[af] = el.value; ST.page = 1; refresh(); return; }
    if (f === 'sourceType' || f === 'conflictType' || f === 'conflictStatus' || f === 'auditStatus') {
      ST.filters[f] = el.value;
      ST.page = 1; refresh(); return;
    }
    if (f === 'timeDim') {
      /* 切换时间维度：不清空已填的起止日期（用户往往是想换算一下同一区间），
         只重算列表，并把标签换成对应的「采集起止 / 审核起止」。 */
      ST.filters.timeDim = el.value === 'audit' ? 'audit' : 'collect';
      ST.page = 1; refresh(); return;
    }
    if (f === 'collectStart' || f === 'collectEnd') {
      ST.filters[f] = el.value;
      ST.page = 1; refresh(); return;
    }
    if (f === 'role') {
      ST.role = el.value; refresh();
      toast('已切换为「' + el.value + '」，访问权限按矩阵即时生效');
      return;
    }
    var pm = el.getAttribute('data-mrl-perm');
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
    if (!el || !el.getAttribute || el.getAttribute('data-mrl-filter') !== 'caseId') return;
    clearTimeout(caseIdTimer);
    var v = el.value;
    caseIdTimer = setTimeout(function () {
      ST.filters.caseId = v; ST.page = 1; refresh();
      var again = document.querySelector('[data-mrl-filter="caseId"]');
      if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch (ex) {} }
    }, 320);
  });

  /* ==================== 菜单注入 + 路由接管 ==================== */
  /* 合并后菜单由外壳（reg-qc-hub.js）统一注入：本模块不再自己加菜单项，
     否则「多源数据对账日志」会作为独立入口与「登记质控」并存。 */
  function injectMenu() {
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    if (typeof menuData === 'undefined' || !menuData) return;
    /* 入口位置：必须在「质控管理」子项的最前 3 位内。
       该组有 15 个子项，排在末尾会落到侧栏滚动区以外，用户展开菜单也看不到。 */
    var TOP_N = 3;
    var g = null;
    for (var i = 0; i < menuData.length; i++) if (menuData[i] && menuData[i].id === 'quality-control') { g = menuData[i]; break; }
    if (g) {
      g.children = g.children || [];
      var at = -1;
      g.children.forEach(function (c, idx) { if (c.id === PAGE) at = idx; });
      if (at < 0) {
        g.children.unshift({ id: PAGE, label: '多源数据对账日志' });
      } else if (at >= TOP_N) {
        /* 已存在但被排到后面（其它模块重排过 menuData）→ 提回最前 */
        var item = g.children.splice(at, 1)[0];
        g.children.unshift(item);
      }
    } else {
      menuData.push({ id: PAGE, label: '多源数据对账日志', icon: '●' });
    }
    if (typeof roleMenuTree !== 'undefined' && roleMenuTree && roleMenuTree.length) {
      for (var k = 0; k < roleMenuTree.length; k++) {
        if (roleMenuTree[k] && roleMenuTree[k].group === '审核质控') {
          if (!roleMenuTree[k].children.some(function (c) { return c.id === PAGE; })) {
            roleMenuTree[k].children.unshift({ id: PAGE, label: '多源数据对账日志' });
          }
          break;
        }
      }
    }
  }
  injectMenu();

  function go(id) {
    var sid = String(id);
    if (sid.indexOf(PAGE + '|') === 0) {
      var tail = sid.slice(PAGE.length + 1);
      if (tail) { ST.filters.caseId = tail; ST.view = 'work'; ST.page = 1; }
    }
    /* 合并后本页由「登记质控」外壳承载：路由交给外壳，自己不重绘整页 */
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) {
      if (typeof window.QC_HUB.route === 'function') window.QC_HUB.route(sid);
      else if (typeof window.QC_HUB.open === 'function') window.QC_HUB.open('recon');
      return;
    }
    var box = document.getElementById('pageContainer');
    if (box) box.innerHTML = renderPage();
    injectCss();
    if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE);
    if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE);
    if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
    var mc = document.getElementById('mainContent');
    if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
  }
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    var sid = String(id);
    if (sid === PAGE || sid.indexOf(PAGE + '|') === 0) return go(sid);
    return baseRender.apply(this, arguments);
  };

  /* 深链：外壳在时全部交给外壳解析，避免两处同时改 #pageContainer */
  document.addEventListener('DOMContentLoaded', function () {
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) go(h);
  });
  window.addEventListener('hashchange', function () {
    if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) return;
    var h = '';
    try { h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) {}
    if (h === PAGE || h.indexOf(PAGE + '|') === 0) go(h);
  });

  /* 全局出口：供其它模块「从病例带参进入对账日志」 */
  /* MRL_API：审核侧（registration-qc.js）与本模块之间的状态闭环接口。
     · resolveByCase(caseId, reason, operator)  审核通过时把该卡所有「存在冲突」
       日志置为「已解决」并留痕（对账事实字段不动），返回处理条数
     · auditStatusOf(caseId)                    该卡最新审核状态（RQC_API 派生，只读）
     · jumpToAudit(caseId)                      限定到该病例（审核记录已并入行内审核弹窗） */
  window.MRL_API = {
    /* 演示重置（2026-12-21）：这些病例的对账日志还原到确定性种子，
       撤销演示审核联动产生的「已解决」等内存外副作用；其它数据不动。 */
    resetDemoCases: function (caseIds) {
      var ids = {};
      (caseIds || []).forEach(function (id) { ids[String(id)] = 1; });
      if (!Object.keys(ids).length) return false;
      var fresh = buildSeed().logs.filter(function (l) { return ids[String(l.caseId)]; });
      DB.logs = DB.logs.filter(function (l) { return !ids[String(l.caseId)]; }).concat(fresh);
      save();
      return true;
    },
    resolveByCase: function (caseId, reason, operator) {
      var n = 0, at = nowStr();
      DB.logs.forEach(function (l) {
        if (l.caseId !== caseId || l.conflictStatus !== '存在冲突') return;
        l.history = l.history || [];
        l.history.push({ conflictStatus: '已解决', operator: operator || CURRENT_USER, handleTime: at, handleReason: reason || '审核通过，以主记录为准' });
        l.conflictStatus = '已解决';
        l.manual = true;
        l.operator = operator || CURRENT_USER;
        l.handleTime = at;
        l.handleReason = reason || '审核通过，以主记录为准';
        n += 1;
      });
      if (n) save();
      return n;
    },
    auditStatusOf: auditStatusOf,
    /* 2026-12-04：审核记录页签已下线，审核记录在对账行「审核 / 审核中」弹窗里；
       这里保留接口，改为把病例限定到错卡对账页（旧调用不会 404）。 */
    jumpToAudit: function (caseId) {
      if (window.QC_HUB && window.QC_HUB.go) window.QC_HUB.go('recon', { caseId: caseId || '' });
    }
  };
  window.MRL = {
    pageId: PAGE,
    state: ST,
    db: function () { return DB; },
    render: renderPage,
    /* 合并后的对外接口：外壳（reg-qc-hub.js）只调这几个，不碰内部实现 */
    renderBody: renderBody,
    injectCss: injectCss,
    setView: function () { ST.view = 'work'; ST.page = 1; },
    setRole: function (r) { if (r) ST.role = r; },
    role: function () { return ST.role; },
    view: function () { return ST.view; },
    jump: function (caseId) {
      ST.filters.caseId = caseId || '';
      ST.view = 'work'; ST.page = 1;
      if (window.QC_HUB && window.QC_HUB.embedded && window.QC_HUB.embedded()) {
        if (typeof window.QC_HUB.open === 'function') window.QC_HUB.open('recon');
        return;
      }
      if (typeof window.navigateTo === 'function') window.navigateTo(PAGE + (caseId ? '|' + caseId : ''));
      else go(PAGE + (caseId ? '|' + caseId : ''));
    }
  };
})();
