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

  /* 列表展示用的静态问题等级标签（原型示例数据，仅展示，无交互） */
  var ARC_ISSUE_TAG_BY_ID = {
    'AR-2026-0001': '严重', 'AR-2026-0002': '警告', 'AR-2026-0003': '一般',
    'AR-2026-0004': '警告', 'AR-2026-0005': '一般'
  };
  var ARC_ISSUE_TAG_CLS = { '一般': 'badge-info', '警告': 'badge-warning', '严重': 'badge-danger' };
  function arcAuditTags(a, auditHtml) {
    var level = ARC_ISSUE_TAG_BY_ID[a && a.id] || '一般';
    return '<span class="qca-status-tags">' + auditHtml + QCC.badge(level, ARC_ISSUE_TAG_CLS[level]) + '</span>';
  }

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

  /* 质控状态（通过 / 不通过）：取该归档记录对应快照生成时固化的质检判定 */
  function arcQcStatusOf(a) {
    var info = (typeof window._spArchiveSnapInfo === 'function' && a) ? window._spArchiveSnapInfo(a.id) : null;
    return (info && info.auditStatus === '通过') ? '通过' : '不通过';
  }

  function filteredArchives() {
    var list = (QCC.db.archives || []).slice();
    if (ARC_F.arcfStatus) {
      list = list.filter(function (a) { return a.status === ARC_F.arcfStatus; });
    }
    if (ARC_F.arcfQc) {
      list = list.filter(function (a) { return arcQcStatusOf(a) === ARC_F.arcfQc; });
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
      { id: 'arcfQc', label: '质控状态', type: 'select', options: ['通过', '不通过'],
        value: ARC_F.arcfQc, onchange: 'QCC.arcFilter(this)' },
      { id: 'arcfFrom', label: '起始日期', type: 'date',
        value: ARC_F.arcfFrom, onchange: 'QCC.arcFilter(this)' },
      { id: 'arcfTo', label: '截止日期', type: 'date',
        value: ARC_F.arcfTo, onchange: 'QCC.arcFilter(this)' }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcFilterReset">重置筛选</button>'
    });
  }

  function qcStatusBadge(a) {
    if (a.status === '已归档' || a.qcResult === '通过') return QCC.badge('质控通过', 'badge-success');
    if (a.qcResult === '退回整改') return QCC.badge('退回整改', 'badge-warning');
    return QCC.badge('待质控', 'badge-neutral');
  }

  /* 身份证号脱敏：沿用画像侧口径，前 6 位 + ******** + 后 4 位；
     缺失显示占位，过短值整体隐藏，避免把未脱敏的原文带进列表。 */
  function maskedArchiveId(v) {
    var s = String(v || '').trim();
    if (!s) return '—';
    if (s.length >= 10) return s.slice(0, 6) + '********' + s.slice(-4);
    return s.replace(/./g, '*');
  }

  /* 终末画像归档列表：在快照摘要（快照编号 / 名称 / 备注 / 审核状态 / 生成时间 / 完整性评分）
     基础上前置患者姓名与脱敏身份证号，操作列固定在右侧。
     快照摘要由画像侧按归档记录对应的画像快照给出（window._spArchiveSnapInfo），
     取不到时按归档记录降级为占位并补出患者姓名与脱敏身份证号。 */
  function archiveRow(a) {
    var rec = arcRecordOf(a);
    var archived = a.status === '已归档';

    /* 操作口径：每行都给「查看」进详情（已归档为只读详情）；待归档保留主按钮「质控」（点开右侧质控抽屉，
       抽屉里「通过质控并归档」判定通过即自动归档）。「导出」对所有记录开放：已归档与待归档均可导出，
       待归档导出的是当前快照与实时质控状态，不改变归档状态。 */
    var ops = (archived ? ['<span class="badge badge-success qca-archived-badge">已归档</span>'] : [])
      .concat([opBtn('查看', 'arcView', a.id)])
      .concat(archived ? [] : [opBtn('质控', 'arcSnapshot', a.id, 'btn-primary')])
      .concat([opBtn('导出', 'arcExport', a.id)]);

    var info = (typeof window._spArchiveSnapInfo === 'function') ? window._spArchiveSnapInfo(a.id) : null;
    if (!info) {
      var base = (rec && typeof window.spPortraitListRowFields === 'function')
        ? window.spPortraitListRowFields(rec) : null;
      var patientName = (base && base.patient) || (rec && rec.patient) || a.patient || '—';
      info = {
        id: a.id, ver: '—', name: patientName + ' 最终画像快照', note: '',
        auditHtml: '—', at: a.snapshotAt || '—', originHtml: '—', purpose: '—', completeness: '—',
        patient: patientName, maskedId: maskedArchiveId((rec && rec.idNo) || a.patientIdNo)
      };
    } else {
      info.patient = info.patient || (rec && rec.patient) || a.patient || '—';
      info.maskedId = info.maskedId || maskedArchiveId((rec && rec.idNo) || a.patientIdNo);
    }

    return '<tr data-archive-id="' + E(a.id) + '">' +
      '<td class="code"><button type="button" class="sp-snap-id-link" title="点击查看详情" data-qcc="arcView" data-arg="' + E(a.id) + '">' + E(info.id) + '</button></td>' +
      '<td class="txt qca-patient-name">' + E(info.patient || '—') + '</td>' +
      '<td class="qcc-mono qca-masked-id">' + E(info.maskedId || '—') + '</td>' +
      '<td class="txt">' + E(info.name || '—') + '</td>' +
      '<td class="txt sp-snap-notecell">' + E(info.note || '—') + '</td>' +
      '<td>' + arcAuditTags(a, info.auditHtml) + '</td>' +
      '<td>' + E(info.at || '—') + '</td>' +
      '<td style="font-family:var(--font-num);font-weight:600">' + E(String(info.completeness)) + '</td>' +
      '<td class="qcc-nowrap sticky-col"><div class="qca-ops">' + ops.join('') + '</div></td>' +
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
        ? '<div class="table-wrap"><table class="data-table qca-table sp-snap-list-table" style="min-width:1320px"><thead><tr>' +
            '<th style="width:220px">快照编号</th><th style="width:82px">患者姓名</th><th style="width:156px" title="身份证号仅展示前 6 位和后 4 位，中间以 ******** 脱敏">脱敏身份证号</th><th>名称</th><th>备注</th>' +
            '<th style="width:148px" title="质控状态与问题等级（一般 / 警告 / 严重）">质控状态\\问题等级</th>' +
            '<th style="width:140px">生成时间</th><th style="width:96px">完整性评分</th><th style="width:236px" class="sticky-col">操作</th>' +
          '</tr></thead><tbody>' + list.map(archiveRow).join('') + '</tbody></table></div>'
        : QCC.empty('当前筛选条件下没有归档记录'));
    var actions =
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportRetro">回溯性验证与偏差分析报告</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportFeedback">反哺成效评估与优化策略</button>';
    /* 「质控规则与模板优化配置」报告的入口已迁到
       专科画像 ▸ 画像配置 ▸ 事中核验规则库 的面板头部（specialty-portrait.js），
       那里才是规则与模板的配置地，入口与数据同屏；动作仍由本文件的 QCC.actions 提供。 */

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
  /* 「返回上游」按钮已按需求从页头移除；保留该动作，供列表内跳转等场景复用。 */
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
    /* 规则侧的落地报告：把「反哺出来的结论」变成可执行的规则表达式与适用场景；
       报告到「二、优化规则的适用场景」为止（模板配置、迭代时间线与查询段均已移除）。 */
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

  function arcPct(v) {
    return v == null ? '暂无' : (Math.round(v * 10) / 10).toFixed(1) + '%';
  }
  function arcDaysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - (n || 0));
    return QCC.fmtDate(d);
  }

  /* 回溯窗口：与「量化分析对比」页保持同一默认口径（近 90 天） */
  function arcWindow() { return { from: arcDaysAgo(89), to: QCC.today() }; }

  function arcEventsIn(from, to) {
    var f = QCC.parseTime(from), t = QCC.parseTime(to);
    if (!f || !t) return [];
    var end = new Date(t.getTime() + 86400000);
    return (QCC.db.events || []).filter(function (e) {
      var d = QCC.parseTime(e.createdAt);
      return !!d && d >= f && d < end;
    });
  }

  /* 借壳的 runRetro 取命中，取完立即撤掉临时报告并还原 RR 序号：
     否则打开一次报告就把 P16 的报告编号往后顶一格（同量化分析对比页的做法）。 */
  function arcRetroHits(from, to, ruleIds) {
    var seqBefore = QCC.db.seq && QCC.db.seq.RR;
    var rep = QCC.runRetro({ from: from, to: to, ruleIds: ruleIds });
    QCC.db.reports = QCC.db.reports.filter(function (r) { return r.id !== rep.id; });
    QCC.db.seq = QCC.db.seq || {};
    if (seqBefore == null) delete QCC.db.seq.RR;
    else QCC.db.seq.RR = seqBefore;
    QCC.save();
    return rep;
  }

  function arcRuleVerText(r) {
    var cur = QCC.ruleCurrent(r);
    return cur ? ('v' + cur.no) : 'v0';
  }

  /* ============================================================================
   * 报告纸面排版：与项目内其它报告（事中质控绩效分析报告）同一套形态——
   * 居中标题、抬头几行、编号章节、边框表格、表下小字注释、结论段落。
   * 弹窗正文一律不可点，除页脚的导出 / 关闭没有别的控件，不做指标卡。
   * ========================================================================== */
  var ARC_DOC_LINE = 'border:1px solid #d9dde3;padding:6px 8px;font-size:12.5px;vertical-align:top';
  var ARC_DOC_TH = 'border:1px solid #d9dde3;padding:6px 8px;background:#f2f4f7;font-size:12.5px;' +
    'font-weight:600;text-align:left;color:#334155';
  var ARC_DOC_TH_NUM = 'border:1px solid #d9dde3;padding:6px 8px;background:#f2f4f7;font-size:12.5px;' +
    'font-weight:600;text-align:right;color:#334155';
  var ARC_DOC_TD_NUM = 'border:1px solid #d9dde3;padding:6px 8px;font-size:12.5px;text-align:right;' +
    'font-variant-numeric:tabular-nums';

  /* head / rows 传已转义好的 HTML；numCols 是右对齐的数字列下标，widths 是百分比列宽 */
  function arcDocTable(head, rows, emptyText, numCols, widths) {
    var nums = numCols || [];
    var isNum = function (i) { return nums.indexOf(i) > -1; };
    var hr = '<tr>' + head.map(function (h, i) {
      return '<th style="' + (isNum(i) ? ARC_DOC_TH_NUM : ARC_DOC_TH) + '">' + h + '</th>';
    }).join('') + '</tr>';
    var body = rows.map(function (r) {
      return '<tr>' + r.map(function (v, i) {
        return '<td style="' + (isNum(i) ? ARC_DOC_TD_NUM : ARC_DOC_LINE) + '">' + v + '</td>';
      }).join('') + '</tr>';
    }).join('');
    if (!rows.length && emptyText) {
      body = '<tr><td colspan="' + head.length + '" style="' + ARC_DOC_LINE +
        ';text-align:center;color:#98a3b8">' + E(emptyText) + '</td></tr>';
    }
    return '<table style="width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed">' +
      (widths ? '<colgroup>' + widths.map(function (w) {
        return '<col style="width:' + w + '">';
      }).join('') + '</colgroup>' : '') +
      '<thead>' + hr + '</thead><tbody>' + body + '</tbody></table>';
  }

  function arcDocH2(text) {
    return '<h2 style="font-size:15px;font-weight:700;color:#1f2937;margin:20px 0 9px">' + E(text) + '</h2>';
  }

  function arcDocNote(text) {
    return '<div style="font-size:11.5px;color:#8a94a6;line-height:1.8;margin-top:6px">' + E(text) + '</div>';
  }

  function arcDocPara(text) {
    return '<p style="margin:0 0 7px;font-size:13px;line-height:1.95;color:#1f2937;text-indent:2em">' +
      E(text) + '</p>';
  }

  /* 报告抬头：居中标题 + 三行元信息 + 一条深色分隔线 */
  function arcDocHead(title, lines) {
    return '<h1 style="text-align:center;font-size:20px;font-weight:700;letter-spacing:1px;color:#111827;' +
      'margin:2px 0 10px">' + E(title) + '</h1>' +
      '<div style="text-align:center;font-size:12px;color:#667085;line-height:1.9;margin-bottom:6px">' +
        lines.map(function (l) { return E(l); }).join('<br>') + '</div>' +
      '<div style="border-top:1px solid #334155;margin:12px 0 4px"></div>';
  }

  function arcDocNo(prefix) {
    return prefix + '-' + String(QCC.today() || '').replace(/-/g, '');
  }

  function arcKpis(kind, s) {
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

  /* ============================================================================
   * 报告一：回溯性验证与偏差分析（R07–R11）
   *   一段 回溯性验证报告生成 —— 验证范围、口径、来源、规则版本
   *   二段 偏差识别支持       —— 按规则聚合的潜在偏差清单，可追到来源事件
   *   三段 改进建议生成       —— 建议与命中字段 / 场景 / 规则挂钩
   *   四段 数据治理优化支持   —— 偏差 → 建议 → 反馈 → 规则 / 模板 → 成效
   *   五段 导出               —— 页脚导出表格 / PDF，范围与正文一致
   * ========================================================================== */

  /* 每个规则字段的改进建议：键与 QCC.RETRO_FIELD 的取值保持一致，
     建议只描述「该字段该怎么核」，不预设命中条数，避免文案与数据打架。 */
  var ARC_FIELD_ADVICE = {
    '首次治疗日期': '首次治疗日期早于确诊日期的，逐条核对首次治疗记录（手术 / 首程化疗 / 放疗）与病理确诊报告的时间关系，确认是录入倒挂还是真实时间序。',
    '死亡日期': '死亡日期与确诊、末次随访时间倒挂的，先核死亡医学证明书的签发日期，再核随访记录的实际联系时间；补录记录以补录前的原始时间为准。',
    '生存状态': '生存状态填「存活」却存在死亡日期的，按「存活（带瘤）」与「已死亡」两类重新判定，死亡结局须回填死亡日期与死因。',
    '远处转移': '分期 IV 期但远处转移填「无」的，对照影像报告与病理结论补齐转移部位，分期与转移字段必须同源。',
    '病理分级': '病理分级与报告原文不一致的，以病理报告原文为准修正登记卡分级，同步更新形态码并上传报告扫描件作为依据。',
    'ICD-10 编码': 'ICD-10 编码与部位不符的，按肿瘤部位对应的编码前缀重新赋码，编码与形态学编码须成对校验。',
    '末次随访日期': '末次随访日期早于确诊日期的，核对随访记录的录入时间与实际联系时间，剔除明显错录的随访条目。',
    '随访状态': '失访状态但近期有随访记录的，按失访判定标准复核（连续 3 次、间隔不少于 1 个月未联系成功方可标记失访）。'
  };

  /* 一、回溯性验证报告生成：验证范围与口径（R07）
     规则范围取「本次实际参与回溯的全部启用规则」，与结论句的条数同源；
     命中涉及的规则只在「二、偏差识别支持」里体现，避免同一报告两处口径打架。 */
  function arcRetroScope(win, enabledIds, s) {
    var ids = (enabledIds || []).slice().sort();
    var vers = ids.map(function (id) {
      var r = QCC.findRule(id);
      return r ? (id + ' ' + arcRuleVerText(r)) : id;
    }).join('、') || '—';
    var srcMap = {};
    (arcEventsIn(win.from, win.to) || []).forEach(function (e) { if (e.source) srcMap[e.source] = 1; });
    var srcs = Object.keys(srcMap).join('、') || '事件台账';
    var rows = [
      ['回溯时间范围', win.from + ' ~ ' + win.to],
      ['规则范围', ids.length ? (ids.length + ' 条：' + ids.join('、')) : '未限定（全部启用规则）'],
      ['规则版本', vers],
      ['数据来源', srcs + '；窗口内事件 ' + win.eventsN + ' 件'],
      ['生成时间', QCC.nowStr() + ' · ' + QCC.currentUserLabel()],
      ['命中判定', '按规则适用范围（科室 / 场景）与事件已有质控信号粗判，不解析规则表达式']
    ];
    var body = rows.map(function (r) {
      return ['<b>' + E(r[0]) + '</b>', E(r[1])];
    });
    return arcDocTable(['项目', '内容'], body, '', [], ['16%', '84%']) +
      arcDocNote('报告范围即本次回溯实际执行的窗口与规则；改动窗口或规则后需重跑报告，导出内容与本表一致。');
  }

  /* 二、偏差识别支持：按规则聚合的潜在偏差清单（R08） */
  function arcBiasList(hits, win) {
    if (!hits.length) {
      return arcDocTable(['规则编号', '规则名称', '涉及字段', '命中', '涉及科室', '严重程度', '来源事件'],
        [], '未识别到偏差：当前窗口与规则范围内没有命中记录', [], ['12%', '18%', '11%', '7%', '15%', '13%', '24%']);
    }
    var map = {}, order = [];
    hits.forEach(function (h) {
      if (!map[h.ruleId]) {
        map[h.ruleId] = { ruleId: h.ruleId, ruleName: h.ruleName, field: h.field, n: 0, depts: {}, sev: {}, evs: [] };
        order.push(h.ruleId);
      }
      var m = map[h.ruleId];
      m.n++;
      if (h.dept) m.depts[h.dept] = 1;
      if (h.severity) m.sev[h.severity] = (m.sev[h.severity] || 0) + 1;
      m.evs.push(h);
    });
    order.sort(function (a, b) { return map[b].n - map[a].n; });
    var body = order.map(function (id) {
      var m = map[id];
      var sevText = Object.keys(m.sev).map(function (k) { return k + ' ' + m.sev[k]; }).join('、') || '—';
      var evText = m.evs.slice(0, 4).map(function (h) {
        return '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="arcGoEvent" data-arg="' + E(h.eventId) + '">' +
          E(h.eventId) + '</a>';
      }).join('、') + (m.evs.length > 4 ? ' 等 ' + m.evs.length + ' 件' : '');
      return [
        E(m.ruleId),
        E(m.ruleName),
        E(m.field || '—'),
        '<b>' + m.n + '</b>',
        E(Object.keys(m.depts).join('、') || '—'),
        E(sevText),
        evText
      ];
    });
    return arcDocTable(['规则编号', '规则名称', '涉及字段', '命中', '涉及科室', '严重程度', '来源事件'],
      body, '', [3], ['11%', '17%', '10%', '6%', '18%', '14%', '24%']) +
      arcDocNote('窗口内事件 ' + win.eventsN + ' 件，命中 ' + hits.length + ' 条（同一事件命中同一规则只计一条）。' +
        '表中只列前 4 件来源事件，点事件编号可直达该偏差事件详情复核。');
  }

  /* 三、改进建议生成：建议与命中字段 / 场景 / 规则关联（R09）
     纸面形态下用表格承载，字段 + 命中 + 关联规则 / 科室 + 建议正文，不再用卡片列表。 */
  function arcRetroAdvice(hits) {
    if (!hits.length) {
      return arcDocTable(['涉及字段', '命中', '关联规则', '涉及科室', '改进建议'],
        [], '无可识别偏差，暂不生成改进建议', [], ['14%', '7%', '16%', '14%', '49%']);
    }
    var map = {}, order = [];
    hits.forEach(function (h) {
      var k = h.field || '未标注字段';
      if (!map[k]) { map[k] = { field: k, n: 0, rules: {}, depts: {} }; order.push(k); }
      map[k].n++;
      map[k].rules[h.ruleId] = 1;
      if (h.dept) map[k].depts[h.dept] = 1;
    });
    order.sort(function (a, b) { return map[b].n - map[a].n; });
    var body = order.map(function (f) {
      var m = map[f];
      return [
        '<b>' + E(f) + '</b>',
        m.n + ' 条',
        E(Object.keys(m.rules).join('、')),
        E(Object.keys(m.depts).join('、') || '—'),
        E(ARC_FIELD_ADVICE[f] || ('对「' + f + '」字段开展专项核对，明确取值口径并回写采集端校验。'))
      ];
    });
    return arcDocTable(['涉及字段', '命中', '关联规则', '涉及科室', '改进建议'],
      body, '', [1], ['14%', '7%', '16%', '14%', '49%']) +
      arcDocNote('建议由命中字段与场景推导（样例信号），不是模型生成结论；每条建议均可追到上方偏差清单中的规则与来源事件。');
  }

  /* 四、数据治理优化支持：偏差 → 建议 → 反馈 → 规则/模板 → 成效（R10）
     链路改成表格逐环说明，避免横向色块在纸面报告里显得突兀。 */
  function arcGovernChain(s, hits) {
    var fields = {};
    hits.forEach(function (h) { if (h.field) fields[h.field] = 1; });
    var fieldN = Object.keys(fields).length;
    var optN = arcOptRules().filter(function (it) { return it.optimized; }).length;
    var closed = hits.filter(function (h) { return h.status === '已验证' || h.status === '关闭'; }).length;
    var steps = [
      ['1. 偏差识别', hits.length + ' 条命中 / ' + fieldN + ' 个字段',
        '本轮回溯在事件台账中命中的规则条数与涉及字段数，逐条可在「二、偏差识别支持」回查。'],
      ['2. 改进建议', fieldN + ' 项字段级建议',
        '按字段归并出可执行的核对动作，落到具体科室与采集环节。'],
      ['3. 反馈规则库', optN + ' 条规则已迭代',
        '建议进入规则库形成新版本，版本链与修订说明见规则库详情。'],
      ['4. 模板与口径', arcOptTemplates(arcOptRules()).length + ' 个模板同步',
        '规则口径变化同步到采集模板，保证新增数据按新口径入库。'],
      ['5. 成效评估', '命中闭环 ' + closed + ' 件',
        '下一轮回溯用现行版本重算错误率与完整率，形成闭环。']
    ];
    return arcDocTable(['治理环节', '本期数量', '落地说明'], steps, '', [1], ['18%', '24%', '58%']) +
      arcDocNote('这条链路是数据治理的落地顺序：本轮命中进入偏差清单 → 按字段出建议 → 建议反哺规则库版本与采集模板口径 → ' +
        '下一轮回溯用新版本规则重算成效。各环节数值均取自当前规则库与事件台账。');
  }

  /* ============================================================================
   * 报告二：反哺成效评估与优化策略（R18–R22）
   *   一段 错误率量化分析 —— 同范围、前后版本、数值 / 变化量 / 分子分母 / 来源
   *   二段 完整率量化分析 —— 同一比较范围与样本说明
   *   三段 实际成效评估   —— 只引用错误率、完整率、证据范围与已有命中记录
   *   四段 可复制优化策略 —— 版本 / 模板 / 范围 / 前后结论 / 来源报告，不自动套用
   *   五段 质控体系改进   —— 版本链、策略引用与下一轮重跑入口
   * ========================================================================== */

  function sameExpr(vA, vB) {
    return String(vA && vA.expr || '').replace(/\s+/g, ' ').trim() ===
      String(vB && vB.expr || '').replace(/\s+/g, ' ').trim();
  }

  function arcDelta(before, after, kind) {
    if (before == null || after == null) return { text: '—', cls: 'is-flat' };
    var d = after - before;
    if (Math.abs(d) < 0.05) return { text: '持平', cls: 'is-flat' };
    var better = kind === 'err' ? d < 0 : d > 0;
    var verb;
    if (kind === 'err') verb = d < 0 ? '下降' : '上升';
    else verb = d > 0 ? '提升' : '下降';
    return { text: verb + ' ' + Math.abs(d).toFixed(1) + ' 个百分点', cls: better ? 'is-good' : 'is-bad' };
  }

  /* 已优化规则逐条算错误率 / 完整率。
     口径：按该规则当前版本的生效日把回溯窗口切成「优化前 / 优化后」两段，
     两段各自用本段事件数作分母、本段回溯命中数作分子——这是唯一能落到真实事件上的前后对比。
     命中仍由现行规则回放（表达式不真解析），页面标注清楚，不给跨段拼接的综合得分。 */
  function arcRetroHitList(ruleId, from, to) {
    var seqBefore = QCC.db.seq && QCC.db.seq.RR;
    var rep = QCC.runRetro({ from: from, to: to, ruleIds: [ruleId] });
    var hits = rep.hits || [];
    QCC.db.reports = QCC.db.reports.filter(function (r) { return r.id !== rep.id; });
    QCC.db.seq = QCC.db.seq || {};
    if (seqBefore == null) delete QCC.db.seq.RR;
    else QCC.db.seq.RR = seqBefore;
    QCC.save();
    return hits;
  }

  /* 汇总最少样本：任一段分母低于此值就不给汇总比率（1 件样本的 0% 不能当基线），
     与 R18「无样本显示暂无」一致，避免把小样本噪声写成「上升 N 个百分点」。 */
  var ARC_MIN_SAMPLE = 5;

  function arcFeedbackMetrics() {
    var win = arcWindow();
    var rows = arcOptRules().filter(function (it) { return it.optimized; });
    /* 汇总按「事件」去重：同一件事件落在多条规则的分母里只算一次，
       否则 3 条规则 × 10 件事件会被加成 30 件，比率随规则条数漂移。 */
    var seenA = {}, seenB = {}, hitA = {}, hitB = {};
    var items = rows.map(function (it) {
      var vA = it.versions[0], vB = it.versions[it.versions.length - 1];
      var cut = String(vB.at || '').slice(0, 10) || win.to;
      var before = { from: win.from, to: cut };
      var after = { from: cut, to: win.to };
      var evsA = arcEventsIn(before.from, before.to);
      var evsB = arcEventsIn(after.from, after.to);
      var off = it.rule.enabled === false;
      var listA = off ? [] : arcRetroHitList(it.rule.id, before.from, before.to);
      var listB = off ? [] : arcRetroHitList(it.rule.id, after.from, after.to);
      var nA = evsA.length, nB = evsB.length;
      var hA = nA ? Math.min(nA, Math.max(0, listA.length)) : 0;
      var hB = nB ? Math.min(nB, Math.max(0, listB.length)) : 0;
      evsA.forEach(function (e) { seenA[e.id] = 1; });
      evsB.forEach(function (e) { seenB[e.id] = 1; });
      listA.forEach(function (h) { if (seenA[h.eventId]) hitA[h.eventId] = 1; });
      listB.forEach(function (h) { if (seenB[h.eventId]) hitB[h.eventId] = 1; });
      var errA = nA ? hA / nA * 100 : null;
      var errB = nB ? hB / nB * 100 : null;
      var compA = nA ? (nA - hA) / nA * 100 : null;
      var compB = nB ? (nB - hB) / nB * 100 : null;
      return {
        rule: it.rule, vA: vA, vB: vB, cut: cut, off: off,
        before: before, after: after, nA: nA, nB: nB, hA: hA, hB: hB,
        errBefore: errA, errAfter: errB,
        compBefore: compA, compAfter: compB,
        errDelta: arcDelta(errA, errB, 'err'),
        compDelta: arcDelta(compA, compB, 'comp'),
        noData: !nA || !nB
      };
    });
    /* 汇总：分母取去重后的事件数，分子取被任一规则命中的去重事件数 */
    var sN_A = Object.keys(seenA).length;
    var sN_B = Object.keys(seenB).length;
    var sH_A = Object.keys(hitA).length;
    var sH_B = Object.keys(hitB).length;
    var enough = sN_A >= ARC_MIN_SAMPLE && sN_B >= ARC_MIN_SAMPLE;
    var eA = enough ? sH_A / sN_A * 100 : null;
    var eB = enough ? sH_B / sN_B * 100 : null;
    return {
      win: win, items: items, enough: enough, minSample: ARC_MIN_SAMPLE,
      nA: sN_A, nB: sN_B, hA: sH_A, hB: sH_B,
      errBefore: eA, errAfter: eB,
      compBefore: enough ? (sN_A - sH_A) / sN_A * 100 : null,
      compAfter: enough ? (sN_B - sH_B) / sN_B * 100 : null,
      errDelta: arcDelta(eA, eB, 'err'),
      compDelta: arcDelta(enough ? (sN_A - sH_A) / sN_A * 100 : null,
        enough ? (sN_B - sH_B) / sN_B * 100 : null, 'comp')
    };
  }

  /* 逐行样本判定：0 件 →「暂无」，1 ~ (ARC_MIN_SAMPLE-1) 件 →「样本不足」，达门槛才给比率。
     两段各自独立判定，某段样本够就照常显示，不因另一段样本少而把整行抹掉；
     变化量要求两段都有效，否则给「—」。 */
  function arcRowCell(v, n) {
    if (!n) return '暂无';
    if (n < ARC_MIN_SAMPLE) return '样本不足';
    return arcPct(v);
  }
  function arcRowOk(n) { return n >= ARC_MIN_SAMPLE; }

  function arcErrBlock(m) {
    if (!m.items.length) {
      return arcDocTable(['规则编号', '规则名称', '版本', '优化前错误率', '优化后错误率', '变化量', '分子 / 分母'],
        [], '规则库中暂无已优化规则，无法做前后对比', [3, 4, 5, 6],
        ['12%', '20%', '11%', '12%', '12%', '13%', '20%']);
    }
    if (!m.nA && !m.nB) {
      return arcDocTable(['规则编号', '规则名称', '版本', '优化前错误率', '优化后错误率', '变化量', '分子 / 分母'],
        [], '暂无可评估数据：回溯窗口内没有事件，错误率分母为 0，不做量化结论', [3, 4, 5, 6],
        ['12%', '20%', '11%', '12%', '12%', '13%', '20%']);
    }
    var body = m.items.map(function (it) {
      var ok = arcRowOk(it.nA) && arcRowOk(it.nB);
      return [
        E(it.rule.id),
        E(it.rule.name),
        'v' + E(it.vA.no) + ' → v' + E(it.vB.no),
        arcRowCell(it.errBefore, it.nA),
        arcRowCell(it.errAfter, it.nB),
        ok ? E(it.errDelta.text) : '—',
        it.hA + ' / ' + it.nA + ' → ' + it.hB + ' / ' + it.nB
      ];
    });
    return arcDocTable(['规则编号', '规则名称', '版本', '优化前错误率', '优化后错误率', '变化量', '分子 / 分母'],
      body, '', [3, 4, 5, 6], ['12%', '20%', '11%', '12%', '12%', '13%', '20%']) +
      arcDocNote('错误率 = 回溯命中数 ÷ 该段事件数。以每条规则当前版本生效日切分：优化前 ' + m.win.from +
        ' ~ 版本生效日（分母合计 ' + m.nA + ' 件），优化后 版本生效日 ~ ' + m.win.to + '（分母合计 ' + m.nB +
        ' 件）；某段不足 ' + m.minSample + ' 件时该段显示「样本不足」，两段都够才给变化量。' +
        '命中由现行规则回放，表达式不真解析；来源：同范围已有回溯记录 · 样例推导 · 口径待确认。');
  }

  function arcCompBlock(m) {
    var head = ['规则编号', '规则名称', '优化前完整率', '优化后完整率', '变化量', '分子 / 分母'];
    var widths = ['14%', '24%', '14%', '14%', '14%', '20%'];
    if (!m.items.length) {
      return arcDocTable(head, [], '规则库中暂无已优化规则，无法做前后对比', [2, 3, 4, 5], widths);
    }
    if (!m.nA && !m.nB) {
      return arcDocTable(head, [], '暂无可评估数据：回溯窗口内没有事件，完整率分母为 0，不做量化结论', [2, 3, 4, 5], widths);
    }
    var body = m.items.map(function (it) {
      var ok = arcRowOk(it.nA) && arcRowOk(it.nB);
      return [
        E(it.rule.id),
        E(it.rule.name),
        arcRowCell(it.compBefore, it.nA),
        arcRowCell(it.compAfter, it.nB),
        ok ? E(it.compDelta.text) : '—',
        (it.nA - it.hA) + ' / ' + it.nA + ' → ' + (it.nB - it.hB) + ' / ' + it.nB
      ];
    });
    return arcDocTable(head, body, '', [2, 3, 4, 5], widths) +
      arcDocNote('完整率 = （该段事件数 − 回溯命中数）÷ 该段事件数，与错误率同一比较范围、同一分子分母；' +
        '通过质控的字段视为完整，口径待业务确认。');
  }

  /* 三、实际成效评估：只引用错误率、完整率、证据范围与已有命中记录，不造综合得分（R20） */
  function arcEffectBlock(m, s) {
    var noData = !m.nA && !m.nB;
    var improved = m.items.filter(function (it) { return it.errDelta.cls === 'is-good'; }).length;
    var flat = m.items.filter(function (it) { return it.errDelta.cls === 'is-flat'; }).length;
    var worse = m.items.filter(function (it) { return it.errDelta.cls === 'is-bad'; }).length;
    var conclusion = noData
      ? '暂无可比数据：当前窗口没有可评估的命中记录，不生成成效结论。'
      : '共 ' + m.items.length + ' 条规则完成版本优化；错误率改善 ' + improved + ' 条、持平 ' + flat +
        ' 条、恶化 ' + worse + ' 条。整体错误率 ' + (m.enough
          ? arcPct(m.errBefore) + ' → ' + arcPct(m.errAfter) + '（' + m.errDelta.text + '）'
          : '暂无（前段 ' + m.nA + ' 件 / 后段 ' + m.nB + ' 件，未达 ' + m.minSample + ' 件最小样本）') +
        '。成效依据为窗口内回溯命中记录，不引入综合得分。';
    var evid = arcDocTable(['评估维度', '口径与依据'], [
      ['证据范围', '回溯窗口 ' + E(m.win.from) + ' ~ ' + E(m.win.to) + '，前段事件 ' + m.nA +
        ' 件、后段 ' + m.nB + ' 件（按事件去重，同一事件不因命中多条规则重复计数），均可在事件台账逐条回查。'],
      ['可比口径', '错误率与完整率按同一切分日分段计算，分子分母同源；未做跨窗口拼接，也未加权合并。'],
      ['已有命中记录', '前段命中 ' + m.hA + ' 件、后段命中 ' + m.hB + ' 件，合计 ' + (m.hA + m.hB) +
        ' 件（按事件去重），均可在偏差事件台账定位到具体患者与字段。'],
      ['结论边界', '规则表达式不真解析，指标为样例信号推导；任一段无事件时显示「暂无」，不以估算值代替。']
    ], '', [], ['18%', '82%']);
    return arcDocPara(conclusion) + evid;
  }

  /* 四、可复制优化策略：由现有知识库条目承载，不自动套用（R21）
     知识库条目的字段是 tags/title/problem，没有 cat 分类字段，
     策略条目的判定一律走 tags 含「规则优化」，别再按不存在的字段过滤。 */
  function arcStrategyEntries() {
    return (QCC.db.kb || []).filter(function (k) {
      return (k.tags || []).indexOf('规则优化') >= 0;
    });
  }

  function arcStrategyBlock(m) {
    var rows = m.items;
    var list = arcStrategyEntries();
    var head = ['规则编号', '规则名称', '版本', '所属模板', '策略内容', '来源条目'];
    var widths = ['11%', '17%', '10%', '14%', '26%', '22%'];
    if (!rows.length) {
      return arcDocTable(head, [], '暂无已优化规则，无沉淀策略', [], widths);
    }
    var body = rows.map(function (it) {
      var refs = list.filter(function (k) {
        return String(k.problem || '').indexOf(it.rule.id) >= 0;
      });
      var tpl = it.rule.tpl || '未归类模板';
      return [
        E(it.rule.id),
        E(it.rule.name),
        'v' + E(it.vA.no) + ' → v' + E(it.vB.no),
        E(tpl),
        E(it.vB.note || '—'),
        E(refs.length ? refs.map(function (k) { return k.id + ' · ' + k.createdAt; }).join('；') : '暂无')
      ];
    });
    return arcDocTable(head, body, '', [], widths) +
      arcDocNote('策略沉淀在现有知识库（标签「规则优化」），记录版本、模板、比较范围与前后结论；' +
        '可被下一轮报告引用，系统不自动套用到规则库。');
  }

  /* 五、质控体系改进支持：版本链 + 下一轮重跑入口（R22） */
  function arcImproveBlock(m) {
    var rows = m.items;
    var head = ['规则编号', '规则名称', '版本链', '最近一次修订说明', '状态'];
    var widths = ['12%', '22%', '26%', '26%', '14%'];
    if (!rows.length) {
      return arcDocTable(head, [], '暂无已优化规则，无可推进的体系改进项', [], widths);
    }
    var body = rows.map(function (it) {
      var vers = (it.rule.versions || []).map(function (v) {
        return '<span class="qca-ver-chip' + (v.no === it.vB.no ? ' is-cur' : '') + '">v' + v.no +
          '<em>' + E(String(v.at || '').slice(5, 10)) + '</em></span>';
      }).join('<i class="qca-ver-sep">›</i>');
      return [
        E(it.rule.id),
        E(it.rule.name),
        vers,
        E(it.vB.note || '—'),
        it.rule.enabled === false ? '停用' : '现行生效'
      ];
    });
    return arcDocTable(head, body, '', [], widths) +
      arcDocNote('改进项均落在现有规则版本与知识库条目上，不新增考核或审批流程；下一轮用现行版本重跑回溯报告即可看到新成效。') +
      '<div style="margin-top:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcRerunRetro">重跑回溯报告</button>' +
        '<span style="font-size:11.5px;color:#8a94a6">按现行版本重新回放窗口内全部事件</span>' +
      '</div>';
  }

  /* 反哺成效报告正文：纸面文档形态（标题 + 抬头 + 一~五章 + 结论）
     R18–R22：错误率 → 完整率 → 实际成效 → 可复制策略 → 体系改进 */
  function arcFeedbackBody(s) {
    var m = arcFeedbackMetrics();
    var improved = m.items.filter(function (it) { return it.errDelta.cls === 'is-good'; }).length;
    var conclusion;
    if (!m.items.length) {
      conclusion = '规则库中暂无已按回溯结果优化的规则，本期不产生量化成效结论，报告仅列出规则版本与策略沉淀情况。';
    } else if (!m.enough) {
      conclusion = '已优化规则 ' + m.items.length + ' 条；回溯窗口内优化前 ' + m.nA + ' 件、优化后 ' + m.nB +
        ' 件事件，任一段样本不足 ' + m.minSample + ' 件，汇总错误率 / 完整率暂不给出，仅按规则列出分段数值。' +
        '建议延长回溯窗口或积累足够事件后重跑本报告。';
    } else {
      conclusion = '已优化规则 ' + m.items.length + ' 条，在 ' + m.win.from + ' ~ ' + m.win.to + ' 的同一回溯窗口内，' +
        '错误率 ' + arcPct(m.errBefore) + ' → ' + arcPct(m.errAfter) + '（' + m.errDelta.text + '），' +
        '完整率 ' + arcPct(m.compBefore) + ' → ' + arcPct(m.compAfter) + '（' + m.compDelta.text + '），' +
        '错误率改善 ' + improved + ' 条。成效依据为窗口内回溯命中记录，不引入综合得分。';
    }
    var head = [
      '报告编号：' + arcDocNo('QCA-FEED') + '　｜　评估周期：' + m.win.from + ' ~ ' + m.win.to,
      '统计范围：全省 · 全部科室 · 全部处理人　｜　已优化规则 ' + m.items.length + ' 条',
      '生成时间：' + QCC.nowStr() + '　｜　生成方式：系统自动生成'
    ];
    return '<div class="qca-doc">' +
      arcDocHead(ARC_REPORT_CONF.feedback.title, head) +
      arcDocH2('一、错误率量化分析') +
      arcErrBlock(m) +
      arcDocH2('二、完整率量化分析') +
      arcCompBlock(m) +
      arcDocH2('三、实际成效评估') +
      arcEffectBlock(m, s) +
      arcDocH2('四、可复制优化策略形成') +
      arcStrategyBlock(m) +
      arcDocH2('五、质控体系改进支持') +
      arcImproveBlock(m) +
      arcDocH2('六、结论') +
      arcDocPara(conclusion) +
      '</div>';
  }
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

  /* 卡片右上角「配置到规则列表」：已配置过的显示编号徽标，不重复放按钮 */
  function arcOptApplyCtl(it) {
    var st = null;
    if (typeof window.spVerifyImportStateOf === 'function') {
      try { st = window.spVerifyImportStateOf(it.rule.id); } catch (e) { st = null; }
    }
    if (st && st.id) return '<span class="qca-expr-applied">' + QCC.badge('已配置 ' + st.id, 'badge-muted') + '</span>';
    return '<button type="button" class="btn btn-ghost btn-xs qca-expr-apply" data-qcc="arcOptApply" data-arg="' + E(it.rule.id) + '">配置到规则列表</button>';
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
          arcOptApplyCtl(it) +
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
      '<div class="qcc-hint">表达式沿用「字段 运算符 值」的可读形式；优化后表达式为规则库现行生效版本。点卡片右上角「配置到规则列表」把该规则登记进「专科画像 ▸ 画像配置 ▸ 质控规则配置」，已在列表中的显示编号、不重复配置。</div>';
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

  /* 三、四、五段已按需求移除：报告到「二、优化规则的适用场景」为止 */

  function arcOptBody(s) {
    var rows = arcOptRules();
    var optN = rows.filter(function (it) { return it.optimized; }).length;
    var conclusion = '规则库共 ' + s.rulesN + ' 条质控规则，其中 ' + optN + ' 条已按回溯反哺结果完成表达式优化；' +
      '本报告给出规则表达式优化前后对照与适用场景调整。';
    return arcKpis('optimize', s) +
      QCC.panel(ARC_REPORT_CONF.optimize.section1, '<div class="qcc-confirm-body">' + E(conclusion) + '</div>') +
      QCC.panel('一、优化质控规则的表达式', arcOptExprTable(rows)) +
      QCC.panel('二、优化规则的适用场景', arcOptSceneBlock(rows));
  }

  /* 回溯性验证报告正文：纸面文档形态（标题 + 抬头 + 一~四章 + 结论）
     R07–R10：范围与口径 → 偏差清单 → 改进建议 → 治理链路 */
  function arcRetroBody(s) {
    var win = arcWindow();
    var evs = arcEventsIn(win.from, win.to);
    win.eventsN = evs.length;
    var enabled = (QCC.db.rules || []).filter(function (r) { return r.enabled !== false; });
    var rep = enabled.length ? arcRetroHits(win.from, win.to, enabled.map(function (r) { return r.id; }))
      : { hits: [] };
    var hits = rep.hits || [];
    var seen = {}, uniq = [];
    hits.forEach(function (h) {
      if (!seen[h.eventId]) { seen[h.eventId] = 1; uniq.push(h); }
    });
    var deptMap = {};
    hits.forEach(function (h) { if (h.dept) deptMap[h.dept] = 1; });
    var conclusion = hits.length
      ? '在 ' + win.from + ' ~ ' + win.to + ' 窗口内，以 ' + enabled.length + ' 条启用规则回溯校验 ' + evs.length +
        ' 件事件，识别出 ' + uniq.length + ' 件事件存在潜在偏差（共 ' + hits.length + ' 条规则命中），涉及 ' +
        Object.keys(deptMap).length + ' 个科室。建议按「三、改进建议生成」逐字段核对，' +
        '核对结果进入规则库版本与采集模板口径，由下一轮回溯复算成效。'
      : '在 ' + win.from + ' ~ ' + win.to + ' 窗口内，以 ' + enabled.length + ' 条启用规则回溯校验 ' + evs.length +
        ' 件事件，未识别到潜在偏差，本期无需生成字段级改进建议。';
    var head = [
      '报告编号：' + arcDocNo('QCA-RETRO') + '　｜　回溯周期：' + win.from + ' ~ ' + win.to,
      '统计范围：全省 · 全部科室 · 全部处理人　｜　启用规则 ' + enabled.length + ' 条',
      '生成时间：' + QCC.nowStr() + '　｜　生成方式：系统自动生成'
    ];
    return '<div class="qca-doc">' +
      arcDocHead(ARC_REPORT_CONF.retro.title, head) +
      arcDocH2('一、回溯性验证报告生成') +
      arcRetroScope(win, enabled.map(function (r) { return r.id; }), s) +
      arcDocH2('二、偏差识别支持') +
      arcBiasList(hits, win) +
      arcDocH2('三、改进建议生成') +
      arcRetroAdvice(hits) +
      arcDocH2('四、数据治理优化支持') +
      arcGovernChain(s, hits) +
      arcDocH2('五、结论') +
      arcDocPara(conclusion) +
      '</div>';
  }

  function arcReportBody(kind) {
    var s = arcReportStats();
    if (kind === 'optimize') return arcOptBody(s);
    if (kind === 'feedback') return arcFeedbackBody(s);
    return arcRetroBody(s);
  }

  /* 报告弹窗：回溯报告带导出页脚（R11 要求可导出 PDF / 表格）；
     反哺报告的导出走同一个 CSV / PDF 动作，但页脚只留「重跑」与关闭，避免误当成正式报表。 */
  function arcReportFoot(kind) {
    if (kind !== 'retro') return '';
    return '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportCsv">导出表格</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcReportPdf">导出 PDF</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qcc="arcReportClose">关闭</button>';
  }

  function arcReportOpen(kind) {
    ARC_REPORT_KIND = kind;
    var conf = ARC_REPORT_CONF[kind];
    var foot = arcReportFoot(kind);
    reportModal = QCC.modal({
      title: conf.title,
      wide: true,
      body: arcReportBody(kind),
      foot: foot || undefined,
      onClose: function () { reportModal = null; ARC_REPORT_KIND = ''; }
    });
  }

  QCC.actions.arcReportRetro = function () { arcReportOpen('retro'); };
  QCC.actions.arcReportFeedback = function () { arcReportOpen('feedback'); };
  QCC.actions.arcReportOptimize = function () { arcReportOpen('optimize'); };
  QCC.actions.arcReportClose = function () {
    if (reportModal && reportModal.close) reportModal.close();
  };
  /* 报告内「重跑回溯报告」：关掉弹窗并跳到回溯验证页，由用户确认范围后重跑 */
  QCC.actions.arcRerunRetro = function () {
    if (reportModal && reportModal.close) reportModal.close();
    go('qcc-retro');
  };
  /* 偏差清单里的事件编号：直达该偏差事件详情 */
  QCC.actions.arcGoEvent = function (eventId) {
    if (reportModal && reportModal.close) reportModal.close();
    go('qcc-event|' + eventId);
  };
  /* 把报告里的现行规则配置进「专科画像 ▸ 画像配置 ▸ 事中核验规则库」：
     规则本体在 specialty-portrait.js 的 _spVerifyRules，带 srcId 去重、写 localStorage 持久化。 */
  QCC.actions.arcOptApply = function (ruleId) {
    var row = arcOptRules().filter(function (it) { return it.rule.id === ruleId; })[0];
    if (!row) return;
    if (typeof window.spVerifyImportFromOptimize !== 'function') {
      QCC.toast('质控规则配置未加载，暂不能配置', 'error');
      return;
    }
    var res = window.spVerifyImportFromOptimize({
      srcId: ruleId, name: row.rule.name, expr: row.to, tpl: row.rule.tpl,
      enabled: row.rule.enabled !== false, note: row.note
    });
    if (!res || (!res.ok && !res.dup)) {
      QCC.toast((res && res.msg) || '配置失败', 'error');
      return;
    }
    /* 弹窗 body 是静态 HTML：就地替换按钮为已配置徽标，不重开弹窗 */
    Array.prototype.slice.call(document.querySelectorAll('.qcc-modal [data-qcc="arcOptApply"]')).forEach(function (b) {
      if (b.getAttribute('data-arg') !== ruleId) return;
      var span = document.createElement('span');
      span.className = 'qca-expr-applied';
      span.innerHTML = QCC.badge('已配置 ' + res.id, 'badge-muted');
      b.parentNode.replaceChild(span, b);
    });
    QCC.toast(res.dup ? res.msg : ('规则 ' + ruleId + ' 已配置到质控规则配置：' + res.id));
  };

  /* 优化配置报告的 CSV：两段内容按段落铺平，便于在 Excel 里逐段查看 */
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
    return out;
  }

  /* 回溯报告的 CSV：与正文五段一一对应（范围 / 偏差清单 / 建议 / 治理链路） */
  function arcRetroCsvRows() {
    var s = arcReportStats();
    var win = arcWindow();
    var evs = arcEventsIn(win.from, win.to);
    win.eventsN = evs.length;
    var enabled = (QCC.db.rules || []).filter(function (r) { return r.enabled !== false; });
    var rep = enabled.length ? arcRetroHits(win.from, win.to, enabled.map(function (r) { return r.id; })) : { hits: [] };
    var hits = rep.hits || [];
    var seen = {}, uniq = [];
    hits.forEach(function (h) { if (!seen[h.eventId]) { seen[h.eventId] = 1; uniq.push(h); } });
    var ruleIds = {}, deptMap = {};
    hits.forEach(function (h) { ruleIds[h.ruleId] = 1; if (h.dept) deptMap[h.dept] = 1; });
    /* 规则范围与页面同口径：本次回溯实际执行的启用规则，而不是有命中的规则 */
    var ids = enabled.map(function (r) { return r.id; }).sort();

    var out = [
      ['回溯性验证与偏差分析报告'],
      ['生成时间', QCC.nowStr(), '生成人', QCC.currentUserLabel()],
      ['数据口径', '样例信号推导，不作正式统计口径'],
      [],
      ['一、回溯性验证报告生成'],
      ['回溯时间范围', win.from + ' ~ ' + win.to],
      ['规则范围', ids.length ? ids.join('、') : '全部启用规则'],
      ['规则版本', ids.map(function (id) {
        var r = QCC.findRule(id); return id + ' ' + (r ? arcRuleVerText(r) : '');
      }).join('、')],
      ['窗口内事件数', evs.length],
      ['命中事件数', uniq.length],
      ['命中规则条数', hits.length],
      ['涉及科室', Object.keys(deptMap).join('、')],
      ['覆盖归档记录', s.archivesN],
      [],
      ['二、偏差识别支持'],
      ['规则编号', '规则名称', '涉及字段', '命中条数', '涉及科室', '来源事件']
    ];
    var map = {}, order = [];
    hits.forEach(function (h) {
      if (!map[h.ruleId]) {
        map[h.ruleId] = { ruleId: h.ruleId, ruleName: h.ruleName, field: h.field, n: 0, depts: {}, evs: [] };
        order.push(h.ruleId);
      }
      map[h.ruleId].n++;
      if (h.dept) map[h.ruleId].depts[h.dept] = 1;
      map[h.ruleId].evs.push(h.eventId);
    });
    order.sort(function (a, b) { return map[b].n - map[a].n; });
    order.forEach(function (id) {
      var m = map[id];
      out.push([m.ruleId, m.ruleName, m.field, m.n, Object.keys(m.depts).join('、'), m.evs.join(' ')]);
    });
    out.push([]);
    out.push(['三、改进建议生成']);
    out.push(['字段', '命中条数', '涉及规则', '建议内容']);
    var fmap = {}, forder = [];
    hits.forEach(function (h) {
      var k = h.field || '未标注字段';
      if (!fmap[k]) { fmap[k] = { n: 0, rules: {} }; forder.push(k); }
      fmap[k].n++;
      fmap[k].rules[h.ruleId] = 1;
    });
    forder.sort(function (a, b) { return fmap[b].n - fmap[a].n; });
    forder.forEach(function (f) {
      out.push([f, fmap[f].n, Object.keys(fmap[f].rules).join('、'),
        ARC_FIELD_ADVICE[f] || ('对「' + f + '」字段开展专项核对，明确取值口径并回写采集端校验。')]);
    });
    out.push([]);
    out.push(['四、数据治理优化支持']);
    out.push(['偏差识别', hits.length + ' 条命中 / ' + Object.keys(fmap).length + ' 个字段']);
    out.push(['改进建议', Object.keys(fmap).length + ' 项字段级建议']);
    out.push(['反馈规则库', arcOptRules().filter(function (it) { return it.optimized; }).length + ' 条规则已迭代']);
    out.push(['模板与口径', arcOptTemplates(arcOptRules()).length + ' 个模板同步']);
    out.push(['成效评估', '命中闭环 ' + hits.filter(function (h) { return h.status === '已验证' || h.status === '关闭'; }).length + ' 件']);
    return out;
  }

  /* 反哺报告的 CSV：错误率 / 完整率 / 成效 / 策略 / 体系改进 */
  function arcFeedbackCsvRows() {
    var s = arcReportStats();
    var m = arcFeedbackMetrics();
    var out = [
      ['反哺成效评估与优化策略'],
      ['生成时间', QCC.nowStr(), '生成人', QCC.currentUserLabel()],
      ['数据口径', '样例信号推导，不作正式统计口径'],
      ['回溯窗口', m.win.from + ' ~ ' + m.win.to, '窗口内事件数', m.N],
      [],
      ['一、错误率量化分析'],
      ['规则编号', '规则名称', '起始版本', '优化前错误率', '优化后错误率', '变化量', '分子', '分母', '来源']
    ];
    m.items.forEach(function (it) {
      out.push([it.rule.id, it.rule.name, 'v' + it.vA.no, arcPct(it.errBefore), arcPct(it.errAfter),
        it.errDelta.text, it.hits, it.N, '同范围已有回溯记录 · 样例推导']);
    });
    out.push([]);
    out.push(['二、完整率量化分析']);
    out.push(['规则编号', '规则名称', '优化前完整率', '优化后完整率', '变化量', '分子', '分母', '来源']);
    m.items.forEach(function (it) {
      out.push([it.rule.id, it.rule.name, arcPct(it.compBefore), arcPct(it.compAfter),
        it.compDelta.text, it.N - it.hits, it.N, '同范围已有回溯记录 · 样例推导']);
    });
    out.push([]);
    out.push(['三、实际成效评估']);
    var improved = m.items.filter(function (it) { return it.errDelta.cls === 'is-good'; }).length;
    var flat = m.items.filter(function (it) { return it.errDelta.cls === 'is-flat'; }).length;
    var worse = m.items.filter(function (it) { return it.errDelta.cls === 'is-bad'; }).length;
    out.push(['已优化规则', m.items.length, '错误率改善', improved, '持平', flat, '恶化', worse]);
    out.push(['证据范围', m.win.from + ' ~ ' + m.win.to, '窗口内事件', m.N,
      '命中合计', m.items.reduce(function (a, it) { return a + it.hits; }, 0)]);
    out.push(['结论边界', '规则表达式不真解析；无样本显示「暂无可评估数据」，不以估算值代替']);
    out.push([]);
    out.push(['四、可复制优化策略形成']);
    out.push(['规则编号', '规则名称', '版本', '所属模板', '策略内容', '来源条目']);
    var kbList = arcStrategyEntries();
    m.items.forEach(function (it) {
      var refs = kbList.filter(function (k) { return String(k.problem || '').indexOf(it.rule.id) >= 0; })
        .map(function (k) { return k.id + ' · ' + k.createdAt; });
      out.push([it.rule.id, it.rule.name, 'v' + it.vA.no + ' → v' + it.vB.no, it.rule.tpl || '',
        it.vB.note || '', refs.join('；') || '暂无沉淀条目']);
    });
    out.push([]);
    out.push(['五、质控体系改进支持']);
    out.push(['规则编号', '规则名称', '版本链', '最近修订说明', '状态']);
    m.items.forEach(function (it) {
      out.push([it.rule.id, it.rule.name,
        (it.rule.versions || []).map(function (v) { return 'v' + v.no + '(' + String(v.at || '').slice(0, 10) + ')'; }).join(' › '),
        it.vB.note || '', it.rule.enabled === false ? '停用' : '现行生效']);
    });
    return out;
  }

  function arcReportCsvRows(kind) {
    if (kind === 'optimize') return arcOptCsvRows(arcReportStats());
    if (kind === 'feedback') return arcFeedbackCsvRows();
    return arcRetroCsvRows();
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
  /* 列表「查看」：直接打开该归档记录对应的画像快照只读详情页，页面与「历史快照 → 查看详情」
     完全一致（专科画像脚本提供 _spSnapViewArchive）；脚本未加载或找不到患者时回落到原归档详情页。 */
  QCC.actions.arcView = function (id) {
    if (!id) return;
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (typeof window._spSnapViewArchive === 'function' && window._spSnapViewArchive(id)) {
      QCC.archiveLog(id, '查看', '查看终末画像快照（' + (a.status === '已归档' ? '只读' : '待归档') + '）');
      return;
    }
    VIEW_ONCE = id;
    go('qcc-archived|' + id);
  };
  QCC.actions.arcBack = function () { go('qcc-archives'); };

  /* 「通过质控并归档」：在列表右侧打开质控抽屉，不离开列表；抽屉里判定通过即自动归档。
     抽屉按「预警记录 → 质控意见 → 审核记录」排列，沿用偏差事件处理抽屉的交互方式。 */
  QCC.actions.arcSnapshot = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档，只读，不能再质控', 'error'); return; }
    openQcDrawer(id);
  };

  /* 「留痕」：按 查看 / 质控 / 归档 三类分栏展示该记录的操作记录。
     留痕本身是审计日志（只追加），弹窗里只读展示，不提供任何编辑入口。 */
  var ARC_LOG_GROUPS = [
    { key: 'view', label: '查看记录', types: ['查看'] },
    { key: 'qc', label: '质控记录', types: ['生成快照', '生成最终快照', '一致性校验', '差异选值', '质控通过', '退回整改'] },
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
      : '<div class="qca-log-empty">暂无' + E(label) + '</div>';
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
      ' · 共 <b>' + logs.length + '</b> 条操作记录</div>' +
      QCC.alert('操作明细为审计日志，只读不可修改。', 'info');

    var body = head + ARC_LOG_GROUPS.map(function (g) {
      return arcLogSection(g.label, buckets[g.key]);
    }).join('');

    QCC.modal({
      title: '操作明细 · ' + (a.patient || a.id),
      wide: true,
      body: body,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>'
    });
  };

  /* 质控结果选择：通过 / 退回整改。通过前必须先在上方差异表选定全部口径；
     退回整改必须填写问题说明。提交后由 QCC.doQc 写回结果与留痕。 */
  function qcResultFields() {
    return '<div class="qca-qc-form" data-field="arcQcForm">' +
      '<div class="form-group">' +
        '<label>质控结果 <span class="qcc-req">*</span></label>' +
        '<div class="qcc-radio-group">' +
          '<label class="qcc-radio"><input type="radio" name="arcQcResult" value="通过">' +
            '通过（数据一致，可归档）</label>' +
          '<label class="qcc-radio"><input type="radio" name="arcQcResult" value="退回整改">' +
            '退回整改（存在问题，整改后重新质控）</label>' +
        '</div>' +
        '<div class="qcc-hint">选择「通过」前，须先在上方差异表中逐字段选定统一取值；退回整改必须填写问题说明。</div>' +
      '</div>' +
      '<div class="form-group" style="margin-top:10px">' +
        '<label for="arcQcNote">质控说明 <span class="qcc-muted">（退回整改必填）</span></label>' +
        '<textarea id="arcQcNote" class="qca-qc-input" rows="3" ' +
          'placeholder="退回整改时写明存在的问题与整改要求；通过时可填写备注"></textarea>' +
      '</div>' +
      '</div>';
  }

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
        (a.status === '已归档' ? ''
          : a.qcResult === '通过' ? ' <span class="qcc-muted">（已通过，待归档）</span>'
            : ' <span class="qcc-muted">（本轮待执行）</span>')) +
      kv('质控结果', qcStatusBadge(a) +
        (a.qcBy ? ' <span class="qcc-muted">' + E(a.qcBy) + ' · ' + E(a.qcAt || '—') + '</span>' : '')) +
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

  /* ---------------- 质控预警：统一沉淀到偏差事件 ---------------- */
  var ARC_LEVEL_LABEL = { '一般': '提示', '重要': '警告', '严重': '严重' };

  /* 归档记录的关联预警只认偏差事件池：terminalPortrait=true 且带本归档 ID。
     不另建预警数组，事件后续的指派、修正、验证、关闭就是这条预警的处理进度。 */
  function archiveAlerts(archiveId) {
    return (QCC.db.events || []).filter(function (e) {
      if (!e || e.terminalPortrait !== true) return false;
      return e.archiveId === archiveId || (e.recordRef || {}).archiveId === archiveId;
    });
  }
  QCC.archiveAlerts = archiveAlerts;

  function alertPanel(a) {
    var list = archiveAlerts(a.id);
    if (!list.length) {
      return QCC.panel('关联预警记录',
        '<div class="qca-warn-empty">暂无关联预警记录。质控退回整改时，发现的问题会自动登记为预警并进入「偏差事件」。</div>');
    }
    var rows = list.map(function (e) {
      var sev = e.severity || '一般';
      var sevMeta = QCC.SEVERITY_META[sev] || { cls: 'badge-neutral' };
      var stMeta = QCC.STATUS_META[e.status] || { cls: 'badge-neutral' };
      var roundRaw = e.archiveRound != null ? e.archiveRound : (e.recordRef || {}).archiveRound;
      var round = Number(roundRaw);
      var roundText = roundRaw != null && roundRaw !== '' && isFinite(round) ? '第 ' + round + ' 轮' : '—';
      var full = e.description || e.summary || '';
      return '<tr>' +
        '<td class="qcc-nowrap"><span class="qcc-mono">' + E(e.id) + '</span></td>' +
        '<td class="qcc-nowrap"><span class="qca-round-chip">' + E(roundText) + '</span></td>' +
        '<td class="qca-warn-summary" title="' + E(full) + '">' + E(e.summary || '—') + '</td>' +
        '<td class="qcc-nowrap">' + QCC.badge(ARC_LEVEL_LABEL[sev] || ARC_LEVEL_LABEL['一般'], sevMeta.cls) + '</td>' +
        '<td class="qcc-nowrap">' + QCC.badge(e.status || '处理中', stMeta.cls) + '</td>' +
        '<td class="qcc-nowrap qca-warn-time">' + E(e.createdAt || '—') + '</td>' +
        '<td class="qcc-nowrap">' + opBtn('查看事件', 'evOpen', e.id, 'btn-ghost') + '</td>' +
        '</tr>';
    }).join('');
    return QCC.panel('关联预警记录',
      '<div class="qca-warn-sum">共 <b>' + list.length + '</b> 条，均为质控退回时登记的问题。预警已同步到「偏差事件」，处理状态以事件为准；点击「查看事件」可查看完整记录并跟进整改。</div>' +
      '<div class="table-wrap"><table class="data-table qca-warn-table"><thead><tr>' +
        '<th>预警编号</th><th>质控轮次</th><th>问题记录</th><th>告警级别</th><th>处理状态</th><th>生成时间</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>');
  }

  function sentenceEnd(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    return /[。！？.!?；;]$/.test(t) ? t : t + '。';
  }

  /* 提交「退回整改」成功后调用：每处不一致各生成一条预警；没有字段差异时，质控说明本身生成一条。
     带 alertKey 幂等：同一归档、同一轮、同一问题只登记一次；后续轮次重新出现的问题会另立新事件，保留全过程。 */
  function recordReturnAlerts(a, chk, note, round) {
    var created = [];
    var diffs = (chk && chk.diffs) || [];
    function addAlert(key, data) {
      var exists = (QCC.db.events || []).some(function (e) { return e && e.alertKey === key; });
      if (exists) return;
      var ev = QCC.createEvent(data);
      ev.archiveId = a.id;
      ev.archiveRound = round;
      ev.alertKey = key;
      ev.sourceModule = 'terminal-archive';
      ev.qcEvidence = data.qcEvidence || [];
      created.push(ev);
    }
    function run() {
      var rec = arcRecordOf(a) || {};
      var ref = {
        patient: a.patient || '',
        cardNo: rec.reportCardNo || '',
        recordId: rec.id || a.tumorId || '',
        city: rec.city || '',
        archiveId: a.id,
        archiveRound: round
      };
      diffs.forEach(function (d) {
        var label = QCC.fieldLabel(d.key);
        var pairs = (d.values || []).map(function (x) {
          var v = String(x.value == null ? '' : x.value).trim();
          return x.source + '：' + (v || '（空）');
        }).join('；');
        var desc = '第 ' + round + ' 轮终末画像质控退回整改。字段「' + label + '」存在多源不一致：' + pairs + '。';
        if (note) desc += '质控说明：' + sentenceEnd(note);
        desc += '本次仅登记预警，未自动改写任何数据源；请核实原始资料后整改。';
        addAlert('ARC|' + a.id + '|' + round + '|DIFF|' + d.key, {
          summary: '终末画像质控退回：' + label + '多源不一致',
          description: desc,
          recordRef: ref,
          severity: '重要',
          source: '终末画像质控',
          trigger: 'import',
          ruleCode: 'ARC-QC-DIFF',
          portraitField: d.key,
          portraitFieldLabel: label,
          terminalPortrait: true,
          qcEvidence: (d.values || []).map(function (x) { return { source: x.source, value: x.value }; })
        });
      });
      if (!diffs.length) {
        var brief = note.length > 36 ? note.slice(0, 36) + '…' : note;
        var manualDesc = '第 ' + round + ' 轮终末画像质控退回整改。质控说明：' + sentenceEnd(note) +
          '本次仅登记预警，未自动改写任何数据源；请核实原始资料后整改。';
        addAlert('ARC|' + a.id + '|' + round + '|NOTE', {
          summary: '终末画像质控退回：' + brief,
          description: manualDesc,
          recordRef: ref,
          severity: '重要',
          source: '终末画像质控',
          trigger: 'import',
          ruleCode: 'ARC-QC-NOTE',
          portraitField: '',
          portraitFieldLabel: '质控说明',
          terminalPortrait: true
        });
      }
    }
    /* 同一次退回可能拆成多条事件：通知合并成一条摘要，避免审核人一次收到一串待指派 */
    if (typeof QCC.batchNotify === 'function') QCC.batchNotify(run);
    else run();
    if (created.length) QCC.save();
    return created;
  }

  /* ==================== 列表右侧质控抽屉 ====================
     内容顺序参照偏差事件处理抽屉：预警记录（问题）→ 质控意见（动作）→ 审核记录（留痕）。
     抽取 restore 的旧归档日志只用于回显，不写库；每次提交仍由 QCC.doQc 与 recordReturnAlerts 落库。 */
  var QC_DRAWER = { id: '', handle: null };
  var QC_NOTE_PREFIX_RE = /^\s*第\s*\d+\s*轮质控(?:通过|退回整改)\s*(?:[·•]\s*)?/;

  function qcDrawerAlive() {
    return !!(QC_DRAWER.handle && QC_DRAWER.handle.el && document.body.contains(QC_DRAWER.handle.el));
  }

  function qcDrawerPaint() {
    if (!QC_DRAWER.id || !qcDrawerAlive()) return;
    var a = QCC.findArchive(QC_DRAWER.id);
    if (!a) { return; }
    var body = QC_DRAWER.handle.el.querySelector('.qcc-drawer-body');
    if (body) body.innerHTML = qcDrawerBody(a);
  }

  /* 重绘抽屉背后的列表，但把透明遮罩和抽屉原样挂回去，提交后不闪退、不丢滚动位置 */
  function qcRerenderWithDrawer() {
    var host = el('pageContainer');
    if (!host || !QCC.currentPageId) return;
    var floats = Array.prototype.slice.call(host.querySelectorAll(':scope > .qcc-mask'));
    floats.forEach(function (m) { host.removeChild(m); });
    host.innerHTML = QCC.renderPage(QCC.currentPageId);
    floats.forEach(function (m) { host.appendChild(m); });
    if (typeof QCC.syncBell === 'function') QCC.syncBell();
  }

  function openQcDrawer(id) {
    if (qcDrawerAlive()) {
      if (QC_DRAWER.id === id) { qcDrawerPaint(); return; }
      var old = QC_DRAWER.handle;
      QC_DRAWER.handle = null;
      old.close();
    }
    QC_DRAWER.id = id;
    var handle = QCC.drawer({
      title: '终末画像质控 · ' + id,
      body: '',
      onClose: function () {
        /* 用户关闭抽屉时刷新背后的列表；被切页/归档重绘时句柄已不在文档中，不重复渲染 */
        if (QC_DRAWER.handle === handle) {
          QC_DRAWER.id = '';
          QC_DRAWER.handle = null;
          if (QCC.currentPageId === 'qcc-archives') QCC.rerender();
        }
      }
    });
    QC_DRAWER.handle = handle;
    qcDrawerPaint();
  }

  /* 只读聚合本轮与历史轮次的审核结论。新数据取 doQc 写入的明确日志；
     历史归档记录若只有归档日志里的「第 R 轮质控通过」摘要，则补一条通过记录用于回显。 */
  function qcReviewRecords(a) {
    var logs = a.logs || [];
    var records = [];
    var explicitPass = {};
    logs.forEach(function (l, idx) {
      if (!l || (l.type !== '退回整改' && l.type !== '质控通过')) return;
      var round = Number(l.round);
      if (!(round > 0)) {
        var rm = /第\s*(\d+)\s*轮/.exec(l.note || '');
        round = rm ? Number(rm[1]) : null;
      }
      var isPass = l.type === '质控通过';
      records.push({
        round: round,
        result: isPass ? '通过' : '退回整改',
        note: String(l.note || '').replace(QC_NOTE_PREFIX_RE, '').replace(/^\s+|\s+$/g, ''),
        by: l.by || '—',
        t: l.t || '—',
        seq: idx
      });
      if (isPass && round != null) explicitPass[round] = true;
    });
    logs.forEach(function (l, idx) {
      if (!l || l.type !== '归档') return;
      var m = /第\s*(\d+)\s*轮质控通过/.exec(l.note || '');
      if (!m) return;
      var r = Number(m[1]);
      if (explicitPass[r]) return;
      explicitPass[r] = true;
      records.push({
        round: r,
        result: '通过',
        note: '',
        by: l.by || '—',
        t: l.t || '—',
        seq: idx + 100000
      });
    });
    records.sort(function (x, y) {
      var rx = x.round == null ? 0 : x.round;
      var ry = y.round == null ? 0 : y.round;
      if (rx !== ry) return ry - rx;
      var tx = String(x.t || ''), ty = String(y.t || '');
      if (tx !== ty) return tx < ty ? 1 : -1;
      return y.seq - x.seq;
    });
    return records;
  }

  function qcDrawerWarningsHtml(a) {
    var list = archiveAlerts(a.id);
    var rows = list.length
      ? list.map(function (e) {
          var round = e.archiveRound != null ? e.archiveRound : (e.recordRef || {}).archiveRound;
          var tag = round != null
            ? '<span class="qca-round-chip">第 ' + E(round) + ' 轮</span>'
            : '<span class="qca-round-chip">关联预警</span>';
          /* 描述原文以「第 R 轮…」开头，左边轮次标记已表达，正文去掉前缀避免重复 */
          var desc = String(e.description || e.summary || '—').replace(/^\s*第\s*\d+\s*轮\s*/, '');
          return '<div class="qca-d-warn">' + tag +
            '<span class="qca-d-warn-text">' + E(desc) + '</span></div>';
        }).join('')
      : '<div class="qca-d-empty">暂无预警记录。质控退回整改时，发现的问题会登记为预警并进入「偏差事件」。</div>';
    return '<section class="qca-d-sec">' +
      '<div class="qca-d-sec-hd">预警记录' +
        (list.length ? '<span class="qca-d-count">' + list.length + ' 条</span>' : '') +
      '</div>' +
      '<div class="qca-d-desc">' + rows + '</div>' +
    '</section>';
  }

  /* 抽屉只承载预警记录、质控意见与审核记录，不再展示多源口径选择。
     多源比对与口径统一仍保留在完整质控页；未统一的记录不能在抽屉里直接通过。 */
  function qcDrawerActionHtml(a) {
    return '<div class="qca-d-action">' +
      '<label class="qca-d-label" for="arcQcNote">质控意见<span class="qca-d-hint">退回整改时必填，通过时可选填</span></label>' +
      '<textarea id="arcQcNote" class="qca-d-input" rows="4" ' +
        'placeholder="填写质控意见，如「病理分级与病理组织学报告不一致，请核对原件后整改」"></textarea>' +
      '<div class="qca-d-foot">' +
        '<button type="button" class="btn qca-d-reject" data-qcc="arcQcSubmit" data-arg="' + E(a.id) + '" data-result="退回整改">退回整改</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="arcQcSubmit" data-arg="' + E(a.id) + '" data-result="通过">通过质控并归档</button>' +
      '</div>' +
    '</div>';
  }

  function qcDrawerPassHtml(a) {
    var round = a.qcRound || QCC.qcRoundDone(a) || 1;
    return '<div class="qca-d-action qca-d-pass">' +
      '<div class="qca-d-pass-text">第 ' + E(round) + ' 轮质控已通过，可确认归档。归档后详情只读。</div>' +
      '<div class="qca-d-foot">' +
        '<button type="button" class="btn btn-primary" id="qcaArchiveBtn" data-qcc="arcArchive" data-arg="' + E(a.id) + '">确认归档</button>' +
      '</div>' +
    '</div>';
  }

  function qcDrawerHistoryHtml(a) {
    var records = qcReviewRecords(a);
    var rows = records.length
      ? records.map(function (r) {
          var roundLabel = r.round == null ? '轮次未记录' : '第 ' + r.round + ' 轮';
          var isPass = r.result === '通过';
          var note = r.note || '未填写质控意见';
          return '<div class="qca-d-record">' +
            '<div class="qca-d-record-hd">' +
              '<span class="qca-round-chip">' + E(roundLabel) + '</span>' +
              QCC.badge(r.result, isPass ? 'badge-success' : 'badge-warning') +
            '</div>' +
            '<div class="qca-d-record-row">' +
              '<span class="qca-d-record-k">质控意见</span>' +
              '<span class="qca-d-record-v' + (r.note ? '' : ' is-empty') + '">' + E(note) + '</span>' +
            '</div>' +
            '<div class="qca-d-record-meta">审核人 ' + E(r.by) + ' · ' + E(r.t) + '</div>' +
          '</div>';
        }).join('')
      : '<div class="qca-d-empty qca-d-record-empty">暂无审核记录</div>';
    return '<section class="qca-d-sec">' +
      '<div class="qca-d-sec-hd">审核记录' +
        (records.length ? '<span class="qca-d-count">' + records.length + ' 条</span>' : '') +
      '</div>' +
      '<div class="qca-d-records">' + rows + '</div>' +
    '</section>';
  }

  /* 跨源一致性校验（方案 R24）：抽屉里给出校验结论与差异证据，满足 R24「校验字段数、
     各源取值、差异数可见」。口径选择仍留在完整质控页（抽屉不承载口径单选是既定设计，
     见 specialty-portrait-snap-final 的 noSourcePicker 断言），这里只给跳转入口。 */
  function qcDrawerConsistencyHtml(a, chk) {
    var sources = a.sources || [];
    var diffN = chk.diffs.length;
    var head = '<div class="qca-d-sec-hd">跨源一致性校验' +
      '<span class="qca-d-count">' + chk.fields + ' 字段 / ' + diffN + ' 处差异</span></div>';
    if (!sources.length) {
      return '<section class="qca-d-sec">' + head +
        '<div class="qca-d-empty">该记录没有多源数据，无法做跨源比对。</div></section>';
    }
    var desc = diffN
      ? '<div class="qca-d-desc">共校验 <b>' + chk.fields + '</b> 个字段，发现 <b>' + diffN +
        '</b> 处跨源不一致。差异不自动修复，需进入完整质控页逐项选定归档口径后再判定通过。</div>'
      : '<div class="qca-d-desc">共校验 <b>' + chk.fields + '</b> 个字段，各数据源取值一致，无需人工定口径。</div>';

    /* 差异证据：字段 + 各源取值，只读展示，不给单选 */
    var rows = diffN ? '<div class="qca-d-diffs">' + chk.diffs.map(function (d) {
      var cells = (d.values || []).map(function (x) {
        var v = x.value == null || x.value === '' ? '<span class="qcc-muted">（空）</span>' : E(x.value);
        return '<div class="qca-d-src"><span class="qca-d-src-k">' + E(x.source) + '</span>' +
          '<span class="qca-d-src-v">' + v + '</span></div>';
      }).join('');
      return '<div class="qca-d-diff">' +
        '<div class="qca-d-diff-hd">' + E(QCC.fieldLabel(d.key)) + '</div>' +
        '<div class="qca-d-srcs">' + cells + '</div>' +
      '</div>';
    }).join('') + '</div>' : '';

    return '<section class="qca-d-sec">' + head + desc + rows + '</section>';
  }

  function qcDrawerBody(a) {
    var passed = a.qcResult === '通过';
    var chk = QCC.checkConsistency(a.id) || { fields: 0, diffs: [], ok: true };
    return '<div class="qca-d-body">' +
      qcDrawerConsistencyHtml(a, chk) +
      qcDrawerWarningsHtml(a) +
      (passed ? qcDrawerPassHtml(a) : qcDrawerActionHtml(a)) +
      qcDrawerHistoryHtml(a) +
    '</div>';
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
    var qcPassed = a.qcResult === '通过';

    var summary = chk.ok
      ? '共校验 ' + chk.fields + ' 个字段，未发现不一致。'
      : '共校验 ' + chk.fields + ' 个字段，发现 ' + chk.diffs.length + ' 处不一致。';
    if (!readOnly && !qcPassed) {
      summary += chk.ok
        ? '请选择质控结果并提交。'
        : '需逐字段选定以哪个数据源的值为准，并在下方选择质控结果。';
    }

    var body = '';

    /* 质控轮次：待归档未通过 = 本次是第几轮（待执行）；通过/已归档 = 已完成轮次 */
    body += '<div class="qca-round-line"><span class="qca-round-chip">' +
      E(QCC.qcRoundText(a)) + '</span>' + qcStatusBadge(a) + '<span class="qcc-muted">' +
      (readOnly
        ? '该记录归档时完成第 ' + QCC.qcRoundOf(a) + ' 轮质控'
        : qcPassed
          ? '本轮质控已通过，待确认归档'
          : '本次质控为第 ' + QCC.qcRoundOf(a) + ' 轮' +
            (QCC.qcRoundDone(a) ? '（此前已完成 ' + QCC.qcRoundDone(a) + ' 轮）' : '（首次质控）')) +
      '</span></div>';

    if (!readOnly && a.qcResult === '退回整改' && a.qcNote) {
      /* 说明本身可能已带句末标点，去掉末尾再统一补一个句号，避免出现「。。」 */
      var noteInline = String(a.qcNote).replace(/[。.；;！!？?]+$/, '');
      body += QCC.alert('上一轮质控结果：退回整改。问题说明：' + E(noteInline) + '。整改后请重新提交质控结果。', '');
    } else if (!readOnly && qcPassed) {
      body += QCC.alert('第 ' + E(a.qcRound) + ' 轮质控通过，可确认归档。' +
        (a.qcNote ? ' 说明：' + E(a.qcNote) : ''), 'info');
    }

    if (readOnly) {
      body += QCC.alert('该记录已于 ' + (a.archivedAt || '—') + ' 归档，详情页只读，不提供任何修改入口；如需更正请走质控事件流程。', 'info');
    }

    /* 已有预警时把关联记录提到最前，退回后第一眼能看到上次发现的问题；
       尚无预警时沿用原布局，把空态放在一致性结论之后，不抢数据对比的位置。 */
    var alertHtml = alertPanel(a);
    var hasAlerts = archiveAlerts(a.id).length > 0;
    body += (hasAlerts ? alertHtml : '') +
      infoPanel(a) +
      QCC.alert(summary, chk.ok ? 'info' : '') +
      (hasAlerts ? '' : alertHtml) +
      QCC.panel('多栏数据源对比', compareTable(a, chk, readOnly));

    if (!readOnly) {
      if (qcPassed) {
        var missing = chk.diffs.length;
        body += '<div class="qca-archive-bar">' +
          '<span class="qca-archive-hint' + (missing === 0 ? ' is-ok' : '') + '" id="qcaArchiveHint">' +
            (missing
              ? '还有 ' + missing + ' 处差异未选定取值，全部选完方可归档'
              : '质控已通过，可确认归档') +
          '</span>' +
          '<button type="button" class="btn btn-primary" id="qcaArchiveBtn" data-qcc="arcArchive"' +
            ' data-arg="' + E(a.id) + '"' + (missing ? ' disabled' : '') + '>确认归档</button>' +
          '</div>';
      } else {
        /* R24：差异逐项选值后必须能「重新校验」。复校入口只在有差异时出现，
           结论落在 qcaRecheckBox，差异未归零不给归档。 */
        var recheck = chk.diffs.length
          ? '<div class="qca-recheck-bar">' +
              '<button type="button" class="btn" data-qcc="arcRecheckNow" data-arg="' + E(a.id) + '">' +
                '重新校验</button>' +
              '<span class="qcc-muted">选定口径后点此复校，差异归零方可归档</span>' +
            '</div>' +
            '<div class="qcc-alert" id="qcaRecheckBox">尚未重新校验：' + chk.diffs.length +
              ' 处差异待逐项选定归档取值。</div>'
          : '';
        body += QCC.panel('提交质控结果', qcResultFields() + recheck +
          '<div class="qca-qc-actions">' +
            '<button type="button" class="btn btn-primary" data-qcc="arcQcSubmit" data-arg="' +
              E(a.id) + '">提交质控结果</button>' +
          '</div>');
      }
    }

    if (readOnly || (a.logs || []).length) {
      body += QCC.panel('操作记录（审计留痕）', QCC.timeline(a.logs));
    }

    /* 详情页也给出导出入口：R29 要求导出随「已归档快照」出现，
       用户从列表点进详情后不必退回列表才能导出。导出对所有记录开放，待归档也可导出。 */
    var actions = back + ' ' + opBtn('导出快照', 'arcExport', a.id, readOnly ? 'btn-primary' : '');

    return QCC.page({
      id: pageId,
      title: readOnly ? '归档详情' : '质控',
      sub: (a.patient || '—') + ' ｜ ' + (a.dept || '—') + ' ｜ ' + a.id +
        (readOnly ? ' ｜ 已归档，只读' : ' ｜ 待归档'),
      actions: actions,
      body: body
    });
  }

  /* R24 要求「差异逐项选值并重新校验，不自动修复」。此前只有选值 + 按钮置灰，
     选完直接归档，跳过了「重新校验」这一步。这里补上：把已选口径回放一遍重跑校验，
     差异未归零就不放行，并把复校结论留在页面上。
     ARC_RECHECK_OK 记录「哪份口径已经复校通过」：改选任何一项都会让旧结论失效，
     判定通过时据此确认复校确实做过，而不是按选值状态自动放行。 */
  var ARC_RECHECK_OK = {};

  function arcPickSig(id, resolved) {
    var keys = Object.keys(resolved || {}).sort();
    return id + '|' + keys.map(function (k) { return k + '=' + resolved[k]; }).join('&');
  }

  function arcRecheck(id, resolved) {
    var a = QCC.findArchive(id);
    if (!a) return null;
    var base = QCC.checkConsistency(id);
    if (!base) return null;
    var picked = resolved || {};
    var remain = [], filled = 0;
    base.diffs.forEach(function (d) {
      var v = picked[d.key];
      if (v == null || v === '') remain.push({ key: d.key, label: QCC.fieldLabel(d.key), why: '未选定取值' });
      else filled++;
    });
    /* 已选齐时按统一口径回放一遍：所有源都取同一个值，差异必然归零。
       这里显式复算而不是假定归零，口径写错（如空值）仍会被判为残留。 */
    if (!remain.length) {
      base.diffs.forEach(function (d) {
        var v = String(picked[d.key]);
        if (v === '') remain.push({ key: d.key, label: QCC.fieldLabel(d.key), why: '口径值无效' });
      });
    }
    return {
      fields: base.fields,
      diffs: base.diffs.length,
      pickedN: filled,
      remain: remain,
      sig: arcPickSig(id, picked),
      ok: remain.length === 0
    };
  }
  QCC.arcRecheck = arcRecheck;
  /* 供测试与「重新打开页面」场景清空复校结论缓存 */
  QCC.__clearRecheck = function () {
    Object.keys(ARC_RECHECK_OK).forEach(function (k) { delete ARC_RECHECK_OK[k]; });
  };

  /* 重新校验：读页面已选口径 → 复校 → 刷新提示区与按钮状态，不整页重渲染 */
  QCC.actions.arcRecheckNow = function (idArg, btn) {
    var root = (btn && btn.closest && btn.closest('.qca-qc-form')) || document;
    var id = idArg || (btn && btn.getAttribute && btn.getAttribute('data-arg'));
    if (!id) {
      var ab = el('qcaArchiveBtn');
      id = ab && ab.getAttribute('data-arg');
    }
    if (!id) return;
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    var resolved = {};
    var chk = QCC.checkConsistency(id);
    (chk ? chk.diffs : []).forEach(function (d) {
      var n = root.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
      if (n && n.value !== '') resolved[d.key] = n.value;
    });
    var r = arcRecheck(id, resolved);
    if (!r) { QCC.toast('校验失败，请刷新后重试', 'error'); return; }
    /* 记住这份口径已复校通过；之后任何改选都会改变 sig，旧结论自动失效 */
    if (r.ok) ARC_RECHECK_OK[id] = r.sig;
    else delete ARC_RECHECK_OK[id];

    var box = el('qcaRecheckBox');
    if (box) {
      box.className = 'qcc-alert ' + (r.ok ? 'qcc-alert-info' : '');
      box.innerHTML = r.ok
        ? '重新校验通过：' + r.fields + ' 个字段已按选定口径统一，差异 <b>0</b> 处，可确认归档。'
        : '重新校验未通过：' + r.diffs + ' 处差异中已选定 <b>' + r.pickedN + '</b> 处，仍有 <b>' +
          r.remain.length + '</b> 处待处理（' +
          r.remain.map(function (x) { return E(x.label) + '：' + E(x.why); }).join('；') + '）。';
    }
    QCC.arcPickChange();
    QCC.toast(r.ok ? '重新校验通过，差异已归零' : '仍有 ' + r.remain.length + ' 处差异未处理', r.ok ? 'success' : 'error');
  };

  /* 勾选差异字段后即时刷新按钮可用状态，不整页重渲染（避免把已选值刷掉）。
     注意：qcaArchiveBtn 只在质控通过后才出现，选值阶段没有它，不能拿它当守卫。 */
  QCC.arcPickChange = function () {
    var btn = el('qcaArchiveBtn');
    var id = btn ? btn.getAttribute('data-arg')
      : (window.QCC && QCC.currentPageId && String(QCC.currentPageId).indexOf('qcc-archived|') === 0
        ? String(QCC.currentPageId).split('|')[1] : '');
    if (!id) return;
    var chk = QCC.checkConsistency(id);
    if (!chk) return;
    var missing = 0;
    chk.diffs.forEach(function (d) {
      var n = document.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
      if (!n || n.value === '') missing++;
    });
    if (btn) btn.disabled = missing > 0;
    /* 改选口径后旧的复校结论作废：结论区回到「尚未重新校验」，避免拿旧结论直接通过 */
    if (missing === 0) {
      var resolvedNow = {};
      chk.diffs.forEach(function (d) {
        var n = document.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
        if (n && n.value !== '') resolvedNow[d.key] = n.value;
      });
      if (ARC_RECHECK_OK[id] !== arcPickSig(id, resolvedNow)) {
        var box = el('qcaRecheckBox');
        if (box && box.className.indexOf('qcc-alert-info') >= 0) {
          box.className = 'qcc-alert';
          box.innerHTML = '口径已变更，需重新校验：' + chk.diffs.length +
            ' 处差异已选定，请点「重新校验」确认差异归零。';
        }
      }
    }
    var hint = el('qcaArchiveHint');
    if (hint) {
      hint.textContent = missing
        ? '还有 ' + missing + ' 处差异未选定取值，全部选完方可归档'
        : '差异已全部选定，可确认归档';
      hint.className = 'qca-archive-hint' + (missing ? '' : ' is-ok');
    }
  };

  /* 质控判定通过即自动归档：差异已选齐就按统一口径落库，访问权限取默认「仅本科室可见」，
     差异没选齐的留在待归档（抽屉里会提示进入完整质控页选定取值），不强行归档。 */
  function arcAutoArchive(a, resolved) {
    var chk = QCC.checkConsistency(a.id);
    if (!chk) return false;
    if (!chk.ok) {
      var miss = chk.diffs.filter(function (d) {
        return !resolved || resolved[d.key] == null || resolved[d.key] === '';
      });
      if (miss.length) return false;
    }
    var access = QCC.ACCESS_OPTIONS[0];
    var res = QCC.doArchive(a.id, { resolved: resolved || {}, access: access });
    if (!res.ok) return false;
    /* 归档后这条记录的复校结论不再有意义，清掉以免下次打开被旧缓存放行 */
    delete ARC_RECHECK_OK[a.id];
    var round = res.round || QCC.qcRoundOf(a);
    if (resolved && Object.keys(resolved).length) {
      QCC.archiveLog(a.id, '差异选值', '第 ' + round + ' 轮质控 · ' +
        Object.keys(resolved).length + ' 处差异已选定统一口径', round);
    }
    QCC.archiveLog(a.id, '权限设置', '第 ' + round + ' 轮质控 · ' + access, round);
    return true;
  }
  /* P20「提交质控结果」：读取本页选定的结果、质控说明与差异取值，交给 QCC.doQc 落库。
     通过后原页刷新为「可归档」；退回整改后刷新为下一轮待质控。 */
  QCC.actions.arcQcSubmit = function (id, btn) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档，只读，不能再质控', 'error'); return; }

    var drawer = btn && btn.closest ? btn.closest('.qcc-drawer') : null;
    var root = drawer || el('pageContainer') || document;
    var result = (btn && btn.getAttribute && btn.getAttribute('data-result')) ||
      radioValue(root, 'arcQcResult');
    if (!result) { QCC.toast('请选择质控结果', 'error'); return; }

    var noteEl = root.querySelector('#arcQcNote') || el('arcQcNote');
    var note = noteEl ? String(noteEl.value || '').replace(/^\s+|\s+$/g, '') : '';
    if (result === '退回整改' && !note) {
      QCC.toast('退回整改必须填写问题说明', 'error');
      if (noteEl && drawer) noteEl.focus();
      return;
    }

    var chk = QCC.checkConsistency(id);
    if (!chk) { QCC.toast('校验失败：归档记录不存在', 'error'); return; }
    var resolved = {};
    if (result === '通过' && !chk.ok) {
      chk.diffs.forEach(function (d) {
        var n = root.querySelector('input[name="qcaPick_' + d.key + '"]:checked');
        if (n && n.value !== '') resolved[d.key] = n.value;
      });
      var missing = chk.diffs.length - Object.keys(resolved).length;
      if (missing > 0) {
        QCC.toast(drawer
          ? '存在 ' + missing + ' 处跨源差异，不能直接通过；请点击画像编号进入完整质控页统一口径'
          : '仍有 ' + missing + ' 处差异未选定取值，不能判定通过', 'error');
        return;
      }
      /* R24：差异必须「选值并重新校验」后才算消除。抽屉没有复校入口，维持原拦截口径；
         完整质控页有复校入口，则要求这份口径已复校通过，不能绕过这一步直接判定通过。 */
      if (!drawer) {
        if (ARC_RECHECK_OK[id] !== arcPickSig(id, resolved)) {
          QCC.toast('请先点「重新校验」，差异归零后再判定通过', 'error');
          var box = el('qcaRecheckBox');
          if (box) {
            box.className = 'qcc-alert';
            box.innerHTML = '尚未通过重新校验：请选定口径后点「重新校验」，差异归零后再判定通过。';
          }
          return;
        }
      }
    }

    var res = QCC.doQc(id, { result: result, note: note, resolved: resolved });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    var createdAlerts = result === '退回整改' ? recordReturnAlerts(a, chk, note, res.round) : [];
    var autoArchived = result === '通过' ? arcAutoArchive(a, resolved) : false;
    QCC.toast(result === '通过'
      ? (autoArchived
        ? '第 ' + res.round + ' 轮质控通过，已自动归档（访问权限：' + QCC.ACCESS_OPTIONS[0] + '）'
        : '第 ' + res.round + ' 轮质控通过；仍有跨源差异未选定取值，请进入完整质控页选定后归档')
      : '第 ' + res.round + ' 轮质控已退回整改' +
        (createdAlerts.length ? '，已生成 ' + createdAlerts.length + ' 条预警记录' : ''),
      result === '通过' ? 'success' : 'info');
    if (drawer) {
      /* 自动归档后记录转为只读，抽屉没有可继续做的事：收起抽屉、刷新背后列表 */
      if (autoArchived && qcDrawerAlive() && QC_DRAWER.handle) { QC_DRAWER.handle.close(); return; }
      /* 提交后留在抽屉里：背景列表同步刷新，抽屉正文就地重绘（新预警、新审核记录立即可见） */
      if (qcDrawerAlive()) {
        qcRerenderWithDrawer();
        qcDrawerPaint();
      } else {
        QCC.rerender();
      }
      return;
    }
    QCC.rerender();
  };

  /* P20「确认归档」：先收齐差异字段的取值，再弹二次确认（含访问权限） */
  QCC.actions.arcArchive = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档', 'error'); return; }
    if (a.qcResult !== '通过') { QCC.toast('尚未通过质控，请先提交质控结果', 'error'); return; }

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
   * 导出（方案 8.4 / R29：归档后只保留查看、留痕与导出）
   * ========================================================================== */

  /* 导出原因：必填，作为导出留痕与文件头的依据（谁、何时、为何导出这份患者快照）。
     常用事由给成快捷标签，减少手输；仍允许在文本框里补充具体说明。 */
  var ARC_EXPORT_REASONS = [
    '病例讨论',
    '院内质控复核',
    '上报 / 数据交换',
    '科研与统计',
    '患者随访',
    '审计与合规检查'
  ];

  function exportRows(a, reason) {
    var chk = QCC.checkConsistency(a.id) || { fields: 0, diffs: [], ok: true };
    var sources = a.sources || [];
    var keys = [];
    sources.forEach(function (s) {
      Object.keys(s.values || {}).forEach(function (k) {
        if (keys.indexOf(k) < 0) keys.push(k);
      });
    });

    var qcState = a.status === '已归档' ? '已完成'
      : a.qcResult === '通过' ? '质控通过，待归档'
        : a.qcResult === '退回整改' ? '退回整改，待重新质控' : '待质控';
    var rows = [
      ['终末画像归档', a.id],
      ['患者', a.patient || '', '身份证号', a.patientIdNo || ''],
      ['科室', a.dept || '', '瘤例编号', a.tumorId || ''],
      ['归档状态', a.status, '最终快照生成时间', a.snapshotAt || ''],
      ['质控轮次', QCC.qcRoundText(a), '本轮状态', qcState],
      ['质控结果', a.qcResult || '待质控', '质控说明', a.qcNote || ''],
      ['归档时间', a.archivedAt || '', '归档人', a.archivedBy || '', '访问权限', a.access || ''],
      /* 导出依据：R29 要求导出文件可追到这次导出的原因与执行人 */
      ['导出原因', reason || '', '导出时间', QCC.nowStr()],
      ['导出人', QCC.currentUserLabel(), '导出范围', '快照详情 + 多源对比 + 一致性结论 + 操作记录'],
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

  function doExport(id, fmt, reason) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    reason = String(reason || '').trim();
    if (!reason) { QCC.toast('请填写导出原因', 'error'); return; }

    /* 导出同样是操作，写入留痕（方案 8.5 的操作类型包含「导出」）；
       原因一并入日志，审计时能回答「为什么导出这份患者数据」。 */
    QCC.archiveLog(id, '导出',
      (fmt === 'csv' ? '导出归档 CSV' : '导出归档 PDF（打印）') + '；导出原因：' + reason);

    if (fmt === 'csv') {
      downloadCsv('终末画像归档_' + a.id + '_' + QCC.today() + '.csv', exportRows(a, reason));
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
    /* 导出对所有归档记录开放（含待归档）：待归档导出当前快照与实时质控状态，导出本身不改归档状态。 */
    var archived = a.status === '已归档';
    var scopeHint = archived
      ? '导出内容与快照详情一致，不含未归档的临时数据。'
      : '该记录当前为待归档，导出内容为当前快照与实时质控状态（归档时间、归档人、访问权限可能为空），导出不会改变归档状态。';

    exportModal = QCC.modal({
      title: '导出终末患者画像快照',
      body:
        '<div class="qcc-alert qcc-alert-info">将导出患者「' + E(a.patient) + '」（' + E(a.id) + '）的最终画像快照：' +
          '多源字段对比、跨源一致性结论、访问权限与操作记录。' +
          scopeHint + '</div>' +
        '<div class="form-group" data-field="arcFmt"><label>导出格式</label>' +
          '<div class="qcc-radio-group">' +
            '<label class="qcc-radio"><input type="radio" name="arcFmt" value="pdf" checked>PDF（打印为 PDF）</label>' +
            '<label class="qcc-radio"><input type="radio" name="arcFmt" value="csv">Excel（导出 CSV）</label>' +
          '</div>' +
        '</div>' +
        '<div class="form-group" data-field="arcReason">' +
          '<label for="arcExportReason">导出原因 <span class="qcc-req">*</span></label>' +
          '<div class="qca-reason-chips">' +
            ARC_EXPORT_REASONS.map(function (r) {
              return '<button type="button" class="qca-reason-chip" data-qcc="arcExportReason" data-arg="' +
                E(r) + '">' + E(r) + '</button>';
            }).join('') +
          '</div>' +
          '<textarea id="arcExportReason" class="qca-d-input" rows="3" ' +
            'placeholder="说明本次导出的用途，如：市级质控抽查、院内多学科讨论、上报省肿瘤登记中心"></textarea>' +
        '</div>' +
        '<div class="qcc-hint">导出原因必填，会写入导出文件头与本记录的操作留痕；' +
          '原型阶段 PDF 走浏览器打印、Excel 走 CSV（UTF-8 BOM），正式版应由服务端生成并留档。</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="arcExportOk" data-arg="' + E(a.id) + '">确认导出</button>',
      onClose: function () { exportModal = null; }
    });
  };

  /* 快捷原因标签：点一下填入文本框（追加而非覆盖，便于再补具体说明） */
  QCC.actions.arcExportReason = function (text) {
    if (!exportModal) return;
    var ta = exportModal.el.querySelector('#arcExportReason');
    if (!ta) return;
    var cur = String(ta.value || '').trim();
    if (cur.indexOf(text) >= 0) return;
    ta.value = cur ? (cur.replace(/[；;]\s*$/, '') + '；' + text) : text;
    ta.focus();
  };

  QCC.actions.arcExportOk = function (id) {
    if (!exportModal) return;
    var picked = exportModal.el.querySelector('input[name="arcFmt"]:checked');
    var fmt = picked ? picked.value : 'pdf';
    var ta = exportModal.el.querySelector('#arcExportReason');
    var reason = String((ta && ta.value) || '').trim();
    if (!reason) {
      QCC.toast('请填写导出原因后再导出', 'error');
      if (ta) ta.focus();
      return;   /* 不关闭弹窗，让用户就地补原因 */
    }
    exportModal.close();
    exportModal = null;
    doExport(id, fmt, reason);
  };

  /* 操作记录类型对应的标签样式（归档记录留痕弹窗共用） */
  var AUD_TYPE_CLS = {
    '生成快照': 'badge-neutral',
    '生成最终快照': 'badge-neutral',
    '一致性校验': 'badge-info',
    '差异选值': 'badge-info',
    '质控通过': 'badge-success',
    '退回整改': 'badge-danger',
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
    '.qca-doc{padding:0!important}',
    '.qca-doc table,.qca-doc tr{break-inside:avoid}',
    '.qca-doc h2{break-after:avoid}',
    'body{background:#fff}',
    '}'
  ].join('');

  var printStyle = document.createElement('style');
  printStyle.id = 'qca-print-style';
  printStyle.textContent = PRINT_CSS;
  document.head.appendChild(printStyle);

  var CSS = [
    '.qca-table{min-width:1000px}',
    /* 归档列表新增患者姓名、脱敏身份证号两列后，保证九列在窄屏仍可横向滚动并保持各列可读 */
    '.qca-table.sp-snap-list-table{min-width:1320px!important}',
    /* 操作列按钮：待归档有 4 个（查看/质控/导出/操作明细），已归档 3 个；统一右对齐、固定间距 */
    '.qca-table .qca-ops{display:flex;justify-content:flex-end;align-items:center;gap:4px}',
    '.qca-table td.sticky-col .qca-ops .btn{margin-left:0;padding-left:8px;padding-right:8px;height:30px;font-size:12px}',
    '.qca-table .qca-masked-id{white-space:nowrap!important}',
    /* 列较多需横向滚动：操作列固定在右侧，左缘加一道淡阴影，提示其下还有可滚动列 */
    '.qca-table .sticky-col{box-shadow:-6px 0 8px -6px rgba(15,23,42,.10)}',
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
    '.qca-log-empty{font-size:12.5px;color:#94a3b8;padding:10px 12px;background:#f8fafc;border:1px dashed #e2e8f0;border-radius:6px}',
    /* 质控退回产生的预警：详情只读展示，完整处理走「偏差事件」 */
    '.qca-warn-sum{font-size:12.5px;color:#64748b;margin:0 0 10px;line-height:1.7}',
    '.qca-warn-sum b{color:#1f2937}',
    '.qca-warn-table{min-width:880px}',
    '.qca-warn-table td{vertical-align:middle}',
    '.qca-warn-table td.qca-warn-summary{min-width:260px;max-width:420px;white-space:normal;word-break:break-word;overflow-wrap:anywhere;line-height:1.65;color:#1f2937}',
    '.qca-warn-time{font-size:12px;color:#64748b}',
    '.qca-warn-empty{padding:14px 16px;border:1px dashed #d7dee8;border-radius:6px;background:#f8fafc;color:#64748b;font-size:12.5px;line-height:1.7}',
    /* 质控轮次标记：确认弹窗、归档信息、留痕表共用 */
    '.qca-round-chip{display:inline-block;padding:1px 8px;border-radius:10px;background:#eef4ff;border:1px solid #c7d9f7;color:#2f6feb;font-size:12px;font-weight:700;white-space:nowrap}',
    '.qca-status-tags{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}',
    '.qca-round-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding:8px 12px;border:1px dashed #c7d9f7;border-radius:6px;background:#f7faff;font-size:12.5px}',
    /* 质控结果选择表单 */
    '.qca-qc-form{margin-top:2px}',
    '.qca-qc-input{width:100%;min-height:76px;padding:8px 10px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;color:#1f2937;font-size:13px;line-height:1.7;font-family:inherit;resize:vertical}',
    '.qca-qc-input:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 2px rgba(47,111,235,.12)}',
    '.qca-qc-actions{display:flex;justify-content:flex-end;margin-top:12px;padding-top:12px;border-top:1px solid var(--border)}',
    '.qca-recheck-bar{display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap}',
    '.qca-recheck-bar .qcc-muted{font-size:12.5px;line-height:1.6}',
    /* 列表质控抽屉：预警记录（问题）→ 质控意见（动作）→ 审核记录（留痕） */
    '.qca-d-body{display:flex;flex-direction:column;gap:24px;padding-bottom:6px}',
    '.qca-d-sec-hd{display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:13.5px;font-weight:700;color:#1f2937;line-height:1.5}',
    '.qca-d-sec-hd:before{content:"";width:3px;height:14px;border-radius:2px;background:var(--primary);flex:0 0 auto}',
    '.qca-d-count{display:inline-flex;align-items:center;height:19px;padding:0 7px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;color:#64748b;font-size:11.5px;font-weight:500;line-height:1}',
    '.qca-d-desc{padding:14px 16px;border-radius:8px;background:#f8fafc;color:#334155;font-size:13px;line-height:1.95}',
    '.qca-d-warn-text{word-break:break-word;overflow-wrap:anywhere}',
    '.qca-d-warn .qca-round-chip{margin-right:8px;vertical-align:1px}',
    '.qca-d-warn+.qca-d-warn{margin-top:12px;padding-top:12px;border-top:1px dashed #dbe3ee}',
    '.qca-d-empty{color:#64748b;font-size:12.5px;line-height:1.8}',
    /* 抽屉里的跨源一致性校验：字段 → 各源取值，只读证据（口径单选在完整质控页） */
    '.qca-d-diffs{display:flex;flex-direction:column;gap:12px;margin-top:12px}',
    '.qca-d-diff{padding:12px 14px;border:1px solid #fecaca;border-radius:8px;background:#fffafa}',
    '.qca-d-diff-hd{margin-bottom:9px;font-size:13px;font-weight:700;color:#b42318;line-height:1.5}',
    '.qca-d-srcs{display:flex;flex-direction:column;gap:5px}',
    '.qca-d-src{display:flex;align-items:baseline;gap:9px;font-size:12.5px;line-height:1.7}',
    '.qca-d-src-k{flex:0 0 96px;color:#64748b;word-break:break-word;overflow-wrap:anywhere}',
    '.qca-d-src-v{flex:1 1 auto;min-width:0;color:#1f2937;word-break:break-word;overflow-wrap:anywhere}',
    '.qca-d-consistency-foot{justify-content:flex-start;margin-top:14px;padding-top:0;border-top:0}',
    '.qca-d-label{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:7px;font-size:13px;font-weight:600;color:#1f2937;line-height:1.5}',
    '.qca-d-hint{font-size:11.5px;font-weight:400;color:#94a3b8}',
    '.qca-d-input{display:block;width:100%;min-height:98px;padding:9px 11px;border:1px solid #d1d8e0;border-radius:6px;background:#fff;color:#1f2937;font:inherit;font-size:13px;line-height:1.75;resize:vertical}',
    '.qca-d-input::placeholder{color:#a0aec0}',
    '.qca-d-input:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 2px rgba(47,111,235,.12)}',
    /* 导出原因快捷标签：点一下把常用事由追加进文本框，避免每次手输 */
    '.qca-reason-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}',
    '.qca-reason-chip{padding:4px 10px;border:1px solid #d7dee8;border-radius:999px;background:#f8fafc;color:#475569;font:inherit;font-size:12px;line-height:1.6;cursor:pointer;transition:all .15s}',
    '.qca-reason-chip:hover{border-color:var(--primary);background:#eff5ff;color:var(--primary)}',
    '.qca-reason-chip:focus-visible{outline:2px solid rgba(47,111,235,.35);outline-offset:1px}',
    /* 导出弹窗里的原因文本框比详情页矮一些，避免弹窗过长 */
    '#arcExportReason{min-height:76px}',
    '.qca-d-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:12px;padding-top:13px;border-top:1px solid var(--border)}',
    '.qca-d-foot .btn{min-width:92px}',
    '.qca-d-reject{background:#fff;border-color:#fecaca;color:#b42318}',
    '.qca-d-reject:hover{background:#fef2f2;border-color:#fca5a5}',
    '.qca-d-pass{padding:12px 14px 4px;border:1px solid #b7e4c7;border-radius:8px;background:#f3fbf6}',
    '.qca-d-pass-text{font-size:13px;line-height:1.8;color:#1b6b3a}',
    '.qca-d-pass .qca-d-foot{border-top-color:#ccebd7;margin-top:11px}',
    '.qca-d-records{display:flex;flex-direction:column;gap:10px}',
    '.qca-d-record-empty{padding:14px 16px;border:1px dashed #d7dee8;border-radius:8px;background:#f8fafc}',
    '.qca-d-record{padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.03)}',
    '.qca-d-record-hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px}',
    '.qca-d-record-row{display:flex;align-items:flex-start;gap:10px;font-size:13px;line-height:1.75}',
    '.qca-d-record-k{flex:0 0 auto;color:#64748b}',
    '.qca-d-record-v{flex:1 1 auto;min-width:0;color:#1f2937;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere}',
    '.qca-d-record-v.is-empty{color:#94a3b8}',
    '.qca-d-record-meta{margin-top:8px;padding-top:7px;border-top:1px dashed #edf2f7;font-size:11.5px;color:#94a3b8}',
    /* 分析报告：建议清单 + 持续优化链 */
    '.qca-advice-list{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:1.7;color:var(--color-text-body)}',
    '.qca-advice-list b{color:#1f2937}',
    /* 回溯 / 反哺报告：纸面文档形态（与规则配置报告同一套排版） */
    '.qca-doc{padding:2px 10px 6px;color:#1f2937}',
    '.qca-doc table{font-family:inherit}',
    '.qca-doc b{font-weight:700}',
    '.qca-optimize-chain{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:10px 12px;border:1px solid #d7e3f5;border-radius:6px;background:#f7faff;font-size:12.5px;color:#334155}',
    '.qca-optimize-chain i{color:#94a3b8;font-style:normal}',
    /* 回溯报告：范围表 / 字段级建议 / 治理链路 */
    '.qca-scope-table td:first-child{white-space:nowrap;color:#475569;background:#fafcff}',
    '.qca-advice-linked{padding-left:0;list-style:none;gap:12px}',
    '.qca-advice-linked>li{padding:9px 12px;border:1px solid var(--border);border-left:3px solid #f0b429;border-radius:6px;background:#fffdf7}',
    '.qca-advice-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;font-size:13px;color:#1f2937}',
    '.qca-advice-body{font-size:12.5px;line-height:1.7;color:#475569}',
    '.qca-gov-chain{display:flex;align-items:stretch;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
    '.qca-gov-node{flex:1 1 0;min-width:118px;padding:9px 10px;border:1px solid #d7e3f5;border-radius:6px;background:#f7faff;text-align:center}',
    '.qca-gov-t{font-size:12px;font-weight:600;color:#334155;margin-bottom:3px}',
    '.qca-gov-v{font-size:11.5px;color:#64748b;line-height:1.5}',
    '.qca-gov-arrow{align-self:center;color:#94a3b8;font-style:normal;font-size:13px}',
    /* 反哺报告：版本链小徽标 */
    '.qca-ver-chip{display:inline-flex;align-items:baseline;gap:2px;padding:1px 6px;border-radius:3px;background:#f1f5f9;border:1px solid #e2e8f0;color:#475569;font-size:11.5px;white-space:nowrap}',
    '.qca-ver-chip em{font-style:normal;font-size:10.5px;color:#94a3b8}',
    '.qca-ver-chip.is-cur{background:#eff6ff;border-color:#bfdbfe;color:#1d4ed8;font-weight:600}',
    '.qca-ver-sep{margin:0 4px;color:#cbd5e1;font-style:normal}',
    '.qcc-diff-table td.is-good{color:#1a7f37;font-weight:600}',
    '.qcc-diff-table td.is-bad{color:#c0392b;font-weight:600}',
    '.qcc-diff-table td.is-flat{color:#64748b}',
    /* 规则与模板优化配置报告 */
    '.qca-expr-list{display:flex;flex-direction:column;gap:10px}',
    '.qca-expr-card{padding:10px 12px;border:1px solid var(--border);border-left:3px solid #cbd5e1;border-radius:6px;background:#fff}',
    '.qca-expr-card.is-opt{border-left-color:#2f6feb;background:#fbfdff}',
    '.qca-expr-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;color:#1f2937;margin-bottom:8px}',
    '.qca-expr-apply{margin-left:auto}',
    '.qca-expr-applied{margin-left:auto;display:inline-flex}',
    '.qca-expr-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#64748b}',
    '.qca-expr-pair{display:flex;flex-direction:column;gap:4px}',
    '.qca-expr-row{display:flex;align-items:baseline;gap:8px;min-width:0}',
    '.qca-expr-tag{flex:0 0 44px;font-size:11.5px;color:#94a3b8}',
    '.qca-expr-tag.is-new{color:#2f6feb;font-weight:600}',
    '.qca-expr{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#475569;line-height:1.7;word-break:break-word;min-width:0}',
    '.qca-expr-new{color:#1d4ed8;font-weight:600}',
    '.qca-expr-note{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px dashed #e8eef5;font-size:12px;color:#64748b}',
    '.qca-scene-chip{display:inline-block;padding:0 6px;margin:1px 2px 1px 0;border-radius:3px;background:#f1f5f9;border:1px solid #e2e8f0;color:#475569;font-size:11.5px;white-space:nowrap}',
    /* 迭代时间线、模板配置卡与查询段的样式随段落一并移除 */
    '@media(max-width:1100px){.qca-kvgrid{grid-template-columns:1fr 1fr}.qca-expr-pair{grid-template-columns:1fr}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qca-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);
})();
