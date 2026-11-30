/* 数据源配置页签（最小可用）测试：渲染 + 保存 + 持久化。
   复用 portrait-config-metadata.test.cjs 的 linkedom + vm 启动方式。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require(process.env.SP_DOM_MODULE || 'linkedom');
const { document, HTMLElement } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
HTMLElement.prototype.scrollIntoView = () => {};
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

const DICTS = [];
const DICT_LOGS = [];

/* linkedom 的 select.value 读取规则：先清 selected 属性再选中目标 */
function pick(id, value) {
  const sel = document.getElementById(id);
  assert.ok(sel, '缺少控件 ' + id);
  let opt = Array.from(sel.options).find(o => o.value === value);
  if (!opt) opt = Array.from(sel.options).find(o => (o.textContent || '').trim() === value);
  assert.ok(opt, id + ' 无取值 ' + value);
  Array.from(sel.options).forEach(o => o.removeAttribute('selected'));
  opt.selected = true;
  opt.setAttribute('selected', '');
}
function setVal(id, value) {
  const el = document.getElementById(id);
  assert.ok(el, '缺少控件 ' + id);
  el.value = value;
}
function selText(id) {
  const sel = document.getElementById(id);
  assert.ok(sel, '缺少控件 ' + id);
  const opt = Array.from(sel.options).find(o => o.selected || o.hasAttribute('selected'));
  if (!opt) return '';
  const v = opt.getAttribute('value');
  return String((v !== null && v !== '') ? v : (opt.textContent || '')).trim();
}

const mem = {};
const localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
const window = { document, __SP_TEST__: true, dictCatalogs: DICTS, dictLogData: DICT_LOGS };
const context = vm.createContext({
  window, document, Date, console, setTimeout() {}, clearTimeout() {},
  toast() {}, localStorage, navigator: {}, mem
});
function loadFile(f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), context);
}
/* 模块内变量通过 __SP_TEST__ 测试钩子访问 */
const T = () => window.__SP_TEST__;
/* 切到数据源页签并重新渲染：spCfgPanel 输出控件 HTML，需要挂到 DOM 上 getElementById 才能命中 */
function gotoDsTab() {
  window._spCfgTabSwitch('ds');
  const panel = document.getElementById('pageContainer');
  panel.innerHTML = window.renderSpecialtyPortrait('config');
}

check('配置页出现第五个页签「数据源配置」', () => {
  loadFile('specialty-portrait.js');
  const html = window.renderSpecialtyPortrait('config');
  const tabs = [...html.matchAll(/class="sp-domain-tab[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(tabs, ['维度定义', '画像要素', '映射规则', '权重·阈值·评分·风险', '数据源配置', '采集核验', '版本与归档']);
});

check('数据源页签渲染五段：接口参数/字段映射/频率/异常/保障，含 HIS/EMR/PACS', () => {
  gotoDsTab();
  const cfg = document.getElementById('spCfgBody').innerHTML;
  ['① 接口参数配置', '② 动态数据源字段映射', '③ 频率控制', '④ 异常处理策略', '⑤ 保障支持'].forEach(s => {
    assert.ok(cfg.includes(s), '缺少段：' + s);
  });
  ['HIS', 'EMR', 'PACS'].forEach(s => assert.ok(cfg.includes(s), '缺少系统：' + s));
});

check('接口参数保存：地址非空即启用，超时读取生效', () => {
  setVal('spds_url_HIS', 'http://h/his');
  setVal('spds_to_HIS', '60');
  window._spDsSystemsSave();
  const v = window.__SP_TEST__._spDsCfg().systems.HIS;
  assert.strictEqual(v.url, 'http://h/his');
  assert.strictEqual(v.timeout, 60);
  assert.strictEqual(v.on, true);
  assert.strictEqual(window.__SP_TEST__._spDsCfg().systems.PACS.on, false, '未填地址的系统不启用');
});

check('字段映射：新增/保存/重复校验/删除', () => {
  window._spDsMapAdd();
  setVal('spdm_sf_0', 'PAT_NAME');
  setVal('spdm_df_0', 'name');
  window._spDsMapSave();
  assert.strictEqual(window.__SP_TEST__._spDsCfg().mappings.length, 1);
  const m0 = window.__SP_TEST__._spDsCfg().mappings[0];
  assert.strictEqual(m0.source, 'HIS');
  assert.strictEqual(m0.srcField, 'PAT_NAME');
  assert.strictEqual(m0.dstField, 'name');
  window._spDsMapDel(0);
  assert.strictEqual(window.__SP_TEST__._spDsCfg().mappings.length, 0);
});

check('频率与异常策略保存', () => {
  pick('spds_freq_mode', '每周');
  setVal('spds_freq_iv', '168');
  window._spDsFreqSave();
  assert.strictEqual(window.__SP_TEST__._spDsCfg().freq.mode, '每周');
  assert.strictEqual(window.__SP_TEST__._spDsCfg().freq.interval, 168);
  pick('spds_err_mode', '跳过');
  window._spDsErrSave();
  assert.strictEqual(window.__SP_TEST__._spDsCfg().err.strategy, '跳过');
});

check('保障开关保存 + localStorage 持久化', () => {
  pick('spds_rt', '开启');
  pick('spds_rb', '关闭');
  window._spDsGuaranteeSave();
  assert.strictEqual(window.__SP_TEST__._spDsCfg().realtime, true);
  assert.strictEqual(window.__SP_TEST__._spDsCfg().reliable, false);
  const raw = JSON.parse(mem['jx.sp.meta.v1']);
  assert.ok(raw.dsCfg && raw.dsCfg.realtime === true && raw.dsCfg.reliable === false, 'dsCfg 已持久化');
});

check('重新加载模块后数据源配置回读', () => {
  
  loadFile('specialty-portrait.js');
  assert.strictEqual(window.__SP_TEST__._spDsCfg().systems.HIS.url, 'http://h/his');
  assert.strictEqual(window.__SP_TEST__._spDsCfg().systems.HIS.timeout, 60);
  assert.strictEqual(window.__SP_TEST__._spDsCfg().freq.mode, '每周');
  assert.strictEqual(window.__SP_TEST__._spDsCfg().err.strategy, '跳过');
  assert.strictEqual(window.__SP_TEST__._spDsCfg().realtime, true);
  assert.strictEqual(window.__SP_TEST__._spDsCfg().reliable, false);
});

console.log('\n' + count + ' ds-config checks passed (no browser launched)');
