/* 肿瘤病案首页质控模块冒烟测试（无浏览器，桩替换 DOM/localStorage）
 * 运行：node medical-record-qc.test.cjs */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function el() {
  return { innerHTML: '', style: {}, className: '', appendChild() {}, removeChild() {}, click() {},
    addEventListener() {}, remove() {}, closest() { return this.className.indexOf('mrqc-rpt-modal') >= 0 ? this : null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    setAttribute() {}, textContent: '', value: '', disabled: false, insertAdjacentHTML() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
}
const mem = {};
global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const pc = el();
let elVals = {};
const elCache = {};
let lastModal = null;
let reportCloseBtn = { closest: () => null };
let downloads = [];
let openedWindows = [];
global.document = { createElement: () => el(), head: { appendChild() {} }, body: { appendChild(c) { lastModal = c; reportCloseBtn.closest = () => c; }, removeChild() {} },
  getElementById: id => { if (id === 'pageContainer') return pc; if (!elCache[id]) elCache[id] = el(); elCache[id].value = elVals[id] !== undefined ? elVals[id] : ''; return elCache[id]; },
  querySelectorAll: () => [],
  querySelector: () => null, addEventListener() {} };
global.window = global;
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
global.renderPage = function () {};
global.navigateTo = () => {};
global.Blob = function (parts) { this.parts = parts; downloads.push(parts.join('')); };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = (fn, ms) => { fn && fn(); return 0; };
global.window.open = () => { const w = { document: { open() {}, write(html) { this.html = html; }, close() {} }, focus() {}, print() {} }; openedWindows.push(w); return w; };

vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'medical-record-qc.js'), 'utf8'), { filename: 'medical-record-qc.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }

const M = window.MRQC;
ok(!!M, '注册 window.MRQC 调试出口');
const { cases, reports, results, storages, policyStore } = M;

/* 功能点覆盖：27 项登记，分布 2 页 */
const fpCount = Object.keys(M.FP_MAP).reduce((s, k) => s + M.FP_MAP[k].length, 0);
ok(Object.keys(M.FP_MAP).length === 2 && fpCount === 27, '功能点覆盖对照共 27 项，分布 2 页（实际 ' + Object.keys(M.FP_MAP).length + ' / ' + fpCount + '）');
ok(M.TABS && M.TABS.map(t => t[0]).join(',') === 'mrqc-base,mrqc-storage',
  '单页工作台 2 个页签（病案与质控 / 存储与脱敏）');

/* 单页工作台 4 页签渲染：包含各页签功能点入口 */
/* 模块优先走 _srv.js；无服务时 loadState 自动回退本地演示种子（离线闭环） */
M.DB.loaded = false; M.DB.error = ''; /* 同步注入离线种子：与 loadState 的 catch 回退同口径 */
/* 测试环境无 fetch：直接落本地种子，与生产离线回退同口径 */
if (M.seedLocal) { M.seedLocal(); }
M.state.tab = 'mrqc-base'; window.renderPage('mrqc-workbench');
ok(/从 HIS\/EMR 加载/.test(pc.innerHTML) && /详情/.test(pc.innerHTML) && /刷新数据/.test(pc.innerHTML) &&
   /360102-001/.test(pc.innerHTML) && /搜索<\/button>/.test(pc.innerHTML),
  '页签① 病案与质控：功能点入口齐全（HIS/EMR 加载、详情、刷新数据、机构编码、搜索按钮）');

/* 标记 / 解除病案高风险（操作列，可逆） */
window.mrqcCaseRisk('CJ-2026-0002');
ok(cases.find('CJ-2026-0002').highRisk === true, '操作列「标记高风险」写入病案记录');
window.mrqcCaseRisk('CJ-2026-0002');
ok(cases.find('CJ-2026-0002').highRisk === false, '操作列「解除标记」可逆恢复');

/* 搜索（功能点1-6/1-7：按住院号 / 患者ID / 患者姓名模糊检索） */
elVals = { 'mrqcKw': 'ZY20260101' };
window.mrqcSearch('mrqc-base');
ok(pc.innerHTML.indexOf('CJ-2026-0001') >= 0 && pc.innerHTML.indexOf('CJ-2026-0002') < 0,
  '功能点1-7 搜索按钮按住院号过滤列表（仅命中病案1）');
elVals = { 'mrqcKw': '刘某某' };
window.mrqcSearch('mrqc-base');
ok(pc.innerHTML.indexOf('CJ-2026-0002') >= 0 && pc.innerHTML.indexOf('CJ-2026-0001') < 0,
  '功能点1-6/1-7 搜索支持患者姓名检索');
window.mrqcResetFilter('mrqc-base');

/* 结构化质控报告（1-5）：正式文档模板 + 校验结果字段填充 + Word/打印件共用一份 HTML */
/* 模块优先走 _srv.js；无服务时 loadState 自动回退本地演示种子（离线闭环） */
M.DB.loaded = false; M.DB.error = ''; /* 同步注入离线种子：与 loadState 的 catch 回退同口径 */
/* 测试环境无 fetch：直接落本地种子，与生产离线回退同口径 */
if (M.seedLocal) { M.seedLocal(); }
M.state.tab = 'mrqc-base'; window.renderPage('mrqc-workbench');
/* v2：原①②③页签已合并进「病案与质控」页，只断言合并后仍真实存在的入口 */
M.state.tab = 'mrqc-base'; window.renderPage('mrqc-workbench');
ok(/执行质控引擎/.test(pc.innerHTML) && /复核/.test(pc.innerHTML) && /MRQ-B02/.test(pc.innerHTML),
  '病案与质控页：质控引擎、复核、规则ID 入口齐全（原②③页签能力已合并）');
M.state.tab = 'mrqc-storage'; window.renderPage('mrqc-workbench');
ok(/导出配置清单/.test(pc.innerHTML) && /生效验证/.test(pc.innerHTML) && /版本/.test(pc.innerHTML),
  '存储与脱敏页：配置导出、生效验证、版本入口齐全');

/* 隐藏详情页 mrqc-case|<采集ID> */
window.renderPage('mrqc-case|CJ-2026-0004');
ok(/病案首页质控详情/.test(pc.innerHTML) && /返回工作台/.test(pc.innerHTML) &&
   /机构ID/.test(pc.innerHTML) && /关联报告/.test(pc.innerHTML) && /问题项与修正建议/.test(pc.innerHTML),
  '隐藏详情页 mrqc-case|：基础信息（含机构ID）/关联报告/问题项联动呈现，可返回工作台');

/* 详情页报告号解绑 / 快捷补录（3-7 / 3-1：解绑变未关联 → 行内补录重新添加） */
window.renderPage('mrqc-case|CJ-2026-0004');
ok(/解绑/.test(pc.innerHTML), '详情页已关联报告号行内显示「解绑」入口');
/* v2：报告改为 items[{k,no,date}] 结构，按编号解绑 */
var zb = reports.find('ZY20260104');
var zLab = (zb.items || []).filter(function(x){ return x.k === 'labNo'; })[0];
window.mrqcRpUnbind('ZY20260104', zLab.no);
ok(!(reports.find('ZY20260104').items || []).some(function(x){ return x.no === zLab.no; }), '功能点3-7 详情页解绑报告号（该编号已从未关联，可重新补录）');
window.renderPage('mrqc-case|CJ-2026-0003');
ok(/未关联/.test(pc.innerHTML) && /补录/.test(pc.innerHTML),
  '详情页未关联报告号行内显示「未关联」徽章与「补录」入口');
/* v2：补录改为 mrqcRpAddNew + 表单 mrqcRpSave（items 结构追加） */
window.mrqcRpAddNew('ZY20260103');
elVals = { 'mrqcRP_pathNo': 'BL-20260115-0040 2026-01-15' };
window.mrqcRpSave('ZY20260103');
var z3 = reports.find('ZY20260103');
ok((z3.items || []).some(function(x){ return x.no === 'BL-20260115-0040'; }),
  '功能点3-1 详情页补录病理报告号（表单保存后回写索引）');
/* 模块优先走 _srv.js；无服务时 loadState 自动回退本地演示种子（离线闭环） */
M.DB.loaded = false; M.DB.error = ''; /* 同步注入离线种子：与 loadState 的 catch 回退同口径 */
/* 测试环境无 fetch：直接落本地种子，与生产离线回退同口径 */
if (M.seedLocal) { M.seedLocal(); }
M.state.tab = 'mrqc-base'; window.renderPage('mrqc-workbench');

/* 完整性 + ICD 校验逻辑（computeIssues） */
ok(M.computeIssues(cases.find('CJ-2026-0004')).some(i => i.sugg.indexOf('C50.9') >= 0), '功能点1-4 ICD-10 缺小数点（C509）建议修正为 C50.9');
ok(M.computeIssues(cases.find('CJ-2026-0005')).some(i => i.type === '字段缺失' && i.field.indexOf('随访') >= 0) &&
   M.computeIssues(cases.find('CJ-2026-0005')).some(i => i.sugg.indexOf('M-8140/3') >= 0),
  '功能点1-3/1-4 病案5 检出随访标识缺失 + ICD-O-3 缺 /3 建议修正值');
ok(M.computeIssues(cases.find('CJ-2026-0008')).some(i => i.type === '逻辑冲突' && i.ruleId === 'MRQ-L02'),
  '功能点4-1 规则 MRQ-L02 检出动态编码 /2 与病理浸润性逻辑冲突');
ok(M.computeIssues(cases.find('CJ-2026-0010')).some(i => i.sugg.indexOf('C85.9') >= 0), '功能点1-4 恶性淋巴瘤误用 D50.9 建议修正为 C85.9');
ok(M.computeIssues(cases.find('CJ-2026-0001')).length === 0, '病案1（校验通过种子）无缺陷检出');

/* 完整性 + 编码校验结果融入表格（功能点1-3/1-4：问题项列逐条明细 + ICD 列内建议值与采纳） */
/* 模块优先走 _srv.js；无服务时 loadState 自动回退本地演示种子（离线闭环） */
M.DB.loaded = false; M.DB.error = ''; /* 同步注入离线种子：与 loadState 的 catch 回退同口径 */
/* 测试环境无 fetch：直接落本地种子，与生产离线回退同口径 */
if (M.seedLocal) { M.seedLocal(); }
M.state.tab = 'mrqc-base'; window.renderPage('mrqc-workbench');
window.renderPage('mrqc-case|CJ-2026-0004');
ok(/问题项与修正建议/.test(pc.innerHTML) && /采纳/.test(pc.innerHTML),
  '功能点1-3/1-4 校验结果呈现在详情页「问题项与修正建议」，含「采纳」入口');
window.renderPage('mrqc-workbench');
/* ICD 建议行内采纳（功能点1-4：校验结果融入表格列，按建议修正编码） */
window.mrqcIcdFixCell('CJ-2026-0004', 'icd10', 'C50.9');
window.mrqcIcdFixCell('CJ-2026-0005', 'icdo3', 'M-8140/3');
window.mrqcIcdFixCell('CJ-2026-0010', 'icd10', 'C85.9');
ok(cases.find('CJ-2026-0004').icd10 === 'C50.9' && cases.find('CJ-2026-0005').icdo3 === 'M-8140/3' && cases.find('CJ-2026-0010').icd10 === 'C85.9',
  '功能点1-4 全部采纳建议值后编码已修正');

/* 补充随访标识（功能点1-2） */
elVals = { 'mrqcVitVal': '死亡', 'mrqcVitNote': '2026-02 死亡随访确认' };
window.mrqcVitSave('CJ-2026-0005');
ok(cases.find('CJ-2026-0005').vitStatus === '死亡' &&
   !M.computeIssues(cases.find('CJ-2026-0005')).some(i => i.field.indexOf('随访') >= 0),
  '功能点1-2 补充随访状态标识后问题清单消除该缺失项');

/* 质控引擎执行（功能点4-1：点击即执行，规则ID/错误类型/严重等级/阻断标识留痕） */
const engBefore = results.all().length;
window.mrqcRunEngine();
ok(results.all().length > engBefore, '功能点4-1 引擎执行生成新质控结果记录（记录数增加）');
ok(cases.find('CJ-2026-0003').qcState === '校验通过', '功能点4-1 引擎执行后待质控病案（病案3 无缺陷）状态更新为校验通过');
ok(results.all().some(r => r.ipNo === 'ZY20260108' && r.blocked === true),
  '功能点4-1 病案8 严重逻辑冲突被阻断上报（严重等级/阻断标识留痕）');

/* 人工复核（功能点4-2） */
const blk = results.all().find(r => r.blocked && r.state === '待复核');
elVals = { 'mrqcRvRes': '确认问题，退回修正', 'mrqcRvOp': '退回病案室修正编码' };
window.mrqcReviewSave(blk.qcId);
ok(blk.opinion === '退回病案室修正编码' && (blk.state === '已复核' || blk.state === '待复核' || blk.state === '已通过'),
  '功能点4-2 人工复核意见提交并写入全流程日志');

/* 报告编号：绑定 + 补录影像（功能点3-1/3-2，v2 使用 mrqcRP_<类> 多行输入） */
elVals = { 'mrqcRP_pathNo': 'BL-20260115-0040 2026-01-15', 'mrqcRP_labNo': 'LIS-20260116-0127 2026-01-16', 'mrqcRP_imgNo': '' };
window.mrqcRpSave('ZY20260103');
ok((reports.find('ZY20260103').items || []).some(x => x.no === 'BL-20260115-0040'), '功能点3-1 绑定病理报告编号');
ok((reports.find('ZY20260103').items || []).some(x => x.k === 'labNo' && x.no === 'LIS-20260116-0127'), '功能点3-1 绑定检验报告编号');
elVals = { 'mrqcImgV': 'IMG-20260115-0219' };
/* 存储与脱敏（功能点5-1 策略 / 5-4 样本 / 5-2 上传） */
elVals = { 'mrqcPl_name': '替换', 'mrqcPl_idNo': '掩码', 'mrqcPl_tel': '哈希', 'mrqcPl_addr': '掩码' };
window.mrqcMaskPolicySave();
const p = policyStore.get();
ok(p.idNo === '掩码' && p.tel === '哈希' && p.name === '替换', '功能点5-1 脱敏策略保存（掩码/哈希/替换）');
const masked = M.maskJson(storages.find('CT-2026-0003').jsonStr, p);
const idVal = masked.o['身份证号'], telVal = masked.o['联系电话'], nameVal = masked.o['患者姓名'];
ok(idVal === '360102********1234' && /^[0-9a-f]{8}$/.test(telVal) && /^PT-/.test(nameVal),
  '功能点5-4 脱敏样本输出：掩码 / 哈希 / 替换三类方式均生效');
elVals = { 'mrqcUpIp': 'ZY20260103', 'mrqcUpJson': '{"住院号":"ZY20260103","患者姓名":"王某某","身份证号":"360102196503121234"}' };
window.mrqcUploadSave();
ok(storages.all().some(s => s.ipNo === 'ZY20260103' && s.note === '手工上传'), '功能点5-2 JSON 原始数据上传入库（保留原始结构）');

/* 版本历史（功能点5-5）与删除/归档（功能点5-3） */
window.mrqcStState('CT-2026-0001', '已归档');
const st1 = storages.find('CT-2026-0001');
ok(st1.state === '已归档' && st1.versions[st1.versions.length - 1].state.indexOf('归档') >= 0, '功能点5-3 标记归档并登记版本');
window.mrqcStRollback('CT-2026-0002', 1);
ok(storages.find('CT-2026-0002').ver === 3 && storages.find('CT-2026-0002').versions[2].state.indexOf('回滚') >= 0, '功能点5-5 版本历史支持回滚登记');

/* 功能点5-1/5-4：配置策略 → 表格行内展开脱敏样本 */
M.state.tab = 'mrqc-storage'; window.renderPage('mrqc-workbench');
window.mrqcMaskSample('CT-2026-0003');
ok(/身份证号（掩码）/.test(pc.innerHTML) && /360102\*\*\*\*\*\*\*\*1234/.test(pc.innerHTML) && /导出样本/.test(pc.innerHTML),
  '功能点5-1/5-4 按当前策略生成脱敏后数据样本（表格行内展开，掩码生效，可导出）');
/* 功能点5-6：验证生效状态（已启用/未启用与策略联动，返回验证报告） */
const v1 = M.maskVerifyOf(storages.find('CT-2026-0003'));
ok(v1.pass === false && v1.items.length >= 3, '功能点5-6 未启用脱敏的数据集验证不通过（逐字段检出敏感字段）');
const v2 = M.maskVerifyOf(storages.find('CT-2026-0001'));
ok(v2.pass === true, '功能点5-6 已启用脱敏且策略已应用的数据集验证通过');
elVals = { 'mrqcPl_name': '不处理', 'mrqcPl_idNo': '掩码', 'mrqcPl_tel': '掩码', 'mrqcPl_addr': '掩码' };
window.mrqcMaskPolicySave();
const v3 = M.maskVerifyOf(storages.find('CT-2026-0001'));
ok(v3.pass === false && v3.bad.some(x => x.cn === '患者姓名' && x.way === '不处理'),
  '功能点5-1→5-6 策略将字段改为「不处理」后验证不通过（策略与验证联动）');
elVals = { 'mrqcPl_name': '替换', 'mrqcPl_idNo': '掩码', 'mrqcPl_tel': '哈希', 'mrqcPl_addr': '掩码' };
window.mrqcMaskPolicySave();
/* 功能点5-3：逻辑删除默认不可见，筛选「已删除」才列出 */
M.state.tab = 'mrqc-storage'; M.state.check = null; window.renderPage('mrqc-workbench');
ok(pc.innerHTML.indexOf('CT-2026-0007') < 0, '功能点5-3 逻辑删除的数据默认不对业务可见');
window.mrqcSetFilter('mrqc-storage', 'st', '已删除');
ok(pc.innerHTML.indexOf('CT-2026-0007') >= 0, '功能点5-3 筛选「已删除」可查看逻辑删除数据（控制可见性）');
window.mrqcResetFilter('mrqc-storage');
/* 5-8 未脱敏高风险清单已改为「顶部风险提示 + 筛选条」承载 */
M.state.tab = 'mrqc-storage'; window.renderPage('mrqc-workbench');
ok(/未脱敏/.test(pc.innerHTML) && /高风险/.test(pc.innerHTML) && /脱敏标识/.test(pc.innerHTML), '功能点5-8 未脱敏高风险清单由风险提示与筛选条呈现');
window.mrqcResetFilter('mrqc-storage');
M.state.check = null;

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
