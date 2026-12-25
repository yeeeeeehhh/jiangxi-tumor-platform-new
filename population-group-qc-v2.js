/* ============================================================================
 * population-group-qc-v2.js — 人群纳管与分组质控 V2 · 页面与交互层
 *
 * 路由（hash 即 id，页面内自行 pushState/replaceState）：
 *   pgv2-todo?obj=&problem=&status=&range=&from=stats          质控待办（侧边栏入口）
 *   pgv2-detail|patient|<pid>?issue=&from=&anchor=             患者详情视角（纳管 · 健康档案 · 所属分组）
 *   pgv2-detail|group|<gid>?tab=&issue=&hl=&from=              分组详情视角（条件问题 / 成员问题 / 矛盾成员 / 全部成员）
 *   pgv2-stats?tab=&range=&problem=                            统计与导出
 *
 * 依赖：population-group-qc-v2-data.js（window.PGV2D，已内置筛查高风险领域数据）、app.html 外壳（toast / showConfirm / renderPage / navigateTo / setActiveMenu / updateBreadcrumb）
 * 说明：同步、通知、指派、导出均为原型模拟；提交覆盖层存 localStorage（jx.pgv2.overlay.v1）
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.PGV2D;
  if (!D) return;
  var E = D.esc;

/* ==================== 样式（对齐项目既有页面：qc-head / V1 页签 / qc-filter / qc-card / qc-tbl，前缀 pv2-） ==================== */
  var css = document.createElement('style');
  css.id = 'pv2-style';
  css.textContent = [
    "#pageContainer .pv2-page{font-size:13px;color:#25324a;min-width:0}",
    "#pageContainer .pv2-page *{box-sizing:border-box}",
    "/* 页头：复用 .qc-head，仅补定位框、同步文字、标题内徽标 */",
    "#pageContainer .pv2-loc{position:relative;display:flex;align-items:center;gap:6px}",
    "#pageContainer .pv2-loc input{width:210px;height:32px;padding:0 9px;border:1px solid #d1d8e0;border-radius:5px;background:#fff;color:#1f2937;font-size:13px;font-family:inherit;outline:none}",
    "#pageContainer .pv2-loc input:focus{border-color:var(--primary);box-shadow:0 0 0 2px rgba(61,90,128,.14)}",
    "#pageContainer .pv2-loc-err{position:absolute;right:0;top:38px;z-index:21;white-space:nowrap;font-size:12px;color:#b42335;background:#fff;border:1px solid #f3b4bd;border-radius:4px;padding:2px 8px;box-shadow:0 2px 8px rgba(15,23,42,.1)}",
    "#pageContainer .qc-head .s .pv2-sync-item{cursor:help;border-bottom:1px dotted #cbd5e1}",
    "#pageContainer .qc-head .s .pv2-sync-item.fail{color:#b42335;font-weight:700;border-bottom:1px solid #b42335}",
    "#pageContainer .qc-head .t .wb-badge{margin-left:6px;vertical-align:3px}",
    "#pageContainer .qc-head .s .pv2-gchip{margin:0 2px}",
    "#pageContainer .pv2-dhead{position:sticky;top:-20px;z-index:20;background:var(--bg,#f3f6fa);padding-top:10px;margin-top:-10px}",
    "#pageContainer .pv2-dhead .qc-insight{margin:8px 0 0}",
    "/* 页签：复用 .qc-tabs（待办数量、无历史详情时置灰、分组详情计数） */",
    "#pageContainer .qc-tabs button .n{margin-left:5px;font-size:12px;font-weight:500;color:#94a3b8}",
    "#pageContainer .qc-tabs button.on .n{color:var(--primary)}",
    "#pageContainer .qc-tabs button.dim{color:#cbd5e1;cursor:not-allowed}",
    "#pageContainer .qc-tabs button i{font-style:normal;font-weight:500;color:#94a3b8;font-size:12px}",
    "/* 徽标内的「⚙自动」小字与倒计时（徽标本体用全站 .badge + .wb-badge--solid/outline/soft） */",
    "#pageContainer .pv2-auto{font-style:normal;font-size:10px;font-weight:500;opacity:.92;margin-left:3px}",
    "#pageContainer .pv2-cd{font-weight:700;font-variant-numeric:tabular-nums}",
    "#pageContainer .pv2-cd.urgent{color:#b42335}",
    "/* 筛选面板：复用 .qc-filter；分段器按 34px 对齐输入框；已生效筛选 chip */",
    "#pageContainer .pv2-filter .qc-seg button{height:34px}",
    "#pageContainer .pv2-filter.pv2-stattop{grid-template-columns:max-content minmax(180px,240px) minmax(0,1fr) auto}",
    "#pageContainer .pv2-filter.pv2-stattop .acts{grid-column:4}",
    "#pageContainer .pv2-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px;font-size:12px}",
    "#pageContainer .pv2-chip i{cursor:pointer;font-style:normal;font-weight:700;margin-left:5px}",
    "#pageContainer .pv2-chip i:hover{color:#b42335}",
    "/* 表格：复用 .qc-tw + table.qc-tbl；仅补分组行、行淡出与单元格排版 */",
    "#pageContainer table.qc-tbl tr.pv2-grow td{height:36px;padding:0 12px;background:#f8fafc;color:#5b6673;font-size:12px;font-weight:600;cursor:pointer;user-select:none}",
    "/* 待办队列：10 列筛查口径，固定列宽 + 单行省略（姓名/问题保留两行说明） */",
    "#pageContainer table.qc-tbl.pv2-todo-tbl{table-layout:fixed;min-width:1280px}",
    "#pageContainer table.qc-tbl.pv2-todo-tbl th{padding:0 8px}",
    "#pageContainer table.qc-tbl.pv2-todo-tbl td{padding:7px 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#pageContainer table.qc-tbl.pv2-todo-tbl td.act{text-align:right}",
    "#pageContainer table.qc-tbl.pv2-todo-tbl .pv2-objt,#pageContainer table.qc-tbl.pv2-todo-tbl .pv2-probt{overflow:hidden;text-overflow:ellipsis}",
    "#pageContainer table.qc-tbl.pv2-todo-tbl .pv2-objt small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#pageContainer table.qc-tbl tr.pv2-grow:hover td{background:#eef3f9}",
    "#pageContainer table.qc-tbl tr.pv2-grow .arr{display:inline-block;width:12px;font-size:10px;color:#94a3b8}",
    "#pageContainer table.qc-tbl tr.pv2-grow .n{font-weight:400;color:#94a3b8;margin-left:4px}",
    "#pageContainer table.qc-tbl tr.pv2-grow.urgent-h td{color:#b42335}",
    "#pageContainer table.qc-tbl tr.pv2-grow.warn-h td{color:#b54708}",
    "#pageContainer table.qc-tbl tbody tr.pv2-row{cursor:pointer;transition:opacity .35s}",
    "#pageContainer table.qc-tbl tbody tr.pv2-row.fade{opacity:0}",
    "#pageContainer .pv2-objt{font-size:13px;color:#1f2937;line-height:1.45}",
    "#pageContainer .pv2-objt small{display:block;margin-top:1px;font-size:12px;color:#94a3b8}",
    "#pageContainer .pv2-probt{font-size:13px;color:#334155;line-height:1.45}",
    "#pageContainer .pv2-probt small{display:block;margin-top:2px;font-size:12px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#pageContainer .pv2-probt .pv2-more{color:var(--primary);font-weight:600}",
    "#pageContainer .pv2-meta{font-size:12px;color:#64748b;line-height:1.5}",
    "#pageContainer .pv2-meta b{color:#1f2937;font-weight:600}",
    "#pageContainer .pv2-meta.urgent,#pageContainer .pv2-meta.urgent b{color:#b42335}",
    "#pageContainer .qc-empty b{display:block;font-size:14px;color:#475569;margin-bottom:6px;font-weight:600}",
    "#pageContainer .qc-empty span{display:block}",
    "#pageContainer .pv2-mnone{padding:10px 4px;color:#94a3b8;font-size:12.5px}",
    "/* 骨架 */",
    "#pageContainer .pv2-skel{background:linear-gradient(90deg,#eef2f6 25%,#f7f9fb 37%,#eef2f6 63%);background-size:400% 100%;animation:pv2sk 1.2s infinite ease;border-radius:8px}",
    "@keyframes pv2sk{0%{background-position:100% 0}100%{background-position:0 0}}",
    "/* 详情：左锚点 + 内容块（内容块用 .qc-card，键值用 .qc-kv，提示条用 .qc-insight） */",
    "#pageContainer .pv2-gchip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border-radius:4px;background:#e8f2ff;color:#244765;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;vertical-align:middle;line-height:1}",
    "#pageContainer .pv2-gchip:hover{background:#d6e6fb}",
    "#pageContainer .pv2-gchip .wb-badge{height:18px;font-size:11px;padding:0 5px}",
    "#pageContainer .pv2-detail{display:grid;grid-template-columns:136px minmax(0,1fr);gap:12px;align-items:start}",
    "#pageContainer .pv2-anchors{position:sticky;top:112px;display:flex;flex-direction:column;gap:2px;background:#fff;border:1px solid var(--border);border-radius:8px;padding:8px}",
    "#pageContainer .pv2-anchors a{display:flex;justify-content:space-between;align-items:center;padding:7px 9px;border-radius:5px;color:#334155;text-decoration:none;font-size:13px;font-weight:500;cursor:pointer}",
    "#pageContainer .pv2-anchors a:hover{background:#f1f7ff;color:var(--primary)}",
    "#pageContainer .pv2-anchors .cnt{background:#eef2f7;color:#475569;border-radius:4px;padding:0 6px;font-size:11px;line-height:18px;min-width:20px;text-align:center}",
    "#pageContainer .pv2-anchors .cnt.has{background:#fde7ea;color:#b42335}",
    "#pageContainer .pv2-dmain{min-width:0}",
    "#pageContainer .pv2-sec{scroll-margin-top:140px}",
    "#pageContainer .qc-kv .gap-note{font-weight:500;color:#64748b;margin-left:6px;font-size:12px}",
    "#pageContainer .qc-kv .gap-note.bad{color:#b42335;font-weight:700}",
    "#pageContainer .pv2-issue{border:1px solid #e3e9f0;border-radius:6px;padding:10px 12px;margin-bottom:8px;background:#fff;transition:box-shadow .2s,border-color .2s}",
    "#pageContainer .pv2-issue:last-child{margin-bottom:0}",
    "#pageContainer .pv2-issue.hl{border-color:var(--primary);box-shadow:0 0 0 3px rgba(61,90,128,.16);background:#f8fbff}",
    "#pageContainer .pv2-issue-top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}",
    "#pageContainer .pv2-issue-title{font-size:13px;font-weight:600;color:#1f2937;line-height:1.55}",
    "#pageContainer .pv2-issue-rule{font-size:12px;color:#64748b;line-height:1.55;margin-top:3px}",
    "#pageContainer .pv2-issue-rule b{color:#475569;font-weight:600}",
    "#pageContainer .pv2-issue-act{flex:none}",
    "#pageContainer .pv2-issue.done{background:#f7fbf8;border-color:#cfe3d1}",
    "#pageContainer .pv2-issue.gone{background:#f8fafc;border-color:#e6ebf1}",
    "#pageContainer .pv2-sub{display:flex;flex-direction:column;gap:3px;margin-top:8px;padding:8px 10px;background:#f3f9f4;border:1px solid #cfe3d1;border-radius:6px;font-size:12px;color:#2c5a31;line-height:1.6}",
    "#pageContainer .pv2-sub-h{display:flex;gap:12px;align-items:center;flex-wrap:wrap}",
    "#pageContainer .pv2-sub .who{font-weight:700;white-space:nowrap}",
    "#pageContainer .pv2-sub .own{color:#4b6b50;white-space:nowrap}",
    "#pageContainer .pv2-sub .tx{white-space:pre-wrap;word-break:break-word}",
    "#pageContainer .pv2-sub.gone{background:#f8fafc;border-color:#e6ebf1;color:#64748b;flex-direction:row;gap:4px}",
    "#pageContainer .pv2-field-sub{padding:0 10px 8px 22px}",
    "#pageContainer .pv2-editor{margin-top:8px;border:1px solid #c3d2e3;border-radius:6px;background:#f8fafc;padding:10px}",
    "#pageContainer .pv2-field-sub .pv2-editor{margin-top:0}",
    "#pageContainer .pv2-editor .target{font-size:12px;color:#475569;margin-bottom:6px;font-weight:600}",
    "#pageContainer .pv2-editor textarea{width:100%;min-height:74px;border:1px solid #d1d8e0;border-radius:5px;padding:8px 10px;font-size:13px;font-family:inherit;resize:vertical;background:#fff;outline:none;line-height:1.6;display:block;color:#1f2937}",
    "#pageContainer .pv2-editor textarea:focus{border-color:var(--primary);box-shadow:0 0 0 2px rgba(61,90,128,.14)}",
    "#pageContainer .pv2-editor textarea:disabled{background:#f1f5f9;color:#94a3b8}",
    "#pageContainer .pv2-editor-row{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap}",
    "#pageContainer .pv2-editor-row select{height:32px;border:1px solid #d1d8e0;border-radius:5px;background:#fff;padding:0 8px;font-size:13px;font-family:inherit;min-width:130px;color:#1f2937}",
    "#pageContainer .pv2-editor-row .cnt{margin-left:auto;font-size:12px;color:#94a3b8}",
    "#pageContainer .pv2-err{color:#b42335;font-size:12px;margin-top:6px;font-weight:600}",
    "#pageContainer .pv2-prog-row{display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap}",
    "#pageContainer .pv2-prog-row .qc-prog{flex:1;min-width:160px}",
    "#pageContainer table.qc-tbl td.ok{color:#2e7d32;font-weight:600}",
    "#pageContainer table.qc-tbl td.no{color:#b42335;font-weight:600}",
    "#pageContainer .pv2-prog{flex:1;min-width:160px;height:6px;background:#eef2f7;border-radius:3px;overflow:hidden}",
    "#pageContainer .pv2-prog i{display:block;height:100%;border-radius:3px;background:var(--primary)}",
    "#pageContainer .pv2-prog-val{font-weight:700;color:#182230;font-size:14px}",
    "#pageContainer .pv2-upd-row{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;font-size:12.5px;color:#475569}",
    "#pageContainer .pv2-tree{border:1px solid #e3e9f0;border-radius:6px;overflow:hidden;margin-bottom:10px;background:#fff}",
    "#pageContainer .pv2-tree-h{display:flex;justify-content:space-between;align-items:center;gap:8px;background:#f8fafc;padding:7px 10px;border-bottom:1px solid #e3e9f0;font-size:12px;color:#5b6673;flex-wrap:wrap}",
    "#pageContainer .pv2-tree-h label{display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;color:#334155}",
    "#pageContainer .pv2-tree-h input[type=checkbox],#pageContainer .pv2-field input[type=checkbox]{accent-color:var(--primary);margin:0;cursor:pointer}",
    "#pageContainer .pv2-grp{border-bottom:1px solid #eef2f7}",
    "#pageContainer .pv2-grp:last-child{border-bottom:0}",
    "#pageContainer .pv2-grp-t{padding:4px 10px;font-size:11.5px;font-weight:700;color:#475569;background:#fbfcfd;font-family:Consolas,Menlo,monospace}",
    "#pageContainer .pv2-grp-t span{font-family:inherit;color:#94a3b8;font-weight:500;margin-left:6px}",
    "#pageContainer .pv2-field{display:flex;align-items:flex-start;gap:8px;padding:5px 10px 5px 20px;border-top:1px dashed #eef2f7;font-size:12.5px;line-height:1.55}",
    "#pageContainer .pv2-field.ok{color:#334155}",
    "#pageContainer .pv2-field.missing{background:#eef1f5}",
    "#pageContainer .pv2-field.bad{background:#fde7ea}",
    "#pageContainer .pv2-field .fchk{display:none;margin-top:3px!important}",
    "#pageContainer .pv2-field.problem .fchk{display:inline-block}",
    "#pageContainer .pv2-field .fl{flex:none;min-width:92px;color:#334155;font-weight:600}",
    "#pageContainer .pv2-field .fp{font-family:Consolas,Menlo,monospace;color:#94a3b8;font-size:11px;flex:none;min-width:132px;padding-top:1px}",
    "#pageContainer .pv2-field .fv{flex:1;min-width:60px;word-break:break-word}",
    "#pageContainer .pv2-field.missing .fv{color:#64748b;font-style:italic}",
    "#pageContainer .pv2-field.bad .fv{color:#b42335;font-weight:700}",
    "#pageContainer .pv2-field .fst{flex:none;font-size:11px;padding:0 6px;line-height:18px;border-radius:4px;font-weight:600}",
    "#pageContainer .pv2-field.missing .fst{background:#d7dde6;color:#475569}",
    "#pageContainer .pv2-field.bad .fst{background:#f3b4bd;color:#8c1d2c}",
    "#pageContainer .pv2-field .fact{flex:none;display:flex;gap:4px;align-items:center}",
    "#pageContainer .pv2-cmp{width:100%;border-collapse:collapse;margin-bottom:4px;font-size:12.5px}",
    "#pageContainer .pv2-cmp th{background:#f8fafc;text-align:left;padding:7px 10px;border-bottom:1px solid var(--border);color:#5b6673;font-weight:600}",
    "#pageContainer .pv2-cmp td{padding:7px 10px;border-bottom:1px solid #eef2f7;color:#334155}",
    "#pageContainer .pv2-cmp tr:last-child td{border-bottom:0}",
    "#pageContainer .pv2-cmp .ok{color:#2e7d32;font-weight:600}",
    "#pageContainer .pv2-cmp .no{color:#b42335;font-weight:600}",
    "#pageContainer .pv2-subh{font-size:13px;font-weight:700;color:#1f2937;margin:8px 0 6px}",
    "#pageContainer .pv2-cond2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}",
    "#pageContainer .pv2-cond-box{border:1px solid #e3e9f0;border-radius:6px;padding:10px 12px;background:#f8fafc}",
    "#pageContainer .pv2-cond-box h5{margin:0 0 6px;font-size:12px;color:#667085;font-weight:600}",
    "#pageContainer .pv2-cond-box .line{font-size:13px;color:#1f2937;font-weight:600;line-height:1.8}",
    "#pageContainer .pv2-cond-box.std{background:#f3f9f4;border-color:#cfe3d1}",
    "#pageContainer .pv2-cond-box.std .line{font-weight:500;color:#2c5a31}",
    "#pageContainer .pv2-cond-box .bad-line{color:#b42335;background:#fde7ea;border-radius:4px;padding:2px 6px;display:inline-block;margin-top:5px;font-size:12px;line-height:1.5;font-weight:600}",
    "#pageContainer .pv2-rulerow{display:flex;gap:6px;align-items:center;flex-wrap:wrap}",
    "#pageContainer .pv2-mcols{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}",
    "#pageContainer .pv2-mcol{border:1px solid #e3e9f0;border-radius:6px;overflow:hidden;background:#fff}",
    "#pageContainer .pv2-mcol h5{margin:0;padding:8px 10px;font-size:12.5px;font-weight:600;background:#f8fafc;border-bottom:1px solid #e3e9f0;color:#334155;display:flex;justify-content:space-between}",
    "#pageContainer .pv2-mcol.wrong h5{color:#8c1d2c;background:#fdf3f4}",
    "#pageContainer .pv2-mcol.miss h5{color:#7a5a00;background:#fff9e8}",
    "#pageContainer .pv2-mitem{padding:8px 10px;border-bottom:1px solid #eef2f7;font-size:12.5px;line-height:1.55}",
    "#pageContainer .pv2-mitem:last-child{border-bottom:0}",
    "#pageContainer .pv2-mitem .top{display:flex;justify-content:space-between;gap:6px;align-items:center;flex-wrap:wrap}",
    "#pageContainer .pv2-pname{color:var(--primary);font-weight:600;cursor:pointer;text-decoration:none}",
    "#pageContainer .pv2-pname:hover{text-decoration:underline}",
    "#pageContainer .pv2-mitem .rs{color:#64748b;font-size:12px;margin-top:3px}",
    "#pageContainer .pv2-mitem .mt{font-size:12px;color:#94a3b8}",
    "#pageContainer .pv2-mitem.hl{background:#eef4fb;box-shadow:inset 3px 0 0 var(--primary)}",
    "#pageContainer .pv2-mitem .act{margin-top:6px}",
    "#pageContainer .pv2-allrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-bottom:1px solid #eef2f7;font-size:12.5px}",
    "#pageContainer .pv2-allrow:last-child{border-bottom:0}",
    "#pageContainer .pv2-allrow.hl{background:#eef4fb;box-shadow:inset 3px 0 0 var(--primary)}",
    "#pageContainer .pv2-allrow .pid{font-family:Consolas,Menlo,monospace;color:#94a3b8;font-size:12px}",
    "#pageContainer .pv2-allrow .act{margin-left:auto}",
    "#pageContainer .qc-kpi .l .pv2-info{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:50%;border:1px solid #b8c4d4;color:#94a3b8;font-size:10px;font-style:normal;cursor:help;line-height:1;margin-left:4px;vertical-align:middle}",
    "#pageContainer .qc-kpi.on{border-color:var(--primary);box-shadow:0 0 0 2px rgba(61,90,128,.16)}",
    "#pageContainer .pv2-bars{display:flex;flex-direction:column;gap:6px}",
    "#pageContainer .pv2-bar-row{display:grid;grid-template-columns:132px minmax(0,1fr) 46px;gap:10px;align-items:center;cursor:pointer;padding:4px 8px;border-radius:5px}",
    "#pageContainer .pv2-bar-row:hover{background:#f1f7ff}",
    "#pageContainer .pv2-bar-row.on{background:#e8f2ff;box-shadow:inset 0 0 0 1px #a9c6e8}",
    "#pageContainer .pv2-bar-lb{font-size:13px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#pageContainer .pv2-bar-tr{height:12px;background:#f1f5f9;border-radius:3px;overflow:hidden}",
    "#pageContainer .pv2-bar-fi{display:block;height:100%;border-radius:3px;background:#244765;min-width:2px}",
    "#pageContainer .pv2-bar-n{font-size:12px;color:#334155;font-weight:600;text-align:right}",
    "#pageContainer .pv2-lite{font-weight:400;color:#94a3b8;font-size:12px}",
    "/* 弹窗：遮罩自有，弹窗体复用 .qc-modal（hd/bd/ft/x 结构一致） */",
    ".pv2-mask{position:fixed;inset:0;z-index:1250;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.5)}",
    ".pv2-mask .qc-modal{width:min(480px,96vw)}",
    ".pv2-mask .qc-modal .bd p{margin:0 0 10px;font-size:13px;color:#475569;line-height:1.7}",
    ".pv2-mask .qc-modal .bd p:last-child{margin-bottom:0}",
    ".pv2-mask .qc-modal .bd .lite{font-size:12px;color:#94a3b8}",
    "@media(max-width:1100px){#pageContainer .pv2-cond2,#pageContainer .pv2-mcols{grid-template-columns:1fr}}",
    "@media(max-width:820px){#pageContainer .pv2-detail{grid-template-columns:1fr}#pageContainer .pv2-anchors{position:static;flex-direction:row;flex-wrap:wrap}}"
  ].join('\n');
  document.head.appendChild(css);

  /* ==================== 状态 ==================== */
  var ST = {
    curId: '',
    page: '',               // todo | detail | stats
    detail: { view: '', id: '', issue: '', hl: '', from: '', tab: '', anchor: '', scrolled: false },
    lastDetail: D.getLastDetail(),
    todo: { obj: '', problem: '', status: 'pending', range: '', open: {} },
    todoJust: {},
    todoLoading: false,
    todoTimer: null,
    stats: { tab: 'enroll', range: '30', problem: '' },
    statsLoading: false,
    statsTimer: null,
    editor: null,           // {kind:'op'|'sg', key, iids:[], objKey, label, merged, path}
    drafts: {},
    suggOwner: {},
    submitting: {},
    submitErr: {},
    onlyBad: true,
    arcSel: {},
    locErr: '',
    exporting: false,
    exportModal: null,
    exportJob: null,
    exportTimer: null,
    snap: {}
  };
  var ARC_CTX = null;
  var PGV2 = { _failNextExport: false, _failNextSubmit: false };

  /* ==================== 路由解析 / 拼接 ==================== */
  function enc(v) { return encodeURIComponent(String(v == null ? '' : v)); }
  function parseId(raw) {
    raw = String(raw || '').replace(/^#/, '');
    if (raw.indexOf('%') >= 0) { try { raw = decodeURIComponent(raw); } catch (e) { /* keep */ } }
    var qi = raw.indexOf('?');
    var base = qi >= 0 ? raw.slice(0, qi) : raw;
    var qs = qi >= 0 ? raw.slice(qi + 1) : '';
    var params = {};
    if (qs) {
      qs.split('&').forEach(function (kv) {
        if (!kv) return;
        var i = kv.indexOf('=');
        var k = i >= 0 ? kv.slice(0, i) : kv;
        var v = i >= 0 ? kv.slice(i + 1) : '';
        try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e2) { /* keep */ }
        params[k] = v;
      });
    }
    return { base: base, params: params };
  }
  function makeId(base, params) {
    var ps = [];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === '') return;
      ps.push(enc(k) + '=' + enc(v));
    });
    return base + (ps.length ? '?' + ps.join('&') : '');
  }
  function isPv2Id(id) {
    var b = String(id || '').split('?')[0];
    return b === 'pgv2-todo' || b === 'pgv2-stats' || b.indexOf('pgv2-detail|') === 0;
  }
  function todoIdFromState() {
    return makeId('pgv2-todo', {
      obj: ST.todo.obj, problem: ST.todo.problem,
      status: ST.todo.status !== 'pending' ? ST.todo.status : '',
      range: ST.todo.range
    });
  }
  function statsIdFromState() {
    return makeId('pgv2-stats', { tab: ST.stats.tab, range: ST.stats.range, problem: ST.stats.problem });
  }
  function detailIdFromState() {
    var d = ST.detail;
    if (d.view === 'patient') return makeId('pgv2-detail|patient|' + d.id, { issue: d.issue, from: d.from, anchor: d.anchor });
    return makeId('pgv2-detail|group|' + d.id, { tab: d.tab, issue: d.issue, hl: d.hl, from: d.from });
  }

  /* ==================== 浏览器历史 / 滚动 ==================== */
  function scroller() { return document.querySelector('.main-content') || document.scrollingElement || document.documentElement; }
  function saveScroll(id) {
    if (!id) return;
    try { ST.snap[id] = scroller().scrollTop || 0; } catch (e) {}
  }
  function restoreScroll(id) {
    try { scroller().scrollTop = ST.snap[id] || 0; } catch (e) {}
  }
  function writeUrl(id, push) {
    try { history[push ? 'pushState' : 'replaceState']({ pv2: 1 }, '', '#' + id); } catch (e) {}
  }

  /* ==================== 状态应用 ==================== */
  function applyId(id) {
    var p = parseId(id);
    ST.locErr = '';
    if (p.base === 'pgv2-todo') {
      ST.page = 'todo';
      if (p.params.from === 'stats' || ('obj' in p.params) || ('problem' in p.params) || ('range' in p.params) || ('status' in p.params)) {
        ST.todo.obj = p.params.obj || '';
        ST.todo.problem = p.params.problem || '';
        ST.todo.status = p.params.status || 'pending';
        ST.todo.range = p.params.range || '';
      }
      ST.curId = todoIdFromState();
    } else if (p.base === 'pgv2-stats') {
      ST.page = 'stats';
      if ('tab' in p.params) ST.stats.tab = p.params.tab || 'enroll';
      if ('range' in p.params) ST.stats.range = p.params.range || '30';
      if ('problem' in p.params) ST.stats.problem = p.params.problem || '';
      if (!D.RANGES[ST.stats.range]) ST.stats.range = '30';
      if (['enroll', 'archive', 'group'].indexOf(ST.stats.tab) < 0) ST.stats.tab = 'enroll';
      ST.curId = statsIdFromState();
    } else if (p.base.indexOf('pgv2-detail|') === 0) {
      var seg = p.base.split('|');
      ST.page = 'detail';
      ST.detail = {
        view: seg[1] === 'group' ? 'group' : 'patient',
        id: seg[2] || '',
        issue: p.params.issue || '',
        hl: p.params.hl || '',
        from: p.params.from || '',
        tab: p.params.tab || '',
        anchor: p.params.anchor || '',
        scrolled: false
      };
      ST.editor = null;
      ST.curId = detailIdFromState();
      ST.lastDetail = { view: ST.detail.view, id: ST.detail.id };
      D.setLastDetail(ST.lastDetail);
      if (ST.page === 'detail' && !ST.snap[ST.curId]) ST.snap[ST.curId] = 0;
    }
  }

  /* ==================== 通用 HTML 片段 ==================== */
  function kvItem(k, v) { return '<div><div class="k">' + k + '</div><div class="vl">' + v + '</div></div>'; }
  function tagOf(t) { return D.tagHtml(t); }
  function subBlock(sub) {
    if (!sub) return '';
    return '<div class="pv2-sub"><div class="pv2-sub-h"><span class="who">已提交 · ' + E(sub.actor) + ' · ' + E(sub.at) + '</span>' +
      (sub.owner ? '<span class="own">责任人：' + E(sub.owner) + '</span>' : '') + '</div>' +
      '<div class="tx">' + E(sub.text) + '</div></div>';
  }
  /* 提示条：同 .qc-insight（图标 + 标题 + 说明；bad=红、warn=黄） */
  function insightHtml(tone, icon, titleHtml, descHtml) {
    return '<div class="qc-insight ' + tone + '"><div class="ic">' + icon + '</div><div class="bd">' +
      '<div class="tt">' + titleHtml + '</div><div class="dd">' + descHtml + '</div></div></div>';
  }
  function editorKeyOf(kind, iids) { return kind === 'op' ? ('op:' + iids[0]) : ('sg:' + iids.join(',')); }
  function canSubmitEditor(kind, key) {
    var txt = (ST.drafts[key] || '').trim();
    if (!txt) return false;
    if (kind === 'sg' && !(ST.suggOwner[key] || '').trim()) return false;
    return true;
  }
  function editorHtml(key, kind) {
    var ed = ST.editor;
    var label = ed ? ed.label : '';
    var draft = ST.drafts[key] || '';
    var owner = ST.suggOwner[key] || '';
    var busy = !!ST.submitting[key];
    var err = ST.submitErr[key] || '';
    var ph = kind === 'op' ? '如：依据不足，建议补充家族史资料' : '如：请补充高危因素（risk.factors），并注明来源与评估日期';
    return '<div class="pv2-editor" data-editor-key="' + E(key) + '">' +
      '<div class="target">' + E(label) + '</div>' +
      '<textarea data-pv2-input="' + E(key) + '" maxlength="500" placeholder="' + E(ph) + '"' + (busy ? ' disabled' : '') + '>' + E(draft) + '</textarea>' +
      '<div class="pv2-editor-row">' +
      (kind === 'sg' ? '<select data-pv2-owner="' + E(key) + '"' + (busy ? ' disabled' : '') + '><option value="">请选择责任人</option>' +
        D.OWNERS.map(function (w) { return '<option value="' + E(w) + '"' + (owner === w ? ' selected' : '') + '>' + E(w) + '</option>'; }).join('') + '</select>' : '') +
      '<span class="cnt">' + draft.length + '/500</span>' +
      '<button class="btn btn-ghost btn-sm" data-pv2="cancel-editor"' + (busy ? ' disabled' : '') + '>取消</button>' +
      '<button class="btn btn-primary btn-sm" data-pv2="submit-editor" data-key="' + E(key) + '"' + (busy || !canSubmitEditor(kind, key) ? ' disabled' : '') + '>' + (busy ? '提交中…' : (kind === 'op' ? '提交' : '提交建议')) + '</button>' +
      '</div>' +
      (err ? '<div class="pv2-err">' + E(err) + '</div>' : '') +
      '</div>';
  }
  function rankIssue(x) { return x.resolvedAt ? 2 : (x.sub ? 1 : 0); }
  function issueRowHtml(x, mode, label) {
    var key = editorKeyOf(mode, [x.iid]);
    var editing = ST.editor && ST.editor.key === key;
    var cls = x.resolvedAt ? 'gone' : (x.sub ? 'done' : '');
    var hl = ST.detail.issue === x.iid ? ' hl' : '';
    var right = '';
    if (x.resolvedAt) right = '<span class="badge wb-badge wb-badge--soft badge-neutral"><i class="pv2-auto">⚙</i>已自动解除</span>';
    else if (x.sub) right = tagOf({ cls: 'submitted', label: '已提交意见', auto: false, rule: '质控人员已提交意见，提交后只读' });
    else if (!editing) right = '<button class="btn btn-ghost btn-sm" data-pv2="open-editor" data-kind="' + mode + '" data-iid="' + E(x.iid) + '" data-label="' + E(label || '') + '">' + (mode === 'op' ? '写意见' : '提建议') + '</button>';
    var body = '';
    if (x.resolvedAt) body = '<div class="pv2-sub gone"><span class="who">⚙ 已自动解除</span><span>（' + E(x.resolvedAt) + '）</span></div>';
    else if (x.sub) body = subBlock(x.sub);
    else if (editing) body = editorHtml(key, mode === 'op' ? 'op' : 'sg');
    var extra = (x.reason && x.reason !== x.title && x.reason !== x.rule) ? '<div class="pv2-issue-rule"><b>说明：</b>' + E(x.reason) + '</div>' : '';
    return '<div class="pv2-issue ' + cls + hl + '" data-iid="' + E(x.iid) + '">' +
      '<div class="pv2-issue-top"><div><div class="pv2-issue-title">' + E(x.title) + '</div>' +
      '<div class="pv2-issue-rule"><b>违反规则：</b>' + E(x.rule || '—') + '</div>' + extra + '</div>' +
      '<div class="pv2-issue-act">' + right + '</div></div>' + body + '</div>';
  }
  function issueListHtml(obj, mode, label, emptyText) {
    if (!obj || !obj.allIssues.length) return '<div class="pv2-mnone">' + E(emptyText || '未发现问题') + '</div>';
    return obj.allIssues.slice().sort(function (a, b) { return (rankIssue(a) - rankIssue(b)) || (a.idx - b.idx); })
      .map(function (x) { return issueRowHtml(x, mode, label); }).join('');
  }
  /* 用于成员/矛盾行内的动作区（按钮 / 已提交 / 编辑器 / 已自动解除） */
  function issueActionsHtml(x, mode, label) {
    if (!x) return '';
    if (x.resolvedAt) return '<div class="pv2-sub gone"><span class="who">⚙ 已自动解除</span><span>（' + E(x.resolvedAt) + '）</span></div>';
    if (x.sub) return subBlock(x.sub);
    var key = editorKeyOf(mode, [x.iid]);
    if (ST.editor && ST.editor.key === key) return editorHtml(key, mode === 'op' ? 'op' : 'sg');
    return '<button class="btn btn-ghost btn-sm" data-pv2="open-editor" data-kind="' + mode + '" data-iid="' + E(x.iid) + '" data-label="' + E(label || '') + '">' + (mode === 'op' ? '写意见' : '提建议') + '</button>';
  }
  function getPath(obj, path) {
    var cur = obj; var ps = String(path || '').split('.');
    for (var i = 0; i < ps.length; i++) { if (cur == null) return undefined; cur = cur[ps[i]]; }
    return cur;
  }

  /* ==================== 页头 / 页签 / 定位 / 同步 / 面包屑 ==================== */
  /* 同步时间：不再单独占一条横栏，并入页头副标题（与项目其他页面结构一致） */
  function syncInline() {
    var S = D.sync();
    var parts = ['enroll', 'archive', 'group'].map(function (k) {
      var s = S[k];
      if (!s.ok) return '<span class="pv2-sync-item fail" title="数据来源：' + E(s.source) + '">' + E(s.label) + ' 同步失败，显示的是 ' + E(s.time) + ' 的数据</span>';
      return '<span class="pv2-sync-item" title="来自 ' + E(s.source) + '">' + E(s.label) + ' ' + E(s.time) + '</span>';
    });
    return '数据同步 ' + parts.join(' · ') + ' · 同步';
  }
  /* 定位框：放进页头右侧动作区（.qc-head .acts），与按钮同排 */
  function locateHtml() {
    return '<div class="pv2-loc"><input id="pv2Loc" type="text" autocomplete="off" placeholder="输入患者ID / 分组ID，回车定位" aria-label="定位患者或分组">' +
      '<button class="btn btn-primary btn-sm" data-pv2="do-locate">定位</button>' +
      (ST.locErr ? '<div class="pv2-loc-err" id="pv2LocErr">' + E(ST.locErr) + '</div>' : '') + '</div>';
  }
  /* 页面大标题：同 qcUI.head（.qc-head：左标题 + 副标题，右 .acts 按钮） */
  function renderPageHead() {
    var p = ST.page;
    if (p === 'detail') return '';
    var sub = p === 'todo'
      ? '质控待办 · 按 紧急 / 预警 / 问题待审 分组，点击任意行进入患者或分组详情'
      : '统计与导出 · 纳管 / 健康档案 / 分组 三类质控的通过率、问题分布与明细';
    return '<div class="qc-head pv2-head"><div><div class="t">人群纳管与分组质控V2</div>' +
      '<div class="s">' + sub + '　|　' + syncInline() + '</div></div>' +
      '<div class="acts">' + locateHtml() + '<button class="btn btn-ghost btn-sm" data-pv2="reset-demo">重置演示数据</button></div></div>';
  }
  /* 页签：同 .qc-tabs 下划线页签（待办带数量；无历史详情时「详情」置灰不可直达） */
  function renderTabs() {
    var p = ST.page;
    var dimDetail = ST.lastDetail ? '' : ' dim';
    var nTodo = '';
    try {
      var A = D.buildAll();
      var f0 = { obj: '', problem: '', status: 'pending', range: '', open: {} };
      nTodo = '<span class="n">' + D.todoGroups(A, f0, null).total + '</span>';
    } catch (e) {}
    return '<div class="qc-tabs">' +
      '<button class="' + (p === 'todo' ? 'on' : '') + '" data-pv2="tab-todo">待办' + nTodo + '</button>' +
      '<button class="' + (p === 'detail' ? 'on' : dimDetail) + '" data-pv2="tab-detail">详情</button>' +
      '<button class="' + (p === 'stats' ? 'on' : '') + '" data-pv2="tab-stats">统计</button>' +
      '</div>';
  }
  function originLabel(from) {
    if (!from) return '详情';
    if (from === 'loc') return '定位';
    if (from === 'stats') return '统计';
    if (from === 'last') return '详情';
    if (from.indexOf('todo') === 0) {
      var b = from.split(':')[1];
      return '待办 › ' + ({ urgent: '紧急', warn: '预警', pending: '问题待审' }[b] || '全部');
    }
    if (from.indexOf('patient:') === 0) return '患者 ' + from.slice(8);
    if (from.indexOf('group:') === 0) return '分组 ' + from.slice(6);
    return '详情';
  }
  function breadcrumbExtra() {
    if (ST.page === 'todo') return '';
    if (ST.page === 'stats') return '统计';
    var d = ST.detail;
    var org = originLabel(d.from);
    if (d.view === 'patient') {
      var p = null;
      try { p = D.patientOf(d.id); } catch (e) {}
      return org + ' › 患者 ' + d.id + (p ? ' ' + D.maskName(p.name) : '');
    }
    var g = null;
    try { g = D.findGroup(d.id); } catch (e2) {}
    return org + ' › 分组 ' + d.id + (g ? ' ' + g.name : '');
  }

  /* ==================== 质控待办 ==================== */
  function tabFromIssue(x) {
    if (!x) return '';
    if (x.type === '成员误纳入' || x.type === '成员漏纳入') return 'members';
    if (x.type === '分组矛盾') return 'conflict';
    return 'cond';
  }
  var RISK_LABEL = { '高': '高风险', '中': '中风险', '低': '低风险' };
  /* 待办队列：只展示筛查相关字段（患者 / 分组对象），不再展示报告卡口径 */
  var TODO_COLS = '<colgroup><col style="width:118px"><col style="width:104px"><col style="width:158px"><col style="width:170px"><col style="width:76px"><col style="width:98px"><col style="width:74px"><col style="width:136px"><col><col style="width:68px"></colgroup>';
  function todoCell(v) {
    if (v === undefined || v === null || v === '') v = '—';
    var s = E(v);
    return '<td title="' + s + '">' + s + '</td>';
  }
  function rowHtml(o) {
    var just = ST.todoJust && ST.todoJust[o.key] && ST.todo.status === 'pending';
    var p0 = o.pending[0] || o.issues[0];
    var more = o.pending.length > 1 ? '<span class="pv2-more"> +' + (o.pending.length - 1) + ' 项</span>' : '';
    var tag = (just || (o.isSubmitted && !o.pending.length)) ? { cls: 'submitted', label: '已提交意见', auto: false, rule: '质控人员已提交意见 / 修改建议，提交后只读' } : o.primary;
    var view = o.objType === 'group' ? 'group' : 'patient';
    var id = o.objType === 'group' ? o.objId : o.pid;
    var p = o.patient || null;
    var objName = String(o.title || '').replace(/^[^·]+·\s*/, '');
    var probSub = p0 ? (p0.reason || p0.rule || '') : '';
    var nameCell, proj, org, risk, sdate, ast, atime;
    if (p) {
      nameCell = '<div class="pv2-objt">' + E(D.maskName(p.name)) + '<small>' + E(p.id) + '</small></div>';
      proj = p.screenProject; org = p.screenOrg;
      risk = RISK_LABEL[p.risk] || p.risk;
      sdate = p.screenDate; ast = p.assessStatus; atime = p.assessAt;
    } else {
      var gname = (o.raw && o.raw.name) || objName;
      nameCell = '<div class="pv2-objt">' + E(gname) + '<small>分组 · ' + E(o.objId) + '</small></div>';
      proj = org = risk = sdate = ast = atime = '';
    }
    return '<tr class="pv2-row' + (just ? ' is-just' : '') + '" data-pv2="open-card" data-obj="' + E(o.key) + '" data-view="' + view + '" data-id="' + E(id) + '" data-iid="' + E(p0 ? p0.iid : '') + '" data-from="todo:' + o.bucket + '" data-tab="' + E(o.objType === 'group' ? tabFromIssue(p0) : '') + '">' +
      '<td>' + tagOf(tag) + '</td>' +
      '<td class="pv2-tdname">' + nameCell + '</td>' +
      todoCell(proj) + todoCell(org) + todoCell(risk) + todoCell(sdate) + todoCell(ast) + todoCell(atime) +
      '<td><div class="pv2-probt">' + E(p0 ? p0.title : '—') + more + (probSub ? '<small title="' + E(probSub) + '">' + E(probSub) + '</small>' : '') + '</div></td>' +
      '<td class="act"><span class="qc-link">处理 →</span></td>' +
      '</tr>';
  }
  var TODO_TH = '<thead><tr><th>质控状态</th><th>姓名</th><th>筛查项目</th><th>筛查机构</th><th>风险评估</th><th>筛查日期</th><th>评估状态</th><th>评估时间</th><th>问题描述</th><th class="act">操作</th></tr></thead>';
  function renderTodoSkeleton() {
    var fg = '';
    for (var k = 0; k < 3; k++) fg += '<div class="fg"><div class="pv2-skel" style="height:14px;width:56px;border-radius:3px"></div><div class="pv2-skel" style="height:34px"></div></div>';
    var rows = '';
    for (var j = 0; j < 6; j++) rows += '<tr><td colspan="10"><div class="pv2-skel" style="height:14px;width:' + (34 + (j % 3) * 12) + '%"></div></td></tr>';
    return '<div class="qc-filter pv2-filter" style="--qc-fcols:3">' + fg + '<div class="acts"><div class="pv2-skel" style="width:84px;height:32px"></div></div></div>' +
      '<div class="qc-card"><div class="hd"><span class="t">待办队列</span></div><div class="bd flush"><div class="qc-tw"><table class="qc-tbl pv2-todo-tbl">' + TODO_COLS + TODO_TH +
      '<tbody>' + rows + '</tbody></table></div></div></div>';
  }
  function renderTodoPage() {
    if (ST.todoLoading) return renderTodoSkeleton();
    var A = D.buildAll();
    var f = ST.todo;
    var just = ST.todoJust;
    var opt = D.todoOptions(A, f, just);
    var res = D.todoGroups(A, f, just);
    var hasFilter = !!(f.obj || f.problem || f.range);

    var objLabels = { '': '全部对象', enroll: '纳管记录', archive: '健康档案', group: '分组' };
    /* 筛选条：同 qcUI.filterBar（.qc-filter + .fg + .acts，末尾「重置 / 查询」） */
    var html = '<div class="qc-filter pv2-filter" style="--qc-fcols:3">' +
      '<div class="fg"><label>对象类型</label><select data-pv2-sel="obj">' +
      ['', 'enroll', 'archive', 'group'].map(function (k) {
        return '<option value="' + k + '"' + (f.obj === k ? ' selected' : '') + '>' + objLabels[k] + '（' + (opt.objCounts[k] || 0) + '）</option>';
      }).join('') + '</select></div>' +
      '<div class="fg"><label>问题类型</label><select data-pv2-sel="problem">' +
      '<option value="">全部问题（' + opt.poolCount + '）</option>' +
      opt.typeOpts.map(function (t) {
        return '<option value="' + E(t.k) + '"' + (f.problem === t.k ? ' selected' : '') + '>' + E(t.label) + '（' + t.n + '）</option>';
      }).join('') + '</select></div>' +
      '<div class="fg"><label>状态</label><select data-pv2-sel="status">' +
      [['pending', '待处理'], ['submitted', '已提交'], ['all', '全部']].map(function (s) {
        return '<option value="' + s[0] + '"' + (f.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-pv2="clear-all-filters">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-pv2="apply-filter">查询</button>' +
      '</div></div>';

    /* 已生效的跨页筛选（来自统计页） */
    var chips = [];
    if (f.obj) chips.push('<span class="qc-tag pv2-chip">对象类型：' + E(objLabels[f.obj]) + '<i data-pv2="clear-filter" data-k="obj">✕</i></span>');
    if (f.problem) chips.push('<span class="qc-tag pv2-chip">问题类型：' + E(f.problem) + '<i data-pv2="clear-filter" data-k="problem">✕</i></span>');
    if (f.range) chips.push('<span class="qc-tag pv2-chip">时间范围：' + E((D.RANGES[f.range] || {}).label || f.range) + '<i data-pv2="clear-filter" data-k="range">✕</i></span>');
    if (chips.length) html += '<div class="pv2-chips">' + chips.join('') + '</div>';

    var cnt = {};
    res.groups.forEach(function (g) { cnt[g.k] = g.items.length; });
    var subTxt = '紧急 ' + (cnt.urgent || 0) + ' · 预警 ' + (cnt.warn || 0) + ' · 问题待审 ' + (cnt.pending || 0);
    var footTxt = '共 ' + res.total + ' 条' + (f.status === 'pending' ? '待处理' : (f.status === 'submitted' ? '已提交' : ''));

    if (!res.total) {
      var sync = D.sync();
      html += '<div class="qc-card"><div class="hd"><span class="t">待办队列</span></div><div class="bd flush"><div class="qc-tw"><table class="qc-tbl pv2-todo-tbl">' + TODO_COLS + TODO_TH +
        '<tbody><tr><td colspan="10"><div class="qc-empty"><b>' + (f.status === 'pending' ? '当前没有待处理问题' : '当前筛选条件下没有记录') + '</b>' +
        '<span>同步时间：纳管 ' + E(sync.enroll.time) + ' · 档案 ' + E(sync.archive.time) + ' · 分组 ' + E(sync.group.time) + '</span>' +
        (hasFilter ? '<div style="margin-top:10px"><button class="btn btn-ghost btn-sm" data-pv2="clear-empty">清空筛选条件</button></div>' : '') +
        '</div></td></tr></tbody></table></div></div>' +
        '<div class="qc-foot"><span>' + footTxt + '</span><span></span></div></div>';
      return html;
    }

    html += '<div class="qc-card"><div class="hd"><span class="t">待办队列<span class="sub">' + subTxt + '</span></span></div>' +
      '<div class="bd flush"><div class="qc-tw"><table class="qc-tbl pv2-todo-tbl">' + TODO_COLS + TODO_TH + '<tbody>';
    res.groups.forEach(function (g) {
      var state = f.open[g.k];
      var open = state === undefined ? (g.items.length > 0 && g.k !== 'pending') : !!state;
      var hcls = g.k === 'urgent' ? ' urgent-h' : (g.k === 'warn' ? ' warn-h' : '');
      html += '<tr class="pv2-grow' + hcls + '" data-bucket="' + g.k + '" data-pv2="toggle-bucket" data-k="' + g.k + '">' +
        '<td colspan="10"><span class="arr">' + (open ? '▼' : '▶') + '</span>' + g.label + '<span class="n">（' + g.items.length + '）</span></td></tr>';
      if (open) {
        if (g.items.length) html += g.items.map(rowHtml).join('');
        else html += '<tr><td colspan="10"><div class="pv2-mnone" style="padding-left:24px">暂无</div></td></tr>';
      }
    });
    html += '</tbody></table></div></div>' +
      '<div class="qc-foot"><span>' + footTxt + '</span><span></span></div></div>';
    return html;
  }

  /* ==================== 详情 · 患者视角 ==================== */
  function fieldStatus(issues, val) {
    var active = (issues || []).filter(function (x) { return !x.resolvedAt; });
    var fmt = active.filter(function (x) { return x.type === '格式错误'; })[0];
    var drift = active.filter(function (x) { return x.type === '数据漂移'; })[0];
    var missIssue = active.filter(function (x) { return x.type === '字段缺失'; })[0];
    if (fmt) return { cls: 'bad', st: '格式错误', title: fmt.title };
    if (missIssue || val === undefined || val === null || val === '') return { cls: 'missing', st: '缺失', title: missIssue ? missIssue.title : '必填字段缺失' };
    if (drift) return { cls: 'bad', st: '漂移', title: drift.title };
    return { cls: 'ok', st: '', title: '' };
  }
  function renderEnrollSection(obj) {
    var html = '<div class="qc-card pv2-sec" id="pv2-sec-enroll"><div class="hd"><span class="t">纳管 <span class="sub">A1–A6 纳管质控</span></span>' +
      '<span class="tools">' + (obj ? tagOf(obj.primary) : '') + '</span></div><div class="bd">';
    if (!obj) {
      html += '<div class="pv2-mnone">暂无纳管记录</div></div></div>';
      return html;
    }
    if (obj.raw) {
      var e = obj.raw;
      var tz = D.checkTimeliness(e);
      var ru = D.ruleOf(e);
      var over = tz && tz.hours != null && tz.limit != null && tz.hours > tz.limit;
      var gap = (tz && tz.hours != null) ? '<span class="gap-note' + (over ? ' bad' : '') + '" title="' + E(ru.label || '') + '">' + E('评估后 ' + tz.hours + 'h（规定 ' + tz.limit + 'h）') + '</span>' : '';
      var basisExtra = '';
      var rels = (e.relatives || []).filter(function (r) { return r.confirmed; }).length;
      if (rels) basisExtra = '<span class="gap-note">一级亲属确诊 ' + rels + ' 名</span>';
      else if (e.assess && e.assess.assessNo) basisExtra = '<span class="gap-note">评估编号 ' + E(e.assess.assessNo) + '</span>';
      html += '<div class="qc-kv c3">' +
        kvItem('纳管状态', E(e.state || '—')) +
        kvItem('依据类型', E(e.basis || '—') + basisExtra) +
        kvItem('纳管时间', E(e.enrollAt || '—') + gap) +
        kvItem('审核医生', E(e.auditor || '—')) +
        kvItem('审核状态', E(e.state || '—')) +
        kvItem('审核时间', E(e.auditAt || '—')) +
        '</div>';
      if (e.state === '需整改') {
        html += insightHtml('warn', '⚠', tagOf({ cls: 'rectify', label: '需整改', auto: true, rule: (obj.primary && obj.primary.rule) || '存在重大缺陷自动标记「需整改」并指派责任人限期处理' }),
          '责任人：<b>' + E(obj.owner || '未指派') + '</b>　期限：<b>' + E(obj.deadlineText || '—') + '</b>　倒计时：' + obj.countdown.html +
          '　<span class="pv2-lite">只读，整改在整改流程中处理</span>');
      }
    } else {
      var p = obj.patient || {};
      var m = D.missingInfo(p);
      var hours = m && m.hours != null ? Math.round(m.hours) : null;
      html += '<div class="qc-kv c3">' +
        kvItem('纳管状态', '<span style="color:#b42335">未纳管</span>') +
        kvItem('人群线', E(p.line || '—')) +
        kvItem('纳入分组', '高危人群纳管') +
        kvItem('起算日期', E(obj.refDate || '—')) +
        kvItem('超时情况', hours != null ? '<span class="gap-note bad">已 ' + hours + 'h 未纳管（规定 ' + (m.limit != null ? m.limit : '—') + 'h）</span>' : '—') +
        kvItem('当前处置', '待人工介入补建纳管') +
        '</div>';
    }
    var label = obj.raw ? ('患者 ' + obj.pid + ' · 患者 ' + obj.pid + ' 纳管记录 ' + obj.objId) : ('患者 ' + obj.pid + ' · 应纳未纳');
    label = '针对：患者 ' + obj.pid + (obj.raw ? ' · 纳管记录 ' + obj.objId : ' · 应纳未纳');
    html += issueListHtml(obj, 'op', label, '纳管记录未发现问题');
    html += '</div></div>';
    return html;
  }
  function cmpTableHtml(arc, p) {
    var d = arc.data || {};
    var rows = [
      ['年龄', getPath(d, 'basic.age'), p.age],
      ['性别', getPath(d, 'basic.sex'), p.sex],
      ['风险等级', getPath(d, 'risk.level'), (D.RISK_CN && D.RISK_CN[p.risk]) || p.risk],
      ['筛查癌种', getPath(d, 'screen.site'), p.tumor]
    ];
    return '<div class="pv2-subh">来源一致性（档案 vs 来源系统）</div>' +
      '<div class="qc-tw"><table class="qc-tbl"><thead><tr><th>字段</th><th>档案值</th><th>来源系统值</th><th>结果</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var av = r[1], sv = r[2];
        var ok = av !== undefined && av !== null && av !== '' && String(av) === String(sv);
        return '<tr><td>' + E(r[0]) + '</td><td>' + E(av === undefined || av === null || av === '' ? '（缺失）' : av) + '</td><td>' + E(sv === undefined || sv === '' ? '—' : sv) +
          '</td><td class="' + (ok ? 'ok' : 'no') + '">' + (ok ? '✓ 一致' : '✗ 不一致') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function renderArchiveSection(A, p, arc) {
    var obj = arc ? A.byKey['archive:' + arc.id] : null;
    var html = '<div class="qc-card pv2-sec" id="pv2-sec-archive"><div class="hd"><span class="t">健康档案 <span class="sub">B1–B6 档案质控</span></span>' +
      '<span class="tools">' + (obj ? tagOf(obj.primary) : '') + '</span></div><div class="bd">';
    ARC_CTX = null;
    if (!arc) {
      html += '<div class="pv2-mnone">尚未建立健康档案</div></div></div>';
      return html;
    }
    var schema = D.schemaOf(arc.kind) || [];
    var d = arc.data || {};
    var issueMap = {};
    (obj ? obj.allIssues : []).forEach(function (x) {
      if (x.type !== '字段缺失' && x.type !== '格式错误' && x.type !== '数据漂移') return;
      var pth = x.extra && x.extra.path;
      if (!pth) return;
      (issueMap[pth] = issueMap[pth] || []).push(x);
    });

    if (arc.state === '低质量') {
      html += insightHtml('bad', '⚠', tagOf({ cls: 'low', label: '低质量', auto: true, rule: '档案严重缺失或数据错误，系统自动标记「低质量」' }),
        '⚙ 系统已判定为低质量，通知时间：' + E(D.fmtMDHM(arc.notifiedAt || '') || '—') + '　<span class="pv2-lite">只读，不可修改</span>');
    }
    var r = D.checkArchive(arc);
    var days = r && r.days != null ? r.days : null;
    var missCount = schema.filter(function (f) {
      var val = getPath(d, f.path);
      return val === undefined || val === null || val === '';
    }).length;
    html += '<div class="pv2-prog-row"><span style="font-weight:600;color:#3c4c63">完整性</span>' +
      '<div class="qc-prog"><span class="bar"><i style="width:' + (arc.completeness || 0) + '%"></i></span><span class="pc">' + (arc.completeness || 0) + '%</span></div>' +
      '<span style="color:#7b8a9e;font-size:12px">缺少 ' + missCount + ' 个字段</span></div>';
    html += '<div class="pv2-upd-row">更新状态：最后更新 <b>' + E(arc.updatedAt || '—') + '</b>，已 <b style="color:' + (days != null && days > D.ARCHIVE_STALE_DAYS ? '#b06a00' : 'inherit') + '">' + (days == null ? '—' : days) + '</b> 天' +
      (days != null && days > D.ARCHIVE_STALE_DAYS ? ' ' + tagOf({ cls: 'warn', label: '预警', auto: true, rule: '健康档案超过 ' + D.ARCHIVE_STALE_DAYS + ' 天未更新生成预警，提示补充信息' }) + ' 已 ' + days + ' 天未更新（规定 ' + D.ARCHIVE_STALE_DAYS + ' 天）' : '') + '</div>';

    /* 结构校验：字段树 */
    var fieldsCtx = {};
    var grpNames = { basic: '基础信息', risk: '风险信息', screen: '筛查信息', contact: '联系信息' };
    var groupsOrder = [], gm = {};
    schema.forEach(function (f) {
      var g = String(f.path).split('.')[0];
      if (!gm[g]) { gm[g] = { key: g, fields: [] }; groupsOrder.push(g); }
      gm[g].fields.push(f);
    });
    var treeBody = '';
    groupsOrder.forEach(function (gk) {
      var rowsHtml = '';
      gm[gk].fields.forEach(function (f) {
        var val = getPath(d, f.path);
        var issues = issueMap[f.path] || [];
        var active = issues.filter(function (x) { return !x.resolvedAt; });
        var st = fieldStatus(issues, val);
        var problem = active.length > 0;
        if (ST.onlyBad && !problem) return;
        var iids = active.map(function (x) { return x.iid; });
        var subs = active.map(function (x) { return x.sub; }).filter(Boolean);
        var allSub = active.length > 0 && active.every(function (x) { return !!x.sub; });
        var key = editorKeyOf('sg', iids);
        var editingThis = ST.editor && ST.editor.kind === 'sg' && !ST.editor.merged && ST.editor.path === f.path;
        fieldsCtx[f.path] = { label: f.label, path: f.path, iids: iids, objKey: obj.key, objId: arc.id };
        var cls = st.cls + (problem ? ' problem' : '');
        var row = '<div class="pv2-field ' + cls + '" data-path="' + E(f.path) + '">' +
          (problem ? '<input type="checkbox" class="fchk" data-pv2-fchk value="' + E(f.path) + '"' + (ST.arcSel[f.path] ? ' checked' : '') + '>' : '') +
          '<span class="fl">' + E(f.label) + (f.required ? '<em style="color:#c62828;font-style:normal">*</em>' : '') + '</span>' +
          '<span class="fp">' + E(f.path) + '</span>' +
          '<span class="fv" title="' + E(st.title) + '">' + E(val === undefined || val === null || val === '' ? '缺失' : (typeof val === 'object' ? JSON.stringify(val) : val)) + '</span>' +
          (st.st ? '<span class="fst">' + E(st.st) + '</span>' : '') + '<span class="fact">';
        if (problem) {
          if (allSub) row += tagOf({ cls: 'submitted', label: '已提交意见', auto: false, rule: '修改建议已提交，提交后只读' });
          else if (editingThis) row += '';
          else row += '<button class="btn btn-ghost btn-sm" data-pv2="open-sg-field" data-path="' + E(f.path) + '">提建议</button>';
        }
        row += '</span></div>';
        if (subs.length) row += '<div class="pv2-field-sub">' + subBlock(subs[0]) + '</div>';
        if (editingThis) row += '<div class="pv2-field-sub">' + editorHtml(key, 'sg') + '</div>';
        rowsHtml += row;
      });
      if (rowsHtml) treeBody += '<div class="pv2-grp"><div class="pv2-grp-t">' + E(gk) + '<span>' + E(grpNames[gk] || '') + '</span></div>' + rowsHtml + '</div>';
    });
    if (!treeBody) treeBody = '<div class="pv2-mnone" style="padding:14px 12px">' + (ST.onlyBad ? '所有字段均已通过结构校验（取消勾选可查看完整字段）' : '暂无字段') + '</div>';
    ARC_CTX = { objKey: obj.key, objId: arc.id, fields: fieldsCtx };

    var selN = Object.keys(ST.arcSel).filter(function (pth) { return ST.arcSel[pth] && fieldsCtx[pth]; }).length;
    html += '<div class="pv2-subh">结构校验（档案 JSON）</div>' +
      '<div class="pv2-tree">' +
      '<div class="pv2-tree-h">' +
      '<label><input type="checkbox" data-pv2="onlybad"' + (ST.onlyBad ? ' checked' : '') + '> 只看有问题的字段</label>' +
      '<span>已选 <b id="pv2SelN">' + selN + '</b> 个字段 <button class="btn btn-ghost btn-sm" data-pv2="open-sg-merged"' + (selN >= 2 ? '' : ' disabled') + '>合并写一条建议</button></span>' +
      '</div>' + treeBody + '</div>';
    if (ST.editor && ST.editor.kind === 'sg' && ST.editor.merged) {
      html += editorHtml(ST.editor.key, 'sg');
    }
    html += cmpTableHtml(arc, p);
    html += '</div></div>';
    return html;
  }
  function renderGroupsSection(A, p, groups, grpObjs, idx) {
    var conflicts = A.conflicts.filter(function (c) { return c.patientId === p.id; });
    var pair = {};
    conflicts.forEach(function (c) { pair[c.a.id] = 1; pair[c.b.id] = 1; });
    var html = '<div class="qc-card pv2-sec" id="pv2-sec-groups"><div class="hd"><span class="t">所属分组 <span class="sub">C4–C5 分组质控</span></span></div><div class="bd">';
    conflicts.forEach(function (c) {
      html += insightHtml('bad', '⚠', tagOf({ cls: 'warn', label: c.type, auto: true, rule: '同一患者不得同时落在互斥分组（高危 / 常规），也不得重复纳入同一定位分组' }),
        '患者同时在 <b>' + E(c.a.name) + '</b> 与 <b>' + E(c.b.name) + '</b>' + (c.reason ? ' — ' + E(c.reason) : ''));
    });
    if (!groups.length) {
      html += '<div class="pv2-mnone">未进入任何分组</div>';
    } else {
      groups.forEach(function (g) {
        var go = A.byKey['group:' + g.id];
        var isCf = !!pair[g.id];
        var related = go ? go.pending.filter(function (x) { return x.extra && x.extra.memberPid === p.id; }).length : 0;
        html += '<div class="pv2-gitem" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid ' + (isCf ? '#e6a7b0' : '#e3e9f0') + ';border-radius:8px;margin-bottom:8px;background:' + (isCf ? '#fff7f8' : '#fff') + '">' +
          '<a class="pv2-pname" data-pv2="open-group" data-id="' + E(g.id) + '" data-hl="' + E(p.id) + '" data-from="patient:' + E(p.id) + '">' + E(g.name) + '</a>' +
          '<span style="font-size:12px;color:#8494a8">' + E(g.id) + ' · ' + E(g.kind) + '组 · 成员 ' + ((g.members || []).length) + ' 人</span>' +
          (go ? tagOf(go.primary) : '') +
          (related ? '<span style="font-size:12px;color:#b42335;font-weight:600">本人相关待处理 ' + related + ' 项</span>' : '') +
          '<span style="margin-left:auto;font-size:12px;color:#6b7a90">条件：' + E(D.conditionText(g.condition)) + '</span>' +
          '</div>';
      });
    }
    html += '</div></div>';
    return html;
  }
  function renderPatient(A, p) {
    var pid = p.id;
    var idx = A.pidIndex[pid] || { groups: [] };
    var enr = idx.enroll, miss = idx.missing, arcObj = idx.archive, grpObjs = idx.groups || [];
    var arc = arcObj ? arcObj.raw : null;
    var groups = D.groupsOf(pid);
    var tags = D.patientTags(A, pid);
    var enrollObj = enr || miss;

    var gchips = groups.length ? groups.map(function (g) {
      var go = A.byKey['group:' + g.id];
      return '<a class="pv2-gchip" data-pv2="open-group" data-id="' + E(g.id) + '" data-hl="' + E(pid) + '" data-from="patient:' + E(pid) + '">' + E(g.name) + ' ' +
        (go ? tagOf(go.primary) : '') + '</a>';
    }).join('') : '<span style="color:#9aa7b8">未进入任何分组</span>';

    /* 顶部固定条（同 qc-head：标题 + 副标题 + 右侧按钮；sticky 吸顶） */
    var html = '<div class="qc-head pv2-dhead"><div>' +
      '<div class="t">患者 ' + E(pid) + ' ' + E(D.maskName(p.name)) +
      tags.map(tagOf).join('') + '</div>' +
      '<div class="s">' + E([p.sex, p.age != null ? p.age + '岁' : '', p.line ? p.line + '人群' : '', p.tumor ? p.tumor + '癌' : ''].filter(Boolean).join(' · ')) + '</div>' +
      '<div class="s">所属分组：' + gchips + '　|　' + syncInline() + '</div>' +
      '</div><div class="acts">' + locateHtml() + '<button class="btn btn-ghost btn-sm" data-pv2="back-todo">← 返回待办</button></div></div>';

    var nEnroll = enrollObj ? enrollObj.pending.length : 0;
    var nArchive = arcObj ? arcObj.pending.length : 0;
    var nGroup = 0;
    grpObjs.forEach(function (go) { go.pending.forEach(function (x) { if (x.extra && x.extra.memberPid === pid) nGroup++; }); });
    function cnt(n) {
      if (!n) return '<span class="cnt">0</span>';
      var circled = '①②③④⑤⑥⑦⑧⑨';
      return '<span class="cnt has">' + (n <= 9 ? circled.charAt(n - 1) : String(n)) + '</span>';
    }
    html += '<div class="pv2-detail">' +
      '<div class="pv2-anchors">' +
      '<a data-pv2="anchor" data-target="enroll">纳管 ' + cnt(nEnroll) + '</a>' +
      '<a data-pv2="anchor" data-target="archive">健康档案 ' + cnt(nArchive) + '</a>' +
      '<a data-pv2="anchor" data-target="groups">所属分组 ' + cnt(nGroup) + '</a>' +
      '</div><div class="pv2-dmain">';
    html += renderEnrollSection(enrollObj);
    html += renderArchiveSection(A, p, arc);
    html += renderGroupsSection(A, p, groups, grpObjs, idx);
    html += '</div></div>';
    return html;
  }

  /* ==================== 详情 · 分组视角 ==================== */
  function conflictIssueOf(A, c) {
    var go = A.byKey['group:' + c.a.id];
    if (!go) return null;
    return go.allIssues.filter(function (x) { return x.type === '分组矛盾' && x.extra && x.extra.memberPid === c.patientId; })[0] || null;
  }
  function defaultGroupTab(g, obj, condIssues, wrongIssues, missIssues, gcf) {
    if (ST.detail.tab) return ST.detail.tab;
    if (ST.detail.issue) {
      var xi = null;
      try { xi = (window.PGV2D.buildAll().issuesByIid || {})[ST.detail.issue]; } catch (e) {}
      if (xi) {
        if (xi.type === '成员误纳入' || xi.type === '成员漏纳入') return 'members';
        if (xi.type === '分组矛盾') return 'conflict';
        return 'cond';
      }
    }
    if (ST.detail.hl) {
      var hl = ST.detail.hl;
      if (wrongIssues.some(function (x) { return x.extra && x.extra.memberPid === hl; }) || missIssues.some(function (x) { return x.extra && x.extra.memberPid === hl; })) return 'members';
      if (gcf.some(function (c) { return c.patientId === hl; })) return 'conflict';
      return 'all';
    }
    if (condIssues.length) return 'cond';
    if (wrongIssues.length || missIssues.length) return 'members';
    if (gcf.length) return 'conflict';
    return 'all';
  }
  function conditionRulesHtml(g) {
    var cond = g.condition || { rules: [] };
    var rules = cond.rules || [];
    if (!rules.length) return '<div class="line">（未配置条件）</div>';
    return '<div class="line">' + rules.map(function (r) {
      var f = (D.FIELD_CN && D.FIELD_CN[r.field]) || r.field;
      var op = r.op === 'in' ? '属于' : r.op;
      var v = Array.isArray(r.value) ? r.value.join(' / ') : r.value;
      return '<div class="pv2-rulerow"><span>' + E(f) + '</span><span>' + E(op) + '</span><b>' + E(v) + '</b></div>';
    }).join('') + '</div>';
  }
  function stdLogicText(g) {
    if (g.kind === '高危') return '高危组应包含「风险分级=高」；筛查癌种、年龄、性别等过滤字段、运算符与阈值必须取合法值。';
    return '常规筛查组面向非高风险人群，高危人群不得纳入常规筛查组；过滤字段、运算符与阈值必须取合法值。';
  }
  function memberMeta(p) {
    return [p.tumor ? p.tumor + '癌' : '', p.risk ? '风险 ' + p.risk : '', p.age != null ? p.age + '岁' : '', p.sex || ''].filter(Boolean).join(' · ');
  }
  function renderGroup(A, g) {
    var obj = A.byKey['group:' + g.id];
    var issues = obj ? obj.allIssues : [];
    var condIssues = issues.filter(function (x) { return x.type === '条件逻辑' || x.type === '策略缺失'; });
    var wrongIssues = issues.filter(function (x) { return x.type === '成员误纳入'; });
    var missIssues = issues.filter(function (x) { return x.type === '成员漏纳入'; });
    var gcf = A.conflicts.filter(function (c) { return c.a.id === g.id || c.b.id === g.id; });
    var mem = g.members || [];
    var tab = defaultGroupTab(g, obj, condIssues, wrongIssues, missIssues, gcf);
    ST.detail.tab = tab;
    var tags = obj ? [obj.primary] : [];
    var high = g.state === '高风险';

    /* 顶部固定区（同 qc-head：标题 + 副标题 + 右侧按钮；sticky 吸顶） */
    var html = '<div class="qc-head pv2-dhead"><div>' +
      '<div class="t">分组 ' + E(g.id) + ' ' + E(g.name) +
      tags.map(tagOf).join('') + '</div>' +
      '<div class="s">' + E(g.kind + '组 · 成员 ' + mem.length + ' 人 · 准确率 ' + (obj && obj.accuracy != null ? obj.accuracy : (g.accuracy != null ? g.accuracy : '—')) + '%') +
      ' · 入组条件：<b style="color:#334155">' + E(D.conditionText(g.condition)) + '</b>　|　' + syncInline() + '</div>' +
      '<div class="s">干预策略：随访计划ID <b style="color:#334155">' + E(g.followupPlanId || '未关联') + '</b> · 科研邀请ID <b style="color:#334155">' + E(g.researchInviteId || '未关联') + '</b>' +
      (g.strategy ? ' · <b style="color:#334155">' + E(g.strategy) + '</b>' : '') + '</div>' +
      (high ? insightHtml('bad', '⚠', tagOf({ cls: 'high', label: '高风险', auto: true, rule: '分组存在严重逻辑错误或成员混乱，系统自动标记「高风险」并触发紧急审查' }),
        '⚙ 已触发紧急审查（' + E(D.fmtMDHM(g.reviewAt || '')) + '） · 审查状态：' + E(g.reviewNote || '已触发，待质控科复核')) : '') +
      '</div><div class="acts">' + locateHtml() + '<button class="btn btn-ghost btn-sm" data-pv2="back-todo">← 返回待办</button></div></div>';

    html += '<div class="qc-card pv2-sec"><div class="bd">';
    var tabs = [['cond', '条件问题', condIssues.length], ['members', '成员问题', wrongIssues.length + missIssues.length], ['conflict', '矛盾成员', gcf.length], ['all', '全部成员', mem.length]];
    html += '<div class="qc-tabs">' + tabs.map(function (t) {
      return '<button class="' + (tab === t[0] ? 'on' : '') + '" data-pv2="dtab" data-k="' + t[0] + '">' + t[1] + ' <i>（' + t[2] + '）</i></button>';
    }).join('') + '</div>';

    if (tab === 'cond') {
      var badLogic = condIssues.filter(function (x) { return x.type === '条件逻辑'; })[0];
      html += '<div class="pv2-cond2">' +
        '<div class="pv2-cond-box"><h5>当前条件</h5>' + conditionRulesHtml(g) +
        (badLogic ? '<div class="bad-line">⚠ ' + E(badLogic.title) + '</div>' : '') + '</div>' +
        '<div class="pv2-cond-box std"><h5>对照的临床逻辑</h5><div class="line">' + E(stdLogicText(g)) + '</div></div>' +
        '</div>';
      html += '<div class="pv2-subh">条件与策略问题（' + condIssues.length + '）</div>';
      html += condIssues.length
        ? condIssues.slice().sort(function (a, b) { return (rankIssue(a) - rankIssue(b)) || (a.idx - b.idx); })
          .map(function (x) { return issueRowHtml(x, 'sg', '针对：分组 ' + g.id + ' ' + g.name + ' · ' + x.type); }).join('')
        : '<div class="pv2-mnone">条件逻辑与策略配置未发现问题</div>';
    } else if (tab === 'members') {
      html += '<div class="pv2-mcols">';
      [['wrong', '误纳入', wrongIssues, '无误纳入成员'], ['miss', '漏纳入', missIssues, '无漏纳入成员']].forEach(function (col) {
        html += '<div class="pv2-mcol ' + col[0] + '"><h5><span>' + col[1] + '</span><span>' + col[2].length + ' 人</span></h5>';
        if (!col[2].length) html += '<div class="pv2-mnone" style="padding:12px 10px">' + col[3] + '</div>';
        col[2].forEach(function (x) {
          var pid = x.extra.memberPid;
          var p = D.patientOf(pid) || {};
          html += '<div class="pv2-mitem' + (ST.detail.hl === pid ? ' hl' : '') + '" data-member="' + E(pid) + '">' +
            '<div class="top"><a class="pv2-pname" data-pv2="open-patient" data-id="' + E(pid) + '" data-from="group:' + E(g.id) + '">患者 ' + E(pid) + ' ' + E(D.maskName(p.name)) + '</a>' +
            '<span class="mt">' + E(memberMeta(p)) + '</span></div>' +
            '<div class="rs">' + E(x.title) + '</div>' +
            '<div class="act">' + issueActionsHtml(x, 'sg', '针对：患者 ' + pid + ' ' + D.maskName(p.name) + ' · ' + x.type) + '</div>' +
            '</div>';
        });
        html += '</div>';
      });
      html += '</div>';
    } else if (tab === 'conflict') {
      if (!gcf.length) html += '<div class="pv2-mnone">无矛盾成员</div>';
      else html += gcf.map(function (c) {
        var pid = c.patientId;
        var p = D.patientOf(pid) || {};
        var cIssue = conflictIssueOf(A, c);
        var btn = cIssue ? issueActionsHtml(cIssue, 'sg', '针对：患者 ' + pid + ' ' + D.maskName(p.name) + '（' + c.a.name + ' / ' + c.b.name + '）') : '';
        return '<div class="pv2-mitem' + (ST.detail.hl === pid ? ' hl' : '') + '" data-member="' + E(pid) + '">' +
          '<div class="top"><a class="pv2-pname" data-pv2="open-patient" data-id="' + E(pid) + '" data-from="group:' + E(g.id) + '">患者 ' + E(pid) + ' ' + E(D.maskName(p.name)) + '</a>' +
          tagOf({ cls: 'warn', label: c.type, auto: true, rule: '同一患者不得同时落在互斥分组或重复纳入同一定位分组' }) + '</div>' +
          '<div class="rs">患者 → <b>' + E(c.a.name) + '</b>（' + E(c.a.id) + '） / <b>' + E(c.b.name) + '</b>（' + E(c.b.id) + '）' + (c.reason ? ' — ' + E(c.reason) : '') + '</div>' +
          (btn ? '<div class="act">' + btn + '</div>' : '') +
          '</div>';
      }).join('');
    } else {
      var wrongPids = {}, conflictMap = {};
      wrongIssues.forEach(function (x) { wrongPids[x.extra.memberPid] = x; });
      gcf.forEach(function (c) { (conflictMap[c.patientId] = conflictMap[c.patientId] || []).push(c); });
      var sorted = mem.slice().sort(function (a, b) {
        var ra = wrongPids[a] ? 0 : (conflictMap[a] ? 1 : 2), rb = wrongPids[b] ? 0 : (conflictMap[b] ? 1 : 2);
        return ra - rb;
      });
      if (!sorted.length) html += '<div class="pv2-mnone">该分组暂无成员</div>';
      sorted.forEach(function (pid) {
        var p = D.patientOf(pid) || {};
        var w = wrongPids[pid];
        var cf = conflictMap[pid] && conflictMap[pid][0];
        var stTag;
        if (w) stTag = tagOf({ cls: 'rectify', label: '误纳入', auto: true, rule: '在组患者须满足分组条件，不满足判「误纳入」' });
        else if (cf) stTag = tagOf({ cls: 'warn', label: cf.type, auto: true, rule: '同一患者不得同时落在互斥分组或重复纳入同一定位分组' });
        else stTag = '<span class="badge wb-badge wb-badge--soft badge-neutral" style="cursor:default">正常</span>';
        var btn = '';
        if (w) btn = issueActionsHtml(w, 'sg', '针对：患者 ' + pid + ' ' + D.maskName(p.name) + ' · 成员误纳入');
        else if (cf) {
          var ci = conflictIssueOf(A, cf);
          if (ci) btn = issueActionsHtml(ci, 'sg', '针对：患者 ' + pid + ' ' + D.maskName(p.name) + '（' + cf.a.name + ' / ' + cf.b.name + '）');
        }
        var actInline = '', actBelow = '';
        if (btn) {
          if (btn.indexOf('pv2-sub') === 0 || btn.indexOf('pv2-editor') === 0) actBelow = '<div style="padding:0 10px 8px 10px">' + btn + '</div>';
          else actInline = btn;
        }
        html += '<div class="pv2-allrow' + (ST.detail.hl === pid ? ' hl' : '') + '" data-member="' + E(pid) + '">' +
          '<a class="pv2-pname" data-pv2="open-patient" data-id="' + E(pid) + '" data-from="group:' + E(g.id) + '">患者 ' + E(pid) + ' ' + E(D.maskName(p.name)) + '</a>' +
          '<span class="pid">' + E(memberMeta(p)) + '</span>' + stTag +
          '<span class="act">' + actInline + '</span></div>' + actBelow;
      });
    }
    html += '</div></div>';
    return html;
  }

  /* ==================== 详情分发 ==================== */
  function notFound(kind, id) {
    return '<div class="qc-card"><div class="qc-empty"><b>未找到该' + kind + '（' + E(id) + '）</b><span>请检查编号是否正确，或回到待办列表重新进入</span>' +
      '<div style="margin-top:12px"><button class="btn btn-primary btn-sm" data-pv2="tab-todo">返回待办</button></div></div></div>';
  }
  function renderDetailPage() {
    var d = ST.detail;
    if (d.view === 'patient') {
      var p = D.patientOf(d.id);
      if (!p) return notFound('患者', d.id);
      var A = D.buildAll();
      return renderPatient(A, p);
    }
    var g = D.findGroup(d.id);
    if (!g) return notFound('分组', d.id);
    var A2 = D.buildAll();
    return renderGroup(A2, g);
  }

  /* ==================== 统计与导出 ==================== */
  function renderStatsSkeleton() {
    return '<div class="qc-kpis g3">' + [0, 1, 2].map(function () { return '<div class="pv2-skel" style="height:96px"></div>'; }).join('') + '</div>' +
      '<div class="qc-card"><div class="pv2-skel" style="height:44px;border-radius:0"></div><div class="pv2-skel" style="height:150px;margin:14px 16px"></div></div>' +
      '<div class="qc-card"><div class="pv2-skel" style="height:44px;border-radius:0"></div><div class="pv2-skel" style="height:260px;border-radius:0"></div></div>';
  }
  function renderStatsPage() {
    var s = ST.stats;
    var rlabel = (D.RANGES[s.range] || {}).label || '';
    var html = '<div class="qc-filter pv2-filter pv2-stattop" style="--qc-fcols:2">' +
      '<div class="fg"><label>质控对象</label><div class="qc-seg pv2-seg">' + [['enroll', '纳管'], ['archive', '档案'], ['group', '分组']].map(function (t) {
        return '<button class="' + (s.tab === t[0] ? 'on' : '') + '" data-pv2="stab" data-k="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="fg"><label>时间范围</label><select data-pv2-sel="range">' +
      ['7', '30', '90', 'all'].map(function (k) {
        return '<option value="' + k + '"' + (s.range === k ? ' selected' : '') + '>' + D.RANGES[k].label + '</option>';
      }).join('') + '</select></div>' +
      '<div class="acts"><span class="pv2-lite">质控日期落在「' + E(rlabel) + '」区间内，问题项按出现次数统计</span>' +
      '<button class="btn btn-primary btn-sm" data-pv2="open-export"' + (ST.exporting ? ' disabled' : '') + '>' + (ST.exporting ? '生成中…' : '导出 ⤓') + '</button></div></div>';
    if (ST.statsLoading) return html + renderStatsSkeleton();

    var A = D.buildAll();
    var m = D.statsModel(A, s);

    /* 指标卡：同 qcUI.kpis（.qc-kpis.g3 / .qc-kpi） */
    var toneMap = { warn: 'warn', bad: 'bad', info: 'info', up: 'up', ok: 'up', good: 'up' };
    html += '<div class="qc-kpis g3">' + m.metrics.map(function (x) {
      var on = '';
      if (x.action === 'all' && !m.problem) on = ' on';
      if (x.action && x.action.indexOf('problem:') === 0 && m.problem === x.action.slice(8)) on = ' on';
      var tone = toneMap[x.tone] || '';
      return '<div class="qc-kpi' + (x.action ? ' click' : '') + on + '"' + (x.action ? ' data-pv2="kpi" data-action="' + E(x.action) + '"' : '') + '>' +
        '<div class="l">' + E(x.l) + '<i class="pv2-info" title="口径待确认">i</i></div>' +
        '<div class="v ' + tone + '">' + x.v + (x.unit ? '<em>' + E(x.unit) + '</em>' : '') + '</div>' +
        '<div class="m">' + E(x.m) + '</div></div>';
    }).join('') + '</div>';

    /* 问题类型分布图（.qc-card 包裹） */
    var maxN = m.dist.reduce(function (mx, d) { return Math.max(mx, d.n); }, 0) || 1;
    html += '<div class="qc-card"><div class="hd"><span class="t">问题类型分布<span class="sub">点击某一类，下方明细只看这一类</span></span></div><div class="bd">';
    if (!m.dist.length) html += '<div class="pv2-mnone">当前时间范围内没有发现问题</div>';
    else html += '<div class="pv2-bars">' + m.dist.map(function (d) {
      return '<div class="pv2-bar-row' + (m.problem === d.type ? ' on' : '') + '" data-pv2="dist" data-type="' + E(d.type) + '">' +
        '<span class="pv2-bar-lb" title="' + E(d.type) + '">' + E(d.type) + '</span>' +
        '<span class="pv2-bar-tr"><i class="pv2-bar-fi" style="width:' + Math.max(2, Math.round(100 * d.n / maxN)) + '%"></i></span>' +
        '<span class="pv2-bar-n">' + d.n + '</span></div>';
    }).join('') + '</div>';
    html += '</div></div>';

    /* 明细：.qc-card（hd 带钻取 chip 与「去待办」）+ .qc-tw + table.qc-tbl + .qc-foot */
    var headers = D.detailHeaders(s.tab);
    html += '<div class="qc-card"><div class="hd"><span class="t">质控明细<span class="sub">共 ' + m.rows.length + ' 条 / ' + m.rowIssueCount + ' 个问题项</span></span>' +
      '<span class="tools">' +
      (m.problem ? '<span class="qc-tag pv2-chip">问题类型：' + E(m.problem) + '<i data-pv2="clear-problem">✕</i></span>' : '') +
      (m.todoN > 0 ? '<button class="qc-link" data-pv2="goto-todo">去待办处理这 ' + m.todoN + ' 条 →</button>' : '<span class="pv2-lite">待办中暂无待处理事项</span>') +
      '</span></div><div class="bd flush"><div class="qc-tw"><table class="qc-tbl"><thead><tr>' +
      headers.map(function (h) { return '<th>' + E(h) + '</th>'; }).join('') + '<th class="act">操作</th></tr></thead><tbody>';
    if (!m.rows.length) {
      html += '<tr><td colspan="' + (headers.length + 1) + '"><div class="qc-empty">当前筛选条件下没有明细</div></td></tr>';
    } else {
      m.rows.forEach(function (o) {
        var cells = D.detailRow(o);
        var view = o.objType === 'group' ? 'group' : 'patient';
        var id = o.objType === 'group' ? o.objId : o.pid;
        html += '<tr class="pv2-row" data-pv2="open-row" data-view="' + view + '" data-id="' + E(id) + '" data-from="stats">' +
          cells.map(function (c) { return '<td>' + E(c == null ? '' : c) + '</td>'; }).join('') +
          '<td class="act"><span class="qc-link">查看 →</span></td></tr>';
      });
    }
    html += '</tbody></table></div></div>' +
      '<div class="qc-foot"><span>共 ' + m.rows.length + ' 条明细 / ' + m.rowIssueCount + ' 个问题项</span><span></span></div></div>';
    return html;
  }

  /* ==================== 导出弹窗（遮罩自有，弹窗体复用 .qc-modal） ==================== */
  function renderModal() {
    if (!ST.exportModal) return '';
    var mm = ST.exportModal;
    if (mm.failed) {
      return '<div class="pv2-mask" data-pv2-mask="1"><div class="qc-modal"><div class="hd"><span class="t">导出失败</span><button class="x" data-pv2="close-export" aria-label="关闭">×</button></div>' +
        '<div class="bd"><p>' + E(mm.msg || '生成文件时发生错误，请重试') + '</p></div>' +
        '<div class="ft"><button class="btn btn-ghost btn-sm" data-pv2="close-export">取消</button><button class="btn btn-primary btn-sm" data-pv2="do-export">重试</button></div></div></div>';
    }
    return '<div class="pv2-mask" data-pv2-mask="1"><div class="qc-modal"><div class="hd"><span class="t">确认导出</span><button class="x" data-pv2="close-export" aria-label="关闭">×</button></div>' +
      '<div class="bd"><p>将导出：<b>' + E(mm.title) + '</b>，共 <b>' + mm.rows + '</b> 条明细 + 统计汇总</p>' +
      '<p class="lite">文件名：' + E(mm.fileName) + '<br>工作簿包含两个工作表：统计汇总、明细</p></div>' +
      '<div class="ft"><button class="btn btn-ghost btn-sm" data-pv2="close-export">取消</button><button class="btn btn-primary btn-sm" data-pv2="do-export">确认导出</button></div></div></div>';
  }

  /* ==================== 绘制 ==================== */
  function paint() {
    var pc = document.getElementById('pageContainer');
    if (!pc) return;
    var body = ST.page === 'todo' ? renderTodoPage() : (ST.page === 'stats' ? renderStatsPage() : renderDetailPage());
    pc.innerHTML = '<div class="qc-page pv2-page">' + renderPageHead() + renderTabs() + body + renderModal() + '</div>';
    try { setActiveMenu('pgv2-todo'); } catch (e) {}
    try { updateBreadcrumb('pgv2-todo', breadcrumbExtra()); } catch (e2) {}
    /* 外部通过 navigateTo('pgv2-stats'…') 直达时，app 原生逻辑会用未知 id 重写面包屑（只剩「首页」），下一拍补回 */
    setTimeout(function () {
      try {
        var c = document.getElementById('pageContainer');
        if (c && c.querySelector('.pv2-page')) updateBreadcrumb('pgv2-todo', breadcrumbExtra());
      } catch (e3) {}
    }, 0);
  }
  function afterPaint() {
    var pc = document.getElementById('pageContainer');
    if (!pc) return;
    if (ST.page === 'todo') {
      if (ST.todoLoading) {
        clearTimeout(ST.todoTimer);
        ST.todoTimer = setTimeout(function () { ST.todoLoading = false; refresh(true); }, 220);
        return;
      }
      if (ST.todo.status === 'pending') {
        Object.keys(ST.todoJust).forEach(function (key) {
          if (Date.now() - ST.todoJust[key].at > 180000) { delete ST.todoJust[key]; return; }
          var card = pc.querySelector('.pv2-row[data-obj="' + cssq(key) + '"]');
          if (card && card.classList.contains('is-just')) {
            (function (c, k) {
              setTimeout(function () {
                if (!c.parentNode) return;
                c.classList.add('fade');
                setTimeout(function () { if (ST.todoJust[k]) { delete ST.todoJust[k]; refresh(true); } }, 420);
              }, 500);
            })(card, key);
          } else if (!card) {
            delete ST.todoJust[key];
          }
        });
      }
      return;
    }
    if (ST.page === 'stats') return;
    if (ST.page === 'detail') {
      var target = null;
      if (ST.detail.issue) {
        var issues = pc.querySelectorAll('.pv2-issue[data-iid="' + cssq(ST.detail.issue) + '"]');
        for (var i = 0; i < issues.length; i++) { issues[i].classList.add('hl'); target = target || issues[i]; }
      }
      if (!target && ST.detail.hl) {
        var mem = pc.querySelectorAll('.pv2-mitem[data-member="' + cssq(ST.detail.hl) + '"], .pv2-allrow[data-member="' + cssq(ST.detail.hl) + '"]');
        if (mem.length) { mem[0].classList.add('hl'); target = mem[0]; }
      }
      if (!target && ST.detail.anchor) target = pc.querySelector('#pv2-sec-' + ST.detail.anchor);
      if (target && !ST.detail.scrolled) {
        ST.detail.scrolled = true;
        try { if (target.scrollIntoView) target.scrollIntoView({ block: 'center' }); } catch (e) {}
      }
    }
  }
  function cssq(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
  function refresh(keepScroll) {
    var top = 0;
    try { top = scroller().scrollTop || 0; } catch (e) {}
    paint();
    if (keepScroll) { try { scroller().scrollTop = top; } catch (e2) {} }
    afterPaint();
  }
  function renderPageFor(id) {
    saveScroll(ST.curId);
    var wasPage = ST.page;
    applyId(id);
    if (ST.page === 'todo' && wasPage !== 'todo') ST.todoLoading = true;
    paint();
    restoreScroll(ST.curId);
    afterPaint();
  }
  function go(id) {
    saveScroll(ST.curId);
    var wasPage = ST.page;
    writeUrl(id, true);
    applyId(id);
    if (ST.page === 'todo' && wasPage !== 'todo') ST.todoLoading = true;
    paint();
    restoreScroll(ST.curId);
    afterPaint();
  }

  /* ==================== 离开确认 ==================== */
  function isDirty() {
    if (ST.page !== 'detail') return false;
    return Object.keys(ST.drafts).some(function (k) { return (ST.drafts[k] || '').trim() !== ''; });
  }
  function discardDrafts() {
    ST.drafts = {}; ST.suggOwner = {}; ST.submitErr = {}; ST.submitting = {}; ST.editor = null;
  }
  function navGuard(fn) {
    if (isDirty()) {
      if (typeof showConfirm === 'function') {
        showConfirm('未提交的意见', '有未提交的意见，确定离开吗？', function () { discardDrafts(); fn(); });
      } else if (window.confirm && window.confirm('有未提交的意见，确定离开吗？')) {
        discardDrafts(); fn();
      }
      return;
    }
    fn();
  }

  /* ==================== 定位框 ==================== */
  function doLocate(raw) {
    var q = String(raw || '').trim().toUpperCase();
    var errEl = document.getElementById('pv2LocErr');
    if (!q) { ST.locErr = '请输入患者ID或分组ID'; if (errEl) errEl.textContent = ST.locErr; return; }
    var isPatient = false, isGroup = false;
    try { isPatient = !!D.patientOf(q); } catch (e) {}
    try { isGroup = !!D.findGroup(q); } catch (e2) {}
    if (!isPatient && !isGroup) {
      ST.locErr = '未找到该患者/分组';
      if (errEl) errEl.textContent = ST.locErr;
      else {
        var wrap = document.querySelector('.pv2-loc');
        if (wrap) { var d = document.createElement('div'); d.className = 'pv2-loc-err'; d.id = 'pv2LocErr'; d.textContent = ST.locErr; wrap.appendChild(d); }
      }
      return;
    }
    ST.locErr = '';
    if (errEl && errEl.parentNode) errEl.parentNode.removeChild(errEl);
    navGuard(function () {
      var target = isPatient
        ? makeId('pgv2-detail|patient|' + q, { from: 'loc' })
        : makeId('pgv2-detail|group|' + q, { from: 'loc' });
      go(target);
    });
  }

  /* ==================== 提交意见 / 修改建议 ==================== */
  function openEditor(cfg) {
    var iids = (cfg.iids || []).filter(Boolean);
    if (!iids.length) return;
    var key = editorKeyOf(cfg.kind, iids);
    ST.submitErr[key] = '';
    ST.editor = { kind: cfg.kind, key: key, iids: iids, objKey: cfg.objKey || '', label: cfg.label || '', merged: !!cfg.merged, path: cfg.path || '' };
    refresh(true);
  }
  function handleSubmitEditor(key) {
    var ed = ST.editor;
    if (!ed || ed.key !== key || ST.submitting[key]) return;
    var kind = ed.kind;
    var text = (ST.drafts[key] || '').trim();
    if (!text) { ST.submitErr[key] = '请填写内容'; refresh(true); return; }
    if (kind === 'sg' && !(ST.suggOwner[key] || '').trim()) { ST.submitErr[key] = '请选择责任人'; refresh(true); return; }
    ST.submitting[key] = true;
    ST.submitErr[key] = '';
    refresh(true);
    setTimeout(function () {
      var res;
      if (PGV2._failNextSubmit) {
        PGV2._failNextSubmit = false;
        res = { ok: false, msg: '提交失败，请重试' };
      } else if (kind === 'op') {
        res = D.submitOpinion(ed.iids[0], text, D.OPERATOR);
      } else {
        res = D.submitSuggestion(key, ed.iids, text, ST.suggOwner[key], D.OPERATOR);
      }
      delete ST.submitting[key];
      if (res.ok) {
        delete ST.drafts[key]; delete ST.suggOwner[key]; delete ST.submitErr[key];
        ST.editor = null;
        if (ed.objKey) ST.todoJust[ed.objKey] = { at: Date.now() };
        if (typeof toast === 'function') toast(res.msg + ' · 意见已提交');
        refresh(true);
      } else {
        ST.submitErr[key] = res.msg || '提交失败，请重试';
        refresh(true);
      }
    }, 380);
  }

  /* ==================== 导出 ==================== */
  function openExportModal() {
    if (ST.exporting) return;
    var A = D.buildAll();
    var m = D.statsModel(A, ST.stats);
    var ex = D.exportData(A, ST.stats);
    ST.exportJob = { tab: ST.stats.tab, range: ST.stats.range, problem: ST.stats.problem };
    ST.exportModal = {
      title: D.OBJ_TYPES[ST.stats.tab].tabLabel + ' · ' + m.rangeLabel + (m.problem ? ' · 问题类型=' + m.problem : ''),
      rows: ex.model.rows.length,
      fileName: ex.fileName
    };
    refresh(true);
  }
  function doExport() {
    if (ST.exporting) return;
    var job = ST.exportJob || { tab: ST.stats.tab, range: ST.stats.range, problem: ST.stats.problem };
    ST.exportModal = null;
    ST.exporting = true;
    refresh(true);
    clearTimeout(ST.exportTimer);
    ST.exportTimer = setTimeout(function () {
      try {
        if (PGV2._failNextExport) { PGV2._failNextExport = false; throw new Error('文件生成失败（模拟）'); }
        var A = D.buildAll();
        var ex = D.exportData(A, job);
        var bytes = D.xlsxBytes(ex.sheets);
        D.downloadBytes(ex.fileName, bytes);
        ST.exporting = false;
        if (typeof toast === 'function') toast('已导出：' + ex.fileName);
        refresh(true);
      } catch (err) {
        ST.exporting = false;
        ST.exportModal = { failed: true, msg: '导出失败：' + ((err && err.message) || '生成文件失败，请重试') + '，可点击重试' };
        refresh(true);
      }
    }, 650);
  }

  /* ==================== 统计联动 ==================== */
  function syncTodoUrl() { ST.curId = todoIdFromState(); writeUrl(ST.curId, false); }
  function syncStatsUrl() { ST.curId = statsIdFromState(); writeUrl(ST.curId, false); }
  function startStatsLoading() {
    ST.statsLoading = true;
    refresh(true);
    clearTimeout(ST.statsTimer);
    ST.statsTimer = setTimeout(function () { ST.statsLoading = false; refresh(true); }, 220);
  }
  function syncDetailUrl() {
    ST.curId = detailIdFromState();
    writeUrl(ST.curId, false);
  }

  /* ==================== 事件委托 ==================== */
  function findActionEl(t) {
    var el = t;
    while (el && el !== document) {
      if (el.getAttribute && el.getAttribute('data-pv2')) return el;
      el = el.parentNode;
    }
    return null;
  }
  function onClick(e) {
    if (e.target && e.target.classList && e.target.classList.contains('pv2-mask')) {
      if (!ST.exporting) { ST.exportModal = null; refresh(true); }
      return;
    }
    var el = findActionEl(e.target);
    if (!el) return;
    var act = el.getAttribute('data-pv2');
    var d = el.dataset || {};

    if (act === 'do-locate') {
      var locInp = document.getElementById('pv2Loc');
      doLocate(locInp ? locInp.value : '');
      return;
    }
    if (act === 'tab-todo' || act === 'back-todo') {
      navGuard(function () { go(todoIdFromState()); });
      return;
    }
    if (act === 'tab-detail') {
      if (!ST.lastDetail) {
        if (typeof toast === 'function') toast('请从待办卡片、搜索框或统计明细进入详情', 'error');
        var loc = document.getElementById('pv2Loc');
        if (loc) loc.focus();
        return;
      }
      if (ST.page === 'detail') return;
      navGuard(function () {
        var ld = ST.lastDetail;
        go(ld.view === 'patient' ? makeId('pgv2-detail|patient|' + ld.id, { from: 'last' }) : makeId('pgv2-detail|group|' + ld.id, { from: 'last' }));
      });
      return;
    }
    if (act === 'tab-stats') {
      if (ST.page === 'stats') return;
      navGuard(function () { go(statsIdFromState()); });
      return;
    }
    if (act === 'toggle-bucket') {
      var k = d.k;
      var cur = ST.todo.open[k];
      var res = D.todoGroups(D.buildAll(), ST.todo, ST.todoJust);
      var grp = res.groups.filter(function (g) { return g.k === k; })[0];
      var open = cur === undefined ? (grp && grp.items.length > 0 && k !== 'pending') : !!cur;
      ST.todo.open[k] = !open;
      refresh(true);
      return;
    }
    if (act === 'clear-filter') {
      var ck = d.k;
      if (ck === 'obj') { ST.todo.obj = ''; if (ST.todo.problem && D.TYPE_DOMAIN[ST.todo.problem] && false) ST.todo.problem = ''; }
      else if (ck === 'problem') ST.todo.problem = '';
      else if (ck === 'range') ST.todo.range = '';
      if (ST.todo.obj && ST.todo.problem && D.TYPE_DOMAIN[ST.todo.problem] !== ST.todo.obj) ST.todo.problem = '';
      syncTodoUrl(); refresh(true);
      return;
    }
    if (act === 'apply-filter') { refresh(true); return; }
    if (act === 'clear-all-filters' || act === 'clear-empty') {
      ST.todo.obj = ''; ST.todo.problem = ''; ST.todo.range = '';
      syncTodoUrl(); refresh(true);
      return;
    }
    if (act === 'open-card') {
      var view = d.view, oid = d.id, iid = d.iid || '';
      navGuard(function () {
        var base = 'pgv2-detail|' + view + '|' + oid;
        go(makeId(base, { issue: iid, from: d.from || '', tab: view === 'group' ? (d.tab || '') : '' }));
      });
      return;
    }
    if (act === 'open-patient') {
      var pid = d.id;
      navGuard(function () { go(makeId('pgv2-detail|patient|' + pid, { from: d.from || '' })); });
      return;
    }
    if (act === 'open-group') {
      var gid = d.id;
      navGuard(function () { go(makeId('pgv2-detail|group|' + gid, { hl: d.hl || '', from: d.from || '' })); });
      return;
    }
    if (act === 'open-row') {
      navGuard(function () {
        var base = 'pgv2-detail|' + (d.view === 'group' ? 'group' : 'patient') + '|' + d.id;
        go(makeId(base, { from: 'stats' }));
      });
      return;
    }
    if (act === 'dtab') {
      ST.detail.tab = d.k;
      ST.detail.issue = '';
      ST.detail.scrolled = true;
      syncDetailUrl();
      refresh(true);
      return;
    }
    if (act === 'anchor') {
      var sec = document.getElementById('pv2-sec-' + d.target);
      if (sec) {
        try { if (sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e3) {}
      }
      return;
    }
    if (act === 'open-editor') {
      var mode = d.kind === 'op' ? 'op' : 'sg';
      var iid2 = d.iid;
      var A0 = D.buildAll();
      var xi = A0.issuesByIid[iid2];
      if (!xi) return;
      openEditor({ kind: mode, iids: [iid2], objKey: xi.objKey, label: d.label || '' });
      return;
    }
    if (act === 'open-sg-field') {
      if (!ARC_CTX) return;
      var fc = ARC_CTX.fields[d.path];
      if (!fc || !fc.iids.length) return;
      openEditor({ kind: 'sg', iids: fc.iids, objKey: ARC_CTX.objKey, path: d.path, label: '针对：健康档案 ' + ARC_CTX.objId + ' · ' + fc.label + '（' + fc.path + '）' });
      return;
    }
    if (act === 'open-sg-merged') {
      if (!ARC_CTX) return;
      var iids = [], labels = [];
      Object.keys(ARC_CTX.fields).forEach(function (pth) {
        if (!ST.arcSel[pth]) return;
        var f0 = ARC_CTX.fields[pth];
        if (!f0.iids.length) return;
        labels.push(f0.label);
        f0.iids.forEach(function (x) { if (iids.indexOf(x) < 0) iids.push(x); });
      });
      if (iids.length < 2 || labels.length < 2) { if (typeof toast === 'function') toast('请先勾选至少 2 个字段', 'error'); return; }
      openEditor({ kind: 'sg', iids: iids, objKey: ARC_CTX.objKey, merged: true, label: '针对：健康档案 ' + ARC_CTX.objId + ' · ' + labels.join('、') + '（合并建议）' });
      return;
    }
    if (act === 'cancel-editor') {
      if (!ST.editor) return;
      var ek = ST.editor.key;
      delete ST.drafts[ek]; delete ST.suggOwner[ek]; delete ST.submitErr[ek];
      ST.editor = null;
      refresh(true);
      return;
    }
    if (act === 'submit-editor') {
      handleSubmitEditor(el.getAttribute('data-key') || '');
      return;
    }
    if (act === 'stab') {
      ST.stats.tab = d.k;
      ST.stats.problem = '';
      syncStatsUrl();
      startStatsLoading();
      return;
    }
    if (act === 'kpi') {
      var action = d.action || '';
      if (action === 'all') ST.stats.problem = '';
      else if (action.indexOf('problem:') === 0) {
        var pt = action.slice(8);
        ST.stats.problem = ST.stats.problem === pt ? '' : pt;
      }
      syncStatsUrl(); refresh(true);
      return;
    }
    if (act === 'dist') {
      var ty = d.type || '';
      ST.stats.problem = ST.stats.problem === ty ? '' : ty;
      syncStatsUrl(); refresh(true);
      return;
    }
    if (act === 'clear-problem') {
      ST.stats.problem = '';
      syncStatsUrl(); refresh(true);
      return;
    }
    if (act === 'goto-todo') {
      navGuard(function () {
        go(makeId('pgv2-todo', { obj: ST.stats.tab, problem: ST.stats.problem, status: 'pending', range: ST.stats.range, from: 'stats' }));
      });
      return;
    }
    if (act === 'open-export') { openExportModal(); return; }
    if (act === 'close-export') {
      if (ST.exporting) return;
      ST.exportModal = null; refresh(true); return;
    }
    if (act === 'do-export') { doExport(); return; }
    if (act === 'reset-demo') {
      navGuard(function () {
        D.resetOverlay();
        ST.drafts = {}; ST.suggOwner = {}; ST.submitErr = {}; ST.editor = null; ST.todoJust = {}; ST.arcSel = {};
        refresh(true);
        if (typeof toast === 'function') toast('演示数据已重置');
      });
      return;
    }
    }
  function updateEditorButton(box, key) {
    if (!box) return;
    var btn = box.querySelector('[data-pv2="submit-editor"]');
    if (!btn) return;
    var kind = ST.editor && ST.editor.key === key ? ST.editor.kind : (key.indexOf('op:') === 0 ? 'op' : 'sg');
    btn.disabled = !!ST.submitting[key] || !canSubmitEditor(kind, key);
  }
  function onInput(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var key = el.getAttribute('data-pv2-input');
    if (!key) return;
    ST.drafts[key] = el.value;
    var box = el.closest ? el.closest('.pv2-editor') : null;
    if (box) {
      var c = box.querySelector('.cnt');
      if (c) c.textContent = el.value.length + '/500';
      updateEditorButton(box, key);
      if (ST.submitErr[key]) {
        delete ST.submitErr[key];
        var er = box.querySelector('.pv2-err');
        if (er) er.parentNode.removeChild(er);
      }
    }
  }
  function updateMergedUi() {
    var n = 0;
    if (ARC_CTX) Object.keys(ARC_CTX.fields).forEach(function (pth) { if (ST.arcSel[pth] && ARC_CTX.fields[pth].iids.length) n++; });
    var nEl = document.getElementById('pv2SelN');
    if (nEl) nEl.textContent = String(n);
    var btn = document.querySelector('[data-pv2="open-sg-merged"]');
    if (btn) btn.disabled = n < 2;
  }
  function onChange(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var sel = el.getAttribute('data-pv2-sel');
    if (sel === 'obj') {
      ST.todo.obj = el.value;
      if (ST.todo.problem && D.TYPE_DOMAIN[ST.todo.problem] !== ST.todo.obj) ST.todo.problem = '';
      syncTodoUrl(); refresh(true);
      return;
    }
    if (sel === 'problem') { ST.todo.problem = el.value; syncTodoUrl(); refresh(true); return; }
    if (sel === 'status') { ST.todo.status = el.value; syncTodoUrl(); refresh(true); return; }
    if (sel === 'range') { ST.stats.range = el.value; syncStatsUrl(); startStatsLoading(); return; }
    var ownerKey = el.getAttribute('data-pv2-owner');
    if (ownerKey) {
      ST.suggOwner[ownerKey] = el.value;
      var box = el.closest ? el.closest('.pv2-editor') : null;
      updateEditorButton(box, ownerKey);
      return;
    }
    if (el.hasAttribute && el.hasAttribute('data-pv2-fchk')) {
      var chkPath = el.value;
      if (el.checked) ST.arcSel[chkPath] = 1; else delete ST.arcSel[chkPath];
      updateMergedUi();
      return;
    }
    if (el.getAttribute('data-pv2') === 'onlybad') {
      ST.onlyBad = !!el.checked;
      refresh(true);
      return;
    }
  }
  function onKeydown(e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'pv2Loc') {
      e.preventDefault();
      doLocate(e.target.value);
    }
  }
  window.addEventListener('hashchange', function () {
    var h = String(location.hash || '').slice(1);
    if (!h) return;
    try { h = decodeURIComponent(h); } catch (e) {}
    if (!isPv2Id(h)) return;
    var p = parseId(h);
    var canonical = h;
    if (isDirty()) {
      var target = h;
      try { history.pushState({ pv2: 1 }, '', '#' + ST.curId); } catch (e1) {}
      if (typeof showConfirm === 'function') {
        showConfirm('未提交的意见', '有未提交的意见，确定离开吗？', function () { discardDrafts(); go(target); });
      }
      return;
    }
    saveScroll(ST.curId);
    applyId(canonical);
    paint();
    restoreScroll(ST.curId);
    afterPaint();
  });
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeydown);

  /* ==================== 接入 app.html 的 renderPage / navigateTo ==================== */
  var origRender = window.renderPage;
  window.renderPage = function (id) {
    if (isPv2Id(id)) {
      renderPageFor(id);
      writeUrl(ST.curId, false);
      return true;
    }
    return origRender.apply(this, arguments);
  };
  var origNavigate = window.navigateTo;
  if (typeof origNavigate === 'function') {
    window.navigateTo = function (id) {
      if (id === 'pgv2-todo' && ST.page === 'detail' && isDirty()) {
        showConfirm('未提交的意见', '有未提交的意见，确定离开吗？', function () {
          discardDrafts();
          ST.page = 'todo';
          origNavigate.apply(this, arguments);
        });
        return;
      }
      return origNavigate.apply(this, arguments);
    };
  }

  PGV2.state = ST;
  PGV2.go = go;
  PGV2.refresh = refresh;
  PGV2.locate = doLocate;
  PGV2.reset = function () { D.resetOverlay(); ST.drafts = {}; ST.suggOwner = {}; ST.submitErr = {}; ST.editor = null; ST.todoJust = {}; ST.arcSel = {}; refresh(true); };
  PGV2._failNextExport = false;
  PGV2._failNextSubmit = false;
  window.PGV2 = PGV2;
})();