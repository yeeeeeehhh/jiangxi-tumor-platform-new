/* 独立MDT事务回归测试：仅Node内置模块，不启动浏览器、不访问真实localStorage。
 * 运行：node --test qc-mdt-workflow.test.cjs
 * 每个用例在新的VM加载实际qc-mdt-workflow.js；缺陷应修服务，不能改断言掩盖失败。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVICE_PATH = path.join(__dirname, 'qc-mdt-workflow.js');
const SERVICE = fs.readFileSync(SERVICE_PATH, 'utf8');
const SCRIPT = new vm.Script(SERVICE, { filename: SERVICE_PATH });
const KEY = 'jx.mdt.workflow.v1';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-11-13T16:00:00+08:00');
const QC = Object.freeze({ name: '测试质控员', role: '质控员' });
const DOCTOR = Object.freeze({ name: '测试医生', role: '责任医生' });
const EXPERT = Object.freeze({ name: '测试专家', role: '责任专家' });
const SECOND_EXPERT = Object.freeze({ name: '另一参会专家', role: '责任专家' });
const iso = value => new Date(value).toISOString();
const plain = value => JSON.parse(JSON.stringify(value));

function memoryStorage() {
  const values = new Map();
  const calls = { reads: 0, writes: 0 };
  let writeFailure = false;
  let readFailure = false;
  return {
    calls,
    api: {
      get length() { return values.size; },
      key(index) { return Array.from(values.keys())[index] ?? null; },
      getItem(key) {
        calls.reads++;
        if (readFailure) throw new Error('测试存储读取失败');
        return values.get(String(key)) ?? null;
      },
      setItem(key, value) {
        calls.writes++;
        if (writeFailure) {
          const error = new Error('测试磁盘配额不足');
          error.name = 'QuotaExceededError';
          throw error;
        }
        values.set(String(key), String(value));
      },
      removeItem(key) { values.delete(String(key)); },
      clear() { values.clear(); }
    },
    raw(key = KEY) { return values.get(key) ?? null; },
    replaceRaw(value, key = KEY) {
      if (value === null) values.delete(key);
      else values.set(key, String(value));
    },
    failWrites(value = true) { writeFailure = value; },
    failReads(value = true) { readFailure = value; }
  };
}

function harness({ storage = memoryStorage(), now = NOW, locks } = {}) {
  let clock = now;
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  const logs = { info: [], warn: [] };
  const sandbox = {
    Date: TestDate,
    localStorage: storage.api,
    console: {
      info(...args) { logs.info.push(plain(args)); },
      warn(...args) { logs.warn.push(plain(args)); }
    }
  };
  if (locks) sandbox.navigator = { locks };
  sandbox.window = sandbox;
  SCRIPT.runInContext(vm.createContext(sandbox));
  const workflow = sandbox.qcMdt.workflow;
  assert.ok(workflow, '实际服务必须注册window.qcMdt.workflow');
  return {
    workflow, storage, logs,
    setNow(value) { clock = value; },
    persisted() { const raw = storage.raw(); return raw === null ? null : JSON.parse(raw); }
  };
}

function snapshot(patch = {}) {
  return {
    id: 'S-1', patientId: 'P-1', capturedAt: iso(NOW - 100 * HOUR),
    keyExams: '模拟检查摘要：测试报告已归档，非真实患者资料。',
    imageLinks: ['https://example.test/mdt/image/1'],
    pathology: '模拟病理报告摘要，仅用于流程回归。', medicationHistory: '无（模拟测试）',
    cancerType: '模拟肿瘤类型', stage: '模拟分期', treatmentContext: '模拟既往治疗背景，由专家核对。',
    ...patch
  };
}

function application(patch = {}) {
  return {
    id: 'A-1', patientId: 'P-1', department: '肿瘤内科', doctor: DOCTOR.name,
    requestedAt: iso(NOW - 12 * HOUR), clinicalQuestion: '模拟申请摘要：请结合资料核对讨论问题。',
    urgency: '普通', snapshotId: 'S-1', consultationStatus: '待会诊', completedAt: '',
    ...patch
  };
}

function conclusion(patch = {}) {
  return {
    id: 'C-1', applicationId: 'A-1', patientId: 'P-1', snapshotId: 'S-1',
    departments: ['肿瘤内科', '放疗科'], experts: [EXPERT.name, SECOND_EXPERT.name],
    discussionPoints: '模拟讨论要点：核对病理、影像及既往资料。',
    discussionConclusion: '模拟讨论结论：资料核对完成后由专家说明个体化讨论结果。',
    recommendation: '模拟推荐内容：责任专家核对资料及适用指南后制定方案。',
    followUpPlan: '模拟随访计划：按约定时间复查并记录结果。', followUpAt: '模拟两周后',
    followUpOwner: DOCTOR.name, reportId: 'R-1', reportAt: iso(NOW - 6 * HOUR),
    guidelineName: '模拟指南', guidelineVersion: '模拟版本2026',
    guidelineReference: 'https://example.test/guideline/section-1',
    guidelineApplicability: '模拟适用依据：核对肿瘤类型、分期及治疗背景。',
    ...patch
  };
}

async function success(operation) {
  const result = plain(await operation);
  assert.equal(result.ok, true, '操作应成功：' + JSON.stringify(result));
  return result;
}

function checkpoint(h) {
  return {
    raw: h.storage.raw(), state: plain(h.workflow.state()), status: plain(h.workflow.status()),
    commits: h.logs.info.length
  };
}

function unchanged(h, before) {
  assert.equal(h.storage.raw(), before.raw, '失败或幂等操作不能改变存储原串');
  assert.deepEqual(plain(h.workflow.state()), before.state, '失败或幂等操作不能改变数据、版本、流程、通知或审计');
  assert.deepEqual(plain(h.workflow.status()), before.status, '失败或幂等操作不能改变内存revision');
  assert.equal(h.logs.info.length, before.commits, '失败或幂等操作不能打印committed日志');
}

async function rejection(h, operation, code, checkWarning = true) {
  const before = checkpoint(h);
  const result = plain(await operation());
  assert.equal(result.ok, false, '操作必须拒绝：' + JSON.stringify(result));
  assert.equal(result.code, code, JSON.stringify(result));
  assert.equal(typeof result.error, 'string');
  unchanged(h, before);
  if (checkWarning) {
    const last = h.logs.warn.at(-1);
    assert.equal(last?.[0], '[mdt-workflow] rejected');
    assert.equal(last?.[1]?.code, code);
  }
  return result;
}

function codes(record) { return Array.from(record.qc.issues, issue => issue.code); }
function hasCode(record, code) { return codes(record).includes(code); }
function version(h, kind, id) { return h.workflow.get(kind, id).version; }
function rules(h, patch = {}) { return { ...plain(h.workflow.state().config), ...patch }; }

async function seedApplication(h, patch = {}) {
  await success(h.workflow.importBatch({ snapshots: [snapshot()], applications: [application(patch)] }, QC));
}

async function seedConclusion(h, conclusionPatch = {}, applicationPatch = {}, snapshotPatch = {}) {
  await success(h.workflow.importBatch({
    snapshots: [snapshot(snapshotPatch)], applications: [application(applicationPatch)],
    conclusions: [conclusion(conclusionPatch)]
  }, QC));
}

async function approveConclusion(h) {
  await success(h.workflow.confirm('C-1', { note: '模拟专家已核对方案、指南适用性及临床依据。' }, EXPERT, version(h, 'conclusion', 'C-1')));
  await success(h.workflow.review('conclusion', 'C-1', { decision: '通过', note: '当前资料及专家确认已复核。' }, QC, version(h, 'conclusion', 'C-1')));
}

function parseCsv(csv) {
  assert.ok(csv.startsWith('\uFEFF'), 'CSV必须包含UTF-8 BOM');
  const input = csv.slice(1);
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === ',') { row.push(cell); cell = ''; }
    else if (!quoted && (char === '\r' || char === '\n')) {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  assert.equal(quoted, false, 'CSV引号必须闭合');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// -------------------- 实际接口与导入原子性 --------------------

test('实际接口在隔离VM注册，字段/角色/状态及读接口副本可用', async () => {
  const h = harness(), w = h.workflow;
  assert.equal(w.storageKey, KEY);
  assert.deepEqual(plain(w.roles), ['质控员', '责任医生', '责任专家']);
  assert.deepEqual(plain(w.statuses), ['待质控', '需整改', '待复核', '通过']);
  for (const method of ['status', 'refresh', 'state', 'list', 'get', 'getSnapshot', 'stats', 'consistency', 'demoBatch',
    'importBatch', 'run', 'opinion', 'assign', 'saveDraft', 'submitRectification', 'confirm', 'review', 'configure',
    'acknowledge', 'exportReport', 'exportConsistency', 'exportArchive']) assert.equal(typeof w[method], 'function', method);
  assert.ok(w.fields.application.some(field => field.key === 'requestedAt'));
  assert.ok(w.fields.conclusion.some(field => field.key === 'guidelineApplicability'));
  await seedConclusion(h);
  const before = checkpoint(h);
  const record = w.get('conclusion', 'C-1');
  record.data.recommendation = '外部修改不能写回'; record.qc.comments.push({ note: '外部修改' });
  w.getSnapshot('S-1').data.pathology = '外部修改';
  w.state().audit.length = 0; w.list('application')[0].history.length = 0;
  unchanged(h, before);
});

test('申请导入仅要求稳定ID：业务缺项保留并形成整改问题、责任及待办', async () => {
  const h = harness(), w = h.workflow;
  const out = await success(w.importBatch({ applications: [{ id: 'A-MISSING' }] }, QC));
  assert.equal(out.created, 1);
  const row = w.get('application', 'A-MISSING');
  assert.equal(row.qc.status, '需整改');
  for (const key of ['patientId', 'department', 'doctor', 'requestedAt', 'clinicalQuestion', 'urgency', 'snapshotId']) {
    assert.ok(hasCode(row, 'MISSING_' + key), key);
  }
  assert.ok(hasCode(row, 'SNAPSHOT_MISSING'));
  assert.equal(row.qc.owner, 'MDT联络员');
  assert.equal(row.qc.deadline, iso(NOW + 3 * DAY));
  assert.equal(row.version, 1);
  assert.equal(row.history.length, 1);
  assert.ok(w.state().notifications.some(n => n.recordId === row.id && !n.resolvedAt));
});

test('结论业务缺项可导入，但所有必填项及关联缺失均阻断通过', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({ conclusions: [{ id: 'C-MISSING' }] }, QC));
  const row = w.get('conclusion', 'C-MISSING');
  for (const key of ['applicationId', 'patientId', 'snapshotId', 'departments', 'experts', 'discussionPoints',
    'discussionConclusion', 'recommendation', 'followUpPlan', 'followUpAt', 'followUpOwner', 'reportId', 'reportAt',
    'guidelineName', 'guidelineVersion', 'guidelineReference', 'guidelineApplicability']) assert.ok(hasCode(row, 'MISSING_' + key), key);
  assert.ok(hasCode(row, 'APPLICATION_MISSING'));
  assert.ok(hasCode(row, 'SNAPSHOT_MISSING'));
  await rejection(h, () => w.review('conclusion', row.id, { decision: '通过', note: '不能越过缺项' }, QC, row.version), 'INVALID_TRANSITION');
});

test('稀疏快照不会被伪造补齐，关联申请标记快照完整性缺陷', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({ snapshots: [{ id: 'S-1', patientId: 'P-1' }], applications: [application()] }, QC));
  const row = w.get('application', 'A-1');
  for (const key of ['capturedAt', 'keyExams', 'pathology', 'medicationHistory']) assert.ok(hasCode(row, 'SNAPSHOT_' + key));
  assert.equal(w.getSnapshot('S-1').data.pathology, '');
});

test('中文字段名与列表分隔符按实际接口规范化，列表去重', async () => {
  const h = harness(), w = h.workflow;
  const alias = (kind, input) => Object.fromEntries(w.fields[kind].map(f => [f.label, input[f.key]]));
  await success(w.importBatch({
    snapshots: [alias('snapshot', snapshot())], applications: [alias('application', application())],
    conclusions: [alias('conclusion', conclusion({ departments: '肿瘤内科，放疗科；肿瘤内科', experts: EXPERT.name + '、' + SECOND_EXPERT.name + '\n' + EXPERT.name }))]
  }, QC));
  const row = w.get('conclusion', 'C-1');
  assert.deepEqual(plain(row.data.departments), ['肿瘤内科', '放疗科']);
  assert.deepEqual(plain(row.data.experts), [EXPERT.name, SECOND_EXPERT.name]);
  assert.equal(row.qc.issues.length, 0);
});

for (const [kind, key, make] of [['snapshot', 'snapshots', snapshot], ['application', 'applications', application], ['conclusion', 'conclusions', conclusion]]) {
  test(kind + '批内重复ID拒绝整批，不能落下其他类型的先行记录或审计', async () => {
    const h = harness(), w = h.workflow;
    await seedConclusion(h);
    const batch = { snapshots: [snapshot({ id: 'S-NEW' })], applications: [application({ id: 'A-NEW' })], conclusions: [conclusion({ id: 'C-NEW' })] };
    batch[key] = [make({ id: 'DUP-' + kind }), make({ id: 'DUP-' + kind, patientId: 'P-OTHER' })];
    await rejection(h, () => w.importBatch(batch, QC), 'DUPLICATE_ID');
    assert.equal(w.getSnapshot('S-NEW'), null);
    assert.equal(w.get('application', 'A-NEW'), null);
    assert.equal(w.get('conclusion', 'C-NEW'), null);
  });
}

for (const [name, input, code] of [
  ['没有稳定ID', { applications: [{ patientId: 'P-1' }] }, 'ID_REQUIRED'],
  ['稳定ID超过128字符', { applications: [{ id: 'x'.repeat(129) }] }, 'ID_REQUIRED'],
  ['记录不是对象', { applications: [null] }, 'INVALID_RECORD'],
  ['损坏JSON', '{broken', 'INVALID_JSON'],
  ['批次顶层数组', [], 'INVALID_BATCH'],
  ['集合不是数组', { applications: 'bad' }, 'INVALID_BATCH'],
  ['空批次', {}, 'BATCH_SIZE'],
  ['字段超过20000字符', { applications: [application({ clinicalQuestion: 'x'.repeat(20001) })] }, 'FIELD_TOO_LONG'],
  ['超过1000条', { applications: Array.from({ length: 1001 }, (_, i) => ({ id: 'LIMIT-' + i })) }, 'BATCH_SIZE']
]) {
  test('非法导入原子拒绝：' + name, async () => {
    const h = harness();
    await rejection(h, () => h.workflow.importBatch(input, QC), code);
  });
}

for (const [kind, key, make, id] of [['snapshot', 'snapshots', snapshot, 'S-1'], ['application', 'applications', application, 'A-1'], ['conclusion', 'conclusions', conclusion, 'C-1']]) {
  test('稳定' + kind + ' ID不可跨患者重用，整批冲突回滚', async () => {
    const h = harness(), w = h.workflow;
    await seedConclusion(h);
    const batch = { snapshots: [snapshot({ id: 'S-PRECEDING', patientId: 'P-NEW' })] };
    const changed = make({ id, patientId: 'P-OTHER' });
    if (key === 'snapshots') batch.snapshots.push(changed);
    else batch[key] = [changed];
    await rejection(h, () => w.importBatch(batch, QC), 'PATIENT_ID_CONFLICT');
    assert.equal(w.getSnapshot('S-PRECEDING'), null);
  });
}

test('跨患者关联数据保留供整改，但申请/结论均被关联冲突阻断', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({
    snapshots: [snapshot({ patientId: 'P-OTHER' })], applications: [application()],
    conclusions: [conclusion({ patientId: 'P-OTHER' })]
  }, QC));
  assert.ok(hasCode(w.get('application', 'A-1'), 'SNAPSHOT_PATIENT'));
  assert.ok(hasCode(w.get('conclusion', 'C-1'), 'APPLICATION_PATIENT'));
  assert.equal(w.get('application', 'A-1').qc.status, '需整改');
  assert.equal(w.get('conclusion', 'C-1').qc.status, '需整改');
  await rejection(h, () => w.confirm('C-1', { note: '跨患者不能确认' }, EXPERT, 1), 'INVALID_TRANSITION');
});

test('相同源ID幂等重放及重新加载VM不会覆盖本地整改、证据、意见或已通过审签', async () => {
  const h = harness(), w = h.workflow;
  const original = { snapshots: [snapshot()], applications: [application({ clinicalQuestion: '' })] };
  await success(w.importBatch(original, QC));
  await success(w.opinion('application', 'A-1', { note: '人工要求补齐临床问题并留证', needsRectification: true, owner: DOCTOR.name }, QC, 1));
  await success(w.saveDraft('application', 'A-1', { clinicalQuestion: '本地整改补录的完整临床问题摘要。' }, { medicationHistory: '本地核对的模拟用药史。' }, DOCTOR, 1));
  await success(w.submitRectification('application', 'A-1', { evidence: '模拟证据编号E-1，已核对临床摘要和用药史。' }, DOCTOR, 2));
  await success(w.review('application', 'A-1', { decision: '通过', note: '整改资料及证据复核完成。' }, QC, 2));
  const before = checkpoint(h);
  const replay = await success(w.importBatch(JSON.stringify(original), QC));
  assert.deepEqual(replay, { ok: true, created: 0, updated: 0, skipped: 2 });
  unchanged(h, before);
  assert.equal(w.get('application', 'A-1').qc.status, '通过');
  assert.equal(w.get('application', 'A-1').qc.submissions.length, 1);
  assert.equal(w.get('application', 'A-1').qc.comments.length, 1);
  assert.equal(w.get('application', 'A-1').importedData.clinicalQuestion, '');
  const reloaded = harness({ storage: h.storage });
  const reloadedBefore = checkpoint(reloaded);
  await success(reloaded.workflow.importBatch(original, QC));
  unchanged(reloaded, reloadedBefore);
  assert.equal(reloaded.workflow.getSnapshot('S-1').data.medicationHistory, '本地核对的模拟用药史。');
});

test('上游非冲突更新三方合并，保留本地补录及全部轨迹但使旧复核失效', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { clinicalQuestion: '' });
  await success(w.saveDraft('application', 'A-1', { clinicalQuestion: '本地完善后的模拟临床问题。' }, null, DOCTOR, 1));
  await success(w.opinion('application', 'A-1', { note: '保留本地意见轨迹' }, DOCTOR, 2));
  await success(w.submitRectification('application', 'A-1', { evidence: '本地补录证据E-2' }, DOCTOR, 2));
  await success(w.review('application', 'A-1', { decision: '通过', note: '本地补录已复核' }, QC, 2));
  const out = await success(w.importBatch({ applications: [application({ clinicalQuestion: '', urgency: '紧急' })] }, QC));
  assert.equal(out.updated, 1);
  const row = w.get('application', 'A-1');
  assert.equal(row.data.clinicalQuestion, '本地完善后的模拟临床问题。');
  assert.equal(row.data.urgency, '紧急');
  assert.equal(row.importedData.clinicalQuestion, '');
  assert.equal(row.version, 3);
  assert.equal(row.history.length, 3);
  assert.equal(row.qc.comments.length, 1);
  assert.equal(row.qc.submissions.length, 1);
  assert.equal(row.qc.review, null);
  assert.equal(row.qc.status, '待复核');
});

test('上游与本地同字段冲突不能覆盖整改或先行加载的新快照', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { clinicalQuestion: '' });
  await success(w.saveDraft('application', 'A-1', { clinicalQuestion: '本地整改摘要。' }, null, DOCTOR, 1));
  await rejection(h, () => w.importBatch({
    snapshots: [snapshot({ id: 'S-PRECEDING' })], applications: [application({ clinicalQuestion: '上游另一份冲突摘要。' })]
  }, QC), 'IMPORT_MERGE_CONFLICT');
  assert.equal(w.getSnapshot('S-PRECEDING'), null);
});

// -------------------- 申请与人工整改复核闭环 --------------------

test('完整申请只进入待复核；人工复核通过后重新质控保持通过', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h);
  assert.equal(w.get('application', 'A-1').qc.status, '待复核');
  assert.equal(w.get('application', 'A-1').qc.issues.length, 0);
  assert.equal(w.get('application', 'A-1').qc.review, null);
  await success(w.run('application', ['A-1'], QC));
  assert.equal(w.get('application', 'A-1').qc.status, '待复核');
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: ' ' }, QC, 1), 'NOTE_REQUIRED');
  await rejection(h, () => w.review('application', 'A-1', { decision: '随意', note: '必须明确决定' }, QC, 1), 'DECISION_REQUIRED');
  await success(w.review('application', 'A-1', { decision: '通过', note: '模拟资料齐全，由独立质控员复核。' }, QC, 1));
  const signature = w.get('application', 'A-1').qc.review.signature;
  await success(w.run('application', null, QC));
  assert.equal(w.get('application', 'A-1').qc.status, '通过');
  assert.equal(w.get('application', 'A-1').qc.review.signature, signature);
  assert.deepEqual(plain(w.stats('application').passRate), { numerator: 1, denominator: 1, value: 100 });
});

test('人工意见→整改证据→复核退回→再次提交→通过，保留全部意见/证据/审计', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h);
  await success(w.opinion('application', 'A-1', {
    note: '模拟人工缺陷：需要提供可核对的检查凭据。', needsRectification: true,
    owner: DOCTOR.name, deadline: iso(NOW + DAY)
  }, QC, 1));
  let row = w.get('application', 'A-1');
  assert.equal(row.qc.status, '需整改');
  assert.equal(row.qc.manualIssues.length, 1);
  assert.equal(row.qc.manualIssues[0].addressedVersion, 0);
  await rejection(h, () => w.submitRectification('application', 'A-1', { evidence: ' ' }, DOCTOR, 1), 'EVIDENCE_REQUIRED');
  await success(w.submitRectification('application', 'A-1', { evidence: '模拟报告E-FIRST，可核对检查凭据。' }, DOCTOR, 1));
  row = w.get('application', 'A-1');
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.issues.length, 0);
  assert.equal(row.qc.manualIssues[0].addressedVersion, 1);
  assert.equal(row.qc.submissions.length, 1);
  await success(w.review('application', 'A-1', { decision: '退回', note: '模拟退回：证据需要补充索引页。' }, QC, 1));
  row = w.get('application', 'A-1');
  assert.equal(row.qc.status, '需整改');
  assert.equal(row.qc.review.decision, '退回');
  assert.equal(row.qc.manualIssues.length, 2);
  assert.equal(row.qc.manualIssues[1].addressedVersion, 0);
  assert.ok(w.state().notifications.some(n => n.recordId === 'A-1' && !n.resolvedAt && n.message.startsWith('复核退回：')));
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: '不能直接跳过再次整改' }, QC, 1), 'INVALID_TRANSITION');
  await success(w.submitRectification('application', 'A-1', { evidence: '模拟报告E-SECOND，补齐索引页。' }, DOCTOR, 1));
  row = w.get('application', 'A-1');
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.review, null);
  assert.equal(row.qc.submissions.length, 2);
  assert.ok(row.qc.manualIssues.every(issue => issue.addressedVersion === 1));
  await success(w.review('application', 'A-1', { decision: '通过', note: '索引证据复核齐全。' }, QC, 1));
  row = w.get('application', 'A-1');
  assert.equal(row.qc.status, '通过');
  assert.equal(row.qc.comments.length, 1);
  assert.equal(row.history.length, 1, '无数据修改的证据整改不伪造业务版本');
  assert.ok(w.state().notifications.filter(n => n.recordId === 'A-1').every(n => n.resolvedAt));
  const flowActions = w.state().audit.filter(a => a.recordId === 'A-1' && ['提交质控意见', '提交整改复核', '复核退回', '复核通过'].includes(a.action)).map(a => a.action);
  assert.deepEqual(plain(flowActions), ['提交质控意见', '提交整改复核', '复核退回', '提交整改复核', '复核通过']);
});

test('自动缺项尚未修复时，提交证据失败不能悄悄消除人工缺陷', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { clinicalQuestion: '' });
  await success(w.opinion('application', 'A-1', { note: '人工要求核对资料', needsRectification: true, owner: DOCTOR.name }, QC, 1));
  await rejection(h, () => w.submitRectification('application', 'A-1', { evidence: '仅填写证据，没有补齐必填字段。' }, DOCTOR, 1), 'DEFECTS_REMAIN');
  assert.equal(w.get('application', 'A-1').qc.manualIssues[0].addressedVersion, 0);
  assert.equal(w.get('application', 'A-1').qc.submissions.length, 0);
});

test('普通意见不自动重开已通过记录，标记人工缺陷才重新开启整改', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h);
  await success(w.review('application', 'A-1', { decision: '通过', note: '原始资料已复核' }, QC, 1));
  await success(w.opinion('application', 'A-1', { note: '不带缺陷的普通补充意见' }, DOCTOR, 1));
  assert.equal(w.get('application', 'A-1').qc.status, '通过');
  await rejection(h, () => w.assign('application', 'A-1', { owner: DOCTOR.name, note: '通过后不能直接改责任' }, QC, 1), 'INVALID_TRANSITION');
  await success(w.opinion('application', 'A-1', { note: '新发现人工缺陷，重新整改', needsRectification: true, owner: DOCTOR.name }, QC, 1));
  assert.equal(w.get('application', 'A-1').qc.status, '需整改');
  assert.equal(w.get('application', 'A-1').qc.review, null);
});

// -------------------- 专家确认、跨次差异与签名失效 --------------------

test('结论资料齐全也不能自动合规，未获当前专家确认不可复核通过', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  const row = w.get('conclusion', 'C-1');
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.issues.length, 0);
  assert.equal(row.qc.confirmation, null);
  assert.deepEqual(plain(w.stats('conclusion').complianceRate), { numerator: 0, denominator: 1, value: 0 });
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '自动检查不等于专家确认' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
  await rejection(h, () => w.confirm('C-1', { note: ' ' }, EXPERT, 1), 'NOTE_REQUIRED');
  await approveConclusion(h);
  assert.equal(w.get('conclusion', 'C-1').qc.status, '通过');
  assert.equal(w.get('conclusion', 'C-1').qc.confirmation.actor, EXPERT.name);
  assert.deepEqual(plain(w.stats('conclusion').complianceRate), { numerator: 1, denominator: 1, value: 100 });
  await success(w.run('conclusion', ['C-1'], QC));
  assert.equal(w.get('conclusion', 'C-1').qc.status, '通过');
});

test('专家确认人既要是当前责任人，也必须出现在本次专家名单', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  const outsider = { name: '未参会专家', role: '责任专家' };
  await success(w.assign('conclusion', 'C-1', { owner: outsider.name, note: '模拟指派一个名单外责任人' }, QC, 1));
  await rejection(h, () => w.confirm('C-1', { note: '名单外不应确认' }, outsider, 1), 'EXPERT_NOT_PARTICIPATING');
  await rejection(h, () => w.confirm('C-1', { note: '原责任人已不是当前责任人' }, EXPERT, 1), 'NOT_OWNER');
  await success(w.assign('conclusion', 'C-1', { owner: SECOND_EXPERT.name, note: '改指派名单内专家' }, QC, 1));
  await success(w.confirm('C-1', { note: '模拟名单内当前专家核对完成' }, SECOND_EXPERT, 1));
  await success(w.review('conclusion', 'C-1', { decision: '通过', note: '当前名单内责任专家确认已复核' }, QC, 1));
  assert.equal(w.get('conclusion', 'C-1').qc.confirmation.actor, SECOND_EXPERT.name);
});

test('同患者跨次方案文本差异须填写一致性说明，自动差异不等于临床矛盾', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({
    snapshots: [snapshot()], applications: [application(), application({ id: 'A-2' })],
    conclusions: [conclusion(), conclusion({ id: 'C-2', applicationId: 'A-2', reportId: 'R-2', reportAt: iso(NOW - 3 * HOUR), recommendation: '模拟第二次推荐内容：资料更新后由责任专家重新讨论方案。' })]
  }, QC));
  const comparison = w.consistency('C-2');
  assert.equal(comparison.patientId, 'P-1');
  assert.equal(comparison.records.length, 2);
  assert.equal(comparison.hasDifferences, true);
  assert.equal(comparison.differences.length, 1);
  assert.equal(comparison.differences[0].fromId, 'C-1 v1');
  assert.equal(comparison.differences[0].toId, 'C-2 v1');
  assert.deepEqual(plain(comparison.differences[0].fields.map(f => f.field)), ['recommendation']);
  assert.match(comparison.note, /不等同临床矛盾/);
  assert.ok(w.get('conclusion', 'C-2').qc.advisories.some(a => a.code === 'CONSISTENCY_REVIEW'));
  await rejection(h, () => w.confirm('C-2', { note: '仅方案判断，没有差异说明' }, EXPERT, 1), 'CONSISTENCY_NOTE_REQUIRED');
  await success(w.confirm('C-2', { note: '模拟核对方案与指南适用依据', consistencyNote: '模拟说明：时间和资料更新造成文本差异，已由专家核对。' }, EXPERT, 1));
  await success(w.review('conclusion', 'C-2', { decision: '通过', note: '当前专家确认及差异理由已复核' }, QC, 1));
  assert.deepEqual(plain(w.stats('conclusion').complianceRate), { numerator: 1, denominator: 2, value: 50 });
});

test('不同患者的会诊与文本差异不串入一致性比较，也不使原患者签名失效', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  const signed = plain(w.get('conclusion', 'C-1').qc.confirmation);
  await success(w.importBatch({
    snapshots: [snapshot({ id: 'S-2', patientId: 'P-2' })],
    applications: [application({ id: 'A-2', patientId: 'P-2', snapshotId: 'S-2' })],
    conclusions: [conclusion({ id: 'C-2', applicationId: 'A-2', patientId: 'P-2', snapshotId: 'S-2', reportId: 'R-2', recommendation: '另一患者的模拟文本，禁止与前一患者跨患者比较。' })]
  }, QC));
  assert.equal(w.consistency('C-1').records.length, 1);
  assert.equal(w.consistency('C-1').hasDifferences, false);
  assert.equal(w.get('conclusion', 'C-1').qc.status, '通过');
  assert.deepEqual(plain(w.get('conclusion', 'C-1').qc.confirmation), signed);
  await success(w.confirm('C-2', { note: '不同患者资料独立核对，无跨患者差异说明要求。' }, EXPERT, 1));
});

test('已通过结论修改产生新版本，旧专家签名失效，须证据再提交及版本差异说明', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  const before = plain(w.get('conclusion', 'C-1'));
  await success(w.saveDraft('conclusion', 'C-1', { recommendation: '模拟修改后的具体推荐内容：根据更新资料由专家再次核对。' }, null, EXPERT, 1));
  let row = w.get('conclusion', 'C-1');
  assert.equal(row.version, 2);
  assert.equal(row.history.length, 2);
  assert.equal(row.history[0].data.recommendation, before.data.recommendation);
  assert.equal(row.qc.status, '需整改');
  assert.equal(row.qc.confirmation, null);
  assert.equal(row.qc.review, null);
  assert.notEqual(row.qc.signature, before.qc.signature);
  assert.equal(w.consistency('C-1').hasDifferences, true);
  await rejection(h, () => w.confirm('C-1', { note: '修改后不能跳过证据再提交', consistencyNote: '模拟差异理由' }, EXPERT, 2), 'INVALID_TRANSITION');
  await success(w.submitRectification('conclusion', 'C-1', { evidence: '模拟修改资料及报告索引E-C2。' }, EXPERT, 2));
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '旧专家确认不可用' }, QC, 2), 'EXPERT_CONFIRMATION_REQUIRED');
  await rejection(h, () => w.confirm('C-1', { note: '仅说明方案，不说明版本变化' }, EXPERT, 2), 'CONSISTENCY_NOTE_REQUIRED');
  await success(w.confirm('C-1', { note: '当前资料及方案已核对', consistencyNote: '模拟说明：修改版本补充资料后文本更具体。' }, EXPERT, 2));
  await success(w.review('conclusion', 'C-1', { decision: '通过', note: '当前版本及差异说明复核完成' }, QC, 2));
  row = w.get('conclusion', 'C-1');
  assert.equal(row.qc.status, '通过');
  assert.equal(row.qc.confirmation.version, 2);
  assert.equal(row.qc.review.signature, row.qc.confirmation.signature);
});

test('关联快照补录使结论/申请旧签名失效，但不伪造结论业务修改版本', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  await success(w.review('application', 'A-1', { decision: '通过', note: '模拟申请已复核' }, QC, 1));
  const oldConclusionSignature = w.get('conclusion', 'C-1').qc.signature;
  const oldApplicationSignature = w.get('application', 'A-1').qc.signature;
  await success(w.saveDraft('conclusion', 'C-1', {}, { keyExams: '模拟新核对的关键检查摘要，快照内容已更新。' }, EXPERT, 1));
  const row = w.get('conclusion', 'C-1');
  assert.equal(w.getSnapshot('S-1').version, 2);
  assert.equal(w.getSnapshot('S-1').history.length, 2);
  assert.equal(row.version, 1);
  assert.equal(row.history.length, 1);
  assert.equal(row.qc.status, '需整改');
  assert.equal(row.qc.confirmation, null);
  assert.equal(row.qc.review, null);
  assert.notEqual(row.qc.signature, oldConclusionSignature);
  assert.notEqual(w.get('application', 'A-1').qc.signature, oldApplicationSignature);
  assert.equal(w.get('application', 'A-1').qc.status, '待复核');
  assert.equal(w.get('application', 'A-1').qc.review, null);
  await success(w.submitRectification('conclusion', 'C-1', { evidence: '模拟更新快照S-1 v2核对证据。' }, EXPERT, 1));
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '快照改变不能使用旧确认' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
  await approveConclusion(h);
});

test('上游快照更新同样让已通过结论重新待复核且旧专家确认不可复用', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  await success(w.importBatch({ snapshots: [snapshot({ pathology: '模拟上游更新后的病理摘要。' })] }, QC));
  const row = w.get('conclusion', 'C-1');
  assert.equal(row.version, 1);
  assert.equal(w.getSnapshot('S-1').version, 2);
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.confirmation, null);
  assert.equal(row.qc.review, null);
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '快照更新需专家再确认' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
});

test('关联申请资料版本改变让结论专家确认失效', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  const old = w.get('conclusion', 'C-1').qc.signature;
  await success(w.saveDraft('application', 'A-1', { clinicalQuestion: '模拟申请的临床问题更新，关联背景发生变化。' }, null, DOCTOR, 1));
  const row = w.get('conclusion', 'C-1');
  assert.equal(row.version, 1);
  assert.notEqual(row.qc.signature, old);
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.confirmation, null);
  assert.equal(row.qc.review, null);
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '申请更新后需新确认' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
});

test('同患者新增会诊后旧结论签名失效，跨次差异须重新说明', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  const oldSignature = w.get('conclusion', 'C-1').qc.signature;
  await success(w.importBatch({
    applications: [application({ id: 'A-2' })],
    conclusions: [conclusion({ id: 'C-2', applicationId: 'A-2', reportId: 'R-2', reportAt: iso(NOW - 2 * HOUR), recommendation: '模拟新增会诊记录，根据新资料讨论的另一份具体推荐内容。' })]
  }, QC));
  const row = w.get('conclusion', 'C-1');
  assert.equal(row.qc.status, '待复核');
  assert.notEqual(row.qc.signature, oldSignature);
  assert.equal(row.qc.confirmation, null);
  await rejection(h, () => w.confirm('C-1', { note: '重新说明方案但未写跨次差异理由' }, EXPERT, 1), 'CONSISTENCY_NOTE_REQUIRED');
});

test('规则版本发布使申请复核与结论专家签名失效，同规则幂等配置不破坏新签名', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await approveConclusion(h);
  await success(w.review('application', 'A-1', { decision: '通过', note: '申请资料已复核' }, QC, 1));
  const old = w.get('conclusion', 'C-1').qc.signature;
  const out = await success(w.configure(rules(h, { minConclusionChars: 11 }), QC));
  assert.equal(out.ruleVersion, 2);
  const row = w.get('conclusion', 'C-1');
  assert.equal(row.version, 1);
  assert.notEqual(row.qc.signature, old);
  assert.equal(row.qc.ruleVersion, 2);
  assert.equal(row.qc.status, '待复核');
  assert.equal(row.qc.confirmation, null);
  assert.equal(row.qc.review, null);
  assert.equal(w.get('application', 'A-1').qc.status, '待复核');
  assert.equal(w.get('application', 'A-1').qc.review, null);
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '规则更新不能复用旧确认' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
  await approveConclusion(h);
  assert.equal(w.get('conclusion', 'C-1').qc.confirmation.ruleVersion, 2);
  const before = checkpoint(h);
  assert.equal((await success(w.configure(rules(h), QC))).unchanged, true);
  unchanged(h, before);
});

test('待复核结论更换责任专家清除原确认，新责任专家需重新确认', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await success(w.confirm('C-1', { note: '原责任专家已确认模拟资料' }, EXPERT, 1));
  await success(w.assign('conclusion', 'C-1', { owner: SECOND_EXPERT.name, note: '责任交接给另一参会专家' }, QC, 1));
  assert.equal(w.get('conclusion', 'C-1').qc.confirmation, null);
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '原责任专家确认不匹配新责任人' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
  await success(w.confirm('C-1', { note: '新责任专家核对并确认模拟依据' }, SECOND_EXPERT, 1));
  await success(w.review('conclusion', 'C-1', { decision: '通过', note: '新责任专家确认已复核' }, QC, 1));
});

// -------------------- 确定性时钟、48h边界与有效时间分母 --------------------

for (const [name, elapsedMs, overdue] of [
  ['48h前1ms', 48 * HOUR - 1, false], ['正好48h', 48 * HOUR, false], ['48h后1ms', 48 * HOUR + 1, true]
]) {
  test('未完成申请超时边界：' + name, async () => {
    const h = harness(), w = h.workflow;
    await seedApplication(h, { requestedAt: iso(NOW - elapsedMs) });
    const row = w.get('application', 'A-1');
    assert.equal(row.elapsedHours, elapsedMs / HOUR);
    assert.equal(row.completedAt, '');
    assert.equal(row.isOverdue, overdue);
    assert.equal(row.isLate, overdue);
    assert.equal(hasCode(row, 'TIMEOUT_PENDING'), overdue);
    assert.deepEqual(plain(w.stats('application').timeoutRate), { numerator: overdue ? 1 : 0, denominator: 1, value: overdue ? 100 : 0 });
  });
}

for (const hours of [48, 60]) {
  test('有效完成时间停止计时：' + hours + 'h完成，历史超时保留但无未完成超时', async () => {
    const h = harness(), w = h.workflow;
    const start = NOW - 72 * HOUR, end = start + hours * HOUR;
    await seedApplication(h, { requestedAt: iso(start), consultationStatus: '已完成', completedAt: iso(end) });
    await success(w.review('application', 'A-1', { decision: '通过', note: '完整完成凭据已复核' }, QC, 1));
    h.setNow(NOW + 366 * DAY);
    const row = w.get('application', 'A-1');
    assert.equal(row.elapsedHours, hours);
    assert.equal(row.completedAt, iso(end));
    assert.equal(row.isOverdue, false);
    assert.equal(row.isLate, hours > 48);
    assert.equal(hasCode(row, 'TIMEOUT_PENDING'), false);
    assert.equal(row.qc.status, '通过');
    assert.deepEqual(plain(w.stats('application').timeoutRate), { numerator: hours > 48 ? 1 : 0, denominator: 1, value: hours > 48 ? 100 : 0 });
  });
}

test('同患者有效关联报告也停止待会诊申请计时，历史超时仍进入分子', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h, { reportAt: iso(NOW - 12 * HOUR) }, { requestedAt: iso(NOW - 72 * HOUR) });
  h.setNow(NOW + 200 * DAY);
  const row = w.get('application', 'A-1');
  assert.equal(row.data.consultationStatus, '待会诊');
  assert.equal(row.completedAt, iso(NOW - 12 * HOUR));
  assert.equal(row.elapsedHours, 60);
  assert.equal(row.isOverdue, false);
  assert.equal(row.isLate, true);
  assert.equal(hasCode(row, 'TIMEOUT_PENDING'), false);
});

test('完成耗时取有效完成凭据最早时间，忽略未来/倒序/跨患者报告', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({
    snapshots: [snapshot()], applications: [application({ requestedAt: iso(NOW - 80 * HOUR), consultationStatus: '已完成', completedAt: iso(NOW - 20 * HOUR) })],
    conclusions: [
      conclusion({ id: 'C-EARLIEST', reportAt: iso(NOW - 30 * HOUR) }),
      conclusion({ id: 'C-FUTURE', reportAt: iso(NOW + HOUR) }),
      conclusion({ id: 'C-BEFORE', reportAt: iso(NOW - 81 * HOUR) }),
      conclusion({ id: 'C-WRONG-PATIENT', patientId: 'P-OTHER', reportAt: iso(NOW - 70 * HOUR) }),
      conclusion({ id: 'C-INVALID', reportAt: '不是日期' })
    ]
  }, QC));
  const row = w.get('application', 'A-1');
  assert.equal(row.completedAt, iso(NOW - 30 * HOUR));
  assert.equal(row.elapsedHours, 50);
  assert.equal(row.isOverdue, false);
  assert.equal(row.isLate, true);
});

for (const requestedAt of [
  '2026-02-29T10:00:00+08:00', '2026-04-31T10:00:00+08:00', '2026-11-13T24:00:00+08:00',
  '2026-11-13T10:60:00+08:00', '2026-11-13T10:00:60+08:00', '2026-11-13',
  'not-a-date', '2026-11-13T10:00:00+99:00', iso(NOW + 1)
]) {
  test('无效/未来申请时间不算超时且排除时限分母：' + requestedAt, async () => {
    const h = harness(), w = h.workflow;
    await seedApplication(h, { requestedAt });
    const row = w.get('application', 'A-1');
    assert.ok(hasCode(row, 'INVALID_requestedAt'));
    assert.equal(row.elapsedHours, null);
    assert.equal(row.isOverdue, false);
    assert.equal(row.isLate, false);
    assert.equal(hasCode(row, 'TIMEOUT_PENDING'), false);
    assert.deepEqual(plain(w.stats('application').timeoutRate), { numerator: 0, denominator: 0, value: null });
  });
}

test('未注明时区的完整时间按北京时间+08:00解释，不受宿主时区影响', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { requestedAt: '2026-11-13T04:00:00', consultationStatus: '已完成', completedAt: '2026-11-13 10:00:00' });
  const row = w.get('application', 'A-1');
  assert.equal(row.elapsedHours, 6);
  assert.equal(row.completedAt, '2026-11-13T02:00:00.000Z');
  assert.equal(row.qc.issues.length, 0);
});

for (const [name, patch, expected] of [
  ['未来完成时间', { consultationStatus: '已完成', completedAt: iso(NOW + HOUR) }, ['INVALID_completedAt', 'COMPLETION_MISSING']],
  ['无效完成日期', { consultationStatus: '已完成', completedAt: '2026-02-29T10:00:00+08:00' }, ['INVALID_completedAt', 'COMPLETION_MISSING']],
  ['完成早于申请', { consultationStatus: '已完成', completedAt: iso(NOW - 13 * HOUR) }, ['COMPLETION_ORDER', 'COMPLETION_MISSING']],
  ['完成但无凭据', { consultationStatus: '已完成', completedAt: '' }, ['COMPLETION_MISSING']]
]) {
  test('完成凭据时间异常：' + name, async () => {
    const h = harness(), w = h.workflow;
    await seedApplication(h, patch);
    const row = w.get('application', 'A-1');
    expected.forEach(code => assert.ok(hasCode(row, code), code));
    assert.equal(row.completedAt, '');
    assert.equal(row.qc.status, '需整改');
  });
}

for (const reportAt of ['2026-02-29T10:00:00+08:00', iso(NOW + HOUR)]) {
  test('无效/未来报告不能作为申请完成时间：' + reportAt, async () => {
    const h = harness(), w = h.workflow;
    await seedConclusion(h, { reportAt }, { requestedAt: iso(NOW - 49 * HOUR) });
    assert.ok(hasCode(w.get('conclusion', 'C-1'), 'INVALID_reportAt'));
    assert.equal(w.get('application', 'A-1').completedAt, '');
    assert.equal(w.get('application', 'A-1').isOverdue, true);
  });
}

for (const capturedAt of ['2026-02-29T10:00:00+08:00', iso(NOW + 1)]) {
  test('无效/未来快照时间阻断申请和结论：' + capturedAt, async () => {
    const h = harness(), w = h.workflow;
    await seedConclusion(h, {}, {}, { capturedAt });
    assert.ok(hasCode(w.get('application', 'A-1'), 'SNAPSHOT_TIME'));
    assert.ok(hasCode(w.get('conclusion', 'C-1'), 'SNAPSHOT_TIME'));
  });
}

test('时钟跨过阈值后读视图实时呈现超时，旧待复核记录不可越过重新检查通过', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { requestedAt: iso(NOW - 47 * HOUR) });
  assert.equal(w.get('application', 'A-1').qc.status, '待复核');
  h.setNow(NOW + 2 * HOUR);
  assert.equal(w.get('application', 'A-1').qc.status, '需整改');
  assert.equal(w.get('application', 'A-1').isOverdue, true);
  assert.equal(h.persisted().applications[0].qc.status, '待复核', '只读视图不能偷偷写存储');
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: '已越过48小时，重新检查应阻断' }, QC, 1), 'DEFECTS_REMAIN');
});

// -------------------- 存储回滚、原串冲突、版本冲突 --------------------

const failedWriteCases = [
  ['importBatch', null, h => h.workflow.importBatch({ applications: [application({ id: 'A-NEW' })] }, QC)],
  ['run', null, h => h.workflow.run('application', ['A-1'], QC)],
  ['opinion', null, h => h.workflow.opinion('application', 'A-1', { note: '存储失败的模拟意见' }, QC, 1)],
  ['assign', null, h => h.workflow.assign('application', 'A-1', { owner: '新指派医生', note: '存储失败的模拟指派' }, QC, 1)],
  ['saveDraft及快照', null, h => h.workflow.saveDraft('application', 'A-1', { clinicalQuestion: '存储失败时不能留下新临床问题。' }, { pathology: '存储失败时不能留下新快照。' }, DOCTOR, 1)],
  ['submitRectification', async h => success(h.workflow.opinion('application', 'A-1', { note: '预先建立人工整改问题', needsRectification: true, owner: DOCTOR.name }, QC, 1)), h => h.workflow.submitRectification('application', 'A-1', { evidence: '模拟整改证据，提交存储失败。' }, DOCTOR, 1)],
  ['confirm', null, h => h.workflow.confirm('C-1', { note: '存储失败时不能留下专家确认' }, EXPERT, 1)],
  ['review', null, h => h.workflow.review('application', 'A-1', { decision: '通过', note: '存储失败时不能留下复核通过' }, QC, 1)],
  ['configure', null, h => h.workflow.configure(rules(h, { timeoutHours: 47 }), QC)],
  ['acknowledge', null, h => h.workflow.acknowledge(h.workflow.state().notifications[0].id, QC)],
  ['exportReport', null, h => h.workflow.exportReport('application', {}, QC)],
  ['exportConsistency', null, h => h.workflow.exportConsistency('C-1', QC)],
  ['exportArchive', null, h => h.workflow.exportArchive(QC)]
];

for (const [name, prepare, operation] of failedWriteCases) {
  test('localStorage写失败无数据/历史/通知/审计或提交日志变化：' + name, async () => {
    const h = harness();
    await seedConclusion(h);
    if (prepare) await prepare(h);
    const attempts = h.storage.calls.writes;
    h.storage.failWrites();
    const result = await rejection(h, () => operation(h), 'STORAGE_WRITE_FAILED');
    assert.match(result.error, /未改变记录或流程/);
    assert.equal(h.storage.calls.writes, attempts + 1, '确实触发setItem失败，不能只测试前置拒绝');
    h.storage.failWrites(false);
    await success(operation(h));
    assert.equal(h.storage.calls.writes, attempts + 2, '恢复存储后同一操作可以正常重试');
  });
}

test('首次加载写失败保持完全空态，无初次加载及批次审计泄漏', async () => {
  const h = harness(), w = h.workflow;
  h.storage.failWrites();
  await rejection(h, () => w.importBatch({ snapshots: [snapshot()], applications: [application()] }, QC), 'STORAGE_WRITE_FAILED');
  assert.equal(w.state().applications.length, 0);
  assert.equal(w.state().snapshots.length, 0);
  assert.equal(w.state().audit.length, 0);
  assert.equal(w.state().notifications.length, 0);
  assert.equal(w.status().revision, 0);
  assert.equal(h.storage.raw(), null);
  h.storage.failWrites(false);
  await seedApplication(h);
  assert.equal(w.state().applications.length, 1);
  assert.equal(w.state().audit.filter(a => a.action === '首次加载').length, 2);
});

test('损坏持久化JSON停止写入而不是覆盖原串，刷新恢复后才允许加载', async () => {
  const storage = memoryStorage();
  storage.replaceRaw('{broken-original-storage');
  const h = harness({ storage }), w = h.workflow;
  assert.match(w.status().error, /读取本地MDT数据失败/);
  await rejection(h, () => w.importBatch({ applications: [application()] }, QC), 'STORAGE_UNAVAILABLE');
  assert.equal(storage.raw(), '{broken-original-storage');
  assert.equal(storage.calls.writes, 0);
  storage.replaceRaw(null);
  assert.equal(w.refresh().ok, true);
  await seedApplication(h);
});

test('存储读取失败后禁写，不能覆写最后一次成功读取的数据', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h);
  h.storage.failReads();
  assert.equal(w.refresh().ok, false);
  await rejection(h, () => w.run('application', ['A-1'], QC), 'STORAGE_UNAVAILABLE');
  h.storage.failReads(false);
  assert.equal(w.refresh().ok, true);
  await success(w.run('application', ['A-1'], QC));
});

test('多个VM标签共享localStorage，其他标签写入后旧标签拒绝覆盖直到刷新', async () => {
  const storage = memoryStorage();
  const first = harness({ storage }), second = harness({ storage });
  await seedApplication(first);
  await rejection(second, () => second.workflow.importBatch({ applications: [application({ id: 'A-2' })] }, QC), 'STORAGE_CONFLICT');
  assert.equal(second.workflow.status().revision, 0);
  assert.equal(second.workflow.refresh().ok, true);
  await success(second.workflow.importBatch({ applications: [application({ id: 'A-2' })] }, QC));
  await rejection(first, () => first.workflow.run('application', ['A-1'], QC), 'STORAGE_CONFLICT');
  assert.equal(first.workflow.refresh().ok, true);
  assert.deepEqual(plain(first.workflow.state()), plain(second.workflow.state()));
});

test('即使同revision且JSON语义相同，仅存储原串格式变化也必须检测冲突', async () => {
  const storage = memoryStorage(), h = harness({ storage });
  await seedApplication(h);
  const otherTab = harness({ storage });
  const original = storage.raw(), value = JSON.parse(original);
  storage.replaceRaw(JSON.stringify(value, null, 2));
  assert.notEqual(storage.raw(), original);
  assert.deepEqual(JSON.parse(storage.raw()), value);
  assert.equal(JSON.parse(storage.raw()).revision, h.workflow.status().revision);
  await rejection(h, () => h.workflow.run('application', ['A-1'], QC), 'STORAGE_CONFLICT');
  await rejection(otherTab, () => otherTab.workflow.opinion('application', 'A-1', { note: '旧原串不应覆盖新原串' }, QC, 1), 'STORAGE_CONFLICT');
  assert.equal(h.workflow.refresh().ok, true);
  await success(h.workflow.run('application', ['A-1'], QC));
});

test('模拟Web Locks串行化两标签写入：仅一批成功，另一批明确冲突不丢数据', async () => {
  const storage = memoryStorage();
  let tail = Promise.resolve();
  const requested = [];
  const locks = {
    request(name, callback) {
      requested.push(name);
      const next = tail.then(callback);
      tail = next.catch(() => {});
      return next;
    }
  };
  const first = harness({ storage, locks }), second = harness({ storage, locks });
  const results = await Promise.all([
    first.workflow.importBatch({ applications: [application({ id: 'A-FIRST' })] }, QC),
    second.workflow.importBatch({ applications: [application({ id: 'A-SECOND' })] }, QC)
  ]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(results.filter(r => r.code === 'STORAGE_CONFLICT').length, 1);
  assert.deepEqual(requested, [KEY + '.write', KEY + '.write']);
  assert.equal(storage.calls.writes, 1);
  assert.equal(JSON.parse(storage.raw()).applications.length, 1);
  assert.equal(second.workflow.refresh().ok, true);
  assert.equal(second.workflow.state().applications[0].id, 'A-FIRST');
});

test('Web Locks取得失败明确返回LOCK_FAILED，不执行事务或写提交日志', async () => {
  const locks = { request() { return Promise.reject(new Error('模拟锁不可用')); } };
  const h = harness({ locks });
  await rejection(h, () => h.workflow.importBatch({ applications: [application()] }, QC), 'LOCK_FAILED', false);
  assert.equal(h.storage.calls.writes, 0);
});

const staleVersionCases = [
  ['saveDraft申请', h => h.workflow.saveDraft('application', 'A-1', { urgency: '紧急' }, null, DOCTOR, 1)],
  ['opinion申请', h => h.workflow.opinion('application', 'A-1', { note: '过期表单意见' }, QC, 1)],
  ['assign申请', h => h.workflow.assign('application', 'A-1', { owner: DOCTOR.name, note: '过期表单责任指派' }, QC, 1)],
  ['submitRectification申请', h => h.workflow.submitRectification('application', 'A-1', { evidence: '过期表单证据' }, DOCTOR, 1)],
  ['confirm结论', h => h.workflow.confirm('C-1', { note: '过期结论版本确认' }, EXPERT, 1)],
  ['review结论', h => h.workflow.review('conclusion', 'C-1', { decision: '通过', note: '过期结论版本复核' }, QC, 1)]
];

for (const [name, operation] of staleVersionCases) {
  test('业务记录版本冲突拒绝旧表单：' + name, async () => {
    const h = harness();
    await seedConclusion(h);
    await success(h.workflow.importBatch({
      applications: [application({ clinicalQuestion: '上游已经修改的模拟申请摘要。' })],
      conclusions: [conclusion({ recommendation: '上游已经修改的模拟具体推荐内容，须重新核对。' })]
    }, QC));
    assert.equal(h.workflow.get('application', 'A-1').version, 2);
    assert.equal(h.workflow.get('conclusion', 'C-1').version, 2);
    await rejection(h, () => operation(h), 'VERSION_CONFLICT');
  });
}

test('申请报表分母含历史超时但排除无效时间，超时清单仅当前未完成', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({ snapshots: [snapshot()], applications: [
    application({ id: 'A-OK' }),
    application({ id: 'A-LATE', requestedAt: iso(NOW - 60 * HOUR), consultationStatus: '已完成', completedAt: iso(NOW - HOUR) }),
    application({ id: 'A-OVERDUE', requestedAt: iso(NOW - 49 * HOUR) }),
    application({ id: 'A-INVALID', requestedAt: 'not-a-date' })
  ] }, QC));
  await success(w.review('application', 'A-OK', { decision: '通过', note: '资料审核通过' }, QC, 1));
  const s = plain(w.stats('application'));
  assert.deepEqual(s.passRate, { numerator: 1, denominator: 4, value: 25 });
  assert.deepEqual(s.timeoutRate, { numerator: 2, denominator: 3, value: 66.7 });
  assert.equal(s.overdue, 1);
  assert.deepEqual(plain(w.list('application', { onlyOverdue: true })).map(r => r.id), ['A-OVERDUE']);
  const out = await success(w.exportReport('application', {}, QC));
  const rows = parseCsv(out.csv), header = rows.find(r => r[0] === 'MDT申请ID');
  assert.ok(header.includes('审计轨迹'));
  assert.ok(header.includes('修改版本轨迹'));
  assert.equal(out.count, 4);
  assert.deepEqual(out.summary.timeoutRate, s.timeoutRate);
  assert.ok(w.state().audit.some(a => a.action === '导出质控报表'));
});

test('结论合规分母不包含假确认，专家参与只计算实际次数', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  const before = plain(w.stats('conclusion'));
  assert.deepEqual(before.complianceRate, { numerator: 0, denominator: 1, value: 0 });
  assert.deepEqual(before.expertParticipation, [{ name: EXPERT.name, count: 1 }, { name: SECOND_EXPERT.name, count: 1 }]);
  await approveConclusion(h);
  assert.deepEqual(plain(w.stats('conclusion').complianceRate), { numerator: 1, denominator: 1, value: 100 });
  const exported = await success(w.exportReport('conclusion', { search: 'C-1' }, QC));
  assert.equal(exported.count, 1);
  assert.match(exported.csv, /待确认不计合规/);
  assert.match(exported.csv, /不能作参与率/);
  const archive = await success(w.exportArchive(QC));
  assert.equal(JSON.parse(archive.json).revision, w.status().revision);
  assert.ok(JSON.parse(archive.json).audit.some(x => x.action === '导出审计归档'));
});

test('导出CSV引用与换行完整，公式注入被前置单引号', async () => {
  const h = harness(), w = h.workflow;
  const id = '=HYPERLINK("https://bad.example","click")';
  const note = ' +SUM(1,2)\n"模拟意见"';
  await seedApplication(h, { id, clinicalQuestion: note });
  const out = await success(w.exportReport('application', {}, QC));
  const rows = parseCsv(out.csv), headerIndex = rows.findIndex(r => r[0] === 'MDT申请ID');
  const header = rows[headerIndex], row = rows[headerIndex + 1];
  assert.equal(row[0], "'" + id);
  assert.equal(row[header.indexOf('临床问题摘要')], "'" + note.trim());
  assert.equal(row.length, header.length);
  assert.equal(JSON.parse(row[header.indexOf('修改版本轨迹')])[0].version, 1);
});

test('导出筛选是全量匹配而非分页，日期按北京时间包含结束日', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({ snapshots: [snapshot()], applications: [
    application({ id: 'A-PREV', requestedAt: '2026-11-12T23:59:59+08:00' }),
    application({ id: 'A-TODAY', requestedAt: '2026-11-13T00:00:00+08:00' }),
    ...Array.from({ length: 12 }, (_, i) => application({ id: 'A-PAGE-' + i, requestedAt: '2026-11-13T10:00:00+08:00' }))
  ] }, QC));
  const out = await success(w.exportReport('application', { from: '2026-11-13', to: '2026-11-13' }, QC));
  assert.equal(out.count, 13);
  assert.equal(out.summary.total, 13);
  assert.equal(w.list('application', { search: 'A-PREV', from: '2026-11-13' }).length, 0);
});

test('角色与责任人守卫阻止越权，复核不得为同一责任人', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await rejection(h, () => w.importBatch({ applications: [application({ id: 'OTHER' })] }, DOCTOR), 'FORBIDDEN');
  await rejection(h, () => w.configure(rules(h), EXPERT), 'FORBIDDEN');
  await rejection(h, () => w.run('application', ['A-1'], DOCTOR), 'FORBIDDEN');
  await rejection(h, () => w.saveDraft('application', 'A-1', { urgency: '紧急' }, null, QC, 1), 'FORBIDDEN');
  await rejection(h, () => w.saveDraft('application', 'A-1', { urgency: '紧急' }, null, { name: '其他医生', role: '责任医生' }, 1), 'NOT_OWNER');
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: '越权复核' }, DOCTOR, 1), 'FORBIDDEN');
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: '自己复核' }, { name: DOCTOR.name, role: '质控员' }, 1), 'SELF_REVIEW');
  await rejection(h, () => w.confirm('C-1', { note: '假专家确认' }, QC, 1), 'FORBIDDEN');
  await rejection(h, () => w.opinion('application', 'A-1', { note: '他人的意见' }, { name: '其他医生', role: '责任医生' }, 1), 'NOT_OWNER');
  await rejection(h, () => w.importBatch({ applications: [application({ id: 'NO-ACTOR' })] }, { name: '', role: '质控员' }), 'IDENTITY_REQUIRED');
});

test('缺少意见、证据或有效期限时保持流程不变', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h);
  await rejection(h, () => w.opinion('application', 'A-1', { note: ' ' }, QC, 1), 'NOTE_REQUIRED');
  await rejection(h, () => w.assign('application', 'A-1', { note: '调整', deadline: iso(NOW - 1) }, QC, 1), 'DEADLINE_INVALID');
  await rejection(h, () => w.confirm('C-1', { note: '' }, EXPERT, 1), 'NOTE_REQUIRED');
  await rejection(h, () => w.review('application', 'A-1', { decision: '通过', note: '' }, QC, 1), 'NOTE_REQUIRED');
  await success(w.opinion('application', 'A-1', { note: '补充真实核对说明', needsRectification: true }, QC, 1));
  await rejection(h, () => w.submitRectification('application', 'A-1', { evidence: '' }, DOCTOR, 1), 'EVIDENCE_REQUIRED');
});

test('上游确认本地补录需保存新基线，不增加资料版本或破坏审签', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { clinicalQuestion: '' });
  const local = '本地补充的临床问题与影像核对摘要';
  await success(w.saveDraft('application', 'A-1', { clinicalQuestion: local }, null, DOCTOR, 1));
  await success(w.submitRectification('application', 'A-1', { evidence: '补录问题描述及检查依据' }, DOCTOR, 2));
  await success(w.review('application', 'A-1', { decision: '通过', note: '资料核实完成' }, QC, 2));
  const before = plain(w.get('application', 'A-1'));
  await success(w.importBatch({ applications: [application({ clinicalQuestion: local })] }, QC));
  const synced = w.get('application', 'A-1');
  assert.equal(synced.version, 2);
  assert.equal(synced.qc.status, '通过');
  assert.deepEqual(plain(synced.qc.review), before.qc.review);
  assert.equal(synced.importedData.clinicalQuestion, local);
  assert.ok(w.state().audit.some(a => a.action === '源数据对齐'));
  const afterReload = harness({ storage: h.storage });
  assert.equal(afterReload.workflow.get('application', 'A-1').importedData.clinicalQuestion, local);
  await success(afterReload.workflow.importBatch({ applications: [application({ clinicalQuestion: '上游后续更新的临床问题摘要' })] }, QC));
  assert.equal(afterReload.workflow.get('application', 'A-1').version, 3);
});

for (const [label, corrupt] of [
  ['缺少白名单配置', s => delete s.config.allowedDepartments],
  ['缺少意见数组', s => delete s.applications[0].qc.comments],
  ['错误快照列表类型', s => s.snapshots[0].data.imageLinks = 'not-an-array']
]) test('残缺存储安全停写且保留原串：' + label, async () => {
  const h = harness();
  await seedApplication(h);
  const broken = h.persisted(); corrupt(broken);
  const raw = JSON.stringify(broken); h.storage.replaceRaw(raw);
  const restored = harness({ storage: h.storage });
  assert.match(restored.workflow.status().error, /结构损坏/);
  const result = await restored.workflow.importBatch({ applications: [application({ id: 'NEXT' })] }, QC);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'STORAGE_UNAVAILABLE');
  assert.equal(h.storage.raw(), raw);
});

test('MDT工作台并入「MDT指标统计」单一入口，旧 id 重定向且菜单不重复', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
  const menuBlock = app.match(/const menuData=\[[\s\S]*?\r?\n\];/);
  assert.ok(menuBlock, '从实际应用读取菜单声明');
  const menu = vm.runInNewContext(menuBlock[0] + '\nmenuData');
  const group = menu.find(item => item.id === 'quality-control');
  assert.ok(group);
  for (const [id, label] of [['tq-workbench', 'TNM分期质控'], ['qc-mdt', 'MDT指标统计']]) {
    const item = group.children.find(row => row.id === id);
    assert.ok(item, id + ' 必须是质控管理的直接入口');
    assert.equal(item.label, label);
    assert.equal(item.children, undefined, id + ' 不能再有三级子目录');
  }
  assert.ok(!group.children.some(row => row.id === 'mdt-qc' || row.id === 'qc-tnm'), 'MDT工作台不再单独占菜单（已并入 qc-mdt 页签）');
  assert.equal(group.children.filter(row => row.label === 'MDT质控').length, 0, '不残留与页签重名的菜单项');
  /* 旧入口重定向：qc-tnm / mdt-qc → qc-mdt（LEGACY_MAP）。
     提取后逐行解析 '旧id': '新id' 对，避免整体 eval 被注释残段绊倒。 */
  const legacy = app.match(/LEGACY_MAP\s*=\s*\{[\s\S]*?\};/);
  assert.ok(legacy, 'LEGACY_MAP 存在');
  const pairs = {};
  const re = /'([\w-]+)'\s*:\s*'([\w-]+)'/g;
  let mm;
  while ((mm = re.exec(legacy[0]))) pairs[mm[1]] = mm[2];
  assert.equal(pairs['qc-tnm'], 'qc-mdt', '旧 qc-tnm 重定向到 qc-mdt');
  assert.equal(pairs['mdt-qc'], 'qc-mdt', '旧 mdt-qc 重定向到 qc-mdt');
  assert.ok(app.includes("qc-mdt.js?v=20261208"), 'qc-mdt.js 缓存版本已更新（单页三段渲染层）');
  /* 2026-12-08：旧工作台（qc-mdt-workflow.js + mdt-qc.js）是另一套演示数据，
     页面不再加载 —— 同一页出现两套互不相干的记录本身就是缺陷。 */
  assert.equal(/<script src="mdt-qc\.js/.test(app), false, 'mdt-qc.js 不再加载（工作台已下线）');
  assert.equal(/<script src="qc-mdt-workflow\.js/.test(app), false, 'qc-mdt-workflow.js 不再加载');
  assert.ok(app.includes("qc-mdt-data.js?v=20261208"), 'qc-mdt-data.js 版本已更新（质控留痕写进数据层）');
});

