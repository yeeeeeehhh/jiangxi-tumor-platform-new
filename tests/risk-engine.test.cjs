/* 风险分层模型最小规则执行引擎测试：解析、单例试算、全量试算与页面试算面板。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const SRC = path.join(__dirname, '..');
const ActualDate = Date;
class FixedDate extends ActualDate { constructor(...args) { super(...(args.length ? args : ['2026-10-30T12:00:00+08:00'])); } }
const window = { document, __SP_TEST__: true };
const context = vm.createContext({ window, document, Date: FixedDate, console, setTimeout, clearTimeout, toast() {} });
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context);
const T = window.__SP_TEST__, events = T.tumorEvents();
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('默认三条模型规则全部解析为可执行条件', () => {
  for (const m of T._spRiskModels()) {
    const rules = T.spRiskParseRules(m);
    assert.ok(rules.length > 0, m.id + ' 应至少解析出一条规则');
    assert.equal(rules.filter(r => r.err).length, 0, m.id + ' 默认规则不应有语法问题: ' + JSON.stringify(rules.filter(r => r.err)));
  }
});

check('晚期分层：III期瘤例命中高危、低龄 I 期不触发', () => {
  const m = T._spRiskModels().find(x => x.id === 'RM-LATE');
  const late = events.find(e => T.spStage(e) === 'III期');
  assert.ok(late, '样例数据应存在 III 期瘤例');
  const res = T.spRiskEval(m, late);
  assert.equal(res.level, '高危');
  assert.equal(res.triggered, true);
  const early = events.find(e => T.spStage(e) === 'I期' && Number(T.spProfileRead(e, 'age').value) < 60);
  assert.ok(early, '样例数据应存在低龄 I 期瘤例');
  const res2 = T.spRiskEval(m, early);
  assert.equal(res2.triggered, false);
  assert.equal(res2.level, '低危');
});

check('晚期分层：≥60 岁按第二条规则判中危', () => {
  const m = T._spRiskModels().find(x => x.id === 'RM-LATE');
  const senior = events.find(e => T.spStage(e) !== 'III期' && T.spStage(e) !== 'IV期' && Number(T.spProfileRead(e, 'age').value) >= 60);
  assert.ok(senior, '样例数据应存在非晚期且 ≥60 岁的瘤例');
  const res = T.spRiskEval(m, senior);
  assert.equal(res.level, '中危');
  assert.match(res.why, /age/);
});

check('死亡分层未启用时不参与试算面板', () => {
  const panel = T.riskTrialPanel();
  assert.ok(panel.includes('RM-LATE'), '启用模型应出现在试算面板');
  assert.ok(!panel.includes('RM-DEATH'), '停用模型不应出现在试算面板');
});

check('全量试算分布合计等于瘤例数', () => {
  const m = T._spRiskModels().find(x => x.id === 'RM-LOST');
  const run = T.spRiskRunAll(m);
  const total = Object.values(run.dist).reduce((s, n) => s + n, 0);
  const unique = new Set(events.map(e => e.patient + '|' + (e.tumorId || e.id))).size;
  assert.equal(total, unique);
});

check('规则语法错误与未知字段记入问题而不中断', () => {
  const m = { id: 'RM-T', name: '测试', on: true, levels: ['低危', '高危'], rules: 'age>999999 ⇒ 高危；not_a_field=1 ⇒ 高危；R999 命中 ⇒ 高危；缺箭头' };
  const rules = T.spRiskParseRules(m);
  assert.equal(rules.filter(r => r.err).length, 3);
  const ev = events[0];
  const res = T.spRiskEval(m, ev);
  assert.equal(res.errs.length, 3);
  assert.equal(res.level, '低危');
});

check('停用模型后试算面板给出空态', () => {
  const models = T._spRiskModels(); // 导出的是活数组引用，直接改 on 再恢复
  const backup = models.map(m => m.on);
  models.forEach(m => { m.on = false; });
  const panel = T.riskTrialPanel();
  models.forEach((m, i) => { m.on = backup[i]; });
  assert.match(panel, /暂无启用的风险模型/);
});

console.log('risk-engine.test: ' + count + ' checks passed');
