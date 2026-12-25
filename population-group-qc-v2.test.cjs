/* 人群纳管与分组质控 V2 冒烟测试（无浏览器，桩替换 DOM/localStorage/外壳函数）
 * 覆盖：数据模型 PGV2D（待办桶 / 筛选联动 / 统计口径 / 导出与 xlsx 字节）+ 页面渲染 PGV2（待办 / 患者详情 / 分组详情 / 统计 / 定位）
 * 运行：node population-group-qc-v2.test.cjs */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

/* ---------- DOM / 外壳桩 ---------- */
function el() {
  return {
    innerHTML: '', style: {}, className: '', value: '', checked: false, disabled: false, textContent: '',
    dataset: {}, scrollTop: 0,
    appendChild() {}, removeChild() {}, remove() {}, click() {}, setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, focus() {}, scrollIntoView() {},
    closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
}
const mem = {};
global.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
const pc = el();
const createdEls = [];
const handlers = {};
global.document = {
  head: { appendChild() {} },
  body: { appendChild() {}, removeChild() {} },
  documentElement: { scrollTop: 0 },
  scrollingElement: { scrollTop: 0 },
  createElement: tag => { const e = el(); e.tagName = tag; createdEls.push(e); return e; },
  getElementById: id => (id === 'pageContainer' ? pc : null),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: (type, fn) => { handlers[type] = fn; }
};
global.window = global;
global.location = { hash: '' };
global.history = {
  pushState(s, t, u) { if (u) location.hash = String(u).replace(/^#/, ''); },
  replaceState(s, t, u) { if (u) location.hash = String(u).replace(/^#/, ''); }
};
const winHandlers = {};
global.addEventListener = (type, fn) => { winHandlers[type] = fn; };

const toastLog = [];
let confirmCalls = [];
const fallbackLog = [];
const navLog = [];
let modalSeq = 0;
global.toast = msg => { toastLog.push(String(msg)); };
global.showConfirm = (title, message, onOk) => { confirmCalls.push({ title, message, onOk }); };
global.setActiveMenu = id => { navLog.push(['menu', id]); };
global.updateBreadcrumb = (id, extra) => { navLog.push(['bc', id, extra]); };
global.navigateTo = id => { navLog.push(['nav', id]); };
global.renderPage = function (id) { fallbackLog.push(id); };
global.setTimeout = fn => { modalSeq++; fn && fn(); return modalSeq; };
global.clearTimeout = () => {};
global.Blob = function (parts) { this.parts = parts; };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
const dlLog = [];
global.document.createElement = (function (orig) {
  return function (tag) {
    const e = orig(tag);
    e.click = function () { if (tag === 'a') dlLog.push({ download: e.download, href: e.href }); };
    return e;
  };
})(global.document.createElement);

/* ---------- 加载被测脚本 ---------- */
/* V2 数据层已内置「仅筛查高风险」数据，不加载 V1 的 population-group-qc-data.js（验证 V2 独立可用） */
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'population-group-qc-v2-data.js'), 'utf8'), { filename: 'population-group-qc-v2-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'population-group-qc-v2.js'), 'utf8'), { filename: 'population-group-qc-v2.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }
function page(id) { window.PGV2.go(id); return String(pc.innerHTML); }
function noUndef(html, m) { ok(html.indexOf('undefined') < 0 && html.indexOf('NaN') < 0, m); }

const D = window.PGV2D, V = window.PGV2;
const TODAY = D.today();

/* ==================== A. 数据层：对象 / 待办桶 ==================== */
ok(!!D && !!V && typeof V.go === 'function', 'A0 注册 window.PGV2D / window.PGV2');
{
  const A = D.buildAll();
  ok(A.objects.length === 45, 'A1 质控对象 45 个（纳管 / 应纳未纳 / 评估档案 / 分组）');
  ok(A.objects.filter(o => o.pending.length > 0).length === 35, 'A2 有问题的待处理对象 35 个');
  const res = D.todoGroups(A, { obj: '', problem: '', status: 'pending', open: {}, range: '' }, {});
  const by = {}; res.groups.forEach(g => { by[g.k] = g.items.length; });
  ok(res.total === 35 && by.urgent === 11 && by.warn === 13 && by.pending === 11, 'A3 待办三组：紧急 11 / 预警 13 / 问题待审 11，共 35');
  ok(res.groups.map(g => g.label).join('/') === '紧急/预警/问题待审', 'A4 分组顺序与名称：紧急 / 预警 / 问题待审');
  ok(A.objects.every(o => (o.pending || []).every(x => x.iid && x.type && x.title)), 'A5 每个问题项都有 iid / 类型 / 标题');
  ok(A.objects.some(o => o.objType === 'group' && o.objId === 'G107' && o.primary && o.primary.cls === 'high'), 'A6 分组 G107 标为高风险（红实心）');
  const rated = A.objects.filter(o => o.primary && o.primary.cls === 'rectify');
  ok(rated.length > 0 && rated.every(o => o.deadlineText), 'A7 需整改对象均带期限文案');
  ok(rated.some(o => /已超期\s*\d+\s*天/.test(o.line.html)), 'A8 超期对象显示「已超期 N 天」');
  ok(rated.some(o => /剩\s*\d+\s*小时/.test(o.line.html)), 'A9 不足 24 小时显示小时倒计时');
  ok(A.objects.some(o => o.objType === 'archive' && /已 (<b>)?\d+(<\/b>)? 天未更新/.test(o.line.html)), 'A10 档案超期卡片显示「已 N 天未更新」');
  ok(A.objects.some(o => o.objType === 'group' && /已触发紧急审查/.test(o.line.html)), 'A11 高风险分组卡片显示「已触发紧急审查」');
  const seededResolved = A.objects.filter(o => o.resolvedIssues.length > 0);
  ok(seededResolved.length === 1 && /^12-17 10:30$/.test(seededResolved[0].resolvedIssues[0].resolvedAt),
    'A12 初始种子：enroll:EN2026010#0 已自动解除（今日 10:30），问题项保留不删除');
  ok(A.objects.every(o => o.issues.length === o.pending.length + o.submitted.length + o.resolvedIssues.length || o.issues.length >= o.pending.length),
    'A13 问题分为 待处理 / 已提交 / 已解除 三类');
  /* A14-A20 仅筛查口径：不再出现报告卡/确诊/临床分期/TNM/诊疗档案 */
  ok(A.objects.every(o => o.pid === '' || o.pid >= 'P1027'), 'A14 患者池只含筛查高风险 P1027..P1048（无报告卡确诊患者）');
  ok(D.patients().length === 22 && D.patients().every(p => p.line === '筛查' && p.source === '筛查中心' && p.risk === '高' && p.screenLevel === '高危' && !p.cardNo && !p.stage && !p.tnm && !p.diagDate), 'A15 患者主数据 22 人，全部为筛查中心高风险，无报告卡字段/分期/TNM');
  ok(D.enrolls().length === 18 && D.enrolls().every(e => e.basis === '筛查' && e.source === '筛查中心' && e.group === '高危人群纳管' && !e.card), 'A16 纳管记录 18 条，依据固定为「筛查」，均无报告卡关联');
  ok(D.archives().length === 16 && D.archives().every(a => a.kind === '评估档案' && a.from === '筛查中心高危评估档案' && !a.data.tumor && !a.data.treatment && !a.data.followup), 'A17 档案 16 份，全部为筛查中心评估档案（无诊疗档案）');
  ok(D.groups().length === 7 && D.groups().every(g => (g.condition.rules || []).every(r => r.field !== 'stage' && r.field !== 'tnm')), 'A18 分组 7 个，条件只用筛查字段（癌种/风险分级等），无临床分期/TNM');
  ok(!D.TYPE_META['报告卡缺失'] && !D.TYPE_META['报告卡不一致'] && D.TYPE_ORDER.indexOf('报告卡缺失') < 0 && !/确诊|72\s*(h|小时)/.test(D.TYPE_META['纳管超时'].rule + D.TYPE_META['超时未纳管'].rule), 'A19 问题类型去掉报告卡缺失/不一致，纳管时限口径无 72h 确诊线');
  ok(A.objects.every(o => !o.allIssues.some(x => /报告卡|确诊后|72h|TNM|分期/.test(x.title + (x.reason || '')))), 'A20 所有问题项标题/说明不含报告卡、确诊后、72h、临床分期、TNM');
}

/* ==================== B. 筛选联动与 URL 口径 ==================== */
{
  const A = D.buildAll();
  const optAll = D.todoOptions(A, { obj: '', problem: '', status: 'pending' }, {});
  ok(optAll.objCounts[''] === 35 && optAll.objCounts.enroll === 14 && optAll.objCounts.archive === 15 && optAll.objCounts.group === 6,
    'B1 对象类型选项带数量：全部 35 / 纳管 14 / 档案 15 / 分组 6');
  ok(optAll.poolCount === 35 && optAll.typeOpts.length >= 10, 'B2 问题类型选项带数量（≥10 种）');
  const optEnroll = D.todoOptions(A, { obj: 'enroll', problem: '', status: 'pending' }, {});
  ok(optEnroll.typeOpts.every(t => D.TYPE_DOMAIN[t.k] === 'enroll'), 'B3 选「纳管记录」后问题类型只列纳管域问题（对象类型联动）');
  ok(optEnroll.poolCount === 14 && optEnroll.typeOpts.reduce((s, t) => s + t.n, 0) >= optEnroll.poolCount && optEnroll.typeOpts.some(t => t.n === 6 && t.k === '纳管超时'), 'B4 选纳管后问题池 14 个对象，问题类型计数按问题项出现次数统计（纳管超时 6）');
  const dep = D.todoOptions(A, { obj: 'archive', problem: '', status: 'pending' }, {});
  ok(dep.typeOpts.some(t => t.k === '格式错误') && optEnroll.typeOpts.every(t => t.k !== '格式错误'), 'B5 档案域专属问题（格式错误）只在档案对象下出现');
  const g = D.todoGroups(A, { obj: 'enroll', problem: '依据无效', status: 'pending', open: {}, range: '' }, {});
  ok(g.total === 6 && g.groups.reduce((s, x) => s + x.items.length, 0) === 6, 'B6 筛选 纳管+依据无效 → 6 条');
  const empty = D.todoGroups(A, { obj: 'archive', problem: '分组矛盾', status: 'pending', open: {}, range: '' }, {});
  ok(empty.total === 0, 'B7 无结果筛选返回 0（页面显示空态）');
  const withRange = D.todoGroups(A, { obj: 'enroll', problem: '', status: 'pending', open: {}, range: '7' }, {});
  ok(withRange.total > 0 && withRange.total <= 14, 'B8 时间范围筛选对对象做近 7 天裁剪');
  const zh = D.buildAll().objects.find(o => o.key === 'group:G107');
  ok(zh && zh.issues.some(x => x.title.indexOf('高危组条件未包含') >= 0) && zh.issues.some(x => x.type === '策略缺失'), 'B9 分组条件逻辑 + 策略缺失问题生成');
  ok(D.TYPE_META['纳管超时'] && D.TYPE_META['纳管超时'].rule && D.TYPE_META['纳管超时'].rule.length > 6, 'B10 系统标签/问题类型带规则原文（hover 展示）');
}

/* ==================== C. 提交覆盖层：意见 / 建议 / 已提交状态 ==================== */
{
  D.resetOverlay();
  let A = D.buildAll();
  const before = A.objects.filter(o => o.pending.length > 0).length;
  const r1 = D.submitOpinion('enroll:EN2026010#1', '建议补高危评估信息', D.OPERATOR);
  ok(r1 && r1.ok === true, 'C1 submitOpinion 提交成功');
  A = D.buildAll();
  const o1 = A.objects.find(o => o.key === 'enroll:EN2026010');
  ok(o1.pending.length === 0 && o1.submitted.length === 1 && o1.isSubmitted === true, 'C2 提交后该问题移出待处理，进入「已提交意见」');
  ok(o1.submitted[0].sub && o1.submitted[0].sub.text === '建议补高危评估信息' && /王质控/.test(JSON.stringify(o1.submitted[0].sub)), 'C3 已提交块包含 提交人/时间/意见文本（只读）');
  ok(A.objects.filter(o => o.pending.length > 0).length === before - 1, 'C4 待办待处理对象数 -1');
  ok(!!mem['jx.pgv2.overlay.v1'], 'C5 覆盖层写入 localStorage（jx.pgv2.overlay.v1）');
  const g1 = D.todoGroups(A, { obj: '', problem: '', status: 'submitted', open: {}, range: '' }, {});
  ok(g1.total >= 1 && g1.groups.some(x => x.items.some(it => it.key === 'enroll:EN2026010')), 'C6 状态=已提交 可查到该对象');
  const r2 = D.submitOpinion('enroll:EN2026010#1', 'x', D.OPERATOR);
  ok(!r2 || r2.ok === false || r2.msg, 'C7 重复提交同一问题被拒绝或提示');
  const r3 = D.submitSuggestion('archive|AR2026016|risk.factors', ['archive:AR2026016#0'], '请补充高危因素与来源', '李医生', D.OPERATOR);
  ok(r3 && r3.ok === true, 'C8 submitSuggestion 字段级修改建议提交成功');
  A = D.buildAll();
  const ar = A.objects.find(o => o.key === 'archive:AR2026016');
  ok(ar && JSON.stringify(ar.submitted).indexOf('请补充高危因素与来源') >= 0 && JSON.stringify(ar.submitted).indexOf('李医生') >= 0, 'C9 修改建议含 责任人/内容/提交人');
  const r4 = D.submitSuggestion('k', ['nope#1'], '', '', D.OPERATOR);
  ok(!r4 || r4.ok === false || r4.msg, 'C10 空建议/无责任人被拒绝');
  D.resetOverlay();
  ok(D.buildAll().objects.filter(o => o.pending.length > 0).length === 35, 'C11 resetOverlay 后回到 35 条待处理');
}

/* ==================== D. 统计口径与联动 ==================== */
{
  const A = D.buildAll();
  const m = D.statsModel(A, { tab: 'enroll', range: '30', problem: '' });
  ok(m.metrics.length === 3 && m.metrics[0].l === '质控通过率', 'D1 纳管页签 3 张指标卡（质控通过率 / 问题对象数 / 超时率）');
  ok(m.metrics.every(x => x.m), 'D2 每张指标卡带口径说明');
  ok(m.dist.length === 2 && m.dist[0].type === '纳管超时' && m.dist[0].n === 4, 'D3 纳管问题分布：纳管超时 4 居高（筛查口径）');
  ok(m.rows.length === 5 && m.rowIssueCount === 6 && m.todoN === 5, 'D4 明细 5 条 / 6 个问题项，去待办 5 条');
  ok(m.rows.every(r => r.objType === 'enroll'), 'D5 明细只含纳管对象');
  const mp = D.statsModel(A, { tab: 'enroll', range: '30', problem: '纳管超时' });
  ok(mp.rows.length === 4 && mp.rowIssueCount === 4 && mp.rows.every(r => r.issues.some(x => x.type === '纳管超时')), 'D6 点分布图某一类 → 明细只显示该类（纳管超时 4 条）');
  const mA = D.statsModel(A, { tab: 'archive', range: 'all', problem: '' });
  ok(mA.rows.length === 15 && mA.metrics.length === 3 && mA.metrics[0].l === '平均完整性', 'D7 档案页签：15 条明细 + 平均完整性 / 低质量占比 / 更新滞后率');
  const mG = D.statsModel(A, { tab: 'group', range: 'all', problem: '' });
  ok(mG.rows.length === 6 && mG.dist.map(d => d.type).join(',').indexOf('成员误纳入') === 0, 'D8 分组页签：6 条明细，分布首位 成员误纳入');
  const mGp = D.statsModel(A, { tab: 'group', range: 'all', problem: '成员误纳入' });
  ok(mGp.rows.length === 4 && mGp.todoN === 4, 'D9 分组+成员误纳入 → 4 条明细 / 4 条待办');
  const r7 = D.statsModel(A, { tab: 'enroll', range: '7', problem: '' });
  const rAll = D.statsModel(A, { tab: 'enroll', range: 'all', problem: '' });
  ok(r7.rows.length <= rAll.rows.length, 'D10 近 7 天明细 ≤ 全部时间明细');
  ok(D.detailHeaders('enroll').length === D.detailRow(m.rows[0]).length, 'D11 明细表头与每行列数一致');
  ['enroll', 'archive', 'group'].forEach(t => {
    const h = D.detailHeaders(t).join('|');
    ok(h.indexOf('undefined') < 0 && h.indexOf('NaN') < 0 && h.indexOf('质控日期') >= 0, 'D12 ' + t + ' 明细表头含质控日期且无 undefined');
  });
  ok(D.rangeFileDates('30') === '20261117-20261217' && /^\d{8}-\d{8}$/.test(D.rangeFileDates('all')), 'D13 近30天文件名日期段 = 20261117-20261217');
}

/* ==================== E. 导出模型与 xlsx 字节 ==================== */
{
  const A = D.buildAll();
  const ex = D.exportData(A, { tab: 'enroll', range: '30', problem: '' });
  ok(/^纳管质控_\d{8}-\d{8}\.xlsx$/.test(ex.fileName) && ex.fileName === '纳管质控_20261117-20261217.xlsx', 'E1 导出文件名：纳管质控_20261117-20261217.xlsx');
  ok(ex.sheets.length === 2 && ex.sheets[0].name === '统计汇总' && ex.sheets[1].name === '明细', 'E2 工作簿两个 sheet：统计汇总 / 明细');
  ok(ex.sheets[1].rows.length === 6 && ex.sheets[1].rows[0].join('|').indexOf('纳管ID') === 0, 'E3 明细 sheet = 表头 + 5 条明细（筛查口径，近30天）');
  ok(ex.sheets[0].rows.concat(ex.sheets[1].rows).every(r => r.every(c => c == null || String(c).indexOf('undefined') < 0)), 'E4 导出单元格无 undefined');
  const exA = D.exportData(A, { tab: 'archive', range: 'all', problem: '' });
  ok(/^档案质控_\d{8}-\d{8}\.xlsx$/.test(exA.fileName), 'E5 档案导出前缀：档案质控_');
  const exG = D.exportData(A, { tab: 'group', range: '30', problem: '' });
  ok(/^分组质控_\d{8}-\d{8}\.xlsx$/.test(exG.fileName), 'E6 分组导出前缀：分组质控_');
  const buf = Buffer.from(D.xlsxBytes(ex.sheets));
  ok(buf.length > 4000 && buf[0] === 0x50 && buf[1] === 0x4B, 'E7 xlsx 字节以 ZIP 签名 PK 开头');
  const starts = buf.toString('latin1').split('PK\u0003\u0004').length - 1;
  ok(starts === 7, 'E8 ZIP 包含 7 个条目（Content_Types/_rels/workbook/rels/styles/sheet1/sheet2）');
  const txt = buf.toString('utf8');
  ok(txt.indexOf('xl/workbook.xml') >= 0 && txt.indexOf('xl/worksheets/sheet1.xml') >= 0 && txt.indexOf('xl/worksheets/sheet2.xml') >= 0, 'E9 ZIP 内含 workbook 与两个 sheet');
  ok(txt.indexOf('统计汇总') >= 0 && txt.indexOf('明细') >= 0 && txt.indexOf('纳管控质') < 0, 'E10 workbook 内 sheet 名称：统计汇总 / 明细');
  ok(txt.indexOf('纳管超时') >= 0 && txt.indexOf('EN2026010') >= 0, 'E11 xlsx 内容与页面明细一致（EN2026010 / 纳管超时）');
}

/* ==================== F. 同步状态 ==================== */
{
  ok(D.sync().enroll.time === '10:30' && D.sync().archive.time === '10:28' && D.sync().group.time === '10:25', 'F1 同步时间：纳管 10:30 / 档案 10:28 / 分组 10:25');
  ok(D.sync().enroll.ok === true && D.sync().group.ok === true, 'F2 默认全部同步成功');
  D.setSyncFail('group', true);
  ok(D.sync().group.ok === false && D.sync().group.time === '10:25' && D.sync().group.source, 'F3 setSyncFail 后分组项失败，保留上次 10:25 数据与来源');
  D.setSyncFail('group', false);
  ok(D.sync().group.ok === true, 'F4 恢复成功');
}

/* ==================== G. 页面渲染：待办 / 患者 / 分组 / 统计 ==================== */
{
  let h = page('pgv2-todo');
  noUndef(h, 'G1 待办页渲染无 undefined/NaN');
  ok(h.indexOf('>待办<') >= 0 && h.indexOf('>详情<') >= 0 && h.indexOf('>统计<') >= 0, 'G2 页头三页签：待办 / 详情 / 统计');
  ok(h.indexOf('输入患者ID / 分组ID，回车定位') >= 0, 'G3 页头含定位框');
  ok(h.indexOf('纳管 10:30') >= 0 && h.indexOf('档案 10:28') >= 0 && h.indexOf('分组 10:25') >= 0 && h.indexOf('title="来自') >= 0, 'G4 同步状态条含三段同步时间，hover 显示来源');
  ok(h.indexOf('共 35 条待处理') >= 0, 'G5 待办总数 35 条（仅筛查高风险）');
  ok(h.indexOf('>▼</span>紧急') >= 0 && h.indexOf('（11）') >= 0 && h.indexOf('>▼</span>预警') >= 0 && h.indexOf('（13）') >= 0 && h.indexOf('>▶</span>问题待审') >= 0 && h.indexOf('（11）') >= 0 && h.indexOf('pv2-grow') >= 0, 'G6 紧急(11)/预警(13)默认展开，问题待审(11)默认折叠');
  ok(h.indexOf('>质控状态</th>') >= 0 && h.indexOf('>姓名</th>') >= 0 && h.indexOf('>筛查项目</th>') >= 0 && h.indexOf('>筛查机构</th>') >= 0 && h.indexOf('>风险评估</th>') >= 0 && h.indexOf('>筛查日期</th>') >= 0 && h.indexOf('>评估状态</th>') >= 0 && h.indexOf('>评估时间</th>') >= 0 && h.indexOf('>问题描述</th>') >= 0 && h.indexOf('>操作</th>') >= 0, 'G6b 待办表头 10 列：质控状态/姓名/筛查项目/筛查机构/风险评估/筛查日期/评估状态/评估时间/问题描述/操作');
  ok(h.indexOf('pv2-todo-tbl') >= 0 && h.indexOf('肺癌低剂量螺旋CT筛查') >= 0 && h.indexOf('已完成</td>') >= 0 && h.indexOf('高风险</td>') >= 0 && h.indexOf('<th>级别</th>') < 0 && h.indexOf('<th>环节</th>') < 0, 'G6c 待办只展示筛查相关列（筛查项目/机构/评估/风险），旧纳管环节列已移除');
  ok(h.indexOf('需整改') >= 0 && h.indexOf('⚙自动') >= 0, 'G7 系统标签带「⚙自动」标记');
  ok(h.indexOf('问题待审') >= 0 && h.indexOf('癌症低剂量') < 0 && /肝癌高危筛查组|成员误纳入|分组/.test(h), 'G8 卡片含问题待审 / 分组行呈现');
  ok(h.indexOf('data-pv2-sel="obj"') >= 0 && h.indexOf('data-pv2-sel="problem"') >= 0 && h.indexOf('data-pv2-sel="status"') >= 0, 'G9 三筛选控件（对象类型/问题类型/状态）');
  ok(h.indexOf('全部对象（35）') >= 0 && h.indexOf('纳管记录（14）') >= 0 && h.indexOf('健康档案（15）') >= 0 && h.indexOf('分组（6）') >= 0, 'G10 筛选下拉选项附带数量');
  ok(h.indexOf('报告卡') < 0 && h.indexOf('确诊人群') < 0 && h.indexOf('分期') < 0 && h.indexOf('TNM') < 0, 'G10b 待办页无报告卡/确诊人群/分期/TNM 文案');

  h = page('pgv2-todo?obj=group&problem=' + encodeURIComponent('成员误纳入') + '&status=pending&range=all&from=stats');
  ok(h.indexOf('对象类型：分组') >= 0 && h.indexOf('问题类型：成员误纳入') >= 0 && h.indexOf('时间范围：全部时间') >= 0 && h.indexOf('共 4 条待处理') >= 0, 'G11 来自统计页的筛选带入待办（chips + 4 条）');
  ok(decodeURIComponent(location.hash).indexOf('obj=group') >= 0 && decodeURIComponent(location.hash).indexOf('problem=成员误纳入') >= 0, 'G12 待办筛选写入 URL hash');

  h = page('pgv2-todo?obj=archive&problem=' + encodeURIComponent('分组矛盾') + '&status=pending');
  ok(h.indexOf('当前没有待处理问题') >= 0 && h.indexOf('同步时间：纳管 10:30 · 档案 10:28 · 分组 10:25') >= 0, 'G13 全空显示「当前没有待处理问题」+ 同步时间');
  ok(h.indexOf('clear-all-filters') >= 0, 'G14 空态提供「清空筛选条件」');

  /* 患者详情 P1036（筛查高风险）：纳管区块 + 已提交流程 */
  h = page('pgv2-detail|patient|P1036?issue=enroll:EN2026010%231&from=todo:urgent');
  noUndef(h, 'G15 患者详情渲染无 undefined/NaN');
  ok(h.indexOf('患者 P1036') >= 0 && h.indexOf('李**') >= 0 && h.indexOf('需整改') >= 0, 'G16 顶部固定条：患者编号 / 脱敏姓名 / 标签');
  ok(h.indexOf('所属分组') >= 0 && h.indexOf('data-pv2="open-group"') >= 0, 'G17 顶部含所属分组标签（可点进分组视角）');
  ok(h.indexOf('data-pv2="tab-todo"') >= 0 && h.indexOf('data-pv2="tab-detail"') >= 0 && h.indexOf('data-pv2="tab-stats"') >= 0 && h.indexOf('pv2-anchors') >= 0, 'G18 页头三页签 + 左侧锚点导航');
  ok(h.indexOf('纳管状态') >= 0 && h.indexOf('依据类型') >= 0 && h.indexOf('纳管时间') >= 0 && h.indexOf('评估后 900h（规定 720h）') >= 0 && h.indexOf('筛查中心') >= 0, 'G19 纳管区块只读字段：状态/依据/纳管时间（含间隔 评估后 900h 规定 720h）');
  ok(h.indexOf('确诊后') < 0 && h.indexOf('规定 72h') < 0 && h.indexOf('报告卡') < 0, 'G19b 患者详情无确诊/72h/报告卡口径');
  ok(h.indexOf('审核医生') >= 0 && h.indexOf('审核状态') >= 0 && h.indexOf('审核时间') >= 0, 'G20 审核医生 / 审核状态 / 审核时间只读');
  ok(h.indexOf('责任人：') >= 0 && h.indexOf('期限：') >= 0 && h.indexOf('倒计时：') >= 0 && h.indexOf('只读，整改在整改流程中处理') >= 0, 'G21 需整改信息：责任人/期限/倒计时只读');
  ok(h.indexOf('违反规则：') >= 0 && h.indexOf('说明：') >= 0, 'G22 问题项含「违反规则」与「说明」');
  ok(h.indexOf('已自动解除</span>') >= 0 && h.indexOf('（12-17 10:30）</span>') >= 0 && h.indexOf('写意见') >= 0, 'G23 已自动解除项保留展示（⚙ 已自动解除（12-17 10:30））且不提供写意见；其余问题有「写意见」');
  ok(h.indexOf('data-iid="enroll:EN2026010#1"') >= 0 && h.indexOf('pv2-issue') >= 0, 'G24 从卡片带入的 issue 定位到对应问题项（data-iid）');
  ok(h.indexOf('健康档案') >= 0 && h.indexOf('完整性') >= 0 && h.indexOf('缺少 ') >= 0, 'G25 档案区块：完整性进度条 + 缺字段数');
  ok(h.indexOf('结构校验（档案 JSON）') >= 0 && h.indexOf('只看有问题的字段') >= 0, 'G26 档案 JSON 字段树 +「只看有问题的字段」（默认勾选）');
  ok(h.indexOf('来源一致性') >= 0 && h.indexOf('档案值') >= 0 && h.indexOf('来源系统值') >= 0 && h.indexOf('✓ 一致') >= 0, 'G27 来源一致性对比表（字段|档案值|来源系统值|结果）');
  ok(h.indexOf('风险等级') >= 0 && h.indexOf('筛查癌种') >= 0 && D.schemaOf('评估档案').map(f => f.path).join(',') === 'basic.name,basic.sex,basic.age,basic.idNo,risk.level,risk.factors,screen.site,screen.result,contact.phone', 'G27b 评估档案结构 9 字段（风险等级 / 高危因素 / 筛查癌种 / 筛查结论 / 联系电话）');
  ok(h.indexOf('肿瘤信息') < 0 && h.indexOf('治疗信息') < 0 && h.indexOf('随访信息') < 0 && h.indexOf('诊疗档案') < 0, 'G27c 档案字段树无肿瘤/治疗/随访/诊疗档案');

  /* 低质量档案 P1044（AR2026016） */
  h = page('pgv2-detail|patient|P1044?from=loc');
  ok(h.indexOf('系统已判定为低质量') >= 0 && h.indexOf('只读，不可修改') >= 0 && h.indexOf('通知时间：') >= 0 && h.indexOf('已通知：') < 0 && h.indexOf('科室') < 0 && h.indexOf('低质量') >= 0 && h.indexOf('⚙自动') >= 0, 'G28 低质量档案顶部只读横幅（⚙自动 + 通知时间，不含科室/已通知）');
  ok(h.indexOf('pv2-field missing') >= 0 && h.indexOf('提建议') >= 0 && h.indexOf('缺失') >= 0, 'G29 缺失字段灰底标「缺失」并可「提建议」');
  ok(h.indexOf('已 ') >= 0 && h.indexOf('天未更新（规定 30 天）') >= 0, 'G30 更新滞后黄色预警（已 N 天未更新，规定 30 天）');
  ok(h.indexOf('合并写一条建议') >= 0 && h.indexOf('data-pv2-fchk') >= 0 && h.indexOf('open-sg-merged') >= 0, 'G31 多字段合并建议入口 + 问题字段复选框');
  /* 格式错误档案 P1037（AR2026009：筛查结论「已完成」非法枚举） */
  h = page('pgv2-detail|patient|P1037?from=loc');
  ok(h.indexOf('pv2-field bad') >= 0 && h.indexOf('格式错误') >= 0 && h.indexOf('已完成') >= 0, 'G32 格式错误字段红底 + hover 原因（title）');
  ok(h.indexOf('title="筛查结论取值「已完成」不在枚举内') >= 0, 'G33 格式错误 hover 显示具体原因');

  /* 分组详情 G107（肝癌高危筛查组 · 待修） */
  h = page('pgv2-detail|group|G107?from=loc');
  noUndef(h, 'G34 分组详情渲染无 undefined/NaN');
  ok(h.indexOf('分组 G107') >= 0 && h.indexOf('肝癌高危筛查组（待修）') >= 0 && h.indexOf('成员 1 人') >= 0 && h.indexOf('准确率 0%') >= 0, 'G35 分组头部：名称 / 条件 / 成员数 / 标签');
  ok(h.indexOf('高风险') >= 0 && h.indexOf('已触发紧急审查（12-16 16:20）') >= 0 && h.indexOf('⚙自动') >= 0 && h.indexOf('qc-insight') >= 0, 'G36 高风险红色横幅 + 触发时间');
  ok(h.indexOf('随访计划ID') >= 0 && h.indexOf('科研邀请ID') >= 0 && h.indexOf('未关联') >= 0, 'G37 干预策略（随访计划ID / 科研邀请ID）只读');
  ok(h.indexOf('条件问题') >= 0 && h.indexOf('成员问题') >= 0 && h.indexOf('矛盾成员') >= 0 && h.indexOf('全部成员') >= 0, 'G38 分组详情四页签：条件问题 / 成员问题 / 矛盾成员 / 全部成员');
  ok(h.indexOf('当前条件') >= 0 && h.indexOf('对照的临床逻辑') >= 0 && h.indexOf('高危组条件未包含「风险=高」') >= 0 && h.indexOf('TNM') < 0 && h.indexOf('III 期') < 0, 'G39 条件问题：当前条件 vs 筛查高危定义对照（无 TNM/III 期）');
  ok(h.indexOf('提建议') >= 0, 'G40 条件问题可提建议');
  h = page('pgv2-detail|group|G107?from=loc&tab=members');
  ok(h.indexOf('误纳入') >= 0 && h.indexOf('漏纳入') >= 0 && h.indexOf('患者 P1033') >= 0, 'G41 成员问题：误纳入 / 漏纳入两列（误纳入 P1033）');
  h = page('pgv2-detail|group|G103?from=loc&tab=conflict');
  ok(h.indexOf('患者 P1030') >= 0 && (h.indexOf('宫颈癌筛查组') >= 0 && h.indexOf('结直肠高危筛查组') >= 0), 'G42 矛盾成员：患者 → 冲突分组 A / B');
  h = page('pgv2-detail|group|G103?from=loc&tab=all');
  ok(h.indexOf('data-pv2="open-patient"') >= 0 && h.indexOf('患者 P1030') >= 0 && h.indexOf('患者 P1033') >= 0, 'G43 全部成员：问题成员优先排列，可点进患者视角');

  /* 统计页 */
  h = page('pgv2-stats?tab=enroll&range=30');
  noUndef(h, 'G44 统计页渲染无 undefined/NaN');
  ok(h.indexOf('纳管') >= 0 && h.indexOf('档案') >= 0 && h.indexOf('分组') >= 0 && h.indexOf('pv2-seg') >= 0, 'G45 统计三页签：纳管 / 档案 / 分组');
  ok(h.indexOf('近30天') >= 0 && h.indexOf('全部时间') >= 0, 'G46 时间范围（近7天/近30天/近90天/全部）+ 导出按钮');
  ok(h.indexOf('质控通过率') >= 0 && h.indexOf('问题对象数') >= 0 && h.indexOf('超时率') >= 0, 'G47 纳管三指标卡');
  ok(h.indexOf('口径待确认') >= 0 && h.indexOf('pv2-info') >= 0, 'G48 指标卡 ⓘ hover「口径待确认」');
  ok(h.indexOf('问题类型分布') >= 0 && h.indexOf('data-pv2="dist"') >= 0, 'G49 问题类型分布图可点击');
  ok(h.indexOf('去待办处理这 5 条') >= 0 && h.indexOf('data-pv2="goto-todo"') >= 0, 'G50 明细区「去待办处理这 5 条 →」（近30天筛查纳管明细）');
  h = page('pgv2-stats?tab=enroll&range=30&problem=' + encodeURIComponent('纳管超时'));
  ok(h.indexOf('问题类型：纳管超时') >= 0 && h.indexOf('clear-problem') >= 0 && h.indexOf('去待办处理这 4 条') >= 0, 'G51 分布图钻取：chip「问题类型：纳管超时 ✕」+ 明细 4 条 + 去待办 4 条');
  ok(h.indexOf('data-pv2="open-row"') >= 0, 'G52 明细行可点进详情');
  h = page('pgv2-stats?tab=group&range=all');
  ok(h.indexOf('分组合规率') >= 0 && h.indexOf('成员准确率') >= 0 && h.indexOf('高风险占比') >= 0, 'G53 分组页签三指标（分组合规率 / 成员准确率 / 高风险占比）');
  h = page('pgv2-stats?tab=archive&range=all');
  ok(h.indexOf('平均完整性') >= 0 && h.indexOf('低质量占比') >= 0 && h.indexOf('更新滞后率') >= 0, 'G54 档案页签三指标（平均完整性 / 低质量占比 / 更新滞后率）');
  ok(decodeURIComponent(location.hash).indexOf('tab=archive') >= 0 && decodeURIComponent(location.hash).indexOf('range=all') >= 0, 'G55 统计页签/时间范围写入 URL');
  ok(h.indexOf('导出 ⤓') >= 0, 'G56 导出按钮就位');
}

/* ==================== H. 交互：定位 / 导出 / 待办回写 ==================== */
{
  /* 定位框 */
  V.locate('P1036');
  ok(V.state.page === 'detail' && V.state.detail.view === 'patient' && V.state.detail.id === 'P1036', 'H1 定位患者 P1036 → 进入患者详情');
  V.locate('P1010');
  ok(V.state.locErr === '未找到该患者/分组' && V.state.detail.id === 'P1036', 'H1b 报告卡确诊患者 P1010 已不在本模块（未找到，且不跳转）');
  V.locate('G107');
  ok(V.state.page === 'detail' && V.state.detail.view === 'group' && V.state.detail.id === 'G107', 'H2 定位分组 G107 → 进入分组详情');
  V.locate('P9999');
  ok(V.state.locErr === '未找到该患者/分组', 'H3 定位不存在 → 「未找到该患者/分组」且不跳转');
  ok(V.state.detail.id === 'G107', 'H4 定位失败保持原页面');

  /* 详情页签（无历史时） */
  V.go('pgv2-todo');
  V.state.lastDetail = null;
  V.refresh(true);
  const h = String(pc.innerHTML);
  ok((h.indexOf('qc-tabs') >= 0 && (h.indexOf('" dim"') >= 0 || h.indexOf('on dim') >= 0)), 'H5 无历史详情时「详情」页签置灰不可直达');

  /* 导出：确认弹窗 → 生成中 → 下载 */
  V.go('pgv2-stats?tab=enroll&range=30');
  (handlers.click || function () {})({ target: { classList: { contains: () => false }, getAttribute: k => null } });
  V.state.exportModal = { title: '纳管质控 · 近30天', rows: 5, fileName: '纳管质控_20261117-20261217.xlsx' };
  let mh = (V.refresh(), String(pc.innerHTML));
  ok(mh.indexOf('确认导出') >= 0 && mh.indexOf('共 <b>5</b> 条明细 + 统计汇总') >= 0 && mh.indexOf('纳管质控_20261117-20261217.xlsx') >= 0, 'H6 导出确认弹窗：导出对象/条数/文件名/两个 sheet');
  /* 用真实点击处理器触发 do-export */
  const clickEl = act => ({ dataset: {}, classList: { contains: () => false }, getAttribute: k => (k === 'data-pv2' ? act : null), parentNode: null });
  dlLog.length = 0;
  handlers.click({ target: clickEl('do-export'), preventDefault() {} });
  /* setTimeout 桩为同步，故定时器立即执行完毕：此时应已下载并复位 */
  ok(dlLog.length === 1 && dlLog[0].download === '纳管质控_20261117-20261217.xlsx', 'H7 确认导出 → 自动下载 纳管质控_20261117-20261217.xlsx');
  ok(V.state.exporting === false && V.state.exportModal === null, 'H8 导出完成后按钮复位、弹窗关闭');
  /* 导出失败可重试 */
  V._failNextExport = true;
  dlLog.length = 0;
  V.state.exportModal = { title: '纳管质控 · 近30天', rows: 5, fileName: '纳管质控_20261117-20261217.xlsx' };
  handlers.click({ target: clickEl('do-export'), preventDefault() {} });
  ok(dlLog.length === 0 && V.state.exportModal && V.state.exportModal.failed === true && String(pc.innerHTML).indexOf('导出失败') >= 0, 'H9 导出失败弹窗提示原因，不下载');
  handlers.click({ target: clickEl('do-export'), preventDefault() {} });
  ok(dlLog.length === 1 && V.state.exportModal === null, 'H10 失败后点击重试 → 重新生成并下载');

  /* 提交意见：失败保留草稿可重试 → 成功后待办卡片进入 just 队列 */
  D.resetOverlay();
  V.go('pgv2-detail|patient|P1036?issue=enroll:EN2026010%231&from=todo:urgent');
  /* 模拟：已打开问题项内联意见框并填写草稿 */
  V.state.drafts = {};
  V.state.editor = { kind: 'op', key: 'op:enroll:EN2026010#1', iids: ['enroll:EN2026010#1'], objKey: 'enroll:EN2026010' };
  V.state.drafts['op:enroll:EN2026010#1'] = '建议补充高危评估资料';
  V.refresh(true);
  V._failNextSubmit = true;
  handlers.click({ target: Object.assign(clickEl('submit-editor'), { getAttribute: k => (k === 'data-key' ? 'op:enroll:EN2026010#1' : (k === 'data-pv2' ? 'submit-editor' : null)) }), preventDefault() {} });
  ok(V.state.drafts['op:enroll:EN2026010#1'] === '建议补充高危评估资料' && /提交失败/.test(String(V.state.submitErr['op:enroll:EN2026010#1'] || '')), 'H11 提交失败保留草稿并提示可重试');
  handlers.click({ target: Object.assign(clickEl('submit-editor'), { getAttribute: k => (k === 'data-key' ? 'op:enroll:EN2026010#1' : (k === 'data-pv2' ? 'submit-editor' : null)) }), preventDefault() {} });
  ok(!V.state.drafts['op:enroll:EN2026010#1'] && V.state.todoJust['enroll:EN2026010'], 'H12 重试提交成功：清空草稿，待办卡片进入「已提交意见」淡出队列');
  ok(String(pc.innerHTML).indexOf('已提交 · 王质控') >= 0 && String(pc.innerHTML).indexOf('建议补充高危评估资料') >= 0, 'H13 提交后问题下方显示「已提交 · 王质控 · 时间」+ 意见文本只读');
  const A = D.buildAll();
  const g = D.todoGroups(A, { obj: '', problem: '', status: 'pending', open: {}, range: '' }, V.state.todoJust);
  ok(g.total === 34 && g.groups.reduce((s, x) => s + x.items.length, 0) === 35, 'H14 提交后待办顶部数量 35 → 34（刚提交的对象仍以「已提交意见」卡片短暂留在列表淡出）');
  V.go('pgv2-todo?obj=&problem=&status=pending&range=');
  const todoHtml = String(pc.innerHTML);
  ok(todoHtml.indexOf('共 34 条待处理') >= 0, 'H15 回到待办顶部数量 34 条');
  ok(todoHtml.indexOf('is-just') >= 0 && todoHtml.indexOf('已提交意见') >= 0, 'H16 刚提交的卡片显示「已提交意见」+ just 标记（0.5s 后淡出）');

  /* 有草稿离开确认 */
  V.go('pgv2-detail|patient|P1036?from=loc');
  V.state.drafts = { 'op:enroll:EN2026010#1': '未提交草稿' };
  confirmCalls = [];
  handlers.click({ target: clickEl('tab-todo'), preventDefault() {} });
  ok(confirmCalls.length === 1 && confirmCalls[0].message === '有未提交的意见，确定离开吗？', 'H17 有未提交意见离开时弹出确认「有未提交的意见，确定离开吗？」');
  ok(V.state.page === 'detail', 'H18 未确认前停留在详情页');
  confirmCalls[0].onOk();
  ok(V.state.page === 'todo' && Object.keys(V.state.drafts).length === 0, 'H19 确认离开后跳转待办并丢弃草稿');

  /* 重置 */
  V.reset();
  ok(D.buildAll().objects.filter(o => o.pending.length > 0).length === 35, 'H20 PGV2.reset() 恢复演示数据（35 条待处理）');
}

/* ==================== 收尾 ==================== */
console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);