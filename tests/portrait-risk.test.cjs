/* 画像配置 ▸ 风险分级模型：每行直接配置完整的“分数区间 [起始分, 结束分]”。
   校验：数值/范围/0.1 分网格 → 单行不倒挂 → 任意两行不得重复或被包含/部分重叠 → 0 起 100 止、相邻严格首尾相接。
   非法输入保留在输入框内并实时标红，保存时坚决拦截；不再使用“最高分”或自动推开边界。 */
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
const toasts = [];
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, console, setTimeout, clearTimeout, localStorage: localStorageMock,
  toast(message, type) { toasts.push({ message: String(message), type: type || '' }); },
  Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
});
const SRC = path.join(__dirname, '..');
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context);
}
const T = window.__SP_TEST__;
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

const baseBands = [
  { min: 0, max: 58.3, level: '高危' }, { min: 58.4, max: 79.9, level: '中危' },
  { min: 80, max: 90, level: '低危' }, { min: 90.1, max: 95, level: '低危' },
  { min: 95.1, max: 100, level: '低危' }
];
function mount(bands) {
  toasts.length = 0;
  const view = bands.map(b => Object.assign({}, b));
  document.getElementById('pageContainer').innerHTML =
    '<table><tbody id="spf_rmbands_0">' + view.map(b => T.spRiskBandRow(b, '0', true)).join('') +
    '</tbody></table><div id="spf_rmmsg_0"></div>';
  window._spRiskBandsSync('0');
  return view;
}
function minInputs() { return Array.from(document.querySelectorAll('#spf_rmbands_0 input.rm-min')); }
function maxInputs() { return Array.from(document.querySelectorAll('#spf_rmbands_0 input.rm-max')); }
function rows() { return Array.from(T.spRiskBandRows('0')); }
function mins() { return rows().map(b => b.min); }
function maxima() { return rows().map(b => b.max); }
function levels() { return rows().map(b => b.level); }
function msg() { return document.getElementById('spf_rmmsg_0').textContent; }
function lastToast() { return toasts.length ? toasts[toasts.length - 1].message : ''; }
function typeBound(cls, rowIndex, value) {
  (cls === 'min' ? minInputs() : maxInputs())[rowIndex].value = String(value);
  window._spRiskBandsSync('0');
}
function setMin(i, v) { typeBound('min', i, v); }
function setMax(i, v) { typeBound('max', i, v); }
function errs(ins) { return ins.filter(inp => inp.classList.contains('sp-risk-err')).length; }
function assertValid(expectedCount) {
  const rs = rows(), chk = T.spRiskBandsCheck(rs);
  assert.equal(rs.length, expectedCount, '行数必须保持不变（校验不增删行）');
  assert.equal(chk.ok, true, '应为合法区间：' + (chk.msg || ''));
  assert.equal(rs[0].min, 0, '必须从 0 分起');
  assert.equal(rs[rs.length - 1].max, 100, '必须覆盖到 100 分');
  for (let i = 0; i < rs.length; i++) {
    assert.ok(Number.isFinite(rs[i].min) && Number.isFinite(rs[i].max));
    assert.ok(rs[i].min <= rs[i].max);
    if (i > 0) assert.equal(Math.round((rs[i].min - rs[i - 1].max) * 10) / 10, 0.1, '后一行起始必须 = 前一行结束 +0.1');
  }
  assert.equal(errs(minInputs()) + errs(maxInputs()), 0, '合法状态不应残留标红');
}
function assertOkStatus() { assert.match(msg(), /^✓ 分数区间从 0 到 100 首尾相接，无缺分、无重叠/); }

