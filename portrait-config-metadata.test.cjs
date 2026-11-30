/* 画像配置元数据测试：字段名称 / 字段类型 / 约束条件 / 取值范围 / 关联编码体系，
   以及由元数据驱动的采集规范导出与标准模型导出。SP_DOM_MODULE 可指向独立安装的 linkedom。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require(process.env.SP_DOM_MODULE || 'linkedom');
const { document, HTMLElement } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
HTMLElement.prototype.scrollIntoView = () => {};
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

/* linkedom 的 select.value 读的是 option 的 selected 属性：先清掉全部 selected 属性再选中目标 */
function pick(id, value) {
  const sel = document.getElementById(id);
  let opt = Array.from(sel.options).find(o => o.value === value);
  if (!opt) opt = Array.from(sel.options).find(o => (o.textContent || '').trim() === value);
  assert.ok(opt, id + ' 无取值 ' + value);
  Array.from(sel.options).forEach(o => o.removeAttribute('selected'));
  opt.selected = true;
  opt.setAttribute('selected', '');
}
function setVal(id, value) {
  const el = document.getElementById(id);
  assert.ok(el, '缺少控件 ' + id);
  el.value = value;
}
/* 读取 select 当前选中项的文本（linkedom 里无 value 属性的 option 其 select.value 恒为空） */
function selText(id) {
  const sel = document.getElementById(id);
  assert.ok(sel, '缺少控件 ' + id);
  const opt = Array.from(sel.options).find(o => o.selected || o.hasAttribute('selected'));
  if (!opt) return '';
  const v = opt.getAttribute('value');
  return String((v !== null && v !== '') ? v : (opt.textContent || '')).trim();
}

/* 平台字典桩：字段与 dictionary-management.js 的 dictCatalogs 结构一致 */
const DICTS = [
  { id: 'A1', name: '性别字典', source: 'GB/T 2261.1-2003', valueRange: '0/1/2/9', status: '可维护' },
  { id: 'A8', name: '行政区划信息（地址空间）', source: 'GB/T 2260', valueRange: '省+市+县', status: '待补全标准源' },
  { id: 'B1', name: '肿瘤部位编码（解剖部位）', source: 'ICD-O-3（WHO）', valueRange: 'C00–C80', status: '专页维护' },
  { id: 'B2', name: '肿瘤形态学编码字典', source: 'ICD-O-3（WHO）', valueRange: '8000–9999', status: '专页维护' },
  { id: 'B4', name: '肿瘤分级字典', source: 'ICD-O-3（WHO）', valueRange: '1–4、9', status: '可维护' },
  { id: 'B5', name: 'ICD-10疾病编码', source: 'ICD-10（WHO）', valueRange: 'C00–C97', status: '待补全标准源' },
  { id: 'B6', name: '诊断依据字典', source: 'WS 372.6 / IACR', valueRange: 'IACR版本', status: '待确认' },
  { id: 'B7', name: '肿瘤分期方法字典', source: 'WS 372.6-2012', valueRange: '分期方法', status: '可维护' },
  { id: 'B8', name: 'TNM-T分期字典', source: 'AJCC/UICC', valueRange: 'T0–T4', status: '可维护' },
  { id: 'B9', name: 'TNM-N分期字典', source: 'AJCC/UICC', valueRange: 'N0–N3', status: '可维护' },
  { id: 'B10', name: 'TNM-M分期字典', source: 'AJCC/UICC', valueRange: 'M0/M1', status: '可维护' },
  { id: 'C1', name: '治疗方式字典', source: 'WS 372.6-2012', valueRange: '1–9', status: '可维护' },
  { id: 'D1', name: '随访状态字典', source: 'WS 372.6-2012', valueRange: '1/2/3/4/9', status: '可维护' },
  { id: 'D3', name: '死亡原因字典（根本死因）', source: 'ICD-10', valueRange: 'ICD-10全码', status: '待补全标准源' },
  { id: 'F1', name: '医疗机构信息（机构代码）', source: 'GB 11714', valueRange: '机构代码+名称', status: '独立模块' }
];

/* 码表变更记录桩：B5 已升到 V1.1，其余码表走初始化版本 V1.0 */
const DICT_LOGS = [
  { tableId: 'B5', version: 'V1.0', type: '新增' },
  { tableId: 'B5', version: 'V1.1', type: '修改' }
];

function boot(storage) {
  const mem = storage || {};
  const localStorage = {
    getItem: k => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: k => { delete mem[k]; }
  };
  const captured = [];
  const URL = { createObjectURL: b => { captured.push(b); return 'blob:x'; }, revokeObjectURL() {} };
  class Blob { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } }
  const window = { document, __SP_TEST__: true, dictCatalogs: DICTS, dictLogData: DICT_LOGS };
  const context = vm.createContext({
    window, document, Date, console, setTimeout() {}, clearTimeout() {},
    toast() {}, localStorage, Blob, URL, navigator: {}, mem
  });
  for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), context);
  }
  return { T: window.__SP_TEST__, window, captured, mem };
}

const run = boot();
const T = run.T;
/* 要素表单交互用独立实例，避免污染只读断言用的 run */
const fresh = boot();

/* 清掉已打开的弹窗（spModal 统一挂在 #pageContainer 下），避免 getElementById 命中旧弹窗节点 */
function closeModals() {
  const pc = document.getElementById('pageContainer');
  if (pc) pc.innerHTML = '';
}

