/* ==========================================================================
 * 人群纳管与分组质控（population-group-qc.js）—— 渲染层（简化版）
 *
 * 页面只有两层：
 *   ① 一个质控清单 pg-stage|enroll（单一清单，无页签条；分组质控清单/详情与页签已下线）
 *        菜单入口 id 仍为 pg-workbench，兼容旧链接，直接进入「纳管质控」；
 *        已删除质控工作台、待办队列、首页、健康档案质控、分组质控页面，
 *        以及纳管质控页顶部的三条预警条（应纳未纳 / 档案更新滞后 / 档案低质量）及其名单弹窗。
 *        低质量档案改在纳管清单「档案质量」列（低质量徽标，悬停可见通知时间）、筛选条「档案质量」下拉与「处理」抽屉顶部只读展示（含通知时间）。
 *   ② 记录详情 pg-case|enroll|<ID>
 *        判定、问题项、意见表单、日志都在这里（顶部四步进度条 / 卡点提示 / KPI 卡已删除）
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
  /* 单一清单：只保留纳管质控（分组质控页签/清单/详情已删除，顶部不再有页签条） */
  var STAGE_CN = { enroll: '纳管', group: '分组' };

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .pg-page{min-width:0}',
    /* 分组与干预记录：四列固定宽表，长文本（干预记录 / 多分组名）折行显示，不产生横向滚动 */
    '#pageContainer .pg-gwrap table.qc-tbl{min-width:0;table-layout:fixed}',
    '#pageContainer .pg-gwrap table.qc-tbl td{white-space:normal;word-break:break-word;line-height:1.6;padding-top:10px;padding-bottom:10px}',
    '#pageContainer .pg-gwrap table.qc-tbl td .badge{margin-right:4px}',
    /* 记录详情三大板块：患者标准化健康档案 / 纳管信息 / 分组与干预信息 */
    '#pageContainer .pg-sec{background:#fff;border:1px solid var(--border);border-radius:8px;overflow:hidden;margin-bottom:16px}',
    '#pageContainer .pg-sec-hd{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;min-height:46px;padding:10px 16px;border-bottom:1px solid var(--border);background:#f7fafc}',
    '#pageContainer .pg-sec-no{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:#244765;color:#fff;font-size:12px;font-weight:700;line-height:1}',
    '#pageContainer .pg-sec-tt{font-size:15px;font-weight:700;line-height:1.4;color:#1f2937}',
    '#pageContainer .pg-sec-sub{font-size:12px;font-weight:400;color:#94a3b8;margin-left:2px}',
    '#pageContainer .pg-sec-meta{margin-left:auto;display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12px;color:#64748b}',
    '#pageContainer .pg-sec-acts{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '#pageContainer .pg-gx .pg-sec-acts .btn{height:28px;padding:0 10px;font-size:12px}',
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
    '#pageContainer .pg-arch-empty{padding:9px 12px;margin-bottom:14px;border:1px solid #f0e0c8;border-left:3px solid #d98b2b;border-radius:4px;background:#fffbf5;color:#7a4a00;font-size:12.5px;line-height:1.65}',
    /* 纳管信息：核心字段 + 单行校验摘要 + 条件预警/整改指派 */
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
    '#pageContainer .pg-enr-owner{margin-left:auto;display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 8px;white-space:nowrap}',
    '#pageContainer .pg-enr-owner b{font-weight:700}',
    '#pageContainer .pg-enr-owner .sep{display:inline-block;width:1px;height:12px;background:currentColor;opacity:.28;margin:0 2px}',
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
    '#pageContainer .pg-export-grid{display:flex;flex-direction:column;gap:8px;align-items:stretch}',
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
    '.pgd-arch-advice{margin:0 0 12px;padding:0 0 2px;border-bottom:1px dashed #d0d9e2}',
    '.pgd-arch-title{font-size:13px;line-height:1.6;font-weight:600;color:#334155;margin:0 0 2px}',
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
    /* ===== 分组质控：清单指标卡 / 详情高风险横幅 / 条件与成员核查 ===== */
    '.pg-gqc-top{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:0 0 12px}',
    '.pg-gqc-tile{position:relative;overflow:hidden;padding:11px 12px;border:1px solid #dbe4ee;border-radius:9px;background:linear-gradient(180deg,#fff,#f6f9fc);min-width:0}',
    '.pg-gqc-tile:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:#244765}',
    '.pg-gqc-tile.tone-danger:before{background:#d92d20}.pg-gqc-tile.tone-warn:before{background:#d97706}.pg-gqc-tile.tone-ok:before{background:#12b76a}',
    '.pg-gqc-tile-k{font-size:12px;color:#667085;line-height:1.5;margin-bottom:4px}',
    '.pg-gqc-tile-v{font-size:22px;font-weight:700;line-height:1.2;color:#1f2937;font-variant-numeric:tabular-nums}',
    '.pg-gqc-tile-v small{font-size:12px;font-weight:400;color:#667085;margin-left:2px}',
    '.pg-gqc-tile-s{font-size:11.5px;color:#8a94a6;line-height:1.55;margin-top:4px}',
    '.pg-gqc-hero{position:relative;margin:0 0 14px;padding:15px 17px 14px;border:1px solid #cfdbe8;border-left:4px solid #244765;border-radius:10px;background:linear-gradient(135deg,#f8fbff 0%,#eef4fa 100%)}',
    '.pg-gqc-hero.is-high{border-color:#fecdca;border-left-color:#d92d20;background:linear-gradient(135deg,#fffafa 0%,#fef1f0 100%)}',
    '.pg-gqc-hero-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px}',
    '.pg-gqc-hero-name{font-size:18px;font-weight:700;color:#1f2937;line-height:1.35;margin-right:2px}',
    '.pg-gqc-hero-sub{font-size:12px;color:#667085;line-height:1.6}',
    '.pg-gqc-hero-acts{margin-left:auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap}',
    '.pg-gqc-hero-kv{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
    '.pg-gqc-hero-kv>div{min-width:0;padding:7px 9px;border-radius:6px;background:rgba(255,255,255,.72);border:1px solid rgba(208,213,221,.7)}',
    '.pg-gqc-hero-kv span{display:block;font-size:11.5px;color:#667085;line-height:1.5;margin-bottom:1px}',
    '.pg-gqc-hero-kv b{display:block;font-size:12.5px;color:#1f2937;font-weight:600;line-height:1.55;word-break:break-word}',
    '.pg-gqc-alert{margin:10px 0 0;padding:9px 12px;border-radius:7px;font-size:12.5px;line-height:1.75;border:1px solid #e4e7ec;background:#fff}',
    '.pg-gqc-alert b{display:inline-block;margin-right:6px;font-weight:700}',
    '.pg-gqc-alert-danger{border-color:#fecdca;background:#fef3f2;color:#912018}',
    '.pg-gqc-alert-warn{border-color:#fedf89;background:#fffaeb;color:#93370d}',
    '.pg-gqc-alert-ok{border-color:#abefc6;background:#ecfdf3;color:#085d3a}',
    '.pg-gqc-alert-info{border-color:#b2ddff;background:#eff8ff;color:#175cd3}',
    '.pg-gqc-block{margin:0 0 16px;padding:13px 14px 14px;border:1px solid #e4e7ec;border-radius:9px;background:#fff}',
    '.pg-gqc-block-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}',
    '.pg-gqc-block-t{font-size:14px;font-weight:700;color:#1f2937;line-height:1.45}',
    '.pg-gqc-block-tip{font-size:12px;color:#8a94a6;line-height:1.6}',
    '.pg-gqc-block-meta{margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:#667085}',
    '.pg-gqc-good{color:#067647;font-weight:700}.pg-gqc-mid{color:#b54708;font-weight:700}.pg-gqc-bad{color:#b42318;font-weight:700}',
    '.pg-gqc-cond{margin:8px 0 10px;padding:10px 12px;border:1px dashed #b8c7da;border-radius:7px;background:#f8fbff;font-size:13.5px;line-height:1.75;color:#1e3a5f;font-weight:600}',
    '.pg-gqc-cond small{display:block;margin-top:4px;font-size:11.5px;color:#8a94a6;font-weight:400;word-break:break-all}',
    '.pg-gqc-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 18px;margin:0}',
    '.pg-gqc-kv .pg-kv-item{padding:7px 0;border-bottom:1px dashed #e9edf2}',
    '.pg-gqc-fitwrap{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:2px 0 10px}',
    '.pg-gqc-bar{flex:1 1 240px;height:9px;border-radius:99px;background:#eef2f6;overflow:hidden;min-width:120px}',
    '.pg-gqc-bar>i{display:block;height:100%;border-radius:99px;background:#12b76a}',
    '.pg-gqc-bar.is-warn>i{background:#f79009}.pg-gqc-bar.is-bad>i{background:#f04438}',
    '.pg-gqc-strategy{padding:10px 12px;border-radius:7px;background:#f8fafc;border:1px solid #e4e7ec;font-size:13px;line-height:1.7;color:#334155}',
    '.pg-gqc-strategy.is-missing{background:#fffaeb;border-color:#fedf89;color:#93370d}',
    '.pg-gqc-muted{color:#98a2b3;font-size:12px;line-height:1.65}',
    '.pg-gqc-block .badge,.pg-gqc-table .badge{white-space:nowrap}',
    '.pg-gqc-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:7px}',
    '.pg-gqc-list li{padding:8px 10px;border:1px solid #e4e7ec;border-radius:7px;background:#fbfcfe;font-size:12.5px;line-height:1.65;color:#475467}',
    '.pg-gqc-list li.is-danger{border-color:#fecdca;background:#fff7f6;color:#912018}',
    '.pg-gqc-list li b{color:#1f2937}',
    '.pg-gqc-sug-tbl .pg-aqc-path{color:#98a2b3;font-size:11px}',
    '#pageContainer .pg-gqc-linkbtn{display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:0;border:0;background:none;color:#244765;font:inherit;font-weight:500;line-height:1.6;cursor:pointer}',
    '#pageContainer .pg-gqc-linkbtn:hover{text-decoration:underline}',
    '@media(max-width:980px){.pg-gqc-top{grid-template-columns:repeat(3,minmax(0,1fr))}.pg-gqc-hero-kv{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:640px){.pg-gqc-top{grid-template-columns:repeat(2,minmax(0,1fr))}.pg-gqc-hero-kv{grid-template-columns:1fr 1fr}.pg-gqc-hero-acts{margin-left:0;width:100%}.pg-gqc-kv{grid-template-columns:1fr 1fr}.pg-gqc-hero{padding:13px 12px}}',
    '@keyframes pgdFade{from{opacity:0}to{opacity:1}}',
    '@keyframes pgdSlide{from{transform:translateX(40px);opacity:.6}to{transform:translateX(0);opacity:1}}',
    '@media(prefers-reduced-motion:reduce){.pgd-mask,.pgd-drawer{animation:none}}',
    '@media(max-width:480px){.pgd-row2{grid-template-columns:1fr}}',
    '@media(max-width:360px){.pgd-hd{flex-wrap:wrap}.pgd-acts{margin-left:auto}}',
    '@media(max-width:640px){.pgd-mask{padding:0}.pgd-drawer{width:100%;border-radius:0}.pgd-hd{padding:16px 16px 12px}.pgd-bd{padding:12px 12px 20px}.pgd-block{padding:14px 12px 16px}.pgd-info th,.pgd-info td,.pgd-table th,.pgd-table td{padding:9px 10px;font-size:13px}.pgd-info th{width:25%}.pgd-info td{width:25%}.pgd-log th,.pgd-log td{padding:8px 6px;font-size:12px;line-height:1.55}}'
  ];
  /* ===== 分组质控 2.0：任务导向、低干扰的界面样式 ===== */
  var GX_CSS_A = `
  #pageContainer .pg-gx{--gx-ink:#182230;--gx-text:#344054;--gx-sub:#667085;--gx-mute:#98a2b3;--gx-line:#e4eaf1;--gx-soft:#f7f9fc;--gx-brand:#245b8a;color:var(--gx-text)}
  #pageContainer .pg-gx *{box-sizing:border-box}
  #pageContainer .pg-gx .qc-head{margin-bottom:14px}
  #pageContainer .pg-gx .qc-head .t{font-size:22px;letter-spacing:-.2px;color:var(--gx-ink)}
  #pageContainer .pg-gx .qc-head .s{font-size:13px;color:var(--gx-sub);margin-top:6px;line-height:1.6}
  #pageContainer .pg-gx .btn{height:34px;padding:0 14px;border-radius:8px;font-size:13px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:6px;box-shadow:none}
  #pageContainer .pg-gx .btn-sm{height:32px;padding:0 12px;font-size:12.5px}
  #pageContainer .pg-gx .btn-primary{background:var(--gx-brand);border-color:var(--gx-brand);color:#fff}
  #pageContainer .pg-gx .btn-primary:hover{background:#1c4d77;border-color:#1c4d77}
  #pageContainer .pg-gx .btn-outline{background:#fff;border:1px solid #cfd9e4;color:#2c435a}
  #pageContainer .pg-gx .btn-outline:hover{border-color:#9fb6ca;color:#1f4f78;background:#fbfdff}
  #pageContainer .pg-gx .btn-ghost{background:transparent;border:1px solid transparent;color:#475467}
  #pageContainer .pg-gx .btn-ghost:hover{background:#f2f6fa;color:#1f4f78}
  #pageContainer .pg-gx .pg-crumb{margin-bottom:12px;color:#8a97a8}
  .pg-gx-pill{display:inline-flex;align-items:center;height:23px;padding:0 9px;border-radius:999px;font-size:12px;font-weight:600;line-height:1;white-space:nowrap;border:1px solid transparent;vertical-align:middle}
  .pg-gx-pill.is-success{background:#ecfdf3;color:#087443;border-color:#c9eed8}
  .pg-gx-pill.is-danger{background:#fef1f0;color:#b42318;border-color:#f6d5d2}
  .pg-gx-pill.is-warning{background:#fff6e8;color:#b54708;border-color:#f8dfb9}
  .pg-gx-pill.is-info{background:#edf5fc;color:#1d5788;border-color:#d2e3f3}
  .pg-gx-pill.is-purple{background:#f4f0ff;color:#6941c6;border-color:#e4daf8}
  .pg-gx-pill.is-neutral{background:#f2f4f7;color:#475467;border-color:#e4e7ec}
  /* 清单概览 */
  .pg-gx-overview{display:grid;grid-template-columns:minmax(0,1fr) 360px;background:#fff;border:1px solid #e1e8f0;border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,.03);margin-bottom:16px;overflow:hidden}
  .pg-gx-ov-main{padding:20px 24px 19px;min-width:0}
  .pg-gx-ov-head{display:flex;align-items:center;gap:10px;margin-bottom:17px;flex-wrap:wrap}
  .pg-gx-eyebrow{font-size:12px;font-weight:700;color:#7a8aa0;letter-spacing:.04em}
  .pg-gx-ov-total{font-size:12px;color:#98a2b3}
  .pg-gx-ov-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}
  .pg-gx-ov-kpi{padding:0 24px;border-left:1px solid #edf1f6;min-width:0}
  .pg-gx-ov-kpi:first-child{padding-left:0;border-left:0}
  .pg-gx-ov-kpi-l{font-size:12.5px;color:#667085;margin-bottom:7px}
  .pg-gx-ov-kpi-v{font-size:30px;font-weight:700;color:var(--gx-ink);line-height:1.05;letter-spacing:-.6px;font-variant-numeric:tabular-nums}
  .pg-gx-ov-kpi-v small{font-size:14px;font-weight:600;color:#475569;margin-left:2px;letter-spacing:0}
  .pg-gx-ov-kpi-m{font-size:12px;color:#98a2b3;margin-top:8px;line-height:1.55}
  .pg-gx-attention{background:#f8fafc;border-left:1px solid #e8eef4;padding:18px 20px;display:flex;flex-direction:column;justify-content:center}
  .pg-gx-att-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .pg-gx-att-title{font-size:13px;font-weight:700;color:#475467}
  .pg-gx-att-num{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;background:#fff4e5;border:1px solid #f8dfb9;color:#b54708;font-size:12px;font-weight:700;white-space:nowrap}
  .pg-gx-att-desc{font-size:12px;color:#7a8aa0;line-height:1.65;margin-top:7px}
  .pg-gx-att-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:11px}
  .pg-gx-att-chip{border:1px solid #dfe7ef;background:#fff;border-radius:7px;padding:5px 9px;font-size:12px;color:#475569;cursor:pointer;font-family:inherit;line-height:1.45;transition:border-color .15s,color .15s}
  .pg-gx-att-chip:hover{border-color:#a9c1d8;color:#245b8a}
  .pg-gx-att-chip b{font-weight:700;color:#1f2937;margin-left:3px}
  .pg-gx-att-chip.is-alert{background:#fffbfa;border-color:#f3d9d5;color:#912018}
  .pg-gx-att-chip.is-alert b{color:#b42318}
  /* 清单主卡、筛选、表格 */
  .pg-gx-card{background:#fff;border:1px solid #e1e8f0;border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,.03);overflow:hidden;margin-bottom:16px}
  .pg-gx-card-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 22px 12px}
  .pg-gx-card-title{font-size:16px;font-weight:700;color:var(--gx-ink);line-height:1.4}
  .pg-gx-card-sub{font-size:12px;color:#98a2b3;margin-top:4px;line-height:1.5}
  .pg-gx-result{font-size:12px;color:#667085;white-space:nowrap;padding-top:3px}
  #pageContainer .pg-gx .pg-filter{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 22px 15px;border:0;border-radius:0;background:transparent;margin:0}
  #pageContainer .pg-gx .pg-filter .pgf-item{display:inline-flex;align-items:center;gap:6px;flex:none;min-width:0}
  #pageContainer .pg-gx .pg-filter .pgf-item label{font-size:12px;color:#7a8aa0;white-space:nowrap;margin:0}
  #pageContainer .pg-gx .pg-filter .pgf-search{flex:1 1 300px;min-width:220px;display:flex}
  #pageContainer .pg-gx .pg-filter .pgf-search input{width:100%;min-width:0}
  #pageContainer .pg-gx .pg-filter select,#pageContainer .pg-gx .pg-filter input{height:36px;padding:0 10px;border:1px solid #d9e2ec;border-radius:8px;font-size:12.5px;background:#fff;color:#334155;font-family:inherit;box-sizing:border-box;transition:border-color .15s,box-shadow .15s}
  #pageContainer .pg-gx .pg-filter select{width:auto;max-width:136px;padding-right:6px;cursor:pointer}
  #pageContainer .pg-gx .pg-filter input::placeholder{color:#a4afbd}
  #pageContainer .pg-gx .pg-filter select:focus,#pageContainer .pg-gx .pg-filter input:focus{outline:none;border-color:#7fa8c9;box-shadow:0 0 0 3px rgba(36,91,138,.1)}
  #pageContainer .pg-gx .pg-filter .acts{display:flex;gap:6px;justify-content:flex-end;margin-left:auto;flex:none}
  #pageContainer .pg-gx .pg-filter .acts .btn{height:36px;padding:0 12px}
  .pg-gx-tablewrap{overflow-x:auto;border-top:1px solid #edf1f6}
  #pageContainer .pg-gx table.pg-gx-tbl{width:100%;min-width:1000px;border-collapse:separate;border-spacing:0;table-layout:fixed;background:#fff}
  .pg-gx-tbl th{padding:11px 12px;background:#f8fafc;border-bottom:1px solid #e7edf4;color:#7a8aa0;font-size:12px;font-weight:600;text-align:left;white-space:nowrap;letter-spacing:.02em}
  .pg-gx-tbl td{padding:15px 12px;border-bottom:1px solid #f0f3f7;vertical-align:middle;color:#475467;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
  .pg-gx-tbl th:first-child,.pg-gx-tbl td:first-child{padding-left:22px}
  .pg-gx-tbl th:last-child,.pg-gx-tbl td:last-child{padding-right:22px}
  .pg-gx-tbl tbody tr:last-child td{border-bottom:0}
  .pg-gx-tbl tbody tr{transition:background .15s}
  .pg-gx-tbl tbody tr:hover{background:#f9fbfd}
  .pg-gx-tbl tbody tr.is-risk{background:#fffdfc}
  .pg-gx-tbl tbody tr.is-risk:hover{background:#fffbf9}
  .pg-gx-gname{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13.5px;font-weight:600;color:var(--gx-ink);line-height:1.5}
  .pg-gx-gid{font-size:11.5px;color:#98a2b3;margin-top:4px;font-variant-numeric:tabular-nums;letter-spacing:.02em}
  .pg-gx-cond{color:#475467;line-height:1.65;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .pg-gx-num{font-weight:700;color:var(--gx-ink);font-size:15px;line-height:1.3;font-variant-numeric:tabular-nums}
  .pg-gx-num small{font-size:12px;font-weight:500;color:#667085;margin-left:2px}
  .pg-gx-num.is-low{color:#b54708}
  .pg-gx-subline{font-size:11.5px;color:#98a2b3;line-height:1.55;margin-top:4px}
  .pg-gx-score{display:inline-flex;align-items:center;gap:7px}
  .pg-gx-mini{width:42px;height:5px;border-radius:99px;background:#eef2f6;overflow:hidden;display:inline-block;flex:none}
  .pg-gx-mini>i{display:block;height:100%;border-radius:99px;background:#2e8b6e}
  .pg-gx-mini.is-warn>i{background:#e3a008}
  .pg-gx-mini.is-bad>i{background:#e07a6a}
  .pg-gx-rowacts{display:flex;flex-direction:column;align-items:flex-start;gap:3px}
  #pageContainer .pg-gx .pg-gx-detail{border:0;background:none;padding:0;color:#245b8a;font:inherit;font-size:13px;font-weight:600;cursor:pointer;line-height:1.6}
  #pageContainer .pg-gx .pg-gx-detail:hover{color:#163f63;text-decoration:underline}
  #pageContainer .pg-gx .pg-gx-suggest{border:0;background:none;padding:0;color:#7a8aa0;font:inherit;font-size:12px;cursor:pointer;line-height:1.5}
  #pageContainer .pg-gx .pg-gx-suggest:hover{color:#245b8a}
  .pg-gx-empty{padding:44px 20px;text-align:center;color:#7a8aa0;font-size:13px;line-height:1.8}
  .pg-gx-empty b{display:block;color:#344054;font-size:14px;margin-bottom:3px}
  .pg-gx-empty .btn{margin-top:12px}
  .pg-gx-pager{padding:0 12px}
  `;
  var GX_CSS_B = `
  /* 详情：摘要、提示、页签、面板 */
  .pg-gx-case{background:#fff;border:1px solid #e1e8f0;border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,.03);padding:22px 24px;margin-bottom:14px}
  .pg-gx-case-top{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
  .pg-gx-case-main{min-width:0;flex:1}
  .pg-gx-case-id{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .pg-gx-case-name{font-size:21px;font-weight:700;color:var(--gx-ink);line-height:1.4;margin:0;letter-spacing:-.2px}
  .pg-gx-case-meta{display:flex;flex-wrap:wrap;gap:8px 26px;margin-top:13px;color:#667085;font-size:12.5px;line-height:1.6}
  .pg-gx-case-meta b{font-weight:600;color:#344054;margin-left:4px}
  .pg-gx-case-side{display:flex;gap:24px;padding-left:24px;border-left:1px solid #edf1f6;flex:none}
  .pg-gx-side-stat span{display:block;font-size:11.5px;color:#98a2b3;line-height:1.5}
  .pg-gx-side-stat b{display:block;font-size:21px;font-weight:700;color:var(--gx-ink);line-height:1.4;margin-top:3px;font-variant-numeric:tabular-nums}
  .pg-gx-side-stat b small{font-size:12px;font-weight:500;color:#667085;margin-left:1px}
  .pg-gx-notice{display:flex;gap:12px;align-items:flex-start;padding:13px 15px;border-radius:10px;margin-top:16px;border:1px solid transparent}
  .pg-gx-notice-ico{flex:none;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;line-height:1;margin-top:1px}
  .pg-gx-notice-bd{flex:1;min-width:0}
  .pg-gx-notice-title{font-size:13.5px;font-weight:700;line-height:1.5;margin-bottom:2px}
  .pg-gx-notice-desc{font-size:12.5px;line-height:1.7;opacity:.92}
  .pg-gx-notice-meta{font-size:12px;line-height:1.6;margin-top:4px;opacity:.72}
  .pg-gx-notice.is-danger{background:#fff8f7;border-color:#f3d8d4;color:#8a1c14}
  .pg-gx-notice.is-danger .pg-gx-notice-ico{background:#fbe3e0;color:#b42318}
  .pg-gx-notice.is-warning{background:#fffaf1;border-color:#f5e1bd;color:#93370d}
  .pg-gx-notice.is-warning .pg-gx-notice-ico{background:#ffefd4;color:#b54708}
  .pg-gx-notice.is-success{background:#f4fbf7;border-color:#d2eddd;color:#08643f}
  .pg-gx-notice.is-success .pg-gx-notice-ico{background:#dff4e8;color:#087443}
  .pg-gx-notice.is-info{background:#f4f9fd;border-color:#d7e6f3;color:#1d4f7a}
  .pg-gx-notice.is-info .pg-gx-notice-ico{background:#e1effa;color:#245b8a}
  .pg-gx-tabs{display:flex;align-items:center;gap:4px;margin:0 0 14px;padding:4px;background:#fff;border:1px solid #e1e8f0;border-radius:12px;box-shadow:0 1px 2px rgba(15,23,42,.03);overflow-x:auto}
  .pg-gx-tab{appearance:none;border:0;background:transparent;border-radius:8px;padding:9px 15px;font-family:inherit;font-size:13px;font-weight:600;color:#667085;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;line-height:1.5;transition:background .15s,color .15s}
  .pg-gx-tab:hover{background:#f4f8fb;color:#245b8a}
  .pg-gx-tab.is-active{background:#eef5fb;color:#1f4f78}
  .pg-gx-tab-n{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#eef2f6;color:#64748b;font-size:11px;font-weight:700;line-height:1}
  .pg-gx-tab.is-active .pg-gx-tab-n{background:#d8e8f5;color:#1f4f78}
  .pg-gx-grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(300px,.8fr);gap:14px;align-items:start;margin-bottom:14px}
  .pg-gx-panel{background:#fff;border:1px solid #e1e8f0;border-radius:14px;box-shadow:0 1px 2px rgba(15,23,42,.03);overflow:hidden;margin-bottom:14px}
  .pg-gx-grid>.pg-gx-panel{margin-bottom:0}
  .pg-gx-panel-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:17px 22px 11px}
  .pg-gx-panel-title{font-size:15px;font-weight:700;color:var(--gx-ink);line-height:1.45;margin:0}
  .pg-gx-panel-desc{font-size:12px;color:#98a2b3;line-height:1.6;margin-top:4px}
  .pg-gx-panel-bd{padding:2px 22px 19px}
  .pg-gx-textbtn{border:0;background:none;padding:2px 0;color:#245b8a;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;line-height:1.6}
  .pg-gx-textbtn:hover{text-decoration:underline;color:#163f63}
  .pg-gx-info{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 28px}
  .pg-gx-info-item{padding:11px 0;border-bottom:1px solid #f0f3f7;min-width:0}
  .pg-gx-info-item.is-full{grid-column:1/-1}
  .pg-gx-info-k{font-size:11.5px;color:#98a2b3;line-height:1.5;margin-bottom:4px}
  .pg-gx-info-v{font-size:13px;color:#344054;line-height:1.7;overflow-wrap:anywhere}
  .pg-gx-info-v b{font-weight:600;color:var(--gx-ink)}
  .pg-gx-prog-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid #f0f3f7;font-size:12.5px;line-height:1.6}
  .pg-gx-prog-row:last-child{border-bottom:0;padding-bottom:0}
  .pg-gx-prog-k{color:#98a2b3;flex:none}
  .pg-gx-prog-v{color:#344054;font-weight:600;text-align:right;min-width:0}
  .pg-gx-prog-v.is-muted{font-weight:400;color:#98a2b3}
  /* 问题清单 */
  .pg-gx-issues{display:flex;flex-direction:column;gap:9px}
  .pg-gx-issue{border:1px solid #e8edf3;border-radius:10px;padding:12px 14px;background:#fcfdfe}
  .pg-gx-issue.is-severe{border-color:#f4ddd9;background:#fffcfb}
  .pg-gx-issue.is-warn{border-color:#f3e5cb;background:#fffdf9}
  .pg-gx-issue-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .pg-gx-issue-title{font-size:13.5px;font-weight:700;color:var(--gx-ink);line-height:1.5}
  .pg-gx-issue-reason{font-size:12.5px;color:#475467;line-height:1.7;margin-top:5px}
  .pg-gx-issue-advice{font-size:12.5px;color:#1f4f78;line-height:1.7;margin-top:6px;padding:7px 10px;background:#f2f7fb;border-radius:7px}
  .pg-gx-issue-advice b{font-weight:700;margin-right:4px}
  .pg-gx-okbox{display:flex;align-items:flex-start;gap:9px;padding:12px 14px;border-radius:10px;background:#f4fbf7;border:1px solid #d2eddd;color:#08643f;font-size:12.5px;line-height:1.7}
  .pg-gx-okbox-ico{flex:none;width:20px;height:20px;border-radius:50%;background:#dff4e8;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;margin-top:1px}
  .pg-gx-okbox b{font-weight:700}
  .pg-gx-softbox{padding:13px 15px;border-radius:10px;background:#f7fafc;border:1px solid #e4ecf4;font-size:13px;color:#334155;line-height:1.75}
  .pg-gx-softbox.is-warning{background:#fffaf1;border-color:#f3e1bd;color:#93370d}
  /* 入组规则 */
  .pg-gx-condition{padding:16px 18px;border-radius:10px;background:#f6f9fc;border:1px solid #e1ebf3}
  .pg-gx-condition-l{font-size:11.5px;color:#8a9aad;margin-bottom:5px;letter-spacing:.02em}
  .pg-gx-condition-v{font-size:15px;font-weight:600;color:#1e3a5f;line-height:1.8;overflow-wrap:anywhere}
  .pg-gx-subhd{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:17px 0 8px;flex-wrap:wrap}
  .pg-gx-subtitle{font-size:13px;font-weight:700;color:#344054;line-height:1.5}
  .pg-gx-subnote{font-size:12px;color:#98a2b3}
  .pg-gx-rulechips{display:flex;flex-wrap:wrap;gap:5px}
  .pg-gx-rulechip{display:inline-flex;align-items:center;height:24px;padding:0 8px;border-radius:6px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:600;line-height:1}
  .pg-gx-raw{margin-top:15px}
  .pg-gx-raw summary{cursor:pointer;font-size:12.5px;color:#7a8aa0;user-select:none;line-height:1.6}
  .pg-gx-raw summary:hover{color:#245b8a}
  .pg-gx-raw pre{margin:8px 0 0;padding:11px 13px;max-height:220px;overflow:auto;border:1px solid #e1e8f0;border-radius:8px;background:#f8fafc;color:#475569;font:12px/1.65 Consolas,Menlo,monospace;white-space:pre-wrap;word-break:break-word}
  /* 成员核查 */
  .pg-gx-statstrip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid #e8edf3;border-radius:10px;overflow:hidden;margin-bottom:15px;background:#fbfcfe}
  .pg-gx-strip-item{padding:11px 16px;border-left:1px solid #edf1f6;min-width:0}
  .pg-gx-strip-item:first-child{border-left:0}
  .pg-gx-strip-l{font-size:11.5px;color:#98a2b3;line-height:1.5}
  .pg-gx-strip-v{font-size:19px;font-weight:700;color:var(--gx-ink);line-height:1.4;margin-top:2px;font-variant-numeric:tabular-nums}
  .pg-gx-strip-v small{font-size:11.5px;font-weight:500;color:#98a2b3;margin-left:2px}
  .pg-gx-strip-v.is-good{color:#087443}.pg-gx-strip-v.is-warn{color:#b54708}.pg-gx-strip-v.is-bad{color:#b42318}
  .pg-gx-membername{font-size:13px;font-weight:600;color:var(--gx-ink);line-height:1.5}
  .pg-gx-memberid{font-size:11.5px;color:#98a2b3;line-height:1.5;margin-top:2px}
  .pg-gx-clinical{font-size:12.5px;color:#344054;line-height:1.6}
  .pg-gx-clinical small{display:block;font-size:11.5px;color:#98a2b3;margin-top:2px}
  .pg-gx-reason{font-size:12.5px;color:#667085;line-height:1.65}
  .pg-gx-conflict{border:1px solid #f3ddd9;border-radius:10px;background:#fffbfa;padding:13px 15px;margin-top:9px}
  .pg-gx-conflict-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px}
  .pg-gx-conflict-name{font-size:13.5px;font-weight:700;color:var(--gx-ink)}
  .pg-gx-conflict-name small{font-weight:400;color:#98a2b3;font-size:11.5px;margin-left:4px}
  .pg-gx-conflict-text{font-size:12.5px;color:#5b3a37;line-height:1.7}
  .pg-gx-conflict-tip{font-size:12.5px;color:#1f4f78;line-height:1.7;margin-top:5px}
  /* 干预策略 */
  .pg-gx-strategy-text{font-size:14px;color:#334155;line-height:1.85;padding:15px 17px;border-radius:10px;background:#f7fafc;border:1px solid #e4ecf4}
  .pg-gx-strategy-text.is-missing{background:#fffaf1;border-color:#f3e1bd;color:#93370d}
  .pg-gx-scorebig{display:flex;align-items:baseline;gap:7px;margin:2px 0 10px}
  .pg-gx-scorebig b{font-size:34px;font-weight:700;line-height:1.1;color:var(--gx-ink);letter-spacing:-.6px;font-variant-numeric:tabular-nums}
  .pg-gx-scorebig span{font-size:12.5px;color:#98a2b3}
  .pg-gx-bigbar{height:7px;border-radius:99px;background:#eef2f6;overflow:hidden;margin-bottom:16px}
  .pg-gx-bigbar>i{display:block;height:100%;border-radius:99px;background:#2e8b6e}
  .pg-gx-bigbar.is-warn>i{background:#e3a008}
  .pg-gx-bigbar.is-bad>i{background:#e07a6a}
  .pg-gx-factor{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:10px 0;border-bottom:1px solid #f0f3f7}
  .pg-gx-factor:last-child{border-bottom:0;padding-bottom:0}
  .pg-gx-factor-l{font-size:12.5px;font-weight:600;color:#344054;line-height:1.6}
  .pg-gx-factor-d{font-size:11.5px;color:#98a2b3;line-height:1.6;margin-top:2px}
  .pg-gx-factor-s{flex:none;font-size:12.5px;font-weight:700;color:#344054;font-variant-numeric:tabular-nums;white-space:nowrap;line-height:1.6}
  .pg-gx-factor-s.is-ok{color:#087443}.pg-gx-factor-s.is-warn{color:#b54708}
  /* 建议与时间线 */
  .pg-gx-sug{border:1px solid #e8edf3;border-radius:10px;padding:13px 15px;background:#fcfdfe;margin-bottom:9px}
  .pg-gx-sug:last-child{margin-bottom:0}
  .pg-gx-sug-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .pg-gx-sug-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;font-weight:700;color:var(--gx-ink)}
  .pg-gx-sug-time{font-size:11.5px;color:#98a2b3}
  .pg-gx-sug-body{font-size:13px;color:#344054;line-height:1.75;margin-top:8px}
  .pg-gx-sug-meta{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px;color:#667085;line-height:1.6;margin-top:9px;padding-top:9px;border-top:1px dashed #e8edf3}
  .pg-gx-sug-meta b{font-weight:600;color:#344054}
  .pg-gx-timeline{position:relative;margin-left:4px}
  .pg-gx-log{position:relative;padding:0 0 17px 20px;border-left:1px solid #e3eaf2}
  .pg-gx-log:last-child{border-left-color:transparent;padding-bottom:0}
  .pg-gx-log:before{content:"";position:absolute;left:-4px;top:5px;width:7px;height:7px;border-radius:50%;background:#7fa8c9;box-shadow:0 0 0 3px #f1f7fb}
  .pg-gx-log-hd{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .pg-gx-log-action{font-size:13px;font-weight:600;color:#344054;line-height:1.6}
  .pg-gx-log-time{font-size:11.5px;color:#98a2b3;white-space:nowrap}
  .pg-gx-log-note{font-size:12.5px;color:#667085;line-height:1.7;margin-top:3px}
  .pg-gx-log-actor{font-size:11.5px;color:#98a2b3;line-height:1.6;margin-top:3px}
  .pg-gx-muted-empty{padding:16px 0 4px;text-align:center;color:#98a2b3;font-size:12.5px;line-height:1.7}
  .pg-gx-muted-empty .btn{margin-top:10px}
  @media(max-width:1180px){.pg-gx-overview{grid-template-columns:1fr}.pg-gx-attention{border-left:0;border-top:1px solid #e8eef4}.pg-gx-grid{grid-template-columns:1fr}.pg-gx-case-top{flex-wrap:wrap}.pg-gx-case-side{border-left:0;padding-left:0;border-top:1px solid #edf1f6;padding-top:14px;width:100%}}
  @media(max-width:760px){.pg-gx-ov-kpis{grid-template-columns:1fr;gap:14px}.pg-gx-ov-kpi{padding:0;border-left:0;border-top:1px solid #edf1f6;padding-top:14px}.pg-gx-ov-kpi:first-child{border-top:0;padding-top:0}.pg-gx-info{grid-template-columns:1fr}.pg-gx-statstrip{grid-template-columns:repeat(2,minmax(0,1fr))}.pg-gx-strip-item:nth-child(3){border-left:0}.pg-gx-strip-item:nth-child(n+3){border-top:1px solid #edf1f6}.pg-gx-card-hd{padding:16px 16px 10px}.pg-gx-panel-hd{padding:16px 16px 10px}.pg-gx-panel-bd{padding:2px 16px 16px}#pageContainer .pg-gx .pg-filter{padding:0 16px 12px}#pageContainer .pg-gx .pg-filter .pgf-search{flex-basis:100%}.pg-gx-case{padding:18px 16px}.pg-gx-case-side{gap:28px}}
  @media(max-width:900px){#pageContainer .pg-gx .qc-head{flex-wrap:wrap;align-items:flex-start;gap:10px 16px}#pageContainer .pg-gx .qc-head .t{white-space:nowrap;font-size:21px}#pageContainer .pg-gx .qc-head .acts{display:flex;flex-wrap:wrap;gap:7px;margin-left:0}#pageContainer .pg-gx .qc-head .acts .btn{padding-left:11px;padding-right:11px}}
  `;
  (function () {
    var s = document.createElement('style');
    s.textContent = CSS.join('\n') + GX_CSS_A + GX_CSS_B;
    document.head.appendChild(s);
  })();

  /* ==================== 功能点对照（需求原编号：纳管 1-1~1-8 全量保留；健康档案 2-4 / 2-8 保留数据层判定，2-8 另在纳管清单「档案质量」列、筛选下拉与处理抽屉顶部只读展示；顶部预警条、名单弹窗、详情四步进度条均已删除） ==================== */
  var FP_MAP = {
    '1 高危人群纳管主记录': [
      ['1-1', '加载纳管记录（纳管ID、患者ID、依据、纳管时间、审核医生、状态）', '纳管质控页：两个分组——确诊人群纳管（参考报告卡登记编号/病理类型/ICD10/确诊日期）/ 高危人群纳管（筛查高危评估）；「同步来源」从报告卡 / 筛查中心拉取待纳管记录'],
      ['1-2', '校验纳管依据合规性（家族史需 ≥2 名一级亲属确诊）', '自动判定：确诊人群须关联报告卡且确诊日期一致；高危人群家族史须 ≥2 名一级亲属确诊；列表「校验结论」列 + 详情判定'],
      ['1-3', '核查纳管时间是否在时限内（确诊后 72 小时 / 评估后 30 天）', '自动判定，列表「校验结论」列 + 详情「纳管时限及时性判定」'],
      ['1-4', '超时未纳管生成预警，提示人工介入', '超出时限的记录在列表「是否超时」列标红，详情给出超时小时数与需人工介入的提示，可一键补建纳管'],
      ['1-5', '查看患者纳管状态、审核人、审核时间及问题项', '纳管记录详情（纳管记录卡 + 判定 + 问题项清单）'],
      ['1-6', '填写审核意见并提交', '纳管列表「处理」→「提交质控意见」（结论 + 意见；需整改时同步填责任人、期限）'],
      ['1-7', '导出纳管质控结果报表（通过率、问题分布、超时率）', '页头「导出」→ 纳管质控报表'],
      ['1-8', '重大缺陷自动标记「需整改」并指派责任人限期处理', '校验命中严重缺陷即自动置「需整改」+ 指派责任人 + 限期']
    ],
    '2 患者标准化健康档案质控（8 项）': [
      ['2-1', '获取健康档案（档案ID、患者ID、JSON 格式健康数据、最后更新时间）', '详情「01 患者标准化健康档案」顶部档案信息栏；「健康档案质控 → 查看档案数据 JSON」弹窗展示档案ID、患者ID、最后更新时间与健康数据各分区'],
      ['2-2', '检查健康档案 JSON 是否符合预定义结构，识别缺失字段或格式错误', '详情「健康档案质控 → 结构校验」指标卡 + 命中问题徽标 + 「结构校验明细」逐字段表（路径、必填/选填、档案值、校验结果、问题与修复建议），复用 D.inspectArchive'],
      ['2-3', '核查年龄、性别、肿瘤类型等关键字段与来源系统一致，防止数据漂移', '详情「健康档案质控」不展开字段明细，命中问题标签右侧以结果标签「已核对：与上游值一致」展示，底层复用 D.compareArchiveSource'],
      ['2-4', '超过规定周期（30 天）未更新时生成预警，提示补充信息', '详情「健康档案质控 → 更新状态」卡 + 黄色「更新滞后预警」条；纳管清单「档案质量」列附「更新滞后」徽标，筛选条「档案更新」可按滞后/正常筛选'],
      ['2-5', '查看指定患者健康档案的完整性、更新状态及质控结果', '详情「健康档案质控」汇总：完整性评分、更新时间/距今天数、结构校验、来源一致性、质控命中问题与低质量状态'],
      ['2-6', '对档案问题（字段缺失、值异常）提交修改建议并标注责任人', '与纳管质控合并：详情右上「质控」抽屉同一张表单，结论选「需整改」时显示档案问题字段/类型，提交后同步写入纳管意见与档案修改建议（D.submitArchiveSuggestion），责任人、期限共用'],
      ['2-7', '导出全部健康档案质控结果（完整性评分、更新频率、问题分类统计）', '详情/清单「导出档案质控」或页头「导出 ▾ → 健康档案质控结果报表」，调用 D.exportArchiveReport，导出五段：统计汇总、类型分布、问题分类统计、质控明细、数据漂移明细'],
      ['2-8', '严重缺失或数据错误时自动标记「低质量」并通知相关科室改进', '详情「健康档案质控」红色低质量提示（含通知科室、通知时间与发送状态）；数据层 D.runArchiveChecks 自动标记/通知并留痕；页面「重新校验」可即时重算并在提示中显示结果；清单档案质量列显示「低」档徽标']
    ],
    '3 分组与干预策略质控（8 项）': [
      ['3-1', '获取患者分组与干预策略记录（分组ID、名称、条件、成员列表、关联随访计划ID、科研邀请ID）', '分组质控清单 → 查看详情 → 「01 分组与干预策略记录」；「查看分组数据 JSON」展示 D.groupPayload 原始记录'],
      ['3-2', '检查分组条件是否符合临床逻辑（高危组须含 TNM III 期以上等），识别不合理分组', '详情「02 分组条件与临床逻辑校验」：条件字段/运算/阈值表、质控问题项；清单按「异常类型」筛选；自动质控命中严重问题即高风险'],
      ['3-3', '核查分组成员是否满足分组条件，识别误纳入或漏纳入', '详情「04 成员归属核查」：成员准确率、误纳/漏纳人数、逐人核查表；清单「入组条件/成员状态」参见详情；不满足者不会计入高危'],
      ['3-4', '列出同一患者被分配到多个矛盾分组的情况，提示需调整分组策略', '清单「质控问题」含分组矛盾/重复纳组徽标；详情「04 多分组冲突」逐条列出患者、两个分组、肿瘤分期与冲突原因及调整建议'],
      ['3-5', '查看指定分组的成员数量、干预策略、质控结果及存在的问题项', '分组详情：成员数、策略匹配度、状态、问题项清单、核查表和审查记录一页查看；清单每行亦有状态与问题摘要'],
      ['3-6', '对分组逻辑或成员归属提出修改建议（如该患者不符合高危组条件，应移出）', '清单/详情「提交修改建议」：问题维度、类型、关联患者、建议、责任人、整改期限；提交写入建议表与操作记录：D.submitGroupSuggestion'],
      ['3-7', '导出全部分组质控结果（分组合规率、成员准确率、干预策略匹配度等）', '分组清单「导出分组质控结果」或页头「导出」→ 分组质控结果报表，调用 D.exportGroupReport'],
      ['3-8', '分组存在严重逻辑错误或成员混乱时自动标记「高风险」，并触发紧急审查', 'D.runGroupChecks 对严重问题自动置高风险并触发紧急审查（reviewStatus=待复核）；清单「重新质控全部」/详情“重新质控”触发；详情红色横幅展示审查状态、部门与原因，人工复核前不自动解除']
    ]
  };

  /* ==================== 状态 ==================== */
  var ST = {
    view: 'stage',           /* stage | record */
    stage: 'enroll',
    page: { enroll: 1, group: 1 },
    filter: {
      enroll: { state: '', group: '', check: '', late: '', lq: '', stale: '', kw: '' },
      group: { state: '', kind: '', issue: '', kw: '' }
    },
    detail: { kind: '', id: '' },
    groupTab: 'overview'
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
    enroll: function () { return { state: '', group: '', check: '', late: '', lq: '', stale: '', kw: '' }; },
    group: function () { return { state: '', kind: '', issue: '', kw: '' }; }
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
  function head(sub, extraActs, customOnly) {
    return U.head('人群纳管与分组质控', sub, '', false,
      (extraActs || '') +
      (customOnly ? '' : '<button class="btn btn-outline btn-sm" data-qc="pg:export">导出 ▾</button>'));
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
      if (f.check) {
        var b = D.checkBasis(e), t = D.checkTimeliness(e);
        if (f.check === '依据不合规' && b.ok) return false;
        if (f.check === '时限超时' && t.ok) return false;
        if (f.check === '全部通过' && !(b.ok && t.ok)) return false;
      }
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
      /* 档案更新状态：按最后更新时间与 30 天周期实时判定 */
      if (f.stale) {
        var fa = D.archiveOf(e.patientId);
        var ft = (fa && D.archiveTimeliness) ? D.archiveTimeliness(fa) : null;
        var isStale = !!(ft && ft.stale);
        if (f.stale === '是' && !isStale) return false;
        if (f.stale === '否' && isStale) return false;
      }
      if (kw) {
        var hay = (e.id + ' ' + e.patientId + ' ' + (p.name || '') + ' ' + (e.basisDetail || '') + ' ' + eg + ' ' + refNoOf(e)).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  /* 档案质量列：展示质量分档徽标 + 更新滞后徽标（超 30 天）；详情在「01 患者标准化健康档案 → 健康档案质控」 */
  function archiveQualityCell(e) {
    var a = D.archiveOf(e.patientId);
    var h = archiveQualityBadge(e);
    if (!a) return h;
    var t = D.archiveTimeliness ? D.archiveTimeliness(a) : null;
    if (t && t.stale) {
      h += ' <span class="badge badge-danger pg-aqc-stale-tag" title="' + E('最后更新 ' + (a.updatedAt || '—') + '，距今 ' + t.days + ' 天，超过 ' + t.limit + ' 天更新周期') + '">更新滞后</span>';
    }
    return h;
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
    var list = filteredEnrolls();
    var sl = U.slice(list, ST.page.enroll, PER);

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:export">导出报表</button>' +
      '</div><div class="pg-hint" title="确诊人群纳管：参考报告卡（登记编号 / 病理类型 / ICD10 / 确诊日期），确诊后 72 小时内纳管；高危人群纳管：筛查中心高危评估，评估后 30 天内纳管">只分两组：确诊人群纳管（72h）· 高危人群纳管（30 天）</div></div>';

    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-e-state', optAll(D.ENROLL_ST), ST.filter.enroll.state) },
      { key: 'group', label: '纳管分组', inner: sel('pgf-e-group', optAll(D.ENROLL_GROUPS), ST.filter.enroll.group) },
      { key: 'check', label: '校验结论', inner: sel('pgf-e-check', optAll(['依据不合规', '时限超时', '全部通过']), ST.filter.enroll.check) },
      { key: 'late', label: '是否超时', inner: sel('pgf-e-late', [{ v: '', l: '全部' }, { v: '是', l: '是' }, { v: '否', l: '否' }], ST.filter.enroll.late) },
      { key: 'lq', label: '档案质量', inner: sel('pgf-e-lq', [{ v: '', l: '全部' }, { v: '高', l: '高' }, { v: '中', l: '中' }, { v: '低', l: '低' }], ST.filter.enroll.lq) },
      { key: 'stale', label: '档案更新', inner: sel('pgf-e-stale', [{ v: '', l: '全部' }, { v: '是', l: '更新滞后（超30天）' }, { v: '否', l: '更新正常' }], ST.filter.enroll.stale) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(ST.filter.enroll.kw) + '" placeholder="纳管ID / 患者ID / 姓名 / 报告卡号">' }
    ];

    /* 列表一个字段一列：姓名 / 患者ID / 性别 / 年龄 / 依据不再挤在同一格，质控状态 / 期限 / 操作各自成列 */
    var headers = ['居民姓名', '患者ID', '性别', '年龄', '筛查项目', '筛查机构', '风险分组', '筛查日期', '纳管时间', '质控状态', '档案质量', '是否超时', '整改期限', '操作'];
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
          { h: si ? E(si.project) : dash, raw: true },
          { h: si ? E(si.org) : dash, raw: true },
          { h: si ? riskBadge(si.risk) : dash, raw: true },
          { h: si ? E(si.screenDate) : dash, raw: true },
          { h: E(e.enrollAt || '—') },
          { h: stBadge(e.state || '待质控'), raw: true },
          { h: archiveQualityCell(e), raw: true },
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

  /* ==================== 分组与干预策略质控：清单 / 详情 / 修改建议 ==================== */
  function groupKindBadge(kind) {
    var cls = kind === '高危' ? 'badge-info' : (kind === '科研' ? 'badge-accent' : 'badge-muted');
    return '<span class="badge ' + cls + '">' + E(kind || '—') + '</span>';
  }
  function groupIssueBrief(issues) {
    var sev = 0, warn = 0;
    (issues || []).forEach(function (x) { if (x.level === '严重') sev++; else warn++; });
    if (!sev && !warn) return '<span class="badge badge-success">无问题</span>';
    return (sev ? '<span class="badge badge-danger">严重 ' + sev + '</span> ' : '') +
      (warn ? '<span class="badge badge-caution">警告 ' + warn + '</span>' : '');
  }
  function groupReviewBadge(g) {
    if (g.state === '已通过') return '<span class="badge badge-success">已完结</span>';
    if (g.reviewStatus) {
      var done = g.reviewStatus === '已复核' || g.reviewStatus === '已解除';
      return '<span class="badge badge-' + (done ? 'success' : 'danger') + '">' + E(g.reviewStatus) + '</span>' +
        (g.reviewOwner ? '<div class="pg-gqc-muted">复核：' + E(g.reviewOwner) + '</div>' : '');
    }
    if (g.state === '高风险') return '<span class="badge badge-danger">待复核</span>';
    return '<span class="pg-gqc-muted">—</span>';
  }
  function groupPctClass(v, hi) {
    var n = Number(v);
    if (isNaN(n)) return 'pg-gqc-muted';
    if (n >= (hi || 90)) return 'pg-gqc-good';
    if (n >= 75) return 'pg-gqc-mid';
    return 'pg-gqc-bad';
  }
  function conflictIdsOf() {
    var ids = {};
    (D.groupConflicts() || []).forEach(function (c) { if (c.a && c.a.id) ids[c.a.id] = 1; if (c.b && c.b.id) ids[c.b.id] = 1; });
    return ids;
  }
  function filteredGroups() {
    var f = (ST.filter && ST.filter.group) || {}, kw = (f.kw || '').toLowerCase(), cids = conflictIdsOf();
    return D.groups().filter(function (g) {
      if (f.state && g.state !== f.state) return false;
      if (f.kind && g.kind !== f.kind) return false;
      if (f.issue) {
        var check = D.checkGroup(g), codes = (check.issues || []).map(function (x) { return x.code; });
        var has = function (arr) { return arr.some(function (c) { return codes.indexOf(c) >= 0; }); };
        if (f.issue === 'logic' && !has(['逻辑不合理', '逻辑缺失', '逻辑错误', '条件非法', '条件缺失'])) return false;
        if (f.issue === 'member' && !has(['误纳入', '漏纳入', '成员混乱'])) return false;
        if (f.issue === 'conflict' && !cids[g.id]) return false;
        if (f.issue === 'strategy' && !has(['策略缺失', '策略不匹配', '科研邀请缺失'])) return false;
        if (f.issue === 'suggestion' && !(g.suggestions || []).length) return false;
      }
      if (kw) {
        var pids = (g.members || []).map(function (pid) { var p = D.patientOf(pid); return pid + ' ' + (p ? p.name : ''); }).join(' ');
        var audit = D.memberAuditRows(g).map(function (x) { return x.patientId + ' ' + x.name + ' ' + x.status; }).join(' ');
        var hay = [g.id, g.name, g.kind, g.state, g.strategy, g.followupPlanId, g.researchInviteId, g.owner, g.reviewOwner, D.conditionText(g.condition), pids, audit, (g.logs || []).map(function (x) { return x.action + x.note; }).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }
  function renderGroupListLegacy() {
    var stats = D.groupStats(), all = D.groups(), list = filteredGroups();
    var sl = U.slice(list, (ST.page && ST.page.group) || 1, PER);
    var sevAll = 0, warnAll = 0, highPending = 0;
    all.forEach(function (g) {
      var ck = D.checkGroup(g);
      (ck.issues || []).forEach(function (x) { if (x.level === '严重') sevAll++; else warnAll++; });
      if (g.state === '高风险' && g.reviewStatus === '待复核') highPending++;
    });
    var tiles = [
      { k: '分组总数', v: stats.total, s: '高危 ' + (stats.byKind['高危'] ? stats.byKind['高危'].total : 0) + ' · 常规 ' + (stats.byKind['常规'] ? stats.byKind['常规'].total : 0) + ' · 科研 ' + (stats.byKind['科研'] ? stats.byKind['科研'].total : 0) },
      { k: '分组合规率', v: stats.passRate + '%', s: '已通过 ' + stats.pass + ' / ' + stats.total, tone: stats.passRate >= 80 ? 'ok' : (stats.passRate >= 50 ? 'warn' : 'danger') },
      { k: '高风险分组', v: stats.high, s: '占比 ' + stats.highRate + '% · 自动触发紧急审查', tone: stats.high ? 'danger' : 'ok' },
      { k: '紧急审查待复核', v: highPending, s: '质控科复核后方可解除高风险', tone: highPending ? 'danger' : 'ok' },
      { k: '成员准确率', v: stats.avgAccuracy + '%', s: '误纳入 ' + stats.wrong + ' 人 · 漏纳入 ' + stats.missing + ' 人 · 成员 ' + stats.members + ' 人次', tone: stats.avgAccuracy >= 90 ? 'ok' : (stats.avgAccuracy >= 75 ? 'warn' : 'danger') },
      { k: '干预策略匹配度', v: stats.avgFit + '%', s: '分组冲突 ' + stats.conflicts + ' 组 · 修改建议 ' + stats.suggestionCount + ' 条', tone: stats.avgFit >= 90 ? 'ok' : (stats.avgFit >= 75 ? 'warn' : 'danger') }
    ];
    var top = '<div class="pg-gqc-top">' + tiles.map(function (t) {
      return '<div class="pg-gqc-tile' + (t.tone ? ' tone-' + t.tone : '') + '"><div class="pg-gqc-tile-k">' + E(t.k) + '</div>' +
        '<div class="pg-gqc-tile-v">' + E(String(t.v)) + '</div><div class="pg-gqc-tile-s">' + E(t.s) + '</div></div>';
    }).join('') + '</div>';

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:enroll">← 纳管质控</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:grp:export" title="导出分组合规率、成员准确率、干预策略匹配度、问题与修改建议明细">导出分组质控结果</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:gqc:recheck:all" title="重新按最新规则校验全部分组的条件逻辑、成员归属、分组冲突与干预策略；命中严重问题立即标记高风险并触发紧急审查">重新质控全部</button>' +
      '</div><div class="pg-hint">' + E('共 ' + stats.total + ' 个分组 · 严重问题 ' + sevAll + ' 项 · 警告 ' + warnAll + ' 项 · 成员准确率=' + '（在组人员中符合入组条件的占比），干预策略匹配度按定位要素 + 随访计划 + 高危风险相符综合计算') + '</div></div>';

    var gf = (ST.filter && ST.filter.group) || {};
    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-gqc-state', optAll(['待质控', '已通过', '高风险']), gf.state) },
      { key: 'kind', label: '分组定位', inner: sel('pgf-gqc-kind', optAll(['高危', '常规', '科研']), gf.kind) },
      { key: 'issue', label: '问题类型', inner: sel('pgf-gqc-issue', [{ v: '', l: '全部' }, { v: 'logic', l: '临床逻辑不合理' }, { v: 'member', l: '成员误纳入 / 漏纳入' }, { v: 'conflict', l: '多分组冲突' }, { v: 'strategy', l: '干预策略不匹配' }, { v: 'suggestion', l: '已有修改建议' }], gf.issue) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(gf.kw || '') + '" placeholder="分组ID / 名称 / 条件 / 成员姓名或ID / 随访计划ID / 科研邀请ID">' }
    ];

    var headers = ['分组ID', '分组名称 / 定位', '入组条件（可读）', '成员数', '成员准确率', '干预策略匹配度', '质控状态 / 问题', '高风险复核流程', '建议', '操作'];
    var dash = '<span style="color:#94a3b8">—</span>';
    var rows = sl.rows.map(function (g) {
      var ck = D.checkGroup(g), a = D.memberAudit(g), f = D.strategyFit(g), sug = (g.suggestions || []).length;
      var isHigh = g.state === '高风险';
      return {
        cls: isHigh ? 'abn-row' : '',
        cells: [
          { h: '<b>' + E(g.id) + '</b>', raw: true },
          { h: '<b>' + E(g.name) + '</b> ' + groupKindBadge(g.kind), raw: true },
          { h: E(D.conditionText(g.condition) || '未配置入组条件'), raw: true },
          { h: E(String((g.members || []).length)), raw: true },
          { h: '<span class="' + groupPctClass(a.accuracy, 90) + '">' + E(String(a.accuracy)) + '%</span><div class="pg-gqc-muted">误纳 ' + a.wrong.length + ' · 漏纳 ' + a.missing.length + '</div>', raw: true },
          { h: '<span class="' + groupPctClass(f.fit, 90) + '">' + E(String(f.fit)) + '%</span><div class="pg-gqc-muted">' + (f.named ? '策略已命名' : '策略未命名') + '</div>', raw: true },
          { h: stBadge(g.state || '待质控') + '<div style="margin-top:4px">' + groupIssueBrief(ck.issues) + '</div>', raw: true },
          { h: groupReviewBadge(g), raw: true },
          { h: sug
            ? '<button type="button" class="pg-gqc-linkbtn" data-qc="pg:gqc:suggest:' + E(g.id) + '"><b>' + sug + '</b> 条</button>'
            : '<button type="button" class="pg-gqc-linkbtn" data-qc="pg:gqc:suggest:' + E(g.id) + '">＋建议</button>', raw: true },
          { h: '<button type="button" class="btn btn-ghost btn-sm" data-qc="pg:detail:group:' + E(g.id) + '">查看</button>', raw: true }
        ]
      };
    });

    return '<div class="pg-page">' + head('') + top + bar + filterBar(fields, 'group') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, widths: ['8%', '15%', '20%', '6%', '9%', '9%', '10%', '8%', '6%', '9%'], empty: '没有符合条件的分组' }) +
        U.pager(list.length, sl.page, PER, 'pgg'), '', '', true) + '</div>';
  }

  /* ---------- 分组质控 2.0：通用小组件与任务导向清单 ---------- */
  function gxPill(text, tone) {
    return '<span class="pg-gx-pill is-' + (tone || 'neutral') + '">' + E(text == null ? '' : text) + '</span>';
  }
  function gxKindPill(kind) {
    return gxPill(kind || '—', kind === '高危' ? 'info' : (kind === '科研' ? 'purple' : 'neutral'));
  }
  function gxStatePill(state) {
    var s = state || '待质控';
    return gxPill(s, s === '已通过' ? 'success' : (s === '高风险' ? 'danger' : 'warning'));
  }
  function gxCountIssues(issues) {
    var severe = 0, warn = 0;
    (issues || []).forEach(function (x) { if (x.level === '严重') severe++; else warn++; });
    return { severe: severe, warn: warn, total: severe + warn };
  }
  function gxIssueCards(issues) {
    if (!issues || !issues.length) return '<div class="pg-gx-okbox"><span class="pg-gx-okbox-ico">✓</span><div><b>未发现问题</b>　当前分组符合质控规则。</div></div>';
    return '<div class="pg-gx-issues">' + issues.map(function (x) {
      var severe = x.level === '严重';
      return '<div class="pg-gx-issue ' + (severe ? 'is-severe' : 'is-warn') + '">' +
        '<div class="pg-gx-issue-hd">' + gxPill(x.level || '警告', severe ? 'danger' : 'warning') + '<span class="pg-gx-issue-title">' + E(x.code || '质控问题') + '</span></div>' +
        '<div class="pg-gx-issue-reason">' + E(x.reason || '—') + '</div>' +
        (x.suggest ? '<div class="pg-gx-issue-advice"><b>处理建议</b>' + E(x.suggest) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }
  function gxPanel(title, desc, body, extra) {
    return '<section class="pg-gx-panel"><div class="pg-gx-panel-hd"><div><h3 class="pg-gx-panel-title">' + E(title) + '</h3>' +
      (desc ? '<div class="pg-gx-panel-desc">' + desc + '</div>' : '') + '</div>' + (extra || '') + '</div>' +
      '<div class="pg-gx-panel-bd">' + body + '</div></section>';
  }
  function renderGroupList() {
    var stats = D.groupStats(), all = D.groups(), list = filteredGroups();
    var sl = U.slice(list, (ST.page && ST.page.group) || 1, PER);
    var byKind = stats.byKind || {};
    var kindSummary = '高危 ' + (byKind['高危'] ? byKind['高危'].total : 0) + ' · 常规 ' + (byKind['常规'] ? byKind['常规'].total : 0) + ' · 科研 ' + (byKind['科研'] ? byKind['科研'].total : 0);
    var follow = Math.max(0, stats.total - stats.pass);
    var overview = '<section class="pg-gx-overview">' +
      '<div class="pg-gx-ov-main"><div class="pg-gx-ov-head"><span class="pg-gx-eyebrow">质控概览</span><span class="pg-gx-ov-total">共 ' + stats.total + ' 个分组 · ' + kindSummary + '</span></div>' +
        '<div class="pg-gx-ov-kpis">' +
          '<div class="pg-gx-ov-kpi"><div class="pg-gx-ov-kpi-l">分组合规率</div><div class="pg-gx-ov-kpi-v">' + E(String(stats.passRate)) + '<small>%</small></div><div class="pg-gx-ov-kpi-m">已通过 ' + stats.pass + ' / ' + stats.total + ' 个分组</div></div>' +
          '<div class="pg-gx-ov-kpi"><div class="pg-gx-ov-kpi-l">成员准确率</div><div class="pg-gx-ov-kpi-v">' + E(String(stats.avgAccuracy)) + '<small>%</small></div><div class="pg-gx-ov-kpi-m">误纳 ' + stats.wrong + ' 人 · 漏纳 ' + stats.missing + ' 人</div></div>' +
          '<div class="pg-gx-ov-kpi"><div class="pg-gx-ov-kpi-l">干预策略匹配度</div><div class="pg-gx-ov-kpi-v">' + E(String(stats.avgFit)) + '<small>%</small></div><div class="pg-gx-ov-kpi-m">按策略定位、随访计划和成员风险综合评估</div></div>' +
        '</div></div>' +
      '<div class="pg-gx-attention"><div class="pg-gx-att-head"><span class="pg-gx-att-title">' + (follow ? '待跟进' : '质控状态') + '</span><span class="pg-gx-att-num">' + (follow ? follow + ' 个分组' : '全部通过') + '</span></div>' +
        '<div class="pg-gx-att-desc">' + (follow ? '建议优先处理高风险分组，并完成人工复核。' : '当前所有分组均已通过质控。') + '</div></div></section>';

    var acts = '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:grp:export">导出质控结果</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:gqc:recheck:all">重新质控</button>';
    var gf = (ST.filter && ST.filter.group) || {};
    var fields = [
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(gf.kw || '') + '" placeholder="搜索分组名称、编号、成员姓名、随访计划或科研邀请 ID">' },
      { key: 'state', label: '质控状态', inner: sel('pgf-gqc-state', optAll(['待质控', '已通过', '高风险']), gf.state) },
      { key: 'kind', label: '分组定位', inner: sel('pgf-gqc-kind', optAll(['高危', '常规', '科研']), gf.kind) },
      { key: 'issue', label: '问题类型', inner: sel('pgf-gqc-issue', [{ v: '', l: '全部' }, { v: 'logic', l: '临床逻辑不合理' }, { v: 'member', l: '成员误纳入 / 漏纳入' }, { v: 'conflict', l: '多分组冲突' }, { v: 'strategy', l: '干预策略不匹配' }, { v: 'suggestion', l: '已有修改建议' }], gf.issue) }
    ];

    var rowsHtml = sl.rows.map(function (g) {
      var ck = D.checkGroup(g), a = D.memberAudit(g), f = D.strategyFit(g), sug = (g.suggestions || []).length;
      var cnt = gxCountIssues(ck.issues), state = g.state || '待质控', isRisk = state === '高风险';
      var issueShort = cnt.severe ? ('严重 ' + cnt.severe + ' 项' + (cnt.warn ? '，警告 ' + cnt.warn + ' 项' : '')) : (cnt.warn ? '警告 ' + cnt.warn + ' 项' : '未发现问题');
      var reviewLine = isRisk ? ((g.reviewStatus || '待复核') + ' · ' + issueShort) : issueShort;
      var miniCls = f.fit >= 100 ? '' : (f.fit >= 75 ? ' is-warn' : ' is-bad');
      var planNote = g.followupPlanId ? '' : ' · 未挂计划';
      var fitNote = (f.named ? '定位已覆盖' : '定位未覆盖') + planNote;
      return '<tr class="' + (isRisk ? 'is-risk' : '') + '">' +
        '<td><div class="pg-gx-gname"><span>' + E(g.name) + '</span>' + gxKindPill(g.kind) + '</div><div class="pg-gx-gid">' + E(g.id) + '</div></td>' +
        '<td><div class="pg-gx-cond" title="' + E(D.conditionText(g.condition) || '未配置入组条件') + '">' + E(D.conditionText(g.condition) || '未配置入组条件') + '</div></td>' +
        '<td><div class="pg-gx-num">' + (g.members || []).length + '<small>人</small></div><div class="pg-gx-subline">准确率 ' + E(String(a.accuracy)) + '% · 误纳 ' + a.wrong.length + ' · 漏纳 ' + a.missing.length + '</div></td>' +
        '<td><div class="pg-gx-score"><span class="pg-gx-num' + (f.fit < 100 ? ' is-low' : '') + '">' + E(String(f.fit)) + '<small>%</small></span><span class="pg-gx-mini' + miniCls + '"><i style="width:' + Math.max(0, Math.min(100, Number(f.fit) || 0)) + '%"></i></span></div><div class="pg-gx-subline">' + E(fitNote) + '</div></td>' +
        '<td>' + gxStatePill(state) + '<div class="pg-gx-subline">' + E(reviewLine) + '</div></td>' +
        '<td><div class="pg-gx-rowacts"><button type="button" class="pg-gx-detail" data-qc="pg:detail:group:' + E(g.id) + '">查看详情 <span aria-hidden="true">→</span></button>' +
          '<button type="button" class="pg-gx-suggest" data-qc="pg:gqc:suggest:' + E(g.id) + '">' + (sug ? '修改建议 ' + sug + ' 条' : '＋ 修改建议') + '</button></div></td></tr>';
    }).join('');
    if (!rowsHtml) {
      rowsHtml = '<tr><td colspan="6"><div class="pg-gx-empty"><b>没有找到符合条件的分组</b>可以调整筛选条件，或查看全部分组。' +
        '<br><button type="button" class="btn btn-outline btn-sm" data-qc="pg:filter:reset:group">清除筛选条件</button></div></td></tr>';
    }
    var table = '<div class="pg-gx-tablewrap"><table class="pg-gx-tbl"><colgroup><col style="width:22%"><col style="width:23%"><col style="width:14%"><col style="width:13%"><col style="width:15%"><col style="width:13%"></colgroup>' +
      '<thead><tr><th>分组</th><th>入组条件</th><th>成员核查</th><th>干预策略</th><th>质控状态</th><th>操作</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
    var filterHtml = filterBar(fields, 'group');
    var mainCard = '<section class="pg-gx-card"><div class="pg-gx-card-hd"><div><div class="pg-gx-card-title">分组列表</div><div class="pg-gx-card-sub">点击「查看详情」了解判定依据与处理建议</div></div>' +
      '<div class="pg-gx-result">当前显示 ' + list.length + ' / ' + stats.total + ' 个分组</div></div>' + filterHtml + table +
      '<div class="pg-gx-pager">' + U.pager(list.length, sl.page, PER, 'pgg') + '</div></section>';

    return '<div class="pg-page pg-gx">' + head('核查分组规则、成员归属和干预策略，及时处理高风险分组。', acts, true) + overview + mainCard + '</div>';
  }

  /* ==================== 3. 记录详情 ==================== */
  function recordBar(kind, id) {
    var cn = STAGE_CN[kind] || '';
    var rec = kind === 'enroll' ? D.findEnroll(id) : D.findGroup(id);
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
    var af = document.getElementById('pgf-op-afield'), at = document.getElementById('pgf-op-atype');
    if (af) af.required = needRect;
    if (at) at.required = needRect;
  }

  /* 质控与档案整改合并后的共用表单项：结论为「需整改」时，同一份意见同步写入健康档案修改建议 */
  function archiveSuggestMeta(a) {
    var ins = D.inspectArchive ? D.inspectArchive(a) : { rows: [] };
    var cmp = D.compareArchiveSource ? D.compareArchiveSource(a) : { rows: [] };
    var fields = [{ v: 'general', l: '档案整体（general）' }];
    var first = null;
    (ins.rows || []).forEach(function (r) {
      if (r.status === 'ok') return;
      if (!first) first = { path: r.path, label: r.label, status: r.status };
      fields.push({ v: r.path, l: r.label + '（' + r.path + '）· ' + (r.status === 'format' ? '格式错误' : '字段缺失') });
    });
    (cmp.rows || []).forEach(function (r) {
      if (!r.drift) return;
      if (!first) first = { path: r.field, label: r.label, status: 'drift' };
      if (!fields.some(function (o) { return o.v === r.field; })) {
        fields.push({ v: r.field, l: r.label + '（' + r.field + '）· 数据漂移' });
      }
    });
    var defType = first ? (first.status === 'missing' ? '字段缺失' : (first.status === 'format' ? '格式错误' : '数据漂移')) : '其他';
    var types = (D.SUGGEST_TYPES && D.SUGGEST_TYPES.length) ? D.SUGGEST_TYPES : ['字段缺失', '格式错误', '数据漂移', '值异常', '其他'];
    return { fields: fields, defField: first ? first.path : 'general', types: types, defType: defType };
  }
  function archiveSuggestBox(a) {
    if (!a) return '';
    var m = archiveSuggestMeta(a);
    return '<div class="pgd-arch-advice">' +
      '<div class="pgd-arch-title">健康档案修改建议</div>' +
      '<div class="hintx">随本次质控意见同步写入档案修改建议清单并标记「待整改」，责任人、期限沿用下方填写。</div>' +
      '<div class="row2">' +
        '<div class="fi"><label>档案问题字段（必填）</label>' + sel('pgf-op-afield', m.fields, m.defField) + '</div>' +
        '<div class="fi"><label>问题类型（必填）</label>' + sel('pgf-op-atype', m.types, m.defType) + '</div>' +
      '</div>' +
    '</div>';
  }

  function opinionModal(e) {
    var meta = opinionMeta();
    var arch = D.archiveOf && D.archiveOf(e.patientId) ? D.archiveOf(e.patientId) : null;
    var body = '<div class="pg-form pg-opinion-form">' +
      formRow('质控意见（必填）', '<textarea id="pgf-op-text" placeholder="' + E(meta.tips) + '"></textarea>', '意见写入操作日志，并作为质控结论依据') +
      '<div class="row3">' +
      '<div class="fi"><label>质控结论</label>' + sel('pgf-op-verdict', meta.verdicts) + '</div>' +
      '<div class="fi"><label>风险等级</label>' + sel('pgf-op-risk', meta.risks, '一般') + '</div>' +
      '<div class="fi"><label>质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div>' +
      '<div id="pgf-op-rect-fields" hidden>' +
      (arch ? archiveSuggestBox(arch) : '') +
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
    var arch = D.archiveOf && D.archiveOf(e.patientId) ? D.archiveOf(e.patientId) : null;
    var formHtml = '<div class="pg-opinion-form pgd-form">' +
      '<div class="fi"><label for="pgf-op-text">质控建议（必填）</label>' +
      '<textarea id="pgf-op-text" rows="4" placeholder="' + E(meta.tips) + '"></textarea></div>' +
      '<div class="row3">' +
      '<div class="fi"><label for="pgf-op-verdict">质控结论</label>' + sel('pgf-op-verdict', meta.verdicts) + '</div>' +
      '<div class="fi"><label for="pgf-op-risk">风险等级</label>' + sel('pgf-op-risk', meta.risks, '一般') + '</div>' +
      '<div class="fi"><label for="pgf-op-actor">质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div>' +
      '<div id="pgf-op-rect-fields" hidden>' +
      (arch ? archiveSuggestBox(arch) : '') +
      '<div class="row2">' +
      '<div class="fi"><label for="pgf-op-assignee">责任人（必填）</label>' + sel('pgf-op-assignee', D.ACTORS) + '</div>' +
      '<div class="fi"><label for="pgf-op-due">整改期限（必填）</label><input type="date" id="pgf-op-due" value="' + D.addDays(D.today(), 7) + '"></div>' +
      '</div>' +
      '<div class="hintx">提交后同时标记为「需整改」，并按以上责任人、期限限期整改' + (arch ? '；同时生成一条「待整改」的档案修改建议并更新档案责任人' : '') + '。</div>' +
      '</div>' +
      '<div class="hintx">结论对链路的影响：' + E(meta.effect) + (arch ? '；档案修改建议仅在结论为「需整改」时同步提交' : '') + '</div>' +
      '<div class="pgd-form-foot"><span class="pgd-form-note">提交后同步更新质控状态' + (arch ? '及档案修改建议' : '') + '</span>' +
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

  function archiveQcBlock(a, e, ck, score) {
    if (!a || !D.inspectArchive || !D.archiveTimeliness) return '';
    var ins = D.inspectArchive(a), tim = D.archiveTimeliness(a);
    var ni = D.archiveNotifyInfo ? D.archiveNotifyInfo(a) : {};
    var lowState = (a.state || '') === '低质量';
    var rows = ins.rows || [];
    var badReq = rows.filter(function (r) { return r.status === 'missing' && r.required; });
    var badFmt = rows.filter(function (r) { return r.status === 'format'; });
    var missingOpt = ins.missingOptional || 0;
    var cmp = D.compareArchiveSource ? D.compareArchiveSource(a) : null;
    var cmpRows = (cmp && cmp.rows) || [];
    var driftRows = cmpRows.filter(function (r) { return r && r.drift; });
    var unknownRows = cmpRows.filter(function (r) { return r && !r.ok && !r.drift; });

    /* 与「02 纳管信息」共用同一套质控摘要条与预警行，不再展开单独的字段校验表单 */
    var sc = (score === null || score === undefined || score === '' || isNaN(Number(score))) ? null : Number(score);
    var structTone = sc === null ? 'caution' : (sc >= 90 ? 'success' : (sc >= 80 ? 'warning' : 'danger'));
    var structNote = '预定义字段齐全';
    if (!rows.length) {
      structTone = 'caution'; structNote = '档案为空，无法校验';
    } else {
      var probs = [];
      if (badReq.length) probs.push('必填缺失 ' + badReq.length + ' 项');
      if (badFmt.length) probs.push('格式错误 ' + badFmt.length + ' 项');
      if (missingOpt) probs.push('选填缺失 ' + missingOpt + ' 项');
      if (probs.length) structNote = probs.join(' · ');
      if (badReq.length || badFmt.length) structTone = (sc !== null && sc < 80) || badFmt.length ? 'danger' : 'warning';
    }
    var structHtml = '<span class="badge badge-' + structTone + '">' + (sc === null ? '—' : E(String(sc)) + ' 分') + '</span>' +
      '<span class="pg-enr-val">' + E(structNote) + '</span>';

    var srcTone = 'caution', srcLabel = '待核查', srcNote = '暂无可比对数据';
    if (!cmp) {
      srcNote = '未启用来源比对';
    } else if (cmp.msg) {
      srcLabel = '无法比对'; srcNote = cmp.msg;
    } else if (driftRows.length) {
      srcTone = driftRows.some(function (r) { return r.severity === '严重'; }) ? 'danger' : 'caution';
      srcLabel = '不一致'; srcNote = driftRows.length + ' 项与来源系统不一致';
    } else if (unknownRows.length) {
      srcLabel = '待核查'; srcNote = unknownRows.length + ' 项缺少比对值';
    } else if (cmpRows.length) {
      srcTone = 'success'; srcLabel = '一致'; srcNote = '关键字段与来源系统一致';
    }
    var srcHtml = '<span class="badge badge-' + srcTone + '">' + srcLabel + '</span>' +
      '<span class="pg-enr-val">' + E(srcNote) + '</span>';

    var timTone = 'caution', timLabel = '待核查', timNote = '更新时间缺失或格式有误';
    if (tim.days !== null && tim.days !== undefined) {
      timTone = tim.stale ? 'danger' : 'success'; timLabel = tim.stale ? '更新滞后' : '更新正常';
      timNote = '最后更新 ' + (a.updatedAt || '—') + ' · ' + (tim.stale ? '距今 ' + tim.days + ' 天（阈值 ' + tim.limit + ' 天）' : '距今 ' + tim.days + ' 天');
    }
    var timeHtml = '<span class="badge badge-' + timTone + '">' + timLabel + '</span>' +
      '<span class="pg-enr-val">' + E(timNote) + '</span>';

    var alerts = '';
    if (lowState) {
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">低质量档案</span>' +
        '<span>系统检测到严重缺失或数据错误，已自动标记为「低质量」并通知「' + E(ni.target || '相关科室') + '」质控负责人改进。通知时间：' +
        E(ni.at || a.notifiedAt || '—') + '（' + (ni.notified ? '已发送通知' : '待发送通知') + '）</span></div>';
    }
    if (tim.stale) {
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">更新滞后预警</span>' +
        '<span>该档案最后更新于 ' + E(a.updatedAt || '—') + '，距今 ' + E(String(tim.days)) + ' 天，已超过 ' + E(String(tim.limit)) +
        ' 天规定更新周期。请相关科室补充最新随访、复查及诊疗信息后重新提交质控。</span></div>';
    }
    badReq.forEach(function (r) {
      var sg = r.suggestion || ('补充' + r.label);
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">必填项缺失</span>' +
        '<span>' + E(r.label) + '为必填项但尚未填写，请' + E(sg) + '。</span></div>';
    });
    badFmt.forEach(function (r) {
      alerts += '<div class="pg-enr-alert is-danger"><span class="pg-enr-alert-tag">格式错误</span>' +
        '<span>' + E(r.label) + '：' + E(r.problem || '字段格式不符合要求') + (r.suggestion ? '，' + E(r.suggestion) : '') + '。</span></div>';
    });
    if (cmp && cmp.msg) {
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">来源比对异常</span><span>' + E(cmp.msg) + '。</span></div>';
    }
    driftRows.forEach(function (r) {
      alerts += '<div class="pg-enr-alert' + (r.severity === '严重' ? ' is-danger' : '') + '"><span class="pg-enr-alert-tag">数据漂移</span>' +
        '<span>' + E(r.label) + '：档案值「' + E(r.archiveValue) + '」，来源系统「' + E(r.sourceValue) + '」，' +
        E(r.advice || '请核对并回写') + '。</span></div>';
    });

    var checks = '<div class="pg-enr-checks">' +
      '<span class="pg-enr-chk"><em>结构完整性</em>' + structHtml + '</span>' +
      '<span class="pg-enr-chk"><em>来源一致性</em>' + srcHtml + '</span>' +
      '<span class="pg-enr-chk"><em>更新时效</em>' + timeHtml + '</span>' +
      '</div>';
    var html = checks + (alerts ? '<div class="pg-enr-alerts">' + alerts + '</div>' : '');

    var sgs = a.suggestions || [];
    if (sgs.length) {
      html += '<div class="pg-aqc-sub">修改建议（' + sgs.length + '）</div>';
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
      html += '<div class="pg-aqc-sug-tbl">' + U.table(['#', '提出时间 / 提交人', '问题字段', '问题类型', '修改建议', '责任人 / 整改期限', '状态'], sgRows, {
        compact: true, widths: ['32px', '128px', '138px', '74px', 'auto', '128px', '82px'], empty: '暂无修改建议'
      }) + '</div>';
    }
    return html;
  }

  function renderHealthSection(e, p, si) {
    var a = D.archiveOf(e.patientId);
    var hasA = !!a;
    var ad = (a && a.data) || {}, ab = ad.basic || {}, ac = ad.contact || {};
    var scr = ad.screen || {};
    var ck = a && D.checkArchive ? D.checkArchive(a) : null;
    var score = ck && ck.score != null ? ck.score : (a && a.completeness != null ? a.completeness : null);
    var archTim = hasA && D.archiveTimeliness ? D.archiveTimeliness(a) : null;

    var archHtml = hasA
      ? '<div class="pg-archbar">' +
        '<span>档案编号 <b>' + cellTxt(a.id) + '</b></span>' +
        '<span>患者ID <b>' + cellTxt(a.patientId) + '</b></span>' +
        '<span>档案类型 <b>' + cellTxt(a.kind) + '</b></span>' +
        '<span>数据来源 <b>' + cellTxt(a.from) + '</b></span>' +
        '<span>数据格式 <b>JSON</b></span>' +
        '<span>最后更新 <b>' + cellTxt(a.updatedAt) + '</b>' +
          (archTim ? ' <span class="badge badge-' + (archTim.stale ? 'danger' : 'success') + '">' + (archTim.stale ? '更新滞后' : '更新正常') + '</span>' : '') +
        '</span>' +
        '<span>完整性 <b>' + (score == null ? '—' : E(String(score)) + ' 分') + '</b></span>' +
        '<span>档案状态 ' + stBadge(a.state || '待质控') + '</span>' +
        '</div>'
      : '<div class="pg-arch-empty">尚未建立标准化健康档案，当前仅展示患者主数据与筛查登记信息。</div>';

    /* 基本信息：已建档时以档案原值为准（档案缺失项才回退主数据），脱敏口径同来源系统 */
    var ageRaw = hasA ? ab.age : p.age;
    var ageTxt = (ageRaw === undefined || ageRaw === null || String(ageRaw).trim() === '') ? '—' : E(String(ageRaw).trim() + ' 岁');
    var basicKv = U.kv([
      ['姓名', cellTxt(hasA ? ab.name : p.name)],
      ['性别', cellTxt(hasA ? ab.sex : p.sex)],
      ['年龄', ageTxt],
      ['身份证号', maskIdNo(hasA ? ab.idNo : p.idNo)],
      ['联系电话', maskPhone(hasA ? ac.phone : p.phone)],
      ['居住地址', cellTxt(p.address)],
      ['工作单位', cellTxt(p.employer)],
      ['患者唯一号', cellTxt(p.uid)]
    ], 4);

    /* 患者信息：万年不变的静态资料，沿用四列键值网格；已建档时以档案原值为准 */
    var isDxLine = p.line === '确诊';
    var scrResult = firstVal(scr.result, e.assess && e.assess.result);

    /* 筛查信息：按来源系统的数据网格展示，一列对应一个业务字段，缺值以中性短横或“未知”呈现；
       单条主数据回退也只渲染为一条记录，不伪造历史 */
    var records = screenRecordsOf(e, p, ad);
    var baseTumor = p.tumor ? String(p.tumor).trim() : '';
    var tumorLabel = baseTumor ? (/癌$/.test(baseTumor) ? baseTumor : baseTumor + '癌') : '';
    var screenRows = records.map(function (item, idx) {
      var single = !item;
      var r = item || {};
      var project = firstVal(r.project, r.projectName, r.screenProject, single ? si.project : '');
      var org = firstVal(r.org, r.orgName, r.screenOrg, r.institution, single ? si.org : '');
      var disease = firstVal(r.diseaseName, r.disease, r.tumorName, r.cancerName,
        single && baseTumor ? tumorLabel : '');
      var screenDate = firstVal(r.screenDate, r.screeningDate, r.date, single ? si.screenDate : '');
      var riskRaw = firstVal(r.riskLevel, r.riskGroup, r.risk, r.screenRisk, single ? si.risk : '');
      var assessResult = firstVal(r.assessResult, r.evalResult, r.evaluationResult, r.assessConclusion, riskRaw);
      var progress = firstVal(r.progress, r.screenProgress, r.screeningStage, r.stage, r.assessStatus);
      if (!progress && single) progress = isDxLine ? '已确诊' : firstVal(p.assessStatus, si.assessStatus);

      var resultRaw = firstVal(r.result, r.screenResult, r.screeningResult, r.conclusion, single ? scrResult : '');
      var resTone = resultRaw === '阳性' ? 'danger' : (resultRaw === '待筛查' ? 'caution' : (resultRaw === '阴性' ? 'success' : 'info'));
      var resultHtml = resultRaw
        ? '<span class="badge badge-' + resTone + '">' + E(resultRaw) + '</span>'
        : '<span class="badge badge-caution">未知</span>';

      var cfFlag = r.confirmed;
      if (cfFlag === undefined || cfFlag === null) cfFlag = r.isConfirmed;
      var cfStr = cfFlag === null || cfFlag === undefined ? '' : String(cfFlag).trim();
      var confirmed = single ? isDxLine
        : (cfFlag === true || /^(是|已确诊|确诊|true|yes)$/i.test(cfStr) || r.line === '确诊');
      var confirmedNo = !confirmed && !single && (cfFlag === false || /^(否|未确诊|false|no)$/i.test(cfStr));
      var cfDate = firstVal(r.confirmDate, r.confirmedDate, r.diagDate, single && confirmed ? p.diagDate : '');
      var confirmedHtml = confirmed
        ? '<span class="badge badge-success">是</span>'
        : '<span class="badge badge-muted">' + (confirmedNo ? '否' : '未知') + '</span>';

      var visitDate = firstVal(r.visitDate, r.visitTime, r.clinicDate, r.firstVisitDate,
        single ? firstVal(p.visitDate, p.visitTime, p.clinicDate, p.firstVisitDate) : '');
      var diagnosisName = firstVal(r.diagnosisName, r.diagnosis, r.diagName,
        single && isDxLine ? (tumorLabel + (p.pathology ? '（' + p.pathology + '）' : '')) : '');

      return [
        { h: E(String(idx + 1)) },
        { h: cellTxt(project) },
        { h: cellTxt(disease) },
        { h: cellTxt(org) },
        { h: cellTxt(screenDate) },
        { h: cellTxt(assessResult || '未知') },
        { h: cellTxt(progress) },
        { h: resultHtml },
        { h: cellTxt(visitDate) },
        { h: confirmedHtml },
        { h: cellTxt(cfDate) },
        { h: cellTxt(diagnosisName) }
      ];
    });
    var screenHeaders = ['序号', '所属筛查项目', '疾病名称', '评估机构', '评估日期', '评估结果',
      '筛查进展', '筛查结果', '就诊时间', '是否确诊', '确诊日期', '诊断名称'];
    var screenTable = U.table(screenHeaders, screenRows, {
      compact: true,
      widths: ['56px', '180px', '86px', '172px', '104px', '96px', '96px', '96px', '104px', '92px', '104px', '180px'],
      minWidth: 1366,
      empty: '暂无筛查记录'
    });

    var body = archHtml + subTitle('患者信息', hasA ? '档案原值优先' : '主数据') + basicKv +
      subTitle('筛查信息', '共 ' + records.length + ' 条记录') + '<div class="pg-screen-tbl">' + screenTable + '</div>';

    /* 一级亲属确诊材料：沿用原规则（仅筛查线且存在材料时展示） */
    var relatives = e.relatives || [];
    if (e.basis === '筛查' && (e.familyHistory || relatives.length)) {
      var relRows = relatives.map(function (r, i) {
        return [{ h: String(i + 1) }, { h: E(r.relation) }, { h: E(r.tumor) }, { h: r.confirmed
          ? '<span class="badge badge-success">已确诊</span>'
          : '<span class="badge badge-danger">未确诊/待补</span>', raw: true }];
      });
      body += subTitle('一级亲属确诊材料（' + relatives.length + '）') +
        U.table(['#', '亲属关系', '确诊肿瘤', '确诊状态'], relRows, { compact: true, empty: '未提供亲属材料' });
    }

    /* 质控摘要统一放在 01 板块底部，与 02 纳管信息使用相同的摘要条与预警行 */
    if (hasA) body += archiveQcBlock(a, e, ck, score);

    var meta = '档案质量 ' + archiveQualityBadge(e);
    if (hasA) {
      meta += '<span class="pg-sec-acts">' +
        '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:aqc:json:' + E(a.id) + '">查看档案数据 JSON</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-qc="pg:aqc:recheck:' + E(a.id) + '">重新校验</button>' +
        '</span>';
    }
    return detailSection('01', '患者标准化健康档案', '筛查患者健康档案常规内容', meta, body);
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

    /* 重大缺陷：仅在需整改时展示责任人与期限，避免常驻字段干扰 */
    if (state === '需整改') {
      alerts += '<div class="pg-enr-alert"><span class="pg-enr-alert-tag">整改指派</span>' +
        '<span>存在重大缺陷，已标记为「需整改」，需限期处理</span>' +
        '<span class="pg-enr-owner">责任人 <b>' + cellTxt(e.owner) + '</b><span class="sep"></span>整改期限 <b>' + cellTxt(e.dueDate) + '</b></span></div>';
    }

    /* 纳管主记录只保留核心字段：纳管ID、患者ID、来源、依据、时间、审核医生、审核状态、审核时间 */
    var basisVal = cellTxt(e.basis);
    if (e.basis === '筛查' && (e.familyHistory || (e.relatives && e.relatives.length))) {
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
    /* 是否属于其他分组 = 该患者是否同时落在多个分组；风险等级取患者主数据风险分级，缺失时回退档案评估结果。 */
    var gs = (D.groupsOf ? D.groupsOf(e.patientId) : []) || [];
    var p = (D.patientOf ? D.patientOf(e.patientId) : null) || {};
    var riskMap = { '高': '高危', '中': '中危', '低': '低危', '高危': '高危', '中危': '中危', '低危': '低危', '高风险': '高危' };
    var riskLevel = riskMap[String(p.risk || '').trim()] || '';
    if (!riskLevel && D.archiveOf) {
      var ar = D.archiveOf(e.patientId);
      if (ar && ar.data && ar.data.risk && ar.data.risk.level) riskLevel = String(ar.data.risk.level).trim();
    }
    var riskTone = riskLevel === '高危' ? 'danger' : (riskLevel === '中危' ? 'caution' : (riskLevel === '低危' ? 'success' : 'muted'));
    var riskHtml = riskLevel ? '<span class="badge badge-' + riskTone + '">' + E(riskLevel) + '</span>' : '—';
    var groupNames = gs.map(function (g) { return g.name; }).join('、');
    var strat = [], planIds = [];
    gs.forEach(function (g) {
      if (g.strategy && strat.indexOf(g.strategy) < 0) strat.push(g.strategy);
      if (g.followupPlanId && planIds.indexOf(g.followupPlanId) < 0) planIds.push(g.followupPlanId);
    });
    var intervention = strat.length ? strat.join('；') : String(e.plan || '').trim();
    if (planIds.length) intervention = (intervention ? intervention + '（' : '') + '随访计划 ' + planIds.join('、') + (intervention ? '）' : '');
    var basisTxt = String(e.basis || '').trim()
      ? e.basis + (String(e.basisDetail || '').trim() ? '：' + String(e.basisDetail).trim() : '（依据说明未填写）')
      : '—';
    var multiGroup = gs.length > 1;
    var otherGroupNames = gs.slice(1).map(function (g) { return g.name; }).join('、');
    var tableHtml = '<div class="pg-gwrap">' + U.table(
      ['分组', '干预记录', '分组依据', '是否属于其他分组', '风险等级'],
      [[
        { h: gs.length ? E(groupNames) : '未分组' },
        { h: E(intervention || '—') },
        { h: E(basisTxt) },
        { h: gs.length ? (multiGroup
          ? '<span class="badge badge-orange">是</span> 另属：' + E(otherGroupNames)
          : '<span class="badge badge-muted">否</span>') : '—' },
        { h: riskHtml }
      ]],
      { widths: ['20%', '30%', '17%', '19%', '14%'], empty: '暂无数据' }) + '</div>';
    var meta = gs.length
      ? '<span class="badge badge-info">' + gs.length + ' 个分组</span>'
      : '<span class="badge badge-muted">未分组</span>';
    return detailSection('03', '分组与干预信息', '分组归属、干预策略与随访计划', meta, tableHtml);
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

  function gqcBlock(title, tip, meta, body) {
    return '<div class="pg-gqc-block"><div class="pg-gqc-block-hd"><span class="pg-gqc-block-t">' + E(title) + '</span>' +
      (tip ? '<span class="pg-gqc-block-tip">' + tip + '</span>' : '') +
      (meta ? '<span class="pg-gqc-block-meta">' + meta + '</span>' : '') +
      '</div>' + body + '</div>';
  }
  function groupRulesTable(g) {
    var rules = (g.condition && Array.isArray(g.condition.rules)) ? g.condition.rules : [];
    var fieldCn = { name: '姓名', sex: '性别', age: '年龄', idNo: '身份证号', tumor: '肿瘤类型', stage: '临床分期', tnm: 'TNM 分期', risk: '风险分级', pathology: '病理类型', icd10: 'ICD-10 编码', line: '患者线别' };
    var opCn = { '=': '等于（单值）', 'in': '属于（取值集合）', '>=': '大于等于', '<=': '小于等于' };
    var rows = rules.map(function (r, i) {
      var vals = Array.isArray(r.value) ? r.value.join('、') : (r.value == null || String(r.value).trim() === '' ? '（未填）' : String(r.value));
      return [{ h: String(i + 1) }, { h: '<b>' + E(fieldCn[r.field] || r.field || '未知字段') + '</b><br><span class="pg-aqc-path">' + E(r.field || '—') + '</span>', raw: true },
        { h: E(opCn[r.op] || r.op || '未知运算') }, { h: E(vals) }];
    });
    return U.table(['#', '判定字段', '运算规则', '阈值 / 要求'], rows, { compact: true, widths: ['36px', '140px', '130px', 'auto'], empty: '未配置入组条件规则，无法进行临床逻辑校验' });
  }
  function groupSuggestTable(g) {
    var sgs = g.suggestions || [];
    if (!sgs.length) return '<div class="pg-aqc-empty">暂无修改建议。发现分组逻辑错误、成员误纳入或漏纳入、干预策略不匹配时，可点击上方「提交修改建议」，选择问题维度与关联患者、填写修改内容并标注责任人及整改期限。</div>';
    var rows = sgs.map(function (s, i) {
      return [
        { h: String(i + 1) },
        { h: E(s.at || '—') + '<br><span class="pg-aqc-path">' + E(s.actor || '质控人员') + '</span>', raw: true },
        { h: '<b>' + E(s.dimensionLabel || s.dimension || '分组整体') + '</b><br><span class="pg-aqc-path">' + E(s.issueType || '—') + '</span>', raw: true },
        { h: s.memberId ? E(s.memberId + ' ' + (s.memberName || '')) : '<span class="pg-gqc-muted">不指定患者</span>', raw: true },
        { h: E(s.suggestion || '—'), raw: true },
        { h: E(s.owner || '—') + '<br><span class="pg-aqc-path">期限 ' + E(s.due || '—') + '</span>', raw: true },
        { h: '<span class="badge badge-caution">' + E(s.status || '待整改') + '</span>', raw: true }
      ];
    });
    return '<div class="pg-aqc-dt-bd">' + U.table(['#', '提出时间 / 提交人', '问题维度 / 类型', '关联患者', '修改建议', '责任人 / 整改期限', '状态'], rows, {
      compact: true, widths: ['28px', '112px', '108px', '86px', 'auto', '110px', '64px']
    }) + '</div>';
  }
  function groupLogTable(g) {
    var logs = g.logs || [];
    if (!logs.length) return '<div class="pg-aqc-empty">暂无质控操作记录。</div>';
    var rows = logs.map(function (l, i) {
      return [{ h: String(i + 1) }, { h: E(l.at || '—') }, { h: E(l.actor || '—') }, { h: E(l.action || '—') }, { h: E(l.note || '—') }];
    });
    return '<div class="pg-aqc-dt-bd">' + U.table(['#', '时间', '操作人', '操作', '说明'], rows, { compact: true, widths: ['28px', '116px', '80px', '170px', 'auto'] }) + '</div>';
  }

  function renderGroupDetailLegacy(g) {
    var check = D.checkGroup(g), issues = check.issues || [];
    var audit = D.memberAudit(g), fit = D.strategyFit(g), rows = D.memberAuditRows(g);
    var allConf = D.groupConflicts() || [];
    var conflicts = allConf.filter(function (c) { return c.a.id === g.id || c.b.id === g.id; });
    var severe = issues.filter(function (x) { return x.level === '严重'; });
    var isHigh = g.state === '高风险';
    var logicCodes = ['逻辑不合理', '逻辑缺失', '逻辑错误', '条件非法', '条件缺失'];
    var strategyCodes = ['策略缺失', '策略不匹配', '科研邀请缺失'];
    var logicIssues = issues.filter(function (x) { return logicCodes.indexOf(x.code) >= 0; });
    var strategyIssues = issues.filter(function (x) { return strategyCodes.indexOf(x.code) >= 0; });
    var memberIssues = issues.filter(function (x) { return ['误纳入', '漏纳入', '成员混乱'].indexOf(x.code) >= 0; });
    var logicSevere = logicIssues.some(function (x) { return x.level === '严重'; });
    var strategyProblem = strategyIssues.length > 0;
    var memberNames = (g.members || []).map(function (pid) { var p = D.patientOf(pid); return pid + ' ' + (p ? p.name : '（患者缺失）'); }).join('、') || '无成员';

    var hero = '<div class="pg-gqc-hero' + (isHigh ? ' is-high' : '') + '">' +
      '<div class="pg-gqc-hero-hd"><span class="pg-gqc-hero-name">' + E(g.name) + '</span>' + groupKindBadge(g.kind) + stBadge(g.state || '待质控') +
        (g.reviewStatus ? '<span class="badge badge-' + (g.reviewStatus === '待复核' ? 'danger' : 'success') + '">复核流程 · ' + E(g.reviewStatus) + '</span>' : '') +
        '<div class="pg-gqc-hero-acts">' +
          '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:gqc:json:' + E(g.id) + '">查看分组数据 JSON</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:gqc:suggest:' + E(g.id) + '">提交修改建议</button>' +
        '</div></div>' +
      '<div class="pg-gqc-hero-kv">' +
        '<div><span>分组ID</span><b>' + E(g.id) + '</b></div>' +
        '<div><span>分组定位</span><b>' + E(g.kind) + '</b></div>' +
        '<div><span>成员数量</span><b>' + (g.members || []).length + ' 人 · 符合 ' + Math.max(0, (g.members || []).length - audit.wrong.length) + ' · 误纳 ' + audit.wrong.length + '</b></div>' +
        '<div><span>关联随访计划ID</span><b>' + cellTxt(g.followupPlanId) + '</b></div>' +
        '<div><span>科研邀请ID</span><b>' + cellTxt(g.researchInviteId) + '</b></div>' +
        '<div><span>复核部门 / 复核人</span><b>' + cellTxt(g.reviewOwner) + '</b></div>' +
        '<div><span>责任人</span><b>' + cellTxt(g.owner) + '</b></div>' +
        '<div><span>整改期限</span><b>' + cellTxt(g.dueDate) + '</b></div>' +
      '</div>';

    if (isHigh) {
      var dangerCodes = [];
      severe.forEach(function (x) { if (dangerCodes.indexOf(x.code) < 0) dangerCodes.push(x.code); });
      hero += '<div class="pg-gqc-alert pg-gqc-alert-danger"><b>高风险 · 已自动触发紧急审查流程</b>' +
        '触发时间：' + cellTxt(g.reviewAt) + ' ｜ 复核状态：' + cellTxt(g.reviewStatus || '待复核') + ' ｜ 复核部门：' + cellTxt(g.reviewOwner || '质控科') + '<br>' +
        '触发原因：' + E((dangerCodes.join('、') || '严重问题') + '（' + severe.length + ' 项严重问题）') + '。' +
        '审查说明：' + cellTxt(g.reviewNote) + '<br>' +
        '处置规则：须由质控科人工复核后方可解除高风险；仅修改条件或成员后「重新质控」不会自动解除人工审查标记。</div>';
    } else if (severe.length) {
      hero += '<div class="pg-gqc-alert pg-gqc-alert-warn"><b>需关注</b>存在 ' + severe.length + ' 项严重问题，请核查后重新质控。</div>';
    } else if (g.state === '已通过') {
      hero += '<div class="pg-gqc-alert pg-gqc-alert-ok"><b>质控通过</b>未命中严重问题；' +
        (g.auditor ? '审核人：' + E(g.auditor) + ' ｜ 审核时间：' + E(g.auditAt || '—') : '已完成质控，暂无人工审核留痕') + '</div>';
    } else {
      hero += '<div class="pg-gqc-alert pg-gqc-alert-info"><b>待质控</b>系统已完成自动核查' +
        (issues.length ? '，命中 ' + issues.length + ' 项问题（详情见下方问题项清单）。' : '，暂未命中问题，可继续提交质控意见。') + '</div>';
    }
    hero += '</div>';

    var recordBody = U.kv([
      ['分组ID', cellTxt(g.id)],
      ['分组名称', cellTxt(g.name)],
      ['分组定位', groupKindBadge(g.kind)],
      ['分组条件（可读）', E(D.conditionText(g.condition) || '未设置入组条件')],
      ['成员患者列表', E(memberNames)],
      ['关联随访计划ID', cellTxt(g.followupPlanId)],
      ['科研邀请ID', cellTxt(g.researchInviteId)],
      ['干预策略', cellTxt(g.strategy)],
      ['质控状态', stBadge(g.state || '待质控')],
      ['复核状态', g.reviewStatus ? E(g.reviewStatus) + (g.reviewOwner ? '（' + E(g.reviewOwner) + '）' : '') : '—'],
      ['审查时间', cellTxt(g.reviewAt)],
      ['审核人 / 审核时间', cellTxt(g.auditor) + ' / ' + cellTxt(g.auditAt)]
    ], 3);

    var logicMeta = '<span class="badge badge-' + (logicSevere ? 'danger' : (logicIssues.length ? 'caution' : 'success')) + '">' +
      (logicSevere ? '逻辑校验未通过' : (logicIssues.length ? '条件需关注' : '条件逻辑通过')) + '</span>' +
      '<span class="badge badge-muted">逻辑关系 ' + (g.condition && g.condition.logic === 'OR' ? 'OR（任一满足）' : 'AND（全部满足）') + '</span>';
    var logicBody = '<div class="pg-gqc-cond">' + E(D.conditionText(g.condition) || '未配置入组条件') +
      '<small>结构化 JSON：' + E(JSON.stringify(g.condition || {})) + '</small></div>' +
      '<div class="pg-aqc-dt-bd">' + groupRulesTable(g) + '</div>' +
      '<div class="pg-gqc-alert ' + (logicSevere ? 'pg-gqc-alert-danger' : (logicIssues.length ? 'pg-gqc-alert-warn' : 'pg-gqc-alert-ok')) + '"><b>临床逻辑核查</b>' +
      (logicSevere
        ? '不合规：' + E(logicIssues.map(function (x) { return x.code + '—' + x.reason; }).join('；')) + '。'
        : (logicIssues.length ? E(logicIssues.map(function (x) { return x.reason; }).join('；')) + '。' : '分组条件结构与取值符合临床逻辑；高危组须包含 TNM 分期 III 期及以上或高危风险人群，常规随访组不应把晚期 / 高危患者简单纳入。')) +
      '</div>';

    var fitClass = fit.fit >= 100 ? '' : (fit.fit >= 75 ? ' is-warn' : ' is-bad');
    var strategyBody = '<div class="pg-gqc-fitwrap"><div class="pg-gqc-bar' + fitClass + '"><i style="width:' + Math.max(0, Math.min(100, Number(fit.fit) || 0)) + '%"></i></div>' +
      '<b class="' + groupPctClass(fit.fit, 100) + '" style="font-size:18px">' + E(String(fit.fit)) + '%</b><span class="pg-gqc-muted">干预策略匹配度</span></div>' +
      '<div class="pg-gqc-strategy' + (g.strategy ? '' : ' is-missing') + '"><b>干预策略：</b>' + E(g.strategy || '未配置干预策略（疑似缺失）') + '</div>' +
      U.kv([
        ['定位要求的策略要素', E(fit.need || '—')],
        ['策略要素命中', fit.named ? '<span class="badge badge-success">已命名定位要素 +50</span>' : '<span class="badge badge-danger">未命中定位要素</span>'],
        ['关联随访计划', g.followupPlanId ? '<span class="badge badge-success">已挂计划 +25</span> ' + E(g.followupPlanId) : '<span class="badge badge-caution">未挂随访计划</span>'],
        ['高危组成员风险相符', (g.kind === '高危' && fit.highRisk > 0) ? '<span class="badge badge-success">高危成员 ' + fit.highRisk + ' 人 +25</span>' : (g.kind === '高危' ? '<span class="badge badge-caution">组内无高风险成员</span>' : '<span class="badge badge-success">非高危组定位不扣分</span>')],
        ['科研邀请ID', cellTxt(g.researchInviteId)],
        ['待改进策略问题', strategyProblem ? E(strategyIssues.map(function (x) { return x.code; }).join('、')) : '<span class="badge badge-success">无</span>']
      ], 2);
    if (strategyIssues.length) strategyBody += '<div class="pg-gqc-alert pg-gqc-alert-warn"><b>策略质控提示</b>' + E(strategyIssues.map(function (x) { return x.reason + (x.suggest ? '；建议：' + x.suggest : ''); }).join('；')) + '</div>';

    var accTone = audit.accuracy >= 90 ? 'success' : (audit.accuracy >= 75 ? 'caution' : 'danger');
    var memberBadges = '<span class="badge badge-' + accTone + '">成员准确率 ' + E(String(audit.accuracy)) + '%</span>';
    var memberRows = rows.map(function (x) {
      var st = x.status === '符合条件' ? 'success' : (x.status === '误纳入' ? 'danger' : 'caution');
      return [
        { h: '<b>' + E(x.patientId) + '</b>', raw: true },
        { h: E(x.name) },
        { h: E((x.tumor || '—') + ' · ' + (x.stage || '—') + ' · 风险' + (x.risk || '—')) },
        { h: E(x.tnm || '—') },
        { h: x.inGroup ? '<span class="badge badge-info">在组</span>' : '<span class="badge badge-muted">不在组</span>', raw: true },
        { h: '<span class="badge badge-' + st + '">' + E(x.status) + '</span>', raw: true },
        { h: E(x.reason || '—'), raw: true }
      ];
    });
    var memberCounts = '<span class="badge badge-success">符合 ' + Math.max(0, (g.members || []).length - audit.wrong.length) + ' 人</span> ' +
      '<span class="badge badge-danger">误纳入 ' + audit.wrong.length + ' 人</span> ' +
      '<span class="badge badge-caution">漏纳入 ' + audit.missing.length + ' 人</span>';
    var conflictHtml = conflicts.length
      ? '<ul class="pg-gqc-list">' + conflicts.map(function (c) {
          var p = D.patientOf(c.patientId) || {}, other = c.a.id === g.id ? c.b : c.a;
          return '<li class="is-danger"><b>' + E(c.patientId + ' ' + (p.name || '（患者缺失）')) + '</b> · <span class="badge badge-danger">' + E(c.type) + '</span> ' +
            E(c.reason) + '。当前分组「' + E(g.name) + '」与「' + E(other.name + '（' + other.id + '）') + '」冲突 —— 建议核验患者唯一归属后移出重复或互斥分组，或调整分组条件。</li>';
        }).join('') + '</ul>'
      : '<div class="pg-gqc-alert pg-gqc-alert-ok"><b>未发现分组冲突</b>该分组成员未同时出现在互斥分组或同定位的另一个分组中。</div>';
    var memberBody = '<div class="pg-aqc-tags">本次核查 ' + rows.length + ' 人：' + memberCounts +
      ' ' + memberBadges + '</div>' +
      '<div class="pg-aqc-sub">成员归属核查明细（在组成员逐人比对入组条件，同时扫描全量患者识别漏纳入）</div>' +
      '<div class="pg-aqc-dt-bd">' + U.table(['患者ID', '姓名', '肿瘤类型 / 临床分期 / 风险分级', 'TNM', '是否在组', '核查结果', '判定依据'], memberRows, {
        compact: true, widths: ['72px', '72px', 'auto', '70px', '60px', '82px', '220px'], empty: '当前分组没有成员'
      }) + '</div>' +
      '<div class="pg-aqc-sub">多分组冲突与矛盾归属（' + conflicts.length + '）</div>' + conflictHtml +
      (memberIssues.length ? '<div class="pg-aqc-sub">成员归属问题</div>' + issueList(memberIssues) : '');

    var html = '<div class="pg-page">' + head('', '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:gqc:suggest:' + E(g.id) + '">提交修改建议</button>') +
      crumb([{ t: '分组质控', a: 'pg:stage:group' }, { t: g.id }]) +
      '<div class="pg-bar"><div class="acts">' +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:group">← 返回分组质控</button>' +
        '<button class="btn btn-outline btn-sm" data-qc="pg:gqc:recheck:' + E(g.id) + '">重新质控</button>' +
      '</div><div class="pg-hint">分组 ' + E(g.id + ' · ' + g.name) + ' · 修改建议会指定责任人与整改期限</div></div>' +
      hero +
      gqcBlock('一、分组与干预策略记录', '分组ID · 名称 · 条件 · 成员列表 · 随访计划ID · 科研邀请ID', groupKindBadge(g.kind) + stBadge(g.state || '待质控'), recordBody) +
      gqcBlock('二、入组条件与临床逻辑校验', '高危组应含 TNM III 期以上 / 高风险；校验逻辑、字段与阈值', logicMeta, logicBody) +
      gqcBlock('三、干预策略匹配度', '定位要素 50 + 随访计划 25 + 高危风险相符 25 = 满分 100', '<b class="' + groupPctClass(fit.fit, 100) + '">' + E(String(fit.fit)) + '%</b>', strategyBody) +
      gqcBlock('四、成员归属核查与多分组冲突', '误纳入 / 漏纳入 / 同一患者跨互斥或重复分组', memberBadges, memberBody) +
      gqcBlock('五、分组质控问题项（' + issues.length + '）', '来自当前规则实时校验', severe.length ? '<span class="badge badge-danger">严重 ' + severe.length + ' 项</span>' : '<span class="badge badge-success">无严重问题</span>', issues.length ? issueList(issues) : '<div class="pg-gqc-alert pg-gqc-alert-ok"><b>未命中分组质控问题</b>当前条件、成员归属与干预策略均符合规则。</div>') +
      gqcBlock('六、分组修改建议与责任人（' + (g.suggestions || []).length + '）', '质控人员可对分组逻辑、成员归属或干预策略提出建议', '<span class="badge badge-caution">待整改</span>', groupSuggestTable(g)) +
      gqcBlock('七、高风险审查与质控记录（' + (g.logs || []).length + '）', '自动校验、紧急审查触发与人工修改建议操作留痕', '', groupLogTable(g)) +
      '</div>';
    return html;
  }

  /* ---------- 分组质控 2.0：详情内容构建 ---------- */
  function gxNotice(tone, title, desc, meta) {
    var icons = { danger: '!', warning: '!', success: '✓', info: 'i' };
    return '<div class="pg-gx-notice is-' + tone + '"><span class="pg-gx-notice-ico">' + (icons[tone] || 'i') + '</span>' +
      '<div class="pg-gx-notice-bd"><div class="pg-gx-notice-title">' + E(title) + '</div>' +
      (desc ? '<div class="pg-gx-notice-desc">' + desc + '</div>' : '') +
      (meta ? '<div class="pg-gx-notice-meta">' + meta + '</div>' : '') + '</div></div>';
  }
  function gxRuleChips(g) {
    var rules = (g.condition && Array.isArray(g.condition.rules)) ? g.condition.rules : [];
    var fieldCn = { name: '姓名', sex: '性别', age: '年龄', idNo: '身份证号', tumor: '肿瘤类型', stage: '临床分期', tnm: 'TNM 分期', risk: '风险分级', pathology: '病理类型', icd10: 'ICD-10 编码', line: '患者线别' };
    var opCn = { '=': '=', 'in': '属于', '>=': '≥', '<=': '≤' };
    if (!rules.length) return '<span class="pg-gx-rulechip">未配置入组条件</span>';
    return rules.map(function (r) {
      if (!r) return '<span class="pg-gx-rulechip">空条件项</span>';
      var vals = Array.isArray(r.value) ? '[' + r.value.join('、') + ']' : (r.value == null || String(r.value).trim() === '' ? '（未填）' : String(r.value));
      return '<span class="pg-gx-rulechip">' + E((fieldCn[r.field] || r.field || '未知字段') + ' ' + (opCn[r.op] || r.op || '未知运算') + ' ' + vals) + '</span>';
    }).join('') + '<span class="pg-gx-rulechip">逻辑关系 ' + E(g.condition && g.condition.logic === 'OR' ? 'OR（任一满足）' : 'AND（全部满足）') + '</span>';
  }
  function gxConflictCards(g, conflicts) {
    if (!conflicts.length) return '<div class="pg-gx-okbox"><span class="pg-gx-okbox-ico">✓</span><div><b>未发现分组冲突</b>　当前分组的成员未同时出现在互斥分组或同定位的另一个分组中。</div></div>';
    return conflicts.map(function (c) {
      var p = D.patientOf(c.patientId) || {}, other = c.a.id === g.id ? c.b : c.a;
      return '<div class="pg-gx-conflict"><div class="pg-gx-conflict-hd">' +
        '<span class="pg-gx-conflict-name">' + E(p.name || '（患者缺失）') + '<small>' + E(c.patientId) + '</small></span>' + gxPill(c.type || '分组冲突', 'danger') + '</div>' +
        '<div class="pg-gx-conflict-text">' + E(c.reason || '') + '。当前分组「' + E(g.name) + '」与「' + E(other.name + '（' + other.id + '）') + '」存在冲突。</div>' +
        '<div class="pg-gx-conflict-tip">处理建议：核验患者的唯一归属，移出重复或互斥的分组，或调整对应分组策略。</div></div>';
    }).join('');
  }
  function gxFactor(label, desc, score, ok) {
    return '<div class="pg-gx-factor"><div><div class="pg-gx-factor-l">' + E(label) + '</div><div class="pg-gx-factor-d">' + E(desc) + '</div></div>' +
      '<div class="pg-gx-factor-s ' + (ok ? 'is-ok' : 'is-warn') + '">' + E(score) + '</div></div>';
  }
  function gxStrategyBody(g, fit) {
    var fitCls = fit.fit >= 100 ? '' : (fit.fit >= 75 ? ' is-warn' : ' is-bad');
    var namedScore = fit.named ? '+50 已匹配' : '+0 未匹配';
    var planScore = g.followupPlanId ? '+25 已关联' : '+0 未关联';
    var riskOk = g.kind !== '高危' || fit.highRisk > 0;
    var riskScore = g.kind !== '高危' ? '+25 不扣分' : (riskOk ? '+25 成员风险相符' : '+0 无高风险成员');
    return '<div class="pg-gx-strategy-text' + (g.strategy ? '' : ' is-missing') + '">' + E(g.strategy || '未配置干预策略（疑似缺失）') + '</div>' +
      '<div class="pg-gx-scorebig"><b>' + E(String(fit.fit)) + '%</b><span>干预策略匹配度</span></div>' +
      '<div class="pg-gx-bigbar' + fitCls + '"><i style="width:' + Math.max(0, Math.min(100, Number(fit.fit) || 0)) + '%"></i></div>' +
      gxFactor('定位要素匹配', '「' + g.kind + '」定位应体现「' + fit.need + '」；当前策略：' + (g.strategy || '未填写'), namedScore, fit.named) +
      gxFactor('关联随访计划', g.followupPlanId ? '已关联随访计划 ' + g.followupPlanId : '尚未关联随访计划ID', planScore, !!g.followupPlanId) +
      gxFactor('成员风险相符', g.kind === '高危' ? '组内高风险成员 ' + fit.highRisk + ' 人' : '非高危定位，本项不扣分', riskScore, riskOk);
  }
  function gxMemberTable(rows) {
    var tableRows = rows.map(function (x) {
      var stTone = x.status === '符合条件' ? 'success' : (x.status === '误纳入' ? 'danger' : 'warning');
      return [
        { h: '<div class="pg-gx-membername">' + E(x.name) + '</div><div class="pg-gx-memberid">' + E(x.patientId) + '</div>', raw: true },
        { h: '<div class="pg-gx-clinical">' + E(x.tumor || '—') + ' · ' + E(x.stage || '—') + '<small>风险分级 ' + E(x.risk || '—') + '</small></div>', raw: true },
        { h: E(x.tnm || '—') },
        { h: x.inGroup ? gxPill('在组', 'info') : gxPill('不在组', 'neutral'), raw: true },
        { h: gxPill(x.status || '—', stTone), raw: true },
        { h: '<div class="pg-gx-reason">' + E(x.reason || '—') + '</div>', raw: true }
      ];
    });
    return U.table(['患者', '肿瘤类型 / 临床分期', 'TNM', '是否在组', '核查结果', '判定依据'], tableRows, {
      compact: true, widths: ['118px', '164px', '88px', '78px', '92px', 'auto'], empty: '暂无成员核查记录'
    });
  }
  function gxSuggestionCards(g) {
    var sgs = g.suggestions || [];
    if (!sgs.length) {
      return '<div class="pg-gx-muted-empty">暂无修改建议。发现分组逻辑、成员归属或干预策略问题时，可提交建议并指定责任人与整改期限。<br>' +
        '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:gqc:suggest:' + E(g.id) + '">＋ 提交修改建议</button></div>';
    }
    return sgs.map(function (s) {
      var tone = s.status === '已整改' || s.status === '已完成' ? 'success' : 'warning';
      return '<div class="pg-gx-sug"><div class="pg-gx-sug-hd"><div class="pg-gx-sug-title">' + gxPill(s.dimensionLabel || '分组整体', 'info') +
        '<span>' + E(s.issueType || '—') + '</span>' + (s.memberId ? '<span class="pg-gx-sug-time">关联患者：' + E(s.memberId + ' ' + (s.memberName || '')) + '</span>' : '') + '</div>' +
        '<span class="pg-gx-sug-time">' + E(s.at || '—') + '</span></div>' +
        '<div class="pg-gx-sug-body">' + E(s.suggestion || '—') + '</div>' +
        '<div class="pg-gx-sug-meta"><span>责任人 <b>' + E(s.owner || '—') + '</b></span><span>整改期限 <b>' + E(s.due || '—') + '</b></span><span>提交人 <b>' + E(s.actor || '—') + '</b></span>' + gxPill(s.status || '待整改', tone) + '</div></div>';
    }).join('');
  }
  function gxLogTimeline(g) {
    var logs = g.logs || [];
    if (!logs.length) return '<div class="pg-gx-muted-empty">暂无质控操作记录。</div>';
    return '<div class="pg-gx-timeline">' + logs.map(function (l) {
      return '<div class="pg-gx-log"><div class="pg-gx-log-hd"><span class="pg-gx-log-action">' + E(l.action || '—') + '</span><span class="pg-gx-log-time">' + E(l.at || '—') + '</span></div>' +
        (String(l.note || '').trim() ? '<div class="pg-gx-log-note">' + E(l.note) + '</div>' : '') +
        '<div class="pg-gx-log-actor">操作人：' + E(l.actor || '—') + '</div></div>';
    }).join('') + '</div>';
  }

  function renderGroupDetail(g) {
    var check = D.checkGroup(g), issues = check.issues || [];
    var audit = D.memberAudit(g), fit = D.strategyFit(g), rows = D.memberAuditRows(g);
    var conflicts = (D.groupConflicts() || []).filter(function (c) { return c.a.id === g.id || c.b.id === g.id; });
    var cnt = gxCountIssues(issues), isHigh = g.state === '高风险';
    var severe = issues.filter(function (x) { return x.level === '严重'; });
    var logicCodes = ['逻辑不合理', '逻辑缺失', '逻辑错误', '条件非法', '条件缺失'];
    var logicIssues = issues.filter(function (x) { return logicCodes.indexOf(x.code) >= 0; });
    var logicSevere = logicIssues.some(function (x) { return x.level === '严重'; });
    var sgs = g.suggestions || [], logs = g.logs || [];
    var members = g.members || [], memberNames = members.map(function (pid) {
      var p = D.patientOf(pid);
      return pid + ' ' + (p ? p.name : '（患者缺失）');
    }).join('、') || '暂无成员';
    var orderedIssues = issues.slice().sort(function (a, b) { return (a.level === '严重' ? 0 : 1) - (b.level === '严重' ? 0 : 1); });

    var notice = '';
    if (isHigh) {
      var codes = [];
      severe.forEach(function (x) { if (codes.indexOf(x.code) < 0) codes.push(x.code); });
      var reason = codes.join('、') || '严重问题';
      notice = gxNotice('danger', '高风险 · 已触发紧急审查',
        '触发原因：' + E(reason) + (severe.length ? '（' + severe.length + ' 项严重问题）' : '') + '。' +
        (g.reviewNote ? '审查说明：' + cellTxt(g.reviewNote) + '。' : ''),
        '复核部门：' + cellTxt(g.reviewOwner || '质控科') + '　·　复核状态：' + cellTxt(g.reviewStatus || '待复核') + '　·　触发时间：' + cellTxt(g.reviewAt) +
        '<br>处置规则：须由质控科人工复核后方可解除高风险；修改条件或成员后「重新质控」不会自动解除人工审查标记。');
    } else if (g.state === '已通过') {
      notice = gxNotice('success', '质控通过',
        '未命中严重问题' + (cnt.warn ? '，仍有 ' + cnt.warn + ' 项警告建议持续关注。' : '，条件逻辑、成员归属与干预策略均符合当前规则。'),
        g.auditor ? '审核人：' + E(g.auditor) + '　·　审核时间：' + cellTxt(g.auditAt) : '已完成质控，暂无人工审核留痕');
    } else if (cnt.total) {
      notice = gxNotice('warning', '发现 ' + cnt.total + ' 项问题待处理',
        '其中严重 ' + cnt.severe + ' 项、警告 ' + cnt.warn + ' 项。请查看问题项并提交修改建议，处理后可重新质控。', '');
    } else {
      notice = gxNotice('info', '待质控', '系统已完成自动核查，暂未命中问题，可继续提交修改建议或重新质控。', '');
    }

    var caseHtml = '<section class="pg-gx-case"><div class="pg-gx-case-top"><div class="pg-gx-case-main">' +
      '<div class="pg-gx-case-id"><h1 class="pg-gx-case-name">' + E(g.name) + '</h1>' + gxKindPill(g.kind) + gxStatePill(g.state || '待质控') +
      (isHigh && g.reviewStatus ? gxPill('复核流程 · ' + g.reviewStatus, g.reviewStatus === '待复核' ? 'warning' : 'success') : '') + '</div>' +
      '<div class="pg-gx-case-meta"><span>分组ID<b>' + E(g.id) + '</b></span><span>关联随访计划ID<b>' + cellTxt(g.followupPlanId) + '</b></span>' +
      '<span>科研邀请ID<b>' + cellTxt(g.researchInviteId) + '</b></span><span>责任人<b>' + cellTxt(g.owner) + '</b></span><span>整改期限<b>' + cellTxt(g.dueDate) + '</b></span></div></div>' +
      '<div class="pg-gx-case-side">' +
        '<div class="pg-gx-side-stat"><span>成员人数</span><b>' + members.length + '<small> 人</small></b></div>' +
        '<div class="pg-gx-side-stat"><span>成员准确率</span><b>' + E(String(audit.accuracy)) + '<small>%</small></b></div>' +
        '<div class="pg-gx-side-stat"><span>策略匹配度</span><b>' + E(String(fit.fit)) + '<small>%</small></b></div>' +
      '</div></div>' + notice + '</section>';

    var acts = '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:stage:group">← 返回分组列表</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:gqc:json:' + E(g.id) + '">查看数据 JSON</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-qc="pg:gqc:recheck:' + E(g.id) + '">重新质控</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:gqc:suggest:' + E(g.id) + '">提交修改建议</button>';

    var tabs = [
      { k: 'overview', l: '质控概览', n: 0 },
      { k: 'members', l: '成员核查', n: rows.length },
      { k: 'records', l: '建议与记录', n: sgs.length + logs.length }
    ];
    var activeTab = ST.groupTab || 'overview';
    if (!tabs.some(function (t) { return t.k === activeTab; })) activeTab = 'overview';
    var tabsHtml = '<div class="pg-gx-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" role="tab" aria-selected="' + (t.k === activeTab ? 'true' : 'false') + '" class="pg-gx-tab' + (t.k === activeTab ? ' is-active' : '') + '" data-qc="pg:gqctab:' + t.k + '">' +
        E(t.l) + (t.n ? '<span class="pg-gx-tab-n">' + t.n + '</span>' : '') + '</button>';
    }).join('') + '</div>';

    var logicLabel = logicSevere ? '逻辑校验未通过' : (logicIssues.length ? '逻辑需关注' : '条件逻辑通过');
    var logicTone = logicSevere ? 'danger' : (logicIssues.length ? 'warning' : 'success');
    var conditionBody = '<div class="pg-gx-condition"><div class="pg-gx-condition-l">入组条件（可读）</div><div class="pg-gx-condition-v">' + E(D.conditionText(g.condition) || '未配置入组条件') + '</div></div>' +
      '<div class="pg-gx-subhd"><span class="pg-gx-subtitle">条件规则</span><span class="pg-gx-subnote">字段、运算与阈值</span></div>' +
      '<div class="pg-gx-rulechips">' + gxRuleChips(g) + '</div>' +
      '<div class="pg-gx-subhd"><span class="pg-gx-subtitle">成员患者列表</span><span class="pg-gx-subnote">' + members.length + ' 人</span></div>' +
      '<div class="pg-gx-softbox">' + E(memberNames) + '</div>' +
      '<details class="pg-gx-raw"><summary>查看结构化条件 JSON</summary><pre>' + E(JSON.stringify(g.condition || {}, null, 2)) + '</pre></details>';

    var overviewHtml = '<div class="pg-gx-grid">' +
      gxPanel('发现的问题', cnt.total ? '共 ' + cnt.total + ' 项：严重 ' + cnt.severe + ' 项、警告 ' + cnt.warn + ' 项。按严重程度排列。' : '当前未发现问题项', gxIssueCards(orderedIssues), cnt.severe ? gxPill('严重 ' + cnt.severe + ' 项', 'danger') : (cnt.warn ? gxPill('警告 ' + cnt.warn + ' 项', 'warning') : gxPill('全部通过', 'success'))) +
      gxPanel('干预策略', '策略内容与匹配度评分构成', gxStrategyBody(g, fit)) +
      '</div>' +
      gxPanel('入组条件与判定依据', '核对分组条件是否符合临床逻辑，并查看成员患者列表', conditionBody, gxPill(logicLabel, logicTone)) +
      (conflicts.length ? gxPanel('多分组冲突', '同一患者同时属于互斥或重复的分组，需要确认唯一归属', gxConflictCards(g, conflicts), gxPill(conflicts.length + ' 项', 'danger')) : '');

    var stripItem = function (label, valueHtml, cls) {
      return '<div class="pg-gx-strip-item"><div class="pg-gx-strip-l">' + E(label) + '</div><div class="pg-gx-strip-v' + (cls ? ' ' + cls : '') + '">' + valueHtml + '</div></div>';
    };
    var accCls = audit.accuracy >= 90 ? 'is-good' : (audit.accuracy >= 75 ? 'is-warn' : 'is-bad');
    var statStrip = '<div class="pg-gx-statstrip">' +
      stripItem('核查患者', rows.length + '<small>人</small>', '') +
      stripItem('成员准确率', E(String(audit.accuracy)) + '<small>%</small>', accCls) +
      stripItem('误纳入', audit.wrong.length + '<small>人</small>', audit.wrong.length ? 'is-bad' : 'is-good') +
      stripItem('漏纳入', audit.missing.length + '<small>人</small>', audit.missing.length ? 'is-warn' : 'is-good') + '</div>';
    var membersHtml = gxPanel('成员逐人核查', '在组成员逐人比对本组入组条件；同时扫描全量患者，识别符合条件但未入组的人员。', statStrip + gxMemberTable(rows)) +
      gxPanel('多分组冲突', '逐条列出当前分组涉及的互斥分组或重复纳组情况', gxConflictCards(g, conflicts), conflicts.length ? gxPill(conflicts.length + ' 项', 'danger') : '');

    var recordsHtml = gxPanel('修改建议', '质控人员对分组逻辑、成员归属或干预策略提出的修改意见', gxSuggestionCards(g), gxPill(sgs.length + ' 条', sgs.length ? 'info' : 'neutral')) +
      gxPanel('质控与审查记录', '自动质控、紧急审查触发、修改建议等操作留痕', gxLogTimeline(g), gxPill(logs.length + ' 条', 'neutral'));

    var activeHtml = activeTab === 'members' ? membersHtml : (activeTab === 'records' ? recordsHtml : overviewHtml);
    return '<div class="pg-page pg-gx">' + head('查看分组质控结果、问题项与修改建议', acts, true) +
      crumb([{ t: '分组质控', a: 'pg:stage:group' }, { t: g.id }]) + caseHtml + tabsHtml + activeHtml + '</div>';
  }

  /* 待纳管患者（应纳未纳）：补建纳管的人工入口 */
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
    if (id.indexOf(STAGE) === 0) return renderEnroll();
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
    if (kind === 'group') return renderEnroll();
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

  function exportModal() {
    modal('导出质控结果', '<div class="pg-export-grid">' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:export">纳管质控报表（通过率 / 问题类型分布 / 超时率）</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:archive:export">健康档案质控结果报表（完整性评分 / 更新频率 / 问题分类统计）</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:grp:export">分组质控结果报表（分组合规率 / 成员准确率 / 干预策略匹配度）</button>' +
      '</div>', '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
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

  /* 分组数据（JSON）：分组ID / 名称 / 条件 / 成员 / 计划ID / 科研邀请ID / 策略 / 高风险管理信息 */
  function groupJsonModal(id) {
    var pay = D.groupPayload ? D.groupPayload(id) : null;
    if (!pay) { U.toast('分组不存在'); return; }
    var body = '<div class="pg-aqc-kv">' +
      '<span>分组ID：<b>' + E(pay.groupId) + '</b></span>' +
      '<span>分组名称：<b>' + E(pay.name) + '</b></span>' +
      '<span>分组定位：<b>' + E(pay.kind) + '</b></span>' +
      '<span>质控状态：<b>' + E(pay.state || '—') + '</b></span>' +
      '<span>复核状态：<b>' + E(pay.reviewStatus || '—') + '</b></span>' +
      '<span>成员数量：<b>' + (pay.members || []).length + ' 人</b></span>' +
      '</div><div class="hintx" style="font-size:12px;color:#667085;margin:0 0 4px">以下为分组原始记录（JSON）：包含分组ID、分组名称、分组条件、成员患者列表、关联随访计划ID、科研邀请ID、干预策略及高风险审查字段，可用于后续质控分析。</div>' +
      '<pre class="pg-aqc-json" id="pgf-gqc-json">' + E(JSON.stringify(pay, null, 2)) + '</pre>';
    var mask = U.modal('分组与干预策略记录（JSON）', body,
      '<button type="button" class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
    if (mask && mask.classList) mask.classList.add('pg-opinion-mask');
  }

  var GROUP_SUGGEST_TYPE_MAP = {
    condition: ['逻辑错误', '条件缺失', '取值异常', '其他'],
    members: ['成员误纳入', '成员漏纳入', '分组冲突', '其他'],
    strategy: ['策略不匹配', '策略缺失', '科研邀请缺失', '其他'],
    general: ['其他']
  };
  function syncGroupSuggestFields() {
    var dim = val('pgf-gs-dim') || 'condition';
    var types = GROUP_SUGGEST_TYPE_MAP[dim] || ['其他'];
    var typeEl = document.getElementById('pgf-gs-type');
    if (typeEl) {
      var cur = typeEl.value;
      typeEl.innerHTML = types.map(function (t) { return '<option value="' + E(t) + '">' + E(t) + '</option>'; }).join('');
      typeEl.value = types.indexOf(cur) >= 0 ? cur : types[0];
    }
    var hint = document.getElementById('pgf-gs-hint');
    if (hint) {
      var desc = {
        condition: '对分组逻辑 / 入组条件提出修改，例如“高危组条件应包含 TNM III 期及以上；当前阈值与临床逻辑不符”。',
        members: '对成员归属提出修改，须在「关联患者」选择对象，例如“该患者不符合高危组条件，应移出并转入常规随访组”。',
        strategy: '对干预策略或科研邀请提出修改，例如“肺癌免疫治疗科研队列缺少科研邀请ID，请补录并关联受试者”。',
        general: '针对分组整体管理流程提出修改建议。'
      };
      hint.textContent = desc[dim] || '';
    }
  }
  /* 提交分组修改建议：问题维度 + 类型 + 关联患者 + 建议 + 责任人/整改期限 */
  function groupSuggestionModal(id) {
    var g = D.findGroup(id);
    if (!g) { U.toast('分组不存在'); return; }
    var check = D.checkGroup(g), issues = check.issues || [];
    var codes = issues.map(function (x) { return x.code; });
    var audit = D.memberAudit(g), rows = D.memberAuditRows(g);
    var conflicts = (D.groupConflicts() || []).filter(function (c) { return c.a.id === g.id || c.b.id === g.id; });
    var logicIssues = issues.filter(function (x) { return ['逻辑不合理', '逻辑缺失', '逻辑错误', '条件非法', '条件缺失'].indexOf(x.code) >= 0; });
    var strategyIssues = issues.filter(function (x) { return ['策略缺失', '策略不匹配', '科研邀请缺失'].indexOf(x.code) >= 0; });
    var defDim = 'general', defType = '其他';
    if (logicIssues.length) {
      defDim = 'condition';
      defType = logicIssues.some(function (x) { return x.level === '严重'; }) ? '逻辑错误' : (codes.indexOf('条件缺失') >= 0 ? '条件缺失' : '取值异常');
    } else if (audit.wrong.length || audit.missing.length || conflicts.length) {
      defDim = 'members';
      defType = audit.wrong.length ? '成员误纳入' : (audit.missing.length ? '成员漏纳入' : '分组冲突');
    } else if (strategyIssues.length) {
      defDim = 'strategy';
      defType = strategyIssues.some(function (x) { return x.code === '策略缺失'; }) ? '策略缺失' : (strategyIssues.some(function (x) { return x.code === '科研邀请缺失'; }) ? '科研邀请缺失' : '策略不匹配');
    }
    var dims = [
      { v: 'condition', l: '分组逻辑（入组条件）' }, { v: 'members', l: '成员归属（误纳 / 漏纳 / 冲突）' },
      { v: 'strategy', l: '干预策略' }, { v: 'general', l: '分组整体管理' }
    ];
    var typeEl = sel('pgf-gs-type', (GROUP_SUGGEST_TYPE_MAP[defDim] || ['其他']).map(function (x) { return { v: x, l: x }; }), defType);
    var defMember = '';
    if (defDim === 'members') {
      var badRow = rows.filter(function (x) { return x.status === '误纳入'; })[0] || rows.filter(function (x) { return x.status === '漏纳入'; })[0];
      if (badRow) defMember = badRow.patientId;
    }
    var memOpts = [{ v: '', l: '不指定患者（条件 / 策略 / 分组整体建议）' }].concat(rows.map(function (x) {
      return { v: x.patientId, l: x.patientId + ' ' + x.name + ' · ' + x.status + '（' + (x.tumor || '—') + ' / ' + (x.stage || '—') + ' / 风险' + (x.risk || '—') + '）' };
    }));
    var actors = (D.ACTORS && D.ACTORS.length) ? D.ACTORS : ['王丽'];
    var owner = actors[0], actor = actors.indexOf('王丽') >= 0 ? '王丽' : actors[0];
    var riskNote = g.state === '高风险'
      ? '<span class="badge badge-danger">高风险</span> 当前已触发紧急审查（' + E(g.reviewStatus || '待复核') + '）；提出修改建议或修改条件不会自动解除高风险，须质控科人工复核。'
      : '当前状态：' + stBadge(g.state || '待质控') + '；修改建议将同步更新分组责任人与整改期限。';
    var body = '<div class="pg-form pg-opinion-form">' +
      '<div class="pg-aqc-kv">' +
        '<span>分组ID：<b>' + E(g.id) + '</b></span>' +
        '<span>分组名称：<b>' + E(g.name) + '</b></span>' +
        '<span>分组定位：<b>' + E(g.kind) + '</b></span>' +
        '<span>成员准确率：<b>' + E(String(audit.accuracy)) + '%</b>（误纳 ' + audit.wrong.length + ' / 漏纳 ' + audit.missing.length + '）</span>' +
      '</div>' +
      '<div class="pg-aqc-alert pg-aqc-alert-' + (g.state === '高风险' ? 'danger' : 'info') + '" style="margin:0 0 10px;font-size:12px">' + riskNote + '</div>' +
      formRow('问题维度（必填）', sel('pgf-gs-dim', dims, defDim), '对不同维度提出的建议会随修改意见写入分组质控记录。') +
      formRow('问题类型（必填）', typeEl, '请选择与修改内容对应的类型。') +
      formRow('关联患者', sel('pgf-gs-member', memOpts, defMember), '成员归属建议（成员误纳入 / 成员漏纳入 / 分组冲突）必须选择关联患者；其他维度可不指定。') +
      formRow('修改建议（必填）', '<textarea id="pgf-gs-text" maxlength="500" placeholder="例如：该患者不符合高危组条件（应为 TNM III 期及以上），建议移出高危组并转入常规随访组；同时补充入组条件阈值。"></textarea>', '将写入分组修改建议清单，同步更新分组责任人与整改期限。') +
      '<div class="row3">' +
        '<div class="fi"><label>责任人（必填）</label>' + sel('pgf-gs-owner', actors, owner) + '</div>' +
        '<div class="fi"><label>整改期限（必填）</label><input type="date" id="pgf-gs-due" value="' + E(D.addDays(D.today(), 7)) + '"></div>' +
        '<div class="fi"><label>提交人</label>' + sel('pgf-gs-actor', actors, actor) + '</div>' +
      '</div>' +
      '<div class="hintx" id="pgf-gs-hint"></div>' +
      '</div>';
    var footer = '<button type="button" class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="pg:gqc:suggest:submit:' + E(g.id) + '">提交修改建议</button>';
    var mask = U.modal('对分组逻辑或成员归属提出修改建议', body, footer);
    if (mask && mask.classList) mask.classList.add('pg-opinion-mask');
    syncGroupSuggestFields();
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

    /* 只保留纳管质控清单；旧的分组质控等 stage 标识统一回落纳管质控 */
    if (has('pg:stage:')) { goEntry(); return; }

    if (a === 'pg:fp') { fpListModal(); return; }
    if (a === 'pg:export') { exportModal(); return; }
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

    var mp = /^pge:page:(\d+)$/.exec(a), mpg = /^pgg:page:(\d+)$/.exec(a);
    if (mp || mpg) {
      var pgKey = mp ? 'enroll' : 'group';
      ST.page[pgKey] = parseInt((mp || mpg)[1], 10);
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

    /* ---- 记录详情：仅纳管记录与患者详情，分组详情页已删除 ---- */
    if (has('pg:detail:')) {
      var r2 = a.slice(10), i2 = r2.indexOf(':');
      var kind2 = i2 < 0 ? r2 : r2.slice(0, i2), id2 = i2 < 0 ? '' : r2.slice(i2 + 1);
      if (kind2 === 'group') return;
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
      /* 分组质控页已下线：意见提交只受理纳管记录 */
      if (kind3 !== 'enroll') return;
      var verdict3 = val('pgf-op-verdict'), assignee3 = val('pgf-op-assignee'), due3 = val('pgf-op-due');
      var risk3 = val('pgf-op-risk') || '一般';
      var actor3 = val('pgf-op-actor') || '王丽';
      var text3 = val('pgf-op-text');
      if (opinionMeta().risks.indexOf(risk3) < 0) { U.toast('请选择风险等级（严重 / 警告 / 一般）'); return; }
      if (kind3 === 'enroll' && verdict3 === '需整改' && !assignee3) { U.toast('请选择责任人'); return; }
      if (kind3 === 'enroll' && verdict3 === '需整改' && !due3) { U.toast('请选择整改期限'); return; }
      /* 合并入口：结论为「需整改」且患者已建档时，同一张表单的质控意见同步生成健康档案修改建议 */
      var er3 = D.findEnroll(id3);
      var rectArchive3 = (verdict3 === '需整改' && er3 && D.archiveOf) ? D.archiveOf(er3.patientId) : null;
      var aField3 = val('pgf-op-afield'), aType3 = val('pgf-op-atype');
      if (rectArchive3) {
        if (!aField3) { U.toast('请选择档案问题字段'); return; }
        if (!aType3) { U.toast('请选择档案问题类型'); return; }
        if (!(D.SUGGEST_TYPES || []).length || D.SUGGEST_TYPES.indexOf(aType3) < 0) { U.toast('请选择有效的档案问题类型'); return; }
      }
      var res = D.submitOpinion(kind3, id3, { text: text3, verdict: verdict3, assignee: assignee3, due: due3, actor: actor3, risk: risk3 });
      if (!res.ok) { U.toast(res.msg); return; }
      var sr3 = null;
      if (rectArchive3) {
        sr3 = D.submitArchiveSuggestion(rectArchive3.id, { field: aField3, issueType: aType3, suggestion: text3, owner: assignee3, due: due3, actor: actor3 });
        if (!sr3.ok) { U.toast('质控意见已提交，但档案修改建议未写入：' + sr3.msg); refresh(); return; }
      }
      U.closeModal();
      closeDrawer();
      var ok3 = kind3 === 'enroll' && verdict3 === '需整改'
        ? '质控意见已提交（风险等级 ' + risk3 + '），已标记需整改并指派 ' + res.rec.owner + '（期限 ' + res.rec.dueDate + '）'
        : res.msg + '（风险等级 ' + risk3 + '）';
      if (sr3 && sr3.ok) ok3 += '；已同步生成档案修改建议（' + sr3.suggestion.fieldLabel + '，责任人 ' + sr3.suggestion.owner + '）';
      U.toast(ok3);
      refresh(); return;
    }

    /* ---- 健康档案质控：JSON 查看 / 重新校验 / 导出全部质控结果（修改建议并入右上「质控」） ---- */
    if (a === 'pg:aqc:export' || a === 'pg:archive:export') {
      U.closeModal();
      var sa = D.exportArchiveReport();
      U.toast('健康档案质控结果报表已导出（' + sa.total + ' 份档案，质控通过 ' + sa.pass + ' 份，低质量 ' + sa.low + ' 份，更新滞后 ' + sa.stale + ' 份，平均完整性 ' + sa.avgScore + ' 分）');
      return;
    }
    if (has('pg:aqc:json:')) {
      archiveJsonModal(arg('pg:aqc:json:')); return;
    }
    if (has('pg:aqc:recheck:')) {
      var rcId = arg('pg:aqc:recheck:');
      var rst = D.runArchiveChecks();
      var rca = D.findArchive(rcId) || {};
      U.toast('健康档案复检完成：共 ' + rst.total + ' 份，需关注 ' + rst.low + ' 份，更新滞后 ' + rst.stale + ' 份；本次自动标记低质量 ' + (rst.autoLow || 0) + ' 份' +
        (rca.state === '低质量' ? '。当前档案为低质量，' + (rca.notifiedAt ? '已通知「' + D.archiveNotifyUnit(rca) + '」质控负责人' : '待通知相关科室') : ''));
      refresh(); return;
    }

    /* ---- 分组质控页面与详情已删除，相关操作入口不再受理 ---- */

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
       低质量档案改由纳管清单「档案质量」列 / 筛选下拉与处理抽屉顶部只读展示 */
    if (a === 'pg:enroll:export') {
      U.closeModal();
      var se = D.exportEnrollReport();
      U.toast('纳管质控结果报表已导出（' + se.total + ' 条，通过率 ' + se.passRate + '%）'); return;
    }
    if (a === 'pg:grp:export') {
      U.closeModal();
      var sg2 = D.exportGroupReport();
      U.toast('分组质控结果报表已导出（' + sg2.total + ' 个分组，分组合规率 ' + sg2.passRate + '%，成员准确率 ' + sg2.avgAccuracy + '%，干预策略匹配度 ' + sg2.avgFit + '%）'); return;
    }
    /* ---- 分组环节动作：分组质控页已下线，相关入口一并移除（仅保留导出弹窗内的分组质控结果报表） ---- */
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
        /* 仅保留纳管质控清单；分组质控及其他旧 stage 路由统一回落 */
        route = STAGE + 'enroll';
        ST.view = 'stage'; ST.stage = 'enroll'; ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + route); } catch (e4) {}
      } else if (id.indexOf(CASE) === 0) {
      var rest = id.slice(CASE.length), i = rest.indexOf('|');
      var kd = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
      if (kd === 'archive' || kd === 'group') {
        /* 健康档案质控清单、分组质控清单与详情页均已删除，旧书签回落纳管质控 */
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
    pageIds: [ENTRY],
    detailKinds: ['enroll'],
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
