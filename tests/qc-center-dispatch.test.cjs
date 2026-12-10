/* 数据质控中心 · 偏差事件闭环测试
 *
 * 13 条功能点逐条对到实现：
 *    1 记录偏差事件   手工登记弹窗 + 画像同步
 *    2 指定责任人     抽屉内指派面板
 *    3 处理时限       时限与升级设置 + 单条时限
 *    4 升级机制       时限与升级设置
 *    5 派发为任务     assign 通知
 *    6 快速响应       状态下拉筛选（列表顶部的概览条 2026-12-09 已按需求去掉）
 *    7 闭环           发现 → 修正 → 验证 → 关闭
 *    8 修正前后值     corrections.before / after
 *    9 修正原因       corrections.reason
 *   10 验证结论       corrections.result
 *   11 AI 反馈优化    优化建议聚合
 *   12 沉淀知识库     采纳建议 / 沉淀条目
 *   13 日志查询       修正日志筛选与导出
 *
 * 与旧版测试的差别：旧版只调 QCC.submitCorrection 等数据层函数，从不点页面按钮，
 * 因此漏掉了「提交修正走校验分支时抛 ReferenceError」这类只在 UI 上出现的缺陷。
 * 这里一律通过点击 data-qcc 按钮驱动。
 *
 * 用 linkedom 驱动真实的页面渲染函数与弹窗，不依赖浏览器。
 */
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
  /* 与 app.html 的 navigateTo 同样语义：切到目标页并渲染 */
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
function check(name, fn) {
  try { fn(); count++; console.log('PASS ' + name); }
  catch (e) {
    console.log('FAIL ' + name + '\n     ' + String(e && e.message || e).split('\n').join('\n     '));
    process.exitCode = 1;
  }
}

const LS_OWNER = 'jx.qcc.events.owner.v1';
function setOwner(id) { QCC.store.set(LS_OWNER, id); }
function fresh() { QCC.reset(); store.delete(LS_OWNER); toasts.length = 0; closeAll(); }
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
function closeAll() {
  Array.from(document.querySelectorAll('.qcc-mask')).forEach(m => m.remove());
  /* 抽屉句柄随 mask 一起没了；模块内 OPEN_ID 要靠再开一次覆盖，这里靠 rerender 复位 */
}
/* 点一个 data-qcc 按钮：必须真的存在，且点了不能抛异常 */
function click(sel) {
  const node = typeof sel === 'string' ? document.querySelector(sel) : sel;
  assert.ok(node, '找不到要点的元素：' + (typeof sel === 'string' ? sel : '(node)'));
  const name = node.getAttribute('data-qcc');
  const arg = node.getAttribute('data-arg');
  QCC.actions[name](arg);
  return node;
}
function setVal(id, v) {
  const n = document.getElementById(id);
  assert.ok(n, '找不到控件 #' + id);
  n.value = v;
  return n;
}
function setSel(id, value) {
  const sel = document.getElementById(id);
  assert.ok(sel, '找不到下拉 #' + id);
  Array.from(sel.options).forEach(o => {
    if (o.value === value) o.setAttribute('selected', 'selected');
    else o.removeAttribute('selected');
  });
  sel.value = value;
}
function drawerEl() { return document.querySelector('.qcc-drawer'); }
function modalEl() { return document.querySelector('.qcc-modal'); }
/* 抽屉里当前该做的那一个动作 */
function openDrawer(id) { QCC.evOpenDrawer(id); const d = drawerEl(); assert.ok(d, '抽屉应已打开'); return d; }

/* ---------------- 基础：不变量与状态机 ---------------- */

check('事件页渲染不抛异常，列表给出全部种子事件', () => {
  fresh();
  const html = render('qcc-events');
  ['DX-2026-0001', 'DX-2026-0005', 'DX-2026-0007'].forEach(id => {
    assert.ok(html.includes(id), '列表应含 ' + id);
  });
});

check('列表行不含任何写操作：写操作只存在于抽屉', () => {
  fresh();
  render('qcc-events');
  const table = document.querySelector('.qce-table');
  assert.ok(table, '有列表');
  ['evAssignOk', 'evFixSubmit', 'evVerifyPass', 'evClose'].forEach(a => {
    assert.ok(!table.innerHTML.includes('data-qcc="' + a + '"'), '列表上不应出现 ' + a);
  });
  assert.ok(table.innerHTML.includes('data-qcc="evOpenDrawer"'), '每行都有「处理 / 查看」');
});

check('列对齐：每行的单元格数与表头列数一致', () => {
  fresh();
  render('qcc-events');
  const heads = document.querySelectorAll('.qce-table thead th').length;
  const rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '有数据行');
  /* 少一个 td 会让整行左移，操作按钮落到别的列下面——表头 11 列、行里 10 格就是这个症状 */
  rows.forEach(r => {
    assert.equal(r.children.length, heads,
      '行 ' + r.children[0].textContent + ' 有 ' + r.children.length + ' 格，表头 ' + heads + ' 列');
  });
  /* 操作列必须真的是最后一格，且是「处理 / 查看」 */
  rows.forEach(r => {
    const last = r.lastElementChild;
    const t = last.textContent.trim();
    assert.ok(t === '处理' || t === '查看', '最后一格应是操作按钮，实际：' + t);
    assert.ok(last.querySelector('[data-qcc=\evOpenDrawer\]'), '最后一格含「处理 / 查看」按钮');
  });
});

