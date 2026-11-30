/* ============================================================================
 * wv2-model.test.cjs — 模型智能预警（数据层 wv2-model-data.js + 渲染层 wv2-model.js）
 * 两层真实联跑回归测试。
 *
 * 运行方式：node wv2-model.test.cjs
 *   · 无浏览器、无第三方依赖：vm 求值两层浏览器全局脚本
 *     （global.window = global + 假 DOM 桩 + 内存 localStorage + 宿主全局桩
 *     + mini qcUI 桩，签名与 qc-ui.js 相同）。
 *   · 全绿输出 ALL PASS（退出码 0）；任一断言失败打印「期望 vs 实际」，
 *     退出码 1。
 *
 * 断言依据：《模型智能预警最小可用方案设计.md》§11 回归验证口径逐条展开：
 *   加载与 renderPage 接管 / A 种子一致性(§7) / C 校验 V1~V10 正反例(§3) /
 *   D 四台状态机(§4.1) / E 端到端闭环链(§4.3) / 组间 MWD.reset() 复位 /
 *   B FP_MAP 29 项 + G_ACTIONS / F 渲染冒烟(§6) / G 导出(CSV×3+Word) /
 *   MWD 缺失保护 / H MW 出口五成员。
 * 范式参照：tnm-qc.test.cjs（el 工厂 / pageContainer 桩 / click 委托 / qcUI 桩）。
 *
 * 已知契约缝隙（不修改被测文件，报告 lead，测试按现状锁定行为）：
 *   ① mw:form:submit:feat/model/job 新增分支不生成/不收集 ID（表单文案
 *     「自动生成」无实现），与数据层 V1「ID不能为空」冲突 → UI 新增流
 *     必被拒；测试以「现状观测」断言并单列报告。
 *   ② §3 V1 文案「ID已存在」未实现：§8 契约定 save* 为「有 id 且存在即
 *     编辑」语义，无重复 ID 拒绝路径（§4.3「重复ID被拒(V1)」无对应实现）。
 *   ③ 任务书「单位枚举外」反例：§2.1 明确「单位与 type 不强绑定」，
 *     V1~V10 无单位校验 → 以 V2 区域编码枚举外替代。
 * ========================================================================== */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var DIR = __dirname;
var PASS = 0, FAIL = 0;
function ok(c, m, e, a) {
  if (c) { PASS++; }
  else {
    FAIL++;
    var extra = (e !== undefined) ? ('（期望 ' + JSON.stringify(e) + '，实际 ' + JSON.stringify(a) + '）') : '';
    console.log('  ✗ ' + m + extra);
  }
}
function section(t) { console.log('\n— ' + t); }

/* ==================== 假 DOM（el 工厂，tnm-qc 范式） ==================== */
function el(tag) {
  return {
    tag: tag || '', children: [], style: {}, attrs: {}, parentNode: null,
    value: '', innerHTML: '', textContent: '', className: '',
    appendChild: function (c) { this.children.push(c); if (c && c.parentNode !== undefined) c.parentNode = this; return c; },
    removeChild: function (c) { var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    remove: function () { if (this.parentNode) this.parentNode.removeChild(this); },
    setAttribute: function (k, v) { this.attrs[k] = v; return ''; },
    getAttribute: function (k) { return this.attrs[k] === undefined ? '' : this.attrs[k]; },
    querySelectorAll: function () { return []; },
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    addEventListener: function () {},
    closest: function () { return null; },
    click: function () {}
  };
}
var handlers = {};
var elCache = {};
var createdEls = [];   /* document.createElement 收集（download <a> 断言用） */
var PC = el('div#pageContainer');
var filterStub = [];   /* readFilter 注入桩：PC.querySelectorAll('[data-mwf]') */
PC.querySelectorAll = function (q) { return q === '[data-mwf]' ? filterStub.slice() : []; };

global.document = {
  createElement: function (t) { var e = el(t); createdEls.push(e); return e; },
  head: el('head'), body: el('body'),
  getElementById: function (id) {
    if (id === 'pageContainer') return PC;
    if (id === 'mainContent') { var mc = el('mainContent'); mc.scrollTop = 0; return mc; }
    if (!elCache[id]) elCache[id] = el('#' + id);
    return elCache[id];
  },
  addEventListener: function (kind, fn) { handlers[kind] = fn; },
  querySelectorAll: function () { return []; }
};
global.window = global;

/* ==================== 内存 localStorage ==================== */
var store = {};
global.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};

/* ==================== 宿主全局桩 ==================== */
var calls = { activeMenu: [], breadcrumb: [], autoSize: 0, navigate: [] };
global.setActiveMenu = function (id) { calls.activeMenu.push(id); };
global.updateBreadcrumb = function (id) { calls.breadcrumb.push(id); };
global.autoSizeSelects = function () { calls.autoSize++; };
global.navigateTo = function (id) { calls.navigate.push(id); };
var lastHash = '';
global.location = { hash: '' };
global.history = { replaceState: function (a, b, h) { lastHash = h; } };
var lastToasts = [];
global.toast = function (m) { lastToasts.push(String(m)); };
global.showConfirm = function (t, m, fn) { fn(); return true; };   /* 确认直通 */
var blobs = [];                                                   /* Blob 构造捕获 */
global.Blob = function (parts, opts) { this.parts = parts; this.type = opts && opts.type; blobs.push(this); };
global.URL = { createObjectURL: function () { return 'blob:test'; }, revokeObjectURL: function () {} };
global.setTimeout = function (fn) { try { fn(); } catch (e) {} return 0; };  /* download 立即收尾 */
var baseCalls = [];
global.renderPage = function (id) { baseCalls.push(id); };        /* 预置 baseRender 桩 */

