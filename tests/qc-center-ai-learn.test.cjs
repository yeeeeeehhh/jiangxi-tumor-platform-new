/* 数据质控中心 · AI 反馈学习
 *
 * 口径（可解释的样本回流，不做黑箱）：
 *   · 样本来源：人工提交并已判定的修正记录（通过＝正例，不通过＝规则误报的反例）；
 *   · 归属规则：按事件画像字段对到规则库里的一条规则，对不上记「未归类」；
 *   · 误报率：不通过 / 已判定，用来决定 AI 建议是收紧还是维持；
 *   · 产物：候选版本草稿，表达式仍由人改、由人保存才写进版本历史。
 *
 * 该测试盯住「看得见」这件事：规则配置页有流程条与汇总表、修正日志有回流标记、
 * 点「生成候选版本」能落草稿并打开预填的编辑弹窗、保存后草稿清掉。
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
  navigateTo(id) {
    QCC.currentPageId = id;
    document.getElementById('pageContainer').innerHTML = QCC.renderPage(id);
  }
};
window.window = window;
const context = vm.createContext({
  window, document, console, localStorage, setTimeout, clearTimeout, Date,
  Blob: function (p) { this.parts = p; },
  URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }
});
for (const f of ['qc-center-shell.js', 'qc-center-events.js', 'qc-center-knowledge.js', 'qc-center-retro.js']) {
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
function closeModals() {
  document.querySelectorAll('.qcc-mask, .qcc-mask-right').forEach(m => m.remove());
}
function fresh() {
  QCC.reset();
  QCC.store.del('jx.qcc.ai.drafts.v1');
  closeModals();
  toasts.length = 0;
}
function render(id) {
  QCC.currentPageId = id;
  document.getElementById('pageContainer').innerHTML = QCC.renderPage(id);
  return document.getElementById('pageContainer').innerHTML;
}
function text(sel) {
  const el = document.querySelector(sel);
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

check('修正记录按事件画像字段归到规则库', () => {
  fresh();
  const find = id => QCC.db.corrections.filter(c => c.id === id)[0];
  assert.equal(QCC.aiRuleOfCorrection(find('CX-2026-0001')), 'RULE-06', 'ICD-O-3 形态码归编码规则');
  assert.equal(QCC.aiRuleOfCorrection(find('CX-2026-0002')), 'RULE-05', '病理类型归病理分级规则');
  assert.equal(QCC.aiRuleOfCorrection(find('CX-2026-0003')), '', '治疗方式没有对应规则，记为未归类');
});

check('学习汇总：样本 / 误报率 / 建议方向', () => {
  fresh();
  const s = QCC.aiLearning();
  assert.equal(s.total, 5, '5 条修正记录');
  assert.equal(s.judged, 4, '通过 + 不通过 = 4 条已判定');
  assert.equal(s.pending, 1, '1 条待验证未进池');
  assert.equal(s.ruleCount, 2, '归到 2 条规则');
  const r5 = s.rows.filter(r => r.ruleId === 'RULE-05')[0];
  assert.equal(r5.passed, 1, 'RULE-05 正例 1 条');
  assert.equal(r5.rejected, 1, 'RULE-05 反例 1 条');
  assert.equal(r5.pending, 1, 'RULE-05 还有 1 条待验证未进池');
  assert.equal(r5.fpRate, 50, '误报率 1/2');
  assert.equal(r5.advice.action, '收紧', '误报偏高给收紧建议');
  const r6 = s.rows.filter(r => r.ruleId === 'RULE-06')[0];
  assert.equal(r6.advice.action, '维持', '单条正例、样本不足给维持建议');
});

check('规则配置页：流程条四步 + 规则汇总表 + 缺样本提示', () => {
  fresh();
  const html = render('qcc-rules');
  assert.ok(html.includes('AI 反馈学习'), '区块标题在');
  assert.deepEqual(
    [...document.querySelectorAll('.qcr-ai-step b')].map(b => b.textContent.trim()),
    ['学习样本', '已判定样本', '归入规则', '候选版本'],
    '四步按序');
  const nums = [...document.querySelectorAll('.qcr-ai-step em')].map(e => parseFloat(e.textContent));
  assert.deepEqual(nums, [5, 4, 2, 0], '四步数值来自真实数据');
  const rows = [...document.querySelectorAll('.qcr-ai-table tbody tr')];
  assert.equal(rows.length, 2, '只有有样本的两条规则进表');
  assert.ok(html.includes('50%'), '误报率上屏');
  assert.ok(document.querySelector('.qcr-ai-table [data-qcc="qcrAiDraft"]'), '有生成候选版本入口');
});

check('生成候选版本：落草稿 + 打开预填编辑弹窗', () => {
  fresh();
  render('qcc-rules');
  QCC.actions.qcrAiDraft('RULE-05');
  const drafts = JSON.parse(QCC.store.get('jx.qcc.ai.drafts.v1') || '{}');
  assert.equal(drafts['RULE-05'].no, 2, '候选版本为当前 v1 的下一版');
  assert.equal(drafts['RULE-05'].fpRate, 50, '草稿记下误报率');
  const modal = document.querySelector('#pageContainer .qcc-modal');
  assert.ok(modal, '编辑弹窗已打开');
  const banner = modal.querySelector('.qcr-ai-banner');
  assert.ok(banner, '弹窗顶部有 AI 草案说明');
  assert.ok(banner.textContent.includes('AI 候选版本 v2'), '写清版本号');
  assert.ok(modal.querySelector('#rrNote').value.includes('AI 候选版本 v2'), '版本说明已预填');
  const row = [...document.querySelectorAll('.qcr-ai-table tbody tr')]
    .filter(tr => tr.textContent.includes('RULE-05'))[0];
  assert.ok(row.textContent.includes('草稿 v2'), '表格状态变成草稿');
});

check('保存后草稿清掉，版本号 +1', () => {
  fresh();
  render('qcc-rules');
  QCC.actions.qcrAiDraft('RULE-05');
  const modal = document.querySelector('#pageContainer .qcc-modal');
  modal.querySelector('#rrNote').value = 'AI 候选版本 v2：收紧判定';
  QCC.actions.qcrSave('RULE-05');
  assert.deepEqual(JSON.parse(QCC.store.get('jx.qcc.ai.drafts.v1') || '{}'), {}, '草稿已清除');
  assert.equal(QCC.ruleCurrent(QCC.findRule('RULE-05')).no, 2, '规则到 v2');
});

check('知识库：操作列有「加入 AI 优化」，点了入池并计入学习样本', () => {
  fresh();
  render('qcc-kb');
  const ths = [...document.querySelectorAll('.qce-kb-table thead th')].map(x => x.textContent.trim());
  assert.deepEqual(ths, ['编号', '原因', '修正前值', '修正后值', '操作'], '知识库表多一列操作');
  const btn = document.querySelector('[data-qcc="kbcToAi"]');
  assert.ok(btn, '每行有「加入 AI 优化」按钮');
  assert.equal(btn.textContent.trim(), '加入 AI 优化');

  const kbId = btn.getAttribute('data-arg');
  const before = QCC.aiLearning();
  QCC.actions.kbcToAi(kbId);
  const k = QCC.db.kb.filter(x => x.id === kbId)[0];
  assert.ok(k.aiOpt && k.aiOpt.at, '落库一条入池记录');
  assert.match(toasts[toasts.length - 1].msg, /已加入 AI 质控优化/, '给出结果提示');

  const after = QCC.aiLearning();
  assert.equal(after.kb, before.kb + 1, '学习样本里多了这条知识');
  assert.equal(after.total, before.total, '修正记录数不变');

  /* 按钮变灰，页面第一步显示知识库样本数 */
  render('qcc-kb');
  const cell = document.querySelector('.qce-kb-table tbody tr td:last-child').textContent.trim();
  assert.equal(cell, '已加入 AI 优化', '已入池的行不留可点按钮');

  const rules = render('qcc-rules');
  assert.match(rules, /知识库 [1-9]/, '规则配置页的流程条/规则表体现知识库样本');
});

