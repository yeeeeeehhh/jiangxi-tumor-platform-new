/* 人群纳管与分组质控模块冒烟测试（无浏览器，桩替换 DOM/localStorage/qcUI）
 * v2 口径：纳管池 = 确诊患者（报告卡，依据=诊断，72h）+ 筛查高风险（筛查中心，依据=筛查，30 天）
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
const bodyChildren = [];
global.document = {
  createElement: () => { const e = el(); createdEls.push(e); return e; },
  head: { appendChild() {} },
  body: {
    appendChild(n) {
      bodyChildren.push(n);
      n.parentNode = { removeChild(x) { const i = bodyChildren.indexOf(x); if (i >= 0) bodyChildren.splice(i, 1); } };
    },
    removeChild(n) { const i = bodyChildren.indexOf(n); if (i >= 0) bodyChildren.splice(i, 1); }
  },
  getElementById: id => {
    const inBody = bodyChildren.find(n => n.id === id);
    if (inBody) return inBody;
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
  kpis: (items, cols) => '<div class="qc-kpis">' + items.map(x => '<div class="qc-kpi"' + (x.action ? ' data-qc="' + x.action + '"' : '') + '>' + x.l + ':' + x.v + (x.m || '') + '</div>').join('') + '</div>',
  card: (title, body, sub, tools) => '<div class="qc-card">' + (title ? '<div class="hd">' + title + '</div>' : '') + (tools || '') + '<div class="bd">' + body + '</div></div>',
  table: (headers, rows, opt) => {
    opt = opt || {};
    const head = '<tr>' + headers.map(h => '<th>' + String(h).replace(/^#/, '') + '</th>').join('') + '</tr>';
    let body = (rows || []).map(r => '<tr>' + (r.cells || r).map(c => '<td>' + ((c && c.h) || (c == null ? '' : c)) + '</td>').join('') + '</tr>').join('');
    if (!(rows || []).length && opt.empty) body = '<tr><td colspan="' + headers.length + '">' + opt.empty + '</td></tr>';
    return '<table>' + head + body + '</table>';
  },
  pager: (total, page, per, key) => '<div class="qc-foot">' + (key ? 'data-pager="' + key + '" ' : '') + '共 ' + total + ' 条</div>',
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
const HOME = 'pg-workbench';

/* ==================== A. 出口与种子（v2 口径） ==================== */
ok(!!D, '注册 window.PGCD 数据层出口');
ok(!!Q && !!Q.renderPageId && !!Q.refresh && !!Q.open, '注册 window.PGQ 渲染层出口');
ok(D.patients().length === 48, '患者主数据种子 48 人');
ok(D.enrolls().length === 40, '纳管记录种子 40 条（确诊 22 + 筛查 18）');
ok(D.archives().length === 36, '健康档案种子 36 份（跳过 4 人形成应建档未建档）');
ok(D.groups().length === 7, '分组与干预策略种子 7 个');
ok(D.BASIS.join('/') === '问卷评估/筛查高风险', '纳管依据只剩两条线：问卷评估 / 筛查高风险（家族史并入筛查高风险维度）');
ok(D.enrolls().every(e => D.BASIS.indexOf(e.basis) >= 0), '全部纳管记录的 basis 落在 问卷评估/筛查高风险 内');
ok(D.enrolls().every(e => e.refDate), '全部纳管记录都有起算日期 refDate');
ok(D.enrolls().every(e => e.source === '报告卡' || e.source === '筛查中心'), '全部纳管记录都带来源（报告卡 / 筛查中心）');
ok(D.enrolls().filter(e => e.basis === '问卷评估').length === 22 && D.enrolls().filter(e => e.basis === '筛查高风险').length === 18,
  '确诊线 22 条（诊断）+ 筛查线 18 条（筛查）');
ok(D.archives().some(a => a.kind === '诊疗档案') && D.archives().some(a => a.kind === '评估档案'),
  '档案分两套：诊疗档案（确诊）与评估档案（筛查高风险）');
ok(D.ARCHIVE_SCHEMA_DX.length === 11 && D.ARCHIVE_SCHEMA_SC.length === 9, '两套档案结构字段数正确（11 / 9）');
ok(D.archives().every(a => a.kind === '诊疗档案' ? D.schemaOf(a.kind) === D.ARCHIVE_SCHEMA_DX : D.schemaOf(a.kind) === D.ARCHIVE_SCHEMA_SC),
  'schemaOf(kind) 按档案类型返回对应结构');

/* 功能点覆盖：36 页面已删除、分组质控页已下线；纳管 8 项 + 健康档案 2-4 更新滞后预警 / 2-8 低质量预警（落在纳管质控页） */
const fpKeys = Object.keys(Q.FP_MAP);
const fpCount = fpKeys.reduce((s, k) => s + Q.FP_MAP[k].length, 0);
ok(fpKeys.length === 2 && fpCount === 10, '功能点覆盖对照共 10 项：纳管 8 项 + 健康档案 2-4 更新滞后预警、2-8 低质量预警');
ok(Q.FP_MAP[fpKeys[0]].length === 8 && /^1 /.test(fpKeys[0]), '纳管保留 8 项功能点');
ok(Q.FP_MAP[fpKeys[1]].length === 2 && Q.FP_MAP[fpKeys[1]][0][0] === '2-4' && Q.FP_MAP[fpKeys[1]][1][0] === '2-8' && /健康档案/.test(fpKeys[1]), '健康档案保留 2-4 更新滞后预警与 2-8 低质量预警（页面已下线，预警并入纳管质控页）');
ok(!fpKeys.some(k => k.indexOf('分组质控') >= 0), '功能点对照不含分组质控分组');

/* ==================== B. 纳管：依据合规 / 时限 / 超时清单 / 应纳未纳 ==================== */
const eFam = D.enrolls().find(e => e.familyHistory && (e.relatives || []).filter(r => r.confirmed).length < 2);
ok(!!eFam && D.checkBasis(eFam).ok === false && D.checkBasis(eFam).issues.some(x => x.code === '依据不足'),
  '功能点1-2 依据合规：家族史有效（已确诊）一级亲属不足 2 名判「依据不足」');
const eFamOk = D.enrolls().find(e => e.familyHistory && (e.relatives || []).filter(r => r.confirmed).length >= 2 && e.basisDetail && e.basisDetail.length >= 6);
ok(!!eFamOk && D.checkBasis(eFamOk).ok === true, '功能点1-2 依据合规：家族史 ≥2 名一级亲属确诊且说明清晰 → 合规');
const eVague = D.enrolls().find(e => !String(e.basisDetail || '').trim());
ok(!!eVague && D.checkBasis(eVague).issues.some(x => x.code === '依据模糊'),
  '功能点1-2 依据合规：依据说明为空/含糊判「依据模糊」');
ok(D.checkBasis({ patientId: D.patients()[0].id, basis: '', basisDetail: '' }).issues.some(x => x.code === '依据缺失'),
  '功能点1-2 依据合规：未填纳管依据判「依据缺失」');

const eLate = D.enrolls().find(e => { const t = D.checkTimeliness(e); return e.basis === '问卷评估' && t.hours != null && t.hours > 72; });
ok(!!eLate && D.checkTimeliness(eLate).issues.some(x => x.code === '纳管超时'), '功能点1-3 时限：确诊后超过 72 小时判「纳管超时」');
const eFast = D.enrolls().find(e => { const t = D.checkTimeliness(e); return e.basis === '问卷评估' && t.hours != null && t.hours >= 0 && t.hours <= 72 && D.checkBasis(e).ok; });
ok(!!eFast && D.checkTimeliness(eFast).ok === true, '功能点1-3 时限：确诊线 72 小时内的纳管记录判定通过');
const eScr = D.enrolls().find(e => e.basis === '筛查高风险');
ok(D.checkTimeliness(eScr).limit === 720, '功能点1-3 时限：筛查线（筛查高风险）时限为评估后 30 天（720 小时）');
const tl = D.lateList();
ok(tl.length > 0 && tl.every(x => x.hours > x.limit) && tl[0].hours >= tl[tl.length - 1].hours,
  '功能点1-4 超时预警清单：按超时小时降序返回（按各自来源线时限判定）');

/* 应纳未纳（超时未纳管预警，提示人工介入） */
const miss = D.missingEnrollList();
ok(miss.length === 8, '功能点1-4 应纳未纳：8 人（确诊 4 + 筛查高风险 4）没有纳管记录');
ok(miss.filter(m => m.line === '确诊').length === 4 && miss.filter(m => m.line === '筛查').length === 4, '应纳未纳两条线各 4 人');
ok(miss.every(m => m.overdue === true && m.over > 0), '应纳未纳均超过时限（逾期小时 > 0）');
ok(miss.every(m => m.rule && m.rule.hours === (m.line === '确诊' ? 72 : 720)), '应纳未纳按来源线取对应时限（72h / 720h）');
ok(D.enrollStats().missing === 8 && D.enrollStats().missingOverdue === 8, '纳管统计含应纳未纳 / 超时未纳管数');

/* ==================== B2. 纳管只分两个分组（v3 口径） ==================== */
ok(D.ENROLL_GROUPS.length === 2 && D.ENROLL_GROUPS[0] === '确诊人群纳管' && D.ENROLL_GROUPS[1] === '高危人群纳管',
  'B2 纳管分组只有两个：确诊人群纳管 / 高危人群纳管');
ok(D.enrolls().every(e => D.ENROLL_GROUPS.indexOf(D.groupOf(e)) >= 0), 'B2 全部纳管记录的 group 都落在两个分组内');
ok(D.enrolls().filter(e => D.groupOf(e) === '确诊人群纳管').length === 22 && D.enrolls().filter(e => D.groupOf(e) === '高危人群纳管').length === 18,
  'B2 纳管记录分组：确诊人群纳管 22 条 / 高危人群纳管 18 条');
ok(D.enrollStats().byGroup['确诊人群纳管'] === 22 && D.enrollStats().byGroup['高危人群纳管'] === 18, 'B2 纳管统计含 byGroup 分组计数');
const eDx = D.enrolls().find(e => D.groupOf(e) === '确诊人群纳管' && e.card && e.card.cardNo);
ok(!!eDx && /^JX-2026-\d+$/.test(eDx.card.cardNo) && !!eDx.card.pathology && !!eDx.card.icd10 && eDx.card.diagnosisDate === eDx.refDate
  && !!eDx.card.reportUnit && !!eDx.card.doctor,
  'B2 确诊人群纳管记录带报告卡信息：登记编号 / 病理类型 / ICD10 / 确诊日期（=起算日期）/ 报告单位 / 报告医师');
const eGx = D.enrolls().find(e => D.groupOf(e) === '高危人群纳管');
ok(!!eGx && eGx.assess && /^SC-2026-\d+$/.test(eGx.assess.assessNo) && eGx.assess.level === '高风险', 'B2 高危人群纳管记录带高危评估编号与风险等级');

/* 报告卡核对判定：缺卡 / 病理缺失 / 确诊日期不一致 */
const eDxOk = D.enrolls().find(e => D.groupOf(e) === '确诊人群纳管' && D.checkBasis(e).ok === true);
ok(!!eDxOk, 'B2 报告卡信息齐全且确诊日期一致的记录判依据合规');
const cNoCard = Object.assign({}, eDxOk, { card: null });
ok(D.checkBasis(cNoCard).ok === false && D.checkBasis(cNoCard).issues.some(x => x.code === '报告卡缺失'),
  'B2 确诊人群纳管未关联报告卡判「报告卡缺失」');
const cNoPath = Object.assign({}, eDxOk, { card: Object.assign({}, eDxOk.card, { pathology: '' }) });
ok(D.checkBasis(cNoPath).ok === false && D.checkBasis(cNoPath).issues.some(x => x.code === '依据模糊'),
  'B2 报告卡缺少病理类型判「依据模糊」');
const cDiffDate = Object.assign({}, eDxOk, { card: Object.assign({}, eDxOk.card, { diagnosisDate: '2020-01-01' }) });
ok(D.checkBasis(cDiffDate).ok === false && D.checkBasis(cDiffDate).issues.some(x => x.code === '与报告卡不一致'),
  'B2 纳管起算日期与报告卡确诊日期不一致判「与报告卡不一致」');

/* 渲染：分组切换条已删，分组筛选改由筛选条下拉完成 */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.page.enroll = 1; Q.state.filter.enroll = { state: '', group: '', kw: '' };
const hEnrollG = render('pg-stage|enroll');
ok(hEnrollG.indexOf('pg:egroup:') < 0 && hEnrollG.indexOf('pg-seg') < 0 && hEnrollG.indexOf('pgf-e-group') >= 0,
  'B2 分组切换条已删，分组筛选只留筛选条「纳管分组」下拉');
