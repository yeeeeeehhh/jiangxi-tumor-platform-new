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

function fixture(saved, scope) {
  const store = new Map(saved || []), styles = new Map(), calls = [], downloads = [], toasts = [], handlers = {};
  const session = new Map(scope || []), pc = { innerHTML: '' }, navTargets = [];
  function element() {
    return {
      id: '', style: {}, textContent: '', setAttribute() {}, getAttribute() { return null; },
      remove() {}, focus() {}, click() { downloads.push(this.download); },
      querySelector() { return null; }, querySelectorAll() { return []; }
    };
  }
  const doc = {
    createElement: element,
    head: { appendChild(el) { styles.set(el.id, el); } },
    body: { appendChild() {} },
    getElementById(id) { return id === 'pageContainer' ? pc : styles.get(id) || null; },
    querySelector(sel) { return sel === '#pageContainer .cpa-page' && pc.innerHTML.includes('class="cpa-page"') ? pc : null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (handlers[type] || (handlers[type] = [])).push(fn); }
  };
  const c = {
    console, document: doc, location: { hash: '' },
    history: { replaceState(a, b, url) { c.location.hash = url; } },
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    },
    sessionStorage: {
      getItem(k) { return session.has(k) ? session.get(k) : null; },
      setItem(k, v) { session.set(k, String(v)); },
      removeItem(k) { session.delete(k); }
    },
    renderPage(...args) { calls.push(args); return 'BASE:' + args[0]; },
    navigateTo(target) { navTargets.push(target); },
    setActiveMenu() {}, updateBreadcrumb() {},
    toast(message, kind) { toasts.push([message, kind || 'success']); },
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
    setTimeout(fn) { fn(); }
  };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(DATA, c, { filename: 'capability-warning-data.js' });
  const nav = c.navigateTo;
  vm.runInContext(UI, c, { filename: 'capability-assessment.js' });
  return { c, d: c.CAWData, ui: c.CapAssessment, pc, store, session, styles, calls, downloads, toasts, nav, navTargets, handlers };
}

