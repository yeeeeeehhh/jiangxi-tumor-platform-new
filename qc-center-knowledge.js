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
    kw: '',        // 知识库关键词
    tag: '',       // 知识库当前选中标签（空 = 不筛）
    sel: {}        // 修正日志已勾选行：{ 修正单号: 1 }
  };
  var logFilter = { eventId: '', party: '', result: '', from: '', to: '' };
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

  /* ---------------- 优化建议（AI 反馈优化，第 11 条功能点） ----------------
     不接模型，用确定性统计：把「验证通过」的修正按「字段 + 修正模式」聚合，
     同一模式出现 2 次以上就给一条建议。同样输入每次结果一致，可复现、可解释。
     字段名从事件摘要里取（「画像字段缺失：分级」/ 规则名），取不到就归到「其他」。
     每条建议可以：采纳为知识条目（写入 kb）或忽略（记在本地，不再出现）。 */
  var LS_ADV_IGNORE = 'jx.qcc.advice.ignored.v1';

  function adviceIgnored() {
    var raw = QCC.store.get(LS_ADV_IGNORE);
    if (!raw) return {};
    try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
  }
  function ignoreAdvice(key) {
    var m = adviceIgnored();
    m[key] = 1;
    QCC.store.set(LS_ADV_IGNORE, JSON.stringify(m));
  }

  /* 从事件里抽「问题对象」：优先取画像字段名（最准确），其次从摘要里抠字段名，
     都取不到就截断摘要。目标是短、可聚合——同一个字段的多次修正要能归到一组。 */
  function subjectOf(e) {
    if (!e) return '其他';
    if (e.sourceLane === 'missing' && e.sourceRule) {
      var meta = window.SP_QC_API && window.SP_QC_API.fieldMeta ? window.SP_QC_API.fieldMeta(e.sourceRule) : null;
      if (meta && meta.label) return meta.label;
      if (e.sourceRule === '__modes') return '治疗方式';
    }
    var sum = String(e.summary || '');
    /* 「画像字段缺失：分级（患者）」→ 分级 */
    var m = /[：:]\s*([^（(，,]+)/.exec(sum);
    if (m && m[1]) return m[1].trim().slice(0, 10);
    /* 「病理分级「中分化」与病理报告原文「低分化」不一致」→ 取第一个「」里的内容所属的字段名 */
    var q = /^([^「」]{2,10})「/.exec(sum);
    if (q && q[1]) return q[1].trim();
    return sum.slice(0, 10) || '其他';
  }

  /* 修正模式：把前后值归一成「补录 / 改值 / 作废」三类 */
  function patternOf(c) {
    var before = String(c.before || '').trim();
    var after = String(c.after || '').trim();
    if (!before && after) return '补录';
    if (/作废|删除|撤销/.test(after)) return '作废';
    if (/未记录|空|—/.test(before)) return '补录';
    return '改值';
  }

  /* 生成建议：按「问题对象 + 修正模式」聚合，次数 ≥ 2 才出 */
  function buildAdvice() {
    var ignored = adviceIgnored();
    var groups = {};
    QCC.db.corrections.forEach(function (c) {
      if (c.result !== '通过') return;                 /* 只统计已验证通过的修正 */
      var e = QCC.findEvent(c.eventId);
      var subject = subjectOf(e);
      var pat = patternOf(c);
      var key = subject + '|' + pat;
      var g = groups[key] || (groups[key] = {
        key: key, subject: subject, pattern: pat, count: 0,
        examples: [], events: {}, depts: {}
      });
      g.count++;
      g.events[c.eventId] = 1;
      if (e && e.dept) g.depts[e.dept] = 1;
      if (g.examples.length < 3 && c.reason) g.examples.push(c.reason);
    });

    var advice = [];
    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      if (g.count < 2 || ignored[key]) return;
      var depts = Object.keys(g.depts).join('、') || '—';
      var text = g.subject + '「' + g.pattern + '」修正 ' + g.count + ' 次' +
        '（涉及 ' + Object.keys(g.events).length + ' 条事件，责任科室 ' + depts + '）。';
      if (g.pattern === '补录') {
        text += '同类字段系统性缺失，建议在采集端设为必填或增加录入校验。';
      } else if (g.pattern === '改值') {
        text += '同类字段反复改值，建议核对上游数据源（如病理报告 / 登记报告卡）的取值口径，必要时在采集端加一致性校验。';
      } else {
        text += '同类记录反复作废，建议检查查重规则与录入流程。';
      }
      advice.push({
        key: key, subject: g.subject, pattern: g.pattern,
        count: g.count, events: Object.keys(g.events).length,
        depts: depts, text: text, examples: g.examples,
        tag: g.subject
      });
    });
    advice.sort(function (a, b) { return b.count - a.count; });
    return advice;
  }

  function renderAdvice() {
    var list = buildAdvice();
    var head = '<div class="qcc-hint" style="margin-bottom:12px">' +
      '按「问题对象 + 修正模式」统计已验证通过的修正，出现 2 次以上即给出建议。' +
      '建议基于历史修正数据聚合，不用随机数，同样数据每次结果一致。</div>';

    if (!list.length) {
      return QCC.panel('优化建议', head + QCC.empty('修正样本不足（同一类问题需出现 2 次以上），暂无可给出的建议'));
    }

    var cards = list.map(function (a) {
      return '<div class="qcc-card qce-adv">' +
        '<div class="qcc-card-title">' + E(a.subject) + ' · ' + E(a.pattern) + ' ' + a.count + ' 次</div>' +
        '<div class="qcc-card-sum">' + E(a.text) + '</div>' +
        (a.examples.length
          ? '<div class="qcc-card-meta" style="flex-direction:column;align-items:flex-start;gap:4px">' +
              a.examples.map(function (x) {
                return '<span>· ' + E(clip(x, 60)) + '</span>';
              }).join('') + '</div>'
          : '') +
        '<div class="qce-adv-ops">' +
          '<button type="button" class="btn btn-primary btn-sm" data-qcc="kbcAdviceAdopt" data-arg="' +
            E(a.key) + '">采纳为知识条目</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qcc="kbcAdviceIgnore" data-arg="' +
            E(a.key) + '">忽略</button>' +
        '</div></div>';
    }).join('');

    return QCC.panel('优化建议（' + list.length + ' 条）', head + '<div class="qcc-card-list">' + cards + '</div>');
  }

  /* 采纳：把建议写进知识库，标签用问题对象，来源事件留空（一条建议覆盖多条事件） */
  QCC.actions.kbcAdviceAdopt = function (key) {
    var a = buildAdvice().filter(function (x) { return x.key === key; })[0];
    if (!a) { QCC.toast('建议已失效，请刷新', 'error'); return; }
    var k = QCC.createKb({
      title: a.subject + '「' + a.pattern + '」问题的处理建议',
      problem: '基于 ' + a.count + ' 条已验证修正的统计：' + a.text,
      solution: a.examples.length ? ('典型修正原因：\n' + a.examples.map(function (x) { return '· ' + x; }).join('\n')) : '',
      tags: [a.tag, '优化建议']
    });
    if (!k) { QCC.toast('知识条目创建失败', 'error'); return; }
    ignoreAdvice(key);   /* 采纳后不再重复出现 */
    QCC.toast('已采纳为知识条目：' + k.title);
    QCC.rerender();
  };
  QCC.actions.kbcAdviceIgnore = function (key) {
    ignoreAdvice(key);
    QCC.toast('已忽略该建议');
    QCC.rerender();
  };

  /* ---------------- P06：修正日志查询 ---------------- */
  function logRows() {
    var f = logFilter;
    var rows = QCC.db.corrections.map(function (c) {
      return { c: c, e: QCC.findEvent(c.eventId) || null };
    });

    if (f.eventId) {
      var idKw = f.eventId.trim().toLowerCase();
      rows = rows.filter(function (m) {
        return String(m.c.eventId || '').toLowerCase().indexOf(idKw) >= 0;
      });
    }
    if (f.party) {
      var p = f.party.trim();
      rows = rows.filter(function (m) {
        /* 科室/医生：同时匹配事件的责任科室/医生与修正、验证环节的操作人 */
        var hay = [m.e && m.e.dept, m.e && m.e.doctor, m.c.by, m.c.verifier].join(' ');
        return hay.indexOf(p) >= 0;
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

  function renderLogs() {
    var rows = logRows();
    lastLogIds = rows.map(function (m) { return m.c.id; });

    var filterBar = QCC.filterBar([
      {
        id: 'kbcFEvent', label: '事件编号', placeholder: '如 DX-2026-0003',
        value: logFilter.eventId
      },
      {
        id: 'kbcFParty', label: '科室 / 医生', placeholder: '科室名或医生姓名',
        value: logFilter.party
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
      actions: '<button type="button" class="btn btn-outline btn-sm" data-qcc="kbcExport" id="kbcExportBtn">' +
        '导出样本<span id="kbcSelCount">（已选 ' + Object.keys(state.sel).length + ' 条）</span></button>'
    });

    var selCount = lastLogIds.filter(function (id) { return state.sel[id]; }).length;
    var allChecked = lastLogIds.length > 0 && selCount === lastLogIds.length;

    var table;
    if (!rows.length) {
      table = QCC.empty('当前筛选条件下没有修正记录');
    } else {
      table = '<div class="table-wrap"><table class="data-table qce-log-table" style="min-width:1180px">' +
        '<thead><tr>' +
        '<th style="width:36px"><input type="checkbox" id="kbcSelAll"' + (allChecked ? ' checked' : '') +
        ' onchange="QCC._kbcSelAll(this.checked)" aria-label="全选当前筛选结果"></th>' +
        '<th style="width:118px">事件编号</th><th style="width:180px">修正前值</th><th style="width:190px">修正后值</th>' +
        '<th style="min-width:200px">原因说明</th>' +
        '<th style="width:84px">验证结果</th><th style="width:76px">验证人</th><th style="width:132px">修正时间</th>' +
        '<th style="width:186px">操作</th>' +
        '</tr></thead><tbody>' +
        rows.map(function (m) {
          var c = m.c;
          var reason = String(c.reason || '');
          return '<tr>' +
            '<td><input type="checkbox" class="kbc-row-check" data-cid="' + E(c.id) + '"' +
              (state.sel[c.id] ? ' checked' : '') + ' onchange="QCC._kbcSel(this)" aria-label="选择该修正记录"></td>' +
            '<td><span class="qcc-op-link" data-qcc="kbcNav" data-arg="' + E('qcc-event|' + c.eventId) + '">' +
              E(c.eventId) + '</span></td>' +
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
            '<td style="white-space:normal;word-break:break-word"><span title="' + E(reason) + '">' +
              E(clip(reason, 26)) + '</span></td>' +
            '<td>' + resultBadge(c.result) + '</td>' +
            '<td>' + E(c.verifier || '—') + '</td>' +
            '<td class="qcc-mono">' + E(c.at || '—') + '</td>' +
            '<td class="qcc-nowrap">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="kbcNav" data-arg="' +
                E('qcc-event|' + c.eventId) + '">查看详情</button> ' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="kbcSediment" data-arg="' +
                E(c.id) + '">沉淀为知识条目</button>' +
            '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }

    return QCC.page({
      id: 'qcc-logs',
      title: '修正日志',
      sub: '每一次数据修正的「修正前 → 修正后」、原因说明与验证结论；可勾选导出样本，或把处理经验沉淀为知识条目。',
      body: filterBar + QCC.panel('修正记录（' + rows.length + ' 条）', table)
    });
  }

  /* ---------------- P07：知识库列表 ---------------- */
  function kbTags() {
    var seen = {};
    QCC.db.kb.forEach(function (k) {
      (k.tags || []).forEach(function (t) { seen[t] = 1; });
    });
    return Object.keys(seen).sort(function (a, b) {
      try { return a.localeCompare(b, 'zh'); } catch (e) { return a < b ? -1 : 1; }
    });
  }

  function kbItems() {
    var kw = state.kw.trim().toLowerCase();
    var list = QCC.db.kb.slice();
    if (state.tag) {
      list = list.filter(function (k) { return (k.tags || []).indexOf(state.tag) >= 0; });
    }
    if (kw) {
      list = list.filter(function (k) {
        var hay = [k.title, (k.tags || []).join(' '), k.problem].join(' ').toLowerCase();
        return hay.indexOf(kw) >= 0;
      });
    }
    list.sort(function (a, b) {
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    });
    return list;
  }

  function renderKbList() {
    var items = kbItems();
    var tags = kbTags();

    var search =
      '<div class="filter-bar qcc-filter">' +
        '<div class="form-group wide"><label>关键词</label>' +
          '<input id="kbcSearch" type="search" value="' + E(state.kw) +
          '" placeholder="搜索标题 / 标签 / 问题描述" oninput="QCC._kbcSearch(this)"></div>' +
        '<div class="sp-filter-actions qcc-muted" style="font-size:12.5px">共 ' + items.length + ' 条知识条目</div>' +
      '</div>';

    var tagbar = '<div class="qcc-tagbar" id="kbcTagbar">' +
      (tags.length
        ? tags.map(function (t) {
            return '<span class="qcc-tag' + (state.tag === t ? ' is-active' : '') +
              '" data-qcc="kbcTag" data-arg="' + E(t) + '" title="点击筛选，再次点击取消">' + E(t) + '</span>';
          }).join('')
        : '<span class="qcc-muted">暂无标签</span>') +
      '</div>';

    var list;
    if (!items.length) {
      list = QCC.empty('没有匹配的知识条目。可点击右上角「新建知识条目」沉淀一条。');
    } else {
      list = '<div class="qcc-card-list">' + items.map(function (k) {
        return '<div class="qcc-card" data-qcc="kbcNav" data-arg="' + E('qcc-kb|' + k.id) + '">' +
          '<div class="qcc-card-title">' + E(k.title) + '</div>' +
          ((k.tags && k.tags.length)
            ? '<div class="qcc-tagbar" style="padding:8px 0 0">' + k.tags.map(function (t) {
                return '<span class="qcc-tag">' + E(t) + '</span>';
              }).join('') + '</div>'
            : '') +
          '<div class="qcc-card-sum">' + E(k.problem || '') + '</div>' +
          '<div class="qcc-card-meta">' +
            '<span>创建时间：' + E(k.createdAt || '—') + '</span>' +
            '<span>创建人：' + E(k.by || '—') + '</span>' +
          '</div>' +
          '</div>';
      }).join('') + '</div>';
    }

    return QCC.page({
      id: 'qcc-kb',
      title: '知识库',
      sub: '上半部分是系统根据历史修正给出的优化建议，下半部分是已沉淀的处理口径；卡片点击进入只读详情。',
      actions: '<button type="button" class="btn btn-primary btn-sm" data-qcc="kbcSediment" data-arg="new">新建知识条目</button>',
      body: renderAdvice() + '<div style="height:16px"></div>' + search + tagbar + list
    });
  }

  /* ---------------- P08：知识条目详情 ---------------- */
  function renderKbDetail(id) {
    var k = QCC.findKb(id);
    var backBtn = '<button type="button" class="btn btn-ghost btn-sm" data-qcc="kbcBack">← 返回知识库</button>';

    if (!k) {
      return QCC.page({
        id: 'qcc-kb|' + id,
        title: '知识条目',
        actions: backBtn,
        body: QCC.empty('知识条目不存在或已被移除')
      });
    }

    var meta = '<div class="qcc-card-meta" style="margin-bottom:12px">' +
      '<span>创建人：' + E(k.by || '—') + '</span>' +
      '<span>创建时间：' + E(k.createdAt || '—') + '</span>' +
      (k.sourceEventId
        ? '<span>来源事件：<span class="qcc-op-link" data-qcc="kbcNav" data-arg="' +
            E('qcc-event|' + k.sourceEventId) + '">' + E(k.sourceEventId) + '</span></span>'
        : '') +
      '</div>';

    var tags = (k.tags && k.tags.length)
      ? '<div class="qcc-tagbar" style="padding:0 0 14px">' + k.tags.map(function (t) {
          return '<span class="qcc-tag">' + E(t) + '</span>';
        }).join('') + '</div>'
      : '';

    var body = meta + '<div>' + tags + '</div>' +
      QCC.panel('问题描述', '<div style="font-size:13.5px;line-height:1.9;white-space:pre-wrap">' +
        E(k.problem || '—') + '</div>') +
      '<div style="height:12px"></div>' +
      QCC.panel('处理方案', '<div style="font-size:13.5px;line-height:1.9;white-space:pre-wrap">' +
        E(k.solution || '—') + '</div>');

    return QCC.page({
      id: 'qcc-kb|' + id,
      title: k.title,
      sub: '知识库 · 只读条目',
      actions: backBtn,
      body: body
    });
  }

  /* ---------------- 页签 ---------------- */
  function tabsHtml() {
    return QCC.tabs([
      { key: 'logs', label: '修正日志', count: QCC.db.corrections.length },
      { key: 'kb', label: '知识库', count: QCC.db.kb.length }
    ], state.tab, 'kbcSwitch');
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
      QCC.field({ id: 'kbcKbTags', label: '标签', value: '', placeholder: '多个标签用逗号或空格分隔',
        hint: '标签用于知识库筛选，建议复用已有标签' }) +
      '</div>';

    var foot = '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
      '<button type="button" class="btn btn-primary" data-qcc="kbcSave" data-arg="' +
        E(corr ? corr.id : 'new') + '">保存并查看</button>';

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
    go('qcc-kb|' + k.id);
  };

  /* ---------------- 交互动作 ---------------- */
  QCC.actions.kbcSwitch = function (key) {
    if (key !== 'logs' && key !== 'kb' && key !== 'advice') return;
    state.tab = key;
    QCC.rerender();
  };

  QCC.actions.kbcNav = function (id) {
    if (id) go(id);
  };

  QCC.actions.kbcBack = function () {
    state.tab = 'kb';
    go('qcc-kb');
  };

  QCC.actions.kbcTag = function (tag) {
    state.tag = state.tag === tag ? '' : tag;
    QCC.rerender();
  };

  QCC.actions.kbcSediment = function (corrId) {
    openKbForm(corrId || 'new');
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

    var header = ['修正单号', '事件编号', '修正前值', '修正后值', '原因说明', '验证结果', '验证人', '修正人', '修正时间', '验证时间'];
    var lines = [header.map(csvCell).join(',')];
    rows.forEach(function (c) {
      lines.push([c.id, c.eventId, c.before, c.after, c.reason, c.result, c.verifier || '', c.by || '', c.at || '', c.verifiedAt || '']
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
    logFilter.eventId = val('kbcFEvent');
    logFilter.party = val('kbcFParty');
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

  QCC._kbcSearch = function (el) {
    state.kw = el.value;
    rerenderKeepFocus('kbcSearch', el.selectionStart);
  };

  /* 修正日志的文本筛选同样即时生效（下拉 / 日期由 onchange 直接触发） */
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || !el.id) return;
    if (el.id === 'kbcFEvent' || el.id === 'kbcFParty') {
      if (el.id === 'kbcFEvent') logFilter.eventId = el.value;
      else logFilter.party = el.value;
      rerenderKeepFocus(el.id, el.selectionStart);
    }
  }, false);

  /* ---------------- 路由注册 ---------------- */
  /* 两个菜单项各一个路由：修正日志 / 知识库（优化建议作为知识库页首区块） */
  QCC.register('qcc-logs', renderLogs);
  QCC.register('qcc-kb', renderKbList);

  QCC.registerPrefix('qcc-kb|', function (id) {
    return renderKbDetail(id.slice('qcc-kb|'.length));
  });

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '.qce-adv-ops{display:flex;gap:8px;margin-top:10px}',
    /* 修正日志表格：列宽固定，长文本换行而不是挤成一字一行 */
    '.qce-log-table{table-layout:fixed}',
    '.qce-log-table td{vertical-align:top;line-height:1.6}',
    '.qce-log-table td .qcc-diff-old,.qce-log-table td .qcc-diff-new{display:inline;white-space:normal}',
    '.qce-adv .qcc-card-sum{white-space:normal;line-height:1.75}'
  ].join('');
  var style = document.createElement('style');
  style.setAttribute('data-qcc', 'knowledge');
  style.textContent = CSS;
  document.head.appendChild(style);

  if (typeof console !== 'undefined') console.log('[qc-center] knowledge module loaded');
})();
