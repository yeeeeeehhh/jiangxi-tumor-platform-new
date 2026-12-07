/* 数据质控中心 · 偏差事件派单闭环测试：
   责任人推荐 / 指派规则 / 转派与转派申请 / 批量与智能派单 / 负载再平衡 /
   通知闭环 / 身份留痕，以及事件页、待办页上的对应入口。
   用 linkedom 驱动真实的页面渲染函数与弹窗，不依赖浏览器。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="mainContent"><div id="pageContainer"></div></div></body></html>');
const store = new Map();
const localStorage = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const toasts = [];
const window = {
  document, console, localStorage, setTimeout, clearTimeout,
  toast(msg, type) { toasts.push({ msg: String(msg), type: type || 'success' }); },
  /* 与 app.html 的 navigateTo 同样语义：切到目标页并渲染。没有它，「打开详情」会退化成重渲染当前页 */
  navigateTo(id) {
    QCC.currentPageId = id;
    document.getElementById('pageContainer').innerHTML = QCC.renderPage(id);
  }
};
window.window = window;
const context = vm.createContext({
  window, document, console, localStorage, setTimeout, clearTimeout,
  Date, Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }
});
for (const f of ['qc-center-shell.js', 'qc-center-events.js', 'qc-center-todo.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), context, { filename: f });
}
const QCC = window.QCC;

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

const LS_OWNER = 'jx.qcc.events.owner.v1';
function setOwner(id) { QCC.store.set(LS_OWNER, id); }
function fresh() { QCC.reset(); QCC.setRole('admin'); store.delete(LS_OWNER); toasts.length = 0; closeModals(); }
function mk(attrs) { return QCC.createEvent(Object.assign({ summary: '测试事件', severity: '一般' }, attrs)); }
function lastToast() { return toasts[toasts.length - 1] || null; }
function notes(kind, to) {
  return (QCC.db.notifications || []).filter(n => (!kind || n.kind === kind) && (!to || n.to === to));
}
function render(id) {
  QCC.currentPageId = id;
  const html = QCC.renderPage(id);
  document.getElementById('pageContainer').innerHTML = html;
  return html;
}
function modal() { return document.querySelector('.qcc-modal'); }
function closeModals() { Array.from(document.querySelectorAll('.qcc-mask')).forEach(m => m.remove()); }
function itemOf(m, name) {
  return Array.from(m.querySelectorAll('.qce-pick-item')).find(x => x.textContent.includes(name)) || null;
}
/* linkedom 的下拉选中态认 selected 属性，测试里按属性设值 */
function setSel(id, value) {
  const sel = document.getElementById(id);
  Array.from(sel.options).forEach(o => {
    if (o.value === value) o.setAttribute('selected', 'selected');
    else o.removeAttribute('selected');
  });
  sel.value = value;
}
const noNode = { closest() { return null; } };
/* 跨 vm 上下文的对象原型不同，比对序列化结果 */
const idsOf = arr => JSON.stringify(Array.from(arr).map(x => x.id || x));

/* ---------------- 责任人推荐 ---------------- */

check('推荐：责任科室优先，且选在办最少的人而不是科室第一个人', () => {
  fresh();
  const e = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });
  assert.equal(e.status, '待分配');
  /* 把一条派给王建国，让他在办 2 条、李慧敏 0 条 */
  assert.equal(QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S001' }).ok, true);
  const rec = QCC.recommendOwner({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });
  assert.equal(rec.staff.id, 'S002');
  assert.equal(rec.crossDept, false);
  assert.match(rec.reason, /肿瘤内科/);
});

check('推荐：同机构优先；科室里没有同机构的人时退回本科室', () => {
  fresh();
  assert.equal(QCC.recommendOwner({ dept: '肿瘤内科', hospital: '赣州市人民医院' }).staff.id, 'S011');
  assert.equal(QCC.recommendOwner({ dept: '病理科', hospital: '赣州市人民医院' }).staff.id, 'S007');
  /* 同样的输入每次结果一致 */
  const again = QCC.recommendOwner({ dept: '肿瘤内科', hospital: '赣州市人民医院' });
  assert.equal(again.staff.id, 'S011');
});

check('推荐：休假的人不推荐；整个科室都没人在岗时按代管科室跨科室推荐', () => {
  fresh();
  assert.equal(QCC.recommendOwner({ dept: '放疗科', hospital: '江西省肿瘤医院' }).staff.id, 'S003');
  QCC.staffOf('S003').duty = 'leave';
  try {
    const rec = QCC.recommendOwner({ dept: '放疗科', hospital: '江西省肿瘤医院' });
    assert.equal(rec.crossDept, true);
    assert.equal(rec.staff.dept, '肿瘤内科');
    assert.match(rec.reason, /无在岗人员/);
    /* 转派时可把当前责任人排除在外 */
    const ex = QCC.recommendOwner({ dept: '肿瘤内科', excludeId: 'S002' });
    assert.notEqual(ex.staff.id, 'S002');
  } finally { QCC.staffOf('S003').duty = ''; }
});

check('推荐：审核人兜底——同科室有其他在岗人员且负荷未到预警线时，不派给审核人', () => {
  fresh();
  /* 登记处在岗两人：黄文斌（审核人）与欧阳清。少量事件全部派给欧阳清，
     否则一半事件到验证环节就成了「黄文斌提交、黄文斌验证」 */
  const evs = [1, 2, 3].map(() => mk({ dept: '登记处', hospital: '江西省肿瘤登记中心' }));
  const plan = QCC.autoAssignPlan(evs);
  assert.deepEqual(plan.map(p => p.staff.id), ['S015', 'S015', 'S015']);
  assert.ok(plan.every(p => p.byReviewer === false));
  const rec = QCC.recommendOwner({ dept: '登记处', hospital: '江西省肿瘤登记中心' });
  assert.equal(rec.byReviewer, false);
  assert.doesNotMatch(rec.reason, /审核人/);
  /* 智能派单把推荐依据写进时间线：事后查得到「为什么是他」 */
  QCC.runAutoAssign(evs);
  assert.match(QCC.findEvent(evs[0].id).timeline[1].note, /派单依据：责任科室「登记处」同机构人员中在办最少/);
});

check('推荐：同科室其他人都到了负荷预警线、审核人更空，才由审核人承接', () => {
  fresh();
  const ask = bump => QCC.recommendOwner({ dept: '登记处', hospital: '江西省肿瘤登记中心', bump: bump });
  /* 未到预警线：普通人比审核人忙得多，也仍然派给普通人 */
  const low = ask({ S015: QCC.LOAD_WARN - 1 });
  assert.equal(low.staff.id, 'S015');
  assert.equal(low.byReviewer, false);
  /* 到了预警线且审核人更空：审核人承接，说明里写清原因与后果 */
  const hot = ask({ S015: QCC.LOAD_WARN });
  assert.equal(hot.staff.id, 'S010');
  assert.equal(hot.byReviewer, true);
  assert.match(hot.reason, /同科室其他人员负荷偏高，由审核人承接，验证时需他人复核/);
  /* 并列时不派给审核人 */
  const tie = ask({ S015: QCC.LOAD_WARN, S010: QCC.LOAD_WARN });
  assert.equal(tie.staff.id, 'S015');
  assert.equal(tie.byReviewer, false);
});

check('推荐：本科室只剩审核人在岗时由审核人承接；审核人休假不影响派给其他人', () => {
  fresh();
  /* 在岗状态走 setDuty 落盘：详情页渲染时会重读存档，直接改目录会被冲掉 */
  QCC.setDuty('S015', 'leave');
  try {
    const rec = QCC.recommendOwner({ dept: '登记处', hospital: '江西省肿瘤登记中心' });
    assert.equal(rec.staff.id, 'S010');
    assert.equal(rec.byReviewer, true);
    assert.match(rec.reason, /仅审核人在岗，由审核人承接/);
    /* 详情页的未指派提示带上这句话，派单的人不用点开选人弹窗就能看到 */
    const e = mk({ dept: '登记处', hospital: '江西省肿瘤登记中心' });
    const html = render('qcc-event|' + e.id);
    assert.ok(html.includes('系统推荐 黄文斌（登记处，在办 0）：责任科室「登记处」同机构人员中在办最少；本科室仅审核人在岗，由审核人承接，验证时需他人复核'),
      '未指派提示应写明是审核人兜底');
    QCC.setDuty('S015', '');
    QCC.setDuty('S010', 'leave');
    const other = QCC.recommendOwner({ dept: '登记处', hospital: '江西省肿瘤登记中心' });
    assert.equal(other.staff.id, 'S015');
    assert.equal(other.byReviewer, false);
  } finally {
    QCC.setDuty('S015', '');
    QCC.setDuty('S010', '');
  }
});

/* ---------------- 指派规则 ---------------- */

check('指派：待分配超时升级后仍可指派，时限自接单起算，升级态解除', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级');
  assert.equal(QCC.findEvent(e.id).ownerId, '');
  const r = QCC.transition(e.id, 'assign', { ownerId: 'S002', note: '请优先处理' });
  assert.equal(r.ok, true);
  const after = QCC.findEvent(e.id);
  assert.equal(after.status, '处理中');
  assert.equal(after.ownerId, 'S002');
  assert.ok(QCC.parseTime(after.dueAt) > new Date(Date.now() + 71 * 3600000), '一般事件应有约 72 小时时限');
  const node = after.timeline[after.timeline.length - 1];
  assert.equal(node.type, '分配');
  assert.match(node.note, /接单起算/);
  assert.match(node.note, /升级态解除/);
  assert.match(node.note, /请优先处理/);
  assert.equal(notes('assign', 'S002').length, 1);
  assert.match(notes('assign', 'S002')[0].note, /请优先处理/);
});

check('指派：休假人员拒派；已有责任人的事件不能再指派，只能转派', () => {
  fresh();
  const lv = QCC.transition('DX-2026-0010', 'assign', { ownerId: 'S004' });
  assert.equal(lv.ok, false);
  assert.match(lv.msg, /休假中/);
  assert.equal(QCC.findEvent('DX-2026-0010').ownerId, '');
  const twice = QCC.transition('DX-2026-0002', 'assign', { ownerId: 'S002' });
  assert.equal(twice.ok, false);
  assert.match(twice.msg, /转派/);
});

check('指派：跨科室指派时责任科室与责任医生跟随责任人，并留痕', () => {
  fresh();
  const r = QCC.transition('DX-2026-0010', 'assign', { ownerId: 'S009' });
  assert.equal(r.ok, true);
  const e = QCC.findEvent('DX-2026-0010');
  assert.equal(e.dept, '病案室');
  assert.equal(e.doctor, '孙玉梅');
  assert.match(e.timeline[e.timeline.length - 1].note, /责任科室 病理科 → 病案室（跨科室指派）/);
});

/* ---------------- 转派 ---------------- */

check('转派：不能转给本人或休假人员；双方都收到通知；时限重算', () => {
  fresh();
  const dueBefore = QCC.findEvent('DX-2026-0002').dueAt;
  assert.equal(QCC.transition('DX-2026-0002', 'reassign', { ownerId: 'S001', reason: 'x' }).ok, false);
  assert.equal(QCC.transition('DX-2026-0002', 'reassign', { ownerId: 'S004', reason: 'x' }).ok, false);
  const n0 = QCC.db.notifications.length;
  const r = QCC.transition('DX-2026-0002', 'reassign', { ownerId: 'S002', reason: '原责任人休假' });
  assert.equal(r.ok, true);
  const e = QCC.findEvent('DX-2026-0002');
  assert.equal(e.ownerId, 'S002');
  assert.equal(e.doctor, '李慧敏');
  assert.notEqual(e.dueAt, dueBefore);
  assert.match(e.timeline[e.timeline.length - 1].note, /原责任人休假/);
  assert.equal(QCC.db.notifications.length - n0, 2);
  assert.equal(notes('reassign', 'S002').length, 1);
  assert.equal(notes('reassignAway', 'S001').length, 1);
});

/* ---------------- 转派申请 ---------------- */

