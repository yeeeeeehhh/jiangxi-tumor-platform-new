/* ============================================================================
 * xc2-routes.js — 筛查中心2 · 路由与共享组件
 *
 * 页面模块（xc2-registration / xc2-assessment / xc2-exam / xc2-referral /
 * xc2-performance）只注册路由，不各写一套外壳；本文件提供：
 *   · renderScreening2Page(id) —— app.html renderPage 分拣 xc2- 时调用
 *   · 角色权限切换 chip（方案第八章五类角色，仅作标注，不改变数据可见性）
 *   · 面板 / 徽章 / 过滤栏 / 横向条形分布图 等共用组件
 * 隐藏详情页用竖线形式：xc2-referral|<转诊记录ID>。
 * ========================================================================== */
(function () {
  'use strict';
  var XC2 = window.XC2;
  if (!XC2) { console.warn('[xc2] xc2-data.js 未加载，筛查中心2 不可用'); return; }

  var ROUTES = {};
  var PREFIX = [];
  var XR2 = window.XR2 = {};
  var E = XC2.E;
  XR2.E = E;

  XR2.register = function (id, fn) { ROUTES[id] = fn; };
  XR2.registerPrefix = function (prefix, fn) { PREFIX.push({ prefix: prefix, fn: fn }); };
  XR2.go = function (id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else XR2.rerender();
  };
  XR2.rerender = function () {
    var cur = XR2.currentId || 'xc2-registration';
    var host = document.getElementById('pageContainer');
    if (!host) return;
    host.innerHTML = window.renderScreening2Page(cur);
    var mc = document.getElementById('mainContent');
    if (mc) mc.scrollTop = 0;
  };

  window.renderScreening2Page = function (id) {
    XR2.currentId = id;
    var html;
    if (ROUTES[id]) html = ROUTES[id]();
    else {
      for (var i = 0; i < PREFIX.length; i++) {
        if (String(id).indexOf(PREFIX[i].prefix) === 0) { html = PREFIX[i].fn(id); break; }
      }
    }
    if (html == null) html = '<div class="panel"><div class="panel-body">' + E('页面开发中：' + id) + '</div></div>';
    return html;
  };

  /* ---------------- 面包屑标签 ---------------- */
  var LABELS = {
    'xc2-registration': '评估记录', 'xc2-assessment': '高风险管理',
    'xc2-exam': '筛查管理', 'xc2-referral': '转诊记录',
    'xc2-performance': '统计分析', 'xc2-dict': '对接数据字典'
  };
  XR2.LABELS = LABELS;
  if (typeof window.updateBreadcrumb === 'function') {
    var origCrumb2 = window.updateBreadcrumb;
    window.updateBreadcrumb = function (id) {
      if (typeof id === 'string' && id.indexOf('xc2-') === 0) {
        var base = id.indexOf('|') > 0 ? id.slice(0, id.indexOf('|')) : id;
        var path = (typeof findPath === 'function') ? findPath(menuData, base) : null;
        var home = '<span class="crumb-home" onclick="navigateTo(\'dashboard\')">⌂ 首页</span>';
        if (path && path.length) {
          home += path.map(function (p, i) {
            var isLast = i === path.length - 1;
            if (isLast) return '<span class="crumb-sep">▸</span><span class="crumb-current">' + E(p.label) + '</span>';
            return '<span class="crumb-sep">▸</span><span class="crumb-link" onclick="navigateTo(\'' + p.id + '\')">' + E(p.label) + '</span>';
          }).join('');
        }
        var bc = document.getElementById('breadcrumb');
        if (bc) bc.innerHTML = home;
        return;
      }
      return origCrumb2.apply(this, arguments);
    };
  }

  /* ---------------- 页面外壳（含角色切换 chip） ---------------- */
  XR2.page = function (opts) {
    return '<div class="xc2-page" data-page="' + E(opts.id || '') + '">' +
      '<div class="xc2-head"><div class="xc2-head-main">' +
        '<div class="xc2-head-title">' + E(opts.title || '') + '</div>' +
        (opts.sub ? '<div class="xc2-head-sub">' + E(opts.sub) + '</div>' : '') +
      '</div>' + (opts.actions ? '<div class="xc2-head-actions">' + opts.actions + '</div>' : '') + '</div>' +
      '<div class="xc2-body">' + (opts.body || '') + '</div></div>';
  };

  /* ---------------- 共用组件 ---------------- */
  XR2.badge = function (text, cls) { return '<span class="badge ' + (cls || 'badge-neutral') + '">' + E(text) + '</span>'; };
  XR2.statusBadge = function (text) {
    var map = {
      已完成: 'badge-success', 进行中: 'badge-info', 已退出: 'badge-neutral',
      未预约: 'badge-neutral', 已预约: 'badge-info',
      待审核: 'badge-orange', 已审核: 'badge-success', 有异议: 'badge-danger',
      待检查: 'badge-neutral', 已检查: 'badge-info',
      阴性: 'badge-success', 阳性: 'badge-danger', 可疑阳性: 'badge-orange', 待定: 'badge-neutral',
      待转诊: 'badge-orange', 已转诊: 'badge-info', 已复查: 'badge-info', 已确诊: 'badge-danger', 已排除: 'badge-success',
      是: 'badge-danger', 否: 'badge-neutral'
    };
    return XR2.badge(text, map[text] || 'badge-neutral');
  };
  XR2.panel = function (title, body, extra) {
    return '<div class="panel xc2-panel"><div class="panel-header"><span>' + E(title) + '</span>' + (extra || '') +
      '</div><div class="panel-body">' + body + '</div></div>';
  };
  XR2.empty = function (t) { return '<div class="empty-state">' + E(t || '暂无数据') + '</div>'; };

  /* ---------------- 图表弹窗（所有图表生成后不直接铺在页面上，点按钮才弹窗查看） ---------------- */
  XR2.chartCache = {};
  XR2.registerChart = function (key, title, html) { XR2.chartCache[key] = { title: title, html: html }; };
  XR2.chartModal = function (title, html) {
    if (typeof QCC === 'undefined' || !QCC.modal) return;
    QCC.modal({
      title: title, wide: true,
      body: '<div style="min-width:460px">' + html + '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>'
    });
  };
  XR2.chartButton = function (key, label) {
    return '<button type="button" class="btn btn-outline btn-sm" data-xc2="showChart" data-arg="' + E(key) + '">' + E(label || '查看图表') + '</button>';
  };
  /* 面板里不再直接摆图，只放一句提示 + 按钮；点按钮才把图表内容弹窗显示 */
  XR2.chartCard = function (key, title, html, hint) {
    XR2.registerChart(key, title, html);
    return XR2.panel(title, '<div class="xc2-chart-prompt">' + E(hint || '图表已生成，点击右侧按钮在弹窗中查看') + '</div>',
      '<span style="margin-left:auto">' + XR2.chartButton(key, '查看图表') + '</span>');
  };

  /* 过滤栏：fields=[{id,label,type,options}], f=当前值对象, on=变更回调名(字符串), actions=额外按钮html */
  XR2.filterBar = function (fields, f, on, actions) {
    function cell(x) {
      var v = f[x.id] || '';
      var ctl;
      if (x.type === 'select') {
        var opts = (x.options || []).map(function (o) {
          var val = (o && typeof o === 'object') ? o.value : o;
          var lab = (o && typeof o === 'object') ? o.label : o;
          return '<option value="' + E(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + E(lab) + '</option>';
        }).join('');
        ctl = '<select onchange="' + on + '(\'' + x.id + '\',this.value)"><option value="">全部</option>' + opts + '</select>';
      } else {
        ctl = '<input type="' + (x.type || 'text') + '" value="' + E(v) + '"' + (x.ph ? ' placeholder="' + E(x.ph) + '"' : '') +
          ((x.type === 'date' || x.type === 'month') ? ' onchange="' + on + '(\'' + x.id + '\',this.value)"' :
            ' onkeydown="if(event.key===\'Enter\')' + on + '(\'' + x.id + '\',this.value)"') + '>';
      }
      return '<div class="form-group' + (x.wide ? ' wide' : '') + '"><label>' + E(x.label) + '</label>' + ctl + '</div>';
    }
    var active = fields.filter(function (x) { return f[x.id]; });
    var html = fields.map(cell).join('');
    if (active.length) html += '<button type="button" class="xc2-clear-filter" onclick="' + on + 'Clear()">清除筛选</button>';
    if (actions) html += '<div class="filter-actions">' + actions + '</div>';
    return '<div class="filter-bar xc2-filter">' + html + '</div>';
  };
  XR2.clearFilter = function (f) { Object.keys(f).forEach(function (k) { f[k] = ''; }); };

  /* 横向条形分布图 */
  XR2.bars = function (items) {
    if (!items.length) return XR2.empty('暂无数据');
    var max = items.reduce(function (m, x) { return Math.max(m, x.n); }, 0) || 1;
    return '<div class="xc2-bars">' + items.map(function (x) {
      var w = Math.round(x.n / max * 100);
      return '<div class="xc2-bar-row"><span class="xc2-bar-label" title="' + E(x.key) + '">' + E(x.key) + '</span>' +
        '<span class="xc2-bar-track"><i style="width:' + w + '%"></i></span><span class="xc2-bar-val">' + x.n + '</span></div>';
    }).join('') + '</div>';
  };

  /* ---------------- 正式图表（SVG柱状/趋势图，比纯CSS横条更直观） ---------------- */
  var chartSeq = 0;
  /* 单维度柱状图：items=[{key,n}] */
  XR2.columnChart = function (items, opts) {
    opts = opts || {};
    if (!items || !items.length) return XR2.empty('暂无数据');
    var gid = 'xc2cg' + (chartSeq++);
    var W = opts.width || 560, H = opts.height || 220, L = 38, B = 36, T = 16, R = 14;
    var n = items.length;
    var max = items.reduce(function (m, x) { return Math.max(m, x.n); }, 0) || 1;
    var iw = (W - L - R) / n, bw = Math.min(50, iw * 0.56);
    var parts = ['<svg class="xc2-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + E(opts.title || '分布图') + '">'];
    for (var g = 0; g <= 4; g++) {
      var gy = T + (H - T - B) * g / 4;
      parts.push('<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#eef2f7"/>');
      parts.push('<text x="' + (L - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + Math.round(max * (1 - g / 4)) + '</text>');
    }
    items.forEach(function (x, i) {
      var cx = L + iw * i + iw / 2;
      var hgt = max ? (H - T - B) * (x.n / max) : 0;
      var label = String(x.key);
      if (label.length > 7) label = label.slice(0, 6) + '…';
      parts.push('<rect x="' + (cx - bw / 2) + '" y="' + (H - B - hgt) + '" width="' + bw + '" height="' + Math.max(1, hgt) + '" rx="3" fill="url(#' + gid + ')"><title>' + E(x.key) + '：' + x.n + '</title></rect>');
      parts.push('<text x="' + cx + '" y="' + (H - B - hgt - 6) + '" text-anchor="middle" font-size="11" fill="#334155" font-weight="600">' + x.n + '</text>');
      parts.push('<text x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10.5" fill="#64748b"><title>' + E(x.key) + '</title>' + E(label) + '</text>');
    });
    parts.push('<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:#7ea3e8"/><stop offset="1" style="stop-color:#16426b"/></linearGradient></defs>');
    parts.push('</svg>');
    return parts.join('');
  };
  /* 多维度分布：dims=[{title,items}]，并排/网格展示，一次看清地区、年龄组、性别、癌种等多个维度 */
  XR2.multiColumnChart = function (dims) {
    var cells = dims.map(function (d) {
      return '<div class="xc2-chart-cell"><div class="xc2-chart-cell-title">' + E(d.title) + '（' + (d.items ? d.items.reduce(function (s, x) { return s + x.n; }, 0) : 0) + '人）</div>' +
        XR2.columnChart(d.items, { title: d.title }) + '</div>';
    }).join('');
    return '<div class="xc2-chart-grid">' + cells + '</div>';
  };
  /* 时间趋势图：series=[{key,n}]（key为周期标签，如 2026-03），按时间顺序排列 */
  XR2.trendChart = function (series, opts) {
    opts = opts || {};
    if (!series || !series.length) return XR2.empty('暂无趋势数据');
    var gid = 'xc2tg' + (chartSeq++);
    var W = opts.width || 680, H = opts.height || 220, L = 40, B = 30, T = 16, R = 14;
    var n = series.length;
    var max = series.reduce(function (m, x) { return Math.max(m, x.n); }, 0) || 1;
    var iw = (W - L - R) / n, bw = Math.min(42, iw * 0.5);
    var pts = series.map(function (x, i) {
      var cx = L + iw * i + iw / 2;
      var cy = T + (H - T - B) * (1 - x.n / max);
      return cx + ',' + cy;
    }).join(' ');
    var parts = ['<svg class="xc2-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + E(opts.title || '趋势图') + '">'];
    for (var g = 0; g <= 4; g++) {
      var gy = T + (H - T - B) * g / 4;
      parts.push('<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#eef2f7"/>');
      parts.push('<text x="' + (L - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + Math.round(max * (1 - g / 4)) + '</text>');
    }
    series.forEach(function (x, i) {
      var cx = L + iw * i + iw / 2;
      var hgt = max ? (H - T - B) * (x.n / max) : 0;
      parts.push('<rect x="' + (cx - bw / 2) + '" y="' + (H - B - hgt) + '" width="' + bw + '" height="' + Math.max(1, hgt) + '" rx="3" fill="url(#' + gid + ')" opacity="0.55"/>');
      parts.push('<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10.5" fill="#64748b">' + E(x.key) + '</text>');
    });
    parts.push('<polyline points="' + pts + '" fill="none" stroke="#16426b" stroke-width="2.4"/>');
    series.forEach(function (x, i) {
      var cx = L + iw * i + iw / 2;
      var cy = T + (H - T - B) * (1 - x.n / max);
      parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="3.2" fill="#16426b"/>');
      parts.push('<text x="' + cx + '" y="' + (cy - 8) + '" text-anchor="middle" font-size="11" fill="#16426b" font-weight="600">' + x.n + '</text>');
    });
    parts.push('<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:#7ea3e8"/><stop offset="1" style="stop-color:#eef4ff"/></linearGradient></defs>');
    parts.push('</svg>');
    return parts.join('');
  };

  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function chk(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  XR2.val = val; XR2.chk = chk;

  var ACTIONS = XR2.actions = {};
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-xc2]') : null;
    if (!el) return;
    var a = el.getAttribute('data-xc2');
    if (!a || !ACTIONS[a]) return;
    ev.preventDefault();
    var arg = el.getAttribute('data-arg') || '';
    ACTIONS[a](arg, el, ev);
  }, false);

  ACTIONS.go = function (id) { XR2.go(id); };
  ACTIONS.showChart = function (key) {
    var c = XR2.chartCache[key];
    if (!c) return;
    XR2.chartModal(c.title, c.html);
  };
  ACTIONS.resetData = function () {
    showConfirm('清空业务数据', '将清空筛查中心2 全部对接记录，且不可恢复，确定继续吗？', function () {
      XC2.resetData();
      toast('已清空业务数据');
      XR2.rerender();
    });
  };
  ACTIONS.roleSwitch = function () {
    var roles = ['系统管理员', '登记处 · 县级', '登记处 · 市级', '筛查机构', '随访人员'];
    var body = '<div class="xc2-roles">' + roles.map(function (r) {
      return '<label class="qcc-radio"><input type="radio" name="xc2Role" value="' + E(r) + '" ' +
        (XC2.role() === r ? 'checked' : '') + '> <span>' + E(r) + '</span></label>';
    }).join('') + '</div>';
    if (typeof QCC === 'undefined' || !QCC.modal) { return; }
    var m = QCC.modal({
      title: '切换操作角色', body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2-role-ok">确定</button>'
    });
    m.el.querySelector('#xc2-role-ok').addEventListener('click', function () {
      var r = m.el.querySelector('input[name=xc2Role]:checked');
      if (r) XC2.setRole(r.value);
      m.close();
      XR2.rerender();
    });
  };

  /* ---------------- 对接清单说明页（15 字段 + 16 取值） ---------------- */
  XR2.register('xc2-fields', function () {
    var F = XC2.FIELDS, E2 = XC2.DOCKING_ENUMS, CODE = XC2.ENUM_CODE;
    var rows = F.map(function (f, i) {
      return '<tr><td>' + String(i + 1).padStart(2, '0') + '</td><td>' + E(f.group) + '</td><td><b>' + E(f.label) + '</b></td>' +
        '<td>' + E((XC2.ALIASES[f.key] || []).slice(0, 3).join(' / ')) + '</td>' +
        '<td>' + (E2[f.key] ? E2[f.key].map(function (v) { return E(v) + ' <span class="xc2-muted">(' + E(CODE[f.key + '|' + v]) + ')</span>'; }).join('<br>') : '—') + '</td></tr>';
    }).join('');
    var table = '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th>序号</th><th>业务类别</th><th>字段名称</th><th>常见表头别名</th><th>清单取值（参考编码）</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    var body = '<div class="xc2-callout">依据《江西省癌症筛查平台数据对接清单》V1.0（2026-12-24）：平台可提供 15 个业务字段，' +
      '4 个结果字段共 16 个约定取值。清单序号仅供查阅，接口编码由双方另行确认，此处 P01–P16 为占位参考码。</div>' +
      XR2.panel('平台可提供的 15 个业务字段', table);
    return XR2.page({ id: 'xc2-fields', title: '对接字段与取值清单',
      sub: '筛查中心2 全部页面与导入/导出均严格按此清单设计，不额外采集清单外字段。', body: body });
  });

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '.xc2-page{display:flex;flex-direction:column;gap:0}',
    '.xc2-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:12px;flex-wrap:wrap}',
    '.xc2-head-main{min-width:0}',
    '.xc2-head-title{font-size:18px;font-weight:600;color:var(--color-text-title);line-height:1.3}',
    '.xc2-head-sub{font-size:12.5px;color:var(--color-text-muted);margin-top:5px;line-height:1.6;max-width:860px}',
    '.xc2-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto;flex-wrap:wrap}',
    '.xc2-rolechip{height:30px;padding:0 12px;border:1px solid var(--border);border-radius:15px;background:#f8fafc;color:#475569;font-size:12.5px;cursor:pointer}',
    '.xc2-rolechip:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc2-panel .panel-body{padding:16px 18px}',
    '.xc2-filter .form-group{width:168px}',
    '.xc2-filter .form-group.wide{width:220px}',
    '.xc2-clear-filter{height:32px;align-self:flex-end;padding:0 10px;border:1px dashed #cbd5e1;border-radius:4px;background:#fff;color:#64748b;font-size:12.5px;cursor:pointer}',
    '.xc2-clear-filter:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc2-stat-cards{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px}',
    '.xc2-stat-card{flex:1 1 150px;min-width:140px;border:1px solid var(--border);border-radius:10px;background:#fff;padding:12px 14px}',
    '.xc2-stat-label{font-size:12px;color:#64748b;margin-bottom:5px}',
    '.xc2-stat-value{font-size:21px;font-weight:700;color:var(--color-text-title)}',
    '.xc2-stat-hint{font-size:11px;color:#94a3b8;margin-top:3px}',
    '.xc2-bars{display:flex;flex-direction:column;gap:7px}',
    '.xc2-bar-row{display:grid;grid-template-columns:110px 1fr 46px;align-items:center;gap:10px;font-size:12.5px}',
    '.xc2-bar-label{color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}',
    '.xc2-bar-track{height:15px;background:#f1f5f9;border-radius:4px;overflow:hidden}',
    '.xc2-bar-track i{display:block;height:100%;border-radius:4px;background:linear-gradient(90deg,#7ea3e8,var(--primary));transition:width .35s ease}',
    '.xc2-bar-val{font-family:var(--font-num,monospace);font-weight:600;color:#334155;text-align:right}',
    '.xc2-roles{display:flex;flex-direction:column;gap:10px}',
    '.xc2-warnbar{display:flex;align-items:center;gap:9px;padding:10px 14px;margin-bottom:12px;border:1px solid #f2cf73;border-left:3px solid #f4b400;border-radius:10px;background:#fff8e6;color:#594414;font-size:12.5px;line-height:1.6}',
    '.xc2-callout{padding:10px 14px;border-left:3px solid var(--primary);border-radius:8px;background:#f0f6ff;color:#1e3a5f;font-size:12.5px;line-height:1.7;margin-bottom:14px}',
    '.xc2-callout b{color:var(--primary)}',
    '.xc2-kv{display:grid;grid-template-columns:repeat(2,max-content minmax(0,1fr));column-gap:10px;row-gap:9px;font-size:12.5px;margin:10px 0 0}',
    '.xc2-kv dt{color:#8a96a6;font-size:11.5px;white-space:nowrap;padding-right:6px}',
    '.xc2-kv dd{margin:0 18px 0 0;color:#1e293b;font-weight:500;word-break:break-all}',
    '.xc2-matrix{width:100%;border-collapse:collapse;font-size:12.5px}',
    '.xc2-matrix th,.xc2-matrix td{border:1px solid var(--border);padding:8px 10px;text-align:center}',
    '.xc2-matrix th:first-child,.xc2-matrix td:first-child{text-align:left;background:#f8fafc;white-space:nowrap}',
    '.xc2-kvlist{display:flex;flex-direction:column;gap:8px}',
    '.xc2-kvrow{display:grid;gap:10px;align-items:baseline;font-size:12.5px;padding:6px 0;border-bottom:1px dashed var(--border)}',
    '.xc2-kvrow:last-child{border-bottom:0}',
    '.xc2-kvrow span:first-child{color:#334155}',
    '.xc2-kvrow span:last-child{color:#64748b}',
    '.xc2-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}',
    '.xc2-form-grid .full{grid-column:1/-1}',
    '.xc2-form-grid label{font-size:12.5px;color:#64748b;display:block;margin-bottom:5px}',
    '.xc2-form-grid input,.xc2-form-grid select,.xc2-form-grid textarea{width:100%;height:34px;border:1px solid #d1d8e0;border-radius:4px;padding:0 10px;font-size:13px;color:#1f2937;background:#fff;box-sizing:border-box}',
    '.xc2-form-grid textarea{height:auto;min-height:60px;padding:8px 10px;resize:vertical}',
    '.xc2-form-grid .req:after{content:" *";color:var(--danger)}',
    '.xc2-actions-cell{display:flex;gap:4px;flex-wrap:wrap}',
    /* 高危因素评估明细等窄屏可用：表格自适应容器宽度；操作列固定在右侧，修正评估结果按钮不被横向裁掉 */
    '.xc2-fit-table{min-width:0!important;width:100%!important;font-size:12.5px}',
    '.xc2-fit-table th,.xc2-fit-table td{padding-left:8px!important;padding-right:8px!important}',
    '.xc2-fit-table .xc2-actions-cell{justify-content:flex-end;flex-wrap:nowrap}',
    '.xc2-fit-table th.xc2-pin-ops,.xc2-fit-table td.xc2-pin-ops{position:sticky;right:0;z-index:2;width:auto;white-space:nowrap;text-align:right;padding-left:10px!important;padding-right:10px!important;background:#fff}',
    '.xc2-fit-table th.xc2-pin-ops{z-index:3;background:#f8fafc}',
    '.xc2-fit-table tbody tr:hover td.xc2-pin-ops{background:#f1f7ff}',
    '.xc2-muted{color:var(--color-text-muted,#94a3b8)}',
    '.xc2-warn-row td{background:#fff7e6}',
    '.xc2-warn-row:hover td{background:#fff1d6}',
    '.xc2-chart-prompt{font-size:12.5px;color:#64748b;padding:4px 0}',
    '.xc2-chart-svg{width:100%;height:auto;display:block}',
    '.xc2-chart-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}',
    '.xc2-chart-cell{border:1px solid var(--border);border-radius:8px;padding:10px 12px;background:#fff;min-width:0}',
    '.xc2-chart-cell-title{font-size:12.5px;font-weight:600;color:#334155;margin-bottom:6px}',
    '.xc2-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px}',
    '.xc2-tab{height:32px;padding:0 14px;border:1px solid var(--border);border-radius:6px;background:#fff;color:#475569;font-size:12.5px;cursor:pointer}',
    '.xc2-tab:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc2-tab.active{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}',
    '.xc2-mini-track{display:inline-block;width:54px;height:7px;border-radius:4px;background:#eef2f7;vertical-align:middle;overflow:hidden}',
    '.xc2-mini-track i{display:block;height:100%;background:linear-gradient(90deg,#7ea3e8,var(--primary))}',
    '.xc2-ai-read{padding:7px 10px;border-radius:5px;background:#f0f6ff;color:#1e3a5f;font-size:12.5px;margin-bottom:6px;min-height:24px}',
    '.xc2-api-pre{max-height:420px;overflow:auto;background:#f8fafc;border:1px solid var(--border);border-radius:6px;padding:12px;font-size:12px;color:#334155;white-space:pre-wrap;word-break:break-all}',
    '.xc2-af-table{font-size:12.5px}.xc2-af-table td{padding:7px 9px;vertical-align:middle}.xc2-af-table input{width:100%;height:32px;border:1px solid #d1d8e0;border-radius:4px;padding:0 8px;font-size:12.5px;box-sizing:border-box}',
    '.xc2-eval-preview{margin-top:12px;padding:10px 14px;border-radius:8px;background:#f0f6ff;border:1px solid #dbeafe;color:#1e3a5f;font-size:12.5px;line-height:1.6}',
    '@media(max-width:760px){.xc2-chart-grid{grid-template-columns:1fr}}',
    '@media(max-width:900px){.xc2-head{flex-direction:column}}'
  ].join('\n');
  var st = document.createElement('style');
  st.id = 'xc2-style';
  st.textContent = CSS;
  document.head.appendChild(st);
})();
