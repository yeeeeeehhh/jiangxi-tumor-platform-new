/* ============================================================================
 * course-qc.js — 专病病程质控 · 渲染层（window.DCQ）
 *
 * 两个下级菜单：dcq-course 病程记录 / dcq-template 模板配置
 * （原页内 tabs 已移除；dcq-workbench 仅作父级兼容 id → dcq-course）
 * 隐藏详情页：dcq-case|<病程ID>（菜单不占位）
 *
 * 21 个功能点入口：
 *   页签① 病程记录 D1 完整性校验 / D2 质量评分 / D3 查询详情 / D4 导出待质控 /
 *          D5 并发症合理性 / D6 标记重审
 *   页签② 模板配置 T1 新建癌种模板 / T2 动态字段规则 / T3 默认值规则 /
 *          T4 启用停用 / T5 模板详情 / T6 导出清单 / T7 复制新版本
 *   关联索引 R1~R8 收进详情页最后的「09 关联数据核验」区块（不再单设页签）。
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.DCQD, U = window.qcUI, E = D.esc;

  /* ==================== 样式（dcq- 前缀隔离） ====================
     刻意不加 #pageContainer 限定：弹窗由 qcUI.modal 挂在 document.body 上，
     加了限定后弹窗里的表单/问题清单/关联卡样式会全部失效（曾导致修正表单被压成一列错乱）。
     类名一律带 dcq- 前缀，不会串到其它模块。 */
  var CSS = [
    '.dcq-page{min-width:0}',
    '.dcq-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}',
    '.dcq-bar .acts{display:flex;gap:8px;flex-wrap:wrap}',
    '.dcq-hint{font-size:11.5px;color:#94a3b8;line-height:1.6}',
    /* 启停开关 */
    '.dcq-switch{position:relative;display:inline-block;width:38px;height:20px;flex:none;vertical-align:middle;cursor:pointer}',
    '.dcq-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:2}',
    '.dcq-switch i{position:absolute;inset:0;background:#cbd5e1;border-radius:20px;transition:.2s;pointer-events:none}',
    '.dcq-switch i:before{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;background:#fff;border-radius:50%;transition:.2s}',
    '.dcq-switch input:checked+i{background:var(--primary)}',
    '.dcq-switch input:checked+i:before{transform:translateX(18px)}',
    /* 筛选条：按钮组独立一行 */
    '.dcq-page .qc-filter{grid-template-columns:repeat(var(--dcq-fcols,4),minmax(0,1fr));row-gap:10px}',
    '.dcq-page .qc-filter .acts{grid-column:1/-1;justify-content:flex-start;align-self:end;height:34px;width:auto;max-width:100%}',
    /* 详情页字段表：与「六大绩效质控 ▸ 病例详情」同一张四列键值表（键浅灰、值白底、长文本通栏） */
    '.dcq-res-tbl{width:100%;border-collapse:collapse;table-layout:fixed}',
    '.dcq-res-tbl th{width:118px;padding:9px 12px;background:#f8fafc;border:1px solid #e8edf3;font-size:12.5px;font-weight:600;color:#5b6673;text-align:left;vertical-align:top}',
    '.dcq-res-tbl td{padding:9px 12px;border:1px solid #e8edf3;font-size:13px;color:#1f2d3d;line-height:1.7;word-break:break-word;vertical-align:top}',
    '@media(max-width:900px){.dcq-res-tbl th{width:86px;padding:8px 10px;font-size:12px}.dcq-res-tbl td{padding:8px 10px;font-size:12.5px}}',
    /* 问题条目：紧凑行（徽标 + 来源 + 说明 + 建议），替换原先的红框卡片 */
    '.dcq-issues{display:flex;flex-direction:column;gap:6px}',
    '.dcq-issues .it{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;padding:7px 12px;border-radius:4px;font-size:12.5px;line-height:1.7}',
    '.dcq-issues .it.danger{background:#fdf3f4;border:1px solid #f3c9ce}',
    '.dcq-issues .it.caution{background:#fffbf5;border:1px solid #f0e0c8}',
    '.dcq-issues .it.info{background:#f5f8fc;border:1px solid #dde7f2}',
    '.dcq-issues .it .src{flex:0 0 84px;color:#8a94a6;font-size:11.5px}',
    '.dcq-issues .it .d{flex:1;min-width:0;color:#334155}',
    '.dcq-issues .it .sg{flex:0 0 100%;color:#64748b;font-size:11.5px;padding-left:94px}',
    /* 关联数据：一材料一条目（编号 / 类型 / 状态在页眉，明细在正文），与佐证材料索引同构 */
    '.dcq-evi-list{display:flex;flex-direction:column;gap:10px}',
    '.dcq-evi{border:1px solid #e6ebf2;border-radius:6px;background:#fff;overflow:hidden}',
    '.dcq-evi.miss{border-style:dashed;border-color:#f0c9a8;background:#fffbf6}',
    '.dcq-evi-hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;background:#f7f9fc;border-bottom:1px solid #eef2f7;font-size:12px;color:#5b6673}',
    '.dcq-evi.miss .dcq-evi-hd{background:#fdf8f1;border-bottom-color:#f0dfc9}',
    '.dcq-evi-hd .no{font-weight:700;color:#244765;background:#e8f0fa;border-radius:3px;padding:0 6px}',
    '.dcq-evi-hd .t{font-size:13px;font-weight:600;color:#1f2d3d}',
    '.dcq-evi-hd .tm{font-variant-numeric:tabular-nums}',
    '.dcq-evi-hd .ops{margin-left:auto;display:inline-flex;gap:8px;align-items:center}',
    '.dcq-evi-hd .ops .btn{padding:1px 8px;font-size:11.5px;line-height:1.7}',
    '.dcq-evi.miss .dcq-evi-hd .ops .btn-add{color:#15803d;border-color:#a7d7b4}',
    '.dcq-evi-bd{padding:10px 14px;font-size:12.5px;color:#334155;line-height:1.8;word-break:break-word}',
    /* 关联卡 */
    '.dcq-link{display:flex;align-items:flex-start;gap:12px;padding:10px 12px;border:1px solid #e8edf3;border-radius:6px;margin-bottom:8px;background:#fff}',
    '.dcq-link .ic{font-size:18px;flex:none;line-height:1.4}',
    '.dcq-link .bd{flex:1;min-width:0}',
    '.dcq-link .t{font-size:12.5px;font-weight:600;color:#1f2937}',
    '.dcq-link .d{font-size:11.5px;color:#64748b;margin-top:3px;line-height:1.7;word-break:break-all}',
    '.dcq-link .ops{flex:none;display:flex;gap:6px;flex-wrap:wrap}',
    '.dcq-link.miss{border-style:dashed;border-color:#f0c9a8;background:#fffbf6}',
    /* 预警条目 */
    '.dcq-warn{border-left:3px solid #d98b2b;background:#fffbf5;padding:9px 11px;margin-bottom:8px;border-radius:0 6px 6px 0;font-size:12.5px;color:#8a6314}',
    /* 弹窗表单 */
    '.dcq-form{display:grid;gap:10px;font-size:13px;color:#334155}',
    '.dcq-form label{display:block;font-size:12px;color:#667085;font-weight:600;margin-bottom:4px}',
    '.dcq-form input[type=text],.dcq-form input[type=date],.dcq-form input[type=number],.dcq-form select,.dcq-form textarea{width:100%;padding:7px 9px;border:1px solid #d1d8e0;border-radius:5px;font-size:13px;color:#1f2937;font-family:inherit;box-sizing:border-box}',
    '.dcq-form textarea{min-height:64px;resize:vertical;font-family:Consolas,monospace;font-size:12px;line-height:1.7}',
    '.dcq-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
    '.dcq-form .dcq-ck{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#334155;flex-wrap:wrap}',
    '.dcq-form .dcq-ck input{width:auto}',
    '.dcq-form .dcq-ck label{margin:0;display:inline;font-weight:400;font-size:12.5px;color:#334155}',
    /* 脱敏/说明块 */
    '.dcq-note2{background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;padding:9px 11px;font-size:12.5px;color:#475569;line-height:1.9}',
    /* 版本/日志条 */
    '.dcq-logline{border-left:2px solid #e6edf5;padding:2px 0 2px 12px;margin:8px 0;font-size:12px;color:#475569;line-height:1.9}',
    /* 规则预览 */
    '.dcq-prev{border:1px solid #e0e7ef;border-radius:6px;padding:8px 10px;background:#fbfcfe;font-size:12px;color:#475569;line-height:1.8}',
    '.dcq-prev b{color:#1f2937}',
    '.dcq-prev .no{color:#b42335}',
    '.dcq-prev .ok{color:#15803d}',
    /* 表单里的字段状态徽标 */
    '.dcq-fldreq{font-size:11px;color:#b42335;margin-left:4px;font-weight:400}',
    '.dcq-readonly{background:#f6f8fa;color:#64748b}',
    /* row2 里的控件必须撑满半栏：禁用态的只读框没有 type 时会被压成内容宽度 */
    '.dcq-form .row2>div{min-width:0}',
    '.dcq-form .row2 input,.dcq-form .row2 select{width:100%;box-sizing:border-box}',
    /* 长文本列：qc-tbl.fixed 默认 nowrap，会把整表撑到远超容器（实测 1650px / 容器 1126px）。
       病程台账的原发灶特征、方案等是自由文本，改为可换行 + 悬停看全文。 */
    'table.qc-tbl.fixed td.dcq-wrap{white-space:normal!important;word-break:break-all;overflow:visible;text-overflow:clip;line-height:1.6}',
    'table.qc-tbl.fixed td.dcq-wrap:hover{overflow:visible}',
    /* 短信息列（ID/癌种/状态/评分）不折行；「记录时间」这类长文本必须允许溢出，否则时间戳会断成两行留个孤零零的「0」 */
    '#pageContainer table.qc-tbl.dcq-flow td.c-id,#pageContainer table.qc-tbl.dcq-flow td.c-short{white-space:nowrap!important}',
    '#pageContainer table.qc-tbl.dcq-flow th{white-space:normal!important;line-height:1.35;padding-top:6px;padding-bottom:6px}',
    'table.qc-tbl.dcq-flow td.c-id,table.qc-tbl.dcq-flow td.c-short{padding-left:8px;padding-right:8px}',
    /* 操作列按钮组：qc-link 原本 no-wrap 成串，溢出容器会被裁掉，改为可成列换行 */
    '#pageContainer table.qc-tbl.dcq-flow td,#pageContainer table.qc-tbl.dcq-flow th{overflow:visible!important;text-overflow:clip!important}',
    'table.qc-tbl.dcq-flow td.c-act{white-space:normal;overflow:visible;line-height:1.9}',
    'table.qc-tbl.dcq-flow td.c-act .qc-link{white-space:nowrap;display:inline-block;margin-right:6px}',
    /* 操作列按钮组：三个按钮并排一行（原先用 <br> 硬换行，窄列下额外再折一次，看着像被挤成一坨） */
    'table.qc-tbl.dcq-flow td.c-act .dcq-acts{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}',
    'table.qc-tbl.dcq-flow td.c-act .dcq-acts .qc-link{margin-right:0}',
    /* 记录人/时间列：时间整段不折行（否则会掉出孤零零的末位数字） */
    'table.qc-tbl.dcq-flow td.c-owner{font-size:12px;line-height:1.7}',
    /* 业务日期列：整段时间不折行（「2026-08-12 09:30」约 110px），
       窄屏靠列宽保证放得下，而不是换行压到「判定原因」上。 */
    '#pageContainer table.qc-tbl.dcq-flow td.dcq-date{white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important}',

    /* ===== 详情页：左侧青绿档案卡 + 右侧顶边条临床卷宗（与专科画像 2×2 蓝灰卡片明显区分）===== */
    '.dcq-d-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;padding:10px 14px;background:#fff;border:1px solid #d9e4e2;border-radius:10px}',
    '.dcq-d-top-l{display:flex;align-items:center;gap:10px;font-size:13px;color:#334155}',
    '.dcq-d-top-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.dcq-d-main{display:flex;flex-direction:column;gap:14px;min-width:0}',
    '.dcq-d-sec{background:#fff;border:1px solid #d7e3e1;border-top:3px solid #0f766e;border-radius:10px;overflow:hidden;box-shadow:0 1px 4px rgba(15,43,60,.03)}',
    '.dcq-d-sec-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 16px;background:#f4faf9;border-bottom:1px solid #e1ecea}',
    '.dcq-d-sec-hd h3{margin:0;font-size:14px;font-weight:700;color:#113a3d;display:flex;align-items:center;gap:8px}',
    '.dcq-d-sec-hd h3 .no{font-size:11px;font-weight:700;color:#0f766e;background:#d9f2ee;border-radius:4px;padding:2px 7px}',
    '.dcq-d-sec-hd .sub{font-size:11.5px;color:#64748b}',
    '.dcq-d-sec-bd{padding:14px 16px}',
    '.dcq-d-sub{font-size:12px;font-weight:700;color:#0f766e;margin:12px 0 8px;display:flex;align-items:center;gap:6px}',
    '.dcq-d-sub:first-child{margin-top:0}',
    '.dcq-d-sub:before{content:"";width:8px;height:8px;border-radius:2px;background:#0f766e;display:inline-block}',
    '.dcq-d-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid #e2ecea;border-left:1px solid #e2ecea;border-radius:6px;overflow:hidden}',
    '@media(max-width:860px){.dcq-d-grid{grid-template-columns:1fr}}',
    '.dcq-d-cell{display:grid;grid-template-columns:118px minmax(0,1fr);border-right:1px solid #e2ecea;border-bottom:1px solid #e2ecea;background:#fff}',
    '.dcq-d-cell.span2{grid-column:1/-1}',
    '.dcq-d-cell .k{padding:8px 10px;background:#f7fbfa;color:#536b6d;font-size:12px;font-weight:600;border-right:1px solid #e7f0ee;line-height:1.55}',
    '.dcq-d-cell .v{padding:8px 12px;color:#172b2e;font-size:12.5px;line-height:1.55;word-break:break-word}',
    '.dcq-d-cell .v .gap{color:#b42335;font-weight:600}',
    '.dcq-d-cell .v .low{display:inline-block;margin-left:5px;padding:0 5px;font-size:10.5px;border-radius:3px;background:#eef2f6;color:#64748b}',
    '.dcq-d-modes{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}',
    '@media(max-width:900px){.dcq-d-modes{grid-template-columns:repeat(3,minmax(0,1fr))}}',
    '.dcq-d-mode{border:1px solid #dce8e6;border-radius:7px;padding:8px 10px;background:#fafdfd;text-align:center}',
    '.dcq-d-mode.on{border-color:#99d5cc;background:#edf9f7}',
    '.dcq-d-mode .m-k{font-size:11.5px;color:#5b7375;display:block}',
    '.dcq-d-mode .m-v{font-size:12.5px;font-weight:700;color:#113a3d;margin-top:3px;display:block}',
    '.dcq-d-mode.on .m-v{color:#0f766e}',
    '.dcq-d-steps{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:10px 12px;background:#f4faf9;border:1px solid #dceae7;border-radius:8px;margin-bottom:12px}',
    '.dcq-d-step{background:#fff;border:1px solid #b8dcd6;border-radius:6px;padding:5px 10px;font-size:12px}',
    '.dcq-d-step b{color:#0f5c58;margin-right:6px}',
    '.dcq-d-step i{font-style:normal;color:#475569;font-variant-numeric:tabular-nums}',
    '.dcq-d-sgap{font-size:11px;color:#0f766e;background:#e0f2ef;padding:1px 6px;border-radius:10px}',
    '.dcq-d-tbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;color:#536b6d}',
    '.dcq-d-tbar input,.dcq-d-tbar select{height:30px;padding:0 8px;border:1px solid #cbd9d7;border-radius:5px;font-size:12px;color:#1f2d3d;background:#fff}',
    '.dcq-d-tl{border-left:2px solid #b5dcd6;margin-left:8px;padding-left:16px;display:flex;flex-direction:column;gap:9px}',
    '.dcq-d-tli{position:relative;padding:8px 12px;background:#fafdfd;border:1px solid #e2ecea;border-radius:7px}',
    '.dcq-d-tli:before{content:"";position:absolute;left:-22px;top:12px;width:9px;height:9px;border-radius:50%;background:#0f766e;border:2px solid #fff;box-shadow:0 0 0 1px #0f766e}',
    '.dcq-d-tli.t1:before{background:#d97706;box-shadow:0 0 0 1px #d97706}',
    '.dcq-d-tli.t2:before{background:#0284c7;box-shadow:0 0 0 1px #0284c7}',
    '.dcq-d-tli-d{font-size:11.5px;font-weight:700;color:#0f5c58;font-variant-numeric:tabular-nums}',
    '.dcq-d-tli-c{font-size:12.5px;color:#1f2d3d;margin-top:2px;line-height:1.55}',
    '.dcq-d-tli-s{font-size:11px;color:#7b9092;margin-left:8px}',
    '.dcq-d-tli.trace{border-color:#0f766e;background:#eefaf8}',
  ].join('\n');
  var styleEl = document.createElement('style'); styleEl.textContent = CSS; document.head.appendChild(styleEl);

  /* ==================== 状态 ==================== */
  var ST = {
    tab: '病程记录',
    page: { course: 1, tpl: 1, link: 1 },
    filter: { cancer: '全部', qc: '全部', kw: '' },
    tplFilter: { cancer: '全部', state: '全部', kw: '' },
    linkFilter: { state: '全部', consist: '全部', kw: '' },
    detailId: '',
    /* 从校验结果跳修正时，表单里高亮待补字段 */
    focus: { courseId: '', fields: [] }
  };
  /* 列表一次展示全部（分页会把「去修正」的目标藏到别的页，反而断链），
     PER 只作为 slice 的兜底，实际不再截断。 */
  var PER = 500;
  function resetFocus() { ST.focus = { courseId: '', fields: [] }; }

  /* 刷新只重绘页面，不碰弹窗：弹窗是独立挂在 body 上的节点（qcUI.modal），
     原实现里没有关闭动作；也不要在这里关，否则「校验 → 弹窗结果」会被立刻清掉。
     弹窗内跳转由 gotoCourse / 各动作显式调用 U.closeModal 关闭。 */
  function refresh() {
    window.renderPage(ST.tab === 'DETAIL' ? 'dcq-case|' + ST.detailId : pageOfTab(ST.tab));
  }
  function toast(msg, bad) { try { U.toast(msg, bad ? 'error' : 'success'); } catch (e) {} }
  function closeModal() { if (U.closeModal) U.closeModal(); }
  /* 当前详情页使用的模板：dCell 用它判断是否隐藏某详情页字段 */
  var DETAIL_TPL = null;
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  function sel(id, opts, v) {
    return '<select id="' + id + '">' + opts.map(function (o) {
      var vv, l;
      if (Array.isArray(o)) { vv = o[0]; l = o[1]; }
      else if (o && typeof o === 'object') { vv = o.v; l = o.l; }
      else { vv = o; l = o; }
      return '<option value="' + E(vv) + '"' + (String(v) === String(vv) ? ' selected' : '') + '>' + E(l) + '</option>';
    }).join('') + '</select>';
  }
  function formRow(label, inner) { return '<div><label>' + label + '</label>' + inner + '</div>'; }
  function switchHtml(id, on) { return '<label class="dcq-switch"><input type="checkbox" data-dcqtpl="' + E(id) + '"' + (on ? ' checked' : '') + '><i></i></label>'; }

  /* 自建筛选条：避开其它 QC 模块对 filter:* 的通用代理 */
  function filterBar(fields, key, extra) {
    var html = fields.map(function (f) {
      if (f.type === 'select') {
        var opts = (f.options || []).map(function (o) {
          var v, l;
          if (Array.isArray(o)) { v = o[0]; l = o[1]; }
          else if (o && typeof o === 'object') { v = o.v; l = o.l; }
          else { v = o; l = o; }
          return '<option value="' + E(v) + '"' + (String(f.value) === String(v) ? ' selected' : '') + '>' + E(l) + '</option>';
        }).join('');
        return '<div class="fg"><label>' + E(f.label) + '</label><select data-dcqf="' + E(f.key) + '">' + opts + '</select></div>';
      }
      return '<div class="fg"><label>' + E(f.label) + '</label><input type="text" data-dcqf="' + E(f.key) + '" value="' + E(f.value || '') + '" placeholder="' + E(f.ph || '') + '"></div>';
    }).join('');
    /* extra：该页签特有的动作按钮，与「重置 / 查询」同一行右对齐（不另起一条工具栏） */
    return '<div class="qc-filter" style="--qc-fcols:' + fields.length + ';--dcq-fcols:' + fields.length + '">' + html +
      '<div class="acts"><button class="btn btn-ghost btn-sm" data-qc="dcq:filter:reset:' + key + '">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="dcq:filter:apply:' + key + '">查询</button>' +
      (extra || '') + '</div></div>';
  }
  function readFilter() {
    var box = document.getElementById('pageContainer'), o = {};
    if (!box || !box.querySelectorAll) return o;
    var els = box.querySelectorAll('[data-dcqf]');
    for (var i = 0; i < els.length; i++) o[els[i].getAttribute('data-dcqf')] = String(els[i].value || '').trim();
    return o;
  }

  /* ==================== 通用小组件 ==================== */
  /* 页内 tabs 已移除：病程记录 / 模板配置改为侧栏两个下级菜单（dcq-course / dcq-template）。
     ST.tab 仍保留作为内部视图标记，值与实际 pageId 一一对应，见 tabOfPage / pageOfTab。 */
  function tabOfPage(id) {
    if (id === 'dcq-template') return '模板配置';
    return '病程记录';
  }
  function pageOfTab(tab) {
    return tab === '模板配置' ? 'dcq-template' : 'dcq-course';
  }
  function head(sub) {
    /* 页头不再放「功能点覆盖对照」「重置演示数据」：
       两者都是验收/演示辅助，不属于 21 项功能。 */
    return U.head('专病病程质控', sub, '', false, '');
  }
  /* 质控状态三档直译展示，不再把「待质控」压成「不通过」：
     校验通过   → 通过（绿色）
     需重新审核 → 需重新审核（橙色）：系统已判定阻塞问题，已通知责任人整改，等人工复核
     待质控     → 待质控（灰色）：系统尚未完成判定，既不是通过也不是不通过
     「不通过」只在统计口径里作为「非校验通过」的汇总，不作为单元格文案——
     否则一条 0 阻塞的待质控记录会显示成「不通过」，与实际校验结果矛盾。 */
  function qcPass(s) { return s === '校验通过'; }
  function qcBadge(s) {
    var pass = qcPass(s);
    if (pass) return '<span title="质控状态：' + E(s) + '">' + U.badge('通过', 'success') + '</span>';
    if (s === '需重新审核') return '<span title="质控状态：需重新审核（系统已发现阻塞问题并通知责任人）">' + U.badge('需重新审核', 'caution') + '</span>';
    return '<span title="质控状态：' + E(s || '—') + '">' + U.badge(s || '待质控', 'info') + '</span>';
  }
  function compBadge(c) {
    var v = D.validateComplication(c);
    var tone = v.level === '正常' ? 'success' : v.level === '警告' ? 'warn' : 'danger';
    var label = v.level === '正常' ? (c.complication || '—') : (c.complication || v.level);
    return '<span class="badge badge-' + (tone === 'warn' ? 'caution' : tone === 'danger' ? 'danger' : 'success') + '" title="' + E(v.reason || '符合常见并发症模式') + '">' + E(label) + (v.level !== '正常' ? ' ⚠' : '') + '</span>';
  }
  function scoreCell(c) {
    var s = c.score == null ? 0 : c.score;
    var color = s >= 85 ? '#2e7d32' : s >= 70 ? '#b54708' : '#b42335';
    return '<b style="color:' + color + '">' + s + '</b>';
  }
  /* 患者编号脱敏：保留前缀 + 首位数与末 2 位（P-31001 → P-3***01）。
     与「居民/身份证」列同一观感：可见身份线索，但不完整暴露编号。 */
  function maskPid(pid) {
    var s = String(pid == null ? '' : pid).trim();
    if (!s) return '—';
    if (s.length <= 5) return s;
    var head = s.slice(0, 3);
    var tail = s.slice(-2);
    var stars = Math.max(3, s.length - head.length - tail.length);
    return head + new Array(stars + 1).join('*') + tail;
  }
  /* 闭环进度条已移除：它是 KPI 卡的重复展示，21 项功能点里没有这一项 */
  /* ==================== 页签① 病程记录 ==================== */
  function filteredCourses() {
    var f = ST.filter;
    return D.courses().filter(function (c) {
      if (f.cancer !== '全部' && c.cancerType !== f.cancer) return false;
      /* 三档与 qcBadge 完全同源：通过 = 校验通过；需重新审核单列；
         待质控 = 其余（系统尚未判定，不是「不通过」） */
      if (f.qc === '通过' && c.qcState !== '校验通过') return false;
      if (f.qc === '需重新审核' && c.qcState !== '需重新审核') return false;
      if (f.qc === '待质控' && (c.qcState === '校验通过' || c.qcState === '需重新审核')) return false;
      if (f.miss === 'yes' && !D.completeness(c).miss.length) return false;
      if (f.miss === 'no' && D.completeness(c).miss.length) return false;
      if (f.kw) {
        var hay = [c.id, c.patientId, c.patientName, c.recorder, c.therapy, c.complication, c.pathDiag].join(' ');
        if (hay.indexOf(f.kw) < 0) return false;
      }
      return true;
    });
  }
  function renderCourses() {
    /* 导出按钮（D4）放筛选行右侧动作区，与「重置 / 查询」同一行，不独占一条工具栏。
       病程记录由 EMR 病程模块产生，本模块只做质控，不提供「新增病程」——
       那属于数据来源侧功能，不在 21 项之内。校验、评分、并发症合理性都是
       系统在进入页面与保存后自动完成的，也不配按钮。 */
    var f = ST.filter;
    var filter = filterBar([
      { key: 'cancer', label: '癌种类型', type: 'select', value: f.cancer, options: ['全部'].concat(D.CANCERS) },
      { key: 'qc', label: '质控状态', type: 'select', value: f.qc, options: ['全部', '通过', '需重新审核', '待质控'] },
      { key: 'kw', label: '关键字', type: 'text', value: f.kw, ph: '病程ID / 患者ID / 姓名 / 病理诊断' }
    ], 'co', '<button class="btn btn-ghost btn-sm" data-qc="dcq:export:pending">导出待质控数据</button>');

    var list = filteredCourses(), pg = U.slice(list, ST.page.course, PER);
    var rows = pg.rows.map(function (c) {
      var issues = D.checkCourse(c);
      /* 判定原因：取首条阻塞/警告问题，与详情页「质控审核」卡同源；
         无问题时留 —，不写「符合」这类空话 */
      var reason = issues.filter(function (x) { return x.level === '矛盾' || x.level === '缺失' || x.level === '警告'; })[0];
      return {
        cells: [
          /* 居民 / 身份证：患者姓名 + 脱敏患者编号（本模块无身份证号，按患者ID脱敏展示） */
          { h: '<div class="qc-pf-cell"><span class="l1">' + E(c.patientName || '—') + '</span>' +
               '<span class="l2">' + E(maskPid(c.patientId)) + '</span></div>', cls: 'txt' },
          { h: U.badge(c.cancerType || '—', 'info'), cls: 'center c-short' },
          { h: E(c.recordTime || '—'), cls: 'txt c-short dcq-date' },
          { h: reason
              ? '<span class="qc-pf-reason" style="color:' + (reason.level === '警告' ? '#b54708' : '#b42335') + '" title="' + E(reason.suggest || '') + '">' + E(reason.detail) + '</span>'
              : '—', cls: 'txt qc-pf-reason-cell dcq-wrap' },
          { h: qcBadge(c.qcState), cls: 'center c-short' },
          { h: U.link('详情', 'dcq:detail:' + c.id), cls: 'act c-act' }
        ],
        cls: c.qcState === '需重新审核' ? 'abn-row' : ''
      };
    });
    var table = U.table(
      ['居民/身份证', '癌种', '业务日期', '判定原因', '质控状态', '操作'],
      rows, {
        compact: true, empty: '没有符合条件的病程记录',
        /* 不按内容 fit（会把长文本列撑到 1650px）：用百分比 + 换行，
           判定原因最宽（唯一要读的正文），其余只需识别。
           业务日期给 16%（@1280 约 160px），保证「2026-08-12 09:30」单行完整显示。 */
        widths: ['18%', '8%', '16%', '32%', '12%', '14%'],
        align: { 1: 'center', 4: 'center' }
      });
    /* 短列禁止折行的标记类：qcUI.table 输出的 class 是「qc-tbl compact … fixed」，
       没有固定插入点，这里用正则补类，命中 .dcq-flow td.c-short 规则 */
    table = table.replace(/<table class="([^"]*)"/, '<table class="$1 dcq-flow"');

    return '<div class="dcq-page">' + head('') + filter +
      U.card('', table + (list.length > PER ? U.pager(list.length, ST.page.course, PER, 'dcqco') : '')) +
      '</div>';
  }

  /* ==================== 页签② 模板配置 ==================== */
  function filteredTemplates() {
    var f = ST.tplFilter;
    return D.templates().filter(function (t) {
      if (f.cancer !== '全部' && (t.cancerTypes || []).indexOf(f.cancer) < 0) return false;
      if (f.state !== '全部' && t.state !== f.state) return false;
      if (f.kw && (t.id + t.name + (t.desc || '')).indexOf(f.kw) < 0) return false;
      return true;
    });
  }
  function renderTemplates() {
    /* 模板规则的合法性在保存与启用时强校验，列表里直接标出无效条数，
       不再单设「检查规则有效性」按钮（点开看到的还是同一份数据）。
       模板由配置生成，本页不提供「新建」；每条模板都能编辑与复制新版。
       「导出配置清单」放筛选行右侧动作区，与「重置 / 查询」同一行，不独占一条工具栏。 */
    var f = ST.tplFilter;
    var filter = filterBar([
      { key: 'cancer', label: '癌种适用范围', type: 'select', value: f.cancer, options: ['全部'].concat(D.CANCERS) },
      { key: 'state', label: '启用状态', type: 'select', value: f.state, options: ['全部'].concat(D.TPL_STATES) },
      { key: 'kw', label: '关键字', type: 'text', value: f.kw, ph: '模板ID / 模板名称 / 说明' }
    ], 'tpl', '<button class="btn btn-ghost btn-sm" data-qc="dcq:export:tpl">导出配置清单</button>');

    var list = filteredTemplates(), pg = U.slice(list, ST.page.tpl, PER);
    var rows = pg.rows.map(function (t) {
      var errs = D.validateTemplate(t);
      /* 规则无效的条数仍要能看见：它决定该模板能不能启用，挂在操作列前作为状态提示 */
      var ruleTip = errs.length
        ? '<span class="badge badge-danger" title="' + E(errs.map(function (x) { return x.msg; }).join('；')) + '">' + errs.length + ' 条规则无效</span>'
        : '<span class="badge badge-success">规则有效</span>';
      return {
        cells: [
          { h: '<code>' + E(t.id) + '</code>', cls: 'txt c-id' },
          { h: E(t.name), cls: 'txt dcq-wrap' },
          { h: (t.cancerTypes || []).map(function (c) { return U.badge(c, 'info'); }).join(' '), cls: 'txt dcq-wrap' },
          { h: 'v' + t.version, cls: 'num c-short' },
          { h: switchHtml(t.id, t.state === '启用'), cls: 'center c-short' },
          { h: ruleTip, cls: 'center c-short' },
          { h: E(t.updatedAt), cls: 'num c-short' },
          { h: '<span class="dcq-acts">' + U.link('编辑', 'dcq:tpl:edit:' + t.id) + U.link('复制新版', 'dcq:tpl:copy:' + t.id) + U.link('删除', 'dcq:tpl:del:' + t.id) + '</span>', cls: 'act c-act' }
        ]
      };
    });
    var table = U.table(
      ['模板ID', '模板名称', '癌种适用范围', '#版本', '启用状态', '规则校验', '#更新时间', '操作'],
      rows, {
        compact: true, empty: '没有符合条件的模板',
        /* 配置明细（字段显示 / 字段联动 / 默认展示内容）只在「编辑」弹窗里看，
           列表只保留识别与操作所需的列。列宽按容器余量给足：
           名称列占大头，操作列容得下三个按钮并排（原先 110px 会把它们挤成两行）。 */
        widths: ['96px', '26%', '130px', '60px', '96px', '120px', '104px', '190px']
      });
    table = table.replace(/<table class="([^"]*)"/, '<table class="$1 dcq-flow"');

    return '<div class="dcq-page">' + head('病程模板配置 · 癌种专属模板') + filter +
      U.card('模板配置清单', table) +
      U.note('每条模板均可「编辑」（字段显示 / 字段联动 / 默认展示内容）与「复制新版」；复制出的新版本默认停用，启用后同癌种旧版本自动停用。') +
      '</div>';
  }

  /* ==================== 详情页（左侧档案导航 + 右侧临床卷宗） ====================
  /* ==================== 详情页（单列临床卷宗） ====================
      原 11 个区块中按需求移除 05/09/10/11，现保留 7 个区块：
        01 患者基础（10项） 02 肿瘤特征（10项） 03 诊疗过程（治疗与MDT + 治疗方式6项） 04 随访与结局（8项）
        06 检查检验记录 07 治疗机构变化 08 画像时间线 */
  function dCell(label, valHtml, opt) {
    if (typeof opt === 'boolean') { opt = { span: true }; }
    if (D.detailFieldHidden(DETAIL_TPL, label)) return '';
    opt = opt || {};
    var v = (valHtml === null || valHtml === undefined || valHtml === '')
      ? '<span class="gap">未记录</span>' : valHtml;
    return '<div class="dcq-d-cell' + (opt.span ? ' span2' : '') + '">' +
      '<div class="k">' + E(label) + '</div><div class="v">' + v + '</div></div>';
  }
  function dSub(t) { return '<div class="dcq-d-sub">' + E(t) + '</div>'; }
  function dGrid(html, cls) { return '<div class="dcq-d-grid' + (cls ? ' ' + cls : '') + '">' + html + '</div>'; }
  function dSec(id, no, title, bodyHtml, rightHtml) {
    return '<section class="dcq-d-sec" id="' + E(id) + '">' +
      '<header class="dcq-d-sec-hd"><h3><span class="no">' + E(no) + '</span>' + E(title) + '</h3>' +
      (rightHtml ? '<div>' + rightHtml + '</div>' : '') + '</header>' +
      '<div class="dcq-d-sec-bd">' + bodyHtml + '</div></section>';
  }
  function maskIdNo(s) {
    s = String(s || '');
    if (s.length < 10) return s || '—';
    return s.slice(0, 6) + '********' + s.slice(-4);
  }

  /* ==================== 09 该病程的全部关联数据（R1–R8） ==================== */
  function renderLinkSection(c) {
    var link = D.linkOf(c.id);
    var anyLink = D.linkByCourseAny(c.id);
    var tnmEnt = link && link.tnmId ? D.tnmById(link.tnmId) : null;
    var pathEnt = link && link.pathId ? D.pathById(link.pathId) : null;
    var medEnt = link && link.medId ? D.medById(link.medId) : null;
    var boundN = [tnmEnt, pathEnt, medEnt].filter(Boolean).length;
    var cons = link ? D.consistencyIssues(link) : [];
    var missInfo = D.courseMissing(c.id);

    function evi(no, field, title, ent, detail) {
      var bound = !!(link && link[field] && ent);
      var invalid = !bound && anyLink && anyLink[field] && anyLink.state === '无效';
      var candN = bound ? 0 : D.linkCandidates(c.id, field).length;
      var unboundNote = invalid ? '存在无效关联（' + E(anyLink.invalidReason || '') + '），可「+ 添加」重新选择'
        : candN ? '已解除关联（该患者有 ' + candN + ' 条可选记录）'
          : '暂无相关数据';
      var act = bound
        ? '<button class="btn btn-ghost btn-sm" data-qc="dcq:linkfield:del:' + field + ':' + E(c.id) + '">删除</button>'
        : '<button class="btn btn-ghost btn-sm btn-add" data-qc="dcq:linkfield:add:' + field + ':' + E(c.id) + '">+ 添加</button>';
      return '<article class="dcq-evi' + (bound ? '' : ' miss') + '">' +
        '<header class="dcq-evi-hd"><span class="no">' + no + '</span>' +
        '<span class="t">' + E(title) + '</span>' +
        (bound ? U.badge('已关联', 'success') : U.badge('未关联', 'caution')) +
        '<span class="tm">' + (bound ? '按患者ID自动绑定' : unboundNote) + '</span>' +
        '<span class="ops">' + act + '</span></header>' +
        '<div class="dcq-evi-bd">' + (bound ? detail
          : '<span style="color:#b42335">预警：缺少' + E(title) + '</span>' +
            '<span style="color:#94a3b8"> · ' + (candN
              ? '该病程与' + E(title) + '的关联为空，请核实后「+ 添加」补绑。'
              : '暂无相关数据，来源系统同步后重新进入本页即可。') + '</span>') +
        '</div></article>';
    }

    var bodyHtml =
      (missInfo ? '<div class="dcq-warn" style="margin-bottom:10px">关联数据缺失预警：缺少 <b>' +
        E(missInfo.missing.join('、')) + '</b>。该病程因此计入质控不通过原因，请核实来源系统数据后重新进入本页。</div>' : '') +
      '<div class="dcq-evi-list">' +
      evi('1', 'tnmId', 'TNM 分期记录', tnmEnt, tnmEnt ? '<code>' + E(tnmEnt.id) + '</code> · ' + E(tnmEnt.tnm) +
        ' · ' + E(tnmEnt.stage) + ' 期 · v' + tnmEnt.version + ' · 评估于 ' + E(tnmEnt.assessedAt) : '') +
      evi('2', 'pathId', '病理诊断', pathEnt, pathEnt ? '<code>' + E(pathEnt.id) + '</code> · ' + E(pathEnt.histoName) +
        (pathEnt.histo ? '（' + E(pathEnt.histo) + '）' : '') + ' · 报告日期 ' + E(pathEnt.reportAt) : '') +
      evi('3', 'medId', '用药记录', medEnt, medEnt ? '<code>' + E(medEnt.id) + '</code> · ' + E(medEnt.drugName) +
        ' · ' + E(medEnt.usage) + ' · ' + medEnt.days + ' 天' + (medEnt.adverse ? ' · 有不良反应' : '') : '') +
      '</div>';

    var rightHtml = '<span class="sub" style="margin-right:10px">已关联 ' + boundN + ' / 3 类 · 一致性校验 ' +
      (cons.length ? cons.length + ' 项待核' : '通过') + '</span>' +
      '<button class="btn btn-outline btn-sm" data-qc="dcq:linkfield:export:' + E(c.id) + '">导出 Excel</button>';

    return dSec('dcq-s-9', '09', '该病程的全部关联数据', bodyHtml, rightHtml);
  }

  function renderDetail(c) {
    var sc = D.scoreOf(c);
    var p = D.courseProfileOf(c.id);
    if (!p) return U.note('未找到该病程的档案数据', true);
    DETAIL_TPL = D.templateFor(c) || null;

    var auditTxt = c.qcState === '校验通过' ? '已审核' : (c.qcState === '需重新审核' ? '需重新审核' : '待质控');

    /* 顶部返回条已按图示删除：左侧「← 返回病程列表 + 病程编号」整块去掉，
       只保留右侧质控审核按钮（审核闭环保留，不放画像的4个按钮）。 */
    var reviewActs = D.reviewActionsOf(c).map(function (a) {
      return '<button class="btn ' + (a.key === 'pass' ? 'btn-primary' : 'btn-ghost') + ' btn-sm"' +
        (a.enabled ? '' : ' disabled title="' + E(a.reason) + '"') +
        ' data-qc="dcq:review:' + a.key + ':' + c.id + '">' + E(a.label) + '</button>';
    }).join('');
    var topBar = '<div class="dcq-d-top">' +
      '<div class="dcq-d-top-r">' + reviewActs + '</div></div>';

    /* 左侧档案卡与导航已按要求移除：身份与状态信息并入 01 患者基础，
       页面改为单列卷宗（与专科画像的 2×2 网格仍明显区分：顶边条卡片 + 表单式实线网格）。 */

    /* 01 患者基础：把原左侧档案卡的身份与状态信息并入本块，作为第一组「患者身份」。
       字段与专科画像对齐：性别 / 确诊时年龄 / 户籍地 / 就诊机构 / 医保类型 + 筛查信息 5 项。 */
    var s1 = dSec('dcq-s-1', '01', '患者基础',
      dSub('患者身份') +
      dGrid(
        dCell('患者姓名', E(c.patientName || '—')) +
        dCell('身份证号', E(maskIdNo(p.idNo))) +
        dCell('MPL_ID', '<code>' + E(p.mplId) + '</code>') +
        dCell('癌种', E(c.cancerType || '—') + '癌') +
        dCell('性别', E(p.sex)) +
        dCell('确诊时年龄', p.age ? (E(p.age) + ' 岁') : null)
      ) +
      dSub('医保与状态') +
      dGrid(
        dCell('户籍地', E(p.region)) +
        dCell('就诊机构', E((p.hospitals || []).join('、'))) +
        dCell('医保类型', E(p.insurance)) +
        dCell('质控评分', sc.total + '%') +
        dCell('审核状态', E(auditTxt)) +
        dCell('更新日期', E(String(c.recordTime || '').slice(0, 10) || '—'))
      ) +
      dSub('筛查信息') +
      dGrid(
        dCell('筛查机构', E(p.screen.org)) +
        dCell('筛查项目', E(p.screen.type)) +
        dCell('筛查时间', E(p.screen.date)) +
        dCell('筛查结果', E(p.screen.result)) +
        dCell('筛查建议', E(p.screen.advice), { span: true })
      )
    );

    /* 02 肿瘤特征（10 项：原发部位/病理类型/ICD-10/ICD-O-3部位码/形态码/分级/TNM/分期期别/确诊日期/诊断依据） */
    var s2 = dSec('dcq-s-2', '02', '肿瘤特征',
      dSub('瘤种、分级与分期') +
      dGrid(
        dCell('原发部位', E(p.site)) +
        dCell('病理类型', p.pathType ? E(p.pathType + (p.grade ? '（' + p.grade + '）' : '')) : '<span class="gap">缺失</span>') +
        dCell('ICD-10', '<code>' + E(p.icd10) + '</code>') +
        dCell('ICD-O-3 部位码', '<code>' + E(p.topo) + '</code>') +
        dCell('ICD-O-3 形态码', '<code>' + E(p.morph) + '</code>') +
        dCell('分级', E(p.grade)) +
        dCell('TNM', p.tnm ? '<code>' + E(p.tnm) + '</code>' : '<span class="gap">未记录</span>') +
        dCell('分期期别', p.stage ? U.badge(p.stage, 'info') : '<span class="gap">未记录</span>') +
        dCell('确诊日期', E(p.diagDate)) +
        dCell('诊断依据', E(p.diagBasis))
      )
    );

    /* 03 诊疗过程（治疗与MDT 3项 + 治疗方式 6项） */
    var modeKeys = ['手术', '放疗', '化疗', '靶向', '免疫', '内分泌'];
    var s3 = dSec('dcq-s-3', '03', '诊疗过程',
      dSub('治疗与 MDT') +
      dGrid(
        dCell('首次治疗日期', p.firstTreat ? E(p.firstTreat) : '<span class="gap">未记录</span>') +
        dCell('确诊至首次治疗', p.diagToTreat != null ? (E(p.diagToTreat) + ' 天<span class="low">低</span>') : '<span class="gap">无法推算</span>') +
        dCell('MDT', E(p.mdt), { span: true })
      ) +
      dSub('治疗方式') +
      '<div class="dcq-d-modes">' + modeKeys.map(function (mk) {
        if (D.detailFieldHidden(DETAIL_TPL, mk)) return '';
        var mv = (p.modes && p.modes[mk]) || '未记录';
        return '<div class="dcq-d-mode' + (mv === '有' ? ' on' : '') + '">' +
          '<span class="m-k">' + mk + '</span><span class="m-v">' + E(mv) + '</span></div>';
      }).join('') + '</div>'
    );

    /* 04 随访与结局（8 项） */
    var s4 = dSec('dcq-s-4', '04', '随访与结局',
      dGrid(
        dCell('生存状态', U.badge(p.vital, p.vital === '存活' ? 'success' : 'danger')) +
        dCell('随访状态', E(p.followState)) +
        dCell('末次随访日期', E(p.lastFu)) +
        dCell('观察时长（推算）', p.obsMonths != null ? (E(p.obsMonths) + ' 个月<span class="low">低</span>') : '—') +
        dCell('死亡日期', E(p.deathDate)) +
        dCell('死亡原因', E(p.deathCause)) +
        dCell('死因分类', E(p.deathCauseType)) +
        dCell('肿瘤相关性', E(p.deathTumorRel))
      ),
      '<span class="sub">生存状态与随访状态分列展示</span>'
    );

    /* 06 检查检验记录（7 列） */
    var examRows = p.exams.map(function (ex, idx) {
      return {
        cells: [
          { h: E(ex.date), cls: 'txt c-short' },
          { h: U.badge(ex.kind, ex.kind === '检查' ? 'info' : 'caution'), cls: 'center c-short' },
          { h: E(ex.name) + '<div style="font-size:11px;color:#7b9092">' + E(ex.org) + '</div>', cls: 'txt' },
          { h: '<span style="color:' + (ex.abn ? '#b42335' : '#1f2d3d') + '">' + E(ex.result) + '</span>', cls: 'txt' },
          { h: U.badge(ex.conf, ex.conf === '高' ? 'success' : 'info'), cls: 'center c-short' },
          { h: '<b style="color:#0f766e">' + ex.score + ' 分</b>', cls: 'center c-short' },
          { h: U.link('查看结果', 'dcq:exam:view:' + c.id + ':' + idx), cls: 'act c-act' }
        ]
      };
    });
    var s6 = dSec('dcq-s-6', '06', '检查检验记录',
      U.table(['时间', '类型', '项目', '结果（结论）', '可信度', '质量评分', '操作'], examRows,
        { compact: true, widths: ['11%', '7%', '22%', '34%', '8%', '9%', '9%'], empty: '暂无检查检验记录' }),
      '<span class="sub">共 ' + p.exams.length + ' 条</span>'
    );

    /* 07 治疗机构变化（5 列） */
    var refRows = p.transfers.map(function (tr) {
      return {
        cells: [
          { h: E(tr.date), cls: 'txt c-short' },
          { h: E(tr.from) + '<div style="font-size:11px;color:#7b9092">前次治疗 ' + E(tr.fromDate) + '</div>', cls: 'txt' },
          { h: E(tr.to) + '<div style="font-size:11px;color:#7b9092">本次治疗 ' + E(tr.toDate) + '</div>', cls: 'txt' },
          { h: E(tr.basis) + '<div style="font-size:11px;color:#7b9092">' + E(tr.plan) + '</div>', cls: 'txt' },
          { h: '自动生成<div style="font-size:11px;color:#7b9092">' + E(tr.src) + '</div>', cls: 'txt' }
        ]
      };
    });
    var s7 = dSec('dcq-s-7', '07', '治疗机构变化',
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px">按患者全部治疗执行记录的时间顺序生成，治疗机构变化即记一条；同院连续治疗合并，跨院后返回保留记录。</div>' +
      U.table(['变化日期', '前次治疗机构', '本次治疗机构', '治疗依据', '来源'], refRows,
        { compact: true, widths: ['12%', '22%', '22%', '28%', '16%'], empty: '已有治疗记录未观察到机构变化' }),
      '<span class="sub">' + p.transfers.length + ' 条</span>'
    );

    /* 08 画像时间线 */
    var g1 = (p.firstDate && p.diagDate) ? (D.dayDiff(p.firstDate, p.diagDate) + '天') : '—';
    var g2 = (p.diagDate && p.firstTreat) ? (D.dayDiff(p.diagDate, p.firstTreat) + '天') : '—';
    var g3 = (p.firstTreat && p.lastFu) ? (D.dayDiff(p.firstTreat, p.lastFu) + '天') : '—';
    var stepsHtml = '<div class="dcq-d-steps">' +
      '<span style="font-size:12px;font-weight:700;color:#0f5c58;margin-right:4px">诊疗流程</span>' +
      '<span class="dcq-d-step"><b>首诊</b><i>' + E(p.firstDate) + '</i></span><span class="dcq-d-sgap">' + g1 + '</span>' +
      '<span class="dcq-d-step"><b>确诊</b><i>' + E(p.diagDate) + '</i></span><span class="dcq-d-sgap">' + g2 + '</span>' +
      '<span class="dcq-d-step"><b>首次治疗</b><i>' + E(p.firstTreat || '未记录') + '</i></span><span class="dcq-d-sgap">' + g3 + '</span>' +
      '<span class="dcq-d-step"><b>末次随访</b><i>' + E(p.lastFu) + '</i></span></div>';
    var tlBar = '<div class="dcq-d-tbar">' +
      '<label>事件类型</label><select id="dcqTlType"><option value="全部">全部</option>' +
      ['首诊', '诊断', '治疗', '检查', '检验', '机构变化', '随访'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>' +
      '<button class="btn btn-ghost btn-sm" data-qc="dcq:tl:trace:' + c.id + '">从结局逆向回溯</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="dcq:tl:csv:' + c.id + '">导出CSV</button></div>';
    var tlList = '<div class="dcq-d-tl" id="dcqTlList">' + p.timeline.map(function (nd) {
      var cls = nd.t === 1 ? ' t1' : (nd.t === 2 ? ' t2' : '');
      return '<div class="dcq-d-tli' + cls + '" data-tl-type="' + E(nd.type) + '">' +
        '<div class="dcq-d-tli-d">' + E(nd.d) + '<span class="dcq-d-tli-s">' + E(nd.type) + ' · ' + E(nd.src) + '</span></div>' +
        '<div class="dcq-d-tli-c">' + E(nd.c) + '</div></div>';
    }).join('') + '</div>';
    var s8 = dSec('dcq-s-8', '08', '画像时间线', stepsHtml + tlBar + tlList,
      '<span class="sub">共 ' + p.timeline.length + ' 个事件节点</span>');

    var s9 = renderLinkSection(c);

    return '<div class="dcq-page">' + topBar +
      '<div class="dcq-d-main">' + s1 + s2 + s3 + s4 + s6 + s7 + s8 + s9 + '</div>' +
      '</div>';
  }
  /* ==================== 弹窗 ==================== */
  function modal(title, body, footer) { U.modal(title, body, footer || ''); }

  /* 审核通过 / 驳回弹窗：审核意见必填，通过前系统还会再校验一次阻塞项 */
  function reviewModal(kind, courseId) {
    var isPass = kind === 'pass';
    var c = D.courseById(courseId);
    if (!c) { toast('病程记录不存在', true); return; }
    modal((isPass ? '审核通过' : '驳回重审') + ' · ' + c.id,
      '<div class="dcq-form">' +
      '<div class="dcq-note2"' + (isPass ? '' : ' style="border-color:#f0c9a8;background:#fffbf6"') + '>' +
      (isPass
        ? '确认该病程的问题已整改完毕。系统会再校验一次阻塞项：仍存在阻塞问题不予通过。<br>状态将变为「校验通过」，并在操作日志留痕。'
        : '将该病程退回「需重新审核」，责任人需重新整改。<br>请写明驳回原因，便于责任人定位问题。') +
      '</div>' +
      formRow(isPass ? '审核意见<font class="dcq-fldreq">*必填</font>' : '驳回原因<font class="dcq-fldreq">*必填</font>',
        '<textarea id="dcqf-rv-note" rows="3" placeholder="' +
        (isPass ? '例如：缺失字段已补录，关联病理与分期一致，审核通过' : '例如：并发症描述与手术方式仍矛盾，需核对手术记录') +
        '"></textarea>') +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn ' + (isPass ? 'btn-primary' : 'btn-danger') + ' btn-sm" data-qc="dcq:review:do:' +
      kind + ':' + courseId + '">' + (isPass ? '确认通过' : '确认驳回') + '</button>');
  }

  /* 模板表单（编辑 / 复制后编辑）：字段名做成下拉，避免「配了但不生效」的假规则 */
  function optHtml(list, v) {
    return list.map(function (x) { return '<option value="' + E(x[0]) + '"' + (String(v) === String(x[0]) ? ' selected' : '') + '>' + E(x[1]) + '</option>'; }).join('');
  }
  /* 动态规则行：按「当 [字段][关系][取值] → 则 [动作][字段]」的自然语序排列。
     条件下拉只列有取值口径的字段；目标字段下拉列全部字段清单。
     关系选「为空 / 不为空」时，取值格变成提示文字（原来那格也会被停用，避免误填）。 */
  function condValueHtml(idx, condField, curVal, op) {
    if (D.OPS_NEED_VALUE.indexOf(op || '等于') < 0) {
      return '<span style="display:inline-block;line-height:30px;font-size:12px;color:#94a3b8">（不需要取值）</span>';
    }
    var key = D.fieldKeyOf(condField) || condField;
    var opts = key ? D.optionsOf(key) : [];
    if (!opts.length) return '<input type="text" data-dcq-dyn-val="' + idx + '" value="' + E(curVal) + '" placeholder="该字段无预设值">';
    return '<select data-dcq-dyn-val="' + idx + '">' +
      '<option value=""' + (!curVal ? ' selected' : '') + '>（请选择）</option>' +
      opts.map(function (o) {
        return '<option value="' + E(o) + '"' + (String(curVal) === String(o) ? ' selected' : '') + '>' + E(o) + '</option>';
      }).join('') + '</select>';
  }
  /* 动态规则行：按「当 [字段][关系][取值] → 则 [动作][字段]」的自然语序排列。
     列标题只在第一行显示（由调用方渲染表头），后续行不再重复标签，避免每行都顶着「字段/关系/取值」。 */
  function dynRuleRow(d, i) {
    var targetOpts = D.TPL_FIELDS.map(function (k) { return [k, D.tplFieldLabel(k)]; });
    var condOpts = D.COND_FIELDS.map(function (lbl) { var k = D.fieldKeyOf(lbl) || lbl; return [k, D.tplFieldLabel(k)]; });
    var opOpts = D.OPS.map(function (x) { return [x, x]; });
    var actOpts = D.RULE_ACTIONS.map(function (x) { return [x, x]; });
    var curTarget = D.ruleTargetKey(d) || '';
    var curCond = D.fieldKeyOf(d.condField) || d.condField || '';
    var curOp = d.op || '等于';
    return '<div style="display:grid;grid-template-columns:auto 1.1fr .8fr 1.2fr auto auto .9fr 1.1fr auto;gap:6px;align-items:center;margin-bottom:6px" data-dcq-dyn-row="' + i + '">' +
      '<div style="font-size:12.5px;font-weight:600;color:#244765">当</div>' +
      '<div><select data-dcq-dyn-cond="' + i + '" title="条件字段">' + optHtml(condOpts, curCond) + '</select></div>' +
      '<div><select data-dcq-dyn-op="' + i + '" title="关系">' + optHtml(opOpts, curOp) + '</select></div>' +
      '<div><span data-dcq-dyn-valbox="' + i + '">' + condValueHtml(i, curCond, d.value || '', curOp) + '</span></div>' +
      '<div style="font-size:12.5px;font-weight:600;color:#244765">则</div>' +
      '<div><select data-dcq-dyn-act="' + i + '" title="动作">' + optHtml(actOpts, d.action || '显示') + '</select></div>' +
      '<div><select data-dcq-dyn-show="' + i + '" title="受控字段">' + optHtml(targetOpts, curTarget) + '</select></div>' +
      '<div><a href="javascript:void(0)" class="qc-link" data-qc="dcq:tpl:dyndel:' + i + '">删除</a></div></div>';
  }
  /* 规则列表的表头（只出现一次）：列宽与 dynRuleRow 的 grid 模板逐段对齐 */
  function dynRuleHead() {
    var g = 'display:grid;grid-template-columns:auto 1.1fr .8fr 1.2fr auto auto .9fr 1.1fr auto;gap:6px';
    return '<div style="' + g + ';margin-bottom:4px;font-size:11.5px;color:#8a94a6">' +
      '<div></div><div>字段</div><div>关系</div><div>取值</div><div></div><div>动作</div><div>字段</div><div></div></div>';
  }
  /* 弹窗临时状态（未保存）：规则行增删时先回读控件值再重绘 */
  var STT = { dyn: [], def: [] };
  function readDynRows() {
    var out = [], els = document.querySelectorAll ? document.querySelectorAll('[data-dcq-dyn-show]') : [];
    for (var i = 0; i < els.length; i++) {
      var idx = els[i].getAttribute('data-dcq-dyn-show');
      var condSel = document.querySelector('[data-dcq-dyn-cond="' + idx + '"]');
      var opSel = document.querySelector('[data-dcq-dyn-op="' + idx + '"]');
      var actSel = document.querySelector('[data-dcq-dyn-act="' + idx + '"]');
      var condKey = condSel ? condSel.value : '';
      var op = opSel ? opSel.value : '等于';
      var valEl = document.querySelector('[data-dcq-dyn-val="' + idx + '"]');
      out.push({
        action: actSel ? actSel.value : '显示',
        show: D.tplFieldLabel(els[i].value),          /* 存中文名，跨版本可读 */
        showKey: els[i].value,
        condField: D.tplFieldLabel(condKey),
        condKey: condKey,
        op: op,
        value: (D.OPS_NEED_VALUE.indexOf(op) >= 0 && valEl) ? String(valEl.value || '').trim() : ''
      });
    }
    return out;
  }
  function rerenderDynRows() {
    var box = document.querySelector('[data-dcq-dyn-list]');
    if (box) box.innerHTML = dynRuleHead() + STT.dyn.map(function (d, i) { return dynRuleRow(d, i); }).join('');
  }
  /* 改了某行的「当字段」或「关系」→ 该行取值下拉跟着换
     （换字段换可选取值；换成 为空/不为空 时取值整格变成提示文字） */
  function refreshCondValue(idx) {
    var condEl = document.querySelector('[data-dcq-dyn-cond="' + idx + '"]');
    var opEl = document.querySelector('[data-dcq-dyn-op="' + idx + '"]');
    var box = document.querySelector('[data-dcq-dyn-valbox="' + idx + '"]');
    if (!condEl || !box) return;
    box.innerHTML = condValueHtml(idx, condEl.value, '', opEl ? opEl.value : '等于');
  }
  /* 详情页字段显示：未勾选即「在详情页隐藏」，写入模板 detailHidden（不改评分口径 hiddenFields） */
  function readDetailVisFields() {
    var hid = [], els = document.querySelectorAll ? document.querySelectorAll('[data-dcq-detail-vis]') : [];
    for (var i = 0; i < els.length; i++) if (!els[i].checked) hid.push(els[i].getAttribute('data-dcq-detail-vis'));
    return hid;
  }
  /* 默认展示内容：一行 = 「字段 → 无数据时展示的文本」。
     字段下拉取自「① 字段显示」清单（D.TPL_CORE_FIELDS），文本用编辑框（自由填写，不做下拉）。
     列标题只在第一行显示（见 defRuleHead），后续行不再重复标签。 */
  function defRuleRow(r, i) {
    var opts = D.TPL_CORE_FIELDS.map(function (k) { return [k, D.tplFieldLabel(k)]; });
    return '<div style="display:grid;grid-template-columns:1.1fr 1.6fr auto;gap:8px;align-items:center;margin-bottom:6px" data-dcq-def-row="' + i + '">' +
      '<div><select data-dcq-def-field="' + i + '" title="字段">' + optHtml(opts, r.field || '') + '</select></div>' +
      '<div><input type="text" data-dcq-def-text="' + i + '" value="' + E(r.text || '') + '" placeholder="如：未开始 / 无 / 待补录"></div>' +
      '<div><a href="javascript:void(0)" class="qc-link" data-qc="dcq:tpl:defdel:' + i + '">删除</a></div></div>';
  }
  function defRuleHead() {
    return '<div style="display:grid;grid-template-columns:1.1fr 1.6fr auto;gap:8px;margin-bottom:4px;font-size:11.5px;color:#8a94a6">' +
      '<div>字段</div><div>无数据时展示</div><div></div></div>';
  }
  /* 回读默认展示规则（跳过未选字段的行） */
  function readDefaultRules() {
    var out = [], els = document.querySelectorAll ? document.querySelectorAll('[data-dcq-def-field]') : [];
    for (var i = 0; i < els.length; i++) {
      var idx = els[i].getAttribute('data-dcq-def-field');
      var field = String(els[i].value || '').trim();
      if (!field) continue;
      var txtEl = document.querySelector('[data-dcq-def-text="' + idx + '"]');
      out.push({ field: field, text: txtEl ? String(txtEl.value || '').trim() : '' });
    }
    return out;
  }
  function rerenderDefRows() {
    var box = document.querySelector('[data-dcq-def-list]');
    if (box) box.innerHTML = defRuleHead() + STT.def.map(function (r, i) { return defRuleRow(r, i); }).join('');
  }
  function tplFormModal(t) {
    t = t || {};
    var hid = (t.hiddenFields || []).slice();
    var dhid = (t.detailHidden || []).slice();
    var dyn = (t.dynamicFields || []).slice();
    if (!dyn.length) dyn.push({ action: '显示', show: '切口愈合等级', condField: '手术方式', op: '等于', value: '根治性切除' });
    STT.dyn = dyn.slice();
    /* ① 字段显示：直接列详情页实际展示的字段，顺序一致；勾掉即详情页该单元格不显示。
       与完整性评分口径（hiddenFields）分开存，互不影响。 */
    var visRows = D.DETAIL_FIELDS.map(function (label) {
      return '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#334155;font-weight:400;margin:1px 10px 1px 0">' +
        '<input type="checkbox" style="width:auto" data-dcq-detail-vis="' + E(label) + '"' + (dhid.indexOf(label) < 0 ? ' checked' : '') + '> ' + E(label) + '</label>';
    }).join('');
    /* 默认展示内容：可增删的规则行，每行「字段（下拉，取自 ① 字段显示）→ 无数据时展示（编辑框）」 */
    var defs0 = D.defaultRules(t);
    STT.def = defs0.slice();
    var defRows = defs0.length
      ? defRuleHead() + defs0.map(function (r, i) { return defRuleRow(r, i); }).join('')
      : '<div style="font-size:12.5px;color:#94a3b8;padding:2px 0 6px">暂未配置默认展示规则；不配置时字段无数据就显示「缺失」</div>';
    modal('编辑癌种专属病程模板 · ' + E(t.id || '') + ' ' + E(t.name || ''),
      '<div class="dcq-form">' +
      formRow('模板名称<font class="dcq-fldreq">*必填</font>', '<input type="text" id="dcqf-t-name" value="' + E(t.name || '') + '" placeholder="例如：肺癌根治术后病程模板">') +
      '<div><label>癌种适用范围（可多选，同一癌种只启用一个版本）</label><div class="dcq-ck">' +
      D.CANCERS.map(function (c) { return '<label><input type="checkbox" class="dcq-tc" value="' + E(c) + '"' + ((t.cancerTypes || []).indexOf(c) >= 0 ? ' checked' : '') + '> ' + E(c) + '</label>'; }).join('') + '</div></div>' +
      '<div class="row2">' + formRow('版本号', '<input type="number" id="dcqf-t-ver" value="' + (t.version || 1) + '" min="1">') +
      formRow('启用状态', sel('dcqf-t-state', D.TPL_STATES, t.state || '停用')) + '</div>' +
      '<div><label>① 字段显示：与病程详情页字段一一对应，勾掉的字段在详情页不显示（不影响完整性评分口径）</label>' +
      '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 6px">' + visRows + '</div></div>' +
      '<div><label>② 字段联动规则：按「当 [字段][关系][取值] → 则 [动作][字段]」阅读</label>' +
      '<div data-dcq-dyn-list>' + dynRuleHead() + dyn.map(function (d, i) { return dynRuleRow(d, i); }).join('') + '</div>' +
      '<div style="margin-top:4px"><button class="btn btn-ghost btn-sm" data-qc="dcq:tpl:dynadd">+ 添加字段联动规则</button></div></div>' +
      '<div><label>③ 默认展示内容：字段<b>没有数据</b>时页面默认显示什么（如「放化疗方案」无数据时显示「未开始」）；只影响展示，不改写病程数据</label>' +
      '<div data-dcq-def-list>' + defRows + '</div>' +
      '<div style="margin-top:4px"><button class="btn btn-ghost btn-sm" data-qc="dcq:tpl:defadd">+ 添加默认展示规则</button></div></div>' +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="dcq:tpl:save:' + E(t.id || '') + '">保存模板</button>');
  }
  /* 规则体检不再是独立弹窗：合法性在保存/启用时强校验，列表已标出无效条数；模板详情弹窗已随「详情」按钮一并移除 */

  /* ==================== 单条关联的添加 / 删除弹窗（详情页关联卡） ==================== */
  /* 添加：只列该患者自己的、尚未绑定的记录；一条都没有时明说占位，不给空下拉。 */
  function linkFieldAddModal(courseId, field) {
    var c = D.courseById(courseId);
    var label = D.LINK_LABEL[field];
    if (!c) return;
    var cands = D.linkCandidates(courseId, field);
    var cur = D.linkOf(courseId) || {};
    var rest = cands.filter(function (x) { return x.id !== cur[field]; });
    if (!rest.length) {
      modal('添加' + label + '关联 · ' + c.id,
        '<div style="padding:26px 0;text-align:center;color:#94a3b8;font-size:13px">暂无相关数据</div>' +
        '<div class="dcq-note2">患者 <b>' + E(c.patientId) + '（' + E(c.patientName) + '）</b>暂无可关联的' +
        E(label) + '。该病程会计入「关联数据缺失预警」，待来源系统同步后重新进入本页即可选择。</div>',
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    modal('添加' + label + '关联 · ' + c.id,
      '<div class="dcq-form">' +
      '<div class="dcq-note2">只列出患者 <b>' + E(c.patientId) + '（' + E(c.patientName) + '）</b>自己的' +
      E(label) + '；关联后系统会立即复校评分与质控状态。</div>' +
      formRow('选择' + E(label) + '<font class="dcq-fldreq">*必选</font>',
        '<select id="dcqf-lk-ent">' + rest.map(function (x) {
          return '<option value="' + E(x.id) + '">' + E(x.label) + '</option>';
        }).join('') + '</select>') +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="dcq:linkfield:add:do:' + field + ':' + courseId + '">确认添加</button>');
  }

  /* 删除：二次确认 + 原因；明确写出「只解除这一类，其它两类不受影响」 */
  function linkFieldDelModal(courseId, field) {
    var c = D.courseById(courseId);
    var label = D.LINK_LABEL[field];
    var link = D.linkOf(courseId);
    if (!c || !link || !link[field]) return;
    var ent = field === 'tnmId' ? D.tnmById(link[field])
      : field === 'pathId' ? D.pathById(link[field]) : D.medById(link[field]);
    var desc = field === 'tnmId' ? (ent ? ent.id + ' · ' + ent.tnm + ' · ' + ent.stage + ' 期 · v' + ent.version : link[field])
      : field === 'pathId' ? (ent ? ent.id + ' · ' + ent.histoName : link[field])
        : (ent ? ent.id + ' · ' + ent.drugName + ' · ' + ent.usage + ' · ' + ent.days + ' 天' : link[field]);
    modal('删除' + label + '关联 · 二次确认',
      '<div class="dcq-form">' +
      '<div class="dcq-note2" style="border-color:#f0c9a8;background:#fffbf6">' +
      '即将解除病程 <b>' + E(c.id) + '</b> 与 ' + E(label) + ' <b>' + E(desc) + '</b> 的关联。<br>' +
      '只解除这一类，另外两类关联保持不变；解除后该病程会重新计入缺失预警，质控评分同步复校。<br>' +
      '<span style="color:#b42335">解除后系统不会自动重新匹配（除非你在本页手动「+ 添加」）。</span></div>' +
      formRow('解除原因', sel('dcqf-lkf-reason',
        ['误绑他人记录', '关联对象已作废', '记录信息有误待补录', '重复关联', '其它'], '误绑他人记录')) +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-danger btn-sm" data-qc="dcq:linkfield:del:do:' + field + ':' + courseId + '">确认解除关联</button>');
  }

  /* 导出该病程全部关联数据（Excel） */
  function exportCourseLinks(courseId) {
    var pack = D.exportLinkFields(courseId);
    if (!pack) { toast('病程记录不存在', true); return; }
    D.exportXls('病程关联数据_' + courseId,
      ['关联类型', '关联ID', '内容摘要', '状态说明', '一致性校验'],
      pack.rows);
    toast('已导出病程 ' + courseId + ' 的关联数据（Excel）');
  }

  /* ==================== 导出 ==================== */
  /* 统一导出分派：dcq:export:pending | tpl | links */
  function exportById(a) {
    var k = a.slice('dcq:export:'.length);
    if (k === 'pending') { exportPending(); return; }
    if (k === 'tpl') { exportTemplates(); return; }
    if (k === 'links') { exportAllLinks(); return; }
  }
  /* R8：导出全系统「病程 × TNM / 病理 / 用药」关联映射清单（结构化 CSV，备份 / 迁移） */
  function exportAllLinks() {
    D.exportCsv('病程关联数据映射清单',
      ['关联ID', '病程ID', '患者ID', 'TNM分期ID', 'TNM分期', '病理ID', '病理类型', '用药记录ID', '用药方案', '关联状态', '一致性结果'],
      D.links().map(function (l) {
        var cc = D.courseById(l.courseId), t = D.tnmById(l.tnmId), ph = D.pathById(l.pathId), m = D.medById(l.medId);
        return [l.id, l.courseId, cc ? cc.patientId : '', l.tnmId, t ? t.tnm + ' ' + t.stage : '',
          l.pathId, ph ? ph.histoName : '', l.medId, m ? m.drugName : '',
          l.state, D.consistencyIssues(l).map(function (x) { return x.level + '：' + x.detail; }).join('；') || '通过'];
      }));
    toast('已导出全量关联映射清单（' + D.links().length + ' 条，CSV）');
  }

  function exportPending() {
    var list = D.courses().filter(function (c) { return c.qcState === '待质控' || c.qcState === '需重新审核'; });
    D.exportCsv('待质控病程数据', ['病程ID', '患者ID', '患者姓名', '癌种类型', '手术方式', '手术日期', '麻醉方式', '切口愈合等级', '放化疗方案', '术后30天并发症', '病理诊断名称', '出院主要诊断', '离院方式', '记录时间', '记录人', '质量评分', '质控状态', '重审原因'],
      list.map(function (c) { return [c.id, c.patientId, c.patientName, c.cancerType, c.surgery, c.operDate, c.anesMode, c.healingGrade, c.therapy, c.complication, c.pathDiag, c.dischargeDiag, c.leaveWay, c.recordTime, c.recorder, c.score, c.qcState, c.reauditNote]; }));
    toast('已导出待质控病程 ' + list.length + ' 份（CSV，供线下人工核对或系统补录）');
  }
  function exportTemplates() {
    D.exportCsv('病程模板配置清单', ['模板ID', '模板名称', '癌种适用范围', '版本', '启用状态', '字段显示', '字段联动规则', '默认展示内容', '更新时间'],
      D.templates().map(function (t) {
        return [t.id, t.name, (t.cancerTypes || []).join('/'), 'v' + t.version, t.state,
          (t.dynamicFields || []).map(function (d) { return d.show + '|' + d.condField + d.op + d.value; }).join('；'),
          D.defaultRules(t).map(function (r) { return D.tplFieldLabel(r.field) + '=' + r.text; }).join('；'),
          t.updatedAt];
      }));
    toast('已导出病程模板配置清单（CSV，含字段显示 / 字段联动 / 默认展示内容）');
  }
  /* ==================== 页面分发 / 路由 ==================== */
  /* 进入页面即做两件系统动作（后台静默，不弹窗、不占按钮）：
     ① 按患者ID自动绑定 TNM / 病理 / 用药（R1–R3 的「接收并绑定」）
     ② 复校评分、问题清单与质控状态（D1/D2/D5/D6）
     用户打开台账/详情看到的必须是「当前数据算出来的结果」，而不是上次点过按钮时的结果。 */
  var recheckInfo = null;
  function autoRecheck() {
    try {
      D.autoBindAll();
    } catch (e) { /* 绑定失败不阻塞页面 */ }
    try {
      recheckInfo = D.reconcileAll();
    } catch (e) {
      recheckInfo = null;
    }
    return recheckInfo;
  }
  function renderPageId(id) {
    if (id.indexOf('dcq-case|') === 0) {
      var c = D.courseById(id.slice(9));
      if (!c) return U.head('病程记录不存在', '', '', false, '<button class="btn btn-ghost btn-sm" data-qc="dcq:back">← 返回</button>') + U.note('未找到该病程ID对应的记录。', true);
      return renderDetail(c);
    }
    /* 视图由 pageId 决定，不再依赖上一次的 ST.tab；
       dcq-workbench 为父级兼容 id，恒等于病程记录。 */
    var tab = tabOfPage(id);
    ST.tab = tab;
    return tab === '模板配置' ? renderTemplates() : renderCourses();
  }
  function openCase(id) {
    ST.tab = 'DETAIL'; ST.detailId = id;
    resetFocus();
    if (typeof U.closeModal === 'function') U.closeModal();
    try { history.replaceState(null, '', '#dcq-case|' + id); } catch (e) {}
    window.renderPage('dcq-case|' + id);
  }
  function back() {
    /* 详情页只从病程记录进入，返回恒回 dcq-course */
    var target = 'dcq-course';
    ST.tab = '病程记录'; ST.detailId = '';
    resetFocus();
    try { history.replaceState(null, '', '#' + target); } catch (e) {}
    window.renderPage(target);
    /* 宿主导航（菜单高亮 / 面包屑）只是增强：放在自己重绘之后，
       既保证「返回」一定生效，也不会因宿主行为把渲染顺序打乱 */
    if (typeof window.navigateTo === 'function') {
      try { window.navigateTo(target); } catch (e) { /* 宿主异常不影响返回 */ }
    }
  }

  /* ==================== 事件代理 ==================== */
  /* 弹窗内跳转统一走这里：先关弹窗再导航。
     原实现把「去修正」指向详情页，但页面本身就在工作台，弹窗遮罩又不会自己消失，
     用户看到的就是「点了没反应」——这是本模块此前最大的闭环断点。 */
  function gotoCourse(id, act) {
    if (typeof U.closeModal === 'function') U.closeModal();
    if (act === 'edit') {
      var c = D.courseById(id);
      if (!c) { toast('病程记录不存在', true); return; }
      return;
    }
    openCase(id);
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qc') || '';
    /* 只处理本模块 dcq: 前缀与分页，绝不碰通用 filter:* */
    if (a.indexOf('dcq:') !== 0 && !/^(dcqco|dcqtpl|dcqlnk):page:/.test(a)) return;
    function arg(pre) { return a.slice(pre.length); }
    function has(pre) { return a.indexOf(pre) === 0; }

    /* 页内 tabs 已移除；旧的 dcq:tab:<名称> 保留为内部导航兼容入口，
       直接转成侧栏两个下级菜单的 pageId（宿主 navigateTo 会更新菜单高亮 / 面包屑）。 */
    if (has('dcq:tab:')) {
      var oldTab = arg('dcq:tab:');
      var tgt = oldTab === '模板配置' ? 'dcq-template' : 'dcq-course';
      ST.tab = tabOfPage(tgt); ST.detailId = ''; resetFocus();
      try { history.replaceState(null, '', '#' + tgt); } catch (e) {}
      /* 先自己渲染（保证脱离宿主也能工作，测试桩里 navigateTo 是空函数），
         再让宿主 navigateTo 同步菜单高亮 / 面包屑（真实宿主会再渲染一次，幂等）。 */
      window.renderPage(tgt);
      if (typeof window.navigateTo === 'function') {
        try { window.navigateTo(tgt); } catch (e) {}
      }
      return;
    }
    if (a === 'dcq:back') { back(); return; }
    /* 审核：dcq:review:<pass|reject>:<ID> 打开弹窗；dcq:review:do:<...> 提交 */
    if (has('dcq:review:')) {
      var rv = arg('dcq:review:').split(':');
      if (rv[0] === 'do') {
        var kindRv = rv[1], cidRv = rv[2], noteRv = val('dcqf-rv-note');
        if (!noteRv) { toast('请填写' + (kindRv === 'pass' ? '审核意见' : '驳回原因'), true); return; }
        var resRv = kindRv === 'pass' ? D.reviewCourse(cidRv, { to: '校验通过', note: noteRv })
          : D.rejectCourse(cidRv, noteRv);
        U.closeModal(); toast(resRv.msg, !resRv.ok);
        if (resRv.ok) refresh();
        return;
      }
      reviewModal(rv[0], rv[1]);
      return;
    }
    /* 筛选 */
    if (a === 'dcq:filter:apply:co') { var vf = readFilter(); ST.filter = { cancer: vf.cancer || '全部', qc: vf.qc || '全部', kw: vf.kw || '', miss: vf.miss || '全部' }; ST.page.course = 1; refresh(); return; }
    if (a === 'dcq:filter:reset:co') { ST.filter = { cancer: '全部', qc: '全部', kw: '' }; ST.page.course = 1; refresh(); return; }
    if (a === 'dcq:filter:apply:tpl') { var vt = readFilter(); ST.tplFilter = { cancer: vt.cancer || '全部', state: vt.state || '全部', kw: vt.kw || '' }; ST.page.tpl = 1; refresh(); return; }
    if (a === 'dcq:filter:reset:tpl') { ST.tplFilter = { cancer: '全部', state: '全部', kw: '' }; ST.page.tpl = 1; refresh(); return; }

    /* 分页 */
    var pm = /^(dcqco|dcqtpl):page:(\d+)$/.exec(a);
    if (pm) { var key = { dcqco: 'course', dcqtpl: 'tpl' }[pm[1]]; ST.page[key] = parseInt(pm[2], 10) || 1; refresh(); return; }

    /* 页签① 病程记录动作
       校验/评分/并发症判定已改为进入页面与保存后自动完成（见 autoRecheck），
       这里只保留真正的写操作。下面这些 action 名保留为兼容旧链接，行为是定位到列表而不是「再跑一次校验」。 */
    if (a === 'dcq:check:complete' || a === 'dcq:score:all' || a === 'dcq:check:comp') {
      ST.filter = { cancer: '全部', qc: '全部', kw: '', miss: 'yes' };
      ST.tab = '病程记录'; ST.page.course = 1; refresh();
      toast('已筛出存在问题的病程；校验随数据实时进行，无需手动触发');
      return;
    }
    /* 09 关联数据核验：R1–R3 显式重跑接收并绑定 / R7 删除无效关联关系 */
    if (has('dcq:link:rebind:')) {
      var rbId = arg('dcq:link:rebind:');
      var rb = D.autoBind(rbId);
      refresh();
      toast(rb && rb.picked && rb.picked.length
        ? '已接收并绑定 ' + rb.picked.length + ' 类关联数据（' + rb.picked.join('、') + '）'
        : '无新增可绑定数据，当前关联关系已是最新');
      return;
    }
    if (has('dcq:link:remove:')) {
      var rmId = arg('dcq:link:remove:');
      var doRemove = function () {
        var rr = D.removeLink(rmId, '管理员删除无效关联');
        U.closeModal(); toast(rr.msg, !rr.ok); if (rr.ok) refresh();
      };
      if (typeof showConfirm === 'function') showConfirm('删除无效关联', '确认删除关联记录 ' + rmId + ' 吗？删除后立即复校评分与质控状态。', doRemove);
      else doRemove();
      return;
    }
    if (has('dcq:export:')) { exportById(a); return; }
    if (has('dcq:detail:')) { openCase(arg('dcq:detail:')); return; }
    if (has('dcq:goto:edit:')) { gotoCourse(arg('dcq:goto:edit:'), 'edit'); return; }

    /* 页签② 模板动作：保留 编辑 / 复制新版 / 删除 / 启停；不提供新增与详情 */
    if (a === 'dcq:tpl:check') { refresh(); toast('规则合法性在保存与启用时强校验'); return; }
    if (has('dcq:tpl:edit:')) { var te = D.tplById(arg('dcq:tpl:edit:')); if (te) tplFormModal(te); return; }
    if (a === 'dcq:tpl:dynadd') {
      STT.dyn = readDynRows();
      STT.dyn.push({ action: '显示', show: '切口愈合等级', condField: '手术方式', op: '等于', value: '' });
      rerenderDynRows(); return;
    }
    if (has('dcq:tpl:dyndel:')) {
      STT.dyn = readDynRows();
      STT.dyn.splice(parseInt(arg('dcq:tpl:dyndel:'), 10) || 0, 1);
      rerenderDynRows(); return;
    }
    /* 默认展示内容：加行 / 删行（与字段联动规则同一套「先回读再重绘」做法） */
    if (a === 'dcq:tpl:defadd') {
      STT.def = readDefaultRules();
      var usedK = STT.def.map(function (r) { return r.field; });
      var freeK = D.TPL_CORE_FIELDS.filter(function (k) { return usedK.indexOf(k) < 0; })[0] || '';
      STT.def.push({ field: freeK, text: '' });
      rerenderDefRows(); return;
    }
    if (has('dcq:tpl:defdel:')) {
      STT.def = readDefaultRules();
      STT.def.splice(parseInt(arg('dcq:tpl:defdel:'), 10) || 0, 1);
      rerenderDefRows(); return;
    }
    if (has('dcq:tpl:copy:')) {
      var cp2 = D.copyTemplate(arg('dcq:tpl:copy:')); U.closeModal(); toast(cp2.msg, !cp2.ok); if (cp2.ok) refresh(); return;
    }
    if (has('dcq:tpl:del:')) {
      var tid = arg('dcq:tpl:del:');
      if (typeof showConfirm === 'function') showConfirm('删除病程模板', '确认删除模板 ' + tid + ' 吗？启用中的模板、以及已被病程引用的模板都不可删除。', function () {
        var rd2 = D.deleteTemplate(tid); U.closeModal(); toast(rd2.msg, !rd2.ok); refresh();
      });
      return;
    }
    if (has('dcq:tpl:save:')) {
      var target3 = arg('dcq:tpl:save:');
      if (!target3) { toast('请从模板列表「编辑」进入后再保存', true); return; }
      var ctypes = [];
      var cks = document.querySelectorAll ? document.querySelectorAll('.dcq-tc:checked') : [];
      for (var ci = 0; ci < cks.length; ci++) ctypes.push(cks[ci].value);
      var tpl = {
        id: target3, name: val('dcqf-t-name'), cancerTypes: ctypes, version: parseInt(val('dcqf-t-ver'), 10) || 1,
        state: val('dcqf-t-state'),
        hiddenFields: hid,
        detailHidden: readDetailVisFields(),
        dynamicFields: readDynRows(),
        defaults: readDefaultRules()
        /* 不再携带 desc：说明字段已从界面移除，保存时保持原值不被清空 */
      };
      var tsave = D.saveTemplate(tpl);
      U.closeModal(); toast(tsave.msg, !tsave.ok); if (tsave.ok) refresh(); return;
    }
    /* 详情页「该病程的全部关联数据」的单条增删与导出。
       动作串格式：
         dcq:linkfield:export:<courseId>
         dcq:linkfield:add:<field>:<courseId>
         dcq:linkfield:add:do:<field>:<courseId>
         dcq:linkfield:del:<field>:<courseId>
         dcq:linkfield:del:do:<field>:<courseId>
       先匹配带 do: 的两段式，再匹配一段式，避免 add 前缀把 add:do 一并吞掉。 */
    if (has('dcq:linkfield:')) {
      var lf = arg('dcq:linkfield:').split(':');
      var lfOp = lf[0];
      if (lfOp === 'export') { exportCourseLinks(lf[1]); return; }
      if (lfOp === 'add' && lf[1] === 'do') {
        var rAdd = D.setLinkField(lf[3], lf[2], val('dcqf-lk-ent'), { manual: true });
        U.closeModal(); toast(rAdd.msg, !rAdd.ok); if (rAdd.ok) refresh(); return;
      }
      if (lfOp === 'del' && lf[1] === 'do') {
        var rDel = D.setLinkField(lf[3], lf[2], '', { manual: true, reason: val('dcqf-lkf-reason') });
        U.closeModal(); toast(rDel.msg, !rDel.ok); if (rDel.ok) refresh(); return;
      }
      if (lfOp === 'add') { linkFieldAddModal(lf[2], lf[1]); return; }
      if (lfOp === 'del') { linkFieldDelModal(lf[2], lf[1]); return; }
      return;
    }
    /* 详情页（画像对齐版）交互：检查查看 / 文档调阅 / 时间线回溯与导出 / 流行病学导出 / 诊疗方案保存 */
    if (has('dcq:exam:view:')) {
      var exP = arg('dcq:exam:view:').split(':');
      var profEx = D.courseProfileOf(exP[0]);
      var exItem = profEx && profEx.exams[parseInt(exP[1], 10)];
      if (exItem) {
        modal('检查检验结果 · ' + E(exItem.name),
          '<div class="dcq-form">' +
          '<div class="dcq-note2"><b>' + E(exItem.name) + '</b>（' + E(exItem.kind) + ' · ' + E(exItem.date) + ' · ' + E(exItem.org) + '）<br>' +
          '可信度：' + E(exItem.conf) + ' · 质量评分：' + exItem.score + ' 分</div>' +
          '<div style="padding:10px 12px;border:1px solid #e2ecea;border-radius:6px;background:#fafdfd;line-height:1.7">' + E(exItem.result) + '</div>' +
          '</div>',
          '<button class="btn btn-primary btn-sm" data-qc="modal:close">关闭</button>');
      }
      return;
    }
    if (has('dcq:tl:trace:')) {
      var listEl = document.getElementById('dcqTlList');
      if (listEl) {
        var nodes = listEl.querySelectorAll('.dcq-d-tli');
        for (var ti = 0; ti < nodes.length; ti++) nodes[ti].classList.add('trace');
      }
      toast('已高亮从结局到首诊的完整诊疗回溯链');
      return;
    }
    if (has('dcq:tl:csv:')) {
      var cidTl = arg('dcq:tl:csv:');
      var profTl = D.courseProfileOf(cidTl);
      if (profTl) {
        D.exportCsv('画像时间线_' + cidTl, ['日期', '事件类型', '来源', '事件描述'],
          profTl.timeline.map(function (nd) { return [nd.d, nd.type, nd.src, nd.c]; }));
        toast('已导出时间线（CSV）');
      }
      return;
    }
    /* 关联索引页签已移除：关联数据的增删导出都在详情页最后的「09 关联数据核验」里做 */
  });

  /* 模板启停开关 + 绑定弹窗病程切换 + 新增表单患者联动 + 时间线筛选 */
  document.addEventListener('change', function (ev) {
    var el = ev.target; if (!el || !el.getAttribute) return;
    if (el.id === 'dcqTlType') {
      var selT = el.value || '全部';
      var listEl = document.getElementById('dcqTlList');
      if (listEl) {
        var items = listEl.querySelectorAll('.dcq-d-tli');
        for (var k = 0; k < items.length; k++) {
          var tp = items[k].getAttribute('data-tl-type');
          items[k].style.display = (selT === '全部' || tp === selT) ? '' : 'none';
        }
      }
      return;
    }
    var tid2 = el.getAttribute('data-dcqtpl');
    if (tid2) {
      var st2 = D.toggleTemplate(tid2);
      if (st2 && st2.error) toast('模板规则不合法，未启用：' + st2.error, true);
      else if (st2) toast('模板 ' + tid2 + ' 已' + st2.state + (st2.closed && st2.closed.length ? '；同癌种旧版本已自动停用：' + st2.closed.join('、') : '') + (st2.state === '启用' ? '（后续复校按此模板规则计算）' : ''));
      refresh(); return;
    }
    var field3 = el.getAttribute('data-dcq-bind-course');
    if (field3) {
      var cid3 = String(el.value || '');
      var box = document.getElementById('dcqf-bind-ent');
      if (box) box.innerHTML = entOptions(cid3, field3);
      return;
    }
    /* 模板弹窗内改了「当字段」或「关系」→ 取值下拉跟着换 */
    var condIdx = el.getAttribute('data-dcq-dyn-cond');
    if (condIdx !== null && condIdx !== undefined && condIdx !== '') { refreshCondValue(condIdx); return; }
    var opIdx = el.getAttribute('data-dcq-dyn-op');
    if (opIdx !== null && opIdx !== undefined && opIdx !== '') { refreshCondValue(opIdx); return; }
  });

  /* ==================== 路由接管 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  /* 三个菜单 pageId（父 dcq-workbench 兼容 → 病程记录）+ 隐藏详情页。
     视图完全由 pageId 决定，不再看上一次的 ST.tab；菜单高亮 / 面包屑也跟着 pageId 走。 */
  function isDcqPage(id) {
    return id === 'dcq-workbench' || id === 'dcq-course' || id === 'dcq-template'
      || (typeof id === 'string' && id.indexOf('dcq-case|') === 0);
  }
  window.renderPage = function (id) {
    if (isDcqPage(id)) {
      var isDetail = (typeof id === 'string' && id.indexOf('dcq-case|') === 0);
      if (isDetail) {
        ST.tab = 'DETAIL'; ST.detailId = id.slice(9);
      } else {
        ST.detailId = '';
        resetFocus();
        /* dcq-workbench 是父级兼容 id，恒等于病程记录 */
        ST.tab = tabOfPage(id === 'dcq-workbench' ? 'dcq-course' : id);
      }
      /* 进页面前先复校：评分/阻塞数/状态一致性必须是当前数据算出来的 */
      autoRecheck();
      document.getElementById('pageContainer').innerHTML = renderPageId(id);
      /* 菜单高亮 / 面包屑用实际 pageId：详情页归到它的来源页 */
      var menuId = isDetail ? 'dcq-course' : (id === 'dcq-workbench' ? 'dcq-course' : id);
      if (typeof setActiveMenu === 'function') setActiveMenu(menuId);
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb(menuId, isDetail ? '病程记录详情' : '');
      if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent'); if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      return;
    }
    return baseRender.apply(this, arguments);
  };
  /* hash 直达详情页兜底（initApp 白名单已放行 dcq-case| 前缀） */
  document.addEventListener('DOMContentLoaded', function () {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
    if (h.indexOf('dcq-case|') !== 0) return;
    var id = h.slice(9);
    if (ST.tab === 'DETAIL' && ST.detailId === id) return;
    openCase(id);
  });

  window.DCQ = { state: ST, renderPageId: renderPageId, openCase: openCase, back: back, refresh: refresh };
})();