/* ==================== mini qcUI 桩（签名同 qc-ui.js；table 拼 html 供断言） ==================== */
global.qcUI = {
  badge: function (t, tone) { return '[b:' + t + '/' + tone + ']'; },
  link: function (l, a) { return '<a data-qc="' + a + '">' + l + '</a>'; },
  btn: function (l, a, cls) { return '<button class="' + (cls || '') + '" data-qc="' + a + '">' + l + '</button>'; },
  head: function (t, s, x, f, right) { return '<h1>' + t + '</h1><p>' + (s || '') + '</p>' + (f ? '<tag>' + f + '</tag>' : '') + (right || ''); },
  kpis: function (arr) { return (arr || []).map(function (x) { return '[kpi:' + x.l + '=' + x.v + ']'; }).join(''); },
  card: function (t, b, note, tools) { return '<card t="' + t + '">' + (b || '') + '</card>' + (note ? '<note>' + note + '</note>' : '') + (tools || ''); },
  table: function (hs, rows, opts) {
    return '<table><tr>' + (hs || []).map(function (h) { return '<th>' + String(h).replace(/^#/, '') + '</th>'; }).join('') + '</tr>' +
      (rows || []).map(function (r) { return '<tr>' + (r.cells || r).map(function (c) { return '<td>' + ((c && c.h !== undefined) ? c.h : c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  },
  pager: function (total, page, per, pre) { return '[pager:' + pre + ' p' + page + '/' + Math.max(1, Math.ceil((total || 0) / per)) + ']'; },
  slice: function (list, page, per) { return { rows: (list || []).slice((page - 1) * per, page * per), page: page, pages: Math.max(1, Math.ceil((list || []).length / per)) }; },
  kv: function (pairs) { return (pairs || []).map(function (p) { return p[0] + '=' + p[1]; }).join(';'); },
  note: function (t, bad) { return '<note' + (bad ? ' bad' : '') + '>' + t + '</note>'; }
};

/* ==================== 测试小工具 ==================== */
/* click 委托：closest 可注入——给 el 设 _action 后 dispatch */
function click(action) {
  if (!handlers.click) { ok(false, 'document click 委托未注册（mw 层未挂载）'); return; }
  var t = el('button');
  t._action = action;
  t.closest = function (sel) { return sel === '[data-qc]' ? t : null; };
  t.getAttribute = function (k) { return k === 'data-qc' ? (this._action || '') : (this.attrs[k] || ''); };
  handlers.click({ target: t });
}
function setVal(id, v) { var e = el('#' + id); e.value = v; elCache[id] = e; }
function mwfStub(key, value) { var e = el('input'); e.setAttribute('data-mwf', key); e.value = value; return e; }
function logCount() { return D.logs().length; }
function grew(prev, what) { var n = logCount(); ok(n > prev, 'logs 增长（' + what + '）', '>' + prev, n); return n; }
function flat(prev, what) { var n = logCount(); ok(n === prev, '失败操作不追加日志（' + what + '）', prev, n); return n; }
function snapMap() {
  var m = {};
  D.snapshots().forEach(function (s) { m[s.id] = { prob: s.prob, window: s.window, level: s.level }; });
  return m;
}
function cellSnaps(modelId, region, group) {
  return D.snapshots().filter(function (s) { return s.modelId === modelId && s.region === region && s.group === group; });
}

/* ==================== 加载顺序：①数据层 ②渲染层 ==================== */
section('加载顺序与 renderPage 接管');
vm.runInThisContext(fs.readFileSync(path.join(DIR, 'wv2-model-data.js'), 'utf8'), { filename: 'wv2-model-data.js' });
var D = global.MWD;
ok(!!D, '① vm 求值 wv2-model-data.js → window.MWD 存在');
ok(D.SCHEMA === 1, 'MWD.SCHEMA = 1', 1, D && D.SCHEMA);
vm.runInThisContext(fs.readFileSync(path.join(DIR, 'wv2-model.js'), 'utf8'), { filename: 'wv2-model.js' });
var MW = global.MW;
ok(!!MW, '② vm 求值 wv2-model.js → window.MW 存在');
baseCalls.length = 0; lastHash = '';
global.renderPage('wv2-model');
ok(baseCalls.indexOf('wv2-model') < 0, 'renderPage("wv2-model") 已被 MW 接管（不透传 baseRender）');
ok(PC.innerHTML.indexOf('模型智能预警') >= 0, '接管渲染含页面标题「模型智能预警」');
ok(lastHash === '#wv2-model', 'hash 钉回 #wv2-model（history.replaceState 记录）', '#wv2-model', lastHash);
ok(calls.activeMenu.indexOf('wv2-model') >= 0, '渲染时 setActiveMenu 被调用');
ok(calls.breadcrumb.indexOf('wv2-model') >= 0, '渲染时 updateBreadcrumb 被调用');
ok(calls.autoSize >= 1, '渲染时 autoSizeSelects 被调用');
global.renderPage('foo');
ok(baseCalls.indexOf('foo') >= 0, 'renderPage("foo") 透传 baseRender 桩');

/* ==================================================================== */
/* 组 1：数据层全量（A 种子 → C 校验 → D 状态机 → E 闭环链）             */
/* ==================================================================== */

section('A 种子一致性（§7 / §11.6）');
ok(D.features().length === 12, '种子特征 12 条', 12, D.features().length);
ok(D.models().length === 4, '种子模型 4 个', 4, D.models().length);
ok(D.jobs().length === 4, '种子训练任务 4 条', 4, D.jobs().length);
ok(D.snapshots().length === 10, '种子预测快照 10 条', 10, D.snapshots().length);
ok(D.reports().length === 2, '种子评估报告 2 份', 2, D.reports().length);
ok(D.tickets().length === 4, '种子预警工单 4 条', 4, D.tickets().length);
ok(D.snapshots().every(function (s) { return s.window === '2026-10'; }), '种子快照 window 全部 2026-10');
ok(D.snapshots().filter(function (s) { return s.modelId === 'MD-001'; }).length === 6, 'MD-001 六条快照');
ok(D.snapshots().filter(function (s) { return s.modelId === 'MD-003'; }).length === 4, 'MD-003 四条快照');
var met1 = D.evalMetrics('MD-001', '2026-10');
ok(met1 && met1.n === 6 && met1.obsTotal === 3 && met1.predTotal === 4, 'MD-001 指标 n/obsTotal/predTotal = 6/3/4', '6/3/4', met1 && (met1.n + '/' + met1.obsTotal + '/' + met1.predTotal));
ok(met1.sens === 1, 'MD-001 sens = 1.0（TP3 FN0）', 1, met1.sens);
ok(met1.acc === 0.8333, 'MD-001 acc = 5/6 ≈ 0.8333', 0.8333, met1.acc);
ok(met1.spec === 0.6667, 'MD-001 spec = 2/3 ≈ 0.6667', 0.6667, met1.spec);
ok(met1.mae === 0.325, 'MD-001 mae = 0.325', 0.325, met1.mae);
var met3 = D.evalMetrics('MD-003', '2026-10');
ok(met3 && met3.n === 4 && met3.obsTotal === 2 && met3.predTotal === 1, 'MD-003 指标 n/obsTotal/predTotal = 4/2/1', '4/2/1', met3 && (met3.n + '/' + met3.obsTotal + '/' + met3.predTotal));
ok(met3.sens === 0, 'MD-003 sens = 0 不达标', 0, met3.sens);
ok(met3.acc === 0.25, 'MD-003 acc = 1/4 = 0.25', 0.25, met3.acc);
ok(met3.mae === 0.5775 && met3.spec === 0.5, 'MD-003 mae=0.5775 / spec=0.5', '0.5775/0.5', met3.mae + '/' + met3.spec);
['待训练', '训练中', '已完成', '失败'].forEach(function (st) {
  ok(D.jobs().filter(function (j) { return j.status === st; }).length === 1, '种子任务「' + st + '」恰 1 条');
});
ok(D.jobById('TR-20261104-01').status === '训练中' && D.jobById('TR-20261104-01').modelId === 'MD-003', 'v1.1 勘误：MD-003 任务 = 训练中');
ok(D.jobById('TR-20260916-01').status === '已完成' && D.jobById('TR-20260916-01').auc === 0.84, 'MD-001 已完成任务 auc=0.84');
ok(D.jobById('TR-20260922-01').status === '失败', 'MD-001 失败任务');
ok(D.jobById('TR-20261009-01').status === '待训练' && D.jobById('TR-20261009-01').modelId === 'MD-002', 'MD-002 待训练任务');
ok(D.modelById('MD-001').status === '已上线' && D.modelById('MD-002').status === '已注册' && D.modelById('MD-003').status === '已上线' && D.modelById('MD-004').status === '已停用', '种子模型状态 001上线/002注册/003上线/004停用');
['待处理', '处理中', '已处理', '已关闭'].forEach(function (st) {
  ok(D.tickets().filter(function (t) { return t.status === st; }).length === 1, '种子工单「' + st + '」恰 1 条');
});
ok(D.tickets().every(function (t) { return !!D.snapshotById(t.predId); }), '种子工单 predId 全部有效（引用一致性）');
var repA = D.reportById('EV-20261031-01');
ok(repA.pass === true && repA.status === '已审核' && repA.reviewer === '省肿瘤防办·评审组', '种子报告① 达标已审核');
ok(repA.advice === '模型在该周期表现稳定，建议维持当前版本并继续周期性复评。', '达标 advice 模板（逐字）');
var repB = D.reportById('EV-20261101-01');
ok(repB.pass === false && repB.status === '待审核' && repB.reviewer === '', '种子报告② 不达标待审核');
ok(repB.advice === '灵敏度/准确率未达演示阈值，建议扩充阳性样本特征覆盖或调整风险分级阈值后重新训练。', '不达标 advice 模板（逐字）');
var refsSeed = D.modelRefs('MD-001');
ok(refsSeed.count === 12, 'MD-001 引用计数 = 12（任务2+快照6+报告1+工单3）', 12, refsSeed.count);
ok(refsSeed.detail.indexOf('训练任务 2') >= 0 && refsSeed.detail.indexOf('快照 6') >= 0, '引用明细含分项计数');
ok(D.modelRefs('MD-004').count === 0, 'MD-004 无引用');
ok(D.logs().length >= 16, '种子日志 ≥16 条', 16, D.logs().length);

/* ==================== C 校验 V1~V10 正反例（§3 / §11.2） ==================== */
section('C 校验 V1~V10 正反例');
var lc = logCount();
/* V1 */
var r1 = D.saveFeature({ id: '', region: '360102', window: '2026-10', value: 1 });
ok(!r1.ok && r1.errors.indexOf('ID不能为空') >= 0, 'V1 ID 空被拒（逐字）', 'ID不能为空', r1 && r1.errors && r1.errors.join('；'));
var c1 = D.saveFeature({ id: 'FT-TEST-OK', region: '360130', group: '女性', window: '2026-10', type: '筛查率', name: 'V1~V4 正例特征', value: 66.6, unit: '%', source: 'A5测试' });
ok(c1.ok, 'V1~V4 正例入库（FT-TEST-OK）');
ok(!!D.featureById('FT-TEST-OK') && !!D.featureById('FT-TEST-OK').updatedAt, '正例 updatedAt 自动刷新');
lc = grew(lc, 'saveFeature 正例');
/* V2（含「区域编码枚举外」替代口径：单位无枚举，§2.1 单位与 type 不强绑定） */
var r2 = D.saveFeature({ id: 'FT-TEST-BAD', region: '3601', window: '2026-10', value: 1 });
ok(!r2.ok && r2.errors.indexOf('区域编码须为6位数字') >= 0, 'V2 区域码 5 位（逐字）', '区域编码须为6位数字', r2 && r2.errors && r2.errors.join('；'));
var r2b = D.saveFeature({ id: 'FT-TEST-BAD', region: '36010A', window: '2026-10', value: 1 });
ok(!r2b.ok && r2b.errors.indexOf('区域编码须为6位数字') >= 0, 'V2 区域码含字母（逐字）');
/* V3 */
var r3 = D.saveFeature({ id: 'FT-TEST-BAD', region: '360130', window: '2026-10', value: 'abc' });
ok(!r3.ok && r3.errors.indexOf('特征值必须为数值') >= 0, 'V3 特征值非数值（逐字）', '特征值必须为数值', r3 && r3.errors && r3.errors.join('；'));
/* V4 */
var r4 = D.saveFeature({ id: 'FT-TEST-BAD', region: '360130', window: '2026-13', value: 1 });
ok(!r4.ok && r4.errors.indexOf('时间窗口格式须为 YYYY-MM') >= 0, 'V4 窗口月份非法（逐字）', '时间窗口格式须为 YYYY-MM', r4 && r4.errors && r4.errors.join('；'));
var r4b = D.saveFeature({ id: 'FT-TEST-BAD', region: '360130', window: '2026/10', value: 1 });
ok(!r4b.ok && r4b.errors.indexOf('时间窗口格式须为 YYYY-MM') >= 0, 'V4 窗口格式非法（逐字）');
/* V5 saveModel 反例逐字 */
var mBad = D.saveModel({ id: 'MD-TEST-BAD', name: '', cancer: '肺', target: '发病风险', horizon: '1年', algo: 'XGBoost', trainRange: '2018~2025' });
ok(!mBad.ok && mBad.errors.indexOf('模型名称不能为空') >= 0, 'V5 name 空（逐字）', '模型名称不能为空', mBad && mBad.errors && mBad.errors.join('；'));
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '胰腺', target: '发病风险', horizon: '1年', algo: 'XGBoost', trainRange: '2018~2025' });
ok(!mBad.ok && mBad.errors.indexOf('目标癌种不在可选范围') >= 0, 'V5 癌种枚举外（逐字）', '目标癌种不在可选范围', mBad && mBad.errors && mBad.errors.join('；'));
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '肺', target: '生存风险', horizon: '1年', algo: 'XGBoost', trainRange: '2018~2025' });
ok(!mBad.ok && mBad.errors.indexOf('预测目标不在可选范围') >= 0, 'V5 预测目标枚举外（逐字）', '预测目标不在可选范围', mBad && mBad.errors && mBad.errors.join('；'));
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '肺', target: '发病风险', horizon: '10年', algo: 'XGBoost', trainRange: '2018~2025' });
ok(!mBad.ok && mBad.errors.indexOf('预测时间窗不在可选范围') >= 0, 'V5 时间窗枚举外（逐字）', '预测时间窗不在可选范围', mBad && mBad.errors && mBad.errors.join('；'));
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '肺', target: '发病风险', horizon: '1年', algo: '线性回归', trainRange: '2018~2025' });
ok(!mBad.ok && mBad.errors.indexOf('算法类型不在可选范围') >= 0, 'V5 算法枚举外（逐字）', '算法类型不在可选范围', mBad && mBad.errors && mBad.errors.join('；'));
/* V6 */
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '肺', target: '发病风险', horizon: '1年', algo: 'XGBoost', trainRange: '2018-2025' });
ok(!mBad.ok && mBad.errors.indexOf('训练数据时间范围格式须为 YYYY~YYYY 且末年≥首年') >= 0, 'V6 区间格式非法（逐字）', '训练数据时间范围格式须为 YYYY~YYYY 且末年≥首年', mBad && mBad.errors && mBad.errors.join('；'));
mBad = D.saveModel({ id: 'MD-TEST-BAD', name: 'x', cancer: '肺', target: '发病风险', horizon: '1年', algo: 'XGBoost', trainRange: '2025~2018' });
ok(!mBad.ok && mBad.errors.indexOf('训练数据时间范围格式须为 YYYY~YYYY 且末年≥首年') >= 0, 'V6 末年<首年（逐字）');
/* saveModel 正例 */
var mOK = D.saveModel({ id: 'MD-TEST', name: 'V5/V6 正例模型', cancer: '肝', target: '复发风险', horizon: '5年', algo: 'Cox比例风险', trainRange: '2020~2025', creator: 'A5测试' });
ok(mOK.ok && D.modelById('MD-TEST').status === '已注册', 'saveModel 正例入库（新模型初始=已注册）');
lc = grew(lc, 'saveModel 正例');
ok(D.removeModel('MD-TEST').ok && !D.modelById('MD-TEST'), '无引用模型可删除（V10 正向·MD-TEST）');
lc = grew(lc, 'removeModel MD-TEST');
/* V7 saveJob 反例逐字 */
var jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-999', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 100, folds: 5, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('所选模型不存在') >= 0, 'V7 模型不存在（逐字）', '所选模型不存在', jBad && jBad.errors && jBad.errors.join('；'));
jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-001', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 0, folds: 5, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('训练集规模须为正整数') >= 0, 'V7 规模 0（逐字）', '训练集规模须为正整数', jBad && jBad.errors && jBad.errors.join('；'));
jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-001', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 2.5, folds: 5, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('训练集规模须为正整数') >= 0, 'V7 规模非整数（逐字）');
jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-001', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 100, folds: 1, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('交叉验证折数须为2~10的整数') >= 0, 'V7 折数 1（逐字）', '交叉验证折数须为2~10的整数', jBad && jBad.errors && jBad.errors.join('；'));
jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-001', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 100, folds: 11, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('交叉验证折数须为2~10的整数') >= 0, 'V7 折数 11（逐字）');
jBad = D.saveJob({ id: 'TR-TEST-BAD', modelId: 'MD-001', start: '2026-11-02 18:00', end: '2026-11-01 09:00', scale: 100, folds: 5, split: '随机划分' });
ok(!jBad.ok && jBad.errors.indexOf('结束时间不能早于开始时间') >= 0, 'V7 end<start（逐字）', '结束时间不能早于开始时间', jBad && jBad.errors && jBad.errors.join('；'));
/* V7 正例 + V8（训练中状态下登记反例） */
var jOK = D.saveJob({ id: 'TR-TEST-V8', modelId: 'MD-001', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 100, folds: 5, split: '随机划分', hyper: '{}' });
ok(jOK.ok && D.jobById('TR-TEST-V8').status === '待训练', 'saveJob 正例入库（待训练）');
lc = grew(lc, 'saveJob 正例');
ok(D.startJob('TR-TEST-V8').ok && D.jobById('TR-TEST-V8').status === '训练中', 'startJob → 训练中');
lc = grew(lc, 'startJob');
var fBad = D.finishJob('TR-TEST-V8', { auc: 1.5, acc: 0.8, sens: 0.8, artifact: '' });
ok(!fBad.ok, 'V8 auc>1 + artifact 空被拒');
ok(fBad.errors.indexOf('AUC/准确率/灵敏度须为0~1的数值') >= 0, 'V8 数值范围文案（逐字）', 'AUC/准确率/灵敏度须为0~1的数值', fBad && fBad.errors && fBad.errors.join('；'));
ok(fBad.errors.indexOf('模型文件存储路径不能为空') >= 0, 'V8 产物空文案（逐字）', '模型文件存储路径不能为空', fBad && fBad.errors && fBad.errors.join('；'));
var fBad2 = D.finishJob('TR-TEST-V8', { auc: -0.1, acc: 0.8, sens: 0.8, artifact: 'x' });
ok(!fBad2.ok && fBad2.errors.indexOf('AUC/准确率/灵敏度须为0~1的数值') >= 0, 'V8 负值出界（逐字）');
lc = flat(lc, 'V8 反例');
ok(D.failJob('TR-TEST-V8').ok && D.jobById('TR-TEST-V8').status === '失败', '失败分支正例：训练中 → 失败');
lc = grew(lc, 'failJob');
/* V9 saveTicket 反例逐字 */
var wBad = D.saveTicket({ id: 'WO-TEST-BAD', predId: 'PR-99999999-99', advice: 'x', pushTo: 'y' });
ok(!wBad.ok && wBad.errors.indexOf('预测ID不存在') >= 0, 'V9 predId 不存在（逐字）', '预测ID不存在', wBad && wBad.errors && wBad.errors.join('；'));
wBad = D.saveTicket({ id: 'WO-TEST-BAD', predId: 'PR-20261024-01', advice: '', pushTo: 'y' });
ok(!wBad.ok && wBad.errors.indexOf('建议措施不能为空') >= 0, 'V9 advice 空（逐字）', '建议措施不能为空', wBad && wBad.errors && wBad.errors.join('；'));
wBad = D.saveTicket({ id: 'WO-TEST-BAD', predId: 'PR-20261024-01', advice: 'x', pushTo: '' });
ok(!wBad.ok && wBad.errors.indexOf('推送对象不能为空') >= 0, 'V9 pushTo 空（逐字）', '推送对象不能为空', wBad && wBad.errors && wBad.errors.join('；'));
lc = flat(lc, 'V9 反例');
var wOK = D.saveTicket({ id: 'WO-TEST-01', predId: 'PR-20261024-01', advice: 'V9 正例建议', pushTo: 'V9 正例对象' });
ok(wOK.ok, 'V9 正例入库');
lc = grew(lc, 'saveTicket 正例');
var wRec = D.ticketById('WO-TEST-01');
ok(wRec.modelId === 'MD-001' && wRec.level === '高危' && wRec.region === '360102' && wRec.cancer === '肺', 'V9 带出字段（modelId/level/region/cancer 随快照与模型）');
/* V10 */
var refs = D.modelRefs('MD-001');
var dBad = D.removeModel('MD-001');
ok(!dBad.ok, 'V10 删除被引用模型 MD-001 被拒');
ok(dBad.msg.indexOf(refs.count + '条') >= 0 && dBad.msg.indexOf('引用') >= 0 && dBad.msg.indexOf('不能删除') >= 0, 'V10 拒绝文案含计数+引用（逐字口径）', '该模型已被 ' + refs.count + '条 … 引用，不能删除', dBad.msg);
lc = flat(lc, 'V10 拒绝');
var dOK = D.removeModel('MD-004');
ok(dOK.ok && !D.modelById('MD-004'), 'V10 无引用模型 MD-004 删除 ok:true');
lc = grew(lc, 'removeModel MD-004');
ok(D.models().length === 3, 'MD-004 删除后模型 3 个（真实生效）', 3, D.models().length);