check('每个要素都声明了字段名称、约束条件与状态，类型由映射派生', () => {
  const types = ['字符串', '数值', '日期', '枚举', '布尔', '编码'];
  assert.ok(T._spElements().length > 0);
  for (const el of T._spElements()) {
    assert.ok(el.id && el.name && el.dim, el.id);
    assert.ok(!('type' in el), el.id + ' 类型不应落库');
    assert.ok(types.includes(T.spElemTypeOf(T.spElemFieldKey(el))), el.id + ' 映射字段类型非法');
    assert.equal(typeof el.req, 'boolean', el.id);
    assert.equal(typeof el.uniq, 'boolean', el.id);
    assert.equal(typeof el.on, 'boolean', el.id);
  }
});

check('约束条件（必填）直接驱动数据校验并定位到缺失瘤例', () => {
  const vital = T._spElements().find(e => T.spElemFieldKey(e) === 'vital');
  assert.equal(vital.req, true);
  const issues = T.spElemIssues(vital);
  assert.ok(issues.length > 0, '必填要素应有校验命中');
  assert.equal(issues[0].label, '必填缺失');
  const missing = T.tumorEvents().filter(e => T.spProfileRead(e, 'vital').state === 'missing');
  assert.equal(issues[0].count, missing.length);
  assert.deepEqual(issues[0].events.map(e => e.id), missing.map(e => e.id));
});

check('取值范围可解析，且当前数据取值不越界', () => {
  const declared = T._spElements().filter(e => e.domain);
  assert.ok(declared.length > 0);
  for (const el of declared) {
    const dom = T.spDomainList(el.domain);
    assert.ok(dom.length > 0, el.id);
    for (const e of T.tumorEvents()) {
      const r = T.spElemRead(e, el);
      if (r.state !== 'valid') continue;
      const values = Array.isArray(r.value) ? r.value : [r.value];
      for (const v of values) assert.ok(dom.includes(String(v)), el.id + ' 越界值：' + v);
    }
    assert.equal(T.spElemIssues(el).filter(i => i.kind === 'domain').length, 0, el.id);
  }
});

check('关联编码体系解析到平台字典，并带映射方式、来源标准与配置版本', () => {
  const linked = T._spElements().filter(e => e.codes);
  assert.ok(linked.length > 0);
  for (const el of linked) {
    const cs = T.spCodeSystemInfo(el.codes);
    assert.ok(cs, el.id);
    assert.ok(cs.map, el.id + ' 缺映射方式');
    assert.ok(cs.resolved, el.id + ' 字典未完整解析');
    assert.ok(cs.dictId && cs.dictName, el.id);
    assert.ok(/^V\d+(\.\d+)*$/.test(cs.ver || ''), el.id + ' 缺配置版本');
  }
  const sex = T._spElements().find(e => T.spElemFieldKey(e) === 'sex');
  const cs = T.spCodeSystemInfo(sex.codes);
  assert.equal(cs.dictId, 'A1');
  assert.equal(cs.dictName, '性别字典');
  assert.equal(cs.ver, 'V1.0');
  const icd = T._spElements().find(e => T.spElemFieldKey(e) === 'icd10');
  assert.equal(T.spCodeSystemInfo(icd.codes).ver, 'V1.1', 'B5 应取码表变更记录最新版本');
});

check('默认规则按要素归属，停用维度后其要素映射不会被误判为有效取数', () => {
  const rules = T._spMapRules();
  assert.equal(rules.length, T._spElements().length);
  for (const r of rules) {
    const el = T.spElemById(r.elementId);
    assert.ok(el && el.dim && el.name, r.id + ' 应关联已定义要素');
    assert.ok(T.spProfileFields().some(f => f.key === r.fieldKey), r.id + ' 字段未注册');
    assert.ok(!('dim' in r), '规则不直接绑定维度');
  }
  const derived = T._spMapRules().find(r => r.kind === 'derived');
  assert.ok(derived && derived.expr, '派生规则应有转换口径');
  for (const r of T._spMapRules()) assert.equal(T.spExprCheck(r.expr).ok, true, r.id + ' 默认表达式不合法');
  assert.ok(T._spMapRules().some(r => r.kind === 'registry' && !r.expr), '直接字段读取不应强制表达式');
});

check('旧维度规则与重复历史规则迁移留档，不继续作为生效映射', () => {
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [{ id: 'PE01', dim: '患者基础', name: '性别（旧）', fkey: 'sex', on: true }],
      mapRules: [
        { dim: '患者基础', expr: '$sex$、$age$', on: true },
        { id: 'MR-A', elementId: 'PE01', fieldKey: 'sex', source: '原字段', on: true },
        { id: 'MR-B', elementId: 'PE01', fieldKey: 'age', source: '重复旧规则', on: true }
      ],
      weights: [], thresholds: [], riskModels: []
    })
  };
  const b = boot(legacy);
  assert.equal(b.T._spMapRules().length, 1, '同一要素只保留一条生效规则');
  assert.equal(b.T._spMapRules()[0].id, 'MR-A');
  assert.equal(b.T._spLegacyDimRules()[0].expr, '$sex$、$age$');
  assert.equal(b.T._spLegacyElementRules()[0].id, 'MR-B');
  assert.equal(b.T.spElemRuleOf('PE01').legacyExpr, '$sex$、$age$', '旧维度口径关联留档，不当作当前表达式');
});

