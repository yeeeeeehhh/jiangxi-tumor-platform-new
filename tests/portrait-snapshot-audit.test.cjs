/* 快照审核状态：生成时按数据质检结果自动判定并固化，历史列表直接展示。
   口径：spQcAudit 的缺失项 + 未核对异常项均为 0 → 通过，否则不通过。
   运行：node tests/portrait-snapshot-audit.test.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const store = new Map();
const localStorageMock = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, console, setTimeout, clearTimeout, localStorage: localStorageMock,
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

check('质检全清才通过；完整性 100% 但仍有缺失时判不通过并留存计数', () => {
  const e = ev('TE001');
  const qa = T.spQcAudit(e);
  assert.equal(T.spProfileCompleteness(e).rate, 100);
  assert.ok(qa.total > 0, '样例初始应有质检问题');
  const snap = T.spSnapshot(e, '临床决策', '', '', false);
  assert.equal(snap.auditStatus, '不通过');
  assert.equal(snap.auditMissing, qa.missing.length);
  assert.equal(snap.auditAbnormal, qa.abnormal.length);
  assert.equal(T.spSnapAuditOf(snap), '不通过');
  const chips = T.spSnapChips(snap);
  assert.ok(chips.includes('sp-chip-audit failed'), '详情摘要条应使用不通过样式');
  assert.ok(chips.replace(/<[^>]+>/g, '').includes('审核不通过'), '详情摘要条应显示审核不通过');
});

check('警告级异常也判不通过并单独计数', () => {
  const e = ev('TE008');
  const qa = T.spQcAudit(e);
  assert.equal(qa.severe, 0, '样例只有警告级异常');
  assert.ok(qa.abnormal.some(a => a.level === '警告'));
  const snap = T.spSnapshot(e, '数据质控', '', '', false);
  assert.equal(snap.auditStatus, '不通过');
  assert.equal(snap.auditAbnormal, qa.abnormal.length);
});

check('补录清除全部质检问题后新快照通过，旧快照不反写', () => {
  const e = ev('TE001');
  const before = window._spSnapshots.filter(s => s.pid === window._spSnapshots[0].pid);
  const oldFail = before[0];
  assert.equal(oldFail.auditStatus, '不通过');
  for (const key of ['mode1', 'mode3', 'mode4', 'mode5']) {
    assert.equal(T.spQcSuppSet(e, key, '明确无', { at: '2026-12-16 14:00:00', by: '测试' }), true);
  }
  assert.equal(T.spQcAudit(e).total, 0, '补录后当前质检应无问题');
  const passed = T.spSnapshot(e, '临床决策', '', '', false);
  assert.equal(passed.auditStatus, '通过');
  assert.equal(passed.auditMissing, 0);
  assert.equal(passed.auditAbnormal, 0);
  assert.equal(oldFail.auditStatus, '不通过', '当前质检已通过，但旧快照应保留原始不通过结论');
  const chips = T.spSnapChips(passed).replace(/<[^>]+>/g, '');
  assert.ok(chips.includes('审核通过') && !chips.includes('审核不通过'), chips);
});

check('通过后再出现质检问题，已生成快照仍保留通过', () => {
  const e = ev('TE001');
  const passed = window._spSnapshots[window._spSnapshots.length - 1];
  assert.equal(passed.auditStatus, '通过');
  for (const key of ['mode1', 'mode3', 'mode4', 'mode5']) assert.equal(T.spQcSuppClear(e, key), true);
  assert.ok(T.spQcAudit(e).total > 0, '撤销补录后当前质检应重新有问题');
  const again = T.spSnapshot(e, '疗效评价', '', '', false);
  assert.equal(again.auditStatus, '不通过');
  assert.equal(passed.auditStatus, '通过', '新生成的不通过不得改写早先生成的通过');
});

check('自动留档（偏差事件修正前快照）也写入审核状态', () => {
  const snap = window._spAutoSnapForRecord('TE012', { sourceEventId: 'TEST-AUDIT-1', reason: '回归测试' });
  assert.ok(snap, '应生成一条自动留档快照');
  const qa = T.spQcAudit(ev('TE012'));
  assert.equal(snap.auditStatus, qa.total === 0 ? '通过' : '不通过');
  assert.equal(snap.auditMissing, qa.missing.length);
  assert.equal(snap.auditAbnormal, qa.abnormal.length);
});

check('历史列表名称与生成时间之间展示审核状态，列序正确', () => {
  const pid = window._spSnapshots.find(s => s.patient === '陈建国').pid;
  window._spSnapList(pid);
  const heads = Array.from(document.querySelectorAll('.sp-snap-list-table thead th')).map(x => x.textContent.trim());
  assert.equal(heads.indexOf('审核状态'), heads.indexOf('备注') + 1);
  assert.equal(heads.indexOf('生成时间'), heads.indexOf('审核状态') + 1);
  const rows = Array.from(document.querySelectorAll('.sp-snap-list-table tbody tr'));
  assert.equal(rows.length, 3);
  const badges = rows.map(r => r.querySelector('.sp-snap-audit')).filter(Boolean);
  assert.equal(badges.length, rows.length, '每行应有审核状态');
  assert.equal(badges[0].textContent.trim(), '不通过', '最新一行由新到旧展示');
  assert.equal(badges[1].textContent.trim(), '通过');
  assert.equal(badges[2].textContent.trim(), '不通过');
  assert.ok(badges[1].classList.contains('passed') && badges[0].classList.contains('failed'));
  assert.deepEqual(heads, ['选', '快照编号', '版本', '名称', '备注', '审核状态', '生成时间', '创建方式', '用途', '完整性评分', '操作']);
  assert.ok(!heads.includes('阶段'), '历史列表不显示阶段列');
  const rows2 = Array.from(document.querySelectorAll('.sp-snap-list-table tbody tr'));
  rows2.forEach(r => {
    const tds = Array.from(r.querySelectorAll('td'));
    assert.equal(tds.length, 11, '拆除阶段列后每行应有 11 个单元格');
    assert.ok(!r.innerText.includes('%'), '完整性评分不带百分号');
    assert.ok(!r.innerText.includes('13/13'), '不显示 13/13');
    assert.ok(!r.innerText.includes('瘤例'), '列表不显示瘤例');
    assert.ok(!r.querySelector('.sp-snap-stage'), '不标记事中');
    assert.equal(tds[9].textContent.trim(), '100');
    const topBtns = Array.from(tds[10].children).reduce((acc, el) => acc.concat(el.tagName === 'BUTTON' ? [el] : (el.tagName === 'SPAN' ? Array.from(el.children).filter(c => c.tagName === 'BUTTON') : [])), []);
    assert.equal(topBtns.length, 1, '操作列顶层只保留一个下拉按钮');
    assert.ok(topBtns[0].textContent.includes('操作'));
    assert.equal(tds[10].querySelectorAll('.sp-snap-menu-list button').length, 4);
  });
  const mask = document.getElementById('spSnapListMask') || document.querySelector('.sp-modal-mask');
  if (mask) mask.remove();
});

check('旧快照未保存审核状态时不补判、不伪装通过', () => {
  const legacy = { id: 'SNAP-OLD', completeness: 100, completenessDetail: '13/13' };
  assert.equal(T.spSnapAuditOf(legacy), '未判定');
  const html = T.spSnapAuditBadge(legacy);
  assert.ok(html.includes('sp-snap-audit unknown') && html.includes('未判定'));
  assert.ok(html.includes('无法补判'));
});

console.log('全部 ' + count + ' 项通过');
