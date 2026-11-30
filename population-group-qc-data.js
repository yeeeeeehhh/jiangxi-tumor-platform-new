/* ============================================================================
 * population-group-qc-data.js — 人群纳管与分组质控 · 数据层（window.PGCD）
 *
 * 对照《人群纳管与分组质控》3 张主表 / 24 个功能点：
 *   1) 高危人群纳管主记录 {纳管ID, 患者ID, 纳管依据, 纳管时间, 审核医生, 审核状态}
 *   2) 患者标准化健康档案 {档案ID, 患者ID, 健康数据 JSON, 最后更新时间}
 *   3) 患者分组与干预策略 {分组ID, 分组名称, 分组条件, 成员列表, 随访计划ID, 科研邀请ID}
 *
 * 三张表共用同一份患者主数据池（模拟 HIS/筛查/门诊来源），
 * 使「某患者」的纳管、档案、分组可交叉核对——这是本模块质控的闭环主键。
 * 接真实系统时只替换本文件的 seedAll / reloadSource。
 *
 * 纯前端原型：localStorage（jx.pgc.*.v1），schema 不符整组重播种。
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具 ==================== */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtDT(d) { return dateStr(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function now() { return fmtDT(new Date()); }
  function today() { return dateStr(new Date()); }
  function parseDT(s) {
    if (!s) return null;
    var t = new Date(String(s).replace(/-/g, '/').replace('T', ' '));
    return isNaN(t.getTime()) ? null : t;
  }
  function addDays(ds, n) {
    var d = parseDT(String(ds).slice(0, 10) + ' 00:00'); if (!d) return ds;
    d.setDate(d.getDate() + n); return dateStr(d);
  }
  function addHours(ds, h) {
    var d = parseDT(String(ds).slice(0, 10) + ' 00:00'); if (!d) return ds;
    d.setMinutes(d.getMinutes() + Math.round(h * 60)); return fmtDT(d);
  }
  function dayDiff(a, b) {
    var da = parseDT(String(a || '').slice(0, 10) + ' 00:00'), db = parseDT(String(b || '').slice(0, 10) + ' 00:00');
    if (!da || !db) return null;
    return Math.round((db - da) / 86400000);
  }
  function hoursBetween(a, b) {
    var da = parseDT(a), db = parseDT(b);
    if (!da || !db) return null;
    return Math.round((db - da) / 3600000 * 10) / 10;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function seedOf(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function pick(arr, i) { return arr[((i % arr.length) + arr.length) % arr.length]; }
  function getPath(o, p) {
    var a = String(p).split('.'), c = o, i;
    for (i = 0; i < a.length; i++) { if (c == null) return undefined; c = c[a[i]]; }
    return c;
  }
  function uid(pre, list) {
    var max = 0;
    (list || []).forEach(function (x) { var n = parseInt(String(x.id).replace(/\D/g, ''), 10); if (!isNaN(n) && n > max) max = n; });
    return pre + pad(String(max + 1));
  }

  /* ==================== localStorage ==================== */
  var SCHEMA = 1;
  var K = {
    meta: 'jx.pgc.meta.v1', patients: 'jx.pgc.patients.v1', enrolls: 'jx.pgc.enrolls.v1',
    archives: 'jx.pgc.archives.v1', groups: 'jx.pgc.groups.v1'
  };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }

  /* ==================== 枚举与口径 ==================== */
  var BASIS = ['诊断', '筛查', '家族史'];
  var RELATIONS = ['父亲', '母亲', '兄弟', '姐妹', '子女'];
  var ENROLL_ST = ['待质控', '已通过', '需整改'];
  var ARCH_ST = ['待质控', '已通过', '低质量'];
  var GROUP_ST = ['待质控', '已通过', '高风险'];
  var GROUP_KINDS = ['高危', '常规', '科研'];
  var TUMORS = ['肺', '乳腺', '结直肠', '胃', '肝', '宫颈'];
  var STAGES = ['I', 'II', 'IIIa', 'IIIb', 'IV'];
  var TNMS = ['T1N0M0', 'T2N1M0', 'T3N1M0', 'T3N2M0', 'T4N2M1'];
  var FIELDS = ['tumor', 'stage', 'age', 'sex', 'risk', 'tnm'];
  var FIELD_CN = { tumor: '肿瘤类型', stage: '临床分期', age: '年龄', sex: '性别', risk: '风险分级', tnm: 'TNM 分期' };
  var OPS = ['=', 'in', '>=', '<='];
  var ACTORS = ['王丽', '陈涛', '刘敏'];
  var DEPTS = ['肿瘤内科', '胸外科', '乳腺外科', '消化内科', '放疗科'];
  var SER = '严重', WARN = '警告';
  var TIMELINESS_HOURS = 72;   // 确诊后 72 小时内完成纳管
  var ARCHIVE_STALE_DAYS = 30; // 档案 30 天未更新即滞后

  /* 标准健康档案结构定义（校验结构完整性 / 关键字段准确性用） */
  var ARCHIVE_SCHEMA = [
    { path: 'basic.name', label: '姓名', type: 'string', required: true },
    { path: 'basic.sex', label: '性别', type: 'enum', enums: ['男', '女'], required: true },
    { path: 'basic.age', label: '年龄', type: 'number', min: 0, max: 120, required: true },
    { path: 'basic.idNo', label: '身份证号', type: 'string', required: true },
    { path: 'tumor.tumorType', label: '肿瘤类型', type: 'string', required: true },
    { path: 'tumor.stage', label: '临床分期', type: 'enum', enums: STAGES.concat(['未知']), required: true },
    { path: 'tumor.tnm', label: 'TNM 分期', type: 'string', required: false },
    { path: 'treatment.surgery', label: '手术方式', type: 'string', required: true },
    { path: 'treatment.therapy', label: '放化疗方案', type: 'string', required: true },
    { path: 'followup.lastVisit', label: '末次随访', type: 'date', required: true },
    { path: 'contact.phone', label: '联系电话', type: 'string', required: true }
  ];
  var SURGERY = ['根治性切除', '扩大根治切除', '姑息性切除', '局部切除', '未手术'];
  var THERAPY = ['未开始', '术后辅助化疗', '同步放化疗', '单纯放疗', '靶向治疗', '免疫治疗'];
  /* 分组互斥表：同一患者同时落在这两类分组里即判「分组矛盾」 */
  var EXCLUSIVE = { '高危': ['常规'], '常规': ['高危'] };

  function mk(code, level, reason, suggest) {
    return { code: code, level: level, reason: reason, suggest: suggest };
  }

  /* ==================== 内存态 ==================== */
  var patients = lsGet(K.patients, []);
  var enrolls = lsGet(K.enrolls, []);
  var archives = lsGet(K.archives, []);
  var groups = lsGet(K.groups, []);
  function savePatients() { lsSet(K.patients, patients); }
  function saveEnrolls() { lsSet(K.enrolls, enrolls); }
  function saveArchives() { lsSet(K.archives, archives); }
  function saveGroups() { lsSet(K.groups, groups); }

  /* ==================== 校验规则 ==================== */

  /* 纳管依据合规性：家族史须 ≥2 名一级亲属确诊；依据为空/说明含糊判模糊 */
  function checkBasis(e) {
    var issues = [], rel = [];
    if (!e.basis) {
      issues.push(mk('依据缺失', SER, '未填写纳管依据', '补充纳管依据（诊断 / 筛查 / 家族史）'));
    } else if (e.basis === '家族史') {
      rel = (e.relatives || []).filter(function (r) { return r.confirmed; });
      if (rel.length < 2) {
        issues.push(mk('依据不足', SER, '家族史需至少 2 名一级亲属确诊，当前有效 ' + rel.length + ' 名', '补充一级亲属的病理报告或出院记录'));
      }
      if (!e.basisDetail || String(e.basisDetail).trim().length < 6) {
        issues.push(mk('依据模糊', SER, '家族史说明过于笼统，无法核对', '写明亲属关系、确诊肿瘤与确诊时间'));
      }
    } else if (e.basis === '诊断') {
      if (!e.basisDetail || String(e.basisDetail).trim().length < 6) {
        issues.push(mk('依据模糊', SER, '诊断依据未写明确诊信息', '补充病理号 / 出院记录号 / 确诊日期'));
      }
    } else if (e.basis === '筛查') {
      if (!e.basisDetail || String(e.basisDetail).trim().length < 6) {
        issues.push(mk('依据模糊', SER, '筛查依据未写明筛查项目与结果', '补充筛查项目、结果与报告号'));
      }
    }
    if (!patientOf(e.patientId)) issues.push(mk('患者不存在', SER, '患者ID「' + (e.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
    var serious = issues.filter(function (x) { return x.level === SER; }).length;
    return { ok: serious === 0, issues: issues };
  }

  /* 纳管时间及时性：确诊后 72 小时内须完成纳管 */
  function checkTimeliness(e) {
    var h = hoursBetween(e.diagDate, e.enrollAt), issues = [];
    if (h == null) {
      issues.push(mk('时间缺失', SER, '确诊日期或纳管时间缺失，无法核算时限', '补齐确诊日期与纳管时间'));
      return { ok: false, hours: null, limit: TIMELINESS_HOURS, issues: issues };
    }
    if (h < 0) {
      issues.push(mk('时间异常', SER, '纳管时间（' + e.enrollAt + '）早于确诊日期（' + e.diagDate + '）', '核对两个时间点的来源'));
    } else if (h > TIMELINESS_HOURS) {
      issues.push(mk('纳管超时', SER, '确诊后 ' + h + ' 小时完成纳管，超过 ' + TIMELINESS_HOURS + ' 小时时限（超时 ' + (h - TIMELINESS_HOURS).toFixed(1) + ' 小时）', '核实延迟原因并纳入人工复核'));
    }
    return { ok: issues.filter(function (x) { return x.level === SER; }).length === 0, hours: h, limit: TIMELINESS_HOURS, issues: issues };
  }

  function enrollIssues(e) {
    var a = checkBasis(e), b = checkTimeliness(e);
    return { basis: a, time: b, issues: a.issues.concat(b.issues) };
  }

  /* 档案：结构完整性（评分）+ 关键字段准确性（与来源系统比对）+ 更新及时性 */
  function checkArchive(a) {
    var issues = [], okW = 0, totalW = 0, missing = [];
    ARCHIVE_SCHEMA.forEach(function (f) {
      var w = f.required ? 2 : 1; totalW += w;
      var v = getPath(a.data, f.path);
      var empty = (v === undefined || v === null || String(v).trim() === '');
      if (empty) {
        missing.push(f.path);
        issues.push(mk('字段缺失', f.required ? SER : WARN, (f.label || f.path) + '（' + f.path + '）' + (f.required ? '缺失（必填）' : '缺失（选填）'), '补充' + (f.label || f.path)));
        return;
      }
      if (f.type === 'number' && (isNaN(Number(v)) || (f.min != null && Number(v) < f.min) || (f.max != null && Number(v) > f.max))) {
        issues.push(mk('格式错误', SER, (f.label || f.path) + '取值「' + v + '」不是合法数值', '按数值回写，范围 ' + f.min + '~' + f.max)); return;
      }
      if (f.type === 'enum' && (f.enums || []).indexOf(String(v)) < 0) {
        issues.push(mk('格式错误', SER, (f.label || f.path) + '取值「' + v + '」不在枚举内（' + (f.enums || []).join('/') + '）', '改用标准枚举值')); return;
      }
      if (f.type === 'date' && !parseDT(String(v).slice(0, 10) + ' 00:00')) {
        issues.push(mk('格式错误', WARN, (f.label || f.path) + '「' + v + '」不是合法日期', '改为 YYYY-MM-DD')); return;
      }
      okW += w;
    });
    var score = totalW ? Math.round(100 * okW / totalW) : 0;

    /* 关键字段与来源系统（患者主数据）一致性 */
    var p = patientOf(a.patientId), drift = 0;
    if (p) {
      var age = Number(getPath(a.data, 'basic.age')), sex = getPath(a.data, 'basic.sex'), tt = getPath(a.data, 'tumor.tumorType'), st = getPath(a.data, 'tumor.stage');
      if (!isNaN(age) && Math.abs(age - p.age) >= 1) { drift++; issues.push(mk('数据漂移', WARN, '档案年龄 ' + age + ' 与来源系统 ' + p.age + ' 不一致', '以来源系统为准回写年龄')); }
      if (sex && sex !== p.sex) { drift++; issues.push(mk('数据漂移', SER, '档案性别「' + sex + '」与来源系统「' + p.sex + '」不一致', '以身份证信息为准核正')); }
      if (tt && tt !== p.tumor) { drift++; issues.push(mk('数据漂移', WARN, '肿瘤类型「' + tt + '」与来源系统「' + p.tumor + '」不一致', '核对病理报告后回写')); }
      if (st && st !== p.stage) { drift++; issues.push(mk('数据漂移', WARN, '临床分期「' + st + '」与来源系统「' + p.stage + '」不一致', '以分期评估记录为准')); }
    } else {
      issues.push(mk('患者不存在', SER, '患者ID「' + (a.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
    }

    var days = dayDiff(a.updatedAt, today());
    if (days != null && days > ARCHIVE_STALE_DAYS) {
      issues.push(mk('更新滞后', WARN, '档案已 ' + days + ' 天未更新（阈值 ' + ARCHIVE_STALE_DAYS + ' 天）', '补充最近一次随访、治疗与复查信息'));
    }
    var serious = issues.filter(function (x) { return x.level === SER; }).length;
    var reqMissing = missing.filter(function (x) { return ARCHIVE_SCHEMA.some(function (f) { return f.path === x && f.required; }); }).length;
    var low = score < 80 || reqMissing >= 2 || drift >= 2;
    return { ok: serious === 0, score: score, issues: issues, missing: missing, days: days, drift: drift, low: low };
  }

  /* 分组逻辑合理性 */
  function checkGroup(g) {
    var issues = [], rules = (g.condition && g.condition.rules) || [];
    if (!rules.length) {
      issues.push(mk('逻辑缺失', SER, '分组条件为空，成员归属无法判定', '补充结构化入组条件（字段 / 运算符 / 阈值）'));
    }
    rules.forEach(function (r) {
      if (FIELDS.indexOf(r.field) < 0) issues.push(mk('条件非法', SER, '条件字段「' + r.field + '」不在患者主数据字段内', '改用：' + FIELDS.join(' / ')));
      if (OPS.indexOf(r.op) < 0) issues.push(mk('条件非法', SER, '运算符「' + r.op + '」不受支持', '改用：= / in / >= / <='));
      if (!r.value || (Array.isArray(r.value) && !r.value.length)) issues.push(mk('条件非法', SER, '条件「' + (FIELD_CN[r.field] || r.field) + '」未填阈值', '补齐阈值'));
    });
    if (g.kind === '高危') {
      var hasHigh = rules.some(function (r) {
        if (r.field === 'stage' && r.op === 'in') return (r.value || []).some(function (v) { return String(v).indexOf('III') === 0 || String(v) === 'IV'; });
        if (r.field === 'risk' && r.op === 'in') return (r.value || []).indexOf('高') >= 0;
        if (r.field === 'risk' && r.op === '=') return String(r.value) === '高';
        return false;
      });
      if (!hasHigh) issues.push(mk('逻辑不合理', SER, '高危组条件未包含「TNM III 期及以上」或「风险=高」，与临床定义不符', '把 IIIa/IIIb/IV 期或风险分级纳入条件'));
    }
    if (!g.members || !g.members.length) issues.push(mk('成员为空', WARN, '分组无成员，干预策略无法落地', '按条件重新纳组'));
    var hit = rules.length ? patients.filter(function (p) { return evalRules(p, g.condition); }) : [];
    if (rules.length && !hit.length) issues.push(mk('条件无命中', SER, '当前患者池中无任何患者满足条件', '放宽阈值或核对条件字段'));
    if (!g.followupPlanId) issues.push(mk('策略缺失', WARN, '未关联随访计划ID', '关联随访计划后再启用分组'));
    if (!g.strategy) issues.push(mk('策略缺失', WARN, '未填写干预策略', '补充干预策略（随访频次 / 检查项目）'));
    return { ok: issues.filter(function (x) { return x.level === SER; }).length === 0, issues: issues, hit: hit.length };
  }

  function evalRule(p, r) {
    var v = getPath(p, r.field);
    if (v == null) return false;
    if (r.op === '=') return String(v) === String(r.value);
    if (r.op === 'in') return (r.value || []).map(String).indexOf(String(v)) >= 0;
    if (r.op === '>=') return Number(v) >= Number(r.value);
    if (r.op === '<=') return Number(v) <= Number(r.value);
    return false;
  }
  function evalRules(p, cond) {
    var rules = (cond && cond.rules) || [];
    if (!rules.length) return false;
    var res = rules.map(function (r) { return evalRule(p, r); });
    return (cond.logic === 'OR') ? res.indexOf(true) >= 0 : res.indexOf(false) < 0;
  }

  /* 成员归属准确性：误纳入（在组但不满足条件）/ 漏纳入（满足条件但不在组） */
  function memberAudit(g) {
    var members = (g.members || []).slice(), wrong = [], missing = [];
    members.forEach(function (pid) {
      var p = patientOf(pid);
      if (!p || !evalRules(p, g.condition)) wrong.push(pid);
    });
    patients.forEach(function (p) {
      if (members.indexOf(p.id) < 0 && evalRules(p, g.condition)) missing.push(p.id);
    });
    var acc = members.length ? Math.round(100 * (members.length - wrong.length) / members.length) : 0;
    return { wrong: wrong, missing: missing, accuracy: acc, members: members.length };
  }

  /* 分组冲突：同一患者在互斥分组里 = 分组矛盾；同一患者落在同一定位两个组 = 重复纳组 */
  function groupConflicts() {
    var byP = {}, out = [];
    groups.forEach(function (g) {
      (g.members || []).forEach(function (pid) { (byP[pid] = byP[pid] || []).push(g); });
    });
    Object.keys(byP).forEach(function (pid) {
      var gs = byP[pid], i, j;
      for (i = 0; i < gs.length; i++) for (j = i + 1; j < gs.length; j++) {
        var a = gs[i], b = gs[j];
        if ((EXCLUSIVE[a.kind] || []).indexOf(b.kind) >= 0) {
          out.push({ patientId: pid, type: '分组矛盾', a: a, b: b, reason: '同时属于「' + a.name + '」（' + a.kind + '）与「' + b.name + '」（' + b.kind + '），两类分组互斥' });
        } else if (a.kind === b.kind) {
          out.push({ patientId: pid, type: '重复纳组', a: a, b: b, reason: '同时属于两个' + a.kind + '分组，需确认唯一归属' });
        }
      }
    });
    return out;
  }

  /* 干预策略匹配度：策略要素与该分组定位、成员风险是否相符 */
  function strategyFit(g) {
    var need = g.kind === '高危' ? ['强化'] : g.kind === '科研' ? ['科研'] : ['常规'];
    var txt = String(g.strategy || '');
    var named = need.some(function (k) { return txt.indexOf(k) >= 0; });
    var audit = memberAudit(g);
    var highRiskMembers = (g.members || []).map(patientOf).filter(function (p) { return p && p.risk === '高'; }).length;
    var fit = 0;
    if (named) fit += 50;
    if (g.followupPlanId) fit += 25;
    if (g.kind !== '高危' || highRiskMembers > 0) fit += 25;
    return { fit: fit, named: named, need: need.join('/'), highRisk: highRiskMembers, accuracy: audit.accuracy };
  }

  function patientOf(pid) {
    for (var i = 0; i < patients.length; i++) if (patients[i].id === pid) return patients[i];
    return null;
  }

  /* ==================== 播种 ==================== */
  var SURNAME = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜';
  var GIVEN = ['建国', '秀英', '伟', '敏', '磊', '静', '强', '丽', '洋', '芳', '勇', '娜', '军', '艳', '杰', '娟', '涛', '霞', '明', '玲'];

  function seedPatients() {
    var out = [], i;
    for (i = 0; i < 48; i++) {
      var st = pick(STAGES, i * 3), age = 38 + (i * 7) % 45;
      out.push({
        id: 'P' + (1001 + i),
        name: SURNAME.charAt(i % SURNAME.length) + pick(GIVEN, i * 3),
        sex: i % 2 ? '女' : '男',
        age: age,
        tumor: pick(TUMORS, i),
        stage: st,
        tnm: pick(TNMS, i * 3),
        risk: (st === 'IV' || st === 'IIIb') ? '高' : (st === 'IIIa' || st === 'II') ? '中' : '低',
        diagDate: addDays(today(), -(i * 6 + 4)),
        source: pick(['门诊系统', '筛查系统', 'HIS'], i),
        idNo: '3601' + pad(String(10 + i)) + '1965' + pad(String(i % 12 + 1)) + pad(String(i % 27 + 1)) + '12' + pad(String(i % 90 + 10))
      });
    }
    return out;
  }

  function seedEnrolls(pts) {
    var out = [], i;
    for (i = 0; i < 26; i++) {
      var p = pts[(i * 5) % pts.length];
      var basis = pick(BASIS, i);
      var relCount = basis === '家族史' ? (i % 4) : 0;
      var relatives = [];
      for (var r = 0; r < relCount; r++) {
        relatives.push({ relation: pick(RELATIONS, i + r), tumor: p.tumor, confirmed: (i + r) % 3 !== 0 });
      }
      var delayH = [6, 30, 70, 96, 12, 140][i % 6];
      var basisDetail =
        basis === '诊断' ? (i % 7 === 0 ? '' : '病理确诊' + p.tumor + '癌（病理号 BL' + (2026000 + i) + '）') :
        basis === '筛查' ? (i % 6 === 0 ? '' : '社区筛查阳性，' + p.tumor + '占位，报告号 SC' + (2026000 + i)) :
        (i % 5 === 0 ? '' : '一级亲属' + pick(RELATIONS, i) + '确诊' + p.tumor + '癌');
      out.push({
        id: 'EN' + (2026001 + i),
        patientId: p.id,
        basis: basis,
        basisDetail: basisDetail,
        relatives: relatives,
        diagDate: p.diagDate,
        enrollAt: addHours(p.diagDate, delayH),
        auditor: '', auditAt: '',
        state: '待质控',
        owner: '', dueDate: '',
        source: pick(['筛查系统', '门诊系统'], i),
        logs: []
      });
    }
    /* 依质控结果回填已审 / 需整改状态，使列表有真实分布（约 1/3 已通过、1/3 待质控、1/3 需整改） */
    out.forEach(function (e, idx) {
      var r = enrollIssues(e);
      e.issues = r.issues;
      var serious = r.issues.some(function (x) { return x.level === SER; });
      if (idx % 3 === 0 && !serious) {
        e.state = '已通过'; e.auditor = pick(ACTORS, idx); e.auditAt = addDays(String(e.enrollAt).slice(0, 10), 1) + ' 09:30';
      } else if (idx % 3 === 2) {
        e.state = '需整改'; e.owner = pick(ACTORS, idx); e.dueDate = addDays(today(), 7);
        e.logs.push({ at: addDays(today(), -1) + ' 10:00', actor: '质控机器人', action: '自动标记需整改', note: '缺陷项：' + (r.issues.map(function (x) { return x.code; }).join('、') || '纳管超时') });
      }
    });
    return out;
  }

  function seedArchives(pts) {
    var out = [], i;
    for (i = 0; i < 22; i++) {
      var p = pts[(i * 7 + 3) % pts.length];
      var data = {
        basic: { name: p.name, sex: p.sex, age: p.age, idNo: p.idNo },
        tumor: { tumorType: p.tumor, stage: p.stage, tnm: p.tnm },
        treatment: { surgery: pick(SURGERY, i), therapy: pick(THERAPY, i * 2) },
        followup: { lastVisit: addDays(today(), -(i * 3 + 5)), nextVisit: addDays(today(), 30 - i) },
        contact: { phone: '138' + pad(String(10000000 + i * 137)) }
      };
      if (i % 5 === 0) delete data.treatment.therapy;              // 缺必填
      if (i % 5 === 1) data.basic.age = Math.max(1, p.age - 3);     // 年龄漂移
      if (i % 5 === 2) data.basic.sex = p.sex === '男' ? '女' : '男'; // 性别漂移
      if (i % 6 === 3) data.followup.lastVisit = '';                // 缺随访
      if (i % 7 === 4) data.contact.phone = '';                     // 缺电话
      if (i % 9 === 5) data.tumor.stage = 'IIIc';                   // 非法枚举
      out.push({
        id: 'AR' + (2026001 + i),
        patientId: p.id,
        data: data,
        updatedAt: i % 3 === 0 ? addDays(today(), -(38 + i * 3)) : addDays(today(), -(i * 2)),
        state: '待质控',
        notifyDept: '', notifiedAt: '',
        logs: []
      });
    }
    out.forEach(function (a, idx) {
      var r = checkArchive(a);
      a.issues = r.issues; a.completeness = r.score;
      if (idx % 3 !== 2 && r.ok && !r.low) { a.state = '已通过'; a.auditor = pick(ACTORS, idx); a.auditAt = addDays(today(), -2) + ' 15:10'; }
      else if (r.low) {
        a.state = '低质量'; a.notifyDept = pick(DEPTS, idx); a.notifiedAt = addDays(today(), -1) + ' 11:00';
        a.logs.push({ at: addDays(today(), -1) + ' 11:00', actor: '质控机器人', action: '标记低质量档案', note: '完整性 ' + r.score + ' 分，已通知 ' + a.notifyDept });
      }
    });
    return out;
  }

  function cond(tumor, stages) {
    var rules = [];
    if (tumor) rules.push({ field: 'tumor', op: '=', value: tumor });
    if (stages && stages.length) rules.push({ field: 'stage', op: 'in', value: stages });
    return { logic: 'AND', rules: rules };
  }

  function seedGroups(pts) {
    var defs = [
      { k: '高危', name: '肺癌高危组', c: cond('肺', ['IIIa', 'IIIb', 'IV']), strategy: '强化随访：每 3 个月胸部 CT + 肿瘤标志物，纳入 MDT 讨论', fp: 'FP-2026-0012', ri: 'RI-2026-0007' },
      { k: '高危', name: '消化道高危组', c: cond('胃', ['IIIa', 'IIIb', 'IV']), strategy: '强化随访：每 3 个月胃镜复查 + 营养干预', fp: 'FP-2026-0013', ri: '' },
      { k: '高危', name: '结直肠高危组', c: cond('结直肠', ['IIIa', 'IIIb']), strategy: '强化随访：每 3 个月 CEA + 半年肠镜', fp: 'FP-2026-0014', ri: 'RI-2026-0009' },
      { k: '常规', name: '乳腺癌常规随访组', c: cond('乳腺', ['I', 'II']), strategy: '常规随访：每 6 个月复查，年度钼靶', fp: 'FP-2026-0015', ri: '' },
      { k: '常规', name: '宫颈癌常规随访组', c: cond('宫颈', ['I', 'II']), strategy: '常规随访：每 6 个月妇科检查 + HPV', fp: 'FP-2026-0016', ri: '' },
      { k: '科研', name: '肺癌免疫治疗科研队列', c: cond('肺', ['IIIb', 'IV']), strategy: '科研随访：按研究方案每 8 周影像评估，签署知情同意', fp: 'FP-2026-0017', ri: 'RI-2026-0011' },
      /* 故意留一个逻辑缺陷组：名为高危但条件只有 I/II 期 → 触发「逻辑不合理」 */
      { k: '高危', name: '肺结节高危组（待修）', c: cond('肺', ['I', 'II']), strategy: '', fp: '', ri: '' }
    ];
    var out = defs.map(function (d, i) {
      var hit = pts.filter(function (p) { return evalRules(p, d.c); });
      var members = hit.slice(0, 2 + (i % 3)).map(function (p) { return p.id; });
      /* 半数分组留 1 个「误纳入」（不满足条件却入组）；命中但未入组的成员天然构成「漏纳入」 */
      var wrong = i % 2 === 0 ? pts.filter(function (p) { return !evalRules(p, d.c); })[i] : null;
      if (wrong) members.push(wrong.id);
      return {
        id: 'G' + (101 + i),
        name: d.name,
        kind: d.k,
        condition: d.c,
        members: members,
        followupPlanId: d.fp,
        researchInviteId: d.ri,
        strategy: d.strategy,
        state: '待质控',
        reviewAt: '', reviewNote: '',
        logs: []
      };
    });
    out.forEach(function (g, idx) {
      var r = checkGroup(g), a = memberAudit(g);
      g.issues = r.issues; g.accuracy = a.accuracy;
      var fatal = r.issues.some(function (x) { return x.level === SER; });
      if (fatal) {
        g.state = '高风险'; g.reviewAt = addDays(today(), -1) + ' 16:20'; g.reviewNote = '紧急审查：已触发，待质控科复核分组逻辑';
        g.logs.push({ at: addDays(today(), -1) + ' 16:20', actor: '质控机器人', action: '标记高风险分组', note: r.issues.filter(function (x) { return x.level === SER; }).map(function (x) { return x.code; }).join('、') + '；已触发紧急审查' });
      } else if (idx % 3 === 1 && a.accuracy >= 80) {
        g.state = '已通过'; g.auditor = pick(ACTORS, idx); g.auditAt = addDays(today(), -2) + ' 14:00';
      }
    });
    return out;
  }

  function seedAll() {
    patients = seedPatients();
    enrolls = seedEnrolls(patients);
    archives = seedArchives(patients);
    groups = seedGroups(patients);
    savePatients(); saveEnrolls(); saveArchives(); saveGroups();
    lsSet(K.meta, { schema: SCHEMA, seededAt: now() });
  }

  /* ==================== 批量质控 ==================== */
  function runEnrollChecks() {
    var stat = { total: enrolls.length, serious: 0, warn: 0, pass: 0, late: 0, byCode: {} };
    enrolls.forEach(function (e) {
      var r = enrollIssues(e);
      e.issues = r.issues;
      var s = r.issues.filter(function (x) { return x.level === SER; }).length;
      if (s) stat.serious++; else stat.pass++;
      if (r.issues.some(function (x) { return x.level === WARN; })) stat.warn++;
      if (!r.time.ok && r.time.hours > TIMELINESS_HOURS) stat.late++;
      r.issues.forEach(function (x) { stat.byCode[x.code] = (stat.byCode[x.code] || 0) + 1; });
    });
    saveEnrolls();
    return stat;
  }

  function runArchiveChecks() {
    var stat = { total: archives.length, pass: 0, low: 0, stale: 0, drift: 0, avgScore: 0, byCode: {} }, sum = 0;
    archives.forEach(function (a) {
      var r = checkArchive(a);
      a.issues = r.issues; a.completeness = r.score;
      sum += r.score;
      if (r.ok) stat.pass++;
      if (r.low) stat.low++;
      if (r.days != null && r.days > ARCHIVE_STALE_DAYS) stat.stale++;
      if (r.drift) stat.drift++;
      r.issues.forEach(function (x) { stat.byCode[x.code] = (stat.byCode[x.code] || 0) + 1; });
    });
    stat.avgScore = archives.length ? Math.round(sum / archives.length) : 0;
    saveArchives();
    return stat;
  }

  function runGroupChecks() {
    var stat = { total: groups.length, pass: 0, high: 0, wrong: 0, missing: 0, byCode: {} };
    groups.forEach(function (g) {
      var r = checkGroup(g), a = memberAudit(g);
      g.issues = r.issues; g.accuracy = a.accuracy;
      if (r.ok) stat.pass++;
      if (!r.ok) stat.high++;
      stat.wrong += a.wrong.length; stat.missing += a.missing.length;
      r.issues.forEach(function (x) { stat.byCode[x.code] = (stat.byCode[x.code] || 0) + 1; });
    });
    saveGroups();
    return stat;
  }

  /* ==================== 动作：纳管 ==================== */

  /* 从来源系统重新加载（模拟）：挑尚未纳管的患者补 2 条 */
  function reloadEnrolls(source) {
    var pool = patients.filter(function (p) { return !enrolls.some(function (e) { return e.patientId === p.id; }); });
    var take = pool.slice(0, 2), added = [];
    take.forEach(function (p, i) {
      var e = {
        id: uid('EN', enrolls).replace(/(\d+)$/, function (m) { return pad(String(parseInt(m, 10) + i)); }),
        patientId: p.id,
        basis: pick(BASIS, seedOf(p.id)),
        basisDetail: '来源系统同步：' + p.tumor + '癌确诊（' + (source || '筛查系统') + '推送）',
        relatives: [],
        diagDate: p.diagDate,
        enrollAt: addHours(p.diagDate, 20 + i * 55),
        auditor: '', auditAt: '', state: '待质控', owner: '', dueDate: '',
        source: source || '筛查系统', logs: [], issues: []
      };
      var r = enrollIssues(e); e.issues = r.issues;
      enrolls.push(e); added.push(e);
    });
    saveEnrolls();
    return { added: added.length, skipped: pool.length - added.length };
  }

  function findEnroll(id) { for (var i = 0; i < enrolls.length; i++) if (enrolls[i].id === id) return enrolls[i]; return null; }
  function findArchive(id) { for (var i = 0; i < archives.length; i++) if (archives[i].id === id) return archives[i]; return null; }
  function findGroup(id) { for (var i = 0; i < groups.length; i++) if (groups[i].id === id) return groups[i]; return null; }

  /* 提交质控意见：意见落日志，同时给出质控结论（通过 / 需整改） */
  function submitOpinion(kind, id, o) {
    var rec = kind === 'enroll' ? findEnroll(id) : kind === 'archive' ? findArchive(id) : findGroup(id);
    if (!rec) return { ok: false, msg: '记录不存在' };
    if (!o || !String(o.text || '').trim()) return { ok: false, msg: '请填写质控意见' };
    var actor = o.actor || '质控员';
    rec.logs = rec.logs || [];
    rec.logs.unshift({ at: now(), actor: actor, action: '提交质控意见（' + (o.verdict || '保留意见') + '）', note: String(o.text).trim() });
    if (o.verdict === '通过') {
      rec.state = kind === 'archive' && rec.state === '低质量' ? '低质量' : kind === 'group' && rec.state === '高风险' ? '高风险' : '已通过';
      rec.auditor = actor; rec.auditAt = now();
    } else if (o.verdict === '需整改' || o.verdict === '需调整') {
      if (kind === 'enroll') rec.state = '需整改';
      if (kind === 'group') rec.state = '高风险';
      rec.owner = o.assignee || actor; rec.dueDate = o.due || addDays(today(), 7);
    }
    if (kind === 'enroll') saveEnrolls(); else if (kind === 'archive') saveArchives(); else saveGroups();
    return { ok: true, msg: '质控意见已提交', rec: rec };
  }

  /* 标记需整改（纳管）：责任人 + 限期 + 原因 */
  function markRectify(id, o) {
    var e = findEnroll(id); if (!e) return { ok: false, msg: '记录不存在' };
    o = o || {};
    e.state = '需整改';
    e.owner = o.owner || e.owner || '王丽';
    e.dueDate = o.due || addDays(today(), 7);
    e.logs = e.logs || [];
    e.logs.unshift({ at: now(), actor: o.actor || '质控员', action: '标记需整改', note: '责任人：' + e.owner + '；期限：' + e.dueDate + (o.reason ? '；原因：' + o.reason : '') });
    saveEnrolls();
    return { ok: true, msg: '已标记需整改并指派 ' + e.owner + '（限期 ' + e.dueDate + '）', rec: e };
  }

  /* 自动标记需整改：依据严重缺陷或纳管超时 */
  function autoRectify() {
    var n = 0, list = [];
    enrolls.forEach(function (e) {
      var bad = (e.issues || []).some(function (x) { return x.level === SER; });
      if (bad && !e.owner) {
        e.state = '需整改'; e.owner = pick(ACTORS, seedOf(e.id)); e.dueDate = addDays(today(), 7);
        e.logs = e.logs || [];
        e.logs.unshift({ at: now(), actor: '质控机器人', action: '自动标记需整改', note: '缺陷：' + e.issues.filter(function (x) { return x.level === SER; }).map(function (x) { return x.code; }).join('、') });
        n++; list.push(e);
      }
    });
    if (n) saveEnrolls();
    return { count: n, list: list };
  }

  /* 标记低质量档案 + 通知科室 */
  function markLowQuality(id, o) {
    var a = findArchive(id); if (!a) return { ok: false, msg: '档案不存在' };
    o = o || {};
    a.state = '低质量';
    a.notifyDept = o.dept || a.notifyDept || '肿瘤内科';
    a.notifiedAt = now();
    a.logs = a.logs || [];
    a.logs.unshift({ at: now(), actor: o.actor || '质控员', action: '标记低质量档案并通知 ' + a.notifyDept, note: o.reason || '存在严重缺失或数据错误' });
    saveArchives();
    return { ok: true, msg: '已标记低质量并通知 ' + a.notifyDept, rec: a };
  }
  function autoMarkLowQuality() {
    var n = 0, list = [];
    archives.forEach(function (a) {
      var r = checkArchive(a);
      a.issues = r.issues; a.completeness = r.score;
      if (r.low && a.state !== '低质量') {
        a.state = '低质量'; a.notifyDept = a.notifyDept || pick(DEPTS, seedOf(a.id)); a.notifiedAt = now();
        a.logs = a.logs || [];
        a.logs.unshift({ at: now(), actor: '质控机器人', action: '标记低质量档案并通知 ' + a.notifyDept, note: '完整性 ' + r.score + ' 分' });
        n++; list.push(a);
      }
    });
    if (n) saveArchives();
    return { count: n, list: list };
  }

  /* 标记高风险分组 + 触发紧急审查 */
  function markHighRisk(id, o) {
    var g = findGroup(id); if (!g) return { ok: false, msg: '分组不存在' };
    o = o || {};
    g.state = '高风险';
    g.reviewAt = now();
    g.reviewNote = o.reason || '分组逻辑错误或成员混乱，已触发紧急审查';
    g.logs = g.logs || [];
    g.logs.unshift({ at: now(), actor: o.actor || '质控员', action: '标记高风险并触发紧急审查', note: g.reviewNote });
    saveGroups();
    return { ok: true, msg: '已标记高风险，紧急审查流程已触发', rec: g };
  }
  function autoMarkHighRisk() {
    var n = 0, list = [];
    groups.forEach(function (g) {
      var r = checkGroup(g), a = memberAudit(g);
      g.issues = r.issues; g.accuracy = a.accuracy;
      var bad = !r.ok || a.accuracy < 80;
      if (bad && g.state !== '高风险') {
        g.state = '高风险'; g.reviewAt = now(); g.reviewNote = '自动触发：' + (r.ok ? '成员准确率 ' + a.accuracy + '%' : '分组逻辑存在严重缺陷');
        g.logs = g.logs || [];
        g.logs.unshift({ at: now(), actor: '质控机器人', action: '标记高风险并触发紧急审查', note: g.reviewNote });
        n++; list.push(g);
      }
    });
    if (n) saveGroups();
    return { count: n, list: list };
  }

  /* 按条件重算分组成员（分组页的「加载/同步分组记录」）：补漏纳入、移除误纳入 */
  function syncGroupMembers(id) {
    var g = findGroup(id); if (!g) return { ok: false, msg: '分组不存在' };
    var hit = patients.filter(function (p) { return evalRules(p, g.condition); }).map(function (p) { return p.id; });
    var before = (g.members || []).length;
    g.members = hit;
    var audit = memberAudit(g);
    g.accuracy = audit.accuracy;
    g.logs = g.logs || [];
    g.logs.unshift({ at: now(), actor: '系统', action: '按条件同步成员', note: '同步前 ' + before + ' 人，同步后 ' + hit.length + ' 人' });
    saveGroups();
    return { ok: true, msg: '成员已按条件同步：' + hit.length + ' 人（原 ' + before + ' 人）', rec: g };
  }

  /* ==================== 统计与导出 ==================== */
  function enrollStats() {
    var total = enrolls.length, pass = 0, rectify = 0, wait = 0, late = 0, byCode = {}, byBasis = {};
    enrolls.forEach(function (e) {
      if (e.state === '已通过') pass++; else if (e.state === '需整改') rectify++; else wait++;
      if (e.issues && e.issues.some(function (x) { return x.code === '纳管超时'; })) late++;
      (e.issues || []).forEach(function (x) { byCode[x.code] = (byCode[x.code] || 0) + 1; });
      byBasis[e.basis || '未填'] = (byBasis[e.basis || '未填'] || 0) + 1;
    });
    return {
      total: total, pass: pass, rectify: rectify, wait: wait, late: late,
      passRate: total ? Math.round(100 * pass / total) : 0,
      lateRate: total ? Math.round(100 * late / total) : 0,
      byCode: byCode, byBasis: byBasis
    };
  }

  function archiveStats() {
    var total = archives.length, pass = 0, low = 0, wait = 0, stale = 0, sum = 0, byCode = {}, sumDays = 0;
    archives.forEach(function (a) {
      if (a.state === '已通过') pass++; else if (a.state === '低质量') low++; else wait++;
      sum += (a.completeness || 0);
      var d = dayDiff(a.updatedAt, today()); if (d != null) { sumDays += d; if (d > ARCHIVE_STALE_DAYS) stale++; }
      (a.issues || []).forEach(function (x) { byCode[x.code] = (byCode[x.code] || 0) + 1; });
    });
    return {
      total: total, pass: pass, low: low, wait: wait, stale: stale,
      avgScore: total ? Math.round(sum / total) : 0,
      avgDays: total ? Math.round(sumDays / total) : 0,
      passRate: total ? Math.round(100 * pass / total) : 0,
      lowRate: total ? Math.round(100 * low / total) : 0,
      byCode: byCode
    };
  }

  function groupStats() {
    var total = groups.length, pass = 0, high = 0, wait = 0, wrong = 0, missing = 0, sumAcc = 0, sumFit = 0, byCode = {}, members = 0;
    groups.forEach(function (g) {
      if (g.state === '已通过') pass++; else if (g.state === '高风险') high++; else wait++;
      var a = memberAudit(g), f = strategyFit(g);
      sumAcc += a.accuracy; sumFit += f.fit;
      wrong += a.wrong.length; missing += a.missing.length; members += (g.members || []).length;
      (g.issues || []).forEach(function (x) { byCode[x.code] = (byCode[x.code] || 0) + 1; });
    });
    return {
      total: total, pass: pass, high: high, wait: wait, wrong: wrong, missing: missing, members: members,
      avgAccuracy: total ? Math.round(sumAcc / total) : 0,
      avgFit: total ? Math.round(sumFit / total) : 0,
      passRate: total ? Math.round(100 * pass / total) : 0,
      highRate: total ? Math.round(100 * high / total) : 0,
      conflicts: groupConflicts().length,
      byCode: byCode
    };
  }

  function stats() { return { enroll: enrollStats(), archive: archiveStats(), group: groupStats() }; }

  /* 超时预警清单 */
  function lateList() {
    return enrolls.filter(function (e) { return (e.issues || []).some(function (x) { return x.code === '纳管超时'; }); })
      .map(function (e) {
        var t = checkTimeliness(e);
        return { enroll: e, hours: t.hours, over: t.hours ? Math.round((t.hours - TIMELINESS_HOURS) * 10) / 10 : null };
      })
      .sort(function (a, b) { return (b.over || 0) - (a.over || 0); });
  }
  function staleArchiveList() {
    return archives.filter(function (a) { return dayDiff(a.updatedAt, today()) > ARCHIVE_STALE_DAYS; });
  }

  /* ==================== 导出 ==================== */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(name, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 0);
  }
  /* 报表 = 统计区块 + 空行 + 明细区块（Excel 打开即「先统计后明细」） */
  function downloadSections(name, sections) {
    var lines = [];
    sections.forEach(function (sec, i) {
      if (i) lines.push('');
      if (sec.title) lines.push(csvCell(sec.title));
      lines.push(sec.headers.map(csvCell).join(','));
      (sec.rows || []).forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
    });
    download(name + '.csv', '\ufeff' + lines.join('\n'));
  }

  function exportEnrollReport() {
    var s = enrollStats(), dist = Object.keys(s.byCode).map(function (k) { return [k, s.byCode[k]]; });
    var basis = Object.keys(s.byBasis).map(function (k) { return [k, s.byBasis[k]]; });
    downloadSections('高危人群纳管质控结果报表_' + today(), [
      {
        title: '一、统计汇总', headers: ['统计项', '数值'], rows: [
          ['纳管记录总数', s.total], ['质控通过数', s.pass], ['通过率', s.passRate + '%'],
          ['需整改数', s.rectify], ['待质控数', s.wait], ['纳管超时数', s.late], ['超时率', s.lateRate + '%']
        ]
      },
      { title: '二、问题类型分布', headers: ['问题类型', '发生次数'], rows: dist.length ? dist : [['无', 0]] },
      { title: '三、纳管依据分布', headers: ['纳管依据', '记录数'], rows: basis },
      {
        title: '四、明细',
        headers: ['纳管ID', '患者ID', '患者姓名', '纳管依据', '依据说明', '确诊日期', '纳管时间', '时限(小时)', '是否超时', '质控状态', '审核医生', '审核时间', '问题项', '责任人', '整改期限', '来源系统'],
        rows: enrolls.map(function (e) {
          var p = patientOf(e.patientId), t = checkTimeliness(e);
          return [e.id, e.patientId, p ? p.name : '—', e.basis, e.basisDetail, e.diagDate, e.enrollAt,
            t.hours == null ? '' : t.hours, t.ok ? '否' : '是', e.state, e.auditor || '', e.auditAt || '',
            (e.issues || []).map(function (x) { return x.code; }).join('；') || '无',
            e.owner || '', e.dueDate || '', e.source || ''];
        })
      }
    ]);
    return s;
  }

  function exportArchiveReport() {
    var s = archiveStats();
    downloadSections('患者健康档案质控汇总表_' + today(), [
      {
        title: '一、统计汇总', headers: ['统计项', '数值'], rows: [
          ['档案总数', s.total], ['平均完整性评分', s.avgScore], ['质控通过数', s.pass], ['通过率', s.passRate + '%'],
          ['低质量档案数', s.low], ['低质量占比', s.lowRate + '%'], ['更新滞后数', s.stale], ['平均更新间隔(天)', s.avgDays]
        ]
      },
      { title: '二、问题分类统计', headers: ['问题类型', '发生次数'], rows: Object.keys(s.byCode).map(function (k) { return [k, s.byCode[k]]; }) },
      {
        title: '三、明细',
        headers: ['档案ID', '患者ID', '患者姓名', '完整性评分', '质控状态', '最后更新', '距今天数', '是否滞后', '漂移项数', '问题字段', '通知科室', '问题分类'],
        rows: archives.map(function (a) {
          var p = patientOf(a.patientId), d = dayDiff(a.updatedAt, today());
          return [a.id, a.patientId, p ? p.name : '—', a.completeness, a.state, a.updatedAt, d == null ? '' : d,
            d != null && d > ARCHIVE_STALE_DAYS ? '是' : '否', (checkArchive(a).drift || 0),
            (checkArchive(a).missing || []).join('；') || '无', a.notifyDept || '',
            Array.from(new Set((a.issues || []).map(function (x) { return x.code; }))).join('；') || '无'];
        })
      }
    ]);
    return s;
  }

  function exportGroupReport() {
    var s = groupStats();
    downloadSections('患者分组质控分析报表_' + today(), [
      {
        title: '一、统计汇总', headers: ['统计项', '数值'], rows: [
          ['分组总数', s.total], ['分组合规数', s.pass], ['合规率', s.passRate + '%'], ['高风险分组数', s.high],
          ['高风险占比', s.highRate + '%'], ['成员总数', s.members], ['平均成员准确率', s.avgAccuracy + '%'],
          ['平均策略匹配度', s.avgFit + '%'], ['误纳入人数', s.wrong], ['漏纳入人数', s.missing], ['冲突人次', s.conflicts]
        ]
      },
      { title: '二、问题类型分布', headers: ['问题类型', '发生次数'], rows: Object.keys(s.byCode).map(function (k) { return [k, s.byCode[k]]; }) },
      {
        title: '三、明细',
        headers: ['分组ID', '分组名称', '分组定位', '成员数', '成员准确率', '策略匹配度', '随访计划ID', '科研邀请ID', '质控状态', '误纳入', '漏纳入', '问题项', '审查时间'],
        rows: groups.map(function (g) {
          var a = memberAudit(g), f = strategyFit(g);
          return [g.id, g.name, g.kind, (g.members || []).length, a.accuracy + '%', f.fit + '%',
            g.followupPlanId || '', g.researchInviteId || '', g.state,
            a.wrong.join('；') || '无', a.missing.slice(0, 10).join('；') || '无',
            (g.issues || []).map(function (x) { return x.code; }).join('；') || '无', g.reviewAt || ''];
        })
      }
    ]);
    return s;
  }

  /* 数据来源标注：记录首次落库（= 最近一次从来源系统同步）的时间与来源渠道 */
  function syncInfo() {
    var m = lsGet(K.meta, null) || {};
    var es = {};
    enrolls.forEach(function (e) { es[e.source || '筛查系统'] = 1; });
    return {
      at: m.seededAt || now(),
      enrollSources: Object.keys(es),
      archiveSource: '患者主数据（HIS / 电子病历）',
      groupSource: '分组引擎（按入组条件自动计算）'
    };
  }

  /* ==================== 初始化 ==================== */
  var meta = lsGet(K.meta, null);
  if (!meta || meta.schema !== SCHEMA || !patients.length) seedAll();

  window.PGCD = {
    /* 工具 */
    esc: esc, today: today, addDays: addDays, dayDiff: dayDiff,
    /* 枚举与口径 */
    BASIS: BASIS, ENROLL_ST: ENROLL_ST, ARCH_ST: ARCH_ST, GROUP_ST: GROUP_ST,
    GROUP_KINDS: GROUP_KINDS, ACTORS: ACTORS, DEPTS: DEPTS, FIELD_CN: FIELD_CN,
    ARCHIVE_SCHEMA: ARCHIVE_SCHEMA, TIMELINESS_HOURS: TIMELINESS_HOURS, ARCHIVE_STALE_DAYS: ARCHIVE_STALE_DAYS,
    /* 读取 */
    patients: function () { return patients; }, enrolls: function () { return enrolls; },
    archives: function () { return archives; }, groups: function () { return groups; },
    patientOf: patientOf,
    findEnroll: findEnroll, findArchive: findArchive, findGroup: findGroup,
    /* 校验 */
    checkBasis: checkBasis, checkTimeliness: checkTimeliness,
    checkArchive: checkArchive, checkGroup: checkGroup, evalRules: evalRules,
    memberAudit: memberAudit, groupConflicts: groupConflicts, strategyFit: strategyFit,
    runEnrollChecks: runEnrollChecks, runArchiveChecks: runArchiveChecks, runGroupChecks: runGroupChecks,
    /* 动作 */
    reloadEnrolls: reloadEnrolls, submitOpinion: submitOpinion, markRectify: markRectify, autoRectify: autoRectify,
    markLowQuality: markLowQuality, autoMarkLowQuality: autoMarkLowQuality,
    markHighRisk: markHighRisk, autoMarkHighRisk: autoMarkHighRisk, syncGroupMembers: syncGroupMembers,
    /* 预警清单 */
    lateList: lateList, staleArchiveList: staleArchiveList,
    /* 统计与导出 */
    syncInfo: syncInfo,
    stats: stats, enrollStats: enrollStats, archiveStats: archiveStats, groupStats: groupStats,
    exportEnrollReport: exportEnrollReport, exportArchiveReport: exportArchiveReport,
    exportGroupReport: exportGroupReport, downloadSections: downloadSections,
    reset: function () { seedAll(); }
  };
})();