Q.state.filter.enroll.group = '确诊人群纳管';
const hOnlyDx = render('pg-stage|enroll');
const dxCnt = D.enrolls().filter(e => D.groupOf(e) === '确诊人群纳管').length;
ok((hOnlyDx.match(/data-qc="pg:detail:enroll:/g) || []).length === Math.min(10, dxCnt),
  'B2 筛选条分组=确诊人群纳管时只列确诊行');
Q.state.filter.enroll.group = '';
Q.state.view = 'record'; Q.state.detail = { kind: 'enroll', id: eDx.id };
const hDDx = render('pg-case|enroll|' + eDx.id);
noUndef(hDDx, 'B2 确诊人群纳管详情渲染无 undefined/NaN');
ok(hDDx.indexOf('报告卡信息（确诊人群纳管依据）') >= 0 && hDDx.indexOf(eDx.card.cardNo) >= 0 && hDDx.indexOf(eDx.card.pathology) >= 0
  && hDDx.indexOf(eDx.card.icd10) >= 0 && hDDx.indexOf(eDx.card.reportUnit) >= 0 && hDDx.indexOf(eDx.card.doctor) >= 0,
  'B2 确诊人群纳管详情展示报告卡信息：登记编号 / 病理类型 / ICD10 / 报告单位 / 报告医师');
ok(hDDx.indexOf('纳管分组') >= 0 && hDDx.indexOf('确诊人群纳管') >= 0 && hDDx.indexOf('高危评估信息') < 0,
  'B2 确诊人群纳管详情「纳管记录」显示纳管分组，不显示高危评估卡');
Q.state.detail = { kind: 'enroll', id: eGx.id };
const hDGx = render('pg-case|enroll|' + eGx.id);
noUndef(hDGx, 'B2 高危人群纳管详情渲染无 undefined/NaN');
ok(hDGx.indexOf('高危评估信息（高危人群纳管依据）') >= 0 && hDGx.indexOf(eGx.assess.assessNo) >= 0 && hDGx.indexOf('报告卡信息') < 0,
  'B2 高危人群纳管详情展示高危评估信息，不显示报告卡卡');

/* 导出：分组分布 + 明细含纳管分组 / 报告卡编号 */
blobLog.length = 0;
const seV3 = D.exportEnrollReport();
ok(blobLog.some(s => /三、分组分布/.test(s) && /确诊人群纳管/.test(s) && /高危人群纳管/.test(s)),
  'B2 导出纳管质控报表含「分组分布」两个分组');
ok(blobLog.some(s => /纳管分组/.test(s) && /报告卡编号\/评估编号/.test(s)) && seV3.byGroup['确诊人群纳管'] === 22,
  'B2 导出明细含 纳管分组 / 报告卡编号，返回统计带 byGroup');

/* ==================== C. 档案：结构完整性 / 关键字段准确性 / 更新滞后 ==================== */
const aMiss = D.archives().find(a => D.checkArchive(a).missing.length > 0);
ok(!!aMiss && D.checkArchive(aMiss).issues.some(x => x.code === '字段缺失'), '功能点2-2 结构完整性：缺失字段判「字段缺失」');
const aFmt = D.archives().find(a => D.checkArchive(a).issues.some(x => x.code === '格式错误'));
ok(!!aFmt && D.checkArchive(aFmt).issues.some(x => x.code === '格式错误'), '功能点2-2 结构完整性：非法枚举 / 数值判「格式错误」');
const aDrift = D.archives().find(a => D.checkArchive(a).drift > 0);
ok(!!aDrift && D.checkArchive(aDrift).issues.some(x => x.code === '数据漂移'), '功能点2-3 关键字段准确性：与来源系统不一致判「数据漂移」');
const aStale = D.staleArchiveList();
ok(aStale.length > 0 && aStale.every(a => D.dayDiff(a.updatedAt, D.today()) > D.ARCHIVE_STALE_DAYS),
  '功能点2-4 更新滞后预警：超过 30 天未更新的档案全部进入清单');
ok(D.archives().every(a => { const s = D.checkArchive(a).score; return s >= 0 && s <= 100; }), '功能点2-2 结构完整性：评分落在 0~100');
ok(D.archives().some(a => a.state === '低质量') && D.archives().filter(a => a.state === '低质量').every(a => !a.notifyDept && a.notifiedAt),
  '功能点2-8 低质量档案：种子含已自动标记并记录通知时间的低质量档案（不保留科室字段）');

/* ==================== D. 分组质控已下线 ==================== */
ok(D.groups().length === 7,
  '分组与干预信息数据保留，仅用于纳管记录详情板块 03 展示，不再提供分组质控入口');

/* ==================== E. 统计口径 ==================== */
const se = D.enrollStats(), sa = D.archiveStats();
ok(se.total === 40 && se.pass + se.rectify + se.wait === se.total, '纳管统计：三态之和等于总数');
ok(se.passRate >= 0 && se.passRate <= 100 && se.lateRate >= 0 && se.lateRate <= 100, '纳管统计：通过率 / 超时率为百分数');
ok(sa.total === 36 && sa.avgScore > 0 && sa.avgDays >= 0 && sa.byKind['诊疗档案'] + sa.byKind['评估档案'] === sa.total,
  '档案统计：总数 / 平均完整性 / 平均未更新天数 / 按类型分布');

/* ==================== F. 任务闭环：链路 / 待办 / 提醒 ==================== */
const chains = D.chainList();
ok(chains.length === D.patients().length, 'F1 链路为每位患者生成一条（' + chains.length + ' 条）');
ok(chains.every(c => c.node && c.node.stage && c.node.hint), 'F1 每条链路都有卡点环节与说明');
const cEnrollStuck = chains.find(c => c.enroll && c.enroll.state === '需整改');
ok(!!cEnrollStuck && cEnrollStuck.node.stage === '纳管' && cEnrollStuck.node.done === false,
  'F1 纳管需整改的患者，链条卡点判定在「纳管」');
const cNoEnroll = chains.find(c => !c.enroll);
ok(!!cNoEnroll && cNoEnroll.node.stage === '纳管' && cNoEnroll.node.state === '超时未纳管',
  'F1 应纳未纳（超时未纳管）患者的链条卡点判定为「超时未纳管」');
const cPassNoArch = chains.find(c => c.enroll && c.enroll.state === '已通过' && !c.archive);
ok(!!cPassNoArch && cPassNoArch.node.stage === '建档' && cPassNoArch.node.state === '未建档',
  'F1 纳管已通过但未建档 → 卡在「建档」（上游闭环才轮到下游）');
/* 种子里纳管已通过的 4 人恰好都没建档；临时把一个「档案未通过」患者的纳管置为已通过来验证卡点规则，再还原 */
const _archBad = D.archives().find(a => a.state !== '已通过');
const _enrOfBad = D.enrollsOf(_archBad.patientId)[0];
const _keepEnrollState = _enrOfBad.state;
_enrOfBad.state = '已通过';
const cArchStuck = D.chainOf(_archBad.patientId);
_enrOfBad.state = _keepEnrollState;
ok(!!cArchStuck && cArchStuck.node.stage === '建档' && cArchStuck.node.state !== '未建档',
  'F1 档案未通过且纳管已通过 → 卡在「建档」');
const cAllPass = chains.filter(c => c.enroll && c.enroll.state === '已通过' && c.archive && c.archive.state === '已通过' && c.groups.length > 0);
ok(cAllPass.every(c => c.node.stage === '分组' || c.node.stage === '干预' || c.node.stage === '完成'),
  'F1 上游均通过的患者，卡点推进到「分组/干预/完成」');

const pend = D.pendingList();
ok(pend.length > 0, 'F2 待办队列非空（' + pend.length + ' 项）');
ok(pend.every(o => o.stage && o.priority && o.title && o.impact && o.target && o.target.kind && o.target.id),
  'F2 每项待办都含 环节/优先级/事项/影响/可跳转对象');
const prioRank = { blocker: 0, high: 1, normal: 2 };
ok(pend.every((o, i) => i === 0 || prioRank[pend[i - 1].priority] <= prioRank[o.priority]),
  'F2 待办按优先级排序（阻塞在前）');
ok(pend.some(o => o.code === '超时未纳管' && o.priority === 'blocker' && o.target.kind === 'patient'),
  'F2 待办覆盖患者级「超时未纳管」并指向待纳管患者页');
ok(pend.every(o => o.scope !== 'group'), 'F2 分组质控待办已删除，不再生成分组级待办');
ok(pend.some(o => o.code === '应建档未建档'), 'F2 待办识别「应建档未建档」断链');
const f = D.flowStats();
ok(f.enroll.total === D.enrolls().length && f.archive.total === D.archives().length && !f.group,
  'F3 纳管、建档环节对象数与数据层一致，分组质控汇总已删除');
const breakSum = f.break.enroll + f.break.archive + f.break.group + f.break.intervene + f.closed;
ok(breakSum === f.patients, 'F3 四环节卡点数 + 闭环数 = 患者总数（不重不漏）');
ok(f.missing === 8 && f.missingOverdue === 8 && f.pending === pend.length, 'F3 环节汇总含应纳未纳 / 超时未纳管 / 待办数');

/* ==================== G. 入口与页签（已删除质控工作台） ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hHome = render(HOME);
noUndef(hHome, 'G1 模块入口渲染无 undefined/NaN');
ok(hHome.indexOf('pgf-e-state') >= 0 && hHome.indexOf('校验结论') < 0 && Q.state.view === 'stage' && Q.state.stage === 'enroll',
  'G1 菜单入口 pg-workbench 直接渲染纳管质控清单，不再是质控工作台');
ok(hHome.indexOf('质控工作台') < 0 && hHome.indexOf('待办队列') < 0 && hHome.indexOf('pg:todo') < 0 && hHome.indexOf('pg:home') < 0,
  'G1 页面已删除质控工作台页签、待办队列及其交互入口');
ok(hHome.indexOf('pg-tabs') < 0 && hHome.indexOf('pg-tab') < 0 && hHome.indexOf('data-qc="pg:stage:enroll"') < 0
  && hHome.indexOf('data-qc="pg:stage:group"') < 0 && hHome.indexOf('data-qc="pg:stage:archive"') < 0
  && hHome.indexOf('健康档案质控') < 0 && hHome.indexOf('分组合规率') < 0 && hHome.indexOf('人群纳管与分组质控') >= 0,
  'G1 顶部页签条（纳管质控 / 分组质控）已按业务要求整条删除：单一纳管质控清单，无任何页签按钮');
ok(hHome.indexOf('qc-kpis') < 0 && hHome.indexOf('pg-src') < 0 && hHome.indexOf('pg:enroll:sync') < 0 && hHome.indexOf('pg-todo') < 0 && hHome.indexOf('pg-item') < 0,
  'G1 入口页是纳管质控清单，页头 KPI / 数据来源 / 分组切换全部移除，不含工作台待办');
const stageHtml = ['enroll', 'archive', 'group'].map(k => render('pg-stage|' + k)).join('');
ok(stageHtml.indexOf('质控工作台') < 0 && stageHtml.indexOf('待办队列') < 0 && stageHtml.indexOf('pg:home') < 0 && stageHtml.indexOf('pg:todo') < 0,
  'G1 质控清单与旧路由均无质控工作台页签、面包屑或待办入口');
ok(stageHtml.indexOf('pg-tabs') < 0 && stageHtml.indexOf('pg-tab') < 0 && stageHtml.indexOf('data-qc="pg:stage:enroll"') < 0
  && stageHtml.indexOf('data-qc="pg:stage:group"') < 0 && stageHtml.indexOf('data-qc="pg:stage:archive"') < 0
  && stageHtml.indexOf('健康档案质控') < 0 && stageHtml.indexOf('分组合规率') < 0,
  'G1 现状：所有质控清单路由均无页签条（旧的 group / archive 路由回落纳管清单），健康档案质控与旧分组 KPI 不出现');
ok(stageHtml.indexOf('pg:chain:') < 0, 'G1 已取消独立患者链路页，不再有 pg:chain: 入口');

/* ==================== H. 三个质控清单渲染 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hEnroll = render('pg-stage|enroll');
noUndef(hEnroll, 'H1 纳管质控页渲染无 undefined/NaN');
ok(hEnroll.indexOf('pgf-e-state') >= 0 && hEnroll.indexOf('qc-kpis') < 0 && hEnroll.indexOf('质控通过率') < 0 && hEnroll.indexOf('纳管超时率') < 0,
  'H1 页头 KPI 卡整块移除，不再出现总数 / 通过率 / 需整改 / 超时率');
ok(hEnroll.indexOf('pg-warn') < 0 && hEnroll.indexOf('pg-err') < 0 && hEnroll.indexOf('应纳未纳预警') < 0
  && hEnroll.indexOf('档案更新滞后预警') < 0 && hEnroll.indexOf('档案低质量预警') < 0
  && hEnroll.indexOf('pg:missing:list') < 0 && hEnroll.indexOf('pg:stale:list') < 0 && hEnroll.indexOf('pg:lq:list') < 0
  && hEnroll.indexOf('查看应纳未纳名单') < 0 && hEnroll.indexOf('查看滞后档案名单') < 0 && hEnroll.indexOf('查看低质量名单') < 0,
  'H1 纳管质控页顶部三条预警条（应纳未纳 / 档案更新滞后 / 档案低质量）与查看名单入口已全部删除');
ok(hEnroll.indexOf('pg:enroll:sync') < 0 && hEnroll.indexOf('同步来源') < 0 && hEnroll.indexOf('pg:enroll:export') >= 0 && hEnroll.indexOf('pg:enroll:lateexport') >= 0,
  'H1 已删除「同步来源」按钮，保留三个导出入口');
ok(hEnroll.indexOf('应纳未纳') < 0 && hEnroll.indexOf('档案更新滞后') < 0 && hEnroll.indexOf('档案低质量') < 0,
  'H1 纳管清单中不再出现任何预警文案（含列表卡片里的「应纳未纳」字样）');
const enrollHead = (hEnroll.match(/<table><tr>[\s\S]*?<\/tr>/) || [''])[0];
const enrollTh = enrollHead.match(/<th>[^<]*<\/th>/g) || [];
const enrollThText = enrollTh.map(t => t.replace(/^<th>|<\/th>$/g, ''));
const enrollCol = label => enrollThText.indexOf(label);
/* 列表列集合以当前表头为准（并发改版可精简冗余列），但筛查四列必须紧跟年龄且顺序固定 */
ok(enrollThText.slice(0, 4).join('|') === '居民姓名|患者ID|性别|年龄'
  && enrollThText.slice(4, 6).join('|') === '风险分组|筛查日期'
  && enrollCol('筛查项目') < 0 && enrollCol('筛查机构') < 0
  && new Set(enrollThText).size === enrollThText.length
  && ['纳管时间', '质控状态', '是否超时', '整改期限', '操作'].every(c => enrollCol(c) >= 6) && enrollCol('档案质量') < 0,
  'H1 纳管列表按表头逐列输出：姓名 / 患者ID / 性别 / 年龄 / 风险分组 / 筛查日期 固定顺序（筛查项目 / 筛查机构列已删除），其后为管理列且无重复列');
const enrollTd = (html, id) => {
  const row = html.split('<tr>').find(r => r.indexOf('pg:detail:enroll:' + id + '"') >= 0) || '';
  return (row.match(/<td>[\s\S]*?<\/td>/g) || []).map(x => x.replace(/^<td>|<\/td>$/g, ''));
};
const firstEnroll = D.enrolls()[0], firstEnrollP = D.patientOf(firstEnroll.patientId), firstEnrollTd = enrollTd(hEnroll, firstEnroll.id);
ok(firstEnrollTd.length === enrollThText.length, 'H1 每条纳管记录按表头逐字段输出，单元格数与表头列数一致');
ok(firstEnrollTd[0].indexOf(firstEnrollP.name) >= 0 && firstEnrollTd[0].indexOf(firstEnroll.patientId) < 0 && firstEnrollTd[0].indexOf('岁') < 0 && firstEnrollTd[0].indexOf(' · ') < 0,
  'H1 居民格只保留姓名按钮，不再把患者ID / 性别 / 年龄 / 确诊挤在姓名下方');
ok(firstEnrollTd[enrollCol('患者ID')] === firstEnroll.patientId && firstEnrollTd[enrollCol('性别')] === firstEnrollP.sex
  && firstEnrollTd[enrollCol('年龄')] === firstEnrollP.age + '岁'
  && (enrollCol('纳管依据') < 0 || firstEnrollTd[enrollCol('纳管依据')].indexOf(firstEnroll.basis) >= 0),
  'H1 患者ID / 性别 / 年龄（以及保留时的纳管依据）分别落到各自独立列');
ok(firstEnrollTd[enrollCol('质控状态')].indexOf(firstEnroll.state || '待质控') >= 0
  && /(否|是)$/.test(firstEnrollTd[enrollCol('是否超时')].replace(/<\/?[^>]+>/g, ''))
  && firstEnrollTd[enrollCol('整改期限')] === (firstEnroll.dueDate || '—')
  && /^<button[^>]+>处理<\/button>$/.test(firstEnrollTd[enrollCol('操作')]),
  'H1 质控状态 / 是否超时 / 整改期限 / 处理按钮各自独立成列，档案质量列已删除，操作列只放处理按钮');
/* 操作列已处理状态：已通过的记录禁用重复处理，待质控 / 需整改仍可打开处理抽屉 */
const savedPageForAction = Q.state.page.enroll, actionPages = [];
for (let ap = 1; ap <= 4; ap++) { Q.state.page.enroll = ap; actionPages.push(render('pg-stage|enroll')); }
Q.state.page.enroll = savedPageForAction;
const actionHtml = actionPages.join(''), passedSeed = D.enrolls().filter(e => e.state === '已通过'), openSeed = D.enrolls().filter(e => e.state !== '已通过');
ok(passedSeed.length === 4 && openSeed.length === 36 && passedSeed.every(e => {
  const cell = (enrollTd(actionHtml, e.id) || [])[enrollCol('操作')] || '';
  return /^<button type="button" class="pg-done-btn" disabled aria-disabled="true" title="质控已通过，无需重复处理">已处理<\/button>$/.test(cell)
    && cell.indexOf('data-qc=') < 0;
}), 'H1 已通过记录的操作列展示绿色禁用「已处理」状态（4 条，不再绑定处理抽屉）');
ok(openSeed.every(e => {
  const cell = (enrollTd(actionHtml, e.id) || [])[enrollCol('操作')] || '';
  return cell === '<button class="qc-link" data-qc="pg:drawer:enroll:' + e.id + '">处理</button>';
}), 'H1 待质控 / 需整改记录的操作列仍为「处理」并可打开抽屉（36 条）');
/* 是否超时列：与 checkTimeliness 口径一致，超时=是 / 未超时=否 */
const lateRows = D.enrolls();
ok(lateRows.some(e => D.checkTimeliness(e).ok) && lateRows.some(e => !D.checkTimeliness(e).ok),
  'H1 种子里同时存在未超时与超时（含时间缺失 / 时间异常）的纳管记录');
ok(lateRows.slice(0, 10).every(e => { const td = enrollTd(hEnroll, e.id); const t = D.checkTimeliness(e); const cell = td[enrollCol('是否超时')] || '';
  return td.length === enrollThText.length && cell.indexOf(t.ok ? '否' : '是') >= 0 && (cell.indexOf('badge-success') >= 0) === t.ok; }),
  'H1 是否超时列逐行与 checkTimeliness 一致（超时=是红 / 未超时=否绿）');
const screenRows = D.enrolls().filter(e => e.basis === '筛查高风险');
ok(screenRows.length === 18 && screenRows.every(e => { const s = D.screenInfoOf(e); return s && s.project && s.org && s.risk === '高风险' && s.screenDate && s.assessStatus === '已完成' && s.assessed === true; }),
  'H1 每条筛查纳管记录均带筛查项目 / 实际筛查机构 / 风险分组 / 筛查日期 / 评估状态');
ok(screenRows.every(e => { const s = D.screenInfoOf(e), p = D.patientOf(e.patientId); return s.project === D.SCREEN_PROJECTS[p.tumor] && s.screenDate <= p.assessDate; }),
  'H1 筛查项目与癌种一致，筛查日期早于或等于高危评估日期');
const dxRows = D.enrolls().filter(e => e.basis === '问卷评估');
const RISK_GROUPS = ['高风险', '确诊组'];
ok(dxRows.length === 22 && dxRows.every(e => {
  const s = D.screenInfoOf(e), p = D.patientOf(e.patientId);
  return s && s.project === D.SCREEN_PROJECTS[p.tumor] && D.SCREEN_ORGS.indexOf(s.org) >= 0
    && s.risk === '确诊组' && RISK_GROUPS.indexOf(s.risk) >= 0
    && /^\d{4}-\d{2}-\d{2}$/.test(s.screenDate) && s.screenDate < p.diagDate
    && s.assessStatus === '不适用' && s.assessed === false;
}), 'H1 确诊来源同样补全筛查史：项目随癌种 / 实际筛查机构 / 风险分组统一为确诊组 / 筛查日期早于确诊日期；评估状态仍为不适用');
ok(D.enrolls().length === 40 && D.enrolls().every(e => { const s = D.screenInfoOf(e); return s && ['project', 'org', 'risk', 'screenDate'].every(k => s[k] && s[k] !== '—'); }),
  'H1 全部 40 条纳管记录（确诊 22 + 筛查 18）的筛查项目 / 机构 / 风险分组 / 筛查日期四列均有值');
Q.state.filter.enroll = { state: '', group: '高危人群纳管', kw: '' };
const hScr = render('pg-stage|enroll');
const scr0 = screenRows[0], si0 = D.screenInfoOf(scr0);
noUndef(hScr, 'H1 筛查高风险分组渲染无 undefined/NaN');
ok(hScr.indexOf(si0.project) < 0 && hScr.indexOf(si0.org) < 0 && hScr.indexOf('badge-danger">高风险') >= 0
  && hScr.indexOf(si0.screenDate) >= 0,
  'H1 筛查行展示高风险、筛查日期，不再展示已删除的筛查项目 / 筛查机构列');
Q.state.filter.enroll = { state: '', group: '确诊人群纳管', kw: '' };
const hDx = render('pg-stage|enroll');
const dxSi0 = D.screenInfoOf(dxRows[0]);
const dxVisibleOk = dxRows.slice(0, 10).every(e => {
  const s = D.screenInfoOf(e), td = enrollTd(hDx, e.id);
  const cR = enrollCol('风险分组'), cD = enrollCol('筛查日期');
  return td.length === enrollThText.length && cR >= 0 && cD >= 0 && td[cR].indexOf('badge-') >= 0 && td[cR].indexOf('>' + s.risk + '<') >= 0
    && td[cD] === s.screenDate;
});
ok(dxVisibleOk, 'H1 确诊行首屏 10 条记录：风险分组（带徽标）/ 筛查日期逐列有值');
ok(hDx.indexOf(si0.project) < 0 && hDx.indexOf(dxSi0.project) < 0, 'H1 列表不再展示筛查项目（列已删除）');
Q.state.filter.enroll = { state: '', group: '', kw: '' };
ok(hEnroll.indexOf('pg:egroup:') < 0 && hEnroll.indexOf('全部分组') < 0 && hEnroll.indexOf('pgf-e-group') >= 0,
  'H1 分组切换条已删，分组筛选由筛选条下拉承担');
ok(hEnroll.indexOf('pg:detail:enroll:') >= 0 && hEnroll.indexOf('pg:rect') < 0 && hEnroll.indexOf('>标记整改</button>') < 0,
  'H1 纳管列表仅保留「处理」入口，不再单列「标记整改」按钮');
ok(hEnroll.indexOf('data-qc="pg:drawer:enroll:') >= 0 && /data-qc="pg:drawer:enroll:[^"]+">处理<\/button>/.test(hEnroll),
  'H1 纳管列表「处理」绑定侧拉抽屉动作');
ok(!/data-qc="pg:detail:enroll:[^"]+">处理<\/button>/.test(hEnroll), 'H1 纳管列表「处理」不再使用整页跳转，姓名仍可下钻完整质控详情');

/* 纳管「处理」侧拉抽屉：只展示「患者信息」与「筛查项目 / 指标」两大内容 */
const dv = v => (v === undefined || v === null || String(v).trim() === '') ? '—' : String(v).trim();
const scrP = D.patientOf(scr0.patientId);
const scrArchive = D.archiveOf(scrP.id), scrAd = scrArchive && scrArchive.data || {};
const hDrawer = Q.drawerHtml(scr0.id);
noUndef(hDrawer, 'D1 抽屉渲染无 undefined/NaN');
ok(hDrawer.indexOf('<aside class="pgd-drawer" role="dialog" aria-modal="true"') >= 0 && hDrawer.indexOf('class="pgd-close" data-qc="pg:drawer:close"') >= 0
  && hDrawer.indexOf('class="pgd-submit" data-qc="pg:op:open:enroll:' + scr0.id + '">提交质控意见</button>') >= 0,
  'D1 抽屉为右对齐模态侧栏（role=dialog / aria-modal），头部带唯一「提交质控意见」入口与「关闭」按钮');
const scrIssues = D.checkBasis(scr0).issues.concat(D.checkTimeliness(scr0).issues);
const drawerIssueSec = scrIssues.length ? '<h3 class="pgd-sec">质控问题项（' + scrIssues.length + '）</h3>' : null;
const drawerSections = hDrawer.match(/<h3 class="pgd-sec">[^<]*<\/h3>/g) || [];
ok(JSON.stringify(drawerSections) === JSON.stringify(['<h3 class="pgd-sec">患者信息</h3>'].concat(drawerIssueSec ? [drawerIssueSec] : []).concat(['<h3 class="pgd-sec">筛查项目 / 指标</h3>'])),
  'D1 抽屉区块固定为：患者信息 →（质控有问题时）质控问题项 → 筛查项目 / 指标，顺序固定');
ok((scrIssues.length > 0 && hDrawer.indexOf('pgd-issues') >= 0 && scrIssues.every(function (x) { return hDrawer.indexOf(x.code) >= 0 && hDrawer.indexOf(x.reason) >= 0 && hDrawer.indexOf(x.suggest) >= 0; }))
  || (scrIssues.length === 0 && hDrawer.indexOf('pgd-issues') < 0),
  'D1 质控有问题的记录在抽屉逐条列出问题项（级别 / 类型 / 判定说明 / 整改建议），无问题不显示该区块');
const hDrawerNoActs = hDrawer.replace('data-qc="pg:op:open:enroll:' + scr0.id + '"', '').replace('data-qc="pg:drawer:close"', '');
ok(!/<(form|textarea|input|select)\b/.test(hDrawer) && hDrawerNoActs.indexOf('data-qc=') < 0 && (hDrawer.match(/<button\b/g) || []).length === 2
  && (hDrawer.match(/pg:op:open:enroll:/g) || []).length === 1,
  'D1 抽屉正文保持只读；头部除关闭外只有唯一「提交质控意见」动作，没有内嵌表单、输入框或第二个业务动作');
ok(['居民健康档案', '档案号', '诊疗信息', '高危评估信息', '随访记录', '标记整改', '确认标记', '操作日志', 'pgd-sub"', 'pgd-archive-bar', 'pgd-log', 'pg-opinion', 'pgd-rect', 'pgf-rc-', 'pgf-op-text', 'pgf-op-verdict', 'pgf-op-assignee'].every(s => hDrawer.indexOf(s) < 0),
  'D1 不夹带档案信息条、诊疗 / 高危评估旧区块、随访记录、独立整改表单、内嵌意见表单或操作日志');
ok((hDrawer.match(/<table\b/g) || []).length === 2 && hDrawer.indexOf('<table class="pgd-info">') >= 0 && hDrawer.indexOf('<table class="pgd-table">') >= 0,
  'D1 抽屉仅包含患者信息表与筛查指标表两张表');
ok(!!scrArchive && hDrawer.indexOf('<h2 class="pgd-name" id="pgdTitle">' + dv(scrAd.basic.name) + '</h2>') >= 0 && hDrawer.indexOf('class="pgd-sub"') < 0,
  'D1 头部只显示患者姓名、唯一质控意见入口与关闭按钮，不再附加档案类型副标题');
ok(hDrawer.indexOf('<th scope="row">性别/年龄</th><td>' + scrAd.basic.sex + ' · ' + scrAd.basic.age + '岁</td>') >= 0
  && hDrawer.indexOf('<th scope="row">身份证号</th><td>' + dv(scrAd.basic.idNo) + '</td>') >= 0
  && hDrawer.indexOf('<th scope="row">联系电话</th><td>' + dv(scrAd.contact && scrAd.contact.phone) + '</td>') >= 0,
  'D2 患者信息展示性别/年龄、身份证号、联系电话，基本资料取档案原值');
ok(hDrawer.indexOf('<th scope="row">风险分组</th><td><span class="pgd-risk">高风险</span></td>') >= 0
  && hDrawer.indexOf('<th scope="row">筛查日期</th><td>' + si0.screenDate + '</td>') >= 0
  && hDrawer.indexOf('<th scope="row">筛查工具</th><td>—</td>') >= 0,
  'D2 患者信息展示风险分组（筛查线统一为高风险）与筛查日期；无筛查工具数据时显示 —');
ok(hDrawer.indexOf('<th scope="row">住址</th><td colspan="3">' + scrP.address + '</td>') >= 0
  && hDrawer.indexOf('<th scope="row">诊断</th><td colspan="3">—</td>') >= 0,
  'D2 患者信息展示完整住址；筛查对象无诊断时显示 —，不把筛查癌种当诊断');
/* 患者信息表新增「更新时间」行：取档案最后更新时间（updatedAt），缺失显示 — */
const updRowOk = !!scrArchive && !!scrArchive.updatedAt
  && (hDrawer.indexOf('<th scope="row">更新时间</th><td>' + scrArchive.updatedAt + '</td>') >= 0
    || hDrawer.indexOf('<tr><th scope="row">更新时间</th><td colspan="3">' + scrArchive.updatedAt + '</td></tr>') >= 0);
ok(updRowOk, 'D2 患者信息表展示档案最后更新时间（' + (scrArchive && scrArchive.updatedAt) + '）');
ok((hDrawer.match(/<th scope="row">更新时间<\/th>/g) || []).length === 1
  && hDrawer.indexOf('<th scope="row">更新时间</th>') > hDrawer.indexOf('<th scope="row">诊断</th>')
  && hDrawer.indexOf('<th scope="row">更新时间</th>') < hDrawer.indexOf('</tbody></table>', hDrawer.indexOf('<table class="pgd-info">')),
  'D2 「更新时间」在患者信息表内位于诊断之后，只出现一次，不新增第三个区块');
{
  const mvArc = D.archives().find(a => a.kind === '诊疗档案' && a.updatedAt);
  const mvEnr = mvArc && D.enrolls().find(e => e.patientId === mvArc.patientId);
  const mvOld = mvArc && mvArc.updatedAt;
  if (mvArc && mvEnr) {
    const before = Q.drawerHtml(mvEnr.id);
    mvArc.updatedAt = '2026-10-01';
    const after = Q.drawerHtml(mvEnr.id);
    mvArc.updatedAt = mvOld;
    ok(before.indexOf('2026-10-01') < 0 && after.indexOf('<th scope="row">更新时间</th><td>2026-10-01</td>') >= 0
      && Q.drawerHtml(mvEnr.id).indexOf(mvOld) >= 0,
      'D2 「更新时间」实时读取档案最后更新时间：档案 updatedAt 变化后抽屉同步变化，还原后恢复');
  } else { ok(false, 'D2 未找到可用于验证更新时间联动的诊疗档案记录'); }
}
ok(hDrawer.indexOf('<h3 class="pgd-sec">筛查项目 / 指标</h3>') >= 0
  && hDrawer.indexOf('<thead><tr><th scope="col">指标</th><th scope="col">结果</th><th scope="col" class="r">判定</th></tr></thead>') >= 0
  && hDrawer.indexOf('<tbody><tr class="empty"><td colspan="3">暂无数据</td></tr></tbody>') >= 0,
  'D2 无筛查指标时仍保留「筛查项目 / 指标」区块、三列表头与「暂无数据」占位');
const indP = scrP;
const hadOwnInd = Object.prototype.hasOwnProperty.call(indP, 'screeningIndicators');
const oldInd = indP.screeningIndicators;
indP.screeningIndicators = [{ indicator: '便潜血', value: '阳性', judgement: '异常' }];
const hIndDrawer = Q.drawerHtml(scr0.id);
if (hadOwnInd) indP.screeningIndicators = oldInd; else delete indP.screeningIndicators;
ok(hIndDrawer.indexOf('<tr><td>便潜血</td><td>阳性</td><td class="r">异常</td></tr>') >= 0 && hIndDrawer.indexOf('暂无数据') < 0,
  'D2 有筛查指标时按「指标 / 结果 / 判定」逐行展示真实数据');
const dxDrawer = Q.drawerHtml(dxRows[0].id);
const dxP = D.patientOf(dxRows[0].patientId);
noUndef(dxDrawer, 'D3 确诊对象抽屉渲染无 undefined/NaN');
ok(JSON.stringify(dxDrawer.match(/<h3 class="pgd-sec">[^<]*<\/h3>/g) || []) === JSON.stringify(drawerSections),
  'D3 确诊对象同样只有患者信息与筛查项目 / 指标，不再按档案类型切换成其他大块');
const dxExpected = dxP.tumor + '癌' + (dxP.stage ? ' ' + dxP.stage + '期' : '') + (dxP.pathology ? '（' + dxP.pathology + '）' : '');
const dxSi = D.screenInfoOf(dxRows[0]);
ok(dxDrawer.indexOf('<th scope="row">诊断</th><td colspan="3">' + dxExpected + '</td>') >= 0
  && dxDrawer.indexOf('<th scope="row">风险分组</th><td><span class="pgd-risk dx">' + dxSi.risk + '</span></td>') >= 0
  && dxDrawer.indexOf('<th scope="row">筛查日期</th><td>' + dxSi.screenDate + '</td>') >= 0
  && dxDrawer.indexOf('<th scope="row">筛查工具</th><td>—</td>') >= 0,
  'D3 确诊对象在患者信息中展示诊断（癌种 / 分期 / 病理），并同步展示筛查风险分组与确诊前筛查日期；无筛查工具数据时仍显示 —');
ok(['TNM', '手术方式', '放化疗方案', '末次随访', '下次随访', '高危因素', '筛查癌种', '筛查结论'].every(s => dxDrawer.indexOf(s) < 0),
  'D3 不再单列 TNM / 手术 / 放化疗 / 随访或高危评估字段');
const driftArc = D.archives().find(a => { const pp = D.patientOf(a.patientId); return pp && a.data && a.data.basic && (String(a.data.basic.age) !== String(pp.age) || a.data.basic.sex !== pp.sex); });
const driftEnr = driftArc && D.enrolls().find(e => e.patientId === driftArc.patientId);
const driftHtml = driftEnr ? Q.drawerHtml(driftEnr.id) : '';
const driftP = driftArc ? D.patientOf(driftArc.patientId) : {};
ok(!!driftArc && driftHtml.indexOf('<td>' + driftArc.data.basic.sex + ' · ' + driftArc.data.basic.age + '岁</td>') >= 0 && driftHtml.indexOf('<td>' + driftP.sex + ' · ' + driftP.age + '岁</td>') < 0,
  'D4 档案与主索引的性别 / 年龄不一致时，患者信息仍显示档案原值，不静默纠正');
const missPhoneArc = D.archives().find(a => a.kind === '诊疗档案' && !(a.data.contact && a.data.contact.phone));
const missPhoneEnr = missPhoneArc && D.enrolls().find(e => e.patientId === missPhoneArc.patientId);
const missPhoneHtml = missPhoneEnr ? Q.drawerHtml(missPhoneEnr.id) : '';
ok(!!missPhoneArc && missPhoneHtml.indexOf('<th scope="row">联系电话</th><td>—</td>') >= 0,
  'D4 档案缺联系电话时显示 —，不回填主索引掩盖档案缺项');
const noArchEnroll = D.enrolls().find(e => !D.archiveOf(e.patientId));
const noArchP = noArchEnroll ? D.patientOf(noArchEnroll.patientId) : null;
const noArchHtml = noArchEnroll ? Q.drawerHtml(noArchEnroll.id) : '';
ok(!!noArchEnroll && noArchHtml.indexOf('<h2 class="pgd-name" id="pgdTitle">' + noArchP.name + '</h2>') >= 0
  && JSON.stringify(noArchHtml.match(/<h3 class="pgd-sec">[^<]*<\/h3>/g) || []) === JSON.stringify(['<h3 class="pgd-sec">患者信息</h3>', '<h3 class="pgd-sec">筛查项目 / 指标</h3>'])
  && noArchHtml.indexOf('居民健康档案') < 0 && noArchHtml.indexOf('尚未建档') < 0,
  'D4 无质控问题的未建档对象仅展示主索引中的患者信息与指标表，不附加问题项 / 建档提示条或其他区块');
bodyChildren.length = 0; lastModal = null;
const navBeforeDrawer = navLog.length;
const scrStateBefore = scr0.state, scrLogsBefore = (scr0.logs || []).length;
click('pg:drawer:enroll:' + scr0.id);
const openedDrawer = bodyChildren.find(n => n.id === 'pgDrawerMask');
ok(openedDrawer && openedDrawer.className === 'pgd-mask' && openedDrawer.innerHTML === hDrawer && Q.state.view === 'stage' && navLog.length === navBeforeDrawer && lastModal === null,
  'D5 点击「处理」在当前列表上方打开抽屉，不切走页面、不另开弹窗、不改变质控清单状态');
click('pg:drawer:enroll:' + scr0.id);
ok(bodyChildren.filter(n => n.id === 'pgDrawerMask').length === 1, 'D5 重复点击处理只保留一个抽屉，不叠层');
click('pg:drawer:close');
ok(!bodyChildren.some(n => n.id === 'pgDrawerMask') && D.findEnroll(scr0.id).state === scrStateBefore && (D.findEnroll(scr0.id).logs || []).length === scrLogsBefore,
  'D5 点击关闭移除抽屉并回到原列表，查看过程不修改记录');
ok(Q.drawerHtml('NOT-EXIST') === '', 'D5 不存在的纳管记录不生成错误抽屉');
const d5Group = D.groups()[0], d5Archive = D.archives()[0];
window.renderPage('pg-case|group|' + d5Group.id);
ok(pc.innerHTML.indexOf('id="pg-opinion"') < 0 && pc.innerHTML.indexOf('pgf-op-text') < 0,
  'D5 分组详情已删除，不再带意见表单');
const d5ArchiveOld = render('pg-case|archive|' + d5Archive.id);
ok(d5ArchiveOld.indexOf('id="pg-opinion"') < 0 && d5ArchiveOld.indexOf('pgf-op-text') < 0 && d5ArchiveOld.indexOf('档案健康数据') < 0 && d5ArchiveOld.indexOf('页面已下线') >= 0,
  'D5 旧健康档案记录链接仍只提示页面已下线，不展示意见表单或档案内容');
const d5EnrollDetail = render('pg-case|enroll|' + scr0.id);
ok(d5EnrollDetail.indexOf('id="pg-opinion"') < 0 && d5EnrollDetail.indexOf('pgf-op-text') < 0 && d5EnrollDetail.indexOf('data-qc="pg:rect') < 0
  && d5EnrollDetail.indexOf('标记整改、提交质控意见与操作日志') < 0,
  'D5 纳管记录详情不再提示到处理抽屉办理已移除的整改 / 意见 / 日志');

/* D6 一个动作：提交质控意见；结论=需整改时在同一表单登记责任人、期限并一次写回 */
const mergeTarget = D.enrolls().find(e => e.state === '待质控') || D.enrolls()[0];
lastModal = null;
click('pg:op:open:enroll:' + mergeTarget.id);
ok(lastModal && lastModal.title === '提交质控意见' && lastModal.body.indexOf('id="pgf-op-text"') >= 0
  && lastModal.body.indexOf('id="pgf-op-verdict"') >= 0 && lastModal.body.indexOf('>需整改</option>') >= 0
  && lastModal.body.indexOf('id="pgf-op-actor"') >= 0,
  'D6 抽屉唯一入口打开同一张质控意见表单（意见、结论、质控人）');
ok(lastModal.body.indexOf('id="pgf-op-rect-fields" hidden') >= 0
  && lastModal.body.indexOf('id="pgf-op-assignee"') >= 0 && lastModal.body.indexOf('id="pgf-op-due"') >= 0
  && lastModal.body.indexOf('提交后同时标记为「需整改」') >= 0,
  'D6 责任人、整改期限融合在同一表单内，默认随「通过」隐藏，选择需整改时展示');
ok((lastModal.footer.match(/data-qc="pg:op:submit:enroll:/g) || []).length === 1 && lastModal.footer.indexOf('pg:rect') < 0
  && lastModal.body.indexOf('标记整改') < 0 && lastModal.footer.indexOf('确认标记') < 0,
  'D6 表单只有一个「提交质控意见」提交动作，没有独立「标记整改 / 确认标记」按钮或第二个提交动作');
elVals['pgf-op-verdict'] = '需整改';
handlers.change({ target: { id: 'pgf-op-verdict' } });
ok(elCache['pgf-op-rect-fields'] && elCache['pgf-op-rect-fields'].hidden === false
  && elCache['pgf-op-assignee'].required === true && elCache['pgf-op-due'].required === true,
  'D6 切换结论=需整改：责任人、期限区域显示并变为必填');
elVals['pgf-op-verdict'] = '通过';
handlers.change({ target: { id: 'pgf-op-verdict' } });
ok(elCache['pgf-op-rect-fields'].hidden === true && elCache['pgf-op-assignee'].required === false && elCache['pgf-op-due'].required === false,
  'D6 切换结论=通过：整改字段隐藏且不再必填');

const mergeLogsBefore = (mergeTarget.logs || []).length, mergeStateBefore = mergeTarget.state;
const mergeToastsBefore = toastLog.length;
elVals['pgf-op-text'] = '筛查依据不完整，请补充家族史证明';
elVals['pgf-op-verdict'] = '需整改';
elVals['pgf-op-assignee'] = '';
elVals['pgf-op-due'] = D.addDays(D.today(), 10);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:submit:enroll:' + mergeTarget.id);
ok(mergeTarget.state === mergeStateBefore && (mergeTarget.logs || []).length === mergeLogsBefore
  && toastLog.slice(mergeToastsBefore).some(m => /请选择责任人/.test(m)),
  'D6 需整改但未选责任人：一次提交被拦截，不写状态、不写日志');
elVals['pgf-op-assignee'] = '陈涛';
const mergeDue = D.addDays(D.today(), 10);
click('pg:op:submit:enroll:' + mergeTarget.id);
ok(mergeTarget.state === '需整改' && mergeTarget.owner === '陈涛' && mergeTarget.dueDate === mergeDue,
  'D6 需整改：一次提交同时写回状态=需整改、责任人、整改期限');
ok((mergeTarget.logs || []).length === mergeLogsBefore + 1 && mergeTarget.logs[0].action === '提交质控意见（需整改，风险等级：一般）'
  && mergeTarget.logs[0].note === '筛查依据不完整，请补充家族史证明；责任人：陈涛；整改期限：' + mergeDue
  && mergeTarget.logs[0].owner === '陈涛' && mergeTarget.logs[0].due === mergeDue && mergeTarget.logs[0].actor === '王丽',
  'D6 一次提交只追加一条质控意见日志，并在日志中记录被指派的责任人与整改期限');
ok(lastModal === null && !bodyChildren.some(n => n.id === 'pgDrawerMask')
  && toastLog.slice(-1)[0] === '质控意见已提交（风险等级 一般），已标记需整改并指派 陈涛（期限 ' + mergeDue + '）',
  'D6 提交成功后关闭表单与抽屉，并以一条提示确认意见已提交且已同步标记需整改');
const legacyRect = D.enrolls().find(e => e.id !== mergeTarget.id);
const legacyRectState = legacyRect.state, legacyRectOwner = legacyRect.owner, legacyRectDue = legacyRect.dueDate, legacyRectLogs = (legacyRect.logs || []).length;
click('pg:rect:do:' + legacyRect.id);
ok(legacyRect.state === legacyRectState && legacyRect.owner === legacyRectOwner && legacyRect.dueDate === legacyRectDue && (legacyRect.logs || []).length === legacyRectLogs && lastModal === null,
  'D6 旧独立「标记整改」动作已下线：不再打开表单，也不能绕过质控意见单独改状态');

ok(hEnroll.indexOf('审核医生') < 0, 'H1 审核医生 / 审核时间移到记录详情，不进列表');
ok(hEnroll.indexOf('pg-src') < 0 && hEnroll.indexOf('数据来源') < 0 && hEnroll.indexOf('接口自动同步') < 0,
  'H1 数据来源一行已随页头统计区删除');
ok(hEnroll.indexOf('pg:page:') >= 0 || hEnroll.indexOf('data-pager="pge"') >= 0, 'H1 含分页控件');
ok(hEnroll.indexOf('校验结论') < 0 && hEnroll.indexOf('pgf-e-check') < 0 && hEnroll.indexOf('pgf-e-stale') < 0 && hEnroll.indexOf('档案更新') < 0
  && hEnroll.indexOf('是否超时') >= 0 && hEnroll.indexOf('pgf-e-lq') >= 0 && hEnroll.indexOf('pgf-e-state') >= 0 && hEnroll.indexOf('pgf-e-group') >= 0 && hEnroll.indexOf('pgf-e-late') >= 0,
  'H1 筛选条已删除「校验结论」「档案更新」，保留质控状态 / 纳管分组 / 是否超时 / 档案质量 / 关键词 5 项');

Q.state.stage = 'archive';
const hArch = render('pg-stage|archive');
noUndef(hArch, 'H2 旧健康档案路由回落渲染无 undefined/NaN');
ok(hArch.indexOf('平均完整性') < 0 && hArch.indexOf('低质量档案') < 0 && hArch.indexOf('诊疗档案') < 0 && hArch.indexOf('评估档案') < 0
  && hArch.indexOf('档案完整性') < 0 && hArch.indexOf('档案质控') < 0,
  'H2 健康档案质控 KPI 与档案分类列表不再渲染（纳管页仅保留档案更新滞后预警，不再有独立档案质控页）');
ok(hArch.indexOf('pg:detail:archive:') < 0 && hArch.indexOf('pg:low:') < 0
  && hArch.indexOf('pg:archive:struct') < 0 && hArch.indexOf('pg:archive:field') < 0 && hArch.indexOf('pg:archive:stale') < 0 && hArch.indexOf('pg:archive:export') < 0,
  'H2 档案行操作与批量校验 / 字段核对 / 更新滞后 / 导出入口全部移除');
ok(hArch.indexOf('data-qc="pg:stage:enroll"') < 0 && hArch.indexOf('data-qc="pg:stage:group"') < 0 && hArch.indexOf('pgf-e-state') >= 0 && hArch.indexOf('分组合规率') < 0 && hArch.indexOf('健康档案质控') < 0
  && hArch.indexOf('pgf-g-state') < 0 && hArch.indexOf('pg-tabs') < 0,
  'H2 旧档案页签路由回落纳管质控（单一清单无页签条），不渲染档案质控内容');

Q.state.stage = 'group';
const hGrp = render('pg-stage|group');
noUndef(hGrp, 'H3 旧分组质控路由回落渲染无 undefined/NaN');
const careGroups = D.careGroupList();
ok(careGroups.length === 2 && careGroups[0].name === '高风险分组' && careGroups[1].name === '确诊分组'
  && careGroups[0].id === 'CG-HR' && careGroups[1].id === 'CG-DX',
  'H3 分组数据口径保留（数据层供纳管链路使用）：高风险分组（筛查高风险）/ 确诊分组（报告卡确诊）');
ok(careGroups[0].stats.total === 22 && careGroups[1].stats.total === 26
  && careGroups[0].stats.total + careGroups[1].stats.total === D.patients().length
  && careGroups.every(g => g.members.every(p => D.careGroupOf(p) === g.name)),
  'H3 分组口径：高风险分组 22 人（筛查高风险）+ 确诊分组 26 人（确诊），每人只归一个分组，与患者主数据一致');
ok(careGroups.every(g => g.stats.enrolled + g.stats.missing === g.stats.total && g.stats.pass + g.stats.rectify + g.stats.wait === g.stats.enrolled),
  'H3 分组成员统计：已纳管 + 应纳未纳 = 成员总数；通过 + 需整改 + 待质控 = 已纳管');
ok(careGroups[0].stats.missing === 4 && careGroups[1].stats.missing === 4, 'H3 两个分组各有 4 名应纳未纳成员');
ok(hGrp.indexOf('pg-gcards') < 0 && hGrp.indexOf('pg-gcard') < 0 && hGrp.indexOf('pgf-g-kind') < 0 && hGrp.indexOf('pgf-g-state') < 0
  && hGrp.indexOf('pg:ggrp:') < 0 && hGrp.indexOf('pg:detail:group:') < 0 && hGrp.indexOf('分组成员') < 0,
  'H3 分组质控清单页已删除：旧路由回落纳管清单，不再渲染分组概览卡片 / 分组成员筛选 / 分组入口');
ok(hGrp.indexOf('pgf-e-state') >= 0 && hGrp.indexOf('pg:enroll:sync') < 0 && hGrp.indexOf('pg-tabs') < 0,
  'H3 旧分组质控路由渲染的是纳管质控清单（含纳管筛选条，无页签条）');
ok(hGrp.indexOf('pg:high:') < 0 && hGrp.indexOf('pg:group:conflict') < 0 && hGrp.indexOf('pg:group:export') < 0
  && hGrp.indexOf('pg:group:logic') < 0 && hGrp.indexOf('pg:group:sync') < 0 && hGrp.indexOf('pg:group:auto') < 0,
  'H3 旧分组质控的标记高风险 / 冲突清单 / 自动校验 / 导出 / 同步成员 / 批量自动标记入口不复活');
ok(Q.renderPageId('pg-stage|group') === Q.renderPageId('pg-stage|enroll'), 'H3 分组质控清单已下线：pg-stage|group 与 pg-stage|enroll 渲染完全一致');
Q.state.stage = 'enroll';

/* ==================== I. 记录详情页（顶部四步进度条 / 卡点提示 / KPI 卡已删除） ==================== */
Q.state.view = 'record'; Q.state.detail = { kind: 'enroll', id: eLate.id };
const hDE = render('pg-case|enroll|' + eLate.id);
noUndef(hDE, 'I1 纳管详情页渲染无 undefined/NaN');
ok(hDE.indexOf('pg-steps') < 0 && hDE.indexOf('pg-step') < 0 && hDE.indexOf('当前卡在') < 0 && hDE.indexOf('qc-kpis') < 0
  && hDE.indexOf('四环节') < 0 && hDE.indexOf('时限(小时):') < 0 && hDE.indexOf('依据合规:') < 0,
  'I1 记录详情顶部四步进度条 / 卡点提示 / KPI 卡已删除');
ok(hDE.indexOf('纳管依据合规性判定') >= 0 && hDE.indexOf('纳管时限及时性判定') >= 0, 'I1 纳管详情含依据 / 时限两项判定');
ok(hDE.indexOf('审核医生') >= 0 && hDE.indexOf('审核时间') >= 0 && hDE.indexOf('问题项清单') >= 0, 'I1 纳管详情含 审核医生 / 审核时间 / 问题项');
ok(hDE.indexOf('id="pg-opinion"') < 0 && hDE.indexOf('pgf-op-text') < 0 && hDE.indexOf('data-qc="pg:op:submit:') < 0 && hDE.indexOf('操作日志（') < 0, 'I1 纳管详情不再承载意见表单与操作日志');
ok(hDE.indexOf('pg:stage:enroll') >= 0, 'I1 纳管详情可返回纳管质控页');

const hDA = render('pg-case|archive|' + aMiss.id);
noUndef(hDA, 'I2 旧健康档案详情路由渲染无 undefined/NaN');
ok(hDA.indexOf('档案完整性评分') < 0 && hDA.indexOf('关键字段准确性核对') < 0 && hDA.indexOf('标准结构完整性明细') < 0
  && hDA.indexOf('档案健康数据 JSON') < 0 && hDA.indexOf('页面已下线') >= 0,
  'I2 旧档案详情不再展示评分 / 字段核对 / 结构明细 / 健康数据 JSON');
const aEval = D.archives().find(a => a.kind === '评估档案');
const hDA2 = render('pg-case|archive|' + aEval.id);
noUndef(hDA2, 'I2 旧评估档案详情路由渲染无 undefined/NaN');
ok(hDA2.indexOf('风险等级') < 0 && hDA2.indexOf('筛查癌种') < 0 && hDA2.indexOf('页面已下线') >= 0,
  'I2 旧评估档案详情（含特殊字段结构）不再渲染');
const aDx = D.archives().find(a => a.kind === '诊疗档案');
const hDA3 = render('pg-case|archive|' + aDx.id);
ok(hDA3.indexOf('肿瘤类型') < 0 && hDA3.indexOf('临床分期') < 0 && hDA3.indexOf('tumor.tumorType') < 0 && hDA3.indexOf('页面已下线') >= 0,
  'I2 旧诊疗档案详情不再渲染 11 字段内容');

window.renderPage('pg-case|group|CG-HR');
const hDG = pc.innerHTML;
noUndef(hDG, 'I3 旧分组详情路由回落渲染无 undefined/NaN');
ok(hDG.indexOf('pgf-e-state') >= 0 && hDG.indexOf('页面已下线') < 0 && hDG.indexOf('分组质控清单') < 0 && hDG.indexOf('分组质控详情') < 0,
  'I3 分组详情页已删除：旧地址直接回到纳管质控清单');
ok(hDG.indexOf('分组条件（结构化规则）') < 0 && hDG.indexOf('成员归属核验') < 0 && hDG.indexOf('漏纳入清单') < 0 && hDG.indexOf('pg:group:sync:') < 0,
  'I3 分组详情不再渲染条件规则 / 成员归属 / 漏纳入 / 同步成员');

const missP = miss.find(m => m.line === '确诊').patient;
const hPending = render('pg-case|patient|' + missP.id);
noUndef(hPending, 'I4 待纳管患者页渲染无 undefined/NaN');
ok(hPending.indexOf('应纳未纳预警') >= 0 && hPending.indexOf('补建纳管记录') >= 0 && hPending.indexOf('pg:enroll:one:' + missP.id) >= 0,
  'I4 应纳未纳患者页给出超时预警与「补建纳管记录（人工介入）」按钮');
const hPatientEnrolled = render('pg-case|patient|' + eLate.patientId);
ok(hPatientEnrolled.indexOf('纳管记录') >= 0 && hPatientEnrolled.indexOf(eLate.id) >= 0, 'I4 已纳管患者ID 直接落到其纳管记录详情');
ok(render('pg-case|patient|NOT-EXIST').indexOf('不存在') >= 0, 'I4 不存在的患者ID渲染友好提示');
ok(render('pg-case|enroll|NOT-EXIST').indexOf('纳管记录不存在') >= 0, 'I4 不存在的纳管ID渲染友好提示');
ok(render('pg-case|archive|NOT-EXIST').indexOf('档案不存在') < 0 && render('pg-case|archive|NOT-EXIST').indexOf('页面已下线') >= 0,
  'I4 不存在的旧档案ID链接也只提示页面已下线');
window.renderPage('pg-case|group|NOT-EXIST');
ok(pc.innerHTML.indexOf('pgf-e-state') >= 0, 'I4 不存在的分组ID也直接回到纳管质控清单');

/* ==================== J. 闭环动作 ==================== */
/* J1 同步来源：弹窗 → 从报告卡 / 筛查中心同步应纳未纳 */
click('pg:enroll:sync');
ok(lastModal && /同步来源/.test(lastModal.title) && lastModal.footer.indexOf('pg:enroll:sync:确诊人群纳管') >= 0 && lastModal.footer.indexOf('pg:enroll:sync:高危人群纳管') >= 0,
  'J1「同步来源」弹窗提供 确诊人群纳管（报告卡）/ 高危人群纳管（筛查中心）两个入口');
const eBefore = D.enrolls().length;
click('pg:enroll:sync:确诊人群纳管');
ok(D.enrolls().length === eBefore + 2 && lastModal === null && D.enrolls().slice(-2).every(e => e.group === '确诊人群纳管' && e.basis === '问卷评估' && e.card && e.card.cardNo),
  'J1 从报告卡同步 2 条应纳未纳（确诊人群纳管，带报告卡信息）→ 进入待质控/需整改');
click('pg:enroll:sync:高危人群纳管');
ok(D.enrolls().length === eBefore + 4 && D.enrolls().slice(-2).every(e => e.group === '高危人群纳管' && e.basis === '筛查高风险'),
  'J1 从筛查中心同步 2 条应纳未纳（高危人群纳管，依据=筛查）');
ok(D.missingEnrollList().length === 4, 'J1 同步后应纳未纳从 8 人降到 4 人');

/* J2 人工补建纳管：应纳未纳名单 → 补建 → 跳到记录详情 */
const missP2 = D.missingEnrollList()[0].patient;
click('pg:missing:list');
ok(lastModal === null, 'J2 应纳未纳名单弹窗已删除：旧入口 pg:missing:list 不再打开弹窗');
/* 顶部预警条与名单弹窗删除后，人工补建仍可从待纳管患者页（链路「去纳管」/ 外部 openChain 入口）进入 */
const r3 = D.missingEnrollList();
const m3 = r3[0];
ok(render('pg-case|patient|' + m3.patient.id).indexOf('pg:enroll:one:' + m3.patient.id) >= 0,
  'J2 待纳管患者页仍提供「补建纳管记录（人工介入）」入口');
click('pg:enroll:one:' + m3.patient.id);
ok(D.enrollsOf(m3.patient.id).length === 1 && Q.state.view === 'record' && Q.state.detail.kind === 'enroll',
  'J2 补建纳管记录成功并直接跳到该记录详情（人工介入闭环）');

/* J3 提交质控意见（新按钮 pg:op:submit:<kind>:<id>） */
const target = D.enrolls().find(e => e.state === '待质控' && !(e.issues || []).some(x => x.code === '纳管超时')) || D.enrolls().find(e => e.state === '待质控') || D.enrolls()[0];
elVals['pgf-op-text'] = '依据不足，建议补充家族史资料';
elVals['pgf-op-verdict'] = '需整改';
elVals['pgf-op-assignee'] = '陈涛';
elVals['pgf-op-due'] = D.addDays(D.today(), 7);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:submit:enroll:' + target.id);
ok(D.findEnroll(target.id).state === '需整改' && D.findEnroll(target.id).logs.some(l => /质控意见/.test(l.action)),
  'J3 提交质控意见：结论写回状态并记录日志');
ok(D.chainOf(target.patientId).node.stage === '纳管', 'J3 结论写回后该患者链条卡点回到「纳管」（状态联动）');
elVals['pgf-op-text'] = '';
click('pg:op:submit:enroll:' + target.id);
ok(toastLog.some(m => /请填写质控意见/.test(m)), 'J3 空意见被拒绝');
elVals['pgf-op-text'] = '复核通过';
elVals['pgf-op-verdict'] = '通过';
click('pg:op:submit:enroll:' + target.id);
ok(D.findEnroll(target.id).state === '已通过' && D.findEnroll(target.id).auditor === '王丽',
  'J3 结论=通过：状态置已通过并记录审核人 / 审核时间');
const passedActionTd = enrollTd(render('pg-stage|enroll'), target.id)[enrollCol('操作')] || '';
ok(passedActionTd.indexOf('class="pg-done-btn"') >= 0 && passedActionTd.indexOf('disabled') >= 0
  && passedActionTd.indexOf('>已处理</button>') >= 0 && passedActionTd.indexOf('data-qc=') < 0,
  'J3 提交质控意见并「通过」后，列表该行操作按钮即时切换为禁用「已处理」状态');

/* J4 标记需整改 / 改派责任人的表单与动作已由 D3 在处理抽屉内覆盖 */

/* J5 健康档案质控 36 页面已删除：旧批量校验 / 标记低质量动作不再可触发、不再写回 */
const archTarget = D.archives().find(a => a.state !== '低质量');
const archBefore = { state: archTarget.state, notifyDept: archTarget.notifyDept, notifiedAt: archTarget.notifiedAt };
lastModal = null; const j5Blob = blobLog.length;
click('pg:archive:struct');
click('pg:low:' + archTarget.id);
elVals['pgf-lq-dept'] = '肿瘤内科';
elVals['pgf-lq-reason'] = '存在字段缺失';
click('pg:low:do:' + archTarget.id);
ok(lastModal === null && blobLog.length === j5Blob && archTarget.state === archBefore.state && archTarget.notifyDept === archBefore.notifyDept && archTarget.notifiedAt === archBefore.notifiedAt,
  'J5 旧档案批量校验 / 标记低质量动作不打开弹窗、不导出、不修改档案状态或通知字段');

/* J6 分组：页面已下线，重新校验 / 冲突清单 / 标记高风险 / 同步成员 / 分组意见均不可触发 */
const grpTarget = D.groups().find(g => g.state !== '高风险');
const grpSnap = { state: grpTarget.state, logs: (grpTarget.logs || []).length, members: (grpTarget.members || []).length };
const j6Blob = blobLog.length, j6Toast = toastLog.length;
click('pg:group:logic');
click('pg:group:conflict');
click('pg:high:' + grpTarget.id);
click('pg:high:do:' + grpTarget.id);
elVals['pgf-op-text'] = '该患者不符合高危组条件，应移出';
elVals['pgf-op-verdict'] = '需整改';
elVals['pgf-op-actor'] = '王丽';
click('pg:op:submit:group:' + D.groups()[0].id);
click('pg:group:sync:' + D.groups()[0].id);
ok(lastModal === null && blobLog.length === j6Blob && toastLog.length === j6Toast,
  'J6 分组质控动作已全部下线：不弹窗、不导出、不提示');
ok(grpTarget.state === grpSnap.state && (grpTarget.logs || []).length === grpSnap.logs,
  'J6 分组标记高风险 / 分组意见都不再写回状态与日志');
ok((D.groups()[0].members || []).length === grpSnap.members, 'J6 分组同步成员入口已移除，成员数据保持不变');

/* ==================== K. 导出（清单顶部操作条平铺 3 个按钮，无下拉、无弹窗） ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hExp = render('pg-stage|enroll');
ok(hExp.indexOf('data-qc="pg:export"') < 0 && hExp.indexOf('导出 ▾') < 0 && hExp.indexOf('导出报表') < 0,
  'K1 页头不再提供「导出 ▾」下拉，也不再出现含糊的「导出报表」入口');
const expActs = (hExp.match(/data-qc="pg:(?:enroll:export|enroll:lateexport|archive:export)"/g) || []);
ok(JSON.stringify(expActs) === JSON.stringify(['data-qc="pg:enroll:export"', 'data-qc="pg:enroll:lateexport"', 'data-qc="pg:archive:export"']),
  'K1 清单顶部操作条按序平铺：导出纳管质控报表 / 导出超时预警清单 / 导出健康档案质控结果报表');
ok(hExp.indexOf('导出纳管质控报表') >= 0 && hExp.indexOf('导出超时预警清单') >= 0 && hExp.indexOf('导出健康档案质控结果报表') >= 0,
  'K1 三个导出按钮文案明确');
lastModal = null;
const legacyExportToasts = toastLog.length;
click('pg:export');
ok(lastModal === null && toastLog.length === legacyExportToasts, 'K1 旧「导出 ▾」动作不再打开弹窗');
blobLog.length = 0;
click('pg:enroll:export');
ok(lastModal === null && toastLog.some(m => /纳管质控结果报表已导出/.test(m)) && blobLog.some(s => /统计汇总/.test(s) && /通过率/.test(s) && /问题类型分布/.test(s) && /明细/.test(s)),
  'K2 导出纳管质控报表：含统计汇总 / 通过率 / 问题类型分布 / 明细');
blobLog.length = 0;
click('pg:enroll:lateexport');
ok(lastModal === null && toastLog.some(m => /已导出超时预警清单/.test(m)) && blobLog.some(s => /超时\(小时\)/.test(s) && /纳管ID/.test(s)),
  'K2 导出超时预警清单：含时限与超时小时数');
blobLog.length = 0;
const archiveToastBefore = toastLog.length;
click('pg:archive:export');
ok(lastModal === null && toastLog.length === archiveToastBefore + 1 && /健康档案质控结果报表已导出/.test(toastLog[toastLog.length - 1]) &&
  blobLog.some(s => /统计汇总/.test(s) && /质控结果明细/.test(s) && /数据漂移明细/.test(s)),
  'K2 导出健康档案质控结果报表：含统计汇总 / 质控结果明细 / 数据漂移明细');
blobLog.length = 0;
const gExpToast = toastLog.length;
click('pg:group:export');
ok(toastLog.length === gExpToast && blobLog.length === 0, 'K2 旧分组质控分析报表导出动作 pg:group:export 仍失效，不再生成文件');

/* 分组质控报表入口已删除：旧动作不再导出 */
const gExpPrevToast = toastLog.length;
blobLog.length = 0;
click('pg:grp:export');
ok(blobLog.length === 0 && toastLog.length === gExpPrevToast, 'K3 分组质控结果报表入口已删除：旧动作不导出、不提示');

/* ==================== L. 筛选 / 分页 / 路由 / 重置 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
Q.state.filter.enroll = { state: '需整改', group: '', kw: '' };
ok(render('pg-stage|enroll').indexOf('需整改') >= 0, 'L1 纳管按质控状态过滤生效');
const dxEnroll = D.enrolls().find(e => e.group === '确诊人群纳管');
const gxEnroll = D.enrolls().find(e => e.group === '高危人群纳管');
Q.state.filter.enroll = { state: '', group: '高危人群纳管', kw: '' };
const hGrpOnly = render('pg-stage|enroll');
ok(hGrpOnly.indexOf(gxEnroll.id) >= 0 && hGrpOnly.indexOf(dxEnroll.id) < 0, 'L1 纳管按分组「高危人群纳管」过滤生效（列表不含确诊记录）');
Q.state.filter.enroll = { state: '', group: '', kw: '' };

/* 筛选条「应用筛选」走 data-pgf 读取 */
const origQsa = document.querySelectorAll;
document.querySelectorAll = () => [{ getAttribute: () => 'state', value: '需整改' }, { getAttribute: () => 'kw', value: '' }];
click('pg:filter:apply:enroll');
document.querySelectorAll = origQsa;
ok(Q.state.filter.enroll.state === '需整改' && Q.state.page.enroll === 1, 'L1「应用筛选」读取筛选条并重算列表');
click('pg:filter:reset:enroll');
ok(Q.state.filter.enroll.state === '' && Q.state.filter.enroll.group === '' && Q.state.filter.enroll.late === '', 'L1「重置」清空筛选条件（含是否超时）');
/* 是否超时筛选：是 / 否 / 全部 三种取值分别核对展示行 */
const shownIds = (html) => [...new Set((html.match(/data-qc="pg:detail:enroll:(EN\d+)"/g) || []).map(x => { const m = /pg:detail:enroll:(EN\d+)"/.exec(x); return m ? m[1] : ''; }))];
const setLate = (v) => { const origQsa2 = document.querySelectorAll; document.querySelectorAll = () => [{ getAttribute: () => 'late', value: v }]; click('pg:filter:apply:enroll'); document.querySelectorAll = origQsa2; };
Q.state.filter.enroll = { state: '', group: '', kw: '', late: '是' };
const lateIds = (D.enrolls().filter(e => !D.checkTimeliness(e).ok).map(e => e.id)).slice(0, 10);
ok(JSON.stringify(shownIds(render('pg-stage|enroll')).sort()) === JSON.stringify(lateIds.sort()),
  'L1 是否超时=是：只列超时（时间缺失 / 异常 / 超纳管时限）记录');
Q.state.filter.enroll = { state: '', group: '', kw: '', late: '否' };
const noLateIds = (D.enrolls().filter(e => D.checkTimeliness(e).ok).map(e => e.id)).slice(0, 10);
ok(JSON.stringify(shownIds(render('pg-stage|enroll')).sort()) === JSON.stringify(noLateIds.sort()),
  'L1 是否超时=否：只列未超时记录');
click('pg:filter:reset:enroll');
ok(Q.state.filter.enroll.late === '' && shownIds(render('pg-stage|enroll')).length === 10,
  'L1 是否超时重置为全部后恢复完整列表第一页');
setLate('');
ok(Q.state.filter.enroll.late === '', 'L1 应用筛选后 late 写回筛选状态（空=全部）');
Q.state.filter.enroll = { state: '', group: '', kw: '' };
click('pge:page:2');
ok(Q.state.page.enroll === 2 && render('pg-stage|enroll').indexOf('pg:enroll:export') >= 0, 'L1 翻到第 2 页仍正常渲染');
Q.state.page.enroll = 1;

ok(Q.state.filter.todo === undefined && Q.state.page.todo === undefined, 'L2 工作台专用筛选与分页状态已移除');
Q.state.view = 'stage'; Q.state.stage = 'archive';
click('pg:home');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && render(HOME).indexOf('pgf-e-state') >= 0 && render(HOME).indexOf('pg:home') < 0 && render(HOME).indexOf('pg-todo') < 0,
  'L2 旧 pg:home 链接兼容重定向到纳管质控，不恢复工作台');
const hEnrollAfterBack = render('pg-stage|enroll');
ok(hEnrollAfterBack.indexOf('去工作台看待办') < 0 && hEnrollAfterBack.indexOf('pg:todo:code:超时未纳管') < 0,
  'L2 纳管质控应纳未纳提示不再包含失效的工作台链接');

Q.state.view = 'record'; Q.state.detail = { kind: 'archive', id: aMiss.id };
click('pg:back');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll', 'L3 返回：从旧档案详情态退出后回落到纳管质控');

/* 路由接管：window.renderPage 渲染到 pageContainer；其它页面走原渲染器 */
window.renderPage('pg-workbench');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('校验结论') < 0 && pc.innerHTML.indexOf('待办队列') < 0 && pc.innerHTML.indexOf('质控工作台') < 0,
  'L3 renderPage 接管菜单入口并直接写入纳管质控清单，不再渲染工作台');
window.renderPage('pg-stage|enroll');
ok(pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('校验结论') < 0, 'L3 renderPage 接管纳管质控页');
window.renderPage('pg-stage|group');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('pg-gcards') < 0
  && pc.innerHTML.indexOf('pg-tabs') < 0 && pc.innerHTML.indexOf('健康档案质控') < 0,
  'L3 分组质控页已下线：renderPage 将 pg-stage|group 规范到纳管质控清单');
window.renderPage('pg-stage|archive');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('档案完整性评分') < 0,
  'L3 旧健康档案页签链接回落到纳管质控，不渲染档案页面');
window.renderPage('pg-case|archive|' + aMiss.id);
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('档案完整性评分') < 0,
  'L3 旧健康档案详情链接回落到纳管质控，不保留档案详情视图');
window.renderPage('pg-case|enroll|' + eLate.id);
ok(pc.innerHTML.indexOf('纳管记录') >= 0 && Q.state.view === 'record', 'L3 renderPage 接管记录详情页');
const fbBefore = fallbackLog.length;
window.renderPage('other-page');
ok(fallbackLog.length === fbBefore + 1 && fallbackLog[fallbackLog.length - 1] === 'other-page', 'L3 非本模块页面交给原渲染器');
window.PGQ.openStage('group');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pg-gcards') < 0 && pc.innerHTML.indexOf('pgf-e-state') >= 0,
  'L3 PGQ.openStage("group") 已下线：回落到纳管质控清单，不再渲染分组概览');
window.PGQ.openChain(eLate.patientId);
ok(Q.state.view === 'record' && Q.state.detail.kind === 'patient' && Q.state.detail.id === eLate.patientId && pc.innerHTML.indexOf(eLate.id) >= 0,
  'L3 PGQ.openChain(pid) 落到该患者当前纳管记录');

click('pg:fp');
ok(lastModal && /功能点/.test(lastModal.title), 'L4 功能点对照弹窗可打开');
ok(lastModal.body.indexOf('1-1') >= 0 && lastModal.title.indexOf('共 10 项') >= 0 && lastModal.body.indexOf('<tr><td>1-1</td>') >= 0
  && lastModal.body.indexOf('<tr><td>2-4</td>') >= 0 && lastModal.body.indexOf('<tr><td>2-8</td>') >= 0 && lastModal.body.indexOf('3-1') < 0 && lastModal.body.indexOf('<td>2-1</td>') < 0 && lastModal.body.indexOf('平均完整性') < 0,
  'L4 功能点对照为纳管 1-1 ~ 1-8 共 8 项 + 健康档案 2-4 更新滞后预警、2-8 低质量预警 2 项，不列分组 3-x / 其他健康档案 2-x');

click('pg:reset');
ok(D.enrolls().length === 40 && D.archives().length === 36 && D.groups().length === 7 && D.missingEnrollList().length === 8,
  'L4 重置演示数据：恢复初始播种量（40 / 36 / 7，应纳未纳 8）');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0 && pc.innerHTML.indexOf('质控工作台') < 0,
  'L4 重置后回到纳管质控并清空筛选');

