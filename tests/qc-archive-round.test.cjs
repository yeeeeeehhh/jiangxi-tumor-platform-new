/* 临时：质控轮次逻辑校验（shell 数据层） */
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

let n = 0;
function ok(c, m) { assert.ok(c, m); n++; console.log('PASS ' + m); }

QCC.reset();

/* 1. 待归档首轮：已完成 0 → 本次第 1 轮 */
ok(QCC.qcRoundDone(QCC.findArchive('AR-2026-0001')) === 0, '待归档新记录已完成轮次 0');
ok(QCC.qcRoundOf('AR-2026-0001') === 1, '待归档新记录本次为第 1 轮');
ok(QCC.qcRoundText('AR-2026-0001') === '第 1 轮质控', '轮次文案 第 1 轮质控');

/* 2. 已归档种子 0003 一轮、0005 两轮 */
ok(QCC.qcRoundDone(QCC.findArchive('AR-2026-0003')) === 1, '种子 0003 已完成 1 轮');
ok(QCC.qcRoundOf('AR-2026-0003') === 1, '已归档 0003 显示第 1 轮');
ok(QCC.qcRoundDone(QCC.findArchive('AR-2026-0005')) === 2, '种子 0005 已完成 2 轮');
ok(QCC.qcRoundOf('AR-2026-0005') === 2, '已归档 0005 显示第 2 轮');

/* 3. 质控通过后才可归档，归档写回 qcRound 与带轮次的留痕 */
const q = QCC.doQc('AR-2026-0004', { result: '通过' });
ok(q.ok === true && q.round === 1, '无差异记录质控通过返回 round=1');
ok(QCC.qcRoundOf('AR-2026-0004') === 1, '待归档质控通过显示第 1 轮');
const r = QCC.doArchive('AR-2026-0004', { access: '仅本科室可见' });
ok(r.ok === true && r.round === 1, '质控通过后归档返回 round=1');
const a4 = QCC.findArchive('AR-2026-0004');
ok(a4.qcRound === 1, '归档后 a.qcRound=1');
const qcLogs = a4.logs.filter(l => ['生成快照', '一致性校验', '归档'].indexOf(l.type) >= 0);
ok(qcLogs.length === 3 && qcLogs.every(l => l.round === 1), '三条归档留痕都带 round=1');
ok(qcLogs.every(l => /第 1 轮质控/.test(l.note)), '留痕说明含「第 1 轮质控」');
ok(QCC.qcRoundOf(a4) === 1, '已归档后仍显示第 1 轮');

/* 4. 旧数据（无 qcRound、留痕无 round）按质控留痕推断为 1 轮 */
const legacy = { id: 'AR-LEGACY', status: '已归档', logs: [{ type: '一致性校验', note: 'x' }] };
ok(QCC.qcRoundDone(legacy) === 1 && QCC.qcRoundOf(legacy) === 1, '旧数据推断 1 轮');
const empty = { id: 'AR-EMPTY', status: '待归档', logs: [] };
ok(QCC.qcRoundOf(empty) === 1, '无留痕待归档 → 第 1 轮');

/* 5. 已完成 2 轮的待归档记录，本次第 3 轮 */
const third = { id: 'AR-T', status: '待归档', logs: [{ type: '生成快照', round: 1 }, { type: '一致性校验', round: 2 }] };
ok(QCC.qcRoundDone(third) === 2 && QCC.qcRoundOf(third) === 3, '已完成 2 轮 → 本次第 3 轮');

/* 6. archiveLog 第 4 参写入 round */
QCC.archiveLog('AR-2026-0001', '查看', '进入归档详情（只读）');
QCC.archiveLog('AR-2026-0001', '一致性校验', '第 1 轮质控 · 手动校验', 1);
const logs1 = QCC.findArchive('AR-2026-0001').logs;
ok(logs1[logs1.length - 2].round === undefined, '不传 round 时留痕 round 为 undefined');
ok(logs1[logs1.length - 1].round === 1, '传 round 时留痕写入 1');

console.log('\n' + n + ' checks passed');
