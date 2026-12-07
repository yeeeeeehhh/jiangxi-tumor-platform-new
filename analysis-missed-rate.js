/* analysis-missed-rate.js — 数据中心 ▸ 漏报率分析
 *
 * 一条闭环：选年度与地区 → 生成报告 → 分地区 / 分癌种漏报率表 → 导出 CSV。
 *
 * 口径（表头即口径，不另加说明段）：
 *   漏报率估算 = max(0, (参考 M/I − 实际 M/I) ÷ 参考 M/I × 100)
 *   参考 M/I = 0.70（NCCR 0.55~0.85 区间中值，见 DKH_DATA.qc.miMin/miMax）
 *   实际 M/I = 肿瘤死亡例数 ÷ 新发例数
 * 数据来源：
 *   地区与癌种例数 = window.CKData.agg / build（数据中心地市基线，11 市 × 6 年 × 15 部位）
 */
(function () {
  'use strict';
  if (window.__DA_MISS__) return;
  window.__DA_MISS__ = true;

  var PAGE = 'analysis-missed-rate';
  var REF_MI = 0.70;

  var state = { year: '', region: '360000', report: null, embedded: false };

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function now() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function dateStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }
  function say(m, t) { if (typeof window.toast === 'function') window.toast(m, t || 'success'); }

  function CK() { return window.CKData || null; }
  function years() {
    var c = CK();
    if (c && c.YEARS && c.YEARS.length) return c.YEARS.slice().sort(function (a, b) { return b - a; });
    var n = new Date().getFullYear(), a = [];
    for (var i = n - 5; i <= n; i++) a.push(i);
    return a.sort(function (x, y) { return y - x; });
  }
  function regions() {
    var c = CK(), out = [{ c: '360000', n: '全省' }];
    (c && c.CODES ? c.CODES : []).forEach(function (code) {
      var m = c.META[code];
      out.push({ c: code, n: m ? (m.f || m.n) : code });
    });
    return out;
  }
  function codesOf(region) {
    var c = CK();
    if (!c) return [];
    return (!region || region === '360000') ? c.CODES.slice() : [region];
  }

  function missRate(mi) {
    var v = (REF_MI - mi) / REF_MI * 100;
    return v > 0 ? v : 0;
  }
  function fInt(v) { return Math.round(v).toLocaleString('zh-CN'); }
  function fMi(v) { return (Math.round(v * 100) / 100).toFixed(2); }
  function fPct(v) { return (Math.round(v * 10) / 10).toFixed(1) + '%'; }

  function buildReport(year, region) {
    var c = CK();
    if (!c) return null;
    var codes = codesOf(region);
    var agg = c.agg(codes, Number(year));
    var allSite = region === '360000';

    var siteRows = (allSite ? codes : [region]).map(function (code) {
      var r = c.build(code, Number(year));
      return { name: r.full || r.name, cases: r.cases, deaths: r.deaths, mi: r.deaths / r.cases };
    }).sort(function (a, b) { return missRate(b.mi) - missRate(a.mi); });

    var total = { name: allSite ? '全省' : (siteRows[0] ? siteRows[0].name : '合计'), cases: agg.cases, deaths: agg.deaths, mi: agg.mi };

    var cancerRows = c.SITES.map(function (s, i) {
      var inc = agg.cases * agg.sites[i] / 100;
      var dth = agg.deaths * agg.sitesD[i] / 100;
      return { name: s.n + '（' + s.icd + '）', cases: inc, deaths: dth, mi: inc > 0 ? dth / inc : 0 };
    }).sort(function (a, b) { return missRate(b.mi) - missRate(a.mi); });

    return {
      year: Number(year), region: region, regionName: allSite ? '全省' : total.name,
      at: now(), total: total, sites: siteRows, cancers: cancerRows
    };
  }

  /* ==================== 样式（本页独立注入，不复用统计指标管理的 style id） ==================== */
  function styles() {
    if (document.getElementById('msrStyles')) return;
    var st = document.createElement('style');
    st.id = 'msrStyles';
    st.textContent = [
      '#pageContainer .ind-wrap{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:16px 18px}',
      '#pageContainer .ind-bar{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px}',
      '#pageContainer .ind-field{display:flex;flex-direction:column;gap:4px}',
      '#pageContainer .ind-field label{font-size:12px;color:#64748b}',
      '#pageContainer .ind-field select,#pageContainer .ind-field input{height:32px;padding:0 8px;border:1px solid #d6dee8;border-radius:4px;font-size:13px;color:#1f2937;background:#fff;min-width:128px}',
      '#pageContainer .ind-table{width:100%;border-collapse:collapse;font-size:13px}',
      '#pageContainer .ind-table th,#pageContainer .ind-table td{border-bottom:1px solid #e6ebf2;padding:8px 10px;text-align:left;vertical-align:top}',
      '#pageContainer .ind-table th{background:#f7f9fc;color:#475569;font-weight:600;font-size:12px;white-space:nowrap}',
      '#pageContainer .ind-table th.num{text-align:right}',
      '#pageContainer .ind-table td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '#pageContainer .ind-table td:first-child,#pageContainer .ind-table th:first-child{width:32%}',
      '#pageContainer .ind-table tr:hover td{background:#fafcff}',
      '#pageContainer .ind-empty{padding:28px 10px;text-align:center;color:#94a3b8;font-size:13px}',
      '#pageContainer .msr-head{display:flex;align-items:center;gap:12px;margin:2px 0 12px;flex-wrap:wrap}',
      '#pageContainer .msr-title{font-size:15px;font-weight:600;color:#1f2937}',
      '#pageContainer .msr-chip{font-size:12px;color:#475569;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:999px;padding:2px 10px}',
      '#pageContainer .msr-at{font-size:12px;color:#94a3b8}',
      '#pageContainer .msr-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}',
      '#pageContainer .msr-kpi-item{border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;background:#fbfdff}',
      '#pageContainer .msr-kpi-item span{font-size:12px;color:#64748b}',
      '#pageContainer .msr-kpi-item b{display:block;font-size:20px;color:#1e3a5f;font-variant-numeric:tabular-nums;margin-top:2px}',
      '#pageContainer .msr-sec{font-size:13px;font-weight:600;color:#334155;margin:16px 0 8px}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ==================== 渲染 ==================== */
  /* 内容体：筛选条 + 报告。独立页与「报卡质量监测 ▸ 漏报率分析」页签共用同一份。 */
  function bodyHtml() {
    if (!state.year) state.year = String(years()[0]);
    var r = state.report;
    return '<div class="ind-bar">' +
      '<div class="ind-field"><label>年度</label><select onchange="DAMiss.set(\'year\',this.value)">' +
      years().map(function (y) {
        return '<option value="' + y + '"' + (String(state.year) === String(y) ? ' selected' : '') + '>' + y + '</option>';
      }).join('') + '</select></div>' +
      '<div class="ind-field"><label>地区</label><select onchange="DAMiss.set(\'region\',this.value)">' +
      regions().map(function (x) {
        return '<option value="' + x.c + '"' + (state.region === x.c ? ' selected' : '') + '>' + esc(x.n) + '</option>';
      }).join('') + '</select></div>' +
      '<button class="btn btn-primary btn-sm" onclick="DAMiss.generate()">生成报告</button>' +
      (r ? '<div style="flex:1"></div><button class="btn btn-outline btn-sm" onclick="DAMiss.exportCsv()">导出 CSV</button>' : '') +
      '</div>' +
      (r ? reportHtml(r) : '<div class="ind-empty">暂无报告</div>');
  }

  function render() {
    styles();
    state.embedded = false;
    return '<div class="ind-wrap">' + bodyHtml() + '</div>';
  }

  /* 嵌入「报卡质量监测」页签：不再套一层白框，状态按质量监测页刷新 */
  function renderEmbedded() {
    styles();
    state.embedded = true;
    return bodyHtml();
  }

  function reportHtml(r) {
    var head = '<div class="msr-head"><span class="msr-title">' + r.year + ' 年 ' + esc(r.regionName) + ' 漏报率分析</span>' +
      '<span class="msr-chip">参考 M/I 0.70</span><span class="msr-at">' + esc(r.at) + '</span></div>';

    var kpi = '<div class="msr-kpi">' +
      '<div class="msr-kpi-item"><span>已报例数</span><b>' + fInt(r.total.cases) + '</b></div>' +
      '<div class="msr-kpi-item"><span>肿瘤死亡例数</span><b>' + fInt(r.total.deaths) + '</b></div>' +
      '<div class="msr-kpi-item"><span>M/I</span><b>' + fMi(r.total.mi) + '</b></div>' +
      '<div class="msr-kpi-item"><span>漏报率估算</span><b>' + fPct(missRate(r.total.mi)) + '</b></div>' +
      '</div>';

    var regionRows = r.sites.map(function (x) {
      return '<tr><td>' + esc(x.name) + '</td><td class="num">' + fInt(x.cases) + '</td><td class="num">' + fInt(x.deaths) +
        '</td><td class="num">' + fMi(x.mi) + '</td><td class="num"><b>' + fPct(missRate(x.mi)) + '</b></td></tr>';
    }).join('');
    var regionTable = '<div class="msr-sec">按地区</div>' +
      '<table class="ind-table"><thead><tr><th>地区</th><th class="num">已报例数</th><th class="num">死亡例数</th><th class="num">M/I</th><th class="num">漏报率估算</th></tr></thead><tbody>' +
      regionRows +
      '<tr><td><b>' + esc(r.total.name) + '</b></td><td class="num"><b>' + fInt(r.total.cases) + '</b></td><td class="num"><b>' + fInt(r.total.deaths) +
      '</b></td><td class="num"><b>' + fMi(r.total.mi) + '</b></td><td class="num"><b>' + fPct(missRate(r.total.mi)) + '</b></td></tr>' +
      '</tbody></table>';

    var cancerRows = r.cancers.map(function (x) {
      return '<tr><td>' + esc(x.name) + '</td><td class="num">' + fInt(x.cases) + '</td><td class="num">' + fInt(x.deaths) +
        '</td><td class="num">' + fMi(x.mi) + '</td><td class="num"><b>' + fPct(missRate(x.mi)) + '</b></td></tr>';
    }).join('');
    var cancerTable = '<div class="msr-sec">按癌种</div>' +
      '<table class="ind-table"><thead><tr><th>癌种</th><th class="num">已报例数</th><th class="num">死亡例数</th><th class="num">M/I</th><th class="num">漏报率估算</th></tr></thead><tbody>' +
      cancerRows + '</tbody></table>';

    return head + kpi + regionTable + cancerTable;
  }

  /* ==================== 导出 ==================== */
  function csvEsc(c) {
    var t = String(c == null ? '' : c);
    return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  /* 写入「质量评估报告」库（与 analysis.js 共用 jx.analysis.qcReports.v1）。
     2026-12-01 按需求：两类报告同库同列表，用 type 区分。
     编号沿用 DQR-<年度>-<三位序号> 的年度递增规则，避免与质量报告撞号。 */
  var REPORT_LS = 'jx.analysis.qcReports.v1';
  function reportLibLoad() {
    try { var a = JSON.parse(localStorage.getItem(REPORT_LS) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function reportLibSave(list) {
    try { localStorage.setItem(REPORT_LS, JSON.stringify(list)); } catch (e) {}
  }
  function pad3(n) { return (n < 10 ? '00' : n < 100 ? '0' : '') + n; }
  function saveToReportLib(r) {
    if (!r) return null;
    var all = reportLibLoad();
    var seq = 0;
    all.forEach(function (x) {
      if (String(x.year) === String(r.year)) {
        var n = parseInt(String(x.id).split('-').pop(), 10);
        if (!isNaN(n) && n > seq) seq = n;
      }
    });
    var rep = {
      id: 'DQR-' + r.year + '-' + pad3(seq + 1),
      type: 'miss',
      typeLabel: '漏报率报告',
      title: r.year + ' 年 ' + r.regionName + ' 肿瘤漏报率分析报告',
      year: String(r.year),
      scope: r.regionName,
      createdAt: r.at,
      createdBy: '系统自动生成',
      /* 漏报率报告专有数据（供详情/导出复用）；2026-12-01 按需求不再分癌种，不落 cancers */
      miss: {
        regionName: r.regionName,
        at: r.at,
        total: r.total,
        sites: r.sites,
        refMi: 0.70
      },
      conclusions: [
        r.year + ' 年 ' + r.regionName + ' 已报肿瘤病例 ' + Math.round(r.total.cases) + ' 例，肿瘤死亡 ' +
          Math.round(r.total.deaths) + ' 例，M/I = ' + fMi(r.total.mi) + '（参考 0.70），漏报率估算 ' +
          fPct(missRate(r.total.mi)) + '。'
      ]
    };
    all.unshift(rep);
    reportLibSave(all);
    return rep;
  }

  function downloadText(name, text) {    try {
      var blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 300);
      return true;
    } catch (e) { return false; }
  }

  window.DAMiss = {
    render: render,
    renderEmbedded: renderEmbedded,
    set: function (k, v) { state[k] = v; state.report = null; refresh(); },
    generate: function (opts) {
      var silent = !!(opts && opts.silent);
      var t0 = Date.now();
      /* 从「生成报告」入口直接调用时页面可能还没渲染过，year 为空会落成 DQR-0-xxx */
      if (!state.year) state.year = String(years()[0]);
      if (!state.region) state.region = '360000';
      var r = buildReport(state.year, state.region);
      if (!r) { if (!silent) say('统计数据未加载', 'error'); return null; }
      state.report = r;
      /* 2026-12-01 按需求：漏报率报告与质量评估报告统一入「质量评估报告」库，
         用 type 区分（'quality' 质量评估 / 'miss' 漏报率）。 */
      var saved = saveToReportLib(r);
      /* 查询操作日志：L1~L5 自动留痕（生成报告＝一次查询动作） */
      if (window.DA && window.DA.logOp) {
        window.DA.logOp('执行查询', {
          costMs: Math.max(1, Date.now() - t0),
          rows: (r.sites || []).length
        });
      }
      /* silent=true 时交给调用方（统一入口）处理提示与预览，保持两类报告交互一致 */
      if (silent) return saved;
      say(saved ? ('报告已生成并存入质量评估报告：' + saved.id) : '报告已生成');
      refresh();
      return saved;
    },
    exportCsv: function () {
      var t0 = Date.now();
      var r = state.report;
      if (!r) return;
      var lines = [
        [r.year + '年', r.regionName, '漏报率分析'],
        ['口径', 'M/I 参考 0.70'],
        [],
        ['按地区'],
        ['地区', '已报例数', '死亡例数', 'M/I', '漏报率估算']
      ];
      r.sites.forEach(function (x) { lines.push([x.name, Math.round(x.cases), Math.round(x.deaths), fMi(x.mi), fPct(missRate(x.mi))]); });
      lines.push([r.total.name, Math.round(r.total.cases), Math.round(r.total.deaths), fMi(r.total.mi), fPct(missRate(r.total.mi))]);
      lines.push([], ['按癌种'], ['癌种', '已报例数', '死亡例数', 'M/I', '漏报率估算']);
      r.cancers.forEach(function (x) { lines.push([x.name, Math.round(x.cases), Math.round(x.deaths), fMi(x.mi), fPct(missRate(x.mi))]); });
      var txt = lines.map(function (row) { return row.map(csvEsc).join(','); }).join('\r\n');
      if (downloadText('漏报率分析_' + r.year + '_' + dateStamp() + '.csv', txt)) {
        /* 导出结果留痕：数据量 = 导出的统计行数 */
        if (window.DA && window.DA.logOp) {
          window.DA.logOp('导出结果', { costMs: Math.max(1, Date.now() - t0), rows: (r.sites || []).length + (r.cancers || []).length });
        }
        say('已导出 CSV');
      } else say('导出失败', 'error');
    }
  };

  function refresh() {
    /* 2026-12-01：漏报率页签已删除，本模块不再嵌入质量监测页渲染；
       生成/导出后直接回到「质量评估报告」列表（报告已入库，列表可见）。 */
    if (typeof window.DA === 'object' && window.DA && typeof window.DA.qcReportBackList === 'function') {
      window.DA.qcReportTab('data');
      window.DA.qcReportTab('report');
      return;
    }
    if (typeof window.renderPage === 'function') window.renderPage(PAGE);
    else {
      var box = document.getElementById('pageContainer');
      if (box) box.innerHTML = render();
    }
  }
})();