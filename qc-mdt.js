/* ============================================================================
 * qc-mdt.js — MDT 多学科诊疗质控 · 渲染层（2026-12-08 精简）
 *
 * 定位：MDT 只有**一个页面**（侧栏一个三级菜单项），**只统计一个指标**：
 *       「MDT 讨论率」。国家层面对肿瘤 MDT 只有一个可对标的量化要求
 *       （III 期及以上肿瘤初诊 MDT 率 >50%，见《江西省癌症防治专项行动方案
 *       （2025—2027年）》第六条），尚未发布肿瘤 MDT 专项质控指标体系。
 *
 * 2026-12-08 按需求删除的内容（不要再加回来）：
 *   · 顶部整排 KPI 卡片（讨论率/结论明确率/结论执行率/应讨论未讨论/统计期）
 *   · 指标切换条与第二个对外指标「MDT 结论执行率」（MDT-02）
 *     明细清单因此只出行 MDT-01，旧深链 qc-mdt-quality / qc-mdt-ind02 兜底到讨论率
 *   · 病例详情里的 P2/P3 判定仍在数据层保留（judgeRecord 不动），
 *     详情页「质控判定」卡仍展示三项，用于说明讨论质量，但不作为对外指标
 *
 * 前身（2026-10-21 版）的四个菜单页全部撤销：
 *   · MDT 质控总览     → 本页
 *   · 应讨论未讨论     → 本页明细「数据缺失」判定页签
 *   · 记录与执行质量   → 已删除（结论执行率不再作为对外指标）
 *   · 入组规则配置     → 并入「质控规则配置」qc-mdt-r 分组
 *   qc-mdt-detail 从「无入口死页」改为有入口的隐藏页。
 *
 * 页面：
 *   qc-mdt        MDT 质控（唯一菜单页「MDT指标统计」，单页两段）
 *   qc-mdt-detail 被质控数据（隐藏页：列与筛选条与六大绩效「被质控数据」一致）
 *   qc-mdt-case   病例质控详情（隐藏页）
 *
 * 页面结构（沿用六大绩效的筛选条 / 下钻 / 隐藏页范式）：
 *   [页内锚点] ①指标统计 / ②质控报表 —— 同页滚动定位，不再切页签
 *   [页头工具栏] 查看判定规则
 *   [① 指标统计] 筛选条 + 下钻指示条 + 自动下钻表
 *   [② 质控待办] 待办计数 + 状态分组（超时预警/需整改/待复核/待质控/通过）+ 病例表，点「处置」进详情
 *   [③ 质控报表] 全部病例概览 + 申请质控结果（完整性/授权/超时）
 *                + 结论质控分析（指南/专家确认/修改频率/低质量）+ 三份 CSV 导出
 *   [病例详情] 质控处置（审核意见 / 指派责任人 / 提交整改 / 复核）在页面内直接办理
 *   [筛选条] 统计年度 / 所属地区（五级级联）/ 医疗机构 / 癌种 + 重置 / 查询
 *   [自动下钻表] 全省→行设区市×列癌种；市→行机构×列癌种；机构→行癌种
 *   [被质控数据] 条件条（地区/机构/癌种/指标/关键字）+ 结果下拉 + 病例表 + 分页
 *   [病例详情] 基础信息 / 入组判定 / 诊疗过程 / 质控判定 / MDT 记录
 *
 * 取数：一律 window.qcMdt，渲染层不造数字。
 * 暴露：window.qcMdtPage = { pageIds, render, state, crumb }
 * ========================================================================== */
