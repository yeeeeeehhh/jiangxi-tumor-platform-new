/* 登记质控对账 ▸ 错卡对账 · 操作列与工单状态（离线回归）

   用 linkedom + vm 载入真实 qc-badcard-pool.js / card-audit-ticket.js，不启动浏览器。
   覆盖三条当前契约：
     ① 操作列三态：无单「审核」（派单）/ 在途「审核中」（工单详情）/ 结单「已核实」
     ② 「审核中」打开的是整改工单详情，不是处理任务窗口（处理任务只在「我的待办 ▸ 去处理」）
     ③ 处理结果不落盘：提交后刷新一律回到「待处理」，见 stripProcessing

   顺序要求：只读检查全部先跑，会改库的放最后。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'card-audit-ticket.js'), 'utf8');

/* 每轮检查都重建一个干净上下文：模块在加载期就会 load() + mixDemoData()，
   共用上下文会让前一项的状态变更污染后一项断言。 */
function boot() {
  const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
  const store = new Map();
  if (boot.keepStore) boot.keepStore.forEach((v, k) => store.set(k, v));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    key: (i) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };
  const window = { document, console, localStorage, setTimeout, clearTimeout, location: { hash: '' } };
  window.window = window;
  const context = vm.createContext({
    window, document, console, localStorage, setTimeout, clearTimeout,
    Date, JSON, Math, Object, Array, String, Number, Boolean, RegExp, Error,
    userData: [
      { id: 1, account: 'admin', name: '管理员', gender: '男', region: '南昌市', org: '江西省疾控中心', dept: '肿瘤登记科', status: 'enabled', role: 'ALL', roleName: '系统管理员' },
      { id: 2, account: 'jxzlyy', name: '刘芳', gender: '女', region: '南昌市', org: '江西省肿瘤医院', dept: '肿瘤登记室', status: 'enabled', role: 'HOSPITAL', roleName: '医院' },
      { id: 3, account: 'ncu1h', name: '陈海', gender: '男', region: '南昌市', org: '南昌大学第一附属医院', dept: '病案统计室', status: 'enabled', role: 'HOSPITAL', roleName: '医院' }
    ],
    regionData: [{ name: '江西省', children: [{ name: '南昌市', children: [{ name: '东湖区' }, { name: '章贡区' }] }] }],
    hospitalData: [
      { id: 'H1', name: '江西省肿瘤医院', province: '江西省', city: '南昌市', district: '东湖区', status: 'enabled' },
      { id: 'H2', name: '南昌市中心医院', province: '江西省', city: '南昌市', district: '东湖区', status: 'enabled' },
      { id: 'H3', name: '赣州市中心医院', province: '江西省', city: '赣州市', district: '章贡区', status: 'enabled' }
    ],
    reportCardListData: []
  });
  context.globalThis = context;
  window.__currentUser = { account: 'admin' };
  window.__QC_PERMS__ = [{ role: '系统管理员', view: true, export: true, update: true, resolve: true, config: true }];
  window.QC_HUB = { state: { role: '系统管理员' } };
  for (const f of ['qc-badcard-pool.js', 'card-audit-ticket.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), context, { filename: f });
  }
  return { window, document, localStorage, store, CAT: window.CAT };
}

const results = [];
function check(name, fn) {
  try {
    const note = fn();
    results.push('PASS ' + name + (note ? '  [' + note + ']' : ''));
  } catch (e) {
    results.push('FAIL ' + name + '  -> ' + (e && e.message ? e.message : e));
  }
}
function closeModals(document) {
  try { document.querySelectorAll('.cat-overlay').forEach((o) => o.remove()); } catch (e) {}
}

/* ---------------- 1. 只读检查 ---------------- */

check('CAT 已注册且导出对账融合接口', () => {
  const { CAT } = boot();
  assert.ok(CAT, 'window.CAT 未注册');
  for (const k of ['rowActionHtml', 'renderTodoBlock', 'cardAuditStatus', 'cardHandleStatus', 'cardAuditTime', 'renderTodoPage', 'todoCount', 'openDispatch', 'openTicket']) {
    assert.equal(typeof CAT[k], 'function', '缺导出 ' + k);
  }
  return '导出 9 项齐全';
});