/* ==================== M. 结构约束 ==================== */
ok(Object.keys(Q.FP_MAP).length === 2 && Object.keys(Q.FP_MAP).reduce((s, k) => s + Q.FP_MAP[k].length, 0) === 10, 'M1 功能点对照只剩纳管 8 项 + 健康档案更新滞后预警 2-4 与低质量预警 2-8，分组 / 健康档案质控页面均已删除');
ok(Q.FP_MAP[Object.keys(Q.FP_MAP)[0]].every(r => /^\d-\d$/.test(r[0])), 'M1 功能点编号沿用需求原编号（x-y 形式）');
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hE2 = render('pg-stage|enroll');
ok(hE2.indexOf('data-qc="pg:enroll:auto"') < 0 && hE2.indexOf('data-qc="pg:archive:auto"') < 0 && hE2.indexOf('data-qc="pg:group:auto"') < 0,
  'M2 无「批量自动标记」按钮（严重缺陷已自动置状态，人工只确认或改派）');
Q.state.stage = 'archive';
const hOldArchPage = render('pg-stage|archive');
ok(hOldArchPage.indexOf('data-qc="pg:archive:auto"') < 0 && hOldArchPage.indexOf('data-qc="pg:archive:struct"') < 0 && hOldArchPage.indexOf('data-qc="pg:archive:export"') < 0,
  'M2 旧健康档案质控路由不再渲染任何档案专属操作按钮');
