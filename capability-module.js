/*
 * 肿瘤专科能力分析模块
 * 对应功能点：
 *   肿瘤诊疗技术目录 · 机构技术开展记录 · 医疗质量核心指标明细
 *   疑难病例收治特征库
 * 与「专科画像」的分工：专科画像面向单个患者的诊疗过程与风险标签；
 *   本模块面向机构，评估其肿瘤专科的技术能力、医疗质量与收治难度。
 */
(function () {
  'use strict';

  const OWNED_IDS = ['cap-catalog', 'cap-records', 'cap-quality', 'cap-complex'];
  const CURRENT_USER = '省级登记中心 · 陈敏';
  const EVAL_YEAR = '2025';

  const style = document.createElement('style');
  style.textContent = `
#pageContainer .cp-page{padding-bottom:20px}
#pageContainer .cp-card{background:#fff;border:1px solid var(--border);border-radius:6px;margin-bottom:14px;overflow:hidden}
#pageContainer .cp-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px;border-bottom:1px solid var(--border);background:#fbfcfe}
#pageContainer .cp-card-title{font-size:14px;font-weight:600;color:#1e293b;display:flex;align-items:baseline;gap:8px}
#pageContainer .cp-card-sub{font-size:11px;font-weight:400;color:#94a3b8}
#pageContainer .cp-card-body{padding:13px 14px}
#pageContainer .cp-grid2{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:14px}
@media(max-width:1280px){#pageContainer .cp-grid2{grid-template-columns:minmax(0,1fr)}}
#pageContainer .cp-filter{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 12px;padding:12px 14px;background:#f8fafc;border:1px solid var(--border);border-radius:6px;margin-bottom:12px}
#pageContainer .cp-filter .form-group{flex:1 1 190px;min-width:150px;max-width:420px}
#pageContainer .cp-filter .filter-actions{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;flex:0 0 auto;margin-left:auto}
#pageContainer .cp-table-wrap{overflow:auto;border:1px solid var(--border);border-radius:6px;background:#fff}
#pageContainer .cp-table{width:100%;min-width:1060px;border-collapse:collapse}
#pageContainer .cp-table th{height:40px;padding:0 11px;text-align:left;background:#f8fafc;color:#5b6673;font-size:12px;font-weight:600;border-bottom:1px solid var(--border);white-space:nowrap;vertical-align:middle}
#pageContainer .cp-table td{height:auto;min-height:46px;padding:7px 11px;border-bottom:1px solid var(--border);color:#334155;font-size:13px;vertical-align:middle}
#pageContainer .cp-table th.num,#pageContainer .cp-table td.num{text-align:right;font-variant-numeric:tabular-nums}
#pageContainer .cp-table th.txt,#pageContainer .cp-table td.txt{text-align:left}
#pageContainer .cp-table th.code,#pageContainer .cp-table td.code{text-align:center}
#pageContainer .cp-table th.ops,#pageContainer .cp-table td.ops{text-align:center;white-space:nowrap}
#pageContainer .cp-table td.ops .btn{margin-right:6px}
#pageContainer .cp-table td.ops .btn:last-child{margin-right:0}
#pageContainer .cp-table td.cp-nowrap{white-space:nowrap}
#pageContainer .cp-table tbody tr:hover{background:#f5f9ff}
#pageContainer .cp-table .badge{white-space:nowrap}
#pageContainer .cp-id{background:none;border:0;padding:0;color:var(--primary);font-weight:600;font-size:13px;cursor:pointer}
#pageContainer .cp-id:hover{text-decoration:underline}
#pageContainer .cp-sec{font-size:11px;color:#94a3b8;margin-top:3px;line-height:1.6}
#pageContainer .cp-num{font-variant-numeric:tabular-nums;text-align:right}
#pageContainer .cp-bar{height:6px;border-radius:3px;background:#eef2f7;overflow:hidden;margin-top:5px;min-width:70px}
#pageContainer .cp-bar>i{display:block;height:100%;background:var(--primary)}
#pageContainer .cp-bar>i.warn{background:#f59e0b}
#pageContainer .cp-bar>i.bad{background:#dc2626}
#pageContainer .cp-bar>i.ok{background:#16a34a}
#pageContainer .cp-note{font-size:11px;color:#94a3b8;line-height:1.8}
#pageContainer .cp-callout{border:1px solid #cfe0f5;border-left:3px solid var(--primary);background:#f4f9ff;border-radius:5px;padding:10px 12px;font-size:12px;color:#334155;line-height:1.85}
#pageContainer .cp-callout.warn{border-color:#f2cf73;border-left-color:#f4b400;background:#fff8e6;color:#594414}
#pageContainer .cp-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:9px}
#pageContainer .cp-field{min-width:0;padding:9px 10px;background:#fbfcfe;border:1px solid var(--border);border-radius:5px}
#pageContainer .cp-field-label{font-size:11px;color:#667085}
#pageContainer .cp-value{margin-top:3px;font-size:13px;color:#1e293b;word-break:break-word}
#pageContainer .cp-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px}
#pageContainer .cp-modal{background:#fff;border-radius:8px;width:min(960px,100%);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 45px rgba(15,23,42,.25)}
#pageContainer .cp-modal.narrow{width:min(680px,100%)}
#pageContainer .cp-modal-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--border)}
#pageContainer .cp-modal-title{font-size:15px;font-weight:700;color:#1e293b}
#pageContainer .cp-close{background:none;border:0;font-size:20px;line-height:1;color:#94a3b8;cursor:pointer}
#pageContainer .cp-modal-body{padding:15px 16px;overflow:auto}
#pageContainer .cp-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid var(--border);background:#fbfcfe}
#pageContainer .cp-form-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 16px;margin-bottom:6px}
#pageContainer .cp-form-hint{color:#667085;font-size:12px;line-height:1.7;margin-top:10px}
#pageContainer .cp-err{color:#b42335;font-size:12px;line-height:1.7;margin-top:8px;overflow-wrap:anywhere}
#pageContainer .cp-tech-form .cp-in[readonly]{background:#f8fafc;color:#667085}
@media(max-width:620px){#pageContainer .cp-tech-form{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:460px){#pageContainer .cp-tech-form{grid-template-columns:minmax(0,1fr)}}
#pageContainer .cp-form-grid .cp-form-item{min-width:0}
#pageContainer .cp-form-grid .form-group{margin:0}
#pageContainer .cp-form-item{display:flex;flex-direction:column;gap:5px;min-width:0}
#pageContainer .cp-form-item>label{font-size:12px;color:#475569;font-weight:600}
#pageContainer .cp-form-item .cp-in{width:100%;box-sizing:border-box;height:34px;padding:0 10px;border:1px solid var(--border);border-radius:6px;background:#fff;font-size:13px;color:#1e293b;outline:none}
#pageContainer .cp-form-item textarea.cp-in{height:auto;min-height:62px;padding:7px 10px;line-height:1.6;resize:none;overflow:auto}
#pageContainer .cp-form-item.cp-span-all{grid-column:1 / -1}
#pageContainer .cp-form-item.cp-span2{grid-column:span 2}
#pageContainer .cp-form-grid>.cp-span-all{grid-column:1 / -1;min-width:0}
#pageContainer .cp-span-all>.cp-form-item{width:100%}
#pageContainer .cp-form-item .cp-in:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(47,111,235,.12)}
#pageContainer .cp-form-item select.cp-in{appearance:none;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%2394a3b8' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat right 10px center}
#pageContainer .cp-modal-foot .btn{height:34px;padding:0 18px;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid transparent;line-height:1}
#pageContainer .cp-modal-foot .btn-ghost{background:#fff;border-color:var(--border);color:#475569}
#pageContainer .cp-modal-foot .btn-ghost:hover{background:#f1f5f9}
#pageContainer .cp-modal-foot .btn-primary{background:var(--primary);border-color:var(--primary);color:#fff}
#pageContainer .cp-modal-foot .btn-primary:hover{filter:brightness(.96)}
#pageContainer .cp-sect{margin-top:14px}
#pageContainer .cp-h{margin:0 0 8px;font-size:13px;font-weight:600;color:#475569}
#pageContainer .cp-pivot{width:100%;border-collapse:collapse;font-size:12px}
#pageContainer .cp-pivot th,#pageContainer .cp-pivot td{border:1px solid var(--border);padding:6px 9px;text-align:right;white-space:nowrap}
#pageContainer .cp-pivot th{background:#f8fafc;color:#5b6673;font-weight:600}
#pageContainer .cp-pivot th:first-child,#pageContainer .cp-pivot td:first-child{text-align:left}
#pageContainer .cp-pivot th.txt,#pageContainer .cp-pivot td.txt{text-align:left}
#pageContainer .cp-pivot th.code,#pageContainer .cp-pivot td.code{text-align:center}
#pageContainer .cp-pivot th.ops,#pageContainer .cp-pivot td.ops{text-align:center}
#pageContainer .cp-pivot th.num,#pageContainer .cp-pivot td.num{text-align:right;font-variant-numeric:tabular-nums}
#pageContainer .cp-empty{padding:30px;text-align:center;color:#94a3b8;font-size:13px}
#pageContainer .cp-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:12px;flex-wrap:wrap}
#pageContainer .cp-tab{appearance:none;border:0;background:transparent;color:#667085;padding:9px 14px;font-size:13px;font-weight:600;cursor:pointer;border-bottom:2px solid transparent}
#pageContainer .cp-tab.active{color:var(--primary);border-bottom-color:var(--primary)}
#pageContainer .cp-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:11px;background:#eef2f7;color:#475569;font-size:11px;font-weight:600;margin:2px 4px 2px 0}
#pageContainer .cp-chip.lv4{background:#fdeaec;color:#b42335}
#pageContainer .cp-chip.lv3{background:#fff4e5;color:#b54708}
#pageContainer .cp-chip.lv2{background:#e8f1fd;color:#1d4ed8}
#pageContainer .cp-multi{position:relative}
#pageContainer .cp-multi-toggle{width:100%;box-sizing:border-box;min-height:34px;height:auto;padding:4px 28px 4px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;font-size:13px;color:#1e293b;cursor:pointer;display:flex;flex-wrap:wrap;gap:4px;align-items:center;line-height:1.5;text-align:left}
#pageContainer .cp-multi-toggle:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(47,111,235,.12)}
#pageContainer .cp-multi-toggle .cp-ph{color:#94a3b8}
#pageContainer .cp-multi-toggle .cp-chip{height:20px;margin:0;cursor:default}
#pageContainer .cp-multi-toggle:after{content:"";position:absolute;right:10px;top:50%;width:8px;height:8px;border-right:1.5px solid #94a3b8;border-bottom:1.5px solid #94a3b8;transform:translateY(-65%) rotate(45deg);pointer-events:none}
#pageContainer .cp-multi-panel{position:absolute;z-index:30;top:calc(100% + 4px);left:0;right:0;background:#fff;border:1px solid var(--border);border-radius:6px;box-shadow:0 8px 22px rgba(15,23,42,.16);max-height:240px;overflow:auto;padding:6px}
#pageContainer .cp-multi-panel[hidden]{display:none}
#pageContainer .cp-multi-opt{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:4px;font-size:13px;color:#334155;cursor:pointer}
#pageContainer .cp-multi-opt:hover{background:#f5f9ff}
#pageContainer .cp-multi-opt input{margin:0}
#pageContainer .cp-group-title{margin:16px 0 8px;padding-left:8px;border-left:3px solid var(--primary);font-size:13px;font-weight:600;color:#334155}
#pageContainer .cp-scope{max-width:220px;white-space:normal}
#pageContainer .cp-multi-opt[hidden]{display:none}
#pageContainer .cp-multi-search{width:100%;box-sizing:border-box;height:32px;padding:0 10px;margin-bottom:6px;border:1px solid var(--border);border-radius:6px;font-size:13px;color:#1e293b;outline:none}
#pageContainer .cp-multi-search:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(47,111,235,.12)}
#pageContainer .cp-multi-add{display:flex;gap:6px;padding:6px 8px;border-top:1px solid var(--border);margin-top:4px}
#pageContainer .cp-multi-add input{flex:1;min-width:0;height:30px;padding:0 8px;border:1px solid var(--border);border-radius:5px;font-size:12px}
#pageContainer .cp-multi-add button{height:30px;padding:0 10px;border:1px solid var(--primary);background:#fff;color:var(--primary);border-radius:5px;font-size:12px;cursor:pointer}
#pageContainer .cp-qcard{border:1px solid var(--border);border-radius:8px;background:#fff;padding:14px 16px;margin-bottom:12px;transition:box-shadow .15s,border-color .15s}
#pageContainer .cp-qcard:hover{border-color:#b7cbe8;box-shadow:0 2px 10px rgba(30,58,138,.08)}
#pageContainer .cp-qcard.is-off{background:#fbfcfe;opacity:.72}
#pageContainer .cp-qcard-hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
#pageContainer .cp-qcard-id{font-family:var(--font-num);font-size:12.5px;font-weight:700;color:var(--primary);background:var(--primary-soft);padding:2px 8px;border-radius:4px}
#pageContainer .cp-qcard-name{font-size:15px;font-weight:600;color:#1e293b;flex:1 1 auto;min-width:0}
#pageContainer .cp-qcard-formula{font-family:var(--font-num);font-size:13.5px;color:#0f172a;background:#f4f8ff;border-left:3px solid var(--primary);border-radius:0 5px 5px 0;padding:9px 12px;margin-bottom:10px;line-height:1.7;word-break:break-word}
#pageContainer .cp-qcard-meta{display:flex;flex-wrap:wrap;gap:6px 20px;font-size:12.5px;color:#475569;margin-bottom:7px}
#pageContainer .cp-qcard-meta b{color:#94a3b8;font-weight:500;margin-right:5px}
#pageContainer .cp-qcard-scope{font-size:12px;color:#64748b;margin-bottom:10px}
#pageContainer .cp-qcard-ops{display:flex;gap:6px;justify-content:flex-end;border-top:1px solid #f1f5f9;padding-top:10px}
#pageContainer .cp-doc-sec{margin-bottom:18px}
#pageContainer .cp-doc-sec:last-child{margin-bottom:0}
#pageContainer .cp-doc-h{display:flex;align-items:center;gap:7px;font-size:13.5px;font-weight:700;color:var(--primary);margin-bottom:9px;padding-bottom:6px;border-bottom:1px solid #eef2f7}
#pageContainer .cp-doc-h span{display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:50%;background:var(--primary);color:#fff;font-size:11px;font-weight:700;flex:none}
#pageContainer .cp-doc-formula{font-family:var(--font-num);font-size:16px;font-weight:600;color:#0f172a;background:#f4f8ff;border:1px solid #d6e4fa;border-radius:6px;padding:14px 16px;margin-bottom:10px;text-align:center;line-height:1.7;word-break:break-word}
#pageContainer .cp-doc-num{display:grid;grid-template-columns:76px 1fr;gap:5px 12px;font-size:12.5px;color:#334155;margin-bottom:10px}
#pageContainer .cp-doc-num dt{color:#94a3b8;font-weight:500}
#pageContainer .cp-doc-num dd{margin:0;word-break:break-word}
#pageContainer .cp-doc-box{background:#fbfcfe;border:1px solid var(--border);border-radius:6px;padding:10px 12px;font-size:12.5px;color:#334155;line-height:1.75;margin-bottom:8px}
#pageContainer .cp-doc-box b{color:#1e293b}
#pageContainer .cp-doc-example{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:10px 12px;font-size:12.5px;color:#166534;line-height:1.75}
#pageContainer .cp-doc-example b{color:#15803d}
#pageContainer .cp-detail-sub{margin:-6px 0 14px;padding-bottom:12px;border-bottom:1px solid #eef2f7;font-family:var(--font-num);font-size:12.5px;color:#94a3b8}
#pageContainer .cp-detail-group{margin-bottom:18px}
#pageContainer .cp-detail-group:last-child{margin-bottom:0}
#pageContainer .cp-detail-group-title{margin-bottom:9px;padding-left:9px;border-left:3px solid var(--primary);font-size:13px;font-weight:600;color:#334155;line-height:1.2}
#pageContainer .cp-qcm-detail{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 28px}
#pageContainer .cp-qcm-detail .di{display:flex;gap:8px;align-items:baseline;min-width:0}
#pageContainer .cp-qcm-detail .di .k{flex:0 0 108px;color:#94a3b8;font-size:12px}
#pageContainer .cp-qcm-detail .di .v{flex:1 1 auto;min-width:0;color:#1f2937;font-size:13px;font-weight:500;word-break:break-word}
@media(max-width:640px){#pageContainer .cp-qcm-detail{grid-template-columns:minmax(0,1fr)}}
`;
  document.head.appendChild(style);

  const TECH_CATEGORY = ['外科手术', '放射治疗', '系统性药物治疗', '介入与微创', '病理与分子诊断', '核医学与影像', '综合支持治疗'];

  /* 适用癌种候选（ICD-10 C00-C97 常见部位 + 目录沿用的全癌种/其他项）。
     支持搜索过滤与自定义补充；分隔统一用顿号。 */
  const CANCER_OPTIONS = [
    '全癌种', 'C00-C14 头颈部', 'C15 食管', 'C16 胃', 'C17 小肠', 'C18-C20 结直肠', 'C21 肛管',
    'C22 肝', 'C23-C24 胆囊及胆道', 'C25 胰腺', 'C26 消化系统其他',
    'C30-C31 鼻腔鼻窦', 'C32 喉', 'C33-C34 肺及支气管', 'C37-C38 胸腺纵隔',
    'C40-C41 骨及关节', 'C43 皮肤黑色素瘤', 'C44 皮肤', 'C47-C49 软组织及周围神经',
    'C50 乳腺', 'C51-C58 女性生殖', 'C53 宫颈', 'C54-C55 子宫体/子宫颈', 'C56 卵巢', 'C57 女性生殖其他',
    'C60-C63 男性生殖', 'C61 前列腺', 'C64-C68 泌尿系统', 'C64 肾', 'C67 膀胱',
    'C69-C72 眼及中枢神经', 'C71 脑', 'C73 甲状腺', 'C74-C75 内分泌',
    'C76 部位不明', 'C77-C79 淋巴/继发', 'C81-C96 血液淋巴', 'C97 多原发',
    '其他（血液肿瘤）', '其他（甲状腺/神经内分泌）'
  ];

  /* 医疗质量核心指标配置：适用科室范围候选（肿瘤专科常见科室，自由补充口径） */
  const QUALITY_DEPTS = ['全部科室', '肿瘤内科', '放射治疗科', '外科（普外/胸外/胃肠外）', '妇科肿瘤科', '头颈肿瘤科', '乳腺外科', '肝胆外科', '泌尿外科', '血液科', '病理科', '医学影像科', '核医学科', '麻醉科', '重症医学科', '营养科', '护理部', '药剂科', '院感科', '医务科'];

  const state = {
    page: 'cap-catalog',
    catalog: { category: 'ALL', enabled: 'ALL', keyword: '' },
    records: { orgCode: '', deptId: '', techId: '', dateStart: '', dateEnd: '' },
    quality: { type: 'ALL', orgScope: 'ALL', deptScope: 'ALL', status: 'ALL', keyword: '' },
    complex: { org: 'ALL', source: 'ALL', dateStart: '', dateEnd: '' }
  };

  function esc(v) { const d = document.createElement('div'); d.textContent = v == null ? '' : String(v); return d.innerHTML; }
  function attr(v) { return esc(v).replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function jsArg(v) { return attr(JSON.stringify(String(v == null ? '' : v)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')); }
  function cancerParts(v) { return String(v || '').split(/[,，、;；\r\n]+/).map(function (s) { return s.trim().replace(/\s+/g, ' '); }).filter(Boolean); }
  function normalizeCancers(v) { return cancerParts(v).join('、'); }
  /* 按用户要求：技术目录增删改查入口对所有身份常显，不做角色门禁。 */
  function isTechAdmin() { return true; }
  function requireTechAdmin() { return true; }
  function n1(v) { return Number(v || 0).toFixed(1); }
  function n2(v) { return Number(v || 0).toFixed(2); }
  function nInt(v) { return Number(v || 0).toLocaleString('zh-CN'); }
  function badge(meta) { return meta ? '<span class="badge ' + meta.cls + '">' + esc(meta.label) + '</span>' : '-'; }
  function bar(ratio, tone) { const w = Math.max(0, Math.min(100, ratio)); return '<div class="cp-bar"><i class="' + (tone || '') + '" style="width:' + w + '%"></i></div>'; }
  function cpToast(m, t) { if (typeof toast === 'function') toast(m, t); }

  function cpModal(title, body, foot, narrow) {
    const mask = document.createElement('div');
    mask.className = 'cp-modal-mask';
    mask.innerHTML = '<div class="cp-modal' + (narrow ? ' narrow' : '') + '"><div class="cp-modal-head"><div class="cp-modal-title">' + esc(title) + '</div><button class="cp-close" aria-label="关闭">×</button></div><div class="cp-modal-body">' + body + '</div>' + (foot ? '<div class="cp-modal-foot">' + foot + '</div>' : '') + '</div>';
    mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
    mask.querySelector('.cp-close').addEventListener('click', function () { mask.remove(); });
    (document.getElementById('pageContainer') || document.body).appendChild(mask);
    return mask;
  }
  function closeCpModals() { document.querySelectorAll('.cp-modal-mask').forEach(function (m) { m.remove(); }); }
  function cpSet(group, key, value) { state[group][key] = value; renderPage(state.page); }

  /* ============ A3 数据层接入（复用 capability-warning-data.js 的证据归集存储）============ */
  function getA3() { return (window.CAWData && window.CAWData.A3) ? window.CAWData.A3 : null; }
  function getCAWData() { return window.CAWData || null; }

  /* ============ 名称解析（页面统一展示名称，底层仍以编码关联） ============ */
  /* 科室编码 → 名称 */
  const DEPT_NAMES = {
    'D-ONC': '肿瘤内科', 'D-SUR': '外科', 'D-RAD': '放射治疗科', 'D-PAT': '病理科',
    'D-MED': '内科', 'D-NUC': '核医学科', 'D-IMG': '医学影像科'
  };
  function deptList() {
    const out = [];
    Object.keys(DEPT_NAMES).forEach(function (k) {
      if (out.indexOf(DEPT_NAMES[k]) < 0) out.push(DEPT_NAMES[k]);
    });
    return out;
  }
  function deptNameOf(id) {
    if (!id) return '—';
    return DEPT_NAMES[id] || String(id);
  }
  function deptIdOf(name) {
    const n = String(name == null ? '' : name).trim();
    if (!n) return '';
    const hit = Object.keys(DEPT_NAMES).filter(function (k) { return DEPT_NAMES[k] === n; })[0];
    return hit || n;
  }
  /* 机构编码 → 名称（走 CAWData 机构主数据，缺失时原值返回） */
  function orgNameOf(code) {
    if (!code) return '—';
    const D = getCAWData();
    if (D && typeof D.orgName === 'function') {
      const n = D.orgName(code);
      if (n && n !== code) return n;
    }
    const hit = ORGS.filter(function (o) { return o.name === code; })[0];
    return hit ? hit.name : String(code);
  }
  function orgCodeOf(name) {
    const n = String(name == null ? '' : name).trim();
    if (!n) return '';
    const D = getCAWData();
    const list = (D && typeof D.orgKeys === 'function') ? D.orgKeys() : [];
    const hit = list.filter(function (o) { return o.name === n || o.orgCode === n; })[0];
    return hit ? hit.orgCode : n;
  }
  /* 技术ID → 名称（先本模块技术目录，再取 A3 技术目录） */
  function techNameOf(id) {
    if (!id) return '—';
    const t = techCatalog.filter(function (x) { return x.techId === id; })[0];
    if (t) return t.name;
    const D = getCAWData();
    const cat = (D && D.A2 && typeof D.A2.list === 'function') ? D.A2.list({}) : [];
    const h = cat.filter(function (x) { return x.techId === id; })[0];
    return h ? h.name : String(id);
  }
  function techIdOf(name) {
    const n = String(name == null ? '' : name).trim();
    if (!n) return '';
    const t = techCatalog.filter(function (x) { return x.name === n || x.techId === n; })[0];
    if (t) return t.techId;
    const D = getCAWData();
    const cat = (D && D.A2 && typeof D.A2.list === 'function') ? D.A2.list({}) : [];
    const h = cat.filter(function (x) { return x.name === n || x.techId === n; })[0];
    return h ? h.techId : n;
  }
  /* 当前查询条件（均为名称）下的开展记录：列表与导出共用同一套谓词 */
  function recordList() {
    const a3 = getA3();
    if (!a3) return [];
    const f = state.records;
    const has = function (s, q) { return !q || String(s == null ? '' : s).indexOf(q) >= 0; };
    return a3.list('tech', {}).filter(function (r) {
      return has(orgNameOf(r.orgCode), f.orgCode) && has(deptNameOf(r.deptId), f.deptId) &&
        has(techNameOf(r.techId), f.techId) && inPeriodRange(r.period, f.dateStart, f.dateEnd);
    });
  }
  /* 将统计周期（如 2026Q1 / 2026H1 / 2026M03 / 2026）换算成起止日期，用于按日期区间筛选 */
  function periodRange(p) {
    const s = String(p == null ? '' : p).trim();
    let m = s.match(/^(\d{4})[-\s]?Q([1-4])$/i);
    if (m) {
      const y = +m[1], q = +m[2], sm = (q - 1) * 3;
      const st = new Date(y, sm, 1), en = new Date(y, sm + 3, 0);
      return { start: fmtDate(st), end: fmtDate(en) };
    }
    m = s.match(/^(\d{4})[-\s]?H([12])$/i);
    if (m) {
      const y = +m[1], h = +m[2];
      return h === 1 ? { start: y + '-01-01', end: y + '-06-30' } : { start: y + '-07-01', end: y + '-12-31' };
    }
    m = s.match(/^(\d{4})[-\s]?M(\d{1,2})$/i);
    if (m) {
      const y = +m[1], mo = +m[2] - 1;
      return { start: fmtDate(new Date(y, mo, 1)), end: fmtDate(new Date(y, mo + 1, 0)) };
    }
    m = s.match(/^(\d{4})$/);
    if (m) { const y = +m[1]; return { start: y + '-01-01', end: y + '-12-31' }; }
    return null;
  }
  function fmtDate(d) {
    const p2 = function (n) { return String(n).length < 2 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  /* 周期是否落在所选日期区间内（区间为空则该边不限制） */
  function inPeriodRange(period, start, end) {
    if (!start && !end) return true;
    const rg = periodRange(period);
    if (!rg) return false;
    if (start && rg.end < start) return false;
    if (end && rg.start > end) return false;
    return true;
  }

  function cpDownload(name, content, mime) {
    try {
      var blob = new Blob([content], { type: (mime || 'text/plain') + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 0);
      return true;
    } catch (e) { return false; }
  }
  /* 技术开展记录表单字段定义（对应用户字段清单，逐项落库） */
  /* 数据来源由系统自动判定，用户不可填写：
     手动上传 = 页面手工新增的记录；全民平台 = 全民健康信息平台同步导入的记录 */
  var RECORD_SOURCES = ['手动上传', '全民平台'];
  function autoSource() { return RECORD_SOURCES[0]; }
  /* 旧数据来源迁移：历史值不在两种途径内时归为手动上传（CAWData 后加载，故延迟到首次渲染执行） */
  var sourceMigrated = false;
  function ensureSourceMigrated() {
    if (sourceMigrated) return;
    sourceMigrated = true;
    try {
      const a3 = getA3();
      if (!a3) return;
      a3.list('tech', {}).forEach(function (r) {
        if (RECORD_SOURCES.indexOf(String(r.source || '').trim()) >= 0) return;
        const rec = Object.assign({}, r, { source: autoSource() });
        delete rec._id;
        a3.update('tech', r._id, rec);
      });
    } catch (e) {}
  }
  /* 统计周期：表单用日期选择器，保存时按所属季度落库 */
  function periodOfDate(dateStr) {
    const m = String(dateStr || '').match(/^(\d{4})-(\d{2})/);
    if (!m) return '';
    const y = +m[1], mo = +m[2];
    if (mo < 1 || mo > 12) return '';
    return y + 'Q' + (Math.floor((mo - 1) / 3) + 1);
  }
  function periodStartDate(p) { const r = periodRange(p); return r ? r.start : ''; }
  var RECORD_FIELDS = [
    ['orgCode', '机构名称', 'org', ''], ['deptId', '科室名称', 'dept', '如 肿瘤内科'],
    ['techId', '技术名称', 'tech', '须存在于技术目录'], ['period', '统计周期', 'period', '如 2026Q1'],
    ['caseCount', '开展例数', 'number', ''], ['complicationCount', '并发症发生例数', 'number', ''],
    ['complicationTypes', '并发症类型', 'text', '多个用逗号分隔'],
    ['operatorTitles', '技术操作者职称分布', 'text', '如 正高2/副高4/主治3']
  ];

  /* ============ 机构清单（江西口径） ============ */
  const ORGS = [
    { name: '江西省肿瘤医院', city: '南昌市', level: '三级甲等', type: '肿瘤专科', beds: 1500 },
    { name: '南昌大学第一附属医院', city: '南昌市', level: '三级甲等', type: '综合', beds: 3800 },
    { name: '南昌大学第二附属医院', city: '南昌市', level: '三级甲等', type: '综合', beds: 3200 },
    { name: '赣州市人民医院', city: '赣州市', level: '三级甲等', type: '综合', beds: 2600 },
    { name: '九江市第一人民医院', city: '九江市', level: '三级甲等', type: '综合', beds: 2200 },
    { name: '上饶市人民医院', city: '上饶市', level: '三级甲等', type: '综合', beds: 1800 },
    { name: '宜春市人民医院', city: '宜春市', level: '三级乙等', type: '综合', beds: 1400 },
    { name: '吉安市中心人民医院', city: '吉安市', level: '三级甲等', type: '综合', beds: 1700 },
    { name: '抚州市第一人民医院', city: '抚州市', level: '三级乙等', type: '综合', beds: 1200 },
    { name: '萍乡市人民医院', city: '萍乡市', level: '三级乙等', type: '综合', beds: 1100 }
  ];

  /* ============ 1. 肿瘤诊疗技术目录 ============
   * 字段（管理员维护，最小可用）：
   *   techId      技术ID
   *   name       名称
   *   category   分类
   *   code       ICD-9-CM-3 编码
   *   highDifficulty 是否高难度（true/false）
   *   enabled    启用状态（true=启用 / false=停用）
   *   cancers    适用癌种（统一用顿号分隔的字符串）
   *   includedAt 纳入能力评估体系时间
   * 注：techRecords 通过 techCode 关联本目录（沿用既有机构技术开展记录口径）。 */
  const techCatalog = [
    { techId: 'ONC-SUR-001', name: '胸腔镜下肺叶切除+系统性淋巴结清扫', category: '外科手术', code: 'ICD-9-CM-3 32.41', highDifficulty: true, enabled: true, cancers: 'C34 肺', includedAt: '2026-01-01' },
    { techId: 'ONC-SUR-002', name: '腹腔镜辅助根治性全胃切除+D2淋巴结清扫', category: '外科手术', code: 'ICD-9-CM-3 43.99', highDifficulty: true, enabled: true, cancers: 'C16 胃', includedAt: '2026-01-01' },
    { techId: 'ONC-SUR-003', name: '腹腔镜低位直肠癌根治术（保肛）', category: '外科手术', code: 'ICD-9-CM-3 48.63', highDifficulty: true, enabled: true, cancers: 'C20 直肠', includedAt: '2026-01-01' },
    { techId: 'ONC-SUR-004', name: '肝段/半肝切除术（含解剖性肝切除）', category: '外科手术', code: 'ICD-9-CM-3 50.3', highDifficulty: true, enabled: true, cancers: 'C22 肝', includedAt: '2026-01-01' },
    { techId: 'ONC-SUR-005', name: '乳腺癌改良根治术+前哨淋巴结活检', category: '外科手术', code: 'ICD-9-CM-3 85.43', highDifficulty: false, enabled: true, cancers: 'C50 乳腺', includedAt: '2026-01-01' },
    { techId: 'ONC-RAD-001', name: '调强放射治疗（IMRT）', category: '放射治疗', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺、C53 宫颈、C15 食管', includedAt: '2026-01-01' },
    { techId: 'ONC-RAD-002', name: '立体定向放射治疗（SBRT/SRS）', category: '放射治疗', code: '', highDifficulty: true, enabled: false, cancers: 'C34 肺、C22 肝', includedAt: '2026-01-01' },
    { techId: 'ONC-RAD-003', name: '后装腔内近距离治疗', category: '放射治疗', code: '', highDifficulty: false, enabled: false, cancers: 'C53 宫颈', includedAt: '2026-01-01' },
    { techId: 'ONC-DRG-001', name: '靶向治疗（基于基因检测的精准用药）', category: '系统性药物治疗', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺、C18-C20 结直肠、C50 乳腺', includedAt: '2026-01-01' },
    { techId: 'ONC-DRG-002', name: '免疫检查点抑制剂治疗', category: '系统性药物治疗', code: '', highDifficulty: false, enabled: false, cancers: 'C34 肺、C22 肝、C16 胃', includedAt: '2026-01-01' },
    { techId: 'ONC-DRG-003', name: 'CAR-T 细胞治疗', category: '系统性药物治疗', code: '', highDifficulty: true, enabled: false, cancers: '其他（血液肿瘤）', includedAt: '2026-01-01' },
    { techId: 'ONC-INT-001', name: '经导管肝动脉化疗栓塞术（TACE）', category: '介入与微创', code: '', highDifficulty: false, enabled: false, cancers: 'C22 肝', includedAt: '2026-01-01' },
    { techId: 'ONC-INT-002', name: '影像引导下经皮消融治疗（射频/微波）', category: '介入与微创', code: '', highDifficulty: true, enabled: false, cancers: 'C22 肝、C34 肺', includedAt: '2026-01-01' },
    { techId: 'ONC-PAT-001', name: '免疫组化辅助病理诊断', category: '病理与分子诊断', code: '', highDifficulty: false, enabled: false, cancers: '全癌种', includedAt: '2026-01-01' },
    { techId: 'ONC-PAT-002', name: '高通量测序（NGS）肿瘤基因检测', category: '病理与分子诊断', code: '', highDifficulty: true, enabled: false, cancers: '全癌种', includedAt: '2026-01-01' },
    { techId: 'ONC-NUC-001', name: '放射性核素治疗（¹³¹I、¹⁷⁷Lu 等）', category: '核医学与影像', code: '', highDifficulty: true, enabled: false, cancers: '其他（甲状腺/神经内分泌）', includedAt: '2026-01-01' },
    { techId: 'ONC-NUC-002', name: 'PET/CT 肿瘤显像', category: '核医学与影像', code: '', highDifficulty: false, enabled: false, cancers: '全癌种', includedAt: '2026-01-01' },
    { techId: 'ONC-SUP-001', name: '肿瘤患者营养支持与全程管理', category: '综合支持治疗', code: '', highDifficulty: false, enabled: false, cancers: '全癌种', includedAt: '2026-01-01' },
    { techId: 'ONC-SUP-002', name: '癌痛规范化治疗（三阶梯+阿片类管理）', category: '综合支持治疗', code: '', highDifficulty: false, enabled: false, cancers: '全癌种', includedAt: '2026-01-01' }
  ];

  /* 仅用于生成示例开展量的系数，不代表真实机构能力或开展权限。 */
  const ORG_VOL = { '江西省肿瘤医院': 1.55, '南昌大学第一附属医院': 1.0, '南昌大学第二附属医院': 0.95 };
  const ORG_CAP = {
    '江西省肿瘤医院': 1.00, '南昌大学第一附属医院': 0.93, '南昌大学第二附属医院': 0.87,
    '赣州市人民医院': 0.76, '九江市第一人民医院': 0.70, '上饶市人民医院': 0.64,
    '宜春市人民医院': 0.53, '吉安市中心人民医院': 0.66, '抚州市第一人民医院': 0.47, '萍乡市人民医院': 0.44
  };

  /* ============ 2. 机构技术开展记录 ============ */
  const techRecords = [];
  (function buildRecords() {
    const active = techCatalog.filter(function (t) { return t.enabled; });
    ORGS.forEach(function (org, oi) {
      const c = ORG_CAP[org.name];
      active.forEach(function (t, ti) {
        /* 20只是示例比较值，不是技术开展的监管下限。 */
        const minCase = 20;
        const seed = (oi * 7 + ti * 13) % 11;
        const volume = Math.max(1, Math.round(minCase * c * (ORG_VOL[org.name] || 1) * (1.62 + seed * 0.085)));
        const reach = volume >= minCase;
        techRecords.push({
          id: 'TR-' + EVAL_YEAR + '-' + String(techRecords.length + 1).padStart(4, '0'),
          org: org.name, city: org.city, techCode: t.techId, techName: t.name, category: t.category,
          year: EVAL_YEAR, volume, minCase: minCase, reach,
          certified: '示例：未核验',
          teamSize: Math.max(2, Math.round(c * 12 + (seed % 3))),
          firstDate: '2019-0' + (1 + (seed % 8)) + '-1' + (seed % 9),
          lastAudit: EVAL_YEAR + '-0' + (3 + (seed % 6)) + '-1' + (seed % 8),
          note: '程序生成的示例开展量，不用于判断实际开展、手术分级、限制类属性或术者授权。'
        });
      });
    });
  })();

  /* ============ 3. 医疗质量核心指标明细 ============ */
  const QUALITY_DOMAIN = {
    SAFETY: '围手术期安全',
    PROCESS: '规范诊疗过程',
    OUTCOME: '治疗结果',
    EFFICIENCY: '效率与负担'
  };
  /* 指标定义：方向 lower=越低越好 / higher=越高越好 */
  const qualityDefs = [
    { code: 'MQ-001', name: '围手术期死亡率（术后30天内）', domain: 'SAFETY', unit: '%', dir: 'lower', target: 1.0, alert: 2.0, source: '病案首页+死亡登记关联', formula: '术后30天内死亡例数 / 同期肿瘤手术例数',
      exclusions: '排除入院24小时内死亡、非肿瘤手术、单纯活检或探查术、门诊手术', calcExample: '某季度肿瘤手术 200 例，术后30天内死亡 3 例，指标值 = 3 ÷ 200 × 100% = 1.5%' },
    { code: 'MQ-002', name: '术后严重并发症率（Clavien-Dindo≥III级）', domain: 'SAFETY', unit: '%', dir: 'lower', target: 5.0, alert: 9.0, source: '手术记录+并发症登记', formula: 'III级及以上并发症例数 / 同期手术例数',
      exclusions: '排除 Clavien-Dindo I-II 级并发症、术前已存在的器官功能障碍', calcExample: '某季度手术 200 例，发生 III 级及以上并发症 8 例，指标值 = 8 ÷ 200 × 100% = 4.0%' },
    { code: 'MQ-003', name: '非计划再次手术率', domain: 'SAFETY', unit: '%', dir: 'lower', target: 1.5, alert: 3.0, source: '手术明细', formula: '同一住院期间非计划再手术例数 / 手术例数',
      exclusions: '排除计划内分期手术（如分期切除、二次探查）、因病理结果需补充的根治性手术', calcExample: '某季度手术 200 例，同一住院期间非计划再手术 2 例，指标值 = 2 ÷ 200 × 100% = 1.0%' },
    { code: 'MQ-004', name: '术后30天非计划再入院率', domain: 'SAFETY', unit: '%', dir: 'lower', target: 4.0, alert: 7.5, source: '住院流水', formula: '出院30天内非计划再入院例数 / 出院手术例数',
      exclusions: '排除计划内再入院（如按疗程化疗、放疗、择期补充手术）、非本病相关再入院', calcExample: '某季度出院手术患者 200 例，30天内非计划再入院 6 例，指标值 = 6 ÷ 200 × 100% = 3.0%' },
    { code: 'MQ-005', name: '治疗前病理确诊率', domain: 'PROCESS', unit: '%', dir: 'higher', target: 92.0, alert: 85.0, source: '病理报告+治疗记录时序', formula: '治疗前取得病理诊断例数 / 抗肿瘤治疗例数',
      exclusions: '排除无需病理即可诊断的临床诊断病例、治疗前已在外院取得病理者（需提供报告）', calcExample: '某季度抗肿瘤治疗 150 例，其中治疗前取得病理诊断 141 例，指标值 = 141 ÷ 150 × 100% = 94.0%' },
    { code: 'MQ-006', name: '临床分期完整登记率', domain: 'PROCESS', unit: '%', dir: 'higher', target: 95.0, alert: 88.0, source: '报告卡分期字段', formula: 'TNM分期完整例数 / 新发病例数',
      exclusions: '排除无法分期病例（如仅对症支持、诊断即死亡）、病理类型不适用 TNM 者', calcExample: '某季度新发病例 400 例，TNM 分期登记完整 386 例，指标值 = 386 ÷ 400 × 100% = 96.5%' },
    { code: 'MQ-007', name: 'MDT 多学科会诊覆盖率（III-IV期）', domain: 'PROCESS', unit: '%', dir: 'higher', target: 80.0, alert: 60.0, source: 'MDT会诊记录', formula: 'III-IV期经MDT讨论例数 / III-IV期新发例数',
      exclusions: '排除 III-IV 期但拒绝治疗或自动出院者、MDT 前已死亡者', calcExample: '某季度 III-IV 期新发 100 例，经 MDT 讨论 85 例，指标值 = 85 ÷ 100 × 100% = 85.0%' },
    { code: 'MQ-008', name: '靶向用药前基因检测率', domain: 'PROCESS', unit: '%', dir: 'higher', target: 95.0, alert: 85.0, source: '医嘱+分子病理报告', formula: '用药前完成检测例数 / 靶向治疗例数',
      exclusions: '排除无可用检测靶点且说明书不要求检测的靶向药病例、外院已完成检测且报告可查者', calcExample: '某季度靶向治疗 80 例，用药前完成基因检测 78 例，指标值 = 78 ÷ 80 × 100% = 97.5%' },
    { code: 'MQ-009', name: '疼痛评估率（住院肿瘤患者）', domain: 'PROCESS', unit: '%', dir: 'higher', target: 90.0, alert: 75.0, source: '护理评估记录', formula: '完成疼痛评估例数 / 住院肿瘤患者数',
      exclusions: '排除住院不足24小时者、入院即转出或死亡者', calcExample: '某季度住院肿瘤患者 500 例，完成疼痛评估 460 例，指标值 = 460 ÷ 500 × 100% = 92.0%' },
    { code: 'MQ-010', name: '营养风险筛查率', domain: 'PROCESS', unit: '%', dir: 'higher', target: 85.0, alert: 70.0, source: 'PG-SGA/NRS2002 记录', formula: '完成筛查例数 / 住院肿瘤患者数',
      exclusions: '排除住院不足24小时者、儿科患者（使用儿科专用量表）', calcExample: '某季度住院肿瘤患者 500 例，完成营养风险筛查 440 例，指标值 = 440 ÷ 500 × 100% = 88.0%' },
    { code: 'MQ-011', name: 'R0 切除率（根治性手术）', domain: 'OUTCOME', unit: '%', dir: 'higher', target: 90.0, alert: 82.0, source: '病理切缘报告', formula: '切缘阴性例数 / 根治术例数',
      exclusions: '排除姑息性切除、R2 切除（肉眼残留）、未送检切缘的病例', calcExample: '某季度根治性手术 120 例，切缘阴性 111 例，指标值 = 111 ÷ 120 × 100% = 92.5%' },
    { code: 'MQ-012', name: '淋巴结清扫达标率', domain: 'OUTCOME', unit: '%', dir: 'higher', target: 85.0, alert: 72.0, source: '病理淋巴结计数', formula: '清扫数达指南要求例数 / 相应术式例数',
      exclusions: '排除未行淋巴结清扫的术式（如早期内镜下切除）、新辅助治疗后病理完全缓解病例', calcExample: '某季度应清扫术式 100 例，清扫数目达指南要求 88 例，指标值 = 88 ÷ 100 × 100% = 88.0%' },
    { code: 'MQ-013', name: '放疗计划一次通过率', domain: 'OUTCOME', unit: '%', dir: 'higher', target: 90.0, alert: 80.0, source: '放疗TPS+物理师复核', formula: '首次复核通过计划数 / 计划总数',
      exclusions: '排除因患者体位变化、病情变化重新定位的计划', calcExample: '某季度放疗计划 200 例，首次物理复核通过 184 例，指标值 = 184 ÷ 200 × 100% = 92.0%' },
    { code: 'MQ-014', name: '平均住院日（肿瘤手术）', domain: 'EFFICIENCY', unit: '日', dir: 'lower', target: 12.0, alert: 16.0, source: '住院流水', formula: '手术病例住院日合计 / 手术例数',
      exclusions: '排除非计划再入院、住院期间死亡病例、转院或自动出院病例', calcExample: '某季度手术 200 例，住院日合计 2300 日，指标值 = 2300 ÷ 200 = 11.5 日' },
    { code: 'MQ-015', name: '术前平均住院日', domain: 'EFFICIENCY', unit: '日', dir: 'lower', target: 3.0, alert: 5.0, source: '住院流水', formula: '入院至手术日合计 / 手术例数',
      exclusions: '排除入院前已完成术前检查者、需术前新辅助治疗或纠正合并症者', calcExample: '某季度手术 200 例，入院至手术日合计 500 日，指标值 = 500 ÷ 200 = 2.5 日' },
    { code: 'MQ-016', name: '抗菌药物治疗前病原学送检率', domain: 'EFFICIENCY', unit: '%', dir: 'higher', target: 60.0, alert: 45.0, source: '医嘱+微生物检验', formula: '送检例数 / 抗菌药物治疗例数',
      exclusions: '排除预防性使用抗菌药物（如术前30分钟给药）、局部外用抗菌药物', calcExample: '某季度治疗性使用抗菌药物 150 例，用药前送检 96 例，指标值 = 96 ÷ 150 × 100% = 64.0%' }
  ];

  /* ============ 医疗质量核心指标 · 口径配置数据层 ============
   * 一条记录 = 一个考核指标的口径定义（不存各机构实测值）。
   * 数据落 localStorage，首次进入用 qualityDefs（16 条）播种。 */
  const QUALITY_LS_KEY = 'jx.cap.quality.v2';
  const STAT_METHOD = { RATIO: '比例', AVERAGE: '均值', COUNT: '计数' };
  const PERIODICITY = ['月', '季度', '年'];
  const DATE_ATTR = ['手术日期', '出院日期', '入院日期', '首次治疗日期', '病理确诊日期', '死亡日期', '上报日期'];
  const COMPARE_MODE = { NONE: '不设基准', GTE: '≥', LTE: '≤', RANGE: '区间' };
  const QUALITY_STATUS = { ENABLED: '启用', DISABLED: '停用' };
  const SOURCE_SYSTEMS = ['病案首页', 'HIS', 'EMR', '手术记录', '病理系统', '检验系统', '影像系统', '放疗系统', '死亡登记', '肿瘤登记系统', '随访系统'];

  function loadQuality() {
    try { const v = localStorage.getItem(QUALITY_LS_KEY); if (v) return JSON.parse(v); } catch (e) {}
    return null;
  }
  function persistQuality() { try { localStorage.setItem(QUALITY_LS_KEY, JSON.stringify(qualityIndicators)); } catch (e) {} }
  function seedQuality() {
    return qualityDefs.map(function (def) {
      return {
        indicatorId: def.code,
        indicatorName: def.name,
        type: def.domain,
        basis: '',
        applicableOrgs: ['全部'],
        applicableDepts: ['全部科室'],
        applicableCancers: ['全部癌种'],
        statMethod: def.unit === '日' ? 'AVERAGE' : 'RATIO',
        unit: def.unit,
        caliber: '',
        numerator: def.formula.indexOf('/') >= 0 ? def.formula.split('/')[0].trim() : '',
        denominator: def.formula.indexOf('/') >= 0 ? def.formula.split('/')[1].trim() : '',
        windowNote: '',
        formula: def.formula,
        exclusions: def.exclusions || '',
        calcExample: def.calcExample || '',
        sourceSystem: String(def.source || '').split(/[+＋、,，;；]/).filter(Boolean),
        periodicity: '季度',
        dateAttr: '手术日期',
        compareMode: def.dir === 'lower' ? 'LTE' : 'GTE',
        baselineMin: def.target,
        baselineMax: '',
        baselineBasis: '',
        caliberVersion: 'V2026.1',
        effectiveDate: '',
        status: 'ENABLED'
      };
    });
  }
  function migrateQualityRecord(r) {
    if (!r) return r;
    if (typeof r.applicableDepts === 'string') r.applicableDepts = r.applicableDepts ? [r.applicableDepts] : ['全部科室'];
    if (!Array.isArray(r.applicableDepts)) r.applicableDepts = ['全部科室'];
    if (!Array.isArray(r.applicableOrgs)) r.applicableOrgs = ['全部'];
    if (!Array.isArray(r.applicableCancers)) r.applicableCancers = ['全部癌种'];
    if (!r.statMethod) r.statMethod = r.unit === '日' ? 'AVERAGE' : 'RATIO';
    if (r.caliber == null) r.caliber = '';
    if (r.windowNote == null) r.windowNote = '';
    if (r.basis == null) r.basis = '';
    if (r.baselineBasis == null) r.baselineBasis = '';
    if (r.baselineMin == null) r.baselineMin = r.baseline == null ? '' : r.baseline;
    if (r.baselineMax == null) r.baselineMax = '';
    if (!r.compareMode) r.compareMode = (r.dir === 'lower' ? 'LTE' : 'GTE');
    if (!r.periodicity) r.periodicity = '季度';
    if (!r.dateAttr) r.dateAttr = '手术日期';
    if (!r.caliberVersion) r.caliberVersion = r.formulaVersion || 'V2026.1';
    if (r.effectiveDate == null) r.effectiveDate = '';
    if (!r.status) r.status = 'ENABLED';
    if (!r.numerator && r.formula && r.formula.indexOf('/') >= 0) r.numerator = r.formula.split('/')[0].trim();
    if (!r.denominator && r.formula && r.formula.indexOf('/') >= 0) r.denominator = r.formula.split('/')[1].trim();
    if (!Array.isArray(r.sourceSystem)) r.sourceSystem = String(r.sourceSystem || '').split(/[+＋、,，;；]/).filter(Boolean);
    if (r.exclusions == null) r.exclusions = '';
    if (r.calcExample == null) r.calcExample = '';
    return r;
  }
  let qualityIndicators = loadQuality();
  if (!qualityIndicators) { qualityIndicators = seedQuality(); persistQuality(); }
  else { qualityIndicators = qualityIndicators.map(migrateQualityRecord); }

  /* 指标编码自动生成：MQ-001、MQ-002…（取现有最大流水号 +1） */
  function nextIndicatorId() {
    let max = 0;
    qualityIndicators.forEach(function (r) {
      const m = /^MQ-(\d+)$/.exec(String(r.indicatorId || ''));
      if (m) max = Math.max(max, Number(m[1]));
    });
    return 'MQ-' + String(max + 1).padStart(3, '0');
  }
  /* 口径版本自动生成：新增指标从其首版 V<年>.1 起；编辑保留原版本（改口径应另立新记录） */
  function nextCaliberVersion() {
    return 'V' + new Date().getFullYear() + '.1';
  }
  function qualityOrgLabel(code) { return code === '全部' ? '全部机构（全省通用）' : (code === 'ALL' ? '全部' : orgNameOf(code)); }
  function qText(v) { return Array.isArray(v) ? v.join('、') : (v == null ? '' : String(v)); }
  function compareText(r) {
    const m = r.compareMode || 'NONE';
    if (m === 'NONE') return '不设基准';
    const u = r.unit ? (r.unit === '%' ? '%' : ' ' + r.unit) : '';
    const lo = (r.baselineMin === '' || r.baselineMin == null) ? '—' : r.baselineMin + u;
    const hi = (r.baselineMax === '' || r.baselineMax == null) ? '—' : r.baselineMax + u;
    if (m === 'RANGE') return lo + ' ~ ' + hi;
    if (m === 'GTE') return '≥ ' + lo;
    if (m === 'LTE') return '≤ ' + lo;
    return '不设基准';
  }
  /* ============ 3. 医疗质量核心指标（考核指标口径配置） ============
   * 省级质控中心维护的「考核指标口径书」：不录机构实测值，只定口径。 */

  /* ============ 4. 疑难病例收治特征库 ============ */
  const COMPLEX_FACTOR = {
    STAGE_LATE: { label: 'IV期/晚期转诊', weight: 1.6, note: '初诊即IV期或外院治疗失败后转入' },
    MULTI_PRIMARY: { label: '多原发癌', weight: 1.8, note: '同一患者两个及以上独立原发肿瘤' },
    RARE: { label: '罕见病理类型', weight: 1.9, note: '发病率低、诊疗路径不明确' },
    RECUR: { label: '复发转移再治疗', weight: 1.5, note: '术后复发或远处转移需再次系统治疗' },
    COMORBID: { label: '重度合并症', weight: 1.7, note: 'ASA≥III级、心肺肝肾功能不全或器官移植后' },
    ELDERLY: { label: '高龄（≥80岁）', weight: 1.4, note: '合并衰弱、器官储备下降' },
    SALVAGE: { label: '挽救性手术/再次手术', weight: 2.0, note: '放化疗后瘢痕区手术或复杂重建' },
    MULTI_ORGAN: { label: '联合多器官切除', weight: 1.9, note: '一次手术涉及两个及以上器官切除' }
  };
  const complexCases = [
    { id: 'CX-2025-00871', org: '江西省肿瘤医院', city: '南昌市', sex: '男', age: 67, dx: 'C34.1 左肺上叶鳞癌 IIIB 期 + C16.2 胃体腺癌 II 期', factors: ['MULTI_PRIMARY', 'STAGE_LATE', 'COMORBID'], asa: 'III级', tech: 'ONC-SUR-001', mdt: '胸外科/胃肠外科/放疗科/病理科/影像科 5 学科', los: 28, icu: 3, outcome: '同期分站手术，术后 R0，无 III 级以上并发症', referredFrom: '宜春市人民医院', note: '双原发癌手术顺序与放疗介入时机由 MDT 三次讨论确定。' },
    { id: 'CX-2025-00844', org: '南昌大学第一附属医院', city: '南昌市', sex: '女', age: 54, dx: 'C22.0 肝细胞癌 复发（首次切除后 26 个月）伴门静脉癌栓', factors: ['RECUR', 'STAGE_LATE', 'SALVAGE'], asa: 'III级', tech: 'ONC-INT-002', mdt: '肝胆外科/介入科/肿瘤内科/影像科 4 学科', los: 21, icu: 2, outcome: '消融+TACE 联合，靶免转化治疗后部分缓解', referredFrom: '九江市第一人民医院', note: '癌栓分型 Vp3，不宜再次切除，转为局部治疗+系统治疗。' },
    { id: 'CX-2025-00812', org: '江西省肿瘤医院', city: '南昌市', sex: '女', age: 39, dx: 'C53.9 宫颈小细胞神经内分泌癌 IIIC1 期', factors: ['RARE', 'STAGE_LATE'], asa: 'II级', tech: 'ONC-RAD-003', mdt: '妇瘤科/放疗科/病理科/核医学科 4 学科', los: 34, icu: 0, outcome: '同步放化疗+后装，治疗结束评估完全缓解', referredFrom: '赣州市人民医院', note: '罕见病理类型，病理科加做 5 项免疫组化并送省级会诊确认。' },
    { id: 'CX-2025-00790', org: '南昌大学第二附属医院', city: '南昌市', sex: '男', age: 82, dx: 'C18.7 乙状结肠癌 III 期，合并冠心病 PCI 术后、慢性肾功能不全 III 期', factors: ['ELDERLY', 'COMORBID'], asa: 'III级', tech: 'ONC-SUR-003', mdt: '结直肠外科/心内科/肾内科/麻醉科/营养科 5 学科', los: 24, icu: 4, outcome: '腹腔镜手术顺利，术后急性肾损伤经处理恢复', referredFrom: '本院门诊', note: '高龄+多器官功能不全，术前完成心肺功能与衰弱评估。' },
    { id: 'CX-2025-00763', org: '赣州市人民医院', city: '赣州市', sex: '男', age: 61, dx: 'C15.5 食管下段癌 放化疗后局部残留', factors: ['SALVAGE', 'RECUR'], asa: 'III级', tech: 'ONC-SUR-006', mdt: '胸外科/放疗科/肿瘤内科 3 学科', los: 31, icu: 5, outcome: '挽救性食管切除+胃代食管，术后吻合口漏经引流愈合', referredFrom: '本院放疗科', note: '放疗后瘢痕区手术难度显著增加，术后并发症在预期范围内。' },
    { id: 'CX-2025-00741', org: '江西省肿瘤医院', city: '南昌市', sex: '女', age: 48, dx: 'C50.4 右乳浸润性癌 IV 期（肝、骨转移）新辅助后降期', factors: ['STAGE_LATE', 'RECUR'], asa: 'II级', tech: 'ONC-DRG-001', mdt: '乳腺科/肿瘤内科/放疗科/介入科 4 学科', los: 12, icu: 0, outcome: '靶向+化疗后原发灶降期，行姑息性局部治疗', referredFrom: '上饶市人民医院', note: 'HER2 阳性，双靶治疗方案经 MDT 与药事共同确认。' },
    { id: 'CX-2025-00718', org: '九江市第一人民医院', city: '九江市', sex: '男', age: 58, dx: 'C22.9 肝癌侵犯右侧膈肌及右肾上腺', factors: ['MULTI_ORGAN', 'STAGE_LATE'], asa: 'III级', tech: 'ONC-SUR-004', mdt: '肝胆外科/泌尿外科/胸外科/麻醉科 4 学科', los: 26, icu: 4, outcome: '联合右半肝+膈肌部分+肾上腺切除，膈肌补片修补', referredFrom: '本院', note: '联合多器官切除，术中出血 1200ml，输血 4U。' },
    { id: 'CX-2025-00695', org: '吉安市中心人民医院', city: '吉安市', sex: '女', age: 73, dx: 'C16.0 胃食管结合部癌 III 期，合并糖尿病、重度营养不良（PG-SGA 12 分）', factors: ['COMORBID', 'ELDERLY'], asa: 'III级', tech: 'ONC-SUR-002', mdt: '胃肠外科/内分泌科/营养科/麻醉科 4 学科', los: 29, icu: 2, outcome: '术前营养支持 10 天后手术，术后无吻合口相关并发症', referredFrom: '本院', note: '术前营养干预使白蛋白由 28g/L 升至 35g/L 后方手术。' },
    { id: 'CX-2025-00672', org: '南昌大学第一附属医院', city: '南昌市', sex: '男', age: 44, dx: '腹膜后去分化脂肪样脂肪肉瘤（罕见），累及下腔静脉', factors: ['RARE', 'MULTI_ORGAN', 'SALVAGE'], asa: 'IV级', tech: 'ONC-SUR-004', mdt: '普外科/血管外科/骨软组织肿瘤科/病理科/麻醉科 5 学科', los: 42, icu: 9, outcome: '联合下腔静脉人工血管置换，术后恢复出院', referredFrom: '抚州市第一人民医院', note: '本年度全省难度最高病例，术中体外循环团队待命。' },
    { id: 'CX-2025-00650', org: '上饶市人民医院', city: '上饶市', sex: '女', age: 66, dx: 'C34.3 右肺下叶腺癌 术后 3 年脑单转移', factors: ['RECUR'], asa: 'II级', tech: 'ONC-RAD-002', mdt: '肿瘤内科/放疗科/神经外科 3 学科', los: 9, icu: 0, outcome: 'SRS 治疗后 3 个月复查病灶缩小', referredFrom: '本院', note: '病例示例：SRS治疗记录，不据此判定限制类属性或开展授权。' }
  ];

  /* 疑难收治特征汇总（按机构） */
  function complexProfile(orgName) {
    const list = complexCases.filter(function (c) { return c.org === orgName; });
    const factorAgg = {};
    list.forEach(function (c) { c.factors.forEach(function (f) { factorAgg[f] = (factorAgg[f] || 0) + 1; }); });
    const referredIn = list.filter(function (c) { return c.referredFrom && c.referredFrom.indexOf('本院') < 0; }).length;
    return { list, factorAgg, referredIn, avgLos: list.length ? list.reduce(function (a, c) { return a + c.los; }, 0) / list.length : 0 };
  }

  /* 疑难病例收治特征记录台账：一条疑难杂症 = 一条记录（个案事实表），
   *   与「机构技术开展记录」共用 window.CAWData.A3 存储，避免同一实体两套事实来源。
   * 个案模型原则：个案上只有事实，没有例数/占比——四级手术、MDT讨论、外转回流
   *   均为「是/否」；严重度记客观临床分期；疑难判定挂具体特征（复用本模块判定
   *   规则 COMPLEX_FACTOR 的 8 项）；统计周期由收治日期派生，不单独填写；
   *   来源仅两个受控值（手动上传 / 全民平台），由录入入口带入、表单不可填；
   *   机构×周期的占比、CMI 均值、罕见癌种数由评分引擎 A4 从个案即时聚合。 */
  const COMPLEX_FIELDS = [['featureId', '特征记录ID'], ['orgCode', '机构编码'],
    ['patientName', '患者姓名'], ['patientId', '病案号'],
    ['sex', '性别'], ['age', '年龄'], ['admitDate', '收治日期'],
    ['icd10', '诊断编码'], ['diagnosis', '诊断名称'], ['stage', '临床分期'],
    ['factors', '疑难特征'], ['isLevel4', '四级手术'], ['isMdt', 'MDT讨论'],
    ['isReferredBack', '外转回流'], ['cmi', 'CMI值'], ['source', '数据来源']];
  const COMPLEX_FIELD_LABELS = {};
  COMPLEX_FIELDS.forEach(function (f) { COMPLEX_FIELD_LABELS[f[0]] = f[1]; });
  const COMPLEX_REQUIRED = COMPLEX_FIELDS.map(function (f) { return f[0]; });
  const COMPLEX_STAGE = ['I期', 'II期', 'III期', 'IV期', '不详'];
  /* 来源字典以数据层 COMPLEX_SOURCES 为准（此处为数据层未就绪时的回落） */
  const COMPLEX_SOURCE = ['手动上传', '全民平台'];
  function sourceOptions() {
    const D = getCAWData();
    return (D && D.COMPLEX_SOURCES) ? D.COMPLEX_SOURCES : COMPLEX_SOURCE;
  }
  const COMPLEX_BOOL_KEYS = ['isLevel4', 'isMdt', 'isReferredBack'];  // 是/否
  /* 疑难特征候选项 = 本模块既有疑难病例判定规则（COMPLEX_FACTOR）的 8 项 label */
  const COMPLEX_FACTOR_LABELS = Object.keys(COMPLEX_FACTOR).map(function (k) { return COMPLEX_FACTOR[k].label; });

  /* A3 数据层访问：未就绪返回 null（数据层脚本在本文件之后加载，用户操作时已就绪） */
  function complexList(q) { const a = getA3(); return a ? a.list('complex', q || {}) : []; }
  function orgOptions() {
    const D = getCAWData();
    let orgs = D && D.orgKeys ? D.orgKeys() : [];
    if (!orgs.length) orgs = [{ orgCode: 'JX-A01', name: '省肿瘤医院' }, { orgCode: 'JX-A02', name: '市第一人民医院' }, { orgCode: 'JX-A03', name: '县中心医院' }];
    return orgs.map(function (o) { return [o.orgCode || o.code, o.name || o.orgCode || o.code]; });
  }
  function periodOptions() {
    const D = getCAWData();
    let ps = D && D.periodKeys ? D.periodKeys() : [];
    if (!ps.length) ps = ['2026Q1', '2025Q4', '2025Q3'];
    return ps.slice().sort().reverse();
  }
  /* 占比口径：存储恒为 0~1 小数，界面恒按 % 数字录入/展示。
   * 展示兼容历史脏数据（已存成百分数的 >1 值直接显示），录入一律 ÷100，消除「填 1 到底是 1% 还是 100%」的歧义。 */
  function ratioToPct(v) { const n = Number(v); return isFinite(n) ? (n > 1 ? n : n * 100) : ''; } // 0.62 -> 62
  function pctToRatio(v) { const n = Number(v); return isFinite(n) ? n / 100 : NaN; }              // 1 -> 0.01, 62.5 -> 0.625

  /* ==================== 页面 1：诊疗技术目录 ==================== */
  /* 管理员维护：8 字段（techId/name/category/code/highDifficulty/enabled/cancers/includedAt）。
   * 功能：新增、编辑、删除、查询（技术ID/名称/分类/适用癌种）、详情查看。 */
  function renderCatalog() {
    const f = state.catalog, kw = normalizeCancers(f.keyword).toLowerCase(), canWrite = isTechAdmin();
    const list = techCatalog.filter(function (t) {
      return (f.category === 'ALL' || t.category === f.category)
        && (f.enabled === 'ALL' || (f.enabled === 'ENABLED' ? t.enabled : !t.enabled))
        && (!kw || [t.techId, t.name, t.category, normalizeCancers(t.cancers)].join(' ').toLowerCase().includes(kw));
    });
    const enabledCount = techCatalog.filter(function (t) { return t.enabled; }).length;
    const rows = list.map(function (t) {
      const arg = jsArg(t.techId);
      return '<tr>' +
        '<td class="cp-nowrap"><button class="cp-id" onclick="showTechDetail(' + arg + ')">' + esc(t.techId) + '</button></td>' +
        '<td>' + esc(t.name) + '</td><td class="cp-nowrap">' + esc(t.category) + '</td>' +
        '<td class="cp-nowrap">' + esc(t.code || '—') + '</td>' +
        '<td class="code">' + (t.highDifficulty ? '<span class="badge badge-danger">是</span>' : '<span class="badge badge-muted">否</span>') + '</td>' +
        '<td class="code">' + (t.enabled ? '<span class="badge badge-success">启用</span>' : '<span class="badge badge-muted">停用</span>') + '</td>' +
        '<td class="txt">' + cancerParts(t.cancers).map(function (c) { return '<span class="cp-chip">' + esc(c) + '</span>'; }).join('') + '</td>' +
        '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="showTechDetail(' + arg + ')">详情</button>' +
        (canWrite ? '<button class="btn btn-outline btn-xs" onclick="openTechForm(' + arg + ')">编辑</button><button class="btn btn-danger btn-xs" onclick="deleteTech(' + arg + ')">删除</button>' : '') + '</td></tr>';
    }).join('');
    const catOpts = [['ALL', '全部类别']].concat(TECH_CATEGORY.map(function (c) { return [c, c]; }))
      .map(function (o) { return '<option value="' + attr(o[0]) + '"' + (f.category === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    const enOpts = [['ALL', '全部状态'], ['ENABLED', '启用'], ['DISABLED', '停用']]
      .map(function (o) { return '<option value="' + attr(o[0]) + '"' + (f.enabled === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    return '<div class="cp-page"><div class="cp-filter">' +
      '<div class="form-group"><label>分类</label><select onchange="cpSet(\'catalog\',\'category\',this.value)">' + catOpts + '</select></div>' +
      '<div class="form-group"><label>启用状态</label><select onchange="cpSet(\'catalog\',\'enabled\',this.value)">' + enOpts + '</select></div>' +
      '<div class="form-group" style="flex-grow:1.6;max-width:560px"><label>检索</label><input value="' + attr(f.keyword) + '" placeholder="技术ID / 名称 / 分类 / 适用癌种" onchange="cpSet(\'catalog\',\'keyword\',this.value)"></div>' +
      '<div class="filter-actions"><button class="btn btn-outline btn-sm" onclick="cpResetCatalog()">重置</button>' +
      (canWrite ? '<button class="btn btn-primary btn-sm" onclick="openTechForm()">＋ 新增技术项目</button>' : '') + '</div></div>' +
      '<div class="cp-table-wrap"><table class="cp-table"><thead><tr><th class="txt">技术ID</th><th class="txt">名称</th><th class="txt">分类</th><th class="txt">ICD-9-CM-3编码</th><th class="code">是否高难度</th><th class="code">启用状态</th><th class="txt">适用癌种</th><th class="ops">操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8"><div class="cp-empty">暂无符合条件的技术</div></td></tr>') + '</tbody></table></div>' +
      '<div class="cp-note" style="margin-top:10px">共 ' + techCatalog.length + ' 项，启用 ' + enabledCount + ' 项。示例目录的编码仍需专业核对；高难度标识不代表手术分级、限制类属性或开展授权。</div></div>';
  }
  function cpResetCatalog() { state.catalog = { category: 'ALL', enabled: 'ALL', keyword: '' }; renderPage(state.page); }
  function cpToastMsg(m) { cpToast(m); }

  /* 新增 / 编辑：8字段；停用允许暂不填编码，启用时编码必填。 */
  function openTechForm(id) {
    if (!requireTechAdmin()) return;
    const t = id ? techCatalog.find(function (x) { return x.techId === id; }) : null;
    if (id && !t) { cpToastMsg('技术项目不存在'); return; }
    const isEdit = !!t, v = t || {}, enabled = v.enabled === true;
    const catOpts = '<option value="">请选择分类</option>' + TECH_CATEGORY.map(function (c) { return '<option value="' + attr(c) + '"' + (v.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    const cancerVals = cancerParts(v.cancers);
    const cancerSel = multiSelect({ id: 'tf-cancers', label: '适用癌种', allLabel: '全癌种', placeholder: '搜索或选择癌种', search: true, req: true, values: cancerVals, items: CANCER_OPTIONS.filter(function (c) { return c !== '全癌种'; }) });
    const body = '<div class="cp-form-grid cp-tech-form">' +
      fieldRow('技术ID', '<input id="tf-techId" class="cp-in" value="' + attr(v.techId || '') + '"' + (isEdit ? ' readonly aria-readonly="true"' : '') + ' placeholder="如 ONC-SUR-001">', true, 'tf-techId') +
      fieldRow('名称', '<input id="tf-name" class="cp-in" value="' + attr(v.name || '') + '" placeholder="技术名称">', true, 'tf-name') +
      fieldRow('分类', '<select id="tf-category" class="cp-in">' + catOpts + '</select>', true, 'tf-category') +
      '<div class="cp-form-item"><label for="tf-code">ICD-9-CM-3编码<span id="tf-code-required"' + (enabled ? '' : ' hidden') + '> *</span></label><input id="tf-code" class="cp-in" value="' + attr(v.code || '') + '" placeholder="如 ICD-9-CM-3 32.41"' + (enabled ? ' required' : '') + '></div>' +
      fieldRow('是否高难度', '<select id="tf-high" class="cp-in"><option value=""' + (!isEdit ? ' selected' : '') + '>请选择</option><option value="true"' + (v.highDifficulty === true ? ' selected' : '') + '>是</option><option value="false"' + (v.highDifficulty === false ? ' selected' : '') + '>否</option></select>', true, 'tf-high') +
      fieldRow('启用状态', '<select id="tf-enabled" class="cp-in"><option value="false"' + (!enabled ? ' selected' : '') + '>停用</option><option value="true"' + (enabled ? ' selected' : '') + '>启用</option></select>', true, 'tf-enabled') +
      cancerSel.html +
      fieldRow('纳入能力评估体系时间', '<input id="tf-includedAt" class="cp-in" type="date" value="' + attr(v.includedAt || '') + '">', true, 'tf-includedAt') + '</div>' +
      '<div class="cp-form-hint">编码待确认时请保持停用。启用时须填写ICD-9-CM-3编码；格式校验不代表编码与技术已完成专业匹配。</div>' +
      '<div class="cp-err" id="tf-err" role="alert" aria-live="polite"></div>';
    const foot = '<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary" onclick="saveTech(' + jsArg(id || '') + ')">保存</button>';
    closeCpModals();
    const mask = cpModal((isEdit ? '编辑' : '新增') + '技术项目', body, foot, true);
    cancerSel.init();
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
    mask.querySelector('#tf-enabled').addEventListener('change', function () {
      const required = this.value === 'true';
      mask.querySelector('#tf-code').required = required;
      mask.querySelector('#tf-code-required').hidden = !required;
    });
    return mask;
  }
  function fieldRow(label, control, req, inputId, span) {
    const cls = 'cp-form-item' + (span === 'all' ? ' cp-span-all' : (span === 2 ? ' cp-span2' : ''));
    return '<div class="' + cls + '"><label' + (inputId ? ' for="' + attr(inputId) + '"' : '') + '>' + esc(label) + (req ? ' *' : '') + '</label>' + control + '</div>';
  }
  /* 多选控件：隐藏 input 存逗号分隔值；toggle 展示已选 chip；面板含「全部」互斥项 + 各候选。
     allLabel 选中即表示全省通用（存为 ['全部']）。返回 { html, init }，init 在弹窗挂载后调用以绑定事件。 */
  function multiSelect(opts) {
    const id = opts.id, allLabel = opts.allLabel || '全部', placeholder = opts.placeholder || '请选择', values = (opts.values && opts.values.length ? opts.values : []);
    const hasAll = values.indexOf('全部') >= 0 || values.indexOf(allLabel) >= 0;
    const chips = hasAll ? '<span class="cp-chip">' + esc(allLabel) + '</span>'
      : (values.length ? values.map(function (v) { return '<span class="cp-chip">' + esc(v) + '</span>'; }).join('') : '<span class="cp-ph">' + esc(placeholder) + '</span>');
    const searchable = !!opts.search;
    const custom = !!opts.custom;
    const allOpt = '<label class="cp-multi-opt" data-search="' + attr(allLabel) + '"><input type="checkbox" data-all="1"' + (hasAll ? ' checked' : '') + '>' + esc(allLabel) + '</label>';
    const itemOpts = opts.items.map(function (it) {
      const checked = !hasAll && values.indexOf(it) >= 0;
      return '<label class="cp-multi-opt" data-search="' + attr(it) + '"><input type="checkbox" value="' + attr(it) + '"' + (checked ? ' checked' : '') + '>' + esc(it) + '</label>';
    }).join('');
    const searchHtml = searchable ? '<input type="text" class="cp-multi-search" id="' + attr(id) + '-search" placeholder="搜索' + esc(opts.label) + '">' : '';
    const customHtml = custom ? '<div class="cp-multi-add"><input type="text" id="' + attr(id) + '-custom" placeholder="输入后回车添加自定义项"><button type="button" id="' + attr(id) + '-addbtn">添加</button></div>' : '';
    const optsHtml = searchHtml + '<div class="cp-multi-list" id="' + attr(id) + '-list">' + allOpt + itemOpts + '</div>' + customHtml;
    const html =
      '<div class="cp-form-item"><label for="' + attr(id) + '-toggle">' + esc(opts.label) + (opts.req ? ' *' : '') + '</label>' +
      '<div class="cp-multi" id="' + attr(id) + '-wrap">' +
      '<div class="cp-multi-toggle" id="' + attr(id) + '-toggle" tabindex="0">' + chips + '</div>' +
      '<div class="cp-multi-panel" id="' + attr(id) + '-panel" hidden>' + optsHtml + '</div>' +
      '<input type="hidden" id="' + attr(id) + '" value="' + attr(values.join(',')) + '">' +
      '</div></div>';
    function renderChips(wrap) {
      const hidden = wrap.querySelector('#' + cssEsc(id));
      const toggle = wrap.querySelector('#' + cssEsc(id) + '-toggle');
      const vals = hidden.value ? hidden.value.split(',').filter(Boolean) : [];
      if (vals.indexOf('全部') >= 0 || vals.indexOf(allLabel) >= 0) toggle.innerHTML = '<span class="cp-chip">' + esc(allLabel) + '</span>';
      else if (vals.length) toggle.innerHTML = vals.map(function (v) { return '<span class="cp-chip">' + esc(v) + '</span>'; }).join('');
      else toggle.innerHTML = '<span class="cp-ph">' + esc(placeholder) + '</span>';
    }
    function init() {
      const wrap = document.getElementById(id + '-wrap');
      if (!wrap) return;
      const toggle = wrap.querySelector('#' + cssEsc(id) + '-toggle');
      const panel = wrap.querySelector('#' + cssEsc(id) + '-panel');
      const hidden = wrap.querySelector('#' + cssEsc(id));
      const list = wrap.querySelector('#' + cssEsc(id) + '-list');
      toggle.addEventListener('click', function (e) { e.stopPropagation(); panel.hidden = !panel.hidden; if (!panel.hidden) { const s = wrap.querySelector('#' + cssEsc(id) + '-search'); if (s) s.focus(); } });
      toggle.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); panel.hidden = !panel.hidden; } });
      function syncValue() {
        const allBox = panel.querySelector('input[data-all]');
        if (allBox.checked) {
          panel.querySelectorAll('input:not([data-all])').forEach(function (b) { b.checked = false; });
          hidden.value = allLabel;
        } else {
          const sel = Array.from(panel.querySelectorAll('input:not([data-all]):checked')).map(function (b) { return b.value; });
          hidden.value = sel.join(',');
        }
        renderChips(wrap);
      }
      panel.addEventListener('change', syncValue);
      const search = wrap.querySelector('#' + cssEsc(id) + '-search');
      if (search) search.addEventListener('input', function () {
        const q = search.value.trim().toLowerCase();
        Array.from(list.querySelectorAll('.cp-multi-opt')).forEach(function (label) {
          const text = (label.getAttribute('data-search') || label.textContent || '').toLowerCase();
          label.hidden = !!q && text.indexOf(q) < 0;
        });
      });
      function addCustom() {
        const input = wrap.querySelector('#' + cssEsc(id) + '-custom');
        if (!input) return;
        const val = input.value.trim().replace(/[,，、;；]+/g, ' ');
        if (!val) return;
        const allBox = panel.querySelector('input[data-all]');
        if (val === allLabel) { allBox.checked = true; syncValue(); input.value = ''; return; }
        const exists = Array.from(panel.querySelectorAll('input:not([data-all])')).some(function (b) { return b.value === val; });
        if (!exists) {
          const label = document.createElement('label');
          label.className = 'cp-multi-opt'; label.setAttribute('data-search', val);
          label.innerHTML = '<input type="checkbox" value="' + attr(val) + '" checked>' + esc(val);
          list.appendChild(label);
        } else {
          const box = Array.from(panel.querySelectorAll('input:not([data-all])')).find(function (b) { return b.value === val; });
          if (box) box.checked = true;
        }
        allBox.checked = false; syncValue(); input.value = '';
      }
      const addBtn = wrap.querySelector('#' + cssEsc(id) + '-addbtn');
      if (addBtn) addBtn.addEventListener('click', function (e) { e.stopPropagation(); addCustom(); });
      const customInput = wrap.querySelector('#' + cssEsc(id) + '-custom');
      if (customInput) {
        customInput.addEventListener('click', function (e) { e.stopPropagation(); });
        customInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
      }
      document.addEventListener('click', function onDoc(ev) { if (!wrap.contains(ev.target)) panel.hidden = true; });
    }
    return { html: html, init: init };
  }
  function cssEsc(s) { return String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&'); }
  function saveTech(id) {
    if (!requireTechAdmin()) return false;
    const idEl = document.getElementById('tf-techId'), errEl = document.getElementById('tf-err');
    if (!idEl || !errEl) { cpToastMsg('请先打开技术项目表单'); return false; }
    const fail = function (m) { errEl.textContent = m; return false; };
    const input = function (k) { const el = document.getElementById('tf-' + k); return el ? el.value.trim() : ''; };
    const rec = { techId: id || input('techId'), name: input('name'), category: input('category'), code: input('code'), highDifficulty: false, enabled: input('enabled') === 'true', cancers: normalizeCancers(input('cancers')), includedAt: input('includedAt') };
    const labels = { techId: '技术ID', name: '名称', category: '分类', cancers: '适用癌种', includedAt: '纳入能力评估体系时间' };
    const missing = Object.keys(labels).filter(function (k) { return !rec[k]; }).map(function (k) { return labels[k]; });
    if (missing.length) return fail('请填写必填项：' + missing.join('、'));
    if (id && idEl.value.trim() !== id) return fail('技术ID不可修改');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(rec.techId)) return fail('技术ID须以字母或数字开头，仅可含字母、数字、连字符、下划线和点');
    if (!TECH_CATEGORY.includes(rec.category)) return fail('请选择有效的分类');
    if (!['true', 'false'].includes(input('high'))) return fail('请明确选择是否高难度');
    rec.highDifficulty = input('high') === 'true';
    if (!['true', 'false'].includes(input('enabled'))) return fail('请选择有效的启用状态');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.includedAt) || Number(rec.includedAt.slice(0, 4)) < 1) return fail('纳入能力评估体系时间须为有效日期');
    const date = new Date(rec.includedAt + 'T00:00:00Z');
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== rec.includedAt) return fail('纳入能力评估体系时间须为有效日期');
    if (rec.enabled && !rec.code) return fail('启用项目须填写ICD-9-CM-3编码；编码待确认时请保持停用');
    if (rec.code) {
      if (!/^(?:ICD-9-CM-3\s+)?\d{2}(?:\.\d+)?$/i.test(rec.code)) return fail('ICD-9-CM-3编码格式不正确，请填写如32.41或对应国内扩展码，不能填写CPT编码');
      rec.code = 'ICD-9-CM-3 ' + rec.code.replace(/^ICD-9-CM-3\s+/i, '');
    }
    if (!id) {
      if (techCatalog.some(function (x) { return x.techId.toLowerCase() === rec.techId.toLowerCase(); })) return fail('技术ID已存在：' + rec.techId);
      techCatalog.push(rec);
    } else {
      const hit = techCatalog.find(function (x) { return x.techId === id; });
      if (!hit) return fail('技术项目不存在：' + id);
      Object.assign(hit, rec);
    }
    techRecords.forEach(function (r) { if (r.techCode === rec.techId) { r.techName = rec.name; r.category = rec.category; } });
    closeCpModals();
    cpToastMsg((id ? '已更新技术项目：' : '已新增技术项目：') + rec.techId);
    renderPage(state.page);
    return true;
  }
  function techReferenceError(id) {
    const references = function (r) { return r && (r.techId === id || r.techCode === id || r.tech === id || (Array.isArray(r.techIds) && r.techIds.includes(id))); };
    try {
      const a3 = getA3();
      if (!a3) return '开展记录数据层未就绪，无法核实引用，请先停用项目并在数据就绪后删除';
      if (a3.list('tech').some(references) || a3.list('complex').some(references) || complexCases.some(references) || complexRecords.some(references)) return '该技术已有开展或病例记录引用，不能删除，请先将项目停用';
      return '';
    } catch (e) { return '引用情况读取失败，未删除项目，请先停用或稍后重试'; }
  }
  function deleteTech(id) {
    if (!requireTechAdmin()) return false;
    if (!techCatalog.some(function (x) { return x.techId === id; })) { cpToastMsg('技术项目不存在'); return false; }
    const refError = techReferenceError(id);
    if (refError) { cpToastMsg(refError); return false; }
    const doDel = function () {
      if (!requireTechAdmin()) return false;
      const error = techReferenceError(id);
      if (error) { cpToastMsg(error); return false; }
      const index = techCatalog.findIndex(function (x) { return x.techId === id; });
      if (index < 0) { cpToastMsg('技术项目不存在'); return false; }
      techCatalog.splice(index, 1);
      /* 仅清理程序生成的示例开展关联，不删除A3或病例业务记录。 */
      for (let i = techRecords.length - 1; i >= 0; i--) { if (techRecords[i].techCode === id) techRecords.splice(i, 1); }
      cpToastMsg('已删除技术项目：' + id);
      renderPage(state.page);
      return true;
    };
    const msg = '确认删除该技术项目（' + esc(id) + '）？删除后不可恢复。';
    if (typeof window.showConfirm === 'function') window.showConfirm('删除确认', msg, doDel);
    else if (typeof window.confirm === 'function' && window.confirm('确认删除该技术项目（' + id + '）？删除后不可恢复。')) doDel();
    return true;
  }

  /* 详情统一用两列明细表：左标签右取值，无浮动格子 */
  function detailTable(rows) {
    return '<table class="cp-pivot" style="width:100%"><colgroup><col style="width:34%"><col></colgroup><tbody>' +
      rows.map(function (r) { return '<tr><th class="txt">' + r[0] + '</th><td class="txt" style="white-space:normal;text-align:left">' + r[1] + '</td></tr>'; }).join('') +
      '</tbody></table>';
  }

  function showTechDetail(id) {
    const t = techCatalog.find(function (x) { return x.techId === id; });
    if (!t) { cpToastMsg('技术项目不存在'); return; }
    const rows = [['技术ID', t.techId], ['名称', t.name], ['分类', t.category], ['ICD-9-CM-3编码', t.code || '—'], ['是否高难度', t.highDifficulty ? '是' : '否'], ['启用状态', t.enabled ? '启用' : '停用'], ['纳入能力评估体系时间', t.includedAt]]
      .map(function (x) { return [esc(x[0]), esc(x[1])]; });
    const body = detailTable(rows) + '<div class="cp-sect"><h4 class="cp-h">适用癌种</h4><div>' + cancerParts(t.cancers).map(function (c) { return '<span class="cp-chip">' + esc(c) + '</span>'; }).join('') + '</div></div>';
    const foot = '<button class="btn btn-ghost" data-close>关闭</button>' + (isTechAdmin() ? '<button class="btn btn-primary" onclick="openTechForm(' + jsArg(t.techId) + ')">编辑</button>' : '');
    const mask = cpModal('技术目录详情 · ' + t.techId, body, foot, true);
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
    return mask;
  }

  function showTechOrgs(code) {
    const t = techCatalog.find(function (x) { return x.techId === code; });
    const recs = techRecords.filter(function (r) { return r.techCode === code; }).sort(function (a, b) { return b.volume - a.volume; });
    const rows = recs.map(function (r) { return '<tr><td class="txt">' + esc(r.org) + '</td><td class="num">' + nInt(r.volume) + '</td></tr>'; }).join('');
    const body = '<div class="cp-callout">技术：' + esc(t ? t.name : code) + '。以下数据仅为程序生成的示例，不代表实际开展、备案或授权。</div><div class="cp-sect"><table class="cp-pivot"><thead><tr><th class="txt">机构</th><th>示例例数</th></tr></thead><tbody>' + (rows || '<tr><td colspan="2">暂无示例数据</td></tr>') + '</tbody></table></div>';
    const mask = cpModal('开展机构示例 · ' + code, body, '<button class="btn btn-ghost" data-close>关闭</button>');
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
  }

  /* ==================== 页面 2：机构技术开展记录（CRUD + 查询 + 导出） ==================== */
  function renderRecords() {
    ensureSourceMigrated();
    const a3 = getA3();
    if (!a3) return '<div class="cp-page"><div class="cp-empty">数据层未就绪（CAWData.A3 未加载），请刷新页面或检查 capability-warning-data.js 是否已引入。</div></div>';
    const f = state.records;
    /* 查询条件：机构名称 / 科室名称 / 技术名称 / 统计周期（页面只认名称，编码在 recordList 内部回落） */
    const list = recordList();
    const rows = list.slice(0, 100).map(function (r) {
      return '<tr>' +
        '<td class="cp-nowrap">' + esc(r._id) + '</td>' +
        '<td class="cp-nowrap">' + esc(orgNameOf(r.orgCode)) + '</td>' +
        '<td class="cp-nowrap">' + esc(deptNameOf(r.deptId)) + '</td>' +
        '<td style="white-space:normal;min-width:160px">' + esc(techNameOf(r.techId)) + '</td>' +
        '<td class="cp-num">' + nInt(r.caseCount) + '</td>' +
        '<td class="cp-num">' + nInt(r.complicationCount) + '</td>' +
        '<td class="cp-nowrap">' + esc(r.source) + '</td>' +
        '<td class="cp-nowrap">' +
        '<button class="btn btn-ghost btn-xs" onclick="showRecordDetail(\'' + esc(r._id) + '\')">详情</button>' +
        '<button class="btn btn-ghost btn-xs" onclick="openRecordForm(\'' + esc(r._id) + '\')">编辑</button>' +
        '<button class="btn btn-danger btn-xs" onclick="deleteRecord(\'' + esc(r._id) + '\')">删除</button>' +
        '</td>' +
        '</tr>';
    }).join('');

    const options = function (items) { return items.map(function (v) { return '<option value="' + attr(v) + '">'; }).join(''); };
    const D = getCAWData();
    let orgNames = (D && typeof D.orgKeys === 'function') ? D.orgKeys().map(function (o) { return o.name || o.orgCode; }) : [];
    if (!orgNames.length) orgNames = ORGS.map(function (o) { return o.name; });
    const techNames = techCatalog.filter(function (t) { return t.enabled; }).map(function (t) { return t.name; });
    /* 历史记录引用的停用技术在筛选中仍可命中 */
    list.forEach(function (r) {
      const n = techNameOf(r.techId);
      if (n && techNames.indexOf(n) < 0) techNames.push(n);
    });

    const selOpts = function (items, cur, allLabel) {
      return '<option value=""' + (!cur ? ' selected' : '') + '>' + allLabel + '</option>' +
        items.map(function (v) {
          return '<option value="' + attr(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(v) + '</option>';
        }).join('');
    };
    const orgNamesAll = (function () {
      var D2 = getCAWData();
      var ns = (D2 && typeof D2.orgKeys === 'function') ? D2.orgKeys().map(function (o) { return o.name || o.orgCode; }) : [];
      if (!ns.length) ns = ORGS.map(function (o) { return o.name; });
      return ns;
    })();
    const deptNamesAll = deptList();
    /* 技术下拉候选取「肿瘤诊疗技术目录」全部项目；记录里已引用但目录缺失的名称也补进来，避免筛不到 */
    const techNamesAll = (function () {
      const out = techCatalog.map(function (t) { return t.name; });
      list.forEach(function (r) { const nm = techNameOf(r.techId); if (nm && nm !== '—' && out.indexOf(nm) < 0) out.push(nm); });
      return out;
    })();

    return '<div class="cp-page">' +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="openRecordForm()">+ 新增记录</button>' +
      '<button class="btn btn-outline btn-sm" onclick="exportRecordsCsv()">导出 CSV</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group"><label>机构名称</label><select onchange="cpSet(\'records\',\'orgCode\',this.value)">' + selOpts(orgNamesAll, f.orgCode, '全部机构') + '</select></div>' +
      '<div class="form-group"><label>科室名称</label><select onchange="cpSet(\'records\',\'deptId\',this.value)">' + selOpts(deptNamesAll, f.deptId, '全部科室') + '</select></div>' +
      '<div class="form-group"><label>技术名称</label><select onchange="cpSet(\'records\',\'techId\',this.value)">' + selOpts(techNamesAll, f.techId, '全部技术') + '</select></div>' +
      '<div class="form-group"><label>开始日期</label><input type="date" value="' + attr(f.dateStart) + '" onchange="cpSet(\'records\',\'dateStart\',this.value)"></div>' +
      '<div class="form-group"><label>结束日期</label><input type="date" value="' + attr(f.dateEnd) + '" onchange="cpSet(\'records\',\'dateEnd\',this.value)"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="cpResetRecords()">重置</button>' +
      '</div>' +
      '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + list.length + ' 条记录</div>' +
      '<div class="cp-table-wrap"><table class="cp-table"><thead><tr><th class="txt">记录ID</th><th class="txt">机构名称</th><th class="txt">科室名称</th><th class="txt">技术名称</th><th class="num">开展例数</th><th class="num">并发症例数</th><th class="txt">数据来源</th><th class="ops">操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8"><div class="cp-empty">暂无符合条件的开展记录，点击「新增记录」创建</div></td></tr>') + '</tbody></table></div>' +
      '</div></div>' +
      '</div>';
  }
  function cpResetRecords() { state.records = { orgCode: '', deptId: '', techId: '', dateStart: '', dateEnd: '' }; renderPage(state.page); }

  /* ── 创建 / 编辑 表单 ── */
  function openRecordForm(id) {
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    const rec = id ? a3.get('tech', id) : null;
    if (id && !rec) { cpToastMsg('记录不存在'); return; }
    const vals = rec || {}, D = getCAWData();
    const options = function (items) { return items.map(function (v) { return '<option value="' + attr(v) + '">'; }).join(''); };
    /* 机构名称清单：CAWData 机构主数据优先，缺失时用本模块机构清单 */
    let orgNames = (D && typeof D.orgKeys === 'function') ? D.orgKeys().map(function (o) { return o.name || o.orgCode; }) : [];
    if (!orgNames.length) orgNames = ORGS.map(function (o) { return o.name; });
    const orgDl = '<datalist id="dl-f-org">' + options(orgNames) + '</datalist>';
    /* 科室名称清单：编码字典 + 历史记录已用名称 */
    let deptNames = deptList();
    if (rec && rec.deptId) { const dn = deptNameOf(rec.deptId); if (dn && deptNames.indexOf(dn) < 0) deptNames.push(dn); }
    const deptDl = '<datalist id="dl-f-dept">' + options(deptNames) + '</datalist>';
    /* 新记录只选本模块启用目录；历史记录保留原技术名称，不自动映射A2。 */
    const techNames = techCatalog.filter(function (t) { return t.enabled; }).map(function (t) { return t.name; });
    if (rec && rec.techId) { const tn = techNameOf(rec.techId); if (tn && techNames.indexOf(tn) < 0) techNames.push(tn); }
    const techDl = '<datalist id="dl-f-tech">' + options(techNames) + '</datalist>';
    let periods = D && D.periodKeys ? D.periodKeys() : [];
    if (!periods.length) periods = ['2026Q1', '2025Q4', '2025Q3'];
    const periodDl = '<datalist id="dl-period">' + options(periods) + '</datalist>';
    /* 输入与回填统一用名称，底层编码在保存时反查 */
    function displayOf(key, raw) {
      if (raw == null || raw === '') return '';
      if (key === 'orgCode') return orgNameOf(raw);
      if (key === 'deptId') return deptNameOf(raw);
      if (key === 'techId') return techNameOf(raw);
      return String(raw);
    }
    const fields = RECORD_FIELDS.map(function (fld) {
      const key = fld[0], label = fld[1], type = fld[2];
      const list = type === 'org' ? ' list="dl-f-org"' : type === 'dept' ? ' list="dl-f-dept"' : type === 'tech' ? ' list="dl-f-tech"' : '';
      const req = key !== 'complicationTypes';
      if (type === 'period') {
        return fieldRow(label, '<input class="cp-in" id="rf-' + key + '" type="date" value="' + attr(periodStartDate(vals[key])) + '">' +
          '<div class="cp-form-hint" style="margin-top:2px;font-size:11px;color:#94a3b8">选择日期后自动归入所属季度</div>', req, 'rf-' + key);
      }
      return fieldRow(label, '<input class="cp-in" id="rf-' + key + '"' + list + ' type="' + (type === 'number' ? 'number' : 'text') + '" value="' + attr(displayOf(key, vals[key])) + '" placeholder="' + attr(fld[3]) + '"' + (req ? ' required' : '') + '>', req, 'rf-' + key);
    }).join('');
    const body = orgDl + deptDl + techDl + periodDl + '<div class="cp-form-grid">' + fields + '</div><div class="cp-form-hint">机构、科室、技术均按名称选择，系统自动关联编码；新增或变更技术须选择本目录启用项目，历史记录可保留原技术编辑，不自动映射。</div><div id="rf-err" class="cp-err" role="alert"></div>';
    const foot = '<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary" onclick="saveRecord(' + jsArg(id || '') + ')">保存</button>';
    const mask = cpModal((rec ? '编辑' : '新增') + '机构技术开展记录', body, foot);
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
    return mask;
  }

  function saveRecord(id) {
    var a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    /* 表单里填的是名称，落库前统一反查成编码 */
    var raw = {};
    RECORD_FIELDS.forEach(function (fld) {
      var key = fld[0], el = document.getElementById('rf-' + key);
      if (el) {
        var v = el.value.trim();
        if (key === 'caseCount' || key === 'complicationCount') v = Number(v) || 0;
        if (key === 'period') v = periodOfDate(v);
        raw[key] = v;
      }
    });
    var rec = {
      orgCode: orgCodeOf(raw.orgCode), deptId: deptIdOf(raw.deptId), techId: techIdOf(raw.techId),
      period: raw.period, caseCount: raw.caseCount, complicationCount: raw.complicationCount,
      complicationTypes: raw.complicationTypes, operatorTitles: raw.operatorTitles,
      /* 来源系统写入：编辑保留原来源，新增记为手动上传 */
      source: (id && (a3.get('tech', id) || {}).source) || autoSource()
    };
    var original = id ? a3.get('tech', id) : null;
    var fail = function (message) { var err = document.getElementById('rf-err'); if (err) err.textContent = message; cpToastMsg(message); return false; };
    if (id && !original) return fail('记录不存在');
    if (!rec.orgCode || !rec.deptId || !rec.techId) return fail('机构名称、科室名称、技术名称须填写');
    if (!(original && original.techId === rec.techId)) {
      var tech = techCatalog.find(function (t) { return t.techId === rec.techId; });
      if (!tech) return fail('技术名称须存在于本模块技术目录');
      if (!tech.enabled) return fail('该技术项目已停用，不能新增或变更引用；历史记录可保留原技术');
    }
    var res = id ? a3.update('tech', id, rec) : a3.create('tech', rec);
    if (!res.ok) {
      fail(res.error || '保存失败');
      /* 标红未填项 */
      if (res.error && res.error.indexOf('必填项') >= 0) {
        var missing = res.error.replace(/.*必填项未填写：/, '').split('、');
        missing.forEach(function (k) { var el = document.getElementById('rf-' + k); if (el) { el.style.borderColor = '#e53e3e'; el.focus(); } });
      }
      return;
    }
    closeCpModals();
    cpToastMsg((id ? '已更新' : '已创建') + '记录：' + (res.record && res.record._id ? res.record._id : id), 'ok');
    renderPage(state.page);
  }

  function deleteRecord(id) {
    var a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    var rec = a3.get('tech', id);
    if (!rec) { cpToastMsg('记录不存在'); return; }
    var msg = '确认删除记录 ' + id + '？\n机构：' + orgNameOf(rec.orgCode) + ' / 科室：' + deptNameOf(rec.deptId) + ' / 技术：' + techNameOf(rec.techId) + ' / 周期：' + rec.period;
    if (typeof window.showConfirm === 'function') {
      window.showConfirm(msg, function () {
        var res = a3.remove('tech', id);
        if (res.ok) { cpToastMsg('已删除记录：' + id, 'ok'); renderPage(state.page); }
        else cpToastMsg(res.error || '删除失败');
      });
    } else if (window.confirm(msg)) {
      var res = a3.remove('tech', id);
      if (res.ok) { cpToastMsg('已删除记录：' + id, 'ok'); renderPage(state.page); }
      else cpToastMsg(res.error || '删除失败');
    }
  }

  function exportRecordsCsv() {
    var a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    var rows = recordList();
    if (!rows.length) { cpToastMsg('当前筛选条件下没有可导出的记录'); return; }
    var cell = function (v) {
      if (v === null || v === undefined) return '""';
      return '"' + String(v).replace(/"/g, '""') + '"';
    };
    var head = ['记录ID', '机构名称', '科室名称', '技术名称', '开展例数', '并发症发生例数', '并发症类型', '技术操作者职称分布', '数据来源'];
    var lines = [head.map(cell).join(',')];
    rows.forEach(function (r) {
      /* 导出同样只出名称，编码不外露 */
      lines.push([r._id, orgNameOf(r.orgCode), deptNameOf(r.deptId), techNameOf(r.techId),
        r.caseCount, r.complicationCount, r.complicationTypes || '', r.operatorTitles || '', r.source || ''].map(cell).join(','));
    });
    var filename = '机构技术开展与熟练度记录_' + new Date().toISOString().slice(0, 10) + '.csv';
    var ok = cpDownload(filename, String.fromCharCode(0xFEFF) + lines.join('\r\n'), 'text/csv');
    cpToastMsg(ok ? '已导出 ' + rows.length + ' 条记录 → ' + filename : '导出失败（浏览器不支持）', ok ? 'ok' : '');
  }

  
  /* 机构技术开展记录 · 详情弹窗
   * 采用项目统一的详情键值对写法（.di / .k / .v），分组展示，去掉网格卡片式排布。 */
  function showRecordDetail(id) {
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    const r = a3.get('tech', id);
    if (!r) { cpToastMsg('记录不存在'); return; }

    const row = function (k, v, raw) {
      return '<div class="di"><span class="k">' + esc(k) + '</span><span class="v">' +
        (raw ? v : esc(v == null || v === '' ? '—' : v)) + '</span></div>';
    };
    const group = function (title, inner) {
      return '<div class="cp-detail-group"><div class="cp-detail-group-title">' + esc(title) + '</div>' +
        '<div class="cp-qcm-detail">' + inner + '</div></div>';
    };

    const g1 = group('基本信息',
      row('记录ID', r._id) +
      row('机构名称', orgNameOf(r.orgCode)) +
      row('科室名称', deptNameOf(r.deptId)) +
      row('技术名称', techNameOf(r.techId)) +
      row('统计周期', r.period)
    );

    const g2 = group('开展情况',
      row('开展例数', nInt(r.caseCount) + ' 例') +
      row('并发症发生例数', nInt(r.complicationCount) + ' 例') +
      row('并发症类型', r.complicationTypes) +
      row('技术操作者职称分布', r.operatorTitles)
    );

    const g3 = group('数据来源', row('来源途径', r.source));

    const mask = cpModal('技术开展记录详情',
      '<div class="cp-detail-sub">' + esc(r._id) + '</div>' + g1 + g2 + g3,
      '<button class="btn btn-ghost" data-close>关闭</button>' +
      '<button class="btn btn-primary" onclick="closeCpModals();openRecordForm(' + jsArg(r._id) + ')">编辑</button>');
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
  }

  /* ==================== 页面 3：医疗质量核心指标（考核指标口径配置） ====================
   * 定位：省级质控中心维护的「考核指标口径书」。
   * 一条记录 = 一个考核指标的定义：考什么、怎么算、拿什么算、怎么判、考谁。
   * 不录各机构实测值（属上报台账），只定口径，保证全省同口径可比。
   * 功能点：新增 / 编辑 / 删除 / 查询 / 口径详情说明书 / 启用停用。 */
  function renderQuality() {
    const f = state.quality, kw = (f.keyword || '').trim().toLowerCase();
    const list = qualityIndicators.filter(function (r) {
      const orgs = qText(r.applicableOrgs), depts = qText(r.applicableDepts), cancers = qText(r.applicableCancers);
      return (f.orgScope === 'ALL' || (r.applicableOrgs || []).indexOf(f.orgScope) >= 0)
        && (f.deptScope === 'ALL' || (r.applicableDepts || []).indexOf(f.deptScope) >= 0)
        && (f.type === 'ALL' || r.type === f.type)
        && (f.status === 'ALL' || r.status === f.status)
        && (!kw || [r.indicatorId, r.indicatorName, orgs, depts, cancers, r.type,
          QUALITY_DOMAIN[r.type] || '', r.caliberVersion || '', r.formula || ''].join(' ').toLowerCase().indexOf(kw) >= 0);
    });

    /* 指标卡片：公式直接可见，这是「口径说明书」的核心信息 */
    const cards = list.map(function (r) {
      const arg = jsArg(r.indicatorId), dis = r.status === 'DISABLED';
      const scope = [qText(r.applicableOrgs) || '全部机构', qText(r.applicableDepts) || '全部科室',
        qText(r.applicableCancers) || '全部癌种'].join(' · ');
      return '<div class="cp-qcard' + (dis ? ' is-off' : '') + '">' +
        '<div class="cp-qcard-hd">' +
        '<span class="cp-qcard-id">' + esc(r.indicatorId) + '</span>' +
        '<span class="cp-qcard-name">' + esc(r.indicatorName || '') + '</span>' +
        '<span class="badge badge-info">' + esc(QUALITY_DOMAIN[r.type] || r.type) + '</span>' +
        (dis ? '<span class="badge badge-muted">停用</span>' : '<span class="badge badge-success">启用</span>') +
        '</div>' +
        '<div class="cp-qcard-formula">' + esc(r.formula || '（未填写计算公式）') + '</div>' +
        '<div class="cp-qcard-meta">' +
        '<span><b>判定</b>' + esc(compareText(r)) + '</span>' +
        '<span><b>统计频率</b>' + esc(r.periodicity || '—') + '</span>' +
        '<span><b>观察窗口</b>' + esc(r.windowNote || '—') + '</span>' +
        '</div>' +
        '<div class="cp-qcard-scope">适用范围：' + esc(scope) + '</div>' +
        '<div class="cp-qcard-ops">' +
        '<button class="btn btn-ghost btn-xs" onclick="showQualityDetail(' + arg + ')">口径详情</button>' +
        '<button class="btn btn-outline btn-xs" onclick="openQualityForm(' + arg + ')">编辑</button>' +
        '<button class="btn btn-danger btn-xs" onclick="deleteQuality(' + arg + ')">删除</button>' +
        '</div></div>';
    }).join('');

    const optList = function (items, cur, allLabel, labelOf) {
      return '<option value="ALL"' + (cur === 'ALL' ? ' selected' : '') + '>' + allLabel + '</option>' +
        items.map(function (v) {
          const lb = labelOf ? labelOf(v) : v;
          return '<option value="' + attr(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(lb) + '</option>';
        }).join('');
    };
    const orgPool = qualityIndicators.reduce(function (acc, r) {
      (r.applicableOrgs || []).forEach(function (o) { if (acc.indexOf(o) < 0) acc.push(o); }); return acc;
    }, []);
    const deptPool = qualityIndicators.reduce(function (acc, r) {
      (r.applicableDepts || []).forEach(function (d) { if (acc.indexOf(d) < 0) acc.push(d); }); return acc;
    }, []);
    const typeOpts = optList(Object.keys(QUALITY_DOMAIN), f.type, '全部质量分类', function (k) { return QUALITY_DOMAIN[k]; });
    const orgOpts = optList(orgPool, f.orgScope, '全部适用机构', function (o) { return qualityOrgLabel(o); });
    const deptOpts = optList(deptPool, f.deptScope, '全部适用科室');
    const statusOpts = optList(Object.keys(QUALITY_STATUS), f.status, '全部状态', function (k) { return QUALITY_STATUS[k]; });
    const enabledCount = qualityIndicators.filter(function (r) { return r.status !== 'DISABLED'; }).length;

    return '<div class="cp-page">' +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="openQualityForm()">＋ 新增考核指标</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group"><label>质量分类</label><select onchange="cpSet(\'quality\',\'type\',this.value)">' + typeOpts + '</select></div>' +
      '<div class="form-group"><label>适用机构</label><select onchange="cpSet(\'quality\',\'orgScope\',this.value)">' + orgOpts + '</select></div>' +
      '<div class="form-group"><label>适用科室</label><select onchange="cpSet(\'quality\',\'deptScope\',this.value)">' + deptOpts + '</select></div>' +
      '<div class="form-group"><label>状态</label><select onchange="cpSet(\'quality\',\'status\',this.value)">' + statusOpts + '</select></div>' +
      '<div class="form-group search-group"><label>检索</label><input value="' + attr(f.keyword) + '" placeholder="编码 / 名称 / 公式 / 科室 / 癌种" onchange="cpSet(\'quality\',\'keyword\',this.value)"></div>' +
      '<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="cpResetQuality()">重置</button></div>' +
      '</div>' +
      '<div style="margin-bottom:10px;color:#667085;font-size:13px">共 ' + qualityIndicators.length + ' 条考核指标，启用 ' + enabledCount + ' 条，当前筛选命中 ' + list.length + ' 条</div>' +
      (cards || '<div class="cp-empty">暂无符合条件的考核指标</div>') +
      '</div></div></div>';
  }
  function cpResetQuality() { state.quality = { type: 'ALL', orgScope: 'ALL', deptScope: 'ALL', status: 'ALL', keyword: '' }; renderPage(state.page); }

  /* 口径说明书：六分区回答 考什么 / 怎么算 / 拿什么算 / 怎么判 / 考谁 / 版本 */
  function showQualityDetail(id) {
    const found = qualityIndicators.filter(function (x) { return x.indicatorId === id; })[0];
    if (!found) { cpToastMsg('指标不存在'); return; }
    const r = migrateQualityRecord(found);
    const sec = function (no, title, inner) {
      return '<div class="cp-doc-sec"><div class="cp-doc-h"><span>' + no + '</span>' + esc(title) + '</div>' + inner + '</div>';
    };
    const kv = function (pairs) {
      const rows = pairs.filter(function (x) { return x[1] !== '' && x[1] !== null && x[1] !== undefined; })
        .map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
      return rows ? '<dl class="cp-doc-num">' + rows + '</dl>' : '';
    };
    const box = function (label, text) {
      if (!text) return '';
      return '<div class="cp-doc-box"><b>' + esc(label) + '</b>　' + esc(text) + '</div>';
    };

    const s1 = kv([['指标编码', r.indicatorId], ['指标名称', r.indicatorName],
      ['质量分类', QUALITY_DOMAIN[r.type] || r.type], ['指标依据', r.basis],
      ['启用状态', QUALITY_STATUS[r.status] || r.status]]);

    let s2 = '<div class="cp-doc-formula">' + esc(r.formula || '（未填写计算公式）') + '</div>';
    if (r.statMethod === 'COUNT') {
      s2 += kv([['统计方式', '计数（直接取统计量）'], ['统计量', r.numerator], ['计量单位', r.unit]]);
    } else {
      s2 += kv([['统计方式', STAT_METHOD[r.statMethod] || r.statMethod], ['分子', r.numerator],
        ['分母', r.denominator], ['计量单位', r.unit === '%' ? '百分比（%）' : r.unit]]);
    }
    s2 += box('排除情形', r.exclusions);
    s2 += box('统计口径说明', r.caliber);
    if (r.calcExample) s2 += '<div class="cp-doc-example"><b>计算示例</b>　' + esc(r.calcExample) + '</div>';

    const s3 = kv([['统计频率', r.periodicity],
      ['时间归属', r.dateAttr], ['观察窗口', r.windowNote]]);
    const s4 = kv([['比较方式', COMPARE_MODE[r.compareMode] || '不设基准'],
      ['判定标准', compareText(r)], ['基准依据', r.baselineBasis]]);
    const s5 = kv([['适用机构', qText(r.applicableOrgs)], ['适用科室', qText(r.applicableDepts)],
      ['适用癌种', qText(r.applicableCancers)]]);
    const s6 = kv([['口径版本', r.caliberVersion], ['生效日期', r.effectiveDate]]);

    const body = sec(1, '指标定义', s1) + sec(2, '怎么算（计算口径）', s2) +
      sec(3, '拿什么算（数据与周期）', s3) + sec(4, '怎么判（判定标准）', s4) +
      sec(5, '考谁（适用范围）', s5) + sec(6, '版本与生效', s6);

    const mask = cpModal('考核指标口径说明书 · ' + r.indicatorId, body,
      '<button class="btn btn-ghost" data-close>关闭</button>' +
      '<button class="btn btn-primary" onclick="closeCpModals();openQualityForm(' + jsArg(r.indicatorId) + ')">编辑</button>');
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
  }

  /* 新增 / 编辑：六组业务字段 */
  function openQualityForm(id) {
    const found = id ? qualityIndicators.filter(function (x) { return x.indicatorId === id; })[0] : null;
    const isEdit = !!found;
    const v = migrateQualityRecord(found || {
      status: 'ENABLED', statMethod: 'RATIO', compareMode: 'NONE', periodicity: '季度',
      dateAttr: '手术日期', applicableOrgs: [], applicableDepts: [], applicableCancers: []
    });
    const typeOpts = Object.keys(QUALITY_DOMAIN).map(function (k) {
      return '<option value="' + attr(k) + '"' + (v.type === k ? ' selected' : '') + '>' + esc(QUALITY_DOMAIN[k]) + '</option>';
    }).join('');
    const methodOpts = Object.keys(STAT_METHOD).map(function (k) {
      return '<option value="' + attr(k) + '"' + (v.statMethod === k ? ' selected' : '') + '>' + esc(STAT_METHOD[k]) + '</option>';
    }).join('');
    const periodicOpts = PERIODICITY.map(function (p) {
      return '<option value="' + attr(p) + '"' + (v.periodicity === p ? ' selected' : '') + '>' + esc(p) + '</option>';
    }).join('');
    const dateOpts = DATE_ATTR.map(function (d) {
      return '<option value="' + attr(d) + '"' + (v.dateAttr === d ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('');
    const cmpOpts = Object.keys(COMPARE_MODE).map(function (k) {
      return '<option value="' + attr(k) + '"' + (v.compareMode === k ? ' selected' : '') + '>' + esc(COMPARE_MODE[k]) + '</option>';
    }).join('');
    const statusOpts = Object.keys(QUALITY_STATUS).map(function (k) {
      return '<option value="' + attr(k) + '"' + (v.status === k ? ' selected' : '') + '>' + esc(QUALITY_STATUS[k]) + '</option>';
    }).join('');

    const orgMs = multiSelect({ id: 'qf-orgs', label: '适用机构', req: true, allLabel: '全部（全省通用）',
      placeholder: '选择适用机构（可多选）', items: ORGS.map(function (o) { return o.name; }),
      values: (function () {
        const raw = v.applicableOrgs || [];
        if (!raw.length || raw.indexOf('全部') >= 0) return ['全部（全省通用）'];
        return raw;
      })() });
    const deptMs = multiSelect({ id: 'qf-depts', label: '适用科室', req: true, allLabel: '全部科室',
      placeholder: '选择适用科室（可多选）', search: true, custom: true,
      items: QUALITY_DEPTS.filter(function (d) { return d !== '全部科室'; }),
      values: (function () {
        const raw = v.applicableDepts || [];
        if (!raw.length || raw.indexOf('全部科室') >= 0 || raw.indexOf('全部') >= 0) return ['全部科室'];
        return raw;
      })() });
    const cancerMs = multiSelect({ id: 'qf-cancers', label: '适用癌种', req: true, allLabel: '全部癌种',
      placeholder: '选择适用癌种（可多选）', search: true,
      items: CANCER_OPTIONS.filter(function (c) { return c !== '全癌种' && c !== '全部癌种'; }),
      values: (function () {
        const raw = v.applicableCancers || [];
        if (!raw.length || raw.indexOf('全部癌种') >= 0 || raw.indexOf('全部') >= 0) return ['全部癌种'];
        return raw;
      })() });
    const grp = function (title) { return '<div class="cp-group-title">' + esc(title) + '</div>'; };
    const body =
      grp('指标定义') +
      '<div class="cp-form-grid">' +
      fieldRow('指标编码', '<input id="qf-id" class="cp-in" value="' + esc(v.indicatorId || (isEdit ? '' : nextIndicatorId())) + '" readonly>', false) +
      fieldRow('指标名称', '<input id="qf-name" class="cp-in" value="' + esc(v.indicatorName || '') + '" placeholder="如 肿瘤手术患者术后30天死亡率">', true) +
      fieldRow('质量分类', '<select id="qf-type" class="cp-in">' + typeOpts + '</select>', true) +
      fieldRow('指标依据', '<input id="qf-basis" class="cp-in" value="' + esc(v.basis || '') + '" placeholder="如 国卫办医政函〔2023〕66号 第N条">', false) +
      '</div>' +
      grp('适用范围') + orgMs.html + deptMs.html + cancerMs.html +
      grp('计算口径') +
      '<div class="cp-form-grid">' +
      fieldRow('统计方式', '<select id="qf-method" class="cp-in">' + methodOpts + '</select>', true) +
      fieldRow('计量单位', '<input id="qf-unit" class="cp-in" value="' + esc(v.unit || '') + '" placeholder="如 % / 日 / 例">', true) +
      fieldRow('观察窗口', '<input id="qf-window" class="cp-in" value="' + esc(v.windowNote || '') + '" placeholder="如 术后30天内">', false) +
      '</div>' +
      '<div class="cp-form-grid">' +
      fieldRow('计算公式', '<textarea id="qf-formula" class="cp-in" rows="2" placeholder="如 术后30天内死亡例数 ÷ 同期肿瘤手术例数 × 100%">' + esc(v.formula || '') + '</textarea>', true, 'qf-formula', 'all') +
      fieldRow('分子 / 统计量定义', '<textarea id="qf-numer" class="cp-in" rows="2" placeholder="比例的符合条件病例数 / 均值的累计量 / 计数的计数对象">' + esc(v.numerator || '') + '</textarea>', false, 'qf-numer', 'all') +
      '<div id="qf-denom-wrap" class="cp-span-all">' + fieldRow('分母定义', '<textarea id="qf-denom" class="cp-in" rows="2" placeholder="统计样本与去重规则">' + esc(v.denominator || '') + '</textarea>', false, 'qf-denom') + '</div>' +
      fieldRow('排除情形', '<textarea id="qf-excl" class="cp-in" rows="2" placeholder="如 排除入院24小时内死亡、非肿瘤手术、单纯活检">' + esc(v.exclusions || '') + '</textarea>', false, 'qf-excl', 'all') +
      fieldRow('统计口径说明', '<textarea id="qf-caliber" class="cp-in" rows="2" placeholder="统计对象、纳入条件、计数与去重规则">' + esc(v.caliber || '') + '</textarea>', false, 'qf-caliber', 'all') +
      fieldRow('计算示例', '<textarea id="qf-example" class="cp-in" rows="2" placeholder="如 某季度手术200例、死亡3例，3 ÷ 200 × 100% = 1.5%">' + esc(v.calcExample || '') + '</textarea>', false, 'qf-example', 'all') +
      '</div>' +
      grp('数据与周期') +
      '<div class="cp-form-grid">' +
      fieldRow('统计频率', '<select id="qf-period" class="cp-in">' + periodicOpts + '</select>', true) +
      fieldRow('时间归属依据', '<select id="qf-dateattr" class="cp-in">' + dateOpts + '</select>', true) +
      '</div>' +
      grp('参考标准') +
      '<div class="cp-form-grid">' +
      fieldRow('比较方式', '<select id="qf-cmp" class="cp-in">' + cmpOpts + '</select>', true) +
      fieldRow('基准值 / 下限', '<input id="qf-basemin" class="cp-in" type="number" step="any" value="' + esc(v.baselineMin === undefined ? '' : v.baselineMin) + '" placeholder="单值比较填此栏">', false) +
      fieldRow('区间上限', '<input id="qf-basemax" class="cp-in" type="number" step="any" value="' + esc(v.baselineMax === undefined ? '' : v.baselineMax) + '" placeholder="仅区间方式需要">', false) +
      fieldRow('基准依据', '<input id="qf-basebasis" class="cp-in" value="' + esc(v.baselineBasis || '') + '" placeholder="如 国家质控指标 / 省均值 / 专家共识">', false) +
      '</div>' +
      grp('生效管理') +
      '<div class="cp-form-grid">' +
      fieldRow('口径版本', '<input id="qf-calver" class="cp-in" value="' + esc(v.caliberVersion || (isEdit ? '' : nextCaliberVersion())) + '" readonly>', false) +
      fieldRow('生效日期', '<input id="qf-effdate" class="cp-in" type="date" value="' + esc(v.effectiveDate || '') + '">', false) +
      fieldRow('启用状态', '<select id="qf-status" class="cp-in">' + statusOpts + '</select>', true) +
      '</div>' +
      '<div id="qf-err" class="cp-err" role="alert"></div>';

    const foot = '<button class="btn btn-ghost" data-close>取消</button>' +
      '<button class="btn btn-primary" onclick="saveQuality(' + jsArg(id || '') + ')">保存</button>';
    const mask = cpModal((isEdit ? '编辑' : '新增') + '考核指标', body, foot);
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
    /* multiSelect 必须挂载后 init 才有交互 */
    [orgMs, deptMs, cancerMs].forEach(function (ms) { try { ms.init(); } catch (e) {} });
    return mask;
  }

  function saveQuality(id) {
    const val = function (k) { const el = document.getElementById('qf-' + k); return el ? String(el.value).trim() : ''; };
    /* multiSelect 把选中项存隐藏 input（逗号分隔），全部项记为 allLabel */
    const msVals = function (k, allLabel) {
      const el = document.getElementById('qf-' + k);
      if (!el || !el.value) return [];
      const vals = String(el.value).split(',').filter(Boolean);
      if (vals.indexOf(allLabel) >= 0 || vals.indexOf('全部') >= 0) return [allLabel];
      return vals;
    };
    const fail = function (m) { const e = document.getElementById('qf-err'); if (e) e.textContent = m; cpToastMsg(m); return false; };

    const indicatorId = id || val('id') || nextIndicatorId();
    if (!id && qualityIndicators.some(function (x) { return x.indicatorId === indicatorId; })) return fail('指标编码已存在：' + indicatorId);
    const name = val('name');
    if (!name) return fail('请填写指标名称');
    const formula = val('formula');
    if (!formula) return fail('请填写计算公式');
    const statMethod = val('method') || 'RATIO';
    const compareMode = val('cmp') || 'NONE';
    const orgs = msVals('orgs', '全部（全省通用）');
    const depts = msVals('depts', '全部科室');
    const cancers = msVals('cancers', '全部癌种');
    if (!orgs.length) return fail('请选择适用机构');
    if (!depts.length) return fail('请选择适用科室');
    if (!cancers.length) return fail('请选择适用癌种');

    const rec = {
      indicatorId: indicatorId,
      indicatorName: name,
      type: val('type'),
      basis: val('basis'),
      applicableOrgs: orgs,
      applicableDepts: depts,
      applicableCancers: cancers,
      statMethod: statMethod,
      unit: val('unit'),
      caliber: val('caliber'),
      numerator: val('numer'),
      denominator: statMethod === 'COUNT' ? '' : val('denom'),
      windowNote: val('window'),
      formula: formula,
      exclusions: val('excl'),
      calcExample: val('example'),
      periodicity: val('period'),
      dateAttr: val('dateattr'),
      compareMode: compareMode,
      baselineMin: compareMode === 'NONE' ? '' : val('basemin'),
      baselineMax: compareMode === 'RANGE' ? val('basemax') : '',
      baselineBasis: compareMode === 'NONE' ? '' : val('basebasis'),
      caliberVersion: id ? (val('calver') || nextCaliberVersion()) : nextCaliberVersion(),
      effectiveDate: val('effdate'),
      status: val('status')
    };

    if (id) {
      const hit = qualityIndicators.filter(function (x) { return x.indicatorId === id; })[0];
      if (!hit) return fail('指标不存在：' + id);
      Object.assign(hit, rec);
    } else {
      qualityIndicators.push(rec);
    }
    persistQuality();
    closeCpModals();
    cpToastMsg((id ? '已更新考核指标：' : '已新增考核指标：') + indicatorId, 'ok');
    renderPage(state.page);
    return true;
  }

  function deleteQuality(id) {
    const hit = qualityIndicators.filter(function (x) { return x.indicatorId === id; })[0];
    if (!hit) { cpToastMsg('指标不存在：' + id); return false; }
    const doDel = function () {
      const i = qualityIndicators.findIndex(function (x) { return x.indicatorId === id; });
      if (i < 0) { cpToastMsg('指标不存在'); return false; }
      qualityIndicators.splice(i, 1);
      persistQuality();
      cpToastMsg('已删除考核指标：' + id, 'ok');
      renderPage(state.page);
      return true;
    };
    const msg = '确认删除考核指标「' + hit.indicatorName + '（' + id + '）」？该指标口径将不再生效。';
    if (typeof window.showConfirm === 'function') window.showConfirm('删除确认', msg, doDel);
    else if (typeof window.confirm === 'function' && window.confirm(msg)) doDel();
    return true;
  }



  /* ==================== 页面 4：疑难病例收治特征库 ==================== */
  function renderComplex() {
    const f = state.complex, canWrite = isTechAdmin(), all = complexList();
    /* 个案筛选：机构 + 来源 + 收治日期区间（日期直接比较，周期由日期派生） */
    const list = all.filter(function (r) {
      return (f.org === 'ALL' || String(r.orgCode) === String(f.org))
        && (f.source === 'ALL' || String(r.source) === String(f.source))
        && (!f.dateStart || String(r.admitDate) >= f.dateStart)
        && (!f.dateEnd || String(r.admitDate) <= f.dateEnd);
    });
    const orgNameOfCode = function (code) { const D = getCAWData(); return D && D.orgName ? D.orgName(code) : code; };
    const ynBadge = function (b) { return (b === true || b === 'true' || b === 1 || b === '1') ? '<span class="badge badge-info">是</span>' : '<span class="badge badge-muted">否</span>'; };
    const rows = list.map(function (r) {
      const arg = jsArg(r.featureId);
      const chips = String(r.factors || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean)
        .map(function (s) { return '<span class="cp-chip">' + esc(s) + '</span>'; }).join('');
      return '<tr>' +
        '<td class="cp-nowrap"><button class="cp-id" onclick="showComplexDetail(' + arg + ')">' + esc(r.featureId) + '</button></td>' +
        '<td class="txt">' + esc(r.patientName) + '<div class="cp-sec">' + esc(r.patientId) + '</div></td>' +
        '<td class="txt">' + esc(orgNameOfCode(r.orgCode)) + '<div class="cp-sec">' + esc(r.orgCode) + '</div></td>' +
        '<td class="cp-nowrap">' + esc(r.admitDate) + '</td>' +
        '<td class="txt">' + esc(r.diagnosis) + '<div class="cp-sec">' + esc(r.icd10) + '</div></td>' +
        '<td class="code cp-nowrap">' + esc(r.stage) + '</td>' +
        '<td class="txt">' + (chips || '—') + '</td>' +
        '<td class="code">' + ynBadge(r.isLevel4) + '</td>' +
        '<td class="code">' + ynBadge(r.isMdt) + '</td>' +
        '<td class="code">' + ynBadge(r.isReferredBack) + '</td>' +
        '<td class="cp-num cp-nowrap">' + n2(r.cmi) + '</td>' +
        '<td class="code cp-nowrap">' + esc(r.source) + '</td>' +
        '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="showComplexDetail(' + arg + ')">详情</button>' +
        (canWrite ? '<button class="btn btn-outline btn-xs" onclick="openComplexForm(' + arg + ')">编辑</button><button class="btn btn-danger btn-xs" onclick="deleteComplex(' + arg + ')">删除</button>' : '') + '</td>' +
        '</tr>';
    }).join('');

    const opts = function (pairs, sel) { return pairs.map(function (o) {
      return '<option value="' + attr(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join(''); };
    const orgOpts = opts([['ALL', '全部机构']].concat(orgOptions()), f.org);
    const srcOpts = opts([['ALL', '全部来源']].concat(sourceOptions().map(function (s) { return [s, s]; })), f.source);

    return '<div class="cp-page">' +
      '<div class="cp-filter">' +
      '<div class="form-group" style="flex-grow:1.2;max-width:300px"><label>机构</label><select onchange="cpSet(\'complex\',\'org\',this.value)">' + orgOpts + '</select></div>' +
      '<div class="form-group" style="flex-grow:1;max-width:220px"><label>来源</label><select onchange="cpSet(\'complex\',\'source\',this.value)">' + srcOpts + '</select></div>' +
      '<div class="form-group"><label>开始日期</label><input type="date" value="' + attr(f.dateStart) + '" onchange="cpSet(\'complex\',\'dateStart\',this.value)"></div>' +
      '<div class="form-group"><label>结束日期</label><input type="date" value="' + attr(f.dateEnd) + '" onchange="cpSet(\'complex\',\'dateEnd\',this.value)"></div>' +
      '<div class="filter-actions"><button class="btn btn-outline btn-sm" onclick="cpResetComplex()">重置</button>' +
      (canWrite ? '<button class="btn btn-primary btn-sm" onclick="openComplexForm()">＋ 新增记录</button>' : '') +
      '<button class="btn btn-outline btn-sm" onclick="exportComplexCsv()">导出 CSV</button></div></div>' +
      '<div class="cp-table-wrap"><table class="cp-table" style="min-width:1860px"><thead><tr><th class="txt">特征记录ID</th><th class="txt">患者</th><th class="txt">机构</th><th class="code">收治日期</th><th class="txt">诊断</th><th class="code">临床分期</th><th class="txt">疑难特征</th><th class="code">四级手术</th><th class="code">MDT讨论</th><th class="code">外转回流</th><th class="num">CMI值</th><th class="code">数据来源</th><th class="ops">操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="13"><div class="cp-empty">暂无符合条件的个案记录</div></td></tr>') + '</tbody></table></div>' +
      '<div class="cp-note" style="margin-top:8px">共 ' + all.length + ' 条个案记录，当前筛选命中 ' + list.length + ' 条。</div>' +
      '</div>';
  }
  function cpResetComplex() { state.complex = { org: 'ALL', source: 'ALL', dateStart: '', dateEnd: '' }; renderPage(state.page); }

  function openComplexForm(id) {
    if (!requireTechAdmin()) return;
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    const rec = id ? a3.get('complex', id) : null;
    if (id && !rec) { cpToastMsg('特征记录不存在'); return; }
    const isEdit = !!rec, v = rec || {};
    const nextId = function () {
      const exist = {};
      complexList().forEach(function (r) { exist[r.featureId] = 1; });
      let n = 1; while (exist['CF-JX-A01-' + n]) n++;
      return 'CF-JX-A01-' + n;
    };
    const yesNoOf = function (b) { return (b === true || b === 'true' || b === 1 || b === '1') ? '是' : '否'; };
    const sel = function (id, options, cur) {
      return '<select class="cp-in" id="cf-' + id + '">' + options.map(function (o) {
        return '<option value="' + attr(o) + '"' + (String(o) === String(cur) ? ' selected' : '') + '>' + esc(o) + '</option>';
      }).join('') + '</select>';
    };
    const inp = function (key, id, type, placeholder, val) {
      return fieldRow(COMPLEX_FIELD_LABELS[key],
        '<input class="cp-in" id="cf-' + id + '" type="' + type + '" value="' + attr(val == null ? '' : val) + '" placeholder="' + attr(placeholder) + '"' + (type === 'number' ? ' step="any" min="0"' : '') + '>', true, 'cf-' + id);
    };
    /* 疑难特征：复用判定规则 8 项的复选组；来源为系统字段仅展示 */
    const curFactors = String(v.factors || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
    const factorBox = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px 10px">' +
      COMPLEX_FACTOR_LABELS.map(function (lb) {
        return '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#475569"><input type="checkbox" class="cf-factor" value="' + attr(lb) + '"' + (curFactors.indexOf(lb) >= 0 ? ' checked' : '') + '>' + esc(lb) + '</label>';
      }).join('') + '</div>';
    const body =
      '<div class="cp-form-grid">' +
      inp('featureId', 'id', 'text', '特征记录唯一编码', v.featureId || (!isEdit ? nextId() : '')).replace('class="cp-in"', 'class="cp-in"' + (isEdit ? ' disabled' : '')) +
      fieldRow('机构', '<select class="cp-in" id="cf-org">' + orgOptions().map(function (o) {
        return '<option value="' + attr(o[0]) + '"' + (String(o[0]) === String(v.orgCode || '') ? ' selected' : '') + '>' + esc(o[1]) + '（' + esc(o[0]) + '）</option>';
      }).join('') + '</select>', true, 'cf-org') +
      inp('patientName', 'pname', 'text', '患者姓名', v.patientName) +
      inp('patientId', 'pid', 'text', '病案号', v.patientId) +
      fieldRow('性别', sel('sex', ['男', '女'], v.sex || '男'), true, 'cf-sex') +
      inp('age', 'age', 'number', '岁', v.age) +
      inp('admitDate', 'admit', 'date', '', v.admitDate) +
      inp('icd10', 'icd', 'text', '如 C34.1', v.icd10) +
      inp('diagnosis', 'dx', 'text', '诊断名称', v.diagnosis) +
      fieldRow('临床分期', sel('stage', COMPLEX_STAGE, v.stage || '不详'), true, 'cf-stage') +
      fieldRow('疑难特征', factorBox, true, 'cf-factors') +
      fieldRow('四级手术', sel('l4', ['是', '否'], yesNoOf(v.isLevel4)), true, 'cf-l4') +
      fieldRow('MDT讨论', sel('mdt', ['是', '否'], yesNoOf(v.isMdt)), true, 'cf-mdt') +
      fieldRow('外转回流', sel('back', ['是', '否'], yesNoOf(v.isReferredBack)), true, 'cf-back') +
      inp('cmi', 'cmi', 'number', '如 1.82', v.cmi) +
      fieldRow('数据来源', '<input class="cp-in" value="' + attr(v.source || (isEdit ? '' : '手动上传')) + '" disabled>', true, 'cf-sourceRO') +
      '</div><div class="cp-err" id="cf-err" role="alert"></div>';
    const foot = '<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary" onclick="saveComplex(' + jsArg(id || '') + ')">保存</button>';
    const mask = cpModal((isEdit ? '编辑' : '新增') + '疑难病例个案记录', body, foot, true);
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
    return mask;
  }

  function saveComplex(id) {
    if (!requireTechAdmin()) return false;
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return false; }
    const errEl = document.getElementById('cf-err');
    const fail = function (m) { if (errEl) errEl.textContent = m; cpToastMsg(m); return false; };
    const input = function (k) { const el = document.getElementById('cf-' + k); return el ? el.value.trim() : ''; };
    const factors = Array.prototype.map.call(document.querySelectorAll('.cf-factor:checked'), function (cb) { return cb.value; });
    const rec = {
      featureId: id || input('id'), orgCode: input('org'),
      patientName: input('pname'), patientId: input('pid'),
      sex: input('sex'), age: input('age'), admitDate: input('admit'),
      icd10: input('icd'), diagnosis: input('dx'), stage: input('stage'),
      factors: factors.join(','), isLevel4: input('l4'), isMdt: input('mdt'),
      isReferredBack: input('back'), cmi: input('cmi')
    };
    /* source 为系统字段：不在表单，由 A3 入口逻辑带入（新建=手动上传，编辑=保留原值） */
    const missing = COMPLEX_REQUIRED.filter(function (k) { return k !== 'featureId' && k !== 'source' && !rec[k]; });
    if (missing.length) return fail('请填写必填项：' + missing.map(function (k) { return COMPLEX_FIELD_LABELS[k]; }).join('、'));
    if (!/^\d+$/.test(rec.age) || Number(rec.age) < 0) return fail('年龄须为非负整数');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.admitDate)) return fail('收治日期格式应为 YYYY-MM-DD');
    if (!isFinite(Number(rec.cmi)) || Number(rec.cmi) < 0) return fail('CMI值须为非负数');
    rec.age = Number(rec.age); rec.cmi = Number(rec.cmi);
    rec.isLevel4 = rec.isLevel4 === '是'; rec.isMdt = rec.isMdt === '是'; rec.isReferredBack = rec.isReferredBack === '是';
    const bad = factors.filter(function (s) { return COMPLEX_FACTOR_LABELS.indexOf(s) < 0; });
    if (bad.length) return fail('疑难特征须从判定规则中选取：' + bad.join('、'));
    const orgs = orgOptions().map(function (o) { return String(o[0]); });
    if (orgs.indexOf(rec.orgCode) < 0) return fail('机构编码须从机构主数据选取：' + rec.orgCode);
    const res = id ? a3.update('complex', id, rec) : a3.create('complex', rec);
    if (!res.ok) return fail(res.error || '保存失败');
    closeCpModals();
    cpToastMsg((id ? '已更新' : '已新增') + '个案记录：' + (res.record && res.record.featureId ? res.record.featureId : id), 'ok');
    renderPage(state.page);
    return true;
  }

  function deleteComplex(id) {
    if (!requireTechAdmin()) return false;
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    const rec = a3.get('complex', id);
    if (!rec) { cpToastMsg('特征记录不存在'); return; }
    const doDel = function () {
      const res = a3.remove('complex', id);
      if (!res.ok) { cpToastMsg(res.error || '删除失败'); return; }
      cpToastMsg('已删除个案记录：' + id, 'ok');
      renderPage(state.page);
    };
    if (typeof window.showConfirm === 'function') window.showConfirm('删除确认', '确认删除该疑难病例个案记录（' + esc(id) + '）？删除后不可恢复。', doDel);
    else doDel();
  }

  function showComplexDetail(id) {
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    const r = a3.get('complex', id);
    if (!r) return;
    const D = getCAWData();
    const yn = function (b) { return (b === true || b === 'true' || b === 1 || b === '1') ? '是' : '否'; };
    const rows = COMPLEX_REQUIRED.map(function (k) {
      let val = r[k];
      if (k === 'orgCode') val = (D && D.orgName ? D.orgName(val) : val) + '（' + val + '）';
      if (COMPLEX_BOOL_KEYS.indexOf(k) >= 0) val = yn(val);
      let cell = esc(val);
      if (k === 'factors') cell = String(val || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean)
        .map(function (s) { return '<span class="cp-chip">' + esc(s) + '</span>'; }).join('') || '—';
      return [esc(COMPLEX_FIELD_LABELS[k]), cell];
    });
    const foot = '<button class="btn btn-ghost" data-close>关闭</button>' + (isTechAdmin() ? '<button class="btn btn-primary" onclick="openComplexForm(' + jsArg(r.featureId) + ')">编辑</button>' : '');
    const mask = cpModal('疑难病例个案记录详情 · ' + r.featureId, detailTable(rows), foot, true);
    mask.querySelector('[data-close]').addEventListener('click', function () { mask.remove(); });
  }

  function exportComplexCsv() {
    const a3 = getA3();
    if (!a3) { cpToastMsg('数据层未就绪'); return; }
    /* 与页面筛选同口径：机构 + 来源 + 收治日期区间 */
    const f = state.complex;
    const rows = complexList().filter(function (r) {
      return (f.org === 'ALL' || String(r.orgCode) === String(f.org))
        && (f.source === 'ALL' || String(r.source) === String(f.source))
        && (!f.dateStart || String(r.admitDate) >= f.dateStart)
        && (!f.dateEnd || String(r.admitDate) <= f.dateEnd);
    });
    const D = getCAWData();
    const fields = (D && D.FIELDS && D.FIELDS.complex) || [];
    if (!fields.length || !D.csvCell) { cpToastMsg('数据层字段定义缺失'); return; }
    const lines = [fields.map(function (x) { return D.csvCell(x[1]); }).join(',')];
    rows.forEach(function (r) { lines.push(fields.map(function (x) { return D.csvCell(r[x[0]]); }).join(',')); });
    const name = '疑难病例收治特征记录_' + new Date().toISOString().slice(0, 10) + '.csv';
    const ok = cpDownload(name, '\uFEFF' + lines.join('\r\n'), 'text/csv');
    cpToastMsg(ok ? '已导出 ' + rows.length + ' 条记录 → ' + name : '导出失败（浏览器不支持）', ok ? 'ok' : '');
  }

  /* ==================== 路由与导出 ==================== */
  function renderCapabilityPage(pageId) {
    if (!OWNED_IDS.includes(pageId)) return null;
    closeCpModals();
    state.page = pageId;
    if (pageId === 'cap-catalog') return renderCatalog();
    if (pageId === 'cap-records') return renderRecords();
    if (pageId === 'cap-quality') return renderQuality();
    if (pageId === 'cap-complex') return renderComplex();
    return '<div class="cp-page"><div class="cp-empty">页面开发中</div></div>';
  }

  /* 渲染后按项目统一规范自动测量筛选下拉宽度（各模块共用 autoSizeSelects） */
  function cpAfterRender() {
    try { if (typeof window.autoSizeSelects === 'function') window.autoSizeSelects(); } catch (e) {}
  }

  const publicApi = {
    ORGS, techCatalog, techRecords, qualityDefs, complexCases,
    complexProfile,
    cpSet, cpToastMsg, cpResetCatalog, cpResetRecords, cpResetQuality, cpResetComplex, closeCpModals,
    showTechDetail, showTechOrgs,
    showQualityDetail, showComplexDetail,
    openTechForm, saveTech, deleteTech,
    openQualityForm, saveQuality, deleteQuality,
    openComplexForm, saveComplex, deleteComplex, exportComplexCsv,
    openRecordForm, saveRecord, deleteRecord, exportRecordsCsv, showRecordDetail,
    renderCapabilityPage
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = publicApi;
  if (typeof window !== 'undefined') {
    Object.assign(window, publicApi);
    window.capabilityPageIds = OWNED_IDS.slice();
  }






})();