check('转派申请：责任人提出 → 驳回需原因 → 再申请 → 审核人通过并沿用原时限', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  assert.equal(QCC.transition('DX-2026-0002', 'transferRequest', { reason: '' }).ok, false);
  assert.equal(QCC.transition('DX-2026-0002', 'transferRequest', { reason: 'r', toId: 'S001' }).ok, false);
  const req = QCC.transition('DX-2026-0002', 'transferRequest', { category: '休假 / 外出', reason: '下周外出进修', toId: 'S002' });
  assert.equal(req.ok, true);
  let e = QCC.findEvent('DX-2026-0002');
  assert.equal(e.transfer.status, 'pending');
  assert.equal(e.status, '处理中', '申请期间事件状态不变，仍由原责任人负责');
  assert.equal(notes('transferReq', QCC.REVIEWER_ID).length, 1);
  assert.equal(QCC.transition(e.id, 'transferRequest', { reason: '重复提交' }).ok, false);

  QCC.setRole('reviewer');
  assert.equal(QCC.transition(e.id, 'transferResolve', { approve: false }).ok, false);
  const rj = QCC.transition(e.id, 'transferResolve', { approve: false, note: '该问题属本科室职责范围' });
  assert.equal(rj.ok, true);
  e = QCC.findEvent(e.id);
  assert.equal(e.transfer.status, 'rejected');
  assert.equal(e.ownerId, 'S001');
  assert.equal(notes('transferReject', 'S001').length, 1);

  QCC.setRole('owner');
  assert.equal(QCC.transition(e.id, 'transferRequest', { category: '非本专业范围', reason: '需病理科处理', toId: 'S007' }).ok, true);
  const dueBefore = QCC.findEvent(e.id).dueAt;
  QCC.setRole('reviewer');
  const ap = QCC.transition(e.id, 'transferResolve', { approve: true });
  assert.equal(ap.ok, true);
  e = QCC.findEvent(e.id);
  assert.equal(e.ownerId, 'S007');
  assert.equal(e.dept, '病理科');
  assert.equal(e.transfer.status, 'approved');
  assert.equal(e.transfer.finalToName, '吴丽华');
  assert.equal(e.dueAt, dueBefore, '转派申请通过沿用原截止时间');
  const node = e.timeline.filter(n => n.type === '转派申请通过')[0];
  assert.ok(node, '时间线应有「转派申请通过」');
  assert.equal(node.by, '质控员 · 黄文斌');
});

check('转派申请：可撤回；事件被直接转派或已提交修正时，挂着的申请自动失效', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  QCC.transition('DX-2026-0002', 'transferRequest', { reason: '外出' });
  assert.equal(QCC.transition('DX-2026-0002', 'transferCancel', {}).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0002').transfer.status, 'cancelled');
  assert.equal(QCC.transition('DX-2026-0002', 'transferCancel', {}).ok, false);

  setOwner('S008');
  QCC.transition('DX-2026-0006', 'transferRequest', { reason: '外出' });
  QCC.setRole('admin');
  assert.equal(QCC.transition('DX-2026-0006', 'reassign', { ownerId: 'S007' }).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0006').transfer.status, 'superseded');

  QCC.setRole('owner');
  setOwner('S007');
  QCC.transition('DX-2026-0001', 'transferRequest', { reason: '外出' });
  assert.equal(QCC.submitCorrection('DX-2026-0001', { before: '中分化', after: '低分化', reason: '病理原文' }).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0001').transfer.status, 'superseded');
});

/* ---------------- 批量与智能派单 / 负载再平衡 ---------------- */

check('自动派单：同科室多人按负载交替分摊；无人科室走代管科室并标跨科室', () => {
  fresh();
  QCC.staffOf('S003').duty = 'leave';
  try {
    const fu = [mk({ dept: '随访组' }), mk({ dept: '随访组' }), mk({ dept: '随访组' }), mk({ dept: '随访组' })];
    const rt = mk({ dept: '放疗科', hospital: '江西省肿瘤医院' });
    const plan = QCC.autoAssignPlan(fu.concat([rt]));
    const got = plan.slice(0, 4).map(p => p.staff.id).sort();
    assert.equal(JSON.stringify(got), JSON.stringify(['S013', 'S013', 'S014', 'S014']));
    assert.ok(plan.slice(0, 4).every(p => p.crossDept === false));
    assert.equal(plan[4].crossDept, true);
    assert.equal(plan[4].staff.dept, '肿瘤内科');
    /* 计划只算不改 */
    assert.equal(QCC.findEvent(fu[0].id).status, '待分配');
    const res = QCC.runAutoAssign(fu.concat([rt]));
    assert.equal(res.done, 5);
    assert.equal(res.skipped.length, 0);
    assert.equal(QCC.loadOf('S013').open, 2);
    assert.equal(QCC.loadOf('S014').open, 2);
    assert.equal(QCC.findEvent(rt.id).dept, '肿瘤内科');
  } finally { QCC.staffOf('S003').duty = ''; }
});

check('自动派单：全部休假时匹配不到，保持待分配而不硬派', () => {
  fresh();
  const backups = QCC.STAFF.map(s => s.duty);
  QCC.STAFF.forEach(s => { s.duty = 'leave'; });
  try {
    const e = mk({ dept: '病理科' });
    const res = QCC.runAutoAssign([QCC.findEvent(e.id)]);
    assert.equal(res.done, 0);
    assert.equal(res.skipped.length, 1);
    assert.equal(QCC.findEvent(e.id).status, '待分配');
    assert.equal(QCC.recommendOwner({ dept: '病理科' }), null);
  } finally { QCC.STAFF.forEach((s, i) => { s.duty = backups[i]; }); }
});

check('批量指派：逐条走标准指派，单条失败不拖垮整批', () => {
  fresh();
  const ok = mk({ dept: '病理科' });
  const res = QCC.assignMany(['DX-2026-0005', ok.id, 'DX-2026-0002'].map(id => QCC.findEvent(id).id), 'S009', { note: '统一处理' });
  assert.equal(res.done, 2);
  assert.equal(res.failed.length, 1);
  assert.equal(QCC.findEvent('DX-2026-0002').ownerId, 'S001', '失败的那条不应被改动');
});

check('负载再平衡：只在同科室同机构内分摊，只动处理中事件，时限不变', () => {
  fresh();
  const mine = [];
  for (let i = 0; i < 10; i++) mine.push(mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', ownerId: 'S001' }));
  /* 加上种子的 DX-2026-0002：王建国 11 条，李慧敏 0 条 → 应挪 5 条 */
  assert.equal(QCC.loadOf('S001').open, 11);
  const plan = QCC.rebalancePlan();
  const moves = plan.filter(m => m.from.id === 'S001' && m.to.id === 'S002');
  assert.equal(moves.length, 5);
  assert.ok(plan.every(m => m.from.dept === m.to.dept && m.from.hospital === m.to.hospital));
  assert.ok(plan.every(m => m.event.status === '处理中'));
  assert.equal(QCC.loadOf('S002').open, 0, '计划只算不改');
  const dues = {};
  mine.forEach(e => { dues[e.id] = QCC.findEvent(e.id).dueAt; });
  const res = QCC.runRebalance(plan);
  assert.equal(res.done, 5);
  assert.equal(QCC.loadOf('S001').open, 6);
  assert.equal(QCC.loadOf('S002').open, 5);
  mine.forEach(e => assert.equal(QCC.findEvent(e.id).dueAt, dues[e.id]));
  assert.equal(QCC.rebalancePlan().length, 0, '再算一次应已均衡');
});

/* ---------------- 通知闭环与身份留痕 ---------------- */

check('通知：提交修正通知审核人，验证通过回执责任人，且通知落盘', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S007');
  const sc = QCC.submitCorrection('DX-2026-0001', { before: '中分化', after: '低分化', reason: '病理报告原文为准' });
  assert.equal(sc.ok, true);
  assert.equal(sc.correction.by, '责任人 · 吴丽华（病理科）');
  assert.equal(notes('submit', QCC.REVIEWER_ID).length, 1);
  QCC.setRole('reviewer');
  assert.equal(QCC.transition('DX-2026-0001', 'verify', { pass: true }).ok, true);
  assert.equal(notes('verifyPass', 'S007').length, 1);
  const saved = JSON.parse(localStorage.getItem('jx.qcc.db.v1'));
  assert.equal(saved.notifications.length, QCC.db.notifications.length);
});

check('通知：建单即指派的通知刷新后不丢', () => {
  fresh();
  QCC.createEvent({ summary: 'x', severity: '一般', ownerId: 'S002' });
  QCC.reload();
  assert.equal(notes('assign', 'S002').length, 1);
});

check('身份：责任人留痕落到具体的人；审核人信箱归质控员', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S002');
  assert.equal(QCC.currentUserLabel(), '责任人 · 李慧敏（肿瘤内科）');
  assert.equal(QCC.inboxOwner(), 'S002');
  QCC.setRole('reviewer');
  assert.equal(QCC.currentUserLabel(), '质控员 · 黄文斌');
  assert.equal(QCC.inboxOwner(), QCC.REVIEWER_ID);
  QCC.setRole('admin');
  /* 管理员有两个信箱：当前责任人的，加上发给管理员本人的（待关闭催办、超时上报） */
  assert.equal(JSON.stringify(QCC.inboxOwner()), JSON.stringify(['S002', QCC.ADMIN_INBOX]));
});

check('超时扫描：无人认领的超时按「待指派」催办，只通知督办人', () => {
  fresh();
  const n0 = QCC.db.notifications.length;
  const e = QCC.findEvent('DX-2026-0005');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  /* 督办人的升级通知按接收人合并成摘要（种子里别的在办事件可能本来就已超时，会一并进来），
     要用「涵盖哪些事件」来找，不能再按 eventId 等值去匹配 */
  const mine = QCC.noticesFor(e.id, QCC.REVIEWER_ID);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].kind, 'escalate');
  assert.ok(QCC.noticeCovers(mine[0], e.id));
  assert.match(mine[0].note, /待指派超时/);
  assert.match(QCC.findEvent(e.id).timeline.slice(-1)[0].note, /仍未指派责任人/);
});

/* ---------------- 事件页 ---------------- */

check('列表：派单入口只对审核人 / 管理员显示', () => {
  fresh();
  let html = render('qcc-events');
  assert.ok(html.includes('data-qcc="evAutoDispatch"'));
  assert.ok(html.includes('data-qcc="evRebalance"'));
  assert.ok(html.includes('id="qceCheckAll"'));
  assert.ok(html.includes('条事件尚无责任人'));
  QCC.setRole('owner');
  html = render('qcc-events');
  assert.ok(!html.includes('data-qcc="evAutoDispatch"'));
  assert.ok(!html.includes('id="qceCheckAll"'));
  assert.ok(!html.includes('data-qcc="evBatchAssign"'));
  QCC.setRole('reporter');
  html = render('qcc-events');
  assert.ok(!html.includes('data-qcc="evBatchAssign"'));
  /* 事件全部派完之后提示条收起，但「负载再平衡」必须仍然可达 */
  QCC.setRole('admin');
  ['DX-2026-0005', 'DX-2026-0010'].forEach(id => { QCC.transition(id, 'assign', { ownerId: 'S002' }); });
  html = render('qcc-events');
  assert.ok(html.includes('当前没有待指派的事件'));
  assert.ok(!html.includes('data-qcc="evAutoDispatch"'));
  assert.ok(html.includes('data-qcc="evRebalance"'));
});

check('列表：勾选出现勾选条并启用批量按钮，取消后清掉；已指派的勾选自动剔除', () => {
  fresh();
  render('qcc-events');
  QCC.evCheck('DX-2026-0005', true, noNode);
  assert.ok(document.getElementById('qceSelBar'));
  assert.equal(document.getElementById('qceBatchBtn').disabled, false);
  assert.match(document.getElementById('qceSelBar').textContent, /已选 1 条/);
  QCC.evCheck('DX-2026-0005', false, noNode);
  assert.equal(document.getElementById('qceSelBar'), null);
  QCC.evCheck('DX-2026-0005', true, noNode);
  QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  render('qcc-events');
  assert.equal(document.getElementById('qceSelBar'), null, '事件已指派，勾选不应残留');
});

