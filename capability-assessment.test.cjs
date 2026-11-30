'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = __dirname;
const DATA = fs.readFileSync(path.join(ROOT, 'capability-warning-data.js'), 'utf8');
const UI = fs.readFileSync(path.join(ROOT, 'capability-assessment.js'), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));

function fixture(saved) {
  const store = new Map(saved || []), styles = new Map(), calls = [], downloads = [];
  const pc = { innerHTML: '' }, handlers = {};
  function element() { return { id: '', style: {}, setAttribute() {}, getAttribute() { return null; }, remove() {}, focus() {}, click() { downloads.push(this.download); } }; }
  const doc = {
    createElement: element,
    head: { appendChild(el) { styles.set(el.id, el); } }, body: { appendChild() {} },
    getElementById(id) { return id === 'pageContainer' ? pc : styles.get(id) || null; },
    querySelector(sel) { return sel === '#pageContainer .cpa-page' && pc.innerHTML.includes('class="cpa-page"') ? pc : null; },
    querySelectorAll() { return []; }, addEventListener(type, fn) { (handlers[type] ||= []).push(fn); }
  };
  const c = {
    console, document: doc, location: { hash: '' },
    history: { replaceState(a, b, url) { c.location.hash = url; } },
    localStorage: { getItem(k) { return store.has(k) ? store.get(k) : null; }, setItem(k, v) { store.set(k, String(v)); }, removeItem(k) { store.delete(k); } },
    renderPage(...args) { calls.push(args); return 'BASE:' + args[0]; }, navigateTo() {},
    setActiveMenu() {}, updateBreadcrumb() {}, toast() {},
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} }, setTimeout(fn) { fn(); }
  };
  c.window = c;
  vm.createContext(c); vm.runInContext(DATA, c, { filename: 'capability-warning-data.js' });
  const nav = c.navigateTo;
  vm.runInContext(UI, c, { filename: 'capability-assessment.js' });
  return { c, d: c.CAWData, ui: c.CapAssessment, pc, store, styles, calls, downloads, nav };
}
function cloneEvidence(d, orgCode, period) {
  ['tech', 'quality', 'complex'].forEach(kind => {
    const original = d.A3.list(kind, {}).find(r => r.orgCode === 'JX-A01' && (kind === 'complex' ? /^2026-0[123]-/.test(r.admitDate) : r.period === '2026Q1'));
    const r = plain(original); r.orgCode = orgCode;
    if (kind !== 'complex') r.period = period;
    if (kind === 'tech') { delete r._id; r.caseCount = 10000; }
    if (kind === 'quality') r.indicatorId = 'QI-' + orgCode + '-' + period;
    if (kind === 'complex') {
      r.featureId = 'CF-' + orgCode + '-' + period;
      r.patientId = 'BA-TEST-' + orgCode + '-' + period;
      const p = /^(\d{4})Q([1-4])$/.exec(period);
      r.admitDate = p ? p[1] + '-' + String((Number(p[2]) - 1) * 3 + 1).padStart(2, '0') + '-15' : '2026-04-15';
    }
    assert.equal(d.A3.create(kind, r).ok, true);
  });
}

