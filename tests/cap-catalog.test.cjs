'use strict';
/* Standalone Node isolation regression: no browser, real files/storage/network are never modified. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'capability-module.js'), 'utf8');
const dataSource = fs.readFileSync(path.join(root, 'capability-warning-data.js'), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));
const decode = s => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const htmlEscape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fixture(role = 'admin') {
  const ids = new Map(), masks = [], messages = [], storage = new Map();
  let writes = 0, pending = null, rendered = '';
  class Element {
    constructor(tag) { this.tagName = tag; this.children = new Map(); this.listeners = {}; this.style = {}; this.value = ''; this.textContent = ''; this.active = false; }
    set innerHTML(html) {
      this.html = String(html);
      for (const m of this.html.matchAll(/<(input|select|span|div|button)\b([^>]*)>/g)) {
        const id = /\bid="([^"]*)"/.exec(m[2]);
        if (!id) continue;
        const el = new Element(m[1]);
        el.id = decode(id[1]);
        const val = /\bvalue="([^"]*)"/.exec(m[2]);
        el.value = val ? decode(val[1]) : '';
        el.readOnly = /\breadonly\b/.test(m[2]);
        el.required = /\brequired\b/.test(m[2]);
        el.hidden = /\bhidden\b/.test(m[2]);
        if (m[1] === 'select') {
          const body = this.html.slice(m.index + m[0].length).split('</select>')[0];
          const options = [...body.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)];
          const selected = options.find(o => /\bselected\b/.test(o[1])) || options[0];
          if (selected) { const v = /\bvalue="([^"]*)"/.exec(selected[1]); el.value = decode(v ? v[1] : selected[2]); }
        }
        this.children.set(el.id, el); ids.set(el.id, el);
      }
    }
    get innerHTML() { return this.html === undefined ? htmlEscape(this.textContent) : this.html; }
    addEventListener(name, cb) { this.listeners[name] = cb; }
    querySelectorAll() { return []; }
    querySelector(selector) {
      if (selector.startsWith('#')) return this.children.get(selector.slice(1)) || ids.get(selector.slice(1)) || null;
      if (!this.children.has(selector)) this.children.set(selector, new Element('button'));
      return this.children.get(selector);
    }
    appendChild(el) { if (el.className === 'cp-modal-mask') { el.active = true; masks.push(el); } return el; }
    remove() { this.active = false; for (const [id, el] of this.children) if (ids.get(id) === el) ids.delete(id); }
    focus() {}
  }
  const page = new Element('div'); ids.set('pageContainer', page);
  const env = {
    console, module: { exports: {} },
    document: { head: new Element('head'), body: page, createElement: tag => new Element(tag), getElementById: id => ids.get(id) || null, querySelectorAll: selector => selector === '.cp-modal-mask' ? masks.filter(m => m.active) : [], addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => { writes++; storage.set(k, String(v)); }, removeItem: k => { writes++; storage.delete(k); } },
    wbCtx: { role }, wbRoleDef() { return { role: env.wbCtx.role }; },
    toast: m => messages.push(String(m)),
    showConfirm(title, message, cb) { assert.equal(typeof cb, 'function'); pending = cb; },
    setTimeout, clearTimeout,
    renderPage(id) { rendered = env.renderCapabilityPage(id); }
  };
  env.window = env;
  vm.createContext(env);
  vm.runInContext(dataSource, env, { filename: 'capability-warning-data.js' });
  vm.runInContext(source, env, { filename: 'capability-module.js' });
  return {
    env, ids, messages, masks, api: env.module.exports,
    get writes() { return writes; }, get rendered() { return rendered; },
    field(id, value) { const el = ids.get(id); assert.ok(el, 'Missing input ' + id); el.value = String(value); if (el.listeners.change) el.listeners.change.call(el); return el; },
    role(v) { env.wbCtx.role = v; },
    confirm() { assert.equal(typeof pending, 'function'); const cb = pending; pending = null; return cb(); },
    get pending() { return pending; },
    get modal() { return masks.filter(m => m.active).at(-1); }
  };
}
function techForm(f, values = {}, editId) {
  f.api.openTechForm(editId);
  const defaults = { techId: editId || 'ONC-TEST-001', name: '隔离测试技术', category: '外科手术', code: '', high: 'false', enabled: 'false', cancers: 'C34 肺', includedAt: '2026-01-01' };
  for (const [key, value] of Object.entries({ ...defaults, ...values })) f.field('tf-' + key, value);
}
function recordForm(f, values = {}, editId) {
  f.api.openRecordForm(editId);
  const defaults = { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'ONC-SUR-001', period: '2026Q1', caseCount: '3', complicationCount: '0', complicationTypes: '无', operatorTitles: '主治1', source: '病案首页' };
  for (const [key, value] of Object.entries({ ...defaults, ...values })) f.field('rf-' + key, value);
}
let passed = 0, failed = 0;
function test(name, run) { try { run(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n' + e.stack); } }

test('syntax compiles and seed remains exactly 19 eight-field projects', () => {
  new vm.Script(source); const f = fixture(); assert.equal(f.api.techCatalog.length, 19);
  for (const t of f.api.techCatalog) assert.deepEqual(Object.keys(t).sort(), ['techId', 'name', 'category', 'code', 'highDifficulty', 'enabled', 'cancers', 'includedAt'].sort());
});
test('14 polluted codes are blank/stopped; five retained ICD values unchanged', () => {
  const f = fixture(), list = f.api.techCatalog;
  assert.equal(list.filter(t => !t.code && !t.enabled).length, 14);
  assert.deepEqual(plain(list.filter(t => t.code).map(t => t.code)), ['ICD-9-CM-3 32.41', 'ICD-9-CM-3 43.99', 'ICD-9-CM-3 48.63', 'ICD-9-CM-3 50.3', 'ICD-9-CM-3 85.43']);
  assert.equal(list.find(t => t.techId === 'ONC-SUR-003').cancers, 'C20 直肠');
  assert.equal(list.find(t => t.techId === 'ONC-PAT-001').name, '免疫组化辅助病理诊断');
});
test('write buttons visible regardless of role (no role gate)', () => {
  const f = fixture('registry'), html = f.api.renderCapabilityPage('cap-catalog');
  assert.ok(html.includes('详情')); assert.ok(html.includes('onclick="openTechForm')); assert.ok(html.includes('onclick="deleteTech'));
  const detail = f.api.showTechDetail('ONC-SUR-001'); assert.ok(detail.innerHTML.includes('onclick="openTechForm'));
});
test('write actions work under any role', () => {
  const f = fixture(); f.env.wbRoleDef = () => ({ role: 'hospital' }); f.api.openTechForm(); assert.ok(f.modal);
});
test('admin has write buttons; new high-difficulty is explicit and enabled defaults stopped', () => {
  const f = fixture(); assert.ok(f.api.renderCapabilityPage('cap-catalog').includes('onclick="openTechForm'));
  f.api.openTechForm(); assert.equal(f.ids.get('tf-high').value, ''); assert.equal(f.ids.get('tf-enabled').value, 'false');
  assert.ok(f.modal.innerHTML.includes('for="tf-includedAt">纳入能力评估体系时间 *'));
  assert.equal(f.ids.get('tf-code-required').hidden, true); f.field('tf-enabled', 'true');
  assert.equal(f.ids.get('tf-code').required, true); assert.equal(f.ids.get('tf-code-required').hidden, false);
});
test('stop + empty code creates exactly eight fields without persistence/A2 changes', () => {
  const f = fixture(), writes = f.writes, a2 = plain(f.env.CAWData.A2.list()); techForm(f);
  assert.equal(f.api.saveTech(), true); assert.equal(f.api.techCatalog.length, 20); assert.equal(f.writes, writes);
  assert.deepEqual(plain(f.env.CAWData.A2.list()), a2); assert.equal(f.modal, undefined);
});
test('empty required fields report Chinese labels and keep modal/input', () => {
  const f = fixture(); techForm(f, { name: '', includedAt: '' }); const modal = f.modal;
  assert.equal(f.api.saveTech(), false); assert.ok(f.ids.get('tf-err').textContent.includes('名称、纳入能力评估体系时间'));
  assert.equal(f.modal, modal); assert.equal(f.ids.get('tf-techId').value, 'ONC-TEST-001');
});
test('missing explicit high-difficulty rejects instead of defaulting true', () => {
  const f = fixture(); techForm(f, { high: '' }); assert.equal(f.api.saveTech(), false); assert.ok(f.ids.get('tf-err').textContent.includes('明确选择'));
});
test('duplicate ID and unsafe ID format reject', () => {
  const f = fixture(); techForm(f, { techId: 'onc-sur-001' }); assert.equal(f.api.saveTech(), false); assert.ok(f.ids.get('tf-err').textContent.includes('已存在'));
  techForm(f, { techId: "ONC');alert(1)//" }); assert.equal(f.api.saveTech(), false); assert.ok(f.ids.get('tf-err').textContent.includes('技术ID须'));
});
test('invalid calendar date rejects, valid leap date succeeds', () => {
  const f = fixture(); techForm(f, { includedAt: '2023-02-29' }); assert.equal(f.api.saveTech(), false);
  f.field('tf-includedAt', '2024-02-29'); assert.equal(f.api.saveTech(), true);
});
test('enable without code rejects and keeps modal', () => {
  const f = fixture(); techForm(f, { enabled: 'true' }); assert.equal(f.api.saveTech(), false); assert.ok(f.ids.get('tf-err').textContent.includes('须填写ICD-9-CM-3'));
});
test('CPT/wrong formats reject even for stopped projects', () => {
  const f = fixture(); for (const code of ['CPT 77385', '77385', '32.xx', '0525T']) { techForm(f, { code }); assert.equal(f.api.saveTech(), false, code); }
});
test('domestic extension length is accepted and prefix normalized', () => {
  const f = fixture(); techForm(f, { enabled: 'true', code: '32.410000000000' }); assert.equal(f.api.saveTech(), true);
  assert.equal(f.api.techCatalog.at(-1).code, 'ICD-9-CM-3 32.410000000000');
});
test('edit ID is readonly; tampering rejects; name/category synchronize demo records', () => {
  const f = fixture(); techForm(f, { name: '目录名称更新', category: '介入与微创', code: '85.43', enabled: 'true' }, 'ONC-SUR-005');
  assert.equal(f.ids.get('tf-techId').readOnly, true); f.field('tf-techId', 'CHANGED'); assert.equal(f.api.saveTech('ONC-SUR-005'), false);
  f.field('tf-techId', 'ONC-SUR-005'); assert.equal(f.api.saveTech('ONC-SUR-005'), true);
  assert.ok(f.api.techRecords.filter(r => r.techCode === 'ONC-SUR-005').every(r => r.techName === '目录名称更新' && r.category === '介入与微创'));
});
test('save succeeds regardless of role; field validation still applies', () => {
  const f = fixture(); techForm(f); f.role('hospital'); assert.equal(f.api.saveTech(), true); assert.equal(f.api.techCatalog.at(-1).name, '隔离测试技术');
});
test('comma/semicolon/newline/dunhao normalization and equivalent cancer query', () => {
  const f = fixture(); techForm(f, { cancers: 'C34 肺, C50 乳腺；C16 胃\nC22 肝、C53 宫颈' }); assert.equal(f.api.saveTech(), true);
  assert.equal(f.api.techCatalog.at(-1).cancers, 'C34 肺、C50 乳腺、C16 胃、C22 肝、C53 宫颈');
  f.api.cpSet('catalog', 'keyword', 'C34 肺,C50 乳腺'); assert.ok(f.rendered.includes('ONC-TEST-001'));
});
test('queries match ID/name/category/cancer and empty result/reset work', () => {
  const f = fixture(); for (const kw of ['ONC-SUR-003', '腹腔镜低位直肠癌', '外科手术', 'C20 直肠']) { f.api.cpSet('catalog', 'keyword', kw); assert.ok(f.rendered.includes('ONC-SUR-003')); }
  f.api.cpSet('catalog', 'keyword', 'NO-SUCH-TECH'); assert.ok(f.rendered.includes('暂无符合条件')); f.api.cpResetCatalog(); assert.ok(f.rendered.includes('ONC-SUR-001'));
});
test('detail separates ID/code; blank codes render em dash; fake version API removed', () => {
  const f = fixture(), modal = f.api.showTechDetail('ONC-PAT-001');
  assert.ok(!modal.innerHTML.includes('技术ID（编码）')); assert.ok(modal.innerHTML.includes('ICD-9-CM-3编码')); assert.ok(modal.innerHTML.includes('>—</div>'));
  assert.equal(f.api.showCatalogVersion, undefined); assert.equal(f.env.showCatalogVersion, undefined); assert.equal(f.api.showCertList, undefined);
});
test('HTML/inline-handler malicious values remain data, not executable JS', () => {
  const f = fixture(); const id = `EVIL');globalThis.injected=true;//"><img src=x onerror=alert(1)>`;
  f.api.techCatalog.push({ techId: id, name: '<script>globalThis.injected=true</script>', category: '外科手术', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺', includedAt: '2026-01-01' });
  const html = f.api.renderCapabilityPage('cap-catalog'); assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img src=x'));
  const handler = [...html.matchAll(/onclick="([^"]*)"/g)].map(m => decode(m[1])).find(v => v.includes('EVIL'));
  assert.ok(handler); vm.runInContext(handler, f.env); assert.equal(f.env.injected, undefined); assert.ok(f.modal.innerHTML.includes('EVIL'));
});
test('delete preserves const/global array identity and cleans generated demo references only', () => {
  const f = fixture(), list = f.api.techCatalog, base = list.length, a3 = plain(f.env.CAWData.A3.list('tech'));
  list.push({ techId: 'ONC-DELETE-TEST', name: '删除测试', category: '外科手术', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺', includedAt: '2026-01-01' });
  assert.equal(list.length, base + 1);
  assert.equal(f.api.deleteTech('ONC-DELETE-TEST'), true); assert.equal(list.length, base + 1);
  assert.equal(f.confirm(), true); assert.equal(list.length, base); assert.equal(list, f.env.techCatalog); assert.ok(!list.some(t => t.techId === 'ONC-DELETE-TEST'));
  assert.deepEqual(plain(f.env.CAWData.A3.list('tech')), a3);
});
test('existing case references block deletion and advise stopping', () => {
  const f = fixture(), cases = plain(f.api.complexCases); assert.equal(f.api.deleteTech('ONC-SUR-001'), false);
  assert.ok(f.messages.at(-1).includes('先将项目停用')); assert.equal(f.pending, null); assert.deepEqual(plain(f.api.complexCases), cases);
});
test('new A3 reference blocks delete without cascading clinical evidence', () => {
  const f = fixture(); const res = f.env.CAWData.A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'ONC-SUR-005', period: '2026Q1', caseCount: 2, complicationCount: 0, source: '病案首页' });
  assert.equal(res.ok, true); const data = plain(f.env.CAWData.A3.list('tech')); assert.equal(f.api.deleteTech('ONC-SUR-005'), false); assert.deepEqual(plain(f.env.CAWData.A3.list('tech')), data);
});
test('delete-confirm callback rechecks newly added references', () => {
  const f = fixture(), base = f.api.techCatalog.length, id = 'ONC-RECHECK-TEST';
  f.api.techCatalog.push({ techId: id, name: '复检测试', category: '外科手术', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺', includedAt: '2026-01-01' });
  assert.equal(f.api.deleteTech(id), true);
  f.env.CAWData.A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: id, period: '2026Q1', caseCount: 1, complicationCount: 0, source: '病案首页' });
  assert.equal(f.confirm(), false); assert.equal(f.api.techCatalog.length, base + 1);
});
test('missing reference store fails closed instead of destructive deletion', () => {
  const f = fixture(); f.env.CAWData = null; assert.equal(f.api.deleteTech('ONC-SUR-005'), false); assert.ok(f.messages.at(-1).includes('无法核实引用'));
});
test('new enabled catalog project appears in record candidates and real A3 accepts it', () => {
  const f = fixture(), a2 = plain(f.env.CAWData.A2.list()); techForm(f, { enabled: 'true', code: '32.41' }); assert.equal(f.api.saveTech(), true);
  f.api.openRecordForm(); assert.ok(f.modal.innerHTML.includes('<option value="ONC-TEST-001">')); assert.ok(!f.modal.innerHTML.includes('<option value="T-001">'));
  const before = f.env.CAWData.A3.list('tech').length; recordForm(f, { techId: 'ONC-TEST-001' }); f.api.saveRecord();
  assert.equal(f.env.CAWData.A3.list('tech').length, before + 1); assert.equal(f.env.CAWData.A3.list('tech').at(-1).techId, 'ONC-TEST-001'); assert.deepEqual(plain(f.env.CAWData.A2.list()), a2);
});
test('record unknown/stopped technique fails before writing; inputs remain', () => {
  const f = fixture(), rows = plain(f.env.CAWData.A3.list('tech'));
  recordForm(f, { techId: 'NOT-IN-MODULE' }); assert.equal(f.api.saveRecord(), false); assert.ok(f.modal); assert.ok(f.ids.get('rf-err').textContent.includes('本模块技术目录'));
  recordForm(f, { techId: 'ONC-PAT-001' }); assert.equal(f.api.saveRecord(), false); assert.ok(f.ids.get('rf-err').textContent.includes('已停用')); assert.deepEqual(plain(f.env.CAWData.A3.list('tech')), rows);
});
test('historical T-003 record stays editable under original unmapped ID', () => {
  const f = fixture(), A3 = f.env.CAWData.A3;
  const created = A3.create('tech', { orgCode: 'JX-A01', deptId: 'D-ONC', techId: 'T-003', period: '2026Q1', caseCount: 2, complicationCount: 0, source: '病案首页' }); assert.equal(created.ok, true);
  const id = created.record._id; const others = plain(A3.list('tech').filter(r => r._id !== id));
  recordForm(f, { techId: 'T-003', caseCount: '4' }, id); assert.ok(f.modal.innerHTML.includes('<option value="T-003">')); f.api.saveRecord(id);
  assert.equal(A3.get('tech', id).techId, 'T-003'); assert.equal(A3.get('tech', id).caseCount, 4); assert.deepEqual(plain(A3.list('tech').filter(r => r._id !== id)), others);
});
test('historical record ID changes must validate against enabled local catalog', () => {
  const f = fixture(), original = f.env.CAWData.A3.list('tech')[0]; recordForm(f, { techId: 'T-NEW-UNKNOWN' }, original._id);
  assert.equal(f.api.saveRecord(original._id), false); assert.equal(f.env.CAWData.A3.get('tech', original._id).techId, original.techId);
});
test('generated records/overview do not declare real certification or regulatory minimum', () => {
  const f = fixture(); assert.ok(f.api.techRecords.every(r => r.certified === '示例：未核验'));
  const html = f.api.renderCapabilityPage('cap-records'); assert.ok(/示例|不代表真实|未核验/.test(html)); assert.ok(!html.includes('showCertList'));
});
console.log(`${failed ? 'FAILED' : 'ALL_PASS'}: ${passed}/${passed + failed} isolated regression cases; real A3 source + in-memory DOM/storage; no browser/user storage writes`);
if (failed) process.exitCode = 1;
