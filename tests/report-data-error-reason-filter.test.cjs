/* 上报数据管理「错误原因」筛选项：选项来源是「字典管理 ▸ 逻辑字典」，
   判定口径是「部位 × 病理类型」规范组合白名单，按部位去重，不拿单条规则去卡同部位其它合法组合。
   不依赖浏览器：用 linkedom 提供最小 DOM。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const SRC = path.join(__dirname, '..');
const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');

const sandbox = {
  document,
  console,
  setTimeout,
  clearTimeout,
  /* 码表：与 modules.js 同形的顶层 const，用注入等价 */
  dictAnatomyData: [
    { code: 'C34.9', name: '肺，未特指', level: 2, status: '启用' },
    { code: 'C16.9', name: '胃，未特指', level: 2, status: '启用' },
    { code: 'C50.9', name: '乳房，未特指', level: 2, status: '启用' }
  ],
  dictPathologyData: [
    { code: '8070', name: '鳞状细胞癌', status: '启用' },
    { code: '8140', name: '腺癌', status: '启用' },
    { code: '8500', name: '浸润性导管癌', status: '启用' },
    { code: '8041', name: '小细胞癌', status: '禁用' }
  ],
  /* 逻辑字典：肺两条合法组合；胃一条；乳房一条且已停用 */
  dictLogicData: [
    { id: 1, anatomy: 'C34.9', pathology: '8070', status: '启用', version: 'V1.0' },
    { id: 2, anatomy: 'C34.9', pathology: '8140', status: '启用', version: 'V1.1' },
    { id: 3, anatomy: 'C16.9', pathology: '8140', status: '启用', version: 'V1.0' },
    { id: 4, anatomy: 'C50.9', pathology: '8500', status: '禁用', version: 'V1.0' }
  ],
  reportCardListData: [],
  reportCardFollowup: {},
  toast: () => {},
  showConfirm: () => {},
  navigateTo: () => {},
  renderPage: () => {},
  setActiveMenu: () => {},
  updateBreadcrumb: () => {},
  renderRegionCascader: () => '<div></div>',
  renderDateRangePicker: () => '<div></div>',
  autoSizeSelects: () => {},
  renderReportCardList: () => '<div></div>',
  menuData: [],
  roleMenuTree: [],
  /* 本源在顶层包装了一批卡片详情 / 列表函数，这里给出最小桩，
     让整份脚本能被完整求值（只测错误原因筛选，不测这些函数的行为） */
  cardListDetail: () => {},
  cardListEdit: () => {},
  cardListAdd: () => {},
  cardListDelete: () => {},
  getVoidCardListData: () => [],
  baseVoidCardManagement: () => '<div></div>',
  openCardDetailDialog: () => {},
  openBatchImportDialog: () => {},
  openDiagnosisEvidence: () => {},
  showEntryLogicErrors: () => {},
  wbTodoSyncLock: () => {},
  getPatientArchiveData: () => ({ treatments: [], labs: [], images: [], events: [], followups: [{ date: '-' }] }),
  buildCanonicalDiagnosis: () => ({ site: '-', diagnosis: '-', pathology: '-', icd10: '-', status: '-', stage: '-', tnm: '-', diagnosisDate: '-', evidenceCount: 0 }),
  reportCardNotes: {},
  hisRecords: [],
  biParseFile: () => {},
  biState: { fileName: '' }
};
const context = vm.createContext(sandbox);
sandbox.window = sandbox;
vm.runInContext(fs.readFileSync(path.join(SRC, 'report-data-management.js'), 'utf8'), context);

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }
const rec = (site, pathology, icd10) => ({ current: { site, pathology, icd10 } });
const reasonsOf = r => Array.from(context.sourceErrorReasons(r));

check('合规组合不报原因（同部位有多条合法组合时不误报）', () => {
  assert.deepEqual(reasonsOf(rec('肺', '腺癌', 'C34.9')), []);
  assert.deepEqual(reasonsOf(rec('肺', '鳞状细胞癌', 'C34.1')), []);
  assert.deepEqual(reasonsOf(rec('胃', '腺癌', 'C16.9')), []);
});

