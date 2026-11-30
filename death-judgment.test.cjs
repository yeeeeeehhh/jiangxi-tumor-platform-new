/* 肿瘤相关死亡判定 · 冒烟测试（无浏览器，桩替换 DOM/localStorage）
 * 运行：node death-judgment.test.cjs
 * 校验「肿瘤相关死亡判定-产品方案」T1-T10/T12 在死亡信息列表/统计/导出/权限/字典中的实际渲染与口径。 */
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
let lastBodyHtml = '';
global.document = {
  createElement: () => el(), head: { appendChild() {} },
  body: { appendChild() {}, removeChild() {}, insertAdjacentHTML(pos, html) { lastBodyHtml = html; } },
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
global.confirm = () => true;
global.prompt = () => null;
global.addEventListener = () => {};

function load(f) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), { filename: f }); }
load('followup-death.js');
load('death-module.js');

let pass = 0, fail = 0;
function judgeStateOf(r) {
  var j = r && r.judgement;
  if (!j) return '未判定';
  if (j === '待判定' || j === '待定') return '待判定';
  return '已判定';
}
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }

// 取数 + 触发判定种子
global.ensureFollowupStore();
const rows = (window.followupData || []).filter(r => r.status === '死亡' && !r.voided);
ok(rows.length > 0, '存在死亡记录可判定（' + rows.length + ' 条）');

// ---- T1/T3：判定结果与其它筛选统一放筛选栏下拉（无独立标签按钮），带计数 ----
window.deathInfoState = { view: 'list' };
const listHtml = window.renderDeathInfo();
ok(/judgement=this\.value/.test(listHtml), 'T1 判定结果筛选下拉已绑定（筛选栏内，交互统一）');
ok(/已判定/.test(listHtml) && /待判定/.test(listHtml) && /未判定/.test(listHtml), 'T1 判定结果下拉含三态：已判定 / 待判定 / 未判定');
ok(!/dccJudgeViewChips|>否 <b>/.test(listHtml), '已移除独立标签按钮（不再重复入口）');
ok(/judgeMethod=this\.value/.test(listHtml), 'T3 判定方式筛选已绑定');
ok(/judgeRuleVer=this\.value/.test(listHtml), 'T2 规则版本筛选已绑定');
ok(!/judgeLink=this\.value/.test(listHtml), 'T8 关联状态不作为筛选项（仅详情展示）');
ok(/判定结果<\/th>/.test(listHtml) && /判定方式<\/th>/.test(listHtml), '列表新增判定结果/方式列');
// ---- 去重/死控件清理 ----
ok(/deathInfoState\.region=this\.value/.test(listHtml) && !/renderRegionCascader/.test(listHtml),
  '去重②：列表地区用下拉写 region（替换共享级联死控件，与统计页同入口）');
ok(/日期类型/.test(listHtml) && /死亡日期/.test(listHtml) && /最后接触日期/.test(listHtml),
  '筛选条含日期类型（死亡日期 / 最后接触日期）');
ok((listHtml.match(/deathInfoState\.region=this\.value/g) || []).length === 1,
  '去重②：地区筛选入口全页唯一（列表一处，与统计页共用 st.region）');
ok((listHtml.match(/deathInfoState\.judgement=this\.value/g) || []).length === 1,
  '判定结果筛选入口唯一（仅筛选栏一个下拉，无标签/无重复）');
// ---- 地区筛选真正生效 ----
(function testRegion() {
  const anyRegion = (window.followupData || []).find(r => r.status === '死亡' && r.region);
  if (!anyRegion) { ok(false, '地区筛选无样本'); return; }
  const rg = anyRegion.region;
  window.deathInfoState = { view: 'list', region: rg };
  const html = window.renderDeathInfo();
  const n = Number((/共 (\d+) 条（随访结局=死亡/.exec(html) || [])[1] || -1);
  const expect = (window.followupData || []).filter(r => r.status === '死亡' && !r.voided && r.region === rg).length;
  ok(n === expect, '地区筛选生效：' + rg + ' 计数 ' + n + '=' + expect);
})();

