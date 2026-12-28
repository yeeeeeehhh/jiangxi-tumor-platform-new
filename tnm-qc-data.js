/* ============================================================================
 * tnm-qc-data.js — TNM分期质控 · 数据层（window.TQD）
 *
 * 对照《TNM分期质控》3 张信息表 / 23 个功能点：
 *   1) TNM分期主记录 {分期ID, 患者ID, 就诊事件ID, 癌种, TNM组合码, AJCC版本,
 *      分期依据, 淋巴结转移数, 远处转移部位, 诊断日期, 评估日期, 评估人,
 *      质控状态, 责任人}
 *      → N1 logicCheck / N2 scoreOf / N3 findRecords / N4 pendingRows
 *        N5 comboCheck / N6 写操作自动降级 + 错误自动纠正 + 通知留痕
 *   2) 分期佐证材料索引 {佐证ID, 分期ID, 类型(影像|病理), 报告号, 报告类型,
 *      上传时间, 内容摘要, 摘要来源}
 *      → Z1/Z2 bindEvidence / Z3 updateSummary / Z4 evidenceTimeCheck
 *        Z5 missingEvidence / Z6 evidencesOf / Z7 removeEvidence / Z8 evidenceRows
 *   3) TNM分期模板配置 {模板ID, 名称, 癌种, 版本, AJCC版本, T/N/M规则,
 *      T/N/M规则, 状态} + 模板执行日志
 *      → M1 saveTemplate / M2-4 tRules|nRules|mRules / M5 toggleTemplate
 *        M6 tplLogs·tplLogReport / M7 templateById / M8 templateRows
 *
 * 纯前端原型：localStorage（jx.tq.*.v1），schema 不符整组重播种。
 * TNM 主记录只存 tnmCode 一个字段，T/N/M 分项由 parseTnm() 单源派生。
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具 ==================== */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function now() { var d = new Date(); return dateStr(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function today() { return dateStr(new Date()); }
  function addDays(ds, n) { var d = new Date(String(ds).replace(/-/g, '/') + ' 00:00:00'); d.setDate(d.getDate() + n); return dateStr(d); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* 日期差（天）：b - a */
  function dayDiff(a, b) {
    if (!a || !b) return null;
    var da = new Date(String(a).replace(/-/g, '/').replace('T', ' ').slice(0, 10));
    var db = new Date(String(b).replace(/-/g, '/').replace('T', ' ').slice(0, 10));
    if (isNaN(da.getTime()) || isNaN(db.getTime())) return null;
    return Math.round((db - da) / 86400000);
  }

  /* ==================== localStorage ==================== */
  var SCHEMA = 4;   /* 4：模板新增分期体系/生效年度/适用指标（服务 NQ-01/NQ-03）；3：病案号 mrn */
  var K = {
    meta: 'jx.tq.meta.v1', records: 'jx.tq.records.v1', evidences: 'jx.tq.evidences.v1',
    templates: 'jx.tq.templates.v1', logs: 'jx.tq.logs.v1', tpllogs: 'jx.tq.tpllogs.v1'
  };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }

  /* ==================== 枚举 ==================== */
  var CANCERS = ['肺', '乳腺', '结直肠', '胃', '肝', '宫颈'];
  var AJCC_VERSIONS = ['第8版', '第7版'];
  var BASIS_TYPES = ['临床', '病理', '影像+病理'];
  var QC_STATES = ['待质控', '需重新审核', '校验通过'];
  var TPL_STATES = ['启用', '停用'];
  var EVIDENCE_TYPES = ['影像', '病理'];
  var REPORT_TYPES = { '影像': ['CT', 'MRI', 'PET-CT'], '病理': ['病理切片', '免疫组化'] };
  /* N5 第一道闸：TNM 组合码结构（前缀 + T + N + M，含 AJCC 常用分项符；i 忼前缀大小写） */
  var TNM_RE = /^([cp])t(is|[0-4][a-h]?)n([0-3][a-c]?)m([01][a-b]?)$/i;
  var DEFAULT_WINDOW = 30;   /* Z4 佐证时间窗缺省（天） */
  var ACTOR = 'TNM质控员（演示账号）';
  var FIELD_CN = {
    patientId: '患者ID', visitId: '就诊事件ID', cancerType: '癌种', tnmCode: 'TNM组合码',
    ajccVersion: 'AJCC版本', basisType: '分期依据', lymphNodes: '淋巴结转移数',
    metastasis: '远处转移部位', diagDate: '诊断日期', assessedAt: '评估日期', assessor: '评估人'
  };

  /* ==================== 种子：TNM分期主记录（14 条，覆盖三类状态与各类埋点） ==================== */
  function mkRecord(r) {
    return {
      id: r.id, patientId: r.patientId, visitId: r.visitId, mrn: r.mrn || '', cancerType: r.cancerType,
      tnmCode: r.tnmCode, ajccVersion: r.ajccVersion || '第8版', basisType: r.basisType || '临床',
      lymphNodes: r.lymphNodes == null ? '' : r.lymphNodes, metastasis: r.metastasis || '',
      diagDate: r.diagDate, assessedAt: r.assessedAt, assessor: r.assessor,
      status: r.status || '待质控', responsible: r.responsible || ''
    };
  }
  var seedRecords = [
    /* 标准记录：逻辑/编码/依据全通过（复校可通过） */
    { id: 'TNM-20260928-01', mrn: 'MRN9949040', patientId: 'P-31001', visitId: 'V-31001-01', cancerType: '肺', tnmCode: 'cT1bN0M0', basisType: '病理', lymphNodes: 0, diagDate: '2026-09-28', assessedAt: '2026-10-12', assessor: '影像科·刘医师' },
    /* L1 错误：N1 阳性但未填淋巴结转移数（用户点名示例）→ 已标记需重新审核 */
    { id: 'TNM-20261015-01', mrn: 'MRN6987172', patientId: 'P-31002', visitId: 'V-31002-01', cancerType: '乳腺', tnmCode: 'pT2N1M0', basisType: '影像+病理', lymphNodes: '', diagDate: '2026-10-02', assessedAt: '2026-10-15', assessor: '病理科·黄医师', status: '需重新审核', responsible: '李主任' },
    /* L2 错误（M1 无转移部位）+ L5 提示（临床依据无影像佐证）+ Z5 缺失预警 */
    { id: 'TNM-20261018-01', mrn: 'MRN2835072', patientId: 'P-31003', visitId: 'V-31003-01', cancerType: '结直肠', tnmCode: 'cT3N2aM1', basisType: '临床', lymphNodes: 3, diagDate: '2026-10-05', assessedAt: '2026-10-18', assessor: '肿瘤内科·周医师' },
    /* N5 无效编码：T7 不可能存在 */
    { id: 'TNM-20260902-01', mrn: 'MRN7618256', patientId: 'P-31004', visitId: 'V-31004-01', cancerType: '胃', tnmCode: 'cT7N1M0', basisType: '病理', lymphNodes: 2, diagDate: '2026-08-20', assessedAt: '2026-09-02', assessor: '病理科·陈医师' },
    /* Z4 时间倒置（病理上传早于诊断 40 天，超窗）+ AJCC 版本不一致（第7版 vs 模板第8版） */
    { id: 'TNM-20260915-01', mrn: 'MRN4773184', patientId: 'P-31005', visitId: 'V-31005-01', cancerType: '肝', tnmCode: 'pT2aN0M0', ajccVersion: '第7版', basisType: '病理', lymphNodes: 0, diagDate: '2026-09-10', assessedAt: '2026-09-15', assessor: '病理科·吴医师' },
    /* 标准记录（已校验通过） */
    { id: 'TNM-20261020-01', mrn: 'MRN1243018', patientId: 'P-31006', visitId: 'V-31006-01', cancerType: '宫颈', tnmCode: 'cT2bN1M0', basisType: '病理', lymphNodes: 2, diagDate: '2026-10-08', assessedAt: '2026-10-20', assessor: '影像科·郑医师', status: '校验通过' },
    /* L6 警告：评估日期早于诊断日期 */
    { id: 'TNM-20261006-01', patientId: 'P-31007', visitId: 'V-31007-01', cancerType: '肺', tnmCode: 'cT4N2M0', basisType: '影像+病理', lymphNodes: 4, diagDate: '2026-10-18', assessedAt: '2026-10-06', assessor: '影像科·刘医师' },
    /* 标准记录（已校验通过）+ 佐证重复绑定（EV-0013 与 EV-0011 同报告号，Z7 删除演示） */
    { id: 'TNM-20261025-01', mrn: 'MRN8626382', patientId: 'P-31008', visitId: 'V-31008-01', cancerType: '乳腺', tnmCode: 'pT1cN0M1', basisType: '影像+病理', lymphNodes: 0, metastasis: '骨转移（L2 椎体）', diagDate: '2026-10-13', assessedAt: '2026-10-25', assessor: '病理科·孙医师', status: '校验通过' },
    /* L4 警告（病理依据无病理佐证）+ AJCC 版本不一致（第7版）+ Z5 缺失预警 */
    { id: 'TNM-20261030-01', patientId: 'P-31009', visitId: 'V-31009-01', cancerType: '结直肠', tnmCode: 'cT2N3M0', ajccVersion: '第7版', basisType: '病理', lymphNodes: 6, diagDate: '2026-10-17', assessedAt: '2026-10-30', assessor: '肿瘤内科·刘医师' },
    /* L1 错误：N1 阳性但淋巴结转移数记录为 0 → 已标记需重新审核 */
    { id: 'TNM-20261101-01', patientId: 'P-31010', visitId: 'V-31010-01', cancerType: '肝', tnmCode: 'cT3N1M0', basisType: '影像+病理', lymphNodes: 0, diagDate: '2026-10-20', assessedAt: '2026-11-01', assessor: '影像科·黄医师', status: '需重新审核', responsible: '王主任' },
    /* 佐证摘要缺失（EV-0016，Z3 补录演示） */
    { id: 'TNM-20261103-01', patientId: 'P-31011', visitId: 'V-31011-01', cancerType: '胃', tnmCode: 'pT1bN0M0', basisType: '病理', lymphNodes: 0, diagDate: '2026-10-22', assessedAt: '2026-11-03', assessor: '病理科·陈医师' },
    /* N5 缺分项：组合码缺 M 分项（cT2N0）+ L5 提示 + Z5 */
    { id: 'TNM-20261105-01', patientId: 'P-31012', visitId: 'V-31012-01', cancerType: '宫颈', tnmCode: 'cT2N0', basisType: '临床', diagDate: '2026-10-25', assessedAt: '2026-11-05', assessor: '妇科·周医师' },
    /* 同一患者第二条分期（N3 按患者ID查询返回多条）→ 已标记需重新审核 */
    { id: 'TNM-20261022-01', mrn: 'MRN4403696', patientId: 'P-31001', visitId: 'V-31001-02', cancerType: '肺', tnmCode: 'pT3N0M0', basisType: '病理', lymphNodes: 0, diagDate: '2026-10-10', assessedAt: '2026-10-22', assessor: '病理科·刘医师', status: '需重新审核', responsible: '李主任' },
    /* Z4 超窗（影像上传早于诊断 240 天）+ AJCC 版本不一致（第7版） */
    { id: 'TNM-20261028-01', patientId: 'P-31002', visitId: 'V-31002-02', cancerType: '乳腺', tnmCode: 'cT2N0M0', ajccVersion: '第7版', basisType: '临床', lymphNodes: 0, diagDate: '2026-10-28', assessedAt: '2026-11-02', assessor: '肿瘤内科·黄医师' }
  ];

  /* ==================== 种子：分期佐证材料（18 条） ==================== */
  function mkEvidence(r) {
    return {
      id: r.id, tnmId: r.tnmId, type: r.type, reportNo: r.reportNo, reportType: r.reportType,
      uploadAt: r.uploadAt, summary: r.summary || '', summarySource: r.summarySource || (r.summary ? '人工补录' : '系统同步'),
      file: r.file || ''
    };
  }
  /* 演示用「报告原件」（真实系统应存 PACS/LIS 的 PDF/图片地址，这里生成内嵌示例页） */
  function demoOriginal(e) {
    var title = e.type === '影像' ? '影像检查报告' : '病理检查报告';
    var body = String(e.summary || '（未同步摘要）');
    var lines = [], i;
    for (i = 0; i < body.length && lines.length < 4; i += 30) lines.push(body.slice(i, i + 30));
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="520"><rect width="100%" height="100%" fill="#ffffff"/>' +
      '<rect x="20" y="20" width="720" height="480" fill="none" stroke="#d7dee8" stroke-width="1"/>' +
      '<text x="44" y="70" font-size="21" font-family="Microsoft YaHei,sans-serif" fill="#1f2937">' + esc(title) + '（原件示例）</text>' +
      '<text x="44" y="104" font-size="14" font-family="Microsoft YaHei,sans-serif" fill="#475569">报告号：' + esc(e.reportNo) + '　　报告类型：' + esc(e.reportType || '—') + '</text>' +
      '<text x="44" y="130" font-size="14" font-family="Microsoft YaHei,sans-serif" fill="#475569">报告日期：' + esc(e.uploadAt) + '　　佐证ID：' + esc(e.id) + '</text>' +
      '<line x1="44" y1="150" x2="716" y2="150" stroke="#eef2f7" stroke-width="1"/>' +
      lines.map(function (l, k) {
        return '<text x="44" y="' + (192 + k * 30) + '" font-size="14" font-family="Microsoft YaHei,sans-serif" fill="#334155">' + esc(l) + '</text>';
      }).join('') +
      '<text x="44" y="474" font-size="12" font-family="Microsoft YaHei,sans-serif" fill="#94a3b8">演示数据生成的示例原件，接入 PACS/LIS 后此处显示真实报告扫描件</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  var seedEvidences = [
    { id: 'EV-0001', tnmId: 'TNM-20260928-01', type: '影像', reportNo: 'YX-20260925-0001', reportType: 'CT', uploadAt: '2026-09-25', summary: '胸部CT平扫+增强：左肺上叶 1.2cm 毛玻璃结节，未见淋巴结肿大及远处转移' },
    { id: 'EV-0002', tnmId: 'TNM-20260928-01', type: '病理', reportNo: 'BL-20260930-0031', reportType: '病理切片', uploadAt: '2026-09-30', summary: '（左肺上叶）浸润性腺癌，附壁成分为主，脉管未见癌栓' },
    { id: 'EV-0003', tnmId: 'TNM-20261015-01', type: '影像', reportNo: 'YX-20261003-0202', reportType: 'MRI', uploadAt: '2026-10-03', summary: '乳腺MRI：左乳外上象限 2.5cm 肿块，腋窝见 1 枚肿大淋巴结' },
    { id: 'EV-0004', tnmId: 'TNM-20261015-01', type: '病理', reportNo: 'BL-20261005-0062', reportType: '病理切片', uploadAt: '2026-10-05', summary: '（左乳）浸润性导管癌Ⅱ级，前哨淋巴结 1/3 枚见转移' },
    { id: 'EV-0005', tnmId: 'TNM-20260902-01', type: '病理', reportNo: 'BL-20260822-0071', reportType: '病理切片', uploadAt: '2026-08-22', summary: '（胃窦）低分化腺癌，侵犯肌层' },
    /* 上传早于诊断 40 天：Z4 时间倒置 */
    { id: 'EV-0006', tnmId: 'TNM-20260915-01', type: '病理', reportNo: 'BL-20260801-0044', reportType: '病理切片', uploadAt: '2026-08-01', summary: '（右肝）肝细胞癌，中分化，切缘阴性' },
    { id: 'EV-0007', tnmId: 'TNM-20261020-01', type: '影像', reportNo: 'YX-20261010-0015', reportType: 'CT', uploadAt: '2026-10-10', summary: '盆腔CT：宫颈后唇肿物 4cm，侵及阴道上 1/3' },
    { id: 'EV-0008', tnmId: 'TNM-20261020-01', type: '病理', reportNo: 'BL-20261012-0028', reportType: '病理切片', uploadAt: '2026-10-12', summary: '（宫颈）鳞状细胞癌，盆腔淋巴结 2/15 枚见转移' },
    { id: 'EV-0009', tnmId: 'TNM-20261006-01', type: '影像', reportNo: 'YX-20261005-0003', reportType: 'PET-CT', uploadAt: '2026-10-05', summary: 'PET-CT：右肺上叶 6cm 肿块，纵隔多发代谢增高淋巴结' },
    { id: 'EV-0010', tnmId: 'TNM-20261006-01', type: '病理', reportNo: 'BL-20261006-0019', reportType: '病理切片', uploadAt: '2026-10-06', summary: '（右肺上叶）鳞状细胞癌，纵隔淋巴结 4/12 枚见转移' },
    { id: 'EV-0011', tnmId: 'TNM-20261025-01', type: '影像', reportNo: 'YX-20261018-0112', reportType: 'CT', uploadAt: '2026-10-18', summary: '胸部CT+全身骨扫描：右乳 1.5cm 结节，L2 椎体代谢增高' },
    { id: 'EV-0012', tnmId: 'TNM-20261025-01', type: '病理', reportNo: 'BL-20261019-0075', reportType: '病理切片', uploadAt: '2026-10-19', summary: '（右乳）浸润性小叶癌，腋窝淋巴结 0/16 枚' },
    /* 与 EV-0011 同报告号：Z7 重复佐证删除演示 */
    { id: 'EV-0013', tnmId: 'TNM-20261025-01', type: '影像', reportNo: 'YX-20261018-0112', reportType: 'PET-CT', uploadAt: '2026-10-18', summary: 'PET-CT 复核：全身骨多处代谢增高灶', summarySource: '人工补录' },
    { id: 'EV-0014', tnmId: 'TNM-20261101-01', type: '影像', reportNo: 'YX-20261019-0004', reportType: 'MRI', uploadAt: '2026-10-19', summary: '上腹部MRI：右肝叶 5cm 肿块，门静脉右支受侵' },
    { id: 'EV-0015', tnmId: 'TNM-20261101-01', type: '病理', reportNo: 'BL-20261020-0033', reportType: '病理切片', uploadAt: '2026-10-20', summary: '（右肝）肝细胞癌Ⅲ级，周围淋巴结 0/6 枚' },
    /* 摘要缺失：Z3 人工补录演示 */
    { id: 'EV-0016', tnmId: 'TNM-20261103-01', type: '病理', reportNo: 'BL-20261024-0052', reportType: '病理切片', uploadAt: '2026-10-24' },
    { id: 'EV-0017', tnmId: 'TNM-20261022-01', type: '病理', reportNo: 'BL-20261015-0046', reportType: '病理切片', uploadAt: '2026-10-15', summary: '（左肺下叶）浸润性腺癌，支气管旁淋巴结 0/9 枚' },
    /* 上传早于诊断 240 天：Z4 超窗+时间倒置 */
    { id: 'EV-0018', tnmId: 'TNM-20261028-01', type: '影像', reportNo: 'YX-20260301-0218', reportType: 'CT', uploadAt: '2026-03-01', summary: '乳腺钼靶+腋窝超声：右乳 3cm 肿块' }
  ];

  /* ==================== 种子：TNM分期模板（8 条：6 癌种 + 肺/乳腺各一旧版） ==================== */
  function mkTemplate(r) {
    return {
      id: r.id, name: r.name, cancerType: r.cancerType, version: r.version || 1,
      ajccVersion: r.ajccVersion || '第8版', state: r.state || '停用',
      system: r.system || 'TNM', years: r.years || '2026', indicators: r.indicators || ['NQ-01', 'NQ-03'],
      tRules: clone(r.tRules), nRules: clone(r.nRules), mRules: clone(r.mRules),
      editor: r.editor || '系统预置', createdAt: r.createdAt || '2026-06-01', updatedAt: r.updatedAt || '2026-06-01',
      desc: r.desc || ''
    };
  }
  var seedTemplates = [
    { id: 'TQT-01', name: '肺癌TNM分期分册', cancerType: '肺', version: 2, state: '启用', editor: '刘模板', updatedAt: '2026-10-20', desc: 'AJCC 第8版肺癌 T/N/M 分期规则，启用 v2。',
      tRules: [
        { code: 'Tis', desc: '原位癌' }, { code: 'T1a', desc: '肿瘤最大径 ≤1cm' }, { code: 'T1b', desc: '肿瘤最大径 >1cm 且 ≤2cm' },
        { code: 'T1c', desc: '肿瘤最大径 >2cm 且 ≤3cm' }, { code: 'T2a', desc: '肿瘤最大径 >3cm 且 ≤4cm，或累及主支气管' },
        { code: 'T2b', desc: '肿瘤最大径 >4cm 且 ≤5cm' }, { code: 'T3', desc: '肿瘤最大径 >5cm，或侵及胸壁/膈神经/心包' },
        { code: 'T4', desc: '侵及纵隔、心脏、大血管、气管或食管' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '同侧肺门或叶间淋巴结转移' },
        { code: 'N2', desc: '同侧纵隔或隆突下淋巴结转移' }, { code: 'N2a', desc: '单站 N2 淋巴结转移' },
        { code: 'N2b', desc: '多站 N2 淋巴结转移' }, { code: 'N3', desc: '对侧纵隔/肺门或锁骨上淋巴结转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' },
        { code: 'M1a', desc: '对侧肺叶或胸膜转移' }, { code: 'M1b', desc: '单一远处器官单灶转移' }, { code: 'M1c', desc: '多器官或多灶转移' }
      ] },
    { id: 'TQT-02', name: '乳腺癌TNM分期分册', cancerType: '乳腺', version: 2, state: '启用', editor: '李模板', updatedAt: '2026-10-11', desc: 'AJCC 第8版乳腺癌 T/N/M 分期规则，启用 v2。',
      tRules: [
        { code: 'Tis', desc: '导管内癌（原位癌）' }, { code: 'T1mi', desc: '微小浸润 ≤0.1cm' }, { code: 'T1a', desc: '肿瘤最大径 >0.1cm 且 ≤0.5cm' },
        { code: 'T1b', desc: '肿瘤最大径 >0.5cm 且 ≤1cm' }, { code: 'T1c', desc: '肿瘤最大径 >1cm 且 ≤2cm' },
        { code: 'T2', desc: '肿瘤最大径 >2cm 且 ≤5cm' }, { code: 'T3', desc: '肿瘤最大径 >5cm' },
        { code: 'T4', desc: '肿瘤直接侵及胸壁或皮肤' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1mi', desc: '微小转移（>0.2mm 且 ≤2mm）' },
        { code: 'N1', desc: '同侧腋窝淋巴结转移（可活动）' }, { code: 'N2', desc: '同侧腋窝淋巴结转移（固定）或内乳区转移' },
        { code: 'N3', desc: '同侧锁骨下/内乳+腋窝或锁骨上淋巴结转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移（常见骨/肺/肝/脑）' }
      ] },
    { id: 'TQT-03', name: '结直肠癌TNM分期分册', cancerType: '结直肠', version: 1, state: '启用', editor: '陈模板', updatedAt: '2026-09-18', desc: 'AJCC 第8版结直肠癌 T/N/M 分期规则。',
      tRules: [
        { code: 'T1', desc: '肿瘤侵及黏膜下层' }, { code: 'T2', desc: '肿瘤侵及固有肌层' },
        { code: 'T3', desc: '肿瘤穿透固有肌层至浆膜下' }, { code: 'T4a', desc: '肿瘤穿透脏层腹膜' },
        { code: 'T4b', desc: '肿瘤直接侵犯或与其他器官粘连' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '1-3 枚区域淋巴结转移' },
        { code: 'N2', desc: '≥4 枚区域淋巴结转移' }, { code: 'N2a', desc: '4-6 枚区域淋巴结转移' },
        { code: 'N2b', desc: '≥7 枚区域淋巴结转移' }, { code: 'N3', desc: '沿引流血管分布的任意枚数转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' },
        { code: 'M1a', desc: '单一远处器官单灶转移' }, { code: 'M1b', desc: '≥2 处远处转移' }
      ] },
    { id: 'TQT-04', name: '胃癌TNM分期分册', cancerType: '胃', version: 1, state: '启用', editor: '陈模板', updatedAt: '2026-09-18', desc: 'AJCC 第8版胃癌 T/N/M 分期规则。',
      tRules: [
        { code: 'T1', desc: '肿瘤侵及固有层或黏膜下层' }, { code: 'T1b', desc: '肿瘤侵及黏膜下层（亚类）' },
        { code: 'T2', desc: '肿瘤侵及固有肌层' }, { code: 'T3', desc: '肿瘤穿透浆膜下结缔组织' },
        { code: 'T4a', desc: '肿瘤侵犯浆膜面' }, { code: 'T4b', desc: '肿瘤侵犯邻近结构' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '1-2 枚区域淋巴结转移' },
        { code: 'N2', desc: '3-6 枚区域淋巴结转移' }, { code: 'N3', desc: '≥7 枚区域淋巴结转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' }
      ] },
    { id: 'TQT-05', name: '肝癌TNM分期分册', cancerType: '肝', version: 1, state: '启用', editor: '吴模板', updatedAt: '2026-09-25', desc: 'AJCC 第8版肝癌 T/N/M 分期规则。',
      tRules: [
        { code: 'T1', desc: '单发肿瘤无血管侵犯' }, { code: 'T1a', desc: '单发肿瘤 ≤2cm' },
        { code: 'T1b', desc: '单发肿瘤 >2cm 且无血管侵犯' }, { code: 'T2', desc: '单发肿瘤伴血管侵犯，或多发肿瘤 ≤5cm' },
        { code: 'T2a', desc: '单发肿瘤 >2cm 伴血管侵犯（亚类）' }, { code: 'T2b', desc: '多发肿瘤 ≤5cm（亚类）' },
        { code: 'T3', desc: '多发肿瘤 >5cm 或侵及门静脉/肝静脉分支' }, { code: 'T4', desc: '肿瘤直接侵犯邻近器官或穿透脏层腹膜' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '有区域淋巴结转移' }, { code: 'N2', desc: '远处淋巴结转移（并入M1口径记录）' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' }
      ] },
    { id: 'TQT-06', name: '宫颈癌TNM分期分册', cancerType: '宫颈', version: 1, state: '启用', editor: '郑模板', updatedAt: '2026-10-08', desc: 'AJCC 第8版宫颈癌 T/N/M 分期规则。',
      tRules: [
        { code: 'T1a', desc: '镜下浸润癌（间质浸润 ≤5mm）' }, { code: 'T1b', desc: '临床可见病灶局限于宫颈' },
        { code: 'T2a', desc: '肿瘤侵及子宫体以外但未达盆壁' }, { code: 'T2b', desc: '肿瘤侵及宫旁组织' },
        { code: 'T3', desc: '肿瘤扩展至盆壁或致肾积水' }, { code: 'T4', desc: '肿瘤侵犯膀胱或直肠黏膜' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '仅盆腔淋巴结转移' },
        { code: 'N2', desc: '主动脉旁淋巴结转移' }, { code: 'N3', desc: '锁骨上淋巴结转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' }
      ] },
    /* 旧版停用模板：M5 新旧版本切换演示（启用 v2 时自动停用 v1） */
    { id: 'TQT-07', name: '肺癌TNM分期分册（旧版）', cancerType: '肺', version: 1, state: '停用', ajccVersion: '第7版', editor: '系统预置', updatedAt: '2026-09-01', desc: '第7版肺癌分期口径，已被 TQT-01 v2 取代，保留用于历史追溯。',
      tRules: [
        { code: 'T1', desc: '肿瘤 ≤3cm（第7版口径）' }, { code: 'T2', desc: '肿瘤 >3cm 且 ≤7cm' },
        { code: 'T3', desc: '肿瘤 >7cm 或直接侵犯' }, { code: 'T4', desc: '侵犯纵隔结构' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '同侧肺门转移' },
        { code: 'N2', desc: '同侧纵隔转移' }, { code: 'N3', desc: '对侧或锁骨上转移' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' }
      ] },
    { id: 'TQT-08', name: '乳腺癌TNM分期分册（旧版）', cancerType: '乳腺', version: 1, state: '停用', ajccVersion: '第7版', editor: '系统预置', updatedAt: '2026-08-20', desc: '第7版乳腺癌分期口径，已被 TQT-02 v2 取代。',
      tRules: [
        { code: 'T1', desc: '肿瘤 ≤2cm（第7版口径）' }, { code: 'T2', desc: '肿瘤 >2cm 且 ≤5cm' },
        { code: 'T3', desc: '肿瘤 >5cm' }, { code: 'T4', desc: '侵及胸壁或皮肤' }
      ],
      nRules: [
        { code: 'N0', desc: '无区域淋巴结转移' }, { code: 'N1', desc: '同侧腋窝可活动淋巴结' },
        { code: 'N2', desc: '同侧腋窝固定或内乳淋巴结' }, { code: 'N3', desc: '锁骨下/上淋巴结' }
      ],
      mRules: [
        { code: 'M0', desc: '无远处转移' }, { code: 'M1', desc: '有远处转移' }
      ] }
  ];

  /* ==================== 种子：模板执行日志（M6 历史数据） ==================== */
  var seedTplLogs = [
    { id: 'TQL-0001', templateId: 'TQT-01', action: '校验', ok: true, detail: '组合码校验 3 条：无无效编码', time: '2026-10-30 09:12' },
    { id: 'TQL-0002', templateId: 'TQT-01', action: '评分', ok: true, detail: '评分 3 条，平均 98 分', time: '2026-10-30 09:15' },
    { id: 'TQL-0003', templateId: 'TQT-02', action: '编辑', ok: true, detail: '更新 N 分期规则描述（N1mi 补充）', time: '2026-10-11 15:40' },
    { id: 'TQL-0004', templateId: 'TQT-02', action: '校验', ok: true, detail: '组合码校验 3 条：无无效编码', time: '2026-10-31 10:02' },
    { id: 'TQL-0005', templateId: 'TQT-02', action: '评分', ok: true, detail: '评分 3 条，平均 93 分', time: '2026-10-31 10:05' },
    { id: 'TQL-0006', templateId: 'TQT-03', action: '校验', ok: true, detail: '组合码校验 2 条：无无效编码', time: '2026-10-29 11:20' },
    { id: 'TQL-0007', templateId: 'TQT-04', action: '校验', ok: false, detail: '组合码校验 2 条：1 条无效编码（cT7N1M0）', time: '2026-10-29 11:25' },
    { id: 'TQL-0008', templateId: 'TQT-05', action: '评分', ok: true, detail: '评分 2 条，平均 88 分', time: '2026-11-01 09:30' },
    { id: 'TQL-0009', templateId: 'TQT-06', action: '校验', ok: true, detail: '组合码校验 2 条：无无效编码', time: '2026-11-02 14:10' },
    { id: 'TQL-0010', templateId: 'TQT-07', action: '启停', ok: true, detail: '停用（被 TQT-01 v2 取代）', time: '2026-09-01 09:00' },
    { id: 'TQL-0011', templateId: 'TQT-08', action: '启停', ok: true, detail: '停用（被 TQT-02 v2 取代）', time: '2026-08-20 09:00' },
    { id: 'TQL-0012', templateId: 'TQT-01', action: '评分', ok: true, detail: '评分 3 条，平均 95 分', time: '2026-11-02 16:00' }
  ];

  /* ==================== 存储读写 ==================== */
  var MEM = { records: null, evidences: null, templates: null, logs: null, tpllogs: null };
  function metaOk() { var m = lsGet(K.meta, null); return !!(m && m.schema === SCHEMA); }
  function resetAll() {
    MEM.records = MEM.evidences = MEM.templates = MEM.logs = MEM.tpllogs = null;
    try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {}
  }
  function seedAll() {
    var records = seedRecords.map(mkRecord);
    var evidences = seedEvidences.map(mkEvidence);
    /* 前 4 条带示例原件：演示「有原件就能直接看原件」 */
    evidences.slice(0, 4).forEach(function (e) { e.file = demoOriginal(e); });
    var templates = seedTemplates.map(mkTemplate);
    var logs = [];
    records.forEach(function (r) {
      logs.push({ at: r.assessedAt + ' 09:00', tnmId: r.id, patientId: r.patientId, actor: r.assessor, action: '新建TNM分期记录', note: '来源：肿瘤登记系统（演示）' });
    });
    logs.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    MEM.records = records; MEM.evidences = evidences; MEM.templates = templates; MEM.logs = logs;
    MEM.tpllogs = clone(seedTplLogs);
    lsSet(K.records, records); lsSet(K.evidences, evidences); lsSet(K.templates, templates);
    lsSet(K.logs, logs); lsSet(K.tpllogs, MEM.tpllogs);
    try { localStorage.setItem(K.meta, JSON.stringify({ schema: SCHEMA, seededAt: now() })); } catch (e) {}
  }
  function boot() {
    if (!metaOk()) { resetAll(); seedAll(); return; }
    MEM.records = lsGet(K.records, null); MEM.evidences = lsGet(K.evidences, null);
    MEM.templates = lsGet(K.templates, null); MEM.logs = lsGet(K.logs, null);
    MEM.tpllogs = lsGet(K.tpllogs, null);
    if (!MEM.records || !MEM.evidences || !MEM.templates || !MEM.logs || !MEM.tpllogs) { resetAll(); seedAll(); }
  }
  boot();
  syncStatus();
  function recordsArr() { return MEM.records || (MEM.records = lsGet(K.records, [])); }
  function evidencesArr() { return MEM.evidences || (MEM.evidences = lsGet(K.evidences, [])); }
  function templatesArr() { return MEM.templates || (MEM.templates = lsGet(K.templates, [])); }
  function logsArr() { return MEM.logs || (MEM.logs = lsGet(K.logs, [])); }
  function tplLogsArr() { return MEM.tpllogs || (MEM.tpllogs = lsGet(K.tpllogs, [])); }
  function setRecords(v) { MEM.records = v; lsSet(K.records, v); }
  function setEvidences(v) { MEM.evidences = v; lsSet(K.evidences, v); }
  function setTemplates(v) { MEM.templates = v; lsSet(K.templates, v); }
  function setLogs(v) { MEM.logs = v; lsSet(K.logs, v); }
  function setTplLogs(v) { MEM.tpllogs = v; lsSet(K.tpllogs, v); }

  /* ==================== 日志 ==================== */
  /* 操作日志（全局留痕） */
  function opLog(action, tnmId, note) {
    var r = tnmId ? recordById(tnmId) : null;
    logsArr().unshift({ at: now(), tnmId: tnmId || '', patientId: r ? r.patientId : '', actor: ACTOR, action: action, note: note || '' });
    setLogs(logsArr());
  }
  /* 模板执行日志（M6：按模板归集使用情况/触发次数/异常率） */
  function tplLog(templateId, action, ok, detail) {
    var list = tplLogsArr();
    var maxNo = 0;
    list.forEach(function (x) { var n = parseInt(String(x.id).replace('TQL-', ''), 10); if (n > maxNo) maxNo = n; });
    list.unshift({ id: 'TQL-' + String(maxNo + 1).padStart(4, '0'), templateId: templateId || '', action: action, ok: !!ok, detail: detail || '', time: now() });
    setTplLogs(list);
  }

  /* ==================== 读取器 ==================== */
  function recordById(id) { return recordsArr().filter(function (x) { return x.id === id; })[0] || null; }
  /* 按病案号反查（供六大绩效明细等外部模块关联分期记录） */
  function findByMrn(mrn) {
    var m = String(mrn == null ? '' : mrn).trim().toUpperCase();
    if (!m) return null;
    return recordsArr().filter(function (x) { return String(x.mrn || '').toUpperCase() === m; })[0] || null;
  }
  /* N3：按患者ID / 就诊事件ID / 分期ID / 佐证报告号 快速检索
     （2026-12-08 收敛佐证页签后，报告号检索能力并入工作台关键字，避免能力回退） */
  function findRecords(kw) {
    var k = String(kw == null ? '' : kw).trim().toUpperCase();
    var list = recordsArr();
    if (!k) return list;
    return list.filter(function (r) {
      if (String(r.patientId).toUpperCase().indexOf(k) >= 0
        || String(r.visitId).toUpperCase().indexOf(k) >= 0
        || String(r.id).toUpperCase().indexOf(k) >= 0) return true;
      return evidencesOf(r.id).some(function (e) {
        return String(e.reportNo || '').toUpperCase().indexOf(k) >= 0;
      });
    });
  }
  function evidencesOf(tnmId) { return evidencesArr().filter(function (e) { return e.tnmId === tnmId; }); }
  function evidenceById(id) { return evidencesArr().filter(function (e) { return e.id === id; })[0] || null; }
  function templateById(id) { return templatesArr().filter(function (t) { return t.id === id; })[0] || null; }
  function templatesOfCancer(cancer) { return templatesArr().filter(function (t) { return t.cancerType === cancer; }); }
  function templateEnabledOf(cancer) { return templatesArr().filter(function (t) { return t.cancerType === cancer && t.state === '启用'; })[0] || null; }

  /* ==================== TNM 解析（单源派生，输出规范大小写） ==================== */
  function normSeg(raw) {
    var s = String(raw || '');
    if (s.toLowerCase() === 'is') return 'is';
    return s.charAt(0) + s.slice(1).toLowerCase();
  }
  function parseTnm(code) {
    var s = String(code == null ? '' : code).trim();
    var m = TNM_RE.exec(s);
    if (!m) return { ok: false, code: s.toUpperCase(), prefix: '', t: '', n: '', m: '', tNo: null, nNo: null, mNo: null };
    var prefix = m[1].toLowerCase(), t = normSeg(m[2]), n = normSeg(m[3]), mm = normSeg(m[4]);
    return {
      ok: true, code: prefix + 'T' + t + 'N' + n + 'M' + mm, prefix: prefix,
      t: t, n: n, m: mm,
      tNo: t === 'is' ? 0 : parseInt(t, 10) || 0,
      nNo: parseInt(n, 10) || 0,
      mNo: parseInt(mm, 10) || 0
    };
  }

  /* ==================== N1 逻辑一致性（L1-L6） ==================== */
  /* 逻辑一致性校验。
     evsOverride：可选，外部传入的佐证数组（如「分期佐证材料索引」映射来的记录）。
     传入时不再读全局佐证库 —— 居民指标结果详情页复用同一套规则，
     但它的佐证是病例自己的材料索引，不在 TNM 模块的存储里。 */
  function logicCheck(rec, evsOverride) {
    var out = [];
    if (!rec) return out;
    var p = parseTnm(rec.tnmCode);
    var ln = rec.lymphNodes;
    var lnEmpty = (ln == null || String(ln).trim() === '');
    /* L1：N 分期为阳性但无淋巴结转移数（错误） */
    if (p.ok && p.nNo >= 1 && (lnEmpty || Number(ln) === 0)) {
      out.push({ code: 'L1', level: '错误', detail: 'N分期为 ' + p.n + '（阳性）但' + (lnEmpty ? '未填写淋巴结转移数' : '淋巴结转移数记录为 0') + '，分期依据不足' });
    }
    /* L2：M1 但无远处转移部位（错误） */
    if (p.ok && p.mNo >= 1 && (rec.metastasis == null || String(rec.metastasis).trim() === '')) {
      out.push({ code: 'L2', level: '错误', detail: 'M分期为 ' + p.m + '（远处转移阳性）但未填写转移部位' });
    }
    /* L3：M0 但已填转移部位（警告） */
    if (p.ok && p.mNo === 0 && rec.metastasis && String(rec.metastasis).trim() !== '') {
      out.push({ code: 'L3', level: '警告', detail: 'M分期为 M0 但已填写远处转移部位「' + rec.metastasis + '」，需核实 M 分期' });
    }
    /* L4：病理依据但无病理佐证（警告） */
    var evs = evsOverride || evidencesOf(rec.id);
    var hasPath = evs.some(function (e) { return e.type === '病理'; });
    var hasImg = evs.some(function (e) { return e.type === '影像'; });
    if ((rec.basisType === '病理' || rec.basisType === '影像+病理') && !hasPath) {
      out.push({ code: 'L4', level: '警告', detail: '分期依据为「' + rec.basisType + '」但未关联病理报告佐证' });
    }
    /* L5：临床依据建议关联影像（提示） */
    if (rec.basisType === '临床' && !hasImg) {
      out.push({ code: 'L5', level: '提示', detail: '分期依据为「临床」，建议关联影像报告佐证' });
    }
    /* L6：评估时间早于诊断日期（警告，时间倒置） */
    var dd = dayDiff(rec.diagDate, rec.assessedAt);
    if (dd != null && dd < 0) {
      out.push({ code: 'L6', level: '警告', detail: '分期评估时间 ' + rec.assessedAt + ' 早于诊断日期 ' + rec.diagDate + '，时间倒置' });
    }
    return out;
  }

  /* ==================== N5 组合码有效性（三道闸） ==================== */
  function comboCheck(rec) {
    var items = [];
    if (!rec) return { ok: false, items: items };
    var code = String(rec.tnmCode == null ? '' : rec.tnmCode).trim();
    if (!code) {
      items.push({ rule: '结构', level: '错误', detail: 'TNM组合码为空' });
      return { ok: false, items: items };
    }
    var p = parseTnm(code);
    /* 闸1：结构正则 */
    if (!p.ok) {
      items.push({ rule: '结构', level: '错误', detail: '「' + code + '」不符合 TNM 组合码结构（形如 cT1bN0M0 / pT2aN2aM1）' });
      return { ok: false, items: items };
    }
    items.push({ rule: '结构', level: '通过', detail: '结构合法（前缀 ' + p.prefix + '，T' + p.t + ' N' + p.n + ' M' + p.m + '）' });
    /* 闸2：癌种启用模板分项码白名单（不规范编码） */
    var tpl = templateEnabledOf(rec.cancerType);
    if (!tpl) {
      items.push({ rule: '白名单', level: '提示', detail: rec.cancerType + '癌种无启用模板，分项码白名单校验跳过' });
    } else {
      var miss = [];
      if (tpl.tRules.filter(function (x) { return x.code === 'T' + p.t; }).length === 0) miss.push('T' + p.t + ' 不在 T 分期规则内');
      if (tpl.nRules.filter(function (x) { return x.code === 'N' + p.n; }).length === 0) miss.push('N' + p.n + ' 不在 N 分期规则内');
      if (tpl.mRules.filter(function (x) { return x.code === 'M' + p.m; }).length === 0) miss.push('M' + p.m + ' 不在 M 分期规则内');
      if (miss.length) {
        items.push({ rule: '白名单', level: '警告', detail: '编码不规范：' + miss.join('；') + '（对照「' + tpl.name + ' v' + tpl.version + '」）' });
      } else {
        items.push({ rule: '白名单', level: '通过', detail: '分项码均在「' + tpl.name + ' v' + tpl.version + '」启用模板规则内' });
      }
      /* 闸3：AJCC 版本一致性 */
      if (rec.ajccVersion && tpl.ajccVersion && rec.ajccVersion !== tpl.ajccVersion) {
        items.push({ rule: 'AJCC版本', level: '警告', detail: 'AJCC版本不一致：记录为' + rec.ajccVersion + '，「' + tpl.name + '」基于' + tpl.ajccVersion });
      } else {
        items.push({ rule: 'AJCC版本', level: '通过', detail: 'AJCC版本与启用模板一致（' + rec.ajccVersion + '）' });
      }
    }
    return { ok: !items.some(function (x) { return x.level === '错误'; }), items: items };
  }

  /* ==================== Z4 佐证时间合理性 ==================== */
  function evidenceTimeCheck(ev, rec) {
    if (!ev || !rec) return { level: '提示', detail: '参数缺失，无法核验' };
    if (!ev.uploadAt || !rec.diagDate) return { level: '提示', detail: '上传时间或诊断日期缺失，无法核验时间窗' };
    var win = DEFAULT_WINDOW;
    var d = dayDiff(rec.diagDate, ev.uploadAt);
    if (d == null) return { level: '提示', detail: '日期格式异常，无法核验时间窗' };
    if (d < 0 && Math.abs(d) > win) {
      return { level: '预警', detail: '报告 ' + ev.reportNo + ' 上传时间早于诊断日期 ' + Math.abs(d) + ' 天（超出 ±' + win + ' 天窗口，时间倒置）' };
    }
    if (d > win) {
      return { level: '预警', detail: '报告 ' + ev.reportNo + ' 上传时间晚于诊断日期 ' + d + ' 天（超出 ±' + win + ' 天窗口）' };
    }
    return { level: '通过', detail: '距诊断日期 ' + (d >= 0 ? '+' : '') + d + ' 天，在 ±' + win + ' 天窗口内' };
  }

  /* ==================== Z5 佐证缺失预警 ==================== */
  function requiredEvidenceTypes(basisType) {
    if (basisType === '临床') return ['影像'];
    if (basisType === '病理') return ['病理'];
    return ['影像', '病理']; /* 影像+病理 */
  }
  function missingEvidence() {
    return recordsArr().map(function (r) {
      var req = requiredEvidenceTypes(r.basisType);
      var evs = evidencesOf(r.id);
      var miss = req.filter(function (t) {
        return !evs.some(function (e) { return e.type === t; });
      });
      return miss.length ? { record: r, missing: miss } : null;
    }).filter(Boolean);
  }

  /* ==================== N2 质量评分（100 制） ==================== */
  /* 必填字段按分期依据 / 分期结果联动 */
  function requiredFields(rec) {
    var p = parseTnm(rec.tnmCode);
    var f = [
      ['patientId', '患者ID'], ['visitId', '就诊事件ID'], ['cancerType', '癌种'],
      ['tnmCode', 'TNM组合码'], ['ajccVersion', 'AJCC版本'], ['basisType', '分期依据'],
      ['diagDate', '诊断日期'], ['assessedAt', '评估日期'], ['assessor', '评估人']
    ];
    var needLn = (rec.basisType === '病理' || rec.basisType === '影像+病理') || (p.ok && p.nNo >= 1);
    if (needLn) f.push(['lymphNodes', '淋巴结转移数']);
    if (p.ok && p.mNo >= 1) f.push(['metastasis', '远处转移部位']);
    return f;
  }
  function scoreOf(rec, evsOverride) {
    if (!rec) return { total: 0, grade: '—', items: [], penalty: { points: 0, details: [] } };
    var items = [];
    /* 1) 完整性 40：必填字段按依据联动 */
    var rf = requiredFields(rec);
    var miss = rf.filter(function (x) { return rec[x[0]] == null || String(rec[x[0]]).trim() === ''; });
    items.push({
      name: '分期完整性', got: Math.round((rf.length - miss.length) / rf.length * 40), full: 40,
      fail: miss.map(function (x) { return x[1] + '缺失'; }),
      note: (rf.length - miss.length) + '/' + rf.length + ' 个关键字段'
    });
    /* 2) 编码规范性 30：结构正则 10 + 模板白名单 20（结构不合法则两闸均 0 分） */
    var cb = comboCheck(rec);
    var codeFail = [];
    var structOk = cb.items.some(function (x) { return x.rule === '结构' && x.level === '通过'; });
    var wl = cb.items.filter(function (x) { return x.rule === '白名单'; })[0];
    var wlPass = structOk && (!wl || wl.level === '通过' || wl.level === '提示'); /* 无启用模板按通过计 */
    if (!structOk) codeFail.push('组合码结构不合法');
    if (wl && wl.level === '警告') codeFail.push(wl.detail);
    items.push({
      name: '编码规范性', got: (structOk ? 10 : 0) + (wlPass ? 20 : 0), full: 30,
      fail: codeFail, note: structOk ? (wl ? wl.detail : '') : '结构校验未通过'
    });
    /* 3) 依据合理性 30：佐证类型齐 20 + 时间窗 10 */
    var evs = evsOverride || evidencesOf(rec.id);
    var req = requiredEvidenceTypes(rec.basisType);
    var typeGot = req.filter(function (t) { return evs.some(function (e) { return e.type === t; }); });
    var evFail = [];
    var timeOk = 0;
    if (evs.length) {
      evs.forEach(function (e) {
        var tc = evidenceTimeCheck(e, rec);
        if (tc.level === '预警') evFail.push(tc.detail);
        else timeOk++;
      });
    }
    if (typeGot.length < req.length) evFail.push('缺少佐证类型：' + req.filter(function (t) { return typeGot.indexOf(t) < 0; }).join('、'));
    items.push({
      name: '依据合理性', got: Math.round(typeGot.length / req.length * 20) + (evs.length ? Math.round(timeOk / evs.length * 10) : 0), full: 30,
      fail: evFail, note: '佐证 ' + typeGot.length + '/' + req.length + ' 类齐备' + (evs.length ? '，时间窗内 ' + timeOk + '/' + evs.length : '，暂无佐证')
    });
    /* 4) 逻辑扣分：错误 ×10、警告 ×3（提示不计），总分下限 0 */
    var lg = logicCheck(rec, evsOverride);
    var penalty = { points: 0, details: [] };
    lg.forEach(function (x) {
      if (x.level === '错误') { penalty.points += 10; penalty.details.push('[错误] ' + x.detail); }
      else if (x.level === '警告') { penalty.points += 3; penalty.details.push('[警告] ' + x.detail); }
    });
    var total = items.reduce(function (s, x) { return s + x.got; }, 0) - penalty.points;
    if (total < 0) total = 0;
    var grade = total >= 90 ? '优' : total >= 75 ? '良' : total >= 60 ? '中' : '差';
    return { total: total, grade: grade, items: items, penalty: penalty };
  }

  /* ==================== 状态流转 ==================== */
  /* N6 自动化：任何写操作使已通过的记录降级为「需重新审核」 */
  /* 责任人取记录责任人，缺省回退评估人/质控员（用于自动通知留痕） */
  function ownerOf(rec) {
    if (rec && rec.responsible && String(rec.responsible).trim()) return String(rec.responsible).trim();
    if (rec && rec.assessor && String(rec.assessor).trim()) return String(rec.assessor).trim();
    return '病案质控员';
  }
  /* 系统自动质控：无错误级 → 校验通过；有错误级 → 需重新审核并通知责任人；
     随数据自动执行：启动对账 + 每次写操作后各跑一次。 */
  function recordIssuesOf(rec) { return logicCheck(rec).concat(comboCheck(rec).items); }
  function syncStatus() {
    var list = recordsArr(), changed = 0;
    list.forEach(function (rec) {
      var issues = recordIssuesOf(rec);
      var errs = issues.filter(function (x) { return x.level === '错误'; }).length;
      if (errs > 0) {
        if (rec.status === '校验通过') {
          rec.status = '需重新审核'; changed++;
          opLog('自动标记需重新审核', rec.id, '校验发现 ' + errs + ' 项错误级问题，系统自动置为需重新审核；已通知责任人 ' + ownerOf(rec));
        }
      } else if (rec.status !== '校验通过') {
        rec.status = '校验通过'; changed++;
        opLog('自动校验通过', rec.id, '校验未发现错误级问题，系统自动置为校验通过');
      }
    });
    if (changed) setRecords(list);
    return changed;
  }

  /* ==================== 字段修正（详情页「修正分期记录」） ==================== */
  /* N6-a 依据变更后自动标记「需重新审核」并通知责任人。
     供绩效页等外部入口在新增/删除/修改佐证（分期依据）后调用：
     即使当前校验没有错误级问题，只要依据发生变化，记录就必须回到重审；
     通知以操作日志留痕（与 syncStatus 自动标记同一口径）。 */
  function markReauditByBasis(tnmId, reason) {
    var list = recordsArr();
    var rec = list.filter(function (x) { return x.id === tnmId; })[0];
    if (!rec) return { ok: false, msg: 'TNM分期记录不存在' };
    var who = ownerOf(rec);
    rec.status = '需重新审核';
    setRecords(list);
    opLog('依据变更标记需重新审核', tnmId, (reason || '分期依据发生变更') + '；系统已标记为需重新审核；已通知责任人 ' + who);
    return { ok: true, responsible: who, msg: '已标记「' + tnmId + '」为需重新审核，已通知责任人 ' + who };
  }
  /* N6-b 手动标记重审（质控员发现错误时），责任人缺省沿用记录责任人/评估人 */
  function markReaudit(tnmId, responsible, reason) {
    var list = recordsArr();
    var rec = list.filter(function (x) { return x.id === tnmId; })[0];
    if (!rec) return { ok: false, msg: 'TNM分期记录不存在' };
    var who = String(responsible == null ? '' : responsible).trim() || ownerOf(rec);
    rec.responsible = who;
    rec.status = '需重新审核';
    setRecords(list);
    opLog('手动标记需重新审核', tnmId, (reason || '质控员判定需重新审核') + '；已通知责任人 ' + who);
    return { ok: true, responsible: who, msg: '已标记「' + tnmId + '」为需重新审核，已通知责任人 ' + who };
  }
  /* N4-b 按外部病例（绩效页病例对象）构造 TNM 记录快照，供导出/缺佐证清单复用同一口径 */
  var CANCER_MAP = { C34: '肺', C50: '乳腺', C18: '结直肠', C16: '胃', C22: '肝', C53: '宫颈' };
  function virtualRecordFromCase(c) {
    var code = String(c && c.ptnm || '').trim();
    if (!/^[cp]?T/i.test(code)) code = 'p' + (code || 'T2N0M0');
    if (!/^[cp]T/i.test(code)) code = 'p' + code;
    var ln = c && c.lymph == null || c && String(c.lymph).trim() === '' ? '' : String(c && c.lymph).trim();
    return {
      id: 'TNM-V-' + (c && (c.resultId || c.key) || ''),
      mrn: c && c.mrn, patientId: 'P-' + (c && c.resultId || ''),
      visitId: 'V-' + (c && c.resultId || '') + '-01',
      cancerType: CANCER_MAP[c && c.cancer] || '肺',
      tnmCode: code, ajccVersion: '第8版', basisType: '影像+病理',
      lymphNodes: ln, metastasis: /M1/i.test(code) ? '见影像报告（远处转移）' : '',
      diagDate: c && c.diagDate || '', assessedAt: c && (c.treatDate || c.diagDate) || '',
      assessor: c && c.doctor || '质控员', status: '待质控', responsible: c && c.doctor || ''
    };
  }
  /* 将外部证据列表折算为 TNM 校验用的佐证形状（type 只认 影像/病理） */
  function virtualEvidencesFromCase(list) {
    return (list || []).filter(function (e) {
      return /影像|CT|MRI|PET|超声|胃镜|肠镜/.test(e.type) || /病理|会诊/.test(e.type);
    }).map(function (e) {
      return {
        id: e.no, type: /病理|会诊/.test(e.type) ? '病理' : '影像',
        reportNo: e.no, uploadAt: (e.uploadTime || '').slice(0, 10),
        summary: (e.paragraphs || []).join(' ').slice(0, 60)
      };
    });
  }
  /* N4-c 待质控判定：错误级问题 > 依据变更标记 > 其他 → 未完成质控
     返回 '需重新审核' / '待质控' / ''（已完成） */
  function pendingStateOf(rec, evs) {
    var lg = logicCheck(rec, evs), cb = comboCheck(rec);
    var errs = lg.filter(function (x) { return x.level === '错误'; }).length +
      cb.items.filter(function (x) { return x.level === '错误'; }).length;
    if (errs > 0) return { state: '需重新审核', issues: lg.concat(cb.items.filter(function (x) { return x.level !== '通过'; })) };
    if (rec.status === '需重新审核') return { state: '需重新审核', issues: lg.concat(cb.items.filter(function (x) { return x.level !== '通过'; })) };
    return { state: '待质控', issues: lg.concat(cb.items.filter(function (x) { return x.level !== '通过'; })) };
  }
  /* 字段变更即降级复校（N6 自动化：写操作使已通过记录回到「需重新审核」） */
  function saveRecord(id, patch) {
    var list = recordsArr();
    var rec = list.filter(function (x) { return x.id === id; })[0];
    if (!rec) return { ok: false, msg: 'TNM分期记录不存在' };
    var p = patch || {};
    var fields = ['cancerType', 'tnmCode', 'ajccVersion', 'basisType', 'lymphNodes', 'metastasis', 'diagDate', 'assessedAt', 'assessor'];
    var changed = [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (p[f] === undefined) continue;
      var nv = String(p[f] == null ? '' : p[f]).trim();
      if (f === 'tnmCode' && !nv) return { ok: false, msg: 'TNM组合码不能为空' };
      if (f === 'lymphNodes') {
        if (nv !== '' && !/^\d+$/.test(nv)) return { ok: false, msg: '淋巴结转移数须为非负整数或留空' };
        nv = nv === '' ? '' : Number(nv);
      }
      if ((f === 'diagDate' || f === 'assessedAt') && nv && !/^\d{4}-\d{2}-\d{2}$/.test(nv)) return { ok: false, msg: '日期格式须为 YYYY-MM-DD（' + FIELD_CN[f] + '）' };
      if (f === 'cancerType' && CANCERS.indexOf(nv) < 0) return { ok: false, msg: '癌种不合法' };
      if (String(rec[f] == null ? '' : rec[f]) !== String(nv)) { changed.push(FIELD_CN[f] || f); rec[f] = nv; }
    }
    if (!changed.length) return { ok: false, msg: '未检测到字段变更' };
    var prevSt = rec.status;
    setRecords(list);
    syncStatus();
    var nowSt = recordById(id).status;
    opLog('上游回写分期记录', id, '变更字段：' + changed.join('、') + (nowSt !== prevSt ? '；状态自动更新为「' + nowSt + '」' : ''));
    return { ok: true, msg: '已保存（' + changed.join('、') + '）' + (nowSt !== prevSt ? '，状态自动更新为「' + nowSt + '」' : ''), changed: changed };
  }


  /* ==================== 佐证材料操作（页签②） ==================== */
  /* Z1/Z2 绑定影像 / 病理报告（reportNo 同分期内唯一，重复拒绝） */
  function bindEvidence(o) {
    var rec = recordById(o.tnmId);
    if (!rec) return { ok: false, msg: 'TNM分期记录不存在' };
    if (EVIDENCE_TYPES.indexOf(o.type) < 0) return { ok: false, msg: '佐证类型必须为影像或病理' };
    if (!o.reportNo || !String(o.reportNo).trim()) return { ok: false, msg: '请填写报告号' };
    var rts = REPORT_TYPES[o.type] || [];
    if (rts.indexOf(o.reportType) < 0) return { ok: false, msg: '报告类型与佐证类型不匹配（' + o.type + '：' + rts.join('/') + '）' };
    if (!o.uploadAt || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.uploadAt))) return { ok: false, msg: '请填写上传日期（YYYY-MM-DD）' };
    var evs = evidencesArr();
    var dup = evs.filter(function (e) { return e.tnmId === o.tnmId && String(e.reportNo).trim() === String(o.reportNo).trim(); })[0];
    if (dup) return { ok: false, msg: '报告号 ' + o.reportNo + ' 已绑定于该分期（' + dup.id + '），重复佐证将被拒绝' };
    var maxNo = 0;
    evs.forEach(function (e) { var n = parseInt(String(e.id).replace('EV-', ''), 10); if (n > maxNo) maxNo = n; });
    var summary = o.summary == null ? '' : String(o.summary).trim();
    var ev = {
      id: 'EV-' + String(maxNo + 1).padStart(4, '0'), tnmId: o.tnmId, type: o.type,
      reportNo: String(o.reportNo).trim(), reportType: o.reportType, uploadAt: o.uploadAt,
      summary: summary, summarySource: summary ? '人工补录' : '系统同步',
      file: o.file ? String(o.file).trim() : ''
    };
    evs.push(ev); setEvidences(evs);
    var prevSt = rec.status;
    syncStatus();
    var nowSt = recordById(o.tnmId).status;
    opLog('绑定' + o.type + '佐证', o.tnmId, ev.reportNo + '（' + ev.reportType + '，' + ev.uploadAt + '）' + (nowSt !== prevSt ? '；状态自动更新为「' + nowSt + '」' : ''));
    var tc = evidenceTimeCheck(ev, rec);
    return { ok: true, msg: o.type + '报告 ' + ev.reportNo + ' 已绑定为分期佐证（' + ev.id + '）', ev: ev, timeCheck: tc };
  }
  /* Z3 补录缺失佐证摘要（人工补录，可追溯） */
  function updateSummary(id, summary) {
    var evs = evidencesArr();
    var ev = evs.filter(function (e) { return e.id === id; })[0];
    if (!ev) return { ok: false, msg: '佐证材料不存在' };
    if (!summary || !String(summary).trim()) return { ok: false, msg: '请填写补录的内容摘要' };
    ev.summary = String(summary).trim();
    ev.summarySource = '人工补录';
    var prevSt = recordById(ev.tnmId) ? recordById(ev.tnmId).status : '';
    setEvidences(evs);
    syncStatus();
    var nowSt = recordById(ev.tnmId) ? recordById(ev.tnmId).status : '';
    opLog('补录佐证摘要', ev.tnmId, ev.reportNo + '（人工补录，' + now() + '）' + (nowSt !== prevSt ? '；状态自动更新为「' + nowSt + '」' : ''));
    return { ok: true, msg: '已补录摘要：' + ev.reportNo };
  }
  /* Z7 删除无效或重复佐证（管理员操作，留痕） */
  /* Z6 关联/更新佐证原件（PACS/LIS 的 PDF 或图片地址；空字符串=解除） */
  function setEvidenceFile(id, file) {
    var evs = evidencesArr();
    var ev = evs.filter(function (e) { return e.id === id; })[0];
    if (!ev) return { ok: false, msg: '佐证材料不存在' };
    var f = file == null ? '' : String(file).trim();
    if (f && !/^(https?:\/\/|data:|file:|\/|[A-Za-z]:[\\/])/.test(f)) return { ok: false, msg: '原件地址须为 http(s)、file: 或本机路径' };
    ev.file = f;
    setEvidences(evs);
    opLog(f ? '关联佐证原件' : '解除佐证原件', ev.tnmId, ev.reportNo + (f ? '（' + (f.length > 60 ? f.slice(0, 60) + '…' : f) + '）' : '（已解除）'));
    return { ok: true, msg: f ? '已关联原件：' + ev.reportNo : '已解除原件关联：' + ev.reportNo, ev: ev };
  }
  function removeEvidence(id, reason) {
    var evs = evidencesArr();
    var idx = evs.findIndex(function (e) { return e.id === id; });
    if (idx < 0) return { ok: false, msg: '佐证材料不存在' };
    var old = evs[idx];
    evs.splice(idx, 1); setEvidences(evs);
    var prevSt = recordById(old.tnmId) ? recordById(old.tnmId).status : '';
    syncStatus();
    var nowSt = recordById(old.tnmId) ? recordById(old.tnmId).status : '';
    opLog('删除佐证链接', old.tnmId, old.id + ' ' + old.reportNo + '（' + (reason || '无效/重复佐证') + '）' + (nowSt !== prevSt ? '；状态自动更新为「' + nowSt + '」' : ''));
    return { ok: true, msg: '佐证 ' + old.reportNo + ' 已删除' };
  }

  /* ==================== 模板配置操作（页签③） ==================== */
  /* M1-M4 保存/新建模板：tRules/nRules/mRules 即 T/N/M 分期计算规则 */
  /* 编码格式闸：T(is|0-4+子码) / N(0-3+子码) / M(0-1+子码) */
  var SEG_CODE_RE = { tRules: /^T(?:is|[0-4][a-h]?)$/i, nRules: /^N[0-3][a-c]?$/i, mRules: /^M[01][a-c]?$/i };
  /* 模板启用后会影响哪些既有记录：返回编码不在新白名单内的记录数 */
  function templateImpact(tpl) {
    if (!tpl) return 0;
    var has = function (rules, code) { return (rules || []).some(function (x) { return String(x.code).toUpperCase() === code; }); };
    return recordsArr().filter(function (r) {
      if (r.cancerType !== tpl.cancerType) return false;
      var p = parseTnm(r.tnmCode);
      if (!p.ok) return true;
      return !has(tpl.tRules, ('T' + p.t).toUpperCase()) || !has(tpl.nRules, ('N' + p.n).toUpperCase()) || !has(tpl.mRules, ('M' + p.m).toUpperCase());
    }).length;
  }
  function saveTemplate(tpl) {
    if (!tpl.name || !String(tpl.name).trim()) return { ok: false, msg: '请填写模板名称' };
    if (CANCERS.indexOf(tpl.cancerType) < 0) return { ok: false, msg: '请选择癌种' };
    if (AJCC_VERSIONS.indexOf(tpl.ajccVersion) < 0) return { ok: false, msg: '请选择 AJCC 版本' };
    var segs = [['tRules', 'T'], ['nRules', 'N'], ['mRules', 'M']];
    var names = { tRules: 'T 分期规则', nRules: 'N 分期规则', mRules: 'M 分期规则' };
    /* TNM 体系逐段校验编码形态；CNLC/FIGO 等体系的分期码不是 T/N/M，
       只校验"编码/说明非空 + 段内不重复"，并要求整体至少 1 行 */
    var isTnm = !tpl.system || tpl.system === 'TNM';
    var totalRules = 0;
    for (var i = 0; i < segs.length; i++) {
      var rules = tpl[segs[i][0]] || [];
      totalRules += rules.length;
      if (isTnm && !rules.length) return { ok: false, msg: names[segs[i][0]] + '至少需要 1 行（编码 + 判定逻辑）' };
      var seen = {};
      for (var j = 0; j < rules.length; j++) {
        var code = String(rules[j].code == null ? '' : rules[j].code).trim().toUpperCase();
        if (!code) return { ok: false, msg: names[segs[i][0]] + '第 ' + (j + 1) + ' 行编码缺失' };
        if (!rules[j].desc || !String(rules[j].desc).trim()) return { ok: false, msg: names[segs[i][0]] + '第 ' + (j + 1) + ' 行判定逻辑缺失' };
        if (isTnm && code.charAt(0) !== segs[i][1]) return { ok: false, msg: names[segs[i][0]] + '编码应以 ' + segs[i][1] + ' 开头（如 ' + segs[i][1] + '1a）' };
        if (isTnm && !SEG_CODE_RE[segs[i][0]].test(code)) return { ok: false, msg: names[segs[i][0]] + '编码「' + code + '」不合规范（T: Tis/T0-T4+子码，N: N0-N3+子码，M: M0/M1+子码）' };
        if (seen[code]) return { ok: false, msg: names[segs[i][0]] + '编码「' + code + '」重复定义，请合并为一行' };
        seen[code] = 1;
      }
    }
    if (!isTnm && !totalRules) return { ok: false, msg: '该分期体系至少需要 1 行分期要素（编码 + 判定逻辑）' };
    var list = templatesArr();
    /* 版本冲突：同癌种不允许出现相同版本号的两个模板 */
    var sameVer = list.filter(function (t) {
      return t.id !== tpl.id && t.cancerType === tpl.cancerType && Number(t.version) === (Number(tpl.version) || 1);
    })[0];
    if (sameVer) return { ok: false, msg: '同癌种已存在 v' + sameVer.version + ' 模板（' + sameVer.id + '），新版本请递增版本号' };
    if (tpl.id) {
      var old = list.filter(function (t) { return t.id === tpl.id; })[0];
      if (!old) return { ok: false, msg: '模板不存在' };
      var wasOn = old.state === '启用';
      old.name = String(tpl.name).trim(); old.cancerType = tpl.cancerType; old.version = Number(tpl.version) || 1;
      old.ajccVersion = tpl.ajccVersion; old.tRules = clone(tpl.tRules); old.nRules = clone(tpl.nRules); old.mRules = clone(tpl.mRules);
      if (tpl.system) old.system = tpl.system;
      if (tpl.years) old.years = String(tpl.years);
      if (tpl.indicators) old.indicators = tpl.indicators.slice();
      old.editor = ACTOR; old.updatedAt = today(); old.desc = tpl.desc || old.desc;
      setTemplates(list);
      var imp = wasOn ? templateImpact(old) : 0;
      if (wasOn) syncStatus();
      tplLog(old.id, '编辑', true, old.name + ' v' + old.version + ' 配置已保存（' + old.tRules.length + '/' + old.nRules.length + '/' + old.mRules.length + ' 规则行）');
      opLog('编辑TNM模板', '', old.id + ' · ' + old.name + ' v' + old.version + (imp ? '；' + imp + ' 条记录编码不在新白名单内，已标记为不规范编码待复核' : ''));
      return { ok: true, msg: '模板已保存（' + old.id + '）' + (imp ? '；影响 ' + imp + ' 条记录编码，已标记待复核' : ''), impact: imp };
    }
    var maxNo = 0;
    list.forEach(function (t) { var n = parseInt(String(t.id).replace('TQT-', ''), 10); if (n > maxNo) maxNo = n; });
    var nv = {
      id: 'TQT-' + String(maxNo + 1).padStart(2, '0'), name: String(tpl.name).trim(), cancerType: tpl.cancerType,
      version: Number(tpl.version) || 1, ajccVersion: tpl.ajccVersion, state: '停用',
      system: tpl.system || 'TNM', years: tpl.years ? String(tpl.years) : '2026', indicators: tpl.indicators || ['NQ-01', 'NQ-03'],
      tRules: clone(tpl.tRules), nRules: clone(tpl.nRules), mRules: clone(tpl.mRules),
      editor: ACTOR, createdAt: today(), updatedAt: today(), desc: tpl.desc || ''
    };
    list.push(nv); setTemplates(list);
    tplLog(nv.id, '编辑', true, nv.name + ' v' + nv.version + ' 新建（默认停用）');
    opLog('新建TNM模板', '', nv.id + ' · ' + nv.name + '（默认停用）');
    return { ok: true, msg: '模板已创建（' + nv.id + '，默认停用，核对后启用）' };
  }
  /* M5 启停模板：启用时同癌种其他启用模板自动停用（新旧版本切换） */
  function toggleTemplate(id) {
    var list = templatesArr();
    var t = list.filter(function (x) { return x.id === id; })[0];
    if (!t) return { ok: false, msg: '模板不存在' };
    if (t.state === '启用') {
      t.state = '停用'; t.updatedAt = today(); t.editor = ACTOR; setTemplates(list);
      tplLog(id, '启停', true, t.name + ' v' + t.version + ' 已停用');
      opLog('停用TNM模板', '', id + ' · ' + t.name + ' v' + t.version);
      return { ok: true, msg: t.name + ' 已停用', state: t.state };
    }
    var others = list.filter(function (x) { return x.id !== id && x.cancerType === t.cancerType && x.state === '启用'; });
    t.state = '启用'; t.updatedAt = today(); t.editor = ACTOR;
    others.forEach(function (x) { x.state = '停用'; x.updatedAt = today(); x.editor = ACTOR; });
    setTemplates(list);
    var imp = templateImpact(t);
    tplLog(id, '启停', true, t.name + ' v' + t.version + ' 启用' + (others.length ? '（自动停用 ' + others.map(function (x) { return x.id; }).join('/') + '）' : ''));
    opLog('启用TNM模板', '', id + ' · ' + t.name + ' v' + t.version + (others.length ? '（同癌种旧版 ' + others.map(function (x) { return x.id + ' v' + x.version; }).join('/') + ' 自动停用）' : '') + (imp ? '；' + imp + ' 条记录编码不在新白名单内，已标记为不规范编码待复核' : ''));
    return { ok: true, msg: t.name + ' 已启用' + (others.length ? '（同癌种旧版已自动停用）' : '') + (imp ? '；' + imp + ' 条历史记录编码不在新白名单内，已标记为不规范编码待复核' : ''), state: t.state, impact: imp };
  }
  /* ==================== M6 模板执行日志报表 ==================== */
  function tplLogReport() {
    var logs = tplLogsArr();
    var byId = {};
    logs.forEach(function (l) {
      if (!byId[l.templateId || '']) byId[l.templateId || ''] = { templateId: l.templateId || '', runs: 0, fails: 0, lastAt: l.time };
      var g = byId[l.templateId || ''];
      g.runs++;
      if (!l.ok) g.fails++;
      if (l.time > g.lastAt) g.lastAt = l.time;
    });
    return Object.keys(byId).map(function (k) {
      var g = byId[k];
      var t = k ? templateById(k) : null;
      return {
        templateId: k || '—', name: t ? (t.name + ' v' + t.version) : '（未关联模板/无启用模板）',
        runs: g.runs, fails: g.fails, rate: g.runs ? Math.round(g.fails / g.runs * 1000) / 10 : 0, lastAt: g.lastAt
      };
    }).sort(function (a, b) { return b.runs - a.runs; });
  }

  /* ==================== 统计 ==================== */
  function stats() {
    var recs = recordsArr(), evs = evidencesArr(), tpls = templatesArr(), tl = tplLogsArr();
    var errRecs = 0, warnRecs = 0, invalid = 0;
    recs.forEach(function (r) {
      var lg = logicCheck(r);
      var cb = comboCheck(r);
      var hasErr = lg.some(function (x) { return x.level === '错误'; }) || cb.items.some(function (x) { return x.level === '错误'; });
      var hasWarn = lg.some(function (x) { return x.level === '警告'; }) || cb.items.some(function (x) { return x.level === '警告'; });
      if (hasErr) errRecs++;
      if (hasWarn) warnRecs++;
      if (!parseTnm(r.tnmCode).ok) invalid++;
    });
    var outWin = 0, noSum = 0;
    evs.forEach(function (e) {
      var r = recordById(e.tnmId);
      if (r && evidenceTimeCheck(e, r).level === '预警') outWin++;
      if (!e.summary) noSum++;
    });
    var miss = missingEvidence();
    var scores = recs.map(function (r) { return scoreOf(r).total; });
    return {
      total: recs.length,
      wait: recs.filter(function (r) { return r.status === '待质控'; }).length,
      reaudit: recs.filter(function (r) { return r.status === '需重新审核'; }).length,
      passed: recs.filter(function (r) { return r.status === '校验通过'; }).length,
      avgScore: scores.length ? Math.round(scores.reduce(function (s, x) { return s + x; }, 0) / scores.length * 10) / 10 : 0,
      errRecs: errRecs, warnRecs: warnRecs, invalid: invalid,
      evTotal: evs.length,
      evImg: evs.filter(function (e) { return e.type === '影像'; }).length,
      evPath: evs.filter(function (e) { return e.type === '病理'; }).length,
      evOutWindow: outWin, evNoSummary: noSum, evMissing: miss.length,
      tplTotal: tpls.length, tplOn: tpls.filter(function (t) { return t.state === '启用'; }).length,
      tplOff: tpls.filter(function (t) { return t.state === '停用'; }).length,
      tplRuns: tl.length, tplFails: tl.filter(function (l) { return !l.ok; }).length
    };
  }

  /* ==================== 导出（N4 / Z8 / M8） ==================== */
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function download(name, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function exportCsv(name, headers, rows) {
    var out = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n');
    download(name + '.csv', '\ufeff' + headers.map(csvCell).join(',') + '\n' + out);
  }
  /* N4：待质控数据（状态 ≠ 校验通过） */
  function pendingRows() {
    return recordsArr().filter(function (r) { return r.status !== '校验通过'; }).map(function (r) {
      var s = scoreOf(r);
      var is = logicCheck(r).concat(comboCheck(r).items);
      var bad = is.filter(function (x) { return x.level === '错误' || x.level === '警告'; }).map(function (x) { return x.detail; });
      return [r.id, r.patientId, r.visitId, r.cancerType, r.tnmCode, r.ajccVersion, r.basisType,
        r.lymphNodes === '' ? '未填' : r.lymphNodes, r.metastasis, r.diagDate, r.assessedAt,
        r.status, r.responsible, s.total, bad.join('；')];
    });
  }
  /* Z8：佐证材料索引映射关系 */
  function evidenceRows() {
    return evidencesArr().map(function (e) {
      var r = recordById(e.tnmId);
      var tc = r ? evidenceTimeCheck(e, r) : { level: '提示', detail: '分期记录缺失' };
      return [e.id, e.tnmId, r ? r.patientId : '', r ? r.visitId : '', e.type, e.reportNo, e.reportType,
        e.uploadAt, r ? r.diagDate : '', tc.level + (tc.detail ? '（' + tc.detail + '）' : ''), e.summary, e.summarySource,
        e.file ? (/^data:/.test(e.file) ? '内嵌原件' : e.file) : '无'];
    });
  }
  /* M8：模板配置清单 */
  function templateRows() {
    return templatesArr().map(function (t) {
      return [t.id, t.name, t.cancerType, t.version, t.ajccVersion, t.state,
        t.tRules.map(function (x) { return x.code; }).join(' '), t.tRules.length + ' 行',
        t.nRules.map(function (x) { return x.code; }).join(' '), t.nRules.length + ' 行',
        t.mRules.map(function (x) { return x.code; }).join(' '), t.mRules.length + ' 行',
        t.editor, t.updatedAt, t.desc];
    });
  }

  /* ==================== 对外出口 ==================== */
  window.TQD = {
    SCHEMA: SCHEMA,
    CANCERS: CANCERS, AJCC_VERSIONS: AJCC_VERSIONS, BASIS_TYPES: BASIS_TYPES,
    QC_STATES: QC_STATES, TPL_STATES: TPL_STATES, EVIDENCE_TYPES: EVIDENCE_TYPES,
    REPORT_TYPES: REPORT_TYPES, TNM_RE: TNM_RE, DEFAULT_WINDOW: DEFAULT_WINDOW,
    FIELD_CN: FIELD_CN, ACTOR: ACTOR,
    records: recordsArr, recordById: recordById, findByMrn: findByMrn, findRecords: findRecords,
    evidences: evidencesArr, evidencesOf: evidencesOf, evidenceById: evidenceById,
    templates: templatesArr, templateById: templateById, templatesOfCancer: templatesOfCancer, templateEnabledOf: templateEnabledOf,
    logs: logsArr, tplLogs: tplLogsArr, tplLogReport: tplLogReport,
    parseTnm: parseTnm, logicCheck: logicCheck, comboCheck: comboCheck,
    evidenceTimeCheck: evidenceTimeCheck, requiredEvidenceTypes: requiredEvidenceTypes,
    requiredFields: requiredFields, scoreOf: scoreOf,
    syncStatus: syncStatus,
    saveRecord: saveRecord,
    markReauditByBasis: markReauditByBasis,
    virtualRecordFromCase: virtualRecordFromCase, virtualEvidencesFromCase: virtualEvidencesFromCase,
    bindEvidence: bindEvidence, updateSummary: updateSummary, removeEvidence: removeEvidence,
    setEvidenceFile: setEvidenceFile,
    missingEvidence: missingEvidence,
    saveTemplate: saveTemplate, toggleTemplate: toggleTemplate,
    stats: stats,
    exportCsv: exportCsv,
    pendingRows: pendingRows, evidenceRows: evidenceRows, templateRows: templateRows,
    reset: function () { resetAll(); seedAll(); },
    esc: esc, now: now, today: today, addDays: addDays, dayDiff: dayDiff, clone: clone
  };
})();
