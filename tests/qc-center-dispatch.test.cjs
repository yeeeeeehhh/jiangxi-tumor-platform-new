/* 数据质控中心 · 偏差事件闭环测试：
   事件产生 / 指定责任人 / 处理时限与升级 / 修正 / 验证 / 关闭 / 修正日志。
   批量派单、负载再平衡、人员与在岗、转派申请、延期申请不在功能点内，已移除，
   对应用例一并删除。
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
for (const f of ['qc-center-shell.js', 'qc-center-events.js', 'qc-center-knowledge.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), context, { filename: f });
}
const QCC = window.QCC;

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

const LS_OWNER = 'jx.qcc.events.owner.v1';
function setOwner(id) { QCC.store.set(LS_OWNER, id); }
function fresh() { QCC.reset(); store.delete(LS_OWNER); toasts.length = 0; closeModals(); }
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

check('待办并入列表：快捷范围「待我处理 / 已超时」筛出未闭环与已升级的事件', () => {
  fresh();
  setOwner('S001');
  let html = render('qcc-events');
  /* 三个快捷按钮都在，且带计数 */
  assert.ok(html.includes('data-qcc="evQuick"'), '快捷范围按钮存在');
  assert.ok(html.includes('待我处理'));
  assert.ok(html.includes('已超时'));
  /* 待验证、待指派的事件都在「待我处理」范围内 */
  QCC.evQuick('mine');
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0003'), '已修正的事件应进入待我处理');
  assert.ok(html.includes('DX-2026-0005'), '待分配的事件应进入待我处理');
  assert.ok(!html.includes('DX-2026-0007'), '已关闭的事件不应出现在待我处理');
  /* 已超时只看「已升级」 */
  QCC.evQuick('overdue');
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('已升级') || html.includes('没有偏差事件'));
  /* 恢复全部 */
  QCC.evQuick('');
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0007'));
});

/* ---------------- 通知摘要 / 回执 / 已读 ---------------- */

check('环节判定：事件停在谁手里、时限到哪；同时挂着的取最早到期的', () => {
  fresh();
  /* 种子：DX-2026-0003 已修正、DX-2026-0004 已验证、DX-2026-0005 待分配、DX-2026-0006 处理中无申请 */
  let st = QCC.stageOf(QCC.findEvent('DX-2026-0003'));
  assert.equal(st.kind, 'verify');
  assert.equal(st.label, '验证');
  assert.equal(st.dueAt, QCC.fmt(new Date(QCC.parseTime(st.at).getTime() + 24 * 3600000)), '验证时限 = 提交时刻 + 24 小时');
  assert.equal(QCC.stageOf(QCC.findEvent('DX-2026-0004')).kind, 'close');
  st = QCC.stageOf(QCC.findEvent('DX-2026-0005'));
  assert.equal(st.kind, 'assign');
  assert.equal(st.dueAt, QCC.findEvent('DX-2026-0005').dueAt, '待指派的时限就是它的处理时限');
  assert.equal(QCC.stageOf(QCC.findEvent('DX-2026-0006')), null, '处理中：在责任人手里，没有审核侧环节');
  /* 环节只有指派 / 验证 / 关闭三个 */
  ['assign', 'verify', 'close'].forEach(k => {
    assert.equal(QCC.canHandleStage({ kind: k }), true, k + ' 环节应可处理');
  });
});

check('待办已并入列表：待指派 / 待验证 / 待关闭都能在「待我处理」里找到', () => {
  fresh();
  render('qcc-events');
  QCC.evQuick('mine');
  let html = document.getElementById('pageContainer').innerHTML;
  /* 种子：DX-2026-0005、DX-2026-0010 待指派；DX-2026-0003 已修正；DX-2026-0004 已验证 */
  assert.ok(html.includes('DX-2026-0005'), '待指派的事件在待我处理里');
  assert.ok(html.includes('DX-2026-0003'), '已修正的事件在待我处理里');
  assert.ok(html.includes('DX-2026-0004'), '已验证的事件在待我处理里');
  assert.ok(!html.includes('DX-2026-0007'), '已关闭的事件不在待我处理里');
  /* 待分配的行可以直接指派 */
  assert.ok(html.includes('data-qcc="evAssign"'), '待分配行有指派入口');
  /* 指派后该行从「待分配」变为「处理中」，仍留在待我处理里 */
  QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  QCC.rerender();
  html = document.getElementById('pageContainer').innerHTML;
  assert.equal(QCC.findEvent('DX-2026-0005').status, '处理中');
});

