/* ============================================================================
 * xc-referral.js — 筛查中心 · 页面三：阳性转诊闭环处理（处理型）
 *
 * 方案 4.3：随访管理人员推进每一个阳性病例直到闭环，是全链路风险最高、
 * 必须专页呈现的任务。C9（更新闭环状态）+ C6（未闭环清单）与纯统计浏览
 * （C7/C13/C14）性质不同，与统计页分开。
 *
 *   xc-referral               未闭环病例清单（默认按确诊时间距今天数降序）
 *   xc-referral|<病例ID>      处理详情页：顶部「来源检查记录」只读卡片 +
 *                             转诊信息登记（C1）+ 更新闭环状态（C9）+ 流转时间线
 * 覆盖功能点：C1、C3、C4、C5、C9、C10
 * ========================================================================== */
(function () {
  'use strict';
  var XR = window.XR, XC = window.XC;
  if (!XR || !XC) return;
  var E = XC.E;

  var F = { keyword: '', refStatus: '', refOrg: '', diagFrom: '', diagTo: '', project: '', region: '' };
  var SHOW_CLOSED = false;
  if (XC.db.ui && XC.db.ui.rfF) F = Object.assign(F, XC.db.ui.rfF);
  function save() { XC.db.ui = XC.db.ui || {}; XC.db.ui.rfF = F; XC.save(); }
  function changeF(k, v) { F[k] = v; save(); XR.rerender(); }
  function clearF() { XR.clearFilter(F); save(); XR.rerender(); }
  window.xcRfFilter = changeF;
  window.xcRfFilterClear = clearF;

  function daysCell(r) {
    var d = XC.openDays(r);
    if (d == null || XC.refClosed(r)) return '<span class="xc-muted">—</span>';
    var cls = d >= 30 ? ' over' : d >= 14 ? ' warn' : '';
    return '<span class="xc-days' + cls + '" title="' + (r.ref.diagDate ? '自确诊时间起' : '自生成转诊起（尚无确诊时间，第八章假设 11：不做超期染色判定）') + '">' + d + ' 天</span>';
  }

  function renderList() {
    var live = XC.filter(F).filter(function (r) { return r.ref; });
    var open = live.filter(function (r) { return !XC.refClosed(r); });
    /* C6 未闭环清单置顶，默认按「确诊时间距今天数」降序（天数越长越靠前） */
    open.sort(function (a, b) {
      var da = XC.openDays(a) || 0, db = XC.openDays(b) || 0;
      return db - da;
    });
    var closed = live.filter(function (r) { return XC.refClosed(r); });
    var focus = '';
    if (XC.db.ui && XC.db.ui.refOpen) {
      var o = XC.db.ui.refOpen;
      var rr = XC.byMpi(o.mpi);
      if (rr) focus = '<div class="xc-warnbar info"><span>↪</span><span>已从 ' + (o.examId ? '检查记录 ' + E(o.examId) + '（' + E(rr.name) + '）' : E(rr.name)) +
        ' 跳转，自动携带 MPI_ID + 检查记录 ID。</span>' +
        (rr.ref ? '<button class="btn btn-primary btn-sm" style="margin-left:auto" data-xc="rfOpen" data-arg="' + E(rr.ref.id) + '">打开处理详情 ›</button>'
          : '<button class="btn btn-primary btn-sm" style="margin-left:auto" data-xc="rfCreate" data-arg="' + E(rr.mpi) + '">生成待转诊 ›</button>') + '</div>';
    }
    var unattached = XC.all().filter(function (r) {
      return XC.isPositive(r) && XC.examState(r) === 'passed' && !r.ref;
    });

    var rows = open.map(function (r) {
      var stages = (r.ref.steps || []).length;
      return '<tr class="xc-row' + (XC.openDays(r) >= 30 ? ' is-over' : '') + '" onclick="navigateTo(\'xc-referral|' + E(r.ref.id) + '\')">' +
        '<td><b>' + E(r.name) + '</b><div class="xc-mono xc-muted" style="font-size:11.5px">' + E(r.mpi) + '</div></td>' +
        '<td>' + (r.exam ? '<span class="qcc-op-link">' + E(r.exam.id) + '</span><div class="xc-muted" style="font-size:11.5px">' + E(r.exam.type) + ' · AI ' + E(r.exam.ai) + '</div>' : '—') + '</td>' +
        '<td>' + E(XC.instName(r.ref.org)) + '</td>' +
        '<td>' + XR.refBadge(r) + '</td>' +
        '<td>' + daysCell(r) + '<div class="xc-muted" style="font-size:11.5px">' + (r.ref.diagDate || '未确诊') + '</div></td>' +
        '<td class="xc-mono">' + stages + ' 步</td>' +
        '<td onclick="event.stopPropagation()"><button class="btn btn-primary btn-xs" data-xc="rfOpen" data-arg="' + E(r.ref.id) + '">处理</button></td></tr>';
    }).join('');

    var closedRows = closed.map(function (r) {
      return '<tr><td><b>' + E(r.name) + '</b></td><td class="xc-mono">' + E(r.ref.id) + '</td><td>' + E(XC.instName(r.ref.org)) + '</td>' +
        '<td>' + E(r.ref.diagDate || '—') + '</td><td>' + E(r.ref.result) + '</td><td>' + XR.refBadge(r) + '</td>' +
        '<td><button class="btn btn-ghost btn-xs" data-xc="rfOpen" data-arg="' + E(r.ref.id) + '">查看</button></td></tr>';
    }).join('');

    var avg = open.length ? Math.round(open.reduce(function (s, r) { return s + (XC.openDays(r) || 0); }, 0) / open.length) : 0;
    var body = focus +
      '<div class="xc-warnbar"><span>⚠</span><span>未闭环病例默认按「确诊时间距今天数」降序排列；原文未给「需干预」阈值，' +
        '当前不做超期染色判定（第八章假设 11），仅以天数展示。</span></div>' +
      '<div class="xc-kpis">' +
        '<div class="xc-kpi is-static"><div class="xc-kpi-label">未闭环病例（C6）</div><div class="xc-kpi-value">' + open.length + '</div><div class="xc-kpi-sub">需要随访人员推进</div></div>' +
        '<div class="xc-kpi is-static"><div class="xc-kpi-label">平均未闭环天数</div><div class="xc-kpi-value">' + avg + '<em>天</em></div><div class="xc-kpi-sub">按确诊时间（缺省用生成时间）</div></div>' +
        '<div class="xc-kpi is-static"><div class="xc-kpi-label">最长未闭环</div><div class="xc-kpi-value">' + (open.length ? XC.openDays(open[0]) : 0) + '<em>天</em></div><div class="xc-kpi-sub">' + (open[0] ? E(open[0].name) : '—') + '</div></div>' +
        '<div class="xc-kpi is-static"><div class="xc-kpi-label">已闭环</div><div class="xc-kpi-value">' + closed.length + '</div><div class="xc-kpi-sub">确诊并完成肿瘤登记</div></div>' +
      '</div>' +
      (unattached.length ? '<div class="xc-warnbar danger"><span>!</span><span>有 ' + unattached.length + ' 例审核通过且阳性的居民尚未生成转诊记录（' +
        unattached.map(function (r) { return E(r.name); }).join('、') + '），请生成待转诊。</span></div>' : '') +
      XR.filterBar(['keyword', 'refStatus', 'refOrg', 'diagFrom', 'diagTo', 'project', 'region'], F, 'xcRfFilter',
        '<button class="btn btn-outline btn-sm" data-xc="rfExport">导出追踪报表（C8）</button>') +
      XR.panel('未闭环病例清单（' + open.length + '）',
        open.length ? '<div class="table-wrap"><table class="data-table xc-table"><thead><tr>' +
          '<th>居民 / MPI_ID</th><th>检查阳性记录</th><th>转诊机构</th><th>当前阶段</th><th>未闭环天数</th><th>流转</th><th>操作</th>' +
          '</tr></thead><tbody>' + rows + '</tbody></table></div>' : XR.empty('当前筛选条件下没有未闭环病例')) +
      '<div style="margin:6px 0 10px"><button class="btn btn-ghost btn-sm" data-xc="rfToggleClosed">' +
        (SHOW_CLOSED ? '收起已闭环病例' : '查看已闭环病例（' + closed.length + '）') + '</button></div>' +
      (SHOW_CLOSED ? XR.panel('已闭环病例（' + closed.length + '）',
        closed.length ? '<div class="table-wrap"><table class="data-table xc-table"><thead><tr><th>居民</th><th>病例号</th><th>转诊机构</th><th>确诊时间</th><th>确诊结果</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
          closedRows + '</tbody></table></div>' : XR.empty('暂无已闭环病例')) : '');
    return XR.page({
      id: 'xc-referral',
      title: '阳性转诊闭环处理',
      sub: '随访管理人员推进每一个阳性病例直到闭环：转诊信息登记（C1）→ 阶段推进 → 确诊追踪 → 更新闭环状态（C9），每次变更强制记录操作人与时间。',
      step: 'xc-referral',
      body: body
    });
  }

  /* 阶段流转：把原文出现的状态词排成一条线，标出当前走到哪 */
  var FLOW = ['待转诊', '已转诊待就诊', '已就诊待确诊', '已确诊随访中', '已闭环'];
  function flowSteps(r) {
    var idx = r.ref.close === '已闭环' ? FLOW.length - 1 : FLOW.indexOf(r.ref.status);
    return '<div class="xc-flow">' + FLOW.map(function (s, i) {
      var cls = i < idx ? ' is-done' : i === idx ? ' is-current' : '';
      return (i ? '<span class="xc-flow-arrow">→</span>' : '') +
        '<div class="xc-flow-step' + cls + '"><span class="xc-flow-dot">' + (i < idx ? '✓' : (i + 1)) + '</span><span>' + E(s) + '</span></div>';
    }).join('') + '</div>';
  }

  function detail(id) {
    var r = XC.all().filter(function (x) { return x.ref && x.ref.id === id; })[0];
    if (!r) return XR.page({ id: 'xc-referral', title: '阳性转诊闭环处理', step: 'xc-referral', body: XR.empty('未找到转诊病例 ' + id) });
    var x = r.exam || {};
    var ref = r.ref;
    var closed = ref.close === '已闭环';

    /* 顶部嵌入「来源检查记录」只读卡片：无需跳转其他页面核对检查结论 */
    var srcCard = XR.panel('来源检查记录（只读 · 自动关联 C10）',
      '<dl class="xc-kv">' +
        [['检查编号', x.id], ['检查类型', x.type], ['检查机构', XC.instName(x.org)], ['检查时间', x.at],
          ['AI 判读结果', x.ai], ['AI 判读说明', x.aiNote], ['人工审核', x.audit], ['审核人', x.auditor || '—'],
          ['审核时间', x.auditAt || '—'], ['审核意见', x.opinion || '—']]
          .map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1] || '—') + '</dd>'; }).join('') + '</dl>',
      '<span><a href="javascript:void(0)" class="qcc-op-link" onclick="navigateTo(\'xc-archive|' + E(r.mpi) + '\')">查看居民完整档案 ›</a></span>');

    var current = '<div class="xc-judge xc-judge--' + (closed ? 'success' : 'danger') + '"><div class="xc-judge-v">' + E(ref.status) + '</div>' +
      '<div class="xc-judge-s">' + (closed ? '已闭环：' + E(ref.diagDate || '') + ' 确诊 ' + E(ref.result) + '，已完成肿瘤登记' :
        '未闭环 · ' + (XC.openDays(r) || 0) + ' 天（自' + (ref.diagDate ? '确诊' : '生成转诊') + '起）') + '</div></div>' +
      flowSteps(r);

    /* C1 转诊信息登记 + C9 更新闭环状态：同一个表单，提交即留痕 */
    var statusOpts = XC.DICT.referralStatuses.map(function (s) {
      return '<option value="' + E(s.v) + '"' + (s.v === ref.status ? ' selected' : '') + '>' + E(s.v) + (s.assume ? '（假设值）' : '') + '</option>';
    }).join('');
    var orgOpts = XC.dictRows('organ').filter(function (o) { return o.on; }).map(function (o) {
      return '<option value="' + E(o.code) + '"' + (o.code === ref.org ? ' selected' : '') + '>' + E(o.name) + '（' + E(o.level) + '）</option>';
    }).join('');
    var form = '<div class="xc-form-grid">' +
      '<div><label class="req">闭环状态 / 当前阶段（C9）</label><select id="xc-rf-status">' + statusOpts + '</select>' +
        '<div class="qcc-hint">下拉选项严格限定为原文已出现的状态词；细分阶段为假设值（第八章假设 10）</div></div>' +
      '<div><label>转诊机构（C15，只能从字典选）</label><select id="xc-rf-org"><option value="">请选择</option>' + orgOpts + '</select></div>' +
      '<div><label>是否完成进一步检查</label><select id="xc-rf-further">' +
        XC.opts(XC.DICT.furtherCheck, ref.further) + '</select></div>' +
      '<div><label>是否肿瘤登记</label><select id="xc-rf-reg">' + XC.opts(XC.DICT.tumorReg, ref.reg) + '</select></div>' +
      '<div><label>确诊时间</label><input id="xc-rf-diag" type="date" value="' + E(ref.diagDate ? ref.diagDate.slice(0, 10) : '') + '"></div>' +
      '<div><label>确诊结果</label><select id="xc-rf-result">' + XC.opts(XC.DICT.diagResults, ref.result) + '</select></div>' +
      '<div class="full"><label>处理说明</label><input id="xc-rf-note" placeholder="选填：本次处理做了什么（电话/到院/结果反馈等）"></div>' +
      '<div class="full"><label class="xc-closelabel"><input type="checkbox" id="xc-rf-close" ' + (closed ? 'checked' : '') + ' style="width:auto;height:auto;margin-right:6px">标记为「已闭环」</label>' +
        '<div class="qcc-hint">闭环前置条件：进一步检查=已去、确诊结果=恶性肿瘤、肿瘤登记=已登记，三者缺一不可。</div></div>' +
      '</div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">' +
        '<button class="btn btn-ghost" data-xc="go" data-arg="xc-referral">返回清单</button>' +
        '<button class="btn btn-primary" data-xc="rfSave" data-arg="' + E(r.mpi) + '">保存并留痕</button></div>';

    var tl = '<div class="xc-tl">' + (ref.steps || []).slice().reverse().map(function (s, i) {
      return '<div class="xc-tl-item"><span class="xc-tl-dot ' + (i === 0 ? 'ok' : 'rf') + '">' + (i === 0 ? '●' : '·') + '</span>' +
        '<div class="xc-tl-body"><div class="xc-tl-head"><b>' + E(s.st) + '</b><span class="xc-tl-time">' + E(s.t) + '</span></div>' +
        '<div class="xc-tl-note">' + E(s.note || '') + '</div><div class="xc-ttl-meta xc-muted" style="font-size:11.5px">操作人：' + E(s.by) + '</div></div></div>';
    }).join('') + '</div>';

    var body =
      '<div style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:14px;margin-bottom:14px">' +
        '<div>' +
          XR.panel('病例 · ' + r.name + '（' + r.mpi + '）', current) +
          XR.panel('转诊信息登记与闭环状态更新（C1 / C9）',
            closed ? '<div class="xc-warnbar info"><span>✓</span><span>该病例已闭环，表单只读；如需变更请联系业务方确认闭环状态枚举（第八章假设 10）。</span></div>' +
              '<dl class="xc-kv">' + [['转诊病例号', ref.id], ['转诊机构', XC.instName(ref.org)], ['是否阳性', ref.positive], ['是否完成进一步检查', ref.further],
                ['确诊时间', ref.diagDate], ['确诊结果', ref.result], ['是否肿瘤登记', ref.reg], ['闭环状态', ref.close]]
                .map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1] || '—') + '</dd>'; }).join('') + '</dl>'
              : form) +
        '</div>' +
        '<div>' +
          srcCard +
          XR.panel('流转时间线（操作人 + 时间）', tl) +
        '</div>' +
      '</div>';
    return XR.page({ id: 'xc-referral', title: '转诊病例 · ' + r.name, step: 'xc-referral', body: body });
  }

  /* 从「审核通过且阳性但无转诊记录」生成待转诊 */
  function createRef(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    if (!XC.isPositive(r) || XC.examState(r) !== 'passed') { XC.toast('仅「审核通过且阳性」可生成转诊', 'error'); return; }
    XC.auditExam(mpi, r.exam.audit, r.exam.opinion || '补生成转诊');
    XC.toast('已生成待转诊病例');
    XR.rerender();
  }

  var A = XR.actions;
  A.rfOpen = function (id) {
    if (XC.db.ui && XC.db.ui.refOpen) { delete XC.db.ui.refOpen; XC.save(); }
    XR.go('xc-referral|' + id);
  };
  A.rfCreate = function (mpi) { createRef(mpi); };
  A.rfToggleClosed = function () { SHOW_CLOSED = !SHOW_CLOSED; XR.rerender(); };
  A.rfExport = function () {
    XR.exportFilter = XR.exportFilter || {};
    XR.exportFilter.ref = F;
    XR.actions.doExport('ref');
  };
  A.rfSave = function (mpi) {
    var data = {
      status: XR.val('xc-rf-status'), org: XR.val('xc-rf-org'), further: XR.val('xc-rf-further'),
      reg: XR.val('xc-rf-reg'), diagDate: XR.val('xc-rf-diag'), result: XR.val('xc-rf-result'),
      note: XR.val('xc-rf-note'), close: XR.chk('xc-rf-close') ? '已闭环' : '未闭环'
    };
    var res = XC.updateReferral(mpi, data);
    if (!res.ok) { XC.toast(res.msg, 'error'); return; }
    XC.toast(res.resident.ref.close === '已闭环' ? '已标记闭环' : '已保存：' + res.resident.ref.status);
    XR.rerender();
  };

  XR.register('xc-referral', renderList);
  XR.registerPrefix('xc-referral|', function (id) { return detail(id.slice(id.indexOf('|') + 1)); });
})();
