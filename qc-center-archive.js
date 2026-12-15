/* ============================================================================
 * qc-center-archive.js — 数据质控中心 · 模块七（终末画像归档）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案_001.docx》第八章：
 *   P19 归档列表（8.2）
 *   P20 一致性校验结果 / 归档详情（8.3 / 8.4）
 *
 * 业务口径：
 *   · 「最终快照」不是把页面截图存下来，而是把三个数据源（登记报告卡 / 病理系统 /
 *     随访系统）的同一组字段并排摆出来，逐字段确认一个统一口径。快照的生成时间在
 *     归档时写入 snapshotAt（壳的 QCC.doArchive 负责）。
 *   · 一致性校验结果不缓存：列表里的「通过 / 存在差异」每次都调 QCC.checkConsistency
 *     现算，避免归档、修数之后标签还停在旧值。
 *   · 有差异的归档必须先逐字段选定取值（resolved），否则壳会拒绝归档
 *     （8.3「确认后才能继续归档流程」）。空值不能作为归档口径，单选项置灰。
 *   · 归档后记录锁定：详情页只读，只保留查看与导出；访问权限在二次确认弹窗里设置
 *     （8.4：仅本科室可见 / 全院可见 / 自定义人员）。
 *   · 操作记录是归档记录的审计日志：只追加、不修改、不删除。
 *
 * 依赖：qc-center-shell.js（window.QCC）必须先加载。本文件不改壳，只注册路由与动作。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-archive] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  var E = QCC.E;

  /* ---------------- 模块内状态 ---------------- */
  var ARC_F = {};        /* P19 筛选，key 即控件 id */
  var VIEW_ONCE = '';    /* 「查看」留痕去重：只有从列表点进详情的那一次写，重渲染不写 */
  var exportModal = null;/* 导出弹窗句柄，用于读取格式并关闭 */
  var reportModal = null;/* 分析报告弹窗句柄 */
  var ARC_REPORT_KIND = ''; /* 当前报告类型：retro 回溯验证 / feedback 反哺成效 */

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  function opBtn(label, action, arg, cls) {
    return '<button type="button" class="btn btn-sm ' + (cls || 'btn-ghost') +
      '" data-qcc="' + E(action) + '" data-arg="' + E(arg) + '">' + E(label) + '</button>';
  }

  /* 读单选组：以 .checked 属性为准（浏览器与轻量 DOM 一致），
     都没有时再看初始 checked 属性——先看属性会把用户改选后的值读成旧值。 */
  function radioValue(root, name) {
    if (!root) return '';
    var all = root.querySelectorAll('input[name="' + name + '"]');
    var i;
    for (i = 0; i < all.length; i++) if (all[i].checked) return all[i].value;
    for (i = 0; i < all.length; i++) if (all[i].hasAttribute('checked')) return all[i].value;
    return '';
  }

  /* 日期比较统一裁到 YYYY-MM-DD，和 <input type=date> 的取值格式一致 */
  function dateKey(s) { return String(s == null ? '' : s).slice(0, 10); }

  function idTail(idNo) {
    var s = String(idNo || '');
    return s ? s.slice(-4) : '—';
  }

  /* 归档记录关联的瘤例主索引：优先按瘤例编号，兜底按身份证号；取不到返回 null */
  function arcRecordOf(a) {
    var list = Array.isArray(window.tumorEvents) ? window.tumorEvents : [];
    if (!a) return null;
    var hit = list.filter(function (r) { return r && r.id === a.tumorId; })[0];
    if (hit) return hit;
    if (a.patientIdNo) hit = list.filter(function (r) { return r && r.idNo === a.patientIdNo; })[0];
    return hit || null;
  }

  /* ICD-10 部位码：口径与专科画像列表一致（C34.9 → C34），结直肠按具体部位分流 */
  var ARC_TOPO_CODE = { '肺': 'C34.9', '支气管': 'C34.9', '胃': 'C16.9', '肝': 'C22.0', '乳腺': 'C50.9', '乳房': 'C50.9', '宫颈': 'C53.9', '结直肠': 'C18.9', '结肠': 'C18.9', '直肠': 'C20.9', '食管': 'C15.9', '前列腺': 'C61', '甲状腺': 'C73.9' };
  function arcIcd10(rec) {
    if (!rec) return '';
    var s = rec.site || '', lat = rec.laterality || '', code = '';
    if (s === '结直肠' || s === '结肠' || s === '直肠' || /直肠|肛管/.test(lat)) {
      code = (/直肠|肛管/.test(lat) || s === '直肠') ? 'C20.9' : 'C18.9';
    } else {
      code = ARC_TOPO_CODE[s] || '';
    }
    return code ? code.split('.')[0] : '';
  }

  /* 随访状态标签：口径与画像列表一致（存活 / 存活（带瘤）/ 失访 / 死亡） */
  function arcVitalBadge(rec) {
    if (!rec) return '—';
    var v = String(rec.vitalStatus || '').trim();
    if (v === '死亡') return QCC.badge('死亡', 'badge-neutral');
    if (rec.lostFollow === true) return QCC.badge('失访', 'badge-danger');
    if (!v) return '—';
    var cls = v.indexOf('带瘤') >= 0 ? 'badge-caution' : 'badge-success';
    return QCC.badge(v, cls);
  }

  function arcMultiBadge(rec) {
    var yes = !!(rec && rec.multiPrimary === true);
    return '<span class="badge ' + (yes ? 'badge-caution' : 'badge-neutral') + '">' + (yes ? '是' : '否') + '</span>';
  }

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

  /* ============================================================================
   * P19 归档列表（方案 8.2）
   * ========================================================================== */

  /* 时间筛选口径：已归档看归档时间，待归档看快照生成时间——取有值的那个。
     两者都有时以归档时间为准，因为归档动作才是这条记录的最终时点。 */
  function effectiveTime(a) { return a.archivedAt || a.snapshotAt || ''; }

  function filteredArchives() {
    var list = (QCC.db.archives || []).slice();
    if (ARC_F.arcfStatus) {
      list = list.filter(function (a) { return a.status === ARC_F.arcfStatus; });
    }
    if (ARC_F.arcfDept) {
      list = list.filter(function (a) { return a.dept === ARC_F.arcfDept; });
    }
    var from = dateKey(ARC_F.arcfFrom), to = dateKey(ARC_F.arcfTo);
    if (from) {
      list = list.filter(function (a) { return dateKey(effectiveTime(a)) >= from; });
    }
    if (to) {
      list = list.filter(function (a) { return dateKey(effectiveTime(a)) <= to; });
    }
    /* 稳定按归档编号升序，原型数据量小，不做分页 */
    return list.sort(function (x, y) { return String(x.id) < String(y.id) ? -1 : 1; });
  }

  function archiveFilters() {
    return QCC.filterBar([
      { id: 'arcfStatus', label: '归档状态', type: 'select', options: ['待归档', '已归档'],
        value: ARC_F.arcfStatus, onchange: 'QCC.arcFilter(this)' },
      { id: 'arcfDept', label: '科室', type: 'select', options: QCC.DEPTS,
        value: ARC_F.arcfDept, onchange: 'QCC.arcFilter(this)' },
      { id: 'arcfFrom', label: '起始日期', type: 'date',
        value: ARC_F.arcfFrom, onchange: 'QCC.arcFilter(this)' },
      { id: 'arcfTo', label: '截止日期', type: 'date',
        value: ARC_F.arcfTo, onchange: 'QCC.arcFilter(this)' }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcFilterReset">重置筛选</button>'
    });
  }

  function archiveRow(a) {
    var rec = arcRecordOf(a);
    var archived = a.status === '已归档';

    /* 操作口径：待归档 = 质控 + 归档；已归档 = 只读查看（不再提供质控/导出等任何改写入口）。
       最终快照由患者专科画像侧生成（含勾选同步进来的记录），这里只做一致性校验与归档。
       「留痕」两条路径都保留：弹窗按 查看 / 质控 / 归档 三类展示本记录的操作记录。 */
    var ops = archived
      ? opBtn('查看', 'arcOpen', a.id) + ' ' + opBtn('留痕', 'arcLogs', a.id)
      : opBtn('质控', 'arcSnapshot', a.id, 'btn-primary') + ' ' + opBtn('归档', 'arcArchiveRow', a.id) +
        ' ' + opBtn('留痕', 'arcLogs', a.id);

    var no = function (v) { return (v == null || v === '') ? '—' : E(v); };
    var cardNo = rec && rec.reportCardNo ? E(rec.reportCardNo) : '—';
    var patientName = E((rec && rec.patient) || a.patient || '—');
    var ageCell = (rec && rec.age != null) ? E(rec.age) : '—';
    var hospital = rec && rec.hospital ? E(rec.hospital) : '—';
    var site = (rec && (rec.laterality || rec.site)) ? E(rec.laterality || rec.site) : '—';
    var icd = arcIcd10(rec);
    var path = rec && rec.path ? E(rec.path) : '—';

    return '<tr>' +
      '<td class="code">' +
        '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="arcOpen" data-arg="' + E(a.id) + '">' + cardNo + '</a>' +
      '</td>' +
      '<td>' + patientName +
        '<div class="qcc-muted qca-sub">身份证尾号 ' + E(idTail(a.patientIdNo)) +
        ' · <span class="qcc-mono">' + E(a.id) + '</span>' +
        (a.portraitSnapId ? ' · <span class="badge badge-info" style="font-size:11px;padding:1px 6px">最终快照</span>' : '') +
        ' · <span class="qca-round-chip" style="font-size:11px;padding:1px 6px">' +
          E(QCC.qcRoundText(a)) + '</span>' +
        '</div>' +
      '</td>' +
      '<td>' + no(rec && rec.sex) + '</td>' +
      '<td class="code">' + no(rec && rec.diagDate) + '</td>' +
      '<td>' + ageCell + '</td>' +
      '<td>' + no(rec && rec.city) + '</td>' +
      '<td>' + hospital + '</td>' +
      '<td>' + site + '</td>' +
      '<td class="code">' + (icd ? E(icd) : '—') + '</td>' +
      '<td>' + path + '</td>' +
      '<td>' + arcMultiBadge(rec) + '</td>' +
      '<td>' + arcVitalBadge(rec) + '</td>' +
      '<td class="qcc-nowrap">' + ops + '</td>' +
      '</tr>';
  }

  function renderArchives() {
    var flowPreset = null;
    try { flowPreset = JSON.parse(QCC.store.get('jx.qcc.archive.preset.v1') || 'null'); } catch (e) {}
    var all = QCC.db.archives || [];
    var list = filteredArchives();
    var pending = all.filter(function (a) { return a.status === '待归档'; }).length;
    var done = all.filter(function (a) { return a.status === '已归档'; }).length;

    var archiveBody = archiveFilters() +
      '<div class="qca-sumline">共 <b>' + all.length + '</b> 条归档记录（当前筛选 <b>' + list.length +
        '</b> 条），待归档 <b>' + pending + '</b> 条，已归档 <b>' + done + '</b> 条。</div>' +
      (list.length
        ? '<div class="table-wrap"><table class="data-table qca-table" style="min-width:1160px"><thead><tr>' +
            '<th class="code">画像编号</th><th class="txt">患者</th><th class="code">性别</th>' +
            '<th class="code">确诊日期</th><th class="num">确诊时年龄</th><th class="txt">户籍地市</th>' +
            '<th class="txt">就诊医院</th><th class="txt">原发部位</th><th class="code">ICD-10</th>' +
            '<th>病理</th><th class="code">是否多原发</th><th class="code">随访状态</th>' +
            '<th>操作</th>' +
          '</tr></thead><tbody>' + list.map(archiveRow).join('') + '</tbody></table></div>'
        : QCC.empty('当前筛选条件下没有归档记录'));
    var actions = (flowPreset && flowPreset.returnPage
      ? '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcBackFlow">返回上游</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportRetro">回溯性验证与偏差分析报告</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportFeedback">反哺成效评估与优化策略</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportOptimize">质控规则与模板优化配置</button>';

    return QCC.page({
      id: 'qcc-archives',
      title: '终末画像归档',
      actions: actions,
      body: archiveBody
    });
  }

  /* ---------------- P19 交互 ---------------- */
  /* 筛选控件的 onchange 直接调全局函数（filterBar 里写的是内联 onchange），
     重置按钮走 data-qcc 全局委托登记到 QCC.actions。 */
  QCC.arcFilter = function (node) {
    if (!node || !node.id) return;
    ARC_F[node.id] = node.value;
    QCC.rerender();
  };
  QCC.actions.arcBackFlow = function () {
    var target = 'qcc-archives';
    try {
      var preset = JSON.parse(QCC.store.get('jx.qcc.archive.preset.v1') || 'null');
      if (preset && preset.returnPage) target = preset.returnPage;
    } catch (e) {}
    go(target);
  };

  /* ============================================================================
   * 分析报告：回溯性验证与偏差分析 / 反哺成效评估与优化策略
   * 数据口径：复用当前队列的偏差事件、规则库、归档记录现算；原型不接后端模型。
   * ========================================================================== */
  var ARC_REPORT_CONF = {
    retro: {
      title: '回溯性验证与偏差分析报告',
      section1: '回溯性验证结论',
      adviceTitle: '数据治理改进建议',
      adviceKind: 'retro'
    },
    feedback: {
      title: '反哺成效评估与优化策略',
      section1: '反哺成效评估',
      adviceTitle: '优化策略',
      adviceKind: 'feedback'
    },
    /* 规则与模板侧的落地报告：把「反哺出来的结论」变成可执行的规则表达式、
       适用场景与模板配置，并给出质控能力迭代路线与可查询的规则/模板清单。 */
    optimize: {
      title: '质控规则与模板优化配置',
      section1: '优化配置总览',
      adviceTitle: '质控能力迭代升级',
      adviceKind: 'optimize'
    }
  };

  function arcReportStats() {
    var events = QCC.db.events || [];
    var rules = QCC.db.rules || [];
    var archives = QCC.db.archives || [];
    var CLOSED = ['已验证', '关闭'];
    var closed = events.filter(function (e) { return CLOSED.indexOf(e.status) >= 0; });
    var sev = {}, dept = {};
    events.forEach(function (e) {
      sev[e.severity] = (sev[e.severity] || 0) + 1;
      if (e.dept) dept[e.dept] = (dept[e.dept] || 0) + 1;
    });
    return {
      events: events,
      total: events.length,
      closedN: closed.length,
      closedRate: events.length ? Math.round(closed.length / events.length * 1000) / 10 : 0,
      sev: sev, dept: dept,
      rulesN: rules.length,
      activeRules: rules.filter(function (r) { return r.enabled !== false; }).length,
      archivesN: archives.length,
      archivedN: archives.filter(function (a) { return a.status === '已归档'; }).length
    };
  }

  function arcKpis(kind, s) {
    if (kind === 'optimize') {
      var rows = arcOptRules();
      var optN = rows.filter(function (it) { return it.optimized; }).length;
      var tplN = arcOptTemplates(rows).length;
      var iterN = arcOptIterations(rows).length;
      return '<div class="qcc-kpis">' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">质控规则</div><div class="qcc-kpi-value">' + s.rulesN +
          '</div><div class="qcc-kpi-sub">启用 ' + s.activeRules + ' 条</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">已优化规则</div><div class="qcc-kpi-value">' + optN +
          '</div><div class="qcc-kpi-sub">占规则库 ' + (s.rulesN ? Math.round(optN / s.rulesN * 1000) / 10 : 0) + '%</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">质控模板</div><div class="qcc-kpi-value">' + tplN +
          '</div><div class="qcc-kpi-sub">模板配置已同步规则</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">版本迭代</div><div class="qcc-kpi-value">' + iterN +
          '</div><div class="qcc-kpi-sub">含修订说明可回溯</div></div>' +
        '</div>';
    }
    if (kind === 'feedback') {
      return '<div class="qcc-kpis">' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">启用规则</div><div class="qcc-kpi-value">' + s.activeRules +
          '</div><div class="qcc-kpi-sub">规则共 ' + s.rulesN + ' 条</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">事件闭环率</div><div class="qcc-kpi-value">' + s.closedRate + '%</div>' +
          '<div class="qcc-kpi-sub">闭环 ' + s.closedN + ' / 共 ' + s.total + ' 件</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">已归档记录</div><div class="qcc-kpi-value">' + s.archivedN +
          '</div><div class="qcc-kpi-sub">归档共 ' + s.archivesN + ' 份</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">偏差事件总数</div><div class="qcc-kpi-value">' + s.total + '</div></div>' +
        '</div>';
    }
    return '<div class="qcc-kpis">' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">偏差事件总数</div><div class="qcc-kpi-value">' + s.total + '</div>' +
        '<div class="qcc-kpi-sub">回溯校验命中</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">闭环事件</div><div class="qcc-kpi-value">' + s.closedN + '</div>' +
        '<div class="qcc-kpi-sub">闭环率 ' + s.closedRate + '%</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">涉及科室</div><div class="qcc-kpi-value">' + Object.keys(s.dept).length + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">覆盖归档记录</div><div class="qcc-kpi-value">' + s.archivesN + '</div></div>' +
      '</div>';
  }

  function arcEventRows(s) {
    if (!s.events.length) return QCC.empty('当前队列没有偏差事件');
    var rows = s.events.slice(0, 10).map(function (e) {
      var patient = (e.recordRef && e.recordRef.patient) || '—';
      return '<tr>' +
        '<td class="code">' + E(e.id) + '</td>' +
        '<td>' + E(patient) + '</td>' +
        '<td>' + E(e.dept || '—') + '</td>' +
        '<td>' + E(e.severity || '—') + '</td>' +
        '<td>' + E(e.status || '—') + '</td>' +
        '<td class="txt">' + E(e.summary || '—') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table" style="min-width:880px"><thead><tr>' +
      '<th class="code">事件编号</th><th>患者</th><th>科室</th><th>严重程度</th><th>状态</th><th class="txt">偏差摘要</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (s.events.length > 10 ? '<div class="qcc-hint">仅列前 10 件，完整清单见偏差事件台账。</div>' : '');
  }

  function arcAdviceList(kind, s) {
    var sevText = Object.keys(s.sev).map(function (k) { return k + ' ' + s.sev[k] + ' 件'; }).join('，') || '—';
    var pending = s.total - s.closedN;
    if (kind === 'feedback') {
      return '<ul class="qca-advice-list">' +
        '<li><b>规则迭代：</b>按误报、漏报反馈调整规则表达式与阈值，纳入规则版本管理，量化对比前后命中与闭环成效。</li>' +
        '<li><b>闭环提速：</b>压缩待验证、处理中事件的停留时长，明确各环节责任人与处理时限。</li>' +
        '<li><b>归档复核：</b>对已归档记录按周期复核画像字段与终末结局的一致性，发现偏差回流质控闭环。</li>' +
        '<li><b>经验沉淀：</b>将典型偏差与整改方案沉淀进知识库，供下一轮回溯与采集端培训引用。</li>' +
        '</ul>';
    }
    return '<ul class="qca-advice-list">' +
      '<li><b>未闭环跟进：</b>当前 ' + pending + ' 件事件未闭环，建议按责任科室逐条核对原始报告卡与病理、随访记录。</li>' +
      '<li><b>高严重度优先：</b>严重程度分布（' + sevText + '），优先治理高频、高严重度的偏差字段。</li>' +
      '<li><b>重点科室专项：</b>涉及 ' + Object.keys(s.dept).length + ' 个科室，对偏差集中科室开展上报模板与编码规范核对。</li>' +
      '<li><b>口径固化：</b>跨源不一致字段统一取值口径，回写采集端必填项与校验规则，从源头减少双源不一致。</li>' +
      '</ul>';
  }

  /* ---------------- 质控规则与模板优化配置：数据整理 ---------------- */
  /* 规则库每条规则带 versions 版本链：v1 为初始表达式，末尾为现行表达式。
     有 2 个以上版本即视为「已按回溯结果优化过」，用于表达式对照、场景调整与迭代清单。 */
  function arcOptRules() {
    var rules = (QCC.db.rules || []).slice();
    return rules.map(function (r) {
      var vs = (r.versions || []).slice();
      var latest = vs.length ? vs[vs.length - 1] : null;
      var base = vs.length ? vs[0] : null;
      return {
        rule: r,
        versions: vs,
        optimized: vs.length > 1,
        from: base ? base.expr : r.expr,
        to: latest ? latest.expr : r.expr,
        note: latest ? (latest.note || '') : '初始版本，暂无优化记录',
        by: latest ? (latest.by || r.lastModifiedBy) : r.lastModifiedBy,
        at: latest ? latest.at : r.effectiveAt
      };
    });
  }

  /* 按模板归并规则，模板配置页需要「一个模板关联哪些规则、覆盖哪些场景」 */
  function arcOptTemplates(rows) {
    var map = {}, order = [];
    rows.forEach(function (it) {
      var t = it.rule.tpl || '未归类模板';
      if (!map[t]) { map[t] = { name: t, rows: [], scenes: {}, enabledN: 0, optN: 0 }; order.push(t); }
      map[t].rows.push(it);
      (it.rule.scenes || []).forEach(function (sc) { map[t].scenes[sc] = 1; });
      if (it.rule.enabled !== false) map[t].enabledN++;
      if (it.optimized) map[t].optN++;
    });
    return order.map(function (t) { return map[t]; });
  }

  /* 迭代清单：把每条规则的 v2..vN 展开成一次迭代，按时间倒序（最近的在前） */
  function arcOptIterations(rows) {
    var items = [];
    rows.forEach(function (it) {
      for (var i = 1; i < it.versions.length; i++) {
        var vv = it.versions[i];
        items.push({ rule: it.rule, no: vv.no, at: vv.at, by: vv.by, note: vv.note || '', expr: vv.expr });
      }
    });
    items.sort(function (a, b) { return a.at < b.at ? 1 : (a.at > b.at ? -1 : 0); });
    return items;
  }

  /* 模板侧的固定配置：校验时机 / 必填项 / 处置动作，原型阶段按模板名内置 */
  var ARC_TPL_CFG = {
    '采集核验模板 A': { when: '上报采集提交时', req: '确诊日期、首次治疗日期、分期、远处转移', act: '阻断提交并提示补录' },
    '终末数据模板': { when: '终末结局登记时', req: '生存状态、死亡日期、末次随访日期', act: '标记待核实并转随访核实' },
    '病理核对模板': { when: '病理报告归档时', req: '病理分级、TNM 分期、病理报告号', act: '挂起归档并通知病理科复核' },
    '编码一致性模板': { when: '编码录入完成时', req: 'ICD-10 编码、原发部位', act: '提示编码复核，不阻断归档' },
    '随访时效模板': { when: '随访记录保存时', req: '随访状态、末次随访日期', act: '生成随访提醒任务' }
  };
  function arcTplCfg(name) {
    return ARC_TPL_CFG[name] || { when: '数据保存时', req: '按模板配置的必填项', act: '提示并记录偏差事件' };
  }

  /* 一、优化质控规则的表达式：优化前 / 优化后 对照（卡片式，避免长表达式把表格撑出弹窗） */
  function arcOptExprTable(rows) {
    if (!rows.length) return QCC.empty('规则库暂无可配置的质控规则');
    var cards = rows.map(function (it) {
      return '<div class="qca-expr-card' + (it.optimized ? ' is-opt' : '') + '">' +
        '<div class="qca-expr-head">' +
          '<span class="qca-expr-id">' + E(it.rule.id) + '</span>' +
          '<b>' + E(it.rule.name) + '</b>' +
          QCC.badge(it.rule.tpl || '未归类模板', 'badge-neutral') +
          (it.optimized ? QCC.badge('已优化 v' + it.versions.length, 'badge-info') : QCC.badge('初始版本', 'badge-muted')) +
          QCC.badge(it.rule.enabled === false ? '停用' : '启用',
            it.rule.enabled === false ? 'badge-muted' : 'badge-success') +
        '</div>' +
        '<div class="qca-expr-pair">' +
          '<div class="qca-expr-row"><span class="qca-expr-tag">优化前</span><code class="qca-expr">' + E(it.from) + '</code></div>' +
          '<div class="qca-expr-row"><span class="qca-expr-tag is-new">优化后</span><code class="qca-expr qca-expr-new">' + E(it.to) + '</code></div>' +
        '</div>' +
        '<div class="qca-expr-note"><span>' + E(it.note) + '</span>' +
          '<span class="qcc-muted">' + E(it.by || '—') + ' · ' + E(it.at || '') + '</span></div>' +
        '</div>';
    }).join('');
    return '<div class="qca-expr-list">' + cards + '</div>' +
      '<div class="qcc-hint">表达式沿用「字段 运算符 值」的可读形式；优化后表达式为规则库现行生效版本，原型阶段只做展示与版本比对，不真跑表达式。</div>';
  }

  /* 二、优化规则的适用场景：按场景反查覆盖规则，并说明该场景的口径是否调整 */
  function arcOptSceneBlock(rows) {
    var map = {}, order = [];
    rows.forEach(function (it) {
      (it.rule.scenes || []).forEach(function (sc) {
        if (!map[sc]) { map[sc] = []; order.push(sc); }
        map[sc].push(it);
      });
    });
    if (!order.length) return QCC.empty('规则库暂未配置适用场景');
    var body = order.map(function (sc) {
      var list = map[sc];
      var optN = list.filter(function (i) { return i.optimized; }).length;
      var offN = list.filter(function (i) { return i.rule.enabled === false; }).length;
      var note = optN
        ? '本场景下 ' + optN + ' 条规则已按回溯结果调整判定边界，随规则版本同步生效。'
        : '沿用初始场景，暂无口径调整。';
      if (offN) note += '其中 ' + offN + ' 条规则当前停用，命中不再计入偏差。';
      return '<tr>' +
        '<td><b>' + E(sc) + '</b></td>' +
        '<td>' + list.map(function (i) {
          return '<span class="qca-scene-chip">' + E(i.rule.id) + '</span>';
        }).join(' ') + '</td>' +
        '<td class="nowrap">' + list.length + ' 条' + (optN ? '<br><span class="qcc-muted">已优化 ' + optN + '</span>' : '') + '</td>' +
        '<td class="txt">' + E(note) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table" style="min-width:900px"><thead><tr>' +
      '<th>适用场景</th><th>覆盖规则</th><th>规则数</th><th class="txt">场景口径调整说明</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="qcc-hint">场景调整随规则版本一并生效：规则改口径后，其挂载的场景在下一轮采集、终末登记与随访保存时即按新口径校验。</div>';
  }

  /* 三、配置优化后的质控模板：每个模板一张配置卡（校验时机 / 必填项 / 处置动作 + 关联规则） */
  function arcOptTplBlock(tpls) {
    if (!tpls.length) return QCC.empty('暂无可配置的质控模板');
    return tpls.map(function (t) {
      var cfg = arcTplCfg(t.name);
      var scenes = Object.keys(t.scenes);
      var rows = t.rows.map(function (it) {
        return '<tr>' +
          '<td class="code">' + E(it.rule.id) + '</td>' +
          '<td>' + E(it.rule.name) + '</td>' +
          '<td class="qca-expr">' + E(it.to) + '</td>' +
          '<td>' + QCC.badge(it.rule.enabled === false ? '停用' : '启用',
            it.rule.enabled === false ? 'badge-muted' : 'badge-success') +
            (it.optimized ? ' ' + QCC.badge('已优化 v' + it.versions.length, 'badge-info') : '') + '</td>' +
          '</tr>';
      }).join('');
      return '<div class="qca-opt-card">' +
        '<div class="qca-opt-card-head"><b>' + E(t.name) + '</b>' +
          QCC.badge('关联规则 ' + t.rows.length + ' 条', 'badge-neutral') + ' ' +
          QCC.badge('启用 ' + t.enabledN + ' 条', 'badge-success') + ' ' +
          (t.optN ? QCC.badge('已优化 ' + t.optN + ' 条', 'badge-info') : '') +
        '</div>' +
        '<div class="qca-opt-cfg">' +
          '<div><span>校验时机</span><b>' + E(cfg.when) + '</b></div>' +
          '<div><span>必填项</span><b>' + E(cfg.req) + '</b></div>' +
          '<div><span>处置动作</span><b>' + E(cfg.act) + '</b></div>' +
          '<div><span>适用场景</span><b>' + (scenes.length ? scenes.map(function (sc) {
            return '<span class="qca-scene-chip">' + E(sc) + '</span>';
          }).join(' ') : '—') + '</b></div>' +
        '</div>' +
        '<div class="table-wrap"><table class="data-table qca-opt-mini"><thead><tr>' +
          '<th class="code">规则编号</th><th>规则名称</th><th>校验表达式</th><th>状态</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '</div>';
    }).join('');
  }

  /* 四、质控能力的迭代升级：迭代时间线 + 能力链条 + 下一步 */
  function arcOptIterBlock(iters) {
    var list = iters.length
      ? '<ol class="qca-iter-list">' + iters.map(function (it) {
        return '<li>' +
          '<div class="qca-iter-head"><b>' + E(it.rule.id) + ' ' + E(it.rule.name) + '</b>' +
            QCC.badge('第 ' + it.no + ' 版', 'badge-info') +
            '<span class="qcc-muted">' + E(it.at || '') + ' · ' + E(it.by || '') + '</span></div>' +
          '<div class="qca-iter-note">' + E(it.note) + '</div>' +
          '<div class="qca-expr">' + E(it.expr) + '</div>' +
          '</li>';
      }).join('') + '</ol>'
      : QCC.empty('规则库暂无版本迭代记录');
    return '<div class="qca-optimize-chain">' +
        '<span>回溯命中</span><i>→</i><span>偏差归因</span><i>→</i><span>规则表达式修订</span><i>→</i>' +
        '<span>场景与模板同步</span><i>→</i><span>归档复核</span><i>→</i><span>下一轮能力升级</span>' +
      '</div>' + list +
      '<ul class="qca-advice-list" style="margin-top:12px">' +
        '<li><b>表达式层面：</b>按误报与漏报反馈收紧或放宽判定边界，每次修订留存版本与说明，可回溯对比。</li>' +
        '<li><b>场景层面：</b>新增场景先小范围试运行，命中率稳定后再纳入常规校验，避免误报冲击上报流程。</li>' +
        '<li><b>模板层面：</b>规则修订后同步更新挂载模板的必填项与处置动作，保证采集端与质控端口径一致。</li>' +
        '<li><b>能力层面：</b>把已验证有效的规则沉淀为基线规则，纳入知识库与下一轮质控培训材料。</li>' +
      '</ul>';
  }

  /* 五、查询用于反哺优化的质控规则与配置模板：关键词 + 模板 + 已优化 三重筛选（纯前端过滤） */
  function arcOptQueryBlock(rows, tpls) {
    if (!rows.length) return QCC.empty('规则库暂无可查询的规则与模板');
    var body = rows.map(function (it) {
      var kw = [it.rule.id, it.rule.name, it.to, it.from, it.rule.tpl,
        (it.rule.scenes || []).join(' '), it.note].join(' ').toLowerCase();
      return '<tr data-kw="' + E(kw) + '" data-tpl="' + E(it.rule.tpl || '') + '" data-opt="' + (it.optimized ? '1' : '0') + '">' +
        '<td class="code">' + E(it.rule.id) + '</td>' +
        '<td>' + E(it.rule.name) + '</td>' +
        '<td>' + E(it.rule.tpl || '—') + '</td>' +
        '<td>' + ((it.rule.scenes || []).map(function (sc) {
          return '<span class="qca-scene-chip">' + E(sc) + '</span>';
        }).join(' ') || '—') + '</td>' +
        '<td class="qca-expr">' + E(it.to) + '</td>' +
        '<td class="nowrap">v' + (it.versions.length || 1) +
          (it.optimized ? ' ' + QCC.badge('已优化', 'badge-info') : ' ' + QCC.badge('待优化', 'badge-muted')) + '</td>' +
        '<td>' + QCC.badge(it.rule.enabled === false ? '停用' : '启用',
          it.rule.enabled === false ? 'badge-muted' : 'badge-success') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="qca-opt-toolbar">' +
        '<input id="qcaOptKw" type="text" placeholder="搜索规则编号 / 名称 / 表达式 / 模板" oninput="QCC.arcOptFilter()">' +
        '<select id="qcaOptTpl" onchange="QCC.arcOptFilter()"><option value="">全部模板</option>' +
          tpls.map(function (t) {
            return '<option value="' + E(t.name) + '">' + E(t.name) + '（' + t.rows.length + '）</option>';
          }).join('') + '</select>' +
        '<label class="qca-opt-only"><input type="checkbox" id="qcaOptOnly" onchange="QCC.arcOptFilter()">仅看已优化规则</label>' +
        '<span class="qca-opt-count" id="qcaOptCount">共 ' + rows.length + ' 条</span>' +
      '</div>' +
      '<div class="table-wrap"><table class="data-table qca-opt-table" id="qcaOptTable" style="min-width:920px"><thead><tr>' +
        '<th class="code">规则编号</th><th>规则名称</th><th>所属模板</th><th>适用场景</th>' +
        '<th>现行表达式</th><th>版本</th><th>状态</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="qcc-hint" id="qcaOptEmpty" style="display:none">没有匹配的规则，请调整关键词或模板筛选。</div>';
  }

  /* 报告内的查询过滤：直接切行显示，不重渲染弹窗（弹窗 body 是静态 HTML） */
  QCC.arcOptFilter = function () {
    var table = document.getElementById('qcaOptTable');
    if (!table) return;
    var kwEl = document.getElementById('qcaOptKw');
    var tplEl = document.getElementById('qcaOptTpl');
    var onlyEl = document.getElementById('qcaOptOnly');
    var kw = (kwEl && kwEl.value ? kwEl.value : '').trim().toLowerCase();
    var tpl = tplEl && tplEl.value ? tplEl.value : '';
    var only = !!(onlyEl && onlyEl.checked);
    var shown = 0;
    Array.prototype.slice.call(table.querySelectorAll('tbody tr')).forEach(function (tr) {
      var okKw = !kw || (tr.getAttribute('data-kw') || '').indexOf(kw) >= 0;
      var okTpl = !tpl || tr.getAttribute('data-tpl') === tpl;
      var okOpt = !only || tr.getAttribute('data-opt') === '1';
      var show = okKw && okTpl && okOpt;
      tr.style.display = show ? '' : 'none';
      if (show) shown++;
    });
    var cnt = document.getElementById('qcaOptCount');
    if (cnt) cnt.textContent = '共 ' + shown + ' 条';
    var empty = document.getElementById('qcaOptEmpty');
    if (empty) empty.style.display = shown ? 'none' : '';
  };

  function arcOptBody(s) {
    var rows = arcOptRules();
    var tpls = arcOptTemplates(rows);
    var iters = arcOptIterations(rows);
    var optN = rows.filter(function (it) { return it.optimized; }).length;
    var conclusion = '规则库共 ' + s.rulesN + ' 条质控规则，其中 ' + optN + ' 条已按回溯反哺结果完成表达式优化，' +
      '覆盖 ' + tpls.length + ' 个质控模板；本报告给出规则表达式优化前后对照、适用场景调整、' +
      '优化后的模板配置、质控能力迭代路线，并支持按关键词与模板查询反哺用的规则与配置。';
    return arcKpis('optimize', s) +
      QCC.panel(ARC_REPORT_CONF.optimize.section1, '<div class="qcc-confirm-body">' + E(conclusion) + '</div>') +
      QCC.panel('一、优化质控规则的表达式', arcOptExprTable(rows)) +
      QCC.panel('二、优化规则的适用场景', arcOptSceneBlock(rows)) +
      QCC.panel('三、配置优化后的质控模板', arcOptTplBlock(tpls)) +
      QCC.panel(ARC_REPORT_CONF.optimize.adviceTitle, arcOptIterBlock(iters)) +
      QCC.panel('五、查询用于反哺优化的质控规则与配置模板', arcOptQueryBlock(rows, tpls));
  }

  function arcReportBody(kind) {
    var conf = ARC_REPORT_CONF[kind];
    var s = arcReportStats();
    if (kind === 'optimize') return arcOptBody(s);
    var conclusion = kind === 'feedback'
      ? '规则反哺后启用规则 ' + s.activeRules + ' 条，事件闭环率 ' + s.closedRate + '%，已归档记录 ' + s.archivedN +
        ' 份；本报告据此评估规则命中与整改闭环成效，给出下一轮优化策略。'
      : '基于当前队列历史数据回溯校验，共命中偏差事件 ' + s.total + ' 件，闭环 ' + s.closedN + ' 件，涉及科室 ' +
        Object.keys(s.dept).length + ' 个；未闭环事件需跟进复核，跨源不一致字段需统一口径。';
    var optimize = '<div class="qca-optimize-chain">' +
      '<span>历史命中</span><i>→</i><span>偏差识别</span><i>→</i><span>规则 / 口径修订</span><i>→</i><span>归档复核</span><i>→</i><span>下一轮回溯</span>' +
      '</div><div class="qcc-hint">每一轮回溯结果都反哺规则库与采集模板，形成数据治理的持续优化闭环；本报告由样例信号推导，不作正式统计口径。</div>';

    return arcKpis(kind, s) +
      QCC.panel(conf.section1, '<div class="qcc-confirm-body">' + E(conclusion) + '</div>') +
      QCC.panel('潜在数据偏差识别', arcEventRows(s)) +
      QCC.panel(conf.adviceTitle, arcAdviceList(kind, s)) +
      QCC.panel('数据治理持续优化', optimize);
  }

  function arcReportOpen(kind) {
    ARC_REPORT_KIND = kind;
    var conf = ARC_REPORT_CONF[kind];
    reportModal = QCC.modal({
      title: conf.title,
      wide: true,
      body: arcReportBody(kind),
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' +
        '<button type="button" class="btn btn-ghost" data-qcc="arcReportCsv">导出表格</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="arcReportPdf">导出 PDF</button>',
      onClose: function () { reportModal = null; ARC_REPORT_KIND = ''; }
    });
  }

  QCC.actions.arcReportRetro = function () { arcReportOpen('retro'); };
  QCC.actions.arcReportFeedback = function () { arcReportOpen('feedback'); };
  QCC.actions.arcReportOptimize = function () { arcReportOpen('optimize'); };

  /* 优化配置报告的 CSV：五段内容按段落铺平，便于在 Excel 里逐段查看 */
  function arcOptCsvRows(s) {
    var rows = arcOptRules();
    var tpls = arcOptTemplates(rows);
    var iters = arcOptIterations(rows);
    var optN = rows.filter(function (it) { return it.optimized; }).length;
    var out = [
      ['质控规则与模板优化配置'],
      ['生成时间', QCC.nowStr(), '生成人', QCC.currentUserLabel()],
      ['数据口径', '样例信号推导，不作正式统计口径'],
      [],
      ['汇总指标'],
      ['质控规则', s.rulesN, '启用规则', s.activeRules, '已优化规则', optN, '质控模板', tpls.length, '版本迭代', iters.length],
      [],
      ['一、优化质控规则的表达式'],
      ['规则编号', '规则名称', '所属模板', '优化前表达式', '优化后表达式', '优化说明', '优化人', '优化时间']
    ];
    rows.forEach(function (it) {
      out.push([it.rule.id, it.rule.name, it.rule.tpl || '', it.from, it.to, it.note, it.by || '', it.at || '']);
    });
    out.push([]);
    out.push(['二、优化规则的适用场景']);
    out.push(['适用场景', '覆盖规则', '规则数', '已优化条数']);
    var sceneMap = {}, sceneOrder = [];
    rows.forEach(function (it) {
      (it.rule.scenes || []).forEach(function (sc) {
        if (!sceneMap[sc]) { sceneMap[sc] = []; sceneOrder.push(sc); }
        sceneMap[sc].push(it);
      });
    });
    sceneOrder.forEach(function (sc) {
      var list = sceneMap[sc];
      out.push([sc, list.map(function (i) { return i.rule.id; }).join('、'), list.length,
        list.filter(function (i) { return i.optimized; }).length]);
    });
    out.push([]);
    out.push(['三、配置优化后的质控模板']);
    out.push(['模板名称', '校验时机', '必填项', '处置动作', '适用场景', '关联规则', '启用条数', '已优化条数']);
    tpls.forEach(function (t) {
      var cfg = arcTplCfg(t.name);
      out.push([t.name, cfg.when, cfg.req, cfg.act, Object.keys(t.scenes).join('、'), t.rows.length, t.enabledN, t.optN]);
    });
    out.push([]);
    out.push(['四、质控能力的迭代升级']);
    out.push(['规则编号', '规则名称', '版本', '修订时间', '修订人', '修订说明', '修订后表达式']);
    iters.forEach(function (it) {
      out.push([it.rule.id, it.rule.name, '第 ' + it.no + ' 版', it.at || '', it.by || '', it.note, it.expr]);
    });
    out.push([]);
    out.push(['五、查询用于反哺优化的质控规则与配置模板']);
    out.push(['规则编号', '规则名称', '所属模板', '适用场景', '现行表达式', '版本数', '是否已优化', '状态']);
    rows.forEach(function (it) {
      out.push([it.rule.id, it.rule.name, it.rule.tpl || '', (it.rule.scenes || []).join('、'), it.to,
        'v' + (it.versions.length || 1), it.optimized ? '已优化' : '待优化',
        it.rule.enabled === false ? '停用' : '启用']);
    });
    return out;
  }

  function arcReportCsvRows(kind) {
    var conf = ARC_REPORT_CONF[kind];
    var s = arcReportStats();
    if (kind === 'optimize') return arcOptCsvRows(s);
    var rows = [
      [conf.title],
      ['生成时间', QCC.nowStr(), '生成人', QCC.currentUserLabel()],
      ['数据口径', '样例信号推导，不作正式统计口径'],
      [],
      ['汇总指标'],
      kind === 'feedback'
        ? ['启用规则', s.activeRules, '规则总数', s.rulesN, '闭环率', s.closedRate + '%', '已归档记录', s.archivedN, '偏差事件', s.total]
        : ['偏差事件总数', s.total, '闭环事件', s.closedN, '闭环率', s.closedRate + '%', '涉及科室', Object.keys(s.dept).length, '覆盖归档记录', s.archivesN],
      [],
      ['事件编号', '患者', '科室', '严重程度', '状态', '偏差摘要']
    ];
    s.events.forEach(function (e) {
      rows.push([e.id, (e.recordRef && e.recordRef.patient) || '', e.dept || '', e.severity || '', e.status || '', e.summary || '']);
    });
    rows.push([]);
    rows.push([conf.adviceTitle]);
    if (kind === 'feedback') {
      rows.push(['规则迭代：按误报、漏报反馈调整规则表达式与阈值，纳入规则版本管理']);
      rows.push(['闭环提速：压缩待验证、处理中事件停留时长，明确各环节责任人与时限']);
      rows.push(['归档复核：按周期复核画像字段与终末结局一致性，偏差回流质控闭环']);
      rows.push(['经验沉淀：典型偏差与整改方案沉淀进知识库，供下一轮回溯引用']);
    } else {
      rows.push(['未闭环跟进：按责任科室逐条核对原始报告卡与病理、随访记录']);
      rows.push(['高严重度优先：优先治理高频、高严重度偏差字段']);
      rows.push(['重点科室专项：对偏差集中科室开展上报模板与编码规范核对']);
      rows.push(['口径固化：跨源不一致字段统一取值口径，回写采集端必填与校验规则']);
    }
    return rows;
  }

  QCC.actions.arcReportCsv = function () {
    var kind = ARC_REPORT_KIND;
    if (!ARC_REPORT_CONF[kind]) { QCC.toast('报告不存在，请重新打开', 'error'); return; }
    var name = (kind === 'feedback' ? '反哺成效评估与优化策略'
      : kind === 'optimize' ? '质控规则与模板优化配置'
      : '回溯性验证与偏差分析报告') + '_' + QCC.today() + '.csv';
    downloadCsv(name, arcReportCsvRows(kind));
    QCC.toast('已导出 CSV（UTF-8 BOM），可直接用 Excel 打开');
  };

  QCC.actions.arcReportPdf = function () {
    var kind = ARC_REPORT_KIND;
    if (!ARC_REPORT_CONF[kind]) { QCC.toast('报告不存在，请重新打开', 'error'); return; }
    QCC.toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, 120);
  };

  QCC.actions.arcFilterReset = function () {
    ARC_F = {};
    QCC.rerender();
  };

  /* 从列表 / 留痕列表进入详情：标记一次「查看」，由详情页渲染时消费 */
  QCC.actions.arcOpen = function (id) {
    if (!id) return;
    VIEW_ONCE = id;
    go('qcc-archived|' + id);
  };
  QCC.actions.arcBack = function () { go('qcc-archives'); };

  /* 「质控」：先自动做一致性校验。有差异进 P20 让人工定口径，无差异直接进归档确认。 */
  QCC.actions.arcSnapshot = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档，只读，不能再质控', 'error'); return; }

    var chk = QCC.checkConsistency(id);
    if (!chk) { QCC.toast('校验失败：归档记录不存在', 'error'); return; }

    if (!chk.ok) {
      /* 跳详情也算一次「进入详情页」，按方案 8.5 记查看留痕（只记一次） */
      VIEW_ONCE = id;
      QCC.toast('发现 ' + chk.diffs.length + ' 处跨源差异，请逐字段选定取值后归档', 'error');
      go('qcc-archived|' + id);
      return;
    }
    openArchiveConfirm(a, {}, chk);
  };

  /* 「归档」：列表行直接发起归档。已归档记录只读，任何归档/质控入口都拒绝；
     存在跨源差异时仍要求先到详情页逐字段选定口径，不允许跳过校验。 */
  QCC.actions.arcArchiveRow = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档，只读，不能重复归档', 'error'); return; }
    var chk = QCC.checkConsistency(id);
    if (!chk) { QCC.toast('校验失败：归档记录不存在', 'error'); return; }
    if (!chk.ok) {
      VIEW_ONCE = id;
      QCC.toast('发现 ' + chk.diffs.length + ' 处跨源差异，请先质控并逐字段选定取值', 'error');
      go('qcc-archived|' + id);
      return;
    }
    openArchiveConfirm(a, {}, chk);
  };

  /* 「留痕」：按 查看 / 质控 / 归档 三类分栏展示该记录的操作记录。
     留痕本身是审计日志（只追加），弹窗里只读展示，不提供任何编辑入口。 */
  var ARC_LOG_GROUPS = [
    { key: 'view', label: '查看记录', types: ['查看'] },
    { key: 'qc', label: '质控记录', types: ['生成快照', '生成最终快照', '一致性校验', '差异选值'] },
    { key: 'archive', label: '归档记录', types: ['归档', '权限设置', '导出'] }
  ];

  function arcLogGroupOf(type) {
    var i, g;
    for (i = 0; i < ARC_LOG_GROUPS.length; i++) {
      g = ARC_LOG_GROUPS[i];
      if (g.types.indexOf(type) >= 0) return g.key;
    }
    return 'qc';
  }

  function arcLogSection(label, rows) {
    var body = rows.length
      ? '<div class="table-wrap"><table class="data-table qca-log-table"><thead><tr>' +
          '<th>操作时间</th><th>操作人</th><th>操作类型</th><th>质控轮次</th><th>说明</th>' +
        '</tr></thead><tbody>' + rows.map(function (r) {
          return '<tr>' +
            '<td class="qcc-nowrap qcc-mono">' + E(r.t || '—') + '</td>' +
            '<td class="qcc-nowrap">' + E(r.by || '—') + '</td>' +
            '<td class="qcc-nowrap">' + QCC.badge(r.type || '—', AUD_TYPE_CLS[r.type] || 'badge-neutral') + '</td>' +
            '<td class="qcc-nowrap">' + (r.round == null
              ? '<span class="qcc-muted">—</span>'
              : '<span class="qca-round-chip">第 ' + E(r.round) + ' 轮</span>') + '</td>' +
            '<td class="qca-note">' + E(r.note || '—') + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>'
      : QCC.empty('暂无' + label);
    return '<div class="qca-log-sec">' +
      '<div class="qca-log-sec-head">' + E(label) + '<span class="qca-log-count">' + rows.length + ' 条</span></div>' +
      body + '</div>';
  }

  QCC.actions.arcLogs = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    var logs = (a.logs || []).slice().sort(function (x, y) {
      return String(x.t || '') < String(y.t || '') ? 1 : -1;
    });
    var buckets = { view: [], qc: [], archive: [] };
    logs.forEach(function (l) { buckets[arcLogGroupOf(l.type)].push(l); });

    var head = '<div class="qca-log-meta">' +
      '患者 <b>' + E(a.patient || '—') + '</b> · 归档编号 <span class="qcc-mono">' + E(a.id) + '</span>' +
      ' · 状态 ' + QCC.badge(a.status || '—', a.status === '已归档' ? 'badge-success' : 'badge-info') +
      ' · 共 <b>' + logs.length + '</b> 条留痕</div>' +
      QCC.alert('操作留痕为审计日志，只读不可修改。', 'info');

    var body = head + ARC_LOG_GROUPS.map(function (g) {
      return arcLogSection(g.label, buckets[g.key]);
    }).join('');

    QCC.modal({
      title: '操作留痕 · ' + (a.patient || a.id),
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>'
    });
  };

  /* ============================================================================
   * 归档确认弹窗（方案 8.4）：二次确认 + 访问权限单选
   * ========================================================================== */
  function accessField() {
    return '<div class="form-group qca-access" data-field="arcAccess">' +
      '<label>访问权限 <span class="qcc-req">*</span></label>' +
      '<div class="qcc-radio-group">' +
        QCC.ACCESS_OPTIONS.map(function (o, i) {
          return '<label class="qcc-radio"><input type="radio" name="arcAccess" value="' + E(o) + '"' +
            (i === 0 ? ' checked' : '') + '>' + E(o) + '</label>';
        }).join('') +
      '</div>' +
      '<div class="qcc-hint">归档后详情页只读；访问范围按此设置控制可见人员（自定义人员沿用人员选择器）。</div>' +
      '</div>';
  }

  function openArchiveConfirm(a, resolved, chk) {
    chk = chk || QCC.checkConsistency(a.id) || { fields: 0, diffs: [], ok: true };

    /* 本次质控的轮次：待归档记录 = 已完成轮次 + 1，已归档记录 = 已完成轮次 */
    var round = QCC.qcRoundOf(a);
    var roundText = '第 ' + round + ' 轮质控';
    var roundChip = '<span class="qca-round-chip">' + E(roundText) + '</span>';

    var picked = chk.ok ? '' : '<div class="qca-picked">' +
      '<div class="qca-picked-title">已选定的统一口径</div>' +
      chk.diffs.map(function (d) {
        return '<div class="qca-picked-row">' + E(QCC.fieldLabel(d.key)) + '：<b>' + E(resolved[d.key]) + '</b></div>';
      }).join('') + '</div>';

    var body =
      '<div class="qca-round-line">' + roundChip +
        '<span class="qcc-muted">本次为' + E(roundText) + (round > 1
          ? '（此前已完成 ' + (round - 1) + ' 轮质控）'
          : '（首次质控）') + '</span></div>' +
      '<div>即将对患者「<b>' + E(a.patient || '—') + '</b>」（' + E(a.dept || '—') + '，' +
        '<span class="qcc-mono">' + E(a.id) + '</span>）的终末画像执行归档。</div>' +
      '<div class="qcc-muted" style="margin-top:6px">共 ' + chk.fields + ' 个字段 × ' +
        (a.sources || []).length + ' 个数据源；' +
        (chk.ok ? '一致性校验通过。' : '已人工选定 ' + chk.diffs.length + ' 处差异口径。') + '</div>' +
      picked +
      accessField();

    var box;
    box = QCC.confirm({
      title: '确认归档 · ' + roundText,
      body: body,
      okText: '确认归档',
      onOk: function () {
        /* 只在本次弹窗内读访问权限，避免与页面上其他同名单选串值 */
        var access = radioValue(box.el, 'arcAccess') || QCC.ACCESS_OPTIONS[0];
        var res = QCC.doArchive(a.id, { resolved: resolved, access: access });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        var doneRound = res.round || round;
        if (Object.keys(resolved || {}).length) {
          QCC.archiveLog(a.id, '差异选值', '第 ' + doneRound + ' 轮质控 · ' +
            Object.keys(resolved || {}).length + ' 处差异已选定统一口径', doneRound);
        }
        QCC.archiveLog(a.id, '权限设置', '第 ' + doneRound + ' 轮质控 · ' + access, doneRound);
        QCC.toast('已归档：' + a.patient + '（第 ' + doneRound + ' 轮质控，访问权限：' + access + '）');
        /* 弹窗由 QCC.confirm 在 onOk 返回后关闭；等关闭完成再重渲染，
           避免把正在关闭的遮罩节点一起替换掉。回到列表页时刷新锁图标/状态。 */
        var stay = QCC.currentPageId === 'qcc-archived|' + a.id;
        setTimeout(function () {
          if (stay) QCC.rerender();
          else go('qcc-archives');
        }, 0);
        return true;
      }
    });
  }

  /* ============================================================================
   * P20 一致性校验结果 / 归档详情（方案 8.3 / 8.4）
   * ========================================================================== */

  function kv(label, valueHtml) {
    return '<div class="qca-kv"><span class="qca-kv-l">' + E(label) + '</span>' +
      '<span class="qca-kv-v">' + valueHtml + '</span></div>';
  }

  function infoPanel(a) {
    var items =
      kv('归档编号', '<span class="qcc-mono">' + E(a.id) + '</span>') +
      kv('患者', E(a.patient || '—') +
        (a.patientIdNo ? ' <span class="qcc-muted qcc-mono">' + E(a.patientIdNo) + '</span>' : '')) +
      kv('科室', E(a.dept || '—')) +
      kv('瘤例编号', E(a.tumorId || '—')) +
      kv('归档状态', a.status === '已归档'
        ? '<span class="badge badge-success">🔒 已归档</span>'
        : QCC.badge('待归档', 'badge-neutral')) +
      kv('质控轮次', '<span class="qca-round-chip">' + E(QCC.qcRoundText(a)) + '</span>' +
        (a.status === '已归档' ? '' : ' <span class="qcc-muted">（本轮待执行）</span>')) +
      kv('最终快照生成时间', a.snapshotAt
        ? '<span class="qcc-mono">' + E(a.snapshotAt) + '</span>'
        : '<span class="qcc-muted">归档时生成</span>') +
      (a.portraitSnapId
        ? kv('来源画像快照', '<span class="qcc-mono">' + E(a.portraitSnapId) + '</span>')
        : '') +
      (a.status === '已归档'
        ? kv('归档时间', '<span class="qcc-mono">' + E(a.archivedAt || '—') + '</span>') +
          kv('归档人', E(a.archivedBy || '—')) +
          kv('访问权限', E(a.access || '—'))
        : '');
    return QCC.panel('归档信息', '<div class="qca-kvgrid">' + items + '</div>');
  }

  /* 差异字段的取值单选：选项逐个列出来源与值，让人看清「这条口径是谁说的」。
     空值来自某一源的空字段，不能作为归档口径（壳的 doArchive 也拒绝空值），置灰。 */
  function pickCell(d) {
    return '<td class="qca-pickcell">' + d.values.map(function (x) {
      var val = x.value == null ? '' : String(x.value);
      var empty = val === '';
      return '<label class="qca-radio' + (empty ? ' is-disabled' : '') + '">' +
        '<input type="radio" name="qcaPick_' + E(d.key) + '" value="' + E(val) + '"' +
          (empty ? ' disabled' : '') + ' onchange="QCC.arcPickChange()">' +
        '<span>' + (empty ? '<span class="qcc-muted">（空值，不可作为归档口径）</span>' : E(val)) +
          ' <span class="qcc-muted qca-src">' + E(x.source) + '</span></span></label>';
    }).join('') + '</td>';
  }

  function compareTable(a, chk, readOnly) {
    var sources = a.sources || [];
    var keys = [];
    sources.forEach(function (s) {
      Object.keys(s.values || {}).forEach(function (k) {
        if (keys.indexOf(k) < 0) keys.push(k);
      });
    });

    var diffMap = {};
    chk.diffs.forEach(function (d) { diffMap[d.key] = d; });
    var showPick = !readOnly && chk.diffs.length > 0;

    var head = '<tr><th class="qca-cmp-field">字段</th>' +
      sources.map(function (s) { return '<th>' + E(s.source) + '</th>'; }).join('') +
      (showPick ? '<th>取值口径（单选）</th>' : '') + '</tr>';

    var rows = keys.map(function (k) {
      var diff = diffMap[k];
      /* 只标「值不一致」的单元格：以该字段出现次数最多的值为基准，
         与基准不同的单元格才标红；若各值出现次数并列（如三个源三个值），则全部标红。 */
      var base = '';
      if (diff) {
        var freq = {}, best = 0;
        diff.values.forEach(function (x) {
          var s = String(x.value == null ? '' : x.value);
          freq[s] = (freq[s] || 0) + 1;
          if (freq[s] > best) { best = freq[s]; base = s; }
        });
        var tied = Object.keys(freq).filter(function (s) { return freq[s] === best; }).length > 1;
        if (tied) base = '__none__';
      }
      var cells = sources.map(function (s) {
        var val = (s.values || {})[k];
        var raw = val == null ? '' : String(val);
        var hv = raw === '' ? '<span class="qcc-muted">（空）</span>' : E(val);
        var hot = diff && raw !== base;
        return '<td' + (hot ? ' class="qca-cell-diff"' : '') + '>' + hv + '</td>';
      }).join('');
      var pick = showPick
        ? (diff ? pickCell(diff) : '<td class="qcc-muted">—</td>')
        : '';
      return '<tr' + (diff ? ' class="qca-diff-row"' : '') + '>' +
        '<td class="qca-cmp-field">' + E(QCC.fieldLabel(k)) + '</td>' + cells + pick + '</tr>';
    }).join('');

    return '<div class="qca-cmp"><table class="qcc-diff-table qca-cmp-table"><thead>' + head +
      '</thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderArchiveDetail(pageId) {
    var id = String(pageId).slice(String(pageId).indexOf('|') + 1);
    var a = QCC.findArchive(id);
    var back = opBtn('返回列表', 'arcBack', '');

    if (!a) {
      return QCC.page({ id: pageId, title: '归档详情', actions: back, body: QCC.empty('归档记录不存在或已被删除') });
    }

    /* 「查看」留痕：只在从列表点进来时写一次；本页后续的重渲染不再写 */
    if (VIEW_ONCE === id) {
      VIEW_ONCE = '';
      var logged = QCC.archiveLog(id, '查看', '进入归档详情（' + (a.status === '已归档' ? '只读' : '待归档') + '）');
      if (logged) a = logged;
    }

    var chk = QCC.checkConsistency(id) || { fields: 0, diffs: [], ok: true };
    var readOnly = a.status === '已归档';

    var summary = chk.ok
      ? '共校验 ' + chk.fields + ' 个字段，未发现不一致。'
      : '共校验 ' + chk.fields + ' 个字段，发现 ' + chk.diffs.length + ' 处不一致。' +
        (readOnly ? '' : '需逐字段选定以哪个数据源的值为准，全部选定后才能归档。');

    var body = '';

    /* 质控轮次：待归档 = 本次是第几轮（待执行）；已归档 = 归档时的轮次 */
    body += '<div class="qca-round-line"><span class="qca-round-chip">' +
      E(QCC.qcRoundText(a)) + '</span><span class="qcc-muted">' +
      (readOnly
        ? '该记录归档时完成第 ' + QCC.qcRoundOf(a) + ' 轮质控'
        : '本次质控为第 ' + QCC.qcRoundOf(a) + ' 轮' +
          (QCC.qcRoundDone(a) ? '（此前已完成 ' + QCC.qcRoundDone(a) + ' 轮）' : '（首次质控）')) +
      '</span></div>';

    if (readOnly) {
      body += QCC.alert('该记录已于 ' + (a.archivedAt || '—') + ' 归档，详情页只读，不提供任何修改入口；如需更正请走质控事件流程。', 'info');
    }

    body += infoPanel(a) +
      QCC.alert(summary, chk.ok ? 'info' : '') +
      QCC.panel('多栏数据源对比', compareTable(a, chk, readOnly));

    if (!readOnly) {
      var missing = chk.diffs.length;
      body += '<div class="qca-archive-bar">' +
        '<span class="qca-archive-hint' + (missing === 0 ? ' is-ok' : '') + '" id="qcaArchiveHint">' +
          (missing
            ? '还有 ' + missing + ' 处差异未选定取值，全部选完方可归档'
            : '一致性校验通过，可直接确认归档') +
        '</span>' +
        '<button type="button" class="btn btn-primary" id="qcaArchiveBtn" data-qcc="arcArchive"' +
          ' data-arg="' + E(a.id) + '"' + (missing ? ' disabled' : '') + '>确认归档</button>' +
        '</div>';
    }

    if (readOnly || (a.logs || []).length) {
      body += QCC.panel('操作记录（审计留痕）', QCC.timeline(a.logs));
    }

    var actions = back;

    return QCC.page({
      id: pageId,
      title: readOnly ? '归档详情' : '一致性校验结果',
      sub: (a.patient || '—') + ' ｜ ' + (a.dept || '—') + ' ｜ ' + a.id +
        (readOnly ? ' ｜ 已归档，只读' : ' ｜ 待归档'),
      actions: actions,
      body: body
    });
  }

  /* 勾选差异字段后即时刷新按钮可用状态，不整页重渲染（避免把已选值刷掉） */
  QCC.arcPickChange = function () {
    var btn = el('qcaArchiveBtn');
    if (!btn) return;
    var id = btn.getAttribute('data-arg');
    var chk = QCC.checkConsistency(id);
    if (!chk) return;
    var missing = 0;
    chk.diffs.forEach(function (d) {
      var n = document.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
      if (!n || n.value === '') missing++;
    });
    btn.disabled = missing > 0;
    var hint = el('qcaArchiveHint');
    if (hint) {
      hint.textContent = missing
        ? '还有 ' + missing + ' 处差异未选定取值，全部选完方可归档'
        : '差异已全部选定，可确认归档';
      hint.className = 'qca-archive-hint' + (missing ? '' : ' is-ok');
    }
  };

  /* P20「确认归档」：先收齐差异字段的取值，再弹二次确认（含访问权限） */
  QCC.actions.arcArchive = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档', 'error'); return; }

    var chk = QCC.checkConsistency(id);
    if (!chk) { QCC.toast('校验失败：归档记录不存在', 'error'); return; }

    var resolved = {};
    if (!chk.ok) {
      chk.diffs.forEach(function (d) {
        var n = document.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
        if (n && n.value !== '') resolved[d.key] = n.value;
      });
      var missing = chk.diffs.length - Object.keys(resolved).length;
      if (missing > 0) {
        QCC.toast('仍有 ' + missing + ' 处差异未选定取值，不能归档', 'error');
        return;
      }
    }
    openArchiveConfirm(a, resolved, chk);
  };

  /* ============================================================================
   * 导出（方案 8.4：归档后只保留查看与导出）
   * ========================================================================== */

  function exportRows(a) {
    var chk = QCC.checkConsistency(a.id) || { fields: 0, diffs: [], ok: true };
    var sources = a.sources || [];
    var keys = [];
    sources.forEach(function (s) {
      Object.keys(s.values || {}).forEach(function (k) {
        if (keys.indexOf(k) < 0) keys.push(k);
      });
    });

    var rows = [
      ['终末画像归档', a.id],
      ['患者', a.patient || '', '身份证号', a.patientIdNo || ''],
      ['科室', a.dept || '', '瘤例编号', a.tumorId || ''],
      ['归档状态', a.status, '最终快照生成时间', a.snapshotAt || ''],
      ['质控轮次', QCC.qcRoundText(a), '本轮状态', a.status === '已归档' ? '已完成' : '待执行'],
      ['归档时间', a.archivedAt || '', '归档人', a.archivedBy || '', '访问权限', a.access || ''],
      ['原型格式', 'PDF 为浏览器打印；表格为 CSV（UTF-8 BOM）'],
      ['一致性结论', chk.ok ? '通过' : chk.diffs.length + ' 处差异（已人工选定）'],
      [],
      ['字段'].concat(sources.map(function (s) { return s.source; }))
    ];
    keys.forEach(function (k) {
      var row = [QCC.fieldLabel(k)];
      sources.forEach(function (s) {
        var v = (s.values || {})[k];
        row.push(v == null ? '' : v);
      });
      rows.push(row);
    });

    rows.push([]);
    rows.push(['操作记录']);
    rows.push(['时间', '类型', '操作人', '备注']);
    (a.logs || []).slice().sort(function (x, y) { return x.t < y.t ? 1 : -1; }).forEach(function (l) {
      rows.push([l.t, l.type, l.by, l.note]);
    });
    return rows;
  }

  function doExport(id, fmt) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status !== '已归档') { QCC.toast('仅已归档记录可导出', 'error'); return; }

    /* 导出同样是操作，写入留痕（方案 8.5 的操作类型包含「导出」） */
    QCC.archiveLog(id, '导出', fmt === 'csv' ? '导出归档 CSV' : '导出归档 PDF（打印）');

    if (fmt === 'csv') {
      downloadCsv('终末画像归档_' + a.id + '_' + QCC.today() + '.csv', exportRows(a));
      QCC.toast('已导出 CSV（UTF-8 BOM），可直接用 Excel 打开');
      QCC.rerender();
      return;
    }
    /* 原型降级：无 PDF 引擎，交给浏览器打印对话框选「另存为 PDF」 */
    QCC.toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    QCC.rerender();
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, 120);
  }

  QCC.actions.arcExport = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status !== '已归档') { QCC.toast('仅已归档记录可导出', 'error'); return; }

    exportModal = QCC.modal({
      title: '导出归档记录',
      body:
        '<div class="form-group" data-field="arcFmt"><label>导出格式</label>' +
          '<div class="qcc-radio-group">' +
            '<label class="qcc-radio"><input type="radio" name="arcFmt" value="pdf" checked>PDF（打印为 PDF）</label>' +
            '<label class="qcc-radio"><input type="radio" name="arcFmt" value="csv">Excel（导出 CSV）</label>' +
          '</div>' +
        '</div>' +
        '<div class="qcc-hint">将导出患者「' + E(a.patient) + '」的多源对比结果与操作记录。' +
          '原型阶段 PDF 走浏览器打印、Excel 走 CSV（UTF-8 BOM），正式版应由服务端生成。</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="arcExportOk" data-arg="' + E(a.id) + '">确认导出</button>',
      onClose: function () { exportModal = null; }
    });
  };

  QCC.actions.arcExportOk = function (id) {
    if (!exportModal) return;
    var picked = exportModal.el.querySelector('input[name="arcFmt"]:checked');
    var fmt = picked ? picked.value : 'pdf';
    exportModal.close();
    exportModal = null;
    doExport(id, fmt);
  };

  /* 操作记录类型对应的标签样式（归档记录留痕弹窗共用） */
  var AUD_TYPE_CLS = {
    '生成快照': 'badge-neutral',
    '生成最终快照': 'badge-neutral',
    '一致性校验': 'badge-info',
    '差异选值': 'badge-info',
    '归档': 'badge-success',
    '权限设置': 'badge-success',
    '导出': 'badge-orange',
    '查看': 'badge-muted'
  };

  /* ---------------- 路由注册 ---------------- */
  QCC.register('qcc-archives', renderArchives);
  QCC.registerPrefix('qcc-archived|', renderArchiveDetail);   /* 详情：qcc-archived|<归档ID> */

  /* ---------------- 样式 ---------------- */
  var PRINT_CSS = [
    '@media print{',
    '.topbar,.sidebar,.breadcrumb,.qcc-head-actions,.qcc-filter,.qca-archive-bar,',
    '.qcc-page .btn,.qcc-rolebar,.qcc-modal-foot,.qcc-modal-x{display:none!important}',
    '.main-content{position:static;padding:0;overflow:visible}',
    '.panel{break-inside:avoid;box-shadow:none}',
    'body{background:#fff}',
    '}'
  ].join('');

  var printStyle = document.createElement('style');
  printStyle.id = 'qca-print-style';
  printStyle.textContent = PRINT_CSS;
  document.head.appendChild(printStyle);

  var CSS = [
    '.qca-table{min-width:1040px}',
    '.qca-sub{font-size:11.5px;margin-top:2px}',
    '.qca-sumline{font-size:12.5px;color:#64748b;margin:2px 0 12px;line-height:1.7}',
    '.qca-sumline b{color:#1f2937}',
    '.qca-sumline .qcc-muted{margin-left:8px}',
    /* 详情信息栅格 */
    '.qca-kvgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 18px}',
    '.qca-kv{display:flex;flex-direction:column;gap:3px;min-width:0}',
    '.qca-kv-l{font-size:11.5px;color:#94a3b8}',
    '.qca-kv-v{font-size:13px;color:var(--color-text-title);line-height:1.5;word-break:break-all}',
    /* 多栏对比表：差异单元格浅红底 + 加粗 */
    '.qca-cmp{overflow:auto;border:1px solid var(--border);border-radius:6px}',
    '.qca-cmp .qca-cmp-table{min-width:760px}',
    '.qca-cmp .qca-cmp-field{width:130px;color:#64748b;font-weight:600}',
    '.qca-cmp .qca-cell-diff{background:#fde7ea;color:#842029;font-weight:700}',
    '.qca-cmp tr.qca-diff-row td:first-child{background:#fff7f8}',
    '.qca-pickcell{min-width:230px}',
    '.qca-radio{display:flex;align-items:flex-start;gap:6px;padding:3px 0;font-size:12.5px;color:#334155;cursor:pointer;line-height:1.5}',
    '.qca-radio input{margin-top:2px;flex:0 0 auto}',
    '.qca-radio.is-disabled{cursor:not-allowed;opacity:.6}',
    '.qca-src{font-size:11.5px}',
    /* 归档动作条 */
    '.qca-archive-bar{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex-wrap:wrap;margin:14px 0 16px;padding-top:12px;border-top:1px solid var(--border)}',
    '.qca-archive-hint{font-size:12.5px;color:#8a6100;line-height:1.6}',
    '.qca-archive-hint.is-ok{color:#2e7d32}',
    /* 确认弹窗里的已选口径 */
    '.qca-picked{margin:12px 0;padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:#f8fafc}',
    '.qca-picked-title{font-size:12px;color:#64748b;margin-bottom:6px}',
    '.qca-picked-row{font-size:13px;color:#334155;line-height:1.8}',
    '.qca-access{margin-top:14px}',
    '.qca-note{white-space:normal;min-width:240px;color:#475569}',
    /* 操作留痕弹窗：查看 / 质控 / 归档 三栏 */
    '.qca-log-meta{font-size:12.5px;color:#64748b;line-height:1.8;margin-bottom:10px}',
    '.qca-log-meta b{color:#1f2937}',
    '.qca-log-sec{margin-top:16px}',
    '.qca-log-sec-head{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;color:#1f2937;margin-bottom:8px;padding-left:8px;border-left:3px solid #2f6feb}',
    '.qca-log-count{font-weight:400;font-size:11.5px;color:#94a3b8}',
    '.qca-log-table{min-width:720px}',
    '.qca-log-table .qca-note{min-width:180px}',
    /* 质控轮次标记：确认弹窗、归档信息、留痕表共用 */
    '.qca-round-chip{display:inline-block;padding:1px 8px;border-radius:10px;background:#eef4ff;border:1px solid #c7d9f7;color:#2f6feb;font-size:12px;font-weight:700;white-space:nowrap}',
    '.qca-round-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding:8px 12px;border:1px dashed #c7d9f7;border-radius:6px;background:#f7faff;font-size:12.5px}',
    /* 分析报告：建议清单 + 持续优化链 */
    '.qca-advice-list{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:1.7;color:var(--color-text-body)}',
    '.qca-advice-list b{color:#1f2937}',
    '.qca-optimize-chain{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:10px 12px;border:1px solid #d7e3f5;border-radius:6px;background:#f7faff;font-size:12.5px;color:#334155}',
    '.qca-optimize-chain i{color:#94a3b8;font-style:normal}',
    /* 规则与模板优化配置报告 */
    '.qca-expr-list{display:flex;flex-direction:column;gap:10px}',
    '.qca-expr-card{padding:10px 12px;border:1px solid var(--border);border-left:3px solid #cbd5e1;border-radius:6px;background:#fff}',
    '.qca-expr-card.is-opt{border-left-color:#2f6feb;background:#fbfdff}',
    '.qca-expr-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;color:#1f2937;margin-bottom:8px}',
    '.qca-expr-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#64748b}',
    '.qca-expr-pair{display:flex;flex-direction:column;gap:4px}',
    '.qca-expr-row{display:flex;align-items:baseline;gap:8px;min-width:0}',
    '.qca-expr-tag{flex:0 0 44px;font-size:11.5px;color:#94a3b8}',
    '.qca-expr-tag.is-new{color:#2f6feb;font-weight:600}',
    '.qca-expr{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#475569;line-height:1.7;word-break:break-word;min-width:0}',
    '.qca-expr-new{color:#1d4ed8;font-weight:600}',
    '.qca-expr-note{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px dashed #e8eef5;font-size:12px;color:#64748b}',
    '.qca-scene-chip{display:inline-block;padding:0 6px;margin:1px 2px 1px 0;border-radius:3px;background:#f1f5f9;border:1px solid #e2e8f0;color:#475569;font-size:11.5px;white-space:nowrap}',
    '.qca-opt-card{margin-bottom:14px;padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qca-opt-card:last-child{margin-bottom:0}',
    '.qca-opt-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;color:#1f2937;margin-bottom:10px}',
    '.qca-opt-cfg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;margin-bottom:10px;padding:10px 12px;border-radius:6px;background:#f8fafc}',
    '.qca-opt-cfg>div{font-size:12.5px;line-height:1.7}',
    '.qca-opt-cfg span{color:#64748b;margin-right:8px}',
    '.qca-opt-cfg b{color:#1f2937;font-weight:600}',
    '.qca-opt-mini{min-width:640px}',
    '.qca-iter-list{margin:10px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:12px}',
    '.qca-iter-list>li{font-size:13px;color:var(--color-text-body);line-height:1.7}',
    '.qca-iter-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px}',
    '.qca-iter-head b{color:#1f2937}',
    '.qca-iter-note{color:#475569;margin-bottom:4px}',
    '.qca-opt-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '.qca-opt-toolbar input[type="text"]{flex:0 0 280px;height:30px;padding:0 10px;border:1px solid var(--border);border-radius:5px;font-size:12.5px}',
    '.qca-opt-toolbar select{height:30px;padding:0 8px;border:1px solid var(--border);border-radius:5px;font-size:12.5px;background:#fff}',
    '.qca-opt-only{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#475569}',
    '.qca-opt-count{font-size:12.5px;color:#64748b}',
    '.qca-opt-table{min-width:920px}',
    /* 表达式列允许换行，否则 8 条长表达式会把表撑出弹窗（.data-table td 默认 nowrap） */
    '.qca-opt-table td{white-space:normal}',
    '.qca-opt-table td:nth-child(1),.qca-opt-table td:nth-child(2),.qca-opt-table td:nth-child(3),.qca-opt-table td:nth-child(6),.qca-opt-table td:nth-child(7){white-space:nowrap}',
    '.qca-opt-table td:nth-child(5){min-width:220px}',
    '.qca-opt-table th{white-space:nowrap}',
    '@media(max-width:1100px){.qca-kvgrid{grid-template-columns:1fr 1fr}.qca-opt-cfg,.qca-expr-pair{grid-template-columns:1fr}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qca-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);
})();
