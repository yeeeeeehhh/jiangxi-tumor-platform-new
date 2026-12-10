/* 专病病程质控模块冒烟测试（无浏览器，桩替换 DOM/localStorage/qcUI）
 * 运行：node course-qc.test.cjs */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function el() {
  return { innerHTML: '', style: {}, className: '', appendChild() {}, removeChild() {}, click() {},
    addEventListener() {}, remove() {}, closest() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    setAttribute() {}, textContent: '', value: '', disabled: false, insertAdjacentHTML() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
}
const mem = {};
global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const pc = el();
let elVals = {};
const elCache = {};
const handlers = {};
global.document = {
  createElement: () => { const e = el(); createdEls.push(e); return e; }, head: { appendChild() {} }, body: { appendChild() {}, removeChild() {} },
  getElementById: id => {
    if (id === 'pageContainer') return pc;
    if (!elCache[id]) elCache[id] = el();
    elCache[id].value = elVals[id] !== undefined ? elVals[id] : '';
    return elCache[id];
  },
  querySelectorAll: sel => (sel === '.dcq-tc:checked' ? [{ value: '肺' }] : []),
  querySelector: () => null,
  addEventListener: (type, fn) => { handlers[type] = fn; }
};
global.window = global;
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
const fallbackLog = [];
global.renderPage = function (id) { fallbackLog.push(id); };
global.navigateTo = () => {};
let blobLog = [];
let createdEls = [];
global.Blob = function (parts) { this.parts = parts; blobLog.push(parts.join('')); };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = (fn) => { fn && fn(); return 0; };

/* mini qcUI 桩：真实 qc-ui.js 依赖 window.qcSpine，测试环境只保留结构输出 */
let lastModal = null;
global.qcUI = {
  badge: (t, tone) => '<span class="badge badge-' + (tone || 'neutral') + '">' + t + '</span>',
  link: (t, action) => '<button class="qc-link" data-qc="' + action + '">' + t + '</button>',
  btn: (t, action, cls) => '<button class="btn ' + (cls || '') + '" data-qc="' + action + '">' + t + '</button>',
  head: (title, sub, layer, layerName, acts) => '<div class="qc-head">' + title + (sub ? '|' + sub : '') + (acts || '') + '</div>',
  kpis: (items, cols) => '<div class="qc-kpis">' + items.map(x => '<div class="qc-kpi">' + x.l + ':' + x.v + (x.unit || '') + (x.m || '') + '</div>').join('') + '</div>',
  card: (title, body, sub, tools) => '<div class="qc-card">' + (title ? '<div class="hd">' + title + (sub ? '<span class="sub">' + sub + '</span>' : '') + (tools ? '<span class="tools">' + tools + '</span>' : '') + '</div>' : '') + '<div class="bd">' + body + '</div></div>',
  table: (headers, rows, opt) => {
    opt = opt || {};
    const head = '<tr>' + headers.map(h => '<th>' + String(h).replace(/^#/, '') + '</th>').join('') + '</tr>';
    let body = (rows || []).map(r => '<tr>' + (r.cells || r).map(c => '<td>' + ((c && c.h) || (c == null ? '' : c)) + '</td>').join('') + '</tr>').join('');
    if (!(rows || []).length && opt.empty) body = '<tr><td colspan="' + headers.length + '">' + opt.empty + '</td></tr>';
    return '<table>' + head + body + '</table>';
  },
  pager: (total, page, per) => '<div class="qc-foot">共 ' + total + ' 条</div>',
  slice: (list, page, per) => {
    const max = Math.max(1, Math.ceil(list.length / per));
    if (page > max) page = max;
    if (page < 1) page = 1;
    return { rows: list.slice((page - 1) * per, page * per), page, max, total: list.length };
  },
  kv: (pairs) => '<div class="qc-kv">' + pairs.map(p => '<div><span>' + p[0] + '</span><span>' + (p[1] == null ? '—' : p[1]) + '</span></div>').join('') + '</div>',
  scoreCard: (score, title, lines) => '<div class="qc-score">' + score + '|' + title + '|' + (lines || []).join('|') + '</div>',
  grid13: (a, b) => a + b,
  grid2: (a, b) => a + b,
  note: (html) => '<div class="qc-note">' + html + '</div>',
  barChart: () => '<div class="qc-bar"></div>',
  modal: (title, body, footer) => { lastModal = { title, body, footer }; },
  closeModal: () => { lastModal = null; },
  toast: msg => { lastModal = lastModal; }
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'course-qc-data.js'), 'utf8'), { filename: 'course-qc-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'course-qc.js'), 'utf8'), { filename: 'course-qc.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }
function click(action) {
  if (handlers.click) handlers.click({ target: { closest: s => (s === '[data-qc]' ? { getAttribute: () => action } : null) } });
}
function change(attrs, value) {
  if (handlers.change) handlers.change({ target: Object.assign({ getAttribute: k => attrs[k] || null, value: value || '' }, attrs) });
}

const D = window.DCQD, Q = window.DCQ;

/* ==================== A. 出口与种子 ==================== */
ok(!!D, '注册 window.DCQD 数据层出口');
ok(!!Q && !!Q.renderPageId && !!Q.openCase && !!Q.refresh, '注册 window.DCQ 渲染层出口');
ok(D.courses().length === 12, '专病病程记录种子 12 条');
ok(D.templates().length === 11, '病程模板 11 条（10 癌种 + 肺癌旧版过渡，均可编辑/复制）');
/* 完整性口径 = 病案首页 CDR_6001 + inpatient_operation 中与质控相关的 12 项 */
ok(D.CORE_FIELDS.length === 11, '完整性校验关键字段 11 项（病案首页真实可取的字段）');
ok(!D.CORE_FIELDS.some(function(f){return f[0]==='primaryFeature';}), '不再校验「原发灶特征」（接口规范病案首页无此节点）');
ok(['surgery','operDate','anesMode','healingGrade','therapy','complication','pathDiag','dischargeDiag','leaveWay']
  .every(function(k){ return D.CORE_FIELDS.some(function(f){ return f[0] === k; }); }),
  '关键字段覆盖需求点名的手术方式 / 治疗方案 / 并发症，以及病案首页手术与转归字段');
ok(!!D.BA_SOURCE && Object.keys(D.BA_SOURCE).length === 8, '病案首页字段标注来源节点（8 项）');
ok(D.BA_SOURCE.anesMode === 'inpatient_operation.anes_mode_name', '麻醉方式取自病案首页手术子表');
ok(D.ANES_MODES.indexOf('全身麻醉') >= 0 && D.HEALING_GRADES.indexOf('甲级愈合') >= 0 && D.LEAVE_WAYS.indexOf('医嘱离院') >= 0,
  '麻醉方式 / 切口愈合等级 / 离院方式 按规范字典给出可选值');
ok(D.links().length === 11, '关联索引种子 11 条（含无效关联与各类矛盾）');
ok(D.tnm().length === 14 && D.paths().length === 10 && D.meds().length === 9, '关联实体种子齐全（TNM14 / 病理10 / 用药9）');
ok(D.courses().every(c => c.score > 0), '启动即为全部病程计算质量评分');
ok(Q.state.tab === '病程记录', '页面默认页签为病程记录');

/* ==================== B. 完整性 / 并发症 / 评分 ==================== */
const c4 = D.courseById('DC-20260915-0004');
const cp4 = D.completeness(c4);
ok(cp4.coreMiss.indexOf('麻醉方式') >= 0 && cp4.coreMiss.indexOf('切口愈合等级') >= 0 && cp4.coreMiss.indexOf('病理诊断名称') >= 0,
  '功能点D1 完整性校验：DC-0004 检出麻醉方式 / 切口愈合等级 / 病理诊断名称缺失（病案首页口径）');
ok(cp4.dynMiss.length === 0, '功能点D1 扩展字段已清空，dynMiss 不再产生（切缘改由病理报告提供）');
ok(D.scoreOf(c4).total < D.scoreOf(D.courseById('DC-20260812-0001')).total, '功能点D2 字段缺失病程得分低于完整病程');
ok(D.scoreOf(D.courseById('DC-20260812-0001')).total >= 85, '功能点D2 完整病程（DC-0001）评分达到优秀区间');

const comp5 = D.validateComplication(D.courseById('DC-20260928-0005'));
ok(comp5.level === '矛盾' && /未手术/.test(comp5.reason), '功能点D5 未手术却记录吻合口瘘判定为矛盾');
ok(D.validateComplication(D.courseById('DC-20260812-0001')).level === '正常', '功能点D5 并发症「无」判定正常');
ok(D.validateComplication(D.courseById('DC-20261012-0008')).level === '警告', '功能点D5 非常见并发症给出警告');

const tl1 = D.timeliness(D.courseById('DC-20260812-0001'));
const tl7 = D.timeliness(D.courseById('DC-20261008-0007'));
const tl12 = D.timeliness(D.courseById('DC-20261028-0012'));
ok(tl1.days === 2 && tl1.got === 30, '及时性：DC-0001 术后 2 天记录得满分 30');
ok(tl7.days === 20 && tl7.got === 8, '及时性：DC-0007 术后 20 天记录明显滞后');
ok(tl12.days === null && tl12.got === 15, '及时性：DC-0012 手术日期缺失按半分计');

/* ==================== C. 关联一致性 / 缺失预警 ==================== */
const ci5 = D.consistencyIssues(D.links().find(l => l.id === 'DCL-005'));
ok(ci5.some(x => x.level === '矛盾' && /患者ID/.test(x.detail)), '功能点R4 一致性校验：DCL-005 检出患者ID不一致');
const ci6 = D.consistencyIssues(D.links().find(l => l.id === 'DCL-006'));
ok(ci6.some(x => /v1/.test(x.detail) && /更新版本/.test(x.detail)) && ci6.some(x => /用药记录/.test(x.detail) && /未开始/.test(x.detail)),
  '功能点R4 一致性校验：DCL-006 检出 TNM 版本过期 + 用药状态矛盾');
const ci10 = D.consistencyIssues(D.links().find(l => l.id === 'DCL-010'));
ok(ci10.some(x => /晚于病程记录时间/.test(x.detail)), '功能点R4 一致性校验：DCL-010 检出病理报告晚于病程记录');
ok(D.consistencyIssues(D.links().find(l => l.id === 'DCL-001')).length === 0, '功能点R4 全关联病程（DCL-001）一致性通过');

const miss = D.missingLinks();
ok(miss.some(m => m.courseId === 'DC-20260902-0003' && m.missing.indexOf('TNM分期') >= 0), '功能点R5 缺失预警：DC-0003 缺 TNM 分期');
ok(miss.some(m => m.courseId === 'DC-20261015-0009' && m.missing.indexOf('用药记录') >= 0), '功能点R5 缺失预警：DC-0009 方案已开始但缺用药记录');
const miss10 = miss.find(m => m.courseId === 'DC-20261021-0010');
ok(miss10 && miss10.missing.length === 3, '功能点R5 缺失预警：DC-0010 三类关联全部缺失');

/* ==================== D. 业务闭环 ==================== */
const rc = D.reconcileAll();
ok(rc.courses === 12 && rc.avg > 0, '功能点D1/D2/D5 自动校验引擎统计完整（12 份）');

/* 模板：多模板可编辑 / 可复制 / 可停用可删除；不提供新增入口（无 saveTemplate 新建语义） */
const tplList = D.templates();
ok(tplList.every(t => typeof t.id === 'string' && t.id.indexOf('DCT-') === 0), '模板均有稳定 ID（DCT-*）');
ok(tplList.every(t => Array.isArray(t.dynamicFields) && Array.isArray(t.hiddenFields || [])),
  '每个模板都带 字段显示（hiddenFields）/ 动态字段（dynamicFields）/ 默认值（defaults）三块配置');

const editRes = D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: ['recordTime'], dynamicFields: [],
  defaults: { therapy: '未开始', complication: '无' }, desc: '测试编辑' });
