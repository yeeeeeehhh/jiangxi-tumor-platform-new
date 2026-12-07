/* quality-score.js — 单卡数据质量评分（报告卡 ▸ 批量登记）
   分数区间与校验状态硬绑定：
     通过  81–100
     警告  60–79
     阻断  0–59
   具体得分随问题条数下降（问题越多，数据完整性越差，分数越低）。
   对外：scoreCard(card) / scoreHis(r) / qsScoreCell(r) / qsEntryScoreBanner(card) / qualityGate(r) */
(function () {
  'use strict';

  /* 阈值来源：dictionary-management.js 的 window.dictQualitySingle（缺失时用内置默认） */
  function conf(key, def) {
    try {
      var q = window.dictQualitySingle || {};
      return q[key] !== undefined && q[key] !== null ? q[key] : def;
    } catch (e) { return def; }
  }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
      + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  /* 空值判定；字段在对象上不存在（undefined）视为「本卡没有该字段」，由各规则自行决定是否检查 */
  function empty(v) { return v === null || String(v).trim() === '' || String(v).trim() === '-'; }
  function has(c, k) { return Object.prototype.hasOwnProperty.call(c, k) && c[k] !== undefined; }
  function days(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }
  function idChecksum(id) {
    if (!/^\d{17}[\dXx]$/.test(id)) return false;
    var w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2], codes = '10X98765432', sum = 0;
    for (var i = 0; i < 17; i++) sum += parseInt(id[i], 10) * w[i];
    return codes[sum % 11] === id[17].toUpperCase();
  }

  /* 规则表：test 返回 true = 命中该问题。severity: 'fatal'（阻断）| 'warn'（警告） */
  var QS_RULES = [
    { rule: 'C1', severity: 'fatal', field: 'idNo', basis: '国家肿瘤登记报告卡必填项', msg: '身份证号缺失',
      test: function (c) { return has(c, 'idNo') && empty(c.idNo); } },
    { rule: 'C2', severity: 'fatal', field: 'diagnosisDate', basis: '国家肿瘤登记报告卡必填项', msg: '确诊日期缺失',
      test: function (c) { return has(c, 'diagnosisDate') && empty(c.diagnosisDate); } },
    { rule: 'C3', severity: 'fatal', field: 'icd10', basis: '肿瘤登记关键编码（ICD-10 发病部位码）必填', msg: 'ICD10 编码缺失',
      test: function (c) { return has(c, 'icd10') && empty(c.icd10); } },
    { rule: 'C4', severity: 'fatal', field: 'deathda', basis: '随访逻辑一致性', msg: '死亡逻辑矛盾（死亡日期早于确诊日期，或状态存活却有死因）',
      test: function (c) {
        if (has(c, 'deathda') && !empty(c.deathda) && !empty(c.diagnosisDate) && days(c.diagnosisDate, c.deathda) < 0) return true;
        return has(c, 'state') && c.state === '存活' && has(c, 'caus') && !empty(c.caus);
      } },
    { rule: 'C5', severity: 'warn', field: 'idNo', basis: 'GB 11643-1999 校验位算法', msg: '身份证号校验位不符',
      test: function (c) { return has(c, 'idNo') && !empty(c.idNo) && !idChecksum(c.idNo); } },
    { rule: 'C6', severity: 'warn', field: 'sex', basis: '性别与病种匹配规则', msg: '性别与发病部位不符',
      test: function (c) {
        var s = c.sex, t = c.site || '';
        if (s === '男' && ['宫颈', '子宫', '卵巢', '乳腺', '阴道', '外阴'].some(function (k) { return t.indexOf(k) >= 0; })) return true;
        if (s === '女' && ['前列腺', '睾丸', '阴茎'].some(function (k) { return t.indexOf(k) >= 0; })) return true;
        return false;
      } },
    { rule: 'C7', severity: 'warn', field: 'birth', basis: '日期逻辑校验', msg: '确诊日期早于出生日期',
      test: function (c) { return has(c, 'birth') && has(c, 'diagnosisDate') && !empty(c.birth) && !empty(c.diagnosisDate) && days(c.birth, c.diagnosisDate) < 0; } },
    { rule: 'C8', severity: 'warn', field: 'age', basis: '年龄合理区间（0~110）', msg: '年龄越界（<0 或 >110）',
      test: function (c) {
        if (has(c, 'age') && !empty(c.age)) return !(+c.age >= 0 && +c.age <= 110);
        if (has(c, 'birth') && has(c, 'diagnosisDate') && !empty(c.birth) && !empty(c.diagnosisDate)) {
          var a = days(c.birth, c.diagnosisDate) / 365.25;
          return a < 0 || a > 110;
        }
        return false;
      } },
    { rule: 'C9', severity: 'warn', field: 'tnm', basis: '国家肿瘤登记质量考核：分期缺失', msg: 'TNM / 临床分期缺失',
      test: function (c) { return (has(c, 'tnm') || has(c, 'stage')) && empty(c.tnm) && empty(c.stage); } },
    { rule: 'C10', severity: 'warn', field: 'phone', basis: '国家肿瘤登记报告卡必填项', msg: '联系电话缺失',
      test: function (c) { return has(c, 'phone') && empty(c.phone); } },
    { rule: 'C11', severity: 'warn', field: 'household', basis: '国家肿瘤登记报告卡必填项', msg: '户籍地址缺失',
      test: function (c) { return has(c, 'household') && empty(c.household); } },
    { rule: 'C12', severity: 'warn', field: 'treatment', basis: '治疗信息完整性', msg: '治疗信息为空',
      test: function (c) { return has(c, 'treatment') && empty(c.treatment); } },
    { rule: 'C13', severity: 'warn', field: 'reportDate', basis: '迟报判定（单卡口径）', msg: '迟报（报告日期距确诊日期超过 ' + conf('lateDays', 30) + ' 天）',
      test: function (c) { return has(c, 'reportDate') && has(c, 'diagnosisDate') && !empty(c.reportDate) && !empty(c.diagnosisDate) && days(c.diagnosisDate, c.reportDate) > conf('lateDays', 30); } },
    { rule: 'C14', severity: 'warn', field: 'duplicate', basis: '重卡管理规范', msg: '疑似重卡未处置',
      test: function (c) { return has(c, 'duplicate') && c.duplicate === '疑似重卡'; } }
  ];

  /* 分数区间（硬性规定）：通过 81–100 / 警告 60–79 / 阻断 0–59 */
  var BAND = { passMin: 81, passMax: 100, warnMin: 60, warnMax: 79, blockMin: 0, blockMax: 59 };

  /* 参与完整性计算的字段：全部填写越齐，同区间内得分越高 */
  var FIELDS = ['name', 'idNo', 'sex', 'birth', 'age', 'nation', 'marriage', 'job', 'workUnit',
    'household', 'residence', 'site', 'subSite', 'pathology', 'behaviour', 'grade', 'basi',
    'stage', 'tnm', 'icd10', 'diagnosisDate', 'reportDate', 'reportUnit', 'doctor',
    'outpatientNo', 'inpatientNo', 'treatment', 'phone'];

  /* 数据完整性 0~1：字段填写率（缺失字段不计入分母） */
  function completeness(card) {
    if (!card) return 0;
    var total = 0, filled = 0;
    FIELDS.forEach(function (k) {
      if (!has(card, k)) return;
      total++;
      if (!empty(card[k])) filled++;
    });
    return total ? filled / total : 0;
  }

  /* 核心：任意卡对象 → {score, status, fatal, issues, scoredAt}
     status: '通过' | '警告' | '阻断'，与 score 区间一一对应；
     区间内具体分数由数据完整性决定（越完整分越高） */
  function scoreCard(card) {
    var issues = [], fatal = false;
    if (card) {
      QS_RULES.forEach(function (r) {
        if (r.test(card)) {
          issues.push({ rule: r.rule, severity: r.severity, field: r.field, message: r.msg, basis: r.basis });
          if (r.severity === 'fatal') fatal = true;
        }
      });
    }
    var warn = issues.length - (fatal ? issues.filter(function (i) { return i.severity === 'fatal'; }).length : 0);
    var ratio = completeness(card);
    var score, status;
    if (fatal) {
      score = BAND.blockMin + Math.round(ratio * (BAND.blockMax - BAND.blockMin));   // 0–59
      status = '阻断';
    } else if (warn > 0) {
      score = BAND.warnMin + Math.round(ratio * (BAND.warnMax - BAND.warnMin));      // 60–79
      status = '警告';
    } else {
      score = BAND.passMin + Math.round(ratio * (BAND.passMax - BAND.passMin));      // 81–100
      status = '通过';
    }
    return { score: score, status: status, fatal: fatal, issues: issues, scoredAt: nowStr() };
  }

  /* HIS 临时表行：计算并写回 r.qcResult，同时把校验状态同步成与分数一致（通过/警告/错误） */
  function scoreHis(r) {
    if (!r) return null;
    var q = scoreCard(r);
    r.qcResult = q;
    if (q.status === '阻断') r.validation = '错误';
    else if (q.status === '警告') r.validation = '警告';
    else r.validation = '通过';
    return q;
  }

  function scoreColor(score) {
    if (score > BAND.warnMax) return '#16a34a';
    if (score >= BAND.warnMin) return '#d97706';
    return '#dc2626';
  }

  /* 列表页单元格：只显示分数（同时把校验状态同步成与分数一致） */
  function qsScoreCell(r) {
    if (!r) return '-';
    var q = scoreHis(r);
    return '<span class="qs-cell" style="color:' + scoreColor(q.score) + ';font-weight:600">' + q.score + '</span>';
  }

  /* 编辑表单顶部：分数 + 逐条问题清单（不写等级字样） */
  function qsEntryScoreBanner(card) {
    var q = scoreCard(card);
    var list = q.issues.length
      ? '<ul class="qs-issue-list">' + q.issues.map(function (i) {
          return '<li><strong>' + i.rule + '</strong> ' + i.message
            + '<span class="qs-issue-basis">依据：' + i.basis + '</span></li>';
        }).join('') + '</ul>'
      : '<div class="qs-issue-none">无质量问题</div>';
    return '<div class="qs-banner">'
      + '<div class="qs-banner-score"><span class="qs-score-num" style="color:' + scoreColor(q.score) + '">' + q.score + '</span><span class="qs-score-unit">分</span></div>'
      + list
      + '</div>';
  }

  /* 上报门禁：分数 ≤ 80 或存在阻断项即拦截 */
  function qualityGate(r) {
    var q = r && r.qcResult ? r.qcResult : scoreCard(r);
    var reasons = [];
    if (q.fatal) reasons.push('存在阻断项（' + q.issues.filter(function (i) { return i.severity === 'fatal'; }).map(function (i) { return i.message; }).join('；') + '）');
    if (q.score <= 80) reasons.push('质量分 ' + q.score + ' 未超过 80 分');
    return { allowed: reasons.length === 0, reasons: reasons, qcResult: q };
  }

  /* 样式 */
  var st = document.createElement('style');
  st.textContent = [
    '.qs-cell{white-space:nowrap}',
    '.qs-banner{border:1px solid #d1e3f8;background:#f5f9ff;border-radius:8px;padding:12px 16px;margin-bottom:14px}',
    '.qs-banner-score{display:flex;align-items:baseline;gap:4px;margin-bottom:8px}',
    '.qs-score-num{font-size:28px;font-weight:700;line-height:1}',
    '.qs-score-unit{color:#667085;font-size:13px}',
    '.qs-issue-list{margin:0;padding-left:18px;font-size:13px;color:#344054;line-height:1.9}',
    '.qs-issue-basis{color:#98a2b3;font-size:12px;margin-left:8px}',
    '.qs-issue-none{font-size:13px;color:#16a34a}'
  ].join('');
  document.head.appendChild(st);

  /* 装载时给 HIS 临时表存量数据补一次评分 */
  function seed() {
    var list = null;
    try { list = (typeof hisRecords !== 'undefined') ? hisRecords : (window.hisRecords || null); } catch (e) { list = window.hisRecords || null; }
    if (list && list.length) list.forEach(scoreHis);
  }

  window.scoreCard = scoreCard;
  window.scoreHis = scoreHis;
  window.qsScoreCell = qsScoreCell;
  window.qsEntryScoreBanner = qsEntryScoreBanner;
  window.qualityGate = qualityGate;
  window.qsSeed = seed;

  try { seed(); } catch (e) { /* 静默：评分失败不影响页面其他功能 */ }
})();