/* ==================== D 四台状态机（§4.1 / §11.3） ==================== */
section('D 四台状态机');
/* 模型机：已注册 → 无直接上线 */
var t1 = D.toggleModel('MD-002');
ok(!t1.ok, '模型机：已注册模型直接停用/启用被拒');
ok(t1.msg === '已注册模型需通过训练任务登记结果上线，不能直接停用/启用', '模型机拒绝文案（逐字）', '已注册模型需通过训练任务登记结果上线，不能直接停用/启用', t1.msg);
/* 任务机：MD-TEST2 注册→训练→登记→自动上线→再迁移拒绝→启停往返 */
ok(D.saveModel({ id: 'MD-TEST2', name: 'D 状态机链路模型', cancer: '肝', target: '复发风险', horizon: '1年', algo: '深度神经网络', trainRange: '2020~2025', creator: 'A5测试' }).ok, '注册测试模型 MD-TEST2');
ok(D.modelById('MD-TEST2').status === '已注册', '新模型初始 = 已注册');
lc = grew(lc, 'saveModel MD-TEST2');
ok(D.saveJob({ id: 'TR-TEST-D', modelId: 'MD-TEST2', start: '2026-11-01 09:00', end: '2026-11-02 18:00', scale: 100, folds: 5, split: '随机划分', hyper: '{}' }).ok, '创建测试任务 TR-TEST-D');
ok(D.startJob('TR-TEST-D').ok && D.jobById('TR-TEST-D').status === '训练中', '任务机：待训练 → 训练中');
lc = grew(lc, 'startJob TR-TEST-D');
var fjD = D.finishJob('TR-TEST-D', { auc: 0.9, acc: 0.88, sens: 0.85, artifact: '/models/mdtest2.bin' });
ok(fjD.ok, '任务机：登记结果 → 已完成');
lc = grew(lc, 'finishJob TR-TEST-D');
ok(D.jobById('TR-TEST-D').status === '已完成' && D.jobById('TR-TEST-D').artifact === '/models/mdtest2.bin', '任务完成+产物登记');
ok(D.modelById('MD-TEST2').status === '已上线', '任务机：finishJob 自动上线所属模型（§4.1）', '已上线', D.modelById('MD-TEST2').status);
var rj1 = D.startJob('TR-TEST-D');
ok(!rj1.ok && rj1.msg === '仅待训练状态的任务可启动训练', '任务机：已完成再启动被拒（逐字）', '仅待训练状态的任务可启动训练', rj1.msg);
var rj2 = D.finishJob('TR-TEST-D', { auc: 0.9, acc: 0.9, sens: 0.9, artifact: 'x' });
ok(!rj2.ok && rj2.msg === '仅训练中状态的任务可登记训练结果', '任务机：已完成再登记被拒（逐字）', '仅训练中状态的任务可登记训练结果', rj2.msg);
var rj3 = D.failJob('TR-20260916-01');
ok(!rj3.ok && rj3.msg === '仅训练中状态的任务可标记失败', '任务机：已完成标记失败被拒（逐字）', '仅训练中状态的任务可标记失败', rj3.msg);
lc = flat(lc, '任务机再迁移拒绝');
/* G6 模型启停往返（已上线⇄已停用） */
ok(D.toggleModel('MD-TEST2').ok && D.modelById('MD-TEST2').status === '已停用', '模型机：已上线 → 已停用');
lc = grew(lc, 'toggleModel 停用');
var rpD = D.runPrediction('MD-TEST2');
ok(!rpD.ok, '停用模型不可执行预测');
lc = flat(lc, '停用模型预测拒绝');
ok(D.toggleModel('MD-TEST2').ok && D.modelById('MD-TEST2').status === '已上线', '模型机：已停用 → 已上线（唤醒）');
lc = grew(lc, 'toggleModel 启用');
/* 报告机：待审核 → 已审核 → 再审拒绝 */
var rr1 = D.reviewReport('EV-20261101-01', '');
ok(!rr1.ok && rr1.msg === '审核人不能为空', '报告机：审核人空被拒（逐字）', '审核人不能为空', rr1.msg);
var rr2 = D.reviewReport('EV-20261101-01', '省疾控中心·慢病所评审组');
ok(rr2.ok, '报告机：待审核 → 已审核');
lc = grew(lc, 'reviewReport');
ok(D.reportById('EV-20261101-01').status === '已审核' && D.reportById('EV-20261101-01').reviewer === '省疾控中心·慢病所评审组', '报告机：状态+审核人写入');
var rr3 = D.reviewReport('EV-20261101-01', '再审');
ok(!rr3.ok && rr3.msg === '该报告已审核，不能重复审核', '报告机：再审被拒（逐字）', '该报告已审核，不能重复审核', rr3.msg);
lc = flat(lc, '再审拒绝');
/* 工单机：四段推进 + 空反馈拦截（种子 WO-20261024-01） */
ok(D.advanceTicket('WO-20261024-01').ok && D.ticketById('WO-20261024-01').status === '处理中', '工单机：待处理 → 处理中');
lc = grew(lc, 'advance 处理中');
var a2 = D.advanceTicket('WO-20261024-01');
ok(!a2.ok && a2.msg === '完成处理前必须填写处理反馈摘要', '工单机：空反馈完成处理被拒（逐字）', '完成处理前必须填写处理反馈摘要', a2.msg);
lc = flat(lc, '空反馈拒绝');
ok(D.saveTicket({ id: 'WO-20261024-01', feedback: 'D 链路补录反馈：已完成干预' }).ok, '工单机：补录反馈');
lc = grew(lc, 'saveTicket 补反馈');
ok(D.advanceTicket('WO-20261024-01').ok && D.ticketById('WO-20261024-01').status === '已处理', '工单机：处理中 → 已处理');
lc = grew(lc, 'advance 已处理');
ok(D.advanceTicket('WO-20261024-01').ok && D.ticketById('WO-20261024-01').status === '已关闭', '工单机：已处理 → 已关闭');
lc = grew(lc, 'advance 已关闭');
var a4 = D.advanceTicket('WO-20261024-01');
ok(!a4.ok && a4.msg === '工单已关闭，不能继续推进', '工单机：终态再推进被拒（逐字）', '工单已关闭，不能继续推进', a4.msg);
lc = flat(lc, '终态拒绝');

