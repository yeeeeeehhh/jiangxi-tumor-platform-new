/* 画像配置 ▸ 智能评分规则：评分项不提供停用入口；历史 on:false 也不再影响计分。 */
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
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('智能评分规则表：无操作列、无停用/启用按钮，行列数对齐', () => {
  T.setCfgTab('qc');
  const html = T.spCfgPanel();
  const scorePanel = html.slice(html.indexOf('① 智能评分规则'), html.indexOf('② 风险分级'));
  assert.ok(scorePanel.length > 0, '应渲染智能评分规则面板');
  const headers = Array.from(scorePanel.matchAll(/<th[^>]*>([^<]+)<\/th>/g), m => m[1].trim());
  assert.deepEqual(headers, ['编号', '评分项', '所属维度', '分值', '每项分值', '状态'], '表头应为 6 列，不含达标判定和操作列');
  const rows = Array.from(scorePanel.matchAll(/<tr>([\s\S]*?)<\/tr>/g)).slice(1);
  assert.ok(rows.length > 0, '应有评分项数据行');
  for (const row of rows) {
    assert.equal((row[1].match(/<td\b/g) || []).length, 6, '每行应为 6 个单元格');
    assert.ok(!/停用|启用<\/button>|_spScoreRuleToggle/.test(row[1]), '评分项行不应再出现启停按钮');
  }
});

check('评分项不再支持停用：移除切换入口，历史 on:false 也照常参与计分', () => {
  assert.equal(typeof window._spScoreRuleToggle, 'undefined', '不应保留评分项停用切换函数');
  const rules = T._spScoreRules();
  const target = rules[0];
  const before = T.spPortraitScore().readyCount;
  assert.ok(before > 0, '默认应有可计分评分项');
  target.on = false;
  assert.equal(T.spScoreRuleReady(target), true, '历史 on:false 的评分项仍应计分');
  assert.equal(T.spPortraitScore().readyCount, before, '可计分项数量不因 on:false 减少');
});

console.log('智能评分规则始终启用：' + count + ' 项通过');
