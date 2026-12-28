/* ============================================================================
 * population-group-qc-data.js — 人群纳管与分组质控 · 数据层（window.PGCD）
 *
 * 业务口径（2026-12-17 梳理定稿）：
 *   纳管池 = 两类人，别的都不算纳管：
 *     ① 确诊患者  —— 来源：报告卡审核入库；纳管依据 = 诊断；起算日期 = 确诊日期；时限 72 小时
 *     ② 筛查高风险 —— 来源：筛查中心高危评估（高风险 / 筛查阳性未确诊）；纳管依据 = 筛查；
 *                     起算日期 = 评估日期；时限 30 天；家族史是筛查评估里的一个维度
 *                     （家族史需至少 2 名一级亲属确诊）
 *   普通筛查居民（评估非高风险）不进入纳管池。
 *
 * 三张主表：
 *   1) 高危人群纳管主记录  {纳管ID, 患者ID, 来源, 纳管依据, 纳管时间, 审核医生, 审核状态}
 *   2) 患者健康档案        {档案ID, 患者ID, 类型, 健康数据 JSON, 最后更新时间}
 *        确诊患者 = 诊疗档案（来源：报告卡患者诊疗档案）
 *        筛查高风险 = 评估档案（来源：筛查中心高危评估档案）
 *   3) 患者分组与干预策略  {分组ID, 分组名称, 分组条件, 成员列表, 随访计划ID, 科研邀请ID}
 *
 * 患者主数据（patients）是统一主索引，三张表用患者ID 串成一条链：
 *   纳管 → 建档 → 分组 → 干预
 * 纯前端原型：localStorage（jx.pgc.*.v6），schema 不符整组重播种。
 * 接真实系统时只替换本文件的 seedAll / reloadEnrolls。
 * ============================================================================ */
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
  var SCHEMA = 6;
  var K = {
    meta: 'jx.pgc.meta.v6', patients: 'jx.pgc.patients.v6', enrolls: 'jx.pgc.enrolls.v6',
    archives: 'jx.pgc.archives.v6', groups: 'jx.pgc.groups.v6'
  };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }

  /* ==================== 枚举与口径 ==================== */
  var BASIS = ['问卷评估', '筛查高风险'];
  var SOURCES = ['报告卡', '筛查中心'];
  /* 纳管只分两个组：确诊人群纳管（参考报告卡信息）/ 高危人群纳管（筛查中心高危评估） */
  var ENROLL_GROUPS = ['确诊人群纳管', '高危人群纳管'];
  var LINE_GROUP = { '确诊': '确诊人群纳管', '筛查': '高危人群纳管' };
  function groupOf(e) { return (e && e.group) || (e && e.basis === '问卷评估' ? '确诊人群纳管' : '高危人群纳管'); }
  /* 报告卡里的肿瘤报告信息（与报告卡模块字段同名）：发病部位 / 病理类型 / ICD10 */
  var PATHOLOGY = {
    '肺': ['腺癌', '鳞状细胞癌', '小细胞癌'], '乳腺': ['浸润性导管癌', '浸润性小叶癌'],
    '结直肠': ['腺癌', '黏液腺癌'], '胃': ['腺癌', '印戒细胞癌'], '肝': ['肝细胞癌'], '宫颈': ['鳞状细胞癌', '腺癌']
  };
  var ICD10 = { '肺': 'C34.9', '乳腺': 'C50.9', '结直肠': 'C18.9', '胃': 'C16.9', '肝': 'C22.0', '宫颈': 'C53.9' };
  var CARD_UNITS = ['江西省肿瘤医院', '南昌大学第一附属医院', '南昌市中心医院', '赣州市中心医院', '九江市第一人民医院'];
  var CARD_DOCTORS = ['王医生', '李医生', '张医生', '赵医生', '刘医生'];
  var RELATIONS = ['父亲', '母亲', '兄弟', '姐妹', '子女'];
  var ENROLL_ST = ['待质控', '已通过', '需整改'];
  var ARCH_ST = ['待质控', '已通过', '低质量'];
  var TUMORS = ['肺', '乳腺', '结直肠', '胃', '肝', '宫颈'];
  var STAGES = ['I', 'II', 'IIIa', 'IIIb', 'IV'];
  var TNMS = ['T1N0M0', 'T2N1M0', 'T3N1M0', 'T3N2M0', 'T4N2M1'];
  var ACTORS = ['王丽', '陈涛', '刘敏'];
  /* 筛查中心高危评估的居民档案字段：筛查项目随癌种、机构为实际承检机构。 */
  var SCREEN_PROJECTS = {
    '肺': '肺癌低剂量螺旋CT筛查', '乳腺': '女性乳腺癌筛查', '结直肠': '城乡居民大肠癌筛查',
    '胃': '上消化道癌筛查', '肝': '肝癌筛查', '宫颈': '宫颈癌筛查'
  };
  var SCREEN_ORGS = ['江西省肿瘤医院', '南昌市第一医院', '南昌县疾病预防控制中心', '新建区人民医院', '赣州市人民医院', '九江市中医医院', '江西省人民医院'];
  var SCREEN_ASSESS_ST = ['已完成'];
  var SER = '严重', WARN = '警告';

  /* 纳管时限：按来源线分开（可在配置里调整） */
  var TIME_RULES = {
    '问卷评估': { hours: 72, days: 3, label: '问卷评估后 72 小时内完成纳管', refName: '评估日期' },
    '筛查高风险': { hours: 720, days: 30, label: '筛查高风险后 30 天内纳入管理', refName: '评估日期' }
  };
  var TIMELINESS_HOURS = TIME_RULES['问卷评估'].hours;   /* 兼容旧口径：72 小时 */
  var ARCHIVE_STALE_DAYS = 30;                        /* 档案 30 天未更新即滞后 */
  /* 分组「成员混乱」判定阈值：成员准确率（1 - 误纳入 / 成员数）低于该值，或成员存在分组冲突，即判成员混乱 */

  /* 档案结构一：确诊患者 · 诊疗档案（来源于报告卡患者诊疗档案）
     必填只含身份与诊断核心字段；TNM / 手术方式 / 放化疗方案 / 末次随访随病情与诊疗阶段产生，未产生时不按缺失告警 */
  var ARCHIVE_SCHEMA_DX = [
    { path: 'basic.name', label: '姓名', type: 'string', required: true },
    { path: 'basic.sex', label: '性别', type: 'enum', enums: ['男', '女'], required: true },
    { path: 'basic.age', label: '年龄', type: 'number', min: 0, max: 120, required: true },
    { path: 'basic.idNo', label: '身份证号', type: 'string', required: true },
    { path: 'tumor.tumorType', label: '肿瘤类型', type: 'string', required: true },
    { path: 'tumor.stage', label: '临床分期', type: 'enum', enums: STAGES.concat(['未知']), required: true },
    { path: 'tumor.tnm', label: 'TNM 分期', type: 'string', required: false },
    { path: 'treatment.surgery', label: '手术方式', type: 'string', required: false },
    { path: 'treatment.therapy', label: '放化疗方案', type: 'string', required: false },
    { path: 'followup.lastVisit', label: '末次随访', type: 'date', required: false },
    { path: 'contact.phone', label: '联系电话', type: 'string', required: true }
  ];
  /* 档案结构二：筛查高风险 · 高危评估档案（没有诊疗信息，不套用肿瘤诊疗档案） */
  var ARCHIVE_SCHEMA_SC = [
    { path: 'basic.name', label: '姓名', type: 'string', required: true },
    { path: 'basic.sex', label: '性别', type: 'enum', enums: ['男', '女'], required: true },
    { path: 'basic.age', label: '年龄', type: 'number', min: 0, max: 120, required: true },
    { path: 'basic.idNo', label: '身份证号', type: 'string', required: true },
    { path: 'risk.level', label: '风险等级', type: 'enum', enums: ['高危', '中危', '低危'], required: true },
    { path: 'risk.factors', label: '高危因素', type: 'string', required: true },
    { path: 'screen.site', label: '筛查癌种', type: 'string', required: true },
    { path: 'screen.result', label: '筛查结论', type: 'enum', enums: ['待筛查', '阳性', '阴性'], required: true },
    { path: 'contact.phone', label: '联系电话', type: 'string', required: true }
  ];
  var ARCHIVE_SCHEMA = ARCHIVE_SCHEMA_DX; /* 兼容：默认诊疗档案结构 */
  function schemaOf(kind) { return kind === '评估档案' ? ARCHIVE_SCHEMA_SC : ARCHIVE_SCHEMA_DX; }
  var RISK_CN = { '高': '高危', '中': '中危', '低': '低危' };
  /* 风险分组只有两类：筛查线 → 高风险；确诊线 → 确诊组（不再分中风险 / 低风险） */
  var RISK_GROUPS = ['高风险', '确诊组'];
  function riskGroupOf(p) {
    var pt = (p && typeof p === 'object') ? p : patientOf(p);
    if (!pt) return '';
    if (isConfirmedPatient(pt)) return '确诊组';
    if (pt.line === '筛查') return '高风险';
    return pt.line === '确诊' ? '确诊组' : '';
  }

  /* 筛查史补全：每位纳管对象都有筛查记录，确诊患者也不例外（筛查发现异常 → 进一步检查 → 病理确诊）。
     筛查项目随癌种、机构取实际承检机构、风险分组按发现路径只分高风险 / 确诊组；确诊者的筛查日期早于确诊日期。
     仅补缺失字段、不覆盖已有值，种子数据与旧版本地缓存共用（旧的 screenRisk 三档值会统一归到两档）。 */
  function ensureScreenHistory(p, idx) {
    if (!p) return false;
    var i = idx == null ? 0 : idx, changed = false;
    function set(k, v) {
      if ((p[k] === undefined || p[k] === null || String(p[k]).trim() === '') && v !== '' && v != null) { p[k] = v; changed = true; }
    }
    var isDx = p.line === '确诊';
    set('screenProject', SCREEN_PROJECTS[p.tumor] || '');
    set('screenOrg', pick(SCREEN_ORGS, isDx ? (i * 2 + 1) : i));
    set('screenDate', isDx ? addDays(p.diagDate, -(10 + (i * 7) % 25)) : (p.assessDate ? addDays(p.assessDate, -(7 + (i % 10))) : ''));
    var rg = riskGroupOf(p);
    if (rg && p.screenRisk !== rg) { p.screenRisk = rg; changed = true; }
    /* 筛查结果三项（筛查中心对接清单字段）：按癌种生成，其他癌种无对应结果（展示 —） */
    var h = seedOf('scr-' + (p.id || i));
    if (p.tumor === '肺') {
      var lungVals = isDx
        ? ['疑似肺癌', '阳性结节', '其他异常']
        : ['阳性结节', '疑似肺癌', '非阳性结节（非钙化结节均<6mm + 非钙化结节Ⅰ类）', '其他异常', '正常'];
      set('lungResult', lungVals[h % lungVals.length]);
    } else if (p.tumor === '结直肠') {
      var coloVals = isDx
        ? [['息肉/疑似癌', '腺瘤性息肉'], ['息肉/疑似癌', '结直肠癌（含神经内分泌瘤）'], ['其他病变', '其他']]
        : [['息肉/疑似癌', '腺瘤性息肉'], ['息肉/疑似癌', '结直肠癌（含神经内分泌瘤）'], ['炎症性肠病', '癌前病变'], ['镜下无异常', '正常结直肠黏膜'], ['其他病变', '其他']];
      var cp = coloVals[h % coloVals.length];
      set('colonoscopyResult', cp[0]);
      set('colorectalPathology', cp[1]);
    }
    return changed;
  }
  function ensureScreenHistories() {
    var changed = false;
    patients.forEach(function (p, i) { if (ensureScreenHistory(p, i)) changed = true; });
    if (changed) savePatients();
    return changed;
  }

  /* 患者主数据补充字段补全（兼容旧版本地缓存）：唯一号 / 检查检验号 / 联系电话 / 单位 / 来源单位 / 检查科室 / 初筛印象。
     仅补缺失值，不覆盖已有值。 */
  function ensurePatientExtras() {
    var changed = false;
    patients.forEach(function (p) {
      function set(k, v) {
        if ((p[k] === undefined || p[k] === null || String(p[k]).trim() === '') && v !== '' && v != null) { p[k] = v; changed = true; }
      }
      var n = parseInt(String(p.id).replace(/\D/g, ''), 10) || 0;
      var s = seedOf(p.id);
      set('uid', 'YX-2026-' + String(n));
      set('examNo', 'JY-2026-' + String(50000 + n));
      if (!/^1\d{10}$/.test(String(p.phone == null ? '' : p.phone)) || /(\d)\1{3}$/.test(String(p.phone))) {
        p.phone = '1' + ['3', '5', '8'][s % 3] + String(100000000 + (s % 900000000)).slice(0, 9);
        changed = true;
      }
      set('employer', pick(EMPLOYERS, s));
      set('sourceOrg', p.line === '确诊' ? (p.reportUnit || pick(CARD_UNITS, s)) : (p.screenOrg || pick(SCREEN_ORGS, s)));
      set('examDept', pick(EXAM_DEPTS, s * 3));
      set('impression', IMPRESSIONS[p.tumor] || '占位性病变（待病理）');
    });
    if (changed) savePatients();
    return changed;
  }

  /* 纳管列表的筛查口径展示：全部纳管对象都有值。
     筛查高风险来源取高危评估记录；确诊来源取其确诊前的筛查史（项目 / 机构 / 风险分组 / 筛查日期）。
     评估状态仅筛查线适用，确诊来源为「不适用」；缺失字段显示 —，不用诊疗数据冒充筛查结果。 */
  function screenInfoOf(e) {
    if (!e) return null;
    var p = patientOf(e.patientId) || {}, a = e.assess || {};
    var isScreen = e.basis === '筛查高风险' || e.group === '高危人群纳管';
    var site = a.site || p.tumor || '';
    var risk = isConfirmedPatient(p) ? '确诊组' : (isScreen ? '高风险' : (riskGroupOf(p) || '确诊组'));
    return {
      project: a.project || p.screenProject || SCREEN_PROJECTS[site] || site || '—',
      org: p.screenOrg || a.org || '—',
      risk: risk || '—',
      screenDate: p.screenDate || a.screenDate || '—',
      assessStatus: isScreen ? (a.status || p.assessStatus || '已完成') : '不适用',
      assessed: isScreen
    };
  }

  var SURGERY = ['根治性切除', '扩大根治切除', '姑息性切除', '局部切除', '未手术'];
  var THERAPY = ['未开始', '术后辅助化疗', '同步放化疗', '单纯放疗', '靶向治疗', '免疫治疗'];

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

  /* 纳管依据合规性：
     - 依据只能是 问卷评估 / 筛查高风险
     - 筛查高风险里的家族史维度：须 ≥2 名一级亲属确诊
     - 依据说明须写清楚（≥6 字），否则判「依据模糊」 */
  function checkBasis(e) {
    var issues = [], rel = [];
    if (!e.basis || BASIS.indexOf(e.basis) < 0) {
      issues.push(mk('依据缺失', SER, '未填写纳管依据', '补充纳管依据（问卷评估 / 筛查高风险）'));
    } else if (e.basis === '筛查高风险') {
      var fam = e.familyHistory || (e.relatives && e.relatives.length);
      if (fam) {
        rel = (e.relatives || []).filter(function (r) { return r.confirmed; });
        if (rel.length < 2) {
          issues.push(mk('依据不足', SER, '家族史需至少 2 名一级亲属确诊，当前有效 ' + rel.length + ' 名', '补充一级亲属的病理报告或出院记录'));
        }
      }
      if (!e.basisDetail || String(e.basisDetail).trim().length < 6) {
        issues.push(mk('依据模糊', SER, '筛查依据未写明评估结论与报告号，无法核对', '补充筛查项目、风险评估结果与报告号'));
      }
    } else if (e.basis === '问卷评估') {
      if (!e.basisDetail || String(e.basisDetail).trim().length < 6) {
        issues.push(mk('依据模糊', SER, '问卷评估依据未写明评估结论与评估编号', '补充问卷评估编号 / 参与评估癌种 / 评估结果'));
      }
      /* 确诊人群纳管（历史报告卡口径）：以报告卡（肿瘤报告信息）为核对依据；问卷评估同步的高危人员无报告卡 */
      var card = e.card;
      if (e.group === '确诊人群纳管' && (!card || !card.cardNo)) {
        issues.push(mk('报告卡缺失', SER, '确诊人群纳管未关联报告卡（登记编号），无法核对病理类型与确诊日期', '从报告卡同步登记编号 / 病理类型 / ICD10 / 确诊日期'));
      } else if (card) {
        if (!card.pathology) issues.push(mk('依据模糊', SER, '报告卡缺少病理类型，无法确认恶性肿瘤诊断', '补充报告卡病理类型'));
        if (card.diagnosisDate && e.refDate && String(card.diagnosisDate).slice(0, 10) !== String(e.refDate).slice(0, 10)) {
          issues.push(mk('与报告卡不一致', SER, '纳管起算日期 ' + e.refDate + ' 与报告卡确诊日期 ' + card.diagnosisDate + ' 不一致', '以报告卡确诊日期为准重新核算时限'));
        }
      }
    }
    if (!patientOf(e.patientId)) issues.push(mk('患者不存在', SER, '患者ID「' + (e.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
    var serious = issues.filter(function (x) { return x.level === SER; }).length;
    return { ok: serious === 0, issues: issues };
  }

  function ruleOf(e) { return TIME_RULES[e && e.basis] || TIME_RULES['问卷评估']; }

  /* 纳管时间及时性：确诊后 72 小时 / 高危评估后 30 天内完成纳管 */
  function checkTimeliness(e) {
    var ru = ruleOf(e), h = hoursBetween(e.refDate, e.enrollAt), issues = [];
    if (h == null) {
      issues.push(mk('时间缺失', SER, ru.refName + '或纳管时间缺失，无法核算时限', '补齐' + ru.refName + '与纳管时间'));
      return { ok: false, hours: null, limit: ru.hours, rule: ru, issues: issues };
    }
    if (h < 0) {
      issues.push(mk('时间异常', SER, '纳管时间（' + e.enrollAt + '）早于' + ru.refName + '（' + e.refDate + '）', '核对两个时间点的来源'));
    } else if (h > ru.hours) {
      issues.push(mk('纳管超时', SER, ru.label + '，实际间隔 ' + h + ' 小时（超时 ' + (h - ru.hours).toFixed(1) + ' 小时）', '核实延迟原因并纳入人工复核'));
    }
    return { ok: issues.filter(function (x) { return x.level === SER; }).length === 0, hours: h, limit: ru.hours, rule: ru, issues: issues };
  }

  function enrollIssues(e) {
    var a = checkBasis(e), b = checkTimeliness(e);
    return { basis: a, time: b, issues: a.issues.concat(b.issues) };
  }

  /* 档案：结构完整性（评分）+ 关键字段准确性（与来源系统比对）+ 更新及时性
     按档案类型选结构：诊疗档案（确诊患者）/ 评估档案（筛查高风险） */
  function checkArchive(a) {
    var schema = schemaOf(a.kind), issues = [], okW = 0, totalW = 0, missing = [];
    schema.forEach(function (f) {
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

    /* 关键字段与来源系统（患者主数据）一致性 → 数据漂移 */
    var p = patientOf(a.patientId), drift = 0;
    if (p) {
      var age = Number(getPath(a.data, 'basic.age')), sex = getPath(a.data, 'basic.sex');
      if (!isNaN(age) && Math.abs(age - p.age) >= 1) { drift++; issues.push(mk('数据漂移', WARN, '档案年龄 ' + age + ' 与来源系统 ' + p.age + ' 不一致', '以来源系统为准回写年龄')); }
      if (sex && sex !== p.sex) { drift++; issues.push(mk('数据漂移', SER, '档案性别「' + sex + '」与来源系统「' + p.sex + '」不一致', '以身份证信息为准核正')); }
      if (a.kind === '评估档案') {
        var lv = getPath(a.data, 'risk.level'), expLv = RISK_CN[p.risk] || '';
        if (lv && expLv && String(lv) !== expLv) { drift++; issues.push(mk('数据漂移', WARN, '档案风险等级「' + lv + '」与来源系统「' + expLv + '」不一致', '以筛查中心评估结果为准回写')); }
        var site = getPath(a.data, 'screen.site');
        if (site && site !== p.tumor) { drift++; issues.push(mk('数据漂移', WARN, '筛查癌种「' + site + '」与来源系统「' + p.tumor + '」不一致', '核对评估问卷后回写')); }
      } else {
        var tt = getPath(a.data, 'tumor.tumorType'), st = getPath(a.data, 'tumor.stage');
        if (tt && tt !== p.tumor) { drift++; issues.push(mk('数据漂移', WARN, '肿瘤类型「' + tt + '」与来源系统「' + p.tumor + '」不一致', '核对病理报告后回写')); }
        if (st && st !== p.stage) { drift++; issues.push(mk('数据漂移', WARN, '临床分期「' + st + '」与来源系统「' + p.stage + '」不一致', '以分期评估记录为准')); }
      }
    } else {
      issues.push(mk('患者不存在', SER, '患者ID「' + (a.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
    }

    var days = dayDiff(a.updatedAt, today());
    if (days != null && days > ARCHIVE_STALE_DAYS) {
      issues.push(mk('更新滞后', WARN, '档案已 ' + days + ' 天未更新（阈值 ' + ARCHIVE_STALE_DAYS + ' 天）', '补充最近一次随访、治疗与复查信息'));
    }
    var serious = issues.filter(function (x) { return x.level === SER; }).length;
    var reqMissing = missing.filter(function (x) { return schema.some(function (f) { return f.path === x && f.required; }); }).length;
    var low = score < 80 || reqMissing >= 2 || drift >= 2;
    return { ok: serious === 0, score: score, issues: issues, missing: missing, days: days, drift: drift, low: low, schema: schema };
  }

  /* 健康档案质控明细：①按预定义结构逐字段校验，返回缺失 / 格式错误清单；②与来源系统逐字段比对 */
  function inspectArchive(a) {
    var schema = schemaOf(a && a.kind), data = (a && a.data) || {}, rows = [], missing = [], format = [];
    schema.forEach(function (f) {
      var v = getPath(data, f.path);
      var empty = (v === undefined || v === null || String(v).trim() === '');
      var status = 'ok', problem = '', suggestion = '';
      if (empty) {
        status = 'missing';
        problem = f.required ? '必填字段缺失' : '选填字段缺失';
        suggestion = '补充' + (f.label || f.path);
        missing.push(f.path);
      } else if (f.type === 'number' && (isNaN(Number(v)) || (f.min != null && Number(v) < f.min) || (f.max != null && Number(v) > f.max))) {
        status = 'format'; problem = '数值格式或范围错误（允许 ' + f.min + '~' + f.max + '）'; suggestion = '按合法数值回写';
      } else if (f.type === 'enum' && (f.enums || []).indexOf(String(v)) < 0) {
        status = 'format'; problem = '枚举值不合法（允许：' + (f.enums || []).join(' / ') + '）'; suggestion = '改用标准枚举值';
      } else if (f.type === 'date' && !parseDT(String(v).slice(0, 10) + ' 00:00')) {
        status = 'format'; problem = '日期格式错误（应为 YYYY-MM-DD）'; suggestion = '改为 YYYY-MM-DD';
      }
      if (status === 'format') format.push(f.path);
      rows.push({
        path: f.path, label: f.label || f.path, type: f.type || 'string', required: !!f.required,
        value: v === undefined || v === null ? '' : String(v), status: status, problem: problem, suggestion: suggestion
      });
    });
    return { ok: !missing.length && !format.length, schema: schema, rows: rows, missing: missing, format: format,
      missingRequired: rows.filter(function (x) { return x.status === 'missing' && x.required; }).length,
      missingOptional: rows.filter(function (x) { return x.status === 'missing' && !x.required; }).length,
      formatCount: format.length };
  }

  function compareArchiveSource(a) {
    var p = patientOf(a && a.patientId), rows = [];
    if (!p) return { ok: false, drift: 0, msg: '来源系统无此患者，无法比对', rows: rows };
    var data = (a && a.data) || {};
    function raw(path) { var v = getPath(data, path); return v === undefined || v === null ? '' : String(v).trim(); }
    function add(label, path, src, severity, advice) {
      var val = raw(path);
      var source = src === undefined || src === null || String(src).trim() === '' ? '' : String(src).trim();
      var row = { field: path, label: label, archiveValue: val || '—', sourceValue: source || '—', severity: severity, advice: advice };
      if (!val || !source) { row.ok = false; row.result = !val ? '档案缺失，无法比对' : '来源缺失，无法比对'; row.drift = false; }
      else if (path === 'basic.age') {
        var diff = Math.abs(Number(val) - Number(source));
        row.ok = !isNaN(diff) && diff < 1; row.drift = !row.ok; row.result = row.ok ? '一致' : '数据漂移（相差 ' + diff + ' 岁）';
      } else { row.ok = val === source; row.drift = !row.ok; row.result = row.ok ? '一致' : '数据漂移'; }
      rows.push(row);
    }
    add('年龄', 'basic.age', p.age, '警告', '以来源系统为准回写年龄');
    add('性别', 'basic.sex', p.sex, '严重', '以身份证信息为准核正');
    if (a.kind === '评估档案') {
      add('风险等级', 'risk.level', RISK_CN[p.risk] || '', '警告', '以筛查中心评估结果为准回写');
      add('筛查癌种', 'screen.site', p.tumor, '警告', '核对评估问卷后回写');
    } else {
      add('肿瘤类型', 'tumor.tumorType', p.tumor, '警告', '核对病理报告后回写');
      add('临床分期', 'tumor.stage', p.stage, '警告', '以分期评估记录为准');
    }
    var drift = rows.filter(function (x) { return x.drift; }).length;
    return { ok: drift === 0, drift: drift, rows: rows };
  }

  /* 更新时效：大于 30 天未更新即预警 */
  function archiveTimeliness(a) {
    var days = a ? dayDiff(a.updatedAt, today()) : null, limit = ARCHIVE_STALE_DAYS;
    var stale = days != null && days > limit;
    return { days: days, limit: limit, stale: stale, status: days == null ? 'unknown' : (stale ? 'stale' : 'fresh'),
      text: days == null ? '更新时间缺失，待核查' : (stale ? '更新滞后 ' + days + ' 天（阈值 ' + limit + ' 天）' : '更新正常（距今 ' + days + ' 天）') };
  }

  /* 低质量自动通知对象：取档案来源对应的报告单位 / 筛查机构，不额外造科室字段 */
  function archiveNotifyUnit(a) {
    if (!a) return '相关科室';
    if (a.notifyUnit) return a.notifyUnit;
    var p = patientOf(a.patientId) || {};
    return (a.kind === '评估档案' ? (p.screenOrg || p.sourceOrg || p.examDept) : (p.reportUnit || p.sourceOrg || p.examDept)) || p.examDept || '相关科室';
  }
  function archiveNotifyInfo(a) {
    if (!a) return { notified: false, target: '', at: '', message: '' };
    var target = archiveNotifyUnit(a), notified = !!a.notifiedAt;
    return { notified: notified, target: target, at: a.notifiedAt || '',
      message: notified ? '已通知「' + target + '」质控负责人改进' : '尚未发送低质量通知' };
  }

  /* 功能点①：获取患者标准化健康档案（档案ID / 患者ID / 健康数据JSON / 最后更新时间） */
  function archivePayload(id) {
    var a = findArchive(id) || archiveOf(id);
    if (!a) return null;
    return { archiveId: a.id, patientId: a.patientId, kind: a.kind, from: a.from || '', updatedAt: a.updatedAt || '', healthData: a.data };
  }

  /* 功能点⑥：质控人员提交修改建议并标注责任人 */
  var SUGGEST_TYPES = ['字段缺失', '格式错误', '数据漂移', '值异常', '其他'];
  function submitArchiveSuggestion(id, o) {
    var a = findArchive(id);
    if (!a) return { ok: false, msg: '健康档案不存在' };
    o = o || {};
    var field = String(o.field || 'general').trim() || 'general';
    var schema = schemaOf(a.kind), row = null;
    if (field !== 'general') {
      for (var i = 0; i < schema.length; i++) if (schema[i].path === field) { row = schema[i]; break; }
      if (!row) return { ok: false, msg: '问题字段不在该档案的预定义结构中' };
    }
    var type = String(o.issueType || '').trim();
    if (SUGGEST_TYPES.indexOf(type) < 0) return { ok: false, msg: '请选择问题类型（' + SUGGEST_TYPES.join(' / ') + '）' };
    var text = String(o.suggestion || o.text || '').trim();
    if (!text) return { ok: false, msg: '请填写修改建议' };
    var owner = String(o.owner || '').trim();
    if (!owner) return { ok: false, msg: '请标注责任人' };
    var due = String(o.due || '').trim() || addDays(today(), 7);
    var actor = String(o.actor || '').trim() || '质控员';
    a.suggestions = a.suggestions || [];
    var at = now();
    var item = { id: uid('SG', a.suggestions), at: at, actor: actor, field: field,
      fieldLabel: row ? (row.label || field) + '（' + field + '）' : '整体档案',
      issueType: type, suggestion: text, owner: owner, due: due, status: '待整改' };
    a.suggestions.unshift(item);
    a.owner = owner; a.dueDate = due;
    a.logs = a.logs || [];
    a.logs.unshift({ at: at, actor: actor, action: '提交档案修改建议（' + item.fieldLabel + ' · ' + type + '）',
      note: '修改建议：' + String(text).replace(/[。；;，,\s]+$/, '') + '；责任人：' + owner + '；整改期限：' + due });
    saveArchives();
    return { ok: true, msg: '修改建议已提交，责任人：' + owner + '（' + due + ' 前反馈）', rec: a, suggestion: item };
  }

  function patientOf(pid) {
    for (var i = 0; i < patients.length; i++) if (patients[i].id === pid) return patients[i];
    return null;
  }

  /* ==================== 播种 ==================== */
  var SURNAME = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜';
  var GIVEN = ['建国', '秀英', '伟', '敏', '磊', '静', '强', '丽', '洋', '芳', '勇', '娜', '军', '艳', '杰', '娟', '涛', '霞', '明', '玲'];
  /* 居民现住址（演示主数据；仅用于居民画像展示） */
  var ADDRESSES = [
    '江西省南昌市东湖区阳明路128号', '江西省南昌市西湖区站前路66号',
    '江西省九江市浔阳区长虹大道56号', '江西省赣州市章贡区红旗大道88号',
    '江西省宜春市袁州区中山中路22号', '江西省上饶市信州区解放路108号',
    '江西省吉安市吉州区井冈山大道76号', '江西省抚州市临川区赣东大道120号',
    '江西省萍乡市安源区建设路48号', '江西省新余市渝水区胜利北路36号',
    '江西省鹰潭市月湖区交通路58号', '江西省景德镇市珠山区珠山中路92号'
  ];
  /* 患者主数据补充字段（与来源系统主数据一致：单位 / 检查科室 / 初筛印象） */
  var EMPLOYERS = ['南昌钢铁有限责任公司', '江西洪都航空工业集团', '南昌铁路局南昌机务段', '江西铜业集团',
    '南昌市公交运输集团', '江西省建工集团', '赣州市汇丰纺织有限公司', '九江市长江航运公司'];
  var EXAM_DEPTS = ['肿瘤内科', '普外科', '消化内科', '呼吸内科', '妇科', '肝胆外科', '乳腺外科'];
  var IMPRESSIONS = {
    '肺': '右肺上叶占位性病变（待病理）', '乳腺': '右乳占位性病变（BI-RADS 4C）',
    '结直肠': '结肠占位性病变（待病理）', '胃': '胃体占位性病变（待病理）',
    '肝': '肝右叶占位性病变（待病理）', '宫颈': '宫颈占位性病变（待病理）'
  };

  /* 患者主数据（统一主索引）：
     前 26 人 = 确诊患者（来源：报告卡）
     后 22 人 = 筛查高风险（来源：筛查中心高危评估，未确诊） */
  function seedPatients() {
    var out = [], i, k;
    for (i = 0; i < 26; i++) {
      var st = pick(STAGES, i * 3), age = 38 + (i * 7) % 45;
      var diag = addDays(today(), -(i * 4 + 3));
      var tumor = pick(TUMORS, i);
      var risk = (st === 'IV' || st === 'IIIb') ? '高' : (st === 'IIIa' || st === 'II') ? '中' : '低';
      out.push({
        id: 'P' + (1001 + i),
        name: SURNAME.charAt(i % SURNAME.length) + pick(GIVEN, i * 3),
        sex: i % 2 ? '女' : '男',
        age: age,
        idNo: '3601' + pad(String(10 + i)) + '1965' + pad(String(i % 12 + 1)) + pad(String(i % 27 + 1)) + '12' + pad(String(i % 90 + 10)),
        address: ADDRESSES[(i * 5 + 3) % ADDRESSES.length],
        line: '确诊', source: '报告卡',
        tumor: tumor, stage: st, tnm: pick(TNMS, i * 3),
        risk: risk,
        diagDate: diag, cardAt: addDays(diag, 1) + ' 10:00',
        assessDate: '', screenLevel: '',
        /* 确诊前筛查史：异常筛查 → 进一步检查 → 病理确诊，故筛查日期早于确诊日期 */
        screenProject: SCREEN_PROJECTS[tumor],
        screenOrg: pick(SCREEN_ORGS, i * 2 + 1),
        screenDate: addDays(diag, -(10 + (i * 7) % 25)),
        screenRisk: '确诊组',
        /* 主数据补充字段：唯一号 / 检查检验号 / 联系电话 / 单位 / 检查科室 / 初筛印象 */
        uid: 'YX-2026-' + String(1001 + i),
        examNo: 'JY-2026-' + String(50001 + i * 7),
        phone: '138' + String(10000000 + (seedOf('dx' + i) % 89999999)),
        employer: pick(EMPLOYERS, i * 3),
        sourceOrg: pick(CARD_UNITS, i),
        examDept: pick(EXAM_DEPTS, i),
        impression: IMPRESSIONS[tumor] || ('占位性病变（待病理）'),
        /* 以下字段来自报告卡（肿瘤报告信息） */
        cardNo: 'JX-2026-' + pad(String(101 + i * 3)),
        cardType: i % 5 === 4 ? '补报卡' : '原始卡',
        pathology: pick(PATHOLOGY[tumor], i),
        icd10: ICD10[tumor],
        reportDate: addDays(diag, 1 + (i % 5)),
        reportUnit: pick(CARD_UNITS, i),
        doctor: pick(CARD_DOCTORS, i * 2)
      });
    }
    for (i = 0; i < 22; i++) {
      k = 26 + i;
      var age2 = 40 + (i * 5) % 38;
      var assess = addDays(today(), -(i * 5 + 2));
      out.push({
        id: 'P' + (1001 + k),
        name: SURNAME.charAt(k % SURNAME.length) + pick(GIVEN, k * 3),
        sex: k % 2 ? '女' : '男',
        age: age2,
        idNo: '3602' + pad(String(10 + k)) + '1970' + pad(String(k % 12 + 1)) + pad(String(k % 27 + 1)) + '12' + pad(String(k % 90 + 10)),
        address: ADDRESSES[(k * 5 + 7) % ADDRESSES.length],
        line: '筛查', source: '筛查中心',
        tumor: pick(TUMORS, k), stage: '', tnm: '',
        risk: '高', screenLevel: '高危',
        diagDate: '', cardAt: '',
        assessDate: assess,
        assessNo: 'SC-2026-' + pad(String(201 + i * 2)),
        screenProject: SCREEN_PROJECTS[pick(TUMORS, k)],
        screenOrg: pick(SCREEN_ORGS, k),
        screenDate: addDays(assess, -(7 + (i % 10))),
        screenRisk: '高风险',
        /* 主数据补充字段：唯一号 / 检查检验号 / 联系电话 / 单位 / 检查科室 / 初筛印象 */
        uid: 'YX-2026-' + String(1001 + k),
        examNo: 'JY-2026-' + String(50201 + i * 5),
        phone: '139' + String(10000000 + (seedOf('sc' + i) % 89999999)),
        employer: pick(EMPLOYERS, k * 5),
        sourceOrg: pick(SCREEN_ORGS, k),
        examDept: pick(EXAM_DEPTS, k * 2),
        impression: IMPRESSIONS[pick(TUMORS, k)] || ('占位性病变（待病理）'),
        assessStatus: pick(SCREEN_ASSESS_ST, i)
      });
    }
    return out;
  }

  /* 自动标记需整改（纳管：严重缺陷 → 需整改 + 指派责任人 + 限期） */
  function autoRectify(e, issues) {
    e.state = '需整改';
    e.owner = e.owner || pick(ACTORS, seedOf(e.id));
    e.dueDate = e.dueDate || addDays(today(), 7);
    e.logs = e.logs || [];
    e.logs.push({
      at: now(), actor: '质控机器人', action: '自动标记需整改',
      note: '缺陷项：' + (issues || e.issues || []).map(function (x) { return x.code; }).join('、') + '；已指派 ' + e.owner + '，限期 ' + e.dueDate
    });
  }

  function seedEnrolls(pts) {
    var out = [], i, k;
    /* 确诊线：26 人中纳管 22 人（P1001..P1022），P1023..P1026 应纳未纳（超时预警） */
    for (i = 0; i < 22; i++) {
      var p = pts[i];
      var detail = i % 9 === 0 ? '' :
        '报告卡 ' + p.cardNo + '：' + p.tumor + ' ' + p.pathology + '（ICD10 ' + p.icd10 + '），确诊 ' + p.diagDate + '，' + p.reportUnit + ' ' + p.doctor + ' 报告';
      var delayH = [6, 30, 70, 96, 12, 140][i % 6];
      out.push({
        id: 'EN' + (2026001 + out.length),
        patientId: p.id, source: '报告卡', basis: '问卷评估',
        group: '确诊人群纳管',
        /* 确诊人群纳管：参考报告卡中的信息（登记编号 / 病理类型 / ICD10 / 确诊日期 / 报告单位 / 报告医师） */
        card: {
          cardNo: p.cardNo, cardType: p.cardType, site: p.tumor, pathology: p.pathology, icd10: p.icd10,
          diagnosisDate: p.diagDate, reportDate: p.reportDate, reportUnit: p.reportUnit, doctor: p.doctor
        },
        basisDetail: detail, familyHistory: false, relatives: [],
        refDate: p.diagDate, enrollAt: addHours(p.diagDate, delayH),
        manager: pick(ACTORS, i),
        plan: '肿瘤患者随访管理：术后每 3–6 个月复查，纳入随访计划',
        auditor: '', auditAt: '', state: '待质控', owner: '', dueDate: '', logs: []
      });
    }
    /* 筛查线：22 人中纳管 18 人（P1027..P1044），P1045..P1048 应纳未纳（超时预警） */
    for (k = 0; k < 18; k++) {
      var q = pts[26 + k];
      var fam = k % 4 === 1;                         /* 部分以家族史作为高危评估依据 */
      var relCount = fam ? (k % 8 === 1 ? 1 : 2) : 0; /* k=1,9,17 只有 1 名一级亲属确诊 → 依据不足 */
      var relatives = [];
      for (var r = 0; r < relCount; r++) {
        relatives.push({ relation: pick(RELATIONS, k + r), tumor: q.tumor, confirmed: true });
      }
      var detail2 = k % 7 === 0 ? '' :
        (fam ? '高危评估 ' + q.assessNo + '：一级亲属确诊' + q.tumor + '癌，评估为高风险（报告号 SC' + (2026000 + k) + '）'
             : '高危评估 ' + q.assessNo + '：' + q.tumor + '癌高风险（问卷+生物学检测，报告号 SC' + (2026000 + k) + '）');
      var delayH2 = [24, 100, 600, 900, 48, 800][k % 6];
      out.push({
        id: 'EN' + (2026001 + out.length),
        patientId: q.id, source: '筛查中心', basis: '筛查高风险',
        group: '高危人群纳管',
        /* 高危人群纳管：参考筛查中心高危评估信息 */
        assess: {
          assessNo: q.assessNo, level: '高风险', site: q.tumor,
          factors: fam ? '一级亲属确诊' + q.tumor + '癌' : pick(['吸烟 30 年', '长期饮酒', 'HPV 持续感染', '慢性乙肝携带'], k),
          result: pick(['待筛查', '待筛查', '阳性'], k), assessDate: q.assessDate, org: q.screenOrg || '筛查中心',
          project: q.screenProject || SCREEN_PROJECTS[q.tumor] || '', screenDate: q.screenDate || '', status: q.assessStatus || '已完成'
        },
        basisDetail: detail2, familyHistory: fam, relatives: relatives,
        refDate: q.assessDate, enrollAt: addHours(q.assessDate, delayH2),
        manager: pick(ACTORS, k + 1),
        plan: '高危人群筛查管理：30 天内完成临床筛查，未筛查者复筛提醒',
        auditor: '', auditAt: '', state: '待质控', owner: '', dueDate: '', logs: []
      });
    }
    /* 依质控结果回填：有严重缺陷 → 自动标记需整改并指派责任人；无缺陷的约 1/3 已通过，其余待质控 */
    out.forEach(function (e, idx) {
      var r = enrollIssues(e);
      e.issues = r.issues;
      var serious = r.issues.some(function (x) { return x.level === SER; });
      if (serious) autoRectify(e, r.issues);
      else if (idx % 3 === 0) {
        e.state = '已通过'; e.auditor = pick(ACTORS, idx);
        e.auditAt = addDays(String(e.enrollAt).slice(0, 10), 1) + ' 09:30';
      }
    });
    return out;
  }

  /* 高危因素按筛查癌种取对应口径，不再给不同癌种套用同一句话 */
  var SCREEN_FACTORS = {
    '肺': '吸烟 30 年；一级亲属肺癌史', '乳腺': '一级亲属乳腺癌史；未育晚育',
    '结直肠': '一级亲属结直肠癌史；腺瘤性息肉史', '胃': '幽门螺杆菌感染；一级亲属胃癌史',
    '肝': '乙肝表面抗原阳性；肝硬化史', '宫颈': 'HPV 持续感染；多性伴'
  };

  function seedArchives(pts) {
    var out = [], i;
    var enrolled = {};
    enrolls.forEach(function (e) { enrolled[e.patientId] = e; });
    var skip = { 'P1007': 1, 'P1013': 1, 'P1029': 1, 'P1035': 1 }; /* 纳管已通过但未建档（断链样例） */

    for (i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (!enrolled[p.id] || skip[p.id]) continue;
      var idx = out.length, data, kind, updatedAt, visit = '';
      if (p.line === '确诊') {
        kind = '诊疗档案';
        var diag = p.diagDate, sinceDiag = dayDiff(diag, today());
        /* 末次随访一定晚于确诊日、不晚于今天；长期未随访的档案（idx%3===0）自然形成「更新滞后」 */
        if (idx % 6 === 3) visit = '';                                             /* 尚未随访 */
        else if (idx % 3 === 0) visit = addDays(diag, Math.min(sinceDiag, 2));     /* 确诊后短期有记录，之后未再更新 */
        else {
          var recentDx = addDays(today(), -(1 + (idx % 14)));
          visit = recentDx > diag ? recentDx : diag;
        }
        updatedAt = visit || addDays(diag, Math.min(sinceDiag, 1));                /* 未随访时，最后更新为确诊信息入库 */
        data = {
          basic: { name: p.name, sex: p.sex, age: p.age, idNo: p.idNo },
          tumor: { tumorType: p.tumor, stage: p.stage, tnm: p.tnm },
          treatment: { surgery: pick(SURGERY, idx), therapy: pick(THERAPY, idx * 2) },
          followup: { lastVisit: visit, nextVisit: visit ? addDays(visit, 30) : '' },
          contact: { phone: p.phone || '' }
        };
        if (idx % 5 === 0) delete data.treatment.therapy;
        if (idx % 5 === 1) data.basic.age = Math.max(1, p.age - 3);
        if (idx % 5 === 2) data.basic.sex = p.sex === '男' ? '女' : '男';
        if (idx % 7 === 4) data.contact.phone = '';
        if (idx % 9 === 5) data.tumor.stage = 'IIIc';
        /* 身份关键字段缺失（身份证号 + 联系电话）→ 真实触发低质量档案 */
        if (idx === 16) { data.basic.idNo = ''; data.contact.phone = ''; }
      } else {
        kind = '评估档案';
        var assess = p.assessDate, sinceAssess = dayDiff(assess, today());
        if (idx % 3 === 0) updatedAt = addDays(assess, Math.min(sinceAssess, 1));  /* 评估后登记，之后未再更新 */
        else {
          var recentSc = addDays(today(), -(1 + (idx % 14)));
          updatedAt = recentSc > assess ? recentSc : assess;
        }
        data = {
          basic: { name: p.name, sex: p.sex, age: p.age, idNo: p.idNo },
          risk: { level: '高危', factors: SCREEN_FACTORS[p.tumor] || '高危因素待补充' },
          screen: { site: p.tumor, result: pick(['待筛查', '待筛查', '阳性'], idx), date: assess },
          contact: { phone: p.phone || '' }
        };
        if (idx % 5 === 0) delete data.risk.factors;
        if (idx % 5 === 1) data.basic.age = Math.max(1, p.age - 3);
        if (idx % 5 === 2) data.basic.sex = p.sex === '男' ? '女' : '男';
        if (idx % 6 === 3) data.screen.result = '';
        if (idx % 7 === 4) data.contact.phone = '';
        if (idx % 9 === 5) data.risk.level = '低危';
      }
      out.push({
        id: 'AR' + (2026001 + idx),
        patientId: p.id, kind: kind,
        from: kind === '评估档案' ? '筛查中心高危评估档案' : '报告卡患者诊疗档案',
        data: data,
        updatedAt: updatedAt,
        updateCount: 0,
        state: '待质控', notifiedAt: '', logs: [], suggestions: [], owner: '', dueDate: ''
      });
    }
    out.forEach(function (a, idx) {
      var r = checkArchive(a);
      a.issues = r.issues; a.completeness = r.score;
      var idle = dayDiff(a.updatedAt, today());
      a.updateCount = (idle != null && idle <= ARCHIVE_STALE_DAYS) ? 1 + ((idx * 7) % 4) : 0;
      if (r.low) {
        a.state = '低质量';
        a.notifiedAt = addDays(today(), -1) + ' 11:00';
        var notifyUnit = archiveNotifyUnit(a);
        a.logs.push({ at: a.notifiedAt, actor: '质控机器人', action: '自动标记低质量档案并通知相关科室', note: '完整性 ' + r.score + ' 分，缺失 ' + r.missing.length + ' 项，漂移 ' + r.drift + ' 项；已通知「' + notifyUnit + '」质控负责人改进' });
      } else if (r.ok && idx % 2 === 0 && idle != null && idle >= 1) {
        /* 只有实际校验无严重问题、且最后更新早于今天的档案才会是「已通过」，审核时间不早于最后更新时间 */
        a.state = '已通过'; a.auditor = pick(ACTORS, idx); a.auditAt = a.updatedAt + ' 15:10';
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
    function evalRules(p, cond) {
      var rules = (cond && cond.rules) || [];
      if (!rules.length) return false;
      var values = function (r) { return Array.isArray(r.value) ? r.value.map(String) : [String(r.value)]; };
      var results = rules.map(function (r) {
        var v = p[r.field];
        if (v == null || v === '') return false;
        if (r.op === '=') return String(v) === String(r.value);
        if (r.op === 'in') return values(r).indexOf(String(v)) >= 0;
        if (r.op === '>=') return Number(v) >= Number(r.value);
        if (r.op === '<=') return Number(v) <= Number(r.value);
        return false;
      });
      return cond.logic === 'OR' ? results.indexOf(true) >= 0 : results.indexOf(false) < 0;
    }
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
        reviewAt: '', reviewNote: '', reviewStatus: '', reviewOwner: '',
        owner: '', dueDate: '', auditor: '', auditAt: '',
        suggestions: [],
        logs: []
      };
    });
    return out;
  }

  function seedAll() {
    patients = seedPatients();
    ensureScreenHistories();
    enrolls = seedEnrolls(patients);
    archives = seedArchives(patients);
    groups = seedGroups(patients);
    savePatients(); saveEnrolls(); saveArchives(); saveGroups();
    lsSet(K.meta, { schema: SCHEMA, seededAt: now() });
  }

  /* ==================== 批量质控 ==================== */
  function runArchiveChecks() {
    var stat = { total: archives.length, pass: 0, low: 0, stale: 0, drift: 0, avgScore: 0, byCode: {} }, sum = 0;
    var autoLow = 0;
    archives.forEach(function (a) {
      var r = checkArchive(a);
      a.issues = r.issues; a.completeness = r.score;
      sum += r.score;
      var at = now(), unit = archiveNotifyUnit(a);
      if (a.state !== '低质量' && r.low) {
        a.state = '低质量';
        a.notifiedAt = at;
        a.logs = a.logs || [];
        a.logs.unshift({ at: at, actor: '质控机器人', action: '自动标记低质量并通知相关科室', note: '完整性 ' + r.score + ' 分，缺失 ' + r.missing.length + ' 项，漂移 ' + r.drift + ' 项；已通知「' + unit + '」质控负责人改进' });
        autoLow++;
      } else if (a.state === '低质量' && !a.notifiedAt) {
        a.notifiedAt = at;
        a.logs = a.logs || [];
        a.logs.unshift({ at: at, actor: '质控机器人', action: '补发低质量通知', note: '已通知「' + unit + '」质控负责人改进' });
      } else if (r.ok) stat.pass++;
      if (r.low) stat.low++;
      if (r.days != null && r.days > ARCHIVE_STALE_DAYS) stat.stale++;
      if (r.drift) stat.drift++;
      r.issues.forEach(function (x) { stat.byCode[x.code] = (stat.byCode[x.code] || 0) + 1; });
    });
    stat.avgScore = archives.length ? Math.round(sum / archives.length) : 0;
    stat.autoLow = autoLow;
    saveArchives();
    return stat;
  }

  /* ==================== 动作：纳管 ==================== */

  /* 从来源系统同步（模拟）：把该来源线「应纳未纳」的患者补成纳管记录 */
  function reloadEnrolls(source) {
    var isHigh = source === '高危人群纳管' || source === '筛查中心';
    var src = isHigh ? '筛查中心' : '报告卡';
    var line = isHigh ? '筛查' : '确诊';
    var grp = isHigh ? '高危人群纳管' : '确诊人群纳管';
    var pool = patients.filter(function (p) {
      return p.line === line && !enrolls.some(function (e) { return e.patientId === p.id; });
    });
    var take = pool.slice(0, 2), added = 0;
    take.forEach(function (p, i) {
      var e = makeEnrollFromPatient(p, uid('EN', enrolls));
      e.logs.push({ at: now(), actor: '系统', action: '从' + src + '同步纳管记录', note: (line === '确诊' ? '报告卡入库确认' : '筛查中心高危评估名单推送') + '，自动纳入「' + grp + '」' });
      added++;
    });
    if (added) saveEnrolls();
    return { added: added, skipped: pool.length - added, source: grp };
  }

  function makeEnrollFromPatient(p, id) {
    var isDx = p.line === '确诊';
    var e = {
      id: id || uid('EN', enrolls),
      patientId: p.id,
      source: isDx ? '报告卡' : '筛查中心',
      basis: isDx ? '问卷评估' : '筛查高风险',
      group: isDx ? '确诊人群纳管' : '高危人群纳管',
      card: isDx ? {
        cardNo: p.cardNo || '', cardType: p.cardType || '原始卡', site: p.tumor, pathology: p.pathology || '', icd10: p.icd10 || '',
        diagnosisDate: p.diagDate, reportDate: p.reportDate || '', reportUnit: p.reportUnit || '', doctor: p.doctor || ''
      } : null,
      assess: isDx ? null : {
        assessNo: p.assessNo || '', level: '高风险', site: p.tumor, factors: '筛查中心高危评估名单推送',
        result: '待筛查', assessDate: p.assessDate, org: p.screenOrg || '筛查中心',
        project: p.screenProject || SCREEN_PROJECTS[p.tumor] || '', screenDate: p.screenDate || '', status: p.assessStatus || '已完成'
      },
      basisDetail: isDx
        ? '报告卡 ' + (p.cardNo || '') + '：' + p.tumor + ' ' + (p.pathology || '') + '（ICD10 ' + (p.icd10 || '') + '），确诊 ' + p.diagDate + '，' + (p.reportUnit || '') + ' ' + (p.doctor || '') + ' 报告'
        : '高危评估 ' + (p.assessNo || '') + '：' + p.tumor + '癌高风险（筛查中心高危评估名单推送）',
      familyHistory: false, relatives: [],
      refDate: isDx ? p.diagDate : p.assessDate,
      enrollAt: now(),
      manager: pick(ACTORS, seedOf(p.id)),
      plan: isDx ? '肿瘤患者随访管理：纳入随访计划，按分期定期复查' : '高危人群筛查管理：30 天内完成临床筛查，未筛查者复筛提醒',
      auditor: '', auditAt: '', state: '待质控', owner: '', dueDate: '', logs: [], issues: []
    };
    var r = enrollIssues(e);
    e.issues = r.issues;
    if (r.issues.some(function (x) { return x.level === SER; })) autoRectify(e, r.issues);
    enrolls.push(e);
    return e;
  }

  /* 与筛查中心「高风险管理」联动：高风险管理池（评估结果高危 或 筛查结果命中高风险）的居民
     按身份证号自动同步进本纳管池；纳管依据取该记录的高危依据（筛查高风险优先，否则问卷评估）。幂等。 */
  function syncFromScreeningCenter() {
    var X = (typeof window !== 'undefined') ? window.XC2 : null;
    if (!X || !X.db || !Array.isArray(X.db.records)) return { added: 0, skipped: 0 };
    var SHR = X.SCREENING_HIGH_RISK || {};
    var LABELS = { lungResult: '肺癌筛查结果', colonoscopyResult: '结肠镜结果', colorectalPathology: '结直肠癌病理结果' };
    var added = 0, skipped = 0, pChanged = false;
    X.db.records.forEach(function (r) {
      if (!r) return;
      var byScreen = !!(X.isScreeningHighRisk && X.isScreeningHighRisk(r));
      if (!(r.assessmentResult === '高危' || byScreen)) return;
      var idNo = String(r.idCard || '').trim();
      if (!idNo) { skipped++; return; }
      var p = patients.filter(function (x) { return x.idNo === idNo; })[0];
      if (p && enrolls.some(function (e) { return e.patientId === p.id; })) { skipped++; return; }
      var hits = [];
      ['lungResult', 'colonoscopyResult', 'colorectalPathology'].forEach(function (k) {
        if (r[k] && (SHR[k] || []).indexOf(r[k]) >= 0) hits.push(LABELS[k] + '「' + r[k] + '」');
      });
      var tumor = String(r.cancerType || '').replace(/癌$/, '');
      if (!p) {
        p = {
          id: uid('P', patients),
          name: r.name || '', sex: r.gender || '',
          age: r.age === '' || r.age == null ? '' : Number(r.age),
          idNo: idNo, address: '', line: '筛查', source: '筛查中心',
          tumor: tumor, stage: '', tnm: '', risk: '高',
          diagDate: '', cardAt: '', assessDate: r.assessmentTime || '', assessNo: r.assessmentNo || '',
          screenProject: SCREEN_PROJECTS[tumor] || r.cancerType || '',
          screenOrg: r.screeningOrg || r.assessmentOrg || '',
          screenDate: r.screeningTime || '', screenRisk: '高风险',
          assessStatus: '已完成', phone: r.phone || ''
        };
        patients.push(p);
        pChanged = true;
      }
      var basis = byScreen ? '筛查高风险' : '问卷评估';
      var basisDetail = byScreen
        ? '筛查高风险：' + (hits.join('、') || '筛查结果命中高风险') + (r.screeningTime ? '（' + r.screeningTime + '）' : '')
        : '问卷评估 ' + (r.assessmentNo || '') + '：' + (r.cancerType || '') + ' 评估结果高危';
      var ref = byScreen ? (r.screeningTime || r.assessmentTime || '') : (r.assessmentTime || r.screeningTime || '');
      var e = makeEnrollFromPatient(p, uid('EN', enrolls));
      e.source = '筛查中心';
      e.group = '高危人群纳管';
      e.basis = basis;
      e.card = null;
      e.assess = {
        assessNo: r.assessmentNo || '', level: '高风险', site: tumor,
        factors: byScreen ? (hits.join('、') || '筛查结果高风险') : '问卷评估高危',
        result: '待筛查', assessDate: r.assessmentTime || '', org: r.assessmentOrg || r.screeningOrg || '筛查中心',
        project: SCREEN_PROJECTS[tumor] || r.cancerType || '', screenDate: r.screeningTime || '', status: '已完成'
      };
      e.basisDetail = basisDetail;
      e.familyHistory = false; e.relatives = [];
      e.refDate = ref;
      e.enrollAt = now();
      e.plan = '高危人群筛查管理：30 天内完成临床筛查，未筛查者复筛提醒';
      e.state = '待质控'; e.owner = ''; e.dueDate = '';
      e.logs = [{ at: now(), actor: '系统', action: '从筛查中心高风险管理同步纳管', note: (byScreen ? '筛查高风险' : '问卷评估高危') + '自动同步纳入「高危人群纳管」' }];
      var r2 = enrollIssues(e);
      e.issues = r2.issues;
      if (r2.issues.some(function (x) { return x.level === SER; })) autoRectify(e, r2.issues);
      added++;
    });
    if (pChanged) { ensurePatientExtras(); savePatients(); }
    if (added) saveEnrolls();
    return { added: added, skipped: skipped };
  }

  /* 旧缓存依据迁移：诊断 → 问卷评估，筛查 → 筛查高风险 */
  function migrateEnrollBasis() {
    var changed = false;
    enrolls.forEach(function (e) {
      if (e.basis === '诊断') { e.basis = '问卷评估'; changed = true; }
      else if (e.basis === '筛查') { e.basis = '筛查高风险'; changed = true; }
    });
    if (changed) saveEnrolls();
    return changed;
  }

  /* 对单个应纳未纳患者补建纳管记录（人工介入） */
  function enrollPatient(pid) {
    var p = patientOf(pid);
    if (!p) return { ok: false, msg: '患者不存在' };
    if (enrolls.some(function (e) { return e.patientId === pid; })) return { ok: false, msg: '该患者已有纳管记录' };
    var e = makeEnrollFromPatient(p);
    saveEnrolls();
    return { ok: true, msg: '已补建纳管记录 ' + e.id + (e.state === '需整改' ? '（已超时，系统自动标记需整改）' : ''), rec: e };
  }

  function findEnroll(id) { for (var i = 0; i < enrolls.length; i++) if (enrolls[i].id === id) return enrolls[i]; return null; }
  function findArchive(id) { for (var i = 0; i < archives.length; i++) if (archives[i].id === id) return archives[i]; return null; }

  /* 提交质控意见：意见落日志，同时给出质控结论（通过 / 需整改） */
  function submitOpinion(kind, id, o) {
    var rec = kind === 'enroll' ? findEnroll(id) : findArchive(id);
    if (!rec) return { ok: false, msg: '记录不存在' };
    if (!o || !String(o.text || '').trim()) return { ok: false, msg: '请填写质控意见' };
    var actor = o.actor || '质控员';
    var risk = String(o.risk || '').trim();
    var verdict = o.verdict || '保留意见';
    var isRect = verdict === '需整改' || verdict === '需调整';
    rec.logs = rec.logs || [];
    if (risk) rec.riskLevel = risk;   /* 最近一次提交的风险等级：严重 / 警告 / 一般 */
    if (kind === 'enroll') { rec.auditor = actor; rec.auditAt = now(); }
    if (o.verdict === '通过') {
      rec.state = kind === 'archive' && rec.state === '低质量' ? '低质量' : kind === 'group' && rec.state === '高风险' ? '高风险' : '已通过';
      if (kind !== 'enroll') { rec.auditor = actor; rec.auditAt = now(); }
    } else if (isRect) {
      if (kind === 'enroll') rec.state = '需整改';
      if (kind === 'group') rec.state = '高风险';
      rec.owner = String(o.assignee || '').trim() || actor;
      rec.dueDate = String(o.due || '').trim() || addDays(today(), 7);
    }
    var logNote = String(o.text).trim();
    if (isRect) logNote += '；责任人：' + rec.owner + '；整改期限：' + rec.dueDate;
    rec.logs.unshift({
      at: now(), actor: actor,
      action: '提交质控意见（' + verdict + (risk ? '，风险等级：' + risk : '') + '）',
      note: logNote,
      owner: isRect ? rec.owner : '', due: isRect ? rec.dueDate : ''
    });
    if (kind === 'enroll') saveEnrolls(); else saveArchives();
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

  function markLowQuality(id, o) {
    var a = findArchive(id); if (!a) return { ok: false, msg: '档案不存在' };
    o = o || {};
    a.state = '低质量';
    a.notifiedAt = now();
    var unit = archiveNotifyUnit(a);
    a.logs = a.logs || [];
    a.logs.unshift({ at: a.notifiedAt, actor: o.actor || '质控员', action: '标记低质量档案并通知相关科室', note: (o.reason || '存在严重缺失或数据错误') + '；已通知「' + unit + '」质控负责人改进' });
    saveArchives();
    return { ok: true, msg: '已标记低质量并通知「' + unit + '」', rec: a };
  }
  /* ==========================================================================
   * 应纳未纳 / 患者链条 / 待办队列
   * ======================================================================== */
  var FLOW_STAGES = ['纳管', '建档', '分组', '干预'];
  var STAGE_KEY = { '纳管': 'enroll', '建档': 'archive', '分组': 'group', '干预': 'intervene' };

  function enrollsOf(pid) { return enrolls.filter(function (e) { return e.patientId === pid; }); }
  function archiveOf(pid) { for (var i = 0; i < archives.length; i++) if (archives[i].patientId === pid) return archives[i]; return null; }
  function groupsOf(pid) { return groups.filter(function (g) { return (g.members || []).indexOf(pid) >= 0; }); }

  /* 应纳未纳：线内患者（确诊 / 筛查高风险）还没有纳管记录 → 返回预警信息；已纳管返回 null */
  function refDateOf(p) { return p.line === '确诊' ? p.diagDate : p.assessDate; }
  function missingInfo(p) {
    if (!p) return null;
    if (enrolls.some(function (e) { return e.patientId === p.id; })) return null;
    var ru = p.line === '确诊' ? TIME_RULES['问卷评估'] : TIME_RULES['筛查高风险'];
    var ref = refDateOf(p);
    var h = hoursBetween(String(ref || '').slice(0, 10) + ' 00:00', now());
    var overdue = h != null && h > ru.hours;
    return {
      patient: p, line: p.line, source: p.source, group: LINE_GROUP[p.line],
      refDate: ref, hours: h,
      limit: ru.hours, rule: ru, overdue: overdue,
      over: overdue ? Math.round((h - ru.hours) * 10) / 10 : 0
    };
  }
  function missingEnrollList() {
    return patients.map(missingInfo).filter(Boolean).sort(function (a, b) { return (b.over || 0) - (a.over || 0); });
  }

  /* ==================== 人群分组（新增）：高风险分组 / 确诊分组 ====================
     两个分组互斥：报告卡确诊，或筛查中心「阳性转诊与确诊追踪记录」转诊状态为已确诊的患者 → 确诊分组；
     其余筛查中心评估为高风险或筛查结果命中高风险的居民 → 高风险分组。
     确诊优先，已确诊患者不得进入高风险分组；每位患者只属于一个分组，成员与统计随主数据实时计算。 */
  function screeningConfirmedNos() {
    var set = {};
    try {
      var raw = (typeof localStorage !== 'undefined') ? JSON.parse(localStorage.getItem('xc2-referral-v2') || '{}') : {};
      (Array.isArray(raw.tracks) ? raw.tracks : []).forEach(function (t) {
        if (t && t.status === '已确诊' && t.assessmentNo) set[String(t.assessmentNo)] = true;
      });
    } catch (e) { /* 无转诊记录时按未确诊处理 */ }
    return set;
  }
  function screeningRecordsOfPatient(p) {
    var X = (typeof window !== 'undefined') ? window.XC2 : null;
    var recs = (X && X.db && Array.isArray(X.db.records)) ? X.db.records : [];
    if (!p) return [];
    var idNo = String(p.idNo || '').trim(), ano = String(p.assessNo || '').trim();
    return recs.filter(function (r) {
      if (!r) return false;
      var rid = String(r.idCard || '').trim();
      return (idNo && rid === idNo) || (ano && String(r.assessmentNo || '').trim() === ano);
    });
  }
  function isConfirmedPatient(p) {
    if (!p) return false;
    if (p.line === '确诊') return true;
    var nos = screeningConfirmedNos();
    if (p.assessNo && nos[String(p.assessNo)]) return true;
    return screeningRecordsOfPatient(p).some(function (r) { return nos[String(r.assessmentNo || '')]; });
  }
  function isHighRiskPatient(p) {
    if (!p || isConfirmedPatient(p)) return false;
    if (p.line === '筛查') return true;
    var X = (typeof window !== 'undefined') ? window.XC2 : null;
    return screeningRecordsOfPatient(p).some(function (r) {
      return r.assessmentResult === '高危' || !!(X && X.isScreeningHighRisk && X.isScreeningHighRisk(r));
    });
  }
  var CARE_GROUPS = ['高风险分组', '确诊分组'];
  var CARE_GROUP_DEFS = [
    {
      id: 'CG-HR', name: '高风险分组', line: '筛查',
      rule: '未确诊且筛查中心高危评估结论为高风险或筛查结果命中高风险的居民（依据=筛查，评估后 30 天内纳入管理）',
      strategy: '高危人群筛查管理：30 天内完成临床筛查，未筛查者复筛提醒'
    },
    {
      id: 'CG-DX', name: '确诊分组', line: '确诊',
      rule: '报告卡登记确诊，或筛查中心阳性转诊与确诊追踪记录转诊状态为已确诊的肿瘤患者（依据=诊断，确诊后 72 小时内纳入管理）',
      strategy: '肿瘤患者随访管理：术后每 3–6 个月复查，纳入随访计划'
    }
  ];
  function careGroupOf(p) {
    var pt = (p && typeof p === 'object') ? p : patientOf(p);
    if (!pt) return '';
    if (isConfirmedPatient(pt)) return '确诊分组';
    if (isHighRiskPatient(pt)) return '高风险分组';
    return '';
  }
  function careGroupStats(g) {
    var members = (g && g.members) || [];
    var st = { total: members.length, enrolled: 0, missing: 0, missingOverdue: 0, pass: 0, rectify: 0, wait: 0, archiveTotal: 0, archivePass: 0, archiveLow: 0, archiveStale: 0 };
    members.forEach(function (p) {
      var enr = enrollsOf(p.id)[0];
      if (enr) {
        st.enrolled++;
        if (enr.state === '已通过') st.pass++; else if (enr.state === '需整改') st.rectify++; else st.wait++;
      } else {
        st.missing++;
        if ((missingInfo(p) || {}).overdue) st.missingOverdue++;
      }
      var arc = archiveOf(p.id);
      if (arc) {
        st.archiveTotal++;
        if (arc.state === '已通过') st.archivePass++;
        if (arc.state === '低质量') st.archiveLow++;
        var d = dayDiff(arc.updatedAt, today());
        if (d != null && d > ARCHIVE_STALE_DAYS) st.archiveStale++;
      }
    });
    return st;
  }
  function careGroupList() {
    return CARE_GROUP_DEFS.map(function (d) {
      var members = patients.filter(function (p) { return careGroupOf(p) === d.name; });
      var g = {
        id: d.id, name: d.name, line: d.line, rule: d.rule, strategy: d.strategy,
        members: members, memberIds: members.map(function (p) { return p.id; })
      };
      g.stats = careGroupStats(g);
      return g;
    });
  }
  function findCareGroup(idOrName) {
    if (!idOrName) return null;
    var list = careGroupList();
    for (var i = 0; i < list.length; i++) if (list[i].id === idOrName || list[i].name === idOrName) return list[i];
    return null;
  }

  /* 链条卡点：返回第一个未闭环的环节 */
  function chainStage(c) {
    var e = c.enroll, a = c.archive, gs = c.groups || [];
    if (!e) {
      var m = missingInfo(c.patient);
      return {
        stage: '纳管', state: m && m.overdue ? '超时未纳管' : '待纳管', done: false,
        hint: m && m.overdue
          ? '应纳未纳：' + m.rule.refName + '起已超过「' + m.rule.label + '」，超时 ' + m.over + ' 小时，需人工介入'
          : '尚未进入管理名单（' + (m ? m.rule.label : '') + '）'
      };
    }
    if (e.state !== '已通过') {
      return {
        stage: '纳管', state: e.state, done: false, ref: e.id,
        hint: e.state === '需整改' ? '纳管整改未闭环，建档与分组结论不可采信' : '纳管待质控确认，通过后才进入建档'
      };
    }
    if (!a) return { stage: '建档', state: '未建档', done: false, hint: '纳管已通过但未建档，分组与干预缺少数据依据' };
    if (a.state !== '已通过') {
      return {
        stage: '建档', state: a.state, done: false, ref: a.id,
        hint: a.state === '低质量' ? '档案低质量，分组规则所用字段不可采信' : '档案待质控确认，通过后才进入分组'
      };
    }
    if (!gs.length) return { stage: '分组', state: '未纳组', done: false, hint: '纳管与档案均已通过，但未进入任何分组，干预无法触达' };
    var bad = gs.filter(function (g) { return g.state !== '已通过'; });
    if (bad.length) {
      return {
        stage: '分组', state: bad[0].state, done: false, ref: bad[0].id,
        hint: bad[0].state === '高风险' ? '所在分组被标记高风险，成员归属待重算后该患者才能受干预' : '分组待质控确认'
      };
    }
    var gap = gs.filter(function (g) { return !g.followupPlanId || !g.strategy; });
    if (gap.length) return { stage: '干预', state: '策略未落地', done: false, ref: gap[0].id, hint: '分组已通过，但随访计划或干预策略未挂载，干预无法执行' };
    return { stage: '完成', state: '闭环完成', done: true, ref: gs[0].id, hint: '纳管、建档、分组、干预四环节均已通过' };
  }

  function chainOf(pid) {
    var c = {
      patientId: pid, patient: patientOf(pid),
      enroll: enrollsOf(pid)[0] || null, archive: archiveOf(pid), groups: groupsOf(pid)
    };
    c.node = chainStage(c);
    return c;
  }
  function chainList() { return patients.map(function (p) { return chainOf(p.id); }); }

  /* 待办队列：把各环节未闭环事项聚合成「一个对象 + 一件事 + 影响 + 下一步」 */
  var PRI_ORDER = { blocker: 0, high: 1, normal: 2 };
  function pendingList() {
    var out = [];
    function push(o) { o.priority = o.priority || 'normal'; out.push(o); }

    /* ⓪ 应纳未纳：确诊 / 筛查高风险患者还没有纳管记录（超时 = 预警，提示人工介入） */
    missingEnrollList().forEach(function (m) {
      var p = m.patient;
      push({
        patientId: p.id, name: p.name, stage: '纳管', group: m.group,
        priority: m.overdue ? 'blocker' : 'high',
        code: m.overdue ? '超时未纳管' : '待纳管',
        title: m.overdue
          ? p.line + '患者应纳未纳，超时 ' + m.over + ' 小时'
          : p.line + '患者待纳管（' + m.rule.label + '）',
        impact: p.line === '确诊'
          ? '确诊患者未纳入随访管理，干预延迟'
          : '筛查高风险未纳入管理，可能错过 30 天内临床筛查窗口',
        target: { kind: 'patient', id: p.id }, auto: null
      });
    });

    /* ① 纳管环节 */
    enrolls.forEach(function (e) {
      if (e.state === '已通过') return;
      var p = patientOf(e.patientId) || {};
      var ser = (e.issues || []).filter(function (x) { return x.level === SER; });
      var codes = ser.map(function (x) { return x.code; });
      var over = e.dueDate ? dayDiff(e.dueDate, today()) : null;
      if (e.state === '需整改' && over != null && over > 0) {
        push({
          patientId: e.patientId, name: p.name, stage: '纳管', priority: 'blocker', code: '整改超期',
          title: '纳管整改超期 ' + over + ' 天（责任人 ' + (e.owner || '未指派') + '）',
          impact: '纳管未闭环 → 建档结论不可采信 → 下游全部阻断',
          target: { kind: 'enroll', id: e.id }, auto: null
        });
      } else if (e.state === '需整改') {
        push({
          patientId: e.patientId, name: p.name, stage: '纳管', priority: 'normal', code: '整改中',
          title: '纳管需整改，限期 ' + (e.dueDate || '未设') + '（责任人 ' + (e.owner || '未指派') + '）',
          impact: '整改完成后需重新质控才能推进建档',
          target: { kind: 'enroll', id: e.id }, auto: null
        });
      } else if (ser.length) {
        push({
          patientId: e.patientId, name: p.name, stage: '纳管', priority: 'blocker', code: codes.join('、'),
          title: '纳管存在严重缺陷：' + codes.join('、'),
          impact: '未处置前该患者不能进入建档环节',
          target: { kind: 'enroll', id: e.id }, auto: { kind: 'enroll', id: e.id }
        });
      } else {
        push({
          patientId: e.patientId, name: p.name, stage: '纳管', priority: 'high', code: '待质控确认',
          title: '纳管待质控确认（依据 ' + (e.basis || '未填') + '）',
          impact: '确认通过后进入建档环节',
          target: { kind: 'enroll', id: e.id }, auto: null
        });
      }
    });

    /* ② 建档环节：上游已闭环却无档案 = 断链，优先级最高 */
    enrolls.forEach(function (e) {
      if (e.state !== '已通过' || archiveOf(e.patientId)) return;
      var p = patientOf(e.patientId) || {};
      push({
        patientId: e.patientId, name: p.name, stage: '建档', priority: 'blocker', code: '应建档未建档',
        title: '纳管已通过但未建档',
        impact: '分组规则读取档案字段，缺档案则该患者无法进入分组',
        target: { kind: 'enroll', id: e.id }, auto: null
      });
    });
    archives.forEach(function (a) {
      var p = patientOf(a.patientId) || {};
      var es = enrollsOf(a.patientId);
      if (!es.length) {
        push({
          patientId: a.patientId, name: p.name, stage: '建档', priority: 'high', code: '无纳管来源',
          title: '存在健康档案但无对应纳管记录',
          impact: '建档缺少纳管依据，分组时该患者的纳入合法性无法追溯',
          target: { kind: 'archive', id: a.id }, auto: null
        });
        return;
      }
      if (es[0].state !== '已通过') return;
      var r = checkArchive(a);
      if (a.state === '已通过') {
        if (r.days != null && r.days > ARCHIVE_STALE_DAYS) {
          push({
            patientId: a.patientId, name: p.name, stage: '建档', priority: 'normal', code: '更新滞后',
            title: '档案已 ' + r.days + ' 天未更新',
            impact: '随访与干预依据过期，分组条件可能已不成立',
            target: { kind: 'archive', id: a.id }, auto: null
          });
        }
        return;
      }
      if (a.state === '低质量') {
        push({
          patientId: a.patientId, name: p.name, stage: '建档', priority: 'blocker', code: '低质量档案',
          title: '档案低质量（完整性 ' + (a.completeness || 0) + ' 分）',
          impact: '分组字段不可采信，该患者的分组结论需重算',
          target: { kind: 'archive', id: a.id }, auto: { kind: 'archive', id: a.id }
        });
      } else {
        push({
          patientId: a.patientId, name: p.name, stage: '建档', priority: 'high', code: '待质控确认',
          title: '档案待质控确认（完整性 ' + (a.completeness || 0) + ' 分）',
          impact: '确认通过后进入分组环节',
          target: { kind: 'archive', id: a.id }, auto: null
        });
      }
    });

    var stageIdx = {}; FLOW_STAGES.forEach(function (s, i) { stageIdx[s] = i; });
    out.forEach(function (o) { o.stageIdx = stageIdx[o.stage] == null ? 9 : stageIdx[o.stage]; });
    out.sort(function (a, b) {
      return (PRI_ORDER[a.priority] - PRI_ORDER[b.priority]) || (a.stageIdx - b.stageIdx) ||
        String(a.patientId || a.name).localeCompare(String(b.patientId || b.name));
    });
    return out;
  }

  /* 环节汇总数字（KPI / 入口用） */
  function flowStats() {
    var f = {
      enroll: { total: 0, pass: 0, wait: 0, bad: 0 },
      archive: { total: 0, pass: 0, wait: 0, bad: 0 },
      break: { enroll: 0, archive: 0, group: 0, intervene: 0 },
      closed: 0, patients: patients.length
    };
    enrolls.forEach(function (e) {
      f.enroll.total++;
      if (e.state === '已通过') f.enroll.pass++; else if (e.state === '需整改') f.enroll.bad++; else f.enroll.wait++;
    });
    archives.forEach(function (a) {
      f.archive.total++;
      if (a.state === '已通过') f.archive.pass++; else if (a.state === '低质量') f.archive.bad++; else f.archive.wait++;
    });
    patients.forEach(function (p) {
      var n = chainOf(p.id).node;
      if (n.stage === '完成') f.closed++; else f.break[STAGE_KEY[n.stage]]++;
    });
    f.pending = pendingList().length;
    f.missing = missingEnrollList().length;
    f.missingOverdue = missingEnrollList().filter(function (x) { return x.overdue; }).length;
    return f;
  }

  /* ==================== 统计与导出 ==================== */
  function enrollStats() {
    var total = enrolls.length, pass = 0, rectify = 0, wait = 0, late = 0, byCode = {}, byBasis = {}, bySource = {}, byGroup = {};
    enrolls.forEach(function (e) {
      if (e.state === '已通过') pass++; else if (e.state === '需整改') rectify++; else wait++;
      if (e.issues && e.issues.some(function (x) { return x.code === '纳管超时'; })) late++;
      (e.issues || []).forEach(function (x) { byCode[x.code] = (byCode[x.code] || 0) + 1; });
      byBasis[e.basis || '未填'] = (byBasis[e.basis || '未填'] || 0) + 1;
      bySource[e.source || '未填'] = (bySource[e.source || '未填'] || 0) + 1;
      var eg = groupOf(e); byGroup[eg] = (byGroup[eg] || 0) + 1;
    });
    var miss = missingEnrollList();
    return {
      total: total, pass: pass, rectify: rectify, wait: wait, late: late,
      passRate: total ? Math.round(100 * pass / total) : 0,
      lateRate: total ? Math.round(100 * late / total) : 0,
      byCode: byCode, byBasis: byBasis, bySource: bySource, byGroup: byGroup,
      missing: miss.length,
      missingOverdue: miss.filter(function (x) { return x.overdue; }).length
    };
  }

  function archiveStats() {
    var total = archives.length, pass = 0, low = 0, wait = 0, stale = 0, fresh = 0, notified = 0;
    var sum = 0, byCode = {}, sumDays = 0, sumUpdates = 0, byKind = {};
    var fields = { requiredMissing: 0, optionalMissing: 0, formatError: 0, drift: 0 };
    archives.forEach(function (a) {
      if (a.state === '已通过') pass++; else if (a.state === '低质量') low++; else wait++;
      var ck = checkArchive(a);
      sum += (a.completeness != null ? a.completeness : ck.score);
      byKind[a.kind || '诊疗档案'] = (byKind[a.kind || '诊疗档案'] || 0) + 1;
      var t = archiveTimeliness(a), d = t.days;
      if (d != null) {
        sumDays += d;
        if (d > ARCHIVE_STALE_DAYS) stale++; else fresh++;
      }
      if (a.notifiedAt) notified++;
      sumUpdates += (a.updateCount != null ? Number(a.updateCount) || 0 : (d != null && d <= ARCHIVE_STALE_DAYS ? 1 : 0));
      (a.issues || ck.issues || []).forEach(function (x) { byCode[x.code] = (byCode[x.code] || 0) + 1; });
      var ins = inspectArchive(a);
      fields.requiredMissing += ins.missingRequired;
      fields.optionalMissing += ins.missingOptional;
      fields.formatError += ins.formatCount;
      fields.drift += ck.drift || 0;
    });
    return {
      total: total, pass: pass, low: low, wait: wait, stale: stale, fresh: fresh, notified: notified,
      avgScore: total ? Math.round(sum / total) : 0,
      avgDays: total ? Math.round(sumDays / total) : 0,
      avgUpdates: total ? Math.round(sumUpdates / total * 10) / 10 : 0,
      passRate: total ? Math.round(100 * pass / total) : 0,
      lowRate: total ? Math.round(100 * low / total) : 0,
      staleRate: total ? Math.round(100 * stale / total) : 0,
      freshRate: total ? Math.round(100 * fresh / total) : 0,
      updateRate: total ? Math.round(100 * fresh / total) : 0,
      notifyRate: total ? Math.round(100 * notified / total) : 0,
      fields: fields, byCode: byCode, byKind: byKind
    };
  }

  /* 超时预警清单（已纳管但超过时限） */
  function lateList() {
    return enrolls.filter(function (e) { return (e.issues || []).some(function (x) { return x.code === '纳管超时'; }); })
      .map(function (e) {
        var t = checkTimeliness(e);
        return { enroll: e, hours: t.hours, limit: t.limit, over: t.hours != null ? Math.round((t.hours - t.limit) * 10) / 10 : null };
      })
      .sort(function (a, b) { return (b.over || 0) - (a.over || 0); });
  }
  function staleArchiveList() {
    return archives.filter(function (a) { return dayDiff(a.updatedAt, today()) > ARCHIVE_STALE_DAYS; });
  }

  /* 低质量档案清单：存在严重缺失或数据错误的健康档案被系统标记为「低质量」 */
  function lowQualityArchiveList() {
    return archives.filter(function (a) { return a.state === '低质量'; });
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
    var grp = ENROLL_GROUPS.map(function (g) { return [g, s.byGroup[g] || 0]; });
    downloadSections('人群纳管质控结果报表_' + today(), [
      {
        title: '一、统计汇总', headers: ['统计项', '数值'], rows: [
          ['纳管记录总数', s.total], ['质控通过数', s.pass], ['通过率', s.passRate + '%'],
          ['需整改数', s.rectify], ['待质控数', s.wait], ['纳管超时数', s.late], ['超时率', s.lateRate + '%'],
          ['应纳未纳人数', s.missing], ['其中超时未纳管', s.missingOverdue]
        ]
      },
      { title: '二、问题类型分布', headers: ['问题类型', '发生次数'], rows: dist.length ? dist : [['无', 0]] },
      { title: '三、分组分布（确诊人群纳管 / 高危人群纳管）', headers: ['纳管分组', '记录数'], rows: grp },
      { title: '四、纳管依据分布', headers: ['纳管依据', '记录数'], rows: basis },
      {
        title: '五、明细',
        headers: ['纳管ID', '患者ID', '患者姓名', '纳管分组', '纳管依据', '报告卡编号/评估编号', '病理类型/高危因素', '确诊/评估日期', '纳管时间', '时限(小时)', '是否超时', '质控状态', '审核医生', '审核时间', '问题项', '责任人', '整改期限', '管理方案'],
        rows: enrolls.map(function (e) {
          var p = patientOf(e.patientId), t = checkTimeliness(e);
          var refNo = e.basis === '问卷评估' ? (((e.card && e.card.cardNo) || (e.assess && e.assess.assessNo)) || '') : ((e.assess && e.assess.assessNo) || '');
          var extra = e.basis === '问卷评估' ? (((e.card && e.card.pathology) || '') || (e.assess && e.assess.factors) || '') :
            ((e.familyHistory ? '家族史（一级亲属确诊 ' + (e.relatives || []).filter(function (r) { return r.confirmed; }).length + ' 名）' : '') || (e.assess && e.assess.factors) || '');
          return [e.id, e.patientId, p ? p.name : '—', groupOf(e), e.basis, refNo, extra, e.refDate, e.enrollAt,
            t.hours == null ? '' : t.hours, t.ok ? '否' : '是', e.state, e.auditor || '', e.auditAt || '',
            (e.issues || []).map(function (x) { return x.code; }).join('；') || '无',
            e.owner || '', e.dueDate || '', e.plan || ''];
        })
      }
    ]);
    return s;
  }

  function exportArchiveReport() {
    var s = archiveStats();
    var classRows = [['字段缺失（必填）', s.fields.requiredMissing], ['字段缺失（选填）', s.fields.optionalMissing],
      ['格式错误', s.fields.formatError], ['数据漂移', s.fields.drift], ['更新滞后', s.stale]];
    var driftRows = [];
    var detailRows = archives.map(function (a) {
      var p = patientOf(a.patientId), d = dayDiff(a.updatedAt, today()), r = checkArchive(a), ins = inspectArchive(a), cmp = compareArchiveSource(a);
      cmp.rows.filter(function (x) { return x.drift; }).forEach(function (x) { driftRows.push([a.id, a.patientId, p ? p.name : '—', x.label, x.archiveValue, x.sourceValue, x.result]); });
      var sg = a.suggestions || [];
      return [a.id, a.patientId, p ? p.name : '—', a.kind, a.from || '', a.completeness, a.state, a.updatedAt, d == null ? '' : d,
        d != null && d > ARCHIVE_STALE_DAYS ? '是' : '否', a.updateCount != null ? a.updateCount : (d != null && d <= ARCHIVE_STALE_DAYS ? 1 : 0),
        r.drift || 0, ins.missingRequired, ins.missingOptional, ins.formatCount,
        ins.missing.join('；') || '无', ins.format.join('；') || '无',
        Array.from(new Set((a.issues || []).map(function (x) { return x.code; }))).join('；') || '无',
        a.notifiedAt || '', sg.length, sg.map(function (x) { return x.fieldLabel + '：' + x.suggestion + '（' + x.owner + '，' + x.status + '）'; }).join('；') || '无'];
    });
    downloadSections('患者健康档案质控汇总表_' + today(), [
      {
        title: '一、统计汇总', headers: ['统计项', '数值'], rows: [
          ['档案总数', s.total], ['平均完整性评分', s.avgScore], ['质控通过数', s.pass], ['通过率', s.passRate + '%'],
          ['低质量档案数', s.low], ['低质量占比', s.lowRate + '%'], ['更新滞后数', s.stale], ['更新及时数（≤' + ARCHIVE_STALE_DAYS + ' 天）', s.fresh],
          ['更新及时率（%）', s.freshRate], ['平均更新频率（近30天更新次数）', s.avgUpdates], ['平均未更新天数', s.avgDays],
          ['已发出低质量通知数', s.notified], ['通知覆盖率', s.notifyRate + '%']
        ]
      },
      { title: '二、档案类型分布', headers: ['档案类型', '数量'], rows: Object.keys(s.byKind).map(function (k) { return [k, s.byKind[k]]; }) },
      { title: '三、问题分类统计', headers: ['问题类型', '发生次数'], rows: classRows.concat(Object.keys(s.byCode).map(function (k) { return ['质控项·' + k, s.byCode[k]]; })) },
      {
        title: '四、质控结果明细（可据此分析完整性、更新频率、问题分类）',
        headers: ['档案ID', '患者ID', '患者姓名', '档案类型', '数据来源', '完整性评分', '质控状态', '最后更新', '距今天数', '是否滞后', '近30天更新次数', '漂移项数', '必填缺失数', '选填缺失数', '格式错误数', '缺失字段', '格式错误字段', '问题分类', '低质量通知时间', '建议数', '修改建议'],
        rows: detailRows
      },
      { title: '五、数据漂移明细（档案值 vs 来源系统）', headers: ['档案ID', '患者ID', '患者姓名', '漂移字段', '档案值', '来源系统值', '判定'], rows: driftRows.length ? driftRows : [['无', '', '', '', '', '', '']] }
    ]);
    return s;
  }

  /* 数据来源标注：记录首次落库（= 最近一次从来源系统同步）的时间与来源渠道 */
  function syncInfo() {
    var m = lsGet(K.meta, null) || {};
    return {
      at: m.seededAt || now(),
      enrollSources: ['报告卡（确诊人群纳管）', '筛查中心（高危人群纳管）'],
      archiveSource: '报告卡患者诊疗档案（确诊） / 筛查中心高危评估档案（筛查高风险）',
      groupSource: '分组引擎（按入组条件自动计算）'
    };
  }

  /* ==================== 初始化 ==================== */
  var meta = lsGet(K.meta, null);
  if (!meta || meta.schema !== SCHEMA || !patients.length) seedAll();
  else { migrateEnrollBasis(); ensureScreenHistories(); ensurePatientExtras(); runArchiveChecks(); }   /* 已有数据：先迁移依据枚举并补全缺失的筛查史、主数据补充字段与分组扩展字段（兼容旧缓存），再自动校验一次 */
  /* 启动时与筛查中心「高风险管理」联动同步一次（XC2 尚未加载时为空操作） */
  syncFromScreeningCenter();

  window.PGCD = {
    /* 工具 */
    esc: esc, today: today, addDays: addDays, dayDiff: dayDiff,
    /* 枚举与口径 */
    BASIS: BASIS, SOURCES: SOURCES, ENROLL_GROUPS: ENROLL_GROUPS, LINE_GROUP: LINE_GROUP, groupOf: groupOf,
    ENROLL_ST: ENROLL_ST, ARCH_ST: ARCH_ST, ACTORS: ACTORS,
    SCREEN_PROJECTS: SCREEN_PROJECTS, SCREEN_ORGS: SCREEN_ORGS, RISK_GROUPS: RISK_GROUPS, riskGroupOf: riskGroupOf, screenInfoOf: screenInfoOf,
    ensureScreenHistories: ensureScreenHistories, ensurePatientExtras: ensurePatientExtras,
    ARCHIVE_SCHEMA: ARCHIVE_SCHEMA, ARCHIVE_SCHEMA_DX: ARCHIVE_SCHEMA_DX,
    ARCHIVE_SCHEMA_SC: ARCHIVE_SCHEMA_SC, schemaOf: schemaOf,
    TIME_RULES: TIME_RULES, TIMELINESS_HOURS: TIMELINESS_HOURS, ARCHIVE_STALE_DAYS: ARCHIVE_STALE_DAYS,
    ruleOf: ruleOf,
    /* 读取 */
    patients: function () { return patients; }, enrolls: function () { return enrolls; },
    archives: function () { return archives; }, groups: function () { return groups; },
    patientOf: patientOf,
    findEnroll: findEnroll, findArchive: findArchive,
    /* 校验 */
    checkBasis: checkBasis, checkTimeliness: checkTimeliness,
    checkArchive: checkArchive,
    inspectArchive: inspectArchive, compareArchiveSource: compareArchiveSource,
    archiveTimeliness: archiveTimeliness, archiveNotifyUnit: archiveNotifyUnit, archiveNotifyInfo: archiveNotifyInfo,
    archivePayload: archivePayload, SUGGEST_TYPES: SUGGEST_TYPES,
    runArchiveChecks: runArchiveChecks,
    /* 动作 */
    reloadEnrolls: reloadEnrolls, enrollPatient: enrollPatient, syncFromScreeningCenter: syncFromScreeningCenter, submitOpinion: submitOpinion,
    submitArchiveSuggestion: submitArchiveSuggestion,
    markRectify: markRectify, markLowQuality: markLowQuality,
    /* 预警清单 */
    lateList: lateList, staleArchiveList: staleArchiveList, lowQualityArchiveList: lowQualityArchiveList,
    missingInfo: missingInfo, missingEnrollList: missingEnrollList,
    /* 人群分组（新增）：高风险分组 / 确诊分组 */
    CARE_GROUPS: CARE_GROUPS, careGroupOf: careGroupOf, careGroupList: careGroupList, findCareGroup: findCareGroup,
    /* 任务闭环：患者链条 / 待办队列 / 环节汇总 */
    chainOf: chainOf, chainList: chainList, pendingList: pendingList, flowStats: flowStats,
    enrollsOf: enrollsOf, archiveOf: archiveOf, groupsOf: groupsOf,
    /* 统计与导出 */
    syncInfo: syncInfo,
    enrollStats: enrollStats, archiveStats: archiveStats,
    exportEnrollReport: exportEnrollReport, exportArchiveReport: exportArchiveReport,
    downloadSections: downloadSections,
    reset: function () { seedAll(); }
  };
})();