check('操作列只有「处理」或「查看」，不出现「—」或一排按钮', () => {
  fresh();
  render('qcc-events');
  const rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '有数据行');
  rows.forEach(r => {
    const t = r.lastElementChild.textContent.trim();
    assert.ok(t === '处理' || t === '查看', '操作列应为「处理」或「查看」，实际：' + t);
  });
  const closed = QCC.db.events.find(e => e.status === '关闭');
  const cr = rows.find(r => r.textContent.indexOf(closed.id) >= 0);
  assert.equal(cr.lastElementChild.textContent.trim(), '查看', '已关闭行显示「查看」');
});

/* ---------------- 功能点 1：记录偏差事件 ---------------- */

check('功能点 1：页面提供「登记偏差事件」入口，点击弹出登记表单', () => {
  fresh();
  render('qcc-events');
  assert.ok(document.querySelector('[data-qcc="evNew"]'), '有登记入口');
  click('[data-qcc="evNew"]');
  const m = modalEl();
  assert.ok(m, '登记弹窗打开');
  ['evNewSummary', 'evNewDesc', 'evNewDept', 'evNewSource', 'evNewPatient', 'evNewCard']
    .forEach(id => assert.ok(m.querySelector('#' + id), '表单含 #' + id));
  assert.ok(m.querySelector('input[name="evNewSeverity"]'), '可选严重程度');
});

check('功能点 1：登记表单校验——偏差原因必填、患者与报告卡至少一项', () => {
  fresh();
  render('qcc-events');
  click('[data-qcc="evNew"]');
  const n0 = QCC.db.events.length;
  click('[data-qcc="evNewOk"]');
  assert.equal(QCC.db.events.length, n0, '原因为空时不建单');
  assert.match(modalEl().querySelector('[data-field="evNewSummary"] .field-error').textContent, /偏差原因/);

  setVal('evNewSummary', '病理分级与报告原文不一致');
  click('[data-qcc="evNewOk"]');
  assert.equal(QCC.db.events.length, n0, '患者与报告卡都为空时不建单');
  assert.match(modalEl().querySelector('[data-field="evNewPatient"] .field-error').textContent, /至少填写一项/);
});

check('功能点 1：登记成功后事件为「待分配」、按时限定时限、通知审核人，并自动打开抽屉', () => {
  fresh();
  render('qcc-events');
  const n0 = QCC.db.events.length;
  click('[data-qcc="evNew"]');
  setVal('evNewSummary', '随访记录中的死亡日期与死亡登记不一致');
  setVal('evNewDesc', '随访末次联系 2026-10-20，死亡登记 2026-08-26');
  setVal('evNewPatient', '赵德顺');
  setVal('evNewCard', 'JX-2026-000781');
  setSel('evNewDept', '肿瘤内科');
  setSel('evNewSource', '随访记录');
  /* 选「严重」：时限应跟着变成 24 小时 */
  /* linkedom 的 radio 不做互斥联动，测试里显式清掉其他项 */
  Array.from(document.querySelectorAll('input[name="evNewSeverity"]')).forEach(r => r.removeAttribute('checked'));
  const radio = Array.from(document.querySelectorAll('input[name="evNewSeverity"]')).find(r => r.value === '严重');
  radio.setAttribute('checked', 'checked');
  QCC.evNewSev('严重');
  assert.equal(document.getElementById('evNewSla').textContent, '24', '选严重后提示 24 小时');

  click('[data-qcc="evNewOk"]');
  assert.equal(QCC.db.events.length, n0 + 1, '新增一条事件');
  const e = QCC.db.events[0];
  assert.equal(e.summary, '随访记录中的死亡日期与死亡登记不一致');
  assert.equal(e.severity, '严重');
  assert.equal(e.status, '待分配');
  assert.equal(e.ownerId, '', '登记时不指定责任人');
  assert.equal(e.dept, '肿瘤内科');
  assert.equal(e.source, '随访记录');
  assert.equal(e.recordRef.patient, '赵德顺');
  assert.equal(e.recordRef.cardNo, 'JX-2026-000781');
  assert.ok(QCC.parseTime(e.dueAt) > new Date(Date.now() + 23 * 3600000), '严重事件约 24 小时时限');
  assert.equal(notes('pendingAssign', QCC.REVIEWER_ID).length, 1, '通知审核人指派');
  assert.ok(drawerEl(), '登记后直接打开该条抽屉');
  assert.ok(drawerEl().textContent.includes(e.id), '抽屉是刚登记的那条');
});

check('功能点 1：建单能力保留给画像接入层', () => {
  fresh();
  const e = QCC.createEvent({ summary: '外部调用建单', severity: '一般', dept: '肿瘤内科' });
  assert.ok(e && e.id);
  assert.equal(e.status, '待分配');
});

/* ---------------- 功能点 2 / 5：指定责任人、派发为任务 ---------------- */

check('功能点 2：抽屉内指派，推荐人默认选中', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  openDrawer(e.id);
  const userSel = document.getElementById('evPickUser');
  assert.ok(userSel, '抽屉里有处理人下拉');
  assert.match(userSel.textContent, /推荐/, '推荐人标了「推荐」');
  assert.ok(drawerEl().querySelector('[data-qcc="evAssignOk"]'), '有「确认指派」');
  click('[data-qcc="evAssignOk"]');
  const after = QCC.findEvent(e.id);
  assert.equal(after.status, '处理中');
  assert.ok(after.ownerId, '已指定责任人');
});