test('MDT功能点融合：质控处置做在病例详情页，读写同一批病例（不再拼接第二套数据）', () => {
  const src = fs.readFileSync(path.join(__dirname, 'qc-mdt.js'), 'utf8');
  const data = fs.readFileSync(path.join(__dirname, 'qc-mdt-data.js'), 'utf8');
  assert.equal(/data-qc="mdt:tab:'/.test(src), false, '不再渲染页签按钮（旧 mdt:tab 动作仅作深链兼容）');
  for (const key of ['stats', 'todo', 'report']) {
    assert.ok(src.includes("{ key: '" + key + "'"), '锚点条含 ' + key + ' 段');
    assert.ok(src.includes("data-qc=\"mdt:sec:' + s.key"), '锚点动作由分段 key 拼出');
    assert.ok(src.includes("id=\"mdt-sec-' + key"), key + ' 段容器按 key 生成');
  }
  assert.equal(/mdtTabs\(\)/.test(src), false, '页签渲染函数已移除');
  /* 关键：②③段必须读同一批病例，不能再走 window.MDTC 那套独立工作流 */
  assert.equal(/window\.MDTC/.test(src), false, '不再引用旧工作台（MDTC）');
  assert.ok(src.includes('M.reviewQueues('), '②待办段按质控状态分组取同一批病例');
  assert.ok(src.includes('M.reviewStats('), '③报表段用同一批病例算通过率/超时率');
  /* 质控动作必须在病例详情页内，不能只有只读展示 */
  for (const act of ['mdt:qc:opinion:', 'mdt:qc:assign:', 'mdt:qc:rectify:', 'mdt:qc:pass:', 'mdt:qc:return:']) {
    assert.ok(src.includes(act), '详情页提供处置动作 ' + act);
  }
  assert.ok(src.includes('M.submitOpinion(') && src.includes('M.assignOwner(') &&
    src.includes('M.submitRectification(') && src.includes('M.reviewCase('), '四个处置动作都写回数据层');
  assert.ok(src.includes('M.reviewExport('), '导出与页面统计同源');
  /* 数据层必须真的可写：留痕按病例 key 落库，而不是造数据时写死 */
  for (const fn of ['function reviewOf(', 'function submitOpinion(', 'function assignOwner(',
    'function submitRectification(', 'function reviewCase(']) {
    assert.ok(data.includes(fn), '数据层实现 ' + fn);
  }
  assert.ok(data.includes("var REVIEW_KEY = 'jx.mdt.review.v1'"), '留痕持久化到 localStorage');
  /* 状态机不能被绕过：只有待复核能复核，只有需整改能提交整改 */
  assert.ok(data.includes("if (rv.status !== '待复核')"), '复核有状态门禁');
  assert.ok(data.includes("if (rv.status !== '需整改')"), '整改提交有状态门禁');
  /* 分段滚动必须带吸顶偏移，否则锚点会滚到页头被导航条压住 */
  assert.ok(src.includes('scroll-margin-top'), '分段容器需保留 scroll-margin-top 吸顶补偿');
});

test('影像URL按数组或换行解析，查询参数的逗号和分号不会拆成假链接', async () => {
  const first = 'https://pacs.example.test/wado?frames=1,2&token=a;b';
  const second = 'https://pacs.example.test/series/2?filter=one,two';
  for (const [imageLinks, expected, chinese] of [
    [first, [first], false], [[first, second], [first, second], false],
    [first + '\r\n' + second + '\n' + first, [first, second], true]
  ]) {
    const h = harness(), w = h.workflow, sn = snapshot({ imageLinks });
    if (chinese) { delete sn.imageLinks; sn['影像链接'] = imageLinks; }
    await success(w.importBatch({ snapshots: [sn], applications: [application()], conclusions: [conclusion()] }, QC));
    assert.deepEqual(plain(w.getSnapshot('S-1').data.imageLinks), expected);
    assert.equal(hasCode(w.get('application', 'A-1'), 'IMAGE_URL'), false);
    assert.equal(hasCode(w.get('conclusion', 'C-1'), 'IMAGE_URL'), false);
    await success(w.saveDraft('conclusion', 'C-1', {}, { imageLinks: second + '\n' + first }, EXPERT, 1));
    assert.deepEqual(plain(w.getSnapshot('S-1').data.imageLinks), [second, first]);
    assert.equal(hasCode(w.get('conclusion', 'C-1'), 'IMAGE_URL'), false);
  }
});

test('动态超时自动落账：48小时边界不写入，超过后原通过记录有责任期限、通知与审计', async () => {
  const h = harness(), w = h.workflow;
  assert.equal(typeof w.checkTimeouts, 'function', '必须有复用现有事务的自动超时入口');
  await seedApplication(h, { requestedAt: iso(NOW - 47 * HOUR) });
  await success(w.review('application', 'A-1', { decision: '通过', note: '47小时尚未会诊但资料完整' }, QC, 1));
  h.setNow(NOW + HOUR);
  const atBoundary = checkpoint(h);
  assert.equal((await success(w.checkTimeouts())).checked, 0);
  unchanged(h, atBoundary);
  h.setNow(NOW + HOUR + 1);
  assert.equal((await success(w.checkTimeouts())).checked, 1);
  const row = w.get('application', 'A-1'), persisted = h.persisted().applications[0];
  assert.equal(persisted.qc.status, '需整改');
  assert.equal(row.qc.owner, DOCTOR.name);
  assert.ok(Date.parse(row.qc.deadline) > NOW + HOUR + 1);
  assert.equal(persisted.qc.review, null, '新超时不能保留可复用的旧通过确认');
  assert.equal(row.version, 1, '自动落账不伪造资料修改版本');
  assert.ok(w.state().notifications.some(n => n.recordId === 'A-1' && n.owner === DOCTOR.name && !n.resolvedAt && n.message.includes('48')));
  assert.ok(w.state().audit.some(a => a.recordId === 'A-1' && a.action === '超时自动质控' && a.fromStatus === '通过' && a.toStatus === '需整改'));
  const after = checkpoint(h);
  assert.equal((await success(w.checkTimeouts())).checked, 0);
  unchanged(h, after);
  const reloaded = harness({ storage: h.storage, now: NOW + 2 * HOUR });
  assert.equal(reloaded.workflow.get('application', 'A-1').qc.status, '需整改');
  assert.equal(reloaded.persisted().notifications.length, h.persisted().notifications.length);
});

test('自动超时落账写失败时全部回滚，恢复存储后可重试且不重复通知', async () => {
  const h = harness(), w = h.workflow;
  await seedApplication(h, { requestedAt: iso(NOW - 47 * HOUR) });
  await success(w.review('application', 'A-1', { decision: '通过', note: '资料已复核' }, QC, 1));
  h.setNow(NOW + 2 * HOUR);
  h.storage.failWrites();
  await rejection(h, () => w.checkTimeouts(), 'STORAGE_WRITE_FAILED');
  assert.equal(h.persisted().applications[0].qc.status, '通过');
  assert.equal(h.persisted().applications[0].qc.deadline, '');
  h.storage.failWrites(false);
  assert.equal((await success(w.checkTimeouts())).checked, 1);
  assert.equal(h.persisted().applications[0].qc.status, '需整改');
  const after = checkpoint(h);
  assert.equal((await success(w.checkTimeouts())).checked, 0);
  unchanged(h, after);
});

test('自动超时补检不落账历史已完成超时、无效时间或未到期申请', async () => {
  const h = harness(), w = h.workflow;
  await success(w.importBatch({ snapshots: [snapshot()], applications: [
    application({ id: 'A-LATE', requestedAt: iso(NOW - 72 * HOUR), consultationStatus: '已完成', completedAt: iso(NOW - HOUR) }),
    application({ id: 'A-INVALID', requestedAt: '2026-02-29T10:00:00+08:00' }),
    application({ id: 'A-FUTURE', requestedAt: iso(NOW + HOUR) }),
    application({ id: 'A-EARLY', requestedAt: iso(NOW - HOUR) })
  ] }, QC));
  const before = checkpoint(h);
  assert.equal((await success(w.checkTimeouts())).checked, 0);
  unchanged(h, before);
});

test('质控员结论修正意见无需勾选也交专家整改，证据与新确认前不能直接通过', async () => {
  const h = harness(), w = h.workflow;
  await seedConclusion(h); await approveConclusion(h);
  await success(w.opinion('conclusion', 'C-1', { note: '模拟修正：请专家核对并说明适用依据。', needsRectification: false, owner: EXPERT.name, deadline: iso(NOW + DAY) }, QC, 1));
  const changed = w.get('conclusion', 'C-1');
  assert.equal(changed.qc.status, '需整改');
  assert.equal(changed.qc.confirmation, null);
  assert.equal(changed.qc.review, null);
  assert.equal(changed.version, 1);
  assert.ok(w.state().notifications.some(n => n.kind === 'conclusion' && n.recordId === 'C-1' && n.owner === EXPERT.name && !n.resolvedAt));
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '未整改不能直接通过' }, QC, 1), 'INVALID_TRANSITION');
  await success(w.submitRectification('conclusion', 'C-1', { evidence: '模拟专家处理说明：逐项核对意见并给出可核对依据。' }, EXPERT, 1));
  await rejection(h, () => w.review('conclusion', 'C-1', { decision: '通过', note: '旧专家确认不可沿用' }, QC, 1), 'EXPERT_CONFIRMATION_REQUIRED');
  await success(w.confirm('C-1', { note: '模拟专家重新确认当前方案与适用依据。' }, EXPERT, 1));
  await success(w.review('conclusion', 'C-1', { decision: '通过', note: '模拟整改证据和当前专家确认均已复核。' }, QC, 1));
  assert.equal(w.get('conclusion', 'C-1').qc.status, '通过');
  assert.equal(w.get('conclusion', 'C-1').qc.comments.length, 1);
  assert.equal(w.get('conclusion', 'C-1').qc.submissions.length, 1);
});


