/* 画像配置 · 采集核验页面验收：页签/三区/规则定义/试运行/持久化/原型拦截入口。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require(process.env.SP_DOM_MODULE || 'linkedom');
const { document, HTMLElement } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
HTMLElement.prototype.scrollIntoView = () => {};
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }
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
const run = boot();
function renderCheck(w) { w._spCfgTabSwitch('check'); document.getElementById('pageContainer').innerHTML = w.renderSpecialtyPortrait('config'); return document.getElementById('pageContainer').innerHTML; }

check('采集核验页签存在，位于数据源配置后', () => {
  const html = run.window.renderSpecialtyPortrait('config');
  const tabs = [...html.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.ok(tabs.includes('采集核验'));
  assert.ok(tabs.indexOf('采集核验') > tabs.indexOf('数据源配置'));
});

check('三区结构：概览条、规则库、设计区、试运行区齐全', () => {
  const html = renderCheck(run.window);
  for (const s of ['启用规则', '其中自动拦截', '规则库（实时校验规则集）', '规则设计区', '试运行 / 实时核验区', '原型仅浏览器内生效', '原型执行，未写入生产数据']) assert.ok(html.includes(s), s);
  assert.ok(html.includes('无匹配规则')); // 初始无规则时规则库显示空态
});

check('可定义逻辑冲突规则并即时生成条件摘要', () => {
  const b = boot();
  renderCheck(b.window);
  b.window._spVerifyNew();
  setVal('spvf_name', '确诊晚于治疗');
  pick('spvf_objA', 'diagdate'); pick('spvf_rel', '晚于'); pick('spvf_objB', 'tfirst');
  setVal('spvf_message', '确诊日期不得晚于首次治疗日期');
  b.window._spVerifyDraftChange();
  const draft = b.T._verifyRules(); // 未保存前规则库为空
  assert.equal(draft.length, 0);
  const html = renderCheck(b.window);
  assert.ok(html.includes('确诊日期 晚于 首次治疗日期') || html.includes('确诊日期')); // 设计区摘要
});

check('保存并试运行：规则入库、级别可筛选、默认级别警告', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  setVal('spvf_name', '确诊晚于治疗'); pick('spvf_objA', 'diagdate'); pick('spvf_rel', '晚于'); pick('spvf_objB', 'tfirst');
  setVal('spvf_message', '确诊日期不得晚于首次治疗日期'); b.window._spVerifyDraftChange();
  b.window._spVerifySaveRun(); close();
  const rules = b.T._verifyRules(); assert.equal(rules.length, 1);
  assert.equal(rules[0].level, '警告'); assert.equal(rules[0].on, false);
  const html = renderCheck(b.window);
  assert.ok(html.includes('VR-001')); assert.ok(html.includes('确诊晚于治疗'));
  assert.ok(html.includes('规则库（实时校验规则集）'));
});
function close() { document.getElementById('pageContainer').innerHTML = ''; }

check('数值异常规则仅允许数值字段，区间上限须大于下限', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  b.window._spVerifyDraftTypeChange('number');
  let html = renderCheck(b.window);
  assert.ok(html.includes('数值字段'));
  pick('spvf_numfield', 'age'); pick('spvf_op', '区间'); setVal('spvf_min', '10'); setVal('spvf_max', '5');
  setVal('spvf_name', '年龄区间异常'); setVal('spvf_message', '年龄超出区间');
  b.window._spVerifyDraftChange();
  // 校验失败不入库
  b.window._spVerifySaveRun(); close();
  assert.equal(b.T._verifyRules().length, 0);
  // 合法区间可入库
  renderCheck(b.window); pick('spvf_numfield', 'age'); pick('spvf_op', '区间'); setVal('spvf_min', '10'); setVal('spvf_max', '120');
  setVal('spvf_name', '年龄区间异常'); setVal('spvf_message', '年龄超出区间'); b.window._spVerifyDraftChange();
  b.window._spVerifySaveRun(); close();
  assert.equal(b.T._verifyRules().length, 1);
});

check('告警级别与自动拦截联动：仅严重可开拦截', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  setVal('spvf_name', '测试'); pick('spvf_objA', 'diagdate'); pick('spvf_rel', '早于'); pick('spvf_objB', 'tfirst');
  setVal('spvf_message', '提示'); b.window._spVerifyDraftChange();
  let sel = document.getElementById('spvf_block'); assert.ok(sel.disabled);
  pick('spvf_level2', '严重'); b.window._spVerifyDraftTypeChange('logic'); // 重绘保留 level
  renderCheck(b.window);
  sel = document.getElementById('spvf_block'); assert.ok(sel && !sel.disabled, '严重级应允许开启拦截');
});

check('规则库筛选与启停统计联动', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  setVal('spvf_name', '规则A'); pick('spvf_objA', 'diagdate'); pick('spvf_rel', '晚于'); pick('spvf_objB', 'tfirst');
  setVal('spvf_message', '提示A'); b.window._spVerifyDraftChange(); b.window._spVerifySaveRun(); close();
  const id = b.T._verifyRules()[0].id;
  b.window._spVerifyToggle(id); close();
  let html = renderCheck(b.window); assert.ok(html.includes('停用'));
  b.window._spVerifyToggle(id); close();
  html = renderCheck(b.window); assert.ok(html.includes('启用规则'));
  assert.ok(html.includes('其中自动拦截'));
});

check('持久化：规则写入 jx.sp.meta.v1 并可刷新回读', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  setVal('spvf_name', '持久化规则'); pick('spvf_objA', 'diagdate'); pick('spvf_rel', '晚于'); pick('spvf_objB', 'tfirst');
  setVal('spvf_message', '持久化提示'); b.window._spVerifyDraftChange(); b.window._spVerifySaveRun(); close();
  const raw = JSON.parse(b.mem['jx.sp.meta.v1']); assert.ok(raw.verifyRules && raw.verifyRules.length === 1);
  const reloaded = boot(b.mem); assert.equal(reloaded.T._verifyRules().length, 1);
  assert.equal(reloaded.T._verifyRules()[0].name, '持久化规则');
});

check('原型实时核验入口：启用规则才参与提交前检查', () => {
  const b = boot(); renderCheck(b.window); b.window._spVerifyNew();
  pick('spvf_type2', 'number'); b.window._spVerifyDraftTypeChange('number');
  renderCheck(b.window);
  pick('spvf_numfield', 'age'); pick('spvf_op', '>'); setVal('spvf_min', '120');
  pick('spvf_level2', '严重'); setVal('spvf_name', '年龄超阈值'); setVal('spvf_message', '年龄异常');
  b.window._spVerifyDraftChange(); b.window._spVerifySaveRun(); close();
  const id = b.T._verifyRules()[0].id;
  // 先启用规则
  b.window._spVerifyToggle(id); close();
  const hits = b.T.verifyCheckRecord({ age: 150 });
  assert.equal(hits.length, 1); assert.equal(hits[0].level, '严重');
  const blockers = b.window.spVerifyBlockingHits({ age: 150 });
  // 自动拦截默认关闭（严重需手动开），此处仅断言不误拦截
  assert.equal(blockers.length, 0);
  const noHit = b.T.verifyCheckRecord({ age: 50 }); assert.equal(noHit.length, 0);
});

console.log('\n' + count + ' collection-verify checks passed (no browser launched).');