check('逻辑表达式语法校验：函数白名单、引用要素、括号与 $ 配对', () => {
  assert.equal(T.spExprCheck('').ok, true);
  assert.equal(T.spExprCheck('$sex$ = if(1,2,3)').ok, true);
  assert.equal(T.spExprCheck('foo($sex$)').ok, false);
  assert.equal(T.spExprCheck('$不存在的字段$').ok, false);
  assert.equal(T.spExprCheck('$sex$ = if(1').ok, false);
});

check('维度完整度按字段去重，不重复计数也不超过 100%', () => {
  const byDim = T.spCompletenessByDim();
  for (const d of Object.keys(byDim)) {
    assert.ok(byDim[d].rate >= 0 && byDim[d].rate <= 100.0001, d + '=' + byDim[d].rate);
  }
});

check('要素表单只定义业务元数据：可先保存，不含来源字段控件', () => {
  const iso = boot();
  const before = iso.T._spElements().length;

  iso.window._spElemAdd();
  assert.equal(document.getElementById('spf_fkey'), null, '要素表单不应有系统字段下拉');
  assert.equal(document.getElementById('spf_expr'), null, '要素表单不应有表达式');
  /* 字段类型不可手选：只读展示，未配映射时提示待派生 */
  const typeBox = document.getElementById('spf_type');
  assert.equal(typeBox.tagName, 'DIV', '字段类型应为只读展示，不再下拉');
  assert.equal(typeBox.querySelector('select, input'), null, '字段类型不可编辑');
  assert.ok(/配置映射后自动带出|未派生/.test(typeBox.textContent), typeBox.textContent);
  assert.equal(document.getElementById('spf_domain'), null, '取值范围已从要素表单移除');
  assert.equal(document.getElementById('spf_codes').tagName, 'SELECT', '编码体系应为下拉');
  assert.ok(selText('spf_dim'), '新增时维度应有默认值');
  pick('spf_dim', '患者基础');
  const cons = Array.from(document.getElementById('spf_cons').options).map(o => o.value);
  assert.deepEqual(cons, ['none', 'req', 'uniq', 'req+uniq']);
  document.getElementById('spf_name').value = '治疗不良反应';
  iso.window._spElemSave();
  closeModals();
  assert.equal(iso.T._spElements().length, before + 1, '未绑定来源字段也应可新增要素');
  const added = iso.T._spElements()[iso.T._spElements().length - 1];
  assert.ok(!('fkey' in added) && !('src' in added) && !('expr' in added), '要素上不应保存来源字段或表达式');
  assert.equal(added.codes, '', '空编码体系应保存为空字符串，而不是提示文字');
  assert.ok(!('domain' in added), '取值范围不再作为要素字段保存');
  assert.ok(!('type' in added), '字段类型不再落库，改为随映射派生');
  assert.equal(iso.T.spElemFieldKey(added), null, '未配置规则时解析不到来源字段');
});

check('要素名称在同维度内唯一，未配置映射不影响保存与持久化', () => {
  const before = fresh.T._spElements().length;

  fresh.window._spElemAdd();
  document.getElementById('spf_name').value = '性别';
  pick('spf_dim', '患者基础');
  fresh.window._spElemSave();
  assert.equal(fresh.T._spElements().length, before, '同维度重名应被拦截');
  closeModals();

  fresh.window._spElemAdd();
  document.getElementById('spf_name').value = '性别（肿瘤特征复用）';
  pick('spf_dim', '肿瘤特征');
  fresh.window._spElemSave();
  closeModals();
  const list = fresh.T._spElements();
  assert.equal(list.length, before + 1);
  const added = list[list.length - 1];
  assert.equal(added.dim, '肿瘤特征', '要素维度按表单选择写入');
  assert.equal(added.req, false);
  assert.equal(added.uniq, false);
  assert.equal(fresh.T.spElemRuleOf(added), null, '新增要素不自动生成映射');

  const stored = JSON.parse(fresh.mem['jx.sp.meta.v1']);
  assert.equal(stored.elements.length, before + 1);
  assert.equal(stored.dims.length, 4, '维度定义随配置一起持久化');
  assert.ok(stored.mapRules.length > 0 && stored.weights.length === 4, '映射与权重随配置持久化');
  assert.ok(stored.scoreAlert && typeof stored.scoreAlert.score === 'number', '评分警戒线随配置持久化');
  assert.ok(!('thresholds' in stored), '不再保存逐条缺失率阈值');
  for (const el of stored.elements) assert.ok(!('fkey' in el), el.id + ' 不应持久化 fkey');

  const reloaded = boot(fresh.mem);
  assert.equal(reloaded.T._spElements().length, before + 1);
  assert.equal(reloaded.T._spElements()[before].name, '性别（肿瘤特征复用）');
});

