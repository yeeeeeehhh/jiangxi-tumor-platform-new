/* ============================================================================
 * xc-routes.js — 筛查中心 · 路由与共享组件
 *
 * 页面模块（xc-page-archive / xc-workbench / xc-referral / xc-stats-config）
 * 只注册路由，不各写一套外壳；本文件提供：
 *   · renderScreeningPage(id)  —— app.html renderPage 分拣 xc-* 时调用
 *   · 三级导航（登记 → 高危评估 → 检查 → 审核 → 转诊 → 闭环）步骤条
 *   · 筛选器 / 状态标签 / 图表 / 口径说明等公共组件与 xc- 样式
 * 明细页用竖线形式：xc-archive|<MPI_ID>、xc-referral|<病例ID>、xc-resident|<MPI_ID>。
 * ========================================================================== */
(function () {
  'use strict';
  var XC = window.XC;
  if (!XC) { console.warn('[screening] xc-data.js 未加载，筛查中心不可用'); return; }

  var ROUTES = {};
  var PREFIX = [];
  var XR = window.XR = {};
  var E = XC.E;
  XR.E = E;

  XR.register = function (id, fn) { ROUTES[id] = fn; };
  XR.registerPrefix = function (prefix, fn) { PREFIX.push({ prefix: prefix, fn: fn }); };
  XR.go = function (id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else XR.rerender();
  };
  XR.rerender = function () {
    var cur = XR.currentId || 'xc-archive';
    var host = document.getElementById('pageContainer');
    if (!host) return;
    host.innerHTML = window.renderScreeningPage(cur);
    var mc = document.getElementById('mainContent');
    if (mc) mc.scrollTop = 0;
  };

  window.renderScreeningPage = function (id) {
    XR.currentId = id;
    XC.load();
    var html;
    if (ROUTES[id]) html = ROUTES[id]();
    else {
      for (var i = 0; i < PREFIX.length; i++) {
        if (String(id).indexOf(PREFIX[i].prefix) === 0) { html = PREFIX[i].fn(id); break; }
      }
    }
    if (html == null) html = '<div class="panel"><div class="panel-body">' + XC.E('页面开发中：' + id) + '</div></div>';
    /* 渲染后回到顶部（app.html 在 renderPage 末尾统一处理，这里不重复） */
    return html;
  };

  /* ---------------- 面包屑 ----------------
     明细页要显示两级：筛查中心 ▸ 居民筛查档案 ▸ 姓名（MPI_ID）。 */
  var LABELS = {
    'xc-archive': '居民筛查档案', 'xc-workbench': '登记与评估检查工作台',
    'xc-referral': '阳性转诊闭环处理', 'xc-stats-config': '统计分析与数据管理'
  };
  XR.LABELS = LABELS;
  var CRUMB = {
    'xc-archive|': { id: 'xc-archive', key: 'archive' },
    'xc-resident|': { id: 'xc-workbench', key: 'resident' },
    'xc-referral|': { id: 'xc-referral', key: 'referral' }
  };
  XR.crumbExtra = function (id) {
    for (var p in CRUMB) {
      if (String(id).indexOf(p) === 0) {
        var rest = String(id).slice(p.length).split('|');
        var r = XC.byMpi(rest[0]) || (XC.db.residents || []).filter(function (x) { return x.ref && x.ref.id === rest[0]; })[0];
        if (!r) return CRUMB[p].key === 'referral' ? '转诊病例详情' : '居民详情';
        return CRUMB[p].key === 'referral' ? ('转诊病例 ' + rest[0] + ' · ' + r.name) : (r.name + ' · ' + r.mpi);
      }
    }
    return '';
  };
  if (typeof window.updateBreadcrumb === 'function') {
    var origCrumb = window.updateBreadcrumb;
    window.updateBreadcrumb = function (id) {
      if (typeof id === 'string' && id.indexOf('xc-') === 0) {
        var base = id.indexOf('|') > 0 ? id.slice(0, id.indexOf('|') + 1) : id;
        var menuId = (CRUMB[base] || {}).id || id;
        /* 先按菜单画到「居民筛查档案」这一级，再补明细名 */
        var path = (typeof findPath === 'function') ? findPath(menuData, menuId) : null;
        var home = '<span class="crumb-home" onclick="navigateTo(\'dashboard\')">⌂ 首页</span>';
        if (path && path.length) {
          home += path.map(function (p, i) {
            var isLast = i === path.length - 1;
            if (isLast && !XR.crumbExtra(id)) return '<span class="crumb-sep">▸</span><span class="crumb-current">' + E(p.label) + '</span>';
            return '<span class="crumb-sep">▸</span><span class="crumb-link" onclick="navigateTo(\'' + p.id + '\')">' + E(p.label) + '</span>';
          }).join('');
        }
        var extra = XR.crumbExtra(id);
        if (extra) home += '<span class="crumb-sep">▸</span><span class="crumb-current">' + E(extra) + '</span>';
        var bc = document.getElementById('breadcrumb');
        if (bc) bc.innerHTML = home;
        return;
      }
      return origCrumb.apply(this, arguments);
    };
  }
  /* 侧栏高亮：明细页落在对应的列表页 */
  if (typeof window.setActiveMenu === 'function') {
    var origActive = window.setActiveMenu;
    window.setActiveMenu = function (id) {
      if (typeof id === 'string' && id.indexOf('|') > 0 && CRUMB[id.slice(0, id.indexOf('|') + 1)]) {
        return origActive(CRUMB[id.slice(0, id.indexOf('|') + 1)].id);
      }
      return origActive(id);
    };
  }

  /* ---------------- 外壳 ---------------- */
  /* 页头 + 三级导航。role 是方案第三章的五类角色之一，右侧 chip 显示「现在以谁的名义操作」；
     原型阶段固定为录入员，切换后写入本地，仅作标注，不改变数据可见性。 */
  XR.page = function (opts) {
    XC.load();
    var role = XC.db && XC.db.ui && XC.db.ui.role ? XC.db.ui.role : '筛查执行人员/录入员';
    var chip = '<button type="button" class="xc-rolechip" data-xc="roleSwitch" title="切换操作角色（原型：仅作标注，不改变数据可见性）">' +
      '操作角色 · ' + E(role) + ' ▾</button>';
    return '<div class="xc-page" data-page="' + E(opts.id || '') + '">' +
      '<div class="xc-head"><div class="xc-head-main">' +
        '<div class="xc-head-title">' + E(opts.title || '') + '</div>' +
        (opts.sub ? '<div class="xc-head-sub">' + E(opts.sub) + '</div>' : '') +
      '</div><div class="xc-head-actions">' + (opts.actions || '') + chip + '</div></div>' +
      XR.stepper(opts.step) +
      '<div class="xc-body">' + (opts.body || '') + '</div></div>';
  };

  /* 三级导航：三个列表页共享的步骤条，高亮当前页；四页之间可互相跳转（带上当前筛选） */
  var STEPS = [
    { id: 'xc-archive', t: '居民筛查档案', d: '查人 · 全轨迹' },
    { id: 'xc-workbench', t: '登记与评估检查', d: '录入 · 审核' },
    { id: 'xc-referral', t: '阳性转诊闭环', d: '推进 · 闭环' },
    { id: 'xc-stats-config', t: '统计与配置', d: '看结论 · 做配置' }
  ];
  XR.stepper = function (active) {
    var counts = XR.counts();
    return '<div class="xc-steps">' + STEPS.map(function (s, i) {
      var cur = s.id === active;
      return (i ? '<span class="xc-step-arrow">›</span>' : '') +
        '<button type="button" class="xc-step' + (cur ? ' is-current' : '') + '" data-xc="go" data-arg="' + s.id + '">' +
        '<span class="xc-step-no">' + (i + 1) + '</span>' +
        '<span class="xc-step-tx"><b>' + E(s.t) + '</b><i>' + E(s.d) + '</i></span>' +
        (counts[s.id] != null ? '<span class="xc-step-n">' + counts[s.id] + '</span>' : '') +
        '</button>';
    }).join('');
  };
  XR.counts = function () {
    var all = XC.all();
    var wb = 0;
    all.forEach(function (r) {
      if (!r.eval || !r.exam) wb++;
      else if (XC.examState(r) === 'pending') wb++;
    });
    var ref = all.filter(function (r) { return XC.isHit(r); }).length;
    return { 'xc-workbench': wb, 'xc-referral': ref, 'xc-archive': all.length };
  };

  /* ---------------- 公共组件 ---------------- */
  XR.badge = function (text, cls) {
    if (window.QCC && QCC.badge) return QCC.badge(text, cls);
    return '<span class="badge ' + (cls || 'badge-neutral') + '">' + E(text) + '</span>';
  };
  /* 风险标识三态：高危（红，出现下一步动作）/ 非高危（绿，无强制动作）/ 评估中（灰，不可操作） */
  XR.riskBadge = function (outcome) {
    if (outcome === '高危') return XR.badge('高危', 'badge-danger');
    if (outcome === '非高危') return XR.badge('非高危', 'badge-success');
    return '<span class="badge badge-muted xc-badge-lock" title="评估进行中，不可执行下一步">评估中 🔒</span>';
  };
  XR.refBadge = function (r) {
    if (!r.ref) return '<span class="xc-muted">—</span>';
    if (r.ref.close === '已闭环') return XR.badge('已闭环', 'badge-success');
    var cls = { '待转诊': 'badge-orange', '已转诊待就诊': 'badge-info', '已就诊待确诊': 'badge-info',
      '已确诊随访中': 'badge-accent', '已排除': 'badge-neutral', '失访': 'badge-danger' }[r.ref.status] || 'badge-neutral';
    return XR.badge(r.ref.status, cls);
  };
  XR.auditBadge = function (r) {
    if (!r.exam) return '<span class="xc-muted">未检查</span>';
    var a = r.exam.audit;
    if (a === '通过') return XR.badge('通过', 'badge-success');
    if (a === '不通过') return XR.badge('不通过', 'badge-danger');
    return XR.badge('待审核', 'badge-orange');
  };
  XR.aiBadge = function (ai) {
    if (!ai) return '<span class="xc-muted">—</span>';
    var cls = ai === '阳性' ? 'badge-danger' : ai === '可疑阳性' ? 'badge-orange' : ai === '无法判读' ? 'badge-neutral' : 'badge-success';
    return XR.badge(ai, cls);
  };
  XR.caliber = XC.caliber;
  XR.tabs = function (items, active, action) {
    return '<div class="qcc-tabs">' + items.map(function (it) {
      return '<button type="button" class="qcc-tab' + (it.key === active ? ' active' : '') + '" data-xc="' + action +
        '" data-arg="' + E(it.key) + '">' + E(it.label) +
        (it.count != null ? '<span class="qcc-tab-count">' + it.count + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  };
  XR.empty = function (t) { return '<div class="qcc-empty">' + E(t || '暂无数据') + '</div>'; };
  XR.panel = function (title, body, extra) {
    return '<div class="panel xc-panel"><div class="panel-header"><span>' + E(title) + '</span>' + (extra || '') +
      '</div><div class="panel-body">' + body + '</div></div>';
  };

  /* 筛选器：共用一组控件（方案 4.2「四个 Tab 共用一组筛选控件」） */
  XR.FILTER_FIELDS = [
    { id: 'keyword', label: '检索', type: 'text', ph: '姓名 / MPI_ID' },
    { id: 'project', label: '项目', type: 'select', opts: XC.DICT.projects },
    { id: 'region', label: '地区', type: 'select', opts: XC.DICT.regions },
    { id: 'ageGroup', label: '年龄组', type: 'select', opts: XC.DICT.ageGroups },
    { id: 'gender', label: '性别', type: 'select', opts: XC.DICT.genders },
    { id: 'level', label: '风险 / 高危标识', type: 'select', opts: XC.DICT.outcomes },
    { id: 'dim', label: '评估维度', type: 'select', opts: XC.dictOptions('eval') },
    { id: 'method', label: '评估方式', type: 'select', opts: XC.DICT.evalMethods },
    { id: 'examType', label: '检查类型', type: 'select', opts: XC.dictOptions('exam') },
    { id: 'examOrg', label: '检查机构', type: 'select', opts: XC.instList().map(function (o) { return { v: o.id, label: o.name }; }) },
    { id: 'examFrom', label: '检查时间起', type: 'date' },
    { id: 'examTo', label: '检查时间止', type: 'date' },
    { id: 'refStatus', label: '转诊状态', type: 'select', opts: XC.DICT.referralStatuses },
    { id: 'refOrg', label: '转诊机构', type: 'select', opts: XC.instList().map(function (o) { return { v: o.id, label: o.name }; }) },
    { id: 'diagFrom', label: '确诊时间起', type: 'date' },
    { id: 'diagTo', label: '确诊时间止', type: 'date' },
    { id: 'status', label: '参与状态', type: 'select', opts: XC.DICT.statuses, more: true },
    { id: 'inst', label: '登记机构', type: 'select', opts: XC.instList().map(function (o) { return { v: o.id, label: o.name }; }) },
    { id: 'from', label: '登记时间起', type: 'date' },
    { id: 'to', label: '登记时间止', type: 'date' }
  ];
  /* only: 只显示这些字段（各页按场景过滤可选项）；f 当前值；on: 变更后的回调名 */
  XR.filterBar = function (ids, f, on, actions) {
    var fields = XR.FILTER_FIELDS.filter(function (x) { return !ids || ids.indexOf(x.id) >= 0; });
    function cell(x) {
      var v = f[x.id] || '';
      var ctl;
      if (x.type === 'select') {
        var opts = x.opts.map(function (o) {
          var ov = typeof o === 'object' ? (o.v != null ? o.v : (o.label || o.name)) : o;
          var lab = typeof o === 'object' ? (o.label || o.v || o.name) : o;
          var as = typeof o === 'object' && o.assume ? '（假设值）' : '';
          return '<option value="' + E(ov) + '"' + (String(ov) === String(v) ? ' selected' : '') + '>' + E(lab) + as + '</option>';
        }).join('');
        ctl = '<select id="xc-f-' + x.id + '" onchange="' + on + '(\'' + x.id + '\',this.value)"><option value="">全部</option>' + opts + '</select>';
      } else {
        ctl = '<input id="xc-f-' + x.id + '" type="' + x.type + '" value="' + E(v) + '"' +
          (x.ph ? ' placeholder="' + E(x.ph) + '"' : '') +
          (x.type === 'date' ? ' onchange="' + on + '(\'' + x.id + '\',this.value)"' :
            ' onkeydown="if(event.key===\'Enter\')' + on + '(\'' + x.id + '\',this.value)"') + '>';
      }
      return '<div class="form-group' + (x.id === 'keyword' ? ' wide' : '') + '"><label>' + E(x.label) + '</label>' + ctl + '</div>';
    }
    var active = fields.filter(function (x) { return f[x.id]; });
    var primary = fields.slice(0, 5);
    var more = fields.slice(5);
    var html = primary.map(cell).join('');
    var activeMore = 0;
    if (more.length) {
      activeMore = more.filter(function (x) { return f[x.id]; }).length;
      html += '<details class="qcc-more-filter"' + (activeMore ? ' open' : '') + '><summary>更多筛选' +
        (activeMore ? '<span class="xc-more-n">' + activeMore + '</span>' : '') + '</summary>' +
        '<div class="qcc-more-pop">' + more.map(cell).join('') + '</div></details>';
    }
    /* 关键词不是逐字刷新：按回车或点筛选右侧的「查询」再生效 */
    if (active.length) {
      html += '<button type="button" class="xc-clear-filter" onclick="' + on.replace(/\s*\(.*$/, '') + 'Clear()">清除筛选</button>';
    }
    if (actions) html += '<div class="filter-actions">' + actions + '</div>';
    return '<div class="filter-bar qcc-filter xc-filter">' + html + '</div>';
  };
  XR.clearFilter = function (f) { Object.keys(f).forEach(function (k) { f[k] = ''; }); };

  /* 横向条形分布图（纯 CSS，不引图表库） */
  XR.distBars = function (items, opts) {
    opts = opts || {};
    var max = items.reduce(function (m, x) { return Math.max(m, x.n); }, 0) || 1;
    if (!items.length) return XR.empty('暂无数据');
    return '<div class="xc-bars">' + items.map(function (x) {
      var w = Math.round(x.n / max * 100);
      var pct = opts.total ? (Math.round(x.n / opts.total * 1000) / 10 + '%') : '';
      return '<div class="xc-bar-row' + (x.hot ? ' is-hot' : '') + '">' +
        '<span class="xc-bar-label" title="' + E(x.key) + '">' + E(x.key) + '</span>' +
        '<span class="xc-bar-track"><i style="width:' + w + '%;' + (opts.color ? 'background:' + opts.color : '') + '"></i></span>' +
        '<span class="xc-bar-val">' + x.n + (pct ? ' <em>' + pct + '</em>' : '') + '</span></div>';
    }).join('') + '</div>';
  };
  /* 月度趋势：柱状图 + 折线，宽度自适应（viewBox） */
  XR.monthChart = function (series) {
    var W = 720, H = 170, L = 34, B = 26, T = 14, R = 12;
    var n = series.length;
    var max = series.reduce(function (m, x) { return Math.max(m, x.n); }, 0) || 1;
    var iw = (W - L - R) / n, bw = Math.min(38, iw * 0.5);
    var y = function (v) { return T + (H - T - B) * (1 - v / max); };
    var parts = ['<svg class="xc-trend" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="月度趋势图">'];
    for (var g = 0; g <= 4; g++) {
      var gy = T + (H - T - B) * g / 4;
      parts.push('<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#eef2f7"/>');
      parts.push('<text x="' + (L - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + Math.round(max * (1 - g / 4)) + '</text>');
    }
    series.forEach(function (x, i) {
      var cx = L + iw * i + iw / 2;
      var hgt = (H - T - B) * (x.n / max);
      parts.push('<rect class="xc-bar-anim" x="' + (cx - bw / 2) + '" y="' + (H - B - hgt) + '" width="' + bw + '" height="' + Math.max(1, hgt) + '" rx="3" fill="url(#xcg)"/>');
      parts.push('<text x="' + cx + '" y="' + (H - B - hgt - 5) + '" text-anchor="middle" font-size="10" fill="#3d5a80">' + (x.n || '') + '</text>');
      parts.push('<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="#64748b">' + E(x.key.slice(2)) + '</text>');
    });
    parts.push('<defs><linearGradient id="xcg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b8def"/><stop offset="1" stop-color="#3d5a80"/></linearGradient></defs>');
    parts.push('</svg>');
    return parts.join('');
  };
  /* 热力图：x = 癌种，y = 高危因素（A14，展示每个因素的频次热力） */
  XR.heatmap = function (xs, rows, cellOf) {
    var max = 0;
    rows.forEach(function (r) { xs.forEach(function (x) { max = Math.max(max, cellOf(x, r) || 0); }); });
    max = max || 1;
    return '<div class="xc-heat"><table><thead><tr><th></th>' + xs.map(function (x) { return '<th>' + E(x) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><th>' + E(r) + '</th>' + xs.map(function (x) {
          var v = cellOf(x, r) || 0;
          var a = v ? (0.12 + 0.88 * (v / max)).toFixed(2) : 0;
          return '<td style="background:rgba(220,53,69,' + a + ')" title="' + E(r + ' × ' + x + '：' + v + ' 人') + '">' + (v || '') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  };

  /* ---------------- 全局交互委托 ---------------- */
  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function chk(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  XR.val = val;
  XR.chk = chk;
  XR.form = function (ids) {
    var o = {};
    ids.forEach(function (k) { o[k] = val('xc-' + k); });
    return o;
  };

  var ACTIONS = XR.actions = {};
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-xc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-xc');
    if (!a || !ACTIONS[a]) return;
    ev.preventDefault();
    var arg = el.getAttribute('data-arg') || '';
    ACTIONS[a](arg, el, ev);
  }, false);

  ACTIONS.go = function (id) { XR.go(id); };
  ACTIONS.roleSwitch = function () {
    var roles = XC.ROLES;
    var body = '<div class="xc-roles">' + roles.map(function (r) {
      return '<label class="qcc-radio"><input type="radio" name="xcRole" value="' + E(r) + '" checked="' +
        (XC.db.ui && XC.db.ui.role === r ? 'checked' : '') + '"> <span>' + E(r) + '</span></label>';
    }).join('') + '</div>' +
      '<div class="qcc-hint" style="margin-top:10px">方案第三章的五类角色。原型阶段切换只作标注，不改变数据可见性；' +
      '数据权限按数据域在「统计分析与数据管理 → 配置」里配置（沿用统一角色权限体系，不新增权限体系）。</div>';
    var m = QCC.modal({
      title: '切换操作角色', body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-role-ok">确定</button>'
    });
    m.el.querySelector('#xc-role-ok').addEventListener('click', function () {
      var r = m.el.querySelector('input[name=xcRole]:checked');
      if (r) {
        XC.db.ui = XC.db.ui || {};
        XC.db.ui.role = r.value;
        XC.setActor(r.value === '系统管理员' ? '管理员·黄海' : r.value === '审核医生' ? '审核医生·周宁' :
          r.value === '随访/管理人员' ? '随访人员·陈晓' : '录入员·王蕾');
        XC.save();
      }
      m.close();
      XR.rerender();
    });
  };
  ACTIONS.doExport = function (kind) {
    var f = (XR.exportFilter && XR.exportFilter[kind]) || {};
    var pack = XC.buildExport(kind, f);
    if (!pack) { XC.toast('未知的导出类型', 'error'); return; }
    if (!pack.count) { XC.toast('当前筛选范围内没有可导出的记录', 'error'); return; }
    var ok = XC.downloadCsv(pack.def.title + '_' + XC.dayStr(new Date()) + '.csv', pack.head, pack.rows);
    if (!ok) { XC.toast('浏览器环境不支持文件下载，已取消导出', 'error'); return; }
    XC.toast('已导出 ' + pack.count + ' 条记录：' + pack.def.title + (f && Object.keys(f).some(function (k) { return f[k]; }) ? '（沿用当前统计筛选条件）' : ''));
  };
  ACTIONS.dictHelp = function () {
    QCC.modal({
      title: '口径说明（第八章 待澄清假设）',
      wide: true,
      body: '<div class="xc-help">' + [
        ['检查完成率', '分母口径原文未定义。原型按「应检查人数（评估结论=高危，或已完成检查）」为分母。'],
        ['阳性率', '按「AI 判读阳性/可疑阳性且人工审核通过」÷「已出检查结果人数」计算，需业务方确认。'],
        ['转诊完成率', '按「已就诊及之后阶段（或已闭环）」÷「审核通过且阳性病例」计算，需业务方确认。'],
        ['确诊率', '按「确诊结果=恶性肿瘤」÷「完成进一步检查的病例」计算，需业务方确认。'],
        ['登记人数', '统计口径未定义，是否包含已退出/未完成居民待确认；原型默认全部纳入，可按参与状态筛选。'],
        ['闭环状态枚举', '原文只出现「未闭环 / 已闭环」，细分阶段（待转诊 / 已转诊待就诊 / 已就诊待确诊 / 已确诊随访中 / 已排除 / 失访）为假设值。'],
        ['中间态居民', '「评估中」的居民计入登记统计，但不进入待检查/转诊动作。']
      ].map(function (x) { return '<div class="xc-help-row"><b>' + E(x[0]) + '</b><span>' + E(x[1]) + '</span></div>'; }).join('') + '</div>' +
        '<div class="qcc-hint">以上均为保证方案可推进所做的最小必要假设，业务方确认后仅需调整参数/枚举值，不影响页面结构。</div>'
    });
  };

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '.xc-page{display:flex;flex-direction:column;gap:0}',
    '.xc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:12px}',
    '.xc-head-main{min-width:0}',
    '.xc-head-title{font-size:18px;font-weight:600;color:var(--color-text-title);line-height:1.3}',
    '.xc-head-sub{font-size:12.5px;color:var(--color-text-muted);margin-top:5px;line-height:1.6;max-width:860px}',
    '.xc-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}',
    '.xc-rolechip{height:30px;padding:0 12px;border:1px solid var(--border);border-radius:15px;background:#f8fafc;color:#475569;font-size:12.5px;cursor:pointer}',
    '.xc-rolechip:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc-steps{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:10px;background:#fff;border:1px solid var(--border);border-radius:8px;margin-bottom:14px}',
    '.xc-step{display:flex;align-items:center;gap:9px;padding:7px 12px 7px 8px;border:1px solid transparent;border-radius:6px;background:transparent;cursor:pointer;text-align:left}',
    '.xc-step:hover{background:var(--primary-soft)}',
    '.xc-step.is-current{background:var(--primary-soft);border-color:#c7d7f3}',
    '.xc-step-no{flex:0 0 22px;width:22px;height:22px;border-radius:50%;background:#eef2f7;color:#64748b;font-size:11.5px;font-weight:700;display:flex;align-items:center;justify-content:center}',
    '.xc-step.is-current .xc-step-no{background:var(--primary);color:#fff}',
    '.xc-step-tx{display:flex;flex-direction:column;line-height:1.25}',
    '.xc-step-tx b{font-size:13px;color:#1e293b;font-weight:600}',
    '.xc-step.is-current .xc-step-tx b{color:var(--primary-strong)}',
    '.xc-step-tx i{font-style:normal;font-size:11px;color:#94a3b8}',
    '.xc-step-n{min-width:20px;height:20px;line-height:20px;padding:0 6px;border-radius:10px;background:#eef2f7;color:#475569;font-size:11px;font-weight:600;text-align:center}',
    '.xc-step.is-current .xc-step-n{background:#fff;color:var(--primary)}',
    '.xc-step-arrow{color:#cbd5e1;font-size:14px}',
    '.xc-kpi-label{flex-wrap:wrap;align-items:center;gap:4px 6px}',
    '.xc-kpi-name{white-space:nowrap}',
    '.xc-caliber{white-space:nowrap;flex:0 0 auto}',
    '.qcc-filter.xc-filter .form-group.wide{width:210px}',
    '.qcc-filter.xc-filter .form-group option{font-size:12.5px}',
    '.xc-badge-lock{cursor:default}',
    '.xc-muted{color:var(--color-text-muted)}',
    '.xc-filter .form-group{width:168px}',
    '.xc-filter .form-group.wide{width:210px}',
    '.xc-more-n{display:inline-block;margin-left:6px;min-width:16px;height:16px;line-height:16px;border-radius:8px;background:var(--primary);color:#fff;font-size:10.5px;text-align:center}',
    '.xc-panel .panel-body{padding:16px 18px}',
    '.xc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:12px;margin-bottom:14px}',
    '.xc-kpi{border:1px solid var(--border);border-radius:8px;background:#fff;padding:13px 15px;cursor:pointer;transition:border-color .15s}',
    '.xc-kpi:hover{border-color:var(--primary)}',
    '.xc-kpi.is-static{cursor:default}',
    '.xc-kpi-label{font-size:12px;color:#64748b;display:flex;align-items:center;gap:4px}',
    '.xc-kpi-value{font-size:23px;font-weight:700;color:var(--color-text-title);margin-top:3px;font-family:var(--font-num,inherit)}',
    '.xc-kpi-value em{font-style:normal;font-size:12px;font-weight:500;color:#94a3b8;margin-left:4px}',
    '.xc-kpi-sub{font-size:11.5px;color:var(--color-text-muted);margin-top:3px}',
    '.xc-caliber{display:inline-flex;align-items:center;font-size:11px;color:#b45309;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:1px 7px;cursor:help;font-weight:500}',
    '.xc-bars{display:flex;flex-direction:column;gap:7px}',
    '.xc-bar-row{display:grid;grid-template-columns:96px 1fr 90px;align-items:center;gap:10px;font-size:12.5px}',
    '.xc-bar-label{color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}',
    '.xc-bar-track{height:16px;background:#f1f5f9;border-radius:4px;overflow:hidden}',
    '.xc-bar-track i{display:block;height:100%;border-radius:4px;background:linear-gradient(90deg,#7ea3e8,var(--primary));transition:width .4s ease}',
    '.xc-bar-row.is-hot .xc-bar-track i{background:linear-gradient(90deg,#f08a96,#dc3545)}',
    '.xc-bar-val{font-family:var(--font-num,monospace);font-weight:600;color:#334155}',
    '.xc-bar-val em{font-style:normal;color:#94a3b8;font-weight:400;font-size:11.5px}',
    '.xc-trend{width:100%;height:auto;display:block}',
    '.xc-heat{overflow:auto}',
    '.xc-heat table{border-collapse:separate;border-spacing:2px;font-size:12px}',
    '.xc-heat th{font-weight:600;color:#475569;padding:5px 8px;background:#f8fafc;white-space:nowrap}',
    '.xc-heat th:first-child{text-align:right}',
    '.xc-heat td{width:52px;height:28px;text-align:center;color:#334155;border-radius:3px;font-family:var(--font-num,monospace)}',
    '.xc-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
    '.xc-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}',
    '.xc-tl{position:relative;padding-left:4px}',
    '.xc-tl-item{position:relative;display:flex;gap:12px;padding-bottom:16px}',
    '.xc-tl-item:not(:last-child):after{content:"";position:absolute;left:11px;top:26px;bottom:0;width:1px;background:var(--border)}',
    '.xc-tl-dot{flex:0 0 24px;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;background:#eef2f7;color:#64748b;z-index:1}',
    '.xc-tl-dot.reg{background:#e8f1ff;color:#2563eb}.xc-tl-dot.ev{background:#fff4e5;color:#b45309}.xc-tl-dot.ex{background:#eef7ff;color:#0369a1}',
    '.xc-tl-dot.au{background:#f3e8ff;color:#7e22ce}.xc-tl-dot.rf{background:#fde7ea;color:#b42335}.xc-tl-dot.ok{background:#e8f5e9;color:#2e7d32}',
    '.xc-tl-body{flex:1;min-width:0}',
    '.xc-tl-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}',
    '.xc-tl-head b{font-size:13.5px;color:var(--color-text-title)}',
    '.xc-tl-time{font-size:12px;color:var(--color-text-muted);font-family:var(--font-num,monospace)}',
    '.xc-tl-note{font-size:12.5px;color:var(--color-text-body);margin-top:3px;line-height:1.6}',
    '.xc-tl-toggle{margin-left:auto;font-size:12px;color:var(--primary);cursor:pointer;background:none;border:0}',
    '.xc-tl-detail{margin-top:8px;padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:6px}',
    '.xc-kv{display:grid;grid-template-columns:96px 1fr;gap:6px 10px;font-size:12.5px;margin:0}',
    '.xc-kv dt{color:#64748b}.xc-kv dd{margin:0;color:#1e293b;word-break:break-all}',
    '.xc-profile{display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-bottom:14px}',
    '.xc-profile-main{display:flex;gap:16px;align-items:center;padding:16px 18px;background:linear-gradient(135deg,#f5f9ff,#fff);border:1px solid var(--border);border-radius:8px}',
    '.xc-avatar{width:52px;height:52px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:600;flex:0 0 52px}',
    '.xc-profile-name{font-size:18px;font-weight:700;color:var(--color-text-title);display:flex;align-items:center;gap:10px}',
    '.xc-profile-meta{font-size:12.5px;color:#64748b;margin-top:5px;display:flex;gap:14px;flex-wrap:wrap}',
    '.xc-warnbar{display:flex;align-items:center;gap:8px;padding:9px 13px;margin-bottom:12px;border:1px solid #f2cf73;border-left:4px solid #f4b400;border-radius:6px;background:#fff8e6;color:#594414;font-size:12.5px;line-height:1.6}',
    '.xc-warnbar.info{border-color:#b6d4fe;border-left-color:#3b82f6;background:#eff6ff;color:#1e3a8a}',
    '.xc-warnbar.danger{border-color:#f3b4bd;border-left-color:#dc3545;background:#fde7ea;color:#842029}',
    '.xc-days{font-family:var(--font-num,monospace);font-weight:700}',
    '.xc-days.warn{color:#b45309}.xc-days.over{color:#b42335}',
    '.xc-actions-cell{display:flex;gap:4px;flex-wrap:wrap}',
    '.xc-btn-link{background:none;border:0;color:var(--primary);cursor:pointer;font-size:12px;padding:0 4px}',
    '.xc-btn-link.danger{color:#b42335}',
    '.xc-btn-link:disabled{color:#cbd5e1;cursor:not-allowed}',
    '.xc-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}',
    '.xc-form-grid .full{grid-column:1/-1}',
    '.xc-form-grid label{font-size:12.5px;color:#64748b;display:block;margin-bottom:5px}',
    '.xc-form-grid input,.xc-form-grid select,.xc-form-grid textarea{width:100%;height:36px;border:1px solid #d1d8e0;border-radius:4px;padding:0 10px;font-size:13px;color:#1f2937;background:#fff}',
    '.xc-form-grid textarea{height:auto;min-height:64px;padding:8px 10px;resize:vertical}',
    '.xc-form-grid .req:after{content:" *";color:var(--danger)}',
    '.xc-dropzone{border:1.5px dashed #c7d2e0;border-radius:8px;padding:22px;text-align:center;color:#64748b;font-size:13px;background:#fafcff;cursor:pointer}',
    '.xc-dropzone:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc-preview{max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:6px;margin-top:10px}',
    '.xc-preview .data-table{min-width:640px;font-size:12px}',
    '.xc-ok{color:#2e7d32;font-weight:600}.xc-err{color:#b42335;font-weight:600}',
    '.xc-help-row{display:grid;grid-template-columns:130px 1fr;gap:12px;padding:8px 0;border-bottom:1px dashed var(--border);font-size:13px;line-height:1.7}',
    '.xc-help-row:last-child{border-bottom:0}',
    '.xc-help-row b{color:#334155}',
    '.xc-matrix{width:100%;border-collapse:collapse;font-size:12.5px}',
    '.xc-matrix th,.xc-matrix td{border:1px solid var(--border);padding:8px 10px;text-align:center}',
    '.xc-matrix th:first-child,.xc-matrix td:first-child{text-align:left;background:#f8fafc;white-space:nowrap}',
    '.xc-matrix select{height:30px;border:1px solid #d1d8e0;border-radius:4px;font-size:12.5px;padding:0 6px;background:#fff}',
    '.xc-flow{display:flex;align-items:center;gap:0;flex-wrap:wrap;margin:6px 0 4px}',
    '.xc-flow-step{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:86px;font-size:11.5px;color:#94a3b8}',
    '.xc-flow-dot{width:26px;height:26px;border-radius:50%;border:2px solid #dbe3ee;background:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;color:#94a3b8}',
    '.xc-flow-step.is-done{color:#2e7d32}.xc-flow-step.is-done .xc-flow-dot{background:#e8f5e9;border-color:#a5d6a7;color:#2e7d32}',
    '.xc-flow-step.is-current{color:var(--primary)}.xc-flow-step.is-current .xc-flow-dot{background:var(--primary);border-color:var(--primary);color:#fff}',
    '.xc-flow-arrow{color:#cbd5e1;padding:0 2px 18px}',
    '.xc-split{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.xc-cmp{border:1px solid var(--border);border-radius:8px;overflow:hidden}',
    '.xc-cmp-hd{padding:8px 12px;font-size:12.5px;font-weight:600;color:#475569;background:#f8fafc;border-bottom:1px solid var(--border)}',
    '.xc-cmp-bd{padding:12px}',
    '.xc-pick{border:1px solid var(--border);border-radius:8px;padding:12px 14px;background:#fff;margin-bottom:10px;cursor:pointer}',
    '.xc-pick:hover{border-color:var(--primary)}',
    '.xc-clear-filter{height:32px;align-self:flex-end;padding:0 10px;border:1px dashed #cbd5e1;border-radius:4px;background:#fff;color:#64748b;font-size:12.5px;cursor:pointer}',
    '.xc-clear-filter:hover{border-color:var(--primary);color:var(--primary)}',
    '.xc-table tbody tr.xc-row{cursor:pointer}',
    '.xc-mono{font-family:var(--font-num,monospace)}',
    '.xc-profile-side{padding:14px 16px;border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.xc-side-title{font-size:13px;font-weight:600;color:#475569;margin-bottom:10px}',
    '.xc-side-actions{display:flex;flex-direction:column;gap:8px}',
    '.xc-side-actions .btn{width:100%}',
    '.xc-judge{display:flex;align-items:center;gap:14px;padding:12px 14px;border-radius:8px;margin-bottom:8px}',
    '.xc-judge--danger{background:#fdecee;border:1px solid #f3b4bd}.xc-judge--success{background:#eaf6ec;border:1px solid #b7dfbc}',
    '.xc-judge--muted{background:#f1f5f9;border:1px solid #e2e8f0}',
    '.xc-judge-v{font-size:20px;font-weight:700}',
    '.xc-judge--danger .xc-judge-v{color:#b42335}.xc-judge--success .xc-judge-v{color:#2e7d32}.xc-judge--muted .xc-judge-v{color:#64748b}',
    '.xc-judge-s{font-size:12.5px;color:#475569}',
    '.xc-kvlist{display:flex;flex-direction:column;gap:0}',
    '.xc-kvrow{display:grid;grid-template-columns:110px 1fr;gap:10px;padding:7px 0;border-bottom:1px dashed var(--border);font-size:12.5px}',
    '.xc-kvrow:last-child{border-bottom:0}',
    '.xc-kvrow>span{color:#64748b}',
    '.xc-sublist{margin-top:10px;border-top:1px solid var(--border);padding-top:8px}',
    '.xc-substep{display:grid;grid-template-columns:128px 96px 1fr;gap:8px;font-size:12px;color:#475569;padding:3px 0}',
    '.xc-substep i{font-style:normal;color:#94a3b8;grid-column:3}',
    '.xc-muted-row{opacity:.85}',
    '.xc-tabs-wrap{margin-bottom:14px}',
    '.xc-charts{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
    '.xc-chart{border:1px solid var(--border);border-radius:8px;background:#fff;padding:14px 16px;min-width:0}',
    '.xc-chart-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;color:#334155;margin-bottom:12px}',
    '.xc-chart-bd{min-height:60px}',
    '.xc-code{display:inline-block;font-family:var(--font-num,monospace);font-size:10.5px;font-weight:600;color:#64748b;background:#f1f5f9;border-radius:4px;padding:1px 6px}',
    '.xc-rate2{display:flex;gap:10px}.xc-rate2>div{flex:1;text-align:center;border:1px dashed var(--border);border-radius:8px;padding:14px 6px}',
    '.xc-rate2 b{display:block;font-size:24px;color:var(--primary-strong)}.xc-rate2 span{font-size:11.5px;color:#64748b}',
    '.xc-donut{display:flex;align-items:center;gap:14px}.xc-donut svg{width:110px;height:110px;flex:0 0 110px}',
    '.xc-donut-lg{display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:#475569}',
    '.xc-donut-lg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}',
    '.xc-stack2{display:flex;flex-direction:column;gap:14px}',
    '.xc-wrap{white-space:normal!important;line-height:1.6;min-width:260px}',
    '.xc-row.is-over td:first-child{box-shadow:inset 3px 0 0 #dc3545}',
    '.xc-closelabel{display:flex!important;align-items:center;font-size:13px!important;color:#1f2937!important;cursor:pointer}',
    '.xc-heat-note{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);font-size:12px;color:#475569}',
    '.xc-heat-note b{color:#b42335}',
    '.xc-dict-table{min-width:0!important;width:100%}',
    '.xc-dict-table th,.xc-dict-table td{height:38px;padding:0 8px;font-size:12.5px;white-space:nowrap}',
    '.xc-dict-table td:nth-child(2){max-width:150px;overflow:hidden;text-overflow:ellipsis}',
    '.xc-dict-table td:nth-child(4){white-space:nowrap}',
    '@media(max-width:1200px){.xc-charts{grid-template-columns:1fr}}',
    '@media(max-width:1100px){.xc-grid2,.xc-grid3,.xc-profile,.xc-split{grid-template-columns:1fr}.xc-head{flex-direction:column}}'
  ].join('\n');
  var st = document.createElement('style');
  st.id = 'xc-style';
  st.textContent = CSS;
  document.head.appendChild(st);
})();
