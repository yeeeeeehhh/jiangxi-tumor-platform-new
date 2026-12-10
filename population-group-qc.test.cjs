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

/* ==================== F. 页面渲染 ==================== */
const HOME = 'pg-workbench';
Q.state.tab = '高危人群纳管主记录';
const hEnroll = Q.renderPageId(HOME);
noUndef(hEnroll, '页签①纳管工作台渲染无 undefined/NaN');
ok(hEnroll.indexOf('纳管记录总数') >= 0 && hEnroll.indexOf('质控通过率') >= 0 && hEnroll.indexOf('纳管超时率') >= 0, '页签①KPI 含 记录总数 / 通过率 / 超时率');
/* v5：依据/时限校验结果直接落在表格「依据合规」「时限(h)」列，不再有手动校验按钮 */
ok(hEnroll.indexOf('data-qc="pg:enroll:basis"') < 0 && hEnroll.indexOf('data-qc="pg:enroll:time"') < 0 && hEnroll.indexOf('data-qc="pg:enroll:late"') < 0,
  '页签①不再有「校验纳管依据/校验纳管时限/超时预警清单」三个手动按钮');
ok(hEnroll.indexOf('依据合规') >= 0 && hEnroll.indexOf('时限') >= 0 && hEnroll.indexOf('校验结论') >= 0,
  '页签①校验结果落在「依据合规/时限」列，并可由筛选条「校验结论」筛选');
ok(hEnroll.indexOf('pg:detail:enroll:') >= 0 && hEnroll.indexOf('pg:op:enroll:') >= 0 && hEnroll.indexOf('pg:rect:') >= 0,
  '页签①行操作含 查询 / 质控意见 / 标记整改（功能点1-5/1-6/1-8 入口）');
ok(hEnroll.indexOf('导出报表') >= 0 && hEnroll.indexOf('pg:enroll:export') >= 0, '页签①含导出报表入口（功能点1-7）');

Q.state.tab = '患者标准化健康档案';
const hArch = Q.renderPageId(HOME);
noUndef(hArch, '页签②档案工作台渲染无 undefined/NaN');
ok(hArch.indexOf('平均完整性') >= 0 && hArch.indexOf('低质量档案') >= 0 && hArch.indexOf('更新滞后') >= 0, '页签②KPI 含 平均完整性 / 低质量 / 更新滞后');
ok(hArch.indexOf('pg:detail:archive:') >= 0 && hArch.indexOf('pg:op:archive:') >= 0 && hArch.indexOf('pg:low:') >= 0,
  '页签②行操作含 查询 / 修正意见 / 标记低质量（功能点2-5/2-6/2-8 入口）');
ok(hArch.indexOf('pg:archive:export') >= 0, '页签②含导出汇总表入口（功能点2-7）');

Q.state.tab = '患者分组与干预策略';
const hGrp = Q.renderPageId(HOME);
noUndef(hGrp, '页签③分组工作台渲染无 undefined/NaN');
ok(hGrp.indexOf('分组合规率') >= 0 && hGrp.indexOf('平均成员准确率') >= 0 && hGrp.indexOf('策略匹配度') >= 0, '页签③KPI 含 合规率 / 成员准确率 / 策略匹配度');
ok(hGrp.indexOf('pg:detail:group:') >= 0 && hGrp.indexOf('pg:op:group:') >= 0 && hGrp.indexOf('pg:high:') >= 0,
  '页签③行操作含 查询 / 质控意见 / 标记高风险（功能点3-5/3-6/3-8 入口）');
ok(hGrp.indexOf('pg:group:export') >= 0 && hGrp.indexOf('pg:group:conflict') >= 0, '页签③含导出报表与冲突清单入口（功能点3-4/3-7）');