test('MDT质控工作台直连本地工作流：示例数据、待办分组、报表与导出入口（零网络请求）', async () => {
  const events = new Map();
  const document = {
    hidden: false,
    querySelector(selector) { return selector === '.mdt-qc-page' ? {} : null; },
    querySelectorAll() { return []; },
    createElement() { return {}; }, head: { appendChild() {} },
    getElementById() { return null; },
    addEventListener(name, fn) { events.set(name, fn); }
  };
  const window = {
    qcUI: Object.assign(Object.fromEntries(['head', 'badge', 'card', 'table', 'modal', 'toast', 'note', 'link', 'btn', 'pager', 'kv'].map(name => [name, (...args) => args.map(a => String(a == null ? '' : a)).join('')])), {
      kpis(items) { return (items || []).map(i => (i.action ? ' data-qc="' + i.action + '"' : '') + String(i && i.l || '') + String(i && i.m || '')).join(''); }
    }),
    addEventListener(name, fn) { events.set('window:' + name, fn); },
    renderPage() {}, setActiveMenu() {}, updateBreadcrumb() {}
  };
  const storage = memoryStorage();
  window.localStorage = storage.api;
  const sandbox = {
    window, document, Date, console,
    localStorage: storage.api,
    location: { hash: '', protocol: 'file:' },
    navigator: undefined,
    setTimeout: fn => setTimeout(fn, 0),
    setInterval() { return 1; },
    Blob: class { constructor(parts, opts) { this.parts = parts; this.opts = opts; } },
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} }
  };
  const workflowPath = path.join(__dirname, 'qc-mdt-workflow.js');
  new vm.Script(fs.readFileSync(workflowPath, 'utf8'), { filename: workflowPath }).runInNewContext(sandbox);
  const uiPath = path.join(__dirname, 'mdt-qc.js');
  new vm.Script(fs.readFileSync(uiPath, 'utf8'), { filename: uiPath }).runInNewContext(sandbox);

  const emptyHtml = window.MDTC.renderPageId('mdt-qc');
  assert.ok(emptyHtml.includes('尚未加载MDT数据'), '空库先给出加载 / 示例数据入口');

  events.get('click')({ target: { closest(sel) { return sel === '[data-qc]' ? { getAttribute(k) { return k === 'data-qc' ? 'mdtw:demo' : null; } } : null; } } });
  await new Promise(resolve => setTimeout(resolve, 20));
  const html = window.MDTC.renderPageId('mdt-qc');
  assert.ok(html.includes('data-qc="mdtw:chip:pending"'), '待办页顶部统计条可点击筛选');
  assert.ok(html.includes('data-qc="mdtw:view"'), '待办与报表视图切换保留');
  assert.ok(html.includes('整改中（责任人补正）'), '质控员必须能看见并检索整改中的记录');
  assert.ok(html.includes('待复核（申请+结论）'), '质控员待复核混合队列保留');

  events.get('click')({ target: { closest(sel) { return sel === '[data-qc]' ? { getAttribute(k) { return k === 'data-qc' ? 'mdtw:view' : k === 'data-view' ? 'report' : null; } } : null; } } });
  const reportHtml = window.MDTC.renderPageId('mdt-qc');
  assert.ok(reportHtml.includes('data-qc="mdtw:export"'), '规定质控报表入口必须保留');
  assert.equal(reportHtml.includes('data-qc="mdtw:archive"'), false, '最小工作台不额外增加重复的审计归档入口');
  assert.ok(reportHtml.includes('复核通过率'), '报表按本地工作流统计渲染');
});

