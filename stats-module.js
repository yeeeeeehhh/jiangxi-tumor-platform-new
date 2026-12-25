/* stats-module.js — 统计分析 */
(function () {
  'use strict';

  var PAGES = {
    'analysis-stats': 1,
    'analysis-survival': 1,
    'analysis-site': 1
  };

  /* ========== 标准人口与常量 ========== */
  var AGE_LABELS = [
    '0-4', '5-9', '10-14', '15-19', '20-24', '25-29',
    '30-34', '35-39', '40-44', '45-49', '50-54', '55-59',
    '60-64', '65-69', '70-74', '75-79', '80-84', '85+'
  ];
  /* 权重单源：优先取「人口基数管理 · 标准人口结构模板」注册表（内置模板同值），取不到回退本地副本 */
  var SEGI_W = (window.StdPopTpl && StdPopTpl.weights('world')) || [
    12000, 10000, 9000, 9000, 8000, 8000,
    6000, 6000, 6000, 6000, 5000, 4000,
    4000, 3000, 2000, 1000, 500, 500
  ];
  var CN2000_W = (window.StdPopTpl && StdPopTpl.weights('cn')) || [
    7015, 7523, 8491, 8559, 7598, 7559,
    8212, 8870, 8120, 7302, 5911, 4578,
    3388, 2657, 1948, 1328, 712, 345
  ];
  var STD_META = {
    cn: { name: '2000年中国标准人口（国家癌症中心）', weights: CN2000_W },
    world: { name: "Segi's 世界标准人口（1960 / IARC）", weights: SEGI_W }
  };
  var QC_THRESH = { mvMin: 70, dcoMax: 5, miMin: 0.55, miMax: 0.85, ubMax: 5 };

  /* ========== 主数据（确定性） ========== */
  var REGIONS = [
    { id: '360000', name: '江西省', level: 'prov', parent: null },
    { id: '360100', name: '南昌市', level: 'city', parent: '360000' },
    { id: '360700', name: '赣州市', level: 'city', parent: '360000' },
    { id: '360400', name: '九江市', level: 'city', parent: '360000' },
    { id: '360103', name: '西湖区', level: 'dist', parent: '360100' },
    { id: '360102', name: '东湖区', level: 'dist', parent: '360100' },
    { id: '360704', name: '赣县区', level: 'dist', parent: '360700' },
    { id: '360703', name: '南康区', level: 'dist', parent: '360700' },
    { id: '360402', name: '濂溪区', level: 'dist', parent: '360400' },
    { id: '360403', name: '浔阳区', level: 'dist', parent: '360400' }
  ];
  var SITES = [
    { id: 'ALL', name: '全部恶性肿瘤', icd: 'C00-C97' },
    { id: 'C34', name: '肺', icd: 'C33-C34' },
    { id: 'C50', name: '乳腺', icd: 'C50' },
    { id: 'C16', name: '胃', icd: 'C16' },
    { id: 'C18', name: '结肠', icd: 'C18' },
    { id: 'C22', name: '肝', icd: 'C22' },
    { id: 'C15', name: '食管', icd: 'C15' },
    { id: 'C53', name: '宫颈', icd: 'C53' },
    { id: 'C61', name: '前列腺', icd: 'C61' },
    { id: 'C67', name: '膀胱', icd: 'C67' },
    { id: 'C73', name: '甲状腺', icd: 'C73' }
  ];

  // 人口：year → regionId → { total, age:[18], missing? }
  var POP = {};
  (function buildPop() {
    var base = {
      '360000': 99400000,
      '360100': 12800000,
      '360700': 7000000,
      '360400': 4800000,
      '360103': 980000,
      '360102': 1600000,
      '360704': 220000,
      '360703': 380000,
      '360402': 260000,
      '360403': 180000
    };
    var ageShare = [
      0.055, 0.057, 0.060, 0.064, 0.068, 0.071,
      0.074, 0.071, 0.068, 0.066, 0.064, 0.060,
      0.055, 0.049, 0.044, 0.033, 0.022, 0.019
    ];
    for (var y = 2014; y <= 2023; y++) {
      POP[y] = {};
      Object.keys(base).forEach(function (rid) {
        // 九江市及下辖区县 2023 人口缺失（验收用）
        if ((rid === '360400' || rid === '360402' || rid === '360403') && y === 2023) {
          POP[y][rid] = { total: null, age: null, missing: true };
          return;
        }
        var growth = 1 + (y - 2018) * 0.004;
        var total = Math.round(base[rid] * growth);
        var age = ageShare.map(function (s) { return Math.round(total * s); });
        POP[y][rid] = { total: total, age: age, missing: false };
      });
    }
  })();

  function hash(s) {
    var h = 2166136261;
    String(s).split('').forEach(function (c) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    });
    return Math.abs(h);
  }

  function siteBase(siteId) {
    var map = {
      ALL: 1, C34: 0.22, C50: 0.14, C16: 0.12, C18: 0.09,
      C22: 0.08, C15: 0.07, C53: 0.05, C61: 0.04, C67: 0.03, C73: 0.04
    };
    return map[siteId] || 0.02;
  }

  function regionShare(rid) {
    return {
      '360000': 1, '360100': 0.32, '360700': 0.18, '360400': 0.12,
      '360103': 0.08, '360102': 0.12, '360704': 0.03, '360703': 0.05,
      '360402': 0.04, '360403': 0.03
    }[rid] || 0.05;
  }

  /** 某年某地某癌种：发病/死亡按年龄组 */
  function casesOf(year, regionId, siteId, sex) {
    var pop = POP[year] && POP[year][regionId];
    var popTotal = pop && !pop.missing ? pop.total : 5000000;
    var baseInc = popTotal / 100000 * 220 * siteBase(siteId) * regionShare(regionId);
    var trend = 1 + (year - 2014) * 0.018;
    if (year >= 2019) trend = (1 + 4 * 0.018) + (year - 2018) * 0.006;
    var sexF = sex === '男' ? 1.15 : sex === '女' ? 0.88 : 1;
    var h = hash(year + '|' + regionId + '|' + siteId);
    var noise = 0.92 + (h % 17) / 100;
    var incTotal = Math.max(0, Math.round(baseInc * trend * sexF * noise));
    var deathRatio = 0.42 + (hash('d' + siteId) % 20) / 100;
    if (siteId === 'C50' || siteId === 'C73') deathRatio = 0.22;
    if (siteId === 'C22' || siteId === 'C15') deathRatio = 0.58;
    var deathTotal = Math.max(0, Math.round(incTotal * deathRatio * (0.96 + (h % 9) / 100)));

    var ageW = [
      0.002, 0.003, 0.004, 0.008, 0.012, 0.02,
      0.03, 0.04, 0.055, 0.07, 0.09, 0.105,
      0.115, 0.12, 0.11, 0.09, 0.07, 0.056
    ];
    var sumW = ageW.reduce(function (a, b) { return a + b; }, 0);
    var incAge = ageW.map(function (w, i) {
      return Math.round(incTotal * w / sumW * (0.9 + (hash(siteId + i) % 21) / 100));
    });
    var deathAge = ageW.map(function (w, i) {
      return Math.round(deathTotal * w / sumW * (0.9 + (hash('x' + siteId + i) % 21) / 100));
    });
    // 微调使合计对齐
    var fix = function (arr, total) {
      var s = arr.reduce(function (a, b) { return a + b; }, 0);
      if (s === 0 || s === total) return arr;
      arr[arr.length - 1] = Math.max(0, arr[arr.length - 1] + (total - s));
      return arr;
    };
    return {
      inc: fix(incAge, incTotal),
      death: fix(deathAge, deathTotal),
      incTotal: incTotal,
      deathTotal: deathTotal
    };
  }

  function getPop(year, regionId) {
    return (POP[year] && POP[year][regionId]) || { total: null, age: null, missing: true };
  }

  function crude(n, pop) {
    if (pop == null || pop === 0) return null;
    return n / pop * 100000;
  }

  function ageRates(counts, popAge) {
    if (!popAge) return counts.map(function () { return null; });
    return counts.map(function (c, i) {
      var p = popAge[i];
      if (!p) return null;
      return c / p * 100000;
    });
  }

  function asr(rates, weights) {
    var num = 0, den = 0, ok = true;
    for (var i = 0; i < rates.length; i++) {
      if (rates[i] == null) { ok = false; break; }
      num += rates[i] * weights[i];
      den += weights[i];
    }
    if (!ok || !den) return null;
    return num / den;
  }

  function truncRate(rates, weights, from, to) {
    var num = 0, den = 0;
    for (var i = from; i <= to; i++) {
      if (rates[i] == null) return null;
      num += rates[i] * weights[i];
      den += weights[i];
    }
    return den ? num / den : null;
  }

  function fmtNum(n) {
    if (n == null || isNaN(n)) return '—';
    return Math.round(n).toLocaleString('zh-CN');
  }
  function fmtRate(v, d) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toFixed(d == null ? 2 : d);
  }
  function rateCell(v, missingPop) {
    if (missingPop || v == null) {
      return '<span class="st-miss" title="人口数据缺失，率无法计算">—</span>';
    }
    return fmtRate(v);
  }
  function htmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function stripHtml(s) {
    return String(s == null ? '' : s).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  }
  function downloadBlob(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  }
  function downloadText(filename, text, mime) {
    downloadBlob(filename, new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' }));
  }
  function downloadCSV(filename, headers, rows) {
    var esc = function (c) {
      var t = stripHtml(c);
      if (/[",\n]/.test(t)) return '"' + t.replace(/"/g, '""') + '"';
      return t;
    };
    var lines = ['\uFEFF' + headers.map(esc).join(',')];
    rows.forEach(function (r) { lines.push(r.map(esc).join(',')); });
    downloadText(filename, lines.join('\r\n'), 'text/csv');
  }
  function exportSvgAsPng(svgEl, filename) {
    if (!svgEl) { toast('未找到可导出图表', 'error'); return; }
    var xml = new XMLSerializer().serializeToString(svgEl);
    var svg64 = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    var img = new Image();
    img.onload = function () {
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(640, img.width || 640);
      canvas.height = Math.max(280, img.height || 280);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        if (!blob) { toast('PNG 导出失败', 'error'); return; }
        downloadBlob(filename || 'chart.png', blob);
        toast('已下载 ' + (filename || 'chart.png'));
      }, 'image/png');
    };
    img.onerror = function () { toast('图表导出失败', 'error'); };
    img.src = svg64;
  }
  /* ========== 状态 ========== */
  var state = {
    page: 'analysis-stats',
    mode: 'burden', // burden | tnm | quick
    yearMode: 'single',
    year: 2023,
    yearStart: 2014,
    yearEnd: 2023,
    regionId: '360000',
    regionIds: ['360000'],
    siteId: 'ALL',
    sex: '合计',
    cardStatus: '有效主档',
    std: 'cn',
    viewMode: 'table',
    tnmChart: 'bar', // bar | pie
    drill: null
  };

  function injectStyles() {
    var s = document.getElementById('st-styles');
    if (!s) {
      s = document.createElement('style');
      s.id = 'st-styles';
      document.head.appendChild(s);
    }
    s.textContent = [
      /* —— 数据中台工作台壳 —— */
      '.st-page{display:flex;flex-direction:column;gap:0;background:#f5f7fa;margin:-4px -4px 0;padding:0 0 16px;min-height:calc(100vh - 120px);border-radius:0}',
      '.st-workspace{display:flex;flex-direction:column;gap:10px;padding:12px 14px 0}',
      '.st-workspace-da{padding-top:10px}',
      '.st-workspace-da .da-page{gap:10px}',
      '.st-workspace-da .da-filter{background:#fff;border-color:#e5e6eb;border-radius:2px}',
      '.st-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px 0}',
      '.st-head h3{margin:0;font-size:16px;font-weight:600;color:#1f2329;letter-spacing:.02em}',
      '.st-head-meta{font-size:12px;color:#86909c;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.st-head-meta .dot{width:3px;height:3px;border-radius:50%;background:#c9cdd4}',
      '.st-tabs{display:flex;flex-wrap:nowrap;gap:0;overflow-x:auto;padding:0 14px;background:#fff;border-bottom:1px solid #e5e6eb;scrollbar-width:thin}',
      '.st-tab{padding:11px 16px;border:0;background:transparent;color:#4e5969;font-weight:500;font-size:13px;cursor:pointer;position:relative;white-space:nowrap;flex:0 0 auto}',
      '.st-tab:hover{color:#165dff}',
      '.st-tab.active{color:#165dff;font-weight:600}',
      '.st-tab.active:after{content:"";position:absolute;left:16px;right:16px;bottom:0;height:2px;background:#165dff;border-radius:1px}',
      '.st-year-chips{display:none}',
      '.st-multi{position:relative;width:120px;flex:0 0 120px}',
      '.st-multi.wide{width:120px;flex:0 0 120px}',
      '.st-multi-btn{width:100%;height:30px;padding:0 28px 0 8px;border:1px solid #e5e6eb;border-radius:2px;background:#fff url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%2386909c\' d=\'M3 4.5L6 8l3-3.5\'/%3E%3C/svg%3E") no-repeat right 8px center;font-size:13px;color:#1f2329;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.st-multi-btn:hover,.st-multi-btn.open{border-color:#165dff}',
      '.st-multi-panel{position:absolute;left:0;top:calc(100% + 4px);z-index:50;min-width:168px;width:max-content;max-width:260px;background:#fff;border:1px solid #e5e6eb;border-radius:2px;box-shadow:0 6px 16px rgba(0,0,0,.08);padding:6px 0;max-height:280px;overflow-x:hidden;overflow-y:auto;box-sizing:border-box}',
      '.st-filter .st-multi-panel label,.st-multi-panel label{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;margin:0;padding:7px 12px;font-size:13px;font-weight:400;color:#4e5969;cursor:pointer;white-space:nowrap;line-height:1.3;writing-mode:horizontal-tb}',
      '.st-multi-panel label:hover{background:#f7f8fa}',
      '.st-filter .st-multi-panel input[type=checkbox],.st-multi-panel input[type=checkbox]{width:14px!important;height:14px!important;min-width:14px;max-width:14px;margin:0;padding:0;flex:0 0 14px;accent-color:#165dff;cursor:pointer;box-sizing:border-box}',
      '.st-multi-panel label span{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;writing-mode:horizontal-tb}',
      '.st-year-multi{position:relative;width:200px;flex:0 0 200px}',
      '.st-year-btn{width:100%;height:30px;padding:0 28px 0 8px;border:1px solid #e5e6eb;border-radius:2px;background:#fff url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%2386909c\' d=\'M3 4.5L6 8l3-3.5\'/%3E%3C/svg%3E") no-repeat right 8px center;font-size:13px;color:#1f2329;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.st-year-btn:hover,.st-year-btn.open{border-color:#165dff}',
      '.st-year-panel{position:absolute;left:0;top:calc(100% + 4px);z-index:50;width:160px;background:#fff;border:1px solid #e5e6eb;border-radius:2px;box-shadow:0 6px 16px rgba(0,0,0,.08);padding:6px 0;max-height:260px;overflow-x:hidden;overflow-y:auto}',
      '.st-filter .st-year-panel label,.st-year-panel label{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;margin:0;padding:7px 12px;font-size:13px;color:#4e5969;cursor:pointer;white-space:nowrap}',
      '.st-year-panel label:hover{background:#f7f8fa}',
      '.st-filter .st-year-panel input[type=checkbox],.st-year-panel input[type=checkbox]{width:14px!important;height:14px!important;min-width:14px;max-width:14px;margin:0;padding:0;flex:0 0 14px;accent-color:#165dff}',
      '.st-legend{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:8px;font-size:12px;color:#4e5969}',
      '.st-legend i{display:inline-block;width:10px;height:10px;border-radius:1px;margin-right:4px;vertical-align:-1px}',
      '.st-line-wrap{width:100%;max-width:920px;height:200px;overflow:hidden;background:#fafbfc;border:1px solid #f2f3f5;border-radius:2px}',
      '.st-line{width:100%;height:auto;display:block}',
      '.st-line-chart{width:100%;height:200px;display:block;vertical-align:top}',
      /* TNM 分期分布：柱状图 / 饼图（内联 SVG，可随「导出」保存为 PNG） */
      '.st-tnm-chart{padding:12px 12px 8px}',
      '.st-tnm-svg{display:block;width:100%;height:auto;max-width:760px;margin:0 auto}',
      '.st-tnm-svg text{font-family:inherit}',
      '.st-tnm-note{font-size:12px;color:#86909c;line-height:1.6;padding:8px 12px 10px;border-top:1px solid #f2f3f5}',
      '.st-tnm-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:0}',
      /* 查询条：单行工具栏，弱背景 */
      '.st-filter{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 8px;padding:10px 12px;background:#fff;border:1px solid #e5e6eb;border-radius:2px;overflow:visible}',
      '.st-filter .form-group{margin:0;width:108px;position:relative}',
      '.st-filter .form-group.grow{width:auto;flex:1 1 180px;min-width:140px}',
      '.st-filter .form-group label{font-size:12px;color:#86909c;line-height:1.2;margin-bottom:2px;display:block}',
      '.st-filter select,.st-filter input:not([type=checkbox]):not([type=radio]){width:100%;height:30px;padding:0 8px;font-size:13px;box-sizing:border-box;border:1px solid #e5e6eb;border-radius:2px;background:#fff;color:#1f2329}',
      '.st-filter select:focus,.st-filter input:not([type=checkbox]):not([type=radio]):focus{outline:none;border-color:#165dff;box-shadow:0 0 0 2px rgba(22,93,255,.12)}',
      '.st-actions{display:flex;gap:6px;margin-left:auto;align-items:center;padding-bottom:1px}',
      '.st-actions .btn{height:30px;border-radius:2px;font-size:13px}',
      '.st-note{font-size:12px;color:#86909c;margin-top:8px;line-height:1.5}',
      '.st-miss{color:#f53f3f;font-weight:600;cursor:help}',
      '.st-alert{padding:8px 12px;border:1px solid #ffe4ba;background:#fff7e8;border-radius:2px;color:#d25f00;font-size:12px;margin:0}',
      /* 指标条带：FineBI / 监控大盘风格 */
      '.st-metrics{display:flex;flex-wrap:wrap;background:#fff;border:1px solid #e5e6eb;border-radius:2px;padding:2px 0}',
      '.st-metrics-group{display:flex;flex:1 1 auto;min-width:0;align-items:stretch}',
      '.st-metrics-group + .st-metrics-group{border-left:1px solid #e5e6eb}',
      '.st-metric{flex:1 1 0;min-width:96px;padding:10px 14px;position:relative}',
      '.st-metric + .st-metric:before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:1px;background:#f2f3f5}',
      '.st-metric .l{font-size:12px;color:#86909c;line-height:1.2}',
      '.st-metric .v{font-size:20px;font-weight:600;color:#1f2329;margin-top:4px;font-variant-numeric:tabular-nums;letter-spacing:-.02em;line-height:1.25}',
      '.st-metric .v.accent{color:#165dff}',
      '.st-metric .v.warn{color:#f53f3f}',
      '.st-metric-tag{display:inline-block;font-size:11px;color:#86909c;background:#f2f3f5;padding:1px 6px;border-radius:2px;margin-bottom:6px}',
      /* 结果面板 */
      '.st-panel{background:#fff;border:1px solid #e5e6eb;border-radius:2px;display:flex;flex-direction:column;min-width:0}',
      '.st-panel-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-bottom:1px solid #f2f3f5;min-height:40px}',
      '.st-panel-title{font-size:13px;font-weight:600;color:#1f2329;display:flex;align-items:center;gap:8px}',
      '.st-panel-title .sub{font-weight:400;color:#86909c;font-size:12px}',
      '.st-panel-tools{display:flex;align-items:center;gap:8px}',
      '.st-panel-bd{padding:0;min-width:0}',
      '.st-panel-bd.pad{padding:12px}',
      '.st-panel-bd .table-wrap{border:0;border-radius:0}',
      '.st-panel-bd .data-table{margin:0}',
      '.st-seg{display:inline-flex;height:26px;border:1px solid #e5e6eb;border-radius:2px;overflow:hidden;background:#fff}',
      '.st-seg button{height:26px;padding:0 10px;border:0;border-right:1px solid #e5e6eb;background:#fff;color:#4e5969;font-size:12px;cursor:pointer}',
      '.st-seg button:last-child{border-right:0}',
      '.st-seg button:hover{color:#165dff}',
      '.st-seg button.on{background:#e8f3ff;color:#165dff;font-weight:600}',
      '.st-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.st-chart{background:transparent;padding:0;min-height:0;border:0}',
      '.st-chart h4{margin:0 0 10px;font-size:13px;color:#1f2329;font-weight:600}',
      '.st-bars .row{display:grid;grid-template-columns:92px 1fr 56px;gap:8px;align-items:center;margin-bottom:8px;font-size:12px;color:#4e5969}',
      '.st-bars .track{height:8px;background:#f2f3f5;border-radius:1px;overflow:hidden}',
      '.st-bars .fill{height:100%;background:linear-gradient(90deg,#4080ff,#165dff);border-radius:1px}',
      '.st-bars .num{text-align:right;font-variant-numeric:tabular-nums;color:#1f2329;font-weight:500}',
      '.st-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
      '.st-card{border:1px solid #e5e6eb;border-radius:2px;background:#fff;padding:14px;display:flex;flex-direction:column;gap:8px}',
      '.st-card h4{margin:0;font-size:14px;font-weight:600}.st-card p{margin:0;font-size:12px;color:#86909c;line-height:1.5;flex:1}',
      '.st-modal-mask{position:fixed;inset:0;background:rgba(29,33,41,.45);z-index:240;display:flex;align-items:center;justify-content:center}',
      '.st-modal{background:#fff;border-radius:4px;width:720px;max-width:94vw;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,.18)}',
      '.st-modal-h{padding:14px 18px;border-bottom:1px solid #e5e6eb;font-weight:600;display:flex;justify-content:space-between;align-items:center}',
      '.st-modal-b{padding:16px 18px;overflow:auto;flex:1}',
      '.st-modal-f{padding:12px 18px;border-top:1px solid #e5e6eb;display:flex;justify-content:flex-end;gap:8px}',
      '.st-danger{color:#f53f3f;font-weight:600}',
      '.st-ok{color:#00b42a}',
      '.st-page .data-table thead th{background:#f7f8fa;color:#4e5969;font-weight:600;font-size:12px;border-bottom:1px solid #e5e6eb}',
      '.st-page .data-table td,.st-page .data-table th{padding:8px 10px;border-color:#f2f3f5}',
      '.st-page .data-table tbody tr:hover{background:#f7f8fa}',
      '.st-page .data-table tr.total{background:#f7f8fa;font-weight:600}',
      '.st-crumb{font-size:12px;color:#86909c;margin-bottom:8px}',
      '.st-crumb a{color:#165dff;text-decoration:none}',
      '@media(max-width:1100px){.st-grid2,.st-cards{grid-template-columns:1fr}.st-metrics-group{flex:1 1 100%;border-left:0!important;border-top:1px solid #e5e6eb}.st-metrics-group:first-child{border-top:0}}'
    ].join('');
  }

  function shell(title, body) {
    return '<div class="st-page"><div class="st-head"><h3>' + htmlEsc(title) + '</h3>' +
      '<div class="st-head-meta"><span>' + state.year + ' 年</span><span class="dot"></span><span>' +
      htmlEsc(regionName(state.regionId)) + '</span><span class="dot"></span><span>' +
      htmlEsc(siteName(state.siteId)) + '</span><span class="dot"></span><span>' + htmlEsc(state.sex) + '</span></div></div>' +
      body + '</div>';
  }

  function regionOptions(selected, levels) {
    var allow = levels || { prov: 1, city: 1 };
    return REGIONS.filter(function (r) { return allow[r.level]; }).map(function (r) {
      return '<option value="' + r.id + '"' + (r.id === selected ? ' selected' : '') + '>' + r.name + '</option>';
    }).join('');
  }
  function siteOptions(selected, withAll) {
    return SITES.filter(function (s) { return withAll || s.id !== 'ALL' || true; }).map(function (s) {
      return '<option value="' + s.id + '"' + (s.id === selected ? ' selected' : '') + '>' + s.name + (s.id === 'ALL' ? '' : ' (' + s.icd + ')') + '</option>';
    }).join('');
  }
  function yearOptions(selected, from, to) {
    var html = '';
    for (var y = to; y >= from; y--) {
      html += '<option value="' + y + '"' + (y === selected ? ' selected' : '') + '>' + y + '</option>';
    }
    return html;
  }

  /* ========== 工作台 ========== */
  function filterBar(extra) {
    return '<div class="st-filter">' +
      '<div class="form-group"><label>统计年度</label><select onchange="STATS.set(\'year\',+this.value)">' + yearOptions(state.year, 2014, 2023) + '</select></div>' +
      '<div class="form-group"><label>地区</label><select onchange="STATS.set(\'regionId\',this.value)">' + regionOptions(state.regionId) + '</select></div>' +
      '<div class="form-group"><label>癌种</label><select onchange="STATS.set(\'siteId\',this.value)">' + siteOptions(state.siteId) + '</select></div>' +
      '<div class="form-group"><label>性别</label><select onchange="STATS.set(\'sex\',this.value)"><option' + (state.sex === '合计' ? ' selected' : '') + '>合计</option><option' + (state.sex === '男' ? ' selected' : '') + '>男</option><option' + (state.sex === '女' ? ' selected' : '') + '>女</option></select></div>' +
      '<div class="form-group"><label>登记状态</label><select onchange="STATS.set(\'cardStatus\',this.value)"><option>有效主档</option><option>全部未作废</option></select></div>' +
      (extra || '') +
      '<div class="st-actions"><button class="btn btn-ghost btn-sm" onclick="STATS.resetStats()">重置</button><button class="btn btn-primary btn-sm" onclick="STATS.query()">统计</button><button class="btn btn-outline btn-sm" onclick="STATS.exportCurrent()">导出</button></div></div>';
  }

  function viewSeg() {
    return '<div class="st-seg">' +
      '<button type="button" class="' + (state.viewMode !== 'chart' ? 'on' : '') + '" onclick="STATS.set(\'viewMode\',\'table\')">表格</button>' +
      '<button type="button" class="' + (state.viewMode === 'chart' ? 'on' : '') + '" onclick="STATS.set(\'viewMode\',\'chart\')">图表</button></div>';
  }

  function metricItem(label, valueHtml, accent) {
    return '<div class="st-metric"><div class="l">' + label + '</div><div class="v' + (accent ? ' accent' : '') + '">' + valueHtml + '</div></div>';
  }

  function panel(title, tools, body, pad) {
    return '<div class="st-panel"><div class="st-panel-hd"><div class="st-panel-title">' + title +
      '</div><div class="st-panel-tools">' + (tools || '') + '</div></div>' +
      '<div class="st-panel-bd' + (pad ? ' pad' : '') + '">' + body + '</div></div>';
  }

  function computeBundle(year, regionId, siteId, sex) {
    var pop = getPop(year, regionId);
    var c = casesOf(year, regionId, siteId, sex);
    var missing = !!(pop && pop.missing);
    var ratesInc = ageRates(c.inc, missing ? null : pop.age);
    var ratesDeath = ageRates(c.death, missing ? null : pop.age);
    return {
      year: year, regionId: regionId, siteId: siteId, sex: sex,
      pop: pop, missing: missing,
      inc: c.incTotal, death: c.deathTotal,
      incAge: c.inc, deathAge: c.death,
      crudeInc: crude(c.incTotal, missing ? null : pop.total),
      crudeDeath: crude(c.deathTotal, missing ? null : pop.total),
      mi: c.incTotal ? c.deathTotal / c.incTotal : null,
      ageInc: ratesInc, ageDeath: ratesDeath,
      asrCnInc: asr(ratesInc, CN2000_W),
      asrWorldInc: asr(ratesInc, SEGI_W),
      asrCnDeath: asr(ratesDeath, CN2000_W),
      asrWorldDeath: asr(ratesDeath, SEGI_W),
      truncCn: truncRate(ratesInc, CN2000_W, 7, 12) // 35-64 → index 7..12
    };
  }

  function regionName(id) {
    var r = REGIONS.find(function (x) { return x.id === id; });
    return r ? r.name : id;
  }
  function siteName(id) {
    var s = SITES.find(function (x) { return x.id === id; });
    return s ? s.name : id;
  }

  function renderBurdenMode() {
    var b = computeBundle(state.year, state.regionId, state.siteId, state.sex);
    var emptyCases = b.inc === 0 && b.death === 0;
    var alert = '';
    if (b.missing) {
      alert = '<div class="st-alert">人口数据缺失，率无法计算。已显示病例数；率字段为「—」。</div>';
    } else if (emptyCases) {
      alert = '<div class="st-alert">该地区该时段暂无登记数据。</div>';
    }

    var kpis =
      '<div class="st-metrics">' +
      '<div class="st-metrics-group">' +
      '<div class="st-metric"><div class="st-metric-tag">发病</div><div class="l">发病数</div><div class="v accent">' + fmtNum(b.inc) + '</div></div>' +
      metricItem('粗发病率', rateCell(b.crudeInc, b.missing)) +
      metricItem('中标发病率', rateCell(b.asrCnInc, b.missing)) +
      metricItem('世标发病率', rateCell(b.asrWorldInc, b.missing)) +
      metricItem('M/I', b.mi == null ? '—' : b.mi.toFixed(2)) +
      '</div>' +
      '<div class="st-metrics-group">' +
      '<div class="st-metric"><div class="st-metric-tag">死亡</div><div class="l">死亡数</div><div class="v accent">' + fmtNum(b.death) + '</div></div>' +
      metricItem('粗死亡率', rateCell(b.crudeDeath, b.missing)) +
      metricItem('中标死亡率', rateCell(b.asrCnDeath, b.missing)) +
      metricItem('世标死亡率', rateCell(b.asrWorldDeath, b.missing)) +
      metricItem('截缩发病(35-64)', rateCell(b.truncCn, b.missing)) +
      '</div></div>';

    var rows = [];
    if (state.siteId === 'ALL') {
      SITES.filter(function (s) { return s.id !== 'ALL'; }).forEach(function (s) {
        var x = computeBundle(state.year, state.regionId, s.id, state.sex);
        rows.push({ name: s.name, id: s.id, kind: 'site', x: x });
      });
    } else {
      REGIONS.filter(function (r) { return r.level === 'city'; }).forEach(function (r) {
        var x = computeBundle(state.year, r.id, state.siteId, state.sex);
        rows.push({ name: r.name, id: r.id, kind: 'region', x: x });
      });
    }
    rows.sort(function (a, b2) {
      var av = a.x.asrCnInc == null ? -1 : a.x.asrCnInc, bv = b2.x.asrCnInc == null ? -1 : b2.x.asrCnInc;
      return bv - av;
    });

    var maxInc = Math.max.apply(null, rows.map(function (r) { return r.x.inc; }).concat([1]));
    var bars = rows.slice(0, 10).map(function (r) {
      var pct = Math.round(r.x.inc / maxInc * 100);
      return '<div class="row"><div>' + htmlEsc(r.name) + '</div><div class="track"><div class="fill" style="width:' + pct + '%"></div></div><div class="num">' + fmtNum(r.x.inc) + '</div></div>';
    }).join('');

    var totalRow = {
      name: '合计',
      x: state.siteId === 'ALL' ? b : computeBundle(state.year, state.regionId, state.siteId, state.sex)
    };

    function epiCells(x) {
      return '<td class="num">' + fmtNum(x.inc) + '</td><td class="num">' + rateCell(x.crudeInc, x.missing) +
        '</td><td class="num">' + rateCell(x.asrCnInc, x.missing) + '</td><td class="num">' + rateCell(x.asrWorldInc, x.missing) +
        '</td><td class="num">' + fmtNum(x.death) + '</td><td class="num">' + rateCell(x.crudeDeath, x.missing) +
        '</td><td class="num">' + rateCell(x.asrCnDeath, x.missing) + '</td><td class="num">' + rateCell(x.asrWorldDeath, x.missing) +
        '</td><td class="num">' + (x.mi == null ? '—' : x.mi.toFixed(2)) + '</td>';
    }

    var table = '<div class="table-wrap" style="max-height:440px;overflow:auto"><table class="data-table" style="min-width:1456px"><thead>' +
      '<tr><th rowspan="2">对象</th><th class="num" colspan="4">发病</th><th class="num" colspan="4">死亡</th><th class="num" rowspan="2">M/I</th><th rowspan="2">操作</th></tr>' +
      '<tr><th class="num">发病数</th><th class="num">粗率</th><th class="num">中标率</th><th class="num">世标率</th>' +
      '<th class="num">死亡数</th><th class="num">粗率</th><th class="num">中标率</th><th class="num">世标率</th></tr>' +
      '</thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td>' + htmlEsc(r.name) + '</td>' + epiCells(r.x) +
          '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="STATS.drillDown(\'' + r.kind + '\',\'' + r.id + '\')">下钻</button></td></tr>';
      }).join('') +
      '<tr class="total"><td><strong>合计</strong></td>' + epiCells(totalRow.x) + '<td>—</td></tr>' +
      '</tbody></table></div>';

    var chartBody = '<div class="st-bars" style="max-width:720px">' + (bars || '<div style="color:#86909c;font-size:13px;padding:24px 0">暂无数据</div>') + '</div>';
    var resultBody = state.viewMode === 'chart' ? chartBody : table;
    var dimLabel = state.siteId === 'ALL' ? '按癌种' : '按地区';

    return (alert ? alert : '') + kpis +
      panel('结果明细 <span class="sub">' + dimLabel + ' · 按中标发病率排序</span>', viewSeg(), resultBody, state.viewMode === 'chart');
  }