(function () {
  'use strict';

  var S = window.qcSpine;
  var U = window.qcUI;
  var M = window.qcMdt;

  var P = {
    year: '2026',
    /* 当前所在分段：stats 指标统计 / todo 质控待办 / report 质控报表。
       三段同页渲染，tab 只用于锚点高亮与「滚到该段」，不再切换视图。
       三段读同一批病例（数据层 window.qcMdt），质控动作在病例详情页内完成。 */
    tab: 'stats',
    /* 当前展示的指标：2026-12-08 起只保留「MDT 讨论率」，P.ind 固定 MDT-01。
       （字段保留是为了旧深链 qc-mdt-ind01/02 与详情页取数不报错） */
    ind: 'MDT-01',
    city: '', county: '', street: '', community: '',
    org: '', cancer: '',
    /* 被质控数据（隐藏页 qc-mdt-detail）的交叉条件：可同时带 city/org/cancer。
       null = 沿用顶部筛选条范围。 */
    scope: null, verdict: 'ALL', qc: 'ALL', timeout: 'ALL', page: 1,
    /* 病例质控详情（隐藏页 qc-mdt-case） */
    caseKey: ''
  };

  /* pageId → 指标。MDT 只有一个菜单页（qc-mdt），detail/case 是隐藏页。
     2026-12-08 只保留「MDT 讨论率」后，所有旧链接（含原来的结论执行率
     qc-mdt-quality / qc-mdt-ind02）一律兜底到讨论率，不再有第二个指标。 */
  var PAGEMAP = {
    'qc-mdt-overview': 'MDT-01',
    'qc-mdt-missing': 'MDT-01',
    'qc-mdt-quality': 'MDT-01',
    'qc-mdt-rules': 'MDT-01',
    'qc-mdt-ind01': 'MDT-01',
    'qc-mdt-ind02': 'MDT-01'
  };
  var PAGE_IDS = ['qc-mdt', 'qc-mdt-detail', 'qc-mdt-case', 'qc-mdt-whitelist'];

  function curInd() { return M.indOf(P.ind) || M.IND[0]; }
  function pageOf() { return 'qc-mdt'; }
  /* 当前指标对应的质控点（详情页「质控判定」卡按质控点查，只用于标注当前指标） */
  function curPoint() { return M.pointOf(curInd().id); }
  /* 指标序号的中文写法：明细列表按「指标一、讨论率」展示，与六大绩效台账同一编号法 */
  var IND_CN = { 'MDT-01': '一' };

  /* 重绘当前页：必须走 qcRender（只重绘质控容器）。
     不能走 window.renderPage —— 那是全量页面渲染，跨模块会互相抢页
     （历史问题：六大绩效页点「查询」被重绘成 MDT 页）。 */
  function rerender(id) {
    if (window.qcRender) { window.qcRender(id || pageOf()); return; }
    window.renderPage(pageOf());
  }

  /* ==================== 筛选条 ==================== */
  var AXIS_LABEL = { city: '设区市', org: '医疗机构', cancer: '癌种' };

  function cancerOptions() {
    /* MDT 只覆盖有入组规则的癌种（其余癌种命中率极低，列表里不出现） */
    var has = {};
    M.pool().forEach(function (r) { has[r.cancer] = 1; });
    var ids = S.CANCERS.filter(function (c) { return has[c.id]; }).map(function (c) { return c.id; });
    if (P.cancer && ids.indexOf(P.cancer) < 0) ids.push(P.cancer);
    return [{ v: '', l: '全部癌种' }].concat(ids.map(function (c) {
      return { v: c, l: S.cancer(c).name };
    }));
  }
  function orgOptions() {
    return S.ORGS.filter(function (o) {
      if (P.city && o.city !== P.city) return false;
      if (P.county && o.county !== P.county) return false;
      return true;
    }).map(function (o) { return { v: o.id, l: o.name }; });
  }
  function optHtml(list, cur) {
    return list.map(function (o) {
      return '<option value="' + S.esc(o.v) + '"' + (String(cur) === String(o.v) ? ' selected' : '') + '>' + S.esc(o.l) + '</option>';
    }).join('');
  }

  /* 顶部筛选条：统计年度 / 所属地区（五级级联）/ 医疗机构 / 癌种 + 重置 / 查询。
     与六大绩效同一套控件与交互：选完点「查询」生效（MDT 数据量大，显式确认
     比每次 change 全量重算更稳）。 */
  function scopeBar() {
    var yearOpts = ['2026', '2025', '2024'].map(function (y) { return { v: y, l: y }; });
    var path = [];
    if (P.city) path.push(S.cityName(P.city));
    if (P.county) path.push(P.county);
    if (P.street) path.push(P.street);
    if (P.community) path.push(P.community);
    function sel(key, label, list, cur) {
      return '<div class="fg w-mid"><label>' + S.esc(label) + '</label>' +
        '<select data-qcmdt="' + S.esc(key) + '">' + optHtml(list, cur) + '</select></div>';
    }
    return '<div class="qc-filter qc-scope" data-qcmdtfilter="1">' +
      '<div class="fg w-year"><label>统计年度</label>' +
      '<select data-qcmdt="year">' + optHtml(yearOpts, P.year) + '</select></div>' +
      '<div class="fg w-mid"><label>所属地区</label>' + U.cascader('mdt-region', path, '全部地区') + '</div>' +
      sel('org', '医疗机构', [{ v: '', l: '全部机构' }].concat(orgOptions()), P.org) +
      sel('cancer', '癌种', cancerOptions(), P.cancer) +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="filter:reset:mdt">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="filter:apply:mdt">查询</button>' +
      '</div>' +
      '</div>';
  }

  /* ==================== 范围口径 ==================== */
  function effOrgIds() {
    if (P.org) return [P.org];
    if (P.city) {
      var ids = S.ORGS.filter(function (o) {
        return o.city === P.city && (!P.county || o.county === P.county);
      }).map(function (o) { return o.id; });
      return ids.length ? ids : ['__none__'];
    }
    return null;
  }
  function cancerFilter() { return P.cancer ? [P.cancer] : null; }
  function scopeName() {
    if (P.org) return (S.org(P.org) || {}).name || P.org;
    if (P.city && P.county) return S.cityName(P.city) + ' · ' + P.county;
    if (P.city) return S.cityName(P.city);
    return '全省';
  }
  /* 明细页口径：P.scope 覆盖顶部筛选条（交叉下钻带的条件） */
  function dScope() { return P.scope || {}; }
  function dOrgIds() {
    var sc = dScope();
    if (sc.org) return [sc.org];
    if (sc.city) {
      var ids = S.ORGS.filter(function (o) {
        return o.city === sc.city && (!sc.county || o.county === sc.county);
      }).map(function (o) { return o.id; });
      return ids.length ? ids : ['__none__'];
    }
    return effOrgIds();
  }
  function dCancerIds() {
    var sc = dScope();
    return sc.cancer ? [sc.cancer] : cancerFilter();
  }
  function dLabel() {
    var sc = dScope(), parts = [];
    if (sc.org) parts.push((S.org(sc.org) || {}).name || sc.org);
    else if (sc.city) parts.push(sc.county ? S.cityName(sc.city) + ' · ' + sc.county : S.cityName(sc.city));
    if (sc.cancer) parts.push(S.cancer(sc.cancer).name);
    return parts.length ? parts.join(' · ') : scopeName();
  }

  /* ==================== 自动下钻 ==================== */
  /* 表格形态完全由筛选条决定（与六大绩效同一套逻辑）：
       全省          → 行=设区市，列=癌种
       设区市/区县   → 行=该范围机构，列=癌种
       再选定机构    → 行=该机构各癌种（单维）
       锁定癌种      → 列塌掉，退化为单维表 */
  function autoAxis() {
    var cancerLocked = !!P.cancer;
    if (P.org) return { row: 'cancer', col: 'none' };
    if (P.city) return { row: 'org', col: cancerLocked ? 'none' : 'cancer' };
    return { row: 'city', col: cancerLocked ? 'none' : 'cancer' };
  }
  function buildAxis(dim) {
    var i = curInd();
    if (dim === 'city') {
      var cs = S.CITIES;
      if (P.city) cs = cs.filter(function (c) { return c.code === P.city; });
      return cs.map(function (c) {
        return { key: c.code, label: c.name, scope: { city: c.code },
          orgIds: S.ORGS.filter(function (o) { return o.city === c.code; }).map(function (o) { return o.id; }) };
      });
    }
    if (dim === 'org') {
      var os = S.ORGS.filter(function (o) {
        if (P.city && o.city !== P.city) return false;
        if (P.county && o.county !== P.county) return false;
        return true;
      });
      if (P.org) os = os.filter(function (o) { return o.id === P.org; });
      return os.map(function (o) {
        return { key: o.id, label: o.name, sub: o.county || o.level,
          scope: { org: o.id, city: o.city, county: o.county }, orgIds: [o.id] };
      });
    }
    /* 癌种轴只列真正有 MDT 数据的癌种 */
    var has = {};
    M.pool().forEach(function (r) { has[r.cancer] = 1; });
    var ids = S.CANCERS.filter(function (c) { return has[c.id]; }).map(function (c) { return c.id; });
    if (P.cancer) ids = ids.filter(function (x) { return x === P.cancer; });
    return ids.map(function (cid) {
      var c = S.cancer(cid);
      return { key: cid, label: c.name, sub: c.icd, scope: { cancer: cid }, cancerIds: [cid] };
    });
  }

  /* 求交：两个轴单元 + 顶部范围。交集为空返回 ['__none__']（空数组=不限，最易错） */
  function both(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    var out = a.filter(function (x) { return b.indexOf(x) >= 0; });
    return out.length ? out : ['__none__'];
  }
  function crossAgg(r, c) {
    return M.indAgg(curInd().id,
      both(both(r && r.orgIds, c && c.orgIds), effOrgIds()),
      both(both(r && r.cancerIds, c && c.cancerIds), cancerFilter()));
  }

  /* ==================== 表格 ==================== */
  function valHtml(a, bold) {
    if (!a || !a.den) return '<span style="color:#cbd5e1">—</span>';
    return '<span style="font-weight:' + (bold ? '700' : '600') + ';color:' +
      (a.pass ? '#2e7d32' : '#b42335') + ';font-variant-numeric:tabular-nums">' +
      S.f1(a.value) + '%</span>';
  }
  function actLink(text, action) { return { h: U.link(text, action), cls: 'num act' }; }

  /* 交叉矩阵：行 × 列，单元格同时受两轴约束，可点开被质控数据 */
  function matrixTable(ax) {
    var i = curInd();
    var rows = buildAxis(ax.row), cols = buildAxis(ax.col);
    var head = [AXIS_LABEL[ax.row]]
      .concat(cols.map(function (c) { return '#' + c.label; }))
      .concat(['#合计', '操作']);
    var body = rows.map(function (r) {
      var cells = [{ h: rowHead(r), cls: 'txt' }];
      cols.forEach(function (cc) {
        cells.push({ h: crossCellBtn(crossAgg(r, cc), r, cc), cls: 'num' });
      });
      cells.push({ h: valHtml(M.indAgg(i.id, both(r.orgIds, effOrgIds()), cancerFilter()), true), cls: 'num' });
      cells.push(actLink('被质控数据', 'mdt:x:' + encScope(r.scope)));
      return { cells: cells };
    });
    var tCells = [{ h: '合计', cls: 'txt' }];
    cols.forEach(function (cc) {
      tCells.push({ h: valHtml(M.indAgg(i.id, both(cc.orgIds, effOrgIds()), both(cc.cancerIds, cancerFilter())), true), cls: 'num' });
    });
    tCells.push({ h: valHtml(M.indAgg(i.id, effOrgIds(), cancerFilter()), true), cls: 'num' });
    tCells.push({ h: '', cls: 'num act' });
    body.push({ cls: 'sum-row', cells: tCells });

    return U.card('',
      U.note('范围：' + S.esc(scopeName()) + '。行 = ' + AXIS_LABEL[ax.row] + '，列 = ' + AXIS_LABEL[ax.col] +
        '；每格为该行该列<b>交叉条件</b>下的指标值，绿=达标、红=未达标、「—」=该癌种无应讨论病例。' +
        '格子可点，进入的被质控数据<b>同时带行、列两个条件</b>。') +
      U.table(head, body, { compact: true, fit: true }));
  }
  function crossCellBtn(a, r, c) {
    if (!a || !a.den) return '<span style="color:#cbd5e1">—</span>';
    var col = a.pass ? '#2e7d32' : '#b42335';
    return '<button class="qc-link" style="color:' + col + ';font-variant-numeric:tabular-nums" ' +
      'data-qc="mdt:x:' + encScope(mergeScope(r.scope, c.scope)) + '" ' +
      'title="查看该行列交叉下的被质控数据">' + S.f1(a.value) + '%</button>';
  }
  function rowHead(r) {
    var html = S.esc(r.label);
    if (r.sub) html += '<span style="color:#94a3b8;font-size:11px"> ' + S.esc(r.sub) + '</span>';
    return html;
  }

  /* 单维表（机构锁定 / 癌种锁定时）：列随指标裁剪 */
  function singleTable(ax) {
    var i = curInd();
    var rows = buildAxis(ax.row);
    var ofs = effOrgIds();
    var bodyRows = rows.map(function (r) {
      var a = M.indAgg(i.id, both(r.orgIds, ofs), both(r.cancerIds, cancerFilter()));
      var yoy = M.yoy(i.id, both(r.orgIds, ofs), both(r.cancerIds, cancerFilter()));
      var miss = missCount(both(r.orgIds, ofs), both(r.cancerIds, cancerFilter()));
      return {
        cells: [
          { h: rowHead(r), cls: 'txt' },
          { h: '<b>' + S.f1(a.value) + '%</b>', cls: 'num' },
          { h: a.pass ? '<span class="badge badge-success">达标</span>' : '<span class="badge badge-danger">未达标</span>', cls: 'center' },
          { h: S.fmt(a.num), cls: 'num' },
          { h: S.fmt(a.den), cls: 'num' },
          { h: miss > 0 ? '<span style="color:#b42335;font-weight:600">' + S.fmt(miss) + '</span>' : '0', cls: 'num' },
          { h: (yoy == null ? '—' : (yoy >= 0 ? '+' : '') + yoy + '%'), cls: 'num' },
          actLink('被质控数据', 'mdt:x:' + encScope(r.scope))
        ],
        cls: a.pass ? '' : 'abn-row'
      };
    });
    var tot = M.indAgg(i.id, ofs, cancerFilter());
    bodyRows.push({
      cls: 'sum-row',
      cells: [
        { h: P.org ? (S.org(P.org) || {}).name + ' 合计' : '合计（当前筛选）', cls: 'txt' },
        { h: '<b>' + S.f1(tot.value) + '%</b>', cls: 'num' },
        { h: tot.pass ? '<span class="badge badge-success">达标</span>' : '<span class="badge badge-danger">未达标</span>', cls: 'center' },
        { h: S.fmt(tot.num), cls: 'num' },
        { h: S.fmt(tot.den), cls: 'num' },
        { h: S.fmt(missCount(ofs, cancerFilter())), cls: 'num' },
        { h: '—', cls: 'num' },
        { h: '', cls: 'num act' }
      ]
    });
    return U.card('',
      U.note('当前范围：' + S.esc(scopeName()) + '。下表按' + AXIS_LABEL[ax.row] +
        '拆分，用于定位拉低合计的短板；「应讨论未讨论」即命中入组规则但无有效讨论记录的病例数。') +
      U.table([AXIS_LABEL[ax.row], '#' + i.name, '达标', '#分子', '#分母', '#应讨论未讨论', '#同比', '操作'],
        bodyRows, { compact: true, fit: true }));
  }

  /* 该范围内「应讨论未讨论」病例数（P1 判定为数据缺失） */
  function missCount(orgIds, cancerIds) {
    var vc = M.verdictCounts({ point: 'P1', orgIds: orgIds, cancerIds: cancerIds });
    return vc.miss || 0;
  }

  /* ==================== 下钻指示条 ==================== */
  function drillBar() {
    var trail = '<span class="qc-pf-trail"><span class="lb">当前范围</span><span class="lv on">全省</span>';
    if (P.city) trail += '<span class="sep">›</span><span class="lv on">' + S.esc(S.cityName(P.city)) + '</span>';
    if (P.county) trail += '<span class="sep">›</span><span class="lv on">' + S.esc(P.county) + '</span>';
    if (P.street) trail += '<span class="sep">›</span><span class="lv">' + S.esc(P.street) + '</span>';
    if (P.community) trail += '<span class="sep">›</span><span class="lv">' + S.esc(P.community) + '</span>';
    if (P.org) trail += '<span class="sep">›</span><span class="lv on">' + S.esc((S.org(P.org) || {}).name || P.org) + '</span>';
    if (P.cancer) trail += '<span class="sep">›</span><span class="lv on">' + S.esc(S.cancer(P.cancer).name) + '</span>';
    trail += '</span>';
    var hint = (P.street || P.community)
      ? '<span class="qc-pf-hint">已选到' + (P.community ? '社区' : '街道') +
        '，MDT 数据仅到机构层级，按所属' + (P.county ? P.county : '设区市') + '统计</span>'
      : '';
    var back = (P.org || P.county || P.street || P.city || P.cancer)
      ? '<button class="btn btn-ghost btn-sm" data-qc="mdt:upOne">← 返回上一级</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="filter:reset:mdt2">回到全省</button>'
      : '';
    return '<div class="qc-pf-dimbar">' + trail + hint +
      '<span class="qc-pf-db-acts">' + back +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:report:open">质控报告</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:detailOpen">被质控数据明细</button></span>' +
      '</div>';
  }

  /* ==================== 被质控数据（隐藏页） ==================== */
  function encScope(sc) {
    var parts = [];
    for (var k in (sc || {})) if (sc[k]) parts.push(k + '=' + sc[k]);
    return parts.join(';');
  }
  function mergeScope(a, b) {
    var o = {};
    for (var k in (a || {})) if (a[k]) o[k] = a[k];
    for (var k2 in (b || {})) if (b[k2]) o[k2] = b[k2];
    return o;
  }
  function parseScope(s) {
    var o = {};
    String(s == null ? '' : s).split(';').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      if (p[0] && p[1]) o[p[0]] = p[1];
    });
    return o;
  }

  function renderDetailPage() {
    var ofs = dOrgIds(), cfs = dCancerIds();
    var sc = dScope();
    /* 2026-12-08 列表口径与「六大绩效质控 · 被质控数据」完全对齐：
       ①= 居民/身份证 · 指标/编码 · 癌种 · 医院 · 科室/医生 · 分子 · 业务日期 · 判定原因 · 操作。
       数据源 M.mixCases（跨两个对外指标的合并台账），与指标分子分母严格同源。 */
    var data = M.mixCases({
      orgIds: ofs, cancerIds: cfs, verdict: P.verdict, qc: P.qc, timeout: P.timeout,
      keyword: sc.keyword || '', ind: sc.ind || '',
      limit: 20, offset: (P.page - 1) * 20
    });
    var vc = data.counts;
    var qcc = data.qcCounts;

    var maxP = Math.max(1, Math.ceil(data.total / 20));
    if (P.page > maxP) P.page = maxP;
    if (P.page < 1) P.page = 1;

    var rows = data.rows.map(function (e) {
      var r = e.r, ok = e.v === 'ok';
      var meta = M.indOf(e.ind) || {};
      /* 指标列与六大绩效同一写法：「指标一、讨论率」 编码次行 */
      var indName = '指标' + IND_CN[e.ind] + '、' + (meta.short || meta.name || e.ind);
      var orgLabel = S.esc(r.orgShort || r.orgName) + '（' + S.esc(r.orgCode || '—') + '）';
      return {
        cls: ok ? '' : 'abn-row',
        cells: [
          /* 居民 / 身份证：姓名 + 脱敏身份证，两行显示 */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(r.name) + '</span>' +
               '<span class="l2">' + S.esc(S.maskIdNo(r.idNo)) + '</span></div>', cls: 'txt' },
          /* 指标 / 编码 */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(indName) + '</span>' +
               '<span class="l2">' + S.esc(M.indCodeOf(e.ind)) + '</span></div>', cls: 'txt' },
          { h: S.esc(r.cancerName), cls: 'txt' },
          { h: orgLabel, cls: 'txt' },
          /* 科室 / 医生（工号） */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(r.dept) + '（' + S.esc(r.deptCode) + '）</span>' +
               '<span class="l2">' + S.esc(r.doctor) + '（' + S.esc(r.doctorCode) + '）</span></div>', cls: 'txt' },
          /* 分子：是否计入分子（符合=是），用徽标表达 */
          { h: ok ? U.badge('是', 'success') : U.badge('否', 'caution'), cls: 'center' },
          { h: S.esc(r.bizDate), cls: 'txt' },
          { h: ok ? '—' : '<span class="qc-pf-reason" style="color:#b42335" title="' + S.esc(e.reason || '') + '">' + S.esc(e.reason || '—') + '</span>', cls: 'txt' },
          /* 质控状态：与详情页「质控处置」同源（通过 / 需整改 / 不通过） */
          { h: e.qc === '通过' ? U.badge('通过', 'success')
               : e.qc === '需整改' ? U.badge('需整改', 'danger')
               : U.badge('不通过', 'caution'), cls: 'center' },
          /* 是否超时：这一列只区分「超时 / 未超时」两态，不显示耗时也不细分类型
             （2026-12-10 按需求收窄）。区分在途／已完成、看具体耗时请进详情页。 */
          { h: r.overdue
                 ? '<span style="color:#b42335;font-weight:600">超时</span>'
                 : r.hasRecord
                   ? '<span style="color:#15803d">未超时</span>'
                   : '<span style="color:#94a3b8">—</span>', cls: 'center' },
          /* 操作列只保留「详情」：被质控记录是质控证据链，不提供删除 */
          { h: U.link('详情', 'mdt:case:' + r.key), cls: 'num act' }
        ]
      };
    });

    return '<div class="qc-page">' +
      U.head('被质控数据',
        dLabel() + ' · MDT 指标合并台账，共 ' + S.fmt(data.total) + ' 条（抽样）', '', false,
        '<button class="btn btn-ghost btn-sm" data-qc="mdt:back">← 返回 MDT 质控</button>') +
      detailScopeBar(vc, qcc, data.total) +
      U.card('被质控数据',
        U.table(['居民/身份证', '指标/编码', '癌种', '医院', '科室/医生', '分子', '业务日期', '判定原因', '质控状态', '是否超时', '操作'], rows,
          {
            compact: true, empty: '该交叉条件下暂无被质控数据',
            widths: ['12%', '17%', '6%', '13%', '12%', '5%', '9%', '9%', '7%', '7%', '3%'],
            align: { 5: 'center', 8: 'center' }
          }) +
        U.pager(data.total, P.page, 20, 'mdt')) +
      '</div>';
  }

  function detailScopeBar(vc, qcc, total) {
    var sc = dScope();
    var orgOpts = [{ v: '', l: '全部机构' }].concat(
      S.ORGS.filter(function (o) {
        if (sc.city && o.city !== sc.city) return false;
        if (sc.county && o.county !== sc.county) return false;
        return true;
      }).map(function (o) { return { v: o.id, l: o.name }; })
    );
    var canOpts = cancerOptions();
    /* 质控状态：与列表「质控状态」列同源。需整改单列（质控员最常筛的处置队列），
       其余（待质控 / 待复核）归入「不通过」。 */
    qcc = qcc || { ALL: 0, pass: 0, rectify: 0, fail: 0 };
    var qcOpts = [
      { v: 'ALL', l: '全部状态（' + S.fmt(qcc.ALL || 0) + '）' },
      { v: 'pass', l: '通过（' + S.fmt(qcc.pass || 0) + '）' },
      { v: 'rectify', l: '需整改（' + S.fmt(qcc.rectify || 0) + '）' },
      { v: 'fail', l: '不通过（' + S.fmt(qcc.fail || 0) + '）' }
    ];
    var path = [];
    if (sc.city) {
      for (var ci = 0; ci < S.CITIES.length; ci++) if (S.CITIES[ci].code === sc.city) path.push(S.CITIES[ci].name);
    }
    if (sc.county) path.push(sc.county);
    function sel(key, label, list, cur) {
      return '<div class="fg w-mid"><label>' + S.esc(label) + '</label>' +
        '<select data-qcmdt-scope="' + S.esc(key) + '">' + optHtml(list, cur) + '</select></div>';
    }
    return '<div class="qc-filter qc-scope" data-qcmdtscope="1">' +
      '<div class="fg w-mid"><label>所属地区</label>' +
      U.cascader('mdt-detail-region', path, '全部地区') + '</div>' +
      sel('org', '医疗机构', orgOpts, sc.org || '') +
      sel('cancer', '癌种', canOpts, sc.cancer || '') +
      sel('qc', '质控状态', qcOpts, P.qc || 'ALL') +
      sel('timeout', '是否超时', [
        { v: 'ALL', l: '全部' },
        { v: 'yes', l: '超时' },
        { v: 'no', l: '未超时' }
      ], P.timeout || 'ALL') +
      '<div class="fg w-mid"><label>关键字</label>' +
      '<input type="text" data-qcmdt-scope="keyword" placeholder="居民 / 身份证 / 编码 / 医院 / 医生" value="' +
      S.esc(sc.keyword || '') + '"></div>' +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:scope:reset">重置条件</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:scope:apply">查询</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:export:detail"' +
        (total ? '' : ' disabled') + '>导出质控结果报表（CSV）</button>' +
      '</div>' +
      '</div>';
  }
  /* 读取明细页条件条（保留级联已写的地区条件） */
  function readDetailScope() {
    var box = document.querySelector('[data-qcmdtscope]');
    if (!box) return;
    var sc = {};
    if (P.scope) {
      ['city', 'county', 'street', 'community'].forEach(function (k) {
        if (P.scope[k]) sc[k] = P.scope[k];
      });
    }
    var sels = box.querySelectorAll('[data-qcmdt-scope]');
    for (var k = 0; k < sels.length; k++) {
      var key = sels[k].getAttribute('data-qcmdt-scope');
      var val = String(sels[k].value || '').trim();
      /* 质控结果（判定页签已改为下拉）单独写回 P.verdict */
      if (key === 'verdict') { P.verdict = (val && val !== 'ALL') ? val : 'ALL'; continue; }
      if (key === 'qc') { P.qc = (val && val !== 'ALL') ? val : 'ALL'; continue; }
      if (key === 'timeout') { P.timeout = (val && val !== 'ALL') ? val : 'ALL'; continue; }
      /* 关键字/指标清空后必须真的清掉，否则条件残留 */
      if (val) sc[key] = val; else delete sc[key];
    }
    if (sc.org) {
      var o = S.org(sc.org);
      if (!o || (sc.city && o.city !== sc.city) || (sc.county && o.county !== sc.county)) delete sc.org;
    }
    P.scope = Object.keys(sc).length ? sc : null;
    P.page = 1;
  }

  /* ==================== 病例质控详情（隐藏页） ====================
   * 2026-12-08 按 16 条功能点重排（原五张卡 → 现在四块）：
   *   ① 结果条      —— 功能点⑤：质控结果 + 问题原因 + 超时预警（功能点④）
   *   ② 左 MDT 申请 —— 功能点①：患者ID / 申请科室 / 医生 / 时间 /
   *                    临床问题摘要 / 紧急程度；并标注科室白名单核查（功能点③）
   *   ③ 右 MDT 结论 —— 功能点⑨：参与科室 / 专家名单 / 讨论结论 / 推荐方案 /
   *                    报告ID / 生成时间；以及讨论要点、随访计划、指南依据（⑩⑪）
   *   ④ 要素核查与整改建议 —— 功能点②⑩⑪：逐项列出缺失/不合规要素与整改建议
   */
  function caseSuggest(defect) {
    var m = {
      P1: '补齐 MDT 讨论记录及主持人小结；确未开展的，须在病程记录中说明临床理由并纳入整改。',
      P2: '结论须落到具体治疗方式（手术/化疗/放疗/靶向/免疫/内分泌等），不能只写「建议进一步检查」这类空泛表述。',
      P3: '实际治疗与结论不一致时，须在病程记录中写明变更原因并留存再次讨论记录。',
      QUESTION: '补齐临床问题摘要（写清需要多学科决策的具体问题），补录后重新提交质控。',
      URGENCY: '补填紧急程度（普通 / 紧急），紧急病例应在申请时同步通知 MDT 联络员。',
      DEPT: '由白名单内的授权科室重新发起，或经质控委员会审批后将该科室加入白名单再复核。',
      POINTS: '补充讨论要点（影像/病理依据、可切除性判断、方案取舍理由）。',
      FOLLOWUP: '补充随访计划：随访时点、复查项目与随访责任人。',
      GUIDELINE: '补充指南名称、版本与条款依据，说明本方案为何适用于该癌种与分期。',
      TIMEOUT: '由责任人协调完成会诊并说明延迟原因；持续超时纳入科室质控考核。'
    };
    return m[defect.code] || '补齐该项后重新提交质控。';
  }
  /* ==================== 科室白名单配置（隐藏页 qc-mdt-whitelist）====================
   * 功能点③的唯一配置入口：按「医院 × 科室」维护允许发起 MDT 的科室。
   * 只做三件事：看（每家医院当前授权科室 + 实际申请量）、改（勾选/新增科室）、存（落本地配置）。
   * 未配置的医院沿用默认口径，页面明确标出「默认」，避免看不出哪家没配过。 */
  var W = { page: 1, kw: '', orgId: '' };
  var WL_PER = 10;

  /* 筛选只保留一个搜索框，且只匹配医院名（2026-12-09 按需求收窄：
     去掉设区市、配置状态两个下拉，也不再用机构编码/科室参与匹配）。 */
  function wlRowsFiltered() {
    var rows = M.whitelistRows();
    var kw = String(W.kw || '').trim().toLowerCase();
    if (kw) rows = rows.filter(function (r) { return String(r.name || '').toLowerCase().indexOf(kw) >= 0; });
    return rows;
  }

  function wlScopeBar() {
    return '<div class="qc-filter qc-scope" data-qcmdtwl="1">' +
      '<div class="fg"><label>医院名称</label><input type="text" data-qcmdt-wl="kw" value="' + S.esc(W.kw) + '" placeholder="输入医院名称搜索"></div>' +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:wl:reset">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:wl:apply">查询</button>' +
      '</div></div>';
  }

  function wlTable() {
    var all = wlRowsFiltered();
    var pg = U.slice(all, W.page, WL_PER);
    var rows = pg.rows.map(function (r) {
      var depts = r.depts.length
        ? r.depts.map(function (d) { return '<span class="mdt-wl-tag">' + S.esc(d) + '</span>'; }).join('')
        : '<span style="color:#b42335;font-weight:600">未授权任何科室</span>';
      return {
        /* 全表都标红等于没标：只在未授权申请达到 5 条以上时高亮该行 */
        cls: r.unauthorized >= 5 ? 'abn-row' : '',
        cells: [
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(r.name) + '</span>' +
               '<span class="l2">' + S.esc(r.cityName + (r.county ? ' · ' + r.county : '')) + ' · ' + S.esc(r.code) + '</span></div>', cls: 'txt' },
          { h: depts, cls: 'txt mdt-wl-depts' },
          { h: S.fmt(r.appCount), cls: 'num' },
          { h: r.unauthorized ? '<span style="color:#b42335;font-weight:600">' + S.fmt(r.unauthorized) + '</span>' : '0', cls: 'num' },
          { h: U.link('配置科室', 'mdt:wl:edit:' + r.orgId), cls: 'num act' }
        ]
      };
    });
    return U.table(['医院', '允许发起 MDT 的科室', '#申请数', '#未授权', '操作'],
      rows, {
        compact: true, empty: '没有符合条件的医院',
        widths: ['32%', '44%', '9%', '8%', '7%'],
        align: { 2: 'center' }
      }) + (all.length > WL_PER ? U.pager(all.length, W.page, WL_PER, 'mdtwl') : '');
  }

  function renderWhitelistPage() {
    var st = M.whitelistStats();

    /* 顶部指标卡已按需求删除：统计信息在页头副标题与表格列里已有，不再重复铺一排卡片。
       只保留真有异常时的告警（存储读取失败 / 某院授权科室为空）。 */
    var warn = (st.uncovered.length || st.error)
      ? U.note((st.uncovered.length ? '<b>以下医院当前没有任何授权科室，其 MDT 申请会全部判为未授权：</b>' + S.esc(st.uncovered.join('、')) : '') +
        (st.error ? (st.uncovered.length ? '<br>' : '') + S.esc(st.error) : ''), true)
      : '';

    return '<div class="qc-page mdt-qc-page">' +
      U.head('MDT 科室白名单配置',
        '按医院维护允许发起 MDT 的科室 · 共 ' + S.fmt(st.orgs) + ' 家医院 · 未授权申请 ' + S.fmt(st.unauthorized) + ' 条',
        '', false,
        '<button class="btn btn-primary btn-sm" data-qc="mdt:wl:new">+ 新增白名单</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="mdt:wl:back">← 返回 MDT 质控</button>') +
      warn + wlScopeBar() + U.card('医院白名单', wlTable()) +
      '</div>';
  }

  /* 新增白名单条目：选医院 + 选科室，追加到该院现有授权里（不覆盖）。
     整院覆盖式维护仍走表格行里的「配置科室」。 */
  function openNewWhitelistModal() {
    var rows = M.whitelistRows();
    var cands = M.whitelistCandidates();
    var orgOpts = rows.map(function (r) {
      return '<option value="' + S.esc(r.orgId) + '"' + (W.orgId === r.orgId ? ' selected' : '') + '>' +
        S.esc(r.name) + '（' + S.esc(r.cityName) + ' · 现有 ' + r.depts.length + ' 个科室' +
        (r.configured ? '' : '，默认口径') + '）</option>';
    }).join('');
    var body = '<div class="mdt-qcf">' +
      '<div class="hint" style="grid-column:1/-1">选医院 → 勾选要新增授权的科室（或手工填写）→ 保存。' +
      '只会把勾选的科室<b>追加</b>到该院现有白名单，不会清掉其他科室。' +
      '要整院覆盖式调整，请用列表行里的「配置科室」。</div>' +
      '<label class="wide"><span>医院（必选）</span><select name="org">' +
      '<option value="">请选择医院</option>' + orgOpts + '</select></label>' +
      '<div class="wide"><div style="font-size:12px;font-weight:600;color:#475569;margin:2px 0 6px">要新增授权的科室</div>' +
      '<div class="mdt-wl-grid">' +
      cands.map(function (d) {
        return '<label class="mdt-wl-item"><input type="checkbox" name="wl" value="' + S.esc(d) + '">' +
          '<span>' + S.esc(d) + '</span></label>';
      }).join('') + '</div></div>' +
      '<label class="wide"><span>其他科室（不在上面列表时填这里，多个用逗号或换行分隔）</span>' +
      '<textarea name="extra" style="min-height:56px" placeholder="例如：核医学科, 老年医学科"></textarea></label>' +
      '<div class="err" id="mdt-qc-err" hidden></div></div>';
    U.modal('新增白名单', '<form id="mdt-qc-form" novalidate>' + body + '</form>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:wl:add">保存新增</button>');
  }
  function addWhitelistEntries() {
    var sel = document.querySelector('.mdt-qcf [name="org"]');
    var orgId = sel ? String(sel.value || '').trim() : '';
    if (!orgId) { qcErr('请选择医院'); return; }
    var add = wlChecked();
    var extra = document.querySelector('.mdt-qcf [name="extra"]');
    if (extra && extra.value.trim()) {
      extra.value.split(/[,，、;；\n]+/).forEach(function (x) {
        x = String(x == null ? '' : x).trim();
        if (x && add.indexOf(x) < 0) add.push(x);
      });
    }
    if (!add.length) { qcErr('请至少勾选或填写一个科室'); return; }
    var old = M.deptsOfOrg(orgId);
    var merged = old.slice();
    add.forEach(function (d) { if (merged.indexOf(d) < 0) merged.push(d); });
    var res = M.saveWhitelist(orgId, merged);
    if (!res.ok) { qcErr(res.error || '保存失败'); return; }
    U.closeModal();
    U.toast('已新增 ' + (merged.length - old.length) + ' 个科室，该院现有 ' + merged.length + ' 个授权科室');
    rerender('qc-mdt-whitelist');
  }

  /* 单家医院的科室配置弹窗：勾选候选科室 + 手工新增 + 全选/清空 */
  function openWhitelistModal(orgId) {
    var row = M.whitelistRows().filter(function (r) { return r.orgId === orgId; })[0];
    if (!row) { U.toast('未找到该医院'); return; }
    var cands = M.whitelistCandidates();
    /* 已授权但不在候选表里的科室也要能显示出来（否则一保存就被清掉） */
    row.depts.forEach(function (d) { if (cands.indexOf(d) < 0) cands.push(d); });
    var body = '<div class="mdt-qcf">' +
      '<div class="hint" style="grid-column:1/-1">' + S.esc(row.name) + '（' + S.esc(row.cityName) +
      (row.county ? ' · ' + S.esc(row.county) : '') + '）· 当前' +
      (row.configured ? '已单独配置' : '使用默认口径') + '，共 ' + row.depts.length + ' 个授权科室。</div>' +
      '<div class="wide"><div class="mdt-wl-grid">' +
      cands.map(function (d) {
        var on = row.depts.indexOf(d) >= 0;
        return '<label class="mdt-wl-item"><input type="checkbox" name="wl" value="' + S.esc(d) + '"' + (on ? ' checked' : '') + '>' +
          '<span>' + S.esc(d) + '</span></label>';
      }).join('') + '</div></div>' +
      '<div class="wide" style="display:flex;gap:8px;align-items:flex-end">' +
      '<label style="flex:1"><span>新增科室（不在上面列表时填这里，多个用逗号或换行分隔）</span>' +
      '<textarea name="extra" style="min-height:56px" placeholder="例如：核医学科, 老年医学科"></textarea></label>' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:wl:all:' + S.esc(orgId) + '">全选</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:wl:none:' + S.esc(orgId) + '">清空</button>' +
      '</div>' +
      '<div class="err" id="mdt-qc-err" hidden></div></div>';
    U.modal('科室白名单 · ' + S.esc(row.name), '<form id="mdt-qc-form" novalidate>' + body + '</form>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:wl:defaultOne:' + S.esc(orgId) + '">该院恢复默认</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:wl:save:' + S.esc(orgId) + '">保存</button>');
    W.orgId = orgId;
  }
  function wlChecked() {
    var out = [];
    document.querySelectorAll('.mdt-qcf input[name="wl"]').forEach(function (n) { if (n.checked) out.push(n.value); });
    return out;
  }
  function saveWhitelistModal(orgId) {
    var list = wlChecked();
    var extra = document.querySelector('.mdt-qcf [name="extra"]');
    if (extra && extra.value.trim()) {
      extra.value.split(/[,，、;；\n]+/).forEach(function (x) {
        x = String(x == null ? '' : x).trim();
        if (x && list.indexOf(x) < 0) list.push(x);
      });
    }
    var res = M.saveWhitelist(orgId, list);
    if (!res.ok) { qcErr(res.error || '保存失败'); return; }
    U.closeModal();
    U.toast('已保存：' + res.count + ' 个授权科室');
    rerender('qc-mdt-whitelist');
  }

  /* 病例详情：③ 科室权限以徽标标注白名单内 / 未授权，不在此处放配置入口
     （白名单维护统一走「科室白名单配置」页，2026-12-09 按需求移除本行深链）。 */
  function renderCasePage() {
    var r = M.byKey(P.caseKey);
    if (!r) {
      return '<div class="qc-page">' +
        U.head('MDT 病例质控详情', '病例级证据', '', false,
          '<button class="btn btn-ghost btn-sm" data-qc="mdt:backList">← 返回被质控数据</button>') +
        U.card('未找到病例', '<div class="qc-empty">请从「被质控数据」列表点击患者进入。</div>') + '</div>';
    }

    var bad = r.v !== 'ok';

    /* 处置状态提前取：下面的字段表「质控状态」行要用 */
    var cl = r.closure || {};
    var qcStatus = cl.status || '待质控';
    var statusTone = qcStatus === '通过' ? 'success' : qcStatus === '需整改' ? 'danger' : qcStatus === '待复核' ? 'accent' : 'caution';

    function miss(text) { return '<span style="color:#b42335">' + S.esc(text) + '</span>'; }
    function dim(text) { return '<span style="color:#94a3b8">' + S.esc(text) + '</span>'; }
    function val(v, emptyText) { return v ? S.esc(v) : miss(emptyText || '未填写'); }
    /* 必填项缺失标记：字段值为空时在值后跟一个红色「缺失」徽标，
       与「要素核查与整改建议」里的条目同源（M.requiredMissing）。 */
    function need(label) { return ' <span class="mdt-req-miss">缺失</span>'; }
    function missMark(r, code, label) {
      var hit = (r.requiredMissing || []).some(function (m) { return m.code === code; });
      return hit ? need(label) : '';
    }

    /* 详情页键值小项：仅「资料留痕 ▸ 一致性评估」仍用（mdti 栅格） */
    function item(label, html, span) {
      return '<div class="it' + (span ? ' w' + span : '') + '">' +
        '<div class="lb">' + S.esc(label) + '</div>' +
        '<div class="vv' + (/^[^<]*$/.test(html) ? ' n' : '') + '">' + html + '</div></div>';
    }

    /* 版式对齐「六大绩效质控 ▸ 病例详情」（qc-pf-case）：
       标题 → 一张四列键值字段表（键浅灰、值白底，长文本走通栏）
       → 质控处置卡 → 要素核查卡 → 审计卡。不再用左右并排的密排栅格。 */
    var mi = r.mdtInfo || {};
    /* 字段表渲染：4 项 = 两列键值（短字段）；2 项 = 键 + 值横跨三列（长文本整行）。
       2026-12-10：必填项的键名后加红色星号，与「要素核查」里的必填清单一致。
       字段名与 REQUIRED 里的 label 不完全同名（如 关键依据 = 诊断依据、
       后续安排 = 随访计划），所以用一张显式的对照表，避免靠猜。 */
    var REQ_LABEL = {
      '申请科室': 1, '紧急程度': 1, '关键依据': 1, '会议地点': 1, '会诊内容': 1, '临床问题摘要': 1,
      '讨论要点': 1, '会诊结论': 1, '推荐方案': 1, '指南依据': 1, '后续安排': 1
    };
    function th(label) {
      return '<th>' + label + (REQ_LABEL[label] ? '<i class="mdt-req-star" title="必填项">*</i>' : '') + '</th>';
    }
    function fieldTable(rows) {
      var html = rows.map(function (x) {
        if (!x || x.length < 4) {
          return '<tr>' + th(x[0]) + '<td colspan="3">' + x[1] + '</td></tr>';
        }
        return '<tr>' + th(x[0]) + '<td>' + x[1] + '</td>' + th(x[2]) + '<td>' + x[3] + '</td></tr>';
      }).join('');
      return '<table class="qc-res-tbl"><colgroup><col class="c-k"><col class="c-v"><col class="c-k"><col class="c-v"></colgroup>' +
        '<tbody>' + html + '</tbody></table>' +
        '<div class="mdt-req-note"><i class="mdt-req-star">*</i> 为必填项，缺失时会在对应字段标注「缺失」并计入「要素核查与整改建议」。</div>';
    }
    /* 字段表按 MDT 业务的两个自然阶段分组（2026-12-08 定稿），只放业务字段，
       不加质控字段（质控结果 / 状态 / 缺陷留给下方「质控处置」与「要素核查」卡）。
       2026-12-09 按需求调整版式：短字段两两一行，**可能较长的文本字段一律单独占整行**
       （关键依据 / 临床问题摘要 / 参会科室 / 参会专家 / 讨论要点 / 会诊结论 /
        推荐方案 / 指南依据 / 方案适用性 / 后续安排），避免被挤成半栏窄条。
       2 项的数组由 fieldTable 自动 colspan=3 铺满整行。 */
    var applyRows = [
      ['申请编号', val(r.mdtNo), '患者姓名', S.esc(r.name)],
      ['患者 ID', S.esc(r.patientId || r.id), '申请科室',
        val(r.applyDept || mi.startDept) + '　' +
          (r.applyDeptAuthorized ? U.badge('白名单内', 'success') : U.badge('未授权', 'danger')) +
          missMark(r, 'DEPT')],
      ['申请医生', val(r.doctor), '申请时间', r.applyDate ? S.esc(r.applyDate) : miss('未申请')],
      ['癌种', S.esc(r.cancerName), '分期', r.stage ? S.esc(r.stage) : miss('未填写')],
      ['紧急程度', (r.urgency ? U.badge(r.urgency, r.urgency === '紧急' ? 'danger' : 'neutral') : miss('未填写')) + missMark(r, 'URGENCY')],
      /* —— 以下为长文本字段，各占一整行 —— */
      ['关键依据', (mi.diagBasis ? S.esc(mi.diagBasis) : miss('未填写')) + missMark(r, 'BASIS')],
      ['会议地点', (mi.place ? S.esc(mi.place) : miss('未填写')) + missMark(r, 'PLACE')],
      ['会诊内容', (mi.content ? S.esc(mi.content) : miss('未填写')) + missMark(r, 'CONTENT')],
      ['临床问题摘要', (r.applyReason ? S.esc(r.applyReason) : miss('未填写')) + missMark(r, 'QUESTION')]
    ];
    var conclRows = [
      ['实际会诊时间', r.sessionDate ? S.esc(r.sessionDate) : miss('未完成'),
        '报告编号', r.mdtNo ? S.esc(r.mdtNo) : miss('未生成')],
      ['报告生成时间', r.sessionDate ? S.esc(r.sessionDate) : miss('未生成'),
        '签名 / 确认人', cl.confirmation
          ? S.esc(cl.confirmation.actor)
          : (r.host ? miss('未确认') + '　<span style="font-size:12px;color:#64748b">主持人：' + S.esc(String(r.host).split('（')[0]) + '</span>' : miss('未确认'))],
      /* —— 以下为长文本字段，各占一整行 —— */
      ['参会科室', mi.attendDepts && mi.attendDepts.length ? S.esc(mi.attendDepts.join('、')) : miss('未填写')],
      ['参会专家', mi.attendDoctors && mi.attendDoctors.length ? S.esc(mi.attendDoctors.join('；')) : miss('未填写')],
      ['讨论要点', (r.discussionPoints ? S.esc(r.discussionPoints) : miss('未填写')) + missMark(r, 'POINTS')],
      ['会诊结论', (mi.result ? S.esc(mi.result) : (r.summary ? S.esc(r.summary) : miss('未填写'))) + missMark(r, 'RESULT')],
      ['推荐方案', (r.conclusion ? S.esc(r.conclusion) : miss('未填写')) + missMark(r, 'RECOMMEND')],
      ['指南依据', (r.guideline && r.guideline.name
          ? S.esc(r.guideline.name) + (r.guideline.ver ? '（' + S.esc(r.guideline.ver) + '）' : '') +
            (r.guideline.ref ? '<br>条款：' + S.esc(r.guideline.ref) : '')
          : miss('未填写指南名称/版本/条款')) + missMark(r, 'GUIDELINE')],
      ['方案适用性', r.guideline && r.guideline.applicable
          ? '指南依据齐备，临床合理性由责任专家确认'
          : (r.guideline && r.guideline.name ? '指南依据齐备，待责任专家确认' : miss('待补充'))],
      ['后续安排', (r.followUpPlan
          ? S.esc(r.followUpPlan) + (r.followUpAt ? '<br>随访时间：' + S.esc(r.followUpAt) : '') +
            (r.followUpOwner ? '<br>随访责任人：' + S.esc(r.followUpOwner) : '')
          : miss('未填写')) + missMark(r, 'FOLLOWUP')]
    ];
    var detailCard = U.card('申请时信息', fieldTable(applyRows),
      '申请编号 ' + S.esc(r.mdtNo || '—') + ' · ' + S.esc(r.patientId || r.id)) +
      U.card('会诊后信息', fieldTable(conclRows),
        r.hasRecord ? '会诊 ' + S.esc(r.sessionDate || '—') : '尚无会诊记录');

    /* ④ 会诊时限与超时预警（功能点④）：把「超过 48 小时仍未完成会诊」的预警
       放到病例详情里，和这条记录的具体耗时、状态放在一起看。
       两种情况分开说：未完成 = 需干预；已完成 = 超时完成，纳入考核。 */
    var limitH = r.timeoutHours || 48;
    var limitHtml;
    if (!r.hasRecord) {
      limitHtml = U.note('该病例尚无 MDT 申请记录，不涉及会诊时限。');
    } else if (r.overduePending) {
      limitHtml =
        '<div class="mdt-to bad">' +
        '<div class="mdt-to-h">超时未完成 · 需干预</div>' +
        '<div class="mdt-to-b">该申请自 ' + S.esc(r.applyDate || '—') + ' 起已 <b>' +
        S.fmt(Math.round(r.pendingHours)) + ' 小时</b> 未完成会诊，超过规定的 ' + limitH + ' 小时时限（超出 ' +
        S.fmt(Math.round(r.pendingHours - limitH)) + ' 小时）。</div>' +
        '<div class="mdt-to-s">干预建议：由 ' + S.esc(r.applyDept || '申请科室') + ' 与 MDT 联络员协调会诊排期并说明延迟原因；' +
        '持续超时纳入科室质控考核，并在审核意见中留痕。</div>' +
        '</div>';
    } else if (r.overdueDone) {
      limitHtml =
        '<div class="mdt-to warn">' +
        '<div class="mdt-to-h">超时完成 · 纳入考核</div>' +
        '<div class="mdt-to-b">该申请于 ' + S.esc(r.applyDate || '—') + ' 提交，' + S.esc(r.sessionDate || '—') +
        ' 完成会诊，耗时 <b>' + S.fmt(Math.round(r.elapsedHours)) + ' 小时</b>，超过规定的 ' + limitH + ' 小时时限（超出 ' +
        S.fmt(Math.round(r.elapsedHours - limitH)) + ' 小时）。</div>' +
        '<div class="mdt-to-s">会诊已完成，不属在途预警；需在审核意见中说明延迟原因，并计入科室时限达标统计。</div>' +
        '</div>';
    } else {
      limitHtml =
        '<div class="mdt-to ok">' +
        '<div class="mdt-to-h">时限内完成</div>' +
        '<div class="mdt-to-b">' + S.esc(r.applyDate || '—') + ' 提交，' + S.esc(r.sessionDate || '—') +
        ' 完成会诊，耗时 <b>' + S.fmt(Math.round(r.elapsedHours || 0)) + ' 小时</b>，未超过 ' + limitH + ' 小时时限。</div>' +
        '</div>';
    }
    var limitCard = U.card('会诊时限与超时预警', limitHtml,
      r.hasRecord ? (r.consultStatus || '—') + ' · 时限 ' + limitH + ' 小时' : '');


    /* 修改记录（⑬） */
    var revRows = (cl.revisions || []).map(function (x) {
      return ['v' + x.version, S.esc(x.at), S.esc(x.actor), S.esc(x.field), S.esc(x.before || '（空）') + ' → ' + S.esc(x.after || '（空）'), S.esc(x.reason)];
    });
    var revCard = U.card('修改记录',
      revRows.length
        ? U.table(['版本', '时间', '操作人', '字段', '变更', '原因'], revRows,
            { compact: true, widths: ['7%', '16%', '14%', '12%', '26%', '25%'] })
        : U.note('本病例会诊结论无版本修订记录。'),
      revRows.length ? revRows.length + ' 次' : '无修订');

    /* 一致性评估（⑫）：同患者多次会诊比对 */
    var sec = cl.second;
    var consCard = U.card('同患者多次会诊一致性',
      sec
        ? U.kv([
            ['前一次会诊', S.esc(r.mdtNo) + '　' + S.esc(r.sessionDate)],
            ['后一次会诊', S.esc(sec.mdtNo) + '　' + S.esc(sec.date)],
            ['前次推荐方案', S.esc(r.conclusion || '（空）')],
            ['后次推荐方案', S.esc(sec.conclusion || '（空）')],
            ['一致性判定', sec.changed
              ? U.badge('存在差异', 'caution') + '　<span style="font-size:12px;color:#475569">需专家说明调整依据</span>'
              : U.badge('前后一致', 'success')]
          ], 2) +
          U.note(sec.changed
            ? '两次会诊推荐方案不同：须核对是否为病情进展/疗效评估后的合理调整，非矛盾建议由责任专家确认。'
            : '两次会诊推荐方案一致，未见反复修改或矛盾建议。', sec.changed)
        : U.note('同患者暂无第二条 MDT 会诊记录，无需一致性比对。'),
      sec ? (sec.changed ? '有差异' : '一致') : '单次会诊');

    /* ④ 要素核查与整改建议：先列必填项清单（哪些必填、缺了哪几项），
       再列申请要素缺失（②③）+ 结论要素缺失（⑩⑪）+ 时限超时（④）
       + 三项质控判定异常（⑤），统一成一张清单。 */
    var reqList = M.REQUIRED || { application: [], conclusion: [] };
    var missCodes = {};
    (r.requiredMissing || []).forEach(function (m) { missCodes[m.code] = 1; });
    function reqGroup(title, items) {
      return '<div class="mdt-req-h">' + S.esc(title) + '（必填 ' + items.length + ' 项，缺失 ' +
        items.filter(function (it) { return missCodes[it.code]; }).length + ' 项）</div>' +
        '<div class="mdt-req-list">' + items.map(function (it) {
          var bad = !!missCodes[it.code];
          return '<span class="mdt-req-item' + (bad ? ' miss' : '') + '">' + S.esc(it.label) +
            (bad ? '<b>缺失</b>' : '') + '</span>';
        }).join('') + '</div>';
    }
    var reqBlock = '<div class="mdt-req">' +
      reqGroup('申请时必填项', reqList.application || []) +
      reqGroup('会诊后必填项', reqList.conclusion || []) +
      '</div>';

    var issueRows = [];
    if (r.lowQuality) {
      issueRows.push({
        metric: '结论质量', badge: U.badge('低质量结论', 'danger'),
        problem: S.esc(r.lowQualityReason || '结论过于笼统或缺少指南依据'),
        suggest: '补充具体治疗方案、指南名称/版本/条款与随访安排；由责任专家确认后提交复核。'
      });
    }
    (r.defects || []).forEach(function (d) {
      issueRows.push({ metric: '申请/结论要素', badge: U.badge(d.field, 'caution'), problem: d.msg, suggest: caseSuggest(d) });
    });
    M.POINTS.forEach(function (pt) {
      var res = r.judge[pt.key], applies = true;
      if (pt.id === 'P1' && !r.enteredRuleHit) applies = false;
      if (pt.id === 'P2' && r.judge.entered.v !== 'ok') applies = false;
      if (pt.id === 'P3' && (r.judge.entered.v !== 'ok' || r.judge.conclusion.v !== 'ok' || !r.treated)) applies = false;
      if (!applies || res.v === 'ok') return;
      issueRows.push({
        metric: S.esc(pt.metric),
        badge: U.verdictBadge(res.v),
        problem: S.esc(res.reason || '—'),
        suggest: caseSuggest({ code: pt.id })
      });
    });
    /* 质控意见（2026-12-10 合并进「要素核查与整改建议」）：
       原来单独一张「质控处置」卡，只装当前状态 + 已提交意见，信息量太少又占一整块，
       按需求去掉那张卡，把「质控意见」放到要素核查卡里、必填项清单之后。 */
    var opinionBlock = '<div class="mdt-op-h2">质控意见</div>' +
      (cl.opinion
        ? '<div class="mdt-op">' +
          '<div class="mdt-op-h">' + S.esc(cl.opinion.actor) + '　' + S.esc(cl.opinion.at) + '</div>' +
          '<div class="mdt-op-b">' + S.esc(cl.opinion.note) + '</div></div>'
        : U.note('尚未提交质控意见，可点右上角「提交审核意见」填写。'));

    var issueCard = U.card('要素核查与整改建议',
      reqBlock + opinionBlock +
      (issueRows.length
        ? issueRows.map(function (x) {
            return '<div class="mdt-issue">' +
              '<div class="h">' + x.metric + x.badge + '</div>' +
              '<div class="p">问题：' + x.problem + '</div>' +
              '<div class="s">整改建议：' + x.suggest + '</div>' +
              '</div>';
          }).join('')
        : U.note('申请要素、结论要素与质控判定均未发现问题，无需整改。')),
      issueRows.length ? issueRows.length + ' 项' : '无问题');

    /* 版式（2026-12-08 二次重排）：避免「一栏很长、另一栏大片空白」的错位。
       ① 结果条
       ② MDT 信息（整行，4 列栅格）
       ③ 质控依据与结论（整行，4 列栅格）
       ④ 要素核查与整改建议 —— 有问题才建卡；无问题不占位（否则右栏空白）
       ⑤ 质控留痕与审计追溯（整行：留痕表 + 修改记录 + 一致性）
       有问题的病例把 ③④ 左右并排（问题条多时两侧高度接近），无问题则 ③ 整行。 */
    var consBlock = sec
      ? '<div style="height:1px;background:#eef2f7;margin:12px 0"></div>' +
        '<div class="mdti" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
        item('前一次会诊', S.esc(r.mdtNo) + '　' + S.esc(r.sessionDate)) +
        item('后一次会诊', S.esc(sec.mdtNo) + '　' + S.esc(sec.date)) +
        item('前次推荐方案', S.esc(r.conclusion || '（空）')) +
        item('后次推荐方案', S.esc(sec.conclusion || '（空）')) +
        '</div>' +
        '<div style="margin-top:8px">' + (sec.changed
          ? U.badge('存在差异', 'caution') + '　<span style="font-size:12px;color:#475569">需专家说明调整依据：两次方案不同可能为病情进展后的合理调整，也可能是矛盾建议。</span>'
          : U.badge('前后一致', 'success') + '　<span style="font-size:12px;color:#475569">两次会诊推荐方案一致，未见反复修改。</span>') + '</div>'
      : U.note('同患者暂无第二条 MDT 会诊记录，无需一致性比对。');
    if (sec) {
      consBlock += '<div class="mdt-qc-acts"><button class="btn btn-ghost btn-sm" data-qc="mdt:export:consistency:' +
        S.esc(r.key) + '">导出一致性评估（CSV）</button></div>';
    }

    var revBlock = revRows.length
      ? U.table(['版本', '时间', '操作人', '字段', '变更', '原因'], revRows,
          { compact: true, widths: ['7%', '16%', '14%', '12%', '26%', '25%'] })
      : U.note('本病例会诊结论无版本修订记录。');

    var auditCard = U.card('资料留痕与审计追溯',
      '<div style="font-size:12.5px;font-weight:700;color:#334155;margin-bottom:8px">会诊结论修改记录' +
      (revRows.length ? '（' + revRows.length + ' 次）' : '') + '</div>' + revBlock +
      '<div style="height:1px;background:#eef2f7;margin:14px 0"></div>' +
      '<div style="font-size:12.5px;font-weight:700;color:#334155;margin-bottom:8px">同患者多次会诊一致性</div>' + consBlock,
      '');

    /* 版式（2026-12-10）：页头（返回 / 提交意见）→ 字段表 → 会诊时限 → 要素核查（含质控意见）→ 审计。
       原「质控处置」卡已去掉，质控意见并入要素核查卡。 */
    return '<div class="qc-page">' +
      U.head('MDT 病例质控详情',
        'MDT 申请 ' + S.esc(r.mdtNo || '—') + ' · ' + S.esc(r.name) +
        '（' + S.esc(S.maskIdNo(r.idNo)) + '，' + S.esc(r.sex) + ' ' + r.age + ' 岁）· ' +
        S.esc(r.orgName) + ' · ' + S.esc(r.cancerName) + ' ' + S.esc(r.stage) +
        (r.lowQuality ? ' · 低质量结论' : ''),
        '', false,
        '<button class="btn btn-ghost btn-sm" data-qc="mdt:backList">← 返回被质控数据</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="mdt:qc:opinion:' + S.esc(r.key) + '">提交审核意见</button>') +
      detailCard +
      limitCard +
      issueCard +
      auditCard +
      '</div>';
  }

  /* ==================== 主渲染 ==================== */
  /* 2026-12-08 功能点融合（不再拼接另一套工作台）：
       原页签②③的 8 个功能点全部落在**同一批病例**上——
         ① 指标统计   口径、分子分母、下钻与被质控数据
         ② 质控待办   按质控状态分组的处置队列（超时预警 / 需整改 / 待复核），点进去就在详情页处置
         ③ 质控报表   通过率、超时率、问题类型分布 + 导出，同一批病例同口径
       质控动作（审核意见 / 指派责任人 / 提交整改 / 复核）做在**病例详情页**内，
       写回数据层留痕，待办与报表立刻反映 —— 不存在第二套数据。 */
  var SECS = [
    { key: 'stats', no: '①', label: '指标统计', hint: 'MDT 讨论率口径、分子分母与下钻' }
  ];
  var lastPage = '';   /* 上次渲染的 pageId：同页重绘才还原滚动位置 */
  var savedTop = 0;    /* 页面滚动位置（同页重绘后还原，避免跳回页头） */

  function scrollBox() { return document.getElementById('mainContent') || document.querySelector('.main-content') || null; }
  function secEl(key) { return document.getElementById('mdt-sec-' + key); }
  function qcScope() { return { orgIds: effOrgIds(), cancerIds: cancerFilter() }; }
  function statusBadge(st) {
    return U.badge(st, st === '通过' ? 'success' : st === '需整改' ? 'danger' : st === '待复核' ? 'accent' : 'caution');
  }

  /* 锚点条：只剩「指标统计」一段后不再需要（锚点用于在同页多段间定位）。
     2026-12-10 质控报表改成弹窗入口，这里直接不渲染，避免出现一个无意义的单按钮条。 */
  function secNav() { return ''; }
  function secBlock(key, inner) {
    var s = SECS.filter(function (x) { return x.key === key; })[0];
    return '<section class="qc-mdt-sec" id="mdt-sec-' + key + '" data-sec="' + key + '">' +
      '<div class="qc-mdt-sec-h"><span class="no">' + s.no + '</span><span class="t">' + s.label + '</span>' +
      '<span class="s">' + s.hint + '</span></div>' + inner + '</section>';
  }
  function pageActions() {
    return '<button class="btn btn-ghost btn-sm" data-qc="mdt:toWhitelist">科室白名单配置</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="mdt:toRules">查看判定规则</button>';
  }
  function pageSub() {
    var st = M.reviewStats(qcScope());
    return ['MDT 讨论率', P.year + ' 年度', scopeName(),
      '病例 ' + S.fmt(st.total) + ' 条', '需整改 ' + S.fmt(st.status['需整改']) + ' 条',
      '超时预警 ' + S.fmt(st.overdue) + ' 条'].join(' · ');
  }
  function markNav(key) {
    var nodes = document.querySelectorAll('.qc-mdt-nav button[data-qc]');
    for (var i = 0; i < nodes.length; i++) {
      var on = nodes[i].getAttribute('data-qc') === 'mdt:sec:' + key;
      nodes[i].className = on ? 'on' : '';
      nodes[i].setAttribute('aria-current', on ? 'true' : 'false');
    }
  }
  function scrollToSec(key) {
    var el = secEl(key);
    if (!el || !el.scrollIntoView) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  /* 滚动联动高亮：哪一段的顶边已越过视口上沿，就点亮对应锚点 */
  function spy() {
    var box = scrollBox(), base = box && box.getBoundingClientRect ? box.getBoundingClientRect().top : 0, best = 'stats';
    SECS.forEach(function (s) {
      var el = secEl(s.key);
      if (el && el.getBoundingClientRect && el.getBoundingClientRect().top - base <= 140) best = s.key;
    });
    P.tab = best;
    markNav(best);
  }
  function bindScrollSpy() {
    var box = scrollBox();
    if (!box || box.__mdtSpy) return;
    box.__mdtSpy = 1;
    var raf = 0;
    box.addEventListener('scroll', function () {
      savedTop = box.scrollTop;
      if (raf) return;
      raf = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(function () { raf = 0; spy(); });
    }, { passive: true });
  }

  /* ---------------- ② 质控报表：一份只读文字报告 + 一个导出按钮 ----------------
   * 2026-12-09 按需求简化：不再用 KPI 卡片/表格堆交互区块，改成 Word 那样的
   * 分节文字报告（标题 + 段落 + 编号条目），页面只读，右上角一个导出按钮。
   * 数字口径仍全部来自数据层（reviewStats / applicationStats / conclusionStats）。 */
  function reportSec() {
    var st = M.reviewStats(qcScope());
    var ap = M.applicationStats(qcScope());
    var cq = M.conclusionStats(qcScope());
    function pct(x) { return x && x.value != null ? x.value + '%' : '—'; }
    function frac(x) { return x ? x.num + ' / ' + x.den : '0 / 0'; }
    function num(n) { return S.fmt(n); }
    function lines(list) {
      return list.map(function (x) { return '<div class="mdt-rp-li">' + x + '</div>'; }).join('');
    }
    function typeLines(list, den, empty) {
      if (!list.length) return '<div class="mdt-rp-li mdt-rp-dim">' + S.esc(empty) + '</div>';
      return list.map(function (t) {
        return '<div class="mdt-rp-li">' + S.esc(t.field) + '　' + num(t.count) + ' 例（' +
          (den ? Math.round(t.count / den * 1000) / 10 : 0) + '%）</div>';
      }).join('');
    }
    var scope = scopeName() + ' · ' + (P.year || '2026') + ' 年度';
    var now = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });

    var report =
      '<div class="mdt-rp">' +
      '<div class="mdt-rp-title">MDT 多学科诊疗质控报告</div>' +
      '<div class="mdt-rp-meta">统计范围：' + S.esc(scope) + '　生成时间：' + S.esc(now) + '</div>' +

      '<div class="mdt-rp-h">一、总体情况</div>' +
      '<div class="mdt-rp-p">本报告期内共纳入 MDT 质控病例 ' + num(st.total) + ' 例，其中复核通过 ' +
      num(st.status['通过']) + ' 例（通过率 ' + pct(st.passRate) + '），需整改 ' + num(st.status['需整改']) +
      ' 例，待复核 ' + num(st.status['待复核']) + ' 例，待质控 ' + num(st.status['待质控']) + ' 例。</div>' +
      '<div class="mdt-rp-p">已提交人工审核意见 ' + num(st.withOpinion) + ' 例；会诊超时（申请至会诊完成超过 48 小时）' +
      num(st.overdue) + ' 例，超时率 ' + pct(st.timeoutRate) + '（' + frac(st.timeoutRate) + '）。</div>' +

      '<div class="mdt-rp-h">二、MDT 申请质控</div>' +
      '<div class="mdt-rp-p">共核查 MDT 申请 ' + num(ap.total) + ' 例。必填要素（临床问题摘要、紧急程度）完整 ' +
      frac(ap.completeRate) + '，完整性合格率 ' + pct(ap.completeRate) + '；申请科室在 MDT 白名单内 ' +
      frac(ap.authorizedRate) + '，科室授权率 ' + pct(ap.authorizedRate) + '；会诊超时 ' + frac(ap.timeoutRate) +
      '，超时率 ' + pct(ap.timeoutRate) + '。</div>' +
      '<div class="mdt-rp-sub">申请侧问题类型分布</div>' +
      typeLines(ap.problemTypes, ap.total, '本范围内申请侧未发现要素缺失。') +

      '<div class="mdt-rp-h">三、MDT 结论质控</div>' +
      '<div class="mdt-rp-p">共核查会诊结论 ' + num(cq.total) + ' 例。指南名称、版本与条款依据齐备 ' +
      frac(cq.guidelineRate) + '，齐备率 ' + pct(cq.guidelineRate) + '；指南依据齐备且结论落到具体治疗方式 ' +
      frac(cq.complianceRate) + '，方案合规率 ' + pct(cq.complianceRate) + '；已由责任专家确认方案与指南适用性 ' +
      frac(cq.confirmRate) + '，确认率 ' + pct(cq.confirmRate) + '。</div>' +
      '<div class="mdt-rp-p">专家参与 ' + num(cq.expertParticipation.total) + ' 人次，涉及 ' +
      num(cq.expertParticipation.unique) + ' 位专家，人均 ' +
      (cq.expertParticipation.perCase == null ? '—' : cq.expertParticipation.perCase) + ' 人次/例。' +
      '有版本修订记录的结论 ' + frac(cq.modificationRate) + '（修改频率 ' + pct(cq.modificationRate) + '，共 ' +
      num(cq.modificationCount) + ' 次修订）；同患者两次会诊方案存在差异 ' + num(cq.consistencyDiff) + ' 例。</div>' +
      '<div class="mdt-rp-p">结论过于空泛或缺少指南依据、被标记为低质量结论 ' + num(cq.lowQuality) + ' 例，已纳入需整改并指派责任人限期补正。</div>' +
      '<div class="mdt-rp-sub">结论侧问题类型分布</div>' +
      typeLines(cq.problemTypes, cq.total, '本范围内结论侧未发现要素缺失。') +

      '<div class="mdt-rp-h">四、口径与数据边界</div>' +
      lines([
        '通过率 = 复核通过 / 全部病例；超时率 = 申请至会诊完成超过 48 小时 / 已申请病例。',
        '完整性合格率只统计必填项（临床问题摘要、紧急程度）；科室授权率按白名单逐院判定。',
        '方案合规率表示“指南依据齐备 + 结论落到具体治疗方式”，专家确认率单独统计；系统不自动判定临床方案合理性。',
        '修改频率 = 有修订记录的结论 / 全部结论；专家参与度只计参与人次，没有应参与人数，不作参与率。',
        '数据来源为质控病例池（当前为演示数据，接 HIS/临床系统时只替换 qc-mdt-data.js 的取数层）。'
      ]) +
      '</div>';

    return report + '<div class="mdt-rp-foot">' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:export:report">导出报告（Word）</button></div>';
  }

  /* 质控报告弹窗：由「下钻指示条」上的「质控报告」按钮打开（2026-12-10 按需求）。
     内容与原来页内那一整段完全相同，只是不再占页面版面。 */
  function openReportModal() {
    U.modal('MDT 多学科诊疗质控报告', '<div class="mdt-rp-wrap">' + reportSec() + '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  function render(pageId) {
    if (pageId && PAGEMAP[pageId]) P.ind = PAGEMAP[pageId];
    if (!P.ind) P.ind = 'MDT-01';
    /* 报告期绑定：年度筛选真正进入数据层（分子分母、病例日期随年度变化） */
    if (M.setPeriod) M.setPeriod(P.year || '2026');
    U.closeModal();

    if (pageId === 'qc-mdt-detail') { lastPage = pageId; return renderDetailPage(); }
    if (pageId === 'qc-mdt-case') { lastPage = pageId; return renderCasePage(); }
    if (pageId === 'qc-mdt-whitelist') { lastPage = pageId; return renderWhitelistPage(); }

    /* 2026-12-08 按需求删除顶部整排 KPI 卡片：指标值在下方表格与下钻中查看。 */
    var ax = autoAxis();
    var table = ax.col === 'none' ? singleTable(ax) : matrixTable(ax);
    var samePage = pageId === 'qc-mdt' && lastPage === 'qc-mdt';
    if (!samePage) { P.tab = 'stats'; }

    var html = '<div class="qc-page mdt-qc-page">' +
      U.head('MDT 多学科诊疗质控', pageSub(), '', false, pageActions()) +
      secNav() +
      secBlock('stats', scopeBar() + drillBar() + table) +
      U.note('数据边界：申请记录与结论记录由数据层按报告期加载（当前为演示病例池，接 HIS/临床系统时只替换 qc-mdt-data.js 的取数层）；' +
        '质控处置（审核意见 / 结论修正 / 专家确认 / 指派 / 整改 / 复核）在病例详情页内完成并留痕；' +
        '系统校验要素齐备、科室权限、时限与指南依据，方案临床合理性由责任专家确认，不做自动临床判定。') +
      '</div>';

    /* 同页重绘（筛选 / 处置 / 导出）后把滚动位置还回去：qcRender 每次都把
       mainContent 滚到顶部，单页三段没有页签锚点后会直接跳回页头。 */
    var top = samePage ? savedTop : 0;
    savedTop = top;
    lastPage = pageId;
    setTimeout(function () {
      var box = scrollBox();
      if (!box) return;
      try { box.scrollTop = top; } catch (e) {}
      bindScrollSpy();
      spy();
    }, 0);
    return html;
  }

  /* 指标切换条已删除（2026-12-08）：本模块只统计「MDT 讨论率」一个指标，
     不再需要切换。P.ind 固定为 MDT-01，保留该字段是为了旧深链与详情页取数。 */

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .qc-tbl .abn-row td{background:#fdf3f4}',
    '#pageContainer .qc-tbl .sum-row td{background:#f8fafc;font-weight:600;border-top:2px solid #e2e8f0}',
    '#pageContainer .qc-tbl td.num .qc-link{padding:2px 0}',

    /* ---- 病例详情：三栏密排（2026-12-08 重排）----
       问题：原来两栏里左卡 595px、右卡 449px，底部错位一大块空白；
       长文本全堆左栏，右栏只有几行。改为
       ① 顶部「MDT 信息」占满整行、内部按 4 列栅格铺开（长文本跨 2 列）；
       ② 中部左右两栏等高：左「质控结论」、右「留痕与审计」；
       ③ 底部「修改记录 / 一致性」并排。 */
    '#pageContainer .mdti{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 20px}',
    /* 自适应栅格：整行时自动 4 列、半宽时自动 2 列，避免右侧大片空白 */
    '#pageContainer .mdti.auto{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}',
    '#pageContainer .mdti.auto .it.w2{grid-column:span 2}',
    '@media(max-width:1100px){#pageContainer .mdti.auto .it.w2{grid-column:auto}}',
    '#pageContainer .mdti .it{min-width:0}',
    '#pageContainer .mdti .it.w2{grid-column:span 2}',
    '#pageContainer .mdti .it.w4{grid-column:1/-1}',
    '#pageContainer .mdti .lb{font-size:11.5px;color:#8a94a6;line-height:1.5;margin-bottom:2px}',
    '#pageContainer .mdti .vv{font-size:13px;color:#1f2937;font-weight:600;line-height:1.6;word-break:break-word}',
    '#pageContainer .mdti .vv.n{font-weight:400}',
    '#pageContainer .mdti .sep{grid-column:1/-1;height:1px;background:#eef2f7;margin:2px 0}',
    /* 病例详情字段表：与「六大绩效质控 ▸ 病例详情」（qc-performance.js .qc-res-tbl）
       同一套观感 —— 键列浅灰窄列、值列白底宽列。这里重复一份，保证本页单独可读。 */
    '#pageContainer .qc-res-tbl{width:100%;border-collapse:collapse;table-layout:fixed}',
    '#pageContainer .qc-res-tbl th{width:96px;padding:9px 12px;background:#f8fafc;border:1px solid #e8edf3;' +
      'font-size:12.5px;font-weight:600;color:#5b6673;text-align:left;vertical-align:middle;white-space:nowrap}',
    '#pageContainer .qc-res-tbl td{padding:9px 12px;border:1px solid #e8edf3;font-size:13px;color:#1f2d3d;' +
      'line-height:1.5;word-break:break-all;vertical-align:middle}',
    '#pageContainer .qc-res-tbl col.c-k{width:104px}',
    '#pageContainer .qc-res-tbl col.c-v{width:auto}',
    '@media(max-width:900px){#pageContainer .qc-res-tbl th{width:86px;padding:8px 10px;font-size:12px}' +
      '#pageContainer .qc-res-tbl td{padding:8px 10px;font-size:12.5px}}',
    '@media(max-width:1100px){#pageContainer .mdti{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:700px){#pageContainer .mdti{grid-template-columns:1fr}#pageContainer .mdti .it.w2{grid-column:auto}}',
    /* 问题条目：与「六大绩效 ▸ 病例详情」的佐证条目同一观感——白底 + 左侧色条 */
    '#pageContainer .mdt-issue{border:1px solid #e8edf3;border-left:3px solid #b42335;border-radius:0 6px 6px 0;background:#fff;padding:10px 12px}',
    '#pageContainer .mdt-issue+.mdt-issue{margin-top:8px}',
    '#pageContainer .mdt-issue .h{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:#1f2937}',
    '#pageContainer .mdt-issue .p{font-size:12.5px;color:#b42335;line-height:1.65;margin-top:3px}',
    '#pageContainer .mdt-issue .s{font-size:12.5px;color:#475569;line-height:1.65;margin-top:2px}',
    /* 留痕表：紧凑、说明列可换行 */
    '#pageContainer .mdt-trace td{font-size:12.5px;line-height:1.6}',

    /* ---- 单页三段（2026-12-08 三页签合并）：锚点条 + 分段标题 ----
       锚点条吸顶，滚动时高亮当前段；分段之间用一条细线分隔，标题带①②③编号。 */
    '#pageContainer .qc-mdt-nav{position:sticky;top:0;z-index:6;display:flex;align-items:center;gap:4px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:4px 6px;margin-bottom:14px;box-shadow:0 1px 2px rgba(15,23,42,.05)}',
    /* 吸顶条上沿补一块底色：main-content 有 20px 内边距，滚动时表格会从这条缝里露出来 */
    '#pageContainer .qc-mdt-nav::before{content:"";position:absolute;left:-1px;right:-1px;top:-22px;height:22px;background:var(--bg,#f5f7fa)}',
    '#pageContainer .qc-mdt-nav button{border:0;background:transparent;font:inherit;font-size:13px;color:#475569;padding:7px 12px;border-radius:6px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}',
    '#pageContainer .qc-mdt-nav button .no{font-size:11px;color:#94a3b8}',
    '#pageContainer .qc-mdt-nav button:hover{background:#f4f7fb}',
    '#pageContainer .qc-mdt-nav button.on{background:#eef4fb;color:#1d4ed8;font-weight:600}',
    '#pageContainer .qc-mdt-nav button.on .no{color:#1d4ed8}',
    '#pageContainer .qc-mdt-nav-hint{margin-left:auto;font-size:11.5px;color:#94a3b8;padding-right:6px}',
    '@media(max-width:820px){#pageContainer .qc-mdt-nav{flex-wrap:wrap}#pageContainer .qc-mdt-nav-hint{display:none}}',
    '#pageContainer .qc-mdt-sec{scroll-margin-top:74px;padding-top:2px}',
    '#pageContainer .qc-mdt-sec+.qc-mdt-sec{margin-top:24px;padding-top:20px;border-top:1px solid #e8edf4}',
    '#pageContainer .qc-mdt-sec-h{display:flex;align-items:baseline;gap:9px;margin:0 0 10px;flex-wrap:wrap}',
    '#pageContainer .qc-mdt-sec-h .no{font-size:11.5px;font-weight:700;color:#1d4ed8;background:#eef4fb;border-radius:5px;padding:1px 7px}',
    '#pageContainer .qc-mdt-sec-h .t{font-size:15px;font-weight:700;color:#1f2937}',
    '#pageContainer .qc-mdt-sec-h .s{font-size:11.5px;color:#94a3b8}',

    /* ---- 质控处置（详情页内办理）---- */
    '#pageContainer .mdt-qc-acts{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;align-items:center}',
    /* 已提交的审核意见：一条带左侧色条的说明块，不再是整张留痕表 */
    '#pageContainer .mdt-op{border:1px solid #e8edf3;border-left:3px solid #2f6feb;border-radius:0 6px 6px 0;background:#fbfdff;padding:10px 14px}',
    '#pageContainer .mdt-op-h2{font-size:12.5px;font-weight:700;color:#334155;margin:14px 0 8px;padding-top:12px;border-top:1px solid #eef2f7}',
    '#pageContainer .mdt-op-h{font-size:12px;color:#64748b;margin-bottom:5px}',
    '#pageContainer .mdt-op-b{font-size:13.5px;color:#1f2937;line-height:1.85;white-space:pre-wrap}',
    /* 必填项缺失徽标：字段值后面跟一个红色小标 */
    '#pageContainer .mdt-req-miss{display:inline-block;margin-left:6px;padding:0 6px;border-radius:3px;background:#fdecef;color:#b42335;font-size:11px;font-weight:600;line-height:17px;vertical-align:middle}',
    /* 必填项清单：申请时 / 会诊后两组，缺失项标红 */
    '#pageContainer .mdt-req{margin:2px 0 12px}',
    '#pageContainer .mdt-req-h{font-size:12.5px;font-weight:700;color:#334155;margin:8px 0 6px}',
    '#pageContainer .mdt-req-list{display:flex;flex-wrap:wrap;gap:6px}',
    '#pageContainer .mdt-req-item{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border:1px solid #dbe4ef;border-radius:12px;background:#f6f9fd;font-size:12px;color:#334155;line-height:18px}',
    '#pageContainer .mdt-req-item.miss{border-color:#f1cbd2;background:#fdf3f4;color:#b42335}',
    '#pageContainer .mdt-req-item b{font-size:11px;font-weight:700;color:#b42335}',
    /* 必填项星号（字段表键名后）与表下注释 */
    '#pageContainer .mdt-req-star{font-style:normal;color:#b42335;font-weight:700;margin-left:2px;font-size:13px;line-height:1}',
    '#pageContainer .mdt-req-note{padding:7px 12px 0;font-size:12px;color:#8a94a6;line-height:1.7}',
    /* 会诊时限与超时预警块：三种状态各一套配色 */
    '#pageContainer .mdt-to{border:1px solid #e8edf3;border-left:3px solid #94a3b8;border-radius:0 6px 6px 0;background:#fff;padding:11px 14px}',
    '#pageContainer .mdt-to-h{font-size:13px;font-weight:700;color:#1f2937;margin-bottom:5px}',
    '#pageContainer .mdt-to-b{font-size:13px;color:#334155;line-height:1.85}',
    '#pageContainer .mdt-to-s{font-size:12.5px;color:#64748b;line-height:1.75;margin-top:5px}',
    '#pageContainer .mdt-to.bad{border-left-color:#b42335;background:#fdf3f4}',
    '#pageContainer .mdt-to.bad .mdt-to-h{color:#b42335}',
    '#pageContainer .mdt-to.warn{border-left-color:#d97706;background:#fffbeb}',
    '#pageContainer .mdt-to.warn .mdt-to-h{color:#b45309}',
    '#pageContainer .mdt-to.ok{border-left-color:#15803d;background:#f6fdf8}',
    '#pageContainer .mdt-to.ok .mdt-to-h{color:#15803d}',

    /* ---- ③ 质控报表：一份只读文字报告（Word 观感，无交互） ---- */
    '#pageContainer .mdt-rp{max-width:900px;padding:6px 2px 2px}',
    '#pageContainer .mdt-rp-title{font-size:19px;font-weight:700;color:#1f2937;text-align:center;letter-spacing:.5px;margin:6px 0 6px}',
    '#pageContainer .mdt-rp-meta{font-size:12px;color:#8a94a6;text-align:center;padding-bottom:14px;border-bottom:1px solid #e8edf4;margin-bottom:16px}',
    '#pageContainer .mdt-rp-h{font-size:14.5px;font-weight:700;color:#1f2937;margin:18px 0 8px;padding-left:9px;border-left:3px solid #2f6feb;line-height:1.4}',
    '#pageContainer .mdt-rp-p{font-size:13.5px;color:#334155;line-height:2;text-indent:2em;margin:0 0 4px;text-align:justify}',
    '#pageContainer .mdt-rp-sub{font-size:13px;font-weight:600;color:#475569;margin:10px 0 4px}',
    '#pageContainer .mdt-rp-li{font-size:13px;color:#334155;line-height:1.95;padding-left:2em;position:relative}',
    '#pageContainer .mdt-rp-li::before{content:"·";position:absolute;left:1em;color:#94a3b8}',
    '#pageContainer .mdt-rp-li.mdt-rp-dim{color:#94a3b8}',
    '#pageContainer .mdt-rp-foot{display:flex;justify-content:flex-end;padding:16px 0 4px;border-top:1px solid #eef2f7;margin-top:18px}',
    /* 报告弹窗容器：报告排版规则挂在 #pageContainer 下，弹窗在 body 上，
       这里把同一套样式在 .mdt-rp-wrap 作用域内重述一遍（否则弹窗里全是裸文字）。 */
    '.qc-modal .mdt-rp-wrap .mdt-rp{padding:0 4px}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-title{font-size:17px;font-weight:700;color:#1f2937;text-align:center;margin:2px 0 6px}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-meta{font-size:12px;color:#8a94a6;text-align:center;padding-bottom:12px;border-bottom:1px solid #e8edf4;margin-bottom:14px}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-h{font-size:14px;font-weight:700;color:#1f2937;margin:16px 0 8px;padding-left:9px;border-left:3px solid #2f6feb;line-height:1.4}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-p{font-size:13px;color:#334155;line-height:1.95;text-indent:2em;margin:0 0 4px;text-align:justify}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-sub{font-size:12.5px;font-weight:600;color:#475569;margin:10px 0 4px}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-li{font-size:12.5px;color:#334155;line-height:1.9;padding-left:2em;position:relative}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-li::before{content:"·";position:absolute;left:1em;color:#94a3b8}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-li.mdt-rp-dim{color:#94a3b8}',
    '.qc-modal .mdt-rp-wrap .mdt-rp-foot{display:flex;justify-content:flex-end;padding:14px 0 2px;border-top:1px solid #eef2f7;margin-top:16px}',
    /* ②段分组切换：状态名 + 计数，替代原来的页签 */
    '#pageContainer .mdt-qgrp{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}',
    '#pageContainer .mdt-qgrp button{border:1px solid #e2e8f0;background:#fff;font:inherit;font-size:12.5px;color:#475569;padding:6px 12px;border-radius:16px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}',
    '#pageContainer .mdt-qgrp button b{font-weight:700;color:#1f2937;font-variant-numeric:tabular-nums}',
    '#pageContainer .mdt-qgrp button:hover{background:#f4f7fb}',
    '#pageContainer .mdt-qgrp button.on{background:#eef4fb;border-color:#bfd4f2;color:#1d4ed8;font-weight:600}',
    '#pageContainer .mdt-qgrp button.on b{color:#1d4ed8}',
    /* 处置弹窗表单 */
    '.qc-modal .mdt-qcf{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}',
    '.qc-modal .mdt-qcf .wide{grid-column:1/-1}',
    '.qc-modal .mdt-qcf label{display:flex;flex-direction:column;gap:5px;margin-bottom:12px;min-width:0}',
    '.qc-modal .mdt-qcf label>span{font-size:12px;font-weight:600;color:#475569}',
    '.qc-modal .mdt-qcf input,.qc-modal .mdt-qcf textarea,.qc-modal .mdt-qcf select{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #d1d8e0;border-radius:5px;font-size:13px;font-family:inherit;color:#1f2937;background:#fff}',
    '.qc-modal .mdt-qcf textarea{min-height:84px;resize:vertical;line-height:1.6}',
    '.qc-modal .mdt-qcf .hint{grid-column:1/-1;font-size:12px;color:#64748b;line-height:1.7;margin-bottom:10px}',
    '.qc-modal .mdt-qcf .err{grid-column:1/-1;color:#9f263b;border:1px solid #f1cbd2;background:#fff5f6;border-radius:5px;padding:8px 10px;line-height:1.7;margin:6px 0 10px}',

    /* ---- 科室白名单：表格里的科室标签 + 配置弹窗的勾选栅格 ---- */
    /* 科室列必须换行：.qc-tbl.fixed 默认 nowrap + 省略号，9 个科室会被截成「…」 */
    '#pageContainer table.qc-tbl.fixed td.mdt-wl-depts{white-space:normal;overflow:visible;text-overflow:clip;padding-top:9px;padding-bottom:9px}',
    '#pageContainer table.qc-tbl.fixed tr:has(td.mdt-wl-depts){height:auto}',
    '#pageContainer .mdt-wl-tag{display:inline-block;margin:0 4px 4px 0;padding:1px 8px;border:1px solid #dbe4ef;border-radius:11px;background:#f6f9fd;font-size:12px;color:#334155;line-height:18px}',
    '.qc-modal .mdt-wl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:6px 10px;max-height:260px;overflow:auto;padding:4px 2px;border:1px solid #eef2f7;border-radius:6px;background:#fbfdff}',
    /* 单行「勾选框 + 科室名」：必须用 .qc-modal .mdt-qcf label.mdt-wl-item（0,3,1），
       否则被 .qc-modal .mdt-qcf label 的 column 布局压掉，勾选框和科室名分两行。 */
    '.qc-modal .mdt-qcf label.mdt-wl-item{display:flex;flex-direction:row;align-items:center;gap:6px;font-size:12.5px;color:#334155;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:400;white-space:nowrap;margin:0;min-width:0}',
    '.qc-modal .mdt-qcf label.mdt-wl-item:hover{background:#eef4fb}',
    '.qc-modal .mdt-qcf label.mdt-wl-item input{width:auto;flex:none;margin:0}',
    '.qc-modal .mdt-qcf label.mdt-wl-item>span{white-space:nowrap;overflow:visible;font-weight:400;color:#334155;font-size:12.5px}'
  ].join('\n');
  var styleEl = document.createElement('style');
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ==================== 交互 ==================== */
  /* ---- 质控处置弹窗（详情页内办理，写回数据层留痕）---- */
  function qcForm(fields, hint) {
    return '<div class="mdt-qcf">' + (hint ? '<div class="hint">' + hint + '</div>' : '') + fields +
      '<div class="err" id="mdt-qc-err" hidden></div></div>';
  }
  function qcText(name, label, val, type, wide, placeholder) {
    var input = type === 'textarea'
      ? '<textarea name="' + name + '" placeholder="' + S.esc(placeholder || '') + '">' + S.esc(val || '') + '</textarea>'
      : '<input type="' + (type || 'text') + '" name="' + name + '" value="' + S.esc(val || '') + '" placeholder="' + S.esc(placeholder || '') + '">';
    return '<label class="' + (wide ? 'wide' : '') + '"><span>' + S.esc(label) + '</span>' + input + '</label>';
  }
  function qcSelect(name, label, options, val) {
    if (!options || !options.length) return qcText(name, label, val);
    return '<label><span>' + S.esc(label) + '</span><select name="' + name + '">' +
      options.map(function (o) {
        return '<option value="' + S.esc(o) + '"' + (o === val ? ' selected' : '') + '>' + S.esc(o) + '</option>';
      }).join('') + '</select></label>';
  }
  function qcErr(msg) {
    var n = document.getElementById('mdt-qc-err');
    if (n) { n.hidden = false; n.textContent = msg; } else U.toast(msg);
  }
  function qcVal(name) {
    var n = document.querySelector('.mdt-qcf [name="' + name + '"]');
    return n ? String(n.value || '').trim() : '';
  }
  function qcChecked(name) {
    var n = document.querySelector('.mdt-qcf [name="' + name + '"]');
    return !!(n && n.checked);
  }
  function defaultDeadline() {
    var d = new Date(); d.setDate(d.getDate() + 3);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var QC_ACTOR = '质控员';
  function openQcModal(type, key) {
    var r = M.byKey(key);
    if (!r) { U.toast('未找到该病例'); return; }
    var cl = r.closure || {};
    var title, body, submit;
    if (type === 'opinion') {
      title = '提交质控审核意见';
      submit = '提交意见';
      /* 是否已有低质量标记（自动判定或人工标记过） */
      var lqMarked = !!(cl.lowQualityMark || r.lowQuality);
      body = qcForm(
        qcText('note', '审核意见（必填）', '', 'textarea', true, '例如：问题描述不清，建议补充影像资料') +
        '<label class="wide"><span style="display:flex;align-items:center;gap:6px;font-weight:400">' +
        '<input type="checkbox" name="needsRectification" style="width:auto" checked> 标记为「需整改」并指派责任人限期处理</span></label>' +
        /* 低质量标记：结论过于笼统或缺依据时勾选，勾选后计入「低质量结论」统计 */
        '<label class="wide"><span style="display:flex;align-items:center;gap:6px;font-weight:400">' +
        '<input type="checkbox" name="lowQuality" style="width:auto"' + (lqMarked ? ' checked' : '') + '> 标记为「低质量结论」（结论过于笼统或缺少依据）</span></label>' +
        qcText('owner', '责任人（必填）', cl.owner || r.doctor || '') +
        qcText('deadline', '整改期限', cl.deadline || defaultDeadline(), 'date'),
        '当前状态：' + S.esc(cl.status || '待质控') + '。提交后写入本病例的质控留痕，待办与报表同步更新。' +
        (r.lowQuality ? '<br>该病例已被系统判定为低质量结论：' + S.esc(r.lowQualityReason || '') : ''));
    } else if (type === 'assign') {
      title = '指派责任人 / 整改期限';
      submit = '保存指派';
      body = qcForm(
        qcText('owner', '责任人（必填）', cl.owner || r.doctor || '') +
        qcText('deadline', '整改期限', cl.deadline || defaultDeadline(), 'date'),
        '仅「需整改 / 待复核」的记录可改；已复核通过的需先退回整改。');
    } else if (type === 'rectify') {
      title = '提交整改复核';
      submit = '提交复核';
      body = qcForm(
        qcText('actor', '提交人（责任人）', cl.owner || r.doctor || '') +
        qcText('evidence', '整改说明与可核对证据（必填）', '', 'textarea', true, '例如：已补充影像资料，PACS 报告号 8891'),
        '提交后状态转为「待复核」，由质控员复核通过或退回。');
    } else if (type === 'expert') {
      var experts = ((r.mdtInfo && r.mdtInfo.attendDoctors) || []).map(function (x) {
        return String(x).split('（')[0].trim();
      }).filter(function (x, i, xs) { return x && xs.indexOf(x) === i; });
      var host = String(r.host || '').split('（')[0].trim();
      if (host && experts.indexOf(host) < 0) experts.unshift(host);
      title = '责任专家确认';
      submit = '确认方案';
      body = qcForm(
        qcSelect('expert', '确认人（本次会诊专家）', experts, cl.confirmation ? cl.confirmation.actor : (experts[0] || '')) +
        '<div class="wide">' +
        qcText('note', '方案、指南适用性与临床合理性判断（必填）', '', 'textarea', true,
          '例如：IIIB 期肺癌，指南推荐同步放化疗后免疫维持，本方案适用') +
        qcText('consistencyNote', '一致性判断（同患者两次会诊有差异时必填）', '', 'textarea', true,
          '例如：第二次调整因影像提示进展，属合理调整，非矛盾建议') +
        '</div>',
        '确认记录写入质控留痕，是「方案合规率」的计数依据；系统不代替专家做临床判断。');
    } else if (type === 'correct') {
      title = '提交结论质控修正意见';
      submit = '提交修正意见';
      body = qcForm(
        qcText('note', '结论修正意见（必填）', '', 'textarea', true,
          '例如：推荐方案缺少放疗依据，请补充并提交责任专家确认') +
        '<label class="wide"><span style="display:flex;align-items:center;gap:6px;font-weight:400">' +
        '<input type="checkbox" name="needsRectification" style="width:auto" checked> 标记为「需整改」并指派责任人限期处理</span></label>' +
        qcText('owner', '责任人（需整改时必填）', cl.owner || r.doctor || '') +
        qcText('deadline', '整改期限', cl.deadline || defaultDeadline(), 'date'),
        '修正意见提交后进入质控留痕；需整改的记录由责任人补正，再提交责任专家确认。');
    } else {
      var pass = type === 'pass';
      title = pass ? '复核通过' : '退回整改';
      submit = pass ? '确认通过' : '确认退回';
      body = qcForm(
        qcText('actor', '复核人（质控员）', QC_ACTOR) +
        qcText('note', pass ? '复核通过依据（必填）' : '退回原因与整改要求（必填）', '', 'textarea', true,
          pass ? '例如：资料已补齐，缺陷消除，予以通过' : '例如：整改证据不足，请补充影像报告编号'),
        '当前状态：' + S.esc(cl.status || '待质控') + '。' + (pass ? '通过后该病例计入复核通过率。' : '退回后回到「需整改」，责任人须重新提交。') +
        (pass && r.hasRecord && r.conclusion && !cl.confirmation
          ? '<br><b style="color:#9f263b">当前结论尚未经责任专家确认</b>；建议先完成确认，否则「方案合规率」不计入该病例。' : ''));
    }
    var mask = U.modal(title, '<form id="mdt-qc-form" novalidate>' + body + '</form>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="mdt:qc:save:' + type + ':' + S.esc(key) + '">' + submit + '</button>');
    var first = mask.querySelector('textarea,input:not([type=checkbox])');
    if (first) first.focus();
  }
  function saveQc(type, key) {
    var res;
    if (type === 'opinion' || type === 'correct') {
      res = M.submitOpinion(key, {
        actor: QC_ACTOR, note: qcVal('note'),
        target: type === 'correct' ? 'conclusion' : 'application',
        needsRectification: qcChecked('needsRectification'),
        lowQuality: qcChecked('lowQuality'),
        owner: qcVal('owner'), deadline: qcVal('deadline')
      });
    } else if (type === 'assign') {
      res = M.assignOwner(key, { actor: QC_ACTOR, owner: qcVal('owner'), deadline: qcVal('deadline') });
    } else if (type === 'rectify') {
      res = M.submitRectification(key, { actor: qcVal('actor'), evidence: qcVal('evidence') });
    } else if (type === 'expert') {
      res = M.confirmExpert(key, {
        actor: qcVal('expert'), expert: qcVal('expert'),
        note: qcVal('note'), consistencyNote: qcVal('consistencyNote')
      });
    } else {
      res = M.reviewCase(key, { actor: qcVal('actor') || QC_ACTOR, decision: type === 'pass' ? '通过' : '退回', note: qcVal('note') });
    }
    if (!res || !res.ok) { qcErr((res && res.error) || '操作未成功'); return; }
    U.closeModal();
    U.toast(type === 'opinion' ? '审核意见已提交，状态：' + res.status
      : type === 'correct' ? '结论修正意见已提交，状态：' + res.status
      : type === 'assign' ? '已指派 ' + res.owner + '，期限 ' + res.deadline
      : type === 'rectify' ? '整改已提交，等待复核'
      : type === 'expert' ? '已由 ' + res.confirmation.actor + ' 确认方案'
      : '复核' + (type === 'pass' ? '通过' : '退回') + '，状态：' + res.status);
    rerender('qc-mdt-case');
  }
  /* 导出：CSV（带 BOM，Excel 直接打开不乱码；前导 =+-@ 加撇防公式注入）。
     kind：detail 全部明细 / report 质控报告（Word）/ application 申请报表 /
           conclusion 结论分析 / consistency:<key> 单病例一致性评估。 */
  function downloadBlob(content, mime, filename) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  /* 质控报告导出为 Word：生成带 Office 命名空间的 HTML，Word 可直接打开并编辑。
     只写报告正文（标题/分节/段落/条目），不带页面上的任何交互控件。 */
  function exportReportDoc() {
    /* 报告正文可能在弹窗里（2026-12-10 报表改弹窗），也可能在页内；
       弹窗打开时优先取弹窗里那份，否则回退页内。 */
    var sec = document.querySelector('.qc-modal .mdt-rp') || document.querySelector('#mdt-sec-report .mdt-rp');
    if (!sec) { U.toast('报告尚未渲染，请稍后重试'); return; }
    var body = sec.innerHTML;
    /* 页面里的 .mdt-rp-li 伪元素圆点带不进 Word，转成真列表符号 */
    body = body.replace(/<div class="mdt-rp-li([^"]*)">/g, '<p class="li$1">\u3000\u3000· ')
               .replace(/<\/div>(?=\s*<div class="mdt-rp-li|$)/g, '</p>');
    var title = 'MDT 多学科诊疗质控报告';
    var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta charset="utf-8"><title>' + S.esc(title) + '</title>' +
      '<style>' +
      '@page{size:A4;margin:2.2cm 2cm}' +
      'body{font-family:"宋体",SimSun,serif;font-size:11pt;line-height:1.9;color:#000}' +
      '.mdt-rp-title{font-family:"黑体",SimHei,sans-serif;font-size:17pt;font-weight:bold;text-align:center;margin:0 0 6pt}' +
      '.mdt-rp-meta{font-size:9pt;color:#555;text-align:center;margin-bottom:14pt;padding-bottom:6pt;border-bottom:1pt solid #999}' +
      '.mdt-rp-h{font-family:"黑体",SimHei,sans-serif;font-size:13pt;font-weight:bold;margin:16pt 0 6pt}' +
      '.mdt-rp-p{font-size:11pt;line-height:1.9;text-indent:2em;margin:0 0 6pt;text-align:justify}' +
      '.mdt-rp-sub{font-size:11pt;font-weight:bold;margin:10pt 0 4pt}' +
      '.mdt-rp-li,.li{font-size:11pt;line-height:1.85;margin:0 0 3pt 0}' +
      '.mdt-rp-dim{color:#888}' +
      '</style></head><body>' + body + '</body></html>';
    var d = new Date();
    var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
    downloadBlob('\uFEFF' + html, 'application/msword;charset=utf-8',
      'MDT质控报告_' + (P.year || '2026') + '_' + scopeName() + '_' + stamp + '.doc');
    U.toast('已导出质控报告（Word），可直接打开编辑。');
  }
  function downloadCsv(rows, filename) {
    function cell(v) {
      var s = v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
      if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    }
    var csv = '\uFEFF' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function exportCsv(kind) {
    if (kind === 'report') { exportReportDoc(); return; }
    if (kind === 'application' || kind === 'conclusion') {
      var rep = kind === 'application' ? M.exportApplicationReport(qcScope()) : M.exportConclusionReport(qcScope());
      downloadCsv(rep.rows, rep.filename.replace(/\.csv$/, '_' + scopeName() + '.csv'));
      U.toast('已导出' + (kind === 'application' ? '申请质控结果' : '结论质控分析') + '：' + rep.count + ' 条记录。');
      return;
    }
    if (kind.indexOf('consistency:') === 0) {
      var key = kind.slice('consistency:'.length);
      var con = M.consistencyReport(key);
      if (!con) { U.toast('未找到该病例'); return; }
      downloadCsv(con.rows, con.filename);
      U.toast('已导出该病例的结论一致性评估。');
      return;
    }
    /* 被质控数据页导出：统计块（通过率 / 问题类型分布 / 超时率）+ 明细，
       口径取该页当前条件（地区 / 机构 / 癌种 / 指标 / 质控结果 / 质控状态 / 关键字）。 */
    if (kind === 'detail') {
      var rep = detailReport();
      downloadCsv(rep.rows, rep.filename);
      U.toast('已导出 ' + rep.count + ' 条 MDT 申请质控结果（含通过率、问题类型分布、超时率）。');
      return;
    }
    var rows = M.reviewExport(qcScope());
    downloadCsv(rows, 'MDT质控结果_' + (P.year || '2026') + '_' + scopeName() + '.csv');
    U.toast('已导出 ' + (rows.length - 1) + ' 条病例明细，口径与页面统计一致。');
  }

  /* 被质控数据页的导出数据：先统计块，再明细行。
     统计口径与列表同源（M.mixCases 的同一批行），不另算一套。 */
  function detailReport() {
    var sc = dScope();
    var opt = {
      orgIds: dOrgIds(), cancerIds: dCancerIds(), verdict: P.verdict, qc: P.qc, timeout: P.timeout,
      keyword: sc.keyword || '', ind: sc.ind || ''
    };
    /* 取全量（不分页），用于统计与明细 */
    var all = M.mixCases(Object.assign({}, opt, { limit: 1000000, offset: 0 }));
    var rows = all.rows;

    /* ---- 统计块 ---- */
    var total = rows.length;
    var pass = 0, rectify = 0, fail = 0;
    var applied = 0, overdue = 0;
    var types = {};
    rows.forEach(function (e) {
      if (e.qc === '通过') pass++;
      else if (e.qc === '需整改') rectify++;
      else fail++;
      var r = e.r;
      if (r.hasRecord) {
        applied++;
        if (r.overdue) overdue++;
      }
      (r.applyDefects || []).forEach(function (d) { types[d.field] = (types[d.field] || 0) + 1; });
    });
    function pct(a, b) { return b ? Math.round(a / b * 1000) / 10 + '%' : '—'; }
    /* 筛选条件写成中文，别把内部代码（rectify / ALL）漏进报表 */
    var QC_CN = { ALL: '全部', pass: '通过', rectify: '需整改', fail: '不通过' };
    var VD_CN = { ALL: '全部', ok: '符合', bad: '不符合', miss: '数据缺失', abn: '数据异常' };
    var out = [
      ['MDT 申请质控结果报表'],
      ['导出时间', new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })],
      ['筛选条件', '地区=' + (dLabel() || '全省') + '；机构=' + (sc.org ? (S.org(sc.org) || {}).name || sc.org : '全部') +
        '；癌种=' + (sc.cancer ? (S.cancer(sc.cancer) || {}).name || sc.cancer : '全部') +
        '；指标=' + (sc.ind ? (M.indOf(sc.ind) || {}).name || sc.ind : '全部') +
        '；质控结果=' + (VD_CN[P.verdict] || P.verdict || '全部') +
        '；质控状态=' + (QC_CN[P.qc] || P.qc || '全部') +
        '；关键字=' + (sc.keyword || '（无）')],
      ['记录数', total],
      [],
      ['一、质控通过率'],
      ['复核通过', pass, pct(pass, total)],
      ['需整改', rectify, pct(rectify, total)],
      ['不通过（待质控/待复核）', fail, pct(fail, total)],
      ['通过率（通过 / 全部）', pct(pass, total)],
      [],
      ['二、会诊超时率（申请至会诊完成超 48 小时）'],
      ['已申请记录', applied],
      ['超时记录', overdue],
      ['超时率', pct(overdue, applied)],
      [],
      ['三、问题类型分布（按申请侧缺失要素归类）'],
      ['问题类型', '病例数', '占全部记录']
    ];
    var typeList = Object.keys(types).map(function (k) { return { field: k, count: types[k] }; })
      .sort(function (a, b) { return b.count - a.count; });
    if (typeList.length) {
      typeList.forEach(function (t) { out.push([t.field, t.count, pct(t.count, total)]); });
    } else {
      out.push(['当前范围内未发现要素缺失', 0, '—']);
    }
    out.push([]);
    out.push(['四、明细']);

    /* ---- 明细块：与页面列表同列 ---- */
    out.push(['居民', '身份证（脱敏）', '指标编码', '癌种', '医院', '机构编码',
      '科室', '科室编码', '医生', '医生编码', '分子', '业务日期', '判定结果', '判定原因',
      '质控状态', 'MDT申请编号', '申请科室', '申请时间', '临床问题摘要', '紧急程度',
      '科室白名单', '会诊状态', '会诊完成时间', '会诊耗时(小时)', '是否超时', '超时类型', '申请侧缺陷',
      '责任人', '整改期限', '审核意见', '审核人', '审核时间']);
    rows.forEach(function (e) {
      var r = e.r, c = r.closure || {}, op = c.opinion;
      out.push([
        r.name, S.maskIdNo(r.idNo), M.indCodeOf(e.ind), r.cancerName, r.orgName, r.orgCode || '',
        r.dept, r.deptCode, r.doctor, r.doctorCode,
        e.v === 'ok' ? '是' : '否', r.bizDate, M.V_LABEL[e.v] || e.v, e.reason || '',
        e.qc, r.mdtNo || '', r.applyDept || '', r.applyDate || '', r.applyReason || '', r.urgency || '',
        r.applyDeptAuthorized ? '白名单内' : '未授权',
        r.consultStatus || '',
        r.sessionDate || '', r.elapsedHours == null ? '' : Math.round(r.elapsedHours),
        r.overdue ? '是' : '否',
        r.overduePending ? '超时未完成（待干预）' : (r.overdueDone ? '超时完成' : ''),
        (r.applyDefects || []).map(function (d) { return d.field + '：' + d.msg; }).join('；'),
        c.owner || '', c.deadline || '', op ? op.note : '', op ? op.actor : '', op ? op.at : ''
      ]);
    });

    var tag = [];
    if (sc.city) tag.push(S.cityName(sc.city));
    if (sc.county) tag.push(sc.county);
    if (sc.org) tag.push((S.org(sc.org) || {}).short || sc.org);
    if (sc.cancer) tag.push((S.cancer(sc.cancer) || {}).name || sc.cancer);
    return {
      rows: out, count: total,
      filename: 'MDT申请质控结果报表_' + (P.year || '2026') + '_' + (tag.join('_') || '全省') + '.csv'
    };
  }

  /* 筛选条：选完点「查询」生效（与六大绩效一致）。 */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qc');
    /* 详情页折叠区（其余资料）：与通用折叠块同一套动作，先于 mdt:/filter: 分流处理 */
    if (a.indexOf('layer:toggle') === 0) {
      var lh = el.closest('.qc-layer');
      if (!lh) return;
      var col = lh.className.indexOf('collapsed') >= 0;
      lh.className = col ? lh.className.replace(/\s*collapsed/, '') : lh.className + ' collapsed';
      var ar = lh.querySelector('.ar');
      if (ar) ar.textContent = col ? '收起 ▴' : '展开 ▾';
      return;
    }
    if (a.indexOf('mdt:') !== 0 && a.indexOf('filter:') !== 0) return;
    /* filter:* 是质控条线公共动作，六大绩效的筛选条也用同一前缀。
       只有点击落在本模块筛选条（data-qcmdtfilter）里才接管，
       否则六大绩效页一点「查询」就会把页面重绘成 MDT 总览。 */
    if (a.indexOf('filter:') === 0 && !el.closest('[data-qcmdtfilter]')) return;

    /* 分段锚点：① 指标统计 / ② 质控待办 / ③ 质控报表 —— 同页滚动定位，不切视图。
       旧链接 mdt:tab:*（页签时代）同样落在这里，深链继续可用。 */
    if (a.indexOf('mdt:sec:') === 0 || a.indexOf('mdt:tab:') === 0) {
      var key = a.slice(8);
      key = (key === 'report') ? key : 'stats';   /* 'todo' 段已删除，旧深链兜底到指标统计 */
      P.tab = key;
      U.closeModal();
      markNav(key);
      scrollToSec(key);
      return;
    }
    /* 旧「质控待办」深链（mdt:qgrp:* / mdtq:page:*）已随该段删除，静默忽略 */
    if (a.indexOf('mdt:qgrp:') === 0 || a.indexOf('mdtq:page:') === 0) return;
    /* 详情页质控处置：打开弹窗 / 保存 */
    if (a.indexOf('mdt:qc:save:') === 0) {
      var rest = a.slice('mdt:qc:save:'.length).split(':');
      saveQc(rest[0], rest.slice(1).join(':'));
      return;
    }
    if (a.indexOf('mdt:qc:') === 0) {
      var parts = a.slice('mdt:qc:'.length).split(':');
      openQcModal(parts[0], parts.slice(1).join(':'));
      return;
    }
    if (a === 'mdt:export') { exportCsv('detail'); return; }
    if (a.indexOf('mdt:export:') === 0) { exportCsv(a.slice('mdt:export:'.length)); return; }

    /* 科室白名单配置（隐藏页 qc-mdt-whitelist） */
    if (a.indexOf('mdt:wl:') === 0) {
      var wl = a.slice('mdt:wl:'.length);
      if (wl === 'apply') { readWlBar(); W.page = 1; rerender('qc-mdt-whitelist'); return; }
      if (wl === 'reset') { W.kw = ''; W.page = 1; rerender('qc-mdt-whitelist'); return; }
      if (wl === 'back') { window.navigateTo(pageOf()); return; }
      if (wl === 'new') { openNewWhitelistModal(); return; }
      if (wl === 'add') { addWhitelistEntries(); return; }
      if (wl.indexOf('edit:') === 0) { openWhitelistModal(wl.slice(5)); return; }
      if (wl.indexOf('save:') === 0) { saveWhitelistModal(wl.slice(5)); return; }
      if (wl.indexOf('defaultOne:') === 0) {
        var r1 = M.resetWhitelist(wl.slice('defaultOne:'.length));
        if (!r1.ok) { qcErr(r1.error || '恢复失败'); return; }
        U.closeModal();
        U.toast('该医院已恢复默认口径');
        rerender('qc-mdt-whitelist');
        return;
      }
      if (wl.indexOf('all:') === 0 || wl.indexOf('none:') === 0) {
        var on = wl.indexOf('all:') === 0;
        document.querySelectorAll('.mdt-qcf input[name="wl"]').forEach(function (n) { n.checked = on; });
        return;
      }
      return;
    }

    if (a.indexOf('filter:') === 0) {
      if (a.indexOf('reset') > 0) {
        /* reset:mdt2（「回到全省」）只清范围，不碰年度与指标 */
        P.city = ''; P.county = ''; P.org = ''; P.cancer = '';
        P.street = ''; P.community = '';
        if (a.indexOf('reset:mdt') === 0) P.year = '2026';
        P.scope = null;
      } else {
        /* 直接从这个按钮所在的筛选条读值：不依赖全局 querySelector，
           避免页面重绘时序导致取不到条子、查询静默失效。 */
        readScopeBar(el.closest('[data-qcmdtfilter]'));
      }
      P.verdict = 'ALL'; P.qc = 'ALL'; P.timeout = 'ALL'; P.page = 1;
      rerender();
      return;
    }

    var body = a.slice(4);
    if (body === 'back') { window.navigateTo(pageOf()); return; }
    if (body === 'backList') { window.navigateTo('qc-mdt-detail'); return; }
    if (body === 'toRules') { window.navigateTo('qc-rules'); return; }
    if (body === 'toWhitelist') { W.page = 1; window.navigateTo('qc-mdt-whitelist'); return; }
    if (body === 'toMiss') { P.verdict = 'miss'; P.page = 1; window.navigateTo('qc-mdt-detail'); return; }
    if (body === 'detailOpen') { P.scope = null; P.verdict = 'ALL'; P.qc = 'ALL'; P.timeout = 'ALL'; P.page = 1; window.navigateTo('qc-mdt-detail'); return; }
    /* 质控报告弹窗（入口在下钻指示条，与「被质控数据明细」并排） */
    if (body === 'report:open') { openReportModal(); return; }
    /* 指标切换已删除（只剩讨论率）；旧链接 mdt:ind:MDT-0x 仍可安全落入重绘 */
    if (body.indexOf('ind:') === 0) { rerender(); return; }

    /* 返回上一级：癌种 → 机构 → 社区 → 街道 → 区县 → 设区市 */
    if (body === 'upOne') {
      if (P.cancer) P.cancer = '';
      else if (P.org) P.org = '';
      else if (P.community) P.community = '';
      else if (P.street) P.street = '';
      else if (P.county) P.county = '';
      else if (P.city) P.city = '';
      rerender(); return;
    }

    /* 格子点击 / 行尾链接：按该交叉条件打开被质控数据 */
    if (body.indexOf('x:') === 0) {
      P.scope = parseScope(body.slice(2));
      P.verdict = 'ALL'; P.qc = 'ALL'; P.page = 1;
      window.navigateTo('qc-mdt-detail');
      return;
    }
    /* 明细页判定页签 / 分页 */
    if (body.indexOf('verdict:') === 0) {
      P.verdict = body.slice('verdict:'.length); P.page = 1;
      window.qcRender('qc-mdt-detail'); return;
    }
    if (body.indexOf('page:') === 0) {
      P.page = parseInt(body.slice('page:'.length), 10) || 1;
      window.qcRender('qc-mdt-detail'); return;
    }
    /* 病例质控详情 */
    if (body.indexOf('case:') === 0) {
      P.caseKey = body.slice('case:'.length);
      window.navigateTo('qc-mdt-case'); return;
    }
    /* 纳入整改：真实入「整改问题」台账（幂等），不再是 toast */
    if (body.indexOf('fix:') === 0) {
      var res = M.remediate(body.slice('fix:'.length));
      if (res.error) { U.toast('未纳入整改：' + res.error); return; }
      U.toast(res.created
        ? '已创建整改问题 ' + res.code + '（MDT 病例整改共 ' + res.total + ' 条，前往「整改问题」处理）'
        : '该病例已在整改清单（' + res.code + '），未重复创建');
      return;
    }
    /* 明细页条件条 */
    if (body === 'scope:apply') { readDetailScope(); window.qcRender('qc-mdt-detail'); return; }
    if (body === 'scope:reset') { P.scope = null; P.verdict = 'ALL'; P.qc = 'ALL'; P.timeout = 'ALL'; P.page = 1; window.qcRender('qc-mdt-detail'); return; }
  });

  /* 白名单页筛选条读取（现在只有一个医院名称搜索框） */
  function readWlBar() {
    var box = document.querySelector('[data-qcmdtwl]');
    if (!box) return;
    var n = box.querySelector('[data-qcmdt-wl="kw"]');
    W.kw = n ? String(n.value || '').trim() : '';
  }

  /* 顶部筛选条「查询」：读取全部控件（含级联已写的地区状态）。
     box 由调用方传入（点击时从按钮自身 closest 取得）——用 document.querySelector
     有时取不到（页面重绘时序 / 多实例并存），会导致查询静默失效。 */
  function readScopeBar(box) {
    box = box || document.querySelector('[data-qcmdtfilter]');
    if (!box) return;
    var sels = box.querySelectorAll('[data-qcmdt]');
    for (var k = 0; k < sels.length; k++) {
      var key = sels[k].getAttribute('data-qcmdt');
      var val = sels[k].value;
      if (key === 'year') { P.year = val || '2026'; continue; }
      P[key] = (val === '' || val === '全部机构' || val === '全部癌种') ? '' : val;
    }
    /* 机构必须落在当前市/区县内 */
    if (P.org) {
      var o = S.org(P.org);
      if (!o || (P.city && o.city !== P.city) || (P.county && o.county !== P.county)) P.org = '';
    }
    if (P.cancer) {
      var c = S.cancer(P.cancer);
      if (!c) P.cancer = '';
    }
  }

  /* 级联选择器回调（qcUI.cascader 统一出口）：顶部筛选条与明细页条件条各一个 id。
     审查修复：改用 qcUI.onCascade 注册，不再包住 window.onQcCascade ——
     单一全局槽位会被后加载的模块覆盖，导致本模块地区筛选静默失效。 */
  function onMdtCascade(id, path, box) {
    if (id !== 'mdt-region' && id !== 'mdt-detail-region') return false;
    var p = path || [];
    var cityCode = '';
    for (var i = 0; i < S.CITIES.length; i++) {
      if (S.CITIES[i].name === p[0]) { cityCode = S.CITIES[i].code; break; }
    }
    if (id === 'mdt-detail-region') {
      /* 明细页：写 P.scope，不污染顶部筛选条 */
      var sc = {};
      if (cityCode) sc.city = cityCode;
      if (p[1]) sc.county = p[1];
      if (p[2]) sc.street = p[2];
      if (p[3]) sc.community = p[3];
      if (P.scope) {
        if (P.scope.cancer) sc.cancer = P.scope.cancer;
        if (P.scope.ind) sc.ind = P.scope.ind;
        if (P.scope.keyword) sc.keyword = P.scope.keyword;
        if (P.scope.org) {
          var o0 = S.org(P.scope.org);
          if (o0 && (!sc.city || o0.city === sc.city) && (!sc.county || o0.county === sc.county)) sc.org = P.scope.org;
        }
      }
      P.scope = Object.keys(sc).length ? sc : null;
      P.page = 1;
      window.qcRender('qc-mdt-detail');
      return true;
    }
    var prevCity = P.city, prevCounty = P.county;
    P.city = cityCode;
    P.county = p[1] || '';
    P.street = p[2] || '';
    P.community = p[3] || '';
    /* 上级变了 → 已选机构失效；同级变了但机构不在新范围 → 也清掉 */
    if (P.city !== prevCity) P.org = '';
    else if (P.county !== prevCounty && P.org) {
      var po = S.org(P.org);
      if (!po || (P.county && po.county !== P.county)) P.org = '';
    }
    P.page = 1;
    rerender();
    return true;
  }
  if (U && U.onCascade) U.onCascade('qc-mdt', onMdtCascade);
  else window.onQcCascade = onMdtCascade;

  window.qcMdtPage = {
    pageIds: PAGE_IDS,
    render: render,
    state: P,
    /* 外部跳到某一段（stats / report）：同页滚过去，不切视图。
       'todo' 段已删除，传进来兜底到 stats。 */
    setTab: function (tab) {
      P.tab = tab === 'report' ? 'report' : 'stats';
      U.closeModal();
      rerender('qc-mdt');
      setTimeout(function () { scrollToSec(P.tab); }, 30);
    },
    /* 隐藏页的面包屑锚点：都挂到唯一的菜单页 qc-mdt 下 */
    crumb: function (id) {
      if (id === 'qc-mdt-detail') return { menuId: 'qc-mdt', extra: dLabel() };
      if (id === 'qc-mdt-whitelist') return { menuId: 'qc-mdt', extra: '科室白名单配置' };
      if (id === 'qc-mdt-case') {
        var r = M.byKey(P.caseKey);
        return { menuId: 'qc-mdt', extra: r ? r.name + ' · 病例详情' : '病例详情' };
      }
      return null;
    }
  };
})();