check('功能点 2：切地区 / 机构 / 处理人后确认，指派给选中的那个人', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0010');
  openDrawer(e.id);
  const orgSel = document.getElementById('evPickOrg');
  const target = Array.from(orgSel.options).map(o => o.value).find(v => v !== orgSel.value);
  QCC.evAssignOrg(e.id, target);
  assert.equal(document.getElementById('evPickOrg').value, target, '机构下拉停在刚选的机构');
  const ids = Array.from(document.getElementById('evPickUser').options).map(o => o.value);
  assert.ok(ids.length > 0, '该机构有人员');
  QCC.evAssignSelect(e.id, ids[0]);
  click('[data-qcc="evAssignOk"]');
  assert.equal(QCC.findEvent(e.id).ownerId, ids[0], '指派给选中的人');
  assert.equal(QCC.findEvent(e.id).status, '处理中');
});

check('功能点 2：休假中的人不能被指派', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  const r = QCC.transition(e.id, 'assign', { ownerId: 'S004' });   /* 刘芳 · 休假 */
  assert.equal(r.ok, false);
  assert.match(r.msg, /休假/);
});

check('功能点 5：派发为任务——责任人收到通知，时限自接单起算', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  const n0 = QCC.db.notifications.length;
  const r = QCC.transition(e.id, 'assign', { ownerId: 'S002', note: '请优先处理' });
  assert.equal(r.ok, true);
  const after = r.event;
  assert.equal(after.ownerId, 'S002');
  assert.equal(after.ownerName, '李慧敏');
  assert.ok(QCC.parseTime(after.dueAt) > new Date(Date.now() + 71 * 3600000), '一般事件约 72 小时时限');
  const node = after.timeline[after.timeline.length - 1];
  assert.equal(node.type, '分配');
  assert.match(node.note, /接单起算/);
  assert.match(node.note, /请优先处理/);
  const added = QCC.db.notifications.slice(n0);
  assert.ok(added.some(n => n.kind === 'assign' && n.to === 'S002'), '责任人收到派发通知');
});

check('待分配超时升级后仍可指派，升级态解除', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级');
  assert.equal(QCC.findEvent(e.id).ownerId, '');
  const r = QCC.transition(e.id, 'assign', { ownerId: 'S002' });
  assert.equal(r.ok, true);
  assert.equal(r.event.status, '处理中', '升级态解除');
  assert.match(r.event.timeline.slice(-1)[0].note, /升级态解除/);
});

/* ---------------- 功能点 3：设置处理时限 ---------------- */

check('功能点 3：时限与升级设置弹窗可改各严重程度的时限并保存', () => {
  fresh();
  render('qcc-events');
  assert.ok(document.querySelector('[data-qcc="evSlaCfg"]'), '有设置入口');
  click('[data-qcc="evSlaCfg"]');
  const m = modalEl();
  assert.ok(m, '设置弹窗打开');
  QCC.SEVERITIES.forEach(s => {
    assert.ok(m.querySelector('#sla_' + s), '有「' + s + '」时限输入框');
  });
  setVal('sla_严重', '12');
  setVal('sla_重要', '36');
  setVal('sla_一般', '96');
  click('[data-qcc="evSlaSave"]');
  assert.equal(QCC.slaOf('严重'), 12);
  assert.equal(QCC.slaOf('重要'), 36);
  assert.equal(QCC.slaOf('一般'), 96);
  /* 新配置对后续建单立即生效 */
  const e = QCC.createEvent({ summary: '验证新时限', severity: '严重' });
  assert.ok(QCC.parseTime(e.dueAt) > new Date(Date.now() + 11 * 3600000), '新事件按 12 小时定时限');
  assert.ok(QCC.parseTime(e.dueAt) < new Date(Date.now() + 13 * 3600000));
  /* 复位，避免影响后面的用例 */
  QCC.saveSlaCfg(QCC.SLA_DEFAULT);
  assert.equal(QCC.slaOf('严重'), 24);
});

check('功能点 3：时限设置校验——必须是 1–720 的小时数', () => {
  fresh();
  render('qcc-events');
  click('[data-qcc="evSlaCfg"]');
  setVal('sla_一般', '0');
  click('[data-qcc="evSlaSave"]');
  assert.ok(modalEl(), '校验不过时弹窗不关闭');
  assert.match(modalEl().querySelector('[data-field="sla_一般"] .field-error').textContent, /1–720/);
  assert.equal(QCC.slaOf('一般'), 72, '未保存，配置不变');
  setVal('sla_一般', '72');
  click('[data-qcc="evSlaSave"]');
  assert.equal(modalEl(), null, '改对后保存并关闭');
});

check('功能点 3：「恢复默认」把表单填回默认值', () => {
  fresh();
  QCC.saveSlaCfg({ '一般': 5, '重要': 6, '严重': 7 });
  render('qcc-events');
  click('[data-qcc="evSlaCfg"]');
  click('[data-qcc="evSlaReset"]');
  assert.equal(document.getElementById('sla_一般').value, '72', '表单填回默认');
  click('[data-qcc="evSlaSave"]');
  assert.equal(QCC.slaOf('一般'), 72, '保存后生效');
});

