/* 数据质控中心 · 共享壳测试：
   状态机流转 / 角色权限 / 超时升级 / Diff 组件 / 修正与知识库写入。
   只测 qc-center-shell.js，不依赖业务模块文件。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const store = new Map();
const localStorage = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const window = { document, console, localStorage, setTimeout, clearTimeout };
const context = vm.createContext({
  window, document, console, localStorage, setTimeout, clearTimeout,
  Date, Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'qc-center-shell.js'), 'utf8'), context);
const QCC = window.QCC;

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('种子数据落盘且可重载', () => {
  const db = QCC.reload();
  assert.equal(db.events.length, 10);
  assert.equal(db.corrections.length, 5);
  assert.equal(db.kb.length, 6);
  assert.ok(localStorage.getItem('jx.qcc.db.v1'), '应写入 localStorage');
});

check('状态机：待分配 → 指定责任人 → 处理中', () => {
  QCC.reset();
  const e = QCC.findEvent('DX-2026-0005');
  assert.equal(e.status, '待分配');
  const r = QCC.transition(e.id, 'assign', { ownerId: 'S001' });
  assert.equal(r.ok, true);
  assert.equal(QCC.findEvent(e.id).status, '处理中');
  assert.equal(QCC.findEvent(e.id).ownerName, '王建国');
  assert.ok(QCC.findEvent(e.id).timeline.some(n => n.type === '分配'));
});

check('状态机：非待分配不可再分配', () => {
  const r = QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  assert.equal(r.ok, false);
  assert.match(r.msg, /待分配/);
});

check('状态机：处理中可手动升级，仅已修正可验证', () => {
  assert.equal(QCC.transition('DX-2026-0005', 'verify', { pass: true }).ok, false);
  const r = QCC.transition('DX-2026-0005', 'escalate', { note: '人工升级' });
  assert.equal(r.ok, true);
  assert.equal(QCC.findEvent('DX-2026-0005').status, '已升级');
});

check('修正提交：必填校验 + 状态流转到已修正', () => {
  QCC.reset();
  assert.equal(QCC.submitCorrection('DX-2026-0002', { after: '', reason: 'x' }).ok, false);
  assert.equal(QCC.submitCorrection('DX-2026-0002', { after: 'y', reason: '' }).ok, false);
  const r = QCC.submitCorrection('DX-2026-0002', { before: 'A', after: 'B', reason: '核对原件' });
  assert.equal(r.ok, true);
  assert.equal(QCC.findEvent('DX-2026-0002').status, '已修正');
  assert.equal(QCC.eventCorrections('DX-2026-0002')[0].result, '待验证');
});

check('验证：通过进入已验证，不通过退回处理中且需驳回原因', () => {
  assert.equal(QCC.transition('DX-2026-0002', 'verify', { pass: false }).ok, false);
  const bad = QCC.transition('DX-2026-0002', 'verify', { pass: false, rejectReason: '证据不足' });
  assert.equal(bad.ok, true);
  assert.equal(QCC.findEvent('DX-2026-0002').status, '处理中');
  QCC.submitCorrection('DX-2026-0002', { before: 'A', after: 'C', reason: '补充证据' });
  assert.equal(QCC.transition('DX-2026-0002', 'verify', { pass: true }).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0002').status, '已验证');
});

check('关闭：仅已验证可关闭', () => {
  assert.equal(QCC.transition('DX-2026-0002', 'close', {}).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0002').status, '关闭');
  assert.equal(QCC.transition('DX-2026-0002', 'close', {}).ok, false);
});

check('新建事件：留空责任人 → 待分配；指定 → 处理中；时限按严重程度', () => {
  const a = QCC.createEvent({ summary: '测试', severity: '严重' });
  assert.equal(a.status, '待分配');
  /* dueAt 是本地时间字符串，期望值也要按本地日期算。
     早先拿 toISOString()（UTC）去比，北京时间 0–8 点必然差一天。 */
  const tomorrow = new Date(Date.now() + 24 * 3600000);
  const tomorrowLocal = tomorrow.getFullYear() + '-' +
    String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
  assert.equal(a.dueAt.slice(0, 10), tomorrowLocal);
  const b = QCC.createEvent({ summary: '测试2', severity: '一般', ownerId: 'S003' });
  assert.equal(b.status, '处理中');
  assert.equal(b.ownerName, '张启明');
});