check('演示数据：8 张错卡铺开四种状态（无单 / 待处理 / 待复核 / 已结单）', () => {
  const { CAT } = boot();
  const byCard = {};
  CAT.tickets().forEach((t) => { byCard[t.cardId] = t; });
  assert.equal(Object.keys(byCard).length, 4, '应有 4 张演示单（无单的那几张不进库），实际 ' + Object.keys(byCard).length);
  assert.equal(byCard['JX-2026-000091'], undefined, '000091 应无工单');
  assert.equal((byCard['JX-2026-000133'] || {}).stage, 'pending', '000133 应待处理');
  assert.equal((byCard['JX-2026-000141'] || {}).stage, 'done', '000141 应已结单');
  assert.equal((byCard['JX-2026-000141'] || {}).auditStatus, '通过', '000141 审核状态应为通过');
  assert.match(CAT.rowActionHtml('JX-2026-000141'), /已核实/, '000141 操作列应为「已核实」');
  assert.equal((byCard['JX-2026-000093'] || {}).stage, 'reviewing', '000093 应待复核');
  assert.equal((byCard['JX-2026-000118'] || {}).stage, 'done', '000118 应已结单');
  /* 2026-12-21 新增的无单卡：操作列应为「审核」（可派单） */
  for (const card of ['JX-2026-000145', 'JX-2026-000152', 'JX-2026-000158']) {
    assert.equal(byCard[card], undefined, card + ' 应无工单');
    const h = CAT.rowActionHtml(card);
    assert.match(h, /data-cat="cat:dispatch"/, card + ' 应渲染派单按钮: ' + h);
    assert.match(h, />审核</, card + ' 文案应为「审核」: ' + h);
  }
  /* 待复核 / 已结单 两单要带完整处理结果，弹窗里才看得出「已处理」 */
  const rev = byCard['JX-2026-000093'];
  assert.ok(rev.fixResult, '待复核单应有处理结果');
  assert.ok((rev.rectifications || []).length, '待复核单应有整改记录');
  const done = byCard['JX-2026-000118'];
  assert.equal(done.auditStatus, '通过', '已结单的审核状态应为「通过」');
  assert.ok(done.closedAt, '已结单应有 closedAt');
  assert.ok((done.log || []).some((l) => l.action === '复核通过并结单'), '已结单应有结单日志');
  /* 待处理单不应带处理结果 */
  const pend = byCard['JX-2026-000133'];
  assert.equal(pend.fixResult || '', '', '待处理单不应带处理结果');
  assert.equal((pend.rectifications || []).length, 0, '待处理单不应带整改记录');
  return 'pending ×1 / reviewing ×1 / done ×2，无单 ×4';
});

check('§2.5 操作列三态齐全：审核 / 审核中 / 已核实', () => {
  const { CAT } = boot();
  /* 无单行 → 审核（派单） */
  const h091 = CAT.rowActionHtml('JX-2026-000091');
  assert.match(h091, /data-cat="cat:dispatch"/, '无单行应渲染派单按钮: ' + h091);
  assert.match(h091, />审核</, '文案应为「审核」: ' + h091);
  /* 在途行（待处理 / 待复核）→ 审核中，开整改工单详情 */
  for (const card of ['JX-2026-000133', 'JX-2026-000093']) {
    const h = CAT.rowActionHtml(card);
    assert.match(h, /data-cat="cat:open-detail"/, card + ' 应开整改工单详情: ' + h);
    assert.match(h, /审核中/, card + ' 文案应为「审核中」: ' + h);
  }
  /* 已结单 → 已核实，同样开整改工单详情 */
  const h118 = CAT.rowActionHtml('JX-2026-000118');
  assert.match(h118, /data-cat="cat:open-detail"/, '已核实应可点开工单详情: ' + h118);
  assert.match(h118, /已核实/, '结单后文案应为「已核实」: ' + h118);
  return '三态同页可见';
});

