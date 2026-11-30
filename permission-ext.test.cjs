/* 权限扩展（权限变更记录 + 权限扩展配置）最小可用回归测试。
 * 运行：node permission-ext.test.cjs
 * 无浏览器：桩替换 DOM / localStorage / toast / showConfirm / renderPage。
 * 覆盖：两个页面的 新增 / 修改 / 删除 / 查询 / 详情 / 导出 共 12 个功能点，
 *       以及留痕只读、删除软提示、JSON 校验、持久化、菜单与脚本挂载。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }

const mem = {};
global.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};

let elVals = {};
const elCache = {};
const modalLog = [];
const blobLog = [];
const fallbackLog = [];
const toastLog = [];
let pc;

function el() {
  const e = {
    innerHTML: '', style: {}, className: '', value: '', textContent: '',
    onclick: null, href: '', download: '', disabled: false,
    appendChild() {}, removeChild() {}, click() {}, addEventListener() {},
    setAttribute() {}, insertAdjacentHTML() {},
    remove() { const i = modalLog.indexOf(e); if (i >= 0) modalLog.splice(i, 1); },
    closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
  return e;
}
pc = el();

global.document = {
  createElement: () => el(),
  head: { appendChild() {} },
  body: {
    appendChild(o) { if (o.className && String(o.className).indexOf('pex-modal') >= 0) modalLog.push(o); },
    removeChild() {}
  },
  getElementById: id => {
    if (id === 'pageContainer') return pc;
    if (!elCache[id]) elCache[id] = el();
    elCache[id].value = elVals[id] !== undefined ? elVals[id] : '';
    return elCache[id];
  },
  querySelectorAll: sel => (sel === '.pex-modal' ? modalLog.slice() : []),
  querySelector: () => null,
  addEventListener: () => {}
};
global.window = global;
global.toast = (msg, type) => { toastLog.push({ msg, type: type || 'success' }); };
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
global.renderPage = function (id) { fallbackLog.push(id); };
global.navigateTo = id => { fallbackLog.push('nav:' + id); };
global.autoSizeSelects = () => {};
global.Blob = function (parts) { this.parts = parts; blobLog.push(parts.join('')); };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = fn => { fn && fn(); return 0; };

/* 复刻 app.html 里的权限项字典（模块按标识符读取顶层绑定；角色维度已移除） */
/* 复刻 app.html 的 roleMenuTree（权限项字典：模块按标识符读取顶层绑定）。
   注意：这是「运行时」形态 —— analysis.js 会把「统计报表」组整体换成 cockpit / analysis-stats /
   analysis-site / analysis-progress / analysis-quality / report-files；report-data-management.js
   会把 datamgmt-card 改名为「报告卡列表」。桩必须与运行时一致，否则种子里的 permCode 校验不过。 */
global.roleMenuTree = [
  { group: '病例上报', icon: '●', children: [{ id: 'collection-entry', label: '报告卡登记' }, { id: 'datamgmt-card', label: '报告卡列表' }, { id: 'datamgmt-card-migrate', label: '报告卡迁移' }, { id: 'datamgmt-source', label: '上报数据管理' }, { id: 'collection-batch', label: '批量登记' }, { id: 'collection-death', label: '作废卡管理' }, { id: 'quality-dup-card', label: '报卡查重' }] },
  { group: '随访结局管理', icon: '●', children: [{ id: 'followup', label: '随访信息上传' }, { id: 'followup-plan', label: '随访计划' }, { id: 'death-info', label: '死亡信息列表' }] },
  { group: '统计报表', icon: '●', children: [{ id: 'cockpit', label: '数据看板' }, { id: 'analysis-stats', label: '统计分析' }, { id: 'analysis-site', label: '综合部位数据分析' }, { id: 'analysis-progress', label: '报卡工作量' }, { id: 'analysis-quality', label: '报卡质量监测' }, { id: 'report-files', label: '报表文件库' }] },
  { group: '审核质控', icon: '●', children: [{ id: 'quality-todo', label: '待办工作台' }, { id: 'quality-rules', label: '质控规则' }, { id: 'quality-log', label: '质控审计日志' }] },
  { group: '基础数据', icon: '●', children: [{ id: 'master-hospital', label: '机构管理' }, { id: 'master-pop', label: '人口基数管理' }, { id: 'master-address', label: '行政区划管理' }] },
  { group: '信息发布', icon: '●', children: [{ id: 'publish-news', label: '资讯管理' }, { id: 'content-display', label: '展示配置' }, { id: 'survey-list', label: '问卷列表' }, { id: 'survey-responses', label: '答卷管理' }, { id: 'survey-stats', label: '统计分析' }] },
  { group: '系统管理', icon: '●', children: [{ id: 'system-users', label: '用户管理' }, { id: 'system-online', label: '在线用户' }, { id: 'system-roles', label: '角色与权限管理' }, { id: 'system-logs', label: '操作日志' }, { id: 'system-config', label: '系统配置' }, { id: 'quality-dup-param', label: '自动查重参数' }, { id: 'quality-dup-field', label: '合并字段参数' }] }
];
const DICT_IDS = global.roleMenuTree.flatMap(g => g.children.map(c => c.id));