check('选人弹窗：带事件上下文与推荐，责任科室排前，休假人员不可选，改选后搜索不丢选中', () => {
  fresh();
  QCC.evAssign('DX-2026-0005');
  const m = modal();
  assert.ok(m, '弹窗应打开');
  assert.ok(m.innerHTML.includes('责任科室'));
  assert.ok(m.innerHTML.includes('肿瘤内科'));
  assert.ok(m.innerHTML.includes('系统推荐'));
  assert.ok(itemOf(m, '李慧敏').innerHTML.includes('qce-tag-rec'), '种子数据下李慧敏在办 0，应为推荐');
  assert.ok(itemOf(m, '李慧敏').querySelector('input').hasAttribute('checked'));
  /* 责任科室的人排在列表最前 */
  assert.ok(m.querySelector('.qce-pick-item').textContent.includes('肿瘤内科'));
  assert.ok(itemOf(m, '王建国').textContent.includes('在办'));
  const lv = itemOf(m, '刘芳');
  assert.ok(lv.className.includes('is-disabled'));
  assert.ok(lv.querySelector('input').hasAttribute('disabled'));
  /* 改选王建国，再搜索重绘列表，选中项必须保持 */
  QCC.evPickSelect('S001');
  QCC.evPickSearch('王');
  assert.ok(modal().querySelector('.qce-pick-sel').textContent.includes('王建国'));
  QCC.evPickOk();
  assert.equal(QCC.findEvent('DX-2026-0005').ownerId, 'S001');
  assert.equal(modal(), null);
  assert.match(lastToast().msg, /王建国/);
});

check('选人弹窗：责任科室无人时提示跨科室代管及其后果', () => {
  fresh();
  QCC.staffOf('S003').duty = 'leave';
  try {
    const e = mk({ dept: '放疗科', hospital: '江西省肿瘤医院' });
    QCC.evAssign(e.id);
    const m = modal();
    assert.ok(m.innerHTML.includes('qcc-alert-danger'));
    assert.ok(m.innerHTML.includes('无在岗人员'));
    assert.ok(m.innerHTML.includes('责任科室将同步变更为'));
    QCC.evPickOk();
    assert.equal(QCC.findEvent(e.id).dept, '肿瘤内科');
  } finally { QCC.staffOf('S003').duty = ''; }
});

check('转派弹窗：当前责任人不可选，转派原因必填', () => {
  fresh();
  QCC.evReassign('DX-2026-0002');
  const m = modal();
  const cur = itemOf(m, '王建国');
  assert.ok(cur.className.includes('is-disabled'));
  assert.ok(cur.querySelector('input').hasAttribute('disabled'));
  assert.ok(m.innerHTML.includes('当前责任人'));
  QCC.evPickOk();
  assert.ok(modal(), '未填原因不应关闭弹窗');
  assert.ok(modal().querySelector('.form-group[data-field="evPickNote"]').className.includes('invalid'));
  assert.equal(QCC.findEvent('DX-2026-0002').ownerId, 'S001');
  document.getElementById('evPickNote').value = '原责任人休假';
  QCC.evPickOk();
  assert.equal(modal(), null);
  assert.equal(QCC.findEvent('DX-2026-0002').ownerId, 'S002');
});

check('批量分配：未勾选时拦截；勾选后可统一指定给一人', () => {
  fresh();
  QCC.evBatchAssign();
  assert.equal(modal(), null);
  assert.equal(lastToast().type, 'error');
  QCC.evCheck('DX-2026-0005', true, noNode);
  QCC.evCheck('DX-2026-0010', true, noNode);
  QCC.evBatchAssign();
  const m = modal();
  assert.ok(m.innerHTML.includes('统一指定给一人'));
  assert.ok(m.innerHTML.includes('所选事件分属多个责任科室'), '跨科室的批量给不出统一推荐，要说明并引导');
  assert.ok(m.innerHTML.includes('病理科'));
  QCC.evPickSelect('S009');
  QCC.evPickOk();
  assert.equal(modal(), null);
  assert.equal(QCC.findEvent('DX-2026-0005').ownerId, 'S009');
  assert.equal(QCC.findEvent('DX-2026-0010').ownerId, 'S009');
  assert.equal(QCC.findEvent('DX-2026-0005').dept, '病案室');
  assert.match(lastToast().msg, /已将 2 条事件指派给 孙玉梅/);
});

check('智能派单：先预览再执行；匹配不到的保持待分配并转到人工指定', () => {
  fresh();
  const fu = [mk({ dept: '随访组' }), mk({ dept: '随访组' }), mk({ dept: '随访组' }), mk({ dept: '随访组' })];
  QCC.evAutoDispatch();
  const m = modal();
  assert.ok(m.innerHTML.includes('按责任科室自动匹配'));
  assert.equal(m.querySelectorAll('.qce-plan-table tbody tr').length, 6);
  assert.ok(m.innerHTML.includes('可派发 6 / 6 条'));
  QCC.evPickAutoOk();
  assert.equal(modal(), null);
  fu.forEach(e => assert.equal(QCC.findEvent(e.id).status, '处理中'));
  assert.equal(QCC.loadOf('S013').open, 2);
  assert.equal(QCC.loadOf('S014').open, 2);

  /* 把肿瘤内科及其代管科室（外科）的人都设为休假 → DX-2026-0005 才真正匹配不到 */
  fresh();
  const backs = {};
  ['S001', 'S002', 'S011', 'S003', 'S005', 'S006', 'S012'].forEach(id => {
    backs[id] = QCC.staffOf(id).duty;
    QCC.staffOf(id).duty = 'leave';
  });
  try {
    QCC.evAutoDispatch();
    assert.ok(modal().innerHTML.includes('可派发 1 / 2 条'));
    QCC.evPickAutoOk();
    assert.ok(modal(), '应就地转到人工指定');
    assert.ok(modal().innerHTML.includes('未能自动派发'));
    assert.equal(QCC.findEvent('DX-2026-0005').status, '待分配');
    assert.equal(QCC.findEvent('DX-2026-0010').status, '处理中');
  } finally { Object.keys(backs).forEach(id => { QCC.staffOf(id).duty = backs[id]; }); }
});

check('详情页：流转指引标出当前环节与该谁处理；未指派时给出推荐人', () => {
  fresh();
  let html = render('qcc-event|DX-2026-0005');
  /* 只数步骤本身，不带外层容器 qce-flow-steps */
  assert.equal((html.match(/class="qce-flow-step[ "]/g) || []).length, 5);
  let cur = html.match(/qce-flow-step is-current[\s\S]*?qce-flow-name">([^<]+)</);
  assert.equal(cur[1], '待分配');
  assert.ok(html.includes('本环节由 审核人指派'), '未指派时该做的是审核人，而不是让责任人去修正');
  assert.ok(html.includes('系统推荐'));
  assert.ok(html.includes('data-qcc="evAssign"'));
  assert.ok(html.includes('该科室无在岗人员') === false, '肿瘤内科有人在岗，不应提示无人');

  html = render('qcc-event|DX-2026-0002');
  cur = html.match(/qce-flow-step is-current[\s\S]*?qce-flow-name">([^<]+)</);
  assert.equal(cur[1], '处理中');
  assert.ok(html.includes('本环节由 责任人修正（王建国）'));
  assert.ok(html.includes('在办'));

  html = render('qcc-event|DX-2026-0003');
  assert.ok(html.includes('本环节由 审核人验证'));
  html = render('qcc-event|DX-2026-0004');
  assert.ok(html.includes('本环节由 管理员关闭'));

  html = render('qcc-event|DX-2026-0001');
  assert.ok(html.includes('qce-flow is-escalated'));
  assert.ok(html.includes('qce-flow-dot">!'));
  assert.ok(html.includes('已超时升级'));

  html = render('qcc-event|DX-2026-0007');
  assert.ok(html.includes('事件已闭环，全程只读'));

  /* 无人负责且已超时：仍卡在「待分配」环节，不能标成「处理中」 */
  const e = QCC.findEvent('DX-2026-0010');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  html = render('qcc-event|DX-2026-0010');
  cur = html.match(/qce-flow-step is-current[\s\S]*?qce-flow-name">([^<]+)</);
  assert.equal(cur[1], '待分配');
  assert.ok(html.includes('已超时升级'));
  assert.ok(html.includes('本环节由 审核人指派'));
  assert.ok(html.includes('data-qcc="evAssign"'));
  assert.ok(html.includes('qce-flow-dot">!'));
});

check('详情页：责任人角色看他人事件时说明责任人是谁，看自己的事件时有申请转派入口', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  let html = render('qcc-event|DX-2026-0006');
  assert.ok(html.includes('该事件的责任人是 郑海涛，不是当前身份'));
  assert.ok(html.includes('evOwnerSwitch'));
  html = render('qcc-event|DX-2026-0002');
  assert.ok(html.includes('data-qcc="evTransferNew"'));
  assert.ok(html.includes('data-qcc="evFixToggle"'));
  assert.ok(!html.includes('data-qcc="evReassign"'), '责任人不能直接转派');
  assert.ok(html.includes('evOwnerSwitch'), '有操作按钮时也要能切换身份');
});

check('申请转派：必填校验、本人不在接收人里、详情页卡片随角色切换、审核人通过时默认落在申请人指定的人', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  QCC.evTransferNew('DX-2026-0002');
  QCC.evTransferSubmit('DX-2026-0002');
  assert.ok(modal(), '空表单不应提交');
  assert.ok(modal().querySelector('.form-group[data-field="evTrCat"]').className.includes('invalid'));
  const opts = Array.from(document.getElementById('evTrTo').options).map(o => o.value);
  assert.ok(!opts.includes('S001'), '接收人不能是本人');
  assert.ok(!opts.includes('S004'), '休假的人不应出现在接收人里');
  setSel('evTrCat', '休假 / 外出');
  document.getElementById('evTrReason').value = '下周起外出进修两周';
  setSel('evTrTo', 'S002');
  QCC.evTransferSubmit('DX-2026-0002');
  assert.equal(modal(), null);
  let html = render('qcc-event|DX-2026-0002');
  assert.ok(html.includes('转派申请（待处理）'));
  assert.ok(html.includes('data-qcc="evTransferCancel"'));
  assert.ok(!html.includes('data-qcc="evTransferNew"'), '已有申请时不能再发起');

  QCC.setRole('reviewer');
  html = render('qcc-event|DX-2026-0002');
  assert.ok(html.includes('data-qcc="evTransferApprove"'));
  assert.ok(html.includes('data-qcc="evTransferReject"'));
  assert.ok(!html.includes('data-qcc="evTransferCancel"'));
  QCC.evTransferApprove('DX-2026-0002');
  assert.ok(modal().innerHTML.includes('转派申请通过'));
  assert.equal(modal().querySelector('input[name="evPickOwner"][checked]').value, 'S002');
  QCC.evPickOk();
  let e = QCC.findEvent('DX-2026-0002');
  assert.equal(e.ownerId, 'S002');
  assert.equal(e.transfer.status, 'approved');
  html = render('qcc-event|DX-2026-0002');
  assert.ok(html.includes('转派申请（已通过）'));
  assert.ok(html.includes('已转派给 李慧敏'));

  /* 驳回：原因为必填 */
  QCC.setRole('owner');
  setOwner('S002');
  QCC.evTransferNew(e.id);
  document.getElementById('evTrReason').value = '工作量已满';
  setSel('evTrCat', '工作量无法承担');
  QCC.evTransferSubmit(e.id);
  QCC.setRole('reviewer');
  QCC.evTransferReject(e.id);
  QCC.evTransferRejectOk(e.id);
  assert.ok(modal(), '未填驳回原因不应关闭');
  document.getElementById('evTrRejectNote').value = '该问题属本科室职责范围';
  QCC.evTransferRejectOk(e.id);
  e = QCC.findEvent(e.id);
  assert.equal(e.transfer.status, 'rejected');
  assert.equal(e.ownerId, 'S002');
  assert.equal(notes('transferReject', 'S002').length, 1);
});

check('转派申请通过：申请人未指定接收人时按常规口径推荐，不误报「无人可派」', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  QCC.transition('DX-2026-0002', 'transferRequest', { reason: '非本专业范围' });
  QCC.setRole('reviewer');
  QCC.evTransferApprove('DX-2026-0002');
  let m = modal();
  assert.ok(!m.innerHTML.includes('无在岗人员'), '肿瘤内科有人在岗，不应提示无人可派');
  assert.ok(m.innerHTML.includes('系统推荐'));
  assert.equal(m.querySelector('input[name="evPickOwner"][checked]').value, 'S002');
  QCC.evPickOk();
  assert.equal(QCC.findEvent('DX-2026-0002').ownerId, 'S002');

  /* 申请人指定的人已休假：明确提示改选 */
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  QCC.transition('DX-2026-0002', 'transferRequest', { reason: '休假 / 外出', toId: 'S004' });
  QCC.setRole('reviewer');
  QCC.evTransferApprove('DX-2026-0002');
  m = modal();
  assert.ok(m.innerHTML.includes('当前休假中，请改选其他接收人'));
  assert.equal(m.querySelector('input[name="evPickOwner"][checked]').value, 'S002');
});