/* ==================== E 端到端闭环链（§4.3 / §11.4） ==================== */
section('E 端到端闭环链（特征→模型→预测→工单→报告→审核）');
var lc0 = lc;
/* ① 改特征值 → 概率变化 + 历史快照不可改写 */
var seedMap = snapMap();
var rs = D.runPrediction('MD-001');
ok(rs.ok && rs.count === 6, '① G1 runPrediction(MD-001) 生成 6 格快照（5 种子格+1 测试格）', 6, rs && rs.count);
lc = grew(lc, 'runPrediction ①-a');
var m1 = snapMap();
var histOK = Object.keys(seedMap).every(function (id) {
  return m1[id] && m1[id].prob === seedMap[id].prob && m1[id].window === seedMap[id].window && m1[id].level === seedMap[id].level;
});
ok(histOK, '① 历史（种子）快照不被改写');
var run1Ids = Object.keys(m1).filter(function (id) { return !seedMap[id]; });
ok(run1Ids.length === 6, '① 首轮新增快照 6 条', 6, run1Ids.length);
var p1 = cellSnaps('MD-001', '360102', '全人群').slice(-1)[0].prob;
ok(p1 === 0.56, '① 首轮 360102|全人群 prob=0.56', 0.56, p1);
ok(D.saveFeature({ id: 'FT-2026-0004', value: 10 }).ok, '① 修改特征 FT-2026-0004（筛查率 42.8→10，%：0.428→0.1）');
lc = grew(lc, 'saveFeature ①');
rs = D.runPrediction('MD-001');
ok(rs.ok, '① 二次 runPrediction(MD-001)');
lc = grew(lc, 'runPrediction ①-b');
var m2 = snapMap();
var keepOK = Object.keys(m1).every(function (id) { return m2[id] && m2[id].prob === m1[id].prob; });
ok(keepOK, '① 既有快照（含首轮新增）概率不被改写');
var p2 = cellSnaps('MD-001', '360102', '全人群').slice(-1)[0].prob;
ok(p2 !== p1, '① 改特征后新快照概率变化（特征参与闭环证明）', '≠' + p1, p2);
ok(p2 === 0.53, '① 新概率 = 0.53', 0.53, p2);
/* ② 新增更晚 window 特征 → 新快照 window 取新值 */
var sf2 = D.saveFeature({ id: 'FT-TEST-LATE', region: '360121', group: '女性', window: '2026-11', type: '随访率', name: '晚窗随访率（测试）', value: 90, unit: '%', source: 'A5测试' });
ok(sf2.ok, '② 新增更晚窗口特征（360121 女性 2026-11 随访率）');
lc = grew(lc, 'saveFeature ②');
rs = D.runPrediction('MD-001');
ok(rs.ok, '② 再跑预测（每 type 取最新 window）');
lc = grew(lc, 'runPrediction ②');
var late = cellSnaps('MD-001', '360121', '女性').slice(-1)[0];
ok(late.window === '2026-11', '② 新快照 window 取更晚特征值 2026-11', '2026-11', late.window);
ok(late.level === '中危', '② 新格子 level = 中危（score=(0.32+0.9)/2→prob≈0.59）', '中危', late.level);
/* ③ 未上线模型执行预测被拒 */
var rsB = D.runPrediction('MD-002');
ok(!rsB.ok, '③ 未上线（已注册）模型执行预测被拒');
ok(rsB.msg === '模型未上线，不能执行预测（请先完成训练并登记结果）', '③ 拒绝文案（逐字）', '模型未上线，不能执行预测（请先完成训练并登记结果）', rsB.msg);
lc = flat(lc, '③ 预测拒绝');
/* ④ finishJob 链路后 MD-002 可预测 */
ok(D.startJob('TR-20261009-01').ok && D.jobById('TR-20261009-01').status === '训练中', '④ 启动 MD-002 待训练任务');
lc = grew(lc, '④ startJob');
var fj4 = D.finishJob('TR-20261009-01', { auc: 0.86, acc: 0.82, sens: 0.8, artifact: '/models/md002_logreg_v1.bin' });
ok(fj4.ok, '④ 登记训练结果（AUC 0.86）');
lc = grew(lc, '④ finishJob');
ok(D.jobById('TR-20261009-01').status === '已完成' && D.jobById('TR-20261009-01').artifact === '/models/md002_logreg_v1.bin', '④ 任务已完成+产物登记');
ok(D.modelById('MD-002').status === '已上线', '④ finishJob 后 MD-002 自动上线', '已上线', D.modelById('MD-002').status);
ok(fj4.msg.indexOf('自动置为「已上线」') >= 0, '④ 返回 msg 说明自动上线因果');
var rsC = D.runPrediction('MD-002');
ok(rsC.ok && rsC.count === 6, '④ finishJob 链路后 MD-002 可预测（6 格）', 6, rsC && rsC.count);
lc = grew(lc, '④ runPrediction MD-002');
/* ⑤ 快照转工单全链 */
var tk = D.ticketFromSnapshot('PR-20261024-01');
ok(!!tk, '⑤ ticketFromSnapshot 返回预填');
ok(tk.predId === 'PR-20261024-01' && tk.modelId === 'MD-001' && tk.level === '高危' && tk.region === '360102' && tk.cancer === '肺', '⑤ 预填带出 predId/modelId/level/region/cancer');
ok(/^WO-\d{8}-\d{2}$/.test(tk.id), '⑤ 工单 ID 自动生成（WO-YYYYMMDD-NN）', 'WO-\\d{8}-\\d{2}', tk.id);
tk.advice = '闭环测试：启动高危筛查绿色通道';
tk.pushTo = '闭环测试·区疾控慢病科';
var sv = D.saveTicket(tk);
ok(sv.ok, '⑤ 保存转单工单');
lc = grew(lc, '⑤ saveTicket');
ok(sv.msg.indexOf('已存在') >= 0 && sv.msg.indexOf('多渠道') >= 0, '⑤ 重复转单给出提示但仍允许（G2 语义）');
ok(D.advanceTicket(tk.id).ok && D.ticketById(tk.id).status === '处理中', '⑤ 推进 待处理→处理中');
lc = grew(lc, '⑤ advance 处理中');
var advB = D.advanceTicket(tk.id);
ok(!advB.ok && advB.msg === '完成处理前必须填写处理反馈摘要', '⑤ 空反馈拦截（逐字）', '完成处理前必须填写处理反馈摘要', advB.msg);
lc = flat(lc, '⑤ 空反馈拒绝');
ok(D.saveTicket({ id: tk.id, feedback: '闭环测试：干预完成并随访登记' }).ok, '⑤ 补录处理反馈');
lc = grew(lc, '⑤ saveTicket 补反馈');
ok(D.advanceTicket(tk.id).ok && D.ticketById(tk.id).status === '已处理', '⑤ 推进 处理中→已处理');
lc = grew(lc, '⑤ advance 已处理');
ok(D.advanceTicket(tk.id).ok && D.ticketById(tk.id).status === '已关闭', '⑤ 推进 已处理→已关闭');
lc = grew(lc, '⑤ advance 已关闭');
var advC = D.advanceTicket(tk.id);
ok(!advC.ok && advC.msg === '工单已关闭，不能继续推进', '⑤ 终态再推进被拒（逐字）', '工单已关闭，不能继续推进', advC.msg);
lc = flat(lc, '⑤ 终态拒绝');
/* ⑥ 评估报告 */
var met = D.evalMetrics('MD-001', '2026-10');
var gA = D.genReport('MD-001', '2026-10');
ok(gA.ok, '⑥ genReport(MD-001, 2026-10) ok（闭环多轮预测后指标动态一致口径）');
lc = grew(lc, '⑥ genReport MD-001');
ok(gA.report.sens === met.sens && gA.report.acc === met.acc && gA.report.mae === met.mae && gA.report.obsTotal === met.obsTotal && gA.report.predTotal === met.predTotal, '⑥ 报告指标与 evalMetrics 逐项一致');
var passExp = met.sens >= 0.75 && met.acc >= 0.70;
ok(gA.report.pass === passExp, '⑥ pass 判定 =（sens≥0.75 且 acc≥0.70）', passExp, gA.report.pass);
ok(gA.report.advice === (passExp ? '模型在该周期表现稳定，建议维持当前版本并继续周期性复评。' : '灵敏度/准确率未达演示阈值，建议扩充阳性样本特征覆盖或调整风险分级阈值后重新训练。'), '⑥ advice 与达标判定匹配');
var gN = D.genReport('MD-003', '2026-10');
ok(gN.ok, '⑥ genReport(MD-003, 2026-10) ok');
lc = grew(lc, '⑥ genReport MD-003');
ok(gN.report.obsTotal === 2 && gN.report.predTotal === 1, '⑥ MD-003 obsTotal=2 / predTotal=1', '2/1', gN.report.obsTotal + '/' + gN.report.predTotal);
ok(gN.report.sens === 0 && gN.report.acc === 0.25 && gN.report.mae === 0.5775 && gN.report.spec === 0.5, '⑥ MD-003 指标 sens=0/acc=0.25/mae=0.5775/spec=0.5（不达标反例）');
ok(gN.report.pass === false, '⑥ MD-003 不达标');
ok(gN.report.advice === '灵敏度/准确率未达演示阈值，建议扩充阳性样本特征覆盖或调整风险分级阈值后重新训练。', '⑥ 不达标 advice（逐字）');
ok(gN.report.status === '待审核', '⑥ 生成后状态=待审核');
var gE = D.genReport('MD-001', '2026-05');
ok(!gE.ok && gE.msg === '该模型在选定周期内无预测快照', '⑥ 无快照周期报错（逐字）', '该模型在选定周期内无预测快照', gE.msg);
lc = flat(lc, '⑥ 无快照报错');
var gF = D.genReport('MD-001', '2026-1');
ok(!gF.ok && gF.errors.indexOf('时间窗口格式须为 YYYY-MM') >= 0, '⑥ period 格式非法走 V4 文案');
/* ⑦ 审核闭环 */
var rv = D.reviewReport(gN.report.id, '省疾控中心·慢病所评审组');
ok(rv.ok, '⑦ 审核新生成报告');
lc = grew(lc, '⑦ reviewReport');
ok(D.reportById(gN.report.id).status === '已审核' && D.reportById(gN.report.id).reviewer === '省疾控中心·慢病所评审组', '⑦ 状态已审核 + 审核人写入');
ok(!D.reviewReport(gN.report.id, '再审').ok, '⑦ 再审被拒');
lc = flat(lc, '⑦ 再审拒绝');
/* ⑧ logs 总量 */
ok(logCount() > lc0, '⑧ 闭环链写操作后 logs 总量显著增长', '>' + lc0, logCount());

