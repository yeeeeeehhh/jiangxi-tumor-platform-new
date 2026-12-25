/* ============================================================================
 * population-group-qc-v2-data.js — 人群纳管与分组质控 V2 · 数据模型层（window.PGV2D）
 *
 * V2 交互口径（《交互细节补充说明》，沿用 A1–A8 / B1–B8 / C1–C8 功能编号）：
 *   · 三个页面：质控待办（pgv2-todo）/ 质控详情（pgv2-detail|patient|PID、pgv2-detail|group|GID）/ 统计与导出（pgv2-stats）
 *   · 待办以「对象」为卡片：纳管记录 / 健康档案 / 分组 / 应纳未纳患者；一个对象多个问题只演第一个，其余 +N 项
 *   · 标签：高风险(红实心) / 需整改(红描边+倒计时) / 低质量(橙) / 预警(黄) / 问题待审(灰蓝) / 已提交意见(绿描边)
 *   · 领域数据 = 本文件内置「筛查高风险」数据集（原 V2 只保留筛查线，去掉了报告卡/确诊/诊疗档案/临床分期等数据），
 *     不依赖 V1 的 population-group-qc-data.js；本文件在其上构建 V2 的派生模型与提交覆盖层：
 *       - 问题项编号 iid = 对象key + '#' + 序号（同一份种子下稳定）
 *       - 提交的意见 / 修改建议 / 自动解除 / 整改期限 存 localStorage（jx.pgv2.overlay.v1）
 *   · 同步、通知、指派、导出均为前端模拟（未对接真实接口）
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 筛查高风险领域数据（V2 自包含） ====================
   * V2 只保留「筛查中心 · 高危评估」一条线：
   *   · 人群池 = 筛查高风险居民（高风险 / 筛查阳性未确诊），不含报告卡确诊患者、诊疗档案、临床分期等数据
   *   · 纳管依据固定为「筛查」，起算日期 = 高危评估日期，时限 30 天（720h）
   *   · 档案固定为「评估档案」（9 个字段：基础信息 / 风险信息 / 筛查信息 / 联系信息）
   *   · 数据保存在本页内存（刷新恢复演示种子），不依赖、不读写 V1 的 population-group-qc-data.js / jx.pgc.*
   * ======================================================================= */
  var D = (function () {
    'use strict';
    /* ---------- 工具 ---------- */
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

    /* ---------- 枚举与口径 ---------- */
    var TUMORS = ['肺', '乳腺', '结直肠', '胃', '肝', '宫颈'];
    var RELATIONS = ['父亲', '母亲', '兄弟', '姐妹', '子女'];
    var ENROLL_ST = ['待质控', '已通过', '需整改'];
    var ARCH_ST = ['待质控', '已通过', '低质量'];
    var GROUP_ST = ['待质控', '已通过', '高风险'];
    var GROUP_KINDS = ['高危', '常规', '科研'];
    var FIELDS = ['tumor', 'age', 'sex', 'risk'];
    var FIELD_CN = { tumor: '筛查癌种', age: '年龄', sex: '性别', risk: '风险分级' };
    var OPS = ['=', 'in', '>=', '<='];
    var ACTORS = ['王丽', '陈涛', '刘敏'];
    /* 筛查机构（与「筛查中心」模块机构字典一致，取筛查记录实施机构） */
    var SCREEN_ORGS = ['江西省肿瘤医院', '南昌市第一医院', '南昌县疾病预防控制中心', '新建区人民医院', '赣州市人民医院', '九江市中医医院', '江西省人民医院'];
    /* 筛查项目（按癌种对应筛查项目名称） */
    var SCREEN_PROJECTS = {
      '肺': '肺癌低剂量螺旋CT筛查', '乳腺': '女性乳腺癌筛查', '结直肠': '城乡居民大肠癌筛查',
      '胃': '上消化道癌筛查', '肝': '肝癌筛查', '宫颈': '宫颈癌筛查'
    };
    var ASSESS_STATUS = ['已完成'];
    var ASSESS_TIMES = ['09:10', '10:25', '14:30', '15:40', '16:15'];
    var SER = '严重', WARN = '警告';
    var TIME_RULES = {
      '筛查': { hours: 720, days: 30, label: '高危评估后 30 天内纳入管理', refName: '评估日期' }
    };
    var ARCHIVE_STALE_DAYS = 30;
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
    function schemaOf(kind) { return ARCHIVE_SCHEMA_SC; }
    var RISK_CN = { '高': '高危', '中': '中危', '低': '低危' };
    var EXCLUSIVE = { '高危': ['常规'], '常规': ['高危'] };
    function mk(code, level, reason, suggest) { return { code: code, level: level, reason: reason, suggest: suggest }; }
    function groupOf(e) { return '高危人群纳管'; }

    /* ---------- 校验规则（仅筛查口径） ---------- */
    function checkBasis(e) {
      var issues = [], rel = [];
      if (e.basis !== '筛查') {
        issues.push(mk('依据缺失', SER, '未填写筛查纳管依据', '补充高危评估结论与评估编号'));
      } else {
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
      }
      if (!patientOf(e.patientId)) issues.push(mk('患者不存在', SER, '患者ID「' + (e.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
      var serious = issues.filter(function (x) { return x.level === SER; }).length;
      return { ok: serious === 0, issues: issues };
    }
    function ruleOf(e) { return TIME_RULES['筛查']; }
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
    /* 评估档案：结构完整性（评分）+ 关键字段与来源系统比对（数据漂移）+ 更新及时性 */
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

      var p = patientOf(a.patientId), drift = 0;
      if (p) {
        var age = Number(getPath(a.data, 'basic.age')), sex = getPath(a.data, 'basic.sex');
        if (!isNaN(age) && Math.abs(age - p.age) >= 1) { drift++; issues.push(mk('数据漂移', WARN, '档案年龄 ' + age + ' 与来源系统 ' + p.age + ' 不一致', '以来源系统为准回写年龄')); }
        if (sex && sex !== p.sex) { drift++; issues.push(mk('数据漂移', SER, '档案性别「' + sex + '」与来源系统「' + p.sex + '」不一致', '以身份证信息为准核正')); }
        var lv = getPath(a.data, 'risk.level'), expLv = RISK_CN[p.risk] || '';
        if (lv && expLv && String(lv) !== expLv) { drift++; issues.push(mk('数据漂移', WARN, '档案风险等级「' + lv + '」与来源系统「' + expLv + '」不一致', '以筛查中心评估结果为准回写')); }
        var site = getPath(a.data, 'screen.site');
        if (site && site !== p.tumor) { drift++; issues.push(mk('数据漂移', WARN, '筛查癌种「' + site + '」与来源系统「' + p.tumor + '」不一致', '核对评估问卷后回写')); }
      } else {
        issues.push(mk('患者不存在', SER, '患者ID「' + (a.patientId || '') + '」在主数据中不存在', '核对患者ID 或重新同步主数据'));
      }

      var days = dayDiff(a.updatedAt, today());
      if (days != null && days > ARCHIVE_STALE_DAYS) {
        issues.push(mk('更新滞后', WARN, '档案已 ' + days + ' 天未更新（阈值 ' + ARCHIVE_STALE_DAYS + ' 天）', '补充最近一次筛查评估与复查信息'));
      }
      var serious = issues.filter(function (x) { return x.level === SER; }).length;
      var reqMissing = missing.filter(function (x) { return schema.some(function (f) { return f.path === x && f.required; }); }).length;
      var low = score < 80 || reqMissing >= 2 || drift >= 2;
      return { ok: serious === 0, score: score, issues: issues, missing: missing, days: days, drift: drift, low: low, schema: schema };
    }
    /* 分组逻辑合理性（筛查口径：高危组必须包含 风险=高） */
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
          if (r.field === 'risk' && r.op === 'in') return (r.value || []).indexOf('高') >= 0;
          if (r.field === 'risk' && r.op === '=') return String(r.value) === '高';
          return false;
        });
        if (!hasHigh) issues.push(mk('逻辑不合理', SER, '高危组条件未包含「风险=高」，与筛查高危定义不符', '把风险分级=高 纳入条件'));
      }
      if (!g.members || !g.members.length) issues.push(mk('成员为空', WARN, '分组无成员，干预策略无法落地', '按条件重新纳组'));
      var hit = rules.length ? patients.filter(function (p) { return evalRules(p, g.condition); }) : [];
      if (rules.length && !hit.length) issues.push(mk('条件无命中', SER, '当前患者池中无任何患者满足条件', '放宽阈值或核对条件字段'));
      if (!g.followupPlanId) issues.push(mk('策略缺失', WARN, '未关联随访计划ID', '关联随访计划后再启用分组'));
      if (!g.strategy) issues.push(mk('策略缺失', WARN, '未填写干预策略', '补充干预策略（筛查频次 / 检查项目）'));
      return { ok: issues.filter(function (x) { return x.level === SER; }).length === 0, issues: issues, hit: hit.length };
    }
    function evalRule(p, r) {
      var v = getPath(p, r.field);
      if (v == null || v === '') return false;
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
    /* ---------- 播种（仅筛查高风险） ---------- */
    var SURNAME = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜';
    var GIVEN = ['建国', '秀英', '伟', '敏', '磊', '静', '强', '丽', '洋', '芳', '勇', '娜', '军', '艳', '杰', '娟', '涛', '霞', '明', '玲'];
    /* 患者主数据：22 名筛查高风险居民（来源：筛查中心高危评估，未确诊） */
    function seedPatients() {
      var out = [], i, k, age2, assess;
      for (i = 0; i < 22; i++) {
        k = 26 + i;
        age2 = 40 + (i * 5) % 38;
        assess = addDays(today(), -(i * 5 + 2));
        out.push({
          id: 'P' + (1001 + k),
          name: SURNAME.charAt(k % SURNAME.length) + pick(GIVEN, k * 3),
          sex: k % 2 ? '女' : '男',
          age: age2,
          idNo: '3602' + pad(String(10 + k)) + '1970' + pad(String(k % 12 + 1)) + pad(String(k % 27 + 1)) + '12' + pad(String(k % 90 + 10)),
          line: '筛查', source: '筛查中心',
          tumor: pick(TUMORS, k),
          risk: '高', screenLevel: '高危',
          assessDate: assess,
          assessNo: 'SC-2026-' + pad(String(201 + i * 2)),
          /* 筛查 → 高危评估链路字段：筛查先于评估发生 */
          screenProject: SCREEN_PROJECTS[pick(TUMORS, k)],
          screenOrg: pick(SCREEN_ORGS, k),
          screenDate: addDays(assess, -(7 + (i % 10))),
          assessStatus: '已完成',
          assessAt: assess + ' ' + pick(ASSESS_TIMES, i)
        });
      }
      return out;
    }
    /* 自动标记需整改（严重缺陷 → 需整改 + 指派责任人 + 限期） */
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
    /* 纳管记录：22 人中纳管 18 人（P1027..P1044），P1045..P1048 应纳未纳（超时预警） */
    function seedEnrolls(pts) {
      var out = [], k;
      for (k = 0; k < 18; k++) {
        var q = pts[k];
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
          patientId: q.id, source: '筛查中心', basis: '筛查',
          group: '高危人群纳管',
          assess: {
            assessNo: q.assessNo, level: '高风险', site: q.tumor,
            factors: fam ? '一级亲属确诊' + q.tumor + '癌' : pick(['吸烟 30 年', '长期饮酒', 'HPV 持续感染', '慢性乙肝携带'], k),
            result: pick(['待筛查', '待筛查', '阳性'], k), assessDate: q.assessDate, org: pick(SCREEN_ORGS, k)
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
    /* 评估档案：纳管且未跳过的患者建档（16 份） */
    function seedArchives(pts) {
      var out = [], i;
      var enrolled = {};
      enrolls.forEach(function (e) { enrolled[e.patientId] = e; });
      var skip = { 'P1029': 1, 'P1035': 1 }; /* 纳管已通过但未建档（断链样例） */
      for (i = 0; i < pts.length; i++) {
        var p = pts[i];
        if (!enrolled[p.id] || skip[p.id]) continue;
        var idx = out.length;
        var data = {
          basic: { name: p.name, sex: p.sex, age: p.age, idNo: p.idNo },
          risk: { level: '高危', factors: pick(['吸烟 30 年；一级亲属肺癌史', '长期饮酒；乙肝携带', 'HPV 持续感染；多性伴'], idx) },
          screen: { site: p.tumor, result: pick(['待筛查', '待筛查', '阳性'], idx), date: p.assessDate },
          contact: { phone: '139' + pad(String(20000000 + idx * 173)) }
        };
        if (idx % 5 === 0) delete data.risk.factors;
        if (idx % 5 === 1) data.basic.age = Math.max(1, p.age - 3);
        if (idx % 5 === 2) data.basic.sex = p.sex === '男' ? '女' : '男';
        if (idx % 6 === 3) data.screen.result = '';
        if (idx % 7 === 4) data.contact.phone = '';
        if (idx % 9 === 5) data.risk.level = '低危';
        if (idx % 11 === 8) data.screen.result = '已完成';  /* 非法枚举 → 格式错误样例 */
        out.push({
          id: 'AR' + (2026001 + idx),
          patientId: p.id, kind: '评估档案',
          from: '筛查中心高危评估档案',
          data: data,
          updatedAt: idx % 3 === 0 ? addDays(today(), -(38 + idx * 2)) : addDays(today(), -(idx % 20)),
          state: '待质控', notifiedAt: '', logs: []
        });
      }
      out.forEach(function (a, idx) {
        var r = checkArchive(a);
        a.issues = r.issues; a.completeness = r.score;
        if (r.low) {
          a.state = '低质量';
          a.notifiedAt = addDays(today(), -1) + ' 11:00';
          a.logs.push({ at: addDays(today(), -1) + ' 11:00', actor: '质控机器人', action: '自动标记低质量档案', note: '完整性 ' + r.score + ' 分，缺失 ' + r.missing.length + ' 项，漂移 ' + r.drift + ' 项' });
        } else if (idx % 2 === 0) {
          a.state = '已通过'; a.auditor = pick(ACTORS, idx); a.auditAt = addDays(today(), -2) + ' 15:10';
        }
      });
      return out;
    }
    /* 筛查分组条件：按 筛查癌种 + 风险分级 */
    function cond(tumor, risk) {
      var rules = [];
      if (tumor) rules.push({ field: 'tumor', op: '=', value: tumor });
      if (risk) rules.push({ field: 'risk', op: 'in', value: [risk] });
      return { logic: 'AND', rules: rules };
    }
    /* 7 个筛查分组（高危 / 常规 / 科研；含一个逻辑缺陷组与一个策略缺失组） */
    function seedGroups(pts) {
      var defs = [
        { k: '高危', name: '肺癌高危筛查组', c: cond('肺', '高'), strategy: '强化筛查：每年低剂量胸部 CT，高危因素者每 6 个月复查', fp: 'FP-2026-0012', ri: 'RI-2026-0007' },
        { k: '高危', name: '消化道高危筛查组', c: cond('胃', '高'), strategy: '强化筛查：每 2 年胃镜复查 + 幽门螺杆菌根除', fp: 'FP-2026-0013', ri: '' },
        { k: '高危', name: '结直肠高危筛查组', c: cond('结直肠', '高'), strategy: '强化筛查：每年粪便潜血 + 每 3 年肠镜', fp: 'FP-2026-0014', ri: 'RI-2026-0009' },
        { k: '常规', name: '乳腺癌筛查组', c: cond('乳腺', null), strategy: '常规筛查：每 2 年乳腺超声 + 钼靶', fp: 'FP-2026-0015', ri: '' },
        { k: '常规', name: '宫颈癌筛查组', c: cond('宫颈', null), strategy: '常规筛查：每 3 年宫颈细胞学 + HPV 检测', fp: 'FP-2026-0016', ri: '' },
        { k: '科研', name: '肺癌筛查科研队列', c: cond('肺', '高'), strategy: '科研筛查：按研究方案每 6 个月低剂量 CT，签署知情同意', fp: 'FP-2026-0017', ri: 'RI-2026-0011' },
        /* 故意留一个逻辑缺陷组：名为高危但条件不含 风险=高 → 触发「逻辑不合理」 */
        { k: '高危', name: '肝癌高危筛查组（待修）', c: cond('肝', '中'), strategy: '', fp: '', ri: '' }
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
          g.logs.push({ at: addDays(today(), -1) + ' 16:20', actor: '质控机器人', action: '自动标记高风险分组并触发紧急审查', note: r.issues.filter(function (x) { return x.level === SER; }).map(function (x) { return x.code; }).join('、') + '；已触发紧急审查' });
        } else if (idx % 3 === 1 && a.accuracy >= 80) {
          g.state = '已通过'; g.auditor = pick(ACTORS, idx); g.auditAt = addDays(today(), -2) + ' 14:00';
        }
      });
      return out;
    }
    /* ---------- 查找 / 应纳未纳 / 关联查询 ---------- */
    function enrollsOf(pid) { return enrolls.filter(function (e) { return e.patientId === pid; }); }
    function archiveOf(pid) { for (var i = 0; i < archives.length; i++) if (archives[i].patientId === pid) return archives[i]; return null; }
    function groupsOf(pid) { return groups.filter(function (g) { return (g.members || []).indexOf(pid) >= 0; }); }
    function findEnroll(id) { for (var i = 0; i < enrolls.length; i++) if (enrolls[i].id === id) return enrolls[i]; return null; }
    function findArchive(id) { for (var i = 0; i < archives.length; i++) if (archives[i].id === id) return archives[i]; return null; }
    function findGroup(id) { for (var i = 0; i < groups.length; i++) if (groups[i].id === id) return groups[i]; return null; }
    /* 应纳未纳：筛查高风险患者还没有纳管记录 → 返回预警信息；已纳管返回 null */
    function missingInfo(p) {
      if (!p) return null;
      if (enrolls.some(function (e) { return e.patientId === p.id; })) return null;
      var ru = TIME_RULES['筛查'];
      var ref = p.assessDate;
      var h = hoursBetween(String(ref || '').slice(0, 10) + ' 00:00', now());
      var overdue = h != null && h > ru.hours;
      return {
        patient: p, line: '筛查', source: p.source, group: '高危人群纳管',
        refDate: ref, hours: h,
        limit: ru.hours, rule: ru, overdue: overdue,
        over: overdue ? Math.round((h - ru.hours) * 10) / 10 : 0
      };
    }
    function missingEnrollList() {
      return patients.map(missingInfo).filter(Boolean).sort(function (a, b) { return (b.over || 0) - (a.over || 0); });
    }

    /* ---------- 内存态 + 初始化（仅筛查高风险；不读写 localStorage） ---------- */
    var patients = [], enrolls = [], archives = [], groups = [];
    patients = seedPatients();
    enrolls = seedEnrolls(patients);
    archives = seedArchives(patients);
    groups = seedGroups(patients);

    return {
      /* 工具 */
      esc: esc, today: today, addDays: addDays, dayDiff: dayDiff,
      /* 枚举与口径 */
      ENROLL_ST: ENROLL_ST, ARCH_ST: ARCH_ST, GROUP_ST: GROUP_ST, GROUP_KINDS: GROUP_KINDS,
      ACTORS: ACTORS, FIELD_CN: FIELD_CN, OPS: OPS, FIELDS: FIELDS,
      ARCHIVE_SCHEMA_SC: ARCHIVE_SCHEMA_SC, schemaOf: schemaOf, RISK_CN: RISK_CN,
      TIME_RULES: TIME_RULES, ARCHIVE_STALE_DAYS: ARCHIVE_STALE_DAYS, ruleOf: ruleOf, groupOf: groupOf,
      /* 读取 */
      patients: function () { return patients; }, enrolls: function () { return enrolls; },
      archives: function () { return archives; }, groups: function () { return groups; },
      patientOf: patientOf, findEnroll: findEnroll, findArchive: findArchive, findGroup: findGroup,
      enrollsOf: enrollsOf, archiveOf: archiveOf, groupsOf: groupsOf,
      missingInfo: missingInfo, missingEnrollList: missingEnrollList,
      /* 校验 */
      checkBasis: checkBasis, checkTimeliness: checkTimeliness,
      checkArchive: checkArchive, checkGroup: checkGroup, evalRules: evalRules,
      memberAudit: memberAudit, groupConflicts: groupConflicts, strategyFit: strategyFit
    };
  })();
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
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
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function nowMDHM() { var d = new Date(); return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtMDHM(s) {
    s = String(s || '');
    var m = s.match(/^\d{4}-(\d{2}-\d{2})[ T](\d{2}:\d{2})/);
    return m ? m[1] + ' ' + m[2] : s;
  }
  function maskName(n) { n = String(n || ''); return n ? n.charAt(0) + '**' : '—'; }
  function uniq(arr) { var seen = {}, out = []; (arr || []).forEach(function (x) { if (x != null && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; }
  function esc(s) { return D.esc(s); }

  /* ==================== 静态口径 ==================== */
  var OPERATOR = '王质控';
  var OWNERS = ['李医生', '张医生', '赵医生', '刘医生', '陈涛', '刘敏', '王丽'];
  var RANGES = {
    '7': { label: '近7天', days: 7 },
    '30': { label: '近30天', days: 30 },
    '90': { label: '近90天', days: 90 },
    'all': { label: '全部时间', days: null }
  };
  var OBJ_TYPES = {
    enroll: { label: '纳管记录', tab: '纳管', tabLabel: '纳管质控', filePrefix: '纳管质控' },
    archive: { label: '健康档案', tab: '档案', tabLabel: '档案质控', filePrefix: '档案质控' },
    group: { label: '分组', tab: '分组', tabLabel: '分组质控', filePrefix: '分组质控' }
  };
  var WARN_TYPES = ['纳管超时', '时间异常', '超时未纳管', '更新滞后', '分组矛盾'];

  /* 问题类型元数据：domain 所属对象类型；rule 为标签/问题悬停时展示的规则原文 */
  var TYPE_META = {
    '依据无效':   { domain: 'enroll',  rule: '筛查纳管依据须符合标准定义：高危人群（含家族史维度）须至少 2 名一级亲属确诊且依据说明清晰（≥6 字），并写明评估结论与评估编号' },
    '纳管超时':   { domain: 'enroll',  rule: '高危评估后 30 天（720 小时）内未完成纳管，超时即判延迟干预' },
    '时间异常':   { domain: 'enroll',  rule: '纳管时间不得早于起算日期（评估日期），且起算日期与纳管时间不可缺失' },
    '超时未纳管': { domain: 'enroll',  rule: '高危评估后超过 30 天仍未纳管，生成预警并提示人工介入' },
    '字段缺失':   { domain: 'archive', rule: '健康档案 JSON 须符合预定义结构，必填字段不可缺失' },
    '格式错误':   { domain: 'archive', rule: '字段取值须符合预定义类型：日期 YYYY-MM-DD、数值范围、枚举值' },
    '数据漂移':   { domain: 'archive', rule: '关键字段（年龄、性别、风险等级、筛查癌种等）须与来源系统一致，防止数据漂移' },
    '更新滞后':   { domain: 'archive', rule: '健康档案超过 30 天未更新生成预警，提示补充信息' },
    '条件逻辑':   { domain: 'group',   rule: '高危组应包含「风险分级=高」；筛查癌种、年龄、性别等过滤字段、运算符与阈值须合法' },
    '成员误纳入': { domain: 'group',   rule: '在组患者须满足分组条件；不满足条件却在组内判「误纳入」' },
    '成员漏纳入': { domain: 'group',   rule: '满足分组条件的患者须在成员列表内；满足条件却不在组内判「漏纳入」' },
    '分组矛盾':   { domain: 'group',   rule: '同一患者不得同时落在互斥分组（高危 / 常规），也不得重复纳入同一定位分组' },
    '策略缺失':   { domain: 'group',   rule: '分组须关联随访计划ID 并配置干预策略，否则干预无法落地' }
  };
  var TYPE_ORDER = ['依据无效', '纳管超时', '时间异常', '超时未纳管',
    '字段缺失', '格式错误', '数据漂移', '更新滞后',
    '条件逻辑', '成员误纳入', '成员漏纳入', '分组矛盾', '策略缺失'];
  var TYPE_DOMAIN = {};
  Object.keys(TYPE_META).forEach(function (k) { TYPE_DOMAIN[k] = TYPE_META[k].domain; });

  /* ==================== 同步状态（模拟，不提供手动同步按钮） ==================== */
  var SYNC = {
    enroll:  { label: '纳管', time: '10:30', ok: true, source: '筛查中心（高危人群评估名单）' },
    archive: { label: '档案', time: '10:28', ok: true, source: '筛查中心高危评估档案' },
    group:   { label: '分组', time: '10:25', ok: true, source: '分组引擎（按入组条件自动计算成员）' }
  };
  function setSyncFail(src, fail) { if (SYNC[src]) SYNC[src].ok = !fail; }

  /* ==================== 提交覆盖层（localStorage） ==================== */
  var LS_KEY = 'jx.pgv2.overlay.v1';
  var LAST_KEY = 'jx.pgv2.lastDetail.v1';
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }
  function defaultOverlay() {
    return { schema: 1, seeded: false, opinions: {}, suggestions: {}, resolved: {}, deadlines: {} };
  }
  var overlay = lsGet(LS_KEY, null);
  if (!overlay || overlay.schema !== 1) overlay = defaultOverlay();
  if (!overlay.opinions) overlay.opinions = {};
  if (!overlay.suggestions) overlay.suggestions = {};
  if (!overlay.resolved) overlay.resolved = {};
  if (!overlay.deadlines) overlay.deadlines = {};
  function saveOverlay() { lsSet(LS_KEY, overlay); }

  function hashOf(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

  /* 质控发现日期（统计/时间范围口径）：按对象 key 稳定散列到近 7 / 30 / 90 / 更早，保证各时间范围都有数据 */
  function qcDate(key) {
    var h = hashOf(key) % 100;
    var daysAgo = h < 45 ? (h % 7) : h < 80 ? (8 + (h % 23)) : h < 95 ? (31 + (h % 60)) : (91 + (h % 45));
    return addDays(today(), -daysAgo);
  }

  /* 整改期限（模拟演示）：部分「剩 N 小时（红色）」、部分「已超期」，其余按整改到期日 18:00 */
  function seedOverlay() {
    if (overlay.seeded) return;
    var idx = 0;
    D.enrolls().forEach(function (e) {
      if (e.state !== '需整改') return;
      var at;
      if (idx % 3 === 0) at = today() + ' 18:00';
      else if (idx % 3 === 1) at = addDays(today(), -1) + ' 11:00';
      else at = (e.dueDate || addDays(today(), 7)) + ' 18:00';
      overlay.deadlines[e.id] = at;
      idx++;
    });
    /* 自动解除样例：找一个同时有依据类问题与时限类问题的纳管记录，把依据类标为 10:30 已自动解除（保留追溯） */
    var done = false;
    D.enrolls().forEach(function (e) {
      if (done) return;
      var b = D.checkBasis(e), t = D.checkTimeliness(e);
      if (b.issues.length && t.issues.length) {
        overlay.resolved['enroll:' + e.id + '#0'] = today().slice(5) + ' 10:30';
        done = true;
      }
    });
    overlay.seeded = true;
    saveOverlay();
  }

  function submissionMap() {
    var map = {};
    Object.keys(overlay.opinions).forEach(function (iid) {
      var o = overlay.opinions[iid];
      map[iid] = { kind: 'opinion', text: o.text, actor: o.actor, at: o.at, owner: '' };
    });
    Object.keys(overlay.suggestions).forEach(function (key) {
      var s = overlay.suggestions[key];
      (s.iids || []).forEach(function (iid) {
        map[iid] = { kind: 'suggestion', text: s.text, owner: s.owner, actor: s.actor, at: s.at, groupKey: key };
      });
    });
    return map;
  }

  /* ==================== 期限倒计时 ==================== */
  function countdown(at) {
    var t = parseDT(at);
    if (!t) return { text: '—', urgent: false, overdue: false, ms: null };
    var diff = t.getTime() - Date.now();
    if (diff <= 0) {
      var over = -diff;
      var od = Math.floor(over / 86400000);
      var oh = Math.floor((over % 86400000) / 3600000);
      var tx = od >= 1 ? ('已超期 ' + od + ' 天') : ('已超期 ' + Math.max(1, oh) + ' 小时');
      return { text: tx, urgent: true, overdue: true, ms: diff };
    }
    var h = diff / 3600000;
    if (h < 24) return { text: '剩 ' + Math.max(1, Math.floor(h)) + ' 小时', urgent: true, overdue: false, ms: diff };
    return { text: '剩 ' + Math.floor(h / 24) + ' 天', urgent: false, overdue: false, ms: diff };
  }

  /* ==================== 问题标题 / 类型映射 ==================== */
  function mapEnrollType(code) {
    if (code === '依据缺失' || code === '依据不足' || code === '依据模糊' || code === '患者不存在') return '依据无效';
    if (code === '纳管超时') return '纳管超时';
    return '时间异常';
  }
  function mapGroupType(code) {
    if (code === '策略缺失') return '策略缺失';
    return '条件逻辑';
  }
  function enrollBasisTitle(e, x) {
    if (x.code === '依据不足') {
      var rel = (e.relatives || []).filter(function (r) { return r.confirmed; }).length;
      return '家族史依据不足（仅 ' + rel + ' 名一级亲属确诊）';
    }
    if (x.code === '依据模糊') {
      return '筛查依据模糊：未写明评估结论与报告号';
    }
    if (x.code === '依据缺失') return '未填写纳管依据';
    return x.reason;
  }
  function enrollTimeTitle(e, x, t) {
    if (x.code === '纳管超时') {
      return '纳管超时：评估后 ' + t.hours + 'h 完成纳管（规定 ' + t.limit + 'h）';
    }
    return x.reason;
  }
  function conditionText(cond) {
    if (!cond || !cond.rules || !cond.rules.length) return '（未配置条件）';
    return cond.rules.map(function (r) {
      var f = (D.FIELD_CN && D.FIELD_CN[r.field]) || r.field;
      var op = r.op === 'in' ? '属于' : r.op;
      var v = Array.isArray(r.value) ? r.value.join(' / ') : r.value;
      return f + ' ' + op + ' ' + v;
    }).join(cond.logic === 'OR' ? ' 或 ' : ' 且 ');
  }
  function fieldPathOfIssue(a, x) {
    var schema = D.schemaOf(a.kind);
    for (var i = 0; i < schema.length; i++) {
      var f = schema[i];
      if (x.reason.indexOf(f.path) >= 0 || x.reason.indexOf(f.label) >= 0) return f.path;
    }
    return '';
  }

  /* ==================== 对象构建 ==================== */
  function primaryTagOf(o) {
    var pend = o.pending;
    if (o.isSubmitted) {
      return { cls: 'submitted', label: '已提交意见', auto: false, rule: '质控人员已提交审核意见 / 修改建议，提交后只读' };
    }
    if (o.objType === 'enroll' && o.raw && o.raw.state === '需整改') {
      return {
        cls: 'rectify', label: '需整改', auto: true,
        rule: '存在重大缺陷，系统自动标记「需整改」并指派责任人限期处理（' + (o.owner || '未指派') + '，限期 ' + (o.deadlineText || '—') + '）',
        cd: o.countdown
      };
    }
    if (o.objType === 'group' && o.raw && o.raw.state === '高风险') {
      return { cls: 'high', label: '高风险', auto: true, rule: '分组存在严重逻辑错误或成员混乱，系统自动标记「高风险」并触发紧急审查（' + fmtMDHM(o.raw.reviewAt || '') + '）' };
    }
    var wi = pend.filter(function (x) { return WARN_TYPES.indexOf(x.type) >= 0; })[0];
    if (wi) return { cls: 'warn', label: '预警', auto: true, rule: wi.rule || (TYPE_META[wi.type] || {}).rule || '触发预警规则' };
    if (o.objType === 'archive' && o.raw && o.raw.state === '低质量') {
      return { cls: 'low', label: '低质量', auto: true, rule: '档案严重缺失或数据错误，系统自动标记「低质量」' };
    }
    return { cls: 'pending', label: '问题待审', auto: true, rule: '系统校验发现问题，待质控人员审核确认' };
  }

  function bucketOf(o) {
    if (o.objType === 'enroll' && o.raw && o.raw.state === '需整改') return 'urgent';
    if (o.objType === 'group' && o.raw && o.raw.state === '高风险') return 'urgent';
    if (o.objType === 'archive' && o.raw && o.raw.state === '低质量') return 'warn';
    if (o.pending.concat(o.allIssues).some(function (x) { return WARN_TYPES.indexOf(x.type) >= 0; })) return 'warn';
    return 'pending';
  }

  function cardLineOf(o) {
    if (o.objType === 'enroll') {
      if (o.raw && o.raw.state === '需整改') {
        return { html: '责任人：<b>' + esc(o.owner || '未指派') + '</b>　期限：' + (o.countdown.html || '—'), cls: o.countdown.urgent ? 'urgent' : '' };
      }
      if (!o.raw) {
        return { html: '超时未纳入管理，需人工介入补建纳管', cls: '' };
      }
      return { html: '审核：' + esc(o.raw.auditor || '待审核'), cls: '' };
    }
    if (o.objType === 'archive') {
      var stale = o.pending.filter(function (x) { return x.type === '更新滞后'; })[0];
      if (stale) {
        return { html: '已 <b>' + (o.days == null ? '—' : o.days) + '</b> 天未更新（规定 ' + D.ARCHIVE_STALE_DAYS + ' 天）', cls: 'urgent' };
      }
      if (o.raw && o.raw.state === '低质量') {
        return { html: '完整性 ' + (o.raw.completeness || 0) + '%　通知时间 ' + esc(fmtMDHM(o.raw.notifiedAt || '') || '—'), cls: '' };
      }
      return { html: '完整性 ' + (o.raw ? (o.raw.completeness || 0) : '—') + '%　最后更新 ' + esc(o.raw ? o.raw.updatedAt : '—'), cls: '' };
    }
    /* group */
    var cf = o.pending.filter(function (x) { return x.type === '分组矛盾'; })[0];
    if (cf && cf.extra) {
      return { html: '同时在 <b>' + esc(cf.extra.aName) + '</b> / <b>' + esc(cf.extra.bName) + '</b>', cls: 'urgent' };
    }
    if (o.raw && o.raw.state === '高风险') {
      return { html: '已触发紧急审查 · ' + esc(fmtMDHM(o.raw.reviewAt || '')), cls: 'urgent' };
    }
    return { html: '成员 ' + (o.memberCount || 0) + ' 人　准确率 ' + (o.accuracy == null ? '—' : o.accuracy + '%'), cls: '' };
  }

  function finalizeObj(o, subMap) {
    o.allIssues = o._raw.map(function (x, i) {
      var iid = o.key + '#' + i;
      return {
        iid: iid, idx: i, objKey: o.key, objType: o.objType, objId: o.objId, pid: x.pid || o.pid,
        type: x.type, code: x.code, title: x.title, reason: x.reason || '',
        rule: x.rule || (TYPE_META[x.type] || {}).rule || '', extra: x.extra || null
      };
    });
    o.resolvedIssues = o.allIssues.filter(function (x) { return !!overlay.resolved[x.iid]; }).map(function (x) { x.resolvedAt = overlay.resolved[x.iid]; return x; });
    o.issues = o.allIssues.filter(function (x) { return !overlay.resolved[x.iid]; });
    o.issues.forEach(function (x) { x.sub = subMap[x.iid] || null; });
    o.pending = o.issues.filter(function (x) { return !x.sub; });
    o.submitted = o.issues.filter(function (x) { return !!x.sub; });
    o.isSubmitted = o.issues.length > 0 && o.pending.length === 0 && o.submitted.length > 0;
    o.hasIssues = o.allIssues.length > 0;
    o.primary = primaryTagOf(o);
    o.bucket = bucketOf(o);
    o.line = cardLineOf(o);
    delete o._raw;
    return o;
  }

  function buildAll() {
    seedOverlay();
    var objects = [], byKey = {}, issuesByIid = {};
    var subMap = submissionMap();
    var pidIndex = {};

    function add(o) {
      finalizeObj(o, subMap);
      objects.push(o);
      byKey[o.key] = o;
      o.allIssues.forEach(function (x) { issuesByIid[x.iid] = x; });
      if (o.pid) {
        var idx = pidIndex[o.pid] = pidIndex[o.pid] || { enroll: null, missing: null, archive: null, groups: [] };
        if (o.objType === 'enroll' && o.raw) idx.enroll = o;
        else if (o.objType === 'enroll' && !o.raw) idx.missing = o;
        else if (o.objType === 'archive') idx.archive = o;
        else if (o.objType === 'group') idx.groups.push(o);
      }
    }

    /* ---- ① 纳管记录 ---- */
    D.enrolls().forEach(function (e) {
      var p = D.patientOf(e.patientId) || {};
      var b = D.checkBasis(e), t = D.checkTimeliness(e);
      var raw = [];
      b.issues.forEach(function (x) {
        raw.push({ type: mapEnrollType(x.code), code: x.code, title: enrollBasisTitle(e, x), reason: x.reason, rule: x.code === '依据不足' ? '家族史需提供至少两名一级亲属确诊' : (TYPE_META[mapEnrollType(x.code)] || {}).rule });
      });
      t.issues.forEach(function (x) {
        raw.push({ type: mapEnrollType(x.code), code: x.code, title: enrollTimeTitle(e, x, t), reason: x.reason, rule: D.ruleOf(e).label });
      });
      var deadlineAt = overlay.deadlines[e.id] || (e.dueDate ? e.dueDate + ' 18:00' : '');
      var cd = countdown(deadlineAt);
      var o = {
        key: 'enroll:' + e.id, objType: 'enroll', objId: e.id, pid: e.patientId, raw: e, patient: p,
        title: '纳管记录 · 患者 ' + e.patientId + ' ' + maskName(p.name),
        shortName: '纳管记录', sub: e.id + ' · ' + D.groupOf(e),
        date: qcDate('enroll:' + e.id),
        owner: e.owner || OWNERS[hashOf(e.id) % OWNERS.length],
        deadlineAt: deadlineAt,
        deadlineText: deadlineAt ? fmtMDHM(deadlineAt) : '',
        countdown: {
          text: cd.text, urgent: cd.urgent, overdue: cd.overdue,
          html: '<span class="pv2-cd' + (cd.urgent ? ' urgent' : '') + '">' + esc(cd.text) + '</span>'
        },
        accuracy: null, memberCount: 0,
        _raw: raw
      };
      add(o);
    });

    /* ---- ①b 应纳未纳（超时未纳管） ---- */
    D.missingEnrollList().forEach(function (m) {
      var p = m.patient;
      var raw = [{
        type: '超时未纳管', code: m.overdue ? '超时未纳管' : '待纳管',
        title: (m.overdue ? '超时未纳管：' : '待纳管：') + '评估后已 ' + Math.round(m.hours || 0) + 'h 未纳管（规定 ' + m.limit + 'h）',
        reason: m.overdue ? ('高危评估后超过 ' + m.rule.hours + ' 小时仍未完成纳管，超时 ' + m.over + ' 小时') : '尚未进入管理名单',
        rule: m.rule.label + '；超时未纳管生成预警并提示人工介入'
      }];
      add({
        key: 'missing:' + p.id, objType: 'enroll', objId: p.id, pid: p.id, raw: null, patient: p,
        title: '待纳管 · 患者 ' + p.id + ' ' + maskName(p.name),
        shortName: '待纳管', sub: '筛查高风险 · 应纳未纳',
        date: qcDate('missing:' + p.id), refDate: m.refDate || '', owner: '', deadlineAt: '', deadlineText: '', countdown: { text: '—', urgent: false, html: '—' },
        accuracy: null, memberCount: 0,
        _raw: raw
      });
    });

    /* ---- ② 健康档案 ---- */
    D.archives().forEach(function (a) {
      var p = D.patientOf(a.patientId) || {};
      var r = D.checkArchive(a);
      var raw = (a.issues || []).map(function (x) {
        return { type: x.code, code: x.code, title: x.reason, reason: x.reason, rule: (TYPE_META[x.code] || {}).rule, extra: { path: fieldPathOfIssue(a, x) } };
      });
      add({
        key: 'archive:' + a.id, objType: 'archive', objId: a.id, pid: a.patientId, raw: a, patient: p,
        title: '健康档案 · 患者 ' + a.patientId + ' ' + maskName(p.name),
        shortName: '健康档案', sub: a.id + ' · ' + (a.kind || '评估档案'),
        date: qcDate('archive:' + a.id),
        days: r.days, completeness: r.score, owner: '', deadlineAt: '', deadlineText: '',
        countdown: { text: '—', urgent: false, html: '—' },
        accuracy: null, memberCount: 0,
        _raw: raw
      });
    });

    /* ---- ③ 分组与干预策略 ---- */
    var conflicts = D.groupConflicts();
    D.groups().forEach(function (g) {
      var r = D.checkGroup(g), au = D.memberAudit(g);
      var raw = [];
      (g.issues || []).forEach(function (x) {
        raw.push({ type: mapGroupType(x.code), code: x.code, title: x.reason, reason: x.reason, rule: (TYPE_META[mapGroupType(x.code)] || {}).rule });
      });
      au.wrong.forEach(function (pid) {
        var p = D.patientOf(pid) || {};
        raw.push({
          type: '成员误纳入', code: '误纳入', pid: pid,
          title: '误纳入：患者 ' + pid + ' ' + maskName(p.name) + '（风险 ' + (p.risk || '—') + '，不满足条件）',
          reason: '当前分组条件：' + conditionText(g.condition),
          rule: TYPE_META['成员误纳入'].rule, extra: { memberPid: pid }
        });
      });
      au.missing.forEach(function (pid) {
        var p = D.patientOf(pid) || {};
        raw.push({
          type: '成员漏纳入', code: '漏纳入', pid: pid,
          title: '漏纳入：患者 ' + pid + ' ' + maskName(p.name) + ' 满足条件但不在成员列表',
          reason: '满足条件（' + conditionText(g.condition) + '）但未纳入成员',
          rule: TYPE_META['成员漏纳入'].rule, extra: { memberPid: pid }
        });
      });
      conflicts.forEach(function (c) {
        if (c.a.id !== g.id) return;
        var p = D.patientOf(c.patientId) || {};
        raw.push({
          type: '分组矛盾', code: c.type, pid: c.patientId, extra: { memberPid: c.patientId, aId: c.a.id, aName: c.a.name, bId: c.b.id, bName: c.b.name, conflictType: c.type },
          title: (c.type === '分组矛盾' ? '分组冲突：' : '重复纳组：') + '患者 ' + c.patientId + ' ' + maskName(p.name) + ' 同时在 ' + c.a.name + ' / ' + c.b.name,
          reason: c.reason, rule: TYPE_META['分组矛盾'].rule
        });
      });
      add({
        key: 'group:' + g.id, objType: 'group', objId: g.id, pid: '', raw: g, patient: null,
        title: '分组 · ' + g.name,
        shortName: '分组', sub: g.id + ' · ' + g.kind + '组',
        date: qcDate('group:' + g.id),
        owner: '', deadlineAt: '', deadlineText: '', countdown: { text: '—', urgent: false, html: '—' },
        accuracy: au.accuracy, memberCount: au.members,
        _raw: raw
      });
    });

    return { objects: objects, byKey: byKey, issuesByIid: issuesByIid, pidIndex: pidIndex, conflicts: conflicts };
  }

  /* ==================== 待办模型 ==================== */
  var BUCKETS = [
    { k: 'urgent', label: '紧急' },
    { k: 'warn', label: '预警' },
    { k: 'pending', label: '问题待审' }
  ];
  function todoObjects(A) {
    return A.objects.filter(function (o) { return o.hasIssues; }).sort(function (a, b) {
      var ao = { enroll: 0, archive: 1, group: 2 }[a.objType], bo = { enroll: 0, archive: 1, group: 2 }[b.objType];
      return (ao - bo) || String(a.objId).localeCompare(String(b.objId));
    });
  }
  /* 状态口径：pending=仍有未提交问题；submitted=问题已全部提交意见；all=全部 */
  function statusMatch(o, status, justSet) {
    if (justSet && justSet[o.key]) return true;
    if (status === 'submitted') return o.isSubmitted;
    if (status === 'all') return true;
    return o.pending.length > 0;
  }
  function problemMatch(o, type) {
    if (!type) return true;
    var all = o.issues.concat(o.resolvedIssues);
    return all.some(function (x) { return x.type === type; });
  }
  function objTypeMatch(o, objType) {
    if (!objType) return true;
    if (objType === 'enroll') return o.objType === 'enroll';
    return o.objType === objType;
  }
  /* 选项计数：对象类型 / 问题类型 选项后面的数量（按其余筛选条件联动后的卡片数） */
  function todoOptions(A, f, justSet) {
    var all = todoObjects(A).filter(function (o) { return !f.range || rangeOK(o.date, f.range); });
    var base = all.filter(function (o) { return statusMatch(o, f.status, null); });
    var typeOptsAll = {};
    TYPE_ORDER.forEach(function (t) { typeOptsAll[t] = 0; });
    base.forEach(function (o) {
      var types = {};
      o.issues.concat(o.resolvedIssues).forEach(function (x) { types[x.type] = 1; });
      Object.keys(types).forEach(function (t) { typeOptsAll[t] = (typeOptsAll[t] || 0) + 1; });
    });
    var objCounts = { '': base.length, enroll: 0, archive: 0, group: 0 };
    base.forEach(function (o) { objCounts[o.objType] = (objCounts[o.objType] || 0) + 1; });
    var probeType = f.problem || '';
    var objBase = base.filter(function (o) { return problemMatch(o, probeType); });
    var objOpts = { '': objBase.length, enroll: 0, archive: 0, group: 0 };
    objBase.forEach(function (o) { objOpts[o.objType] = (objOpts[o.objType] || 0) + 1; });

    var pool = base.filter(function (o) { return objTypeMatch(o, f.obj); });
    /* 问题类型：只保留当前对象类型下存在的问题类型 */
    var typeCounts = {};
    pool.forEach(function (o) {
      var types = {};
      o.issues.concat(o.resolvedIssues).forEach(function (x) { types[x.type] = 1; });
      Object.keys(types).forEach(function (t) { typeCounts[t] = (typeCounts[t] || 0) + 1; });
    });
    var typeOpts = TYPE_ORDER.filter(function (t) {
      if (f.obj && TYPE_DOMAIN[t] !== f.obj) return false;
      return typeCounts[t] || t === f.problem;
    }).map(function (t) { return { k: t, label: t, n: typeCounts[t] || 0 }; });

    return {
      objCounts: objCounts, objOpts: objOpts, typeOpts: typeOpts, typeCounts: typeCounts,
      typeOptsAll: typeOptsAll, total: base.length, poolCount: pool.length
    };
  }
  function todoGroups(A, f, justSet) {
    var all = todoObjects(A).filter(function (o) { return !f.range || rangeOK(o.date, f.range); })
      .filter(function (o) { return objTypeMatch(o, f.obj); })
      .filter(function (o) { return problemMatch(o, f.problem); });
    var items = all.filter(function (o) { return statusMatch(o, f.status, justSet); });
    /* 顶部数量：刚提交（just）的对象按已处理计，不重复计入待处理数量（卡片仍短暂保留显示「已提交意见」淡出） */
    var total = all.filter(function (o) { return statusMatch(o, f.status, null); }).length;
    var groups = BUCKETS.map(function (b) { return { k: b.k, label: b.label, items: [] }; });
    var map = {}; groups.forEach(function (g) { map[g.k] = g; });
    items.forEach(function (o) { map[o.bucket].items.push(o); });
    return { groups: groups, total: total };
  }

  /* ==================== 患者标签 ==================== */
  /* 统一标签：直接用全站 .badge + .wb-badge--solid/outline/soft + .badge-<tone>（高风险/紧急审查=红实心、需整改=红描边、低质量=橙、预警=黄、问题待审=灰蓝、已提交意见=绿描边） */
  var TAG_STYLE = {
    high: ['danger', 'solid'], rectify: ['danger', 'outline'], low: ['orange', 'solid'],
    warn: ['warning', 'soft'], pending: ['neutral', 'soft'], submitted: ['success', 'outline']
  };
  function tagHtml(t) {
    if (!t) return '';
    var title = t.rule || (TYPE_META[t.label] || {}).rule || '';
    var st = TAG_STYLE[t.cls] || ['neutral', 'soft'];
    return '<span class="badge wb-badge wb-badge--' + st[1] + ' badge-' + st[0] + '" title="' + esc(title) + '">' + esc(t.label) +
      (t.auto ? '<i class="pv2-auto">⚙自动</i>' : '') + '</span>';
  }
  function patientTags(A, pid) {
    var idx = A.pidIndex[pid] || { groups: [] };
    var list = [], seen = {};
    function push(t) { if (!t || seen[t.label + '/' + t.cls]) return; seen[t.label + '/' + t.cls] = 1; list.push(t); }
    if (idx.missing) push(idx.missing.primary);
    if (idx.enroll) { push(idx.enroll.primary); }
    if (idx.archive) { push(idx.archive.primary); }
    (idx.groups || []).forEach(function (go) {
      go.allIssues.forEach(function (x) {
        if (x.type === '成员误纳入' || x.type === '成员漏纳入' || x.type === '分组矛盾') push(go.primary);
      });
    });
    return list;
  }

  /* ==================== 统计模型 ==================== */
  function rangeStart(range) {
    var r = RANGES[range] || RANGES['30'];
    return r.days == null ? null : addDays(today(), -r.days);
  }
  function rangeOK(dateStrV, range) {
    var st = rangeStart(range);
    if (!st) return true;
    var d = String(dateStrV || '').slice(0, 10);
    if (!d) return true;
    return d >= st;
  }
  function rangeEnd() { return today(); }
  function rangeFileDates(range) {
    var st = rangeStart(range) || '20260101';
    return String(st).replace(/-/g, '') + '-' + today().replace(/-/g, '');
  }

  function statsModel(A, opt) {
    opt = opt || {};
    var tab = opt.tab || 'enroll', range = opt.range || '30', problem = opt.problem || '';
    var objs = A.objects.filter(function (o) { return o.objType === tab && rangeOK(o.date, range); });
    var withIssues = objs.filter(function (o) { return o.hasIssues; });

    /* 指标 */
    var metrics = [];
    if (tab === 'enroll') {
      var recs = objs.filter(function (o) { return !!o.raw; });
      var total = recs.length;
      var pass = recs.filter(function (o) { return o.raw.state === '已通过'; }).length;
      var late = recs.filter(function (o) { return o.allIssues.some(function (x) { return x.type === '纳管超时'; }); }).length;
      var missN = objs.filter(function (o) { return !o.raw; }).length;
      metrics = [
        { key: 'passRate', l: '质控通过率', v: total ? Math.round(100 * pass / total) : 0, unit: '%', m: '已通过 ' + pass + ' / 纳管记录 ' + total + ' 条', tone: '' },
        { key: 'problems', l: '问题对象数', v: withIssues.length, unit: '个', m: '含应纳未纳 ' + missN + ' 人', tone: withIssues.length ? 'warn' : '', action: 'all' },
        { key: 'lateRate', l: '超时率', v: total ? Math.round(100 * late / total) : 0, unit: '%', m: '纳管超时 ' + late + ' 条（评估后 30 天）', tone: late ? 'bad' : '', action: 'problem:纳管超时' }
      ];
    } else if (tab === 'archive') {
      var at = objs.length, sum = 0, low = 0, stale = 0;
      objs.forEach(function (o) {
        sum += (o.raw.completeness || 0);
        if (o.raw.state === '低质量') low++;
        if (o.allIssues.some(function (x) { return x.type === '更新滞后'; })) stale++;
      });
      metrics = [
        { key: 'avgScore', l: '平均完整性', v: at ? Math.round(sum / at) : 0, unit: '分', m: '档案 ' + at + ' 份', tone: '' },
        { key: 'lowRate', l: '低质量占比', v: at ? Math.round(100 * low / at) : 0, unit: '%', m: '低质量 ' + low + ' 份', tone: low ? 'bad' : '' },
        { key: 'staleRate', l: '更新滞后率', v: at ? Math.round(100 * stale / at) : 0, unit: '%', m: '超 30 天未更新 ' + stale + ' 份', tone: stale ? 'warn' : '', action: 'problem:更新滞后' }
      ];
    } else {
      var gt = objs.length, gpass = 0, ghigh = 0, sumAcc = 0, gconf = 0;
      objs.forEach(function (o) {
        if (o.raw.state === '已通过') gpass++;
        if (o.raw.state === '高风险') ghigh++;
        sumAcc += (o.accuracy || 0);
        if (o.allIssues.some(function (x) { return x.type === '分组矛盾'; })) gconf++;
      });
      metrics = [
        { key: 'passRate', l: '分组合规率', v: gt ? Math.round(100 * gpass / gt) : 0, unit: '%', m: '合规 ' + gpass + ' / 分组 ' + gt + ' 个', tone: '' },
        { key: 'accuracy', l: '成员准确率', v: gt ? Math.round(sumAcc / gt) : 0, unit: '%', m: '误纳入 / 漏纳入均已扣分', tone: '' },
        { key: 'highRate', l: '高风险占比', v: gt ? Math.round(100 * ghigh / gt) : 0, unit: '%', m: '高风险 ' + ghigh + ' 个 · 矛盾 ' + gconf + ' 例', tone: ghigh ? 'bad' : '', action: 'all' }
      ];
    }

    /* 问题类型分布（按当前页签 + 时间范围；问题项出现次数） */
    var distMap = {};
    withIssues.forEach(function (o) {
      o.issues.forEach(function (x) { distMap[x.type] = (distMap[x.type] || 0) + 1; });
    });
    var dist = Object.keys(distMap).map(function (k) { return { type: k, n: distMap[k] }; })
      .sort(function (a, b) { return (b.n - a.n) || (TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)); });
    if (problem && !distMap[problem]) dist.push({ type: problem, n: 0 });

    var rows = withIssues.filter(function (o) { return problemMatch(o, problem); });
    var rowIssueCount = rows.reduce(function (s, o) {
      return s + o.issues.filter(function (x) { return !problem || x.type === problem; }).length;
    }, 0);

    /* 去待办处理：待办里同对象类型 + 问题类型 + 时间范围，且仍有待处理问题 */
    var todoN = todoObjects(A).filter(function (o) {
      return o.objType === tab && o.pending.length > 0 && problemMatch(o, problem) && rangeOK(o.date, range);
    }).length;

    return {
      tab: tab, range: range, problem: problem,
      objects: objs, withIssues: withIssues, rows: rows, rowIssueCount: rowIssueCount,
      metrics: metrics, dist: dist, todoN: todoN,
      rangeLabel: (RANGES[range] || RANGES['30']).label
    };
  }

  /* ==================== 明细行 & 导出数据 ==================== */
  function objProblemText(o) {
    var types = uniq(o.issues.map(function (x) { return x.type; }));
    return types.length ? types.join('、') : '无';
  }
  function detailHeaders(tab) {
    if (tab === 'enroll') return ['纳管ID', '患者ID', '患者姓名', '纳管分组', '质控日期', '起算日期', '纳管时间', '问题类型', '质控状态', '问题数'];
    if (tab === 'archive') return ['档案ID', '患者ID', '患者姓名', '档案类型', '质控日期', '完整性', '最后更新', '问题类型', '质控状态', '问题数'];
    return ['分组ID', '分组名称', '分组定位', '质控日期', '成员数', '成员准确率', '问题类型', '质控状态', '问题数'];
  }
  function detailRow(o) {
    var p = o.patient || {};
    if (o.objType === 'enroll') {
      return [o.raw ? o.raw.id : '（未纳管）', o.pid, p.name || '', o.raw ? D.groupOf(o.raw) : '高危人群纳管',
        o.date || '', o.refDate || (o.raw ? o.raw.refDate : '') || '', o.raw ? (o.raw.enrollAt || '') : '未纳管', objProblemText(o), o.raw ? o.raw.state : '未纳管', o.issues.length];
    }
    if (o.objType === 'archive') {
      var a = o.raw;
      return [a.id, o.pid, p.name || '', a.kind || '评估档案', o.date || '', (a.completeness || 0) + '%', a.updatedAt || '', objProblemText(o), a.state, o.issues.length];
    }
    var g = o.raw;
    return [g.id, g.name, g.kind + '组', o.date || '', (g.members || []).length, (o.accuracy == null ? '—' : o.accuracy + '%'), objProblemText(o), g.state, o.issues.length];
  }
  function exportData(A, opt) {
    var m = statsModel(A, opt);
    var summary = [];
    summary.push(['导出对象', OBJ_TYPES[m.tab].tabLabel]);
    summary.push(['时间范围', m.rangeLabel + '（' + (rangeStart(m.range) || '最早') + ' ~ ' + rangeEnd() + '）']);
    summary.push(['问题类型', m.problem || '全部']);
    summary.push(['导出时间', today() + ' ' + nowHM()]);
    summary.push([]);
    summary.push(['一、统计汇总']);
    summary.push(['指标', '数值', '口径']);
    m.metrics.forEach(function (x) { summary.push([x.l, x.v + x.unit, '口径待确认']); });
    summary.push([]);
    summary.push(['二、问题类型分布（出现次数）']);
    summary.push(['问题类型', '数量']);
    if (m.dist.length) m.dist.forEach(function (d) { summary.push([d.type, d.n]); });
    else summary.push(['无', 0]);
    summary.push([]);
    summary.push(['共 ' + m.rows.length + ' 条明细']);
    var detail = [detailHeaders(m.tab)].concat(m.rows.map(detailRow));
    return {
      model: m,
      sheets: [
        { name: '统计汇总', rows: summary },
        { name: '明细', rows: detail }
      ],
      fileName: OBJ_TYPES[m.tab].filePrefix + '_' + rangeFileDates(m.range) + '.xlsx'
    };
  }

  /* ==================== 极简 XLSX 生成（ZIP store，无第三方依赖） ==================== */
  var CRC_TABLE = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    var out = [], i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }
  function zipStore(files) {
    var chunks = [], central = [], offset = 0, i;
    for (i = 0; i < files.length; i++) {
      var nameU8 = utf8(files[i].name), data = files[i].data, crc = crc32(data), len = data.length;
      var lh = new Uint8Array(30 + nameU8.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, len, true); dv.setUint32(22, len, true);
      dv.setUint16(26, nameU8.length, true); dv.setUint16(28, 0, true);
      lh.set(nameU8, 30);
      var ch = new Uint8Array(46 + nameU8.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, len, true); cv.setUint32(24, len, true);
      cv.setUint16(28, nameU8.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameU8, 46);
      chunks.push(lh, data);
      central.push(ch);
      offset += lh.length + len;
    }
    var cdSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    var out = new Uint8Array(offset + cdSize + 22), pos = 0;
    chunks.concat(central, [eocd]).forEach(function (u) { out.set(u, pos); pos += u.length; });
    return out;
  }
  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    });
  }
  function colName(n) {
    var s = '';
    n = n + 1;
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function sheetXml(rows) {
    var maxCols = 1;
    (rows || []).forEach(function (r) { if (r.length > maxCols) maxCols = r.length; });
    var cols = '<cols>';
    for (var ci = 0; ci < maxCols; ci++) cols += '<col min="' + (ci + 1) + '" max="' + (ci + 1) + '" width="' + (ci === 0 ? 26 : 18) + '" customWidth="1"/>';
    cols += '</cols>';
    var body = (rows || []).map(function (r, ri) {
      var cells = r.map(function (v, ci) {
        var ref = colName(ci) + (ri + 1);
        var style = ri === 0 || (r.length === 1 && typeof v === 'string' && /^[一二三四五六七八九十]、/.test(v)) ? 1 : 0;
        if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '" s="' + style + '"><v>' + v + '</v></c>';
        if (v == null || v === '') return '';
        return '<c r="' + ref + '" t="inlineStr" s="' + style + '"><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
      }).join('');
      return '<row r="' + (ri + 1) + '">' + cells + '</row>';
    }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + cols +
      '<sheetData>' + body + '</sheetData></worksheet>';
  }
  function xlsxBytes(sheets) {
    var files = [];
    files.push({
      name: '[Content_Types].xml',
      data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>')
    });
    files.push({
      name: '_rels/.rels',
      data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>')
    });
    files.push({
      name: 'xl/workbook.xml',
      data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xmlEsc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') +
        '</sheets></workbook>')
    });
    files.push({
      name: 'xl/_rels/workbook.xml.rels',
      data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>')
    });
    files.push({
      name: 'xl/styles.xml',
      data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="11"/><name val="宋体"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '</styleSheet>')
    });
    sheets.forEach(function (s, i) {
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: utf8(sheetXml(s.rows)) });
    });
    return zipStore(files);
  }
  function downloadBytes(name, bytes, mime) {
    var blob = new Blob([bytes], { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 0);
  }

  /* ==================== 提交动作 ==================== */
  function submitOpinion(iid, text, actor) {
    if (!iid) return { ok: false, msg: '缺少问题项' };
    text = String(text || '').trim();
    if (!text) return { ok: false, msg: '请填写审核意见' };
    if (text.length > 500) return { ok: false, msg: '审核意见最多 500 字' };
    overlay.opinions[iid] = { text: text, actor: actor || OPERATOR, at: nowMDHM() };
    saveOverlay();
    return { ok: true, msg: '已提交 · ' + (actor || OPERATOR) + ' · ' + nowHM(), at: overlay.opinions[iid].at };
  }
  function submitSuggestion(key, iids, text, owner, actor) {
    iids = (iids || []).filter(Boolean);
    if (!iids.length) return { ok: false, msg: '缺少要修改的字段 / 问题项' };
    text = String(text || '').trim();
    owner = String(owner || '').trim();
    if (!text) return { ok: false, msg: '请填写建议内容' };
    if (text.length > 500) return { ok: false, msg: '建议内容最多 500 字' };
    if (!owner) return { ok: false, msg: '请选择责任人' };
    overlay.suggestions[key || iids.join(',')] = { iids: iids, text: text, owner: owner, actor: actor || OPERATOR, at: nowMDHM() };
    saveOverlay();
    return { ok: true, msg: '已提交 · ' + (actor || OPERATOR) + ' · ' + nowHM(), at: overlay.suggestions[key].at };
  }
  function resetOverlay() {
    overlay = defaultOverlay();
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    seedOverlay();
  }
  function setLastDetail(d) { lsSet(LAST_KEY, d); }
  function getLastDetail() { return lsGet(LAST_KEY, null); }

  /* ==================== 初始化 ==================== */
  seedOverlay();

  window.PGV2D = {
    esc: esc, today: today, addDays: addDays, nowHM: nowHM, fmtMDHM: fmtMDHM, maskName: maskName,
    RANGES: RANGES, OBJ_TYPES: OBJ_TYPES, TYPE_META: TYPE_META, TYPE_ORDER: TYPE_ORDER, TYPE_DOMAIN: TYPE_DOMAIN,
    WARN_TYPES: WARN_TYPES, BUCKETS: BUCKETS, OPERATOR: OPERATOR, OWNERS: OWNERS,
    sync: function () { return SYNC; }, setSyncFail: setSyncFail,
    overlay: function () { return overlay; },
    buildAll: buildAll, todoObjects: todoObjects, todoOptions: todoOptions, todoGroups: todoGroups,
    statusMatch: statusMatch, problemMatch: problemMatch, objTypeMatch: objTypeMatch,
    patientTags: patientTags, tagHtml: tagHtml, conditionText: conditionText,
    countdown: countdown, statsModel: statsModel, detailHeaders: detailHeaders, detailRow: detailRow,
    exportData: exportData, xlsxBytes: xlsxBytes, downloadBytes: downloadBytes,
    submitOpinion: submitOpinion, submitSuggestion: submitSuggestion, resetOverlay: resetOverlay,
    rangeStart: rangeStart, rangeOK: rangeOK, rangeEnd: rangeEnd, rangeFileDates: rangeFileDates,
    setLastDetail: setLastDetail, getLastDetail: getLastDetail,
    /* 筛查高风险领域数据（自包含） */
    patients: D.patients, enrolls: D.enrolls, archives: D.archives, groups: D.groups,
    patientOf: D.patientOf, findEnroll: D.findEnroll, findArchive: D.findArchive, findGroup: D.findGroup,
    groupsOf: D.groupsOf, missingInfo: D.missingInfo, missingEnrollList: D.missingEnrollList,
    checkBasis: D.checkBasis, checkTimeliness: D.checkTimeliness, checkArchive: D.checkArchive, checkGroup: D.checkGroup,
    ruleOf: D.ruleOf, schemaOf: D.schemaOf, memberAudit: D.memberAudit, groupConflicts: D.groupConflicts,
    strategyFit: D.strategyFit, ARCHIVE_STALE_DAYS: D.ARCHIVE_STALE_DAYS, FIELD_CN: D.FIELD_CN, RISK_CN: D.RISK_CN,
    ACTORS: D.ACTORS
  };
})();