check('「审核中」打开整改工单详情，不弹处理任务窗口', () => {
  const { CAT, document } = boot();
  const t = CAT.tickets().filter((x) => x.cardId === 'JX-2026-000133')[0];
  /* 000133 的处理人就是当前登录人（PLAN 里 handler: me），
     即「即使我是处理人，从错卡对账点进来也必须是详情」。 */
  assert.equal(t.handler.account, 'admin', '前置条件：000133 处理人应为当前登录人');
  const btn = document.createElement('button');
  btn.setAttribute('data-cat', 'cat:open-detail');
  btn.setAttribute('data-id', t.id);
  document.body.appendChild(btn);
  btn.click();
  const m = document.querySelector('.cat-modal');
  assert.ok(m, '工单详情未渲染');
  const html = m.innerHTML;
  assert.ok(!m.querySelector('[data-cat="cat:submit"]'), '不应出现「提交处理结果」按钮（那是处理任务窗口）');
  assert.ok(!m.querySelector('[data-cat="cat:edit-source"]'), '不应出现「去修改数据」入口');
  assert.match(html, /进度/, '详情应有「进度」区块');
  closeModals(document);
  return '详情视图（进度 / 整改记录 / 审核记录），无处理入口';
});

/* 真实派单工单（非演示）：stripProcessing 只作用于这类工单。
   卡片必须选错卡池之外的（091/093/118/133 会被 retireLegacyTickets 一次性撤销），
   否则测的就不是 strip，而是存量清理。 */
function realTicket(card) {
  return {
    id: 'WO-REAL-1', cardId: card || 'JX-2026-000777', cardName: '张伟', cardOrg: '江西省肿瘤医院', cardRegion: '南昌市东湖区',
    issue: '真实派单的问题', verdict: '需核实修改', auditStatus: '驳回', machineStatus: '警告',
    stage: 'reviewing',
    creator: { account: 'admin', name: '管理员', role: '系统管理员', org: '江西省疾控中心' },
    handler: { account: 'jxzlyy', name: '刘芳', role: '医院', org: '江西省肿瘤医院' },
    reviewer: { account: 'admin', name: '管理员', role: '系统管理员', org: '江西省疾控中心' },
    createdAt: '2026-12-01 09:00:00', updatedAt: '2026-12-01 10:00:00',
    acceptedAt: '', submittedAt: '2026-12-01 10:00:00', closedAt: '',
    round: 0, baseVersion: 1, baseSourceVersion: 1,
    submitVersion: 'V2', submitCheck: '',
    fixResult: '已更正', fixNote: '真实处理说明',
    rectifications: [{ ver: 'V2', at: '2026-12-01 10:00:00', by: '刘芳', reason: '提交处理结果：已更正', ticketBase: 'V1' }],
    log: [
      { action: '派单', by: '管理员', role: '系统管理员', org: '江西省疾控中心', time: '2026-12-01 09:00:00', note: '发起审核' },
      { action: '提交处理结果', by: '刘芳', role: '医院', org: '江西省肿瘤医院', time: '2026-12-01 10:00:00', note: '已更正' }
    ]
  };
}
function ticketByCard(CAT, card) {
  return CAT.tickets().filter((x) => x.cardId === card)[0] || null;
}

check('§4.8 整改记录：4 列表头（派单基线已删）+ 处理结果 KV 已删', () => {
  const { CAT, document } = boot();
  /* 待处理单（无处理结果）→ 整改记录空态 */
  const pend = ticketByCard(CAT, 'JX-2026-000133');
  assert.ok(pend, '缺待处理演示单');
  CAT.openTicket(pend.id);
  let m = document.querySelector('.cat-modal');
  assert.ok(m, '工单详情未渲染');
  assert.match(m.innerHTML, /整改记录/, '缺少整改记录区块');
  assert.match(m.innerHTML, /暂无数据修改/, '待处理单应显示整改记录空态');
  closeModals(document);

  /* 待复核单（有处理结果）→ 四个列头在（派单基线已删），处理结果 KV 已删 */
  const rev = ticketByCard(CAT, 'JX-2026-000093');
  assert.ok(rev && rev.fixResult, '缺带处理结果的待复核演示单');
  CAT.openTicket(rev.id);
  m = document.querySelector('.cat-modal');
  const body = m.querySelector('.cat-modal-body');
  const headers = Array.from(body.querySelectorAll('table.cat-tbl thead th')).map((x) => x.textContent.trim());
  assert.deepEqual(headers, ['版本', '修改时间', '操作人', '修改内容'], '整改记录应为 4 列（派单基线已删），实际 ' + JSON.stringify(headers));
  /* 处理结果 KV 三项已按用户要求删除（处理状态与提交时间仍在「处理人」区） */
  const kvText = Array.from(body.querySelectorAll('.cat-kv')).map((x) => x.textContent).join('|');
  assert.ok(kvText.indexOf('提交时间') < 0, '「提交时间」KV 应已删除');
  assert.ok(kvText.indexOf('提交版本') < 0, '「提交版本」应已删除');
  assert.ok(!/处理说明：/.test(body.textContent), '「处理说明」摘要应已删除');
  closeModals(document);
  return '4 列表头（派单基线已删），处理结果 KV 已删';
});