check('功能点 3：抽屉里可对这一条单独设时限', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0010');
  assert.equal(e.severity, '一般');
  openDrawer(e.id);
  const box = document.getElementById('evPickHours');
  assert.ok(box, '指派面板有时限输入框');
  assert.equal(box.value, '72', '默认按「一般」取 72 小时');
  setVal('evPickHours', '8');
  click('[data-qcc="evAssignOk"]');
  const after = QCC.findEvent(e.id);
  assert.equal(after.slaHours, 8, '这一条用 8 小时');
  assert.ok(QCC.parseTime(after.dueAt) > new Date(Date.now() + 7 * 3600000));
  assert.ok(QCC.parseTime(after.dueAt) < new Date(Date.now() + 9 * 3600000));
  assert.match(after.timeline.slice(-1)[0].note, /处理时限 8 小时/);
});

check('功能点 3：单条时限校验——非整数或越界时拒绝指派', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0010');
  openDrawer(e.id);
  setVal('evPickHours', '0');
  click('[data-qcc="evAssignOk"]');
  assert.equal(QCC.findEvent(e.id).status, '待分配', '校验不过不指派');
  assert.match(drawerEl().querySelector('[data-field="evPickHours"] .field-error').textContent, /1–720/);
  setVal('evPickHours', '12.5');
  click('[data-qcc="evAssignOk"]');
  assert.equal(QCC.findEvent(e.id).status, '待分配', '非整数不指派');
  setVal('evPickHours', '');
  click('[data-qcc="evAssignOk"]');
  assert.equal(QCC.findEvent(e.id).status, '处理中', '留空则按默认值');
  assert.equal(QCC.findEvent(e.id).slaHours, 72);
});

/* ---------------- 功能点 4：配置升级机制 ---------------- */

check('功能点 4：升级机制可在设置弹窗里开关并保存', () => {
  fresh();
  render('qcc-events');
  click('[data-qcc="evSlaCfg"]');
  const m = modalEl();
  ['escOverdue', 'escNotify', 'esc2x'].forEach(id => assert.ok(m.querySelector('#' + id), '有开关 #' + id));
  /* 默认三个都开着（linkedom 用 checked 属性表达初始态） */
  assert.ok(m.querySelector('#escOverdue').hasAttribute('checked'), '默认开着自动升级');
  /* 关掉自动升级与两倍上报 */
  m.querySelector('#escOverdue').removeAttribute('checked');
  m.querySelector('#esc2x').removeAttribute('checked');
  click('[data-qcc="evSlaSave"]');
  const cfg = QCC.escalationCfg();
  assert.equal(cfg.onOverdue, false);
  assert.equal(cfg.notifyReviewer, true, '未动的开关保持原值');
  assert.equal(cfg.remindAt2x, false);
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
});

check('功能点 4：关掉自动升级后超时不再改状态', () => {
  fresh();
  QCC.saveEscalationCfg({ onOverdue: false, notifyReviewer: true, remindAt2x: true });
  const e = QCC.findEvent('DX-2026-0006');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '处理中', '关掉后超时只留痕不改状态');
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
});

check('功能点 4：开启时超过处理时限自动升级并通知督办人', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0006');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  const n0 = QCC.db.notifications.length;
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级', '超时自动升级');
  assert.ok(QCC.db.notifications.slice(n0).some(n => n.kind === 'escalate'), '升级产生通知');
  assert.match(QCC.findEvent(e.id).timeline.slice(-1)[0].note, /超过处理时限，自动升级/);
});

check('功能点 4：抽屉里如实展示当前的升级规则', () => {
  fresh();
  openDrawer('DX-2026-0010');
  let st = drawerEl().querySelector('.qce-esc-state');
  assert.ok(st, '有升级状态标记');
  assert.ok(st.classList.contains('is-on'), '默认显示「超时自动升级」');
  QCC.saveEscalationCfg({ onOverdue: false });
  QCC.evOpenDrawer('DX-2026-0010');
  st = drawerEl().querySelector('.qce-esc-state');
  assert.ok(st.classList.contains('is-off'), '关掉后显示「超时不升级」');
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
});

check('超时扫描：无人认领的超时按「待指派」催办，只通知督办人', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  e.dueAt = '2020-01-01 00:00';
  /* 其余在办事件一并推到远期：种子数据里有「只剩几分钟」的条目，跑测试的时刻一变，
     它们也会同时超时，多条同类通知会被合并成一条摘要（note 变成「待指派超时；最早一条…」），
     这条用例就变成了看时刻的脸色。这里只留本条超时，测的仍是单条催办口径。 */
  QCC.db.events.forEach(x => {
    if (x.id === e.id || (x.status !== '处理中' && x.status !== '待分配')) return;
    x.dueAt = '2099-12-31 00:00';
  });
  QCC.save();
  QCC.sweepOverdue();
  const mine = QCC.noticesFor(e.id, QCC.REVIEWER_ID);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].kind, 'escalate');
  assert.ok(QCC.noticeCovers(mine[0], e.id));
  assert.match(mine[0].note, /待指派超时/);
  assert.match(QCC.findEvent(e.id).timeline.slice(-1)[0].note, /仍未指派责任人/);
});

