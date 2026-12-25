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
const ONLY = String(process.env.SP_TEST_ONLY || '').split('|').filter(Boolean);
function check(name, fn) {
  if (ONLY.length && !ONLY.some(k => name.includes(k))) return;
  fn(); count++; console.log('PASS ' + name);
}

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

check('默认评分规则可选择并判定：每项分值 1–100，判定要素同维度启用且映射有效', () => {
  const b = boot();
  const rules = b.T._spScoreRules();
  assert.ok(rules.length >= 8, '应有多条可编辑评分项');
  assert.equal(new Set(rules.map(r => r.id)).size, rules.length, '评分项编号唯一');
  for (const r of rules) {
    assert.ok(Number.isInteger(r.base) && r.base >= 1 && r.base <= 100, r.id + ' 分值范围');
    assert.ok(r.elements.length > 0, r.id + ' 应有判定要素');
    assert.ok(r.elements.every(id => {
      const el = b.T.spElemById(id);
      return el && el.on && el.dim === r.dim && b.T.spElemFieldKey(el);
    }), r.id + ' 引用要素应同维度启用且可映射');
    assert.equal(b.T.spScoreRuleReady(r), true, r.id + ' 可计分');
  }
  const patient = rules.filter(r => r.dim === '患者基础');
  assert.ok(patient.some(r => r.base !== b.T.spWeightOfName('患者基础')), '评分项分值与维度权重是两个量');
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
  const consSel = document.getElementById('spf_cons');
  const cons = Array.from(consSel.options).map(o => o.value);
  assert.deepEqual(cons, ['none', 'req'], '约束条件只保留 非必填 / 必填');
  assert.deepEqual(Array.from(consSel.options).map(o => o.textContent.trim()), ['非必填', '必填']);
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

check('约束条件下拉只有 必填 / 非必填：保存只写 req，旧存档的唯一约束被废弃，取值范围保留', () => {
  fresh.window._spElemEdit('PE01');
  pick('spf_dim', '患者基础');
  assert.deepEqual(Array.from(document.getElementById('spf_cons').options).map(o => o.textContent.trim()), ['非必填', '必填'], '编辑弹窗同样只有两个选项');
  pick('spf_cons', 'req');
  fresh.window._spElemSave('PE01');
  closeModals();
  const sex = fresh.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex.req, true, '必填置位');
  assert.equal(sex.uniq, false, '唯一约束已取消');
  assert.equal(fresh.T.spElemTypeOf(fresh.T.spElemFieldKey(sex)), '枚举', '类型由映射字段派生');
  assert.equal(sex.domain, '男/女');

  fresh.window._spElemEdit('PE01');
  pick('spf_dim', '患者基础');
  pick('spf_cons', 'none');
  fresh.window._spElemSave('PE01');
  closeModals();
  const sex2 = fresh.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex2.req, false);
  assert.equal(sex2.uniq, false);
  /* 约束条件仍保存在要素数据与编辑弹窗中，但合并表不再展示该列。 */
  fresh.window._spCfgTabSwitch('elem');
  const listHtml = fresh.window.renderSpecialtyPortrait('config');
  assert.ok(!listHtml.includes('>非必填</td>') && !listHtml.includes('>必填</td>'), '列表不再展示约束条件列');
  assert.ok(!listHtml.includes('无约束') && !listHtml.includes('必填 · 唯一') && !listHtml.includes('>唯一<'));
  fresh.window._spElemEdit('PE01');
  assert.equal(selText('spf_cons'), 'none', '编辑弹窗与底层数据仍保留非必填选择');
  closeModals();

  /* 旧版存档（带 src、手工 type/domain，且曾设置唯一约束）：类型/取值域/编码体系保留，
     必填选择保留，唯一标记被废弃 */
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [
        { id: 'PE01', dim: '患者基础', name: '性别（旧存档）', src: '登记报告卡', fkey: 'sex', type: '字符串', req: true, uniq: true, domain: '男/女/不详', codes: '', on: true },
        { id: 'PE99', dim: '患者基础', name: '旧唯一要素', fkey: 'insurance', req: false, uniq: true, domain: '', codes: '', on: true }
      ],
      mapRules: [], weights: [], thresholds: [], riskModels: []
    })
  };
  const legacyBoot = boot(legacy);
  const sex3 = legacyBoot.T._spElements().find(e => e.id === 'PE01');
  assert.equal(sex3.name, '性别（旧存档）', '字段名称保留');
  assert.equal(sex3.req, true, '已保存的必填选择保留');
  assert.equal(sex3.uniq, false, '旧存档的唯一约束加载后废弃');
  const legacyUniq = legacyBoot.T._spElements().find(e => e.id === 'PE99');
  assert.equal(legacyUniq.req, false);
  assert.equal(legacyUniq.uniq, false, '仅唯一的旧要素归位为非必填');
  /* 旧唯一要素即使值重复也不再报「取值重复」 */
  assert.ok(!legacyBoot.T.spElemIssues(legacyUniq).some(x => x.kind === 'uniq'), '不再执行唯一性校验');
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

check('画像要素与映射规则合并维护：同表展示，弹窗保存校验表达式，一条要素只保留一条规则', () => {
  fresh.window._spCfgTabSwitch('rule');
  const html = fresh.window.renderSpecialtyPortrait('config');
  assert.ok(html.includes('画像要素与映射规则'), '旧 rule 入口应落到合并后的画像要素页签');
  assert.ok(html.includes('新增要素') && !html.includes('新增规则'), '统一页只保留新增要素入口');
  assert.ok(!html.includes('画像要素映射规则'), '不再有独立的映射规则面板');
  assert.ok(!html.includes('sp-filter-bar') && !html.includes('spMetaQ') && !html.includes('spMetaDim') && !html.includes('全部维度'), '要素页不再展示关键字与所属维度筛选条');
  assert.equal(typeof fresh.window._spMetaFilterSet, 'undefined', '筛选处理入口已移除');
  assert.equal(typeof fresh.window._spMetaReset, 'undefined', '筛选重置入口已移除');
  const heads = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m => m[1]).filter(Boolean);
  assert.deepEqual(heads, ['要素 / 规则编号', '所属维度', '要素名称', '字段类型', '系统字段', '状态', '操作'], '合并表只展示核心要素信息、映射字段与启停操作');
  for (const removed of ['约束条件', '取值范围', '编码体系', '取数方式', '转换口径']) assert.ok(!heads.includes(removed), '合并表不再展示列：' + removed);
  assert.ok(!html.includes('输入要素') && !html.includes('画像结论'), '不再有自然语言说明列');

  /* 每行只有一个启用/停用状态与一个启停按钮，不再分别展示要素和映射状态。 */
  const rowsBox = document.createElement('div');
  rowsBox.innerHTML = html;
  const headerAdd = rowsBox.querySelector('.panel-header button');
  assert.ok(headerAdd && headerAdd.textContent.trim() === '新增要素' && headerAdd.getAttribute('onclick').includes('_spElemAdd'), '新增要素按钮保留在面板头部');
  const rows = Array.from(rowsBox.querySelectorAll('.sp-elem-merge-wrap tbody tr'));
  assert.ok(rows.length > 0, '统一表应有要素行');
  assert.equal(rows.length, fresh.T._spElements().length, '移除筛选后展示全部画像要素');
  for (const row of rows) {
    const cells = Array.from(row.children);
    assert.equal(cells.length, 7, '每行与 7 个表头一一对应');
    const state = cells[5];
    assert.equal(state.querySelectorAll('.badge').length, 1, '状态只显示一个徽标');
    assert.ok(['启用', '停用'].includes(state.textContent.trim()), '状态只能是启用或停用：' + state.textContent.trim());
    const ops = Array.from(cells[6].querySelectorAll('button')).map(b => b.textContent.trim());
    assert.equal(ops.length, 2, '操作只有两个按钮');
    assert.equal(ops[0], '编辑', '第一个按钮固定为编辑');
    assert.ok(['启用', '停用'].includes(ops[1]), '第二个按钮只能是启用或停用：' + ops[1]);
    assert.ok(!cells[6].innerHTML.includes('_spToggleRule('), '不再提供独立的映射启停按钮');
  }

  const rules = fresh.T._spMapRules();
  assert.equal(new Set(rules.map(r => r.elementId)).size, rules.length, '要素不应重复绑定规则');
  assert.ok(rules.every(r => r.elementId && r.fieldKey), '规则必须关联要素与系统字段');

  /* 非法表达式在统一弹窗保存时被拦截，要素与规则均不落半截修改 */
  const target = rules.find(r => r.elementId === 'DE03');
  const before = target.expr;
  const countBefore = fresh.T._spMapRules().length;
  fresh.window._spElemEdit(target.elementId);
  assert.equal(document.getElementById('spf_rdim'), null, '不再有独立的规则维度下拉');
  assert.equal(document.getElementById('spf_relement'), null, '不再有独立的规则要素下拉');
  assert.ok(document.getElementById('spf_rfield') && document.getElementById('spf_rkind') && document.getElementById('spf_rexpr'), '映射配置直接内嵌在要素弹窗');
  setVal('spf_rexpr', 'foo($diagdate$)');
  fresh.window._spElemSave(target.elementId);
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).expr, before, '非法表达式不应保存');
  assert.equal(fresh.T._spMapRules().length, countBefore, '保存失败不新增规则');

  /* 合法表达式与系统字段一起保存，并即时反映到同一张表 */
  const okExpr = 'datediff($diagdate$, $tfirst$)';
  setVal('spf_rexpr', okExpr);
  fresh.window._spElemSave(target.elementId);
  closeModals();
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).expr, okExpr, '合法表达式随要素保存');
  assert.equal(fresh.T._spMapRules().length, countBefore, '编辑已有映射仍更新原规则');
  const ruleHtml = fresh.window.renderSpecialtyPortrait('config');
  assert.ok(ruleHtml.includes(target.id) && !ruleHtml.includes(okExpr), '统一表格显示映射编号，但不再展示转换口径表达式');

  /* 改映射字段：字段类型即时重算只读展示；规则仍按稳定 ID 就地更新 */
  fresh.window._spElemEdit(target.elementId);
  pick('spf_rfield', 'diagdate');
  fresh.window._spElemFieldChange('diagdate');
  assert.equal(document.getElementById('spf_type').textContent.trim(), '日期', '字段类型随映射字段派生');
  fresh.window._spElemSave(target.elementId);
  closeModals();
  assert.equal(fresh.T._spMapRules().length, countBefore, '同一要素不允许出现第二条规则');
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).fieldKey, 'diagdate', '保存应更新绑定的原规则');
  assert.equal(fresh.T.spElemFieldKey(fresh.T.spElemById(target.elementId)), 'diagdate', '要素取数字段随规则联动');
  assert.ok(fresh.T._spMapRules().find(r => r.id === target.id).source, '来源随字段注册信息派生');

  /* 底层单独停用映射后，统一表仍只有“停用”状态和“启用”按钮；点击一次即完整恢复。 */
  fresh.window._spToggleRule(target.id);
  const el = fresh.T._spElements().find(e => e.id === target.elementId);
  assert.equal(fresh.T.spElemFieldKey(el), null, '停用规则后不得继续按旧绑定取数');
  assert.ok(fresh.T.spMapBlocked().some(c => c.key === 'linked'), '启用要素缺少有效映射时应被检查出');
  const pausedHtml = fresh.window.renderSpecialtyPortrait('config');
  const pausedBox = document.createElement('div');
  pausedBox.innerHTML = pausedHtml;
  const pausedRow = Array.from(pausedBox.querySelectorAll('.sp-elem-merge-wrap tbody tr')).find(tr => tr.textContent.includes(el.id));
  assert.ok(pausedRow, '能找到已暂停要素所在行');
  assert.equal(pausedRow.children[5].textContent.trim(), '停用', '映射停用后合并状态显示停用');
  const pausedOps = Array.from(pausedRow.children[6].querySelectorAll('button')).map(b => b.textContent.trim());
  assert.deepEqual(pausedOps, ['编辑', '启用'], '统一操作仅编辑与启用');
  assert.ok(!pausedHtml.includes('要素已启用') && !pausedHtml.includes('映射已停用') && !pausedHtml.includes('>停用映射</button>'), '不再输出分离的状态或映射启停按钮');
  fresh.window._spElemToggle(target.elementId);
  assert.equal(el.on, true, '统一启用恢复要素');
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).on, true, '统一启用同步恢复映射');
  assert.equal(fresh.T.spElemFieldKey(el), 'diagdate', '统一启用后按原映射取数');

  /* 统一停用则要素与映射一起停用，再点启用一起恢复。 */
  fresh.window._spElemToggle(target.elementId);
  assert.equal(el.on, false, '统一停用同时停用要素');
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).on, false, '统一停用同时停用映射');
  assert.equal(fresh.T.spElemFieldKey(el), null, '统一停用后不再取数');
  const offBox = document.createElement('div');
  offBox.innerHTML = fresh.window.renderSpecialtyPortrait('config');
  const offRow = Array.from(offBox.querySelectorAll('.sp-elem-merge-wrap tbody tr')).find(tr => tr.textContent.includes(el.id));
  assert.equal(offRow.children[5].textContent.trim(), '停用');
  assert.deepEqual(Array.from(offRow.children[6].querySelectorAll('button')).map(b => b.textContent.trim()), ['编辑', '启用']);
  fresh.window._spElemToggle(target.elementId);
  assert.equal(el.on, true, '再次启用恢复要素');
  assert.equal(fresh.T._spMapRules().find(r => r.id === target.id).on, true, '再次启用恢复映射');
  assert.equal(fresh.T.spElemFieldKey(el), 'diagdate');
});