check('每行编辑态直接渲染完整分数区间：起止两个原生数字输入框，无最高分/下拉；初始 5 段无缝', () => {
  mount(baseBands);
  assert.equal(document.querySelectorAll('#spf_rmbands_0 select.rm-max').length, 0);
  const a = minInputs(), b = maxInputs();
  assert.equal(a.length, 5); assert.equal(b.length, 5);
  for (const inp of a.concat(b)) {
    assert.equal(inp.tagName, 'INPUT');
    assert.equal(inp.getAttribute('type'), 'number');
    assert.equal(inp.getAttribute('min'), '0');
    assert.equal(inp.getAttribute('max'), '100');
    assert.equal(inp.getAttribute('step'), '0.1');
    assert.equal(inp.getAttribute('inputmode'), 'decimal');
    assert.equal(inp.options, undefined);
    assert.match(inp.getAttribute('oninput'), /_spRiskBandsSync\('0'\)/);
    assert.equal(inp.getAttribute('onchange'), null);
    assert.doesNotMatch(inp.getAttribute('title'), /最高分/);
  }
  assert.equal(a[0].getAttribute('aria-label'), '分数区间起始分');
  assert.equal(b[0].getAttribute('aria-label'), '分数区间结束分');
  assert.deepEqual(a.map(i => i.value), ['0', '58.4', '80', '90.1', '95.1']);
  assert.deepEqual(b.map(i => i.value), ['58.3', '79.9', '90', '95', '100']);
  assert.deepEqual(mins(), [0, 58.4, 80, 90.1, 95.1]);
  assert.deepEqual(maxima(), [58.3, 79.9, 90, 95, 100]);
  assert.deepEqual(levels(), ['高危', '中危', '低危', '低危', '低危']);
  assertOkStatus();
  assertValid(5);
});

check('校验器（纯数据）：数值/范围/网格/倒挂逐项拦截，错误可定位到行', () => {
  const c = b => T.spRiskBandsCheck(b);
  assert.equal(c([]).ok, false); assert.match(c([]).msg, /至少配置一个分数区间/);
  let r = c([{ min: NaN, max: 100, level: '高危' }]); assert.equal(r.ok, false); assert.equal(r.index, 0); assert.match(r.msg, /数值校验不通过.*第 1 行分数区间的起始分不能为空/);
  r = c([{ min: 0, max: NaN, level: '高危' }]); assert.match(r.msg, /结束分不能为空/);
  r = c([{ min: -0.1, max: 100, level: '高危' }]); assert.match(r.msg, /起始分须在 0–100 之间/);
  r = c([{ min: 0, max: 100.1, level: '高危' }]); assert.match(r.msg, /结束分须在 0–100 之间/);
  r = c([{ min: 0.05, max: 100, level: '高危' }]); assert.match(r.msg, /起始分最多保留 1 位小数/);
  r = c([{ min: 0, max: 99.95, level: '高危' }]); assert.match(r.msg, /结束分最多保留 1 位小数/);
  r = c([{ min: 70, max: 60, level: '高危' }]); assert.match(r.msg, /起始分 70 高于结束分 60，区间不成立/);
  r = c([{ min: 0, max: 100, level: '未知' }]); assert.match(r.msg, /等级「未知」不在可选等级内/);
  assert.equal(c([{ min: 0, max: 100, level: '高危' }]).ok, true, '单行 0–100 合法');
});

