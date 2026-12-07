/* 报告卡「修订记录」筛选与导出：原因分类、时间区间、导出 CSV 内容与转义。
   不依赖浏览器：用 linkedom 提供最小 DOM，Blob/URL 用桩捕获导出内容。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const SRC = path.join(__dirname, '..');
const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');

const toastLog = [];
const blobs = [];
const downloads = [];

const sandbox = {
  document,
  console,
  setTimeout,
  reportCardListData: [
    { id: 'JX-2026-000094', name: '张伟', sex: '男', birth: '1965-03-12', site: '肺', pathology: '鳞状细胞癌', icd10: 'C34.9', diagnosisDate: '2026-03-15', reportDate: '2026-06-20', cardType: '<span class="badge badge-success">人工合并卡</span>', managedCards: [] }
  ],
  Blob: class { constructor(parts) { this.parts = parts; blobs.push(this); } },
  URL: { createObjectURL: () => 'blob:stub', revokeObjectURL() {} },
  toast: (msg, type) => toastLog.push([msg, type]),
  cardDetailEscape: v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  cardDetailValue: v => (v == null || v === '' ? '-' : String(v)),
  cardDetailField: () => '',
  tumorFormField: () => '',
  cardDetailNavItem: () => '',
  cardDetailSection: () => '',
  setActiveMenu() {}, updateBreadcrumb() {}, scrollCardDetailSection() {}, scrollTo() {}
};
const context = vm.createContext(sandbox);
sandbox.window = sandbox;

vm.runInContext(fs.readFileSync(path.join(SRC, 'report-card-detail.js'), 'utf8'), context);

/* 捕获下载：<a>.click 记录文件名 + 对应 Blob 内容 */
const realCreate = document.createElement.bind(document);
document.createElement = tag => {
  const el = realCreate(tag);
  if (tag === 'a') {
    el.click = () => {
      const blob = blobs[blobs.length - 1];
      downloads.push({ name: el.getAttribute('download') || el.download, csv: blob && blob.parts[0] });
    };
  }
  return el;
};

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

function renderSection(cardId) {
  document.getElementById('pageContainer').innerHTML = '<main id="card-detail-main"></main>';
  context.cardListDetail(cardId);
  return document.getElementById('report-card-revision');
}
/* 只数数据行：空结果时表格里有一行 colspan=5 的提示行，不算记录 */
const rows = () => Array.from(document.querySelectorAll('#report-card-revision tbody tr.card-version-row'));
const sectionText = () => document.getElementById('report-card-revision').textContent;

check('修改原因按冒号前的类别归并', () => {
  assert.equal(context.cardRevisionCategory('病理报告回补：补充病理类型与分级'), '病理报告回补');
  assert.equal(context.cardRevisionCategory('重卡合并：与 JX-2026-000093 合并'), '重卡合并');
  assert.equal(context.cardRevisionCategory('信息纠错'), '信息纠错');
  assert.equal(context.cardRevisionCategory(''), '其他');
});

check('筛选条渲染出原因下拉、起止日期与导出按钮', () => {
  const sec = renderSection('JX-2026-000094');
  assert.ok(sec, '应渲染出修订记录区段');
  assert.ok(document.getElementById('crfReason'), '缺少修改原因下拉');
  assert.ok(document.getElementById('crfFrom'), '缺少开始时间');
  assert.ok(document.getElementById('crfTo'), '缺少结束时间');
  assert.ok(sectionText().includes('导出'), '缺少导出按钮');
  assert.ok(sectionText().includes('重置'), '缺少重置按钮');
  const opts = Array.from(document.querySelectorAll('#crfReason option')).map(o => o.getAttribute('value'));
  assert.ok(opts.includes(''), '应有「全部原因」空值项');
  assert.ok(opts.includes('病理报告回补'), '应含类别「病理报告回补」：' + opts.join('/'));
  assert.ok(!opts.some(o => o.includes('：')), '下拉不应出现带冒号的整句说明');
});

