/* ============================================================================
 * qc-center-knowledge.js — 数据质控中心 · 修正日志与知识库（P06 / P07 / P08）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案》模块二：
 *   3.2 修正日志查询页（P06）—— 事件编号 / 科室医生 / 验证结果 / 时间范围筛选，
 *       列表含修正前后值 Diff、原因摘要、验证结果与验证人，支持勾选导出样本；
 *   3.3 知识库列表页（P07）—— 关键词搜索 + 标签筛选 + 卡片列表；
 *       知识条目详情页（P08）—— 只读展示问题描述与处理方案，可回跳来源事件。
 *
 * 业务口径：
 *   · 修正记录（QCC.db.corrections）是偏差事件的修正留痕，一条记录对应一次
 *     「修正前 → 修正后」的数据变更；验证结果由审核人给出，未验证前为「待验证」。
 *   · 知识条目（QCC.db.kb）是修正经验的沉淀：一条修正可沉淀为一条知识条目，
 *     sourceEventId 指回来源事件，形成「发现问题 → 修正 → 沉淀 → 复用」闭环。
 *   · 「修正日志」与「知识库」在操作上连续，按方案 1.1 合并到同一个二级入口
 *     qcc-logs 下，用页签切换，减少导航层级。
 *
 * 不重复实现共享壳：页面外壳、筛选器、弹窗、Diff、状态标签等一律走 window.QCC。
 * 不侵入宿主：不改 app.html / qc-center-shell.js，只注册路由与动作。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.register) {
    /* 宿主按固定顺序加载，正常不会走到这里；缺壳时直接静默退出，
       避免控制台噪音，也避免半套实现覆盖后续模块 */
    return;
  }

  var QCC = window.QCC;
  /* 防重复加载：本模块除路由外还挂了 document 级 input 监听，重复执行会重复绑定 */
  if (QCC.__knowledge) return;
  QCC.__knowledge = true;

  var E = QCC.E;

  /* ---------------- 模块内状态 ----------------
     页签与筛选条件放在模块变量里：qcc-logs 的渲染函数每次被调用时读取当前值，
     因此切换页签 / 筛选后调用 QCC.rerender() 即可，不需要改宿主导航。 */
  var state = {
    tab: 'logs',   // logs = 修正日志页签；kb = 知识库页签
    sel: {}        // 修正日志已勾选行：{ 修正单号: 1 }
  };
  var logFilter = { kw: '', result: '', from: '', to: '' };
  var lastLogIds = [];   // 当前筛选结果行号，供表头「全选」判断

  /* 验证结果是三态字典，颜色沿用壳里的 badge 语义（9.1） */
  var RESULTS = ['通过', '不通过', '待验证'];
  var RESULT_CLS = { '通过': 'badge-success', '不通过': 'badge-danger', '待验证': 'badge-neutral' };

  /* ---------------- 小工具 ---------------- */
  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function tagList(v) {
    return String(v == null ? '' : v).split(/[,，、\s]+/).map(function (t) {
      return t.trim();
    }).filter(function (t, i, arr) {
      return t && arr.indexOf(t) === i;
    });
  }
  function go(id) {
    if (typeof window.navigateTo === 'function') { window.navigateTo(id); return; }
    try { location.hash = '#' + id; } catch (e) {}
  }
  function resultBadge(r) {
    return QCC.badge(r || '待验证', RESULT_CLS[r] || 'badge-neutral');
  }
  /* AI 回流不再在日志行里挂标记：样本来自修正记录这件事在「质控规则配置 ▸ AI 反馈学习」
     区块里看，日志表保持干净（只留「沉淀为知识条目」一个动作）。 */

  /* ---------------- P06：修正日志查询 ---------------- */
  function logRows() {
    var f = logFilter;
    var rows = QCC.db.corrections.map(function (c) {
      return { c: c, e: QCC.findEvent(c.eventId) || null };
    });

    /* 一个搜索框管三样：事件编号 / 画像编号 / 处理人。任一项命中即保留，
       所以删掉按输入框拆分的两个旧筛选项，也不用记「该往哪个框里填」。 */
    if (f.kw) {
      var kw = f.kw.trim().toLowerCase();
      rows = rows.filter(function (m) {
        var pid = String((m.e && m.e.recordRef && m.e.recordRef.recordId) || '');
        var hay = [String(m.c.eventId || ''), pid, String(m.c.by || '')].join(' ').toLowerCase();
        return hay.indexOf(kw) >= 0;
      });
    }
    if (f.result) rows = rows.filter(function (m) { return m.c.result === f.result; });
    if (f.from) rows = rows.filter(function (m) { return String(m.c.at || '').slice(0, 10) >= f.from; });
    if (f.to) rows = rows.filter(function (m) { return String(m.c.at || '').slice(0, 10) <= f.to; });

    rows.sort(function (a, b) {
      return a.c.at < b.c.at ? 1 : a.c.at > b.c.at ? -1 : 0;
    });
    return rows;
  }

  function renderLogsBody() {
    var rows = logRows();
    lastLogIds = rows.map(function (m) { return m.c.id; });

    var filterBar = QCC.filterBar([
      {
        id: 'kbcFKw', label: '搜索', placeholder: '事件编号 / 画像编号 / 处理人',
        value: logFilter.kw
      },
      {
        id: 'kbcFResult', label: '验证结果', type: 'select', options: RESULTS,
        value: logFilter.result, onchange: 'QCC._kbcLogFilter()'
      },
      {
        id: 'kbcFFrom', label: '修正时间起', type: 'date',
        value: logFilter.from, onchange: 'QCC._kbcLogFilter()'
      },
      {
        id: 'kbcFTo', label: '修正时间止', type: 'date',
        value: logFilter.to, onchange: 'QCC._kbcLogFilter()'
      }
    ], {
      /* 筛选条右端只留报告入口：点开是弹窗，不跳页。
         勾选导出样本的按钮已按需求删除，列表回归纯查询。 */
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="perfReport" id="kbcPerfBtn">事中质控绩效报告</button>'
    });

    var table;
    if (!rows.length) {
      table = QCC.empty('当前筛选条件下没有修正记录');
    } else {
      table = '<div class="table-wrap"><table class="data-table qce-log-table" style="min-width:1140px">' +
        '<thead><tr>' +
        '<th style="width:118px">事件编号</th><th style="width:118px">画像编号</th><th style="min-width:200px">偏差原因</th><th style="width:180px">修正前值</th><th style="width:190px">修正后值</th>' +
        '<th style="width:84px">验证结果</th><th style="width:76px">处理人</th><th style="width:132px">修正时间</th>' +
        '<th style="width:206px">操作</th>' +
        '</tr></thead><tbody>' +
        rows.map(function (m) {
          var c = m.c;
          var ev = m.e || {};
          var ref = ev.recordRef || {};
          var pid = ref.recordId || '';
          var reason = String(c.reason || '');
          return '<tr>' +
            '<td><span class="qcc-op-link" data-qcc="kbcNav" data-arg="' + E('qcc-event|' + c.eventId) + '">' +
              E(c.eventId) + '</span></td>' +
            '<td>' + (pid
              ? '<span class="qcc-op-link" data-qcc="kbcPortrait" data-arg="' + E(pid) + '">' + E(pid) + '</span>'
              : '<span class="qcc-muted">—</span>') + '</td>' +
            '<td style="white-space:normal;word-break:break-word"><span title="' + E(reason) + '">' +
              E(clip(reason, 26)) + '</span></td>' +
            /* 修正前 / 修正后分两列（方案 3.2 字段表），删除线与新值样式复用壳里
               QCC.diffValue 同一套 .qcc-diff-old / .qcc-diff-new / .qcc-diff-same */
            '<td style="white-space:normal;word-break:break-word">' +
              (c.before === c.after
                ? '<span class="qcc-diff-same">' + E(c.before) + '</span>'
                : (c.before
                    ? '<del class="qcc-diff-old" style="text-decoration:line-through">' + E(c.before) + '</del>'
                    : '<span class="qcc-muted">—</span>')) + '</td>' +
            '<td style="white-space:normal;word-break:break-word">' +
              (c.before === c.after
                ? '<span class="qcc-diff-same">' + E(c.after) + '</span>'
                : '<ins class="qcc-diff-new" style="text-decoration:none">' + E(c.after) + '</ins>') + '</td>' +
            '<td>' + resultBadge(c.result) + '</td>' +
            /* 处理人＝提交这条修正的人（与偏差事件列表的「处理人」同一口径），不再是验证人 */
            '<td>' + E(c.by || '—') + '</td>' +
            '<td class="qcc-mono">' + E(c.at || '—') + '</td>' +
            '<td class="qcc-log-ops">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="kbcSediment" data-arg="' +
                E(c.id) + '">沉淀为知识条目</button>' +
            '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }

    return filterBar + QCC.panel('修正记录（' + rows.length + ' 条）', table);
  }

  /* ---------------- P07：知识库列表 ---------------- */
  function corrOf(eventId) {
    if (!eventId) return [];
    return QCC.db.corrections.filter(function (c) { return c.eventId === eventId; });
  }

  function renderKbListBody() {
    var items = QCC.db.kb.slice().sort(function (a, b) {
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    });

    var table;
    if (!items.length) {
      table = QCC.empty('暂无沉淀的知识条目');
    } else {
      table = '<div class="table-wrap"><table class="data-table qce-kb-table" style="min-width:880px">' +
        '<thead><tr>' +
        '<th style="width:150px">编号</th><th>原因</th>' +
        '<th style="width:210px">修正前值</th><th style="width:210px">修正后值</th>' +
        '<th style="width:112px">操作</th>' +
        '</tr></thead><tbody>' +
        items.map(function (k) {
          var corrs = corrOf(k.sourceEventId);
          var before = corrs.length ? corrs.map(function (c) { return E(c.before || '—'); }).join('<br>') : '—';
          var after = corrs.length ? corrs.map(function (c) { return E(c.after || '—'); }).join('<br>') : '—';
          /* 知识条的走向只有一条：进入 AI 质控优化池，作为对应规则的学习样本。
             已经进去过的按钮变灰，避免重复点。 */
          var act = k.aiOpt
            ? '<span class="qcc-muted" title="' + E(k.aiOpt.at || '') + ' 已加入">已加入 AI 优化</span>'
            : '<button type="button" class="btn btn-ghost btn-xs" data-qcc="kbcToAi" data-arg="' +
                E(k.id) + '">加入 AI 优化</button>';
          return '<tr>' +
            '<td class="qcc-mono">' + E(k.id) + '</td>' +
            '<td style="white-space:normal;word-break:break-word">' + E(k.problem || '—') + '</td>' +
            '<td style="white-space:normal;word-break:break-word">' + before + '</td>' +
            '<td style="white-space:normal;word-break:break-word">' + after + '</td>' +
            '<td class="qcc-nowrap">' + act + '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }
    return table;
  }

  /* ---------------- 页签 ---------------- */
  function tabsHtml() {
    return QCC.tabs([
      { key: 'logs', label: '修正日志', count: QCC.db.corrections.length },
      { key: 'kb', label: '知识库', count: QCC.db.kb.length }
    ], state.tab, 'kbcSwitch');
  }

  function renderPage() {
    /* 页签与 currentPageId 保持一致：进 qcc-kb 落知识库，其余落修正日志 */
    var route = String(QCC.currentPageId || 'qcc-logs');
    state.tab = route === 'qcc-kb' ? 'kb' : 'logs';
    var isKb = state.tab === 'kb';
    var body = tabsHtml() + (isKb ? renderKbListBody() : renderLogsBody());
    return QCC.page({
      id: isKb ? 'qcc-kb' : 'qcc-logs',
      title: isKb ? '知识库' : '修正日志',
      /* 报告入口在筛选条右侧（见 renderLogsBody 的 actions），页头不再放按钮 */
      actions: '',
      body: body
    });
  }

  /* ---------------- 表单：沉淀 / 新建知识条目 ---------------- */
  var kbModal = null;   // 当前打开的沉淀/新建弹窗，保存成功后统一走它的 close() 解绑 Esc 监听

  function openKbForm(corrId) {
    var corr = null;
    if (corrId && corrId !== 'new') {
      corr = QCC.db.corrections.filter(function (c) { return c.id === corrId; })[0] || null;
    }
    /* 预填口径（方案 3.3 末段）：问题取修正原因，方案取「修正前 → 修正后」 */
    var problem = corr ? (corr.reason || '') : '';
    var solution = corr ? ('修正前：' + (corr.before || '—') + '\n→ 修正后：' + (corr.after || '—')) : '';

    var body = '<div class="qcc-form-grid">' +
      QCC.field({ id: 'kbcKbTitle', label: '标题', required: true, wide: true, value: '',
        placeholder: '一句话说明这条口径解决什么问题' }) +
      QCC.field({ id: 'kbcKbProblem', label: '问题描述', type: 'textarea', wide: true, value: problem,
        placeholder: '在什么场景下遇到什么问题' }) +
      QCC.field({ id: 'kbcKbSolution', label: '处理方案', type: 'textarea', wide: true, value: solution,
        placeholder: '处理依据、步骤与注意事项' }) +
      QCC.field({ id: 'kbcKbTags', label: '标签', value: '', placeholder: '多个标签用逗号或空格分隔（选填）',
        hint: '标签用于后续归类整理，可复用已有标签' }) +
      '</div>';

    var foot = '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
      '<button type="button" class="btn btn-primary" data-qcc="kbcSave" data-arg="' +
        E(corr ? corr.id : 'new') + '">保存</button>';

    kbModal = QCC.modal({
      title: corr ? '沉淀为知识条目' : '新建知识条目',
      body: '<div class="qcc-muted" style="font-size:12.5px;margin-bottom:12px">' +
        (corr ? ('来源修正：' + E(corr.id) + ' · 事件 ' + E(corr.eventId)) : '不与修正记录关联，来源事件留空') +
        '</div>' + body,
      foot: foot,
      onClose: function () { kbModal = null; }
    });
  }

  /* 保存：标题必填，其余可空；成功后跳新建条目详情页 */
  QCC.actions.kbcSave = function (arg, el) {
    var box = el && el.closest ? el.closest('.qcc-modal') : null;
    if (!box) return;

    var titleEl = box.querySelector('#kbcKbTitle');
    var title = (titleEl && titleEl.value || '').trim();
    var problem = (box.querySelector('#kbcKbProblem') || {}).value || '';
    var solution = (box.querySelector('#kbcKbSolution') || {}).value || '';
    var tags = tagList((box.querySelector('#kbcKbTags') || {}).value);

    var wrap = box.querySelector('[data-field="kbcKbTitle"]');
    var err = wrap ? wrap.querySelector('.field-error') : null;
    if (!title) {
      if (err) err.textContent = '标题必填';
      if (titleEl) titleEl.focus();
      return;
    }
    if (err) err.textContent = '';

    var corr = (arg && arg !== 'new')
      ? QCC.db.corrections.filter(function (c) { return c.id === arg; })[0] || null
      : null;

    var k = QCC.createKb({
      title: title,
      problem: problem,
      solution: solution,
      tags: tags,
      sourceEventId: corr ? corr.eventId : ''
    });
    if (!k) { QCC.toast('知识条目创建失败，请检查标题', 'error'); return; }

    if (kbModal) { kbModal.close(); kbModal = null; }
    QCC.toast('已保存知识条目：' + k.title);
    state.tab = 'kb';
    go('qcc-kb');
  };

  /* ---------------- 交互动作 ---------------- */
  QCC.actions.kbcSwitch = function (key) {
    if (key !== 'logs' && key !== 'kb') return;
    state.tab = key;
    /* 页内切页签同步 currentPageId，rerender 时按它落对应页签 */
    QCC.currentPageId = key === 'kb' ? 'qcc-kb' : 'qcc-logs';
    QCC.rerender();
  };

  QCC.actions.kbcNav = function (id) {
    if (id) go(id);
  };

  QCC.actions.kbcPortrait = function (recordId) {
    if (!recordId) return;
    if (typeof window.navigateTo === 'function') window.navigateTo('sp-patients');
    if (typeof window._spOpenDetail === 'function') window._spOpenDetail(recordId);
  };

  QCC.actions.kbcSediment = function (corrId) {
    openKbForm(corrId || 'new');
  };

  /* 知识条目 → AI 质控优化：这条经验对应的规则，直接作为学习样本入池，
     规则配置页的「AI 反馈学习」会把它算进学习样本并据此给建议。 */
  QCC.actions.kbcToAi = function (kbId) {
    var k = QCC.db.kb.filter(function (x) { return x.id === kbId; })[0];
    if (!k) { QCC.toast('知识条目不存在', 'error'); return; }
    if (k.aiOpt) { QCC.toast('该知识条目已在 AI 质控优化池中'); return; }

    /* 归属规则：沿知识条目的来源事件找修正记录，再按事件画像字段映射到规则；
       映射不上就入池但标「待补规则」，不硬塞进某条规则。 */
    var rid = '';
    var corrs = QCC.db.corrections.filter(function (c) { return c.eventId === k.sourceEventId; });
    for (var i = 0; i < corrs.length && !rid; i++) {
      if (typeof QCC.aiRuleOfCorrection === 'function') rid = QCC.aiRuleOfCorrection(corrs[i]) || '';
    }

    k.aiOpt = { at: QCC.nowStr(), ruleId: rid, by: k.by || '—' };
    QCC.save();
    QCC.toast(rid
      ? '已加入 AI 质控优化：作为 ' + rid + ' 的学习样本'
      : '已加入 AI 质控优化：暂未匹配规则，将用于补充规则库');
    QCC.rerender();
  };

  /* 勾选与批量导出：只改选择状态，不整页重渲染，避免勾选时列表跳动 */
  QCC._kbcSel = function (el) {
    var id = el.getAttribute('data-cid');
    if (el.checked) state.sel[id] = 1; else delete state.sel[id];
    syncSelLabel();
  };

  QCC._kbcSelAll = function (checked) {
    lastLogIds.forEach(function (id) {
      if (checked) state.sel[id] = 1; else delete state.sel[id];
    });
    Array.prototype.forEach.call(document.querySelectorAll('.kbc-row-check'), function (cb) {
      cb.checked = !!checked;
    });
    syncSelLabel();
  };

  function syncSelLabel() {
    var label = document.getElementById('kbcSelCount');
    if (label) label.textContent = '（已选 ' + Object.keys(state.sel).length + ' 条）';

    var all = document.getElementById('kbcSelAll');
    if (!all) return;
    var visible = lastLogIds.length;
    var hit = lastLogIds.filter(function (id) { return state.sel[id]; }).length;
    all.checked = visible > 0 && hit === visible;
    all.indeterminate = hit > 0 && hit < visible;
  }

  QCC.actions.kbcExport = function () {
    var ids = Object.keys(state.sel);
    if (!ids.length) { QCC.toast('请先勾选要导出的修正记录', 'error'); return; }

    var rows = QCC.db.corrections.filter(function (c) { return state.sel[c.id]; });
    rows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });

    var header = ['修正单号', '事件编号', '画像编号', '偏差原因', '修正前值', '修正后值', '验证结果', '处理人', '修正时间', '验证时间'];
    var lines = [header.map(csvCell).join(',')];
    rows.forEach(function (c) {
      var ev = QCC.findEvent(c.eventId);
      var pid = (ev && ev.recordRef && ev.recordRef.recordId) || '';
      lines.push([c.id, c.eventId, pid, c.reason, c.before, c.after, c.result, c.by || '', c.at || '', c.verifiedAt || '']
        .map(csvCell).join(','));
    });

    /* UTF-8 BOM：Excel 打开中文 CSV 不乱码 */
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '修正日志样本_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    QCC.toast('已导出 ' + rows.length + ' 条修正记录');
  };

  /* 筛选器变更：以 DOM 为准回写筛选条件，再整页重渲染（不设“查询”按钮） */
  QCC._kbcLogFilter = function () {
    function val(id) {
      var el = document.getElementById(id);
      return el ? el.value : '';
    }
    logFilter.kw = val('kbcFKw');
    logFilter.result = val('kbcFResult');
    logFilter.from = val('kbcFFrom');
    logFilter.to = val('kbcFTo');
    QCC.rerender();
  };

  /* 输入即搜：逐字生效。重渲染会替换输入框，这里回填焦点与光标位置 */
  var inputTimer = null;
  var pendingFocus = null;

  function rerenderKeepFocus(id, pos) {
    pendingFocus = { id: id, pos: pos };
    clearTimeout(inputTimer);
    inputTimer = setTimeout(function () {
      QCC.rerender();
      var f = pendingFocus;
      pendingFocus = null;
      if (!f) return;
      var el = document.getElementById(f.id);
      if (!el) return;
      el.focus();
      try { el.setSelectionRange(f.pos, f.pos); } catch (e) {}
    }, 220);
  }

  /* 修正日志的文本筛选同样即时生效（下拉 / 日期由 onchange 直接触发） */
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || !el.id) return;
    if (el.id === 'kbcFKw') {
      logFilter.kw = el.value;
      rerenderKeepFocus(el.id, el.selectionStart);
    }
  }, false);

  /* ---------------- 路由注册 ---------------- */
  /* 修正日志 / 知识库共用 qcc-logs 页内双页签；知识库不再设独立详情路由 */
  QCC.register('qcc-logs', renderPage);
  QCC.register('qcc-kb', renderPage);

  /* ---------------- 样式 ---------------- */
  var CSS = [
    /* 修正日志 / 知识库表格：列宽固定，长文本换行而不是挤成一字一行 */
    '.qce-log-table,.qce-kb-table{table-layout:fixed}',
    '.qce-log-table td,.qce-kb-table td{vertical-align:top;line-height:1.6}',
    '.qce-log-table td .qcc-diff-old,.qce-log-table td .qcc-diff-new{display:inline;white-space:normal}',
    /* 操作列：只剩「沉淀为知识条目」一个按钮，窄列也不截断 */
    '.qce-log-table td.qcc-log-ops{white-space:normal}',
    /* 统一搜索框比默认 190px 宽一档，占位文案「事件编号 / 画像编号 / 处理人」不被截断 */
    '.qcc-filter .form-group:has(#kbcFKw){width:300px}'
  ].join('');
  var style = document.createElement('style');
  style.setAttribute('data-qcc', 'knowledge');
  style.textContent = CSS;
  document.head.appendChild(style);

  if (typeof console !== 'undefined') console.log('[qc-center] knowledge module loaded');
})();