check('流转记录已整块删除（2026-12-04 用户要求）', () => {
  const { CAT, document } = boot();
  /* 已结单演示单日志最全，若还会渲染时间线这里必现 */
  const t = ticketByCard(CAT, 'JX-2026-000118');
  assert.ok(t && (t.log || []).length >= 3, '前置条件：已结单单应有 ≥3 条日志');
  CAT.openTicket(t.id);
  const m = document.querySelector('.cat-modal');
  const body = m.querySelector('.cat-modal-body');
  const titles = Array.from(body.querySelectorAll('.cat-sec-title')).map((x) => x.childNodes[0].textContent.trim());
  assert.equal(titles.indexOf('流转记录'), -1, '不应再有「流转记录」区块，实际 ' + JSON.stringify(titles));
  assert.equal(body.querySelectorAll('.cat-timeline').length, 0, '不应再渲染时间线容器');
  assert.equal(body.querySelectorAll('.cat-tl-item').length, 0, '不应再渲染时间线节点');
  /* log 数据本身仍保留（工单记录 / 导出要用） */
  assert.ok((t.log || []).length >= 3, 't.log 数据不应被删');
  closeModals(document);
  return '区块已删，t.log 仍保留 ' + t.log.length + ' 条';
});

check('§4.9 待复核：复核意见输入 + 两个按钮，只读摘要已删、按钮在页脚', () => {
  const { CAT, document } = boot();
  /* 000093：stage=reviewing、reviewer=当前登录人、handler 是别人（处理人不能复核自己的单） */
  const t = ticketByCard(CAT, 'JX-2026-000093');
  assert.ok(t, '缺待复核演示单');
  assert.equal(t.stage, 'reviewing', '前置条件：000093 应待复核');
  assert.equal(t.reviewer.account, 'admin', '前置条件：复核人应为当前登录人');
  assert.notEqual(t.handler.account, 'admin', '前置条件：处理人不能是复核人');
  CAT.openTicket(t.id);
  const m = document.querySelector('.cat-modal');
  const body = m.querySelector('.cat-modal-body');
  const foot = m.querySelector('.cat-modal-foot');
  /* 复核意见输入还在 */
  assert.ok(m.querySelector('[data-cat="cat:reviewNote"]'), '缺少 cat:reviewNote 输入框');
  assert.match(body.textContent, /复核意见/, '缺少复核意见标签');
  /* 「复核」只读摘要（处理结果 / 处理说明 / 提交版本）已按用户要求删除 */
  assert.ok(!/提交版本/.test(body.textContent), '复核只读摘要应已删除');
  assert.ok(!/处理说明：/.test(body.textContent), '复核只读摘要应已删除');
  /* 两个动作按钮在页脚，且紧挨关闭 */
  const footBtns = Array.from(foot.querySelectorAll('button'));
  assert.ok(foot.querySelector('[data-cat="cat:reject"]'), '页脚缺少「退回处理」');
  assert.ok(foot.querySelector('[data-cat="cat:approve"]'), '页脚缺少「复核通过并结单」');
  assert.equal(footBtns[footBtns.length - 1].textContent.trim(), '关闭', '「关闭」应是页脚最后一个按钮');
  assert.equal(footBtns[0].textContent.trim(), '退回处理', '「退回处理」应在页脚最前');
  /* 正文字里不应再有这两个按钮 */
  assert.ok(!body.querySelector('[data-cat="cat:approve"]'), '正文不应再有复核按钮');
  closeModals(document);
  return '按钮在页脚：' + footBtns.map((b) => b.textContent.trim()).join(' / ');
});

