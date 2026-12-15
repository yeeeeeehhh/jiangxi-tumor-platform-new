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

check('偏差事件修正：自动为画像留档一条旧版本快照并按事件去重', () => {
  const pid = T.spPatientKey(ev('TE001'));
  const before = window._spSnapshots.filter(s => s.pid === pid).length;
  const snap = window._spAutoSnapForRecord('TE001', {
    sourceEventId: 'DX-2026-0001', reason: '分级与病理报告原文不符', before: '中分化', after: '低分化'
  });
  assert.ok(snap, '按画像记录生成自动快照');
  assert.equal(snap.pid, pid, '归属到该患者');
  assert.equal(snap.sourceEventId, 'DX-2026-0001', '回指来源事件');
  assert.equal(snap.trigger, '偏差事件修正', '触发原因标注为偏差事件修正');
  assert.equal(snap.purpose, '数据质控', '用途为数据质控');
  assert.ok(snap.name.includes('偏差修正前快照'), '快照名称标明修正前留档');
  assert.ok(snap.note.includes('DX-2026-0001'), '备注含来源事件号');
  assert.ok(snap.note.includes('分级与病理报告原文不符'), '备注含偏差原因');
  assert.equal(snap.before, '中分化', '留档修正前值');
  assert.equal(snap.after, '低分化', '留档修正后值');
  assert.equal(window._spSnapshots.filter(s => s.pid === pid).length, before + 1, '历史快照新增一条');
  /* 同一来源事件重复提交不重复生成 */
  const again = window._spAutoSnapForRecord('TE001', { sourceEventId: 'DX-2026-0001', reason: '重复' });
  assert.equal(again, null, '同事件去重，不再生成');
  assert.equal(window._spSnapshots.filter(s => s.pid === pid).length, before + 1, '去重后条数不变');
  /* 找不到画像记录返回空，不抛异常 */
  assert.equal(window._spAutoSnapForRecord('NO-SUCH-RECORD', { sourceEventId: 'DX-X' }), null);
});

check('处理过程：字段级来源 / 生成方式 / 可信度可逐项追溯', () => {
  const t = T.spTraceOf(ev('TE001'));
  assert.ok(t.fields.length >= 30, '覆盖画像全部展示字段');
  assert.equal(t.fields.length, t.direct + t.derived, '直接读取 + 映射推算 = 字段总数');
  const sex = t.fields.find(f => f.key === 'sex');
  assert.equal(sex.algo, '直接读取', '性别为直接读取');
  assert.ok(sex.source.includes('登记报告卡'), '给出业务单据来源');
  const age = t.fields.find(f => f.key === 'age');
  assert.equal(age.algo, '派生计算', '确诊年龄是派生值');
  assert.ok(age.rule, '带取值口径说明');
  const icd = t.fields.find(f => f.key === 'icd10');
  assert.equal(icd.algo, '编码映射', 'ICD-10 由编码映射得到');
  assert.ok(t.sourceCount >= 3 && t.sourceCount <= 12, '来源按系统归并，不按字段路径条数计');
  assert.equal(t.total, t.missing + t.abnormal + t.verify, '校验命中数三部分相加');
});