check('知识库：同一条重复点不会重复入池', () => {
  fresh();
  const k = QCC.db.kb[0];
  QCC.actions.kbcToAi(k.id);
  const n = QCC.aiLearning().kb;
  QCC.actions.kbcToAi(k.id);
  assert.equal(QCC.aiLearning().kb, n, '仍是一条');
  assert.match(toasts[toasts.length - 1].msg, /已有|已在/, '提示已入池');
});

check('修正日志：日志行不再挂 AI 标记，操作列只留「沉淀为知识条目」', () => {
  fresh();
  render('qcc-logs');
  assert.equal(document.querySelectorAll('.qcr-ai-chip').length, 0, '没有 AI 已学 / AI 反例 标记');
  const html = document.getElementById('pageContainer').innerHTML;
  assert.ok(!/AI 已学|AI 反例/.test(html), '日志表里不出现这两个词');
  assert.ok(html.includes('沉淀为知识条目'), '操作列那一个按钮还在');
  /* 样本回流改在规则配置页的 AI 反馈学习区块里看 */
  const rules = render('qcc-rules');
  assert.ok(/AI 反馈学习/.test(rules), 'AI 学习区块仍在规则配置页');
});

check('回溯报告：反馈入口改叫「反馈给 AI 学习」', () => {
  fresh();
  QCC.runRetro({ from: '2000-01-01', to: QCC.today(), ruleIds: QCC.db.rules.map(r => r.id) });
  const html = render('qcc-retro');
  assert.ok(html.includes('反馈给 AI 学习'), '按钮文案改了');
  assert.ok(!html.includes('反馈至规则库'), '旧文案不在了');
});

