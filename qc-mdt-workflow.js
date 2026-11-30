/* MDT申请/结论质控的唯一事务入口。原有qcMdt统计页保持独立；无HIS、诊疗推断或真实审签。 */
(function (root) {
  'use strict';
  var KEY = 'jx.mdt.workflow.v1', LOCK = KEY + '.write', DAY = 86400000;
  var ROLES = ['质控员', '责任医生', '责任专家'];
  var STATUS = ['待质控', '需整改', '待复核', '通过'];
  function spec(key, label, type, options) { return { key: key, label: label, type: type || 'text', options: options || [] }; }
  var FIELDS = {
    application: [spec('id', 'MDT申请ID'), spec('patientId', '患者ID'), spec('department', '申请科室'), spec('doctor', '申请医生'), spec('requestedAt', '申请时间', 'datetime'), spec('clinicalQuestion', '临床问题摘要', 'textarea'), spec('urgency', '紧急程度', 'select', ['普通', '紧急']), spec('snapshotId', '患者360数据快照ID'), spec('consultationStatus', '会诊状态', 'select', ['待会诊', '已完成']), spec('completedAt', '会诊完成时间', 'datetime')],
    conclusion: [spec('id', '会诊ID'), spec('applicationId', 'MDT申请ID'), spec('patientId', '患者ID'), spec('snapshotId', '患者360数据快照ID'), spec('departments', '参与科室列表', 'list'), spec('experts', '专家名单', 'list'), spec('discussionPoints', '讨论要点', 'textarea'), spec('discussionConclusion', '讨论结论', 'textarea'), spec('recommendation', '推荐方案', 'textarea'), spec('followUpPlan', '随访计划', 'textarea'), spec('followUpAt', '随访时点', 'text'), spec('followUpOwner', '随访责任人'), spec('reportId', 'MDT报告ID'), spec('reportAt', '报告生成时间', 'datetime'), spec('guidelineName', '指南名称'), spec('guidelineVersion', '指南版本'), spec('guidelineReference', '指南条款或链接', 'textarea'), spec('guidelineApplicability', '方案适用依据', 'textarea')],
    snapshot: [spec('id', '患者360数据快照ID'), spec('patientId', '患者ID'), spec('capturedAt', '快照采集时间', 'datetime'), spec('keyExams', '关键检查摘要', 'textarea'), spec('imageLinks', '影像链接', 'list'), spec('pathology', '病理摘要', 'textarea'), spec('medicationHistory', '用药史', 'textarea'), spec('cancerType', '肿瘤类型'), spec('stage', '分期'), spec('treatmentContext', '治疗背景', 'textarea')]
  };
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function text(x) { return x == null ? '' : String(x).trim(); }
  function array(x) {
    if (x == null || x === '') return [];
    var a = Array.isArray(x) ? x : String(x).split(/[,，、;；\n]+/);
    return a.map(text).filter(function (v, i, xs) { return v && xs.indexOf(v) === i; });
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function time(s) {
    s = text(s);
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(s);
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate() || +m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return NaN;
    return Date.parse(s.replace(' ', 'T') + (m[7] ? '' : '+08:00'));
  }
  function iso(n) { return new Date(n).toISOString(); }
  function now() { return Date.now(); }
  function fail(code, message) { var e = new Error(message); e.code = code; throw e; }
  function actor(a, allowed) {
    if (!a || !text(a.name) || ROLES.indexOf(a.role) < 0) fail('IDENTITY_REQUIRED', '请填写模拟操作人姓名并选择角色。');
    if (allowed && allowed.indexOf(a.role) < 0) fail('FORBIDDEN', '当前模拟角色无权执行此操作。');
    return { name: text(a.name), role: a.role };
  }
  function empty() {
    return { schemaVersion: 1, revision: 0, config: { version: 1, allowedDepartments: ['肿瘤内科', '肿瘤外科', '胸外科', '放疗科', '呼吸内科'], timeoutHours: 48, rectificationDays: 3, defaultOwner: 'MDT联络员', minConclusionChars: 10 }, applications: [], conclusions: [], snapshots: [], audit: [], notifications: [] };
  }
  var store = empty(), lastRaw = null, loadError = '';
  function validateStore(s) {
    function invalid() { fail('CORRUPT_STORAGE', '本地MDT存储版本或结构损坏；已停止写入，避免覆盖原数据。'); }
    if (!s || s.schemaVersion !== 1 || !Number.isSafeInteger(s.revision) || s.revision < 0 || !s.config) invalid();
    var cfg = s.config;
    if (!Number.isSafeInteger(cfg.version) || cfg.version < 1 || !Array.isArray(cfg.allowedDepartments) || !cfg.allowedDepartments.length || cfg.allowedDepartments.some(function (x) { return typeof x !== 'string' || !x.trim(); }) || !Number.isFinite(cfg.timeoutHours) || cfg.timeoutHours < 1 || cfg.timeoutHours > 168 || !Number.isInteger(cfg.rectificationDays) || cfg.rectificationDays < 1 || cfg.rectificationDays > 30 || !Number.isInteger(cfg.minConclusionChars) || cfg.minConclusionChars < 1 || cfg.minConclusionChars > 200 || typeof cfg.defaultOwner !== 'string' || !cfg.defaultOwner.trim()) invalid();
    ['applications', 'conclusions', 'snapshots', 'audit', 'notifications'].forEach(function (k) { if (!Array.isArray(s[k])) invalid(); });
    function dataShape(kind, d) { return d && FIELDS[kind].every(function (f) { return f.type === 'list' ? Array.isArray(d[f.key]) && d[f.key].every(function (x) { return typeof x === 'string'; }) : typeof d[f.key] === 'string'; }); }
    ['application', 'conclusion', 'snapshot'].forEach(function (kind) {
      var seen = Object.create(null);
      collection(s, kind).forEach(function (r) {
        if (!r || typeof r.id !== 'string' || !r.id || seen[r.id] || !dataShape(kind, r.data) || r.data.id !== r.id || !Array.isArray(r.history) || !r.history.length || !Number.isSafeInteger(r.version) || r.version < 1 || r.history.some(function (h) { return !h || !Number.isSafeInteger(h.version) || !dataShape(kind, h.data); })) invalid();
        seen[r.id] = true;
        if (kind !== 'snapshot') {
          var q = r.qc;
          if (!q || STATUS.indexOf(q.status) < 0 || ['issues', 'advisories', 'manualIssues', 'comments', 'submissions'].some(function (k) { return !Array.isArray(q[k]); }) || ['owner', 'deadline', 'checkedAt', 'signature'].some(function (k) { return typeof q[k] !== 'string'; })) invalid();
        }
      });
    });
    return s;
  }
  function refresh() {
    try { var raw = root.localStorage.getItem(KEY); store = raw === null ? empty() : validateStore(JSON.parse(raw)); lastRaw = raw; loadError = ''; return { ok: true, revision: store.revision }; }
    catch (e) { loadError = '读取本地MDT数据失败：' + e.message; return { ok: false, code: e.code || 'STORAGE_READ_FAILED', error: loadError }; }
  }
  refresh();
  function collection(s, kind) {
    if (kind === 'application') return s.applications;
    if (kind === 'conclusion') return s.conclusions;
    if (kind === 'snapshot') return s.snapshots;
    fail('INVALID_KIND', '未知的MDT记录类型。');
  }
  function find(s, kind, id) { return collection(s, kind).find(function (r) { return r.id === id; }) || null; }
  function requiredRecord(s, kind, id, expected) {
    var r = find(s, kind, id);
    if (!r) fail('NOT_FOUND', '记录不存在，请刷新后重试。');
    if (expected != null && r.version !== expected) fail('VERSION_CONFLICT', '记录已修改，请刷新详情，不要覆盖新版本。');
    return r;
  }
  function log(s, kind, r, action, a, note, from) {
    s.audit.push({ id: 'A-' + (s.revision + 1) + '-' + (s.audit.length + 1), kind: kind || 'system', recordId: r ? r.id : '', version: r ? r.version : null, at: iso(now()), actor: a.name, role: a.role, action: action, note: text(note), fromStatus: from || '', toStatus: r && r.qc ? r.qc.status : '' });
  }
  function notify(s, kind, r, message) {
    var owner = r.qc.owner;
    var exists = s.notifications.some(function (n) { return n.kind === kind && n.recordId === r.id && n.owner === owner && !n.resolvedAt && n.message === message; });
    if (!exists) s.notifications.push({ id: 'N-' + (s.revision + 1) + '-' + (s.notifications.length + 1), kind: kind, recordId: r.id, owner: owner, message: message, at: iso(now()), readAt: '', resolvedAt: '' });
  }
  function resolveNotices(s, kind, id) { s.notifications.forEach(function (n) { if (n.kind === kind && n.recordId === id && !n.resolvedAt) n.resolvedAt = iso(now()); }); }
  function transact(action, inputActor, allowed, fn) {
    function commit() {
      try {
        var a = actor(inputActor, allowed);
        if (loadError) fail('STORAGE_UNAVAILABLE', loadError);
        if (root.localStorage.getItem(KEY) !== lastRaw) fail('STORAGE_CONFLICT', '另一位用户刚更新了MDT数据。请刷新页面；当前表单未保存。');
        var draft = clone(store), result = fn(draft, a) || {};
        if (result.noop) { delete result.noop; return Object.assign({ ok: true }, result); }
        draft.revision += 1;
        var raw = JSON.stringify(draft);
        try { root.localStorage.setItem(KEY, raw); } catch (e) { fail('STORAGE_WRITE_FAILED', '保存失败，未改变记录或流程：' + e.message); }
        store = draft; lastRaw = raw;
        if (root.console && root.console.info) root.console.info('[mdt-workflow] committed', { action: action, revision: draft.revision });
        return Object.assign({ ok: true, revision: draft.revision }, result);
      } catch (e) {
        if (root.console && root.console.warn) root.console.warn('[mdt-workflow] rejected', { action: action, code: e.code || 'OPERATION_FAILED' });
        return { ok: false, code: e.code || 'OPERATION_FAILED', error: e.message };
      }
    }
    if (root.navigator && root.navigator.locks && root.navigator.locks.request) return root.navigator.locks.request(LOCK, commit).catch(function (e) { return { ok: false, code: 'LOCK_FAILED', error: '未取得保存锁：' + e.message }; });
    return Promise.resolve().then(commit); // 无Web Locks的旧浏览器仅提供乐观版本冲突检测；生产须后端事务。
  }
  function normalize(kind, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_RECORD', '数据记录必须是JSON对象。');
    var d = {};
    FIELDS[kind].forEach(function (f) {
      var v = Object.prototype.hasOwnProperty.call(input, f.key) ? input[f.key] : input[f.label];
      // URL参数可合法包含逗号/分号；影像链接只按数组或换行分隔，名单仍使用通用分隔符。
      if (kind === 'snapshot' && f.key === 'imageLinks' && typeof v === 'string') v = v.split(/\r?\n|\r/);
      d[f.key] = f.type === 'list' ? array(v) : text(v);
      if ((Array.isArray(d[f.key]) ? d[f.key].join('') : d[f.key]).length > 20000) fail('FIELD_TOO_LONG', f.label + '超出20000字符上限。');
    });
    if (kind === 'application' && !d.consultationStatus) d.consultationStatus = '待会诊';
    if (!d.id || d.id.length > 128) fail('ID_REQUIRED', '每条记录必须提供不超过128字符的稳定ID；业务缺项可以保留为质控问题。');
    return d;
  }
  function newRecord(kind, d, source, a) {
    var r = { id: d.id, version: 1, data: d, importedData: clone(d), source: source, history: [{ version: 1, data: clone(d), at: iso(now()), actor: a.name, reason: '首次加载' }] };
    if (kind !== 'snapshot') r.qc = { status: '待质控', issues: [], advisories: [], manualIssues: [], owner: '', deadline: '', checkedAt: '', ruleVersion: 0, checkedVersion: 0, comments: [], submissions: [], confirmation: null, review: null, signature: '' };
    return r;
  }
  function replaceData(r, data, a, reason) {
    r.version += 1; r.data = data;
    r.history.push({ version: r.version, data: clone(data), at: iso(now()), actor: a.name, reason: reason });
    if (r.qc) { r.qc.confirmation = null; r.qc.review = null; r.qc.signature = ''; }
  }
  function signature(s, kind, r) {
    var sn = find(s, 'snapshot', r.data.snapshotId), app = kind === 'conclusion' ? find(s, 'application', r.data.applicationId) : null;
    var related = kind === 'conclusion' ? s.conclusions.filter(function (c) { return c.data.patientId && c.data.patientId === r.data.patientId; }).map(function (c) { var x = find(s, 'snapshot', c.data.snapshotId); return [c.id, c.version, x ? x.version : 0]; }).sort() : s.conclusions.filter(function (c) { return c.data.applicationId === r.id; }).map(function (c) { return [c.id, c.version]; }).sort();
    return JSON.stringify([r.version, s.config.version, sn ? sn.version : 0, app ? app.version : 0, related]);
  }
  function completion(s, r, at) {
    var start = time(r.data.requestedAt), ends = [];
    if (r.data.consultationStatus === '已完成') ends.push(time(r.data.completedAt));
    s.conclusions.forEach(function (c) { if (c.data.applicationId === r.id && c.data.patientId === r.data.patientId && c.data.reportId) ends.push(time(c.data.reportAt)); });
    ends = ends.filter(function (t) { return Number.isFinite(t) && Number.isFinite(start) && t >= start && t <= at; });
    var end = ends.length ? Math.min.apply(Math, ends) : at;
    return { completedAt: ends.length ? iso(end) : '', elapsedHours: Number.isFinite(start) && start <= at ? (end - start) / 3600000 : null, eligible: Number.isFinite(start) && start <= at };
  }
  function consistency(s, id) {
    var current = find(s, 'conclusion', id);
    if (!current) return { patientId: '', records: [], differences: [], hasDifferences: false, note: '会诊不存在。' };
    var rows = [];
    s.conclusions.forEach(function (r) {
      if (!r.data.patientId || r.data.patientId !== current.data.patientId) return;
      r.history.forEach(function (h) { if (h.data.patientId === current.data.patientId) rows.push({ id: r.id, version: h.version, reportAt: h.data.reportAt, data: clone(h.data) }); });
    });
    rows.sort(function (a, b) { var ta = time(a.reportAt), tb = time(b.reportAt); return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0) || a.id.localeCompare(b.id) || a.version - b.version; });
    var comparisons = [], names = ['discussionConclusion', 'recommendation', 'followUpPlan', 'guidelineName', 'guidelineVersion', 'guidelineApplicability'];
    for (var i = 1; i < rows.length; i++) {
      var before = rows[i - 1], after = rows[i], diff = [];
      names.forEach(function (key) { if (text(before.data[key]) !== text(after.data[key])) diff.push({ field: key, label: FIELDS.conclusion.find(function (f) { return f.key === key; }).label, before: before.data[key], after: after.data[key] }); });
      if (diff.length) comparisons.push({ fromId: before.id + ' v' + before.version, toId: after.id + ' v' + after.version, fields: diff });
    }
    return { patientId: current.data.patientId, records: rows, differences: comparisons, hasDifferences: comparisons.length > 0, note: '仅比较同患者会诊及修改版本的文本差异，不等同临床矛盾；需专家结合病情变化、时间与指南判断。' };
  }
  function evaluate(s, kind, r, at) {
    var issues = [], advisories = [], d = r.data, cfg = s.config;
    function add(code, type, message, suggestion, severity) { issues.push({ code: code, type: type, message: message, suggestion: suggestion, severity: severity || '严重' }); }
    function mandatory(keys) {
      keys.forEach(function (k) {
        if (!d[k] || (Array.isArray(d[k]) && !d[k].length)) { var f = FIELDS[kind].find(function (x) { return x.key === k; }); add('MISSING_' + k, '完整性', '缺少' + f.label, '补充' + f.label + '后重新质控。'); }
      });
    }
    function dateField(key, label) { if (d[key] && (!Number.isFinite(time(d[key])) || time(d[key]) > at)) add('INVALID_' + key, '时间异常', label + '无效或晚于当前时间', '使用真实完整时间，未注明时区按北京时间（+08:00）解释。'); }
    var snapshot = find(s, 'snapshot', d.snapshotId);
    if (!snapshot) add('SNAPSHOT_MISSING', '关联缺失', '未关联有效患者全景快照', '导入快照并填写对应快照ID。');
    else {
      if (snapshot.data.patientId !== d.patientId) add('SNAPSHOT_PATIENT', '关联冲突', '快照患者与当前记录患者不一致', '核对患者ID，禁止跨患者引用。');
      ['capturedAt', 'keyExams', 'pathology', 'medicationHistory'].forEach(function (k) { if (!snapshot.data[k]) add('SNAPSHOT_' + k, '快照完整性', '快照缺少' + FIELDS.snapshot.find(function (f) { return f.key === k; }).label, '补齐快照资料，无用药史须明确填写“无”。'); });
      if (snapshot.data.capturedAt && (!Number.isFinite(time(snapshot.data.capturedAt)) || time(snapshot.data.capturedAt) > at)) add('SNAPSHOT_TIME', '时间异常', '快照采集时间无效或晚于当前时间', '核对快照采集时间。');
      snapshot.data.imageLinks.forEach(function (url) { if (!/^https?:\/\//i.test(url) || /[\s<>]/.test(url)) add('IMAGE_URL', '资料链接', '影像链接格式不安全或无效', '仅支持HTTP/HTTPS影像系统链接。'); });
    }
    var c = { completedAt: '', elapsedHours: null, eligible: false };
    if (kind === 'application') {
      mandatory(['patientId', 'department', 'doctor', 'requestedAt', 'clinicalQuestion', 'urgency', 'snapshotId']);
      if (d.department && cfg.allowedDepartments.indexOf(d.department) < 0) add('DEPARTMENT_DENIED', '科室权限', '申请科室不在MDT白名单内', '由授权科室重新核实发起，或经质控规则配置批准后再复核。');
      if (d.urgency && ['普通', '紧急'].indexOf(d.urgency) < 0) add('URGENCY_INVALID', '完整性', '紧急程度必须为普通或紧急', '核实后选择普通或紧急。');
      if (['待会诊', '已完成'].indexOf(d.consultationStatus) < 0) add('CONSULTATION_STATUS', '完整性', '会诊状态值无效', '选择待会诊或已完成。');
      dateField('requestedAt', '申请时间'); dateField('completedAt', '会诊完成时间');
      if (d.completedAt && Number.isFinite(time(d.completedAt)) && Number.isFinite(time(d.requestedAt)) && time(d.completedAt) < time(d.requestedAt)) add('COMPLETION_ORDER', '时间异常', '会诊完成时间早于申请时间', '核实时间，不能倒置。');
      c = completion(s, r, at);
      if (d.consultationStatus === '已完成' && !c.completedAt) add('COMPLETION_MISSING', '完整性', '标记已完成但没有有效完成时间或关联报告', '补齐真实完成时间或导入关联的会诊报告。');
      if (c.eligible && !c.completedAt && c.elapsedHours > cfg.timeoutHours) add('TIMEOUT_PENDING', '会诊超时', '超过' + cfg.timeoutHours + '小时仍未完成会诊', '责任人协调完成会诊，补充完成凭据及延迟处理说明。');
    } else {
      mandatory(['applicationId', 'patientId', 'snapshotId', 'departments', 'experts', 'discussionPoints', 'discussionConclusion', 'recommendation', 'followUpPlan', 'followUpAt', 'followUpOwner', 'reportId', 'reportAt', 'guidelineName', 'guidelineVersion', 'guidelineReference', 'guidelineApplicability']);
      var app = find(s, 'application', d.applicationId);
      if (!app) add('APPLICATION_MISSING', '关联缺失', '未关联有效MDT申请', '导入申请并核对MDT申请ID。');
      else {
        if (app.data.patientId !== d.patientId) add('APPLICATION_PATIENT', '关联冲突', '会诊患者与关联申请不一致', '核对患者ID，禁止跨患者会诊关联。');
        if (Number.isFinite(time(d.reportAt)) && Number.isFinite(time(app.data.requestedAt)) && time(d.reportAt) < time(app.data.requestedAt)) add('REPORT_ORDER', '时间异常', '报告生成时间早于申请时间', '核对真实报告和申请时间。');
      }
      dateField('reportAt', '报告生成时间');
      ['discussionConclusion', 'recommendation'].forEach(function (k) { if (d[k] && (d[k].length < cfg.minConclusionChars || /^(同意|继续治疗|建议继续治疗|按指南治疗|进一步治疗)[。.!！]?$/.test(d[k]))) add('LOW_' + k, '低质量结论', FIELDS.conclusion.find(function (f) { return f.key === k; }).label + '过于笼统或不足' + cfg.minConclusionChars + '字', '补充具体讨论结果、方案及证据，不能仅写概括性结论。'); });
      if (snapshot) ['cancerType', 'stage', 'treatmentContext'].forEach(function (k) { if (!snapshot.data[k]) add('CLINICAL_' + k, '方案依据', '缺少肿瘤类型、分期或治疗背景中的' + FIELDS.snapshot.find(function (f) { return f.key === k; }).label, '补充适用临床信息，交责任专家判断指南及方案是否适用。'); });
      if (consistency(s, r.id).hasDifferences) advisories.push({ code: 'CONSISTENCY_REVIEW', message: '同患者多次会诊或修改版本存在文本差异；专家确认时须说明一致性判断。' });
      advisories.push({ code: 'CLINICAL_REVIEW', message: '自动规则只检查资料与指南依据齐备性，临床合理性须由责任专家人工确认。' });
    }
    (r.qc.manualIssues || []).forEach(function (m) { if (!m.addressedVersion || m.addressedVersion !== r.version) add(m.code, '人工缺陷', m.note, '提交整改证据后由质控人员复核，不可直接关闭。', m.severity || '严重'); });
    return { issues: issues, advisories: advisories, completion: c, signature: signature(s, kind, r) };
  }
  function applyQC(s, kind, r, at, keepRectification) {
    var e = evaluate(s, kind, r, at), q = r.qc, previous = q.status, oldSignature = q.signature;
    q.issues = e.issues; q.advisories = e.advisories; q.checkedAt = iso(at); q.ruleVersion = s.config.version; q.checkedVersion = r.version;
    if (oldSignature !== e.signature) { q.confirmation = null; q.review = null; }
    q.signature = e.signature;
    if (!q.owner) q.owner = (kind === 'application' ? r.data.doctor : r.data.experts[0]) || s.config.defaultOwner;
    if (e.issues.length || (keepRectification && previous === '需整改')) {
      q.status = '需整改';
      if (!q.deadline) q.deadline = iso(at + s.config.rectificationDays * DAY);
      notify(s, kind, r, (kind === 'conclusion' && e.issues.some(function (x) { return x.type === '低质量结论'; }) ? '低质量结论：' : '需整改：') + (e.issues.map(function (x) { return x.message; }).join('；') || '待提交整改说明与证据'));
    } else if (previous === '通过' && oldSignature === e.signature && q.review && q.review.decision === '通过') q.status = '通过';
    else { q.status = '待复核'; if (kind === 'conclusion' && !q.confirmation) notify(s, kind, r, '资料检查完成，等待责任专家确认方案与一致性。'); }
    return e;
  }
  function view(s, kind, r, at) {
    var out = clone(r), e = evaluate(s, kind, r, at);
    out.qc.issues = e.issues; out.qc.advisories = e.advisories;
    if (e.issues.length) out.qc.status = '需整改';
    else if (r.qc.signature !== e.signature && out.qc.status === '通过') out.qc.status = '待复核';
    if (r.qc.signature !== e.signature) { out.qc.confirmation = null; out.qc.review = null; }
    out.elapsedHours = e.completion.elapsedHours; out.completedAt = e.completion.completedAt;
    out.isOverdue = kind === 'application' && e.completion.eligible && !e.completion.completedAt && e.completion.elapsedHours > s.config.timeoutHours;
    out.isLate = kind === 'application' && e.completion.eligible && e.completion.elapsedHours > s.config.timeoutHours;
    return out;
  }
  function applyAll(s, a, reason) {
    ['application', 'conclusion'].forEach(function (kind) {
      collection(s, kind).forEach(function (r) {
        var from = r.qc.status, oldSig = r.qc.signature;
        applyQC(s, kind, r, now(), true);
        if (from !== r.qc.status || oldSig !== r.qc.signature) log(s, kind, r, '自动质控', a, reason, from);
      });
    });
  }
  function requireOwner(kind, r, inputActor) {
    var a = actor(inputActor, [kind === 'application' ? '责任医生' : '责任专家']);
    if (a.name !== r.qc.owner) fail('NOT_OWNER', '仅记录当前责任人“' + r.qc.owner + '”可补录或提交整改。');
    return a;
  }
  function validDeadline(value, fallback) {
    var t = value ? time(value) : fallback;
    if (!Number.isFinite(t) || t <= now() || t > now() + 366 * DAY) fail('DEADLINE_INVALID', '整改期限须为未来一年内的完整有效时间。');
    return iso(t);
  }
  function setResponsibility(s, r, p) {
    var owner = text(p.owner || r.qc.owner || s.config.defaultOwner);
    if (!owner || owner.length > 128) fail('OWNER_REQUIRED', '请指派具体责任人姓名（不超过128字符）。');
    r.qc.owner = owner;
    r.qc.deadline = validDeadline(p.deadline, now() + s.config.rectificationDays * DAY);
  }
  function manualIssue(s, r, note, a) {
    r.qc.manualIssues.push({ code: 'MANUAL_' + (s.revision + 1) + '_' + (r.qc.manualIssues.length + 1), note: note, actor: a.name, at: iso(now()), severity: '严重', addressedVersion: 0 });
    r.qc.confirmation = null; r.qc.review = null; r.qc.status = '需整改';
  }
  function importBatch(input, inputActor) {
    return transact('加载数据', inputActor, ['质控员'], function (s, a) {
      var batch;
      try { batch = typeof input === 'string' ? JSON.parse(input) : clone(input); } catch (e) { fail('INVALID_JSON', 'JSON格式不正确：' + e.message); }
      if (!batch || typeof batch !== 'object' || Array.isArray(batch)) fail('INVALID_BATCH', '请提供包含applications、conclusions或snapshots数组的JSON对象。');
      var keys = { snapshot: 'snapshots', application: 'applications', conclusion: 'conclusions' }, count = 0, prepared = {};
      Object.keys(keys).forEach(function (kind) {
        var xs = batch[keys[kind]] || [];
        if (!Array.isArray(xs)) fail('INVALID_BATCH', keys[kind] + '必须是数组。');
        count += xs.length;
        var seen = Object.create(null);
        prepared[kind] = xs.map(function (x) { var d = normalize(kind, x); if (seen[d.id]) fail('DUPLICATE_ID', '本次加载存在重复' + kind + ' ID：' + d.id); seen[d.id] = true; return d; });
      });
      if (!count || count > 1000) fail('BATCH_SIZE', '一次加载需包含1至1000条记录。');
      var source = batch.source === '演示' ? '演示' : '导入', result = { created: 0, updated: 0, skipped: 0 }, reconciled = 0;
      ['snapshot', 'application', 'conclusion'].forEach(function (kind) {
        prepared[kind].forEach(function (d) {
          var old = find(s, kind, d.id);
          if (!old) { var fresh = newRecord(kind, d, source, a); collection(s, kind).push(fresh); result.created += 1; log(s, kind, fresh, '首次加载', a, source + '数据'); return; }
          if (old.data.patientId && d.patientId && old.data.patientId !== d.patientId) fail('PATIENT_ID_CONFLICT', '稳定ID不可转给其他患者：' + d.id);
          // 相同源数据重放不抹掉已经补录的内容、整改证据、审签与意见。
          if (same(old.importedData, d)) { result.skipped += 1; return; }
          var merged = clone(d), conflicts = [];
          FIELDS[kind].forEach(function (f) {
            var base = old.importedData ? old.importedData[f.key] : old.data[f.key], local = old.data[f.key], remote = d[f.key];
            if (!same(local, base)) {
              if (!same(remote, base) && !same(remote, local)) conflicts.push(f.label);
              else if (same(remote, base)) merged[f.key] = clone(local);
            }
          });
          if (conflicts.length) fail('IMPORT_MERGE_CONFLICT', d.id + '的上游数据与本地整改冲突：' + conflicts.join('、') + '。请人工核对，不会覆盖。');
          var from = old.qc ? old.qc.status : '';
          old.importedData = clone(d);
          if (!same(old.data, merged)) { replaceData(old, merged, a, '源数据更新'); result.updated += 1; log(s, kind, old, '源数据更新', a, '保留非冲突的本地补录及全部轨迹。', from); }
          else { result.skipped += 1; reconciled += 1; log(s, kind, old, '源数据对齐', a, '上游已确认本地补录；更新合并基线，保留资料版本、证据及审签。', from); }
        });
      });
      if (result.created || result.updated) applyAll(s, a, '加载后校验关联、必填项、时间、科室白名单及方案资料。');
      if (result.created || result.updated || reconciled) log(s, 'system', null, '批次加载', a, '新增' + result.created + '，更新' + result.updated + '，跳过' + result.skipped + '，源数据对齐' + reconciled);
      else result.noop = true;
      return result;
    });
  }
  function checkTimeouts() {
    return transact('超时自动质控', { name: '系统自动检查（本地）', role: '质控员' }, ['质控员'], function (s, a) {
      var at = now(), checked = 0;
      s.applications.forEach(function (r) {
        var due = evaluate(s, 'application', r, at).issues.some(function (i) { return i.code === 'TIMEOUT_PENDING'; });
        var recorded = r.qc.status === '需整改' && r.qc.owner && r.qc.deadline && r.qc.issues.some(function (i) { return i.code === 'TIMEOUT_PENDING'; });
        if (!due || recorded) return;
        var from = r.qc.status;
        r.qc.confirmation = null; r.qc.review = null;
        if (from === '通过') r.qc.deadline = '';
        applyQC(s, 'application', r, at, true);
        log(s, 'application', r, '超时自动质控', a, '超过' + s.config.timeoutHours + '小时未完成，自动登记责任、期限与系统待办。', from);
        checked += 1;
      });
      return checked ? { checked: checked } : { noop: true, checked: 0 };
    });
  }
  function run(kind, ids, inputActor) {
    return transact('执行质控', inputActor, ['质控员'], function (s, a) {
      if (ids != null && !Array.isArray(ids)) fail('INVALID_IDS', '质控ID列表必须为数组。');
      var rows = ids == null ? collection(s, kind) : array(ids).map(function (id) { return requiredRecord(s, kind, id); });
      rows.forEach(function (r) { var from = r.qc.status; applyQC(s, kind, r, now(), true); log(s, kind, r, '执行质控', a, '规则v' + s.config.version + '，问题' + r.qc.issues.length + '项。', from); });
      return { checked: rows.length };
    });
  }
  function opinion(kind, id, p, inputActor, expected) {
    return transact('提交质控意见', inputActor, ROLES, function (s, a) {
      var r = requiredRecord(s, kind, id, expected), note = text(p.note), from = r.qc.status;
      if (!note) fail('NOTE_REQUIRED', '质控意见不能为空。');
      if (a.role !== '质控员' && a.name !== r.qc.owner) fail('NOT_OWNER', '非质控人员仅能对自己负责的记录提交意见。');
      r.qc.comments.push({ actor: a.name, role: a.role, at: iso(now()), note: note });
      if (p.needsRectification || (kind === 'conclusion' && a.role === '质控员')) { manualIssue(s, r, note, a); setResponsibility(s, r, p); applyQC(s, kind, r, now(), true); notify(s, kind, r, '质控修正意见需整改：' + note); }
      log(s, kind, r, '提交质控意见', a, note, from);
      return { id: id, status: r.qc.status };
    });
  }
  function assign(kind, id, p, inputActor, expected) {
    return transact('指派整改责任人', inputActor, ['质控员'], function (s, a) {
      var r = requiredRecord(s, kind, id, expected), from = r.qc.status;
      if (from === '通过') fail('INVALID_TRANSITION', '已通过记录需先提交缺陷意见重新开启流程，不能直接改责任人。');
      if (!text(p.note)) fail('NOTE_REQUIRED', '请说明责任指派或期限调整原因。');
      var owner = r.qc.owner;
      setResponsibility(s, r, p);
      if (owner !== r.qc.owner) { r.qc.confirmation = null; resolveNotices(s, kind, r.id); }
      notify(s, kind, r, '责任指派：' + text(p.note) + '；期限' + r.qc.deadline);
      log(s, kind, r, '指派整改责任人', a, '责任人' + r.qc.owner + '，期限' + r.qc.deadline + '；' + text(p.note), from);
      return { id: id };
    });
  }
  function saveDraft(kind, id, patch, snapshotPatch, inputActor, expected) {
    return transact('补录整改资料', inputActor, ROLES, function (s, a) {
      var r = requiredRecord(s, kind, id, expected); requireOwner(kind, r, a);
      var from = r.qc.status, data = normalize(kind, Object.assign({}, r.data, patch));
      if (data.id !== r.id || (r.data.patientId && data.patientId !== r.data.patientId)) fail('IDENTITY_IMMUTABLE', '记录ID及已有患者ID不可修改；请核对源系统身份。');
      var changed = !same(data, r.data), snapshotChanged = false;
      if (snapshotPatch) {
        var snapInput = Object.assign({ id: data.snapshotId, patientId: data.patientId }, snapshotPatch), oldSnap = find(s, 'snapshot', snapInput.id);
        var snap = normalize('snapshot', Object.assign({}, oldSnap ? oldSnap.data : {}, snapInput));
        if (snap.id !== data.snapshotId || snap.patientId !== data.patientId) fail('SNAPSHOT_PATIENT', '补录快照必须匹配本记录的快照ID和患者ID。');
        if (oldSnap && oldSnap.data.patientId && oldSnap.data.patientId !== snap.patientId) fail('SNAPSHOT_PATIENT', '不能修改其他患者的快照。');
        if (!oldSnap) { var created = newRecord('snapshot', snap, r.source, a); s.snapshots.push(created); log(s, 'snapshot', created, '补录快照', a, '责任人补充关联快照。'); snapshotChanged = true; }
        else if (!same(oldSnap.data, snap)) { replaceData(oldSnap, snap, a, '责任人补录快照'); log(s, 'snapshot', oldSnap, '补录快照', a, '关联资料更新，已有专家确认失效。'); snapshotChanged = true; }
      }
      if (!changed && !snapshotChanged) return { noop: true, id: id, version: r.version, unchanged: true };
      if (changed) replaceData(r, data, a, '责任人补录整改');
      r.qc.status = '需整改'; r.qc.confirmation = null; r.qc.review = null;
      applyAll(s, a, '资料更新，重新校验；需提交整改证据并复核。');
      log(s, kind, r, '补录整改资料', a, '保留所有历史版本，补录后不自动通过。', from);
      return { id: id, version: r.version };
    });
  }
  function submitRectification(kind, id, p, inputActor, expected) {
    return transact('提交整改复核', inputActor, ROLES, function (s, a) {
      var r = requiredRecord(s, kind, id, expected); requireOwner(kind, r, a);
      applyQC(s, kind, r, now(), true);
      if (r.qc.status !== '需整改') fail('INVALID_TRANSITION', '仅需整改记录可提交整改复核。');
      var evidence = text(p.evidence);
      if (!evidence) fail('EVIDENCE_REQUIRED', '请填写整改说明与证据（资料、报告编号或可核对内容）。');
      r.qc.manualIssues.forEach(function (m) { m.addressedVersion = r.version; m.addressedAt = iso(now()); m.evidence = evidence; });
      var e = evaluate(s, kind, r, now());
      if (e.issues.length) fail('DEFECTS_REMAIN', '仍有' + e.issues.length + '项自动检查问题，不能提交复核：' + e.issues.map(function (x) { return x.message; }).join('；'));
      r.qc.submissions.push({ actor: a.name, at: iso(now()), evidence: evidence, version: r.version, signature: e.signature });
      r.qc.status = '待复核'; r.qc.confirmation = null; r.qc.review = null;
      applyQC(s, kind, r, now(), false); resolveNotices(s, kind, id);
      if (kind === 'conclusion') notify(s, kind, r, '整改已提交，等待责任专家确认方案与一致性。');
      log(s, kind, r, '提交整改复核', a, evidence, '需整改');
      return { id: id, status: r.qc.status };
    });
  }
  function confirm(id, p, inputActor, expected) {
    return transact('责任专家确认', inputActor, ['责任专家'], function (s, a) {
      var r = requiredRecord(s, 'conclusion', id, expected); requireOwner('conclusion', r, a);
      if (r.data.experts.indexOf(a.name) < 0) fail('EXPERT_NOT_PARTICIPATING', '确认人必须在本次会诊专家名单内。');
      var e = applyQC(s, 'conclusion', r, now(), true);
      if (r.qc.status !== '待复核' || e.issues.length) fail('INVALID_TRANSITION', '需先补齐结论并提交整改复核，才能确认。');
      var note = text(p.note), compare = consistency(s, id);
      if (!note) fail('NOTE_REQUIRED', '专家必须说明方案、指南适用性与临床合理性判断。');
      if (compare.hasDifferences && !text(p.consistencyNote)) fail('CONSISTENCY_NOTE_REQUIRED', '存在跨次或修改版本差异，请填写一致性判断及差异理由。');
      r.qc.confirmation = { actor: a.name, at: iso(now()), note: note, consistencyNote: text(p.consistencyNote), version: r.version, ruleVersion: s.config.version, signature: e.signature };
      log(s, 'conclusion', r, '责任专家确认', a, note + (p.consistencyNote ? '；一致性：' + text(p.consistencyNote) : ''), r.qc.status);
      return { id: id, status: r.qc.status };
    });
  }
  function review(kind, id, p, inputActor, expected) {
    return transact('质控复核', inputActor, ['质控员'], function (s, a) {
      var r = requiredRecord(s, kind, id, expected), from = r.qc.status, note = text(p.note);
      if (a.name === r.qc.owner) fail('SELF_REVIEW', '责任人不能复核通过自己的记录，请由另一位质控人员操作。');
      if (!note) fail('NOTE_REQUIRED', '复核意见不能为空。');
      if (['通过', '退回'].indexOf(p.decision) < 0) fail('DECISION_REQUIRED', '请明确选择通过或退回。');
      if (r.qc.status !== '待复核') fail('INVALID_TRANSITION', '仅待复核记录可通过或退回。');
      var e = applyQC(s, kind, r, now(), false);
      if (p.decision === '退回') {
        manualIssue(s, r, note, a); setResponsibility(s, r, {}); applyQC(s, kind, r, now(), true);
        r.qc.review = { actor: a.name, at: iso(now()), note: note, decision: '退回', version: r.version, signature: e.signature };
        notify(s, kind, r, '复核退回：' + note);
      } else {
        if (e.issues.length) fail('DEFECTS_REMAIN', '重新质控仍有未解决问题，不能通过。');
        if (kind === 'conclusion' && (!r.qc.confirmation || r.qc.confirmation.signature !== e.signature || r.qc.confirmation.version !== r.version || r.qc.confirmation.actor !== r.qc.owner)) fail('EXPERT_CONFIRMATION_REQUIRED', '结论须由当前责任专家对当前资料与规则版本确认后才能通过。');
        r.qc.status = '通过';
        r.qc.review = { actor: a.name, at: iso(now()), note: note, decision: '通过', version: r.version, ruleVersion: s.config.version, signature: e.signature };
        resolveNotices(s, kind, id);
      }
      log(s, kind, r, p.decision === '通过' ? '复核通过' : '复核退回', a, note, from);
      return { id: id, status: r.qc.status };
    });
  }
  function configure(p, inputActor) {
    return transact('质控规则配置', inputActor, ['质控员'], function (s, a) {
      var cfg = Object.assign({}, s.config), departments = array(p.allowedDepartments);
      if (!departments.length || departments.length > 100) fail('RULE_INVALID', '白名单须有1至100个授权科室。');
      var hours = +p.timeoutHours, days = +p.rectificationDays, chars = +p.minConclusionChars;
      if (!Number.isFinite(hours) || hours < 1 || hours > 168 || !Number.isInteger(days) || days < 1 || days > 30 || !Number.isInteger(chars) || chars < 1 || chars > 200 || !text(p.defaultOwner)) fail('RULE_INVALID', '会诊时限1–168小时、整改1–30天、结论最少1–200字，并须设置默认责任人。');
      cfg.allowedDepartments = departments; cfg.timeoutHours = hours; cfg.rectificationDays = days; cfg.minConclusionChars = chars; cfg.defaultOwner = text(p.defaultOwner);
      if (same(cfg, s.config)) return { noop: true, unchanged: true };
      cfg.version += 1; s.config = cfg;
      applyAll(s, a, '规则v' + cfg.version + '发布，旧确认失效，重新质控。');
      log(s, 'system', null, '质控规则配置', a, JSON.stringify(cfg));
      return { ruleVersion: cfg.version };
    });
  }
  function matches(r, kind, f) {
    f = f || {}; var d = r.data;
    if (f.status && f.status !== '全部' && r.qc.status !== f.status) return false;
    if (f.source && f.source !== '全部' && r.source !== f.source) return false;
    if (f.department && (kind === 'application' ? d.department !== f.department : d.departments.indexOf(f.department) < 0)) return false;
    if (f.onlyOverdue && !r.isOverdue) return false;
    var t = time(kind === 'application' ? d.requestedAt : d.reportAt);
    if (f.from && (!Number.isFinite(t) || t < time(f.from + 'T00:00:00+08:00'))) return false;
    if (f.to && (!Number.isFinite(t) || t >= time(f.to + 'T00:00:00+08:00') + DAY)) return false;
    if (text(f.search) && JSON.stringify(d).toLowerCase().indexOf(text(f.search).toLowerCase()) < 0 && r.qc.owner.toLowerCase().indexOf(text(f.search).toLowerCase()) < 0) return false;
    return true;
  }
  function list(s, kind, filters) {
    var at = now(); return collection(s, kind).map(function (r) { return view(s, kind, r, at); }).filter(function (r) { return matches(r, kind, filters); }).sort(function (a, b) {
      var ta = time(kind === 'application' ? a.data.requestedAt : a.data.reportAt), tb = time(kind === 'application' ? b.data.requestedAt : b.data.reportAt);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0) || a.id.localeCompare(b.id);
    });
  }
  function rate(n, d) { return { numerator: n, denominator: d, value: d ? Math.round(n / d * 1000) / 10 : null }; }
  function stats(s, kind, filters) {
    var rows = list(s, kind, filters), passed = 0, pending = 0, rectification = 0, overdue = 0, late = 0, eligible = 0, confirmed = 0, modified = 0, changes = 0, types = Object.create(null), experts = Object.create(null);
    rows.forEach(function (r) {
      if (r.qc.status === '通过') passed++; else if (r.qc.status === '需整改') rectification++; else pending++;
      if (r.isOverdue) overdue++;
      if (kind === 'application' && r.elapsedHours !== null) { eligible++; if (r.isLate) late++; }
      if (kind === 'conclusion' && r.qc.confirmation && r.qc.status === '通过') confirmed++;
      if (r.history.length > 1) modified++;
      changes += r.history.length - 1;
      var seen = Object.create(null);
      r.qc.issues.forEach(function (i) { if (!seen[i.type]) { types[i.type] = (types[i.type] || 0) + 1; seen[i.type] = true; } });
      if (kind === 'conclusion') r.data.experts.forEach(function (name) { experts[name] = (experts[name] || 0) + 1; });
    });
    return { total: rows.length, passed: passed, pending: pending, rectification: rectification, overdue: overdue, late: late, timeoutEligible: eligible, passRate: rate(passed, rows.length), timeoutRate: rate(late, eligible), complianceRate: rate(confirmed, rows.length), modificationRate: rate(modified, rows.length), modificationCount: changes, modifiedRecords: modified,
      expertParticipation: Object.keys(experts).map(function (name) { return { name: name, count: experts[name] }; }), problemTypes: Object.keys(types).map(function (type) { return { type: type, count: types[type] }; }) };
  }
  function csvCell(v) {
    var s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function csv(rows) { return '\uFEFF' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }
  function report(s, kind, filters) {
    var rows = list(s, kind, filters), summary = stats(s, kind, filters), cfg = s.config;
    var data = [['MDT质控报表', kind === 'application' ? '申请质控' : '结论质控'], ['导出时间', iso(now())], ['筛选条件', filters || {}], ['存储版本', s.revision + 1], ['规则版本', cfg.version], ['会诊超时阈值（小时）', cfg.timeoutHours], ['指标口径', '通过率=复核通过/全部筛选记录；超时率=耗时超过阈值/有效申请时间记录（含历史已完成超时）；方案合规率=当前版本专家确认且复核通过/全部结论；修改频率=修改过记录/全部记录。待确认不计合规。专家参与度仅为参与次数，没有应参与人数，不能作参与率。'], ['数据边界', '数据来自导入/演示接入；自动规则非临床判断；通知为系统站内待办。']];
    ['passRate', 'timeoutRate', 'complianceRate', 'modificationRate'].forEach(function (k) { data.push([k, summary[k].numerator, summary[k].denominator, summary[k].value == null ? '—' : summary[k].value + '%']); });
    data.push(['问题类型分布（每类型去重到记录）', summary.problemTypes]); data.push(['专家参与次数', summary.expertParticipation]); data.push([]);
    var fs = FIELDS[kind];
    data.push(fs.map(function (f) { return f.label; }).concat(['数据来源', '记录版本', '当前规则版本', '上次质控时间', '质控状态', '缺陷及建议', '责任人', '整改期限', '当前未完成超时', '会诊耗时（小时）', '专家确认', '复核结论', '整改证据轨迹', '意见轨迹', '修改版本轨迹', '全景数据快照', '一致性评估', '审计轨迹']));
    rows.forEach(function (r) {
      data.push(fs.map(function (f) { return r.data[f.key]; }).concat([r.source, r.version, cfg.version, r.qc.checkedAt, r.qc.status, r.qc.issues, r.qc.owner, r.qc.deadline, r.isOverdue ? '是' : '否', r.elapsedHours == null ? '' : r.elapsedHours.toFixed(2), r.qc.confirmation, r.qc.review, r.qc.submissions, r.qc.comments, r.history, find(s, 'snapshot', r.data.snapshotId), kind === 'conclusion' ? consistency(s, r.id) : '', s.audit.filter(function (x) { return x.kind === kind && x.recordId === r.id; })]));
    });
    return { csv: csv(data), filename: 'MDT_' + (kind === 'application' ? '申请质控' : '结论质控') + '_' + iso(now()).slice(0, 10) + '.csv', summary: summary, count: rows.length };
  }
  function exportReport(kind, filters, inputActor) { return transact('导出质控报表', inputActor, ROLES, function (s, a) { var out = report(s, kind, filters); log(s, 'system', null, '导出质控报表', a, kind + '，' + out.count + '条，筛选' + JSON.stringify(filters || {})); return out; }); }
  function exportConsistency(id, inputActor) {
    return transact('导出一致性评估', inputActor, ROLES, function (s, a) {
      var r = requiredRecord(s, 'conclusion', id), c = consistency(s, id), rows = [['MDT一致性评估', c.patientId], ['评估说明', c.note], ['会诊版本数', c.records.length], ['差异组数', c.differences.length], ['专家当前确认', view(s, 'conclusion', r, now()).qc.confirmation || '待确认'], ['前一会诊/版本', '后一会诊/版本', '比较字段', '前值', '后值']];
      c.differences.forEach(function (pair) { pair.fields.forEach(function (f) { rows.push([pair.fromId, pair.toId, f.label, f.before, f.after]); }); });
      if (!c.hasDifferences) rows.push(['无文本差异', '', '', '', '这不等同于临床方案自动合规。']);
      log(s, 'conclusion', r, '导出一致性评估', a, '差异' + c.differences.length + '组。');
      return { csv: csv(rows), filename: 'MDT_一致性评估_' + id.replace(/[^\w\u4e00-\u9fff-]/g, '_') + '.csv' };
    });
  }
  function exportArchive(inputActor) {
    return transact('导出审计归档', inputActor, ['质控员'], function (s, a) {
      log(s, 'system', null, '导出审计归档', a, '归档包含本地数据及全部版本/审计，非外发也非自动HIS备份。');
      var archive = clone(s); archive.revision += 1;
      return { json: JSON.stringify(archive, null, 2), filename: 'MDT_审计归档_' + iso(now()).slice(0, 10) + '.json' };
    });
  }
  function acknowledge(id, inputActor) {
    return transact('读取系统待办', inputActor, ROLES, function (s, a) {
      var n = s.notifications.find(function (x) { return x.id === id; });
      if (!n) fail('NOT_FOUND', '系统待办不存在。');
      if (a.role !== '质控员' && a.name !== n.owner) fail('NOT_OWNER', '只能确认自己负责的系统待办。');
      if (n.readAt) return { noop: true, alreadyRead: true };
      n.readAt = iso(now()); log(s, n.kind, find(s, n.kind, n.recordId), '读取系统待办', a, n.message);
      return { id: id };
    });
  }
  var demoEpoch = Math.floor(now() / 3600000) * 3600000;
  function demoBatch() {
    function ago(h) { return iso(demoEpoch - h * 3600000); }
    var snapshots = [1, 2, 3].map(function (i) {
      return { id: 'DEMO-S' + i, patientId: 'DEMO-P' + i, capturedAt: ago(80), keyExams: '演示资料：检查结果已归档，具体指标与影像须由医生核对。', imageLinks: ['https://example.com/mdt-demo-image/' + i], pathology: '演示病理摘要：报告索引已关联，需临床核实。', medicationHistory: '演示用药史：既往治疗记录已归档。', cancerType: i === 1 ? '肺癌（演示）' : '结直肠癌（演示）', stage: 'III期（演示，非自动分期）', treatmentContext: '演示治疗背景：请责任专家结合病情及既往治疗讨论。' };
    });
    var applications = [
      { id: 'DEMO-A1', patientId: 'DEMO-P1', department: '健康管理中心', doctor: '王医生', requestedAt: ago(56), clinicalQuestion: '', urgency: '', snapshotId: 'DEMO-S1', consultationStatus: '待会诊', completedAt: '' },
      { id: 'DEMO-A2', patientId: 'DEMO-P2', department: '肿瘤内科', doctor: '李医生', requestedAt: ago(28), clinicalQuestion: '演示：请结合检查及既往治疗讨论个体化诊疗与随访。', urgency: '普通', snapshotId: 'DEMO-S2', consultationStatus: '已完成', completedAt: ago(20) },
      { id: 'DEMO-A3', patientId: 'DEMO-P2', department: '肿瘤内科', doctor: '李医生', requestedAt: ago(12), clinicalQuestion: '演示：患者资料更新后重新讨论方案及随访时点。', urgency: '紧急', snapshotId: 'DEMO-S2', consultationStatus: '已完成', completedAt: ago(6) },
      { id: 'DEMO-A4', patientId: 'DEMO-P3', department: '肿瘤外科', doctor: '赵医生', requestedAt: ago(72), clinicalQuestion: '演示：请补充围手术期及后续随访方案依据。', urgency: '普通', snapshotId: 'DEMO-S3', consultationStatus: '已完成', completedAt: ago(4) }
    ];
    var conclusions = [2, 3, 4].map(function (i) {
      var app = applications[i - 1];
      return { id: 'DEMO-C' + i, applicationId: app.id, patientId: app.patientId, snapshotId: app.snapshotId, departments: ['肿瘤内科', '肿瘤外科', '放疗科'], experts: ['陈专家', '周专家'], discussionPoints: '演示：结合病理、影像、既往治疗及指南适用条件讨论。', discussionConclusion: i === 4 ? '继续治疗' : '演示讨论结论：需在核实病情与适用依据后开展个体化诊疗。', recommendation: i === 3 ? '演示更新建议：补充关键检查复核后由责任专家确定进一步方案。' : '演示推荐方案：由责任专家结合检查及指南适用范围确认，不作为真实诊疗建议。', followUpPlan: i === 4 ? '' : '演示随访计划：责任医生按约定时间复核资料并记录结果。', followUpAt: '2周后（演示）', followUpOwner: app.doctor, reportId: 'DEMO-R' + i, reportAt: app.completedAt, guidelineName: i === 4 ? '' : '演示指南占位（需替换真实经审核依据）', guidelineVersion: i === 4 ? '' : '演示版', guidelineReference: i === 4 ? '' : '演示条款：非临床规范，导入真实数据时必须填写真实条款或链接。', guidelineApplicability: i === 4 ? '' : '演示适用说明：由责任专家核对肿瘤类型、分期与既往治疗。' };
    });
    // 已经加载的演示使用原始输入，刷新/再次加载也不会不断改时间或覆盖整改。
    function original(kind, xs) { return xs.map(function (d) { var r = find(store, kind, d.id); return r && r.source === '演示' ? clone(r.importedData) : d; }); }
    return { source: '演示', snapshots: original('snapshot', snapshots), applications: original('application', applications), conclusions: original('conclusion', conclusions) };
  }
  root.qcMdt = root.qcMdt || {};
  root.qcMdt.workflow = {
    fields: clone(FIELDS), roles: ROLES.slice(), statuses: STATUS.slice(), storageKey: KEY,
    status: function () { return { error: loadError, revision: store.revision }; }, refresh: refresh,
    state: function () { var s = clone(store); s.applications = list(store, 'application'); s.conclusions = list(store, 'conclusion'); return s; },
    list: function (kind, f) { return list(store, kind, f); },
    get: function (kind, id) { var r = find(store, kind, id); return r ? view(store, kind, r, now()) : null; },
    getSnapshot: function (id) { var r = find(store, 'snapshot', id); return r ? clone(r) : null; },
    stats: function (kind, f) { return stats(store, kind, f); }, consistency: function (id) { return consistency(store, id); },
    demoBatch: demoBatch, importBatch: importBatch, run: run, checkTimeouts: checkTimeouts, opinion: opinion, assign: assign, saveDraft: saveDraft, submitRectification: submitRectification,
    confirm: confirm, review: review, configure: configure, acknowledge: acknowledge, exportReport: exportReport, exportConsistency: exportConsistency, exportArchive: exportArchive
  };
})(window);