Q.state.stage = 'group';
const hGrpOld = render('pg-stage|group');
ok(hGrpOld.indexOf('data-qc="pg:group:auto"') < 0 && hGrpOld.indexOf('data-qc="pg:high:') < 0 && hGrpOld.indexOf('分组合规率') < 0
  && hGrpOld.indexOf('pg-gcards') < 0 && hGrpOld.indexOf('pgf-e-state') >= 0,
  'M2 旧分组质控路由回落纳管清单，不再渲染分组自动标记 / 高风险按钮 / 分组概览');
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const hHome2 = render(HOME);
ok(hHome2.indexOf('质控工作台') < 0 && hHome2.indexOf('待办队列') < 0 && hHome2.indexOf('pg-todo') < 0 && hHome2.indexOf('pg:home') < 0 && hHome2.indexOf('pg-tabs') < 0 && hHome2.indexOf('pg-tab') < 0
  && hHome2.indexOf('健康档案质控') < 0 && hHome2.indexOf('pg-stage|archive') < 0 && hHome2.indexOf('分组合规率') < 0
  && hHome2.indexOf('data-qc="pg:stage:group"') < 0 && hHome2.indexOf('data-qc="pg:stage:enroll"') < 0,
  'M3 模块入口为单一纳管质控清单：顶部无页签条（纳管质控 / 分组质控页签已删除），健康档案质控与旧工作台仍已删除');

