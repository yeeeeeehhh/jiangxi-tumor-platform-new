/* ============================================================================
 * qc-center-perf.js — 数据质控中心 · 事中质控绩效与报告
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案》第五章：
 *   P11 质控绩效仪表盘（qcc-perf）  5.2 指标卡 + 趋势折线 + 科室 Top5 + 导出
 *   P12 科室 / 医生排名（qcc-rank）  5.3 双维度排名 + 任意列排序 + 下钻 P01
 *
 * 业务口径（全部以事件的 createdAt 落在统计区间内为准）：
 *   · 按时处理率：事件首次「提交修正 / 验证通过」的时间 ≤ dueAt 记为按时；
 *     没有修正记录的事件按「未按时」计（方案要求，宁可低估不虚高）。
 *     种子数据里 DX-2026-0001 的时间线缺「提交修正」节点但修正记录表有，
 *     因此取二者较早值兜底，避免同一件事因数据源不一致被算成未按时。
 *   · 平均处理时长：创建 → 首次「提交修正」的小时数，未修正的事件不计入分母。
 *   · 验证通过率：区间内事件关联的修正记录中 result='通过' 占已出结果的比例，
 *     「待验证」不计入分母。
 *   · 环比：与「上一个等长周期」比较——今日 vs 昨日、本周 vs 上周、
 *     本月 vs 上月（同日期段）、自定义 vs 紧邻的等长区间。
 *
 * 原型阶段的降级做法（无后端、无图表库、无 PDF 引擎）：
 *   · 折线图用原生 SVG 手绘，不引依赖；
 *   · 「PDF」实为调用浏览器打印，由用户在打印对话框里选择「另存为 PDF」；
 *   · 「Excel」实为带 UTF-8 BOM 的 CSV，Excel 可直接打开。
 *   正式版本应替换为服务端报表生成（PDF 排版 / xlsx 二进制），本文件只保留入口。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-perf] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  var E = QCC.E;

  /* ---------------- 模块内状态 ---------------- */
  var LS_PRESET = 'jx.qcc.perf.eventsPreset.v1';   /* 下钻时写给 P01 的预设筛选 */
  /* 默认「自定义（近 14 天）」：自然周 / 自然月都会把首屏截在种子数据的空档里——
     本周 5 条事件全在办、未闭环，按时处理率与平均时长必然是 0 或空；
     本月从 12-01 起算，而样例数据集中在 11-18~12-01，月初第二天也取不到闭环事件。
     近 14 天正好覆盖全部样例，四个指标都能落到有意义的数值上。 */
  var RANGE = 'custom';                            /* today | week | month | custom */
  var CUSTOM = { from: '', to: '' };               /* 自定义区间（含首尾两天） */
  var RANK_DIM = 'dept';                           /* dept | doctor */
  var RANK_SORT = { key: 'score', dir: 'desc' };   /* 排名页排序状态 */

  var RANGE_ITEMS = [
    { key: 'today', label: '今日' },
    { key: 'week', label: '本周' },
    { key: 'month', label: '本月' },
    { key: 'custom', label: '自定义' }
  ];

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  function startOfDay(d) {
    var x = new Date(d.getTime());
    x.setHours(0, 0, 0, 0);
    return x;
  }
  function addDays(d, n) {
    var x = new Date(d.getTime());
    x.setDate(x.getDate() + n);
    return x;
  }
  /* 周一为一周起点（国内排班与周报口径一致） */
  function startOfWeek(d) {
    var x = startOfDay(d);
    var w = (x.getDay() + 6) % 7;
    return addDays(x, -w);
  }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }

  function fmtPct(v) { return v == null ? '—' : v.toFixed(1) + '%'; }
  function fmtHours(v) { return v == null ? '—' : v.toFixed(1) + ' 小时'; }
  function fmtScore(v) { return (v == null ? 0 : v).toFixed(1); }
  function fmtMD(d) { return QCC.fmtDate(d).slice(5); }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function downloadCsv(name, rows) {
    var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  /* ---------------- 统计区间 ---------------- */
  function defaultCustom() {
    var today = startOfDay(new Date());
    return { from: QCC.fmtDate(addDays(today, -13)), to: QCC.fmtDate(today) };
  }

  /* 返回 {from, to, prevFrom, prevTo, label, prevLabel, days}；区间为左闭右开 */
  function rangeOf(key) {
    var now = new Date();
    var today = startOfDay(now);
    var from, to, prevFrom, prevTo, prevLabel;

    if (key === 'today') {
      from = today; to = addDays(today, 1);
      prevFrom = addDays(today, -1); prevTo = today; prevLabel = '昨日';
    } else if (key === 'month') {
      from = startOfMonth(now);
      to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
      prevFrom = new Date(from.getFullYear(), from.getMonth() - 1, 1);
      prevTo = from;
      prevLabel = '上月';
    } else if (key === 'custom') {
      var cf = QCC.parseTime(CUSTOM.from || defaultCustom().from);
      var ct = QCC.parseTime(CUSTOM.to || defaultCustom().to);
      if (!cf) cf = addDays(today, -13);
      if (!ct) ct = today;
      from = startOfDay(cf);
      to = addDays(startOfDay(ct), 1);
      if (to <= from) to = addDays(from, 1);
      var span = to.getTime() - from.getTime();
      prevFrom = new Date(from.getTime() - span);
      prevTo = new Date(from.getTime());
      prevLabel = '上期';
    } else {                                   /* week，默认分支 */
      from = startOfWeek(now);
      to = addDays(from, 7);
      prevFrom = addDays(from, -7);
      prevTo = from;
      prevLabel = '上周';
    }

    return {
      key: key, from: from, to: to,
      prevFrom: prevFrom, prevTo: prevTo, prevLabel: prevLabel,
      days: Math.round((to.getTime() - from.getTime()) / 86400000),
      label: QCC.fmtDate(from) + ' ~ ' + QCC.fmtDate(addDays(to, -1))
    };
  }

  function eventsIn(r) {
    return QCC.db.events.filter(function (e) {
      var t = QCC.parseTime(e.createdAt);
      return !!t && t >= r.from && t < r.to;
    });
  }
  function eventsBetween(a, b) {
    return QCC.db.events.filter(function (e) {
      var t = QCC.parseTime(e.createdAt);
      return !!t && t >= a && t < b;
    });
  }

  /* ---------------- 指标计算 ---------------- */
  /* 首次「提交修正」时间：时间线优先，缺节点时回退到修正记录表 */
  function firstSubmitTime(e) {
    var best = null;
    (e.timeline || []).forEach(function (n) {
      if (n.type !== '提交修正') return;
      var d = QCC.parseTime(n.t);
      if (d && (!best || d < best)) best = d;
    });
    QCC.db.corrections.forEach(function (c) {
      if (c.eventId !== e.id) return;
      var d = QCC.parseTime(c.at);
      if (d && (!best || d < best)) best = d;
    });
    return best;
  }
  /* 首次「提交修正 / 验证通过 / 关闭」时间：按时处理率的判定锚点。
     方案原文「在 dueAt 之前提交修正（或进入已验证 / 关闭）」，三类节点取最早一次。 */
  function firstCloseTime(e) {
    var best = null;
    (e.timeline || []).forEach(function (n) {
      if (n.type !== '提交修正' && n.type !== '验证通过' && n.type !== '关闭') return;
      var d = QCC.parseTime(n.t);
      if (d && (!best || d < best)) best = d;
    });
    return best || firstSubmitTime(e);
  }

  function calc(list) {
    var total = list.length;
    var onTime = 0;
    var spans = [];
    var ids = {};

    list.forEach(function (e) {
      ids[e.id] = 1;
      var due = QCC.parseTime(e.dueAt);
      var close = firstCloseTime(e);
      if (due && close && close <= due) onTime++;

      var submit = firstSubmitTime(e);
      var created = QCC.parseTime(e.createdAt);
      if (submit && created) spans.push((submit.getTime() - created.getTime()) / 3600000);
    });

    var cs = QCC.db.corrections.filter(function (c) { return ids[c.eventId]; });
    var passNum = cs.filter(function (c) { return c.result === '通过'; }).length;
    var decided = cs.filter(function (c) { return c.result === '通过' || c.result === '不通过'; }).length;

    /* 在办：尚未到期、也还没有任何修正提交——按口径仍计入分母（未修正 = 未按时），
       但单独计数，便于解释短周期内比率被拉低的原因 */
    var now = new Date();
    var pending = list.filter(function (e) {
      var due = QCC.parseTime(e.dueAt);
      return due && due > now && !firstCloseTime(e);
    }).length;

    return {
      total: total,
      onTimeNum: onTime,
      pending: pending,
      onTimeRate: total ? onTime / total * 100 : null,
      fixCount: spans.length,
      avgHours: spans.length ? spans.reduce(function (a, b) { return a + b; }, 0) / spans.length : null,
      corrTotal: cs.length,
      passNum: passNum,
      passDen: decided,
      passRate: decided ? passNum / decided * 100 : null
    };
  }

  /* 环比：goodUp 为真表示「上升是好事」（比率类），否则上升是坏事（事件数、时长） */
  function delta(cur, prev, kind, goodUp) {
    /* 任一期无数据时不编造箭头，留空由文案说明（避免出现「——」这种双破折号） */
    if (cur == null || prev == null) return { text: '', cls: 'qcp-d-flat', note: '' };
    var d = cur - prev;
    if (Math.abs(d) < 1e-9) return { text: '持平', cls: 'qcp-d-flat', note: '' };
    var up = d > 0;
    var good = goodUp ? up : !up;
    var arrow = up ? '↑' : '↓';
    var text;
    if (kind === 'pct') text = arrow + ' ' + Math.abs(d).toFixed(1) + 'pp';
    else if (kind === 'hour') text = arrow + ' ' + Math.abs(d).toFixed(1) + ' 小时';
    else text = arrow + ' ' + Math.abs(d) + ' 条';
    return { text: text, cls: good ? 'is-good' : 'is-bad', note: '' };
  }

  /* ---------------- 趋势分桶 ---------------- */
  function bucketsOf(r) {
    var mode;
    if (r.key === 'today') mode = 'hour';
    else if (r.key === 'month') mode = 'week';
    else if (r.key === 'custom') mode = r.days > 21 ? 'week' : 'day';
    else mode = 'day';

    /* 只画到「现在」：未来时段没有数据，画成 0 会形成假下跌，干扰趋势判断 */
    var now = new Date();
    var drawEnd = r.to;
    if (mode !== 'week') {
      var cap = mode === 'hour' ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1)
        : addDays(startOfDay(now), 1);
      if (cap < drawEnd) drawEnd = cap;
    }

    var out = [];
    var i, t;
    if (mode === 'hour') {
      for (i = 0; i < 24; i++) {
        var hs = new Date(r.from.getTime() + i * 3600000);
        if (hs >= drawEnd) break;
        out.push({ start: hs, end: new Date(hs.getTime() + 3600000), label: pad2(i) + ':00', short: String(i) });
      }
    } else if (mode === 'week') {
      /* 首桶从统计起点开始裁切，避免「本月」把上月最后几天的事件带进来 */
      t = startOfWeek(r.from);
      if (t < r.from) t = r.from;
      for (; t < r.to && t <= now; t = addDays(t, 7)) {
        var we = addDays(t, 7);
        if (we > r.to) we = r.to;
        out.push({ start: t, end: we, label: fmtMD(t) + ' 当周', short: fmtMD(t) });
      }
    } else {
      for (t = startOfDay(r.from); t < drawEnd; t = addDays(t, 1)) {
        out.push({ start: t, end: addDays(t, 1), label: QCC.fmtDate(t), short: fmtMD(t) });
      }
    }

    var list = eventsIn(r);
    out.forEach(function (b) {
      b.count = list.filter(function (e) {
        var d = QCC.parseTime(e.createdAt);
        return d >= b.start && d < b.end;
      }).length;
    });
    return { mode: mode, items: out };
  }

  /* ---------------- SVG 折线图（无依赖） ---------------- */
  function chartSvg(buckets) {
    var items = buckets.items;
    var n = items.length;
    var W = 760, H = 240, PL = 44, PR = 18, PT = 18, PB = 34;
    var iw = W - PL - PR, ih = H - PT - PB;

    var max = 0;
    items.forEach(function (b) { if (b.count > max) max = b.count; });
    var stepV = max <= 4 ? 1 : Math.ceil(max / 4);
    var yMax = Math.max(stepV, Math.ceil(max / stepV) * stepV);

    function X(i) { return n <= 1 ? PL + iw / 2 : PL + iw * i / (n - 1); }
    function Y(v) { return PT + ih - ih * v / yMax; }

    var parts = [];
    parts.push('<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="偏差事件数量趋势折线图" ' +
      'preserveAspectRatio="xMidYMid meet">');

    /* 横向网格 + 纵轴刻度 */
    for (var v = 0; v <= yMax; v += stepV) {
      parts.push('<line x1="' + PL + '" y1="' + Y(v) + '" x2="' + (PL + iw) + '" y2="' + Y(v) + '" ' +
        'stroke="#eef2f7" stroke-width="1"/>');
      parts.push('<text x="' + (PL - 8) + '" y="' + (Y(v) + 3.5) + '" text-anchor="end" class="qcp-axis">' +
        v + '</text>');
    }
    /* 坐标轴 */
    parts.push('<line x1="' + PL + '" y1="' + Y(0) + '" x2="' + (PL + iw) + '" y2="' + Y(0) + '" ' +
      'stroke="#cbd5e1" stroke-width="1"/>');
    parts.push('<line x1="' + PL + '" y1="' + PT + '" x2="' + PL + '" y2="' + Y(0) + '" ' +
      'stroke="#cbd5e1" stroke-width="1"/>');

    /* 面积 + 折线（单点时只画点，不画退化路径） */
    if (n > 1) {
      var line = items.map(function (b, i) { return X(i) + ',' + Y(b.count); }).join(' ');
      var area = 'M' + X(0) + ',' + Y(0) + ' L' +
        items.map(function (b, i) { return X(i) + ',' + Y(b.count); }).join(' L') +
        ' L' + X(n - 1) + ',' + Y(0) + ' Z';
      parts.push('<path d="' + area + '" fill="#3d5a80" fill-opacity="0.05"/>');
      parts.push('<polyline points="' + line + '" fill="none" stroke="#3d5a80" stroke-width="1.8" ' +
        'stroke-linejoin="round" stroke-linecap="round"/>');
    }

    /* 数据点 + hover title（原生 tooltip） */
    items.forEach(function (b, i) {
      parts.push('<circle cx="' + X(i) + '" cy="' + Y(b.count) + '" r="3.2" fill="#fff" ' +
        'stroke="#3d5a80" stroke-width="1.6"><title>' + E(b.label) + '：' + b.count + ' 条</title></circle>');
    });

    /* 横轴标签：拥挤时隔几个画一个 */
    var skip = Math.max(1, Math.ceil(n / 9));
    items.forEach(function (b, i) {
      if (i % skip !== 0 && i !== n - 1) return;
      parts.push('<text x="' + X(i) + '" y="' + (H - 12) + '" text-anchor="middle" class="qcp-axis">' +
        E(b.short) + '</text>');
    });

    parts.push('</svg>');
    return parts.join('');
  }

  /* ---------------- P11 时间范围控件 ---------------- */
  function rangeBar(r, compact) {
    var seg = RANGE_ITEMS.map(function (it) {
      return '<button type="button" class="qcp-seg-btn' + (RANGE === it.key ? ' is-active' : '') +
        '" data-qcc="perfRange" data-arg="' + it.key + '">' + it.label + '</button>';
    }).join('');

    var custom = '';
    if (RANGE === 'custom') {
      var c = CUSTOM.from ? CUSTOM : defaultCustom();
      custom = '<span class="qcp-custom">' +
        '<input type="date" id="perfFrom" value="' + E(c.from) + '" max="' + QCC.today() + '" onchange="QCC.perfCustom()">' +
        '<span class="qcc-muted">至</span>' +
        '<input type="date" id="perfTo" value="' + E(c.to) + '" max="' + QCC.today() + '" onchange="QCC.perfCustom()">' +
        '</span>';
    }

    var note = compact
      ? '<span class="qcp-range-note">统计区间 ' + E(r.label) + ' · 共 ' + r.days + ' 天</span>'
      : '<span class="qcp-range-note">统计区间 ' + E(r.label) + ' · 共 ' + r.days + ' 天' +
        '<span class="qcp-refresh">数据每 10 分钟自动更新 · 最近更新 ' + QCC.nowStr() + '</span></span>';

    return '<div class="qcp-toolbar"><div class="qcp-seg">' + seg + '</div>' + custom + note + '</div>';
  }

  /* ---------------- P11 指标卡 ---------------- */
  function kpiCard(label, valueText, d, sub) {
    return '<div class="qcc-kpi">' +
      '<div class="qcc-kpi-label">' + E(label) + '</div>' +
      '<div class="qcc-kpi-value">' + valueText + '<span class="qcp-delta ' + d.cls + '">' + E(d.text) + '</span></div>' +
      '<div class="qcc-kpi-sub">' + sub + '</div>' +
      '</div>';
  }

  function renderPerf() {
    QCC.reload();

    var r = rangeOf(RANGE);
    var cur = calc(eventsIn(r));
    var prev = calc(eventsBetween(r.prevFrom, r.prevTo));

    var dTotal = delta(cur.total, prev.total, 'count', false);
    var dOnTime = delta(cur.onTimeRate, prev.onTimeRate, 'pct', true);
    var dAvg = delta(cur.avgHours, prev.avgHours, 'hour', false);
    var dPass = delta(cur.passRate, prev.passRate, 'pct', true);

    var prevTag = r.prevLabel;
    var prevCountNote = prev.total ? '对比' + prevTag + ' ' + prev.total + ' 条' : '对比' + prevTag + '（无数据）';
    var kpis =
      kpiCard('偏差事件总数', String(cur.total), dTotal, prevCountNote) +
      kpiCard('按时处理率', fmtPct(cur.onTimeRate), dOnTime,
        (prev.onTimeRate == null ? '上期无数据' : '上期 ' + fmtPct(prev.onTimeRate)) +
        ' · 分母 ' + cur.total + ' 条' + (cur.pending ? '，其中 ' + cur.pending + ' 条在办未到期也计入' : '')) +
      kpiCard('平均处理时长', fmtHours(cur.avgHours), dAvg,
        (prev.avgHours == null ? '上期无数据' : '上期 ' + fmtHours(prev.avgHours)) +
        ' · 基于 ' + cur.fixCount + ' 条已修正记录') +
      kpiCard('验证通过率', fmtPct(cur.passRate), dPass,
        (prev.passRate == null ? '上期无数据' : '上期 ' + fmtPct(prev.passRate)) +
        ' · 分母 ' + cur.passDen + ' 条已出结果修正' + (cur.passDen ? '' : '（待验证不计）'));

    var bk = bucketsOf(r);
    var total = bk.items.reduce(function (a, b) { return a + b.count; }, 0);
    var peak = bk.items.reduce(function (a, b) { return b.count > a ? b.count : a; }, 0);
    var unit = bk.mode === 'hour' ? '按小时' : (bk.mode === 'week' ? '按周' : '按天');
    var chartCaption = unit + '统计 · 合计 ' + total + ' 条' + (peak ? ' · 单点上榜 ' + peak + ' 条' : '');

    var chartBody = (total || bk.items.length > 1)
      ? chartSvg(bk)
      : QCC.empty('当前区间内没有偏差事件');

    /* 排行预览复用排名页的同一套口径，避免两页数字对不上 */
    var rows = rankRows('dept', r).slice(0, 5);
    var topBody = rows.length
      ? '<div class="qcp-top5">' + rows.map(function (x) {
          return '<div class="qcp-top-row">' +
            '<span class="qcp-top-rank">' + x.rank + '</span>' +
            '<span class="qcp-top-name">' + E(x.name) + '</span>' +
            '<span class="qcp-top-meta">' + x.total + ' 条 · 按时 ' + fmtPct(x.onTimeRate) + '</span>' +
            '<span class="qcp-top-score" title="综合得分">' + fmtScore(x.score) + '</span>' +
            '</div>';
        }).join('') + '</div>' +
        '<div class="qcp-top-foot"><a href="javascript:void(0)" class="qcc-op-link" data-qcc="perfGoRank">查看完整排名 →</a></div>'
      : QCC.empty('当前区间内没有可排名的科室');

    var body = rangeBar(r, false) +
      '<div class="qcc-kpis">' + kpis + '</div>' +
      QCC.panel('偏差事件趋势', chartBody, '<span class="qcc-muted qcp-panel-note">' + E(chartCaption) + '</span>') +
      QCC.panel('科室排名 Top5', topBody,
        '<span class="qcc-muted qcp-panel-note">综合得分 = 按时 40% + 验证 40% + 事件数归一 20%</span>');

    return QCC.page({
      id: 'qcc-perf',
      title: '质控绩效仪表盘',
      sub: '按统计区间汇总偏差事件的处理质量；环比与上一个等长周期比较，箭头方向按指标性质判定（事件数、时长上升为负向）。',
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="perfExport">导出报告</button>',
      body: body
    });
  }

  /* ---------------- 排名计算（P11 Top5 与 P12 共用） ---------------- */
  function staffIdByName(name) {
    var hit = QCC.STAFF.filter(function (s) { return s.name === name; })[0];
    return hit ? hit.id : '';
  }

  /* 综合得分 = 按时处理率 × 40% + 验证通过率 × 40% + 事件数归一化 × 20%
     事件数归一化 = 本维度事件数 ÷ 同维度最大事件数（封顶 1）。
     口径理由：事件多说明问题暴露充分，给少量正向激励；但权重压到 20%，
     避免「上报越多得分越高」诱导凑数，也不做负向扣分（少报不该被奖励）。 */
  function rankRows(dim, r) {
    var list = eventsIn(r);
    var map = {};
    list.forEach(function (e) {
      var name = dim === 'dept' ? (e.dept || '未标注科室') : (e.doctor || '未标注医生');
      if (!map[name]) map[name] = { name: name, events: [] };
      map[name].events.push(e);
    });

    var rows = Object.keys(map).map(function (k) {
      var m = map[k];
      var c = calc(m.events);
      return {
        name: k, total: c.total,
        onTimeRate: c.onTimeRate, passRate: c.passRate,
        fixCount: c.fixCount,
        staffId: dim === 'doctor' ? staffIdByName(k) : ''
      };
    });

    var maxEvents = rows.reduce(function (m, x) { return Math.max(m, x.total); }, 0) || 1;
    rows.forEach(function (x) {
      var onT = x.onTimeRate == null ? 0 : x.onTimeRate;
      var pass = x.passRate == null ? 0 : x.passRate;   /* 无验证记录按 0 计入，见页脚说明 */
      x.score = onT * 0.4 + pass * 0.4 + (x.total / maxEvents) * 100 * 0.2;
    });
    /* 得分保留 1 位小数后再排名，避免 86.66… 与 86.64 在界面上同显 86.7 却名次不同 */
    rows.forEach(function (x) {
      x.score = Math.round(x.score * 10) / 10;
    });

    rows.sort(function (a, b) { return b.score - a.score || b.total - a.total; });
    rows.forEach(function (x, i) { x.rank = i + 1; });
    return rows;
  }

  /* ---------------- P12 排名页 ---------------- */
  function medalOf(rank) {
    if (rank === 1) return '<span class="qcp-medal" title="第 1 名">🥇</span>';
    if (rank === 2) return '<span class="qcp-medal" title="第 2 名">🥈</span>';
    if (rank === 3) return '<span class="qcp-medal" title="第 3 名">🥉</span>';
    return '<span class="qcp-rank-no">' + rank + '</span>';
  }

  function rankTh(label, key, extraCls, title) {
    var mark = RANK_SORT.key === key ? (RANK_SORT.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="qcp-th-sort' + (extraCls ? ' ' + extraCls : '') + '" data-qcc="perfSort" ' +
      'data-arg="' + E(key) + '"' + (title ? ' title="' + E(title) + '"' : '') + '>' + E(label) + mark + '</th>';
  }

  function renderRank() {
    QCC.reload();

    var r = rangeOf(RANGE);
    var rows = rankRows(RANK_DIM, r);

    var dir = RANK_SORT.dir === 'asc' ? 1 : -1;
    var sorted = rows.slice().sort(function (a, b) {
      var k = RANK_SORT.key;
      if (k === 'name') return (a.name > b.name ? 1 : (a.name < b.name ? -1 : 0)) * dir;
      var va, vb;
      if (k === 'events') { va = a.total; vb = b.total; }
      else if (k === 'onTime') { va = a.onTimeRate == null ? -1 : a.onTimeRate; vb = b.onTimeRate == null ? -1 : b.onTimeRate; }
      else if (k === 'verify') { va = a.passRate == null ? -1 : a.passRate; vb = b.passRate == null ? -1 : b.passRate; }
      else { va = a.score; vb = b.score; }
      if (va === vb) return a.rank - b.rank;
      return va > vb ? dir : -dir;
    });

    var head = '<tr>' +
      '<th class="qcp-th-rank">排名</th>' +
      rankTh(RANK_DIM === 'dept' ? '科室' : '医生', 'name') +
      rankTh('偏差事件数', 'events', 'qcp-num') +
      rankTh('按时处理率', 'onTime', 'qcp-num') +
      rankTh('验证通过率', 'verify', 'qcp-num') +
      rankTh('综合得分', 'score', 'qcp-num', '按时处理率×40% + 验证通过率×40% + 事件数归一化×20%') +
      '<th>操作</th></tr>';

    var bodyRows = sorted.map(function (x) {
      var arg = RANK_DIM === 'dept'
        ? 'dept|' + x.name
        : 'doctor|' + (x.staffId || '') + '|' + x.name;
      return '<tr>' +
        '<td class="qcp-th-rank">' + medalOf(x.rank) + '</td>' +
        '<td class="qcp-rank-name">' + E(x.name) + '</td>' +
        '<td class="qcp-num">' + x.total + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.onTimeRate) + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.passRate) + '</td>' +
        '<td class="qcp-num qcp-score">' + fmtScore(x.score) + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm" data-qcc="perfDrill" data-arg="' + E(arg) + '">查看详情</button></td>' +
        '</tr>';
    }).join('');

    var table = rows.length
      ? '<div class="table-wrap"><table class="data-table qcp-rank-table"><thead>' + head +
        '</thead><tbody>' + bodyRows + '</tbody></table></div>'
      : QCC.empty('当前统计区间内没有可排名的' + (RANK_DIM === 'dept' ? '科室' : '医生'));

    var tabs = QCC.tabs([
      { key: 'dept', label: '科室维度', count: null },
      { key: 'doctor', label: '医生维度', count: null }
    ], RANK_DIM, 'perfTab');

    var body = tabs + rangeBar(r, true) + table +
      '<div class="qcp-note">' +
        '综合得分 = 按时处理率 × 40% + 验证通过率 × 40% + 事件数归一化 × 20%；' +
        '事件数归一化 = 本维度事件数 ÷ 同维度最大事件数（封顶 1），用于体现问题暴露充分，权重低于处理质量。' +
        '无验证记录时验证通过率按 0 计入综合得分，表格中显示为「—」。' +
        '排名结果可用于绩效参考，具体奖惩机制请线下对接管理部门。' +
      '</div>';

    return QCC.page({
      id: 'qcc-rank',
      title: RANK_DIM === 'dept' ? '科室质控排名' : '医生质控排名',
      sub: '统计区间 ' + r.label + '，按偏差事件的处理质量汇总；点击表头可切换任意指标升 / 降序，排名列始终按综合得分。',
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="perfBackPerf">返回仪表盘</button>',
      body: body
    });
  }

  /* ============================================================================
   * 下钻：跳 P01 并自动带上科室 / 责任人 / 统计区间筛选
   *
   * qc-center-events.js 的筛选状态 LIST_F 是模块私有变量，只暴露了读 DOM 的
   * QCC.evFilter(node)。因此这里不改对方文件，而是：
   *   1) QCC.perfPreset 把预设写进 localStorage（便于刷新后仍可重放）；
   *   2) 跳转后等页面渲染完成，逐个按 id 取控件、赋值并派发原生 change，
   *      由对方自己的 onchange="QCC.evFilter(this)" 落到 LIST_F 并重渲染。
   * 每派发一次对方会整页重渲染，所以必须「取一个→设一个→再重新取下一个」，
   * 不能在旧 DOM 上批量设值。控件取不到时退化为只跳转 + 提示手动筛选。
   * ========================================================================== */
  function toast(msg, type) { QCC.toast(msg, type); }

  function applyPreset(preset, label) {
    var fields = [];
    if (preset.dept) fields.push(['evfDept', preset.dept]);
    if (preset.ownerId) fields.push(['evfOwner', preset.ownerId]);
    if (preset.from) fields.push(['evfFrom', preset.from]);
    if (preset.to) fields.push(['evfTo', preset.to]);
    if (!fields.length) return;

    var i = 0;
    var wait = 0;

    function step() {
      if (i >= fields.length) {
        toast('已按「' + label + '」筛选偏差事件');
        return;
      }
      var id = fields[i][0], val = fields[i][1];
      var node = el(id);
      if (!node) {
        if (wait++ < 10) { setTimeout(step, 80); return; }
        toast('已跳转偏差事件，但页面未提供筛选控件，请手动筛选：' + label, 'error');
        return;
      }
      node.value = val;
      try { node.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      i++;
      wait = 0;
      setTimeout(step, 40);
    }
    setTimeout(step, 30);
  }

  QCC.perfPreset = function (preset) {
    try { QCC.store.set(LS_PRESET, JSON.stringify(preset || {})); } catch (e) {}
  };

  /* ---------------- 导出报告 ---------------- */
  var exportModal = null;

  function exportRows(r) {
    var cur = calc(eventsIn(r));
    var prev = calc(eventsBetween(r.prevFrom, r.prevTo));
    var rows = [
      ['质控绩效报告'],
      ['统计区间', r.label, '共 ' + r.days + ' 天'],
      [],
      ['指标', '本期', '上期（' + r.prevLabel + '）'],
      ['偏差事件总数', cur.total, prev.total],
      ['按时处理率', fmtPct(cur.onTimeRate), fmtPct(prev.onTimeRate)],
      ['平均处理时长（小时）', cur.avgHours == null ? '—' : cur.avgHours.toFixed(1), prev.avgHours == null ? '—' : prev.avgHours.toFixed(1)],
      ['验证通过率', fmtPct(cur.passRate), fmtPct(prev.passRate)],
      [],
      ['排名', '科室', '偏差事件数', '按时处理率', '验证通过率', '综合得分']
    ];
    rankRows('dept', r).forEach(function (x) {
      rows.push([x.rank, x.name, x.total, fmtPct(x.onTimeRate), fmtPct(x.passRate), fmtScore(x.score)]);
    });
    var bk = bucketsOf(r);
    rows.push([]);
    rows.push([bk.mode === 'hour' ? '时段' : (bk.mode === 'week' ? '周起始' : '日期'), '偏差事件数']);
    bk.items.forEach(function (b) { rows.push([b.label, b.count]); });
    return rows;
  }

  QCC.actions.perfExport = function () {
    var r = rangeOf(RANGE);
    var opts = RANGE_ITEMS.map(function (it) {
      return '<option value="' + it.key + '"' + (it.key === RANGE ? ' selected' : '') + '>' + it.label + '</option>';
    }).join('');

    exportModal = QCC.modal({
      title: '导出质控绩效报告',
      body:
        '<div class="qcp-export">' +
          '<div class="form-group" data-field="perfFmt"><label>导出格式</label>' +
            '<div class="qcc-radio-group">' +
              '<label class="qcc-radio"><input type="radio" name="perfFmt" value="pdf" checked>PDF（打印为 PDF）</label>' +
              '<label class="qcc-radio"><input type="radio" name="perfFmt" value="xlsx">Excel（导出 CSV）</label>' +
            '</div>' +
          '</div>' +
          '<div class="form-group" data-field="perfRangeSel"><label>统计区间</label>' +
            '<select id="perfExportRange">' + opts + '</select>' +
          '</div>' +
          '<div class="qcc-hint">当前区间：' + E(r.label) + '（共 ' + r.days + ' 天）。' +
            '原型阶段 PDF 走浏览器打印、Excel 走 CSV（UTF-8 BOM），正式版应由服务端生成。</div>' +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="perfExportOk">确认导出</button>',
      onClose: function () { exportModal = null; }
    });
  };

  QCC.actions.perfExportOk = function () {
    if (!exportModal) return;
    var root = exportModal.el;
    var radio = root.querySelector('input[name="perfFmt"]:checked');
    var fmt = radio ? radio.value : 'pdf';
    var sel = el('perfExportRange');
    var key = sel && sel.value ? sel.value : RANGE;
    var r = rangeOf(key);

    exportModal.close();
    exportModal = null;

    if (fmt === 'xlsx') {
      downloadCsv('质控绩效报告_' + QCC.today() + '.csv', exportRows(r));
      toast('已导出 CSV（UTF-8 BOM），可直接用 Excel 打开');
      return;
    }
    /* 原型降级：无 PDF 引擎，交给浏览器打印对话框选「另存为 PDF」 */
    toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, 120);
  };

  /* ---------------- 交互注册 ---------------- */
  QCC.actions.perfRange = function (key) {
    RANGE = key;
    if (key === 'custom' && !CUSTOM.from) CUSTOM = defaultCustom();
    QCC.rerender();
  };

  QCC.perfCustom = function () {
    var f = el('perfFrom'), t = el('perfTo');
    if (f) CUSTOM.from = f.value;
    if (t) CUSTOM.to = t.value;
    RANGE = 'custom';
    /* 起止倒置时区间会被收敛成 1 天，必须先告知，避免用户以为筛选没生效 */
    if (CUSTOM.from && CUSTOM.to && CUSTOM.from > CUSTOM.to) {
      var tmp = CUSTOM.from;
      CUSTOM.from = CUSTOM.to;
      CUSTOM.to = tmp;
      QCC.toast('起止日期已按先后顺序对调', 'error');
    }
    QCC.rerender();
  };

  QCC.actions.perfTab = function (key) {
    RANK_DIM = key === 'doctor' ? 'doctor' : 'dept';
    RANK_SORT = { key: 'score', dir: 'desc' };
    QCC.rerender();
  };

  QCC.actions.perfSort = function (key) {
    if (RANK_SORT.key === key) RANK_SORT.dir = RANK_SORT.dir === 'asc' ? 'desc' : 'asc';
    else RANK_SORT = { key: key, dir: key === 'name' ? 'asc' : 'desc' };
    QCC.rerender();
  };

  QCC.actions.perfGoRank = function () { go('qcc-rank'); };
  QCC.actions.perfBackPerf = function () { go('qcc-perf'); };

  QCC.actions.perfDrill = function (arg) {
    var parts = String(arg || '').split('|');
    var dim = parts[0];
    var key = parts[1] || '';
    var name = parts[2] || key;

    var r = rangeOf(RANGE);
    var preset = {
      dept: dim === 'dept' ? key : '',
      ownerId: dim === 'doctor' ? key : '',
      from: QCC.fmtDate(r.from),
      to: QCC.fmtDate(addDays(r.to, -1))
    };
    QCC.perfPreset(preset);

    var label = (dim === 'dept' ? '科室 ' + key : '医生 ' + name) +
      ' · ' + preset.from + ' ~ ' + preset.to;
    go('qcc-events');

    if (dim === 'doctor' && !key) {
      /* 医生名在人员库里映射不到 id，P01 的责任人筛选无从赋值 */
      toast('已跳转偏差事件；未匹配到责任人账号，请手动筛选医生：' + name, 'error');
      return;
    }
    applyPreset(preset, label);
  };

  /* 保留一份映射表供排障（console 里可查预设内容） */
  QCC.perfDebug = function () {
    var raw = QCC.store.get(LS_PRESET);
    try { return raw ? JSON.parse(raw) : null; } catch (e) { return raw; }
  };

  /* 报告导出走 window.print()，打印时隐藏导航与操作区，只留报表主体
     （类名沿用 app.html 的 .topbar / .sidebar / .breadcrumb / .btn） */
  var PRINT_CSS = [
    '@media print{',
    '.topbar,.sidebar,.breadcrumb,.qcc-head-actions,.qcp-seg,.qcp-custom,.qcc-tabs,',
    '.qcp-range-note .qcp-refresh,.qcp-top-foot,.qcp-rank-table th:last-child,',
    '.qcp-rank-table td:last-child{display:none!important}',
    '.main-content{position:static;padding:0;overflow:visible}',
    '.panel{break-inside:avoid;box-shadow:none}',
    'body{background:#fff}',
    '}'
  ].join('');

  var printStyle = document.createElement('style');
  printStyle.id = 'qcp-print-style';
  printStyle.textContent = PRINT_CSS;
  document.head.appendChild(printStyle);

  /* ---------------- 样式 ---------------- */
  var CSS = [
    /* 时间范围 / 工具条 */
    '.qcp-toolbar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:14px}',
    '.qcp-seg{display:inline-flex;border:1px solid var(--border);border-radius:6px;overflow:hidden;background:#fff}',
    '.qcp-seg-btn{height:32px;padding:0 14px;border:0;border-right:1px solid var(--border);background:#fff;' +
      'color:#475569;font-size:13px;cursor:pointer}',
    '.qcp-seg-btn:last-child{border-right:0}',
    '.qcp-seg-btn:hover{background:var(--primary-soft);color:var(--primary)}',
    '.qcp-seg-btn.is-active{background:var(--primary-soft);color:var(--primary);font-weight:600}',
    '.qcp-custom{display:inline-flex;align-items:center;gap:6px}',
    '.qcp-custom input[type="date"]{height:32px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;color:#1f2937}',
    '.qcp-range-note{font-size:12.5px;color:#64748b;display:inline-flex;align-items:center;gap:12px;flex-wrap:wrap}',
    '.qcp-refresh{color:#94a3b8;font-size:12px}',
    '.qcp-refresh:before{content:"·";margin-right:8px}',
    /* 指标卡环比 */
    '.qcp-delta{display:inline-block;margin-left:8px;font-size:12.5px;font-weight:600;vertical-align:2px}',
    '.qcp-delta.is-good{color:#2e7d32}',
    '.qcp-delta.is-bad{color:#b42335}',
    '.qcp-delta.qcp-d-flat{color:#94a3b8;font-weight:500}',
    /* 图表 */
    '.qcp-chart, .panel-body svg{display:block}',
    '.panel-body > svg{width:100%;height:auto}',
    '.qcp-axis{font-size:11px;fill:#94a3b8}',
    '.qcp-panel-note{font-size:12px;font-weight:400}',
    /* Top5 预览 */
    '.qcp-top5{display:flex;flex-direction:column}',
    '.qcp-top-row{display:flex;align-items:center;gap:12px;padding:9px 2px;border-bottom:1px solid #f1f5f9;font-size:13px}',
    '.qcp-top-row:last-child{border-bottom:0}',
    '.qcp-top-rank{flex:0 0 22px;height:22px;line-height:22px;text-align:center;border-radius:4px;' +
      'background:#eef2f7;color:#475569;font-size:12px;font-weight:600}',
    '.qcp-top-name{flex:0 0 120px;color:var(--color-text-title);font-weight:600}',
    '.qcp-top-meta{flex:1;color:#64748b;font-size:12.5px}',
    '.qcp-top-score{font-family:var(--font-num,monospace);font-weight:600;color:var(--color-text-title)}',
    '.qcp-top-foot{padding-top:10px}',
    /* 排名表 */
    '.qcp-rank-table{min-width:820px}',
    '.qcp-rank-table th.qcp-th-sort{cursor:pointer;user-select:none}',
    '.qcp-rank-table th.qcp-th-sort:hover{color:var(--primary)}',
    '.qcp-th-rank{width:64px;text-align:center}',
    '.qcp-medal{font-size:15px;line-height:1}',
    '.qcp-rank-no{color:#64748b;font-size:13px}',
    '.qcp-rank-name{font-weight:600;color:var(--color-text-title)}',
    '.qcp-num{text-align:right;font-family:var(--font-num,monospace);font-variant-numeric:tabular-nums}',
    '.qcp-score{font-weight:700;color:var(--color-text-title)}',
    '.qcp-note{margin-top:14px;padding:10px 14px;border:1px solid var(--border);border-radius:6px;' +
      'background:#f8fafc;color:#64748b;font-size:12px;line-height:1.8}',
    /* 导出弹窗 */
    '.qcp-export .form-group{margin-bottom:14px}',
    '@media(max-width:1100px){.qcp-top-name{flex-basis:88px}.qcp-seg-btn{padding:0 10px}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qcp-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ---------------- 路由注册 ---------------- */
  QCC.register('qcc-perf', renderPerf);
  QCC.register('qcc-rank', renderRank);

  /* 排名页不在左侧菜单里（由仪表盘「查看完整排名」进入），补一条面包屑映射，
     否则导航到 qcc-rank 时菜单高亮与面包屑都会落空。只写公开数据，不改壳文件。 */
  if (QCC.CRUMB) QCC.CRUMB['qcc-rank'] = { menuId: 'qcc-perf', label: '科室 / 医生排名' };

  if (typeof console !== 'undefined') console.log('[qc-center-perf] loaded');
})();