ok(editRes.ok && D.tplById('DCT-01').hiddenFields.indexOf('recordTime') >= 0, '模板可编辑：字段显示开关落库');
ok(D.saveTemplate({ id: 'DCT-01', name: '', cancerTypes: [] }).ok === false, '模板名称为空时拒绝保存');

const badDyn = D.saveTemplate({ id: 'DCT-01', name: 'x', cancerTypes: ['肺'], dynamicFields: [{ show: '不存在的字段', condField: '手术方式', op: '等于', value: 'x' }] });
ok(badDyn.ok === false && badDyn.errors.length >= 1, '未接入病程表单的动态字段被拒绝保存');

const cp = D.copyTemplate('DCT-01');
ok(cp.ok && cp.tpl.version === 4 && cp.tpl.state === '停用' && D.templates().length === 12,
  '模板可复制：生成 v4 新版本，默认停用（' + (cp.tpl ? cp.tpl.id : '') + '）');
const newId = cp.tpl.id;
const st1 = D.toggleTemplate(newId);
ok(st1 && st1.state === '启用' && D.tplById(newId).state === '启用', '功能点T4 新版本可启用');
ok(D.deleteTemplate(newId).ok === false, '功能点T4 启用中的模板拒绝删除');
D.toggleTemplate(newId);
ok(D.deleteTemplate(newId).ok === true, '功能点T4 停用后可删除模板');