// ---- T1 口径：judgement=是 列表只剩判定为是，且与下拉「是」计数一致 ----
window.deathInfoState = { view: 'list', judgement: '' };
const allHtml = window.renderDeathInfo();
const allCnt = Number((/共 (\d+) 条（随访结局=死亡/.exec(allHtml) || [])[1] || -1);
const decN = (allHtml.match(/badge-success">已判定</g) || []).length;
const pendN = (allHtml.match(/badge-warning">待判定</g) || []).length;
const unjN = (allHtml.match(/badge-danger">未判定</g) || []).length;
ok(allCnt === decN + pendN + unjN, '三态互斥且完备：已判定 ' + decN + ' + 待判定 ' + pendN + ' + 未判定 ' + unjN + ' = 总数 ' + allCnt);
ok(allCnt > 0, '存在死亡记录可判定（' + allCnt + ' 条）');
window.deathInfoState = { view: 'list', judgement: '已判定' };
const filtered = window.renderDeathInfo();
const cnt = /共 (\d+) 条（随访结局=死亡/.exec(filtered);
ok(cnt && Number(cnt[1]) === decN, 'T1 按「已判定」筛选计数 = 全量中的已判定数（' + (cnt && cnt[1]) + '=' + decN + '）');
const tbody = (filtered.match(/<tbody>[\s\S]*?<\/tbody>/) || [''])[0];
ok(/badge-success">已判定</.test(tbody) && !/badge-warning">待判定</.test(tbody) && !/badge-danger">未判定</.test(tbody),
  'T1 筛选「已判定」后表格主体仅含已判定徽标');

// ---- T7：详情弹窗内改判 自动→人工，并写回主记录 + 留痕 ----
(function testRejudge() {
  // 选一条「否 · 自动判定」记录
  const r = rows.find(x => (x.judgement === '未判定' || !x.judgement) && x.judgeMethod === '自动判定')
    || rows.find(x => x.judgeMethod === '自动判定');
  if (!r) { ok(false, 'T7 无可用「自动判定」样本'); return; }
  const key = r.reportCardId || r.id;
  // 打开弹窗：设置 __dccJudgeOrig，读取行判定为初始值
  window.deathCauseCodeDetail(key);
  const orig = JSON.parse(JSON.stringify(window.__dccJudgeOrig || {}));
  ok(orig.judgement === judgeStateOf(r), 'T7 进入弹窗初始判定=' + judgeStateOf(r) + '（方式=自动判定）');
  // 模拟表单：改判为与初始不同的三态值，直接死因必填项给值，状态保持已归档
  var target = (judgeStateOf(r) === '已判定') ? '待判定' : '已判定';
  elVals['dccJudgement'] = target;
  elVals['dccJudgeBasis'] = 'JC01';
  elVals['dccDirect'] = r.directCause || '呼吸衰竭';
  elVals['dccRootCat'] = r.causeCat || '';
  elVals['dccRoot'] = r.causeIcd || '';
  elVals['dccAuditStatus'] = r.auditStatus || '已归档';
  // 进入可编辑态：模拟已点「更正」（否则 locked 不影响 stub 读取，但 save 需 correcting 才会脱离“保存并归档强制归档”分支不影响判定）
  const rec = window.deathCauseCodeStore[key];
  if (rec) rec.correcting = true;
  window.deathCauseCodeSave(key, false);
  ok(r.judgement === target, 'T7 改判后结果=' + target + '（写回主记录）');
  ok(r.judgeMethod === '人工标记', 'T7 结果变化→判定方式自动置「人工标记」');
  ok((rec.editLog || []).some(l => l.action === '人工改判'), 'T7 改判写入留痕「人工改判」');
})();

// ---- T6：导出含判定列，且与列表口径一致 ----
lastBlob = null;
window.deathInfoState = { view: 'list', judgement: '已判定' };
const freshList = window.renderDeathInfo();
const freshPos = Number((/共 (\d+) 条（随访结局=死亡/.exec(freshList) || [])[1] || -1);
window.deathCodeExport();
ok(/编码员,判定结果,判定方式,规则版本,关联状态/.test(lastBlob), 'T6 导出含判定相关列且已去掉审核状态');
ok(!/,是,|,否,|,待定,/.test(lastBlob.split(/\r?\n/).slice(1).join('\n')), 'T6 判定结果列只出现三态，不出现是/否/待定');
const expDataRows = lastBlob ? (lastBlob.replace(/^/, '').split(/\r?\n/).filter(Boolean).length - 1) : 0;
ok(expDataRows === freshPos, 'T6 导出行数=列表「已判定」计数（' + expDataRows + '=' + freshPos + '）');

// ---- T5：统计新增年龄组/癌种维度 + 构成比口径 ----
const statsHtml = window.renderDeathCodeStats();
ok(/根本死因|分类/.test(statsHtml), 'T5 统计页按根本死因类别汇总');
ok(/肿瘤相关例数/.test(statsHtml), 'T5 统计含肿瘤相关例数列');
ok(/肿瘤相关死亡率/.test(statsHtml), 'T5 统计含肿瘤相关死亡率指标列');
ok(/构成比/.test(statsHtml) && /无人口基数/.test(statsHtml), 'T5 口径文案注明构成比（非人口标化率）');

// ---- T2：规则版本下拉取自字典 judgeRule 启用项 ----
const ruleOpts = (listHtml.match(/judgeRuleVer=this\.value[\s\S]*?<\/select>/) || [''])[0];
ok(/JR-2026\.1/.test(ruleOpts) && /JR-2025\.2/.test(ruleOpts), 'T2 规则版本下拉来自判定规则字典（JR-2026.1/JR-2025.2）');

// ---- T9/T10：API 视图（已按要求去掉权限矩阵，只保留接口规格） ----
window.deathInfoState = { view: 'access' };
const accHtml = window.renderDeathCodeAccess();
ok(!/数据权限/.test(accHtml) && !/角色/.test(accHtml), 'T9 权限矩阵已移除（API 视图不再展示权限）');
ok(/api\/death-judgment\/list/.test(accHtml) && /api\/death-judgment\/stats/.test(accHtml), 'T10 判定查询接口规格存在');

// ---- T12：字典分类（判定依据/判定方式已按需求删除，只保留判定规则版本） ----
window.deathInfoState = { view: 'dict' };
const dictHtml = window.renderDeathCodeDict();
ok(/判定规则版本/.test(dictHtml), 'T12 字典含「判定规则版本」分类');
ok(!/判定依据/.test(dictHtml), '判定依据分类已删除（不属于可维护码表）');
ok(/判定方式/.test(dictHtml), 'T12 字典含「判定方式」分类（可维护判定方式字典）');
window.deathCodeDictKind = 'judgeRule';
const jrHtml = window.renderDeathCodeDict();
ok(/JR-2026\.1/.test(jrHtml), 'T12 判定规则版本字典项入列');
ok(!/>全部<\/button>/.test(dictHtml), '字典分类已去掉「全部」标签');

// ---- T12 增补：字典重设计（对齐「系统管理 ▸ 常规字典」的字段与交互） ----
ok(!/适用层级/.test(dictHtml) && !/肿瘤标记/.test(dictHtml) && !/标准版本/.test(dictHtml),
  '字典简化：冗余列（适用层级/肿瘤标记/标准版本）已移除');
ok(/deathCodeDictRemove/.test(dictHtml), '字典行操作含删除按钮');
ok(/排序/.test(dictHtml) && /状态/.test(dictHtml) && /备注/.test(dictHtml),
  '字典表列：排序/状态/备注');
ok(!/撤并状态/.test(dictHtml) && !/撤并编码/.test(dictHtml),
  '撤并相关列已移除');
ok(/deathCodeDictEdit/.test(dictHtml), '字典行操作含「编辑」（弹窗表单）');

// ---- 2026-11-26 三项增补：列表规则版本列 / 直接死因快捷下拉 / 判定方式字典 ----
(function testIncNov26() {
  // ① 列表新增「规则版本」列，且有值可渲染
  window.deathInfoState = { view: 'list' };
  const h = window.renderDeathInfo();
  ok(/修改时间<\/th><th class="code" style="min-width:96px">规则版本<\/th>/.test(h),
    '列表表头：规则版本列放在修改时间之后（列末，操作列之前）');
  const thCount = (h.match(/<th[ >]/g) || []).length;
  ok(thCount === 20, '列表表头 20 列（含规则版本列，已去掉直接ICD与审核状态，实际 ' + thCount + '）');
  ok(!/直接ICD<\/th>/.test(h), '列表不再展示「直接ICD」列');
  ok(!/审核状态<\/th>/.test(h), '列表不再展示「审核状态」列（字段已删除）');
  const verCell = (h.match(/JR-202[56]\.\d/g) || []);
  ok(verCell.length > 0, '列表规则版本列有实际版本值（' + verCell.length + ' 处）');

  // ② 死因编码弹窗：直接死因输入框后带快捷下拉，选值写入输入框且不锁定
  window.deathCauseCodeDetail((rows[0].reportCardId || rows[0].id));
  const modal = lastBodyHtml || '';
  ok(/id="dccDirectPick"/.test(modal), '弹窗直接死因带快捷下拉 dccDirectPick');
  ok(/id="dccDirect"/.test(modal), '弹窗仍保留直接死因自由输入框 dccDirect');
  elVals['dccDirect'] = '';
  const sel = { value: '急性呼吸衰竭' };
  window.deathCauseCodePickDirect(sel);
  ok(elCache['dccDirect'] && elCache['dccDirect'].value === '急性呼吸衰竭', '快捷选择把名称写入直接死因输入框');
  ok(sel.value === '', '选完下拉回位（不锁定，可继续改写）');

  // ③ 判定方式字典：分类存在、内置两项入列、可新增自定义项并被筛选下拉采用
  window.deathCodeDictKind = 'judgeMethod';
  const jmHtml = window.renderDeathCodeDict();
  ok(/自动判定/.test(jmHtml) && /人工标记/.test(jmHtml), '判定方式字典含内置两项');
  ok(/判定方式<\/button>/.test(jmHtml) || /判定方式/.test(jmHtml), '字典分类含「判定方式」');
  Object.assign(elVals, {
    dccDictCode: 'JM-REVIEW', dccDictName: '人工复核', dccDictSort: '9',
    dccDictStatus: '启用', dccDictRemark: ''
  });
  window.dccDictSave(null);
  const jmAdded = (window.deathCodeDictAll() || []).find(d => d.kind === 'judgeMethod' && d.code === 'JM-REVIEW');
  ok(!!jmAdded && jmAdded.name === '人工复核', '判定方式字典可新增自定义项');
  window.deathInfoState = { view: 'list' };
  const h2 = window.renderDeathInfo();
  ok(/人工复核/.test(h2), '新增判定方式出现在列表筛选下拉中');
  // 内置项不可删、名称锁定
  window.deathCodeDictRemove('judgeMethod', 'JM-AUTO');
  ok((window.deathCodeDictAll() || []).some(d => d.kind === 'judgeMethod' && d.code === 'JM-AUTO'),
    '判定方式内置项拒绝删除');
  elVals['dccDictName'] = '被改名';
  window.dccDictSave('JM-AUTO');
  const auto = (window.deathCodeDictAll() || []).find(d => d.kind === 'judgeMethod' && d.code === 'JM-AUTO');
  ok(auto && auto.name === '自动判定', '判定方式内置项名称不可改');
  window.deathCodeDictRemove('judgeMethod', 'JM-REVIEW');
  window.deathCodeDictKind = 'root';
})();
/* 字典页按设计不设筛选查询条（分类靠上方按钮行切换，列表直出当前分类全部项）：
   此处校验分类按钮行 + 添加入口存在，而非旧版的「字典类型 + 检索内容」筛选条。 */
ok(/deathCodeDictKind=/.test(dictHtml) && /\+ 添加/.test(dictHtml),
  '字典页：分类按钮行 + 添加入口（按设计无筛选查询条）');
ok(/dccDictOpenForm|deathCodeDictAdd/.test(dictHtml), '添加走表单（dccDictOpenForm / deathCodeDictAdd）');
global.confirm = () => true;
window.deathInfoState = { view: 'dict' };

// 新增表单：根本死因必须选类别（类别决定编码表单归类与肿瘤相关判定口径）
window.deathCodeDictKind = 'root';
const dictHtmlRoot = window.renderDeathCodeDict();
ok(/deathCodeDictAdd\(\)/.test(dictHtmlRoot), '字典页「+ 添加」按钮存在');
window.dccDictOpenForm('root', null);
ok(typeof window.dccDictSave === 'function', '新增表单打开后有保存入口 dccDictSave');
ok(typeof window.dccDictMergeToggle === 'undefined', '撤并联动方法已移除');

const tCode = 'C99.' + String(Date.now()).slice(-6);
const tRe = new RegExp('<td class="code">' + tCode.replace(/\./g, '\\.') + '</td>');
Object.assign(elVals, {
  dccDictCode: tCode, dccDictName: '测试癌', dccDictSort: '99',
  dccDictStatus: '启用', dccDictCat: '', dccDictRemark: '测试备注'
});
window.dccDictSave(null); // 类别为空 → 拒绝
ok(!tRe.test(window.renderDeathCodeDict()), '字典新增：根本死因不带类别被拒');
elVals['dccDictCat'] = '肿瘤';
window.dccDictSave(null);
const addedRoot = (window.deathCodeDictAll() || []).find(d => d.code === tCode);
ok(!!addedRoot && addedRoot.cat === '肿瘤', '字典新增：根本死因带类别入列且 cat=肿瘤');
const tMeta = window.deathCodeDictMeta['root:' + tCode] || {};
ok(tMeta.sort === 99 && tMeta.remark === '测试备注' && tMeta.enabled === true,
  '字典新增：排序/备注/启用状态落库（sort=99）');

// 编码重复拒绝（同分类下）
elVals['dccDictName'] = '重复项';
window.dccDictSave(null);
const dupCount = window.deathCodeDictAll().filter(d => d.kind === 'root' && d.code === tCode).length;
ok(dupCount === 1, '字典新增：同分类重复编码被拒绝（仍只 1 条）');

// 普通分类（中介死因）新增
window.deathCodeDictKind = 'mediate';
window.dccDictOpenForm('mediate', null);
Object.assign(elVals, {
  dccDictCode: 'CM99', dccDictName: '测试新增中介死因', dccDictSort: '1',
  dccDictStatus: '启用', dccDictRemark: ''
});
window.dccDictSave(null);
const afterAdd = window.renderDeathCodeDict();
ok(/<td class="code">CM99<\/td>/.test(afterAdd) && /<td class="txt">测试新增中介死因<\/td>/.test(afterAdd),
  '字典新增：CM99 出现在字典表');

// 删除：无撤并前置门槛，未引用项直接可删
window.deathCodeDictRemove('mediate', 'CM99');
ok(!/<td class="code">CM99<\/td>/.test(window.renderDeathCodeDict()), '字典删除：未引用项可直接删除（无撤并门槛）');

// 被引用项：仍拒绝硬删（历史追溯需要）——用种子里已被死亡记录引用的 C34.9
window.deathCodeDictRemove('root', 'C34.9');
const stillThere = (window.deathCodeDictAll() || []).some(d => d.kind === 'root' && d.code === 'C34.9');
ok(stillThere, '字典删除：被引用的项拒绝硬删');
window.deathCodeDictRemove('root', tCode);
ok(!tRe.test(window.renderDeathCodeDict()), '字典删除：未被引用的新增项可直接删除');
window.deathCodeDictKind = 'root';

// ---- T11：判定次数月度趋势（按判定时间分桶、按月/按年、地区/癌种限定、次数/占比、导出） ----
(function testTrend() {
  window.deathInfoState = { view: 'trend' };
  window.deathCodeTrend = { granularity: 'month', region: '', site: '', metric: 'count' };
  const h = window.renderDeathInfo();
  ok(/判定次数月度趋势/.test(h), 'T11 趋势页存在');
  ok(/时间轴按判定时间/.test(h), 'T11 时间轴取判定时间（不是死亡日期）');
  ok(/按月/.test(h) && /按年/.test(h), 'T11 时间粒度按月/按年');
  ok(/已判定/.test(h) && /待判定/.test(h) && /未判定/.test(h), 'T11 按判定三态分层');
  ok(/判定次数/.test(h) && /肿瘤相关占比/.test(h), 'T11 判定次数与肿瘤相关占比');
  ok(/导出趋势数据/.test(h), 'T11 趋势导出入口');
  ok(/生成分析报告/.test(h), 'T11 生成判定趋势分析报告入口存在');
  window.deathCodeTrend = { granularity: 'month', region: '', site: '', metric: 'count' };
  ok(typeof window.deathCodeTrendReport === 'function', 'T11 趋势分析报告生成函数已导出');
  ok(typeof window.deathCodeTrendReportExport === 'function', 'T11 趋势分析报告导出（Word/打印）已导出');
  window.deathCodeTrend = { granularity: 'year', region: '', site: '', metric: 'count' };
  const hy = window.renderDeathInfo();
  const years = (hy.match(/<td class="code">(2026)<\/td>/g) || []);
  ok(years.length === 1, 'T11 按年分桶=1 个时段');
  window.deathCodeTrend = { granularity: 'month', region: '', site: '', metric: 'count' };
  lastBlob = null;
  window.deathCodeTrendExport();
  ok(/时间,判定次数,已判定,待判定,未判定,肿瘤相关判定数,肿瘤相关占比/.test(lastBlob || ''), 'T11 趋势导出表头正确');
})();

function cellBadges(html) { return html; }

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