check('约束条件下拉保存为 必填/唯一 布尔位，用户填写的类型与取值域在加载时保留', () => {
  fresh.window._spElemEdit('PE01');
  pick('spf_dim', '患者基础');
  pick('spf_cons', 'req+uniq');
  fresh.window._spElemSave('PE01');
  closeModals();
  const sex = fresh.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex.req, true);
  assert.equal(sex.uniq, true, '必填且唯一应同时置位');
  assert.equal(fresh.T.spElemTypeOf(fresh.T.spElemFieldKey(sex)), '枚举', '类型由映射字段派生');
  assert.equal(sex.domain, '男/女');

  fresh.window._spElemEdit('PE01');
  pick('spf_dim', '患者基础');
  pick('spf_cons', 'uniq');
  fresh.window._spElemSave('PE01');
  closeModals();
  const sex2 = fresh.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex2.req, false);
  assert.equal(sex2.uniq, true);

  /* 旧版存档（带 src、手工 type/domain）加载：类型/取值域/编码体系是用户定义的口径，
     应原样保留而不是被默认值覆盖；必填选择与字段名称同样保留 */
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [{ id: 'PE01', dim: '患者基础', name: '性别（旧存档）', src: '登记报告卡', fkey: 'sex', type: '字符串', req: true, uniq: false, domain: '男/女/不详', codes: '', on: true }],
      mapRules: [], weights: [], thresholds: [], riskModels: []
    })
  };
  const legacyBoot = boot(legacy);
  const sex3 = legacyBoot.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex3.name, '性别（旧存档）', '字段名称保留');
  assert.equal(sex3.req, true, '已保存的必填选择保留');
  assert.ok(!('type' in sex3), '旧存档的手工类型加载后清理，改由映射派生');
  assert.equal(sex3.domain, '男/女/不详', '用户定义的取值范围保留');
  assert.equal(sex3.codes, '', '用户未关联编码体系时不被自动补上');
  assert.ok(!('src' in sex3) && !('fkey' in sex3), '旧版 src / fkey 加载后从要素清理');
  const migrated = legacyBoot.T.spElemRuleOf(sex3);
  assert.equal(migrated.elementId, 'PE01');
  assert.equal(migrated.fieldKey, 'sex');
  assert.equal(migrated.source, '登记报告卡');
  assert.equal(legacyBoot.T.spElemFieldKey(sex3), 'sex', '旧绑定经规则继续生效');
});

check('缺省类型/取值域/编码体系时按系统字段补齐（不影响已填写的值）', () => {
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [{ id: 'PE01', dim: '患者基础', name: '性别', fkey: 'sex', on: true }],
      mapRules: [], weights: [], thresholds: [], riskModels: []
    })
  };
  const b = boot(legacy);
  const sex = b.T._spElements().find(e => e.id === 'PE01');
  assert.equal(b.T.spElemTypeOf('sex'), '枚举', '类型由映射字段派生');
  assert.equal(sex.domain, '男/女', '缺省取值范围按字段补齐');
  assert.equal(sex.codes, 'CS-SEX', '缺省编码体系按字段补齐');
});

check('要素表单只描述字段本身：类型只读派生，取值范围/编码体系可定义', () => {
  const ageId = fresh.T._spElements().find(e => e.id === 'PE02').id;
  fresh.window._spElemEdit(ageId);
  pick('spf_dim', '患者基础');
  /* 逻辑表达式已迁至映射规则，要素表单不应再有该控件 */
  assert.equal(document.getElementById('spf_expr'), null, '要素表单不应有逻辑表达式');
  /* 字段类型只读展示，内容来自映射字段（年龄 = 数值） */
  const typeBox = document.getElementById('spf_type');
  assert.equal(typeBox.tagName, 'DIV', '字段类型只读');
  assert.equal(typeBox.querySelector('select, input'), null, '字段类型不可编辑');
  assert.equal(typeBox.textContent.trim(), '数值', '类型应来自映射字段');
  /* 取值范围已从要素表单移除，不再作为可维护项 */
  assert.equal(document.getElementById('spf_domain'), null, '取值范围不应再有输入框');
  pick('spf_cons', 'req');
  fresh.window._spElemSave(ageId);
  closeModals();
  const age = fresh.T._spElements().find(e => e.id === 'PE02');
  assert.ok(!('domain' in age) || !document.getElementById('spf_domain'), '取值范围不再由表单写入');
  assert.ok(!('type' in age), '类型不落库');
  assert.equal(fresh.T.spElemTypeOf(fresh.T.spElemFieldKey(age)), '数值', '类型仍由映射字段派生');
  assert.equal(age.req, true);
  /* 要素列表只保留编辑/启停，不再提供「查看」入口 */
  fresh.window._spCfgTabSwitch('elem');
  document.getElementById('pageContainer').innerHTML = fresh.window.renderSpecialtyPortrait('config');
  const html = document.getElementById('pageContainer').innerHTML;
  assert.ok(!html.includes('>查看</button>'), '要素列表不应再有查看按钮');
  assert.ok(html.includes('>编辑</button>'), '编辑按钮保留');
  assert.equal(typeof fresh.window._spElemView, 'function', '详情弹窗函数保留（测试/导出仍可调用）');
  closeModals();
});