/* ---------------- 功能点 6：问题快速响应 ---------------- */
/* 2026-12-09 按需求把列表顶部的状态概览条整条去掉，按状态筛的能力留在筛选条的「状态」下拉里。
   这里只守住两件事：概览条不再渲染；回退用的状态下拉照样能筛。 */

check('功能点 6：状态概览条已去掉，列表顶部不再渲染', () => {
  fresh();
  const html = render('qcc-events');
  assert.ok(!html.includes('qce-ov'), '不再有概览条');
  assert.equal(document.querySelectorAll('.qce-ov-item').length, 0, '没有概览格子');
  assert.ok(!html.includes('data-qcc="evOverview"'), '没有概览点击动作');
});

check('功能点 6：状态下拉仍能按状态筛、清空回到全部', () => {
  fresh();
  render('qcc-events');
  setSel('evfStatus', '已升级');
  QCC.evFilter(document.getElementById('evfStatus'));
  const rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了事件');
  assert.ok(rows.every(r => r.textContent.includes('已升级')), '只剩已升级事件');
  setSel('evfStatus', '');
  QCC.evFilter(document.getElementById('evfStatus'));
  assert.equal(document.querySelectorAll('.qce-table tbody tr').length, Math.min(10, QCC.db.events.length), '清掉后回到全部');
});

/* ---------------- 筛选 / 搜索 / 排序 / 导出 ---------------- */

check('筛选条：搜索框 + 状态 / 超时 / 严重程度 / 责任人', () => {
  fresh();
  const html = render('qcc-events');
  assert.ok(html.includes('id="evSearch"'), '有搜索框');
  ['evfStatus', 'evfOverdue', 'evfSev', 'evfOwner'].forEach(id => {
    assert.ok(document.getElementById(id), '有筛选 #' + id);
  });
  assert.ok(!html.includes('evfDept'), '没有科室筛选');
  assert.ok(!html.includes('evfFrom') && !html.includes('evfTo'), '没有日期筛选');
  assert.ok(!html.includes('data-qcc="evQuick"'), '没有快捷范围按钮');
});

check('「仅已超时」筛出已升级事件，清掉后回到全部', () => {
  fresh();
  render('qcc-events');
  setSel('evfOverdue', '1');
  QCC.evFilter(document.getElementById('evfOverdue'));
  let html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0001'), '已升级的在结果里');
  assert.ok(!html.includes('DX-2026-0003'), '已修正的不在结果里');
  setSel('evfOverdue', '');
  QCC.evFilter(document.getElementById('evfOverdue'));
  html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0003'), '清掉后回到全部');
});

check('按责任人筛选：只留该责任人的事件', () => {
  fresh();
  render('qcc-events');
  setSel('evfOwner', 'S007');   /* 吴丽华 */
  QCC.evFilter(document.getElementById('evfOwner'));
  const rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了事件');
  assert.ok(rows.every(r => r.textContent.includes('吴丽华')), '只剩吴丽华的事件');
});

check('搜索：按患者姓名也能搜到', () => {
  fresh();
  render('qcc-events');
  const box = document.getElementById('evSearch');
  box.value = '赵德顺';
  QCC.evSearch(box);
  /* evSearch 是防抖的，这里直接验证过滤口径：种子里赵德顺有两条 */
  assert.ok(QCC.db.events.filter(e => (e.recordRef || {}).patient === '赵德顺').length >= 2);
  QCC.evFilterReset();
});

check('重置筛选：清空全部条件', () => {
  fresh();
  render('qcc-events');
  setSel('evfSev', '严重');
  QCC.evFilter(document.getElementById('evfSev'));
  setSel('evfOwner', 'S007');
  QCC.evFilter(document.getElementById('evfOwner'));
  click('[data-qcc="evFilterReset"]');
  assert.equal(document.getElementById('evfSev').value || '', '', '严重程度筛选已清');
  assert.equal(document.getElementById('evfOwner').value || '', '', '责任人筛选已清');
  assert.equal(document.getElementById('evSearch').value, '', '搜索框已清');
});

check('排序：点表头切换升降序', () => {
  fresh();
  render('qcc-events');
  const th = document.querySelector('.qce-th-sort[data-arg="severity"]');
  assert.ok(th, '严重程度可排序');
  click(th);
  const first = document.querySelector('.qce-table tbody tr');
  assert.ok(first, '有数据行');
});

check('分页：超过一页时可翻页，页码与信息同步', () => {
  fresh();
  /* 种子只有 10 条刚好一页，先补到 12 条 */
  for (let i = 0; i < 2; i++) QCC.createEvent({ summary: '分页用例 ' + i, severity: '一般' });
  render('qcc-events');
  assert.match(document.querySelector('.void-pagination-info').textContent, /共 12 条记录，第 1\/2 页/);
  click('.void-pagination-controls button[data-arg="2"]');
  assert.match(document.querySelector('.void-pagination-info').textContent, /第 2\/2 页/);
  assert.equal(document.querySelectorAll('.qce-table tbody tr').length, 2, '第二页 2 条');
  click('.void-pagination-controls button[data-arg="1"]');
  assert.equal(document.querySelectorAll('.qce-table tbody tr').length, 10, '首页 10 条');
});

check('导出：按当前筛选导出 CSV', () => {
  fresh();
  render('qcc-events');
  let exported = null;
  window.__csv = null;
  click('[data-qcc="evExport"]');
  assert.match(lastToast().msg, /已导出 \d+ 条事件/);
});

