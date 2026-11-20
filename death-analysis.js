/* death-analysis.js — 死亡信息管理 ▸ 死亡信息分析
 *
 * 页面两段：
 *   A. 死亡趋势可视化：配置创建 / 编辑 / 删除 / 查询（视图ID、图表类型）/ 缓存刷新 / 图表展示（折线、柱状）
 *   B. 死亡与发病关联分析：任务创建 / 编辑 / 删除 / 结果查询（关联ID、死亡ID、发病ID）/ 详情 / 导出（表格、PDF）/ 综合报告（Word、PDF）
 *
 * 数据本机保存（localStorage），趋势数据为演示口径（与全站现有模块一致）。
 * 接入方式与 clinical-archive-module.js 相同：注入样式 + 包裹 window.renderPage。
 */
(function () {
  'use strict';

  /* ==================== 工具 ==================== */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function nfmt(v) { return (v == null || v === '' || isNaN(Number(v))) ? '—' : Number(v).toLocaleString('zh-CN'); }
  function pct(v) { var s = (Math.round(Number(v) * 10) / 10).toFixed(1); return s.replace(/\.0$/, '') + '%'; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function dateStamp() { var d = new Date(); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
  function toastMsg(msg, type) { if (typeof window.toast === 'function') window.toast(msg, type || 'success'); }
  function confirmBox(title, text, onOk) {
    if (typeof window.showConfirm === 'function') window.showConfirm(title, text, onOk);
    else if (window.confirm(text)) onOk();
  }
  function valOf(id) { var el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value) : ''; }
  function hash(s) {
    var h = 2166136261;
    String(s).split('').forEach(function (c) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); });
    return Math.abs(h);
  }
  function monthsBetween(a, b) {
    if (!a || !b) return null;
    var d1 = new Date(a + 'T00:00:00'), d2 = new Date(b + 'T00:00:00');
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return null;
    var days = (d2 - d1) / 86400000;
    if (days < 0) return null;
    return Math.round(days / 30.44 * 10) / 10;
  }
  function relSummary(r) {
    var m = monthsBetween(r.firstDiag, r.deathTime);
    return r.deathId + ' ↔ ' + r.onsetId + '：首次诊断至死亡 ' + (m == null ? '—' : m + ' 个月') +
      '，病死率 ' + pct(r.fatality) + (Number(r.fatality) >= 90 ? '，属高风险。' : '。');
  }
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function toCsv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) { toastMsg('导出失败，请重试', 'error'); return false; }
  }
  function printDoc(html, tip) {
    var f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open(); d.write(html); d.close();
    setTimeout(function () {
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* 打印被拦截时静默 */ }
      setTimeout(function () { f.remove(); }, 1500);
    }, 250);
    if (tip) toastMsg(tip);
  }

  /* ==================== 演示数据 ==================== */
  var DIM_ORDER = ['地区×年份', '癌种×年份', '性别×年份', '年龄组×年份', '判定结果×年份'];
  var DIM = {
    '地区×年份': { values: [
      ['南昌市', 2980], ['赣州市', 2710], ['上饶市', 2310], ['宜春市', 1930], ['九江市', 1650],
      ['吉安市', 1490], ['抚州市', 1300], ['萍乡市', 980], ['景德镇市', 760], ['新余市', 560], ['鹰潭市', 520]
    ] },
    '癌种×年份': { values: [
      ['肺', 4860], ['胃', 2620], ['肝', 2410], ['食管', 1520], ['结直肠', 1210], ['乳腺', 780], ['宫颈', 640]
    ] },
    '性别×年份': { values: [['男', 12600], ['女', 7300]] },
    '年龄组×年份': { values: [['0-44岁', 620], ['45-59岁', 3920], ['60-69岁', 6740], ['70岁以上', 8620]] },
    // T11：肿瘤相关死亡判定结果随时间趋势（演示口径，与本页其它趋势维度一致）
    '判定结果×年份': { values: [
      ['是（肿瘤相关）', 7820], ['否', 10640], ['待定', 1380]
    ] }
  };

  var SEED_VIZ = [
    { id: 'VZ-001', type: '折线图', dims: '地区×年份', yearFrom: 2020, yearTo: 2025, isPublic: '否', cachedAt: '2026-11-17 16:40' },
    { id: 'VZ-002', type: '柱状图', dims: '癌种×年份', yearFrom: 2021, yearTo: 2025, isPublic: '是', cachedAt: '2026-11-17 16:42' },
    { id: 'VZ-003', type: '折线图', dims: '性别×年份', yearFrom: 2020, yearTo: 2025, isPublic: '否', cachedAt: '2026-11-17 18:05' },
    { id: 'VZ-004', type: '折线图', dims: '判定结果×年份', yearFrom: 2022, yearTo: 2025, isPublic: '否', cachedAt: '2026-11-19 09:10' }
  ];
  var SEED_REL = [
    { id: 'RL-001', deathId: 'D-2026-000871', onsetId: 'O-2026-000210', firstDiag: '2024-03-12', deathTime: '2026-06-28', fatality: 100, period: '年度', status: '已审核', calcTime: '2026-10-30 09:30' },
    { id: 'RL-002', deathId: 'D-2025-000904', onsetId: 'O-2025-000318', firstDiag: '2023-09-20', deathTime: '2025-07-15', fatality: 92.3, period: '季度', status: '待审核', calcTime: '2026-10-30 11:48' },
    { id: 'RL-003', deathId: 'D-2024-001033', onsetId: 'O-2024-000455', firstDiag: '2020-11-08', deathTime: '2024-08-02', fatality: 87.5, period: '年度', status: '已审核', calcTime: '2026-10-29 16:10' }
  ];

  /* ==================== 本机存储 ==================== */
  var KEY = 'jx.death-analysis.v1';
  var S = { version: 1, viz: [], rel: [] };
  (function load() {
    var raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (raw && raw.version === 1 && Array.isArray(raw.viz) && Array.isArray(raw.rel)) { S = raw; return; }
    S.viz = SEED_VIZ.map(function (r) { return Object.assign({}, r); });
    S.rel = SEED_REL.map(function (r) { var c = Object.assign({}, r); c.summary = relSummary(c); return c; });
    try { window.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 存储不可用时仅内存演示 */ }
  })();
  function persist() {
    try { window.localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toastMsg('本机保存失败，本次修改仅当前页面有效', 'error'); }
  }
  function nextId(list, prefix) {
    var max = 0;
    list.forEach(function (r) {
      var m = /-(\d+)$/.exec(r.id || '');
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return prefix + '-' + ('000' + (max + 1)).slice(-3);
  }
  function findViz(id) { return S.viz.filter(function (v) { return v.id === id; })[0] || null; }
  function findRel(id) { return S.rel.filter(function (r) { return r.id === id; })[0] || null; }

  /* ==================== 查询状态 ==================== */
  var Q = { vizKw: '', vizType: '', vizId: '', cat: '', relId: '', deathId: '', onsetId: '' };

  function visibleViz() {
    var kw = String(Q.vizKw || '').toUpperCase();
    return S.viz.filter(function (v) {
      if (kw && String(v.id).toUpperCase().indexOf(kw) < 0) return false;
      if (Q.vizType && v.type !== Q.vizType) return false;
      return true;
    });
  }
  function visibleRel() {
    var id = String(Q.relId || '').toUpperCase();
    var d = String(Q.deathId || '').toUpperCase();
    var o = String(Q.onsetId || '').toUpperCase();
    return S.rel.filter(function (r) {
      if (id && String(r.id).toUpperCase().indexOf(id) < 0) return false;
      if (d && String(r.deathId).toUpperCase().indexOf(d) < 0) return false;
      if (o && String(r.onsetId).toUpperCase().indexOf(o) < 0) return false;
      return true;
    });
  }
  function currentViz() {
    var list = visibleViz();
    if (!list.length) { Q.vizId = ''; return null; }
    var hit = list.filter(function (v) { return v.id === Q.vizId; })[0];
    if (!hit) {
      Q.vizId = list[0].id;
      Q.cat = '';
      hit = list[0];
    }
    return hit;
  }
  function catOf(view) {
    var def = DIM[view.dims] || DIM[DIM_ORDER[0]];
    var names = def.values.map(function (x) { return x[0]; });
    if (names.indexOf(Q.cat) < 0) Q.cat = names[0];
    return Q.cat;
  }

  /* ==================== 趋势图 ==================== */
  function seriesOf(view, value) {
    var years = [];
    for (var y = view.yearFrom; y <= view.yearTo; y++) years.push(y);
    var def = DIM[view.dims] || DIM[DIM_ORDER[0]];
    var hit = def.values.filter(function (x) { return x[0] === value; })[0] || def.values[0];
    var values = years.map(function (year) {
      var growth = Math.pow(1.023, year - 2020);
      var jitter = 1 + ((hash(view.id + '|' + hit[0] + '|' + year) % 7) - 3) / 100;
      return Math.round(hit[1] * growth * jitter);
    });
    return { years: years, values: values, name: hit[0] };
  }
  function niceStep(raw) {
    if (!(raw > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / p;
    var m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return m * p;
  }
  function chartSVG(view, series) {
    var W = 880, H = 320, L = 60, R = 20, T = 22, B = 42;
    var plotW = W - L - R, plotH = H - T - B;
    var maxV = Math.max.apply(null, series.values.concat([1]));
    var step = niceStep(maxV / 4);
    var top = Math.ceil(maxV / step) * step;
    var ticks = Math.max(1, Math.round(top / step));
    var parts = ['<text x="8" y="14" class="dax-axis">例</text>'];
    for (var i = 0; i <= ticks; i++) {
      var val = step * i;
      var gy = T + plotH - plotH * i / ticks;
      parts.push('<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) +
        '" stroke="' + (i === 0 ? '#cbd5e1' : '#eef2f7') + '"/>');
      parts.push('<text x="' + (L - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" class="dax-axis">' +
        nfmt(val) + '</text>');
    }
    var n = series.years.length;
    var isBar = view.type === '柱状图';
    var stepX = n > 1 ? plotW / (n - 1) : 0;
    var pts = series.years.map(function (year, i) {
      var x = isBar ? L + plotW * (i + 0.5) / n : (n > 1 ? L + stepX * i : L + plotW / 2);
      var h = top ? series.values[i] / top * plotH : 0;
      return { x: x, y: T + plotH - h, h: h, v: series.values[i], year: year, i: i };
    });
    pts.forEach(function (p) {
      parts.push('<text x="' + p.x.toFixed(1) + '" y="' + (H - B + 22) + '" text-anchor="middle" class="dax-axis">' +
        p.year + '</text>');
    });
    if (isBar) {
      var bw = Math.min(46, (plotW / n) * 0.45);
      pts.forEach(function (p) {
        parts.push('<rect x="' + (p.x - bw / 2).toFixed(1) + '" y="' + p.y.toFixed(1) + '" width="' + bw.toFixed(1) +
          '" height="' + Math.max(0, p.h).toFixed(1) + '" rx="2" fill="#4d6d96"/>');
        parts.push('<text x="' + p.x.toFixed(1) + '" y="' + (p.y - 8).toFixed(1) + '" text-anchor="middle" class="dax-val">' +
          nfmt(p.v) + '</text>');
      });
    } else {
      var d = pts.map(function (p, i2) { return (i2 ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      parts.push('<path d="' + d + '" fill="none" stroke="#3d5a80" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>');
      pts.forEach(function (p) {
        var lx = p.x, anchor = 'middle';
        if (n > 1 && p.i === 0) { lx = p.x + 4; anchor = 'start'; }
        if (n > 1 && p.i === n - 1) { lx = p.x - 4; anchor = 'end'; }
        parts.push('<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.5" fill="#fff" stroke="#3d5a80" stroke-width="2"/>');
        parts.push('<text x="' + lx.toFixed(1) + '" y="' + (p.y - 10).toFixed(1) + '" text-anchor="' + anchor + '" class="dax-val">' +
          nfmt(p.v) + '</text>');
      });
    }
    return '<svg class="dax-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(view.id) + ' 死亡数趋势">' + parts.join('') + '</svg>';
  }

  /* ==================== 页面 ==================== */
  function statusBadge(status) {
    var ok = status === '已审核';
    return '<span class="badge ' + (ok ? 'badge-success' : 'badge-warning') + '">' + esc(status || '待审核') + '</span>';
  }
  function vizFilterBar() {
    var types = ['折线图', '柱状图'];
    return '<div class="filter-toolbar">' +
      '<div class="form-group" style="width:200px"><label>视图ID</label>' +
      '<input id="daxVizKw" value="' + esc(Q.vizKw) + '" placeholder="全部" onkeydown="if(event.key===\'Enter\')DEATH_ANALYSIS.vizQuery()"></div>' +
      '<div class="form-group" style="width:150px"><label>图表类型</label>' +
      '<select id="daxVizType" onchange="DEATH_ANALYSIS.vizQuery()"><option value="">全部</option>' +
      types.map(function (t) { return '<option value="' + t + '"' + (Q.vizType === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.vizQuery()">查询</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="DEATH_ANALYSIS.vizReset()">重置</button>' +
      '</div></div>';
  }
  function vizTable(list, sel) {
    var rows = list.map(function (v) {
      return '<tr class="' + (sel && v.id === sel.id ? 'dax-row-active' : '') + '">' +
        '<td><a href="javascript:void(0)" class="dax-link" onclick="DEATH_ANALYSIS.selectViz(\'' + esc(v.id) + '\')">' + esc(v.id) + '</a></td>' +
        '<td>' + esc(v.type) + '</td><td>' + esc(v.dims) + '</td><td>' + v.yearFrom + '–' + v.yearTo + '</td>' +
        '<td>' + esc(v.isPublic) + '</td><td>' + esc(v.cachedAt) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-ghost btn-xs" onclick="DEATH_ANALYSIS.openVizForm(\'' + esc(v.id) + '\')">编辑</button> ' +
        '<button class="btn btn-outline btn-xs" onclick="DEATH_ANALYSIS.refreshViz(\'' + esc(v.id) + '\')">刷新缓存</button> ' +
        '<button class="btn btn-danger btn-xs" onclick="DEATH_ANALYSIS.deleteViz(\'' + esc(v.id) + '\')">删除</button>' +
        '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table dax-table" style="min-width:900px"><thead><tr>' +
      '<th>视图ID</th><th>图表类型</th><th>维度组合</th><th>时间范围</th><th>是否公开</th><th>缓存时间</th><th class="sticky-col">操作</th>' +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="7" class="dax-empty">暂无可视化配置</td></tr>') + '</tbody></table></div>';
  }
  function chartPanel(v) {
    var def = DIM[v.dims] || DIM[DIM_ORDER[0]];
    var cat = catOf(v);
    var series = seriesOf(v, cat);
    return '<div class="panel">' +
      '<div class="panel-header dax-chart-head">' +
      '<span class="dax-chart-title">' + esc(v.id) + ' · ' + esc(v.type) + ' · ' + esc(v.dims) + ' · ' +
      v.yearFrom + '–' + v.yearTo + '</span>' +
      '<span class="dax-chart-tools"><select class="dax-inline-select" onchange="DEATH_ANALYSIS.setCat(this.value)">' +
      def.values.map(function (x) {
        return '<option value="' + esc(x[0]) + '"' + (x[0] === cat ? ' selected' : '') + '>' + esc(x[0]) + '</option>';
      }).join('') + '</select></span></div>' +
      '<div class="panel-body dax-chart-body">' + chartSVG(v, series) + '</div>' +
      '<div class="dax-chart-foot">缓存 ' + esc(v.cachedAt) + '</div>' +
      '</div>';
  }
  function relFilterBar() {
    return '<div class="filter-toolbar">' +
      '<div class="form-group" style="width:170px"><label>关联ID</label>' +
      '<input id="daxRelId" value="' + esc(Q.relId) + '" placeholder="全部" onkeydown="if(event.key===\'Enter\')DEATH_ANALYSIS.relQuery()"></div>' +
      '<div class="form-group" style="width:190px"><label>死亡ID</label>' +
      '<input id="daxDeathId" value="' + esc(Q.deathId) + '" placeholder="全部" onkeydown="if(event.key===\'Enter\')DEATH_ANALYSIS.relQuery()"></div>' +
      '<div class="form-group" style="width:190px"><label>发病ID</label>' +
      '<input id="daxOnsetId" value="' + esc(Q.onsetId) + '" placeholder="全部" onkeydown="if(event.key===\'Enter\')DEATH_ANALYSIS.relQuery()"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.relQuery()">查询</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="DEATH_ANALYSIS.relReset()">重置</button>' +
      '</div></div>';
  }
  function relTable(list) {
    var rows = list.map(function (r) {
      return '<tr>' +
        '<td>' + esc(r.id) + '</td><td>' + esc(r.deathId) + '</td><td>' + esc(r.onsetId) + '</td>' +
        '<td>' + esc(r.firstDiag) + '</td><td>' + esc(r.deathTime) + '</td>' +
        '<td>' + pct(r.fatality) + '</td><td>' + esc(r.period) + '</td><td>' + statusBadge(r.status) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-ghost btn-xs" onclick="DEATH_ANALYSIS.openRelDetail(\'' + esc(r.id) + '\')">详情</button> ' +
        '<button class="btn btn-ghost btn-xs" onclick="DEATH_ANALYSIS.openRelForm(\'' + esc(r.id) + '\')">编辑</button> ' +
        '<button class="btn btn-danger btn-xs" onclick="DEATH_ANALYSIS.deleteRel(\'' + esc(r.id) + '\')">删除</button>' +
        '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table dax-table" style="min-width:930px"><thead><tr>' +
      '<th>关联ID</th><th>死亡ID</th><th>发病ID</th><th>首次诊断</th><th>死亡时间</th><th>病死率</th>' +
      '<th>分析周期</th><th>审核状态</th><th class="sticky-col">操作</th>' +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="9" class="dax-empty">暂无关联分析任务</td></tr>') + '</tbody></table></div>';
  }
  function pageHtml() {
    var vizList = visibleViz();
    var sel = currentViz();
    var relList = visibleRel();
    return '<div class="dax-page">' +
      '<div class="page-toolbar"><div class="dax-sec-title">死亡趋势可视化</div>' +
      '<div class="toolbar-actions"><button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.openVizForm(\'\')">生成趋势图表</button></div></div>' +
      '<div class="panel"><div class="panel-body">' + vizFilterBar() + vizTable(vizList, sel) + '</div></div>' +
      (sel ? chartPanel(sel) : '') +
      '<div class="page-toolbar" style="margin-top:6px"><div class="dax-sec-title">死亡与发病关联分析</div>' +
      '<div class="toolbar-actions">' +
      '<button class="btn btn-outline btn-sm" onclick="DEATH_ANALYSIS.exportCsv()">导出表格</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DEATH_ANALYSIS.exportPdf()">导出PDF</button>' +
      '<button class="btn btn-outline btn-sm" onclick="DEATH_ANALYSIS.openReport()">生成综合报告</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.openRelForm(\'\')">新建关联任务</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' + relFilterBar() + relTable(relList) + '</div></div>' +
      '</div>';
  }
  function paint() {
    var box = document.getElementById('pageContainer');
    if (!box) return;
    box.innerHTML = pageHtml();
    var main = document.getElementById('mainContent');
    if (main) main.scrollTop = 0;
  }

  /* ==================== 弹窗 ==================== */
  var MODAL = null;
  function closeModal() {
    if (MODAL) { MODAL.remove(); MODAL = null; }
  }
  function openModal(title, body, footer, wide) {
    closeModal();
    var mask = document.createElement('div');
    mask.className = 'dax-mask';
    mask.innerHTML = '<div class="dax-modal' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="dax-modal-h"><span>' + esc(title) + '</span>' +
      '<button type="button" class="dax-x" aria-label="关闭" onclick="DEATH_ANALYSIS.closeModal()">×</button></div>' +
      '<div class="dax-modal-b">' + body + '</div>' +
      (footer ? '<div class="dax-modal-f">' + footer + '</div>' : '') + '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeModal(); });
    MODAL = mask;
    var first = mask.querySelector('input:not([readonly]),select');
    if (first) first.focus();
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && MODAL) closeModal();
  });

  function yearOptions(selected) {
    var html = '';
    for (var y = 2020; y <= 2026; y++) {
      html += '<option value="' + y + '"' + (y === Number(selected) ? ' selected' : '') + '>' + y + '</option>';
    }
    return html;
  }
  function optionList(items, selected) {
    return items.map(function (x) {
      return '<option value="' + esc(x) + '"' + (x === selected ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('');
  }
  function openVizForm(id) {
    var rec = id ? findViz(id) : null;
    if (id && !rec) { toastMsg('配置不存在', 'error'); return; }
    var body = '<form id="daxVizForm" onsubmit="return false"><div class="dax-form-grid">' +
      '<div class="form-group"><label>视图ID</label><input id="daxFId" value="' +
      esc(rec ? rec.id : nextId(S.viz, 'VZ')) + '" readonly></div>' +
      '<div class="form-group"><label>图表类型</label><select id="daxFType">' +
      optionList(['折线图', '柱状图'], rec ? rec.type : '折线图') + '</select></div>' +
      '<div class="form-group"><label>维度组合</label><select id="daxFDims">' +
      optionList(DIM_ORDER, rec ? rec.dims : DIM_ORDER[0]) + '</select></div>' +
      '<div class="form-group"><label>是否公开</label><select id="daxFPublic">' +
      optionList(['否', '是'], rec ? rec.isPublic : '否') + '</select></div>' +
      '<div class="form-group span2"><label>时间范围</label><div class="dax-year-range">' +
      '<select id="daxFFrom">' + yearOptions(rec ? rec.yearFrom : 2020) + '</select><span>—</span>' +
      '<select id="daxFTo">' + yearOptions(rec ? rec.yearTo : 2025) + '</select></div></div>' +
      '</div></form>';
    openModal(rec ? '编辑趋势可视化配置' : '生成趋势图表', body,
      '<button class="btn btn-ghost btn-sm" onclick="DEATH_ANALYSIS.closeModal()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.saveViz(\'' + (rec ? rec.id : '') + '\')">保存</button>');
  }
  function openRelForm(id) {
    var rec = id ? findRel(id) : null;
    if (id && !rec) { toastMsg('关联任务不存在', 'error'); return; }
    var body = '<form id="daxRelForm" onsubmit="return false"><div class="dax-form-grid">' +
      '<div class="form-group"><label>关联ID</label><input id="daxRId" value="' +
      esc(rec ? rec.id : nextId(S.rel, 'RL')) + '" readonly></div>' +
      '<div class="form-group"><label>分析周期</label><select id="daxRPeriod">' +
      optionList(['季度', '年度'], rec ? rec.period : '年度') + '</select></div>' +
      '<div class="form-group"><label>死亡ID</label><input id="daxRDeath" value="' + esc(rec ? rec.deathId : '') +
      '" placeholder="D-2026-000871"></div>' +
      '<div class="form-group"><label>发病ID</label><input id="daxROnset" value="' + esc(rec ? rec.onsetId : '') +
      '" placeholder="O-2026-000210"></div>' +
      '<div class="form-group"><label>首次诊断时间</label><input type="date" id="daxRDiag" value="' +
      esc(rec ? rec.firstDiag : '') + '"></div>' +
      '<div class="form-group"><label>死亡时间</label><input type="date" id="daxRDeathTime" value="' +
      esc(rec ? rec.deathTime : '') + '"></div>' +
      '<div class="form-group span2"><label>病死率（%）</label><input type="number" id="daxRFatality" min="0" max="100" step="0.1" value="' +
      (rec ? rec.fatality : 100) + '"></div>' +
      '</div></form>';
    openModal(rec ? '编辑关联分析任务' : '新建关联分析任务', body,
      '<button class="btn btn-ghost btn-sm" onclick="DEATH_ANALYSIS.closeModal()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.saveRel(\'' + (rec ? rec.id : '') + '\')">保存</button>');
  }
  function fact(k, vHtml) {
    return '<div class="dax-fact"><span class="k">' + esc(k) + '</span><span class="v">' + vHtml + '</span></div>';
  }
  function openRelDetail(id) {
    var r = findRel(id);
    if (!r) { toastMsg('关联任务不存在', 'error'); return; }
    var m = monthsBetween(r.firstDiag, r.deathTime);
    var body = '<div class="dax-facts">' +
      fact('关联ID', esc(r.id)) + fact('审核状态', statusBadge(r.status)) +
      fact('死亡ID', esc(r.deathId)) + fact('发病ID', esc(r.onsetId)) +
      fact('首次诊断时间', esc(r.firstDiag)) + fact('死亡时间', esc(r.deathTime)) +
      fact('生存月数', m == null ? '—' : m + ' 个月') + fact('病死率', pct(r.fatality)) +
      fact('分析周期', esc(r.period)) + fact('计算时间', esc(r.calcTime)) +
      '</div><div class="dax-summary"><div class="dax-summary-h">分析摘要</div><div>' +
      esc(r.summary || relSummary(r)) + '</div></div>';
    openModal('关联分析详情 · ' + r.id, body,
      '<button class="btn btn-ghost btn-sm" onclick="DEATH_ANALYSIS.closeModal()">关闭</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.openRelForm(\'' + esc(r.id) + '\')">编辑</button>');
  }

  /* ==================== 编辑保存 ==================== */
  function saveViz(editId) {
    var type = valOf('daxFType'), dims = valOf('daxFDims');
    var yf = parseInt(valOf('daxFFrom'), 10), yt = parseInt(valOf('daxFTo'), 10);
    var pub = valOf('daxFPublic');
    if (!DIM[dims]) { toastMsg('请选择维度组合', 'error'); return; }
    if (!(yf <= yt)) { toastMsg('开始年份不能晚于结束年份', 'error'); return; }
    if (editId) {
      var rec = findViz(editId);
      if (!rec) { toastMsg('配置不存在', 'error'); return; }
      rec.type = type; rec.dims = dims; rec.yearFrom = yf; rec.yearTo = yt; rec.isPublic = pub;
      rec.cachedAt = nowStr();
      persist();
      Q.vizId = rec.id; Q.cat = '';
      closeModal(); paint();
      toastMsg('趋势可视化配置已更新');
    } else {
      var created = {
        id: nextId(S.viz, 'VZ'), type: type, dims: dims, yearFrom: yf, yearTo: yt,
        isPublic: pub, cachedAt: nowStr()
      };
      S.viz.unshift(created);
      persist();
      Q.vizKw = ''; Q.vizType = ''; Q.vizId = created.id; Q.cat = '';
      closeModal(); paint();
      toastMsg('已生成趋势图表');
    }
  }
  function saveRel(editId) {
    var deathId = valOf('daxRDeath').trim();
    var onsetId = valOf('daxROnset').trim();
    var firstDiag = valOf('daxRDiag');
    var deathTime = valOf('daxRDeathTime');
    var fatality = parseFloat(valOf('daxRFatality'));
    var period = valOf('daxRPeriod');
    if (!deathId) { toastMsg('请填写死亡ID', 'error'); return; }
    if (!onsetId) { toastMsg('请填写发病ID', 'error'); return; }
    if (!firstDiag || !deathTime) { toastMsg('请填写首次诊断时间与死亡时间', 'error'); return; }
    if (firstDiag > deathTime) { toastMsg('首次诊断时间不能晚于死亡时间', 'error'); return; }
    if (!isFinite(fatality) || fatality < 0 || fatality > 100) { toastMsg('病死率需在 0–100 之间', 'error'); return; }
    var rec;
    if (editId) {
      rec = findRel(editId);
      if (!rec) { toastMsg('关联任务不存在', 'error'); return; }
      rec.deathId = deathId; rec.onsetId = onsetId; rec.firstDiag = firstDiag; rec.deathTime = deathTime;
      rec.fatality = fatality; rec.period = period;
    } else {
      rec = {
        id: nextId(S.rel, 'RL'), deathId: deathId, onsetId: onsetId, firstDiag: firstDiag,
        deathTime: deathTime, fatality: fatality, period: period, status: '待审核'
      };
      S.rel.unshift(rec);
      Q.relId = ''; Q.deathId = ''; Q.onsetId = '';
    }
    rec.calcTime = nowStr();
    rec.summary = relSummary(rec);
    persist();
    if (editId && !visibleRel().some(function (x) { return x.id === editId; })) {
      Q.relId = ''; Q.deathId = ''; Q.onsetId = '';
    }
    closeModal(); paint();
    toastMsg(editId ? '关联分析任务已更新' : '关联分析任务已创建');
  }

  /* ==================== 导出与报告 ==================== */
  function htmlTable(headers, rows) {
    return '<table><thead><tr>' + headers.map(function (h) {
      return '<th>' + esc(h) + '</th>';
    }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.map(function (r) {
      return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + headers.length + '">—</td></tr>') + '</tbody></table>';
  }
  var DOC_CSS = 'body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#1f2329;font-size:13px;line-height:1.8;padding:28px 34px}' +
    'h1{font-size:20px;text-align:center;margin:0 0 4px}' +
    '.meta{text-align:center;color:#64748b;font-size:12px;margin-bottom:20px}' +
    'h3{font-size:14px;margin:18px 0 8px;padding-left:8px;border-left:3px solid #3d5a80}' +
    'table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0}' +
    'th,td{border:1px solid #cbd5e1;padding:6px 9px;text-align:left}' +
    'th{background:#f1f5f9;font-weight:600}' +
    '.conclusion{background:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #3d5a80;padding:10px 12px;line-height:1.8}' +
    '.muted{color:#64748b}' +
    '@media print{body{padding:0}}';

  function reportModel() {
    var list = visibleRel();
    var map = {}, years = [];
    list.forEach(function (r) {
      var y = (r.deathTime || '').slice(0, 4) || '未填';
      if (!map[y]) { map[y] = []; years.push(y); }
      map[y].push(r);
    });
    years.sort(function (a, b) {
      if (a === '未填') return 1;
      if (b === '未填') return -1;
      return a < b ? -1 : 1;
    });
    var rows = years.map(function (y) {
      var arr = map[y];
      var sum = arr.reduce(function (s, r) { return s + Number(r.fatality); }, 0);
      return {
        year: y, count: arr.length, avg: arr.length ? sum / arr.length : 0,
        max: Math.max.apply(null, arr.map(function (r) { return Number(r.fatality); }))
      };
    });
    var high = list.filter(function (r) {
      var m = monthsBetween(r.firstDiag, r.deathTime);
      return Number(r.fatality) >= 90 || (m != null && m <= 6);
    });
    var avgAll = list.length ? list.reduce(function (s, r) { return s + Number(r.fatality); }, 0) / list.length : 0;
    var conclusion;
    if (!list.length) {
      conclusion = '本次范围内暂无可纳入的关联分析结果。';
    } else {
      var parts = ['本报告纳入 ' + list.length + ' 条关联分析任务，覆盖 ' + rows.length + ' 个死亡年度，平均病死率 ' + pct(avgAll) + '。'];
      if (rows.length > 1) {
        parts.push('病死率由 ' + rows[0].year + ' 年 ' + pct(rows[0].avg) + ' 变化至 ' +
          rows[rows.length - 1].year + ' 年 ' + pct(rows[rows.length - 1].avg) + '。');
      }
      parts.push('识别高风险 ' + high.length + ' 条（病死率 ≥ 90% 或生存 ≤ 6 个月）' +
        (high.length ? '，建议纳入重点随访与干预。' : '。'));
      conclusion = parts.join('');
    }
    return { list: list, rows: rows, high: high, avgAll: avgAll, conclusion: conclusion };
  }
  function reportBodyHtml(m) {
    return '<h3>一、关联趋势</h3>' +
      (m.rows.length ? htmlTable(['年度', '关联分析数'], m.rows.map(function (r) {
        return [esc(r.year), nfmt(r.count)];
      })) : '<p class="muted">—</p>') +
      '<h3>二、病死率变化</h3>' +
      (m.rows.length ? htmlTable(['年度', '平均病死率', '最高病死率'], m.rows.map(function (r) {
        return [esc(r.year), pct(r.avg), pct(r.max)];
      })) : '<p class="muted">—</p>') +
      '<h3>三、高风险人群识别</h3>' +
      (m.high.length ? htmlTable(['关联ID', '死亡ID', '病死率', '生存月数'], m.high.map(function (r) {
        var mo = monthsBetween(r.firstDiag, r.deathTime);
        return [esc(r.id), esc(r.deathId), pct(r.fatality), mo == null ? '—' : mo + ' 个月'];
      })) : '<p class="muted">本次范围内未识别到高风险关联。</p>') +
      '<h3>四、结论</h3><p class="conclusion">' + esc(m.conclusion) + '</p>';
  }
  function reportDocHtml() {
    var m = reportModel();
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>肿瘤死亡与发病关联分析综合报告</title>' +
      '<style>' + DOC_CSS + '</style></head><body>' +
      '<h1>肿瘤死亡与发病关联分析综合报告</h1>' +
      '<div class="meta">生成时间：' + esc(nowStr()) + '　纳入结果：' + m.list.length + ' 条</div>' +
      reportBodyHtml(m) + '</body></html>';
  }
  function resultDocHtml() {
    var list = visibleRel();
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>死亡与发病关联分析结果</title>' +
      '<style>' + DOC_CSS + '</style></head><body>' +
      '<h1>死亡与发病关联分析结果</h1>' +
      '<div class="meta">生成时间：' + esc(nowStr()) + '　共 ' + list.length + ' 条</div>' +
      htmlTable(['关联ID', '死亡ID', '发病ID', '首次诊断时间', '死亡时间', '病死率', '分析周期', '审核状态', '计算时间'],
        list.map(function (r) {
          return [esc(r.id), esc(r.deathId), esc(r.onsetId), esc(r.firstDiag), esc(r.deathTime),
            pct(r.fatality), esc(r.period), esc(r.status), esc(r.calcTime)];
        })) + '</body></html>';
  }

  /* ==================== 对外 API ==================== */
  window.DEATH_ANALYSIS = {
    /* A. 趋势可视化 */
    vizQuery: function () {
      var kw = document.getElementById('daxVizKw');
      var ty = document.getElementById('daxVizType');
      if (kw) Q.vizKw = kw.value.trim();
      if (ty) Q.vizType = ty.value;
      paint();
    },
    vizReset: function () {
      Q.vizKw = ''; Q.vizType = ''; Q.vizId = ''; Q.cat = '';
      paint();
    },
    selectViz: function (id) {
      Q.vizId = id; Q.cat = '';
      paint();
    },
    setCat: function (value) {
      Q.cat = value;
      paint();
    },
    openVizForm: openVizForm,
    saveViz: saveViz,
    refreshViz: function (id) {
      var rec = findViz(id);
      if (!rec) { toastMsg('配置不存在', 'error'); return; }
      rec.cachedAt = nowStr();
      persist();
      paint();
      toastMsg('缓存已刷新：' + rec.id);
    },
    deleteViz: function (id) {
      var rec = findViz(id);
      if (!rec) { toastMsg('配置不存在', 'error'); return; }
      confirmBox('删除趋势可视化配置', '确定删除 ' + rec.id + '？删除后该图表不再展示。', function () {
        S.viz = S.viz.filter(function (v) { return v.id !== id; });
        if (Q.vizId === id) { Q.vizId = ''; Q.cat = ''; }
        persist();
        paint();
        toastMsg('已删除 ' + id);
      });
    },

    /* B. 关联分析 */
    relQuery: function () {
      var a = document.getElementById('daxRelId');
      var b = document.getElementById('daxDeathId');
      var c = document.getElementById('daxOnsetId');
      if (a) Q.relId = a.value.trim();
      if (b) Q.deathId = b.value.trim();
      if (c) Q.onsetId = c.value.trim();
      paint();
    },
    relReset: function () {
      Q.relId = ''; Q.deathId = ''; Q.onsetId = '';
      paint();
    },
    openRelForm: openRelForm,
    saveRel: saveRel,
    openRelDetail: openRelDetail,
    deleteRel: function (id) {
      var rec = findRel(id);
      if (!rec) { toastMsg('关联任务不存在', 'error'); return; }
      confirmBox('删除关联分析任务', '确定删除 ' + rec.id + '？', function () {
        S.rel = S.rel.filter(function (r) { return r.id !== id; });
        persist();
        paint();
        toastMsg('已删除 ' + id);
      });
    },
    exportCsv: function () {
      var list = visibleRel();
      if (!list.length) { toastMsg('当前筛选结果为空', 'error'); return; }
      var rows = [['关联ID', '死亡ID', '发病ID', '首次诊断时间', '死亡时间', '病死率(%)', '分析周期', '审核状态', '计算时间', '分析摘要']]
        .concat(list.map(function (r) {
          return [r.id, r.deathId, r.onsetId, r.firstDiag, r.deathTime,
            (Math.round(Number(r.fatality) * 10) / 10).toFixed(1), r.period, r.status, r.calcTime, r.summary || relSummary(r)];
        }));
      if (download('死亡与发病关联分析结果.csv', toCsv(rows), 'text/csv;charset=utf-8')) {
        toastMsg('已导出 ' + list.length + ' 条结果');
      }
    },
    exportPdf: function () {
      var list = visibleRel();
      if (!list.length) { toastMsg('当前筛选结果为空', 'error'); return; }
      printDoc(resultDocHtml(), '已打开打印窗口，选择「另存为 PDF」即可导出');
    },
    openReport: function () {
      var m = reportModel();
      if (!m.list.length) { toastMsg('当前筛选结果为空，无法生成报告', 'error'); return; }
      openModal('肿瘤死亡与发病关联分析综合报告',
        '<div class="dax-report">' + reportBodyHtml(m) + '</div>',
        '<button class="btn btn-outline btn-sm" onclick="DEATH_ANALYSIS.downloadReportWord()">下载 Word</button>' +
        '<button class="btn btn-outline btn-sm" onclick="DEATH_ANALYSIS.printReport()">打印 PDF</button>' +
        '<button class="btn btn-primary btn-sm" onclick="DEATH_ANALYSIS.closeModal()">关闭</button>', true);
    },
    downloadReportWord: function () {
      if (download('死亡与发病关联分析综合报告_' + dateStamp() + '.doc', reportDocHtml(), 'application/msword')) {
        toastMsg('已导出 Word 报告');
      }
    },
    printReport: function () {
      printDoc(reportDocHtml(), '已打开打印窗口，选择「另存为 PDF」即可导出');
    },
    closeModal: closeModal
  };

  /* ==================== 样式 ==================== */
  var style = document.createElement('style');
  style.id = 'dax-style';
  style.textContent = [
    '.dax-page{display:flex;flex-direction:column}',
    '.dax-sec-title{font-size:15px;font-weight:600;color:#1f2329}',
    '.dax-link{color:var(--primary);text-decoration:none}',
    '.dax-link:hover{text-decoration:underline}',
    '.dax-row-active,.dax-row-active:hover{background:#eff6ff!important}',
    '.dax-empty{text-align:center;padding:32px 0!important;color:#9aa8b8}',
    '.dax-table th,.dax-table td{padding:0 8px}',
    '.dax-chart-head{gap:12px}',
    '.dax-chart-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:13px;color:#1f2329}',
    '.dax-chart-tools{flex:0 0 auto}',
    '.dax-inline-select{height:30px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;color:#334155;font:inherit;font-size:12px}',
    '.dax-chart-body{padding:12px 18px 4px}',
    '.dax-chart-foot{padding:0 18px 12px;font-size:12px;color:#98a3b8}',
    '.dax-svg{display:block;width:100%;height:auto}',
    '.dax-axis{font-size:11px;fill:#86909c}',
    '.dax-val{font-size:11px;fill:#475569}',
    '.dax-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:120;display:flex;align-items:center;justify-content:center;padding:20px}',
    '.dax-modal{background:#fff;border-radius:8px;width:100%;max-width:620px;max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(15,23,42,.28)}',
    '.dax-modal.wide{max-width:880px}',
    '.dax-modal-h{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--border);font-weight:600;color:#1f2329}',
    '.dax-x{border:0;background:transparent;font-size:20px;line-height:1;color:#94a3b8;cursor:pointer;padding:0 4px}',
    '.dax-x:hover{color:#475569}',
    '.dax-modal-b{padding:16px 18px;overflow:auto}',
    '.dax-modal-f{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border);background:#f8fafc}',
    '.dax-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}',
    '.dax-form-grid .span2{grid-column:1/-1}',
    '.dax-year-range{display:flex;align-items:center;gap:8px}',
    '.dax-year-range select{flex:1 1 0}',
    '.dax-year-range span{color:#94a3b8}',
    '.dax-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}',
    '.dax-fact{display:flex;flex-direction:column;gap:3px;min-width:0}',
    '.dax-fact .k{font-size:12px;color:#86909c}',
    '.dax-fact .v{font-size:13px;font-weight:600;color:#1f2329;word-break:break-all}',
    '.dax-summary{margin-top:16px;padding:12px 14px;background:#f8fafc;border:1px solid #eef2f7;border-left:3px solid var(--primary);border-radius:4px}',
    '.dax-summary-h{font-size:12px;color:#86909c;margin-bottom:4px}',
    '.dax-summary div:last-child{font-size:13px;line-height:1.8;color:#334155}',
    '.dax-report{font-size:13px;line-height:1.7;color:#334155}',
    '.dax-report h3{font-size:14px;margin:16px 0 8px;padding-left:8px;border-left:3px solid var(--primary);color:#1f2329}',
    '.dax-report h3:first-child{margin-top:0}',
    '.dax-report table{width:100%;border-collapse:collapse;font-size:12px}',
    '.dax-report th,.dax-report td{border:1px solid #dbe3ec;padding:6px 9px;text-align:left}',
    '.dax-report th{background:#f8fafc;font-weight:600;color:#5b6673}',
    '.dax-report .conclusion{margin:0;padding:10px 12px;background:#f8fafc;border:1px solid #eef2f7;border-left:3px solid var(--primary);line-height:1.8}',
    '.dax-report .muted{color:#86909c}',
    '@media(max-width:760px){.dax-form-grid,.dax-facts{grid-template-columns:1fr}.dax-form-grid .span2{grid-column:auto}}'
  ].join('');
  document.head.appendChild(style);

  /* ==================== 路由接入 ==================== */
  var baseRender = window.renderPage;
  window.renderPage = function (id) {
    if (id === 'death-analysis') { paint(); return; }
    return baseRender ? baseRender.apply(this, arguments) : undefined;
  };
  window.addEventListener('hashchange', function () {
    if (decodeURIComponent(location.hash.slice(1)) === 'death-analysis') {
      if (typeof window.navigateTo === 'function') window.navigateTo('death-analysis');
      else paint();
    }
  });
})();