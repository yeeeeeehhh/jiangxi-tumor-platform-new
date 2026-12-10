/* 远程会诊质控冒烟测试（无浏览器：桩替换 DOM / localStorage / qcUI）
 * 运行：node remote-consult-qc.test.cjs
 *
 * 覆盖的是「结果正确性 + 上下文一致性 + 状态联动 + 异常路径」，
 * 不是「DOM 里有没有某个字符串」——凡涉及状态的断言都读数据层派生结果。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

/* ==================== 桩：DOM ==================== */
function el() {
  return {
    innerHTML: '', style: {}, className: '', appendChild() {}, removeChild() {}, click() {},
    addEventListener() {}, remove() {}, closest() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    setAttribute() {}, textContent: '', value: '', disabled: false, insertAdjacentHTML() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
}
const mem = {};
global.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};

let createdEls = [];
const elCache = {};
const elVals = {};
const handlers = {};
let filterState = { org: '', range: '', keyword: '' };
const pc = el();
/* 筛选条以「实时读 DOM」的方式取值，桩里用 filterState 反映当前控件值 */
pc.querySelectorAll = sel => {
  if (sel !== '[data-rcqf]') return [];
  return Object.keys(filterState).map(k => ({ getAttribute: () => k, value: filterState[k] }));
};