test('最小单页、五项操作、菜单及脚本接入', () => {
  const f = fixture(); f.c.renderPage('cap-assessment');
  f.ui.generateReport('JX-A01', '2026Q1');
  f.ui.state.archiveOpen = true;
  f.c.renderPage('cap-assessment');
  const html = f.pc.innerHTML;
  assert.match(html, /cpa-filter-org/); assert.match(html, /cpa-filter-period/);
  assert.match(html, /当前评估/); assert.match(html, /报告历史/);
  ['generate', 'detail', 'export', 'audit'].forEach(a => assert.ok(html.includes('data-cpa="' + a + '"')));
  assert.doesNotMatch(html, /评估方案|评估任务|整改工单|caw-agentbar|cpa-kpi|role="tablist"/);
  assert.ok(!html.includes('undefined'));
  assert.ok(html.includes('旧口径'), '旧评分报告保留在历史归档并标注旧口径');
  assert.ok(!html.includes('总评分'));
  const app = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  assert.ok(app.includes("{id:'cap-assessment',label:'肿瘤专科综合评估管理'}"));
  assert.equal((app.match(/<script src="capability-assessment\.js/g) || []).length, 1);
  ['cap-catalog', 'cap-records', 'cap-quality', 'cap-complex', 'ca-workbench'].forEach(id => assert.ok(app.includes("id:'" + id + "'")));
});
test('只接管本页，原路由返回值与navigateTo保持不变，样式只注入一次', () => {
  const f = fixture(); assert.equal(f.c.navigateTo, f.nav);
  assert.equal(f.c.renderPage('cap-records', 'extra'), 'BASE:cap-records');
  assert.deepEqual(f.calls[0], ['cap-records', 'extra']);
  f.c.renderPage('cap-assessment'); f.c.renderPage('cap-assessment');
  assert.equal(f.c.location.hash, '#cap-assessment'); assert.equal(f.styles.size, 1);
});
test('评估范围、数据齐备状态、当前评估卡片与历史分组', () => {
  const f = fixture(); f.c.renderPage('cap-assessment');
  assert.match(f.pc.innerHTML, /数据齐备/);
  assert.match(f.pc.innerHTML, /技术开展/);
  assert.match(f.pc.innerHTML, /质量指标/);
  assert.match(f.pc.innerHTML, /疑难病例/);
  f.ui.state.filters = { orgCode: 'JX-A01', period: '2099Q1' }; f.ui.refresh();
  assert.match(f.pc.innerHTML, /缺 \d+ 项/);
  assert.match(f.pc.innerHTML, /查看缺项与维护入口/);
  assert.match(f.pc.innerHTML, /记录为空/);
  assert.match(f.pc.innerHTML, /该机构与周期暂无评估报告/);
  f.ui.state.filters = { orgCode: 'JX-A01', period: '2026Q1' };
  f.ui.generateReport('JX-A01', '2026Q1');
  f.ui.refresh();
  assert.match(f.pc.innerHTML, /当前评估/);
  assert.match(f.pc.innerHTML, /历史归档（旧评分口径/);
  f.ui.setNotice('已导出：x.doc');
  f.ui.refresh();
  assert.match(f.pc.innerHTML, /cpa-ok[^>]*>已导出：x\.doc/);
  f.ui.setNotice('失败示例', true); f.ui.refresh();
  assert.match(f.pc.innerHTML, /cpa-note[^>]*>失败示例/);
  f.ui.state.modal = { type: 'generate', form: { orgCode: 'JX-A01', period: '2026Q1' } };
  f.ui.runGenerateCheck();
  assert.match(f.pc.innerHTML, /前置校验通过/);
  f.ui.state.modal.form.period = '2099Q1'; f.ui.runGenerateCheck();
  assert.match(f.pc.innerHTML, /待补数据清单/);
});
test('列表筛选采用精确机构和周期，不按子串命中', () => {
  const f = fixture(); cloneEvidence(f.d, 'JX-A010', '2026Q1');
  assert.equal(f.d.A4.generate('JX-A010', '2026Q1').ok, true);
  assert.ok(f.ui.listReports({ orgCode: 'JX-A01', period: '2026Q1' }).every(r => r.orgCode === 'JX-A01' && r.period === '2026Q1'));
  assert.equal(f.ui.listReports({ orgCode: 'JX-A01', period: '2026Q' }).length, 0);
});
test('校验、实际计分和快照都精确取数', () => {
  const f = fixture(), before = plain(f.d.A4.computeScores('JX-A01', '2026Q1'));
  cloneEvidence(f.d, 'JX-A010', '2026Q1'); cloneEvidence(f.d, 'JX-A01', '2026Q1-extra');
  const scored = plain(f.d.A4.computeScores('JX-A01', '2026Q1'));
  assert.deepEqual(scored, before);
  const report = f.ui.generateReport('JX-A01', '2026Q1').report;
  ['tech', 'quality', 'complex'].forEach(k => assert.ok(report.snapshot.evidence[k].every(r => r.orgCode === 'JX-A01' && (k === 'complex' ? /^2026-0[123]-/.test(r.admitDate) : r.period === '2026Q1'))));
});
test('空证据不能生成报告或用0分补齐', () => {
  const f = fixture(), n = f.ui.listReports().length;
  const r = f.ui.generateReport('JX-A01', '2099Q1');
  assert.equal(r.ok, false); assert.ok(r.missing.length >= 3); assert.equal(f.ui.listReports().length, n);
  assert.equal(f.ui.generateReport('', '').ok, false);
});
test('读取现有ONC技术目录，不复制持久化目录；停用以当前精确ID为准', () => {
  const f = fixture();
  f.c.techCatalog = [{ techId: 'ONC-TEST-1', name: '当前目录技术', enabled: true, highDifficulty: true, category: '外科手术', code: '32.41' }];
  assert.equal(f.d.A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'ONC-TEST-1', period: '2026Q1', caseCount: 12, complicationCount: 0, source: '测试' }).ok, true);
  const r = f.ui.generateReport('JX-A01', '2026Q1'); assert.equal(r.ok, true);
  assert.ok(r.report.snapshot.baseline.some(t => t.techId === 'ONC-TEST-1'));
  assert.equal(f.d.A2.get('ONC-TEST-1'), null);
  f.c.techCatalog[0].enabled = false;
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  assert.equal(r.report.snapshot.baseline.find(t => t.techId === 'ONC-TEST-1').enabled, true);
  f.c.techCatalog = [{ techId: 'T-001', enabled: false }];
  assert.equal(f.d.A4.validate('JX-A02', '2026Q1').ok, false);
});
test('无效数值、未知指标和未知公式版本被拒绝，真实0值有效', () => {
  const f = fixture(), q = f.d.A3.get('quality', 'QI-JX-A01-1');
  function update(fields) { assert.equal(f.d.A3.update('quality', q.indicatorId, Object.assign({}, q, fields)).ok, true); }
  update({ value: 'not-a-number' }); assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ formulaVersion: 'v999' }); assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ indicatorType: '没有定义的指标' }); assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ value: 0 }); assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, true);
  const c = f.d.A3.get('complex', 'CF-JX-A01-1');
  f.d.A3.update('complex', c.featureId, Object.assign({}, c, { cmi: 'invalid' }));
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
});
test('未列入目录的特殊ID不能借对象原型绕过校验', () => {
  const f = fixture();
  f.d.A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'constructor', period: '2026Q1', caseCount: 2, complicationCount: 0, source: '测试' });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
});
test('达标清单口径：不合成总分不排名，输出达标率、画像与病例结构', () => {
  const f = fixture(), r = f.ui.generateReport('JX-A01', '2026Q1').report;
  assert.equal(r.scheme, 'profile');
  assert.equal(r.totalScore, undefined); assert.equal(r.rank, undefined); assert.equal(r.benchmarkOrg, undefined);
  assert.ok(r.snapshot.profile.methodText.includes('不合成总分'));
  const q = r.snapshot.profile.quality;
  assert.deepEqual(plain(q.items.map(x => x.pass)), [true, true, true]);
  assert.equal(q.complianceRate, 1);
  const st = r.snapshot.profile.structure;
  assert.equal(st.advancedStageRatio, 0.5); assert.equal(st.mdtRate, 1);
  assert.equal(st.level4Ratio, 1); assert.equal(st.referredBackRate, 0.5);
  assert.equal(st.cmiMean, 1.99);
  const tech = r.snapshot.profile.tech;
  assert.equal(tech.baselineCount, 3); assert.equal(tech.coveredCount, 2);
  assert.equal(tech.highDifficultyTotal, 2); assert.equal(tech.highDifficultyCovered, 2);
  assert.equal(r.snapshot.profile.sample.insufficient, true);
  assert.ok(r.snapshot.profile.sample.note.includes('样本量不足'));
  const r2 = f.ui.generateReport('JX-A02', '2026Q1').report;
  assert.deepEqual(plain(r2.snapshot.profile.quality.items.map(x => x.pass)), [false, false, false]);
  assert.equal(r2.complianceRate, 0);
  assert.equal(r2.snapshot.profile.sample.insufficient, true);
});
test('通过归档只改审核信息，归档后不能审核或重新生成', () => {
  const f = fixture(), r = f.ui.generateReport('JX-A01', '2026Q1').report, snapshot = JSON.stringify(r.snapshot);
  const pass = f.ui.reviewReport(r.reportId, { decision: '通过', opinion: '通过' });
  assert.equal(pass.ok, true); assert.equal(pass.report.auditStatus, '已归档');
  assert.equal(JSON.stringify(pass.report.snapshot), snapshot);
  assert.equal(f.ui.reviewReport(r.reportId, { decision: '驳回', opinion: '拒绝', missingList: ['x'] }).ok, false);
  assert.equal(f.ui.generateReport('', '', r.reportId).ok, false);
  f.ui.openDetail(r.reportId);
  assert.doesNotMatch(f.pc.innerHTML.slice(f.pc.innerHTML.indexOf('class="cp-modal-mask')), /data-cpa="audit"|data-cpa="regenerate"/);
});
test('驳回必须有意见和非空待补清单', () => {
  const f = fixture(), id = f.ui.generateReport('JX-A01', '2026Q1').report.reportId;
  assert.equal(f.ui.reviewReport(id, { decision: '驳回', opinion: ' ', missingList: ['补数据'] }).ok, false);
  assert.equal(f.ui.reviewReport(id, { decision: '驳回', opinion: '不完整', missingList: [' ', null] }).ok, false);
  assert.equal(f.d.A4.getReport(id).auditStatus, '待审核');
  const rejected = f.ui.reviewReport(id, { decision: '驳回', opinion: '不完整', missingList: [' 补并发症类型 '] });
  assert.equal(rejected.report.auditStatus, '已驳回'); assert.deepEqual(plain(rejected.report.missingList), ['补并发症类型']);
});
test('驳回补正后生成新报告、新快照，锁定原机构周期并保留旧版本', () => {
  const f = fixture(), r = f.ui.generateReport('JX-A02', '2026Q1').report;
  f.ui.reviewReport(r.reportId, { decision: '驳回', opinion: '补开展记录', missingList: ['补开展例数'] });
  const old = plain(f.d.A4.getReport(r.reportId));
  const t = f.d.A3.get('tech', 'TR-JX-A02-1'); f.d.A3.update('tech', t._id, Object.assign({}, t, { caseCount: 154 }));
  const regenerated = f.ui.generateReport('JX-A03', '2025Q3', r.reportId);
  assert.equal(regenerated.ok, true); const nr = regenerated.report;
  assert.equal(nr.orgCode, r.orgCode); assert.equal(nr.period, r.period); assert.equal(nr.basedOn, r.reportId);
  assert.notEqual(nr.reportId, r.reportId); assert.notEqual(nr.version, r.version); assert.equal(nr.auditStatus, '待审核');
  assert.equal(nr.scheme, 'profile');
  assert.equal(nr.snapshot.profile.sample.caseTotal, 172);
  assert.equal(nr.complianceRate, 0);
  assert.notDeepEqual(plain(nr.snapshot.evidence), old.snapshot.evidence);
  assert.deepEqual(plain(f.d.A4.getReport(r.reportId)), old);
  assert.equal(f.ui.reviewReport(nr.reportId, { decision: '通过' }).report.auditStatus, '已归档');
});
test('方案A导出按冻结字段输出，旧评分报告导出保持不变，三种状态均可导出', () => {
  const f = fixture(), r = f.ui.generateReport('JX-A01', '2026Q1').report;
  f.d.FIELDS.complex.push(['fakeCol', '假字段']);
  f.ui.openDetail(r.reportId);
  assert.ok(!f.pc.innerHTML.includes('假字段'));
  const doc = f.d.A4.exportDoc(r.reportId);
  assert.ok(doc.html.includes('质量达标清单') && doc.html.includes('病例结构') && doc.html.includes('监测项'));
  assert.ok(doc.filename.startsWith('肿瘤专科综合评估报告_'));
  assert.ok(!doc.html.includes('假字段'));
  assert.equal(f.ui.downloadReport(r.reportId).ok, true);
  const legacy = f.d.A4.generate('JX-A01', '2026Q1');
  assert.ok(legacy.ok && legacy.report.totalScore != null);
  assert.ok(f.d.A4.exportDoc(legacy.report.reportId).html.includes('专科能力综合评分与对标报告'));
  f.ui.reviewReport(r.reportId, { decision: '驳回', opinion: '补数据', missingList: ['补数据'] });
  assert.equal(f.ui.downloadReport(r.reportId).ok, true);
  const archived = f.d.A4.listReports({ auditStatus: '已归档' })[0];
  assert.equal(f.ui.downloadReport(archived.reportId).ok, true); assert.equal(f.downloads.length, 3);
  assert.ok(f.downloads.every(name => name.endsWith('.doc')));
});
test('证据作为文本呈现，不能伪造内部HTML单元格；历史版本仍能打开', () => {
  const f = fixture(), t = f.d.A3.get('tech', 'TR-JX-A01-1');
  f.d.A3.update('tech', t._id, Object.assign({}, t, { source: { html: '<img src=x onerror="alert(1)">' }, complicationTypes: '<script>alert(1)</script>' }));
  const r = f.ui.generateReport('JX-A01', '2026Q1').report; f.ui.openDetail(r.reportId);
  assert.ok(f.pc.innerHTML.includes('证据快照')); assert.ok(f.pc.innerHTML.includes('历史版本'));
  assert.ok(f.pc.innerHTML.includes('data-cpa="detail"'));
  assert.doesNotMatch(f.pc.innerHTML, /<img src=x|<script>alert/);
  assert.ok(f.pc.innerHTML.includes('&lt;script&gt;'));
});
test('刷新后报告及审核意见仍在同一现有存储中', () => {
  const f = fixture(), r = f.ui.generateReport('JX-A01', '2026Q1').report;
  f.ui.reviewReport(r.reportId, { decision: '驳回', opinion: '保留意见', missingList: ['补数据'] });
  const reload = fixture(f.store.entries()), old = reload.d.A4.getReport(r.reportId);
  assert.equal(old.auditStatus, '已驳回'); assert.equal(old.auditOpinion, '保留意见');
  assert.deepEqual(plain(old.snapshot), plain(r.snapshot));
  assert.deepEqual([...reload.store.keys()], ['jx.caw.db.v1']);
});
test('旧schema升级不覆盖报告；旧汇总按装载迁移为个案，旧报告快照仍按原字段展示导出', () => {
  const f = fixture(), saved = plain(JSON.parse(f.store.get('jx.caw.db.v1')));
  saved.schema = 1;
  saved.complex = ['JX-A01', 'JX-A02'].map(orgCode => ({ featureId: 'CF-LEGACY-' + orgCode, orgCode, period: '2026Q1', criteriaVersion: '历史口径v1', difficultCaseCount: 120, advancedStageRatio: 0.6, mdtRate: 0.8, level4Ratio: 0.5, rareCancerCount: 2, referredBackRate: 0.2, cmiMean: 1.5, source: '旧汇总来源' }));
  saved.reports.forEach(r => {
    r.snapshot.evidence.complex = saved.complex.filter(c => c.orgCode === r.orgCode);
    r.snapshot.evidence.quality.forEach(q => { q.sourceSystem = '旧来源系统'; });
    delete r.snapshot.fields;
  });
  const expected = plain(saved.reports), raw = JSON.stringify(saved);
  const loaded = fixture([['jx.caw.db.v1', raw]]);
  assert.equal(JSON.parse(loaded.store.get('jx.caw.db.v1')).schema, 2);
  assert.deepEqual(plain(loaded.d.A4.listReports({})).sort((a,b) => a.reportId.localeCompare(b.reportId)), expected.slice().sort((a,b) => a.reportId.localeCompare(b.reportId)));
  const listed = loaded.d.A3.list('complex', {});
  assert.equal(listed.length, 7);
  assert.ok(listed.every(r => r.admitDate), '装载迁移后疑难记录均为个案结构');
  loaded.ui.openDetail(expected[0].reportId);
  assert.match(loaded.pc.innerHTML, /疑难判定标准版本|疑难病例数|数据来源系统/);
  assert.doesNotMatch(loaded.pc.innerHTML, /<th[^>]*>患者姓名<\/th>/);
  const doc = loaded.d.A4.exportDoc(expected[0].reportId);
  assert.ok(doc.html.includes('旧来源系统') && doc.html.includes('旧汇总来源'));
  const profileReport = loaded.ui.generateReport('JX-A01', '2026Q1');
  assert.equal(profileReport.ok, true);
  const pr = profileReport.report.snapshot.profile;
  assert.equal(profileReport.report.scheme, 'profile');
  assert.equal(pr.structure.legacySummary, false);
  assert.equal(pr.quality.complianceRate, 1);
  assert.equal(pr.sample.complexCases, 2);
  const patient = plain(f.d.A3.get('complex', 'CF-JX-A01-1'));
  patient.featureId = 'CF-NEW-CASE'; patient.patientId = 'BA-NEW-CASE';
  assert.equal(loaded.d.A3.create('complex', patient).ok, true);
  const current = loaded.ui.generateReport('JX-A01', '2026Q1').report;
  assert.equal(current.snapshot.profile.sample.complexCases, 3);
  assert.equal(current.snapshot.profile.structure.legacySummary, false);
  assert.equal(current.snapshot.evidence.complex.length, 3);
  assert.ok(current.snapshot.evidence.complex.some(r => r.featureId === 'CF-NEW-CASE'));
  assert.equal(JSON.parse(loaded.store.get('jx.caw.db.v1')).complex.length, 8, '迁移种子与新增个案均在库');
});
test('未知版本和损坏数据不重播种、不覆盖原存储', () => {
  const valid = fixture(); const object = JSON.parse(valid.store.get('jx.caw.db.v1')); object.schema = 99;
  for (const raw of [JSON.stringify(object), '{broken-json', '', 'null', 'false', '0', '[]']) {
    const f = fixture([['jx.caw.db.v1', raw]]); f.c.renderPage('cap-assessment');
    assert.equal(f.store.get('jx.caw.db.v1'), raw);
    assert.match(f.pc.innerHTML, /原数据未改动/);
    assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  }
});
test('保存失败不能假生成或假审核成功，原报告状态保留', () => {
  const f = fixture();
  const pending = f.ui.generateReport('JX-A01', '2026Q1').report;
  const saved = f.store.get('jx.caw.db.v1'), n = f.ui.listReports().length;
  const original = f.c.localStorage.setItem;
  f.c.localStorage.setItem = () => { throw new Error('模拟存储写入失败'); };
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  assert.equal(f.ui.listReports().length, n);
  assert.equal(f.ui.reviewReport(pending.reportId, { decision: '通过' }).ok, false);
  assert.equal(f.d.A4.getReport(pending.reportId).auditStatus, '待审核');
  assert.equal(f.store.get('jx.caw.db.v1'), saved);
  f.c.localStorage.setItem = original;
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, true);
});
test('负例数和负指标值不能进入评分', () => {
  const f = fixture(), q = f.d.A3.get('quality', 'QI-JX-A01-1');
  f.d.A3.update('quality', q.indicatorId, Object.assign({}, q, { value: -1 }));
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  f.d.A3.update('quality', q.indicatorId, q);
  const t = f.d.A3.get('tech', 'TR-JX-A01-1');
  f.d.A3.update('tech', t._id, Object.assign({}, t, { complicationCount: -1 }));
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
});
