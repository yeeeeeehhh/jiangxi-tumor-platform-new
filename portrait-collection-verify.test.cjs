/* 画像配置 · 采集核验验收：页签 / 规则库 / 弹窗表单 / 试运行 / 持久化 / 原型核验入口。
   页面结构与质控规则配置同构：工具栏筛选 + 规则表 + 行操作，表单在弹窗内。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require(process.env.SP_DOM_MODULE || 'linkedom');
const { document, HTMLElement } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
HTMLElement.prototype.scrollIntoView = () => {};
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }
function closeModals() { const pc = document.getElementById('pageContainer'); if (pc) pc.innerHTML = ''; }
function pick(id, value) {
  const sel = document.getElementById(id); assert.ok(sel, id + ' 缺少控件');
  let opt = Array.from(sel.options).find(o => o.value === value);
  if (!opt) opt = Array.from(sel.options).find(o => (o.textContent || '').trim() === value);
  assert.ok(opt, id + ' 无取值 ' + value);
  Array.from(sel.options).forEach(o => o.removeAttribute('selected'));
  opt.selected = true; opt.setAttribute('selected', '');
}
function setVal(id, value) { const el = document.getElementById(id); assert.ok(el, '缺少控件 ' + id); el.value = value; }
function boot(storage) {
  const mem = storage || {};
  const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const window = { document, __SP_TEST__: true, dictCatalogs: [], dictLogData: [] };
  const context = vm.createContext({ window, document, Date, console, setTimeout() {}, clearTimeout() {}, toast() {}, localStorage, Blob: class {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, navigator: {}, mem });
  for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), context);
  return { T: window.__SP_TEST__, window, mem };
}
function mountCheck(w) {
  w._spCfgTabSwitch('check');
  document.getElementById('pageContainer').innerHTML = w.renderSpecialtyPortrait('config');
  return document.querySelector('#spCfgBody').innerHTML;
}
/* 在弹窗中填一条逻辑冲突规则 */
function fillLogic(b, over) {
  b.window._spVerifyAdd();
  const o = over || {};
  setVal('spvf_name', o.name || '确诊日期晚于首次治疗日期');
  if (o.type === 'number') {
    b.window._spVerifyFormType('number');
    pick('spvf_numfield', o.numField || 'age');
    pick('spvf_op', o.op || '>');
    setVal('spvf_min', o.min || '120');
    if (o.max !== undefined) setVal('spvf_max', o.max);
  } else {
    pick('spvf_objA', o.objA || 'diagdate');
    pick('spvf_rel', o.rel || '晚于');
    pick('spvf_objB', o.objB || 'tfirst');
  }
  pick('spvf_level2', o.level || '警告');
  setVal('spvf_message', o.message || '确诊日期不得晚于首次治疗日期');
}

const run = boot();

check('采集核验页签位于数据源配置之后', () => {
  const html = run.window.renderSpecialtyPortrait('config');
  const tabs = [...html.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.ok(tabs.includes('采集核验'));
  assert.ok(tabs.indexOf('采集核验') > tabs.indexOf('数据源配置'));
});

check('主视图是规则库：筛选栏 + 规则表 + 新增/试运行入口', () => {
  const html = mountCheck(run.window);
  assert.ok(html.includes('sp-filter-bar'), '应有筛选栏');
  assert.ok(html.includes('核验规则'), '应有规则库面板');
  assert.ok(html.includes('规则编号') && html.includes('条件摘要') && html.includes('自动拦截'), '应有标准列');
  assert.ok(html.includes('新增规则') && html.includes('试运行'), '应有新增与试运行入口');
  assert.ok(html.includes('共 '), '应显示规则条数统计');
});

check('列表页不再常驻规则设计区与原型执行区', () => {
  const html = mountCheck(run.window);
  assert.ok(!html.includes('规则设计区'), '设计区应改为弹窗');
  assert.ok(!html.includes('试运行 / 实时核验区'), '试运行区应改为弹窗');
  assert.ok(!html.includes('原型执行'), '列表页不应出现原型说明条');
  assert.ok(!html.includes('sp-2col'), '不应再有左右并排的设计区');
});

check('空态文案随筛选状态变化', () => {
  const b = boot();
  let html = mountCheck(b.window);
  assert.ok(html.includes('尚未配置核验规则'), '无规则时给出引导');
  b.window._spVerifyFilter = { type: 'logic', level: '', status: '', q: '' };
  html = mountCheck(b.window);
  assert.ok(html.includes('尚未配置核验规则'));
});

check('新增规则走弹窗表单，保存后进入规则表', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b);
  b.window._spVerifyFormSave(0);
  closeModals();
  const rules = b.T._verifyRules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].level, '警告');
  assert.equal(rules[0].type, 'logic');
  assert.equal(b.T.verifyConditionText(rules[0]), '确诊日期 晚于 首次治疗日期');
  const html = mountCheck(b.window);
  assert.ok(html.includes('VR-001'));
  assert.ok(html.includes('确诊日期 晚于 首次治疗日期'));
});

check('数值异常：非数值字段被拒，区间上限须大于下限', () => {
  const b = boot(); mountCheck(b.window);
  b.window._spVerifyAdd();
  b.window._spVerifyFormType('number');
  const opts = Array.from(document.getElementById('spvf_numfield').options).map(o => o.value);
  assert.ok(opts.includes('age'), '数值字段下拉应包含年龄');
  assert.ok(!opts.includes('sex'), '非数值字段不应出现');
  pick('spvf_numfield', 'age'); pick('spvf_op', '区间');
  setVal('spvf_name', '年龄区间'); setVal('spvf_message', '年龄异常');
  setVal('spvf_min', '10'); setVal('spvf_max', '5');
  b.window._spVerifyFormSave(0); closeModals();
  assert.equal(b.T._verifyRules().length, 0, '区间倒置不应保存');
  mountCheck(b.window);
  fillLogic(b, { type: 'number', name: '年龄区间', min: '10', max: '120', op: '区间', message: '年龄异常' });
  b.window._spVerifyFormSave(0); closeModals();
  const r = b.T._verifyRules();
  assert.equal(r.length, 1); assert.equal(r[0].type, 'number'); assert.equal(r[0].op, '区间');
});