/* ==================== N. 健康档案更新滞后（功能点 2-4）：顶部预警条/名单弹窗/提示/四步进度条已按业务要求删除，仅保留数据层判定 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll';
const nStale = D.staleArchiveList();
const nH = render('pg-stage|enroll');
noUndef(nH, 'N1 纳管质控页渲染（更新滞后预警条已删除）无 undefined/NaN');
ok(nStale.length === 7 && nStale.every(a => D.dayDiff(a.updatedAt, D.today()) > 30), 'N1 数据层 staleArchiveList 仍返回 7 份超 30 天档案（供链条/判定使用）');
ok(nH.indexOf('档案更新滞后预警') < 0 && nH.indexOf('查看滞后档案名单') < 0 && nH.indexOf('pg:stale:list') < 0
  && nH.indexOf(String(D.ARCHIVE_STALE_DAYS) + '</b> 天未更新') < 0 && nH.indexOf('补充最近一次随访、治疗与复查信息') < 0
  && nH.indexOf('pg-warn') < 0,
  'N1 纳管质控页顶部不再显示档案更新滞后预警条（阈值 / 份数 / 名单入口 / 补充提示全部删除）');
/* 抽屉：不再显示滞后提示（滞后 / 未滞后都不出现提示块） */
const nStaleEnr = D.enrolls().find(e => { const a = D.archiveOf(e.patientId); return a && D.dayDiff(a.updatedAt, D.today()) > D.ARCHIVE_STALE_DAYS; });
const nFreshEnr = D.enrolls().find(e => { const a = D.archiveOf(e.patientId); return a && D.dayDiff(a.updatedAt, D.today()) <= D.ARCHIVE_STALE_DAYS; });
const nStaleDrawer = Q.drawerHtml(nStaleEnr.id), nFreshDrawer = Q.drawerHtml(nFreshEnr.id);
noUndef(nStaleDrawer, 'N2 抽屉渲染（滞后提示已删除）无 undefined/NaN');
ok(nStaleDrawer.indexOf('pgd-stale-tip') < 0 && nStaleDrawer.indexOf('pgd-lq-tip') < 0 && nStaleDrawer.indexOf('档案更新滞后') < 0
  && nStaleDrawer.indexOf('补充最近一次随访、治疗与复查信息') < 0 && nFreshDrawer.indexOf('pgd-stale-tip') < 0
  && !/<(form|textarea|input|select)\b/.test(nStaleDrawer),
  'N2 处理抽屉不再显示档案更新滞后提示块（滞后记录与正常记录一致，抽屉结构不受影响）');
