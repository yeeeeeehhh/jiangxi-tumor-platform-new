/* ============================================================================
 * qc-center-archive.js — 数据质控中心 · 模块七（终末画像归档）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案_001.docx》第八章：
 *   P19 归档列表（8.2）
 *   P20 一致性校验结果 / 归档详情（8.3 / 8.4）
 *   P21 操作留痕查询（8.5）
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
 *   · 操作留痕（P21）是审计日志：只追加、不修改、不删除，页面本身没有任何编辑入口。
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
  var AUD_F = {};        /* P21 筛选，key 即控件 id */
  var VIEW_ONCE = '';    /* 「查看」留痕去重：只有从列表点进详情的那一次写，重渲染不写 */
  var exportModal = null;/* 导出弹窗句柄，用于读取格式并关闭 */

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
    var chk = QCC.checkConsistency(a.id) || { fields: 0, diffs: [], ok: true };
    var cons = chk.ok
      ? QCC.badge('通过', 'badge-success')
      : QCC.badge('存在差异', 'badge-orange');
    var consSub = chk.ok
      ? '<div class="qcc-muted qca-sub">' + chk.fields + ' 个字段一致</div>'
      : '<div class="qcc-muted qca-sub">' + chk.diffs.length + ' 处不一致</div>';

    var archived = a.status === '已归档';
    var statusBadge = archived
      ? '<span class="badge badge-success">🔒 已归档</span>'
      : QCC.badge('待归档', 'badge-neutral');

    var ops = archived
      ? opBtn('查看', 'arcOpen', a.id) + ' ' + opBtn('导出', 'arcExport', a.id)
      : opBtn('生成最终快照', 'arcSnapshot', a.id, 'btn-primary');

    var timeCell = '<span class="qcc-mono">' + E(a.snapshotAt || '—') + '</span>' +
      (a.archivedAt ? '<div class="qcc-muted qca-sub">归档于 ' + E(a.archivedAt) + '</div>' : '');

    return '<tr>' +
      '<td>' +
        '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="arcOpen" data-arg="' + E(a.id) + '">' +
          E(a.patient || '—') + '</a>' +
        '<div class="qcc-muted qca-sub">身份证尾号 ' + E(idTail(a.patientIdNo)) +
          ' · <span class="qcc-mono">' + E(a.id) + '</span></div>' +
      '</td>' +
      '<td>' + E(a.dept || '—') + '</td>' +
      '<td class="qcc-nowrap">' + timeCell + '</td>' +
      '<td>' + cons + consSub + '</td>' +
      '<td>' + statusBadge + '</td>' +
      '<td class="qcc-nowrap">' + ops + '</td>' +
      '</tr>';
  }

  /* 数据安全证据条：沿用 QCC 指标卡，只展示已有访问范围、只读状态和追加日志 */
  function safetyBar() {
    var archived = (QCC.db.archives || []).filter(function (a) { return a.status === '已归档'; });
    var logs = 0;
    archived.forEach(function (a) { logs += (a.logs || []).length; });
    var access = archived.length ? (archived[0].access || '—') : '待设置';
    return '<div class="qcc-kpis">' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">访问范围</div><div class="qcc-kpi-value" style="font-size:15px">' + E(access) + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">归档后状态</div><div class="qcc-kpi-value" style="font-size:15px">只读</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">留痕</div><div class="qcc-kpi-value">' + logs + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">授权服务</div><div class="qcc-kpi-value" style="font-size:15px">原型模拟</div></div>' +
      '</div>';
  }

  function renderArchives() {
    var flowPreset = null;
    try { flowPreset = JSON.parse(QCC.store.get('jx.qcc.archive.preset.v1') || 'null'); } catch (e) {}
    var all = QCC.db.archives || [];
    var list = filteredArchives();
    var pending = all.filter(function (a) { return a.status === '待归档'; }).length;
    var done = all.filter(function (a) { return a.status === '已归档'; }).length;

    var body = archiveFilters() +
      '<div class="qca-sumline">共 <b>' + all.length + '</b> 条归档记录（当前筛选 <b>' + list.length +
        '</b> 条），待归档 <b>' + pending + '</b> 条，已归档 <b>' + done + '</b> 条。' +
        '<span class="qcc-muted">一致性校验结果为实时计算，不随列表缓存。</span></div>' +
      (list.length
        ? '<div class="table-wrap"><table class="data-table qca-table"><thead><tr>' +
            '<th>患者</th><th>科室</th><th>最终快照生成时间</th><th>一致性校验结果</th>' +
            '<th>归档状态</th><th>操作</th>' +
          '</tr></thead><tbody>' + list.map(archiveRow).join('') + '</tbody></table></div>'
        : QCC.empty('当前筛选条件下没有归档记录'));

    return QCC.page({
      id: 'qcc-archives',
      title: '终末画像归档',
      sub: '终末画像归档前先做跨源一致性校验；差异须逐字段选定统一口径。数据源为本地样例，未对接真实登记 / 病理 / 随访系统；权限仅记录选择，不宣称真实授权拦截；留痕为本地追加日志。',
      actions: (flowPreset && flowPreset.returnPage
        ? '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcBackFlow">返回上游</button>' : '') +
        '<button type="button" class="btn btn-ghost btn-sm" data-qcc="arcGoAudit">操作留痕</button>',
      body: safetyBar() + body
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
    var target = 'qcc-rounds';
    try {
      var preset = JSON.parse(QCC.store.get('jx.qcc.archive.preset.v1') || 'null');
      if (preset && preset.returnPage) target = preset.returnPage;
    } catch (e) {}
    go(target);
  };
  QCC.actions.arcGoAudit = function () { go('qcc-audit'); };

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

  /* 「生成最终快照」：先自动校验。有差异进 P20 让人工定口径，无差异直接进归档确认。 */
  QCC.actions.arcSnapshot = function (id) {
    var a = QCC.findArchive(id);
    if (!a) { QCC.toast('归档记录不存在', 'error'); return; }
    if (a.status === '已归档') { QCC.toast('该记录已归档，不能重复生成快照', 'error'); return; }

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

    var picked = chk.ok ? '' : '<div class="qca-picked">' +
      '<div class="qca-picked-title">已选定的统一口径</div>' +
      chk.diffs.map(function (d) {
        return '<div class="qca-picked-row">' + E(QCC.fieldLabel(d.key)) + '：<b>' + E(resolved[d.key]) + '</b></div>';
      }).join('') + '</div>';

    var body =
      '<div>即将对患者「<b>' + E(a.patient || '—') + '</b>」（' + E(a.dept || '—') + '，' +
        '<span class="qcc-mono">' + E(a.id) + '</span>）的终末画像执行归档。</div>' +
      '<div class="qcc-muted" style="margin-top:6px">共 ' + chk.fields + ' 个字段 × ' +
        (a.sources || []).length + ' 个数据源；' +
        (chk.ok ? '一致性校验通过。' : '已人工选定 ' + chk.diffs.length + ' 处差异口径。') + '</div>' +
      picked +
      accessField();

    var box;
    box = QCC.confirm({
      title: '确认归档',
      body: body,
      okText: '确认归档',
      onOk: function () {
        /* 只在本次弹窗内读访问权限，避免与页面上其他同名单选串值 */
        var access = radioValue(box.el, 'arcAccess') || QCC.ACCESS_OPTIONS[0];
        var res = QCC.doArchive(a.id, { resolved: resolved, access: access });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.archiveLog(a.id, '差异选值', Object.keys(resolved || {}).length + ' 处差异已选定统一口径');
        QCC.archiveLog(a.id, '权限设置', access);
        QCC.toast('已归档：' + a.patient + '（访问权限：' + access + '）');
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
      kv('最终快照生成时间', a.snapshotAt
        ? '<span class="qcc-mono">' + E(a.snapshotAt) + '</span>'
        : '<span class="qcc-muted">归档时生成</span>') +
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

    var actions = back + (readOnly ? ' ' + opBtn('导出', 'arcExport', a.id) : '');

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

  /* ============================================================================
   * P21 操作留痕查询（方案 8.5）
   * ========================================================================== */

  /* 把各归档记录的 logs 摊平，每条带上归档编号与患者名，供审计查询 */
  function auditRows() {
    var out = [];
    (QCC.db.archives || []).forEach(function (a) {
      (a.logs || []).forEach(function (l) {
        out.push({
          t: l.t || '', type: l.type || '—', by: l.by || '—', note: l.note || '',
          archiveId: a.id, patient: a.patient || '—'
        });
      });
    });
    /* 默认时间倒序；同一分钟内的多条按归档编号倒序，保证顺序稳定 */
    return out.sort(function (x, y) {
      if (x.t !== y.t) return x.t < y.t ? 1 : -1;
      return String(x.archiveId) < String(y.archiveId) ? 1 : -1;
    });
  }

  function auditTypes() {
    var seen = {};
    auditRows().forEach(function (r) { seen[r.type] = 1; });
    var canon = ['生成快照', '一致性校验', '归档', '导出', '查看'];
    var out = canon.filter(function (t) { return seen[t]; });
    Object.keys(seen).forEach(function (t) {
      if (out.indexOf(t) < 0) out.push(t);
    });
    return out;
  }

  function filteredAudit() {
    var list = auditRows();
    if (AUD_F.audfType) {
      list = list.filter(function (r) { return r.type === AUD_F.audfType; });
    }
    var from = dateKey(AUD_F.audfFrom), to = dateKey(AUD_F.audfTo);
    if (from) list = list.filter(function (r) { return dateKey(r.t) >= from; });
    if (to) list = list.filter(function (r) { return dateKey(r.t) <= to; });
    return list;
  }

  var AUD_TYPE_CLS = {
    '生成快照': 'badge-neutral',
    '一致性校验': 'badge-info',
    '归档': 'badge-success',
    '导出': 'badge-orange',
    '查看': 'badge-muted'
  };

  function auditFilters() {
    return QCC.filterBar([
      { id: 'audfType', label: '操作类型', type: 'select', options: auditTypes(),
        value: AUD_F.audfType, onchange: 'QCC.audFilter(this)' },
      { id: 'audfFrom', label: '起始日期', type: 'date',
        value: AUD_F.audfFrom, onchange: 'QCC.audFilter(this)' },
      { id: 'audfTo', label: '截止日期', type: 'date',
        value: AUD_F.audfTo, onchange: 'QCC.audFilter(this)' }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="audFilterReset">重置筛选</button>'
    });
  }

  function auditRow(r) {
    return '<tr>' +
      '<td class="qcc-nowrap qcc-mono">' + E(r.t || '—') + '</td>' +
      '<td>' + E(r.by) + '</td>' +
      '<td>' + QCC.badge(r.type, AUD_TYPE_CLS[r.type] || 'badge-neutral') + '</td>' +
      '<td><a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="arcOpen" data-arg="' +
        E(r.archiveId) + '">' + E(r.archiveId) + '</a></td>' +
      '<td>' + E(r.patient) + '</td>' +
      '<td class="qca-note">' + E(r.note || '—') + '</td>' +
      '</tr>';
  }

  function renderAudit() {
    var all = auditRows();
    var list = filteredAudit();

    var body = QCC.alert('操作留痕为审计日志，只读不可修改：本页不提供编辑、删除或补录入口。', 'info') +
      auditFilters() +
      '<div class="qca-sumline">共 <b>' + all.length + '</b> 条操作留痕（当前筛选 <b>' + list.length +
        '</b> 条），按操作时间倒序排列。</div>' +
      (list.length
        ? '<div class="table-wrap"><table class="data-table qca-audit-table"><thead><tr>' +
            '<th>操作时间</th><th>操作人</th><th>操作类型</th><th>归档编号</th><th>患者</th><th>备注</th>' +
          '</tr></thead><tbody>' + list.map(auditRow).join('') + '</tbody></table></div>'
        : QCC.empty(all.length ? '当前筛选条件下没有操作留痕' : '暂无操作留痕'));

    return QCC.page({
      id: 'qcc-audit',
      title: '操作留痕查询',
      sub: '归档全过程的审计日志：生成快照、一致性校验、归档、导出与查看。只读页面，任何操作都不提供修改或删除入口。',
      body: body
    });
  }

  /* ---------------- P21 交互 ---------------- */
  QCC.audFilter = function (node) {
    if (!node || !node.id) return;
    AUD_F[node.id] = node.value;
    QCC.rerender();
  };
  QCC.actions.audFilterReset = function () {
    AUD_F = {};
    QCC.rerender();
  };

  /* ---------------- 路由注册 ---------------- */
  QCC.register('qcc-archives', renderArchives);
  QCC.register('qcc-audit', renderAudit);
  QCC.registerPrefix('qcc-archived|', renderArchiveDetail);   /* 详情：qcc-archived|<归档ID> */

  /* ---------------- 样式 ---------------- */
  var PRINT_CSS = [
    '@media print{',
    '.topbar,.sidebar,.breadcrumb,.qcc-head-actions,.qcc-filter,.qca-archive-bar,',
    '.qcc-page .btn,.qcc-rolebar{display:none!important}',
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
    '.qca-audit-table{min-width:940px}',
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
    '@media(max-width:1100px){.qca-kvgrid{grid-template-columns:1fr 1fr}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qca-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);
})();
