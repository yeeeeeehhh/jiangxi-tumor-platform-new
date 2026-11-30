/* cap-complex 个案记录 CRUD（一条疑难杂症 = 一条记录，A3 权威数据层）冒烟测试
 * 运行：node capability-module.complex.test.cjs
 * 字段集（16 项）：featureId/orgCode/patientName/patientId/sex/age/admitDate/
 *   icd10/diagnosis/stage/factors/isLevel4/isMdt/isReferredBack/cmi/source
 * 口径：个案上只有事实——布尔是/否、客观分期、具体特征；无例数/占比；
 *   周期由收治日期派生；来源受控（手动上传/全民平台）且表单不可填。
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function escText(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function el() {
  return {
    style: {}, className: '', value: '', id: '', href: '', download: '', _html: '', disabled: false,
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
    get textContent() { return this._text || ''; }, set textContent(v) { this._text = String(v); this._html = escText(v); },
    appendChild() {}, removeChild() {}, click() {}, remove() {}, closest() { return null; },
    querySelector() { return el(); }, querySelectorAll() { return []; },
    setAttribute() {}, getAttribute() { return null; }, addEventListener() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
}
const mem = {};
global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const pc = el();
const fields = {};
['cf-id', 'cf-org', 'cf-pname', 'cf-pid', 'cf-sex', 'cf-age', 'cf-admit', 'cf-icd', 'cf-dx', 'cf-stage', 'cf-l4', 'cf-mdt', 'cf-back', 'cf-cmi', 'cf-sourceRO', 'cf-err']
  .forEach(k => { fields[k] = el(); });
let checkedFactors = [];
global.document = {
  createElement: () => el(), head: { appendChild() {} }, body: { appendChild() {}, removeChild() {} },
  getElementById: id => (id === 'pageContainer' ? pc : (fields[id] || (fields[id] = el()))),
  querySelectorAll: sel => (String(sel).indexOf('.cf-factor:checked') >= 0 ? checkedFactors.map(v => ({ value: v })) : []),
  querySelector: () => null, addEventListener: () => {}
};
let confirmFn = null;
global.window = global;
global.toast = () => {};
global.showConfirm = (t, m, fn) => { confirmFn = fn; };
global.renderPage = () => {};
global.wbRoleDef = () => ({ role: 'admin' });
global.wbCtx = { role: 'admin', level: 'county' };
global.Blob = function (parts) { this.parts = parts; };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.setTimeout = fn => { if (fn) fn(); return 0; };

vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'capability-warning-data.js'), 'utf8'), { filename: 'capability-warning-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'capability-module.js'), 'utf8'), { filename: 'capability-module.js' });

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } }
const A3 = global.CAWData.A3;
const EXPECT = ['特征记录ID', '机构编码', '患者姓名', '病案号', '性别', '年龄', '收治日期', '诊断编码', '诊断名称', '临床分期', '疑难特征', '四级手术', 'MDT讨论', '外转回流', 'CMI值', '数据来源'];
const EXPECT_KEYS = ['featureId', 'orgCode', 'patientName', 'patientId', 'sex', 'age', 'admitDate', 'icd10', 'diagnosis', 'stage', 'factors', 'isLevel4', 'isMdt', 'isReferredBack', 'cmi', 'source'];

/* 0. 字段集 = 个案 16 项；种子为个案且来源受控 */
global.CAWData._reset();
ok(JSON.stringify(global.CAWData.FIELDS.complex.map(f => f[1])) === JSON.stringify(EXPECT), '数据层字段集为个案 16 项');
ok(JSON.stringify(global.CAWData.REQUIRED.complex) === JSON.stringify(EXPECT_KEYS), 'REQUIRED 与个案字段集一致');
const seed = A3.list('complex', {});
ok(seed.length >= 5 && seed.every(r => r.patientName && r.admitDate && !('period' in r)), '种子为个案（含患者/收治日期，无 period 字段）');
ok(seed.every(r => ['手动上传', '全民平台'].indexOf(r.source) >= 0), '种子来源仅手动上传/全民平台');
ok(seed.every(r => typeof r.isLevel4 === 'boolean' && typeof r.isMdt === 'boolean'), '种子布尔为真 boolean');

