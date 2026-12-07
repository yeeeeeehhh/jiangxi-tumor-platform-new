/* analysis-quick.js — 统计分析 · 快捷分析（analysis-stats 页内工作模式）
 * ---------------------------------------------------------------------------
 * 架构参照「预警检测 ▸ 死亡监测工作台 ▸ 死亡趋势」（death-monitor AnalysisPage）：
 *   视图选择 → 查询参数 → 缓存查询 → 图表/明细 → 快照导出 → 管理抽屉。
 * 本文件的对应关系：
 *   · 顶部上下文条 = 模板选择 + 缓存状态 + 查询ID（对应视图选择器）
 *   · 条件带 = filters / metrics / sort（对应 selection；已删除 groupBy 分组维度）
 *   · 结果区 = 图表 / 数据 两视图切换（对应 Tabs chart/detail）
 *   · 分析档案层 = 模板/快照/图表配置/导出任务（对应“管理视图”抽屉，扩展为四类）
 *
 * 边界（与产品方案 v2 一致）：
 *   · 不新增业务对象、角色、权限点；不新增统计口径（率值/CI/Z-score 沿用现有实现）
 *   · 数据来自 stats-module.js 的 STATS.qaQuery，不另起数据源
 *   · 导出为前端原型能力（CSV 真实下载；表格=HTML .xls；PDF=打印窗口），真实后端待接入
 *   · 审计写入现有操作日志（DA.logOp），不新建审计系统
 */