check('超时扫描：处理中的过期事件自动升级', () => {
  QCC.reset();
  const e = QCC.findEvent('DX-2026-0006');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  const n = QCC.sweepOverdue();
  assert.ok(n >= 1);
  assert.equal(QCC.findEvent('DX-2026-0006').status, '已升级');
});

check('单一身份：处理人拥有全部动作，不再按角色收敛', () => {
  /* 2026-12-07：四类角色合并为一类「处理人」。动作显隐改由事件状态决定，
     权限矩阵不再参与判断——同一页面能看到指派、修正、验证、关闭全部入口。 */
  assert.equal(QCC.role(), 'handler');
  ['event.assign', 'event.submitFix', 'event.verify', 'event.close',
   'event.escalate', 'event.create', 'version.review'].forEach(a => {
    assert.equal(QCC.can(a), true, a + ' 应放行');
  });
  /* 旧的 setRole 调用点仍可用，但不会真的切走身份 */
  QCC.setRole('admin');
  assert.equal(QCC.role(), 'handler');
});

check('Diff 单值：相同不高亮，不同给删除线+新值', () => {
  const same = QCC.diffValue('II期', 'II期');
  assert.ok(same.includes('qcc-diff-same'));
  const diff = QCC.diffValue('II期', 'III期');
  assert.ok(diff.includes('qcc-diff-old') && diff.includes('qcc-diff-new'));
});

check('Diff 双栏：仅变化行带 is-changed', () => {
  const html = QCC.diffColumns('上一版', '当前版', [
    { label: '分期', left: 'II期', right: 'III期' },
    { label: '病理', left: '腺癌', right: '腺癌' }
  ]);
  assert.equal((html.match(/is-changed/g) || []).length, 1);
});

check('倒计时：超时为红色，2 小时内为黄色', () => {
  const past = QCC.countdown(QCC.fmt(new Date(Date.now() - 3600000)));
  assert.equal(past.cls, 'qcc-cd-over');
  const soon = QCC.countdown(QCC.fmt(new Date(Date.now() + 3600000)));
  assert.equal(soon.cls, 'qcc-cd-warn');
  const later = QCC.countdown(QCC.fmt(new Date(Date.now() + 10 * 3600000)));
  assert.equal(later.cls, '');
});

check('知识条目：标题必填，写入后可查', () => {
  QCC.reset();
  assert.equal(QCC.createKb({ title: '  ' }), null);
  const k = QCC.createKb({ title: '测试条目', tags: ['a'], problem: 'p', solution: 's' });
  assert.equal(k.id.slice(0, 3), 'KB-');
  assert.equal(QCC.findKb(k.id).title, '测试条目');
});

check('状态标签与严重程度标签用统一色板', () => {
  assert.ok(QCC.statusBadge('已升级').includes('badge-danger'));
  assert.ok(QCC.statusBadge('处理中').includes('badge-info'));
  assert.ok(QCC.sevBadge('严重').includes('badge-danger'));
  assert.ok(QCC.sevBadge('一般').includes('badge-neutral'));
});

check('未知页面回落占位而不是抛错', () => {
  const html = QCC.renderPage('qcc-not-exist');
  assert.ok(html.includes('页面开发中'));
});

/* ---------------- 模块五：终末数据 / 多轮质控 / 预警 ---------------- */

check('终末数据：种子按身份证号落库，死亡患者带编码', () => {
  QCC.reset();
  const t = QCC.terminalOf('360402195502283456');
  assert.ok(t, '赵德顺应有一条终末数据');
  assert.equal(t.vitalStatus, '死亡');
  assert.equal(t.deathCauseCode, 'C16.9');
  assert.ok(Array.isArray(t.followUps) && t.followUps.length >= 2);
});

