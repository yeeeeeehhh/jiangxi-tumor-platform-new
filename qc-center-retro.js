/* ============================================================================
 * qc-center-retro.js — 数据质控中心 · 回溯验证与规则反哺（P16 / P17 / P18）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案》第七章：
 *   P16 回溯验证报告页（qcc-retro）
 *       选时间范围 + 适用规则 → QCC.runRetro 重跑 → 命中总数 / 字段分布条形图 /
 *       偏差明细（可展开看事件摘要与时间线）/ 反馈至规则库 / 导出 PDF·Excel。
 *   P17 规则优化建议列表（qcc-rules）
 *       记录人工建议、来源报告 / 事件与真实事中核验规则编号；提供回到原规则库的入口。
 *   P18 量化分析对比页（qcc-compare|<规则ID>）
 *       同一时间窗口内，按两个规则版本做确定性回放推导，并排柱状图对比
 *       错误率 / 完整率，底部「形成优化策略」沉淀进知识库（P07）。
 *
 * 业务口径：
 *   · 规则版本一律只增不覆盖（QCC.saveRule 已保证），页面只读 versions 数组；
 *   · 回溯命中的「字段」取壳里的 QCC.RETRO_FIELD，与事件详情里的字段名一致；
 *   · 回溯建议只关联事件中的 VR-* 事中规则编号、数据来源、报告与字段；建议单独留存在本地，
 *     由人工返回画像配置中的原规则库处理，不复制、覆盖或自动改写正式规则。
 *
 * 原型降级（无后端 / 无图表库 / 无 PDF 引擎）：
 *   · 图表全部用原生 SVG 手绘；
 *   · 「Excel」为带 UTF-8 BOM 的 CSV，「PDF」为浏览器打印另存为 PDF；
 *   · P18 没有真实回放引擎，指标按「规则表达式宽严 + 版本指纹」确定性推导，
 *     不用随机数，相同选择每次刷新结果一致，页面上明确标注推导口径。
 *
 * 不改 QCC 共享壳及其它 qc-center 模块；app.html 仅将入口显示名改为「规则优化建议」。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    if (window.console) console.warn('[qcc-retro] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  if (QCC.__retro) return;              /* 防重复加载：动作表挂全局，重复执行会互相覆盖 */
  QCC.__retro = true;

  var E = QCC.E;

  /* ---------------- 常量 ----------------
     表达式可插入字段：与壳 QCC.RETRO_FIELD / 规则种子里的字段名保持一致，
     只列原型能用到的采集字段，避免把不存在的字段名暴露给用户。 */
  var FIELD_TOKENS = [
    'diagDate', 'firstTreatDate', 'deathDate', 'vitalStatus', 'stage',
    'metastasis', 'grade', 'gradeCard', 'gradeReport', 'icd10', 'topoCodePrefix',
    'lastFu', 'followStatus', 'cutoff'
  ];

  /* 关联质控模板：方案 7.3 表单字段，取值与规则种子里的 tpl 对齐 */
  var TPLS = ['采集核验模板 A', '终末数据模板', '病理核对模板', '编码一致性模板', '随访时效模板'];

  /* 适用场景里的「数据类型」项：与种子规则 scenes 中出现的非科室项一致 */
  var SCENE_TYPES = ['诊疗过程', '肿瘤特征', '随访与结局'];

  /* 预置建议文案库：键 = 字段中文名（与 QCC.RETRO_FIELD 的取值一致）。
     明确不做 AI 自动生成：这里只是一份人工维护的文案映射，按命中字段查表，
     查不到就落到 __default。改文案直接改本对象，不依赖任何模型或后端。 */
  var FIELD_ADVICE = {
    '首次治疗日期': '建议补充 firstTreatDate IS NULL 分支：空值记录会让 firstTreatDate < diagDate 恒不成立而静默通过；同时在采集端把首次治疗日期设为必填。',
    '死亡日期': '死亡日期为空时序时校验会被绕过，建议改为先判死亡日期是否存在、再比对确诊日期，并在终末数据模板里把死亡日期随生存状态联动必填。',
    '生存状态': '「存活」存在「存活（带瘤）」「存活-随访中」等多种写法，建议统一为 LIKE "存活%" 并把生存状态收敛到字典枚举，减少状态判断漏命中。',
    '远处转移': '远处转移目前是自由文本（「无」「无远处转移」都有），建议统一枚举为「无 / 区域淋巴结 / 远处转移」三级，避免 LIKE "无%" 误伤。',
    '病理分级': '登记卡分级由报告医师转录，建议改为从病理系统直取 gradeReport，登记端只做核对，从源头消除 gradeCard 与 gradeReport 的双源不一致。',
    'ICD-10 编码': '建议按 ICD-10 前三位部位码与 ICD-O-3 拓扑码做双向校验，并限制形态码取值范围（如 8041/3），避免编码自由填写造成不可判。',
    '末次随访日期': '末次随访日期缺失时规则会静默通过，建议补充 IS NULL 分支并纳入随访时效告警，避免「没有随访也算合规」。',
    '随访状态': '失访判定依赖时间窗口，建议把窗口阈值（当前 30 天）配置化，并在状态变更时留痕，避免随访员误标后无法回溯。',
    '__default': '暂无可参考的回溯命中数据。建议先在 P16 生成一份覆盖该规则的报告，再回到这里按命中字段调整表达式。'
  };

  /* P16 页面状态 */
  var LS_SUGGESTIONS = 'jx.qcc.retro.rule-suggestions.v1';   /* 回溯反哺建议，与正式事中规则库分开保存 */
  var suggestionDraft = null;
  var suggestionModal = null;
  var RETRO = { from: '', to: '', scope: [] };
  var RETRO_PRESET_APPLIED = '';             /* P18 重跑报告带回的条件只应用一次 */
  var CUR_REPORT = '';                      /* 当前展示的报告 id（空 = 空态） */
  var REPORT_STALE = false;                 /* 范围变化后旧报告不得继续交付 */
  var RULE_F = {};                          /* P17 规则 / 模板查询 */
  var EXPANDED = {};                        /* 明细展开状态：eventId|ruleId → true */

  /* P18 每个规则各自的对比选择，避免切规则后选择被带走 */
  var CMP = {};
  var CMP_RULE_ID = '';

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }
  function go(id) {
    if (typeof window.navigateTo === 'function') { window.navigateTo(id); return; }
    try { location.hash = '#' + id; } catch (e) {}
  }
  function daysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return QCC.fmtDate(d);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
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
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function pct(v) { return v == null ? '—' : v.toFixed(1) + '%'; }

  function ruleLabel(r) {
    return r.id + ' · ' + r.name + (r.enabled === false ? '（停用）' : '');
  }
  function ruleOfLabel(label) {
    return String(label || '').split(' · ')[0];
  }
  function currentVersionNo(rule) {
    var cur = QCC.ruleCurrent(rule);
    return cur ? cur.no : 0;
  }

  /* ---------------- P16：回溯验证报告 ---------------- */

  function scopeOptions() {
    return QCC.db.rules.map(ruleLabel);
  }

  /* 报告主体：KPI + 字段分布条形图 + 偏差明细（含展开行） */
  function fieldBars(report) {
    var dist = QCC.retroFieldDist(report);
    if (!dist.length) return QCC.empty('本报告没有命中偏差');
    var max = dist.reduce(function (m, x) { return Math.max(m, x.count); }, 0) || 1;
    return '<div class="qcr-bars">' + dist.map(function (d) {
      var w = Math.max(2, Math.round(d.count / max * 100));
      return '<div class="qcr-bar-row">' +
        '<span class="qcr-bar-label">' + E(d.field) + '</span>' +
        '<span class="qcr-bar-track"><span class="qcr-bar-fill" style="width:' + w + '%"></span></span>' +
        '<span class="qcr-bar-count">' + d.count + '</span>' +
        '</div>';
    }).join('') + '</div>';
  }

  function detailRow(h, report, feedbackSeen) {
    var key = h.eventId + '|' + h.ruleId;
    var open = !!EXPANDED[key];
    var sourceEvent = QCC.findEvent(h.eventId);
    var hasVerifyRule = !!(sourceEvent && /^VR-/.test(String(sourceEvent.ruleCode || '')));
    var showFeedback = hasVerifyRule && !feedbackSeen[h.eventId];
    if (hasVerifyRule) feedbackSeen[h.eventId] = 1;
    var main = '<tr>' +
      '<td>' + E(hasVerifyRule ? (sourceEvent.ruleName || sourceEvent.summary || h.ruleName) : h.ruleName) + '</td>' +
      '<td><span class="qcc-tag">' + E(hasVerifyRule ? (sourceEvent.portraitFieldLabel || sourceEvent.portraitField || h.field || '—') : (h.field || '—')) + '</span></td>' +
      '<td><span class="qcc-op-link qcc-mono" data-qcc="qcrGoEvent" data-arg="' + E(h.eventId) + '">' +
        E(h.eventId) + '</span></td>' +
      '<td>' + E(h.patient || '—') + '</td>' +
      '<td>' + E(h.dept || '—') + '</td>' +
      '<td>' + QCC.sevBadge(h.severity) + '</td>' +
      '<td>' + QCC.statusBadge(h.status) + '</td>' +
      '<td class="qcc-mono">' + E(h.createdAt || '—') + '</td>' +
      '<td class="qcr-row-ops qcc-nowrap">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-qcc="qcrExpand" data-arg="' + E(key) + '">' +
          (open ? '收起' : '展开') + '</button> ' +
        (showFeedback ? '<button type="button" class="btn btn-ghost btn-xs" data-qcc="qcrFeedback" data-arg="' +
          E(h.eventId) + '">登记优化建议</button>' : '') +
      '</td></tr>';

    if (!open) return main;

    var ev = QCC.findEvent(h.eventId);
    var detail;
    if (!ev) {
      detail = '<div class="qcc-muted">事件 ' + E(h.eventId) + ' 已不存在，无法展开更多信息。</div>';
    } else {
      var tl = (ev.timeline || []).slice().sort(function (a, b) { return a.t < b.t ? 1 : -1; }).slice(0, 4);
      detail = '<div class="qcr-detail">' +
        '<div class="qcr-detail-sum"><b>摘要：</b>' + E(ev.description || ev.summary || '—') +
          '<span class="qcc-muted">（来源：' + E(ev.source || '—') + '）</span></div>' +
        '<div class="qcr-detail-tl">' + tl.map(function (n) {
          return '<div class="qcr-tl-line">' +
            '<span class="qcr-tl-time">' + E(n.t) + '</span>' +
            '<b>' + E(n.type) + '</b>' +
            '<span class="qcc-muted">' + E(n.by || '—') + '</span>' +
            (n.note ? '<span>· ' + E(n.note) + '</span>' : '') +
            '</div>';
        }).join('') + '</div>' +
        '<div class="qcc-muted">时间线仅显示最近 4 个节点；完整流转请进入事件详情。</div>' +
        '</div>';
    }
    return main + '<tr class="qcr-detail-row"><td colspan="9">' + detail + '</td></tr>';
  }

  function reportBody(report) {
    var fields = {}, depts = {}, rules = {};
    report.hits.forEach(function (h) {
      fields[h.field] = 1;
      if (h.dept) depts[h.dept] = 1;
      rules[h.ruleId] = 1;
    });

    var kpis =
      '<div class="qcc-kpi"><div class="qcc-kpi-label">命中偏差总数</div>' +
        '<div class="qcc-kpi-value">' + report.total + '</div>' +
        '<div class="qcc-kpi-sub">规则 ' + Object.keys(rules).length + ' 条 · 事件去重后 ' +
          uniqueEvents(report).length + ' 件</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">涉及字段</div>' +
        '<div class="qcc-kpi-value">' + Object.keys(fields).length + '</div>' +
        '<div class="qcc-kpi-sub">按字段统计命中次数，见左侧分布图</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">涉及科室</div>' +
        '<div class="qcc-kpi-value">' + Object.keys(depts).length + '</div>' +
        '<div class="qcc-kpi-sub">按事件责任科室归集</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">回放区间</div>' +
        '<div class="qcc-kpi-value" style="font-size:15px">' + E(report.from || '不限') + ' ~ ' + E(report.to) + '</div>' +
        '<div class="qcc-kpi-sub">生成人：' + E(report.by || '—') + '</div></div>';

    var table;
    var feedbackSeen = {};
    if (!report.hits.length) {
      table = QCC.empty('该区间内没有规则命中，可放宽时间范围或调整规则范围后重试');
    } else {
      table = '<div class="table-wrap"><table class="data-table qcr-detail-table" style="min-width:1180px">' +
        '<thead><tr><th>规则名称</th><th>字段</th><th>事件编号</th><th>患者</th><th>科室</th>' +
        '<th>严重程度</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead><tbody>' +
        report.hits.map(function (h) { return detailRow(h, report, feedbackSeen); }).join('') +
        '</tbody></table></div>';
    }

    var governance = QCC.panel('规则优化流程',
      '<div class="qcc-hint"><b>反馈偏差</b>（规则、事件、字段） → <b>调整规则</b>（表达式、场景、模板） → ' +
        '<b>保存新版本</b> → <b>重跑回溯</b>并对比效果。反馈说明会写入版本历史，规则不会自动改写。</div>');

    return '<div class="qcc-kpis">' + kpis + '</div>' +
      governance +
      QCC.panel('涉及字段分布', fieldBars(report),
        '<span class="qcc-muted qcr-panel-note">按命中次数降序</span>') +
      QCC.panel('偏差明细（' + report.hits.length + ' 条）', table,
        '<span class="qcc-muted qcr-panel-note">点击「展开」查看事件摘要与时间线</span>');
  }

  function uniqueEvents(report) {
    var seen = {}, out = [];
    report.hits.forEach(function (h) {
      if (!seen[h.eventId]) { seen[h.eventId] = 1; out.push(h.eventId); }
    });
    return out;
  }

  function renderRetro() {
    /* 终末任务页带入的回溯范围；返回时回到来源页，不要求用户重录 */
    var flowPreset = null;
    try { flowPreset = JSON.parse(QCC.store.get('jx.qcc.retro.preset.v1') || 'null'); } catch (e) {}
    if (flowPreset && flowPreset.presetId && flowPreset.presetId !== RETRO_PRESET_APPLIED) {
      if (flowPreset.from) RETRO.from = flowPreset.from;
      if (flowPreset.to) RETRO.to = flowPreset.to;
      if (flowPreset.ruleId) {
        RETRO.scope = QCC.db.rules.filter(function (r) { return r.id === flowPreset.ruleId; }).map(ruleLabel);
      }
      RETRO_PRESET_APPLIED = flowPreset.presetId;
    } else {
      if (flowPreset && flowPreset.from && !RETRO.from) RETRO.from = flowPreset.from;
      if (flowPreset && flowPreset.to && !RETRO.to) RETRO.to = flowPreset.to;
    }
    if (!RETRO.from) { RETRO.from = daysAgo(29); RETRO.to = QCC.today(); }
    /* 首次进入时沿用最近一次报告；没有报告则给空态，不自动生成假数据 */
    if (!CUR_REPORT && QCC.db.reports.length) CUR_REPORT = QCC.db.reports[0].id;
    var report = CUR_REPORT ? QCC.findReport(CUR_REPORT) : null;
    if (!report && CUR_REPORT) CUR_REPORT = '';

    var last = report
      ? '<div class="qcr-last">最近一次回溯报告：<b class="qcc-mono">' + E(report.id) + '</b>' +
        '<span>生成于 ' + E(report.createdAt) + '</span>' +
        '<span>命中 ' + report.total + ' 条</span>' +
        '<span class="qcc-muted">生成人 ' + E(report.by || '—') + '</span></div>'
      : '';

    var bar = QCC.filterBar([
      { id: 'rrFrom', label: '回溯起始日', type: 'date', value: RETRO.from, onchange: 'QCC.qcrPickDate()' },
      { id: 'rrTo', label: '回溯截止日', type: 'date', value: RETRO.to, onchange: 'QCC.qcrPickDate()' },
      {
        id: 'rrScope', label: '适用规则', type: 'multi',
        options: scopeOptions(), value: RETRO.scope, onchange: 'QCC.qcrScopeChange(this)'
      }
    ], {
      actions: '<button type="button" class="btn btn-primary btn-sm" data-qcc="qcrGen">生成报告</button>'
    });

    var stale = report && REPORT_STALE ? QCC.alert('范围已变化；生成新报告后才能继续交付与反馈', 'info') : '';
    var body = last + bar + stale + (report
      ? reportBody(report)
      : QCC.panel('回溯报告', QCC.empty('尚未生成回溯报告。选择时间范围与适用规则后，点击「生成报告」。')));

    return QCC.page({
      id: 'qcc-retro',
      title: '回溯验证报告',
      actions: (report
          ? '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrExport"' + (REPORT_STALE ? ' disabled' : '') + '>导出报告</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrGoArchive"' + (REPORT_STALE ? ' disabled' : '') + '>归档交付</button>'
          : ''),
      body: body
    });
  }

  /* ---------------- P17：规则配置后台 ---------------- */

  /* 修正记录按事件字段归入规则，供修正日志的规则关联复用。 */
  var AI_FIELD_RULE = [
    { rid: 'RULE-01', keys: ['首次治疗日期', '首次治疗'] },
    { rid: 'RULE-02', keys: ['死亡日期'] },
    { rid: 'RULE-03', keys: ['生存状态'] },
    { rid: 'RULE-04', keys: ['远处转移', '分期'] },
    { rid: 'RULE-05', keys: ['病理分级', '病理类型'] },
    { rid: 'RULE-06', keys: ['ICD-10', 'ICD-O-3', '形态码', '编码'] },
    { rid: 'RULE-07', keys: ['末次随访日期', '末次随访'] },
    { rid: 'RULE-08', keys: ['随访状态'] }
  ];

  function aiText(v) { return String(v == null ? '' : v); }

  /* 一条修正记录归到哪条规则：先看事件画像字段，再退到修正原因文本 */
  QCC.aiRuleOfCorrection = function (corr) {
    if (!corr) return '';
    var ev = QCC.findEvent(corr.eventId) || {};
    var fields = [aiText(ev.portraitField), aiText(ev.portraitFieldLabel)];
    var i, j, r;
    for (i = 0; i < fields.length; i++) {
      if (!fields[i]) continue;
      for (j = 0; j < AI_FIELD_RULE.length; j++) {
        r = AI_FIELD_RULE[j];
        for (var k = 0; k < r.keys.length; k++) if (fields[i].indexOf(r.keys[k]) >= 0) return r.rid;
      }
    }
    var hay = [aiText(ev.summary), aiText(corr.reason), aiText(corr.before), aiText(corr.after)].join(' ');
    for (j = 0; j < AI_FIELD_RULE.length; j++) {
      r = AI_FIELD_RULE[j];
      for (var m = 0; m < r.keys.length; m++) if (hay.indexOf(r.keys[m]) >= 0) return r.rid;
    }
    return '';
  };

  var ruleModal = null;

  function openRuleForm(ruleId, feedback) {
    var rule = ruleId ? QCC.findRule(ruleId) : null;
    var isNew = !rule;
    var cur = rule ? QCC.ruleCurrent(rule) : null;
    var scenes = rule ? (rule.scenes || []) : [];

    /* 反馈预填：把「哪条报告 / 哪个事件 / 哪个字段」写进版本说明，改不改表达式由人判断 */
    var noteVal = '';
    if (feedback) {
      noteVal = '回溯反馈：报告 ' + (feedback.reportId || '—') +
        '；事件 ' + (feedback.eventId || '—') +
        '；字段「' + (feedback.field || '—') + '」命中偏差。请核对后填写本次调整原因。';
    }

    var fieldBtns = FIELD_TOKENS.map(function (f) {
      return '<button type="button" class="qcr-fbtn" data-qcc="qcrInsField" data-arg="' + E(f) + '">' + E(f) + '</button>';
    }).join('');

    var form =
      '<div class="qcc-form-grid">' +
        QCC.field({
          id: 'rrName', label: '规则名称', required: true, wide: true,
          value: rule ? rule.name : '', placeholder: '如：首次治疗早于确诊日期'
        }) +
        '<div class="form-group qcc-field qcc-field-wide" data-field="rrExpr">' +
          '<label for="rrExpr"><span class="qcc-req">*</span>规则表达式</label>' +
          '<div class="qcr-fields"><span class="qcc-muted qcr-fields-tip">插入字段：</span>' + fieldBtns + '</div>' +
          '<textarea id="rrExpr" class="qcr-code" spellcheck="false" placeholder="如：firstTreatDate < diagDate">' +
            E(rule ? rule.expr : '') + '</textarea>' +
          '<div class="qcc-hint">表达式为可读的「字段 运算符 值」形式；点击上方字段按钮插入到光标处。</div>' +
          '<div class="field-error"></div>' +
        '</div>' +
        '<div class="form-group qcc-field" data-field="rrScenes">' +
          '<label>适用场景</label>' +
          QCC.multiSelect('rrScenes', '适用场景', QCC.DEPTS.concat(SCENE_TYPES), scenes,
            'QCC.qcrSceneSync()') +
          '<div class="qcc-hint">可选科室与数据类型，多选；留空表示不限场景。</div>' +
        '</div>' +
        QCC.field({
          id: 'rrTpl', label: '关联质控模板', type: 'select',
          options: TPLS, value: rule ? rule.tpl : TPLS[0], placeholder: '请选择模板'
        }) +
        QCC.field({
          id: 'rrEff', label: '生效日期', type: 'date',
          value: rule ? (rule.effectiveAt || QCC.today()) : QCC.today(),
          hint: '默认当天，可设为未来日期；停用 / 启用由列表单独控制'
        }) +
        QCC.field({
          id: 'rrNote', label: '本次调整说明', wide: true, value: noteVal,
          placeholder: '如：补充空值分支 / 收紧时间窗口',
          hint: '会写入版本历史，便于回溯每一次调整的原因'
        }) +
      '</div>';

    var body = form;

    ruleModal = QCC.modal({
      title: isNew ? '新增质控规则' : ('编辑规则 · ' + rule.name + (cur ? '（当前 v' + cur.no + '）' : '')),
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrSave" data-arg="' +
          E(rule ? rule.id : 'new') + '">保存</button>',
      onClose: function () { ruleModal = null; }
    });

    if (feedback && feedback.field) {
      QCC.toast('已打开规则编辑，反馈字段：' + feedback.field);
    }
  }

  function openHistory(ruleId) {
    var rule = QCC.findRule(ruleId);
    if (!rule) { QCC.toast('规则不存在', 'error'); return; }
    var vers = (rule.versions || []).slice().sort(function (a, b) { return b.no - a.no; });
    var prevMap = {};
    (rule.versions || []).forEach(function (v, i, arr) {
      prevMap[v.no] = i > 0 ? arr[i - 1].expr : '';
    });

    var tl = vers.map(function (v, i) {
      var prev = prevMap[v.no];
      var diff = prev ? diffHtml(prev, v.expr) : '<span class="qcr-diff-same">' + E(v.expr) + '</span>';
      return '<div class="qcc-tl-item' + (i === 0 ? ' is-latest' : '') + '">' +
        '<span class="qcc-tl-dot' + (i === 0 ? ' success' : '') + '">●</span>' +
        '<div class="qcc-tl-body">' +
          '<div class="qcc-tl-head"><b>v' + v.no + '</b>' +
            '<span class="qcc-tl-time">' + E(v.at || '—') + '</span>' +
            (i === 0 ? '<span class="qcc-tag is-active">当前版本</span>' : '') + '</div>' +
          (v.note ? '<div class="qcc-tl-note">' + E(v.note) + '</div>' : '') +
          '<div class="qcc-tl-meta">修改人：' + E(v.by || '—') + '</div>' +
          '<div class="qcc-diff-table qcr-diffbox">' + diff + '</div>' +
        '</div></div>';
    }).join('');

    QCC.modal({
      title: '版本历史 · ' + rule.name,
      wide: true,
      body: '<div class="qcc-muted qcr-modal-note">共 ' + vers.length + ' 个版本，历史版本只增不覆盖；' +
        '红色删除线为本版删去的片段，绿色为本版新增片段。</div>' +
        '<div class="qcc-timeline">' + tl + '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrCompare" data-arg="' + E(rule.id) + '">查看优化效果</button>'
    });
  }

  function ruleFilters() {
    return QCC.filterBar([
      { id: 'rulefName', label: '名称 / 编号 / 版本', value: RULE_F.name, onchange: 'QCC.qcrRuleFilter(this)' },
      { id: 'rulefScene', label: '适用场景', value: RULE_F.scene, onchange: 'QCC.qcrRuleFilter(this)' },
      { id: 'rulefTpl', label: '模板', value: RULE_F.tpl, onchange: 'QCC.qcrRuleFilter(this)' },
      { id: 'rulefEnabled', label: '状态', type: 'select', options: ['启用', '停用'], value: RULE_F.enabled, onchange: 'QCC.qcrRuleFilter(this)' }
    ], { actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrRuleFilterReset">重置</button>' });
  }

  function suggestionList() {
    try {
      var rows = JSON.parse(QCC.store.get(LS_SUGGESTIONS) || '[]');
      return Array.isArray(rows) ? rows : [];
    } catch (e) { return []; }
  }

  function showSuggestion(id) {
    var item = suggestionList().filter(function (x) { return x.id === id; })[0];
    if (!item) { QCC.toast('优化建议不存在或已清理', 'error'); return; }
    QCC.modal({
      title: '优化建议 · ' + item.ruleCode,
      wide: true,
      body: '<div class="qcr-suggestion-detail">' +
        '<p><b>事中核验规则：</b>' + E(item.ruleName || item.ruleCode) + '（' + E(item.ruleCode) + '）</p>' +
        '<p><b>来源：</b>报告 ' + E(item.reportId || '—') + '（' + E(item.reportFrom || '—') + ' 至 ' + E(item.reportTo || '—') + '） · 事件 ' + E(item.eventId || '—') +
          ' · ' + E(item.field || '—') + '</p>' +
        '<p><b>数据来源：</b>' + E(item.eventSource || '—') +
          (item.recordId ? ' · 记录 ' + E(item.recordId) : '') + '</p>' +
        '<p><b>命中依据：</b>' + E(item.evidence || '—') + '</p>' +
        '<p><b>人工建议：</b><span class="qcr-suggestion-text">' + E(item.proposal || '—') + '</span></p>' +
        '<p class="qcc-muted">登记于 ' + E(item.createdAt || '—') + '</p>' +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrOpenVerifyRules">查看事中核验规则库</button>'
    });
  }

  function renderRules() {
    var suggestions = suggestionList();
    var rows = suggestions.map(function (item) {
      return '<tr>' +
        '<td><b>' + E(item.ruleName || item.ruleCode) + '</b><div class="qcc-muted qcc-mono">' + E(item.ruleCode) + '</div></td>' +
        '<td>报告 ' + E(item.reportId || '—') + '<div class="qcc-muted qcc-mono">事件 ' + E(item.eventId || '—') + '</div></td>' +
        '<td>' + E(item.field || '—') + '</td>' +
        '<td class="qcr-suggestion-text">' + E(item.proposal || '—') + '</td>' +
        '<td class="qcc-nowrap">' + E(item.createdAt || '—') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-xs" data-qcc="qcrSuggestionView" data-arg="' + E(item.id) + '">查看</button></td>' +
      '</tr>';
    }).join('');
    if (!rows) rows = '<tr><td colspan="6"><div class="qcc-empty">暂无优化建议。请从回溯报告的事中核验规则命中记录登记。</div></td></tr>';
    var body = QCC.panel('建议记录（' + suggestions.length + ' 条）',
      '<div class="table-wrap"><table class="data-table qcr-suggestion-table" style="min-width:900px">' +
        '<thead><tr><th>事中核验规则</th><th>来源报告 / 事件</th><th>字段</th><th>人工建议</th><th>登记时间</th><th>详情</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
      '<span class="qcc-muted qcr-panel-note">建议单独留痕；此处不会修改事中核验规则</span>');
    return QCC.page({
      id: 'qcc-rules', title: '规则优化建议',
      sub: '根据回溯命中登记线索；确认后由授权人员回到画像配置中的原规则库维护。',
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrOpenRetro">查看回溯报告</button> ' +
        '<button type="button" class="btn btn-primary btn-sm" data-qcc="qcrOpenVerifyRules">查看事中核验规则库</button>',
      body: body
    });
  }

  function openSuggestionForm(item) {
    suggestionDraft = item;
    suggestionModal = QCC.modal({
      title: '登记规则优化建议',
      wide: true,
      body: '<div class="qcr-suggestion-detail">' +
        '<p><b>事中核验规则：</b>' + E(item.ruleName) + '（' + E(item.ruleCode) + '）</p>' +
        '<p><b>来源：</b>报告 ' + E(item.reportId || '—') + '（' + E(item.reportFrom || '—') + ' 至 ' + E(item.reportTo || '—') + '） · 事件 ' + E(item.eventId) + ' · ' + E(item.field || '—') + '</p>' +
        '<p><b>数据来源：</b>' + E(item.eventSource || '—') +
          (item.recordId ? ' · 记录 ' + E(item.recordId) : '') + '</p>' +
        '<p><b>命中依据：</b>' + E(item.evidence || '—') + '</p>' +
        '<label class="qcr-suggestion-label" for="qcrSuggestionText">人工建议</label>' +
        '<textarea id="qcrSuggestionText" class="qcr-suggestion-input" placeholder="填写建议调整的规则条件或适用范围"></textarea>' +
        '<div class="qcc-muted">建议只保存在回溯记录中，保存后可返回原事中核验规则库处理。</div>' +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrSuggestionSave">保存建议</button>',
      onClose: function () { suggestionDraft = null; suggestionModal = null; }
    });
  }


  /* ---------------- 极简 diff ----------------
     词级 LCS（标识符 / 数字 / 标点 / 空白各算一个 token）：
     表达式通常几十个字符，这个粒度既能标出「lastFu IS NULL 被删」「90 改成 30」，
     又不会把一个字段名拆成七八个高亮片段。未匹配的旧片段 <del>、新片段 <ins>，
     相邻同类片段合并后再输出（空白 token 原样保留，表达式可读性不丢失）。 */
  function tokenize(s) {
    s = String(s == null ? '' : s);
    /* 标识符 / 数字各自是一个 token，标点与空白再逐字切：
       这样「90 → 30」标成删除 90、新增 30，而不是删「9」留「0」。 */
    var m = s.match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|\s+|[\s\S]/g);
    return m || [];
  }
  function lcsOps(a, b) {
    var n = a.length, m = b.length;
    var dp = [];
    for (var i = 0; i <= n; i++) {
      var row = [];
      for (var j = 0; j <= m; j++) row.push(0);
      dp.push(row);
    }
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var out = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push({ t: 'same', v: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', v: a[i] }); i++; }
      else { out.push({ t: 'ins', v: b[j] }); j++; }
    }
    while (i < n) out.push({ t: 'del', v: a[i++] });
    while (j < m) out.push({ t: 'ins', v: b[j++] });
    return out;
  }
  function diffHtml(oldExpr, newExpr) {
    var ops = lcsOps(tokenize(oldExpr), tokenize(newExpr));
    /* 相邻同类合并，减少标签数量 */
    var merged = [];
    ops.forEach(function (o) {
      var last = merged[merged.length - 1];
      if (last && last.t === o.t) last.v += o.v;
      else merged.push({ t: o.t, v: o.v });
    });
    return merged.map(function (o) {
      if (o.t === 'del') return '<del>' + E(o.v) + '</del>';
      if (o.t === 'ins') return '<ins>' + E(o.v) + '</ins>';
      return '<span class="qcc-diff-same">' + E(o.v) + '</span>';
    }).join('');
  }

  /* ---------------- P18：量化分析对比 ----------------
     确定性推导（不使用 Math.random）：
       1) baseHits：用 QCC.runRetro 在当前规则、当前窗口下的已有命中数作为唯一基准；
          临时报告取完立即移除，避免污染 P16 列表。
       2) 错误率 = 命中数 / 窗口内事件数；完整率 = (窗口内事件数 - 命中数) / 窗口内事件数。
       3) 不解析规则表达式、不按版本宽严造系数、不加演示下限；无可比样本时显示
          「暂无可评估数据」。页面标注样例推导、口径待确认。 */
  /* 两版表达式完全相同时（规则只改了名称 / 模板 / 生效日期，或 v1 即当前版本），
     宽严比恒为 1，任何「错误率下降」都是编出来的。此时对比页直接给「无表达式变更」，
     不做指标推导——这比给一个好看的差值更诚实。 */
  function sameExpr(vA, vB) {
    return String(vA && vA.expr || '').replace(/\s+/g, ' ').trim() ===
      String(vB && vB.expr || '').replace(/\s+/g, ' ').trim();
  }
  function eventsInWindow(from, to) {
    var f = QCC.parseTime(from), t = QCC.parseTime(to);
    if (!f || !t) return [];
    var end = new Date(t.getTime() + 86400000);
    return QCC.db.events.filter(function (e) {
      var d = QCC.parseTime(e.createdAt);
      return !!d && d >= f && d < end;
    });
  }
  function baseHits(ruleId, from, to) {
    /* 基准命中借用壳的 runRetro。它会写一条临时报告并递增 RR 序号，
       这里把序号也一起还原，避免打开对比页一次就把 P16 的报告编号往后顶一格。 */
    var seqBefore = QCC.db.seq && QCC.db.seq.RR;
    var rep = QCC.runRetro({ from: from, to: to, ruleIds: [ruleId] });
    var total = rep.total;
    QCC.db.reports = QCC.db.reports.filter(function (r) { return r.id !== rep.id; });
    QCC.db.seq = QCC.db.seq || {};
    if (seqBefore == null) delete QCC.db.seq.RR;
    else QCC.db.seq.RR = seqBefore;
    QCC.save();
    return total;
  }
  function metricsFor(ver, cur, rule, list, base, floorOk) {
    var N = list.length;
    /* 只使用当前窗口内已有回溯命中与事件数，不按表达式宽严造系数、不加演示下限。
       没有可比样本时由页面显示「暂无可评估数据」。 */
    var hits = N ? Math.min(N, Math.max(0, base)) : 0;
    return {
      hits: hits,
      err: N ? hits / N * 100 : null,
      comp: N ? (N - hits) / N * 100 : null,
      numerator: hits,
      denominator: N,
      source: '同范围已有回溯记录 · 样例推导'
    };
  }
  function deltaOf(before, after, kind) {
    if (before == null || after == null) return { text: '—', cls: 'is-flat' };
    var d = after - before;
    if (Math.abs(d) < 0.05) return { text: '持平', cls: 'is-flat' };
    var better = kind === 'err' ? d < 0 : d > 0;
    var verb;
    if (kind === 'err') verb = d < 0 ? '下降' : '上升';
    else verb = d > 0 ? '提升' : '下降';
    return { text: verb + ' ' + Math.abs(d).toFixed(1) + ' 个百分点', cls: better ? 'is-good' : 'is-bad' };
  }

  function cmpChart(rows) {
    var W = 720, H = 300, PL = 52, PR = 20, PT = 26, PB = 64;
    var iw = W - PL - PR, ih = H - PT - PB;
    function Y(v) { return PT + ih - ih * v / 100; }
    var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="规则优化前后错误率与完整率对比柱状图" preserveAspectRatio="xMidYMid meet">'];
    for (var t = 0; t <= 100; t += 20) {
      parts.push('<line x1="' + PL + '" y1="' + Y(t) + '" x2="' + (PL + iw) + '" y2="' + Y(t) + '" stroke="#eef2f7" stroke-width="1"/>');
      parts.push('<text x="' + (PL - 8) + '" y="' + (Y(t) + 3.5) + '" text-anchor="end" class="qcr-axis">' + t + '%</text>');
    }
    parts.push('<line x1="' + PL + '" y1="' + Y(0) + '" x2="' + (PL + iw) + '" y2="' + Y(0) + '" stroke="#cbd5e1" stroke-width="1"/>');
    parts.push('<line x1="' + PL + '" y1="' + PT + '" x2="' + PL + '" y2="' + Y(0) + '" stroke="#cbd5e1" stroke-width="1"/>');

    var groupW = iw / Math.max(1, rows.length);
    var bw = Math.min(64, groupW * 0.24);
    rows.forEach(function (r, i) {
      var cx = PL + groupW * (i + 0.5);
      var xa = cx - bw - 6, xb = cx + 6;
      var va = r.a == null ? 0 : r.a, vb = r.b == null ? 0 : r.b;
      parts.push('<rect x="' + xa + '" y="' + Y(va) + '" width="' + bw + '" height="' + (Y(0) - Y(va)) + '" fill="#b9c6d6"/>');
      parts.push('<rect x="' + xb + '" y="' + Y(vb) + '" width="' + bw + '" height="' + (Y(0) - Y(vb)) + '" fill="#3d5a80"/>');
      parts.push('<text x="' + (xa + bw / 2) + '" y="' + (Y(va) - 6) + '" text-anchor="middle" class="qcr-bar-val">' + pct(r.a) + '</text>');
      parts.push('<text x="' + (xb + bw / 2) + '" y="' + (Y(vb) - 6) + '" text-anchor="middle" class="qcr-bar-val">' + pct(r.b) + '</text>');
      parts.push('<text x="' + cx + '" y="' + (H - 34) + '" text-anchor="middle" class="qcr-cat">' + E(r.label) + '</text>');
    });
    parts.push('</svg>');
    return parts.join('');
  }

  /* 环比差值：一律按「百分点」表述，改善绿、恶化红、无变化灰 */
  function cmpTable(rows) {
    return '<table class="qcc-diff-table qcr-cmp-table"><thead><tr>' +
      '<th>指标</th><th>优化前</th><th>优化后</th><th>差值</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr class="is-changed"><td>' + E(r.label) + '</td>' +
          '<td class="qcc-mono">' + pct(r.a) + '</td>' +
          '<td class="qcc-mono">' + pct(r.b) + '</td>' +
          '<td class="qcc-mono ' + r.delta.cls + '">' + E(r.delta.text) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  var kbModal = null;

  function renderCompare(pageId) {
    var ruleId = String(pageId).slice('qcc-compare|'.length);
    CMP_RULE_ID = ruleId;
    var rule = QCC.findRule(ruleId);
    if (!rule) {
      return QCC.page({
        id: pageId, title: '量化分析对比',
        actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrBackRules">返回规则配置</button>',
        body: QCC.empty('规则不存在或已被移除')
      });
    }

    var vers = (rule.versions || []).slice().sort(function (a, b) { return a.no - b.no; });
    var cur = QCC.ruleCurrent(rule);
    var st = CMP[rule.id];
    if (!st) {
      /* 默认「优化前 = 初始版本，优化后 = 当前版本」：方案 7.4 要的是调整前后对比，
         相邻两版常常只是措辞微调，看点不如下限到当前版本明显。 */
      st = {
        b: cur ? cur.no : (vers.length ? vers[vers.length - 1].no : 0),
        a: vers.length ? vers[0].no : (cur ? cur.no : 0),
        from: daysAgo(89),
        to: QCC.today()
      };
      CMP[rule.id] = st;
    }
    var vA = QCC.ruleVersion(rule, st.a) || vers[0];
    var vB = QCC.ruleVersion(rule, st.b) || cur;
    if (!vA || !vB) {
      return QCC.page({
        id: pageId, title: '量化分析对比',
        actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrBackRules">返回规则配置</button>',
        body: QCC.empty('该规则没有可比较的版本')
      });
    }

    var list = eventsInWindow(st.from, st.to);
    var noChange = sameExpr(vA, vB);
    var base = rule.enabled === false ? 0 : baseHits(rule.id, st.from, st.to);
    var floorOk = rule.enabled !== false;
    var mA = metricsFor(vA, cur, rule, list, base, floorOk);
    var mB = metricsFor(vB, cur, rule, list, base, floorOk);

    var rows = [
      { label: '错误率', a: mA.err, b: mB.err, delta: deltaOf(mA.err, mB.err, 'err') },
      { label: '完整率', a: mA.comp, b: mB.comp, delta: deltaOf(mA.comp, mB.comp, 'comp') }
    ];
    if (noChange) {
      /* 表达式相同 → 两个版本的回放结果必然一致，不做任何差值包装 */
      rows = [{ label: '错误率', a: mA.err, b: mB.err, delta: { text: '表达式相同', cls: 'is-flat' } },
              { label: '完整率', a: mA.comp, b: mB.comp, delta: { text: '表达式相同', cls: 'is-flat' } }];
    }

    var bar = QCC.filterBar([
      {
        id: 'cmpA', label: '优化前版本', type: 'select',
        options: vers.map(function (v) { return { value: v.no, label: 'v' + v.no + ' · ' + String(v.at || '').slice(0, 10) }; }),
        value: st.a, onchange: 'QCC.qcrCmpChange()'
      },
      {
        id: 'cmpB', label: '优化后版本', type: 'select',
        options: vers.map(function (v) { return { value: v.no, label: 'v' + v.no + ' · ' + String(v.at || '').slice(0, 10) }; }),
        value: st.b, onchange: 'QCC.qcrCmpChange()'
      },
      { id: 'cmpFrom', label: '对比起始日', type: 'date', value: st.from, onchange: 'QCC.qcrCmpChange()' },
      { id: 'cmpTo', label: '对比截止日', type: 'date', value: st.to, onchange: 'QCC.qcrCmpChange()' }
    ], { actions: '<span class="qcc-muted qcc-mono qcr-scope-id">' + E(rule.id) + '</span>' });

    var alerts = '';
    if (noChange) {
      /* 表达式相同是硬阻断：先给结论，再解释推导口径，避免用户盯着 0 差值找原因 */
      alerts += QCC.alert('所选两个版本的表达式完全相同（可能只调整了名称 / 模板 / 生效日期），' +
        '不存在可比较的宽严差异，因此不做指标推导。请选择表达式不同的两个版本。', 'danger');
    } else {
      alerts += QCC.alert('同范围、前后版本仅使用已有回溯记录计算；分子为命中数、分母为窗口内事件数。' +
        '样例推导，不作正式统计口径。规则表达式不真解析，不宣称真实规则引擎执行。', 'info');
    }
    if (rule.enabled === false) {
      alerts += QCC.alert('该规则当前为停用状态，回溯不参与命中（命中数按 0 计），以下指标仅反映窗口内事件的完整率。', 'danger');
    }
    if (!list.length || !base) {
      alerts += QCC.alert('暂无可评估数据：当前窗口没有可比较的回溯命中记录。', 'info');
    }

    var legend = '<span class="qcc-muted qcr-panel-note qcr-legend">' +
      '<i class="qcr-lg qcr-lg-a"></i>优化前 v' + vA.no + '　' +
      '<i class="qcr-lg qcr-lg-b"></i>优化后 v' + vB.no + '</span>';

    var deltaCards = '<div class="qcr-deltas">' + rows.map(function (r) {
      return '<div class="qcr-delta-card">' +
        '<div class="qcc-kpi-label">' + E(r.label) + '</div>' +
        '<div class="qcr-delta-val ' + r.delta.cls + '">' + E(r.delta.text) + '</div>' +
        '<div class="qcr-delta-sub">优化前 ' + pct(r.a) + ' → 优化后 ' + pct(r.b) + '</div>' +
        '</div>';
    }).join('') + '</div>';

    var body = alerts + bar +
      '<div class="qcc-kpis qcr-cmp-kpis">' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">窗口内事件数</div>' +
          '<div class="qcc-kpi-value">' + list.length + '</div><div class="qcc-kpi-sub">分母，两个版本共用</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">优化前命中</div>' +
          '<div class="qcc-kpi-value">' + mA.hits.toFixed(1) + '</div><div class="qcc-kpi-sub">v' + vA.no + '</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">优化后命中</div>' +
          '<div class="qcc-kpi-value">' + mB.hits.toFixed(1) + '</div><div class="qcc-kpi-sub">v' + vB.no + '</div></div>' +
        '<div class="qcc-kpi"><div class="qcc-kpi-label">可比样本</div>' +
          '<div class="qcc-kpi-value">' + (base ? '有' : '暂无可评估数据') + '</div>' +
          '<div class="qcc-kpi-sub">分母 ' + list.length + ' · 命中 ' + base + '</div></div>' +
      '</div>' +
      QCC.panel('错误率 / 完整率 对比', list.length ? cmpChart(rows) : QCC.empty('窗口内无事件'), legend) +
      deltaCards +
      QCC.panel('指标明细', cmpTable(rows) +
        '<div class="qcc-hint">分子 / 分母：' + mA.numerator + ' / ' + mA.denominator +
        '；来源：' + E(mA.source) + '；口径待确认</div>') +
      QCC.panel('策略复用与体系改进', (function () {
        var refs = (QCC.db.kb || []).filter(function (k) {
          return (k.tags || []).indexOf('规则优化') >= 0 && String(k.problem || '').indexOf(rule.id) >= 0;
        }).map(function (k) { return k.id + ' · ' + k.createdAt; });
        return (refs.length
          ? '<div class="qcc-tagbar">' + refs.map(function (x) { return '<span class="qcc-tag">' + E(x) + '</span>'; }).join('') + '</div>'
          : '<div class="qcc-hint">暂无可复制策略</div>') +
          '<div class="qcc-hint">策略沉淀在现有知识库；下一轮或重跑报告可引用，系统不自动套用。</div>';
      })()) +
      '<div class="qcr-footbar">' +
        '<div class="qcc-muted qcr-note">规则「' + E(rule.name) + '」当前为 v' + (cur ? cur.no : 0) +
          '；对比区间 ' + E(st.from) + ' ~ ' + E(st.to) + '。' +
          '已有回溯记录 · 样例推导 · 口径待确认' +
          (noChange ? '；当前所选两版表达式一致，未做差值推导。' : '') + '</div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrRerunReport">重跑报告</button>' +
        (noChange
          ? '<button type="button" class="btn btn-primary btn-sm" disabled title="表达式相同，没有可沉淀的优化结论">形成优化策略</button>'
          : '<button type="button" class="btn btn-primary btn-sm" data-qcc="qcrKb">形成优化策略</button>') +
      '</div>';

    return QCC.page({
      id: pageId,
      title: '量化分析对比 · ' + rule.name,
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="qcrBackRules">返回规则配置</button>',
      body: body
    });
  }

  /* ---------------- 动作表 ---------------- */

  QCC.qcrPickDate = function () {
    var f = el('rrFrom'), t = el('rrTo');
    if (f) RETRO.from = f.value;
    if (t) RETRO.to = t.value;
    REPORT_STALE = !!CUR_REPORT;
    QCC.rerender();
  };
  QCC.qcrScopeChange = function (node) {
    if (!node) return;
    QCC.multiSync('rrScope');
    RETRO.scope = QCC.multiValue('rrScope');
    REPORT_STALE = !!CUR_REPORT;
    QCC.rerender();
  };
  QCC.qcrSceneSync = function () {
    QCC.multiSync('rrScenes');
  };

  QCC.actions.qcrGoArchive = function () {
    QCC.store.set('jx.qcc.archive.preset.v1', JSON.stringify({
      sourcePage: 'qcc-retro', returnPage: 'qcc-retro', reportId: CUR_REPORT
    }));
    go('qcc-archives');
  };

  QCC.actions.qcrGen = function () {
    var f = el('rrFrom'), t = el('rrTo');
    var from = f ? f.value : RETRO.from;
    var to = t ? t.value : RETRO.to;
    if (!from || !to) { QCC.toast('请选择完整的回溯时间范围', 'error'); return; }
    if (from > to) { QCC.toast('回溯起始日不能晚于截止日', 'error'); return; }
    RETRO.from = from; RETRO.to = to;

    var ids = RETRO.scope.length
      ? RETRO.scope.map(ruleOfLabel).filter(function (id) { return !!QCC.findRule(id); })
      : [];
    var report = QCC.runRetro({ from: from, to: to, ruleIds: ids });
    CUR_REPORT = report.id;
    REPORT_STALE = false;
    EXPANDED = {};
    QCC.rerender();
    QCC.toast('回溯报告已生成：命中偏差 ' + report.total + ' 条');
  };

  QCC.actions.qcrExpand = function (key) {
    if (!key) return;
    if (EXPANDED[key]) delete EXPANDED[key];
    else EXPANDED[key] = 1;
    QCC.rerender();
  };

  QCC.actions.qcrGoEvent = function (id) {
    if (id) go('qcc-event|' + id);
  };

  QCC.actions.qcrFeedback = function (eventId) {
    if (REPORT_STALE) { QCC.toast('范围已变化，请重新生成报告', 'error'); return; }
    var ev = QCC.findEvent(String(eventId || ''));
    if (!ev || !/^VR-/.test(String(ev.ruleCode || ''))) {
      QCC.toast('该偏差事件没有关联事中核验规则，无法登记反哺建议', 'error'); return;
    }
    var report = CUR_REPORT ? QCC.findReport(CUR_REPORT) : null;
    var hit = report && (report.hits || []).filter(function (x) { return x.eventId === ev.id; })[0];
    var ref = ev.recordRef || {};
    openSuggestionForm({
      ruleCode: ev.ruleCode,
      ruleName: ev.ruleName || ev.summary || ev.ruleCode,
      eventId: ev.id,
      field: ev.portraitFieldLabel || ev.portraitField || (hit && hit.field) || '—',
      eventSource: ev.source || ev.sourceModule || '—',
      recordId: ref.recordId || ref.cardNo || '',
      evidence: ev.description || ev.summary || (hit && hit.summary) || '—',
      reportId: report ? report.id : CUR_REPORT,
      reportFrom: report ? report.from : RETRO.from,
      reportTo: report ? report.to : RETRO.to,
      retroRuleId: hit ? hit.ruleId : '',
      createdAt: QCC.nowStr()
    });
  };
  QCC.actions.qcrSuggestionSave = function () {
    if (!suggestionDraft) return;
    var input = el('qcrSuggestionText');
    var proposal = input ? input.value.trim() : '';
    if (!proposal) { QCC.toast('请填写人工建议', 'error'); return; }
    var rows = suggestionList();
    var item = Object.assign({}, suggestionDraft, {
      id: 'RS-' + Date.now(), proposal: proposal
    });
    rows.unshift(item);
    if (!QCC.store.set(LS_SUGGESTIONS, JSON.stringify(rows))) {
      QCC.toast('建议未能保存，请检查本地存储空间', 'error'); return;
    }
    if (suggestionModal) suggestionModal.close();
    QCC.toast('优化建议已登记，事中规则未修改');
    QCC.rerender();
  };
  QCC.actions.qcrSuggestionView = function (id) { showSuggestion(id); };
  QCC.actions.qcrOpenRetro = function () { go('qcc-retro'); };
  QCC.actions.qcrOpenVerifyRules = function () {
    if (typeof window._spOpenVerifyRules === 'function') window._spOpenVerifyRules();
    else QCC.toast('无法定位画像配置中的事中核验规则库', 'error');
  };

  /* 导出：Excel 走 CSV + BOM；PDF 走浏览器打印（原型无 PDF 引擎） */
  var exportModal = null;

  QCC.actions.qcrExport = function () {
    if (REPORT_STALE) { QCC.toast('范围已变化，请重新生成报告', 'error'); return; }
    var report = CUR_REPORT ? QCC.findReport(CUR_REPORT) : null;
    if (!report) { QCC.toast('请先生成回溯报告', 'error'); return; }
    exportModal = QCC.modal({
      title: '导出回溯验证报告',
      body: '<div class="qcr-export">' +
        '<div class="form-group"><label>导出格式</label>' +
          '<div class="qcc-radio-group">' +
            '<label class="qcc-radio"><input type="radio" name="rrFmt" value="pdf" checked>PDF（打印为 PDF）</label>' +
            '<label class="qcc-radio"><input type="radio" name="rrFmt" value="xlsx">Excel（导出 CSV）</label>' +
          '</div></div>' +
        '<div class="qcc-hint">报告 ' + E(report.id) + ' · 区间 ' + E(report.from || '不限') + ' ~ ' + E(report.to) +
          ' · 命中 ' + report.total + ' 条。原型阶段 PDF 走浏览器打印、Excel 走 CSV（UTF-8 BOM），正式版应由服务端生成。</div>' +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrExportOk">确认导出</button>',
      onClose: function () { exportModal = null; }
    });
  };

  function exportRows(report) {
    var rows = [
      ['回溯验证报告'],
      ['报告编号', report.id],
      ['回放区间', (report.from || '不限') + ' ~ ' + report.to],
      ['生成时间', report.createdAt, '生成人', report.by || ''],
      ['规则范围', (report.ruleIds || []).join('、') || '全部'],
      ['规则版本', (report.ruleIds || []).map(function (id) {
        var r = QCC.findRule(id), v = r ? QCC.ruleCurrent(r) : null;
        return r ? r.id + ' v' + (v ? v.no : 0) : id;
      }).join('、') || '—'],
      ['原型格式', 'PDF 为浏览器打印；表格为 CSV（UTF-8 BOM）'],
      ['命中偏差总数', report.total],
      [],
      ['规则名称', '字段', '事件编号', '患者', '科室', '严重程度', '状态', '创建时间', '偏差摘要']
    ];
    (report.hits || []).forEach(function (h) {
      rows.push([h.ruleName, h.field, h.eventId, h.patient, h.dept, h.severity, h.status, h.createdAt, h.summary]);
    });
    rows.push([]);
    rows.push(['字段分布']);
    rows.push(['字段', '命中次数']);
    QCC.retroFieldDist(report).forEach(function (d) { rows.push([d.field, d.count]); });
    rows.push([], ['治理改进建议'], ['字段', '建议']);
    QCC.retroFieldDist(report).forEach(function (d) { rows.push([d.field, FIELD_ADVICE[d.field] || FIELD_ADVICE.__default]); });
    rows.push(['口径', '样例数据推导，不作正式统计口径']);
    return rows;
  }

  QCC.actions.qcrExportOk = function () {
    if (!exportModal) return;
    var radio = exportModal.el.querySelector('input[name="rrFmt"]:checked');
    var fmt = radio ? radio.value : 'pdf';
    var report = CUR_REPORT ? QCC.findReport(CUR_REPORT) : null;
    exportModal.close();
    exportModal = null;
    if (!report) { QCC.toast('报告不存在，请重新生成', 'error'); return; }

    if (fmt === 'xlsx') {
      downloadCsv('回溯验证报告_' + report.id + '.csv', exportRows(report));
      QCC.toast('已导出 CSV（UTF-8 BOM），可直接用 Excel 打开');
      return;
    }
    QCC.toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () {
      try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); }
    }, 120);
  };

  /* P17 动作 */
  QCC.qcrRuleFilter = function (node) {
    if (!node || !node.id) return;
    RULE_F[node.id.replace('rulef', '').toLowerCase()] = String(node.value || '').trim();
    QCC.rerender();
  };
  QCC.actions.qcrRuleFilterReset = function () { RULE_F = {}; QCC.rerender(); };
  QCC.actions.qcrNew = function () { openRuleForm(''); };
  QCC.actions.qcrEdit = function (id) { openRuleForm(id); };
  QCC.actions.qcrHistory = function (id) { openHistory(id); };

  QCC.actions.qcrToggle = function (id) {
    var res = QCC.toggleRule(id);
    if (!res.ok) { QCC.toast(res.msg || '操作失败', 'error'); return; }
    QCC.toast(res.rule.enabled ? ('已启用规则：' + res.rule.name) : ('已停用规则：' + res.rule.name));
    QCC.rerender();
  };

  QCC.actions.qcrInsField = function (token) {
    var ta = el('rrExpr');
    if (!ta || !token) return;
    var s = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    var e = ta.selectionEnd == null ? s : ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    var pos = s + token.length;
    ta.focus();
    try { ta.setSelectionRange(pos, pos); } catch (err) {}
  };

  QCC.actions.qcrSave = function (arg) {
    var box = ruleModal ? ruleModal.el : null;
    if (!box) return;
    var nameEl = box.querySelector('#rrName');
    var exprEl = box.querySelector('#rrExpr');
    var name = (nameEl && nameEl.value || '').trim();
    var expr = (exprEl && exprEl.value || '').trim();
    var tplEl = box.querySelector('#rrTpl');
    var effEl = box.querySelector('#rrEff');
    var noteEl = box.querySelector('#rrNote');

    QCC.multiSync('rrScenes');
    var scenes = QCC.multiValue('rrScenes');

    var nameErr = box.querySelector('[data-field="rrName"] .field-error');
    var exprErr = box.querySelector('[data-field="rrExpr"] .field-error');
    if (nameErr) nameErr.textContent = '';
    if (exprErr) exprErr.textContent = '';
    if (!name) {
      if (nameErr) nameErr.textContent = '规则名称必填';
      if (nameEl) nameEl.focus();
      return;
    }
    if (!expr) {
      if (exprErr) exprErr.textContent = '规则表达式必填';
      if (exprEl) exprEl.focus();
      return;
    }

    var id = arg && arg !== 'new' ? arg : '';
    var res = QCC.saveRule(id, {
      name: name,
      expr: expr,
      scenes: scenes,
      tpl: tplEl ? tplEl.value : '',
      effectiveAt: effEl ? effEl.value : QCC.today(),
      note: noteEl ? noteEl.value.trim() : ''
    });
    if (!res.ok) { QCC.toast(res.msg || '保存失败', 'error'); return; }

    if (ruleModal) { ruleModal.close(); ruleModal = null; }
    QCC.toast('已保存为 v' + res.versionNo);
    QCC.rerender();
  };

  /* P18 动作 */
  QCC.actions.qcrRerunReport = function () {
    var st = CMP[CMP_RULE_ID] || { from: daysAgo(89), to: QCC.today() };
    QCC.store.set('jx.qcc.retro.preset.v1', JSON.stringify({
      presetId: String(Date.now()), from: st.from, to: st.to,
      sourcePage: 'qcc-rules', returnPage: 'qcc-rules', ruleId: CMP_RULE_ID
    }));
    go('qcc-retro');
  };
  QCC.actions.qcrCompare = function (id) {
    if (id) go('qcc-compare|' + id);
  };
  QCC.actions.qcrBackRules = function () { go('qcc-rules'); };

  QCC.qcrCmpChange = function () {
    var pageId = QCC.currentPageId || '';
    var ruleId = pageId.indexOf('qcc-compare|') === 0 ? pageId.slice('qcc-compare|'.length) : '';
    if (!ruleId) return;
    var st = CMP[ruleId] || {};
    var a = el('cmpA'), b = el('cmpB'), f = el('cmpFrom'), t = el('cmpTo');
    if (a) st.a = Number(a.value);
    if (b) st.b = Number(b.value);
    if (f) st.from = f.value;
    if (t) st.to = t.value;
    CMP[ruleId] = st;
    QCC.rerender();
  };

  QCC.actions.qcrKb = function () {
    var pageId = QCC.currentPageId || '';
    var ruleId = pageId.indexOf('qcc-compare|') === 0 ? pageId.slice('qcc-compare|'.length) : '';
    var rule = QCC.findRule(ruleId);
    if (!rule) { QCC.toast('规则不存在', 'error'); return; }
    var st = CMP[ruleId];
    var vA = QCC.ruleVersion(rule, st.a), vB = QCC.ruleVersion(rule, st.b);
    if (!vA || !vB) { QCC.toast('所选版本不存在', 'error'); return; }
    if (sameExpr(vA, vB)) {
      QCC.toast('两个版本表达式相同，没有可沉淀的优化结论', 'error');
      return;
    }
    var cur = QCC.ruleCurrent(rule);
    var list = eventsInWindow(st.from, st.to);
    var base = rule.enabled === false ? 0 : baseHits(rule.id, st.from, st.to);
    var floorOk = rule.enabled !== false;
    var mA = metricsFor(vA, cur, rule, list, base, floorOk);
    var mB = metricsFor(vB, cur, rule, list, base, floorOk);
    var dErr = deltaOf(mA.err, mB.err, 'err');
    var dComp = deltaOf(mA.comp, mB.comp, 'comp');

    var title = '规则「' + rule.name + '」v' + vA.no + ' → v' + vB.no + ' 优化策略';
    var problem = '规则调整说明：\n' +
      '规则「' + rule.name + '」（' + rule.id + '）由 v' + vA.no + ' 调整为 v' + vB.no + '。\n' +
      '调整前：' + vA.expr + '\n' +
      '调整后：' + vB.expr + '\n' +
      (vB.note ? '调整依据：' + vB.note : '');
    var solution = '对比窗口 ' + st.from + ' ~ ' + st.to + '（窗口内事件 ' + list.length + ' 条）：\n' +
      '错误率由 ' + pct(mA.err) + ' 变为 ' + pct(mB.err) + '（' + dErr.text + '）；\n' +
      '完整率由 ' + pct(mA.comp) + ' 变为 ' + pct(mB.comp) + '（' + dComp.text + '）。\n' +
      '结论：' + (dErr.cls === 'is-good' || dComp.cls === 'is-good'
        ? '该调整至少改善了一项指标，建议在同类规则中复用。'
        : '该调整未带来指标改善，建议复核表达式后再决定是否保留。');

    kbModal = QCC.modal({
      title: '形成优化策略',
      body: '<div class="qcc-muted qcr-modal-note">提交后写入「修正日志与知识库 › 知识库」，标签固定为「规则优化、回溯验证」。</div>' +
        QCC.field({ id: 'qcrKbTitle', label: '标题', required: true, wide: true, value: title }) +
        QCC.field({ id: 'qcrKbProblem', label: '规则调整说明', type: 'textarea', wide: true, value: problem }) +
        QCC.field({ id: 'qcrKbSolution', label: '对比结论', type: 'textarea', wide: true, value: solution }),
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="qcrKbSave">提交并沉淀</button>',
      onClose: function () { kbModal = null; }
    });
  };

  QCC.actions.qcrKbSave = function () {
    var box = kbModal ? kbModal.el : null;
    if (!box) return;
    var titleEl = box.querySelector('#qcrKbTitle');
    var title = (titleEl && titleEl.value || '').trim();
    var err = box.querySelector('[data-field="qcrKbTitle"] .field-error');
    if (!title) {
      if (err) err.textContent = '标题必填';
      if (titleEl) titleEl.focus();
      return;
    }
    var kB = QCC.createKb({
      title: title,
      tags: ['规则优化', '回溯验证'],
      problem: CMP_RULE_ID + '｜' + ((box.querySelector('#qcrKbProblem') || {}).value || ''),
      solution: (box.querySelector('#qcrKbSolution') || {}).value || '',
      sourceEventId: ''
    });
    if (!kB) { QCC.toast('知识条目创建失败', 'error'); return; }
    if (kbModal) { kbModal.close(); kbModal = null; }
    QCC.toast('已沉淀到知识库（修正日志与知识库 › 知识库）');
  };

  /* ---------------- 导出打印样式 ----------------
     打印时只留报告主体：导航、角色切换、工具条、行内操作按钮一律隐藏。 */
  var PRINT_CSS = [
    '@media print{',
    '.topbar,.sidebar,.breadcrumb,.qcc-head-actions,.qcc-filter,.qcc-tabs,',
    '.qcr-row-ops,.qcr-footbar,.qcc-rolebar{display:none!important}',
    '.main-content{position:static;padding:0;overflow:visible}',
    '.panel{break-inside:avoid;box-shadow:none}',
    'body{background:#fff}',
    '}'
  ].join('');

  var printStyle = document.createElement('style');
  printStyle.id = 'qcr-print-style';
  printStyle.textContent = PRINT_CSS;
  document.head.appendChild(printStyle);

  /* ---------------- 样式（前缀 qcr-，不覆盖壳） ---------------- */
  var CSS = [
    '.qcr-last{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:9px 14px;margin-bottom:12px;' +
      'border:1px solid var(--border);border-left:3px solid var(--primary);border-radius:6px;background:#f8fafc;font-size:12.5px;color:#475569}',
    '.qcc-panel-note{font-size:12px;font-weight:400}',
    /* 字段分布条形图 */
    '.qcr-bars{display:flex;flex-direction:column;gap:9px;padding:2px 0}',
    '.qcr-bar-row{display:flex;align-items:center;gap:12px;font-size:13px}',
    '.qcr-bar-label{flex:0 0 120px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.qcr-bar-track{flex:1;height:18px;background:#eef2f7;border-radius:3px;overflow:hidden}',
    '.qcr-bar-fill{display:block;height:100%;background:#3d5a80;border-radius:3px}',
    '.qcr-bar-count{flex:0 0 42px;text-align:right;font-family:var(--font-num,monospace);font-weight:600;color:var(--color-text-title)}',
    /* 明细展开 */
    '.qcr-detail-row td{background:#f8fafc!important;padding:10px 14px}',
    '.qcr-detail{font-size:13px;line-height:1.8;color:var(--color-text-body)}',
    '.qcr-detail-sum{margin-bottom:8px}',
    '.qcr-detail-sum .qcc-muted{font-size:12px}',
    '.qcr-detail-tl{display:flex;flex-direction:column;gap:3px;padding:8px 10px;margin-bottom:6px;' +
      'border:1px dashed var(--border);border-radius:5px;background:#fff}',
    '.qcr-tl-line{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;font-size:12.5px}',
    '.qcr-tl-time{font-family:var(--font-num,monospace);color:#94a3b8}',
    /* 规则列表 */
    '.qcr-rule-id{font-size:11.5px;margin-top:2px}',
    /* 编辑字段 */
    '.qcr-fields{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:7px}',
    '.qcr-fields-tip{font-size:11.5px}',
    '.qcr-fbtn{height:24px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;' +
      'font-family:var(--font-num,monospace);font-size:11.5px;color:#475569;cursor:pointer}',
    '.qcr-fbtn:hover{border-color:var(--primary);color:var(--primary)}',
    '.qcr-code{width:100%;min-height:128px;padding:10px 12px;border:1px solid #d1d8e0;border-radius:6px;' +
      'background:#f8fafc;color:#0f172a;font-family:var(--font-num,Consolas,monospace);font-size:12.5px;' +
      'line-height:1.85;resize:vertical;tab-size:2}',
    '.qcr-code:focus{outline:none;border-color:var(--primary);background:#fff}',
    /* 版本历史 */
    '.qcr-modal-note{font-size:12.5px;margin-bottom:12px}',
    '.qcr-diffbox{background:#f8fafc;border:1px solid var(--border);border-radius:5px;padding:8px 10px;' +
      'font-family:var(--font-num,Consolas,monospace);font-size:12px;line-height:1.9;' +
      'white-space:pre-wrap;word-break:break-word;margin-top:7px}',
    '.qcr-suggestion-label{display:block;font-size:13px;font-weight:600;margin:14px 0 6px;color:var(--color-text-title)}',
    '.qcr-suggestion-input{display:block;width:100%;min-height:110px;box-sizing:border-box;padding:10px 12px;border:1px solid var(--border);border-radius:6px;font:inherit;line-height:1.6;resize:vertical}',
    '.qcr-suggestion-text{white-space:pre-wrap;word-break:break-word;max-width:520px}',
    '.qcr-suggestion-detail p{margin:0 0 10px;line-height:1.7}',
    /* 对比页 */
    '.qcr-cmp-kpis{margin-bottom:14px}',
    '.qcr-legend{display:inline-flex;align-items:center;gap:6px}',
    '.qcr-lg{display:inline-block;width:12px;height:12px;border-radius:2px;margin-left:8px;vertical-align:-2px}',
    '.qcr-lg-a{background:#b9c6d6}',
    '.qcr-lg-b{background:#3d5a80}',
    '.qcr-axis{font-size:11px;fill:#94a3b8}',
    '.qcr-bar-val{font-size:11.5px;fill:#475569;font-weight:600}',
    '.qcr-cat{font-size:12.5px;fill:#334155;font-weight:600}',
    '.qcr-deltas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0}',
    '.qcr-delta-card{border:1px solid var(--border);border-radius:8px;background:#fff;padding:12px 14px}',
    '.qcr-delta-val{font-size:17px;font-weight:700;margin-top:5px;color:var(--color-text-title)}',
    '.qcr-delta-val.is-good{color:#2e7d32}',
    '.qcr-delta-val.is-bad{color:#b42335}',
    '.qcr-delta-val.is-flat{color:#64748b}',
    '.qcr-delta-sub{font-size:12px;color:#64748b;margin-top:4px}',
    '.qcr-cmp-table{margin-top:2px}',
    '.qcr-cmp-table td.is-good{color:#2e7d32;font-weight:600}',
    '.qcr-cmp-table td.is-bad{color:#b42335;font-weight:600}',
    '.qcr-footbar{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;' +
      'margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}',
    '.qcr-note{font-size:12px;line-height:1.8}',
    '.qcr-export .form-group{margin-bottom:14px}',
    '.qcr-scope-id{font-size:12px}',
    '@media(max-width:1100px){.qcr-deltas{grid-template-columns:1fr}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qcr-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ---------------- 路由注册 ----------------
     P17 的「查看版本历史」用弹窗（不走 qcc-rule| 隐藏页）：
     版本对比是列表行上的辅助操作，用弹窗能保留列表上下文，也少一次整页渲染。
     隐藏页只保留 qcc-compare|<规则ID> —— 它需要独立地址，便于从报告 / 消息直接跳转。 */
  QCC.register('qcc-retro', renderRetro);
  QCC.register('qcc-rules', renderRules);
  QCC.registerPrefix('qcc-compare|', renderCompare);

  if (typeof console !== 'undefined') console.log('[qc-center-retro] loaded');
})();