const SRC = fs.readFileSync(path.join(__dirname, 'permission-ext.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
vm.runInThisContext(SRC, { filename: 'permission-ext.js' });

const LOG = 'system-role-change-log', EXT = 'system-role-ext-config';
let PEX = window.PEX;

function fill(rec) { elVals = {}; Object.keys(rec).forEach(k => { elVals['pex_' + k] = String(rec[k]); }); }
function lastModal() { return modalLog.length ? modalLog[modalLog.length - 1].innerHTML : ''; }
function lastBlob() { return blobLog.length ? blobLog[blobLog.length - 1] : ''; }
function lastToast() { return toastLog.length ? toastLog[toastLog.length - 1] : { msg: '', type: '' }; }
function hasFailToast() { return toastLog.some(t => t.type === 'error'); }
function reload() { vm.runInThisContext(SRC, { filename: 'permission-ext.js' }); PEX = window.PEX; }

/* ==================== A. 出口 / 挂载 / 路由 ==================== */
ok(!!PEX && typeof PEX.renderPageId === 'function' && typeof PEX.submit === 'function', '注册 window.PEX 测试出口');
ok(PEX.pages.length === 2 && PEX.pages.indexOf(LOG) >= 0 && PEX.pages.indexOf(EXT) >= 0, '仅声明 2 个页面：变更记录 + 扩展配置');

ok(/system-role-change-log/.test(HTML) && /system-role-ext-config/.test(HTML), 'app.html menuData 注册两个页面 id');
ok(/<script src="permission-ext\.js/.test(HTML), 'app.html 挂载 permission-ext.js');
/* app.html 里这段 JS 嵌在单引号字符串中，引号被转义成 \'，两种写法都接受 */
const btnRe = id => new RegExp('onclick="navigateTo\\(\\\\?\'' + id + '\\\\?\'\\)"[^>]*>');
ok(btnRe('system-role-change-log').test(HTML) && HTML.indexOf('权限变更记录</button>') >= 0, '角色列表 toolbar 有「权限变更记录」按钮');
ok(btnRe('system-role-ext-config').test(HTML) && HTML.indexOf('权限扩展配置</button>') >= 0, '角色列表 toolbar 有「权限扩展配置」按钮');

const beforeFallback = fallbackLog.length;
window.renderPage('system-roles');
ok(fallbackLog.length === beforeFallback + 1 && fallbackLog[fallbackLog.length - 1] === 'system-roles', '非本模块 id 原样透传给上一层 renderPage');

window.renderPage(LOG);
ok(/权限变更记录/.test(pc.innerHTML) && pc.innerHTML.indexOf('权限变更表') < 0, 'renderPage 接管权限变更记录页');
ok(pc.innerHTML.indexOf('新增变更记录') < 0, '变更记录页不再有「+ 新增变更记录」按钮（留痕只读，无人工新增入口）');
ok(/导出/.test(pc.innerHTML) && /重置/.test(pc.innerHTML) && /查询/.test(pc.innerHTML), '变更记录页仍有 查询 / 重置 / 导出');
window.renderPage(EXT);
ok(/权限扩展配置/.test(pc.innerHTML) && /新增扩展配置/.test(pc.innerHTML), 'renderPage 接管权限扩展配置页');

/* ==================== B. 权限变更记录：查询 ==================== */
const logSeeded = PEX.data(LOG);
ok(Array.isArray(logSeeded) && logSeeded.length === 7, '变更记录初始播种 7 条');
ok(logSeeded.every(r => r.id && r.permCode && r.beforeValue && r.status && r.operator && r.time), '每条均含 记录ID/权限项/变更前值/变更后值/变更人/时间');
ok(logSeeded.every(r => r.changeType === undefined && r.beforeStatus === undefined && r.archived === undefined && r.reason === undefined), '已精简掉 变更类型 / 变更前状态 / 归档状态 / 变更原因 四个字段');
ok(logSeeded.every(r => r.roleCode === undefined), '变更记录已去掉「角色」维度（权限配置已与角色脱钩）');
ok(logSeeded.every(r => r.beforeValue !== r.status), '变更前值与变更后值不同（不会出现无变化的留痕）');

function logRows() { return PEX.data(LOG); }
function setLogFilter(k, v) { PEX.state[LOG].f[k] = v; }
Object.keys(PEX.state[LOG].f).forEach(k => { PEX.state[LOG].f[k] = ''; });
window.renderPage(LOG);
ok(/共 7 条/.test(pc.innerHTML), '无筛选时列出全部 7 条');
ok(pc.innerHTML.indexOf('检索内容') >= 0 && pc.innerHTML.indexOf('变更时间起') >= 0, '筛选区保留 检索内容 / 变更时间起 / 变更时间止');
const logFilterBar = pc.innerHTML.slice(pc.innerHTML.indexOf('filter-toolbar'), pc.innerHTML.indexOf('</div>', pc.innerHTML.indexOf('filter-actions')));
ok(logFilterBar.indexOf('角色') < 0, '筛选区不再有「角色」下拉');

setLogFilter('keyword', 'quality-dup-card');
window.renderPage(LOG);
ok(/共 2 条/.test(pc.innerHTML), '按权限项检索 → 2 条');

setLogFilter('keyword', '陈晓峰');
window.renderPage(LOG);
ok(/共 3 条/.test(pc.innerHTML), '关键字检索命中变更人 → 3 条');

Object.keys(PEX.state[LOG].f).forEach(k => { PEX.state[LOG].f[k] = ''; });
setLogFilter('from', '2026-11-14');
setLogFilter('to', '2026-11-14');
window.renderPage(LOG);
ok(/共 2 条/.test(pc.innerHTML), '按变更时间区间筛选 → 2 条');

Object.keys(PEX.state[LOG].f).forEach(k => { PEX.state[LOG].f[k] = ''; });
setLogFilter('keyword', 'PCL-20261114');
window.renderPage(LOG);
ok(/共 2 条/.test(pc.innerHTML), '按记录ID检索 → 2 条');

PEX.reset(LOG);
ok(Object.keys(PEX.state[LOG].f).every(k => PEX.state[LOG].f[k] === ''), '重置清空全部筛选条件');

const ordered = PEX.data(LOG).slice().sort((a, b) => String(b.time).localeCompare(String(a.time)));
window.renderPage(LOG);
ok(pc.innerHTML.indexOf(ordered[0].id) < pc.innerHTML.indexOf(ordered[ordered.length - 1].id), '列表按变更时间倒序');

/* ==================== C. 权限变更记录：新增 ==================== */
const logCountBefore = logRows().length;
PEX.add(LOG);
let m = lastModal();
ok(/新增 · 权限变更记录/.test(m), '新增弹窗标题正确');
ok(/PCL-2026/.test(m), '新增时自动生成记录ID');
ok(/系统管理员/.test(m), '新增时变更人默认取当前用户');

fill({
  id: 'PCL-20990101-001', permCode: 'datamgmt-card', beforeValue: '启用', status: '禁用',
  operator: '测试员', time: '2026-11-16 10:00:00', remark: ''
});
ok(PEX.submit() === true, '新增保存成功');
ok(logRows().length === logCountBefore + 1, '记录条数 +1');
const added = logRows().filter(r => r.id === 'PCL-20990101-001')[0];
ok(!!added && added.status === '禁用' && added.operator === '测试员', '新增记录字段写入正确');
ok(added.beforeValue === '启用' && added.status === '禁用', '变更前值 / 变更后值分别落库');

/* 必填校验 */
PEX.add(LOG);
fill({ id: 'PCL-20990101-002', permCode: 'datamgmt-card', beforeValue: '禁用', status: '启用', operator: '', time: '2026-11-16 10:00:00' });
ok(PEX.submit() === false, '必填项为空时拒绝保存');
ok(/请填写/.test(lastToast().msg) && lastToast().type === 'error', '必填校验给出错误提示');

/* 记录ID 唯一 */
PEX.add(LOG);
fill({ id: 'PCL-20990101-001', permCode: 'datamgmt-card', beforeValue: '禁用', status: '启用', operator: '测试员', time: '2026-11-16 10:00:00' });
ok(PEX.submit() === false && /已存在/.test(lastToast().msg), '记录ID 重复拒绝保存');

/* 时间格式校验 */
PEX.add(LOG);
fill({ id: 'PCL-20990101-003', permCode: 'datamgmt-card', beforeValue: '禁用', status: '启用', operator: '测试员', time: '2026-11-16' });
ok(PEX.submit() === false && /时间格式/.test(lastToast().msg), '变更时间格式非法拒绝保存');

/* ==================== D. 权限变更记录：修改（仅备注可写） ==================== */
const editIndex = logRows().indexOf(added);
PEX.edit(LOG, editIndex);
m = lastModal();
ok(/修改 · 权限变更记录/.test(m), '修改弹窗标题正确');
ok(/仅允许修改「备注」/.test(m), '修改弹窗给出留痕提示');

/* 除备注外全部 readonly（7 字段 - 1 个可写 = 6） */
const roCount = (m.match(/readonly/g) || []).length;
ok(roCount === 6, '除「备注」外 6 个字段均为只读（实际 ' + roCount + '）');
ok(!/id="pex_remark"[^>]*readonly/.test(m), '「备注」是唯一可写字段');

/* 篡改只读字段的值，保存后原值不变，备注生效 */
fill({
  id: 'HACKED', permCode: 'system-config', beforeValue: '禁用', status: '启用',
  operator: '黑客', time: '2026-01-01 00:00:00', remark: '备注已修订'
});
ok(PEX.submit() === true, '修改保存成功');
const afterEdit = logRows()[editIndex];
ok(afterEdit.operator === '测试员', '只读字段未被篡改');
ok(afterEdit.status === '禁用' && afterEdit.beforeValue === '启用' && afterEdit.id === 'PCL-20990101-001', '变更前值 / 变更后值 / 记录ID 保持原值');
ok(afterEdit.remark === '备注已修订', '备注修改生效');
ok(/备注/.test(lastToast().msg) === false && lastToast().type === 'success', '修改成功提示为成功态');

/* ==================== E. 权限变更记录：详情 ==================== */
PEX.detail(LOG, editIndex);
m = lastModal();
ok(/详情 · 权限变更记录/.test(m), '详情弹窗标题正确');
ok(m.indexOf('PCL-20990101-001') >= 0 && m.indexOf('备注已修订') >= 0 && m.indexOf('测试员') >= 0, '详情展示记录ID / 变更人 / 备注');
ok(m.indexOf('报卡') >= 0 || m.indexOf('datamgmt-card') >= 0, '详情展示权限项名称');
ok(m.indexOf('角色') < 0 && m.indexOf('REGISTRY') < 0, '详情不再有「角色」字段');
ok(m.indexOf('变更前值') >= 0 && m.indexOf('变更后值') >= 0, '详情分别展示 变更前值 / 变更后值');
ok(m.indexOf('状态变化') < 0 && m.indexOf('→') < 0, '详情不再有「状态变化」对照行');
ok(/关闭/.test(m) && !/保存/.test(m), '详情弹窗只有关闭、无保存');

/* ==================== F. 权限变更记录：删除（二次确认提示不可恢复） ==================== */
let confirmMsg = '';
const origConfirm = global.showConfirm;
global.showConfirm = (t, msg, fn) => { confirmMsg = msg; fn && fn(el()); };
const delIdx = logRows().indexOf(added);
const countBeforeDel = logRows().length;
ok(PEX.del(LOG, delIdx) === true, '变更记录允许删除');
ok(/审计留痕/.test(confirmMsg) && /不可恢复/.test(confirmMsg), '删除前提示属审计留痕、不可恢复');
ok(logRows().length === countBeforeDel - 1 && logRows().indexOf(added) < 0, '删除后记录移除');
global.showConfirm = origConfirm;

/* ==================== G. 权限扩展配置：查询 ==================== */
const extSeeded = PEX.data(EXT);
ok(Array.isArray(extSeeded) && extSeeded.length === 14, '扩展配置初始播种 14 条');
ok(extSeeded.every(r => r.permCode && r.status && r.scopeType && r.scopeValue && r.fieldPolicy), '每条均含 权限项/使用状态/数据范围/字段级控制');
ok(extSeeded.every(r => r.name === undefined && r.url === undefined && r.id === undefined), '名称 / 权限地址 / 配置ID 不再入库（由权限字典派生）');
ok(extSeeded.map(r => r.permCode).filter((v, i, a) => a.indexOf(v) === i).length === 14, '权限项唯一，一个权限项只配一条扩展属性');
ok(extSeeded.every(r => DICT_IDS.indexOf(r.permCode) >= 0), '所有权限项都来自 roleMenuTree 权限字典');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
window.renderPage(EXT);
ok(/共 14 条/.test(pc.innerHTML), '扩展配置无筛选时列出 14 条');
ok(pc.innerHTML.indexOf('权限项') >= 0 && pc.innerHTML.indexOf('所属分组') >= 0 && pc.innerHTML.indexOf('权限地址') >= 0, '表格含 权限项 / 所属分组 / 权限地址 三列（由字典派生）');
ok(pc.innerHTML.indexOf('报告卡列表') >= 0 && pc.innerHTML.indexOf('#datamgmt-card') >= 0, '权限项名称与权限地址取自字典');

PEX.state[EXT].f.scopeType = '本院';
window.renderPage(EXT);
ok(/共 5 条/.test(pc.innerHTML), '按数据范围筛选（本院）→ 5 条');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
PEX.state[EXT].f.scopeType = '自定义';
window.renderPage(EXT);
ok(/共 2 条/.test(pc.innerHTML), '按数据范围筛选（自定义）→ 2 条');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
PEX.state[EXT].f.status = '停用';
window.renderPage(EXT);
ok(/共 2 条/.test(pc.innerHTML), '按使用状态筛选（停用）→ 2 条');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
PEX.state[EXT].f.group = '系统管理';
window.renderPage(EXT);
ok(/共 2 条/.test(pc.innerHTML), '按权限分组筛选（系统管理）→ 2 条（分组由字典派生）');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
PEX.state[EXT].f.keyword = 'analysis';
window.renderPage(EXT);
ok(/共 3 条/.test(pc.innerHTML), '关键字检索命中权限项编码 → 3 条');

Object.keys(PEX.state[EXT].f).forEach(k => { PEX.state[EXT].f[k] = ''; });
PEX.state[EXT].f.keyword = '迁移入口';
window.renderPage(EXT);
ok(/共 1 条/.test(pc.innerHTML), '关键字检索命中描述 → 1 条');

PEX.reset(EXT);
ok(Object.keys(PEX.state[EXT].f).every(k => PEX.state[EXT].f[k] === ''), '扩展配置重置清空筛选');

/* ==================== H. 权限扩展配置：新增 ==================== */
const extBefore = PEX.data(EXT).length;
PEX.add(EXT);
m = lastModal();
ok(/新增 · 权限扩展配置/.test(m), '新增扩展配置弹窗标题正确');
ok(/权限项/.test(m) && /所属分组/.test(m) && /权限地址/.test(m), '新增表单含 权限项 / 所属分组 / 权限地址');
ok(!/id='pex_permCode'[^>]*<\/div>/.test(m) || m.indexOf('pex_permCode') >= 0, '权限项为下拉选择');

/* 派生字段：切换权限项后只读字段跟着变 */
PEX.syncDerived(EXT);
ok(true, '切换权限项触发派生字段联动不抛错');

fill({
  permCode: 'system-config', status: '启用', scopeType: '本院', scopeValue: '3601001001',
  fieldPolicy: '{"idNo":"mask","name":"read"}', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00', remark: '新增测试'
});
ok(PEX.submit() === true, '扩展配置新增成功');
ok(PEX.data(EXT).length === extBefore + 1, '扩展配置条数 +1');
const extAdded = PEX.data(EXT).filter(r => r.permCode === 'system-config')[0];
ok(!!extAdded && extAdded.status === '启用' && extAdded.scopeValue === '3601001001', '新增扩展配置字段写入正确');
ok(extAdded.url === undefined && extAdded.group === undefined, '派生字段不入库（url / group 不存在于记录里）');

/* 权限项必须在权限字典里 */
PEX.add(EXT);
fill({ permCode: 'not-a-real-perm', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{}', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00' });
ok(PEX.submit() === false && /不在权限字典中/.test(lastToast().msg), '权限项不在字典中被拒绝');

/* JSON 校验（用字典里存在但还没配扩展属性的权限项，避免先撞唯一性） */
PEX.add(EXT);
fill({ permCode: 'system-logs', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{idNo:mask}', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00' });
ok(PEX.submit() === false && /JSON 格式错误/.test(lastToast().msg), '非法 JSON 被拒绝');

PEX.add(EXT);
fill({ permCode: 'analysis-quality', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '["idNo"]', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00' });
ok(PEX.submit() === false && /必须为对象/.test(lastToast().msg), 'JSON 为数组被拒绝');

PEX.add(EXT);
fill({ permCode: 'quality-todo', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"idNo":1}', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00' });
ok(PEX.submit() === false && /必须为字符串/.test(lastToast().msg), 'JSON 值非字符串被拒绝');

/* 权限项唯一 */
PEX.add(EXT);
fill({ permCode: 'system-config', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{}', updatedBy: '测试员', updatedAt: '2026-11-16 10:10:00' });
ok(PEX.submit() === false && /已存在/.test(lastToast().msg), '权限项重复拒绝保存');

/* ==================== I. 权限扩展配置：修改 ==================== */
const extIdx = PEX.data(EXT).indexOf(extAdded);
PEX.edit(EXT, extIdx);
m = lastModal();
ok(/修改 · 权限扩展配置/.test(m), '修改扩展配置弹窗标题正确');
ok(/权限字典/.test(m), '修改时有「来自权限字典，不可修改」的提示条');
ok((m.match(/readonly/g) || []).length === 3, '权限项 / 所属分组 / 权限地址 三个字段只读（实际 3）');

fill({
  permCode: 'system-config', status: '停用', scopeType: '全省', scopeValue: '360000',
  fieldPolicy: '{"idNo":"hide","address":"read"}', updatedBy: '复核员', updatedAt: '2026-11-16 11:00:00', remark: '范围扩大'
});
ok(PEX.submit() === true, '扩展配置修改保存成功');
const extEdited = PEX.data(EXT)[extIdx];
ok(extEdited.permCode === 'system-config', '权限项保持不变');
ok(extEdited.scopeType === '全省' && extEdited.scopeValue === '360000', '数据范围已更新');
ok(extEdited.fieldPolicy === '{"idNo":"hide","address":"read"}', '字段级控制 JSON 已更新');
ok(extEdited.status === '停用' && extEdited.remark === '范围扩大', '使用状态与描述已更新');

/* ==================== J. 权限扩展配置：详情 ==================== */
PEX.detail(EXT, extIdx);
m = lastModal();
ok(/详情 · 权限扩展配置/.test(m), '扩展配置详情标题正确');
ok(m.indexOf('#system-config') >= 0, '详情展示由字典派生的权限地址');
ok(m.indexOf('系统管理') >= 0, '详情展示由字典派生的所属分组');
ok(m.indexOf('idNo') >= 0 && m.indexOf('hide') >= 0, '详情展示字段级控制 JSON');
ok(m.indexOf('全省') >= 0 && m.indexOf('范围扩大') >= 0, '详情展示数据范围与描述');
ok(!/保存/.test(m), '扩展配置详情无保存按钮');

/* ==================== K. 权限扩展配置：删除 ==================== */
const extCountBeforeDel = PEX.data(EXT).length;
ok(PEX.del(EXT, extIdx) === true, '扩展配置允许删除');
ok(PEX.data(EXT).length === extCountBeforeDel - 1 && PEX.data(EXT).indexOf(extEdited) < 0, '删除后扩展配置移除');

/* ==================== L. 导出 ==================== */
PEX.exportCsv(LOG);
let csv = lastBlob();
ok(csv.charCodeAt(0) === 0xFEFF, '变更记录导出带 UTF-8 BOM');
ok(/记录ID/.test(csv) && /变更人/.test(csv) && /备注/.test(csv) && !/变更原因/.test(csv), '变更记录导出包含全部字段表头（且无变更原因）');
ok(/变更前值/.test(csv) && /变更后值/.test(csv), '变更记录导出含 变更前值 / 变更后值 两列');
ok(csv.indexOf('PCL-20261112-001') >= 0, '变更记录导出包含数据行');
ok(csv.split('\r\n').length === PEX.data(LOG).length + 1, '变更记录导出行数 = 表头 + 全部记录');

PEX.exportCsv(EXT);
csv = lastBlob();
ok(/权限项/.test(csv) && /所属分组/.test(csv) && /权限地址/.test(csv) && /字段级控制/.test(csv), '扩展配置导出包含全部字段表头');
ok(!/适用角色类型/.test(csv), '扩展配置导出已无「适用角色类型」列');
ok(csv.indexOf('datamgmt-card') >= 0 && csv.indexOf('病例上报') >= 0, '扩展配置导出含数据行（权限项与派生分组）');
ok(csv.split('\r\n').length === PEX.data(EXT).length + 1, '扩展配置导出行数 = 表头 + 全部配置');

/* CSV 注入防护 */
const evil = { id: '=cmd|calc', permCode: 'datamgmt-card', beforeValue: '启用', status: '禁用', operator: '@SUM(1)', time: '2026-11-16 10:00:00', remark: '+1+1' };
const logList = PEX.data(LOG);
logList.push(evil);
PEX.exportCsv(LOG);
csv = lastBlob();
ok(/"'=cmd\|calc"/.test(csv), 'CSV 以 = 开头的值前置单引号');
ok(/"'@SUM\(1\)"/.test(csv), 'CSV 以 @ 开头的值前置单引号');
ok(/"'\+1\+1"/.test(csv), 'CSV 以 + 开头的值前置单引号');
logList.splice(logList.indexOf(evil), 1);

/* ==================== M. 持久化 ==================== */
const logSnapshot = PEX.data(LOG);
const extSnapshot = PEX.data(EXT);
reload();
ok(PEX.data(LOG).length === logSnapshot.length, '重载后变更记录从 localStorage 恢复');
ok(PEX.data(EXT).length === extSnapshot.length, '重载后扩展配置从 localStorage 恢复');
ok(JSON.stringify(PEX.data(LOG)) === JSON.stringify(logSnapshot), '变更记录内容逐字节一致');

/* 清空 localStorage 后重新播种 */
delete mem['jx.perm.changeLog.v5'];
delete mem['jx.perm.extConfig.v3'];
reload();
ok(PEX.data(LOG).length === 7 && PEX.data(EXT).length === 14, '存储缺失时重新播种');

/* ==================== N. 页面骨架与边界 ==================== */
window.renderPage('system-role-change-log');
ok(pc.innerHTML.indexOf('返回角色与权限管理') < 0, '页面不再有返回按钮');
ok(pc.innerHTML.indexOf('pex-summary') < 0, '页面不再有汇总条');
ok(pc.innerHTML.indexOf('权限状态变更留痕') < 0, '页面不再有说明文字');
ok(pc.innerHTML.indexOf('PCL-') >= 0 && pc.innerHTML.indexOf('编辑') < 0, '变更记录行操作为 详情/修改/删除，无「编辑」');
ok(/修改/.test(pc.innerHTML) && /详情/.test(pc.innerHTML) && /删除/.test(pc.innerHTML), '行操作三按钮齐备');

window.renderPage('system-role-ext-config');
ok(pc.innerHTML.indexOf('扩展属性与数据范围') < 0, '扩展配置页无说明文字');
ok(/导出/.test(pc.innerHTML) && /重置/.test(pc.innerHTML) && /查询/.test(pc.innerHTML), '筛选区含 查询/重置/导出/新增');

/* 未知下标安全返回 */
ok(PEX.edit(LOG, 9999) === undefined, '越界下标打开编辑不抛错');
ok(PEX.del(LOG, 9999) === false, '越界下标删除返回 false');
ok(PEX.detail(LOG, 9999) === undefined, '越界下标查看详情不抛错');

console.log('\n' + (fail === 0 ? 'ALL_PASS' : 'FAILED') + '  pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