check('负载再平衡弹窗：负载总览 + 调整建议，确认后执行', () => {
  fresh();
  for (let i = 0; i < 4; i++) mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', ownerId: 'S001' });
  QCC.evRebalance();
  const m = modal();
  assert.ok(m.innerHTML.includes('责任人负载'));
  assert.equal(m.querySelectorAll('.qce-load-table tbody tr').length, QCC.STAFF.length);
  assert.ok(m.innerHTML.includes('休假中'));
  assert.ok(m.innerHTML.includes('确认调整'));
  QCC.evRebalanceOk();
  assert.equal(modal(), null);
  /* 种子 1 条 + 新建 4 条 = 5：分到 3 / 2 */
  assert.equal(QCC.loadOf('S001').open, 3);
  assert.equal(QCC.loadOf('S002').open, 2);
});

check('新建弹窗：责任人候选随科室联动，自动分配按负载推荐，休假人员提交被拦', () => {
  fresh();
  QCC.evNew();
  assert.ok(modal().innerHTML.includes('自动分配'));
  setSel('evDept', '肿瘤内科');
  QCC.evDeptChange('肿瘤内科');
  const html = document.getElementById('evOwnerSel').innerHTML;
  assert.ok(html.includes('责任科室 · 肿瘤内科'));
  assert.ok(html.includes('其他科室（跨科室指派）'));
  assert.ok(html.includes('在办'));
  QCC.evAutoAssign();
  assert.equal(document.getElementById('evOwnerSel').value, 'S002');
  assert.ok(document.getElementById('evOwnerHint').innerHTML.includes('推荐'));
  /* 选休假的人提交：被拦在表单 */
  setSel('evDept', '放疗科');
  QCC.evDeptChange('放疗科');
  setSel('evOwnerSel', 'S004');
  document.getElementById('evDesc').value = '测试：放疗计划与记录不符';
  const before = QCC.db.events.length;
  QCC.evCreateOk();
  assert.equal(QCC.db.events.length, before, '不应创建事件');
  assert.ok(modal().querySelector('.form-group[data-field="evOwner"]').className.includes('invalid'));
  /* 换成在岗的人即可提交，并带上责任医生 */
  setSel('evOwnerSel', 'S003');
  QCC.evCreateOk();
  assert.equal(QCC.db.events.length, before + 1);
  const created = QCC.db.events[0];
  assert.equal(created.ownerId, 'S003');
  assert.equal(created.doctor, '张启明');
  assert.equal(created.status, '处理中');
});

/* ---------------- 待办页 ---------------- */

check('待办：责任人有申请转派入口；审核人看到待验证与转派申请两类待办', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S001');
  let html = render('qcc-todo');
  assert.ok(html.includes('DX-2026-0002'));
  assert.ok(html.includes('data-qcc="todoTransfer"'));
  QCC.setRole('reviewer');
  html = render('qcc-todo');
  assert.ok(html.includes('审核人 · 黄文斌'));
  assert.ok(!html.includes('todoOwnerSwitch'));
  assert.ok(!html.includes('data-qcc="todoTransfer"'));
  assert.ok(html.includes('DX-2026-0003'), '已修正的事件应进入审核人待办');
  assert.ok(html.includes('待验证'));
  assert.ok(!html.includes('转派申请：'));
  /* 审核人身份固定，待办里不应混进默认责任人的在办事件 */
  assert.ok(!html.includes('DX-2026-0002'), '默认责任人（王建国）的在办事件不应出现在审核人待办');
  QCC.setRole('owner');
  setOwner('S001');
  QCC.transition('DX-2026-0002', 'transferRequest', { reason: '外出' });
  QCC.setRole('reviewer');
  html = render('qcc-todo');
  assert.ok(html.includes('转派申请：'));
  assert.ok(html.includes('待验证 1 · 转派申请 1'));
  assert.equal((html.match(/DX-2026-0002/g) || []).length, 1, '同一条事件不应重复出现');
  QCC.actions.todoGo('qcc-event|DX-2026-0003');
  assert.equal(QCC.hasUnread('DX-2026-0003', QCC.REVIEWER_ID), false);
});

/* ---------------- 通知摘要 / 回执 / 已读 ---------------- */

check('通知摘要：同一接收人的多条同类通知合并成一条，逐条看过才算已读', () => {
  fresh();
  const evs = [mk({ dept: '随访组' }), mk({ dept: '随访组' }), mk({ dept: '随访组' })].map(x => QCC.findEvent(x.id));
  /* 建单时产生的「待指派」通知（发给审核人）不算在这次批量派单里 */
  const n0 = QCC.db.notifications.length;
  assert.equal(QCC.runAutoAssign(evs).done, 3);
  /* 随访组两人交替分摊：一人 2 条（摘要）、一人 1 条（仍是单条） */
  const all = QCC.db.notifications.slice(n0);
  assert.equal(all.length, 2, '3 条派发通知合并为 2 条');
  const dig = all.filter(n => n.eventIds)[0];
  const single = all.filter(n => !n.eventIds)[0];
  assert.equal(dig.eventIds.length, 2);
  assert.match(dig.title, /派发：2 条事件/);
  assert.match(dig.summary, /随访组 2/);
  assert.match(dig.note, /最早一条至/);
  assert.equal(single.kind, 'assign');
  assert.equal(QCC.unreadCount(dig.to), 1, '摘要只算一条未读');
  assert.equal(QCC.hasUnread(dig.eventIds[0], dig.to), true);
  QCC.markEventRead(dig.eventIds[0], dig.to);
  assert.equal(QCC.hasUnread(dig.eventIds[0], dig.to), false, '看过的一条红点消掉');
  assert.equal(QCC.hasUnread(dig.eventIds[1], dig.to), true, '没看过的一条仍然亮');
  assert.equal(QCC.unreadCount(dig.to), 1, '还有没看的，摘要仍未读');
  QCC.markEventRead(dig.eventIds[1], dig.to);
  assert.equal(QCC.unreadCount(dig.to), 0, '全部看过才算已读');
  /* 待办页的通知面板：标题带条数，说明带科室分布 */
  QCC.setRole('owner');
  setOwner(dig.to);
  const html = render('qcc-todo');
  assert.ok(html.includes('qctd-notice-kind">派发</span><span class="qctd-notice-title">2 条事件</span>'),
    '类型标签与正文分开，正文不重复「派发：」前缀');
  assert.ok(html.includes('随访组 2 ｜ 处理时限：最早一条至'));
});

check('通知摘要：嵌套的批量不提前刷出；批量指派与再平衡同样合并', () => {
  fresh();
  QCC.batchNotify(function () {
    QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
    QCC.batchNotify(function () {
      const x = mk({ dept: '随访组' });
      QCC.transition(x.id, 'assign', { ownerId: 'S002' });
    });
    assert.equal(QCC.db.notifications.length, 0, '批量静默期内不落通知');
  });
  assert.equal(QCC.db.notifications.length, 1);
  assert.equal(QCC.db.notifications[0].eventIds.length, 2);

  fresh();
  const ids = [mk({ dept: '病理科' }), mk({ dept: '病理科' })].map(x => x.id);
  /* 建单时各有一条「待指派」通知发给审核人；批量指派后这两条随之已读 */
  const n1 = QCC.db.notifications.length;
  assert.equal(n1, 2);
  assert.ok(QCC.db.notifications.every(n => n.kind === 'pendingAssign' && n.to === QCC.REVIEWER_ID && !n.read));
  QCC.assignMany(ids, 'S009');
  assert.equal(QCC.db.notifications.length, n1 + 1);
  assert.equal(QCC.db.notifications[n1].eventIds.length, 2);
  assert.ok(QCC.db.notifications.slice(0, n1).every(n => n.read), '指派完成后，审核人的「待指派」通知不再挂着未读');

  fresh();
  for (let i = 0; i < 10; i++) mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', ownerId: 'S001' });
  /* 建单即指派时每条已各有一条派发通知，这里只看再平衡新增的 */
  const n0 = QCC.db.notifications.length;
  assert.equal(QCC.runRebalance(QCC.rebalancePlan()).done, 5);
  /* 新责任人一条「转派」摘要，原责任人一条「转出」摘要 */
  const ns = QCC.db.notifications.slice(n0);
  assert.equal(ns.length, 2);
  assert.equal(ns.filter(n => n.kind === 'reassign' && n.to === 'S002' && n.eventIds.length === 5).length, 1);
  assert.equal(ns.filter(n => n.kind === 'reassignAway' && n.to === 'S001' && n.eventIds.length === 5).length, 1);
});

check('回执：发现人上报的事件在受理、指派、办结三处收到回执，进入独立的回执信箱', () => {
  fresh();
  QCC.setRole('reporter');
  assert.equal(QCC.inboxOwner(), QCC.REPORTER_INBOX);
  const e = QCC.createEvent({ summary: '登记卡与病理报告分级不一致', severity: '重要', dept: '病理科' });
  let rc = QCC.notificationsFor(QCC.REPORTER_INBOX).filter(n => n.kind === 'receipt');
  assert.equal(rc.length, 1);
  assert.match(rc[0].note, /等待审核人指派/);
  QCC.setRole('admin');
  QCC.transition(e.id, 'assign', { ownerId: 'S007' });
  QCC.setRole('owner');
  setOwner('S007');
  QCC.submitCorrection(e.id, { before: '中分化', after: '低分化', reason: '病理原文为准' });
  QCC.setRole('reviewer');
  QCC.transition(e.id, 'verify', { pass: true });
  QCC.setRole('admin');
  QCC.transition(e.id, 'close', {});
  rc = QCC.notificationsFor(QCC.REPORTER_INBOX).filter(n => n.kind === 'receipt');
  assert.equal(rc.length, 3);
  assert.equal(rc.filter(n => /等待审核人指派/.test(n.note)).length, 1, '受理回执');
  assert.equal(rc.filter(n => /吴丽华/.test(n.note)).length, 1, '指派回执');
  assert.equal(rc.filter(n => /办结/.test(n.note)).length, 1, '办结回执');
  assert.ok(rc.every(n => n.eventId === e.id), '回执点击可回到该事件');
  /* 三条回执产生于同一分钟：按产生序号保持先后，最新（办结）的排在最前 */
  assert.match(rc[0].note, /办结/);
  /* 不是发现人上报的事件没有回执 */
  assert.equal(QCC.noticesFor('DX-2026-0002', QCC.REPORTER_INBOX).length, 0);
});

/* ---------------- 在岗状态 / 休假交接 / 延期申请 / 过载提示 ---------------- */

check('动作登记：事件页里用到的 data-qcc 动作名都登记在 QCC.actions 里，点了才有响应', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'qc-center-events.js'), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/data-qcc=\\?"([A-Za-z0-9_]+)"/g)) names.add(m[1]);
  for (const m of src.matchAll(/opBtn\('[^']*', '([A-Za-z0-9_]+)'/g)) names.add(m[1]);
  /* 全局委托只认 QCC.actions：按钮渲染出来了但没登记，点了没有任何反应，也不报错 */
  const missing = Array.from(names).filter(x => x !== '__confirm__' && typeof QCC.actions[x] !== 'function');
  assert.deepEqual(missing, [], '未登记的动作：' + missing.join('、'));
  assert.ok(names.size > 30, '应扫到足量动作名：' + names.size);
});

