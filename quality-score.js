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

  /* 编辑表单顶部：分数 + 逐条问题清单（不写等级字样）+ 质控日志入口 */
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
      + '<button type="button" class="qs-log-btn" onclick="qcLogOpen()" title="查看本卡的上传、修改时间与质量问题记录">质控日志</button>'
      + '</div>';
  }

  /* ---------- 质控日志：上传时间 / 修改时间 / 命中问题 ----------
     数据全部取自当前卡对象，不新增业务字段：
       uploadTime  解析入库时间（HIS 临时表行、批量导入行有；手工卡缺失显示「—」）
       reviewTime  最近一次审核/修改时刻（hisMarkReviewed 写入，未改过则为空）
       reviewer    最近一次修改人（账号 ID）
       error       解析/校验阶段写入的原始原因串（分号分隔）
       qcResult    本次评分命中的规则清单（scoreHis/qcScoreCell 写回） */
  function qcLogOf(card) {
    var c = card || {};
    /* 一律现场重算，保证与横幅上显示的那个分数、那份问题清单完全一致
       （编辑态 editCardData 是副本，带入了 phone / regionPath 等字段，
        沿用 r.qcResult 的旧分会出现横幅 53 分、日志 56 分这种自相矛盾） */
    var q = scoreCard(c);
    var raw = [];
    String(c.error || '').split(/[；;]/).forEach(function (s) { s = s.trim(); if (s) raw.push(s); });
    return {
      id: c.id !== undefined && c.id !== null ? String(c.id) : '',
      name: c.name || '',
      uploadTime: c.uploadTime || '',
      modifyTime: c.reviewTime || '',
      operator: c.reviewer || '',
      score: q.score,
      status: c.validation || q.status,
      issues: q.issues || [],
      raw: raw
    };
  }

  function qcLogEsc(v) {
    return String(v === undefined || v === null || v === '' ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* 打开弹窗：默认读当前编辑中的卡（window.editCardData），也可传对象 */
  function qcLogOpen(card) {
    var c = card || window.editCardData || null;
    if (!c) { if (typeof toast === 'function') toast('当前没有可查看的报告卡', 'error'); return; }
    var L = qcLogOf(c);
    var close = 'qcLogClose()';
    var rows = [
      ['上传时间', L.uploadTime || '—'],
      ['修改时间', L.modifyTime || '—（本次尚未保存）'],
      ['修改人', L.operator || '—'],
      ['当前质量分', L.score + ' 分（校验状态：' + (L.status || '—') + '）']
    ];
    /* 只列「日志错误」= 解析/校验阶段写进 r.error 的原文。
       质量分命中规则清单不在此重复展示（横幅上已有，且与原始错误口径不同，
       并列会出现「ICD10 编号为空 / ICD10 编码缺失」这类同一件事写两遍的效果）。 */
    var rawHtml = L.raw.length
      ? '<ul class="qclog-list">' + L.raw.map(function (t) {
          return '<li>' + qcLogEsc(t) + '</li>';
        }).join('') + '</ul>'
      : '<div class="qclog-none">无解析阶段错误记录</div>';
    var old = document.querySelector('.qclog-overlay');
    if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'qclog-overlay';
    box.innerHTML = '<div class="qclog-box">'
      + '<div class="qclog-head"><span>质控日志</span><span class="qclog-close" onclick="' + close + '">×</span></div>'
      + '<div class="qclog-body">'
      + '<div class="qclog-title">报告卡 ' + qcLogEsc(L.id || '—') + (L.name ? '　' + qcLogEsc(L.name) : '') + '</div>'
      + '<table class="qclog-meta">' + rows.map(function (r) {
          return '<tr><th>' + r[0] + '</th><td>' + qcLogEsc(r[1]) + '</td></tr>';
        }).join('') + '</table>'
      + '<div class="qclog-sub">日志错误（' + L.raw.length + ' 条）</div>' + rawHtml
      + '</div>'
      + '<div class="qclog-foot"><button type="button" class="btn btn-ghost btn-sm" onclick="' + close + '">关闭</button></div>'
      + '</div>';
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  function qcLogClose() {
    var el = document.querySelector('.qclog-overlay');
    if (el) el.remove();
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
    '.qs-banner{border:1px solid #d1e3f8;background:#f5f9ff;border-radius:8px;padding:12px 16px;margin-bottom:14px;position:relative;padding-right:112px}',
    '.qs-banner-score{display:flex;align-items:baseline;gap:4px;margin-bottom:8px}',
    '.qs-score-num{font-size:28px;font-weight:700;line-height:1}',
    '.qs-score-unit{color:#667085;font-size:13px}',
    '.qs-issue-list{margin:0;padding-left:18px;font-size:13px;color:#344054;line-height:1.9}',
    '.qs-issue-basis{color:#98a2b3;font-size:12px;margin-left:8px}',
    '.qs-issue-none{font-size:13px;color:#16a34a}',
    /* 质控日志入口：贴在横幅右侧，与分数/问题清单同一视觉块 */
    '.qs-log-btn{position:absolute;right:16px;top:14px;height:30px;padding:0 12px;border:1px solid #b6cbe6;background:#fff;color:#1d64c8;border-radius:4px;font-size:13px;cursor:pointer}',
    '.qs-log-btn:hover{background:#eaf2ff;border-color:#1d64c8}',
    /* 质控日志弹窗 */
    '.qclog-overlay{position:fixed;inset:0;background:rgba(15,23,42,.5);z-index:220;display:flex;align-items:center;justify-content:center;padding:20px}',
    '.qclog-box{background:#fff;border-radius:8px;width:640px;max-width:100%;max-height:82vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3)}',
    '.qclog-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid #e4e7ec;font-size:15px;font-weight:600;color:#1f2937}',
    '.qclog-close{cursor:pointer;color:#94a3b8;font-size:20px;line-height:1}',
    '.qclog-close:hover{color:#475569}',
    '.qclog-body{padding:16px 18px;overflow:auto;flex:1}',
    '.qclog-title{font-size:13px;color:#475569;margin-bottom:10px}',
    '.qclog-meta{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px}',
    '.qclog-meta th{width:96px;text-align:left;color:#64748b;font-weight:500;padding:6px 8px 6px 0;vertical-align:top;white-space:nowrap}',
    '.qclog-meta td{padding:6px 0;color:#1f2937;word-break:break-all}',
    '.qclog-sub{font-size:13px;font-weight:600;color:#344054;margin:16px 0 6px}',
    '.qclog-list{margin:0;padding-left:18px;font-size:13px;color:#344054;line-height:1.9}',
    '.qclog-basis{color:#98a2b3;font-size:12px;margin-left:8px}',
    '.qclog-none{font-size:13px;color:#16a34a}',
    '.qclog-foot{display:flex;justify-content:flex-end;padding:10px 18px;border-top:1px solid #e4e7ec;background:#f8fafc}'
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
  window.qcLogOf = qcLogOf;
  window.qcLogOpen = qcLogOpen;
  window.qcLogClose = qcLogClose;

  try { seed(); } catch (e) { /* 静默：评分失败不影响页面其他功能 */ }
})();
