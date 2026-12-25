/* 画像配置 ▸ 数据源配置：原「保障支持」改为「同步历史记录」，展示读取/写入数据并随配置持久化。 */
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
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context, { filename: f });
}
const T = window.__SP_TEST__;
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('面板替换：⑤ 同步历史记录取代保障支持，旧按钮和下拉消失', () => {
  T.setCfgTab('ds');
  const html = T.spCfgPanel();
  assert.ok(html.includes('⑤ 同步历史记录'));
  assert.ok(!html.includes('保障支持'));
  assert.ok(!html.includes('保存保障开关'));
  assert.ok(!html.includes('spds_rt') && !html.includes('spds_rb'));
});

check('演示数据：15 条批次按时间倒序，展示上游更新时间与同步时间，移除多余列', () => {
  const cfg = T._spDsCfg();
  assert.equal(cfg.syncHistory.length, 15);
  const html = T.spDsSyncHistoryHtml();
  document.getElementById('pageContainer').innerHTML = html;
  const rows = Array.from(document.querySelectorAll('tbody tr'));
  assert.equal(rows.length, 15);
  assert.equal(rows[0].querySelectorAll('td').length, 6);
  assert.ok(html.includes('同步批次<b>15</b> 次'));
  assert.ok(html.includes('成功<b>12</b> 次'));
  assert.ok(html.includes('部分成功<b>2</b> 次'));
  assert.ok(html.includes('失败<b>1</b> 次'));
  assert.ok(html.includes('累计写入<b>258</b> 条'));
  assert.ok(html.includes('2026-12-17 08:02:25'));
  const headers = Array.from(document.querySelectorAll('thead th')).map(x => x.textContent);
  assert.deepEqual(headers, ['批次号', '上游更新时间', '同步时间', '数据源', '同步内容', '状态']);
  ['触发方式', '读取/写入', '耗时', '结果说明'].forEach(h => assert.ok(!headers.includes(h)));
  assert.ok(!html.includes('读取/写入') && !html.includes('定时采集') && !html.includes('未匹配到住院号'));
  const first = rows[0].querySelectorAll('td');
  assert.equal(first[0].textContent, 'SY-20261217-005');
  assert.equal(first[1].textContent, '2026-12-17 08:02:01');
  assert.equal(first[2].textContent, '2026-12-17 08:02:25');
  assert.equal(first[3].textContent, 'HIS');
  assert.ok(first[4].textContent.includes('住院病案首页'));
  assert.equal(first[5].textContent.trim(), '部分成功');
  assert.ok(rows[0].querySelector('.badge-warning'));
  const failRow = rows.find(r => r.querySelectorAll('td')[0].textContent === 'SY-20261216-002');
  assert.ok(failRow.querySelector('.badge-danger'));
  assert.equal(failRow.querySelectorAll('td')[1].textContent, '2026-12-16 14:30:16');
  assert.equal(failRow.querySelectorAll('td')[2].textContent, '2026-12-16 14:35:42');
  assert.equal(failRow.querySelectorAll('td')[3].textContent, 'PACS');
  assert.equal(failRow.querySelectorAll('td')[5].textContent.trim(), '失败');
  const all = cfg.syncHistory;
  assert.ok(all.every(r => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.sourceAt) && r.sourceAt < r.at));
});

check('归一化：旧存档无字段时补演示批次；已有数组按时间倒序、非法项过滤、字段补默认值并限幅', () => {
  const fallback = T.spDsSyncNormalize(undefined);
  assert.equal(fallback.length, 15);
  assert.equal(fallback[0].id, 'SY-20261217-005');
  assert.equal(fallback[14].id, 'SY-20261215-001');
  assert.equal(T.spDsSyncNormalize(null)[0].id, 'SY-20261217-005');
  assert.ok(T.spDsSyncHistoryHtml().includes('white-space:normal;overflow-wrap:anywhere'));
  const rows = T.spDsSyncNormalize([
    { at: '2026-12-01 09:00:00', upstreamAt: '2026-12-01 08:55:00', system: 'HIS', status: '成功', read: '12', written: 10.9 },
    { id: 'BAD', at: '' },
    null,
    { id: 'SY-X', at: '2026-12-02 10:00:00', system: '', scope: '', trigger: '', status: '未知', read: -3, written: 'oops', note: '<img src=x onerror=1>' }
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, 'SY-X');
  assert.equal(rows[0].sourceAt, '—');
  assert.equal(rows[1].sourceAt, '2026-12-01 08:55:00');
  assert.equal(T.spDsSyncNormalize([{ id: 'SY-20261217-005', at: '2026-12-17 08:02:25' }])[0].sourceAt, '2026-12-17 08:02:01');
  assert.equal(rows[0].system, '—');
  assert.equal(rows[0].trigger, '定时采集');
  assert.equal(rows[0].status, '失败');
  assert.equal(rows[0].read, 0);
  assert.equal(rows[0].written, 0);
  assert.equal(rows[1].at, '2026-12-01 09:00:00');
  assert.equal(rows[1].read, 12);
  assert.equal(rows[1].written, 10);
  assert.equal(rows[1].status, '成功');
  const original = T._spDsCfg().syncHistory;
  T._spDsCfg().syncHistory = rows;
  const escaped = T.spDsSyncHistoryHtml();
  T._spDsCfg().syncHistory = original;
  assert.ok(!escaped.includes('<img'));
  assert.ok(!escaped.includes('onerror'));
  assert.ok(escaped.includes('同步批次<b>2</b> 次'));
  assert.ok(escaped.includes('失败<b>1</b> 次'));
});

check('空历史：不报错并显示空态；配置保存时携带同步历史', () => {
  const original = T._spDsCfg().syncHistory;
  T._spDsCfg().syncHistory = [];
  const empty = T.spDsSyncHistoryHtml();
  assert.ok(empty.includes('暂无同步记录'));
  assert.ok(empty.includes('同步批次<b>0</b> 次'));
  const panel = T.spCfgPanel();
  assert.ok(panel.includes('共 0 条'));
  T._spDsCfg().syncHistory = original;
  T.spMetaSave();
  const saved = JSON.parse(store.get('jx.sp.meta.v1'));
  assert.equal(saved.dsCfg.syncHistory.length, 15);
  assert.equal(saved.dsCfg.syncHistory[0].id, 'SY-20261217-005');
  assert.equal(saved.dsCfg.syncHistory[0].sourceAt, '2026-12-17 08:02:01');
  assert.equal(saved.dsCfg.syncHistory[14].written, 18);
});

console.log('portrait-sync-history: ' + count + ' passed');
