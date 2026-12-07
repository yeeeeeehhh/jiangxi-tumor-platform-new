/* analysis.js — 数据分析模块（完整交互版） */
(function () {
  'use strict';

  var PAGES = {
    'analysis-burden': { title: '疾病统计' },
    'analysis-progress': { title: '报卡工作量' },
    'analysis-quality': { title: '报卡质量监测' },
    'report-files': { title: '报表文件库' },
    'analysis-tpl': { title: '分析资产管理' },
    'analysis-export-tasks': { title: '导出任务中心' },
    'analysis-op-logs': { title: '查询操作日志' },
    'analysis-indicator': { title: '统计指标管理' },
    'analysis-missed-rate': { title: '漏报率分析' }
  };

  var DEFAULTS = {
    page: 'analysis-burden',
    event: '发病',
    metric: '数量',
    dimension: '部位',
    ageFilters: ['all'],
    ageOpen: false,
    cellMetric: '发病率', // 默认发病率 | 发病数 | 死亡数 | 死亡率
    resultAsChart: false,
    group: 'region',
    region: '江西省',
    regionOpen: false,
    scope: '按患者户籍地',
    cardRange: '有效报卡',
    dateType: '确诊日期',
    dateStart: '2014-01-01',   // 恒为数据起始日（见 DATA_START），只作区间起点
    dateEnd: '2026-12-31',     // 用户选择的“收尾时间”
    __lastValidEnd: '2026-12-31', // 非法输入时回滚用的最近有效值
    dateRangeOpen: false,
    year: '2026',
    sex: '合计',
    disease: ['all'],
    diseaseOpen: false,
    chartsCollapsed: false,
    highlight: '',
    onlyAbnormal: false,
    /* 统计指标时间趋势（2026-11-23）：趋势面板开关 / 时间跨度（年）/ 被隐藏的序列 key */
    trendOpen: false,
    trendSpan: '5',
    trendView: 'cards',
    trendHidden: null, // null = 尚未调整，按 TREND_DEFAULT_HIDDEN 取舍
    abnormalSite: null,
    qualityTab: 'process',
    /* 数据质量评估报告（2026-11-13 新增）：'' = 报卡监测表格，'list' = 报告查询，'detail' = 报告详情
       2026-11-30：'qcPreviewId' 为生成后的文字版预览弹窗（对齐死亡信息列表的报告形式） */
    qcReportView: '',
    qcReportDetailId: '',
    qcPreviewId: '',
    qcReportKeyword: '',
    qcReportYear: '全部',
    crossTpl: 'site_sex',
    crossRow: 'ICD',
    crossCol: '性别',
    crossDateType: '上报日期',
    crossRange: '有效报卡',
    crossIcd: 'ICD-10（明细类）',
    crossAge: '5岁组',
    crossDateStart: '2025-01-01',
    crossDateEnd: '2025-12-31',
    showCompare: false,
    queried: true,
    fileKeyword: '',
    fileDateStart: '2026-01-01',
    fileDateEnd: '2026-06-30',
    previewId: null,
    uploadOpen: false,
    fileSelectedIds: [],
    /* A~E 新增状态（最小可用） */
    modal: null,
    sort: { key: 'time', dir: 'desc' },
    queryId: null,
    chartType: '柱状图',
    chartColor: '#3b82f6',
    tplKeyword: '',
    /* 查询操作日志（L6）：用户 / 操作类型 / 起止日期 三个检索条件 */
    logUser: '',
    logType: '全部',
    logFrom: '',
    logTo: '',
    assetTab: 'tpl'
  };

  var state = Object.assign({}, DEFAULTS);

  /* 部位主数据（mock）。
     2026-10-28 需求：ICD 与部位拆成两个字段，统计口径以 ICD 组为准。
     - icd：ICD-10 组（3 位类目，如 C18），是统计分组键（统计口径），决定一行；
     - site：解剖部位名称（如「结肠」），只用于展示，不参与分组；
     - inc/death：该 ICD 组例数；mv/dco/ub：计数，比例一律由分子/分母现算，不对百分数求平均。 */
  var SITES = [
    { icd: 'C50', site: '乳腺', inc: 1268, death: 218, mv: 1148, dco: 16, ub: 9 },
    { icd: 'C34', site: '肺', inc: 1562, death: 796, mv: 1132, dco: 101, ub: 21 },
    { icd: 'C16', site: '胃', inc: 1017, death: 372, mv: 745, dco: 61, ub: 18 },
    { icd: 'C18', site: '结肠', inc: 846, death: 214, mv: 669, dco: 28, ub: 10 },
    { icd: 'C22', site: '肝', inc: 734, death: 348, mv: 468, dco: 82, ub: 14 },
    { icd: 'C80', site: '原发部位不明', inc: 52, death: 44, mv: 6, dco: 18, ub: 28 }
  ].map(function (s) {
    /* 兼容旧代码：id 用于疾病范围与筛选；name 用于预警规则/工单去重的「ICD 部位」键。
       新一轮展示请分别读取 icd / site 两个字段，不要再拼串。 */
    s.id = s.icd;
    s.name = s.icd + ' ' + s.site;
    return s;
  });
  // 国家癌症中心 / IARC 登记质量纳入参考阈值（全部恶性肿瘤合计口径）
  var QC_THRESH = {
    mvMin: 66,
    hvMin: 60,
    dcoMax: 15,
    miMin: 0.6,
    miMax: 0.8,
    ubMax: 5,
    ouMax: 5,
    ageUnkMax: 1,
    sexUnkMax: 0.5,
    morphUnkMax: 10,
    site9Max: 25,
    stageMissMax: 40,
    tnmMissMax: 45,
    lostMax: 20,
    timelyMin: 80,
    delayDaysMax: 30,
    dupMax: 3,
    auditPassMin: 85,
    deathMatchMin: 70,
    icdConsistMin: 95,
    followCompleteMin: 80
  };
  window.QC_THRESH = QC_THRESH;   /* 质控五层体系引用同一口径 */
  /* 各部位粗率相对近三年均值的偏离幅度（mock）：正值=高于基线，负值=低于基线；null=不参与率值预警 */
  var RATE_DEV = {
    'C50 乳腺': { inc: 0.23, mor: 0.08 },
    'C34 肺': { inc: 0.06, mor: 0.31 },
    'C16 胃': { inc: -0.02, mor: -0.27 },
    'C18 结肠': { inc: 0.28, mor: 0.11 },
    'C22 肝': { inc: -0.31, mor: -0.19 },
    'C80 原发部位不明': null,
    '全癌种合计': { inc: 0.12, mor: 0.09 }
  };
  var AGE_LABELS = [
    '0-4岁', '5-9岁', '10-14岁', '15-19岁', '20-24岁', '25-29岁',
    '30-34岁', '35-39岁', '40-44岁', '45-49岁', '50-54岁', '55-59岁',
    '60-64岁', '65-69岁', '70-74岁', '75-79岁', '80-84岁', '85岁及以上'
  ];
  // 发病/死亡随年龄升高的示意权重；人口结构示意权重（均已归一）
  var AGE_SHARE = [
    0.002, 0.004, 0.006, 0.010, 0.015, 0.022,
    0.030, 0.040, 0.050, 0.060, 0.075, 0.090,
    0.100, 0.110, 0.115, 0.100, 0.055, 0.016
  ];
  var AGE_POP = [
    0.055, 0.057, 0.060, 0.064, 0.068, 0.071,
    0.074, 0.071, 0.068, 0.066, 0.064, 0.060,
    0.055, 0.049, 0.044, 0.033, 0.022, 0.019
  ];
  // Segi's 世界标准人口（IARC / 国家癌症中心世标率）与 2000 年中国标准人口（中标率）：
  // 权重单源——优先取「人口基数管理 · 标准人口结构模板」注册表（内置模板同值），取不到时回退本地副本
  var SEGI_W = (window.StdPopTpl && StdPopTpl.weights('world')) || [
    12000, 10000, 9000, 9000, 8000, 8000,
    6000, 6000, 6000, 6000, 5000, 4000,
    4000, 3000, 2000, 1000, 500, 500
  ];
  var CN2000_W = (window.StdPopTpl && StdPopTpl.weights('cn')) || [
    7015, 7523, 8491, 8559, 7598, 7559,
    8212, 8870, 8120, 7302, 5911, 4578,
    3388, 2657, 1948, 1328, 712, 345
  ];
  var CUM_AGE_END = 14; // 0-74 岁对应 0-4 … 70-74（15 个五岁组）
  var BASE_POP = 9823000;
  var DISEASES = [
    { id: 'all', label: '全部肿瘤' },
    { id: 'digestive', label: '消化系统' },
    { id: 'C16', label: 'C16 胃' },
    { id: 'C18', label: 'C18 结肠' },
    { id: 'C22', label: 'C22 肝' },
    { id: 'C34', label: 'C34 肺' },
    { id: 'C50', label: 'C50 乳腺' }
  ];
  var REGION_FACTOR = { '江西省': 1, '南昌市': 0.42, '赣州市': 0.28, '九江市': 0.18 };
  var YEAR_FACTOR = { '2026': 1.02, '2025': 1, '2024': 0.94, '2023': 0.88 };
  var SEX_FACTOR = { '合计': 1, '男': 0.54, '女': 0.46 };
  var RANGE_FACTOR = { '有效报卡': 1, '全部报卡': 1.12 };
  var DATETYPE_FACTOR = { '确诊日期': 1, '上报日期': 1.04, '死亡日期': 0.97 };

  var reportFiles = [
    { id: 1, fileName: '2025年度江西省肿瘤发病死亡报表.pdf', org: '江西省肿瘤登记中心', pages: 42, uploadTime: '2026-03-12 10:22', remark: '省级汇总' },
    { id: 2, fileName: '南昌市2025年报卡完整性专题.pdf', org: '南昌市肿瘤登记中心', pages: 18, uploadTime: '2026-04-08 15:40', remark: '' },
    { id: 3, fileName: '赣州市月报卡趋势分析.pdf', org: '赣州市肿瘤登记中心', pages: 11, uploadTime: '2026-05-21 09:05', remark: '内部参阅' }
  ];
  var nextFileId = 4;

  function injectStyles() {
    var style = document.getElementById('da-styles');
    if (!style) {
      style = document.createElement('style');
      style.id = 'da-styles';
      document.head.appendChild(style);
    }
    style.textContent = [
      '.da-page{display:flex;flex-direction:column;gap:12px}',
      '.da-scope,.da-viz-bar{display:none!important}',
      '.da-progress-viz-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 10px}',
      '.da-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-bottom:8px;border-bottom:1px solid var(--border)}',
      '.da-head h3{margin:0;font-size:17px;font-weight:700;color:#1e293b}',
      '.da-head p{margin:2px 0 0;font-size:12px;color:#94a3b8}',
      '.da-filter{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 8px;padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:6px}',
      '.da-filter .form-group,.da-field{display:flex;flex-direction:column;gap:3px;margin:0;min-width:0;flex:0 0 auto}',
      '.da-filter .form-group{width:108px}',
      '.da-filter .form-group.search-group{width:300px;flex:1 1 220px;max-width:100%}',
      '.da-filter .form-group.wide{width:132px;flex:0 0 132px}',
      '.da-table-tools{display:flex;align-items:center;gap:12px;margin:4px 0 8px;flex-wrap:wrap}',
      '.da-table-tools .btn{height:28px;padding:0 12px;font-size:12px}',
      '.da-result-chart{display:grid;grid-template-columns:1fr;gap:12px}',
      '.da-result-chart.dual{grid-template-columns:1fr 1fr}',
      '.da-heat-scroll{overflow:auto;max-width:100%}',
      '.da-heat-scroll .da-heat{min-width:720px}',
      '.da-check-box{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#334155;white-space:nowrap;cursor:pointer}',
      '.da-check-box input[type=checkbox]{width:15px;height:15px;accent-color:var(--primary);cursor:pointer;margin:0}',
      '.da-filter .form-group.period-field{width:196px;flex:0 0 196px;position:relative;overflow:visible}',
      '.da-filter .form-group.disease-multi{width:210px;flex:0 0 210px;position:relative;overflow:visible}',
      '.da-filter .form-group.age-multi{width:200px;flex:0 0 200px;position:relative;overflow:visible}',
      '.da-filter select,.da-filter input:not([type=checkbox]):not([type=radio]){width:100%!important;max-width:100%;box-sizing:border-box;height:32px;padding:0 8px;font-size:13px}',
      '.da-dr{position:relative;width:100%}',
      '.da-dr-input{width:100%;height:32px;padding:0 28px 0 8px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;color:#1f2937;cursor:pointer;display:flex;align-items:center;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box}',
      '.da-dr-input:hover,.da-dr.open .da-dr-input{border-color:var(--primary)}',
      '.da-dr-arrow{position:absolute;right:10px;top:50%;transform:translateY(-50%);color:#94a3b8;pointer-events:none;font-size:12px}',
      '.da-dr.open .da-dr-arrow{transform:translateY(-50%) rotate(180deg)}',
      '.da-dr-panel{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:50;width:340px;background:#fff;border:1px solid #d1d8e0;border-radius:6px;box-shadow:0 8px 24px rgba(15,23,42,.12);padding:12px;box-sizing:border-box}',
      '.da-dr.open .da-dr-panel{display:block}',
      '.da-dr-presets{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}',
      '.da-dr-hint{padding:0 0 8px;font-size:11.5px;color:#64748b;line-height:1.5}',
      '.da-scope-line{margin:-4px 0 8px;font-size:12px;color:#64748b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:6px 10px;line-height:1.6}',
      '.da-dr-preset{padding:4px 10px;border:1px solid #e2e8f0;border-radius:4px;background:#fff;color:#475569;cursor:pointer;font-size:12px}',
      '.da-dr-preset:hover{background:var(--primary-soft);color:var(--primary);border-color:var(--primary)}',
      '.da-dr-preset.active{background:var(--primary);border-color:var(--primary);color:#fff}',
      '.da-dr-row{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
      '.da-dr-row label{font-size:12px;color:#64748b;width:32px;flex:0 0 32px}',
      '.da-dr-row input[type=date]{flex:1;width:auto!important;max-width:none;height:32px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;box-sizing:border-box}',
      '.da-dr-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}',
      '.da-multi-btn{width:100%;height:32px;padding:0 28px 0 8px;border:1px solid #d1d8e0;border-radius:4px;background:#fff url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%2364748b\' d=\'M3 4.5L6 8l3-3.5\'/%3E%3C/svg%3E") no-repeat right 8px center;font-size:13px;color:#1e293b;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.da-multi-btn:hover,.da-multi-btn.open{border-color:var(--primary)}',
      /* 标签式多选：按钮内显示已选项 ×，超出两项折叠为 +N */
      '.da-chip-btn{display:flex;align-items:center;gap:4px;padding:0 26px 0 6px;height:32px}',
      '.da-chip{display:inline-flex;align-items:center;gap:4px;max-width:110px;height:24px;padding:0 6px;border-radius:4px;background:#eef2ff;color:#4b5563;font-size:12px;line-height:1;white-space:nowrap;overflow:hidden;pointer-events:none}',
      '.da-chip-all{background:#eef2ff;color:#4b5563}',
      '.da-chip-x{pointer-events:auto;width:14px;height:14px;border:0;background:transparent;color:#9aa0aa;cursor:pointer;font-size:12px;line-height:1;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:50%}',
      '.da-chip-x:hover{background:rgba(75,85,99,.14);color:#4b5563}',
      '.da-chip-more{flex:0 0 auto;height:22px;padding:0 5px;border-radius:3px;background:#f1f5f9;color:#64748b;font-size:12px;display:inline-flex;align-items:center}',
      /* 行政区划树 */
      '.da-filter .form-group.region-multi{width:240px;flex:0 0 240px;position:relative;overflow:visible}',
      '.da-region-panel{position:absolute;left:0;top:calc(100% + 4px);z-index:50;min-width:180px;width:max-content;max-width:260px;background:#fff;border:1px solid #d1d8e0;border-radius:6px;box-shadow:0 8px 24px rgba(15,23,42,.12);padding:6px 0;max-height:300px;overflow:auto}',
      '.da-region-prov{font-weight:600;color:#1f2329}',
      '.da-region-children{padding-left:14px;border-left:1px dashed #eef2f7;margin-left:14px}',
      '.da-region-children .da-multi-item{padding-left:10px}',
      '.da-multi-panel{position:absolute;left:0;top:calc(100% + 4px);z-index:50;min-width:240px;width:max-content;max-width:320px;background:#fff;border:1px solid #d1d8e0;border-radius:6px;box-shadow:0 8px 24px rgba(15,23,42,.12);padding:6px 0;max-height:280px;overflow:auto}',
      '.da-multi-item{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;padding:8px 12px;margin:0;font-size:13px;font-weight:400;color:#334155;cursor:pointer;white-space:nowrap;line-height:1.3}',
      '.da-multi-item span{flex:1 1 auto;min-width:0;white-space:nowrap;writing-mode:horizontal-tb;text-orientation:mixed}',
      '.da-filter .form-group.disease-multi .da-multi-item input[type=checkbox],.da-filter .form-group.age-multi .da-multi-item input[type=checkbox]{width:14px!important;height:14px!important;min-width:14px;max-width:14px;margin:0;padding:0;flex:0 0 14px;border:1px solid #cbd5e1;border-radius:3px;accent-color:var(--primary);cursor:pointer}',
      '.da-multi-item:hover{background:#f1f5f9}',
      '.da-multi-hint{padding:4px 12px 8px;font-size:11px;color:#94a3b8;white-space:normal;line-height:1.4}',
      '.da-field{flex:0 0 auto}',
      '.da-seg{display:inline-flex;height:32px;border:1px solid #d1d8e0;border-radius:4px;overflow:hidden;background:#fff;flex:0 0 auto}',
      '.da-filter .form-group label,.da-field>label,.da-field>.da-label{font-size:12px;color:#64748b;line-height:1.2;white-space:nowrap}',
      '.da-seg button{height:32px;padding:0 12px;border:0;border-right:1px solid #d1d8e0;background:#fff;color:#475569;font-size:12px;cursor:pointer;white-space:nowrap}',
      '.da-seg button:last-child{border-right:0}',
      '.da-seg button:hover{background:#f8fafc;color:var(--primary)}',
      '.da-seg button.active{background:var(--primary);color:#fff}',
      '.da-actions{display:flex;gap:6px;margin-left:auto;align-items:center;padding-bottom:0}',
      '.da-actions .btn{height:32px}',
      '.da-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
      '.da-kpi{padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:#fff}',
      '.da-kpi-label{font-size:11px;color:#64748b;margin-bottom:2px}',
      '.da-kpi-value{font-size:18px;font-weight:700;color:var(--primary)}',
      '.da-kpi-sub{font-size:11px;color:#94a3b8;margin-top:1px}',
      '.da-rate{display:inline;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.da-rate-unit{font-size:11px;color:#94a3b8;font-weight:500;margin-left:1px}',
      '.da-kpi-value .da-rate{display:inline-block}',
      '.da-kpi.clickable{cursor:pointer}',
      '.da-kpi.clickable:hover{border-color:var(--primary)}',
      '.da-kpi-strip{display:flex;flex-wrap:wrap;align-items:center;gap:6px 28px;padding:8px 14px;border:1px solid var(--border);border-radius:6px;background:#f8fafc}',
      '.da-kpi-strip .da-kpi-item{display:inline-flex;align-items:baseline;gap:6px}',
      '.da-kpi-strip .da-kpi-label{font-size:12px;color:#64748b;margin:0}',
      '.da-kpi-strip .da-kpi-value{font-size:15px;font-weight:700;color:var(--primary)}',
      '.da-kpi-strip .da-kpi-sub{font-size:11px;color:#94a3b8;margin:0}',
      '.da-viz-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}',
      '.da-viz{display:grid;grid-template-columns:1.35fr 1fr;gap:12px}',
      '.da-viz.hidden{display:none}',
      '.da-chart{border:1px solid var(--border);border-radius:6px;background:#fff;padding:10px 12px}',
      '.da-chart h4{margin:0 0 8px;font-size:13px;font-weight:600;color:#475569}',
      '.da-hbar{display:flex;flex-direction:column;gap:7px}',
      '.da-hbar-row{display:grid;grid-template-columns:92px 1fr 52px;gap:8px;align-items:center;cursor:pointer;padding:2px 4px;border-radius:4px}',
      '.da-hbar-row:hover,.da-hbar-row.active{background:var(--primary-soft)}',
      '.da-hbar-label{font-size:12px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.da-hbar-track{height:12px;background:#eef2f7;border-radius:999px;overflow:hidden}',
      '.da-hbar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#5b8def,var(--primary))}',
      '.da-hbar-val{font-size:11px;color:var(--primary);font-weight:600;text-align:right}',
      '.da-vline{display:flex;align-items:flex-end;gap:3px;height:150px;padding-top:8px;border-bottom:1px solid #e2e8f0}',
      '.da-vline-col{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px;cursor:pointer}',
      '.da-vline-col:hover .da-vline-bar,.da-vline-col.active .da-vline-bar{outline:2px solid rgba(61,90,128,.35)}',
      '.da-vline-bar{width:100%;max-width:18px;min-height:2px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,#5b8def,var(--primary))}',
      '.da-vline-lab{font-size:9px;color:#64748b;transform:rotate(-40deg);transform-origin:center top;white-space:nowrap;margin-top:10px;height:28px}',
      '.da-heat{display:grid;gap:3px}',
      '.da-heat-cell{min-height:28px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:11px;cursor:default}',
      '.da-heat-cell.clickable{cursor:pointer}',
      '.da-quality-tabs{display:flex;gap:0;margin-bottom:12px;border:1px solid var(--border);border-radius:6px;overflow:hidden;background:#fff;width:fit-content;max-width:100%}',
      '.da-quality-tabs button{height:36px;padding:0 16px;border:0;border-right:1px solid var(--border);background:#fff;color:#64748b;font-size:13px;cursor:pointer}',
      '.da-quality-tabs button:last-child{border-right:0}',
      '.da-quality-tabs button:hover{color:var(--primary);background:#f8fafc}',
      '.da-quality-tabs button.active{background:var(--primary);color:#fff}',
      '.da-gauge-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}',
      '.da-gauge{padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;cursor:pointer}',
      '.da-gauge:hover{border-color:var(--primary)}',
      '.da-gauge-label{font-size:12px;color:#64748b}',
      '.da-gauge-val{font-size:20px;font-weight:700;margin-top:2px}',
      '.da-gauge-bar{margin-top:6px;height:6px;background:#e5e7eb;border-radius:999px;overflow:hidden}',
      '.da-gauge-fill{height:100%;border-radius:999px}',
      '.da-tone-ok{color:#2e7d32}.da-tone-warn{color:#8a6100}.da-tone-bad{color:#b42335}',
      '.da-table-wrap .data-table.da-files-table{width:100%!important;min-width:760px!important;table-layout:auto}',
      '.da-table-wrap{overflow:auto;max-height:560px;border:1px solid var(--border);border-radius:6px}',
      '.da-table-wrap .data-table{width:max-content!important;min-width:0!important;max-width:none;margin:0;font-size:13px;border-collapse:separate;border-spacing:0;table-layout:auto}',
      '.da-table-wrap th,.da-table-wrap td{white-space:nowrap;padding:10px 16px!important;height:auto!important;min-height:40px;line-height:1.45;vertical-align:middle;border-bottom:1px solid #eef2f7;width:auto!important}',
      '.da-table-wrap th{font-weight:600;color:#475569;background:#f8fafc;border-bottom:1px solid #e2e8f0}',
      '.da-table-wrap th.num,.da-table-wrap td.num{text-align:right;font-variant-numeric:tabular-nums;padding-left:14px!important;padding-right:16px!important;min-width:52px}',
      '.da-table-wrap th.idx,.da-table-wrap td.idx{text-align:center;width:1%!important;padding-left:14px!important;padding-right:14px!important;color:#64748b}',
      '.da-table-wrap .sticky{position:sticky;left:0;z-index:3;background:#f8fafc;font-weight:600;text-align:left;padding-left:16px!important;padding-right:20px!important;min-width:128px;box-shadow:2px 0 0 #eef2f7}',
      '.da-table-wrap td.sticky{background:#fff}',
      '.da-table-wrap .sticky-inc{position:sticky;left:128px;z-index:3;background:#f8fafc;box-shadow:2px 0 0 #eef2f7}',
      '.da-table-wrap td.sticky-inc{background:#fff;font-weight:600}',
      /* 疾病统计表：ICD 组 + 部位 两列并排冻结（统计口径以 ICD 组为准；两列宽度固定，指标列从 198px 起冻结） */
      '.da-table-wrap .data-table.da-burden-table th.da-icd-col,.da-table-wrap .data-table.da-burden-table td.da-icd-col{position:sticky;left:0;z-index:3;background:#f8fafc;font-weight:500;text-align:left;padding-left:16px!important;padding-right:12px!important;width:86px!important;min-width:86px;color:#475569;font-variant-numeric:tabular-nums}',
      '.da-table-wrap .data-table.da-burden-table td.da-icd-col{background:#fff}',
      '.da-table-wrap .data-table.da-burden-table th.da-site-col,.da-table-wrap .data-table.da-burden-table td.da-site-col{position:sticky;left:86px;z-index:3;background:#f8fafc;font-weight:600;text-align:left;padding-left:12px!important;padding-right:18px!important;width:112px!important;min-width:112px;box-shadow:2px 0 0 #eef2f7}',
      '.da-table-wrap .data-table.da-burden-table td.da-site-col{background:#fff}',
      '.da-table-wrap .data-table.da-burden-table th.sticky-inc,.da-table-wrap .data-table.da-burden-table td.sticky-inc{left:198px}',
      '.da-table-wrap .data-table.da-burden-table tr.row-hl td.da-icd-col,.da-table-wrap .data-table.da-burden-table tr.row-hl td.da-site-col{background:#e8f2ff!important}',
      '.da-table-wrap .data-table.da-burden-table tr.row-click:hover td.da-icd-col,.da-table-wrap .data-table.da-burden-table tr.row-click:hover td.da-site-col{background:#f1f7ff}',
      '.da-table-wrap .data-table.da-burden-table tr.total td.da-icd-col,.da-table-wrap .data-table.da-burden-table tr.total td.da-site-col{background:#e8f2ff!important}',
      '.da-table-wrap tr.row-hl td{background:#e8f2ff!important}',
      '.da-table-wrap.compact .data-table{min-width:100%!important}',
      '.da-table-wrap.compact th,.da-table-wrap.compact td{padding:8px 10px!important}',
      '.da-table-wrap.compact th.num,.da-table-wrap.compact td.num{min-width:0;padding-left:8px!important;padding-right:10px!important}',
      '.da-table-wrap tr.row-hl td.sticky,.da-table-wrap tr.row-hl td.sticky-inc{background:#e8f2ff!important}',
      '.da-table-wrap tr.row-click{cursor:pointer}',
      '.da-table-wrap tr.row-click:hover td{background:#f1f7ff}',
      '.da-table-wrap tr.row-click:hover td.sticky,.da-table-wrap tr.row-click:hover td.sticky-inc{background:#f1f7ff}',
      '.da-table-wrap tr.total td{background:#e8f2ff;font-weight:700}',
      '.da-table-wrap tr.total td.sticky,.da-table-wrap tr.total td.sticky-inc{background:#e8f2ff}',
      '.da-table-hint{font-size:12px;color:#86909c;margin:0 0 8px}',
      '.da-meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13px;color:#64748b;align-items:center}',
      '.da-tpl{display:flex;flex-wrap:wrap;gap:6px}',
      '.da-tpl button{padding:5px 10px;border:1px solid #e2e8f0;border-radius:4px;background:#fff;color:#475569;font-size:12px;cursor:pointer}',
      '.da-tpl button.active{background:var(--primary);border-color:var(--primary);color:#fff}',
      '.da-combo-card{border:1px solid #dbe4ef;border-radius:8px;background:linear-gradient(180deg,#f7fbff,#fff);padding:12px 14px;margin-bottom:10px}',
      '.da-combo-title{font-size:15px;font-weight:700;color:#1e293b;margin-bottom:10px}',
      '.da-combo-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}',
      '.da-combo-label{font-size:11px;color:#64748b}',
      '.da-combo-val{font-size:20px;font-weight:700;color:var(--primary);margin-top:2px}',
      '.da-combo-val.accent{color:#b42335}',
      '.da-combo-tip{margin-top:8px;font-size:12px;color:#64748b}',
      '.da-empty{padding:48px 20px;text-align:center;color:#94a3b8;border:1px dashed #d0d5dd;border-radius:8px;background:#fff}',
      '.da-mi{font-variant-numeric:tabular-nums}',
      '.da-mi-watch{color:#b45309;font-weight:700}',
      '.da-mi-bad{color:#b42335;font-weight:700}',
      '.da-dim{color:#cbd5e1}',
      '.da-table-wrap tr.da-row-abn td{border-bottom:0}',
      '.da-table-wrap tr.da-row-abn td.sticky{border-left:3px solid #b42335}',
      '.da-table-wrap tr.da-row-watch td.sticky{border-left:3px solid #d97706}',
      '.da-table-wrap tr.da-abn-line td{background:#fdecef!important;height:28px;padding:2px 12px;border-left:3px solid #b42335}',
      '.da-abn-reason{font-size:12px;font-weight:600;color:#b42335;cursor:pointer}',
      '.da-abn-site{font-weight:700;color:#1e293b;margin-right:6px}',
      '.da-abn-reason:hover{text-decoration:underline}',
      '.da-abn-go{display:inline-block;margin-left:14px;padding:1px 10px;border-radius:4px;border:none;background:#b42335;color:#fff;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;vertical-align:1px}',
      '.da-abn-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}',
      '.da-abn-k{font-size:11px;color:#64748b;margin-bottom:2px}',
      '.da-abn-v{font-size:13px;color:#1e293b;font-weight:600;line-height:1.5}',
      '.da-modal{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:200;display:flex;align-items:center;justify-content:center;padding:20px}',
      '.da-modal-box{background:#fff;border-radius:10px;width:min(720px,100%);max-height:90vh;overflow:auto;box-shadow:0 16px 40px rgba(15,23,42,.25)}',
      '.da-modal-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--border)}',
      '.da-modal-head h4{margin:0;font-size:16px}',
      '.da-modal-body{padding:18px}',
      '.da-modal-actions{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border)}',
      '.da-preview-sheet{min-height:280px;border:1px solid #e2e8f0;border-radius:8px;background:linear-gradient(180deg,#f8fafc,#eef2f7);padding:24px;color:#334155}',
      '.da-preview-sheet h5{margin:0 0 10px;font-size:18px}',
      '.da-upload-drop{border:1px dashed #9aa8b6;border-radius:8px;padding:28px;text-align:center;background:#f8fafc;cursor:pointer}',
      '.da-upload-drop:hover{border-color:var(--primary);background:#f1f7ff}',
      '@media(max-width:1100px){.da-filter .form-group{width:100px}.da-filter .form-group.disease-multi,.da-filter .form-group.age-multi{width:108px;flex-basis:108px}.da-viz{grid-template-columns:1fr}.da-result-chart.dual{grid-template-columns:1fr}.da-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.da-combo-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media(max-width:680px){.da-filter .form-group,.da-filter .form-group.wide{width:100%;flex:1 1 100%}.da-actions{margin-left:0;width:100%;justify-content:flex-end}.da-kpis{grid-template-columns:1fr 1fr}}',
    /* A~E 伴随条与标签样式（最小可用） */
    '.da-tpl-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px;padding:8px 10px;background:#f8fafc;border:1px solid var(--border);border-radius:8px}',
    '.da-tpl-chip{font-size:12px;padding:4px 10px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;cursor:pointer;color:#334155}',
    '.da-tpl-chip:hover{border-color:var(--primary);color:var(--primary)}',
    '.da-tpl-chip.disabled{opacity:.45;cursor:not-allowed;text-decoration:line-through}',
    '.da-tag{font-size:11px;padding:1px 7px;border-radius:999px;background:#e2e8f0;color:#475569;margin-left:4px}',
    '.da-tag.ok{background:#dcfce7;color:#166534}',
    '.da-tag.warn{background:#fef3c7;color:#92400e}',
    '.da-muted{color:#94a3b8;font-size:12px}',
    '.da-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    '.da-meta{display:flex;flex-wrap:wrap;gap:14px;margin-top:10px;font-size:12px;color:#64748b}',
    /* 统计指标时间趋势（2026-11-23） */
    '.da-trend{border:1px solid var(--border);border-radius:6px;background:#fff;padding:12px 14px;display:flex;flex-direction:column;gap:12px}',
    '.da-trend-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}',
    '.da-trend-title{font-size:14px;font-weight:700;color:#1e293b}',
    '.da-trend-sub{font-size:12px;color:#94a3b8;margin-top:2px;line-height:1.5}',
    '.da-trend-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.da-trend-tools select{height:30px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:12px;color:#1f2937;padding:0 6px}',
    '.da-trend-tools .btn{height:30px;font-size:12px}',
    '.da-trend-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:12px}',
    '.da-trend-card{padding:10px 12px}',
    '.da-trend-hint{font-size:11px;color:#94a3b8;font-weight:400;margin-left:8px}',
    '.da-trend-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:2px 0 6px;font-size:12px;color:#475569}',
    '.da-trend-legend label{display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}',
    '.da-trend-legend input[type=checkbox]{width:13px;height:13px;margin:0;accent-color:var(--primary)}',
    '.da-trend-legend i{display:inline-block;width:14px;height:3px;border-radius:2px}',
    '.da-trend-svg{width:100%;height:auto;display:block}',
    '.da-trend-empty{padding:34px 0;text-align:center;color:#94a3b8;font-size:12px}',
    '.da-trend-table .data-table{min-width:860px!important}',
    '.da-trend-unit{font-size:10px;color:#94a3b8;font-weight:400;margin-left:2px}',
    '.da-trend-note{font-size:12px;color:#94a3b8;line-height:1.6}',
    '@media(max-width:1100px){.da-trend-grid{grid-template-columns:1fr}}'
    ].join('');
  }

  function num(n) { return Math.round(n).toLocaleString('zh-CN'); }
  /** 粗发病率/粗死亡率：例数 ÷ 人口 × 100000，单位 /10万（国家肿瘤登记 / IARC） */
  function crudeRate(n, d) {
    if (!d) return NaN;
    return n / d * 100000;
  }
  function fmtRate(v, digits) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toFixed(digits == null ? 2 : digits);
  }
  function rateHtml(v) {
    return '<span class="da-rate">' + fmtRate(v) + '<span class="da-rate-unit">/10万</span></span>';
  }
  function rate(n, d) {
    return rateHtml(crudeRate(n, d));
  }
  /** 年龄标化率 ASR = Σ(年龄别率 × 标准人口权重) / Σ权重 */
  function asr(ageRates, weights) {
    var numr = 0;
    var den = 0;
    for (var i = 0; i < ageRates.length; i++) {
      var w = weights[i] || 0;
      numr += (ageRates[i] || 0) * w;
      den += w;
    }
    return den ? numr / den : NaN;
  }
  /** 0–74 岁累积率（%）= Σ(年龄别率×组距5) / 1000，与年报一致 */
  function cumRate074(ageRates) {
    var sum = 0;
    for (var i = 0; i <= CUM_AGE_END && i < ageRates.length; i++) {
      sum += (ageRates[i] || 0) * 5;
    }
    return sum / 1000;
  }
  function ageRateSeries(getSlice, kind) {
    return AGE_LABELS.map(function (_, i) {
      var sl = getSlice(i);
      var n = kind === '死亡' ? sl.death : sl.inc;
      return crudeRate(n, sl.pop);
    });
  }
  function rateBundle(getSlice, kind) {
    var series = ageRateSeries(getSlice, kind);
    var totalN = 0;
    var totalP = 0;
    AGE_LABELS.forEach(function (_, i) {
      var sl = getSlice(i);
      totalN += kind === '死亡' ? sl.death : sl.inc;
      totalP += sl.pop;
    });
    return {
      count: totalN,
      crude: crudeRate(totalN, totalP),
      cn: asr(series, CN2000_W),
      world: asr(series, SEGI_W),
      cum: cumRate074(series),
      series: series
    };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
  function htmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* 数据起始日：stats-module 的人口与病例表从 2014 年起，作为“截至某日”的统计起点。
     改这里必须同步 stats-module.js 的年份循环起点。 */
  var DATA_START = '2014-01-01';

  /** 统计窗口 [起, 止]：起点固定为数据起始日，止点即用户选择的“收尾时间”。
      保留 dateStart 字段并恒等于 DATA_START，使既有按区间取天数的算法无需改动。 */
  function statWindow() {
    var end = state.dateEnd || fmtDate(new Date());
    return { start: DATA_START, end: end };
  }

  function factor() {
    var y = String(statWindow().end || state.year || '2025').slice(0, 4);
    var w = statWindow();
    var days = 365;
    var a = new Date(w.start.replace(/-/g, '/'));
    var b = new Date(w.end.replace(/-/g, '/'));
    if (!isNaN(a.getTime()) && !isNaN(b.getTime()) && b >= a) {
      days = Math.max(1, Math.round((b - a) / 86400000) + 1);
    }
    return (REGION_FACTOR[state.region] || 1) * (YEAR_FACTOR[y] || 1) *
      (SEX_FACTOR[state.sex] || 1) * (RANGE_FACTOR[state.cardRange] || 1) *
      (DATETYPE_FACTOR[state.dateType] || 1) *
      Math.min(1.2, days / 365);
  }

  function popBase() {
    return Math.round(BASE_POP * (REGION_FACTOR[state.region] || 1) * (SEX_FACTOR[state.sex] === 1 ? 1 : SEX_FACTOR[state.sex] || 1));
  }

  function scaleSites() {
    var f = factor();
    var arr = groupSitesByIcd(filteredSites()).map(function (s) {
      return {
        icd: s.icd,
        site: s.site,
        sites: s.sites,
        id: s.icd,
        name: s.name,
        inc: Math.max(1, Math.round(s.inc * f)),
        death: Math.max(0, Math.round(s.death * f)),
        mv: Math.max(0, Math.round(s.mv * f)),
        dco: Math.max(0, Math.round(s.dco * f)),
        ub: Math.max(0, Math.round(s.ub * f))
      };
    });
    /* A3 排序规则真正生效：按 state.sort 排序（套用模板时恢复） */
    var sk = (state.sort && state.sort.key) || 'inc';
    var dir = (state.sort && state.sort.dir === 'asc') ? 1 : -1;
    var keyMap = { inc: 'inc', death: 'death', name: 'name', time: 'inc' };
    var k = keyMap[sk] || 'inc';
    arr.sort(function (a, b) {
      if (k === 'name') return dir * String(a.name).localeCompare(String(b.name), 'zh');
      return dir * (a[k] - b[k]);
    });
    return arr;
  }

  function seg(items, current, key) {
    return '<div class="da-seg">' + items.map(function (item) {
      var value = typeof item === 'string' ? item : item.value;
      var label = typeof item === 'string' ? item : item.label;
      return '<button type="button" class="' + (value === current ? 'active' : '') + '" onclick="DA.set(\'' + key + '\',\'' + esc(value) + '\')">' + label + '</button>';
    }).join('') + '</div>';
  }

  function actions(extraBtns, trailBtns) {
    return '<div class="da-actions">' + (extraBtns || '') +
      '<button class="btn btn-ghost btn-sm" onclick="DA.reset()">重置</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DA.query()">查询</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.export()">导出</button>' +
      (trailBtns || '') + '</div>';
  }

  function commonFields(opts) {
    opts = opts || {};
    var rest = selectField('病例归属', 'scope', ['按患者户籍地', '按报告单位所在地'], 'wide') +
      periodField() +
      selectField('性别', 'sex', ['合计', '男', '女']);
    if (opts.omitRegion) return rest;
    return regionTreePicker() + rest;
  }

  /* 行政区划树：省 → 市。与快捷分析共用同一层级与交互。 */
  var REGION_TREE_NAMES = ['南昌市', '赣州市', '九江市'];
  function regionTreePicker() {
    var open = state.regionOpen;
    return '<div class="form-group region-multi" data-da-region>' +
      '<label>行政区划</label>' +
      '<button type="button" class="da-multi-btn' + (open ? ' open' : '') +
        '" onclick="event.stopPropagation();DA.toggleRegionPanel()">' + htmlEsc(state.region || '江西省') + '</button>' +
      (open
        ? '<div class="da-region-panel" onclick="event.stopPropagation()">' +
          '<label class="da-multi-item da-region-prov"><input type="checkbox"' + (!state.region || state.region === '江西省' ? ' checked' : '') +
            ' onclick="DA.pickRegion(\'江西省\')"><span>江西省</span></label>' +
          '<div class="da-region-children">' + REGION_TREE_NAMES.map(function (n) {
            return '<label class="da-multi-item"><input type="checkbox"' + (state.region === n ? ' checked' : '') +
              ' onclick="DA.pickRegion(\'' + n + '\')"><span>' + htmlEsc(n) + '</span></label>';
          }).join('') + '</div>' +
          '</div>'
        : '') +
      '</div>';
  }

  function burdenFilter() {
    return '<div class="da-filter">' + regionTreePicker() + diseasePicker() +
      agePicker() +
      selectField('统计指标', 'cellMetric', ['发病数', '发病率', '死亡数', '死亡率', '死亡发病比(M/I)']) +
      selectField('日期类型', 'dateType', ['确诊日期', '上报日期', '死亡日期']) +
      ((state.cellMetric === '死亡发病比(M/I)' || state.cellMetric === '发病率' || state.cellMetric === '死亡率')
        ? '<div class="form-group"><label>异常筛选</label><select onchange="DA.set(\'onlyAbnormal\',this.value)"><option value="false"' + (state.onlyAbnormal ? '' : ' selected') + '>全部部位</option><option value="true"' + (state.onlyAbnormal ? ' selected' : '') + '>只看异常</option></select></div>'
        : '') +
      commonFields({ omitRegion: true }) +
      actions('', '<button class="btn btn-outline btn-sm" onclick="DA.toggleTrend()" title="按当前筛选口径逐年计算各统计指标并可视化">' +
        (state.trendOpen ? '收起趋势分析' : '生成趋势分析') + '</button>') +
      '</div>' +
      /* 收尾时间是可变的，必须在结果上方明确写出实际统计窗口，
         否则同一份报表在改了截止日后无法被复现或解释 */
      '<div class="da-scope-line" data-testid="da-scope-line">统计范围：' +
        htmlEsc(DATA_START) + ' 至 ' + htmlEsc(state.dateEnd || '') +
        '（共 ' + windowDays() + ' 天）· 口径：' + htmlEsc(condSummary()) + '</div>';
  }

  /* 统计窗口天数，供范围提示与 factor 共用 */
  function windowDays() {
    var w = statWindow();
    var a = new Date(String(w.start).replace(/-/g, '/'));
    var b = new Date(String(w.end).replace(/-/g, '/'));
    if (isNaN(a.getTime()) || isNaN(b.getTime()) || b < a) return 0;
    return Math.round((b - a) / 86400000) + 1;
  }

  function selectField(label, key, options, sizeClass) {
    return '<div class="form-group' + (sizeClass ? ' ' + sizeClass : '') + '"><label>' + label + '</label><select onchange="DA.set(\'' + key + '\',this.value)">' +
      options.map(function (o) {
        var value = typeof o === 'string' ? o : o.value;
        var text = typeof o === 'string' ? o : o.label;
        return '<option value="' + htmlEsc(value) + '"' + (state[key] === value ? ' selected' : '') + '>' + htmlEsc(text) + '</option>';
      }).join('') + '</select></div>';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* 收尾时间：单一截止日期。统计窗口 = [数据起始日, 收尾时间]。
     原「起止区间 + 本年/去年…预设」有两个问题：
       ① 用户实际只关心“统计到哪一天”，起点总是数据起始；
       ② 起点可自选会造出“2016-2018”这类与年度维度重复的口径，
          与上方「统计年度」互相矛盾。
     因此收敛为一个日期选择器，并在旁边直接显示实际统计窗口，避免误读。 */
  function periodField() {
    var end = state.dateEnd || fmtDate(new Date());
    return '<div class="form-group period-field" data-da-period>' +
      '<label>收尾时间</label>' +
      '<div class="da-dr' + (state.dateRangeOpen ? ' open' : '') + '">' +
      '<div class="da-dr-input" onclick="event.stopPropagation();DA.toggleDateRange()">' +
        htmlEsc(end) + '</div>' +
      '<span class="da-dr-arrow">▾</span>' +
      (state.dateRangeOpen
        ? '<div class="da-dr-panel" onclick="event.stopPropagation()">' +
          '<div class="da-dr-hint">统计范围：' + htmlEsc(DATA_START) + ' 起，至所选日期止</div>' +
          '<div class="da-dr-row"><label>截止</label><input type="date" value="' + htmlEsc(end) +
          '" min="' + htmlEsc(DATA_START) + '" onchange="DA.draftDate(\'dateEnd\',this.value)"></div>' +
          '<div class="da-dr-actions">' +
          '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.closeDateRange()">取消</button>' +
          '<button type="button" class="btn btn-primary btn-xs" onclick="DA.confirmDateRange()">确定</button>' +
          '</div></div>'
        : '') +
      '</div></div>';
  }

  function diseaseIds() {
    if (Array.isArray(state.disease)) return state.disease.slice();
    return state.disease ? [state.disease] : ['all'];
  }

  function diseaseLabel() {
    var ids = diseaseIds();
    if (!ids.length || ids.indexOf('all') >= 0) return '全部肿瘤';
    var labels = ids.map(function (id) {
      var hit = DISEASES.find(function (d) { return d.id === id; });
      return hit ? hit.label : id;
    });
    if (labels.length === 1) return labels[0];
    if (labels.length === 2) return labels[0] + '、' + labels[1];
    return labels[0] + '等' + labels.length + '项';
  }

  function diseasePicker() {
    var ids = diseaseIds();
    var open = state.diseaseOpen;
    var chips = (ids.length && ids.indexOf('all') < 0)
      ? ids.map(function (id) {
          var d = DISEASES.find(function (x) { return x.id === id; });
          return '<span class="da-chip">' + htmlEsc(d ? d.label : id) +
            '<span class="da-chip-x" onclick="event.stopPropagation();DA.removeDisease(\'' + esc(id) + '\')">×</span></span>';
        }).join('')
      : '<span class="da-chip da-chip-all">全部肿瘤' +
          '<span class="da-chip-x" onclick="event.stopPropagation();DA.resetDisease()" title="重置">×</span></span>';
    return '<div class="form-group disease-multi" data-da-disease>' +
      '<label>疾病范围 <span class="required">*</span></label>' +
      '<button type="button" class="da-multi-btn da-chip-btn' + (open ? ' open' : '') +
        '" onclick="event.stopPropagation();DA.toggleDiseasePanel()">' + chips + '</button>' +
      (open
        ? '<div class="da-multi-panel" onclick="event.stopPropagation()">' +
          '<div class="da-multi-hint">可多选；选「全部肿瘤」将清空其他项</div>' +
          DISEASES.map(function (d) {
            var checked = ids.indexOf(d.id) >= 0;
            return '<label class="da-multi-item"><input type="checkbox"' + (checked ? ' checked' : '') +
              ' onchange="DA.toggleDisease(\'' + d.id + '\')"><span>' + htmlEsc(d.label) + '</span></label>';
          }).join('') +
          '</div>'
        : '') +
      '</div>';
  }

  function ageFilterIds() {
    if (Array.isArray(state.ageFilters) && state.ageFilters.length) return state.ageFilters.slice();
    if (state.ageFilter && state.ageFilter !== '全部') return [state.ageFilter];
    return ['all'];
  }

  function isAllAges() {
    var ids = ageFilterIds();
    return !ids.length || ids.indexOf('all') >= 0 || ids.length >= AGE_LABELS.length;
  }

  function selectedAgeIndices() {
    if (isAllAges()) return AGE_LABELS.map(function (_, i) { return i; });
    return ageFilterIds().map(function (label) {
      return AGE_LABELS.indexOf(label);
    }).filter(function (i) { return i >= 0; }).sort(function (a, b) { return a - b; });
  }

  function ageFilterLabel() {
    if (isAllAges()) return '全部年龄';
    var ids = ageFilterIds();
    if (ids.length === 1) return ids[0];
    if (ids.length === 2) return ids[0] + '、' + ids[1];
    return ids[0] + '等' + ids.length + '组';
  }

  function agePicker() {
    var ids = ageFilterIds();
    var open = state.ageOpen;
    var allOn = isAllAges();
    var shown = allOn ? ['全部年龄'] : ids.slice(0, 2);
    var more = (!allOn && ids.length > 2) ? '+' + (ids.length - 2) : '';
    var chips = shown.map(function (label) {
      if (allOn) return '<span class="da-chip da-chip-all">全部年龄' +
        '<span class="da-chip-x" onclick="event.stopPropagation();DA.resetAge()" title="重置">×</span></span>';
      return '<span class="da-chip">' + htmlEsc(label) +
        '<span class="da-chip-x" onclick="event.stopPropagation();DA.removeAge(\'' + esc(label) + '\')">×</span></span>';
    }).join('') + (more ? '<span class="da-chip-more">' + more + '</span>' : '');
    return '<div class="form-group age-multi" data-da-age>' +
      '<label>年龄组</label>' +
      '<button type="button" class="da-multi-btn da-chip-btn' + (open ? ' open' : '') +
        '" onclick="event.stopPropagation();DA.toggleAgePanel()">' + chips + '</button>' +
      (open
        ? '<div class="da-multi-panel" onclick="event.stopPropagation()">' +
          '<div class="da-multi-hint">可多选；选「全部年龄」将清空其他项</div>' +
          '<label class="da-multi-item"><input type="checkbox"' + (allOn ? ' checked' : '') +
          ' onchange="DA.toggleAge(\'all\')"><span>全部年龄</span></label>' +
          AGE_LABELS.map(function (a) {
            var checked = !allOn && ids.indexOf(a) >= 0;
            return '<label class="da-multi-item"><input type="checkbox"' + (checked ? ' checked' : '') +
              ' onchange="DA.toggleAge(\'' + esc(a) + '\')"><span>' + htmlEsc(a) + '</span></label>';
          }).join('') +
          '</div>'
        : '') +
      '</div>';
  }

  function filteredSites() {
    var ids = diseaseIds();
    if (!ids.length || ids.indexOf('all') >= 0) return SITES.slice();
    var want = {};
    ids.forEach(function (id) {
      if (id === 'digestive') {
        ['C16', 'C18', 'C22'].forEach(function (x) { want[x] = 1; });
      } else {
        want[id] = 1;
      }
    });
    return SITES.filter(function (s) { return want[s.id]; });
  }

  /* 统计口径以 ICD 组为准：无论数据源给的是部位明细（如 C18.0 / C18.9）还是已按组汇总，
     出表前统一按 icd 归组合并——例数与 mv/dco/ub 计数直接相加，比例指标在展示层用分子/分母重算；
     部位名按组内出现顺序合并，仅用于展示。因此同组多部位不会拆成多行、也不会重复计入合计。 */
  function groupSitesByIcd(list) {
    var order = [];
    var byIcd = {};
    list.forEach(function (s) {
      /* 兜底：非标准数据源可能只带 id/name，仍按 ICD 组码归组 */
      var code = s.icd || s.id || s.name;
      var g = byIcd[code];
      if (!g) {
        g = byIcd[code] = { icd: code, id: code, sites: [], inc: 0, death: 0, mv: 0, dco: 0, ub: 0 };
        order.push(g);
      }
      g.inc += s.inc;
      g.death += s.death;
      g.mv += s.mv;
      g.dco += s.dco;
      g.ub += s.ub;
      if (s.site && g.sites.indexOf(s.site) < 0) g.sites.push(s.site);
    });
    order.forEach(function (g) {
      /* 组内多个部位名时，主名称取第一个（列宽固定，避免长串把冻结列撑开），全量名称留给 title */
      g.site = g.sites[0] || '';
      g.name = g.icd + ' ' + g.sites.join('、');
    });
    return order;
  }

  function groups() {
    if (state.group === 'unit') {
      return [
        { key: 'u1', unitName: '014医院', unitLevel: '县区级', unitCode: '360102001' },
        { key: 'u2', unitName: '5111厂医院', unitLevel: '县区级', unitCode: '360103002' },
        { key: 'u3', unitName: '南昌市肿瘤登记中心', unitLevel: '市州级', unitCode: '360100001' },
        { key: 'u4', unitName: '永新县三湾乡卫生院', unitLevel: '乡镇级', unitCode: '360830101' },
        { key: 'u5', unitName: '永新县第二人民医院', unitLevel: '县区级', unitCode: '360830002' },
        { key: 'u6', unitName: '江西省肿瘤医院', unitLevel: '省级', unitCode: '360000001' }
      ];
    }
    if (state.group === 'user') {
      return [
        { key: '360124021', account: '360124021', userName: '青屏社区卫生服务中心', unitName: '南昌市进贤县青屏社区服务中心' },
        { key: '002', account: '002', userName: '史晓云', unitName: '永新县三湾乡卫生院' },
        { key: '003', account: '003', userName: '罗强', unitName: '永新县第二人民医院' },
        { key: '004', account: '004', userName: '江宇', unitName: '永新县人民医院' },
        { key: '005', account: '005', userName: '张医生', unitName: '江西省肿瘤登记中心' },
        { key: '006', account: '006', userName: '李统计员', unitName: '南昌市肿瘤登记中心' }
      ];
    }
    if (state.region === '南昌市') {
      return [
        { key: '360102', regionName: '东湖区', regionCode: '360102000000' },
        { key: '360103', regionName: '西湖区', regionCode: '360103000000' },
        { key: '360104', regionName: '青云谱区', regionCode: '360104000000' }
      ];
    }
    if (state.region === '赣州市') {
      return [
        { key: '360703', regionName: '南康区', regionCode: '360703000000' },
        { key: '360704', regionName: '赣县区', regionCode: '360704000000' },
        { key: '360722', regionName: '信丰县', regionCode: '360722000000' }
      ];
    }
    if (state.region === '九江市') {
      return [
        { key: '360402', regionName: '濂溪区', regionCode: '360402000000' },
        { key: '360421', regionName: '柴桑区', regionCode: '360421000000' },
        { key: '360403', regionName: '浔阳区', regionCode: '360403000000' }
      ];
    }
    return [
      { key: '360100', regionName: '南昌市', regionCode: '360100000000' },
      { key: '360400', regionName: '九江市', regionCode: '360400000000' },
      { key: '360700', regionName: '赣州市', regionCode: '360700000000' },
      { key: '360500', regionName: '新余市', regionCode: '360500000000' },
      { key: '360200', regionName: '景德镇市', regionCode: '360200000000' },
      { key: '361100', regionName: '上饶市', regionCode: '361100000000' }
    ];
  }

  function groupLabel(g) {
    if (state.group === 'unit') return g.unitName;
    if (state.group === 'user') return g.account + ' / ' + g.userName;
    return g.regionName;
  }

  function dimHeaders() {
    if (state.group === 'unit') return ['所属单位', '单位等级', '单位编码'];
    if (state.group === 'user') return ['账户名', '姓名', '所属单位'];
    return ['所属区划', '区划编码'];
  }

  /* 2026-10-20 按需求：报卡质量监测表去掉纯编码列——区划口径去「区划编码」、单位口径去「单位编码」、
     用户口径去「账户名」（保留姓名+所属单位即可识别）。
     注意：dimHeaders/dimCells 被「报卡工作量」页共用，不能直接改，因此这里另起一套；
     两者必须成对修改，否则表头 colspan 与数据列数会对不上。 */
  function qcDimHeaders() {
    if (state.group === 'unit') return ['所属单位', '单位等级'];
    if (state.group === 'user') return ['姓名', '所属单位'];
    return [dimHeaders()[0]];
  }
  function dimCells(g) {
    if (state.group === 'unit') {
      return '<td class="sticky">' + htmlEsc(g.unitName) + '</td><td>' + htmlEsc(g.unitLevel) + '</td><td>' + htmlEsc(g.unitCode) + '</td>';
    }
    if (state.group === 'user') {
      return '<td class="sticky">' + htmlEsc(g.account) + '</td><td>' + htmlEsc(g.userName) + '</td><td>' + htmlEsc(g.unitName) + '</td>';
    }
    return '<td class="sticky">' + htmlEsc(g.regionName) + '</td><td>' + htmlEsc(g.regionCode) + '</td>';
  }
  /* 报卡质量监测专用维度列（与 qcDimHeaders 一一对应，顺序不可错位） */
  function qcDimCells(g) {
    if (state.group === 'unit') {
      return '<td class="sticky">' + htmlEsc(g.unitName) + '</td><td>' + htmlEsc(g.unitLevel) + '</td>';
    }
    if (state.group === 'user') {
      return '<td class="sticky">' + htmlEsc(g.userName) + '</td><td>' + htmlEsc(g.unitName) + '</td>';
    }
    return '<td class="sticky">' + htmlEsc(g.regionName) + '</td>';
  }

  function kpiRow(items) {
    return '<div class="da-kpi-strip">' + items.map(function (it) {
      return '<span class="da-kpi-item' + (it.click ? ' clickable' : '') + '"' + (it.click ? ' onclick="' + it.click + '"' : '') + '>' +
        '<span class="da-kpi-label">' + it.label + '</span>' +
        '<span class="da-kpi-value' + (it.tone ? ' ' + it.tone : '') + '">' + it.value + '</span>' +
        (it.sub ? '<span class="da-kpi-sub">' + it.sub + '</span>' : '') +
        '</span>';
    }).join('') + '</div>';
  }

  function hBar(title, items, opts) {
    opts = opts || {};
    var color = opts.color || 'var(--primary)';
    var max = Math.max.apply(null, items.map(function (x) { return x.value; }).concat([1]));
    var rows = items.map(function (item) {
      var w = Math.max(4, Math.round(item.value / max * 100));
      var active = state.highlight === item.name ? ' active' : '';
      return '<div class="da-hbar-row' + active + '" onclick="DA.highlight(\'' + esc(item.name) + '\')">' +
        '<div class="da-hbar-label" title="' + htmlEsc(item.name) + '">' + htmlEsc(item.name) + '</div>' +
        '<div class="da-hbar-track"><div class="da-hbar-fill" style="width:' + w + '%;background:' + color + '"></div></div>' +
        '<div class="da-hbar-val">' + (item.value % 1 ? item.value.toFixed(1) : num(item.value)) + '</div></div>';
    }).join('');
    return '<div class="da-chart"><h4>' + title + '</h4><div class="da-hbar">' + (rows || '<div class="da-empty" style="padding:24px;border:0">暂无数据</div>') + '</div></div>';
  }

  function vLine(title, labels, values, opts) {
    opts = opts || {};
    var color = opts.color || 'var(--primary)';
    var max = Math.max.apply(null, values.concat([1]));
    var cols = labels.map(function (lab, i) {
      var h = Math.max(2, Math.round(values[i] / max * 120));
      var active = state.highlight === lab ? ' active' : '';
      return '<div class="da-vline-col' + active + '" onclick="DA.highlight(\'' + esc(lab) + '\')">' +
        '<div style="font-size:10px;color:' + color + ';font-weight:600">' + values[i] + '</div>' +
        '<div class="da-vline-bar" style="height:' + h + 'px;background:' + color + '"></div>' +
        '<div class="da-vline-lab">' + htmlEsc(lab) + '</div></div>';
    }).join('');
    return '<div class="da-chart"><h4>' + title + '</h4><div class="da-vline">' + cols + '</div></div>';
  }

  function heat(title, rows, cols, matrix, opts) {
    opts = opts || {};
    var base = opts.color || '11,101,194';
    var flat = [].concat.apply([], matrix);
    var max = Math.max.apply(null, flat.concat([1]));
    var grid = 'grid-template-columns:100px repeat(' + cols.length + ',minmax(36px,1fr))';
    var headCells = '<div class="da-heat-cell" style="background:transparent"></div>' +
      cols.map(function (c) {
        return '<div class="da-heat-cell clickable" style="background:transparent;font-weight:600;color:#64748b" onclick="DA.highlight(\'' + esc(c) + '\')">' + htmlEsc(c) + '</div>';
      }).join('');
    var body = rows.map(function (r, ri) {
      return '<div class="da-heat-cell clickable" style="background:transparent;justify-content:flex-start;font-weight:600" onclick="DA.highlight(\'' + esc(r) + '\')">' + htmlEsc(r) + '</div>' +
        matrix[ri].map(function (v) {
          var t = max ? v / max : 0;
          var bg = 'rgba(' + base + ',' + (0.08 + t * 0.82).toFixed(2) + ')';
          var color = t > 0.55 ? '#fff' : '#1f2937';
          var text = opts.format ? opts.format(v) : (v % 1 ? Number(v).toFixed(1) : num(v));
          return '<div class="da-heat-cell" style="background:' + bg + ';color:' + color + '">' + text + '</div>';
        }).join('');
    }).join('');
    return '<div class="da-chart"><h4>' + title + '</h4><div class="da-heat-scroll"><div class="da-heat" style="' + grid + '">' + headCells + body + '</div></div></div>';
  }

  function pageShell(meta, body) {
    return '<div class="panel"><div class="panel-body"><div class="da-page">' + body + '</div></div></div>' + modals();
  }

  function emptyResult(msg) {
    return '<div class="da-empty">' + (msg || '当前条件下无数据，请调整筛选后重新查询') + '</div>';
  }

  function ageIndex() {
    var idxs = selectedAgeIndices();
    return idxs.length === 1 ? idxs[0] : -1;
  }

  function siteSlice(site, ageIdx) {
    if (ageIdx < 0) {
      return {
        inc: site.inc,
        death: site.death,
        pop: popBase(),
        mv: site.mv,
        dco: site.dco,
        ub: site.ub
      };
    }
    var share = AGE_SHARE[ageIdx];
    return {
      inc: Math.max(0, Math.round(site.inc * share)),
      death: Math.max(0, Math.round(site.death * share)),
      pop: Math.max(1, Math.round(popBase() * AGE_POP[ageIdx])),
      mv: Math.max(0, Math.round(site.mv * share)),
      dco: Math.max(0, Math.round(site.dco * share)),
      ub: Math.max(0, Math.round(site.ub * share))
    };
  }

  function siteSliceAges(site, idxs) {
    if (!idxs || !idxs.length || idxs.length === AGE_LABELS.length) return siteSlice(site, -1);
    if (idxs.length === 1) return siteSlice(site, idxs[0]);
    return idxs.reduce(function (acc, i) {
      var sl = siteSlice(site, i);
      return {
        inc: acc.inc + sl.inc,
        death: acc.death + sl.death,
        pop: acc.pop + sl.pop,
        mv: acc.mv + sl.mv,
        dco: acc.dco + sl.dco,
        ub: acc.ub + sl.ub
      };
    }, { inc: 0, death: 0, pop: 0, mv: 0, dco: 0, ub: 0 });
  }

  function metricValue(slice, kind) {
    if (kind === '发病数') return slice.inc;
    if (kind === '死亡数') return slice.death;
    if (kind === '发病率') return +crudeRate(slice.inc, slice.pop).toFixed(2);
    if (kind === '死亡率') return +crudeRate(slice.death, slice.pop).toFixed(2);
    if (kind === '死亡发病比(M/I)') return slice.inc ? +(slice.death / slice.inc).toFixed(2) : 0;
    return 0;
  }

  function metricDisplay(slice, kind) {
    if (kind === '发病数' || kind === '死亡数') return num(metricValue(slice, kind));
    if (kind === '发病率') return rate(slice.inc, slice.pop);
    if (kind === '死亡率') return rate(slice.death, slice.pop);
    return fmtRate(metricValue(slice, kind));
  }

  /** 发病数/发病率 → 发病；死亡数/死亡率 → 死亡 */
  function rateKindOf(kind) {
    return kind === '死亡率' || kind === '死亡数' || kind === '死亡' ? '死亡' : '发病';
  }

  function isRateMetric(kind) {
    return kind === '发病率' || kind === '死亡率';
  }

  /* ===== 统计页异常判定复用、染色与工单联动（依赖预警模块导出的 miJudge / devJudge / createStatsWarning） ===== */
  /* 统计期间：以“收尾时间”所在年度为准（不是数据起始年度，
     否则永远返回 2014，预警去重键与报告期间都会错） */
  function statsPeriod() { return String(statWindow().end || state.year || '2026').slice(0, 4); }
  function metricRuleId() {
    if (state.cellMetric === '死亡发病比(M/I)') return 'B-MI-RATIO';
    if (state.cellMetric === '发病率') return 'C-INC-RATE-DEV';
    if (state.cellMetric === '死亡率') return 'C-MOR-RATE-DEV';
    return null;
  }
  function judgeOf(site, slice) {
    if (state.cellMetric === '死亡发病比(M/I)') {
      return (typeof miJudge === 'function' && slice.inc) ? miJudge(site.name, slice.inc, slice.death) : null;
    }
    if (state.cellMetric === '发病率' || state.cellMetric === '死亡率') {
      var rule = (typeof findRule === 'function') ? findRule(metricRuleId()) : null;
      if (typeof devJudge !== 'function' || !rule) return null;
      var isInc = state.cellMetric === '发病率';
      var dev = (RATE_DEV[site.name] || {})[isInc ? 'inc' : 'mor'];
      if (dev == null || 1 + dev <= 0) return null;
      var n = isInc ? slice.inc : slice.death;
      if (!n || n < rule.minSampleSize) return null;
      var cur = crudeRate(n, slice.pop);
      return devJudge(metricRuleId(), site.name, state.cellMetric, cur, cur / (1 + dev));
    }
    return null;
  }
  function toneWrap(judge, inner) {
    var tone = judge && judge.band === 'abnormal' ? ' da-mi-bad' : judge && judge.band === 'watch' ? ' da-mi-watch' : '';
    return tone ? '<span class="da-mi' + tone + '">' + inner + '</span>' : inner;
  }
  function miCellHtml(judge, inc, death) {
    var v = inc ? death / inc : NaN;
    return toneWrap(judge, fmtRate(v, 2));
  }
  function miDedupeKey(name) { return [metricRuleId() || 'B-MI-RATIO', state.region + '|' + name, statsPeriod()].join('|'); }
  function miTicketOf(name) {
    if (typeof warnings === 'undefined' || !warnings) return null;
    var w = null;
    for (var i = 0; i < warnings.length; i++) if (warnings[i].dedupeKey === miDedupeKey(name)) { w = warnings[i]; break; }
    if (!w) return null;
    var t = typeof findTicketByWarning === 'function' ? findTicketByWarning(w.id) : null;
    return t ? { warning: w, ticket: t } : null;
  }
  /* 预警第二行：紧贴数据行正下方、横跨整表——⚠ 预警原因 + 生成/查看工单 同行横排；原因可点看判定详情 */
  function abnLineOf(judge, name) {
    var isRate = judge.kind === 'rate';
    var reason = (isRate ? judge.metricLabel : 'M/I') + ' ' + judge.dev.dir + ' ' + fmtRate(judge.dev.pct, 1) + '%';
    return '<tr class="da-abn-line"><td colspan="60">' +
      '<span class="da-abn-reason" onclick="event.stopPropagation();DA.showAbnormal(\'' + esc(name) + '\')">⚠ <span class="da-abn-site">' + esc(name) + '</span>' + reason + '</span>' +
      '<button type="button" class="da-abn-go" onclick="event.stopPropagation();DA.miTicket(\'' + esc(name) + '\')">' + (miTicketOf(name) ? '查看工单' : '生成工单') + '</button>' +
      '</td></tr>';
  }

  function renderBurden() {
    var inner = buildBurdenInner();
    return pageShell(PAGES['analysis-burden'], inner);
  }

  /** 供统计分析「发病与死亡」Tab 嵌入，无外层 panel */
  function renderBurdenBody() {
    return '<div class="da-page">' + buildBurdenInner() + '</div>' + modals();
  }

  function buildBurdenInner() {
    var sites = scaleSites();
    var ageIdxs = selectedAgeIndices();
    var singleAge = ageIdxs.length === 1;
    var ageName = ageFilterLabel();
    var eventKind = rateKindOf(state.cellMetric);
    var isDeath = eventKind === '死亡';
    var showRate = isRateMetric(state.cellMetric);
    var isMI = state.cellMetric === '死亡发病比(M/I)';
    var miRule = (typeof findRule === 'function') ? findRule('B-MI-RATIO') : null;
    var miMinSample = miRule ? miRule.minSampleSize : 20;
    var isRate = isRateMetric(state.cellMetric);
    var isJudged = isMI || isRate;
    var rateRuleId = state.cellMetric === '发病率' ? 'C-INC-RATE-DEV' : (state.cellMetric === '死亡率' ? 'C-MOR-RATE-DEV' : null);
    var rateRule = (isRate && typeof findRule === 'function') ? findRule(rateRuleId) : null;
    var countLabel = isDeath ? '死亡数' : '发病数';
    var crudeLabel = isDeath ? '粗死亡率' : '粗发病率';
    var cnLabel = isDeath ? '中标死亡率' : '中标发病率';
    var worldLabel = isDeath ? '世标死亡率' : '世标发病率';
    var cumLabel = isDeath ? '累积死亡0-74(%)' : '累积发病0-74(%)';
    var chartMetric = showRate
      ? (isDeath ? '死亡率' : '发病率')
      : (isDeath ? '死亡数' : '发病数');

    if (!sites.length) {
      return burdenFilter() + emptyResult('当前疾病范围无匹配部位');
    }

    var slices = sites.map(function (site) {
      return { site: site, slice: siteSliceAges(site, ageIdxs) };
    });
    if (isJudged) {
      slices.forEach(function (x) { x.judge = judgeOf(x.site, x.slice); });
      if (state.onlyAbnormal) slices = slices.filter(function (x) { return x.judge && x.judge.band === 'abnormal'; });
      if (!slices.length) return burdenFilter() + emptyResult('当前条件下无触发异常监测规则的部位');
    }

    function siteGetSlice(site) {
      return function (i) { return siteSlice(site, i); };
    }
    function pooledGetSlice() {
      return function (i) {
        return {
          inc: slices.reduce(function (s, x) { return s + siteSlice(x.site, i).inc; }, 0),
          death: slices.reduce(function (s, x) { return s + siteSlice(x.site, i).death; }, 0),
          pop: Math.max(1, Math.round(popBase() * AGE_POP[i]))
        };
      };
    }

    function ageHead() {
      return ageIdxs.map(function (i) {
        var a = AGE_LABELS[i];
        return '<th class="num" style="cursor:pointer" title="点击仅看该年龄组" onclick="event.stopPropagation();DA.setAges([\'' + esc(a) + '\'])">' + a + '</th>';
      }).join('');
    }

    function ageCells(getSlice) {
      return ageIdxs.map(function (i) {
        var sl = getSlice(i);
        if (isMI) {
          return '<td class="num">' + (sl.inc >= miMinSample
            ? miCellHtml(null, sl.inc, sl.death)
            : '<span class="da-dim">—</span>') + '</td>';
        }
        var n = isDeath ? sl.death : sl.inc;
        return '<td class="num">' + (showRate ? rate(n, sl.pop) : num(n)) + '</td>';
      }).join('');
    }

    function resultTable() {
      var rows = slices.map(function (x) {
        var b = rateBundle(siteGetSlice(x.site), eventKind);
        var cls = 'row-click';
        if (x.judge) {
          if (x.judge.band === 'abnormal') cls += ' da-row-abn';
          else if (x.judge.band === 'watch') cls += ' da-row-watch';
        }
        if (state.highlight === x.site.name) cls += ' row-hl';
        var hl = ' class="' + cls + '"';
        /* ICD 组与部位是两个字段、两列展示；行键仍是 ICD 组（x.site.icd） */
        var siteCell = '<td class="sticky da-icd-col">' + htmlEsc(x.site.icd) + '</td>' +
          '<td class="da-site-col" title="' + htmlEsc(x.site.name) + '">' + htmlEsc(x.site.site) + '</td>';
        var mid;
        if (isMI) {
          mid = '<td class="num sticky-inc">' + miCellHtml(x.judge, x.slice.inc, x.slice.death) + '</td>';
        } else if (showRate) {
          var crudeWrap = x.judge ? toneWrap(x.judge, rateHtml(b.crude)) : rateHtml(b.crude);
          mid = isAllAges()
            ? ('<td class="num sticky-inc">' + crudeWrap +
              '</td><td class="num">' + rateHtml(b.cn) +
              '</td><td class="num">' + rateHtml(b.world) +
              '</td><td class="num">' + fmtRate(b.cum) + '%</td>')
            : ('<td class="num sticky-inc">' + crudeWrap + '</td>');
        } else {
          mid = '<td class="num sticky-inc">' + num(b.count) + '</td>';
        }
        var row = '<tr' + hl + ' onclick="DA.highlight(\'' + esc(x.site.name) + '\')">' + siteCell +
          mid + ageCells(siteGetSlice(x.site)) + '</tr>';
        return x.judge && x.judge.band === 'abnormal' ? row + abnLineOf(x.judge, x.site.name) : row;
      }).join('');

      var pooled = rateBundle(pooledGetSlice(), eventKind);
      var headMid;
      var totalMid;
      if (isMI) {
        headMid = '<th class="num sticky-inc">死亡发病比(M/I)</th>';
        var ps = { inc: 0, death: 0 };
        slices.forEach(function (x) { ps.inc += x.slice.inc; ps.death += x.slice.death; });
        var pj = (typeof miJudge === 'function' && ps.inc >= miMinSample) ? miJudge('全癌种合计', ps.inc, ps.death) : null;
        totalMid = '<td class="num sticky-inc">' + miCellHtml(pj, ps.inc, ps.death) + '</td>';
      } else if (showRate) {
        headMid = isAllAges()
          ? ('<th class="num sticky-inc">' + crudeLabel + '</th><th class="num">' + cnLabel +
            '</th><th class="num">' + worldLabel + '</th><th class="num">' + cumLabel + '</th>')
          : ('<th class="num sticky-inc">' + crudeLabel + '(/10万)</th>');
        var tps = { inc: 0, death: 0 };
        slices.forEach(function (x) { tps.inc += x.slice.inc; tps.death += x.slice.death; });
        var trj = null;
        if (rateRule) {
          var tIsInc = state.cellMetric === '发病率';
          var tDev = (RATE_DEV['全癌种合计'] || {})[tIsInc ? 'inc' : 'mor'];
          var tN = tIsInc ? tps.inc : tps.death;
          if (tDev != null && tN >= rateRule.minSampleSize && typeof devJudge === 'function') {
            trj = devJudge(metricRuleId(), '全癌种合计', state.cellMetric, pooled.crude, pooled.crude / (1 + tDev));
          }
        }
        var tWrap = trj ? toneWrap(trj, rateHtml(pooled.crude)) : rateHtml(pooled.crude);
        totalMid = isAllAges()
          ? ('<td class="num sticky-inc">' + tWrap + '</td><td class="num">' + rateHtml(pooled.cn) +
            '</td><td class="num">' + rateHtml(pooled.world) + '</td><td class="num">' + fmtRate(pooled.cum) + '%</td>')
          : ('<td class="num sticky-inc">' + tWrap + '</td>');
      } else {
        headMid = '<th class="num sticky-inc">' + countLabel + '</th>';
        totalMid = '<td class="num sticky-inc">' + num(pooled.count) + '</td>';
      }

      return '<div class="da-table-hint">统计口径：按 ICD-10 组（3 位类目）汇总，同一组下的部位明细合并统计；部位名仅用于展示，不参与分组。</div>' +
        '<div class="da-table-wrap"><table class="data-table tbl-auto da-burden-table"><thead><tr>' +
        '<th class="sticky txt da-icd-col" title="统计口径：按 ICD-10 组（3 位类目）汇总">ICD 组</th>' +
        '<th class="txt da-site-col">部位</th>' + headMid + ageHead() +
        '</tr></thead><tbody>' + rows +
        '<tr class="total"><td class="sticky da-icd-col">合计</td><td class="da-site-col">全部部位</td>' + totalMid + ageCells(pooledGetSlice()) +
        '</tr></tbody></table></div>';
    }

    function ageGroupChart(metric) {
      var kind = metric;
      var rows = slices.map(function (x) { return x.site.name; });
      var cols = ageIdxs.map(function (i) {
        return AGE_LABELS[i].replace('岁', '').replace('及以上', '+');
      });
      var matrix = slices.map(function (x) {
        return ageIdxs.map(function (i) {
          return metricValue(siteSlice(x.site, i), kind);
        });
      });
      var isRate = isRateMetric(kind) || kind === '死亡发病比(M/I)';
      var siteBars = slices.map(function (x) {
        return { name: x.site.name, value: metricValue(x.slice, kind) };
      }).sort(function (a, b) { return b.value - a.value; });
      /* C 类：图表类型/颜色真正生效（套用配置后切换渲染） */
      var chartColor = state.chartColor || '#3b82f6';
      var rgb = hexToRgb(chartColor);
      var barsChart = hBar('部位合计（' + kind + (isAllAges() ? '' : ' · ' + ageName) + '）', siteBars, { color: chartColor });
      var heatChart = heat('部位 × 年龄（' + kind + '）', rows, cols, matrix, {
        format: function (v) { return isRate ? Number(v).toFixed(1) : num(v); },
        color: rgb
      });
      var byType = state.chartType === '折线图' ? vLine('部位合计（' + kind + '）', siteBars.map(function (s) { return s.name; }), siteBars.map(function (s) { return s.value; }), { color: chartColor })
        : state.chartType === '热力图' ? heatChart
          : barsChart;
      return byType + heatChart;
    }

    function resultBody() {
      var back = singleAge
        ? '<div style="margin-bottom:8px"><button type="button" class="btn btn-ghost btn-xs" onclick="DA.setAges([\'all\'])">返回全部年龄</button></div>'
        : '';
      return back + resultTable();
    }

    return burdenFilter() + resultBody() + (state.trendOpen ? renderTrendPanel() : '');
  }

  /* ==================== 统计指标随时间的变化趋势（2026-11-23） ====================
     口径与结果表同源：年度因子直接取 YEAR_FACTOR（已知年度）→ 当年数值与表格完全一致；
     2023 年以前无实测年度因子，按 2023→2026 的实测斜率（年均 +5.0%）回溯，属模型估算值，
     面板内明示。死亡另挂一条 0.6%/年 的相对缓降（早诊早筛使 M/I 逐年下降），2026 年系数为 1，
     因此当年 M/I 与结果表一致。
     年龄别病例沿用结果表口径（例数 × AGE_SHARE），中标/世标/累积率与表格同一套算法。 */
  var TREND_GROWTH = 1.05;
  var TREND_METRICS = [
    { key: 'inc', name: '发病数', unit: '例', kind: 'count', color: '#3b82f6' },
    { key: 'incCrude', name: '粗发病率', unit: '/10万', kind: 'rate', color: '#2563eb' },
    { key: 'incCn', name: '中标发病率', unit: '/10万', kind: 'rate', color: '#0ea5e9' },
    { key: 'incWorld', name: '世标发病率', unit: '/10万', kind: 'rate', color: '#06b6d4' },
    { key: 'death', name: '死亡数', unit: '例', kind: 'count', color: '#ef4444' },
    { key: 'deathCrude', name: '粗死亡率', unit: '/10万', kind: 'rate', color: '#dc2626' },
    { key: 'deathCn', name: '中标死亡率', unit: '/10万', kind: 'rate', color: '#f97316' },
    { key: 'deathWorld', name: '世标死亡率', unit: '/10万', kind: 'rate', color: '#d97706' },
    { key: 'mi', name: 'M/I 死亡发病比', unit: '', kind: 'ratio', color: '#8b5cf6' },
    { key: 'cum', name: '累积发病(0-74)', unit: '%', kind: 'pct', color: '#10b981' }
  ];
  var TREND_DEFAULT_HIDDEN = ['incWorld', 'deathWorld', 'cum'];

  function trendEndYear() {
    /* 趋势终点同样以收尾时间所在年度为准 */
    var y = parseInt(String(statWindow().end || state.year || '2026').slice(0, 4), 10);
    return isNaN(y) ? 2026 : y;
  }
  function trendSpanYears() {
    var n = parseInt(state.trendSpan, 10);
    if (isNaN(n)) n = 5;
    return Math.max(3, Math.min(12, n));
  }
  function trendIncFactor(y) {
    if (YEAR_FACTOR[y] != null) return YEAR_FACTOR[y];
    return (YEAR_FACTOR['2023'] || 0.88) * Math.pow(TREND_GROWTH, y - 2023);
  }
  function trendDeathFactor(y) {
    return trendIncFactor(y) * Math.pow(0.994, y - 2026);
  }
  /* 与 factor() 的日期部分同算法：按“数据起始 → 收尾时间”的窗口天数折算，做同期对比 */
  function trendDayRatio() {
    var days = 365;
    var w = statWindow();
    var a = new Date(String(w.start).replace(/-/g, '/'));
    var b = new Date(String(w.end).replace(/-/g, '/'));
    if (!isNaN(a.getTime()) && !isNaN(b.getTime()) && b >= a) {
      days = Math.max(1, Math.round((b - a) / 86400000) + 1);
    }
    return Math.min(1.2, days / 365);
  }
  function trendBaseFactor() {
    return (REGION_FACTOR[state.region] || 1) * (SEX_FACTOR[state.sex] || 1) *
      (RANGE_FACTOR[state.cardRange] || 1) * (DATETYPE_FACTOR[state.dateType] || 1) * trendDayRatio();
  }

  function buildTrendData() {
    var end = trendEndYear(), span = trendSpanYears();
    var years = [];
    for (var i = span - 1; i >= 0; i--) years.push(end - i);
    var sites = filteredSites();
    var base = trendBaseFactor();
    var pop = popBase();
    var agePop = AGE_POP.map(function (s) { return Math.max(1, Math.round(pop * s)); });
    var agePopSum = agePop.reduce(function (a, b) { return a + b; }, 0);
    /* 与结果表一致：例数按所选年龄组占比折算；ASR / 累积率 / M/I 仍取全年龄口径 */
    var ageShare = 1;
    if (!isAllAges()) {
      ageShare = selectedAgeIndices().reduce(function (s, i) { return s + (AGE_SHARE[i] || 0); }, 0) || 1;
    }
    var rows = years.map(function (y) {
      var fi = base * trendIncFactor(y) * ageShare;
      var fd = base * trendDeathFactor(y) * ageShare;
      var inc = 0, death = 0;
      var incAge = AGE_LABELS.map(function () { return 0; });
      var deathAge = AGE_LABELS.map(function () { return 0; });
      sites.forEach(function (s) {
        var si = Math.max(1, Math.round(s.inc * fi));
        var sd = Math.max(0, Math.round(s.death * fd));
        inc += si;
        death += sd;
        /* 与结果表 siteSlice 同算法：按部位×年龄组分别取整后再汇总 */
        for (var k = 0; k < AGE_SHARE.length; k++) {
          incAge[k] += Math.round(si * AGE_SHARE[k]);
          deathAge[k] += Math.round(sd * AGE_SHARE[k]);
        }
      });
      var incRates = incAge.map(function (c, k) { return crudeRate(c, agePop[k]); });
      var deathRates = deathAge.map(function (c, k) { return crudeRate(c, agePop[k]); });
      /* 粗率走「年龄别合计」口径，与结果表合计行（rateBundle 的 totalN/totalP）逐位一致 */
      var incAgeSum = incAge.reduce(function (a, b) { return a + b; }, 0);
      var deathAgeSum = deathAge.reduce(function (a, b) { return a + b; }, 0);
      return {
        year: y,
        inc: inc,
        death: death,
        incCrude: crudeRate(incAgeSum, agePopSum),
        deathCrude: crudeRate(deathAgeSum, agePopSum),
        incCn: asr(incRates, CN2000_W),
        incWorld: asr(incRates, SEGI_W),
        deathCn: asr(deathRates, CN2000_W),
        deathWorld: asr(deathRates, SEGI_W),
        mi: inc ? death / inc : null,
        cum: cumRate074(incRates)
      };
    });
    return { years: years, rows: rows, estimatedBefore: years.filter(function (y) { return YEAR_FACTOR[y] == null; }) };
  }

  function trendMeta(key) {
    for (var i = 0; i < TREND_METRICS.length; i++) if (TREND_METRICS[i].key === key) return TREND_METRICS[i];
    return null;
  }
  function trendValue(key, v) {
    var m = trendMeta(key);
    if (v == null || isNaN(v)) return '—';
    if (m && m.kind === 'count') return num(v);
    if (m && m.kind === 'pct') return Number(v).toFixed(2) + '%';
    return Number(v).toFixed(2);
  }
  function trendAxisFmt(key, v) {
    var m = trendMeta(key);
    if (m && m.kind === 'count') return Math.abs(v) >= 10000 ? (v / 10000).toFixed(1) + '万' : String(Math.round(v));
    return Math.abs(v) >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString();
  }
  function trendNice(v) {
    if (!(v > 0)) return 1;
    var ex = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    var m = v / ex;
    var s = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    return s * ex;
  }
  /* 折线图：单指标卡片与多指标对比共用（viewBox 自适应宽度） */
  function trendSvg(o) {
    var labels = o.labels || [];
    var series = (o.series || []).filter(function (s) { return s.values && s.values.length; });
    if (!labels.length || !series.length) return '<div class="da-trend-empty">暂无可用于趋势分析的年度数据</div>';
    var W = o.w || 460, H = o.h || 132;
    var pl = 46, pr = 14, pt = 12, pb = 22;
    var iw = W - pl - pr, ih = H - pt - pb;
    var all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (v != null && !isNaN(v)) all.push(v); }); });
    if (!all.length) return '<div class="da-trend-empty">暂无可用于趋势分析的年度数据</div>';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var yMin, yMax;
    if (o.symmetric) {
      var mag = trendNice(Math.max(Math.abs(lo), Math.abs(hi)) * 1.08);
      yMin = -mag; yMax = mag;
    } else {
      yMin = o.zeroBase === false ? lo - (hi - lo) * 0.12 : 0;
      yMax = trendNice(hi * 1.06 || 1);
      if (yMax <= yMin) yMax = yMin + 1;
    }
    var X = function (i) { return labels.length === 1 ? pl + iw / 2 : pl + i * iw / (labels.length - 1); };
    var Y = function (v) { return pt + ih - (v - yMin) / (yMax - yMin) * ih; };
    var g = [];
    for (var t = 0; t <= 4; t++) {
      var vy = yMin + (yMax - yMin) * t / 4, yy = Y(vy);
      g.push('<line x1="' + pl + '" y1="' + yy + '" x2="' + (W - pr) + '" y2="' + yy + '" stroke="' + (t ? '#f1f5f9' : '#cbd5e1') + '"/>');
      g.push('<text x="' + (pl - 6) + '" y="' + (yy + 3.5) + '" text-anchor="end" font-size="10" fill="#94a3b8">' +
        htmlEsc(o.yfmt ? o.yfmt(vy) : String(Math.round(vy))) + '</text>');
    }
    if (o.symmetric) {
      g.push('<line x1="' + pl + '" y1="' + Y(0) + '" x2="' + (W - pr) + '" y2="' + Y(0) + '" stroke="#94a3b8" stroke-dasharray="3 3"/>');
    }
    var step = labels.length > 8 ? 2 : 1;
    labels.forEach(function (lab, i) {
      if (i % step) return;
      g.push('<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" fill="#64748b">' + htmlEsc(lab) + '</text>');
    });
    series.forEach(function (s) {
      var pts = [], d = '';
      s.values.forEach(function (v, i) {
        if (v == null || isNaN(v)) return;
        pts.push([X(i), Y(v), v, i]);
      });
      if (!pts.length) return;
      pts.forEach(function (p, k) { d += (k ? ' L' : 'M') + p[0] + ' ' + p[1]; });
      if (o.area && pts.length > 1) {
        g.push('<path d="' + d + ' L' + pts[pts.length - 1][0] + ' ' + Y(yMin) + ' L' + pts[0][0] + ' ' + Y(yMin) + ' Z" fill="' +
          s.color + '" fill-opacity=".08"/>');
      }
      g.push('<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + (o.strokeWidth || 2) +
        '" stroke-linejoin="round" stroke-linecap="round"/>');
      pts.forEach(function (p) {
        g.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (o.r || 2.8) + '" fill="#fff" stroke="' + s.color +
          '" stroke-width="' + (o.series.length > 1 ? 1.6 : 2) + '"><title>' +
          htmlEsc(labels[p[3]]) + ' · ' + htmlEsc(s.name) + '：' +
          htmlEsc(o.vfmt ? o.vfmt(p[2]) : String(p[2])) + '</title></circle>');
      });
    });
    return '<svg class="da-trend-svg" id="' + (o.id || '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      htmlEsc(o.title || '统计指标趋势') + '">' + g.join('') + '</svg>';
  }

  function trendDeltaHtml(key, vals) {
    var seq = vals.filter(function (v) { return v != null && !isNaN(v); });
    if (seq.length < 2) return '<span class="da-trend-unit">—</span>';
    var a = seq[seq.length - 2], b = seq[seq.length - 1];
    if (!a) return '<span class="da-trend-unit">—</span>';
    var pct = (b - a) / Math.abs(a) * 100;
    var up = pct > 0.005, down = pct < -0.005;
    var color = up ? '#dc2626' : down ? '#16a34a' : '#64748b';
    var arrow = up ? '▲' : down ? '▼' : '—';
    return '<span style="color:' + color + ';font-weight:600">' + arrow + ' ' + (up || down ? Math.abs(pct).toFixed(1) + '%' : '持平') +
      '</span><span class="da-trend-unit">同比</span>';
  }

  function trendCards(data) {
    var labels = data.rows.map(function (r) { return r.year + '年'; });
    return '<div class="da-trend-grid">' + TREND_METRICS.map(function (m) {
      var vals = data.rows.map(function (r) { return r[m.key]; });
      var last = vals[vals.length - 1];
      return '<div class="da-chart da-trend-card">' +
        '<h4>' + htmlEsc(m.name) + '<span class="da-trend-unit">' + htmlEsc(m.unit) + '</span>' +
        '<span class="da-trend-hint">' + trendDeltaHtml(m.key, vals) + '</span></h4>' +
        '<div style="font-size:17px;font-weight:700;color:' + m.color + ';font-variant-numeric:tabular-nums;margin:-2px 0 4px">' +
        trendValue(m.key, last) + '</div>' +
        trendSvg({
          labels: labels, title: m.name + '趋势', w: 460, h: 126, area: true,
          series: [{ name: m.name, color: m.color, values: vals }],
          yfmt: function (v) { return trendAxisFmt(m.key, v); },
          vfmt: function (v) { return trendValue(m.key, v); }
        }) +
        '</div>';
    }).join('') + '</div>';
  }

  function trendHiddenSet() {
    return Array.isArray(state.trendHidden) ? state.trendHidden : TREND_DEFAULT_HIDDEN.slice();
  }

  function trendCompare(data) {
    var labels = data.rows.map(function (r) { return r.year + '年'; });
    var hidden = trendHiddenSet();
    var shown = TREND_METRICS.filter(function (m) { return hidden.indexOf(m.key) < 0; });
    var series = shown.map(function (m) {
      var raw = data.rows.map(function (r) { return r[m.key]; });
      return { name: m.name, color: m.color, values: zscoreSeries(raw) };
    });
    var legend = TREND_METRICS.map(function (m) {
      var on = hidden.indexOf(m.key) < 0;
      return '<label><input type="checkbox"' + (on ? ' checked' : '') +
        ' onchange="DA.toggleTrendSeries(\'' + m.key + '\')"><i style="background:' + m.color + '"></i>' +
        htmlEsc(m.name) + '</label>';
    }).join('');
    return '<div class="da-trend-legend">' + legend + '</div>' +
      (series.length ? trendSvg({
        labels: labels, title: '多指标标准化对比（Z-score）', w: 1000, h: 320, symmetric: true, id: 'daTrendMainSvg',
        series: series, strokeWidth: 2,
        yfmt: function (v) { return v.toFixed(1); },
        vfmt: function (v) { return v.toFixed(2); }
      }) : '<div class="da-trend-empty">请至少勾选一个指标</div>') +
      '<div class="da-trend-note">各指标量纲不同（例 / 每10万 / 比值 / %），纵轴为按该指标自身均值与标准差标准化后的 Z-score；' +
      '曲线走势可直接比较相对变化幅度与拐点，Z=0 为该指标本区间的平均水平。</div>';
  }

  function trendTable(data) {
    var head = '<tr><th class="txt">统计指标</th>' + data.rows.map(function (r) {
      return '<th class="num">' + r.year + ' 年</th>';
    }).join('') + '<th class="num">区间变化</th></tr>';
    var body = TREND_METRICS.map(function (m) {
      var vals = data.rows.map(function (r) { return r[m.key]; });
      var valid = vals.filter(function (v) { return v != null && !isNaN(v); });
      var first = valid[0], last = valid[valid.length - 1];
      var chg = (first && last != null) ? (last - first) / Math.abs(first) * 100 : null;
      return '<tr><td class="txt"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' +
        m.color + ';margin-right:6px"></i>' + htmlEsc(m.name) + '<span class="da-trend-unit">' + htmlEsc(m.unit) + '</span></td>' +
        vals.map(function (v) { return '<td class="num">' + trendValue(m.key, v) + '</td>'; }).join('') +
        '<td class="num" style="color:' + (chg == null ? '#64748b' : chg > 0 ? '#dc2626' : chg < 0 ? '#16a34a' : '#64748b') + ';font-weight:600">' +
        (chg == null ? '—' : (chg > 0 ? '+' : '') + chg.toFixed(1) + '%') + '</td></tr>';
    }).join('');
    return '<div class="da-table-wrap da-trend-table" style="max-height:none"><table class="data-table"><thead>' + head +
      '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function renderTrendPanel() {
    var data = buildTrendData();
    var view = state.trendView || 'cards';
    var seg = '<div class="da-seg">' + [
      { v: 'cards', l: '分指标趋势' }, { v: 'compare', l: '标准化对比' }, { v: 'table', l: '数据表' }
    ].map(function (o) {
      return '<button type="button" class="' + (view === o.v ? 'active' : '') +
        '" onclick="DA.set(\'trendView\',\'' + o.v + '\')">' + o.l + '</button>';
    }).join('') + '</div>';
    var spanSel = '<select onchange="DA.set(\'trendSpan\',this.value)" title="趋势时间跨度">' +
      [5, 8, 10, 12].map(function (n) {
        return '<option value="' + n + '"' + (String(trendSpanYears()) === String(n) ? ' selected' : '') + '>近 ' + n + ' 年</option>';
      }).join('') + '</select>';
    var est = data.estimatedBefore;
    var note = '口径：' + htmlEsc(state.region) + ' · ' + htmlEsc(diseaseLabel()) + ' · ' + htmlEsc(state.sex) +
      ' · ' + htmlEsc(ageFilterLabel()) + ' · ' + htmlEsc(state.cardRange) +
      '；各年统一按当前日期窗口折算（同期对比），年度因子与结果表同源。' +
      (est.length === 1 ? '其中 ' + est[0] + ' 年无实测年度因子，按登记增长模型回溯，属估算值。'
        : est.length ? '其中 ' + est[0] + '–' + est[est.length - 1] + ' 年无实测年度因子，按登记增长模型回溯，属估算值。' : '');
    var body = view === 'compare' ? trendCompare(data) : view === 'table' ? trendTable(data) : trendCards(data);
    var tools = spanSel + seg +
      '<button class="btn btn-outline btn-sm" onclick="DA.exportTrendCsv()">导出CSV</button>' +
      (view === 'compare' ? '<button class="btn btn-outline btn-sm" onclick="DA.exportTrendPng()">导出PNG</button>' : '') +
      '<button class="btn btn-ghost btn-sm" onclick="DA.toggleTrend()">收起</button>';
    return '<div class="da-trend" id="daTrendPanel">' +
      '<div class="da-trend-head"><div>' +
      '<div class="da-trend-title">统计指标时间趋势</div>' +
      '<div class="da-trend-sub">' + note + '</div></div>' +
      '<div class="da-trend-tools">' + tools + '</div></div>' +
      body + '</div>';
  }

  function trendCsvText(data) {
    var cell = function (v) { return v == null ? '' : String(v); };
    var lines = [['统计年度'].concat(TREND_METRICS.map(function (m) {
      return m.name + (m.unit ? '(' + m.unit + ')' : '');
    })).map(cell).join(',')];
    data.rows.forEach(function (r) {
      lines.push([r.year].concat(TREND_METRICS.map(function (m) {
        var v = r[m.key];
        return v == null || isNaN(v) ? '' : (m.kind === 'count' ? Math.round(v) : Number(v).toFixed(4));
      })).map(cell).join(','));
    });
    return lines.join('\r\n');
  }

  function renderProgress() {
    var months = Array.from({ length: 12 }, function (_, i) { return (i + 1) + '月'; });
    var f = factor();
    var list = groups();
    var series = list.map(function (g, index) {
      return {
        g: g,
        label: groupLabel(g),
        values: months.map(function (_, m) { return Math.max(0, Math.round((38 + index * 11 + m * 3) * f)); })
      };
    });
    var monthTotals = months.map(function (_, mi) {
      return series.reduce(function (s, row) { return s + row.values[mi]; }, 0);
    });
    var yearTotal = monthTotals.reduce(function (a, b) { return a + b; }, 0);
    var peakIdx = monthTotals.indexOf(Math.max.apply(null, monthTotals));
    var zeroCount = series.filter(function (row) { return row.values.every(function (v) { return v === 0; }); }).length;
    var headers = dimHeaders();
    var rows = series.map(function (row, index) {
      var total = row.values.reduce(function (a, b) { return a + b; }, 0);
      var hl = state.highlight === row.label ? ' class="row-hl row-click"' : ' class="row-click"';
      return '<tr' + hl + ' onclick="DA.highlight(\'' + esc(row.label) + '\')"><td class="idx">' + (index + 1) + '</td>' +
        dimCells(row.g) +
        '<td class="num">' + num(total) + '</td>' +
        row.values.map(function (v) { return '<td class="num">' + num(v) + '</td>'; }).join('') +
        '</tr>';
    }).join('');
    var totalRow = '<tr class="total"><td class="idx">—</td>' +
      headers.map(function (_, i) { return i === 0 ? '<td>合计</td>' : '<td></td>'; }).join('') +
      '<td class="num">' + num(yearTotal) + '</td>' +
      monthTotals.map(function (v) { return '<td class="num">' + num(v) + '</td>'; }).join('') +
      '</tr>';

    var filter = '<div class="da-filter">' +
      selectField('汇总维度', 'group', [{ value: 'region', label: '区划' }, { value: 'unit', label: '单位' }, { value: 'user', label: '用户' }]) +
      selectField('日期类型', 'dateType', ['上报日期', '确诊日期', '死亡日期']) +
      selectField('统计年度', 'year', ['2026', '2025', '2024', '2023']) +
      selectField('病例归属', 'scope', ['按患者户籍地', '按报告单位所在地'], 'wide') +
      selectField('报卡范围', 'cardRange', ['有效报卡', '全部报卡']) +
      selectField('行政区划', 'region', ['江西省', '南昌市', '赣州市', '九江市']) +
      actions() + '</div>';

    return pageShell(PAGES['analysis-progress'], filter +
      kpiRow([
        { label: '本年合计', value: num(yearTotal) },
        { label: '月均', value: num(Math.round(yearTotal / 12)) },
        { label: '峰值月', value: months[peakIdx], sub: num(monthTotals[peakIdx]) + ' 张' },
        { label: '零报对象', value: String(zeroCount), sub: '当前样本' }
      ]) +
      '<div class="da-table-wrap compact"><table class="data-table" style="min-width:620px"><thead><tr><th class="idx">序号</th>' +
      headers.map(function (h, i) { return '<th' + (i === 0 ? ' class="sticky"' : '') + '>' + h + '</th>'; }).join('') +
      '<th class="num">合计</th>' +
      months.map(function (m) { return '<th class="num">' + m + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + totalRow + '</tbody></table></div>');
  }

  /* ==================== 报卡质量 · 国家预警值配置 ====================
     与预警监测 B 层（登记质量预警）规则口径联动：超过预警值的列整列标注预警，
     点击超标列头可直接按 B-COMPLETENESS 规则生成预警 + 工单。
     依据：《中国肿瘤登记年报》《IARC CI5》《中国肿瘤登记工作指导手册》及国家登记质量评价参考 */
  /* 2026-10-20 追加登记质量指标（迟报率 / 重复率 / MV% / DCO% / M/I）。
     2026-11-13 按需求恢复「迟报率」列（此前曾下线）。
     本表除「缺失比例」（越低越好，超上限即预警）外还有两类：
       · ratio 比值（M/I，落在参考区间内才算达标，两端都可能越界）
       · min 正向指标（MV%，低于下限即预警）
     取值统一走 qcRowValue，判定/展示走 qcDev / qcNear，避免各处各写一套方向。
     原「分期与病理完整率」已删：分期完整度由「分期」缺失率反映、病理完整度由「MV%」反映，不再重复立列。 */
  var QC_LIMITS = {
    '迟报率': { limit: 5, basis: '省级报卡质量考核：报告卡超过上报时限（确诊后 30 日内）的比例参考上限 5%' },
    '重复率': { limit: 3, basis: '国家登记质量评价参考：疑似重复卡（重卡）占比上限 3%，重卡会虚增分子、抬高全部率值' },
    'MV%': { limit: 66, dir: 'min', basis: '《中国肿瘤登记年报》可靠性指标；IARC CI5 收录参考下限 MV%（形态学确诊比例）≥ 66%' },
    'DCO%': { limit: 15, basis: '《中国肿瘤登记年报》完整性指标；DCO%（仅死亡证明来源）上限 15%，与死亡补发病闭环联合研判' },
    'M/I': { limit: 0.85, low: 0.55, dir: 'ratio', basis: '国家肿瘤登记质量考核参考：死亡发病比 M/I 宜落在 0.55 ~ 0.85 区间，过低提示漏报、过高提示发病补报不足' },
    '户籍外卡': { limit: 5, basis: '国家登记质量评价参考：户籍外卡占比参考上限 5%，超标需核对病例归属口径' },
    '警告卡': { limit: 3, basis: '省级报卡质量考核：逻辑校验警告卡占比参考上限 3%' },
    '身份证号': { limit: 2, basis: '《中国肿瘤登记工作指导手册》：关键身份字段缺失率上限 2%' },
    '其它证件号': { limit: 5, basis: '国家登记质量评价参考：证件类字段缺失率上限 5%' },
    '联系电话': { limit: 5, basis: '《中国肿瘤登记工作指导手册》：随访联系字段缺失率上限 5%' },
    '联系人': { limit: 5, basis: '《中国肿瘤登记工作指导手册》：随访联系字段缺失率上限 5%' },
    '联系人电话': { limit: 5, basis: '《中国肿瘤登记工作指导手册》：随访联系字段缺失率上限 5%' },
    '职业': { limit: 5, basis: '国家登记质量评价参考：基本信息字段缺失率上限 5%' },
    '民族': { limit: 2, basis: '国家登记质量评价参考：民族字段缺失率上限 2%' },
    '婚姻': { limit: 5, basis: '国家登记质量评价参考：基本信息字段缺失率上限 5%' },
    '工作单位': { limit: 5, basis: '国家登记质量评价参考：基本信息字段缺失率上限 5%' },
    '分期': { limit: 15, basis: '国家肿瘤登记质量考核：TNM 分期缺失率上限 15%' },
    'T': { limit: 15, basis: '国家肿瘤登记质量考核：TNM 分期缺失率上限 15%' },
    'N': { limit: 15, basis: '国家肿瘤登记质量考核：TNM 分期缺失率上限 15%' },
    'M': { limit: 15, basis: '国家肿瘤登记质量考核：TNM 分期缺失率上限 15%' },
    '治疗信息': { limit: 10, basis: '国家肿瘤登记质量考核：治疗信息缺失率上限 10%' }
  };
  function qcLimitOf(name) { return QC_LIMITS[name] ? QC_LIMITS[name].limit : null; }
  /* 各市登记运营基线：与 cockpit-module.js / home-dashboard.js 的 META 同源同值（mv / dco / dup / mi），
     本页只读不改；那边改基线时这里同步改，避免报卡质量与数据看板对同一地市给出两套口径。 */
  function qcCityMeta() {
    if (qcCityMetaCache) return qcCityMetaCache;
    qcCityMetaCache = {
      '360100': { mv: 79.5, dco: 3.6, dup: 2.0, mi: .615 },
      '360200': { mv: 73.2, dco: 4.6, dup: 2.7, mi: .642 },
      '360300': { mv: 71.6, dco: 5.2, dup: 3.1, mi: .678 },
      '360400': { mv: 76.4, dco: 4.3, dup: 2.4, mi: .651 },
      '360500': { mv: 78.1, dco: 3.9, dup: 2.2, mi: .623 },
      '360600': { mv: 77.3, dco: 4.0, dup: 2.3, mi: .618 },
      '360700': { mv: 74.8, dco: 4.9, dup: 3.6, mi: .604 },
      '360800': { mv: 72.4, dco: 5.4, dup: 3.8, mi: .636 },
      '360900': { mv: 73.9, dco: 5.1, dup: 3.2, mi: .647 },
      '361000': { mv: 71.9, dco: 5.7, dup: 4.1, mi: .655 },
      '361100': { mv: 70.8, dco: 6.1, dup: 4.4, mi: .659 }
    };
    return qcCityMetaCache;
  }
  var qcCityMetaCache = null;
  /* 判定基准文字：缺失比例/比值 →「≤x」，正向指标 →「≥x」 */
  function qcLimitText(name) {
    var c = QC_LIMITS[name];
    if (!c) return '';
    if (c.dir === 'ratio') return c.low + ' ~ ' + c.limit;
    return (c.dir === 'min' ? '≥' : '≤') + c.limit;
  }
  function qcRowValue(row, colName, fields, qual) {
    if (colName === '户籍外卡') return row.outer;
    if (colName === '警告卡') return row.warn;
    if (qual && qual.indexOf(colName) >= 0) return row[colName];
    var fi = fields.indexOf(colName);
    return fi >= 0 ? row.fields[fi] : null;
  }
  /* 越界判定：返回偏差量（缺失比例/正向指标为个百分点，比值为偏离最近端点的绝对值），达标返回 null */
  function qcDev(v, name) {
    if (!QC_LIMITS[name] || v == null) return null;
    return null; /* 2026-10-20 按需求：报卡质量监测页只出数，不再做越线判定与预警提示 */
  }
  /* 接近预警线（关注级）：同一指标达到偏离量的 80%，M/I 两端各自比 */
  function qcNear(v, name) {
    if (!QC_LIMITS[name] || v == null) return false;
    return false; /* 同上：关注级着色一并关闭 */
  }
  function qcFmt(v, name) {
    return name === 'M/I' ? v.toFixed(2) : v.toFixed(2) + '%';
  }
  /* 2026-10-20 按需求：单元格不再标红/标黄、不带判定基准悬停提示，只显示数值 */
  function qcCell(v, name) {
    return '<td class="num">' + qcFmt(v, name) + '</td>';
  }
  /* 副行原因文案（当前不再渲染副行，保留函数供预警联动复用） */
  function qcReasonText(v, name) {
    var c = QC_LIMITS[name];
    if (!c) return name + ' ' + qcFmt(v, name);
    var d = qcDev(v, name);
    var tail = d ? (d.dirs === 'down' && c.dir !== 'ratio' ? '，偏低 ' : '，偏高 ') + d.dev.toFixed(2) + (c.dir === 'ratio' ? '' : 'pct') : '';
    return name + ' ' + qcFmt(v, name) + '（判定基准 ' + qcLimitText(name) + '%' + tail + '）';
  }
  var qcLast = null;
  /* 单条建预警：按 dedupeKey 去重（createStatsWarning 内部复用已有预警+工单） */
  function qcCreateOne(row, colName) {
    var lim = qcLimitOf(colName);
    if (lim == null || typeof createStatsWarning !== 'function' || !qcLast) return null;
    var v = qcRowValue(row, colName, qcLast.fields, qcLast.qual);
    var d = qcDev(v, colName);
    if (!d) return null;
    var basis = QC_LIMITS[colName].basis;
    var unit = colName === 'M/I' ? '' : '%';
    var devText = colName === 'M/I'
      ? (d.dirs === 'up' ? '高于上界 ' : '低于下界 ') + d.dev.toFixed(2)
      : (d.dirs === 'down' ? '低于下限 ' : '超出上限 ') + d.dev.toFixed(2) + ' 个百分点';
    return createStatsWarning('B-COMPLETENESS', {
      targetType: 'REGISTRY',
      targetId: row.label + '|报卡质量|' + colName,
      targetLabel: state.year + '年 ' + row.label + '「' + colName + '」' + v.toFixed(2) + unit + ' 偏离国家预警值',
      period: state.year + '年',
      metricValue: v,
      metricLabel: colName + ' ' + v.toFixed(2) + unit,
      severity: d.dev > (colName === 'M/I' ? 0.1 : lim * 0.5) ? 'URGENT' : 'ATTENTION',
      thresholdSnapshot: '国家预警值 ' + qcLimitText(colName) + unit,
      snapshot: {
        汇总对象: row.label, 指标列: colName, 卡片总数: row.total + '张',
        实际值: v.toFixed(2) + unit, 国家预警值: qcLimitText(colName) + unit,
        偏差: devText,
        判定依据: basis, 来源: '报卡质量监测页联动生成'
      },
      evidence: [
        { label: '指标依据', value: basis },
        { label: '实际/预警值', value: v.toFixed(2) + unit + ' / ' + qcLimitText(colName) + unit },
        { label: '核实要求', value: colName === 'M/I' ? '核对发病与死亡上报是否同步完整，复核后可在预警工单中反馈' : '回补缺失字段并核对上报口径，复核后可在预警工单中反馈' },
        { label: '触发来源', value: '数据中心 · 报卡质量监测（' + state.year + ' 年）' }
      ]
    });
  }
  /* 该汇总对象本年度是否已有报卡质量联动预警（决定副行显示「生成工单」还是「查看工单」） */
  function qcFindWarnings(label) {
    if (typeof warnings === 'undefined' || !Array.isArray(warnings) || !qcLast) return [];
    var prefix = label + '|报卡质量|', period = state.year + '年';
    return warnings.filter(function (w) {
      return w.ruleId === 'B-COMPLETENESS' && w.period === period && String(w.targetId).indexOf(prefix) === 0;
    });
  }
  function qcHasWarning(label) { return qcFindWarnings(label).length > 0; }
  /* 统一收尾：toast + 跳工单列表 + 打开末张工单详情 */
  function qcFinish(created, lastTicket) {
    toast(created ? '已按 B 层规则生成 ' + created + ' 条预警与工单' : '超标对象均已存在预警，正在打开');
    if (typeof waNavigate === 'function') waNavigate('warning-tickets');
    if (lastTicket && typeof showTicketDetail === 'function') showTicketDetail(lastTicket.id);
  }

  function renderQuality() {
    /* 数据质量评估报告两视图（2026-11-13）：默认表格 / 报告查询 / 报告详情。
       2026-11-13 二改：报告列表升为页内一级页签「质量评估报告」——原先只靠筛选条里的
       「报告查询」小按钮进列表，入口不明显、不像导航；页签在三个视图下都常驻顶部。 */
    var body;
    if (state.qcReportView === 'list') body = renderQcReportList();
    else if (state.qcReportView === 'detail') body = renderQcReportDetail();
    else body = renderProcessQcBody();
    return pageShell(PAGES['analysis-quality'], qcReportTabs() + body);
  }

  /* 页签：质量评估报告的一级入口（复用 .da-seg 分段控件样式）
     2026-11-24：新增「漏报率分析」页签（实现见 analysis-missed-rate.js），不再单独占菜单项。 */
  function qcReportTabs() {
    var n = qcReportsLoad().length;
    /* 2026-12-01 按需求：删除「漏报率分析」页签——漏报率报告改为从「生成报告」生成，
       与质量评估报告同库同列表（用类型区分）。 */
    return '<div class="da-seg" style="margin-bottom:10px">' +
      '<button type="button" class="' + (state.qcReportView === '' ? 'active' : '') + '" onclick="DA.qcReportTab(\'data\')">监测数据</button>' +
      '<button type="button" class="' + (state.qcReportView === 'list' || state.qcReportView === 'detail' ? 'active' : '') + '" onclick="DA.qcReportTab(\'report\')">质量评估报告' + (n ? '（' + n + '）' : '') + '</button>' +
      '</div>';
  }

  function renderProcessQcBody() {
    var baseFields = ['身份证号', '其它证件号', '联系电话', '联系人', '联系人电话', '职业', '民族', '婚姻', '工作单位'];
    var tumFields = ['分期', 'T', 'N', 'M', '治疗信息'];
    var fields = baseFields.concat(tumFields);
    /* 登记质量指标（2026-10-20 追加）：排到所有缺失比例列之前（紧跟维度列）。
       2026-10-20 二改：「分期与病理完整率」删除——它与「肿瘤信息缺失比例 ▸ 分期」+「MV%」同源重复，
       且派生值可能高于 MV%，与本列定义冲突；分期完整度看「分期」缺失率、病理完整度看「MV%」，不再另立一列。 */
    var qualKeys = ['迟报率', '重复率', 'MV%', 'DCO%', 'M/I'];
    var f = factor();
    var headers = qcDimHeaders();
    /* 登记质量数值：以各市登记运营基线（cockpit-module.js 的 META：mv/dco/dup）为锚，
       叠加按对象编号的确定性抖动——换筛选/重渲染结果稳定，不会出现同一行数字来回跳。
       报卡质量监测看的是「报卡口径」，与该市登记处年度口径可以有差异，因此做小幅抖动而非直取原值。 */
    function qcJit(label, i, salt, amp) {
      var x = Math.sin(i * 12.9898 + salt * 78.233 + label.length * 3.7) * 43758.5453;
      return (x - Math.floor(x) - 0.5) * 2 * amp;
    }
    /* 区划口径能对上地市码时取该市基线，单位/用户口径取全省均值锚点 */
    function cityBase(g, key, dflt) {
      var ck = g && g.regionCode ? String(g.regionCode).slice(0, 6) : null;
      var meta = ck ? qcCityMeta()[ck] : null;
      return meta && typeof meta[key] === 'number' ? meta[key] : dflt;
    }
    var list = groups().map(function (g, index) {
      var total = Math.max(20, Math.round((1220 - index * 126) * f));
      var label = groupLabel(g);
      var warn = +(1.8 + index * 0.5);
      /* 迟报率（2026-11-13 恢复）：上报时限 30 日内报卡占比的补率，超 5% 预警 */
      var late = Math.max(0.4, +(1.2 + index * 0.45 + qcJit(label, index, 1, 0.8)).toFixed(2));
      var dup = Math.max(0.2, +(cityBase(g, 'dup', 2.9) * 0.8 + index * 0.22 + qcJit(label, index, 2, 0.5)).toFixed(2));
      var mv = Math.min(96, +(cityBase(g, 'mv', 74.5) - index * 1.6 + qcJit(label, index, 3, 3.5)).toFixed(2));
      var dco = Math.max(0.3, +(cityBase(g, 'dco', 4.8) * 0.75 + index * 0.18 + qcJit(label, index, 4, 0.6)).toFixed(2));
      var mi = +(cityBase(g, 'mi', 0.64) + qcJit(label, index, 5, 0.03)).toFixed(2);
      var row = {
        g: g,
        label: label,
        total: total,
        outer: +(3.3 + index * 0.55),
        warn: warn,
        fields: fields.map(function (_, fi) { return +(0.9 + index * 0.3 + fi * 0.15); }),
        '迟报率': late,
        '重复率': dup,
        'MV%': mv,
        'DCO%': dco,
        'M/I': mi
      };
      return row;
    });
    /* 2026-10-20 按需求：登记质量指标（迟报率/重复率/MV%/DCO%/M/I）是登记处级口径，
       只在「汇总维度 = 区划」时出列；单位 / 用户维度不显示，避免个体口径硬套机构质量指标。 */
    var showQual = state.group === 'region';
    var qualCols = showQual ? qualKeys : [];
    var colKeys = qualCols.concat(['卡片总数', '户籍外卡', '警告卡'], fields);
    /* 列分组顺序 = 表格实际列序：登记质量指标 → 卡片逻辑校验 → 基本信息缺失比例 → 肿瘤信息缺失比例 */
    var colGroups = [
      { cls: 'gq', name: '登记质量指标', keys: qualCols },
      { cls: 'gx', name: '卡片逻辑校验', keys: ['卡片总数', '户籍外卡', '警告卡'] },
      { cls: 'gb', name: '基本信息缺失比例', keys: baseFields },
      { cls: 'gt', name: '肿瘤信息缺失比例', keys: tumFields }
    ].filter(function (grp) { return grp.keys.length > 0; });
    var colOver = {};
    var overCols = [];
    /* 2026-10-20 按需求：本页不再产出越线判定、粉色预警行、列头 ⚠ 与顶部预警条，纯出数 */
    qcLast = { list: list, fields: fields, qual: qualCols, colKeys: colKeys, colOver: colOver, overCols: overCols };
    var rows = list.map(function (row, index) {
      var hl = state.highlight === row.label ? ' row-hl' : '';
      return '<tr class="row-click' + hl + '" onclick="DA.highlight(\'' + esc(row.label) + '\')"><td class="idx">' + (index + 1) + '</td>' +
        qcDimCells(row.g) +
        qualCols.map(function (k) { return qcCell(row[k], k); }).join('') +
        '<td class="num">' + num(row.total) + '</td>' +
        qcCell(row.outer, '户籍外卡') +
        qcCell(row.warn, '警告卡') +
        row.fields.map(function (p, fi) { return qcCell(p, fields[fi]); }).join('') + '</tr>';
    }).join('');

    var filter = '<div class="da-filter">' +
      selectField('汇总维度', 'group', [{ value: 'region', label: '区划' }, { value: 'unit', label: '单位' }, { value: 'user', label: '用户' }]) +
      selectField('日期类型', 'dateType', ['上报日期', '确诊日期', '死亡日期']) +
      selectField('统计年度', 'year', ['2026', '2025', '2024', '2023']) +
      selectField('报卡范围', 'cardRange', ['有效报卡', '全部报卡']) +
      selectField('病例归属', 'scope', ['按患者户籍地', '按报告单位所在地'], 'wide') +
      selectField('行政区划', 'region', ['江西省', '南昌市', '赣州市', '九江市']) +
      actions(qcReportBtns()) + '</div>';

    if (!document.getElementById('qc-group-css')) {
      var qcCss = document.createElement('style');
      qcCss.id = 'qc-group-css';
      qcCss.textContent =
        '.da-table-wrap table.data-table thead tr.qc-group-head th{height:46px;text-align:center;vertical-align:middle;color:#fff;font-size:13px;font-weight:600;padding:8px 10px;border-right:1px solid rgba(255,255,255,.22);border-bottom:1px solid rgba(255,255,255,.22);letter-spacing:.2px}' +
        '.da-table-wrap table.data-table thead tr.qc-group-head th.gd{background:linear-gradient(180deg,#5b6c83,#3e4c60)}' +
        '.da-table-wrap table.data-table thead tr.qc-group-head th.gx{background:linear-gradient(180deg,#6a98df,#4f7fc9)}' +
        '.da-table-wrap table.data-table thead tr.qc-group-head th.gb{background:linear-gradient(180deg,#28b3a5,#128e82)}' +
        '.da-table-wrap table.data-table thead tr.qc-group-head th.gt{background:linear-gradient(180deg,#ec9f42,#cc8220)}' +
        '.da-table-wrap table.data-table thead tr.qc-group-head th.gq{background:linear-gradient(180deg,#9b7bd4,#7a5bb5)}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th{height:38px;font-size:12px;font-weight:600;padding:7px 8px;border-right:1px solid rgba(255,255,255,.15)}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th.sd{background:#f1f5f9;color:#475569}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th.sx{background:#eef4fd;color:#2f5fa6}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th.sb{background:#e8f8f5;color:#0c7b6f}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th.st{background:#fdf4e6;color:#9c5e15}' +
        '.da-table-wrap table.data-table thead tr.qc-sub-head th.sq{background:#f3eefb;color:#5b3f96}' +
        /* 2026-10-20 按需求：去掉标红/标黄/预警条/副行/间隔行，表格回归普通样式 */
        '.da-table-wrap table.data-table{border-collapse:separate !important;border-spacing:0 !important}' +
        /* 生成报告悬浮展开（2026-12-01）：默认隐藏，hover 显示两项 */
        '.dqr-gen-menu{display:none;position:absolute;top:30px;right:0;z-index:40;background:#fff;border:1px solid #e2e8f0;border-radius:6px;box-shadow:0 8px 20px rgba(15,23,42,.16);padding:4px;min-width:180px}' +
        '.dqr-gen-menu .btn{display:block;width:100%;text-align:left;white-space:nowrap}' +
        '.dqr-gen:hover .dqr-gen-menu{display:block}';
      document.head.appendChild(qcCss);
    }

    var groupHeader = '<tr class="qc-group-head">' +
      '<th rowspan="2" class="idx gd">序号</th>' +
      headers.map(function (h, i) { return '<th rowspan="2" class="' + (i === 0 ? 'sticky gd' : 'gd') + '">' + h + '</th>'; }).join('') +
      colGroups.map(function (grp) {
        return '<th colspan="' + grp.keys.length + '" class="' + grp.cls + '">' + grp.name + '</th>';
      }).join('') +
      '</tr>';

    function qcSubTh(cls, name) {
      return '<th class="num ' + cls + '">' + name + '</th>';
    }
    var subHeader = '<tr class="qc-sub-head">' +
      qualCols.map(function (k) { return qcSubTh('sq', k); }).join('') +
      '<th class="num sx">卡片总数</th>' +
      qcSubTh('sx', '户籍外卡') +
      qcSubTh('sx', '警告卡') +
      baseFields.map(function (f) { return qcSubTh('sb', f); }).join('') +
      tumFields.map(function (f) { return qcSubTh('st', f); }).join('') +
      '</tr>';

    return filter +
      (list.length
        ? '<div class="da-table-wrap"><table class="data-table tbl-auto"><thead>' + groupHeader + subHeader + '</thead><tbody>' + rows + '</tbody></table></div>'
        : emptyResult('当前筛选下无数据'));
  }

  /* ==================== 数据质量评估报告（2026-11-13 新增） ====================
     功能点：① 生成数据质量评估报告（完整性/准确性/及时性/一致性/规范性五维度）
             ② 导出数据质量评估报告（Word / PDF 供上报）
             ③ 报告查询（历史评估报告检索、查看、删除）
     评估口径与 QC_LIMITS 对齐：身份证≤2、基本信息≤5、肿瘤信息≤10、警告卡≤3、
     迟报率≤5、重复率≤3、户籍外卡≤5、MV%≥66、DCO%≤15、M/I 0.55~0.85。
     报告落 localStorage（jx.analysis.qcReports.v1），编号 DQR-<年度>-<三位序号>。 */
  /* ==================== 通用 localStorage 仓储（A~E 五类能力复用） ====================
     原型级：所有"存储/异步/权限/审计"均为前端模拟，对接后端时仅替换以下读写为 API，
     接口形态（load/save/insert）保持不变。 */
  function lsLoad(key) {
    try { var a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function lsSave(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) {}
  }
  function lsInsert(key, item) {
    var l = lsLoad(key); l.unshift(item); lsSave(key, l); return item;
  }
  function lsUpsert(key, id, patch) {
    var l = lsLoad(key);
    for (var i = 0; i < l.length; i++) { if (l[i].id === id) { l[i] = Object.assign({}, l[i], patch); break; } }
    lsSave(key, l); return l;
  }
  function lsRemove(key, id) {
    lsSave(key, lsLoad(key).filter(function (x) { return x.id !== id; }));
  }
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
  }
  function hexToRgb(hex) {
    if (!hex) return '11,101,194';
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return m ? parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) : '11,101,194';
  }
  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  /* 统计辅助（B3 置信区间 / B4 Z-score）：基于现有 mock 聚合结果计算，不引入新数据源 */
  function confidenceInterval(p, n) {
    if (!n || n <= 0) return null;
    var se = Math.sqrt(p * (1 - p) / n);
    return { low: Math.max(0, p - 1.96 * se), high: Math.min(1, p + 1.96 * se) };
  }
  function zscoreSeries(vals) {
    if (!vals || !vals.length) return [];
    var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    var variance = vals.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / vals.length;
    var sd = Math.sqrt(variance) || 1;
    return vals.map(function (v) { return +((v - mean) / sd).toFixed(3); });
  }
  /* E 类：敏感数据识别 —— 「是否涉及身份证号、手机号等敏感数据」
     判定口径取并集：① 字段名出现（身份证号 / 手机号 / 联系电话等）② 值命中（18/15 位身份证、11 位手机号）。
     返回命中类型，供日志区分「涉及哪类敏感数据」而不是只标一个「敏感」。 */
  function sensitiveKinds(text) {
    var kinds = [];
    if (!text) return kinds;
    if (/身份证|证件号/.test(text) || /(\d{17}[\dXx]|\d{15})/.test(text)) kinds.push('身份证号');
    if (/手机号|联系电话|联系人电话/.test(text) || /(1[3-9]\d{9})/.test(text)) kinds.push('手机号');
    return kinds;
  }
  function detectSensitive(text) {
    return sensitiveKinds(text).length > 0;
  }
  /* E4：检测当前页面渲染结果是否含敏感字段（原型级；聚合查询默认不含，保留识别能力） */
  function detectSensitiveInDom() {
    try {
      var box = document.getElementById('pageContainer');
      if (!box) return false;
      return detectSensitive(box.innerText || '');
    } catch (e) { return false; }
  }
  /* 当前页面渲染结果命中的敏感类型 */
  function sensitiveKindsInDom() {
    try {
      var box = document.getElementById('pageContainer');
      return box ? sensitiveKinds(box.innerText || '') : [];
    } catch (e) { return []; }
  }
  var CURRENT_USER = (window.__currentUser && window.__currentUser.name) || '当前用户'; // 假设：沿用登录上下文，原型固定

  var QC_REPORT_LS_KEY = 'jx.analysis.qcReports.v1';
  function qcReportsLoad() {
    try {
      var arr = JSON.parse(localStorage.getItem(QC_REPORT_LS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function qcReportsSave(list) {
    /* 质控报告只保留最近 100 份，避免报告库无上限增长撑爆配额 */
    if (list.length > 100) list = list.slice(0, 100);
    try { localStorage.setItem(QC_REPORT_LS_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function qcReportOf(id) {
    var arr = qcReportsLoad();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function qcDownloadFile(name, content, mime) {
    try {
      var blob = new Blob(['\ufeff' + content], { type: mime || 'text/html;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); if (a.remove) a.remove(); }, 300);
      return true;
    } catch (e) { return false; }
  }
  function qcNow() {
    var d = new Date();
    return fmtDate(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function qcPad3(n) { return (n < 10 ? '00' : n < 100 ? '0' : '') + n; }
  /* 2026-12-01 按需求：删除自造的「综合得分 / 评估等级」评分体系（无需求依据），
     连折算分数的 qcScoreDown/Min/Ratio 一并移除；改为「实测值 vs 参考阈值」的
     达标判定——只陈述事实，不给分、不分级。 */
  function qcPassDown(v, limit) { return v == null ? null : v <= limit; }
  function qcPassMin(v, floor) { return v == null ? null : v >= floor; }
  function qcPassRatio(v, low, high) { return v == null ? null : (v >= low && v <= high); }
  function qcMeanVal(list, get) {
    var s = 0, n = 0;
    list.forEach(function (x) { var v = get(x); if (v != null && !isNaN(v)) { s += v; n++; } });
    return n ? +(s / n).toFixed(2) : null;
  }
  function qcMeanArr(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function qcNum2(v, unit) { return v == null ? '—' : v.toFixed(2) + (unit || ''); }
  function qcGroupLabel(g) { return g === 'region' ? '区划' : g === 'unit' ? '单位' : g === 'user' ? '用户' : (g || '—'); }

  function qcReportBtns() {
    /* 2026-12-01 按需求：「生成数据质量评估报告」改为「生成报告」，
       鼠标悬浮展开两项（质量评估报告 / 漏报率报告）。 */
    return '<span class="dqr-gen" style="position:relative;display:inline-block">' +
      '<button class="btn btn-outline btn-sm" onclick="DA.qcReportGenerate()">生成报告 ▾</button>' +
      '<span class="dqr-gen-menu">' +
        '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportGenerate()">生成数据质量评估报告</button>' +
        '<button class="btn btn-ghost btn-sm" onclick="DA.qcMissReportGenerate()">生成漏报率报告</button>' +
      '</span></span>';
  }
  /* 生成漏报率报告：委托漏报率模块计算并落库，随后与质量评估报告走同一套生成交互
     （留在报告列表 + 自动弹预览 + 同格式提示），2026-12-01 按需求统一。 */
  function qcMissReportGenerate() {
    if (!window.DAMiss || typeof window.DAMiss.generate !== 'function') {
      toast('漏报率分析未加载', 'error'); return;
    }
    var rep = window.DAMiss.generate({ silent: true });
    if (!rep) { toast('当前条件下无漏报率数据，无法生成报告', 'error'); return; }
    state.qcReportView = 'list';
    state.qcReportDetailId = '';
    state.qcPreviewId = rep.id;
    toast('漏报率报告已生成：' + rep.id);
    refresh();
  }

  /* ① 生成数据质量评估报告：按当前筛选口径对报卡质量监测数据做五维度评估 */
  function qcReportGenerate() {
    if (!qcLast || !qcLast.list || !qcLast.list.length) { toast('当前筛选下无报卡数据，无法生成评估报告', 'error'); return; }
    var list = qcLast.list;
    var avgId = qcMeanVal(list, function (r) { return r.fields && r.fields.length ? r.fields[0] : null; });
    var avgBase = qcMeanVal(list, function (r) { return r.fields && r.fields.length >= 9 ? +qcMeanArr(r.fields.slice(0, 9)).toFixed(2) : null; });
    var avgTum = qcMeanVal(list, function (r) { return r.fields && r.fields.length >= 14 ? +qcMeanArr(r.fields.slice(9)).toFixed(2) : null; });
    var avgLate = qcMeanVal(list, function (r) { return r['迟报率']; });
    var avgDup = qcMeanVal(list, function (r) { return r['重复率']; });
    var avgMv = qcMeanVal(list, function (r) { return r['MV%']; });
    var avgDco = qcMeanVal(list, function (r) { return r['DCO%']; });
    var avgMi = qcMeanVal(list, function (r) { return r['M/I']; });
    var avgOuter = qcMeanVal(list, function (r) { return r.outer; });
    var avgWarn = qcMeanVal(list, function (r) { return r.warn; });
    var dims = [
      { name: '完整性', items: [
        { name: '关键身份字段缺失率（身份证号）', v: avgId, unit: '%', limitText: '≤2%', pass: qcPassDown(avgId, 2) },
        { name: '基本信息字段缺失率（9 项均值）', v: avgBase, unit: '%', limitText: '≤5%', pass: qcPassDown(avgBase, 5) },
        { name: '肿瘤信息字段缺失率（5 项均值）', v: avgTum, unit: '%', limitText: '≤10%', pass: qcPassDown(avgTum, 10) }
      ] },
      { name: '准确性', items: [
        { name: '逻辑校验警告卡占比', v: avgWarn, unit: '%', limitText: '≤3%', pass: qcPassDown(avgWarn, 3) }
      ] },
      { name: '及时性', items: [
        { name: '迟报率（确诊后 30 日内未上报占比）', v: avgLate, unit: '%', limitText: '≤5%', pass: qcPassDown(avgLate, 5) }
      ] },
      { name: '一致性', items: [
        { name: '疑似重复卡占比', v: avgDup, unit: '%', limitText: '≤3%', pass: qcPassDown(avgDup, 3) },
        { name: '户籍外卡占比', v: avgOuter, unit: '%', limitText: '≤5%', pass: qcPassDown(avgOuter, 5) }
      ] },
      { name: '规范性', items: [
        { name: 'MV%（形态学确诊比例）', v: avgMv, unit: '%', limitText: '≥66%', pass: qcPassMin(avgMv, 66) },
        { name: 'DCO%（仅死亡证明来源占比）', v: avgDco, unit: '%', limitText: '≤15%', pass: qcPassDown(avgDco, 15) },
        { name: 'M/I（死亡发病比）', v: avgMi, unit: '', limitText: '0.55~0.85', pass: qcPassRatio(avgMi, 0.55, 0.85) }
      ] }
    ];
    /* 维度层只汇总「达标项数 / 评估项数」，不再折算分数与等级 */
    dims.forEach(function (d) {
      d.total = d.items.length;
      d.passN = d.items.filter(function (it) { return it.pass === true; }).length;
      d.failN = d.items.filter(function (it) { return it.pass === false; }).length;
      d.unknownN = d.total - d.passN - d.failN;
    });
    var cardTotal = list.reduce(function (s, r) { return s + (r.total || 0); }, 0);
    /* 问题维度：优先取有未达标项的，其次取有缺数项的 */
    var weakest = dims.filter(function (d) { return d.failN > 0; })[0]
      || dims.filter(function (d) { return d.unknownN > 0; })[0] || dims[0];
    /* 结论与建议：只陈述实测与达标情况，不给分、不分级 */
    var conclusions = [];
    conclusions.push('本次评估覆盖 ' + state.region + ' ' + state.year + ' 年度' + (state.cardRange || '有效报卡') +
      '，共 ' + num(cardTotal) + ' 张报卡、' + list.length + ' 个评估对象。');
    if (weakest.failN > 0) {
      conclusions.push('五维度中「' + weakest.name + '」有 ' + weakest.failN + ' 项未达参考阈值（' +
        weakest.items.filter(function (it) { return it.pass === false; }).map(function (it) { return it.name; }).join('、') +
        '），建议针对该维度涉及字段与环节开展专项核查与补正，并对相关登记单位进行业务指导。');
      conclusions.push('重点跟踪身份证号等关键字段缺失与迟报情况，纳入下一周期考核；下期评估前完成整改并复核。');
    } else {
      conclusions.push('五维度评估项均达到参考阈值（' + weakest.name + '为达标项最少维度，' +
        weakest.passN + '/' + weakest.total + ' 项达标），数据质量整体可控。');
      conclusions.push('建议保持现有报送与审核节奏，按期开展常规质控抽查。');
    }
    /* 报告编号按年度递增：DQR-<年度>-<三位序号> */
    var seq = 0;
    qcReportsLoad().forEach(function (x) {
      if (x.year === String(state.year)) {
        var n = parseInt(String(x.id).split('-').pop(), 10);
        if (!isNaN(n) && n > seq) seq = n;
      }
    });
    var rep = {
      id: 'DQR-' + state.year + '-' + qcPad3(seq + 1),
      type: 'quality',
      typeLabel: '质量评估报告',
      title: state.region + ' ' + state.year + ' 年度报卡数据质量评估报告',
      year: String(state.year),
      scope: state.region,
      cardRange: state.cardRange || '有效报卡',
      dateType: state.dateType,
      group: state.group,
      createdAt: qcNow(),
      createdBy: '系统自动生成',
      conclusions: conclusions,
      objCount: list.length,
      cardTotal: cardTotal,
      totals: { cards: cardTotal, objs: list.length },
      dims: dims,
      rows: list.map(function (r) {
        return { label: r.label, total: r.total || 0, late: r['迟报率'], dup: r['重复率'], mv: r['MV%'], dco: r['DCO%'], mi: r['M/I'] };
      })
    };
    var all = qcReportsLoad();
    all.unshift(rep);
    qcReportsSave(all);
    /* 2026-11-30 简化：生成后不跳复杂详情页，留在报告列表并直接弹出文字版预览
       （形式对齐「死亡信息管理 ▸ 死亡信息列表 ▸ 生成报告」）。 */
    state.qcReportView = 'list';
    state.qcReportDetailId = '';
    state.qcPreviewId = rep.id;
    toast('数据质量评估报告已生成：' + rep.id);
    refresh();
  }

  /* 旧版报告（仅有 conclusion 字段）兼容：拆成逐条结论 */
  function qcReportConclusions(r) {
    if (!r) return [];
    if (Array.isArray(r.conclusions) && r.conclusions.length) return r.conclusions;
    var t = String(r.conclusion || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    var out = [];
    t.split(/(?<=[。；])/).forEach(function (s) { if (s.trim()) out.push(s.trim()); });
    return out.length ? out : [t];
  }

  /* 报告正文 HTML（2026-11-30 简化）：页面详情、预览弹窗、Word / PDF 导出共用同一份模板。
     形式对齐「死亡信息管理 ▸ 死亡信息列表 ▸ 生成报告」：
     标题 → 抬头 → 一、总体情况 → 二、各汇总对象登记质量指标 → 三、结论与建议 → 页脚。
     2026-12-01 按需求：删除「五维度评估结果」汇总表，评估项判定只用于生成结论文字。 */
  /* 漏报率报告正文（2026-12-01 新增）：与质量评估报告同库同详情/预览/导出，
     数据来自 analysis-missed-rate.js 落库时的 miss 字段。 */
  function qcMissReportBodyHtml(r) {
    var m = r.miss || {};
    var h2 = 'style="font-size:15px;margin:18px 0 8px;border-left:3px solid #165dff;padding-left:8px;color:#1f2937"';
    var noteStyle = 'style="font-size:11.5px;color:#94a3b8;margin-top:6px;line-height:1.6"';
    function tbl(head, rows) {
      return '<table style="width:100%;border-collapse:collapse;font-size:12.5px"><thead><tr>' +
        head.map(function (h, i) {
          return '<th style="border:1px solid #e5e7eb;padding:6px 8px;background:#f2f4f7;font-weight:600;text-align:' +
            (i === 0 ? 'left' : 'right') + '">' + htmlEsc(h) + '</th>';
        }).join('') + '</tr></thead><tbody>' +
        rows.map(function (row) {
          return '<tr>' + row.map(function (v, i) {
            return '<td style="border:1px solid #e5e7eb;padding:6px 8px;text-align:' + (i === 0 ? 'left' : 'right') + '">' +
              htmlEsc(String(v)) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table>';
    }
    var total = m.total || {};
    var fmtMi = function (v) { return v == null || isNaN(v) ? '—' : Number(v).toFixed(2); };
    var fmtPct = function (v) { return v == null || isNaN(v) ? '—' : (Number(v) * 100).toFixed(1) + '%'; };
    /* 漏报率估算口径与 analysis-missed-rate.js 一致：max(0, (0.70 − 实际 M/I) ÷ 0.70) */
    var missRate = function (mi) { return mi == null || isNaN(mi) ? null : Math.max(0, (0.70 - Number(mi)) / 0.70); };
    var siteRows = (m.sites || []).map(function (x) {
      return [x.name, Math.round(x.cases), Math.round(x.deaths), fmtMi(x.mi), fmtPct(missRate(x.mi))];
    });
    siteRows.push(['合计', Math.round(total.cases || 0), Math.round(total.deaths || 0),
      fmtMi(total.mi), fmtPct(missRate(total.mi))]);
    var conclusions = qcReportConclusions(r);
    return '<div class="dqr-doc-body">' +
      '<h1 style="text-align:center;font-size:20px;margin:0 0 10px;color:#111827">' + htmlEsc(r.title) + '</h1>' +
      '<div style="text-align:center;font-size:12px;color:#667085;line-height:1.9;margin-bottom:16px">' +
      '报告编号：' + htmlEsc(r.id) + '　｜　报告类型：漏报率报告　｜　生成时间：' + htmlEsc(r.createdAt) + '</div>' +
      '<h2 ' + h2 + '>一、总体情况</h2>' +
      tbl(['指标', '数值', '说明'], [
        ['统计年度', r.year + ' 年', '与漏报率分析口径一致'],
        ['地区范围', m.regionName || r.scope || '—', '按地区汇总'],
        ['已报例数', Math.round(total.cases || 0), '肿瘤发病已报告卡'],
        ['肿瘤死亡例数', Math.round(total.deaths || 0), '同期肿瘤死亡'],
        ['M/I', fmtMi(total.mi), '死亡发病比，参考值 0.70'],
        ['漏报率估算', fmtPct(missRate(total.mi)), 'M/I 低于参考值即提示漏报']
      ]) +
      '<h2 ' + h2 + '>二、按地区漏报率</h2>' + tbl(['地区', '已报例数', '死亡例数', 'M/I', '漏报率估算'], siteRows) +
      '<div ' + noteStyle + '>注：漏报率估算 = max(0, (参考 M/I − 实际 M/I) ÷ 参考 M/I)，仅作线索提示，需结合随访核实。</div>' +
      '<h2 ' + h2 + '>三、结论</h2>' +
      (conclusions.length ? '<ol style="font-size:13px;line-height:1.9;padding-left:22px;margin:0">' +
        conclusions.map(function (t) { return '<li>' + htmlEsc(t) + '</li>'; }).join('') + '</ol>'
        : '<div style="font-size:13px;color:#94a3b8">暂无结论</div>') +
      '<div style="margin-top:22px;padding-top:10px;border-top:1px dashed #e5e7eb;font-size:11.5px;color:#94a3b8;line-height:1.7">' +
      '本报告由「数据中心 ▸ 报卡质量监测 ▸ 生成报告 ▸ 生成漏报率报告」自动生成，数据口径与漏报率分析一致。' +
      '</div></div>';
  }

  function qcReportBodyHtml(r) {
    if (!r) return '';
    /* 2026-12-01：漏报率报告与质量评估报告同库，正文按类型分流 */
    if (r.type === 'miss') return qcMissReportBodyHtml(r);
    var h2 = 'style="font-size:15px;margin:18px 0 8px;border-left:3px solid #165dff;padding-left:8px;color:#1f2937"';
    var noteStyle = 'style="font-size:11.5px;color:#94a3b8;margin-top:6px;line-height:1.6"';
    /* 表格统一：fixed 布局 + 显式列宽，文本列左对齐、数值列右对齐、序号/等级居中 */
    function table(head, rows, emptyText, opts) {
      opts = opts || {};
      var aligns = opts.aligns || [];
      var widths = opts.widths || [];
      function cellStyle(i, isHead) {
        var a = aligns[i] || (i === 0 ? 'left' : 'right');
        return 'style="border:1px solid #e5e7eb;padding:6px 8px;font-size:12.5px;text-align:' + a + ';' +
          (isHead ? 'background:#f2f4f7;font-weight:600;' : '') + '"';
      }
      var hr = '<tr>' + head.map(function (h, i) {
        return '<th ' + cellStyle(i, true) + '>' + htmlEsc(h) + '</th>';
      }).join('') + '</tr>';
      var tbody = rows.map(function (row) {
        return '<tr>' + row.map(function (v, i) {
          return '<td ' + cellStyle(i, false) + '>' + htmlEsc(v) + '</td>';
        }).join('') + '</tr>';
      }).join('');
      if (!rows.length && emptyText) {
        tbody = '<tr><td colspan="' + head.length + '" style="border:1px solid #e5e7eb;padding:8px;font-size:12.5px;text-align:center;color:#98a3b8">' +
          htmlEsc(emptyText) + '</td></tr>';
      }
      var colg = '<colgroup>' + widths.map(function (w) { return '<col style="width:' + w + '">'; }).join('') + '</colgroup>';
      return '<table style="width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed;word-break:break-word">' + colg +
        '<thead>' + hr + '</thead><tbody>' + tbody + '</tbody></table>';
    }

    /* —— 一、总体情况 —— */
    var overview = table(['指标', '数值', '口径说明'], [
      ['纳入评估报卡', num(r.cardTotal || 0) + ' 张', (r.cardRange || '有效报卡') + '口径，与「报卡质量监测」当前筛选一致'],
      ['评估对象', (r.objCount || 0) + ' 个', '按' + qcGroupLabel(r.group) + '维度汇总']
    ], '暂无数据', { aligns: ['left', 'right', 'left'], widths: ['16%', '16%', '68%'] });

    /* —— 二、各汇总对象登记质量指标 —— */
    var objRows = (r.rows || []).map(function (row, i) {
      return [String(i + 1), row.label, num(row.total || 0),
        qcNum2(row.late, '%'), qcNum2(row.dup, '%'), qcNum2(row.mv, '%'),
        qcNum2(row.dco, '%'), qcNum2(row.mi, '')];
    });
    var objects = table(['序号', '汇总对象', '卡片总数', '迟报率', '重复率', 'MV%', 'DCO%', 'M/I'], objRows, '当前条件下没有汇总对象数据',
      { aligns: ['center', 'left', 'right', 'right', 'right', 'right', 'right', 'right'], widths: ['8%', '20%', '12%', '12%', '12%', '12%', '12%', '12%'] });

    /* —— 三、结论与建议 —— */
    var conclusions = qcReportConclusions(r);
    var conclusionHtml = conclusions.length
      ? '<ol style="font-size:13px;line-height:1.9;padding-left:22px;margin:0">' +
        conclusions.map(function (t) { return '<li>' + htmlEsc(t) + '</li>'; }).join('') + '</ol>'
      : '<div style="font-size:13px;color:#94a3b8">暂无结论</div>';

    return '<div class="dqr-doc-body">' +
      '<h1 style="text-align:center;font-size:20px;margin:0 0 10px;color:#111827">' + htmlEsc(r.title) + '</h1>' +
      '<div style="text-align:center;font-size:12px;color:#667085;line-height:1.9;margin-bottom:16px">' +
      '报告编号：' + htmlEsc(r.id) + '　｜　生成时间：' + htmlEsc(r.createdAt) +
      '　｜　生成方式：' + htmlEsc(r.createdBy || '系统自动生成') + '</div>' +
      '<div style="font-size:12.5px;color:#334155;margin-bottom:14px;line-height:1.8">' +
      '评估范围：' + htmlEsc(r.scope || '—') + '　统计年度：' + htmlEsc(r.year || '—') + ' 年　报卡范围：' + htmlEsc(r.cardRange || '—') +
      '　日期类型：' + htmlEsc(r.dateType || '上报日期') + '　汇总维度：' + htmlEsc(qcGroupLabel(r.group)) + '</div>' +
      '<h2 ' + h2 + '>一、总体情况</h2>' + overview +
      '<h2 ' + h2 + '>二、各汇总对象登记质量指标</h2>' + objects +
      '<div ' + noteStyle + '>注：指标为各汇总对象当期均值，数值「—」表示该口径下未采集。</div>' +
      '<h2 ' + h2 + '>三、结论与建议</h2>' + conclusionHtml +
      '<div style="margin-top:22px;padding-top:10px;border-top:1px dashed #e5e7eb;font-size:11.5px;color:#94a3b8;line-height:1.7">' +
      '本报告由「数据中心 ▸ 报卡质量监测 ▸ 生成数据质量评估报告」基于当期报卡监测数据自动生成，口径与监测表格一致。' +
      '</div></div>';
  }

  /* ③ 报告查询：历史评估报告列表（年度 + 关键词检索） */
  function renderQcReportList() {
    var kw = (state.qcReportKeyword || '').trim();
    var ySel = state.qcReportYear || '全部';
    var reports = qcReportsLoad().filter(function (r) {
      if (ySel !== '全部' && String(r.year) !== ySel) return false;
      if (kw && (String(r.id) + ' ' + r.title + ' ' + r.scope).indexOf(kw) < 0) return false;
      return true;
    });
    var rows = reports.map(function (r, i) {
      return '<tr><td class="idx">' + (i + 1) + '</td>' +
        '<td class="sticky">' + htmlEsc(r.id) + '</td>' +
        '<td>' + htmlEsc(r.title) + '</td>' +
        '<td>' + htmlEsc(r.scope) + '</td>' +
        '<td class="num">' + htmlEsc(r.year) + '年</td>' +
        '<td>' + htmlEsc(r.typeLabel || (r.type === 'miss' ? '漏报率报告' : '质量评估报告')) + '</td>' +
        '<td>' + htmlEsc(r.createdAt) + '</td>' +
        '<td><div style="display:flex;gap:4px;align-items:center">' +
          '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportOpen(\'' + esc(r.id) + '\')">查看</button>' +
          /* 导出 Word/PDF 合并为一个下拉入口（2026-12-01 按需求） */
          '<span class="dqr-exp" style="position:relative;display:inline-block">' +
            '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportExportMenu(\'' + esc(r.id) + '\',this)">导出 ▾</button>' +
            '<span class="dqr-exp-menu" data-dqr-exp="' + esc(r.id) + '" style="display:none;position:absolute;top:26px;left:0;z-index:30;background:#fff;border:1px solid #e2e8f0;border-radius:6px;box-shadow:0 8px 20px rgba(15,23,42,.16);padding:4px;min-width:110px">' +
              '<button class="btn btn-ghost btn-sm" style="display:block;width:100%;text-align:left" onclick="DA.qcReportExport(\'' + esc(r.id) + '\',\'word\');DA.qcReportExportMenu(\'' + esc(r.id) + '\',null,true)">导出 Word</button>' +
              '<button class="btn btn-ghost btn-sm" style="display:block;width:100%;text-align:left" onclick="DA.qcReportExport(\'' + esc(r.id) + '\',\'pdf\');DA.qcReportExportMenu(\'' + esc(r.id) + '\',null,true)">导出 PDF</button>' +
            '</span>' +
          '</span>' +
          '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportDel(\'' + esc(r.id) + '\')">删除</button>' +
        '</div></td></tr>';
    }).join('');
    var filter = '<div class="da-filter">' +
      selectField('统计年度', 'qcReportYear', ['全部', '2026', '2025', '2024', '2023']) +
      '<div class="form-group wide"><label>关键词</label><input id="dqr-kw" type="text" value="' + htmlEsc(state.qcReportKeyword || '') + '" placeholder="报告编号 / 评估范围" onkeydown="if(event&&event.key===\'Enter\')DA.qcReportSearch()" /></div>' +
      '<div class="form-group wide"><label>&nbsp;</label><div style="display:flex;gap:6px">' +
        '<button class="btn btn-primary btn-sm" onclick="DA.qcReportSearch()">查询</button>' +
        '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportReset()">重置</button>' +
      '</div></div></div>';
    var table = '<div class="da-table-wrap"><table class="data-table"><thead><tr>' +
      '<th class="idx">序号</th><th>报告编号</th><th>报告标题</th><th>评估范围</th><th class="num">统计年度</th>' +
      '<th>类型</th><th>生成时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    return filter + (reports.length ? table : emptyResult('暂无符合条件的评估报告。可返回报卡质量监测页，点击「生成数据质量评估报告」。'));
  }

  /* 报告详情（页面展示口径，导出用 qcReportDocHtml）：2026-11-30 简化为死亡信息列表的报告形式，
     正文只保留标题 + 抬头 + 三张表 + 结论，不再逐维度铺评估项明细。 */
  function renderQcReportDetail() {
    var r = qcReportOf(state.qcReportDetailId);
    if (!r) return emptyResult('报告不存在或已删除');
    var btns = '<div class="da-actions" style="margin-top:14px">' +
      '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportBackList()">返回报告列表</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.qcReportExport(\'' + esc(r.id) + '\',\'pdf\')">导出 PDF</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.qcReportExport(\'' + esc(r.id) + '\',\'word\')">导出 Word</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="DA.qcReportDel(\'' + esc(r.id) + '\')">删除报告</button></div>';
    return '<div class="dqr-paper" style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:18px 22px">' +
      qcReportBodyHtml(r) + '</div>' + btns;
  }

  /* ② 导出：Word = application/msword 的 .doc；PDF = 打开打印窗口由浏览器「另存为 PDF」。
     与「死亡信息管理 ▸ 死亡信息列表 ▸ 生成报告」的导出口径一致，正文与页面共用 qcReportBodyHtml。 */
  function qcReportDocHtml(r) {
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + htmlEsc(r.title) + '</title>' +
      '<style>' +
      'body{font-family:"Microsoft YaHei",sans-serif;margin:24px;color:#1f2937;line-height:1.7}' +
      'h1{font-size:20px}h2{font-size:15px}' +
      'table{width:100%;border-collapse:collapse;font-size:12.5px}' +
      'td,th{border:1px solid #d1d5db;padding:6px 8px}th{background:#f2f4f7}' +
      '@media print{@page{size:A4;margin:14mm}.print-tip{display:none}}' +
      '.print-tip{background:#eef4fd;border:1px solid #bcd2f0;color:#2f5fa6;padding:8px 12px;font-size:12.5px;margin-top:16px}' +
      '</style></head><body>' + qcReportBodyHtml(r) +
      '<div class="print-tip">打印提示：按 Ctrl+P → 目标打印机选择「另存为 PDF」即可保存（本提示不会打印）。</div>' +
      '</body></html>';
  }

  function qcReportExport(id, fmt) {
    var r = qcReportOf(id);
    if (!r) { toast('报告不存在或已删除', 'error'); return; }
    var base = r.id + '_' + r.year + '年度' + (r.type === 'miss' ? '漏报率分析报告' : '数据质量评估报告');
    var html = qcReportDocHtml(r);
    if (fmt === 'word') {
      if (qcDownloadFile(base + '.doc', html, 'application/msword')) toast('已导出 Word 文档：' + base + '.doc');
      else toast('导出失败，请重试', 'error');
      return;
    }
    var w = window.open('', '_blank');
    if (!w) { toast('浏览器拦截了弹窗，请允许后重试', 'error'); return; }
    w.document.write(html);
    w.document.close();
    setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
  }

  function pctOf(n, d) {
    if (!d) return NaN;
    return n / d * 100;
  }
  function qcPassBadge(ok, warn) {
    if (ok) return '<span class="badge badge-success">达标</span>';
    if (warn) return '<span class="badge badge-warning">关注</span>';
    return '<span class="badge badge-danger">未达标</span>';
  }
  function qcTone(ok, warn) {
    return ok ? 'da-tone-ok' : warn ? 'da-tone-warn' : 'da-tone-bad';
  }
  function fmtPct(v, digits) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toFixed(digits == null ? 2 : digits) + '%';
  }
  function fmtMi(v) {
    if (v == null || isNaN(v) || !isFinite(v)) return '—';
    return Number(v).toFixed(2);
  }
  function qcMetricCard(c) {
    var show = c.unit === '' ? fmtMi(c.value) : (c.unit === '天' ? Number(c.value).toFixed(1) + '天' : fmtPct(c.value));
    var bar = c.unit === '' ? Math.min(100, c.value * 100) : c.unit === '天' ? Math.min(100, c.value) : Math.min(100, c.value);
    return '<div class="da-gauge"><div class="da-gauge-label">' + c.label + '</div>' +
      '<div class="da-gauge-val ' + qcTone(c.ok, c.warn) + '">' + show + '</div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-top:2px">阈值 ' + c.tip + ' · ' + (c.ok ? '达标' : c.warn ? '关注' : '未达标') + '</div>' +
      '<div class="da-gauge-bar"><div class="da-gauge-fill" style="width:' + bar + '%;background:' + (c.ok ? '#2e7d32' : c.warn ? '#f4b400' : '#dc3545') + '"></div></div></div>';
  }


  function crossMatrix() {
    var presets = {
      sex_age: {
        title: '性别 × 年龄（5岁组）',
        rows: ['男', '女'],
        cols: AGE_LABELS.map(function (a) { return a.replace('岁', '').replace('及以上', '+'); }),
        matrix: [
          [2, 3, 5, 8, 12, 18, 28, 40, 55, 70, 90, 110, 130, 145, 150, 120, 70, 35],
          [1, 2, 4, 7, 14, 22, 35, 48, 62, 78, 95, 105, 118, 130, 125, 100, 58, 28]
        ]
      },
      site_sex: {
        title: '部位 × 性别',
        rows: ['C50 乳腺', 'C34 肺', 'C16 胃', 'C18 结肠'],
        cols: ['男', '女'],
        matrix: [[124, 238], [398, 286], [221, 175], [166, 127]]
      },
      region_month: {
        title: '区划 × 月份',
        rows: state.region === '江西省' ? ['南昌', '赣州', '九江'] : [state.region.replace('市', '')],
        cols: ['1月', '2月', '3月', '4月', '5月', '6月'],
        matrix: state.region === '江西省'
          ? [[120, 98, 140, 132, 150, 160], [88, 76, 102, 96, 110, 118], [64, 58, 72, 70, 80, 86]]
          : [[90, 78, 110, 104, 120, 128]]
      }
    };

    var row = state.crossRow, col = state.crossCol;
    var key = row === '性别' && col.indexOf('年龄') === 0 ? 'sex_age'
      : row === 'ICD' && col === '性别' ? 'site_sex'
        : row.indexOf('行政区划') === 0 && col.indexOf('月') >= 0 ? 'region_month'
          : state.crossTpl;

    if (row === col) return null;

    var data = presets[key] || presets.site_sex;
    // custom pairing fallback
    if (!presets[key]) {
      var rows = row === '性别' ? ['男', '女'] : row === '行政区划' ? ['南昌', '赣州', '九江'] : row.indexOf('年龄') === 0 ? AGE_LABELS : ['C50 乳腺', 'C34 肺', 'C16 胃', 'C18 结肠'];
      var cols = col === '性别' ? ['男', '女'] : col === '行政区划' ? ['南昌', '赣州', '九江'] : col.indexOf('年龄') === 0 ? AGE_LABELS : ['1月', '2月', '3月', '4月', '5月', '6月'];
      var matrix = rows.map(function (_, ri) {
        return cols.map(function (_, ci) { return 40 + ri * 17 + ci * 11; });
      });
      data = { title: row + ' × ' + col, rows: rows, cols: cols, matrix: matrix };
    }

    var f = factor() * (state.crossRange === '全部报卡' ? 1.08 : 1);
    return {
      title: data.title,
      rows: data.rows,
      cols: data.cols,
      matrix: data.matrix.map(function (rowVals) {
        return rowVals.map(function (v) { return Math.max(0, Math.round(v * f)); });
      })
    };
  }

  function renderCross() {
    var templates = [
      { id: 'sex_age', label: '性别×年龄', row: '性别', col: '年龄组' },
      { id: 'site_sex', label: '部位×性别', row: 'ICD', col: '性别' },
      { id: 'region_month', label: '区划×月份', row: '行政区划', col: '月份' }
    ];
    var data = crossMatrix();
    var filter = '<div class="da-filter">' +
      selectField('日期口径', 'crossDateType', ['上报日期', '确诊日期', '死亡日期']) +
      '<div class="form-group"><label>开始日期</label><input type="date" value="' + state.crossDateStart + '" onchange="DA.set(\'crossDateStart\',this.value)"></div>' +
      '<div class="form-group"><label>结束日期</label><input type="date" value="' + state.crossDateEnd + '" onchange="DA.set(\'crossDateEnd\',this.value)"></div>' +
      selectField('报卡范围', 'crossRange', ['有效报卡', '全部报卡']) +
      selectField('ICD 分组', 'crossIcd', ['ICD-10（明细类）', 'ICD-10（综合类）'], 'wide') +
      selectField('纵向项目', 'crossRow', ['ICD', '年龄组', '行政区划', '性别', '月份']) +
      selectField('横向项目', 'crossCol', ['性别', '年龄组', '行政区划', '月份', 'ICD']) +
      selectField('行政区划', 'region', ['江西省', '南昌市', '赣州市', '九江市']) +
      selectField('年份', 'year', ['2025', '2024', '2023']) +
      '<div class="da-actions"><button class="btn btn-ghost btn-sm" onclick="DA.resetCross()">重置</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DA.runCross()">查询</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.export()">导出</button></div></div>';

    if (!data) {
      return pageShell(PAGES['analysis-cross'], filter +
        '<div class="da-tpl">' + templates.map(function (t) {
          return '<button type="button" class="' + (state.crossTpl === t.id ? 'active' : '') + '" onclick="DA.applyTpl(\'' + t.id + '\')">' + t.label + '</button>';
        }).join('') + '</div>' +
        emptyResult('横向与纵向项目不能相同，请调整后重新查询'));
    }

    var rows = data.rows.map(function (r, i) {
      var total = data.matrix[i].reduce(function (a, b) { return a + b; }, 0);
      var hl = state.highlight === r ? ' class="row-hl row-click"' : ' class="row-click"';
      return '<tr' + hl + ' onclick="DA.highlight(\'' + esc(r) + '\')"><td class="sticky">' + r + '</td>' +
        data.matrix[i].map(function (v) { return '<td class="num">' + v + '</td>'; }).join('') + '<td class="num">' + total + '</td></tr>';
    }).join('');
    var colTotals = data.cols.map(function (_, ci) {
      return data.matrix.reduce(function (s, row) { return s + row[ci]; }, 0);
    });
    var grand = colTotals.reduce(function (a, b) { return a + b; }, 0);
    var rowBars = data.rows.map(function (r, i) {
      return { name: r, value: data.matrix[i].reduce(function (a, b) { return a + b; }, 0) };
    });

    return pageShell(PAGES['analysis-cross'], filter +
      '<div class="da-tpl">' + templates.map(function (t) {
        return '<button type="button" class="' + (state.crossTpl === t.id ? 'active' : '') + '" onclick="DA.applyTpl(\'' + t.id + '\')">' + t.label + '</button>';
      }).join('') + '</div>' +
      '<div class="da-viz">' +
      heat(data.title + ' · 热力图', data.rows, data.cols, data.matrix) +
      hBar('行合计对比', rowBars) +
      '</div>' +
      '<div class="da-meta"><span>纵/横不可为空且不可相同</span><span>合计 ' + num(grand) + '</span></div>' +
      '<div class="da-table-wrap"><table class="data-table" style="min-width:620px"><thead><tr><th class="sticky">行 \\ 列</th>' +
      data.cols.map(function (c) { return '<th class="num">' + c + '</th>'; }).join('') +
      '<th class="num">行合计</th></tr></thead><tbody>' + rows +
      '<tr class="total"><td class="sticky">列合计</td>' + colTotals.map(function (v) { return '<td class="num">' + v + '</td>'; }).join('') +
      '<td class="num">' + grand + '</td></tr></tbody></table></div>');
  }

  function filteredFiles() {
    var kw = (state.fileKeyword || '').trim().toLowerCase();
    return reportFiles.filter(function (r) {
      if (kw && r.fileName.toLowerCase().indexOf(kw) < 0 && r.org.toLowerCase().indexOf(kw) < 0) return false;
      var day = r.uploadTime.slice(0, 10);
      if (state.fileDateStart && day < state.fileDateStart) return false;
      if (state.fileDateEnd && day > state.fileDateEnd) return false;
      return true;
    });
  }

  function modals() {
    var html = '';
    if (state.previewId) {
      var file = reportFiles.find(function (r) { return r.id === state.previewId; });
      if (file) {
        html += '<div class="da-modal" onclick="DA.closeModal(event)">' +
          '<div class="da-modal-box" onclick="event.stopPropagation()">' +
          '<div class="da-modal-head"><h4>预览 · ' + htmlEsc(file.fileName) + '</h4><button class="btn btn-ghost btn-xs" onclick="DA.closePreview()">关闭</button></div>' +
          '<div class="da-modal-body"><div class="da-preview-sheet"><h5>' + htmlEsc(file.fileName) + '</h5>' +
          '<p>隶属机构：' + htmlEsc(file.org) + '</p><p>页数：' + file.pages + '</p><p>上传时间：' + htmlEsc(file.uploadTime) + '</p>' +
          '<p>备注：' + htmlEsc(file.remark || '-') + '</p>' +
          '<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0">' +
          '<p style="color:#64748b;line-height:1.7">（原型预览）此处展示 PDF 首页缩略内容。正式环境将嵌入 PDF 阅读器并记录查看审计。</p></div></div>' +
          '<div class="da-modal-actions"><button class="btn btn-outline btn-sm" onclick="DA.downloadFile(' + file.id + ')">下载</button>' +
          '<button class="btn btn-primary btn-sm" onclick="DA.closePreview()">完成</button></div></div></div>';
      }
    }
    if (state.abnormalSite) {
      var abS = scaleSites().filter(function (x) { return x.name === state.abnormalSite; })[0];
      var abJ = abS ? judgeOf(abS, siteSliceAges(abS, selectedAgeIndices())) : null;
      if (abJ) {
        var abLinked = miTicketOf(state.abnormalSite);
        var abMetric = abJ.kind === 'rate'
          ? '<div><div class="da-abn-k">本口径' + htmlEsc(abJ.metricLabel) + '</div><div class="da-abn-v"><span class="da-mi-bad">' + fmtRate(abJ.current, 1) + ' /10万</span>（三年基线 ' + fmtRate(abJ.baseline, 1) + ' /10万）</div></div>' +
            '<div><div class="da-abn-k">阈值口径</div><div class="da-abn-v">偏离近三年基线 ±' + abJ.tol + '%</div></div>'
          : '<div><div class="da-abn-k">本口径 M/I</div><div class="da-abn-v"><span class="da-mi-bad">' + fmtRate(abJ.mi, 2) + '</span>（死亡 ' + num(abJ.death) + ' / 发病 ' + num(abJ.inc) + '）</div></div>' +
            '<div><div class="da-abn-k">参考区间</div><div class="da-abn-v">' + fmtRate(abJ.ref.low, 2) + ' ~ ' + fmtRate(abJ.ref.high, 2) + '（容差 ' + (abJ.tol * 100) + '%）</div></div>';
        html += '<div class="da-modal" onclick="DA.closeModal(event)">' +
          '<div class="da-modal-box" onclick="event.stopPropagation()">' +
          '<div class="da-modal-head"><h4>' + (abJ.kind === 'rate' ? htmlEsc(abJ.metricLabel) + '异常' : 'M/I 异常') + ' · ' + htmlEsc(state.abnormalSite) + '</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeAbnormal()">关闭</button></div>' +
          '<div class="da-modal-body"><div class="da-abn-grid">' +
          '<div><div class="da-abn-k">触发规则</div><div class="da-abn-v">' + htmlEsc(abJ.ruleId + ' · ' + abJ.ruleName) + '</div></div>' +
          '<div><div class="da-abn-k">预警级别</div><div class="da-abn-v">' + htmlEsc(abJ.severityLabel) + '</div></div>' +
          abMetric +
          '<div><div class="da-abn-k">偏差</div><div class="da-abn-v">' + (abJ.dev ? htmlEsc(abJ.dev.dir) + ' ' + (abJ.kind === 'rate' ? fmtRate(abJ.dev.abs, 1) + '/10万' : fmtRate(abJ.dev.abs, 2)) + '（' + fmtRate(abJ.dev.pct, 1) + '%）' : '—') + '</div></div>' +
          '<div><div class="da-abn-k">方向提示</div><div class="da-abn-v">' + htmlEsc(abJ.hint) + '</div></div>' +
          '<div><div class="da-abn-k">统计口径</div><div class="da-abn-v">' + htmlEsc(state.region + ' · ' + statsPeriod() + '年 · ' + ageFilterLabel()) + '</div></div>' +
          '<div><div class="da-abn-k">判定依据</div><div class="da-abn-v" style="font-weight:400;font-size:12px;line-height:1.6">' + htmlEsc(abJ.basis) + '</div></div>' +
          '</div></div>' +
          '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeAbnormal()">关闭</button>' +
          '<button class="btn btn-primary btn-sm" onclick="DA.miTicket(\'' + esc(state.abnormalSite) + '\')">' + (abLinked ? '查看工单' : '生成工单') + '</button></div></div></div>';
      }
    }
    if (state.uploadOpen) {
      html += '<div class="da-modal" onclick="DA.closeModal(event)">' +
        '<div class="da-modal-box" onclick="event.stopPropagation()">' +
        '<div class="da-modal-head"><h4>上传 PDF 报表</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeUpload()">关闭</button></div>' +
        '<div class="da-modal-body">' +
        '<div class="da-upload-drop" onclick="document.getElementById(\'daFileInput\').click()">点击选择 PDF 文件（仅 .pdf）' +
        '<input id="daFileInput" type="file" accept=".pdf,application/pdf" style="display:none" onchange="DA.pickFile(this)"></div>' +
        '<div class="da-grid" style="margin-top:14px">' +
        '<div class="form-group"><label>隶属机构</label><select id="daUploadOrg"><option>江西省肿瘤登记中心</option><option>南昌市肿瘤登记中心</option><option>赣州市肿瘤登记中心</option><option>九江市肿瘤登记中心</option></select></div>' +
        '<div class="form-group"><label>备注</label><input id="daUploadRemark" placeholder="可选"></div></div>' +
        '<div id="daUploadName" style="margin-top:10px;font-size:13px;color:#64748b">尚未选择文件</div></div>' +
        '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeUpload()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DA.confirmUpload()">确认上传</button></div></div></div>';
    }
    /* 数据质量评估报告预览（2026-11-30）：生成后直接弹出文字版报告，形式对齐死亡信息列表的报告 */
    if (state.qcPreviewId) {
      var qr = qcReportOf(state.qcPreviewId);
      if (qr) {
        html += '<div class="da-modal" onclick="DA.closeQcPreview(event)">' +
          '<div class="da-modal-box" style="width:min(900px,100%)" onclick="event.stopPropagation()">' +
          '<div class="da-modal-head"><h4>报告预览 · ' + htmlEsc(qr.id) + '</h4>' +
          '<button class="btn btn-ghost btn-xs" onclick="DA.closeQcPreview()">关闭</button></div>' +
          '<div class="da-modal-body" style="padding:14px 18px">' + qcReportBodyHtml(qr) + '</div>' +
          '<div class="da-modal-actions">' +
          '<button class="btn btn-outline btn-sm" onclick="DA.qcReportExport(\'' + esc(qr.id) + '\',\'pdf\')">导出 PDF</button>' +
          '<button class="btn btn-primary btn-sm" onclick="DA.qcReportExport(\'' + esc(qr.id) + '\',\'word\')">导出 Word</button>' +
          '<button class="btn btn-ghost btn-sm" onclick="DA.closeQcPreview()">关闭</button></div></div></div>';
      }
    }
    /* A~E 新增弹窗（最小可用，复用 da-modal 样式） */
    if (state.modal === 'saveTpl') {
      html += '<div class="da-modal" onclick="DA.closeModal(event)"><div class="da-modal-box" onclick="event.stopPropagation()">' +
        '<div class="da-modal-head"><h4>存为查询模板（A1）</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeModal()">关闭</button></div>' +
        '<div class="da-modal-body"><div class="da-grid">' +
        '<div class="form-group"><label>模板名称 *</label><input id="tplName" placeholder="如：肺癌年度统计"></div>' +
        '<div class="form-group"><label>用途</label><input id="tplPurpose" placeholder="如：月度上报"></div>' +
        '<div class="form-group"><label>缓存策略（分钟，A4）</label><input id="tplCache" type="number" value="30" min="0"></div>' +
        '<div class="form-group"><label>默认排序（A3）</label><select id="tplSort"><option value="inc-desc">发病数 倒序</option><option value="inc-asc">发病数 正序</option><option value="death-desc">死亡数 倒序</option><option value="name-asc">部位名 正序</option></select></div></div>' +
        '<div class="da-meta"><span>将固化当前筛选条件（A2 癌种/年龄/地区）与排序（A3）</span><span>条件：' + htmlEsc(condSummary()) + '</span></div></div>' +
        '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeModal()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DA.modalSaveTpl()">保存模板</button></div></div></div>';
    }
    if (state.modal === 'saveSnap') {
      html += '<div class="da-modal" onclick="DA.closeModal(event)"><div class="da-modal-box" onclick="event.stopPropagation()">' +
        '<div class="da-modal-head"><h4>存为统计快照（B1）</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeModal()">关闭</button></div>' +
        '<div class="da-modal-body"><div class="form-group"><label>快照名称</label><input id="snapName" placeholder="可选，默认自动命名"></div>' +
        '<div class="da-meta"><span>B2 多维聚合：取当前部位聚合结果</span><span>B3 自动计算95%置信区间</span><span>B4 自动Z-score标准化</span></div></div>' +
        '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeModal()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DA.modalSaveSnap()">保存快照</button></div></div></div>';
    }
    if (state.modal === 'saveChart') {
      html += '<div class="da-modal" onclick="DA.closeModal(event)"><div class="da-modal-box" onclick="event.stopPropagation()">' +
        '<div class="da-modal-head"><h4>保存图表配置（C6）</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeModal()">关闭</button></div>' +
        '<div class="da-modal-body"><div class="da-grid">' +
        '<div class="form-group"><label>配置名称</label><input id="chartName" placeholder="可选"></div>' +
        '<div class="form-group"><label>图表类型（C1）</label><select id="chartType"><option>柱状图</option><option>折线图</option><option>热力图</option></select></div>' +
        '<div class="form-group"><label>主色（C2）</label><input id="chartColor" type="color" value="#3b82f6"></div></div>' +
        '<div class="da-meta"><span>标签/坐标轴沿用当前结果（C2 原型级）</span></div></div>' +
        '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeModal()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DA.modalSaveChart()">保存配置</button></div></div></div>';
    }
    if (state.modal === 'exportTask') {
      html += '<div class="da-modal" onclick="DA.closeModal(event)"><div class="da-modal-box" onclick="event.stopPropagation()">' +
        '<div class="da-modal-head"><h4>创建导出任务（D1）</h4><button class="btn btn-ghost btn-xs" onclick="DA.closeModal()">关闭</button></div>' +
        '<div class="da-modal-body"><div class="da-grid">' +
        '<div class="form-group"><label>导出格式（D2）</label><select id="taskFmt"><option>CSV</option><option>表格</option><option>PDF</option></select></div>' +
        '<div class="form-group"><label>导出路径（D3）</label><input id="taskPath" placeholder="如：/exports/，默认下载目录"></div></div>' +
        '<div class="da-meta"><span>D4 权限：仅创建人可见（' + htmlEsc(CURRENT_USER) + '）</span><span>D6 异步生成：提交后模拟生成中→完成</span><span>D7 安全审计：任务自动标记</span></div></div>' +
        '<div class="da-modal-actions"><button class="btn btn-ghost btn-sm" onclick="DA.closeModal()">取消</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DA.modalCreateTask()">创建任务</button></div></div></div>';
    }
    return html;
  }

  function renderFiles() {
    var list = filteredFiles();
    var allChecked = list.length > 0 && list.every(function (r) { return state.fileSelectedIds.indexOf(r.id) >= 0; });
    var rows = list.map(function (r, i) {
      var checked = state.fileSelectedIds.indexOf(r.id) >= 0;
      return '<tr><td class="idx"><input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="DA.toggleSelect(' + r.id + ',this.checked)"></td>' +
        '<td class="txt"><strong>' + htmlEsc(r.fileName) + '</strong></td><td class="txt">' + htmlEsc(r.org) + '</td><td class="num">' + r.pages +
        '</td><td class="code">' + htmlEsc(r.uploadTime) + '</td><td class="txt">' + htmlEsc(r.remark || '-') + '</td><td class="ops">' +
        '<button class="btn btn-ghost btn-xs" onclick="DA.previewFile(' + r.id + ')">预览</button> ' +
        '<button class="btn btn-outline btn-xs" onclick="DA.downloadFile(' + r.id + ')">下载</button> ' +
        '<button class="btn btn-danger btn-xs" onclick="DA.deleteFile(' + r.id + ')">删除</button></td></tr>';
    }).join('');
    var filter = '<div class="da-filter">' +
      '<div class="form-group"><label>开始日期</label><input type="date" value="' + state.fileDateStart + '" onchange="DA.set(\'fileDateStart\',this.value)"></div>' +
      '<div class="form-group"><label>结束日期</label><input type="date" value="' + state.fileDateEnd + '" onchange="DA.set(\'fileDateEnd\',this.value)"></div>' +
      '<div class="form-group search-group"><label>检索</label><div style="display:flex;align-items:center;gap:6px"><input value="' + htmlEsc(state.fileKeyword) + '" placeholder="文件名 / 机构" oninput="DA.set(\'fileKeyword\',this.value,true)"><button type="button" class="btn btn-primary btn-sm" style="height:32px;flex:0 0 auto" onclick="DA.queryFiles()">查询</button><button type="button" class="btn btn-ghost btn-sm" style="height:32px;flex:0 0 auto" onclick="DA.resetFiles()">重置</button></div></div>' +
      '<div class="da-actions">' +
      (state.fileSelectedIds.length ? '<button class="btn btn-danger btn-sm" onclick="DA.batchDeleteSelected()">批量删除(' + state.fileSelectedIds.length + ')</button>' : '') +
      '<button class="btn btn-outline btn-sm" onclick="DA.openUpload()">上传 PDF</button></div></div>';

    return pageShell(PAGES['report-files'], filter +
      (list.length
        ? '<div class="da-table-wrap"><table class="data-table da-files-table"><thead><tr><th class="idx"><input type="checkbox" ' + (allChecked ? 'checked' : '') + ' onchange="DA.toggleSelectAll(this.checked)"></th><th class="txt">文件名称</th><th class="txt">隶属机构</th><th class="num">页数</th><th class="code">上传时间</th><th class="txt">备注</th><th class="ops">操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : emptyResult('未找到匹配报表')));
  }

  function render(id) {
    injectStyles();
    /* 「数据中心 ▸ 综合部位数据分析」独立菜单项（2026-10-27）：直接复用 app.html 里既有的
       renderSiteAnalysis() 原型页，只是给它接一个能点到的入口，不改动它任何行为。
       注意：不能走 refresh()，DA 的 state.page 不认识这个 id，会落到报卡工作量。 */
    if (id === 'analysis-site') {
      if (typeof window.renderSiteAnalysis === 'function') return window.renderSiteAnalysis();
      return '<div class="da-empty">综合部位数据分析页面未加载</div>';
    }
    if (id === 'analysis') id = state.page;
    // 疾病统计并入统计分析「发病与死亡」；旧交叉/地图/JP/生存同页 Tab
    if (id === 'analysis-burden' || id === 'analysis-cross' || id === 'analysis-map' ||
        id === 'analysis-joinpoint' || id === 'analysis-survival') {
      if (window.STATS && window.STATS.handles('analysis-stats')) {
        var prime = { page: 'analysis-stats' };
        if (id === 'analysis-burden') prime.mode = 'burden';
        else if (id === 'analysis-survival') prime.mode = 'survival';
        else if (id === 'analysis-cross' || id === 'analysis-map' || id === 'analysis-joinpoint') prime.mode = 'burden';
        if (typeof window.STATS.prime === 'function') window.STATS.prime(prime);
        state.page = 'analysis-stats';
        return window.STATS.render('analysis-stats');
      }
    }
    if (window.STATS && window.STATS.handles && window.STATS.handles(id)) {
      state.page = id;
      return window.STATS.render(id);
    }
    if (PAGES[id]) state.page = id;
    else state.page = 'analysis-progress';
    if (state.page === 'analysis-burden') {
      if (window.STATS && window.STATS.handles('analysis-stats')) {
        window.STATS.prime({ mode: 'burden' });
        state.page = 'analysis-stats';
        return window.STATS.render('analysis-stats');
      }
      return renderBurden();
    }
    if (state.page === 'analysis-indicator') return window.DAInd ? window.DAInd.render() : emptyResult('统计指标管理未加载');
    if (state.page === 'analysis-missed-rate') return window.DAMiss ? window.DAMiss.render() : emptyResult('漏报率分析未加载');
    if (state.page === 'analysis-progress') return renderProgress();
    if (state.page === 'analysis-quality' || state.page === 'analysis-registry-qc') {
      if (state.page === 'analysis-registry-qc') {
        state.page = 'analysis-quality';
      }
      return renderQuality();
    }
    if (state.page === 'report-files') return renderFiles();
    if (state.page === 'analysis-tpl') return renderTplManage();
    if (state.page === 'analysis-export-tasks') return renderExportTasks();
    if (state.page === 'analysis-op-logs') return renderOpLogs();
    return renderProgress();
  }

  function refresh() {
    var box = document.getElementById('pageContainer');
    if (!box) return;
    /* 仅当当前确实停在统计分析时，才把 refresh 交给 STATS；
       否则（报卡工作量/质量监测等）筛选会误跳回统计分析 */
    var onStats = state.page === 'analysis-stats' || state.page === 'analysis-burden';
    if (onStats && window.STATS && typeof window.STATS.isBurdenTabActive === 'function' && window.STATS.isBurdenTabActive()) {
      window.STATS.refresh();
      return;
    }
    var html = render(state.page);
    /* 工作台伴随条（A/B/C 高频动作入口）：仅统计类页面顶部注入 */
    if (['analysis-progress', 'analysis-quality', 'analysis-stats', 'analysis-burden', 'analysis-cross'].indexOf(state.page) >= 0) {
      html = renderEnhanceBars() + html;
    }
    box.innerHTML = html;
    /* C3 交互式探索：缩放（原型级，滚轮缩放图表容器） */
    if (state.chartZoom) {
      var charts = box.querySelectorAll('.da-chart');
      Array.prototype.forEach.call(charts, function (el) {
        el.style.overflow = 'auto';
        el.dataset.zoom = '1';
        el.addEventListener('wheel', function (e) {
          e.preventDefault();
          var z = parseFloat(el.dataset.zoom) || 1;
          z = Math.min(3, Math.max(0.5, z + (e.deltaY < 0 ? 0.1 : -0.1)));
          el.dataset.zoom = z;
          el.style.transform = 'scale(' + z + ')';
          el.style.transformOrigin = 'top left';
        }, { passive: false });
      });
    }
  }

  /* ==================== A~E 五类能力：页面 + 工作台伴随动作（最小可用） ====================
     设计：高频动作（存模板/存快照/存图表配置/创建导出任务）以按钮+弹窗挂在现有工作台；
     低频管理（模板管理/导出任务中心/操作日志）独立页面。全部复用 pageShell / da-table / lsLoad 等。 */

  var TPL_LS = 'jx.analysis.queryTpls.v1';
  var SNAP_LS = 'jx.analysis.snapshots.v1';
  var CHART_LS = 'jx.analysis.chartCfgs.v1';
  var TASK_LS = 'jx.analysis.exportTasks.v1';
  /* v2：日志新增 sensitiveKinds 字段，旧 v1 数据结构不兼容，升级 key 让残留旧日志失效 */
  var LOG_LS = 'jx.analysis.opLogs.v2';

  /* 当前查询条件快照（用于存模板/快照时固化筛选，A2/A3/A4 来源） */
  function currentQueryCond() {
    return {
      region: state.region, year: state.year, disease: state.disease, ageFilters: state.ageFilters,
      sex: state.sex, cardRange: state.cardRange, dateStart: state.dateStart, dateEnd: state.dateEnd,
      scope: state.scope, dateType: state.dateType, group: state.group, metric: state.metric,
      event: state.event, dimension: state.dimension, cellMetric: state.cellMetric
    };
  }
  function condSummary(c) {
    c = c || currentQueryCond();
    /* 口径摘要带上收尾时间：只写年度不足以复现一次查询，
       同一年的不同截止日结果不同 */
    var until = c.dateEnd ? ('截至 ' + c.dateEnd) : '';
    return [c.region, c.year, until, c.cardRange, (c.disease && c.disease.join(',')) || '全部',
      '年龄:' + (c.ageFilters || ['all']).join('/')].filter(Boolean).join(' · ');
  }

  /* ---------- A 类：查询模板 ---------- */
  function renderTplBar() {
    /* 工作台顶部"我的模板"条（A6 启停灰显 / A7 检索入口在管理页） */
    var list = lsLoad(TPL_LS);
    var chips = list.length ? list.map(function (t) {
      var dis = t.enabled === false ? ' disabled' : '';
      var tag = t.enabled === false ? ' <span class="da-tag">停用</span>' : '';
      return '<button type="button" class="da-tpl-chip' + dis + '" onclick="DA.applyQueryTpl(\'' + esc(t.id) + '\')" title="' +
        esc(condSummary(t.cond)) + '">' + esc(t.name) + tag + '</button>';
    }).join('') : '<span class="da-muted">暂无模板，点"存为模板"创建</span>';
    return '<div class="da-tpl-bar">我的模板：' + chips +
      '<button type="button" class="btn btn-outline btn-xs" onclick="DA.openSaveTpl()">存为模板</button>' +
      '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.go(\'analysis-tpl\')">管理</button></div>';
  }
  function renderTplManage() {
    var tab = state.assetTab || 'tpl';
    var tabs = '<div class="da-tpl">' +
      ['tpl:查询模板(A)', 'snap:统计快照(B)', 'chart:图表配置(C)'].map(function (p) {
        var kv = p.split(':');
        return '<button type="button" class="' + (tab === kv[0] ? 'active' : '') + '" onclick="DA.assetTab(\'' + kv[0] + '\')">' + kv[1] + '</button>';
      }).join('') + '</div>';
    var body;
    if (tab === 'tpl') {
      var kw = (state.tplKeyword || '').trim().toLowerCase();
      var list = lsLoad(TPL_LS).filter(function (t) {
        if (kw && t.name.toLowerCase().indexOf(kw) < 0 && (t.purpose || '').toLowerCase().indexOf(kw) < 0) return false;
        return true;
      });
      var rows = list.length ? list.map(function (t) {
        var ver = (t.versions || []).length;
        var st = t.enabled === false
          ? '<button class="btn btn-ghost btn-xs" onclick="DA.tplToggle(\'' + esc(t.id) + '\',true)">启用</button>'
          : '<button class="btn btn-outline btn-xs" onclick="DA.tplToggle(\'' + esc(t.id) + '\',false)">停用</button>';
        var versions = (t.versions || []).map(function (v, i) {
          return '<button class="btn btn-ghost btn-xs" onclick="DA.tplRollback(\'' + esc(t.id) + '\',' + i + ')">回滚v' + (i + 1) + '</button>';
        }).join(' ');
        return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.purpose || '-') + '</td><td>' + esc(condSummary(t.cond)) +
          '</td><td>' + (t.cacheMin || 0) + '分钟</td><td>' + (t.enabled === false ? '停用' : '启用') + '</td><td>v' + ver +
          '</td><td>' + st + ' <button class="btn btn-ghost btn-xs" onclick="DA.tplExport(\'' + esc(t.id) + '\')">导出</button>' +
          ' <button class="btn btn-ghost btn-xs" onclick="DA.tplDel(\'' + esc(t.id) + '\')">删除</button></td>' +
          '<td>' + (versions || '-') + '</td></tr>';
      }).join('') : '';
      body = '<div class="da-filter"><div class="form-group search-group"><label>检索(A7)</label><input value="' + htmlEsc(state.tplKeyword || '') +
        '" placeholder="按名称/用途" oninput="DA.set(\'tplKeyword\',this.value,true)"><button class="btn btn-primary btn-sm" onclick="DA.refresh()">查询</button></div></div>' +
        (rows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>名称</th><th>用途</th><th>条件摘要</th><th>缓存(A4)</th><th>状态(A6)</th><th>版本(A5)</th><th>操作</th><th>版本回滚(A5)</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : emptyResult('暂无模板') + '<div class="da-meta"><span>创建方式：进入任意统计页 → 顶部"我的模板"条 → 点"存为模板"，可设置名称/用途/缓存/排序(A3)</span><span>套用模板后自动恢复筛选条件与排序规则</span></div>');
    } else if (tab === 'snap') {
      body = renderSnapList();
    } else {
      body = renderChartCfgList();
    }
    return pageShell(PAGES['analysis-tpl'], tabs + body);
  }

  /* ---------- B 类：统计快照 ---------- */
  function renderSnapBar() {
    return '<div class="da-tpl-bar">统计快照：' +
      '<button type="button" class="btn btn-outline btn-xs" onclick="DA.openSaveSnap()">存为快照</button>' +
      '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.go(\'analysis-op-logs\')">日志</button></div>';
  }
  function renderSnapList() {
    var list = lsLoad(SNAP_LS);
    var rows = list.length ? list.map(function (s) {
      var ztxt = (s.zscore && s.zscore.length) ? s.zscore.map(function (z) { return z.name + ':' + z.z; }).join(' ') : '-';
      return '<tr><td>' + esc(s.id) + '</td><td>' + esc(s.queryId || '-') + '</td><td>' + esc(s.time) + '</td><td>' +
        esc(condSummary(s.cond)) + '</td><td>' + (s.rate != null ? (s.rate * 1e5).toFixed(1) + '/10万' : '-') + '</td><td>' +
        (s.ci ? ('95%CI ' + (s.ci.low * 1e5).toFixed(1) + '~' + (s.ci.high * 1e5).toFixed(1)) : '-') +
        '</td><td title="' + htmlEsc(ztxt) + '">' + (s.zscore && s.zscore.length ? s.zscore.length + '项标准化' : '-') +
        '</td><td><button class="btn btn-ghost btn-xs" onclick="DA.snapView(\'' + esc(s.id) + '\')">查看</button>' +
        ' <button class="btn btn-ghost btn-xs" onclick="DA.snapExport(\'' + esc(s.id) + '\')">导出CSV</button>' +
        ' <button class="btn btn-ghost btn-xs" onclick="DA.snapDel(\'' + esc(s.id) + '\')">删除</button></td></tr>';
    }).join('') : '';
    return (rows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>快照ID</th><th>查询ID</th><th>时间</th><th>条件</th><th>发病率</th><th>95%置信区间(B3)</th><th>Z-score标准化(B4)</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : emptyResult('暂无快照') + '<div class="da-meta"><span>创建方式：进入统计页 → 顶部"统计快照"条 → 点"存为快照"，自动固化当前筛选并计算发病率/95%CI/Z-score</span><span>点"查看"可看 Z-score 标准化明细</span></div>');
  }

  /* ---------- C 类：图表配置 ---------- */
  function renderChartCfgBar() {
    /* C 类：图表类型(C1)/颜色标签轴(C2)/缩放(C3)/动态刷新(C4) 真正可操作的输入控件 */
    var types = ['柱状图', '折线图', '热力图'].map(function (t) {
      return '<button type="button" class="btn btn-xs ' + (state.chartType === t ? 'btn-primary' : 'btn-ghost') + '" onclick="DA.setChartType(\'' + t + '\')">' + t + '</button>';
    }).join('');
    return '<div class="da-tpl-bar">图表设置(C)：' + types +
      '<label style="font-size:12px;color:#64748b">主色(C2)</label><input type="color" value="' + (state.chartColor || '#3b82f6') + '" onchange="DA.setChartColor(this.value)" style="width:32px;height:26px;border:none;background:none">' +
      '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.toggleZoom()">' + (state.chartZoom ? '关闭缩放' : '缩放(C3)') + '</button>' +
      '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.refresh()">刷新(C4)</button>' +
      '<button type="button" class="btn btn-outline btn-xs" onclick="DA.openSaveChartCfg()">保存配置</button>' +
      '<button type="button" class="btn btn-ghost btn-xs" onclick="DA.chartExportImg()">导出PNG/SVG(C5)</button></div>';
  }
  function renderChartCfgList() {
    var list = lsLoad(CHART_LS);
    var rows = list.length ? list.map(function (c) {
      return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.type || '-') + '</td><td>' + esc((c.params && c.params.color) || '-') +
        '</td><td>' + esc(c.time) + '</td><td><button class="btn btn-ghost btn-xs" onclick="DA.chartApply(\'' + esc(c.id) + '\')">套用</button>' +
        ' <button class="btn btn-ghost btn-xs" onclick="DA.chartDel(\'' + esc(c.id) + '\')">删除</button></td></tr>';
    }).join('') : '';
    return (rows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>名称</th><th>类型</th><th>主色</th><th>时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : emptyResult('暂无图表配置') + '<div class="da-meta"><span>创建方式：进入统计页 → 顶部"图表设置(C)"条 → 调好类型/颜色后点"保存配置"</span><span>套用后图表类型与配色立即生效</span></div>');
  }

  /* ---------- D 类：导出任务 ---------- */
  function renderExportTasks() {
    var list = lsLoad(TASK_LS).filter(function (t) {
      /* D4 仅本人可见（原型级：按创建人过滤，沿用当前用户上下文，不新建权限） */
      return t.owner === CURRENT_USER || t.owner == null;
    });
    var rows = list.length ? list.map(function (t) {
      var statusTag = t.status === 'done' ? '<span class="da-tag ok">已完成</span>' : '<span class="da-tag warn">生成中</span>';
      var dl = t.status === 'done'
        ? '<button class="btn btn-ghost btn-xs" onclick="DA.taskDownload(\'' + esc(t.id) + '\')">下载(' + (t.downloads || 0) + ')</button>'
        : '<span class="da-muted">处理中…</span>';
      return '<tr><td>' + esc(t.id) + '</td><td>' + esc(t.fmt) + '</td><td>' + esc(t.path || '默认下载目录') +
        '</td><td>' + statusTag + '</td><td>' + (t.downloads || 0) + '</td><td>' + esc(t.owner) +
        '</td><td>' + (t.audit ? '已审计' : '待审计') + '</td><td>' + esc(t.time) + '</td><td>' + dl + '</td></tr>';
    }).join('') : '';
    var body = (rows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>任务ID</th><th>格式</th><th>路径</th><th>状态</th><th>下载数</th><th>创建人</th><th>审计</th><th>时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : emptyResult('暂无导出任务')) +
      '<div class="da-meta"><span>D6 异步生成：创建后模拟"生成中→已完成"并 toast 通知（原型级）</span><span>D7 安全审计：任务含审计标记（原型级）</span></div>';
    return pageShell(PAGES['analysis-export-tasks'], body);
  }

  /* ---------- E 类：查询操作日志（自动采集 + 审计页） ----------
     7 个功能点全落在这一处能力，不新增手工操作入口：
       L1 操作时间 / L2 执行耗时 / L3 返回数据量 / L4 敏感数据标识 / L5 具体操作
       —— 由数据中心各分析页的「执行查询 / 导出结果 / 存快照」动作自动写入 logOp()，用户无感知；
       L6 按用户、时间、操作类型检索 / L7 导出 CSV、PDF 供审计 —— 在本页完成，导出范围 = 当前检索结果。
     口径（假设，接后端时以服务端口径为准）：耗时 = 该动作前端执行毫秒数；数据量 = 本次返回记录数
     （导出动作 = 导出行数）；敏感标识 = 查询条件摘要或页面渲染结果命中身份证号/手机号字段名或值。 */
  function logOp(action, opts) {
    opts = opts || {};
    var kinds = opts.sensitive ? (opts.sensitiveKinds || sensitiveKindsInDom()) : [];
    lsInsert(LOG_LS, {
      id: uid('log'), user: CURRENT_USER, action: action, time: nowStamp(),
      costMs: opts.costMs != null ? opts.costMs : null,
      rows: opts.rows != null ? opts.rows : null,
      sensitive: !!opts.sensitive, sensitiveKinds: kinds, queryId: opts.queryId || null
    });
  }
  function logFiltered() {
    var user = (state.logUser || '').trim().toLowerCase();
    var type = state.logType || '全部';
    var from = state.logFrom || '';
    var to = state.logTo || '';
    return lsLoad(LOG_LS).filter(function (l) {
      var t = String(l.time || '');
      if (user && String(l.user || '').toLowerCase().indexOf(user) < 0) return false;
      if (type !== '全部' && l.action !== type) return false;
      if (from && t.slice(0, 10) < from) return false;
      if (to && t.slice(0, 10) > to) return false;
      return true;
    }).sort(function (a, b) { return String(b.time || '').localeCompare(String(a.time || '')); });
  }
  function logActionTypes() {
    var seen = ['全部'];
    lsLoad(LOG_LS).forEach(function (l) {
      var a = l.action || '';
      if (a && seen.indexOf(a) < 0) seen.push(a);
    });
    return seen;
  }
  function renderOpLogs() {
    var list = logFiltered();
    var rows = list.length ? list.map(function (l) {
      var sens = l.sensitive
        ? '<span class="da-tag warn">敏感' + (l.sensitiveKinds && l.sensitiveKinds.length ? '·' + esc(l.sensitiveKinds.join('/')) : '') + '</span>'
        : '常规';
      return '<tr><td>' + esc(l.user) + '</td><td>' + esc(l.time) + '</td><td>' + esc(l.action) +
        '</td><td>' + (l.costMs != null ? l.costMs + 'ms' : '-') + '</td><td>' + (l.rows != null ? l.rows : '-') +
        '</td><td>' + sens + '</td></tr>';
    }).join('') : '';
    var body = '<div class="da-filter">' +
      '<div class="form-group search-group"><label>用户</label><input value="' + htmlEsc(state.logUser || '') +
      '" placeholder="账号 / 姓名" oninput="DA.set(\'logUser\',this.value,true)" onkeydown="if(event.key===\'Enter\')DA.refresh()"></div>' +
      selectField('操作类型', 'logType', logActionTypes()) +
      '<div class="form-group period-field"><label>开始日期</label><input type="date" value="' + htmlEsc(state.logFrom || '') + '" onchange="DA.set(\'logFrom\',this.value)"></div>' +
      '<div class="form-group period-field"><label>结束日期</label><input type="date" value="' + htmlEsc(state.logTo || '') + '" onchange="DA.set(\'logTo\',this.value)"></div>' +
      '<div class="da-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="DA.refresh()">查询</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="DA.logReset()">重置</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.logExport(\'csv\')" title="导出当前筛选结果 ' + list.length + ' 条">导出 CSV</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DA.logExport(\'pdf\')" title="导出当前筛选结果 ' + list.length + ' 条">导出 PDF</button>' +
      '</div></div>' +
      (rows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>用户</th><th>时间</th><th>操作</th><th>耗时</th><th>数据量</th><th>敏感性</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : emptyResult('当前条件下没有查询日志')) +
      '<div class="da-meta"><span>日志由数据中心各分析页的「执行查询 / 导出结果 / 存快照」动作自动留痕，只读不可改；导出范围＝当前筛选结果</span>' +
      '<span>原型口径：耗时、数据量为前端采集，接后端后以服务端执行口径为准</span></div>';
    return pageShell(PAGES['analysis-op-logs'], body);
  }
  /* L7：导出范围 = 当前检索结果（与列表同源 logFiltered） */
  function logSensText(l) {
    if (!l.sensitive) return '常规';
    return '敏感' + (l.sensitiveKinds && l.sensitiveKinds.length ? '·' + l.sensitiveKinds.join('/') : '');
  }
  function logCsvText(list) {
    var head = ['用户', '时间', '操作', '耗时(ms)', '数据量', '敏感性'];
    var lines = list.map(function (l) {
      return [l.user || '', l.time || '', l.action || '',
        l.costMs != null ? l.costMs : '', l.rows != null ? l.rows : '',
        logSensText(l)].join(',');
    });
    return head.join(',') + '\n' + lines.join('\n') + '\n';
  }
  function logPdfHtml(list) {
    var trs = list.map(function (l) {
      return '<tr><td>' + esc(l.user || '') + '</td><td>' + esc(l.time || '') + '</td><td>' + esc(l.action || '') +
        '</td><td>' + (l.costMs != null ? l.costMs : '') + '</td><td>' + (l.rows != null ? l.rows : '') +
        '</td><td>' + esc(logSensText(l)) + '</td></tr>';
    }).join('');
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>查询操作日志</title>' +
      '<style>body{font-family:"Microsoft YaHei",sans-serif;margin:24px;color:#1f2937;line-height:1.6}' +
      'h1{font-size:19px;margin:0 0 6px}p.sub{font-size:12px;color:#64748b;margin:0 0 14px}' +
      'table{width:100%;border-collapse:collapse;font-size:12px}' +
      'td,th{border:1px solid #d1d5db;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f2f4f7}' +
      '@media print{@page{size:A4;margin:14mm}.print-tip{display:none}}' +
      '.print-tip{background:#eef4fd;border:1px solid #bcd2f0;color:#2f5fa6;padding:8px 12px;font-size:12.5px;margin-top:14px}</style>' +
      '</head><body><h1>查询操作日志（审计导出）</h1>' +
      '<p class="sub">导出时间：' + nowStamp() + ' · 记录数：' + list.length + ' 条</p>' +
      '<table><thead><tr><th>用户</th><th>时间</th><th>操作</th><th>耗时(ms)</th><th>数据量</th><th>敏感性</th></tr></thead><tbody>' + trs +
      '</tbody></table><div class="print-tip">打印提示：按 Ctrl+P → 目标打印机选择「另存为 PDF」即可保存（本提示不会打印）。</div></body></html>';
  }

  /* ---------- 工作台伴随：把条/栏挂到现有页面顶部 ---------- */
  function renderEnhanceBars() {
    /* 仅统计类页面（疾病统计/交叉/工作量/质量）显示伴随条；报表库与低频页不显示 */
    var p = state.page;
    if (p === 'report-files' || p === 'analysis-tpl' || p === 'analysis-export-tasks' || p === 'analysis-op-logs'
      || p === 'analysis-indicator' || p === 'analysis-missed-rate') return '';
    /* 报卡质量监测页自带筛选工具条（生成报告/重置/查询/导出），不再挂 A/B/C 伴随条，
       避免与页签区重复入口。 */
    if (p === 'analysis-quality') return '';
    return renderTplBar() + renderSnapBar() + renderChartCfgBar();
  }

  var uploadDraft = null;

  /* ==================== 模块闭环：首次加载预置示例数据（演示完整链路） ==================== */
  var SEED_FLAG = 'jx.analysis.seeded.v3';
  function seedModuleData() {
    if (localStorage.getItem(SEED_FLAG)) return;
    /* A 类：查询模板（含版本，演示 A5 回滚） */
    var tplSeed = [
      { id: 'tpl-seed-1', name: '肺癌年度统计', purpose: '年度上报/例会', cond: { region: '江西省', year: '2025', cardRange: '全部', disease: ['C34 肺'], ageFilters: ['all'], sex: 'all', scope: 'inc' }, sort: { key: 'inc', dir: 'desc' }, cacheMin: 60, enabled: true, time: nowStamp(), versions: [
        { cond: { region: '江西省', year: '2025', cardRange: '全部', disease: ['C34 肺'], ageFilters: ['all'], sex: 'all', scope: 'inc' }, sort: { key: 'inc', dir: 'desc' }, cacheMin: 60 },
        { cond: { region: '江西省', year: '2024', cardRange: '全部', disease: ['C34 肺'], ageFilters: ['all'], sex: 'all', scope: 'inc' }, sort: { key: 'inc', dir: 'desc' }, cacheMin: 30 }
      ] },
      { id: 'tpl-seed-2', name: '胃癌月度监测', purpose: '月度质量监测', cond: { region: '南昌市', year: '2025', cardRange: '全部', disease: ['C16 胃'], ageFilters: ['all'], sex: 'all', scope: 'inc' }, sort: { key: 'death', dir: 'desc' }, cacheMin: 30, enabled: true, time: nowStamp(), versions: [
        { cond: { region: '南昌市', year: '2025', cardRange: '全部', disease: ['C16 胃'], ageFilters: ['all'], sex: 'all', scope: 'inc' }, sort: { key: 'death', dir: 'desc' }, cacheMin: 30 }
      ] }
    ];
    lsSave(TPL_LS, tplSeed);
    /* B 类：统计快照（真实 rate/ci/zscore，演示 B3/B4） */
    var popBase = 5000000;
    var sampleSites = [['C34 肺', 398], ['C50 乳腺', 238], ['C16 胃', 221], ['C18 结肠', 166], ['C22 肝', 142]];
    var totalInc = sampleSites.reduce(function (a, b) { return a + b[1]; }, 0);
    var rate = totalInc / popBase;
    var ci = confidenceInterval(rate, popBase);
    var zs = zscoreSeries(sampleSites.map(function (s) { return s[1]; }));
    var snapSeed = { id: 'snap-seed-1', name: '2025Q1 全省癌种概览', queryId: 'q-seed-1', time: nowStamp(),
      cond: { region: '江西省', year: '2025', cardRange: '全部', disease: ['全部'], ageFilters: ['all'], sex: 'all', scope: 'inc' },
      rate: rate, ci: ci, zscore: sampleSites.map(function (s, i) { return { name: s[0], z: zs[i] }; }), rows: sampleSites.length };
    lsSave(SNAP_LS, [snapSeed]);
    /* C 类：图表配置（演示套用） */
    var chartSeed = { id: 'chart-seed-1', name: '全省癌种-橙红主题', type: '柱状图', params: { color: '#e8590c', label: '发病数', axis: 'auto' }, time: nowStamp() };
    lsSave(CHART_LS, [chartSeed]);
    /* D 类：导出任务（已完成，演示下载真实 CSV） */
    var taskSeed = { id: 'task-seed-1', fmt: '表格', path: '默认下载目录', status: 'done', downloads: 0, owner: CURRENT_USER, audit: true, time: nowStamp() };
    lsSave(TASK_LS, [taskSeed]);
    /* E 类：操作日志（演示留痕） */
    var logSeed = [
      { id: uid('log'), user: CURRENT_USER, action: '执行查询', time: nowStamp(), costMs: 142, rows: 5, sensitive: false, queryId: 'q-seed-1' },
      { id: uid('log'), user: CURRENT_USER, action: '存快照', time: nowStamp(), rows: 5, sensitive: false, queryId: 'q-seed-1' },
      { id: uid('log'), user: CURRENT_USER, action: '保存图表配置', time: nowStamp(), sensitive: false },
      { id: uid('log'), user: CURRENT_USER, action: '导出结果', time: nowStamp(), sensitive: false, queryId: 'q-seed-1' }
    ];
    lsSave(LOG_LS, logSeed);
    localStorage.setItem(SEED_FLAG, '1');
  }

  window.DA = {
    set: function (key, value, soft) {
      if (key === 'dimension') state.dimension = value === '按年龄组' ? '年龄组' : value === '按部位' ? '部位' : value;
      else if (key === 'cellMetric') {
        var map = { '发病': '发病数', '死亡': '死亡数' };
        state.cellMetric = map[value] || value;
      }
      else if (key === 'showCompare' || key === 'onlyAbnormal' || key === 'chartsCollapsed' || key === 'resultAsChart') {
        state[key] = value === true || value === 'true';
      }
      else if (key === 'dualEvent' || key === 'showRate' || key === 'viewEvent' || key === 'bothAgeEvent' || key === 'measureMode') {
        if (!soft) refresh();
        return;
      }
      else if (key === 'ageFilter') {
        state.ageFilters = (!value || value === '全部') ? ['all'] : [value];
      }
      else state[key] = value;
      if (key === 'crossRow' || key === 'crossCol') {
        // sync template highlight if matches
        if (state.crossRow === '性别' && state.crossCol === '年龄组') state.crossTpl = 'sex_age';
        else if (state.crossRow === 'ICD' && state.crossCol === '性别') state.crossTpl = 'site_sex';
        else if (state.crossRow === '行政区划' && state.crossCol === '月份') state.crossTpl = 'region_month';
        else state.crossTpl = 'custom';
      }
      if (!soft) refresh();
      else {
        // soft update for keyword typing: update state only, refresh list lightly
        if (key === 'fileKeyword') refresh();
      }
    },
    toggleDateRange: function () {
      state.dateRangeOpen = !state.dateRangeOpen;
      state.diseaseOpen = false;
      state.ageOpen = false;
      refresh();
    },
    closeDateRange: function () {
      state.dateRangeOpen = false;
      refresh();
    },
    draftDate: function (key, value) {
      state[key] = value;
      /* 起点恒为数据起始日，用户只能改收尾时间 */
      state.dateStart = DATA_START;
      // keep panel open; soft update without full refresh to avoid losing focus
      var input = document.querySelector('.da-dr-input');
      if (input && state.dateEnd) input.textContent = state.dateEnd;
    },
    confirmDateRange: function () {
      if (!state.dateEnd) { toast('请选择收尾时间', 'error'); return; }
      if (state.dateEnd < DATA_START) {
        /* 拒绝时把状态与输入框一起回滚，否则界面停在非法值上，
           看起来像“设置成功但没生效” */
        toast('收尾时间不能早于数据起始日 ' + DATA_START, 'error');
        state.dateEnd = state.__lastValidEnd || DATA_START;
        state.dateStart = DATA_START;
        state.dateRangeOpen = false;
        refresh();
        return;
      }
      state.__lastValidEnd = state.dateEnd;
      state.dateStart = DATA_START;
      /* 统计年度跟随收尾时间所在年份，避免上下两个筛选互相矛盾 */
      state.year = String(state.dateEnd).slice(0, 4);
      state.dateRangeOpen = false;
      refresh();
    },
    toggleCharts: function () { state.chartsCollapsed = !state.chartsCollapsed; refresh(); },
    /* —— 统计指标时间趋势 —— */
    toggleTrend: function () {
      state.trendOpen = !state.trendOpen;
      logOp(state.trendOpen ? '生成趋势分析' : '收起趋势分析', {
        rows: TREND_METRICS.length, sensitive: detectSensitive(condSummary()) || detectSensitiveInDom(), queryId: state.queryId || null
      });
      refresh();
      if (state.trendOpen) {
        var el = document.getElementById('daTrendPanel');
        if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    toggleTrendSeries: function (key) {
      var list = trendHiddenSet().slice();
      var i = list.indexOf(key);
      if (i >= 0) list.splice(i, 1); else list.push(key);
      state.trendHidden = list;
      refresh();
    },
    exportTrendCsv: function () {
      var data = buildTrendData();
      qcDownloadFile('统计指标时间趋势_' + data.years[0] + '-' + data.years[data.years.length - 1] + '.csv',
        trendCsvText(data), 'text/csv;charset=utf-8');
      logOp('导出趋势数据', { rows: TREND_METRICS.length, sensitive: detectSensitive(condSummary()) || detectSensitiveInDom(), queryId: state.queryId || null });
      toast('已导出趋势数据 CSV');
    },
    exportTrendPng: function () {
      var svg = document.getElementById('daTrendMainSvg');
      if (!svg) { toast('请先切换到「标准化对比」视图', 'error'); return; }
      try {
        var xml = new XMLSerializer().serializeToString(svg);
        var img = new Image();
        img.onload = function () {
          var canvas = document.createElement('canvas');
          canvas.width = 2000; canvas.height = 640;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(function (blob) {
            if (!blob) { toast('PNG 导出失败', 'error'); return; }
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = '统计指标标准化趋势.png';
            document.body.appendChild(a); a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); if (a.remove) a.remove(); }, 300);
            toast('已下载趋势图 PNG');
          }, 'image/png');
        };
        img.onerror = function () { toast('图表导出失败', 'error'); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
      } catch (e) { toast('图表导出失败：' + e.message, 'error'); }
    },
    highlight: function (name) {
      state.highlight = state.highlight === name ? '' : (name || '');
      refresh();
    },
    query: function () {
      var t0 = Date.now();
      state.queried = true;
      state.queryId = state.queryId || uid('q');
      state.highlight = '';
      refresh();
      /* E 类操作日志：自动记录（L1 时间 / L2 耗时 / L3 返回数据量 / L4 敏感 / L5 具体操作）
         数据量取本次查询实际渲染出的结果行数，与页面所见一致。 */
      var rowCount = document.querySelectorAll('#pageContainer .data-table tbody tr').length;
      var kinds = sensitiveKinds(condSummary()).concat(sensitiveKindsInDom());
      kinds = kinds.filter(function (v, i) { return kinds.indexOf(v) === i; });
      logOp('执行查询', {
        costMs: Math.max(1, Date.now() - t0), rows: rowCount,
        sensitive: kinds.length > 0, sensitiveKinds: kinds, queryId: state.queryId
      });
      toast('已按当前筛选条件更新结果');
    },
    reset: function () {
      var page = state.page;
      Object.keys(DEFAULTS).forEach(function (k) {
        state[k] = Array.isArray(DEFAULTS[k]) ? DEFAULTS[k].slice() : DEFAULTS[k];
      });
      state.page = page;
      state.queried = true;
      toast('已重置查询条件');
      refresh();
    },
    toggleDiseasePanel: function () {
      state.diseaseOpen = !state.diseaseOpen;
      state.ageOpen = false;
      state.regionOpen = false;
      refresh();
    },
    /* 从标签 × 移除单项；移除“全部”等于重置为全部肿瘤 */
    removeDisease: function (id) {
      if (id === 'all') {
        state.disease = ['all'];
      } else {
        var ids = diseaseIds().filter(function (x) { return x !== 'all' && x !== id; });
        state.disease = ids.length ? ids : ['all'];
      }
      state.highlight = '';
      refresh();
    },
    toggleRegionPanel: function () {
      state.regionOpen = !state.regionOpen;
      state.diseaseOpen = false;
      state.ageOpen = false;
      refresh();
    },
    resetDisease: function () { state.disease = ['all']; state.highlight = ''; refresh(); },
    resetAge: function () { state.ageFilters = ['all']; state.highlight = ''; refresh(); },
    pickRegion: function (name) {
      state.region = name || '江西省';
      state.regionOpen = false;
      state.highlight = '';
      if (typeof state.queried !== 'undefined') state.queried = true;
      refresh();
    },
    toggleDisease: function (id) {
      if (id === 'all') {
        state.disease = ['all'];
      } else {
        var ids = diseaseIds().filter(function (x) { return x !== 'all'; });
        var idx = ids.indexOf(id);
        if (idx >= 0) ids.splice(idx, 1);
        else ids.push(id);
        state.disease = ids.length ? ids : ['all'];
      }
      state.diseaseOpen = true;
      state.highlight = '';
      refresh();
    },
    toggleAgePanel: function () {
      state.ageOpen = !state.ageOpen;
      state.diseaseOpen = false;
      state.regionOpen = false;
      refresh();
    },
    /* 从标签 × 移除单项；移除“全部”等于重置为全部年龄 */
    removeAge: function (id) {
      if (id === 'all') {
        state.ageFilters = ['all'];
      } else {
        var ids = ageFilterIds().filter(function (x) { return x !== 'all' && x !== id; });
        state.ageFilters = ids.length ? ids : ['all'];
      }
      state.highlight = '';
      refresh();
    },
    toggleAge: function (id) {
      if (id === 'all') {
        state.ageFilters = ['all'];
      } else {
        var ids = ageFilterIds().filter(function (x) { return x !== 'all'; });
        var idx = ids.indexOf(id);
        if (idx >= 0) ids.splice(idx, 1);
        else ids.push(id);
        state.ageFilters = ids.length ? ids : ['all'];
      }
      state.ageOpen = true;
      state.highlight = '';
      refresh();
    },
    setAges: function (list) {
      state.ageFilters = (!list || !list.length) ? ['all'] : list.slice();
      state.ageOpen = false;
      state.highlight = '';
      refresh();
    },
    resetCross: function () {
      state.crossTpl = 'site_sex';
      state.crossRow = 'ICD';
      state.crossCol = '性别';
      state.crossDateType = '上报日期';
      state.crossRange = '有效报卡';
      state.crossIcd = 'ICD-10（明细类）';
      state.crossAge = '5岁组';
      state.crossDateStart = '2025-01-01';
      state.crossDateEnd = '2025-12-31';
      state.highlight = '';
      toast('已重置交叉条件');
      refresh();
    },
    applyTpl: function (id) {
      var map = {
        sex_age: { row: '性别', col: '年龄组' },
        site_sex: { row: 'ICD', col: '性别' },
        region_month: { row: '行政区划', col: '月份' }
      };
      state.crossTpl = id;
      if (map[id]) { state.crossRow = map[id].row; state.crossCol = map[id].col; }
      state.highlight = '';
      refresh();
    },
    export: function () {
      /* 改为走 D 类导出任务流程（创建任务而非直接下载）。
         「导出结果」留痕挪到任务真正交付时记录（DA.taskDownload），保证耗时/数据量口径与数据一致。 */
      state.modal = 'exportTask';
      refresh();
    },
    runCross: function () {
      if (!state.crossRow || !state.crossCol) { toast('纵向、横向数据项目都不可以为空', 'error'); return; }
      if (state.crossRow === state.crossCol) { toast('横向与纵向项目不能相同', 'error'); return; }
      if (state.crossDateStart && state.crossDateEnd && state.crossDateStart > state.crossDateEnd) {
        toast('开始日期不能晚于结束日期', 'error'); return;
      }
      state.queried = true;
      state.queryId = state.queryId || uid('q');
      state.highlight = '';
      var t0 = performance.now();
      var mat = crossMatrix();
      logOp('执行查询', { costMs: Math.max(1, Math.round(performance.now() - t0)), rows: (mat && mat.matrix || []).length, sensitive: detectSensitive(condSummary()) || detectSensitiveInDom(), queryId: state.queryId });
      toast('已生成交叉报表');
      refresh();
    },
    queryFiles: function () {
      var t0 = Date.now();
      refresh();
      /* 报表文件库检索同样留痕（L1~L5），与其它分析页同一采集口径 */
      var rowCount = document.querySelectorAll('#pageContainer .data-table tbody tr').length;
      var kinds = sensitiveKinds(condSummary()).concat(sensitiveKindsInDom());
      kinds = kinds.filter(function (v, i) { return kinds.indexOf(v) === i; });
      logOp('执行查询', {
        costMs: Math.max(1, Date.now() - t0), rows: rowCount,
        sensitive: kinds.length > 0, sensitiveKinds: kinds, queryId: state.queryId || null
      });
      toast('已按条件检索');
    },
    resetFiles: function () {
      state.fileKeyword = '';
      state.fileDateStart = '2026-01-01';
      state.fileDateEnd = '2026-06-30';
      state.fileSelectedIds = [];
      toast('已重置检索条件');
      refresh();
    },
    openUpload: function () { uploadDraft = null; state.uploadOpen = true; refresh(); },
    closeUpload: function () { state.uploadOpen = false; uploadDraft = null; refresh(); },
    pickFile: function (input) {
      var file = input && input.files && input.files[0];
      var tip = document.getElementById('daUploadName');
      if (!file) { uploadDraft = null; if (tip) tip.textContent = '尚未选择文件'; return; }
      if (!/\.pdf$/i.test(file.name)) {
        uploadDraft = null;
        if (tip) tip.textContent = '仅支持 PDF 文件';
        toast('仅支持上传 .pdf 文件', 'error');
        input.value = '';
        return;
      }
      uploadDraft = file;
      if (tip) tip.textContent = '已选择：' + file.name + '（' + Math.max(1, Math.round(file.size / 1024)) + ' KB）';
    },
    confirmUpload: function () {
      if (!uploadDraft) { toast('请先选择 PDF 文件', 'error'); return; }
      var orgEl = document.getElementById('daUploadOrg');
      var remarkEl = document.getElementById('daUploadRemark');
      var now = new Date();
      var stamp = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0') + ' ' +
        String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      reportFiles.unshift({
        id: nextFileId++,
        fileName: uploadDraft.name,
        org: orgEl ? orgEl.value : '江西省肿瘤登记中心',
        pages: Math.max(1, Math.round(uploadDraft.size / 45000) || 8),
        uploadTime: stamp,
        remark: remarkEl ? remarkEl.value : ''
      });
      state.uploadOpen = false;
      uploadDraft = null;
      toast('PDF 上传成功');
      refresh();
    },
    previewFile: function (id) { state.previewId = id; refresh(); },
    closePreview: function () { state.previewId = null; refresh(); },
    closeModal: function (e) {
      if (e && e.target && e.target.classList && e.target.classList.contains('da-modal')) {
        state.previewId = null;
        state.uploadOpen = false;
        refresh();
      }
    },
    downloadFile: function (id) {
      var file = reportFiles.find(function (r) { return r.id === id; });
      toast(file ? ('开始下载：' + file.fileName + '（已记审计）') : '文件不存在', file ? 'success' : 'error');
    },
    deleteFile: function (id) {
      showConfirm('确认删除', '删除报表前将执行权限校验，并记录删除审计日志。确定继续吗？', function () {
        reportFiles = reportFiles.filter(function (r) { return r.id !== id; });
        state.fileSelectedIds = state.fileSelectedIds.filter(function (sid) { return sid !== id; });
        if (state.previewId === id) state.previewId = null;
        refresh();
        toast('报表已删除，审计记录已保留');
      });
    },
    toggleSelect: function (id, checked) {
      if (checked) {
        if (state.fileSelectedIds.indexOf(id) < 0) state.fileSelectedIds.push(id);
      } else {
        state.fileSelectedIds = state.fileSelectedIds.filter(function (sid) { return sid !== id; });
      }
      refresh();
    },
    toggleSelectAll: function (checked) {
      var list = filteredFiles();
      if (checked) {
        list.forEach(function (r) {
          if (state.fileSelectedIds.indexOf(r.id) < 0) state.fileSelectedIds.push(r.id);
        });
      } else {
        var ids = list.map(function (r) { return r.id; });
        state.fileSelectedIds = state.fileSelectedIds.filter(function (sid) { return ids.indexOf(sid) < 0; });
      }
      refresh();
    },
    batchDeleteSelected: function () {
      var ids = state.fileSelectedIds;
      if (!ids.length) { toast('请先选择要删除的报表', 'error'); return; }
      showConfirm('批量删除', '确认删除选中的 ' + ids.length + ' 个报表？删除前将执行权限校验，并记录删除审计日志。', function () {
        reportFiles = reportFiles.filter(function (r) { return ids.indexOf(r.id) < 0; });
        if (state.previewId && ids.indexOf(state.previewId) >= 0) state.previewId = null;
        state.fileSelectedIds = [];
        refresh();
        toast('已批量删除 ' + ids.length + ' 个报表，审计记录已保留');
      });
    },
    /* 报卡质量 → 预警联动：对超国家预警值的指标，按超标对象逐条生成 B 层预警 + 工单（去重复用已有预警） */
    qcWarn: function (colName) {
      var lim = qcLimitOf(colName);
      if (lim == null) { toast('「' + colName + '」未配置国家预警值', 'error'); return; }
      if (typeof createStatsWarning !== 'function') { toast('预警模块未加载，无法生成预警', 'error'); return; }
      var created = 0, lastTicket = null;
      (qcLast ? qcLast.list : []).forEach(function (row) {
        var res = qcCreateOne(row, colName);
        if (res) { if (res.created) created++; if (res.ticket) lastTicket = res.ticket; }
      });
      if (!created && !lastTicket) { toast('「' + colName + '」当前无超标对象', 'error'); return; }
      qcFinish(created, lastTicket);
    },
    /* 预警副行「生成工单」：该汇总对象所有超标指标一次性建单 */
    qcWarnRow: function (label) {
      if (typeof createStatsWarning !== 'function') { toast('预警模块未加载，无法生成预警', 'error'); return; }
      var row = qcLast ? qcLast.list.filter(function (r) { return r.label === label; })[0] : null;
      if (!row) { toast('未找到该汇总对象', 'error'); return; }
      var created = 0, lastTicket = null;
      (qcLast ? qcLast.colKeys : []).forEach(function (col) {
        var res = qcCreateOne(row, col);
        if (res) { if (res.created) created++; if (res.ticket) lastTicket = res.ticket; }
      });
      if (!created && !lastTicket) { toast('该对象当前无超标指标', 'error'); return; }
      qcFinish(created, lastTicket);
    },
    /* 预警副行「查看工单」：打开该对象已生成的报卡质量工单 */
    qcOpenTicket: function (label) {
      var ws = qcFindWarnings(label);
      if (!ws.length) { toast('该对象尚未生成预警', 'error'); return; }
      var ticket = typeof findTicketByWarning === 'function' ? findTicketByWarning(ws[0].id) : null;
      if (typeof waNavigate === 'function') waNavigate('warning-tickets');
      if (ticket && typeof showTicketDetail === 'function') showTicketDetail(ticket.id);
    },
    qcWarnAll: function () {
      if (!qcLast || !qcLast.overCols.length) { toast('当前无超标列', 'error'); return; }
      if (typeof createStatsWarning !== 'function') { toast('预警模块未加载，无法生成预警', 'error'); return; }
      var created = 0, lastTicket = null;
      qcLast.overCols.forEach(function (col) {
        qcLast.list.forEach(function (row) {
          var res = qcCreateOne(row, col);
          if (res) { if (res.created) created++; if (res.ticket) lastTicket = res.ticket; }
        });
      });
      qcFinish(created, lastTicket);
    },
    showAbnormal: function (name) { state.abnormalSite = name; refresh(); },
    closeAbnormal: function () { state.abnormalSite = null; refresh(); },
    miTicket: function (name) {
      var s = scaleSites().filter(function (x) { return x.name === name; })[0];
      if (!s) { if (typeof toast === 'function') toast('未找到该部位的当前统计结果', 'error'); return; }
      if (typeof createStatsWarning !== 'function') { if (typeof toast === 'function') toast('预警模块未加载，无法生成工单', 'error'); return; }
      var slice = siteSliceAges(s, selectedAgeIndices());
      var j = judgeOf(s, slice);
      if (!j || j.band !== 'abnormal') { if (typeof toast === 'function') toast('该部位未触发异常规则，无需生成工单', 'error'); return; }
      var period = statsPeriod();
      var isRateJ = j.kind === 'rate';
      var res = createStatsWarning(j.ruleId, {
        targetType: isRateJ ? 'REGION_CANCER' : 'REGISTRY_CANCER', targetId: state.region + '|' + s.name,
        targetLabel: period + '年 ' + state.region + ' ' + s.name + (isRateJ ? ' ' + j.metricLabel + ' ' + fmtRate(j.current, 1) + '/10万 偏离基线' + fmtRate(j.dev.pct, 1) + '%' : ' M/I ' + fmtRate(j.mi, 2)) + '（统计分析联动）', period,
        metricValue: isRateJ ? j.dev.pct : j.mi, metricLabel: isRateJ ? (j.metricLabel + ' ' + fmtRate(j.current, 1) + '/10万（' + j.dev.dir + fmtRate(j.dev.pct, 1) + '%）') : ('M/I ' + fmtRate(j.mi, 2)), severity: j.severity,
        thresholdSnapshot: isRateJ ? ('偏离近三年基线 ±' + j.tol + '%') : ('参考区间 ' + fmtRate(j.ref.low, 2) + '~' + fmtRate(j.ref.high, 2) + '（容差' + (j.tol * 100) + '%）'),
        snapshot: Object.assign({ 统计口径: state.region + ' · ' + period + '年 · ' + ageFilterLabel(), 部位: s.name, 提示: j.hint, 来源: '统计分析页联动生成' },
          isRateJ
            ? { 指标: j.metricLabel, 当前值: fmtRate(j.current, 1) + ' /10万', 三年基线: fmtRate(j.baseline, 1) + ' /10万', 偏离: j.dev.dir + ' ' + fmtRate(j.dev.pct, 1) + '%', 触发线: '偏离近三年基线 ±' + j.tol + '%' }
            : { 'M/I 比': fmtRate(j.mi, 2), 参考区间: fmtRate(j.ref.low, 2) + ' ~ ' + fmtRate(j.ref.high, 2), 判定容差: (j.tol * 100) + '%', 偏差: j.dev.dir + ' ' + fmtRate(j.dev.abs, 2) + '（' + fmtRate(j.dev.pct, 1) + '%）', 死亡例数: slice.death + '例', 发病例数: slice.inc + '例' }),
        evidence: [
          { label: '指标依据', value: j.basis },
          { label: isRateJ ? '当前/基线' : '死亡/发病', value: isRateJ ? (fmtRate(j.current, 1) + ' / ' + fmtRate(j.baseline, 1) + ' /10万') : (slice.death + ' / ' + slice.inc + ' 例') },
          { label: '方向提示', value: j.hint },
          { label: '触发来源', value: '统计分析 · ' + period + '年 ' + state.region + '（' + ageFilterLabel() + '）' }
        ]
      });
      if (!res) { if (typeof toast === 'function') toast('生成工单失败，请稍后重试', 'error'); return; }
      state.abnormalSite = null;
      if (typeof toast === 'function') toast(res.created ? '已按规则生成预警与工单 ' + (res.ticket ? res.ticket.id : '') : '该部位已存在工单，正在打开');
      if (typeof waNavigate === 'function') waNavigate('warning-tickets');
      if (res.ticket && typeof showTicketDetail === 'function') showTicketDetail(res.ticket.id);
    },
    isPage: function (id) { return id === 'analysis' || id === 'report-files' || (id && id.indexOf('analysis-') === 0); },
    /* 数据质量评估报告（2026-11-13）：生成 / 查询 / 详情 / 导出 / 删除 */
    qcReportGenerate: qcReportGenerate,
    qcMissReportGenerate: qcMissReportGenerate,
    qcReportTab: function (tab) {
      /* 页签切换：'data' 回监测表格；'report' 进报告区（详情页打开时保持在详情） */
      state.qcPreviewId = '';
      if (tab === 'report') {
        if (state.qcReportView === '' || state.qcReportView === 'miss') state.qcReportView = 'list';
      } else {
        state.qcReportView = '';
        state.qcReportDetailId = '';
      }
      refresh();
    },
    qcReportListView: function () { state.qcReportView = 'list'; refresh(); },
    qcReportSearch: function () {
      var el = document.getElementById('dqr-kw');
      state.qcReportKeyword = el && el.value != null ? el.value : (state.qcReportKeyword || '');
      refresh();
    },
    qcReportReset: function () { state.qcReportKeyword = ''; state.qcReportYear = '全部'; refresh(); },
    qcReportBack: function () { state.qcReportView = ''; state.qcReportDetailId = ''; refresh(); },
    qcReportBackList: function () { state.qcReportView = 'list'; state.qcReportDetailId = ''; refresh(); },
    qcReportOpen: function (id) { state.qcReportView = 'detail'; state.qcReportDetailId = id; refresh(); },
    qcReportDel: function (id) {
      /* 2026-12-01 按需求：删除前二次确认，避免误删 */
      var rep = qcReportOf(id);
      var tip = rep ? ('「' + rep.id + ' ' + (rep.title || '') + '」') : ('「' + id + '」');
      showConfirm('确认删除', '确定要删除评估报告 ' + tip + ' 吗？删除后不可恢复。', function () {
        qcReportsSave(qcReportsLoad().filter(function (r) { return r.id !== id; }));
        if (state.qcReportDetailId === id) { state.qcReportView = 'list'; state.qcReportDetailId = ''; }
        if (state.qcPreviewId === id) state.qcPreviewId = '';
        toast('评估报告已删除：' + id);
        refresh();
      });
    },
    /* 导出下拉（Word/PDF 合并入口）：btn 为触发按钮，closeOnly=true 时只收起 */
    qcReportExportMenu: function (id, btn, closeOnly) {
      var menus = document.querySelectorAll('[data-dqr-exp]');
      Array.prototype.forEach.call(menus, function (m) {
        var mine = m.getAttribute('data-dqr-exp') === id;
        m.style.display = (!closeOnly && mine && m.style.display === 'none') ? 'block' : 'none';
      });
    },
    qcReportExport: qcReportExport,
    /* ==================== A~E 新增 DA 方法 ==================== */
    go: function (id) { state.page = id; refresh(); },
    assetTab: function (tab) { state.assetTab = tab; refresh(); },
    setChartType: function (t) { state.chartType = t; refresh(); },
    setChartColor: function (c) { state.chartColor = c; refresh(); },
    toggleZoom: function () { state.chartZoom = !state.chartZoom; refresh(); },
    /* A 类：模板 */
    openSaveTpl: function () {
      state.modal = 'saveTpl'; refresh();
    },
    applyQueryTpl: function (id) {
      var t = lsLoad(TPL_LS).filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      if (t.enabled === false) { toast('该模板已停用', 'error'); return; }
      var c = t.cond || {};
      ['region', 'year', 'disease', 'ageFilters', 'sex', 'cardRange', 'dateStart', 'dateEnd', 'scope', 'dateType', 'group', 'metric', 'event', 'dimension', 'cellMetric'].forEach(function (k) {
        if (c[k] != null) state[k] = c[k];
      });
      if (t.sort) state.sort = t.sort;
      toast('已套用模板：' + t.name + '，正在跳转统计页');
      state.page = 'analysis-burden';
      refresh();
    },
    tplToggle: function (id, enable) {
      lsUpsert(TPL_LS, id, { enabled: enable });
      toast(enable ? '模板已启用' : '模板已停用');
      refresh();
    },
    tplRollback: function (id, idx) {
      var t = lsLoad(TPL_LS).filter(function (x) { return x.id === id; })[0];
      if (!t || !t.versions || !t.versions[idx]) return;
      lsUpsert(TPL_LS, id, { cond: t.versions[idx].cond, sort: t.versions[idx].sort, cacheMin: t.versions[idx].cacheMin });
      toast('已回滚到 v' + (idx + 1));
      refresh();
    },
    tplExport: function (id) {
      var t = lsLoad(TPL_LS).filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      qcDownloadFile(t.name + '.json', JSON.stringify(t, null, 2), 'application/json');
      toast('模板已导出 JSON');
    },
    tplDel: function (id) { lsRemove(TPL_LS, id); toast('模板已删除'); refresh(); },
    /* B 类：快照 */
    openSaveSnap: function () { state.modal = 'saveSnap'; refresh(); },
    snapView: function (id) {
      var s = lsLoad(SNAP_LS).filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      var zrows = (s.zscore || []).map(function (z) {
        return '<tr><td>' + esc(z.name) + '</td><td>' + z.z + '</td></tr>';
      }).join('');
      var body = '<div class="da-meta"><span>查询ID：' + esc(s.queryId || '-') + '</span><span>时间：' + esc(s.time) + '</span><span>条件：' + htmlEsc(condSummary(s.cond)) + '</span></div>' +
        '<div class="da-kpi-strip"><span class="da-kpi-item"><span class="da-kpi-label">发病率</span><span class="da-kpi-value">' + (s.rate != null ? (s.rate * 1e5).toFixed(1) + '/10万' : '-') + '</span></span>' +
        '<span class="da-kpi-item"><span class="da-kpi-label">95%置信区间</span><span class="da-kpi-value">' + (s.ci ? (s.ci.low * 1e5).toFixed(1) + '~' + (s.ci.high * 1e5).toFixed(1) : '-') + '</span></span></div>' +
        '<h4 style="margin:14px 0 8px">Z-score 标准化明细(B4)</h4>' +
        (zrows ? '<div class="da-table-wrap"><table class="data-table"><thead><tr><th>部位</th><th>Z-score</th></tr></thead><tbody>' + zrows + '</tbody></table></div>' : emptyResult('无标准化数据')) +
        '<div class="da-actions"><button class="btn btn-outline btn-sm" onclick="DA.assetTab(\'snap\')">返回列表</button></div>';
      state.modal = null; state.snapViewId = id;
      var box = document.getElementById('pageContainer');
      if (box) box.innerHTML = pageShell(PAGES['analysis-tpl'], '<div class="da-tpl"><button class="btn btn-ghost btn-xs" onclick="DA.assetTab(\'snap\')">← 统计快照(B)</button></div>' + body);
    },
    snapExport: function (id) {
      var s = lsLoad(SNAP_LS).filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      var csv = '快照ID,查询ID,时间,条件,发病率(1/10万),95%CI_LOW,95%CI_HIGH\n' +
        [s.id, s.queryId || '', s.time, condSummary(s.cond), (s.rate != null ? (s.rate * 1e5).toFixed(1) : ''), (s.ci ? (s.ci.low * 1e5).toFixed(1) : ''), (s.ci ? (s.ci.high * 1e5).toFixed(1) : '')].join(',') + '\n';
      if (s.zscore && s.zscore.length) {
        csv += '\n部位,Z-score\n' + s.zscore.map(function (z) { return z.name + ',' + z.z; }).join('\n') + '\n';
      }
      qcDownloadFile(s.id + '.csv', csv, 'text/csv');
      toast('快照已导出 CSV（含置信区间与Z-score）');
    },
    snapDel: function (id) { lsRemove(SNAP_LS, id); toast('快照已删除'); refresh(); },
    /* C 类：图表配置 */
    openSaveChartCfg: function () { state.modal = 'saveChart'; refresh(); },
    chartApply: function (id) {
      var c = lsLoad(CHART_LS).filter(function (x) { return x.id === id; })[0];
      if (!c) return;
      state.chartType = c.type; state.chartColor = c.params && c.params.color;
      toast('已套用图表配置：' + c.name + '，正在跳转统计页');
      if (state.page !== 'analysis-burden' && state.page !== 'analysis-stats' && state.page !== 'analysis-cross') state.page = 'analysis-burden';
      refresh();
    },
    chartDel: function (id) { lsRemove(CHART_LS, id); toast('图表配置已删除'); refresh(); },
    chartExportImg: function () {
      /* 原型级：将首个图表容器序列化为 SVG/PNG 下载（C5 高分辨率导出） */
      var node = document.querySelector('.da-chart');
      if (!node) { toast('当前无图表可导出', 'error'); return; }
      try {
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">' + node.outerHTML + '</div></foreignObject></svg>';
        qcDownloadFile('chart-' + Date.now() + '.svg', svg, 'image/svg+xml');
        toast('图表已导出 SVG（PNG 同口径可后续扩展）');
      } catch (e) { toast('导出失败', 'error'); }
    },
    /* D 类：导出任务 */
    openExportTask: function () { state.modal = 'exportTask'; refresh(); },
    taskDownload: function (id) {
      var t = lsLoad(TASK_LS).filter(function (x) { return x.id === id; })[0];
      if (!t || t.status !== 'done') return;
      lsUpsert(TASK_LS, id, { downloads: (t.downloads || 0) + 1 });
      /* D 类下载：导出真实查询结果（当前部位聚合），而非占位内容 */
      var sites = scaleSites();
      var csv = 'ICD,部位,发病数,死亡数,MV,DCO,UB\n' + sites.map(function (s) {
        return [s.icd, s.name, s.inc, s.death, s.mv, s.dco, s.ub].join(',');
      }).join('\n') + '\n';
      var ext = t.fmt === 'PDF' ? 'html' : (t.fmt === '表格' ? 'csv' : 'csv');
      var mime = t.fmt === 'PDF' ? 'text/html' : 'text/csv';
      qcDownloadFile('export-' + id + '.' + ext, csv, mime);
      /* 「导出结果」在数据真正交付时留痕：数据量 = 导出行数（与日志页口径一致） */
      logOp('导出结果', { rows: sites.length, sensitive: detectSensitive(condSummary()) || detectSensitiveInDom(), queryId: state.queryId || null });
      toast('已开始下载（' + t.fmt + '），下载次数 +1');
      refresh();
    },
    /* E 类：日志（L6 检索交互 + L7 导出；logOp 供统计类模块复用同一采集入口） */
    refresh: function () { refresh(); },
    logOp: function (action, opts) { logOp(action, opts); },
    logReset: function () {
      state.logUser = ''; state.logType = '全部'; state.logFrom = ''; state.logTo = '';
      refresh();
    },
    logExport: function (fmt) {
      var list = logFiltered();
      if (!list.length) { toast('当前筛选结果为空，无可导出记录', 'error'); return; }
      if (fmt === 'pdf') {
        var w = window.open('', '_blank');
        if (!w) { toast('浏览器拦截了弹窗，请允许后重试', 'error'); return; }
        w.document.write(logPdfHtml(list));
        w.document.close();
        setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
        toast('已生成 PDF 导出版式（' + list.length + ' 条），打印目标选择「另存为 PDF」');
        return;
      }
      qcDownloadFile('查询操作日志_' + Date.now() + '.csv', logCsvText(list), 'text/csv');
      toast('查询操作日志已导出 CSV（当前筛选 ' + list.length + ' 条）');
    },
    /* 弹窗提交（存模板/存快照/存图表/建导出任务） */
    modalSaveTpl: function () {
      var name = (document.getElementById('tplName') || {}).value;
      var purpose = (document.getElementById('tplPurpose') || {}).value;
      var cacheMin = parseInt((document.getElementById('tplCache') || {}).value, 10) || 0;
      var sortSel = (document.getElementById('tplSort') || {}).value || 'inc-desc';
      if (!name) { toast('请填写模板名称', 'error'); return; }
      var cond = currentQueryCond();
      var sort = { key: sortSel.split('-')[0], dir: sortSel.split('-')[1] };
      var t = { id: uid('tpl'), name: name, purpose: purpose, cond: cond, sort: sort, cacheMin: cacheMin, enabled: true, time: nowStamp(), versions: [{ cond: cond, sort: sort, cacheMin: cacheMin }] };
      lsInsert(TPL_LS, t);
      state.modal = null; toast('模板已保存（含首个版本）'); refresh();
    },
    modalSaveSnap: function () {
      var name = (document.getElementById('snapName') || {}).value || ('快照' + Date.now());
      var cond = currentQueryCond();
      /* B2 多维聚合：取当前部位聚合结果（按 ICD 组汇总） */
      var sites = scaleSites();
      var vals = sites.map(function (s) { return s.inc; });
      var totalInc = vals.reduce(function (a, b) { return a + b; }, 0);
      /* B3 95%置信区间：基于总发病率（总inc / 模拟人口基数，原型级假设基数） */
      var popBase = 5000000; // 假设：原型级模拟人口基数，接后端时替换为真实人口
      var rate = totalInc / popBase;
      var ci = confidenceInterval(rate, popBase);
      /* B4 Z-score 标准化：对部位 inc 标准化，并保留部位名便于展示 */
      var zs = zscoreSeries(vals);
      var zscore = sites.map(function (s, i) { return { name: s.name, z: zs[i] }; });
      var snap = { id: uid('snap'), name: name, queryId: state.queryId || uid('q'), time: nowStamp(), cond: cond, rate: rate, ci: ci, zscore: zscore, rows: sites.length };
      lsInsert(SNAP_LS, snap);
      /* 分析快照只保留最近 50 条，避免列表无上限增长撑爆配额 */
      var _snaps = lsLoad(SNAP_LS); if (_snaps.length > 50) lsSave(SNAP_LS, _snaps.slice(0, 50));
      logOp('存快照', { rows: sites.length, queryId: snap.queryId });
      state.modal = null; toast('快照已保存（含95%CI与Z-score标准化）'); refresh();
    },
    modalSaveChart: function () {
      var name = (document.getElementById('chartName') || {}).value || ('图表' + Date.now());
      var type = (document.getElementById('chartType') || {}).value || (state.chartType || '柱状图');
      var color = (document.getElementById('chartColor') || {}).value || (state.chartColor || '#3b82f6');
      var cfg = { id: uid('chart'), name: name, type: type, params: { color: color, label: state.cellMetric, axis: 'auto' }, time: nowStamp() };
      lsInsert(CHART_LS, cfg);
      logOp('保存图表配置');
      state.modal = null; toast('图表配置已保存'); refresh();
    },
    modalCreateTask: function () {
      var fmt = (document.getElementById('taskFmt') || {}).value || 'CSV';
      var path = (document.getElementById('taskPath') || {}).value || '';
      var t = { id: uid('task'), fmt: fmt, path: path, owner: CURRENT_USER, status: 'pending', downloads: 0, audit: true, time: nowStamp() };
      lsInsert(TASK_LS, t);
      state.modal = null;
      toast('导出任务已创建');
      /* D6 异步生成（原型级）：模拟生成中→已完成 + 通知 */
      setTimeout(function () {
        lsUpsert(TASK_LS, t.id, { status: 'done' });
        if (typeof toast === 'function') toast('导出任务 ' + t.id + ' 已生成完成');
        if (state.page === 'analysis-export-tasks') refresh();
      }, 1500);
      /* 「导出结果」留痕在任务下载交付时记录（DA.taskDownload），此处只创建任务 */
      refresh();
    },
    closeModal: function () { state.modal = null; state.qcPreviewId = ''; refresh(); },
    qcReportPreview: function (id) { state.qcPreviewId = id; refresh(); },
    closeQcPreview: function (e) {
      /* 传事件时只在点遮罩层才关闭（内容区点击不关） */
      if (e && e.target && e.currentTarget && e.target !== e.currentTarget) return;
      state.qcPreviewId = '';
      refresh();
    },
    render: render,
    renderBurdenBody: renderBurdenBody
  };

  /* 模块初始化：预置示例数据，确保打开即有内容、可演示闭环 */
  seedModuleData();

  document.addEventListener('click', function (e) {
    var need = false;
    if (state.diseaseOpen) {
      var dWrap = e.target && e.target.closest ? e.target.closest('[data-da-disease]') : null;
      if (!dWrap) { state.diseaseOpen = false; need = true; }
    }
    if (state.ageOpen) {
      var aWrap = e.target && e.target.closest ? e.target.closest('[data-da-age]') : null;
      if (!aWrap) { state.ageOpen = false; need = true; }
    }
    if (state.regionOpen) {
      var rWrap = e.target && e.target.closest ? e.target.closest('[data-da-region]') : null;
      if (!rWrap) { state.regionOpen = false; need = true; }
    }
    if (state.dateRangeOpen) {
      var pWrap = e.target && e.target.closest ? e.target.closest('[data-da-period]') : null;
      if (!pWrap) { state.dateRangeOpen = false; need = true; }
    }
    if (need) refresh();
  });

  var analysisMenu = (typeof menuData !== 'undefined') ? menuData.find(function (m) { return m.id === 'analysis'; }) : null;
  /* 注意：本模块在加载时会把「数据中心」的子菜单整体覆盖成下面这份清单（早于任何后续模块执行），
     因此 app.html 的 menuData 里写了什么都会被这里冲掉——改菜单必须改这里，否则不生效。
     清单需与 app.html 保持一致。
     2026-09-29 按评审意见去掉「业务监测 / 报表」两个分组标题，改为平铺。
     2026-10-10 「预警总览」自「预警监测」迁入排首位；「登记运营监测」整页删除。
     2026-10-12 「预警总览」按需求更名为「数据看板」（页面实现仍在 cockpit-module.js，id 不变）。 */
  var analysisChildren = [
    /* 「数据看板」原名「预警总览」，2026-10-10 从「预警监测」迁来排第一位（用户要求），
       2026-10-12 更名。页面实现仍在 cockpit-module.js，本模块只负责菜单归属。 */
    { id: 'cockpit', label: '数据看板' },
    { id: 'analysis-stats', label: '年龄别统计' },
    { id: 'analysis-site', label: '综合部位数据分析' },
    { id: 'analysis-progress', label: '报卡工作量' },
    { id: 'analysis-quality', label: '报卡质量监测' },
    /* 统计指标管理（2026-11-24 新增）：指标字典 / 计算结果 / 数据与版本 / 开放接口，
       实现见 analysis-indicator.js。 */
    { id: 'analysis-indicator', label: '统计指标管理' },
    /* 「登记运营监测」2026-10-10 按需求删除整个页面（菜单项 + registry-ops.js）。
       被删的独有内容：登记工作流六步流转、登记运营红绿灯、地市质控矩阵、逐月登记卡录入量、
       地市运营明细（同比/及时率/漏报率/退回率/积压）。质控指标的地市级对比现在看
       「数据看板 ▸ 各地市核心指标明细」或单市「详情」弹窗。
       若要恢复：见 registry-ops.js.bak_pre_del_regops_* 与 app.html 同名备份。 */
    { id: 'report-files', label: '报表文件库' },
    { id: 'analysis-tpl', label: '查询模板管理' },
    { id: 'analysis-export-tasks', label: '导出任务中心' },
    { id: 'analysis-op-logs', label: '查询操作日志' }
  ];
  if (analysisMenu) {
    /* 2026-10-20 「数据统计」更名为「数据中心」（一级菜单 id 仍为 analysis，不动）。 */
    analysisMenu.label = '数据中心';
    analysisMenu.children = analysisChildren;
  }

  if (typeof roleMenuTree !== 'undefined') {
    var reportGroup = roleMenuTree.find(function (g) { return g.group === '统计报表'; });
    /* 角色菜单树只收有 id 的可点击项；若日后恢复 {type:'section'} 分组标题，此处要滤掉 */
    if (reportGroup) reportGroup.children = analysisChildren.filter(function (c) { return !!c.id; })
      .map(function (c) { return { id: c.id, label: c.label }; });
  }
})();