check('版式顺序：进度置顶 → 审核状态(含意见) → 整改记录 → 审核记录', () => {
  const { CAT, document } = boot();
  const t = ticketByCard(CAT, 'JX-2026-000093');
  CAT.openTicket(t.id);
  const m = document.querySelector('.cat-modal');
  const body = m.querySelector('.cat-modal-body');
  const titles = Array.from(body.querySelectorAll('.cat-sec-title')).map((x) =>
    x.childNodes[0].textContent.trim()
  );
  /* 期望顺序（处理人块 / 流转记录 / 改派 / 审核人信息均已被用户要求删除）：
     报错信息 → 进度 → 审核状态 → 整改记录 → 审核记录 */
  const expect = ['报错信息', '进度', '审核状态', '整改记录', '审核记录'];
  const got = titles.filter((x) => expect.indexOf(x) >= 0 || ['处理人', '改派处理人', '流转记录'].indexOf(x) >= 0);
  assert.deepEqual(got, expect, '区块顺序不符，实际 ' + JSON.stringify(got));
  /* 审核意见必须在「审核状态」块内 */
  const statusSec = Array.from(body.querySelectorAll('.cat-sec')).find(
    (s) => s.querySelector('.cat-sec-title') && /^审核状态/.test(s.querySelector('.cat-sec-title').textContent)
  );
  assert.ok(statusSec, '缺审核状态块');
  assert.match(statusSec.textContent, /审核意见/, '审核意见应在审核状态块内');
  closeModals(document);
  return got.join(' → ');
});

/* ---------------- 2. 写操作检查 ---------------- */

check('处理结果不落盘：save() 写入的内容已 strip', () => {
  const { window, localStorage } = boot();
  const internal = window.__CAT_INTERNAL__;
  assert.ok(internal && internal.save, '缺少 __CAT_INTERNAL__.save（测试钩子变了）');
  /* 用真实派单工单（非演示），否则会被 isDemoTicket 豁免 */
  internal.DB.tickets.push(realTicket());
  internal.save();
  const saved = JSON.parse(localStorage.getItem('card-audit-ticket-v1'));
  const s = saved.tickets.filter((x) => x.id === 'WO-REAL-1')[0];
  assert.ok(s, '真实工单未落盘');
  assert.equal(s.stage, 'pending', '落盘 stage 应回落 pending，实际 ' + s.stage);
  assert.equal(s.fixResult || '', '', '落盘不应带 fixResult');
  assert.equal(s.fixNote || '', '', '落盘不应带 fixNote');
  assert.equal(s.submittedAt || '', '', '落盘不应带 submittedAt');
  assert.equal(s.submitVersion || '', '', '落盘不应带 submitVersion');
  assert.equal((s.rectifications || []).length, 0, '落盘不应带整改记录');
  assert.ok(!(s.log || []).some((l) => l.action === '提交处理结果'), '落盘日志不应含「提交处理结果」');
  /* 派单基础数据必须保留 */
  assert.ok(s.handler && s.handler.account, 'handler 应保留（派单基础数据 + 待办数据源）');
  assert.ok(s.issue, '审核意见应保留');
  assert.equal(s.auditStatus, '驳回', '审核状态应保留');
  /* 内存态不受影响：本页正在办的处理结果还在，只是不落盘 */
  const mem = internal.DB.tickets.filter((x) => x.id === 'WO-REAL-1')[0];
  assert.equal(mem.stage, 'reviewing', '内存里的处理结果不应被 save() 抹掉');
  assert.equal(mem.fixResult, '已更正', '内存里的 fixResult 不应被抹掉');
  return '落盘 stage=pending，内存仍 reviewing';
});

check('处理结果不落盘：预置的真实工单遗留数据在加载时被还原', () => {
  const t = realTicket();
  boot.keepStore = new Map([['card-audit-ticket-v1', JSON.stringify({ tickets: [t] })]]);
  const second = boot();
  boot.keepStore = null;
  const r = second.CAT.tickets().filter((x) => x.id === 'WO-REAL-1')[0];
  assert.ok(r, '真实工单未加载');
  assert.equal(r.stage, 'pending', '加载后 stage 应回落 pending，实际 ' + r.stage);
  assert.equal(r.fixResult || '', '', '加载后不应有 fixResult');
  assert.equal(r.submittedAt || '', '', '加载后不应有 submittedAt');
  assert.equal((r.rectifications || []).length, 0, '加载后不应有整改记录');
  assert.deepEqual((r.log || []).map((l) => l.action), ['派单'], '加载后日志应只剩派单');
  return '遗留数据被还原为待处理';
});

