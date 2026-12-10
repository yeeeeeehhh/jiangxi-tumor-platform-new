/* ============================================================================
 * course-qc.js — 专病病程质控 · 渲染层（window.DCQ）
 *
 * 单页 2 页签：病程记录 / 模板配置
 * 隐藏详情页：dcq-case|<病程ID>（菜单不占位）
 *
 * 21 个功能点入口：
 *   页签① 病程记录 D1 完整性校验 / D2 质量评分 / D3 查询详情 / D4 导出待质控 /
 *          D5 并发症合理性 / D6 标记重审
 *   页签② 模板配置 T1 新建癌种模板 / T2 动态字段规则 / T3 默认值规则 /
 *          T4 启用停用 / T5 模板详情 / T6 导出清单 / T7 复制新版本
 *   关联索引 R1~R8 收进详情页「质控审核 / 该病程的全部关联数据」两张卡内，
 *   不再单设页签（原页签③ 已删除）。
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
    '#pageContainer table.qc-tbl.dcq-flow td.dcq-date{white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important}'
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
    window.renderPage(ST.tab === 'DETAIL' ? 'dcq-case|' + ST.detailId : 'dcq-workbench');
  }
  function toast(msg, bad) { try { U.toast(msg, bad ? 'error' : 'success'); } catch (e) {} }
  function closeModal() { if (U.closeModal) U.closeModal(); }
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
  function tabs() {
    var list = [['病程记录', '专病病程记录'], ['模板配置', '病程模板配置']];
    return '<div class="qc-tabs">' + list.map(function (t) {
      return '<button class="' + (ST.tab === t[0] ? 'on' : '') + '" data-qc="dcq:tab:' + t[0] + '">' + t[0] + '</button>';
    }).join('') + '</div>';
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
      var cp = D.completeness(c);
      var issues = D.checkCourse(c);
      var blocked = issues.filter(function (x) { return x.level === '矛盾' || x.level === '缺失'; }).length;
      /* 判定原因：取首条阻塞/警告问题，与详情页「校验问题清单」同源；
         无问题时留 —，不写「符合」这类空话 */
      var reason = issues.filter(function (x) { return x.level === '矛盾' || x.level === '缺失' || x.level === '警告'; })[0];
      return {
        cells: [
          /* 居民 / 身份证：患者姓名 + 脱敏患者编号（本模块无身份证号，按患者ID脱敏展示） */
          { h: '<div class="qc-pf-cell"><span class="l1">' + E(c.patientName || '—') + '</span>' +
               '<span class="l2">' + E(maskPid(c.patientId)) + '</span></div>', cls: 'txt' },
          /* 指标 / 编码：病程编号（本模块的「指标」即质控对象 = 该份病程记录） */
          { h: '<div class="qc-pf-cell"><span class="l1">' + E(c.cancerType || '—') + '癌病程质控</span>' +
               '<span class="l2">' + E(c.id) + '</span></div>', cls: 'txt' },
          { h: U.badge(c.cancerType || '—', 'info'), cls: 'center c-short' },
          /* 医院 / 科室 / 医生：病程记录未采集机构与科室，留空并注明 */
          { h: '<span style="color:#94a3b8" title="病程记录未采集机构字段">—</span>', cls: 'txt c-short' },
          { h: '<div class="qc-pf-cell"><span class="l1">' + (c.recorder ? E(c.recorder) : '<span style="color:#b42335">记录人缺失</span>') + '</span>' +
               '<span class="l2">记录人</span></div>', cls: 'txt c-short' },
          /* 分子：是否计入有效质控（= 质控通过），与「质控状态」同源 */
          { h: qcPass(c.qcState) ? U.badge('是', 'success') : U.badge('否', 'caution'), cls: 'center c-short' },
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
      ['居民/身份证', '指标/编码', '癌种', '医院', '科室/医生', '分子', '业务日期', '判定原因', '质控状态', '操作'],
      rows, {
        compact: true, empty: '没有符合条件的病程记录',
        /* 不按内容 fit（会把长文本列撑到 1650px）：用百分比 + 换行，
           判定原因最宽（唯一要读的正文），其余只需识别。
           业务日期给 12%（@1280 约 120px），保证「2026-08-12 09:30」单行完整显示。 */
        widths: ['12%', '16%', '6%', '5%', '9%', '5%', '12%', '20%', '7%', '8%'],
        align: { 2: 'center', 5: 'center', 8: 'center' }
      });
    /* 短列禁止折行的标记类：qcUI.table 输出的 class 是「qc-tbl compact … fixed」，
       没有固定插入点，这里用正则补类，命中 .dcq-flow td.c-short 规则 */
    table = table.replace(/<table class="([^"]*)"/, '<table class="$1 dcq-flow"');

    return '<div class="dcq-page">' + head('专病病程记录台账 · 完整性 / 质量评分 / 并发症合理性') + tabs() + filter +
      U.card('', table + (list.length > PER ? U.pager(list.length, ST.page.course, PER, 'dcqco') : '')) +
      U.note('质量评分 = 字段完整性 40 分（癌种/手术/麻醉/切口/方案/并发症/病理/出院诊断/离院方式/记录人）+ 逻辑一致性 30 分（并发症合理性、关联矛盾、方案逻辑）+ 记录及时性 30 分（手术日期至记录时间 ≤7 天满分）。缺失项与评分由系统实时计算，点「详情」可看逐条问题与建议；整改由 EMR 补录后进入本页自动复校。') +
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

    return '<div class="dcq-page">' + head('病程模板配置 · 癌种专属模板') + tabs() + filter +
      U.card('模板配置清单', table) +
      U.note('每条模板均可「编辑」（字段显示 / 字段联动 / 默认展示内容）与「复制新版」；复制出的新版本默认停用，启用后同癌种旧版本自动停用。') +
      '</div>';
  }

  /* ==================== 详情页 ==================== */
  function renderDetail(c) {
    var sc = D.scoreOf(c);
    var issues = D.checkCourse(c);
    var link = D.linkOf(c.id);
    var anyLink = D.linkByCourseAny(c.id);

    /* 关联实体：TNM 分期在字段表里就要显示，因此提前取值（下方关联卡复用同一份） */
    var tnmEnt = link && link.tnmId ? D.tnmById(link.tnmId) : null;
    var pathEnt = link && link.pathId ? D.pathById(link.pathId) : null;
    var medEnt = link && link.medId ? D.medById(link.medId) : null;
    /* TNM 分期单元格：组合码 + 期别；未关联时给出可操作的提示，
       不在字段表里静默留空（分期是病程质控的关键佐证，缺了要一眼看见）。 */
    var tnmCellHtml = tnmEnt
      ? '<code>' + E(tnmEnt.tnm) + '</code> ' + U.badge(E(tnmEnt.stage) + ' 期', 'info') +
        ' <span style="color:#94a3b8;font-size:11.5px">' + E(tnmEnt.id) + '</span>'
      : '<span style="color:#b42335">未关联</span> <span style="color:#94a3b8;font-size:11.5px">（在下方「该病程的全部关联数据」中补绑）</span>';

    /* 版式对齐「六大绩效质控 ▸ 病例详情」（结构，不是字段）：
       页头（标题 + 关键标识 + 右侧动作）→ 四列键值字段表 → 质控结果
       → 问题清单 → 关联佐证 → 规则适用 → 留痕。单列自上而下，长文本走通栏。 */
    /* 页头动作：返回 + 审核。按状态机给出可用动作，有阻塞时「审核通过」置灰并写明原因。 */
    var headActs = '<button class="btn btn-ghost btn-sm" data-qc="dcq:back">← 返回病程台账</button>' +
      D.reviewActionsOf(c).map(function (a) {
        var cls = a.key === 'pass' ? 'btn-primary' : 'btn-ghost';
        return '<button class="btn ' + cls + ' btn-sm"' +
          (a.enabled ? '' : ' disabled title="' + E(a.reason) + '"') +
          ' data-qc="dcq:review:' + a.key + ':' + c.id + '">' + E(a.label) + '</button>';
      }).join('');
    var hd = U.head('专病病程记录详情',
      '病程ID ' + E(c.id) + ' · ' + E(c.patientName) + '（' + E(c.patientId) + '）· ' +
      E(c.cancerType) + '癌 · 记录于 ' + E(c.recordTime),
      '', false, headActs);

    /* 字段表：与「六大绩效质控 ▸ 病例详情」同一张四列键值表（键浅灰、值白底），
       成对字段占两列，长文本（重审原因）走通栏。 */
    function fieldTable(rows) {
      var html = rows.map(function (x) {
        if (!x || x.length < 4) return '<tr><th>' + x[0] + '</th><td colspan="3">' + x[1] + '</td></tr>';
        return '<tr><th>' + x[0] + '</th><td>' + x[1] + '</td><th>' + x[2] + '</th><td>' + x[3] + '</td></tr>';
      }).join('');
      return '<table class="dcq-res-tbl"><tbody>' + html + '</tbody></table>';
    }
    function miss(t) { return '<span style="color:#b42335">' + t + '</span>'; }

    /* 评分只占字段表一格：分数 + 等级，扣分理由由下方「质控审核」卡里的问题清单逐条给出，
       不再另开评分卡与构成明细表（与问题清单重复）。 */
    var grade = sc.total >= 85 ? '优秀' : sc.total >= 70 ? '合格' : '待整改';
    var gradeTone = sc.total >= 85 ? 'success' : sc.total >= 70 ? 'caution' : 'danger';
    var scoreCellHtml = '<span title="完整性 40 + 逻辑一致 30 + 及时性 30（关键字段填写率 ' +
      sc.completeness.pct + '%）；扣分项见下方「质控审核」问题清单">' +
      scoreCell({ score: sc.total }) + ' 分 ' + U.badge(grade, gradeTone) + '</span>';

    /* 字段表：按 TPL_FIELDS 的顺序与「字段显示」配置渲染，模板里能配的字段与详情页出现的字段一一对应。
       行格式：[左字段键, 左标签, 左值, 右字段键, 右标签, 右值]，成对行只有一侧被隐藏时另一侧通栏。 */
    var tplOfC = D.templateFor(c);
    /* 是否显示：模板「字段显示」开关 + 字段联动规则共同决定（规则可让核心字段也随条件消失） */
    function hid(k) { return k ? !D.fieldVisibleInCourse(c, tplOfC, k) : false; }
    /* 字段值的展示：有数据就显示值；没数据时显示模板配置的「默认展示内容」（灰色斜体并标注「默认」），
       两样都没有才显示「缺失」。默认内容只用于展示，不写回病程数据。 */
    function cell(k, fallback) {
      var dv = D.displayValue(c, tplOfC, k);
      if (dv.isDefault) {
        return '<span style="color:#64748b;font-style:italic" title="该字段暂无数据，按模板默认展示">' + E(dv.text) +
          '</span> <span style="color:#94a3b8;font-size:11px">（默认）</span>';
      }
      if (dv.text) return E(dv.text);
      return fallback == null ? miss('缺失') : fallback;
    }
    /* 病理切缘：不手工填写，取该病程关联病理报告的 margin（接口规范里病案首页无切缘节点，
       切缘的真实来源是病理报告）。未关联病理时给出明确指引，不静默留空。 */
    var pathMargCell = pathEnt
      ? E(pathEnt.histoName || '—') + ' <span style="color:#94a3b8;font-size:11px">（病理诊断 ' + E(pathEnt.id) + '）</span>'
      : miss('未关联病理诊断') + ' <span style="color:#94a3b8;font-size:11px">（取自病案首页病理诊断）</span>';
    var rawRows = [
      ['id', '病程ID', '<code>' + E(c.id) + '</code>', 'patientName', '患者姓名', E(c.patientName)],
      ['patientId', '患者ID', E(c.patientId), 'cancerType', '癌种类型', U.badge(c.cancerType || '—', 'info')],
      ['tnm', 'TNM 分期', tnmCellHtml, 'tnmVersion', '分期版本',
        tnmEnt ? 'v' + tnmEnt.version + ' <span style="color:#94a3b8">· ' + E(tnmEnt.assessedAt || '—') + ' 评估</span>' : '—'],
      ['surgery', '手术方式', cell('surgery', '—'), 'operDate', '手术日期', c.operDate ? E(c.operDate) : miss('缺失')],
      ['anesMode', '麻醉方式', cell('anesMode'), 'healingGrade', '切口愈合等级', cell('healingGrade')],
      ['therapy', '放化疗方案', cell('therapy', '—'), 'complication', '术后30天并发症', compBadge(c)],
      ['pathDiag', '病理诊断名称', cell('pathDiag'), 'dischargeDiag', '出院主要诊断', cell('dischargeDiag')],
      ['leaveWay', '离院方式', cell('leaveWay'), 'recordTime', '记录时间', E(c.recordTime)],
      ['recorder', '记录人', cell('recorder'), 'score', '质量评分', scoreCellHtml],
      ['qcState', '质控状态', qcBadge(c.qcState), 'pathRef', '病理诊断佐证', pathMargCell]
    ];
    var baseRows = [];
    rawRows.forEach(function (r) {
      var kL = r[0], kR = r[3] || '';
      var hL = hid(kL), hR = hid(kR);
      if (hL && hR) return;                            /* 两格都隐藏 → 整行不显示 */
      /* 成对行只隐藏其中一格时，剩下的那格用通栏（colspan=3），
         不留空的键值对，也不会出现「半张空表格」 */
      if (hR) { baseRows.push([r[1], r[2]]); return; }
      if (hL) { baseRows.push([r[4], r[5]]); return; }
      baseRows.push([r[1], r[2], r[4], r[5]]);
    });
    /* 模板动态字段命中的扩展字段：与标准字段同桌呈现；没填时同样优先展示模板默认内容 */
    D.activeDynamicFields(c, tplOfC).forEach(function (f) {
      if (!f.key || D.EXTRA_FIELDS.indexOf(f.key) < 0) return;
      var dv = D.displayValue(c, tplOfC, f.key);
      var html;
      if (dv.isDefault) {
        html = '<span style="color:#64748b;font-style:italic" title="该字段暂无数据，按模板默认展示">' + E(dv.text) +
          '</span> <span style="color:#94a3b8;font-size:11px">（默认）</span>';
      } else if (dv.text) {
        html = E(dv.text);
      } else {
        html = miss('缺失') + ' <span style="color:#94a3b8;font-size:11.5px">（模板动态字段）</span>';
      }
      baseRows.push([f.label, html]);
    });
    if (c.reauditNote) baseRows.push(['重审原因', E(c.reauditNote) +
      (c.reauditAt ? '　<span style="color:#94a3b8">' + E(c.reauditAt) + ' 通知 · 责任人 ' + E(c.reauditBy || '未指定') + '</span>' : '')]);

    var blocked = issues.filter(function (x) { return x.level === '矛盾' || x.level === '缺失'; }).length;
    var hidN = (tplOfC && tplOfC.hiddenFields) ? tplOfC.hiddenFields.length : 0;
    var baseCard = U.card('病程记录', fieldTable(baseRows),
      '字段来源：病案首页 CDR_6001 / inpatient_operation · 每次进入本页自动复校' + (hidN ? ' · 模板隐藏 ' + hidN + ' 个字段' : ''));

    /* 质控审核（闭环出口）：状态、阻塞统计、问题清单、流转说明原为两张卡，
       「阻塞 5 项」「整改后才能通过」在两卡里各说一遍 —— 合并成一张：
       顶部一行结论（状态 + 阻塞数 + 责任人），下面是问题清单本身，末尾一句下一步动作。
       问题清单沿用紧凑行（徽标 + 来源 + 说明 + 建议），无问题时只留一句结论。 */
    var toneOf = { '矛盾': 'danger', '缺失': 'danger', '警告': 'caution' };
    var issueHtml = issues.length
      ? '<div class="dcq-issues">' + issues.map(function (x) {
        var tone = toneOf[x.level] || 'info';
        return '<div class="it ' + tone + '">' + U.badge(x.level, tone) +
          '<span class="src">' + E(x.type) + '</span>' +
          '<span class="d">' + E(x.detail) + '</span>' +
          '<span class="sg">建议：' + E(x.suggest) + '</span></div>';
      }).join('') + '</div>'
      : U.note('字段完整性、动态字段、并发症合理性、记录及时性与关联一致性均未发现问题。');

    /* 结论行：状态 + 阻塞数 + 责任人压成一行（.dcq-res 无样式时会退化成竖排，这里显式 flex） */
    var reviewHtml = '<div class="dcq-res" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;' +
      'padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid #eef2f7">' +
      '<div style="font-size:12.5px;color:#64748b">当前状态</div>' + qcBadge(c.qcState) +
      '<div style="font-size:12.5px;color:#64748b;margin-left:12px">阻塞问题</div>' +
      '<b style="color:' + (blocked ? '#b42335' : '#15803d') + '">' + blocked + ' 项</b>' +
      (c.reauditBy ? '<div style="font-size:12px;color:#94a3b8;margin-left:auto">责任人 ' +
        E(c.reauditBy) + (c.reauditAt ? ' · ' + E(c.reauditAt) : '') + '</div>' : '') +
      '</div>' + issueHtml +
      '<div class="dcq-prev" style="margin-top:10px">' +
      (blocked
        ? '<span class="no">整改后由 EMR 补录并重新进入本页复校，阻塞问题清零方可「审核通过」。</span>'
        : '<span class="ok">阻塞问题已清零，可点上方「审核通过」完成闭环。</span>') +
      ' 审核通过需填写审核意见，将记入下方操作日志；已通过的记录可「驳回重审」退回。</div>';
    var reviewCard = U.card('质控审核', reviewHtml,
      c.qcState === '校验通过' ? '已通过' : '待审核');

    /* 关联数据：一材料一条目（编号 / 类型 / 状态在页眉，明细在正文），
       与「佐证材料索引」同构；一致性问题用同一套紧凑行。
       tnmEnt / pathEnt / medEnt 已在字段表前取好，这里直接复用。
       页眉右侧：已关联 → 删除（二次确认）；未关联 → 添加（仅从来源系统已有记录中选择）。 */
    function evi(no, field, title, ent, detail) {
      var bound = !!(link && link[field] && ent);
      var invalid = !bound && anyLink && anyLink[field] && anyLink.state === '无效';
      /* 未关联只区分两种情况，不做任何本页补录入口（源头数据由 EMR 维护）：
         ① 该患者有可选项（含人工解除过的）→ 提示已解除，可「+ 添加」重新选择
         ② 真的一条都没有 → 直接写「暂无相关数据」，等来源系统同步 */
      var candN = bound ? 0 : D.linkCandidates(c.id, field).length;
      var unboundNote = invalid ? '存在无效关联（' + E(anyLink.invalidReason || '') + '），可「+ 添加」重新选择'
        : candN ? '已解除关联（该患者有 ' + candN + ' 条可选记录）'
          : '暂无相关数据';
      var act = bound
        ? '<button class="btn btn-ghost btn-sm" data-qc="dcq:linkfield:del:' + field + ':' + c.id + '">删除</button>'
        : '<button class="btn btn-ghost btn-sm btn-add" data-qc="dcq:linkfield:add:' + field + ':' + c.id + '">+ 添加</button>';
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
    var cons = link ? D.consistencyIssues(link) : [];
    var boundN = [tnmEnt, pathEnt, medEnt].filter(Boolean).length;
    var missInfo = D.courseMissing(c.id);
    var linkCardHtml = U.card('该病程的全部关联数据',
      /* 缺失预警条：缺哪类直接点名，与下方条目的红色「预警」文案互为呼应 */
      (missInfo ? '<div class="dcq-warn" style="margin-bottom:10px">关联数据缺失预警：缺少 <b>' +
        E(missInfo.missing.join('、')) + '</b>。该病程因此计入质控不通过原因，请核实来源系统数据后重新进入本页。</div>' : '') +
      '<div class="dcq-evi-list">' +
      evi('1', 'tnmId', 'TNM 分期记录', tnmEnt, tnmEnt ? '<code>' + E(tnmEnt.id) + '</code> · ' + E(tnmEnt.tnm) +
        ' · ' + E(tnmEnt.stage) + ' 期 · v' + tnmEnt.version + ' · 评估于 ' + E(tnmEnt.assessedAt) : '') +
      evi('2', 'pathId', '病理诊断', pathEnt, pathEnt ? '<code>' + E(pathEnt.id) + '</code> · ' + E(pathEnt.histoName) +
        (pathEnt.histo ? '（' + E(pathEnt.histo) + '）' : '') + ' · 报告日期 ' + E(pathEnt.reportAt) : '') +
      evi('3', 'medId', '用药记录', medEnt, medEnt ? '<code>' + E(medEnt.id) + '</code> · ' + E(medEnt.drugName) +
        ' · ' + E(medEnt.usage) + ' · ' + medEnt.days + ' 天' + (medEnt.adverse ? ' · 有不良反应' : '') : '') +
      '</div>',
      '已关联 ' + boundN + ' / 3 类 · 一致性校验 ' + (cons.length ? cons.length + ' 项待核（见问题清单）' : '通过'),
      '<button class="btn btn-outline btn-sm" data-qc="dcq:linkfield:export:' + c.id + '">导出 Excel</button>');

    /* 操作日志：统一从全局留痕表按 courseId 取，不再在病程对象里冗余一份 */
    var logRows = D.logs().filter(function (l) { return l.courseId === c.id; }).map(function (l) {
      return { cells: [{ h: E(l.at), cls: 'txt' }, { h: E(l.actor), cls: 'txt' }, { h: E(l.action), cls: 'txt' }, { h: E(l.note || '—'), cls: 'txt' }] };
    });
    var logCard = U.card('病程操作日志与留痕',
      U.table(['时间', '操作人', '动作', '说明'], logRows,
        { compact: true, widths: ['18%', '14%', '22%', '46%'], empty: '暂无日志' }),
      logRows.length + ' 条');

    return '<div class="dcq-page">' + hd + baseCard + reviewCard + linkCardHtml + logCard + '</div>';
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
  /* 字段显示：未勾选即「隐藏」 */
  function readVisFields() {
    var hid = [], els = document.querySelectorAll ? document.querySelectorAll('[data-dcq-vis]') : [];
    for (var i = 0; i < els.length; i++) if (!els[i].checked) hid.push(els[i].getAttribute('data-dcq-vis'));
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
    var dyn = (t.dynamicFields || []).slice();
    if (!dyn.length) dyn.push({ action: '显示', show: '切口愈合等级', condField: '手术方式', op: '等于', value: '根治性切除' });
    STT.dyn = dyn.slice();
    /* 字段显示：与详情页「病程记录」卡片逐项对应（顺序一致），勾掉即该字段不显示 */
    var visRows = D.TPL_CORE_FIELDS.map(function (k) {
      return '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#334155;font-weight:400;margin:2px 10px 2px 0">' +
        '<input type="checkbox" style="width:auto" data-dcq-vis="' + E(k) + '"' + (hid.indexOf(k) < 0 ? ' checked' : '') + '> ' + E(D.tplFieldLabel(k)) + '</label>';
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
      '<div><label>① 字段显示：与病程详情页字段一一对应，勾掉的字段在本模板下不显示、也不计入完整性复校</label>' +
      '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px 6px">' + visRows + '</div></div>' +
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
  /* 统一导出分派：dcq:export:pending | tpl | links | issues | detail:<id> */
  function exportById(a) {
    var k = a.slice('dcq:export:'.length);
    if (k === 'pending') { exportPending(); return; }
    if (k === 'tpl') { exportTemplates(); return; }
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
  function renderWorkbench() {
    if (ST.tab === '模板配置') return renderTemplates();
    return renderCourses();
  }
  function renderPageId(id) {
    if (id.indexOf('dcq-case|') === 0) {
      var c = D.courseById(id.slice(9));
      if (!c) return U.head('病程记录不存在', '', '', false, '<button class="btn btn-ghost btn-sm" data-qc="dcq:back">← 返回</button>') + U.note('未找到该病程ID对应的记录。', true);
      return renderDetail(c);
    }
    return renderWorkbench();
  }
  function openCase(id) {
    ST.tab = 'DETAIL'; ST.detailId = id;
    resetFocus();
    if (typeof U.closeModal === 'function') U.closeModal();
    try { history.replaceState(null, '', '#dcq-case|' + id); } catch (e) {}
    window.renderPage('dcq-case|' + id);
  }
  function back() {
    ST.tab = '病程记录'; ST.detailId = '';
    resetFocus();
    try { history.replaceState(null, '', '#dcq-workbench'); } catch (e) {}
    window.renderPage('dcq-workbench');
    /* 宿主导航（菜单高亮 / 面包屑）只是增强：放在自己重绘之后，
       既保证「返回」一定生效，也不会因宿主行为把渲染顺序打乱 */
    if (typeof window.navigateTo === 'function') {
      try { window.navigateTo('dcq-workbench'); } catch (e) { /* 宿主异常不影响返回 */ }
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

    if (has('dcq:tab:')) { ST.tab = arg('dcq:tab:'); ST.detailId = ''; resetFocus(); try { history.replaceState(null, '', '#dcq-workbench'); } catch (e) {} refresh(); return; }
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
        hiddenFields: readVisFields(),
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
    /* 关联索引页签已移除：关联数据的增删导出都在病程详情页的「该病程的全部关联数据」里做 */
  });

  /* 模板启停开关 + 绑定弹窗病程切换 + 新增表单患者联动 */
  document.addEventListener('change', function (ev) {
    var el = ev.target; if (!el || !el.getAttribute) return;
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
  /* 从菜单/侧栏跳回工作台时必须回到默认页签：
     原逻辑保留上次 ST.tab，用户从「关联索引」离开再点菜单会看到旧页签，像定位错了 */
  window.renderPage = function (id) {
    if (id === 'dcq-workbench' || (typeof id === 'string' && id.indexOf('dcq-case|') === 0)) {
      if (id === 'dcq-workbench') {
        ST.detailId = '';
        resetFocus();
        /* 详情页返回 → 病程记录；其它情况按会话内上次页签保留，但页签必须是三个合法值之一 */
        if (ST.tab === 'DETAIL' || ['病程记录', '模板配置'].indexOf(ST.tab) < 0) ST.tab = '病程记录';
      } else { ST.tab = 'DETAIL'; ST.detailId = id.slice(9); }
      /* 进页面前先复校：评分/阻塞数/状态一致性必须是当前数据算出来的 */
      autoRecheck();
      document.getElementById('pageContainer').innerHTML = renderPageId(id);
      if (typeof setActiveMenu === 'function') setActiveMenu('dcq-workbench');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('dcq-workbench', id === 'dcq-workbench' ? '' : '病程记录详情');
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