/* 记录详情：滞后相关提示全部已删（四步进度条删除后不再展示未更新天数） */
const nStaleDetail = render('pg-case|enroll|' + nStaleEnr.id), nFreshDetail = render('pg-case|enroll|' + nFreshEnr.id);
noUndef(nStaleDetail, 'N3 滞后纳管记录详情（顶部提示已删除）无 undefined/NaN');
ok(nStaleDetail.indexOf('档案更新滞后预警') < 0 && nStaleDetail.indexOf('pg-err') < 0 && nStaleDetail.indexOf('补充最近一次随访、治疗与复查信息') < 0
  && nStaleDetail.indexOf('天未更新') < 0 && nStaleDetail.indexOf('未更新') < 0 && nFreshDetail.indexOf('天未更新') < 0,
  'N3 纳管记录详情不再显示档案更新滞后预警条与未更新天数提示');
/* 名单弹窗已删：旧动作不再响应 */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; lastModal = null;
click('pg:stale:list');
ok(lastModal === null, 'N4 档案更新滞后名单弹窗已删除：旧入口 pg:stale:list 不再打开弹窗');
ok(lastModal === null && nH.indexOf('pg:stale:view:') < 0 && nH.indexOf('pg:archive:') < 0 && nH.indexOf('pg:detail:archive:') < 0,
  'N4 页面不再渲染名单弹窗与旧档案页入口');
/* 边界：恰 30 天不算滞后，31 天才算；阈值用 D.ARCHIVE_STALE_DAYS（数据层判定不变） */
const nA = nStale[0], nKeep = nA.updatedAt;
nA.updatedAt = D.addDays(D.today(), -(D.ARCHIVE_STALE_DAYS));
ok(D.dayDiff(nA.updatedAt, D.today()) === D.ARCHIVE_STALE_DAYS && D.staleArchiveList().length === 6 && !D.checkArchive(nA).issues.some(x => x.code === '更新滞后'),
  'N5 边界：恰好 30 天不算更新滞后（移出名单，不生成判定）');
nA.updatedAt = D.addDays(D.today(), -(D.ARCHIVE_STALE_DAYS + 1));
ok(D.staleArchiveList().length === 7 && D.checkArchive(nA).issues.some(x => x.code === '更新滞后'), 'N5 边界：31 天判更新滞后并重新进入名单');
nA.updatedAt = nKeep;
ok(D.staleArchiveList().length === 7, 'N5 还原档案更新时间后名单恢复 7 份');
/* 旧档案页已下线：不恢复档案质控入口 */
Q.state.stage = 'archive';
const nArchOld = render('pg-stage|archive');
ok(nArchOld.indexOf('pg:detail:archive:') < 0 && nArchOld.indexOf('pg:archive:stale') < 0 && nArchOld.indexOf('档案分类') < 0 && nArchOld.indexOf('诊疗档案') < 0
  && nArchOld.indexOf('pg-tabs') < 0,
  'N6 旧档案质控路由仍回落纳管质控（单一清单无页签条），不恢复档案质控页面');
Q.state.view = 'stage'; Q.state.stage = 'enroll';

