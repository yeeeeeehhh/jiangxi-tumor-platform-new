/* ============================================================================
 * qc-monitor.js — 全域数据质控与绩效监测 · 渲染层（window.QCM）
 *
 * 单页 3 页签：质控指标定义库 / 机构质控绩效快照 / 质控预警与报告生成
 * 对照 3 张信息表 / 24 个功能点，全部小实现、完整闭环。
 *
 * 核心设计原则：
 *   "标记"类功能（高风险/低质量/无效）是校验后的系统自动判定结果，
 *   不是手动切换按钮。校验即标记，标记即闭环。
 *
 * 页签① 指标定义库 I1 加载 / I2 公式校验 / I3 数据源验证 /
 *           I4 合规性报告 / I5 查询状态 / I6 修正意见 / I7 导出清单 / I8 自动标记高风险
 * 页签② 绩效快照 S1 加载 / S2 数据准确性 / S3 周期完整性 /
 *           S4 异常预警清单 / S5 查询状态(含趋势) / S6 快照意见(含责任人) / S7 导出汇总(含排名) / S8 自动标记低质量
 * 页签③ 预警与报告 W1 加载 / W2 触发逻辑校验 / W3 详情完整性 /
 *           W4 时效性报告 / W5 查询状态 / W6 预警意见(含级别建议) / W7 导出汇总(含统计) / W8 自动标记无效
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具函数 ==================== */
  function esc(v) {
    var d = document.createElement('div');
    d.textContent = v == null ? '' : String(v);
    return d.innerHTML;
  }
  function now() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
  function todayStr() { return new Date().toISOString().slice(0, 10); }
  function toast(msg) {
    if (window.qcUI && window.qcUI.toast) { window.qcUI.toast(msg); return; }
    if (window.toast) { window.toast(msg); return; }
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);background:#1e293b;color:#fff;padding:10px 20px;border-radius:6px;font-size:13px;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,.2)';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2200);
  }
  function download(name, content, mime) {
    mime = mime || 'text/csv;charset=utf-8';
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 400);
  }
  function csvCell(v) {
    v = v == null ? '' : String(v);
    if (/[",\n\r]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
    return v;
  }
  function exportCsv(name, headers, rows) {
    var out = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n');
    download(name + '.csv', '\ufeff' + headers.map(csvCell).join(',') + '\n' + out);
  }

  /* ==================== 样式 ==================== */
  var style = document.createElement('style');
  style.textContent = '\
#pageContainer .qcm-page{min-width:0}\
#pageContainer .qcm-tabs{display:flex;gap:0;border-bottom:2px solid #e2e8f0;margin-bottom:16px}\
#pageContainer .qcm-tab{padding:9px 20px;border:0;background:none;font-size:14px;font-weight:600;color:#64748b;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px;font-family:inherit}\
#pageContainer .qcm-tab.active{color:#0b65c2;border-bottom-color:#0b65c2}\
#pageContainer .qcm-tab:hover{color:#0b65c2}\
#pageContainer .qcm-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}\
#pageContainer .qcm-bar .acts{display:flex;gap:8px;flex-wrap:wrap}\
#pageContainer .qcm-hint{font-size:12px;color:#94a3b8;line-height:1.6;padding:8px 12px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;margin-bottom:12px}\
#pageContainer .qcm-tblwrap{overflow:auto;border:1px solid var(--border);border-radius:6px;background:#fff}\
#pageContainer .qcm-tbl{width:100%;min-width:900px;border-collapse:collapse}\
#pageContainer .qcm-tbl th{height:40px;padding:0 11px;text-align:left;background:#f8fafc;color:#5b6673;font-size:12px;font-weight:600;border-bottom:1px solid var(--border);white-space:nowrap}\
#pageContainer .qcm-tbl td{height:42px;padding:6px 11px;border-bottom:1px solid #f1f5f9;color:#334155;font-size:13px;vertical-align:middle}\
#pageContainer .qcm-tbl tbody tr:hover{background:#f5f9ff}\
#pageContainer .qcm-tbl th.num,#pageContainer .qcm-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}\
#pageContainer .qcm-tbl th.center,#pageContainer .qcm-tbl td.center{text-align:center}\
#pageContainer .qcm-link{background:none;border:0;padding:0;color:var(--primary);font-weight:600;font-size:13px;cursor:pointer}\
#pageContainer .qcm-link:hover{text-decoration:underline}\
#pageContainer .qcm-badge{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:4px;font-size:12px;font-weight:600;white-space:nowrap}\
#pageContainer .qcm-badge.ok{background:#dcfce7;color:#16a34a}\
#pageContainer .qcm-badge.warn{background:#fef3c7;color:#d97706}\
#pageContainer .qcm-badge.err{background:#fee2e2;color:#dc2626}\
#pageContainer .qcm-badge.info{background:#e8f2ff;color:#244765}\
#pageContainer .qcm-badge.muted{background:#f1f5f9;color:#64748b}\
#pageContainer .qcm-badge.risk{background:#fee2e2;color:#dc2626;border:1px solid #fca5a5}\
#pageContainer .qcm-badge.lowq{background:#fef3c7;color:#d97706;border:1px solid #fcd34d}\
#pageContainer .qcm-badge.invalid{background:#f1f5f9;color:#64748b;border:1px dashed #cbd5e1}\
#pageContainer .qcm-badge.auto{background:#e0e7ff;color:#4338ca;border:1px solid #a5b4fc}\
.qcm-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px}\
.qcm-modal{background:#fff;border-radius:8px;width:min(680px,100%);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 45px rgba(15,23,42,.25)}\
.qcm-modal.wide{width:min(900px,100%)}\
.qcm-modal-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e2e8f0}\
.qcm-modal-title{font-size:15px;font-weight:700;color:#1e293b}\
.qcm-modal-close{background:none;border:0;font-size:22px;line-height:1;color:#94a3b8;cursor:pointer}\
.qcm-modal-body{padding:15px 16px;overflow:auto;flex:1}\
.qcm-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid #e2e8f0;background:#fbfcfe}\
.qcm-form{display:grid;gap:12px}\
.qcm-form-item{display:flex;flex-direction:column;gap:5px}\
.qcm-form-item label{font-size:12px;color:#667085;font-weight:600}\
.qcm-form-item input,.qcm-form-item select,.qcm-form-item textarea{height:36px;padding:0 10px;border:1px solid #e2e8f0;border-radius:4px;font-size:13px;color:#1e293b;box-sizing:border-box;font-family:inherit;background:#fff}\
.qcm-form-item textarea{height:80px;padding:8px 10px;resize:vertical}\
.qcm-detail{display:grid;grid-template-columns:repeat(2,1fr);gap:10px 24px}\
.qcm-detail .di{display:flex;gap:8px;align-items:baseline}\
.qcm-detail .di .k{color:#94a3b8;min-width:100px;font-size:12px;flex-shrink:0}\
.qcm-detail .di .v{color:#1f2937;font-size:13px;font-weight:500}\
.qcm-report{font-size:13px;color:#334155;line-height:1.8}\
.qcm-report h4{font-size:14px;font-weight:700;color:#1e293b;margin:14px 0 8px;padding-bottom:6px;border-bottom:2px solid #e2e8f0}\
.qcm-report h4:first-child{margin-top:0}\
.qcm-report .stat{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}\
.qcm-report .stat .si{text-align:center;padding:12px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0}\
.qcm-report .stat .si .n{font-size:22px;font-weight:700;color:#1e293b}\
.qcm-report .stat .si .l{font-size:11px;color:#94a3b8;margin-top:4px}\
.qcm-report ul{margin:0;padding-left:18px}\
.qcm-report li{margin-bottom:4px}\
.qcm-report .ok{color:#16a34a}.qcm-report .warn{color:#d97706}.qcm-report .err{color:#dc2626}\
.qcm-check-result{padding:10px 12px;border-radius:6px;margin-bottom:10px;font-size:13px;line-height:1.7}\
.qcm-check-result.ok{background:#f0fdf4;border:1px solid #bbf7d0;color:#16a34a}\
.qcm-check-result.warn{background:#fffbeb;border:1px solid #fde68a;color:#92400e}\
.qcm-check-result.err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}\
.qcm-trend{display:flex;align-items:center;gap:4px;font-size:13px}\
.qcm-trend .arrow{font-size:16px}\
.qcm-trend.up{color:#dc2626}\
.qcm-trend.down{color:#d97706}\
.qcm-trend.flat{color:#64748b}\
.qcm-empty{padding:40px;text-align:center;color:#94a3b8;font-size:13px}\
';
  document.head.appendChild(style);

  /* ==================== 状态 ==================== */
  var ST = { tab: '指标定义库' };

  /* ==================== 数据：质控指标定义库（I1-I8） ==================== */
  var INDICATORS = [
    { id: 'QI-001', name: '确诊上报及时率', formula: '及时上报数 / 总上报数 × 100%', source: 'HIS', orgLevel: '省级', threshold: '≥90%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-15 王质控', auditLog: '2026-09-15 审核通过', issues: [] },
    { id: 'QI-002', name: 'TNM填报完整率', formula: 'TNM完整填报数 / 总手术病例数 × 100%', source: 'EMR', orgLevel: '院级', threshold: '≥80%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-20 李质控', auditLog: '2026-09-20 审核通过', issues: [] },
    { id: 'QI-003', name: '病理关键字段缺失率', formula: '缺失字段数 / 总字段数 × 100%', source: '病理系统', orgLevel: '院级', threshold: '≤5%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-08-10 张质控', auditLog: '2026-08-10 审核通过', issues: [] },
    { id: 'QI-004', name: 'MDT执行率', formula: '实际MDT讨论数 / 应讨论病例数 × 100%', source: 'HIS', orgLevel: '院级', threshold: '≥50%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-01 陈质控', auditLog: '2026-09-01 审核通过', issues: [] },
    { id: 'QI-005', name: '随访完成率', formula: '已完成随访数 / 应随访总数 × 100%', source: '随访系统', orgLevel: '省级', threshold: '≥85%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-25 刘质控', auditLog: '2026-09-25 审核通过', issues: [] },
    { id: 'QI-006', name: '转诊闭环率', formula: '闭环转诊数 /', source: 'HIS', orgLevel: '省级', threshold: '≥70%', status: '可疑', riskFlag: false, riskReason: '', lastModify: '2026-07-01 赵质控', auditLog: '2026-07-01 待复核', issues: ['公式分母缺失，"闭环转诊数"口径未定义'] },
    { id: 'QI-007', name: '形态学编码合规率', formula: '合规编码数 / 总编码数 × 100%', source: '病理系统', orgLevel: '省级', threshold: '≥95%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-08-20 周质控', auditLog: '2026-08-20 审核通过', issues: [] },
    { id: 'QI-008', name: '诊断依据充分率', formula: '充分依据数 / 总病例数 × 100%', source: '手工台账(未接入)', orgLevel: '院级', threshold: '≥90%', status: '可疑', riskFlag: false, riskReason: '', lastModify: '2026-06-15 吴质控', auditLog: '2026-06-15 待复核', issues: ['EMR与HIS口径冲突，暂取未接入的手工台账，来源不可信'] },
    { id: 'QI-009', name: '死亡补报率', formula: '补报死亡数 / 总死亡数 × 100%', source: '死因库', orgLevel: '省级', threshold: '≥95%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-30 郑质控', auditLog: '2026-09-30 审核通过', issues: [] },
    { id: 'QI-010', name: 'MV百分比（仅病理诊断比例）', formula: '病理诊断确诊数 / 总发病数 × 100%', source: '病理系统', orgLevel: '省级', threshold: '≥66%', status: '正常', riskFlag: false, riskReason: '', lastModify: '2026-09-30 系统管理员', auditLog: '2026-09-30 审核通过', issues: [] }
  ];

  /* 校验结果缓存 */
  var indFormulaResults = null;
  var indSourceResults = null;

  /* ==================== 数据：机构质控绩效快照（S1-S8） ==================== */
  var SNAPSHOTS = [
    { id: 'SS-2026-001', orgCode: '360000-JXSTH', orgName: '江西省肿瘤医院', period: '2026-10', timelyRate: 92.5, tnmRate: 85.3, pathMissRate: 3.2, mdtRate: 55.0, followupRate: 88.0, transferRate: 72.5, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] },
    { id: 'SS-2026-002', orgCode: '360000-NCYDY', orgName: '南昌大学第一附属医院', period: '2026-10', timelyRate: 89.0, tnmRate: 78.5, pathMissRate: 4.8, mdtRate: 48.0, followupRate: 82.0, transferRate: 68.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] },
    { id: 'SS-2026-003', orgCode: '360000-GZSTH', orgName: '赣州市肿瘤医院', period: '2026-10', timelyRate: 88.5, tnmRate: 81.0, pathMissRate: 5.5, mdtRate: 52.0, followupRate: 30.0, transferRate: 65.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: ['随访完成率从90%骤降至30%'] },
    { id: 'SS-2026-004', orgCode: '360000-JXSFY', orgName: '江西省妇幼保健院', period: '2026-10', timelyRate: 95.0, tnmRate: 88.0, pathMissRate: 2.1, mdtRate: 60.0, followupRate: 91.0, transferRate: 75.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] },
    { id: 'SS-2026-005', orgCode: '360000-SRSTH', orgName: '上饶市肿瘤医院', period: '2026-10', timelyRate: 75.0, tnmRate: 65.0, pathMissRate: 8.0, mdtRate: 35.0, followupRate: 70.0, transferRate: 50.0, genTime: '2026-11-01 03:00', lowQuality: false, lowQualityReason: '', issues: ['确诊上报及时率低于阈值90%', 'TNM填报完整率低于阈值80%', 'MDT执行率低于阈值50%'] },
    { id: 'SS-2026-006', orgCode: '360000-JXRMYY', orgName: '江西省人民医院', period: '2026-10', timelyRate: 91.0, tnmRate: 82.0, pathMissRate: 3.8, mdtRate: 50.0, followupRate: 86.0, transferRate: 71.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] },
    { id: 'SS-2026-007', orgCode: '360000-NCYDSAN', orgName: '南昌市第三医院', period: '2026-10(仅1-15日)', timelyRate: 87.0, tnmRate: 79.0, pathMissRate: 4.2, mdtRate: 45.0, followupRate: 80.0, transferRate: 66.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] },
    { id: 'SS-2026-008', orgCode: '360000-GNYXYDY', orgName: '赣南医学院第一附属医院', period: '2026-10', timelyRate: 90.0, tnmRate: 80.0, pathMissRate: 3.5, mdtRate: 53.0, followupRate: 84.0, transferRate: 69.0, genTime: '2026-11-01 02:00', lowQuality: false, lowQualityReason: '', issues: [] }
  ];

  /* 快照上一期数据（用于趋势/突变检测） */
  var SNAP_PREV = {
    'SS-2026-001': { timelyRate: 90.0, tnmRate: 83.0, pathMissRate: 2.8, mdtRate: 58.0, followupRate: 85.0, transferRate: 70.0 },
    'SS-2026-002': { timelyRate: 91.0, tnmRate: 80.0, pathMissRate: 4.0, mdtRate: 50.0, followupRate: 85.0, transferRate: 65.0 },
    'SS-2026-003': { timelyRate: 88.0, tnmRate: 82.0, pathMissRate: 4.5, mdtRate: 54.0, followupRate: 90.0, transferRate: 68.0 },
    'SS-2026-005': { timelyRate: 88.0, tnmRate: 75.0, pathMissRate: 6.0, mdtRate: 40.0, followupRate: 75.0, transferRate: 55.0 }
  };

  var snapValidation = null;
  var snapPeriodResults = null;

  /* ==================== 数据：质控预警与报告（W1-W8） ==================== */
  var WARNINGS = [
    { id: 'WRN-2026-001', type: 'TNM填报完整率低', org: '赣州市肿瘤医院', detail: '2026年10月TNM填报完整率85%，高于阈值80%仍触发预警（疑似规则误配）。涉及病例42例，责任科室：胸外科。', level: '黄色', reportId: 'RPT-2026-10-01', reportStatus: '已生成', reportTime: '2026-11-01 08:00', procStatus: '待处理', procPerson: '', procTime: '', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-002', type: '随访完成率骤降', org: '赣州市肿瘤医院', detail: '随访完成率从90%骤降至30%，降幅60%。涉及病例156例，责任科室：随访中心。', level: '红色', reportId: 'RPT-2026-10-02', reportStatus: '已生成', reportTime: '2026-11-01 08:05', procStatus: '已反馈', procPerson: '陈质控', procTime: '2026-11-02 10:30', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-003', type: 'MDT执行率低', org: '上饶市肿瘤医院', detail: 'MDT执行率35%，低于阈值50%。涉及III期及以上肿瘤病例28例，责任科室：肿瘤内科。', level: '橙色', reportId: 'RPT-2026-10-03', reportStatus: '已生成', reportTime: '2026-11-01 08:10', procStatus: '待处理', procPerson: '', procTime: '', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-004', type: '确诊上报及时率低', org: '上饶市肿瘤医院', detail: '确诊上报及时率75%，低于阈值90%。涉及漏报病例18例，责任科室：病案室。', level: '红色', reportId: 'RPT-2026-10-04', reportStatus: '已生成', reportTime: '2026-11-01 08:15', procStatus: '已关闭', procPerson: '刘质控', procTime: '2026-11-03 14:00', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-005', type: '病理关键字段缺失', org: '上饶市肿瘤医院', detail: '病理关键字段缺失率8%，超过阈值5%。涉及病理报告35份，责任科室：病理科。', level: '黄色', reportId: 'RPT-2026-10-05', reportStatus: '已生成', reportTime: '2026-11-01 08:20', procStatus: '待处理', procPerson: '', procTime: '', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-006', type: '数据源同步延迟', org: '南昌大学第一附属医院', detail: 'HIS与EMR数据同步延迟超过48小时，影响快照生成。涉及数据表12张，责任科室：信息科。', level: '橙色', reportId: 'RPT-2026-10-06', reportStatus: '生成中', reportTime: '2026-11-01 09:00', procStatus: '已反馈', procPerson: '王质控', procTime: '2026-11-01 15:00', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-007', type: '转诊闭环率低', org: '南昌市第三医院', detail: '转诊闭环率66%。', level: '黄色', reportId: 'RPT-2026-10-07', reportStatus: '已生成', reportTime: '2026-11-01 08:30', procStatus: '待处理', procPerson: '', procTime: '', invalid: false, invalidReason: '' },
    { id: 'WRN-2026-008', type: '诊断依据冲突', org: '江西省人民医院', detail: 'EMR诊断依据与病理系统记录不一致，涉及15例，责任科室：肿瘤内科。', level: '橙色', reportId: 'RPT-2026-10-08', reportStatus: '已生成', reportTime: '2026-11-01 08:35', procStatus: '已关闭', procPerson: '赵质控', procTime: '2026-11-04 09:00', invalid: false, invalidReason: '' }
  ];

  /* 预警触发规则定义（用于 W2 校验） */
  var WARN_RULES = [
    { typeKey: 'TNM', threshold: 80, operator: '<', desc: 'TNM填报完整率<80%则预警' },
    { typeKey: '及时率', threshold: 90, operator: '<', desc: '确诊上报及时率<90%则预警' },
    { typeKey: 'MDT', threshold: 50, operator: '<', desc: 'MDT执行率<50%则预警' },
    { typeKey: '缺失', threshold: 5, operator: '>', desc: '病理关键字段缺失率>5%则预警' }
  ];

  var warnLogicResults = null;
  var warnDetailResults = null;

  /* ==================== 修正意见存储 ==================== */
  var OPINIONS = [];

  /* ==================== 弹窗 ==================== */
  function showModal(title, bodyHtml, footHtml, wide) {
    closeModal();
    var mask = document.createElement('div');
    mask.className = 'qcm-modal-mask';
    mask.innerHTML = '<div class="qcm-modal' + (wide ? ' wide' : '') + '">' +
      '<div class="qcm-modal-head"><span class="qcm-modal-title">' + esc(title) + '</span>' +
      '<button class="qcm-modal-close" data-qcm="modal:close">&times;</button></div>' +
      '<div class="qcm-modal-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="qcm-modal-foot">' + footHtml + '</div>' : '') +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (ev) {
      if (ev.target === mask || (ev.target.closest && ev.target.closest('[data-qcm="modal:close"]'))) closeModal();
    });
  }
  function closeModal() {
    var existing = document.querySelector('.qcm-modal-mask');
    if (existing) existing.remove();
  }
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeModal();
  });

  /* 校验/验证类功能统一结果弹窗：把逐条结论持久呈现，避免"点完只有一闪而过的提示"。
     rows: [{ name, ok, tone?, detail }]，tone 缺省按 ok 推 ok/err。 */
  function showCheckResult(title, summaryHtml, rows, extraHtml) {
    var body = '<div class="qcm-report">' + summaryHtml +
      '<h4>逐条结果</h4>' +
      '<div class="qcm-tblwrap"><table class="qcm-tbl" style="min-width:620px"><thead><tr>' +
      '<th>校验对象</th><th class="center">结论</th><th>说明</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var tone = r.tone || (r.ok ? 'ok' : 'err');
        var label = r.ok ? '通过' : (tone === 'warn' ? '警告' : '异常');
        return '<tr><td>' + esc(r.name) + '</td>' +
          '<td class="center"><span class="qcm-badge ' + tone + '">' + label + '</span></td>' +
          '<td>' + esc(r.detail || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (extraHtml || '') + '</div>';
    showModal(title, body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>', true);
  }

  /* ==================== 页签① 质控指标定义库 ==================== */

  /* I2: 校验指标计算公式有效性 —— 语法+逻辑双校验 */
  function validateFormulas() {
    var results = [];
    INDICATORS.forEach(function (ind) {
      var f = ind.formula;
      var ok = false, msg = '', severity = 'pass';
      if (!f) { msg = '公式为空'; severity = 'error'; }
      else if (f.indexOf('/') === -1) { msg = '公式缺少除法运算符"/"，无法计算比率'; severity = 'error'; }
      else {
        /* 先判结构（分子/分母），再判百分比后缀——分母缺失比缺"×100%"严重，不能被 warn 掩盖 */
        var parts = f.split('/');
        if (parts.length !== 2) { msg = '公式含多个除号，结构不清晰'; severity = 'error'; }
        else if (!parts[0].trim() || !parts[1].trim()) { msg = '分子或分母为空，无法计算比率'; severity = 'error'; }
        else if (!/\d/.test(f) && !/[率数]/.test(f)) { msg = '公式缺少数值或字段引用'; severity = 'error'; }
        else if (!/×\s*100%?$/.test(f) && !/\*\s*100%?$/.test(f)) { msg = '公式未以"×100%"结尾，结果非百分比形式'; severity = 'warn'; }
        else { ok = true; msg = '公式语法正确，分子分母结构完整，结果为百分比'; severity = 'pass'; }
      }
      results.push({ id: ind.id, name: ind.name, formula: f, ok: ok, msg: msg, severity: severity });
    });
    indFormulaResults = results;
    /* I8: 公式校验失败+已有严重问题 → 自动标记高风险 */
    autoMarkRisk();
    var passCount = results.filter(function (r) { return r.ok; }).length;
    var failCount = results.length - passCount;
    var riskCount = INDICATORS.filter(function (i) { return i.riskFlag; }).length;
    showCheckResult('指标计算公式有效性校验结果',
      '<div class="qcm-check-result ' + (failCount ? 'warn' : 'ok') + '">共校验 ' + results.length + ' 项指标：' + passCount + ' 项公式正确、' + failCount + ' 项存在缺陷；系统自动标记 ' + riskCount + ' 项高风险并触发审查流程。</div>',
      results.map(function (r) {
        return { name: r.id + ' ' + r.name + '：' + (r.formula || '(空)'), ok: r.ok,
          tone: r.ok ? 'ok' : (r.severity === 'warn' ? 'warn' : 'err'), detail: r.msg };
      }));
  }

  /* I3: 验证数据来源一致性 —— 实际检测跨源冲突 */
  function validateSources() {
    var results = [];
    /* 收集每个数据源下的指标 */
    var sourceMap = {};
    INDICATORS.forEach(function (ind) {
      if (!sourceMap[ind.source]) sourceMap[ind.source] = [];
      sourceMap[ind.source].push(ind);
    });
    /* 检测冲突：同一概念指标来自不同系统 */
    var conflictPairs = [];
    INDICATORS.forEach(function (ind) {
      var conflicts = [];
      /* 检查该指标的 issues 中是否已标注口径冲突 */
      if (ind.issues.indexOf('数据来源EMR与HIS存在口径冲突') >= 0) {
        conflicts.push('指标在EMR和HIS中存在口径冲突');
      }
      /* 检查来源是否在可信源列表中 */
      var trustedSources = ['HIS', 'EMR', '病理系统', '随访系统', '死因库', '肿瘤登记系统'];
      if (trustedSources.indexOf(ind.source) < 0) {
        conflicts.push('数据来源"' + ind.source + '"不在可信源列表中');
      }
      results.push({ id: ind.id, name: ind.name, source: ind.source, ok: conflicts.length === 0, conflicts: conflicts });
    });
    indSourceResults = results;
    /* I8: 数据源不可靠 → 自动标记高风险 */
    autoMarkRisk();
    var sourceCount = Object.keys(sourceMap).length;
    var conflictCount = results.filter(function (r) { return !r.ok; }).length;
    var riskCount = INDICATORS.filter(function (i) { return i.riskFlag; }).length;
    showCheckResult('指标数据来源一致性验证结果',
      '<div class="qcm-check-result ' + (conflictCount ? 'warn' : 'ok') + '">共 ' + sourceCount + ' 个数据源、' + results.length + ' 项指标：' + conflictCount + ' 项存在跨源冲突或不可信来源；系统自动标记 ' + riskCount + ' 项高风险并触发审查流程。可信源：HIS / EMR / 病理系统 / 随访系统 / 死因库 / 肿瘤登记系统。</div>',
      results.map(function (r) {
        return { name: r.id + ' ' + r.name + '（' + r.source + '）', ok: r.ok,
          detail: r.ok ? '来源可信且口径一致' : r.conflicts.join('；') };
      }));
  }

  /* I8: 自动标记高风险指标 —— 校验后系统自动判定 */
  function autoMarkRisk() {
    INDICATORS.forEach(function (ind) {
      var reasons = [];
      /* 公式校验失败 */
      if (indFormulaResults) {
        var fr = indFormulaResults.find(function (r) { return r.id === ind.id; });
        if (fr && !fr.ok) reasons.push('公式校验失败：' + fr.msg);
      }
      /* 数据源冲突 */
      if (indSourceResults) {
        var sr = indSourceResults.find(function (r) { return r.id === ind.id; });
        if (sr && !sr.ok) reasons.push(sr.conflicts.join('；'));
      }
      /* 已有严重问题项 */
      if (ind.issues.length > 0) reasons.push('存在问题项：' + ind.issues.join('；'));
      /* 判定：有公式错误或数据源不可靠或严重问题 → 高风险 */
      if (reasons.length >= 2 || (reasons.length === 1 && (
        (indFormulaResults && indFormulaResults.find(function (r) { return r.id === ind.id; }) && !indFormulaResults.find(function (r) { return r.id === ind.id; }).ok) ||
        (indSourceResults && indSourceResults.find(function (r) { return r.id === ind.id; }) && !indSourceResults.find(function (r) { return r.id === ind.id; }).ok)
      ))) {
        ind.riskFlag = true;
        ind.riskReason = reasons.join('；');
      }
    });
  }

  /* I4: 输出指标配置合规性报告 */
  function showComplianceReport() {
    var total = INDICATORS.length;
    var formulaPass = indFormulaResults ? indFormulaResults.filter(function (r) { return r.ok; }).length : total;
    var sourceOk = indSourceResults ? indSourceResults.filter(function (r) { return r.ok; }).length : total;
    var riskCount = INDICATORS.filter(function (i) { return i.riskFlag; }).length;
    var issueCount = INDICATORS.filter(function (i) { return i.issues.length > 0; }).length;
    var thresholdOk = INDICATORS.filter(function (i) { return /≥|≤|>|</.test(i.threshold); }).length;
    var orgMatch = INDICATORS.filter(function (i) { return i.orgLevel === '省级' || i.orgLevel === '院级'; }).length;

    var checked = !!indFormulaResults && !!indSourceResults;
    var body = '<div class="qcm-report">' +
      '<div class="stat">' +
      '<div class="si"><div class="n">' + total + '</div><div class="l">指标总数</div></div>' +
      '<div class="si"><div class="n ok">' + (indFormulaResults ? formulaPass : '—') + '</div><div class="l">公式正确' + (indFormulaResults ? '' : '(未校验)') + '</div></div>' +
      '<div class="si"><div class="n ' + (riskCount > 0 ? 'err' : 'ok') + '">' + riskCount + '</div><div class="l">高风险(自动标记)</div></div>' +
      '<div class="si"><div class="n ' + (issueCount > 0 ? 'warn' : 'ok') + '">' + issueCount + '</div><div class="l">存在问题</div></div>' +
      '</div>' +
      (checked ? '' : '<div class="qcm-check-result warn">尚未完成全部校验，公式/数据源项显示为"未校验"。请先点击【校验公式有效性】【验证数据来源】后再查看完整结论。</div>') +
      '<h4>合规性分析</h4>' +
      '<ul>' +
      '<li><span class="' + (indFormulaResults ? (formulaPass === total ? 'ok' : 'warn') : 'warn') + '">' +
        (indFormulaResults ? '公式正确率：' + formulaPass + '/' + total + '（' + (formulaPass / total * 100).toFixed(1) + '%）' : '公式正确率：未校验') + '</span></li>' +
      '<li><span class="' + (indSourceResults ? (sourceOk === total ? 'ok' : 'warn') : 'warn') + '">' +
        (indSourceResults ? '数据源一致性：' + sourceOk + '/' + total + '（可信且无冲突）' : '数据源一致性：未验证') + '</span></li>' +
      '<li><span class="' + (thresholdOk === total ? 'ok' : 'warn') + '">阈值设定合理性：' + thresholdOk + '/' + total + '（含明确比较运算符）</span></li>' +
      '<li><span class="' + (orgMatch === total ? 'ok' : 'warn') + '">适用范围匹配度：' + orgMatch + '/' + total + '（省级/院级）</span></li>' +
      '<li><span class="' + (riskCount === 0 ? 'ok' : 'err') + '">高风险指标数（系统自动标记）：' + riskCount + '</span></li>' +
      '</ul>';

    if (riskCount > 0) {
      body += '<h4>高风险指标（系统自动标记，已触发审查流程）</h4><ul>';
      INDICATORS.filter(function (i) { return i.riskFlag; }).forEach(function (i) {
        body += '<li class="err"><b>' + esc(i.id) + ' ' + esc(i.name) + '</b>：' + esc(i.riskReason) + '</li>';
      });
      body += '</ul>';
    }
    if (issueCount > 0) {
      body += '<h4>问题清单</h4><ul>';
      INDICATORS.filter(function (i) { return i.issues.length > 0; }).forEach(function (i) {
        body += '<li class="warn"><b>' + esc(i.id) + ' ' + esc(i.name) + '</b>：' + i.issues.map(esc).join('；') + '</li>';
      });
      body += '</ul>';
    }
    body += '<h4>建议</h4><ul>';
    if (formulaPass < total) body += '<li>对' + (total - formulaPass) + '项公式语法异常的指标进行修正</li>';
    if (sourceOk < total) body += '<li>对' + (total - sourceOk) + '项数据源冲突的指标统一口径</li>';
    if (riskCount > 0) body += '<li>对' + riskCount + '项高风险指标触发审查流程</li>';
    if (formulaPass === total && issueCount === 0 && riskCount === 0) body += '<li class="ok">全部指标配置合规，无需整改</li>';
    body += '</ul></div>';

    showModal('指标配置合规性报告', body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>');
  }

  /* I5: 查询某指标的质控状态 */
  function showIndicatorDetail(indId) {
    var ind = INDICATORS.find(function (i) { return i.id === indId; });
    if (!ind) return;
    var fv = indFormulaResults ? indFormulaResults.find(function (r) { return r.id === indId; }) : null;
    var sv = indSourceResults ? indSourceResults.find(function (r) { return r.id === indId; }) : null;
    var body = '<div class="qcm-detail">' +
      '<div class="di"><span class="k">指标ID</span><span class="v">' + esc(ind.id) + '</span></div>' +
      '<div class="di"><span class="k">指标名称</span><span class="v">' + esc(ind.name) + '</span></div>' +
      '<div class="di"><span class="k">计算公式</span><span class="v">' + esc(ind.formula) + '</span></div>' +
      '<div class="di"><span class="k">数据来源</span><span class="v">' + esc(ind.source) + '</span></div>' +
      '<div class="di"><span class="k">适用层级</span><span class="v">' + esc(ind.orgLevel) + '</span></div>' +
      '<div class="di"><span class="k">预警阈值</span><span class="v">' + esc(ind.threshold) + '</span></div>' +
      '<div class="di"><span class="k">当前状态</span><span class="v">' + statusBadge(ind.status) + '</span></div>' +
      '<div class="di"><span class="k">高风险标记</span><span class="v">' + (ind.riskFlag ? '<span class="qcm-badge risk">高风险</span>' : '<span class="qcm-badge ok">否</span>') + '</span></div>' +
      '<div class="di"><span class="k">最后修改</span><span class="v">' + esc(ind.lastModify) + '</span></div>' +
      '<div class="di"><span class="k">审核记录</span><span class="v">' + esc(ind.auditLog) + '</span></div>' +
      '</div>';
    if (fv) {
      body += '<div class="qcm-check-result ' + (fv.ok ? 'ok' : (fv.severity === 'warn' ? 'warn' : 'err')) + '" style="margin-top:14px"><b>公式校验结果：</b>' + esc(fv.msg) + '</div>';
    }
    if (sv) {
      body += '<div class="qcm-check-result ' + (sv.ok ? 'ok' : 'warn') + '" style="margin-top:8px"><b>数据来源验证：</b>' + (sv.ok ? '数据来源可信且无冲突' : sv.conflicts.join('；')) + '</div>';
    }
    if (ind.riskFlag) {
      body += '<div class="qcm-check-result err" style="margin-top:8px"><b>系统自动标记为高风险，原因：</b>' + esc(ind.riskReason) + '</div>';
    }
    if (ind.issues.length > 0) {
      body += '<div class="qcm-check-result warn" style="margin-top:8px"><b>存在问题项：</b>' + ind.issues.map(esc).join('；') + '</div>';
    }
    body += '<div style="margin-top:14px;text-align:right"><button class="btn btn-primary btn-sm" data-qcm="ind:opinion:' + esc(indId) + '">提交修正意见</button></div>';
    showModal('指标详情 - ' + ind.id + ' ' + ind.name, body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>');
  }

  /* I6: 提交指标质控修正意见 */
  function showOpinionForm(scope, targetId) {
    var label = scope === 'indicator' ? '指标' : scope === 'snapshot' ? '快照' : '预警';
    var typeOptions = '';
    if (scope === 'indicator') {
      typeOptions = '<option>公式错误</option><option>阈值不合理</option><option>数据源冲突</option><option>统计口径问题</option><option>其他</option>';
    } else if (scope === 'snapshot') {
      typeOptions = '<option>数据异常</option><option>逻辑矛盾</option><option>统计周期问题</option><option>指标偏差</option><option>其他</option>';
    } else {
      typeOptions = '<option>预警应升级级别</option><option>预警应降级级别</option><option>预警准确性存疑</option><option>处理过程不当</option><option>其他</option>';
    }
    var body = '<div class="qcm-form">' +
      '<div class="qcm-form-item"><label>目标' + label + 'ID</label><input type="text" value="' + esc(targetId) + '" readonly id="qcm-op-target"></div>' +
      '<div class="qcm-form-item"><label>意见类型</label><select id="qcm-op-type">' + typeOptions + '</select></div>' +
      (scope === 'snapshot' ? '<div class="qcm-form-item"><label>责任人/责任科室</label><input type="text" id="qcm-op-responsible" placeholder="请输入责任人或科室"></div>' : '') +
      '<div class="qcm-form-item"><label>修正意见内容</label><textarea id="qcm-op-content" placeholder="请详细描述修改建议..."></textarea></div>' +
      '</div>';
    showModal('提交' + label + '质控修正意见', body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qcm="op:submit:' + scope + ':' + esc(targetId) + '">提交至管理员确认</button>');
  }

  function submitOpinion(scope, targetId) {
    var typeEl = document.getElementById('qcm-op-type');
    var contentEl = document.getElementById('qcm-op-content');
    var respEl = document.getElementById('qcm-op-responsible');
    var type = typeEl ? typeEl.value : '';
    var content = contentEl ? contentEl.value.trim() : '';
    var responsible = respEl ? respEl.value.trim() : '';
    if (!content) { toast('请填写修正意见内容'); return; }
    OPINIONS.push({ scope: scope, targetId: targetId, type: type, content: content, responsible: responsible, status: '待确认', submitTime: now(), submitter: '质控管理员（演示）' });
    closeModal();
    toast('修正意见已提交至管理员确认');
  }

  /* I7: 导出指标定义清单 */
  function exportIndicators() {
    var headers = ['指标ID', '指标名称', '计算公式', '数据来源', '适用层级', '预警阈值', '状态', '高风险(自动标记)', '高风险原因', '最后修改', '审核记录', '存在问题'];
    var rows = INDICATORS.map(function (i) {
      return [i.id, i.name, i.formula, i.source, i.orgLevel, i.threshold, i.status, i.riskFlag ? '是' : '否', i.riskReason || '', i.lastModify, i.auditLog, i.issues.join('；')];
    });
    exportCsv('质控指标定义清单_' + todayStr(), headers, rows);
    toast('已导出指标定义清单（CSV），含高风险自动标记结果');
  }

  /* I1 配套：定义库可维护（新增/修改）。定义变更 → 旧校验结论与自动标记失效，需重新校验，
     这样校验、合规报告、导出都基于同一份最新定义，闭环自洽。 */
  var DATA_SOURCES = ['HIS', 'EMR', '病理系统', '随访系统', '死因库', '肿瘤登记系统', '手工台账(未接入)'];
  var ORG_LEVELS = ['省级', '市级', '县级', '院级'];
  function fOpt(v, cur) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }
  function showIndicatorForm(id) {
    var isNew = (id === 'NEW');
    var ind = isNew ? { id: '', name: '', formula: '', source: 'HIS', orgLevel: '省级', threshold: '', status: '正常', issues: [] }
      : INDICATORS.find(function (i) { return i.id === id; });
    if (!ind) return;
    var body = '<div class="qcm-form">' +
      '<div class="qcm-form-item"><label>指标ID *' + (isNew ? '' : '（不可修改）') + '</label>' +
        '<input id="qcm-f-id" value="' + esc(ind.id) + '"' + (isNew ? ' placeholder="如 QI-011"' : ' readonly') + '></div>' +
      '<div class="qcm-form-item"><label>指标名称 *</label><input id="qcm-f-name" value="' + esc(ind.name) + '"></div>' +
      '<div class="qcm-form-item"><label>计算公式 *</label><input id="qcm-f-formula" value="' + esc(ind.formula) + '" placeholder="如 及时上报数 / 总上报数 × 100%"></div>' +
      '<div class="qcm-form-item"><label>数据来源</label><select id="qcm-f-source">' + DATA_SOURCES.map(function (s) { return fOpt(s, ind.source); }).join('') + '</select></div>' +
      '<div class="qcm-form-item"><label>适用机构层级</label><select id="qcm-f-level">' + ORG_LEVELS.map(function (s) { return fOpt(s, ind.orgLevel); }).join('') + '</select></div>' +
      '<div class="qcm-form-item"><label>预警阈值</label><input id="qcm-f-threshold" value="' + esc(ind.threshold) + '" placeholder="如 ≥90%"></div>' +
      '<div class="qcm-form-item"><label>质控状态</label><select id="qcm-f-status">' + ['正常', '可疑', '异常'].map(function (s) { return fOpt(s, ind.status); }).join('') + '</select></div>' +
      '<div class="qcm-form-item"><label>存在问题项（多个用；分隔）</label><input id="qcm-f-issues" value="' + esc((ind.issues || []).join('；')) + '"></div>' +
      '</div>';
    showModal(isNew ? '新增质控指标定义' : '修改质控指标定义 - ' + ind.id, body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qcm="ind:save:' + esc(id) + '">保存</button>');
  }
  function saveIndicator(id) {
    function v(x) { var e = document.getElementById(x); return e ? String(e.value).trim() : ''; }
    var newId = v('qcm-f-id'), name = v('qcm-f-name'), formula = v('qcm-f-formula');
    if (!newId || !name || !formula) { toast('指标ID、名称、计算公式为必填'); return; }
    if (id === 'NEW' && INDICATORS.some(function (i) { return i.id === newId; })) { toast('指标ID ' + newId + ' 已存在'); return; }
    var issuesRaw = v('qcm-f-issues');
    var issues = issuesRaw ? issuesRaw.split(/[；;]/).map(function (s) { return s.trim(); }).filter(Boolean) : [];
    var data = { name: name, formula: formula, source: v('qcm-f-source') || 'HIS',
      orgLevel: v('qcm-f-level') || '省级', threshold: v('qcm-f-threshold'),
      status: v('qcm-f-status') || '正常', issues: issues };
    if (id === 'NEW') {
      INDICATORS.push({ id: newId, name: data.name, formula: data.formula, source: data.source,
        orgLevel: data.orgLevel, threshold: data.threshold, status: data.status,
        riskFlag: false, riskReason: '', lastModify: now() + ' 质控管理员（演示）',
        auditLog: '新增待审核', issues: data.issues });
    } else {
      var t = INDICATORS.find(function (i) { return i.id === id; });
      if (!t) return;
      t.name = data.name; t.formula = data.formula; t.source = data.source;
      t.orgLevel = data.orgLevel; t.threshold = data.threshold; t.status = data.status;
      t.issues = data.issues; t.lastModify = now() + ' 质控管理员（演示）'; t.auditLog = '已修改，待重新审核';
    }
    /* 定义变更 → 旧校验结论与自动标记全部失效 */
    indFormulaResults = null; indSourceResults = null;
    INDICATORS.forEach(function (i) { i.riskFlag = false; i.riskReason = ''; });
    closeModal();
    refresh();
    toast((id === 'NEW' ? '已新增指标 ' : '已修改指标 ') + newId + '；校验结论已失效，请重新执行公式/数据源校验');
  }

  function renderIndicators() {
    var rows = INDICATORS.map(function (ind) {
      var fv = indFormulaResults ? indFormulaResults.find(function (r) { return r.id === ind.id; }) : null;
      var sv = indSourceResults ? indSourceResults.find(function (r) { return r.id === ind.id; }) : null;
      var formulaStatus = fv ? (fv.ok ? '<span class="qcm-badge ok">正确</span>' : (fv.severity === 'warn' ? '<span class="qcm-badge warn">警告</span>' : '<span class="qcm-badge err">异常</span>')) : '<span class="qcm-badge muted">未校验</span>';
      var sourceStatus = sv ? (sv.ok ? '<span class="qcm-badge ok">可信</span>' : '<span class="qcm-badge warn" title="' + esc(sv.conflicts.join('；')) + '">冲突</span>') : '<span class="qcm-badge muted">未验证</span>';
      var riskBadge = ind.riskFlag ? '<span class="qcm-badge risk" title="' + esc(ind.riskReason) + '">高风险</span>' : '<span class="qcm-badge ok">正常</span>';
      return '<tr>' +
        '<td><button class="qcm-link" data-qcm="ind:detail:' + esc(ind.id) + '">' + esc(ind.id) + '</button></td>' +
        '<td>' + esc(ind.name) + '</td>' +
        '<td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(ind.formula) + '">' + esc(ind.formula) + '</td>' +
        '<td>' + esc(ind.source) + '</td>' +
        '<td class="center">' + esc(ind.orgLevel) + '</td>' +
        '<td class="center">' + esc(ind.threshold) + '</td>' +
        '<td class="center">' + formulaStatus + '</td>' +
        '<td class="center">' + sourceStatus + '</td>' +
        '<td class="center">' + statusBadge(ind.status) + '</td>' +
        '<td class="center">' + riskBadge + '</td>' +
        '<td class="center"><button class="btn btn-ghost btn-xs" data-qcm="ind:edit:' + esc(ind.id) + '">编辑</button></td>' +
        '</tr>';
    }).join('');

    return '<div class="qcm-bar">' +
      '<div class="qcm-hint" style="margin:0">共 ' + INDICATORS.length + ' 项质控指标定义，可新增/修改。点击指标ID看详情；校验公式/数据来源后系统自动标记高风险。</div>' +
      '<div class="acts">' +
        '<button class="btn btn-primary btn-sm" data-qcm="ind:new">+ 新增指标</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="ind:validateFormula">校验公式有效性</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="ind:validateSource">验证数据来源</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="ind:report">合规性报告</button>' +
        '<button class="btn btn-primary btn-sm" data-qcm="ind:export">导出清单</button>' +
      '</div></div>' +
      '<div class="qcm-tblwrap"><table class="qcm-tbl"><thead><tr>' +
      '<th>指标ID</th><th>指标名称</th><th>计算公式</th><th>数据来源</th><th class="center">适用层级</th><th class="center">阈值</th><th class="center">公式状态</th><th class="center">数据源状态</th><th class="center">质控状态</th><th class="center">风险标记</th><th class="center">操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* ==================== 页签② 机构质控绩效快照 ==================== */

  /* S2: 校验绩效数据准确性 —— 范围+突变检测（silent=true 供异常清单内部取数，不弹结果窗） */
  function validateSnapAccuracy(silent) {
    var results = [];
    SNAPSHOTS.forEach(function (s) {
      var issues = [];
      /* 范围校验 */
      if (s.timelyRate < 0 || s.timelyRate > 100) issues.push('及时率超出合理范围');
      if (s.tnmRate < 0 || s.tnmRate > 100) issues.push('TNM率超出合理范围');
      if (s.pathMissRate < 0 || s.pathMissRate > 100) issues.push('缺失率超出合理范围');
      /* 突变检测 */
      var prev = SNAP_PREV[s.id];
      if (prev) {
        if (prev.followupRate != null && Math.abs(s.followupRate - prev.followupRate) > 20) {
          issues.push('随访完成率突变：' + prev.followupRate + '% → ' + s.followupRate + '%');
        }
        if (prev.timelyRate != null && Math.abs(s.timelyRate - prev.timelyRate) > 10) {
          issues.push('及时率突变：' + prev.timelyRate + '% → ' + s.timelyRate + '%');
        }
        if (prev.tnmRate != null && Math.abs(s.tnmRate - prev.tnmRate) > 15) {
          issues.push('TNM率突变：' + prev.tnmRate + '% → ' + s.tnmRate + '%');
        }
      }
      results.push({ id: s.id, orgName: s.orgName, ok: issues.length === 0, issues: issues });
    });
    snapValidation = results;
    /* S8: 严重缺失/明显错误 → 自动标记低质量 */
    autoMarkLowQuality();
    var issueCount = results.filter(function (r) { return !r.ok; }).length;
    var lowQCount = SNAPSHOTS.filter(function (s) { return s.lowQuality; }).length;
    if (silent) return;
    showCheckResult('绩效数据准确性校验结果',
      '<div class="qcm-check-result ' + (issueCount ? 'warn' : 'ok') + '">比对 ' + results.length + ' 家机构快照与原始数据源：' + issueCount + ' 家存在偏差或突变；系统自动标记 ' + lowQCount + ' 份低质量快照，已通知相关单位重新生成。</div>',
      results.map(function (r) {
        return { name: r.orgName + '（' + r.id + '）', ok: r.ok,
          detail: r.ok ? '各项指标与原始数据源一致，在合理区间内' : r.issues.join('；') };
      }));
  }

  /* S3: 验证统计周期完整性 */
  function validateSnapPeriod() {
    var results = [];
    SNAPSHOTS.forEach(function (s) {
      var ok = s.period && /^\d{4}-\d{2}$/.test(s.period);
      results.push({ id: s.id, orgName: s.orgName, period: s.period, ok: ok });
    });
    snapPeriodResults = results;
    /* S8: 周期不完整 → 也触发低质量标记 */
    autoMarkLowQuality();
    var incomplete = results.filter(function (r) { return !r.ok; }).length;
    showCheckResult('统计周期完整性验证结果',
      '<div class="qcm-check-result ' + (incomplete ? 'warn' : 'ok') + '">共 ' + results.length + ' 份快照：' + incomplete + ' 份未覆盖完整统计周期（整月），存在时段遗漏；周期异常的快照将触发低质量自动标记。</div>',
      results.map(function (r) {
        return { name: r.orgName + '（' + r.id + '）', ok: r.ok,
          detail: r.ok ? '统计周期完整：' + r.period : '周期不完整：' + r.period + '，存在部分时段数据遗漏' };
      }));
  }

  /* S8: 自动标记低质量快照 —— 校验后系统自动判定 */
  function autoMarkLowQuality() {
    SNAPSHOTS.forEach(function (s) {
      var reasons = [];
      /* 准确性校验发现问题 */
      if (snapValidation) {
        var sv = snapValidation.find(function (r) { return r.id === s.id; });
        if (sv && !sv.ok) reasons.push.apply(reasons, sv.issues);
      }
      /* 周期不完整 */
      if (snapPeriodResults) {
        var pv = snapPeriodResults.find(function (r) { return r.id === s.id; });
        if (pv && !pv.ok) reasons.push('统计周期不完整');
      }
      /* 多项指标低于阈值 → 严重缺失 */
      var belowThreshold = 0;
      if (s.timelyRate < 90) belowThreshold++;
      if (s.tnmRate < 80) belowThreshold++;
      if (s.mdtRate < 50) belowThreshold++;
      if (s.followupRate < 85) belowThreshold++;
      if (s.pathMissRate > 5) belowThreshold++;
      if (belowThreshold >= 3) reasons.push('多项指标低于阈值（' + belowThreshold + '项）');
      /* 判定：有突变+周期问题 或 多项指标低 → 低质量 */
      if (reasons.length >= 2 || belowThreshold >= 3) {
        s.lowQuality = true;
        s.lowQualityReason = reasons.join('；');
      }
    });
  }

  /* S4: 输出数据异常预警清单 */
  function showAnomalyList() {
    if (!snapValidation) validateSnapAccuracy(true);
    var anomalies = snapValidation.filter(function (r) { return !r.ok; });
    if (anomalies.length === 0) {
      showModal('数据异常预警清单', '<div class="qcm-check-result ok">未检测到异常波动，所有机构绩效数据正常。</div>',
        '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>');
      return;
    }
    var body = '<div class="qcm-report"><h4>数据异常预警清单</h4><p style="margin-bottom:12px;color:#64748b">以下机构在 ' + esc(SNAPSHOTS[0].period) + ' 周期内出现指标突变或数据偏差，需调查原因：</p><ul>';
    anomalies.forEach(function (a) {
      body += '<li class="warn"><b>' + esc(a.orgName) + '</b>（' + esc(a.id) + '）：' + a.issues.map(esc).join('；') + '</li>';
    });
    body += '</ul>';
    var lowQ = SNAPSHOTS.filter(function (s) { return s.lowQuality; });
    if (lowQ.length > 0) {
      body += '<h4>低质量快照（系统自动标记，已通知重新生成）</h4><ul>';
      lowQ.forEach(function (s) {
        body += '<li class="err"><b>' + esc(s.orgName) + '</b>：' + esc(s.lowQualityReason) + '</li>';
      });
      body += '</ul>';
    }
    body += '</div>';
    showModal('数据异常预警清单', body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>', true);
  }

  /* S5: 查询某机构的绩效质控状态（含趋势变化） */
  function showSnapshotDetail(ssId) {
    var s = SNAPSHOTS.find(function (x) { return x.id === ssId; });
    if (!s) return;
    var v = snapValidation ? snapValidation.find(function (r) { return r.id === ssId; }) : null;
    var prev = SNAP_PREV[s.id];

    function trendCell(cur, prevVal, suffix) {
      if (prevVal == null) return '<span class="qcm-trend flat">—（无上期数据）</span>';
      var diff = cur - prevVal;
      if (Math.abs(diff) < 0.1) return '<span class="qcm-trend flat"><span class="arrow">→</span>' + cur + suffix + '（持平）</span>';
      if (diff > 0) return '<span class="qcm-trend flat"><span class="arrow" style="color:#16a34a">↑</span>' + cur + suffix + '（较上期+' + diff.toFixed(1) + '）</span>';
      return '<span class="qcm-trend flat"><span class="arrow" style="color:#dc2626">↓</span>' + cur + suffix + '（较上期' + diff.toFixed(1) + '）</span>';
    }

    var body = '<div class="qcm-detail">' +
      '<div class="di"><span class="k">快照ID</span><span class="v">' + esc(s.id) + '</span></div>' +
      '<div class="di"><span class="k">机构编码</span><span class="v">' + esc(s.orgCode) + '</span></div>' +
      '<div class="di"><span class="k">机构名称</span><span class="v">' + esc(s.orgName) + '</span></div>' +
      '<div class="di"><span class="k">统计周期</span><span class="v">' + esc(s.period) + '</span></div>' +
      '<div class="di"><span class="k">确诊上报及时率</span><span class="v">' + trendCell(s.timelyRate, prev ? prev.timelyRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">TNM填报完整率</span><span class="v">' + trendCell(s.tnmRate, prev ? prev.tnmRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">病理缺失率</span><span class="v">' + trendCell(s.pathMissRate, prev ? prev.pathMissRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">MDT执行率</span><span class="v">' + trendCell(s.mdtRate, prev ? prev.mdtRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">随访完成率</span><span class="v">' + trendCell(s.followupRate, prev ? prev.followupRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">转诊闭环率</span><span class="v">' + trendCell(s.transferRate, prev ? prev.transferRate : null, '%') + '</span></div>' +
      '<div class="di"><span class="k">生成时间</span><span class="v">' + esc(s.genTime) + '</span></div>' +
      '<div class="di"><span class="k">质量标记</span><span class="v">' + (s.lowQuality ? '<span class="qcm-badge lowq" title="' + esc(s.lowQualityReason) + '">低质量</span>' : '<span class="qcm-badge ok">正常</span>') + '</span></div>' +
      '</div>';
    if (v && !v.ok) {
      body += '<div class="qcm-check-result warn" style="margin-top:14px"><b>校验发现问题：</b>' + v.issues.map(esc).join('；') + '</div>';
    }
    if (s.lowQuality) {
      body += '<div class="qcm-check-result err" style="margin-top:8px"><b>系统自动标记为低质量，原因：</b>' + esc(s.lowQualityReason) + '。已通知相关单位重新生成。</div>';
    }
    if (s.issues.length > 0) {
      body += '<div class="qcm-check-result err" style="margin-top:8px"><b>异常项：</b>' + s.issues.map(esc).join('；') + '</div>';
    }
    body += '<div style="margin-top:14px;text-align:right"><button class="btn btn-primary btn-sm" data-qcm="snap:opinion:' + esc(ssId) + '">提交快照质控意见</button></div>';
    showModal('绩效快照详情 - ' + s.orgName, body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>');
  }

  /* S7: 导出绩效快照汇总表（含排名） */
  function exportSnapshots() {
    /* 计算综合得分并排名 */
    var ranked = SNAPSHOTS.map(function (s) {
      var score = (
        s.timelyRate / 90 * 25 +
        s.tnmRate / 80 * 20 +
        (100 - s.pathMissRate) / 95 * 15 +
        s.mdtRate / 50 * 15 +
        s.followupRate / 85 * 15 +
        s.transferRate / 70 * 10
      );
      return { s: s, score: Math.min(100, score) };
    }).sort(function (a, b) { return b.score - a.score; });

    var headers = ['排名', '快照ID', '机构编码', '机构名称', '统计周期', '综合得分', '确诊上报及时率(%)', 'TNM填报完整率(%)', '病理缺失率(%)', 'MDT执行率(%)', '随访完成率(%)', '转诊闭环率(%)', '生成时间', '质量标记', '低质量原因'];
    var rows = ranked.map(function (r, i) {
      var s = r.s;
      return [i + 1, s.id, s.orgCode, s.orgName, s.period, r.score.toFixed(1), s.timelyRate, s.tnmRate, s.pathMissRate, s.mdtRate, s.followupRate, s.transferRate, s.genTime, s.lowQuality ? '低质量' : '正常', s.lowQualityReason || ''];
    });
    /* 汇总行 */
    rows.push(['', '', '', '汇总统计', '', '', 
      (SNAPSHOTS.reduce(function(s,x){return s+x.timelyRate;},0)/SNAPSHOTS.length).toFixed(1),
      (SNAPSHOTS.reduce(function(s,x){return s+x.tnmRate;},0)/SNAPSHOTS.length).toFixed(1),
      (SNAPSHOTS.reduce(function(s,x){return s+x.pathMissRate;},0)/SNAPSHOTS.length).toFixed(1),
      (SNAPSHOTS.reduce(function(s,x){return s+x.mdtRate;},0)/SNAPSHOTS.length).toFixed(1),
      (SNAPSHOTS.reduce(function(s,x){return s+x.followupRate;},0)/SNAPSHOTS.length).toFixed(1),
      (SNAPSHOTS.reduce(function(s,x){return s+x.transferRate;},0)/SNAPSHOTS.length).toFixed(1),
      '', SNAPSHOTS.filter(function(x){return x.lowQuality;}).length + '份低质量', '']);
    exportCsv('机构质控绩效快照汇总表_' + todayStr(), headers, rows);
    toast('已导出绩效快照汇总表（CSV），含综合得分排名与均值汇总');
  }

  function renderSnapshots() {
    var rows = SNAPSHOTS.map(function (s) {
      var qualityBadge = s.lowQuality ? '<span class="qcm-badge lowq" title="' + esc(s.lowQualityReason) + '">低质量</span>' : '<span class="qcm-badge ok">正常</span>';
      var timelyBadge = s.timelyRate >= 90 ? '<span class="qcm-badge ok">' + s.timelyRate + '%</span>' : '<span class="qcm-badge err">' + s.timelyRate + '%</span>';
      var tnmBadge = s.tnmRate >= 80 ? '<span class="qcm-badge ok">' + s.tnmRate + '%</span>' : '<span class="qcm-badge warn">' + s.tnmRate + '%</span>';
      var mdtBadge = s.mdtRate >= 50 ? '<span class="qcm-badge ok">' + s.mdtRate + '%</span>' : '<span class="qcm-badge warn">' + s.mdtRate + '%</span>';
      var fuBadge = s.followupRate >= 85 ? '<span class="qcm-badge ok">' + s.followupRate + '%</span>' : '<span class="qcm-badge err">' + s.followupRate + '%</span>';
      return '<tr>' +
        '<td><button class="qcm-link" data-qcm="snap:detail:' + esc(s.id) + '">' + esc(s.id) + '</button></td>' +
        '<td>' + esc(s.orgName) + '</td>' +
        '<td class="center">' + esc(s.period) + '</td>' +
        '<td class="center num">' + timelyBadge + '</td>' +
        '<td class="center num">' + tnmBadge + '</td>' +
        '<td class="center num">' + s.pathMissRate + '%</td>' +
        '<td class="center num">' + mdtBadge + '</td>' +
        '<td class="center num">' + fuBadge + '</td>' +
        '<td class="center num">' + s.transferRate + '%</td>' +
        '<td class="center">' + qualityBadge + '</td>' +
        '</tr>';
    }).join('');

    return '<div class="qcm-bar">' +
      '<div class="qcm-hint" style="margin:0">共 ' + SNAPSHOTS.length + ' 份机构绩效快照。绿色=达标，黄色=低于阈值，红色=严重偏离。点击快照ID查看详情含趋势变化。校验后系统自动标记低质量快照。</div>' +
      '<div class="acts">' +
        '<button class="btn btn-outline btn-sm" data-qcm="snap:validateAccuracy">校验数据准确性</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="snap:validatePeriod">验证周期完整性</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="snap:anomaly">异常预警清单</button>' +
        '<button class="btn btn-primary btn-sm" data-qcm="snap:export">导出汇总表</button>' +
      '</div></div>' +
      '<div class="qcm-tblwrap"><table class="qcm-tbl"><thead><tr>' +
      '<th>快照ID</th><th>机构名称</th><th class="center">周期</th><th class="center">及时率</th><th class="center">TNM率</th><th class="center">缺失率</th><th class="center">MDT率</th><th class="center">随访率</th><th class="center">转诊率</th><th class="center">质量标记</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* ==================== 页签③ 质控预警与报告生成 ==================== */

  /* W2: 校验预警触发逻辑合理性 —— 基于预设规则检查误报/漏报 */
  function validateWarnLogic() {
    var results = [];
    WARNINGS.forEach(function (w) {
      var issues = [];
      /* 从详情中提取数值 */
      var numMatch = w.detail.match(/(\d+(?:\.\d+)?)\s*%/);
      var num = numMatch ? parseFloat(numMatch[1]) : null;
      /* 逐条规则检查 */
      WARN_RULES.forEach(function (rule) {
        if (w.type.indexOf(rule.typeKey) < 0) return;
        if (num == null) { issues.push('预警详情中未提取到指标数值，无法校验触发逻辑'); return; }
        if (rule.operator === '<' && num >= rule.threshold) {
          issues.push(rule.desc + '，但实际值' + num + '%≥' + rule.threshold + '%，不应触发预警（疑似误报）');
        }
        if (rule.operator === '>' && num <= rule.threshold) {
          issues.push(rule.desc + '，但实际值' + num + '%≤' + rule.threshold + '%，不应触发预警（疑似误报）');
        }
      });
      results.push({ id: w.id, type: w.type, org: w.org, ok: issues.length === 0, issues: issues });
    });
    warnLogicResults = results;
    /* W8: 触发逻辑校验发现误报 → 自动标记无效 */
    autoMarkInvalid();
    var issueCount = results.filter(function (r) { return !r.ok; }).length;
    var invalidCount = WARNINGS.filter(function (w) { return w.invalid; }).length;
    showCheckResult('预警触发逻辑合理性校验结果',
      '<div class="qcm-check-result ' + (issueCount ? 'warn' : 'ok') + '">按预设规则（TNM&lt;80% / 及时率&lt;90% / MDT&lt;50% / 缺失率&gt;5%）校验 ' + results.length + ' 条预警：' + issueCount + ' 条疑似误报或漏报；系统自动标记 ' + invalidCount + ' 条无效并记录原因以优化规则。</div>',
      results.map(function (r) {
        return { name: r.id + ' ' + r.type + '（' + r.org + '）', ok: r.ok,
          detail: r.ok ? '触发符合预设规则' : r.issues.join('；') };
      }));
  }

  /* W3: 验证异常详情完整性 */
  function validateWarnDetail() {
    var results = [];
    WARNINGS.forEach(function (w) {
      var missing = [];
      if (!w.detail || w.detail.length < 20) missing.push('异常详情过短，缺乏上下文');
      if (w.detail.indexOf('病例') < 0 && w.detail.indexOf('例') < 0 && w.type.indexOf('同步') < 0 && w.type.indexOf('冲突') < 0) missing.push('缺少涉及病例/数据量信息');
      if (w.detail.indexOf('科室') < 0 && w.type.indexOf('同步') < 0) missing.push('缺少责任科室信息');
      results.push({ id: w.id, type: w.type, ok: missing.length === 0, missing: missing });
    });
    warnDetailResults = results;
    var incomplete = results.filter(function (r) { return !r.ok; }).length;
    showCheckResult('异常详情完整性验证结果',
      '<div class="qcm-check-result ' + (incomplete ? 'warn' : 'ok') + '">核查 ' + results.length + ' 条预警的异常详情（须含具体病例/数据量、时间、责任科室等上下文）：' + incomplete + ' 条信息不足，不便于整改。</div>',
      results.map(function (r) {
        return { name: r.id + ' ' + r.type, ok: r.ok,
          tone: r.ok ? 'ok' : 'warn',
          detail: r.ok ? '含病例、时间与责任科室，上下文完整' : r.missing.join('；') };
      }));
  }

  /* W8: 自动标记无效预警 —— 校验后系统自动判定 */
  function autoMarkInvalid() {
    WARNINGS.forEach(function (w) {
      /* 触发逻辑校验发现误报 → 标记无效 */
      if (warnLogicResults) {
        var lv = warnLogicResults.find(function (r) { return r.id === w.id; });
        if (lv && !lv.ok) {
          w.invalid = true;
          w.invalidReason = lv.issues.join('；');
        }
      }
    });
  }

  /* W4: 输出预警响应时效性报告 */
  function showResponseReport() {
    var total = WARNINGS.length;
    var pending = WARNINGS.filter(function (w) { return w.procStatus === '待处理'; }).length;
    var feedback = WARNINGS.filter(function (w) { return w.procStatus === '已反馈'; }).length;
    var closed = WARNINGS.filter(function (w) { return w.procStatus === '已关闭'; }).length;
    var invalid = WARNINGS.filter(function (w) { return w.invalid; }).length;
    var closeRate = total > 0 ? (closed / total * 100).toFixed(1) : '0';

    /* 计算响应时间 */
    var responseTimes = [];
    WARNINGS.forEach(function (w) {
      if (w.procTime && w.reportTime) {
        var diff = (new Date(w.procTime.replace(/-/g, '/')) - new Date(w.reportTime.replace(/-/g, '/'))) / 3600000;
        if (diff >= 0) responseTimes.push({ id: w.id, org: w.org, hours: diff });
      }
    });
    var avgHours = responseTimes.length > 0 ? (responseTimes.reduce(function (s, r) { return s + r.hours; }, 0) / responseTimes.length).toFixed(1) : '-';
    var slowOnes = responseTimes.filter(function (r) { return r.hours > 48; });

    /* 按级别统计 */
    var redCount = WARNINGS.filter(function (w) { return w.level === '红色'; }).length;
    var orangeCount = WARNINGS.filter(function (w) { return w.level === '橙色'; }).length;
    var yellowCount = WARNINGS.filter(function (w) { return w.level === '黄色'; }).length;

    var body = '<div class="qcm-report">' +
      '<div class="stat">' +
      '<div class="si"><div class="n">' + total + '</div><div class="l">预警总数</div></div>' +
      '<div class="si"><div class="n warn">' + pending + '</div><div class="l">待处理</div></div>' +
      '<div class="si"><div class="n ok">' + closed + '</div><div class="l">已关闭</div></div>' +
      '<div class="si"><div class="n ' + (invalid > 0 ? 'err' : 'ok') + '">' + invalid + '</div><div class="l">无效(自动标记)</div></div>' +
      '</div>' +
      '<h4>预警级别分布</h4>' +
      '<ul>' +
      '<li class="err">红色预警：' + redCount + ' 条</li>' +
      '<li class="warn">橙色预警：' + orangeCount + ' 条</li>' +
      '<li>黄色预警：' + yellowCount + ' 条</li>' +
      '</ul>' +
      '<h4>响应时效分析</h4>' +
      '<ul>' +
      '<li>平均响应时间：<b>' + avgHours + ' 小时</b></li>' +
      '<li>闭环率（已关闭/总数）：<b>' + closeRate + '%</b></li>' +
      '<li>响应迟缓（>48小时）：<b class="' + (slowOnes.length > 0 ? 'warn' : 'ok') + '">' + slowOnes.length + ' 个机构</b></li>' +
      '</ul>';
    if (slowOnes.length > 0) {
      body += '<h4>响应迟缓单位</h4><ul>';
      slowOnes.forEach(function (r) {
        body += '<li class="warn"><b>' + esc(r.org) + '</b>（' + esc(r.id) + '）：响应耗时 ' + r.hours.toFixed(1) + ' 小时</li>';
      });
      body += '</ul>';
    }
    if (pending > 0) {
      body += '<h4>待处理预警（需推动闭环）</h4><ul>';
      WARNINGS.filter(function (w) { return w.procStatus === '待处理'; }).forEach(function (w) {
        body += '<li class="warn"><b>' + esc(w.id) + '</b> ' + esc(w.type) + ' — ' + esc(w.org) + '</li>';
      });
      body += '</ul>';
    }
    if (invalid > 0) {
      body += '<h4>无效预警（系统自动标记，记录原因以优化规则）</h4><ul>';
      WARNINGS.filter(function (w) { return w.invalid; }).forEach(function (w) {
        body += '<li class="err"><b>' + esc(w.id) + '</b> ' + esc(w.type) + '：' + esc(w.invalidReason) + '</li>';
      });
      body += '</ul>';
    }
    body += '</div>';

    showModal('预警响应时效性报告', body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>', true);
  }

  /* W5: 查询某预警的处理状态 */
  function showWarningDetail(wrnId) {
    var w = WARNINGS.find(function (x) { return x.id === wrnId; });
    if (!w) return;
    var lv = warnLogicResults ? warnLogicResults.find(function (r) { return r.id === wrnId; }) : null;
    var dv = warnDetailResults ? warnDetailResults.find(function (r) { return r.id === wrnId; }) : null;
    var levelBadge = w.level === '红色' ? '<span class="qcm-badge err">红色</span>' :
      w.level === '橙色' ? '<span class="qcm-badge warn">橙色</span>' : '<span class="qcm-badge info">黄色</span>';
    var procBadge = w.procStatus === '待处理' ? '<span class="qcm-badge warn">待处理</span>' :
      w.procStatus === '已反馈' ? '<span class="qcm-badge info">已反馈</span>' : '<span class="qcm-badge ok">已关闭</span>';
    var body = '<div class="qcm-detail">' +
      '<div class="di"><span class="k">预警ID</span><span class="v">' + esc(w.id) + '</span></div>' +
      '<div class="di"><span class="k">异常类型</span><span class="v">' + esc(w.type) + '</span></div>' +
      '<div class="di"><span class="k">异常机构</span><span class="v">' + esc(w.org) + '</span></div>' +
      '<div class="di"><span class="k">预警级别</span><span class="v">' + levelBadge + '</span></div>' +
      '<div class="di"><span class="k">月度报告ID</span><span class="v">' + esc(w.reportId) + '</span></div>' +
      '<div class="di"><span class="k">报告状态</span><span class="v">' + esc(w.reportStatus) + '</span></div>' +
      '<div class="di"><span class="k">上报时间</span><span class="v">' + esc(w.reportTime) + '</span></div>' +
      '<div class="di"><span class="k">处理状态</span><span class="v">' + procBadge + '</span></div>' +
      '<div class="di"><span class="k">处理人</span><span class="v">' + esc(w.procPerson || '—') + '</span></div>' +
      '<div class="di"><span class="k">处理时间</span><span class="v">' + esc(w.procTime || '—') + '</span></div>' +
      '<div class="di"><span class="k">有效性标记</span><span class="v">' + (w.invalid ? '<span class="qcm-badge invalid" title="' + esc(w.invalidReason) + '">无效</span>' : '<span class="qcm-badge ok">有效</span>') + '</span></div>' +
      '</div>' +
      '<div style="margin-top:14px;padding:10px 12px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;font-size:13px;color:#334155;line-height:1.7"><b>异常详情：</b>' + esc(w.detail) + '</div>';
    if (lv && !lv.ok) {
      body += '<div class="qcm-check-result err" style="margin-top:8px"><b>触发逻辑校验：</b>' + lv.issues.map(esc).join('；') + '</div>';
    }
    if (dv && !dv.ok) {
      body += '<div class="qcm-check-result warn" style="margin-top:8px"><b>详情完整性：</b>' + dv.missing.map(esc).join('；') + '</div>';
    }
    if (w.invalid) {
      body += '<div class="qcm-check-result err" style="margin-top:8px"><b>系统自动标记为无效，原因：</b>' + esc(w.invalidReason) + '。已记录原因以优化规则。</div>';
    }
    body += '<div style="margin-top:14px;text-align:right"><button class="btn btn-primary btn-sm" data-qcm="warn:opinion:' + esc(wrnId) + '">提交预警质控意见</button></div>';
    showModal('预警详情 - ' + w.id, body,
      '<button class="btn btn-ghost btn-sm" data-qcm="modal:close">关闭</button>');
  }

  /* W7: 导出预警与报告汇总表（含统计信息） */
  function exportWarnings() {
    var headers = ['预警ID', '异常类型', '异常机构', '预警级别', '报告ID', '报告状态', '上报时间', '处理状态', '处理人', '处理时间', '有效性', '无效原因', '异常详情'];
    var rows = WARNINGS.map(function (w) {
      return [w.id, w.type, w.org, w.level, w.reportId, w.reportStatus, w.reportTime, w.procStatus, w.procPerson || '-', w.procTime || '-', w.invalid ? '无效' : '有效', w.invalidReason || '', w.detail];
    });

    /* 统计汇总行 */
    var total = WARNINGS.length;
    var pending = WARNINGS.filter(function (w) { return w.procStatus === '待处理'; }).length;
    var closed = WARNINGS.filter(function (w) { return w.procStatus === '已关闭'; }).length;
    var invalid = WARNINGS.filter(function (w) { return w.invalid; }).length;
    var closeRate = (closed / total * 100).toFixed(1);
    var typeMap = {};
    WARNINGS.forEach(function (w) { typeMap[w.type] = (typeMap[w.type] || 0) + 1; });
    var typeDist = Object.keys(typeMap).map(function (k) { return k + ':' + typeMap[k]; }).join('；');

    rows.push(['', '', '', '', '', '', '', '', '', '', '', '', '']);
    rows.push(['统计', '', '', '', '', '', '', '', '', '', '', '', '']);
    rows.push(['预警总数', total, '', '', '处理率', (closed / total * 100).toFixed(1) + '%', '', '待处理', pending, '', '', '无效', invalid, '']);
    rows.push(['级别分布', '红色' + WARNINGS.filter(function(w){return w.level==='红色';}).length + '/橙色' + WARNINGS.filter(function(w){return w.level==='橙色';}).length + '/黄色' + WARNINGS.filter(function(w){return w.level==='黄色';}).length, '', '', '', '', '', '', '', '', '', '', '']);
    rows.push(['类型分布', typeDist, '', '', '', '', '', '', '', '', '', '', '']);
    rows.push(['闭环率', closeRate + '%', '', '', '', '', '', '', '', '', '', '', '']);

    exportCsv('质控预警与报告汇总表_' + todayStr(), headers, rows);
    toast('已导出预警与报告汇总表（CSV），含类型分布、处理率、闭环率统计');
  }

  function renderWarnings() {
    var rows = WARNINGS.map(function (w) {
      var levelBadge = w.level === '红色' ? '<span class="qcm-badge err">红</span>' :
        w.level === '橙色' ? '<span class="qcm-badge warn">橙</span>' : '<span class="qcm-badge info">黄</span>';
      var procBadge = w.procStatus === '待处理' ? '<span class="qcm-badge warn">待处理</span>' :
        w.procStatus === '已反馈' ? '<span class="qcm-badge info">已反馈</span>' : '<span class="qcm-badge ok">已关闭</span>';
      var validBadge = w.invalid ? '<span class="qcm-badge invalid" title="' + esc(w.invalidReason) + '">无效</span>' : '<span class="qcm-badge ok">有效</span>';
      return '<tr>' +
        '<td><button class="qcm-link" data-qcm="warn:detail:' + esc(w.id) + '">' + esc(w.id) + '</button></td>' +
        '<td>' + esc(w.type) + '</td>' +
        '<td>' + esc(w.org) + '</td>' +
        '<td class="center">' + levelBadge + '</td>' +
        '<td>' + esc(w.reportId) + '</td>' +
        '<td class="center">' + esc(w.reportStatus) + '</td>' +
        '<td>' + esc(w.reportTime) + '</td>' +
        '<td class="center">' + procBadge + '</td>' +
        '<td class="center">' + validBadge + '</td>' +
        '</tr>';
    }).join('');

    return '<div class="qcm-bar">' +
      '<div class="qcm-hint" style="margin:0">共 ' + WARNINGS.length + ' 条质控预警记录。点击预警ID查看处理状态，支持触发逻辑校验、详情完整性验证、时效性报告与导出。校验后系统自动标记无效预警。</div>' +
      '<div class="acts">' +
        '<button class="btn btn-outline btn-sm" data-qcm="warn:validateLogic">校验触发逻辑</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="warn:validateDetail">验证详情完整性</button>' +
        '<button class="btn btn-outline btn-sm" data-qcm="warn:responseReport">时效性报告</button>' +
        '<button class="btn btn-primary btn-sm" data-qcm="warn:export">导出汇总表</button>' +
      '</div></div>' +
      '<div class="qcm-tblwrap"><table class="qcm-tbl"><thead><tr>' +
      '<th>预警ID</th><th>异常类型</th><th>异常机构</th><th class="center">级别</th><th>报告ID</th><th class="center">报告状态</th><th>上报时间</th><th class="center">处理状态</th><th class="center">有效性</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* ==================== 通用渲染 ==================== */
  function statusBadge(s) {
    if (s === '正常') return '<span class="qcm-badge ok">正常</span>';
    if (s === '可疑') return '<span class="qcm-badge warn">可疑</span>';
    if (s === '异常') return '<span class="qcm-badge err">异常</span>';
    return '<span class="qcm-badge muted">' + esc(s) + '</span>';
  }

  function renderTabs() {
    var tabs = [
      { id: '指标定义库', label: '质控指标定义库' },
      { id: '绩效快照', label: '机构质控绩效快照' },
      { id: '预警与报告', label: '质控预警与报告生成' }
    ];
    return '<div class="qcm-tabs">' + tabs.map(function (t) {
      return '<button class="qcm-tab ' + (ST.tab === t.id ? 'active' : '') + '" data-qcm="qcm:tab:' + t.id + '">' + t.label + '</button>';
    }).join('') + '</div>';
  }

  function renderContent() {
    if (ST.tab === '绩效快照') return renderSnapshots();
    if (ST.tab === '预警与报告') return renderWarnings();
    return renderIndicators();
  }

  function renderPage() {
    return '<div class="qcm-page">' +
      renderTabs() +
      renderContent() +
      '</div>';
  }

  function refresh() {
    var box = document.getElementById('pageContainer');
    if (box) {
      box.innerHTML = renderPage();
      try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e) {}
    }
  }

  /* ==================== 事件代理 ==================== */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-qcm]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qcm') || '';
    if (a.indexOf('qcm:') !== 0 && a.indexOf('ind:') !== 0 && a.indexOf('snap:') !== 0 &&
        a.indexOf('warn:') !== 0 && a.indexOf('op:') !== 0) return;

    function arg(pre) { return a.slice(pre.length); }
    function has(pre) { return a.indexOf(pre) === 0; }

    /* 页签切换 */
    if (has('qcm:tab:')) { ST.tab = arg('qcm:tab:'); refresh(); return; }

    /* 页签① 指标定义库 */
    if (a === 'ind:validateFormula') { validateFormulas(); refresh(); return; }
    if (a === 'ind:validateSource') { validateSources(); refresh(); return; }
    if (a === 'ind:report') { showComplianceReport(); return; }
    if (a === 'ind:export') { exportIndicators(); return; }
    if (a === 'ind:new') { showIndicatorForm('NEW'); return; }
    if (has('ind:edit:')) { showIndicatorForm(arg('ind:edit:')); return; }
    if (has('ind:save:')) { saveIndicator(arg('ind:save:')); return; }
    if (has('ind:detail:')) { showIndicatorDetail(arg('ind:detail:')); return; }
    if (has('ind:opinion:')) { showOpinionForm('indicator', arg('ind:opinion:')); return; }

    /* 页签② 绩效快照 */
    if (a === 'snap:validateAccuracy') { validateSnapAccuracy(); refresh(); return; }
    if (a === 'snap:validatePeriod') { validateSnapPeriod(); refresh(); return; }
    if (a === 'snap:anomaly') { showAnomalyList(); return; }
    if (a === 'snap:export') { exportSnapshots(); return; }
    if (has('snap:detail:')) { showSnapshotDetail(arg('snap:detail:')); return; }
    if (has('snap:opinion:')) { showOpinionForm('snapshot', arg('snap:opinion:')); return; }

    /* 页签③ 预警与报告 */
    if (a === 'warn:validateLogic') { validateWarnLogic(); refresh(); return; }
    if (a === 'warn:validateDetail') { validateWarnDetail(); refresh(); return; }
    if (a === 'warn:responseReport') { showResponseReport(); return; }
    if (a === 'warn:export') { exportWarnings(); return; }
    if (has('warn:detail:')) { showWarningDetail(arg('warn:detail:')); return; }
    if (has('warn:opinion:')) { showOpinionForm('warning', arg('warn:opinion:')); return; }

    /* 提交修正意见 */
    if (has('op:submit:')) {
      var parts = arg('op:submit:').split(':');
      submitOpinion(parts[0], parts.slice(1).join(':'));
      return;
    }
  });

  /* ==================== 路由接管 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === 'qc-monitor') {
      document.getElementById('pageContainer').innerHTML = renderPage();
      if (typeof setActiveMenu === 'function') setActiveMenu('qc-monitor');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('qc-monitor');
      if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0;
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* hash 直达 */
  document.addEventListener('DOMContentLoaded', function () {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
    if (h === 'qc-monitor' && typeof window.navigateTo === 'function') {
      window.navigateTo('qc-monitor');
    }
  });

  /* ==================== 对外暴露 ==================== */
  window.QCM = {
    render: renderPage,
    refresh: refresh,
    state: ST
  };

})();