check('按修改原因筛选只保留该类记录', () => {
  renderSection('JX-2026-000094');
  document.getElementById('crfReason').querySelector('option[value="重卡合并"]').selected = true;
  context.cardRevisionFilterChange('JX-2026-000094');
  assert.equal(rows().length, 1, '应只剩 1 条重卡合并记录');
  assert.ok(rows()[0].textContent.includes('重卡合并'));
  assert.ok(sectionText().includes('筛选出 1 条'));
});

check('按时间区间筛选（含端点）', () => {
  renderSection('JX-2026-000094');
  document.getElementById('crfFrom').value = '2026-06-23';
  context.cardRevisionFilterChange('JX-2026-000094');
  assert.equal(rows().length, 1, '2026-06-23 起应只剩 V3（06-25）');
  assert.ok(rows()[0].textContent.includes('V3'));

  document.getElementById('crfTo').value = '2026-06-22';
  context.cardRevisionFilterChange('JX-2026-000094');
  assert.equal(rows().length, 0, '起始晚于结束应为空');
});

check('筛选无结果时给出提示而不是空表', () => {
  renderSection('JX-2026-000094');
  document.getElementById('crfFrom').value = '2099-01-01';
  context.cardRevisionFilterChange('JX-2026-000094');
  assert.ok(sectionText().includes('当前筛选条件下没有修订记录'), '应提示筛选无结果');
});

check('导出 CSV：带 BOM、按筛选结果、含当前版本列', () => {
  downloads.length = 0;
  renderSection('JX-2026-000094');
  context.exportCardRevisions('JX-2026-000094');
  assert.equal(downloads.length, 1, '应触发一次下载');
  const csv = downloads[0].csv;
  assert.ok(csv.startsWith('\ufeff'), 'CSV 应带 BOM');
  const lines = csv.replace(/^\ufeff/, '').split('\r\n');
  assert.equal(lines.length, 3, '表头 + 2 条记录');
  assert.equal(lines[0], '"版本","修改时间","修改人","修改原因","当前版本"');
  assert.ok(lines[1].includes('V2') && lines[1].includes('王医生'));
  assert.ok(lines[2].includes('V3') && lines[2].includes('"是"'), '最新版本应标记为当前版本：' + lines[2]);
  assert.ok(/报告卡修订记录_JX-2026-000094_\d{4}-\d{2}-\d{2}\.csv/.test(downloads[0].name), '文件名应含卡号与日期：' + downloads[0].name);
});

check('导出跟随筛选：筛空时提示且不下载', () => {
  downloads.length = 0;
  toastLog.length = 0;
  renderSection('JX-2026-000094');
  document.getElementById('crfFrom').value = '2099-01-01';
  context.cardRevisionFilterChange('JX-2026-000094');
  context.exportCardRevisions('JX-2026-000094');
  assert.equal(downloads.length, 0, '空结果不应下载');
  assert.ok(toastLog.some(([m]) => String(m).includes('没有可导出的修订记录')), '应提示无可导出记录');
});

check('导出字段转义：引号与逗号', () => {
  downloads.length = 0;
  context.appendCardRevision('JX-2026-000094', '信息纠错：姓名"错字", 已更正');
  renderSection('JX-2026-000094');
  context.exportCardRevisions('JX-2026-000094');
  const csv = downloads[0].csv;
  assert.ok(csv.includes('""错字""'), '双引号应转义为两个双引号：' + csv);
});

check('重新进入详情页会重置筛选条件', () => {
  renderSection('JX-2026-000094');
  document.getElementById('crfFrom').value = '2099-01-01';
  context.cardRevisionFilterChange('JX-2026-000094');
  assert.ok(sectionText().includes('当前筛选条件下没有修订记录'));
  renderSection('JX-2026-000094');
  assert.equal(document.getElementById('crfFrom').value, '', '再次进入应清空开始时间');
  assert.ok(rows().length >= 2, '重置后应恢复完整修订链');
});

console.log('\nALL PASS (' + count + ' cases)');
