/* 死亡统计报表与分析报告 · 冒烟测试（无浏览器，桩替换 DOM/localStorage）
 * 运行：node death-stats.test.cjs
 * 校验：统计元数据字段完整、地区编码映射、人口分母口径、报表/报告生成、记录留存与导出。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function el() {
  return { innerHTML: '', style: {}, className: '', textContent: '', value: '', disabled: false,
    appendChild() {}, removeChild() {}, click() {}, addEventListener() {}, remove() {},
    closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    setAttribute() {}, insertAdjacentHTML() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
}
const mem = {};
global.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
const elCache = {}, elVals = {};
let lastBlob = null, lastPrintHtml = null, lastModalHtml = null;
global.document = {
  createElement: () => el(),
  head: { appendChild() {} },
  body: { appendChild(n) { if (n && /ds-modal/.test(n.className || '')) lastModalHtml = n.innerHTML; }, removeChild() {}, insertAdjacentHTML() {} },
  getElementById: id => {
    if (!elCache[id]) elCache[id] = el();
    elCache[id].value = elVals[id] !== undefined ? elVals[id] : '';
    return elCache[id];
  },
  querySelectorAll: () => [], querySelector: () => el(), addEventListener() {}
};
global.window = global;
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
global.navigateTo = () => {};
global.downloadTemplate = () => {};
global.Blob = function (parts) { lastBlob = (parts || []).join(''); this.parts = parts; };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
/* 打印窗口桩：捕获 write 的 HTML，校验打印样式与提示隐藏 */
global.open = function () {
  return { document: { write(h) { lastPrintHtml = h; }, close() {} }, print() {} };
};
global.setTimeout = (fn) => { fn && fn(); return 0; };
global.alert = m => { throw new Error('alert: ' + m); };
global.prompt = () => null;
global.addEventListener = () => {};

function load(f) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), { filename: f });
}

/* DKH_DATA：只保留本测试需要的字段形状（11 市人口 + 全省人口） */
global.DKH_DATA = {
  meta: { statYear: 2026, pop: 4524.4 },
  prov: { pop: 4524.4 },
  base: [
    { adcode: '360100', name: '南昌市', pop: 657 },
    { adcode: '360200', name: '景德镇市', pop: 161.8 },
    { adcode: '360300', name: '萍乡市', pop: 179.7 },
    { adcode: '360400', name: '九江市', pop: 455.2 },
    { adcode: '360500', name: '新余市', pop: 121.3 },
    { adcode: '360600', name: '鹰潭市', pop: 115.4 },
    { adcode: '360700', name: '赣州市', pop: 897 },
    { adcode: '360800', name: '吉安市', pop: 438 },
    { adcode: '360900', name: '宜春市', pop: 499 },
    { adcode: '361000', name: '抚州市', pop: 361 },
    { adcode: '361100', name: '上饶市', pop: 639 }
  ]
};

load('followup-death.js');
load('death-module.js');
load('death-stats.js');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }

global.ensureFollowupStore();
const S = window.DeathStats;
ok(!!S, 'death-stats.js 已挂载 window.DeathStats');

/* ---------- 地区编码映射 ---------- */
ok(S.cityOf('南昌市东湖区') === '南昌市', 'cityOf 从「南昌市东湖区」提取设区市');
ok(S.cityOf('南昌市') === '南昌市', 'cityOf 对市名幂等');
ok(S.regionCodeOf('南昌市') === '360100', '市级编码 360100');
ok(S.regionCodeOf('赣州市章贡区') === '360702', '区县编码 360702（章贡区）');
ok(S.regionCodeOf('南昌市东湖区') === '360102', '区县编码 360102（东湖区）');
ok(S.regionCodeOf('不存在的地区') === '', '未知地区返回空编码（不编造）');