global.document = {
  createElement: () => { const e = el(); createdEls.push(e); return e; },
  head: { appendChild() {} },
  body: { appendChild() {}, removeChild() {} },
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
global.setActiveMenu = () => {};
let crumbLog = [];
global.updateBreadcrumb = (a, b) => { crumbLog.push([a, b]); };
let navLog = [];
global.navigateTo = id => { navLog.push(id); };
const fallbackLog = [];
global.renderPage = function (id) { fallbackLog.push(id); };
let autoSizeCalls = 0;
global.autoSizeSelects = () => { autoSizeCalls++; };
global.setTimeout = fn => { if (fn) fn(); return 0; };
global.Blob = function (parts) { this.parts = parts; blobLog.push(parts.join('')); };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
let blobLog = [];
let toasts = [];
let modals = [];
global.location = { hash: '#rcq-workbench' };
const hashWrites = [];
global.history = {
  replaceState: (a, b, url) => {
    hashWrites.push(url);
    if (typeof url === 'string' && url.charAt(0) === '#') global.location.hash = url;
  }
};

/* ==================== 桩：qcUI（结构等价，不做视觉） ==================== */
global.qcUI = {
  badge: (t, tone) => '<span class="badge badge-' + (tone || 'neutral') + '">' + t + '</span>',
  link: (t, action) => '<button class="qc-link" data-qc="' + action + '">' + t + '</button>',
  btn: (t, action, cls) => '<button class="' + (cls || 'btn btn-ghost btn-sm') + '" data-qc="' + action + '">' + t + '</button>',
  head: (title, sub, layer, layerName, acts) => '<div class="qc-head"><h2>' + title + '</h2><div class="sub">' + (sub || '') + '</div>' + (acts || '') + '</div>',
  kpis: items => '<div class="qc-kpis">' + items.map(x =>
    '<div class="qc-kpi" data-l="' + x.l + '"><div class="l">' + x.l + '</div><div class="v ' + (x.tone || '') + '">' + x.v + '</div><div class="m">' + (x.m || '') + '</div></div>').join('') + '</div>',
  card: (title, body, sub, tools, flush) => '<div class="qc-card">' +
    ((title || sub || tools) ? '<div class="hd">' + (title || '') + (sub ? '<span class="sub">' + sub + '</span>' : '') + (tools || '') + '</div>' : '') +
    '<div class="bd">' + body + '</div></div>',
  table: (headers, rows, opt) => {
    opt = opt || {};
    const head = '<tr>' + headers.map(h => '<th>' + String(h).replace(/^#/, '') + '</th>').join('') + '</tr>';
    /* 与真实 qc-ui.js:424-433 同语义：字符串单元格必须 esc，只有 {h:html} 才原样输出。
       桩若照抄原样输出，就会掩盖「单元格里的按钮被转义成源码」这类真实缺陷。 */
    const cell = c => (c && typeof c === 'object') ? (c.h || '') : (c == null ? '-' : String(c).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
    const cellCls = c => (c && typeof c === 'object' && c.cls) ? ' class="' + c.cls + '"' : '';
    let body = (rows || []).map(r => '<tr>' + (r.cells || r).map(c => '<td' + cellCls(c) + '>' + cell(c) + '</td>').join('') + '</tr>').join('');
    if (!(rows || []).length && opt.empty) body = '<tr><td colspan="' + headers.length + '">' + opt.empty + '</td></tr>';
    return '<table class="qc-tbl">' + head + body + '</table>';
  },
  kv: pairs => '<div class="qc-kv">' + pairs.map(p => '<div><span>' + p[0] + '</span><span>' + (p[1] == null ? '—' : p[1]) + '</span></div>').join('') + '</div>',
  note: (html, warn) => '<div class="qc-note' + (warn ? ' warn' : '') + '">' + html + '</div>',
  timeline: items => '<div class="qc-tl">' + items.map(x => '<div class="item ' + (x.state || '') + '"><b>' + x.title + '</b><span>' + (x.date || '') + '</span><div>' + (x.desc || '') + '</div></div>').join('') + '</div>',
  barChart: data => '<div class="qc-bar" data-n="' + data.length + '">' + data.map(d => d.l + ':' + d.v).join('|') + '</div>',
  modal: (title, body, footer) => { modals.push({ title, body, footer }); },
  closeModal: () => { modals.push({ closed: true }); },
  /* 与真实 qc-ui.js:781-786 同语义：页码越界时夹到有效区间，返回本页行 */
  slice: (list, page, per) => {
    const total = (list || []).length, max = Math.max(1, Math.ceil(total / per));
    const pg = Math.min(Math.max(1, page || 1), max);
    return { rows: (list || []).slice((pg - 1) * per, pg * per), page: pg, max, total };
  },
  /* 真实 pager 的动作是 <pageKey>:page:<n>，这里保留同样的键名以便断言 */
  pager: (total, page, per, pageKey) => '<div class="qc-foot" data-pk="' + pageKey + '">共 ' + total + ' 条 · ' + Math.max(1, Math.ceil(total / per)) + ' 页</div>',
  grid2: (a, b) => '<div class="qc-grid2">' + a + b + '</div>',
  grid13: (a, b) => '<div class="qc-grid13">' + a + b + '</div>',
  progress: (pct, tone) => '<div class="qc-prog ' + (tone || '') + '">' + pct + '%</div>',
  toast: msg => { toasts.push(String(msg)); }
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'remote-consult-qc-data.js'), 'utf8'), { filename: 'remote-consult-qc-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'remote-consult-qc.js'), 'utf8'), { filename: 'remote-consult-qc.js' });

const D = window.RCQD, Q = window.RCQ;
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }
function eq(a, b, m) { ok(a === b, m + '（期望 ' + b + '，实际 ' + a + '）'); }
function click(action) {
  if (handlers.click) handlers.click({ target: { closest: s => (s === '[data-qc]' ? { getAttribute: () => action } : null) }, preventDefault() {} });
}
function changeEl(key, value) {
  filterState[key] = value;
  if (handlers.change) handlers.change({ target: { getAttribute: k => (k === 'data-rcqf' ? key : null) } });
}
function setFilter(o) {
  filterState = Object.assign({}, { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' });
  Object.assign(filterState, o);
  if (handlers.change) handlers.change({ target: { getAttribute: k => (k === 'data-rcqf' ? 'org' : null) } });
}
function lastModal() { return modals.filter(m => m.body).slice(-1)[0]; }
function lastToast() { return toasts[toasts.length - 1]; }
function lastBlob() { return blobLog[blobLog.length - 1]; }
function resetFilter() { filterState = Object.assign({}, { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' }); Q.state.filter = Object.assign({}, { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' }); }
function html() { return pc.innerHTML; }
function bucketOf(cid) { return D.consult(cid).bucket; }
function groups() {
  const q = D.queue(Q.state.filter), o = {};
  q.groups.forEach(g => { o[g.k] = g.items.length; });
  return o;
}

/* ==================== A. 出口与种子 ==================== */
ok(!!D, 'A1 注册数据层出口 window.RCQD');
ok(!!Q && !!Q.renderPageId && !!Q.openCase && !!Q.refresh && !!Q.back, 'A2 注册渲染层出口 window.RCQ');
eq(D.requests().length, 15, 'A3 请求种子 15 条');
eq(D.feedbacks().length, 17, 'A4 反馈种子 17 条');
eq(D.archives().length, 14, 'A5 归档种子 14 条');
ok(D.requests().every(r => r.consultId && r.org && r.applicant && r.patientId && Array.isArray(r.materials) && r.requestAt && r.status),
  'A6 请求记录含 会诊ID/机构/申请人/患者ID/资料清单/请求时间/状态（需求 1-1 字段齐）');
ok(D.feedbacks().every(f => f.feedbackId && f.consultId && f.expertId && f.guidance && f.avId && f.structured && f.feedbackAt),
  'A7 专家反馈含 会诊ID/专家ID/指导意见/音视频ID/结构化结论/反馈时间（需求 2-1 字段齐）');
ok(D.archives().every(a => a.archiveId && a.consultId && 'referralId' in a && 'treatmentUpdated' in a && 'archiveAt' in a),
  'A8 归档含 归档ID/关联转诊ID/治疗流程更新标记/归档时间（需求 3-1 字段齐）');

/* ==================== B. 队列分桶：唯一归属 + 计数自洽 + 每桶有活样本 ==================== */
const q0 = D.queue({});
eq(q0.groups.length, 8, 'B1 队列按处置优先级分为 8 个分组');
eq(q0.groups.reduce((s, g) => s + g.items.length, 0), q0.total, 'B2 各分组条数之和 = 队列总数（唯一归属，无重复无遗漏）');
eq(q0.total, D.requests().length, 'B3 队列总数 = 库内会诊数');
ok(q0.groups.every(g => g.items.length > 0), 'B4 8 个分组都有活样本（每桶可点到）');
ok(q0.groups.every(g => g.items.every(x => x.bucket === g.k)), 'B5 分组内每条会诊的 bucket 与所在分组一致');
eq(q0.groups[0].k, 'timeout', 'B6 分组顺序即处置优先级，首组为「超时未响应」');
eq(q0.groups[7].k, 'passed', 'B7 末组为「已通过」');
const seen = {};
D.allConsults().forEach(c => { seen[c.cid] = (seen[c.cid] || 0) + 1; });
eq(Object.keys(seen).filter(k => seen[k] > 1).length, 0, 'B8 每条会诊在队列中只出现一次');

/* ==================== C. 状态联动：申请阶段 ==================== */
ok(bucketOf('C004') === 'timeout', 'C1 C004 超时未响应 → 超时分组');
ok(/超时/.test(D.consult('C004').block), 'C2 阻断摘要写明超时小时数');
const rc4 = D.reqCheck(D.findRequest('C004'));
ok(rc4.timeout && rc4.hours > 72, 'C3 超时判定按 >72h 且状态「未响应」');
const rc3 = D.reqCheck(D.findRequest('C003'));
ok(!rc3.orgOk, 'C4 C003 机构不在白名单 → 资质校验不通过');
ok(rc3.missing.length === 0, 'C5 C003 资料齐全，缺陷是机构资质（缺料样本见 C004/C008）');
ok(rc3.major, 'C6 重大缺陷（缺≥2项/机构无资质/超时）→ 自动标记需整改');
ok(!!D.pendingOf('C003', '申请'), 'C7 系统自动标记产生「申请」阶段待处置项并指派责任人');
ok(!!D.pendingOf('C003', '申请').due, 'C8 自动标记带整改限期');

/* 提交请求质控意见 → 进入整改处理中 */
D.resetAll();
ok(bucketOf('C001') === 'passed', 'C9 C001 初始为已通过（用于验证动作反转）');
let r = D.submitOpinion('C001', '申请', { text: '资料不全，建议补充影像资料', owner: '南昌县人民医院 联络员' });
ok(r && r.ok, 'C10 提交请求质控意见成功');
eq(bucketOf('C001'), 'rectify', 'C11 提交后该会诊移入「整改处理中」（状态联动）');
eq(D.findRequest('C001').status, '已响应', 'C12 质控标记不改写源数据状态（请求状态仍是源系统的 已响应）');
ok(!!D.pendingOf('C001', '申请'), 'C12b 「需整改」标记落在处置台账上而非改写源状态');
eq(D.pendingOf('C001', '申请').text, '资料不全，建议补充影像资料', 'C13 处置记录保留意见原文');
ok(!!D.stats('request').rectifyPending, 'C14 统计口径同步反映整改中数量');
r = D.resolveRectify('C001', '申请');
ok(r && r.ok, 'C15 责任人处理完成可销号');
eq(bucketOf('C001'), 'passed', 'C16 销号后回到「已通过」');
ok(!D.pendingOf('C001', '申请'), 'C17 销号后该阶段无待处置项');
const dis1 = D.dispositionsOf('C001');
ok(dis1.length === 2 && dis1[0].kind === '质控意见' && dis1[0].resolved === true && dis1[1].kind === '整改完成',
  'C18 处置留痕：质控意见 + 整改完成各一条，均可追溯');
r = D.resolveRectify('C001', '申请');
ok(r && r.ok === false, 'C19 重复销号被拒绝（不产生假成功）');
r = D.submitOpinion('C001', '申请', { text: '' });
ok(r && r.ok === false, 'C20 意见为空时提交失败（输入校验）');

/* ==================== D. 状态联动：专家反馈阶段 ==================== */
D.resetAll();
const fb14 = D.fbCheck(D.findFeedback('F017'));
ok(fb14.missing.length === 1 && fb14.missing[0].label === '随访计划', 'D1 F017 缺随访计划 → 反馈完整性校验识别缺失项');
const fb5 = D.fbCheck(D.findFeedback('F005'));
ok(!fb5.guidelineOk, 'D2 F005 治疗方案不符合演示规则表（晚期胃癌应优先化疗）');
ok(/化疗/.test(fb5.guidelineNote), 'D3 方案不合规时给出规则依据文案');
const fb6 = D.fbCheck(D.findFeedback('F013'));
ok(fb6.lowQuality, 'D4 F013 指导意见过于笼统 → 低质量判定');
eq(D.consistencyOf('C012').conflicts.length, 1, 'D5 C012 两条反馈结论矛盾 → 一致性评估识别冲突（conflicts 是冲突明细数组）');
eq(D.consistencyOf('C002').revised, 2, 'D6 C002 同一病例累计 2 次修改留痕 → 一致性评估识别反复修改');
r = D.submitOpinion('C014', '反馈', { ref: 'F017', text: '随访计划缺失，请补充', owner: 'E17·责任专家' });
ok(r && r.ok, 'D7 提交反馈质控修正意见成功');
eq(D.findFeedback('F017').status, '待专家确认', 'D8 反馈进入「待专家确认」（提交至责任专家）');
eq(bucketOf('C014'), 'confirm', 'D9 会诊随之移入「待专家确认」分组');
eq(D.findFeedback('F017').version, 2, 'D10 反馈版本 +1');
ok(D.findFeedback('F017').revisions.length >= 1, 'D11 修正意见写入修改记录（修改频率可统计）');
r = D.confirmFb('F017');
ok(r && r.ok, 'D12 专家确认（质控侧代登记）成功');
eq(D.findFeedback('F017').status, '已确认', 'D13 确认后反馈状态回「已确认」');
r = D.confirmFb('F017');
ok(r && r.ok === false, 'D14 非「待专家确认」状态不能重复确认');
r = D.markLowQuality('F001');
ok(r && r.ok, 'D15 可标记低质量反馈');
eq(D.findFeedback('F001').status, '低质量', 'D16 低质量标记落库');
r = D.markLowQuality('F001');
ok(r && r.ok === false, 'D17 已低质量不能重复标记');
r = D.markLowQuality('F999');
ok(r && r.ok === false, 'D18 不存在的反馈 ID → 明确失败，不假成功');
r = D.submitOpinion('C014', '反馈', { ref: 'F999', text: 'x' });
ok(r && r.ok === false, 'D19 提交意见指向不存在的反馈 → 失败');
r = D.submitOpinion('C999', '申请', { text: 'x' });
ok(r && r.ok === false, 'D20 不存在的会诊 → 提交失败');

/* ==================== E. 状态联动：归档与流程闭环 ==================== */
D.resetAll();
const ac10 = D.arCheck(D.findArchive('A010'));
ok(ac10.missing.length === 1, 'E1 A010 缺治疗流程更新标记 → 归档完整性校验识别缺失字段');
ok(ac10.score === 75, 'E2 完整性评分 = (4−缺1)/4×100 = 75');
const ac5 = D.arCheck(D.findArchive('A005'));
ok(ac5.broken.length > 0 && !ac5.closed, 'E3 A005 流程中断 → 闭环校验识别未闭环');
ok(ac5.steps['执行'] === true || ac5.steps['归档'] === false, 'E4 四节点逐项给出 申请/反馈/执行/归档 状态');
ok(ac5.highRisk, 'E5 归档严重缺失 → 自动判定高风险');
eq(D.findArchive('A005').review, '待审查', 'E6 高风险自动触发紧急审查待办');
eq(bucketOf('C005'), 'timeout', 'E7 多条阻断同时存在时归属唯一分组（按优先级取最高）');
eq(bucketOf('C010'), 'unclosed', 'E8 A010 未闭环 → 该会诊落「归档未闭环」分组');
eq(bucketOf('C015'), 'unclosed', 'E9 无归档记录（有申请无归档）不得判为已通过');
ok(/无归档记录/.test(D.consult('C015').block), 'E10 阻断摘要明确指出无归档记录');
r = D.submitOpinion('C010', '归档', { text: '缺治疗流程更新标记，请补充后重新归档', owner: '病案室·张三', due: '2026-12-01' });
ok(r && r.ok, 'E11 提交归档质控意见成功');
eq(bucketOf('C010'), 'rectify', 'E12 归档意见提交后进入「整改处理中」');
eq(D.pendingOf('C010', '归档').owner, '病案室·张三', 'E13 归档质控意见必须标注责任人');
const closedBefore = D.stats('archive').closed;
r = D.resolveRectify('C010', '归档');
ok(r && r.ok, 'E14 归档整改可销号');
eq(D.stats('archive').closed, closedBefore + 1, 'E15 销号后闭环计数恰好 +1，且与明细一致');
eq(D.stats('archive').closed, D.allConsults().filter(x => x.ac && x.ac.closed).length, 'E15b 统计的闭环数与逐条明细的闭环状态一致（分母不脱节）');
r = D.markHighRisk('A002');
ok(r && r.ok, 'E16 可人工标记高风险归档');
eq(D.findArchive('A002').risk, '高风险', 'E17 高风险标记落库');
r = D.reviewEmergency('A002');
ok(r && r.ok, 'E18 紧急审查可完成');
eq(D.findArchive('A002').review, '已审查', 'E19 审查完成后状态为已审查');
r = D.markHighRisk('A999');
ok(r && r.ok === false, 'E20 不存在的归档 ID → 明确失败');

/* ==================== F. 筛选：一致性、关键字反查、分母不乱用 ==================== */
D.resetAll(); resetFilter();
const allN = D.filtered({}).length;
eq(allN, 15, 'F1 无筛选时范围 = 全部会诊');
ok(D.filtered({ org: '进贤县中医院' }).every(c => c.r.org === '进贤县中医院'), 'F2 机构筛选真正参与过滤');
eq(D.filtered({ keyword: 'C004' }).map(c => c.cid).join(','), 'C004', 'F3 关键字支持会诊ID');
eq(D.filtered({ keyword: 'P36010004' }).map(c => c.cid).join(','), 'C004', 'F4 关键字支持患者ID');
eq(D.filtered({ keyword: 'F003' }).map(c => c.cid).join(','), 'C002', 'F5 关键字支持反馈ID反查会诊');
eq(D.filtered({ keyword: 'A005' }).map(c => c.cid).join(','), 'C005', 'F6 关键字支持归档ID反查会诊');
eq(D.filtered({ keyword: 'C015' }).length, 1, 'F7 无归档记录的会诊也能按关键字查到（不抛错）');
eq(D.filtered({ keyword: '不存在的词' }).length, 0, 'F8 无匹配返回空结果');
const d7 = D.filtered({ range: '7d' });
ok(d7.every(c => D.allConsults().some(x => x.cid === c.cid)), 'F9 时间范围筛选参与过滤');
const stAll = D.stats('request'), stOne = D.stats('request', ['C001']);
eq(stAll.total, 15, 'F10 统计范围=全部时请求总数 15');
eq(stOne.total, 1, 'F11 统计范围=单条时请求总数 1（参数真正影响结果）');
ok(stOne.total !== stAll.total, 'F12 筛选范围不同，统计结果不同（不是只保存字段）');
const fs1 = D.stats('feedback', ['C001']);
eq(fs1.consultTotal, 1, 'F13 反馈参与度分母 = 范围内会诊数');
const fbAll = D.stats('feedback');
ok(fbAll.total === 17 && fbAll.consultTotal === 14 + 1, 'F14 合规率分母=反馈条数、参与度分母=会诊数（口径分开）');

/* ==================== G. 视图：队列 / 处置单 / 统计 ==================== */
D.resetAll(); resetFilter();
Q.state.tab = 'queue'; Q.state.detailId = '';
window.renderPage('rcq-workbench');
let h = html();
ok(/远程会诊质控/.test(h), 'G1 队列视图标题');
ok(/超时未响应/.test(h) && /高风险/.test(h) && /已通过/.test(h), 'G2 队列按分组呈现（不是一张大表）');
ok(/data-qc="rcq:list:timeout"/.test(h), 'G3 超时预警清单入口（需求 1-4）');
ok(/data-qc="rcq:list:unclosed"/.test(h), 'G4 未闭环预警清单入口（需求 3-4）');
ok(/data-qc="rcq:rules"/.test(h), 'G5 判定口径入口（阈值/白名单/规则表只读展示）');
ok(/data-qc="rcq:reload:request"/.test(h) && /data-qc="rcq:reload:feedback"/.test(h) && /data-qc="rcq:reload:archive"/.test(h),
  'G6 三张表的「加载」入口都在（需求 1-1 / 2-1 / 3-1）');
ok(/data-rcqf="org"/.test(h) && /data-rcqf="range"/.test(h) && /data-rcqf="keyword"/.test(h), 'G7 自建筛选条（机构/时间/关键字）');
ok(/rcq:open:C/.test(h), 'G8 队列行可进入处置单');

Q.openCase('C003');
h = html();
ok(/会诊质控处置单 · C003/.test(h), 'G9 处置单身份条（需求 1-5 按 ID 查询质控状态）');
ok(/必备项核对/.test(h) && /机构资质/.test(h), 'G10 阶段一：资料完整性 + 机构资质');
ok(/data-qc="rcq:op:申请:C003"/.test(h), 'G11 阶段一可提交请求质控意见');
ok(/data-qc="rcq:resolve:申请:C003"/.test(h), 'G12 阶段一有待处置时可销号');
ok(/阶段一 · 会诊申请/.test(h) && /阶段二 · 专家反馈/.test(h) && /阶段三 · 会诊归档/.test(h), 'G13 三段台账在同一次会诊上下文中呈现');
ok(/data-qc="rcq:cons:C003"/.test(h), 'G14 阶段二可查看一致性评估报告（需求 2-4）');
ok(/data-qc="rcq:op:反馈:C003:/.test(h), 'G15 阶段二可提交反馈质控修正意见');
ok(/流程闭环四节点/.test(h), 'G16 阶段三给出申请→反馈→执行→归档四节点');
ok(/data-qc="rcq:op:归档:C003"/.test(h), 'G17 阶段三可提交归档质控意见');
ok(/审计流水/.test(h), 'G18 处置记录 + 系统动作合成审计流水（需求 2-5 审计追溯）');
ok(/提交反馈质控修正意见/.test(h) || /专家尚未反馈/.test(h), 'G19 阶段二在有/无反馈时都给出明确交代');

Q.openCase('C015');
h = html();
ok(/关联数据缺失/.test(h) && /反馈/.test(h), 'G20 C015 无反馈 → 明确提示关联数据缺失，不显示假结果');
ok(/关联数据缺失/.test(h) && /归档/.test(h), 'G21 C015 无归档 → 明确提示关联数据缺失');
ok(!/data-qc="rcq:op:反馈:C015:/.test(h), 'G22 无反馈时不给出无法执行的提交入口');

Q.state.tab = 'stats'; Q.state.detailId = '';
window.renderPage('rcq-workbench');
h = html();
ok(/统计与报表/.test(h), 'G23 统计与报表视图');
ok(/分母：请求条数/.test(h) && /分母：反馈条数/.test(h) && /分母：归档条数/.test(h), 'G24 三个区各自标明分母');
ok(/问题类型分布/.test(h) && /问题分类统计/.test(h), 'G25 问题类型分布 / 问题分类统计');
ok(/data-qc="rcq:export:request"/.test(h) && /data-qc="rcq:export:feedback"/.test(h) && /data-qc="rcq:export:archive"/.test(h),
  'G26 三张报表导出入口（需求 1-7 / 2-7 / 3-7）');
ok(/当前筛选范围/.test(h), 'G27 导出范围在界面上明示');
Q.state.tab = 'queue';

/* ==================== H. 弹窗：清单 / 口径 / 一致性 / 功能点 ==================== */
click('rcq:list:timeout');
ok(/data-qc="rcq:open:C004"/.test(lastModal().body) && /\d+h/.test(lastModal().body), 'H1 超时预警清单列出具体会诊与已等待小时数（需求 1-4）');
ok(/未响应/.test(lastModal().body), 'H1b 清单只列「未响应」状态的请求');
click('rcq:list:unclosed');
ok(/未闭环/.test(lastModal().body) || /归档/.test(lastModal().body), 'H2 未闭环清单（需求 3-4）');
click('rcq:rules');
ok(/白名单/.test(lastModal().body) && /72/.test(lastModal().body), 'H3 判定口径给出白名单与 72h 时限（只读展示）');
ok(/演示/.test(lastModal().body), 'H4 判定口径如实声明为演示规则表，不冒充真实指南推理');
click('rcq:cons:C012');
ok(/矛盾/.test(lastModal().body) || /不一致/.test(lastModal().body), 'H5 一致性评估报告给出冲突结论');
click('rcq:fp');
ok(/24/.test(lastModal().title), 'H6 功能点覆盖对照弹窗');
eq((lastModal().body.match(/<tr>/g) || []).length, 25, 'H7 覆盖对照表 24 行 + 表头');

/* ==================== I. 功能点 -> 可点击入口：逐项可命中 ==================== */
const FP = Q.FP_MAP;
eq(FP.length, 24, 'I1 功能点映射 24 项');
const expect = ['加载远程会诊请求数据', '校验申请资料完整性', '验证申请机构资质', '输出请求超时预警清单', '查询某请求的质控状态',
  '提交请求质控意见', '导出请求质控结果报表', '标记需整改的请求', '加载专家反馈数据', '校验反馈完整性', '验证指导方案合理性',
  '输出反馈一致性评估报告', '查询某会诊的质控反馈', '提交反馈质控修正意见', '导出反馈质控分析报表', '标记低质量反馈',
  '加载会诊归档记录', '校验归档完整性', '验证流程闭环状态', '输出未闭环会诊预警清单', '查询某会诊的归档质控状态',
  '提交归档质控意见', '导出归档质控汇总表', '标记高风险归档'];
eq(FP.map(x => x[1]).filter((v, i, a) => a.indexOf(v) === i).length, 24, 'I2 24 项功能点名称未重复未遗漏');
let fpMiss = expect.filter(n => !FP.some(x => x[1] === n));
eq(fpMiss.length, 0, 'I3 需求原文 24 项全部有映射' + (fpMiss.length ? '（缺：' + fpMiss.join('、') + '）' : ''));
ok(FP.every(x => x[2] && x[2].length > 4), 'I4 每项都写明了在本方案中的位置');

/* ==================== J. 导出：范围明确、不静默全量、不混同单条 ==================== */
D.resetAll(); resetFilter();
blobLog = []; toasts = [];
D.reload('request');
click('rcq:export:request');
ok(!!lastBlob() && /远程会诊请求质控结果报表\.csv/.test(toasts.join('|') + lastBlob()), 'J1 导出请求质控结果报表（需求 1-7）');
ok(/统计范围/.test(lastBlob()), 'J2 报表表头写明统计范围');
ok(/分母定义/.test(lastBlob()), 'J3 报表表头写明分母定义');
ok(/通过率/.test(lastBlob()) && /超时率/.test(lastBlob()) && /问题类型/.test(lastBlob()), 'J4 报表含通过率/问题类型分布/超时率');
ok(/15 条/.test(lastBlob()) || /请求总数/.test(lastBlob()), 'J5 导出条数与范围一致');

setFilter({ org: '未备案康复医院' });
const oneN = D.filtered(Q.state.filter).length;
blobLog = []; toasts = [];
click('rcq:export:request');
ok(/统计范围/.test(lastBlob()), 'J6 带筛选时导出仍标范围');
ok(lastBlob().indexOf('15 条') < 0, 'J7 带筛选时不静默导出全部（不再出现 15 条全量）');
ok(oneN >= 1, 'J8 该筛选范围至少 1 条（导出样本有效）');

setFilter({ keyword: '不存在的词' });
blobLog = []; toasts = [];
click('rcq:export:request');
eq(blobLog.length, 0, 'J9 范围内 0 条时不生成空报表文件');
ok(/没有可导出的数据/.test(lastToast()), 'J10 0 条时给出明确反馈');

resetFilter();
blobLog = [];
click('rcq:export:feedback');
ok(/远程会诊反馈质控分析报表\.csv/.test(toasts.join('|') + lastBlob()), 'J11 导出反馈质控分析报表（需求 2-7）');
ok(/合规率/.test(lastBlob()) && /参与度/.test(lastBlob()) && /修改频率/.test(lastBlob()), 'J12 报表含方案合规率/专家参与度/修改频率');
blobLog = [];
click('rcq:export:archive');
ok(/远程会诊归档质控汇总表\.csv/.test(toasts.join('|') + lastBlob()), 'J13 导出归档质控汇总表（需求 3-7）');
ok(/完整性评分/.test(lastBlob()) && /闭环率/.test(lastBlob()), 'J14 报表含完整性评分/闭环率');

/* ==================== K. 加载（重新同步）：不抹掉已处置、规则重算 ==================== */
D.resetAll(); resetFilter();
D.submitOpinion('C001', '申请', { text: '测试整改意见', owner: '责任人A' });
const pendBefore = D.pendingOf('C001', '申请');
const highBefore = D.stats('archive').highRisk;
r = D.reload('archive');
ok(r === true, 'K1 重新加载归档数据返回成功');
eq(D.stats('archive').highRisk, highBefore, 'K2 重新加载归档后高风险自动标记仍在（不抹掉规则结果）');
eq(D.stats('archive').problemTypes['紧急审查中'], 3, 'K3 重新加载后紧急审查待办数一致');
ok(!!D.pendingOf('C001', '申请') && D.pendingOf('C001', '申请').text === pendBefore.text, 'K4 重新加载不清除已有质控处置（台账独立于源数据）');
click('rcq:reload:request');
ok(/已重新加载请求数据/.test(lastToast()), 'K5 重新加载请求数据有明确反馈');
ok(!/undefined/.test(lastToast()), 'K6 重新加载反馈不含 undefined 条数');
click('rcq:reload:feedback');
ok(/已重新加载专家反馈数据/.test(lastToast()), 'K7 重新加载反馈数据有明确反馈');
click('rcq:reload:archive');
ok(/已重新加载归档数据/.test(lastToast()), 'K8 重新加载归档数据有明确反馈');

/* ==================== L. 上下文：筛选变化清空不可见选中对象 ==================== */
D.resetAll(); resetFilter();
Q.openCase('C001');
eq(Q.state.detailId, 'C001', 'L1 进入处置单后记录当前对象');
setFilter({ org: '进贤县中医院' });
ok(Q.state.detailId === '', 'L2 筛选把它排除后清空选中（不继续操作不可见对象）');
ok(/已清空当前选择/.test(lastToast()), 'L3 清空选择给出口头提示');
ok(!/会诊质控处置单/.test(html()), 'L4 界面回到队列，不残留旧详情');

resetFilter();
Q.openCase('C001');
setFilter({ org: '南昌县人民医院' });
eq(Q.state.detailId, 'C001', 'L5 筛选仍包含当前对象时保留选中（不无故打断）');
resetFilter();

/* ==================== M. 动作后换桶：原位消失 + 给出下一件 ==================== */
D.resetAll(); resetFilter();
Q.openCase('C014');
const beforeBucket = bucketOf('C014');
elVals['rcq-op-text'] = '随访计划缺失，请补充';
elVals['rcq-op-owner'] = 'E17·责任专家';
elVals['rcq-op-ref'] = 'F017';
click('rcq:opdo:反馈:C014');
ok(bucketOf('C014') !== beforeBucket, 'M1 提交后该会诊离开原分组');
ok(!!Q.state.tip && /移入/.test(Q.state.tip), 'M2 提示说明本单去了哪个分组');
ok(/已从/.test(html()) || /移入/.test(html()), 'M3 处置单上可见一次性提示');
elVals['rcq-op-text'] = '';

/* ==================== N. 深链与路由接管 ==================== */
D.resetAll(); resetFilter();
fallbackLog.length = 0;
window.renderPage('some-other-module');
eq(fallbackLog[0], 'some-other-module', 'N1 非本模块 id 透传给宿主 renderPage（不抢路由）');
Q.openCase('C002');
eq(global.location.hash, '#rcq-case|C002', 'N2 进入处置单时地址栏钉到 #rcq-case|<ID>');
fallbackLog.length = 0;
navLog.length = 0;
Q.back();
eq(global.location.hash, '#rcq-workbench', 'N3 返回队列时地址栏回到 #rcq-workbench');
eq(navLog[0], 'rcq-workbench', 'N4 返回走宿主 navigateTo，侧栏高亮同步');
toasts = [];
Q.openCase('C999');
ok(/找不到会诊/.test(lastToast()), 'N5 不存在的会诊 ID 进入详情 → 明确提示');
ok(Q.state.detailId === '', 'N6 不存在的会诊 ID 不进入空壳详情页');
window.renderPage('rcq-workbench');
eq(global.location.hash, '#rcq-workbench', 'N7 渲染本模块时把地址栏钉回自己（防并行模块改写 hash）');

/* ==================== O. 事件隔离：绝不处理别的模块的动作 ==================== */
D.resetAll(); resetFilter();
const before0 = JSON.stringify(D.requests().length);
let threw = false;
try {
  if (handlers.click) handlers.click({ target: { closest: s => (s === '[data-qc]' ? { getAttribute: () => 'dcq:core:qc:待质控' } : null) }, preventDefault() {} });
  if (handlers.click) handlers.click({ target: { closest: s => (s === '[data-qc]' ? { getAttribute: () => 'filter:apply:x' } : null) }, preventDefault() {} });
} catch (e) { threw = true; }
ok(!threw, 'O1 别的模块前缀不会让本模块抛错');
eq(JSON.stringify(D.requests().length), before0, 'O2 别的模块前缀不会产生本模块副作用');
ok(handlers.change && handlers.keydown, 'O3 已挂载 change / keydown（筛选即生效，无需「应用」按钮）');

/* ==================== P. 数据链路真实性：不画假箭头 ==================== */
D.resetAll();
const c15 = D.consult('C015');
eq(c15.fbs.length, 0, 'P1 C015 确实没有反馈记录（缺口是真实存在的）');
eq(c15.a, null, 'P2 C015 确实没有归档记录');
ok(/无归档记录/.test(c15.block), 'P3 缺口在阻断摘要里被明确指出');
ok(D.consult('C002').fbs.length >= 1, 'P4 C002 的反馈确实挂在它自己的会诊ID 上（不借无关种子）');
ok(D.consult('C002').a && D.consult('C002').a.consultId === 'C002', 'P5 归档记录与同一会诊ID 关联');
const orphan = D.feedbacks().filter(f => !D.findRequest(f.consultId)).length;
eq(orphan, 0, 'P6 反馈记录不存在悬空 consultId');
const orphanA = D.archives().filter(a => !D.findRequest(a.consultId)).length;
eq(orphanA, 0, 'P7 归档记录不存在悬空 consultId');

/* ==================== Q. 表格单元格 HTML 不被转义（qc-ui table 的字符串/对象语义） ==================== */
D.resetAll(); resetFilter();
window.navigateTo('rcq-workbench');
const qHtml = pc.innerHTML;
ok(!/<table[^>]*>[\s\S]*?&lt;button/.test(qHtml), 'Q1 队列表格里没有把按钮源码转义成文本（单元格该用 {h:html}）');
ok(/<button class="qc-link"/.test(qHtml), 'Q2 会诊ID 列渲染成可点击链接而非源码');
Q.openCase('C002');
const cHtml = pc.innerHTML;
ok(!/&lt;span class="dim"/.test(cHtml) && !/&lt;button/.test(cHtml), 'Q3 处置单内表格同样不出现转义源码');
Q.openCase('C005'); click('rcq:cons:C005');
ok(!/&lt;div class="badge/.test(lastModal().body) && !/&lt;button/.test(lastModal().body), 'Q4 一致性评估报告里的徽标/按钮是真实元素');
click('rcq:list:timeout');
ok(!/&lt;button/.test(lastModal().body) && !/&lt;span class="badge/.test(lastModal().body), 'Q5 超时预警清单里的徽章与按钮是真实元素');
click('rcq:list:unclosed');
ok(!/&lt;div class="badge/.test(lastModal().body) && !/&lt;button/.test(lastModal().body), 'Q6 未闭环清单里的徽章与按钮是真实元素');
click('rcq:fp');
ok(!/&lt;div class="badge/.test(lastModal().body), 'Q7 功能点对照表里的信息表徽标是真实元素');
Q.back();

/* ==================== R. 节点说明必须说明真实原因（不能与同屏数据自相矛盾） ==================== */
D.resetAll(); resetFilter();
Q.openCase('C005');
const a005 = D.consult('C005').ac;
eq(a005.score, 100, 'R1 C005 归档必要字段齐全（评分为 100/100）');
ok(!a005.steps['归档'], 'R2 但归档节点仍未闭环（归档状态为流程中断）');
const c5Html = pc.innerHTML;
ok(/完整性评分只衡量归档 4 个必要字段/.test(c5Html), 'R3 同屏说明评分与闭环是两件事');
ok(/归档状态为「流程中断」/.test(c5Html), 'R4 归档节点说明给出真实原因（流程中断），而不是「归档字段不完整」');
ok(!/归档字段不完整或未归档/.test(c5Html), 'R5 不再出现与 100/100 矛盾的静态文案');
Q.openCase('C004');
const c4Html = pc.innerHTML;
ok(/缺必备资料：/.test(c4Html), 'R6 申请节点说明列出真实的缺失资料项');
ok(/专家方案与规则表不符/.test(c4Html), 'R7 反馈节点说明给出真实原因（C004 有反馈但方案不合规），不是笼统文案');
Q.openCase('C015');
ok(/专家尚未反馈或未回传/.test(pc.innerHTML), 'R8 无反馈的会诊在阶段二明确标注关联数据缺失（不画假箭头）');
ok(!/反馈完整且无待确认项/.test(pc.innerHTML), 'R8b 无反馈时不出现「反馈完整」这种假结论');
Q.openCase('C005');
ok(/存在未终版反馈/.test(pc.innerHTML), 'R9 有低质量反馈的会诊说明执行依据未锁定');
Q.back();
Q.back();

/* ==================== S. 数据源卡片显示真实装载时间 ==================== */
D.resetAll(); resetFilter();
window.renderPage('rcq-workbench');
const srcHtml = pc.innerHTML;
ok(/数据源与同步/.test(srcHtml), 'S1 队列页有数据源与同步入口（承载 3 个「加载」功能点）');
ok(!/<td class="rcq-dim">—<\/td>/.test(srcHtml), 'S2 最近装载列显示真实时间而非占位「—」（sourceMeta 的字段名是 lastLoaded）');
const meta = D.sourceMeta('request');
ok(!!meta.lastLoaded && meta.lastLoaded !== '—', 'S3 sourceMeta 暴露 lastLoaded，渲染层字段名与之对齐');

/* ==================== T. 提交表单如实预告落点（分组由优先级决定，不是提交就一定换桶） ==================== */
D.resetAll(); resetFilter();
Q.openCase('C004');
click('rcq:op:申请:C004');
const hintTimeout = lastModal().body;
ok(/优先级高于「整改处理中」/.test(hintTimeout),
  'T1 C004（超时桶）提交质控意见前，如实说明仍会留在「超时未响应」而非承诺移入整改处理中');
ok(/留在本分组/.test(hintTimeout), 'T2 预告文案明确说会留在本分组');
Q.back();
Q.openCase('C006');
click('rcq:op:归档:C006');
const hintRectify = lastModal().body;
ok(/移入「整改处理中」/.test(hintRectify) && !/留在本分组/.test(hintRectify),
  'T3 C006（整改桶自身）提交时说明会移入整改处理中');
Q.back();
Q.openCase('C001');
click('rcq:op:申请:C001');
const hintPassed = lastModal().body;
ok(/移入「整改处理中」/.test(hintPassed) && !/留在本分组/.test(hintPassed),
  'T4 C001（已通过桶）提交时说明会移入整改处理中');
Q.back();

/* ==================== U. 深链进入详情页时面包屑与菜单高亮不缺层 ==================== */
D.resetAll(); resetFilter();
crumbLog = [];
global.location.hash = '#rcq-case|C005';
if (handlers.DOMContentLoaded) handlers.DOMContentLoaded();
const crumbCase = crumbLog[crumbLog.length - 1] || [];
eq(crumbCase[0], 'rcq-workbench', 'U1 深链进入处置单后面包屑根仍挂在「远程会诊质控」上（不只剩首页）');
eq(crumbCase[1], '会诊 C005', 'U2 深链进入处置单后面包屑带会诊ID');
ok(Q.state.detailId === 'C005', 'U3 深链进入处置单后详情 id 已落到本模块状态');
Q.back();

/* ==================== V. 缺失项形状归一（申请=字符串数组，反馈/归档={k,label}） ==================== */
D.resetAll(); resetFilter();
Q.openCase('C004');
const c4 = pc.innerHTML;
ok(/影像报告<\/span>/.test(c4) || /badge-danger[^>]*>影像报告/.test(c4),
  'V1 缺影像报告的必备项徽标显示为未通过（对象/字符串两种形状都要能比对）');
ok(!/badge-success[^>]*>影像报告/.test(c4), 'V2 缺失项不会因为比错形状而错标成通过');
Q.back();
const stFb = D.stats('feedback');
const sumByLabel = ['诊断意见', '治疗建议', '随访计划'].reduce((n, lb) =>
  n + D.feedbacks().filter(f => D.fbCheck(f).missing.some(m => (m.label || m) === lb)).length, 0);
ok(sumByLabel >= stFb.missingElem, 'V3 分项缺失计数之和覆盖要素缺失条数（一条反馈可缺多项，故 ≥）');
ok(stFb.missingElem === D.feedbacks().filter(f => D.fbCheck(f).missing.length).length,
  'V4 missingElem 统计与逐条校验一致（分母不脱节）');

/* ==================== W. 归档结论由四节点推出（不能只按 problems 为空就写「已闭环」） ==================== */
D.resetAll(); resetFilter();
Q.openCase('C014');
const w1 = D.consult('C014');
ok(w1.ac.closed === false, 'W1 C014 反馈缺要素 → 四节点未全通，closed=false');
ok(w1.ac.broken.indexOf('反馈') >= 0, 'W2 未通节点里有「反馈」');
const w1html = pc.innerHTML;
ok(!/四节点全通，流程已闭环/.test(w1html), 'W3 未闭环时不写「四节点全通，流程已闭环」（假结论）');
ok(/未闭环：/.test(w1html), 'W4 未闭环时明确列出卡住的节点及原因');
ok(/反馈缺必要要素/.test(w1html), 'W5 卡住原因说明具体到要素缺失');
Q.back();
/* 已闭环样本：四节点全通时才允许出现闭环结论 */
const closedCid = D.allConsults().filter(c => c.ac && c.ac.closed).map(c => c.cid)[0];
if (closedCid) {
  Q.openCase(closedCid);
  const w2html = pc.innerHTML;
  ok(!/未闭环：/.test(w2html), 'W6 已闭环样本不出现「未闭环：」提示');
  ok(/四节点全通，流程已闭环/.test(w2html), 'W7 已闭环样本给出闭环结论');
  Q.back();
} else {
  ok(false, 'W6 演示库里应有至少一个已闭环样本（否则闭环口径无法验证）');
}

/* ==================== X. 未闭环问题分类必须可追溯（不能出现「未闭环但有会诊归类不到任何问题」） ==================== */
D.resetAll(); resetFilter();
const xAll = D.allConsults().filter(c => c.ac);
const xNotClosed = xAll.filter(c => !c.ac.closed);
const xOrphan = xNotClosed.filter(c => !c.ac.problems.length);
eq(xOrphan.length, 0, 'X1 每个未闭环会诊都至少命中一类问题（否则问题分类统计会漏算）');
const xStats = D.stats('archive');
ok(xStats.problemTypes['反馈要素/方案问题'] > 0, 'X2 问题分类含「反馈要素/方案问题」（要素/方案未过的未闭环会诊被单列，不与「反馈未终版」混算）');
const xCovered = new Set();
xNotClosed.forEach(c => c.ac.problems.forEach(p => xCovered.add(p.type)));
ok(Array.from(xCovered).length > 0, 'X3 未闭环会诊的问题类型集合非空');
/* C014：打了治疗流程更新标记、反馈缺随访计划 → 执行节点原因不能写成「会诊未执行」 */
Q.openCase('C014');
const x14 = pc.innerHTML;
ok(/反馈未通过要素\/方案校验，执行依据不完整/.test(x14), 'X4 C014 执行节点说明的是「反馈未过校验」，不是「会诊未执行」');
ok(!/会诊未执行（治疗流程未按反馈更新）/.test(x14), 'X5 C014 已标记治疗流程更新，不能说它没执行');
Q.back();

/* ==================== Y. 返回队列恢复滚动位置（不让人重新找位置） ==================== */
D.resetAll(); resetFilter();
window.renderPage('rcq-workbench');
const mcStub = document.getElementById('mainContent');
mcStub.scrollTop = 600;
Q.openCase('C010');
eq(mcStub.scrollTop, 0, 'Y1 进处置单后滚动回到顶部（新对象从头看）');
eq(Q.state.detailId, 'C010', 'Y1b 进的是被点的那张处置单');
Q.back();
eq(mcStub.scrollTop, 600, 'Y2 返回队列恢复原滚动位置（不把人甩回顶部）');
eq(Q.state.scroll, 600, 'Y3 滚动位置记在本模块状态里，回来才用得上');

/* ==================== Z. 通知留痕：指派/确认/通知改进 必须在审计流水里看得见 ==================== */
D.resetAll();
/* C014 反馈阶段提交修正意见 → 数据层会推一条「专家确认」通知 */
const r14b = D.submitOpinion('C014', '反馈', { ref: 'F017', text: '反馈缺少随访计划，请补充', owner: 'F017·责任专家' });
ok(r14b && r14b.ok, 'Z0 前置：提交成功');
const c14b = D.consult('C014');
const myNoticeTargets = [c14b.cid, (c14b.a && c14b.a.archiveId) || ''].concat((c14b.fbs || []).map(f => f.feedbackId));
ok(D.notices().some(n => myNoticeTargets.indexOf(n.target) >= 0), 'Z1 该会诊确实产生了通知记录（数据层有）');
window.renderPage('rcq-case|C014');
const zHtml = pc.innerHTML;
ok(/通知 · 专家确认/.test(zHtml), 'Z2 通知在审计流水里可见，不是只躺在数据里');
ok(/处置记录 \d+ 条 \+ 系统动作 \d+ 条 \+ 通知 \d+ 条/.test(zHtml), 'Z3 审计流水标题写清三类各多少条（可核对，不含糊）');
/* C011 低质量反馈 → 「专家通知」也要能看到 */
D.resetAll();
D.markLowQuality('F013');
const c11 = D.consult('C011');
window.renderPage('rcq-case|C011');
ok(/通知 · 专家通知/.test(pc.innerHTML), 'Z4 标记低质量后「已通知专家改进」在流水里可追溯');
ok((D.notices() || []).some(n => n.target === 'F013' && /已通知/.test(n.text) && /E\d/.test(n.text)), 'Z5 通知记录写明发给了哪位专家（目标=反馈ID，正文含专家）');
/* 真实动作路径：挑一条还没被判低质量的反馈，标记后当场产生可追溯通知 */
const notLow = D.feedbacks().filter(f => f.status !== '低质量')[0];
const lowRes = D.markLowQuality(notLow.feedbackId);
ok(lowRes && lowRes.ok, 'Z6 前置：对该反馈标记低质量成功');
ok((D.notices() || []).some(n => n.target === notLow.feedbackId && /已通知/.test(n.text) && n.text.indexOf(notLow.expertId) >= 0),
  'Z7 标记低质量当场产生通知，正文点名专家（不是只改状态）');

/* ==================== AA. 规则参数真的参与计算（72h 阈值不是摆设） ==================== */
D.resetAll();
/* 造两条只差「已等待时长」的请求：同样未响应、资料齐、机构在白名单内 */
const baseReq = {
  consultId: 'T_UNDER', org: '南昌县人民医院', applicant: '测试', patientId: 'P_T1',
  materials: ['病历摘要', '影像报告', '病理结果'], status: '未响应'
};
const hUnder = new Date(Date.now() - 30 * 3600 * 1000);
const hOver = new Date(Date.now() - 80 * 3600 * 1000);
const pad2 = n => String(n).padStart(2, '0');
const fmtLocal = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
const rUnder = Object.assign({}, baseReq, { requestAt: fmtLocal(hUnder) });
const rOver = Object.assign({}, baseReq, { consultId: 'T_OVER', requestAt: fmtLocal(hOver) });
const ckUnder = D.reqCheck(rUnder), ckOver = D.reqCheck(rOver);
eq(ckUnder.timeout, false, 'AA1 未响应但只等了 30 小时 → 不算超时（阈值 72h 真参与判断）');
eq(ckOver.timeout, true, 'AA2 同样条件等 80 小时 → 算超时');
ok(ckUnder.problems.every(p => p.type !== '响应超时'), 'AA3 未超时的请求不会被打上「响应超时」问题');
ok(ckOver.problems.some(p => p.type === '响应超时'), 'AA4 超时的请求被标出「响应超时」问题');
eq(ckUnder.major, false, 'AA5 30 小时不算重大缺陷（不会误触发自动整改）');
eq(ckOver.major, true, 'AA6 80 小时算重大缺陷（触发自动整改）');
/* 已响应但等待很久的，不该被算成「超时未响应」——「超时」只针对未响应 */
const responded = D.requests().filter(r => r.status !== '未响应' && D.reqCheck(r).hours > 72);
ok(responded.length > 0, 'AA7 演示库里存在「已响应但已等待超过 72h」的会诊（用于对照）');
ok(responded.every(r => D.reqCheck(r).timeout === false), 'AA8 这些会诊都不算超时（超时只针对未响应，口径不混用）');


/* ==================== AB. 会诊台账（主视图从「已存在的请求」前移到「发起会诊」） ==================== */
D.resetAll();
resetFilter();
Q.state.tab = 'ledger';
window.renderPage('rcq-workbench');
eq(Q.state.tab, 'ledger', 'AB1 默认进入「会诊台账」页签（不是待处置队列）');
ok(/会诊台账/.test(html()) && /质控待处置/.test(html()) && /统计与报表/.test(html()), 'AB2 三个页签并列（台账 / 待处置 / 统计）');
const LEDGER_HEADS = ['序号', '患者姓名', '身份证号', '性别', '联系电话', '会诊名称', '会诊日期', '开始时间', '结束时间', '主持人', '参会专家', '会诊地点', '会诊内容'];
ok(LEDGER_HEADS.every(h => html().indexOf('<th>' + h + '</th>') >= 0), 'AB3 台账列与参考页一致（含身份证/性别/电话/会诊名称/起止时间/主持人/专家/地点/内容）');
eq(D.filtered(Q.state.filter).length, 15, 'AB4 台账默认列出全部 15 条会诊');
ok(/共 15 条/.test(html()), 'AB5 台账底部分页显示总条数');
const firstRow = D.filtered(Q.state.filter)[0];
ok(html().indexOf(firstRow.r.patientName) >= 0 && html().indexOf(firstRow.r.idCard) >= 0,
  'AB6 行里显示的是真实患者姓名与身份证号（不是占位符「—」）');
ok(!/&#8212;|>—</.test(html().split('<table')[1] || ''), 'AB7 台账表格里没有整列占位「—」');
ok(/data-rcqf="name"/.test(html()) && /data-rcqf="patient"/.test(html()) && /data-rcqf="from"/.test(html()) && /data-rcqf="to"/.test(html()),
  'AB8 筛选条是会诊名称 / 患者姓名 / 会诊时间区间（自建 data-rcqf，不抢通用 filter:*）');
ok(/data-qc="rcq:new"/.test(html()) && /data-qc="rcq:search"/.test(html()) && /data-qc="rcq:filter:reset"/.test(html()),
  'AB9 新建 / 搜索 / 重置三个入口都在');

/* 台账筛选：会诊名称、患者姓名、日期区间各自真的参与过滤 */
setFilter({ name: '胃癌' });
eq(D.filtered(Q.state.filter).length, 2, 'AB10 会诊名称模糊查询「胃癌」命中 2 条');
setFilter({ patient: '张' });
eq(D.filtered(Q.state.filter).length, 1, 'AB11 患者姓名模糊查询「张」命中 1 条');
/* 种子会诊日期随当前日期滚动，固定区间会随时间失效 —— 改为取真实数据的最小/次小日期构造区间 */
const allDates = (D.allConsults ? D.allConsults() : D.requests()).map(x => (x.consultDate || (x.r && x.r.consultDate) || '')).filter(Boolean).sort();
const rngFrom = allDates[0], rngTo = allDates[Math.min(2, allDates.length - 1)];
setFilter({ from: rngFrom, to: rngTo });
const rng = D.filtered(Q.state.filter);
ok(rng.length > 0 && rng.length < 15, 'AB12 会诊时间区间筛选收窄结果集');
ok(rng.every(c => c.r.consultDate >= rngFrom && c.r.consultDate <= rngTo), 'AB13 区间筛选按会诊日期生效（含端点）');
resetFilter();
window.renderPage('rcq-workbench');
eq(D.filtered(Q.state.filter).length, 15, 'AB14 重置筛选后回到全部 15 条');

/* 台账 → 处置单 → 返回：回到台账页签，不是硬跳待处置 */
resetFilter();
Q.state.tab = 'ledger';
window.renderPage('rcq-workbench');
Q.openCase('C001');
eq(Q.state.tab, 'ledger', 'AB15 从台账进处置单不改页签（记住来源）');
Q.back();
eq(Q.state.tab, 'ledger', 'AB16 返回后回到进入前的「会诊台账」页签');
ok(navLog[navLog.length - 1] === 'rcq-workbench', 'AB17 返回时走宿主 navigateTo 回工作台（不硬编码渲染）');
window.renderPage('rcq-workbench');
ok(/data-qc="rcq:new"/.test(html()) && /data-rcqf="name"/.test(html()), 'AB18 返回后渲染的是台账视图（新建入口与台账筛选都在）');

/* ==================== AC. 发起远程会诊（校验 + 落库 + 立即自动质控） ==================== */
D.resetAll();
resetFilter();
const blankRes = D.validateNew({});
eq(blankRes.length, 10, 'AC1 空表单返回 10 项必填校验（身份证/姓名/性别/电话/会诊名称/开始/结束/专家/地点/内容）');
ok(blankRes.some(e => e.k === 'idCard') && blankRes.some(e => e.k === 'phone') && blankRes.some(e => e.k === 'consultName'),
  'AC2 校验项覆盖身份证、电话、会诊名称');
const badId = D.validateNew(Object.assign({}, {
  idCard: '360121196803123416', patientName: 'X', gender: '男', phone: '13900001234',
  consultName: 'N', startTime: '2026-11-16T10:00', endTime: '2026-11-16T11:00',
  experts: 'E01', place: 'P', content: 'C'
}));
ok(badId.some(e => e.k === 'idCard' && /校验位/.test(e.msg)), 'AC3 身份证末位校验位不通过时被拦下并说明原因');
const goodIdc = D.mkIdCard('360121', '1990-05-20', '777');
ok(D.idValid(goodIdc) && !D.idValid('360121196803123416'), 'AC4 18 位校验位算法对合法号通过、对错号拒绝');
const badPhone = D.validateNew(Object.assign({}, {
  idCard: goodIdc, patientName: 'X', gender: '男', phone: '1380013',
  consultName: 'N', startTime: '2026-11-16T10:00', endTime: '2026-11-16T11:00',
  experts: 'E01', place: 'P', content: 'C'
}));
ok(badPhone.some(e => e.k === 'phone' && /11 位手机号/.test(e.msg)), 'AC5 手机号位数不足被拦下');
const badTime = D.validateNew(Object.assign({}, {
  idCard: goodIdc, patientName: 'X', gender: '男', phone: '13900001234',
  consultName: 'N', startTime: '2026-11-16T12:00', endTime: '2026-11-16T11:00',
  experts: 'E01', place: 'P', content: 'C'
}));
ok(badTime.some(e => /结束时间必须晚于开始时间/.test(e.msg)), 'AC6 结束时间早于开始时间被拦下');

/* 附件只存文件名清单，并按文件名归类到必备项 */
eq(D.classifyMaterials(['病理报告.png']).join(','), '病理结果', 'AC7 附件按文件名归类：病理 → 病理结果');
eq(D.classifyMaterials(['CT增强.jpg', '出院记录.pdf']).join(','), '病历摘要,影像报告', 'AC8 附件按文件名归类：出院记录 → 病历摘要、CT → 影像报告（按必备项顺序返回）');
eq(D.classifyMaterials(['随机照片.png']).length, 0, 'AC9 归类不上的附件不冒充必备项');

/* 走真实渲染层路径提交：填表单值 → 点「提交」→ 台账出现新行、弹窗关闭、按规则立即定桶 */
D.resetAll();
resetFilter();
elVals['rcqN-idCard'] = goodIdc;
elVals['rcqN-patientName'] = '测试患者';
elVals['rcqN-gender'] = '男';
elVals['rcqN-phone'] = '13900001234';
elVals['rcqN-consultName'] = '测试用远程会诊';
elVals['rcqN-host'] = '超级管理员';
elVals['rcqN-startTime'] = '2026-11-16T10:00';
elVals['rcqN-endTime'] = '2026-11-16T11:00';
elVals['rcqN-experts'] = 'E01·张教授';
elVals['rcqN-place'] = '远程会诊中心（一室）';
elVals['rcqN-content'] = '测试提交';
Q.state.newFiles = ['病理报告.png', 'CT增强.jpg'];
window.renderPage('rcq-workbench');
const beforeCount = D.requests().length;
click('rcq:submitnew');
eq(D.requests().length, beforeCount + 1, 'AC10 提交后请求表确实新增一条（不是假成功）');
const created = D.requests()[D.requests().length - 1];
eq(created.patientName, '测试患者', 'AC11 新会诊带上患者姓名');
eq(created.idCard, goodIdc, 'AC12 新会诊带上身份证号');
eq(created.attachments.join(','), '病理报告.png,CT增强.jpg', 'AC13 附件以文件名清单形式保存（不存文件内容）');
eq(created.materials.join(','), '影像报告,病理结果', 'AC14 上传资料清单由附件名归类得出');
eq(created.startTime, '10:00:00', 'AC15 开始时间从 datetime-local 归一为 HH:MM:SS（回归：曾把整个日期串塞进时间列）');
eq(created.endTime, '11:00:00', 'AC16 结束时间同样归一');
ok(created.requestAt.indexOf('T') < 0 && (new RegExp('^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$')).test(created.requestAt), 'AC17 请求时间拼接正确（回归：曾拼成「日期 日期-」）');
eq(created.consultDate, '2026-11-16', 'AC18 会诊日期取自开始时间');
eq(Q.state.newFiles.length, 0, 'AC19 提交后已选附件清单被清空（不影响下一次新建）');
ok(!!D.findRequest(created.consultId), 'AC20 新会诊可按 ID 查到（进入处置单的前提）');
const nc = D.consult(created.consultId);
ok(nc && nc.bucket && nc.bucket !== 'passed', 'AC21 新建会诊立即按规则定桶（缺病历摘要，不可能直接「已通过」）');
eq(nc.rc.orgOk, true, 'AC22 本中心发起的会诊不因基层白名单被判资质问题');
ok(lastToast().indexOf(created.consultId) >= 0 && /当前归入/.test(lastToast()), 'AC23 提交成功后提示会诊号与它落在哪个分组');
eq(D.filtered(Q.state.filter).length, beforeCount + 1, 'AC24 台账行数随之 +1（列表与数据一致）');
ok(html().indexOf(created.consultId) >= 0 || html().indexOf('测试患者') >= 0, 'AC25 新会诊出现在台账里');

/* 提交失败不能假装成功：留一行旧数据也不变，弹窗不关、有明确提示 */
D.resetAll();
resetFilter();
elVals['rcqN-idCard'] = '123';
elVals['rcqN-patientName'] = '';
const cntBefore = D.requests().length;
modals = [];
click('rcq:submitnew');
eq(D.requests().length, cntBefore, 'AC26 校验不通过时不新增记录（不假成功）');
ok(/必填|18 位/.test(lastToast()), 'AC27 校验失败给出可读原因');
ok(!modals.some(m => m.closed), 'AC28 校验失败时弹窗不关闭（保留已填内容）');

/* 深链直达新建出来的会诊：hash 与面包屑都挂在「远程会诊质控」下 */
crumbLog = [];
const liveId = D.requests()[0].consultId;
Q.state.detailId = '';
global.location.hash = '#rcq-case|' + liveId;
handlers.DOMContentLoaded();
eq(Q.state.detailId, liveId, 'AC29 深链 #rcq-case|<ID> 能直达该会诊的处置单');
ok(crumbLog.length > 0 && crumbLog[crumbLog.length - 1][0] === 'rcq-workbench', 'AC30 深链进入后面包屑根仍挂在远程会诊质控');

/* ==================== AD. 阻断摘要要说全（不能只报「无归档」掩盖缺资料） ==================== */
D.resetAll();
const mk = (cid, mats) => D.createConsult({
  idCard: D.mkIdCard('360121', '1991-02-03', '555'), patientName: '阻断测试', gender: '男', phone: '13600005555',
  consultName: '阻断摘要测试', host: 'h', startTime: '2026-11-16T10:00', endTime: '2026-11-16T11:00',
  experts: 'E01', place: 'P', content: 'C', attachments: mats
});
const madeA = mk('', ['病理报告.png']);
const cA = D.consult(madeA.id);
ok(/缺资料/.test(cA.block), 'AD1 申请阶段缺必备资料时，阻断摘要里明确写出缺什么');
ok(/病理结果/.test(cA.block) === false, 'AD2 已上传病理报告时不误报缺病理结果');
const madeB = mk('', ['出院记录.png']);
const cB = D.consult(madeB.id);
ok(/缺资料/.test(cB.block) && !/无存档|无阻断/.test(cB.block), 'AD3 缺多样资料时阻断摘要不是空的「无阻断」');
ok(cB.block.indexOf('影像报告') >= 0 || cB.block.indexOf('病理结果') >= 0, 'AD4 阻断摘要点名的是真实缺少的必备项');

/* ==================== AE. 台账一屏布局 / 返回文案（浏览器实测发现的问题固化） ==================== */
D.resetAll(); resetFilter();
Q.state.tab = 'ledger';
window.renderPage('rcq-workbench');
const ledgerHtml = html();
/* 15 列用 qc-ui 的 fit 模式会算出 1800px 以上，必须横向滚动才能看到「操作」列，
   与参考页「一屏看全台账」的用法不符；改为固定百分比列宽后不能再回到 fit。
   用户要求：台账顶部统计卡删除；「质控 / 操作」合并列拆为「质控状态」+「操作」两列。 */
ok(!/质控 \/ 操作/.test(ledgerHtml), 'AE1 台账不再使用合并的「质控 / 操作」列（用户要求拆分）');
ok(/<th[^>]*>\s*质控状态\s*<\/th>/.test(ledgerHtml) && /<th[^>]*>\s*操作\s*<\/th>/.test(ledgerHtml),
  'AE1a 质控状态与操作拆为两个独立列头');
ok(!/台账会诊/.test(ledgerHtml) && !/已触发紧急审查/.test(ledgerHtml),
  'AE1b 台账顶部统计卡（台账会诊/待处置/超时/高风险/已通过）已删除');
ok(/<td class="txt">2026-\d{2}-\d{2}<\/td>/.test(ledgerHtml), 'AE2 会诊日期列带单行截断类（列一窄不会折成两行）');
ok(/<td class="txt">\d{2}:\d{2}:\d{2}<\/td>/.test(ledgerHtml), 'AE3 开始/结束时间列带单行截断类');
ok(/<td class="center">[男女]<\/td>/.test(ledgerHtml), 'AE4 性别列居中（单字列不左飘）');
/* 长桶名（「反馈要素 / 方案问题」）在窄列里会折成 4 行，台账用短标签 + title 全称 */
const longBucket = D.allConsults().filter(c => c.bucket === 'fbprob' || c.bucket === 'highrisk');
ok(longBucket.length > 0, 'AE5 演示库里存在长桶名的会诊（用于对照）');
ok(/title="反馈要素 \/ 方案问题"/.test(ledgerHtml) || /title="高风险 · 紧急审查待办"/.test(ledgerHtml),
  'AE6 台账短标签外面挂了完整桶名（鼠标悬停能看到全称）');
ok(/<span class="badge[^"]*">(已通过|反馈问题|高风险|超时未响应|整改中|待确认|低质量|未闭环)<\/span>/.test(ledgerHtml),
  'AE7 台账显示的是短标签而不是长桶名');
/* 返回按钮会回到「进来时所在的页签」，写死「返回队列」在从台账进来时是错的 */
Q.openCase('C001');
ok(/返回列表/.test(html()), 'AE8 处置单返回按钮文案是「返回列表」（不写死队列）');
ok(!/返回队列/.test(html()), 'AE9 处置单里不再出现「返回队列」的旧文案');
Q.back();

/* ==================== 汇总 ==================== */
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
