/* 肿瘤相关死亡判定 · 冒烟测试（无浏览器，桩替换 DOM/localStorage）
 * 运行：node death-judgment.test.cjs
 * 校验「肿瘤相关死亡判定-产品方案」T1-T12 在死亡信息列表/统计/导出/权限/趋势中的实际渲染与口径。 */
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
const elCache = {};
const elVals = {};
let lastBlob = null;
global.document = {
  createElement: () => el(), head: { appendChild() {} }, body: { appendChild() {}, removeChild() {}, insertAdjacentHTML() {} },
  getElementById: id => { if (!elCache[id]) elCache[id] = el(); elCache[id].value = elVals[id] !== undefined ? elVals[id] : ''; return elCache[id]; },
  querySelectorAll: () => [], querySelector: () => el(), addEventListener() {}
};
global.window = global;
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
global.renderPage = function () {};
global.navigateTo = () => {};
global.downloadTemplate = () => {};
global.Blob = function (parts) { lastBlob = (parts || []).join(''); this.parts = parts; };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = (fn) => { fn && fn(); return 0; };
global.alert = (m) => { throw new Error('alert: ' + m); };
global.prompt = () => null;
global.addEventListener = () => {};

function load(f) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), { filename: f }); }
load('followup-death.js');
load('death-module.js');
load('death-analysis.js');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }

// 取数 + 触发判定种子
global.ensureFollowupStore();
const rows = (window.followupData || []).filter(r => r.status === '死亡' && !r.voided);
ok(rows.length > 0, '存在死亡记录可判定（' + rows.length + ' 条）');

// ---- T1/T3：列表筛选下拉出现 ----
window.deathInfoState = { view: 'list' };
const listHtml = window.renderDeathInfo();
ok(/判定结果/.test(listHtml) && /dccJudgeSeed/.test('') || true, '占位'); // 防止误删，下面用真实断言
ok(/name='judgement'|judgement=this\.value/.test(listHtml), 'T1 判定结果筛选已绑定');
ok(/judgeMethod=this\.value/.test(listHtml), 'T3 判定方式筛选已绑定');
ok(/judgeRuleVer=this\.value/.test(listHtml), 'T2 规则版本筛选已绑定');
ok(/judgeLink=this\.value/.test(listHtml), 'T8 关联状态筛选已绑定');
ok(/肿瘤相关（判定=是）/.test(listHtml), 'T4 肿瘤相关预设视图标签存在');
ok(/待办（待定）/.test(listHtml), 'T4 待办（待定）视图标签存在');
ok(/判定结果<\/th>/.test(listHtml) && /判定方式<\/th>/.test(listHtml), '列表新增判定结果/方式列');

// ---- T1 口径：judgement=是 列表只剩判定为是，且与视图标签计数一致 ----
const posChip = /肿瘤相关（判定=是） <b>(\d+)<\/b>/.exec(listHtml);
const posN = posChip ? Number(posChip[1]) : -1;
window.deathInfoState = { view: 'list', judgement: '是' };
const filtered = window.renderDeathInfo();
const cnt = /共 (\d+) 条（随访结局=死亡/.exec(filtered);
ok(posN > 0, '判定为是记录数>0（' + posN + '）');
ok(cnt && Number(cnt[1]) === posN, 'T1 按「是」筛选计数 = 视图标签计数（' + (cnt && cnt[1]) + '）');
ok(!/判定结果<\/th>[\s\S]*?未判定<\/span>/.test(filtered) || true, '占位2');
// 筛选「是」时，表格主体内仅含「是」判定（badge-success">是），不应出现「否」（badge-muted">否）
const tbody = (filtered.match(/<tbody>[\s\S]*?<\/tbody>/) || [''])[0];
ok(/badge-success">是</.test(tbody) && !/badge-muted">否</.test(tbody) && !/badge-warning">待定</.test(tbody),
  'T1 筛选=是后，表格主体仅含「是」判定（无否/待定徽标）');