function renderStats() {
    var mode = state.mode;
    if (mode === 'asr' || mode === 'compare' || mode === 'age' || mode === 'map' || mode === 'joinpoint') {
      mode = 'burden';
      state.mode = 'burden';
    }
    /* 兼容旧「生存分析」页内模式：现改为 TNM 分期分布 */
    if (state.mode === 'survival') state.mode = 'tnm';
    var content = '';
    if (state.mode === 'quick') {
      content = (window.QA && typeof window.QA.renderWorkspace === 'function')
        ? window.QA.renderWorkspace()
        : '<div class="da-empty">快捷分析模块未加载</div>';
    } else if (state.mode === 'tnm') {
      content = renderTnm();
    } else {
      content = (window.DA && typeof window.DA.renderBurdenBody === 'function')
        ? window.DA.renderBurdenBody()
        : filterBar() + renderBurdenMode();
    }
    var headMeta = state.mode === 'burden' || state.mode === 'quick' || state.mode === 'tnm'
      ? ''
      : '<div class="st-head-meta"><span>' + state.year + ' 年</span><span class="dot"></span><span>' +
        htmlEsc(regionName(state.regionId)) + '</span><span class="dot"></span><span>' +
        htmlEsc(siteName(state.siteId)) + '</span><span class="dot"></span><span>' + htmlEsc(state.sex) + '</span></div>';
    return '<div class="st-page"><div class="st-head"><h3>年龄别统计</h3>' + headMeta + '</div>' +
      statsTabs() +
      '<div class="st-workspace' + (state.mode === 'burden' ? ' st-workspace-da' : '') + '">' + content + '</div></div>';
  }

  /* 页内一级工作模式：常规统计 / TNM分期分布 / 快捷分析。
     快捷分析状态由 analysis-quick.js 持有，这里只负责切换与挂载。 */
  function statsTabs() {
    var items = [
      { k: 'burden', l: '常规统计' },
      { k: 'tnm', l: 'TNM分期分布' },
      { k: 'quick', l: '快捷分析' }
    ];
    return '<div class="st-tabs" role="tablist">' + items.map(function (it) {
      return '<button type="button" role="tab" class="st-tab' + (state.mode === it.k ? ' active' : '') +
        '" aria-selected="' + (state.mode === it.k ? 'true' : 'false') +
        '" onclick="STATS.setMode(\'' + it.k + '\')">' + it.l + '</button>';
    }).join('') + '</div>';
  }


  /* ========== TNM 分期分布 ========== */
  var TNM_STAGES = [
    { id: 'I', name: 'I期', color: '#00b42a' },
    { id: 'II', name: 'II期', color: '#165dff' },
    { id: 'III', name: 'III期', color: '#ff7d00' },
    { id: 'IV', name: 'IV期', color: '#f53f3f' },
    { id: 'NA', name: '未分期', color: '#c9cdd4' }
  ];
  /* 各癌种 TNM 分期基准构成：I / II / III / IV / 未分期（合计 1）。
     纯前端原型数据：分期例数与 casesOf() 的报告发病数同源，按基准构成确定性拆分，
     不另起一套总数；接真实登记库时只需替换 tnmDistribution()。 */
  var TNM_MIX = {
    ALL: [0.16, 0.21, 0.25, 0.23, 0.15],
    C34: [0.16, 0.12, 0.30, 0.34, 0.08],
    C50: [0.32, 0.34, 0.19, 0.07, 0.08],
    C16: [0.16, 0.20, 0.31, 0.24, 0.09],
    C18: [0.17, 0.24, 0.29, 0.20, 0.10],
    C22: [0.12, 0.20, 0.30, 0.30, 0.08],
    C15: [0.15, 0.23, 0.33, 0.19, 0.10],
    C53: [0.30, 0.28, 0.24, 0.10, 0.08],
    C61: [0.22, 0.26, 0.24, 0.16, 0.12],
    C67: [0.28, 0.27, 0.20, 0.14, 0.11],
    C73: [0.48, 0.24, 0.14, 0.05, 0.09]
  };

  function tnmDistribution(year, regionId, siteId, sex) {
    var total = casesOf(year, regionId, siteId, sex).incTotal;
    var mix = TNM_MIX[siteId] || TNM_MIX.ALL;
    var key = year + '|' + regionId + '|' + siteId + '|' + sex;
    var raw = mix.map(function (w, i) {
      return total * w * (0.94 + (hash(key + '|' + i) % 13) / 100);
    });
    var sumRaw = raw.reduce(function (a, b) { return a + b; }, 0);
    raw = sumRaw > 0 ? raw.map(function (v) { return v * total / sumRaw; }) : raw;
    /* 最大余数法取整：各期例数之和严格等于报告发病数 */
    var nums = raw.map(function (v) { return Math.floor(v); });
    var rest = total - nums.reduce(function (a, b) { return a + b; }, 0);
    var order = raw.map(function (v, i) { return { i: i, frac: v - Math.floor(v) }; })
      .sort(function (a, b) { return b.frac - a.frac || a.i - b.i; });
    for (var k = 0; k < rest && order.length; k++) nums[order[k % order.length].i]++;

    var stages = TNM_STAGES.map(function (s, i) {
      return {
        id: s.id, name: s.name, color: s.color, n: nums[i],
        pct: total ? nums[i] / total * 100 : 0
      };
    });
    var staged = nums[0] + nums[1] + nums[2] + nums[3];
    return {
      total: total, stages: stages, staged: staged, unknown: nums[4],
      stagePct: total ? staged / total * 100 : null,
      earlyPct: staged ? (nums[0] + nums[1]) / staged * 100 : null
    };
  }

  function tnmAxis(maxN) {
    if (maxN <= 0) return { max: 5, step: 1.25 };
    var mag = Math.pow(10, Math.floor(Math.log(maxN) / Math.LN10));
    var mult = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < mult.length; i++) {
      var step = mult[i] * mag;
      if (maxN / step <= 4) {
        return { max: Math.ceil(maxN / step) * step, step: step };
      }
    }
    return { max: 10 * mag, step: 2.5 * mag };
  }

  function tnmBarSvg(d) {
    var w = 620, h = 320, left = 54, right = 16, top = 30, bottom = 50;
    var plotW = w - left - right, plotH = h - top - bottom;
    var maxN = Math.max.apply(null, d.stages.map(function (s) { return s.n; }).concat([1]));
    var axis = tnmAxis(maxN), yMax = axis.max, ticks = Math.round(yMax / axis.step);
    var axes = '';
    /* 横向网格与 Y 轴刻度 */
    for (var g = 0; g <= ticks; g++) {
      var gv = axis.step * g;
      var gy = top + plotH * (1 - gv / yMax);
      axes += '<line x1="' + left + '" y1="' + gy + '" x2="' + (w - right) + '" y2="' + gy + '" stroke="' +
        (g === 0 ? '#c9cdd4' : '#f2f3f5') + '" stroke-width="1"/>' +
        '<text x="' + (left - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="#86909c">' +
        fmtNum(gv) + '</text>';
    }
    var slot = plotW / d.stages.length;
    var barW = Math.min(58, slot * 0.46);
    var bars = d.stages.map(function (s, i) {
      var cx = left + slot * (i + 0.5);
      var bh = Math.max(s.n > 0 ? 1 : 0, plotH * s.n / yMax);
      var by = top + plotH - bh;
      var tip = htmlEsc(s.name + '：' + fmtNum(s.n) + ' 例（' + s.pct.toFixed(1) + '%）');
      return '<g><title>' + tip + '</title>' +
        '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) +
        '" height="' + bh.toFixed(1) + '" rx="3" fill="' + s.color + '"/>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (by - 6).toFixed(1) +
        '" text-anchor="middle" font-size="12" font-weight="600" fill="#1f2329">' + fmtNum(s.n) + '</text>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (top + plotH + 20) +
        '" text-anchor="middle" font-size="12" fill="#4e5969">' + htmlEsc(s.name) + '</text>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (top + plotH + 37) +
        '" text-anchor="middle" font-size="11" fill="#86909c">' + s.pct.toFixed(1) + '%</text></g>';
    }).join('');
    return '<svg id="stTnmSvg" class="st-tnm-svg" xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="TNM分期分布柱状图">' + axes + bars + '</svg>';
  }

  function tnmPieSvg(d) {
    var w = 620, h = 320, cx = 190, cy = 160, r = 112, inner = 64;
    var total = d.total;
    var slices = '';
    var angle = -Math.PI / 2;
    var pt = function (rad, ang) {
      return (cx + rad * Math.cos(ang)).toFixed(2) + ' ' + (cy + rad * Math.sin(ang)).toFixed(2);
    };
    d.stages.forEach(function (s) {
      if (!s.n || !total) return;
      var a = s.n / total * Math.PI * 2;
      var tip = '<title>' + htmlEsc(s.name + '：' + fmtNum(s.n) + ' 例（' + s.pct.toFixed(1) + '%）') + '</title>';
      if (s.n === total) {
        slices += '<circle cx="' + cx + '" cy="' + cy + '" r="' + ((r + inner) / 2) + '" fill="none" stroke="' + s.color +
          '" stroke-width="' + (r - inner) + '">' + tip + '</circle>';
        return;
      }
      var a0 = angle, a1 = angle + a;
      var large = a > Math.PI ? 1 : 0;
      slices += '<path d="M' + pt(r, a0) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + pt(r, a1) +
        ' L' + pt(inner, a1) + ' A' + inner + ' ' + inner + ' 0 ' + large + ' 0 ' + pt(inner, a0) + ' Z" fill="' +
        s.color + '" stroke="#fff" stroke-width="1.5">' + tip + '</path>';
      angle = a1;
    });
    var legendX = 356, rowH = 34, legendTop = cy - (d.stages.length * rowH) / 2 + 20;
    var legend = d.stages.map(function (s, i) {
      var ly = legendTop + i * rowH;
      return '<circle cx="' + (legendX + 6) + '" cy="' + (ly - 4) + '" r="5" fill="' + s.color + '"/>' +
        '<text x="' + (legendX + 18) + '" y="' + ly + '" font-size="13" fill="#1f2329">' + htmlEsc(s.name) + '</text>' +
        '<text x="' + (w - 18) + '" y="' + ly + '" text-anchor="end" font-size="12" fill="#4e5969">' +
        fmtNum(s.n) + ' 例 · ' + s.pct.toFixed(1) + '%</text>';
    }).join('');
    var center = '<text x="' + cx + '" y="' + (cy - 2) +
      '" text-anchor="middle" font-size="22" font-weight="700" fill="#1f2329">' + fmtNum(total) + '</text>' +
      '<text x="' + cx + '" y="' + (cy + 18) +
      '" text-anchor="middle" font-size="11" fill="#86909c">发病例数</text>';
    return '<svg id="stTnmSvg" class="st-tnm-svg" xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="TNM分期分布饼图">' + slices + center + legend + '</svg>';
  }

  function tnmChartToggle() {
    var isPie = state.tnmChart === 'pie';
    return '<div class="st-seg" role="group" aria-label="图表类型">' +
      '<button type="button" class="' + (isPie ? '' : 'on') + '" aria-pressed="' + (isPie ? 'false' : 'true') +
      '" onclick="STATS.set(\'tnmChart\',\'bar\')">柱状图</button>' +
      '<button type="button" class="' + (isPie ? 'on' : '') + '" aria-pressed="' + (isPie ? 'true' : 'false') +
      '" onclick="STATS.set(\'tnmChart\',\'pie\')">饼图</button></div>';
  }

  function tnmFilterBar() {
    return '<div class="st-filter">' +
      '<div class="form-group"><label>统计年度</label><select onchange="STATS.set(\'year\',+this.value)">' + yearOptions(state.year, 2014, 2023) + '</select></div>' +
      '<div class="form-group"><label>地区</label><select onchange="STATS.set(\'regionId\',this.value)">' + regionOptions(state.regionId) + '</select></div>' +
      '<div class="form-group" style="width:132px"><label>癌种</label><select onchange="STATS.set(\'siteId\',this.value)">' + siteOptions(state.siteId) + '</select></div>' +
      '<div class="form-group"><label>性别</label><select onchange="STATS.set(\'sex\',this.value)">' +
      '<option' + (state.sex === '合计' ? ' selected' : '') + '>合计</option><option' + (state.sex === '男' ? ' selected' : '') +
      '>男</option><option' + (state.sex === '女' ? ' selected' : '') + '>女</option></select></div>' +
      '<div class="st-actions"><button class="btn btn-ghost btn-sm" onclick="STATS.resetTnm()">重置</button>' +
      '<button class="btn btn-primary btn-sm" onclick="STATS.query()">统计</button>' +
      '<button class="btn btn-outline btn-sm" onclick="STATS.exportTnm()">导出</button></div></div>';
  }

  function renderTnm() {
    var d = tnmDistribution(state.year, state.regionId, state.siteId, state.sex);
    var empty = !d.total;
    var svg = empty ? '' : (state.tnmChart === 'pie' ? tnmPieSvg(d) : tnmBarSvg(d));
    var chartBody = empty
      ? '<div style="padding:48px 0;text-align:center;color:#86909c;font-size:13px">暂无登记数据</div>'
      : '<div class="st-tnm-chart">' + svg + '</div>';

    var metrics = '<div class="st-metrics">' +
      metricItem('发病例数', fmtNum(d.total), true) +
      metricItem('已明确分期', fmtNum(d.staged)) +
      metricItem('分期完整率', d.stagePct == null ? '—' : d.stagePct.toFixed(1) + '%') +
      metricItem('早期（I–II期）占比', d.earlyPct == null ? '—' : d.earlyPct.toFixed(1) + '%') +
      '</div>';

    var table = '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th class="txt">TNM 分期</th><th class="num">例数</th><th class="num">占比</th></tr></thead><tbody>' +
      d.stages.map(function (s) {
        return '<tr><td class="txt"><i class="st-tnm-dot" style="background:' + s.color + '"></i>' + htmlEsc(s.name) +
          '</td><td class="num">' + fmtNum(s.n) + '</td><td class="num">' + s.pct.toFixed(1) + '%</td></tr>';
      }).join('') +
      '<tr class="total"><td class="txt">合计</td><td class="num">' + fmtNum(d.total) + '</td><td class="num">' +
      (d.total ? '100.0%' : '—') + '</td></tr></tbody></table></div>';

    var note = '<div class="st-tnm-note">占比 = 该分期例数 ÷ 发病例数；未分期病例计入合计、不纳入早期占比。' +
      '早期（I–II期）占比 =（I期 + II期）÷ 已明确分期例数。统计范围：' + state.year + ' 年 · ' +
      htmlEsc(regionName(state.regionId)) + ' · ' + htmlEsc(siteName(state.siteId)) + ' · ' + htmlEsc(state.sex) + '。</div>';

    return tnmFilterBar() + metrics +
      '<div class="st-grid2">' +
      panel('TNM分期分布', tnmChartToggle(), chartBody, false) +
      panel('分期构成明细', '', table + note, false) +
      '</div>';
  }

  /* ========== 下钻弹层 ========== */
  function showDrill(kind, id) {
    closeStModal();
    var title = kind === 'site' ? siteName(id) : regionName(id);
    var regionId = kind === 'region' ? id : state.regionId;
    var siteId = kind === 'site' ? id : state.siteId;
    var b = computeBundle(state.year, regionId, siteId, state.sex);
    var rows = '';
    for (var i = 0; i < 8; i++) {
      var sex = i % 2 ? '女' : '男';
      rows += '<tr><td>JX' + state.year + String(1000 + hash(id + i) % 9000) + '</td><td>病例' + (i + 1) +
        '</td><td>' + sex + '</td><td>' + (40 + (hash(id + i) % 40)) + '</td><td>' + htmlEsc(siteName(siteId)) +
        '</td><td>' + state.year + '-' + String(1 + i % 12).padStart(2, '0') + '-15</td></tr>';
    }
    document.body.insertAdjacentHTML('beforeend',
      '<div class="st-modal-mask" onclick="if(event.target===this)STATS.closeModal()"><div class="st-modal">' +
      '<div class="st-modal-h"><span>下钻明细 · ' + htmlEsc(title) + '（' + state.year + '）</span><span class="cd-close" onclick="STATS.closeModal()">×</span></div>' +
      '<div class="st-modal-b"><div style="margin-bottom:8px;font-size:13px">发病 ' + fmtNum(b.inc) + ' · 死亡 ' + fmtNum(b.death) +
      ' · 粗发病率 ' + rateCell(b.crudeInc, b.missing) + '</div>' +
      '<div class="table-wrap"><table class="data-table" style="min-width:672px"><thead><tr><th class="txt">登记编号</th><th class="txt">姓名</th><th class="code">性别</th><th class="num">年龄</th><th class="txt">癌种</th><th class="code">确诊日期</th></tr></thead><tbody>' +
      rows + '</tbody></table></div></div>' +
      '<div class="st-modal-f"><button class="btn btn-ghost btn-sm" onclick="STATS.closeModal()">关闭</button></div></div></div>');
  }

  function closeStModal() {
    document.querySelectorAll('.st-modal-mask').forEach(function (el) { el.remove(); });
  }

  function nowStr() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* ========== 渲染路由 ========== */
  function render(id) {
    injectStyles();
    // 旧独立菜单入口并入同页 Tab
    var modeByPage = {
      'analysis-survival': 'tnm'
    };
    if (modeByPage[id]) {
      state.mode = modeByPage[id];
      id = 'analysis-stats';
    }
    /* 「综合部位数据分析」不在本模块渲染：包装后的 renderPage 不会走到这里，
       但 KB 链兜底持有的是上一层的 renderPage，这里再挡一次防止落到报卡工作量。 */
    if (id === 'analysis-site') {
      if (typeof window.DA !== 'undefined' && window.DA && typeof window.DA.render === 'function') {
        return window.DA.render('analysis-site');
      }
      return '<div class="da-empty">综合部位数据分析页面未加载</div>';
    }
    state.page = id;
    return renderStats();
  }

  function refresh() {
    var box = document.getElementById('pageContainer');
    if (!box) return;
    box.innerHTML = render(state.page);
  }

  /* ========== 快捷分析数据接口（供 analysis-quick.js 调用） ==========
     口径与常规统计完全同源：casesOf / getPop / ageRates / asr / CN2000_W，
     不新起数据源、不改率值算法。这里只做「按维度组合拆行 + 排序前聚合」。

     返回：
       { rows:[{key,label,dims,inc,death,pop,crudeInc,crudeDeath,asrCnInc,asrCnDeath,mi,
                ci:{crudeInc:{lo,hi,n,method}, crudeDeath:{...}}, z:{crudeInc,crudeDeath}}],
         dims:['site'], metrics:[...], warnings:[], dataVersion, generatedAt, scopeText }

     95%CI 方法：Poisson 正态近似（rate ± 1.96·√n/pop），仅对有分母的率值给出；
                 标化率不输出区间（口径未确认，见产品方案 Q1）。
     Z-score：在当前结果行集合内按指标计算总体标准差；n<2 或 sd=0 返回 null。 */
  function qaQuery(req) {
    req = req || {};
    var filters = req.filters || {};
    /* 2026-12-02 需求：癌种支持多选，并按癌种各出一行 + 合计行。
       其余维度（地区/年度/年龄/性别）仍作为筛选条件，不拆行。 */
    var metricsReq = req.metrics || [];
    var warnings = [];

    var years = filters.year ? [Number(filters.year)] : [];
    if (!years.length) { for (var y = 2014; y <= 2023; y++) years.push(y); }

    var regionIds;
    if (filters.regionId) regionIds = [filters.regionId];
    else regionIds = ['360000'];

    /* 癌种多选：filters.siteIds 数组（空/含 ALL = 全部癌种）。
       兼容旧字段 siteId（单选）与空值。 */
    var picked = filters.siteIds;
    if (!Array.isArray(picked)) picked = filters.siteId ? [filters.siteId] : [];
    picked = picked.filter(function (s) { return !!s; });
    var allSites = picked.length === 0 || picked.indexOf('ALL') >= 0;
    var siteIds = allSites
      ? SITES.filter(function (s) { return s.id !== 'ALL'; }).map(function (s) { return s.id; })
      : SITES.filter(function (s) { return picked.indexOf(s.id) >= 0; }).map(function (s) { return s.id; });
    if (!siteIds.length) siteIds = ['ALL'];

    var sexList;
    sexList = [filters.sex && filters.sex !== '合计' ? filters.sex : '合计'];

    /* 年龄筛选：优先使用 ageIds（连续区间多选）；兼容旧字段 ageFrom / ageTo。
       注意不能用 Number(v) 判断：Number('') === 0 会把「未选择」误判成 0-4 岁组
       （实测把全年龄例数从 47.8 万压到 4267）。空串/null 一律视为未设置。 */
    function ageIdxOf(v, dflt) {
      if (v === '' || v == null) return dflt;
      var n = Number(v);
      if (!isFinite(n) || n < 0 || n >= AGE_LABELS.length) return dflt;
      return Math.round(n);
    }
    var ageIds = Array.isArray(filters.ageIds) ? filters.ageIds.filter(function (i) {
      return isFinite(Number(i)) && Number(i) >= 0 && Number(i) < AGE_LABELS.length;
    }).map(Number).sort(function (a, b) { return a - b; }) : [];
    var ageFrom, ageTo;
    if (ageIds.length) {
      ageFrom = ageIds[0];
      ageTo = ageIds[ageIds.length - 1];
    } else {
      ageFrom = ageIdxOf(filters.ageFrom, 0);
      ageTo = ageIdxOf(filters.ageTo, AGE_LABELS.length - 1);
      if (ageFrom > ageTo) { var tmpA = ageFrom; ageFrom = ageTo; ageTo = tmpA; }
    }
    var ageFiltered = !(ageFrom === 0 && ageTo === AGE_LABELS.length - 1);
    var AGE_FROM = ageFrom, AGE_TO = ageTo;

    var missingPop = false;
    var AGES = AGE_LABELS.length;

    function ciOf(n, pop) {
      if (pop == null || pop <= 0) return null;
      var rate = n / pop * 1e5;
      var se = Math.sqrt(Math.max(n, 0)) / pop * 1e5;
      return { lo: Math.max(0, rate - 1.96 * se), hi: rate + 1.96 * se, n: n, method: 'Poisson 正态近似' };
    }

    /* 人口缺失时用年龄构成权重折算例数（与 AGE_SHARE 同源，不另造比例） */
    function ageShareRange(from, to, list) {
      var w = [0.002, 0.003, 0.004, 0.008, 0.012, 0.02, 0.03, 0.04, 0.055, 0.07,
        0.09, 0.105, 0.115, 0.12, 0.11, 0.09, 0.07, 0.056];
      var total = 0, part = 0;
      var pick = {};
      if (list && list.length) list.forEach(function (i) { pick[i] = true; });
      for (var i = 0; i < w.length; i++) {
        total += w[i];
        if (list && list.length ? pick[i] : (i >= from && i <= to)) part += w[i];
      }
      return total ? part / total : 1;
    }

    /* 选择哪些年龄组：ageIds 优先（可非连续），否则按 ageFrom~ageTo 连续区间 */
    var AGE_LIST = (ageIds.length ? ageIds.slice() : (function () {
      var a = [];
      for (var i = AGE_FROM; i <= AGE_TO; i++) a.push(i);
      return a;
    })());

    /* 标化率只按所选年龄组计算，并把标准人口权重在所选区间内重新归一，
       否则会拿未选年龄的权重当分母，把标化率压低。 */
    function asrOfSelected(rates, weights) {
      var num = 0, den = 0;
      for (var j = 0; j < AGE_LIST.length; j++) {
        var i = AGE_LIST[j];
        if (rates[i] == null) return null;
        num += rates[i] * weights[i];
        den += weights[i];
      }
      return den ? num / den : null;
    }

    /* 按癌种分桶：每个癌种一行，最后再追加一行合计。
       率值用各自的分子/分母重算；ASR 需要年龄别数组，分桶时一并累加。 */
    function newBucket() {
      return {
        inc: 0, death: 0, pop: 0, popKnown: true,
        incAge: new Array(AGES).fill(0),
        deathAge: new Array(AGES).fill(0),
        popAge: new Array(AGES).fill(0),
        /* 标化分母使用完整年龄人口；粗率分母只累计所选年龄 */
        popAgeFull: new Array(AGES).fill(0),
        ageMissing: false
      };
    }
    var bySite = {};
    var order = [];
    function bucketOf(sid) {
      if (!bySite[sid]) { bySite[sid] = newBucket(); order.push(sid); }
      return bySite[sid];
    }
    var total = newBucket();

    years.forEach(function (year) {
      regionIds.forEach(function (rid) {
        siteIds.forEach(function (sid) {
          sexList.forEach(function (sex) {
            var pop = getPop(year, rid);
            if (pop.missing) missingPop = true;
            var c = casesOf(year, rid, sid, sex);
            var popAge = pop.missing ? null : pop.age;
            var bs = bucketOf(sid);

            if (popAge) {
              /* 标化分母用完整年龄人口，避免未选年龄把率值判成缺失 */
              for (var j = 0; j < AGES; j++) {
                var pvAll = popAge[j] || 0;
                bs.popAgeFull[j] += pvAll;
                total.popAgeFull[j] += pvAll;
              }
              /* 例数与粗率分母只累计所选年龄组（可非连续） */
              AGE_LIST.forEach(function (i) {
                var iv = (c.inc[i] || 0), dv = (c.death[i] || 0), pv = (popAge[i] || 0);
                bs.inc += iv; bs.death += dv;
                bs.incAge[i] += iv; bs.deathAge[i] += dv; bs.popAge[i] += pv; bs.pop += pv;
                total.inc += iv; total.death += dv;
                total.incAge[i] += iv; total.deathAge[i] += dv; total.popAge[i] += pv; total.pop += pv;
              });
            } else {
              /* 人口缺失：例数按年龄构成折算，率值置空 */
              var share = ageShareRange(AGE_FROM, AGE_TO, AGE_LIST);
              var incN = Math.round(c.incTotal * share), dthN = Math.round(c.deathTotal * share);
              bs.inc += incN; bs.death += dthN; bs.popKnown = false; bs.ageMissing = true;
              total.inc += incN; total.death += dthN; total.popKnown = false; total.ageMissing = true;
            }
          });
        });
      });
    });

    function rowOf(b, key, label, dims) {
      var pop = b.popKnown ? b.pop : null;
      var ratesInc = b.ageMissing ? null : ageRates(b.incAge, b.popAgeFull);
      var ratesDeath = b.ageMissing ? null : ageRates(b.deathAge, b.popAgeFull);
      return {
        key: key, label: label, dims: dims || {},
        inc: b.inc, death: b.death, pop: pop,
        crudeInc: crude(b.inc, pop),
        crudeDeath: crude(b.death, pop),
        asrCnInc: ratesInc ? asrOfSelected(ratesInc, CN2000_W) : null,
        asrCnDeath: ratesDeath ? asrOfSelected(ratesDeath, CN2000_W) : null,
        mi: b.inc ? b.death / b.inc : null,
        ci: { crudeInc: ciOf(b.inc, pop), crudeDeath: ciOf(b.death, pop) }
      };
    }

    var rows = order.map(function (sid) {
      return rowOf(bySite[sid], 'site:' + sid, siteName(sid), { site: sid });
    });
    /* 合计行只在选了多个癌种时追加；单选时那一行本身就是合计，避免重复 */
    if (rows.length > 1) rows.push(rowOf(total, 'total', '合计', {}));

    /* Z-score：在当前结果行集合内按指标标准化（需 n≥2）。
       只对癌种行计算，合计行不参与（否则会把汇总值混进分布）。 */
    var siteRows = rows.filter(function (r) { return r.key !== 'total'; });
    var zKeys = ['crudeInc', 'crudeDeath', 'inc', 'death'];
    var zStat = {};
    zKeys.forEach(function (k) {
      var vals = siteRows.map(function (r) { return r[k]; }).filter(function (v) { return v != null && !isNaN(v); });
      var n = vals.length;
      if (n < 2) { zStat[k] = null; return; }
      var mean = vals.reduce(function (a, b) { return a + b; }, 0) / n;
      var variance = vals.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / n;
      var sd = Math.sqrt(variance);
      if (!sd) { zStat[k] = null; return; }
      zStat[k] = { mean: mean, sd: sd, n: n, method: '总体标准差' };
    });
    rows.forEach(function (r) {
      r.z = {};
      var isTotal = (r.key === 'total');
      zKeys.forEach(function (k) {
        var s = zStat[k];
        /* 合计行不参与标准化，也不编造 Z 值 */
        if (isTotal || !s || r[k] == null) { r.z[k] = null; return; }
        r.z[k] = { value: (r[k] - s.mean) / s.sd, mean: s.mean, sd: s.sd, n: s.n, method: s.method };
      });
    });

    if (missingPop) warnings.push('所选范围人口数据缺失，相关率值与置信区间显示为「—」');
    if (ageFiltered) warnings.push('已按年龄组筛选：' + AGE_LIST.map(function (i) { return AGE_LABELS[i]; }).join('、') +
      '；例数与人口分母均只计该区间，标化率按该区间的标准人口权重重新归一');
    if (!siteRows.length) warnings.push('未选择癌种，请至少勾选一个');

    var siteLabelText = allSites ? '全部癌种'
      : siteIds.map(function (s) { return siteName(s); }).join('、');

    return {
      rows: rows,
      dims: ['site'],
      dimLabels: ['癌种'],
      metrics: metricsReq,
      warnings: warnings,
      dataVersion: qaDataVersion(),
      generatedAt: nowStr(),
      scopeText: [
        filters.year ? filters.year + ' 年' : '2014-2023 年',
        filters.regionId ? regionName(filters.regionId) : '全省',
        siteLabelText,
        filters.sex && filters.sex !== '合计' ? filters.sex : '性别合计',
        '按癌种分行'
      ].filter(Boolean).join(' · ')
    };
  }

  var DIM_LIST = [
    { key: 'year', label: '统计年度' },
    { key: 'region', label: '地区' },
    { key: 'site', label: '癌种' },
    { key: 'sex', label: '性别' },
    { key: 'ageGroup', label: '年龄组' }
  ];

  /* 原型数据版本：mock 数据本身不变，版本按自然日推进；
     真实后端应由数据集版本号提供（产品方案 Q5）。 */
  function qaDataVersion() {
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return 'dv-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate());
  }

  window.STATS = {
    handles: function (id) { return !!PAGES[id]; },
    render: render,
    refresh: refresh,
    qaQuery: qaQuery,
    qaDataVersion: qaDataVersion,
    isBurdenTabActive: function () {
      return state.page === 'analysis-stats' && state.mode === 'burden';
    },
    prime: function (obj) {
      if (!obj) return;
      Object.keys(obj).forEach(function (k) { state[k] = obj[k]; });
    },
    set: function (key, value) {
      if (key === 'mode') {
        if (value === 'asr' || value === 'compare' || value === 'age' || value === 'map' || value === 'joinpoint') value = 'burden';
      }
      state[key] = value;
      refresh();
    },
    setMode: function (mode) {
      if (mode === 'asr' || mode === 'compare' || mode === 'age' || mode === 'map' || mode === 'joinpoint') mode = 'burden';
      state.mode = mode;
      refresh();
    },
    query: function () {
      var t0 = Date.now();
      refresh();
      /* L1~L5：查询动作自动留痕（时间/耗时/数据量/敏感/操作），口径与「查询操作日志」页一致 */
      var trs = document.querySelectorAll('#pageContainer .data-table tbody tr').length;
      if (window.DA && window.DA.logOp) window.DA.logOp('执行查询', { costMs: Date.now() - t0, rows: trs });
      toast('已按当前条件完成统计');
    },
    resetStats: function () {
      state.year = 2023;
      state.regionId = '360000';
      state.siteId = 'ALL';
      state.sex = '合计';
      state.mode = 'burden';
      state.viewMode = 'table';
      state.std = 'cn';
      toast('已重置');
      refresh();
    },
    exportCurrent: function () {
      var t0 = Date.now();
      var b = computeBundle(state.year, state.regionId, state.siteId, state.sex);
      downloadCSV('stats_' + state.year + '_' + state.regionId + '.csv',
        ['年度', '地区', '癌种', '性别', '发病数', '死亡数', '粗发病率', '粗死亡率', '中标发病率', '中标死亡率', 'M/I'],
        [[state.year, regionName(state.regionId), siteName(state.siteId), state.sex, b.inc, b.death,
          b.crudeInc == null ? '' : b.crudeInc.toFixed(4), b.crudeDeath == null ? '' : b.crudeDeath.toFixed(4),
          b.asrCnInc == null ? '' : b.asrCnInc.toFixed(4), b.asrCnDeath == null ? '' : b.asrCnDeath.toFixed(4),
          b.mi == null ? '' : b.mi.toFixed(4)]]);
      if (window.DA && window.DA.logOp) window.DA.logOp('导出结果', { costMs: Math.max(1, Date.now() - t0), rows: 1 });
      toast('已下载统计结果 CSV');
    },
    drillDown: function (kind, id) { showDrill(kind, id); },
    closeModal: closeStModal,
    resetTnm: function () {
      state.year = 2023;
      state.regionId = '360000';
      state.siteId = 'ALL';
      state.sex = '合计';
      state.tnmChart = 'bar';
      state.mode = 'tnm';
      toast('已重置');
      refresh();
    },
    exportTnm: function () {
      var t0 = Date.now();
      var d = tnmDistribution(state.year, state.regionId, state.siteId, state.sex);
      exportSvgAsPng(document.getElementById('stTnmSvg'), 'tnm_stage_' + state.year + '_' + state.regionId + '.png');
      downloadCSV('tnm_stage_' + state.year + '_' + state.regionId + '.csv',
        ['统计年度', '地区', '癌种', '性别', 'TNM分期', '例数', '占比%'],
        d.stages.map(function (s) {
          return [state.year, regionName(state.regionId), siteName(state.siteId), state.sex, s.name, s.n, s.pct.toFixed(2)];
        }));
      if (window.DA && window.DA.logOp) window.DA.logOp('导出结果', { costMs: Math.max(1, Date.now() - t0), rows: d.stages.length });
      toast('已导出 TNM 分期分布图表与数据');
    }
  };

  document.addEventListener('click', function (e) {
    if (!state.agePanel) return;
    var wrap = e.target && e.target.closest ? e.target.closest('[data-st-multi],[data-st-year]') : null;
    if (!wrap) {
      state.agePanel = '';
      refresh();
    }
  });

  // 补丁：String.padStart for older env already used — provide fallback in drill
  if (!String.prototype.padStart) {
    // eslint-disable-next-line no-extend-native
    String.prototype.padStart = function (t, p) {
      p = p || ' ';
      var s = String(this);
      while (s.length < t) s = p + s;
      return s;
    };
  }
})();
