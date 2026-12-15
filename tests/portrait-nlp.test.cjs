/* NLP 记录标签页回归测试（最小可用版）：
   非结构化素材留存 / 结构化结果关键字查询 / 导出 CSV。
   与 portrait-qc.test.cjs 同一套 linkedom + vm 环境，不依赖浏览器。 */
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
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, Date, console, setTimeout, clearTimeout, localStorage: localStorageMock,
  toast() {}, Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
});
const SRC = path.join(__dirname, '..');
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context, { filename: f });
}
const T = window.__SP_TEST__;

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('页签注册：NLP记录出现在画像配置页签数组中', () => {
  const sp = fs.readFileSync(path.join(SRC, 'specialty-portrait.js'), 'utf8');
  assert.match(sp, /\{key:'nlp',label:'NLP记录'\}/, 'SP_CFG_TABS 未注册 nlp 标签');
});

check('种子记录：3 条演示记录，2 条已解析、1 条解析失败', () => {
  const recs = T.spNlpRecords();
  assert.equal(recs.length, 3, '种子条数应为 3');
  assert.equal(recs.filter(r => r.status === 'parsed').length, 2, '已解析应为 2 条');
  assert.equal(recs.filter(r => r.status === 'failed').length, 1, '解析失败应为 1 条');
  recs.forEach(r => {
    assert.ok(r.raw && r.raw.length, '原始素材不能为空');
    assert.ok(Array.isArray(r.fields), '结构化结果应为数组');
  });
});

check('面板渲染：原始素材、结构化结果、导出 CSV 按钮齐全', () => {
  T.setCfgTab('nlp');
  const html = T.spCfgPanel();
  assert.ok(html.includes('NLP 解析记录'), '面板标题缺失');
  assert.ok(html.includes('原始素材（非结构化文本）'), '原始素材列头缺失');
  assert.ok(html.includes('结构化提取结果'), '结构化结果列头缺失');
  assert.ok(html.includes('导出 CSV'), '导出按钮缺失');
  ['NLP-001', 'NLP-002', 'NLP-003'].forEach(id => {
    assert.ok(html.includes(id), '记录 ' + id + ' 未渲染');
  });
});

check('查询：关键字按患者 / 编号 / 提取要素命中', () => {
  T.nlpFilterReset();
  const NF = T.nlpFilterObj();
  NF.q = '陈建国';
  assert.equal(T.spNlpFilteredRecords().length, 1, '按患者姓名应命中 1 条');
  NF.q = '腺癌';
  assert.ok(T.spNlpFilteredRecords().length >= 2, '按提取要素「腺癌」应命中多条');
  NF.q = 'NLP-003';
  assert.equal(T.spNlpFilteredRecords().length, 1, '按记录编号应命中 1 条');
});

check('明细弹窗：原始全文与结构化要素可打开，不存在记录静默不抛错', () => {
  T.nlpFilterReset();
  assert.doesNotThrow(() => T.nlpView('NLP-001'), '明细弹窗应正常生成');
  assert.doesNotThrow(() => T.nlpView('NLP-999'), '不存在的记录应静默提示，不抛异常');
});

check('导出：当前筛选结果导出 CSV 不抛异常', () => {
  T.nlpFilterReset();
  const NF = T.nlpFilterObj();
  NF.q = '';
  assert.doesNotThrow(() => T.nlpExportCsv(), '导出 CSV 不应抛错');
});

check('持久化：NLP 记录写入独立 key，刷新后条数不丢', () => {
  T.spNlpSave();
  const raw = JSON.parse(localStorageMock.getItem('jx.sp.nlpres.v1'));
  assert.ok(Array.isArray(raw.records), '持久化结构应为 {records:[]}');
  assert.equal(raw.records.length, T.spNlpRecords().length, '持久化条数与内存一致');
});

console.log('NLP 测试完成：' + count + ' checks');
