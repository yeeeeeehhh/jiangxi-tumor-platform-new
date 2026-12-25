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
let lastToast = '';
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
  toast: msg => { lastToast = String(msg); }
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
ok(D.courses().every(c => !Object.prototype.hasOwnProperty.call(c, 'score')), '质量评分已整体移除：病程不再保存 score 字段');
ok(Q.state.tab === '病程记录', '默认视图为病程记录（原页签①，现侧栏下级菜单 dcq-course）');

/* ==================== B. 完整性 / 并发症 / 及时性 ==================== */
const c4 = D.courseById('DC-20260915-0004');
const cp4 = D.completeness(c4);
ok(cp4.coreMiss.indexOf('麻醉方式') >= 0 && cp4.coreMiss.indexOf('切口愈合等级') >= 0 && cp4.coreMiss.indexOf('病理诊断名称') >= 0,
  '功能点D1 完整性校验：DC-0004 检出麻醉方式 / 切口愈合等级 / 病理诊断名称缺失（病案首页口径）');
ok(cp4.dynMiss.length === 0, '功能点D1 扩展字段已清空，dynMiss 不再产生（切缘改由病理报告提供）');
ok(typeof D.scoreOf === 'undefined' && typeof D.refreshScores === 'undefined', '功能点D2 质量评分已取消：数据层不再提供评分函数');

const comp5 = D.validateComplication(D.courseById('DC-20260928-0005'));
ok(comp5.level === '矛盾' && /未手术/.test(comp5.reason), '功能点D5 未手术却记录吻合口瘘判定为矛盾');
ok(D.validateComplication(D.courseById('DC-20260812-0001')).level === '正常', '功能点D5 并发症「无」判定正常');
ok(D.validateComplication(D.courseById('DC-20261012-0008')).level === '警告', '功能点D5 非常见并发症给出警告');

const tl1 = D.timeliness(D.courseById('DC-20260812-0001'));
const tl7 = D.timeliness(D.courseById('DC-20261008-0007'));
const tl12 = D.timeliness(D.courseById('DC-20261028-0012'));
ok(tl1.days === 2 && tl1.note === '' && tl1.got === undefined, '及时性：DC-0001 术后 2 天记录，7 天内通过（不计分）');
ok(tl7.days === 20 && /超过 7 天/.test(tl7.note) && tl7.got === undefined, '及时性：DC-0007 术后 20 天记录提示超时（不计分）');
ok(tl12.days === null && /无法判断/.test(tl12.note) && tl12.got === undefined, '及时性：DC-0012 手术日期缺失提示无法判断 7 天窗口（不计分）');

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
ok(rc.courses === 12 && rc.issues > 0 && !('avg' in rc), '功能点D1/D5 自动校验引擎统计完整（12 份，不再聚合评分）');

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

/* ==================== E. 渲染：两个下级菜单 + 详情页 + 路由 ==================== */
window.renderPage('dcq-course');
ok(pc.innerHTML.indexOf('专病病程质控') >= 0 && ['病程ID', '患者ID', '患者姓名', '癌种', '业务日期', '缺失项', '质控状态', '操作'].every(h => pc.innerHTML.indexOf('>' + h + '</th>') >= 0) &&
   /<th>病程ID<\/th><th>患者ID<\/th><th>患者姓名<\/th>/.test(pc.innerHTML) && !/>质量评分<\/th>/.test(pc.innerHTML),
  '下级菜单 dcq-course：台账为 8 列（7 个字段列 + 操作列），患者ID 排在患者姓名前，不再有质量评分列');
ok(/导出待质控数据/.test(pc.innerHTML) && /导出关联清单/.test(pc.innerHTML) && !/导出关联缺失清单/.test(pc.innerHTML) && !/dcq:export:missing/.test(pc.innerHTML) &&
   /字段完整性<\/label>/.test(pc.innerHTML) && !/风险提示<\/label>/.test(pc.innerHTML) && !/data-dcqf="risk"/.test(pc.innerHTML),
  '台账仅保留待质控数据 / 关联清单两个导出入口，不再提供导出关联缺失清单与风险提示筛选');
ok(/class="dcq-list-miss-count" title="缺失字段：[^"]+"/.test(pc.innerHTML) && !/dcq-list-score/.test(pc.innerHTML) && !/缺失 \d+ 项：/.test(pc.innerHTML) && !/质量评分/.test(pc.innerHTML) && !/\/100/.test(pc.innerHTML) &&
   !/dcq-list-reason/.test(pc.innerHTML) && !/>判定原因<\/th>/.test(pc.innerHTML),
  '台账仅保留缺失项（字段清单收进悬停提示），质量评分列与判定原因列均已移除');
/* 列表 UI 参考患者专科画像列表：panel 标题计数 + data-table + 首列编号跳转 + 行点击，字段不再拼接 */
ok(/class="panel dcq-list-panel"/.test(pc.innerHTML) && /病程记录列表<span class="dcq-list-count">共 \d+ 条 · 全部 \d+ 条<\/span>/.test(pc.innerHTML),
  '列表改为 panel 标题 + 记录计数（参考患者专科画像列表）');
ok(/class="data-table dcq-list-tbl"/.test(pc.innerHTML) && !/<colgroup>/.test(pc.innerHTML),
  '列表对齐专科画像列表：data-table 自适应列宽，不再靠 colgroup 配比');