function cloneEvidence(d, orgCode, period) {
  ['tech', 'quality', 'complex'].forEach(kind => {
    const original = d.A3.list(kind, {}).find(r => r.orgCode === 'JX-A01' && (kind === 'complex' ? /^2026-0[123]-/.test(r.admitDate) : r.period === '2026Q1'));
    const r = plain(original);
    r.orgCode = orgCode;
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
function topHtml(f) {
  const html = f.pc.innerHTML;
  return html.split('aria-labelledby="cpa-ledger-title"')[0];
}
function clickAction(f, action, attrs) {
  const fake = {
    getAttribute(k) {
      if (k === 'data-cpa') return action;
      return attrs && attrs[k] != null ? attrs[k] : null;
    }
  };
  (f.handlers.click || []).forEach(fn => fn({
    target: { closest() { return fake; } },
    preventDefault() {}
  }));
}

test('页面接入、单页结构与无未定义', () => {
  const f = fixture();
  f.c.renderPage('cap-assessment');
  const html = f.pc.innerHTML;
  assert.match(html, /class="cpa-page"/);
  assert.match(html, /id="cpa-filter-org"/);
  assert.match(html, /id="cpa-filter-period"/);
  assert.doesNotMatch(html, /id="cpa-filter-status"/);
  assert.match(html, /filter-toolbar/);
  assert.match(html, /共 2 条记录/);
  assert.match(html, /class="cp-table cpa-table"/);
  assert.match(html, /class="panel"/);
  assert.doesNotMatch(html, /class="cpa-kpis"/);
  assert.equal((html.match(/<tr data-cpa-report=/g) || []).length, 2, '每条报告一行');
  assert.ok(!html.includes('undefined'));
  assert.doesNotMatch(html, /role="tablist"|评估方案|评估任务|整改工单/);
  assert.doesNotMatch(html, /审核状态|data-cpa="audit"|待审核|已归档|已驳回/);
  const app = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  assert.ok(app.includes("{id:'cap-assessment',label:'肿瘤专科综合评估管理'}"));
  assert.equal((app.match(/<script src="capability-assessment\.js/g) || []).length, 1);
  ['cap-catalog', 'cap-records', 'cap-quality', 'cap-complex', 'ca-workbench'].forEach(id => assert.ok(app.includes("id:'" + id + "'")));
});

test('只接管本页，原路由返回值与 navigateTo 保持不变，样式只注入一次', () => {
  const f = fixture();
  assert.equal(f.c.navigateTo, f.nav);
  assert.equal(f.c.renderPage('cap-records', 'extra'), 'BASE:cap-records');
  assert.deepEqual(f.calls[0], ['cap-records', 'extra']);
  f.c.renderPage('cap-assessment');
  f.c.renderPage('cap-assessment');
  assert.equal(f.c.location.hash, '#cap-assessment');
  assert.equal(f.styles.size, 1);
});

test('标准报告列表：一行一条报告，操作列进入现有详情', () => {
  const f = fixture();
  f.c.renderPage('cap-assessment');
  assert.equal(f.ui.state.filters.orgCode, '');
  assert.equal(f.ui.state.filters.period, '');
  const top = topHtml(f), html = f.pc.innerHTML;
  assert.match(top, /共 2 条记录/);
  assert.match(top, /87\.1/);
  assert.match(top, /70\.8/);
  assert.match(top, /机构名称/);
  assert.match(top, /统计周期/);
  assert.match(top, /总评分/);
  assert.match(top, /同周期排名/);
  assert.match(top, /生成时间/);
  assert.doesNotMatch(top, /审核状态|data-cpa="audit"/);
  assert.equal((top.match(/data-cpa="detail"/g) || []).length, 2, '每条记录操作列提供详情入口');
  assert.match(top, /data-cpa="export"/);
  assert.match(top, /data-cpa="export-pdf"/);
  assert.ok(!top.includes('<svg class="cpa-radar"'), '列表不堆叠图表，详情再展示');
  assert.ok(!top.includes('undefined'));

  f.ui.state.filters.orgCode = 'JX-A02';
  f.ui.refresh();
  const top2 = topHtml(f);
  assert.match(top2, /70\.8/);
  assert.doesNotMatch(top2, /待审核|审核状态|data-cpa="audit"/);
  assert.equal((top2.match(/<tr data-cpa-report=/g) || []).length, 1, '筛选机构后只保留该机构');
});

test('生成综合评分与对标报告：总分、排名与标杆', () => {
  const f = fixture();
  const res = f.ui.generateReport('JX-A03', '2026Q1');
  assert.equal(res.ok, true);
  const r = res.report;
  assert.equal(r.orgCode, 'JX-A03');
  assert.equal(r.period, '2026Q1');
  assert.equal(r.scheme, undefined);
  assert.equal(r.totalScore, 50);
  assert.equal(r.rank, 3);
  assert.equal(r.rankTotal, 3);
  assert.equal(r.benchmarkOrg, 'JX-A01');
  assert.equal(r.benchmarkScore, 87.1);
  assert.equal(r.version, 'v1');
  assert.ok(r.dimensions && isFinite(r.dimensions.tech) && isFinite(r.dimensions.quality) && isFinite(r.dimensions.complexity));
  assert.equal(r.snapshot.weights.tech + r.snapshot.weights.quality + r.snapshot.weights.complexity, 1);
  assert.ok(r.snapshot.peers.length === 3);
  ['tech', 'quality', 'complex'].forEach(k => {
    assert.ok(r.snapshot.evidence[k].length > 0);
    assert.ok(r.snapshot.evidence[k].every(x => x.orgCode === 'JX-A03'));
  });
  f.ui.state.filters.orgCode = 'JX-A03';
  f.ui.refresh();
  const top = topHtml(f);
  assert.match(top, /50\.0/);
  assert.match(top, /3 \/ 3/);
  assert.match(top, /详情/);
  assert.doesNotMatch(top, /审核状态|data-cpa="audit"|待审核/);
});

test('空证据不能生成报告，生成弹窗不展示额外校验面板', () => {
  const f = fixture();
  const before = f.ui.listReports().length;
  const bad = f.ui.generateReport('JX-A01', '2099Q1');
  assert.equal(bad.ok, false);
  assert.ok(bad.missing.length >= 3);
  assert.equal(f.ui.listReports().length, before);
  assert.equal(f.ui.generateReport('', '').ok, false);
  const chk = f.ui.checkFor('JX-A01', '2099Q1');
  assert.equal(chk.ok, false);
  assert.ok(chk.stats && chk.stats.techRows === 0);
  const okChk = f.ui.checkFor('JX-A01', '2026Q1');
  assert.equal(okChk.ok, true);
  assert.ok(okChk.stats.techRows > 0);

  f.ui.state.modal = { type: 'generate', form: { orgCode: 'JX-A01', period: '2099Q1' } };
  f.ui.refresh();
  assert.match(f.pc.innerHTML, /id="cpa-gen-org"/);
  assert.doesNotMatch(f.pc.innerHTML, /前置校验|cpa-gen-check/);
});

test('报告查询仅按机构、评估周期筛选', () => {
  const f = fixture();
  cloneEvidence(f.d, 'JX-A010', '2026Q1');
  assert.equal(f.d.A4.generate('JX-A010', '2026Q1').ok, true);
  assert.ok(f.ui.listReports({ orgCode: 'JX-A01', period: '2026Q1' }).every(r => r.orgCode === 'JX-A01' && r.period === '2026Q1'));
  assert.equal(f.ui.listReports({ orgCode: 'JX-A01', period: '2026Q' }).length, 0);
  f.ui.state.filters = { orgCode: 'JX-A02', period: '2026Q1' };
  f.ui.refresh();
  const rows = f.pc.innerHTML.split('data-cpa-report=').slice(1);
  assert.equal(rows.length, 1);
  assert.match(rows[0], /JX-A02/);
  f.ui.state.filters.period = '2025Q3';
  f.ui.refresh();
  assert.match(f.pc.innerHTML, /暂无符合条件的评估报告/);
});

test('默认与存储的评估范围、筛选保存与恢复', () => {
  const saved = [['jx.cap.assessment.scope.v1', JSON.stringify({ orgCode: 'JX-A02', period: '2026Q1' })]];
  const f = fixture(null, saved);
  f.c.renderPage('cap-assessment');
  assert.deepEqual(plain(f.ui.state.filters), { orgCode: 'JX-A02', period: '2026Q1' });
  const el = {
    getAttribute(k) { if (k === 'data-cpa-range') return ''; if (k === 'name') return 'orgCode'; return null; },
    name: 'orgCode', value: 'JX-A03'
  };
  (f.handlers.change || []).forEach(fn => fn({ target: el }));
  assert.equal(f.ui.state.filters.orgCode, 'JX-A03');
  assert.equal(JSON.parse(f.session.get('jx.cap.assessment.scope.v1')).orgCode, 'JX-A03');
});

test('详情查看精简版：维度得分与一个对比图表', () => {
  const f = fixture();
  const r = f.ui.generateReport('JX-A01', '2026Q1').report;
  f.ui.openDetail(r.reportId);
  const html = f.pc.innerHTML;
  ['报告信息', '各维度得分', '对比图表', '技术能力', '医疗质量', '收治难度', '总评分', '同周期排名', '对标标杆机构']
    .forEach(title => assert.ok(html.includes(title), title));
  assert.match(html, /<svg class="cpa-compare-chart"/);
  assert.doesNotMatch(html, /<svg class="cpa-radar"|cpa-rank-item|cpa-dims|评分构成|医疗质量指标评分明细|收治难度构成|同周期机构对标明细|证据快照|历史版本|cpa-fold/);
  assert.match(html, /省肿瘤医院/);
  assert.ok(html.includes('class="cp-modal-mask cpa-mask"'));
  assert.doesNotMatch(html, /审核信息|审核状态|审核意见|data-cpa="audit"|待审核|已归档|已驳回/);
  assert.ok(!html.includes('undefined'));
});

test('仅展示综合评分报告，忽略历史达标清单报告', () => {
  const f = fixture();
  const prof = f.d.A4.generateProfile('JX-A01', '2026Q1');
  assert.equal(prof.ok, true);
  const id = prof.report.reportId;
  f.ui.state.filters.orgCode = 'JX-A01';
  f.ui.state.filters.period = '2026Q1';
  f.ui.refresh();
  const top = topHtml(f);
  assert.doesNotMatch(top, /达标清单·旧版/);
  assert.match(top, /详情/);
  assert.ok(!f.ui.listReports({ orgCode: 'JX-A01', period: '2026Q1' }).some(r => r.scheme === 'profile'));
  assert.ok(f.d.A4.getReport(id));
});

test('重复生成产生新版本与新快照，旧报告保留', () => {
  const f = fixture();
  const r = f.ui.generateReport('JX-A02', '2026Q1').report;
  const old = plain(f.d.A4.getReport(r.reportId));

  const t = f.d.A3.get('tech', 'TR-JX-A02-1');
  assert.equal(f.d.A3.update('tech', t._id, Object.assign({}, t, { caseCount: 154 })).ok, true);
  const res = f.ui.generateReport('JX-A02', '2026Q1');
  assert.equal(res.ok, true);
  const nr = res.report;
  assert.equal(nr.orgCode, 'JX-A02');
  assert.equal(nr.period, '2026Q1');
  assert.notEqual(nr.reportId, r.reportId);
  assert.notEqual(nr.version, r.version);
  assert.equal(nr.version, 'v3');
  assert.equal(nr.scheme, undefined);
  assert.ok(isFinite(nr.totalScore));
  assert.notDeepEqual(plain(nr.snapshot.evidence), plain(old.snapshot.evidence));
  assert.notEqual(nr.snapshot.raw.tech.caseTotal, old.snapshot.raw.tech.caseTotal);
  assert.deepEqual(plain(f.d.A4.getReport(r.reportId)), old);

  f.ui.state.filters = { orgCode: 'JX-A02', period: '2026Q1' };
  f.ui.refresh();
  const top = topHtml(f);
  assert.doesNotMatch(top, /重新生成|cpa-latest|审核状态|data-cpa="audit"/);
  assert.equal((top.match(/<tr data-cpa-report=/g) || []).length, 3, '同机构同周期多条报告均展示');

  f.ui.openDetail(nr.reportId);
  const html = f.pc.innerHTML;
  assert.doesNotMatch(html, /历史版本（同机构同周期）|cpa-fold|审核信息|审核状态/);
});

test('导出 Word：综合评分口径、文件名与无审核内容', () => {
  const f = fixture();
  const r = f.ui.generateReport('JX-A01', '2026Q1').report;
  f.d.FIELDS.complex.push(['fakeCol', '假字段']);
  const res = f.ui.downloadReport(r.reportId);
  assert.equal(res.ok, true);
  assert.equal(res.filename, '专科能力综合评分与对标报告_JX-A01_2026Q1_' + r.version + '.doc');
  assert.equal(f.downloads[0], res.filename);
  assert.ok(res.html.includes('专科能力综合评分与对标报告'));
  ['一、报告基本信息', '二、评分口径', '三、同周期机构对标', '四、证据快照'].forEach(t => assert.ok(res.html.includes(t), t));
  assert.ok(!res.html.includes('审核状态') && !res.html.includes('审核结论') && !res.html.includes('审核意见') && !res.html.includes('审核时间'));
  assert.ok(res.html.includes('总评分') && res.html.includes('排名'));
  assert.ok(res.html.includes('证据快照') && res.html.includes('评分口径') && res.html.includes('同周期机构对标（'));
  assert.ok(!res.html.includes('假字段'));

  assert.equal(f.ui.downloadReport(r.reportId).ok, true);
  assert.equal(f.downloads.length, 2);
  assert.ok(f.downloads.every(name => name.startsWith('专科能力综合评分与对标报告_') && name.endsWith('.doc')));
  assert.equal(f.ui.downloadReport('RPT-NOT-EXIST').ok, false);
  assert.equal(f.downloads.length, 2);
});

test('导出 PDF：打开打印预览并调用打印', () => {
  const f = fixture();
  const r = f.ui.generateReport('JX-A03', '2026Q1').report;
  let written = '', printed = 0, opened = [];
  const win = { document: { write(h) { written += h; }, close() {} }, focus() {}, print() { printed += 1; } };
  f.c.window.open = function (url, target) { opened.push([url, target]); return win; };
  const res = f.ui.downloadPdf(r.reportId);
  assert.equal(res.ok, true);
  assert.deepEqual(opened, [['', '_blank']]);
  assert.equal(printed, 1);
  assert.equal(written, res.html);
  assert.ok(written.includes('专科能力综合评分与对标报告'));
  assert.ok(!written.includes('审核状态') && !written.includes('审核结论') && !written.includes('审核意见'));
  assert.ok(written.includes('@page{size:A4'));
  assert.ok(written.includes('<style>') && written.indexOf('<style>') < written.indexOf('</head>'));
  assert.ok(res.filename.endsWith('.pdf'));
  assert.ok(res.filename.includes('JX-A03_2026Q1_' + r.version + '.pdf'));

  f.c.window.open = () => null;
  const blocked = f.ui.downloadPdf(r.reportId);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /拦截/);
  assert.equal(f.ui.downloadPdf('RPT-NOT-EXIST').ok, false);
});

test('生成缺项可跳转证据页面，返回后恢复生成弹窗', () => {
  const f = fixture();
  f.c.renderPage('cap-assessment');
  f.ui.openGenerate();
  assert.equal(f.ui.state.modal.type, 'generate');
  clickAction(f, 'evidence', { 'data-kind': 'tech' });
  assert.equal(f.ui.state.modal, null);
  assert.deepEqual(plain(f.ui.state.resumeForm), { orgCode: 'JX-A01', period: '2026Q1' });
  assert.deepEqual(f.navTargets, ['cap-records']);
  assert.equal(f.c.location.hash, '#cap-records');
  f.pc.innerHTML = '<div></div>';
  f.c.renderPage('cap-assessment');
  assert.equal(f.ui.state.modal.type, 'generate');
  assert.deepEqual(plain(f.ui.state.modal.form), { orgCode: 'JX-A01', period: '2026Q1' });
  assert.match(f.pc.innerHTML, /生成评估报告/);
  assert.match(f.pc.innerHTML, /id="cpa-gen-org"/);
  assert.doesNotMatch(f.pc.innerHTML, /前置校验|cpa-gen-check/);
});

test('证据作为文本呈现，不能注入内部 HTML', () => {
  const f = fixture();
  const t = f.d.A3.get('tech', 'TR-JX-A01-1');
  assert.equal(f.d.A3.update('tech', t._id, Object.assign({}, t, {
    source: { html: '<img src=x onerror="alert(1)">' },
    complicationTypes: '<script>alert(1)</script>'
  })).ok, true);
  const r = f.ui.generateReport('JX-A01', '2026Q1').report;
  f.ui.openDetail(r.reportId);
  const html = f.pc.innerHTML;
  assert.doesNotMatch(html, /<img src=x|<script>alert/);
});

test('刷新后报告与快照仍在既有存储中', () => {
  const f = fixture();
  const r = f.ui.generateReport('JX-A03', '2026Q1').report;
  const reload = fixture([...f.store.entries()]);
  const old = reload.d.A4.getReport(r.reportId);
  assert.equal(old.totalScore, r.totalScore);
  assert.equal(old.rank, r.rank);
  assert.equal(old.benchmarkOrg, r.benchmarkOrg);
  assert.deepEqual(plain(old.snapshot), plain(r.snapshot));
  assert.deepEqual([...reload.store.keys()], ['jx.caw.db.v1']);
  reload.ui.state.filters = { orgCode: 'JX-A03', period: '2026Q1' };
  reload.ui.refresh();
  assert.match(topHtml(reload), /50\.0/);
  assert.doesNotMatch(topHtml(reload), /审核状态|data-cpa="audit"|待审核|已归档|已驳回|重新生成/);
});

test('旧 schema 升级不覆盖报告，旧汇总迁移为个案并可继续评分', () => {
  const f = fixture();
  const saved = plain(JSON.parse(f.store.get('jx.caw.db.v1')));
  saved.schema = 1;
  saved.complex = ['JX-A01', 'JX-A02'].map(orgCode => ({
    featureId: 'CF-LEGACY-' + orgCode, orgCode, period: '2026Q1', criteriaVersion: '历史口径v1',
    difficultCaseCount: 120, advancedStageRatio: 0.6, mdtRate: 0.8, level4Ratio: 0.5,
    rareCancerCount: 2, referredBackRate: 0.2, cmiMean: 1.5, source: '旧汇总来源'
  }));
  saved.reports.forEach(r => {
    r.snapshot.evidence.complex = saved.complex.filter(c => c.orgCode === r.orgCode);
    r.snapshot.evidence.quality.forEach(q => { q.sourceSystem = '旧来源系统'; });
    delete r.snapshot.fields;
  });
  const expected = plain(saved.reports), raw = JSON.stringify(saved);
  const loaded = fixture([['jx.caw.db.v1', raw]]);
  assert.equal(JSON.parse(loaded.store.get('jx.caw.db.v1')).schema, 2);
  const got = plain(loaded.d.A4.listReports({})).sort((a, b) => a.reportId.localeCompare(b.reportId));
  const want = expected.slice().sort((a, b) => a.reportId.localeCompare(b.reportId));
  assert.deepEqual(got, want);

  const listed = loaded.d.A3.list('complex', {});
  assert.ok(listed.length >= 2);
  assert.ok(listed.every(r => r.admitDate));
  loaded.ui.openDetail(expected[0].reportId);
  const html = loaded.pc.innerHTML;
  assert.match(html, /对比图表/);
  assert.doesNotMatch(html, /审核信息|审核状态|审核意见/);
  assert.doesNotMatch(html, /<th[^>]*>患者姓名<\/th>/);
  const doc = loaded.d.A4.exportDoc(expected[0].reportId);
  assert.equal(doc.ok, true);
  assert.ok(doc.html.includes('专科能力综合评分与对标报告'));
  assert.ok(doc.html.includes('旧来源系统') && doc.html.includes('旧汇总来源'));

  const next = loaded.ui.generateReport('JX-A01', '2026Q1');
  assert.equal(next.ok, true);
  const evidence = next.report.snapshot.evidence.complex;
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every(r => r.orgCode === 'JX-A01' && r.admitDate));
  const newCase = plain(f.d.A3.get('complex', 'CF-JX-A01-1'));
  newCase.featureId = 'CF-NEW-CASE';
  newCase.patientId = 'BA-NEW-CASE';
  assert.equal(loaded.d.A3.create('complex', newCase).ok, true);
  const before = JSON.parse(loaded.store.get('jx.caw.db.v1')).complex.length;
  const current = loaded.ui.generateReport('JX-A01', '2026Q1').report;
  assert.ok(current.snapshot.evidence.complex.some(r => r.featureId === 'CF-NEW-CASE'));
  assert.equal(JSON.parse(loaded.store.get('jx.caw.db.v1')).complex.length, before);
  assert.ok(before >= evidence.length + 1);
});

test('未知版本与损坏数据不重播种、不覆盖原存储', () => {
  const valid = fixture();
  const object = JSON.parse(valid.store.get('jx.caw.db.v1'));
  object.schema = 99;
  for (const raw of [JSON.stringify(object), '{broken-json', '', 'null', 'false', '0', '[]']) {
    const f = fixture([['jx.caw.db.v1', raw]]);
    f.c.renderPage('cap-assessment');
    assert.equal(f.store.get('jx.caw.db.v1'), raw);
    assert.match(f.pc.innerHTML, /原数据未改动/);
    assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  }
});

test('保存失败不能假生成成功，原报告状态保留', () => {
  const f = fixture();
  const pending = f.ui.generateReport('JX-A01', '2026Q1').report;
  const saved = f.store.get('jx.caw.db.v1'), n = f.ui.listReports().length;
  const original = f.c.localStorage.setItem;
  f.c.localStorage.setItem = () => { throw new Error('模拟存储写入失败'); };
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  assert.equal(f.ui.listReports().length, n);
  assert.equal(f.d.A4.getReport(pending.reportId).totalScore, pending.totalScore);
  assert.equal(f.store.get('jx.caw.db.v1'), saved);
  f.c.localStorage.setItem = original;
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, true);
});

test('无效数值、未知指标、未知公式与负数不能进入评分', () => {
  const f = fixture();
  const q = f.d.A3.get('quality', 'QI-JX-A01-1');
  function update(fields) {
    assert.equal(f.d.A3.update('quality', q.indicatorId, Object.assign({}, q, fields)).ok, true);
  }
  update({ value: 'not-a-number' });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ formulaVersion: 'v999' });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ indicatorType: '没有定义的指标' });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ value: 0 });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, true);
  update({ value: -1 });
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  update({ value: q.value });

  const c = f.d.A3.get('complex', 'CF-JX-A01-1');
  f.d.A3.update('complex', c.featureId, Object.assign({}, c, { cmi: 'invalid' }));
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  f.d.A3.update('complex', c.featureId, c);

  const t = f.d.A3.get('tech', 'TR-JX-A01-1');
  f.d.A3.update('tech', t._id, Object.assign({}, t, { complicationCount: -1 }));
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
  f.d.A3.update('tech', t._id, t);
  assert.equal(f.d.A3.create('tech', {
    orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'constructor', period: '2026Q1',
    caseCount: 2, complicationCount: 0, source: '测试'
  }).ok, true);
  assert.equal(f.d.A4.validate('JX-A01', '2026Q1').ok, false);
});

test('读取现有 ONC 技术目录，不复制持久化目录；停用以当前精确 ID 为准', () => {
  const f = fixture();
  f.c.techCatalog = [{ techId: 'ONC-TEST-1', name: '当前目录技术', enabled: true, highDifficulty: true, category: '外科手术', code: '32.41' }];
  assert.equal(f.d.A3.create('tech', {
    orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'ONC-TEST-1', period: '2026Q1',
    caseCount: 12, complicationCount: 0, source: '测试'
  }).ok, true);
  const r = f.ui.generateReport('JX-A01', '2026Q1');
  assert.equal(r.ok, true);
  assert.ok(r.report.snapshot.baseline.some(t => t.techId === 'ONC-TEST-1'));
  assert.equal(f.d.A2.get('ONC-TEST-1'), null);
  f.c.techCatalog[0].enabled = false;
  assert.equal(f.ui.generateReport('JX-A01', '2026Q1').ok, false);
  assert.equal(r.report.snapshot.baseline.find(t => t.techId === 'ONC-TEST-1').enabled, true);
  f.c.techCatalog = [{ techId: 'T-001', enabled: false }];
  assert.equal(f.d.A4.validate('JX-A02', '2026Q1').ok, false);
});