check('交叉值校验（纯数据）：重复、被包含、部分重叠都拦截，明确告诉用户已选区间不能占用', () => {
  const c = b => T.spRiskBandsCheck(b);
  let r = c([{ min: 0, max: 60, level: '高危' }, { min: 0, max: 60, level: '中危' }]);
  assert.equal(r.ok, false); assert.equal(r.index, 1); assert.equal(r.other, 0);
  assert.match(r.msg, /交叉值校验不通过：第 1 行区间 0–60 与第 2 行区间 0–60 完全相同，该区间已被占用，不能重复选择/);
  r = c([{ min: 0, max: 70, level: '高危' }, { min: 10, max: 20, level: '低危' }]);
  assert.equal(r.ok, false); assert.match(r.msg, /第 2 行区间 10–20 已被第 1 行区间 0–70 占用（重复分数 10–20 分），同一分数不能属于两个风险等级/);
  r = c([{ min: 0, max: 70, level: '高危' }, { min: 60, max: 100, level: '中危' }]);
  assert.equal(r.ok, false); assert.match(r.msg, /第 1 行区间 0–70 与第 2 行区间 60–100 重叠（重复分数 60–70 分），已选分数其他区间不能再选/);
  r = c([{ min: 0, max: 40, level: '高危' }, { min: 30, max: 100, level: '低危' }, { min: 41, max: 100, level: '中危' }]);
  assert.equal(r.ok, false); assert.match(r.msg, /重叠（重复分数 30–40 分）/);
  // 不连续/倒序的区间：即使数值合法，也先被交叉重复拦截
  r = c([{ min: 60, max: 100, level: '中危' }, { min: 0, max: 59.9, level: '低危' }, { min: 0, max: 58.3, level: '高危' }]);
  assert.equal(r.ok, false); assert.match(r.msg, /交叉值校验不通过.*第 3 行区间 0–58\.3 已被第 2 行区间 0–59\.9 占用/);
});

check('连续性校验（纯数据）：0 起、100 止、相邻恰好差 0.1；缺任意一档都指出具体缺分', () => {
  const c = b => T.spRiskBandsCheck(b);
  let r = c([{ min: 1, max: 100, level: '高危' }]);
  assert.equal(r.ok, false); assert.equal(r.index, 0); assert.match(r.msg, /第 1 行分数区间从 1 分开始，0 分以下缺风险等级，起始分必须为 0/);
  r = c([{ min: 0, max: 99.9, level: '高危' }]);
  assert.equal(r.ok, false); assert.match(r.msg, /最后一行分数区间到 99\.9 分结束，100 分以上缺少风险等级，结束分必须为 100/);
  r = c([{ min: 0, max: 59.9, level: '高危' }, { min: 61, max: 100, level: '低危' }]);
  assert.equal(r.ok, false); assert.equal(r.index, 1); assert.equal(r.other, 0);
  assert.match(r.msg, /连续性校验不通过：第 1 行区间 0–59\.9，第 2 行区间 61–100，中间缺少 60–60\.9 分，分数区间必须首尾相接/);
  r = c([{ min: 0, max: 59.9, level: '高危' }, { min: 65, max: 100, level: '低危' }]);
  assert.match(r.msg, /中间缺少 60–64\.9 分/);
  r = c([{ min: 0, max: 59.9, level: '高危' }, { min: 60, max: 79.9, level: '中危' }, { min: 80.1, max: 100, level: '低危' }]);
  assert.match(r.msg, /中间缺少 80 分，分数区间必须首尾相接/);
  r = c([{ min: 0, max: 50, level: '高危' }, { min: 50.1, max: 80, level: '中危' }, { min: 80.1, max: 100, level: '低危' }]);
  assert.equal(r.ok, true, '三段首尾相接应通过');
});

check('实时校验 UI：修改结束分出现缺口 → 不清空、不自动改邻行，两行标红并给出缺分范围', () => {
  mount(baseBands);
  setMax(1, 70); // 第2行 58.4–79.9 改成 58.4–70，70.1–79.9 缺失
  assert.deepEqual(maxima(), [58.3, 70, 90, 95, 100], '用户输入必须保留，不静默修正');
  assert.deepEqual(mins(), [0, 58.4, 80, 90.1, 95.1], '邻行起始分不能被自动改写');
  assert.equal(T.spRiskBandsCheck(rows()).ok, false);
  assert.equal(errs(minInputs()), 2, '涉及缺口的两行起始输入框应标红');
  assert.equal(errs(maxInputs()), 2);
  assert.match(msg(), /^连续性校验不通过：第 2 行区间 58\.4–70，第 3 行区间 80–90，中间缺少 70\.1–79\.9 分/);
  assert.equal(toasts.length, 0);
});

