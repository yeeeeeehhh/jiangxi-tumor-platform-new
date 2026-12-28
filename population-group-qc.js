/* ==========================================================================
 * 人群纳管质控（population-group-qc.js）
 *
 * 页面只有两层：
 *   ① 单一质控清单：纳管质控 pg-stage|enroll
 *        菜单入口 id 仍为 pg-workbench，兼容旧链接，直接进入「纳管质控」；
 *        不提供质控工作台、待办队列、首页与健康档案质控页面，
 *        以及纳管质控页顶部的三条预警条（应纳未纳 / 档案更新滞后 / 档案低质量）及其名单弹窗。
 *        低质量档案改在筛选条「档案质量」下拉与「处理」抽屉顶部只读展示（含通知时间）。
 *   ② 记录详情：纳管 pg-case|enroll|<ID>
 *        判定、现存问题摘要、意见表单、日志（顶部四步进度条 / 卡点提示 / KPI 卡已删除）
 *      待纳管患者 pg-case|patient|<患者ID>（应纳未纳，可一键补建纳管）
 *
 * 所有数据与判定来自 population-group-qc-data.js（window.PGCD）。
 * 健康档案数据仍供纳管画像、链路状态及分组引擎使用，不再单独提供质控页面；
 * 档案质量/滞后由数据层判定驱动纳管链路的卡点；不再恢复顶部预警条与名单弹窗，
 * 但「处理」抽屉顶部会只读展示低质量判定、严重问题与通知时间（数据来自档案 notifiedAt）。
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.PGCD, U = window.qcUI;
  if (!D || !U) return;
  var E = D.esc;

  var ENTRY = 'pg-workbench';
  var STAGE = 'pg-stage|';
  var CASE = 'pg-case|';
  /* 单一清单：只保留纳管质控，不设页签条 */
  var STAGE_CN = { enroll: '纳管' };

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .pg-page{min-width:0}',
    /* 分组与干预记录：四列固定宽表，长文本（干预记录 / 多分组名）折行显示，不产生横向滚动 */
    /* 记录详情三大板块：患者标准化健康档案 / 纳管信息 / 分组与干预信息 */
    '#pageContainer .pg-sec{background:#fff;border:1px solid var(--border);border-radius:8px;overflow:hidden;margin-bottom:16px}',
    '#pageContainer .pg-sec-hd{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;min-height:46px;padding:10px 16px;border-bottom:1px solid var(--border);background:#f7fafc}',
    '#pageContainer .pg-sec-no{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:#244765;color:#fff;font-size:12px;font-weight:700;line-height:1}',
    '#pageContainer .pg-sec-tt{font-size:15px;font-weight:700;line-height:1.4;color:#1f2937}',
    '#pageContainer .pg-sec-sub{font-size:12px;font-weight:400;color:#94a3b8;margin-left:2px}',
    '#pageContainer .pg-sec-meta{margin-left:auto;display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12px;color:#64748b}',
    '#pageContainer .pg-sec-acts{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '#pageContainer .pg-sec-bd{padding:14px 16px 16px}',
    /* 详情页末尾留痕：问题项清单 + 质控记录 */
    '#pageContainer .pg-tail{background:#fff;border:1px solid var(--border);border-radius:8px;margin-bottom:16px;padding:14px 16px 16px}',
    /* 健康档案 01：筛查信息采用来源系统同款数据网格；列多时仅表格内横向滚动，页面不撑宽 */
    '#pageContainer .pg-screen-tbl{max-width:100%}',
    '#pageContainer .pg-screen-tbl .qc-tw{margin:0;border:1px solid #e4e7ec;border-radius:4px;background:#fff;overflow-x:auto;overflow-y:hidden}',
    '#pageContainer .pg-screen-tbl table.qc-tbl{width:100%;min-width:1366px;margin:0;border-collapse:separate;border-spacing:0;table-layout:fixed}',
    '#pageContainer .pg-screen-tbl table.qc-tbl th{height:40px;padding:0 12px;background:#f2f4f7;color:#344054;font-size:12px;font-weight:700;line-height:18px;text-align:left;white-space:nowrap;border:0;border-right:1px solid #e4e7ec;border-bottom:1px solid #dfe3e8;overflow:hidden;text-overflow:ellipsis}',
    '#pageContainer .pg-screen-tbl table.qc-tbl td{height:46px;padding:8px 12px;background:transparent;color:#344054;font-size:12.5px;line-height:1.6;text-align:left;white-space:nowrap!important;border:0;border-right:1px solid #eef0f3;border-bottom:1px solid #eef0f3;overflow:hidden;text-overflow:ellipsis}',
    '#pageContainer .pg-screen-tbl table.qc-tbl th:last-child,#pageContainer .pg-screen-tbl table.qc-tbl td:last-child{border-right:0}',
    '#pageContainer .pg-screen-tbl table.qc-tbl tbody tr:last-child td{border-bottom:0}',
    '#pageContainer .pg-screen-tbl table.qc-tbl tbody tr:hover td{background:#f8fafc}',
    '#pageContainer .pg-screen-tbl table.qc-tbl .badge{margin:0;vertical-align:middle}',
    '#pageContainer .pg-screen-tbl .pg-cell-muted{color:#98a2b3}',
    '#pageContainer .pg-sub{display:flex;align-items:center;gap:6px;margin:16px 0 8px;font-size:13px;font-weight:700;line-height:1.5;color:#244765}',
    '#pageContainer .pg-sub:first-child{margin-top:0}',
    '#pageContainer .pg-sub::before{content:"";flex:none;width:3px;height:13px;border-radius:2px;background:#244765}',
    '#pageContainer .pg-sub em{font-style:normal;font-size:12px;font-weight:400;color:#94a3b8;margin-left:2px}',
    '#pageContainer .pg-archbar{display:flex;flex-wrap:wrap;align-items:center;gap:5px 18px;padding:9px 12px;margin-bottom:14px;border:1px solid #d7e3ec;border-radius:6px;background:#f4f8fb;color:#64748b;font-size:12px;line-height:1.65}',
    '#pageContainer .pg-archbar b{color:#334155;font-weight:600}',
    '#pageContainer .pg-archbar .badge{margin-left:2px}',
    '#pageContainer .pg-req{color:#dc2626;margin-left:2px;font-weight:600}',
    '#pageContainer .pg-arch-empty{padding:9px 12px;margin-bottom:14px;border:1px solid #f0e0c8;border-left:3px solid #d98b2b;border-radius:4px;background:#fffbf5;color:#7a4a00;font-size:12.5px;line-height:1.65}',
    /* 纳管信息：核心字段 + 单行校验摘要 + 条件预警 */
    '#pageContainer .pg-enr-tag{display:inline-block;margin-left:3px;padding:0 6px;border-radius:4px;background:#eef3f8;color:#3b5d7d;font-size:11px;font-weight:500;line-height:18px;vertical-align:1px}',
    '#pageContainer .pg-enr-checks{display:flex;flex-wrap:wrap;align-items:center;gap:6px 22px;margin-top:14px;padding:8px 12px;border:1px solid #e4e7ec;border-radius:6px;background:#f8fafc;color:#475467;font-size:12px;line-height:1.6}',
    '#pageContainer .pg-enr-chk{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0}',
    '#pageContainer .pg-enr-chk em{font-style:normal;color:#667085;white-space:nowrap}',
    '#pageContainer .pg-enr-chk .badge{margin:0}',
    '#pageContainer .pg-enr-val{color:#475467}',
    '#pageContainer .pg-enr-alerts{display:flex;flex-direction:column;gap:8px;margin-top:8px}',
    '#pageContainer .pg-enr-alert{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 12px;border:1px solid #fedf89;border-radius:6px;background:#fffaeb;color:#93370d;font-size:12.5px;line-height:1.65}',
    '#pageContainer .pg-enr-alert.is-danger{border-color:#fecdca;background:#fef3f2;color:#912018}',
    '#pageContainer .pg-enr-alert-tag{font-weight:700;white-space:nowrap}',
    '#pageContainer .pg-sec table.qc-tbl td{white-space:normal;word-break:break-word}',
    '#pageContainer .pg-sec .pg-ok{margin-bottom:0}',
    '#pageContainer .pg-crumb{font-size:12px;color:#64748b;margin-bottom:10px}',
    '#pageContainer .pg-crumb a{color:#3a6491;cursor:pointer;text-decoration:none}',
    '#pageContainer .pg-crumb a:hover{text-decoration:underline}',
    '#pageContainer .pg-crumb i{font-style:normal;color:#cbd5e1;margin:0 6px}',
    '#pageContainer .pg-done-btn{display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:58px;padding:2px 8px;border:1px solid #b7dfc4;border-radius:5px;background:#ecfdf3;color:#157347;font-size:12px;font-weight:600;line-height:1.55;white-space:nowrap;font-family:inherit;cursor:default;opacity:1}',
    '#pageContainer .pg-done-btn::before{content:"✓";font-weight:700}',
    '#pageContainer .pg-done-btn[disabled]{color:#157347;background:#ecfdf3;border-color:#b7dfc4;cursor:default;opacity:1}',
    '#pageContainer .pg-src{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;color:#64748b;margin:-6px 0 12px;padding:0 2px}',
    '#pageContainer .pg-src .k{color:#94a3b8}',
    '#pageContainer .pg-src .v{color:#334155;font-weight:600}',
    '#pageContainer .pg-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;margin-bottom:12px}',
    '#pageContainer .pg-bar .acts{display:flex;flex-wrap:wrap;gap:8px}',
    '#pageContainer .pg-bar .pg-hint{margin-left:auto;font-size:12px;color:#94a3b8}',
    /* 筛选条：单行紧凑工具条（搜索框自适应 + 下拉随内容宽 + 操作靠右），窄屏自动换行 */
    '#pageContainer .pg-filter{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:#fff;margin-bottom:12px}',
    '#pageContainer .pg-filter .pgf-item{display:inline-flex;align-items:center;gap:5px;flex:none;min-width:0}',
    '#pageContainer .pg-filter .pgf-item label{font-size:12px;color:#64748b;white-space:nowrap;margin:0}',
    '#pageContainer .pg-filter .pgf-search{flex:1 1 150px;min-width:120px;display:flex}',
    '#pageContainer .pg-filter .pgf-search input{width:100%;min-width:0}',
    '#pageContainer .pg-filter select,#pageContainer .pg-filter input{height:30px;padding:0 7px;border:1px solid var(--border);border-radius:5px;font-size:12px;line-height:28px;background:#fff;color:#334155;box-sizing:border-box;font-family:inherit}',
    '#pageContainer .pg-filter select{width:auto;max-width:124px;padding-right:4px;cursor:pointer}',
    '#pageContainer .pg-filter select:focus,#pageContainer .pg-filter input:focus{outline:none;border-color:#244765;box-shadow:0 0 0 2px rgba(36,71,101,.12)}',
    '#pageContainer .pg-filter .acts{display:flex;gap:6px;justify-content:flex-end;margin-left:auto;flex:none}',
    '#pageContainer .pg-filter .acts .btn{height:30px;padding:0 8px;font-size:12px;line-height:28px}',
    '@media (max-width:900px){#pageContainer .pg-filter .pgf-search{flex-basis:100%;order:-1}}',
    '#pageContainer .pg-form label{display:block;font-size:12px;color:#64748b;margin-bottom:4px}',
    '#pageContainer .pg-form input,#pageContainer .pg-form select,#pageContainer .pg-form textarea{width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:5px;font-size:13px;background:#fff;box-sizing:border-box}',
    '#pageContainer .pg-form textarea{min-height:70px;resize:vertical}',
    '#pageContainer .pg-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}',
    '#pageContainer .pg-form .fi{margin-bottom:10px}',
    '#pageContainer .pg-form .hintx{font-size:12px;color:#94a3b8;margin-top:4px}',
    '#pageContainer .pg-warn{background:#fff8ee;border-left:3px solid #d98b2b;padding:9px 12px;border-radius:4px;margin-bottom:12px;font-size:13px;color:#7a4a00;line-height:1.6}',
    '#pageContainer .pg-ok{background:#f1f8f2;border-left:3px solid #2e7d32;padding:9px 12px;border-radius:4px;margin-bottom:12px;font-size:13px;color:#1b5e20}',
    '#pageContainer .pg-err{background:#fef2f2;border-left:3px solid #dc2626;padding:9px 12px;border-radius:4px;margin-bottom:12px;font-size:13px;color:#991b1b;line-height:1.6}',
    '#pageContainer .pg-cond{font-family:ui-monospace,Consolas,monospace;font-size:12px;background:#f1f5f9;padding:2px 6px;border-radius:4px;color:#334155}',
        '#pageContainer .pg-seg{display:flex;gap:4px;flex-wrap:wrap}',
    '#pageContainer .pg-seg button{padding:3px 10px;border:1px solid var(--border);background:#fff;border-radius:5px;font-size:12px;color:#475569;cursor:pointer}',
    '#pageContainer .pg-seg button.on{background:#244765;border-color:#244765;color:#fff}',
    /* 纳管「处理」侧拉抽屉：只承载处理记录与质控建议表单 */
    '.pgd-mask{position:fixed;inset:0;z-index:1300;display:flex;justify-content:flex-end;padding:8px;background:rgba(15,23,42,.42);animation:pgdFade .18s ease-out}',
    '.pgd-drawer{width:min(600px,calc(100vw - 16px));height:100%;display:flex;flex-direction:column;background:#fff;border-radius:18px;box-shadow:-18px 0 46px rgba(15,23,42,.2);overflow:hidden;animation:pgdSlide .22s ease-out}',
    '.pgd-hd{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:18px 22px 15px;border-bottom:1px solid #e4e7ec;background:#fff}',
    '.pgd-name{margin:0;font-size:19px;line-height:1.4;font-weight:700;color:#0f172a;word-break:break-all}',
    '.pgd-sub{display:flex;align-items:center;flex-wrap:wrap;gap:5px 8px;margin-top:5px;font-size:12.5px;line-height:1.6;color:#667085;word-break:break-word}',
    '.pgd-sub b{font-weight:600;color:#344054}',
    '.pgd-acts{display:flex;align-items:center;gap:8px;flex:none}',
    '.pgd-close{flex:none;min-width:62px;padding:7px 16px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:#1f2937;font-size:14px;line-height:1.35;cursor:pointer;transition:background .15s,border-color .15s}',
    '.pgd-close:hover{background:#f9fafb;border-color:#98a2b3}',
    '.pgd-close:focus-visible{outline:2px solid #244765;outline-offset:2px}',
    '.pgd-bd{flex:1;min-height:0;overflow-y:auto;padding:16px 22px 24px;background:#f6f8fb}',
    '.pgd-state{display:inline-flex;align-items:center;gap:4px;margin-left:2px;padding-left:9px;border-left:1px solid #e4e7ec}',
    '.pgd-block{margin:0 0 14px;padding:16px 16px 18px;border:1px solid #e4e7ec;border-radius:12px;background:#fff}',
    '.pgd-block:last-child{margin-bottom:0}',
    '.pgd-block-hd{display:flex;align-items:center;gap:8px;margin-bottom:12px}',
    '.pgd-sec-title{display:flex;align-items:center;gap:7px;margin:0;font-size:15px;line-height:1.4;font-weight:700;color:#1f2937}',
    '.pgd-sec-title::before{content:"";flex:none;width:3px;height:14px;border-radius:2px;background:#244765}',
    '.pgd-count{display:inline-flex;align-items:center;justify-content:center;min-width:38px;padding:1px 8px;border-radius:10px;background:#eef2f6;color:#475467;font-size:12px;line-height:1.6;font-weight:500}',
    '.pgd-block-tip{margin-left:auto;font-size:12px;line-height:1.6;color:#98a2b3}',
    '.pgd-hist{display:flex;flex-direction:column;gap:10px}',
    '.pgd-hist-item{padding:11px 13px 11px 14px;border:1px solid #e4e7ec;border-left:3px solid #244765;border-radius:8px;background:#fbfcfe}',
    '.pgd-hist-top{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}',
    '.pgd-hist-action{font-size:13.5px;line-height:1.55;font-weight:600;color:#1f2937}',
    '.pgd-hist-time{margin-left:auto;flex:none;font-size:12px;line-height:1.55;color:#98a2b3;white-space:nowrap}',
    '.pgd-hist-note{margin-top:5px;font-size:13px;line-height:1.7;color:#475467;white-space:pre-wrap;overflow-wrap:anywhere}',
    '.pgd-hist-by{margin-top:6px;font-size:12px;line-height:1.55;color:#98a2b3}',
    '.pgd-empty{padding:22px 12px;border:1px dashed #d0d5dd;border-radius:8px;background:#fafbfc;text-align:center;font-size:13px;line-height:1.65;color:#98a2b3}',
    '.pgd-form .row3{gap:10px 12px}',
    '.pgd-form .pgd-form-foot{display:flex;align-items:center;justify-content:space-between;gap:10px 12px;flex-wrap:wrap;margin-top:4px;padding-top:14px;border-top:1px dashed #e4e7ec}',
    '.pgd-form-note{flex:1 1 180px;font-size:12px;line-height:1.6;color:#98a2b3}',
    '.pgd-form .pgd-submit{padding:8px 18px}',
    '@media(max-width:560px){.pgd-form .row3{grid-template-columns:1fr}.pgd-hist-time{margin-left:0}}',
    '.pgd-archive-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;margin:0 0 12px;padding:10px 14px;border:1px solid #d7e3ec;border-radius:9px;background:#f4f8fb;color:#667085;font-size:12px;line-height:1.65}',
    '.pgd-archive-tag{display:inline-flex;align-items:center;padding:1px 9px;border-radius:5px;background:#244765;color:#fff;font-size:12px;font-weight:600;line-height:1.65}',
    '.pgd-archive-meta{overflow-wrap:anywhere;word-break:break-word}',
    '.pgd-archive-meta b{color:#344054;font-weight:600}',
    '.pgd-no-archive{margin:0 0 12px;padding:10px 12px;border-left:3px solid #d98b2b;border-radius:4px;background:#fff8ee;color:#7a4a00;font-size:13px;line-height:1.65}',
    '.pgd-info{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:1.6}',
    '.pgd-info th,.pgd-info td{padding:10px 14px;border:1px solid #e4e7ec;vertical-align:middle;text-align:left;overflow-wrap:anywhere;word-break:break-word}',
    '.pgd-info th{width:22%;background:#f8fafc;color:#475467;font-weight:400}',
    '.pgd-info td{width:28%;color:#1f2937;background:#fff}',
    '.pgd-risk{display:inline-block;padding:1px 9px;border-radius:5px;background:#fef2f2;color:#b42318;font-size:13px;font-weight:600;line-height:1.55}',
    '.pgd-risk.dx{background:#eef4fa;color:#244765}',
    '.pgd-sec{margin:24px 0 10px;font-size:16px;line-height:1.4;font-weight:700;color:#1f2937}',
    '.pgd-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:1.6}',
    '.pgd-table th,.pgd-table td{padding:11px 14px;border:1px solid #e4e7ec;text-align:left;vertical-align:middle;overflow-wrap:anywhere;word-break:break-word}',
    '.pgd-table th{background:#f8fafc;color:#475467;font-weight:500}',
    '.pgd-table td{color:#1f2937;background:#fff}',
    '.pgd-table .r{text-align:right;color:#475467}',
    '.pgd-table .empty td{height:54px;text-align:center;color:#98a2b3}',
    '.pgd-table .blank td{height:46px}',
    '.pgd-issues{display:flex;flex-direction:column;gap:8px}',
    '.pgd-issue{border:1px solid #e4e7ec;border-left:3px solid #b91c1c;border-radius:8px;background:#fff;padding:10px 12px}',
    '.pgd-issue-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px;line-height:1.5;font-weight:600;color:#1f2937}',
    '.pgd-issue-desc{margin-top:6px;font-size:13px;line-height:1.6;color:#334155}',
    '.pgd-archive-lq{margin:0 0 14px;padding:12px 14px;border:1px solid #f1c4c4;border-left:3px solid #b91c1c;border-radius:8px;background:#fffafa}',
    '.pgd-archive-lq-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px;line-height:1.5;font-weight:600;color:#1f2937;margin-bottom:6px}',
    '.pgd-archive-lq-badge{display:inline-flex;align-items:center;padding:1px 9px;border-radius:5px;background:#dc2626;color:#fff;font-size:12px;font-weight:600;line-height:1.6}',
    '.pgd-archive-lq-score{font-size:12px;color:#667085;font-weight:400;margin-left:auto}',
    '.pgd-archive-lq-desc{margin:0 0 6px;font-size:12px;line-height:1.65;color:#667085}',
    '.pgd-archive-lq-issue{margin:0;padding-left:18px;font-size:13px;line-height:1.65;color:#334155}',
    '.pgd-archive-lq-issue li{margin:0 0 2px}',
    '.pgd-archive-lq-issue em{font-style:normal;color:#64748b}',
    '.pgd-archive-lq-notify{margin-top:8px;padding-top:8px;border-top:1px dashed #e4e7ec;font-size:12px;line-height:1.65;color:#475467}',
    '.pgd-archive-lq-notify b{color:#b42318;font-weight:600}',
    '#pageContainer .pg-lq-other{color:#64748b}',
    '.pgd-issue-suggest{margin-top:4px;font-size:12px;line-height:1.6;color:#64748b}',
    '.pgd-rect{padding:16px;border:1px solid #e4e7ec;border-radius:10px;background:#fbfcfe}',
    '.pgd-field{margin-bottom:12px}',
    '.pgd-field label{display:block;margin-bottom:6px;color:#475467;font-size:13px;line-height:1.5}',
    '.pgd-field textarea,.pgd-field select,.pgd-field input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d0d5dd;border-radius:6px;background:#fff;color:#1f2937;font-size:13px;line-height:1.5;font-family:inherit}',
    '.pgd-field textarea{min-height:76px;resize:vertical}',
    '.pgd-field textarea:focus,.pgd-field select:focus,.pgd-field input:focus{outline:none;border-color:#244765;box-shadow:0 0 0 2px rgba(36,71,101,.12)}',
    '.pgd-row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.pgd-tip{margin:0 0 14px;padding:9px 12px;border-left:3px solid #d98b2b;border-radius:4px;background:#fff8ee;color:#7a4a00;font-size:13px;line-height:1.65}',
    '.pgd-rect-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}',
    '.pgd-rect-state{font-size:12px;color:#667085}',
    '.pgd-rect-state b{color:#1f2937}',
    '.pgd-submit{flex:none;padding:8px 16px;border:1px solid #244765;border-radius:6px;background:#244765;color:#fff;font-size:13px;font-weight:600;line-height:1.5;cursor:pointer}',
    '.pgd-submit:hover{background:#1b364f}',
    '.pgd-submit:focus-visible{outline:2px solid #244765;outline-offset:2px}',
    '.pgd-help{margin:-5px 0 12px;font-size:12px;line-height:1.55;color:#98a2b3}',
    '.pgd-effect{margin:0 0 12px;font-size:12px;line-height:1.65;color:#667085}',
    '.pgd-opinion-foot{display:flex;justify-content:flex-end}',
    '.pgd-log-wrap{width:100%;overflow-x:auto}',
    '.pgd-log{min-width:560px;font-size:12px;line-height:1.55}',
    '.pgd-log th,.pgd-log td{padding:9px 6px;font-size:12px;line-height:1.55;vertical-align:top}',
    '.pgd-log th:first-child,.pgd-log td:first-child{text-align:center}',
    '.pgd-log td:first-child{color:#98a2b3}',
    '.pgd-log .empty td{text-align:center;color:#98a2b3}',
    '.pg-opinion-form [hidden]{display:none!important}',
    '.pg-opinion-form label{display:block;font-size:13px;font-weight:500;color:#475467;margin-bottom:6px}',
    '.pg-opinion-form input,.pg-opinion-form select,.pg-opinion-form textarea{width:100%;padding:8px 10px;border:1px solid #d0d5dd;border-radius:6px;font-size:14px;line-height:1.5;color:#1f2937;background:#fff;box-sizing:border-box;font-family:inherit}',
    '.pg-opinion-form textarea{min-height:88px;resize:vertical}',
    '.pg-opinion-form input:focus,.pg-opinion-form select:focus,.pg-opinion-form textarea:focus{outline:none;border-color:#244765;box-shadow:0 0 0 2px rgba(36,71,101,.12)}',
    '.pg-opinion-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}',
    '.pg-opinion-form .row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px 14px}',
    '.pg-opinion-form select.pg-risk-high{border-color:#f04438;box-shadow:0 0 0 2px rgba(240,68,56,.10)}',
    '.pg-opinion-form select.pg-risk-warn{border-color:#f79009;box-shadow:0 0 0 2px rgba(247,144,9,.10)}',
    '.pg-opinion-form .fi{margin-bottom:12px}',
    '.pg-opinion-form .hintx{font-size:12px;line-height:1.65;color:#94a3b8;margin:4px 0 10px}',
    '#pgf-op-rect-fields{margin:2px 0 4px;padding:12px 12px 2px;border:1px solid #e4e7ec;border-radius:8px;background:#fbfcfe}',
    '.qc-modal-mask.pg-opinion-mask{z-index:1400;padding:12px}',
    '.qc-modal-mask.pg-opinion-mask .qc-modal{width:min(560px,100%)}',
    '.pg-aqc{margin:0 0 14px;padding:12px 14px;border:1px solid #d9e2ec;border-radius:9px;background:linear-gradient(180deg,#fbfdff,#f6f9fc)}',
    '.pg-aqc-top{display:flex;align-items:stretch;gap:10px;flex-wrap:wrap}',
    '.pg-aqc-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px}',
    '.pg-aqc-title{font-size:13px;font-weight:700;color:#244765}',
    '.pg-aqc-hint{font-size:12px;color:#667085;flex:1 1 240px;min-width:0;line-height:1.6}',
    '.pg-aqc-path{font-size:11px;color:#8a94a6;font-weight:400;word-break:break-all}',
    '.pg-aqc-missing{color:#b42318;font-weight:500}',
    '#pageContainer .pg-aqc-sug-tbl{overflow:hidden}',
    '#pageContainer .pg-aqc-sug-tbl .qc-tw{overflow-x:visible;overflow-y:visible}',
    '#pageContainer .pg-aqc-sug-tbl table.qc-tbl{width:100%;min-width:0;table-layout:fixed;font-size:12px}',
    '#pageContainer .pg-aqc-sug-tbl table.qc-tbl th,#pageContainer .pg-aqc-sug-tbl table.qc-tbl td{height:auto;padding:6px 7px;font-size:12px;line-height:1.6;vertical-align:top;white-space:normal;word-break:break-word;text-overflow:clip}',
    '.pg-aqc-score{flex:none;min-width:128px;display:flex;align-items:center;gap:10px;padding:7px 13px;border-radius:8px;background:#fff;border:1px solid #e4e7ec;box-sizing:border-box}',
    '.pg-aqc-score b{font-size:30px;line-height:1;font-weight:700;font-variant-numeric:tabular-nums}',
    '.pg-aqc-score small{font-size:12px;line-height:1.6;color:#667085}',
    '.pg-aqc-score.tone-ok b{color:#12b76a}.pg-aqc-score.tone-warn b{color:#d97706}.pg-aqc-score.tone-bad b{color:#d92d20}',
    '.pg-aqc-metrics{flex:1 1 360px;min-width:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px}',
    '.pg-aqc-m{background:#fff;border:1px solid #e4e7ec;border-radius:8px;padding:7px 10px;min-width:0}',
    '.pg-aqc-m-h{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;color:#667085;line-height:1.6;margin-bottom:3px}',
    '.pg-aqc-m-v{font-size:12.5px;color:#344054;line-height:1.65}',
    '.pg-aqc-acts{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-left:auto}',
    '.pg-aqc-acts .btn{white-space:nowrap}',
    '.pg-aqc-alert{margin-top:10px;padding:8px 11px;border-radius:6px;font-size:12.5px;line-height:1.7}',
    '.pg-aqc-alert b{margin-right:6px}',
    '.pg-aqc-alert-warn{background:#fff7e6;border:1px solid #fed98e;color:#7a4a00}',
    '.pg-aqc-alert-danger{background:#fef3f2;border:1px solid #fecdca;color:#912018}',
    '.pg-aqc-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;align-items:center;font-size:12px;color:#667085;line-height:1.8}',
    '.pg-aqc-verified{margin-left:auto;display:inline-flex;align-items:center}',
    '.pg-aqc details{margin-top:10px;border:1px solid #e4e7ec;border-radius:7px;background:#fff;overflow:hidden}',
    '.pg-aqc summary{cursor:pointer;padding:8px 11px;font-size:13px;font-weight:600;color:#244765;background:#f8fafc;user-select:none}',
    '.pg-aqc summary span{font-weight:400;color:#667085;font-size:12px;margin-left:6px}',
    '.pg-aqc-dt-bd{padding:10px 11px 8px;overflow:hidden}',
    '#pageContainer .pg-aqc .qc-tw{overflow-x:visible;overflow-y:visible}',
    '#pageContainer .pg-aqc-dt-bd table.qc-tbl{width:100%;min-width:0;table-layout:fixed;font-size:12px}',
    '#pageContainer .pg-aqc-dt-bd table.qc-tbl th,#pageContainer .pg-aqc-dt-bd table.qc-tbl td{height:auto;padding:6px 7px;font-size:12px;line-height:1.6;white-space:normal;word-break:break-word;text-overflow:clip}',
    '.pg-aqc-json{margin:8px 0 0;padding:10px 12px;max-height:360px;overflow:auto;border:1px solid #d0d5dd;border-radius:7px;background:#0f172a;color:#e2e8f0;font:12px/1.65 Consolas,Menlo,monospace;white-space:pre;text-align:left}',
    '.pg-aqc-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 14px;font-size:12.5px;color:#475467;margin:2px 0 8px;line-height:1.7}',
    '.pg-aqc-kv b{color:#1f2937;font-weight:600}',
    '.pg-aqc-sub{margin:12px 0 4px;font-size:13px;font-weight:600;color:#244765}',
    '.pg-aqc-empty{font-size:12.5px;color:#98a2b3;line-height:1.7;padding:4px 0 2px}',
    /* 结构校验明细：按普通表单字段展示，一字段一标题一值，必填标星，错误红框提示 */
    '.pg-aform{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 22px;padding:6px 4px 8px}',
    '.pg-aform-item{display:grid;grid-template-columns:98px minmax(0,1fr);align-items:start;gap:10px;min-width:0}',
    '.pg-aform-label{font-size:12.5px;font-weight:500;color:#475467;line-height:32px;text-align:right;white-space:nowrap}',
    '.pg-aform-req{color:#d92d20;font-weight:700;margin-left:3px}',
    '.pg-aform-field{min-width:0}',
    '.pg-aform-val{display:flex;align-items:center;min-height:32px;padding:5px 10px;border:1px solid #d0d5dd;border-radius:6px;background:#fff;color:#1f2937;font-size:13px;line-height:1.55;box-sizing:border-box;width:100%;min-width:0;overflow-wrap:anywhere}',
    '.pg-aform-val.is-empty{color:#98a2b3}',
    '.pg-aform-item.is-invalid .pg-aform-label{color:#912018}',
    '.pg-aform-val.is-error{flex-direction:column;align-items:flex-start;gap:2px;border-color:#f04438;background:#fffbfa;color:#b42318}',
    '.pg-aform-err{font-size:11.5px;line-height:1.6;color:#b42318;font-weight:500}',
    '.pg-aform-bad{font-size:12px;line-height:1.5;color:#912018;font-weight:600;text-decoration:line-through;text-decoration-color:#f04438}',
    '@media(max-width:1280px){#pageContainer .pg-aform{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:860px){#pageContainer .pg-aform{grid-template-columns:1fr}}',
    '@keyframes pgdFade{from{opacity:0}to{opacity:1}}',
    '@keyframes pgdSlide{from{transform:translateX(40px);opacity:.6}to{transform:translateX(0);opacity:1}}',
    '@media(prefers-reduced-motion:reduce){.pgd-mask,.pgd-drawer{animation:none}}',
    '@media(max-width:480px){.pgd-row2{grid-template-columns:1fr}}',
    '@media(max-width:360px){.pgd-hd{flex-wrap:wrap}.pgd-acts{margin-left:auto}}',
    '@media(max-width:640px){.pgd-mask{padding:0}.pgd-drawer{width:100%;border-radius:0}.pgd-hd{padding:16px 16px 12px}.pgd-bd{padding:12px 12px 20px}.pgd-block{padding:14px 12px 16px}.pgd-info th,.pgd-info td,.pgd-table th,.pgd-table td{padding:9px 10px;font-size:13px}.pgd-info th{width:25%}.pgd-info td{width:25%}.pgd-log th,.pgd-log td{padding:8px 6px;font-size:12px;line-height:1.55}}'
  ];
  (function () {
    var s = document.createElement('style');
    s.textContent = CSS.join('\n');
    document.head.appendChild(s);
  })();

  /* ==================== 功能点对照（需求原编号：纳管 1-1~1-8 全量保留；健康档案 2-4 / 2-8 保留数据层判定，2-8 另在纳管清单筛选下拉与处理抽屉顶部只读展示；顶部预警条、名单弹窗、详情四步进度条均已删除） ==================== */
  var FP_MAP = {
    '1 高危人群纳管主记录': [
      ['1-1', '加载纳管记录（纳管ID、患者ID、依据、纳管时间、审核医生、状态）', '纳管质控页：两个分组——确诊人群纳管（参考报告卡登记编号/病理类型/ICD10/确诊日期）/ 高危人群纳管（筛查高危评估）；「同步来源」从报告卡 / 筛查中心拉取待纳管记录'],
      ['1-2', '校验纳管依据合规性（家族史需 ≥2 名一级亲属确诊）', '自动判定：确诊人群须关联报告卡且确诊日期一致；高危人群家族史须 ≥2 名一级亲属确诊；详情判定'],
      ['1-3', '核查纳管时间是否在时限内（确诊后 72 小时 / 评估后 30 天）', '自动判定，列表「是否超时」列 + 详情「纳管时限及时性判定」'],
      ['1-4', '超时未纳管生成预警，提示人工介入', '超出时限的记录在列表「是否超时」列标红，详情给出超时小时数与需人工介入的提示，可一键补建纳管'],
      ['1-5', '查看患者纳管状态、审核人、审核时间及问题项', '纳管记录详情（纳管记录卡 + 判定 + 问题项清单）'],
      ['1-6', '填写审核意见并提交', '纳管列表「处理」→「提交质控意见」（结论 + 意见；需整改时同步填责任人、期限）'],
      ['1-7', '导出纳管质控结果报表（通过率、问题分布、超时率）', '纳管质控清单顶部操作条「导出纳管质控报表」'],
      ['1-8', '重大缺陷自动标记「需整改」并指派责任人限期处理', '校验命中严重缺陷即自动置「需整改」+ 指派责任人 + 限期']
    ],
    '2 患者标准化健康档案质控（8 项）': [
      ['2-1', '获取健康档案（档案ID、患者ID、JSON 格式健康数据、最后更新时间）', '详情「01 患者标准化健康档案」顶部档案信息栏；「健康档案质控 → 查看档案数据 JSON」弹窗展示档案ID、患者ID、最后更新时间与健康数据各分区'],
      ['2-2', '检查健康档案 JSON 是否符合预定义结构，识别缺失字段或格式错误', '详情「01 患者标准化健康档案」档案信息栏按档案类型（诊疗 / 评估）展示完整性得分与必填是否齐全；必填缺失、格式错误在下方逐条预警（D.inspectArchive）'],
      ['2-3', '核查年龄、性别、肿瘤类型等关键字段与来源系统一致，防止数据漂移', '详情「健康档案质控 → 来源一致性」列出实际比对字段（年龄/性别/肿瘤类型/临床分期，或风险等级/筛查癌种）及来源档案（报告卡 / 筛查中心高危评估档案）；不一致时并列档案值与来源值（D.compareArchiveSource）'],
      ['2-4', '超过规定周期（30 天）未更新时生成预警，提示补充信息', '详情「健康档案质控 → 更新时效」显示最后更新时间、距今天数与 30 天阈值，超期时提示并附档案内末次随访日期'],
      ['2-5', '查看指定患者健康档案的完整性、更新状态及质控结果', '详情「健康档案质控」汇总：完整性评分、更新时间/距今天数、结构校验、来源一致性、质控命中问题与低质量状态'],
      ['2-6', '对档案问题（字段缺失、值异常）提交修改建议并标注责任人', '与纳管质控合并：详情右上「质控」抽屉同一张表单，结论选「需整改」时显示档案问题字段/类型，提交后同步写入纳管意见与档案修改建议（D.submitArchiveSuggestion），责任人、期限共用'],
      ['2-7', '导出全部健康档案质控结果（完整性评分、更新频率、问题分类统计）', '纳管质控清单顶部操作条「导出健康档案质控结果报表」，调用 D.exportArchiveReport，导出五段：统计汇总、类型分布、问题分类统计、质控明细、数据漂移明细'],
      ['2-8', '严重缺失或数据错误时自动标记「低质量」并通知相关科室改进', 'D.checkArchive 达到低质量标准（完整性 <80 分 / 必填缺 ≥2 项 / 关键字段不一致 ≥2 项）后由 D.runArchiveChecks 自动标记「低质量」并记录通知科室与时间；详情「健康档案质控」红色提示、清单「档案质量」筛选与处理抽屉只读展示']
    ]
  };

  /* ==================== 状态 ==================== */
  var ST = {
    view: 'stage',           /* stage | record */
    stage: 'enroll',
    page: { enroll: 1 },
    filter: {
      enroll: { state: '', group: '', late: '', lq: '', kw: '' }
    },
    detail: { kind: '', id: '' }
  };
  var PER = 10;

  function curId() {
    if (ST.view === 'record') return CASE + ST.detail.kind + '|' + ST.detail.id;
    return STAGE + (ST.stage || 'enroll');
  }
  function refresh() { window.renderPage(curId()); }
  function go(id) {
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
    refresh();
  }

  var DEFAULT_FILTER = {
    enroll: function () { return { state: '', group: '', late: '', lq: '', kw: '' }; }
  };

  /* ==================== 小工具 ==================== */
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  function sel(id, opts, v) {
    var h = '<select id="' + id + '">';
    (opts || []).forEach(function (o) {
      var vv = typeof o === 'object' ? o.v : o, ll = typeof o === 'object' ? o.l : o;
      h += '<option value="' + E(vv) + '"' + (String(v) === String(vv) ? ' selected' : '') + '>' + E(ll) + '</option>';
    });
    return h + '</select>';
  }
  function formRow(label, inner, hint) {
    return '<div class="fi"><label>' + E(label) + '</label>' + inner + (hint ? '<div class="hintx">' + E(hint) + '</div>' : '') + '</div>';
  }
  function optAll(list, placeholder) {
    return [{ v: '', l: placeholder || '全部' }].concat(list.map(function (x) { return { v: x, l: x }; }));
  }
  function filterBar(fields, key) {
    var h = '<div class="pg-filter">';
    fields.forEach(function (f) {
      var inner = String(f.inner).replace(/<(select|input)\s/, '<$1 data-pgf="' + f.key + '" ');
      if (f.key === 'kw') {
        h += '<div class="pgf-search">' + inner + '</div>';
      } else {
        var mid = /\bid="([^"]+)"/.exec(inner);
        h += '<div class="pgf-item"><label' + (mid ? ' for="' + mid[1] + '"' : '') + '>' + E(f.label) + '</label>' + inner + '</div>';
      }
    });
    return h + '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:filter:reset:' + key + '">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:filter:apply:' + key + '">应用筛选</button>' +
      '</div></div>';
  }
  function readFilter() {
    var out = {};
    document.querySelectorAll('[data-pgf]').forEach(function (el) {
      out[el.getAttribute('data-pgf')] = String(el.value || '').trim();
    });
    return out;
  }
  function stBadge(s) {
    var tone = s === '已通过' ? 'success' : s === '需整改' || s === '低质量' || s === '高风险' ? 'danger' : 'caution';
    return '<span class="badge badge-' + tone + '">' + E(s) + '</span>';
  }
  /* 列表操作列：点「处理」进入该记录详情，并在详情页右侧拉起质控处理抽屉；已通过不可重复处理。 */
  function enrollAction(e) {
    if (e && e.state === '已通过') {
      return '<button type="button" class="pg-done-btn" disabled aria-disabled="true" title="质控已通过，无需重复处理">已处理</button>';
    }
    return '<button class="qc-link" data-qc="pg:qc:enroll:' + e.id + '">处理</button>';
  }
  function lvBadge(lv) { return '<span class="badge badge-' + (lv === '严重' ? 'danger' : 'caution') + '">' + E(lv) + '</span>'; }
  function pct(n) { return String(n) + '%'; }
  function badgeList(codes, tone) {
    if (!codes || !codes.length) return '';
    var seen = {}, out = [];
    codes.forEach(function (c) { if (!seen[c]) { seen[c] = 1; out.push(c); } });
    return out.map(function (c) { return '<span class="badge badge-' + (tone || 'danger') + '">' + E(c) + '</span>'; }).join(' ');
  }
  function patientName(pid) { var p = D.patientOf(pid); return p ? p.name : ''; }
  function groupBadge(g) {
    return '<span class="badge badge-' + (g === '确诊人群纳管' ? 'info' : 'accent') + '">' + E(g) + '</span>';
  }
  function refNoOf(e) {
    var g = D.groupOf(e);
    if (g === '确诊人群纳管') return (e.card && e.card.cardNo) || '';
    return (e.assess && e.assess.assessNo) || '';
  }
  function refDateOf(p) { return p ? (p.line === '确诊' ? p.diagDate : p.assessDate) : ''; }

  /* ==================== 页头 / 面包屑 / 数据来源 ==================== */
  function head(sub, extraActs) {
    return U.head('人群纳管与分组质控', sub, '', false, extraActs || '');
  }
  function crumb(parts) {
    return '<div class="pg-crumb">' + parts.map(function (p, i) {
      var node = p.a ? '<a data-qc="' + p.a + '">' + E(p.t) + '</a>' : '<span>' + E(p.t) + '</span>';
      return (i ? '<i>/</i>' : '') + node;
    }).join('') + '</div>';
  }

  /* ==================== 质控清单 ==================== */

  /* ---------- 2.1 纳管质控 ---------- */
  function filteredEnrolls() {
    var f = ST.filter.enroll, kw = (f.kw || '').toLowerCase();
    return D.enrolls().filter(function (e) {
      var p = D.patientOf(e.patientId) || {};
      var eg = D.groupOf(e);
      if (f.state && e.state !== f.state) return false;
      if (f.group && eg !== f.group) return false;
      /* 是否超时：只看纳管时限（时间缺失 / 时间异常 / 纳管超时都算超时），与「依据不合规」互不影响 */
      if (f.late) {
        var lt = D.checkTimeliness(e), isLate = !lt.ok;
        if (f.late === '是' && !isLate) return false;
        if (f.late === '否' && isLate) return false;
      }
      /* 档案质量：按档案质量分档（高 / 中 / 低）筛选，低档即数据层标记的低质量档案 */
      if (f.lq) {
        var grade = archiveQualityGrade(e);
        if (!grade || grade !== f.lq) return false;
      }
      if (kw) {
        var hay = (e.id + ' ' + e.patientId + ' ' + (p.name || '') + ' ' + (e.basisDetail || '') + ' ' + eg + ' ' + refNoOf(e)).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  /* 档案质量分级（高 / 中 / 低）：按档案结构完整性得分与质检状态综合判定 */
  function archiveQualityGrade(e) {
    var a = D.archiveOf(e.patientId);
    if (!a) return null;
    if (a.state === '低质量') return '低';
    var r = D.checkArchive ? D.checkArchive(a) : null;
    var score = (r && r.score != null) ? r.score : (a.completeness != null ? Number(a.completeness) : null);
    if (score == null || isNaN(score)) return a.state === '已通过' ? '高' : '中';
    if (score >= 90) return '高';
    if (score >= 80) return '中';
    return '低';
  }
  function archiveQualityBadge(e) {
    var a = D.archiveOf(e.patientId);
    var g = archiveQualityGrade(e);
    if (!g) return '<span class="pg-lq-other">未建档</span>';
    var cls = g === '高' ? 'badge-success' : (g === '中' ? 'badge-warning' : 'badge-danger');
    var r = D.checkArchive ? D.checkArchive(a) : null;
    var tip = '完整性 ' + ((r && r.score != null) ? r.score : (a.completeness != null ? a.completeness : '—')) + ' 分';
    if (g === '低' && a && a.notifiedAt) tip += '；已通知相关科室，通知时间 ' + a.notifiedAt;
    return '<span class="badge ' + cls + '" title="' + E(tip) + '">' + E(g) + '</span>';
  }

  function renderEnroll() {
    /* 每次进入纳管池先与筛查中心「高风险管理」同步（幂等） */
    if (D.syncFromScreeningCenter) D.syncFromScreeningCenter();
    var list = filteredEnrolls();
    var sl = U.slice(list, ST.page.enroll, PER);

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:export">导出纳管质控报表</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:lateexport">导出超时预警清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:archive:export">导出健康档案质控结果报表</button>' +
      '</div><div class="pg-hint" title="确诊人群纳管：参考报告卡（登记编号 / 病理类型 / ICD10 / 确诊日期），确诊后 72 小时内纳管；高危人群纳管：筛查中心高危评估，评估后 30 天内纳管">只分两组：确诊人群纳管（72h）· 高危人群纳管（30 天）</div></div>';

    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-e-state', optAll(D.ENROLL_ST), ST.filter.enroll.state) },
      { key: 'group', label: '纳管分组', inner: sel('pgf-e-group', optAll(D.ENROLL_GROUPS), ST.filter.enroll.group) },
      { key: 'late', label: '是否超时', inner: sel('pgf-e-late', [{ v: '', l: '全部' }, { v: '是', l: '是' }, { v: '否', l: '否' }], ST.filter.enroll.late) },
      { key: 'lq', label: '档案质量', inner: sel('pgf-e-lq', [{ v: '', l: '全部' }, { v: '高', l: '高' }, { v: '中', l: '中' }, { v: '低', l: '低' }], ST.filter.enroll.lq) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(ST.filter.enroll.kw) + '" placeholder="纳管ID / 患者ID / 姓名 / 报告卡号">' }
    ];

    /* 列表一个字段一列：姓名 / 患者ID / 性别 / 年龄 / 风险分组 / 筛查日期 / 纳管时间 等各自成列（筛查项目 / 筛查机构列已删除） */
    var headers = ['居民姓名', '患者ID', '性别', '年龄', '风险分组', '筛查日期', '纳管时间', '质控状态', '是否超时', '整改期限', '操作'];
    var dash = '<span style="color:#94a3b8" title="暂无数据">—</span>';
    /* 风险分组徽标：只有两档——高风险红 / 确诊组蓝 */
    var riskBadge = function (risk) {
      if (!risk || risk === '—') return dash;
      var cls = risk === '确诊组' ? 'badge-info' : 'badge-danger';
      return '<span class="badge ' + cls + '">' + E(risk) + '</span>';
    };
    var rows = sl.rows.map(function (e) {
      var p = D.patientOf(e.patientId) || {};
      var t = D.checkTimeliness(e), b = D.checkBasis(e);
      var bad = !(b.ok && t.ok), si = D.screenInfoOf(e);
      return {
        cls: bad ? 'abn-row' : '',
        cells: [
          { h: '<button class="qc-link" data-qc="pg:detail:enroll:' + e.id + '" title="查看记录 ' + E(e.id) + '"><b>' + E(p.name || '—') + '</b></button>', raw: true },
          { h: E(e.patientId || '—'), cls: 'mono' },
          { h: E(p.sex || '—') },
          { h: p.age === undefined || p.age === null || p.age === '' ? '—' : E(p.age + '岁') },
          { h: si ? riskBadge(si.risk) : dash, raw: true },
          { h: si ? E(si.screenDate) : dash, raw: true },
          { h: E(e.enrollAt || '—') },
          { h: stBadge(e.state || '待质控'), raw: true },
          { h: t.ok ? '<span class="badge badge-success">否</span>' : '<span class="badge badge-danger">是</span>', raw: true },
          { h: E(e.dueDate || '—') },
          { h: enrollAction(e), raw: true }
        ]
      };
    });

    return '<div class="pg-page">' + head('') +
      bar +
      filterBar(fields, 'enroll') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的纳管记录' }) +
        U.pager(list.length, sl.page, PER, 'pge'), '', '', true) +
      '</div>';
  }

  /* ==================== 3. 记录详情 ==================== */
  function recordBar(kind, id) {
    var cn = STAGE_CN[kind] || '';
    var rec = kind === 'enroll' ? D.findEnroll(id) : null;
    var pid = kind === 'enroll' && rec ? rec.patientId : '';
    return '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:' + kind + '">← 返回' + cn + '质控</button>' +
      '</div><div class="pg-hint">' + (pid ? '患者 ' + E(patientName(pid)) + '（' + E(pid) + '）· ' : '') + '改动结论会同步影响下游环节</div></div>';
  }

  /* 身份证 / 手机号脱敏：保留前 3 位与后 4 位（与来源系统展示口径一致） */
  function maskIdNo(v) {
    v = String(v == null ? '' : v).trim();
    if (!v) return '—';
    if (v.length <= 8) return v;
    return v.slice(0, 3) + new Array(v.length - 6).join('*') + v.slice(-4);
  }
  function maskPhone(v) {
    v = String(v == null ? '' : v).trim();
    if (!v) return '—';
    if (v.length < 8) return v;
    return v.slice(0, 3) + '****' + v.slice(-4);
  }

  /* 患者主数据：字段与来源系统主数据页保持一致（唯一号 / 检查检验号 / 姓名 / 性别年龄 /
     身份证号 / 联系电话 / 居住地址 / 单位 / 来源单位 / 初筛单位社区 / 检查科室 / 初筛印象） */
  function patientBlock(pid) {
    var p = D.patientOf(pid);
    if (!p) return U.note('患者ID「' + E(pid) + '」在主数据中不存在，需先同步患者主数据。', true);
    var isDx = p.line === '确诊';
    var pairs = [
      ['唯一号', p.uid || '—'],
      ['检查/检验号', p.examNo || '—'],
      ['姓名', E(p.name)],
      ['性别/年龄', E(p.sex) + ' / ' + E(p.age) + ' 岁'],
      ['身份证号', maskIdNo(p.idNo)],
      ['联系电话', maskPhone(p.phone)],
      ['居住地址', E(p.address || '—')],
      ['单位', E(p.employer || '—')],
      ['来源单位', E(p.sourceOrg || (isDx ? p.reportUnit : p.screenOrg) || '—')],
      ['初筛单位/社区', E(p.screenOrg || '—')],
      ['检查科室', E(p.examDept || '—')],
      ['初筛印象/初次诊断', E(p.impression || p.tumor || '—')]
    ];
    return U.card('患者主数据', U.kv(pairs, 4));
  }

  function opinionMeta() {
    return {
      verdicts: ['通过', '需整改'],
      risks: ['严重', '警告', '一般'],
      tips: '例如：依据不足，建议补充一级亲属病理报告与确诊时间',
      effect: '结论=通过 → 该患者进入建档环节；需整改 → 链条卡在本环节'
    };
  }

  /* 风险等级下拉的三档语义：严重=重点问题须立即整改，警告=提示类问题，一般=记录备案 */
  function syncRiskTone() {
    var el = document.getElementById('pgf-op-risk');
    if (!el || !el.classList) return;
    el.classList.remove('pg-risk-high', 'pg-risk-warn');
    if (el.value === '严重') el.classList.add('pg-risk-high');
    else if (el.value === '警告') el.classList.add('pg-risk-warn');
  }

  /* 纳管质控只有一个提交动作：结论选「需整改」时，在同一张表单里填写责任人、期限并随意见一起提交。 */
  function syncOpinionFields() {
    var verdict = val('pgf-op-verdict'), box = document.getElementById('pgf-op-rect-fields');
    if (!box) return;
    var needRect = verdict === '需整改';
    box.hidden = !needRect;
    var assignee = document.getElementById('pgf-op-assignee'), due = document.getElementById('pgf-op-due');
    if (assignee) assignee.required = needRect;
    if (due) due.required = needRect;
  }

  function opinionModal(e) {
    var meta = opinionMeta();
    var body = '<div class="pg-form pg-opinion-form">' +
      formRow('质控意见（必填）', '<textarea id="pgf-op-text" placeholder="' + E(meta.tips) + '"></textarea>', '意见写入操作日志，并作为质控结论依据') +
      '<div class="row3">' +
      '<div class="fi"><label>质控结论</label>' + sel('pgf-op-verdict', meta.verdicts) + '</div>' +
      '<div class="fi"><label>风险等级</label>' + sel('pgf-op-risk', meta.risks, '一般') + '</div>' +
      '<div class="fi"><label>质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div>' +
      '<div id="pgf-op-rect-fields" hidden>' +
      '<div class="row2">' +
      '<div class="fi"><label>责任人（必填）</label>' + sel('pgf-op-assignee', D.ACTORS) + '</div>' +
      '<div class="fi"><label>整改期限（必填）</label><input type="date" id="pgf-op-due" value="' + D.addDays(D.today(), 7) + '"></div>' +
      '</div>' +
      '<div class="hintx">提交后同时标记为「需整改」，并按以上责任人、期限限期整改。</div>' +
      '</div>' +
      '<div class="hintx">结论对链路的影响：' + E(meta.effect) + '</div>' +
      '</div>';
    var footer = '<button type="button" class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:op:submit:enroll:' + e.id + '">提交质控意见</button>';
    var mask = U.modal('提交质控意见', body, footer);
    if (mask && mask.classList) mask.classList.add('pg-opinion-mask');
    syncOpinionFields();
    syncRiskTone();
    var riskSel = document.getElementById('pgf-op-risk');
    if (riskSel && riskSel.addEventListener) riskSel.addEventListener('change', syncRiskTone);
  }

  /* 问题项表体：由详情页末尾的质控留痕区展示，02 板块只给问题数量摘要 */
  function issueList(issues) {
    var rows = (issues || []).map(function (x, i) {
      return [{ h: String(i + 1) }, { h: lvBadge(x.level), raw: true }, { h: E(x.code) }, { h: E(x.reason) }, { h: E(x.suggest) }];
    });
    if (!rows.length) return '<div class="pg-ok">✓ 未发现质控缺陷，该项已符合判定口径。</div>';
    return U.table(['#', '级别', '问题类型', '判定说明', '整改建议'], rows, { compact: true });
  }

  /* ==================== 纳管「处理」侧拉抽屉 ==================== */
  /* 纯质控处理：只展示「填写质控建议」，不展示处理记录、患者身份、画像或筛查指标。
     表单沿用 pg:op:submit 提交链路：提交后写入 e.logs、更新质控状态与风险等级并刷新详情。 */
  function drawerInner(e) {
    var meta = opinionMeta();
    var formHtml = '<div class="pg-opinion-form pgd-form">' +
      '<div class="fi"><label for="pgf-op-text">质控建议（必填）</label>' +
      '<textarea id="pgf-op-text" rows="4" placeholder="' + E(meta.tips) + '"></textarea></div>' +
      '<div class="row3">' +
      '<div class="fi"><label for="pgf-op-verdict">质控结论</label>' + sel('pgf-op-verdict', meta.verdicts) + '</div>' +
      '<div class="fi"><label for="pgf-op-risk">风险等级</label>' + sel('pgf-op-risk', meta.risks, '一般') + '</div>' +
      '<div class="fi"><label for="pgf-op-actor">质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div>' +
      '<div id="pgf-op-rect-fields" hidden>' +
      '<div class="row2">' +
      '<div class="fi"><label for="pgf-op-assignee">责任人（必填）</label>' + sel('pgf-op-assignee', D.ACTORS) + '</div>' +
      '<div class="fi"><label for="pgf-op-due">整改期限（必填）</label><input type="date" id="pgf-op-due" value="' + D.addDays(D.today(), 7) + '"></div>' +
      '</div>' +
      '<div class="hintx">提交后同时标记为「需整改」，并按以上责任人、期限限期整改。</div>' +
      '</div>' +
      '<div class="hintx">结论对链路的影响：' + E(meta.effect) + '</div>' +
      '<div class="pgd-form-foot"><span class="pgd-form-note">提交后同步更新质控状态</span>' +
      '<button type="button" class="pgd-submit" data-qc="pg:op:submit:enroll:' + E(e.id) + '">提交质控建议</button></div>' +
      '</div>';

    return '<aside class="pgd-drawer" role="dialog" aria-modal="true" aria-labelledby="pgdTitle" tabindex="-1">' +
      '<div class="pgd-hd"><div class="pgd-title"><h2 class="pgd-name" id="pgdTitle">质控处理</h2>' +
      '<div class="pgd-sub">纳管记录 <b>' + E(e.id || '—') + '</b><span class="pgd-state">当前状态 ' + stBadge(e.state || '待质控') + '</span></div></div>' +
      '<div class="pgd-acts"><button type="button" class="pgd-close" data-qc="pg:drawer:close" aria-label="关闭质控处理">关闭</button></div></div>' +
      '<div class="pgd-bd">' +
      '<section class="pgd-block"><div class="pgd-block-hd"><h3 class="pgd-sec-title">填写质控建议</h3></div>' + formHtml + '</section>' +
      '</div></aside>';
  }

  function closeDrawer() {
    var mask = document.getElementById('pgDrawerMask');
    if (mask) {
      if (mask.parentNode && mask.parentNode.removeChild) mask.parentNode.removeChild(mask);
      else if (mask.remove) mask.remove();
    }
    if (document.removeEventListener) document.removeEventListener('keydown', drawerEsc);
  }
  function drawerEsc(ev) { if (ev && (ev.key === 'Escape' || ev.key === 'Esc')) closeDrawer(); }
  function openEnrollDrawer(id) {
    var e = D.findEnroll(id);
    if (!e) { U.toast('纳管记录不存在'); return; }
    U.closeModal();
    closeDrawer();
    var mask = document.createElement('div');
    mask.id = 'pgDrawerMask';
    mask.className = 'pgd-mask';
    mask.innerHTML = drawerInner(e);
    document.body.appendChild(mask);
    mask.addEventListener('click', function (ev) { if (ev.target === mask) closeDrawer(); });
    if (document.addEventListener) document.addEventListener('keydown', drawerEsc);
    syncOpinionFields();
    syncRiskTone();
    var closeBtn = mask.querySelector ? mask.querySelector('.pgd-close') : null;
    if (closeBtn && closeBtn.focus) { try { closeBtn.focus(); } catch (eFocus) {} }
  }

  /* ==================== 纳管记录详情：三大板块 ====================
     01 患者标准化健康档案（基本信息 + 筛查/评估登记 + 档案记录 + 亲属材料）
     02 纳管信息（纳管人、纳管时间、时限、质控结论、问题项、操作记录）
     03 分组与干预信息（分组归属、干预策略与随访计划、分组依据） */
  function detailSection(no, title, sub, meta, body) {
    return '<section class="pg-sec">' +
      '<div class="pg-sec-hd"><span class="pg-sec-no">' + E(no) + '</span>' +
      '<span class="pg-sec-tt">' + E(title) + '</span>' +
      (sub ? '<span class="pg-sec-sub">' + E(sub) + '</span>' : '') +
      (meta ? '<span class="pg-sec-meta">' + meta + '</span>' : '') +
      '</div><div class="pg-sec-bd">' + body + '</div></section>';
  }
  function subTitle(title, tip) {
    return '<div class="pg-sub">' + E(title) + (tip ? '<em>' + E(tip) + '</em>' : '') + '</div>';
  }
  function cellTxt(v) {
    return v === undefined || v === null || String(v).trim() === '' ? '—' : E(String(v).trim());
  }
  function firstVal() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  }

  /* 筛查记录：优先取患者/详情上已归集的多次筛查史；当前种子仅有单条筛查字段时回退为一条。
     不补造记录，字段缺失按 — 展示。 */
  function screenRecordsOf(e, p, ad) {
    var cands = [
      p && p.screenings, p && p.screeningRecords, p && p.screeningHistory, p && p.screenHistory,
      e && e.screenings, e && e.screenRecords,
      ad && ad.screenings, ad && ad.screeningRecords
    ];
    for (var i = 0; i < cands.length; i++) {
      if (Array.isArray(cands[i]) && cands[i].length) return cands[i];
    }
    return [null];
  }

  /* ===== 健康档案质控：结构校验 / 来源一致性 / 更新预警 / 修改建议 ===== */
  function aqcDisp(path, v) {
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return '<span class="pg-aqc-missing">（空）</span>';
    var s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (path === 'basic.idNo') s = maskIdNo(s);
    if (path === 'contact.phone') s = maskPhone(s);
    return E(s);
  }

  function archiveQcParts(a, score) {
    if (!a || !D.inspectArchive || !D.archiveTimeliness) return { summary: '', rest: '' };
    var ins = D.inspectArchive(a), tim = D.archiveTimeliness(a);
    var ni = D.archiveNotifyInfo ? D.archiveNotifyInfo(a) : {};
    var lowState = (a.state || '') === '低质量';
    var rows = ins.rows || [];
    var badReq = rows.filter(function (r) { return r.status === 'missing' && r.required; });
    var badFmt = rows.filter(function (r) { return r.status === 'format'; });
    var srcName = a.from || (a.kind === '评估档案' ? '筛查中心高危评估档案' : '报告卡患者诊疗档案');
    var cmp = D.compareArchiveSource ? D.compareArchiveSource(a) : null;
    var cmpRows = (cmp && cmp.rows) || [];
    var driftRows = cmpRows.filter(function (r) { return r && r.drift; });
    var unknownRows = cmpRows.filter(function (r) { return r && !r.ok && !r.drift; });
    var sameNames = cmpRows.filter(function (r) { return r && r.ok; }).map(function (r) { return r.label; }).join('、');

    /* 结构完整性：按本档案类型的预定义字段逐项核对，分数与计数均来自实际数据 */
    var sc = (score === null || score === undefined || score === '' || isNaN(Number(score))) ? null : Number(score);
    var structTone = sc === null ? 'caution' : (sc >= 90 ? 'success' : (sc >= 80 ? 'warning' : 'danger'));
    var structParts = [];
    if (!rows.length) { structTone = 'caution'; structParts.push('档案为空，无法校验'); }
    else {
      structParts.push(badReq.length ? '必填缺 ' + badReq.length + ' 项' : '必填项齐全');
      if (badFmt.length) structParts.push('格式错误 ' + badFmt.length + ' 项');
      if (badReq.length || badFmt.length) structTone = (sc !== null && sc < 80) || badFmt.length ? 'danger' : 'warning';
      else structTone = 'success';
    }
    var structHtml = '<span class="badge badge-' + structTone + '">' + (sc === null ? '—' : E(String(sc)) + ' 分') + '</span>' +
      '<span class="pg-enr-val">' + E(structParts.join(' · ')) + '</span>';

    /* 来源一致性：只列实际参与比对的字段与结果 */
    var srcTone = 'caution', srcLabel = '待核查';
    if (!cmp) {
      srcLabel = '待核查';
    } else if (cmp.msg) {
      srcLabel = '无法比对';
    } else if (driftRows.length) {
      srcTone = driftRows.some(function (r) { return r.severity === '严重'; }) ? 'danger' : 'caution';
      srcLabel = driftRows.length + ' 项不一致';
    } else if (unknownRows.length) {
      srcLabel = '部分待核';
    } else if (sameNames) {
      srcTone = 'success'; srcLabel = '一致';
    }
    var srcHtml = '<span class="badge badge-' + srcTone + '">' + srcLabel + '</span>';

    var timTone = 'caution', timLabel = '待核查', timNote = '更新时间缺失或格式有误';
    if (tim.days !== null && tim.days !== undefined) {
      timTone = tim.stale ? 'danger' : 'success'; timLabel = tim.stale ? '更新滞后' : '更新正常';
      timNote = '最后更新 ' + (a.updatedAt || '—') + ' · 距今 ' + tim.days + ' 天' +
        (tim.stale ? '（已超 ' + tim.limit + ' 天更新周期）' : '');
    }
    var timeHtml = '<span class="badge badge-' + timTone + '">' + timLabel + '</span>' +
      '<span class="pg-enr-val">' + E(timNote) + '</span>';

    var alerts = '';
    if (lowState) {
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">低质量档案</span>' +
        '<span>系统检测到严重缺失或数据错误，已自动标记为「低质量」，已通知「' + E(ni.target || '相关科室') + '」质控负责人改进。通知时间：' +
        E(ni.at || a.notifiedAt || '—') + '（' + (ni.notified ? '已发送通知' : '待发送通知') + '）</span></div>';
    }
    if (tim.stale) {
      var lastVisit = a.data && a.data.followup && a.data.followup.lastVisit;
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">更新滞后预警</span>' +
        '<span>档案最后更新于 ' + E(a.updatedAt || '—') + '，距今 ' + E(String(tim.days)) + ' 天，已超过 ' + E(String(tim.limit)) + ' 天更新周期' +
        (lastVisit ? '（档案内末次随访为 ' + E(lastVisit) + '）' : '（档案内未记录末次随访）') +
        '，请补充最近一次随访、复查或诊疗信息。</span></div>';
    }
    badReq.forEach(function (r) {
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">必填缺失</span>' +
        '<span>' + E(r.label) + '（' + E(r.path) + '）为该类档案的必填字段，当前未填写，请补充。</span></div>';
    });
    badFmt.forEach(function (r) {
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">格式错误</span>' +
        '<span>' + E(r.label) + '：' + E(r.problem || '字段格式不符合要求') + (r.suggestion ? '，' + E(r.suggestion) : '') + '。</span></div>';
    });
    if (cmp && cmp.msg) {
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">来源比对异常</span><span>' + E(cmp.msg) + '。</span></div>';
    }
    driftRows.forEach(function (r) {
      alerts += '<div class="pg-enr-alert' + (r.severity === '严重' ? ' is-danger' : '') + '"><span class="pg-enr-alert-tag">数据不一致</span>' +
        '<span>' + E(r.label) + '：档案值「' + E(r.archiveValue) + '」与' + E(srcName) + '不一致（来源值「' + E(r.sourceValue) + '」），' +
        E(r.advice || '请核对并回写') + '。</span></div>';
    });

    var reqLabels = (D.schemaOf ? (D.schemaOf(a.kind) || []) : []).filter(function (f) { return f.required; }).map(function (f) { return f.label; });
    var summary = '<span class="pg-enr-chk"><em title="' + E('必填项：' + reqLabels.join('、')) + '">结构完整性</em>' + structHtml + '</span>' +
      '<span class="pg-enr-chk"><em>来源一致性</em>' + srcHtml + '</span>' +
      '<span class="pg-enr-chk"><em>更新时效</em>' + timeHtml + '</span>';
    var rest = alerts ? '<div class="pg-enr-alerts">' + alerts + '</div>' : '';

    var sgs = a.suggestions || [];
    if (sgs.length) {
      rest += '<div class="pg-aqc-sub">修改建议（' + sgs.length + '）</div>';
      var sgRows = sgs.map(function (s, i) {
        var fl = String(s.fieldLabel || s.field || '档案整体');
        var fi = fl.indexOf('（');
        if (fi > 0) fl = fl.slice(0, fi);
        return [
          { h: String(i + 1) },
          { h: E(s.at || '—') + '<br><span class="pg-aqc-path">' + E(s.actor || '质控人员') + '</span>', raw: true },
          { h: '<b>' + E(fl) + '</b><br><span class="pg-aqc-path">' + E(s.field || 'general') + '</span>', raw: true },
          { h: E(s.issueType || '—') },
          { h: E(s.suggestion || '—') },
          { h: E(s.owner || '—') + '<br><span class="pg-aqc-path">期限 ' + E(s.due || '—') + '</span>', raw: true },
          { h: '<span class="badge badge-caution">' + E(s.status || '待整改') + '</span>', raw: true }
        ];
      });
      rest += '<div class="pg-aqc-sug-tbl">' + U.table(['#', '提出时间 / 提交人', '问题字段', '问题类型', '修改建议', '责任人 / 整改期限', '状态'], sgRows, {
        compact: true, widths: ['32px', '128px', '138px', '74px', 'auto', '128px', '82px'], empty: '暂无修改建议'
      }) + '</div>';
    }

    return { summary: summary, rest: rest };
  }

  /* 患者标准化健康档案：基础字段只保留姓名 / 性别 / 年龄 / 身份证号 / 手机号；
     已建档时以档案原值为准（档案缺失项才回退主数据），脱敏口径同来源系统 */
  function screenResultBadge(v) {
    if (v === undefined || v === null || String(v).trim() === '') return '<span class="badge badge-muted">—</span>';
    var s = String(v).trim();
    if (/正常|镜下无异常|非阳性/.test(s)) return '<span class="badge badge-success">' + E(s) + '</span>';
    if (/疑似肺癌|结直肠癌|息肉\/疑似癌/.test(s)) return '<span class="badge badge-danger">' + E(s) + '</span>';
    return '<span class="badge badge-warning">' + E(s) + '</span>';
  }

  function renderHealthSection(e, p) {
    var a = D.archiveOf(e.patientId);
    var hasA = !!a;
    var ck = a && D.checkArchive ? D.checkArchive(a) : null;
    var score = ck && ck.score != null ? ck.score : (a && a.completeness != null ? a.completeness : null);
    var qc = hasA ? archiveQcParts(a, score) : { summary: '', rest: '' };
    var archHtml = hasA
      ? '<div class="pg-archbar">' +
        qc.summary +
        '<span class="pg-enr-chk"><em>档案状态</em>' + stBadge(a.state || '待质控') + '</span>' +
        '</div>'
      : '<div class="pg-arch-empty">尚未建立标准化健康档案，当前仅展示患者主数据与筛查登记信息。</div>';
    var ad = (a && a.data) || {}, ab = ad.basic || {}, ac = ad.contact || {};
    var ageRaw = hasA ? ab.age : p.age;
    var ageTxt = (ageRaw === undefined || ageRaw === null || String(ageRaw).trim() === '') ? '—' : E(String(ageRaw).trim() + ' 岁');
    var schemaKind = hasA ? a.kind : (p.line === '确诊' ? '诊疗档案' : '评估档案');
    var requiredPaths = {};
    (D.schemaOf ? (D.schemaOf(schemaKind) || []) : []).forEach(function (f) { if (f.required) requiredPaths[f.path] = true; });
    var basicKv = '<div class="qc-kv c3">' + [
      ['basic.name', '姓名', cellTxt(hasA ? ab.name : p.name)],
      ['basic.sex', '性别', cellTxt(hasA ? ab.sex : p.sex)],
      ['basic.age', '年龄', ageTxt],
      ['basic.idNo', '身份证号', maskIdNo(hasA ? ab.idNo : p.idNo)],
      ['contact.phone', '手机号', maskPhone(hasA ? ac.phone : p.phone)]
    ].map(function (f) {
      return '<div><div class="k">' + E(f[1]) + (requiredPaths[f[0]] ? '<span class="pg-req" title="必填">*</span>' : '') + '</div><div class="vl">' + f[2] + '</div></div>';
    }).join('') + '</div>';

    /* 筛查信息：与筛查中心检查详情同一张表，只保留
       筛查时间 / 筛查机构 / 肺癌筛查结果 / 结肠镜结果 / 结直肠癌病理结果 / 标记 */
    var si = D.screenInfoOf ? (D.screenInfoOf(e) || {}) : {};
    var records = screenRecordsOf(e, p, ad);
    var screenRows = records.map(function (item, idx) {
      var single = !item, r = item || {};
      var time = firstVal(r.screeningTime, r.screenTime, r.screenDate, r.screenDateTime,
        single ? firstVal(p.screenDate, si.screenDate) : '');
      var org = firstVal(r.screeningOrg, r.screenOrg, r.org, r.orgName,
        single ? firstVal(p.screenOrg, si.org) : '');
      var lung = firstVal(r.lungResult, r.lung, r.lungScreenResult, single ? p.lungResult : '');
      var colon = firstVal(r.colonoscopyResult, r.colonoscopy, single ? p.colonoscopyResult : '');
      var patho = firstVal(r.colorectalPathology, r.pathology, single ? p.colorectalPathology : '');
      var mark = firstVal(r.mark, r.tag, idx === 0 ? '当前检查' : '关联记录');
      var markTone = mark === '当前检查' ? 'success' : 'orange';
      return [
        { h: E(String(idx + 1)) },
        { h: cellTxt(time) },
        { h: cellTxt(org) },
        { h: screenResultBadge(lung), raw: true },
        { h: screenResultBadge(colon), raw: true },
        { h: screenResultBadge(patho), raw: true },
        { h: '<span class="badge badge-' + markTone + '">' + E(mark) + '</span>', raw: true }
      ];
    });
    var screenHeaders = ['序号', '筛查时间', '筛查机构', '肺癌筛查结果', '结肠镜结果', '结直肠癌病理结果', '标记'];
    var screenTable = U.table(screenHeaders, screenRows, {
      compact: true,
      widths: ['56px', '150px', '190px', 'auto', 'auto', 'auto', '100px'],
      minWidth: 980,
      empty: '暂无筛查记录'
    });
    var body = archHtml + basicKv +
      subTitle('筛查信息', '共 ' + screenRows.length + ' 条记录') +
      '<div class="pg-screen-tbl">' + screenTable + '</div>';

    /* 健康档案质控（功能点 2-1 ~ 2-5、2-8）：校验摘要已并入档案信息栏，下方仅在有预警或修改建议时展示 */
    if (hasA && qc.rest) body += subTitle('健康档案质控', '对照' + (a.from || '来源档案')) + qc.rest;

    var meta = '档案质量 ' + archiveQualityBadge(e);
    if (hasA) {
      meta += '<span class="pg-sec-acts">' +
        '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:aqc:json:' + E(a.id) + '">查看档案数据 JSON</button>' +
        '</span>';
    }
    return detailSection('01', '患者标准化健康档案', '', meta, body);
  }

  function renderEnrollSection(e) {
    var t = D.checkTimeliness(e) || {}, rule = t.rule || {};
    var lim = t.limit != null ? t.limit : rule.hours;
    var state = e.state || '待质控';
    var issues = e.issues || [];
    var round1 = function (n) { return String(Math.round(n * 10) / 10); };

    /* 校验摘要：只给结论和问题类型，不在详情页展开问题项清单 */
    var basisIssues = (D.checkBasis(e) || {}).issues || [];
    var basisTone = 'success', basisLabel = '符合', basisNote = '依据完整';
    if (basisIssues.length) {
      var basisSerious = basisIssues.some(function (x) { return x.level === '严重'; });
      basisTone = basisSerious ? 'danger' : 'caution';
      basisLabel = basisSerious ? '不合规' : '需关注';
      var basisCodes = [];
      basisIssues.forEach(function (x) { if (x.code && basisCodes.indexOf(x.code) < 0) basisCodes.push(x.code); });
      basisNote = basisCodes.join('、') || '存在问题';
    }
    var basisHtml = '<span class="badge badge-' + basisTone + '">' + basisLabel + '</span>' +
      '<span class="pg-enr-val">' + E(basisNote) + '</span>';

    /* 时限校验：实际间隔与规定时限合并展示；异常时在摘要下方给出预警 */
    var hours = (t.hours === undefined || t.hours === null) ? null : Number(t.hours);
    var timeTone, timeLabel, timeNote, alerts = '';
    var refName = rule.refName || '起算日期';
    if (t.ok && hours !== null) {
      timeTone = 'success'; timeLabel = '按时';
      timeNote = '距' + refName + ' ' + round1(hours) + ' 小时 / 时限 ' + lim + ' 小时';
    } else if (hours === null) {
      timeTone = 'caution'; timeLabel = '待核查'; timeNote = '缺少' + refName + '或纳管时间';
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">时限待核查</span>' +
        '<span>缺少' + E(refName) + '或纳管时间，无法核算时限，请人工核实。</span></div>';
    } else if (hours < 0) {
      timeTone = 'danger'; timeLabel = '时间异常';
      timeNote = '早于' + refName + ' ' + round1(Math.abs(hours)) + ' 小时';
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">时间异常预警</span>' +
        '<span>纳管时间早于' + E(refName) + ' ' + round1(Math.abs(hours)) + ' 小时，请人工核实时间来源。</span></div>';
    } else {
      var overHours = round1(hours - lim);
      timeTone = 'danger'; timeLabel = '超时';
      timeNote = '实际用时 ' + round1(hours) + ' 小时 / 时限 ' + lim + ' 小时';
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">超时预警</span>' +
        '<span>实际用时 ' + round1(hours) + ' 小时，规定时限 ' + lim + ' 小时，超出 ' + overHours + ' 小时，需人工介入。</span></div>';
    }
    var timeHtml = '<span class="badge badge-' + timeTone + '">' + timeLabel + '</span>' +
      '<span class="pg-enr-val">' + E(timeNote) + '</span>';

    var problemHtml = '<span class="badge badge-success">无</span>';
    if (issues.length) {
      var problemSerious = issues.some(function (x) { return x.level === '严重'; });
      problemHtml = '<span class="badge badge-' + (problemSerious ? 'danger' : 'caution') + '">' + issues.length + ' 项</span>' +
        '<span class="pg-enr-val">存在待处理问题</span>';
    }

    /* 纳管主记录只保留核心字段：纳管ID、患者ID、来源、依据、时间、审核医生、审核状态、审核时间 */
    var basisVal = cellTxt(e.basis);
    if (e.basis === '筛查高风险' && (e.familyHistory || (e.relatives && e.relatives.length))) {
      basisVal += ' <span class="pg-enr-tag">家族史</span>';
    }
    var kv = U.kv([
      ['纳管来源', cellTxt(e.source)],
      ['纳管依据', basisVal],
      ['纳管时间', cellTxt(e.enrollAt)],
      ['审核医生', cellTxt(e.auditor)],
      ['审核时间', cellTxt(e.auditAt)],
      ['审核状态', stBadge(state)]
    ], 3);

    var checks = '<div class="pg-enr-checks">' +
      '<span class="pg-enr-chk"><em>依据校验</em>' + basisHtml + '</span>' +
      '<span class="pg-enr-chk"><em>时限校验</em>' + timeHtml + '</span>' +
      '<span class="pg-enr-chk"><em>现存问题</em>' + problemHtml + '</span>' +
      '</div>';
    var alertHtml = alerts ? '<div class="pg-enr-alerts">' + alerts + '</div>' : '';

    return detailSection('02', '纳管信息', '纳管来源、依据与审核状态', stBadge(state), kv + checks + alertHtml);
  }

  /* 详情页末尾只保留质控记录；问题项清单不在详情页展示 */
  function renderEnrollTail(e) {
    var logs = e.logs || [];
    if (!logs.length) return '';
    var logRows = logs.map(function (l, i) {
      return [{ h: String(i + 1) }, { h: E(l.at || '—') }, { h: E(l.actor || '—') }, { h: E(l.action || '—') }, { h: E(l.note || '—') }];
    });
    var body = subTitle('质控记录（' + logs.length + '）') +
      U.table(['#', '时间', '操作人', '操作', '说明'], logRows, { compact: true, widths: ['6%', '17%', '11%', '20%', '46%'] });
    return '<section class="pg-tail">' + body + '</section>';
  }

  function renderGroupSection(e) {
    /* 当前患者只归入高风险组或确诊组，两者互斥：
       确诊组取报告卡确诊或筛查中心「阳性转诊与确诊追踪记录」转诊状态“已确诊”；
       未确诊且命中问卷评估高危或筛查高风险的患者归高风险组。 */
    var p = (D.patientOf ? D.patientOf(e.patientId) : null) || {};
    var groups = D.groupsOf ? D.groupsOf(e.patientId) : [];

    function badge(tone, label) {
      return '<span class="badge badge-' + tone + '">' + E(label) + '</span>';
    }
    function row(field, value, raw) {
      return [{ h: E(field) }, { h: value, raw: raw === true }];
    }
    function unique(list) {
      return list.filter(function (x, i) { return list.indexOf(x) === i; });
    }
    function valueOrDash(value) {
      var text = String(value == null ? '' : value).trim();
      return text || '-';
    }
    function groupValue(field) {
      return unique(groups.map(function (g) { return String(g[field] || '').trim(); }).filter(Boolean)).join('；');
    }

    var care = D.careGroupOf ? D.careGroupOf(p) : '';
    var groupName = care === '确诊分组' ? '确诊组' : (care === '高风险分组' ? '高风险组' : '');
    var expectedGroup = groupName === '确诊组' ? '确诊人群纳管' : (groupName === '高风险组' ? '高危人群纳管' : '');
    var currentGroup = String(e.group || '').trim();
    var memberOk = expectedGroup ? currentGroup === expectedGroup : !currentGroup;

    var issueLabels = (e.issues || []).map(function (x) { return x && x.code; }).filter(Boolean);
    if (!groupName) issueLabels.push('无分组依据');
    if (!memberOk) issueLabels.push('成员归属错误');
    issueLabels = unique(issueLabels);

    var groupHtml = groupName
      ? badge(groupName === '确诊组' ? 'info' : 'danger', groupName)
      : E('-');
    var memberHtml = badge(memberOk ? 'success' : 'danger', memberOk ? '归属正确' : '归属错误');
    var conditionText = '问卷高风险：评估结果 = 高危；筛查高风险：肺癌筛查结果 = 阳性结节 / 疑似肺癌，或结肠镜结果 = 息肉/疑似癌 / 炎症性肠病 / 其他病变，或结直肠癌病理结果 = 癌前病变 / 结直肠癌（含神经内分泌瘤） / 腺瘤性息肉 / 其他；筛查确诊：筛查中心阳性转诊与确诊追踪记录的转诊状态 = 已确诊，确诊后归确诊组，不进入高风险组。';
    var rows = [
      row('分组', groupHtml, true),
      row('分组条件（可读）', E(conditionText), true),
      row('本人成员归属', memberHtml, true),
      row('干预策略', E(valueOrDash(groupValue('strategy') || e.plan)), true),
      row('关联随访计划ID', E(valueOrDash(groupValue('followupPlanId') || e.followupPlanId)), true),
      row('科研邀请ID', E(valueOrDash(groupValue('researchInviteId') || e.researchInviteId)), true),
      row('质控问题', E(issueLabels.length ? issueLabels.join('、') : '无'), true)
    ];
    return detailSection('03', '分组与干预信息', '当前患者的分组与干预信息', '',
      U.table(['字段', '结果'], rows, { compact: true, widths: ['150px', 'auto'] }));
  }

  function renderEnrollDetail(e) {
    var p = D.patientOf(e.patientId) || {};
    var si = D.screenInfoOf ? (D.screenInfoOf(e) || {}) : {};
    return '<div class="pg-page">' + head('', '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:qc:enroll:' + e.id + '" title="打开质控处理抽屉">质控</button>') +
      crumb([{ t: '纳管质控', a: 'pg:stage:enroll' }, { t: e.id }]) +
      recordBar('enroll', e.id) +
      renderHealthSection(e, p, si) +
      renderEnrollSection(e) +
      renderGroupSection(e) +
      renderEnrollTail(e) +
      '</div>';
  }

  function renderPendingEnroll(p) {
    var m = D.missingInfo(p) || {};
    return '<div class="pg-page">' + head('') +
      crumb([{ t: '纳管质控', a: 'pg:stage:enroll' }, { t: p.id }]) +
      '<div class="pg-bar"><div class="acts"><button class="btn btn-ghost btn-sm" data-qc="pg:stage:enroll">← 返回纳管质控</button></div>' +
      '<div class="pg-hint">患者 ' + E(p.name) + '（' + E(p.id) + '）</div></div>' +
      (m.overdue
        ? '<div class="pg-warn">应纳未纳预警：' + E(p.line) + '患者，' + E(m.rule.refName) + ' ' + E(m.refDate) + '，按「' + E(m.rule.label) + '」已超时 <b>' + m.over + '</b> 小时，需人工介入。</div>'
        : '<div class="pg-warn">待纳管：' + E(p.line) + '患者，' + E(m.rule ? m.rule.refName : '') + ' ' + E(m.refDate || '') + '，应在「' + E(m.rule ? m.rule.label : '') + '」内完成纳管。</div>') +
      patientBlock(p.id) +
      '<div class="pg-bar"><div class="acts"><button class="btn btn-primary btn-sm" data-qc="pg:enroll:one:' + p.id + '">补建纳管记录（人工介入）</button></div>' +
      '<div class="pg-hint">补建后按规则即时判定；已超时的会自动标记「需整改」并指派责任人</div></div>' +
      '</div>';
  }

  function getPath(o, p) {
    var a = String(p).split('.'), c = o, i;
    for (i = 0; i < a.length; i++) { if (c == null) return undefined; c = c[a[i]]; }
    return c;
  }

  function renderPatient(pid) {
    var p = D.patientOf(pid);
    if (!p) {
      return '<div class="pg-page">' + head('') +
        crumb([{ t: '纳管质控', a: 'pg:stage:enroll' }]) +
        U.note('患者ID「' + E(pid) + '」在主数据中不存在，请核对患者ID 或先同步患者主数据。', true) + '</div>';
    }
    var es = D.enrollsOf(pid);
    if (es.length) return renderEnrollDetail(es[0]);
    return renderPendingEnroll(p);
  }

  /* ==================== 分发 ==================== */
  function renderPageId(id) {
    if (id === ENTRY) return renderEnroll();
    if (id.indexOf(STAGE) === 0) {
      return renderEnroll();
    }
    if (id.indexOf(CASE) !== 0) return '';
    var rest = id.slice(CASE.length), i = rest.indexOf('|');
    var kind = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
    if (kind === 'patient') return renderPatient(rid);
    if (kind === 'enroll') {
      var e = D.findEnroll(rid);
      return e ? renderEnrollDetail(e) : U.head('纳管记录不存在', '纳管ID：' + rid, '', false) +
        '<div class="pg-page">' + U.note('该纳管记录已被删除或ID有误。', true) +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:enroll">← 返回纳管质控</button></div>';
    }
    if (kind === 'archive') {
      return U.head('页面已下线', '健康档案质控页面已下线', '', false) +
        '<div class="pg-page">' + U.note('健康档案质控页面已下线，请返回纳管质控继续办理。', false) +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:enroll">← 返回纳管质控</button></div>';
    }
    return U.head('未知详情页', id, '', false);
  }

  /* ==================== 弹窗 ==================== */
  function modal(title, body, footer) { U.modal(title, body, footer || ''); }

  function fpListModal() {
    var total = 0, body =
      '<div class="pg-hint" style="margin-bottom:10px;font-size:12px;color:#64748b">当前页面功能点 → 本模块实现位置（编号沿用原需求）。</div>';
    Object.keys(FP_MAP).forEach(function (k) {
      total += FP_MAP[k].length;
      body += '<div style="font-weight:600;margin:12px 0 6px">' + E(k) + '（' + FP_MAP[k].length + ' 项）</div>' +
        '<table class="data-table" style="width:100%;font-size:13px"><thead><tr><th style="width:52px">编号</th><th style="width:230px">功能点</th><th>实现入口</th></tr></thead><tbody>' +
        FP_MAP[k].map(function (r) {
          return '<tr><td>' + r[0] + '</td><td>' + E(r[1]) + '</td><td style="color:#475569">' + E(r[2]) + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
    modal('功能点 → 实现位置对照（共 ' + total + ' 项）', body,
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  /* 健康档案 JSON：档案ID / 患者ID / 最后更新时间 / 健康数据原样展示，供质控核查与后续分析 */
  function archiveJsonModal(id) {
    var a = D.findArchive(id);
    if (!a) { U.toast('健康档案不存在'); return; }
    var pay = D.archivePayload ? D.archivePayload(id) : null;
    if (!pay) { U.toast('无法读取档案数据'); return; }
    var body = '<div class="pg-aqc-kv">' +
      '<span>档案ID：<b>' + E(pay.archiveId) + '</b></span>' +
      '<span>患者ID：<b>' + E(pay.patientId) + '</b></span>' +
      '<span>档案类型：<b>' + E(pay.kind || '—') + '</b></span>' +
      '<span>最后更新时间：<b>' + E(pay.updatedAt || '—') + '</b></span>' +
      '</div>' +
      '<div class="hintx" style="font-size:12px;color:#667085;margin:0 0 4px">健康数据以 JSON 格式原样展示，包含档案ID、患者ID、最后更新时间与健康数据各分区，可用于后续质控分析。</div>' +
      '<pre class="pg-aqc-json" id="pgf-aqc-json">' + E(JSON.stringify(pay, null, 2)) + '</pre>';
    var mask = U.modal('健康档案数据（JSON）', body,
      '<button type="button" class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
    if (mask && mask.classList) mask.classList.add('pg-opinion-mask');
  }

  function syncModal() {
    modal('同步来源（只有两个纳管分组）',
      '<div class="pg-form"><div style="font-size:13px;color:#475569;line-height:1.8">只同步「应纳未纳」的人，已纳管的不重复拉取：<br>' +
      '· <b>确诊人群纳管</b> → 报告卡里已确诊但未纳管的患者（依据 = 诊断；登记编号 / 病理类型 / ICD10 / 确诊日期取自报告卡，确诊后 72 小时内纳管）<br>' +
      '· <b>高危人群纳管</b> → 筛查中心高危评估为高风险的居民（依据 = 筛查，评估后 30 天内纳入管理）</div></div>',
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:sync:确诊人群纳管">从报告卡同步（确诊人群纳管）</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:sync:高危人群纳管">从筛查中心同步（高危人群纳管）</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  /* ==================== 事件 ==================== */
  document.addEventListener('click', function (ev) {
    var node = ev.target && ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!node) return;
    var a = node.getAttribute('data-qc') || '';
    if (a.indexOf('pg:') !== 0 && !/^(?:pge|pgg):page:\d+$/.test(a)) return;
    ev.preventDefault();

    var arg = function (pre) { return a.indexOf(pre) === 0 ? a.slice(pre.length) : null; };
    var has = function (pre) { return a.indexOf(pre) === 0; };
    function goEntry() {
      ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
      go(STAGE + 'enroll');
    }

    /* 旧链接兼容：原工作台入口落到纳管质控 */
    if (a === 'pg:home') { goEntry(); return; }

    if (a === 'pg:back') { goEntry(); return; }

    /* 清单只有纳管质控；旧 stage 标识统一回落纳管质控 */
    if (has('pg:stage:')) {
      ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
      go(STAGE + 'enroll'); return;
    }

    if (a === 'pg:fp') { fpListModal(); return; }
    if (a === 'pg:reset') {
      var doReset = function () {
        D.reset();
        ST.page = { enroll: 1 };
        ST.filter = { enroll: DEFAULT_FILTER.enroll() };
        ST.detail = { kind: '', id: '' };
        ST.view = 'stage'; ST.stage = 'enroll';
        refresh(); U.toast('演示数据已重置');
      };
      if (typeof window.showConfirm === 'function') {
        window.showConfirm('重置演示数据',
          '将清空本模块的演示数据并按初始规则重新播种，纳管质控结论同步重算。确定继续吗？', doReset);
      } else { doReset(); }
      return;
    }

    /* ---- 筛选与分页 ---- */
    if (has('pg:filter:apply:')) {
      var fk = arg('pg:filter:apply:');
      if (!DEFAULT_FILTER[fk]) return;
      var got = readFilter(), next = {};
      Object.keys(ST.filter[fk] || {}).forEach(function (k) { next[k] = got[k] !== undefined ? got[k] : ST.filter[fk][k]; });
      Object.keys(got).forEach(function (k) { next[k] = got[k]; });
      ST.filter[fk] = next;
      ST.page[fk] = 1;
      refresh(); return;
    }
    if (has('pg:filter:reset:')) {
      var k2 = arg('pg:filter:reset:');
      if (!DEFAULT_FILTER[k2]) return;
      ST.filter[k2] = DEFAULT_FILTER[k2]();
      ST.page[k2] = 1;
      refresh(); return;
    }

    var mp = /^pge:page:(\d+)$/.exec(a);
    if (mp) {
      ST.page.enroll = parseInt(mp[1], 10);
      refresh(); return;
    }

    /* ---- KPI 卡已下线，旧的 pg:kpi 快捷筛选链接直接忽略 ---- */

    /* ---- 纳管「处理」：先进入该记录详情，再在详情页右侧拉起质控处理抽屉；详情页「质控」按钮原地拉起 ---- */
    if (a === 'pg:drawer:close') { closeDrawer(); return; }
    if (has('pg:drawer:enroll:')) { openEnrollDrawer(arg('pg:drawer:enroll:')); return; }
    if (has('pg:qc:enroll:')) {
      var qcId = arg('pg:qc:enroll:'), qcRec = D.findEnroll(qcId);
      if (!qcRec) { U.toast('纳管记录不存在'); return; }
      var alreadyHere = ST.view === 'record' && ST.detail.kind === 'enroll' && ST.detail.id === qcId;
      if (!alreadyHere) {
        ST.view = 'record'; ST.detail = { kind: 'enroll', id: qcId };
        go(CASE + 'enroll|' + qcId);
      }
      openEnrollDrawer(qcId); return;
    }

    /* ---- 记录详情：纳管记录 / 患者 ---- */
    if (has('pg:detail:')) {
      var r2 = a.slice(10), i2 = r2.indexOf(':');
      var kind2 = i2 < 0 ? r2 : r2.slice(0, i2), id2 = i2 < 0 ? '' : r2.slice(i2 + 1);
      ST.view = 'record'; ST.detail = { kind: kind2, id: id2 };
      go(CASE + kind2 + '|' + id2); return;
    }
    if (has('pg:patient:')) {
      var pp = arg('pg:patient:');
      ST.view = 'record'; ST.detail = { kind: 'patient', id: pp };
      go(CASE + 'patient|' + pp); return;
    }

    /* ---- 质控意见：唯一入口；结论=需整改时同一表单同步登记责任人与期限 ---- */
    if (has('pg:op:open:enroll:')) {
      var openId = arg('pg:op:open:enroll:'), openRec = D.findEnroll(openId);
      if (!openRec) { U.toast('纳管记录不存在'); return; }
      opinionModal(openRec); return;
    }
    if (has('pg:op:submit:')) {
      var rr = a.slice(13);
      var j = rr.indexOf(':');
      var kind3 = j < 0 ? rr : rr.slice(0, j), id3 = j < 0 ? '' : rr.slice(j + 1);
      /* 提交质控意见仅受理纳管记录 */
      if (kind3 !== 'enroll') return;
      var verdict3 = val('pgf-op-verdict'), assignee3 = val('pgf-op-assignee'), due3 = val('pgf-op-due');
      var risk3 = val('pgf-op-risk') || '一般';
      var actor3 = val('pgf-op-actor') || '王丽';
      var text3 = val('pgf-op-text');
      if (opinionMeta().risks.indexOf(risk3) < 0) { U.toast('请选择风险等级（严重 / 警告 / 一般）'); return; }
      if (kind3 === 'enroll' && verdict3 === '需整改' && !assignee3) { U.toast('请选择责任人'); return; }
      if (kind3 === 'enroll' && verdict3 === '需整改' && !due3) { U.toast('请选择整改期限'); return; }
      var res = D.submitOpinion(kind3, id3, { text: text3, verdict: verdict3, assignee: assignee3, due: due3, actor: actor3, risk: risk3 });
      if (!res.ok) { U.toast(res.msg); return; }
      U.closeModal();
      closeDrawer();
      var ok3 = kind3 === 'enroll' && verdict3 === '需整改'
        ? '质控意见已提交（风险等级 ' + risk3 + '），已标记需整改并指派 ' + res.rec.owner + '（期限 ' + res.rec.dueDate + '）'
        : res.msg + '（风险等级 ' + risk3 + '）';
      U.toast(ok3);
      refresh(); return;
    }

    /* ---- 健康档案质控：JSON 查看 / 导出全部质控结果（修改建议并入右上「质控」） ---- */
    if (a === 'pg:archive:export') {
      U.closeModal();
      var sa = D.exportArchiveReport();
      U.toast('健康档案质控结果报表已导出（' + sa.total + ' 份档案，质控通过 ' + sa.pass + ' 份，低质量 ' + sa.low + ' 份，更新滞后 ' + sa.stale + ' 份，平均完整性 ' + sa.avgScore + ' 分）');
      return;
    }
    if (has('pg:aqc:json:')) {
      archiveJsonModal(arg('pg:aqc:json:')); return;
    }


    /* ---- 纳管环节动作 ---- */
    if (a === 'pg:enroll:sync') { syncModal(); return; }
    if (has('pg:enroll:sync:')) {
      var src = arg('pg:enroll:sync:');
      var rr2 = D.reloadEnrolls(src);
      U.closeModal();
      U.toast(rr2.added ? '已同步 ' + rr2.added + ' 条「' + rr2.source + '」记录（已进入纳管质控清单）' : '没有新的待纳管患者');
      refresh(); return;
    }
    if (a === 'pg:enroll:load') {
      var rr3 = D.reloadEnrolls('确诊人群纳管');
      U.toast(rr3.added ? '已从报告卡同步 ' + rr3.added + ' 条「确诊人群纳管」记录（已进入纳管质控清单）' : '没有新的待纳管患者');
      refresh(); return;
    }
    if (has('pg:enroll:one:')) {
      var pid2 = arg('pg:enroll:one:');
      var er = D.enrollPatient(pid2);
      U.closeModal();
      U.toast(er.msg);
      if (er.ok && er.rec) { ST.view = 'record'; ST.detail = { kind: 'enroll', id: er.rec.id }; go(CASE + 'enroll|' + er.rec.id); return; }
      refresh(); return;
    }
    /* 顶部三条预警条及其名单弹窗（应纳未纳 / 档案更新滞后 / 档案低质量）保持删除：
       pg:missing:list / pg:stale:list / pg:lq:list 及 pg:lq:view: / pg:stale:view: 不再受理；
      低质量档案改由纳管清单筛选下拉与处理抽屉顶部只读展示 */
    if (a === 'pg:enroll:export') {
      U.closeModal();
      var se = D.exportEnrollReport();
      U.toast('纳管质控结果报表已导出（' + se.total + ' 条，通过率 ' + se.passRate + '%）'); return;
    }
    if (a === 'pg:enroll:lateexport') {
      U.closeModal();
      var sl = D.lateList();
      D.downloadSections('纳管超时预警清单_' + D.today(), [{
        headers: ['纳管ID', '患者ID', '患者姓名', '纳管依据', '确诊/评估日期', '纳管时间', '时限(小时)', '超时(小时)', '责任人', '整改期限'],
        rows: sl.map(function (x) {
          var p = D.patientOf(x.enroll.patientId) || {};
          return [x.enroll.id, x.enroll.patientId, p.name || '', x.enroll.basis, x.enroll.refDate, x.enroll.enrollAt, x.hours, x.over, x.enroll.owner || '', x.enroll.dueDate || ''];
        })
      }]);
      U.toast('已导出超时预警清单 ' + sl.length + ' 条'); return;
    }
  });

  document.addEventListener('change', function (ev) {
    if (!ev.target) return;
    if (ev.target.id === 'pgf-op-verdict') syncOpinionFields();
    else if (ev.target.id === 'pgf-op-risk') syncRiskTone();
  });

  /* ==================== 路由接管 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    var mine = id === ENTRY || id.indexOf(STAGE) === 0 || id.indexOf(CASE) === 0;
    if (mine) {
      var box = document.getElementById('pageContainer');
      var route = id === ENTRY ? STAGE + 'enroll' : id;
      if (id === ENTRY) {
        /* 菜单入口沿用 pg-workbench，兼容旧链接；直接展示纳管质控清单 */
        ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + route); } catch (e3) {}
      } else if (id.indexOf(STAGE) === 0) {
        /* 清单路由只有纳管质控；旧 stage 路由统一回落纳管质控 */
        route = STAGE + 'enroll';
        ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + route); } catch (e4) {}
      } else if (id.indexOf(CASE) === 0) {
      var rest = id.slice(CASE.length), i = rest.indexOf('|');
      var kd = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
      if (kd === 'archive' || kd === 'group') {
        /* 健康档案质控、分组质控页面已删除，旧书签回落纳管质控 */
        route = STAGE + 'enroll';
        ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + route); } catch (e6) {}
      } else {
        ST.view = 'record'; ST.stage = 'enroll'; ST.detail = { kind: kd, id: rid };
        try { history.replaceState(null, '', '#' + id); } catch (e5) {}
      }
      }
      var staleRoute = route !== id;
      var html = renderPageId(route);
      if (box && html != null) box.innerHTML = html;
      if (staleRoute) {
        /* 底层 navigateTo 会在 renderPage 后回写旧 hash；下一拍把已删除 / 旧入口链接规范到现行路由 */
        setTimeout(function () {
          try {
            var now = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
            if (now === id) history.replaceState(null, '', '#' + route);
          } catch (e7) {}
        }, 0);
      }
      if (window.setActiveMenu) window.setActiveMenu(ENTRY);
      if (window.updateBreadcrumb) {
        var sub = ST.view === 'stage' ? '纳管质控' :
          ST.view === 'record' ? (ST.detail.kind === 'patient' ? '待纳管患者 ' + ST.detail.id : '记录质控 · ' + ST.detail.id) : '';
        window.updateBreadcrumb(ENTRY, sub);
      }
      try { if (window.autoSizeSelects) window.autoSizeSelects(); } catch (e) {}
      try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e2) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* hash 直达兜底：支持 #pg-workbench / #pg-stage|enroll / #pg-case|enroll|EN2026001 / #pg-case|patient|P1045 */
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
      if (!h) return;
      if (h === ENTRY || h.indexOf(STAGE) === 0) { window.renderPage(h); return; }
      if (h.indexOf(CASE) === 0) {
        var rest = h.slice(CASE.length), i = rest.indexOf('|');
        var kd = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
        if (kd && rid) window.renderPage(h);
      }
    } catch (e) { /* 忽略 */ }
  });

  window.PGQ = {
    state: ST,
    pageIds: [ENTRY, STAGE + 'enroll'],
    detailKinds: ['enroll', 'patient'],
    renderPageId: renderPageId,
    drawerHtml: function (id) { var e = D.findEnroll(id); return e ? drawerInner(e) : ''; },
    FP_MAP: FP_MAP,
    refresh: refresh,
    /* 外部（菜单/其他模块）跳转入口：open(kind, id) 打开记录；openChain(pid) 打开该患者的纳管记录（没有则去待纳管页） */
    open: function (kind, id) {
      ST.view = 'record'; ST.detail = { kind: kind, id: id };
      window.renderPage(CASE + kind + '|' + id);
    },
    openChain: function (pid) {
      ST.view = 'record'; ST.detail = { kind: 'patient', id: pid };
      window.renderPage(CASE + 'patient|' + pid);
    },
    openStage: function () {
      ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
      window.renderPage(STAGE + 'enroll');
    },
    back: function () {
      ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
      if (window.navigateTo) window.navigateTo(ENTRY); else refresh();
    }
  };
})();