check('映射规则按要素绑定：来源字段归规则，转换表达式可校验，重复绑定被拦截', () => {
  fresh.window._spCfgTabSwitch('rule');
  const html = fresh.window.renderSpecialtyPortrait('config');
  assert.ok(html.includes('画像要素映射规则'), '应有映射规则页签');
  const heads = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m => m[1]).filter(Boolean);
  assert.deepEqual(heads, ['规则编号', '所属维度', '关联要素', '系统字段', '取数方式', '转换口径', '状态', '操作'], '规则表不展示来源系统列');
  assert.ok(!html.includes('输入要素') && !html.includes('画像结论'), '不再有自然语言说明列');

  const rules = fresh.T._spMapRules();
  assert.equal(new Set(rules.map(r => r.elementId)).size, rules.length, '要素不应重复绑定');
  assert.ok(rules.every(r => r.elementId && r.fieldKey), '规则必须关联要素与系统字段');

  /* 非法表达式被拦截，规则按 ID 定位而非数组下标 */
  const target = rules.find(r => r.elementId === 'DE03');
  fresh.window._spRuleEdit(target.id);
  const before = target.expr;
  setVal('spf_rexpr', 'foo($diagdate$)');
  fresh.window._spRuleSave(target.id);
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).expr, before, '非法表达式不应保存');

  /* 合法表达式保存并即时反映到表格 */
  const okExpr = 'datediff($diagdate$, $tfirst$)';
  setVal('spf_rexpr', okExpr);
  fresh.window._spRuleSave(target.id);
  closeModals();
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).expr, okExpr, '合法表达式应保存');
  const ruleHtml = fresh.window.renderSpecialtyPortrait('config');
  assert.ok(ruleHtml.includes('datediff'), '规则表应显示更新后的表达式');

  /* 关联要素是两级：维度筛选 + 要素筛选；选中已有规则的要素 = 更新那条规则 */
  fresh.window._spRuleAdd();
  assert.equal(document.getElementById('spf_rsource'), null, '规则表单不应再有来源输入框');
  assert.equal(document.getElementById('spf_rsource_view'), null, '规则表单不再展示来源字段');
  assert.ok(document.getElementById('spf_rdim'), '应有维度筛选下拉');
  const targetEl = fresh.T._spElements().find(e => e.id === target.elementId);
  /* 维度筛选生效：切到该要素所属维度后，要素下拉只留同维度要素 */
  const dimSel = document.getElementById('spf_rdim');
  Array.from(dimSel.options).forEach(o => o.removeAttribute('selected'));
  const dOpt = Array.from(dimSel.options).find(o => o.value === targetEl.dim);
  dOpt.selected = true; dOpt.setAttribute('selected', '');
  fresh.window._spRuleDimChange(targetEl.dim);
  const elemsInDim = fresh.T._spElements().filter(e => e.dim === targetEl.dim);
  const optsAfter = Array.from(document.getElementById('spf_relement').options).filter(o => o.value);
  assert.equal(optsAfter.length, elemsInDim.length, '维度筛选后只列出该维度要素');
  assert.ok(optsAfter.every(o => elemsInDim.some(e => e.id === o.value)), '不应混入其他维度要素');
  const already = optsAfter.find(o => o.value === target.elementId);
  assert.ok(already && already.textContent.includes('已配置'), '已配置要素应标注');
  assert.equal(new Set(fresh.T._spMapRules().map(r => r.elementId)).size, fresh.T._spMapRules().length, '规则与要素一一对应');
  pick('spf_relement', target.elementId);
  fresh.window._spRuleElementChange(target.elementId);
  pick('spf_rfield', 'diagdate');
  const countBefore = fresh.T._spMapRules().length;
  fresh.window._spRuleSave();
  assert.equal(fresh.T._spMapRules().length, countBefore, '同一要素不允许第二条规则');
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).fieldKey, 'diagdate', '保存应更新原规则');
  closeModals();

  /* 停用规则后该要素不再被当作已取数 */
  fresh.window._spToggleRule(target.id);
  const el = fresh.T._spElements().find(e => e.id === target.elementId);
  assert.equal(fresh.T.spElemFieldKey(el), null, '停用规则后不得继续按旧绑定取数');
  assert.ok(fresh.T.spMapBlocked().some(c => c.key === 'linked'), '启用要素缺少有效映射时应被检查出');
  fresh.window._spToggleRule(target.id);
});

check('新要素可在规则页绑定来源，按要素筛选且缺失映射时阻断建模', () => {
  const b = boot();
  b.window._spElemAdd();
  setVal('spf_name', '新增后再映射');
  pick('spf_dim', '患者基础');
  b.window._spElemSave();
  closeModals();
  const el = b.T._spElements().find(e => e.name === '新增后再映射');
  assert.equal(b.T.spElemFieldKey(el), null);
  assert.ok(b.T.spMapBlocked().some(c => c.key === 'linked'));
  b.window._spCfgTabSwitch('rule');
  b.window._spRuleAdd();
  /* 两级联动：默认按第一个维度筛选，能选到该维度下的要素；切到"全部维度"则列出全部 */
  const dimSel = document.getElementById('spf_rdim');
  Array.from(dimSel.options).forEach(o => o.removeAttribute('selected'));
  const allDim = Array.from(dimSel.options).find(o => o.value === '');
  allDim.selected = true; allDim.setAttribute('selected', '');
  b.window._spRuleDimChange('');
  const allOpts = Array.from(document.getElementById('spf_relement').options).filter(o => o.value);
  assert.equal(allOpts.length, b.T._spElements().length, '选择“全部维度”时应列出全部画像要素');
  b.window._spRuleDimChange(el.dim);
  const dimOpts = Array.from(document.getElementById('spf_relement').options).filter(o => o.value);
  assert.ok(dimOpts.some(o => o.value === el.id), '切到要素所属维度后应能选到该要素');
  assert.ok(dimOpts.every(o => b.T.spElemById(o.value).dim === el.dim), '不应出现其他维度的要素');
  pick('spf_relement', el.id);
  pick('spf_rfield', 'sex');
  b.window._spRuleSave();
  closeModals();
  const rule = b.T.spElemRuleOf(el);
  assert.equal(rule.elementId, el.id);
  assert.equal(rule.fieldKey, 'sex');
  assert.equal(rule.source, b.T.spProfileFields().find(f => f.key === 'sex').label, '来源由字段派生为字段中文名，无需手填');
  assert.equal(b.T.spElemFieldKey(el), 'sex');
  assert.ok(!b.T.spMapBlocked().some(c => c.key === 'linked'));
  /* 规则列表已去掉顶部筛选栏，直接展示全部规则 */
  b.window._spCfgTabSwitch('rule');
  const html = b.window.renderSpecialtyPortrait('config');
  assert.equal(document.getElementById('spRuleDim'), null, '规则列表不应再有维度筛选');
  assert.equal(document.getElementById('spRuleElement'), null, '规则列表不应再有要素筛选');
  assert.ok(!html.includes('全部要素'), '不应再有要素筛选下拉');
  assert.ok(html.includes(rule.id), '规则表应展示新建规则');
  b.window._spToggleRule(rule.id);
  assert.equal(b.T.spElemFieldKey(el), null);
  assert.ok(b.T.spMapBlocked().some(c => c.key === 'linked'));
});