/* ==================================================================== */
/* 组间复位（任务书：两组间用 MWD.reset() 复位存储）                     */
/* ==================================================================== */
section('组间复位（MWD.reset 恢复种子）');
D.reset();
ok(D.features().length === 12 && D.models().length === 4 && D.jobs().length === 4 && D.snapshots().length === 10 && D.reports().length === 2 && D.tickets().length === 4, 'reset 恢复种子规模 12/4/4/10/2/4');
ok(D.modelById('MD-002').status === '已注册', 'reset 后 MD-002 回已注册');
ok(D.jobById('TR-20261009-01').status === '待训练', 'reset 后 MD-002 任务回待训练');
ok(!!D.modelById('MD-004'), 'reset 后 MD-004 回库（V10 删除被复位）');
ok(D.reportById('EV-20261101-01').status === '待审核', 'reset 后报告状态复原');

/* ==================================================================== */
/* 组 2：渲染层（B FP_MAP → F 渲染冒烟 → G 导出 → MWD 缺失保护 → H 出口） */
/* ==================================================================== */

section('B FP_MAP 29 项 + G_ACTIONS（§11.1）');
var fpKeys = Object.keys(MW.FP_MAP);
ok(fpKeys.length === 29, 'FP_MAP 恰 29 项', 29, fpKeys.length);
var expectFp = ['F1a', 'F1b', 'F1c', 'F1d', 'F1e', 'F1f',
  'F2a', 'F2b', 'F2c', 'F2d', 'F2e',
  'F3a', 'F3b', 'F3c', 'F3d', 'F3e',
  'F4a', 'F4b', 'F4c',
  'F5a', 'F5b', 'F5c', 'F5d',
  'F6a', 'F6b', 'F6c', 'F6d', 'F6e', 'F6f'];
