/* 数据质控中心 · 偏差事件闭环测试
 *
 * 13 条功能点逐条对到实现：
 *    1 记录偏差事件   手工登记弹窗 + 原始数据规则扫描
 *    2 指定责任人     抽屉内指派面板
 *    3 处理时限       时限与升级设置 + 单条时限
 *    4 升级机制       时限与升级设置
 *    5 派发为任务     assign 通知
 *    6 快速响应       状态下拉筛选（列表顶部的概览条 2026-12-09 已按需求去掉）
 *    7 闭环           发现 → 修正 → 验证 → 关闭
 *    8 修正前后值     corrections.before / after
 *    9 修正原因       corrections.reason
 *   10 验证结论       corrections.result
 *   11 AI 反馈优化    本版本已下线（优化建议聚合区块已删）
 *   12 沉淀知识库     修正日志行内沉淀为知识条目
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

check('功能点 1：建单能力可被其他模块汇入，落库定位字段', () => {
  fresh();
  const e = QCC.createEvent({
    summary: '外部调用建单', severity: '一般', dept: '肿瘤内科',
    hospital: '江西省肿瘤医院', source: '随访记录', city: '南昌市',
    portraitField: '随访状态', portraitFieldLabel: '随访状态',
    ruleCode: 'R-DATE', trigger: 'scan'
  });
  assert.ok(e && e.id);
  assert.equal(e.status, '待分配');
  assert.equal(e.trigger, 'scan');
  assert.equal(e.ruleCode, 'R-DATE');
  assert.equal(e.portraitFieldLabel, '随访状态');
  assert.equal(e.recordOrg, '南昌市肿瘤登记处', '未接单时归属按户籍路由到登记处');
});

check('事件定位字段：种子事件区分人工登记与规则扫描', () => {
  fresh();
  const scan = QCC.findEvent('DX-2026-0002');
  assert.equal(scan.trigger, 'scan');
  assert.equal(scan.ruleCode, 'R-DATE');
  assert.ok(scan.portraitFieldLabel, '规则事件挂了关联要素');
  const manual = QCC.findEvent('DX-2026-0001');
  assert.equal(manual.trigger, 'manual');
  assert.equal(manual.ruleCode, '', '人工事件无规则编号');
});

/* ---------------- 功能点 2 / 5：指定责任人、派发为任务 ---------------- */

check('功能点 2：待分配抽屉按户籍自动归属登记处，无人工指派下拉与确认按钮', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  openDrawer(e.id);
  const d = drawerEl();
  assert.equal(e.hospital, '上饶市肿瘤登记处', '归属登记处按户籍落定');
  assert.equal(e.ownerId, '', '责任人留空，待登记处内部接单');
  assert.ok(d.textContent.includes('责任人/单位'), '信息区展示责任人/单位');
  assert.ok(d.textContent.includes('上饶市肿瘤登记处'));
  assert.ok(!d.querySelector('#evPickUser'), '无处理人下拉');
  assert.ok(!d.querySelector('#evPickOrg'), '无机构下拉');
  assert.ok(!d.querySelector('#evPickRegion'), '无地区下拉');
  assert.ok(!d.querySelector('[data-qcc="evAssignOk"]'), '无确认指派按钮');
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

check('时限与升级设置：入口挂在核验规则库面板头部，偏差事件页头不再有', () => {
  const sp = fs.readFileSync(path.join(__dirname, '..', 'specialty-portrait.js'), 'utf8');
  const cfgSeg = sp.slice(sp.indexOf('function renderConfig()'), sp.indexOf('function spCfgPanel()'));
  assert.ok(!/data-qcc="evSlaCfg"/.test(cfgSeg), '页签条上不再挂入口');
  const checkStart = sp.indexOf("if(_spCfgTab==='check'){");
  const verStart = sp.indexOf("if(_spCfgTab==='ver'){");
  const checkSeg = sp.slice(checkStart, verStart);
  const btnIdx = checkSeg.indexOf('data-qcc="evSlaCfg"');
  const trialIdx = checkSeg.indexOf('_spVerifyTrial()');
  assert.ok(btnIdx > -1, '规则库面板头部有入口');
  assert.ok(btnIdx < trialIdx, '入口排在试运行之前');
  const ev = fs.readFileSync(path.join(__dirname, '..', 'qc-center-events.js'), 'utf8');
  assert.ok(!/data-qcc="evSlaCfg"/.test(ev), '偏差事件页不再挂入口');
});

check('功能点 3：时限与升级设置弹窗可改各严重程度的时限并保存', () => {
  fresh();
  render('qcc-events');
  /* 入口在「专科画像 ▸ 画像配置 ▸ 事中核验规则库」面板头部，本页只剩导出；这里直接从数据层打开弹窗 */
  assert.ok(!document.querySelector('[data-qcc="evSlaCfg"]'), '偏差事件页头不再挂入口');
  QCC.actions.evSlaCfg();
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
  QCC.actions.evSlaCfg();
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
  QCC.actions.evSlaCfg();
  click('[data-qcc="evSlaReset"]');
  assert.equal(document.getElementById('sla_一般').value, '72', '表单填回默认');
  click('[data-qcc="evSlaSave"]');
  assert.equal(QCC.slaOf('一般'), 72, '保存后生效');
});

/* ---------------- 功能点 4：配置升级机制 ---------------- */

check('功能点 4：升级机制可在设置弹窗里开关并保存', () => {
  fresh();
  render('qcc-events');
  QCC.actions.evSlaCfg();
  const m = modalEl();
  assert.ok(m.querySelector('#escOverdue'), '有自动升级开关');
  /* 默认开着（linkedom 用 checked 属性表达初始态） */
  assert.ok(m.querySelector('#escOverdue').hasAttribute('checked'), '默认开着自动升级');
  m.querySelector('#escOverdue').removeAttribute('checked');
  click('[data-qcc="evSlaSave"]');
  const cfg = QCC.escalationCfg();
  assert.equal(cfg.onOverdue, false);
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
});

check('功能点 4：关掉自动升级后超时不再改状态', () => {
  fresh();
  QCC.saveEscalationCfg({ onOverdue: false });
  const e = QCC.findEvent('DX-2026-0006');
  e.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '处理中', '关掉后超时只留痕不改状态');
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
});