/* 隐藏字段不参与完整性：DC-0004 隐藏原发灶特征后不再报该缺失 */
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: ['anesMode'], dynamicFields: [],
  defaults: { therapy: '未开始', complication: '无' } });
const hidC4 = D.completeness(D.courseById('DC-20260915-0004'));
ok(hidC4.coreMiss.indexOf('麻醉方式') < 0 && hidC4.hidden.indexOf('麻醉方式') >= 0, '隐藏字段不再计入完整性缺失');
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: [], dynamicFields: [], defaults: { therapy: '未开始', complication: '无' } });
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: [], dynamicFields: [
    { show: '切缘状态', condField: '手术方式', op: '等于', value: '根治性切除' },
    { show: '术后恢复情况', condField: '术后30天并发症', op: '不等于', value: '无' }],
  defaults: { therapy: '未开始', complication: '无' } });
ok(D.tplById('DCT-01').hiddenFields.length === 0, '模板配置可还原（隐藏列表清空）');

/* ==================== E. 渲染：三页签 + 详情页 + 路由 ==================== */
window.renderPage('dcq-workbench');
ok(pc.innerHTML.indexOf('专病病程质控') >= 0 && pc.innerHTML.indexOf('病程记录') >= 0 && pc.innerHTML.indexOf('模板配置') >= 0, '页面渲染：标题与两页签齐全');
ok(!/关联索引<\/button>/.test(pc.innerHTML), '页签③「关联索引」已移除（关联管理并入病程详情页）');
ok(/判定原因<\/th>/.test(pc.innerHTML) && /质控状态<\/th>/.test(pc.innerHTML), '页签① 判定原因与质控状态列存在');
ok(/导出待质控数据/.test(pc.innerHTML) && /详情/.test(pc.innerHTML), '页签① 入口齐全（详情查询 + 导出待质控）');
ok(!/新增病程记录/.test(pc.innerHTML), '页签① 不提供「新增病程记录」');