check('终末数据：死亡必填死亡日期与死因', () => {
  QCC.reset();
  assert.match(QCC.saveTerminal('360702197808152345', { vitalStatus: '死亡' }).msg, /死亡日期/);
  assert.match(QCC.saveTerminal('360702197808152345', { vitalStatus: '死亡', deathDate: '2026-11-01' }).msg, /死亡原因/);
  const ok = QCC.saveTerminal('360702197808152345', {
    vitalStatus: '死亡', deathDate: '2026-11-01', deathCause: '乳腺恶性肿瘤'
  });
  assert.equal(ok.ok, true);
  assert.equal(QCC.terminalOf('360702197808152345').deathCauseCode, 'C50.9', '编码应由字典带出');
});

check('终末数据：改回存活要清空死亡字段，避免自相矛盾', () => {
  const ok = QCC.saveTerminal('360702197808152345', { vitalStatus: '存活', ecog: 1 });
  assert.equal(ok.ok, true);
  const t = QCC.terminalOf('360702197808152345');
  assert.equal(t.deathDate, '');
  assert.equal(t.deathCause, '');
  assert.equal(t.deathCauseCode, '');
});

check('终末字典：死因编码唯一，ECOG 覆盖 0–5 分且带释义', () => {
  const codes = QCC.DEATH_CAUSES.filter(c => c.code).map(c => c.code);
  assert.equal(new Set(codes).size, codes.length, '编码不应重复');
  assert.equal(QCC.ECOG_LEVELS.length, 6);
  assert.ok(QCC.ECOG_LEVELS.every(x => x.text && x.text.length > 1), '5 分释义就是「死亡」，只要求有含义即可');
  assert.equal(QCC.deathCauseOf('肺恶性肿瘤').code, 'C34.9');
});

check('多轮质控：仅已验证/关闭可发起下一轮，轮次递增', () => {
  QCC.reset();
  const closed = QCC.findRound('QC-2026-0001');
  assert.equal(closed.status, '关闭');
  const r = QCC.startNextRound('QC-2026-0001');
  assert.equal(r.ok, true);
  /* 赵德顺种子已有第 2、3 轮，从第 2 轮发起下一轮应落在第 4 轮（取该患者最大轮次 +1） */
  assert.equal(r.task.round, 4);
  assert.equal(r.task.patientIdNo, closed.patientIdNo);
  assert.equal(QCC.findRound(r.task.id).status, '待分配');

  const processing = QCC.findRound('QC-2026-0002');
  assert.equal(processing.status, '处理中');
  assert.equal(QCC.startNextRound('QC-2026-0002').ok, false);
});

check('多轮质控：同一患者可有多轮，按轮次升序取回', () => {
  const list = QCC.roundsOf('360402195502283456');
  assert.ok(list.length >= 3);
  const rounds = list.map(r => r.round);
  assert.deepEqual(rounds, rounds.slice().sort((a, b) => a - b));
});

check('预警：标记已处理不改跳转，计数递减且不可重复处理', () => {
  QCC.reset();
  const before = QCC.openAlertCount();
  assert.ok(before >= 1);
  const r = QCC.markAlertHandled('AL-2026-0001');
  assert.equal(r.ok, true);
  assert.equal(r.alert.status, '已处理');
  assert.ok(r.alert.handledAt && r.alert.handledBy);
  assert.equal(QCC.openAlertCount(), before - 1);
  assert.equal(QCC.markAlertHandled('AL-2026-0001').ok, false);
});

check('老存档兼容：version 1 的库里缺模块五数据时回填为空', () => {
  const legacy = { version: 1, seq: {}, events: [{ id: 'X', status: '关闭' }], corrections: [], kb: [], versions: {} };
  localStorage.setItem('jx.qcc.db.v1', JSON.stringify(legacy));
  const db = QCC.reload();
  /* 跨 vm 上下文的对象原型不同，deepEqual 会因引用不等失败，比对序列化结果 */
  assert.equal(JSON.stringify(db.terminal), '{}');
  assert.equal(JSON.stringify(db.rounds), '[]');
  assert.equal(JSON.stringify(db.alerts), '[]');
});