check('选项按部位去重：逻辑字典 4 条规则 → 3 个部位选项', () => {
  const groups = Array.from(context.sourceReasonGroups());
  assert.deepEqual(groups.map(g => g.code), ['C34.9', 'C16.9', 'C50.9']);
  const html = context.getSourceErrorReasonOptions();
  assert.equal((html.match(/<option /g) || []).length, 3);
});

check('部位命中、组合不在白名单 → 该部位报一条原因（不按规则条数重复）', () => {
  const hits = reasonsOf(rec('肺', '小细胞癌', 'C34.9'));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].code, 'C34.9');
  assert.equal(hits[0].disabled, false);
  assert.equal(hits[0].why.includes('2 条合法组合'), true);
});

check('部位不在字典里 → 无从判定，不算任何原因', () => {
  assert.deepEqual(reasonsOf(rec('结肠', '腺癌', 'C18.9')), []);
});

check('ICD10 缺失时退回部位名称比对', () => {
  assert.deepEqual(reasonsOf(rec('肺', '腺癌', '-')), []);
  assert.equal(reasonsOf(rec('肺', '小细胞癌', '-')).length, 1);
});

check('部位规则全部停用 → 部位匹配即报「已停用」', () => {
  const hits = reasonsOf(rec('乳房', '浸润性导管癌', 'C50.9'));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].code, 'C50.9');
  assert.equal(hits[0].disabled, true);
});

check('命中启用组合但同时等于一条停用组合 → 仍报「已停用」', () => {
  const saved = sandbox.dictLogicData.slice();
  sandbox.dictLogicData.push({ id: 5, anatomy: 'C34.9', pathology: '8140', status: '禁用', version: 'V1.0' });
  const hits = reasonsOf(rec('肺', '腺癌', 'C34.9'));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].disabled, true);
  sandbox.dictLogicData = saved;
});

check('筛选按命中部位过滤，未命中就整行不出现', () => {
  const base = { linkedCards: [], sourceType: 'HIS', batch: 'B', fileName: 'f', org: '机构', validation: '通过', uploadTime: '2024-06-12 09:18' };
  sandbox.sourceDataRecords = [
    Object.assign({ id: 'A', name: '甲', idNo: '1' }, base, rec('肺', '腺癌', 'C34.9')),
    Object.assign({ id: 'B', name: '乙', idNo: '2' }, base, rec('肺', '小细胞癌', 'C34.9')),
    Object.assign({ id: 'C', name: '丙', idNo: '3' }, base, rec('胃', '腺癌', 'C16.9'))
  ];
  context.reportDataState.errorReason = '';
  assert.deepEqual(Array.from(context.getVisibleSourceData()).map(r => r.id), ['A', 'B', 'C']);
  context.reportDataState.errorReason = 'C34.9';
  assert.deepEqual(Array.from(context.getVisibleSourceData()).map(r => r.id), ['B']);
  context.reportDataState.errorReason = '';
});

check('下拉首项是「全部原因」，选项文案是部位简称 + 合法组合数', () => {
  const filter = context.renderSourceErrorReasonFilter();
  assert.equal(filter.includes('<option value="">全部原因</option>'), true);
  assert.equal(filter.includes('onchange="reportDataState.errorReason=this.value'), true);
  assert.equal(filter.includes('>肺（合法组合 2 条）</option>'), true);
  assert.equal(filter.includes('>乳房（组合已全部停用）</option>'), true);
});

check('当前选中部位即使已不在字典里也保留一条，条件不被静默清空', () => {
  context.reportDataState.errorReason = 'C73.9';
  const filter = context.renderSourceErrorReasonFilter();
  assert.equal(filter.includes('（该部位已不在逻辑字典）'), true);
  context.reportDataState.errorReason = '';
});

check('逻辑字典为空时下拉禁用并给出引导文案', () => {
  const saved = sandbox.dictLogicData;
  sandbox.dictLogicData = [];
  const html = context.renderSourceErrorReasonFilter();
  assert.equal(html.includes('disabled'), true);
  assert.equal(html.includes('暂无逻辑字典规则'), true);
  sandbox.dictLogicData = saved;
});

check('重置会一并清掉错误原因筛选', () => {
  context.reportDataState.errorReason = 'C16.9';
  context.resetSourceFilters();
  assert.equal(context.reportDataState.errorReason, '');
});

console.log('\n' + count + ' checks passed');
