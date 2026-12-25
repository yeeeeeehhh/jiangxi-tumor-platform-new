/* ============================================================================
 * qc-badcard-pool.js — 登记质控对账 · 单一错卡池（2026-11-26）
 *
 * 业务定义：多元对账只放报错的卡；审核记录就是审这些错卡的记录。
 *   错卡 = 报告卡列表中校验状态为「警告 / 错误」的病例；
 *   干净卡（通过）不进本模块。
 *
 * 本文件是两个模块（registration-qc.js / multi-source-recon-log.js）共用的
 * 病例主数据源，必须最先加载：
 *   · badCards()   返回全部错卡（优先读宿主报告卡列表 window.reportCardListData，
 *                  列表未渲染或过滤后为空时回退内置镜像 BAD_CARD_MIRROR）
 *   · caseIdOf()   报告卡号 → 病例ID（JX-C + 报告卡号数字部分后 6 位，两侧共用同一规则）
 *   · isBad()      校验状态（可能是 HTML 徽章串）是否为 警告 / 错误
 *
 * BAD_CARD_MIRROR 与 app.html renderReportCardList 的 cardRows 同源同字段，
 * 只保留错卡（原 4 张 + 2026-12-21 新增 4 张 = 8 张），字段取两模块所需并集（birth/idNo/phone/pathology/inpatientNo 等）。
 * ========================================================================== */