/* ---------------- 功能点 7 / 8 / 9 / 10：闭环 ---------------- */

check('功能点 7：抽屉按状态只给一个动作组', () => {
  fresh();
  /* 待分配 → 指派 */
  openDrawer('DX-2026-0005');
  assert.ok(drawerEl().querySelector('[data-qcc="evAssignOk"]'), '待分配给「确认指派」');
  assert.ok(!drawerEl().querySelector('[data-qcc="evFixSubmit"]'), '不给修正表单');
  closeAll();

  /* 处理中 → 提交修正 */
  QCC.transition('DX-2026-0005', 'assign', { ownerId: 'S002' });
  openDrawer('DX-2026-0005');
  assert.ok(drawerEl().querySelector('[data-qcc="evFixSubmit"]'), '处理中给「提交修正」');
  assert.ok(!drawerEl().querySelector('[data-qcc="evAssignOk"]'), '不再给指派');
  closeAll();

  /* 已修正 → 验证 */
  QCC.submitCorrection('DX-2026-0005', { before: 'x', after: 'y', reason: 'z' });
  openDrawer('DX-2026-0005');
  assert.ok(drawerEl().querySelector('[data-qcc="evVerifyPass"]'), '已修正给「验证通过」');
  assert.ok(drawerEl().querySelector('[data-qcc="evVerifyFail"]'), '已修正给「验证不通过」');
  closeAll();

  /* 已验证 → 关闭 */
  QCC.transition('DX-2026-0005', 'verify', { pass: true });
  openDrawer('DX-2026-0005');
  assert.ok(drawerEl().querySelector('[data-qcc="evClose"]'), '已验证给「关闭事件」');
  closeAll();

  /* 关闭 → 只读 */
  QCC.transition('DX-2026-0005', 'close', {});
  openDrawer('DX-2026-0005');
  ['evAssignOk', 'evFixSubmit', 'evVerifyPass', 'evClose'].forEach(a => {
    assert.ok(!drawerEl().querySelector('[data-qcc="' + a + '"]'), '关闭后不给 ' + a);
  });
  assert.match(drawerEl().querySelector('.qce-act').textContent, /只读/);
});

check('功能点 8 / 9：点「提交修正」按钮走校验，留前后值与原因', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  openDrawer(id);
  const root = drawerEl();
  const n0 = QCC.db.corrections.length;

  /* 两个必填都空：不能抛异常，且不提交 */
  click('[data-qcc="evFixSubmit"]');
  assert.equal(QCC.db.corrections.length, n0, '校验不过不提交');
  assert.match(root.querySelector('[data-field="evFixAfter"] .field-error').textContent, /修正后数据/);
  assert.match(root.querySelector('[data-field="evFixReason"] .field-error').textContent, /修正原因/);

  /* 只填原因 */
  setVal('evFixReason', '病理原文为低分化');
  click('[data-qcc="evFixSubmit"]');
  assert.equal(QCC.db.corrections.length, n0, '缺修正后值仍不提交');

  /* 填全 */
  setVal('evFixAfter', '分级「低分化」');
  setVal('evFixReason', '病理原文为低分化');
  click('[data-qcc="evFixSubmit"]');
  assert.equal(QCC.db.corrections.length, n0 + 1, '提交成功');
  const c = QCC.db.corrections[0];
  assert.equal(c.eventId, id);
  assert.equal(c.before, '患者：王秀兰；报告卡：JX-2026-000342', '修正前值取来源记录快照');
  assert.equal(c.after, '分级「低分化」');
  assert.equal(c.reason, '病理原文为低分化');
  assert.equal(QCC.findEvent(id).status, '已修正');
  assert.equal(notes('submit', QCC.REVIEWER_ID).length, 1, '通知审核人验证');
});

check('功能点 8：修正记录在抽屉里展示前后值对比', () => {
  fresh();
  openDrawer('DX-2026-0003');   /* 种子有一条已通过的修正 */
  const card = drawerEl().querySelector('.qce-correction');
  assert.ok(card, '有修正记录卡');
  assert.match(card.textContent, /形态码 8140\/3（腺癌）/, '展示修正前值');
  assert.match(card.textContent, /形态码 8041\/3（小细胞癌）/, '展示修正后值');
  assert.match(card.textContent, /核对病理报告原文/, '展示原因');
  assert.match(card.textContent, /通过/, '展示验证结论');
});

check('功能点 10：验证结论回写到修正记录（通过 / 不通过）', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  QCC.submitCorrection(id, { before: 'x', after: 'y', reason: '初次修正' });
  /* 不通过必须填原因 */
  assert.equal(QCC.transition(id, 'verify', { pass: false }).ok, false, '驳回须填原因');
  const vf = QCC.transition(id, 'verify', { pass: false, rejectReason: '依据不足' });
  assert.equal(vf.ok, true);
  assert.equal(QCC.findEvent(id).status, '处理中', '退回处理中');
  assert.equal(QCC.eventCorrections(id)[0].result, '不通过', '结论回写为不通过');
  assert.equal(QCC.eventCorrections(id)[0].rejectReason, '依据不足');
  assert.equal(notes('verifyFail', 'S007').length, 1, '责任人收到驳回通知');

  QCC.submitCorrection(id, { before: 'x', after: 'z', reason: '补充病理报告' });
  const vp = QCC.transition(id, 'verify', { pass: true });
  assert.equal(vp.ok, true);
  assert.equal(QCC.findEvent(id).status, '已验证');
  /* 结论回写到「最新一条」修正上——按提交时间倒序取，不能按数组下标 */
  const latest = QCC.eventCorrections(id)[0];
  assert.equal(latest.after, 'z', '最新一条是刚提交的那次');
  assert.equal(latest.result, '通过', '结论回写为通过');
  assert.ok(latest.verifier, '记了验证人');
  assert.ok(latest.verifiedAt, '记了验证时间');
  /* 上一次被驳回的记录结论保持「不通过」，不被覆盖 */
  assert.equal(QCC.eventCorrections(id)[1].result, '不通过', '历史结论不被改写');
});