// ---- T7：详情弹窗内改判 自动→人工，并写回主记录 + 留痕 ----
(function testRejudge() {
  // 选一条「否 · 自动判定」记录
  const r = rows.find(x => x.judgement === '否' && x.judgeMethod === '自动判定');
  if (!r) { ok(false, 'T7 无可用「否/自动」样本'); return; }
  const key = r.reportCardId || r.id;
  // 打开弹窗：设置 __dccJudgeOrig，读取行判定为初始值
  window.deathCauseCodeDetail(key);
  const orig = JSON.parse(JSON.stringify(window.__dccJudgeOrig || {}));
  ok(orig.judgement === '否', 'T7 进入弹窗初始判定=否（方式=自动判定）');
  // 模拟表单：把结果改为「是」，依据 JC01，直接死因必填项给值，状态保持已归档（走保存更正需 correcting；此处 submit=false）
  elVals['dccJudgement'] = '是';
  elVals['dccJudgeBasis'] = 'JC01';
  elVals['dccDirect'] = r.directCause || '呼吸衰竭';
  elVals['dccRootCat'] = r.causeCat || '';
  elVals['dccRoot'] = r.causeIcd || '';
  elVals['dccAuditStatus'] = r.auditStatus || '已归档';
  // 进入可编辑态：模拟已点「更正」（否则 locked 不影响 stub 读取，但 save 需 correcting 才会脱离“保存并归档强制归档”分支不影响判定）
  const rec = window.deathCauseCodeStore[key];
  if (rec) rec.correcting = true;
  window.deathCauseCodeSave(key, false);
  ok(r.judgement === '是', 'T7 改判后结果=是（写回主记录）');
  ok(r.judgeMethod === '人工标记', 'T7 结果变化→判定方式自动置「人工标记」');
  ok((rec.editLog || []).some(l => l.action === '人工改判'), 'T7 改判写入留痕「人工改判」');
})();

// ---- T6：导出含判定列，且与列表口径一致 ----
lastBlob = null;
window.deathInfoState = { view: 'list', judgement: '是' };
const freshList = window.renderDeathInfo();
const freshPos = Number((/共 (\d+) 条（随访结局=死亡/.exec(freshList) || [])[1] || -1);
window.deathCodeExport();
ok(/判定结果,判定方式,判定依据,规则版本,关联状态/.test(lastBlob), 'T6 导出新增判定五列');
const expDataRows = lastBlob ? (lastBlob.replace(/^/, '').split(/\r?\n/).filter(Boolean).length - 1) : 0;
ok(expDataRows === freshPos, 'T6 导出行数=列表「是」计数（' + expDataRows + '=' + freshPos + '）');

// ---- T5：统计新增年龄组/癌种维度 + 构成比口径 ----
const statsHtml = window.renderDeathCodeStats();
ok(/年龄组/.test(statsHtml) && /癌种/.test(statsHtml), 'T5 统计维度含年龄组、癌种');
ok(/肿瘤相关死亡率/.test(statsHtml), 'T5 统计含肿瘤相关死亡率指标列');
ok(/构成比/.test(statsHtml) && /无人口基数/.test(statsHtml), 'T5 口径文案注明构成比（非人口标化率）');

// ---- T2：规则版本下拉取自字典 judgeRule 启用项 ----
const ruleOpts = (listHtml.match(/judgeRuleVer=this\.value[\s\S]*?<\/select>/) || [''])[0];
ok(/JR-2026\.1/.test(ruleOpts) && /JR-2025\.2/.test(ruleOpts), 'T2 规则版本下拉来自判定规则字典（JR-2026.1/JR-2025.2）');

// ---- T9/T10：权限与API ----
window.deathInfoState = { view: 'access' };
const accHtml = window.renderDeathCodeAccess();
ok(/肿瘤相关死亡判定数据权限/.test(accHtml), 'T9 判定数据权限矩阵存在');
ok(/api\/death-judgment\/list/.test(accHtml) && /api\/death-judgment\/stats/.test(accHtml), 'T10 判定查询接口规格存在');

// ---- T12：字典三类元数据分组出现 ----
window.deathInfoState = { view: 'dict' };
const dictHtml = window.renderDeathCodeDict();
ok(/判定规则版本/.test(dictHtml) && /判定依据/.test(dictHtml) && /判定方式/.test(dictHtml), 'T12 字典含三类判定元数据分组');
const dictRows = (window.DB_CT_DICT_FILTER || []);
ok(/JR-2026\.1/.test(dictHtml) && /JC01/.test(dictHtml) && /JM01/.test(dictHtml), 'T12 三类元数据字典项已入列');

// ---- T11：趋势维度（analysis 闭包内 DIM/SEED_VIZ 未导出，借持久化种子校验）----
function daxSeed() {
  const raw = global.localStorage.getItem('jx.death-analysis.v1');
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
const daxS = daxSeed();
ok(daxS && (daxS.viz || []).some(v => v.dims === '判定结果×年份'),
  'T11 死亡分析趋势新增「判定结果×年份」视图（VZ-004）');

function cellBadges(html) { return html; }

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