(function () {
  'use strict';

  /* 报告卡状态是 HTML 徽章串，统一剥成纯文本再判定 */
  function plainStatus(s) {
    return String(s == null ? '' : s).replace(/<[^>]+>/g, '').trim();
  }
  function isBad(status) {
    return /警告|错误/.test(plainStatus(status));
  }
  function caseIdOf(cardId) {
    return 'JX-C' + String(cardId || '').replace(/\D/g, '').slice(-6);
  }

  /* 内置镜像：报告卡列表未渲染过时的同源兜底（与 app.html 的 cardRows 一致） */
  var BAD_CARD_MIRROR = [
    { id: 'JX-2026-000091', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234',
      phone: '13800000001', site: '肺', pathology: '鳞状细胞癌', icd10: 'C34.9', diagnosisDate: '2026-03-15',
      outpatientNo: 'MZ240501', inpatientNo: 'ZY240088', reportDate: '2026-06-15',
      reportUnit: '江西省肿瘤医院', region: '南昌市东湖区', checkStatus: '警告', auditStatus: '未核对' },
    { id: 'JX-2026-000093', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234',
      phone: '13800000001', site: '肺上叶', pathology: '鳞状细胞癌', icd10: 'C34.1', diagnosisDate: '2026-05-10',
      outpatientNo: 'MZ240734', inpatientNo: 'ZY240219', reportDate: '2026-06-10',
      reportUnit: '南昌市中心医院', region: '南昌市东湖区', checkStatus: '错误', auditStatus: '已核对' },
    { id: 'JX-2026-000118', name: '王强', sex: '男', birth: '1990-02-28', idNo: '360702199002283456',
      phone: '13600000001', site: '胃', pathology: '腺癌', icd10: 'C16.9', diagnosisDate: '2026-01-15',
      outpatientNo: 'MZ240120', inpatientNo: 'ZY240012', reportDate: '2026-01-20',
      reportUnit: '赣州市中心医院', region: '赣州市章贡区', checkStatus: '错误', auditStatus: '需复核' },
    { id: 'JX-2026-000133', name: '陈静', sex: '女', birth: '1985-03-25', idNo: '360102198503255678',
      phone: '13900000005', site: '结直肠', pathology: '腺癌', icd10: 'C18.9', diagnosisDate: '2026-03-20',
      outpatientNo: 'MZ240318', inpatientNo: 'ZY240140', reportDate: '2026-03-25',
      reportUnit: '江西省肿瘤医院', region: '南昌市东湖区', checkStatus: '警告', auditStatus: '未核对' },
    /* 2026-12-21：新增 4 张错卡（其中 141/145/158 无在途工单，错卡对账操作列显示「审核」） */
    { id: 'JX-2026-000141', name: '周建国', sex: '男', birth: '1958-11-06', idNo: '360103195811064512',
      phone: '13700000141', site: '食管', pathology: '鳞状细胞癌', icd10: 'C15.9', diagnosisDate: '2026-02-18',
      outpatientNo: 'MZ240901', inpatientNo: 'ZY240201', reportDate: '2026-06-18',
      reportUnit: '南昌大学第一附属医院', region: '南昌市西湖区', checkStatus: '警告', auditStatus: '未核对' },
    { id: 'JX-2026-000145', name: '黄丽华', sex: '女', birth: '1972-07-19', idNo: '360104197207194520',
      phone: '13700000145', site: '乳腺', pathology: '浸润性导管癌', icd10: 'C50.9', diagnosisDate: '2026-04-08',
      outpatientNo: 'MZ240915', inpatientNo: 'ZY240236', reportDate: '2026-06-19',
      reportUnit: '南昌市中心医院', region: '南昌市青云谱区', checkStatus: '错误', auditStatus: '需复核' },
    { id: 'JX-2026-000152', name: '李国平', sex: '男', birth: '1969-09-02', idNo: '360111196909024517',
      phone: '13700000152', site: '肝', pathology: '肝细胞癌', icd10: 'C22.0', diagnosisDate: '2026-04-21',
      outpatientNo: 'MZ240927', inpatientNo: 'ZY240255', reportDate: '2026-06-21',
      reportUnit: '南昌市中心医院', region: '南昌市青山湖区', checkStatus: '错误', auditStatus: '需复核' },
    { id: 'JX-2026-000158', name: '吴桂兰', sex: '女', birth: '1954-01-30', idNo: '360121195401304526',
      phone: '13700000158', site: '胃', pathology: '腺癌', icd10: 'C16.9', diagnosisDate: '2026-05-03',
      outpatientNo: 'MZ240938', inpatientNo: 'ZY240268', reportDate: '2026-06-22',
      reportUnit: '南昌县人民医院', region: '南昌市南昌县', checkStatus: '警告', auditStatus: '未核对' }
  ];

  function normalize(c) {
    return {
      caseId: caseIdOf(c.id),
      reportCardId: c.id,
      name: c.name || '—',
      gender: c.sex || '男',
      birth: c.birth || '',
      idNo: c.idNo || '',
      inpatientNo: c.inpatientNo || c.outpatientNo || '',
      outpatientNo: c.outpatientNo || '',
      org: c.reportUnit || '—',
      region: String(c.region || '').replace(/^[^/]*?市/, '') || '—',
      cancer: String(c.site || '—').replace(/^(肺上叶|肺下叶|肺)$/, '肺').replace(/^乳房$/, '乳腺'),
      site: c.site || '',
      pathology: c.pathology || '',
      icd10: c.icd10 || '',
      diagnosisDate: c.diagnosisDate || '',
      reportDate: c.reportDate || '',
      phone: c.phone || '',
      address: '江西省/' + (c.region || '') + '/',
      cardStatus: plainStatus(c.checkStatus),
      /* 报告卡的「审核状态」（未核对 / 已核对 / 需复核）——审核记录页新增的同名筛选读它 */
      auditStatus: plainStatus(c.auditStatus) || '未核对'
    };
  }

  function badCards() {
    var src = null;
    try {
      if (window.reportCardListData && window.reportCardListData.length) src = window.reportCardListData;
    } catch (e) { /* 报告卡列表还没渲染过 */ }
    var list = (src || BAD_CARD_MIRROR).filter(function (c) { return isBad(c.checkStatus); });
    /* 列表存在但一条错卡都没有时也回退镜像，避免错卡池空着让人以为功能坏了 */
    if (!list.length) list = BAD_CARD_MIRROR.slice();
    return list.map(normalize);
  }

  window.QC_POOL = {
    badCards: badCards,
    caseIdOf: caseIdOf,
    isBad: isBad,
    /* 当前错卡集合的 caseId 列表（快速判重用） */
    badCaseIds: function () {
      var out = {}, list = badCards();
      for (var i = 0; i < list.length; i++) out[list[i].caseId] = 1;
      return out;
    }
  };
})();