/* ==================== G. 详情页渲染 ==================== */
Q.state.tab = 'DETAIL';
Q.state.detail = { kind: 'enroll', id: eLate.id };
const hDE = Q.renderPageId('pg-case|enroll|' + eLate.id);
noUndef(hDE, '纳管详情页渲染无 undefined/NaN');
ok(hDE.indexOf('纳管依据合规性判定') >= 0 && hDE.indexOf('纳管时限及时性判定') >= 0, '纳管详情页含两项判定区块');
ok(hDE.indexOf('提交质控意见') >= 0 && hDE.indexOf('操作日志') >= 0, '纳管详情页含质控意见表单与操作日志（功能点1-6）');

const hDA = Q.renderPageId('pg-case|archive|' + aMiss.id);
noUndef(hDA, '档案详情页渲染无 undefined/NaN');
ok(hDA.indexOf('档案完整性评分') >= 0 && hDA.indexOf('关键字段准确性核对') >= 0 && hDA.indexOf('标准结构完整性明细') >= 0,
  '档案详情页含评分 / 字段核对 / 结构明细（功能点2-2/2-3）');

const hDG = Q.renderPageId('pg-case|group|' + D.groups()[0].id);
noUndef(hDG, '分组详情页渲染无 undefined/NaN');
ok(hDG.indexOf('分组条件') >= 0 && hDG.indexOf('成员归属') >= 0, '分组详情页含条件规则与成员归属（功能点3-2/3-3）');

ok(Q.renderPageId('pg-case|enroll|NOT-EXIST').indexOf('纳管记录不存在') >= 0, '不存在的纳管ID渲染友好提示');

/* ==================== H. 业务闭环动作 ==================== */
const beforeReload = D.enrolls().length;
click('pg:enroll:load');
ok(D.enrolls().length >= beforeReload, '功能点1-1 加载纳管记录：从来源系统补录不减少记录');

const target = D.enrolls().find(e => e.state === '待质控') || D.enrolls()[0];
elVals['pgf-op-text'] = '依据不足，建议补充家族史资料';
elVals['pgf-op-verdict'] = '需整改';
elVals['pgf-op-assignee'] = '陈涛';
elVals['pgf-op-due'] = D.addDays(D.today(), 7);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:do:enroll:' + target.id);
ok(D.findEnroll(target.id).state === '需整改' && D.findEnroll(target.id).logs.some(l => /质控意见/.test(l.action)),
  '功能点1-6 提交质控意见：结论写回状态并记录日志');

elVals['pgf-op-text'] = '';
click('pg:op:do:enroll:' + target.id);
ok(toastLog.some(m => /请填写质控意见/.test(m)), '功能点1-6 提交质控意见：空意见被拒绝');

const rectTarget = D.enrolls().find(e => e.state !== '需整改');
elVals['pgf-rc-owner'] = '刘敏';
elVals['pgf-rc-due'] = D.addDays(D.today(), 5);
elVals['pgf-rc-reason'] = '纳管依据不足';
click('pg:rect:do:' + rectTarget.id);
ok(D.findEnroll(rectTarget.id).state === '需整改' && D.findEnroll(rectTarget.id).owner === '刘敏',
  '功能点1-8 标记需整改：状态 + 责任人 + 限期写回');

const autoR = D.autoRectify();
ok(autoR.count >= 0, '功能点1-8 批量自动标记整改：返回标记数量');

const archTarget = D.archives().find(a => a.state !== '低质量');
elVals['pgf-lq-dept'] = '肿瘤内科';
elVals['pgf-lq-reason'] = '存在字段缺失';
click('pg:low:do:' + archTarget.id);
ok(D.findArchive(archTarget.id).state === '低质量' && D.findArchive(archTarget.id).notifyDept === '肿瘤内科',
  '功能点2-8 标记低质量档案：状态 + 通知科室写回');

const grpTarget = D.groups().find(g => g.state !== '高风险');
elVals['pgf-hr-reason'] = '成员混乱需紧急审查';
if (grpTarget) {
  click('pg:high:do:' + grpTarget.id);
  ok(D.findGroup(grpTarget.id).state === '高风险' && D.findGroup(grpTarget.id).logs.some(l => /紧急审查|高风险/.test(l.action + l.note)),
    '功能点3-8 标记高风险分组：状态 + 审查流程触发');
}