(function () {
  'use strict';

  var LS = {
    tpl: 'jx.analysis.quick.templates.v1',
    snap: 'jx.analysis.quick.snapshots.v1',
    chart: 'jx.analysis.quick.chartConfigs.v1',
    task: 'jx.analysis.quick.exportJobs.v1',
    cache: 'jx.analysis.quick.cache.v1'
  };

  var METRICS = [
    { key: 'inc', label: '发病数', kind: 'count', unit: '例' },
    { key: 'death', label: '死亡数', kind: 'count', unit: '例' },
    { key: 'crudeInc', label: '粗发病率', kind: 'rate', unit: '/10万' },
    { key: 'crudeDeath', label: '粗死亡率', kind: 'rate', unit: '/10万' },
    { key: 'asrCnInc', label: '中标发病率', kind: 'rate', unit: '/10万' },
    { key: 'asrCnDeath', label: '中标死亡率', kind: 'rate', unit: '/10万' },
    { key: 'mi', label: 'M/I', kind: 'ratio', unit: '' }
  ];

  /* 指标两类，二者互斥：先选看「数」还是看「率」，再在类内勾指标。
     理由：数（发病数 204 万）与率（每 10 万约 52）差 5 个数量级，
     同图必然有一方被压平；与其在一张图里切带对不上号，不如先让用户明确看哪类。
     M/I 是比值型指标，归入「率」类（都不是计数）。 */
  var METRIC_MODES = [
    { key: 'count', label: '数（例）', keys: ['inc', 'death'] },
    { key: 'rate', label: '率', keys: ['crudeInc', 'crudeDeath', 'asrCnInc', 'asrCnDeath', 'mi'] }
  ];
  function modeOf(kind) { return kind === 'count' ? 'count' : 'rate'; }
  function modeLabel(k) {
    for (var i = 0; i < METRIC_MODES.length; i++) if (METRIC_MODES[i].key === k) return METRIC_MODES[i].label;
    return k;
  }
  function metricsOfMode(mode) {
    for (var i = 0; i < METRIC_MODES.length; i++) if (METRIC_MODES[i].key === mode) return METRIC_MODES[i].keys.slice();
    return [];
  }
  /* 当前指标所属的模式（取第一个指标的类别） */
  function currentMode(def) {
    var list = (def || st.def).metrics || [];
    return list.length ? modeOf(metricMeta(list[0]).kind) : 'count';
  }

  /* 年龄组（与 stats-module 的 AGE_LABELS 同序同值；筛选控件用） */
  var AGE_LABELS = [
    '0-4', '5-9', '10-14', '15-19', '20-24', '25-29',
    '30-34', '35-39', '40-44', '45-49', '50-54', '55-59',
    '60-64', '65-69', '70-74', '75-79', '80-84', '85+'
  ];

  /* 排序键：只剩指标值可排（已删除分组维度，按维度排序没有意义——
     结果恒为 1 行合计） */
  function sortOptions() {
    var metrics = (st.def.metrics && st.def.metrics.length) ? st.def.metrics : ['inc'];
    return metrics.map(function (k) {
      return { key: 'm:' + k, label: metricMeta(k).label + '（指标）' };
    });
  }

  /* 归一化排序键：只有 m:<指标> 一种合法形式 */
  function normalizeSort(sort, def) {
    def = def || st.def;
    var metrics = (def.metrics && def.metrics.length) ? def.metrics : ['inc'];
    var key = sort && sort.key;
    var dir = (sort && sort.dir === 'asc') ? 'asc' : 'desc';

    if (!key || key.indexOf('m:') !== 0 || metrics.indexOf(key.slice(2)) < 0) {
      /* 兼容旧模板里的 metric/dim/time 与 d:xxx 键，一律回落到首个指标 */
      key = 'm:' + metrics[0];
    }
    return { key: key, dir: dir };
  }

  /* ==================== 工具 ==================== */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36).toUpperCase() + '-' +
      Math.floor(Math.random() * 1e4).toString(36).toUpperCase();
  }
  function toast(m, t) { if (typeof window.toast === 'function') window.toast(m, t || 'success'); }
  function logOp(action, opts) {
    if (window.DA && typeof window.DA.logOp === 'function') {
      try { window.DA.logOp(action, opts || {}); } catch (e) {}
    }
  }
  function currentUser() {
    var t = String((document.getElementById('currentUserName') || {}).textContent || '');
    t = t.replace(/（[^）]*）|\([^)]*\)/g, '').trim();
    return t || '当前用户';
  }
  function clone(o) { return JSON.parse(JSON.stringify(o == null ? null : o)); }

  /* ==================== 存储（前端原型，接后端时替换本层） ==================== */
  function load(key) {
    try { var a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function save(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); return true; }
    catch (e) { toast('本地存储空间不足，保存失败', 'error'); return false; }
  }
  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function insert(key, item) { var l = load(key); l.unshift(item); save(key, l); return item; }
  function upsert(key, id, patch) {
    var l = load(key);
    for (var i = 0; i < l.length; i++) {
      if (String(l[i].id) === String(id)) { l[i] = Object.assign({}, l[i], patch); break; }
    }
    save(key, l); return l;
  }
  function remove(key, id) { save(key, load(key).filter(function (x) { return String(x.id) !== String(id); })); }

  /* ==================== 运行状态 ==================== */
  var EMPTY_FILTERS = { year: '', regionId: '', siteIds: [], sex: '合计', ageFrom: '', ageTo: '', ageIds: [] };
  function defaultDef() {
    return {
      filters: Object.assign({}, EMPTY_FILTERS),
      /* 默认看「数」：发病率需要人口分母，数更基础 */
      metrics: ['inc', 'death'],
      /* 已删除分组维度：结果恒为 1 行合计，排序只对指标值有意义 */
      sort: { key: 'm:inc', dir: 'desc' },
      cacheMin: 30,
      chart: { type: 'bar', color: '#2563eb', showLabel: true, legend: 'top', axisX: '', axisY: '' }
    };
  }

  /* 归一化指标：数/率互斥。若历史模板/快照里混着两类，只保留第一类，
     否则图表会把两种量纲画在一起（这正是要消除的情况）。 */
  function normalizeMetrics(list) {
    var known = {};
    METRICS.forEach(function (m) { known[m.key] = true; });
    var arr = (list || []).filter(function (k) { return known[k]; });
    if (!arr.length) return ['inc'];
    var mode = modeOf(metricMeta(arr[0]).kind);
    var kept = arr.filter(function (k) { return modeOf(metricMeta(k).kind) === mode; });
    return kept.length ? kept : ['inc'];
  }

  var st = window.QAState = {
    loaded: false,
    activeTemplateId: '',      /* '' = 临时分析 */
    editingTemplateId: '',     /* 非空 = 正在编辑该模板（保存为新版本） */
    def: defaultDef(),         /* 当前生效的查询定义 */
    result: null,              /* 最近一次查询结果 */
    queryId: '',
    cacheAt: '',
    cacheHit: false,
    stale: false,
    view: 'chart',             /* chart | data */
    statOpen: false,           /* 已废弃：统计参数恒显示（原开关按需求删除），仅留字段兼容旧模板 */
    chartStatMode: 'none',     /* 图表统计呈现：none | ci（误差线）| z（Z-score） */
    chartType: 'bar',
    style: { color: '#2563eb', showLabel: true, legend: 'top', axisX: '', axisY: '' },
    hidden: {},                /* 图例隐藏的系列（只影响图表呈现） */
    sitePanelOpen: false,      /* 癌种多选面板展开态 */
    regionPanelOpen: false,    /* 行政区划树展开态 */
    agePanelOpen: false,       /* 年龄组多选面板展开态 */
    zoom: 1,
    autoRefreshSec: 0,
    archiveOpen: false,
    archiveTab: 'tpl',
    archiveKeyword: '',
    archiveKeywordMap: {},     /* 按分区保存关键字：tpl/snap/chart/task 各一份 */
    archiveFilter: {},         /* 当前分区结构化筛选（读写入口，实际落 archiveFilterMap） */
    archiveFilterMap: {},      /* 按分区保存筛选条件 */
    snapshotId: '',            /* 非空 = 正在查看只读快照 */
    snapshot: null,
    exportOpen: false,
    exportDraft: null,
    tplFormOpen: false,
    tplDraft: null,
    chartSettingsOpen: false,
    imgScale: 2,
    saveStyleOpen: false,
    styleName: '',
    taskDetailId: '',
    taskTick: 0,
    taskTimers: {},            /* taskId → interval，支持取消 */
    taskNotice: null,          /* 持久完成通知（toast 消失后仍可见） */
    taskJustDone: '',          /* 刚完成的任务，短时高亮 */
    autoTimer: null
  };

  /* ==================== 数据查询（复用 stats-module 的既有口径） ==================== */
  function queryApi() {
    return (window.STATS && typeof window.STATS.qaQuery === 'function') ? window.STATS : null;
  }
  function dataVersion() {
    var api = (window.STATS && typeof window.STATS.qaDataVersion === 'function')
      ? window.STATS.qaDataVersion() : '';
    return api || 'dv-local';
  }

  /* 缓存键：模板版本 + 查询参数。排序不进键——排序只改变行的展示顺序，
     不改变查询结果集；若进键，切一次排序就白丢一次缓存。 */
  function cacheKeyOf(def, tplVer) {
    return JSON.stringify([
      tplVer || '-',
      def.filters.year, def.filters.regionId, (siteIdsOf(def.filters) || []).join('+'), def.filters.sex,
      def.filters.ageFrom, def.filters.ageTo, (def.filters.ageIds || []).join('+'),
      def.metrics.join('>')
    ]);
  }
  function cacheLoad() {
    try { return JSON.parse(localStorage.getItem(LS.cache) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function cachePut(key, entry) {
    var all = cacheLoad();
    all[key] = entry;
    var keys = Object.keys(all);
    /* 只保留最近 40 条，避免无界增长 */
    if (keys.length > 40) {
      keys.sort(function (a, b) { return String(all[a].at || '').localeCompare(String(all[b].at || '')); });
      for (var i = 0; i < keys.length - 40; i++) delete all[keys[i]];
    }
    try { localStorage.setItem(LS.cache, JSON.stringify(all)); } catch (e) {}
  }

  function runQuery(opts) {
    opts = opts || {};
    var api = queryApi();
    if (!api) { toast('统计模块未就绪，无法查询', 'error'); return null; }
    /* 查询前统一归一排序键：指标可能被模板/外部改动，
       若不归一会留下指向已取消指标的无效排序键。 */
    st.def.sort = normalizeSort(st.def.sort);
    var def = clone(st.def);
    var tpl = st.activeTemplateId ? findById(load(LS.tpl), st.activeTemplateId) : null;
    var tplVer = tpl ? ('v' + (tpl.currentVersion || 1)) : '';
    var key = cacheKeyOf(def, tplVer);
    var ttl = Number(def.cacheMin) || 0;
    var all = cacheLoad();
    var hit = all[key];

    if (!opts.force && ttl > 0 && hit) {
      var ageMs = Date.now() - new Date(String(hit.at).replace(/-/g, '/')).getTime();
      if (isFinite(ageMs) && ageMs >= 0 && ageMs < ttl * 60000 && hit.dv === dataVersion()) {
        st.result = hit.result;
        st.queryId = hit.queryId;
        st.cacheAt = hit.at;
        st.cacheHit = true;
        st.stale = false;
        return hit.result;
      }
    }

    var t0 = Date.now();
    var result = api.qaQuery({
      filters: def.filters,
      metrics: def.metrics
    });
    if (!result) { toast('查询失败：统计模块未返回结果', 'error'); return null; }

    st.result = result;
    st.queryId = 'QEX-' + Date.now().toString(36).toUpperCase();
    st.cacheAt = nowStamp();
    st.cacheHit = false;
    st.stale = false;

    if (ttl > 0) {
      cachePut(key, { at: st.cacheAt, queryId: st.queryId, dv: dataVersion(), result: result });
      st.cacheAt = nowStamp();
    }
    logOp('执行查询', {
      costMs: Math.max(1, Date.now() - t0),
      rows: (result.rows || []).length,
      queryId: st.queryId
    });
    return result;
  }

  function refreshCache() {
    runQuery({ force: true });
    toast('已按当前条件重新查询，缓存已更新');
    repaint();
  }

  /* ==================== 排序与展示 ==================== */
  function metricMeta(key) {
    for (var i = 0; i < METRICS.length; i++) if (METRICS[i].key === key) return METRICS[i];
    return METRICS[0];
  }
  function fmtVal(v, meta) {
    if (v == null || isNaN(v)) return '—';
    if (meta && meta.kind === 'count') return Math.round(v).toLocaleString('zh-CN');
    if (meta && meta.kind === 'ratio') return Number(v).toFixed(2);
    return Number(v).toFixed(2);
  }
  function primaryMetric() {
    var list = (st.def.metrics && st.def.metrics.length) ? st.def.metrics : ['inc'];
    return list[0];
  }
  /* 结果只有 1 行「合计」时排序没有实际作用；
     保留实现是为了多指标导出/快照等仍能稳定取序，不做维度排序。 */
  function sortRows(rows) {
    var s = normalizeSort(st.def.sort);
    var dir = s.dir === 'asc' ? 1 : -1;
    var out = (rows || []).slice();
    var k = s.key.slice(2);
    out.sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (av == null) av = -Infinity;
      if (bv == null) bv = -Infinity;
      return dir * (av - bv);
    });
    return out;
  }

  window.QA = {
    /* 供 stats-module 在模式切换/重绘时调用 */
    renderWorkspace: function () {
      if (!st.loaded) { init(); }
      return renderWorkspace();
    },
    repaint: function () { repaint(); },
    /* 供外部/测试设置查询定义并立即重查（等价于用户改完条件后出数） */
    setDef: function (patch) { applyDef(patch || {}, { force: true }); },
    runQuery: function (opts) { runQuery(opts || {}); repaint(); },
    /* 供外部/测试驱动一个已存在的任务生成（正常流程由 submitExport 内部调用） */
    runTask: function (id, rows) { runTaskGeneration(id, rows); },
    saveSnapshot: function () { saveSnapshot(); },
    state: st
  };
  /* ==================== 初始化 ==================== */
  function init() {
    st.loaded = true;
    st.def = defaultDef();
    runQuery();
  }

  function repaint() {
    /* 重绘会整体替换 #pageContainer.innerHTML。若此时焦点还在容器内的输入框上，
       浏览器在移除焦点元素时会触发 blur，blur 里再有 DOM 变更就会抛
       「The node to be removed is no longer a child of this node」。
       先主动失焦再重绘，避免这个异常（实测在检索框里连续输入时必现）。 */
    var ae = document.activeElement;
    if (ae && ae !== document.body && typeof ae.blur === 'function') {
      var pc = document.getElementById('pageContainer');
      if (pc && pc.contains(ae)) {
        try { ae.blur(); } catch (e) {}
      }
    }
    if (window.STATS && typeof window.STATS.refresh === 'function') window.STATS.refresh();
  }

  /* 档案检索：只换列表与计数，不整页重绘 —— 保证输入框焦点与光标位置不丢 */
  function refreshArchiveBody() {
    var drawer = document.querySelector('.qa-drawer');
    if (!drawer) return;
    var body = drawer.querySelector('.qa-dbody');
    if (body) body.innerHTML = archiveBody();
    var cnt = drawer.querySelector('.qa-count');
    if (cnt) cnt.textContent = '共 ' + archiveList().length + ' 条';
    var resetBtn = drawer.querySelector('[data-qa="archiveFilterReset"]');
    if (resetBtn) {
      var f = archFilter();
      resetBtn.disabled = !Object.keys(f).some(function (k) { return f[k]; });
    }
  }

  /* ==================== 渲染：工作区 ==================== */
  function renderWorkspace() {
    var html = '<div class="qa-page">' +
      renderTaskNotice() +
      renderContextBar() +
      renderFilterBar() +
      renderResult() +
      renderOverlays() +
      '</div>';
    /* 多选面板是 fixed 定位，渲染后按各自按钮的实际位置摆位 */
    if (st.sitePanelOpen || st.regionPanelOpen || st.agePanelOpen) setTimeout(positionPanels, 0);
    return html;
  }

  /* 把多选面板贴到对应按钮下方；空间不足时向上翻转，避免超出视口 */
  function positionPanels() {
    [
      { btn: '[data-testid="qa-site-btn"]', panel: '[data-testid="qa-site-panel"]', open: st.sitePanelOpen },
      { btn: '[data-testid="qa-region-btn"]', panel: '[data-testid="qa-region-panel"]', open: st.regionPanelOpen },
      { btn: '[data-testid="qa-age-btn"]', panel: '[data-testid="qa-age-panel"]', open: st.agePanelOpen }
    ].forEach(function (it) {
      if (!it.open) return;
      var btn = document.querySelector(it.btn);
      var panel = document.querySelector(it.panel);
      if (!btn || !panel) return;
      var r = btn.getBoundingClientRect();
      var pw = panel.offsetWidth || 240;
      var ph = panel.offsetHeight || 260;
      var left = Math.min(r.left, window.innerWidth - pw - 12);
      var top = r.bottom + 4;
      if (top + ph > window.innerHeight - 8) {
        top = Math.max(8, r.top - ph - 4);
      }
      panel.style.left = Math.max(8, left) + 'px';
      panel.style.top = top + 'px';
    });
  }

  /* 持久完成通知条：toast 只闪一次，用户离开页面就错过；
     这里在页面顶部留一条可点击定位到任务的提示。 */
  function renderTaskNotice() {
    var n = st.taskNotice;
    if (!n) return '';
    return '<div class="qa-notice" data-testid="qa-task-notice">' +
      '<span class="qa-notice-icon">✓</span>' +
      '<span>' + esc(n.text) + '</span>' +
      '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="gotoTask" data-id="' + esc(n.id) + '">去下载</button>' +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="dismissNotice">知道了</button>' +
    '</div>';
  }

  /* --- A 顶部分析上下文条：模板 + 缓存 + 查询ID + 动作 --- */
  function renderContextBar() {
    var tpls = load(LS.tpl).filter(function (t) { return t.enabled !== false; });
    var opts = ['<option value=""' + (st.activeTemplateId ? '' : ' selected') + '>临时分析（自定义条件）</option>'];
    tpls.forEach(function (t) {
      opts.push('<option value="' + esc(t.id) + '"' + (st.activeTemplateId === t.id ? ' selected' : '') + '>' +
        esc(t.name) + ' · v' + (t.currentVersion || 1) + '</option>');
    });

    var tpl = st.activeTemplateId ? findById(load(LS.tpl), st.activeTemplateId) : null;
    var cacheTxt = '';
    if (st.snapshot) {
      cacheTxt = '<span class="qa-tag qa-tag-view">只读快照 ' + esc(st.snapshot.id) + '</span>';
    } else if (st.cacheAt) {
      var ttl = Number(st.def.cacheMin) || 0;
      var label = ttl > 0 ? '缓存 ' + ttl + ' 分钟' : '未启用缓存';
      cacheTxt = '<span class="qa-tag' + (st.cacheHit ? ' qa-tag-cache' : '') + '">' +
        (st.cacheHit ? '缓存命中' : '已查询') + ' · ' + esc(st.cacheAt) + ' · ' + label + '</span>';
    }
    if (st.stale) cacheTxt += '<span class="qa-tag qa-tag-warn">结果可能过期，建议刷新</span>';

    var editing = st.editingTemplateId
      ? '<span class="qa-tag qa-tag-edit">正在编辑 ' + esc((findById(load(LS.tpl), st.editingTemplateId) || {}).name || '') +
        '</span><button type="button" class="qa-btn qa-btn-primary qa-btn-xs" data-qa="saveVersion">保存新版本</button>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="cancelEdit">取消编辑</button>'
      : '';

    return '<div class="qa-bar">' +
      '<div class="qa-bar-left">' +
        '<label class="qa-field">模板：<select data-qa="pickTemplate" data-testid="qa-template">' + opts.join('') + '</select></label>' +
        (tpl && !st.snapshot ? '<span class="qa-tag qa-tag-tpl">' + esc(tpl.purpose || '自定义分析') + '</span>' : '') +
        (st.queryId ? '<span class="qa-qid" title="查询ID，快照与导出任务会自动携带">' + esc(st.queryId) + '</span>' : '') +
        cacheTxt + editing +
      '</div>' +
      '<div class="qa-bar-right">' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="refreshCache" data-testid="qa-refresh">刷新缓存</button>' +
        (tpl && !st.snapshot
          ? '<button type="button" class="qa-btn qa-btn-xs" data-qa="editTemplate" data-testid="qa-edit-tpl" ' +
            'title="基于当前条件为该模板保存一个新版本">保存新版本</button>'
          : '') +
        '<button type="button" class="qa-btn qa-btn-primary qa-btn-xs" data-qa="saveTemplate" data-testid="qa-save-tpl" ' +
          (st.snapshot ? 'disabled' : '') + '>' + (tpl ? '另存为模板' : '保存为模板') + '</button>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="openArchive" data-testid="qa-archive">分析档案</button>' +
      '</div>' +
    '</div>';
  }

  /* --- B 条件与分组带：常用可见，低频收进“更多条件” --- */
  function renderFilterBar() {
    var f = st.def.filters;
    var years = [''];
    for (var y = 2023; y >= 2014; y--) years.push(String(y));
    /* 年度：与常规统计一致，作为日期维度 */
    var yearOpts = years.map(function (v) {
      return '<option value="' + v + '"' + (String(f.year) === v ? ' selected' : '') + '>' + (v || '全部年度') + '</option>';
    }).join('');

    /* 行政区划树：省 → 市，与常规统计同一层级 */
    var regionTree =
      '<div class="qa-field' + (st.regionPanelOpen ? ' open' : '') + '" data-qa-region>' +
        '<span class="qa-flabel">行政区划</span>' +
        '<button type="button" class="qa-multi-btn qa-region-btn" data-qa="toggleRegionPanel" data-testid="qa-region-btn">' +
          '<span class="qa-btn-txt">' + esc(regionNameOf(f.regionId)) + '</span></button>' +
        (st.regionPanelOpen
          ? '<div class="qa-multi-panel" data-testid="qa-region-panel">' +
            REGION_TREE.map(function (prov) {
              var provOn = !f.regionId;
              return '<div class="qa-tree-node">' +
                '<label class="qa-multi-item qa-tree-prov"><input type="checkbox"' + (provOn ? ' checked' : '') +
                  ' data-qa="pickRegion" data-id=""><span>' + esc(prov.name) + '</span></label>' +
                '<div class="qa-tree-children">' + prov.children.map(function (c) {
                  var on = f.regionId === c.id;
                  return '<label class="qa-multi-item qa-tree-city"><input type="checkbox"' + (on ? ' checked' : '') +
                    ' data-qa="pickRegion" data-id="' + c.id + '"><span>' + esc(c.name) + '</span></label>';
                }).join('') + '</div></div>';
            }).join('') +
            '</div>'
          : '') +
      '</div>';

    /* 癌种多选：与常规统计的疾病范围选择器同一交互
       （按钮显示已选摘要 → 点击展开勾选面板），支持“全部癌种”一键清空。
       结果会在下方按癌种各出一行 + 合计行。 */
    var pickedSites = siteIdsOf(f);
    var allSitesOn = pickedSites.length === 0;
    var siteSummary = selChips(
      pickedSites.map(function (id) { return { id: id, label: siteNameOf(id) }; }),
      '全部', 'removeSite', 'ALL');
    var sitePicker =
      '<div class="qa-field' + (st.sitePanelOpen ? ' open' : '') + '" data-qa-site>' +
        '<span class="qa-flabel">癌种</span>' +
        '<button type="button" class="qa-multi-btn qa-chip-btn" data-qa="toggleSitePanel" data-testid="qa-site-btn" ' +
          'title="可多选">' + siteSummary + '</button>' +
        (st.sitePanelOpen
          ? '<div class="qa-multi-panel" data-testid="qa-site-panel">' +
            '<div class="qa-multi-hint">可多选；勾「全部癌种」会清空其他项。</div>' +
            '<label class="qa-multi-item"><input type="checkbox"' + (allSitesOn ? ' checked' : '') +
              ' data-qa="toggleSiteAll"><span>全部癌种</span></label>' +
            SITE_OPTIONS.map(function (s) {
              var on = pickedSites.indexOf(s.id) >= 0;
              return '<label class="qa-multi-item"><input type="checkbox"' + (on ? ' checked' : '') +
                ' data-qa="toggleSite" data-id="' + s.id + '"><span>' + esc(s.name) + '</span></label>';
            }).join('') +
            '</div>'
          : '') +
      '</div>';

    /* 指标区：先选「数 / 率」（互斥），再在类内勾具体指标。
       两类不同时出现——数（万级）与率（每 10 万）同图会互相压平。 */
    var mode = currentMode();
    var modeSeg = METRIC_MODES.map(function (m) {
      return '<button type="button" class="qa-seg-btn' + (mode === m.key ? ' on' : '') +
        '" data-qa="setMetricMode" data-key="' + m.key + '">' + m.label + '</button>';
    }).join('');

    var metricChips = metricsOfMode(mode).map(function (k) {
      var m = metricMeta(k);
      var on = st.def.metrics.indexOf(k) >= 0;
      return '<button type="button" class="qa-chip' + (on ? ' on' : '') + '" data-qa="toggleMetric" data-key="' +
        k + '" title="' + (m.unit ? '单位：' + m.unit : '比值') + '">' + m.label + '</button>';
    }).join('');

    var sortOpts = sortOptions().map(function (s) {
      return '<option value="' + esc(s.key) + '"' + (normalizeSort(st.def.sort).key === s.key ? ' selected' : '') + '>' +
        esc(s.label) + '</option>';
    }).join('');

    /* 年龄组：多选，支持不连续；标签显示前两项 +N，可逐项移除 */
    var ageIds = Array.isArray(f.ageIds) ? f.ageIds.slice() : [];
    if (!ageIds.length && (f.ageFrom !== '' && f.ageFrom != null || f.ageTo !== '' && f.ageTo != null)) {
      var a0 = Number(f.ageFrom === '' || f.ageFrom == null ? 0 : f.ageFrom);
      var a1 = Number(f.ageTo === '' || f.ageTo == null ? AGE_LABELS.length - 1 : f.ageTo);
      for (var ai = Math.min(a0, a1); ai <= Math.max(a0, a1); ai++) ageIds.push(ai);
    }
    var allAgesOn = !ageIds.length;
    var ageSummary = selChips(
      ageIds.map(function (i) { return { id: i, label: AGE_LABELS[i] + '岁' }; }),
      '全部', 'removeAge', 'ALL');
    var agePicker =
      '<div class="qa-field' + (st.agePanelOpen ? ' open' : '') + '" data-qa-age>' +
        '<span class="qa-flabel">年龄组</span>' +
        '<button type="button" class="qa-multi-btn qa-chip-btn" data-qa="toggleAgePanel" data-testid="qa-age-btn">' +
          ageSummary + '</button>' +
        (st.agePanelOpen
          ? '<div class="qa-multi-panel" data-testid="qa-age-panel">' +
            '<div class="qa-multi-hint">可多选；勾「全部年龄」会清空其他项。</div>' +
            '<label class="qa-multi-item"><input type="checkbox"' + (allAgesOn ? ' checked' : '') +
              ' data-qa="toggleAgeAll"><span>全部年龄</span></label>' +
            AGE_LABELS.map(function (a, i) {
              var on = ageIds.indexOf(i) >= 0;
              return '<label class="qa-multi-item"><input type="checkbox"' + (on ? ' checked' : '') +
                ' data-qa="toggleAge" data-id="' + i + '"><span>' + esc(a) + '岁</span></label>';
            }).join('') +
            '</div>'
          : '') +
      '</div>';

    return '<div class="qa-filters' + (st.sitePanelOpen ? ' qa-panel-open' : '') + '">' +
      '<div class="qa-fline">' +
        regionTree +
        sitePicker +
        agePicker +
        '<div class="qa-field">' +
          '<span class="qa-flabel">日期</span>' +
          '<select class="qa-ctl" data-qa="setFilter" data-key="year" data-testid="qa-year">' + yearOpts + '</select>' +
        '</div>' +
        '<div class="qa-field">' +
          '<span class="qa-flabel">性别</span>' +
          '<select class="qa-ctl" data-qa="setFilter" data-key="sex">' +
            '<option value="合计"' + (f.sex === '合计' ? ' selected' : '') + '>合计</option>' +
            '<option value="男"' + (f.sex === '男' ? ' selected' : '') + '>男</option>' +
            '<option value="女"' + (f.sex === '女' ? ' selected' : '') + '>女</option>' +
          '</select>' +
        '</div>' +
        /* 统计指标放在性别之后 */
        '<div class="qa-field qa-field-metric">' +
          '<span class="qa-flabel">统计指标</span>' +
          '<div class="qa-metric-box">' +
            '<div class="qa-seg qa-mode-seg">' + modeSeg + '</div>' +
            metricChips +
          '</div>' +
        '</div>' +
        '<button type="button" class="qa-btn qa-btn-xs qa-reset-btn" data-qa="resetDef">重置</button>' +
      '</div>' +
      '<div class="qa-fline qa-fline-sort">' +
        '<span class="qa-flabel">默认排序</span>' +
        '<select data-qa="setSortKey" title="可排序对象：已选指标、已分组的维度">' + sortOpts + '</select>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="toggleSortDir">' +
          (normalizeSort(st.def.sort).dir === 'desc' ? '降序 ↓' : '升序 ↑') + '</button>' +
        '<span class="qa-sep"></span>' +
        '<span class="qa-flabel">结果缓存</span>' +
        '<select data-qa="setCacheMin">' +
          [0, 5, 15, 30, 60].map(function (m) {
            return '<option value="' + m + '"' + (Number(st.def.cacheMin) === m ? ' selected' : '') + '>' +
              (m === 0 ? '不缓存' : m + ' 分钟') + '</option>';
          }).join('') +
        '</select>' +
        '<span class="qa-hint">排序对象随「分组维度 / 指标」变化；排序与缓存随模板保存</span>' +
      '</div>' +
    '</div>';
  }

  /* --- C 结果主区：图表 / 数据 + 统计参数 --- */
  function renderResult() {
    var r = st.result;
    if (!r) return '<div class="qa-result"><div class="qa-empty">尚未查询，请设置条件后自动出数</div></div>';

    var rows = sortRows(r.rows);
    var warn = (r.warnings || []).length
      ? '<div class="qa-warn">' + r.warnings.map(function (w) { return '<div>' + esc(w) + '</div>'; }).join('') + '</div>'
      : '';

    return '<div class="qa-result">' +
      warn +
      renderResultHead(rows) +
      /* 只留图表（原「图表 / 数据」切换与数据表均已按需求删除）。
         数据仍完整存在于快照与导出文件中，需要逐行核对时走「保存快照 → 导出」。 */
      renderChart(rows) +
      renderResultFoot(r, rows) +
    '</div>';
  }

  function renderResultHead(rows) {
    /* 结果恒为 1 行合计，标题只写筛选范围 */
    var filtTxt = [];
    if (st.def.filters.year) filtTxt.push(st.def.filters.year + ' 年');
    if (st.def.filters.regionId) filtTxt.push(regionLabel(st.def.filters.regionId));
    if (siteIdsOf().length) filtTxt.push(siteSummaryOf());
    if (st.def.filters.sex && st.def.filters.sex !== '合计') filtTxt.push(st.def.filters.sex);
    if (ageIdsOf(st.def.filters).length) {
      filtTxt.push('年龄 ' + ageTextOf(st.def.filters));
    }

    return '<div class="qa-result-head">' +
      '<div class="qa-result-title">分析结果<span class="qa-count">共 ' + rows.length + ' 行</span>' +
        '<span class="qa-group-note" data-testid="qa-group-note">按癌种分行' +
          (filtTxt.length ? '，已筛选：' + esc(filtTxt.join(' / ')) : '，未设筛选') + '</span>' +
      '</div>' +
      '<div class="qa-result-tools">' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="saveSnapshot" data-testid="qa-snapshot" ' +
          (st.snapshot ? 'disabled' : '') + '>保存快照</button>' +
        '<button type="button" class="qa-btn qa-btn-primary qa-btn-xs" data-qa="openExport" data-testid="qa-export">导出</button>' +
      '</div>' +
    '</div>';
  }

  function renderResultFoot(r, rows) {
    var scope = r.scopeText || '';
    return '<div class="qa-result-foot">' +
      '<span>口径：' + esc(scope) + '</span>' +
      '<span>数据版本：' + esc(r.dataVersion || '') + (r.generatedAt ? ' · 生成于 ' + esc(r.generatedAt) : '') + '</span>' +
      (st.snapshot ? '<span class="qa-tag qa-tag-view">快照内容固定，不随数据更新</span>' : '') +
    '</div>';
  }

  /* --- 条件候选：与统计页同源的主数据（stats-module 内为私有，这里按同一份清单复述） --- */
  var REGION_OPTIONS = [
    { id: '360100', name: '南昌市' },
    { id: '360700', name: '赣州市' },
    { id: '360400', name: '九江市' }
  ];

  /* 行政区划树：省 → 市。与常规统计共用同一份层级，避免两处口径不一致。 */
  var REGION_TREE = [
    { id: '', name: '江西省', children: REGION_OPTIONS.map(function (r) { return { id: r.id, name: r.name }; }) }
  ];
  function regionNameOf(id) {
    if (!id) return '江西省';
    for (var i = 0; i < REGION_OPTIONS.length; i++) if (REGION_OPTIONS[i].id === id) return REGION_OPTIONS[i].name;
    return id;
  }
  var SITE_OPTIONS = [
    { id: 'C34', name: '肺 (C34)' },
    { id: 'C50', name: '乳腺 (C50)' },
    { id: 'C16', name: '胃 (C16)' },
    { id: 'C18', name: '结肠 (C18)' },
    { id: 'C22', name: '肝 (C22)' },
    { id: 'C15', name: '食管 (C15)' },
    { id: 'C53', name: '宫颈 (C53)' },
    { id: 'C61', name: '前列腺 (C61)' },
    { id: 'C67', name: '膀胱 (C67)' },
    { id: 'C73', name: '甲状腺 (C73)' }
  ];

  /* ==================== 结果：图表 ====================
     设计约束（2026-12-02 按反馈修正）：
     1. 图表必须按真实像素绘制。原实现用固定 viewBox + CSS max-height，
        180 行被压进 460px → 每根条只剩 2px，整块糊成一条线。
     2. 图例不能按行渲染。结果行是「分析对象」（年度×癌种…），不是系列，
        180 行就有 180 个图例，铺满整屏且毫无意义。
     3. 行数超过一屏时，图表区自身滚动，而不是压缩图形。 */

  var LEGEND_LIMIT = 12;          /* 超过这个行数不再逐行出图例 */
  var ROW_PX = 26;                /* 条形每行实际高度 */
  /* 异步阈值：超过该行数走后台生成。放在这里并在界面写明，
     避免用户不知道“为什么这个任务要等”。 */
  var ASYNC_ROWS = 500;
  var TASK_TICK_MS = 400;         /* 进度刷新间隔 */

  function visibleRows(rows) {
    return (rows || []).filter(function (r) { return !st.hidden[r.key]; });
  }

  /* 图表指标：数与率已由「指标模式」互斥，一次查询里的指标必然同量纲，
     因此不再需要按量纲拆子图（原 chartMetricGroups / GROUP_TITLE 已删除）。 */

  function renderChart(rows) {
    var mk = primaryMetric();
    var meta = metricMeta(mk);

    /* 统计参数在图表上的两种呈现（与数据表开关分离，图表侧独立可选）：
         ci   —— 条形末端画 95%CI 误差线（仅率指标有意义）
         z    —— 换纵轴为 Z-score，直接看“偏离总体均值的标准差倍数”
       两者都只作用于主指标 mk，其余指标在数据表看。 */
    var statMode = st.chartStatMode || 'none';
    /* 误差线挑「第一个可算区间的率指标」，而不是死绑主指标：
       用户常把发病数排在第一位，若死绑主指标就永远画不出误差线。 */
    var ciKey = (function () {
      var list = st.def.metrics && st.def.metrics.length ? st.def.metrics : [mk];
      for (var i = 0; i < list.length; i++) {
        if (metricMeta(list[i]).kind === 'rate') return list[i];
      }
      return null;
    })();
    var canCi = !!ciKey;
    var vis = visibleRows(rows);
    if (statMode === 'ci' && !canCi) statMode = 'none';
    if (statMode === 'z') {
      /* Z 没有“隐藏系列”语义，全部行参与，否则均值和标准差会变 */
      vis = (rows || []).slice();
    }

    /* 多指标判定：指标数 > 1 就同图并排（数与率已互斥，必然同量纲） */
    var metricCount = (st.def.metrics && st.def.metrics.length) ? st.def.metrics.length : 1;
    var multi = metricCount > 1 && statMode === 'none';

    /* 工具条如实写出实际画了哪些指标，避免“勾了几个只画 1 个”看不出来 */
    var drawnTxt = multi
      ? (modeLabel(currentMode()) + '：' + st.def.metrics.map(function (k) { return metricMeta(k).label; }).join('、'))
      : ('指标：' + meta.label + (meta.unit ? '（' + meta.unit + '）' : ''));

    var toolbar = '<div class="qa-chart-tools">' +
      '<div class="qa-seg">' +
        ['bar', 'line', 'heat'].map(function (t) {
          return '<button type="button" class="qa-seg-btn' + (st.chartType === t ? ' on' : '') + '" ' +
            'data-qa="setChartType" data-key="' + t + '">' +
            ({ bar: '柱状图', line: '折线图', heat: '热力图' })[t] + '</button>';
        }).join('') +
      '</div>' +
      '<div class="qa-seg" title="多指标 / 统计参数（统计参数仅作用于单个指标）">' +
        '<button type="button" class="qa-seg-btn' + (statMode === 'none' ? ' on' : '') + '" ' +
          'data-qa="setChartStat" data-key="none">多指标</button>' +
        '<button type="button" class="qa-seg-btn' + (statMode === 'ci' ? ' on' : '') + '" ' +
          'data-qa="setChartStat" data-key="ci"' + (canCi ? '' : ' disabled title="当前指标不是率值，无 95%CI"') +
          '>95%CI 误差线</button>' +
        '<button type="button" class="qa-seg-btn' + (statMode === 'z' ? ' on' : '') + '" ' +
          'data-qa="setChartStat" data-key="z">Z-score</button>' +
      '</div>' +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="openChartSettings">图表设置</button>' +
      /* 「保存」在图表设置内（保存的是设置里的类型与参数）；
         「查询已保存的」走顶部「分析档案 ▸ 图表配置」，工具条不再占位。 */
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="zoomIn">放大</button>' +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="zoomOut">缩小</button>' +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="zoomReset">重置视图</button>' +
      '<label class="qa-field qa-field-inline">定时刷新' +
        '<select data-qa="setAutoRefresh">' +
          [0, 30, 60, 300].map(function (s) {
            return '<option value="' + s + '"' + (st.autoRefreshSec === s ? ' selected' : '') + '>' +
              (s === 0 ? '关闭' : (s < 60 ? s + ' 秒' : s / 60 + ' 分钟')) + '</option>';
          }).join('') +
        '</select>' +
      '</label>' +
      '<span class="qa-hint">' + esc(drawnTxt) +
        (statMode === 'ci' ? '；误差线为 ' + esc(metricMeta(ciKey).label) + ' 的 95%CI' : statMode === 'z' ? '；纵轴为 Z-score（|Z|≥2 标红）' : '') +
      '</span>' +
    '</div>';

    var body;
    if (!vis.length) {
      body = '<div class="qa-empty">当前没有可展示的对象</div>';
    } else if (statMode === 'z') {
      body = renderZChart(vis, mk, meta);
    } else if (st.chartType === 'heat') {
      body = renderHeat(vis, mk, meta);
    } else if (multi) {
      /* 多指标：数与率互斥之后，同一次查询里的指标必然同量纲，
         因此可以共用一个坐标轴——一个癌种一行，行内按指标分条并排，一个指标一种颜色。 */
      body = st.chartType === 'line'
        ? renderGroupLines(vis, st.def.metrics, {})
        : renderMergedBars(vis, st.def.metrics, {});
    } else {
      body = renderBarsOrLine(vis, mk, meta, statMode === 'ci' ? ciKey : null, {});
    }

    return '<div class="qa-chart-wrap">' +
      toolbar +
      '<div class="qa-chart-scroll" style="zoom:' + st.zoom + '">' + body + '</div>' +
      renderChartLegend(rows) +
      (statMode === 'z' ? '<div class="qa-legend-note">Z-score 视图：以当前结果行集合为总体，' +
        '每个对象显示其 ' + esc(meta.label) + ' 偏离总体均值的标准差倍数（μ=' +
        esc(fmtStat((vis[0] && vis[0].z && vis[0].z[mk] || {}).mean)) + '，σ=' +
        esc(fmtStat((vis[0] && vis[0].z && vis[0].z[mk] || {}).sd)) + '，n=' +
        ((vis[0] && vis[0].z && vis[0].z[mk] || {}).n || 0) + '）。</div>' : '') +
    '</div>';
  }

  /* 图例：只有“少量系列”时才有意义。
     本页结果行是分析对象（年度·癌种…），不是图例系列，因此：
       · 行数 ≤ LEGEND_LIMIT：逐行可点，用于临时隐藏
       · 行数更多：只给数量提示 + “清空隐藏”入口，不渲染成百上千个 chip */
  function renderChartLegend(rows) {
    var hiddenCount = rows.filter(function (r) { return st.hidden[r.key]; }).length;
    var resetBtn = hiddenCount
      ? '<button type="button" class="qa-btn qa-btn-xs" data-qa="clearHidden">恢复全部（已隐藏 ' + hiddenCount + ' 个）</button>'
      : '';

    if (rows.length > LEGEND_LIMIT) {
      return '<div class="qa-legend-note">共 ' + rows.length + ' 个分析对象（年度 × 维度），不逐项显示图例；' +
        '如需缩小范围请用上方筛选或分组条件。' + resetBtn + '</div>';
    }
    return '<div class="qa-legend">' + rows.map(function (r) {
      var off = st.hidden[r.key] ? ' off' : '';
      return '<button type="button" class="qa-legend-item' + off + '" data-qa="toggleLegend" data-key="' +
        esc(r.key) + '" title="点击隐藏/显示（仅影响图表呈现）：' + esc(r.label) + '">' + esc(r.label) + '</button>';
    }).join('') + resetBtn + '</div>';
  }

  function valueOf(r, mk) {
    var v = r[mk];
    return (v == null || isNaN(v)) ? null : Number(v);
  }

  /* opts.noId    —— 多指标并排时不重复占用 #qaChartSvg 这个唯一 id（导出图像取第一个即可）
     opts.compact —— 子图模式：行高略小、不画顶部指标名，改由外层分组标题说明 */
  function renderBarsOrLine(rows, mk, meta, ciKey, opts) {
    opts = opts || {};
    var withCi = !!ciKey;
    var rowPx = opts.compact ? 22 : ROW_PX;
    var ciMeta = withCi ? metricMeta(ciKey) : null;
    var vals = rows.map(function (r) { return valueOf(r, mk); });
    var max = 0;
    vals.forEach(function (v) { if (v != null && v > max) max = v; });
    /* 误差线用的是 ciKey 的数值，若它和主指标不同，条形长度与误差线会对不上：
       这种情况把条形切到 ciKey，保证“条=值、线=该值的区间”一致。 */
    if (withCi && ciKey !== mk) {
      vals = rows.map(function (r) { return valueOf(r, ciKey); });
      max = 0;
      vals.forEach(function (v) { if (v != null && v > max) max = v; });
      mk = ciKey; meta = ciMeta;
    }
    /* 画误差线时纵轴顶端要容得下 CI 上界 */
    if (withCi) {
      rows.forEach(function (r) {
        var ci = r.ci && r.ci[ciKey];
        if (ci && ci.hi > max) max = ci.hi;
      });
    }
    if (!max) max = 1;

    /* 误差线可见性：率值的 CI 相对其数值通常只有 ±0.3%，
       若整根轴从 0 起画，误差线会被条形完全盖住（截图实测看不出）。
       做法：误差线模式下把轴下限抬到“最小值−CI余量”，用局部刻度放大区间。 */
    var axisMin = 0;
    if (withCi) {
      var los = [], his = [];
      rows.forEach(function (r) {
        var ci = r.ci && r.ci[ciKey];
        var v = valueOf(r, ciKey);
        if (ci) { los.push(ci.lo); his.push(ci.hi); }
        else if (v != null) { los.push(v); his.push(v); }
      });
      if (los.length) {
        var lo = Math.min.apply(null, los);
        var hi = Math.max.apply(null, his);
        var pad = (hi - lo) * 0.25 || Math.max(hi * 0.01, 0.5);
        axisMin = Math.max(0, lo - pad);
        max = hi + pad;
      }
    }
    var axisSpan = Math.max(1e-6, max - axisMin);
    var posOf = function (v) { return (v - axisMin) / axisSpan; };

    if (st.chartType === 'line') {
      /* 折线图只适合有序序列（按年度/年龄）。对象很多时横向拉开并用真实宽度。 */
      var W = Math.max(760, rows.length * 34 + 90);
      var H = 300, pl = 62, pr = 24, pt = 20, pb = 120;
      var iw = W - pl - pr, ih = H - pt - pb;
      var n = rows.length;
      var pts = vals.map(function (v, i) {
        var x = pl + (n <= 1 ? iw / 2 : iw * i / (n - 1));
        var y = v == null ? null : pt + ih - v / max * ih;
        return { x: x, y: y, v: v };
      });
      var path = pts.filter(function (p) { return p.y != null; })
        .map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      var dots = pts.map(function (p, i) {
        if (p.y == null) return '';
        return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3" fill="' + esc(st.style.color) + '">' +
          '<title>' + esc(rows[i].label) + '：' + esc(fmtVal(p.v, meta)) + '</title></circle>';
      }).join('');
      /* 标签按可用宽度抽稀，避免斜排文字叠在一起 */
      var step = Math.max(1, Math.ceil(n / Math.floor(iw / 64)));
      var labels = pts.map(function (p, i) {
        if (i % step) return '';
        return '<text x="' + p.x.toFixed(1) + '" y="' + (H - pb + 16) + '" text-anchor="end" font-size="10" fill="#64748b" ' +
          'transform="rotate(-40 ' + p.x.toFixed(1) + ' ' + (H - pb + 16) + ')">' +
          esc(String(rows[i].label).slice(0, 16)) + '</text>';
      }).join('');
      var grid = [0, 0.25, 0.5, 0.75, 1].map(function (t) {
        var y = pt + ih - ih * t;
        return '<line x1="' + pl + '" y1="' + y + '" x2="' + (W - pr) + '" y2="' + y + '" stroke="#f1f5f9"/>' +
          '<text x="' + (pl - 8) + '" y="' + (y + 3.5) + '" text-anchor="end" font-size="10" fill="#94a3b8">' +
          esc(shortNum(max * t)) + '</text>';
      }).join('');
      return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="qa-svg" ' +
        (opts.noId ? '' : 'id="qaChartSvg" ') + 'role="img" aria-label="' + esc(meta.label) + '折线图">' +
        grid + '<path d="' + path + '" fill="none" stroke="' + esc(st.style.color) + '" stroke-width="2"/>' +
        dots + labels + '</svg>';
    }

    /* 横向条形：每行真实像素，高度随行数增长，由容器滚动 */
    var labW = opts.compact ? 150 : 200, valW = opts.compact ? 84 : 96, barW = opts.compact ? 420 : 520;
    var W2 = labW + barW + valW;
    var H2 = rows.length * rowPx + (opts.compact ? 10 : 30);
    var bars = rows.map(function (r, i) {
      var v = vals[i];
      /* 误差线模式下轴从 axisMin 起，条形也按同一刻度（否则条长与误差线对不上） */
      var w = v == null ? 0 : Math.max(2, posOf(v) * barW);
      var y = (opts.compact ? 4 : 24) + i * rowPx;
      var midY = y + rowPx / 2;

      /* 95%CI 误差线：横向线段 + 两端短竖线，画在条形上方更易读 */
      var err = '';
      var ci = withCi && r.ci && r.ci[ciKey];
      if (ci && v != null) {
        var x1 = labW + posOf(ci.lo) * barW;
        var x2 = labW + posOf(ci.hi) * barW;
        var cap = 6;
        err = '<g stroke="#cf1322" stroke-width="1.6">' +
          '<line x1="' + x1.toFixed(1) + '" y1="' + (midY - 9) + '" x2="' + x2.toFixed(1) + '" y2="' + (midY - 9) + '"/>' +
          '<line x1="' + x1.toFixed(1) + '" y1="' + (midY - 9 - cap) + '" x2="' + x1.toFixed(1) + '" y2="' + (midY - 9 + cap) + '"/>' +
          '<line x1="' + x2.toFixed(1) + '" y1="' + (midY - 9 - cap) + '" x2="' + x2.toFixed(1) + '" y2="' + (midY - 9 + cap) + '"/>' +
        '</g>';
      }

      return '<text x="0" y="' + (y + 13) + '" font-size="11" fill="#334155">' +
          esc(String(r.label).length > 26 ? String(r.label).slice(0, 25) + '…' : String(r.label)) + '</text>' +
        '<rect x="' + labW + '" y="' + (y + 2) + '" width="' + w.toFixed(1) + '" height="' + (rowPx - 10) + '" rx="2" fill="' +
          esc(st.style.color) + '" opacity=".88"><title>' + esc(r.label) + '：' + esc(fmtVal(v, meta)) +
          (ci ? '\n95%CI ' + ci.lo.toFixed(2) + ' ~ ' + ci.hi.toFixed(2) : '') + '</title></rect>' +
        err +
        (st.style.showLabel
          ? '<text x="' + (labW + w + 6) + '" y="' + (y + 14) + '" font-size="11" fill="#475569">' + esc(fmtVal(v, meta)) +
            (ci ? '（' + ci.lo.toFixed(1) + '~' + ci.hi.toFixed(1) + '）' : '') + '</text>'
          : '');
    }).join('');
    /* compact 模式由外层分组标题说明指标，不在图内重复写 */
    var topCap = opts.compact ? '' :
      '<text x="0" y="13" font-size="10" fill="#94a3b8">' + esc(meta.label) + (meta.unit ? '（' + meta.unit + '）' : '') +
        (withCi ? ' · 红色线段为 95%CI（纵轴已按下限放大以便看清）' : '') + '</text>';
    return '<svg width="' + W2 + '" height="' + H2 + '" viewBox="0 0 ' + W2 + ' ' + H2 + '" class="qa-svg" ' +
      (opts.noId ? '' : 'id="qaChartSvg" ') + 'role="img" aria-label="' + esc(meta.label) + '条形图">' +
      topCap + bars + '</svg>';
  }

  /* 同一量纲组内的多指标——合并成一张横向条形图：
       每个分析对象占一行，行内按指标分条并排，一个指标一种颜色。
     合并的前提是同量纲（例/率/M/I），共用一个刻度；跨量纲仍拆块，否则小指标被压平。 */
  var SERIES_COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#dc2626', '#0891b2', '#65a30d'];

  function seriesColor(i) { return SERIES_COLORS[i % SERIES_COLORS.length]; }

  /* 指标颜色：默认按顺序取调色板，但允许用户在「图表设置」里逐个改
     （存于 style.seriesColors[指标键]，随图表配置一起保存）。 */
  function colorFor(k, i) {
    var m = (st.style && st.style.seriesColors) || {};
    return m[k] || seriesColor(i);
  }

  /* 图例色标：颜色取自同一个 colorFor，保证图例与实际条形一致 */
  function seriesLegend(keys) {
    return '<div class="qa-series-legend">' + keys.map(function (k, i) {
      return '<span class="qa-series-chip"><i style="background:' + colorFor(k, i) + '"></i>' +
        esc(metricMeta(k).label) + (metricMeta(k).unit ? '（' + esc(metricMeta(k).unit) + '）' : '') + '</span>';
    }).join('') + '</div>';
  }

  /* 同组多指标的折线版：横轴为分析对象，每个指标一条线，颜色与色标一致。 */
  function renderGroupLines(rows, keys, opts) {
    opts = opts || {};
    var max = 0;
    rows.forEach(function (r) {
      keys.forEach(function (k) {
        var v = valueOf(r, k);
        if (v != null && v > max) max = v;
      });
    });
    if (!max) max = 1;

    var W = Math.max(760, rows.length * 34 + 100);
    var H = 300, pl = 62, pr = 24, pt = 16, pb = 120;
    var iw = W - pl - pr, ih = H - pt - pb;
    var n = rows.length;
    var xOf = function (i) { return pl + (n <= 1 ? iw / 2 : iw * i / (n - 1)); };
    var yOf = function (v) { return pt + ih - v / max * ih; };

    var grid = [0, 0.25, 0.5, 0.75, 1].map(function (t) {
      var y = pt + ih - ih * t;
      return '<line x1="' + pl + '" y1="' + y + '" x2="' + (W - pr) + '" y2="' + y + '" stroke="#f1f5f9"/>' +
        '<text x="' + (pl - 8) + '" y="' + (y + 3.5) + '" text-anchor="end" font-size="10" fill="#94a3b8">' +
        esc(shortNum(max * t)) + '</text>';
    }).join('');

    var series = keys.map(function (k, ki) {
      var m = metricMeta(k);
      var pts = rows.map(function (r, i) {
        var v = valueOf(r, k);
        return { x: xOf(i), y: v == null ? null : yOf(v), v: v, label: r.label };
      });
      var path = pts.filter(function (p) { return p.y != null; })
        .map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      var dots = pts.map(function (p) {
        if (p.y == null) return '';
        return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3" fill="' + colorFor(k, ki) + '">' +
          '<title>' + esc(p.label) + ' · ' + esc(m.label) + '：' + esc(fmtVal(p.v, m)) + '</title></circle>';
      }).join('');
      return '<path d="' + path + '" fill="none" stroke="' + colorFor(k, ki) + '" stroke-width="2"/>' + dots;
    }).join('');

    /* 横轴标签按可用宽度抽稀，斜排避免重叠 */
    var step = Math.max(1, Math.ceil(n / Math.floor(iw / 64)));
    var labels = rows.map(function (r, i) {
      if (i % step) return '';
      return '<text x="' + xOf(i).toFixed(1) + '" y="' + (H - pb + 16) + '" text-anchor="end" font-size="10" fill="#64748b" ' +
        'transform="rotate(-40 ' + xOf(i).toFixed(1) + ' ' + (H - pb + 16) + ')">' +
        esc(String(r.label).slice(0, 16)) + '</text>';
    }).join('');

    return '<div class="qa-group-chart">' + seriesLegend(keys) +
      '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="qa-svg" ' +
      (opts.noId ? '' : 'id="qaChartSvg" ') + 'role="img" aria-label="多指标折线图">' +
      grid + series + labels + '</svg></div>';
  }

  /* 数（例）与率（每 10 万）放进同一张图：
     同一癌种占一行，行内按量纲切成若干「刻度带」，每带一根独立刻度尺，
     带间用竖虚线断开——这样既在一张图里，又不让 200 万与 20 共用一根轴把率压成 0。 */
  /* 同量纲多指标：一张图、一根坐标轴。
     数与率已由「指标模式」互斥，因此这里不必再切刻度带——
     一个癌种一行，行内按指标分条并排，一个指标一种颜色。 */
  function renderMergedBars(rows, keys, opts) {
    opts = opts || {};
    var labW = 190, barW = 520, tailW = 12;
    var W = labW + barW + tailW;
    var n = keys.length;
    var rowPx = Math.max(28, Math.min(15 * n + 12, 110));
    var availH = rowPx - 8;
    var step = availH / n;
    var bh = Math.max(5, step - 3);
    var H = rows.length * rowPx + 12;

    /* 共用坐标轴：同类指标量级接近，取全局最大值 */
    var max = 0;
    rows.forEach(function (r) {
      keys.forEach(function (k) {
        var v = valueOf(r, k);
        if (v != null && v > max) max = v;
      });
    });
    if (!max) max = 1;
    var labelW = 66;
    var barMaxW = barW - labelW - 8;

    var bars = rows.map(function (r, ri) {
      var y0 = 4 + ri * rowPx;
      var parts = keys.map(function (k, ki) {
        var v = valueOf(r, k);
        var m = metricMeta(k);
        var w = v == null ? 0 : Math.max(2, v / max * barMaxW);
        var y = y0 + 4 + ki * step;
        return '<rect x="' + labW + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) +
            '" height="' + bh.toFixed(1) + '" rx="2" fill="' + colorFor(k, ki) + '" opacity=".9">' +
            '<title>' + esc(r.label) + ' · ' + esc(m.label) + '：' + esc(fmtVal(v, m)) + '</title></rect>' +
          (st.style.showLabel && v != null
            ? '<text x="' + (labW + w + 5) + '" y="' + (y + bh - 1) + '" font-size="10" fill="#475569">' +
              esc(fmtVal(v, m)) + '</text>'
            : '');
      }).join('');
      return '<text x="0" y="' + (y0 + rowPx / 2 + 4) + '" font-size="11" fill="#334155">' +
          esc(String(r.label).length > 24 ? String(r.label).slice(0, 23) + '…' : String(r.label)) + '</text>' + parts;
    }).join('');

    return '<div class="qa-group-chart">' + seriesLegend(keys) +
      '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="qa-svg" ' +
      (opts.noId ? '' : 'id="qaChartSvg" ') + 'role="img" aria-label="多指标对比条形图">' +
      bars + '</svg></div>';
  }

  /* Z-score 视图：以 0 为中枢的正负双向条形，突出“离均值几个标准差”。
     数据来自结果行里的 r.z[mk]，与数据表同一份计算，不二次计算。 */
  function renderZChart(rows, mk, meta) {
    var zs = rows.map(function (r) {
      var z = r.z && r.z[mk];
      return z ? z.value : null;
    });
    var mag = 1;
    zs.forEach(function (v) { if (v != null && Math.abs(v) > mag) mag = Math.abs(v); });
    mag = Math.ceil(mag * 10) / 10;

    var labW = 200, halfW = 300, valW = 90;
    var W = labW + halfW * 2 + valW;
    var H = rows.length * ROW_PX + 40;
    var zeroX = labW + halfW;
    var scale = halfW / mag;

    /* 参考线：0、±1、±2（±2 是常用的“显著偏离”提示线） */
    var grid = [0];
    if (mag >= 1) grid.push(1, -1);
    if (mag >= 2) grid.push(2, -2);
    var gridSvg = grid.map(function (g) {
      var x = zeroX + g * scale;
      var isZero = g === 0;
      var isTwo = Math.abs(g) === 2;
      return '<line x1="' + x.toFixed(1) + '" y1="26" x2="' + x.toFixed(1) + '" y2="' + (H - 14) + '" ' +
          'stroke="' + (isZero ? '#94a3b8' : isTwo ? '#f0a020' : '#e5e6eb') + '"' +
          (isTwo ? ' stroke-dasharray="4 3"' : '') + '/>' +
        '<text x="' + x.toFixed(1) + '" y="18" text-anchor="middle" font-size="10" fill="' +
          (isTwo ? '#c47d00' : '#94a3b8') + '">' + (isZero ? '0' : (g > 0 ? '+' : '') + g + 'σ') + '</text>';
    }).join('');

    var bars = rows.map(function (r, i) {
      var z = zs[i];
      var y = 26 + i * ROW_PX;
      var midY = y + ROW_PX / 2;
      if (z == null) {
        return '<text x="0" y="' + (y + 13) + '" font-size="11" fill="#334155">' +
            esc(String(r.label).slice(0, 26)) + '</text>' +
          '<text x="' + (zeroX + 4) + '" y="' + (y + 13) + '" font-size="11" fill="#c9cdd4">样本不足</text>';
      }
      var len = Math.abs(z) * scale;
      var x = z >= 0 ? zeroX : zeroX - len;
      var strong = Math.abs(z) >= 2;
      return '<text x="0" y="' + (y + 13) + '" font-size="11" fill="#334155">' +
          esc(String(r.label).length > 26 ? String(r.label).slice(0, 25) + '…' : String(r.label)) + '</text>' +
        '<rect x="' + x.toFixed(1) + '" y="' + (y + 4) + '" width="' + Math.max(1, len).toFixed(1) +
          '" height="' + (ROW_PX - 12) + '" rx="2" fill="' + (strong ? '#cf1322' : '#165dff') + '" opacity=".88">' +
          '<title>' + esc(r.label) + '：Z=' + z.toFixed(2) +
          '（值 ' + esc(fmtVal(valueOf(r, mk), meta)) + '，μ=' + esc(fmtStat(r.z[mk].mean)) +
          '，σ=' + esc(fmtStat(r.z[mk].sd)) + '）</title></rect>' +
        '<text x="' + (W - valW + 6) + '" y="' + (y + 13) + '" font-size="11" fill="' +
          (strong ? '#cf1322' : '#475569') + '" font-weight="' + (strong ? '600' : '400') + '">' +
          (z > 0 ? '+' : '') + z.toFixed(2) + '</text>';
    }).join('');

    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="qa-svg" ' +
      'id="qaChartSvg" role="img" aria-label="Z-score 标准化图">' + gridSvg + bars + '</svg>';
  }

  function shortNum(v) {
    if (v == null) return '—';
    if (Math.abs(v) >= 10000) return (v / 10000).toFixed(1) + '万';
    return Math.abs(v) >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString();
  }

  /* 热力图：行=结果对象，列=所选指标。行高固定、容器滚动，不做压缩。
     行数过多时热力图本身就不是合适载体，给出提示引导改用数据表。 */
  function renderHeat(rows, mk, meta) {
    var metrics = st.def.metrics.length ? st.def.metrics : [mk];
    var maxOf = {};
    metrics.forEach(function (k) {
      var m = 0;
      rows.forEach(function (r) {
        var v = valueOf(r, k);
        if (v != null && Math.abs(v) > m) m = Math.abs(v);
      });
      maxOf[k] = m || 1;
    });
    var head = '<tr><th class="qa-heat-lab">分析对象</th>' + metrics.map(function (k) {
      return '<th>' + esc(metricMeta(k).label) + '</th>';
    }).join('') + '</tr>';
    var body = rows.map(function (r) {
      return '<tr><td class="qa-heat-lab" title="' + esc(r.label) + '">' +
          esc(String(r.label).length > 30 ? String(r.label).slice(0, 29) + '…' : String(r.label)) + '</td>' +
        metrics.map(function (k) {
          var v = valueOf(r, k);
          var t = v == null ? 0 : Math.abs(v) / maxOf[k];
          var bg = 'rgba(37,99,235,' + (v == null ? 0.04 : (0.08 + t * 0.8).toFixed(2)) + ')';
          var color = t > 0.55 ? '#fff' : '#1f2937';
          return '<td style="background:' + bg + ';color:' + color + '">' + esc(fmtVal(v, metricMeta(k))) + '</td>';
        }).join('') + '</tr>';
    }).join('');
    var tip = rows.length > 60
      ? '<div class="qa-legend-note">当前 ' + rows.length + ' 行，热力图适合 60 行以内的比较；' +
        '行数更多时建议用「数据」视图或加筛选条件。</div>'
      : '';
    return tip + '<div class="qa-heat-wrap"><table class="qa-heat">' +
      '<thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  /* 结果数据表已按需求删除（2026-12-02）。
     95%CI 与 Z-score 仍在图表侧呈现（95%CI 误差线 / Z-score 视图），
     逐行数值仍完整写入快照与导出文件，需要核对时走「保存快照 → 导出」。 */

  /* 均值/标准差可能很大（发病数的 μ 达十万级），按量级取合适小数位 */
  function fmtStat(v) {
    if (v == null || isNaN(v)) return '—';
    var a = Math.abs(v);
    if (a >= 1000) return Math.round(v).toLocaleString('zh-CN');
    if (a >= 1) return Number(v).toFixed(2);
    return Number(v).toFixed(3);
  }

  /* ==================== 瞬态层（互斥覆盖层） ==================== */
  function renderOverlays() {
    return renderTplForm() + renderChartSettings() + renderExportForm() +
      renderArchive() + renderSnapshotView() + renderTaskDetail() +
      renderSaveStyleForm() + renderTaskDetail();
  }

  function mask(inner, closeAct) {
    return '<div class="qa-mask" data-qa="' + closeAct + '"><div class="qa-modal" onclick="event.stopPropagation()">' +
      inner + '</div></div>';
  }

  /* --- 模板表单：只从当前分析上下文发起，不做空白新建 --- */
  function renderTplForm() {
    if (!st.tplFormOpen || !st.tplDraft) return '';
    var d = st.tplDraft;
    var isEdit = !!st.editingTemplateId;

    /* 查询条件逐项列出（只读）：模板保存的是“打开表单时的全部查询条件”，
       不能只给一行摘要让用户猜存了什么。 */
    var baseDef = d.def || st.def;
    var f = baseDef.filters || {};
    var condRows = [
      ['年度', f.year ? f.year + ' 年' : '全部年度'],
      ['地区', f.regionId ? regionLabel(f.regionId) : '全省'],
      ['癌种', siteSummaryOf(f)],
      ['性别', f.sex && f.sex !== '合计' ? f.sex : '合计'],
      ['年龄组', ageTextOf(f)],
      ['指标模式', modeLabel(currentMode(baseDef))],
      ['指标', (baseDef.metrics || []).map(function (k) { return metricMeta(k).label; }).join('、')],
      ['结果分行', '按癌种分行']
    ];
    var condHtml = '<div class="qa-tpl-cond" data-testid="qa-tpl-cond">' +
      '<div class="qa-h5">查询条件（随模板保存）</div>' +
      '<table class="qa-kv"><tbody>' + condRows.map(function (r) {
        return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    return mask(
      '<div class="qa-mh"><h4>' + (isEdit ? '保存新版本' : '保存为查询模板') + '</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeTplForm">关闭</button></div>' +
      '<div class="qa-mb">' +
        '<label class="qa-field qa-field-block">模板名称 *' +
          '<input class="qa-input" data-qa="tplDraft" data-key="name" value="' + esc(d.name || '') +
          '" placeholder="如：全省肺癌分年龄死亡分析" data-testid="qa-tpl-name"></label>' +
        '<label class="qa-field qa-field-block">用途' +
          '<input class="qa-input" data-qa="tplDraft" data-key="purpose" value="' + esc(d.purpose || '') +
          '" placeholder="如：年度上报 / 例会取数"></label>' +
        condHtml +
        '<div class="qa-grid2">' +
          '<label class="qa-field qa-field-block">排序对象' +
            '<select class="qa-input" data-qa="tplDraft" data-key="sortKey">' +
              sortOptions().map(function (s) {
                return '<option value="' + esc(s.key) + '"' +
                  (normalizeSort(d.sort).key === s.key ? ' selected' : '') + '>' + esc(s.label) + '</option>';
              }).join('') +
            '</select></label>' +
          '<label class="qa-field qa-field-block">排序方向' +
            '<select class="qa-input" data-qa="tplDraft" data-key="sortDir">' +
              '<option value="desc"' + (normalizeSort(d.sort).dir === 'desc' ? ' selected' : '') + '>降序</option>' +
              '<option value="asc"' + (normalizeSort(d.sort).dir === 'asc' ? ' selected' : '') + '>升序</option>' +
            '</select></label>' +
          '<label class="qa-field qa-field-block">结果缓存（分钟）' +
            '<input class="qa-input" type="number" min="0" data-qa="tplDraft" data-key="cacheMin" value="' +
              esc(d.cacheMin == null ? 30 : d.cacheMin) + '"></label>' +
          '<label class="qa-field qa-field-block">启用状态' +
            '<select class="qa-input" data-qa="tplDraft" data-key="enabled">' +
              '<option value="1"' + (d.enabled !== false ? ' selected' : '') + '>启用</option>' +
              '<option value="0"' + (d.enabled === false ? ' selected' : '') + '>停用</option>' +
            '</select></label>' +
        '</div>' +
        '<div class="qa-note">' +
          (isEdit ? '保存后当前版本号 +1，历史版本仍可在分析档案中回滚。' : '保存后在顶部模板选择器中可直接套用。') +
        '</div>' +
      '</div>' +
      '<div class="qa-mf">' +
        '<button type="button" class="qa-btn" data-qa="closeTplForm">取消</button>' +
        '<button type="button" class="qa-btn qa-btn-primary" data-qa="submitTpl" data-testid="qa-tpl-submit">' +
          (isEdit ? '保存新版本' : '保存') + '</button>' +
      '</div>', 'closeTplForm');
  }

  function condText() {
    var f = st.def.filters;
    var parts = [
      f.year ? f.year + ' 年' : '全部年度',
      f.regionId ? regionLabel(f.regionId) : '全省',
      siteSummaryOf(f),
      f.sex && f.sex !== '合计' ? f.sex : '性别合计'
    ];
    if (ageIdsOf(f).length) {
      parts.push('年龄 ' + ageTextOf(f));
    } else {
      parts.push('全年龄');
    }
    return parts.join(' · ') + '；按癌种分行' +
      '；指标：' + st.def.metrics.map(function (k) { return metricMeta(k).label; }).join('、');
  }

  function regionLabel(id) {
    for (var i = 0; i < REGION_OPTIONS.length; i++) if (REGION_OPTIONS[i].id === id) return REGION_OPTIONS[i].name;
    return id;
  }
  function siteLabel(id) {
    for (var i = 0; i < SITE_OPTIONS.length; i++) if (SITE_OPTIONS[i].id === id) return SITE_OPTIONS[i].name;
    return id;
  }
  function dimLabel(k) {
    /* 已删除分组维度；保留此函数仅供旧模板文案兼容，永远返回原键 */
    return k;
  }

  /* --- 图表设置：颜色 / 标签 / 轴 / 图例 + 保存样式 + 图像导出 --- */
  function renderChartSettings() {
    if (!st.chartSettingsOpen) return '';
    var s = st.style;

    /* 逐指标配色：多指标同图时每个指标一条序列，主色只够给单指标用。
       这里按当前已选指标逐个给颜色选择器，改完立刻反映到条形与图例。 */
    var metricList = (st.def.metrics && st.def.metrics.length) ? st.def.metrics : [primaryMetric()];
    var seriesRows = metricList.map(function (k, i) {
      var m = metricMeta(k);
      return '<label class="qa-field qa-field-block">' + esc(m.label) +
        '<span class="qa-color-row">' +
          '<input type="color" class="qa-color" data-qa="seriesColor" data-key="' + esc(k) + '" value="' +
            esc(colorFor(k, i)) + '">' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="resetSeriesColor" data-key="' + esc(k) +
            '" title="恢复默认配色">默认</button>' +
        '</span></label>';
    }).join('');

    return mask(
      '<div class="qa-mh"><h4>图表设置</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeChartSettings">关闭</button></div>' +
      '<div class="qa-mb">' +
        '<div class="qa-grid2">' +
          '<label class="qa-field qa-field-block">主色（单指标时生效）' +
            '<input type="color" class="qa-color" data-qa="style" data-key="color" value="' + esc(s.color || '#2563eb') + '"></label>' +
          '<label class="qa-field qa-field-block">显示数据标签' +
            '<select class="qa-input" data-qa="style" data-key="showLabel">' +
              '<option value="1"' + (s.showLabel ? ' selected' : '') + '>显示</option>' +
              '<option value="0"' + (!s.showLabel ? ' selected' : '') + '>隐藏</option></select></label>' +
          '<label class="qa-field qa-field-block">图例位置' +
            '<select class="qa-input" data-qa="style" data-key="legend">' +
              ['top', 'bottom'].map(function (v) {
                return '<option value="' + v + '"' + (s.legend === v ? ' selected' : '') + '>' + (v === 'top' ? '顶部' : '底部') + '</option>';
              }).join('') + '</select></label>' +
          '<label class="qa-field qa-field-block">X 轴标题' +
            '<input class="qa-input" data-qa="style" data-key="axisX" value="' + esc(s.axisX || '') + '" placeholder="留空则不显示"></label>' +
          '<label class="qa-field qa-field-block">Y 轴标题' +
            '<input class="qa-input" data-qa="style" data-key="axisY" value="' + esc(s.axisY || '') + '" placeholder="留空则用指标名"></label>' +
          '<label class="qa-field qa-field-block">导出倍率' +
            '<select class="qa-input" data-qa="setImgScale">' +
              [1, 2, 3].map(function (v) {
                return '<option value="' + v + '"' + (st.imgScale === v ? ' selected' : '') + '>' + v + 'x</option>';
              }).join('') + '</select></label>' +
        '</div>' +
        /* 逐指标配色：多指标同图时一个指标一条序列，主色只够单指标用 */
        '<div class="qa-h5">各指标颜色</div>' +
        '<div class="qa-grid2 qa-series-colors">' + seriesRows + '</div>' +
        '<div class="qa-note">图像导出为当前图表可见状态的快照，附当前口径文本；数据导出请用结果区的「导出」。</div>' +
        '<div class="qa-inline-btns">' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="exportImage" data-fmt="png">导出 PNG</button>' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="exportImage" data-fmt="svg">导出 SVG</button>' +
        '</div>' +
        /* 保存配置放在设置里：保存的正是这里的类型与显示参数，存完即用，
           不必再回工具条找入口。 */
        '<div class="qa-set-save">' +
          '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="openSaveStyle"' +
            ' data-testid="qa-save-style" title="把当前图表类型与这组显示参数存为可复用配置">' +
            '保存为图表配置</button>' +
          '<span class="qa-hint">保存当前图表类型 + 上面这组显示参数；不含查询条件。' +
            '已存配置可在顶部「分析档案 ▸ 图表配置」中套用。</span>' +
        '</div>' +
      '</div>' +
      '<div class="qa-mf"><button type="button" class="qa-btn qa-btn-primary" data-qa="closeChartSettings">完成</button></div>',
      'closeChartSettings');
  }

  /* --- 导出设置：格式 / 路径 / 可见范围 --- */
  function renderExportForm() {
    if (!st.exportOpen || !st.exportDraft) return '';
    var d = st.exportDraft;
    return mask(
      '<div class="qa-mh"><h4>导出分析结果</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeExport">关闭</button></div>' +
      '<div class="qa-mb">' +
        '<div class="qa-note">来源：' + esc(d.sourceLabel || '') + '<br>口径：' + esc(condText()) + '</div>' +
        '<div class="qa-grid2">' +
          '<label class="qa-field qa-field-block">导出格式' +
            '<select class="qa-input" data-qa="exportDraft" data-key="fmt">' +
              [['csv', 'CSV'], ['xlsx', '表格（XLSX）'], ['pdf', 'PDF']].map(function (o) {
                return '<option value="' + o[0] + '"' + (d.fmt === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
              }).join('') + '</select></label>' +
          '<label class="qa-field qa-field-block">可见范围' +
            '<select class="qa-input" data-qa="exportDraft" data-key="visibility">' +
              '<option value="private"' + (d.visibility === 'private' ? ' selected' : '') + '>仅本人可见</option>' +
            '</select></label>' +
          '<label class="qa-field qa-field-block qa-span2">文件名' +
            '<input class="qa-input" data-qa="exportDraft" data-key="fileName" value="' + esc(d.fileName || '') + '"></label>' +
          '<label class="qa-field qa-field-block qa-span2">存储路径' +
            '<input class="qa-input" data-qa="exportDraft" data-key="path" value="' + esc(d.path || '') +
            '" placeholder="默认下载目录"></label>' +
        '</div>' +
        '<div class="qa-note">原型说明：文件在前端生成并触发浏览器下载；存储路径仅作任务记录，不写入服务器。' +
          '可见范围当前仅支持“仅本人可见”，组织级共享需沿用现有权限配置。</div>' +
      '</div>' +
      '<div class="qa-mf">' +
        '<button type="button" class="qa-btn" data-qa="closeExport">取消</button>' +
        '<button type="button" class="qa-btn qa-btn-primary" data-qa="submitExport" data-testid="qa-export-submit">创建导出任务</button>' +
      '</div>', 'closeExport');
  }

  /* --- 分析档案：模板 / 快照 / 图表配置 / 导出任务 --- */
  function renderArchive() {
    if (!st.archiveOpen) return '';
    var tabs = [
      { k: 'tpl', l: '模板' }, { k: 'snap', l: '快照' },
      { k: 'chart', l: '图表配置' }, { k: 'task', l: '导出任务' }
    ].map(function (t) {
      return '<button type="button" class="qa-seg-btn' + (st.archiveTab === t.k ? ' on' : '') +
        '" data-qa="archiveTab" data-key="' + t.k + '">' + t.l + '</button>';
    }).join('');

    /* 检索区只保留一行：分区页签 + 通用关键字 + 计数。
       快照区额外提供“ID 检索”，但不再重复放一个通用关键字框——
       两者都能搜 ID，同时出现会让用户不知道该填哪个。 */
    var showKw = st.archiveTab !== 'snap';
    return '<div class="qa-mask" data-qa="closeArchive"><div class="qa-drawer" onclick="event.stopPropagation()">' +
      '<div class="qa-mh"><h4>分析档案</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeArchive" data-testid="qa-archive-close">关闭</button></div>' +
      '<div class="qa-dfilters">' +
        '<div class="qa-seg">' + tabs + '</div>' +
        (showKw
          ? '<input class="qa-input qa-kw" data-qa="archiveKeyword" value="' + esc(archKw()) +
            '" placeholder="关键字：名称 / 用途 / 口径" data-testid="qa-archive-kw">'
          : '') +
        '<span class="qa-count">共 ' + archiveList().length + ' 条</span>' +
      '</div>' +
      archiveFilterBar() +
      '<div class="qa-dbody">' + archiveBody() + '</div>' +
      '</div></div>';
  }

  /* 档案检索：共用关键字 + 各对象类型的结构化条件。
     需求原文是「按查询ID、时间等条件查询快照结果」——光一个模糊框不算满足，
     必须有独立的查询ID字段与时间起止。 */
  /* 分区级检索状态读写（关键字与结构化条件都按分区隔离） */
  function archKw(tab) {
    return ((st.archiveKeywordMap || {})[tab || st.archiveTab]) || '';
  }
  function setArchKw(v, tab) {
    if (!st.archiveKeywordMap) st.archiveKeywordMap = {};
    st.archiveKeywordMap[tab || st.archiveTab] = v;
    st.archiveKeyword = v;   /* 兼容外部读取 */
  }
  function archFilter(tab) {
    return ((st.archiveFilterMap || {})[tab || st.archiveTab]) || {};
  }
  function setArchFilter(patch, tab) {
    var t = tab || st.archiveTab;
    if (!st.archiveFilterMap) st.archiveFilterMap = {};
    st.archiveFilterMap[t] = Object.assign({}, st.archiveFilterMap[t] || {}, patch || {});
    st.archiveFilter = st.archiveFilterMap[t];   /* 兼容外部读取 */
    return st.archiveFilterMap[t];
  }

  function archiveList() {
    /* 关键字与结构化条件按分区隔离：不同分区的字段含义不同
       （快照的 queryId 与任务的 queryId 同名但语义不同，状态/格式字段也不通用），
       共用一份会让“切过去还是 0 条”。这里以当前分区为键各存一份。 */
    var tab = st.archiveTab;
    var kw = String(archKw(tab)).trim().toLowerCase();
    var hit = function () {
      if (!kw) return true;
      for (var i = 0; i < arguments.length; i++) {
        if (String(arguments[i] || '').toLowerCase().indexOf(kw) >= 0) return true;
      }
      return false;
    };
    var f = archFilter(tab);
    /* 时间范围：只比日期部分，避免用户选了当天却因时分秒被排除 */
    function inRange(ts, from, to) {
      var d = String(ts || '').slice(0, 10);
      if (!d) return !(from || to);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    }
    /* 单框 ID 检索：一个值同时匹配多个 ID 字段（OR），
       用户不必先判断“手里这串是快照ID还是查询ID” */
    function idHit() {
      if (!f.id) return true;
      var q = String(f.id).toLowerCase().trim();
      for (var i = 0; i < arguments.length; i++) {
        if (String(arguments[i] || '').toLowerCase().indexOf(q) >= 0) return true;
      }
      return false;
    }

    if (st.archiveTab === 'tpl') {
      return load(LS.tpl).filter(function (t) {
        if (!hit(t.name, t.purpose, t.id, t.createdAt, t.updatedAt)) return false;
        if (f.enabled && String(t.enabled === false) !== f.enabled) return false;
        if (!inRange(t.updatedAt || t.createdAt, f.from, f.to)) return false;
        return true;
      });
    }

    if (st.archiveTab === 'snap') {
      return load(LS.snap).filter(function (s) {
        if (!idHit(s.id, s.queryId, s.templateId)) return false;
        if (!inRange(s.generatedAt, f.from, f.to)) return false;
        return hit(s.id, s.queryId, s.name, s.scopeText, s.dataVersion);
      });
    }

    if (st.archiveTab === 'chart') {
      return load(LS.chart).filter(function (c) {
        if (!hit(c.name, c.id, c.type)) return false;
        if (f.chartType && c.type !== f.chartType) return false;
        if (!inRange(c.updatedAt, f.from, f.to)) return false;
        return true;
      });
    }

    /* 导出任务：ID（任务ID/查询ID/来源ID）、状态、格式、时间 */
    return load(LS.task).filter(function (t) {
      if (!idHit(t.id, t.queryId, t.sourceId)) return false;
      if (f.status && t.status !== f.status) return false;
      if (f.fmt && t.fmt !== f.fmt) return false;
      if (!inRange(t.createdAt, f.from, f.to)) return false;
      return hit(t.id, t.sourceId, t.sourceLabel, t.fmt, t.queryId, t.createdAt);
    });
  }

  /* 各分区的结构化筛选条（渲染在检索框下方）
     设计取舍（2026-12-02 按反馈修正）：ID 类条件合并为一个「ID 检索」框。
     理由：用户手上通常只有一个 ID（任务ID/快照ID/查询ID 之一），
     开三个框要求他先判断“这是哪种 ID、该填哪个框”属于设计过度；
     且三框是 AND 关系，填错框就得到 0 条，反而更容易出错。
     合并后一次输入同时匹配该分区的全部 ID 字段（OR），符合“手里有串号想找回记录”的真实动作。 */
  function archiveFilterBar() {
    var f = archFilter();
    var bar = '';

    if (st.archiveTab === 'snap') {
      bar =
        '<label class="qa-field">ID 检索' +
          '<input class="qa-input qa-input-md" data-qa="archiveFilter" data-key="id" value="' +
            esc(f.id || '') + '" placeholder="快照ID / 查询ID / 模板ID" data-testid="qa-f-id"></label>' +
        '<label class="qa-field">生成时间<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="from" value="' +
          esc(f.from || '') + '" data-testid="qa-f-from"><span class="qa-tilde">~</span>' +
          '<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="to" value="' +
          esc(f.to || '') + '" data-testid="qa-f-to"></label>';
    } else if (st.archiveTab === 'task') {
      bar =
        '<label class="qa-field">ID 检索' +
          '<input class="qa-input qa-input-md" data-qa="archiveFilter" data-key="id" value="' +
            esc(f.id || '') + '" placeholder="任务ID / 查询ID / 来源" data-testid="qa-f-id"></label>' +
        '<label class="qa-field">状态<select class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="status">' +
          '<option value="">全部</option>' +
          '<option value="done"' + (f.status === 'done' ? ' selected' : '') + '>已完成</option>' +
          '<option value="pending"' + (f.status === 'pending' ? ' selected' : '') + '>生成中</option>' +
        '</select></label>' +
        '<label class="qa-field">格式<select class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="fmt">' +
          '<option value="">全部</option>' +
          ['csv', 'xlsx', 'pdf'].map(function (v) {
            return '<option value="' + v + '"' + (f.fmt === v ? ' selected' : '') + '>' + v.toUpperCase() + '</option>';
          }).join('') +
        '</select></label>' +
        '<label class="qa-field">创建时间<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="from" value="' +
          esc(f.from || '') + '"><span class="qa-tilde">~</span>' +
          '<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="to" value="' +
          esc(f.to || '') + '"></label>';
    } else if (st.archiveTab === 'tpl') {
      bar =
        '<label class="qa-field">状态<select class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="enabled">' +
          '<option value="">全部</option>' +
          '<option value="false"' + (f.enabled === 'false' ? ' selected' : '') + '>启用</option>' +
          '<option value="true"' + (f.enabled === 'true' ? ' selected' : '') + '>停用</option>' +
        '</select></label>' +
        '<label class="qa-field">更新时间<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="from" value="' +
          esc(f.from || '') + '"><span class="qa-tilde">~</span>' +
          '<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="to" value="' +
          esc(f.to || '') + '"></label>';
    } else {
      bar =
        '<label class="qa-field">图表类型<select class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="chartType">' +
          '<option value="">全部</option>' +
          [['bar', '柱状图'], ['line', '折线图'], ['heat', '热力图']].map(function (o) {
            return '<option value="' + o[0] + '"' + (f.chartType === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') +
        '</select></label>' +
        '<label class="qa-field">更新时间<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="from" value="' +
          esc(f.from || '') + '"><span class="qa-tilde">~</span>' +
          '<input type="date" class="qa-input qa-input-sm" data-qa="archiveFilter" data-key="to" value="' +
          esc(f.to || '') + '"></label>';
    }

    var hasAny = Object.keys(f).some(function (k) { return f[k]; });
    return '<div class="qa-afilters">' + bar +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="archiveFilterReset"' + (hasAny ? '' : ' disabled') + '>清空条件</button>' +
    '</div>';
  }

  function archiveBody() {
    var list = archiveList();
    /* 空态也要说明规则：用户第一次进任务区时，
       最需要知道的就是“多大的数据会转异步、在哪看进度”。 */
    if (!list.length) {
      if (st.archiveTab === 'task') {
        return '<div class="qa-task-rule">超过 ' + ASYNC_ROWS + ' 行走异步生成（带「异步」标记，可看进度、可取消）；' +
          '下载前校验可见范围，成功计数 +1；创建/完成/下载/拒绝/取消均记入审计事件与操作日志。</div>' +
          '<div class="qa-empty">暂无导出任务</div>';
      }
      return '<div class="qa-empty">没有符合条件的记录</div>';
    }
    if (st.archiveTab === 'tpl') return archiveTpl(list);
    if (st.archiveTab === 'snap') return archiveSnap(list);
    if (st.archiveTab === 'chart') return archiveChart(list);
    return archiveTask(list);
  }

  function archiveTpl(list) {
    var rows = list.map(function (t) {
      var verBtns = (t.versions || []).map(function (v, i) {
        return '<button type="button" class="qa-btn qa-btn-xs" data-qa="rollbackTpl" data-id="' + esc(t.id) +
          '" data-idx="' + i + '" title="回滚到 v' + v.no + '">v' + v.no + '</button>';
      }).join(' ');
      return '<tr>' +
        '<td class="qa-mono">' + esc(t.id) + '</td>' +
        '<td>' + esc(t.name) + (t.enabled === false ? ' <span class="qa-tag">停用</span>' : '') + '</td>' +
        '<td>' + esc(t.purpose || '-') + '</td>' +
        '<td>v' + (t.currentVersion || 1) + '</td>' +
        '<td>' + (t.cacheMin || 0) + ' 分钟</td>' +
        '<td class="qa-mono">' + esc(t.updatedAt || '') + '</td>' +
        '<td class="qa-ops">' +
          '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="useTpl" data-id="' + esc(t.id) + '">用此模板分析</button>' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="toggleTpl" data-id="' + esc(t.id) + '">' +
            (t.enabled === false ? '启用' : '停用') + '</button>' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="exportTpl" data-id="' + esc(t.id) +
            '" data-fmt="json" title="完整定义与版本历史，供系统间共享">导出JSON</button>' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="exportTpl" data-id="' + esc(t.id) +
            '" data-fmt="csv" title="定义摘要表，供人工评审">导出表格</button>' +
          '<button type="button" class="qa-btn qa-btn-xs qa-danger" data-qa="delTpl" data-id="' + esc(t.id) + '">删除</button>' +
        '</td>' +
      '</tr>' +
      (verBtns ? '<tr class="qa-sub"><td colspan="7">' +
        '<span class="qa-flabel">历史版本</span> ' + verBtns + '</td></tr>' : '');
    }).join('');
    return '<table class="qa-table"><thead><tr>' +
      '<th>模板ID</th><th>名称</th><th>用途</th><th>当前版本</th><th>缓存</th><th>更新时间</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="qa-note">模板创建与修改在工作区完成（保存为模板 / 保存新版本）。回滚不删除历史版本。</div>';
  }

  function archiveSnap(list) {
    var rows = list.map(function (s) {
      return '<tr>' +
        '<td class="qa-mono">' + esc(s.id) + '</td>' +
        '<td>' + esc(s.name || '-') + '</td>' +
        '<td class="qa-mono">' + esc(s.queryId || '-') + '</td>' +
        '<td>' + esc(s.generatedAt || '') + '</td>' +
        '<td>' + (s.rowCount || 0) + ' 行</td>' +
        '<td class="qa-scope" title="' + esc(s.scopeText || '') + '">' + esc(String(s.scopeText || '').slice(0, 40)) + '</td>' +
        '<td class="qa-ops">' +
          '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="openSnap" data-id="' + esc(s.id) + '">查看</button>' +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="exportSnap" data-id="' + esc(s.id) + '">导出</button>' +
        '</td></tr>';
    }).join('');
    return '<table class="qa-table"><thead><tr>' +
      '<th>快照ID</th><th>名称</th><th>查询ID</th><th>生成时间</th><th>行数</th><th>口径</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function archiveChart(list) {
    var rows = list.map(function (c) {
      return '<tr>' +
        '<td class="qa-mono">' + esc(c.id) + '</td>' +
        '<td>' + esc(c.name) + '</td>' +
        '<td>' + esc(({ bar: '柱状图', line: '折线图', heat: '热力图' })[c.type] || c.type) + '</td>' +
        '<td><span class="qa-swatch" style="background:' + esc((c.style || {}).color || '#2563eb') + '"></span></td>' +
        '<td class="qa-mono">' + esc(c.updatedAt || '') + '</td>' +
        '<td class="qa-ops">' +
          '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="applyChart" data-id="' + esc(c.id) + '">应用样式</button>' +
          '<button type="button" class="qa-btn qa-btn-xs qa-danger" data-qa="delChart" data-id="' + esc(c.id) + '">删除</button>' +
        '</td></tr>';
    }).join('');
    return '<table class="qa-table"><thead><tr>' +
      '<th>配置ID</th><th>名称</th><th>图表类型</th><th>主色</th><th>更新时间</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="qa-note">图表配置只保存呈现参数，不改变查询条件；编辑通过“应用样式 → 图表设置 → 保存配置”完成。</div>';
  }

  function archiveTask(list) {
    var rows = list.map(function (t) {
      var status;
      if (t.status === 'done') status = '<span class="qa-tag qa-tag-ok">已完成</span>';
      else if (t.status === 'cancelled') status = '<span class="qa-tag">已取消</span>';
      else if (t.status === 'failed') status = '<span class="qa-tag qa-tag-warn">失败</span>';
      else {
        /* 生成中要能看出进度，而不是只显示三个点 */
        var p = Math.max(0, Math.min(99, Number(t.progress) || 0));
        status = '<span class="qa-tag qa-tag-warn">生成中 ' + p + '%</span>' +
          '<div class="qa-progress" title="异步生成进度"><i style="width:' + p + '%"></i></div>';
      }

      /* 异步标识：让用户知道这个大文件走了后台生成，不是卡住了 */
      var asyncTag = t.async
        ? '<span class="qa-tag qa-tag-async" title="超过 ' + ASYNC_ROWS + ' 行，后台异步生成">异步</span>'
        : '';

      var dl = t.status === 'done'
        ? '<button type="button" class="qa-btn qa-btn-xs qa-btn-primary" data-qa="downloadTask" data-id="' + esc(t.id) +
          '" data-testid="qa-dl-' + esc(t.id) + '">下载（' + (t.downloads || 0) + '）</button>'
        : (t.status === 'pending'
          ? '<button type="button" class="qa-btn qa-btn-xs" data-qa="cancelTask" data-id="' + esc(t.id) + '">取消</button>'
          : '<span class="qa-hint">—</span>');

      /* 审计摘要：一眼看出这条任务有没有被拒过、下载过几次 */
      var denied = (t.events || []).filter(function (e) { return e.action === '下载被拒绝'; }).length;
      var audit = '<span class="qa-tag' + (denied ? ' qa-tag-warn' : '') + '">' +
        (denied ? '拒绝 ' + denied : '无拒绝') + '</span>' +
        '<span class="qa-tag">事件 ' + (t.events || []).length + '</span>';

      return '<tr>' +
        '<td class="qa-mono">' + esc(t.id) + '</td>' +
        '<td>' + esc(t.sourceLabel || '-') + asyncTag + '</td>' +
        '<td>' + esc((t.fmt || '').toUpperCase()) + '</td>' +
        '<td>' + status + '</td>' +
        '<td>' + (t.downloads || 0) + '</td>' +
        '<td>' + audit + '</td>' +
        '<td class="qa-mono">' + esc(t.createdAt || '') + '</td>' +
        '<td class="qa-ops">' + dl +
          '<button type="button" class="qa-btn qa-btn-xs" data-qa="taskDetail" data-id="' + esc(t.id) + '">详情</button>' +
        '</td></tr>';
    }).join('');
    return '<table class="qa-table"><thead><tr>' +
      '<th>任务ID</th><th>来源</th><th>格式</th><th>状态</th><th>下载次数</th><th>审计</th><th>创建时间</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="qa-note">超过 ' + ASYNC_ROWS + ' 行走异步生成（带「异步」标记，可看进度、可取消）；' +
      '下载前校验可见范围，成功计数 +1；创建/完成/下载/拒绝/取消均记入审计事件与操作日志。</div>';
  }

  /* --- 快照只读条 --- */
  function renderSnapshotView() {
    if (!st.snapshot) return '';
    var s = st.snapshot;
    return '<div class="qa-snap-strip">' +
      '<span class="qa-tag qa-tag-view">只读快照 ' + esc(s.id) + '</span>' +
      '<span>查询ID ' + esc(s.queryId || '-') + '</span>' +
      '<span>生成于 ' + esc(s.generatedAt || '') + '</span>' +
      '<span>数据版本 ' + esc(s.dataVersion || '') + '</span>' +
      '<button type="button" class="qa-btn qa-btn-xs" data-qa="exitSnapshot">退出快照</button>' +
    '</div>';
  }

  /* --- 任务详情（含审计事件） ---
     审计不是“有张表就算”，要能回答：谁创建、谁下载了几次、有没有被拒、有没有被取消。
     因此事件按类型着色，并在顶部给出结论式摘要。 */
  var EVENT_TONE = {
    '创建导出任务': '',
    '生成完成': 'qa-tag-ok',
    '下载成功': 'qa-tag-ok',
    '下载被拒绝': 'qa-tag-warn',
    '取消任务': 'qa-tag'
  };

  function renderTaskDetail() {
    if (!st.taskDetailId) return '';
    var t = findById(load(LS.task), st.taskDetailId);
    if (!t) return '';

    var evs = t.events || [];
    var denied = evs.filter(function (e) { return e.action === '下载被拒绝'; }).length;
    var succ = evs.filter(function (e) { return e.action === '下载成功'; }).length;
    var cancelled = evs.some(function (e) { return e.action === '取消任务'; });

    var events = evs.map(function (e) {
      return '<tr><td class="qa-mono">' + esc(e.time) + '</td>' +
        '<td>' + esc(e.actor) + '</td>' +
        '<td><span class="qa-tag ' + (EVENT_TONE[e.action] || '') + '">' + esc(e.action) + '</span></td>' +
        '<td>' + esc(e.note || '') + '</td></tr>';
    }).join('');

    var stTxt = t.status === 'done' ? '已完成'
      : t.status === 'cancelled' ? '已取消'
        : t.status === 'failed' ? '失败' : ('生成中 ' + (t.progress || 0) + '%');

    return mask(
      '<div class="qa-mh"><h4>导出任务详情</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeTaskDetail">关闭</button></div>' +
      '<div class="qa-mb">' +
        /* 审计结论：不用逐行读完事件就能判断这条任务是否安全 */
        '<div class="qa-audit-summary" data-testid="qa-audit-summary">' +
          '创建人 <b>' + esc(t.owner || '-') + '</b> · ' +
          '成功下载 <b>' + succ + '</b> 次 · ' +
          '越权被拒 <b class="' + (denied ? 'qa-danger' : '') + '">' + denied + '</b> 次' +
          (cancelled ? ' · <b>已取消</b>' : '') +
        '</div>' +
        '<table class="qa-kv">' +
          '<tr><th>任务ID</th><td class="qa-mono">' + esc(t.id) + '</td></tr>' +
          '<tr><th>来源</th><td>' + esc(t.sourceLabel || '-') +
            (t.async ? ' <span class="qa-tag qa-tag-async">异步（&gt;' + ASYNC_ROWS + ' 行）</span>' : '') + '</td></tr>' +
          '<tr><th>查询ID</th><td class="qa-mono">' + esc(t.queryId || '-') + '</td></tr>' +
          '<tr><th>格式</th><td>' + esc((t.fmt || '').toUpperCase()) + '</td></tr>' +
          '<tr><th>数据量</th><td>' + (t.rowCount || 0) + ' 行</td></tr>' +
          '<tr><th>存储路径</th><td>' + esc(t.path || '默认下载目录') + '</td></tr>' +
          '<tr><th>可见范围</th><td>' + (t.visibility === 'private' ? '仅本人可见' : esc(t.visibility || '')) + '</td></tr>' +
          '<tr><th>状态</th><td>' + esc(stTxt) + '</td></tr>' +
          '<tr><th>下载次数</th><td>' + (t.downloads || 0) + '</td></tr>' +
          '<tr><th>创建时间</th><td>' + esc(t.createdAt || '') + '</td></tr>' +
          '<tr><th>完成时间</th><td>' + esc(t.completedAt || '-') + '</td></tr>' +
        '</table>' +
        '<h5 class="qa-h5">审计事件（' + evs.length + '）</h5>' +
        (events ? '<table class="qa-table"><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>说明</th></tr></thead><tbody>' +
          events + '</tbody></table>' : '<div class="qa-empty">暂无事件</div>') +
      '</div>' +
      '<div class="qa-mf"><button type="button" class="qa-btn" data-qa="closeTaskDetail">关闭</button></div>',
      'closeTaskDetail');
  }

  /* 已存图表配置不再有独立浮层：查看/套用在「分析档案 ▸ 图表配置」里完成，
     那里能按名称、类型、更新时间检索，比工具条弹窗更全。 */

  /* --- 保存图表配置：只问名称 --- */
  function renderSaveStyleForm() {
    if (!st.saveStyleOpen) return '';
    return mask(
      '<div class="qa-mh"><h4>保存图表配置</h4>' +
        '<button type="button" class="qa-btn qa-btn-xs" data-qa="closeSaveStyle">关闭</button></div>' +
      '<div class="qa-mb">' +
        '<label class="qa-field qa-field-block">配置名称 *' +
          '<input class="qa-input" data-qa="styleName" value="' + esc(st.styleName || '') +
          '" placeholder="如：蓝色简洁风格" data-testid="qa-style-name"></label>' +
        '<div class="qa-note">保存内容：图表类型（' +
          esc(({ bar: '柱状图', line: '折线图', heat: '热力图' })[st.chartType] || st.chartType) +
          '）+ 主色 ' + esc((st.style || {}).color || '') +
          ' + 数据标签' + ((st.style || {}).showLabel ? '显示' : '隐藏') +
          ' + 图例' + ((st.style || {}).legend === 'bottom' ? '底部' : '顶部') +
          '。<br>不包含查询条件；保存后可在「分析档案 ▸ 图表配置」中套用或检索。</div>' +
      '</div>' +
      '<div class="qa-mf">' +
        '<button type="button" class="qa-btn" data-qa="closeSaveStyle">取消</button>' +
        '<button type="button" class="qa-btn qa-btn-primary" data-qa="submitStyle">保存</button>' +
      '</div>', 'closeSaveStyle');
  }

  /* ==================== 动作：定义与状态 ==================== */
  /* 癌种选择：统一从 filters 取（兼容旧的单选 siteId） */
  function siteIdsOf(f) {
    f = f || st.def.filters;
    if (Array.isArray(f.siteIds)) return f.siteIds.filter(Boolean);
    return f.siteId ? [f.siteId] : [];
  }
  function siteNameOf(id) {
    for (var i = 0; i < SITE_OPTIONS.length; i++) if (SITE_OPTIONS[i].id === id) return SITE_OPTIONS[i].name;
    return id || '全部癌种';
  }
  function siteSummaryOf(f) {
    var ids = siteIdsOf(f);
    if (!ids.length || ids.indexOf('ALL') >= 0) return '全部癌种';
    return ids.length === 1 ? siteNameOf(ids[0]) : siteNameOf(ids[0]) + ' 等 ' + ids.length + ' 项';
  }

  /* 标签式多选按钮内容：最多显示两项，其余折叠为 +N；每项带 × 可单独移除。
     「全部」态也带 ×，但删除后仍是全部（等同重置该维度），与参考图一致。 */
  function selChips(labels, allLabel, removeAct, allRemoveId) {
    if (!labels.length) {
      return '<span class="qa-sel-chip qa-sel-all">' + esc(allLabel) +
        '<span class="qa-sel-x" data-qa="' + removeAct + '" data-id="' + esc(allRemoveId) + '" title="重置">×</span></span>';
    }
    var shown = labels.slice(0, 2).map(function (it) {
      return '<span class="qa-sel-chip">' + esc(it.label) +
        '<span class="qa-sel-x" data-qa="' + removeAct + '" data-id="' + esc(it.id) + '" title="移除">×</span></span>';
    }).join('');
    var more = labels.length > 2 ? '<span class="qa-sel-more">+' + (labels.length - 2) + '</span>' : '';
    return shown + more;
  }

  /* 年龄口径统一描述：ageIds 优先（可非连续），否则用起止端点 */
  function ageIdsOf(f) {
    f = f || st.def.filters;
    if (Array.isArray(f.ageIds) && f.ageIds.length) {
      return f.ageIds.filter(function (i) { return i >= 0 && i < AGE_LABELS.length; }).map(Number)
        .sort(function (a, b) { return a - b; });
    }
    var hasRange = (f.ageFrom !== '' && f.ageFrom != null) || (f.ageTo !== '' && f.ageTo != null);
    if (!hasRange) return [];
    var a0 = Number(f.ageFrom === '' || f.ageFrom == null ? 0 : f.ageFrom);
    var a1 = Number(f.ageTo === '' || f.ageTo == null ? AGE_LABELS.length - 1 : f.ageTo);
    var out = [];
    for (var i = Math.min(a0, a1); i <= Math.max(a0, a1); i++) out.push(i);
    return out;
  }
  function ageTextOf(f) {
    var ids = ageIdsOf(f);
    if (!ids.length) return '全年龄';
    if (ids.length === 1) return AGE_LABELS[ids[0]] + '岁';
    if (ids.length === 2) return AGE_LABELS[ids[0]] + '岁、' + AGE_LABELS[ids[1]] + '岁';
    return AGE_LABELS[ids[0]] + '岁 等 ' + ids.length + ' 组';
  }

  function applyDef(patch, opts) {
    opts = opts || {};
    st.def = Object.assign({}, st.def, patch || {});
    /* 指标数/率互斥：任何来源（模板、快照、外部调用）进来的混合指标都在这里收口 */
    st.def.metrics = normalizeMetrics(st.def.metrics);
    /* 分组或指标变了，原排序键可能已不存在（比如取消年度分组后仍按「统计年度」排）
       → 立即归一到当前有效选项，避免表头看不出按什么排、模板存下无效键。 */
    st.def.sort = normalizeSort(st.def.sort);
    if (opts.requery !== false) {
      st.stale = false;
      runQuery({ force: opts.force !== false });
    }
    repaint();
  }

  function setFilter(key, value) {
    var filters = Object.assign({}, st.def.filters);
    filters[key] = value;
    /* 直接改起止端点时清空多选年龄列表，避免两套字段同时生效 */
    if (key === 'ageFrom' || key === 'ageTo') filters.ageIds = [];
    /* 年龄区间两端都选时才生效；只选一端时另一端取默认端点，避免空区间 */
    if (key === 'ageFrom' || key === 'ageTo') {
      if (value === '' && filters.ageFrom === '' && filters.ageTo === '') {
        /* 两端都清空 = 全年龄 */
      } else {
        if (filters.ageFrom === '' || filters.ageFrom == null) filters.ageFrom = 0;
        if (filters.ageTo === '' || filters.ageTo == null) filters.ageTo = AGE_LABELS.length - 1;
        if (Number(filters.ageFrom) > Number(filters.ageTo)) {
          if (key === 'ageFrom') filters.ageTo = filters.ageFrom;
          else filters.ageFrom = filters.ageTo;
        }
      }
    }
    applyDef({ filters: filters }, { force: true });
  }

  function toggleInArray(arr, key) {
    var out = arr.slice();
    var i = out.indexOf(key);
    if (i >= 0) { if (out.length > 1) out.splice(i, 1); }
    else out.push(key);
    return out;
  }

  function toggleMetric(key) {
    /* 只允许勾当前类内的指标：跨类点击等于切换模式，由 setMetricMode 负责 */
    if (modeOf(metricMeta(key).kind) !== currentMode()) { setMetricMode(modeOf(metricMeta(key).kind)); return; }
    var metrics = toggleInArray(st.def.metrics, key);
    applyDef({ metrics: metrics }, { force: false });
  }

  /* 切换「数 / 率」：换类时把该类默认指标全选上，
     否则会出现“切到率类但一个指标都没勾”的空状态。 */
  function setMetricMode(mode) {
    if (!metricsOfMode(mode).length) return;
    var sameMode = currentMode() === mode;
    var next = sameMode ? st.def.metrics : metricsOfMode(mode);
    if (!sameMode) {
      /* 默认只勾前两个，避免一上来画四五条线 */
      next = next.slice(0, 2);
    }
    /* 排序键可能指向被换掉的指标，先归一 */
    var sort = normalizeSort(st.def.sort, { metrics: next });
    applyDef({ metrics: next, sort: sort }, { force: true });
  }

  function pickTemplate(id) {
    if (!id) {
      st.activeTemplateId = '';
      st.editingTemplateId = '';
      st.snapshot = null; st.snapshotId = '';
      st.def = defaultDef();
      st.hidden = {};
      st.chartType = 'bar';
      st.style = clone(st.def.chart);
      runQuery({ force: true });
      repaint();
      return;
    }
    var t = findById(load(LS.tpl), id);
    if (!t) { toast('模板不存在', 'error'); return; }
    if (t.enabled === false) { toast('该模板已停用，可在分析档案中启用', 'error'); return; }
    st.activeTemplateId = t.id;
    st.editingTemplateId = '';
    st.snapshot = null; st.snapshotId = '';
    st.def = clone(t.def || defaultDef());
    st.def.metrics = normalizeMetrics(st.def.metrics);  /* 旧模板可能混着数与率 */
    st.def.sort = normalizeSort(st.def.sort, st.def);   /* 兼容旧模板的 metric/dim/time 键 */
    st.hidden = {};
    st.chartType = (t.def && t.def.chart && t.def.chart.type) || 'bar';
    st.style = clone((t.def && t.def.chart) || defaultDef().chart);
    setTplLastUsed(t.id);
    runQuery({ force: true });
    repaint();
    toast('已套用模板：' + t.name);
  }

  function setTplLastUsed(id) {
    upsert(LS.tpl, id, { lastUsedAt: nowStamp() });
  }

  /* ==================== 动作：模板 ==================== */
  function openTplForm() {
    var t = st.activeTemplateId ? findById(load(LS.tpl), st.activeTemplateId) : null;
    st.tplDraft = {
      name: t ? t.name || '' : '',
      purpose: t ? t.purpose || '' : '',
      sortKey: normalizeSort(st.def.sort).key,
      sortDir: normalizeSort(st.def.sort).dir,
      cacheMin: st.def.cacheMin,
      enabled: true,
      /* 打开表单时固化查询条件：表单展示与保存内容一致 */
      def: clone(st.def)
    };
    st.tplFormOpen = true;
    repaint();
  }

  /* 编辑已有模板：进入编辑态，基于当前条件保存新版本 */
  function editTemplate() {
    if (!st.activeTemplateId) { toast('请先选择一个模板', 'error'); return; }
    st.editingTemplateId = st.activeTemplateId;
    openTplForm();
  }

  function submitTpl() {
    var d = st.tplDraft || {};
    var name = String(d.name || '').trim();
    if (!name) { toast('请填写模板名称', 'error'); return; }

    /* 保存“打开表单时确定的条件”，而不是提交瞬间的工作区状态；
       表单显示的条件与实际保存的条件必须一致。 */
    var def = clone(d.def || st.def);
    def.sort = normalizeSort({ key: d.sortKey, dir: d.sortDir }, def);
    def.cacheMin = Number(d.cacheMin);
    if (!isFinite(def.cacheMin) || def.cacheMin < 0) def.cacheMin = 0;
    def.filters = Object.assign({}, def.filters, {});
    def.enabled = d.enabled !== false && d.enabled !== '0';

    if (st.editingTemplateId) {
      var t = findById(load(LS.tpl), st.editingTemplateId);
      if (!t) { toast('模板不存在', 'error'); return; }
      var versions = (t.versions || []).slice();
      versions.push({ no: (t.currentVersion || 1) + 1, at: nowStamp(), def: clone(def), note: '保存新版本' });
      upsert(LS.tpl, t.id, {
        name: name, purpose: d.purpose || '', def: def, cacheMin: def.cacheMin,
        enabled: def.enabled, versions: versions,
        currentVersion: (t.currentVersion || 1) + 1, updatedAt: nowStamp()
      });
      st.def = def;
      st.editingTemplateId = '';
      st.activeTemplateId = t.id;
      toast('已保存新版本 v' + ((t.currentVersion || 1) + 1));
      logOp('修改模板', { rows: (st.result && st.result.rows || []).length, queryId: st.queryId });
    } else {
      var item = {
        id: uid('QAT'),
        name: name,
        purpose: d.purpose || '',
        def: def,
        cacheMin: def.cacheMin,
        enabled: def.enabled,
        currentVersion: 1,
        versions: [{ no: 1, at: nowStamp(), def: clone(def), note: '创建' }],
        owner: currentUser(),
        createdAt: nowStamp(),
        updatedAt: nowStamp(),
        lastUsedAt: ''
      };
      insert(LS.tpl, item);
      st.def = def;
      st.activeTemplateId = item.id;
      toast('已保存为模板：' + name);
      logOp('保存模板', { rows: (st.result && st.result.rows || []).length, queryId: st.queryId });
    }
    st.tplFormOpen = false;
    st.tplDraft = null;
    runQuery({ force: true });
    repaint();
  }

  function toggleTpl(id) {
    var t = findById(load(LS.tpl), id);
    if (!t) return;
    var next = t.enabled === false;
    upsert(LS.tpl, id, { enabled: next, updatedAt: nowStamp() });
    if (!next && st.activeTemplateId === id) {
      st.activeTemplateId = '';
      toast('模板已停用，已切换为临时分析');
    } else {
      toast(next ? '模板已启用' : '模板已停用');
    }
    logOp(next ? '启用模板' : '停用模板', {});
    repaint();
  }

  function rollbackTpl(id, idx) {
    var t = findById(load(LS.tpl), id);
    if (!t || !t.versions || !t.versions[idx]) return;
    var v = t.versions[idx];
    var versions = (t.versions || []).slice();
    versions.push({ no: (t.currentVersion || 1) + 1, at: nowStamp(), def: clone(v.def), note: '回滚自 v' + v.no });
    upsert(LS.tpl, id, {
      def: clone(v.def), cacheMin: v.def.cacheMin,
      versions: versions, currentVersion: (t.currentVersion || 1) + 1, updatedAt: nowStamp()
    });
    if (st.activeTemplateId === id) {
      st.def = clone(v.def);
      runQuery({ force: true });
    }
    toast('已回滚到 v' + v.no + ' 的内容（记录为 v' + ((t.currentVersion || 1) + 1) + '）');
    logOp('回滚模板', {});
    repaint();
  }

  function delTpl(id) {
    var t = findById(load(LS.tpl), id);
    if (!t) return;
    if (typeof window.showConfirm !== 'function') {
      remove(LS.tpl, id);
      if (st.activeTemplateId === id) st.activeTemplateId = '';
      toast('模板已删除');
      repaint();
      return;
    }
    window.showConfirm('删除模板', '确定删除模板「' + t.name + '」？历史版本将一并删除，已保存的快照不受影响。', function () {
      remove(LS.tpl, id);
      if (st.activeTemplateId === id) { st.activeTemplateId = ''; st.def = defaultDef(); }
      toast('模板已删除');
      logOp('删除模板', {});
      repaint();
    });
  }

  function exportTpl(id, fmt) {
    var t = findById(load(LS.tpl), id);
    if (!t) return;
    fmt = fmt || 'json';
    /* JSON：完整定义 + 版本历史，供系统间共享
       表格：当前版本定义摘要（CSV），供人工评审
       两种格式分开触发：连续触发两次下载会被浏览器当成自动下载而拦截第二次。 */
    if (fmt === 'json') {
      downloadFile(String(t.name || t.id) + '.json', JSON.stringify(t, null, 2), 'application/json');
      toast('模板已导出 JSON');
    } else {
      var rows = [
        ['模板ID', t.id], ['名称', t.name], ['用途', t.purpose || ''],
        ['当前版本', 'v' + (t.currentVersion || 1)],
        ['查询条件', condTextOf(t.def)],
        ['默认排序', ((t.def.sort || {}).field || '') + ' / ' + ((t.def.sort || {}).dir || '')],
        ['缓存分钟', t.cacheMin], ['启用状态', t.enabled === false ? '停用' : '启用'],
        ['创建时间', t.createdAt || ''], ['更新时间', t.updatedAt || ''],
        ['版本数', (t.versions || []).length]
      ];
      var csv = '\ufeff' + rows.map(function (r) {
        return r.map(function (c) {
          var s = String(c == null ? '' : c);
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }).join(',');
      }).join('\r\n');
      downloadFile(String(t.name || t.id) + '.csv', csv, 'text/csv;charset=utf-8');
      toast('模板已导出表格');
    }
    logOp('导出模板', {});
  }

  function condTextOf(def) {
    var f = (def && def.filters) || {};
    var ageTxt = ageIdsOf(f).length ? ageTextOf(f) : '全年龄';
    return [
      f.year ? f.year + ' 年' : '全部年度',
      f.regionId ? regionLabel(f.regionId) : '全省',
      siteSummaryOf(f),
      f.sex && f.sex !== '合计' ? f.sex : '性别合计',
      ageTxt
    ].join(' · ') + '；按癌种分行' +
      '；指标：' + (def.metrics || []).map(function (k) { return metricMeta(k).label; }).join('、');
  }

  /* ==================== 动作：快照 ==================== */
  function saveSnapshot() {
    if (!st.result) { toast('当前没有可保存的查询结果', 'error'); return; }
    var def = clone(st.def);
    var item = {
      id: uid('QAS'),
      queryId: st.queryId,
      templateId: st.activeTemplateId || '',
      templateVersion: st.activeTemplateId
        ? (findById(load(LS.tpl), st.activeTemplateId) || {}).currentVersion || 1 : 0,
      name: (st.activeTemplateId ? (findById(load(LS.tpl), st.activeTemplateId) || {}).name : '临时分析') +
        ' · ' + nowStamp().slice(5, 16),
      def: def,
      result: clone(st.result),
      rowCount: (st.result.rows || []).length,
      scopeText: st.result.scopeText || condTextOf(def),
      dataVersion: st.result.dataVersion || dataVersion(),
      generatedAt: nowStamp(),
      owner: currentUser()
    };
    if (!insert(LS.snap, item)) return;
    /* 快照只保留最近 30 条（每条含查询结果），避免无上限增长撑爆配额 */
    var _snaps = load(LS.snap); if (_snaps.length > 30) save(LS.snap, _snaps.slice(0, 30));
    toast('快照已保存：' + item.id + '（可在分析档案按查询ID检索）');
    logOp('保存快照', { rows: item.rowCount, queryId: st.queryId });
    repaint();
  }

  function openSnapshot(id) {
    var s = findById(load(LS.snap), id);
    if (!s) { toast('快照不存在', 'error'); return; }
    st.snapshot = s;
    st.snapshotId = s.id;
    st.result = clone(s.result);
    st.def = clone(s.def);
    st.def.metrics = normalizeMetrics(st.def.metrics);
    st.queryId = s.queryId;
    st.cacheAt = '';
    st.cacheHit = false;
    st.stale = false;
    st.hidden = {};
    st.chartType = (s.def && s.def.chart && s.def.chart.type) || 'bar';
    st.style = clone((s.def && s.def.chart) || defaultDef().chart);
    st.archiveOpen = false;
    logOp('查看快照', { rows: s.rowCount, queryId: s.queryId });
    repaint();
    toast('正在查看只读快照 ' + s.id);
  }

  /* 退出只读快照视图，回到实时分析。
     注意：这里不提供“沿用快照口径重跑”——需求只要求“查询快照结果”，
     复用口径的正规路径是「保存为模板 → 套用模板」，不应另开旁路。 */
  function exitSnapshot() {
    st.snapshot = null;
    st.snapshotId = '';
    runQuery({ force: true });
    repaint();
  }

  /* ==================== 动作：图表配置 ==================== */
  function setChartType(t) {
    st.chartType = t;
    st.def.chart = Object.assign({}, st.def.chart, { type: t });
    repaint();
  }

  function applyStyle(patch) {
    st.style = Object.assign({}, st.style, patch || {});
    st.def.chart = Object.assign({}, st.def.chart, st.style, { type: st.chartType });
    repaint();
  }

  function saveStyle() {
    var name = String(st.styleName || '').trim();
    if (!name) { toast('请填写配置名称', 'error'); return; }
    var item = {
      id: uid('QAC'),
      name: name,
      type: st.chartType,
      style: clone(st.style),
      owner: currentUser(),
      updatedAt: nowStamp()
    };
    insert(LS.chart, item);
    st.saveStyleOpen = false;
    st.styleName = '';
    /* 保存后给出后续路径：否则用户不知道存到哪、从哪再调出来 */
    var total = load(LS.chart).length;
    toast('图表配置「' + name + '」已保存（共 ' + total + ' 个），可在「分析档案 ▸ 图表配置」套用');
    logOp('保存图表配置', {});
    repaint();
  }

  function applyChartConfig(id) {
    var c = findById(load(LS.chart), id);
    if (!c) return;
    st.chartType = c.type || 'bar';
    st.style = clone(c.style || {});
    st.def.chart = Object.assign({}, st.def.chart, st.style, { type: st.chartType });
    st.chartSettingsOpen = false;
    /* 套用后回画布看效果：档案抽屉随之关闭，否则用户还停在列表里看不到变化 */
    st.archiveOpen = false;
    toast('已应用图表配置：' + c.name + '（仅改变呈现，查询条件未变）');
    logOp('套用图表配置', {});
    repaint();
  }

  function delChart(id) {
    remove(LS.chart, id);
    toast('图表配置已删除');
    repaint();
  }

  /* ==================== 动作：导出任务 ==================== */
  function openExport(source) {
    if (!st.result) { toast('当前没有可导出的结果', 'error'); return; }
    var src = source || { type: 'query', id: st.queryId, label: '当前查询结果' };
    st.exportDraft = {
      fmt: 'csv',
      visibility: 'private',
      path: '默认下载目录',
      fileName: '快捷分析_' + (st.snapshot ? st.snapshot.id : (st.queryId || 'result')) + '',
      sourceType: src.type,
      sourceId: src.id,
      sourceLabel: src.label,
      snapshotId: src.type === 'snapshot' ? src.id : ''
    };
    st.exportOpen = true;
    repaint();
  }

  function submitExport() {
    var d = st.exportDraft;
    if (!d) return;
    var name = String(d.fileName || '').trim();
    if (!name) { toast('请填写文件名', 'error'); return; }

    /* 数据来源：快照用快照固化结果，否则用当前查询结果 */
    var rows, scope, queryId, sourceDef;
    if (d.sourceType === 'snapshot') {
      var s = findById(load(LS.snap), d.snapshotId);
      if (!s) { toast('快照不存在', 'error'); return; }
      rows = sortRows(s.result.rows);
      scope = s.scopeText;
      queryId = s.queryId;
      sourceDef = clone(s.def);
    } else {
      rows = sortRows(st.result.rows);
      scope = st.result.scopeText;
      queryId = st.queryId;
      sourceDef = clone(st.def);
    }

    var task = {
      id: uid('QAE'),
      fmt: d.fmt,
      /* 固化创建时的查询定义与指标：否则用户改完条件再来档案下载，
         文件会按“现在的”条件重算，内容与任务口径不符（实测缺陷）。 */
      def: sourceDef,
      metrics: ((sourceDef && sourceDef.metrics) || []).slice(),
      path: d.path || '默认下载目录',
      visibility: d.visibility || 'private',
      fileName: name,
      sourceType: d.sourceType,
      sourceId: d.sourceId,
      sourceLabel: d.sourceLabel,
      queryId: queryId,
      scopeText: scope,
      rowCount: rows.length,
      status: 'pending',
      progress: 0,
      async: rows.length > ASYNC_ROWS,
      downloads: 0,
      owner: currentUser(),
      createdAt: nowStamp(),
      completedAt: '',
      events: [
        { time: nowStamp(), actor: currentUser(), action: '创建导出任务', note: d.fmt.toUpperCase() + ' · ' + rows.length + ' 行' }
      ]
    };
    if (!insert(LS.task, task)) return;
    st.exportOpen = false;
    st.exportDraft = null;
    logOp('创建导出任务', { rows: rows.length, queryId: queryId });
    if (st.archiveOpen && st.archiveTab === 'task') repaint();
    else repaint();

    /* 生成过程：按行数决定总时长，分档推进 progress，
       使“生成中”可见而非只有一个转圈；期间可取消。 */
    runTaskGeneration(task.id, rows.length);

    if (task.async) {
      toast('数据量 ' + rows.length + ' 行，已转入后台异步生成，可在「分析档案 → 导出任务」查看进度');
    }
  }

  /* 推进任务进度；结束写入完成/失败事件并通知 */
  function runTaskGeneration(taskId, rowCount) {
    var totalMs = rowCount > ASYNC_ROWS ? 2600 : 700;
    var started = Date.now();
    if (st.taskTimers[taskId]) clearInterval(st.taskTimers[taskId]);

    st.taskTimers[taskId] = setInterval(function () {
      var t = findById(load(LS.task), taskId);
      if (!t || t.status !== 'pending') {
        clearInterval(st.taskTimers[taskId]);
        delete st.taskTimers[taskId];
        return;
      }
      var pct = Math.min(99, Math.round((Date.now() - started) / totalMs * 100));
      upsert(LS.task, taskId, { progress: pct });
      if (st.archiveOpen && st.archiveTab === 'task') refreshArchiveBody();
      else if (pct % 25 < 6) repaint();   /* 不在任务区时轻量刷新，避免频繁重绘 */

      if (pct >= 99) {
        clearInterval(st.taskTimers[taskId]);
        delete st.taskTimers[taskId];
        var cur = findById(load(LS.task), taskId);
        if (!cur || cur.status !== 'pending') return;
        var events = (cur.events || []).slice();
        events.push({ time: nowStamp(), actor: '系统', action: '生成完成', note: rowCount + ' 行' });
        upsert(LS.task, taskId, {
          status: 'done', progress: 100, completedAt: nowStamp(), events: events
        });
        logOp('导出任务完成', { rows: rowCount, queryId: cur.queryId });
        notifyTaskDone(cur, true);
        if (st.archiveOpen && st.archiveTab === 'task') refreshArchiveBody();
        else repaint();
      }
    }, TASK_TICK_MS);
  }

  /* 完成通知：toast + 页面顶部持久提示条（toast 会消失，错过就没了） */
  function notifyTaskDone(task, fresh) {
    toast('导出任务 ' + task.id + ' 已生成完成，可在分析档案下载');
    st.taskNotice = {
      id: task.id,
      text: '导出任务 ' + task.id + ' 已生成完成（' + (task.rowCount || 0) + ' 行，' +
        (task.fmt || '').toUpperCase() + '）',
      at: nowStamp()
    };
    /* 在任务区就地高亮刚完成的那条 */
    st.taskJustDone = task.id;
    setTimeout(function () {
      if (st.taskJustDone === task.id) { st.taskJustDone = ''; repaint(); }
    }, 8000);
  }

  function cancelTask(id) {
    var t = findById(load(LS.task), id);
    if (!t || t.status !== 'pending') { toast('该任务不在生成中', 'error'); return; }
    if (st.taskTimers[id]) { clearInterval(st.taskTimers[id]); delete st.taskTimers[id]; }
    var ev = (t.events || []).slice();
    ev.push({ time: nowStamp(), actor: currentUser(), action: '取消任务', note: '用户取消' });
    upsert(LS.task, id, { status: 'cancelled', events: ev, progress: 0, completedAt: nowStamp() });
    /* 取消也要进审计：谁在什么时候中止了交付 */
    logOp('取消导出任务', { rows: t.rowCount, queryId: t.queryId });
    toast('已取消导出任务 ' + id);
    if (st.archiveOpen && st.archiveTab === 'task') refreshArchiveBody();
    else repaint();
  }

  /* 下载：校验可见范围 → 生成文件 → 计数 +1 → 审计 */
  function downloadTask(id) {
    var t = findById(load(LS.task), id);
    if (!t) return;
    if (t.status !== 'done') { toast('任务仍在生成中，请稍后', 'error'); return; }
    if (t.visibility === 'private' && t.owner && t.owner !== currentUser()) {
      var ev = (t.events || []).slice();
      ev.push({ time: nowStamp(), actor: currentUser(), action: '下载被拒绝', note: '无可见权限' });
      upsert(LS.task, id, { events: ev });
      logOp('导出下载被拒绝', { rows: t.rowCount, queryId: t.queryId });
      toast('无权限下载该任务（仅本人可见）', 'error');
      repaint();
      return;
    }

    var rows = taskRows(t);
    if (!rows) { toast('快照或结果已不存在，无法下载', 'error'); return; }

    var base = String(t.fileName || ('export-' + id)).replace(/\.(csv|xlsx?|pdf)$/i, '');
    var header = ['# 口径：' + (t.scopeText || ''), '# 查询ID：' + (t.queryId || ''), '# 导出时间：' + nowStamp(), ''];
    /* 使用任务创建时固化的指标，而不是当前工作区指标 */
    var metrics = (t.metrics && t.metrics.length) ? t.metrics.slice() : ((st.def.metrics && st.def.metrics.length) ? st.def.metrics : [primaryMetric()]);
    var colHead = ['对象'].concat(metrics.map(function (k) { return metricMeta(k).label; }));

    if (t.fmt === 'pdf') {
      openPrintWindow(base, colHead, rows, metrics, t);
    } else if (t.fmt === 'xlsx') {
      /* 表格：HTML table + .xls 后缀，Excel 可直接打开（与现有原型口径一致） */
      var html = '<html><head><meta charset="utf-8"></head><body><p>' +
        esc(t.scopeText || '') + '</p>' + statTableHtml(colHead, rows, metrics) + '</body></html>';
      downloadFile(base + '.xls', html, 'application/vnd.ms-excel');
    } else {
      var lines = header.concat([
        '\ufeff' + colHead.concat(statColHead(metrics)).map(csvCell).join(',')
      ]).concat(rows.map(function (r) {
        return [r.label].concat(metrics.map(function (k) { return fmtVal(valueOf(r, k), metricMeta(k)); }))
          .concat(statCells(r, metrics)).map(csvCell).join(',');
      }));
      downloadFile(base + '.csv', lines.join('\r\n'), 'text/csv;charset=utf-8');
    }

    var evs = (t.events || []).slice();
    var nth = (t.downloads || 0) + 1;
    evs.push({
      time: nowStamp(), actor: currentUser(), action: '下载成功',
      note: '第 ' + nth + ' 次 · ' + (t.fmt || '').toUpperCase() + ' · ' + rows.length + ' 行'
    });
    upsert(LS.task, id, { downloads: nth, events: evs });
    /* 审计双写：任务事件时间线 + 现有操作日志，口径一致 */
    logOp('导出结果', { rows: rows.length, queryId: t.queryId });
    toast('已下载：' + t.id + '（第 ' + nth + ' 次，已记审计）');
    if (st.archiveOpen && st.archiveTab === 'task') refreshArchiveBody();
    else repaint();
  }

  function taskRows(t) {
    if (t.sourceType === 'snapshot') {
      var s = findById(load(LS.snap), t.sourceId);
      return s ? sortRows(s.result.rows) : null;
    }
    /* 非快照：任务在创建时未固化全部行，这里按任务记录的范围重算一次，
       保证「下载内容 = 当时的查询口径」。真实后端应由任务服务返回文件。 */
    var api = queryApi();
    if (!api || !t.def) return st.result ? sortRows(st.result.rows) : null;
    var r = api.qaQuery({ filters: t.def.filters, metrics: t.def.metrics });
    return r ? sortRows(r.rows) : null;
  }

  /* 导出用的统计参数列：逐指标展开（每个指标各有一套 CI 与 Z），
     与页面上图表侧的 95%CI / Z-score 同一份数据。
     数据表已删除，导出文件是逐行核对的唯一途径，所以这里必须带全，
     不能像早期版本那样只取「第一个率指标」一套区间。 */
  function statColHead(metrics) {
    var out = [];
    metrics.forEach(function (k) {
      var lb = metricMeta(k).label;
      out = out.concat([lb + ' 95%CI下限', lb + ' 95%CI上限', lb + ' CI方法', lb + ' 样本量', lb + ' Z-score']);
    });
    return out;
  }

  function statCells(r, metrics) {
    var out = [];
    metrics.forEach(function (k) {
      var ci = r.ci && r.ci[k];
      var z = r.z && r.z[k];
      out = out.concat([
        ci ? ci.lo.toFixed(2) : '',
        ci ? ci.hi.toFixed(2) : '',
        ci ? ci.method : '',
        ci ? ci.n : '',
        z ? z.value.toFixed(3) : ''
      ]);
    });
    return out;
  }

  /* 表格导出（xls / pdf）共用：表头与行内容都带统计参数 */
  function statTableHtml(colHead, rows, metrics) {
    var head = colHead.concat(statColHead(metrics));
    return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        var cells = [r.label].concat(metrics.map(function (k) {
          return fmtVal(valueOf(r, k), metricMeta(k));
        })).concat(statCells(r, metrics));
        return '<tr>' + cells.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function downloadFile(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); if (a.remove) a.remove(); }, 500);
      return true;
    } catch (e) { toast('文件生成失败：' + e.message, 'error'); return false; }
  }

  function openPrintWindow(base, colHead, rows, metrics, task) {
    var w = window.open('', '_blank');
    if (!w) { toast('浏览器拦截了弹窗，请允许后重试', 'error'); return; }
    var html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(base) + '</title>' +
      '<style>body{font-family:"Microsoft YaHei",sans-serif;margin:20px;color:#1f2937}' +
      'h1{font-size:17px;margin:0 0 6px}p.sub{font-size:12px;color:#64748b;margin:0 0 12px}' +
      'table{width:100%;border-collapse:collapse;font-size:12px}td,th{border:1px solid #d1d5db;padding:5px 7px;text-align:left}' +
      'th{background:#f2f4f7}@media print{@page{size:A4;margin:14mm}.tip{display:none}}' +
      '.tip{background:#eef4fd;border:1px solid #bcd2f0;color:#2f5fa6;padding:8px 12px;font-size:12px;margin-top:14px}</style>' +
      '</head><body><h1>' + esc(base) + '</h1>' +
      '<p class="sub">口径：' + esc(task.scopeText || '') + ' · 查询ID：' + esc(task.queryId || '') + ' · 导出时间：' + nowStamp() + '</p>' +
      statTableHtml(colHead, rows, metrics) +
      '<div class="tip">打印提示：按 Ctrl+P → 目标打印机选择「另存为 PDF」即可保存（本提示不会打印）。</div>' +
      '</body></html>';
    w.document.write(html);
    w.document.close();
    setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
  }

  /* 快照导出：与任务下载同一套列与格式，范围固定为快照内容 */
  function exportSnapshotFile(id) {
    var s = findById(load(LS.snap), id);
    if (!s) return;
    var rs = sortRows(s.result.rows);
    var metrics = (s.def.metrics && s.def.metrics.length) ? s.def.metrics : [primaryMetric()];
    var head = ['对象'].concat(metrics.map(function (k) { return metricMeta(k).label; }));
    var lines = ['# 快照：' + s.id, '# 查询ID：' + (s.queryId || ''), '# 口径：' + (s.scopeText || ''),
      '# 数据版本：' + (s.dataVersion || ''), '# 导出于：' + nowStamp(), ''];

    /* 统计参数逐指标导出（数据表已删除，文件是逐行核对的唯一途径） */
    head = head.concat(statColHead(metrics));

    lines.push('\ufeff' + head.map(csvCell).join(','));
    rs.forEach(function (r) {
      var cells = [r.label].concat(metrics.map(function (k) { return fmtVal(valueOf(r, k), metricMeta(k)); }))
        .concat(statCells(r, metrics));
      lines.push(cells.map(csvCell).join(','));
    });
    downloadFile(s.id + '.csv', lines.join('\r\n'), 'text/csv;charset=utf-8');
    toast('快照已导出 CSV');
    logOp('导出快照', { rows: rs.length, queryId: s.queryId });
  }

  /* ==================== 动作：图表图像导出 ==================== */
  function exportImage(fmt) {
    var svg = document.getElementById('qaChartSvg');
    if (!svg) { toast('当前没有可导出的图表', 'error'); return; }
    var scope = st.result ? (st.result.scopeText || '') : '';
    var ts = nowStamp();
    if (fmt === 'svg') {
      var clone = svg.cloneNode(true);
      var txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', '0');
      txt.setAttribute('y', '12');
      txt.setAttribute('font-size', '10');
      txt.setAttribute('fill', '#94a3b8');
      txt.textContent = scope + ' · ' + ts;
      clone.insertBefore(txt, clone.firstChild);
      var xml = new XMLSerializer().serializeToString(clone);
      downloadFile('快捷分析图表_' + Date.now() + '.svg', xml, 'image/svg+xml');
      toast('已导出 SVG（含口径文本）');
    } else {
      try {
        var svgXml = new XMLSerializer().serializeToString(svg);
        var img = new Image();
        img.onload = function () {
          var scale = st.imgScale || 2;
          var w = (img.width || 760) * scale;
          var h = (img.height || 280) * scale;
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          ctx.fillStyle = '#94a3b8';
          ctx.font = (11 * scale) + 'px "Microsoft YaHei",sans-serif';
          ctx.fillText(scope + ' · ' + ts, 8 * scale, h - 8 * scale);
          canvas.toBlob(function (blob) {
            if (!blob) { toast('PNG 导出失败', 'error'); return; }
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = '快捷分析图表_' + Date.now() + '.png';
            document.body.appendChild(a); a.click();
            setTimeout(function () { URL.revokeObjectURL(url); if (a.remove) a.remove(); }, 500);
            toast('已导出 PNG（' + scale + 'x）');
          }, 'image/png');
        };
        img.onerror = function () { toast('图表导出失败', 'error'); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgXml);
      } catch (e) { toast('图表导出失败：' + e.message, 'error'); }
    }
    logOp('导出图表图像', { rows: 1 });
  }

  /* ==================== 定时刷新 ==================== */
  function setAutoRefresh(sec) {
    st.autoRefreshSec = Number(sec) || 0;
    if (st.autoTimer) { clearInterval(st.autoTimer); st.autoTimer = null; }
    if (st.autoRefreshSec > 0) {
      st.autoTimer = setInterval(function () {
        /* 页面不可见时跳过，避免后台空跑；标签页隐藏不累积查询 */
        if (document.hidden) return;
        if (st.snapshot) return;
        runQuery({ force: true });
        repaint();
      }, st.autoRefreshSec * 1000);
    }
    repaint();
  }

  function stopAutoRefresh() {
    if (st.autoTimer) { clearInterval(st.autoTimer); st.autoTimer = null; }
    /* 任务进度定时器也要清，否则离开页面后仍在后台写 localStorage */
    Object.keys(st.taskTimers || {}).forEach(function (k) {
      clearInterval(st.taskTimers[k]);
      delete st.taskTimers[k];
    });
  }

  /* ==================== 事件委托（data-qa-*） ==================== */
  function closestAct(el) {
    while (el && el !== document) {
      if (el.getAttribute && el.getAttribute('data-qa')) return el;
      el = el.parentNode;
    }
    return null;
  }

  function onClick(e) {
    var el = closestAct(e.target);
    /* 点击多选面板外部时收起面板（等价于常规统计的下拉失焦） */
    if ((st.sitePanelOpen && (!e.target.closest || !e.target.closest('[data-qa-site]'))) ||
        (st.regionPanelOpen && (!e.target.closest || !e.target.closest('[data-qa-region]'))) ||
        (st.agePanelOpen && (!e.target.closest || !e.target.closest('[data-qa-age]')))) {
      st.sitePanelOpen = false;
      st.regionPanelOpen = false;
      st.agePanelOpen = false;
      repaint();
      return;
    }
    if (!el) return;
    var act = el.getAttribute('data-qa');
    var id = el.getAttribute('data-id');
    var key = el.getAttribute('data-key');

    /* 遮罩点击：只有点到遮罩本身才关闭 */
    if (/^(closeArchive|closeTplForm|closeChartSettings|closeExport|closeTaskDetail|closeSaveStyle)$/.test(act)) {
      if (el.classList && el.classList.contains('qa-mask') && e.target !== el) return;
    }

    switch (act) {
      /* 上下文条 */
      case 'refreshCache': refreshCache(); break;
      case 'saveTemplate': openTplForm(); break;
      case 'saveVersion': openTplForm(); break;
      case 'editTemplate': editTemplate(); break;
      case 'cancelEdit': st.editingTemplateId = ''; toast('已取消编辑'); repaint(); break;
      case 'openArchive': st.archiveOpen = true; repaint(); break;
      case 'closeArchive': st.archiveOpen = false; repaint(); break;

      /* 条件带 */
      case 'toggleDim': /* 已删除分组维度，动作保留为空以防旧页面残留调用 */ break;
      case 'toggleMetric': toggleMetric(key); break;
      case 'setMetricMode': setMetricMode(key); break;

      /* 癌种多选 */
      case 'toggleSitePanel':
        st.sitePanelOpen = !st.sitePanelOpen;
        repaint();
        break;
      case 'toggleRegionPanel':
        st.regionPanelOpen = !st.regionPanelOpen;
        repaint();
        break;
      case 'toggleAgePanel':
        st.agePanelOpen = !st.agePanelOpen;
        repaint();
        break;
      case 'pickRegion': {
        var rf = Object.assign({}, st.def.filters);
        rf.regionId = id || '';
        applyDef({ filters: rf }, { force: true });
        st.regionPanelOpen = false;
        repaint();
        break;
      }
      /* 标签 ×：移除单个癌种；清空时回到全部 */
      case 'removeSite': {
        var rs = Object.assign({}, st.def.filters);
        var curIds = siteIdsOf().slice();
        if (id === 'ALL') { rs.siteIds = []; delete rs.siteId; }
        else { rs.siteIds = curIds.filter(function (x) { return x !== id; }); delete rs.siteId; }
        applyDef({ filters: rs }, { force: true });
        repaint();
        break;
      }
      /* 标签 ×：移除单个年龄组；清空时回到全部年龄 */
      case 'removeAge': {
        var ra = Object.assign({}, st.def.filters);
        if (id === 'ALL') {
          ra.ageIds = []; ra.ageFrom = ''; ra.ageTo = '';
        } else {
          var curAges = ageIdsOf().filter(function (i) { return i !== Number(id); });
          ra.ageIds = curAges;
          if (curAges.length) { ra.ageFrom = curAges[0]; ra.ageTo = curAges[curAges.length - 1]; }
          else { ra.ageFrom = ''; ra.ageTo = ''; }
        }
        applyDef({ filters: ra }, { force: true });
        repaint();
        break;
      }
      case 'toggleSortDir':
        applyDef({ sort: normalizeSort({ key: normalizeSort(st.def.sort).key,
          dir: normalizeSort(st.def.sort).dir === 'desc' ? 'asc' : 'desc' }) }, { force: false });
        break;
      case 'resetDef':
        st.def = defaultDef();
        st.chartType = 'bar';
        st.style = clone(st.def.chart);
        st.hidden = {};
        st.activeTemplateId = '';
        st.editingTemplateId = '';
        st.snapshot = null; st.snapshotId = '';
        st.sitePanelOpen = false;
        st.regionPanelOpen = false;
        st.agePanelOpen = false;
        runQuery({ force: true });
        toast('已重置为默认条件');
        repaint();
        break;

      /* 结果区 */
      case 'saveSnapshot': saveSnapshot(); break;
      case 'openExport': openExport(null); break;

      /* 图表 */
      case 'setChartType': setChartType(key); break;
      case 'setChartStat':
        /* 只要有任一率指标就能画误差线（内部会自动把条形切到该率指标），不要求主指标是率 */
        var rateable = (st.def.metrics || []).some(function (k) { return metricMeta(k).kind === 'rate'; });
        if (key === 'ci' && !rateable) {
          toast('当前所选指标里没有率值（无分母），无法计算 95%CI；请勾选粗发病率或粗死亡率', 'error');
          break;
        }
        st.chartStatMode = key || 'none';
        repaint();
        break;
      case 'openChartSettings': st.chartSettingsOpen = true; repaint(); break;
      case 'closeChartSettings': st.chartSettingsOpen = false; repaint(); break;
      case 'zoomIn': st.zoom = Math.min(2, +(st.zoom + 0.1).toFixed(2)); repaint(); break;
      /* 恢复某指标的默认配色 */
      case 'resetSeriesColor': {
        var sc2 = Object.assign({}, (st.style && st.style.seriesColors) || {});
        delete sc2[key];
        applyStyle({ seriesColors: sc2 });
        break;
      }
      case 'zoomOut': st.zoom = Math.max(0.6, +(st.zoom - 0.1).toFixed(2)); repaint(); break;
      case 'zoomReset': st.zoom = 1; repaint(); break;
      case 'toggleLegend':
        st.hidden[key] = !st.hidden[key];
        repaint();
        break;
      case 'clearHidden':
        st.hidden = {};
        repaint();
        break;
      case 'exportImage': exportImage(el.getAttribute('data-fmt')); break;
      case 'openSaveStyle': st.saveStyleOpen = true; st.styleName = ''; repaint(); break;
      case 'closeSaveStyle': st.saveStyleOpen = false; repaint(); break;
      case 'submitStyle': saveStyle(); break;
      case 'applyChart': applyChartConfig(id); break;
      case 'delChart': delChart(id); break;

      /* 模板表单 */
      case 'submitTpl': submitTpl(); break;
      case 'closeTplForm': st.tplFormOpen = false; st.tplDraft = null; repaint(); break;

      /* 档案 */
      case 'archiveTab':
        st.archiveTab = key;
        /* 条件按分区隔离存放，切分区天然不会互相污染；这里只同步兼容字段 */
        st.archiveKeyword = archKw(key);
        st.archiveFilter = archFilter(key);
        repaint();
        break;
      case 'archiveFilterReset':
        setArchFilter({}, st.archiveTab);
        st.archiveFilterMap[st.archiveTab] = {};
        st.archiveFilter = {};
        repaint();
        break;
      case 'useTpl': pickTemplate(id); st.archiveOpen = false; repaint(); break;
      case 'toggleTpl': toggleTpl(id); break;
      case 'rollbackTpl': rollbackTpl(id, Number(el.getAttribute('data-idx'))); break;
      case 'delTpl': delTpl(id); break;
      case 'exportTpl': exportTpl(id, el.getAttribute('data-fmt') || 'json'); break;
      case 'openSnap': openSnapshot(id); break;
      case 'exportSnap': exportSnapshotFile(id); break;
      case 'downloadTask': downloadTask(id); break;
      case 'cancelTask': cancelTask(id); break;
      case 'gotoTask':
        st.taskNotice = null;
        st.archiveOpen = true;
        st.archiveTab = 'task';
        st.archiveKeywordMap = st.archiveKeywordMap || {};
        st.archiveKeywordMap.task = '';
        st.archiveFilterMap = st.archiveFilterMap || {};
        st.archiveFilterMap.task = {};
        repaint();
        break;
      case 'dismissNotice': st.taskNotice = null; repaint(); break;
      case 'taskDetail': st.taskDetailId = id; repaint(); break;
      case 'closeTaskDetail': st.taskDetailId = ''; repaint(); break;

      /* 导出 */
      case 'closeExport': st.exportOpen = false; st.exportDraft = null; repaint(); break;
      case 'submitExport': submitExport(); break;

      /* 快照视图 */
      case 'exitSnapshot': exitSnapshot(); break;

      default: break;
    }
  }

  /* change / input：select 与输入框统一走这里 */
  function onChange(e) {
    var el = closestAct(e.target);
    if (!el) return;
    var act = el.getAttribute('data-qa');
    var key = el.getAttribute('data-key');
    var val = el.value;

    switch (act) {
      case 'pickTemplate': pickTemplate(val); break;
      case 'setFilter': setFilter(key, val); break;

      /* 癌种多选：勾「全部」清空其他；勾具体项则并入/移出数组 */
      case 'toggleSiteAll': {
        var f0 = Object.assign({}, st.def.filters);
        f0.siteIds = [];
        applyDef({ filters: f0 }, { force: true });
        st.sitePanelOpen = true;
        repaint();
        break;
      }
      case 'toggleSite': {
        var id = el.getAttribute('data-id');
        var ids = siteIdsOf().slice();
        var i = ids.indexOf(id);
        if (i >= 0) ids.splice(i, 1); else ids.push(id);
        var f1 = Object.assign({}, st.def.filters);
        f1.siteIds = ids;
        delete f1.siteId;
        applyDef({ filters: f1 }, { force: true });
        st.sitePanelOpen = true;
        repaint();
        break;
      }

      /* 年龄组：连续区间多选。勾选/取消某项后重算最小~最大下标，
         保持与既有 ageFrom/ageTo 口径一致；空选 = 全部年龄。 */
      case 'toggleAgeAll': {
        var fa = Object.assign({}, st.def.filters);
        fa.ageIds = [];
        fa.ageFrom = '';
        fa.ageTo = '';
        applyDef({ filters: fa }, { force: true });
        st.agePanelOpen = true;
        repaint();
        break;
      }
      case 'toggleAge': {
        var idx = Number(el.getAttribute('data-id'));
        var cur = Array.isArray(st.def.filters.ageIds) ? st.def.filters.ageIds.slice() : [];
        if (!cur.length && (st.def.filters.ageFrom !== '' || st.def.filters.ageTo !== '')) {
          var lo0 = Number(st.def.filters.ageFrom === '' ? 0 : st.def.filters.ageFrom);
          var hi0 = Number(st.def.filters.ageTo === '' ? AGE_LABELS.length - 1 : st.def.filters.ageTo);
          for (var k = Math.min(lo0, hi0); k <= Math.max(lo0, hi0); k++) cur.push(k);
        }
        var p = cur.indexOf(idx);
        if (p >= 0) cur.splice(p, 1); else cur.push(idx);
        cur.sort(function (a, b) { return a - b; });
        var fa2 = Object.assign({}, st.def.filters);
        fa2.ageIds = cur;
        if (!cur.length) { fa2.ageFrom = ''; fa2.ageTo = ''; }
        else { fa2.ageFrom = cur[0]; fa2.ageTo = cur[cur.length - 1]; }
        applyDef({ filters: fa2 }, { force: true });
        st.agePanelOpen = true;
        repaint();
        break;
      }

      case 'setSortKey':
        applyDef({ sort: normalizeSort({ key: val, dir: normalizeSort(st.def.sort).dir }) }, { force: false });
        break;
      case 'setCacheMin': applyDef({ cacheMin: Number(val) }, { force: false }); break;
      case 'setAutoRefresh': setAutoRefresh(val); break;
      case 'setImgScale': st.imgScale = Number(val) || 2; repaint(); break;

      case 'style':
        var patch = {};
        if (key === 'showLabel') patch.showLabel = val === '1';
        else patch[key] = val;
        applyStyle(patch);
        break;

      /* 逐指标配色：写进 style.seriesColors[指标键]，随图表配置一起保存 */
      case 'seriesColor':
        var sc = Object.assign({}, (st.style && st.style.seriesColors) || {});
        sc[key] = val;
        applyStyle({ seriesColors: sc });
        break;

      case 'tplDraft':
        if (!st.tplDraft) st.tplDraft = {};
        st.tplDraft[key] = val;
        break;

      case 'exportDraft':
        /* 只记录值，不重绘：重绘会在输入框失焦时把元素换掉，
           导致「刚点下的按钮被移除、click 不生效」。下拉本身已显示所选值。 */
        if (!st.exportDraft) st.exportDraft = {};
        st.exportDraft[key] = val;
        break;

      case 'archiveKeyword':
        /* 输入已由 onInput 局部刷新；这里只同步值（按分区存放）。 */
        setArchKw(val);
        break;

      case 'archiveFilter':
        setArchFilter({ [key]: val });
        /* 只换列表，不整页重绘：保住日期控件的焦点与已选值 */
        refreshArchiveBody();
        break;

      case 'styleName':
        st.styleName = val;
        break;

      default: break;
    }
  }

  function onInput(e) {
    var el = closestAct(e.target);
    if (!el) return;
    var act = el.getAttribute('data-qa');
    if (act === 'archiveKeyword') {
      /* 检索输入：只换列表与计数，不整页重绘（保焦点、保光标、不销毁正在点击的按钮） */
      setArchKw(el.value);
      refreshArchiveBody();
      return;
    }
    /* 结构化筛选里的文本/日期输入：同样局部刷新 */
    if (act === 'archiveFilter' && el.tagName === 'INPUT') {
      setArchFilter({ [el.getAttribute('data-key')]: el.value });
      refreshArchiveBody();
      return;
    }
    if (act !== 'tplDraft' && act !== 'styleName' && act !== 'exportDraft') return;
    onChange(e);
  }

  /* 离开页面时停掉定时刷新，避免后台空跑 */
  document.addEventListener('visibilitychange', function () {
    /* 不主动停止：定时器内部已判断 document.hidden，恢复可见后自动继续 */
  });

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    /* 用捕获阶段：模态框内部若调用了 stopPropagation（避免点内容关遮罩），
       冒泡阶段的委托就再也收不到点击，表现为「按钮点了没反应」。
       捕获阶段先于目标元素执行，不受其 stopPropagation 影响。 */
    document.addEventListener('click', onClick, true);
    document.addEventListener('change', onChange, true);
    document.addEventListener('input', onInput, true);
    window.addEventListener('beforeunload', stopAutoRefresh);
  }

  /* ==================== 样式（前缀 qa-，限定 .qa-page / .qa-mask） ==================== */
  var CSS = [
    '.qa-page{display:flex;flex-direction:column;gap:10px;padding:12px 14px 18px}',
    '.qa-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:#fff;border:1px solid #e5e6eb;border-radius:4px;padding:9px 12px}',
    '.qa-bar-left,.qa-bar-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.qa-field{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#4e5969;white-space:nowrap}',
    '.qa-field-block{display:flex;flex-direction:column;align-items:stretch;gap:4px;margin-bottom:10px}',
    '.qa-field-inline{gap:5px}',
    '.qa-field select,.qa-input{height:30px;padding:0 8px;border:1px solid #e5e6eb;border-radius:2px;background:#fff;font-size:12px;color:#1f2329}',
    '.qa-input{width:100%;box-sizing:border-box}',
    '.qa-color{width:100%;height:30px;border:1px solid #e5e6eb;border-radius:2px;background:#fff;padding:2px}',
    '.qa-btn{height:28px;padding:0 11px;border:1px solid #e5e6eb;border-radius:2px;background:#fff;color:#4e5969;font-size:12px;cursor:pointer;white-space:nowrap}',
    '.qa-btn:hover{border-color:#165dff;color:#165dff}',
    '.qa-btn-xs{height:26px;padding:0 9px}',
    '.qa-btn-primary{background:#165dff;border-color:#165dff;color:#fff}',
    '.qa-btn-primary:hover{background:#0e4bd6;border-color:#0e4bd6;color:#fff}',
    '.qa-btn.on{background:#e8f3ff;border-color:#165dff;color:#165dff}',
    '.qa-btn[disabled]{opacity:.45;cursor:not-allowed}',
    '.qa-danger{color:#b42335}',
    '.qa-tag{display:inline-block;padding:1px 8px;border-radius:10px;font-size:11px;background:#f2f3f5;color:#4e5969;white-space:nowrap}',
    '.qa-tag-tpl{background:#e8f3ff;color:#165dff}',
    '.qa-tag-cache{background:#e8ffea;color:#009a29}',
    '.qa-tag-warn{background:#fff7e8;color:#d25f00}',
    '.qa-tag-edit{background:#f5e8ff;color:#722ed1}',
    '.qa-tag-view{background:#e8f3ff;color:#0e4bd6}',
    '.qa-tag-ok{background:#e8ffea;color:#009a29}',
    '.qa-tag-async{background:#f5e8ff;color:#722ed1}',
    /* 任务进度条：让“生成中”可度量，而不是只有一个转圈 */
    '.qa-progress{width:90px;height:4px;background:#f2f3f5;border-radius:2px;margin-top:4px;overflow:hidden}',
    '.qa-progress i{display:block;height:100%;background:#165dff;border-radius:2px;transition:width .3s}',
    /* 持久完成通知条 */
    '.qa-notice{display:flex;align-items:center;gap:9px;flex-wrap:wrap;background:#e8ffea;border:1px solid #b7ebc6;color:#00672e;border-radius:4px;padding:8px 12px;font-size:12.5px}',
    '.qa-notice-icon{font-weight:700}',
    '.qa-audit-summary{background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:8px 11px;font-size:12.5px;color:#334155;margin-bottom:10px}',
    '.qa-audit-summary b{color:#1f2329}',
    '.qa-task-rule{background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:9px 11px;font-size:12px;color:#475569;line-height:1.7;margin-bottom:10px}',
    '.qa-qid{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#86909c}',
    '.qa-filters{background:#fff;border:1px solid #e5e6eb;border-radius:4px;padding:9px 12px;display:flex;flex-direction:column;gap:8px}',
    /* 条件行：标签在上、控件在下，高度统一 32px（与参考筛选器一致） */
    '.qa-fline{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;position:relative}',
    '.qa-fline-group{border-top:1px dashed #f2f3f5;padding-top:8px}',
    '.qa-fline-sort{border-top:1px dashed #f2f3f5;padding-top:8px;align-items:center}',
    '.qa-field{display:inline-flex;flex-direction:column;align-items:stretch;gap:5px;font-size:12px;color:#4e5969;white-space:nowrap;min-width:0}',
    '.qa-flabel{font-size:12px;color:#86909c;white-space:nowrap;line-height:1.2}',
    '.qa-ctl,.qa-field select{height:32px;padding:0 28px 0 10px;border:1px solid #e6e8eb;border-radius:4px;background:#fff;font-size:13px;color:#1f2329;min-width:0;appearance:none;' +
      'background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%23a8abb2\' d=\'M3 4.5L6 8l3-3.5\'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 9px center}',
    '.qa-field>select{width:auto}',
    /* 行政区划：比其余控件宽 */
    '.qa-field[data-qa-region]{flex:0 0 240px}',
    '.qa-field[data-qa-site]{flex:0 0 210px}',
    '.qa-field[data-qa-age]{flex:0 0 200px}',
    '.qa-field-metric{flex:0 0 auto}',
    /* 统计指标：模式分段 + 指标标签同排，整体 32px 高 */
    '.qa-metric-box{display:flex;align-items:center;gap:6px;height:32px}',
    '.qa-reset-btn{height:32px}',
    '.qa-sep{width:1px;height:16px;background:#e5e6eb;margin:0 4px}',
    '.qa-field-age select{height:28px;padding:0 4px;border:1px solid #e5e6eb;border-radius:2px;background:#fff;font-size:12px;color:#1f2329}',
    '.qa-tilde{color:#86909c;font-size:12px;padding:0 1px}',
    /* 癌种多选：沿用常规统计的多选交互观感 */
    '.qa-field-multi{position:relative;align-items:center;gap:5px}',
    '.qa-multi-btn{display:flex;align-items:center;gap:4px;width:100%;min-width:0;height:32px;padding:0 28px 0 8px;border:1px solid #e6e8eb;border-radius:4px;' +
      'background:#fff url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%23a8abb2\' d=\'M3 4.5L6 8l3-3.5\'/%3E%3C/svg%3E") no-repeat right 9px center;' +
      'font-size:13px;color:#1f2329;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden}',
    '.qa-region-btn{justify-content:flex-start}',
    '.qa-multi-btn:hover{border-color:#165dff}',
    /* 标签式多选按钮：chip 区域不拦点击，只有 × 单独响应，
       否则点按钮文字会误触「移除」。 */
    '.qa-chip-btn{flex:1 1 auto}',
    '.qa-sel-chip{display:inline-flex;align-items:center;gap:4px;max-width:110px;height:24px;padding:0 6px;border-radius:4px;background:#eef2ff;color:#4b5563;font-size:12px;line-height:1;white-space:nowrap;overflow:hidden;pointer-events:none}',
    '.qa-sel-all{background:#eef2ff;color:#4b5563}',
    '.qa-sel-x{pointer-events:auto;width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;cursor:pointer;font-size:12px;line-height:1;color:#9aa0aa}',
    '.qa-sel-x:hover{background:rgba(75,85,99,.14);color:#4b5563}',
    '.qa-sel-more{pointer-events:none;flex:0 0 auto;height:24px;padding:0 5px;border-radius:3px;background:#f1f5f9;color:#64748b;font-size:12px;display:inline-flex;align-items:center}',
    '.qa-field-multi.open .qa-multi-btn{border-color:#165dff}',
    /* 多选面板统一 fixed 定位，脱离 .qa-fline 的 flex 层叠上下文 */
    '.qa-multi-panel{position:fixed;z-index:3000;min-width:230px;max-width:320px;background:#fff;' +
      'border:1px solid #e5e6eb;border-radius:3px;box-shadow:0 8px 24px rgba(15,23,42,.18);padding:6px 0;max-height:300px;overflow:auto}',
    '.qa-tree-node{padding:2px 0}',
    '.qa-tree-prov{font-weight:600;color:#1f2329}',
    '.qa-tree-children{padding-left:14px;border-left:1px dashed #eef2f7;margin-left:10px}',
    '.qa-more{color:#165dff;font-weight:600}',
    /* 面板展开时提升层级，避免被后续 flex 子项压住 */
    '.qa-filters{position:relative}',
    '.qa-filters.qa-panel-open{z-index:70}',
    '.qa-fline{position:relative}',
    '.qa-multi-hint{padding:4px 12px 8px;font-size:11px;color:#86909c;white-space:normal;line-height:1.5}',
    '.qa-multi-item{display:flex;align-items:center;gap:8px;padding:7px 12px;margin:0;font-size:13px;color:#334155;cursor:pointer;white-space:nowrap}',
    '.qa-multi-item:hover{background:#f7f8fa}',
    '.qa-multi-item input[type=checkbox]{width:14px;height:14px;margin:0;flex:0 0 14px;accent-color:#165dff;cursor:pointer}',
    '.qa-multi-item span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}',
    '.qa-chip{height:26px;padding:0 10px;border:1px solid #e5e6eb;border-radius:13px;background:#fff;color:#4e5969;font-size:12px;cursor:pointer;white-space:nowrap}',
    '.qa-chip:hover{border-color:#165dff;color:#165dff}',
    '.qa-chip.on{background:#165dff;border-color:#165dff;color:#fff}',
    '.qa-hint{font-size:11.5px;color:#86909c;line-height:1.6}',
    '.qa-dim-hint{margin-left:auto;max-width:620px;text-align:right}',
    '.qa-help{display:inline-block;width:14px;height:14px;line-height:14px;text-align:center;border-radius:50%;background:#e5e6eb;color:#4e5969;font-size:10px;margin-left:4px;cursor:help}',
    '.qa-group-note{font-size:11.5px;color:#86909c;font-weight:400;margin-left:4px}',
    '.qa-result{background:#fff;border:1px solid #e5e6eb;border-radius:4px;padding:10px 12px 12px}',
    /* 图表与数据表同时呈现：表在图上加一条分隔，读起来是“先看图再看数” */
    /* 逐指标配色：色块与「默认」按钮一行 */
    '.qa-color-row{display:flex;align-items:center;gap:6px}',
    '.qa-color-row .qa-color{flex:1;min-width:0}',
    '.qa-result-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}',
    '.qa-result-title{font-size:13px;font-weight:600;color:#1f2329;display:flex;align-items:center;gap:8px}',
    '.qa-count{font-weight:400;font-size:11.5px;color:#86909c}',
    '.qa-result-tools{display:flex;align-items:center;gap:7px;flex-wrap:wrap}',
    '.qa-seg{display:inline-flex;height:26px;border:1px solid #e5e6eb;border-radius:2px;overflow:hidden;background:#fff}',
    '.qa-seg-btn{height:26px;padding:0 10px;border:0;border-right:1px solid #e5e6eb;background:#fff;color:#4e5969;font-size:12px;cursor:pointer}',
    '.qa-seg-btn:last-child{border-right:0}',
    '.qa-seg-btn:hover{color:#165dff}',
    '.qa-seg-btn.on{background:#e8f3ff;color:#165dff;font-weight:600}',
    '.qa-chart-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}',
    /* 图表区：自身滚动，图形按真实高度绘制，绝不用 max-height 压缩 */
    '.qa-chart-wrap{min-width:0}',
    '.qa-chart-scroll{overflow:auto;max-height:560px;border:1px solid #f2f3f5;border-radius:2px;background:#fff}',
    '.qa-svg{display:block;max-width:none}',
    /* 多指标子图：按量纲分组，各组独立坐标轴 */
    /* 同组内每个指标各占一段，带自己的标题与分隔线，避免两张图连成一张 */
    /* 图表设置内的保存配置：动作与其作用的参数放在一起 */
    '.qa-set-save{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px dashed #eef2f7}',
    '.qa-set-save .qa-hint{flex:1;min-width:180px}',
    /* 多指标同轴对比：一个指标一种颜色，色标说明颜色对应哪个指标 */
    '.qa-group-chart{padding:2px 0}',
    '.qa-series-legend{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 4px 4px}',
    '.qa-series-chip{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#4e5969}',
    '.qa-series-chip i{width:9px;height:9px;border-radius:2px;display:inline-block}',
    '.qa-heat-wrap{overflow:auto;max-height:520px;border:1px solid #f2f3f5}',
    '.qa-heat{width:100%;border-collapse:collapse;font-size:12px}',
    '.qa-heat th,.qa-heat td{border:1px solid #eef2f7;padding:0 10px;height:28px;text-align:right;white-space:nowrap}',
    '.qa-heat th{background:#f7f8fa;color:#4e5969;font-weight:600;position:sticky;top:0;z-index:1;text-align:center}',
    '.qa-heat .qa-heat-lab{text-align:left;max-width:280px;overflow:hidden;text-overflow:ellipsis;position:sticky;left:0;background:#fff}',
    '.qa-heat th.qa-heat-lab{background:#f7f8fa;z-index:2}',
    '.qa-legend{display:flex;gap:5px;flex-wrap:wrap;margin-top:9px;align-items:center}',
    '.qa-legend-note{margin-top:9px;font-size:11.5px;color:#86909c;display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.qa-legend-item{border:1px solid #e5e6eb;background:#fff;border-radius:11px;padding:2px 9px;font-size:11px;color:#4e5969;cursor:pointer;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qa-legend-item:hover{border-color:#165dff;color:#165dff}',
    '.qa-legend-item.off{opacity:.45;text-decoration:line-through;background:#f7f8fa}',
    '.qa-table{width:100%;border-collapse:collapse;font-size:12px}',
    '.qa-table th{background:#f7f8fa;color:#4e5969;font-weight:600;text-align:left;padding:7px 10px;border-bottom:1px solid #e5e6eb;position:sticky;top:0;z-index:1;white-space:nowrap}',
    '.qa-table td{padding:7px 10px;border-bottom:1px solid #f7f8fa;color:#1f2329;vertical-align:middle}',
    '.qa-table tbody tr:hover td{background:#fafcff}',
    '.qa-table .qa-num{text-align:right;font-variant-numeric:tabular-nums}',
    '.qa-table .qa-sticky{position:sticky;left:0;background:#fff;z-index:2;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qa-table tbody tr:hover .qa-sticky{background:#fafcff}',
    '.qa-table .qa-sub td{background:#fafbfc;padding:6px 10px;border-bottom:1px solid #f2f3f5}',
    '.qa-chart-tools .qa-seg-btn[disabled]{opacity:.4;cursor:not-allowed}',
    '.qa-mono{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#4e5969}',
    '.qa-scope{max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qa-ops{white-space:nowrap}',
    '.qa-ops .qa-btn{margin-right:4px}',
    '.qa-swatch{display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:-2px;border:1px solid #e5e6eb}',
    '.qa-result-foot{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:9px;padding-top:8px;border-top:1px dashed #e5e6eb;font-size:11.5px;color:#86909c}',
    '.qa-warn{background:#fff7e8;border:1px solid #ffe4ba;color:#d25f00;font-size:12px;border-radius:3px;padding:7px 10px;margin-bottom:8px;line-height:1.6}',
    '.qa-empty{text-align:center;color:#86909c;font-size:13px;padding:36px 0}',
    '.qa-snap-strip{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#eef4fd;border:1px solid #bcd2f0;border-radius:4px;padding:7px 11px;font-size:12px;color:#2f5fa6}',
    '.qa-mask{position:fixed;inset:0;background:rgba(29,33,41,.45);z-index:1200;display:flex;align-items:center;justify-content:center;padding:20px}',
    '.qa-modal{background:#fff;border-radius:6px;width:min(640px,100%);max-height:88vh;overflow:auto;box-shadow:0 12px 36px rgba(15,23,42,.22)}',
    '.qa-drawer{background:#fff;border-radius:6px;width:min(1120px,100%);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 12px 36px rgba(15,23,42,.22)}',
    '.qa-mh{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #e5e6eb}',
    '.qa-mh h4{margin:0;font-size:14px;font-weight:600;color:#1f2329}',
    '.qa-mb{padding:14px 16px;overflow:auto;flex:1}',
    '.qa-mf{display:flex;justify-content:flex-end;gap:8px;padding:10px 16px;border-top:1px solid #e5e6eb}',
    '.qa-dfilters{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid #f2f3f5}',
    '.qa-afilters{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;padding:9px 16px;background:#fafbfc;border-bottom:1px solid #f2f3f5;font-size:12px;color:#4e5969}',
    '.qa-afilters .qa-field{gap:4px}',
    '.qa-input-sm{height:26px;padding:0 6px;font-size:12px;width:132px}',
    '.qa-input-md{height:26px;padding:0 6px;font-size:12px;width:210px}',
    '.qa-input-sm[type=date]{width:132px}',
    '.qa-dbody{padding:12px 16px;overflow:auto;flex:1}',
    '.qa-kw{width:240px}',
    '.qa-count{font-size:12px;color:#86909c}',
    '.qa-grid2{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px}',
    '.qa-span2{grid-column:span 2}',
    '.qa-note{font-size:11.5px;color:#86909c;line-height:1.7;background:#fafbfc;border-left:3px solid #165dff;padding:7px 10px;border-radius:0 3px 3px 0;margin:8px 0}',
    '.qa-inline-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}',
    /* 数/率互斥：模式切换紧跟「指标」标签，与类内指标 chip 同一行 */
    '.qa-mode-seg{margin-right:4px}',
    '.qa-mode-seg .qa-seg-btn{padding:2px 10px;font-size:12px}',
    '.qa-metric-label{margin-left:6px}',
    '.qa-fline-sort{border-top:1px dashed #f2f3f5;padding-top:8px}',
    '.qa-h5{margin:14px 0 8px;font-size:13px;color:#1f2329}',
    '.qa-kv{width:100%;border-collapse:collapse;font-size:12px}',
    '.qa-kv th{width:110px;text-align:left;color:#86909c;font-weight:400;padding:5px 8px;background:#fafbfc;border:1px solid #f2f3f5}',
    '.qa-kv td{padding:5px 8px;border:1px solid #f2f3f5;color:#1f2329}',
    '@media(max-width:900px){.qa-grid2{grid-template-columns:1fr}.qa-span2{grid-column:span 1}}'
  ].join('');

  function injectStyles() {
    if (document.getElementById('qa-css')) return;
    var el = document.createElement('style');
    el.id = 'qa-css';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  /* ==================== 启动 ==================== */
  injectStyles();
  mount();

})();




