/* 画像配置 ▸ 风险分级：风险等级固定为高危、中危、低危三档，不再提供自定义编辑。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const KEY = 'jx.sp.meta.v1';
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

function boot(storage) {
  const mem = storage || {};
  const store = new Map(Object.entries(mem));
  const localStorageMock = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); mem[k] = String(v); },
    removeItem(k) { store.delete(k); delete mem[k]; }
  };
  const toasts = [];
  const window = { document, __SP_TEST__: true };
  const context = vm.createContext({
    window, document, console, setTimeout, clearTimeout, localStorage: localStorageMock,
    toast(message, type) { toasts.push({ message: String(message), type: type || '' }); },
    Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
  });
  for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), context);
  }
  return { window, T: window.__SP_TEST__, store, mem, toasts };
}

check('风险等级固定为高危、中危、低危三档，默认区间与下拉选项一致', () => {
  const b = boot();
  const T = b.T;
  assert.deepEqual(Array.from(T.SP_RISK_LEVELS()), ['高危', '中危', '低危']);
  const bands = JSON.parse(JSON.stringify(T._spRiskModels()[0].bands));
  assert.deepEqual(bands, [
    { min: 0, max: 59.9, level: '高危' },
    { min: 60, max: 79.9, level: '中危' },
    { min: 80, max: 100, level: '低危' }
  ]);
  assert.equal(T.spRiskBandsCheck(bands).ok, true);
  b.window._spCfgTabSwitch('qc');
  document.getElementById('pageContainer').innerHTML = b.window.renderSpecialtyPortrait('config');
  b.window._spRiskEdit('RM-BASE');
  const opts = Array.from(document.querySelector('#spf_rmbands_0 tr select.rm-level').querySelectorAll('option')).map(o => o.textContent.trim());
  assert.deepEqual(opts, ['高危', '中危', '低危']);
  for (const row of Array.from(document.querySelectorAll('#spf_rmbands_0 tr'))) {
    assert.deepEqual(Array.from(row.querySelector('select.rm-level').querySelectorAll('option')).map(o => o.textContent.trim()), ['高危', '中危', '低危'], '每行等级下拉固定三档');
  }
});

check('风险面板不再渲染全局等级编辑块，新增/改名/删除入口及保存字段已移除', () => {
  const b = boot();
  const w = b.window;
  assert.equal(typeof w._spRiskLevelAdd, 'undefined');
  assert.equal(typeof w._spRiskLevelRename, 'undefined');
  assert.equal(typeof w._spRiskLevelDel, 'undefined');
  w._spCfgTabSwitch('qc');
  const html = w.renderSpecialtyPortrait('config');
  for (const removed of ['sp-risk-levels-box', 'spf_rlbox', 'spf_rlnew', 'sp-risk-level-chip', '添加等级', '新增等级名称', '可改名']) {
    assert.ok(!html.includes(removed), '不应再渲染：' + removed);
  }
  b.T.spMetaSave();
  const saved = JSON.parse(b.mem[KEY]);
  assert.ok(!('riskLevels' in saved), '风险等级不再作为可配置项写入存档');
  assert.deepEqual(saved.riskModels[0].bands.map(x => x.level), ['高危', '中危', '低危'], '模型区间正常保存');
});

check('旧存档自定义等级加载时归一到固定三档，参数校验只接受固定三档', () => {
  const b = boot({
    [KEY]: JSON.stringify({
      riskLevels: ['低危', '中危', '高危', '极高危', '重点关注'],
      riskModels: [{
        id: 'RM-OLD', name: '旧模型', on: true, bands: [
          { min: 0, max: 39.9, level: '极高危' },
          { min: 40, max: 69.9, level: '重点关注' },
          { min: 70, max: 79.9, level: '中危' },
          { min: 80, max: 100, level: '低危' }
        ]
      }]
    })
  });
  const T = b.T;
  assert.deepEqual(Array.from(T.SP_RISK_LEVELS()), ['高危', '中危', '低危']);
  const bands = JSON.parse(JSON.stringify(T._spRiskModels()[0].bands));
  assert.deepEqual(bands.map(x => x.level), ['高危', '高危', '中危', '低危']);
  assert.equal(T.spRiskBandsCheck(bands).ok, true);
  assert.equal(T.spRiskBandsCheck([{ min: 0, max: 100, level: '极高危' }]).ok, false, '不在固定三档内的等级应被拒绝');
  assert.equal(T.spRiskBandsCheck([{ min: 0, max: 100, level: '中危' }]).ok, true);
  assert.equal(T.spRiskLevelCanon('低风险'), '低危');
  assert.equal(T.spRiskLevelCanon('一般风险'), '低危');
  assert.equal(T.spRiskLevelCanon('中风险'), '中危');
  assert.equal(T.spRiskLevelCanon('极高危'), '高危');
});

console.log('\n画像风险等级固定三档：' + count + ' 项通过');