elVals['pgf-op-text'] = '该患者不符合高危组条件，应移出';
elVals['pgf-op-verdict'] = '需调整';
elVals['pgf-op-assignee'] = '陈涛';
elVals['pgf-op-due'] = D.addDays(D.today(), 7);
elVals['pgf-op-actor'] = '王丽';
click('pg:op:do:group:' + D.groups()[0].id);
ok(D.findGroup(D.groups()[0].id).logs.some(l => /质控意见/.test(l.action)), '功能点3-6 提交分组质控意见：写入日志');

const syncR = D.syncGroupMembers(D.groups()[0].id);
ok(syncR.ok === true, '功能点3-3 成员归属：按条件重算成员成功');

/* ==================== I. 导出 ==================== */
const seR = D.exportEnrollReport();
ok(seR && seR.total === D.enrolls().length && seR.passRate >= 0, '功能点1-7 导出纳管质控结果报表：返回统计与明细');
ok(blobLog.some(s => /统计汇总/.test(s) && /通过率|超时率/.test(s) && /明细/.test(s)), '功能点1-7 导出：CSV 含统计段与明细段');
const saR = D.exportArchiveReport();
ok(saR && saR.total === D.archives().length, '功能点2-7 导出档案质控汇总表：返回统计与明细');
const sgR = D.exportGroupReport();
ok(sgR && sgR.total === D.groups().length, '功能点3-7 导出分组质控分析报表：返回统计与明细');
click('pg:enroll:lateexport');
ok(toastLog.some(m => /超时预警清单/.test(m)), '功能点1-4 导出超时预警清单');

/* ==================== J. 筛选 / 分页 / 路由 ==================== */
Q.state.tab = '高危人群纳管主记录';
Q.state.filter.enroll = { state: '需整改', basis: '', kw: '' };
ok(Q.renderPageId(HOME).indexOf('需整改') >= 0, '筛选：纳管按质控状态过滤生效');
Q.state.filter.enroll = { state: '', basis: '', kw: '' };
Q.state.page.enroll = 2;
ok(Q.renderPageId(HOME).indexOf('pg:enroll:export') >= 0, '分页：翻到第 2 页仍正常渲染');
Q.state.page.enroll = 1;

Q.state.tab = 'DETAIL';
Q.state.detail = { kind: 'archive', id: aMiss.id };
click('pg:back');
ok(Q.state.tab !== 'DETAIL', '返回列表：从详情页退出后不再停留在 DETAIL');
click('pg:fp');
ok(lastModal && /功能点/.test(lastModal.title), '功能点对照弹窗可打开');

const hp = Q.renderPageId(HOME) || '';
click('pg:reset');
ok(D.enrolls().length === 26 && D.archives().length === 22 && D.groups().length === 7, '重置演示数据：恢复初始播种量');

/* ==================== K. 数据来源标注（替代装饰性加载按钮） ==================== */
const si = D.syncInfo();
ok(!!si && !!si.at && si.enrollSources.length > 0, '数据来源：syncInfo 返回同步时间与来源渠道');
['高危人群纳管主记录', '患者标准化健康档案', '患者分组与干预策略'].forEach(tn => {
  Q.state.tab = tn;
  const h = Q.renderPageId(HOME);
  ok(h.indexOf('pg-src') >= 0 && h.indexOf('数据来源') >= 0 && h.indexOf('最近同步') >= 0,
    '数据来源标注可见：' + tn);
  ok(h.indexOf('pg:archive:sync') < 0 && h.indexOf('pg:group:load') < 0,
    '装饰性加载按钮已移除：' + tn);
});
Q.state.tab = '高危人群纳管主记录';

console.log('\n' + (fail ? 'FAILED ' : 'ALL PASS ') + pass + '/' + (pass + fail));
process.exit(fail ? 1 : 0);