test('MDT质控支持 mdt-qc-case 深链路由：详情渲染、返回待办与旧 id 兼容（并入 qc-mdt 页签）', async () => {
  const events = new Map();
  const pc = { innerHTML: '' };
  const document = {
    hidden: false,
    querySelector(selector) { return selector === '.mdt-qc-page' ? {} : null; },
    querySelectorAll() { return []; },
    createElement() { return {}; }, head: { appendChild() {} },
    getElementById(id) { return id === 'pageContainer' ? pc : null; },
    addEventListener(name, fn) { events.set(name, fn); }
  };
  const window = {
    qcUI: Object.assign(Object.fromEntries(['head', 'badge', 'card', 'table', 'modal', 'toast', 'note', 'link', 'btn', 'pager', 'kv'].map(name => [name, (...args) => args.map(a => String(a == null ? '' : a)).join('')])), {
      kpis(items) { return (items || []).map(i => String(i && i.l || '') + String(i && i.m || '')).join(''); }
    }),
    addEventListener(name, fn) { events.set('window:' + name, fn); },
    renderPage() {}, setActiveMenu() {}, updateBreadcrumb() {},
    qcMdtPage: { state: { tab: 'stats' }, setTab(tab) { this.state.tab = tab; pc.innerHTML = 'HOST:' + tab; } }
  };
  const storage = memoryStorage();
  window.localStorage = storage.api;
  const sandbox = {
    window, document, Date, console,
    localStorage: storage.api,
    location: { hash: '', protocol: 'file:' },
    navigator: undefined,
    setTimeout: fn => setTimeout(fn, 0),
    setInterval() { return 1; },
    Blob: class {}, URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} }
  };
  const workflowPath = path.join(__dirname, 'qc-mdt-workflow.js');
  new vm.Script(fs.readFileSync(workflowPath, 'utf8'), { filename: workflowPath }).runInNewContext(sandbox);
  const uiPath = path.join(__dirname, 'mdt-qc.js');
  new vm.Script(fs.readFileSync(uiPath, 'utf8'), { filename: uiPath }).runInNewContext(sandbox);

  await window.qcMdt.workflow.importBatch(window.qcMdt.workflow.demoBatch(), { name: '张质控', role: '质控员' });

  window.renderPage('mdt-qc-case|conclusion|DEMO-C2');
  assert.ok(pc.innerHTML.includes('病例质控详情'), '深链直接渲染病例质控详情');
  assert.ok(pc.innerHTML.includes('一致性评估'), '同患者多结论时给出跨次差异评估');

  events.get('click')({ target: { closest(sel) { return sel === '[data-qc]' ? { getAttribute(k) { return k === 'data-qc' ? 'mdtw:back' : null; } } : null; } } });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(pc.innerHTML.includes('HOST:todo'), '返回动作经宿主页签回到待办处理（并入后不渲染独立壳）');

  window.renderPage('qc-tnm');
  assert.ok(pc.innerHTML.includes('HOST:todo'), '旧菜单 id qc-tnm 重定向到 qc-mdt 的待办处理页签');
  window.renderPage('mdt-qc');
  assert.ok(pc.innerHTML.includes('HOST:todo'), '旧菜单 id mdt-qc 同样重定向到 qc-mdt 页签');
});