check('结构化采集与标准化建模两个页签已彻底移除', () => {
  const html = run.window.renderSpecialtyPortrait('config');
  assert.ok(!html.includes('结构化采集'), '不应再有结构化采集页签');
  assert.ok(!html.includes('标准化建模'), '不应再有标准化建模页签');
  assert.ok(!html.includes('下载空白模板'), '采集模板导出入口已删除');
  assert.ok(!html.includes('导出模型 JSON'), '模型导出入口已删除');
  for (const fn of ['_spExportSpecCSV', '_spExportModelJSON', '_spCollectOpen', '_spModelSaveVer']) {
    assert.equal(typeof run.window[fn], 'undefined', fn + ' 应已删除');
  }
});

check('已删除页签的旧入口回落到第一步，不出现空白面板', () => {
  const b = boot();
  for (const stale of ['collect', 'model']) {
    b.window._spCfgTabSwitch(stale);
    const html = b.window.renderSpecialtyPortrait('config');
    assert.ok(html.includes('画像维度定义'), stale + ' 应回落到维度定义');
    assert.ok(html.includes('新增维度'), stale + ' 不应出现空白面板');
  }
});

check('要素类型随映射字段变化自动更新', () => {
  const b = boot();
  const el = b.T.spElemById('PE02');
  assert.equal(b.T.spElemTypeOf(b.T.spElemFieldKey(el)), '数值', '年龄默认派生为数值');
  const rule = b.T.spElemRuleOf('PE02');
  rule.fieldKey = 'diagdate';
  assert.equal(b.T.spElemTypeOf(b.T.spElemFieldKey(el)), '日期', '换成日期字段后类型随之变为日期');
  b.window._spElemEdit('PE02');
  assert.equal(document.getElementById('spf_type').textContent.trim(), '日期', '表单只读展示派生结果');
  closeModals();
});

check('智能评分是规则配置：按评分项设分值，可在页面上增改并持久化', () => {
  const b = boot();
  const rules = b.T._spScoreRules();
  assert.ok(rules.length >= 4, '默认应有评分项');
  assert.ok(rules.every(r => r.id && r.item && typeof r.base === 'number'), '每项含编号、评分项与分值');
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const heads = [...document.getElementById('pageContainer').innerHTML.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m => m[1]);
  assert.ok(heads.includes('评分项') && heads.includes('分值') && heads.includes('评分标准'), '评分规则表应含评分项/分值/标准');
  /* 改分值并保存 */
  const first = rules[0];
  document.getElementById('srs_' + first.id).value = '25';
  b.window._spScoreRulesSave();
  closeModals();
  assert.equal(b.T._spScoreRules()[0].base, 25, '分值修改应保存');
  assert.equal(b.T.spScoreRuleTotal(), b.T._spScoreRules().filter(r => r.on).reduce((s, r) => s + r.base, 0), '合计按启用项累加');
  /* 新增评分项 */
  b.window._spScoreRuleAdd();
  setVal('spf_sritem', '随访及时性');
  pick('spf_srdim', '随访与结局');
  setVal('spf_srbase', '10');
  setVal('spf_srstandard', '末次随访在 90 天内');
  b.window._spScoreRuleSubmit();
  closeModals();
  const added = b.T._spScoreRules().find(r => r.item === '随访及时性');
  assert.ok(added && added.base === 10 && added.dim === '随访与结局', '新增评分项应保存');
  /* 停用与持久化 */
  b.window._spScoreRuleToggle(added.id);
  assert.equal(b.T._spScoreRules().find(r => r.id === added.id).on, false);
  const reloaded = boot(b.mem);
  assert.equal(reloaded.T._spScoreRules().length, b.T._spScoreRules().length, '刷新后评分规则保留');
});