/* ==================== O. 健康档案低质量（功能点 2-8）：顶部预警条/名单弹窗/抽屉与详情提示/四步进度条已删，仅保留数据层判定与抽屉顶部只读展示 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.page.enroll = 1;
Q.state.filter.enroll = { state: '', group: '', late: '', kw: '' };
const oLow = D.lowQualityArchiveList();
ok(typeof D.lowQualityArchiveList === 'function' && oLow.length === 3 && oLow.every(a => a.state === '低质量'),
  'O1 数据层 lowQualityArchiveList 仍返回 3 份已标记低质量的档案（数据层判定保留）');
ok(oLow.every(a => !a.notifyDept && a.notifiedAt), 'O1 每份低质量档案数据仍带通知时间（不保留科室字段）');
const oH = render('pg-stage|enroll');
noUndef(oH, 'O1 纳管质控页渲染（低质量预警条已删除）无 undefined/NaN');
ok(oH.indexOf('档案低质量预警') < 0 && oH.indexOf('pg:lq:list') < 0 && oH.indexOf('查看低质量名单') < 0
  && oH.indexOf('pg-low') < 0 && oH.indexOf('已通知') < 0 && oH.indexOf('pg-err') < 0,
  'O1 纳管质控页顶部不再显示档案低质量预警条（份数 / 名单入口全部删除）');
ok(oH.indexOf('pg:low:') < 0 && oH.indexOf('pg:lq:view:') < 0, 'O1 不复活旧档案质控入口 pg:low: 或已删名单的下钻动作');
/* 抽屉：低质量提示块已删；正常抽屉结构不变 */
const oLowEnr = D.enrolls().find(e => { const a = D.archiveOf(e.patientId); return a && a.state === '低质量'; });
const oLowArc = D.archiveOf(oLowEnr.patientId);
const oLowDrawer = Q.drawerHtml(oLowEnr.id), oNormalDrawer = Q.drawerHtml(scr0.id);
noUndef(oLowDrawer, 'O2 抽屉渲染（低质量提示已删除）无 undefined/NaN');
ok(oLowDrawer.indexOf('pgd-lq-tip') < 0 && oLowDrawer.indexOf('pgd-stale-tip') < 0 && oLowDrawer.indexOf('pgd-archive-lq') >= 0
  && oLowDrawer.indexOf('科室') < 0 && oLowDrawer.indexOf(oLowArc.notifiedAt) >= 0
  && D.checkArchive(oLowArc).issues.filter(x => x.level === '严重').every(x => oLowDrawer.indexOf(x.reason) >= 0 && oLowDrawer.indexOf(x.suggest) >= 0)
  && oNormalDrawer.indexOf('pgd-archive-lq') < 0 && oNormalDrawer.indexOf('低质量') < 0,
  'O2 高处理抽屉顶部只读展示「低质量」判定：严重问题 / 整改建议 / 通知时间，不出现科室；正常档案抽屉不出现');
const oLowQcIssues = D.checkBasis(oLowEnr).issues.concat(D.checkTimeliness(oLowEnr).issues);
const oExpectSecs = ['<h3 class="pgd-sec">患者信息</h3>'].concat(oLowQcIssues.length ? ['<h3 class="pgd-sec">质控问题项（' + oLowQcIssues.length + '）</h3>'] : []).concat(['<h3 class="pgd-sec">筛查项目 / 指标</h3>']);
ok((oLowDrawer.match(/<button\b/g) || []).length === 2 && (oLowDrawer.match(/<table\b/g) || []).length === 2
  && JSON.stringify(oLowDrawer.match(/<h3 class="pgd-sec">[^<]*<\/h3>/g) || []) === JSON.stringify(oExpectSecs)
  && !/<(form|textarea|input|select)\b/.test(oLowDrawer),
  'O2 低质量提示删除后抽屉结构不变（仍 2 表 2 按钮、无表单、区块顺序不变）');
/* 详情页：01 板块恢复「健康档案质控」，低质量档案展示低质量提示 */
const oLowDetail = render('pg-case|enroll|' + oLowEnr.id), oNormalDetail = render('pg-case|enroll|' + scr0.id);
noUndef(oLowDetail, 'O3 低质量档案记录详情（健康档案质控）无 undefined/NaN');
ok(oLowDetail.indexOf('健康档案质控') >= 0 && oLowDetail.indexOf('结构完整性') >= 0
  && oLowDetail.indexOf('低质量档案') >= 0 && oLowDetail.indexOf('已通知') >= 0
  && oLowDetail.indexOf('结构校验明细') < 0 && oLowDetail.indexOf('pg-steps') < 0
  && oNormalDetail.indexOf('低质量档案') < 0 && oNormalDetail.indexOf('结构完整性') >= 0,
  'O3 纳管记录详情「健康档案质控」展示结构完整性校验摘要（无逐字段明细）；低质量档案展示低质量提示与通知信息，正常档案不显示低质量提示');
const oArchBar = (oNormalDetail.match(/<div class="pg-archbar">[\s\S]*?<\/div>/) || [''])[0];
ok(oArchBar.indexOf('结构完整性') >= 0 && oArchBar.indexOf('来源一致性') >= 0 && oArchBar.indexOf('更新时效') >= 0
  && oArchBar.indexOf('档案状态') >= 0 && oArchBar.indexOf('pg-enr-checks') < 0 && oArchBar.indexOf('档案编号') < 0
  && oArchBar.indexOf('数据来源') < 0 && oArchBar.indexOf('数据格式') < 0
  && oArchBar.indexOf('放化疗方案') < 0 && oArchBar.indexOf('选填未填') < 0 && oArchBar.indexOf('已填 ') < 0
  && oArchBar.indexOf('与报告卡患者诊疗档案一致') < 0,
  'O3 三项档案校验摘要与档案状态已整合进顶部档案信息栏，不再单独成条，且不含已删除的档案编号 / 数据来源 / 数据格式');
ok(['姓名', '性别', '年龄', '身份证号', '手机号'].every(l => oNormalDetail.indexOf(l + '<span class="pg-req" title="必填">*</span>') >= 0),
  'O3 基本信息 5 个必填字段标签后均显示红色星号');
const oDxEnr = D.enrolls().find(e => e.group === '确诊人群纳管');
ok(render('pg-case|enroll|' + oDxEnr.id).indexOf('必填项：姓名、性别、年龄、身份证号、肿瘤类型、临床分期、联系电话') >= 0,
  'O3 诊疗档案「结构完整性」悬停提示列出必填项清单');
const oRectEnr = D.enrolls().find(e => e.state === '需整改');
const oRectDetail = oRectEnr ? render('pg-case|enroll|' + oRectEnr.id) : '';
ok(!!oRectEnr && oRectDetail.indexOf('整改指派') < 0 && oRectDetail.indexOf('pg-enr-owner') < 0 && oRectDetail.indexOf('需整改') >= 0,
  'O3 板块 02 已删除「整改指派」提示条，需整改状态仍正常展示');
/* 名单弹窗已删：旧动作不再响应 */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; lastModal = null;
click('pg:lq:list');
ok(lastModal === null, 'O4 档案低质量名单弹窗已删除：旧入口 pg:lq:list 不再打开弹窗');
ok(lastModal === null && oH.indexOf('pg:lq:view:') < 0 && oH.indexOf('pg:archive:') < 0 && oH.indexOf('pg:detail:archive:') < 0,
  'O4 页面不再渲染低质量名单弹窗与旧档案页入口');
/* 旧下钻动作不再响应：不切页、不改状态 */
const oViewBefore = Q.state.view, oDetailBefore = Q.state.detail;
click('pg:lq:view:' + oLowEnr.id);
ok(Q.state.view === oViewBefore && Q.state.detail === oDetailBefore,
  'O5 已删名单弹窗的下钻动作不再改变当前页面（pg:lq:view: 无响应）');
click('pg:lq:view:NOT-EXIST');
ok(Q.state.view === oViewBefore && Q.state.detail === oDetailBefore, 'O5 已删名单的无效 ID 下钻同样无响应');
ok(D.archives().filter(a => a.state === '低质量').length === 3, 'O5 只读查看与下钻逻辑删除后不修改任何档案状态');
/* 边界：非低质量档案（已通过）不在数据层低质量名单内 */
const oPassedArc = D.archiveOf(scr0.patientId);
ok(!!oPassedArc && oPassedArc.state !== '低质量' && !oLow.some(a => a.id === oPassedArc.id),
  'O6 边界：已通过 / 非低质量的档案不进入 lowQualityArchiveList');
ok(oLow.every(a => a.state === '低质量' && D.checkArchive(a).issues.some(x => x.level === '严重')),
  'O6 低质量名单仅包含存在严重问题的档案（数据层判定未受影响）');

/* ==================== P. 分组质控页（高风险分组 / 确诊分组）已按业务要求整页删除；仅保留数据层口径 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.page.enroll = 1;
const pGroups = D.careGroupList();
const pHr = pGroups[0], pDx = pGroups[1];
const pHrPids = D.patients().filter(p => D.careGroupOf(p) === '高风险分组').map(p => p.id);
const pDxPids = D.patients().filter(p => D.careGroupOf(p) === '确诊分组').map(p => p.id);
ok(pHr.name === '高风险分组' && pHr.line === '筛查' && pDx.name === '确诊分组' && pDx.line === '确诊',
  'P1 分组定义保留：高风险分组 = 筛查高风险（line=筛查）；确诊分组 = 确诊患者（line=确诊）');
ok(pHrPids.length === 22 && pDxPids.length === 26 && pDxPids.every(id => D.patientOf(id).line === '确诊') && pHrPids.every(id => D.patientOf(id).line === '筛查'),
  'P1 分组成员来自患者主数据：高风险分组 22 人（筛查）/ 确诊分组 26 人（确诊），按发现路径唯一归属');
ok(D.careGroupOf('P1001') === '确诊分组' && D.careGroupOf('P1027') === '高风险分组' && D.careGroupOf('NOT-EXIST') === '',
  'P1 careGroupOf：确诊患者→确诊分组，筛查高风险→高风险分组，不存在→空');
ok(pHr.stats.total === 22 && pDx.stats.total === 26 && pHr.stats.enrolled === 18 && pDx.stats.enrolled === 22
  && pHr.stats.missing === 4 && pDx.stats.missing === 4,
  'P1 分组统计保留：高风险分组已纳管 18 / 应纳未纳 4；确诊分组已纳管 22 / 应纳未纳 4');
Q.state.stage = 'group';
const pH = render('pg-stage|group');
noUndef(pH, 'P2 旧分组质控路由回落渲染无 undefined/NaN');
ok(pH.indexOf('pg-tabs') < 0 && pH.indexOf('pg-tab') < 0 && pH.indexOf('data-qc="pg:stage:enroll"') < 0 && pH.indexOf('data-qc="pg:stage:group"') < 0,
  'P2 顶部页签条已删除：分组质控路由下不再出现 纳管质控 / 分组质控 页签');
ok(pH.indexOf('pg-gcards') < 0 && pH.indexOf('pg-gcard') < 0 && pH.indexOf('data-care-group=') < 0 && pH.indexOf('确诊来源') < 0 && pH.indexOf('pg:ggrp:') < 0,
  'P2 两张分组概览卡（高风险分组 / 确诊分组）已随分组质控页删除');
ok(pH.indexOf('pg:ggrp:') < 0 && pH.indexOf('pg:detail:group:') < 0 && pH.indexOf('pg:high:') < 0
  && pH.indexOf('pg:group:auto') < 0 && pH.indexOf('pg:group:conflict') < 0 && pH.indexOf('pg:group:export') < 0,
  'P2 分组概览卡「查看成员 / 分组详情」与旧分组质控按钮均不存在');
ok(pH.indexOf('pgf-g-kind') < 0 && pH.indexOf('pgf-g-state') < 0 && pH.indexOf('pg:filter:apply:group') < 0 && pH.indexOf('pg:filter:reset:group') < 0
  && pH.indexOf('分组成员') < 0,
  'P2 分组质控成员清单及其筛选条已删除（不再渲染 所属分组 / 质控状态 / 关键词）');
ok(pH.indexOf('pgf-e-state') >= 0 && pH.indexOf('pg:enroll:sync') < 0 && pH.indexOf('pg:detail:enroll:') >= 0,
  'P2 旧分组质控路由回落渲染的是单一纳管质控清单（含纳管筛选条与纳管记录下钻）');
const pEnroll = render('pg-stage|enroll');
ok(pEnroll.indexOf('pgf-e-state') >= 0 && pEnroll.indexOf('pg-gcards') < 0 && pEnroll.indexOf('pg-tabs') < 0,
  'P2 纳管质控清单为默认且唯一入口（无分组概览、无页签条）');
Q.state.stage = 'enroll';

click('pg:ggrp:CG-HR');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll', 'P3 已删分组概览的「查看成员」动作无响应（不切到分组质控）');
Q.state.filter.group = { kind: '', state: '', kw: '' };

Q.state.view = 'stage'; Q.state.stage = 'enroll';
click('pg:detail:group:CG-DX');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll', 'P3 已删分组概览的「分组详情」动作无响应，停留在纳管质控');
window.renderPage('pg-case|group|CG-DX');
const pDetail = pc.innerHTML;
noUndef(pDetail, 'P3 分组详情路由下线提示无 undefined/NaN');
ok(pDetail.indexOf('pgf-e-state') >= 0 && pDetail.indexOf('分组成员') < 0
  && pDetail.indexOf('分组规则') < 0 && pDetail.indexOf('管理策略') < 0 && pDetail.indexOf('纳入规则') < 0,
  'P3 分组详情页已删除：分组详情地址回到纳管质控清单，不再渲染分组信息 / 成员清单');
window.renderPage('pg-case|group|CG-HR'); const grpH = pc.innerHTML;
window.renderPage('pg-case|group|G101'); const grpOldH = pc.innerHTML;
window.renderPage('pg-case|group|NOT-EXIST'); const grpNoneH = pc.innerHTML;
ok(grpH.indexOf('pgf-e-state') >= 0 && grpOldH.indexOf('pgf-e-state') >= 0 && grpNoneH.indexOf('pgf-e-state') >= 0,
  'P3 CG-HR / G101 / 不存在的分组 ID 均回到纳管质控清单');
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.page.enroll = 1;
const pg2Before = Q.state.page.enroll;
click('pgg:page:2');
ok(Q.state.page.enroll === pg2Before, 'P3 已删分组分页动作 pgg:page:N 无响应，不改变纳管分页');
click('pg:filter:apply:group');
click('pg:filter:reset:group');
ok(Q.state.filter.group.kind === '' && Q.state.filter.group.state === '' && Q.state.filter.group.kw === '' && Q.state.page.enroll === pg2Before,
  'P3 已删分组筛选的「应用 / 重置」动作无响应，不新增/改写分组筛选状态');
Q.state.view = 'record'; Q.state.detail = { kind: 'group', id: 'CG-HR' };
window.renderPage('pg-case|group|CG-HR');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0
  && pc.innerHTML.indexOf('pg-gcards') < 0 && pc.innerHTML.indexOf('分组成员') < 0,
  'P3 renderPage 对新分组详情路由 CG-HR 回落纳管质控清单（不再接管为分组详情页）');
window.renderPage('pg-case|group|CG-HR');
ok(window.PGQ && pc.innerHTML.indexOf('分组质控页面已下线') < 0 && pc.innerHTML.indexOf('页签') < 0,
  'P3 分组详情页不再有任何入口或页签残余');
window.renderPage('pg-case|group|G101');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && pc.innerHTML.indexOf('pgf-e-state') >= 0,
  'P3 renderPage 对旧分组G101仍回落纳管质控');
click('pg:reset');
ok(Q.state.view === 'stage' && Q.state.stage === 'enroll' && Q.state.filter.enroll && Q.state.filter.enroll.state === ''
  && Q.state.filter.enroll.kw === '' && Q.state.filter.enroll.group === ''
  && D.careGroupList().length === 2 && D.careGroupList()[0].stats.total === 22,
  'P3 重置后回到纳管质控：纳管筛选被重置，分组数据层仍保持两份口径');
click('pg:fp');
ok(Object.keys(Q.FP_MAP).length === 2, 'P3 功能点对照仍保持纳管 8 项 + 健康档案 2 项（不因删页变化）');

/* ==================== Q. 纳管清单「档案质量」筛选 + 处理抽屉低质量只读提示（功能点 2-8 落地到筛选与处理抽屉） ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.page.enroll = 1;
Q.state.filter.enroll = { state: '', group: '', late: '', lq: '', kw: '' };
const qH = render('pg-stage|enroll');
noUndef(qH, 'Q1 纳管清单筛选与列表渲染无 undefined/NaN');
ok(enrollCol('档案质量') < 0 && qH.indexOf('<th>档案质量</th>') < 0,
  'Q1 纳管清单已删除「档案质量」列');
ok(qH.indexOf('pgf-e-lq') >= 0 && qH.indexOf('>档案质量</label>') >= 0
  && qH.indexOf('<option value="高">高</option>') >= 0 && qH.indexOf('<option value="中">中</option>') >= 0 && qH.indexOf('<option value="低">低</option>') >= 0,
  'Q1 筛选条「档案质量」下拉为高 / 中 / 低三档');
const qLq = D.enrolls().filter(e => { const a = D.archiveOf(e.patientId); return a && a.state === '低质量'; });
Q.state.filter.enroll = { state: '', group: '', late: '', lq: '低', kw: '' };
const qLqH = render('pg-stage|enroll');
noUndef(qLqH, 'Q2 档案质量=低筛选渲染无 undefined/NaN');
ok(qLq.length === 3 && qLqH.indexOf('共 3 条') >= 0
  && qLq.every(e => enrollTd(qLqH, e.id).length === enrollThText.length),
  'Q2 筛选「低」只列出 3 条低质量档案记录');
const qGradeOf = e => {
  const a = D.archiveOf(e.patientId);
  if (!a) return null;
  if (a.state === '低质量') return '低';
  const r = D.checkArchive(a), score = (r && r.score != null) ? r.score : (a.completeness != null ? Number(a.completeness) : null);
  if (score == null || isNaN(score)) return a.state === '已通过' ? '高' : '中';
  return score >= 90 ? '高' : (score >= 80 ? '中' : '低');
};
const qMidExpected = D.enrolls().filter(e => qGradeOf(e) === '中');
Q.state.filter.enroll = { state: '', group: '', late: '', lq: '中', kw: '' };
const qOtherH = render('pg-stage|enroll');
ok(qOtherH.indexOf('共 ' + qMidExpected.length + ' 条') >= 0,
  'Q3 筛选「中」条数与数据层中档档案记录一致');
const qOtherRows = D.enrolls().filter(e => { const t = enrollTd(qOtherH, e.id); return t.length === enrollThText.length; });
ok(qOtherRows.length === Math.min(10, qMidExpected.length) && qOtherRows.every(e => qGradeOf(e) === '中'),
  'Q3 筛选「中」的结果只包含中档档案记录');
Q.state.filter.enroll = { state: '', group: '', late: '', lq: '', kw: '' };
Q.state.page.enroll = 1;
const qResetH = render('pg-stage|enroll');
ok(qResetH.indexOf('共 40 条') >= 0, 'Q4 清空档案质量筛选后恢复全部 40 条纳管记录');
const qNoArc = D.enrolls().find(e => !D.archiveOf(e.patientId));
ok(!!qNoArc && qResetH.indexOf('未建档') < 0, 'Q4 列表已不再展示「未建档」占位');
/* 抽屉：低质量档案在患者信息之前只读展示质量块；正常 / 无档案不出现 */
const qLqDrawer = Q.drawerHtml(oLowEnr.id), qNormDrawer = Q.drawerHtml(scr0.id), qNoArcDrawer = Q.drawerHtml(qNoArc.id);
noUndef(qLqDrawer, 'Q5 低质量抽屉渲染无 undefined/NaN');
ok(qLqDrawer.indexOf('pgd-archive-lq') >= 0 && qLqDrawer.indexOf('<h3 class="pgd-sec">患者信息</h3>') > qLqDrawer.indexOf('pgd-archive-lq')
  && qLqDrawer.indexOf('档案低质量') >= 0 && qLqDrawer.indexOf('严重缺失或数据错误') >= 0,
  'Q5 处理抽屉顶部（患者信息之前）只读展示「档案低质量」判定块');
