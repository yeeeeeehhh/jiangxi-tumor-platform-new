/* ============================================================================
 * xc-workbench.js — 筛查中心 · 页面二：登记与评估检查工作台（处理型）
 *
 * 方案 4.2：承载录入员和审核医生的高频日常操作。D1/D2/D12（登记）、A1/A8（评估）、
 * B1/B9（检查审核）是流程中前后相邻、角色高度重叠的操作，合并成一个工作台的
 * 「待登记 / 待评估 / 待审核 / 已处理」四个 Tab，共用一组筛选控件。
 *
 *   xc-workbench                 工作台首页（四个 Tab）
 *   xc-resident|<MPI_ID>         单居民处理页（登记信息 / 评估 / 检查 / 审核）
 * 覆盖功能点：A1、A3、A4、A8、B1、B3、B4、B5、B9、D1、D2、D4-D8、D12
 * ========================================================================== */
(function () {
  'use strict';
  var XR = window.XR, XC = window.XC;
  if (!XR || !XC) return;
  var E = XC.E;

  var S = { tab: 'reg', keyword: '', project: '', region: '', ageGroup: '', gender: '',
    dim: '', method: '', examType: '', examOrg: '', examFrom: '', examTo: '' };
  if (XC.db.ui && XC.db.ui.wbF) S = Object.assign(S, XC.db.ui.wbF);
  if (XC.db.ui && XC.db.ui.wbTab) S.tab = XC.db.ui.wbTab;

  function save() {
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.wbTab = S.tab;
    XC.db.ui.wbF = {};
    Object.keys(S).forEach(function (k) { if (k !== 'tab') XC.db.ui.wbF[k] = S[k]; });
    XC.save();
  }
  function changeF(k, v) { S[k] = v; save(); XR.rerender(); }
  function clearF() { XR.clearFilter(S); save(); XR.rerender(); }
  window.xcWbFilter = changeF;
  window.xcWbFilterClear = clearF;

  /* ---------------- 队列 ---------------- */
  function queue(tab) {
    var list = XC.filter(S).sort(function (a, b) { return String(b.regAt).localeCompare(String(a.regAt)); });
    if (tab === 'reg') {
      /* 待登记：登记主记录字段不全，或参与状态仍为「待登记」 */
      return list.filter(function (r) { return r.status === '待登记' || !r.cancer || !r.org; });
    }
    if (tab === 'eval') {
      /* 待评估：已登记但未出评估结果；按风险三态排序 —— 评估中（灰）在前，未评估次之 */
      return list.filter(function (r) { return !r.eval; }).sort(function (a, b) {
        return (b.evalTask ? 1 : 0) - (a.evalTask ? 1 : 0);
      });
    }
    if (tab === 'audit') {
      /* 待审核：出检查结果但人工审核未完成，或审核不通过需复核 */
      return list.filter(function (r) { return XC.examState(r) === 'pending' || XC.examState(r) === 'rejected'; });
    }
    /* 已处理：已有检查结果且审核已出结论 */
    return list.filter(function (r) { return XC.examState(r) === 'passed' || XC.examState(r) === 'rejected'; })
      .sort(function (a, b) { return String(b.exam.auditAt).localeCompare(String(a.exam.auditAt)); });
  }
  function counts() {
    var live = XC.filter(S);
    return {
      reg: live.filter(function (r) { return r.status === '待登记' || !r.cancer || !r.org; }).length,
      eval: live.filter(function (r) { return !r.eval; }).length,
      audit: live.filter(function (r) { return XC.examState(r) === 'pending' || XC.examState(r) === 'rejected'; }).length,
      done: live.filter(function (r) { return XC.examState(r) === 'passed' || XC.examState(r) === 'rejected'; }).length
    };
  }

  /* 风险 / 高危标识三态（方案 4.2）：评估中灰不可操作 / 非高危绿无强制动作 / 高危红出现「安排检查」 */
  function nextAction(r) {
    var st = XC.evalStage(r);
    if (st !== 'done') return '<span class="xc-muted">' + (st === 'processing' ? '评估中，不可操作' : '待评估') + '</span>';
    if (!r.exam) {
      if (r.outcome === '高危') return '<button class="btn btn-primary btn-xs" data-xc="wbArrange" data-arg="' + E(r.mpi) + '">安排检查</button>' +
        '<button class="btn btn-ghost btn-xs" data-xc="wbExam" data-arg="' + E(r.mpi) + '">录入结果</button>';
      return '<span class="xc-muted">无下一步强制动作</span>';
    }
    if (XC.examState(r) === 'pending') return '<button class="btn btn-primary btn-xs" data-xc="wbOpen" data-arg="' + E(r.mpi) + '">审核</button>';
    if (XC.examState(r) === 'rejected') return '<span class="badge badge-danger">审核不通过</span> <button class="btn btn-ghost btn-xs" data-xc="wbExam" data-arg="' + E(r.mpi) + '">重新检查</button>';
    if (XC.isPositive(r) && !XC.refClosed(r)) return '<button class="btn btn-outline btn-xs" data-xc="wbRefer" data-arg="' + E(r.mpi) + '">推进转诊</button>';
    return '<span class="xc-muted">已完成</span>';
  }

  function table(tab) {
    var list = queue(tab);
    if (!list.length) return XR.empty('当前筛选条件下没有待办');
    var head, rows;
    if (tab === 'reg') {
      head = ['姓名', 'MPI_ID', '性别 · 年龄', '所属项目', '目标癌种', '地区', '参与状态', '登记时间', '操作'];
      rows = list.map(function (r) {
        return '<tr><td><b>' + E(r.name) + '</b></td><td class="xc-mono">' + E(r.mpi) + '</td>' +
          '<td>' + E(r.sex) + ' · ' + (XC.ageOf(r.birth) || '—') + '</td><td>' + E(r.project) + '</td>' +
          '<td>' + E(r.cancer || '—') + '</td><td>' + E(r.region) + '</td>' +
          '<td><span class="badge badge-muted">' + E(r.status) + '</span></td><td class="xc-mono">' + E(r.regAt) + '</td>' +
          '<td><div class="xc-actions-cell"><button class="btn btn-ghost btn-xs" data-xc="wbEditReg" data-arg="' + E(r.mpi) + '">补全登记</button>' +
          '<button class="btn btn-ghost btn-xs" data-xc="wbStatus" data-arg="' + E(r.mpi) + '">改状态</button></div></td></tr>';
      }).join('');
    } else if (tab === 'eval') {
      head = ['姓名', 'MPI_ID', '风险标识', '所属项目', '目标癌种', '已录入的原始值', '登记时间', '操作'];
      rows = list.map(function (r) {
        var st = XC.evalStage(r);
        return '<tr' + (st === 'waiting' ? ' class="xc-muted-row"' : '') + '><td><b>' + E(r.name) + '</b></td><td class="xc-mono">' + E(r.mpi) + '</td>' +
          '<td>' + XR.riskBadge(r.outcome) + '</td><td>' + E(r.project) + '</td><td>' + E(r.cancer) + '</td>' +
          '<td>' + (r.evalTask ? E(r.evalTask.dim + ' · ' + r.evalTask.raw) : '<span class="xc-muted">—</span>') + '</td>' +
          '<td class="xc-mono">' + E(r.regAt.slice(0, 10)) + '</td>' +
          '<td>' + (st === 'done' ? '<button class="btn btn-ghost btn-xs" data-xc="wbFix" data-arg="' + E(r.mpi) + '">修正</button>' :
            '<button class="btn btn-primary btn-xs" data-xc="wbEval" data-arg="' + E(r.mpi) + '">录入评估</button>') + '</td></tr>';
      }).join('');
    } else if (tab === 'audit') {
      head = ['姓名', 'MPI_ID', '检查类型', '检查机构', '检查时间', 'AI 判读', '审核状态', '等待时长', '操作'];
      rows = list.map(function (r) {
        var d = XC.diffDays(r.exam.at, XC.nowStr());
        return '<tr><td><b>' + E(r.name) + '</b></td><td class="xc-mono">' + E(r.mpi) + '</td>' +
          '<td>' + E(r.exam.type) + '</td><td>' + E(XC.instName(r.exam.org)) + '</td><td class="xc-mono">' + E(r.exam.at) + '</td>' +
          '<td>' + XR.aiBadge(r.exam.ai) + '</td><td>' + XR.auditBadge(r) + '</td>' +
          '<td><span class="xc-days' + (d > 3 ? ' warn' : '') + '">' + (d == null ? '—' : d + ' 天') + '</span></td>' +
          '<td><button class="btn btn-primary btn-xs" data-xc="wbOpen" data-arg="' + E(r.mpi) + '">审核</button></td></tr>';
      }).join('');
    } else {
      head = ['姓名', 'MPI_ID', '检查类型', 'AI 判读', '审核结论', '审核人', '审核时间', '闭环状态', '操作'];
      rows = list.map(function (r) {
        return '<tr><td><b>' + E(r.name) + '</b></td><td class="xc-mono">' + E(r.mpi) + '</td>' +
          '<td>' + E(r.exam.type) + '</td><td>' + XR.aiBadge(r.exam.ai) + '</td><td>' + XR.auditBadge(r) + '</td>' +
          '<td>' + E(r.exam.auditor || '—') + '</td><td class="xc-mono">' + E(r.exam.auditAt || '—') + '</td>' +
          '<td>' + (r.ref ? XR.refBadge(r) : '<span class="xc-muted">—</span>') + '</td>' +
          '<td><button class="btn btn-ghost btn-xs" data-xc="wbOpen" data-arg="' + E(r.mpi) + '">查看</button></td></tr>';
      }).join('');
    }
    return '<div class="table-wrap"><table class="data-table xc-table"><thead><tr>' + head.map(function (h) { return '<th>' + E(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderHome() {
    var c = counts();
    var tabs = XR.tabs([
      { key: 'reg', label: '待登记', count: c.reg },
      { key: 'eval', label: '待评估', count: c.eval },
      { key: 'audit', label: '待审核', count: c.audit },
      { key: 'done', label: '已处理', count: c.done }
    ], S.tab, 'wbTab');
    var actions =
      '<button class="btn btn-primary btn-sm" data-xc="wbAdd">＋ 新增登记</button>' +
      '<button class="btn btn-outline btn-sm" data-xc="wbImport">批量导入（D12）</button>' +
      '<button class="btn btn-ghost btn-sm" data-xc="wbExport">导出登记清单</button>';
    var focus = '';
    if (XC.db.ui && XC.db.ui.wbOpen) {
      var o = XC.db.ui.wbOpen;
      var rr = XC.byMpi(o.mpi);
      if (rr) focus = '<div class="xc-warnbar info"><span>↪</span><span>已从居民档案跳转：<b>' + E(rr.name) + '</b>（' + E(rr.mpi) + '），当前参与状态「' + E(o.focus || rr.status) + '」。</span>' +
        '<button class="btn btn-primary btn-sm" style="margin-left:auto" data-xc="wbOpen" data-arg="' + E(rr.mpi) + '">打开处理页 ›</button></div>';
    }
    var body = focus +
      '<div class="xc-warnbar"><span>⚠</span><span>演示环境：登记、评估、检查结果均为本地模拟数据，未对接 HIS/筛查系统；AI 判读结果同样为模拟值，不表示真实判读能力。</span></div>' +
      XR.filterBar(['keyword', 'project', 'region', 'ageGroup', 'gender', 'dim', 'method', 'examType', 'examOrg', 'examFrom', 'examTo'], S, 'xcWbFilter', actions) +
      tabs +
      XR.panel({
        reg: '待登记队列', eval: '待评估队列（A1）', audit: '待审核队列（B9）', done: '已处理（检查审核结论已出）'
      }[S.tab], table(S.tab)) ;
    return XR.page({
      id: 'xc-workbench',
      title: '登记与评估检查工作台',
      sub: '录入员与审核医生的高频操作台：登记 → 高危评估 → 检查结果（AI 判读）→ 人工审核，四个队列共用一组筛选条件。',
      step: 'xc-workbench',
      body: body
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function modal(title, body, okText, onOk, wide) {
    /* 上一次弹窗若还挂着（例如点错按钮），先关掉再开，避免两个遮罩叠在一起 */
    Array.prototype.forEach.call(document.querySelectorAll('.qcc-mask'), function (x) {
      if (x.parentNode) x.parentNode.removeChild(x);
    });
    var m = QCC.modal({
      title: title, wide: wide, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-ok">' + E(okText || '保存') + '</button>'
    });
    m.el.querySelector('#xc-ok').addEventListener('click', function () {
      var keep = onOk(m);
      if (keep !== false) m.close();
    });
    return m;
  }
  function instOpts(cur) {
    return XC.instList().map(function (o) {
      return '<option value="' + E(o.id) + '"' + (o.id === cur ? ' selected' : '') + '>' + E(o.name) + '</option>';
    }).join('');
  }
  function today() { return XC.dayStr(new Date()); }

  function formAdd() {
    var body = '<div class="xc-form-grid">' +
      '<div><label class="req">MPI_ID（唯一键）</label><input id="xc-mpi" placeholder="留空则按规则自动生成"></div>' +
      '<div><label class="req">姓名</label><input id="xc-name"><div class="qcc-hint" id="xc-mpi-dup"></div></div>' +
      '<div><label class="req">性别</label><select id="xc-sex">' + XC.opts(XC.DICT.genders, '男') + '</select></div>' +
      '<div><label class="req">出生日期</label><input id="xc-birth" type="date" max="' + today() + '"></div>' +
      '<div><label class="req">所属项目</label><select id="xc-project">' + XC.opts(XC.DICT.projects) + '</select></div>' +
      '<div><label class="req">目标癌种</label><select id="xc-cancer">' + XC.opts(XC.DICT.cancers) + '</select></div>' +
      '<div><label class="req">登记机构</label><select id="xc-org">' + instOpts(XC.DICT.institutions[0].id) + '</select></div>' +
      '<div><label class="req">地区</label><select id="xc-region">' + XC.opts(XC.DICT.regions) + '</select></div>' +
      '<div><label class="req">数据来源</label><select id="xc-source">' + XC.opts(XC.DICT.dataSources) + '</select></div>' +
      '<div><label>参与状态</label><select id="xc-rstatus">' + XC.opts(XC.DICT.statuses, '已登记') + '</select></div>' +
      '</div><div class="qcc-hint" style="margin-top:10px">MPI_ID 是整条链路的唯一关联键：填写后实时查重，重复则拒绝录入（D1）。</div>';
    var m = modal('新增居民筛查登记（D1）', body, '保存登记', function () {
      var data = XR.form(['mpi', 'name', 'sex', 'birth', 'project', 'cancer', 'org', 'region', 'source', 'rstatus']);
      data.status = data.rstatus;
      var res = XC.addResident(data);
      if (!res.ok) { XC.toast(res.msg, 'error'); return false; }
      XC.toast('登记成功：' + res.resident.mpi);
      save();
      XR.rerender();
      if (XC.db.ui && XC.db.ui.wbOpen) { delete XC.db.ui.wbOpen; }
    }, true);
    var mpi = m.el.querySelector('#xc-mpi'), dup = m.el.querySelector('#xc-mpi-dup');
    mpi.addEventListener('blur', function () {
      var v = mpi.value.trim();
      if (!v) { dup.textContent = ''; return; }
      var hit = XC.byMpi(v);
      dup.innerHTML = hit ? '<span class="xc-err">已存在：' + E(hit.name) + '（' + E(hit.project) + '）</span>' : '<span class="xc-ok">可使用</span>';
    });
  }

  function formEditReg(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    var body = '<div class="xc-form-grid">' +
      '<div><label>MPI_ID</label><input value="' + E(r.mpi) + '" disabled></div>' +
      '<div><label class="req">姓名</label><input id="xc-name" value="' + E(r.name) + '"></div>' +
      '<div><label class="req">性别</label><select id="xc-sex">' + XC.opts(XC.DICT.genders, r.sex) + '</select></div>' +
      '<div><label class="req">出生日期</label><input id="xc-birth" type="date" value="' + E(r.birth) + '"></div>' +
      '<div><label class="req">所属项目</label><select id="xc-project">' + XC.opts(XC.DICT.projects, r.project) + '</select></div>' +
      '<div><label class="req">目标癌种</label><select id="xc-cancer">' + XC.opts(XC.DICT.cancers, r.cancer) + '</select></div>' +
      '<div><label class="req">登记机构</label><select id="xc-org">' + instOpts(r.org) + '</select></div>' +
      '<div><label class="req">地区</label><select id="xc-region">' + XC.opts(XC.DICT.regions, r.region) + '</select></div>' +
      '<div><label class="req">数据来源</label><select id="xc-source">' + XC.opts(XC.DICT.dataSources, r.source) + '</select></div>' +
      '<div><label>参与状态</label><select id="xc-rstatus">' + XC.opts(XC.DICT.statuses, r.status) + '</select></div>' +
      '</div>';
    modal('补全 / 编辑登记信息 · ' + r.mpi, body, '保存', function () {
      var d = XR.form(['name', 'sex', 'birth', 'project', 'cancer', 'org', 'region', 'source', 'rstatus']);
      if (!d.name.trim()) { XC.toast('姓名必填', 'error'); return false; }
      var chg = [];
      ['name', 'sex', 'birth', 'project', 'cancer', 'org', 'region', 'source'].forEach(function (k) {
        if (d[k] !== r[k]) { chg.push(k + '：' + (r[k] || '—') + ' → ' + (d[k] || '—')); r[k] = d[k]; }
      });
      var stChanged = d.rstatus !== r.status;
      if (stChanged) { chg.push('参与状态：' + r.status + ' → ' + d.rstatus); r.status = d.rstatus; }
      if (chg.length) XC.log(r, '登记更新', chg.join('；'));
      XC.save(); XC.toast('已保存' + (chg.length ? '（' + chg.length + ' 项变更已留痕）' : ''));
      XR.rerender();
    }, true);
  }

  function formStatus(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    var body = '<div class="xc-form-grid"><div><label class="req">参与状态</label><select id="xc-rstatus">' +
      XC.opts(XC.DICT.statuses, r.status) + '</select></div></div>' +
      '<div class="qcc-hint" style="margin-top:10px">D2 参与状态：原文仅给出「已退出」「已完成」两个示例，其余为假设值；每次更新记录操作人与时间。</div>';
    modal('更新居民登记状态 · ' + r.name, body, '更新', function () {
      var res = XC.updateStatus(mpi, XR.val('xc-rstatus'));
      if (!res.ok) { XC.toast(res.msg, 'error'); return false; }
      XC.toast('参与状态已更新'); XR.rerender();
    });
  }

  function evalForm(mpi, fix) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    var ev = r.eval || r.evalTask || {};
    var score = ev.score != null ? ev.score : '';
    var body = '<div class="xc-form-grid">' +
      '<div><label class="req">评估维度（A3）</label><select id="xc-dim" onchange="xcWbSuggest()">' + XC.opts(XC.dictOptions('eval'), ev.dim || '') + '</select></div>' +
      '<div><label class="req">评估方式（A4）</label><select id="xc-method" onchange="xcWbSuggest()">' + XC.opts(XC.DICT.evalMethods, ev.method || '') + '</select></div>' +
      '<div class="full"><label class="req">原始值</label><textarea id="xc-raw" oninput="xcWbSuggest()">' + E(ev.raw || '') + '</textarea></div>' +
      '<div><label class="req">标准化得分（0-10）</label><input id="xc-score" type="number" min="0" max="10" value="' + E(score) + '">' +
        '<div class="qcc-hint">≥5 触发高危判定（阈值原文字段未给，为假设值）</div></div>' +
      '<div><label>是否触发高危判定</label><input id="xc-trigger" value="" disabled placeholder="由得分自动判定"></div>' +
      (fix ? '<div class="full"><label class="req">修正原因（A8）</label><input id="xc-reason" placeholder="必填：说明为什么修正，原记录会保留并标记已修正"></div>' : '') +
      '</div>' +
      (fix && r.eval ? '<div style="margin-top:12px">' + QCC.diffRows([
        { label: '维度', before: r.eval.dim, after: '（按表单保存）' },
        { label: '原始值', before: r.eval.raw, after: '（按表单保存）' },
        { label: '标准化得分', before: r.eval.score, after: '（按表单保存）' }
      ]) + '</div>' : '') +
      '<div class="qcc-hint" style="margin-top:10px">字段严格对应原文：维度、方式、原始值、标准化得分、是否触发高危判定、评估人/系统、时间。' +
      (fix ? '修正采用「新增修正记录」模式，不覆盖原记录。' : '') + '</div>';
    window.xcWbSuggest = function () {
      var dim = XR.val('xc-dim'), method = XR.val('xc-method'), raw = XR.val('xc-raw');
      var sc = XC.suggestScore(dim, method, raw);
      var inp = document.getElementById('xc-score');
      if (inp && !inp.dataset.manual) inp.value = raw ? sc : inp.value;
      var t = document.getElementById('xc-trigger');
      if (t && inp && inp.value !== '') t.value = Number(inp.value) >= 5 ? '是' : '否';
    };
    var m = modal(fix ? '修正评估结果（A8）· ' + r.name : '录入高危因素评估（A1）· ' + r.name, body, fix ? '提交修正' : '保存评估', function () {
      var d = XR.form(['dim', 'method', 'raw', 'score', 'reason']);
      var res = fix ? XC.correctEval(mpi, d) : XC.addEval(mpi, d);
      if (!res.ok) { XC.toast(res.msg, 'error'); return false; }
      XC.toast(fix ? '已提交修正记录（原记录标记为已修正）' : '评估已保存：' + res.resident.outcome);
      XR.rerender();
    }, true);
    var sc = m.el.querySelector('#xc-score');
    if (sc) {
      sc.addEventListener('input', function () { sc.dataset.manual = '1'; var t = document.getElementById('xc-trigger'); if (t) t.value = sc.value !== '' ? (Number(sc.value) >= 5 ? '是' : '否') : ''; });
    }
    window.xcWbSuggest();
  }

  function examForm(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return;
    var type = XC.dictOptions('exam');
    var body = '<div class="xc-form-grid">' +
      '<div><label class="req">检查类型（B3）</label><select id="xc-type">' + XC.opts(type, r.exam ? r.exam.type : '') + '</select></div>' +
      '<div><label class="req">检查机构（B4）</label><select id="xc-eorg">' + instOpts(r.exam ? r.exam.org : r.org) + '</select></div>' +
      '<div><label class="req">检查时间（B5）</label><input id="xc-eat" type="date" value="' + (r.exam ? E(r.exam.at.slice(0, 10)) : today()) + '"></div>' +
      '<div><label class="req">AI 判读结果（B6）</label><select id="xc-ai">' + XC.opts(XC.DICT.aiResults, r.exam ? r.exam.ai : '') + '</select></div>' +
      '<div class="full"><label>AI 判读说明</label><textarea id="xc-ainote">' + E(r.exam ? r.exam.aiNote : '') + '</textarea></div>' +
      '</div>' +
      (r.exam ? '<div class="xc-warnbar"><span>⚠</span><span>该居民已有检查记录（' + E(r.exam.id) + '），保存后将按「复检」处理：原记录归档到检查历史，审核状态重新回到「待审核」。</span></div>' : '') +
      '<div class="qcc-hint" style="margin-top:10px">B1 检查结果字段：类型、机构、时间、AI 判读结果与说明；审核（B9）在独立弹窗中完成，通过/不通过二选一且必须填写审核意见。</div>';
    modal('录入筛查检查结果（B1）· ' + r.name, body, '保存并送审', function () {
      var d = XR.form(['type', 'eorg', 'eat', 'ai', 'ainote']);
      var res = XC.addExam(mpi, { type: d.type, org: d.eorg, at: d.eat, ai: d.ai, aiNote: d.ainote });
      if (!res.ok) { XC.toast(res.msg, 'error'); return false; }
      XC.toast('检查结果已保存，进入待审核');
      XR.rerender();
    }, true);
  }

  /* B9：AI 判读与人工审核结论并排对照 */
  function auditForm(mpi, viewOnly) {
    var r = XC.byMpi(mpi);
    if (!r || !r.exam) { XC.toast('该居民暂无检查结果', 'error'); return; }
    var x = r.exam;
    var reviewable = !viewOnly && (x.audit === '待审核' || x.audit === '不通过');
    var body =
      '<div class="xc-split" style="margin-bottom:12px">' +
        '<div class="xc-cmp"><div class="xc-cmp-hd">AI 判读结果</div><div class="xc-cmp-bd">' +
          '<div class="xc-cmp-v">' + XR.aiBadge(x.ai) + '</div>' +
          '<dl class="xc-kv" style="margin-top:10px"><dt>判读时间</dt><dd>' + E(x.aiAt || '—') + '</dd>' +
          '<dt>判读说明</dt><dd>' + E(x.aiNote || '—') + '</dd><dt>数据来源</dt><dd>模拟判读（未对接 AI 服务）</dd></dl>' +
        '</div></div>' +
        '<div class="xc-cmp"><div class="xc-cmp-hd">检查基本信息</div><div class="xc-cmp-bd">' +
          '<dl class="xc-kv"><dt>检查编号</dt><dd>' + E(x.id) + '</dd><dt>检查类型</dt><dd>' + E(x.type) + '</dd>' +
          '<dt>检查机构</dt><dd>' + E(XC.instName(x.org)) + '</dd><dt>检查时间</dt><dd>' + E(x.at) + '</dd></dl>' +
        '</div></div>' +
      '</div>' +
      (viewOnly ? '<div class="xc-warnbar info"><span>✓</span><span>该检查已完成审核：' + E(x.audit) + ' · ' + E(x.auditor || '—') + ' · ' + E(x.auditAt || '—') + '。审核意见：' + E(x.opinion || '—') + '</span></div>' :
        '<div class="xc-form-grid">' +
          '<div><label class="req">人工审核结论（B9）</label><select id="xc-audit"><option value="">请选择</option>' +
            '<option value="通过"' + (x.audit === '不通过' ? '' : '') + '>通过</option><option value="不通过">不通过</option></select></div>' +
          '<div></div>' +
          '<div class="full"><label class="req">审核意见</label><textarea id="xc-opinion" placeholder="通过/不通过均需填写">' + E(x.audit === '不通过' ? x.opinion : '') + '</textarea></div>' +
        '</div>' +
        '<div class="qcc-hint" style="margin-top:10px">审核通过且 AI 判读为阳性/可疑阳性时，系统生成「待转诊」病例并跳转闭环处理；' +
        '审核不通过只标记状态，是否重检由业务方定义（第八章假设 3）。</div>');
    if (!reviewable) {
      QCC.modal({ title: '检查结果审核 · ' + r.name, wide: true, body: body });
      return;
    }
    var m = QCC.modal({
      title: '检查结果审核 · ' + r.name, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-ok">提交审核结论</button>'
    });
    m.el.querySelector('#xc-ok').addEventListener('click', function () {
      var result = XR.val('xc-audit'), op = XR.val('xc-opinion');
      if (!result) { XC.toast('请选择审核结论', 'error'); return; }
      var res = XC.auditExam(mpi, result, op);
      if (!res.ok) { XC.toast(res.msg, 'error'); return; }
      m.close();
      if (res.created) {
        XC.toast('审核通过且阳性：已生成待转诊病例 ' + res.resident.ref.id);
        QCReferralJump(mpi);
      } else {
        XC.toast('审核结论已保存：' + result);
        XR.rerender();
      }
    });
  }
  function QCReferralJump(mpi) {
    var r = XC.byMpi(mpi);
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.refOpen = { mpi: mpi, examId: r && r.exam ? r.exam.id : '' };
    XC.save();
    XR.go('xc-referral');
  }

  /* D12 批量导入：浮层承载，不单独开页；做格式与 MPI_ID 重复的基础校验 */
  function importForm() {
    var sample = 'MPI_ID,姓名,性别,出生日期,所属项目,目标癌种,登记机构编码,地区,数据来源,参与状态\n' +
      ',王小明,男,1968-04-01,肺癌低剂量螺旋CT筛查,肺癌,ORG-NC-02,南昌市西湖区,筛查项目批次导入,已登记\n' +
      'MPI-NC-20261021,刘桂英,女,1961-05-12,城乡居民大肠癌筛查,结直肠癌,ORG-NC-03,南昌市青山湖区,社区/乡镇卫生院代录,已登记';
    var body = '<div class="xc-warnbar info"><span>i</span><span>批量导入的数据来源渠道、文件格式与校验规则原文未定义（第八章假设 6）。' +
      '本浮层只做<b>格式</b>与 <b>MPI_ID 重复</b> 的基础校验，校验不通过的行整行拒绝。</span></div>' +
      '<div class="xc-dropzone" id="xc-drop">点击选择 CSV 文件，或把文件拖到这里<br><span class="qcc-hint">表头：' + E(sample.split('\n')[0]) + '</span>' +
      '<input type="file" id="xc-file" accept=".csv,.txt" style="display:none"></div>' +
      '<div style="margin-top:10px"><button class="btn btn-ghost btn-sm" id="xc-fill">载入示例（2 行，含 1 行重复 MPI_ID）</button>' +
      '<button class="btn btn-ghost btn-sm" id="xc-dl" style="margin-left:8px">下载模板</button></div>' +
      '<div id="xc-prev"></div>';
    var rows = [];
    var m = QCC.modal({
      title: '批量导入登记数据（D12）', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-ok" disabled>确认导入</button>'
    });
    var ok = m.el.querySelector('#xc-ok');
    var prev = m.el.querySelector('#xc-prev');
    function parse(text) {
      var lines = String(text).replace(/^\ufeff/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
      if (!lines.length) return [];
      var head = lines[0].split(',').map(function (s) { return s.trim(); });
      return lines.slice(1).map(function (l) {
        var cells = l.split(',');
        var o = {};
        head.forEach(function (h, i) { o[h] = (cells[i] || '').trim(); });
        return o;
      });
    }
    function check(list) {
      var seen = {};
      rows = list.map(function (o, i) {
        var errs = [];
        if (!o['姓名']) errs.push('姓名缺失');
        if (['男', '女'].indexOf(o['性别']) < 0) errs.push('性别取值非法');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(o['出生日期'] || '')) errs.push('出生日期格式应为 YYYY-MM-DD');
        if (o['MPI_ID'] && XC.byMpi(o['MPI_ID'])) errs.push('MPI_ID 已存在');
        if (o['MPI_ID'] && seen[o['MPI_ID']]) errs.push('文件内 MPI_ID 重复');
        if (o['MPI_ID']) seen[o['MPI_ID']] = 1;
        if (o['登记机构编码'] && !XC.instList().filter(function (x) { return x.id === o['登记机构编码']; }).length) errs.push('登记机构编码不存在');
        return { row: i + 1, raw: o, errs: errs };
      });
      var bad = rows.filter(function (x) { return x.errs.length; }).length;
      prev.innerHTML = '<div class="xc-preview"><table class="data-table"><thead><tr><th>行</th><th>MPI_ID</th><th>姓名</th><th>性别</th><th>出生日期</th><th>所属项目</th><th>校验</th></tr></thead><tbody>' +
        rows.map(function (x) {
          return '<tr><td>' + x.row + '</td><td>' + E(x.raw['MPI_ID'] || '（自动生成）') + '</td><td>' + E(x.raw['姓名']) + '</td><td>' + E(x.raw['性别']) + '</td>' +
            '<td>' + E(x.raw['出生日期']) + '</td><td>' + E(x.raw['所属项目']) + '</td>' +
            '<td>' + (x.errs.length ? '<span class="xc-err">' + E(x.errs.join('；')) + '</span>' : '<span class="xc-ok">通过</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="qcc-hint" style="margin-top:8px">共 ' + rows.length + ' 行，通过 ' + (rows.length - bad) + ' 行，拒绝 ' + bad + ' 行。</div>';
      ok.disabled = !rows.length || bad > 0;
      ok.textContent = bad ? '存在校验失败行，不能导入' : '确认导入 ' + rows.length + ' 行';
    }
    m.el.querySelector('#xc-fill').addEventListener('click', function () { check(parse(sample)); });
    m.el.querySelector('#xc-dl').addEventListener('click', function () {
      XC.downloadCsv('登记数据导入模板.csv', sample.split('\n')[0].split(','), []);
    });
    var file = m.el.querySelector('#xc-file');
    m.el.querySelector('#xc-drop').addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { check(parse(rd.result)); };
      rd.readAsText(f, 'utf-8');
    });
    ok.addEventListener('click', function () {
      var n = 0;
      rows.forEach(function (x) {
        if (x.errs.length) return;
        var o = x.raw;
        var res = XC.addResident({
          mpi: o['MPI_ID'], name: o['姓名'], sex: o['性别'], birth: o['出生日期'],
          project: o['所属项目'] || XC.DICT.projects[0], cancer: o['目标癌种'] || '',
          org: o['登记机构编码'] || XC.DICT.institutions[0].id, region: o['地区'] || XC.DICT.regions[0],
          source: o['数据来源'] || '筛查项目批次导入', status: o['参与状态'] || '已登记'
        });
        if (res.ok) n++;
      });
      m.close();
      XC.toast('批量导入完成：成功 ' + n + ' 行');
      XR.rerender();
    });
  }

  /* ---------------- 单居民处理页 ----------------
     从队列点「操作」进入，或从档案/转诊页带上下文跳转而来。只在渲染函数里读 S，
     避免因保存筛选条件触发额外重绘。 */
  function resident(mpi) {
    var r = XC.byMpi(mpi);
    if (!r) return XR.page({ id: 'xc-workbench', title: '登记与评估检查工作台', step: 'xc-workbench', body: XR.empty('未找到 MPI_ID = ' + mpi) });
    var st = XC.evalStage(r);
    var body =
      '<div class="xc-warnbar info"><span>↪</span><span>处理对象：<b>' + E(r.name) + '</b>（' + E(r.mpi) + '）· ' + E(r.project) + ' · ' + E(r.cancer) +
        '。返回队列后筛选条件保留。</span><button class="btn btn-ghost btn-sm" style="margin-left:auto" data-xc="go" data-arg="xc-workbench">返回队列</button></div>' +
      '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px">' +
        XR.panel('登记信息（D1 / D2）', '<dl class="xc-kv">' +
          [['MPI_ID', r.mpi], ['姓名', r.name], ['性别 / 年龄', r.sex + ' · ' + (XC.ageOf(r.birth) || '—')],
            ['所属项目', r.project], ['目标癌种', r.cancer], ['登记机构', XC.instName(r.org)],
            ['地区', r.region], ['数据来源', r.source], ['登记时间', r.regAt], ['参与状态', r.status]]
            .map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1]) + '</dd>'; }).join('') + '</dl>',
          '<span><button class="btn btn-ghost btn-xs" data-xc="wbEditReg" data-arg="' + E(r.mpi) + '">编辑</button> ' +
          '<button class="btn btn-ghost btn-xs" data-xc="wbStatus" data-arg="' + E(r.mpi) + '">改状态</button></span>') +
        XR.panel('高危因素评估（A1 / A8）',
          r.eval ? '<div class="xc-judge xc-judge--' + (r.outcome === '高危' ? 'danger' : 'success') + '"><div class="xc-judge-v">' + E(r.outcome) + '</div>' +
              '<div class="xc-judge-s">' + E(r.eval.dim) + ' / ' + E(r.eval.method) + ' · 得分 ' + r.eval.score + '</div></div>' +
              '<dl class="xc-kv">' + [['原始值', r.eval.raw], ['触发高危判定', r.eval.trigger], ['评估人', r.eval.by], ['评估时间', r.eval.at]]
              .map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1]) + '</dd>'; }).join('') + '</dl>'
            : '<div class="xc-judge xc-judge--muted"><div class="xc-judge-v">' + (st === 'processing' ? '评估中' : '未评估') + '</div>' +
              '<div class="xc-judge-s">' + (st === 'processing' ? '已录入原始值，等待判定；此时不可执行下一步' : '尚未录入评估') + '</div></div>' +
              (r.evalTask ? '<dl class="xc-kv"><dt>维度</dt><dd>' + E(r.evalTask.dim) + '</dd><dt>原始值</dt><dd>' + E(r.evalTask.raw) + '</dd></dl>' : ''),
          r.eval ? '<button class="btn btn-ghost btn-xs" data-xc="wbFix" data-arg="' + E(r.mpi) + '">修正（A8）</button>' :
            '<button class="btn btn-primary btn-xs" data-xc="wbEval" data-arg="' + E(r.mpi) + '">录入评估</button>') +
        XR.panel('检查结果（B1 / B6）',
          r.exam ? '<dl class="xc-kv">' + [['检查编号', r.exam.id], ['检查类型', r.exam.type], ['检查机构', XC.instName(r.exam.org)],
            ['检查时间', r.exam.at], ['AI 判读', r.exam.ai], ['判读说明', r.exam.aiNote]]
            .map(function (p) { return '<dt>' + E(p[0]) + '</dt><dd>' + E(p[1] || '—') + '</dd>'; }).join('') + '</dl>'
            : '<div class="xc-judge xc-judge--muted"><div class="xc-judge-v">未检查</div><div class="xc-judge-s">' +
              (r.outcome === '高危' ? '高危居民，需安排检查' : r.outcome === '评估中' ? '评估中，不可安排检查' : '非高危，无强制下一步动作') + '</div></div>',
          '<button class="btn ' + (r.outcome === '高危' && !r.exam ? 'btn-primary' : 'btn-ghost') + ' btn-xs" data-xc="wbExam" data-arg="' + E(r.mpi) + '">' +
            (r.exam ? '复检录入' : '录入检查结果') + '</button>') +
        XR.panel('人工审核（B9）',
          r.exam ? '<div class="xc-split"><div class="xc-cmp"><div class="xc-cmp-hd">AI 判读</div><div class="xc-cmp-bd">' + XR.aiBadge(r.exam.ai) +
              '<div class="qcc-hint" style="margin-top:6px">' + E(r.exam.aiNote || '') + '</div></div></div>' +
              '<div class="xc-cmp"><div class="xc-cmp-hd">人工审核结论</div><div class="xc-cmp-bd">' + XR.auditBadge(r) +
              '<div class="qcc-hint" style="margin-top:6px">' + E(r.exam.opinion || '尚未审核') + '</div></div></div></div>'
            : '<div class="xc-muted">出检查结果后才能审核</div>',
          r.exam ? '<button class="btn ' + (r.exam.audit === '待审核' ? 'btn-primary' : 'btn-ghost') + ' btn-xs" data-xc="wbOpen" data-arg="' + E(r.mpi) + '">' +
            (r.exam.audit === '待审核' ? '去审核' : '查看审核') + '</button>' : '') +
      '</div>';
    return XR.page({ id: 'xc-workbench', title: '处理 · ' + r.name, step: 'xc-workbench', body: body });
  }

  /* ---------------- 交互注册 ---------------- */
  var A = XR.actions;
  A.wbTab = function (k) {
    S.tab = k;
    if (XC.db.ui && XC.db.ui.wbOpen) delete XC.db.ui.wbOpen;
    save(); XR.rerender();
  };
  A.wbAdd = function () { formAdd(); };
  A.wbImport = function () { importForm(); };
  A.wbExport = function () { XR.exportFilter = XR.exportFilter || {}; XR.exportFilter.reg = {}; XR.actions.doExport('reg'); };
  A.wbOpen = function (mpi) {
    if (XC.db.ui && XC.db.ui.wbOpen) { delete XC.db.ui.wbOpen; XC.save(); }
    XR.go('xc-resident|' + mpi);
  };
  A.wbEditReg = function (mpi) { formEditReg(mpi); };
  A.wbStatus = function (mpi) { formStatus(mpi); };
  A.wbEval = function (mpi) { evalForm(mpi, false); };
  A.wbFix = function (mpi) {
    var r = XC.byMpi(mpi);
    if (r && r.eval) evalForm(mpi, true); else evalForm(mpi, false);
  };
  A.wbExam = function (mpi) { examForm(mpi); };
  A.wbArrange = function (mpi) {
    /* 高风险红标 →「安排检查」：把该居民送入待检查，并直接打开录入检查结果 */
    var r = XC.byMpi(mpi);
    if (!r) return;
    if (r.outcome !== '高危') { XC.toast('仅高危居民可安排检查', 'error'); return; }
    if (r.status === '待检查') { examForm(mpi); return; }
    if (r.status === '已登记' || r.status === '评估中') { r.status = '待检查'; XC.log(r, '安排检查', '高危居民安排筛查检查'); XC.save(); }
    examForm(mpi);
  };
  A.wbRefer = function (mpi) {
    var r = XC.byMpi(mpi);
    XC.db.ui = XC.db.ui || {};
    XC.db.ui.refOpen = { mpi: mpi, examId: r && r.exam ? r.exam.id : '' };
    XC.save();
    XR.go('xc-referral');
  };
  A.wbAudit = function (mpi) {
    var r = XC.byMpi(mpi);
    auditForm(mpi, !(r && (r.exam.audit === '待审核' || r.exam.audit === '不通过')));
  };

  XR.register('xc-workbench', renderHome);
  XR.registerPrefix('xc-resident|', function (id) { return resident(id.slice(id.indexOf('|') + 1)); });
})();