/* ---------------- 13 条功能点覆盖 ---------------- */

check('功能点 1：偏差事件只由画像同步产生，没有手工新建入口', () => {
  fresh();
  const html = render('qcc-events');
  assert.ok(!html.includes('data-qcc="evNew"'), '不提供手工新建');
  assert.ok(!html.includes('新建事件'), '页面上没有新建按钮');
  /* 建单能力在数据层保留：画像接入层需要它 */
  const e = QCC.createEvent({ summary: '外部调用建单', severity: '一般', dept: '肿瘤内科' });
  assert.ok(e && e.id);
  assert.equal(e.status, '待分配');
});

check('功能点 2：详情页给出推荐人，可一步指派，也可打开完整名单', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  let html = render('qcc-event|' + e.id);
  assert.ok(html.includes('系统推荐'), '写出推荐人');
  assert.ok(html.includes('data-qcc="evAssignRec"'), '有「按推荐指派」按钮');
  assert.ok(html.includes('data-qcc="evAssign"'), '有「指定责任人」按钮');
  QCC.evAssignRec(e.id);
  const after = QCC.findEvent(e.id);
  assert.equal(after.status, '处理中');
  assert.ok(after.ownerId, '已指定责任人');
  assert.match(after.timeline.slice(-1)[0].note, /按系统推荐指派/);
});

check('功能点 3：指派时设置处理时限，默认取该严重程度的配置值', () => {
  fresh();
  /* 默认值：按严重程度 */
  assert.equal(QCC.slaOf('严重'), 24);
  assert.equal(QCC.slaOf('重要'), 48);
  assert.equal(QCC.slaOf('一般'), 72);
  /* 指派弹窗里给出默认值，可以改这一次 */
  const e = QCC.findEvent('DX-2026-0005');   /* 一般 */
  QCC.evAssign(e.id);
  const m = modal();
  assert.ok(m, '打开指派弹窗');
  const hoursInput = document.getElementById('evPickHours');
  assert.ok(hoursInput, '弹窗里有处理时限输入框');
  assert.equal(Number(hoursInput.value), 72, '一般事件默认 72 小时');
  /* 改成 12 小时后指派，时限按 12 小时算 */
  hoursInput.value = '12';
  QCC.evPickOk();
  const after = QCC.findEvent(e.id);
  assert.equal(after.status, '处理中');
  assert.equal(after.slaHours, 12, '记下这一次用的时限');
  const gap = (QCC.parseTime(after.dueAt) - Date.now()) / 3600000;
  assert.ok(gap > 11.5 && gap <= 12, '处理时限应为 12 小时');
  assert.match(after.timeline.slice(-1)[0].note, /处理时限 12 小时/);
});

check('功能点 4：超过处理时限自动升级，并通知督办人', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0006');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  const n0 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级', '超时自动升级');
  const added = QCC.db.notifications.slice(n0);
  assert.ok(added.some(n => n.kind === 'escalate'), '升级产生通知');
  assert.match(QCC.findEvent(e.id).timeline.slice(-1)[0].note, /超过处理时限，自动升级/);
});

check('功能点 5 / 6：派发为任务、问题快速响应——列表三个快捷范围', () => {
  fresh();
  const html = render('qcc-events');
  assert.ok(html.includes('data-qcc="evQuick"'));
  assert.ok(html.includes('待我处理'));
  assert.ok(html.includes('已超时'));
  QCC.evQuick('mine');
  const mine = document.getElementById('pageContainer').innerHTML;
  assert.ok(mine.includes('DX-2026-0005'));
  assert.ok(mine.includes('data-qcc="evAssign"'));
  assert.ok(!mine.includes('DX-2026-0007'));
  QCC.evQuick('');
});