ok(qLqDrawer.indexOf(oLowArc.notifiedAt) >= 0 && qLqDrawer.indexOf('通知时间') >= 0 && qLqDrawer.indexOf('科室') < 0,
  'Q5 低质量块展示通知时间（取档案真实字段），不出现科室');
ok(D.checkArchive(oLowArc).issues.filter(x => x.level === '严重').every(x => qLqDrawer.indexOf(x.reason) >= 0 && qLqDrawer.indexOf(x.suggest) >= 0)
  && D.checkArchive(oLowArc).issues.filter(x => x.level === '严重').every(x => (qLqDrawer.match(/<li>/g) || []).length >= 1),
  'Q5 低质量块逐条列出严重问题（判定说明 + 整改建议），不含仅警告级问题');
ok(qLqDrawer.indexOf('pgd-archive-lq') >= 0 && qLqDrawer.indexOf('<h3 class="pgd-sec">') >= 0
  && (qLqDrawer.match(/<h3 class="pgd-sec">[^<]*<\/h3>/g) || []).every(x => x.indexOf('档案质量') < 0),
  'Q5 低质量块用独立样式 div，不新增 h3.pgd-sec 区块，不改变抽屉原有结构');
ok(qNormDrawer.indexOf('pgd-archive-lq') < 0 && qNormDrawer.indexOf('低质量') < 0 && qNoArcDrawer.indexOf('pgd-archive-lq') < 0 && qNoArcDrawer.indexOf('低质量') < 0,
  'Q5 正常档案与无档案记录的处理抽屉不显示低质量块');
ok((qLqDrawer.match(/<table\b/g) || []).length === 2 && (qLqDrawer.match(/<button\b/g) || []).length === 2 && !/<(form|textarea|input|select)\b/.test(qLqDrawer),
  'Q5 低质量块纯只读：仍 2 表 2 按钮，无表单 / 输入框');
/* 低质量块内容与数据联动：通知时间变化后同步变化 */
const qArcLive = D.archiveOf(oLowEnr.patientId);
const qOrigAt = qArcLive.notifiedAt;
qArcLive.notifiedAt = '2026-12-21 08:30';
const qChgDrawer = Q.drawerHtml(oLowEnr.id);
ok(qChgDrawer.indexOf('2026-12-21 08:30') >= 0 && qChgDrawer.indexOf(qOrigAt) < 0 && qChgDrawer.indexOf('科室') < 0,
  'Q6 低质量块实时读取档案通知时间，数据变化后抽屉同步变化');
qArcLive.notifiedAt = qOrigAt;
ok(Q.drawerHtml(oLowEnr.id).indexOf(qOrigAt) >= 0 && Q.drawerHtml(oLowEnr.id).indexOf('科室') < 0, 'Q6 还原档案通知时间后抽屉恢复原值');
/* 列表列与抽屉都只读：不修改档案状态、不触发旧动作 */
ok(D.archives().filter(a => a.state === '低质量').length === 3, 'Q7 渲染列表列与抽屉后档案状态仍为 3 份低质量（只读展示）');
Q.state.filter.enroll = { state: '', group: '', late: '', lq: '', kw: '' }; Q.state.page.enroll = 1;
/* ==================== R. 严重缺失/数据错误自动标记低质量并记录通知时间（系统自动，非渲染只读） ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.filter.enroll = { state: '', group: '', late: '', lq: '', kw: '' }; Q.state.page.enroll = 1;
const rTarget = D.archives().find(a => a.state === '待质控');
const rEnr = D.enrolls().find(e => e.patientId === rTarget.patientId);
delete rTarget.data.contact.phone; delete rTarget.data.basic.idNo;
const rLowBefore = D.lowQualityArchiveList().length;
const rStat = D.runArchiveChecks();
const rAfter = D.findArchive(rTarget.id);
ok(rAfter.state === '低质量' && rStat.autoLow >= 1, 'R1 档案出现严重缺失（必填项缺失）后自动标记为「低质量」');
ok(!rAfter.notifyDept && !rEnr.manageDept, 'R1 档案与纳管记录均不保留科室字段');
ok(!!rAfter.notifiedAt && (rAfter.logs || []).some(l => /自动标记低质量/.test(l.action) && l.action.indexOf('通知') < 0), 'R1 写入通知时间日志（不写科室）');
ok(rAfter.notifyDept === undefined && rEnr.manageDept === undefined, 'R2 自动标记后档案与纳管记录均无科室字段');
const rLowCount = D.lowQualityArchiveList().length, rLogs = (rAfter.logs || []).length;
D.runArchiveChecks();
ok(D.lowQualityArchiveList().length === rLowCount && (D.findArchive(rTarget.id).logs || []).length === rLogs, 'R2 重复校验幂等：低质量份数与日志不重复累加');
ok(D.archives().filter(a => a.state === '低质量').every(a => { const e = D.enrolls().find(x => x.patientId === a.patientId); return !a.notifyDept && !!a.notifiedAt && (!e || !e.manageDept); }), 'R2 全部低质量档案只记录通知时间，不保留科室字段');
/* ==================== S. 处理抽屉的患者信息表新增「干预策略」行 ==================== */
Q.state.view = 'stage'; Q.state.stage = 'enroll'; Q.state.filter.enroll = { state: '', group: '', late: '', lq: '', kw: '' }; Q.state.page.enroll = 1;
const sWithGrp = D.enrolls().find(e => D.groupsOf(e.patientId).some(g => g.strategy));
const sNoGrp = D.enrolls().find(e => !D.groupsOf(e.patientId).length);
const sHtml = Q.drawerHtml(sWithGrp.id), sNoGrpHtml = sNoGrp ? Q.drawerHtml(sNoGrp.id) : '';
noUndef(sHtml, 'S1 新增「干预策略」后抽屉渲染无 undefined/NaN');
const sEnrollNoGrp = D.enrolls().find(e => !D.groupsOf(e.patientId).length);
const sExpStrategy = D.groupsOf(sWithGrp.patientId).map(g => g.strategy).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('；');
ok((sHtml.match(/<tr><th scope="row">干预策略<\/th>/g) || []).length === 1
  && sHtml.indexOf('<tr><th scope="row">干预策略</th><td colspan="3">' + D.esc(sExpStrategy) + '</td></tr>') >= 0
  && (sEnrollNoGrp ? Q.drawerHtml(sEnrollNoGrp.id).indexOf('<tr><th scope="row">干预策略</th><td colspan="3">' + D.esc(sEnrollNoGrp.plan) + '</td></tr>') >= 0 : true),
  'S1 患者信息表新增「干预策略」行：已入组取分组策略，未入组展示纳管管理方案');
ok(sHtml.indexOf('<tr><th scope="row">干预策略</th>') > sHtml.indexOf('<tr><th scope="row">更新时间</th>'),
  'S1 「干预策略」行位于「更新时间」之后、患者信息表内');
ok(sWithGrp && D.groupsOf(sWithGrp.patientId).filter(g => g.strategy).every(g => sHtml.indexOf(D.esc(g.strategy)) >= 0),
  'S2 已入组的患者，干预策略取所在分组的 g.strategy 并完整展示');
ok((sHtml.match(/<table\b/g) || []).length === 2 && !/<h3 class="pgd-sec">干预策略<\/h3>/.test(sHtml),
  'S2 干预策略作为患者信息表内的行，不新增区块 / 表格（抽屉仍 2 张表）');
if (sNoGrp) ok(sNoGrpHtml.indexOf('<tr><th scope="row">干预策略</th><td colspan="3">' + (sNoGrp.plan || '—') + '</td></tr>') >= 0,
  'S3 未入组患者：干预策略回退为纳管记录的管理方案（或 —）');
const sGrpTarget = D.groupsOf(sWithGrp.patientId).find(g => g.strategy);
const sOrigin = sGrpTarget.strategy;
sGrpTarget.strategy = '测试策略：每 2 周复查';
ok(Q.drawerHtml(sWithGrp.id).indexOf('测试策略：每 2 周复查') >= 0 && Q.drawerHtml(sWithGrp.id).indexOf(sOrigin) < 0,
  'S3 分组策略变化后抽屉「干预策略」实时联动');
sGrpTarget.strategy = sOrigin;
ok(Q.drawerHtml(sWithGrp.id).indexOf(sOrigin) >= 0, 'S3 还原策略后抽屉恢复原值');
const sPlanTarget = D.enrolls().find(e => !D.groupsOf(e.patientId).length);
const sPlanOrigin = sPlanTarget.plan;
sPlanTarget.plan = '测试方案：纳入随访';
ok(Q.drawerHtml(sPlanTarget.id).indexOf('测试方案：纳入随访') >= 0, 'S3 未入组患者的纳管管理方案变化后抽屉同步变化');
sPlanTarget.plan = sPlanOrigin;

/* ==================== F. 与筛查中心高风险管理联动 ==================== */
window.XC2 = {
  db: { records: [
    { name: '联动甲', gender: '男', age: 55, idCard: '360102197001010011', phone: '13800000001', assessmentNo: 'QSYNC01',
      assessmentTime: '2026-12-20 09:00', assessmentOrg: '南昌市第一医院', cancerType: '肺癌', assessmentResult: '高危',
      screeningTime: '', screeningOrg: '', lungResult: '', colonoscopyResult: '', colorectalPathology: '' },
    { name: '联动乙', gender: '女', age: 60, idCard: '360102196601010022', phone: '13800000002', assessmentNo: 'QSYNC02',
      assessmentTime: '2026-12-20 10:00', assessmentOrg: '南昌市第二医院', cancerType: '结直肠癌', assessmentResult: '非高危',
      screeningTime: '2026-12-21 08:00', screeningOrg: '南昌市第二医院', lungResult: '', colonoscopyResult: '息肉/疑似癌', colorectalPathology: '腺瘤性息肉' },
    { name: '不入池', gender: '女', age: 44, idCard: '360102198201010033', phone: '13800000003', assessmentNo: 'QSYNC03',
      assessmentTime: '2026-12-20 11:00', assessmentOrg: '南昌市第二医院', cancerType: '肺癌', assessmentResult: '非高危',
      screeningTime: '', screeningOrg: '', lungResult: '', colonoscopyResult: '', colorectalPathology: '' }
  ] },
  SCREENING_HIGH_RISK: { lungResult: ['阳性结节'], colonoscopyResult: ['息肉/疑似癌'], colorectalPathology: [] },
  isScreeningHighRisk: r => r.colonoscopyResult === '息肉/疑似癌'
};
const syncBefore = D.enrolls().length;
const syncR1 = D.syncFromScreeningCenter();
const syncNew = D.enrolls().slice(syncBefore);
ok(syncR1.added === 2 && syncNew.length === 2, '联动：高风险管理池（问卷评估高危 / 筛查结果高风险）自动同步进纳管池，非高危不入池');
ok(syncNew.some(e => e.basis === '问卷评估' && e.group === '高危人群纳管')
  && syncNew.some(e => e.basis === '筛查高风险' && e.group === '高危人群纳管')
  && syncNew.every(e => e.source === '筛查中心' && e.logs.some(l => l.action === '从筛查中心高风险管理同步纳管')),
  '联动：纳管依据按高危依据取「问卷评估」或「筛查高风险」，来源筛查中心并留同步日志');
const syncR2 = D.syncFromScreeningCenter();
ok(syncR2.added === 0 && D.enrolls().length === syncBefore + 2, '联动幂等：重复同步不重复建纳管记录');
/* 筛查中心转诊状态=已确诊：只能进确诊分组，不得进入高风险分组 */
const syncPat = D.patientOf(syncNew[0].patientId), syncPat2 = D.patientOf(syncNew[1].patientId);
localStorage.setItem('xc2-referral-v2', JSON.stringify({ tracks: [{ assessmentNo: 'QSYNC01', status: '已确诊' }] }));
const cgAfter = D.careGroupList();
const hrAfter = cgAfter.filter(g => g.name === '高风险分组')[0], dxAfter = cgAfter.filter(g => g.name === '确诊分组')[0];
ok(D.careGroupOf(syncPat) === '确诊分组' && D.riskGroupOf(syncPat) === '确诊组'
  && D.careGroupOf(syncPat2) === '高风险分组',
  '联动：筛查中心转诊状态为已确诊的患者归确诊分组，未确诊的筛查高风险患者仍归高风险分组');
ok(dxAfter.memberIds.indexOf(syncPat.id) >= 0 && hrAfter.memberIds.indexOf(syncPat.id) < 0
  && hrAfter.memberIds.indexOf(syncPat2.id) >= 0,
  '联动：高风险分组与确诊分组互斥，已确诊患者不进入高风险分组');
const syncPatDetail = render('pg-case|enroll|' + syncNew[0].id);
ok(syncPatDetail.indexOf('badge-info">确诊组') >= 0 && syncPatDetail.indexOf('badge-danger">高风险组') < 0,
  '联动：已确诊患者的详情板块 03 分组判定只显示确诊组');
localStorage.removeItem('xc2-referral-v2');
delete window.XC2;

console.log('\n' + (fail ? 'FAILED ' : 'ALL PASS ') + pass + '/' + (pass + fail));
process.exit(fail ? 1 : 0);