check('在岗状态：标记休假落盘，重读存档后保持；改回目录默认时不留差异', () => {
  fresh();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), true);
  assert.equal(QCC.setDuty('S003', 'leave'), true);
  assert.equal(QCC.setDuty('S003', 'leave'), false, '状态没变就不重复记');
  QCC.reload();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), false, '重读存档后仍是休假');
  /* 目录里默认休假的刘芳：恢复在岗记为差异，改回去则删除 */
  assert.equal(QCC.setDuty('S004', ''), true);
  QCC.reload();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S004')), true);
  QCC.setDuty('S004', 'leave');
  assert.equal('S004' in QCC.db.staffDuty, false, '与目录默认一致时不留差异');
  QCC.setDuty('S003', '');
  QCC.reload();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), true);
  assert.equal(Object.keys(QCC.db.staffDuty).length, 0);
});

check('休假交接：名下在办事件按建议接收人一次交接，时限重算、升级态解除、通知合并', () => {
  fresh();
  const a = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', severity: '重要' });
  const b = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', severity: '严重' });
  [a, b].forEach(x => assert.equal(QCC.transition(x.id, 'assign', { ownerId: 'S001' }).ok, true));
  assert.equal(QCC.transition(b.id, 'escalate', { note: '人工升级' }).ok, true);
  const dueBefore = QCC.findEvent('DX-2026-0002').dueAt;
  const plan = QCC.handoverPlan('S001');
  assert.equal(plan.length, 3, '王建国名下 3 条在办');
  /* 同科室同机构能接的只有李慧敏：都建议给她，不跨科室 */
  assert.deepEqual(Array.from(plan, p => p.staff.id), ['S002', 'S002', 'S002']);
  assert.ok(plan.every(p => p.crossDept === false));
  const n0 = QCC.db.notifications.length;
  const res = QCC.runHandover('S001', plan.map(p => ({ eventId: p.event.id, toId: p.staff.id })), true);
  assert.deepEqual([res.done, res.kept, res.failed.length], [3, 0, 0]);
  assert.equal(QCC.isOnDuty(QCC.staffOf('S001')), false, '交接后标记为休假');
  assert.equal(QCC.openEventsOf('S001').length, 0);
  const e2 = QCC.findEvent('DX-2026-0002');
  assert.equal(e2.ownerId, 'S002');
  assert.equal(e2.doctor, '李慧敏', '责任医生跟随');
  assert.ok(QCC.parseTime(e2.dueAt) > QCC.parseTime(dueBefore), '时限从交接时刻重新起算');
  assert.equal(QCC.findEvent(b.id).status, '处理中', '已升级的事件交接后升级态解除');
  const node = QCC.findEvent(b.id).timeline.slice(-1)[0];
  assert.equal(node.type, '休假交接');
  assert.match(node.note, /王建国 休假，工作交接/);
  assert.match(node.note, /升级态解除/);
  /* 通知合并：李慧敏 1 条摘要（3 条交接），王建国 1 条摘要（3 条转出） */
  const added = QCC.db.notifications.slice(n0);
  assert.equal(added.length, 2);
  assert.deepEqual(Array.from(added, n => n.kind).sort(), ['reassign', 'reassignAway']);
  assert.ok(added.every(n => n.eventIds.length === 3));
  assert.match(added.filter(n => n.kind === 'reassign')[0].note, /王建国 休假，工作交接/);
  /* 休假期间不再被推荐、不能接单 */
  assert.notEqual(QCC.recommendOwner({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' }).staff.id, 'S001');
  const c = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });
  assert.equal(QCC.transition(c.id, 'assign', { ownerId: 'S001' }).ok, false);
});

check('休假交接：留空的不交接并提示需交接；本科室没人时按代管科室；从人员表可完成交接', () => {
  fresh();
  /* 病理科只有吴丽华一人（种子里的 DX-2026-0001 也是她的）：她休假时，名下事件只能交给代管科室病案室 */
  const e = mk({ dept: '病理科', hospital: '江西省肿瘤医院' });
  assert.equal(QCC.transition(e.id, 'assign', { ownerId: 'S007' }).ok, true);
  const plan = QCC.handoverPlan('S007');
  assert.equal(plan.length, 2, '名下 2 条在办都在交接清单里');
  assert.ok(plan.every(p => p.crossDept && p.staff.dept === '病案室'), '本科室没人接，按代管科室');
  /* 只交接其中一条、另一条留空：留空的保留在原责任人名下 */
  const res = QCC.runHandover('S007', [{ eventId: e.id, toId: '' }, { eventId: 'DX-2026-0001', toId: 'S009' }], true);
  assert.deepEqual([res.done, res.kept], [1, 1]);
  assert.equal(QCC.findEvent(e.id).ownerId, 'S007', '留空的事件保留在原责任人名下');
  assert.equal(QCC.findEvent(e.id).dept, '病理科');
  assert.equal(QCC.findEvent('DX-2026-0001').ownerId, 'S009');
  /* 派单条把这件事说出来 */
  const html = render('qcc-events');
  assert.ok(html.includes('休假人员名下在办 1 条（吴丽华 1 条），需交接'), '派单条提示休假人员名下还有在办');
  assert.ok(html.includes('data-qcc="evStaff"'), '派单条有「人员与在岗」入口');
  /* 人员与在岗弹窗：休假的人有「交接在办」入口，在岗的人有「标记休假」 */
  QCC.evStaff();
  let m = modal();
  assert.ok(m, '人员与在岗弹窗应打开');
  assert.ok(m.innerHTML.includes('交接在办 1 条'));
  assert.ok(m.innerHTML.includes('在办 1 条待交接'));
  assert.ok(m.innerHTML.includes('标记休假'));
  assert.ok(m.innerHTML.includes('恢复在岗'));
  /* 交接弹窗：默认选中建议接收人，确认后事件转出、责任科室跟随、时间线留痕 */
  QCC.evHandoverOpen('S007');
  const masks = document.querySelectorAll('.qcc-mask');
  const ho = masks[masks.length - 1];
  const sel = ho.querySelector('.qce-ho-sel');
  assert.equal(sel.value, 'S009', '默认选中建议接收人孙玉梅');
  assert.ok(ho.innerHTML.includes('暂不交接'));
  QCC.evHandoverOk();
  const after = QCC.findEvent(e.id);
  assert.equal(after.ownerId, 'S009');
  assert.equal(after.dept, '病案室', '跨科室交接后责任科室跟随');
  assert.equal(after.timeline.slice(-1)[0].type, '休假交接');
  assert.equal(QCC.openEventsOf('S007').length, 0);
  assert.equal(document.querySelectorAll('.qcc-mask').length, 0, '交接后弹窗关闭');
});

check('标记休假：没有在办事件时直接确认；有在办事件先进交接弹窗，也可直接休假', () => {
  fresh();
  QCC.evDutyLeave('S003');
  let m = modal();
  assert.ok(m && m.innerHTML.includes('名下没有在办事件'), '先确认');
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), true, '确认前不改状态');
  m.querySelector('[data-qcc="__confirm__"]').click();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), false);
  assert.equal(document.querySelectorAll('.qcc-mask').length, 0);
  /* 名下有在办事件：进交接弹窗，不直接改状态 */
  QCC.evDutyLeave('S001');
  m = modal();
  assert.ok(m.innerHTML.includes('休假交接') && m.innerHTML.includes('qce-ho-sel'));
  assert.equal(QCC.isOnDuty(QCC.staffOf('S001')), true, '未经确认不改在岗状态');
  QCC.evHandoverSkip();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S001')), false);
  assert.equal(QCC.openEventsOf('S001').length, 1, '事件保留在原责任人名下');
  /* 恢复在岗：不改事件归属 */
  QCC.evDutyOn('S001');
  m = modal();
  m.querySelector('[data-qcc="__confirm__"]').click();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S001')), true);
  assert.equal(QCC.openEventsOf('S001').length, 1);
});

check('休假返岗日期：到期仍未恢复在岗时在派单条与人员表提醒；恢复后记录清除；日期不能早于今天', () => {
  fresh();
  const d = days => QCC.fmtDate(new Date(Date.now() + days * 86400000));
  QCC.setDuty('S003', 'leave', d(3));
  assert.equal(QCC.db.staffLeave.S003.until, d(3));
  QCC.reload();
  assert.equal(QCC.leaveDue().length, 0, '未到期不提醒');
  assert.ok(!render('qcc-events').includes('休假已到期'));
  /* 把返岗日期拨到昨天：仍没有恢复在岗 */
  QCC.db.staffLeave.S003.until = d(-1);
  QCC.save();
  const due = QCC.leaveDue();
  assert.equal(due.length, 1);
  assert.equal(due[0].staff.id, 'S003');
  const text = '张启明 的休假已到期（预计 ' + d(-1).slice(5) + ' 返岗），请确认是否恢复在岗';
  assert.ok(render('qcc-events').includes(text), '派单条提醒');
  QCC.evStaff();
  let m = modal();
  assert.ok(m.innerHTML.includes('的休假已到期'), '人员表顶部提醒');
  assert.ok(m.innerHTML.includes('已到期，请确认') && m.innerHTML.includes(' 至 ' + d(-1).slice(5)), '人员表标出日期与已到期');
  closeModals();
  /* 不会自动恢复：提醒归提醒，在岗状态要人确认 */
  assert.equal(QCC.isOnDuty(QCC.staffOf('S003')), false);
  QCC.setDuty('S003', '');
  assert.equal('S003' in QCC.db.staffLeave, false, '恢复在岗后返岗日期随之清除');
  assert.equal(QCC.leaveDue().length, 0);
  /* 标记休假的弹窗里可以填返岗日期；早于当天的被拒 */
  QCC.evDutyLeave('S012');
  m = modal();
  assert.ok(m.innerHTML.includes('evLeaveUntil'), '弹窗里有返岗日期');
  document.getElementById('evLeaveUntil').value = d(-2);
  m.querySelector('[data-qcc="__confirm__"]').click();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S012')), true, '日期不合法时不改状态');
  assert.ok(modal(), '弹窗不关');
  assert.equal(lastToast().msg, '预计返岗日期不能早于今天');
  document.getElementById('evLeaveUntil').value = d(5);
  m.querySelector('[data-qcc="__confirm__"]').click();
  assert.equal(QCC.isOnDuty(QCC.staffOf('S012')), false);
  assert.equal(QCC.db.staffLeave.S012.until, d(5));
  assert.equal(modal(), null);
  assert.match(lastToast().msg, /预计 \d{2}-\d{2} 返岗/);
  QCC.setDuty('S012', '');
});

check('过载提示：责任科室在岗人员都到了预警线时，派单条与推荐说明都说出来', () => {
  fresh();
  /* 把放疗科唯一在岗的张启明压到预警线 */
  for (let i = 0; i < QCC.LOAD_WARN; i++) {
    const x = mk({ dept: '放疗科', hospital: '江西省肿瘤医院' });
    assert.equal(QCC.transition(x.id, 'assign', { ownerId: 'S003' }).ok, true);
  }
  const pend = mk({ dept: '放疗科', hospital: '江西省肿瘤医院' });
  assert.deepEqual(Array.from(QCC.overloadedDepts([pend]), o => [o.dept, o.minLoad, o.count]), [['放疗科', 8, 1]]);
  assert.equal(QCC.overloadedDepts([mk({ dept: '外科', hospital: '江西省肿瘤医院' })]).length, 0, '未过载的科室不在其中');
  const rec = QCC.recommendOwner({ dept: '放疗科', hospital: '江西省肿瘤医院' });
  assert.equal(rec.staff.id, 'S003', '仍派给其中最空的人，不自动跨科室');
  assert.match(rec.reason, /本科室人员均已负荷偏高（本批派完后在办 8）/);
  assert.match(render('qcc-events'), /1 条的责任科室已全员过载/);
});