check('演示单不被 strip：四种状态在刷新后仍然保持', () => {
  const t = realTicket();  /* 顺带确认真实单会被 strip */
  boot.keepStore = new Map([['card-audit-ticket-v1', JSON.stringify({ tickets: [t] })]]);
  const { CAT } = boot();
  boot.keepStore = null;
  const demo = ticketByCard(CAT, 'JX-2026-000118');
  assert.ok(demo, '已结单演示单丢失');
  assert.equal(demo.stage, 'done', '演示单结单态应保持，实际 ' + demo.stage);
  assert.ok(demo.fixResult, '演示单处理结果应保持');
  const rev = ticketByCard(CAT, 'JX-2026-000093');
  assert.equal(rev.stage, 'reviewing', '演示单待复核态应保持，实际 ' + rev.stage);
  return '演示单豁免 strip，真实单照常还原';
});

check('派单：弹窗渲染完整 + 填写意见后真正落库', () => {
  const { CAT, document } = boot();
  const before = CAT.tickets().length;
  /* 000091 是 PLAN 里「无工单」的那张，用它验派单 */
  CAT.openDispatch('JX-2026-000091');
  const m = document.querySelector('.cat-modal');
  assert.ok(m, '派单弹窗未渲染');
  assert.match(m.innerHTML, /cat:dispatch-ok/, '缺少「确定并派单」按钮');
  const ta = m.querySelector('[data-cat="cat:opinion"]');
  assert.ok(ta, '缺少 cat:opinion 输入框');
  ta.value = '离线验证：ICD-10 与病理不一致，请核对后更正。';
  m.querySelector('[data-cat="cat:dispatch-ok"]').click();
  closeModals(document);
  const after = CAT.tickets().length;
  assert.equal(after, before + 1, '派单未落库：应为 ' + (before + 1) + '，实际 ' + after);
  const created = ticketByCard(CAT, 'JX-2026-000091');
  assert.ok(created, '未生成 000091 的工单');
  assert.equal(created.stage, 'pending', '新工单应为待处理');
  assert.match(created.log[0].note, /^演示：/, '演示卡点的审核应标记为演示单');
  const rowNow = CAT.rowActionHtml('JX-2026-000091');
  assert.equal(rowNow.indexOf('cat:dispatch'), -1, '派单后不应再有派单按钮: ' + rowNow);
  assert.match(rowNow, /审核中/, '派单后文案应为「审核中」: ' + rowNow);
  return 'tickets ' + before + ' -> ' + after;
});

check('改派功能已整体删除（2026-12-04 用户要求）', () => {
  const { CAT, document } = boot();
  /* 三种阶段逐一确认：待处理（改派原本唯一可见的位置）/ 待复核 / 已完成 */
  for (const card of ['JX-2026-000133', 'JX-2026-000093', 'JX-2026-000118']) {
    const t = ticketByCard(CAT, card);
    assert.ok(t, card + ' 缺演示单');
    CAT.openTicket(t.id);
    const m = document.querySelector('.cat-modal');
    const body = m.querySelector('.cat-modal-body');
    assert.ok(!m.querySelector('[data-cat="cat:reassign-user"]'), card + ' 不应有「新处理人」下拉');
    assert.ok(!m.querySelector('[data-cat="cat:reassign-reason"]'), card + ' 不应有「改派原因」输入');
    assert.ok(!m.querySelector('[data-cat="cat:reassign"]'), card + ' 不应有「确认改派」按钮');
    assert.ok(body.textContent.indexOf('改派') < 0, card + ' 正文不应再出现「改派」二字');
    const titles = Array.from(body.querySelectorAll('.cat-sec-title')).map((x) => x.childNodes[0].textContent.trim());
    assert.equal(titles.indexOf('改派处理人'), -1, card + ' 不应有「改派处理人」区块');
    closeModals(document);
  }
  /* 撤销工单要保留（只删改派，不动撤销），且必须和复核按钮同在页脚 */
  const pend = ticketByCard(CAT, 'JX-2026-000133');
  CAT.openTicket(pend.id);
  const m2 = document.querySelector('.cat-modal');
  const cancelInFoot = !!m2.querySelector('.cat-modal-foot [data-cat="cat:cancel"]');
  const cancelInBody = !!m2.querySelector('.cat-modal-body [data-cat="cat:cancel"]');
  assert.ok(cancelInFoot, '「撤销工单」应在页脚');
  assert.ok(!cancelInBody, '「撤销工单」不应再留在正文');
  closeModals(document);
  return '三种阶段均无改派入口；撤销在页脚';
});