/* ---------- 人口分母 ---------- */
ok(S.popOf('南昌市', 'city') === 6570000, '南昌市人口 657 万 → 6570000 人');
ok(S.popOf('', 'prov') === 45244000, '全省人口 4524.4 万 → 45244000 人');
ok(S.popOf('南昌市东湖区', 'county') === 6570000,
  '区县无独立人口时退回所属市人口（并标记 level，渲染层据此决定是否出率）');

/* ---------- 报表：按地区（全省 → 设区市粒度） ---------- */
S._state.tab = 'report';
S._state.region = '';
S._state.period = '';
S._state.cancer = '';

const rep = S.buildReport();
ok(rep.rows.length > 0, '按地区生成报表（' + rep.rows.length + ' 个设区市）');
const totalN = rep.rows.reduce((s, r) => s + r.n, 0);
ok(totalN === rep.total.n, '各市死亡数之和等于合计（' + totalN + '）');
ok(rep.rows.every(r => r.rate != null), '市层级每行都有粗死亡率（分母来自 DKH_DATA）');
ok(rep.rows.every(r => r.code && r.code.length === 6), '每行都有 6 位地区编码');
const rateOk = rep.rows.every(r => {
  const expect = Number((r.n / r.pop * 100000).toFixed(2));
  return Math.abs(r.rate - expect) < 0.01;
});
ok(rateOk, '粗死亡率 = 死亡数 ÷ 人口 × 10 万（逐行验算）');
const shareSum = rep.rows.reduce((s, r) => s + r.share, 0);
ok(Math.abs(shareSum - 100) < 0.5, '构成比合计约等于 100%（实际 ' + shareSum.toFixed(1) + '%）');
ok(/^DV-\d{4}-\d{3}$/.test(rep.snapshotId), '数据快照版本ID 形如 DV-2026-001');

/* ---------- 报表：选定市 → 区县粒度（无人口台账，只出例数） ---------- */
S._state.region = '南昌市';
const repCounty = S.buildReport();
ok(repCounty.rows.length > 0 && repCounty.rows.every(r => r.level === 'county'), '选定市后行粒度为区县');
ok(repCounty.rows.every(r => S.cityOf(r.key) === '南昌市'), '区县行都属于所选市（' + repCounty.rows.length + ' 个区县）');
S._state.region = '';

/* ---------- 时间筛选（时间选择组件：年前缀 + 年月前缀） ---------- */
const years = [...new Set((window.followupData || [])
  .filter(r => r.status === '死亡' && r.deathDate && r.deathDate !== '-')
  .map(r => r.deathDate.slice(0, 4)))].sort();
ok(years.length > 0, '死亡记录含可用年度（' + years.join('/') + '）');
S._state.period = years[years.length - 1];
const repYear = S.buildReport();
const expectYear = (window.followupData || []).filter(r =>
  r.status === '死亡' && !r.voided && r.deathDate && r.deathDate.slice(0, 4) === S._state.period).length;
ok(repYear.total.n === expectYear,
  '年度筛选生效：' + S._state.period + ' 合计 ' + repYear.total.n + '=' + expectYear);
S._state.period = '';
const months = [...new Set((window.followupData || [])
  .filter(r => r.status === '死亡' && r.deathDate && r.deathDate !== '-')
  .map(r => r.deathDate.slice(0, 7)))].sort();
ok(months.length > 0, '死亡记录含可用年月（' + months.join('/') + '）');
S._state.period = months[months.length - 1];
const repMonth = S.buildReport();
const expectMonth = (window.followupData || []).filter(r =>
  r.status === '死亡' && !r.voided && r.deathDate && r.deathDate.slice(0, 7) === S._state.period).length;
ok(repMonth.total.n === expectMonth && repMonth.total.n <= expectYear,
  '月份筛选生效：' + S._state.period + ' 合计 ' + repMonth.total.n + '=' + expectMonth);
S._state.period = '';

/* ---------- 2026-11-30：统计只反映当前筛选范围，不再保存统计记录 ---------- */
S.saveRecords([]);
window.deathStatsSave();
const recs = S.loadRecords();
ok(recs.length === 0, '「保存统计记录」已取消：不再落库（' + recs.length + ' 条）');
ok(typeof window.deathStatsDelRecord === 'function' && typeof window.deathStatsClearRecords === 'function',
  '旧调用名保留为空实现（不报错）');