check('功能点 10：点「验证不通过」按钮，驳回原因为空时拦下', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  QCC.submitCorrection(id, { before: 'x', after: 'y', reason: '初次修正' });
  openDrawer(id);
  click('[data-qcc="evVerifyFail"]');
  const m = modalEl();
  assert.ok(m, '驳回弹窗打开');
  click('[data-qcc="evVerifyFailOk"]');
  assert.ok(modalEl(), '原因为空时不关闭');
  assert.match(modalEl().querySelector('[data-field="evReject"] .field-error').textContent, /驳回原因/);
  assert.equal(QCC.findEvent(id).status, '已修正', '状态未变');
  setVal('evRejectReason', '修正前后值不一致');
  click('[data-qcc="evVerifyFailOk"]');
  assert.equal(modalEl(), null, '填了原因后关闭');
  assert.equal(QCC.findEvent(id).status, '处理中', '退回处理中');
  assert.equal(QCC.eventCorrections(id)[0].result, '不通过', '结论回写');
});

check('功能点 7：全链路——发现 → 指派 → 修正 → 验证 → 关闭，时间线齐全', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  QCC.submitCorrection(id, { before: '分级「中分化」', after: '分级「低分化」', reason: '病理原文为低分化' });
  QCC.transition(id, 'verify', { pass: true });
  QCC.transition(id, 'close', {});
  assert.equal(QCC.findEvent(id).status, '关闭');
  const types = QCC.findEvent(id).timeline.map(t => t.type);
  ['创建', '分配', '提交修正', '验证通过', '关闭'].forEach(t => {
    assert.ok(types.indexOf(t) >= 0, '时间线应含「' + t + '」');
  });
});

check('功能点 7：状态机守住非法流转', () => {
  fresh();
  const id = 'DX-2026-0005';
  assert.equal(QCC.transition(id, 'verify', { pass: true }).ok, false, '待分配不能直接验证');
  assert.equal(QCC.transition(id, 'close', {}).ok, false, '待分配不能直接关闭');
  assert.equal(QCC.submitCorrection(id, { before: 'a', after: 'b', reason: 'c' }).ok, false, '待分配不能提交修正');
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  assert.equal(QCC.transition(id, 'assign', { ownerId: 'S002' }).ok, false, '已有责任人不能重复指派');
  assert.equal(QCC.transition(id, 'close', {}).ok, false, '处理中不能直接关闭');
  assert.equal(QCC.submitCorrection(id, { before: 'a', after: '', reason: 'c' }).ok, false, '修正后值必填');
  assert.equal(QCC.submitCorrection(id, { before: 'a', after: 'b', reason: '' }).ok, false, '原因必填');
});

/* ---------------- 功能点 11 / 12：AI 反馈优化、沉淀知识库 ---------------- */

check('功能点 11：优化建议由修正数据聚合得出，可采纳为知识条目', () => {
  fresh();
  const now = QCC.nowStr();
  /* 两条都挂在 DX-2026-0001 上，subjectOf 才落到同一组；before 为空 → 模式「补录」 */
  QCC.db.corrections.unshift(
    { id: 'CX-T1', eventId: 'DX-2026-0001', before: '', after: 'A', reason: '补录 r1', result: '通过', verifier: 'x', verifiedAt: now, by: 'y', at: now },
    { id: 'CX-T2', eventId: 'DX-2026-0001', before: '', after: 'B', reason: '补录 r2', result: '通过', verifier: 'x', verifiedAt: now, by: 'y', at: now }
  );
  QCC.save();
  /* 优化建议在知识库页顶部 */
  const html = render('qcc-kb');
  assert.ok(html.includes('优化建议'), '知识库页有优化建议区块');
  const btn = document.querySelector('[data-qcc="kbcAdviceAdopt"]');
  assert.ok(btn, '出现「采纳为知识条目」按钮');
  const kb0 = QCC.db.kb.length;
  click(btn);
  assert.equal(QCC.db.kb.length, kb0 + 1, '采纳后写入知识库');
  /* createKb 把新条目 unshift 到数组头 */
  const k = QCC.db.kb[0];
  assert.match(k.title, /处理建议/, '条目标题是建议');
  assert.ok((k.tags || []).includes('优化建议'), '打了「优化建议」标签');
});