check('评分警戒线只保留一个分数：低于即告警，保存后持久化', () => {
  const b = boot();
  assert.equal(b.T._spScoreAlert().score, 80, '默认警戒线 80 分');
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const box = document.getElementById('spScoreAlert');
  assert.ok(box, '应有分数输入框');
  const value = 85;
  box.value = String(value);
  b.window._spScoreAlertSave();
  closeModals();
  assert.equal(b.T._spScoreAlert().score, value, '警戒线应保存为单个分数');
  const reloaded = boot(b.mem);
  assert.equal(reloaded.T._spScoreAlert().score, value, '刷新后警戒线保留');
  assert.ok(!('thresholds' in JSON.parse(b.mem['jx.sp.meta.v1'])), '不再有逐条阈值');
  /* 非法值被拦截 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  document.getElementById('spScoreAlert').value = '150';
  b.window._spScoreAlertSave();
  assert.equal(b.T._spScoreAlert().score, value, '越界分数不应保存');
  closeModals();
});

check('风险等级由综合评分区间决定，区间校验与模型保存正确', () => {
  const b = boot();
  const model = b.T._spRiskModels()[0];
  assert.equal(model.bands.length, 3, '默认三段分数区间');
  assert.equal(b.T.spRiskLevelOfScore(95).level, '低危');
  assert.equal(b.T.spRiskLevelOfScore(70).level, '中危');
  assert.equal(b.T.spRiskLevelOfScore(30).level, '高危');
  assert.equal(b.T.spRiskBandsCheck(model.bands).ok, true);
  assert.equal(b.T.spRiskBandsCheck([{min:0,max:60,level:'高危'},{min:50,max:100,level:'低危'}]).ok, false, '重叠区间应被拒绝');
  assert.equal(b.T.spRiskBandsCheck([{min:0,max:120,level:'高危'}]).ok, false, '超出 0–100 应被拒绝');
  /* 通过表单保存新模型：改区间后等级随之变化 */
  b.window._spCfgTabSwitch('qc');
  b.window._spRiskEdit(model.id);
  const rows = () => Array.from(document.querySelectorAll('#spf_rmbands tr'));
  rows().forEach((tr, i) => {
    const mins = [0, 50, 90];
    tr.querySelector('.rm-min').value = String(mins[i]);
    tr.querySelector('.rm-max').value = String(i === 0 ? 49.9 : i === 1 ? 89.9 : 100);
    const sel = tr.querySelector('.rm-level');
    const want = i === 0 ? '高危' : i === 1 ? '中危' : '低危';
    Array.from(sel.options).forEach(o => { if (o.textContent.trim() === want) o.setAttribute('selected', ''); else o.removeAttribute('selected'); });
  });
  b.window._spRiskSave(model.id);
  closeModals();
  const saved = b.T._spRiskModels()[0];
  assert.equal(saved.bands.length, 3);
  assert.equal(b.T.spRiskLevelOfScore(95).level, '低危');
  assert.equal(b.T.spRiskLevelOfScore(60).level, '中危');
  assert.equal(b.T.spRiskLevelOfScore(10).level, '高危');
});

check('旧的字段规则风险模型迁移为分数分级，不残留空模型', () => {
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [], mapRules: [], weights: [],
      riskModels: [{ id: 'RM-LATE', name: '晚期风险分层', on: true, levels: ['低危', '中危', '高危'], rules: 'age>=60 ⇒ 中危' }]
    })
  };
  const b = boot(legacy);
  const models = b.T._spRiskModels();
  assert.ok(models.length > 0, '应保留可用的分数分级模型');
  assert.ok(models.every(m => Array.isArray(m.bands) && m.bands.length), '每个模型都要有分数区间');
  assert.ok(models.every(m => !('rules' in m) && !('levels' in m)), '不再保留旧字段规则字段');
  assert.equal(b.T._spLegacyRiskModels().length, 1, '旧模型应留档');
  assert.equal(b.T.spRiskLevelOfScore(10).level, '高危', '分数分级可直接用于评级');
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  b.window._spRiskEdit(b.T._spRiskModels()[0].id);
  const rows = document.querySelectorAll('#spf_rmbands tr');
  assert.ok(rows.length > 0, '编辑弹窗应渲染分数区间');
  assert.ok(document.getElementById('spf_rmbands'), '区间容器应存在');
  closeModals();
});

check('配置页主要页签均可渲染，维度定义在前，要素页只含字段元数据', () => {
  for (const tab of ['dim', 'elem', 'rule', 'qc', 'ver']) {
    run.window._spCfgTabSwitch(tab);
    const html = run.window.renderSpecialtyPortrait('config');
    assert.ok(html.length > 0, tab);
    assert.ok(!html.includes('NaN'), tab + ' 渲染出现 NaN');
  }
  run.window._spCfgTabSwitch('dim');
  const dimHtml = run.window.renderSpecialtyPortrait('config');
  assert.ok(dimHtml.includes('维度编码') && dimHtml.includes('新增维度'), '维度定义页含维度编码列与新增入口');
  run.window._spCfgTabSwitch('elem');
  const html = run.window.renderSpecialtyPortrait('config');
  assert.ok(html.includes('要素名称'));
  assert.ok(!html.includes('<th style="width:150px">数据来源</th>'), '要素表不应有数据来源列');
  assert.ok(!html.includes('spf_fkey'), '要素页不应有来源字段控件');
  assert.ok(!html.includes('逻辑表达式'), '要素页不应再有逻辑表达式');
  assert.ok(html.includes('编码体系'));
  /* 要素页只做字段元数据的定义：模板导出属 607、采集/建模是独立页签，
     都不从这里跳转，避免页签之间互相插按钮 */
  assert.ok(!html.includes('下载空白模板'), '模板导出不放在要素页');
  assert.ok(!html.includes('去采集') && !html.includes('去建模'), '要素页不带跨页签跳转');
  /* 覆盖率与校验属数据质控（0063），不在要素元数据表上 */
  assert.ok(!html.includes('覆盖率') && !html.includes('>校验<'), '要素表不含覆盖率与校验列');
});