check('实时校验 UI：修改起始分与上一行重叠 → 两行标红，提示重叠的是哪些分数、其他行不能再选', () => {
  mount(baseBands);
  setMin(1, 50); // 第2行 50–79.9 与第1行 0–58.3 在 50–58.3 重叠
  assert.deepEqual(mins(), [0, 50, 80, 90.1, 95.1]);
  assert.deepEqual(maxima(), [58.3, 79.9, 90, 95, 100]);
  assert.equal(errs(minInputs()), 2); assert.equal(errs(maxInputs()), 2);
  assert.match(msg(), /^交叉值校验不通过：第 1 行区间 0–58\.3 与第 2 行区间 50–79\.9 重叠（重复分数 50–58\.3 分），已选分数其他区间不能再选/);
});

check('实时校验 UI：整行复制上一行区间 → 报“完全相同，已被占用”，数值不被吞掉', () => {
  mount(baseBands);
  setMin(1, 0); setMax(1, 58.3);
  assert.deepEqual([mins()[1], maxima()[1]], [0, 58.3]);
  assert.equal(errs(minInputs()), 2); assert.equal(errs(maxInputs()), 2);
  assert.match(msg(), /^交叉值校验不通过：第 1 行区间 0–58\.3 与第 2 行区间 0–58\.3 完全相同，该区间已被占用，不能重复选择/);
});

check('实时校验 UI：数值类错误（起始高于结束、越界、超过 1 位小数、留空）均标红并保留非法输入，随后可改回合法', () => {
  mount(baseBands);
  setMin(0, 59);
  assert.match(msg(), /^数值校验不通过：第 1 行起始分 59 高于结束分 58\.3，区间不成立/);
  assert.equal(errs(minInputs()), 1); assert.equal(errs(maxInputs()), 1);
  setMin(0, -0.1);
  assert.match(msg(), /起始分须在 0–100 之间/);
  setMin(0, '');
  assert.match(msg(), /起始分不能为空，须填写数字/);
  assert.ok(Number.isNaN(mins()[0]), '留空保留为空值，交由用户修正');
  mount(baseBands);
  setMax(4, 100.1);
  assert.match(msg(), /结束分须在 0–100 之间/);
  setMax(4, 99.95);
  assert.match(msg(), /结束分最多保留 1 位小数/);
  assert.equal(maxima()[4], 99.95, '超过 1 位小数的非法输入保留供用户修正');
  // 跨界调整可以分两步输入：每输入一个边界都会实时校验；中间态不合法时禁止保存，两个边界都改好才恢复合法
  mount(baseBands);
  setMax(0, 60); // 第1行 0–60 与第2行 58.4–79.9 暂时重叠
  assert.match(msg(), /^交叉值校验不通过：第 1 行区间 0–60 与第 2 行区间 58\.4–79\.9 重叠（重复分数 58\.4–60 分）/);
  assert.equal(T.spRiskBandsCheck(rows()).ok, false);
  setMin(1, 60.1); // 第2行 60.1–79.9，重叠消失且仍接得上后续 80–90
  assertValid(5);
  assertOkStatus();
});

check('保存联动：草稿有交叉/缺口时点保存必须拦截且模型数据不变；协调补齐为连续区间后才落库', () => {
  mount([{ min: 0, max: 59.9, level: '高危' }, { min: 60, max: 79.9, level: '中危' }, { min: 80, max: 100, level: '低危' }]);
  const model = T._spRiskModels()[0];
  const before = JSON.stringify(model.bands);
  const beforeMeta = { name: model.name, desc: model.desc };
  window._spRiskEdit(model.id); // 进入编辑态后才允许保存
  toasts.length = 0;
  setMax(0, 60); // 60 分同时落在第1行和第2行
  assert.match(msg(), /^交叉值校验不通过：第 1 行区间 0–60 与第 2 行区间 60–79\.9 重叠（重复分数 60 分）/);
  window._spRiskSave(model.id);
  assert.match(lastToast(), /分数区间校验未通过，本次不保存：交叉值校验不通过/);
  assert.equal(JSON.stringify(model.bands), before, '非法区间绝不能落库');
  assert.equal(maxInputs()[0].value, '60', '保存被拦截后非法草稿仍保留，不能被悄悄吞成旧值');
  // 把第2行起始同步移到 60.1，两个边界都协调好才合法
  setMin(1, 60.1);
  assertOkStatus(); assertValid(3);
  toasts.length = 0;
  window._spRiskSave(model.id);
  assert.match(lastToast(), /模型 RM-BASE 已更新/);
  assert.deepEqual(JSON.parse(JSON.stringify(model.bands)), [
    { min: 0, max: 60, level: '高危' }, { min: 60.1, max: 79.9, level: '中危' }, { min: 80, max: 100, level: '低危' }
  ]);
  assert.deepEqual({ name: model.name, desc: model.desc }, beforeMeta, '保存区间不应改写或清空模型的存档名称和说明');
});