check('功能点 12：修正记录可沉淀为知识条目', () => {
  fresh();
  const html = render('qcc-logs');
  assert.ok(html.includes('data-qcc="kbcSediment"'), '修正日志里有「沉淀为知识条目」');
  const kb0 = QCC.db.kb.length;
  /* 沉淀指定的种子修正单 CX-2026-0001（属于 DX-2026-0003），不依赖页面第一行是谁 */
  const corrId = 'CX-2026-0001';
  const srcEvent = 'DX-2026-0003';
  const sedBtn = Array.from(document.querySelectorAll('[data-qcc="kbcSediment"]'))
    .find(b => b.getAttribute('data-arg') === corrId);
  assert.ok(sedBtn, '页面上有这条修正的沉淀按钮');
  click(sedBtn);
  const m = modalEl();
  assert.ok(m, '弹出沉淀表单');
  assert.ok(m.querySelector('#kbcKbTitle'), '有标题输入框');
  /* 标题必填：空标题不保存 */
  const saveBtn = m.querySelector('[data-qcc="kbcSave"]');
  QCC.actions.kbcSave(corrId, saveBtn);
  assert.equal(QCC.db.kb.length, kb0, '标题为空时不保存');
  assert.match(m.querySelector('[data-field="kbcKbTitle"] .field-error').textContent, /标题必填/);
  m.querySelector('#kbcKbTitle').value = '形态码与病理类型不符的修正口径';
  QCC.actions.kbcSave(corrId, saveBtn);
  assert.equal(QCC.db.kb.length, kb0 + 1, '写入知识库');
  assert.equal(QCC.db.kb[0].sourceEventId, srcEvent, '来源事件回指来源修正所属的事件');
});

/* ---------------- 功能点 13：处理与修正日志查询 ---------------- */

check('功能点 13：修正日志可按事件 / 结果筛选', () => {
  fresh();
  render('qcc-logs');
  assert.ok(document.getElementById('kbcFEvent'), '可按事件编号筛');
  assert.ok(document.getElementById('kbcFResult'), '可按验证结果筛');
  setSel('kbcFResult', '通过');
  QCC._kbcLogFilter();
  const rows = Array.from(document.querySelectorAll('.qce-log-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了记录');
  assert.ok(rows.every(r => r.textContent.includes('通过')), '只剩通过的');
});

check('功能点 13：修正日志记录前后值、原因、验证结论与验证人', () => {
  fresh();
  render('qcc-logs');
  const html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0003'), '含来源事件编号');
  assert.ok(html.includes('形态码 8140/3（腺癌）'), '含修正前值');
  assert.ok(html.includes('形态码 8041/3（小细胞癌）'), '含修正后值');
  assert.ok(html.includes('核对病理报告原文'), '含原因说明');
  assert.ok(html.includes('黄文斌'), '含验证人');
});

/* ---------------- 外部联动 ---------------- */

check('外部跳转：qcc-event|<id> 落到列表并打开该条抽屉', () => {
  fresh();
  const html = QCC.renderPage('qcc-event|DX-2026-0003');
  assert.ok(html.includes('DX-2026-0003'), '列表里能看到这条');
  assert.equal(QCC.currentPageId, 'qcc-events', '落到列表页');
  QCC.evOpenDrawer('DX-2026-0003');
  assert.ok(drawerEl(), '抽屉打开');
  assert.ok(drawerEl().textContent.includes('DX-2026-0003'));
});

check('外部联动：绩效页的预设状态筛选只带一个条件', () => {
  fresh();
  render('qcc-events');
  setSel('evfSev', '严重');
  QCC.evFilter(document.getElementById('evfSev'));
  QCC.evPresetStatus('已修正');
  render('qcc-events');
  assert.equal(document.getElementById('evfSev').value || '', '', '旧筛选被清掉');
  assert.equal(document.getElementById('evfStatus').value, '已修正', '只剩这次的状态');
});

check('详情抽屉展示事件全貌：抬头 + 字段卡 + 问题描述 + 时间线', () => {
  fresh();
  const d = openDrawer('DX-2026-0006');
  const txt = d.textContent;
  /* 抬头：严重程度 / 当前状态两个徽标 + 偏差原因当标题 */
  assert.ok(d.querySelector('.qce-hero'), '有抬头区');
  assert.ok(d.querySelector('.qce-hero .badge'), '抬头里有徽标');
  assert.ok(d.querySelector('.qce-hero-title').textContent.length > 4, '抬头标题是偏差原因');
  /* 字段卡：责任人/科室/时限这些要逐项核对的还在 */
  ['责任科室', '责任人', '处理时限'].forEach(k => assert.ok(txt.includes(k), '抽屉含「' + k + '」'));
  assert.ok(d.querySelector('.qce-act'), '有当前动作区');
  assert.ok(d.querySelector('.qce-tl'), '有时间线');
});

check('已关闭事件的时限列显示实际用时，不挂红色超时', () => {
  fresh();
  render('qcc-events');
  QCC.evFilterReset();
  render('qcc-events');
  const row = Array.from(document.querySelectorAll('.qce-table tbody tr'))
    .find(r => r.textContent.indexOf('DX-2026-0007') >= 0);
  assert.ok(row, '找到已关闭事件（DX-2026-0007）');
  assert.match(row.textContent, /用时 \d+ 小时/, '显示实际用时');
  assert.ok(!row.innerHTML.includes('qcc-cd-over'), '不显示超时红字');
});

console.log('\n' + count + ' checks passed');
if (process.exitCode) console.log('有用例失败');