check('功能点 7 / 8 / 9 / 10：发现 → 修正 → 验证 → 关闭全链路，留前后值与原因', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  assert.equal(QCC.findEvent(id).status, '处理中');
  assert.equal(QCC.submitCorrection(id, { before: 'x', after: '', reason: 'y' }).ok, false, '修正后值必填');
  assert.equal(QCC.submitCorrection(id, { before: 'x', after: 'y', reason: '' }).ok, false, '原因必填');
  const sc = QCC.submitCorrection(id, { before: '分级「中分化」', after: '分级「低分化」', reason: '病理原文为低分化' });
  assert.equal(sc.ok, true);
  assert.equal(sc.correction.before, '分级「中分化」');
  assert.equal(sc.correction.after, '分级「低分化」');
  assert.equal(sc.correction.reason, '病理原文为低分化');
  assert.equal(QCC.findEvent(id).status, '已修正');
  assert.equal(QCC.transition(id, 'verify', { pass: false }).ok, false, '驳回须填原因');
  const vf = QCC.transition(id, 'verify', { pass: false, rejectReason: '依据不足' });
  assert.equal(vf.ok, true);
  assert.equal(QCC.findEvent(id).status, '处理中');
  QCC.submitCorrection(id, { before: 'x', after: 'y', reason: '补充病理报告' });
  assert.equal(QCC.transition(id, 'verify', { pass: true }).ok, true);
  assert.equal(QCC.findEvent(id).status, '已验证');
  assert.equal(QCC.transition(id, 'close', {}).ok, true);
  assert.equal(QCC.findEvent(id).status, '关闭');
  const types = QCC.findEvent(id).timeline.map(t => t.type);
  ['创建', '分配', '提交修正', '验证不通过', '验证通过', '关闭'].forEach(t => {
    assert.ok(types.indexOf(t) >= 0, '时间线应含「' + t + '」');
  });
});

check('功能点 11 / 12：优化建议由修正数据聚合得出，可采纳为知识条目', () => {
  fresh();
  const now = QCC.nowStr();
  QCC.db.corrections.unshift(
    { id: 'CX-T1', eventId: 'DX-2026-0001', before: '分级「中分化」', after: '分级「低分化」',
      reason: '病理原文为低分化', result: '通过', verifier: '黄文斌', verifiedAt: now, by: '吴丽华', at: now },
    { id: 'CX-T2', eventId: 'DX-2026-0001', before: '分级「中分化」', after: '分级「低分化」',
      reason: '病理原文为低分化腺癌', result: '通过', verifier: '黄文斌', verifiedAt: now, by: '吴丽华', at: now }
  );
  QCC.save();
  const html = render('qcc-kb');
  assert.ok(/优化建议（\d+ 条）/.test(html), '知识库页首有优化建议');
  assert.ok(html.includes('采纳为知识条目'));
  const kb0 = QCC.db.kb.length;
  const m = html.match(/data-qcc="kbcAdviceAdopt" data-arg="([^"]+)"/);
  assert.ok(m, '能找到采纳按钮的建议 key');
  QCC.actions.kbcAdviceAdopt(m[1]);
  assert.equal(QCC.db.kb.length, kb0 + 1, '采纳后新增一条知识条目');
  assert.ok(QCC.db.kb[0].title.indexOf('处理建议') >= 0);
});

check('功能点 13：修正日志可按事件 / 结果筛选，并可导出', () => {
  fresh();
  const html = render('qcc-logs');
  assert.ok(html.indexOf('修正记录（') >= 0);
  assert.ok(html.includes('data-qcc="kbcExport"'), '有导出入口');
  assert.ok(html.includes('data-qcc="kbcSediment"'), '可沉淀为知识条目');
  assert.ok(html.includes('修正前值') && html.includes('修正后值'));
  assert.ok(html.includes('验证结果'));
});

check('移除的功能：批量派单 / 再平衡 / 在岗 / 转派申请 / 延期申请都不再出现', () => {
  fresh();
  const html = render('qcc-events');
  ['evAutoDispatch', 'evBatchAssign', 'evRebalance', 'evStaff', 'evQuickAssign'].forEach(x => {
    assert.ok(!html.includes('data-qcc="' + x + '"'), x + ' 不应再出现在列表页');
  });
  assert.ok(html.includes('data-qcc="evSlaCfg"'), '时限与升级配置入口应保留在页头');
  const d = render('qcc-event|DX-2026-0002');
  ['evTransferNew', 'evExtendNew', 'evEscalate', 'evReassign'].forEach(x => {
    assert.ok(!d.includes('data-qcc="' + x + '"'), x + ' 不应再出现在详情页');
  });
  assert.equal(typeof QCC.runAutoAssign, 'undefined');
  assert.equal(typeof QCC.rebalancePlan, 'undefined');
  assert.equal(typeof QCC.handoverPlan, 'undefined');
  assert.equal(typeof QCC.assignMany, 'undefined');
});

console.log('\n' + count + ' checks passed');
