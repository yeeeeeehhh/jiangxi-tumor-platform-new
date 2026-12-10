/* ============================================================================
 * xc-page-archive.js — 筛查中心 · 页面一：居民筛查档案（查询 / 追溯型）
 *
 * 方案 4.1：让任何角色快速看清单个居民从登记到评估、检查、转诊确诊的完整轨迹，
 * 是其他统计页面的下钻终点；本页只读查看，不承担录入/处理任务。
 * 把 A2（评估历史）、B2（检查结果）、C2（转诊路径）、D3（登记信息）四个
 * 「按居民查历史」合并成居民 360° 视图——同一任务，不拆成四个查询页。
 *
 *   xc-archive            列表：检索 + 风险/闭环状态，点行进详情
 *   xc-archive|<MPI_ID>   详情：基础信息区 + 纵向时间轴 + 上下文跳转
 * 覆盖功能点：A2、A5、B2、B6、C2、C6、D3
 * ========================================================================== */
(function () {
  'use strict';
  var XR = window.XR, XC = window.XC;
  if (!XR || !XC) return;
  var E = XC.E;

  var F = { keyword: '', project: '', region: '', ageGroup: '', gender: '', level: '',
    status: '', examType: '', refStatus: '' };
  if (XC.db.ui && XC.db.ui.archiveF) F = XC.db.ui.archiveF;

  function saveF() {
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.archiveF = F;
    XC.save();
  }

  function changeF(k, v) { F[k] = v; saveF(); XR.rerender(); }
  function clearF() { XR.clearFilter(F); saveF(); XR.rerender(); }
  window.xcArcFilter = changeF;
  window.xcArcFilterClear = clearF;

  /* ---------------- 列表 ---------------- */
  function renderList() {
    var list = XC.filter(F);
    /* A5 高危判定结果列表：本页的判定结果以风险标识列与「仅高危」快捷筛选呈现 */
    var high = XC.filter(F).filter(function (r) { return r.outcome === '高危'; }).length;
    var rows = list.map(function (r) {
      var age = XC.ageOf(r.birth);
      return '<tr class="xc-row" onclick="navigateTo(\'xc-archive|' + E(r.mpi) + '\')">' +
        '<td><b>' + E(r.name) + '</b></td>' +
        '<td class="xc-mono">' + E(r.mpi) + '</td>' +
        '<td>' + E(r.sex) + ' · ' + (age == null ? '—' : age + '岁') + '</td>' +
        '<td>' + E(r.project) + '</td>' +
        '<td>' + E(r.cancer) + '</td>' +
        '<td>' + E(XC.instName(r.org)) + '</td>' +
        '<td class="xc-mono">' + E(r.regAt.slice(0, 10)) + '</td>' +
        '<td>' + XR.riskBadge(r.outcome) + '</td>' +
        '<td>' + (r.ref ? XR.refBadge(r) : (XC.isPositive(r) && XC.examState(r) === 'passed' ? '<span class="badge badge-orange">待转诊</span>' : '<span class="xc-muted">—</span>')) + '</td>' +
        '<td><button class="btn btn-ghost btn-xs" data-xc="arcOpen" data-arg="' + E(r.mpi) + '">查看档案</button></td>' +
        '</tr>';
    }).join('');
    var body =
      '<div class="xc-kpis">' +
        kpi('档案总数', list.length, '本筛选范围内', '', true) +
        kpi('判定高危', high, '点击只看高危', 'arcOnlyHigh', false) +
        kpi('转诊中未闭环', list.filter(function (r) { return XC.isHit(r); }).length, '阳性审核通过且未闭环', 'xc-referral', false) +
        kpi('已闭环', list.filter(function (r) { return XC.refClosed(r); }).length, '确诊并完成登记', '', true) +
      '</div>' +
      XR.filterBar(['keyword', 'project', 'ageGroup', 'gender', 'level', 'status', 'examType', 'refStatus'], F, 'xcArcFilter') +
      XR.panel('居民档案（' + list.length + ' 人）',
        list.length ? '<div class="table-wrap"><table class="data-table xc-table"><thead><tr>' +
          '<th>姓名</th><th>MPI_ID</th><th>性别 · 年龄</th><th>所属项目</th><th>目标癌种</th><th>登记机构</th>' +
          '<th>登记时间</th><th>风险标识</th><th>闭环状态</th><th>操作</th>' +
          '</tr></thead><tbody>' + rows + '</tbody></table></div>'
          : XR.empty('当前筛选条件下没有居民档案')) +
      '<div class="qcc-hint" style="margin-top:8px">本页只读查看。录入、审核在「登记与评估检查工作台」，推进闭环在「阳性转诊闭环处理」——' +
      '从列表进入档案后，各节点会给出带上下文参数的跳转入口。</div>';
    return XR.page({
      id: 'xc-archive',
      title: '居民筛查档案',
      sub: '以 MPI_ID 为主键串起登记 → 评估 → 检查 → 审核 → 转诊 → 闭环的完整轨迹；只读查看，是统计图表的统一下钻终点。',
      step: 'xc-archive',
      body: body
    });
  }
  function kpi(label, val, sub, arg, isStatic) {
    return '<div class="xc-kpi' + (isStatic ? ' is-static' : '') + '"' + (isStatic ? '' : ' data-xc="' + (arg.indexOf('xc-') === 0 ? 'go' : 'arcOnlyHigh') + '" data-arg="' + E(arg) + '"') + '>' +
      '<div class="xc-kpi-label">' + E(label) + '</div>' +
      '<div class="xc-kpi-value">' + val + '</div>' +
      '<div class="xc-kpi-sub">' + E(sub) + '</div></div>';
  }

  /* ---------------- 详情（居民 360°） ---------------- */
  function kvRow(label, html) {
    return '<div class="xc-kvrow"><span>' + E(label) + '</span><div>' + html + '</div></div>';
  }

  function detail(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return XR.page({ id: 'xc-archive', title: '居民筛查档案', step: 'xc-archive',
      body: XR.empty('未找到 MPI_ID = ' + mpi + ' 的登记记录（自动关联失败，第八章假设 1 的处理规则待业务方确认）') });

    var age = XC.ageOf(r.birth);
    var high = r.outcome === '高危';
    var exPassed = XC.examState(r) === 'passed';
    var canRefer = high && exPassed && XC.isPositive(r) && !XC.refClosed(r);

    /* 基础信息区：D1 登记主记录字段 */
    var profile = '<div class="xc-profile">' +
      '<div class="xc-profile-main"><div class="xc-avatar">' + E(r.name.slice(0, 1)) + '</div><div style="min-width:0">' +
        '<div class="xc-profile-name">' + E(r.name) + ' ' + XR.riskBadge(r.outcome) +
          '<span class="badge badge-muted">' + E(r.status) + '</span></div>' +
        '<div class="xc-profile-meta"><span>MPI_ID <b class="xc-mono">' + E(r.mpi) + '</b></span>' +
          '<span>' + E(r.sex) + ' · ' + (age == null ? '—' : age + '岁') + '</span><span>' + E(r.region) + '</span></div>' +
        '<div class="xc-profile-meta"><span>所属项目 ' + E(r.project) + '</span><span>目标癌种 ' + E(r.cancer) + '</span></div>' +
        '<div class="xc-profile-meta"><span>登记机构 ' + E(XC.instName(r.org)) + '</span><span>登记时间 ' + E(r.regAt) + '</span>' +
          '<span>数据来源 ' + E(r.source) + '</span></div>' +
      '</div></div>' +
      '<div class="xc-profile-side">' +
        '<div class="xc-side-title">基础信息区操作</div>' +
        '<div class="xc-side-actions">' +
          '<button class="btn btn-outline btn-sm" data-xc="arcEditStatus" data-arg="' + E(r.mpi) + '">编辑登记状态</button>' +
          '<button class="btn btn-ghost btn-sm" data-xc="arcGoWb" data-arg="' + E(r.mpi) + '">去工作台处理</button>' +
          (canRefer ? '<button class="btn btn-primary btn-sm" data-xc="arcRefer" data-arg="' + E(r.mpi) + '">安排转诊</button>' : '') +
        '</div>' +
        '<div class="qcc-hint" style="margin-top:8px">跳转自动携带 MPI_ID，返回后保留本页查询条件。</div>' +
      '</div></div>';

    /* 顶部标注：模拟数据 / 未对接 —— 原型不能宣称全闭环 */
    var banner = '<div class="xc-warnbar"><span>⚠</span><span>本页演示数据为虚构样本，登记/检查/转诊均未对接后端接口；' +
      '链路「自动关联」由本页按 MPI_ID 模拟，闭环状态枚举为假设值（方案第八章）。</span></div>';

    var tl = timeline(r);

    /* 阳性检查节点在「判定阳性且审核通过」时出现「安排转诊」入口（方案 4.1） */
    var body = banner + profile +
      (canRefer ? '<div class="xc-warnbar danger"><span>!</span><span>该居民检查为 <b>' + E(r.exam.ai) + '</b>，人工审核已通过。' +
        (r.ref ? '当前转诊阶段：<b>' + E(r.ref.status) + '</b>' : '尚未生成转诊记录') + '，请及时推进闭环。</span>' +
        '<button class="btn btn-primary btn-sm" style="margin-left:auto" data-xc="arcRefer" data-arg="' + E(r.mpi) + '">安排转诊 ›</button></div>' : '') +
      '<div class="qcc-grid2" style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:14px">' +
        XR.panel('纵向时间轴（按时间倒序）', tl) +
        '<div>' +
          XR.panel('判定结果（A5 / A13）', judgeSummary(r)) +
          XR.panel('来源关联链（A9 / B10 / C10 / D13）', relationChain(r)) +
        '</div>' +
      '</div>';

    return XR.page({ id: 'xc-archive', title: '居民筛查档案 · ' + r.name, step: 'xc-archive', body: body });
  }

  function judgeSummary(r) {
    var out = r.outcome;
    var cls = out === '高危' ? 'danger' : out === '非高危' ? 'success' : 'muted';
    var html = '<div class="xc-judge xc-judge--' + cls + '">' +
      '<div class="xc-judge-v">' + E(out) + '</div>' +
      '<div class="xc-judge-s">' + (r.eval ? '标准化得分 ' + r.eval.score + ' / 10 · ' + (r.eval.trigger === '是' ? '触发高危判定' : '未触发高危判定') : '尚未出评估结果，不可执行下一步') + '</div>' +
      '</div>';
    html += '<div class="qcc-hint">高危判定由评估记录的「是否触发高危判定」决定（A1），修改评估请走工作台的「修正」（A8，新增修正记录，不覆盖原记录）。</div>';
    return html;
  }

  function relationChain(r) {
    var rows = [
      ['登记（D1）', '<span class="xc-ok">✓</span> ' + E(r.regAt) + ' · ' + E(XC.instName(r.org))],
      ['评估（A1 / A9）', r.eval ? '<span class="xc-ok">✓</span> ' + E(r.eval.id) + '（按 MPI_ID 自动关联）' : '<span class="xc-muted">未关联</span>'],
      ['检查（B1 / B10）', r.exam ? '<span class="xc-ok">✓</span> ' + E(r.exam.id) + '（按 MPI_ID 自动关联）' : '<span class="xc-muted">未关联</span>'],
      ['转诊（C1 / C10）', r.ref ? '<span class="xc-ok">✓</span> ' + E(r.ref.id) : '<span class="xc-muted">未关联</span>']
    ];
    return '<div class="xc-kvlist">' + rows.map(function (x) {
      return '<div class="xc-kvrow"><span>' + E(x[0]) + '</span><div>' + x[1] + '</div></div>';
    }).join('') +
      '</div><div class="qcc-hint">自动关联由系统后台规则维护，不提供人工改绑入口；关联失败的处理规则待业务方确认（第八章假设 1）。</div>';
  }

  /* 纵向时间轴：登记 → 评估 → 检查 → 转诊确诊；节点标题行只显示结论性信息，点击展开完整明细 */
  function timeline(r) {
    var nodes = [];
    nodes.push({ t: r.regAt, cls: 'reg', icon: '登', title: '居民筛查登记',
      summ: E(r.project) + ' · 目标癌种 ' + E(r.cancer) + ' · ' + E(XC.instName(r.org)),
      detail: kvList([
        ['MPI_ID', r.mpi], ['姓名', r.name], ['性别 / 年龄', r.sex + ' · ' + (XC.ageOf(r.birth) == null ? '—' : XC.ageOf(r.birth) + '岁')],
        ['所属项目', r.project], ['目标癌种', r.cancer], ['登记机构', XC.instName(r.org)], ['地区', r.region],
        ['数据来源', r.source], ['登记时间', r.regAt], ['参与状态', r.status], ['登记人', r.createdBy]
      ]) });
    if (r.eval) {
      nodes.push({ t: r.eval.at, cls: 'ev', icon: '评', title: '高危因素评估' + (r.eval.corrected ? '（原记录已修正）' : ''),
        summ: E(r.eval.dim) + ' / ' + E(r.eval.method) + ' · 得分 ' + r.eval.score + ' · ' + (r.eval.trigger === '是' ? '<b class="xc-err">触发高危判定</b>' : '未触发高危判定'),
        detail: kvList([
          ['评估编号', r.eval.id], ['评估维度', r.eval.dim], ['评估方式', r.eval.method], ['原始值', r.eval.raw],
          ['标准化得分', r.eval.score], ['是否触发高危判定', r.eval.trigger], ['评估人', r.eval.by], ['评估时间', r.eval.at]
        ]) + (r.eval.corrected ? '<div class="xc-warnbar info" style="margin:8px 0 0">该评估记录已被修正（A8），原记录保留；最新记录见下方。</div>' : '') });
    } else {
      nodes.push({ t: '', cls: 'ev', icon: '评', title: '高危因素评估', summ: XC.evalStage(r) === 'processing' ? '评估进行中（不可执行下一步）' : '尚未评估', detail: '' });
    }
    if (r.exam) {
      nodes.push({ t: r.exam.at, cls: 'ex', icon: '检', title: '筛查检查结果 · ' + E(r.exam.type),
        summ: 'AI 判读 ' + XR.aiBadge(r.exam.ai) + ' · 人工审核 ' + XR.auditBadge(r),
        detail: kvList([
          ['检查编号', r.exam.id], ['检查类型', r.exam.type], ['检查机构', XC.instName(r.exam.org)], ['检查时间', r.exam.at],
          ['AI 判读结果', r.exam.ai + (r.exam.aiAt ? '（' + r.exam.aiAt + '）' : '')], ['AI 判读说明', r.exam.aiNote || '—'],
          ['人工审核', r.exam.audit], ['审核人', r.exam.auditor || '—'], ['审核时间', r.exam.auditAt || '—'], ['审核意见', r.exam.opinion || '—']
        ]) + (r.exam.audit === '不通过' ? '<div class="xc-warnbar danger" style="margin:8px 0 0">审核不通过：仅标记状态，不触发后续自动动作（是否重检/退回待业务方定义）。</div>' : '') });
    } else {
      nodes.push({ t: '', cls: 'ex', icon: '检', title: '筛查检查结果', summ: r.outcome === '高危' ? '高危已识别，待安排检查' : '尚未检查', detail: '' });
    }
    if (r.ref) {
      var steps = (r.ref.steps || []).map(function (s) {
        return '<div class="xc-substep"><span class="xc-mono">' + E(s.t) + '</span> <b>' + E(s.st) + '</b> <span>' + E(s.note || '') + '</span><i>' + E(s.by) + '</i></div>';
      }).join('');
      nodes.push({ t: r.ref.updatedAt || r.ref.createdAt, cls: r.ref.close === '已闭环' ? 'ok' : 'rf', icon: '转', title: '阳性转诊与确诊追踪',
        summ: XR.refBadge(r) + ' · 转诊 ' + E(XC.instName(r.ref.org)) + (r.ref.diagDate ? ' · 确诊 ' + E(r.ref.diagDate) : ''),
        detail: kvList([
          ['转诊病例号', r.ref.id], ['转诊机构', XC.instName(r.ref.org)], ['当前阶段', r.ref.status],
          ['是否阳性', r.ref.positive], ['是否完成进一步检查', r.ref.further], ['确诊时间', r.ref.diagDate || '—'],
          ['确诊结果', r.ref.result], ['是否肿瘤登记', r.ref.reg], ['闭环状态', r.ref.close]
        ]) + '<div class="xc-sublist">' + steps + '</div>', link: 'xc-referral|' + r.ref.id });
    }
    /* B6 AI 判读汇总：把 AI 结果与人工审核结论并排 */
    return '<div class="xc-tl">' + nodes.map(function (n, i) {
      var openId = 'xctl-' + i;
      return '<div class="xc-tl-item"><span class="xc-tl-dot ' + n.cls + '">' + n.icon + '</span>' +
        '<div class="xc-tl-body"><div class="xc-tl-head"><b>' + E(n.title) + '</b>' +
          (n.t ? '<span class="xc-tl-time">' + E(n.t) + '</span>' : '') +
          (n.link ? ' <a href="javascript:void(0)" class="qcc-op-link" onclick="navigateTo(\'' + n.link + '\')">查看转诊详情 ›</a>' : '') +
          (n.detail ? '<button class="xc-tl-toggle" onclick="var d=document.getElementById(\'' + openId + '\');d.style.display=d.style.display===\'none\'?\'\':\'none\';this.textContent=d.style.display===\'none\'?\'展开明细 ▾\':\'收起 ▴\'">展开明细 ▾</button>' : '') +
        '</div><div class="xc-tl-note">' + n.summ + '</div>' +
        (n.detail ? '<div class="xc-tl-detail" id="' + openId + '" style="display:none">' + n.detail + '</div>' : '') +
        '</div></div>';
    }).join('') + '</div>';
  }
  function kvList(pairs) {
    return '<dl class="xc-kv">' + pairs.map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1] == null ? '—' : p[1]) + '</dd>'; }).join('') + '</dl>';
  }

  /* ---------------- 交互 ---------------- */
  var A = XR.actions;
  A.arcOpen = function (mpi) { XR.go('xc-archive|' + mpi); };
  A.arcOnlyHigh = function () { F.level = '高危'; saveF(); XR.rerender(); };
  /* 基础信息区「编辑登记状态」→ 工作台，带 MPI_ID 与当前状态 */
  A.arcGoWb = function (mpi) {
    var r = XC.byMpi(mpi);
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.wbOpen = { mpi: mpi, focus: r ? r.status : '' };
    XC.save();
    XR.go('xc-workbench');
  };
  A.arcEditStatus = function (mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    var opts = XC.DICT.statuses.map(function (s) {
      return '<option value="' + E(s.v) + '"' + (s.v === r.status ? ' selected' : '') + '>' + E(s.v) + (s.assume ? '（假设值）' : '') + '</option>';
    }).join('');
    var m = QCC.modal({
      title: '编辑登记状态 · ' + r.name + '（' + r.mpi + '）',
      body: '<div class="xc-form-grid"><div><label class="req">参与状态</label><select id="xc-st">' + opts + '</select></div>' +
        '<div><label>变更说明</label><input id="xc-st-note" placeholder="选填"></div></div>' +
        '<div class="qcc-hint" style="margin-top:10px">参与状态原文只给出「已退出」「已完成」两个示例，其余为假设值（第八章假设 5）。' +
        '每次变更都会记录操作人与时间。</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button class="btn btn-primary" id="xc-st-ok">确定变更</button>'
    });
    m.el.querySelector('#xc-st-ok').addEventListener('click', function () {
      var res = XC.updateStatus(mpi, XR.val('xc-st'));
      if (!res.ok) { XC.toast(res.msg, 'error'); return; }
      m.close(); XC.toast('参与状态已更新');
      XR.rerender();
    });
  };
  /* 「安排转诊」→ 转诊闭环处理页，带 MPI_ID + 检查记录 ID；返回后原查询条件保留 */
  A.arcRefer = function (mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    if (r.ref) { XR.go('xc-referral|' + r.ref.id); return; }
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.refOpen = { mpi: mpi, examId: r.exam ? r.exam.id : '' };
    XC.save();
    XC.toast('已带 MPI_ID 与检查记录 ' + (r.exam ? r.exam.id : '—') + ' 跳转转诊处理');
    XR.go('xc-referral');
  };

  XR.register('xc-archive', renderList);
  XR.registerPrefix('xc-archive|', function (id) { return detail(id.slice(id.indexOf('|') + 1)); });
})();
