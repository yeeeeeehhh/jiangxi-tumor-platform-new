/* 画像详情「数据质检与补录」引擎测试：
   缺失判定 / 跨字段异常规则 / 补录覆盖层 / 已核对标记 / 操作日志查询。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const ActualDate = Date;
class FixedDate extends ActualDate {
  constructor(...args) { super(...(args.length ? args : ['2026-10-30T12:00:00+08:00'])); }
}
const store = new Map();
const localStorageMock = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, Date: FixedDate, console, setTimeout, clearTimeout, localStorage: localStorageMock,
  toast() {}, Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
});
const SRC = path.join(__dirname, '..');
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context);
}
const T = window.__SP_TEST__;
const events = T.tumorEvents();
const ev = id => events.find(e => e.id === id);

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('缺失判定：画像展示字段（含推算项）都进入清单', () => {
  const miss = T.spQcMissingFields(ev('TE012')).map(x => x.key);
  assert.ok(miss.includes('vital'), 'TE012 生存状态未记录，应列为缺失');
  assert.ok(miss.includes('__modes'), '未记录的治疗方式合并为一条缺失');
  assert.ok(!miss.includes('survival'), '观察时长是纯派生值，不算缺失');
  assert.ok(!miss.includes('diag_to_treat'), '确诊至首治是纯派生值，不算缺失');
  assert.ok(!miss.includes('referral'), '治疗机构变化不在四块展示字段中');
});

check('异常规则：失访记录与生存状态取值（TE012）', () => {
  const hits = T.spQcAbnormal(ev('TE012'));
  assert.ok(hits.some(h => h.ruleId === 'QC-14'), '失访缺少确认日期应命中 QC-14');
  assert.ok(hits.some(h => h.ruleId === 'QC-15'), '生存状态写成「失访」应命中 QC-15');
});

check('异常规则：抗 HER2 用药与 HER2 阴性矛盾（TE008）', () => {
  const hits = T.spQcAbnormal(ev('TE008'));
  assert.ok(hits.some(h => h.ruleId === 'QC-08'), 'HER2 阴性却使用曲妥珠/帕妥珠应命中 QC-08');
});

check('异常规则：根本死因与肿瘤相关性待核对（TE013）', () => {
  const hits = T.spQcAbnormal(ev('TE013'));
  assert.ok(hits.some(h => h.ruleId === 'QC-09'), '根本死因非肿瘤但标记肿瘤相关应命中 QC-09');
});

check('干净病例不产生严重异常', () => {
  const audit = T.spQcAudit(ev('TE001'));
  assert.equal(audit.severe, 0, 'TE001 不应有严重异常');
  assert.ok(audit.missing.length > 0, 'TE001 存在未记录的治疗方式，应有缺失提示');
});

check('补录覆盖层：替代未记录状态并计入画像读取', () => {
  const e = ev('TE012');
  assert.equal(T.spProfileRead(e, 'vital').state, 'missing');
  T.spQcSuppSet(e, 'vital', '存活（带瘤）', { at: '2026-12-01 09:00:00' });
  const r = T.spProfileRead(e, 'vital');
  assert.equal(r.state, 'valid');
  assert.equal(r.text, '存活（带瘤）');
  assert.equal(r.supp, true);
  assert.ok(!T.spQcMissingFields(e).some(x => x.key === 'vital'), '补录后不应再列为缺失');
  assert.equal(T.spQcSuppList(e).length, 1);
  T.spQcSuppClear(e, 'vital');
  assert.equal(T.spProfileRead(e, 'vital').state, 'missing', '撤销补录后恢复原始状态');
});

check('补录范围：只包含画像四块真实展示的字段', () => {
  const portrait = T.spQcPortraitKeys();
  assert.ok(!portrait.includes('referral'), '治疗机构变化不在四块展示字段中');
  for (const id of ['TE001', 'TE008', 'TE012', 'TE014', 'TE016', 'TE017']) {
    for (const m of T.spQcMissingFields(ev(id))) {
      if (m.key === '__modes') continue;
      assert.ok(portrait.includes(m.key), '缺失项 ' + m.key + ' 必须来自画像展示字段');
    }
  }
});

check('缺失类型与推算标记：各类型齐全，推算项带 derived 说明', () => {
  const byKey = id => Object.fromEntries(T.spQcMissingFields(ev(id)).map(x => [x.key, x]));
  assert.equal(byKey('TE014').screendate.type, '日期');
  assert.equal(byKey('TE014').screenresult.type, '文本');
  assert.equal(byKey('TE014').insurance.type, '分类');
  assert.equal(byKey('TE016').hospital.type, '多值');
  assert.equal(byKey('TE017').age.type, '数值');
  assert.equal(byKey('TE017').region.type, '文本');
  assert.ok(byKey('TE016').vital.derived, '生存状态应标注由随访/死亡记录判定');
  assert.ok(byKey('TE016').hospital.derived, '就诊机构应标注由记录汇总');
  assert.ok(byKey('TE016').tfirst.derived, '首次治疗日期应标注由治疗记录提取');
  assert.equal(byKey('TE014').insurance.derived, '', '直接字段不应带推算标记');
  assert.equal(byKey('TE015').death.type, '文本');
  assert.equal(byKey('TE015').deathcausetype.type, '分类');
});

check('缺失项只给建议与取数来源，不再提供补录值', () => {
  const byKey = id => Object.fromEntries(T.spQcMissingFields(ev(id)).map(x => [x.key, x]));
  const m = byKey('TE014');
  assert.ok(m.screendate.hint.includes('筛查管理系统'), '日期缺失应指向筛查系统');
  assert.ok(m.insurance.hint.includes('参保信息'), '医保缺失应指向参保信息');
  assert.ok(m.grade.hint.includes('病理报告'), '分级缺失应指向病理报告');
  assert.ok(!('value' in m.screendate && m.screendate.value), '缺失项不应带预填值');
  assert.equal(byKey('TE016').vital.hint.includes('随访系统'), true, '生存状态应指向随访系统');
  assert.equal(byKey('TE016').hospital.hint.includes('就诊与治疗记录'), true, '就诊机构应指向就诊与治疗记录');
  assert.equal(byKey('TE015').death.hint.includes('死亡登记'), true, '死亡原因应指向死亡登记');
});

check('已核对标记：异常项不再提醒，可撤销', () => {
  const e = ev('TE008');
  assert.ok(T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'));
  T.spQcIgnoreSet(e, 'QC-08');
  assert.equal(T.spQcIgnored(e, 'QC-08'), true);
  assert.ok(!T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'), '核对后不应重复提醒');
  T.spQcIgnoreClear(e, 'QC-08');
  assert.ok(T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'), '撤销核对后恢复提醒');
});

check('操作日志：写入、按类型与关键字查询、倒序', () => {
  T.spQcLogPush({ action: '智能校验', patient: '章含韵', eventId: 'TE012', tumor: 'JX-2026-000634', field: '画像全字段', note: '缺失 6 项 / 异常 2 项' });
  T.spQcLogPush({ action: '人工补录', patient: '章含韵', eventId: 'TE012', tumor: 'JX-2026-000634', field: '生存状态', before: '未记录', after: '存活（带瘤）', note: '采纳补录建议' });
  T.spQcLogPush({ action: '核对确认', patient: '胡爱莲', eventId: 'TE008', tumor: 'JX-2026-000836', field: '抗 HER2 用药与 HER2 阴性记录矛盾', note: '人工确认' });
  const all = T.spQcLogQuery({});
  assert.ok(all.length >= 3);
  assert.equal(all[0].action, '核对确认', '最新日志应排在最前');
  assert.equal(T.spQcLogQuery({ action: '人工补录' }).length, 1);
  assert.ok(T.spQcLogQuery({ q: '章含韵' }).length >= 2, '关键字应匹配患者姓名');
  assert.ok(T.spQcLogQuery({ q: '存活（带瘤）' }).length === 1, '关键字应匹配变更后内容');
});