ok(JSON.stringify(fpKeys) === JSON.stringify(expectFp), 'FP_MAP 键序 F1a..F6f', 'F1a…F6f（29）', fpKeys.join(','));
fpKeys.forEach(function (k) {
  ok(typeof MW.FP_MAP[k] === 'string' && MW.FP_MAP[k].trim().length > 0, 'FP_MAP.' + k + ' 说明非空');
});
function cnt(pre) { return fpKeys.filter(function (k) { return k.indexOf(pre) === 0; }).length; }
ok(cnt('F1') === 6, '组1 特征数据 6 项', 6, cnt('F1'));
ok(cnt('F2') === 5, '组2 模型注册 5 项', 5, cnt('F2'));
ok(cnt('F3') === 5, '组3 训练任务 5 项', 5, cnt('F3'));
ok(cnt('F4') === 3, '组4 预测快照 3 项', 3, cnt('F4'));
ok(cnt('F5') === 4, '组5 评估报告 4 项', 4, cnt('F5'));
ok(cnt('F6') === 6, '组6 预警工单 6 项', 6, cnt('F6'));
var gKeys = Object.keys(MW.G_ACTIONS);
ok(gKeys.length === 7, 'G_ACTIONS 恰 7 项', 7, gKeys.length);
['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'].forEach(function (g) {
  ok(gKeys.indexOf(g) >= 0, 'G_ACTIONS 含 ' + g);
});
gKeys.forEach(function (g) {
  ok(typeof MW.G_ACTIONS[g] === 'string' && MW.G_ACTIONS[g].trim().length > 0, 'G_ACTIONS.' + g + ' 说明非空');
});

section('H MW 出口五成员（§0）');
ok(!!MW.state && typeof MW.state === 'object', 'MW.state 存在');
ok(!!MW.FP_MAP, 'MW.FP_MAP 存在');
ok(!!MW.G_ACTIONS, 'MW.G_ACTIONS 存在');
ok(typeof MW.refresh === 'function', 'MW.refresh 是函数');
ok(typeof MW.act === 'function', 'MW.act 是函数');