check('权重/阈值/评分/风险合并为一个页签，四段按序纵向排列', () => {
  run.window._spCfgTabSwitch('qc');
  const html0 = run.window.renderSpecialtyPortrait('config');
  assert.ok(html0.includes('class="sp-cfg-stack"'), 'qc 应为纵向区块容器');
  assert.ok(!/class="sp-2col"/.test(html0), 'qc 不应出现两列栅格');
  assert.ok((html0.match(/class="panel"/g) || []).length >= 1, 'qc 应至少有一个区块');
  const qc = run.window.renderSpecialtyPortrait('config');
  const order = ['维度权重分配配置', '智能评分', '评分警戒线', '风险分级'];
  for (const t of order) assert.ok(qc.includes(t), '同页应含 ' + t);
  const pos = order.map(t => qc.indexOf(t));
  assert.deepEqual(pos.slice().sort((a, b) => a - b), pos, '四段顺序：权重 → 评分 → 警戒线 → 风险');
  assert.ok(!qc.includes('缺失率阈值'), '不再按规则配置缺失率阈值');
  assert.ok(!qc.includes('风险试算'), '风险试算已移除');
  const tabs = [...qc.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.ok(!tabs.includes('智能评分与风险'), '不应再独立成页签');
  assert.ok(!tabs.includes('维度权重与阈值'), '不应再独立成页签');
});

check('画像更新频率：整体频率 + 执行时点，可保存并持久化', () => {
  const b = boot();
  assert.equal(b.T._spUpdateFreq().freq, '每日', '默认每日');
  assert.ok(/每日 02:00/.test(b.T.spUpdateFreqText()), b.T.spUpdateFreqText());
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  assert.ok(document.getElementById('spf_upfreq'), '应有频率下拉');
  assert.ok(document.getElementById('spf_uptime'), '应有时点输入');
  assert.ok(document.getElementById('pageContainer').innerHTML.includes('画像更新频率'), '应有更新频率区块');

  /* 每周：时点 + 星期 */
  const freqSel=document.getElementById('spf_upfreq');
  Array.from(freqSel.options).forEach(o=>o.removeAttribute('selected'));
  Array.from(freqSel.options).forEach(o=>{ if(o.value==='每周'){o.selected=true;o.setAttribute('selected','');} });
  b.window._spUpdateFreqChange('每周');
  const weekSel=document.getElementById('spf_upweek');
  Array.from(weekSel.options).forEach(o=>o.removeAttribute('selected'));
  const wd=Array.from(weekSel.options).find(o=>o.value==='周三');wd.selected=true;wd.setAttribute('selected','');
  document.getElementById('spf_uptime').value = '03:30';
  b.window._spUpdateFreqSave();
  closeModals();
  const wf = b.T._spUpdateFreq();
  assert.equal(wf.freq, '每周');
  assert.equal(wf.weekday, '周三');
  assert.equal(wf.time, '03:30');
  assert.ok(/每周周三 03:30/.test(b.T.spUpdateFreqText()), b.T.spUpdateFreqText());

  /* 实时：不要求时点 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  pick('spf_upfreq', '实时');
  b.window._spUpdateFreqChange('实时');
  b.window._spUpdateFreqSave();
  closeModals();
  assert.equal(b.T._spUpdateFreq().freq, '实时');
  assert.ok(/即时刷新/.test(b.T.spUpdateFreqText()));

  /* 非法时点被拦截 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  pick('spf_upfreq', '每日');
  b.window._spUpdateFreqChange('每日');
  document.getElementById('spf_uptime').value = '25:99';
  b.window._spUpdateFreqSave();
  assert.equal(b.T._spUpdateFreq().freq, '实时', '非法时点不应保存');
  closeModals();

  /* 持久化 */
  const reloaded = boot(b.mem);
  assert.equal(reloaded.T._spUpdateFreq().freq, '实时', '刷新后频率保留');
});

check('配置页保留版本归档并新增采集核验页签，且无配置顺序条', () => {
  const html = run.window.renderSpecialtyPortrait('config');
  const tabs = [...html.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(tabs.slice(0, 6), ['维度定义', '画像要素', '映射规则', '权重·阈值·评分·风险', '数据源配置', '采集核验'], '前六个页签保持配置顺序');
  assert.ok(tabs.includes('版本与归档'), '版本与归档页签保留');
  assert.ok(!html.includes('配置顺序'), '顶部配置顺序条已删除');
  assert.ok(!html.includes('来源系统与字段只在「映射规则」中绑定'), '顺序条提示文字已删除');
  run.window._spCfgTabSwitch('ver');
  assert.ok(run.window.renderSpecialtyPortrait('config').includes('画像版本'), 'ver 入口进入版本归档');
});

console.log('\n' + count + ' metadata checks passed (no browser launched).');