/* ---------- 分析报告（趋势报告：复制自数据中心▸统计分析「生成趋势分析」，按钮改名「生成报告」） ---------- */
S._state.tab = 'doc';
S._state.trendOpen = false;
S._state.trendView = 'cards';
const trendIdle = window.renderDeathStatsReport();
ok(/生成报告/.test(trendIdle), '未生成态含「生成报告」按钮（原「生成趋势分析」改名）');
ok(!/死亡统计指标时间趋势/.test(trendIdle), '未生成态不渲染趋势面板');

window.deathStatsToggleTrend();
const trendHtml = window.renderDeathStatsReport();
ok(/死亡统计指标时间趋势/.test(trendHtml), '趋势面板标题渲染');
ok(/分指标趋势/.test(trendHtml) && /标准化对比/.test(trendHtml) && /数据表/.test(trendHtml), '三视图切换齐全');
ok(/近 5 年/.test(trendHtml), '默认跨度近 5 年');
ok(/ds-trend/.test(trendHtml) && /收起趋势图|导出CSV/.test(trendHtml), '面板仍可渲染（收起按钮随入口一起隐藏）');
ok(/ds-trend-card/.test(trendHtml) && /ds-trend-svg/.test(trendHtml), '分指标趋势卡渲染（含 SVG 折线）');
ok(/导出CSV/.test(trendHtml), '趋势面板含导出 CSV 入口');

const trendData = S.buildTrendData();
ok(trendData.rows.length === 5, '趋势行数 = 跨度（5 年）');
const trendSum = trendData.rows.reduce((s, r) => s + r.death, 0);
ok(trendSum > 0 && trendSum <= rep.total.n, '逐年死亡数之和 ≤ 报表合计（' + trendSum + ' ≤ ' + rep.total.n + '）');
ok(trendData.rows.every(r => r.relatedRate == null || (r.relatedRate >= 0 && r.relatedRate <= 100)),
  '肿瘤相关率在 0~100% 区间');
ok(trendData.rows.every(r => r.deathCrude == null ||
    Math.abs(r.deathCrude - r.death / S.popOf('', 'prov') * 100000) < 0.02),
  '逐年粗死亡率 = 死亡数 ÷ 全省人口 × 10 万');
ok(trendData.rows.every(r => r.death > 0 ? r.deathCrude != null : r.deathCrude === null),
  '死亡数 0 的年份率置空（不显示 0.00/10万）');

/* 数据表视图 */
S._state.trendView = 'table';
const trendTableHtml = window.renderDeathStatsReport();
ok(/统计指标/.test(trendTableHtml) && /区间变化/.test(trendTableHtml), '数据表视图渲染（指标×年度+区间变化）');
ok(/死亡数/.test(trendTableHtml) && /肿瘤相关率/.test(trendTableHtml), '数据表含死亡指标行');

/* 标准化对比视图 */
S._state.trendView = 'compare';
const trendCompareHtml = window.renderDeathStatsReport();
ok(/Z-score/.test(trendCompareHtml) && /dsTrendMainSvg/.test(trendCompareHtml), '标准化对比视图渲染（Z-score 主图）');
S._state.trendView = 'cards';

/* 趋势 CSV 导出 */
lastBlob = null;
window.deathStatsExportTrendCsv();
ok(lastBlob && /统计年度/.test(lastBlob) && /死亡数/.test(lastBlob), '趋势 CSV 含表头（统计年度/死亡数）');
window.deathStatsToggleTrend();

/* ---------- 根本死因筛选 + 癌种联动（2026-11-30） ---------- */
S._state.rootCat = ''; S._state.cancer = '';
S._state.region = ''; S._state.period = ''; S._state.ageGroup = ''; S._state.sex = '';
const repAllRoot = S.buildReport();
ok(repAllRoot.total.n > 0, '未筛根本死因时全量（' + repAllRoot.total.n + ' 例）');