check('页脚按钮顺序：退回处理 → 复核通过并结单 → 撤销工单 → 关闭', () => {
  const { CAT, document } = boot();
  /* 待复核单：四个按钮全在（复核人=当前登录人，且有撤销权限 + 在途单） */
  const rev = ticketByCard(CAT, 'JX-2026-000093');
  assert.equal(rev.stage, 'reviewing', '前置条件：000093 应待复核');
  assert.equal(rev.reviewer.account, 'admin', '前置条件：复核人应为当前登录人');
  CAT.openTicket(rev.id);
  let m = document.querySelector('.cat-modal');
  let footBtns = Array.from(m.querySelectorAll('.cat-modal-foot button')).map((b) => b.textContent.trim());
  assert.deepEqual(footBtns, ['退回处理', '复核通过并结单', '撤销工单', '关闭'],
    '待复核页脚顺序不符，实际 ' + JSON.stringify(footBtns));
  /* 正文里不应再出现这三类动作按钮 */
  const body = m.querySelector('.cat-modal-body');
  for (const act of ['cat:reject', 'cat:approve', 'cat:cancel']) {
    assert.ok(!body.querySelector('[data-cat="' + act + '"]'), act + ' 不应留在正文');
  }
  closeModals(document);

  /* 待处理单：无复核按钮，剩「撤销工单 / 关闭」 */
  const pend = ticketByCard(CAT, 'JX-2026-000133');
  CAT.openTicket(pend.id);
  m = document.querySelector('.cat-modal');
  footBtns = Array.from(m.querySelectorAll('.cat-modal-foot button')).map((b) => b.textContent.trim());
  assert.deepEqual(footBtns, ['撤销工单', '关闭'], '待处理页脚顺序不符，实际 ' + JSON.stringify(footBtns));
  closeModals(document);

  /* 已完成单：只剩「关闭」 */
  const done = ticketByCard(CAT, 'JX-2026-000118');
  CAT.openTicket(done.id);
  m = document.querySelector('.cat-modal');
  footBtns = Array.from(m.querySelectorAll('.cat-modal-foot button')).map((b) => b.textContent.trim());
  assert.deepEqual(footBtns, ['关闭'], '已完成页脚应只有关闭，实际 ' + JSON.stringify(footBtns));
  closeModals(document);
  return '三种阶段页脚均正确';
});

check('§4.9 复核通过并结单 → 审核状态「通过」、工单已完成、操作列「已核实」', () => {
  const { CAT, document } = boot();
  const t = ticketByCard(CAT, 'JX-2026-000093');
  assert.ok(t, '缺待复核演示单');
  assert.equal(t.stage, 'reviewing', '前置条件：000093 应待复核');
  CAT.openTicket(t.id);
  const m = document.querySelector('.cat-modal');
  const approve = m.querySelector('[data-cat="cat:approve"]');
  assert.ok(approve, '待复核单应由复核人看到「复核通过并结单」');
  approve.click();
  closeModals(document);
  const after = ticketByCard(CAT, 'JX-2026-000093');
  assert.equal(after.stage, 'done', '结单后 stage 应为 done，实际 ' + after.stage);
  assert.equal(after.auditStatus, '通过', '结单后审核状态应为「通过」');
  assert.ok(after.closedAt, '结单后应有 closedAt');
  assert.match(CAT.rowActionHtml('JX-2026-000093'), /已核实/, '结单后操作列应为「已核实」');
  return 'stage=done auditStatus=通过';
});