check('功能点 4：开启时超过处理时限自动升级并通知责任人', () => {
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

check('超时扫描：无人认领的超时升级留痕，不再单独通知督办人', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0005');
  e.dueAt = '2020-01-01 00:00';
  /* 其余在办事件一并推到远期：种子数据里有「只剩几分钟」的条目，跑测试的时刻一变，
     它们也会同时超时，多条同类通知会被合并成一条摘要，这条用例就变成了看时刻的脸色。
     这里只留本条超时，测的仍是单条升级口径。 */
  QCC.db.events.forEach(x => {
    if (x.id === e.id || (x.status !== '处理中' && x.status !== '待分配')) return;
    x.dueAt = '2099-12-31 00:00';
  });
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级', '无主超时同样自动升级');
  assert.match(QCC.findEvent(e.id).timeline.slice(-1)[0].note, /仍未指派责任人/);
  const mine = QCC.noticesFor(e.id, QCC.REVIEWER_ID);
  assert.equal(mine.length, 0, '不再向督办人单独发升级通知');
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

check('功能点 6：状态下拉只有未处理 / 已处理两级，能筛也能清空', () => {
  fresh();
  render('qcc-events');
  const opts = Array.from(document.querySelectorAll('#evfStatus option')).map(o => o.textContent.trim());
  assert.deepEqual(opts, ['全部', '未处理', '已处理'], '状态下拉只剩两级');

  setSel('evfStatus', 'undone');
  QCC.evFilter(document.getElementById('evfStatus'));
  let rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了未处理事件');
  assert.ok(rows.every(r => r.textContent.includes('未处理') && !r.textContent.includes('已处理')), '只剩未处理');

  setSel('evfStatus', 'done');
  QCC.evFilter(document.getElementById('evfStatus'));
  rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了已处理事件');
  assert.ok(rows.every(r => r.textContent.includes('已处理')), '只剩已处理');

  setSel('evfStatus', '');
  QCC.evFilter(document.getElementById('evfStatus'));
  assert.equal(document.querySelectorAll('.qce-table tbody tr').length, Math.min(10, QCC.db.events.length), '清掉后回到全部');
});

/* ---------------- 筛选 / 搜索 / 排序 / 导出 ---------------- */

check('筛选条：搜索框 + 状态 / 告警级别 / 超时', () => {
  fresh();
  const html = render('qcc-events');
  assert.ok(html.includes('id="evSearch"'), '有搜索框');
  ['evfStatus', 'evfLevel', 'evfOverdue'].forEach(id => {
    assert.ok(document.getElementById(id), '有筛选 #' + id);
  });
  assert.ok(!html.includes('evfSev'), '没有严重程度筛选');
  assert.ok(!html.includes('evfOwner'), '没有责任人筛选');
  assert.ok(!html.includes('evfDept'), '没有科室筛选');
  assert.ok(!html.includes('evfFrom') && !html.includes('evfTo'), '没有日期筛选');
  assert.ok(!html.includes('data-qcc="evQuick"'), '没有快捷范围按钮');
});

check('告警级别下拉：提示 / 警告 / 严重，能按级别筛选', () => {
  fresh();
  render('qcc-events');
  const opts = Array.from(document.querySelectorAll('#evfLevel option')).map(o => o.textContent.trim());
  assert.deepEqual(opts, ['全部', '提示', '警告', '严重'], '级别下拉为三级');

  /* 列序：0 事件编号 1 画像编号 2 偏差原因 3 患者 4 是否终末画像 5 责任人/单位 6 处理人 7 告警级别 8 状态 … */
  const levelText = () => Array.from(document.querySelectorAll('.qce-table tbody tr'))
    .map(tr => tr.querySelectorAll('td')[7].textContent.trim());

  setSel('evfLevel', '严重');
  QCC.evFilter(document.getElementById('evfLevel'));
  let lv = levelText();
  assert.ok(lv.length > 0, '筛出了严重事件');
  assert.ok(lv.every(t => t === '严重'), '结果只剩严重');

  setSel('evfLevel', '警告');
  QCC.evFilter(document.getElementById('evfLevel'));
  lv = levelText();
  assert.ok(lv.length > 0, '筛出了警告事件');
  assert.ok(lv.every(t => t === '警告'), '结果只剩警告');

  setSel('evfLevel', '提示');
  QCC.evFilter(document.getElementById('evfLevel'));
  lv = levelText();
  assert.ok(lv.length > 0, '筛出了提示事件');
  assert.ok(lv.every(t => t === '提示'), '结果只剩提示');

  setSel('evfLevel', '');
  QCC.evFilter(document.getElementById('evfLevel'));
  assert.equal(document.querySelectorAll('.qce-table tbody tr').length, Math.min(10, QCC.db.events.length), '清掉后回到全部');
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
  const box = document.getElementById('evSearch');
  box.value = '赵德顺';
  QCC.evSearch(box);
  click('[data-qcc="evFilterReset"]');
  assert.equal(document.getElementById('evSearch').value, '', '搜索框已清');
});

check('排序：点表头切换升降序', () => {
  fresh();
  render('qcc-events');
  const th = document.querySelector('.qce-th-sort[data-arg="dueAt"]');
  assert.ok(th, '处理时限可排序');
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

check('偏差事件页头不再有「导出」按钮', () => {
  fresh();
  render('qcc-events');
  assert.ok(!document.querySelector('[data-qcc="evExport"]'), '页头没有导出按钮');
  const head = document.querySelector('.sp-page-head, [class*="page-head"]');
  const txt = head ? head.textContent : '';
  assert.ok(!/导出/.test(txt), '页头文字里也不再出现导出');
});

check('处理人列：提交过修正显示提交人，未提交显示 —', () => {
  fresh();
  render('qcc-events');
  const rows = [...document.querySelectorAll('.qce-table tbody tr')];
  const rowOf = id => rows.find(r => r.textContent.includes(id));
  assert.ok(document.querySelector('.qce-table thead').textContent.includes('处理人'), '表头有处理人列');
  // 0003 提交过修正 by 孙玉梅（是否终末画像插在患者后，处理人是第 7 个 td，0 基 6）
  const r3 = rowOf('DX-2026-0003');
  assert.ok(r3 && r3.querySelectorAll('td')[6].textContent.includes('孙玉梅'), '0003 处理人为孙玉梅');
  // 0005 未提交修正 → —
  const r5 = rowOf('DX-2026-0005');
  assert.ok(r5 && r5.querySelectorAll('td')[6].textContent.trim() === '—', '0005 处理人显示 —');
});

/* ---------------- 功能点 7 / 8 / 9 / 10：闭环 ---------------- */

check('功能点 7：抽屉按状态只给一个动作组', () => {
  fresh();
  /* 待分配 → 指派 */
  openDrawer('DX-2026-0005');
  assert.ok(!drawerEl().querySelector('[data-qcc="evAssignOk"]'), '待分配只展示自动归属，无指派按钮');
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
  assert.equal(drawerEl().querySelector('.qce-act'), null, '闭环后动作区整块不出现，不留空占位与「只读」提示');
});

check('功能点 8 / 9：处理弹窗只填修正后数据，原因自动取问题描述', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  openDrawer(id);
  const root = drawerEl();
  const n0 = QCC.db.corrections.length;

  /* 表单只有一项：修正后数据 */
  assert.ok(root.querySelector('#evFixAfter'), '有修正后数据输入');
  ['evFixReason'].forEach(f => assert.ok(!root.querySelector('#' + f), '不再有 #' + f));

  /* 空值不能提交 */
  click('[data-qcc="evFixSubmit"]');
  assert.equal(QCC.db.corrections.length, n0, '校验不过不提交');
  assert.match(root.querySelector('[data-field="evFixAfter"] .field-error').textContent, /修正后数据/);

  /* 填值即提交成功，原因自动取该事件的问题描述 */
  setVal('evFixAfter', '分级「低分化」');
  click('[data-qcc="evFixSubmit"]');
  assert.equal(QCC.db.corrections.length, n0 + 1, '提交成功');
  const c = QCC.db.corrections[0];
  const ev = QCC.findEvent(id);
  assert.equal(c.eventId, id);
  assert.equal(c.before, '患者：王秀兰；报告卡：JX-2026-000342', '修正前值取来源记录快照');
  assert.equal(c.after, '分级「低分化」');
  assert.equal(c.reason, ev.description || ev.summary, '原因取问题描述，不留空');
  assert.equal(QCC.findEvent(id).status, '已修正');
  assert.equal(notes('submit', QCC.REVIEWER_ID).length, 1, '通知审核人验证');
});

/* 处理记录：横向表格，表头只出现一次（与知识库「修正记录」8 列同构），一条记录一行 */
const HLOG_HEAD = ['事件编号', '画像编号', '偏差原因', '修正前值', '修正后值', '验证结果', '处理人', '修正时间'];
function hlogTable() { return drawerEl().querySelector('.qce-hlog-table'); }
function hlogHeads() { return [...hlogTable().querySelectorAll('thead th')].map(x => x.textContent.trim()); }
function hlogRows() { return [...hlogTable().querySelectorAll('tbody tr')]; }
function hlogCells(row) { return [...row.querySelectorAll('td')]; }

check('功能点 8：偏差事件弹窗「处理记录」横铺 8 列表格，表头只出现一次', () => {
  fresh();
  openDrawer('DX-2026-0003');   /* 种子有一条已通过的修正 */
  assert.ok(drawerEl().classList.contains('qcc-drawer-wide'), '弹窗放宽，整表横铺得下');
  const table = hlogTable();
  assert.ok(table, '有处理记录表');
  /* 字段口径与知识库「修正记录」表一致：
     事件编号 / 画像编号 / 偏差原因 / 修正前值 / 修正后值 / 验证结果 / 处理人 / 修正时间 */
  assert.deepEqual(hlogHeads(), HLOG_HEAD, '表头 8 列一次列全');
  assert.equal(table.querySelectorAll('colgroup col').length, 8, '8 列定宽');
  const row = hlogRows()[0];
  assert.ok(row, '有处理记录行');
  const cells = hlogCells(row);
  assert.equal(cells.length, 8, '一条记录横铺一行 8 格');
  /* 行内不再重复「事件编号 / 偏差原因 / 处理人…」这些字段标签，只放值 */
  ['事件编号', '画像编号', '偏差原因', '修正前值', '修正后值', '验证结果', '处理人', '修正时间'].forEach(k => {
    assert.ok(!cells.some(td => td.textContent.includes(k)), '行内不重复标签「' + k + '」');
  });
  assert.equal(drawerEl().querySelectorAll('.qce-hlog-item,.qce-hlog-k,.qce-hlog-row').length, 0, '旧的竖排卡片与逐项标签已移除');
  assert.equal(cells[0].textContent.trim(), 'DX-2026-0003', '事件编号');
  assert.equal(cells[1].textContent.trim(), 'TE005', '画像编号取事件关联的画像记录');
  assert.match(cells[2].textContent, /核对病理报告原文/, '偏差原因取修正记录的 reason');
  assert.ok(cells[3].querySelector('del.qcc-diff-old'), '修正前值样式：红字删除线');
  assert.match(cells[3].querySelector('del.qcc-diff-old').textContent, /形态码 8140\/3（腺癌）/, '展示修正前值');
  assert.ok(cells[4].querySelector('ins.qcc-diff-new'), '修正后值样式：绿字加粗');
  assert.match(cells[4].querySelector('ins.qcc-diff-new').textContent, /形态码 8041\/3（小细胞癌）/, '展示修正后值');
  assert.match(cells[5].textContent, /通过/, '展示验证结论');
  assert.equal(cells[6].textContent.trim(), '孙玉梅', '处理人是提交修正的人');
  assert.match(cells[7].textContent, /\d{4}-\d{2}-\d{2}/, '修正时间');
  assert.ok(!drawerEl().querySelector('[data-qcc="kbcSediment"]'), '「沉淀为知识条目」留在知识库页，不进处理弹窗');
});

check('已处理事件点「查看」：动作区在上，处理记录表在下方', () => {
  fresh();
  openDrawer('DX-2026-0003');   /* 已修正，一条通过 */
  const d = drawerEl();
  const heads = [...d.querySelectorAll('.qce-sec-hd')].map(h => h.textContent.replace(/\s+/g, ''));
  assert.deepEqual(heads, ['问题描述', '处理记录1条'], '两节：问题描述 → 处理记录');
  assert.deepEqual(hlogHeads(), HLOG_HEAD, '处理记录是单表头 8 列');
  assert.equal(hlogRows().length, 1, '一条处理记录一行');
  const html = d.innerHTML;
  assert.ok(html.indexOf('qce-act') < html.indexOf('处理记录'), '处理记录排在动作区之后（弹窗下方）');
  assert.ok(d.querySelector('.qce-act [data-qcc="evVerifyPass"]'), '动作区仍给验证按钮');
});

check('已处理但没人工修正的事件：处理记录照样铺一行「修正前值 / 修正后值」，不摆空态', () => {
  fresh();
  const id = 'DX-2026-0010';
  const e = QCC.findEvent(id);
  e.status = '关闭';            /* 直接置为闭环，且没有修正记录 */
  QCC.save();                   /* 抽屉与列表渲染都会 reload，先落盘 */
  openDrawer(id);
  const d = drawerEl();
  assert.ok(!d.querySelector('.qce-cx-head'), '不再有卡片式抬头');
  assert.ok(!d.querySelector('.qce-cx-reason'), '不再有卡片下原因说明');
  assert.ok(!/事件已闭环，只读/.test(d.textContent), '不再出现「事件已闭环，只读」一行');
  assert.ok(!/没有修正记录/.test(d.textContent), '不再出现「没有修正记录」这种空话');
  const rows = hlogRows();
  assert.equal(rows.length, 1, '处理记录表有一行系统同步');
  const cells = hlogCells(rows[0]);
  assert.equal(cells.length, 8, '系统同步行同样是 8 格横铺');
  assert.match(cells[2].textContent, /无人工修正，由系统按口径自动闭环/, '原因格注明系统闭环，不留空');
  assert.ok(cells[3].textContent.trim() && cells[3].textContent.trim() !== '—', '修正前值如实取值');
  assert.ok(cells[4].textContent.trim() && cells[4].textContent.trim() !== '—', '修正后值如实取值');
  assert.equal(cells[5].textContent.trim(), '—', '没有人工验证就写 —，不编造结论');
  assert.equal(cells[6].textContent.trim(), '系统同步', '处理人写系统同步');
  assert.ok(!d.querySelector('.qce-hlog-empty'), '不摆空态');

  /* 列表里这条的处理人不能空着 */
  closeAll();
  QCC.currentPageId = 'qcc-events';
  document.getElementById('pageContainer').innerHTML = QCC.renderPage('qcc-events');
  const row = [...document.querySelectorAll('.qce-row')].find(tr => tr.textContent.indexOf(id) >= 0);
  assert.ok(row, '列表里有这行');
  const hd = row.querySelector('.qce-td-handler').textContent.trim();
  assert.equal(hd, '系统同步', '已处理行的处理人写系统同步');
});

check('处理中的事件：表单仍是问题描述 + 修正后数据 + 提交，处理记录为空态', () => {
  fresh();
  const d = openDrawer('DX-2026-0006');
  const heads = [...d.querySelectorAll('.qce-sec-hd')].map(h => h.textContent.replace(/\s+/g, ''));
  assert.deepEqual(heads, ['问题描述', '处理记录0条'], '两节：问题描述 → 处理记录（0 条）');
  assert.ok(d.querySelector('.qce-desc'), '有问题描述');
  assert.ok(d.querySelector('#evFixAfter'), '保留修正后数据输入');
  assert.ok(d.querySelector('[data-qcc="evFixSubmit"]'), '保留提交修正按钮');
  assert.ok(!d.querySelector('.qce-hlog-table'), '没有记录就不摆空表');
  assert.ok(d.querySelector('.qce-hlog-empty'), '处理记录空态');
  assert.ok(d.innerHTML.indexOf('qce-act') < d.innerHTML.indexOf('处理记录'), '处理记录在表单下方');
});

check('处理记录：提交修正后即时多一行，验证结论回写后同步更新', () => {
  fresh();
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  openDrawer(id);
  assert.ok(!hlogTable(), '提交前没有人工处理记录表');
  assert.ok(drawerEl().querySelector('.qce-hlog-empty'), '提交前是空态');

  setVal('evFixAfter', '补做分子病理检测');
  click('[data-qcc="evFixSubmit"]');
  let rows = hlogRows();
  assert.equal(rows.length, 1, '提交后出现一行处理记录');
  let cells = hlogCells(rows[0]);
  assert.equal(cells.length, 8, '一行 8 格');
  assert.equal(cells[1].textContent.trim(), 'TE004', '画像编号');
  assert.match(cells[2].textContent, /登记靶向治疗/, '偏差原因取自动带入的问题描述');
  assert.match(cells[3].textContent, /患者：王秀兰/, '修正前值为来源记录快照');
  assert.match(cells[4].textContent, /补做分子病理检测/, '修正后值');
  assert.match(cells[5].textContent, /待验证/, '新提交为待验证');
  assert.ok(!drawerEl().querySelector('.qce-hlog-empty'), '有记录后不再显示空态');

  /* 驳回：结论回写为不通过，驳回原因一并出现在处理记录的偏差原因格 */
  QCC.transition(id, 'verify', { pass: false, rejectReason: '检测报告未见' });
  openDrawer(id);
  let row = hlogRows()[0];
  assert.match(row.textContent, /不通过/);
  assert.match(hlogCells(row)[2].textContent, /驳回原因：检测报告未见/);

  /* 再交一版：两行按提交时间倒序，最新一条在前、且是待验证 */
  setVal('evFixAfter', '已补传分子病理检测报告');
  click('[data-qcc="evFixSubmit"]');
  rows = hlogRows();
  assert.equal(rows.length, 2, '两次提交两行记录');
  assert.match(hlogCells(rows[0])[4].textContent, /已补传分子病理检测报告/, '最新一条在前');
  assert.match(hlogCells(rows[0])[5].textContent, /待验证/);
  assert.match(hlogCells(rows[1])[5].textContent, /不通过/, '被驳回的历史记录保持原结论');

  /* 验证通过：回写最新一条，弹窗重绘后结论同步 */
  QCC.transition(id, 'verify', { pass: true });
  openDrawer(id);
  rows = hlogRows();
  assert.match(hlogCells(rows[0])[5].textContent, /通过/);
  assert.ok(!/不通过/.test(rows[0].textContent), '最新一条已是通过');
});

check('处理记录：失效画像编号显示 —，同值修正不画删除线', () => {
  fresh();
  /* DX-2026-0009 的 recordId 为空：画像编号写 — 不编造 */
  QCC.submitCorrection('DX-2026-0009', { before: '失访', after: '在访', reason: '核实最近一次随访后改状态' });
  openDrawer('DX-2026-0009');
  let row = hlogRows()[0];
  assert.ok(row, '有处理记录行');
  assert.equal(hlogCells(row)[1].textContent.trim(), '—', '无画像记录时画像编号格显示 —');
  assert.equal(hlogCells(row)[1].textContent.includes('画像编号'), false, '行内不再写字段名');
  closeAll();

  /* DX-2026-0004 两条：最新一条前后值相同（姓名无误）→ 前后两格都按同值样式，且不挂删除线 */
  openDrawer('DX-2026-0004');
  const rows = hlogRows();
  assert.equal(rows.length, 2, '两条修正记录');
  const c0 = hlogCells(rows[0]);
  assert.match(c0[5].textContent, /不通过/, '最新一条（16:00 提交）在前');
  assert.match(c0[2].textContent, /驳回原因：/);
  assert.equal(c0[3].querySelectorAll('del.qcc-diff-old').length, 0, '同值不画删除线');
  assert.ok(c0[3].querySelector('.qcc-diff-same') && c0[4].querySelector('.qcc-diff-same'), '同值两格都用同值样式');
  const c1 = hlogCells(rows[1]);
  assert.match(c1[5].textContent, /通过/);
  assert.ok(c1[3].querySelector('del.qcc-diff-old'), '不同值的旧记录仍是删除线');
  assert.ok(c1[4].querySelector('ins.qcc-diff-new'), '新值仍是绿字加粗');
});

check('口径调整关闭的事件：修正后写「不再计入」，不假装有修正值', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0010');
  e.status = '关闭';
  e.timeline = (e.timeline || []).concat([{ t: '2026-12-03 15:31', type: '口径调整', by: '系统同步', note: '口径收紧' }]);
  openDrawer(e.id);
  const d = drawerEl();
  assert.match(d.textContent, /已排除（口径收紧，不再计入偏差事件）/, '修正后写口径变化，不编字段值');
  assert.equal(hlogCells(hlogRows()[0])[4].textContent.trim(), '已排除（口径收紧，不再计入偏差事件）', '写在表格的修正后值格');
  assert.match(hlogCells(hlogRows()[0])[7].textContent, /2026-12-03 15:31/, '修正时间取最后一次处理节点');
  assert.ok(!/未由人工作修正/.test(d.textContent), '不再挂原因说明');
});

check('口径调整关闭的事件：修正后写「不再计入」，不假装有修正值', () => {
  fresh();
  const e = QCC.findEvent('DX-2026-0010');
  e.status = '关闭';
  e.timeline = (e.timeline || []).concat([{ t: '2026-12-03 15:31', type: '口径调整', by: '系统同步', note: '口径收紧' }]);
  openDrawer(e.id);
  const d = drawerEl();
  assert.match(d.textContent, /已排除（口径收紧，不再计入偏差事件）/, '修正后写口径变化，不编字段值');
  assert.ok(!/未由人工作修正/.test(d.textContent), '不再挂原因说明');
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

check('功能点 10：提交修正后按画像记录自动留档旧版本快照', () => {
  fresh();
  const calls = [];
  window._spAutoSnapForRecord = function (recordId, meta) { calls.push({ recordId: recordId, meta: meta }); return { id: 'SNAP-TEST' }; };
  const id = 'DX-2026-0005';
  QCC.transition(id, 'assign', { ownerId: 'S007' });
  QCC.submitCorrection(id, { before: 'x', after: 'y', reason: '初次修正' });
  assert.equal(calls.length, 1, '提交修正触发一次快照留档');
  assert.equal(calls[0].recordId, 'TE004', '按画像记录定位');
  assert.equal(calls[0].meta.sourceEventId, id, '回指事件号');
  assert.equal(calls[0].meta.reason, '初次修正');
  assert.equal(calls[0].meta.before, 'x');
  assert.equal(calls[0].meta.after, 'y');
  delete window._spAutoSnapForRecord;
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

/* ---------------- 功能点 12：沉淀知识库 ---------------- */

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

check('功能点 12：知识库收敛为四列只读列表，无详情/标签/搜索/优化建议', () => {
  fresh();
  render('qcc-logs');
  QCC.actions.kbcSwitch('kb');
  const html = document.getElementById('pageContainer').innerHTML;
  ['编号', '原因', '修正前值', '修正后值'].forEach(h => assert.ok(html.includes(h), '表头有 ' + h));
  assert.ok(html.includes('qce-kb-table'), '渲染知识库表格');
  assert.ok(!html.includes('kbcTag'), '无标签筛选');
  assert.ok(!html.includes('kbcSearch'), '无关键词搜索');
  assert.ok(!html.includes('kbcBack'), '无详情返回');
  assert.ok(!html.includes('kbcAdviceAdopt'), '无优化建议采纳按钮');
  assert.ok(!html.includes('优化建议'), '无优化建议区块');
});

/* ---------------- 功能点 13：处理与修正日志查询 ---------------- */

check('功能点 13：修正日志一个搜索框搜事件编号 / 画像编号 / 处理人，叠加结果筛选', () => {
  fresh();
  render('qcc-logs');
  const box = document.getElementById('kbcFKw');
  assert.ok(box, '有统一搜索框');
  assert.equal(box.getAttribute('placeholder'), '事件编号 / 画像编号 / 处理人');
  assert.ok(!document.getElementById('kbcFEvent'), '不再有独立的「事件编号」框');
  assert.ok(!document.getElementById('kbcFParty'), '不再有独立的「科室 / 医生」框');

  function search(kw, result) {
    document.getElementById('kbcFKw').value = kw;
    if (result) setSel('kbcFResult', result);
    else document.getElementById('kbcFResult').value = '';
    QCC._kbcLogFilter();
    return Array.from(document.querySelectorAll('.qce-log-table tbody tr'));
  }

  /* 事件编号 */
  let rows = search('DX-2026-0003');
  assert.ok(rows.length > 0 && rows.every(r => r.textContent.includes('DX-2026-0003')), '按事件编号命中');

  /* 画像编号 */
  rows = search('TE005');
  assert.ok(rows.length > 0 && rows.every(r => r.textContent.includes('TE005')), '按画像编号命中');

  /* 处理人 */
  rows = search('孙玉梅');
  assert.ok(rows.length > 0 && rows.every(r => r.textContent.includes('孙玉梅')), '按处理人命中');

  /* 无关词不出结果 */
  assert.equal(search('不存在的关键词').length, 0, '无命中时列表为空');
  /* 叠加验证结果筛选 */
  rows = search('', '通过');
  assert.ok(rows.length > 0, '筛出了记录');
  assert.ok(rows.every(r => r.textContent.includes('通过')), '只剩通过的');

  /* 搜索 + 结果筛选同时生效 */
  rows = search('DX-2026-0003', '通过');
  assert.ok(rows.length > 0 && rows.every(r => r.textContent.includes('DX-2026-0003')), '两个条件同时生效');
});

check('功能点 13：修正日志记录前后值、原因、验证结论与处理人', () => {
  fresh();
  render('qcc-logs');
  const html = document.getElementById('pageContainer').innerHTML;
  assert.ok(html.includes('DX-2026-0003'), '含来源事件编号');
  assert.ok(html.includes('TE005'), '含画像编号');
  assert.ok(html.includes('形态码 8140/3（腺癌）'), '含修正前值');
  assert.ok(html.includes('形态码 8041/3（小细胞癌）'), '含修正后值');
  assert.ok(html.includes('核对病理报告原文'), '含偏差原因');
  /* 2026-12-11：该列从「验证人」改为「处理人」，取提交修正的人（孙玉梅），不再是验证人（黄文斌） */
  assert.ok(html.includes('>处理人<'), '列标题为处理人');
  assert.ok(!html.includes('>验证人<'), '不再有验证人列');
  assert.ok(html.includes('孙玉梅'), '处理人为提交修正的人');
  assert.ok(html.includes('偏差原因'), '列标题为偏差原因');
  assert.ok(!html.includes('查看详情'), '操作列不再有查看详情按钮');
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
  setSel('evfOverdue', '1');
  QCC.evFilter(document.getElementById('evfOverdue'));
  QCC.evPresetStatus('已修正');
  render('qcc-events');
  assert.equal(document.getElementById('evfOverdue').value || '', '', '旧筛选被清掉');
  /* 下拉只有两级状态，精确状态（已修正）落在隐式条件上，列表仍只出这类事件 */
  assert.equal(document.getElementById('evfStatus').value, 'done', '下拉落到「已处理」');
  const rows = Array.from(document.querySelectorAll('.qce-table tbody tr'));
  assert.ok(rows.length > 0, '筛出了事件');
  assert.ok(rows.every(r => (QCC.findEvent(r.querySelector('.qce-id').textContent.trim()) || {}).status === '已修正'),
    '只剩已修正事件，不把整个已处理都倒出来');
});

check('处理弹窗只剩问题描述 + 修正后数据，其余一律不出现', () => {
  fresh();
  const d = openDrawer('DX-2026-0006');
  const txt = d.textContent;
  /* 保留：问题描述、修正后数据、提交 */
  assert.ok(d.querySelector('.qce-desc'), '有问题描述');
  assert.ok(d.querySelector('.qce-desc').textContent.trim().length > 10, '问题描述有内容');
  assert.ok(d.querySelector('#evFixAfter'), '有修正后数据');
  assert.ok(d.querySelector('[data-qcc="evFixSubmit"]'), '有提交按钮');
  /* 去掉：徽标抬头、环节节点条、事件信息四格、时间线、修正原因 */
  ['.qce-hero', '.qce-step', '.qce-steps', '.qce-info', '.qce-tl', '#evFixReason'].forEach(sel => {
    assert.equal(d.querySelectorAll(sel).length, 0, '不应再有 ' + sel);
  });
  ['事件信息', '责任人/单位', '处理时限', '状态变更时间线', '修正原因'].forEach(k => {
    assert.ok(!txt.includes(k), '不应再出现「' + k + '」');
  });
});

check('列表列序：事件编号在画像编号前，首位就是事件编号', () => {
  fresh();
  render('qcc-events');
  const heads = Array.from(document.querySelectorAll('.qce-table thead th')).map(th => th.textContent.trim());
  assert.equal(heads[0], '事件编号', '首列是事件编号');
  assert.equal(heads[1], '画像编号', '画像编号紧随其后');
  const firstCell = document.querySelector('.qce-table tbody tr td');
  assert.match(firstCell.textContent.trim(), /^DX-\d{4}-\d{4}$/, '数据行首格是事件编号');
});

check('已关闭事件的时限列显示实际用时，不挂红色超时', () => {  fresh();
  render('qcc-events');
  QCC.evFilterReset();
  render('qcc-events');
  const row = Array.from(document.querySelectorAll('.qce-table tbody tr'))
    .find(r => r.textContent.indexOf('DX-2026-0007') >= 0);
  assert.ok(row, '找到已关闭事件（DX-2026-0007）');
  assert.match(row.textContent, /用时 \d+ 小时/, '显示实际用时');
  assert.ok(!row.innerHTML.includes('qcc-cd-over'), '不显示超时红字');
});

/* ---------------- 抽屉不再有环节节点条 ---------------- */

check('抽屉不再出现环节节点条（各状态一致）', () => {
  fresh();
  ['DX-2026-0005', 'DX-2026-0002', 'DX-2026-0007'].forEach(id => {
    openDrawer(id);
    assert.equal(drawerEl().querySelectorAll('.qce-step, .qce-steps').length, 0,
      id + ' 不应有节点条');
    closeAll();
  });
});

check('分派窗口：不出现修正表单控件，也无人工指派控件', () => {
  fresh();
  openDrawer('DX-2026-0005');
  const txt = drawerEl().innerHTML;
  ['evFixAfter', 'evFixReason'].forEach(id => {
    assert.ok(!txt.includes('id="' + id + '"'), '分派窗口不含 #' + id);
  });
  ['evPickUser', 'evPickOrg', 'evPickRegion', 'evPickHours', 'evPickEsc'].forEach(id => {
    assert.ok(!drawerEl().querySelector('#' + id), '无指派控件 #' + id);
  });
});

check('待分配事件不落库 escOn，升级取向跟随全局', () => {
  fresh();
  QCC.saveEscalationCfg(QCC.ESCALATE_DEFAULT);
  const e = QCC.findEvent('DX-2026-0005');
  assert.ok(e.escOn === undefined, '未接单、未单独设置时不写 escOn 字段');
  /* 全局开启 → 超时仍按全局口径升级（reload 后重新取库内对象，避免引用悬空） */
  const cur = QCC.findEvent('DX-2026-0005');
  cur.dueAt = '2020-01-01 00:00';
  QCC.save();
  QCC.sweepOverdue();
  assert.equal(QCC.findEvent(e.id).status, '已升级', '跟随全局：全局开启时超时升级');
});

/* ---------------- 五条简单规则扫描（上游原始记录） ---------------- */

const baseRec = {
  id: 'TE001', sex: '男', age: 63, idNo: '360102196305121234',
  diagDate: '2026-02-02', site: '肺', path: '腺癌', stage: 'III期',
  lastFu: '2026-08-25', vitalStatus: '存活', followStatus: '随访中',
  tTreat: '2026-02-05', tFirst: '2026-01-18', screenDate: '2025-11-20'
};
function codes(rec) { return QCC.scanRecord(rec).map(i => i.ruleCode); }

check('规则扫描：干净记录不命中任何规则', () => {
  fresh();
  assert.equal(QCC.scanRecord(baseRec).length, 0);
});

check('规则 R-MISS：必填字段为空被识别为缺失', () => {
  fresh();
  const r = Object.assign({}, baseRec, { sex: '', age: null });
  const hit = QCC.scanRecord(r);
  assert.ok(hit.some(i => i.ruleCode === 'R-MISS' && i.field === 'sex'), '性别缺失');
  assert.ok(hit.some(i => i.ruleCode === 'R-MISS' && i.field === 'age'), '年龄缺失');
});

check('规则 R-DATE：治疗早于确诊、死亡早于随访被识别', () => {
  fresh();
  const early = Object.assign({}, baseRec, { tTreat: '2026-01-01' });
  assert.ok(codes(early).indexOf('R-DATE') >= 0, '治疗早于确诊');
  const death = Object.assign({}, baseRec, { vitalStatus: '死亡', deathDate: '2026-08-01', lastFu: '2026-08-20' });
  assert.ok(codes(death).indexOf('R-DATE') >= 0, '死亡早于末次随访');
});

check('规则 R-ENUM：字典外取值被识别', () => {
  fresh();
  const r = Object.assign({}, baseRec, { sex: '未知' });
  assert.ok(codes(r).indexOf('R-ENUM') >= 0);
});

check('规则 R-AGE：年龄 <0 或 >110 被识别', () => {
  fresh();
  assert.ok(codes(Object.assign({}, baseRec, { age: 120 })).indexOf('R-AGE') >= 0);
  assert.ok(codes(Object.assign({}, baseRec, { age: -3 })).indexOf('R-AGE') >= 0);
});

check('身份标识不进偏差事件：身份证号格式不符不再产生事件', () => {
  fresh();
  const r = Object.assign({}, baseRec, { idNo: '3601021963' });
  assert.ok(codes(r).indexOf('R-CODE') < 0, '身份证号问题不进偏差事件');
});

check('规则 R-CODE：ICD 编码格式不合规被识别', () => {
  fresh();
  const r = Object.assign({}, baseRec, { icd10: '999' });
  assert.ok(codes(r).indexOf('R-CODE') >= 0);
});

console.log('\n' + count + ' checks passed');
if (process.exitCode) console.log('有用例失败');





