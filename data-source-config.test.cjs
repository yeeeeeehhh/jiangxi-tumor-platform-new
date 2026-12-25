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
const TOASTS = [];
function spyToast(msg, kind) { TOASTS.push({ msg: String(msg), kind: kind || '' }); }
const context = vm.createContext({
  window, document, Date, console, setTimeout() {}, clearTimeout() {},
  toast: spyToast, localStorage, navigator: {}, mem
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
  assert.deepEqual(tabs, ['维度定义', '画像要素与映射规则', '阈值·评分·风险配置', '数据源配置', '质控规则配置', 'NLP记录']);
});

check('数据源页签渲染五段：接口参数/字段映射/频率/异常/保障，含 HIS/EMR/PACS', () => {
  gotoDsTab();
  const cfg = document.getElementById('spCfgBody').innerHTML;
  ['① 接口参数配置', '② 动态数据源字段映射', '③ 频率控制', '④ 异常处理策略', '⑤ 保障支持'].forEach(s => {
    assert.ok(cfg.includes(s), '缺少段：' + s);
  });
  ['HIS', 'EMR', 'PACS'].forEach(s => assert.ok(cfg.includes(s), '缺少系统：' + s));
});

check('接口参数提供新增系统与逐行删除入口', () => {
  const cfg = document.getElementById('spCfgBody').innerHTML;
  assert.ok(cfg.includes('window._spDsSystemAdd()'), '缺少新增系统入口');
  assert.ok(cfg.includes('>新增系统</button>'), '新增按钮文字缺失');
  ['HIS', 'EMR', 'PACS'].forEach(s => assert.ok(cfg.includes("window._spDsSystemDel('" + s + "')"), '缺少删除入口：' + s));
  assert.ok(cfg.includes('<th style="width:80px">操作</th>'), '接口参数表缺少操作列');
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

check('新增系统：填写名称与接口参数，保存后生效、持久化并进入系统清单', () => {
  window._spDsSystemAdd();
  assert.strictEqual(T()._spDsNewOpen(), true);
  assert.ok(document.getElementById('spds_new_row'), '应追加草稿行');
  ['spds_name_new', 'spds_url_new', 'spds_method_new', 'spds_to_new', 'spds_token_new'].forEach(id => {
    assert.ok(document.getElementById(id), '缺少新增行控件 ' + id);
  });
  setVal('spds_name_new', 'lis');
  setVal('spds_url_new', 'http://l/lis');
  pick('spds_method_new', 'POST');
  setVal('spds_to_new', '45');
  setVal('spds_token_new', 'tk-lis');
  window._spDsSystemsSave();
  const cfg = T()._spDsCfg();
  assert.deepEqual(Array.from(T().spDsSystemNames()), ['HIS', 'EMR', 'PACS', 'LIS'], '名称自动转大写并追加到末尾');
  assert.strictEqual(cfg.systems.LIS.url, 'http://l/lis');
  assert.strictEqual(cfg.systems.LIS.method, 'POST');
  assert.strictEqual(cfg.systems.LIS.timeout, 45);
  assert.strictEqual(cfg.systems.LIS.token, 'tk-lis');
  assert.strictEqual(cfg.systems.LIS.on, true, '新增系统接口地址非空即启用');
  assert.strictEqual(T()._spDsNewOpen(), false);
  assert.strictEqual(document.getElementById('spds_new_row'), null, '保存后草稿行转为正式行');
  assert.strictEqual(document.getElementById('spds_url_LIS').value, 'http://l/lis');
  const raw = JSON.parse(mem['jx.sp.meta.v1']);
  assert.strictEqual(raw.dsCfg.systems.LIS.method, 'POST', '新增系统已持久化');
  assert.ok(document.getElementById('spCfgBody').innerHTML.includes('HIS / EMR / PACS / LIS · 启用 2 个'), '头部系统清单与启用数同步更新');
});

check('新增系统校验：名称为空、格式非法或重复时拒绝保存，不产生部分保存', () => {
  window._spDsSystemAdd();
  assert.ok(document.getElementById('spds_name_new'));
  setVal('spds_name_new', '');
  setVal('spds_url_new', 'http://x/x');
  setVal('spds_url_HIS', 'http://changed/his');
  window._spDsSystemsSave();
  assert.strictEqual(T()._spDsCfg().systems.HIS.url, 'http://h/his', '空名称被拒时已有系统改动不落库');
  assert.strictEqual(TOASTS[TOASTS.length - 1].msg, '请填写系统名称');
  assert.strictEqual(T()._spDsNewOpen(), true, '校验失败保留草稿行');
  assert.ok(document.getElementById('spds_name_new'));

  setVal('spds_name_new', '9BAD');
  setVal('spds_url_HIS', 'http://changed2/his');
  window._spDsSystemsSave();
  assert.strictEqual(T()._spDsCfg().systems.HIS.url, 'http://h/his');
  assert.ok(TOASTS[TOASTS.length - 1].msg.includes('大写英文字母开头'));
  assert.ok(!('9BAD' in T()._spDsCfg().systems));

  setVal('spds_name_new', 'lis');
  setVal('spds_url_HIS', 'http://changed3/his');
  window._spDsSystemsSave();
  assert.ok(TOASTS[TOASTS.length - 1].msg.includes('已存在'), '转大写后与已有 LIS 重名');
  assert.strictEqual(T()._spDsCfg().systems.HIS.url, 'http://h/his');
  assert.strictEqual(T().spDsSystemNames().length, 4);

  window._spDsSystemCancelNew();
  assert.strictEqual(T()._spDsNewOpen(), false);
  assert.strictEqual(document.getElementById('spds_new_row'), null);
  assert.strictEqual(document.getElementById('spds_url_HIS').value, 'http://h/his', '取消后恢复已保存参数');
});

check('字段映射来源系统随系统清单联动；被引用系统拒绝删除，解除引用后可删除并持久化', () => {
  window._spDsMapAdd();
  const sel = document.getElementById('spdm_src_0');
  assert.ok(sel, '应出现映射行');
  assert.deepEqual(Array.from(sel.options).map(o => o.value || String(o.textContent).trim()), ['HIS', 'EMR', 'PACS', 'LIS'], '来源下拉包含新增系统');
  pick('spdm_src_0', 'LIS');
  setVal('spdm_sf_0', 'LIS_FIELD');
  setVal('spdm_df_0', 'name');
  window._spDsMapSave();
  assert.strictEqual(T()._spDsCfg().mappings[0].source, 'LIS');

  window._spDsSystemDel('LIS');
  assert.ok(T()._spDsCfg().systems.LIS, '被字段映射引用的系统不能删除');
  assert.ok(TOASTS[TOASTS.length - 1].msg.includes('已被 1 条字段映射引用'));
  assert.strictEqual(T()._spDsCfg().mappings.length, 1, '拒绝删除时映射保持不变');
  assert.ok(document.getElementById('spds_url_LIS'));

  window._spDsMapDel(0);
  window._spDsSystemDel('PACS');
  assert.deepEqual(Array.from(T().spDsSystemNames()), ['HIS', 'EMR', 'LIS']);
  assert.ok(!('PACS' in T()._spDsCfg().systems));
  assert.ok(!('PACS' in JSON.parse(mem['jx.sp.meta.v1']).dsCfg.systems), '删除已持久化');
  assert.ok(!document.getElementById('spds_url_PACS'));
  const html = document.getElementById('spCfgBody').innerHTML;
  assert.ok(html.includes('HIS / EMR / LIS · 启用 2 个'), '头部清单与启用数已更新');
  assert.ok(!html.includes("_spDsSystemDel('PACS')"), '已删除系统不再有操作按钮');

  window._spDsMapAdd();
  const opts = Array.from(document.getElementById('spdm_src_0').options).map(o => o.value);
  assert.deepEqual(opts, ['HIS', 'EMR', 'LIS'], '映射来源下拉同步移除已删除系统');
  assert.strictEqual(T()._spDsCfg().mappings[0].source, 'HIS', '没有 HIS 被删时默认仍为 HIS');
  window._spDsMapDel(0);
});

check('频率控制最低每日一次：拒绝实时、每小时与不足 24 小时，合法值可保存', () => {
  const modeSel=document.getElementById('spds_freq_mode');
  assert.deepEqual(Array.from(modeSel.options).map(o=>String(o.textContent).trim()), ['每日','每周'], '采集频率仅每日、每周，不含实时和每小时');
  assert.strictEqual(document.getElementById('spds_freq_iv').getAttribute('min'), '24', '间隔输入下限为 24 小时');
  ['实时','每小时'].forEach(m=>{
    const fake=document.createElement('option');fake.setAttribute('value',m);fake.textContent=m;modeSel.appendChild(fake);
    pick('spds_freq_mode', m);
    setVal('spds_freq_iv', '24');
    window._spDsFreqSave();
    assert.strictEqual(T()._spDsCfg().freq.mode, '每日', m+' 模式不应保存');
    assert.ok(TOASTS[TOASTS.length-1].msg.includes('最低为每日一次'), '拒绝 '+m+' 并提示下限');
  });
  pick('spds_freq_mode', '每日');
  ['23','12','0','24.5'].forEach(iv=>{
    setVal('spds_freq_iv', iv);
    window._spDsFreqSave();
    assert.strictEqual(T()._spDsCfg().freq.interval, 24, '间隔 '+iv+' 不应保存');
    assert.strictEqual(T()._spDsCfg().freq.mode, '每日', '非法间隔不改变模式');
    assert.ok(TOASTS[TOASTS.length-1].msg.includes('24–168'), '拒绝非法间隔并提示范围');
  });
  pick('spds_freq_mode', '每周');
  setVal('spds_freq_iv', '168');
  window._spDsFreqSave();
  assert.strictEqual(T()._spDsCfg().freq.mode, '每周');
  assert.strictEqual(T()._spDsCfg().freq.interval, 168);
  pick('spds_err_mode', '跳过');
  window._spDsErrSave();
  assert.strictEqual(T()._spDsCfg().err.strategy, '跳过');
});

check('频率旧存档迁移：实时 / 每小时归并为每日，非法间隔恢复 24 小时', () => {
  const realtime={systems:{},mappings:[],freq:{mode:'实时',interval:6}};
  T().spDsNormalize(realtime);
  assert.strictEqual(realtime.freq.mode,'每日','旧实时模式迁移为每日');
  assert.strictEqual(realtime.freq.interval,24,'不足一天的间隔恢复为 24 小时');
  const hourly={systems:{},mappings:[],freq:{mode:'每小时',interval:1}};
  T().spDsNormalize(hourly);
  assert.strictEqual(hourly.freq.mode,'每日','旧每小时模式迁移为每日');
  assert.strictEqual(hourly.freq.interval,24);
  const valid={systems:{},mappings:[],freq:{mode:'每周',interval:168}};
  T().spDsNormalize(valid);
  assert.strictEqual(valid.freq.mode,'每周','合法模式保留');
  assert.strictEqual(valid.freq.interval,168,'合法间隔保留');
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
  const systems = window.__SP_TEST__._spDsCfg().systems;
  assert.deepEqual(Array.from(window.__SP_TEST__.spDsSystemNames()), ['HIS', 'EMR', 'LIS'], '新增系统保留、已删除系统不回填');
  assert.strictEqual(systems.LIS.url, 'http://l/lis');
  assert.strictEqual(systems.LIS.method, 'POST');
  assert.strictEqual(systems.LIS.timeout, 45);
  assert.strictEqual(systems.LIS.token, 'tk-lis');
  assert.strictEqual(systems.LIS.on, true);
  assert.ok(!('PACS' in systems), '删除的 PACS 重新加载后仍不存在');
});

check('读取存档规范化：旧存档无 systems 时补默认三系统；自定义系统保留、无效名称剔除、映射来源回退', () => {
  const legacy = { mappings: [] };
  T().spDsNormalize(legacy);
  assert.deepEqual(Object.keys(legacy.systems), ['HIS', 'EMR', 'PACS']);
  ['HIS', 'EMR', 'PACS'].forEach(s => {
    assert.strictEqual(legacy.systems[s].url, '');
    assert.strictEqual(legacy.systems[s].method, 'GET');
    assert.strictEqual(legacy.systems[s].timeout, 30);
    assert.strictEqual(legacy.systems[s].token, '');
    assert.strictEqual(legacy.systems[s].on, false);
  });
  const custom = {
    systems: { LIS: { url: 'http://l/lis', method: 'POST', timeout: 45, token: 'tk', on: true }, 'BAD-NAME': { url: 'x' } },
    mappings: [{ source: 'BAD-NAME', srcField: 'PAT', dstField: 'name' }]
  };
  T().spDsNormalize(custom);
  assert.deepEqual(Object.keys(custom.systems), ['LIS'], '保留自定义系统，剔除不合法的系统名');
  assert.strictEqual(custom.systems.LIS.method, 'POST');
  assert.strictEqual(custom.systems.LIS.url, 'http://l/lis');
  assert.strictEqual(custom.mappings.length, 1);
  assert.strictEqual(custom.mappings[0].source, 'LIS', '无效来源回退到当前清单首个系统');
  const empty = { systems: {}, mappings: [{ source: 'HIS', srcField: 'PAT', dstField: 'name' }] };
  T().spDsNormalize(empty);
  assert.deepEqual(Object.keys(empty.systems), [], '空清单表示用户已删空，不回填默认三系统');
  assert.strictEqual(empty.mappings.length, 0, '无系统时无效来源的映射不保留');
});

check('删除全部系统后保持为空并可重新新增；无系统时禁止新增字段映射', () => {
  ['HIS', 'EMR', 'LIS'].forEach(s => window._spDsSystemDel(s));
  gotoDsTab();
  assert.strictEqual(T().spDsSystemNames().length, 0);
  let cfg = document.getElementById('spCfgBody').innerHTML;
  assert.ok(cfg.includes('尚未配置数据源接口'), '空清单显示空态');
  assert.ok(cfg.includes('无 · 启用 0 个'), '空清单头部不显示旧系统名');
  window._spDsMapAdd();
  assert.strictEqual(T()._spDsCfg().mappings.length, 0, '无系统时不能新增映射');
  assert.ok(TOASTS[TOASTS.length - 1].msg.includes('请先新增数据源系统'));
  const raw = JSON.parse(mem['jx.sp.meta.v1']);
  assert.deepEqual(Object.keys(raw.dsCfg.systems), [], '空清单已持久化');

  loadFile('specialty-portrait.js');
  gotoDsTab();
  assert.strictEqual(T().spDsSystemNames().length, 0, '重新加载后仍为空，默认三系统不回填');
  assert.ok(document.getElementById('spCfgBody').innerHTML.includes('尚未配置数据源接口'));

  window._spDsSystemAdd();
  setVal('spds_name_new', 'ris');
  setVal('spds_url_new', 'http://r/ris');
  setVal('spds_to_new', '999');
  window._spDsSystemsSave();
  assert.deepEqual(Array.from(T().spDsSystemNames()), ['RIS'], '删空后可重新新增首个系统');
  assert.strictEqual(T()._spDsCfg().systems.RIS.on, true);
  assert.strictEqual(T()._spDsCfg().systems.RIS.timeout, 30, '超出范围的超时按默认 30 处理');
  assert.deepEqual(Object.keys(JSON.parse(mem['jx.sp.meta.v1']).dsCfg.systems), ['RIS'], '新增结果覆盖空清单持久化');
});

console.log('\n' + count + ' ds-config checks passed (no browser launched)');
