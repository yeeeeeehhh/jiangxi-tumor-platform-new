/* ============================================================================
 * xc2-data.js — 筛查中心2 · 数据层（江西省癌症筛查平台数据对接清单 V1.0）
 *
 * 平台仅提供 15 个业务字段：
 *   姓名 / 性别 / 年龄 / 身份证号 / 手机号 / 问卷评估编号 / 问卷评估时间 /
 *   问卷评估机构 / 参与评估癌种 / 评估结果 / 筛查时间 / 筛查机构 /
 *   肺癌筛查结果 / 结肠镜结果 / 结直肠癌病理结果。
 * 其中 4 个结果字段共 16 个约定取值（详见 DOCKING_ENUMS）。
 * 数据以「问卷评估编号」为唯一键，一人可多次评估；以身份证号关联同一人历次记录。
 * 命名空间 window.XC2，存储键 xc2-db-v2（与旧版 xc2-db-v1 隔离）。
 * ========================================================================== */
(function () {
  'use strict';

  var E = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var LS_KEY = 'xc2-db-v2';

  /* ---------- 清单约定的 15 字段与 16 个结果取值 ---------- */
  var FIELDS = [
    { key: 'name', label: '姓名', group: '人员基本信息' },
    { key: 'gender', label: '性别', group: '人员基本信息' },
    { key: 'age', label: '年龄', group: '人员基本信息' },
    { key: 'idCard', label: '身份证号', group: '人员基本信息' },
    { key: 'phone', label: '手机号', group: '人员基本信息' },
    { key: 'assessmentNo', label: '问卷评估编号', group: '问卷评估' },
    { key: 'assessmentTime', label: '问卷评估时间', group: '问卷评估' },
    { key: 'assessmentOrg', label: '问卷评估机构', group: '问卷评估' },
    { key: 'cancerType', label: '参与评估癌种', group: '问卷评估' },
    { key: 'assessmentResult', label: '评估结果', group: '问卷评估' },
    { key: 'screeningTime', label: '筛查时间', group: '高危人群筛查' },
    { key: 'screeningOrg', label: '筛查机构', group: '高危人群筛查' },
    { key: 'lungResult', label: '肺癌筛查结果', group: '高危人群筛查' },
    { key: 'colonoscopyResult', label: '结肠镜结果', group: '高危人群筛查' },
    { key: 'colorectalPathology', label: '结直肠癌病理结果', group: '高危人群筛查' }
  ];
  var DOCKING_ENUMS = {
    assessmentResult: ['高危', '非高危'],
    lungResult: ['非阳性结节（非钙化结节均<6mm + 非钙化结节Ⅰ类）', '阳性结节', '疑似肺癌', '其他异常', '正常'],
    colonoscopyResult: ['镜下无异常', '息肉/疑似癌', '炎症性肠病', '其他病变'],
    colorectalPathology: ['正常结直肠黏膜', '癌前病变', '结直肠癌（含神经内分泌瘤）', '腺瘤性息肉', '其他']
  };
  /* 是否已有筛查记录：筛查时间/机构或任一结果字段非空 */
  function hasScreeningRecord(r) {
    return !!(r.screeningTime || r.screeningOrg || r.lungResult || r.colonoscopyResult || r.colorectalPathology);
  }

  /* 筛查高风险口径（对应《对接清单》字段 13/14/15 的枚举值）：
   *   肺癌筛查：阳性结节、疑似肺癌；非阳性结节、正常、其他异常 不算高风险
   *   结肠镜：息肉/疑似癌、炎症性肠病、其他病变；镜下无异常 不算高风险
   *   结直肠癌病理：癌前病变、结直肠癌、腺瘤性息肉、其他；正常结直肠黏膜 不算高风险 */
  var SCREENING_HIGH_RISK = {
    lungResult: ['阳性结节', '疑似肺癌'],
    colonoscopyResult: ['息肉/疑似癌', '炎症性肠病', '其他病变'],
    colorectalPathology: ['癌前病变', '结直肠癌（含神经内分泌瘤）', '腺瘤性息肉', '其他']
  };
  /* 任一筛查结果字段命中高风险值即视为筛查高风险 */
  function isScreeningHighRisk(r) {
    return Object.keys(SCREENING_HIGH_RISK).some(function (k) {
      return (SCREENING_HIGH_RISK[k] || []).indexOf(r[k]) >= 0;
    });
  }

  var FIELD_MAP = {};
  FIELDS.forEach(function (f) { FIELD_MAP[f.key] = f; });

  /* 字段别名：兼容 Excel/CSV 表头、平台导出命名与接口常见变体 */
  var ALIASES = {
    name: ['姓名', '受评人姓名', '人员姓名', 'name'],
    gender: ['性别', 'gender', 'sex'],
    age: ['年龄', '岁', 'age'],
    idCard: ['身份证号', '身份证号码', '身份证', 'idcard', 'id_card', 'idNo'],
    phone: ['手机号', '手机号码', '联系电话', 'phone', 'mobile'],
    assessmentNo: ['问卷评估编号', '评估编号', '问卷编号', 'assessmentNo', 'assessment_no'],
    assessmentTime: ['问卷评估时间', '评估时间', 'assessmentTime', 'assessment_time'],
    assessmentOrg: ['问卷评估机构', '评估机构', 'assessmentOrg', 'assessment_org'],
    cancerType: ['参与评估癌种', '评估癌种', '癌种', 'cancerType', 'cancer_type'],
    assessmentResult: ['评估结果', '问卷风险评估结果', 'assessmentResult', 'assessment_result'],
    screeningTime: ['筛查时间', 'screeningTime', 'screening_time'],
    screeningOrg: ['筛查机构', 'screeningOrg', 'screening_org'],
    lungResult: ['肺癌筛查结果', 'lungResult', 'lung_result'],
    colonoscopyResult: ['结肠镜结果', '结肠镜检查结果', 'colonoscopyResult', 'colonoscopy_result'],
    colorectalPathology: ['结直肠癌病理结果', '病理结果', 'colorectalPathology', 'colorectal_pathology']
  };
  var ALIAS_TO_KEY = {};
  Object.keys(ALIASES).forEach(function (k) {
    ALIASES[k].forEach(function (a) { ALIAS_TO_KEY[String(a).toLowerCase().replace(/\s+/g, '')] = k; });
  });

  /* 平台取值编码清单（序号 01–16，接口编码由双方另行确认，此处用清单序号占位） */
  var ENUM_CODE = {};
  var codeNo = 1;
  Object.keys(DOCKING_ENUMS).forEach(function (key) {
    DOCKING_ENUMS[key].forEach(function (v) {
      ENUM_CODE[key + '|' + v] = 'P' + String(codeNo++).padStart(2, '0');
    });
  });

  /* ---------- 对接数据字典：按类型区分的取值字典 ----------
   * 癌种 / 评估结果 / 评估方式 / 检查类型 各自成类，字典页按类型分组展示与维护。 */
  var DICT_TYPES = [
    { key: 'cancerType', label: '参与评估癌种', field: '参与评估癌种', values: ['肺癌', '结直肠癌'] },
    { key: 'assessmentResult', label: '评估结果', field: '评估结果', values: DOCKING_ENUMS.assessmentResult },
    { key: 'assessmentMode', label: '评估方式', field: '评估方式', values: ['问卷筛查'] },
    { key: 'examType', label: '检查类型', field: '检查类型', values: ['肺癌筛查', '结肠镜结果', '结直肠癌病理'] }
  ];
  var TYPE_PREFIX = { cancerType: 'CT', assessmentMode: 'AM', examType: 'EX' };
  var TYPE_CODE = {};
  DICT_TYPES.forEach(function (t) {
    t.values.forEach(function (v, i) {
      var k = t.key + '|' + v;
      TYPE_CODE[k] = t.key === 'assessmentResult' ? ENUM_CODE[k] : TYPE_PREFIX[t.key] + '-' + String(i + 1).padStart(2, '0');
    });
  });

  /* ---------- 通用工具 ---------- */
  function pad(n, len) { return String(n).padStart(len || 2, '0'); }
  function nowIso() { return new Date().toISOString(); }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    var s = String(iso).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + ' 00:00';
    var d = new Date(s);
    if (isNaN(d.getTime())) return s;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtPercent(ratio, digits) {
    if (!isFinite(ratio)) return '—';
    return (ratio * 100).toFixed(digits == null ? 1 : digits) + '%';
  }
  function ageFromIdCard(idCard) {
    var s = String(idCard || '').trim();
    if (!/^\d{17}[\dXx]$/.test(s)) return '';
    var y = Number(s.slice(6, 10)), m = Number(s.slice(10, 12)), d = Number(s.slice(12, 14));
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return '';
    var now = new Date(), age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return age >= 0 && age < 130 ? age : '';
  }
  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function download(filename, content) {
    var blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(filename, headers, rows) {
    var lines = [headers.map(csvCell).join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); }));
    download(filename, lines.join('\r\n'));
  }

  /* ---------- 取值标准化 ---------- */
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s\u3000（）()·、，,+]+/g, ''); }
  function matchEnum(key, value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) return '';
    var list = DOCKING_ENUMS[key] || [];
    if (list.indexOf(s) >= 0) return s;
    var n = normKey(s);
    for (var i = 0; i < list.length; i++) if (normKey(list[i]) === n) return list[i];
    /* 常见同义表达归一到清单取值 */
    if (key === 'lungResult') {
      if (/非钙化结节均\s*<\s*6mm|非钙化结节Ⅰ类|非阳性/.test(s)) return list[0];
      if (/疑似肺癌|占位|疑癌/.test(s)) return list[2];
      if (/阳性结节|磨玻璃结节|结节/.test(s)) return list[1];
      if (/正常|未见异常/.test(s)) return list[4];
      if (/异常/.test(s)) return list[3];
    }
    if (key === 'colonoscopyResult') {
      if (/无异常|正常/.test(s)) return list[0];
      if (/息肉|疑似癌|腺瘤/.test(s)) return list[1];
      if (/炎症性肠病|溃疡性结肠炎|克罗恩/.test(s)) return list[2];
      if (/病变|异常/.test(s)) return list[3];
    }
    if (key === 'colorectalPathology') {
      if (/正常结直肠黏膜|正常黏膜/.test(s)) return list[0];
      if (/癌前病变|上皮内瘤变/.test(s)) return list[1];
      if (/结直肠癌|神经内分泌瘤|腺癌/.test(s)) return list[2];
      if (/腺瘤性息肉|腺瘤/.test(s)) return list[3];
      if (s === '其他' || /其他/.test(s)) return list[4];
    }
    return s;
  }
  function normalizeRec(raw, idx) {
    var r = {};
    FIELDS.forEach(function (f) { r[f.key] = raw[f.key] == null ? '' : String(raw[f.key]).trim(); });
    if (!r.assessmentNo) {
      r.assessmentNo = (DB && Array.isArray(DB.records))
        ? nextSeqNo('ASSESS-', 5)
        : 'ASSESS-' + String((idx || 0) + 1).padStart(5, '0');
    }
    r.gender = /男/.test(r.gender) ? '男' : (/女/.test(r.gender) ? '女' : r.gender);
    r.age = r.age === '' ? (ageFromIdCard(r.idCard) || '') : String(Number(r.age) || '').trim();
    r.assessmentTime = r.assessmentTime ? fmtDateTime(r.assessmentTime) : '';
    r.screeningTime = r.screeningTime ? fmtDateTime(r.screeningTime) : '';
    r.assessmentResult = matchEnum('assessmentResult', r.assessmentResult);
    r.lungResult = matchEnum('lungResult', r.lungResult);
    r.colonoscopyResult = matchEnum('colonoscopyResult', r.colonoscopyResult);
    r.colorectalPathology = matchEnum('colorectalPathology', r.colorectalPathology);
    r.createdAt = raw.createdAt || nowIso();
    r.updatedAt = raw.updatedAt || '';
    r.updatedBy = raw.updatedBy || '';
    /* 评估结果修正留痕：修改人、修改时间及历次修正记录 */
    r.assessmentResultEditedBy = raw.assessmentResultEditedBy || '';
    r.assessmentResultEditedAt = raw.assessmentResultEditedAt || '';
    r.assessmentResultChangeLog = Array.isArray(raw.assessmentResultChangeLog) ? raw.assessmentResultChangeLog : [];
    return r;
  }
  /* 标题行 → 15 字段映射；返回 { map, missing } */
  function detectColumns(headers) {
    var map = {}, missing = [];
    (headers || []).forEach(function (h, i) {
      var k = ALIAS_TO_KEY[String(h || '').toLowerCase().replace(/\s+/g, '')];
      if (k && map[k] == null) map[k] = i;
    });
    FIELDS.forEach(function (f) { if (map[f.key] == null) missing.push(f.label); });
    return { map: map, missing: missing };
  }
  /* 解析 CSV（含引号、逗号、换行） */
  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    var s = String(text || '').replace(/^\uFEFF/, '');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) {
        if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\r') { /* skip */ }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  /* 把二维数组（CSV/Excel）转为平台记录，返回 { records, missing, skipped } */
  function parseTable(rows) {
    if (!rows || rows.length < 2) return { records: [], missing: FIELDS.map(function (f) { return f.label; }), skipped: 0 };
    var det = detectColumns(rows[0]);
    var recs = [], skipped = 0;
    for (var i = 1; i < rows.length; i++) {
      var line = rows[i];
      if (!line || !line.some(function (c) { return String(c || '').trim(); })) continue;
      var raw = {};
      FIELDS.forEach(function (f) { raw[f.key] = det.map[f.key] != null ? line[det.map[f.key]] : ''; });
      if (!raw.name && !raw.idCard && !raw.assessmentNo) { skipped++; continue; }
      if (!String(raw.assessmentNo || '').trim()) {
        raw.assessmentNo = nextSeqNo('ASSESS-', 5, recs.map(function (x) { return x.assessmentNo; }));
      }
      recs.push(normalizeRec(raw, recs.length));
    }
    return { records: recs, missing: det.missing, skipped: skipped };
  }

  /* ---------- 演示数据（严格限于 15 字段，覆盖 16 个取值） ---------- */
  function iso(day, hh, mm) { return '2026-12-' + pad(day) + ' ' + pad(hh) + ':' + pad(mm); }
  function buildSeed() {
    var data = [
      { name: '张桂英', gender: '女', age: 70, idCard: '360102195608120028', phone: '13807910001',
        assessmentNo: 'Q2026120001', assessmentTime: iso(10, 1, 20), assessmentOrg: '南昌市东湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(16, 2, 0),
        screeningOrg: '南昌市第一医院', lungResult: '阳性结节', colonoscopyResult: '', colorectalPathology: '' },
      { name: '李建国', gender: '男', age: 74, idCard: '360103195203154519', phone: '13807910011',
        assessmentNo: 'Q2026120002', assessmentTime: iso(10, 2, 5), assessmentOrg: '南昌市东湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(17, 2, 30),
        screeningOrg: '南昌市第一医院', lungResult: '非阳性结节（非钙化结节均<6mm + 非钙化结节Ⅰ类）', colonoscopyResult: '', colorectalPathology: '' },
      { name: '王秀兰', gender: '女', age: 58, idCard: '360104196809220046', phone: '13807910021',
        assessmentNo: 'Q2026120003', assessmentTime: iso(11, 1, 30), assessmentOrg: '南昌市西湖区社区卫生服务中心',
        cancerType: '结直肠癌', assessmentResult: '非高危', screeningTime: '', screeningOrg: '',
        lungResult: '', colonoscopyResult: '', colorectalPathology: '' },
      { name: '陈志强', gender: '男', age: 66, idCard: '360105196011083317', phone: '13807910031',
        assessmentNo: 'Q2026120004', assessmentTime: iso(11, 3, 15), assessmentOrg: '南昌市西湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(18, 3, 0),
        screeningOrg: '江西省肿瘤医院', lungResult: '疑似肺癌', colonoscopyResult: '', colorectalPathology: '' },
      { name: '刘美华', gender: '女', age: 52, idCard: '360102197405166624', phone: '13807910041',
        assessmentNo: 'Q2026120005', assessmentTime: iso(12, 1, 10), assessmentOrg: '南昌市青云谱区社区卫生服务中心',
        cancerType: '结直肠癌', assessmentResult: '高危', screeningTime: iso(19, 1, 0),
        screeningOrg: '南昌市第二医院', lungResult: '', colonoscopyResult: '息肉/疑似癌', colorectalPathology: '腺瘤性息肉' },
      { name: '赵德明', gender: '男', age: 67, idCard: '360103195909271111', phone: '13807910051',
        assessmentNo: 'Q2026120006', assessmentTime: iso(12, 2, 40), assessmentOrg: '南昌市青云谱区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(19, 3, 0),
        screeningOrg: '南昌市第一医院', lungResult: '正常', colonoscopyResult: '', colorectalPathology: '' },
      { name: '周春梅', gender: '女', age: 49, idCard: '360104197712034428', phone: '13807910061',
        assessmentNo: 'Q2026120007', assessmentTime: iso(13, 1, 0), assessmentOrg: '南昌市青山湖区社区卫生服务中心',
        cancerType: '结直肠癌', assessmentResult: '高危', screeningTime: iso(20, 1, 30),
        screeningOrg: '南昌市第二医院', lungResult: '', colonoscopyResult: '炎症性肠病', colorectalPathology: '癌前病变' },
      { name: '吴国华', gender: '男', age: 75, idCard: '360105195107202213', phone: '13807910071',
        assessmentNo: 'Q2026120008', assessmentTime: iso(13, 3, 25), assessmentOrg: '南昌市青山湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(20, 3, 20),
        screeningOrg: '江西省肿瘤医院', lungResult: '其他异常', colonoscopyResult: '', colorectalPathology: '' },
      { name: '孙丽萍', gender: '女', age: 55, idCard: '360102197102188829', phone: '13807910081',
        assessmentNo: 'Q2026120009', assessmentTime: iso(14, 1, 40), assessmentOrg: '南昌市东湖区社区卫生服务中心',
        cancerType: '结直肠癌', assessmentResult: '高危', screeningTime: iso(21, 2, 10),
        screeningOrg: '南昌市第二医院', lungResult: '', colonoscopyResult: '镜下无异常', colorectalPathology: '正常结直肠黏膜' },
      { name: '黄文斌', gender: '男', age: 61, idCard: '360103196509304417', phone: '13807910091',
        assessmentNo: 'Q2026120010', assessmentTime: iso(14, 3, 50), assessmentOrg: '南昌市西湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '高危', screeningTime: iso(21, 4, 0),
        screeningOrg: '江西省肿瘤医院', lungResult: '阳性结节', colonoscopyResult: '其他病变', colorectalPathology: '结直肠癌（含神经内分泌瘤）' },
      { name: '徐兰芳', gender: '女', age: 63, idCard: '360104196304057723', phone: '13807910101',
        assessmentNo: 'Q2026120011', assessmentTime: iso(15, 1, 15), assessmentOrg: '南昌市青云谱区社区卫生服务中心',
        cancerType: '结直肠癌', assessmentResult: '高危', screeningTime: iso(22, 2, 0),
        screeningOrg: '南昌市第二医院', lungResult: '', colonoscopyResult: '息肉/疑似癌', colorectalPathology: '其他' },
      { name: '胡志明', gender: '男', age: 59, idCard: '360105196708111234', phone: '13807910111',
        assessmentNo: 'Q2026120012', assessmentTime: iso(15, 2, 45), assessmentOrg: '南昌市青山湖区社区卫生服务中心',
        cancerType: '肺癌', assessmentResult: '非高危', screeningTime: '', screeningOrg: '',
        lungResult: '', colonoscopyResult: '', colorectalPathology: '' }
    ];
    return { records: data.map(function (d, i) { return normalizeRec(d, i); }), ui: { role: '系统管理员' } };
  }

  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.records)) {
          d.ui = d.ui || { role: '系统管理员' };
          d.records.forEach(function (r, i) { d.records[i] = normalizeRec(r, i); });
          return d;
        }
      }
    } catch (e) { /* 损坏则重建 */ }
    return buildSeed();
  }
  var DB = load();
  function nextSeqNo(prefix, width, extraTaken) {
    var used = {}, max = 0;
    function take(no) {
      used[no] = true;
      if (no.indexOf(prefix) === 0 && /^\d+$/.test(no.slice(prefix.length))) {
        max = Math.max(max, Number(no.slice(prefix.length)));
      }
    }
    DB.records.forEach(function (rec) { take(String(rec.assessmentNo || '')); });
    (extraTaken || []).forEach(function (no) { take(String(no || '')); });
    var seq = max + 1;
    while (used[prefix + String(seq).padStart(width, '0')]) seq++;
    return prefix + String(seq).padStart(width, '0');
  }
  function save() {
    var ok = false;
    try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); ok = true; }
    catch (e) { try { console.warn('[xc2] 存储写入失败', e); } catch (e2) {} }
    /* 与人群纳管与分组质控联动：高风险管理池变更后自动同步进纳管池（PGCD 未加载时跳过） */
    if (ok && typeof window !== 'undefined' && window.PGCD && typeof window.PGCD.syncFromScreeningCenter === 'function') {
      try { window.PGCD.syncFromScreeningCenter(); } catch (e3) {}
    }
    return ok;
  }
  function upsertRecord(r) {
    var i = DB.records.findIndex(function (x) { return x.assessmentNo === r.assessmentNo; });
    var old = i >= 0 ? DB.records[i] : null;
    var screeningKeys = ['screeningTime', 'screeningOrg', 'lungResult', 'colonoscopyResult', 'colorectalPathology'];
    var screeningChanged = !old || screeningKeys.some(function (k) { return String(old[k] || '') !== String(r[k] || ''); });
    /* 重新导入/覆盖记录时保留已有的评估结果修正留痕 */
    if (old) {
      if ((!Array.isArray(r.assessmentResultChangeLog) || !r.assessmentResultChangeLog.length) &&
          Array.isArray(old.assessmentResultChangeLog) && old.assessmentResultChangeLog.length) {
        r.assessmentResultChangeLog = old.assessmentResultChangeLog;
      }
      if (!r.assessmentResultEditedBy) r.assessmentResultEditedBy = old.assessmentResultEditedBy || '';
      if (!r.assessmentResultEditedAt) r.assessmentResultEditedAt = old.assessmentResultEditedAt || '';
    }
    if (i >= 0) DB.records[i] = r; else DB.records.push(r);
    save();
    if (screeningChanged && typeof window.xc2ExamReset === 'function') {
      try { window.xc2ExamReset(r.assessmentNo); } catch (e) {}
    }
  }
  function removeRecord(no) {
    var i = DB.records.findIndex(function (x) { return x.assessmentNo === no; });
    if (i >= 0) DB.records.splice(i, 1);
    save();
  }

  /* ---------- 统计口径（仅用清单字段） ---------- */
  function screeningStage(r) {
    if (r.screeningTime || r.screeningOrg) return '已筛查';
    if (r.assessmentResult === '高危') return '待筛查';
    return '未筛查';
  }
  /* 癌种对应结果字段命中「阳性/疑似/癌/病变/息肉/异常」视为需关注 */
  function isPositiveFinding(r) {
    var v = r.cancerType === '结直肠癌'
      ? [r.colonoscopyResult, r.colorectalPathology]
      : [r.lungResult];
    return v.some(function (s) {
      if (!s) return false;
      if (/正常|镜下无异常|非阳性/.test(s)) return false;
      return /阳性|疑似|癌|病变|息肉|异常/.test(s);
    });
  }
  function positiveCount() { return DB.records.filter(isPositiveFinding).length; }
  function screenedCount() { return DB.records.filter(function (r) { return screeningStage(r) === '已筛查'; }).length; }

  function syncRoleFromShell() {
    if (typeof window.wbRoleDef !== 'function') return '';
    var def = null;
    try { def = window.wbRoleDef(); } catch (e) { return ''; }
    if (!def) return '';
    var role = def.role === 'admin' ? '系统管理员'
      : def.role === 'hospital' ? '筛查机构'
        : def.role === 'registry' ? (def.level === 'county' ? '登记处 · 县级' : '登记处 · 市级') : '';
    if (!role) return '';
    DB.ui = DB.ui || {};
    if (DB.ui.role !== role) { DB.ui.role = role; save(); }
    return role;
  }
  syncRoleFromShell();

  window.XC2 = {
    E: E, db: DB, save: save, load: load,
    FIELDS: FIELDS, FIELD_MAP: FIELD_MAP, DOCKING_ENUMS: DOCKING_ENUMS, ENUM_CODE: ENUM_CODE, ALIASES: ALIASES,
    DICT_TYPES: DICT_TYPES, TYPE_CODE: TYPE_CODE,
    hasScreeningRecord: hasScreeningRecord, SCREENING_HIGH_RISK: SCREENING_HIGH_RISK, isScreeningHighRisk: isScreeningHighRisk,
    detectColumns: detectColumns, parseCsv: parseCsv, parseTable: parseTable, normalizeRec: normalizeRec, matchEnum: matchEnum,
    ageFromIdCard: ageFromIdCard, fmtDateTime: fmtDateTime, fmtPercent: fmtPercent, nowIso: nowIso, newId: newId, toCsv: toCsv,
    upsertRecord: upsertRecord, removeRecord: removeRecord, nextSeqNo: nextSeqNo, syncRoleFromShell: syncRoleFromShell,
    screeningStage: screeningStage, isPositiveFinding: isPositiveFinding, positiveCount: positiveCount, screenedCount: screenedCount,
    perm: function () { return { exportAll: true, asm: true }; },
    role: function () { return (DB.ui && DB.ui.role) || '系统管理员'; },
    setRole: function (r) { DB.ui = DB.ui || {}; DB.ui.role = r; save(); },
    resetData: function () { DB.records.length = 0; DB.ui = DB.ui || {}; DB.ui.demoCleared = true; save(); }
  };
})();
