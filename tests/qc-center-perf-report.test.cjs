/* 数据质控中心 · 事中质控绩效报告（弹窗 · 文档式）
 *
 * 报告从左侧菜单收进「修正日志」页头按钮，点开是一份纸面文档：
 *   · 修正日志页有入口，知识库页签没有；
 *   · 正文是居中标题 + 抬头三行 + 六个编号章节 + 边框表格 + 页脚；
 *   · 正文里没有任何按钮、输入框、磁贴、指标卡——只有读，不让人在报告上操作；
 *   · 弹窗底部只留 关闭 / 导出表格 / 导出 PDF。
 *
 * linkedom 驱动真实渲染函数，不依赖浏览器。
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
let lastBlob = null;
function FakeBlob(parts, opts) { this.parts = parts; this.opts = opts; lastBlob = this; }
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
  window, document, console, localStorage, setTimeout, clearTimeout,
  Date, Blob: FakeBlob,
  URL: { createObjectURL(b) { lastBlob = b; return 'blob:x'; }, revokeObjectURL() {} }
});
for (const f of ['qc-center-shell.js', 'qc-center-events.js', 'qc-center-knowledge.js', 'qc-center-perf.js']) {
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
  closeModals();
  toasts.length = 0;
  lastBlob = null;
}
function render(id) {
  QCC.currentPageId = id;
  document.getElementById('pageContainer').innerHTML = QCC.renderPage(id);
  return document.getElementById('pageContainer').innerHTML;
}
function openReport() {
  render('qcc-logs');
  QCC.actions.perfReport();
  return document.querySelector('#pageContainer .qcc-modal');
}
function sections(m) {
  return [...m.querySelectorAll('.qcp-doc h2')].map(x => x.textContent.trim());
}

check('修正日志页有「事中质控绩效报告」入口，知识库页签没有', () => {
  fresh();
  const logs = render('qcc-logs');
  assert.ok(logs.includes('data-qcc="perfReport"'), '修正日志页应有报告入口');
  const kb = render('qcc-kb');
  assert.ok(!kb.includes('data-qcc="perfReport"'), '知识库页签不应有报告入口');
});

check('报告入口在筛选条右端，不在页头（导出样本按钮已删）', () => {
  fresh();
  render('qcc-logs');
  const bar = document.querySelector('.qcc-filter');
  assert.ok(bar, '有筛选条');
  const btn = bar.querySelector('#kbcPerfBtn');
  assert.ok(btn, '按钮应在筛选条内');
  const labels = [...bar.querySelectorAll('.sp-filter-actions button')].map(b => b.textContent.replace(/\s+/g, ''));
  assert.deepEqual(labels, ['事中质控绩效报告'], '右端只剩报告入口');
  assert.ok(!bar.querySelector('[data-qcc="kbcExport"]'), '导出样本按钮已删除');
  assert.equal(bar.querySelectorAll('.kbc-row-check, #kbcSelAll').length, 0, '勾选列也一起去掉');
  const head = document.querySelector('.qcc-head');
  assert.ok(!head || !head.querySelector('[data-qcc="perfReport"]'), '页头不应再有该按钮');
});

check('左侧菜单不再有「质控绩效报告」，旧地址仍能渲染', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
  assert.ok(!/id:'qcc-perf',label:'质控绩效报告'/.test(html), '导航项应已删除');
  assert.equal(typeof QCC.renderPage('qcc-perf'), 'string', '旧地址仍能渲染，不至于白屏');
});

check('弹窗里是一份文档：居中大标题 + 抬头三行', () => {
  fresh();
  const m = openReport();
  assert.ok(m, '应弹出报告弹窗');
  assert.equal(m.querySelector('.qcc-modal-title').textContent.trim(), '事中质控绩效报告');
  const h1 = m.querySelector('.qcp-doc h1');
  assert.ok(h1, '正文应有大标题');
  assert.equal(h1.textContent.trim(), '事中质控绩效分析报告');
  assert.ok(/text-align:center/.test(h1.getAttribute('style') || ''), '大标题应居中');
  const head = m.querySelectorAll('.qcp-doc')[0].children[1].textContent.replace(/\s+/g, '');
  ['报告编号', 'QCP-', '统计周期', '近30天', '生成时间', '系统自动生成'].forEach(k => {
    assert.ok(head.includes(k), '报告抬头缺「' + k + '」');
  });
});

check('五个编号章节按序排列（AI 与结论已从报告删除）', () => {
  fresh();
  const m = openReport();
  assert.deepEqual(sections(m), [
    '一、总体情况',
    '二、科室数据质量指标与排名',
    '三、医生数据质量指标与排名',
    '四、实时监控数据质量',
    '五、基于绩效的激励机制'
  ]);
});

check('正文零交互：没有按钮、输入框、磁贴、指标卡、区间切换', () => {
  fresh();
  const m = openReport();
  const body = m.querySelector('.qcc-modal-body');
  assert.equal(body.querySelectorAll('button, input, select, textarea, [data-qcc]').length, 0,
    '报告正文不应有任何可操作元素');
  ['.qcp-seg', '.qcp-seg-btn', '.qcp-mon-tile', '.qcp-inc-card', '.qcc-kpi', '.qcc-kpis'].forEach(sel => {
    assert.equal(body.querySelectorAll(sel).length, 0, '报告正文不应出现 ' + sel);
  });
});

check('一、总体情况：四列表（指标 / 本期 / 上期 / 口径说明）', () => {
  fresh();
  const m = openReport();
  const table = m.querySelectorAll('.qcp-doc table')[0];
  assert.ok(table, '应有总体情况表');
  const head = [...table.querySelectorAll('th')].map(x => x.textContent.trim());
  assert.deepEqual(head, ['指标', '本期', '上期', '口径说明']);
  const text = table.textContent;
  ['偏差事件总数', '按时处理率', '平均处理时长', '验证通过率'].forEach(k => {
    assert.ok(text.includes(k), '总体情况缺「' + k + '」');
  });
});

check('二、三：科室 / 医生数据质量表，带排名与数据质量分', () => {
  fresh();
  const m = openReport();
  const tables = [...m.querySelectorAll('.qcp-doc table')];
  assert.ok(tables.length >= 5, '应有总体 / 科室 / 医生 / 监控 / 激励等多张表，实际 ' + tables.length);
  const dept = tables[1], doctor = tables[2];
  [dept, doctor].forEach((t, i) => {
    const head = [...t.querySelectorAll('th')].map(x => x.textContent.trim());
    assert.deepEqual(head, ['排名', i === 0 ? '科室' : '医生', '瘤例', '字段完整率',
      '一次通过率', '修正密度', '超时率', '数据质量分']);
    const rows = [...t.querySelectorAll('tbody tr')];
    assert.ok(rows.length > 0, (i === 0 ? '科室' : '医生') + '表应有数据行');
    assert.match(rows[0].querySelector('td').textContent.replace(/样本小/g, '').trim(), /^\d+$/,
      '排名列应是名次数字（可带「样本小」标记）');
    const names = rows.map(r => r.querySelectorAll('td')[1].textContent.trim());
    assert.ok(!names.some(n => /^未标注/.test(n)), '未标注的' + (i === 0 ? '科室' : '医生') + '不参与排名');
  });
});

check('四、实时监控用表格，不出磁贴', () => {
  fresh();
  const m = openReport();
  const body = m.querySelector('.qcc-modal-body');
  const secIdx = sections(m).indexOf('四、实时监控数据质量');
  assert.ok(secIdx > -1);
  assert.ok(body.textContent.includes('监控项'), '监控应是「监控项 / 数量 / 说明」表');
  ['已超时未处理', '待验证', '待关闭'].forEach(k => {
    assert.ok(body.textContent.includes(k), '监控表缺「' + k + '」');
  });
  assert.equal(body.querySelectorAll('.qcp-mon-tile').length, 0, '报告里不应有磁贴');
  assert.ok(body.textContent.includes('最需优先处理的事件'), '应有最需优先处理清单');
});

check('五、激励机制是口径文字 + 名单表，不出彩色卡', () => {
  fresh();
  const m = openReport();
  const body = m.querySelector('.qcc-modal-body');
  assert.ok(body.textContent.includes('评定只按「数据质量分」'), '应有评定口径说明');
  const tables = [...m.querySelectorAll('.qcp-doc table')];
  const inc = tables[tables.length - 1];
  const head = [...inc.querySelectorAll('th')].map(x => x.textContent.trim());
  assert.deepEqual(head, ['科室', '数据质量分', '评定结果', '本期名次']);
  assert.ok(/表彰候选|改进名单|—/.test(inc.textContent), '名单应给出评定结果');
});

check('报告只到第五章为止：没有 AI 反馈优化，也没有自动生成的结论段', () => {
  fresh();
  const m = openReport();
  const body = m.querySelector('.qcc-modal-body');
  assert.ok(!body.textContent.includes('AI 模型反馈优化'), 'AI 章节应已删除');
  assert.ok(!body.textContent.includes('结论与建议'), '结论章节应已删除');
  assert.equal([...body.querySelectorAll('p')].filter(p => /^\d+．/.test(p.textContent.trim())).length, 0,
    '不再出现编号结论段');
});

check('底栏只有三个动作：关闭 / 导出表格 / 导出 PDF', () => {
  fresh();
  const m = openReport();
  const foot = m.querySelector('.qcc-modal-foot');
  const labels = [...foot.querySelectorAll('button')].map(b => b.textContent.replace(/\s+/g, ''));
  assert.deepEqual(labels, ['关闭', '导出表格（CSV）', '导出PDF']);
  assert.equal(foot.querySelectorAll('input, select').length, 0, '底栏不应有区间选择');
  assert.ok(m.querySelector('.qcc-modal-x'), '有关闭键');
});

check('导出表格：CSV 章节顺序与文档一致，并带报告编号', () => {
  fresh();
  openReport();
  let captured = null;
  const origCreate = document.createElement.bind(document);
  document.createElement = function (tag) {
    const node = origCreate(tag);
    if (String(tag).toLowerCase() === 'a') node.click = function () { captured = node.download; };
    return node;
  };
  QCC.actions.perfRepCsv();
  document.createElement = origCreate;
  const name = captured ? decodeURIComponent(captured) : '';
  assert.ok(name.startsWith('事中质控绩效报告_') && name.endsWith('.csv'), '导出文件名应为报告名，实际 ' + name);
  assert.ok(lastBlob && lastBlob.parts && lastBlob.parts.length, '应生成 CSV 内容');
  const csv = String(lastBlob.parts[0]);
  const order = ['一、总体情况', '二、科室数据质量指标与排名', '三、医生数据质量指标与排名',
    '四、实时监控数据质量', '五、基于绩效的激励机制'];
  let at = -1;
  order.forEach(k => {
    const i = csv.indexOf(k);
    assert.ok(i > at, 'CSV 缺章节或顺序不对：' + k);
    at = i;
  });
  assert.ok(!csv.includes('AI 模型反馈优化'), 'CSV 里也不再有 AI 章节');
  assert.ok(!csv.includes('结论与建议'), 'CSV 里也不再有结论章节');
  assert.ok(csv.includes('QCP-'), 'CSV 应带报告编号');
  const last = toasts[toasts.length - 1];
  assert.ok(last && last.msg.includes('已导出表格'), '应提示已导出表格');
});

check('打印样式：只印纸面，弹窗头 / 底栏不印', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'qc-center-perf.js'), 'utf8');
  assert.ok(/\.qcc-modal-head,\.qcc-modal-foot\{display:none!important\}/.test(css), '打印应隐藏弹窗头与底栏');
  assert.ok(/\.qcp-doc\{padding:0!important\}/.test(css), '打印时纸面应撑满');
});

console.log('\n' + count + ' checks passed');