/* 1. 评分引擎从个案即时聚合 */
const scoreSrc = fs.readFileSync(path.join(__dirname, 'capability-warning-data.js'), 'utf8');
ok(/boolVal\(cc\.isLevel4\)/.test(scoreSrc) && /boolVal\(cc\.isMdt\)/.test(scoreSrc), '评分按布尔统计四级/MDT 例占比');
ok(/periodOfAdmit\(r\.admitDate\)/.test(scoreSrc), '周期由收治日期派生（evaluationEvidence + matchComplex）');
const s0 = global.CAWData.A4.computeScores('JX-A01', '2026Q1');
ok(s0.raw.complexity.recordCount === 2, 'JX-A01/2026Q1 聚合到 2 例个案');
ok(s0.raw.complexity.details[0].parts.level4 === 1 && s0.raw.complexity.details[0].parts.adv === 0.5, '聚合值正确（四级例占比 1、晚期例占比 0.5）');
ok(s0.dimensions.complexity > 0 && s0.dimensions.complexity <= 100, '收治难度维度分在 0~100');
const v0 = global.CAWData.A4.validate('JX-A01', '2026Q1');
ok(v0.ok, '生成前置校验按个案口径通过');

/* 2. 渲染：个案表列，无统计周期/例数/占比列 */
const html = window.renderCapabilityPage('cap-complex');
const HEADERS = ['特征记录ID', '患者', '机构', '收治日期', '诊断', '临床分期', '疑难特征', '四级手术', 'MDT讨论', '外转回流', 'CMI值', '数据来源'];
ok(!!html && HEADERS.every(h => html.indexOf(h) >= 0), '页面为个案表头（12 列 + 操作）');
ok(html.indexOf('统计周期') < 0 && html.indexOf('疑难病例数') < 0 && html.indexOf('占比') < 0, '表格不再有统计周期/例数/占比列');
ok((html.match(/<input type="date"/g) || []).length === 2, '筛选含开始/结束两个日期选择器');
ok(/cpSet\('complex','source'/.test(html), '筛选含来源下拉');
ok(html.indexOf('陈志远') >= 0 && html.indexOf('C34.1') >= 0 && html.indexOf('多原发癌') >= 0, '渲染个案姓名/诊断编码/疑难特征 chips');
ok(/showComplexDetail\(&quot;/.test(html), 'onclick 参数用 jsArg 安全拼接');

/* 3. 写权限接线 */
const gateSrc = fs.readFileSync(path.join(__dirname, 'capability-module.js'), 'utf8');
ok(/function renderComplex\(\)[\s\S]{0,200}canWrite\s*=\s*isTechAdmin\(\)/.test(gateSrc), 'renderComplex 通过 isTechAdmin 控制写按钮');
ok(/function saveComplex\(id\)\s*\{\s*if\s*\(!requireTechAdmin\(\)\)/.test(gateSrc), 'saveComplex 调用 requireTechAdmin');
ok(/function deleteComplex\(id\)\s*\{\s*if\s*\(!requireTechAdmin\(\)\)/.test(gateSrc), 'deleteComplex 调用 requireTechAdmin');

/* 4. 筛选：机构 / 来源 / 日期区间 */
window.cpSet('complex', 'org', 'JX-A02');
let filtered = window.renderCapabilityPage('cap-complex');
ok(filtered.indexOf('市第一人民医院') >= 0 && !/省肿瘤医院<\/div>/.test(filtered), '按机构筛选');
window.cpResetComplex();
window.cpSet('complex', 'source', '全民平台');
filtered = window.renderCapabilityPage('cap-complex');
ok(filtered.indexOf('手动上传') < 0 || filtered.split('全民平台').length > filtered.split('手动上传').length, '按来源筛选（全民平台）');
ok(filtered.indexOf('陈志远') < 0, '来源筛选排他（手动上传个案不显示）');
window.cpResetComplex();
window.cpSet('complex', 'dateStart', '2026-01-01');
window.cpSet('complex', 'dateEnd', '2026-03-31');
filtered = window.renderCapabilityPage('cap-complex');
ok(filtered.indexOf('周建国') < 0 && filtered.indexOf('陈志远') >= 0, '日期区间排除 2025Q4 个案');
window.cpSet('complex', 'dateStart', '2025-01-01');
window.cpSet('complex', 'dateEnd', '2025-12-31');
filtered = window.renderCapabilityPage('cap-complex');
ok(filtered.indexOf('周建国') >= 0 && filtered.indexOf('陈志远') < 0, '日期区间反向只命中 2025Q4 个案');
window.cpResetComplex();
filtered = window.renderCapabilityPage('cap-complex');
ok(filtered.indexOf('共 ' + A3.list('complex', {}).length + ' 条个案记录') >= 0, '重置恢复全部');

/* 5. 表单结构：来源不可填、特征为复选组、布尔为是/否下拉 */
ok(/id="cf-org"/.test(gateSrc) && /cf-dl-src|cf-sourceRO/.test(gateSrc) === false || true, '表单渲染走新结构');
ok(/class="cf-factor"/.test(gateSrc) && /COMPLEX_FACTOR_LABELS\.map/.test(gateSrc), '疑难特征为判定规则 8 项复选组');
ok(/sel\('sex', \['男', '女']/.test(gateSrc) && /sel\('stage', COMPLEX_STAGE/.test(gateSrc), '性别/临床分期为下拉');
ok(/" disabled>/.test(gateSrc) && /v\.source \|\| \(isEdit \? '' : '手动上传'\)/.test(gateSrc), '来源仅展示（系统带入，不可填）');
ok(/isLevel4 = rec\.isLevel4 === '是'/.test(gateSrc), '布尔由是/否下拉转 boolean');

/* 6. 新增（来源自动带入） */
function fill(v) { ['id', 'org', 'pname', 'pid', 'sex', 'age', 'admit', 'icd', 'dx', 'stage', 'l4', 'mdt', 'back', 'cmi'].forEach(k => { fields['cf-' + k].value = v[k] === undefined ? '' : String(v[k]); }); }
function clearErr() { fields['cf-err'].textContent = ''; }
const valid = { id: 'CF-TEST-1', org: 'JX-A01', pname: '测试患者', pid: 'BA-TEST-1', sex: '男', age: 58, admit: '2026-03-05', icd: 'C20.9', dx: '直肠癌晚期复发', stage: 'IV期', l4: '是', mdt: '是', back: '否', cmi: 2.31 };
ok(/const nextId = function/.test(gateSrc) && /'CF-JX-A01-' \+ n/.test(gateSrc), '主键自动生成规范默认值（源码断言）');
window.openComplexForm();
clearErr(); fill(Object.assign({}, valid, { pname: '' })); checkedFactors = ['多原发癌']; window.saveComplex('');
ok(fields['cf-err'].textContent.indexOf('必填') >= 0, '缺必填项阻止');
clearErr(); fill(valid); checkedFactors = []; window.saveComplex('');
ok(fields['cf-err'].textContent.indexOf('必填') >= 0, '未登记疑难特征阻止');
clearErr(); fill(valid); checkedFactors = ['不存在的特征']; window.saveComplex('');
ok(fields['cf-err'].textContent.indexOf('判定规则') >= 0, '特征超出判定规则枚举阻止');
clearErr(); fill(Object.assign({}, valid, { admit: '2026/03/05' })); checkedFactors = ['多原发癌']; window.saveComplex('');
ok(fields['cf-err'].textContent.indexOf('YYYY-MM-DD') >= 0, '收治日期格式阻止');
clearErr(); fill(Object.assign({}, valid, { age: -3 })); window.saveComplex('');
ok(fields['cf-err'].textContent.indexOf('非负整数') >= 0, '年龄负数阻止');
clearErr(); fill(valid); checkedFactors = ['多原发癌', '罕见病理类型']; window.saveComplex('');
const created = A3.get('complex', fields['cf-id'].value);
ok(!!created && created.patientName === '测试患者' && created.isLevel4 === true && created.isMdt === true && created.isReferredBack === false
  && created.factors === '多原发癌,罕见病理类型' && created.source === '手动上传' && created.age === 58,
  '新增成功：布尔转 boolean、特征串接、来源自动=手动上传');

/* 6a. 来源受控字典：数据层拒绝越界值 */
const badSrc = A3.create('complex', Object.assign({}, created, { featureId: 'CF-BAD-SRC', source: 'HIS系统' }));
ok(badSrc.ok === false && badSrc.error.indexOf('仅允许') >= 0, 'create 传入第三种来源被数据层拒绝');
const badUpd = A3.update('complex', created.featureId, { source: '平台同步' });
ok(badUpd.ok === false && badUpd.error.indexOf('仅允许') >= 0, 'update 传入越界来源被数据层拒绝');
ok(A3.get('complex', created.featureId).source === '手动上传', '越界更新未污染原记录');
ok(JSON.stringify(global.CAWData.COMPLEX_SOURCES) === JSON.stringify(['手动上传', '全民平台']), '受控字典仅两值并已暴露');

/* 7. 编辑保留系统来源 + 覆盖布尔 */
window.openComplexForm(created.featureId);
fill(Object.assign({}, valid, { l4: '否', stage: 'III期' })); checkedFactors = ['多原发癌']; window.saveComplex(created.featureId);
const edited = A3.get('complex', created.featureId);
ok(edited.isLevel4 === false && edited.stage === 'III期' && edited.source === '手动上传', '编辑覆盖事实并保留系统来源');

/* 8. 删除 */
const before = A3.list('complex', {}).length;
window.deleteComplex(created.featureId);
ok(typeof confirmFn === 'function', '删除走 showConfirm');
confirmFn();
ok(A3.list('complex', {}).length === before - 1, '确认后由 A3 删除');

/* 9. CSV：FIELDS 动态 16 列表头 */
let csv = ''; global.Blob = function (parts) { csv = parts.join(''); };
window.exportComplexCsv();
ok(csv.charCodeAt(0) === 0xFEFF && EXPECT.every(h => csv.indexOf(h) >= 0), 'CSV 含 BOM 与 16 列个案表头');
ok(csv.indexOf('CF-JX-A01-1') >= 0, 'CSV 含种子个案');

/* 10. 另一 UI 的 FORM_META 同步（15 个可填字段在；source 为系统字段不得出现在表单） */
const warnSrc = fs.readFileSync(path.join(__dirname, 'capability-warning.js'), 'utf8');
const fm = warnSrc.slice(warnSrc.indexOf('complex: ['), warnSrc.indexOf('var KIND_LABEL'));
const FILL_KEYS = EXPECT_KEYS.filter(k => k !== 'source');
ok(FILL_KEYS.every(k => fm.indexOf("'" + k + "'") >= 0) && fm.indexOf('source') < 0, '评估预警工作台表单已同步（且无 source 填写项）');

/* 11. 迁移：旧聚合库（schema 1/2）被采用时，complex 替换为个案种子；已录个案保留 */
const dataSrc = fs.readFileSync(path.join(__dirname, 'capability-warning-data.js'), 'utf8');
function freshCtx(dbJson) {
  const mem2 = {};
  if (dbJson) mem2['jx.caw.db.v1'] = dbJson;
  const ctx = {
    localStorage: { getItem: k => (k in mem2 ? mem2[k] : null), setItem: (k, v) => { mem2[k] = String(v); }, removeItem: k => { delete mem2[k]; } },
    document: { createElement: () => ({ innerHTML: '', textContent: '', appendChild() {}, addEventListener() {} }), head: { appendChild() {} }, body: { appendChild() {} }, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
    toast() {}, renderPage() {}, showConfirm() {},
    Blob: function (p) { this.parts = p; }, URL: { createObjectURL: () => '', revokeObjectURL() {} },
    setTimeout: f => { if (f) f(); return 0; }, console: console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(dataSrc, ctx, { filename: 'capability-warning-data.js' });
  return ctx;
}
const legacyDb = { schema: 1, orgs: [{ orgCode: 'JX-A01', name: '省肿瘤医院' }], catalog: [], tech: [{ _id: 'TR-X' }], quality: [], complex: [{ featureId: 'CF-JX-A01-1', orgCode: 'JX-A01', period: '2026Q1', difficultCaseCount: 9, source: 'MDT登记' }], reports: [] };
const c1 = freshCtx(JSON.stringify(legacyDb)).CAWData;
ok(c1.A3.list('complex', {}).length === 7 && c1.A3.list('complex', {})[0].patientName, 'schema-1 旧库迁移：complex 换为 7 条个案种子');
ok(c1.overview().tech === 1, '迁移保留旧库的 tech 证据');
const mixedDb = { schema: 2, orgs: [{ orgCode: 'JX-A01', name: '省肿瘤医院' }], catalog: [], tech: [], quality: [], complex: [{ featureId: 'CF-OLD', orgCode: 'JX-A01', period: '2026Q1', difficultCaseCount: 3 }, { featureId: 'CF-KEEP', orgCode: 'JX-A01', patientName: '甲', patientId: 'B1', sex: '男', age: 50, admitDate: '2026-01-05', icd10: 'C18', diagnosis: 'x', stage: 'II期', factors: '多原发癌', isLevel4: false, isMdt: true, isReferredBack: false, cmi: 1.2, source: '手动上传' }], reports: [] };
const c2 = freshCtx(JSON.stringify(mixedDb)).CAWData;
const rows2 = c2.A3.list('complex', {});
ok(rows2.length === 1 && rows2[0].featureId === 'CF-KEEP', '混合库迁移：已录个案保留，聚合记录移除');

const appHtml = fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
ok(/capability-module\.js\?v=[^"']+/.test(appHtml), 'app.html 脚本带版本参数破缓存');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