check('新增要素时可在同一弹窗配置映射：校验失败不新增，保存后要素与规则同时生效', () => {
  const b = boot();
  const beforeEls = b.T._spElements().length, beforeRules = b.T._spMapRules().length;
  b.window._spElemAdd();
  assert.equal(document.getElementById('spf_type').textContent.trim(), '未派生', '未选字段时字段类型为未派生');
  assert.ok(document.getElementById('spf_rfield') && document.getElementById('spf_rkind') && document.getElementById('spf_rexpr'), '新增要素弹窗直接包含映射配置');
  assert.ok(document.querySelector('.sp-form-sep'), '弹窗以分区标题区分映射规则');
  const formLabels = Array.from(document.getElementById('spf_type').closest('.sp-form-grid').querySelectorAll('label')).map(l => l.textContent.trim());
  assert.deepEqual(formLabels, ['所属维度', '要素名称', '约束条件', '关联编码体系', '系统字段', '取数方式', '字段类型', '转换口径'], '字段类型紧跟取数方式、位于转换口径上方');
  setVal('spf_name', '新增后再映射');
  pick('spf_dim', '患者基础');
  pick('spf_rfield', 'diagdate');
  b.window._spElemFieldChange('diagdate');
  assert.equal(document.getElementById('spf_type').textContent.trim(), '日期', '选择系统字段立即反显只读字段类型');
  pick('spf_rkind', 'derived');
  setVal('spf_rexpr', 'foo($diagdate$)');
  b.window._spElemSave();
  assert.equal(b.T._spElements().length, beforeEls, '非法表达式不得留下半保存的要素');
  assert.equal(b.T._spMapRules().length, beforeRules, '非法表达式不得新增规则');

  const okExpr = 'datediff($diagdate$, $tfirst$)';
  setVal('spf_rexpr', okExpr);
  b.window._spElemSave();
  closeModals();
  const el = b.T._spElements().find(e => e.name === '新增后再映射');
  assert.ok(el, '新增要素已保存');
  const rule = b.T.spElemRuleOf(el);
  assert.ok(rule, '同一弹窗配置的映射规则已生成');
  assert.equal(b.T._spMapRules().length, beforeRules + 1, '只新增一条绑定规则');
  assert.equal(rule.elementId, el.id);
  assert.equal(rule.fieldKey, 'diagdate');
  assert.equal(rule.kind, 'derived');
  assert.equal(rule.expr, okExpr);
  assert.equal(rule.on, true);
  assert.equal(rule.source, b.T.spProfileFields().find(f => f.key === 'diagdate').label, '来源由字段派生为字段中文名，无需手填');
  assert.equal(b.T.spElemFieldKey(el), 'diagdate');
  assert.equal(b.T.spElemTypeOf('diagdate'), '日期');
  assert.ok(!b.T.spMapBlocked().some(c => c.key === 'linked'));

  /* 统一列表即时展示新要素与规则编号，但不再展示转换口径列 */
  b.window._spCfgTabSwitch('rule');
  const html = b.window.renderSpecialtyPortrait('config');
  assert.ok(html.includes('画像要素与映射规则'), '旧 rule 入口聚合到画像要素页');
  assert.equal(document.getElementById('spRuleDim'), null, '不再有独立规则维度筛选');
  assert.equal(document.getElementById('spRuleElement'), null, '不再有独立规则要素筛选');
  assert.ok(html.includes(rule.id) && html.includes('新增后再映射') && !html.includes(okExpr), '同一表格展示要素与映射，不展示转换口径');
  assert.ok(!html.includes('转换口径') && !html.includes('>取数方式</th>') && !html.includes('转换 / 派生'), '合并表已移除取数方式列与转换口径列');

  /* 也支持先只建要素，之后在要素编辑弹窗内补配映射 */
  b.window._spElemAdd();
  setVal('spf_name', '暂未映射要素');
  pick('spf_dim', '患者基础');
  b.window._spElemSave();
  closeModals();
  const el2 = b.T._spElements().find(e => e.name === '暂未映射要素');
  assert.ok(el2 && !b.T.spElemRuleOf(el2), '未选系统字段时可暂不配置映射');
  assert.ok(b.T.spMapBlocked().some(c => c.key === 'linked'), '未配映射应阻断建模');
  b.window._spElemEdit(el2.id);
  pick('spf_rfield', 'sex');
  b.window._spElemFieldChange('sex');
  assert.equal(document.getElementById('spf_type').textContent.trim(), '枚举', '编辑时字段类型随所选系统字段派生');
  b.window._spElemSave(el2.id);
  closeModals();
  const added = b.T.spElemRuleOf(el2);
  assert.ok(added && added.elementId === el2.id && added.fieldKey === 'sex', '编辑要素可补配映射并绑定同一要素');
  assert.equal(b.T.spElemFieldKey(el2), 'sex');
  assert.ok(!b.T.spMapBlocked().some(c => c.key === 'linked'));
  b.window._spToggleRule(added.id);
  assert.equal(b.T.spElemFieldKey(el2), null);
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

check('智能评分真实可计算：权重决定维度满分，评分项分值×逐例达标率决定维度得分', () => {
  const b = boot();
  const s = b.T.spPortraitScore();
  const dims = b.T.spDimNames(true);
  const events = b.T.tumorEvents();
  const all = b.T._spScoreRules();
  assert.ok(events.length > 0, '样例应有瘤例用于试算');
  assert.equal(s.totalWeight, b.T.spWeightTotal(), '权重分母只统计启用维度');
  assert.equal(s.totalWeight, 100);
  assert.equal(s.rows.length, dims.length, '每个启用维度一行');
  assert.deepEqual(s.rows.map(r => r.dim), dims, '明细顺序与启用维度一致');
  assert.equal(s.readyCount, all.filter(b.T.spScoreRuleReady).length, '可计分项数');
  assert.equal(s.pointsTotal, all.filter(b.T.spScoreRuleReady).reduce((n, r) => n + Number(r.base), 0), '启用项分值合计');
  let raw = 0;
  for (const r of s.rows) {
    const ready = all.filter(x => x.dim === r.dim && b.T.spScoreRuleReady(x));
    assert.equal(r.readyCount, ready.length, r.dim + '可计分项数');
    assert.equal(r.ruleCount, all.filter(x => x.dim === r.dim).length, r.dim + '已配评分项数');
    assert.equal(r.pointsTotal, ready.reduce((n, x) => n + Number(x.base), 0), r.dim + '启用项分值合计');
    assert.equal(r.rules.length, ready.length, r.dim + '计分明细');
    let earned = 0;
    for (const rr of r.rules) {
      const rule = ready.find(x => x.id === rr.id);
      assert.ok(rule, rr.id + ' 应属于该维度可计分项');
      const met = events.filter(e => rule.elements.every(id => {
        const st = b.T.spElemRead(e, b.T.spElemById(id)).state;
        return st === 'valid' || st === 'na';
      })).length;
      assert.equal(rr.met, met, rr.id + ' 达标瘤例数应逐例判定');
      assert.equal(rr.rate, met / events.length * 100, rr.id + ' 单项达标率＝达标瘤例数÷瘤例数');
      earned += Number(rule.base) * met / events.length;
    }
    assert.equal(r.rate, r.pointsTotal ? earned / r.pointsTotal * 100 : 0, r.dim + ' 维度得分率按启用项分值归一');
    assert.equal(r.contribution, Math.round(r.weight / s.totalWeight * r.rate * 10) / 10, '维度折算分＝权重÷权重合计×维度得分率×100，保留1位小数');
    raw += r.contribution;
  }
  assert.equal(s.score, Math.round(raw * 10) / 10, '综合评分＝各维度折算分之和');
  assert.equal(Number(s.score.toFixed(1)), Number(s.rows.reduce((n, r) => n + Number(r.contribution.toFixed(1)), 0).toFixed(1)), '展示的各维度折算分相加等于综合评分');
  assert.equal(s.alert, 80);
  assert.equal(s.belowAlert, s.score < s.alert, '低于警戒线才告警');
  assert.equal(s.riskLevel, b.T.spRiskLevelOfScore(s.score, s.riskModel).level, '风险等级按同一综合分判定');
  assert.ok(s.rows.some(r => r.rules.some(rr => rr.met > 0 && rr.met < events.length)), '样例存在部分达标的真实评分项');
});

check('权重与评分项各司其职：调权只改综合分占比，改项分值/判定要素状态只影响维度内计算，评分项始终参与', () => {
  const b = boot();
  const base = b.T.spPortraitScore();
  const target = base.rows.find(r => r.rate < 100 && r.weight > 0);
  assert.ok(target, '样例应有未满分的启用维度');
  b.T._spWeights().forEach(w => { w.w = w.dim === target.dim ? 100 : 0; });
  const weighted = b.T.spPortraitScore();
  assert.equal(weighted.score, Math.round(target.rate * 10) / 10, '全部权重给一个维度时，综合分等于该维度得分率');
  assert.equal(weighted.rows.find(r => r.dim === target.dim).contribution, Math.round(target.rate * 10) / 10);
  assert.ok(weighted.rows.some(r => r.contribution === 0), '权重为 0 的维度不贡献综合分');

  /* 同一权重下，调整维度内高/低达标率评分项的分值，会改变该维度加权得分率 */
  const b2 = boot();
  const s2 = b2.T.spPortraitScore();
  const row2 = s2.rows.find(r => r.rules.length >= 2 && Math.max(...r.rules.map(x => x.rate)) > Math.min(...r.rules.map(x => x.rate)) + 5);
  assert.ok(row2, '应有达标率不同的多项评分项');
  const hi = row2.rules.find(x => x.rate === Math.max(...row2.rules.map(y => y.rate)));
  const lo = row2.rules.find(x => x.rate === Math.min(...row2.rules.map(y => y.rate)));
  const hiRule = b2.T._spScoreRules().find(x => x.id === hi.id), loRule = b2.T._spScoreRules().find(x => x.id === lo.id);
  hiRule.base = 100; loRule.base = 1;
  const afterBase = b2.T.spPortraitScore().rows.find(r => r.dim === row2.dim);
  assert.ok(afterBase.rate > row2.rate, '提高高达标率项的分值占比后，维度得分率上升');
  assert.equal(afterBase.rate, (row2.rules.reduce((n, x) => n + (x.id === hi.id ? 100 * x.met / x.sample : x.id === lo.id ? 1 * x.met / x.sample : x.base * x.met / x.sample), 0)) / (row2.rules.reduce((n, x) => n + (x.id === hi.id ? 100 : x.id === lo.id ? 1 : x.base), 0)) * 100, '只按启用项分值加权归一，不直接加到综合分');
  assert.notEqual(afterBase.contribution, row2.contribution, '评分项分值的调整反映到该维度折算分');

  /* 评分项始终参与计分：旧存档的 on=false 不应让评分项静默退出 */
  const b3 = boot();
  const s3 = b3.T.spPortraitScore();
  const row3 = s3.rows.find(r => r.rules.length >= 2);
  const low = row3.rules.slice().sort((a, c) => a.rate - c.rate)[0];
  b3.T._spScoreRules().find(x => x.id === low.id).on = false;
  const stillOn = b3.T.spPortraitScore();
  assert.equal(stillOn.readyCount, s3.readyCount, '旧 on 字段不影响评分项参与计分');
  assert.equal(stillOn.pointsTotal, s3.pointsTotal, '启用项分值合计保持不变');
  const stillRow = stillOn.rows.find(r => r.dim === row3.dim);
  assert.ok(stillRow.rules.some(r => r.id === low.id), '评分项仍计入维度得分');
  assert.equal(stillRow.rate, row3.rate, '维度得分率不变');
  /* 将评分项分值调为 0 才会退出计分，可计分项数减少 */
  b3.T._spScoreRules().find(x => x.id === low.id).base = 0;
  const zeroBase = b3.T.spPortraitScore();
  assert.equal(zeroBase.readyCount, s3.readyCount - 1, '分值为 0 的评分项不计入可计分项');
  assert.equal(zeroBase.pointsTotal, s3.pointsTotal - low.base, '零分项退出启用项分值合计');
  const zeroRow = zeroBase.rows.find(r => r.dim === row3.dim);
  assert.ok(!zeroRow.rules.some(r => r.id === low.id), '零分项不计入维度得分');

  /* 停用判定要素：引用它的评分项配置失效，退出计算 */
  const b4 = boot();
  const s4 = b4.T.spPortraitScore();
  const el = b4.T.spElemById('PE02');
  const hitRules = b4.T._spScoreRules().filter(r => r.elements.includes(el.id));
  assert.equal(hitRules.length, 1, '样例年龄仅被一条评分项引用');
  const hitRule = hitRules[0];
  assert.ok(hitRule.elements.length > 1, '该评分项同时引用多个判定要素，任一失效整项配置失效');
  el.on = false;
  const missing = b4.T.spPortraitScore();
  assert.equal(b4.T.spScoreRuleReady(hitRule), false, '引用停用要素的评分项配置失效');
  assert.equal(missing.readyCount, s4.readyCount - 1);
  assert.equal(missing.pointsTotal, s4.pointsTotal - Number(hitRule.base));
  const row4 = missing.rows.find(r => r.dim === hitRule.dim);
  assert.ok(!row4.rules.some(r => r.id === hitRule.id), '配置失效项不参与试算');
  assert.equal(row4.ruleCount, row4.readyCount + 1, '已配条数仍保留，仅可计分条数减少');
});

check('① 智能评分规则面板已保留：仅展示评分项配置表与操作入口，不再渲染计分预览', () => {
  const b = boot();
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const html = document.getElementById('pageContainer').innerHTML;
  const sv = b.T.spPortraitScore();
  assert.ok(html.includes('① 智能评分规则'), '应展示评分规则面板');
  assert.ok(!html.includes('新增评分项') && !html.includes('_spScoreRuleAdd()'), '评分规则面板不再展示新增评分项入口');
  const firstRule = b.T._spScoreRules()[0];
  assert.ok(html.includes(firstRule.id) && html.includes(firstRule.name), '评分项配置表应列出已有评分项');
  assert.ok(!html.includes('_spScoreRuleEdit(') && !html.includes('>编辑</button>'), '评分项不再提供编辑入口');
  assert.ok(!html.includes('_spScoreRuleToggle('), '评分项始终参与计分，不再提供启停操作');
  assert.equal(typeof b.window._spScoreRuleEdit, 'undefined', '编辑评分项处理函数已移除');
  assert.equal(typeof b.window._spScoreRuleToggle, 'undefined', '启停评分项处理函数已移除');
  assert.ok(html.includes('>每项分值</th>'), '表头应增加每项分值列');
  assert.ok(!html.includes('>达标判定</th>'), '评分项表不再展示达标判定列');
  assert.ok(html.includes('可计分 ') && html.includes('启用项分值合计 ' + sv.pointsTotal + ' 分') && html.includes('维度权重合计'), '表头保留配置摘要');
  assert.ok(!html.includes('按当前配置计分') && !html.includes('可计分 / 已配评分项'), '不应展示实时计分摘要与维度明细');
  assert.ok(!html.includes('警戒线判定') && !html.includes('瘤例样本'), '不应展示计分摘要中的判定、风险等级与样本量');
  assert.ok(!html.includes('加权达标分值') && !html.includes('维度得分率') && !html.includes('折算到综合分'), '不应展示维度得分表');
  assert.ok(html.includes('启用项分值合计 ' + sv.pointsTotal + ' 分'), '评分项表头仍可展示启用项分值合计');
  assert.ok(html.includes(firstRule.dim) && html.includes(firstRule.base + ' 分'), '评分项配置表仍展示所属维度与分值');
  assert.ok(!html.includes('分值与权重的区别') && !html.includes('配置说明：') && !html.includes('读表示例：') && !html.includes('sp-score-formula'), '面板不附带解释性长文案');
  assert.ok(html.includes('② 风险分级') && html.includes('③ 画像更新频率'), '保留风险分级和更新频率配置');
});
check('评分规则表每项分值＝分值÷达标判定项数，保留两位小数，无判定项时安全显示', () => {
  const b = boot();
  b.window._spCfgTabSwitch('qc');
  const renderQc = () => {
    document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
    return document.querySelector('#pageContainer .sp-table-wrap table.data-table');
  };
  let table = renderQc();
  let headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
  const eachIdx = headers.indexOf('每项分值');
  assert.ok(eachIdx === headers.indexOf('分值') + 1, '每项分值列紧接在分值列后');
  assert.deepEqual(headers, ['编号', '评分项', '所属维度', '分值', '每项分值', '状态'], '评分项表只保留六列，不再展示达标判定列');
  const rules = b.T._spScoreRules();
  let rows = Array.from(table.querySelectorAll('tbody tr'));
  assert.equal(rows.length, rules.length, '每条评分项对应一行');
  rules.forEach((r, i) => {
    const cells = rows[i].querySelectorAll('td');
    assert.equal(cells.length, headers.length, r.id + ' 每行列数应与表头一致');
    const count = r.elements.length;
    const expected = count ? (Number(r.base) / count).toFixed(2) + ' 分' : '—';
    assert.equal(cells[eachIdx].textContent.trim(), expected, r.id + ' 每项分值应为 ' + expected);
    assert.ok(cells[eachIdx].textContent.trim() === '—' || /^\d+\.\d{2} 分$/.test(cells[eachIdx].textContent.trim()), r.id + ' 固定两位小数');
    const stateText = cells[cells.length - 1].textContent.trim();
    assert.ok(!stateText.includes('编辑') && !stateText.includes('停用'), r.id + ' 状态列不含编辑或启停按钮');
    assert.ok(stateText.includes(b.T.spScoreRuleReady(r) ? '已启用' : '配置失效'), r.id + ' 状态列展示计分参与状态');
  });
  const first = rules[0];
  const oldBase = first.base, oldElements = first.elements;
  first.base = 20; first.elements = ['PE01', 'PE02', 'PE03'];
  table = renderQc();
  rows = Array.from(table.querySelectorAll('tbody tr'));
  assert.equal(rows[0].querySelectorAll('td')[eachIdx].textContent.trim(), '6.67 分', '20÷3＝6.666… 四舍五入保留两位为 6.67');
  first.base = 10; first.elements = ['PE01', 'PE02', 'PE03', 'PE04', 'PE05', 'PE06', 'PE07', 'PE08'];
  table = renderQc();
  rows = Array.from(table.querySelectorAll('tbody tr'));
  assert.equal(rows[0].querySelectorAll('td')[eachIdx].textContent.trim(), '1.25 分', '10÷8＝1.25 固定显示两位小数');
  first.elements = [];
  table = renderQc();
  rows = Array.from(table.querySelectorAll('tbody tr'));
  assert.equal(rows[0].querySelectorAll('td')[eachIdx].textContent.trim(), '—', '无判定项时不能除零，显示破折号');
  assert.ok(!table.textContent.includes('Infinity') && !table.textContent.includes('NaN'), '无判定项不出现 Infinity/NaN');
  first.base = oldBase; first.elements = oldElements;
});
check('评分项仅新增且始终参与计分：新增自动编号并参与计分，全部随配置持久化', () => {
  const b = boot();
  closeModals();
  const before = b.T.spPortraitScore();
  b.window._spScoreRuleAdd();
  assert.ok(document.getElementById('spf_srid'), '新增弹窗打开');
  const checked = [...document.querySelectorAll('.spf-srel')];
  assert.ok(checked.length > 0 && checked.every(x => x.getAttribute('data-dim')), '每个候选要素带所属维度');
  assert.equal(b.T.spScoreRuleNextId(), 'SR18', '编号自动顺延');
  document.getElementById('spf_srname').value = '年龄有效记录';
  document.getElementById('spf_srbase').value = '7';
  checked.forEach(x => { x.checked = x.value === 'PE02'; });
  b.window._spScoreRuleSubmit();
  const r18 = b.T._spScoreRules().find(x => x.id === 'SR18');
  assert.ok(r18, '未填编号时自动生成 SR18');
  assert.deepEqual({ dim: r18.dim, name: r18.name, base: r18.base, elements: Array.from(r18.elements), on: r18.on }, { dim: '患者基础', name: '年龄有效记录', base: 7, elements: ['PE02'], on: true });
  const afterAdd = b.T.spPortraitScore();
  assert.equal(afterAdd.readyCount, before.readyCount + 1);
  assert.equal(afterAdd.pointsTotal, before.pointsTotal + 7);
  assert.equal(afterAdd.rows.find(x => x.dim === '患者基础').pointsTotal, before.rows.find(x => x.dim === '患者基础').pointsTotal + 7);
  assert.ok(afterAdd.rows.find(x => x.dim === '患者基础').rate > before.rows.find(x => x.dim === '患者基础').rate, '新增高达标率评分项后维度得分率上升');
  assert.notEqual(afterAdd.score, before.score, '新增评分项真实改变综合分');
  let stored = JSON.parse(b.mem['jx.sp.meta.v1']);
  assert.equal(stored.schemaVersion, 3);
  assert.ok(stored.scoreRules.some(x => x.id === 'SR18' && x.base === 7 && x.elements.length === 1 && x.elements[0] === 'PE02'), '新增评分项已持久化');
  const reload = boot(b.mem);
  assert.ok(reload.T._spScoreRules().some(x => x.id === 'SR18' && x.name === '年龄有效记录' && x.base === 7), '重新加载保留新增评分项');

  closeModals();
  const sr01 = b.T._spScoreRules().find(x => x.id === 'SR01');
  assert.equal(JSON.parse(b.mem['jx.sp.meta.v1']).scoreRules.find(x => x.id === 'SR01').base, sr01.base, '新增不影响原有评分项');
  assert.equal(typeof b.window._spScoreRuleToggle, 'undefined', '评分项不再提供停用入口');
  assert.equal(b.T.spPortraitScore().readyCount, afterAdd.readyCount, '所有可计分评分项始终参与，新增后分值合计稳定');
  assert.equal(b.T.spPortraitScore().pointsTotal, afterAdd.pointsTotal, '新增后启用项分值合计稳定');
});
check('评分项提交校验：编号、名称、整数分值 1–100、同维度至少一个有效判定要素', () => {
  const b = boot();
  closeModals();
  const n = b.T._spScoreRules().length;
  function reject(mutate) {
    closeModals();
    b.window._spScoreRuleAdd();
    document.getElementById('spf_srname').value = '校验用例';
    document.getElementById('spf_srbase').value = '8';
    document.querySelectorAll('.spf-srel').forEach(x => { x.checked = x.value === 'PE01'; });
    mutate();
    b.window._spScoreRuleSubmit();
    assert.equal(b.T._spScoreRules().length, n, '非法提交不得新增');
  }
  reject(() => { document.getElementById('spf_srname').value = '   '; });
  reject(() => { document.getElementById('spf_srbase').value = '0'; });
  reject(() => { document.getElementById('spf_srbase').value = '1.5'; });
  reject(() => { document.getElementById('spf_srbase').value = '101'; });
  reject(() => { document.querySelectorAll('.spf-srel').forEach(x => { x.checked = false; }); });
  reject(() => { document.querySelectorAll('.spf-srel').forEach(x => { x.checked = x.value === 'DE01'; }); });
  reject(() => { document.getElementById('spf_srid').value = 'SR01'; });
  reject(() => { document.getElementById('spf_srid').value = '!'; });
  closeModals();
  assert.equal(typeof b.window._spScoreRuleEdit, 'undefined', '不提供编辑评分项入口');
  assert.equal(b.T._spScoreRules().length, n, '校验结束不改变规则数量');
});
check('评分项旧存档迁移：无 elements 的旧项按维度补可计算判定要素；新格式原样恢复', () => {
  const legacyRaw = { schemaVersion: 2, dims: [{ code: 'D1', name: '患者基础', desc: '', on: true, order: 1 }],
    elements: [
      { id: 'PE01', dim: '患者基础', name: '性别', fkey: 'sex', req: true, on: true },
      { id: 'PE02', dim: '患者基础', name: '年龄', fkey: 'age', on: true },
      { id: 'PE03', dim: '患者基础', name: '行政区划', fkey: 'region', on: true },
      { id: 'PE04', dim: '患者基础', name: '就诊机构', fkey: 'hospital', on: true },
      { id: 'PE05', dim: '患者基础', name: '医保类型', fkey: 'insurance', on: true },
      { id: 'PE06', dim: '患者基础', name: '筛查机构', fkey: 'screenorg', on: true },
      { id: 'PE07', dim: '患者基础', name: '筛查类型', fkey: 'screentype', on: true },
      { id: 'PE08', dim: '患者基础', name: '筛查日期', fkey: 'screendate', on: true },
      { id: 'PE09', dim: '患者基础', name: '筛查结果', fkey: 'screenresult', on: true },
      { id: 'PE10', dim: '患者基础', name: '筛查建议', fkey: 'screenadvice', on: true }
    ],
    mapRules: [{ id: 'MR-PE10', elementId: 'PE10', fieldKey: 'screenadvice', source: '筛查建议', on: true }],
    scoreRules: [{ id: 'SR99', dim: '患者基础', name: '旧版规则', base: 40, standard: '旧版文字标准', miss: '扣分', on: true }] };
  const b = boot({ 'jx.sp.meta.v1': JSON.stringify(legacyRaw) });
  assert.ok(!b.T._spElements().some(e => e.id === 'PE10'), '已下线的筛查建议要素加载时清理');
  assert.ok(!b.T._spMapRules().some(r => r.fieldKey === 'screenadvice'), '已下线字段的映射规则加载时清理');
  const legacy = b.T._spScoreRules().find(x => x.id === 'SR99');
  assert.ok(legacy && legacy.elements.length >= 5, '旧项补齐患者基础的全部已启用有效映射要素');
  assert.ok(legacy.elements.every(id => { const el = b.T.spElemById(id); return el && el.dim === '患者基础' && el.on && b.T.spElemFieldKey(el); }));
  assert.ok(!legacy.elements.includes('PE10'), '评分项不再引用已下线要素');
  assert.equal(legacy.elements.length, new Set(legacy.elements).size, '判定要素去重');
  assert.equal(b.T.spScoreRuleReady(legacy), true, '迁移后的旧项可计分');
  assert.ok(!('standard' in legacy) && !('miss' in legacy), '旧文字标准与扣分字段不参与新模型');
  const s = b.T.spPortraitScore();
  assert.equal(s.readyCount, 1);
  assert.equal(s.pointsTotal, 40);
  b.T.spMetaSave();
  const saved = JSON.parse(b.mem['jx.sp.meta.v1']).scoreRules[0];
  assert.deepEqual(Array.from(saved.elements), Array.from(legacy.elements), '规范化后的判定要素随配置持久化');
  assert.ok(!('standard' in saved), '不保存旧规则文字字段');

  const modern = { schemaVersion: 3, scoreRules: [{ id: 'X1', dim: '患者基础', name: '仅看年龄', base: 7, elements: ['PE02'], on: false }] };
  const b2 = boot({ 'jx.sp.meta.v1': JSON.stringify(modern) });
  const x = b2.T._spScoreRules()[0];
  assert.deepEqual({ id: x.id, dim: x.dim, name: x.name, elements: Array.from(x.elements), base: x.base, on: x.on }, { id: 'X1', dim: '患者基础', name: '仅看年龄', elements: ['PE02'], base: 7, on: true }, '要素、分值原样恢复，旧停用标记归一到始终参与');
  assert.equal(x.on, true, '旧存档的停用标记加载后归一到始终参与');
  const b3 = boot({ 'jx.sp.meta.v1': JSON.stringify({ schemaVersion: 3, scoreRules: [] }) });
  assert.equal(b3.T._spScoreRules().length, 0, '空规则存档尊重用户清空，不回填默认');
});

check('评分警戒线不再提供页面配置，已有告警阈值仍参与评分', () => {
  const b = boot();
  assert.equal(b.T._spScoreAlert().score, 80, '默认告警阈值 80 分仍在计分逻辑中生效');
  b.window._spCfgTabSwitch('qc');
  const qc = b.window.renderSpecialtyPortrait('config');
  document.getElementById('pageContainer').innerHTML = qc;
  assert.ok(!document.getElementById('spScoreAlert'), '不再有警戒线输入框');
  assert.ok(!qc.includes('评分警戒线') && !qc.includes('保存警戒线') && !qc.includes('综合评分低于') && !qc.includes('告警线 '), '配置页不再展示警戒线标题、输入、保存按钮或摘要');
  assert.equal(typeof b.window._spScoreAlertSave, 'undefined', '保存警戒线入口已移除');
  const saved = boot({ 'jx.sp.meta.v1': JSON.stringify({ schemaVersion: 3, scoreAlert: { score: 85 } }) });
  assert.equal(saved.T._spScoreAlert().score, 85, '历史保存的阈值仍可读取');
  const s = saved.T.spPortraitScore();
  assert.equal(s.alert, 85, '告警计算沿用已保存阈值');
  assert.equal(s.belowAlert, s.score < 85, '低于阈值时仍标记告警');
});

check('风险等级固定为高危、中危、低危三档：移除全局等级编辑区与自定义入口，旧自定义等级加载时归一', () => {
  const b = boot();
  assert.deepEqual(Array.from(b.T.SP_RISK_LEVELS()), ['高危', '中危', '低危'], '风险等级固定三档');
  assert.equal(typeof b.window._spRiskLevelAdd, 'undefined', '新增等级入口已移除');
  assert.equal(typeof b.window._spRiskLevelRename, 'undefined', '改名等级入口已移除');
  assert.equal(typeof b.window._spRiskLevelDel, 'undefined', '删除等级入口已移除');
  b.window._spCfgTabSwitch('qc');
  const html = b.window.renderSpecialtyPortrait('config');
  for (const removed of ['sp-risk-levels-box', 'spf_rlbox', 'spf_rlnew', '添加等级', '新增等级名称', 'sp-risk-level-chip', '可改名']) {
    assert.ok(!html.includes(removed), '风险等级编辑区已移除：' + removed);
  }
  document.getElementById('pageContainer').innerHTML = html;
  b.window._spRiskEdit('RM-BASE');
  const firstRow = document.querySelector('#spf_rmbands_0 tr');
  assert.deepEqual(Array.from(firstRow.querySelector('select.rm-level').querySelectorAll('option')).map(o => o.textContent.trim()), ['高危', '中危', '低危'], '编辑态分数区间等级下拉固定三档');
  const old = boot({
    'jx.sp.meta.v1': JSON.stringify({
      riskLevels: ['低危', '中危', '高危', '极高危', '重点关注'],
      riskModels: [{ id: 'RM-OLD', name: '旧模型', on: true, bands: [
        { min: 0, max: 39.9, level: '极高危' }, { min: 40, max: 69.9, level: '重点关注' },
        { min: 70, max: 79.9, level: '中危' }, { min: 80, max: 100, level: '低危' }
      ] }]
    })
  });
  assert.deepEqual(Array.from(old.T.SP_RISK_LEVELS()), ['高危', '中危', '低危'], '旧存档自定义等级不生效');
  const oldBands = JSON.parse(JSON.stringify(old.T._spRiskModels()[0].bands));
  assert.deepEqual(oldBands.map(x => x.level), ['高危', '高危', '中危', '低危'], '旧区间引用的自定义等级归一到固定三档');
  assert.equal(old.T.spRiskBandsCheck(oldBands).ok, true, '迁移后的区间可直接通过校验');
  assert.equal(old.T.spRiskBandsCheck([{ min: 0, max: 100, level: '极高危' }]).ok, false, '固定三档外的新等级不再被接受');
});

check('风险等级由综合评分区间决定：点编辑后可修改起止分并保存，保存后回到只读', () => {
  const b = boot();
  const model = b.T._spRiskModels()[0];
  assert.equal(model.bands.length, 3, '默认三段分数区间');
  assert.equal(b.T.spRiskLevelOfScore(95).level, '低危');
  assert.equal(b.T.spRiskLevelOfScore(70).level, '中危');
  assert.equal(b.T.spRiskLevelOfScore(30).level, '高危');
  assert.equal(b.T.spRiskBandsCheck(model.bands).ok, true);
  assert.equal(b.T.spRiskBandsCheck([{min:0,max:60,level:'高危'},{min:50,max:100,level:'低危'}]).ok, false, '重叠区间应被拒绝');
  assert.equal(b.T.spRiskBandsCheck([{min:0,max:120,level:'高危'}]).ok, false, '超出 0–100 应被拒绝');
  /* 风险模型卡片默认只读：点「编辑」后才可改区间，保存后回到只读 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const card = () => document.querySelector('[data-risk-model="RM-BASE"]');
  assert.equal(card().getAttribute('data-risk-editing'), '0', '默认只读');
  assert.equal(card().querySelectorAll('input,select').length, 0, '只读态不渲染可编辑控件');
  b.window._spRiskEdit('RM-BASE');
  const rows = () => Array.from(document.querySelectorAll('#spf_rmbands_0 tr'));
  assert.equal(rows().length, 3, '风险模型卡片应内联渲染三段区间');
  const setBound = (tr, cls, val) => { tr.querySelector(cls).value = String(val); };
  /* 起止分均为原生数字输入框；修改第一段结束分并同步第二段起始分，保持首尾相接 */
  setBound(rows()[0], '.rm-max', 49.9); setBound(rows()[1], '.rm-min', 50);
  /* 再修改第二段结束分并同步第三段起始分 */
  setBound(rows()[1], '.rm-max', 89.9); setBound(rows()[2], '.rm-min', 90);
  b.window._spRiskBandsSync('0');
  assert.equal(b.T.spRiskBandsCheck(b.T.spRiskBandRows('0')).ok, true, '改后的区间连续合法');
  b.window._spRiskSave(model.id);
  const saved = b.T._spRiskModels()[0];
  /* 模型数据产生于 vm 上下文（跨 realm 原型不同），JSON 往返归一后再做结构比较 */
  assert.deepEqual(JSON.parse(JSON.stringify(saved.bands)), [
    { min: 0, max: 49.9, level: '高危' }, { min: 50, max: 89.9, level: '中危' }, { min: 90, max: 100, level: '低危' }
  ], '区间修改应经编辑态保存生效');
  assert.equal(card().getAttribute('data-risk-editing'), '0', '保存后回到不可编辑状态');
  assert.equal(card().querySelectorAll('input,select').length, 0, '保存后不再渲染编辑控件');
  assert.equal(b.T.spRiskLevelOfScore(95).level, '低危');
  assert.equal(b.T.spRiskLevelOfScore(60).level, '中危');
  assert.equal(b.T.spRiskLevelOfScore(10).level, '高危');
});

check('风险模型不再提供新增入口：仅保留已有卡片编辑，不产生新模型', () => {
  const b = boot();
  b.window._spCfgTabSwitch('qc');
  const qc = b.window.renderSpecialtyPortrait('config');
  document.getElementById('pageContainer').innerHTML = qc;
  assert.ok(!qc.includes('新增模型') && !qc.includes('收起新增') && !qc.includes('_spRiskAdd()') && !qc.includes('_spRiskSaveNew()'), '不展示新增按钮、新增卡片或相关处理入口');
  assert.ok(!document.getElementById('spf_rmbands_new') && !document.getElementById('spf_rmid_new'), '没有待新增卡片或新模型编号输入');
  assert.equal(typeof b.window._spRiskAdd, 'undefined', '展开新增入口已移除');
  assert.equal(typeof b.window._spRiskSaveNew, 'undefined', '保存新增模型入口已移除');
  assert.equal(typeof b.window._spRiskCancelNew, 'undefined', '取消新增入口已移除');
  const cards = Array.from(document.querySelectorAll('[id^="spf_rmbands_"]'));
  assert.equal(cards.length, b.T._spRiskModels().length, '只渲染已有模型卡片');
  assert.equal(b.T._spRiskModels().length, 1, '默认只有一个已有模型');
  assert.ok(document.getElementById('spf_rmbands_0'), '已有模型卡片仍可进入编辑并保存');
  assert.ok(qc.includes("_spRiskEdit('RM-BASE')"), '只读卡片保留编辑入口');
  assert.equal(typeof b.window._spRiskSave, 'function', '保存入口保留给编辑态调用');
  assert.ok(!qc.includes("_spRiskSave('RM-BASE')") && !qc.includes("_spRiskCancel('RM-BASE')"), '保存与取消只在点编辑后出现');
  assert.ok(!qc.includes("_spRiskToggle('RM-BASE')"), '模型启停按钮已移除');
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
  const rows = document.querySelectorAll('#spf_rmbands_0 tr');
  assert.ok(rows.length > 0, '模型卡片应内联渲染分数区间');
  assert.ok(document.getElementById('spf_rmbands_0'), '区间容器应存在');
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
  assert.ok(!html.includes('编码体系') && !html.includes('约束条件') && !html.includes('取值范围') && !html.includes('取数方式'), '合并表已移除约束条件、取值范围、编码体系、取数方式四列');
  /* 要素页只做字段元数据的定义：模板导出属 607、采集/建模是独立页签，
     都不从这里跳转，避免页签之间互相插按钮 */
  assert.ok(!html.includes('下载空白模板'), '模板导出不放在要素页');
  assert.ok(!html.includes('去采集') && !html.includes('去建模'), '要素页不带跨页签跳转');
  /* 覆盖率与校验属数据质控（0063），不在要素元数据表上 */
  assert.ok(!html.includes('覆盖率') && !html.includes('>校验<'), '要素表不含覆盖率与校验列');
});

check('三个面板纵向排列：评分规则仅保留配置，风险分级保留已有模型卡片，不展示警戒线或新增模型', () => {
  run.window._spCfgTabSwitch('qc');
  const qc = run.window.renderSpecialtyPortrait('config');
  assert.ok(qc.includes('class="sp-cfg-stack"'), 'qc 应为纵向区块容器');
  assert.ok(!/class="sp-2col"/.test(qc), 'qc 不应出现两列栅格');
  assert.equal((qc.match(/<div class="panel"><div class="panel-header">/g) || []).length, 3, 'qc 应展示评分规则、风险分级、更新频率三个面板');
  const order = ['① 智能评分规则', '② 风险分级', '③ 画像更新频率'];
  for (const t of order) assert.ok(qc.includes(t), '同页应含 ' + t);
  const pos = order.map(t => qc.indexOf(t));
  assert.deepEqual(pos.slice().sort((a, b) => a - b), pos, '面板顺序：评分规则 → 风险分级 → 更新频率');
  assert.ok(!qc.includes('按当前配置计分') && !qc.includes('可计分 / 已配评分项') && !qc.includes('折算到综合分'), '评分规则面板内不再展示计分摘要与维度得分表');
  const panelEnd = qc.indexOf('② 风险分级');
  const rulePanel = qc.slice(pos[0], panelEnd);
  assert.ok(!rulePanel.includes('新增评分项') && !rulePanel.includes('_spScoreRuleAdd(') && !rulePanel.includes('_spScoreRuleToggle(') && !rulePanel.includes('_spScoreRuleEdit(') && !rulePanel.includes('>编辑</button>') && !rulePanel.includes('class="sp-cfg-summary"'), '评分规则面板只保留配置表与状态展示，不提供新增、编辑、启停按钮，不夹带摘要或维度明细');
  assert.ok(!qc.includes('② 评分警戒与风险分级') && !qc.includes('③ 风险分级') && !qc.includes('④ 画像更新频率'), '不保留旧标题、独立警戒线或第四面板');
  assert.ok(!qc.includes('评分警戒线') && !qc.includes('保存警戒线') && !qc.includes('综合评分低于') && !qc.includes('告警线 ') && !qc.includes('id="spScoreAlert"') && !qc.includes('_spScoreAlertSave()'), '评分警戒线配置整块已移除，含标题摘要、输入框、保存按钮与处理入口');
  const riskBodyPos = qc.indexOf('风险等级', pos[1]);
  assert.ok(riskBodyPos > pos[1], '风险面板直接展示风险等级与模型卡片');
  assert.ok(!qc.includes('风险分级模型') && !qc.includes('sp-cfg-block-head') && !qc.includes('sp-cfg-block-title'), '风险分级模型小标题块已移除');
  assert.ok(!qc.includes('新增模型') && !qc.includes('收起新增') && !qc.includes('_spRiskAdd()') && !qc.includes('_spRiskSaveNew()') && !qc.includes('_spRiskCancelNew()'), '风险分级不再提供新增模型入口');
  assert.ok(qc.includes("_spRiskEdit('RM-BASE')"), '已有风险模型默认只读，提供编辑入口');
  assert.ok(!qc.includes('_spRiskToggle('), '风险模型停用/启用入口已移除');
  assert.ok(!qc.includes("_spRiskSave('RM-BASE')") && !qc.includes("_spRiskCancel('RM-BASE')"), '只读态不直接展示保存或取消按钮');
  assert.ok(!qc.includes('两者的关系') && !qc.includes('class="sp-cfg-hint"') && !qc.includes('class="sp-cfg-block-desc"'), '合并面板不再附带解释说明');
  assert.ok(pos[2] > riskBodyPos, '画像更新频率位于风险分级内容之后');
  assert.ok(!qc.includes('维度权重分配配置'), '维度权重分配面板已从 qc 页签删除');
  assert.ok(!qc.includes('已停用（不参与合计）'), '权重只读展示已不再出现在 qc 页签');
  assert.ok(!qc.includes('缺失率阈值'), '不再按规则配置缺失率阈值');
  assert.ok(!qc.includes('风险试算'), '风险试算已移除');
  const tabs = [...qc.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.ok(!tabs.includes('智能评分与风险'), '不应再独立成页签');
  assert.ok(!tabs.includes('维度权重与阈值'), '不应再独立成页签');
});

check('画像更新频率：最低每日一次，仅每日/每周/每月，可保存并持久化', () => {
  const b = boot();
  assert.equal(b.T._spUpdateFreq().freq, '每日', '默认每日');
  assert.ok(/每日 02:00/.test(b.T.spUpdateFreqText()), b.T.spUpdateFreqText());
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  assert.ok(document.getElementById('spf_upfreq'), '应有频率下拉');
  assert.ok(document.getElementById('spf_uptime'), '应有时点输入');
  assert.ok(document.getElementById('pageContainer').innerHTML.includes('画像更新频率'), '应有更新频率区块');
  const freqSel=document.getElementById('spf_upfreq');
  assert.deepEqual(Array.from(freqSel.options).map(o=>String(o.textContent).trim()), ['每日','每周','每月'], '刷新频率不提供实时和每小时');

  /* 每周：时点 + 星期 */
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

  /* 即使伪造实时选项，保存也被拒绝并保留原配置 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const selNow=document.getElementById('spf_upfreq');
  const fake=document.createElement('option');fake.value='实时';fake.textContent='实时';selNow.appendChild(fake);
  pick('spf_upfreq', '实时');
  b.window._spUpdateFreqChange('实时');
  b.window._spUpdateFreqSave();
  closeModals();
  assert.equal(b.T._spUpdateFreq().freq, '每周', '实时刷新不应保存');
  assert.equal(b.T._spUpdateFreq().time, '03:30', '被拒绝时保留原时点');

  /* 非法时点被拦截，不改变原配置 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  pick('spf_upfreq', '每日');
  b.window._spUpdateFreqChange('每日');
  document.getElementById('spf_uptime').value = '25:99';
  b.window._spUpdateFreqSave();
  assert.equal(b.T._spUpdateFreq().freq, '每周', '非法时点不应保存');
  assert.equal(b.T._spUpdateFreq().time, '03:30', '非法时点不覆盖原时点');
  closeModals();

  /* 每日合法保存并持久化 */
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  pick('spf_upfreq', '每日');
  b.window._spUpdateFreqChange('每日');
  document.getElementById('spf_uptime').value = '04:05';
  b.window._spUpdateFreqSave();
  closeModals();
  assert.equal(b.T._spUpdateFreq().freq, '每日');
  assert.equal(b.T._spUpdateFreq().time, '04:05');
  assert.ok(/每日 04:05/.test(b.T.spUpdateFreqText()), b.T.spUpdateFreqText());
  const reloaded = boot(b.mem);
  assert.equal(reloaded.T._spUpdateFreq().freq, '每日', '刷新后频率保留');
  assert.equal(reloaded.T._spUpdateFreq().time, '04:05', '刷新后时点保留');

  /* 旧存档实时 / 每小时归并为每日，非法采集间隔恢复 24 小时 */
  const legacyMem = Object.assign({}, b.mem);
  const raw = JSON.parse(legacyMem['jx.sp.meta.v1']);
  raw.updateFreq = {freq:'实时',time:'03:30'};
  raw.dsCfg.freq = {mode:'每小时',interval:6};
  legacyMem['jx.sp.meta.v1'] = JSON.stringify(raw);
  const migrated = boot(legacyMem);
  assert.equal(migrated.T._spUpdateFreq().freq, '每日', '旧实时刷新迁移为每日');
  assert.equal(migrated.T._spUpdateFreq().time, '03:30', '迁移保留合法时点');
  assert.equal(migrated.T._spDsCfg().freq.mode, '每日', '旧每小时采集迁移为每日');
  assert.equal(migrated.T._spDsCfg().freq.interval, 24, '不足一天的采集间隔恢复为 24 小时');
});

check('配置页移除版本与归档入口及详情，保留质控规则配置且无配置顺序条', () => {
  const html = run.window.renderSpecialtyPortrait('config');
  const tabs = [...html.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(tabs, ['维度定义', '画像要素与映射规则', '阈值·评分·风险配置', '数据源配置', '质控规则配置', 'NLP记录'], '页签只保留有效配置项，要素与映射合并');
  assert.ok(!html.includes('版本与归档'), '版本与归档页签已删除');
  assert.ok(!html.includes('配置顺序'), '顶部配置顺序条已删除');
  assert.ok(!html.includes('来源系统与字段只在「映射规则」中绑定'), '顺序条提示文字已删除');
  run.window._spCfgTabSwitch('ver');
  const fallback = run.window.renderSpecialtyPortrait('config');
  assert.ok(!fallback.includes('画像版本') && !fallback.includes('画像归档') && !fallback.includes('患者画像快照'), '旧 ver 入口不再渲染版本归档详情');
  assert.ok(fallback.includes('维度定义'), '旧 ver 入口回落到维度定义');
  ['_spVerView','_spArcView','_spArcDownload','_spDoArchive','_spArchiveConfirm'].forEach(k => assert.equal(run.window[k], undefined, k + ' 应随详情页删除'));
});

check('维度权重随维度定义一并配置：停用/启用/新增/编辑均校验合计 100%，未通过不改动配置', () => {
  const b = boot(); const w = b.window; const Tb = b.T;
  const dims = () => Tb._spDims(); const ws = () => Tb._spWeights();
  const W = n => {
    const dm = dims().find(d => d.code === n) || dims().find(d => d.name === n);
    const r = ws().find(x => x.dim === (dm ? dm.name : n)); return r ? r.w : null;
  };
  const ins = () => Array.from(document.querySelectorAll('#spf_wbox .sp-dimw-in'));
  const setW = (code, v) => {
    const el = document.querySelector('#spf_wbox .sp-dimw-in[data-code="' + code + '"]');
    assert.ok(el, '缺少维度输入框 ' + code); el.value = String(v); w._spDimWeightChanged();
  };
  const err = () => { const e = document.getElementById('spf_werr'); return e && e.style.display !== 'none' ? e.textContent : ''; };

  /* 停用弹窗：列出其余启用维度并预填原权重，合计 70% 未凑满不能直接保存 */
  w._spDimToggle('TREAT');
  assert.deepEqual(ins().map(e => e.getAttribute('data-code')), ['PATIENT', 'TUMOR', 'OUTCOME']);
  assert.equal(document.getElementById('spf_wtotal').textContent, '70%');
  /* 合计不足 */
  setW('PATIENT', 30); setW('TUMOR', 40); setW('OUTCOME', 20);
  w._spDimToggleSave('TREAT');
  assert.ok(/还差 10%/.test(err()), '应提示差额：' + err());
  assert.equal(dims().find(d => d.code === 'TREAT').on, true, '校验失败不得停用');
  assert.equal(W('PATIENT'), 20, '校验失败不得写入任何权重'); assert.equal(W('TREAT'), 30);
  assert.ok(document.getElementById('spf_wbox'), '校验失败应保留弹窗');
  /* 超出 100 */
  setW('TUMOR', 60);
  w._spDimToggleSave('TREAT');
  assert.ok(/超出 10%/.test(err()), '应提示超出：' + err());
  assert.equal(dims().find(d => d.code === 'TREAT').on, true);
  assert.equal(W('TUMOR'), 30);
  /* 非整数 / 负数 / 超 100 的单项 */
  setW('TUMOR', -1); w._spDimToggleSave('TREAT'); assert.ok(/0–100 的整数/.test(err()), err());
  setW('TUMOR', '12.5'); w._spDimToggleSave('TREAT'); assert.ok(/0–100 的整数/.test(err()), err());
  setW('TUMOR', 101); w._spDimToggleSave('TREAT'); assert.ok(/0–100 的整数/.test(err()), err());
  /* 调平后原子保存：停用成功，启用的三个维度合计 100%，被停用维度保留记录但不计入合计 */
  setW('PATIENT', 40); setW('TUMOR', 40); setW('OUTCOME', 20);
  w._spDimToggleSave('TREAT');
  assert.equal(dims().find(d => d.code === 'TREAT').on, false);
  assert.equal(W('PATIENT'), 40); assert.equal(W('TUMOR'), 40); assert.equal(W('OUTCOME'), 20);
  assert.equal(W('TREAT'), 30, '停用后保留原权重记录');
  assert.equal(Tb.spWeightTotal(), 100, '合计只统计启用维度');
  assert.equal(document.getElementById('spf_wbox'), null, '保存成功后弹窗关闭');
  assert.ok(b.mem && Object.keys(b.mem).length > 0, '权重已随配置持久化');

  /* 评分页签不再展示维度权重分配面板：权重只在「维度定义」弹窗中配置 */
  w._spCfgTabSwitch('qc'); document.getElementById('pageContainer').innerHTML = w.renderSpecialtyPortrait('config');
  const qc = document.getElementById('pageContainer').innerHTML;
  assert.ok(!qc.includes('维度权重分配配置'), '评分页签不再展示维度权重分配面板');
  assert.ok(!qc.includes('保存权重'), '权重配置不再出现在评分页签');
  assert.ok(!/id="spw_/.test(qc), '权重输入框只在维度定义弹窗中');
  assert.ok(!qc.includes('已停用（不参与合计）'), '权重只读提示已随面板移除');
  assert.ok(qc.includes('② 风险分级'), '风险分级面板正常渲染');

  /* 重新启用：预填保留的 30%，合计 130% 须先调平 */
  w._spDimToggle('TREAT');
  assert.equal(ins().length, 4);
  assert.equal(document.querySelector('#spf_wbox .sp-dimw-in[data-code="TREAT"]').value, '30');
  assert.equal(document.getElementById('spf_wtotal').textContent, '130%');
  w._spDimToggleSave('TREAT');
  assert.ok(/超出 30%/.test(err()), err());
  assert.equal(dims().find(d => d.code === 'TREAT').on, false, '未调平不得启用');
  setW('TREAT', 10); setW('TUMOR', 30);
  w._spDimToggleSave('TREAT');
  assert.equal(dims().find(d => d.code === 'TREAT').on, true);
  assert.equal(W('TREAT'), 10); assert.equal(Tb.spWeightTotal(), 100);

  /* 新增维度：弹窗里带新维度权重输入；不调平不能保存 */
  w._spDimAdd();
  setVal('spf_dcode', 'LAB'); setVal('spf_dname', '检验指标'); setVal('spf_ddesc', '实验室检查');
  const newIn = document.getElementById('spf_wnew');
  assert.ok(newIn, '新增弹窗应含新维度权重输入');
  newIn.value = '10'; w._spDimWeightChanged();
  assert.equal(document.getElementById('spf_wtotal').textContent, '110%');
  w._spDimSave();
  assert.ok(/超出 10%/.test(err()), '新维度权重使合计 110% 应被拦截：' + err());
  assert.equal(dims().some(d => d.code === 'LAB'), false, '校验失败不得新增维度');
  setW('OUTCOME', 10);
  w._spDimSave();
  assert.equal(dims().find(d => d.code === 'LAB').name, '检验指标');
  assert.equal(W('检验指标'), 10, '新维度权重按填写值写入');
  assert.equal(W('OUTCOME'), 10); assert.equal(Tb.spWeightTotal(), 100);

  /* 编辑改名：权重跟随新名称，且弹窗内仍展示权重供一并保存 */
  w._spDimEdit('LAB');
  assert.equal(ins().length, 5, '编辑启用维度时分配区列出全部启用维度');
  setVal('spf_dname', '实验室检验'); w._spDimNameInput('实验室检验');
  assert.equal(document.getElementById('spf_wlabel_target').textContent, '实验室检验');
  w._spDimSave('LAB');
  assert.equal(dims().find(d => d.code === 'LAB').name, '实验室检验');
  assert.equal(W('实验室检验'), 10, '改名后权重跟随新名称');
  assert.ok(!ws().some(x => x.dim === '检验指标'), '旧名称不残留权重记录');
  assert.equal(Tb.spWeightTotal(), 100);

  /* 编辑时改乱权重同样被拦截，原名与原权重都不变 */
  w._spDimEdit('LAB');
  document.getElementById('spf_wtarget').value = '50'; w._spDimWeightChanged();
  w._spDimSave('LAB');
  assert.ok(/超出 40%/.test(err()), err());
  assert.equal(dims().find(d => d.code === 'LAB').name, '实验室检验');
  assert.equal(W('实验室检验'), 10);
  assert.ok(document.getElementById('spf_wbox'), '拦截后弹窗保留');

  /* 持久化后重新加载仍一致 */
  const r = boot(b.mem);
  assert.equal(r.T._spDims().find(d => d.code === 'LAB').name, '实验室检验');
  assert.equal(r.T.spWeightOfName('实验室检验'), 10);
  assert.equal(r.T.spWeightTotal(), 100);
});

check('新增维度弹窗校验：编码非法、重名或权重不合法时都不写入', () => {
  closeModals();
  const b = boot(); const w = b.window; const Tb = b.T;
  const count = Tb._spDims().length;
  w._spDimAdd();
  setVal('spf_dcode', 'bad-code'); setVal('spf_dname', '测试维度');
  w._spDimSave();
  assert.equal(Tb._spDims().length, count, '非法编码不新增');
  assert.ok(document.getElementById('spf_wbox'), '弹窗保留');
  setVal('spf_dcode', 'PATIENT');
  w._spDimSave();
  assert.equal(Tb._spDims().length, count, '重复编码不新增');
  setVal('spf_dcode', 'TESTDIM');
  document.getElementById('spf_wnew').value = '-5';
  w._spDimSave();
  assert.ok(/0–100 的整数/.test(document.getElementById('spf_werr').textContent));
  assert.equal(Tb._spDims().length, count, '非法权重不新增');
  assert.equal(Tb.spWeightTotal(), 100, '非法尝试不影响既有权重');
  /* 输入阶段直接拦截负数与非数字：负号、正号、小数点、e/E 等键入不生效，粘贴的符号自动去掉 */
  const wIn = document.getElementById('spf_wnew');
  assert.ok(/onkeydown="return window\._spDimWeightKey\(event\)"/.test(wIn.outerHTML), '权重输入框绑定按键拦截');
  assert.ok(/oninput="window\._spDimWeightInput\(this\)"/.test(wIn.outerHTML), '权重输入框绑定输入清洗');
  for (const key of ['-', '+', '.', ',', 'e', 'E', 'a', ' ']) {
    let prevented = 0;
    assert.equal(w._spDimWeightKey({ key, preventDefault() { prevented++; } }), false, '应拦截非数字键：' + JSON.stringify(key));
    assert.equal(prevented, 1, '非数字键入应阻止默认输入：' + JSON.stringify(key));
  }
  for (const key of ['0', '5', '9', 'Backspace', 'Delete', 'Tab', 'ArrowLeft']) {
    assert.equal(w._spDimWeightKey({ key }), true, '允许数字与编辑键：' + key);
  }
  wIn.value = '-12';
  w._spDimWeightInput(wIn);
  assert.equal(wIn.value, '12', '负号被去掉，输入框不留负值');
  assert.equal(document.getElementById('spf_wtotal').textContent, '112%', '清洗后按非负值实时合计');
  wIn.value = '-0';
  w._spDimWeightInput(wIn);
  assert.equal(wIn.value, '0', '负零也归为零');
  wIn.value = '12.5';
  w._spDimWeightInput(wIn);
  assert.equal(wIn.value, '12.5', '小数不静默变成其他数值，保留给合计与保存校验拦截');
  assert.equal(document.getElementById('spf_wtotal').textContent, '—', '小数使合计无效');
  wIn.value = '0';
  w._spDimWeightChanged();
});

check('维度定义表不提供排序操作：无排序列与上下移按钮，维度顺序与权重展示保持稳定并持久化', () => {
  closeModals();
  const b = boot(); const w = b.window; const Tb = b.T;
  const names = () => Array.from(Tb.spDimNames(false));
  const wdims = () => Array.from(Tb._spWeights(), x => x.dim);
  const wvals = () => Array.from(Tb._spWeights(), x => x.w);
  const orders = () => Array.from(Tb._spDims(), d => d.order);
  assert.deepEqual(names(), ['患者基础', '肿瘤特征', '诊疗过程', '随访与结局']);
  assert.deepEqual(wdims(), names(), '权重记录与维度顺序一致');
  assert.deepEqual(wvals(), [20, 30, 30, 20], '权重数值与所属维度对应，不被错配');
  assert.deepEqual(orders(), [1, 2, 3, 4], '保留的排序值连续');
  assert.equal(Tb.spWeightTotal(), 100);

  /* 页面渲染：不再有「排序」列及上移/下移按钮 */
  w._spCfgTabSwitch('dim');
  const html = w.renderSpecialtyPortrait('config');
  assert.ok(!html.includes('>排序<'), '维度表不应有排序列');
  assert.ok(!html.includes('上移') && !html.includes('下移'), '维度表不应有上移/下移按钮');
  assert.ok(!html.includes('_spDimMove'), '渲染结果不应绑定排序处理');
  assert.equal(typeof w._spDimMove, 'undefined', '排序处理入口已移除');
  assert.equal((html.match(/<th\b/g) || []).length, 7, '维度表表头为 7 列');
  assert.equal((html.match(/<td\b/g) || []).length, 28, '4 个维度每行 7 列');
  assert.ok(html.indexOf('患者基础') < html.indexOf('肿瘤特征') && html.indexOf('肿瘤特征') < html.indexOf('诊疗过程'), '表格按保留顺序渲染');

  /* 新增维度仍追加在末尾 */
  w._spDimAdd();
  setVal('spf_dcode', 'NEWDIM'); setVal('spf_dname', '新维度');
  w._spDimSave();
  assert.deepEqual(names(), ['患者基础', '肿瘤特征', '诊疗过程', '随访与结局', '新维度']);

  /* 刷新后顺序保持 */
  const r = boot(b.mem);
  assert.deepEqual(Array.from(r.T.spDimNames(false)), ['患者基础', '肿瘤特征', '诊疗过程', '随访与结局', '新维度']);
  assert.deepEqual(Array.from(r.T._spDims(), d => d.order), [1, 2, 3, 4, 5]);
  assert.deepEqual(Array.from(r.T._spWeights(), x => x.dim), Array.from(r.T.spDimNames(false)));
});

check('画像配置各页签不再附带多余解释说明', () => {
  const tabs = ['dim', 'elem', 'rule', 'qc', 'ds', 'check', 'ver', 'nlp']; // rule / ver 为已合并或移除的旧入口，仍应正常回落渲染
  for (const t of tabs) {
    run.window._spCfgTabSwitch(t);
    const html = run.window.renderSpecialtyPortrait('config');
    assert.ok(!html.includes('class="sp-cfg-hint"'), t + ' 页签不含说明行');
    assert.ok(!html.includes('class="sp-cfg-block-desc"'), t + ' 页签不含分块副说明');
  }
  run.window._spCfgTabSwitch('qc');
  const qc = run.window.renderSpecialtyPortrait('config');
  assert.ok(!qc.includes('两者的关系') && !qc.includes('（选填，留空自动生成') && !qc.includes('区间不得重叠'), '风险卡片与标签不再附带解释文字');
});

check('风险区间卡片默认只读：点编辑才渲染起止分输入，缺口阻断保存，修正后保存回只读', () => {
  const b = boot();
  const T = b.T;
  const model = T._spRiskModels()[0];
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  const card = () => document.querySelector('[data-risk-model="RM-BASE"]');
  const trs = () => Array.from(document.querySelectorAll('#spf_rmbands_0 tr'));
  const msg = () => document.getElementById('spf_rmmsg_0').textContent;
  assert.equal(card().getAttribute('data-risk-editing'), '0', '模型卡片默认只读');
  assert.equal(card().querySelectorAll('input,select').length, 0, '只读态不展示输入框或下拉');
  assert.deepEqual(Array.from(card().querySelectorAll('thead th')).map(x => x.textContent.trim()), ['分数区间', '风险等级'], '只读表格只有两列，没有操作列');
  assert.equal(card().querySelectorAll('tbody button').length, 0, '每行不提供删除按钮');
  assert.deepEqual(Array.from(card().querySelectorAll('.rm-view-range')).map(x => x.textContent.replace(/\s+/g, ' ').trim()), ['0 ～ 59.9 分', '60 ～ 79.9 分', '80 ～ 100 分']);
  assert.ok(msg().includes('首尾相接'), '默认区间状态正常');

  b.window._spRiskEdit('RM-BASE');
  assert.equal(card().getAttribute('data-risk-editing'), '1', '点编辑进入编辑态');
  assert.deepEqual(Array.from(card().querySelectorAll('button')).map(x => x.textContent.trim()), ['取消', '保存'], '编辑态显示取消与保存');
  assert.equal(trs().length, 3);
  assert.deepEqual(trs().map(tr => tr.querySelector('.rm-min').value), ['0', '60', '80']);
  assert.deepEqual(trs().map(tr => tr.querySelector('.rm-max').value), ['59.9', '79.9', '100']);
  /* 人为留出缺口：第二段结束分改为 70，第三段仍从 80 起，缺口为 70.1–79.9 */
  trs()[1].querySelector('.rm-max').value = '70';
  b.window._spRiskBandsSync('0');
  assert.ok(msg().includes('缺少') && msg().includes('70.1') && msg().includes('79.9'), '实时校验指出缺口：' + msg());
  assert.ok(trs()[1].querySelector('.rm-max').classList.contains('sp-risk-err'), '出错行标红');
  const before = JSON.stringify(model.bands);
  b.window._spRiskSave('RM-BASE');
  assert.equal(JSON.stringify(model.bands), before, '有缺口时禁止保存，不改动模型数据');
  assert.equal(card().getAttribute('data-risk-editing'), '1', '保存被拦截后留在编辑态，保留输入');
  assert.equal(trs()[1].querySelector('.rm-max').value, '70', '非法输入未被静默改写');

  trs()[1].querySelector('.rm-max').value = '79.9';
  b.window._spRiskBandsSync('0');
  assert.ok(msg().includes('首尾相接'), '修正缺口后恢复通过');
  b.window._spRiskSave('RM-BASE');
  assert.equal(card().getAttribute('data-risk-editing'), '0', '保存成功回只读');
  assert.equal(card().querySelectorAll('input,select').length, 0, '保存后不再显示编辑控件');
  assert.deepEqual(JSON.parse(JSON.stringify(T._spRiskModels()[0].bands)), [
    { min: 0, max: 59.9, level: '高危' }, { min: 60, max: 79.9, level: '中危' }, { min: 80, max: 100, level: '低危' }
  ]);
  assert.equal(T.spRiskLevelOfScore(59.9).level, '高危');
  assert.equal(T.spRiskLevelOfScore(60).level, '中危');
  assert.equal(T.spRiskLevelOfScore(80).level, '低危');
});

check('风险模型卡片移除行删除、增区间与停用启用入口，只保留只读/编辑切换', () => {
  const b = boot();
  b.window._spCfgTabSwitch('qc');
  const html = b.window.renderSpecialtyPortrait('config');
  for (const removed of ['_spRiskBandAdd', '_spRiskBandDel', '_spRiskToggle', '增加区间']) {
    assert.ok(!html.includes(removed), '不应再渲染入口：' + removed);
  }
  for (const removed of ['_spRiskBandAdd', '_spRiskBandDel', '_spRiskToggle']) {
    assert.equal(typeof b.window[removed], 'undefined', '处理入口已移除：' + removed);
  }
  document.getElementById('pageContainer').innerHTML = html;
  const card = document.querySelector('[data-risk-model="RM-BASE"]');
  const buttons = Array.from(card.querySelectorAll('button')).map(x => x.textContent.trim());
  assert.deepEqual(buttons, ['编辑'], '只读态卡片仅保留编辑按钮');
  assert.ok(!card.textContent.includes('操作') && !card.textContent.includes('停用') && !card.textContent.includes('启用模型'), '卡片不含操作列、停用或启用按钮');
  b.window._spRiskEdit('RM-BASE');
  const editButtons = Array.from(document.querySelector('[data-risk-model="RM-BASE"]').querySelectorAll('button')).map(x => x.textContent.trim());
  assert.deepEqual(editButtons, ['取消', '保存'], '编辑态仅有取消与保存');
  b.window._spRiskCancel('RM-BASE');
  const afterCancel = document.querySelector('[data-risk-model="RM-BASE"]');
  assert.equal(afterCancel.getAttribute('data-risk-editing'), '0', '取消后回到只读');
  assert.deepEqual(Array.from(afterCancel.querySelectorAll('button')).map(x => x.textContent.trim()), ['编辑']);
  assert.equal(JSON.parse(JSON.stringify(b.T._spRiskModels()[0].bands))[0].max, 59.9, '取消不改动模型数据');
});

check('历史存档的区间缺口在加载时按顺序自动归并为连续区间', () => {
  const legacy = {
    'jx.sp.meta.v1': JSON.stringify({
      elements: [], mapRules: [], weights: [],
      riskModels: [{ id: 'RM-GAP', name: '旧缺口模型', on: true, bands: [{ min: 0, max: 49.9, level: '高危' }, { min: 60, max: 100, level: '低危' }] }]
    })
  };
  const b = boot(legacy);
  const m = b.T._spRiskModels()[0];
  assert.deepEqual(JSON.parse(JSON.stringify(m.bands)), [
    { min: 0, max: 49.9, level: '高危' }, { min: 50, max: 100, level: '低危' }
  ], '旧缺口数据加载后成为连续区间');
  assert.equal(b.T.spRiskLevelOfScore(55).level, '低危', '原缺口分数也有确定等级');
});

console.log('\n' + count + ' metadata checks passed (no browser launched).');