/* ---------------- 模块六：规则库 ---------------- */

check('规则种子：8 条，版本链完整且递增', () => {
  QCC.reset();
  assert.equal(QCC.db.rules.length, 8);
  QCC.db.rules.forEach(r => {
    assert.ok(r.versions.length >= 1, r.id + ' 应至少有一个版本');
    const nos = r.versions.map(v => v.no);
    assert.deepEqual(nos, nos.slice().sort((a, b) => a - b), r.id + ' 版本号应递增');
    assert.equal(QCC.ruleCurrent(r).no, Math.max(...nos));
  });
  assert.ok(QCC.db.rules.some(r => !r.enabled), '应至少有一条停用规则，用于验证停用态');
});

check('规则保存：版本号自增且历史版本不覆盖', () => {
  QCC.reset();
  const before = QCC.findRule('RULE-01');
  const n0 = before.versions.length;
  const r = QCC.saveRule('RULE-01', { name: '首次治疗早于确诊日期', expr: 'firstTreatDate < diagDate AND x = 1', scenes: ['诊疗过程'], tpl: '采集核验模板 A', note: '加条件' });
  assert.equal(r.ok, true);
  assert.equal(r.versionNo, n0 + 1);
  assert.equal(QCC.findRule('RULE-01').versions.length, n0 + 1);
  assert.ok(QCC.findRule('RULE-01').versions[0].expr.includes('firstTreatDate < diagDate'), '首版表达式应保留');
  assert.match(QCC.ruleVersion(QCC.findRule('RULE-01'), 1).expr, /^firstTreatDate/);
});