check('处理过程：弹窗五步 + 字段表列齐，详情页有入口', () => {
  const html = T.spTraceHtml(ev('TE001'));
  ['数据接入', '标准化取值', '质控校验', '人工修订', '当前版本'].forEach(x => assert.ok(html.includes(x), '缺步骤 ' + x));
  ['取数来源', '生成方式', '最近改动', '可信度'].forEach(x => assert.ok(html.includes(x), '缺列 ' + x));
  assert.ok(html.includes('取值口径'), '生成方式带口径提示');
  const detail = T.spDetailPage(ev('TE001'));
  assert.ok(detail.includes('_spTraceOpen'), '画像详情有「处理过程」入口');
  assert.ok(detail.includes('处理过程'), '按钮文案就是处理过程');
});
check('核验规则命中生成偏差事件：字段映射与去重', () => {
  T.verifySeed();
  /* 种子两条：逻辑校验（末次随访日期）+ 数值范围（年龄 0–120）。年龄这批数据都在范围内，只有空值那条会命中 */
  const seedDrafts = window.spVerifyMakeEvents({ existing: [] });
  assert.ok(seedDrafts.events.every(e => e.ruleCode === 'VR-001'), '只有空值规则命中，数值范围不硬造事件');
  const rule = { id: 'VR-900', name: '确诊年龄不在成人范围', type: 'range', field: 'age', min: '18', max: '60', level: '严重', block: true, message: '核对出生日期与确诊年龄', on: true };
  const r = window.spVerifyMakeEvents({ existing: [], rules: [rule] });
  assert.ok(r.events.length > 0, '数值范围规则命中应生成事件草稿');
  const ev1 = r.events[0];
  assert.equal(ev1.ruleCode, 'VR-900', '带规则编号');
  assert.equal(ev1.severity, '严重', '严重级规则映射为严重');
  assert.equal(ev1.trigger, 'scan', '触发方式为规则扫描');
  assert.equal(ev1.portraitField, 'age', '挂到规则的校验字段');
  assert.ok(ev1.recordRef.cardNo && ev1.recordRef.recordId, '挂到具体报告卡与画像记录');
  assert.ok(ev1.recordRef.city, '带户籍地用于路由');
  assert.ok(!/[（(]/.test(ev1.summary), '偏差原因不挂患者姓名括号');
  assert.ok(ev1.description.includes('命中：'), '描述带命中值');
  const once = r.events.length;
  const again = window.spVerifyMakeEvents({ existing: r.events.map(d => ({ ruleCode: d.ruleCode, recordRef: d.recordRef })), rules: [rule] });
  assert.equal(again.events.length, 0, '同报告卡同规则不重复建单');
  assert.equal(again.dup, once, '跳过的条数等于已建条数');
});

check('核验规则只剩两种类型：逻辑校验 / 数值范围', () => {
  T.verifySeed();
  const html = T.verifyFormBody({ id: 'VR-X', name: 'x', type: 'empty', field: 'lastfu', level: '警告', message: 'm', on: true });
  const typeOpts = (html.match(/id="spvf_type2"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  assert.ok(typeOpts.includes('逻辑校验') && typeOpts.includes('数值范围'), '规则类型只有两项');
  assert.ok(!typeOpts.includes('逻辑冲突') && !typeOpts.includes('数值异常'), '老类型不再出现');
  assert.ok(!/spvf_rel|spvf_objA|spvf_objB|spvf_op/.test(html), '表单不再有对象 A/B、关系、比较符');
  assert.ok(!/spvf_summary|条件摘要/.test(html), '表单不再有条件摘要');
  assert.ok(/id="spvf_field"/.test(html), '只选一个校验字段');
  assert.ok(!/id="spvf_min"/.test(html), '逻辑校验不出现数值范围输入框');
  const rangeHtml = T.verifyFormBody({ id: 'VR-Y', name: 'y', type: 'range', field: 'age', min: '0', max: '120', level: '警告', message: 'm', on: true });
  assert.ok(/id="spvf_min"[\s\S]*id="spvf_max"/.test(rangeHtml), '数值范围类型才出现最小值 / 最大值');
  const rangeOnly = rangeHtml.match(/id="spvf_field"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.ok(!rangeOnly.includes('lastfu'), '数值范围只列数值字段');
});

check('核验规则：空值能判定，数值范围只管有值越界', () => {
  T.verifySeed();
  const rules = T._verifyRules();
  const vr1 = rules.find(r => r.id === 'VR-001');
  assert.equal(vr1.type, 'empty', '种子里有一条逻辑校验');
  const hits = T.verifyRun([vr1], T.tumorEvents());
  assert.ok(hits.length >= 1, '缺末次随访日期的瘤例应命中');
  assert.ok(hits.every(h => h.current.includes('未记录')), '命中说明写「未记录」，不是空白');
  const drafts = window.spVerifyMakeEvents({ existing: [], rules: [vr1] });
  assert.ok(drafts.events.length >= 1);
  assert.ok(drafts.events[0].description.includes('未记录'), '事件描述写条件');
  /* 数值范围：有值越界才命中，空值不在这里报 */
  const wide = { id: 'VN', name: '年龄范围', type: 'range', field: 'age', min: '0', max: '200', level: '警告', on: true };
  assert.equal(T.verifyRun([wide], T.tumorEvents()).length, 0, '都在范围内则不命中');
  const narrow = Object.assign({}, wide, { min: '0', max: '40' });
  const out = T.verifyRun([narrow], T.tumorEvents());
  assert.ok(out.length > 0, '超出范围命中');
  assert.ok(out.every(h => !/未记录/.test(h.current)), '空值不会被数值范围报出来');
});