check('延期申请：申请后待审批期间超时不升级；批准后新时限从批准时刻起算，双方有通知与留痕', () => {
  fresh();
  const ev = QCC.findEvent('DX-2026-0002');            /* 王建国，处理中 */
  ev.dueAt = '2020-01-01 00:00';
  QCC.save();
  const r = QCC.transition(ev.id, 'extendRequest', { hours: 48, category: '等待原始资料', reason: '需等病理科补录报告' });
  assert.equal(r.ok, true);
  assert.equal(QCC.findEvent(ev.id).extension.status, 'pending');
  assert.equal(QCC.findEvent(ev.id).extensionCount, 1);
  assert.match(QCC.findEvent(ev.id).timeline.slice(-1)[0].note, /申请延长 48 小时；等待原始资料：需等病理科补录报告/);
  assert.equal(notes('extReq', QCC.REVIEWER_ID).length, 1);
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 24, reason: '重复' }).ok, false, '待审批期间不能重复申请');
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(ev.id).status, '处理中', '待审批期间超时不升级');
  assert.equal(QCC.noticesFor(ev.id, QCC.REVIEWER_ID).filter(n => n.kind === 'escalate').length, 0);
  const r2 = QCC.transition(ev.id, 'extendResolve', { approve: true, note: '同意，请抓紧' });
  assert.equal(r2.ok, true);
  const a = QCC.findEvent(ev.id);
  assert.equal(a.extension.status, 'approved');
  assert.equal(a.extension.until, a.dueAt);
  const hours = (QCC.parseTime(a.dueAt) - Date.now()) / 3600000;
  assert.ok(hours > 47.9 && hours <= 48, '新时限 = 批准时刻 + 48 小时：' + hours.toFixed(2));
  assert.match(a.timeline.slice(-1)[0].note, /^处理时限延至 .+（延长 48 小时）；审批意见：同意，请抓紧$/);
  assert.match(notes('extApprove', 'S001')[0].note, /处理时限延至 .+；同意，请抓紧/);
  /* 已超时升级的事件批准延期后，升级态解除 */
  const x = QCC.findEvent('DX-2026-0008');             /* 陈志远，已升级 */
  assert.equal(QCC.transition(x.id, 'extendRequest', { hours: 24, category: '其他', reason: '外出会诊' }).ok, true);
  assert.equal(QCC.transition(x.id, 'extendResolve', { approve: true }).ok, true);
  assert.equal(QCC.findEvent(x.id).status, '处理中');
  assert.match(QCC.findEvent(x.id).timeline.slice(-1)[0].note, /升级态解除/);
});

check('延期申请：驳回须填原因，驳回后超时照常升级；同一事件最多申请 2 次；转派或提交修正后申请失效', () => {
  fresh();
  const ev = QCC.findEvent('DX-2026-0002');
  ev.dueAt = '2020-01-01 00:00';
  QCC.save();
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 12, reason: 'A' }).ok, false, '时长必须是 24 / 48 / 72');
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 24 }).ok, false, '原因必填');
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 24, category: '其他', reason: '需要外出会诊' }).ok, true);
  assert.equal(QCC.transition(ev.id, 'extendResolve', { approve: false, note: ' ' }).ok, false, '驳回原因必填');
  assert.equal(QCC.transition(ev.id, 'extendResolve', { approve: false, note: '可在原时限内完成' }).ok, true);
  assert.equal(QCC.findEvent(ev.id).extension.status, 'rejected');
  assert.match(notes('extReject', 'S001')[0].note, /可在原时限内完成/);
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(ev.id).status, '已升级', '驳回后，已超时的事件照常升级');
  /* 第二次申请后撤回：仍计入次数，第三次被拒 */
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 24, category: '其他', reason: 'B' }).ok, true);
  assert.equal(QCC.transition(ev.id, 'extendCancel', {}).ok, true);
  assert.equal(QCC.findEvent(ev.id).extension.status, 'cancelled');
  assert.match(QCC.transition(ev.id, 'extendRequest', { hours: 24, reason: 'C' }).msg, /最多申请延期 2 次/);
  /* 转派后挂着的申请失效；提交修正后同样失效 */
  QCC.transition('DX-2026-0009', 'extendRequest', { hours: 24, category: '其他', reason: 'D' });
  assert.equal(QCC.transition('DX-2026-0009', 'reassign', { ownerId: 'S002', reason: '调整' }).ok, true);
  assert.equal(QCC.findEvent('DX-2026-0009').extension.status, 'superseded');
  QCC.transition('DX-2026-0006', 'extendRequest', { hours: 24, category: '其他', reason: 'E' });
  QCC.submitCorrection('DX-2026-0006', { before: 'A', after: 'B', reason: '已修正' });
  assert.equal(QCC.findEvent('DX-2026-0006').extension.status, 'superseded');
});

check('延期申请：责任人详情页有入口与卡片、待办显示「延期待审」；审核人待办多出延期申请并可批准', () => {
  fresh();
  QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  QCC.setRole('owner');
  setOwner('S002');
  let html = render('qcc-event|DX-2026-0005');
  assert.ok(html.includes('data-qcc="evExtendNew"'), '责任人在详情页可以申请延期');
  /* 别人名下的事件：没有入口，直接调用也会被挡 */
  QCC.evExtendNew('DX-2026-0002');
  assert.equal(modal(), null);
  QCC.evExtendNew('DX-2026-0005');
  let m = modal();
  assert.ok(m && m.innerHTML.includes('申请延期'));
  setSel('evExHours', '48');
  setSel('evExCat', '需患者随访核实');
  document.getElementById('evExReason').value = '患者暂无法联系，已电话 3 次，预计本周内可核实';
  QCC.evExtendSubmit('DX-2026-0005');
  assert.equal(QCC.findEvent('DX-2026-0005').extension.status, 'pending');
  assert.equal(document.querySelectorAll('.qcc-mask').length, 0, '提交后弹窗关闭');
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('延期申请（待审批）'));
  assert.ok(html.includes('延期申请待审批'), '时限旁标出待审批');
  assert.ok(html.includes('data-qcc="evExtendCancel"'), '申请人可以撤回');
  assert.ok(!html.includes('data-qcc="evExtendNew"'), '待审批期间不能再次申请');
  html = render('qcc-todo');
  assert.ok(html.includes('延期待审'), '责任人待办里显示延期待审');
  /* 审核人：待办里出现延期申请，详情页可批准 / 驳回，没有撤回按钮 */
  QCC.setRole('reviewer');
  html = render('qcc-todo');
  assert.ok(html.includes('延期申请：') && html.includes('申请延长 48 小时'), '审核人待办里有延期申请');
  assert.ok(html.includes('延期申请 1'), '顶部统计含延期申请数');
  html = render('qcc-event|DX-2026-0005');
  assert.ok(html.includes('data-qcc="evExtendApprove"') && html.includes('data-qcc="evExtendReject"'));
  assert.ok(!html.includes('data-qcc="evExtendCancel"'));
  QCC.evExtendApprove('DX-2026-0005');
  m = modal();
  assert.ok(m.innerHTML.includes('批准后处理时限延至'), '批准前写明新时限');
  QCC.evExtendApproveOk('DX-2026-0005');
  assert.equal(QCC.findEvent('DX-2026-0005').extension.status, 'approved');
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('延期申请（已批准）'));
  /* 申请人看到结果，且还能再申请一次 */
  QCC.setRole('owner');
  html = render('qcc-event|DX-2026-0005');
  assert.ok(html.includes('data-qcc="evExtendNew"'));
  assert.ok(html.includes('已批准，处理时限延至'));
  /* 驳回：原因必填 */
  QCC.evExtendNew('DX-2026-0005');
  setSel('evExHours', '24'); setSel('evExCat', '其他');
  document.getElementById('evExReason').value = '仍需核实';
  QCC.evExtendSubmit('DX-2026-0005');
  QCC.setRole('reviewer');
  QCC.evExtendReject('DX-2026-0005');
  m = modal();
  QCC.evExtendRejectOk('DX-2026-0005');
  assert.ok(modal(), '没填原因时弹窗不关');
  assert.equal(QCC.findEvent('DX-2026-0005').extension.status, 'pending');
  document.getElementById('evExRejectNote').value = '请按原时限处理';
  QCC.evExtendRejectOk('DX-2026-0005');
  assert.equal(QCC.findEvent('DX-2026-0005').extension.status, 'rejected');
  assert.equal(modal(), null);
});

check('已读：从列表打开详情即清掉该事件的通知红点', () => {
  fresh();
  QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  QCC.setRole('owner');
  setOwner('S002');
  render('qcc-events');
  assert.equal(QCC.hasUnread('DX-2026-0005', 'S002'), true);
  QCC.evOpen('DX-2026-0005');
  assert.equal(QCC.hasUnread('DX-2026-0005', 'S002'), false);
  assert.ok(document.getElementById('pageContainer').innerHTML.includes('偏差事件详情'));
});

check('本人复核提醒：审核人验证自己提交的修正时给出提示，并在时间线留痕', () => {
  fresh();
  QCC.setRole('owner');
  setOwner('S010');
  const e = mk({ ownerId: 'S010', dept: '登记处' });
  QCC.submitCorrection(e.id, { before: 'A', after: 'B', reason: '本人修正' });
  QCC.setRole('reviewer');
  QCC.evVerifyPass(e.id);
  let m = modal();
  assert.ok(m, '确认弹窗应打开');
  assert.ok(m.innerHTML.includes('按职责分离原则应由他人验证'));
  m.querySelector('[data-qcc="__confirm__"]').click();
  const node = QCC.findEvent(e.id).timeline.slice(-1)[0];
  assert.equal(node.type, '验证通过');
  assert.match(node.note, /本人复核/);
  /* 验证别人提交的修正没有这段提示 */
  QCC.evVerifyPass('DX-2026-0003');
  m = modal();
  assert.ok(!m.innerHTML.includes('按职责分离原则应由他人验证'));
});

/* ---------------- 审核侧：环节判定 / 时限与催办 / 待办补全 ---------------- */

check('环节判定：事件停在谁手里、时限到哪；同时挂着的取最早到期的', () => {
  fresh();
  const at = h => QCC.fmt(new Date(Date.now() + h * 3600000));
  /* 种子：DX-2026-0003 已修正、DX-2026-0004 已验证、DX-2026-0005 待分配、DX-2026-0006 处理中无申请 */
  let st = QCC.stageOf(QCC.findEvent('DX-2026-0003'));
  assert.equal(st.kind, 'verify');
  assert.equal(st.label, '验证');
  assert.equal(st.dueAt, QCC.fmt(new Date(QCC.parseTime(st.at).getTime() + 24 * 3600000)), '验证时限 = 提交时刻 + 24 小时');
  assert.equal(QCC.stageOf(QCC.findEvent('DX-2026-0004')).kind, 'close');
  st = QCC.stageOf(QCC.findEvent('DX-2026-0005'));
  assert.equal(st.kind, 'assign');
  assert.equal(st.dueAt, QCC.findEvent('DX-2026-0005').dueAt, '待指派的时限就是它的处理时限');
  assert.equal(QCC.stageOf(QCC.findEvent('DX-2026-0006')), null, '处理中且没有申请：在责任人手里，没有审核侧环节');
  /* 转派申请与延期申请同时挂着：取最早到期的 */
  const e = QCC.findEvent('DX-2026-0002');
  QCC.transition(e.id, 'transferRequest', { category: '其他', reason: '申请一' });
  QCC.transition(e.id, 'extendRequest', { hours: 24, category: '其他', reason: '申请二' });
  e.extension.at = at(-3);                         /* 延期申请是 3 小时前提的，比转派申请更早到期 */
  QCC.save();
  assert.equal(QCC.stageOf(e).kind, 'extend');
  e.transfer.at = at(-3.5);
  QCC.save();
  assert.equal(QCC.stageOf(e).kind, 'transfer');
  /* 谁能办：审核人能指派 / 验证 / 审批，不能关闭；管理员都能；责任人都不行 */
  QCC.setRole('reviewer');
  assert.equal(QCC.canHandleStage({ kind: 'assign' }), true);
  assert.equal(QCC.canHandleStage({ kind: 'verify' }), true);
  assert.equal(QCC.canHandleStage({ kind: 'extend' }), true);
  assert.equal(QCC.canHandleStage({ kind: 'close' }), false);
  QCC.setRole('owner');
  assert.equal(['assign', 'verify', 'close', 'transfer', 'extend'].some(k => QCC.canHandleStage({ kind: k })), false);
});