check('模型卡片不再展示模型名称、模型说明输入框，仅保留编号/状态与分数区间配置', () => {
  const html = T.spRiskCardHtml({ id: 'RM-BASE', name: '画像完整度风险', desc: '历史说明', on: true, bands: baseBands }, 0);
  assert.ok(!html.includes('模型名称'), '不应再出现模型名称标签');
  assert.ok(!html.includes('模型说明'), '不应再出现模型说明标签');
  assert.ok(!/id="spf_rm(?:name|desc)_/.test(html), '不应再渲染名称/说明输入框');
  assert.ok(html.includes('RM-BASE') && html.includes('分数区间 ⇒ 风险等级'), '应保留模型编号与区间配置');
});

check('模型卡片不再提供增加区间按钮，增加区间处理入口已移除', () => {
  const html = T.spRiskCardHtml({ id: 'RM-BASE', name: '画像完整度风险', on: true, bands: baseBands }, 0);
  assert.ok(!html.includes('增加区间') && !html.includes('_spRiskBandAdd'), '卡片不应渲染增加区间按钮');
  assert.equal(typeof window._spRiskBandAdd, 'undefined', '增加区间处理函数已移除');
  assert.equal(typeof T.spRiskBandAdd, 'undefined', '测试导出中不再包含增加区间入口');
});

check('模型卡片默认只读：无删除按钮、操作列或启停按钮，仅保留等级只读展示', () => {
  const html = T.spRiskCardHtml({ id: 'RM-BASE', name: '画像完整度风险', on: true, bands: baseBands }, 0);
  assert.equal(typeof window._spRiskBandAdd, 'undefined', '增加区间处理函数已移除');
  assert.equal(typeof window._spRiskBandDel, 'undefined', '删除区间处理函数已移除');
  assert.equal(typeof window._spRiskToggle, 'undefined', '模型启停处理函数已移除');
  assert.ok(!html.includes('_spRiskBandAdd') && !html.includes('_spRiskBandDel'), '卡片不应绑定增删区间入口');
  assert.ok(!html.includes('_spRiskToggle') && !html.includes('停用') && !html.includes('启用</button>'), '卡片不提供启停按钮');
  assert.ok(!html.includes('>删除</button>') && !html.includes('>操作</th>'), '卡片不提供操作列与删除按钮');
  assert.match(html, /data-risk-editing="0"/, '默认不是编辑态');
  assert.match(html, /_spRiskEdit\('RM-BASE'\)[^>]*>编辑<\/button>/, '只提供编辑按钮');
  assert.ok(!html.includes('_spRiskSave(') && !html.includes('_spRiskCancel('), '未点编辑前不展示保存/取消');
  assert.ok(!html.includes('删除') && !html.includes('增加区间'), '卡片不应再有增删区间入口');
  document.getElementById('pageContainer').innerHTML = html;
  assert.equal(document.querySelectorAll('#spf_rmbands_0 input, #spf_rmbands_0 select, #spf_rmbands_0 button').length, 0, '只读表格没有输入控件或行内按钮');
  assert.deepEqual(Array.from(document.querySelectorAll('#spf_rmbands_0 .rm-view-range')).map(x => x.textContent.trim()), [
    '0 ～ 58.3 分', '58.4 ～ 79.9 分', '80 ～ 90 分', '90.1 ～ 95 分', '95.1 ～ 100 分'
  ], '只读态仍完整展示区间数值');
  assert.deepEqual(Array.from(document.querySelectorAll('#spf_rmbands_0 tr')).map(r => r.children[1].textContent.trim()), ['高危', '中危', '低危', '低危', '低危'], '只读态展示等级');
});

check('编辑态切回只读：取消丢弃未保存改动，保存仅校验通过后落库并恢复只读', () => {
  const model = T._spRiskModels()[0];
  model.bands = [{ min: 0, max: 59.9, level: '高危' }, { min: 60, max: 79.9, level: '中危' }, { min: 80, max: 100, level: '低危' }];
  store.clear(); toasts.length = 0;
  document.getElementById('pageContainer').innerHTML = window.renderSpecialtyPortrait('config'); // 显式进入配置页，编辑态清空
  window._spCfgTabSwitch('qc');
  const before = JSON.stringify(model.bands);
  const card = () => document.querySelector('[data-risk-model="RM-BASE"]');
  const buttonTexts = () => Array.from(card().querySelectorAll('button')).map(b => b.textContent.trim());
  assert.equal(card().getAttribute('data-risk-editing'), '0', '初始为不可编辑状态');
  assert.deepEqual(buttonTexts(), ['编辑'], '只读态只有编辑按钮');
  assert.equal(card().querySelectorAll('input,select').length, 0, '只读态不存在可编辑控件');
  assert.ok(!card().textContent.includes('保存') && !card().textContent.includes('取消'), '只读态不展示保存/取消');

  window._spRiskEdit('RM-BASE'); // 点编辑
  assert.equal(card().getAttribute('data-risk-editing'), '1', '点编辑后进入编辑态');
  assert.deepEqual(buttonTexts(), ['取消', '保存'], '编辑态只展示取消与保存');
  assert.equal(card().querySelectorAll('input.rm-min').length, 3, '编辑态展示每行起始分数字框');
  assert.equal(card().querySelectorAll('input.rm-max').length, 3, '编辑态展示每行结束分数字框');
  assert.equal(card().querySelectorAll('select.rm-level').length, 3, '编辑态展示每行等级下拉');
  assert.equal(card().querySelectorAll('button').length, 2, '表格内没有删除或行操作按钮');
  assert.ok(!card().textContent.includes('停用') && !card().textContent.includes('启用</button>'), '不提供启停按钮');

  // 修改草稿后取消：模型与存档保持原值，页面回到只读
  maxInputs()[0].value = '50'; window._spRiskBandsSync('0');
  minInputs()[1].value = '50.1'; window._spRiskBandsSync('0');
  assert.notEqual(JSON.stringify(T.spRiskBandRows('0')), before, '编辑态草稿与已保存值不同');
  assert.equal(JSON.stringify(model.bands), before, '未保存的草稿不得写回模型');
  window._spRiskCancel('RM-BASE');
  assert.equal(card().getAttribute('data-risk-editing'), '0', '取消后回到不可编辑状态');
  assert.deepEqual(buttonTexts(), ['编辑'], '取消后不显示保存/取消');
  assert.equal(card().querySelectorAll('input,select').length, 0, '取消后控件消失');
  assert.equal(JSON.stringify(model.bands), before, '取消不改变模型');
  assert.equal(store.size, 0, '取消不写入存档');
  assert.match(card().textContent, /0 ～ 59\.9 分/, '取消后恢复已保存的区间展示');

  // 非编辑态直接调用保存无效
  window._spRiskSave('RM-BASE');
  assert.equal(JSON.stringify(model.bands), before, '未进入编辑态不能保存');
  assert.equal(toasts.length, 0, '非编辑态保存调用无动作');

  // 非法草稿保存：保持编辑态与草稿标红，不落库
  window._spRiskEdit('RM-BASE');
  maxInputs()[0].value = '60'; window._spRiskBandsSync('0');
  window._spRiskSave('RM-BASE');
  assert.equal(card().getAttribute('data-risk-editing'), '1', '校验失败仍停留在编辑态');
  assert.equal(JSON.stringify(model.bands), before, '校验失败不改变模型');
  assert.equal(store.size, 0, '校验失败不写入存档');
  assert.equal(maxInputs()[0].value, '60', '非法输入保留供修正');
  assert.ok(maxInputs()[0].classList.contains('sp-risk-err'), '错误输入标红');
  assert.match(toasts[toasts.length - 1].message, /分数区间校验未通过，本次不保存/);
  assert.deepEqual(buttonTexts(), ['取消', '保存'], '校验失败仍显示保存/取消');

  // 改为合法区间（同时修改起始分与结束分、等级）后保存：写回并回到只读
  maxInputs()[0].value = '49.9';
  minInputs()[1].value = '50';
  maxInputs()[1].value = '89.9';
  minInputs()[2].value = '90';
  const firstLevel = card().querySelectorAll('select.rm-level')[0];
  Array.from(firstLevel.options).forEach(o => { o.selected = false; o.removeAttribute('selected'); });
  const midRisk = Array.from(firstLevel.options).find(o => o.textContent.trim() === '中危');
  midRisk.selected = true; midRisk.setAttribute('selected', '');
  window._spRiskBandsSync('0');
  assert.equal(T.spRiskBandsCheck(T.spRiskBandRows('0')).ok, true, '协调后的区间合法');
  toasts.length = 0;
  window._spRiskSave('RM-BASE');
  assert.equal(card().getAttribute('data-risk-editing'), '0', '保存成功后回到不可编辑状态');
  assert.deepEqual(buttonTexts(), ['编辑'], '保存后恢复编辑按钮');
  assert.equal(card().querySelectorAll('input,select').length, 0, '保存后页面为只读展示');
  assert.deepEqual(JSON.parse(JSON.stringify(model.bands)), [
    { min: 0, max: 49.9, level: '中危' }, { min: 50, max: 89.9, level: '中危' }, { min: 90, max: 100, level: '低危' }
  ], '保存写入编辑后的起止分和等级');
  assert.equal(model.on, true, '保存保持模型原启用状态');
  assert.deepEqual(JSON.parse(store.get('jx.sp.meta.v1')).riskModels[0].bands, [
    { min: 0, max: 49.9, level: '中危' }, { min: 50, max: 89.9, level: '中危' }, { min: 90, max: 100, level: '低危' }
  ], '保存同时持久化到本地存储');
  assert.match(toasts[toasts.length - 1].message, /模型 RM-BASE 已更新/);
  const texts = Array.from(card().querySelectorAll('.rm-view-range')).map(x => x.textContent.trim());
  assert.deepEqual(texts, ['0 ～ 49.9 分', '50 ～ 89.9 分', '90 ～ 100 分'], '只读态显示保存后的新区间');
  assert.deepEqual(Array.from(card().querySelectorAll('tbody tr')).map(r => r.children[1].textContent.trim()), ['中危', '中危', '低危'], '只读态显示保存后的等级');
});

check('分级取分仍按闭区间命中；边界分数 58.3 高危、58.4 中危、100 低危均不受影响', () => {
  const model = { id: 'RM-TEST', on: true, bands: baseBands };
  assert.equal(T.spRiskLevelOfScore(0, model).level, '高危');
  assert.equal(T.spRiskLevelOfScore(58.3, model).level, '高危');
  assert.equal(T.spRiskLevelOfScore(58.4, model).level, '中危');
  assert.equal(T.spRiskLevelOfScore(79.9, model).level, '中危');
  assert.equal(T.spRiskLevelOfScore(80, model).level, '低危');
  assert.equal(T.spRiskLevelOfScore(100, model).level, '低危');
});

console.log('\n画像风险分级模型（分数区间版）：' + count + ' 项通过');
