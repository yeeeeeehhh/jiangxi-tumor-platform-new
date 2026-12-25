/* 快照「创建方式」：人工点击生成按钮 → 人工创建；画像修改写入修改记录后由系统留档 → 系统生成。
   覆盖列表 / 详情 / 导出、各类写入动作与整次操作只留一档。
   运行：node tests/portrait-snapshot-origin.test.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div><div id="spMainContent"></div></body></html>');
const store = new Map();
const localStorageMock = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const toasts = [];
let capturedBlob = null;
function CapturedBlob(parts, opts) { this.parts = parts; this.opts = opts; }
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, console, setTimeout, clearTimeout, localStorage: localStorageMock,
  toast(msg) { toasts.push(String(msg)); }, Blob: CapturedBlob,
  URL: { createObjectURL(blob) { capturedBlob = blob; return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
});
context.render = function () { return '<div></div>'; };
window.updateBreadcrumb = function () {};
const SRC = path.join(__dirname, '..');
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context);
}
const T = window.__SP_TEST__;
const API = window.SP_QC_API;
const events = T.tumorEvents();
const ev = id => events.find(e => e.id === id);
const snaps = e => window._spSnapshots.filter(s => s.pid === T.spPatientKey(e));
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }
function stamp(e) {
  const qa = T.spQcAudit(e);
  return { status: qa.total === 0 ? '通过' : '不通过', missing: qa.missing.length, abnormal: qa.abnormal.length };
}
function verifySnapshotAudit(snap, e) {
  const q = stamp(e);
  assert.equal(snap.auditStatus, q.status);
  assert.equal(snap.auditMissing, q.missing);
  assert.equal(snap.auditAbnormal, q.abnormal);
}

check('人工入口默认写人工创建，标签与说明可区分三种取值', () => {
  const e = ev('TE001');
  const snap = T.spSnapshot(e, '临床决策', '回归人工快照', '', false);
  assert.equal(snap.origin, '人工创建');
  const badge = T.spSnapOriginBadge(snap);
  assert.ok(badge.includes('sp-snap-origin manual') && badge.includes('>人工创建<'), badge);
  assert.ok(badge.includes('点击「生成画像快照」按钮创建'));
  assert.equal(T.spSnapOriginOf({ origin: '系统生成' }), '系统生成');
  assert.ok(T.spSnapOriginBadge({ origin: '系统生成' }).includes('sp-snap-origin system'));
  const legacyAuto = Object.assign({}, snap, { trigger: '偏差事件修正' });
  delete legacyAuto.origin;
  assert.equal(T.spSnapOriginOf(legacyAuto), '系统生成', '旧自动留档按 trigger 识别');
  const legacyAuto2 = Object.assign({}, legacyAuto, { trigger: '', sourceEventId: 'QCC-1' });
  assert.equal(T.spSnapOriginOf(legacyAuto2), '系统生成', '旧偏差快照按来源事件识别');
  const legacyManual = Object.assign({}, snap);
  delete legacyManual.origin;
  assert.equal(T.spSnapOriginOf(legacyManual), '人工创建');
  assert.equal(T.spSnapOriginOf({ id: 'OLD-PARTIAL' }), '未记录', '没有创建元数据的残缺旧对象不臆断');
  assert.ok(T.spSnapOriginBadge({ id: 'OLD-PARTIAL' }).includes('sp-snap-origin unknown'));
});

check('真实生成按钮提交的仍是人工创建，打开质检抽屉（只读）不留快照', () => {
  const e = ev('TE008');
  const before = snaps(e).length;
  window._spSnapGen('TE008');
  const ok = document.querySelector('[data-snap-ok]');
  assert.ok(ok, '应打开手工生成弹窗');
  ok.click();
  assert.equal(snaps(e).length, before + 1, '点击生成后新增一条');
  const snap = snaps(e)[snaps(e).length - 1];
  assert.equal(snap.origin, '人工创建');
  assert.equal(snap.isFinal, false);
  const allBefore = window._spSnapshots.length;
  window._spQcOpen('TE001');
  assert.equal(window._spSnapshots.length, allBefore, '智能校验仅记操作日志，不产生快照');
  assert.equal(T.spQcLogQuery({ action: '智能校验' }).length > 0, true);
  window._spQcClose();
});

check('质控接口补录与撤销补录：每次实际写入后自动留档一版，审核结论取当下质检', () => {
  const e = ev('TE001');
  const before = snaps(e).length;
  const r1 = API.supplement('TE001', 'mode1', '明确无');
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.equal(snaps(e).length, before + 1);
  const s1 = snaps(e)[snaps(e).length - 1];
  assert.equal(s1.origin, '系统生成');
  assert.equal(s1.changeAction, '人工补录');
  assert.equal(s1.trigger, '画像修改');
  assert.ok(s1.name.includes('画像修改快照 V'));
  assert.ok(s1.note.includes('修改记录：人工补录'));
  assert.ok(!s1.note.includes('mode1'), '修改摘要应写字段名称而不是内部键');
  assert.ok(s1.sourceLogAt, '应关联触发本次留档的修改记录时间');
  verifySnapshotAudit(s1, e);
  assert.ok(T.spSnapOriginBadge(s1).includes('sp-snap-origin system'));

  const oldAudit = s1.auditStatus;
  const r2 = API.unsupplement('TE001', 'mode1');
  assert.equal(r2.ok, true);
  assert.equal(snaps(e).length, before + 2);
  const s2 = snaps(e)[snaps(e).length - 1];
  assert.equal(s2.origin, '系统生成');
  assert.equal(s2.changeAction, '撤销补录');
  assert.ok(s2.note.includes('修改记录：撤销补录'));
  assert.equal(s1.auditStatus, oldAudit, '后来修改不回写旧快照');
  verifySnapshotAudit(s2, e);
});

check('治疗方式六类批量补录与批量撤销：各只留一档，不按模式位重复生成', () => {
  const e = ev('TE013');
  const before = snaps(e).length;
  const r1 = API.supplement('TE013', '__modes', { mode0: '有', mode1: '明确无', mode2: '明确无', mode3: '明确无', mode4: '明确无', mode5: '明确无' });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.equal(snaps(e).length, before + 1, '六项写入只生成一条');
  const s1 = snaps(e)[snaps(e).length - 1];
  assert.equal(s1.origin, '系统生成');
  assert.equal(s1.changeAction, '人工补录');
  assert.ok(s1.note.includes('治疗方式（六类）'));
  verifySnapshotAudit(s1, e);
  const r2 = API.unsupplement('TE013', '__modes');
  assert.equal(r2.ok, true);
  assert.equal(snaps(e).length, before + 2, '六项撤销只生成一条');
  const s2 = snaps(e)[snaps(e).length - 1];
  assert.equal(s2.origin, '系统生成');
  assert.equal(s2.changeAction, '撤销补录');
  verifySnapshotAudit(s2, e);
});

let abnormalEvent, abnormalRule;
check('质控接口确认异常与撤回：写入即系统留档；缺字段误调用、只读调用和显式跳过不重复留档', () => {
  abnormalEvent = events.find(e => T.spQcAudit(e).abnormal.length > 0);
  assert.ok(abnormalEvent, '样例中应有异常事件');
  abnormalRule = T.spQcAudit(abnormalEvent).abnormal[0];
  const pid = abnormalEvent.id, before = snaps(abnormalEvent).length;
  assert.equal(API.confirmReviewed(pid, 'missing', abnormalRule.ruleId).ok, false);
  assert.equal(snaps(abnormalEvent).length, before, '被拒绝的调用无修改无快照');
  const ok = API.confirmReviewed(pid, 'abnormal', abnormalRule.ruleId);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(snaps(abnormalEvent).length, before + 1);
  const s1 = snaps(abnormalEvent)[snaps(abnormalEvent).length - 1];
  assert.equal(s1.origin, '系统生成');
  assert.equal(s1.changeAction, '核对确认');
  verifySnapshotAudit(s1, abnormalEvent);
  const reopened = API.reopen(pid, 'abnormal', abnormalRule.ruleId);
  assert.equal(reopened.ok, true);
  assert.equal(snaps(abnormalEvent).length, before + 2);
  const s2 = snaps(abnormalEvent)[snaps(abnormalEvent).length - 1];
  assert.equal(s2.changeAction, '撤销核对');
  assert.equal(s2.origin, '系统生成');
  verifySnapshotAudit(s2, abnormalEvent);
  const skipped = API.confirmReviewed(pid, 'abnormal', abnormalRule.ruleId, { skipAutoSnapshot: true });
  assert.equal(skipped.ok, true);
  assert.equal(snaps(abnormalEvent).length, before + 2, '来源层整单提交已留档时跳过重复快照');
  API.reopen(pid, 'abnormal', abnormalRule.ruleId);
});

check('抽屉内撤销补录、核对、撤销核对三个界面入口也会自动留档', () => {
  const e = ev('TE012');
  const before = snaps(e).length;
  T.spQcSuppSet(e, 'mode2', '明确无');
  window._spQcOpen('TE012');
  window._spQcRevert('mode2');
  assert.equal(snaps(e).length, before + 1);
  assert.equal(snaps(e)[snaps(e).length - 1].changeAction, '撤销补录');
  const ab = T.spQcAudit(e).abnormal[0];
  assert.ok(ab, 'TE012 应有异常可核对');
  window._spQcIgnore(ab.ruleId);
  assert.equal(snaps(e).length, before + 2);
  assert.equal(snaps(e)[snaps(e).length - 1].changeAction, '核对确认');
  window._spQcUnignore(ab.ruleId);
  assert.equal(snaps(e).length, before + 3);
  const last = snaps(e)[snaps(e).length - 1];
  assert.equal(last.changeAction, '撤销核对');
  assert.equal(last.origin, '系统生成');
  verifySnapshotAudit(last, e);
});

check('画像详情不再就地编辑：浏览器里没有编辑入口与保存/取消处理器', () => {
  const e = ev('TE001');
  const before = snaps(e).length;
  const detail = T.spDetailPage(e);
  assert.ok(!detail.includes('_spEditStart') && !detail.includes('编辑画像') && !detail.includes('取消编辑') && !detail.includes('保存修改'), '无编辑按钮与编辑态按钮');
  assert.ok(!detail.includes('data-profile-edit') && !detail.includes('data-sp-qc-edit'), '四块字段不渲染成输入控件');
  assert.equal(typeof window._spEditStart, 'undefined');
  assert.equal(typeof window._spEditCancel, 'undefined');
  assert.equal(typeof window._spEditSave, 'undefined');
  assert.equal(typeof window._spTraceOpen, 'undefined', '处理过程弹窗入口一并移除');
  assert.equal(snaps(e).length, before, '只看详情不产生快照');
});

check('回溯快照：多字段回写只留一档，且目标快照本身不被改写', () => {
  const e = ev('TE013');
  const before = snaps(e).length;
  const target = T.spSnapshot(e, '疗效评价', '回溯目标快照', '', false);
  assert.equal(target.origin, '人工创建');
  const rawFields = target.fields.filter(f => f.key && f.value && f.value !== '未记录' && f.value !== '不适用');
  assert.ok(rawFields.length > 0);
  T.spQcSuppSet(e, rawFields[0].key, '回溯前的临时差异值');
  const targetBefore = JSON.stringify(target);
  window._spSnapRestore(target.id);
  const ok = document.getElementById('spSnapRestoreOk');
  assert.ok(ok, '应打开回溯确认');
  ok.click();
  assert.equal(snaps(e).length, before + 2, '人工目标一条 + 回溯后系统留档一条');
  const snap = snaps(e)[snaps(e).length - 1];
  assert.equal(snap.origin, '系统生成');
  assert.equal(snap.changeAction, '快照回溯');
  assert.ok(snap.note.includes('修改记录：快照回溯'));
  verifySnapshotAudit(snap, e);
  assert.equal(JSON.stringify(target), targetBefore, '回溯只改当前画像，不改历史目标快照');
});

check('历史列表展示创建方式、详情标签与 CSV/PDF 摘要一致', () => {
  const e = ev('TE001');
  const pid = T.spPatientKey(e);
  window._spSnapList(pid);
  const heads = Array.from(document.querySelectorAll('.sp-snap-list-table thead th')).map(x => x.textContent.trim());
  assert.equal(heads.indexOf('创建方式'), heads.indexOf('生成时间') + 1);
  assert.equal(heads.indexOf('审核状态'), heads.indexOf('备注') + 1);
  assert.equal(heads.indexOf('生成时间'), heads.indexOf('审核状态') + 1);
  const rows = Array.from(document.querySelectorAll('.sp-snap-list-table tbody tr'));
  assert.equal(rows.length, snaps(e).length);
  rows.forEach((row, i) => {
    const s = snaps(e).slice().sort((a, b) => b.ver - a.ver)[i];
    const tag = row.querySelector('.sp-snap-origin');
    assert.ok(tag, '每行应有创建方式');
    assert.equal(tag.textContent.trim(), s.origin);
    assert.ok(tag.classList.contains(s.origin === '人工创建' ? 'manual' : 'system'));
  });
  const manualSnaps = snaps(e).filter(s => s.origin === '人工创建');
  const manual = manualSnaps[0];
  assert.ok(T.spSnapChips(manual).includes('sp-chip-origin manual'));
  assert.ok(T.spSnapChips(manual).replace(/<[^>]+>/g, '').includes('创建人工创建'));
  let written = null;
  context.window.open = function () { return { document: { write(v) { written = v; }, close() {} }, focus() {}, print() {} }; };
  window._spSnapExport(manual.id);
  const csvManual = (capturedBlob && capturedBlob.parts || []).join('');
  assert.ok(csvManual.includes(',创建方式,人工创建,'), 'CSV 概要应输出人工创建');
  assert.ok(csvManual.includes(',审核状态,' + T.spSnapAuditOf(manual)));
  const sysSnap = snaps(e).filter(s => s.origin === '系统生成').slice(-1)[0];
  capturedBlob = null;
  window._spSnapExport(sysSnap.id);
  const csvSys = (capturedBlob && capturedBlob.parts || []).join('');
  assert.ok(csvSys.includes(',创建方式,系统生成,'), 'CSV 概要应输出系统生成');
  window._spSnapExportPdf(sysSnap.id);
  assert.ok(written && written.includes('创建方式 系统生成'), 'PDF 摘要应输出创建方式');
  assert.ok(written.includes('审核状态 ' + T.spSnapAuditOf(sysSnap)));
  assert.ok(T.spSnapOriginTip('人工创建').includes('生成画像快照'));
  const mask = document.getElementById('spSnapListMask') || document.querySelector('.sp-modal-mask');
  if (mask) mask.remove();
});

console.log('全部 ' + count + ' 项通过');