check('级别与自动拦截联动，仅严重可开', () => {
  const b = boot(); mountCheck(b.window);
  b.window._spVerifyAdd();
  pick('spvf_level2', '提示');
  b.window._spVerifyFormLevel('提示');
  assert.ok(document.getElementById('spvf_block').disabled, '非严重级别拦截应禁用');
  b.window._spVerifyFormLevel('严重');
  assert.ok(!document.getElementById('spvf_block').disabled, '严重级别应允许开启拦截');
  closeModals();
});

check('启用/停用直接切换，统计同步', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b); b.window._spVerifyFormSave(0); closeModals();
  const id = b.T._verifyRules()[0].id;
  assert.equal(b.T._verifyRules()[0].on, false, '新建默认停用');
  let html = mountCheck(b.window);
  assert.ok(html.includes('启用 0 条'), '停用状态下启用数应为 0');
  b.window._spVerifyToggle(id);
  assert.equal(b.T._verifyRules()[0].on, true);
  html = mountCheck(b.window);
  assert.ok(html.includes('启用 1 条'), '启用后启用数应为 1');
  b.window._spVerifyToggle(id);
  html = mountCheck(b.window);
  assert.ok(html.includes('启用 0 条'), '再次停用后启用数应为 0');
});

check('筛选按类型/级别/状态/关键字过滤', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b, { name: '规则甲', level: '严重', message: '甲' }); b.window._spVerifyFormSave(0); closeModals();
  mountCheck(b.window);
  fillLogic(b, { type: 'number', name: '规则乙', level: '提示', message: '乙', min: '200' }); b.window._spVerifyFormSave(0); closeModals();
  /* 通过页面控件筛选，模拟真实操作路径：先重置筛选状态，重新挂载后只设一个条件 */
  function filterBy(id, value) {
    b.window._spVerifyFilterReset();   // 清空筛选（内部会 spRefresh）
    mountCheck(b.window);              // 重新挂到测试容器
    const sel = document.getElementById(id);
    assert.ok(sel, id + ' 不存在');
    Array.from(sel.options).forEach(o => o.removeAttribute('selected'));
    const opt = Array.from(sel.options).find(o => (o.value || (o.textContent || '').trim()) === value);
    assert.ok(opt, id + ' 无取值 ' + value);
    opt.selected = true; opt.setAttribute('selected', '');
    b.window._spVerifyFilterSet();
    return document.querySelector('#spCfgBody').innerHTML;
  }
  let html = filterBy('spvf_type', 'number');
  assert.ok(html.includes('规则乙') && !html.includes('规则甲'), '按类型过滤');
  html = filterBy('spvf_level', '严重');
  assert.ok(html.includes('规则甲') && !html.includes('规则乙'), '按级别过滤');
  b.window._spVerifyFilterReset();
  mountCheck(b.window);
  setVal('spvf_q', '乙'); b.window._spVerifyFilterSet();
  html = document.querySelector('#spCfgBody').innerHTML;
  assert.ok(html.includes('规则乙') && !html.includes('规则甲'), '按关键字过滤');
  b.window._spVerifyFilterReset();
  mountCheck(b.window);
  setVal('spvf_q', '找不到'); b.window._spVerifyFilterSet();
  html = document.querySelector('#spCfgBody').innerHTML;
  assert.ok(html.includes('无匹配规则'), '无结果空态');
});

check('试运行走弹窗，命中清单在弹窗内出结果', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b, { level: '严重', message: '确诊晚于首治' }); b.window._spVerifyFormSave(0); closeModals();
  const id = b.T._verifyRules()[0].id;
  b.window._spVerifyToggle(id); closeModals();
  b.window._spVerifyTrial();
  assert.ok(document.getElementById('spvf_trial_out'), '应打开试运行弹窗');
  b.window._spVerifyTrialRun();
  const out = document.getElementById('spvf_trial_out').textContent;
  assert.ok(/命中|未命中/.test(out), out.slice(0, 40));
  closeModals();
});

check('持久化到 jx.sp.meta.v1 并可回读', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b, { name: '持久化规则' }); b.window._spVerifyFormSave(0); closeModals();
  const raw = JSON.parse(b.mem['jx.sp.meta.v1']);
  assert.ok(raw.verifyRules && raw.verifyRules.length === 1);
  const reloaded = boot(b.mem);
  assert.equal(reloaded.T._verifyRules().length, 1);
  assert.equal(reloaded.T._verifyRules()[0].name, '持久化规则');
});

check('原型核验入口：仅启用规则参与提交前检查', () => {
  const b = boot(); mountCheck(b.window);
  fillLogic(b, { type: 'number', name: '年龄超阈值', level: '严重', min: '120', message: '年龄异常' });
  b.window._spVerifyFormSave(0); closeModals();
  const id = b.T._verifyRules()[0].id;
  assert.equal(b.T.verifyCheckRecord({ age: 150 }).length, 0, '停用规则不参与');
  b.window._spVerifyToggle(id); closeModals();
  const hits = b.T.verifyCheckRecord({ age: 150 });
  assert.equal(hits.length, 1); assert.equal(hits[0].level, '严重');
  assert.equal(b.T.verifyCheckRecord({ age: 50 }).length, 0);
});

console.log('\n' + count + ' collection-verify checks passed (no browser launched).');