check('存量清理：错卡池 4 张卡上的历史测试工单被撤销，让演示态铺得进来', () => {
  /* 复现用户现场：4 张卡各挂一张 12-03 遗留的真实工单（note 不是「演示：」） */
  const mk = (id, card, stage) => ({
    id, cardId: card, cardName: '测试', cardOrg: '机构', cardRegion: '南昌市',
    issue: '历史遗留', verdict: '需核实修改', auditStatus: '驳回', machineStatus: '错误',
    stage,
    creator: { account: 'nc-donghu', name: '登记处', role: '登记处 · 县级', org: '登记处' },
    handler: { account: 'jxzlyy', name: '刘芳', role: '医院', org: '江西省肿瘤医院' },
    reviewer: { account: 'nc-donghu', name: '登记处', role: '登记处 · 县级', org: '登记处' },
    createdAt: '2026-12-03 15:36:08', updatedAt: '2026-12-03 15:36:08',
    acceptedAt: '', submittedAt: '', closedAt: '', round: 0,
    baseVersion: 1, baseSourceVersion: 1, submitVersion: '', submitCheck: '',
    fixResult: '', fixNote: '', rectifications: [],
    log: [{ action: '派单', by: '登记处', role: '登记处 · 县级', org: '登记处', time: '2026-12-03 15:36:08', note: '指派给 刘芳' }]
  });
  boot.keepStore = new Map([['card-audit-ticket-v1', JSON.stringify({ tickets: [
    mk('WO-OLD-1', 'JX-2026-000091', 'pending'),
    mk('WO-OLD-2', 'JX-2026-000093', 'reviewing'),
    mk('WO-OLD-3', 'JX-2026-000118', 'pending'),
    mk('WO-OLD-4', 'JX-2026-000133', 'pending')
  ] })]]);
  const { CAT } = boot();
  boot.keepStore = null;

  /* 旧单全部转「已撤销」，且保留在库里可追溯（不删除） */
  for (const id of ['WO-OLD-1', 'WO-OLD-2', 'WO-OLD-3', 'WO-OLD-4']) {
    const t = CAT.tickets().filter((x) => x.id === id)[0];
    assert.ok(t, id + ' 不应被删除');
    assert.equal(t.stage, 'cancelled', id + ' 应被撤销，实际 ' + t.stage);
    assert.ok((t.log || []).some((l) => l.action === '撤销工单'), id + ' 应留下撤销日志');
  }
  /* 演示态顺利铺上：四态齐全（按「演示单」查，不能按卡查——卡上还留着已撤销的旧单） */
  const demoTicket = (card) => CAT.tickets().filter(
    (t) => t.cardId === card && /^演示：/.test(((t.log || [])[0] || {}).note || '')
  )[0];
  assert.equal(demoTicket('JX-2026-000133').stage, 'pending', '000133 应有待处理演示单');
  assert.equal(demoTicket('JX-2026-000093').stage, 'reviewing', '000093 应有待复核演示单');
  assert.equal(demoTicket('JX-2026-000118').stage, 'done', '000118 应有已结单演示单');
  assert.equal(demoTicket('JX-2026-000091'), undefined, '000091 应无演示单');
  assert.match(CAT.rowActionHtml('JX-2026-000091'), /cat:dispatch/, '000091 应回到可派单态');
  assert.match(CAT.rowActionHtml('JX-2026-000118'), /已核实/, '000118 应显示已核实');
  return '4 张旧单撤销，四态铺开';
});

check('2026-12-21 演示卡审核后刷新还原，不保留真实状态', () => {
  const first = boot();
  first.CAT.openDispatch('JX-2026-000145');
  const m = first.document.querySelector('.cat-modal');
  m.querySelector('[data-cat="cat:audit-status"]').value = '通过';
  m.querySelector('[data-cat="cat:opinion"]').value = '演示态刷新还原验证';
  m.querySelector('[data-cat="cat:dispatch-ok"]').click();
  closeModals(first.document);
  const created = ticketByCard(first.CAT, 'JX-2026-000145');
  assert.ok(created, '演示卡派单后本次会话应立即可见');
  assert.match(created.log[0].note, /^演示：/, '新派工单应带演示标记');
  boot.keepStore = first.store;
  const second = boot();
  boot.keepStore = null;
  assert.equal(ticketByCard(second.CAT, 'JX-2026-000145'), null, '刷新后 000145 应回到无工单');
  assert.match(second.CAT.rowActionHtml('JX-2026-000145'), /cat:dispatch/, '刷新后应重新可审核');
  assert.equal(ticketByCard(second.CAT, 'JX-2026-000133').stage, 'pending', '其它演示基线保持');
  assert.equal(ticketByCard(second.CAT, 'JX-2026-000141').stage, 'done', '已核实演示基线保持');
  return '通过态派单 → 刷新回到无单';
});

check('语法与加载期无异常（bootRepair 已执行）', () => {
  const { CAT } = boot();
  const db = CAT.db();
  assert.ok(db && Array.isArray(db.tickets), 'DB 结构异常');
  return 'db.tickets=' + db.tickets.length;
});

console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log('\n' + (failed ? failed + ' FAILED' : 'ALL_PASS') + ' (' + results.length + ' checks)');
process.exit(failed ? 1 : 0);