window.deathStatsSetRootCat('肿瘤');
const repTumor = S.buildReport();
ok(repTumor.total.n > 0 && repTumor.total.n < repAllRoot.total.n,
  '根本死因=肿瘤 生效（' + repTumor.total.n + ' / ' + repAllRoot.total.n + '）');
ok(repTumor.rows.every(function (r) { return true; }), '肿瘤视图按地区汇总不报错');

window.deathStatsSetRootCat('心脑血管疾病');
const repCvd = S.buildReport();
ok(repCvd.total.n > 0 && S._state.cancer === '',
  '切到其他类别时癌种自动清空（' + repCvd.total.n + ' 例，cancer="' + S._state.cancer + '"）');

window.deathStatsSetRootCat('肿瘤');
const tumorHtml = window.renderDeathStatsReport();
ok(/根本死因/.test(tumorHtml) && /全部根本死因/.test(tumorHtml), '筛选条含「根本死因」下拉');
ok(!/disabled/.test((tumorHtml.match(/<select[^>]*限定癌种[\s\S]{0,200}/) || [''])[0]) || /deathStatsSet\('cancer'/.test(tumorHtml),
  '肿瘤时癌种下拉可用（绑定 cancer）');

window.deathStatsSetRootCat('其他');
const otherHtml = window.renderDeathStatsReport();
ok(/需先选「肿瘤」/.test(otherHtml), '非肿瘤时癌种下拉置灰并提示「需先选「肿瘤」」');
ok(!/deathStatsSet\('cancer'/.test(otherHtml), '非肿瘤时癌种不绑定变更事件');

window.deathStatsSetRootCat('');
ok(S._state.rootCat === '' && S._state.cancer === '', '恢复「全部根本死因」时状态清空');

/* ---------- 页面渲染 ---------- */
S._state.tab = 'report';
const reportHtml = window.renderDeathStatsReport();
ok(!/class="ds-tab/.test(reportHtml), '不再渲染页签栏（单视图）');
ok(/导出 CSV/.test(reportHtml) && /生成报告/.test(reportHtml), '报表页含导出与生成报告入口');
ok(!/生成趋势图/.test(reportHtml), '「生成趋势图」入口暂时隐藏');
ok(!/保存统计记录/.test(reportHtml), '「保存统计记录」按钮已删除');
ok(/死亡统计报表与分析报告/.test(reportHtml), '页面标题正确');
ok(/返回列表/.test(reportHtml) && /renderPage\(.death-info.\)/.test(reportHtml), '含返回列表入口（不孤立页面）');

/* 记录页（统计记录 / 报告记录）已整体取消，相关断言删除 */

/* ---------- 导出 ---------- */
lastBlob = null;
S._state.tab = 'report';
window.deathStatsExportCsv();
ok(lastBlob && /地区编码/.test(lastBlob), '报表 CSV 含地区编码列');
ok(lastBlob && /数据快照/.test(lastBlob), '报表 CSV 附数据快照信息');

/* ---------- 与列表同源 ---------- */
ok(typeof window.deathStatsSource === 'object', 'death-module 暴露 deathStatsSource');
const listRows = window.deathStatsSource.rows();
ok(Array.isArray(listRows), 'deathStatsSource.rows() 返回数组');
S._state.region = ''; S._state.period = ''; S._state.cancer = '';
const rep2 = S.buildReport();
ok(rep2.total.n === listRows.length,
  '报表口径 = 列表当前筛选行集（' + rep2.total.n + '=' + listRows.length + '）');

/* ---------- 空集不崩 ---------- */
/* 癌种只在根本死因=肿瘤时生效，空集用「肿瘤 + 不存在癌种」构造 */
S._state.rootCat = '肿瘤';
S._state.cancer = '__不存在癌种__';
const emptyRep = S.buildReport();
ok(emptyRep.rows.length === 0 && emptyRep.total.n === 0, '空结果集不报错，返回 0 行');
ok(emptyRep.total.rate === null, '空结果集不编造率值（null）');
const emptyTrend = S.buildTrendData();
ok(emptyTrend.rows.every(r => r.death === 0 && r.deathCrude === null),
  '空结果集趋势不编造率值（死亡数 0 → 率「—」）');
S._state.cancer = ''; S._state.rootCat = '';

/* ---------- 需求符合性补强（2026-11-24 页面优化回归） ---------- */

/* 4.3 排序兜底：率与例数都相同时按名称升序 */
const sortedTie = rep2.rows.every((r, i) => {
  if (!i) return true;
  const p = rep2.rows[i - 1];
  if (p.rate != null && r.rate != null && p.rate === r.rate && p.n === r.n) return p.key <= r.key;
  return true;
});
ok(sortedTie, '排序兜底：率与例数相同时按名称升序');

/* 趋势面板随癌种/年龄/性别筛选实时重算（不做癌种顺位结论，原文档式报告已下线） */

/* 2.9 快照ID：同输入恒定、输入变化即变、还原即复原 */
const idA = S.buildReport().snapshotId;
const idB = S.buildReport().snapshotId;
ok(idA === idB, '同一批数据两次计算快照ID一致（' + idA + '）');
S._state.period = '1999';
const idC = S.buildReport().snapshotId;
ok(idC !== idA, '行集变化后快照ID变化（' + idA + ' → ' + idC + '）');
S._state.period = '';
const idBack = S.buildReport().snapshotId;
ok(idBack === idA, '行集还原后快照ID复原（指纹→序号映射）');

/* 报表页表格下方口径说明文案已按需求方要求删除（人口来源与构成比说明不再展示） */
S._state.tab = 'report';
const repHtml2 = window.renderDeathStatsReport();
ok(!/人口来源：常住人口台账/.test(repHtml2), '报表页不再显示「人口来源：常住人口台账」文案');
ok(!/肿瘤相关率 = 判定「是」例数 ÷ 该维度全部死亡例数/.test(repHtml2), '报表页不再显示「肿瘤相关率 = …」脚注文案');

/* 文档式报告（Word/打印）已按需求方要求下线，趋势报告导出为 CSV/PNG（CSV 在分析报告节已验） */

/* 3.4 生成人剥离「（角色）」括号后缀（当前用户函数） */
const uel = global.document.getElementById('currentUserName');
uel.textContent = '张三（登记处 · 县级）';
const uname = (typeof window.currentUserName === 'function') ? window.currentUserName() : '';
ok(uname === '张三', '生成人剥离角色括号（' + uname + '）');
uel.textContent = '';

/* ---------- 区县层级不得出率（2.6 / A5，截图回归发现） ---------- */
S._state.region = '南昌市';
const repCnty = S.buildReport();
ok(repCnty.rows.length > 0 && repCnty.rows.every(r => r.rate == null && r.pop == null),
  '区县行无分母无率（不借市人口算率）');
ok(repCnty.total.rate == null, '区县合计率也为「—」');
ok(repCnty.rows.every(r => r.n > 0), '区县视图仍按区县出行（' + repCnty.rows.length + ' 行）');
S._state.region = '';

/* ---------- 页面结构：样式自注入 + 口径行结构化 ---------- */
S._state.tab = 'report';
const structHtml = window.renderDeathStatsReport();
ok(/class="panel ds-wrap"/.test(structHtml), '页面容器挂 ds-wrap（.num/.code 对齐样式载体）');
ok(!/<div class="ds-tabs"/.test(structHtml) && !/class="ds-chip"/.test(structHtml), '页签栏与口径 chip 均已移除');

/* ---------- 年龄分组 / 性别维度（原始需求字段落实） ---------- */
S._state.tab = 'report';
S._state.region = ''; S._state.period = ''; S._state.cancer = '';
S._state.ageGroup = ''; S._state.sex = '';
const repAll = S.buildReport();
S._state.sex = '男';
const repMale = S.buildReport();
const maleExpect = (window.followupData || []).filter(r => r.status === '死亡' && !r.voided && r.sex === '男').length;
ok(repMale.total.n === maleExpect && repMale.total.n < repAll.total.n,
  '性别筛选生效：男 ' + repMale.total.n + ' / 全部 ' + repAll.total.n);
S._state.ageGroup = '70岁以上';
const repAge = S.buildReport();
ok(repAge.total.n <= repAll.total.n && repAge.total.n !== repMale.total.n,
  '年龄分组筛选生效（70岁以上·不限性别 ' + repAge.total.n + '）');
S._state.sex = ''; S._state.ageGroup = '0-44岁';
const repYoung = S.buildReport();
ok(repYoung.total.n > 0 && repYoung.total.n !== repAge.total.n, '不同年龄桶结果不同（0-44岁 ' + repYoung.total.n + '）');

/* 年龄组/性别：以「口径 chip + 报告快照」承载（不再落统计记录） */
S._state.ageGroup = '0-44岁'; S._state.sex = '男';
const repAS = S.buildDocReport();
ok(repAS.ageGroup === '0-44岁' && repAS.sex === '男',
  '报告抬头记录年龄组/性别（' + repAS.ageGroup + ' / ' + repAS.sex + '）');
const rpAS = S.buildDocReport();
ok(rpAS.filterSnapshot && rpAS.filterSnapshot.indexOf('年龄 0-44岁') >= 0 && rpAS.filterSnapshot.indexOf('性别 男') >= 0,
  '报告统计口径文本含年龄/性别段');
S._state.ageGroup = ''; S._state.sex = '';
const repBackHtml = S.docReportHtml(S.buildDocReport());
ok(/全部年龄组/.test(repBackHtml) && /合计/.test(repBackHtml),
  '未选时报告抬头保持「全部年龄组」「合计」');
S.saveReports([]);

/* ---------- 文字版分析报告（模板 + 数据填充，2026-11-25 需求） ---------- */
S._state.tab = 'report'; S._state.region = ''; S._state.period = '';
S._state.cancer = ''; S._state.ageGroup = ''; S._state.sex = '';
S._state.docOpen = false; S._state.trendOpen = false;

const idleHtml = window.renderDeathStatsReport();
ok(/生成报告/.test(idleHtml) && !/生成趋势图/.test(idleHtml), '工具栏含「生成报告」，「生成趋势图」入口暂时隐藏');
ok(!/id="dsDocPanel"/.test(idleHtml), '统计报表页不再就地渲染报告正文（#dsDocPanel 已移除）');

/* 2026-11-30：生成报告 = 弹预览弹窗（不落库） */
S.saveReports([]);
window.deathStatsGenerateReport();
ok(S.loadReports().length === 0, '「生成报告」不落库（报告记录 0 条）');
const docHtml = S.docReportHtml(window.__dsLastDoc);
ok(/江西省肿瘤死亡统计与死亡率分析报告/.test(docHtml), '报告标题（文字版）');
ok(/统计周期：/.test(docHtml) && /统计范围：/.test(docHtml) && /数据快照：/.test(docHtml) && /筛选口径：/.test(docHtml),
  '报告抬头四行齐全（周期/范围/快照/口径）');
ok(/一、总体情况/.test(docHtml) && /二、分设区市明细/.test(docHtml) && /三、年度趋势/.test(docHtml) && /四、结论与建议/.test(docHtml),
  '报告四章齐全（总体/明细/趋势/结论）');
ok(/肿瘤死亡记录数/.test(docHtml) && /肿瘤相关死亡例数/.test(docHtml) && /肿瘤相关率/.test(docHtml) && /粗死亡率/.test(docHtml),
  '总体情况含四项指标');
ok(/未计算中标率 \/ 世标率/.test(docHtml), '报告注明只出粗率（不编造标化率）');
ok(/合计/.test(docHtml) && /360000/.test(docHtml), '明细表含合计行与省级编码');
ok(/<ol[^>]*>/.test(docHtml) && /本次统计共纳入肿瘤死亡记录/.test(docHtml), '结论为文字条目（有序列表）');
ok(/本报告由「死亡信息管理/.test(docHtml), '报告含页脚溯源说明');
ok(!!window.__dsLastDoc, '生成后在内存里留有本次报告快照（供导出 Word 使用）');

const docModel = S.buildDocReport();
ok(docModel.totals.n === S.buildReport().total.n, '报告总数与统计报表同源同值（' + docModel.totals.n + '）');
ok(docModel.detail.rows.length === S.buildReport().rows.length, '报告明细行数 = 报表行数');
ok(docModel.conclusions.length >= 2 && docModel.conclusions[0].indexOf('本次统计共纳入') === 0,
  '结论首条为总体陈述（' + docModel.conclusions.length + ' 条）');

/* 区县视图：标题改「分区县明细」、死亡率列为「—」、结论不出地区差异 */
S._state.region = '南昌市';
const docCounty = S.buildDocReport();
ok(docCounty.detail.title === '二、分区县明细', '区县视图标题为「二、分区县明细」');
ok(docCounty.detail.rows.every(r => r[4] === '—'), '区县明细粗死亡率全部「—」（不借市人口）');
ok(docCounty.conclusions.some(t => t.indexOf('区县人口未纳入人口台账') >= 0), '区县视图结论说明不出死亡率比较');
S._state.region = '';

/* 空集：不给假结论 */
S._state.rootCat = '肿瘤';
S._state.cancer = '__不存在癌种__';
const docEmpty = S.buildDocReport();
ok(docEmpty.conclusions.length === 1 && docEmpty.conclusions[0].indexOf('没有可纳入的死亡记录') >= 0,
  '空结果集只出一条实话结论');
S._state.cancer = ''; S._state.rootCat = '';

/* Word 导出 */
lastBlob = null;
window.deathStatsExportDoc('word');
ok(lastBlob && /江西省肿瘤死亡统计与死亡率分析报告/.test(lastBlob) && /<html/.test(lastBlob),
  '导出 Word 为完整 HTML 文档（application/msword 兼容）');

/* 打印窗口 */
lastPrintHtml = null;
window.deathStatsExportDoc('print');
ok(lastPrintHtml && /@page\{size:A4;margin:14mm\}/.test(lastPrintHtml), '打印走 A4 / 14mm 页边距');
ok(lastPrintHtml && /打印提示/.test(lastPrintHtml) && /@media print\{\.print-tip\{display:none\}\}/.test(lastPrintHtml),
  '打印提示在 @media print 中隐藏');

/* 记录页（统计记录 / 报告记录）与报告落库已整体取消：生成报告只弹预览，不写 localStorage */
ok(S.loadReports().length === 0, '记录页取消后不再产生报告记录（' + S.loadReports().length + ' 条）');
ok(typeof window.deathStatsGenerateReport === 'function', '生成报告入口保留（弹预览弹窗）');
ok(typeof window.deathStatsExportDoc === 'function', '导出 Word / 打印入口保留');

/* 旧版趋势快照记录（无 doc）仍可详情查看（记录页已取消，详情接口保留供兼容） */
S.saveReports([{ reportId: 'DRP-20261101-001', title: '死亡统计指标时间趋势报告', startYear: 2021,
  endYear: 2025, span: 5, snapshotId: 'DV-2026-001', filterSnapshot: '时间 全部',
  metrics: [], rows: [], createdAt: '2026-11-01 10:00:00', createdBy: '当前用户' }]);
window.deathStatsReportDetail('DRP-20261101-001');
ok(!!lastModalHtml && /旧版趋势快照/.test(lastModalHtml), '旧版记录详情走趋势快照视图（不崩）');
S.saveReports([]);

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