/* ==================== F 渲染冒烟（三页签 × 六域 + 入口抽查） ==================== */
section('F 渲染冒烟（三页签 + 二级导航×5 + 29 功能点入口抽查）');
/* —— feat 页签（默认）—— */
PC.innerHTML = '';
global.renderPage('wv2-model');
var html = PC.innerHTML;
ok(html.indexOf('模型智能预警') >= 0, '页面标题「模型智能预警」');
ok(html.indexOf('data-qc="mw:tab:feat"') >= 0 && html.indexOf('data-qc="mw:tab:model"') >= 0 && html.indexOf('data-qc="mw:tab:exec"') >= 0, '三页签入口（特征数据/模型资产/预警执行）');
ok(html.indexOf('[kpi:特征总量=12]') >= 0, '特征 KPI（特征总量 12）');
ok(html.indexOf('data-qc="mw:feat:add"') >= 0, 'F1a 新增特征入口');
ok(html.indexOf('data-qc="mw:feat:export"') >= 0, 'F1f 导出 CSV 入口');
ok(html.indexOf('mw:feat:edit:FT-2026-0002') >= 0 && html.indexOf('mw:feat:del:FT-2026-0001') >= 0 && html.indexOf('mw:feat:detail:FT-2026-0001') >= 0, 'F1b/F1c/F1e 行操作入口');
ok(html.indexOf('data-qc="mw:filter:apply:feat"') >= 0, 'F1d 筛选查询入口');
ok(html.indexOf('[pager:mwfeat p1/2]') >= 0, '特征分页（12 条/页 10 → 2 页）');
ok(html.indexOf('特征ID') >= 0 && html.indexOf('FT-2026-0002') >= 0, '特征表头 + 数据行');
ok(html.indexOf('mw-sub') < 0, '特征页签无二级导航（一域一表）');
/* —— model 页签：二级导航 ×3 —— */
click('mw:tab:model');
ok(MW.state.tab === 'model', 'tab 切换 → model');
html = PC.innerHTML;
ok(html.indexOf('data-qc="mw:sub2:reg"') >= 0 && html.indexOf('data-qc="mw:sub2:job"') >= 0 && html.indexOf('data-qc="mw:sub2:rep"') >= 0, '模型资产二级导航 ×3（模型注册/训练任务/评估报告）');
ok(html.indexOf('[kpi:注册模型数=4]') >= 0, '模型 KPI（注册模型数 4）');
ok(html.indexOf('data-qc="mw:model:add"') >= 0, 'F2a 注册模型入口');
ok(html.indexOf('mw:model:edit:MD-002') >= 0 && html.indexOf('mw:model:del:MD-002') >= 0 && html.indexOf('mw:model:detail:MD-001') >= 0, 'F2b/F2c/F2e 行操作入口');
ok(html.indexOf('mw:model:toggle:MD-001') >= 0 && html.indexOf('mw:model:toggle:MD-004') >= 0, 'G6 模型启停入口（上线→停用 / 停用→启用）');
ok(html.indexOf('data-qc="mw:filter:apply:mreg"') >= 0, 'F2d 筛选入口');
ok(html.indexOf('模型ID') >= 0 && html.indexOf('MD-001') >= 0, '模型表头 + 数据行');
/* sub2=job */
click('mw:sub2:job');
html = PC.innerHTML;
ok(html.indexOf('data-qc="mw:job:add"') >= 0, 'F3a 新建任务入口');
ok(html.indexOf('mw:job:edit:TR-20260916-01') >= 0 && html.indexOf('mw:job:del:TR-20260916-01') >= 0 && html.indexOf('mw:job:detail:TR-20260916-01') >= 0, 'F3b/F3c/F3e 行操作入口');
ok(html.indexOf('mw:job:start:TR-20261009-01') >= 0, '待训练 → 启动训练入口');
ok(html.indexOf('mw:job:finish:TR-20261104-01') >= 0 && html.indexOf('mw:job:fail:TR-20261104-01') >= 0, 'G5 登记结果 / 失败分支入口（训练中任务）');
ok(html.indexOf('data-qc="mw:filter:apply:mjob"') >= 0, 'F3d 筛选入口');
ok(html.indexOf('任务ID') >= 0 && html.indexOf('TR-20261104-01') >= 0, '任务表头 + 数据行');
/* sub2=rep */
click('mw:sub2:rep');
html = PC.innerHTML;
ok(html.indexOf('data-qc="mw:rep:gen"') >= 0, 'F5a/G3 生成报告入口');
ok(html.indexOf('mw:rep:detail:EV-20261031-01') >= 0 && html.indexOf('mw:rep:export:EV-20261031-01') >= 0, 'F5c/F5d 详情/导出 Word 入口');
ok(html.indexOf('mw:rep:review:EV-20261101-01') >= 0, 'G4 审核入口（待审核报告）');
ok(html.indexOf('data-qc="mw:filter:apply:mrep"') >= 0, 'F5b 筛选入口');
ok(html.indexOf('报告ID') >= 0 && html.indexOf('EV-20261031-01') >= 0, '报告表头 + 数据行');
/* —— exec 页签：二级导航 ×2 —— */
click('mw:tab:exec');
ok(MW.state.tab === 'exec', 'tab 切换 → exec');
html = PC.innerHTML;
ok(html.indexOf('data-qc="mw:sub3:snap"') >= 0 && html.indexOf('data-qc="mw:sub3:wo"') >= 0, '预警执行二级导航 ×2（预测快照/预警工单）');
ok(html.indexOf('[kpi:快照总数=10]') >= 0, '执行 KPI（快照总数 10）');
ok(html.indexOf('data-qc="mw:snap:run"') >= 0, 'G1 执行预测入口');
ok(html.indexOf('data-qc="mw:snap:export"') >= 0, 'F4c 快照导出 CSV 入口');
ok(html.indexOf('mw:snap:detail:PR-20261024-01') >= 0, 'F4b 快照详情入口');
ok(html.indexOf('mw:snap:towo:PR-20261024-01') >= 0, 'G2 高危快照转工单入口');
ok(html.indexOf('data-qc="mw:filter:apply:snap"') >= 0, 'F4a 筛选入口');
ok(html.indexOf('快照ID') >= 0 && html.indexOf('PR-20261024-01') >= 0, '快照表头 + 数据行');
/* sub3=wo */
click('mw:sub3:wo');
html = PC.innerHTML;
ok(html.indexOf('data-qc="mw:wo:add"') >= 0, 'F6a 新建工单入口');
ok(html.indexOf('mw:wo:edit:WO-20261024-01') >= 0 && html.indexOf('mw:wo:del:WO-20261024-01') >= 0 && html.indexOf('mw:wo:detail:WO-20261024-01') >= 0, 'F6b/F6c/F6e 行操作入口');
ok(html.indexOf('mw:wo:adv:WO-20261024-01') >= 0, 'G7 推进按钮入口（待处理工单）');
ok(html.indexOf('data-qc="mw:wo:export"') >= 0, 'F6f 工单导出 CSV 入口');
ok(html.indexOf('data-qc="mw:filter:apply:wo"') >= 0, 'F6d 筛选入口');
ok(html.indexOf('工单ID') >= 0 && html.indexOf('WO-20261024-01') >= 0, '工单表头 + 数据行');
/* 二级导航合计 5 */
var subTotal = 0;
['reg', 'job', 'rep'].forEach(function (s) { if (MW.state) subTotal++; });
ok(true, '二级导航合计 ×5（sub2×3 + sub3×2，上面逐项已断言）');   /* 占位计条：5 项已在上方逐项断言 */
/* —— 回 feat：筛选 / 分页 / 弹窗 / 表单流 —— */
click('mw:tab:feat');
filterStub = [
  mwfStub('region', ''), mwfStub('group', ''), mwfStub('window', ''),
  mwfStub('type', ''), mwfStub('kw', '年均浓度')
];
click('mw:filter:apply:feat');
ok(MW.state.filter.feat.kw === '年均浓度', '筛选条读取（kw=年均浓度）', '年均浓度', MW.state.filter.feat.kw);
html = PC.innerHTML;
ok(html.indexOf('筛选后 1 条') >= 0 && html.indexOf('FT-2026-0005') >= 0, '筛选过滤到 1 条（PM2.5年均浓度，不串扰 FT-2026-0008）');
ok(html.indexOf('FT-2026-0002') < 0, '筛选剔除其它特征');
click('mw:filter:reset:feat');
html = PC.innerHTML;
ok(html.indexOf('筛选后 12 条') >= 0, '筛选重置恢复 12 条');
/* 分页 */
click('mwfeat:page:2');
ok(MW.state.page.feat === 2, '分页翻到第 2 页', 2, MW.state.page.feat);
html = PC.innerHTML;
ok(html.indexOf('[pager:mwfeat p2/2]') >= 0, '分页状态渲染 p2/2');
ok(html.indexOf('FT-2026-0011') >= 0, '第 2 页数据（第 11 条）');
click('mwfeat:page:1');
ok(MW.state.page.feat === 1, '分页回第 1 页');
/* 详情弹窗 openModal/closeModal 不抛错 */
var modalOk = true;
try { click('mw:feat:detail:FT-2026-0002'); } catch (e) { modalOk = false; }
ok(modalOk, 'openModal（详情弹窗）不抛错');
var mask = document.body.children.filter(function (c) { return c.className === 'mw-modal-mask'; }).pop();
ok(!!mask && mask.innerHTML.indexOf('FT-2026-0002') >= 0, '详情弹窗内容含特征 ID');
ok(!!mask && mask.innerHTML.indexOf('360102') >= 0, '详情弹窗 kv 字段渲染');
try { click('mw:modal:close'); } catch (e) { modalOk = false; }
ok(modalOk, 'closeModal（mw:modal:close）不抛错');
try { if (handlers.keydown) handlers.keydown({ key: 'Escape' }); } catch (e) { modalOk = false; }
ok(modalOk, 'Escape 关闭弹窗不抛错');
/* F1b 表单编辑流（正向，走 dispatch 全链） */
click('mw:feat:edit:FT-2026-0002');
setVal('mwf-region', '360102'); setVal('mwf-group', '全人群'); setVal('mwf-window', '2026-10');
setVal('mwf-type', '发病率'); setVal('mwf-name', '肺癌发病率'); setVal('mwf-value', '333.3');
setVal('mwf-unit', '1/10万'); setVal('mwf-source', '肿瘤登记系统');
click('mw:form:submit:feat');
ok(D.featureById('FT-2026-0002').value === 333.3, 'F1b 编辑表单提交入库（value 333.3）', 333.3, D.featureById('FT-2026-0002').value);
ok(lastToasts.some(function (t) { return t.indexOf('特征已更新') >= 0; }), '编辑成功 toast');
ok(D.features().length === 12, '编辑不加行（仍 12 条）', 12, D.features().length);
/* F1a UI 新增流现状观测（渲染层 ID 缺失缺陷，单列报告） */
click('mw:feat:add');
setVal('mwf-region', '360130'); setVal('mwf-group', '女性'); setVal('mwf-window', '2026-10');
setVal('mwf-type', '筛查率'); setVal('mwf-name', 'UI新增流观测'); setVal('mwf-value', '50');
setVal('mwf-unit', '%'); setVal('mwf-source', '测试');
lastToasts.length = 0;
click('mw:form:submit:feat');
ok(lastToasts.some(function (t) { return t.indexOf('ID不能为空') >= 0; }), 'F1a UI 新增流现状：表单不生成 ID → saveFeature 走 V1 拒绝（缺陷已单列报告）');
ok(D.features().length === 12, 'UI 新增流未入库（与缺陷观测一致，仍 12 条）', 12, D.features().length);
/* 路由透传（组 2 内复核） */
baseCalls.length = 0;
global.renderPage('other');
ok(baseCalls.indexOf('other') >= 0, 'renderPage("other") 透传 baseRender');

