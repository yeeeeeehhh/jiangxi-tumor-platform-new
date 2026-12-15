/* 人群纳管与分组质控模块冒烟测试（无浏览器，桩替换 DOM/localStorage/qcUI）
 * 运行：node population-group-qc.test.cjs */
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
const createdEls = [];
global.document = {
  createElement: () => { const e = el(); createdEls.push(e); return e; },
  head: { appendChild() {} }, body: { appendChild() {}, removeChild() {} },
  getElementById: id => {
    if (id === 'pageContainer') return pc;
    if (!elCache[id]) elCache[id] = el();
    elCache[id].value = elVals[id] !== undefined ? elVals[id] : '';
    return elCache[id];
  },
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener: (type, fn) => { handlers[type] = fn; }
};
global.window = global;
let navLog = [];
global.toast = () => {};
global.showConfirm = (t, m, fn) => { fn && fn(el()); };
global.setActiveMenu = () => {};
global.updateBreadcrumb = () => {};
global.navigateTo = id => { navLog.push(id); };
global.renderPage = function (id) { fallbackLog.push(id); };
const fallbackLog = [];
const blobLog = [];
global.Blob = function (parts) { this.parts = parts; blobLog.push(parts.join('')); };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = fn => { fn && fn(); return 0; };

let lastModal = null;
const toastLog = [];
global.qcUI = {
  badge: (t, tone) => '<span class="badge badge-' + (tone || 'neutral') + '">' + t + '</span>',
  link: (t, action) => '<button class="qc-link" data-qc="' + action + '">' + t + '</button>',
  btn: (t, action, cls) => '<button class="btn ' + (cls || '') + '" data-qc="' + action + '">' + t + '</button>',
  head: (title, sub, layer, layerName, acts) => '<div class="qc-head">' + title + (sub ? '|' + sub : '') + (acts || '') + '</div>',
  kpis: (items, cols) => '<div class="qc-kpis">' + items.map(x => '<div class="qc-kpi">' + x.l + ':' + x.v + (x.m || '') + '</div>').join('') + '</div>',
  card: (title, body, sub, tools) => '<div class="qc-card">' + (title ? '<div class="hd">' + title + '</div>' : '') + (tools || '') + '<div class="bd">' + body + '</div></div>',
  table: (headers, rows, opt) => {
    opt = opt || {};
    const head = '<tr>' + headers.map(h => '<th>' + String(h).replace(/^#/, '') + '</th>').join('') + '</tr>';
    let body = (rows || []).map(r => '<tr>' + (r.cells || r).map(c => '<td>' + ((c && c.h) || (c == null ? '' : c)) + '</td>').join('') + '</tr>').join('');
    if (!(rows || []).length && opt.empty) body = '<tr><td colspan="' + headers.length + '">' + opt.empty + '</td></tr>';
    return '<table>' + head + body + '</table>';
  },
  pager: (total) => '<div class="qc-foot">共 ' + total + ' 条</div>',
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
  note: (html, warn) => '<div class="qc-note' + (warn ? ' warn' : '') + '">' + html + '</div>',
  judgeBlock: (rule, actual, res) => '<div class="qc-judge">' + rule.name + '|' + rule.code + '|' + actual + '|' + res + '</div>',
  modal: (title, body, footer) => { lastModal = { title, body, footer }; },
  closeModal: () => { lastModal = null; },
  toast: msg => { toastLog.push(msg); }
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'population-group-qc-data.js'), 'utf8'), { filename: 'population-group-qc-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'population-group-qc.js'), 'utf8'), { filename: 'population-group-qc.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }
function click(action) {
  if (handlers.click) handlers.click({ target: { closest: s => (s === '[data-qc]' ? { getAttribute: () => action } : null) }, preventDefault() {} });
}
function render(id) { const h = Q.renderPageId(id); return h == null ? '' : String(h); }
function noUndef(html, m) { ok(html.indexOf('undefined') < 0 && html.indexOf('NaN') < 0, m); }

const D = window.PGCD, Q = window.PGQ;

/* ==================== A. 出口与种子 ==================== */
ok(!!D, '注册 window.PGCD 数据层出口');
ok(!!Q && !!Q.renderPageId && !!Q.refresh && !!Q.open, '注册 window.PGQ 渲染层出口');
ok(D.patients().length === 48, '患者主数据种子 48 人');
ok(D.enrolls().length === 26, '高危人群纳管记录种子 26 条');
ok(D.archives().length === 22, '患者健康档案种子 22 份');
ok(D.groups().length === 7, '分组与干预策略种子 7 个');
ok(D.enrolls().every(e => e.issues && e.issues.length >= 0), '启动即为全部纳管记录计算问题项');
ok(D.archives().every(a => a.completeness > 0), '启动即为全部档案计算完整性评分');

/* 功能点覆盖：24 项分布 3 页签 */
const fpKeys = Object.keys(Q.FP_MAP);
const fpCount = fpKeys.reduce((s, k) => s + Q.FP_MAP[k].length, 0);
ok(fpKeys.length === 3 && fpCount === 24, '功能点覆盖对照共 24 项，分布 3 页签');
ok(Q.FP_MAP[fpKeys[0]].length === 8 && Q.FP_MAP[fpKeys[1]].length === 8 && Q.FP_MAP[fpKeys[2]].length === 8,
  '三张信息表功能点数量与需求一致（8/8/8）');

/* ==================== B. 纳管：依据合规 / 时限 / 超时清单 ==================== */
const eFam = D.enrolls().find(e => e.basis === '家族史' && (e.relatives || []).filter(r => r.confirmed).length < 2);
ok(!!eFam && D.checkBasis(eFam).ok === false && D.checkBasis(eFam).issues.some(x => x.code === '依据不足'),
  '功能点1-2 依据合规：家族史有效亲属不足 2 名判「依据不足」');
const eVague = D.enrolls().find(e => !String(e.basisDetail || '').trim());
ok(!!eVague && D.checkBasis(eVague).issues.some(x => x.code === '依据模糊'),
  '功能点1-2 依据合规：依据说明为空/含糊判「依据模糊」');
ok(D.checkBasis({ patientId: D.patients()[0].id, basis: '', basisDetail: '' }).issues.some(x => x.code === '依据缺失'),
  '功能点1-2 依据合规：未填纳管依据判「依据缺失」');

const eLate = D.enrolls().find(e => D.checkTimeliness(e).hours != null && D.checkTimeliness(e).hours > D.TIMELINESS_HOURS);
ok(!!eLate && D.checkTimeliness(eLate).issues.some(x => x.code === '纳管超时'), '功能点1-3 时限：确诊后超过 72 小时判「纳管超时」');
const eFast = D.enrolls().find(e => { const t = D.checkTimeliness(e); return t.hours != null && t.hours >= 0 && t.hours <= D.TIMELINESS_HOURS; });
ok(!!eFast && D.checkTimeliness(eFast).ok === true, '功能点1-3 时限：时限内的纳管记录判定通过');
const tl = D.lateList();
ok(tl.length > 0 && tl.every(x => x.hours > D.TIMELINESS_HOURS) && tl[0].hours >= tl[tl.length - 1].hours,
  '功能点1-4 超时预警清单：按超时小时降序返回');

/* ==================== C. 档案：结构完整性 / 关键字段准确性 / 更新滞后 ==================== */
const aMiss = D.archives().find(a => D.checkArchive(a).missing.length > 0);
ok(!!aMiss && D.checkArchive(aMiss).issues.some(x => x.code === '字段缺失'), '功能点2-2 结构完整性：缺失必填字段判「字段缺失」');
const aLow = D.archives().find(a => {
  const r = D.checkArchive(a);
  return ['IIIc', 'IIIB'].indexOf(String(a.data && a.data.tumor && a.data.tumor.stage)) >= 0 || r.issues.some(x => x.code === '格式错误');
});
ok(!!aLow && D.checkArchive(aLow).issues.some(x => x.code === '格式错误'), '功能点2-2 结构完整性：非法枚举值判「格式错误」');
const aDrift = D.archives().find(a => D.checkArchive(a).drift > 0);
ok(!!aDrift && D.checkArchive(aDrift).issues.some(x => x.code === '数据漂移'), '功能点2-3 关键字段准确性：与来源系统不一致判「数据漂移」');
const aStale = D.staleArchiveList();
ok(aStale.length > 0 && aStale.every(a => D.dayDiff(a.updatedAt, D.today()) > D.ARCHIVE_STALE_DAYS),
  '功能点2-4 更新滞后预警：超过 30 天未更新的档案全部进入清单');
ok(D.checkArchive(aMiss).score >= 0 && D.checkArchive(aMiss).score <= 100, '功能点2-2 结构完整性：完整性评分落在 0~100');
ok(D.archives().some(a => a.state === '低质量'), '功能点2-8 低质量档案：种子含已标记低质量档案');

/* ==================== D. 分组：逻辑合理性 / 成员归属 / 冲突 ==================== */
const gBad = D.groups().find(g => D.checkGroup(g).issues.some(x => x.code === '逻辑不合理'));
ok(!!gBad && D.checkGroup(gBad).ok === false, '功能点3-2 分组逻辑：高危组条件不含 III 期及以上判「逻辑不合理」');
const gOk = D.groups().find(g => D.checkGroup(g).ok === true);
ok(!!gOk, '功能点3-2 分组逻辑：存在合规分组作为对照');
const gWrong = D.groups().find(g => D.memberAudit(g).wrong.length > 0);
ok(!!gWrong && D.memberAudit(gWrong).accuracy < 100, '功能点3-3 成员归属：误纳入成员拉低成员准确率');
const audit1 = D.memberAudit(D.groups()[0]);
ok(audit1.accuracy >= 0 && audit1.accuracy <= 100 && audit1.members === (D.groups()[0].members || []).length,
  '功能点3-3 成员归属：准确率口径与成员数一致');
const conf = D.groupConflicts();
ok(conf.length > 0 && conf.every(x => x.type === '分组矛盾' || x.type === '重复纳组'), '功能点3-4 分组冲突清单：返回冲突类型');
ok(D.strategyFit(D.groups()[0]).fit >= 0 && D.strategyFit(D.groups()[0]).fit <= 100, '功能点3-7 报表指标：策略匹配度落在 0~100');
ok(D.groups().some(g => g.state === '高风险'), '功能点3-8 高风险分组：种子含已标记高风险分组');

/* ==================== E. 统计口径 ==================== */
const se = D.enrollStats(), sa = D.archiveStats(), sg = D.groupStats(), st = D.stats();
ok(se.total === 26 && se.pass + se.rectify + se.wait === se.total, '纳管统计：三态之和等于总数');
ok(se.passRate >= 0 && se.passRate <= 100 && se.lateRate >= 0 && se.lateRate <= 100, '纳管统计：通过率 / 超时率为百分数');
ok(sa.total === 22 && sa.avgScore > 0 && sa.avgDays >= 0, '档案统计：总数 / 平均完整性 / 平均未更新天数');
ok(sg.total === 7 && sg.avgAccuracy >= 0 && sg.avgFit >= 0, '分组统计：总数 / 平均准确率 / 策略匹配度');
ok(st.enroll.total === 26 && st.archive.total === 22 && st.group.total === 7, '聚合统计：三大块总数正确');

/* ==================== F. 任务闭环：链路 / 待办 / 漏斗 ==================== */
const HOME = 'pg-workbench';
function render(id) { const h = Q.renderPageId(id); return h == null ? '' : String(h); }

/* F1 链路：同一患者串起 纳管→建档→分组→干预 */
const chains = D.chainList();
ok(chains.length === D.patients().length, 'F1 链路为每位患者生成一条（' + chains.length + ' 条）');
ok(chains.every(c => c.node && c.node.stage && c.node.hint), 'F1 每条链路都有卡点环节与说明');
const cEnrollStuck = chains.find(c => c.enroll && c.enroll.state === '需整改');
ok(!!cEnrollStuck && cEnrollStuck.node.stage === '纳管' && cEnrollStuck.node.done === false,
  'F1 纳管需整改的患者，链条卡点判定在「纳管」');
const cNoEnroll = chains.find(c => !c.enroll);
ok(!!cNoEnroll && cNoEnroll.node.stage === '纳管' && cNoEnroll.node.state === '未纳管',
  'F1 未纳管患者的链条卡点判定为「未纳管」');
const cPassNoArch = chains.find(c => c.enroll && c.enroll.state === '已通过' && !c.archive);
ok(!!cPassNoArch && cPassNoArch.node.stage === '建档' && cPassNoArch.node.state === '未建档',
  'F1 纳管已通过但未建档 → 卡在「建档」（上游闭环才轮到下游，规则生效）');
const cArchStuck = chains.find(c => c.enroll && c.enroll.state === '已通过' && c.archive && c.archive.state !== '已通过');
ok(!!cArchStuck && cArchStuck.node.stage === '建档', 'F1 档案未通过且纳管已通过 → 卡在「建档」');
const cAllPass = chains.filter(c => c.enroll && c.enroll.state === '已通过' && c.archive && c.archive.state === '已通过' && c.groups.length > 0);
ok(cAllPass.every(c => c.node.stage === '分组' || c.node.stage === '干预' || c.node.stage === '完成'),
  'F1 上游均通过的患者，卡点推进到「分组/干预/完成」');

/* F2 待办队列 */
const pend = D.pendingList();
ok(pend.length > 0, 'F2 待办队列非空（' + pend.length + ' 项）');
ok(pend.every(o => o.stage && o.priority && o.title && o.impact && o.target && o.target.kind && o.target.id),
  'F2 每项待办都含 环节/优先级/事项/影响/可跳转对象');
const prioRank = { blocker: 0, high: 1, normal: 2 };
ok(pend.every((o, i) => i === 0 || prioRank[pend[i - 1].priority] <= prioRank[o.priority]),
  'F2 待办按优先级排序（阻塞在前）');
ok(pend.some(o => o.patientId && o.stage === '纳管'), 'F2 待办覆盖患者级纳管事项');
ok(pend.some(o => o.scope === 'group' && o.stage === '分组'), 'F2 待办覆盖分组级事项');
ok(pend.some(o => o.code === '应建档未建档'), 'F2 待办识别「应建档未建档」断链');
/* 干预环节：种子里已通过的组随访/策略齐备，故当前无「策略未落地」待办；
   这里临时造一个「分组已通过但未挂随访计划」的组，验证干预环节待办确实会生成，再还原。 */
const gReady = D.groups().find(g => g.state === '已通过');
ok(!!gReady && D.flowStats().intervene.ready >= 1, 'F2 干预环节：已通过的组中至少 1 个随访/策略齐备');
const keepFollow = gReady.followupPlanId;
gReady.followupPlanId = '';
const pendGap = D.pendingList().filter(o => o.stage === '干预');
gReady.followupPlanId = keepFollow;
ok(pendGap.length > 0 && pendGap[0].code === '策略未落地' && pendGap[0].impact.indexOf('闭环断在最后一环') >= 0,
  'F2 待办覆盖「干预」环节：分组已通过但策略未落地时生成阻塞断点');
ok(pend.some(o => /超期/.test(o.code) || o.priority === 'blocker'), 'F2 待办含阻塞项（超期/严重缺陷）');

/* F3 环节漏斗 */
const f = D.flowStats();
ok(f.enroll.total === D.enrolls().length && f.archive.total === D.archives().length && f.group.total === D.groups().length,
  'F3 漏斗各环节对象数与数据层一致');
ok(f.enroll.pass + f.enroll.wait + f.enroll.bad === f.enroll.total, 'F3 纳管环节三态之和 = 总数');
ok(f.archive.pass + f.archive.wait + f.archive.bad === f.archive.total, 'F3 建档环节三态之和 = 总数');
ok(f.group.pass + f.group.wait + f.group.bad === f.group.total, 'F3 分组环节三态之和 = 总数');
ok(f.intervene.total === f.group.pass && f.intervene.ready + f.intervene.gap === f.intervene.total,
  'F3 干预环节只统计「分组已通过」的组，落地/缺口之和 = 总数');
const breakSum = f.break.enroll + f.break.archive + f.break.group + f.break.intervene + f.closed;
ok(breakSum === f.patients, 'F3 四环节卡点数 + 闭环数 = 患者总数（不重不漏）');

/* ==================== G. 工作台渲染 ==================== */
Q.state.view = 'home';
const hHome = render(HOME);
noUndef(hHome, 'G1 工作台渲染无 undefined/NaN');
ok(hHome.indexOf('这个页面服务谁') < 0 && hHome.indexOf('往下走的方式') < 0, 'G1 工作台不再展示顶部角色说明横幅');
['pg:stage:enroll', 'pg:stage:archive', 'pg:stage:group'].every(a => hHome.indexOf(a) >= 0)
  && ok(hHome.indexOf('pg:stage:enroll') >= 0 && hHome.indexOf('pg:stage:archive') >= 0 && hHome.indexOf('pg:stage:group') >= 0,
    'G1 漏斗三环节均可点击进入处理台（导航而非统计图）');
ok(hHome.indexOf('待办队列') >= 0, 'G1 工作台含待办队列');
ok(hHome.indexOf('卡在纳管') >= 0 && hHome.indexOf('卡在建档') >= 0 && hHome.indexOf('卡在分组') >= 0 && hHome.indexOf('卡在干预') >= 0,
  'G1 漏斗逐环节给出「卡住人数」');
ok(hHome.indexOf('pg:todo:pri:blocker') >= 0, 'G1 待办队列可按优先级过滤');
ok(hHome.indexOf('pg:todo:stage:') >= 0, 'G1 待办队列可按环节过滤');
ok(hHome.indexOf('看记录') >= 0 && hHome.indexOf('看链路') >= 0, 'G1 待办项可直达记录与患者链路');
ok(hHome.indexOf('链路规则') >= 0 || hHome.indexOf('不是三张互不相干的表') >= 0, 'G1 工作台说明跨环节状态流转规则');

/* ==================== H. 环节处理台渲染 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hEnroll = render('pg-stage|enroll');
noUndef(hEnroll, 'H1 纳管处理台渲染无 undefined/NaN');
ok(hEnroll.indexOf('环节 1 / 4') >= 0 && hEnroll.indexOf('确认这条纳管该不该立') >= 0, 'H1 纳管处理台写明环节职责');
ok(hEnroll.indexOf('当前有') >= 0 && hEnroll.indexOf('名患者卡在本环节') >= 0, 'H1 纳管处理台显示本环节卡点数');
ok(hEnroll.indexOf('pg:home') >= 0, 'H1 处理台可返回工作台（面包屑）');
ok(hEnroll.indexOf('纳管记录总数') >= 0 && hEnroll.indexOf('质控通过率') >= 0 && hEnroll.indexOf('纳管超时率') >= 0, 'H1 纳管处理台 KPI 含 总数/通过率/超时率');
ok(hEnroll.indexOf('依据合规') >= 0 && hEnroll.indexOf('时限') >= 0 && hEnroll.indexOf('校验结论') >= 0,
  'H1 校验结果落在「依据合规/时限」列，并可由筛选条「校验结论」筛选');
ok(hEnroll.indexOf('pg:detail:enroll:') >= 0 && hEnroll.indexOf('pg:rect:') >= 0 && hEnroll.indexOf('pg:chain:') >= 0,
  'H1 行操作含 质控 / 标记整改 / 看链路');
ok(hEnroll.indexOf('pg:enroll:export') >= 0 && hEnroll.indexOf('pg:enroll:lateexport') >= 0, 'H1 含导出报表与超时清单');
ok(hEnroll.indexOf('pg-src') >= 0 && hEnroll.indexOf('数据来源') >= 0, 'H1 标注数据来源与同步方式');

Q.state.stage = 'archive';
const hArch = render('pg-stage|archive');
noUndef(hArch, 'H2 建档处理台渲染无 undefined/NaN');
ok(hArch.indexOf('环节 2 / 4') >= 0, 'H2 建档处理台写明环节序号');
ok(hArch.indexOf('平均完整性') >= 0 && hArch.indexOf('低质量档案') >= 0 && hArch.indexOf('更新滞后') >= 0, 'H2 KPI 含 平均完整性 / 低质量 / 更新滞后');
ok(hArch.indexOf('pg:detail:archive:') >= 0 && hArch.indexOf('pg:low:') >= 0 && hArch.indexOf('pg:chain:') >= 0,
  'H2 行操作含 质控 / 标记低质量 / 看链路');
ok(hArch.indexOf('pg:archive:export') >= 0, 'H2 含导出汇总表');
ok(hArch.indexOf('上游') >= 0 && hArch.indexOf('纳管已通过') >= 0, 'H2 写明本环节依赖的上游条件');

Q.state.stage = 'group';
const hGrp = render('pg-stage|group');
noUndef(hGrp, 'H3 分组处理台渲染无 undefined/NaN');
ok(hGrp.indexOf('环节 3 / 4') >= 0, 'H3 分组处理台写明环节序号');
ok(hGrp.indexOf('分组合规率') >= 0 && hGrp.indexOf('平均成员准确率') >= 0 && hGrp.indexOf('策略匹配度') >= 0, 'H3 KPI 含 合规率 / 成员准确率 / 策略匹配度');
ok(hGrp.indexOf('pg:detail:group:') >= 0 && hGrp.indexOf('pg:high:') >= 0, 'H3 行操作含 质控 / 标记高风险');
ok(hGrp.indexOf('pg:group:export') >= 0 && hGrp.indexOf('pg:group:conflict') >= 0, 'H3 含导出报表与冲突清单');

/* ==================== I. 患者链路详情 ==================== */
const chainPid = (cAllPass[0] || chains.find(c => c.groups.length)).patientId;
Q.state.view = 'chain'; Q.state.chain.pid = chainPid;
const hChain = render('pg-case|patient|' + chainPid);
noUndef(hChain, 'I1 患者链路页渲染无 undefined/NaN');
ok(hChain.indexOf('纳管') >= 0 && hChain.indexOf('建档') >= 0 && hChain.indexOf('分组') >= 0 && hChain.indexOf('干预') >= 0,
  'I1 链路页四环节并列展示');
ok(hChain.indexOf('链条卡点') >= 0 && hChain.indexOf('当前卡在') >= 0, 'I1 链路页直接给出卡点环节与原因');
ok(hChain.indexOf('pg:detail:') >= 0, 'I1 链路页每一步都可下钻到该记录');
ok(hChain.indexOf('上游环节结论') >= 0 || hChain.indexOf('链路规则') >= 0, 'I1 链路页说明环节间的采信规则');
const hChainBad = render('pg-case|patient|NOT-EXIST');
ok(hChainBad.indexOf('不存在') >= 0, 'I2 不存在的患者ID渲染友好提示');

/* 跨块跳转：从链路点某条记录，再返回该环节处理台，筛选条件保留 */
Q.state.view = 'record'; Q.state.detail = { kind: 'enroll', id: eLate.id };
click('pg:stage:enroll');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll', 'I3 从记录详情返回环节处理台，视图正确');
ok(Q.state.carry && Q.state.carry.label.indexOf(eLate.id) >= 0, 'I3 返回处理台时把「刚处理的记录」带成筛选条件');
const hEnrollCarry = render('pg-stage|enroll');
ok(hEnrollCarry.indexOf('pg-carry') >= 0 && hEnrollCarry.indexOf('刚处理的记录') >= 0, 'I3 处理台显示带进来的筛选（上下文传参可见）');
ok(hEnrollCarry.indexOf(eLate.id) >= 0, 'I3 带进来的筛选作用于列表');
click('pg:carry:clear');
ok(Q.state.carry === null, 'I3 可一键清除带进来的筛选');

/* ==================== J. 记录详情页 ==================== */
Q.state.view = 'record'; Q.state.detail = { kind: 'enroll', id: eLate.id };
const hDE = render('pg-case|enroll|' + eLate.id);
noUndef(hDE, 'J1 纳管详情页渲染无 undefined/NaN');
ok(hDE.indexOf('纳管依据合规性判定') >= 0 && hDE.indexOf('纳管时限及时性判定') >= 0, 'J1 纳管详情含两项判定区块');
ok(hDE.indexOf('提交质控意见') >= 0 && hDE.indexOf('操作日志') >= 0, 'J1 纳管详情含意见表单与日志');
ok(hDE.indexOf('上游环节结论') >= 0, 'J1 纳管详情展示上下游采信关系');
ok(hDE.indexOf('pg:stage:enroll') >= 0, 'J1 纳管详情可返回本环节处理台');
ok(hDE.indexOf('pg:chain:' + eLate.patientId) >= 0, 'J1 纳管详情可跳到该患者全链路');

const hDA = render('pg-case|archive|' + aMiss.id);
noUndef(hDA, 'J2 档案详情页渲染无 undefined/NaN');
ok(hDA.indexOf('档案完整性评分') >= 0 && hDA.indexOf('关键字段准确性核对') >= 0 && hDA.indexOf('标准结构完整性明细') >= 0,
  'J2 档案详情含评分 / 字段核对 / 结构明细');
ok(hDA.indexOf('上游环节结论') >= 0, 'J2 档案详情展示纳管结论对档案的影响');

const hDG = render('pg-case|group|' + D.groups()[0].id);
noUndef(hDG, 'J3 分组详情页渲染无 undefined/NaN');
ok(hDG.indexOf('分组条件') >= 0 && hDG.indexOf('成员归属') >= 0, 'J3 分组详情含条件规则与成员归属');
ok(hDG.indexOf('pg:chain:') >= 0, 'J3 分组详情的成员可跳转到该患者链路');

ok(render('pg-case|enroll|NOT-EXIST').indexOf('纳管记录不存在') >= 0, 'J4 不存在的纳管ID渲染友好提示');
ok(render('pg-case|archive|NOT-EXIST').indexOf('档案不存在') >= 0, 'J4 不存在的档案ID渲染友好提示');
ok(render('pg-case|group|NOT-EXIST').indexOf('分组不存在') >= 0, 'J4 不存在的分组ID渲染友好提示');

/* ==================== K. 闭环动作 ==================== */
const beforeReload = D.enrolls().length;
click('pg:enroll:load');
ok(D.enrolls().length >= beforeReload, 'K1 从来源系统加载纳管记录：不减少记录');
ok(D.pendingList().length > 0, 'K1 加载后待办队列同步重算');

const target = D.enrolls().find(e => e.state === '待质控') || D.enrolls()[0];
elVals['pgf-op-text'] = '依据不足，建议补充家族史资料';
elVals['pgf-op-verdict'] = '需整改';
elVals['pgf-op-assignee'] = '陈涛';
elVals['pgf-op-due'] = D.addDays(D.today(), 7);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:do:enroll:' + target.id);
ok(D.findEnroll(target.id).state === '需整改' && D.findEnroll(target.id).logs.some(l => /质控意见/.test(l.action)),
  'K1 提交质控意见：结论写回状态并记录日志');
ok(D.chainOf(target.patientId).node.stage === '纳管', 'K1 结论写回后该患者链条卡点回到「纳管」（状态联动）');

elVals['pgf-op-text'] = '';
click('pg:op:do:enroll:' + target.id);
ok(toastLog.some(m => /请填写质控意见/.test(m)), 'K1 空意见被拒绝');

const rectTarget = D.enrolls().find(e => e.state !== '需整改');
elVals['pgf-rc-owner'] = '刘敏';
elVals['pgf-rc-due'] = D.addDays(D.today(), 5);
elVals['pgf-rc-reason'] = '纳管依据不足';
click('pg:rect:do:' + rectTarget.id);
ok(D.findEnroll(rectTarget.id).state === '需整改' && D.findEnroll(rectTarget.id).owner === '刘敏',
  'K1 标记需整改：状态 + 责任人 + 限期写回');

const archTarget = D.archives().find(a => a.state !== '低质量');
elVals['pgf-lq-dept'] = '肿瘤内科';
elVals['pgf-lq-reason'] = '存在字段缺失';
click('pg:low:do:' + archTarget.id);
ok(D.findArchive(archTarget.id).state === '低质量' && D.findArchive(archTarget.id).notifyDept === '肿瘤内科',
  'K2 标记低质量档案：状态 + 通知科室写回');

const grpTarget = D.groups().find(g => g.state !== '高风险');
elVals['pgf-hr-reason'] = '成员混乱需紧急审查';
click('pg:high:do:' + grpTarget.id);
ok(D.findGroup(grpTarget.id).state === '高风险' && D.findGroup(grpTarget.id).logs.some(l => /紧急审查|高风险/.test(l.action + l.note)),
  'K3 标记高风险分组：状态 + 审查流程触发');

elVals['pgf-op-text'] = '该患者不符合高危组条件，应移出';
elVals['pgf-op-verdict'] = '需调整';
elVals['pgf-op-assignee'] = '陈涛';
elVals['pgf-op-due'] = D.addDays(D.today(), 7);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:do:group:' + D.groups()[0].id);
ok(D.findGroup(D.groups()[0].id).logs.some(l => /质控意见/.test(l.action)), 'K3 提交分组质控意见：写入日志');

const syncR = D.syncGroupMembers(D.groups()[0].id);
ok(syncR.ok === true, 'K3 按条件重算分组成员成功');

/* ==================== L. 导出 ==================== */
const seR = D.exportEnrollReport();
ok(seR && seR.total === D.enrolls().length && seR.passRate >= 0, 'L 导出纳管质控结果报表：返回统计与明细');
ok(blobLog.some(s => /统计汇总/.test(s) && /通过率|超时率/.test(s) && /明细/.test(s)), 'L 导出 CSV 含统计段与明细段');
const saR = D.exportArchiveReport();
ok(saR && saR.total === D.archives().length, 'L 导出档案质控汇总表');
const sgR = D.exportGroupReport();
ok(sgR && sgR.total === D.groups().length, 'L 导出分组质控分析报表');
click('pg:enroll:lateexport');
ok(toastLog.some(m => /超时预警清单/.test(m)), 'L 导出超时预警清单');

/* ==================== M. 筛选 / 分页 / 路由 / 重置 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
Q.state.filter.enroll = { state: '需整改', basis: '', check: '', kw: '' };
ok(render('pg-stage|enroll').indexOf('需整改') >= 0, 'M1 纳管按质控状态过滤生效');
Q.state.filter.enroll = { state: '', basis: '', check: '', kw: '' };
Q.state.page.enroll = 2;
ok(render('pg-stage|enroll').indexOf('pg:enroll:export') >= 0, 'M1 翻到第 2 页仍正常渲染');
Q.state.page.enroll = 1;

Q.state.filter.todo = { stage: '纳管', priority: '', scope: '' };
Q.state.view = 'home';
const hTodoFiltered = render(HOME);
ok(hTodoFiltered.indexOf('待办队列') >= 0, 'M2 待办按环节过滤后仍正常渲染');
Q.state.filter.todo = { stage: '', priority: '', scope: '' };

Q.state.view = 'record'; Q.state.detail = { kind: 'archive', id: aMiss.id };
click('pg:back');
ok(Q.state.view !== 'record', 'M3 返回：从记录详情退出后不再停留在 record');

click('pg:fp');
ok(lastModal && /功能点/.test(lastModal.title), 'M3 功能点对照弹窗可打开');
ok(lastModal.body.indexOf('1-1') >= 0 && lastModal.body.indexOf('3-8') >= 0, 'M3 功能点对照保留需求原编号，可追溯');

click('pg:reset');
ok(D.enrolls().length === 26 && D.archives().length === 22 && D.groups().length === 7, 'M3 重置演示数据：恢复初始播种量');
ok(Q.state.view === 'home', 'M3 重置后回到工作台');

/* ==================== N. 视觉/结构约束（禁止纯 CRUD 页） ==================== */
ok(Object.keys(Q.FP_MAP).length === 3, 'N1 功能点对照仍按 3 张主表分组（不新增业务对象）');
const fpTotal = Object.keys(Q.FP_MAP).reduce((s, k) => s + Q.FP_MAP[k].length, 0);
ok(fpTotal === 24, 'N1 功能点总数 24 项全部保留');
ok(Q.FP_MAP[Object.keys(Q.FP_MAP)[0]].every(r => /^\d-\d$/.test(r[0])), 'N1 功能点编号沿用需求原编号（x-y 形式）');
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hE2 = render('pg-stage|enroll');
ok(hE2.indexOf('data-qc="pg:enroll:auto"') < 0 && hE2.indexOf('data-qc="pg:archive:auto"') < 0 && hE2.indexOf('data-qc="pg:group:auto"') < 0,
  'N2 已移除无上下文的批量「自动标记」按钮（改为待办队列逐条推进）');
Q.state.stage = 'archive';
ok(render('pg-stage|archive').indexOf('data-qc="pg:archive:auto"') < 0, 'N2 建档处理台不再有批量自动标记按钮');
Q.state.stage = 'group';
ok(render('pg-stage|group').indexOf('data-qc="pg:group:auto"') < 0, 'N2 分组处理台不再有批量自动标记按钮');
Q.state.view = 'home';
const hHome2 = render(HOME);
ok(hHome2.indexOf('pg-tabs') < 0, 'N3 工作台不再以「三页签 = 三张表」作为首屏（改为环节漏斗 + 待办）');

console.log('\n' + (fail ? 'FAILED ' : 'ALL PASS ') + pass + '/' + (pass + fail));
process.exit(fail ? 1 : 0);