const row0001 = (pc.innerHTML.match(/<tr class="[^"]*" data-dcq-row="DC-20260812-0001"[\s\S]*?<\/tr>/) || [''])[0];
ok((row0001.match(/<td[\s>]/g) || []).length === 8 && /class="dcq-list-no"[^>]*>DC-20260812-0001<\/a>/.test(row0001) &&
   /class="dcq-list-name">王建国<\/td>/.test(row0001) && /class="dcq-list-pid"[^>]*>P-3\*\*\*01<\/td>/.test(row0001) &&
   row0001.indexOf('dcq-list-pid') < row0001.indexOf('dcq-list-name') &&
   /class="dcq-list-op"><a[^>]*data-qc="dcq:review:view:DC-20260812-0001"[^>]*>查看<\/a><\/td>/.test(row0001),
  '首行 8 格：7 个字段各占一格 + 操作列，患者ID 单元格位于患者姓名前；已通过记录提供「查看」质控记录入口');
ok(!/dcq-list-person|dcq-list-wrapcell|dcq-list-reason|判定原因|>详情<\/a>/.test(pc.innerHTML), '台账不再保留判定原因、多字段拼接块与冗余「详情」操作入口');
ok(/<tr class="[^"]*" data-dcq-row="DC-20260812-0001"/.test(pc.innerHTML), '列表行带 data-dcq-row，整行可点进入详情');
ok(/class="dcq-filterbar"/.test(pc.innerHTML) && /class="fg wide"/.test(pc.innerHTML) && /--qc-fcols:4/.test(pc.innerHTML),
  '筛选条按四个条件横向 flex 排布（关键字加宽）');
ok(!/专病病程记录台账/.test(pc.innerHTML), '病程记录页副标题「专病病程记录台账 · …」已删除');
ok(!/class="qc-tabs"/.test(pc.innerHTML) && !/data-qc="dcq:tab:/.test(pc.innerHTML), '页内 tabs 已移除（改为侧栏两个下级菜单）');
ok(/导出待质控数据/.test(pc.innerHTML) && /dcq-list-act/.test(pc.innerHTML), '病程记录页：操作列质控入口 + 导出待质控 入口齐全');
ok(!/新增病程记录/.test(pc.innerHTML), '病程记录页不提供「新增病程记录」');
ok(!/质量评分 = 字段完整性/.test(pc.innerHTML) && !/qc-note/.test(pc.innerHTML), '病程记录页底部旧评分口径说明已删除');
ok(!/指标\/编码<\/th>/.test(pc.innerHTML) && !/科室\/医生<\/th>/.test(pc.innerHTML) && !/分子<\/th>/.test(pc.innerHTML) && !/医院<\/th>/.test(pc.innerHTML),
  '病程记录表已删除 指标/编码、医院、科室/医生、分子 四列');

window.renderPage('dcq-template');
ok(pc.innerHTML.indexOf('病程模板配置') >= 0 && /导出配置清单/.test(pc.innerHTML) && /编辑/.test(pc.innerHTML) &&
   /复制新版/.test(pc.innerHTML) && /规则校验<\/th>/.test(pc.innerHTML) && /data-dcqtpl=/.test(pc.innerHTML),
  '下级菜单 dcq-template：编辑 / 复制新版 / 启停 / 规则校验齐全');
ok(!/字段显示<\/th>/.test(pc.innerHTML) && !/字段联动规则<\/th>/.test(pc.innerHTML) && !/默认展示内容<\/th>/.test(pc.innerHTML),
  '模板配置页列表不再显示 字段显示 / 字段联动规则 / 默认展示内容 三列');
ok(/新建模板/.test(pc.innerHTML) && /data-qc="dcq:tpl:add"/.test(pc.innerHTML), '模板配置页提供「+ 新建模板」入口（管理员创建癌种专用模板）');
ok(/data-qc="dcq:tpl:detail:DCT-01"/.test(pc.innerHTML) && />查看</.test(pc.innerHTML), '模板配置页提供「查看」只读详情入口');
ok(!/检查规则有效性<\/button>/.test(pc.innerHTML), '模板配置页不再单设「检查规则有效性」按钮');

/* 父级兼容 id 恒等于病程记录 */
window.renderPage('dcq-workbench');
ok(/病程ID<\/th>/.test(pc.innerHTML) && /病程记录列表/.test(pc.innerHTML) && !/病程模板配置/.test(pc.innerHTML), '父级 dcq-workbench 兼容重定向到病程记录');

/* dcq:tab: 兼容入口映射到真实 pageId */
click('dcq:tab:模板配置');
ok(pc.innerHTML.indexOf('病程模板配置') >= 0, 'dcq:tab:模板配置 兼容入口 → dcq-template');

/* 详情页：单列卷宗（无左侧导航），字段完整对齐专科画像 11 个区块（去掉顶部 4 按钮与身份整合条） */
window.renderPage('dcq-case|DC-20260812-0001');
ok(!/dcq-d-aside/.test(pc.innerHTML) && !/dcq-d-nav/.test(pc.innerHTML), '左侧档案卡与导航已移除（蓝框导航去掉）');
ok(/dcq-d-main/.test(pc.innerHTML) && /dcq-d-grid/.test(pc.innerHTML), '详情页为单列卷宗：顶边条卡片 + 表单式实线网格');
ok(!/sp-profile-blocks/.test(pc.innerHTML), '详情页不复用专科画像的 2×2 卡片网格');
ok(['患者基础', '肿瘤特征', '诊疗过程', '随访与结局', '检查检验记录', '治疗机构变化', '画像时间线']
  .every(t => pc.innerHTML.indexOf(t) >= 0),
  '详情页保留 7 个画像区块（05/09/10/11 已移除，末尾另加 09 关联数据核验）');
ok(['医疗费用概览', '临床文档中心', '生存结局与疗效评价', '个性化诊疗方案',
    '累计医疗费用', '支付构成', '省内外费用占比', '共 3 份文档', '疗效评估分析', '流行病学研究数据集', 'dcqf-plan-text']
  .every(t => pc.innerHTML.indexOf(t) < 0),
  '详情页已移除 05 医疗费用 / 09 临床文档 / 10 生存结局 / 11 个性化方案 四个区块');
ok(['编辑画像', '数据质检', '生成画像快照', '历史快照', '身份整合', '匹配详情与冲突处理'].every(t => pc.innerHTML.indexOf(t) < 0),
  '已按要求移除顶部 4 个画像按钮与身份整合条');
ok(['性别', '确诊时年龄', '户籍地', '就诊机构', '医保类型', '筛查机构', '原发部位', '病理类型', 'ICD-10', 'ICD-O-3 部位码', 'ICD-O-3 形态码', '分级', 'TNM', '分期期别', '确诊日期', '诊断依据', '生存状态', '随访状态', '末次随访日期', '观察时长', '死亡日期', '死亡原因', '死因分类', '肿瘤相关性']
  .every(t => pc.innerHTML.indexOf(t) >= 0),
  '详情页四块核心字段与专科画像逐项对齐');
ok(/<section class="dcq-d-sec" id="dcq-s-3"[\s\S]*?治疗方式[\s\S]*?手术[\s\S]*?放疗[\s\S]*?化疗[\s\S]*?靶向[\s\S]*?免疫[\s\S]*?内分泌[\s\S]*?<\/section>/.test(pc.innerHTML) &&
   !/治疗与 ?MDT/.test(pc.innerHTML) && pc.innerHTML.indexOf('首次治疗日期') < 0 &&
   pc.innerHTML.indexOf('确诊至首次治疗') < 0 && pc.innerHTML.indexOf('<span class="m-k">MDT</span>') < 0 &&
   /class="dcq-d-mode"/.test(pc.innerHTML),
  '诊疗过程 03 与专科画像详情对齐：仅治疗方式六项、两列键值行（无 首次治疗日期/确诊至首次治疗/治疗与MDT）');
ok(['患者姓名', '身份证号', 'MPL_ID', '癌种', '更新日期'].every(t => pc.innerHTML.indexOf(t) >= 0) && pc.innerHTML.indexOf('质控评分') < 0 &&
   pc.innerHTML.slice(pc.innerHTML.indexOf('id="dcq-s-1"'), pc.innerHTML.indexOf('id="dcq-s-2"')).indexOf('质量评分') < 0,
  '患者基础展示患者身份/医保信息，「质控评分」「质量评分」字段已整体移除');
/* 审核状态已从 01 患者基础移至详情页顶部条左侧，与「完整分」并列；顶部条仍保留右侧质控入口 */
{
  const _topStart = pc.innerHTML.indexOf('class="dcq-d-top"'), _mainStart = pc.innerHTML.indexOf('class="dcq-d-main"');
  const _top = pc.innerHTML.slice(_topStart, _mainStart);
  const _s1 = pc.innerHTML.slice(pc.innerHTML.indexOf('id="dcq-s-1"'), pc.innerHTML.indexOf('id="dcq-s-2"'));
  ok(/<span class="k">审核状态<\/span><b class="v">已审核<\/b>/.test(_top), '顶部条左侧展示审核状态（校验通过→已审核）');
  ok(/<span class="k">完整分<\/span><b class="v">\d+(\.\d)?%<\/b>/.test(_top) &&
     _top.indexOf('已填 ' + D.completeness(D.courseById('DC-20260812-0001')).filled + ' / ' + D.completeness(D.courseById('DC-20260812-0001')).total + ' 项') >= 0,
    '顶部条左侧展示完整分：百分比取自 D.completeness(c).pct，并标注已填/总数分子分母');
  ok(_top.indexOf('完整分') < _top.indexOf('审核状态') && _top.indexOf('审核状态') < _top.indexOf('data-qc="dcq:review:'),
    '顶部条顺序：左侧完整分 → 审核状态 → 右侧质控入口');
  ok(_s1.indexOf('审核状态') < 0, '01 患者基础的医保与状态分组不再显示审核状态');
}
ok(/cT1bN0M0/.test(pc.innerHTML) && /IA期/.test(pc.innerHTML), 'TNM 与分期期别取值来自关联分期记录');
ok(/data-qc="dcq:exam:view:DC-20260812-0001:0"/.test(pc.innerHTML),
  '检查检验提供详情查看入口');

/* 09 该病程的全部关联数据（R1–R8）：原版紧凑卡片，排在详情页最后 */
const lix = pc.innerHTML.indexOf('id="dcq-s-9"');
ok(lix > pc.innerHTML.indexOf('id="dcq-s-8"') && lix > pc.innerHTML.indexOf('id="dcq-s-1"'),
  '该病程的全部关联数据区块位于详情页最后（在 08 画像时间线之后）');
ok(['该病程的全部关联数据', 'TNM 分期记录', '病理诊断', '用药记录', 'TNM-20260808-01', 'BL-20260811-0031', 'MED-20260820-01', '已关联 3 / 3 类', '一致性校验 通过']
  .every(t => pc.innerHTML.indexOf(t) >= 0), '原版关联卡片展示三类关联记录、已关联数与一致性结论');
ok((pc.innerHTML.match(/data-qc="dcq:linkfield:del:/g) || []).length === 3 &&
   /data-qc="dcq:linkfield:export:DC-20260812-0001"/.test(pc.innerHTML),
  '三类关联提供删除/补绑入口，右上角提供导出 Excel 按钮');
ok(!/缺少的关键关联数据/.test(pc.innerHTML) && !/data-qc="dcq:link:rebind:/.test(pc.innerHTML),
  '不再堆叠多余的全队列缺失大表与冗余顶部操作条');

window.renderPage('dcq-case|DC-NOT-EXIST');
ok(/病程记录不存在/.test(pc.innerHTML), '详情页：不存在的病程ID给出空态提示');

/* ==================== F. 弹窗与动作 ==================== */
click('dcq:tab:模板配置');
lastModal = null;
click('dcq:tpl:edit:DCT-01');
ok(lastModal && /编辑癌种专属病程模板/.test(lastModal.title) && /DCT-01/.test(lastModal.title), '模板「编辑」弹窗打开');
ok(/data-dcq-detail-vis/.test(lastModal.body) && /data-dcq-dyn-show/.test(lastModal.body) && /data-dcq-def-field/.test(lastModal.body) && /data-dcq-def-text/.test(lastModal.body),
  '编辑弹窗三块配置齐全：详情页字段显示 / 字段联动 / 默认展示内容');
ok(['患者姓名', '生存状态', 'TNM', '手术', '死亡日期'].every(t => lastModal.body.indexOf('data-dcq-detail-vis="' + t + '"') >= 0) &&
   lastModal.body.indexOf('data-dcq-detail-vis="首次治疗日期"') < 0 && lastModal.body.indexOf('data-dcq-vis=') < 0,
  '① 字段显示列出详情页字段（患者姓名/生存状态/TNM/手术…），不再列病程评分口径字段与已移除的首次治疗日期');
ok(/data-qc="dcq:tpl:defadd"/.test(lastModal.body), '默认展示内容支持「+ 添加默认展示规则」');
ok(/data-qc="dcq:tpl:defdel:/.test(lastModal.body), '默认展示内容每条规则可删除');
ok(/data-qc="dcq:tpl:dynadd"/.test(lastModal.body), '编辑弹窗支持「+ 添加动态字段规则」');
ok(/id="dcqf-t-name"/.test(lastModal.body) && /class="dcq-tc"/.test(lastModal.body), '编辑弹窗仍可改模板名称与癌种范围');
global.qcUI.closeModal();
/* 详情页字段显示开关真正控制详情页渲染（与完整性评分口径互不影响） */
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: [], detailHidden: ['生存状态', '手术'], dynamicFields: [], defaults: {} });
window.renderPage('dcq-case|DC-20260812-0001');
ok(pc.innerHTML.indexOf('<div class="k">生存状态') < 0 && /<div class="k">末次随访日期<span class="dcq-req"[^>]*>\*<\/span><\/div>/.test(pc.innerHTML) &&
   pc.innerHTML.indexOf('<span class="m-k">手术<') < 0 && pc.innerHTML.indexOf('<span class="m-k">放疗<') >= 0,
  '模板隐藏「生存状态/手术」后详情页对应单元格消失，其它字段仍在');
ok(D.completeness(D.courseById('DC-20260812-0001')).hidden.indexOf('麻醉方式') < 0,
  '详情页字段隐藏不影响完整性评分口径');
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用',
  hiddenFields: [], detailHidden: [], dynamicFields: [], defaults: {} });


lastModal = null;
D.reset();
click('dcq:tpl:add');
ok(!!lastModal && /新建癌种专属病程模板/.test(lastModal.title) && lastModal.footer.indexOf('dcq:tpl:save:"') >= 0, '「新建模板」打开空白模板表单（未指定 id 时走新建分支）');
ok(/data-dcq-hidden=/.test(lastModal.body) && /完整性校验字段/.test(lastModal.body), '编辑/新建弹窗可配置计入完整性校验的字段（hiddenFields）');
global.qcUI.closeModal();
lastModal = null;
click('dcq:tpl:detail:DCT-01');
ok(!!lastModal && /病程模板定义/.test(lastModal.title) && ['适用范围', '字段显示', '字段联动规则', '默认值规则'].every(t => lastModal.body.indexOf(t) >= 0),
  '「查看」弹出模板只读定义：适用范围 / 字段显示 / 联动规则 / 默认值规则');
ok(lastModal.body.indexOf('肺癌根治术后病程模板') >= 0 && lastModal.body.indexOf('切口愈合等级') >= 0 && lastModal.body.indexOf('肺癌根治性切除术后的病程记录') >= 0,
  '模板详情展示名称、说明与字段配置');
global.qcUI.closeModal();
/* 新建保存路径（修复 hid 未定义导致保存报错） */
D.reset();
lastModal = null;
click('dcq:tpl:add');
elVals['dcqf-t-name'] = '乳腺癌新辅助治疗病程模板'; elVals['dcqf-t-state'] = '停用'; elVals['dcqf-t-ver'] = '1';
const tplBefore = D.templates().length;
click('dcq:tpl:save:');
ok(D.templates().length === tplBefore + 1 && D.templates()[D.templates().length - 1].name === '乳腺癌新辅助治疗病程模板',
  '新建模板经界面保存成功落库（id 自动生成、默认停用）');
/* 编辑保存路径：先改名称再点保存，不再抛 hid ReferenceError */
window.renderPage('dcq-template');
click('dcq:tpl:edit:DCT-01');
elVals['dcqf-t-name'] = '肺癌根治术后病程模板（改）'; elVals['dcqf-t-state'] = '启用'; elVals['dcqf-t-ver'] = '3';
let editThrew = '';
try { click('dcq:tpl:save:DCT-01'); } catch (e) { editThrew = String(e); }
ok(!editThrew && D.tplById('DCT-01').name === '肺癌根治术后病程模板（改）', '模板编辑保存不再抛错（修复 hid 未定义），新名称落库');
D.reset();

/* 详情页交互：检查结果弹窗 + 临床文档调阅弹窗 + 关联删除弹窗兼容 */
window.renderPage('dcq-case|DC-20260812-0001');
lastModal = null;
click('dcq:exam:view:DC-20260812-0001:0');
ok(!!lastModal && /检查检验结果/.test(lastModal.title), '详情页点击「查看结果」打开检查检验弹窗');
global.qcUI.closeModal();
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
ok(/病程ID<\/th>/.test(pc.innerHTML) && /病程记录列表/.test(pc.innerHTML) && !/病程模板配置/.test(pc.innerHTML), '闭环F10 从详情页返回台账');

/* ==================== H. 本轮补齐项 ==================== */
D.reset();
/* R4：手术方式与分期匹配（根治性手术 vs IV 期/M1） */
const tLung = D.tnm().find(x => x.patientId === 'P-31001');
tLung.stage = 'IV'; tLung.tnm = 'cT1bN0M1';
const ciStage = D.consistencyIssues(D.linkOf('DC-20260812-0001'));
ok(ciStage.some(x => x.level === '矛盾' && /手术方式/.test(x.detail) && /分期/.test(x.detail)),
  'R4 一致性校验：根治性切除关联 IV 期/M1 分期判为矛盾');
ok(typeof D.scoreOf === 'undefined' && D.consistencyIssues(D.linkOf('DC-20260812-0001')).some(x => x.level === '矛盾'), '分期与术式矛盾仍由一致性校验告警（不再折算为评分）');
D.reset();

/* D5：并发症白名单命中但缺手术日期 → 无法核验30天窗口，给警告 */
const cNoDate = D.courseById('DC-20260812-0001');
const compNoDate = D.validateComplication(Object.assign({}, cNoDate, { operDate: '', complication: '肺部感染' }));
ok(compNoDate.level === '警告' && /30 天/.test(compNoDate.reason), 'D5 常见并发症但手术日期缺失时给出无法核验30天窗口的警告');

/* D6：自动标记 + 通知责任人留痕，责任人缺失转交管理员 */
const c10 = D.courseById('DC-20261021-0010');
const rc10 = D.reconcile(c10);
ok(c10.qcState === '需重新审核' && c10.reauditBy === '' && c10.reauditNotifyTo === '质控管理员（记录人未填，转交管理员）',
  'D6 记录人缺失时通知转交质控管理员并留痕通知对象');
ok(D.logs().some(l => l.courseId === 'DC-20261021-0010' && l.action === '通知责任人重新审核'), 'D6 通知责任人生成可追溯的日志记录');
ok(D.reconcileAll().issues > 0, 'reconcileAll 正确统计问题总数（不再恒为 0）');

/* T1：管理员新建模板（saveTemplate 无 id 走新建）；新模板默认停用可在列表与详情查看 */
const created = D.saveTemplate({ name: '胰腺癌病程模板', cancerTypes: ['胃'], version: 1, state: '停用', dynamicFields: [], defaults: [], hiddenFields: [], detailHidden: [], desc: '新癌种模板' });
ok(created.ok && created.tpl.id === 'DCT-12' && created.tpl.state === '停用', 'T1 无 id 的新模板保存成功（自动生成 DCT-12，默认停用）');
ok(D.validateTemplate(created.tpl).length === 0, 'T1 新建模板规则校验通过');
/* T4：停用模板不影响已引用病程的历史复校口径（模板停用后仍按原版本计算） */
D.toggleTemplate('DCT-02');
const c2 = D.courseById('DC-20260819-0002');
const tplFor2 = D.templateFor(c2);
ok(tplFor2 && (tplFor2.state === '启用'), '未指定模板的病程取癌种最新启用模板');
D.reset();
D.autoBind('DC-20261015-0009'); /* 确保无副作用 */
/* 复制后原模板停用，历史病程仍按原模板 DCT-01 的字段隐藏口径复校 */
const cpTpl = D.copyTemplate('DCT-01');
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用', hiddenFields: ['anesMode'], dynamicFields: [], defaults: { therapy: '未开始' } });
const histCourse = D.courseById('DC-20260812-0001'); /* 显式引用 DCT-01 的历史病程 */
const cntBefore = D.completeness(histCourse).miss.length;
D.toggleTemplate('DCT-01'); /* 停用 DCT-01 */
const histTpl = D.templateFor(histCourse);
ok(histTpl && histTpl.id === 'DCT-01' && histTpl.state === '停用', '已引用模板停用后仍按其历史版本复校（不回退到其它启用模板）');
ok(D.completeness(histCourse).miss.length === cntBefore, '模板停用不改变已引用病程的缺失项口径');
D.reset();
D.deleteTemplate(cpTpl.tpl.id); /* 清理复制的模板 */

/* R7：无效关联有删除入口，删除后不再残留 */
D.reset();
D.reconcileAll(); /* 全部复校：需重审病程自动绑定缺失关联（不清理则后续 reset 重建新关联） */
window.renderPage('dcq-case|DC-20261012-0008');
ok(/dcq:link:remove:DCL-008/.test(pc.innerHTML) && /删除无效关联/.test(pc.innerHTML), 'R7 详情页对无效关联给出「删除无效关联」入口');
const linkCntBefore = D.links().length;
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
const link08 = D.links().find(l => l.id === 'DCL-008');
ok(!!link08 && link08.state === '无效', 'DCL-008 仍为无效状态（未被自动清理）');
click('dcq:link:remove:' + link08.id);
ok(!D.links().some(l => l.id === link08.id), 'R7 管理员点击删除后该无效关联被移除');
D.autoBindAll();
ok(!D.links().some(l => l.courseId === 'DC-20261012-0008'), 'R7 删除无效关联后刷新不自动补回');
const relinkManual = D.setLinkField('DC-20261012-0008', 'tnmId', 'TNM-20261009-01', { manual: true });
D.autoBindAll();
const relinked = D.linkOf('DC-20261012-0008');
ok(relinkManual.ok && relinked && relinked.pathId === 'BL-20261007-0059', 'R7 手工重选本患者记录后恢复自动绑定正确数据');
D.reset();
D.reset();

/* R8 导出：关联映射清单（含无效关联状态与一致性结果）；关联缺失清单导出入口已删除 */
blobLog = []; createdEls = [];
window.renderPage('dcq-course');
click('dcq:export:links');
const dlk = createdEls[createdEls.length - 1];
ok(dlk && dlk.download === '病程关联数据映射清单.csv' && blobLog[blobLog.length - 1].indexOf('DCL-008') >= 0,
  'R8 台账「导出关联清单」导出全量关联映射 CSV');
ok(/未关联/.test(blobLog[blobLog.length - 1]) && blobLog[blobLog.length - 1].indexOf('无效') >= 0, 'R8 关联映射清单标注未关联字段，且无效关联的一致性结果不是「通过」');

/* T6 导出模板列对齐：11 列表头每行 11 列（不再错位/缺列） */
blobLog = []; createdEls = [];
window.renderPage('dcq-template');
click('dcq:export:tpl');
const tplCsv = blobLog[blobLog.length - 1];
const tplLines = tplCsv.split('\n').filter(l => l.trim());
const headerCols = tplLines[0].split(',').length;
ok(headerCols === 11 && tplLines.slice(1).every(l => l.split(',').length === headerCols) && /完整性校验隐藏字段/.test(tplLines[0]) && !/完整性评分/.test(tplLines[0]),
  'T6 模板配置导出列对齐（11 列，含字段显示 / 完整性校验隐藏字段 / 联动 / 默认值 / 说明 / 更新时间）');

/* 详情页：按截图要求移除「质控评分与问题清单」整块；D2/D1/D6 数据计算仍由引擎保留 */
window.renderPage('dcq-case|DC-20260928-0005');
ok(['质控评分与问题清单', '综合质量评分', '缺失字段（', '系统问题清单', '需重新审核通知'].every(t => pc.innerHTML.indexOf(t) < 0),
  '详情页已删除「质控评分与问题清单」整块（不含评分/缺失/问题/重审通知）');
ok(pc.innerHTML.indexOf('id="dcq-s-qc"') < 0 && pc.innerHTML.indexOf('dcq-sc-item') < 0 && pc.innerHTML.indexOf('dcq-reaudit') < 0,
  '详情页不再渲染 dcq-s-qc 区块及评分卡片');
ok(D.checkCourse(D.courseById('DC-20260928-0005')).some(x => x.type === '并发症合理性' && x.level === '矛盾') && D.completeness(D.courseById('DC-20260915-0004')).miss.length > 0,
  '完整性、并发症校验引擎保留（D1/D5），质量评分引擎已移除');
ok(D.courseById('DC-20260928-0005').qcState === '需重新审核' && D.courseById('DC-20260928-0005').reauditNote,
  'D6 自动标记需重新审核与通知留痕仍保留在数据层');
ok(D.validateComplication(D.courseById('DC-20260928-0005')).level === '矛盾', 'D5 并发症合理性校验引擎保留');
/* 「A 病程原始记录（模板动态字段）」整块已按要求删除；模板动态显示/默认值规则保留在数据层 */
window.renderPage('dcq-case|DC-20260915-0004');
ok(pc.innerHTML.indexOf('病程原始记录') < 0 && pc.innerHTML.indexOf('id="dcq-s-raw"') < 0 && pc.innerHTML.indexOf('dcq-s-raw') < 0,
  'A 病程原始记录（模板动态字段）整块已从详情页删除');
ok(['dcq-s-1', 'dcq-s-2', 'dcq-s-3', 'dcq-s-4', 'dcq-s-5', 'dcq-s-6', 'dcq-s-7', 'dcq-s-8', 'dcq-s-9'].every(id => pc.innerHTML.indexOf('id="' + id + '"') >= 0),
  '删除 A 块后其余质控区块（01-05、06-09）保持完整；05 手术记录已加入');
ok((pc.innerHTML.match(/class="dcq-req"/g) || []).length > 0 && pc.innerHTML.indexOf('模板：DCT-01') < 0,
  '手术记录区必填字段带红色星号，且不再残留模板说明行');
/* 05 手术信息四格均为必填字段，标签后统一带红色星号 */
window.renderPage('dcq-case|DC-20260812-0001');
const _s5Star = pc.innerHTML.slice(pc.innerHTML.indexOf('id="dcq-s-5"'), pc.innerHTML.indexOf('id="dcq-s-6"'));
ok(['手术名称', '时间', '机构', '是否并发症'].every(t =>
   new RegExp(t + '<span class="dcq-req" title="必填字段">\\*</span></div><div class="v">').test(_s5Star)),
  '05 手术信息 手术名称 / 时间 / 机构 / 是否并发症 四个必填字段均带红色星号');
/* 全页必填星号：01–05 所有业务数据字段均标红星；仅系统计算/派生字段不标 */
const _reqLabels = ['患者姓名', '身份证号', 'MPL_ID', '癌种', '性别', '确诊时年龄', '户籍地', '就诊机构', '医保类型',
  '筛查机构', '筛查项目', '筛查时间', '筛查结果', '筛查建议',
  '原发部位', '病理类型', 'ICD-10', 'ICD-O-3 部位码', 'ICD-O-3 形态码', '分级', 'TNM', '分期期别', '确诊日期', '诊断依据',
  '生存状态', '随访状态', '末次随访日期'];
ok(_reqLabels.every(t =>
   new RegExp('<div class="k">' + t + '<span class="dcq-req" title="必填字段">\\*</span></div>').test(pc.innerHTML)),
  '全页必填字段带星号：01 患者基础 / 02 肿瘤特征 / 04 随访与结局 的全部业务数据字段均标红星');
ok(['手术', '放疗', '化疗', '靶向', '免疫', '内分泌'].every(m =>
   pc.innerHTML.indexOf('<span class="m-k">' + m + '<span class="dcq-req" title="必填字段">*</span></span>') >= 0),
  '03 诊疗过程「治疗方式」六项均带红星');
ok((pc.innerHTML.match(/class="dcq-req"/g) || []).length >= 35,
  '整页星号数量覆盖全部必填字段（≥35 处）');
ok(['审核状态', '更新日期', '观察时长（推算）'].every(t =>
   pc.innerHTML.indexOf('<div class="k">' + t + '<span class="dcq-req"') < 0),
  '系统计算/派生字段（审核状态/更新日期/观察时长）不标星号；质控评分字段已移除');
ok(['死亡日期', '死亡原因', '死因分类', '肿瘤相关性'].every(t =>
   pc.innerHTML.indexOf('<div class="k">' + t + '<span class="dcq-req"') < 0),
  '存活病例的死亡相关字段（条件必填）不标星号');
/* 05 手术信息：独立区块位于 04 随访与结局之后、06 检查检验记录之前，
   只展示 手术名称 / 时间 / 机构 / 是否并发症 四格，不再展示麻醉方式、切口愈合等级、术后30天并发症 */
window.renderPage('dcq-case|DC-20260812-0001');
const _i5 = pc.innerHTML.indexOf('id="dcq-s-5"');
ok(_i5 > pc.innerHTML.indexOf('id="dcq-s-4"') && _i5 < pc.innerHTML.indexOf('id="dcq-s-6"') &&
   /id="dcq-s-5"[\s\S]*?<h3><span class="no">05<\/span>手术信息<\/h3>/.test(pc.innerHTML),
  '05 手术信息独立成为第 05 区块，排在 04 之后、06 之前');
const _s5 = pc.innerHTML.slice(_i5, pc.innerHTML.indexOf('id="dcq-s-6"'));
ok(/手术名称(?:<span[^>]*>\*<\/span>)?<\/div><div class="v">根治性切除/.test(_s5) && /时间(?:<span[^>]*>\*<\/span>)?<\/div><div class="v">2026-08-10/.test(_s5) &&
   /机构(?:<span[^>]*>\*<\/span>)?<\/div><div class="v">江西省肿瘤医院/.test(_s5) && /是否并发症(?:<span[^>]*>\*<\/span>)?<\/div><div class="v"><span[^>]*>无并发症/.test(_s5),
  '05 区块按序展示 手术名称（根治性切除）/ 时间（2026-08-10）/ 机构（江西省肿瘤医院）/ 是否并发症（无并发症）');
ok(['手术方式', '手术日期', '麻醉方式', '切口愈合等级', '是否有并发症', '术后30天并发症'].every(t => _s5.indexOf(t) < 0),
  '05 区块不再展示 手术方式/手术日期/麻醉方式/切口愈合等级/术后30天并发症 旧字段');
/* 有并发症 / 未记录 / 活检 三种病例 */
window.renderPage('dcq-case|DC-20260819-0002');
ok(/id="dcq-s-5"[\s\S]*?是否并发症(?:<span[^>]*>\*<\/span>)?<\/div><div class="v"><span[^>]*>有并发症/.test(pc.innerHTML),
  '有并发症病例：手术信息显示「有并发症」');
window.renderPage('dcq-case|DC-20261021-0010');
ok(/id="dcq-s-5"[\s\S]*?是否并发症(?:<span[^>]*>\*<\/span>)?<\/div><div class="v"><span[^>]*>未记录/.test(pc.innerHTML),
  '并发症为空时：手术信息显示「未记录」');
window.renderPage('dcq-case|DC-20261028-0012');
const _s5b = pc.innerHTML.slice(pc.innerHTML.indexOf('id="dcq-s-5"'), pc.innerHTML.indexOf('id="dcq-s-6"'));
ok(/手术名称(?:<span[^>]*>\*<\/span>)?<\/div><div class="v">活检/.test(_s5b) && /是否并发症(?:<span[^>]*>\*<\/span>)?<\/div><div class="v"><span[^>]*>无并发症/.test(_s5b) &&
   ['手术方式', '手术日期', '麻醉方式', '切口愈合等级', '是否有并发症', '术后30天并发症'].every(t => _s5b.indexOf(t) < 0),
  '活检病例：手术名称显示「活检」，是否并发症显示「无并发症」，05 区块不再有旧手术字段');
window.renderPage('dcq-case|DC-20260812-0001');
/* 详情页顶部条只保留右侧质控入口；评分徽标与 01 质控评分字段均已整体移除 */
window.renderPage('dcq-case|DC-20260812-0001');
const topStart = pc.innerHTML.indexOf('class="dcq-d-top"'), bodyStart = pc.innerHTML.indexOf('class="dcq-d-main"');
const topHtml = pc.innerHTML.slice(topStart, bodyStart);
/* 顶部条只保留「完整分」（字段填写完整度百分比）与「审核状态」，不再出现旧的综合质量评分（分值/ /100 徽标） */
ok(topStart >= 0 && topHtml.indexOf('质量评分') < 0 && topHtml.indexOf('dcq-d-score') < 0 && topHtml.indexOf('/100') < 0,
  '详情页顶部条不再展示旧综合质量评分分值徽标');
ok(topHtml.indexOf('完整分') >= 0 && topHtml.indexOf('审核状态') >= 0 && topHtml.indexOf('dcq-d-stats') >= 0,
  '详情页顶部条左侧展示完整分与审核状态');
ok(topHtml.indexOf('review:') >= 0 && topHtml.indexOf('data-qc="dcq:review:') >= 0,
  '顶部条仍保留质控审核按钮');
const _basicHtml = pc.innerHTML.slice(pc.innerHTML.indexOf('id="dcq-s-1"'), pc.innerHTML.indexOf('id="dcq-s-2"'));
ok(_basicHtml.indexOf('质控评分') < 0 && _basicHtml.indexOf('/100') < 0 && _basicHtml.indexOf('质量评分') < 0,
  '01 患者基础不再展示「质控评分」或 /100 分值');
/* 默认值只影响展示不改写数据：数据层保留 */
D.saveTemplate({ id: 'DCT-01', name: '肺癌根治术后病程模板', cancerTypes: ['肺'], version: 3, state: '启用', hiddenFields: [], detailHidden: [],
  dynamicFields: [{ show: '切口愈合等级', condField: '手术方式', op: '不等于', value: '活检', action: '显示' }],
  defaults: [{ field: 'therapy', text: '未开始' }, { field: 'complication', text: '无' }] });
const _tpl01 = D.tplById('DCT-01'), _c4 = D.courseById('DC-20260915-0004');
const _dv = D.displayValue(_c4, _tpl01, 'therapy');
ok(_dv && _dv.text === '未开始' && _dv.isDefault === true && _c4.therapy === '', 'T3 模板默认值仍在数据层生效（只影响展示，不回写病程数据）');
/* 动态显示：DCT-01 切口愈合等级配置为「手术方式≠活检→显示」——活检的 DC-0012 不显示、不计入完整性 */
const c12 = D.courseById('DC-20261028-0012');
ok(D.tplById('DCT-01').dynamicFields.length > 0 && c12.surgery === '活检', '前置：DCT-01 含切口愈合等级动态显示规则，DC-0012 为活检');
ok(D.fieldVisibleInCourse(c12, _tpl01, 'healingGrade') === false && D.completeness(c12).hidden.indexOf('切口愈合等级') >= 0,
  'T2 活检病程「切口愈合等级」不显示且不计入完整性');
D.reset();
const c1 = D.courseById('DC-20260812-0001');
ok(D.fieldVisibleInCourse(c1, D.tplById('DCT-01'), 'healingGrade') === true && D.completeness(c1).hidden.indexOf('切口愈合等级') < 0,
  'T2 根治性切除病程「切口愈合等级」显示并计入完整性');
/* 必填标记规则：只给 CORE_FIELDS 标记，非必填字段不加，口径与完整性校验同源 */
const _js = require('fs').readFileSync(path.join(__dirname, 'course-qc.js'), 'utf8');
ok(/\.dcq-d-cell \.k \.dcq-req,\.dcq-d-mode \.dcq-req\{color:#d92d20/.test(_js), '星号样式为红色');
ok(D.CORE_FIELDS.length === 11 &&
   D.CORE_FIELDS.some(f => f[1] === '手术方式') && D.CORE_FIELDS.some(f => f[1] === '放化疗方案') &&
   D.CORE_FIELDS.some(f => f[1] === '术后30天并发症') && D.CORE_FIELDS.some(f => f[1] === '记录人') &&
   !D.CORE_FIELDS.some(f => f[1] === '病程ID' || f[1] === '患者姓名'),
  '必填标记口径与完整性校验同源（CORE_FIELDS 11 项，含手术方式/放化疗方案/并发症/记录人，不含病程ID/患者姓名）');
ok(D.completeness(c1).miss.length === 0, '根治性切除且字段齐全的病程完整性缺失为空');

/* ==================== I. 人工质控：操作列 / 状态流转 / 质控意见留痕 ==================== */
D.reset(); elVals = {}; lastModal = null;
window.renderPage('dcq-course');
const row4Op = (pc.innerHTML.match(/<tr class="[^"]*" data-dcq-row="DC-20260915-0004"[\s\S]*?<\/tr>/) || [''])[0];
ok(/data-qc="dcq:review:qc:DC-20260915-0004"[^>]*>质控<\/a>/.test(row4Op), '列表操作列：未通过记录显示「质控」入口');
click('dcq:review:qc:DC-20260915-0004');
ok(!!lastModal && lastModal.title === '人工质控 · DC-20260915-0004' && /id="dcqf-rv-note"/.test(lastModal.body) &&
   /当前质控状态：/.test(lastModal.body) && /阻塞问题/.test(lastModal.body), '点击「质控」打开人工质控弹窗：展示当前状态、阻塞提示与质控意见输入框');
const foot4 = lastModal.footer;
ok(/data-qc="dcq:review:do:reject:DC-20260915-0004"[^>]*>驳回重审<\/a>|data-qc="dcq:review:do:reject:DC-20260915-0004"[^>]*>驳回重审<\/button>/.test(foot4) &&
   /data-qc="dcq:review:do:pass:DC-20260915-0004"[^>]*disabled[^>]*>通过审核（有 \d+ 项阻塞）<\/button>/.test(foot4),
   '弹窗同时提供驳回重审 / 通过审核；有阻塞项时通过按钮禁用并标明阻塞数');
elVals['dcqf-rv-note'] = '   '; lastToast = ''; const modalKeep = lastModal;
click('dcq:review:do:pass:DC-20260915-0004');
ok(lastToast === '请填写质控意见' && lastModal === modalKeep && D.courseById('DC-20260915-0004').qcState === '需重新审核' &&
   !D.courseById('DC-20260915-0004').qcOpinion, '质控意见为空不提交、不关弹窗、不改状态');
const rejectNote4 = '复核发现麻醉方式、切口愈合等级仍缺失，请补录后重新提交';
lastModal = null; elVals['dcqf-rv-note'] = rejectNote4;
click('dcq:review:do:reject:DC-20260915-0004');
const c4Qc = D.courseById('DC-20260915-0004');
ok(lastModal === null && c4Qc.qcState === '需重新审核' && c4Qc.qcResult === '驳回重审' && c4Qc.qcOpinion === rejectNote4 &&
   /演示账号|质控员/.test(c4Qc.qcReviewer) && !!c4Qc.qcReviewedAt, '驳回重审：状态为需重新审核，驳回理由作为质控意见独立保存并记录质控人/时间');
ok(c4Qc.reauditSource === 'manual' && c4Qc.reauditNote === '人工驳回：' + rejectNote4 && c4Qc.reauditBy === '周病程' && c4Qc.reauditNotifyTo === '周病程',
  '驳回写重审原因并通知记录人；人工驳回标记与质控意见分离');
ok(D.logs().some(l => l.courseId === c4Qc.id && /^人工驳回/.test(l.action) && l.note.indexOf(rejectNote4) >= 0) &&
   D.logs().some(l => l.courseId === c4Qc.id && l.action === '通知责任人重新审核' && l.note.indexOf('周病程') >= 0),
  '驳回与责任人通知均写入操作日志');
const c4NotesBefore = c4Qc.qcOpinion;
D.reconcile(c4Qc);
ok(c4Qc.qcState === '需重新审核' && c4Qc.qcOpinion === c4NotesBefore && c4Qc.reauditSource === 'manual' &&
   c4Qc.reauditNote === '人工驳回：' + rejectNote4, '系统再次复校不会覆盖人工驳回原因与质控意见');
window.renderPage('dcq-case|DC-20260915-0004');
ok(/class="dcq-d-qc is-reject"/.test(pc.innerHTML) && pc.innerHTML.indexOf(rejectNote4) >= 0 &&
   pc.innerHTML.indexOf('质控人：') >= 0 && pc.innerHTML.indexOf('驳回重审</span>') >= 0 && /data-qc="dcq:review:qc:DC-20260915-0004"[^>]*>质控<\/button>/.test(pc.innerHTML),
  '详情页展示最近一次人工质控：驳回重审结论、质控意见、质控人，并保留「质控」入口');
lastModal = null; click('dcq:review:qc:DC-20260915-0004');
elVals['dcqf-rv-note'] = '尝试在阻塞项未清零时通过';
lastToast = ''; const modalBlocked = lastModal;
click('dcq:review:do:pass:DC-20260915-0004');
ok(c4Qc.qcState === '需重新审核' && /阻塞问题/.test(lastToast) && lastModal === modalBlocked && c4Qc.qcOpinion === c4NotesBefore,
  '存在阻塞项时强行提交通过被拒绝：状态与既有质控意见不变，弹窗不关闭并提示阻塞数');

/* 待质控可驳回重审；无阻塞的需重新审核可审核通过，通过后清重审留痕但保留人工质控意见 */
const c7Qc = D.courseById('DC-20261008-0007');
ok(c7Qc.qcState === '待质控' && D.blockedOf(c7Qc).length === 0, '前置：DC-0007 为待质控且无阻塞项（仅记录滞后警告）');
const rej7 = D.rejectCourse(c7Qc.id, '记录时间晚于术后20天，请核实实际记录时间');
ok(rej7.ok && c7Qc.qcState === '需重新审核' && c7Qc.qcResult === '驳回重审' && c7Qc.reauditSource === 'manual' &&
   c7Qc.reauditBy === '郑病程' && c7Qc.reauditNotifyTo === '郑病程', '待质控记录可人工驳回为需重新审核，并通知记录人');
const pass7Note = '已核对病程记录时间与实际书写时间，同意通过';
const pass7 = D.reviewCourse(c7Qc.id, { to: '校验通过', note: pass7Note });
ok(pass7.ok && c7Qc.qcState === '校验通过' && c7Qc.qcResult === '通过' && c7Qc.qcOpinion === pass7Note &&
   c7Qc.qcReviewer && c7Qc.qcReviewedAt, '无阻塞的需重新审核可审核通过，通过意见、质控人、质控时间独立保存');
ok(c7Qc.reauditNote === '' && c7Qc.reauditSource === '' && c7Qc.reauditAt === '' && c7Qc.reauditBy === '' && c7Qc.reauditNotifyTo === '',
  '审核通过后清除本轮重审原因/通知留痕，不把通过意见写入重审原因');
D.reconcile(c7Qc);
ok(c7Qc.qcState === '校验通过' && c7Qc.qcOpinion === pass7Note && c7Qc.qcResult === '通过', '系统复校不会覆盖已通过的质控意见');
ok(D.logs().some(l => l.courseId === c7Qc.id && /^人工审核通过/.test(l.action) && l.note.indexOf(pass7Note) >= 0), '审核通过写入操作日志并带质控意见');

/* 待质控也可直接通过（0 阻塞）；通过为终态：人工不可再驳回或重复通过 */
D.reset();
const c9Qc = D.courseById('DC-20261015-0009');
lastModal = null; window.renderPage('dcq-course');
click('dcq:review:qc:' + c9Qc.id);
ok(!!lastModal && !/do:pass:[^"]*"[^>]*disabled/.test(lastModal.footer), '待质控且 0 阻塞：弹窗的直接通过按钮可用');
elVals['dcqf-rv-note'] = '字段及关联记录一致，同意通过';
click('dcq:review:do:pass:' + c9Qc.id);
ok(lastModal === null && c9Qc.qcState === '校验通过' && c9Qc.qcOpinion === '字段及关联记录一致，同意通过' && c9Qc.qcResult === '通过',
  '待质控记录可从弹窗直接审核通过');
const rejPassed = D.rejectCourse(c9Qc.id, '已通过后尝试驳回');
ok(!rejPassed.ok && c9Qc.qcState === '校验通过' && c9Qc.qcOpinion === '字段及关联记录一致，同意通过' && /不可再驳回/.test(rejPassed.msg),
  '校验通过为终态：人工不可再驳回重审，已记录质控意见不变');
ok(D.reviewActionsOf(c9Qc).length === 1 && D.reviewActionsOf(c9Qc)[0].key === 'view', '已通过记录的操作入口只余「查看质控」');
window.renderPage('dcq-case|' + c9Qc.id);
ok(/class="dcq-d-qc"/.test(pc.innerHTML) && pc.innerHTML.indexOf('字段及关联记录一致，同意通过') >= 0 &&
   /data-qc="dcq:review:view:/.test(pc.innerHTML) && !/data-qc="dcq:review:qc:/.test(pc.innerHTML) && !/驳回重审<\/button>/.test(pc.innerHTML),
  '通过后详情展示「通过」质控意见；右上角只提供查看质控，无驳回入口');
lastModal = null; click('dcq:review:view:' + c9Qc.id);
ok(!!lastModal && lastModal.title === '质控记录 · ' + c9Qc.id && lastModal.body.indexOf('字段及关联记录一致，同意通过') >= 0 &&
   /通过<\/span>/.test(lastModal.body) && /质控人：/.test(lastModal.body) && /质控时间：/.test(lastModal.body) &&
   !/id="dcqf-rv-note"/.test(lastModal.body) && /modal:close/.test(lastModal.footer),
  '「查看」打开只读质控记录：显示结论、意见、质控人、质控时间，无编辑框与驳回/通过按钮');
window.renderPage('dcq-course');
const row9Op = (pc.innerHTML.match(/<tr class="[^"]*" data-dcq-row="DC-20261015-0009"[\s\S]*?<\/tr>/) || [''])[0];
ok(/data-qc="dcq:review:view:DC-20261015-0009"[^>]*>查看<\/a>/.test(row9Op) && !/dcq:review:qc:DC-20261015-0009/.test(row9Op),
  '通过后列表操作列从「质控」变为「查看」');
ok(D.reviewCourse(c9Qc.id, { to: '校验通过', note: '重复提交' }).ok === false, '已通过记录不可重复审核通过');
/* 系统复校发现新的阻塞问题后，自动退回需重新审核；上一轮人工通过意见保留为历史 */
c9Qc.anesMode = '';
D.reconcile(c9Qc);
ok(c9Qc.qcState === '需重新审核' && c9Qc.reauditSource === 'system' && /^系统校验发现/.test(c9Qc.reauditNote) &&
   c9Qc.qcResult === '通过' && c9Qc.qcOpinion === '字段及关联记录一致，同意通过',
  '已通过记录出现新的阻塞项时由系统退回需重新审核；系统原因与上一轮人工意见互不覆盖');
D.reset();

/* ==================== J. 质量评分整体移除 ==================== */
D.reset();
D.reconcileAll();
ok(D.courses().every(c => !Object.prototype.hasOwnProperty.call(c, 'score')) && typeof D.scoreOf === 'undefined', '复校与评分字段彻底解耦：不再写入或计算质量评分');
blobLog = []; createdEls = [];
D.rejectCourse('DC-20261015-0009', '请核对用药关联后重新提交');
window.renderPage('dcq-course');
click('dcq:export:pending');
const pendingCsv = blobLog[blobLog.length - 1] || '';
const pendingHeader = pendingCsv.split('\n')[0].replace(/^\uFEFF/, '');
ok(pendingCsv.indexOf('DC-20261015-0009') >= 0 && pendingCsv.indexOf('请核对用药关联后重新提交') >= 0, 'D4 待质控导出保留人工质控意见');
ok(pendingHeader.indexOf('质控意见') >= 0 && pendingHeader.indexOf('质量评分') < 0 && pendingHeader.split(',').length === 20,
  'D4 待质控导出共 20 列：移除质量评分、新增质控意见');
D.reset();

/* 重置演示数据 */
D.reset();
ok(D.courses().length === 12 && D.templates().length === 11 && D.links().length === 11, '重置演示数据恢复初始种子');

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