check('审核侧催办：刚超时催处理人，两倍超时上报管理员；每档只发一次，办结后未读清掉', () => {
  fresh();
  const n0 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  const rem = QCC.db.notifications.slice(n0).filter(x => x.kind === 'remind');
  /* 种子里 DX-2026-0003 已修正 4 天、DX-2026-0004 已验证 7 天，第一次扫描就已是两倍超时：
     审核人收到「待验证」催办；管理员本人收到上报（待验证翻倍 + 待关闭），合并成一条摘要 */
  const toRev = rem.filter(x => x.to === QCC.REVIEWER_ID), toAdm = rem.filter(x => x.to === QCC.ADMIN_INBOX);
  assert.equal(toRev.length, 1);
  assert.equal(toRev[0].eventId, 'DX-2026-0003');
  assert.match(toRev[0].note, /修正已提交 \d+ 小时未验证/);
  assert.equal(toAdm.length, 1, '管理员的催办合并成一条摘要');
  assert.deepEqual(Array.from(toAdm[0].eventIds).sort(), ['DX-2026-0003', 'DX-2026-0004']);
  assert.equal(toAdm[0].note, '待验证超时已翻倍 1、待关闭超时已翻倍 1');
  /* 管理员的铃铛、待办按「当前责任人 + 管理员本人」两个信箱取通知 */
  QCC.setRole('admin');
  assert.ok(QCC.notificationsFor(QCC.inboxOwner()).some(x => x.kind === 'remind'));
  assert.equal(QCC.unreadCount(QCC.ADMIN_INBOX), 1);
  /* 再扫一遍不重复催 */
  const n1 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  assert.equal(QCC.db.notifications.slice(n1).filter(x => x.kind === 'remind').length, 0);
  /* 审核人验证通过后：指向这条事件的未读随之清掉 */
  QCC.setRole('reviewer');
  assert.equal(QCC.hasUnread('DX-2026-0003', QCC.REVIEWER_ID), true);
  assert.equal(QCC.transition('DX-2026-0003', 'verify', { pass: true }).ok, true);
  assert.equal(QCC.hasUnread('DX-2026-0003', QCC.REVIEWER_ID), false);
  /* 关闭后：管理员信箱里这条事件的未读清掉 */
  QCC.setRole('admin');
  assert.equal(QCC.hasUnread('DX-2026-0004', QCC.ADMIN_INBOX), true);
  assert.equal(QCC.transition('DX-2026-0004', 'close', {}).ok, true);
  assert.equal(QCC.hasUnread('DX-2026-0004', QCC.ADMIN_INBOX), false);
  /* 驳回后责任人再次提交：按新的提交时刻重新计验证时限 */
  const x = QCC.findEvent('DX-2026-0009');
  QCC.setRole('owner');
  setOwner('S011');
  QCC.submitCorrection(x.id, { before: 'A', after: 'B', reason: '第一次提交' });
  const n2 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  assert.equal(QCC.db.notifications.slice(n2).filter(v => v.kind === 'remind').length, 0, '刚提交，没超时');
  QCC.setRole('reviewer');
  QCC.transition(x.id, 'verify', { pass: false, rejectReason: '请补充依据' });
  QCC.setRole('owner');
  QCC.submitCorrection(x.id, { before: 'A', after: 'C', reason: '补充依据后再提交' });
  const ev = QCC.findEvent(x.id);
  const submitted = () => ev.timeline.filter(v => v.type === '提交修正').slice(-1)[0];
  /* 第一档：超时 25 小时，只催处理人 */
  submitted().t = QCC.fmt(new Date(Date.now() - 25 * 3600000));
  QCC.save();
  const n3 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  const first = QCC.db.notifications.slice(n3).filter(v => v.kind === 'remind');
  assert.equal(first.length, 1);
  assert.equal(first[0].to, QCC.REVIEWER_ID);
  assert.equal(first[0].eventId, x.id);
  assert.match(first[0].note, /修正已提交 25 小时未验证/);
  /* 第二档：同一环节超时达到 49 小时，上报管理员；处理人已在第一档催过，不重复。
     这里靠改提交时刻来模拟时间流逝，环节的标识（类型 + 提交时刻）会跟着变，
     所以要把「第一档已催过」的记录一起挪过去 */
  const wasKey = 'verify@' + submitted().t;
  submitted().t = QCC.fmt(new Date(Date.now() - 49 * 3600000));
  ev.stageReminded['verify@' + submitted().t] = ev.stageReminded[wasKey];
  delete ev.stageReminded[wasKey];
  QCC.save();
  const n4 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  const second = QCC.db.notifications.slice(n4).filter(v => v.kind === 'remind');
  assert.equal(second.length, 1);
  assert.equal(second[0].to, QCC.ADMIN_INBOX);
  assert.match(second[0].note, /验证已超时 49 小时（时限 24 小时的两倍）/);
  /* 再往后扫不重复 */
  const n5 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  assert.equal(QCC.db.notifications.slice(n5).filter(v => v.kind === 'remind').length, 0);
});

check('延期豁免有边界：超过审批时限仍未批准，事件照常升级并说明原因', () => {
  fresh();
  const ev = QCC.findEvent('DX-2026-0002');
  ev.dueAt = '2020-01-01 00:00';
  QCC.save();
  assert.equal(QCC.transition(ev.id, 'extendRequest', { hours: 24, category: '其他', reason: '外出会诊' }).ok, true);
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(ev.id).status, '处理中', '审批时限（4 小时）内：超时不升级');
  /* 把申请时间拨到 5 小时前 */
  QCC.findEvent(ev.id).extension.at = QCC.fmt(new Date(Date.now() - 5 * 3600000));
  QCC.save();
  const n0 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  const after = QCC.findEvent(ev.id);
  assert.equal(after.status, '已升级', '过了审批时限仍未批：不再豁免');
  assert.match(after.timeline.slice(-1)[0].note, /延期申请已超过审批时限仍未批准，不再豁免/);
  const added = QCC.db.notifications.slice(n0);
  assert.ok(added.some(x => x.kind === 'escalate' && x.to === 'S001' && /延期申请尚未批准/.test(x.note)), '责任人收到升级通知并说明原因');
  assert.ok(added.some(x => x.kind === 'escalate' && x.to === QCC.REVIEWER_ID && /延期申请超时未批/.test(x.note)), '督办人收到的是「超时未批」口径');
  assert.ok(added.some(x => x.kind === 'remind' && /延期申请已 5 小时未审批/.test(x.note)), '同时催办审批');
  assert.equal(QCC.findEvent(ev.id).extension.status, 'pending', '申请本身还在，批准后仍可解除升级态');
  assert.equal(QCC.transition(ev.id, 'extendResolve', { approve: true }).ok, true);
  assert.equal(QCC.findEvent(ev.id).status, '处理中');
});

check('待指派：新建的待分配事件即时通知审核人；指派完成后这条通知不再挂着未读', () => {
  fresh();
  const mine = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });      /* 指定了责任人的不发 */
  assert.equal(QCC.findEvent(mine.id).ownerId, '', 'mk 默认不指定责任人');
  const pend = QCC.notificationsFor(QCC.REVIEWER_ID).filter(x => x.kind === 'pendingAssign');
  assert.equal(pend.length, 1);
  assert.equal(pend[0].eventId, mine.id);
  assert.match(pend[0].note, /新事件待指派：责任科室 肿瘤内科/);
  assert.equal(QCC.hasUnread(mine.id, QCC.REVIEWER_ID), true);
  assert.equal(QCC.transition(mine.id, 'assign', { ownerId: 'S002' }).ok, true);
  assert.equal(QCC.hasUnread(mine.id, QCC.REVIEWER_ID), false, '指派后审核人的待指派通知随之已读');
  assert.equal(QCC.unreadCount(QCC.REVIEWER_ID), 0);
  /* 建单即指派的事件没有「待指派」通知 */
  const direct = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院', ownerId: 'S001' });
  assert.equal(QCC.noticesFor(direct.id, QCC.REVIEWER_ID).filter(x => x.kind === 'pendingAssign').length, 0);
});

check('待办补全：审核人看到待指派 / 待验证并带本环节时限；管理员另有待关闭；责任人没有这些', () => {
  fresh();
  QCC.setRole('reviewer');
  let html = render('qcc-todo');
  /* 种子：DX-2026-0005、DX-2026-0010 待指派；DX-2026-0003 已修正 */
  assert.ok(html.includes('待指派：'), '审核人待办里有待指派的事件');
  assert.ok(html.includes('待指派 2'), '顶部统计含待指派数');
  assert.ok(html.includes('验证时限：已超时'), '待验证显示的是验证时限，不是责任人的处理倒计时');
  assert.ok(html.includes('待办含：待指派的事件、待验证的修正、待处理的转派申请、待审批的延期申请'));
  assert.ok(!html.includes('待关闭：'), '审核人不能关闭事件，待办里没有待关闭');
  assert.ok(html.includes('data-qcc="todoAssign"'), '待指派可以直接在待办里指派');
  /* 管理员：多出待关闭，带关闭时限 */
  QCC.setRole('admin');
  html = render('qcc-todo');
  assert.ok(html.includes('待关闭：') && html.includes('关闭时限：已超时'), '管理员待办里有待关闭');
  assert.ok(html.includes('管理员另有：待指派、待验证、待关闭'));
  /* 责任人：只有自己的在办事件 */
  QCC.setRole('owner');
  html = render('qcc-todo');
  assert.ok(!html.includes('待指派：') && !html.includes('待关闭：'));
  /* 在待办里直接指派：打开选人弹窗，确认后回到待办，待指派少一条 */
  QCC.setRole('reviewer');
  render('qcc-todo');
  QCC.actions.todoAssign('DX-2026-0005');
  let m = modal();
  assert.ok(m && m.innerHTML.includes('快速分配'), '打开选人弹窗');
  QCC.evPickOk();
  assert.equal(QCC.findEvent('DX-2026-0005').ownerId !== '', true);
  assert.equal(document.querySelectorAll('.qcc-mask').length, 0);
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('待指派 1'), '指派后待办里的待指派随之减少：' + (html.match(/待指派 \d+/g) || []).join(','));
  assert.ok(!html.includes('data-qcc="todoAssign" data-arg="DX-2026-0005"'));
});

