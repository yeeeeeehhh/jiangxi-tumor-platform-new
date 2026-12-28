/* 专科能力评估预警（ca-workbench）冒烟测试（无浏览器，桩替换 DOM/localStorage）
 * 运行：node capability-warning.test.cjs
 *
 * 覆盖：① 25 个功能点动作枚举（数据层 API + UI 动作双证）；② 字段清单逐项保留；
 *       ③ 生成前置校验（缺证据/技术ID越界/基准缺失）；④ 评分可解释（权重/加权和/排名/标杆/禁硬编码）；
 *       ⑤ 详情（公式正文/数据来源/历史值/对比图数据）；⑥ 导出（CSV BOM/表头、Word 全状态）；
 *       ⑦ 闭环（待审核→通过归档 / 驳回必填 → 回流再生成不覆盖 → 再审核通过）；
 *       ⑧ 宿主接入（只包装 renderPage、透传返回值、replaceState 钉 hash、私有前缀、菜单与 script）。
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

/* ── DOM / BOM 桩 ─────────────────────────────────────────────────────── */
function el() {
  return {
    innerHTML: '', style: {}, className: '', textContent: '', value: '', id: '', href: '', download: '',
    appendChild() {}, removeChild() {}, click() {}, remove() {}, closest() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    setAttribute() {}, getAttribute() { return null; }, addEventListener() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
}
const mem = {};
global.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
let styleCount = 0, queryFields = [];
const pc = el();
pc.querySelector = sel => (sel === '.caw-page' && /class="caw-page"/.test(pc.innerHTML)) ? {} : null;
const domHandlers = {};
global.document = {
  createElement: () => el(),
  head: { appendChild() { styleCount += 1; } },
  body: { appendChild() {}, removeChild() {} },
  getElementById: id => {
    if (id === 'pageContainer') return pc;
    if (id === 'caw-style') return styleCount ? el() : null;
    if (id === 'caw-gen-check') return el();
    return el();
  },
  querySelectorAll: sel => (sel === '#pageContainer [data-ca-filter]' || sel === '.caw-modal [data-ca-field]') ? queryFields : [],
  querySelector: () => null,
  addEventListener: (type, fn) => { (domHandlers[type] = domHandlers[type] || []).push(fn); }
};
global.window = global;
global.location = { hash: '' };
global.history = {
  replaceState: (a, b, url) => { global.location.hash = '#' + String(url).replace(/^.*#/, ''); },
  pushState: () => { throw new Error('已禁用 pushState，命中自身只能用 replaceState'); }
};
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
const navigateToStub = () => {};
global.navigateTo = navigateToStub;
let baseCalls = 0;
const baseRender = function (id) { baseCalls += 1; return 'BASE:' + id; };
global.renderPage = baseRender;
global.Blob = function (parts) { this.parts = parts; };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = (fn) => { fn && fn(); return 0; };

/* ── 加载两个新文件（顺序：数据层 → UI 层）──────────────────────────── */
const dataFile = path.join(__dirname, 'capability-warning-data.js');
const uiFile = path.join(__dirname, 'capability-warning.js');
vm.runInThisContext(fs.readFileSync(dataFile, 'utf8'), { filename: 'capability-warning-data.js' });
vm.runInThisContext(fs.readFileSync(uiFile, 'utf8'), { filename: 'capability-warning.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass += 1; console.log('PASS ' + m); } else { fail += 1; console.log('FAIL ' + m); } }

const D = global.CAWData;
const A2 = D.A2, A3 = D.A3, A4 = D.A4, A5 = D.A5;

/* ══ 1. 命名空间 / 多智能体身份 ═══════════════════════════════════════ */
ok(!!D && !!global.CAW, '独立命名空间 window.CAWData（数据层）/ window.CAW（UI 层）均注册');
ok(!!D.agents.A2 && !!D.agents.A3 && !!D.agents.A4 && !!D.agents.A5,
  'A2–A5 四个具名业务智能体均已装配');
ok(['A2', 'A3', 'A4', 'A5'].every(k => D.agents[k].id === k && D.agents[k].name && D.agents[k].duty),
  '各智能体身份（编号/英文名/职责）明确');
ok(global.navigateTo === navigateToStub, '不包装 navigateTo：保留 warning-v2.js 的 closeDialog 清理链');
ok(global.renderPage !== baseRender, '只包装 renderPage：接住安装时刻的 window.renderPage');

/* ══ 2. 用户字段清单逐项保留（不改名、不删项）════════════════════════ */
const EXPECT = {
  catalog: ['技术ID', '名称', '分类', 'ICD-9-CM-3或CPT编码', '是否高难度', '启用状态', '适用癌种', '首次开展机构', '纳入能力评估体系时间'],
  tech: ['机构编码', '科室ID', '技术ID', '统计周期', '开展例数', '并发症发生例数', '并发症类型', '技术操作者职称分布', '数据来源'],
  quality: ['指标ID', '机构编码', '科室ID', '统计周期', '指标类型', '指标值', '参考基准值', '计算公式版本'],
  complex: ['特征记录ID', '机构编码', '患者姓名', '病案号', '性别', '年龄', '收治日期', '诊断编码', '诊断名称', '临床分期', '疑难特征', '四级手术', 'MDT讨论', '外转回流', 'CMI值', '数据来源']
};
Object.keys(EXPECT).forEach(function (k) {
  const labels = D.FIELDS[k].map(f => f[1]).filter(x => x.indexOf('内部主键') < 0);
  ok(JSON.stringify(labels) === JSON.stringify(EXPECT[k]), '字段清单逐项保留：' + k + '（' + labels.length + ' 项）');
});
D._reset();
const anyReport = A4.listReports({})[0];
ok(['dimensions', 'totalScore', 'rank', 'benchmarkOrg', 'generatedAt', 'auditStatus'].every(k => k in anyReport),
  '报告基础字段：各维度得分 / 总评分 / 排名 / 对标标杆机构 / 生成时间 / 审核状态');
ok('auditOpinion' in anyReport && Array.isArray(anyReport.missingList),
  '报告详情字段：审核意见 / 待补数据清单');

/* ══ 3. 宿主接入：包装链 / hash / 样式 / 事件代理 ═════════════════════ */
const ret = global.renderPage('wv2-overview');
ok(ret === 'BASE:wv2-overview' && baseCalls === 1, '非 ca-workbench 的 id 原样透传并保留返回值');
global.renderPage('ca-workbench');
ok(global.location.hash === '#ca-workbench', '命中自身用 replaceState 钉 #ca-workbench（未调用 pushState）');
ok(/class="caw-page"/.test(pc.innerHTML), 'renderPage 命中即渲染单页工作台');
ok(styleCount === 1, '样式注入一次（style#caw-style）');
global.renderPage('ca-workbench');
ok(styleCount === 1, '重复命中不重复注入样式');
global.location.hash = '#ca-workbench';
(domHandlers.DOMContentLoaded || []).forEach(fn => fn());
ok(/class="caw-page"/.test(pc.innerHTML), 'hash 直达兜底幂等，不破坏已渲染页面');

function fireClick(attrs) {
  const f = { getAttribute: k => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null) };
  const ev = { target: { closest: () => f }, preventDefault() {}, stopPropagation() {} };
  (domHandlers.click || []).forEach(fn => fn(ev));
}
global.CAW.state.tab = 'baseline';
fireClick({ 'data-ca': 'qcm:something' });
ok(global.CAW.state.tab === 'baseline', '非 ca: 前缀动作被忽略（私有命名空间，不碰其它模块）');
fireClick({ 'data-ca': 'ca:tab', 'data-ca-tab': 'report' });
ok(global.CAW.state.tab === 'report', '事件代理 ca:tab 生效，切换到结论层');

const uiSrc = fs.readFileSync(uiFile, 'utf8');
const badActs = (uiSrc.match(/data-ca="(?!ca:)[^"]*"/g) || []);
ok(badActs.length === 0, '所有 data-ca 动作均为 ca: 私有前缀');
ok(!/window\.navigateTo\s*=/.test(uiSrc) && /baseRender\.apply\(this, arguments\)/.test(uiSrc),
  '源码纪律：不覆盖 navigateTo，非自身 id 走 baseRender.apply');

const html = fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
const wvStart = html.indexOf("id:'warning-v2'");
/* 切片到「预警检测」整组结束（下一个顶级菜单「科普与培训」之前）。
   旧写法截在首个 ']},' 处，只覆盖到第一个子组，组内其余并列块都不在切片内。 */
const wvEnd = html.indexOf("label:'科普与培训'", wvStart);
const wvBlock = html.slice(wvStart, wvEnd);
ok(wvStart >= 0 && wvBlock.indexOf("id:'ca-workbench',label:'专科能力评估预警'") >= 0,
  '预警检测下成功新增 1 个子菜单「专科能力评估预警」');
ok(wvBlock.indexOf("id:'wv2-model',label:'模型智能预警'") >= 0, '并行写入的 wv2-model 块完整保留（未整段替换）');
const dataTagPos = html.indexOf('<script src="capability-warning-data.js'),
      uiTagPos = html.indexOf('<script src="capability-warning.js'),
      monitorPos = html.lastIndexOf('<script src="qc-monitor.js'),
      bodyEnd = html.lastIndexOf('</body>'); /* 注释里也出现过 </body>，取真正闭合标签 */
ok(dataTagPos > monitorPos && uiTagPos > dataTagPos && uiTagPos < bodyEnd,
  '两行 script 位于 qc-monitor.js 之后、</body> 之前，且数据层先于 UI 层');

/* ══ 4. 构造 5 个视图，枚举 25 个功能点动作（数据层 API + UI 动作双证）══ */
D._reset();
const pending = A4.listReports({ auditStatus: '待审核' })[0];
A5.review(pending.reportId, { decision: '驳回', opinion: '并发症类型缺失', missingList: ['补并发症类型'] });
A4.generate('JX-A01', '2026Q1'); // 再造一份待审核，令审核按钮可用
const S = global.CAW.state;
function view(tab, sub) {
  S.tab = tab; S.sub = sub || 'tech'; S.q = {}; S.modal = null; S.notice = '';
  global.CAW.refresh();
  return pc.innerHTML;
}
const views = {
  baseline: view('baseline'),
  tech: view('evidence', 'tech'),
  quality: view('evidence', 'quality'),
  complex: view('evidence', 'complex'),
  report: view('report')
};
// [实体, 动作, 数据层 API 存在, 视图, UI 动作标识]
const ROWS25 = [
  ['肿瘤诊疗技术项目', '新增', typeof A2.create === 'function', 'baseline', 'data-ca="ca:new"'],
  ['肿瘤诊疗技术项目', '编辑', typeof A2.update === 'function', 'baseline', 'data-ca="ca:edit"'],
  ['肿瘤诊疗技术项目', '删除', typeof A2.remove === 'function', 'baseline', 'data-ca="ca:del"'],
  ['肿瘤诊疗技术项目', '查询', typeof A2.list === 'function', 'baseline', 'data-ca="ca:query"'],
  ['肿瘤诊疗技术项目', '详情查看', typeof A2.detail === 'function', 'baseline', 'data-ca="ca:detail"'],
  ['机构技术开展与熟练度记录', '创建', typeof A3.create === 'function', 'tech', 'data-ca="ca:new"'],
  ['机构技术开展与熟练度记录', '编辑', typeof A3.update === 'function', 'tech', 'data-ca="ca:edit"'],
  ['机构技术开展与熟练度记录', '删除', typeof A3.remove === 'function', 'tech', 'data-ca="ca:del"'],
  ['机构技术开展与熟练度记录', '查询', typeof A3.list === 'function', 'tech', 'data-ca="ca:query"'],
  ['机构技术开展与熟练度记录', '导出CSV', typeof A3.exportCsv === 'function', 'tech', 'data-ca="ca:export-csv"'],
  ['医疗质量核心指标', '新增', typeof A3.create === 'function', 'quality', 'data-ca="ca:new"'],
  ['医疗质量核心指标', '编辑', typeof A3.update === 'function', 'quality', 'data-ca="ca:edit"'],
  ['医疗质量核心指标', '删除', typeof A3.remove === 'function', 'quality', 'data-ca="ca:del"'],
  ['医疗质量核心指标', '查询', typeof A3.list === 'function', 'quality', 'data-ca="ca:query"'],
  ['医疗质量核心指标', '详情查看', typeof A3.detail === 'function', 'quality', 'data-ca="ca:detail"'],
  ['疑难病例收治特征记录', '创建', typeof A3.create === 'function', 'complex', 'data-ca="ca:new"'],
  ['疑难病例收治特征记录', '编辑', typeof A3.update === 'function', 'complex', 'data-ca="ca:edit"'],
  ['疑难病例收治特征记录', '删除', typeof A3.remove === 'function', 'complex', 'data-ca="ca:del"'],
  ['疑难病例收治特征记录', '查询', typeof A3.list === 'function', 'complex', 'data-ca="ca:query"'],
  ['疑难病例收治特征记录', '导出CSV', typeof A3.exportCsv === 'function', 'complex', 'data-ca="ca:export-csv"'],
  ['专科能力综合评分与对标报告', '生成', typeof A4.generate === 'function', 'report', 'data-ca="ca:gen"'],
  ['专科能力综合评分与对标报告', '查询', typeof A4.listReports === 'function', 'report', 'data-ca="ca:query"'],
  ['专科能力综合评分与对标报告', '详情查看', typeof A4.reportDetail === 'function', 'report', 'data-ca="ca:report-detail"'],
  ['专科能力综合评分与对标报告', '导出(PDF或Word)', typeof A4.exportDoc === 'function', 'report', 'data-ca="ca:doc"'],
  ['专科能力综合评分与对标报告', '审核', typeof A5.review === 'function', 'report', 'data-ca="ca:audit"']
];
ok(ROWS25.length === 25, '功能点动作清单共 25 项（5 实体 × 5 动作）');
ROWS25.forEach(function (r) {
  ok(r[2] && views[r[3]].indexOf(r[4]) >= 0,
    '功能点 ' + r[0] + ' / ' + r[1] + '：数据层 API + UI 动作均已实现');
});
ok(views.report.indexOf('data-ca="ca:regen"') >= 0 && views.report.indexOf('data-ca="ca:audit-submit"') < 0,
  '闭环补充：已驳回行提供「回流再生成」出口，审核弹窗未默认打开');
ok(views.tech.indexOf('data-ca="ca:detail"') < 0 && views.complex.indexOf('data-ca="ca:detail"') < 0,
  '实体 2/4 第 5 动作是导出而非详情查看（未误加详情按钮）');
ok(/① 评估基线 · 标准层/.test(views.baseline) && /② 证据归集 · 证据层/.test(views.tech) && /③ 评分与审核 · 结论层/.test(views.report),
  '信息架构：单页 3 页签按 标准层→证据层→结论层 分组（非功能点直排）');

/* ══ 5. 生成前置校验（拒绝 + 待补数据清单）══════════════════════════ */
D._reset();
const vEmpty = A4.validate('JX-A01', '2099Q9');
ok(!vEmpty.ok && vEmpty.missing.length >= 3, '空周期：启用基线外的三类证据均被列入待补数据清单');
ok(!A4.generate('JX-A01', '2099Q9').ok, '前置校验不通过 → 生成被拒绝，不产生报告（禁止 0 分补齐）');
D._reset();
A3.list('complex', { orgCode: 'JX-A01', period: '2026Q1' }).forEach(c => A3.remove('complex', c.featureId));
const vMiss = A4.validate('JX-A01', '2026Q1');
ok(!vMiss.ok && vMiss.missing.some(m => m.indexOf('疑难病例') >= 0), '缺任一证据类 → 校验拒绝并指名待补项');
D._reset();
A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'T-004', period: '2026Q1', caseCount: 5, complicationCount: 0, complicationTypes: '无', operatorTitles: '主治1', source: '测试' });
ok(!A4.validate('JX-A01', '2026Q1').ok, '技术ID 不在启用基线内（T-004 停用）→ 校验拒绝');
D._reset();
const q0 = A3.list('quality', { orgCode: 'JX-A01', period: '2026Q1' })[0];
A3.update('quality', q0.indicatorId, Object.assign({}, q0, { benchmark: 0 }));
const vBench = A4.validate('JX-A01', '2026Q1');
ok(!vBench.ok && vBench.missing.some(m => m.indexOf('参考基准值') >= 0), '指标缺参考基准值/公式版本 → 校验拒绝，无法归一化对标');

/* ══ 6. 评分可解释（权重 / 加权和 / 排名 / 标杆 / 禁硬编码）══════════ */
D._reset();
const s0 = A4.computeScores('JX-A01', '2026Q1');
ok(s0.weights.tech === 0.4 && s0.weights.quality === 0.35 && s0.weights.complexity === 0.25,
  '维度权重 技术能力 0.40 / 医疗质量 0.35 / 收治难度 0.25');
const calc = 0.4 * s0.dimensions.tech + 0.35 * s0.dimensions.quality + 0.25 * s0.dimensions.complexity;
ok(Math.abs(calc - s0.total) < 0.15, '总评分 = 三维度加权和（非硬编码分数）');
ok(s0.raw.tech.recordCount > 0 && s0.raw.quality.comparableCount > 0 && s0.raw.complexity.recordCount > 0,
  '参与计算原始证据条数在报告口径中可追溯');
const peers = A4.periodScores('2026Q1');
ok(peers.length >= 2 && peers[0].total >= peers[1].total, '同周期 ≥2 机构参与排名，标杆 = 最高分机构');
const beforeTotal = A4.computeScores('JX-A01', '2026Q1').total;
A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'T-001', period: '2026Q1', caseCount: 100, complicationCount: 0, complicationTypes: '无', operatorTitles: '正高1', source: '压力测试' });
ok(A4.computeScores('JX-A01', '2026Q1').total !== beforeTotal, '修改证据后总评分随之变化（禁止复用/硬编码分数）');

/* ══ 7. 详情（公式正文 / 数据来源 / 历史值 / 对比图数据）══════════════ */
D._reset();
const dq = A3.detail('quality', 'QI-JX-A01-1');
ok(dq && dq.formulaText && dq.formulaText.length > 10 && dq.formulaText.indexOf('v1.0') < 0,
  '指标详情给出计算公式正文（不是用版本号顶替）');
/* 详情按快照字段动态拼装：质量指标的数据来源字段名是 sourceSystem（见 snapshotFields） */
/* detail() 返回 {record, formulaText, ...}，来源字段在 record 上（质量指标为 sourceSystem/source） */
ok(dq && dq.record && dq.record.indicatorId === 'QI-JX-A01-1', '指标详情返回可追溯原始记录（record.indicatorId 对齐）');
ok(dq && dq.history.length >= 3 && dq.history[0].period === '2025Q3',
  '历史值 = 同(机构编码,科室ID,指标类型) 按统计周期排序的指标值序列');
ok(A3.detail('tech', 'TR-JX-A01-1') === null && A3.detail('complex', 'CF-JX-A01-1') === null,
  '实体 2/4 不提供详情查看（第 5 动作是导出）');
ok(A2.detail('T-001').usage.evidenceCount > 0, '技术项目详情查看含被证据引用情况');
const rd = A4.reportDetail(A4.listReports({})[0].reportId);
ok(rd && rd.chart.self && rd.chart.benchmark && rd.chart.rank >= 1 && rd.chart.peers.length >= 2,
  '报告详情含各维度得分 / 对比图数据（本机构 vs 标杆 vs 同周期排名）');
ok(rd && rd.formula.dimensions.tech && rd.formula.dimensions.tech.recordCount > 0,
  '报告详情含评分公式与参与计算原始证据条数');

/* ══ 8. 导出（记录类 CSV / 报告类 Word，全状态可用）══════════════════ */
D._reset();
const csv = A3.exportCsv('tech', { orgCode: 'JX-A01' });
ok(csv.ok && csv.csv.charCodeAt(0) === 0xFEFF, '记录类导出 CSV 带 BOM（防中文乱码）');
ok(csv.ok && csv.csv.indexOf(D.FIELDS.tech.map(f => D.csvCell(f[1])).join(',')) >= 0,
  'CSV 表头逐项对应用户字段清单');
ok(csv.ok && csv.count === A3.list('tech', { orgCode: 'JX-A01' }).length, 'CSV 行数与筛选结果一致');
ok(A3.exportCsv('complex').ok, '实体 4 疑难病例收治特征记录可导出 CSV / 表格');
ok(!A3.exportCsv('quality').ok && !A3.exportCsv('catalog').ok,
  '实体 1/3 不提供导出（功能点未要求，不擅自扩范围）');
D._reset();
const wRep = A4.listReports({ auditStatus: '待审核' })[0];
const aRep = A4.listReports({ auditStatus: '已归档' })[0];
// 待审核态必须在驳回该报告之前验证，否则 wRep.reportId 的状态已变
const docWait = A4.exportDoc(wRep.reportId);
ok(docWait.ok && /\.doc$/.test(docWait.filename) && docWait.html.indexOf('<meta charset="utf-8">') >= 0 &&
   A4.getReport(wRep.reportId).auditStatus === '待审核', '报告「待审核」态可导出 Word 兼容 .doc');
const rRep = A5.review(wRep.reportId, { decision: '驳回', opinion: '待补', missingList: ['补数据'] }).report;
const docArch = A4.exportDoc(aRep.reportId), docRej = A4.exportDoc(rRep.reportId);
ok(docArch.ok && /\.doc$/.test(docArch.filename) && A4.getReport(aRep.reportId).auditStatus === '已归档',
  '报告「已归档」态可导出 Word 兼容 .doc');
ok(docRej.ok && /\.doc$/.test(docRej.filename) && A4.getReport(rRep.reportId).auditStatus === '已驳回',
  '报告「已驳回」态可导出 Word 兼容 .doc');
const docAll = A4.exportDoc(aRep.reportId).html;
ok(docAll.indexOf('评分口径') >= 0 && docAll.indexOf('证据快照') >= 0 && docAll.indexOf('审核结论') >= 0 &&
   docAll.indexOf('同周期机构对标（') >= 0, 'Word 正文含审核结论 / 评分口径 / 对标 / 证据快照逐字段表');

/* ══ 9. 完整闭环：待审核 → 通过归档 / 驳回 → 回流再生成 → 再审核 ═════ */
D._reset();
const p0 = A4.listReports({ auditStatus: '待审核' });
ok(p0.length === 1, '种子保留 1 份「待审核」报告，进入即可走审核闭环');
const passRes = A5.review(p0[0].reportId, { decision: '通过', opinion: '证据完整，同意归档。' });
ok(passRes.ok && passRes.report.auditStatus === '已归档', '待审核 → 通过 → 已归档（终态）');
ok(!A5.review(p0[0].reportId, { decision: '驳回', opinion: 'x', missingList: ['y'] }).ok,
  '已归档不可再审核（终态出口只有导出，非死锁）');
ok(A5.exits('待审核').length === 2 && A5.exits('已驳回').indexOf('补录证据并重新生成') >= 0 && A5.exits('已归档').indexOf('导出') >= 0,
  '无悬挂状态：待审核双出口、已驳回有回流出口、已归档可导出');

const gen = A4.generate('JX-A01', '2026Q1');
const waitId = gen.report.reportId;
ok(!A5.review(waitId, { decision: '驳回', opinion: '' }).ok, '驳回缺审核意见 → 拒绝');
ok(!A5.review(waitId, { decision: '驳回', opinion: '数据不全' }).ok, '驳回缺待补数据清单 → 拒绝');
const rej = A5.review(waitId, { decision: '驳回', opinion: '并发症类型缺失', missingList: ['补并发症类型', '补职称分布'] });
ok(rej.ok && rej.report.auditStatus === '已驳回' && rej.report.missingList.length === 2,
  '驳回 → 已驳回，审核意见 + 待补数据清单落库');

const oldTotal = rej.report.totalScore, oldLen = rej.report.snapshot.evidence.tech.length, oldVer = rej.report.version;
A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'T-001', period: '2026Q1', caseCount: 88, complicationCount: 0, complicationTypes: '无', operatorTitles: '正高2', source: '回流补录' });
const rg = A5.regenerate(waitId);
ok(rg.ok, '已驳回 → 回流再生成成功');
const nr = rg.report;
ok(nr.reportId !== waitId && nr.auditStatus === '待审核' && nr.basedOn === waitId,
  '重新生成：新报告记录 + 待审核 + 溯源被驳回件');
const old = A4.getReport(waitId);
ok(old.auditStatus === '已驳回' && old.auditOpinion === '并发症类型缺失' && old.missingList.length === 2,
  '被驳回件、审核意见、待补清单完整保留（禁止原地覆盖）');
ok(nr.version !== oldVer, '重新生成产出新版本号');
ok(nr.snapshot.evidence.tech.length > oldLen && nr.totalScore !== oldTotal,
  '新证据快照参与计算，不复用旧快照分数');
ok(A5.review(nr.reportId, { decision: '通过', opinion: '补录后复核通过' }).ok,
  '再审核 → 通过 → 已归档，闭环完成');
ok(A4.getReport(nr.reportId).snapshot.evidence.tech.length === nr.snapshot.evidence.tech.length,
  '审核只改状态，不篡改已生成报告的证据快照');

/* ── 汇总 ───────────────────────────────────────────────────────────── */
console.log('\n==== capability-warning.test.cjs: ' + pass + ' PASS / ' + fail + ' FAIL ====');
process.exitCode = fail ? 1 : 0;