check('规则保存：名称与表达式必填', () => {
  assert.equal(QCC.saveRule('', { name: ' ', expr: 'a<b' }).ok, false);
  assert.match(QCC.saveRule('', { name: 'x' }).msg, /表达式/);
  const ok = QCC.saveRule('', { name: '新规则', expr: 'a = 1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.versionNo, 1);
});

check('规则启停：切换后状态可取回', () => {
  QCC.reset();
  const was = QCC.findRule('RULE-06').enabled;
  const r = QCC.toggleRule('RULE-06');
  assert.equal(r.ok, true);
  assert.equal(QCC.findRule('RULE-06').enabled, !was);
});

check('回溯报告：按规则与时间范围生成，字段分布可聚合', () => {
  QCC.reset();
  const rep = QCC.runRetro({ from: '2000-01-01', to: QCC.today() });
  assert.ok(rep.id.startsWith('RR-'));
  assert.ok(rep.total > 0, '样例数据应能命中');
  assert.equal(rep.hits.length, rep.total);
  assert.ok(QCC.findReport(rep.id));
  const dist = QCC.retroFieldDist(rep);
  assert.ok(dist.length > 0);
  assert.ok(dist.every((d, i) => i === 0 || dist[i - 1].count >= d.count), '分布应按命中数降序');
  assert.equal(dist.reduce((s, d) => s + d.count, 0), rep.total);
});

check('回溯报告：限定规则范围时只出该规则的命中', () => {
  const rep = QCC.runRetro({ from: '2000-01-01', to: QCC.today(), ruleIds: ['RULE-05'] });
  assert.ok(rep.hits.every(h => h.ruleId === 'RULE-05'));
});

check('回溯报告：停用规则不参与命中', () => {
  QCC.reset();
  const off = QCC.db.rules.filter(r => !r.enabled).map(r => r.id);
  const rep = QCC.runRetro({ from: '2000-01-01', to: QCC.today(), ruleIds: off });
  assert.equal(rep.total, 0, '停用规则不应产生命中');
});

/* ---------------- 模块七：终末画像归档 ---------------- */

check('归档种子：5 条，待归档与已归档各有', () => {
  QCC.reset();
  assert.equal(QCC.db.archives.length, 5);
  assert.ok(QCC.db.archives.some(a => a.status === '待归档'));
  assert.ok(QCC.db.archives.some(a => a.status === '已归档'));
  assert.ok(QCC.db.archives.filter(a => a.status === '已归档').every(a => a.archivedAt && a.logs.length >= 3));
});

check('一致性校验：逐字段比对三源，差异字段与汇总一致', () => {
  QCC.reset();
  const c = QCC.checkConsistency('AR-2026-0001');
  assert.equal(c.fields, 5);
  assert.ok(!c.ok);
  const keys = c.diffs.map(d => d.key).sort();
  /* 跨 vm 上下文的数组原型不同，deepEqual 会因引用不等失败 */
  assert.equal(JSON.stringify(keys), JSON.stringify(['diagDate', 'grade']));
  c.diffs.forEach(d => {
    assert.equal(d.values.length, 3, '每个差异字段应有三个来源的值');
    assert.ok(new Set(d.values.map(v => String(v.value))).size > 1);
  });
});

check('一致性校验：无差异记录返回 ok', () => {
  const c = QCC.checkConsistency('AR-2026-0004');
  assert.equal(c.ok, true);
  assert.equal(c.diffs.length, 0);
});

check('归档：有差异时未选定全部取值必须拒绝', () => {
  QCC.reset();
  const r = QCC.doArchive('AR-2026-0001', {});
  assert.equal(r.ok, false);
  assert.match(r.msg, /差异未选定/);
  assert.equal(QCC.findArchive('AR-2026-0001').status, '待归档', '拒绝时不应改变状态');
  /* 只选一部分仍然拒绝 */
  const half = QCC.doArchive('AR-2026-0001', { resolved: { grade: '低分化' } });
  assert.equal(half.ok, false);
});

check('归档：选定全部差异后可归档，取值回写三源', () => {
  const c = QCC.checkConsistency('AR-2026-0001');
  const resolved = {};
  c.diffs.forEach(d => { resolved[d.key] = d.values[1].value; });
  const r = QCC.doArchive('AR-2026-0001', { resolved: resolved, access: '全院可见' });
  assert.equal(r.ok, true);
  const a = QCC.findArchive('AR-2026-0001');
  assert.equal(a.status, '已归档');
  assert.equal(a.access, '全院可见');
  assert.ok(a.archivedAt && a.snapshotAt);
  const after = QCC.checkConsistency('AR-2026-0001');
  assert.equal(after.ok, true, '归档后三源取值应一致');
  assert.ok(a.logs.some(l => l.type === '归档'));
});

check('归档：无差异记录直接归档，无需 resolved', () => {
  QCC.reset();
  const r = QCC.doArchive('AR-2026-0004', { access: '仅本科室可见' });
  assert.equal(r.ok, true);
  assert.equal(QCC.findArchive('AR-2026-0004').status, '已归档');
});

check('归档：重复归档被拒绝', () => {
  const r = QCC.doArchive('AR-2026-0003', {});
  assert.equal(r.ok, false);
  assert.match(r.msg, /已归档/);
});

check('留痕：只在追加时写入，条数单调增加', () => {
  QCC.reset();
  const n0 = QCC.findArchive('AR-2026-0002').logs.length;
  QCC.archiveLog('AR-2026-0002', '查看', '打开归档详情');
  const logs = QCC.findArchive('AR-2026-0002').logs;
  assert.equal(logs.length, n0 + 1);
  assert.equal(logs[logs.length - 1].type, '查看');
  assert.ok(logs[logs.length - 1].by);
});

check('字段中文名映射覆盖种子里的全部差异字段', () => {
  QCC.reset();
  const keys = new Set();
  QCC.db.archives.forEach(a => (a.sources || []).forEach(s => Object.keys(s.values || {}).forEach(k => keys.add(k))));
  keys.forEach(k => assert.ok(QCC.fieldLabel(k) && QCC.fieldLabel(k) !== k, k + ' 应有中文名'));
});

console.log('\n' + count + ' checks passed');