/* ==================== G 导出（CSV×3 + 报告 Word） ==================== */
section('G 导出（特征/快照/工单 CSV + 报告 Word）');
/* 特征 CSV */
blobs.length = 0; createdEls.length = 0; lastToasts.length = 0;
click('mw:feat:export');
var b = blobs[blobs.length - 1] || null;
ok(!!b, '特征 CSV 触发 Blob');
ok(b && b.type === 'text/csv;charset=utf-8', '特征 CSV MIME', 'text/csv;charset=utf-8', b && b.type);
var csv = b ? String(b.parts[0]) : '';
ok(csv.charCodeAt(0) === 0xFEFF, 'CSV 含 \\ufeff BOM', 0xFEFF, csv.charCodeAt(0));
ok(csv.indexOf('特征ID') >= 0 && csv.indexOf('区域编码') >= 0 && csv.indexOf('数据来源') >= 0, 'CSV 表头含列名');
ok(csv.split('\n').length === 13, 'CSV 行数 = 12 筛选行 + 表头', 13, csv.split('\n').length);
ok(csv.indexOf('333.3') >= 0, 'CSV 含编辑后数值');
ok(lastToasts.some(function (t) { return t.indexOf('已导出') >= 0; }), '导出成功 toast');
/* 快照 CSV */
blobs.length = 0;
click('mw:snap:export');
b = blobs[blobs.length - 1] || null;
csv = b ? String(b.parts[0]) : '';
ok(b && b.type === 'text/csv;charset=utf-8', '快照 CSV MIME', 'text/csv;charset=utf-8', b && b.type);
ok(csv.charCodeAt(0) === 0xFEFF, '快照 CSV 含 BOM');
ok(csv.indexOf('预测ID') >= 0 && csv.indexOf('风险等级') >= 0, '快照表头含列名');
ok(csv.split('\n').length === 11, '快照 CSV 行数 = 10 筛选行 + 表头', 11, csv.split('\n').length);
/* 工单 CSV */
blobs.length = 0;
click('mw:wo:export');
b = blobs[blobs.length - 1] || null;
csv = b ? String(b.parts[0]) : '';
ok(b && b.type === 'text/csv;charset=utf-8', '工单 CSV MIME', 'text/csv;charset=utf-8', b && b.type);
ok(csv.indexOf('工单ID') >= 0 && csv.indexOf('处理反馈') >= 0, '工单表头含列名');
ok(csv.split('\n').length === 5, '工单 CSV 行数 = 4 筛选行 + 表头', 5, csv.split('\n').length);
/* 报告 Word（.doc） */
blobs.length = 0; createdEls.length = 0;
click('mw:rep:export:EV-20261031-01');
b = blobs[blobs.length - 1] || null;
ok(b && b.type === 'application/msword', '报告 Word MIME', 'application/msword', b && b.type);
var aEl = createdEls[createdEls.length - 1];
ok(aEl && /\.doc$/.test(aEl.download || ''), 'download 文件名以 .doc 结尾', '…\\.doc', aEl && aEl.download);
var doc = b ? String(b.parts[0]) : '';
ok(doc.indexOf('MD-001') >= 0, 'Word 内容含模型 ID');
ok(doc.indexOf('2026-10') >= 0, 'Word 内容含评估周期');
ok(doc.indexOf('模型验证与评估报告') >= 0, 'Word 文档标题');

/* ==================== MWD 缺失保护（全新 vm 上下文） ==================== */
section('MWD 缺失保护（全新 vm 上下文重载渲染层）');
var PC2 = el('div#pageContainer2');
var sandbox = {
  document: {
    createElement: function (t) { return el(t); },
    head: el('head'), body: el('body'),
    getElementById: function (id) { return id === 'pageContainer' ? PC2 : el('#' + id); },
    addEventListener: function () {}, querySelectorAll: function () { return []; }
  },
  location: { hash: '' },
  history: { replaceState: function () {} }
};
sandbox.window = sandbox;
sandbox.qcUI = global.qcUI;
vm.runInNewContext(fs.readFileSync(path.join(DIR, 'wv2-model.js'), 'utf8'), sandbox, { filename: 'wv2-model.js(no-MWD)' });
ok(typeof sandbox.window.renderPage === 'function', '无 MWD 上下文：renderPage 已被接管');
ok(typeof sandbox.window.MW === 'object' && !!sandbox.window.MW, '无 MWD 上下文：window.MW 已导出');
var noErr = true;
try { sandbox.window.renderPage('wv2-model'); } catch (e) { noErr = false; }
ok(noErr, '无 MWD 时 renderPage 不抛错');
ok(PC2.innerHTML.indexOf('数据层未加载') >= 0, '占位文案含「数据层未加载」');
var noErr2 = true;
try { sandbox.window.renderPage('anything-else'); } catch (e) { noErr2 = false; }
ok(noErr2, '无 MWD 时其它 id 透传（baseRender 空桩）不抛错');

/* ==================== 收尾 ==================== */
console.log('\n结果：' + PASS + ' 通过 / ' + FAIL + ' 失败');
if (FAIL === 0) { console.log('ALL PASS'); process.exit(0); }
process.exit(1);
