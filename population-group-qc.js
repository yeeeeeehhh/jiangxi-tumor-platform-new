/* ==========================================================================
 * 人群纳管与分组质控（population-group-qc.js）——渲染层
 *
 * 单页 3 页签工作台 + 隐藏详情页，数据全部来自 population-group-qc-data.js（window.PGCD）：
 *   ① 高危人群纳管主记录   enroll   8 个功能点
 *   ② 患者标准化健康档案   archive  8 个功能点
 *   ③ 患者分组与干预策略   group    8 个功能点
 * 隐藏详情页：pg-case|enroll|EN2026001 / pg-case|archive|AR2026001 / pg-case|group|G101
 *
 * 主键是「患者ID」：同一患者的纳管、档案、分组在详情页交叉可见，
 * 使「纳管→建档→分组→干预」整条链路可质控、可追溯。
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.PGCD, U = window.qcUI;
  if (!D || !U) return;
  var E = D.esc;

  var HOME = 'pg-workbench';
  var CASE = 'pg-case|';

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .pg-page{min-width:0}',
    '#pageContainer .pg-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}',
    '#pageContainer .pg-tab{padding:7px 14px;border:1px solid var(--border);border-radius:6px;background:#fff;cursor:pointer;font-size:13px;color:#475569}',
    '#pageContainer .pg-tab:hover{border-color:#9aa8b6}',
    '#pageContainer .pg-tab.on{background:#244765;border-color:#244765;color:#fff;font-weight:600}',
    '#pageContainer .pg-tab .n{opacity:.7;margin-left:6px;font-size:12px}',
    '#pageContainer .pg-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;margin-bottom:14px}',
    '#pageContainer .pg-bar .acts{display:flex;flex-wrap:wrap;gap:8px}',
    '#pageContainer .pg-hint{margin-left:auto;font-size:12px;color:#94a3b8}',
    '#pageContainer .pg-src{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;color:#64748b;margin:-6px 0 12px;padding:0 2px}',
    '#pageContainer .pg-src .k{color:#94a3b8}',
    '#pageContainer .pg-src .v{color:#334155;font-weight:600}',
    '#pageContainer .pg-filter{display:grid;grid-template-columns:repeat(var(--pg-fcols,3),minmax(150px,1fr));gap:10px 14px;padding:14px;border:1px solid var(--border);border-radius:8px;background:#fff;margin-bottom:14px}',
    '#pageContainer .pg-filter label{display:block;font-size:12px;color:#64748b;margin-bottom:4px}',
    '#pageContainer .pg-filter select,#pageContainer .pg-filter input{width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:5px;font-size:13px;background:#fff}',
    '#pageContainer .pg-filter .acts{grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end}',
    '#pageContainer .pg-form label{display:block;font-size:12px;color:#64748b;margin-bottom:4px}',
    '#pageContainer .pg-form input,#pageContainer .pg-form select,#pageContainer .pg-form textarea{width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:5px;font-size:13px;background:#fff;box-sizing:border-box}',
    '#pageContainer .pg-form textarea{min-height:76px;resize:vertical}',
    '#pageContainer .pg-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}',
    '#pageContainer .pg-form .fi{margin-bottom:10px}',
    '#pageContainer .pg-form .hintx{font-size:12px;color:#94a3b8;margin-top:4px}',
    '#pageContainer .pg-warn{background:#fff8ee;border-left:3px solid #d98b2b;padding:10px 12px;border-radius:4px;margin-bottom:12px;font-size:13px;color:#7a4a00}',
    '#pageContainer .pg-ok{background:#f1f8f2;border-left:3px solid #2e7d32;padding:10px 12px;border-radius:4px;margin-bottom:12px;font-size:13px;color:#1b5e20}',
    '#pageContainer .pg-cond{font-family:ui-monospace,Consolas,monospace;font-size:12px;background:#f1f5f9;padding:2px 6px;border-radius:4px;color:#334155}'
  ];
  (function () {
    var s = document.createElement('style');
    s.textContent = CSS.join('\n');
    document.head.appendChild(s);
  })();

  /* ==================== 功能点对照 ==================== */
  var FP_MAP = {
    '高危人群纳管主记录': [
      ['1', '加载高危人群纳管记录', '工具条「从来源系统加载」→ PGCD.reloadEnrolls；表格列 = 纳管ID/患者ID/依据/纳管时间/审核医生/审核状态'],
      ['2', '校验纳管依据合规性', '「校验纳管依据」→ PGCD.checkBasis（家族史须 ≥2 名一级亲属确诊；说明 <6 字判依据模糊）'],
      ['3', '验证纳管时间及时性', '「校验纳管时限」→ PGCD.checkTimeliness（确诊后 72 小时）；表格「时限」列实时显示'],
      ['4', '输出纳管超时预警清单', '「超时预警清单」→ PGCD.lateList()，按超时小时数降序，可一键标记整改'],
      ['5', '查询某患者的纳管质控状态', '行「查询」→ 详情页 pg-case|enroll|<纳管ID>：状态 / 审核人 / 审核时间 / 问题项'],
      ['6', '提交纳管质控意见', '详情页意见表单 → PGCD.submitOpinion(\'enroll\',…)；结论=通过/需整改，落日志'],
      ['7', '导出纳管质控结果报表', '「导出报表」→ PGCD.exportEnrollReport()：统计汇总 + 问题分布 + 依据分布 + 明细'],
      ['8', '标记需整改的纳管记录', '行「标记整改」→ PGCD.markRectify（责任人+限期）；「批量自动标记」→ PGCD.autoRectify()']
    ],
    '患者标准化健康档案': [
      ['1', '加载患者健康档案数据', '页签顶部「数据来源」标注（患者主数据自动同步时间）；表格列 = 档案ID/患者ID/完整性/最后更新'],
      ['2', '校验档案结构完整性', '「结构完整性校验」→ PGCD.checkArchive（11 个字段加权评分，必填权重 2）'],
      ['3', '验证关键字段准确性', '「关键字段核对」→ 与患者主数据比对 年龄/性别/肿瘤类型/分期，识别数据漂移'],
      ['4', '输出档案更新滞后预警', '「更新滞后预警」→ PGCD.staleArchiveList()（超过 30 天未更新）'],
      ['5', '查询某患者的档案质控状态', '行「查询」→ 详情页 pg-case|archive|<档案ID>：完整性 / 评分构成 / 漂移项'],
      ['6', '提交档案质控修正意见', '详情页意见表单 → PGCD.submitOpinion(\'archive\',…)，可标注责任人'],
      ['7', '导出档案质控汇总表', '「导出汇总表」→ PGCD.exportArchiveReport()：完整性评分 + 更新频率 + 问题分类'],
      ['8', '标记低质量档案', '行「标记低质量」→ PGCD.markLowQuality（通知科室）；「批量自动标记」→ PGCD.autoMarkLowQuality()']
    ],
    '患者分组与干预策略': [
      ['1', '加载患者分组与干预记录', '页签顶部「数据来源」标注（分组引擎按条件自动计算）；读分组条件/成员/随访计划ID/科研邀请ID；「同步成员」按条件重算'],
      ['2', '校验分组逻辑合理性', '「分组逻辑校验」→ PGCD.checkGroup（高危组须含 III 期及以上或风险=高）'],
      ['3', '验证成员归属准确性', '「成员归属核验」→ PGCD.memberAudit（误纳入 / 漏纳入 / 准确率）'],
      ['4', '输出分组冲突预警清单', '「分组冲突清单」→ PGCD.groupConflicts（互斥分组=分组矛盾，同类两组=重复纳组）'],
      ['5', '查询某分组的质控状态', '行「查询」→ 详情页 pg-case|group|<分组ID>：成员数 / 干预策略 / 质控结果 / 问题项'],
      ['6', '提交分组质控意见', '详情页意见表单 → PGCD.submitOpinion(\'group\',…)；结论=通过/需调整'],
      ['7', '导出分组质控分析报表', '「导出分析报表」→ PGCD.exportGroupReport()：合规率 + 成员准确率 + 策略匹配度'],
      ['8', '标记高风险分组', '行「标记高风险」→ PGCD.markHighRisk（触发紧急审查）；「批量自动标记」→ PGCD.autoMarkHighRisk()']
    ]
  };

  function fpListModal() {
    var total = 0, body = '';
    Object.keys(FP_MAP).forEach(function (k) {
      total += FP_MAP[k].length;
      body += '<div style="font-weight:600;margin:12px 0 6px">' + E(k) + '（' + FP_MAP[k].length + ' 项）</div>' +
        '<table class="data-table" style="width:100%;font-size:13px"><thead><tr><th style="width:44px">#</th><th style="width:230px">功能点</th><th>实现入口</th></tr></thead><tbody>' +
        FP_MAP[k].map(function (r) {
          return '<tr><td>' + r[0] + '</td><td>' + E(r[1]) + '</td><td style="color:#475569">' + E(r[2]) + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
    U.modal('功能点实现对照（共 ' + total + ' 项）', body, '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  /* ==================== 状态 ==================== */
  var TABS = ['高危人群纳管主记录', '患者标准化健康档案', '患者分组与干预策略'];
  var ST = {
    tab: TABS[0],
    page: { enroll: 1, archive: 1, group: 1 },
    filter: {
      enroll: { state: '', basis: '', kw: '' },
      archive: { state: '', code: '', kw: '' },
      group: { kind: '', state: '', kw: '' }
    },
    detail: { kind: '', id: '' }
  };
  var PER = 10;

  function refresh() {
    window.renderPage(ST.tab === 'DETAIL' ? CASE + ST.detail.kind + '|' + ST.detail.id : HOME);
  }

  /* ==================== 小工具 ==================== */
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  function sel(id, opts, v) {
    var h = '<select id="' + id + '">';
    opts.forEach(function (o) {
      var ov, ol;
      if (Array.isArray(o)) { ov = o[0]; ol = o[1]; }
      else if (o && typeof o === 'object') { ov = o.v; ol = o.l; }
      else { ov = o; ol = o; }
      h += '<option value="' + E(ov) + '"' + (String(ov) === String(v == null ? '' : v) ? ' selected' : '') + '>' + E(ol) + '</option>';
    });
    return h + '</select>';
  }
  function formRow(label, inner, hint) {
    return '<div class="fi"><label>' + E(label) + '</label>' + inner + (hint ? '<div class="hintx">' + E(hint) + '</div>' : '') + '</div>';
  }
  function optAll(list, placeholder) {
    return [['', placeholder || '全部']].concat(list.map(function (x) { return [x, x]; }));
  }
  function filterBar(fields, key) {
    return '<div class="pg-filter" style="--pg-fcols:' + fields.length + '">' + fields.map(function (f) {
      return '<div><label>' + E(f.label) + '</label>' + f.inner.replace(/<(select|input)\s/, '<$1 data-pgf="' + f.key + '" ') + '</div>';
    }).join('') +
      '<div class="acts"><button class="btn btn-ghost btn-sm" data-qc="pg:filter:reset:' + key + '">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:filter:apply:' + key + '">查询</button></div></div>';
  }
  function readFilter() {
    var out = {};
    var nodes = document.querySelectorAll('#pageContainer [data-pgf]');
    for (var i = 0; i < nodes.length; i++) out[nodes[i].getAttribute('data-pgf')] = String(nodes[i].value || '');
    return out;
  }

  /* 状态徽标 */
  function stBadge(s, kind) {
    var map = kind === 'archive'
      ? { '待质控': 'info', '已通过': 'success', '低质量': 'danger' }
      : kind === 'group'
        ? { '待质控': 'info', '已通过': 'success', '高风险': 'danger' }
        : { '待质控': 'info', '已通过': 'success', '需整改': 'orange' };
    return '<span class="badge badge-' + (map[s] || 'neutral') + '">' + E(s) + '</span>';
  }
  function lvBadge(lv) {
    return '<span class="badge badge-' + (lv === D.TIMELINESS_HOURS ? 'neutral' : (lv === '严重' ? 'danger' : 'caution')) + '">' + E(lv) + '</span>';
  }
  function okBadge(ok) { return '<span class="badge badge-' + (ok ? 'success' : 'danger') + '">' + (ok ? '通过' : '不通过') + '</span>'; }
  function scoreCell(v) {
    var tone = v >= 85 ? 'success' : v >= 70 ? 'orange' : 'danger';
    return '<span class="badge badge-' + tone + '">' + v + ' 分</span>';
  }
  function pct(n) {
    var tone = n >= 90 ? 'success' : n >= 80 ? 'orange' : 'danger';
    return '<span class="badge badge-' + tone + '">' + n + '%</span>';
  }
  function codeList(issues) {
    if (!issues || !issues.length) return '<span style="color:#2e7d32">无</span>';
    var seen = {}, out = [];
    issues.forEach(function (x) { if (!seen[x.code]) { seen[x.code] = 1; out.push(x.code); } });
    return out.map(function (c) { return '<span class="badge badge-' + (/缺失|不足|非法|异常|超时|不存在/.test(c) ? 'danger' : 'caution') + '">' + E(c) + '</span>'; }).join(' ');
  }

  /* ==================== 页签与页头 ==================== */
  function tabs() {
    var s = D.stats();
    var cnt = { '高危人群纳管主记录': s.enroll.total, '患者标准化健康档案': s.archive.total, '患者分组与干预策略': s.group.total };
    return '<div class="pg-tabs">' + TABS.map(function (t) {
      return '<button class="pg-tab' + (ST.tab === t ? ' on' : '') + '" data-qc="pg:tab:' + t + '">' + E(t) + '<span class="n">' + cnt[t] + '</span></button>';
    }).join('') + '</div>';
  }
  function head(sub, extraActs) {
    return U.head('人群纳管与分组质控', sub, '', false,
      (extraActs || '') +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:fp">功能点对照</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:reset">重置演示数据</button>');
  }

  /* 数据来源标注：替代原「加载 xx 记录」按钮，说明本页签数据由哪个系统同步而来、何时落库 */
  function srcBar(kind) {
    var si = D.syncInfo();
    var src = kind === 'enroll' ? si.enrollSources.join(' / ') :
      kind === 'archive' ? si.archiveSource : si.groupSource;
    var what = kind === 'enroll' ? '纳管记录' : kind === 'archive' ? '健康档案' : '分组与干预策略';
    return '<div class="pg-src">' +
      '<span class="k">数据来源</span><span class="v">' + E(src) + '</span>' +
      '<span class="k">·</span><span class="k">最近同步</span><span class="v">' + E(si.at) + '</span>' +
      '<span class="k">·</span><span class="k">同步方式</span><span>接口自动同步（' + E(what) + '，供质控使用）</span>' +
      '</div>';
  }

  /* ==================== 页签① 纳管 ==================== */
  function filteredEnrolls() {
    var f = ST.filter.enroll, kw = f.kw.toLowerCase();
    return D.enrolls().filter(function (e) {
      var p = D.patientOf(e.patientId) || {};
      if (f.state && e.state !== f.state) return false;
      if (f.basis && e.basis !== f.basis) return false;
      if (kw) {
        var hay = (e.id + ' ' + e.patientId + ' ' + (p.name || '') + ' ' + (e.basisDetail || '')).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function renderEnroll() {
    var s = D.enrollStats(), list = filteredEnrolls();
    var sl = U.slice(list, ST.page.enroll, PER);

    var kpi = U.kpis([
      { l: '纳管记录总数', v: s.total, m: '条' },
      { l: '质控通过率', v: s.passRate, m: '%', tone: s.passRate >= 80 ? 'up' : 'warn', action: 'pg:kpi:enroll:pass' },
      { l: '需整改', v: s.rectify, m: '条', tone: s.rectify ? 'warn' : '', action: 'pg:kpi:enroll:rectify' },
      { l: '待质控', v: s.wait, m: '条', action: 'pg:kpi:enroll:wait' },
      { l: '纳管超时率', v: s.lateRate, m: '%', tone: s.lateRate > 20 ? 'bad' : 'warn', action: 'pg:kpi:enroll:late' }
    ], 5);

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:enroll:load">从来源系统加载</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:basis">校验纳管依据</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:time">校验纳管时限</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:enroll:late">超时预警清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:auto">批量自动标记整改</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:export">导出报表</button>' +
      '</div><div class="pg-hint">判定口径：家族史须 ≥2 名一级亲属确诊；确诊后 ' + D.TIMELINESS_HOURS + ' 小时内完成纳管</div></div>';

    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-e-state', optAll(D.ENROLL_ST), ST.filter.enroll.state) },
      { key: 'basis', label: '纳管依据', inner: sel('pgf-e-basis', optAll(D.BASIS), ST.filter.enroll.basis) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(ST.filter.enroll.kw) + '" placeholder="纳管ID / 患者ID / 姓名">' }
    ];

    var headers = ['纳管ID', '患者ID', '患者', '肿瘤/分期', '纳管依据', '确诊日期', '纳管时间', '#时限(h)', '依据合规', '质控状态', '审核医生', '审核时间', '问题项', '操作'];
    var rows = sl.rows.map(function (e) {
      var p = D.patientOf(e.patientId) || {};
      var t = D.checkTimeliness(e), b = D.checkBasis(e);
      return {
        cls: (!t.ok || !b.ok) ? 'abn-row' : '',
        cells: [
          { h: '<b>' + E(e.id) + '</b>' },
          { h: E(e.patientId) },
          { h: E(p.name || '—') + '<div style="font-size:12px;color:#94a3b8">' + E((p.sex || '') + ' · ' + (p.age || '') + '岁') + '</div>', raw: true },
          { h: E((p.tumor || '—') + ' / ' + (p.stage || '—')) },
          { h: E(e.basis || '未填') },
          { h: E(e.diagDate || '—') },
          { h: E(e.enrollAt || '—') },
          { h: t.hours == null ? '—' : String(t.hours), cls: t.ok ? '' : 'danger' },
          { h: okBadge(b.ok) + (b.issues.length ? ' <span style="font-size:12px;color:#b45309">' + E(b.issues.map(function (x) { return x.code; }).join('/')) + '</span>' : '') },
          { h: stBadge(e.state, 'enroll') + (e.dueDate ? '<div style="font-size:12px;color:#94a3b8">限期 ' + E(e.dueDate) + '</div>' : '') },
          { h: E(e.auditor || '—') },
          { h: E(e.auditAt || '—') },
          { h: codeList(e.issues) },
          {
            h: '<button class="qc-link" data-qc="pg:detail:enroll:' + e.id + '">查询</button>' +
              '<button class="qc-link" data-qc="pg:op:enroll:' + e.id + '">质控意见</button>' +
              '<button class="qc-link" data-qc="pg:rect:' + e.id + '">标记整改</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') + tabs() + kpi + srcBar('enroll') + bar +
      filterBar(fields, 'enroll') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的纳管记录' }) +
        U.pager(list.length, sl.page, PER, 'pge'), '', '', true) +
      U.note('来源：<b>筛查系统 / 门诊系统</b>推送的高危人群纳管记录。本页质控对象是「纳管行为是否合规、是否及时」，' +
        '不替代临床诊断。问题项由「依据合规 + 时限及时」两类规则实时计算，任一严重缺陷即可标记需整改。') +
      '</div>';
  }

  /* ==================== 页签② 档案 ==================== */
  function filteredArchives() {
    var f = ST.filter.archive, kw = f.kw.toLowerCase();
    return D.archives().filter(function (a) {
      var p = D.patientOf(a.patientId) || {};
      if (f.state && a.state !== f.state) return false;
      if (f.code) {
        var hit = (a.issues || []).some(function (x) { return x.code === f.code; });
        if (!hit) return false;
      }
      if (kw) {
        var hay = (a.id + ' ' + a.patientId + ' ' + (p.name || '')).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function renderArchive() {
    var s = D.archiveStats(), list = filteredArchives(), sl = U.slice(list, ST.page.archive, PER);

    var kpi = U.kpis([
      { l: '档案总数', v: s.total, m: '份' },
      { l: '平均完整性', v: s.avgScore, m: '分', tone: s.avgScore >= 85 ? 'up' : 'warn' },
      { l: '质控通过率', v: s.passRate, m: '%', tone: s.passRate >= 80 ? 'up' : 'warn', action: 'pg:kpi:archive:pass' },
      { l: '低质量档案', v: s.low, m: '份', tone: s.low ? 'bad' : '', action: 'pg:kpi:archive:low' },
      { l: '更新滞后', v: s.stale, m: '份', tone: s.stale ? 'warn' : '', action: 'pg:kpi:archive:stale' }
    ], 5);

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:archive:struct">结构完整性校验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:archive:field">关键字段核对</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:archive:stale">更新滞后预警</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:archive:auto">批量自动标记低质量</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:archive:export">导出汇总表</button>' +
      '</div><div class="pg-hint">判定口径：结构完整性 &lt;80 分、必填缺失 ≥2 项或关键字段漂移 ≥2 项 → 低质量；' + D.ARCHIVE_STALE_DAYS + ' 天未更新 → 滞后</div></div>';

    var codes = ['字段缺失', '格式错误', '数据漂移', '更新滞后'];
    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-a-state', optAll(D.ARCH_ST), ST.filter.archive.state) },
      { key: 'code', label: '问题类型', inner: sel('pgf-a-code', optAll(codes), ST.filter.archive.code) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(ST.filter.archive.kw) + '" placeholder="档案ID / 患者ID / 姓名">' }
    ];

    var headers = ['档案ID', '患者ID', '患者', '肿瘤/分期', '#完整性', '#缺失', '#漂移', '最后更新', '#距今(天)', '质控状态', '通知科室', '问题分类', '操作'];
    var rows = sl.rows.map(function (a) {
      var p = D.patientOf(a.patientId) || {};
      var r = D.checkArchive(a);
      var stale = r.days != null && r.days > D.ARCHIVE_STALE_DAYS;
      return {
        cls: (!r.ok || stale) ? 'abn-row' : '',
        cells: [
          { h: '<b>' + E(a.id) + '</b>' },
          { h: E(a.patientId) },
          { h: E(p.name || '—') + '<div style="font-size:12px;color:#94a3b8">' + E((p.sex || '') + ' · ' + (p.age || '') + '岁') + '</div>', raw: true },
          { h: E((getPath(a.data, 'tumor.tumorType') || '—') + ' / ' + (getPath(a.data, 'tumor.stage') || '—')) },
          { h: scoreCell(r.score) },
          { h: String(r.missing.length), cls: r.missing.length ? 'danger' : '' },
          { h: String(r.drift), cls: r.drift ? 'danger' : '' },
          { h: E(a.updatedAt) },
          { h: r.days == null ? '—' : String(r.days), cls: stale ? 'danger' : '' },
          { h: stBadge(a.state, 'archive') },
          { h: E(a.notifyDept || '—') },
          { h: codeList(a.issues) },
          {
            h: '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">查询</button>' +
              '<button class="qc-link" data-qc="pg:op:archive:' + a.id + '">修正意见</button>' +
              '<button class="qc-link" data-qc="pg:low:' + a.id + '">标记低质量</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') + tabs() + kpi + srcBar('archive') + bar +
      filterBar(fields, 'archive') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的档案' }) +
        U.pager(list.length, sl.page, PER, 'pga'), '', '', true) +
      U.note('档案为标准健康数据 JSON（basic / tumor / treatment / followup / contact 五段）。' +
        '「结构完整性」按 11 个标准字段加权评分（必填权重 2、选填 1）；「关键字段准确性」把档案值与患者主数据逐项比对，不一致即记数据漂移。') +
      '</div>';
  }

  function getPath(o, p) {
    var a = String(p).split('.'), c = o, i;
    for (i = 0; i < a.length; i++) { if (c == null) return undefined; c = c[a[i]]; }
    return c;
  }

  /* ==================== 页签③ 分组 ==================== */
  function filteredGroups() {
    var f = ST.filter.group, kw = f.kw.toLowerCase();
    return D.groups().filter(function (g) {
      if (f.kind && g.kind !== f.kind) return false;
      if (f.state && g.state !== f.state) return false;
      if (kw) {
        var hay = (g.id + ' ' + g.name + ' ' + (g.strategy || '')).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }
  function condText(c) {
    var rules = (c && c.rules) || [];
    if (!rules.length) return '未设置条件';
    return rules.map(function (r) {
      var v = Array.isArray(r.value) ? r.value.join('/') : r.value;
      return (D.FIELD_CN[r.field] || r.field) + ' ' + r.op + ' ' + v;
    }).join((c.logic === 'OR') ? ' 或 ' : ' 且 ');
  }

  function renderGroup() {
    var s = D.groupStats(), list = filteredGroups(), sl = U.slice(list, ST.page.group, PER);

    var kpi = U.kpis([
      { l: '分组总数', v: s.total, m: '个' },
      { l: '分组合规率', v: s.passRate, m: '%', tone: s.passRate >= 80 ? 'up' : 'warn', action: 'pg:kpi:group:pass' },
      { l: '平均成员准确率', v: s.avgAccuracy, m: '%', tone: s.avgAccuracy >= 90 ? 'up' : 'warn' },
      { l: '策略匹配度', v: s.avgFit, m: '%', tone: s.avgFit >= 85 ? 'up' : 'warn' },
      { l: '高风险分组', v: s.high, m: '个', tone: s.high ? 'bad' : '', action: 'pg:kpi:group:high' },
      { l: '冲突人次', v: s.conflicts, m: '人次', tone: s.conflicts ? 'warn' : '', action: 'pg:group:conflict' }
    ], 5);

    var bar = '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:group:logic">分组逻辑校验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:group:member">成员归属核验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:group:conflict">分组冲突清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:group:auto">批量自动标记高风险</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:group:export">导出分析报表</button>' +
      '</div><div class="pg-hint">判定口径：高危组条件须含 III 期及以上或风险=高；误纳入 / 漏纳入 / 互斥冲突 均计入质控缺陷</div></div>';

    var fields = [
      { key: 'kind', label: '分组定位', inner: sel('pgf-g-kind', optAll(D.GROUP_KINDS), ST.filter.group.kind) },
      { key: 'state', label: '质控状态', inner: sel('pgf-g-state', optAll(D.GROUP_ST), ST.filter.group.state) },
      { key: 'kw', label: '关键词', inner: '<input type="text" value="' + E(ST.filter.group.kw) + '" placeholder="分组ID / 名称 / 策略">' }
    ];

    var headers = ['分组ID', '分组名称', '定位', '分组条件', '#成员', '#误纳入', '#漏纳入', '成员准确率', '策略匹配', '随访/科研', '质控状态', '问题项', '操作'];
    var rows = sl.rows.map(function (g) {
      var a = D.memberAudit(g), f = D.strategyFit(g), c = D.checkGroup(g);
      return {
        cls: (!c.ok || a.accuracy < 80) ? 'abn-row' : '',
        cells: [
          { h: '<b>' + E(g.id) + '</b>' },
          { h: E(g.name) },
          { h: '<span class="badge badge-' + (g.kind === '高危' ? 'danger' : g.kind === '科研' ? 'accent' : 'info') + '">' + E(g.kind) + '</span>' },
          { h: '<span class="pg-cond">' + E(condText(g.condition)) + '</span>' },
          { h: String(a.members) },
          { h: String(a.wrong.length), cls: a.wrong.length ? 'danger' : '' },
          { h: String(a.missing.length), cls: a.missing.length ? 'danger' : '' },
          { h: pct(a.accuracy) },
          { h: pct(f.fit) },
          { h: E((g.followupPlanId || '—') + ' / ' + (g.researchInviteId || '—')) },
          { h: stBadge(g.state, 'group') },
          { h: codeList(g.issues) },
          {
            h: '<button class="qc-link" data-qc="pg:detail:group:' + g.id + '">查询</button>' +
              '<button class="qc-link" data-qc="pg:op:group:' + g.id + '">质控意见</button>' +
              '<button class="qc-link" data-qc="pg:high:' + g.id + '">标记高风险</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') + tabs() + kpi + srcBar('group') + bar +
      filterBar(fields, 'group') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的分组' }) +
        U.pager(list.length, sl.page, PER, 'pgg'), '', '', true) +
      U.note('分组条件是结构化规则（字段 / 运算符 / 阈值，AND·OR 组合），成员归属由规则反算，不靠人工维护名单：' +
        '在组却不满足条件 → 误纳入；满足条件却不在组 → 漏纳入；同一患者落在互斥分组 → 分组矛盾。') +
      '</div>';
  }

  /* ==================== 详情页 ==================== */
  function backBar(label, extra) {
    return '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:back">← 返回列表</button>' +
      (extra || '') + '</div><div class="pg-hint">' + E(label) + '</div></div>';
  }

  function opinionCard(kind, id) {
    var verdicts = kind === 'group' ? ['通过', '需调整'] : ['通过', '需整改'];
    return U.card('提交质控意见',
      '<div class="pg-form">' +
      formRow('质控意见（必填）', '<textarea id="pgf-op-text" placeholder="例如：依据不足，建议补充一级亲属病理报告与确诊时间"></textarea>', '意见将写入该记录的操作日志，并作为质控结论依据') +
      '<div class="row2">' +
      '<div class="fi"><label>质控结论</label>' + sel('pgf-op-verdict', verdicts) + '</div>' +
      '<div class="fi"><label>责任人</label>' + sel('pgf-op-assignee', D.ACTORS) + '</div>' +
      '</div>' +
      '<div class="row2">' +
      '<div class="fi"><label>整改期限</label><input type="date" id="pgf-op-due" value="' + D.addDays(D.today(), 7) + '"></div>' +
      '<div class="fi"><label>质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div>' +
      '</div>',
      '', '<button class="btn btn-primary btn-sm" data-qc="pg:op:submit:' + kind + ':' + id + '">提交质控意见</button>');
  }

  function logCard(logs) {
    var rows = (logs || []).map(function (l, i) {
      return [{ h: String(i + 1) }, { h: E(l.at) }, { h: E(l.actor) }, { h: E(l.action) }, { h: E(l.note) }];
    });
    return U.card('操作日志（' + (logs || []).length + '）',
      U.table(['#', '时间', '操作人', '动作', '说明'], rows, { compact: true, empty: '暂无操作记录' }));
  }

  function issueCard(issues, title) {
    var rows = (issues || []).map(function (x, i) {
      return [{ h: String(i + 1) }, { h: lvBadge(x.level) }, { h: E(x.code) }, { h: E(x.reason) }, { h: E(x.suggest) }];
    });
    if (!rows.length) return U.card(title || '问题项清单', '<div class="pg-ok">✓ 未发现质控缺陷，该项已符合判定口径。</div>');
    return U.card((title || '问题项清单') + '（' + rows.length + '）',
      U.table(['#', '级别', '问题类型', '判定说明', '整改建议'], rows, { compact: true }));
  }

  function patientBlock(pid) {
    var p = D.patientOf(pid);
    if (!p) return U.note('患者ID「' + E(pid) + '」在主数据中不存在，需先同步患者主数据。', true);
    return U.card('患者主数据',
      U.kv([
        ['患者ID', p.id], ['姓名', p.name], ['性别', p.sex], ['年龄', p.age + ' 岁'],
        ['肿瘤类型', p.tumor], ['临床分期', p.stage], ['TNM', p.tnm], ['风险分级', p.risk],
        ['确诊日期', p.diagDate], ['来源系统', p.source]
      ], 3));
  }

  function renderEnrollDetail(e) {
    var t = D.checkTimeliness(e), b = D.checkBasis(e);
    var relRows = (e.relatives || []).map(function (r, i) {
      return [{ h: String(i + 1) }, { h: E(r.relation) }, { h: E(r.tumor) }, { h: r.confirmed ? '<span class="badge badge-success">已确诊</span>' : '<span class="badge badge-danger">未确诊/待补</span>', raw: true }];
    });
    return '<div class="pg-page">' + head('') + tabs() +
      backBar('纳管质控详情 · ' + e.id) +
      U.kpis([
        { l: '时限状态', v: t.hours == null ? '—' : t.hours + ' h', m: '时限 ' + D.TIMELINESS_HOURS + ' h', tone: t.ok ? 'up' : 'bad' },
        { l: '依据合规', v: b.ok ? '合规' : '不合规', tone: b.ok ? 'up' : 'bad' },
        { l: '质控状态', v: e.state },
        { l: '问题项', v: (e.issues || []).length, m: '项', tone: (e.issues || []).length ? 'warn' : 'up' }
      ], 4) +
      patientBlock(e.patientId) +
      U.card('纳管记录',
        U.kv([
          ['纳管ID', e.id], ['患者ID', e.patientId], ['纳管依据', e.basis],
          ['依据说明', e.basisDetail || '（空）'], ['确诊日期', e.diagDate], ['纳管时间', e.enrollAt],
          ['时限(小时)', t.hours == null ? '—' : t.hours], ['来源系统', e.source || '—'],
          ['审核医生', e.auditor || '未审核'], ['审核时间', e.auditAt || '—'],
          ['质控状态', e.state], ['责任人 / 限期', (e.owner || '—') + ' / ' + (e.dueDate || '—')]
        ], 3)) +
      (e.basis === '家族史'
        ? U.card('一级亲属确诊材料（' + relRows.length + '）', U.table(['#', '亲属关系', '确诊肿瘤', '确诊状态'], relRows, { compact: true, empty: '未提供亲属材料' }))
        : '') +
      U.grid2(
        U.card('纳管依据合规性判定', U.judgeBlock(
          { name: '纳管依据合规性', code: 'PG-E-01', ver: 'v1.0', field: 'basis / basisDetail / relatives', cond: '家族史须 ≥2 名一级亲属确诊；依据说明 ≥6 字' },
          '依据=' + (e.basis || '空') + '；有效亲属=' + (e.relatives || []).filter(function (r) { return r.confirmed; }).length + '；说明长度=' + String(e.basisDetail || '').trim().length,
          b.ok ? '符合' : '不符合', (b.issues[0] || {}).reason || ''
        )),
        U.card('纳管时限及时性判定', U.judgeBlock(
          { name: '纳管时限及时性', code: 'PG-E-02', ver: 'v1.0', field: 'diagDate / enrollAt', cond: '确诊后 ' + D.TIMELINESS_HOURS + ' 小时内完成纳管' },
          '确诊 ' + (e.diagDate || '—') + ' → 纳管 ' + (e.enrollAt || '—') + '，间隔 ' + (t.hours == null ? '不可算' : t.hours + ' 小时'),
          t.ok ? '符合' : '不符合', (t.issues[0] || {}).reason || ''
        ))
      ) +
      issueCard(e.issues) +
      opinionCard('enroll', e.id) +
      logCard(e.logs) +
      '</div>';
  }

  function renderArchiveDetail(a) {
    var r = D.checkArchive(a), p = D.patientOf(a.patientId) || {};
    var schemaRows = D.ARCHIVE_SCHEMA.map(function (f, i) {
      var v = getPath(a.data, f.path);
      var empty = (v === undefined || v === null || String(v).trim() === '');
      return [{
        h: String(i + 1)
      }, {
        h: E(f.label) + '<div style="font-size:12px;color:#94a3b8">' + E(f.path) + '</div>', raw: true
      }, {
        h: f.required ? '<span class="badge badge-danger">必填</span>' : '<span class="badge badge-neutral">选填</span>', raw: true
      }, {
        h: empty ? '<span class="badge badge-danger">缺失</span>' : E(v), raw: !empty
      }, {
        h: empty ? '<span style="color:#b91c1c">需补充</span>' : '<span style="color:#2e7d32">已具备</span>', raw: true
      }];
    });

    var driftRows = [];
    if (p.id) {
      var pairs = [
        ['年龄', getPath(a.data, 'basic.age'), p.age + ' 岁', Number(getPath(a.data, 'basic.age')) === p.age],
        ['性别', getPath(a.data, 'basic.sex'), p.sex, String(getPath(a.data, 'basic.sex')) === p.sex],
        ['肿瘤类型', getPath(a.data, 'tumor.tumorType'), p.tumor, String(getPath(a.data, 'tumor.tumorType')) === p.tumor],
        ['临床分期', getPath(a.data, 'tumor.stage'), p.stage, String(getPath(a.data, 'tumor.stage')) === p.stage]
      ];
      driftRows = pairs.map(function (x, i) {
        return [{ h: String(i + 1) }, { h: E(x[0]) }, { h: E(x[1]) }, { h: E(x[2]) }, {
          h: x[3] ? '<span class="badge badge-success">一致</span>' : '<span class="badge badge-danger">漂移</span>', raw: true
        }];
      });
    }

    var stale = r.days != null && r.days > D.ARCHIVE_STALE_DAYS;
    return '<div class="pg-page">' + head('') + tabs() +
      backBar('档案质控详情 · ' + a.id) +
      U.kpis([
        { l: '结构完整性', v: r.score, m: '分', tone: r.score >= 85 ? 'up' : r.score >= 70 ? 'warn' : 'bad' },
        { l: '缺失字段', v: r.missing.length, m: '项', tone: r.missing.length ? 'bad' : 'up' },
        { l: '漂移项', v: r.drift, m: '项', tone: r.drift ? 'bad' : 'up' },
        { l: '未更新', v: r.days == null ? '—' : r.days, m: '天 / 阈值 ' + D.ARCHIVE_STALE_DAYS, tone: stale ? 'bad' : 'up' }
      ], 4) +
      patientBlock(a.patientId) +
      U.grid13(
        U.card('档案完整性评分', U.scoreCard(r.score, '完整性等级', [
          '标准字段 ' + D.ARCHIVE_SCHEMA.length + ' 项 · 缺失 ' + r.missing.length + ' 项',
          '关键字段漂移 ' + r.drift + ' 项',
          '质控状态：' + a.state
        ])),
        U.card('档案元信息', U.kv([
          ['档案ID', a.id], ['患者ID', a.patientId], ['最后更新时间', a.updatedAt],
          ['距今天数', r.days == null ? '—' : r.days + ' 天'], ['更新状态', stale ? '滞后（>' + D.ARCHIVE_STALE_DAYS + ' 天）' : '正常'],
          ['质控状态', a.state], ['通知科室', a.notifyDept || '—'], ['通知时间', a.notifiedAt || '—']
        ], 2))
      ) +
      U.grid2(
        U.card('关键字段准确性核对（与来源系统比对）', U.table(['#', '字段', '档案值', '来源系统值', '核对结果'], driftRows, { compact: true, empty: '患者主数据缺失，无法核对' })),
        U.card('档案健康数据 JSON', '<pre style="max-height:260px;overflow:auto;background:#f8fafc;border:1px solid var(--border);border-radius:6px;padding:10px;font-size:12px;margin:0">' + E(JSON.stringify(a.data, null, 2)) + '</pre>')
      ) +
      U.card('标准结构完整性明细', U.table(['#', '标准字段', '要求', '档案值', '结论'], schemaRows, { compact: true })) +
      issueCard(a.issues, '档案问题项清单') +
      opinionCard('archive', a.id) +
      logCard(a.logs) +
      '</div>';
  }

  function renderGroupDetail(g) {
    var a = D.memberAudit(g), f = D.strategyFit(g), c = D.checkGroup(g);
    var memberRows = (g.members || []).map(function (pid, i) {
      var p = D.patientOf(pid) || {};
      var ok = p.id && D.evalRules(p, g.condition);
      return [{ h: String(i + 1) }, {
        h: '<b>' + E(pid) + '</b>'
      }, { h: E(p.name || '—') }, { h: E((p.tumor || '—') + ' / ' + (p.stage || '—')) }, { h: E(p.risk || '—') }, {
        h: ok ? '<span class="badge badge-success">满足条件</span>' : '<span class="badge badge-danger">误纳入</span>', raw: true
      }];
    });
    var missRows = (a.missing || []).slice(0, 30).map(function (pid, i) {
      var p = D.patientOf(pid) || {};
      return [{ h: String(i + 1) }, { h: E(pid) }, { h: E(p.name || '—') }, { h: E((p.tumor || '—') + ' / ' + (p.stage || '—')) }, { h: E(p.risk || '—') }];
    });
    var ruleRows = ((g.condition && g.condition.rules) || []).map(function (r, i) {
      return [{ h: String(i + 1) }, { h: E(D.FIELD_CN[r.field] || r.field) }, { h: E(r.op) }, { h: E(Array.isArray(r.value) ? r.value.join(' / ') : r.value) }];
    });

    return '<div class="pg-page">' + head('') + tabs() +
      backBar('分组质控详情 · ' + g.name) +
      U.kpis([
        { l: '成员数', v: a.members, m: '人' },
        { l: '成员准确率', v: a.accuracy, m: '%', tone: a.accuracy >= 90 ? 'up' : 'bad' },
        { l: '策略匹配度', v: f.fit, m: '%', tone: f.fit >= 85 ? 'up' : 'warn' },
        { l: '质控状态', v: g.state, tone: g.state === '高风险' ? 'bad' : g.state === '已通过' ? 'up' : '' }
      ], 4) +
      U.card('分组基本信息', U.kv([
        ['分组ID', g.id], ['分组名称', g.name], ['分组定位', g.kind],
        ['分组条件', condText(g.condition)], ['条件组合', (g.condition && g.condition.logic) || 'AND'],
        ['关联随访计划ID', g.followupPlanId || '未关联'], ['关联科研邀请ID', g.researchInviteId || '未关联'],
        ['干预策略', g.strategy || '未填写'], ['审查时间', g.reviewAt || '—'], ['审查说明', g.reviewNote || '—']
      ], 3)) +
      U.grid2(
        U.card('分组条件（结构化规则）', U.table(['#', '字段', '运算符', '阈值'], ruleRows, { compact: true, empty: '未设置任何条件' })),
        U.card('干预策略匹配度', U.kv([
          ['策略要素要求', f.need], ['策略含要素', f.named ? '是' : '否'],
          ['关联随访计划', g.followupPlanId ? '已关联' : '未关联'],
          ['高危成员数', f.highRisk + ' 人'], ['匹配度得分', f.fit + ' / 100']
        ], 2))
      ) +
      U.card('成员归属核验（' + a.members + ' 人）', U.table(['#', '患者ID', '姓名', '肿瘤/分期', '风险', '归属结论'], memberRows, { compact: true, empty: '分组无成员' })) +
      U.card('漏纳入清单（满足条件但未入组，' + (a.missing || []).length + ' 人）',
        (a.missing || []).length
          ? U.table(['#', '患者ID', '姓名', '肿瘤/分期', '风险'], missRows, { compact: true }) +
          '<div style="margin-top:10px"><button class="btn btn-outline btn-sm" data-qc="pg:group:sync:' + g.id + '">按条件同步成员（自动修正误纳入 / 漏纳入）</button></div>'
          : '<div class="pg-ok">✓ 当前患者池中满足条件的患者已全部纳入本组。</div>') +
      issueCard(g.issues, '分组问题项清单') +
      opinionCard('group', g.id) +
      logCard(g.logs) +
      '</div>';
  }

  function renderPageId(id) {
    if (id === HOME) return renderWorkbench();
    if (id.indexOf(CASE) !== 0) return '';
    var rest = id.slice(CASE.length), k = rest.indexOf('|');
    var kind = k < 0 ? rest : rest.slice(0, k), rid = k < 0 ? '' : rest.slice(k + 1);
    if (kind === 'enroll') {
      var e = D.findEnroll(rid);
      return e ? renderEnrollDetail(e) : U.head('纳管记录不存在', '纳管ID：' + rid, '', false) + U.note('该纳管记录已被删除或ID有误，请返回列表重新选择。', true);
    }
    if (kind === 'archive') {
      var a = D.findArchive(rid);
      return a ? renderArchiveDetail(a) : U.head('档案不存在', '档案ID：' + rid, '', false) + U.note('该档案已被删除或ID有误，请返回列表重新选择。', true);
    }
    if (kind === 'group') {
      var g = D.findGroup(rid);
      return g ? renderGroupDetail(g) : U.head('分组不存在', '分组ID：' + rid, '', false) + U.note('该分组已被删除或ID有误，请返回列表重新选择。', true);
    }
    return U.head('未知详情页', id, '', false);
  }

  function renderWorkbench() {
    if (ST.tab === '患者标准化健康档案') return renderArchive();
    if (ST.tab === '患者分组与干预策略') return renderGroup();
    return renderEnroll();
  }

  /* ==================== 弹窗 ==================== */
  function modal(title, body, footer) { U.modal(title, body, footer || ''); }

  function rectifyModal(e) {
    modal('标记需整改 · ' + e.id,
      '<div class="pg-form">' +
      formRow('缺陷说明', '<textarea id="pgf-rc-reason">' + E((e.issues || []).map(function (x) { return x.code + '：' + x.reason; }).join('；') || '纳管依据不合规或纳管超时') + '</textarea>') +
      '<div class="row2">' +
      '<div class="fi"><label>责任人</label>' + sel('pgf-rc-owner', D.ACTORS, e.owner || '王丽') + '</div>' +
      '<div class="fi"><label>整改期限</label><input type="date" id="pgf-rc-due" value="' + (e.dueDate || D.addDays(D.today(), 7)) + '"></div>' +
      '</div></div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:rect:do:' + e.id + '">确认标记</button>');
  }

  function lowModal(a) {
    var r = D.checkArchive(a);
    modal('标记低质量档案 · ' + a.id,
      '<div class="pg-warn">完整性 ' + r.score + ' 分，缺失 ' + r.missing.length + ' 项，漂移 ' + r.drift + ' 项。标记后系统将通知科室限期改进。</div>' +
      '<div class="pg-form">' +
      formRow('问题说明', '<textarea id="pgf-lq-reason">' + E((a.issues || []).filter(function (x) { return x.level === '严重'; }).map(function (x) { return x.reason; }).join('；') || '存在严重缺失或数据错误') + '</textarea>') +
      formRow('通知科室', sel('pgf-lq-dept', D.DEPTS, a.notifyDept || D.DEPTS[0])) +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:low:do:' + a.id + '">确认标记并通知</button>');
  }

  function highModal(g) {
    var a = D.memberAudit(g);
    modal('标记高风险分组 · ' + g.name,
      '<div class="pg-warn">当前成员准确率 ' + a.accuracy + '%，误纳入 ' + a.wrong.length + ' 人。标记后触发紧急审查流程。</div>' +
      '<div class="pg-form">' + formRow('审查说明', '<textarea id="pgf-hr-reason">' + E((g.issues || []).map(function (x) { return x.code + '：' + x.reason; }).join('；') || '分组逻辑错误或成员混乱') + '</textarea>') + '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:high:do:' + g.id + '">确认标记并触发审查</button>');
  }

  function opModal(kind, id) {
    var rec = kind === 'enroll' ? D.findEnroll(id) : kind === 'archive' ? D.findArchive(id) : D.findGroup(id);
    if (!rec) return U.toast('记录不存在');
    var title = kind === 'enroll' ? '提交纳管质控意见 · ' + id : kind === 'archive' ? '提交档案质控修正意见 · ' + id : '提交分组质控意见 · ' + rec.name;
    var verdicts = kind === 'group' ? ['通过', '需调整'] : ['通过', '需整改'];
    var tips = kind === 'enroll' ? '例如：依据不足，建议补充一级亲属病理报告与确诊时间'
      : kind === 'archive' ? '例如：basic.sex 与身份证不一致，建议按身份证回写；treatment.therapy 缺失'
        : '例如：该患者不符合高危组条件（II 期），应移出；漏纳入 3 人需补';
    modal(title,
      '<div class="pg-form">' +
      formRow('质控意见（必填）', '<textarea id="pgf-op-text" placeholder="' + E(tips) + '"></textarea>') +
      '<div class="row2">' +
      '<div class="fi"><label>质控结论</label>' + sel('pgf-op-verdict', verdicts) + '</div>' +
      '<div class="fi"><label>责任人</label>' + sel('pgf-op-assignee', D.ACTORS) + '</div>' +
      '</div>' +
      '<div class="row2">' +
      '<div class="fi"><label>整改期限</label><input type="date" id="pgf-op-due" value="' + D.addDays(D.today(), 7) + '"></div>' +
      '<div class="fi"><label>质控人</label>' + sel('pgf-op-actor', D.ACTORS, '王丽') + '</div>' +
      '</div></div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:op:do:' + kind + ':' + id + '">提交</button>');
  }

  function lateModal() {
    var list = D.lateList();
    var rows = list.map(function (x, i) {
      var p = D.patientOf(x.enroll.patientId) || {};
      return [{ h: String(i + 1) }, { h: E(x.enroll.id) }, { h: E(x.enroll.patientId) }, { h: E(p.name || '—') },
      { h: E(x.enroll.basis) }, { h: E(x.enroll.diagDate) }, { h: E(x.enroll.enrollAt) },
      { h: String(x.hours), cls: 'danger' }, { h: String(x.over), cls: 'danger' },
      { h: E(x.enroll.owner || '未指派') },
      { h: '<button class="qc-link" data-qc="pg:rect:' + x.enroll.id + '">标记整改</button>', raw: true }];
    });
    modal('纳管超时预警清单（' + list.length + ' 条）',
      (list.length
        ? '<div class="pg-warn">以下病例超过确诊后 ' + D.TIMELINESS_HOURS + ' 小时才完成纳管，按超时小时数降序，需人工介入。</div>' +
        U.table(['#', '纳管ID', '患者ID', '患者', '纳管依据', '确诊日期', '纳管时间', '#时限(h)', '#超时(h)', '责任人', '操作'], rows, { fit: true })
        : '<div class="pg-ok">✓ 当前无超时纳管病例。</div>') +
      '<div style="margin-top:10px"><button class="btn btn-outline btn-sm" data-qc="pg:enroll:lateexport">导出超时清单</button></div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  function staleModal() {
    var list = D.staleArchiveList();
    var rows = list.map(function (a, i) {
      var p = D.patientOf(a.patientId) || {};
      var d = D.dayDiff(a.updatedAt, D.today());
      return [{ h: String(i + 1) }, { h: E(a.id) }, { h: E(a.patientId) }, { h: E(p.name || '—') },
      { h: E(a.updatedAt) }, { h: String(d), cls: 'danger' }, { h: String(d - D.ARCHIVE_STALE_DAYS), cls: 'danger' },
      { h: E(a.state) },
      { h: '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">查询</button>', raw: true }];
    });
    modal('档案更新滞后预警（' + list.length + ' 份）',
      (list.length
        ? '<div class="pg-warn">以下档案超过 ' + D.ARCHIVE_STALE_DAYS + ' 天未更新，需补充最近一次随访、治疗与复查信息。</div>' +
        U.table(['#', '档案ID', '患者ID', '患者', '最后更新', '#距今天数', '#超期天数', '状态', '操作'], rows, { fit: true })
        : '<div class="pg-ok">✓ 当前无更新滞后档案。</div>'),
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  function conflictModal() {
    var list = D.groupConflicts();
    var rows = list.map(function (x, i) {
      var p = D.patientOf(x.patientId) || {};
      return [{ h: String(i + 1) }, { h: '<span class="badge badge-' + (x.type === '分组矛盾' ? 'danger' : 'caution') + '">' + E(x.type) + '</span>', raw: true },
      { h: E(x.patientId) }, { h: E(p.name || '—') },
      { h: E(x.a.name) }, { h: E(x.b.name) }, { h: E(x.reason) },
      { h: '<button class="qc-link" data-qc="pg:detail:group:' + x.a.id + '">查看 ' + E(x.a.id) + '</button>', raw: true }];
    });
    modal('分组冲突预警清单（' + list.length + ' 人次）',
      (list.length
        ? '<div class="pg-warn">同一患者落在互斥分组（高危 ⇄ 常规）判「分组矛盾」；落在两个同类分组判「重复纳组」，需调整分组策略。</div>' +
        U.table(['#', '冲突类型', '患者ID', '患者', '分组A', '分组B', '冲突说明', '操作'], rows, { fit: true })
        : '<div class="pg-ok">✓ 当前无分组冲突。</div>'),
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  function checkResultModal(title, stat, extraHtml) {
    var rows = Object.keys(stat.byCode || {}).map(function (k, i) {
      return [{ h: String(i + 1) }, { h: E(k) }, { h: String(stat.byCode[k]), cls: 'danger' }];
    });
    modal(title,
      U.kv([
        ['检查对象', stat.total + ' 条'], ['存在问题', (stat.serious != null ? stat.serious : stat.low != null ? stat.low : stat.high) + ' 条'],
        ['问题类型', rows.length + ' 类']
      ], 3) +
      (extraHtml || '') +
      U.table(['#', '问题类型', '#发生次数'], rows, { compact: true, empty: '未发现问题' }) +
      '<div class="pg-hint" style="margin-top:8px">结果已写回记录，列表中的问题项与质控状态已同步刷新。</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  /* ==================== 动作 ==================== */
  function doEnrollCheck(kind) {
    if (kind === 'basis') {
      var bad = [], okc = 0;
      D.enrolls().forEach(function (e) { var r = D.checkBasis(e); if (r.ok) okc++; else bad.push({ e: e, r: r }); });
      var rows = bad.map(function (x, i) {
        return [{ h: String(i + 1) }, { h: E(x.e.id) }, { h: E(x.e.patientId) }, { h: E(x.e.basis) },
        { h: E(x.r.issues.map(function (y) { return y.code; }).join('、')) }, { h: E((x.r.issues[0] || {}).reason || '') }];
      });
      modal('纳管依据合规性校验（' + (bad.length ? bad.length + ' 条不合规' : '全部合规') + '）',
        '<div class="' + (bad.length ? 'pg-warn' : 'pg-ok') + '">合规 ' + okc + ' 条 / 不合规 ' + bad.length + ' 条。判定口径：家族史须提供 ≥2 名一级亲属确诊材料；依据说明须 ≥6 字且能核对到来源单据。</div>' +
        U.table(['#', '纳管ID', '患者ID', '依据', '问题类型', '判定说明'], rows, { fit: true, empty: '全部纳管依据均符合定义' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    if (kind === 'time') {
      var stat = D.runEnrollChecks();
      var late = D.lateList();
      modal('纳管时限及时性校验',
        '<div class="' + (late.length ? 'pg-warn' : 'pg-ok') + '">共校验 ' + stat.total + ' 条，超时 ' + late.length + ' 条（超时率 ' +
        (stat.total ? Math.round(100 * late.length / stat.total) : 0) + '%）。时限口径：确诊后 ' + D.TIMELINESS_HOURS + ' 小时内完成纳管。</div>' +
        U.table(['#', '纳管ID', '患者ID', '确诊日期', '纳管时间', '#时限(h)', '#超时(h)'],
          late.slice(0, 20).map(function (x, i) {
            return [{ h: String(i + 1) }, { h: E(x.enroll.id) }, { h: E(x.enroll.patientId) },
            { h: E(x.enroll.diagDate) }, { h: E(x.enroll.enrollAt) }, { h: String(x.hours), cls: 'danger' }, { h: String(x.over), cls: 'danger' }];
          }), { compact: true, empty: '无超时记录' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
  }

  function exportLate() {
    var list = D.lateList();
    D.downloadSections('纳管超时预警清单_' + D.today(), [{
      headers: ['纳管ID', '患者ID', '患者姓名', '纳管依据', '确诊日期', '纳管时间', '时限(小时)', '超时(小时)', '责任人', '整改期限'],
      rows: list.map(function (x) {
        var p = D.patientOf(x.enroll.patientId) || {};
        return [x.enroll.id, x.enroll.patientId, p.name || '', x.enroll.basis, x.enroll.diagDate, x.enroll.enrollAt, x.hours, x.over, x.enroll.owner || '', x.enroll.dueDate || ''];
      })
    }]);
    U.toast('已导出超时预警清单 ' + list.length + ' 条');
  }

  /* ==================== 事件 ==================== */
  document.addEventListener('click', function (ev) {
    var node = ev.target && ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!node) return;
    var a = node.getAttribute('data-qc') || '';
    if (a.indexOf('pg:') !== 0 && !/^(pge|pga|pgg):page:/.test(a)) return;
    ev.preventDefault();

    var arg = function (pre) { return a.indexOf(pre) === 0 ? a.slice(pre.length) : null; };
    var has = function (pre) { return a.indexOf(pre) === 0; };

    /* 页签 */
    if (has('pg:tab:')) {
      var t = arg('pg:tab:');
      ST.tab = t;
      ST.detail = { kind: '', id: '' };
      try { history.replaceState(null, '', '#' + HOME); } catch (e) {}
      refresh(); return;
    }
    if (a === 'pg:back') {
      ST.tab = ST.tab === 'DETAIL' ? (ST.detail.kind === 'archive' ? '患者标准化健康档案' : ST.detail.kind === 'group' ? '患者分组与干预策略' : '高危人群纳管主记录') : ST.tab;
      ST.detail = { kind: '', id: '' };
      try { history.replaceState(null, '', '#' + HOME); } catch (e) {}
      if (window.navigateTo) { window.navigateTo(HOME); return; }
      refresh(); return;
    }
    if (a === 'pg:fp') { fpListModal(); return; }
    if (a === 'pg:reset') {
      if (typeof window.showConfirm === 'function') {
        window.showConfirm('重置演示数据', '将清空本模块的纳管 / 档案 / 分组数据并按初始规则重新播种。确定继续吗？', function () {
          D.reset();
          ST.page = { enroll: 1, archive: 1, group: 1 };
          ST.filter = { enroll: { state: '', basis: '', kw: '' }, archive: { state: '', code: '', kw: '' }, group: { kind: '', state: '', kw: '' } };
          ST.detail = { kind: '', id: '' };
          ST.tab = TABS[0];
          refresh(); U.toast('演示数据已重置');
        });
      } else { D.reset(); refresh(); U.toast('演示数据已重置'); }
      return;
    }

    /* 筛选 */
    if (has('pg:filter:apply:')) {
      var k = arg('pg:filter:apply:');
      ST.filter[k] = readFilter();
      ST.page[k] = 1;
      refresh(); return;
    }
    if (has('pg:filter:reset:')) {
      var k2 = arg('pg:filter:reset:');
      if (k2 === 'enroll') ST.filter.enroll = { state: '', basis: '', kw: '' };
      if (k2 === 'archive') ST.filter.archive = { state: '', code: '', kw: '' };
      if (k2 === 'group') ST.filter.group = { kind: '', state: '', kw: '' };
      ST.page[k2] = 1;
      refresh(); return;
    }

    /* 分页 */
    var mp = /^(pge|pga|pgg):page:(\d+)$/.exec(a);
    if (mp) {
      var key = mp[1] === 'pge' ? 'enroll' : mp[1] === 'pga' ? 'archive' : 'group';
      ST.page[key] = parseInt(mp[2], 10);
      refresh(); return;
    }

    /* KPI 快捷筛选 */
    if (has('pg:kpi:')) {
      var rest = a.slice(7), seg = rest.split(':'), kk = seg[0], vv = seg[1];
      if (kk === 'enroll') {
        ST.tab = '高危人群纳管主记录';
        if (vv === 'pass') ST.filter.enroll.state = '已通过';
        if (vv === 'rectify') ST.filter.enroll.state = '需整改';
        if (vv === 'wait') ST.filter.enroll.state = '待质控';
        if (vv === 'late') { ST.filter.enroll.state = ''; lateModal(); }
      } else if (kk === 'archive') {
        ST.tab = '患者标准化健康档案';
        if (vv === 'pass') ST.filter.archive.state = '已通过';
        if (vv === 'low') ST.filter.archive.state = '低质量';
        if (vv === 'stale') { ST.filter.archive.state = ''; staleModal(); }
      } else if (kk === 'group') {
        ST.tab = '患者分组与干预策略';
        if (vv === 'pass') ST.filter.group.state = '已通过';
        if (vv === 'high') ST.filter.group.state = '高风险';
      }
      ST.page[kk] = 1;
      refresh(); return;
    }

    /* 查询详情 */
    if (has('pg:detail:')) {
      var r2 = a.slice(10), i2 = r2.indexOf(':');
      var kind2 = i2 < 0 ? r2 : r2.slice(0, i2), id2 = i2 < 0 ? '' : r2.slice(i2 + 1);
      ST.tab = 'DETAIL';
      ST.detail = { kind: kind2, id: id2 };
      try { history.replaceState(null, '', '#' + CASE + kind2 + '|' + id2); } catch (e) {}
      window.renderPage(CASE + kind2 + '|' + id2);
      return;
    }

    /* 意见弹窗 / 提交 */
    if (has('pg:op:submit:') || has('pg:op:do:')) {
      var isSubmit = has('pg:op:submit:');
      var rr = isSubmit ? a.slice(13) : a.slice(9);
      var j = rr.indexOf(':');
      var kind3 = j < 0 ? rr : rr.slice(0, j), id3 = j < 0 ? '' : rr.slice(j + 1);
      var res = D.submitOpinion(kind3, id3, {
        text: val('pgf-op-text'), verdict: val('pgf-op-verdict'),
        assignee: val('pgf-op-assignee'), due: val('pgf-op-due'), actor: val('pgf-op-actor') || '王丽'
      });
      if (!res.ok) { U.toast(res.msg); return; }
      U.closeModal();
      U.toast(res.msg);
      refresh(); return;
    }
    if (has('pg:op:')) {
      var r3 = a.slice(6), j3 = r3.indexOf(':');
      opModal(j3 < 0 ? r3 : r3.slice(0, j3), j3 < 0 ? '' : r3.slice(j3 + 1));
      return;
    }

    /* 纳管：加载 / 校验 / 超时 / 导出 / 自动标记 / 标记整改 */
    if (a === 'pg:enroll:load') {
      var rr2 = D.reloadEnrolls('筛查系统');
      U.toast(rr2.added ? '已从筛查系统加载 ' + rr2.added + ' 条新纳管记录' : '没有新的待纳管患者');
      refresh(); return;
    }
    if (a === 'pg:enroll:basis') { doEnrollCheck('basis'); return; }
    if (a === 'pg:enroll:time') { doEnrollCheck('time'); return; }
    if (a === 'pg:enroll:late') { lateModal(); return; }
    if (a === 'pg:enroll:lateexport') { exportLate(); return; }
    if (a === 'pg:enroll:export') {
      var se = D.exportEnrollReport();
      U.toast('纳管质控结果报表已导出（' + se.total + ' 条，通过率 ' + se.passRate + '%）'); return;
    }
    if (a === 'pg:enroll:auto') {
      var ar = D.autoRectify();
      U.toast(ar.count ? '已自动标记 ' + ar.count + ' 条需整改并指派责任人' : '没有可自动标记的记录');
      refresh(); return;
    }
    if (has('pg:rect:do:')) {
      var idr = a.slice(11);
      var mres = D.markRectify(idr, { owner: val('pgf-rc-owner'), due: val('pgf-rc-due'), reason: val('pgf-rc-reason'), actor: '王丽' });
      U.closeModal(); U.toast(mres.msg); refresh(); return;
    }
    if (has('pg:rect:')) { var e2 = D.findEnroll(a.slice(8)); if (e2) rectifyModal(e2); return; }

    /* 档案 */
    if (a === 'pg:archive:struct') {
      var st1 = D.runArchiveChecks();
      checkResultModal('档案结构完整性校验', { total: st1.total, serious: st1.low, byCode: st1.byCode },
        '<div class="pg-warn">平均完整性 ' + st1.avgScore + ' 分；低于 80 分或必填缺失 ≥2 项判为低质量，共 ' + st1.low + ' 份。</div>');
      refresh(); return;
    }
    if (a === 'pg:archive:field') {
      var drift = [], okn = 0;
      D.archives().forEach(function (x) { var r = D.checkArchive(x); if (r.drift) drift.push({ a: x, r: r }); else okn++; });
      modal('关键字段准确性核对（漂移 ' + drift.length + ' 份 / 一致 ' + okn + ' 份）',
        '<div class="' + (drift.length ? 'pg-warn' : 'pg-ok') + '">核对范围：年龄、性别、肿瘤类型、临床分期。与来源系统（患者主数据）不一致即记「数据漂移」。</div>' +
        U.table(['#', '档案ID', '患者ID', '漂移项', '问题项'],
          drift.map(function (x, i) {
            return [{ h: String(i + 1) }, { h: E(x.a.id) }, { h: E(x.a.patientId) }, { h: String(x.r.drift), cls: 'danger' },
            { h: E(x.r.issues.filter(function (y) { return y.code === '数据漂移'; }).map(function (y) { return y.reason; }).join('；')) }];
          }), { fit: true, empty: '所有档案关键字段与来源系统一致' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    if (a === 'pg:archive:stale') { staleModal(); return; }
    if (a === 'pg:archive:export') {
      var sa = D.exportArchiveReport();
      U.toast('档案质控汇总表已导出（' + sa.total + ' 份，平均 ' + sa.avgScore + ' 分）'); return;
    }
    if (a === 'pg:archive:auto') {
      var al = D.autoMarkLowQuality();
      U.toast(al.count ? '已自动标记 ' + al.count + ' 份低质量档案并通知科室' : '没有需要标记的档案');
      refresh(); return;
    }
    if (has('pg:low:do:')) {
      var idl = a.slice(10);
      var lres = D.markLowQuality(idl, { dept: val('pgf-lq-dept'), reason: val('pgf-lq-reason'), actor: '王丽' });
      U.closeModal(); U.toast(lres.msg); refresh(); return;
    }
    if (has('pg:low:')) { var a2 = D.findArchive(a.slice(7)); if (a2) lowModal(a2); return; }

    /* 分组 */
    if (a === 'pg:group:logic') {
      var sg = D.runGroupChecks();
      checkResultModal('分组逻辑合理性校验', { total: sg.total, high: sg.high, byCode: sg.byCode },
        '<div class="pg-warn">合规 ' + sg.pass + ' 个 / 存在严重缺陷 ' + sg.high + ' 个。判定口径：高危组条件须含 III 期及以上或风险=高；条件不得为空或字段非法。</div>');
      refresh(); return;
    }
    if (a === 'pg:group:member') {
      var rows2 = [], sumAcc = 0;
      D.groups().forEach(function (g) {
        var au = D.memberAudit(g);
        sumAcc += au.accuracy;
        if (au.wrong.length || au.missing.length) {
          rows2.push([{ h: E(g.id) }, { h: E(g.name) }, { h: String(au.members) },
          { h: String(au.wrong.length), cls: 'danger' }, { h: String(au.missing.length), cls: 'danger' },
          { h: pct(au.accuracy) },
          { h: E(au.wrong.join('；') || '无') }, { h: E(au.missing.slice(0, 8).join('；') || '无') }]);
        }
      });
      modal('成员归属核验（平均准确率 ' + (D.groups().length ? Math.round(sumAcc / D.groups().length) : 0) + '%）',
        '<div class="pg-warn">误纳入 = 在组但不满足分组条件；漏纳入 = 满足条件但不在组。两类都会导致随访与干预策略错配。</div>' +
        U.table(['分组ID', '分组名称', '#成员', '#误纳入', '#漏纳入', '准确率', '误纳入名单', '漏纳入名单（前8）'], rows2, { fit: true, empty: '所有分组成员归属均准确' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    if (a === 'pg:group:conflict') { conflictModal(); return; }
    if (a === 'pg:group:export') {
      var sgg = D.exportGroupReport();
      U.toast('分组质控分析报表已导出（' + sgg.total + ' 组，平均准确率 ' + sgg.avgAccuracy + '%）'); return;
    }
    if (a === 'pg:group:auto') {
      var hr = D.autoMarkHighRisk();
      U.toast(hr.count ? '已自动标记 ' + hr.count + ' 个高风险分组并触发紧急审查' : '没有需要标记的分组');
      refresh(); return;
    }
    if (has('pg:group:sync:')) {
      var gs = D.syncGroupMembers(a.slice(14));
      U.toast(gs.ok ? gs.msg : gs.msg); refresh(); return;
    }
    if (has('pg:high:do:')) {
      var idh = a.slice(11);
      var hres = D.markHighRisk(idh, { reason: val('pgf-hr-reason'), actor: '王丽' });
      U.closeModal(); U.toast(hres.msg); refresh(); return;
    }
    if (has('pg:high:')) { var g2 = D.findGroup(a.slice(8)); if (g2) highModal(g2); return; }
  });

  /* ==================== 路由接管 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === HOME || id.indexOf(CASE) === 0) {
      var box = document.getElementById('pageContainer');
      if (id.indexOf(CASE) === 0) {
        var rest = id.slice(CASE.length), k = rest.indexOf('|');
        ST.tab = 'DETAIL';
        ST.detail = { kind: k < 0 ? rest : rest.slice(0, k), id: k < 0 ? '' : rest.slice(k + 1) };
      } else if (ST.tab === 'DETAIL') {
        ST.tab = TABS[0];
        ST.detail = { kind: '', id: '' };
      }
      /* 从菜单/侧栏回到工作台时地址栏同步回 #pg-workbench，避免刷新后仍停在旧详情页 */
      if (id === HOME) { try { history.replaceState(null, '', '#' + HOME); } catch (e3) {} }
      var html = renderPageId(id);
      if (box && html != null) box.innerHTML = html;
      if (window.setActiveMenu) window.setActiveMenu(HOME);
      if (window.updateBreadcrumb) {
        window.updateBreadcrumb(HOME, ST.tab === 'DETAIL'
          ? (ST.detail.kind === 'archive' ? '档案质控详情' : ST.detail.kind === 'group' ? '分组质控详情' : '纳管质控详情')
          : '');
      }
      try { if (window.autoSizeSelects) window.autoSizeSelects(); } catch (e) {}
      try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e2) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* hash 直达详情页兜底 */
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
      if (h.indexOf(CASE) === 0) {
        var rest = h.slice(CASE.length), k = rest.indexOf('|');
        var kd = k < 0 ? rest : rest.slice(0, k), rid = k < 0 ? '' : rest.slice(k + 1);
        if (kd && rid) { ST.tab = 'DETAIL'; ST.detail = { kind: kd, id: rid }; window.renderPage(h); }
      }
    } catch (e) { /* 忽略 */ }
  });

  window.PGQ = {
    state: ST,
    pageIds: [HOME],
    renderPageId: renderPageId,
    renderWorkbench: renderWorkbench,
    FP_MAP: FP_MAP,
    refresh: refresh,
    open: function (kind, id) {
      ST.tab = 'DETAIL'; ST.detail = { kind: kind, id: id };
      try { history.replaceState(null, '', '#' + CASE + kind + '|' + id); } catch (e) {}
      window.renderPage(CASE + kind + '|' + id);
    },
    back: function () { ST.tab = TABS[0]; ST.detail = { kind: '', id: '' }; if (window.navigateTo) window.navigateTo(HOME); else refresh(); }
  };
})();
