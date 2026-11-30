/* =============================================================================
 * 登记质控 —— 数据层 registration-qc-data.js
 *
 * 页面结构 1:1 复刻 death-consistency-log.js，仅替换业务字段：
 *   deaths→cases   logs→records
 *   核验ID→审核ID  报告卡号→病例ID  患者姓名→患者标识  死亡ID→报告机构
 *   关联发病ID→诊断/ICD-10  末次随访时间→发病日期  逻辑矛盾类型→问题类型
 *   需人工干预→审核轮次  处理状态→处理状态  操作人→审核人  处理时间→审核时间
 *   处理原因→审核意见  矛盾类型/处理状态/核验规则字典→审核轮次/审核人角色/问题类型
 *
 * F01 审核流程落库 / F02 病例审核历史 / F03 状态 / F04 角色 / F05 时间
 * F06 清单 / F07 三维度耗时 / F08 结构化报表 / F09 状态更新 / F10 病例自动关联
 * F11 权限矩阵 / F12 API 契约 / F13 报告 / F14 字典
 * 边界：固定种子模拟数据 + localStorage，未对接上游登记库与真实鉴权。
 * ============================================================================= */
(function () {
  'use strict';
  var LS_KEY = 'registration-qc-v1';

  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function rngOf(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function stampOf(d) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function nowStr() { return stampOf(new Date()); }
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  function dayAgo(n) { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; }

  /* ---------------- 常量 ---------------- */
  var STATUSES = ['待审核', '已通过', '已驳回'];
  var ORGS = ['江西省肿瘤医院', '南昌大学第一附属医院', '南昌市第一医院', '江西省妇幼保健院', '赣州市肿瘤医院', '九江市第一人民医院'];
  var REGIONS = ['南昌市', '南昌市', '南昌市', '南昌市', '赣州市', '九江市'];
  var TUMORS = [
    { icd10: 'C34.9', diagnosis: '肺恶性肿瘤', cancer: '肺' }, { icd10: 'C16.9', diagnosis: '胃恶性肿瘤', cancer: '胃' },
    { icd10: 'C50.9', diagnosis: '乳腺恶性肿瘤', cancer: '乳腺' }, { icd10: 'C18.9', diagnosis: '结肠恶性肿瘤', cancer: '结直肠' },
    { icd10: 'C22.0', diagnosis: '肝恶性肿瘤', cancer: '肝' }, { icd10: 'C15.9', diagnosis: '食管恶性肿瘤', cancer: '食管' },
    { icd10: 'C73.9', diagnosis: '甲状腺恶性肿瘤', cancer: '甲状腺' }
  ];
  var SURNAMES = ['张', '李', '王', '赵', '刘', '陈', '杨', '黄', '周', '吴', '徐', '孙'];
  var AUDITORS = ['张三', '李四', '王芳', '周敏', '赵敏', '刘洋'];
  var DICT_GROUPS = [
    { key: 'rounds', label: '审核轮次', hint: 'F01 审核轮次取值' },
    { key: 'roles', label: '审核人角色', hint: 'F04 筛选项与审核录入取值' },
    { key: 'problems', label: '问题类型', hint: 'F09 驳回时的问题分类' }
  ];
  var PERM_COLS = [
    { key: 'view', label: '查看审核记录' }, { key: 'export', label: '导出清单/报表' },
    { key: 'update', label: '更新审核状态' }, { key: 'report', label: '生成审核报告' },
    { key: 'config', label: '配置字典与权限' }
  ];
  var SCOPES = [
    { value: 'all', label: '全部数据' }, { value: 'subtree', label: '本机构及下级' },
    { value: 'ownorg', label: '仅本机构' }, { value: 'self', label: '仅本人' }
  ];
  var ROLES = [
    { name: '省级复审员', desc: '省级 / 全局', org: '江西省肿瘤医院', region: '江西省', roleCode: 'A2', auditor: '周敏' },
    { name: '市级初审员', desc: '市级 / 区域质控中心', org: '南昌市第一医院', region: '南昌市', roleCode: 'A1', auditor: '李四' },
    { name: '医院质控员', desc: '医疗机构质控员', org: '江西省肿瘤医院', region: '南昌市', roleCode: 'A3', auditor: '王芳' },
    { name: '个人审核员', desc: '个人审核员视角', org: '南昌大学第一附属医院', region: '南昌市', roleCode: 'A1', auditor: '张三' },
    { name: '系统管理员', desc: '平台管理员', org: '江西省肿瘤医院', region: '江西省', roleCode: 'A3', auditor: '管理员' }
  ];
  var REJECT_OPINIONS = [
    'ICD-10 编码与病理描述不一致，请核对后重新上报。', '发病日期晚于报告日期，日期逻辑异常，需修正。',
    '诊断依据仅填「临床」，缺少病理学依据，请补充。', '解剖部位与形态学编码不匹配，请核实 ICD-O-3。',
    '报告卡缺少联系人及户籍详细地址，请补全关键信息。', '该病例与历史登记记录疑似重复，请核实是否重卡。'
  ];
  var PASS_OPINIONS = ['资料完整，编码与病理一致，审核通过。', '复核无误，同意通过。', '已按上轮意见修正，本轮通过。', ''];

  /* ---------------- 种子数据 ---------------- */
  function seedDict() {
    return {
      rounds: [
        { code: 'R1', name: '初审轮', desc: '第一轮初审', order: 1, enabled: true },
        { code: 'R2', name: '复审轮', desc: '第二轮复审', order: 2, enabled: true },
        { code: 'R3', name: '终审轮', desc: '第三轮终审', order: 3, enabled: true }
      ],
      roles: [
        { code: 'A1', name: '初审员', desc: '负责初审', order: 1, enabled: true },
        { code: 'A2', name: '复审员', desc: '负责复审', order: 2, enabled: true },
        { code: 'A3', name: '质控管理员', desc: '负责终审', order: 3, enabled: true }
      ],
      problems: [
        { code: 'P1', name: '编码错误', desc: 'ICD 编码与描述不符', order: 1, enabled: true },
        { code: 'P2', name: '日期逻辑异常', desc: '日期先后关系矛盾', order: 2, enabled: true },
        { code: 'P3', name: '诊断依据不足', desc: '缺少病理学依据', order: 3, enabled: true },
        { code: 'P4', name: '部位与形态学不符', desc: 'Topo/Morp 不匹配', order: 4, enabled: true },
        { code: 'P5', name: '关键信息缺项', desc: '必填字段缺失', order: 5, enabled: true },
        { code: 'P6', name: '重复上报', desc: '疑似重卡', order: 6, enabled: true }
      ]
    };
  }
  function seedPerms() {
    return [
      { role: '省级复审员', view: 1, export: 1, update: 1, report: 1, config: 0, scope: 'all' },
      { role: '市级初审员', view: 1, export: 1, update: 1, report: 1, config: 0, scope: 'subtree' },
      { role: '医院质控员', view: 1, export: 1, update: 1, report: 0, config: 0, scope: 'ownorg' },
      { role: '个人审核员', view: 1, export: 0, update: 0, report: 0, config: 0, scope: 'self' },
      { role: '系统管理员', view: 1, export: 1, update: 1, report: 1, config: 1, scope: 'all' }
    ];
  }
  function buildSeed() {
    var r = rngOf(20261124), cases = [], records = [], seq = 0;
    var pick = function (arr) { return arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))]; };
    for (var i = 0; i < 48; i++) {
      var oi = Math.floor(r() * ORGS.length), t = pick(TUMORS);
      var inc = dayAgo(Math.floor(r() * 95) + 2);
      var rep = new Date(inc.getTime()); rep.setDate(rep.getDate() + 1 + Math.floor(r() * 5));
      cases.push({
        caseId: 'CASE-2026' + pad(i + 1, 3), org: ORGS[oi], region: REGIONS[oi], cancer: t.cancer,
        patient: pick(SURNAMES) + '*', sex: r() < 0.52 ? '男' : '女', age: 38 + Math.floor(r() * 42),
        icd10: t.icd10, diagnosis: t.diagnosis, incidenceDate: fmtDate(inc), reportDate: fmtDate(rep)
      });
    }
    cases.forEach(function (c, ci) {
      var roundCount = 2 + Math.floor(r() * 3), hasPending = ci % 3 === 0;
      var cursor = dayAgo(Math.floor(r() * 80) + 1);
      for (var k = 1; k <= roundCount; k++) {
        var pending = k === roundCount && hasPending;
        var rejected = !pending && r() < 0.19;
        var status = pending ? '待审核' : (rejected ? '已驳回' : '已通过');
        var prob = rejected ? 'P' + (1 + Math.floor(r() * 6)) : '';
        seq++;
        cursor = new Date(cursor.getTime() + (6 + Math.floor(r() * 60)) * 3600 * 1000);
        if (cursor > new Date()) cursor = new Date();
        records.push({
          auditId: pending ? 'PEND-' + pad(seq, 5) : 'AUD-2026-' + pad(seq, 5),
          caseId: c.caseId, round: 'R' + Math.min(k, 3), role: 'A' + Math.min(k, 3),
          auditor: pick(AUDITORS), problemType: prob, problems: prob ? [prob] : [],
          opinion: pending ? '' : (rejected ? pick(REJECT_OPINIONS) : pick(PASS_OPINIONS)),
          status: status, auditTime: stampOf(cursor), durationH: Math.round((2 + r() * 70) * 10) / 10,
          org: c.org, region: c.region, history: []
        });
      }
    });
    return { cases: cases, records: records, dict: seedDict(), perms: seedPerms(), seq: seq };
  }
  function loadDb() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return buildSeed();
      var d = JSON.parse(raw);
      if (!d || !d.records || !d.records.length || !d.dict || !d.perms) return buildSeed();
      d.records.forEach(function (l) { if (!l.history) l.history = []; });
      return d;
    } catch (e) { return buildSeed(); }
  }
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e) {} }
  var DB = loadDb();

  /* ---------------- 查询 ---------------- */
  function caseById(id) { for (var i = 0; i < DB.cases.length; i++) if (DB.cases[i].caseId === id) return DB.cases[i]; return null; }
  function recordById(id) { for (var i = 0; i < DB.records.length; i++) if (DB.records[i].auditId === id) return DB.records[i]; return null; }
  function dictNames(kind) { return (DB.dict[kind] || []).map(function (x) { return x.name; }); }
  function dictList(kind, onlyEnabled) {
    var l = (DB.dict[kind] || []).slice();
    if (onlyEnabled) l = l.filter(function (x) { return x.enabled; });
    return l.sort(function (a, b) { return a.order - b.order; });
  }
  function dictName(kind, code) {
    var hit = (DB.dict[kind] || []).filter(function (x) { return x.code === code; })[0];
    return hit ? hit.name : (code || '—');
  }
  function dictRefCount(kind, code) {
    return DB.records.filter(function (r) {
      if (kind === 'rounds') return r.round === code;
      if (kind === 'roles') return r.role === code;
      if (kind === 'problems') return (r.problems || []).indexOf(code) >= 0 || r.problemType === code;
      return false;
    }).length;
  }
  function roleOf(name) { return ROLES.filter(function (x) { return x.name === name; })[0] || ROLES[0]; }
  function permOf(role) { return DB.perms.filter(function (p) { return p.role === role; })[0] || DB.perms[4]; }
  function setPermFlag(role, key, val) { var p = permOf(role); p[key] = val ? 1 : 0; save(); }
  function setScope(role, scope) { permOf(role).scope = scope; save(); }
  function scopeLabel(scope) { var h = SCOPES.filter(function (s) { return s.value === scope; })[0]; return h ? h.label : scope; }

  /* 记录 + 关联病例主记录上下文（不新增对象，仅补齐展示/统计维度字段） */
  function joined(rec) {
    var o = {}, k, c = caseById(rec.caseId) || {};
    for (k in rec) if (Object.prototype.hasOwnProperty.call(rec, k)) o[k] = rec[k];
    o.org = c.org || rec.org || '—'; o.region = c.region || rec.region || '—'; o.cancer = c.cancer || '—';
    o.patient = c.patient || '—'; o.sex = c.sex || '—'; o.age = c.age || '—';
    o.incidenceDate = c.incidenceDate || '—'; o.reportDate = c.reportDate || '—';
    o.icd10 = c.icd10 || '—'; o.diagnosis = c.diagnosis || '—';
    o.roundName = dictName('rounds', rec.round); o.roleName = dictName('roles', rec.role);
    o.problemName = rec.problemType ? dictName('problems', rec.problemType) : '—';
    return o;
  }

  /* F11 统一行级数据权限过滤器 */
  function scoped(roleName) {
    var u = roleOf(roleName), scope = permOf(roleName).scope;
    return DB.records.filter(function (rec) {
      if (scope === 'all') return true;
      if (scope === 'subtree') return rec.region === u.region || rec.org === u.org;
      if (scope === 'ownorg') return rec.org === u.org;
      if (scope === 'self') return rec.auditor === u.auditor;
      return true;
    });
  }
  function presetRange(p) {
    var today = new Date();
    if (p === '近7天') return { start: fmtDate(dayAgo(6)), end: fmtDate(today) };
    if (p === '近30天') return { start: fmtDate(dayAgo(29)), end: fmtDate(today) };
    if (p === '本月') return { start: fmtDate(new Date(today.getFullYear(), today.getMonth(), 1)), end: fmtDate(today) };
    return { start: '', end: '' };
  }
  /* 工作台筛选（F03 状态 / F04 角色 / 病例定位） */
  function filteredList(f, role) {
    f = f || {}; var kw = String(f.caseId || '').trim().toLowerCase();
    return scoped(role).filter(function (rec) {
      if (f.role && rec.role !== f.role && dictName('roles', rec.role) !== f.role) return false;
      if (f.status && rec.status !== f.status) return false;
      if (kw) {
        var j = joined(rec);
        if (String(j.caseId).toLowerCase().indexOf(kw) < 0 &&
          String(rec.auditId).toLowerCase().indexOf(kw) < 0 &&
          String(j.patient).toLowerCase().indexOf(kw) < 0) return false;
      }
      return true;
    });
  }
  /* 分析页筛选（机构 / 角色 / 维度 / 时间） */
  function recordsInScope(af, role) {
    af = af || {}; var r = presetRange(af.datePreset || '全部');
    return scoped(role).filter(function (rec) {
      if (af.org && rec.org !== af.org) return false;
      if (af.role && rec.role !== af.role && dictName('roles', rec.role) !== af.role) return false;
      var day = rec.auditTime.slice(0, 10);
      if (r.start && day < r.start) return false;
      if (r.end && day > r.end) return false;
      return true;
    });
  }
  function overall(list) {
    var done = list.filter(function (r) { return r.status !== '待审核'; });
    var rejected = list.filter(function (r) { return r.status === '已驳回'; }).length;
    var sum = done.reduce(function (s, r) { return s + (Number(r.durationH) || 0); }, 0);
    return {
      total: list.length, done: done.length, rejected: rejected,
      avgH: done.length ? Math.round(sum / done.length * 10) / 10 : 0,
      rejectRate: done.length ? Math.round(rejected / done.length * 1000) / 10 : 0
    };
  }
  /* 两级分组：一级=维度主分组，二级=维度明细（与「地区 → 机构」同构） */
  function statsRows(af, role) {
    var list = recordsInScope(af, role).map(joined), dim = af.dim || 'org';
    var isAud = dim === 'auditor' || dim === '按审核人';
    var isCase = dim === 'caseId' || dim === '按病例';
    var firstKey = isAud ? 'auditor' : (isCase ? 'caseId' : 'org');
    var secondKey = isAud ? 'org' : (isCase ? 'roundName' : 'auditor');
    var groups = {};
    list.forEach(function (j) {
      var k1 = j[firstKey] || '—', k2 = j[secondKey] || '—';
      if (!groups[k1]) groups[k1] = { name: k1, rows: [], children: {} };
      groups[k1].rows.push(j);
      if (!groups[k1].children[k2]) groups[k1].children[k2] = { name: k2, rows: [] };
      groups[k1].children[k2].rows.push(j);
    });
    var agg = function (rows) { var o = overall(rows); return { count: o.total, avgH: o.avgH, rejectRate: o.rejectRate }; };
    var rows = Object.keys(groups).sort().map(function (k1) {
      var g = groups[k1], a = agg(g.rows);
      return {
        name: k1, count: a.count, avgH: a.avgH, rejectRate: a.rejectRate,
        children: Object.keys(g.children).sort().map(function (k2) {
          var c = g.children[k2], b = agg(c.rows);
          return { name: k2, count: b.count, avgH: b.avgH, rejectRate: b.rejectRate };
        })
      };
    });
    return { rows: rows, total: agg(list), count: list.length, list: list };
  }
  function distinctOf(key) {
    var seen = {}, out = [];
    DB.cases.forEach(function (c) { var v = c[key]; if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out.sort();
  }

  /* ---------------- 写操作 ---------------- */
  function nextAuditId() { DB.seq = (DB.seq || 0) + 1; return 'AUD-' + new Date().getFullYear() + '-' + pad(DB.seq, 5); }
  /* F09 更新审核状态：审核ID/审核人/审核时间由系统写入，每次变更追加一条处理记录留痕 */
  function submitAudit(auditId, payload, user) {
    var rec = recordById(auditId);
    if (!rec || rec.status !== '待审核') return { ok: false, msg: '该记录不是待审核状态，无法更新' };
    rec.auditId = nextAuditId();
    rec.status = payload.status; rec.auditor = user.auditor; rec.role = user.roleCode;
    rec.problemType = payload.status === '已驳回' ? (payload.problemType || '') : '';
    rec.problems = rec.problemType ? [rec.problemType] : [];
    rec.opinion = String(payload.opinion || '').slice(0, 200);
    rec.auditTime = nowStr(); rec.durationH = Math.round((2 + Math.random() * 24) * 10) / 10;
    rec.history = rec.history || [];
    rec.history.push({ auditId: rec.auditId, status: rec.status, auditor: rec.auditor, auditTime: rec.auditTime, opinion: rec.opinion });
    save(); return { ok: true, record: rec };
  }
  /* 模拟上游登记：追加若干条待审核记录（原型演示入口，非业务按钮） */
  function pushUpstream() {
    var n = 0;
    for (var i = 0; i < 3; i++) {
      var c = DB.cases[(DB.seq + i * 7) % DB.cases.length];
      DB.seq++; n++;
      DB.records.push({
        auditId: 'PEND-' + pad(DB.seq, 5), caseId: c.caseId, round: 'R1', role: 'A1',
        auditor: '—', problemType: '', problems: [], opinion: '', status: '待审核',
        auditTime: nowStr(), durationH: 0, org: c.org, region: c.region, history: []
      });
    }
    save(); return n;
  }
  function saveDictItem(kind, item, isEdit) {
    var list = DB.dict[kind]; if (!list) return { ok: false, msg: '未知字典分类' };
    if (!isEdit) {
      if (list.some(function (x) { return x.code === item.code; })) return { ok: false, msg: '字典编码已存在' };
      list.push({ code: item.code, name: item.name, desc: item.desc || '', order: Number(item.order) || 0, enabled: true });
    } else {
      var hit = list.filter(function (x) { return x.code === item.code; })[0];
      if (!hit) return { ok: false, msg: '字典项不存在' };
      hit.name = item.name; hit.desc = item.desc || ''; hit.order = Number(item.order) || 0;
    }
    save(); return { ok: true };
  }
  function toggleDictItem(kind, code) {
    var hit = (DB.dict[kind] || []).filter(function (x) { return x.code === code; })[0];
    if (!hit) return { ok: false };
    hit.enabled = !hit.enabled; save(); return { ok: true, enabled: hit.enabled };
  }

  /* ---------------- 导出 ---------------- */
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
  function download(filename, content) {
    try {
      var blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
      return true;
    } catch (e) { return false; }
  }
  var LIST_HEAD = ['审核ID', '病例ID', '患者标识', '报告机构', '诊断/ICD-10', '发病日期', '问题类型', '审核轮次', '处理状态', '审核人', '审核时间', '审核意见'];
  function listCsvRows(list) {
    return [LIST_HEAD].concat(list.map(function (r) {
      var j = joined(r);
      return [j.auditId, j.caseId, j.patient, j.org, j.diagnosis + '/' + j.icd10, j.incidenceDate,
        j.problemName, j.roundName, j.status, j.auditor, j.auditTime, j.opinion || '—'];
    }));
  }
  var REPORT_HEAD = ['auditId', 'caseId', 'patient', 'org', 'region', 'diagnosis', 'icd10', 'incidenceDate', 'round', 'role', 'auditor', 'problemType', 'status', 'auditTime', 'opinion', 'durationH'];
  function reportCsvRows(list) {
    return list.map(function (r) {
      var j = joined(r);
      return [j.auditId, j.caseId, j.patient, j.org, j.region, j.diagnosis, j.icd10, j.incidenceDate,
        j.round, j.role, j.auditor, j.problemType || '', j.status, j.auditTime, j.opinion || '', j.durationH];
    });
  }

  /* F12 开放接口契约（仅契约，无网关实现） */
  var API_CONTRACT = {
    method: 'GET', path: '/api/registration-qc/records',
    desc: '按条件分页查询审核流程记录（只读）',
    params: [
      ['caseId', 'string', '否', '病例ID，按病例查询完整审核历史（F02）'],
      ['auditId', 'string', '否', '审核ID，获取单条审核记录'],
      ['status', 'string', '否', '待审核 / 已通过 / 已驳回'],
      ['role', 'string', '否', '审核人角色字典编码（F04）'],
      ['dateStart / dateEnd', 'date', '否', '审核时间范围（F05）'],
      ['page / pageSize', 'integer', '否', '分页，默认 1 / 20']
    ],
    sample: {
      code: 0, page: 1, pageSize: 20, total: 1,
      items: [{ auditId: 'AUD-2026-00012', caseId: 'CASE-2026001', patient: '张*', org: '南昌市第一医院', round: 'R1', role: 'A1', auditor: '张三', problemType: 'P1', status: '已驳回', auditTime: '2026-04-01 15:20:00', opinion: 'ICD 编码与病理描述不一致，退回修正。', durationH: 12.5 }]
    }
  };

  window.RQC_DATA = {
    db: function () { return DB; }, LS_KEY: LS_KEY, CURRENT_USER: '管理员',
    statuses: STATUSES, orgs: ORGS, regions: REGIONS, dictGroups: DICT_GROUPS,
    permCols: PERM_COLS, scopes: SCOPES, roles: ROLES, auditors: AUDITORS,
    rejectOpinions: REJECT_OPINIONS, passOpinions: PASS_OPINIONS,
    caseById: caseById, recordById: recordById, joined: joined,
    dictNames: dictNames, dictList: dictList, dictName: dictName, dictRefCount: dictRefCount,
    roleOf: roleOf, permOf: permOf, setPermFlag: setPermFlag, setScope: setScope, scopeLabel: scopeLabel,
    scoped: scoped, filteredList: filteredList, recordsInScope: recordsInScope,
    overall: overall, statsRows: statsRows, distinctOf: distinctOf, presetRange: presetRange,
    submitAudit: submitAudit, pushUpstream: pushUpstream, saveDictItem: saveDictItem, toggleDictItem: toggleDictItem,
    csvCell: csvCell, download: download, listHead: LIST_HEAD, listCsvRows: listCsvRows,
    reportHead: REPORT_HEAD, reportCsvRows: reportCsvRows,
    apiContract: API_CONTRACT, esc: esc, nowStr: nowStr, save: save,
    reset: function () {
      var fresh = buildSeed();
      DB.cases = fresh.cases; DB.records = fresh.records; DB.dict = fresh.dict;
      DB.perms = fresh.perms; DB.seq = fresh.seq; save();
    }
  };
})();