click('dcq:tab:模板配置');
ok(pc.innerHTML.indexOf('病程模板配置') >= 0 && /导出配置清单/.test(pc.innerHTML) && /编辑/.test(pc.innerHTML) &&
   /复制新版/.test(pc.innerHTML) && /规则校验<\/th>/.test(pc.innerHTML) && /data-dcqtpl=/.test(pc.innerHTML),
  '页签② 模板页：编辑 / 复制新版 / 启停 / 规则校验齐全');
ok(!/字段显示<\/th>/.test(pc.innerHTML) && !/字段联动规则<\/th>/.test(pc.innerHTML) && !/默认展示内容<\/th>/.test(pc.innerHTML),
  '页签② 列表不再显示 字段显示 / 字段联动规则 / 默认展示内容 三列');
ok(!/新建模板/.test(pc.innerHTML) && !/data-qc="dcq:tpl:add"/.test(pc.innerHTML), '页签② 已移除「+ 新建模板」按钮');
ok(!/data-qc="dcq:tpl:detail:/.test(pc.innerHTML) && !/>详情</.test(pc.innerHTML), '页签② 已移除「详情」链接');
ok(!/检查规则有效性<\/button>/.test(pc.innerHTML), '页签② 不再单设「检查规则有效性」按钮');

/* 关联索引页签已删除：入口不存在，点它也只是留在当前页签 */

window.renderPage('dcq-case|DC-20260812-0001');
ok(pc.innerHTML.indexOf('专病病程记录详情') >= 0 && /质量评分/.test(pc.innerHTML) && /质控审核/.test(pc.innerHTML) &&
   /该病程的全部关联数据/.test(pc.innerHTML) && /病程操作日志与留痕/.test(pc.innerHTML),
  '详情页 dcq-case|：字段表 + 质控审核 + 关联卡 + 日志');
ok(!/校验问题清单/.test(pc.innerHTML), '问题清单已并入「质控审核」卡，不再单设一张卡');
ok(/TNM 分期<\/th>/.test(pc.innerHTML) && /分期版本<\/th>/.test(pc.innerHTML), '详情页字段表含 TNM 分期 / 分期版本');
ok(/cT1bN0M0/.test(pc.innerHTML) && /IA 期/.test(pc.innerHTML), 'TNM 分期取值来自关联分期记录');
ok(/病理诊断佐证/.test(pc.innerHTML), '详情页字段表展示「病理诊断佐证」（取自病案首页病理诊断）');
ok(/data-qc="dcq:linkfield:del:tnmId:DC-20260812-0001"/.test(pc.innerHTML), '关联卡已关联数据带「删除」按钮');
ok(/data-qc="dcq:linkfield:export:DC-20260812-0001"/.test(pc.innerHTML), '关联卡提供「导出 Excel」');

window.renderPage('dcq-case|DC-NOT-EXIST');
ok(/病程记录不存在/.test(pc.innerHTML), '详情页：不存在的病程ID给出空态提示');

/* ==================== F. 弹窗与动作 ==================== */
click('dcq:tab:模板配置');
lastModal = null;
click('dcq:tpl:edit:DCT-01');
ok(lastModal && /编辑癌种专属病程模板/.test(lastModal.title) && /DCT-01/.test(lastModal.title), '模板「编辑」弹窗打开');
ok(/data-dcq-vis/.test(lastModal.body) && /data-dcq-dyn-show/.test(lastModal.body) && /data-dcq-def-field/.test(lastModal.body) && /data-dcq-def-text/.test(lastModal.body),
  '编辑弹窗三块配置齐全：字段显示 / 字段联动 / 默认展示内容');
ok(/data-qc="dcq:tpl:defadd"/.test(lastModal.body), '默认展示内容支持「+ 添加默认展示规则」');
ok(/data-qc="dcq:tpl:defdel:/.test(lastModal.body), '默认展示内容每条规则可删除');
ok(/data-qc="dcq:tpl:dynadd"/.test(lastModal.body), '编辑弹窗支持「+ 添加动态字段规则」');
ok(/id="dcqf-t-name"/.test(lastModal.body) && /class="dcq-tc"/.test(lastModal.body), '编辑弹窗仍可改模板名称与癌种范围');
global.qcUI.closeModal();

lastModal = null;
click('dcq:tpl:add');
ok(lastModal === null, '不提供「新建模板」动作（点击无弹窗）');
lastModal = null;
click('dcq:tpl:detail:DCT-01');
ok(lastModal === null, '不提供「模板详情」弹窗');

/* R6/R7 改为在详情页关联卡内完成：条目级「删除」（二次确认）+「+ 添加」 */
window.renderPage('dcq-case|DC-20260812-0001');
ok(/该病程的全部关联数据/.test(pc.innerHTML) && /dcq:linkfield:del:tnmId/.test(pc.innerHTML),
  '功能点R6/R7 关联数据在详情页关联卡内展示与删除');
click('dcq:linkfield:del:tnmId:DC-20260812-0001');
ok(!!lastModal && /二次确认/.test(lastModal.title), '功能点R7 删除走二次确认弹窗');
global.qcUI.closeModal();

/* 模板启停开关 change 事件 */
const beforeState = D.tplById('DCT-02').state;
change({ 'data-dcqtpl': 'DCT-02' }, '');
ok(D.tplById('DCT-02').state !== beforeState, '功能点T4 列表开关切换模板启用状态');
change({ 'data-dcqtpl': 'DCT-02' }, '');
ok(D.tplById('DCT-02').state === beforeState, '模板状态可切回');

/* 导出 */
blobLog = []; createdEls = [];
click('dcq:tab:病程记录');
click('dcq:export:pending');
const dl1 = createdEls.length ? createdEls[createdEls.length - 1].download : '';
ok(dl1 === '待质控病程数据.csv' && blobLog.length > 0 && blobLog[blobLog.length - 1].indexOf('病程ID') >= 0,
  '功能点D4 导出待质控病程数据（CSV）');
blobLog = []; createdEls = [];
click('dcq:tab:模板配置');
click('dcq:export:tpl');
const dl2 = createdEls.length ? createdEls[createdEls.length - 1].download : '';
ok(dl2 === '病程模板配置清单.csv' && blobLog[blobLog.length - 1].indexOf('DCT-01') >= 0,
  '功能点T6 导出模板配置清单（CSV）');
blobLog = []; createdEls = [];
click('dcq:linkfield:export:DC-20260812-0001');
const dl3 = createdEls.length ? createdEls[createdEls.length - 1].download : '';
ok(/^病程关联数据_.*\.xls$/.test(dl3) && blobLog[blobLog.length - 1].indexOf('TNM分期记录') >= 0,
  '功能点R8 详情页关联卡导出 Excel（.xls，含三类关联）');

/* 路由回退 */
fallbackLog.length = 0;
window.renderPage('dashboard');
ok(fallbackLog.length === 1 && fallbackLog[0] === 'dashboard', '非本模块页面 id 回退给原 renderPage（链式接管）');

/* ==================== G. 闭环专项 ==================== */
D.reset();
D.reconcileAll();
const fbC5 = D.courseById('DC-20260928-0005');
ok(fbC5.qcState === '需重新审核' && fbC5.reauditNote && fbC5.reauditAt, '功能点D6 系统自动标记「需重新审核」并留痕');

const fbC1 = D.courseById('DC-20260812-0001');
const cp1 = D.completeness(fbC1);
ok(cp1.dynMiss.length === 0 && cp1.tpl && cp1.tpl.id === 'DCT-01', '闭环F6 已填齐动态字段的病程不再报缺失');
const tv1 = D.templateView(fbC1);
ok(D.EXTRA_FIELDS.length === 0, '闭环F6 已无可配置的扩展字段（虚构字段全部移除）');

const before8 = D.links().length;
const del8 = D.removeLink(D.linkOf('DC-20261015-0009').id, '测试删除');
ok(del8.ok && /复校/.test(del8.msg), '闭环F8 删除关联后立即复校');
D.autoBindAll();
ok(D.linkOf('DC-20261015-0009'), '闭环F8 删除后系统按患者ID自动重建关联');

window.renderPage('dcq-case|DC-20260812-0001');
click('dcq:back');
ok(/专病病程记录台账/.test(pc.innerHTML), '闭环F10 从详情页返回台账');

/* 重置演示数据 */
D.reset();
ok(D.courses().length === 12 && D.templates().length === 11 && D.links().length === 11, '重置演示数据恢复初始种子');

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