check('详情页：审核侧环节有时限提示，超时为红色；无权处理的人看不到', () => {
  fresh();
  QCC.setRole('reviewer');
  let html = render('qcc-event|DX-2026-0003');
  assert.ok(html.includes('修正已提交，等待验证：已超过验证时限'), '已超时的验证环节红色提示');
  /* 顶部的时限也跟着环节走：不再显示责任人的「处理时限：已超时 87 小时」 */
  assert.ok(/qce-hi-cd">验证时限：已超时 \d+ 小时/.test(html), '顶部显示验证时限');
  assert.ok(!/qce-hi-cd">处理时限：/.test(html), '顶部不再显示处理时限');
  QCC.setRole('admin');
  html = render('qcc-event|DX-2026-0006');
  assert.ok(/qce-hi-cd">处理时限：/.test(html), '在责任人手里的事件，顶部仍是处理时限');
  QCC.setRole('admin');
  html = render('qcc-event|DX-2026-0004');
  assert.ok(html.includes('已验证，等待关闭：已超过关闭时限'));
  html = render('qcc-event|DX-2026-0005');
  assert.ok(!html.includes('等待关闭') && !html.includes('等待验证'), '待指派由未指派提示覆盖，不重复');
  QCC.setRole('owner');
  html = render('qcc-event|DX-2026-0003');
  assert.ok(!html.includes('修正已提交，等待验证：'), '责任人不看审核侧的时限提示');
  /* 未超时的申请：提示里写明审批时限与规则 */
  QCC.setRole('owner');
  setOwner('S001');
  QCC.transition('DX-2026-0002', 'extendRequest', { hours: 24, category: '其他', reason: '外出会诊' });
  QCC.setRole('reviewer');
  html = render('qcc-event|DX-2026-0002');
  assert.ok(html.includes('延期申请待审批：延期审批时限至'), '审批时限写在提示里');
  assert.ok(html.includes('逾期未批则照常升级'));
});

/* ---------------- 角色 × 状态 → 可见操作（按钮矩阵） ----------------
   按钮散落在操作栏、申请卡片、待办行、派单条里，各自按权限显隐。
   这张矩阵是兜底的网：哪个角色在哪个状态下不该看到的按钮漏出来了，这里会直接报出来。 */

/* 导航与视图类按钮（翻页、排序、重置筛选）不算「操作」 */
const NAV_ACTIONS = { evBack: 1, evOpen: 1, evGoPatient: 1, evOpenOrigin: 1, evOwnerSwitch: 1, evPage: 1, evSort: 1, evFilterReset: 1 };
function actionsIn(html) {
  const set = new Set();
  for (const m of String(html).matchAll(/data-qcc="(ev[A-Za-z0-9_]+)"/g)) if (!NAV_ACTIONS[m[1]]) set.add(m[1]);
  return Array.from(set).sort();
}
function detailActions(role, ownerId, eventId) {
  QCC.setRole(role);
  if (ownerId) setOwner(ownerId);
  return actionsIn(render('qcc-event|' + eventId));
}
const same = (a, b, msg) => assert.deepEqual(a, Array.from(b).sort(), msg);

check('按钮矩阵 · 详情页：每个角色在每个状态下看到的操作', () => {
  fresh();
  const un = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });                 /* 待分配 */
  const open = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });               /* 处理中，李慧敏 */
  QCC.transition(open.id, 'assign', { ownerId: 'S002' });
  const tr = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });                 /* 挂着转派申请 */
  QCC.transition(tr.id, 'assign', { ownerId: 'S002' });
  QCC.setRole('owner'); setOwner('S002');
  QCC.transition(tr.id, 'transferRequest', { category: '其他', reason: '申请一' });
  const ext = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });                /* 挂着延期申请 */
  QCC.transition(ext.id, 'assign', { ownerId: 'S002' });
  QCC.transition(ext.id, 'extendRequest', { hours: 24, category: '其他', reason: '申请二' });
  const fixed = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });              /* 已修正 */
  QCC.transition(fixed.id, 'assign', { ownerId: 'S002' });
  QCC.submitCorrection(fixed.id, { before: 'A', after: 'B', reason: '已修正' });
  const verified = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });           /* 已验证 */
  QCC.transition(verified.id, 'assign', { ownerId: 'S002' });
  QCC.submitCorrection(verified.id, { before: 'A', after: 'B', reason: '已修正' });
  QCC.setRole('reviewer');
  QCC.transition(verified.id, 'verify', { pass: true });
  const closed = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });             /* 关闭 */
  QCC.transition(closed.id, 'assign', { ownerId: 'S002' });
  QCC.submitCorrection(closed.id, { before: 'A', after: 'B', reason: '已修正' });
  QCC.transition(closed.id, 'verify', { pass: true });
  QCC.setRole('admin');
  QCC.transition(closed.id, 'close', {});
  const states = { un, open, tr, ext, fixed, verified, closed };

  /* 发现人：任何状态下都没有操作按钮 */
  Object.keys(states).forEach(k => same(detailActions('reporter', '', states[k].id), [], '发现人在 ' + k + ' 下不应有任何操作'));

  /* 责任人本人（李慧敏） */
  same(detailActions('owner', 'S002', un.id), [], '责任人看待分配');
  same(detailActions('owner', 'S002', open.id), ['evFixToggle', 'evTransferNew', 'evExtendNew'], '责任人看处理中');
  same(detailActions('owner', 'S002', tr.id), ['evFixToggle', 'evTransferCancel', 'evExtendNew'], '责任人看挂着转派申请：能撤回，不能再申请转派');
  same(detailActions('owner', 'S002', ext.id), ['evFixToggle', 'evTransferNew', 'evExtendCancel'], '责任人看挂着延期申请：能撤回，不能再申请延期');
  same(detailActions('owner', 'S002', fixed.id), [], '责任人看已修正：等验证');
  same(detailActions('owner', 'S002', verified.id), [], '责任人看已验证：等关闭');
  same(detailActions('owner', 'S002', closed.id), [], '责任人看关闭：只读');
  /* 别人名下的事件：责任人什么都不能做 */
  same(detailActions('owner', 'S001', open.id), [], '责任人看别人名下的事件');

  /* 审核人 */
  same(detailActions('reviewer', '', un.id), ['evAssign'], '审核人看待分配');
  same(detailActions('reviewer', '', open.id), ['evReassign', 'evEscalate'], '审核人看处理中：不能替责任人提交修正');
  same(detailActions('reviewer', '', tr.id), ['evReassign', 'evEscalate', 'evTransferApprove', 'evTransferReject'], '审核人看转派申请');
  same(detailActions('reviewer', '', ext.id), ['evReassign', 'evEscalate', 'evExtendApprove', 'evExtendReject'], '审核人看延期申请');
  same(detailActions('reviewer', '', fixed.id), ['evVerifyPass', 'evVerifyFail'], '审核人看已修正');
  same(detailActions('reviewer', '', verified.id), [], '审核人看已验证：关闭是管理员的事');
  same(detailActions('reviewer', '', closed.id), [], '审核人看关闭');

  /* 管理员 */
  same(detailActions('admin', '', un.id), ['evAssign'], '管理员看待分配');
  same(detailActions('admin', '', open.id), ['evFixToggle', 'evReassign', 'evEscalate'], '管理员看处理中');
  same(detailActions('admin', '', tr.id), ['evFixToggle', 'evReassign', 'evEscalate', 'evTransferApprove', 'evTransferReject'], '管理员看转派申请');
  same(detailActions('admin', '', ext.id), ['evFixToggle', 'evReassign', 'evEscalate', 'evExtendApprove', 'evExtendReject'], '管理员看延期申请');
  same(detailActions('admin', '', fixed.id), ['evVerifyPass', 'evVerifyFail'], '管理员看已修正');
  same(detailActions('admin', '', verified.id), ['evClose'], '管理员看已验证');
  same(detailActions('admin', '', closed.id), [], '管理员看关闭');
});

check('按钮矩阵 · 列表与待办：派单、在岗类操作只有审核人 / 管理员看得到；发现人看不到别人的事件', () => {
  fresh();
  const un = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });
  const open = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });
  QCC.transition(open.id, 'assign', { ownerId: 'S002' });
  QCC.submitCorrection(open.id, { before: 'A', after: 'B', reason: '已修正' });
  const mine = mk({ dept: '肿瘤内科', hospital: '江西省肿瘤医院' });              /* 李慧敏在办 */
  QCC.transition(mine.id, 'assign', { ownerId: 'S002' });
  const DISPATCH = ['evAutoDispatch', 'evBatchAssign', 'evRebalance', 'evStaff', 'evQuickAssign'];
  /* 发现人：列表里只有「新建 / 导出」和进详情，没有勾选框 */
  QCC.setRole('reporter');
  let html = render('qcc-events');
  same(actionsIn(html).filter(x => DISPATCH.indexOf(x) >= 0), [], '发现人在列表里不应看到派单类操作');
  assert.ok(!html.includes('id="qceCheckAll"') && !html.includes('class="qce-td-check"><input'), '发现人没有批量勾选框（筛选条的多选不算）');
  same(actionsIn(html), ['evExport', 'evNew'], '发现人列表页的操作');
  /* 发现人的待办：没有偏差事件（既不是责任人，也没有审核侧环节） */
  html = render('qcc-todo');
  assert.ok(!/data-qcc="todoAssign"|data-qcc="todoTransfer"/.test(html), '发现人待办里没有指派 / 申请转派');
  /* 责任人（李慧敏）：自己的事件只有进详情与申请转派，没有派单类操作 */
  QCC.setRole('owner');
  setOwner('S002');
  html = render('qcc-events');
  same(actionsIn(html).filter(x => DISPATCH.indexOf(x) >= 0 || x === 'evReassign'), [], '责任人在列表里不应看到派单 / 转派');
  assert.ok(!/data-qcc="evStaff"/.test(html) && !/data-qcc="evDutyLeave"|data-qcc="evHandoverOk"/.test(html), '责任人没有在岗与交接入口');
  html = render('qcc-todo');
  assert.ok(!/data-qcc="todoAssign"/.test(html), '责任人待办里没有指派');
  assert.ok(html.includes('data-qcc="todoTransfer"'), '责任人待办里有申请转派');
  /* 审核人 / 管理员：派单条与待分配行的操作齐全 */
  ['reviewer', 'admin'].forEach(role => {
    QCC.setRole(role);
    html = render('qcc-events');
    DISPATCH.forEach(x => assert.ok(actionsIn(html).indexOf(x) >= 0, role + ' 列表缺少 ' + x));
    assert.ok(actionsIn(html).indexOf('evReassign') >= 0, role + ' 列表缺少转派');
    html = render('qcc-todo');
    ['todoAssign', 'todoGo'].forEach(x => assert.ok(html.indexOf('data-qcc="' + x + '"') >= 0, role + ' 待办缺少 ' + x));
    assert.ok(!/data-qcc="todoTransfer"/.test(html), role + ' 待办里没有申请转派');
  });
});

/* ---------------- 来源接入（最后执行：会接入画像接口并包装渲染入口） ---------------- */

check('来源接入：同步事件的创建人与派单人如实记为系统，通知合并，发现人视图可见', () => {
  let ISSUES = [];
  window.SP_QC_API = {
    listIssues() { return ISSUES; },
    hasIssue() { return true; },
    confirmReviewed() { return { ok: true }; },
    reopen() { return true; },
    supplement() { return { ok: false, msg: 'stub' }; },
    unsupplement() { return true; },
    openDrawer() { return true; },
    fieldMeta() { return null; },
    fieldLabel(k) { return k; },
    verifyRuleCount() { return 0; },
    issueOf() { return { missing: [], abnormal: [], verify: [] }; }
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'qc-center-sources.js'), 'utf8'), context,
    { filename: 'qc-center-sources.js' });
  fresh();
  /* 先空跑一次渲染：种子里的在办事件本来就有已超时的，渲染时的超时扫描会产生升级通知，
     不先消化掉，就会被算进「同步新增」里 */
  ISSUES = [];
  render('qcc-events');
  const n0 = QCC.db.notifications.length;
  const issue = (eventId, key, label) => ({
    eventId, patient: '患者' + eventId, reportCardNo: 'JX-' + eventId, hospital: '江西省肿瘤医院',
    missing: [{ key, label, dim: '随访与结局' }], abnormal: [], verify: []
  });
  ISSUES = [issue('TE901', 'lastfu', '末次随访日期'), issue('TE902', 'deathdate', '死亡日期'),
    issue('TE903', 'vital', '生存状态'), issue('TE904', 'grade', '分级')];
  render('qcc-events');
  const synced = QCC.db.events.filter(e => e.sourceModule === 'specialty-portrait');
  assert.equal(synced.length, 4);
  assert.ok(synced.every(e => e.createdBy === '系统同步 · 专科画像'));
  assert.ok(synced.every(e => e.timeline[0].by === '系统同步 · 专科画像'));
  assert.ok(synced.every(e => e.timeline[1].by === '系统自动派单'));
  /* 随访组 3 条：一人 2 条（摘要）、一人 1 条；病理科 1 条 → 4 条通知合并为 3 条 */
  const added = QCC.db.notifications.slice(n0);
  assert.equal(added.length, 3);
  assert.equal(added.filter(n => n.eventIds && n.eventIds.length === 2).length, 1);
  /* 发现人视图：同步事件与本人上报的可见，别人建的不见 */
  QCC.setRole('admin');
  const other = mk({ summary: '管理员建的事件', severity: '一般' });
  QCC.setRole('reporter');
  let html = render('qcc-events');
  /* 发现人视图共 14 条（种子 10 条创建人都是「登记处 · 县级」+ 同步 4 条），每页 10 条：
     同步事件排在第 2 页。管理员建的那条若在范围内也会落在这一页，所以在这一页做反向断言。 */
  QCC.evPage(2);
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(synced.every(e => html.includes(e.id)), '同步事件应出现在发现人视图');
  assert.ok(!html.includes(other.id), '别人建的事件不在发现人的数据范围内');
  /* 审核人兜底：登记处只剩审核人在岗时由审核人承接，自动派单的留痕里写明 */
  QCC.setRole('admin');
  QCC.setDuty('S015', 'leave');
  try {
    ISSUES = [issue('TE905', 'age', '年龄'), issue('TE906', 'region', '籍贯')];
    render('qcc-events');
    const reg = QCC.db.events.filter(e => e.sourceModule === 'specialty-portrait' && e.dept === '登记处');
    assert.equal(reg.length, 2);
    assert.ok(reg.every(e => e.ownerId === 'S010'), '登记处只剩审核人时派给审核人');
    assert.ok(reg.every(e => /本科室仅审核人在岗，由审核人承接，验证时需他人复核/.test(e.timeline[1].note)),
      '自动派单的留痕写明是审核人兜底');
  } finally { QCC.setDuty('S015', ''); }
});

console.log('\n' + count + ' checks passed');
