/* ============================================================================
 * qc-center-perf.js — 数据质控中心 · 事中质控绩效与报告
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案》第五章：
 *   P11 质控绩效仪表盘（qcc-perf）  指标卡 + 自动报告 + 实时监控 + 数据质量指标 + 激励 + 导出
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
 *   · 页面不画图表：所有结论以文字与表格给出（功能点未要求图表）；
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

    /* 不写「每 N 分钟自动更新」：原型没有后台轮询，只在进入页面 / 切换区间时重算。
       写一个不存在的刷新周期，会让人以为页面上的数字是滚动的。 */
    var note = compact
      ? '<span class="qcp-range-note">统计区间 ' + E(r.label) + ' · 共 ' + r.days + ' 天</span>'
      : '<span class="qcp-range-note">统计区间 ' + E(r.label) + ' · 共 ' + r.days + ' 天' +
        '<span class="qcp-refresh">进入页面时重算 · 本次 ' + QCC.nowStr() + '</span></span>';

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

    /* 排名只在两张数据质量表里给（表内按数据质量分降序、前三带奖牌），
       不再另做一套「综合得分 Top5」预览——那套排的是处理效率，与功能点要的
       数据质量排名不是同一件事，同页出现两个「第一名」会互相矛盾。 */
    var body = rangeBar(r, false) +
      reportPanel(r) +
      '<div class="qcc-kpis">' + kpis + '</div>' +
      monitorPanel() +
      qualityPanel(r, 'dept') +
      qualityPanel(r, 'doctor') +
      incentivePanel(r, 'dept');

    return QCC.page({
      id: 'qcc-perf',
      title: '质控绩效仪表盘',
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="perfExport">导出报告</button>',
      body: body
    });
  }

  /* ============================================================================
   * 数据质量指标 / 实时监控 / 激励机制（功能点 20–24）
   *
   * 与仪表盘的四个「处理效率」指标不同，这里统计的是「数据本身的质量」：
   *   · 字段完整率  = 该维度下事件关联的患者记录中，关键字段非空的占比
   *   · 修正密度    = 每 100 个瘤例被修正了多少次（越低越好）
   *   · 一次通过率  = 首次提交修正即被验证通过的比例（被驳回过的扣分）
   *   · 超时率      = 已升级事件占该维度事件的比例
   * 四个指标加权成「数据质量分」。注意它与偏差事件的处理效率（按时率 / 验证通过率）
   * 不是同一个口径：数据质量分衡量「这个科室 / 医生名下的数据本身干不干净」，
   * 处理效率衡量「问题发现后改得快不快」。页面不再另给一套效率排名，
   * 避免同一页出现两个互相矛盾的「第一名」。
   * ========================================================================== */

  /* 关键字段：缺失会直接影响总览与上报的那些（与偏差事件口径同源）。
     `__modes` 是画像把「六类治疗方式全未记录」合并成的一条缺失项，key 由
     spQcMissingFields 生成，不是普通字段名；不列进来时，实际最常缺的
     治疗方式会被完整率漏掉，各科室都显示 100%。 */
  var QUALITY_FIELDS = [
    { key: 'sex', label: '性别' },
    { key: 'age', label: '确诊时年龄' },
    { key: 'region', label: '户籍地' },
    { key: 'stage', label: '分期期别' },
    { key: 'grade', label: '分级' },
    { key: 'diagdate', label: '确诊日期' },
    { key: 'vital', label: '生存状态' },
    { key: 'lastfu', label: '末次随访日期' },
    { key: '__modes', label: '治疗方式（六类）' }
  ];

  /* 从画像队列里取某个瘤例的字段快照；画像未加载时返回 null，指标按「无数据」处理 */
  function profileOf(recordId) {
    if (!recordId || !window.SP_QC_API || typeof window.SP_QC_API.issueOf !== 'function') return null;
    try { return window.SP_QC_API.issueOf(recordId); } catch (e) { return null; }
  }

  /* 某个维度（科室 / 医生）下的数据质量明细 */
  function qualityRows(dim, r) {
    var list = eventsIn(r);
    var map = {};
    list.forEach(function (e) {
      var name = dim === 'dept' ? (e.dept || '未标注科室') : (e.doctor || '未标注医生');
      if (!map[name]) map[name] = { name: name, events: [], records: {} };
      map[name].events.push(e);
      var rid = (e.recordRef || {}).recordId;
      if (rid) map[name].records[rid] = 1;
    });

    var rows = Object.keys(map).map(function (k) {
      var m = map[k];
      var c = calc(m.events);

      /* 字段完整率：逐瘤例逐字段判断；画像未加载时记 null，不编造 */
      var recIds = Object.keys(m.records);
      var fieldHit = 0, fieldTotal = 0;
      var missingByField = {};
      recIds.forEach(function (rid) {
        var issue = profileOf(rid);
        if (!issue) return;
        var missing = {};
        (issue.missing || []).forEach(function (x) { missing[x.key] = 1; });
        QUALITY_FIELDS.forEach(function (f) {
          fieldTotal++;
          if (missing[f.key]) missingByField[f.label] = (missingByField[f.label] || 0) + 1;
          else fieldHit++;
        });
      });
      var completeRate = fieldTotal ? fieldHit / fieldTotal * 100 : null;

      /* 修正密度：每 100 个瘤例的修正次数 */
      var corrCount = QCC.db.corrections.filter(function (x) {
        return m.events.some(function (e) { return e.id === x.eventId; });
      }).length;
      var fixDensity = recIds.length ? corrCount / recIds.length * 100 : null;

      /* 一次通过率：首次修正即为「通过」的比例 */
      var firstPass = 0, firstTotal = 0;
      m.events.forEach(function (e) {
        var cs = QCC.db.corrections.filter(function (x) { return x.eventId === e.id; });
        if (!cs.length) return;
        cs.sort(function (a, b) { return String(a.at) < String(b.at) ? -1 : 1; });
        firstTotal++;
        if (cs[0].result === '通过') firstPass++;
      });
      var firstPassRate = firstTotal ? firstPass / firstTotal * 100 : null;

      /* 超时率 */
      var overdue = m.events.filter(function (e) { return e.status === '已升级'; }).length;
      var overdueRate = m.events.length ? overdue / m.events.length * 100 : null;

      return {
        name: k,
        staffId: dim === 'doctor' ? staffIdByName(k) : '',
        records: recIds.length,
        events: m.events.length,
        total: m.events.length,           /* 与旧排名页字段名兼容，供导出复用 */
        completeRate: completeRate,
        fixDensity: fixDensity,
        firstPassRate: firstPassRate,
        overdueRate: overdueRate,
        missingByField: missingByField,
        corrCount: corrCount,
        overdueCount: overdue,
        score: 0
      };
    });

    /* 数据质量分（0–100）：完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%
       密度与超时是「越低越好」，按 100 - min(100, 值) 折算。
       某一项无数据时不计入权重，剩余项按比例放大，避免新科室因无数据被压到底。 */
    rows.forEach(function (x) {
      /* 没有关联瘤例的对象（例如只挂在无记录的事件上）不出分：
         用 0 分会把「没数据」误读成「质量差」 */
      if (!x.records) { x.score = null; x.fieldCount = 0; return; }
      var parts = [
        { w: 0.40, v: x.completeRate },
        { w: 0.30, v: x.firstPassRate },
        { w: 0.15, v: x.fixDensity == null ? null : Math.max(0, 100 - x.fixDensity) },
        { w: 0.15, v: x.overdueRate == null ? null : Math.max(0, 100 - x.overdueRate) }
      ].filter(function (p) { return p.v != null; });
      var wsum = parts.reduce(function (a, p) { return a + p.w; }, 0);
      x.score = wsum ? Math.round(parts.reduce(function (a, p) { return a + p.v * p.w; }, 0) / wsum * 10) / 10 : null;
      x.fieldCount = Object.keys(x.missingByField).length;
    });

    /* 排名范围：未标注科室 / 医生、以及没有关联瘤例（算不出分）的对象不参与排名——
       现在的数据里，一批事件是画像字段缺失同步进来的，责任科室可能是「登记处」而不是患者科室，
       也会出现「未标注医生」；把这些混进名次，第一名会落在只有 1 个瘤例的对象上，读起来就是假的。 */
    rows.forEach(function (x) {
      x.excluded = !x.records || !x.name || /^未标注/.test(x.name);
      x.small = !x.excluded && x.records < 2;
    });

    /* 合格样本够不够：瘤例 ≥ 2 的对象达到 3 个，就只在这些对象之间排名，
       其余只列指标、不给名次（否则第一名会落在只有 1 个瘤例的对象上）；
       不够 3 个时退回全体排名，但逐个标「样本小」，让人知道分数不稳。 */
    var eligible = rows.filter(function (x) {
      return !x.excluded && x.score != null && x.records >= 2;
    }).length;
    var strict = eligible >= 3;
    rows.forEach(function (x) {
      x.ranked = !x.excluded && x.score != null && (!strict || x.records >= 2);
    });

    rows.sort(function (a, b) {
      if (a.excluded !== b.excluded) return a.excluded ? 1 : -1;
      if (a.ranked !== b.ranked) return a.ranked ? -1 : 1;
      if (a.score == null && b.score == null) return b.records - a.records;
      if (a.score == null) return 1;
      if (b.score == null) return -1;
      if (b.score !== a.score) return b.score - a.score;
      /* 同分不再按插入顺序排：瘤例多、事件多的放前面，名次并列 */
      if (b.records !== a.records) return b.records - a.records;
      return b.events - a.events;
    });

    /* 并列名次：分数相同就同名次，下一个名次跳号（1、1、1、4） */
    var rank = 0, lastScore = null;
    rows.forEach(function (x) {
      if (!x.ranked) { x.rank = null; return; }
      if (lastScore === null || x.score !== lastScore) { rank++; lastScore = x.score; }
      x.rank = rank;
    });
    rows.forEach(function (x) { x.strict = strict; });
    return rows;
  }

  /* 某个维度下的「字段缺失热力」：哪些关键字段最常缺 */
  function missingTop(rows, limit) {
    var agg = {};
    rows.forEach(function (x) {
      Object.keys(x.missingByField).forEach(function (f) {
        agg[f] = (agg[f] || 0) + x.missingByField[f];
      });
    });
    var arr = Object.keys(agg).map(function (f) { return { label: f, count: agg[f] }; });
    arr.sort(function (a, b) { return b.count - a.count; });
    return arr.slice(0, limit || 5);
  }

  /* ---------------- 数据质量指标（科室 / 医生） ---------------- */
  function qualityPanel(r, dim) {
    var all = qualityRows(dim, r);
    var rows = all.filter(function (x) { return !x.excluded && x.score != null; });
    var outOfRank = all.length - rows.length;
    var dimLabel = dim === 'dept' ? '科室' : '医生';
    if (!rows.length) {
      return QCC.panel(dimLabel + '数据质量指标', QCC.empty('当前区间内没有可统计的' + dimLabel));
    }

    var head = '<tr>' +
      '<th class="qcp-th-rank">#</th><th>' + dimLabel + '</th>' +
      '<th class="qcp-num">瘤例</th>' +
      '<th class="qcp-num" title="分母为区间内事件关联的瘤例；未产生偏差事件的瘤例不归属到具体科室 / 医生">字段完整率</th>' +
      '<th class="qcp-num" title="每 100 个瘤例的修正次数，越低越好">修正密度</th>' +
      '<th class="qcp-num">一次通过率</th><th class="qcp-num">超时率</th>' +
      '<th class="qcp-num">数据质量分</th></tr>';
    var body = rows.map(function (x) {
      var tone = x.score == null ? '' : (x.score >= 85 ? ' qcp-q-good' : x.score >= 70 ? ' qcp-q-mid' : ' qcp-q-bad');
      return '<tr>' +
        '<td class="qcp-th-rank">' + medalOf(x.rank) + '</td>' +
        '<td class="qcp-rank-name">' + E(x.name) + '</td>' +
        '<td class="qcp-num">' + x.records + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.completeRate) + '</td>' +
        '<td class="qcp-num">' + (x.fixDensity == null ? '—' : x.fixDensity.toFixed(1)) + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.firstPassRate) + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.overdueRate) + '</td>' +
        '<td class="qcp-num qcp-score' + tone + '">' + (x.score == null ? '—' : fmtScore(x.score)) + '</td>' +
        '</tr>';
    }).join('');

    var miss = missingTop(rows, 5);
    var missHtml = miss.length
      ? '<div class="qcp-miss">' +
          '<span class="qcp-miss-title">最常缺失的关键字段</span>' +
          miss.map(function (m) {
            return '<span class="qcp-miss-item">' + E(m.label) + ' <b>' + m.count + '</b> 次</span>';
          }).join('') +
        '</div>'
      : '';

    /* 完整排名入口只放在科室表下方一次：两表都挂会让同一个链接重复出现 */
    var moreLink = dim === 'dept'
      ? '<div class="qcp-top-foot"><a href="javascript:void(0)" class="qcc-op-link" data-qcc="perfGoRank">查看完整排名（可排序、可下钻）→</a></div>'
      : '';

    return QCC.panel(dimLabel + '数据质量指标',
      '<div class="table-wrap"><table class="data-table qcp-quality-table"><thead>' + head +
        '</thead><tbody>' + body + '</tbody></table></div>' + missHtml + moreLink,
      '<span class="qcc-muted qcp-panel-note">数据质量分 = 完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%' +
        '；同分并列同名次；' +
        (rows.length && rows[0].strict
          ? '只对瘤例 ≥ 2 的 ' + rows.filter(function (x) { return x.ranked; }).length + ' 个' + dimLabel + '排名，其余只列指标。'
          : '瘤例少于 2 个的标「样本小」，分数波动大。') +
        (outOfRank ? outOfRank + ' 个' + dimLabel + '（未标注或无瘤例）不参与统计。' : '') +
        '</span>');
  }

  /* ---------------- 实时监控（功能点 23） ----------------
     「实时」在原型里指「进入页面即按当前时刻重算」，不做后台轮询。
     监控对象是四类需要立刻处置的信号，按紧急程度排序。

     超时口径必须与偏差事件页的「已超时」一致：那边把「已升级」定义为超时
     （QCC.sweepOverdue 在渲染时把处理中 / 待分配且过了时限的推进到已升级）。
     早先这里自己按「状态仍是处理中 / 待分配 + 已过期」算，两处永远对不上——
     磁贴显示 0，点进去却有 4 条。 */
  function monitorStats() {
    var now = new Date();
    var evs = QCC.db.events || [];
    var overdue = evs.filter(function (e) { return e.status === '已升级'; });
    var unassigned = evs.filter(function (e) { return !e.ownerId && e.status === '待分配'; });
    var awaitingVerify = evs.filter(function (e) { return e.status === '已修正'; });
    var awaitingClose = evs.filter(function (e) { return e.status === '已验证'; });
    var soon = evs.filter(function (e) {
      var due = QCC.parseTime(e.dueAt);
      if (!due) return false;
      var left = due - now;
      return left > 0 && left <= 2 * 3600000 && (e.status === '处理中' || e.status === '待分配');
    });

    var tiles = [
      { key: 'overdue', label: '已超时未处理', n: overdue.length, cls: 'is-bad', hint: '已过处理时限，状态为「已升级」' },
      { key: 'soon', label: '2 小时内到期', n: soon.length, cls: 'is-warn', hint: '即将超时，优先处理' },
      { key: 'unassigned', label: '待指派责任人', n: unassigned.length, cls: 'is-warn', hint: '尚无责任人' },
      { key: 'verify', label: '待验证', n: awaitingVerify.length, cls: '', hint: '责任人已提交修正' },
      { key: 'close', label: '待关闭', n: awaitingClose.length, cls: '', hint: '验证已通过，待归档' }
    ];

    /* 最需要先看的三条：超时的、快到期的、没人认领的 */
    var urgent = overdue.concat(soon).concat(unassigned)
      .filter(function (e, i, arr) { return arr.indexOf(e) === i; })
      .slice(0, 3);

    return { tiles: tiles, urgent: urgent };
  }

  /* 磁贴：仪表盘上可点（下钻偏差事件）；报告弹窗不用磁贴，另走 docMonitor 的表格 */
  function monitorTilesHtml(tiles) {
    return '<div class="qcp-mon">' + tiles.map(function (t) {
      var inner = '<span class="qcp-mon-n">' + t.n + '</span>' +
        '<span class="qcp-mon-l">' + E(t.label) + '</span>' +
        '<span class="qcp-mon-h">' + E(t.hint) + '</span>';
      return '<button type="button" class="qcp-mon-tile ' + t.cls + '" data-qcc="perfMon" data-arg="' + t.key + '" title="' + E(t.hint) + '">' + inner + '</button>';
    }).join('') + '</div>';
  }

  function monitorUrgentHtml(urgent) {
    if (!urgent.length) return '<div class="qcc-hint">当前没有需要立即处置的事件。</div>';
    return '<div class="qcp-mon-list">' + urgent.map(function (e) {
      var cd = QCC.countdown(e.dueAt);
      var inner = '<span class="qcc-mono qcp-mon-id">' + E(e.id) + '</span>' +
        '<span class="qcp-mon-sum">' + E(e.summary) + '</span>' +
        '<span class="qcp-mon-dept">' + E(e.dept || '—') + '</span>' +
        '<span class="' + cd.cls + '">' + E(cd.text) + '</span>';
      return '<div class="qcp-mon-row" data-qcc="evOpen" data-arg="' + E(e.id) + '">' + inner + '</div>';
    }).join('') + '</div>';
  }

  function monitorBody() {
    var v = monitorStats();
    return monitorTilesHtml(v.tiles) +
      '<div class="qcp-mon-sub">最需优先处理</div>' + monitorUrgentHtml(v.urgent);
  }

  function monitorPanel() {
    return QCC.panel('实时监控', monitorBody(),
      '<span class="qcc-muted qcp-panel-note">进入页面即按当前时刻重算</span>');
  }

  /* ---------------- 激励机制（功能点 24） ----------------
     不给真实奖惩（那是管理部门的决定），只把「按什么口径激励」写清楚，
     并把本期的可奖励对象点出来：数据质量分前 3、一次通过率 100% 且事件数达标的。 */
  function incentiveBody(r, dim) {
    var rows = qualityRows(dim, r).filter(function (x) { return x.score != null; });
    if (!rows.length) return QCC.empty('当前区间内没有可评定的对象');
    var top = rows.slice(0, 3);
    var perfect = rows.filter(function (x) {
      return x.firstPassRate === 100 && x.events >= 2;
    });
    var worst = rows.filter(function (x) { return x.score < 70; }).slice(0, 3);

    var dimLabel = dim === 'dept' ? '科室' : '医生';
    var chip = function (x, tone) {
      return '<span class="qcp-inc-chip ' + tone + '">' + E(x.name) +
        '<b>' + fmtScore(x.score) + '</b></span>';
    };

    return '<div class="qcp-inc-rule">' +
        '评定口径：只按「数据质量分」（完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%）。' +
        '每期取前三名进入表彰候选；数据质量分低于 70 的进入改进名单，需在下期说明整改措施。' +
        '本页只给出候选名单，具体奖惩由管理部门按制度执行。' +
      '</div>' +
      '<div class="qcp-inc-grid">' +
        '<div class="qcp-inc-card is-good">' +
          '<div class="qcp-inc-title">本期表彰候选（' + dimLabel + '前 3）</div>' +
          '<div class="qcp-inc-chips">' +
            (top.length ? top.map(function (x) { return chip(x, 'is-good'); }).join('') : '<span class="qcc-muted">—</span>') +
          '</div></div>' +
        '<div class="qcp-inc-card is-gold">' +
          '<div class="qcp-inc-title">一次通过率 100%（事件数 ≥ 2）</div>' +
          '<div class="qcp-inc-chips">' +
            (perfect.length ? perfect.map(function (x) { return chip(x, 'is-gold'); }).join('') : '<span class="qcc-muted">本期无</span>') +
          '</div></div>' +
        '<div class="qcp-inc-card is-bad">' +
          '<div class="qcp-inc-title">改进名单（数据质量分 &lt; 70）</div>' +
          '<div class="qcp-inc-chips">' +
            (worst.length ? worst.map(function (x) { return chip(x, 'is-bad'); }).join('') : '<span class="qcc-muted">本期无</span>') +
          '</div></div>' +
      '</div>';
  }

  function incentivePanel(r, dim) {
    return QCC.panel('激励机制', incentiveBody(r, dim));
  }

  /* 某项数据质量明细里最拖后腿的一项（用于报告里解释「为什么最低」） */
  function weakestOf(x) {
    var parts = [
      { label: '字段完整率', v: x.completeRate, w: 0.40 },
      { label: '一次通过率', v: x.firstPassRate, w: 0.30 },
      { label: '修正密度', v: x.fixDensity == null ? null : Math.max(0, 100 - x.fixDensity), w: 0.15 },
      { label: '超时率', v: x.overdueRate == null ? null : Math.max(0, 100 - x.overdueRate), w: 0.15 }
    ].filter(function (p) { return p.v != null; });
    if (!parts.length) return '';
    parts.sort(function (a, b) { return a.v - b.v; });
    var p = parts[0];
    if (p.label === '字段完整率') return '字段完整率 ' + fmtPct(x.completeRate);
    if (p.label === '一次通过率') return '一次通过率 ' + fmtPct(x.firstPassRate);
    if (p.label === '修正密度') return '修正密度 ' + x.fixDensity.toFixed(1) + ' 次/百例';
    return '超时率 ' + fmtPct(x.overdueRate);
  }

  /* ---------------- 报告正文（功能点 19） ----------------
     把仪表盘的指标、排名、数据质量、监控汇总成一段可以直接读的结论。
     报告是「自动生成」的：所有句子都由当期数据算出来，不含模板占位。 */
  function reportLines(r) {
    var cur = calc(eventsIn(r));
    var prev = calc(eventsBetween(r.prevFrom, r.prevTo));
    var deptRows = qualityRows('dept', r).filter(function (x) { return !x.excluded && x.score != null; });
    var doctorRows = qualityRows('doctor', r).filter(function (x) { return !x.excluded && x.score != null; });
    var bestDept = deptRows[0], worstDept = deptRows[deptRows.length - 1];
    var bestDoctor = doctorRows[0];
    var miss = missingTop(deptRows, 3);

    var lines = [];
    lines.push('统计区间 ' + r.label + '（共 ' + r.days + ' 天），累计处理偏差事件 ' + cur.total + ' 条' +
      (prev.total ? '，较上期' + (cur.total >= prev.total ? '增加' : '减少') + ' ' + Math.abs(cur.total - prev.total) + ' 条' : '') + '。');
    if (cur.onTimeRate != null) {
      lines.push('按时处理率 ' + fmtPct(cur.onTimeRate) +
        (prev.onTimeRate != null ? '（上期 ' + fmtPct(prev.onTimeRate) + '）' : '') +
        (cur.pending ? '；其中 ' + cur.pending + ' 条尚在办、未到期也计入分母' : '') + '。');
    }
    if (cur.avgHours != null) {
      lines.push('从建单到首次提交修正平均耗时 ' + fmtHours(cur.avgHours) + '，样本 ' + cur.fixCount + ' 条。');
    }
    if (cur.passRate != null) {
      lines.push('验证通过率 ' + fmtPct(cur.passRate) + '（已出结果 ' + cur.passDen + ' 条修正记录）。');
    }
    if (deptRows.length) {
      /* 只说完整率会误导：得分是四项加权，最低分科室的完整率常常也是 100%，
         真正拉低分数的是超时率或一次通过率。所以最低分要写清短板项。 */
      var worstWhy = worstDept && worstDept !== bestDept ? weakestOf(worstDept) : '';
      lines.push('科室数据质量方面，' + bestDept.name + ' 得分最高（' + fmtScore(bestDept.score) + '，完整率 ' +
        fmtPct(bestDept.completeRate) + '）' +
        (worstDept && worstDept !== bestDept ? '；' + worstDept.name + ' 最低（' + fmtScore(worstDept.score) +
          (worstWhy ? '，短板是' + worstWhy : '') + '）' : '') + '。');
    }
    if (bestDoctor) {
      lines.push('医生维度中，' + bestDoctor.name + ' 的数据质量分最高（' + fmtScore(bestDoctor.score) + '）。');
    }
    if (miss.length) {
      lines.push('关键字段缺失集中在：' + miss.map(function (m) { return m.label + '（' + m.count + ' 次）'; }).join('、') +
        '，建议在采集端增加必填校验或录入提示。');
    }
    return lines;
  }

  function reportPanel(r) {
    var lines = reportLines(r);
    return QCC.panel('本期质控绩效分析报告',
      '<div class="qcp-report">' + lines.map(function (t, i) {
        return '<p class="qcp-report-p"><span class="qcp-report-no">' + (i + 1) + '</span>' + E(t) + '</p>';
      }).join('') + '</div>',
      '<span class="qcc-muted qcp-panel-note">按当期数据自动生成 · ' + QCC.nowStr() + '</span>');
  }
  /* ============================================================================
   * 事中质控绩效报告（弹窗 · 文档式）
   *
   * 形态对齐项目内其它报告（死亡信息 ▸ 统计报表 ▸ 生成报告）：一段纸面文档——
   * 居中标题、抬头几行、编号章节、边框表格、结论段落、页脚。
   * 正文一律不可点，弹窗里除「关闭 / 导出表格 / 导出 PDF」没有任何控件：
   * 不做区间切换、不出指标卡、不出磁贴、不出彩色名单卡。
   * 报告周期固定为近 30 天，直接写在抬头里——它是定期出的正式材料，不是筛选器。
   * ========================================================================== */
  var REP = { modal: null };

  function reportNo() { return 'QCP-' + String(QCC.today() || '').replace(/-/g, ''); }

  /* 固定口径：截至今天往前 30 天（含今天）。改这里就改全篇的统计周期。 */
  function reportRange() {
    var today = startOfDay(new Date());
    CUSTOM = { from: QCC.fmtDate(addDays(today, -29)), to: QCC.fmtDate(today) };
    var r = rangeOf('custom');
    r.label = '近 30 天（' + r.label + '）';
    return r;
  }

  /* 文档表格：与死亡统计报告同一套边框，全部内联样式，屏幕 / 打印 / 导出同一份 */
  var DOC_LINE = 'border:1px solid #d9dde3;padding:6px 8px;font-size:12.5px;vertical-align:top';
  var DOC_TH = 'border:1px solid #d9dde3;padding:6px 8px;background:#f2f4f7;font-size:12.5px;' +
    'font-weight:600;text-align:left;color:#334155';
  var DOC_TH_NUM = 'border:1px solid #d9dde3;padding:6px 8px;background:#f2f4f7;font-size:12.5px;' +
    'font-weight:600;text-align:right;color:#334155';
  var DOC_TD_NUM = 'border:1px solid #d9dde3;padding:6px 8px;font-size:12.5px;text-align:right;' +
    'font-variant-numeric:tabular-nums';
  var DOC_H2 = 'font-size:15px;font-weight:700;color:#1f2937;margin:20px 0 9px';

  /* head / rows 里放已经转义好的 HTML；numCols 列出右对齐的列下标（数字列），
     widths 给出各列宽度，不传就由内容自己撑 */
  function docTable(head, rows, total, emptyText, numCols, widths) {
    var nums = numCols || [];
    var isNum = function (i) { return nums.indexOf(i) > -1; };
    var hr = '<tr>' + head.map(function (h, i) {
      return '<th style="' + (isNum(i) ? DOC_TH_NUM : DOC_TH) + '">' + h + '</th>';
    }).join('') + '</tr>';
    var body = rows.map(function (r) {
      return '<tr>' + r.map(function (v, i) {
        return '<td style="' + (isNum(i) ? DOC_TD_NUM : DOC_LINE) + '">' + v + '</td>';
      }).join('') + '</tr>';
    }).join('');
    if (!rows.length && emptyText) {
      body = '<tr><td colspan="' + head.length + '" style="' + DOC_LINE + ';text-align:center;color:#98a3b8">' +
        E(emptyText) + '</td></tr>';
    }
    var tr = '';
    if (total) {
      tr = '<tr style="font-weight:700;background:#f8fafc">' + total.map(function (v, i) {
        return '<td style="' + (isNum(i) ? DOC_TD_NUM : DOC_LINE) + '">' + v + '</td>';
      }).join('') + '</tr>';
    }
    return '<table style="width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed">' +
      (widths ? '<colgroup>' + widths.map(function (w) {
        return '<col style="width:' + w + '">';
      }).join('') + '</colgroup>' : '') +
      '<thead>' + hr + '</thead><tbody>' + body + tr + '</tbody></table>';
  }

  function docNote(text) {
    return '<div style="font-size:11.5px;color:#8a94a6;line-height:1.8;margin-top:6px">' + E(text) + '</div>';
  }

  function docPara(text) {
    return '<p style="margin:0 0 7px;font-size:13px;line-height:1.95;color:#1f2937;text-indent:2em">' +
      E(text) + '</p>';
  }

  /* —— 一、总体情况 —— */
  function docOverview(r) {
    var cur = calc(eventsIn(r));
    var prev = calc(eventsBetween(r.prevFrom, r.prevTo));
    var rows = [
      ['偏差事件总数', '<b>' + cur.total + ' 条</b>', prev.total ? prev.total + ' 条' : '—',
        '统计区间内新建的偏差事件，一条问题一条事件'],
      ['按时处理率', '<b>' + fmtPct(cur.onTimeRate) + '</b>', fmtPct(prev.onTimeRate),
        '分母为区间内全部事件' + (cur.pending ? '（含在办未到期 ' + cur.pending + ' 条）' : '') + '，超过处理时限即计超时'],
      ['平均处理时长', '<b>' + fmtHours(cur.avgHours) + '</b>', fmtHours(prev.avgHours),
        '建单到首次提交修正的平均时长，样本 ' + cur.fixCount + ' 条'],
      ['验证通过率', '<b>' + fmtPct(cur.passRate) + '</b>', fmtPct(prev.passRate),
        '分母为已出验证结果的 ' + cur.passDen + ' 条修正记录']
    ];
    return '<h2 style="' + DOC_H2 + '">一、总体情况</h2>' +
      docTable(['指标', '本期', '上期', '口径说明'], rows, null, '区间内没有偏差事件', [1, 2], ['22%','12%','12%','54%']) +
      docNote('上期指与本期间等长的前一段区间（' + r.prevLabel + '）。按时处理率与平均处理时长均按事件建单起算，不含验证与关闭环节。');
  }

  /* —— 二 / 三、科室 / 医生数据质量指标与排名 —— */
  function docQuality(r, dim) {
    var dimLabel = dim === 'dept' ? '科室' : '医生';
    var all = qualityRows(dim, r);
    var rows = all.filter(function (x) { return !x.excluded && x.score != null; });
    var outOfRank = all.length - rows.length;
    var body = rows.map(function (x) {
      return ['<b>' + (x.rank == null ? '—' : x.rank) + '</b>' + (x.small ? '<span style="font-size:10.5px;color:#8a94a6"> 样本小</span>' : ''),
        E(x.name), x.records, fmtPct(x.completeRate),
        fmtPct(x.firstPassRate),
        x.fixDensity == null ? '—' : x.fixDensity.toFixed(1),
        fmtPct(x.overdueRate),
        '<b>' + (x.score == null ? '—' : fmtScore(x.score)) + '</b>'];
    });
    var miss = missingTop(rows, 5);
    var no = dim === 'dept' ? '二' : '三';
    return '<h2 style="' + DOC_H2 + '">' + no + '、' + dimLabel + '数据质量指标与排名</h2>' +
      docTable(['排名', dimLabel, '瘤例', '字段完整率', '一次通过率', '修正密度', '超时率', '数据质量分'],
        body, null, '区间内没有可统计的' + dimLabel, [0, 2, 3, 4, 5, 6, 7], ['11%','17%','7%','13%','13%','12%','11%','16%']) +
      docNote('按数据质量分降序排列，同分并列同名次（如 1、1、4）。修正密度单位为「次/百例」，越低越好。' +
        (rows.length && rows[0].strict
          ? '本期只对瘤例 ≥ 2 的 ' + rows.filter(function (x) { return x.ranked; }).length +
            ' 个' + dimLabel + '排名，瘤例不足 2 个的标注「样本小」、不给名次。'
          : '瘤例少于 2 个的标注「样本小」，分数波动大，只作参考。') +
        (outOfRank ? '未参与统计的 ' + outOfRank + ' 个' + dimLabel + '（未标注或没有关联瘤例）不列名次。' : '') +
        (miss.length ? '本期最常缺失的关键字段：' + miss.map(function (m) {
          return m.label + '（' + m.count + ' 次）';
        }).join('、') + '。' : ''));
  }

  /* —— 四、实时监控 —— */
  function docMonitor() {
    var v = monitorStats();
    var rows = v.tiles.map(function (t) { return [E(t.label), String(t.n), E(t.hint)]; });
    var urgent = v.urgent.map(function (e) {
      return ['<span style="font-family:monospace">' + E(e.id) + '</span>', E(e.dept || '—'),
        E(QCC.countdown(e.dueAt).text), E(e.summary)];
    });
    return '<h2 style="' + DOC_H2 + '">四、实时监控数据质量</h2>' +
      docTable(['监控项', '数量', '说明'], rows, null, '暂无监控对象', [1], ['28%','10%','62%']) +
      docNote('实时监控取打开报告这一刻的快照，不是区间累计值。超时口径与偏差事件列表一致：过了处理时限的状态即「已升级」。') +
      '<div style="font-size:12.5px;font-weight:600;color:#334155;margin:12px 0 6px">最需优先处理的事件</div>' +
      docTable(['事件编号', '责任科室', '剩余时限', '偏差原因'], urgent, null, '当前没有需要立即处置的事件', [], ['20%','16%','18%','46%']);
  }

  /* —— 五、基于绩效的激励机制 —— */
  function docIncentive(r) {
    var rows = qualityRows('dept', r).filter(function (x) { return !x.excluded && x.score != null; });
    var body = rows.map(function (x) {
      var top = x.rank != null && x.rank <= 3 && !x.small;
      var verdict = top ? '表彰候选' : (x.score < 70 ? '改进名单' : '—');
      return [E(x.name), fmtScore(x.score), '<b>' + verdict + '</b>',
        top ? '第 ' + x.rank + ' 名' : (x.rank == null ? '—（样本小）' : '—')];
    });
    return '<h2 style="' + DOC_H2 + '">五、基于绩效的激励机制</h2>' +
      docPara('评定只按「数据质量分」：字段完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%。' +
        '每期取科室前三名进入表彰候选；数据质量分低于 70 的进入改进名单，需在下期说明整改措施。' +
        '本报告只给出候选名单与改进名单，具体奖惩由管理部门按制度执行。') +
      docTable(['科室', '数据质量分', '评定结果', '本期名次'], body, null, '区间内没有可评定的科室', [1], ['28%','20%','24%','28%']);
  }

  /* 报告到「五、基于绩效的激励机制」为止：AI 反馈优化在教学版里不写进绩效报告
     （规则学习在「质控规则配置」页单独看），结论与建议由人按表格自行判断，不再自动生成一段话。 */

  function reportDocHtml(r) {
    var head = [
      '报告编号：' + reportNo() + '　｜　统计周期：' + r.label,
      '统计范围：全省 · 全部科室 · 全部处理人　｜　共 ' + r.days + ' 天',
      '生成时间：' + QCC.nowStr() + '　｜　生成方式：系统自动生成'
    ];
    return '<div class="qcp-doc">' +
      '<h1 style="text-align:center;font-size:20px;font-weight:700;letter-spacing:1px;color:#111827;margin:2px 0 10px">' +
        '事中质控绩效分析报告</h1>' +
      '<div style="text-align:center;font-size:12px;color:#667085;line-height:1.9;margin-bottom:6px">' +
        head.map(function (l) { return E(l); }).join('<br>') + '</div>' +
      '<div style="border-top:1px solid #334155;margin:12px 0 4px"></div>' +
      docOverview(r) +
      docQuality(r, 'dept') +
      docQuality(r, 'doctor') +
      docMonitor() +
      docIncentive(r) +
      '</div>';
  }

  QCC.actions.perfReport = function () {
    QCC.reload();
    var r = reportRange();
    REP.modal = QCC.modal({
      title: '事中质控绩效报告',
      wide: true,
      body: reportDocHtml(r),
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' +
        '<button type="button" class="btn btn-outline" data-qcc="perfRepCsv">导出表格（CSV）</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="perfRepPdf">导出 PDF</button>',
      onClose: function () { REP.modal = null; }
    });
  };

  QCC.actions.perfRepCsv = function () {
    downloadCsv('事中质控绩效报告_' + QCC.today() + '.csv', exportRows(reportRange()));
    toast('已导出表格（CSV · UTF-8 BOM），可直接用 Excel 打开');
  };

  QCC.actions.perfRepPdf = function () {
    toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, 120);
  };

  /* ---------------- 排名计算 ---------------- */
  function staffIdByName(name) {
    var hit = QCC.STAFF.filter(function (s) { return s.name === name; })[0];
    return hit ? hit.id : '';
  }

  /* ---------------- P12 排名页 ---------------- */
  function medalOf(rank) {
    if (rank === 1) return '<span class="qcp-medal" title="第 1 名">🥇</span>';
    if (rank === 2) return '<span class="qcp-medal" title="第 2 名">🥈</span>';
    if (rank === 3) return '<span class="qcp-medal" title="第 3 名">🥉</span>';
    if (rank == null) return '<span class="qcp-rank-no">—</span>';
    return '<span class="qcp-rank-no">' + rank + '</span>';
  }

  function rankTh(label, key, extraCls, title) {
    var mark = RANK_SORT.key === key ? (RANK_SORT.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="qcp-th-sort' + (extraCls ? ' ' + extraCls : '') + '" data-qcc="perfSort" ' +
      'data-arg="' + E(key) + '"' + (title ? ' title="' + E(title) + '"' : '') + '>' + E(label) + mark + '</th>';
  }

  /* 可排序列的取值：无数据的对象排到末尾，不把「没数据」当成 0 分 */
  function sortVal(x, key) {
    if (key === 'name') return x.name;
    var v;
    if (key === 'records') v = x.records;
    else if (key === 'complete') v = x.completeRate;
    else if (key === 'density') v = x.fixDensity;
    else if (key === 'firstPass') v = x.firstPassRate;
    else if (key === 'overdue') v = x.overdueRate;
    else v = x.score;
    return v == null ? -Infinity : v;
  }

  function renderRank() {
    QCC.reload();

    var r = rangeOf(RANGE);
    /* 排名口径即数据质量分：与仪表盘两张表同一份计算，不另算「综合得分」。
       未标注 / 没有关联瘤例的对象不排名，和仪表盘、报告保持同一范围。 */
    var rows = qualityRows(RANK_DIM, r).filter(function (x) { return !x.excluded && x.score != null; });

    var dir = RANK_SORT.dir === 'asc' ? 1 : -1;
    var sorted = rows.slice().sort(function (a, b) {
      var va = sortVal(a, RANK_SORT.key), vb = sortVal(b, RANK_SORT.key);
      if (va === vb) return a.rank - b.rank;      /* 同值时保持数据质量名次 */
      return va > vb ? dir : -dir;
    });

    var dimLabel = RANK_DIM === 'dept' ? '科室' : '医生';
    var head = '<tr>' +
      '<th class="qcp-th-rank">排名</th>' +
      rankTh(dimLabel, 'name') +
      rankTh('瘤例', 'records', 'qcp-num') +
      rankTh('字段完整率', 'complete', 'qcp-num') +
      rankTh('修正密度', 'density', 'qcp-num', '每 100 个瘤例的修正次数，越低越好') +
      rankTh('一次通过率', 'firstPass', 'qcp-num') +
      rankTh('超时率', 'overdue', 'qcp-num') +
      rankTh('数据质量分', 'score', 'qcp-num', '完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%') +
      '<th class="qcp-op-col">操作</th></tr>';

    var bodyRows = sorted.map(function (x) {
      var arg = RANK_DIM === 'dept'
        ? 'dept|' + x.name
        : 'doctor|' + (x.staffId || '') + '|' + x.name;
      var tone = x.score == null ? '' : (x.score >= 85 ? ' qcp-q-good' : x.score >= 70 ? ' qcp-q-mid' : ' qcp-q-bad');
      return '<tr>' +
        '<td class="qcp-th-rank">' + medalOf(x.rank) + '</td>' +
        '<td class="qcp-rank-name">' + E(x.name) + '</td>' +
        '<td class="qcp-num">' + x.records + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.completeRate) + '</td>' +
        '<td class="qcp-num">' + (x.fixDensity == null ? '—' : x.fixDensity.toFixed(1)) + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.firstPassRate) + '</td>' +
        '<td class="qcp-num">' + fmtPct(x.overdueRate) + '</td>' +
        '<td class="qcp-num qcp-score' + tone + '">' + (x.score == null ? '—' : fmtScore(x.score)) + '</td>' +
        '<td class="qcp-op-col"><button type="button" class="btn btn-ghost btn-sm" data-qcc="perfDrill" data-arg="' + E(arg) + '">查看详情</button></td>' +
        '</tr>';
    }).join('');

    var table = rows.length
      ? '<div class="table-wrap"><table class="data-table qcp-quality-table"><thead>' + head +
        '</thead><tbody>' + bodyRows + '</tbody></table></div>'
      : QCC.empty('当前统计区间内没有可排名的' + dimLabel);

    var tabs = QCC.tabs([
      { key: 'dept', label: '科室维度', count: null },
      { key: 'doctor', label: '医生维度', count: null }
    ], RANK_DIM, 'perfTab');

    var body = tabs + rangeBar(r, true) + table +
      '<div class="qcp-note">' +
        '数据质量分 = 字段完整率 × 40% + 一次通过率 × 30% + 修正密度折算 × 15% + 超时率折算 × 15%。' +
        '修正密度与超时率越低越好，按 100 − 值 折算；某项无数据时不计入权重，剩余项按比例放大。' +
        '完全没有关联瘤例的对象不出分（显示「—」），避免把「没数据」误读成「质量差」。' +
        '点击表头可切换任意指标升 / 降序，排名列始终按数据质量分。' +
        '排名结果可用于绩效参考，具体奖惩机制请线下对接管理部门。' +
      '</div>';

    return QCC.page({
      id: 'qcc-rank',
      title: RANK_DIM === 'dept' ? '科室数据质量排名' : '医生数据质量排名',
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
    /* 下钻前清掉偏差事件页残留的筛选（例如刚从实时监控磁贴带过来的状态条件），
       否则「科室 + 上次的状态」叠加后列表为空，看起来像下钻没生效。 */
    if (QCC.evFilterReset) QCC.evFilterReset();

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
      ['事中质控绩效分析报告'],
      ['报告编号', reportNo()],
      ['统计周期', r.label, '共 ' + r.days + ' 天'],
      ['统计范围', '全省 · 全部科室 · 全部处理人'],
      ['生成时间', QCC.nowStr(), '生成方式', '系统自动生成'],
      [],
      ['一、总体情况'],
      ['指标', '本期', '上期', '口径说明']
    ];
    rows.push(['偏差事件总数', cur.total, prev.total, '区间内新建的偏差事件，一条问题一条事件']);
    rows.push(['按时处理率', fmtPct(cur.onTimeRate), fmtPct(prev.onTimeRate),
      '分母为区间内全部事件' + (cur.pending ? '（含在办未到期 ' + cur.pending + ' 条）' : '')]);
    rows.push(['平均处理时长', fmtHours(cur.avgHours), fmtHours(prev.avgHours),
      '建单到首次提交修正的平均时长，样本 ' + cur.fixCount + ' 条']);
    rows.push(['验证通过率', fmtPct(cur.passRate), fmtPct(prev.passRate),
      '分母为已出验证结果的 ' + cur.passDen + ' 条修正记录']);
    /* 数据质量指标：科室与医生两个维度（含数据质量分排名） */
    ['dept', 'doctor'].forEach(function (dim) {
      var q = qualityRows(dim, r);
      if (!q.length) return;
      rows.push([]);
      rows.push([dim === 'dept' ? '二、科室数据质量指标与排名' : '三、医生数据质量指标与排名']);
      rows.push(['排名', dim === 'dept' ? '科室' : '医生', '瘤例', '字段完整率', '一次通过率', '修正密度', '超时率', '数据质量分']);
      q.forEach(function (x) {
        rows.push([x.rank == null ? '—' : x.rank, x.name, x.records, fmtPct(x.completeRate),
          fmtPct(x.firstPassRate),
          x.fixDensity == null ? '—' : x.fixDensity.toFixed(1),
          fmtPct(x.overdueRate),
          x.score == null ? '—' : fmtScore(x.score)]);
      });
    });
    /* 实时监控：打开报告这一刻的快照，不是区间统计 */
    var mv = monitorStats();
    rows.push([]);
    rows.push(['四、实时监控数据质量（打开报告时点）']);
    rows.push(['监控项', '数量', '说明']);
    mv.tiles.forEach(function (t) { rows.push([t.label, t.n, t.hint]); });
    if (mv.urgent.length) {
      rows.push(['最需优先处理的事件']);
      rows.push(['事件编号', '责任科室', '剩余时限', '偏差原因']);
      mv.urgent.forEach(function (e) {
        rows.push([e.id, e.dept || '—', QCC.countdown(e.dueAt).text, e.summary]);
      });
    }
    /* 激励机制：只给口径与名单，不给奖惩结论 */
    var inc = qualityRows('dept', r).filter(function (x) { return !x.excluded && x.score != null; });
    rows.push([]);
    rows.push(['五、基于绩效的激励机制']);
    rows.push(['科室', '数据质量分', '评定结果', '本期名次']);
    inc.forEach(function (x) {
      var top = x.rank != null && x.rank <= 3 && !x.small;
      rows.push([x.name, fmtScore(x.score),
        top ? '表彰候选' : (x.score < 70 ? '改进名单' : '—'),
        top ? '第 ' + x.rank + ' 名' : (x.rank == null ? '—（样本小）' : '—')]);
    });
    rows.push([], ['口径', '数据质量分 = 完整率 40% + 一次通过率 30% + 修正密度 15% + 超时率 15%'],
      ['原型格式', 'PDF 为浏览器打印；表格为 CSV（UTF-8 BOM），正式版由服务端生成']);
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

    exportModal.close();
    exportModal = null;

    if (fmt === 'xlsx') {
      downloadCsv('质控绩效报告_' + QCC.today() + '.csv', exportRows(rangeOf(key)));
      toast('已导出 CSV（UTF-8 BOM），可直接用 Excel 打开');
      return;
    }

    /* PDF 走浏览器打印：打印的是「页面当前渲染的内容」，所以必须先把页面切到
       弹窗里选的区间，否则用户选「本月」导出的仍是进入页面时的近 14 天。
       切区间会整页重渲染，打印要等渲染完成后再调起。 */
    var switched = key !== RANGE;
    if (switched) {
      RANGE = key;
      if (key === 'custom' && !CUSTOM.from) CUSTOM = defaultCustom();
      QCC.rerender();
    }
    toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, switched ? 220 : 120);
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
  /* 实时监控磁贴：跳到偏差事件列表，按该信号筛出对应事件。
     先清空偏差事件页的旧筛选：LIST_F 是跨页保留的模块私有状态，
     上一次点磁贴留下的状态条件会叠加到这里，出现「磁贴 4 条、点进去 0 条」。 */
  QCC.actions.perfMon = function (key) {
    var map = { overdue: '已升级', unassigned: '待分配', verify: '已修正', close: '已验证' };
    /* evPresetStatus 内部会清空旧筛选，只保留这次要的状态 */
    if (QCC.evPresetStatus) QCC.evPresetStatus(map[key] || '');
    go('qcc-events');
    toast(key === 'soon'
      ? '已跳转偏差事件；2 小时内到期的事件请按处理时限列排序查看'
      : '已跳转偏差事件，并按该信号筛选');
  };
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

  /* 报告导出走 window.print()，打印时隐藏导航与操作区，只留报表主体
     （类名沿用 app.html 的 .topbar / .sidebar / .breadcrumb / .btn）。
     隐藏「操作」列必须只命中 .qcp-op-col：早先按 :last-child 隐藏，
     数据质量表复用了同一个类名，结果把最后一列「数据质量分」整列印没了。 */
  var PRINT_CSS = [
    '@media print{',
    '.topbar,.sidebar,.breadcrumb,.qcc-head-actions,.qcp-seg,.qcp-custom,.qcc-tabs,',
    '.qcp-range-note .qcp-refresh,.qcp-top-foot,.qcp-op-col,',
    /* 报告弹窗打印：只印报告本身，页头、筛选条、弹窗按钮一律不印 */
    '.qcc-head,.qcc-filter,.qcc-tabs,.qcc-modal-head,.qcc-modal-foot{display:none!important}',
    '.qcc-page{display:none!important}',
    '.qcc-mask{position:static!important;display:block!important;background:#fff!important;padding:0!important}',
    '.qcc-modal{width:100%!important;max-width:none!important;max-height:none!important;' +
      'box-shadow:none!important;border-radius:0!important}',
    '.qcc-modal-body{overflow:visible!important;padding:0!important}',
    '.qcp-doc{padding:0!important}',
    '.qcp-doc table,.qcp-doc tr{break-inside:avoid}',
    '.qcp-doc h2{break-after:avoid}',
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
    /* 面板说明文字 */
    '.qcp-panel-note{font-size:12px;font-weight:400}',
    '.qcp-top-foot{padding-top:10px}',
    /* 数据质量表 / 排名表 */
    '.qcp-quality-table{min-width:820px}',
    '.qcp-quality-table th.qcp-th-sort{cursor:pointer;user-select:none}',
    '.qcp-quality-table th.qcp-th-sort:hover{color:var(--primary)}',
    '.qcp-th-rank{width:64px;text-align:center}',
    '.qcp-small{display:block;font-size:10px;font-weight:400;color:#8a94a6;margin-top:1px}',
    '.qcp-medal{font-size:15px;line-height:1}',
    '.qcp-rank-no{color:#64748b;font-size:13px}',
    '.qcp-rank-name{font-weight:600;color:var(--color-text-title)}',
    '.qcp-num{text-align:right;font-family:var(--font-num,monospace);font-variant-numeric:tabular-nums}',
    '.qcp-score{font-weight:700;color:var(--color-text-title)}',
    '.qcp-note{margin-top:14px;padding:10px 14px;border:1px solid var(--border);border-radius:6px;' +
      'background:#f8fafc;color:#64748b;font-size:12px;line-height:1.8}',
    /* 导出弹窗 */
    '.qcp-export .form-group{margin-bottom:14px}',
    '@media(max-width:1100px){.qcp-seg-btn{padding:0 10px}}',
    /* 自动生成的报告正文 */
    '.qcp-report{font-size:13.5px;line-height:1.9;color:#1f2937}',
    '.qcp-report-p{display:flex;gap:8px;margin:0 0 6px}',
    '.qcp-report-no{flex:0 0 auto;width:18px;height:18px;margin-top:5px;border-radius:9px;background:#eef4ff;color:#2f6fd0;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}',
    /* 实时监控磁贴 */
    '.qcp-mon{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}',
    '@media(max-width:1100px){.qcp-mon{grid-template-columns:repeat(3,minmax(0,1fr))}}',
    '@media(max-width:700px){.qcp-mon{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '.qcp-mon-tile{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:#fff;text-align:left;cursor:pointer;transition:border-color .15s,box-shadow .15s}',
    '.qcp-mon-tile:hover{border-color:#2f6fd0;box-shadow:0 2px 8px rgba(15,23,42,.08)}',
    '.qcp-mon-n{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums;color:#1f2937}',
    '.qcp-mon-l{font-size:13px;font-weight:600;color:#334155}',
    '.qcp-mon-h{font-size:11.5px;color:#94a3b8}',
    '.qcp-mon-tile.is-bad .qcp-mon-n{color:#b42335}',
    '.qcp-mon-tile.is-bad{border-color:#f3c6cc;background:#fdf6f7}',
    '.qcp-mon-tile.is-warn .qcp-mon-n{color:#b26a00}',
    '.qcp-mon-sub{margin:14px 0 8px;font-size:12.5px;color:#64748b;font-weight:600}',
    '.qcp-mon-row{display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px dashed var(--border);font-size:13px;cursor:pointer}',
    '.qcp-mon-row:hover{background:#f8fafc}',
    '.qcp-mon-id{flex:0 0 auto;color:#64748b;font-size:12px}',
    '.qcp-mon-sum{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qcp-mon-dept{flex:0 0 auto;color:#64748b;font-size:12px}',
    /* 数据质量分着色 */
    '.qcp-q-good{color:#2e7d32;font-weight:700}',
    '.qcp-q-mid{color:#b26a00;font-weight:700}',
    '.qcp-q-bad{color:#b42335;font-weight:700}',
    '.qcp-miss{margin-top:12px;padding-top:10px;border-top:1px dashed var(--border);display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12.5px}',
    '.qcp-miss-title{color:#64748b;font-weight:600}',
    '.qcp-miss-item{color:#475569}',
    '.qcp-miss-item b{color:#b42335}',
    /* 激励机制 */
    '.qcp-inc-rule{font-size:13px;line-height:1.85;color:#475569;margin-bottom:14px}',
    '.qcp-inc-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}',
    '@media(max-width:900px){.qcp-inc-grid{grid-template-columns:1fr}}',
    '.qcp-inc-card{border:1px solid var(--border);border-radius:8px;padding:12px 14px;background:#fff}',
    '.qcp-inc-card.is-good{border-color:#c7e5cd;background:#f7fcf8}',
    '.qcp-inc-card.is-gold{border-color:#f0dca8;background:#fffdf5}',
    '.qcp-inc-card.is-bad{border-color:#f3c6cc;background:#fdf6f7}',
    '.qcp-inc-title{font-size:12.5px;font-weight:600;color:#334155;margin-bottom:10px}',
    '.qcp-inc-chips{display:flex;flex-wrap:wrap;gap:8px}',
    '.qcp-inc-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:12px;background:rgba(0,0,0,.04);font-size:12.5px}',
    '.qcp-inc-chip b{font-variant-numeric:tabular-nums}',
    '.qcp-inc-chip.is-good{background:#e8f5e9;color:#1b5e20}',
    '.qcp-inc-chip.is-gold{background:#fff4d6;color:#8a6100}',
    '.qcp-inc-chip.is-bad{background:#fdecee;color:#a3242f}',
    /* 报告弹窗（修正日志 › 事中质控绩效报告）：一张纸，不设任何交互控件 */
    '.qcp-doc{padding:2px 10px 6px;color:#1f2937}',
    '.qcp-doc table{font-family:inherit}',
    '.qcp-doc b{font-weight:700}'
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


