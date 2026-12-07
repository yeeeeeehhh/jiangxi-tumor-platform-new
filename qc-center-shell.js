/* ============================================================================
 * qc-center-shell.js — 数据质控中心 · 共享壳（window.QCC）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案_001.docx》第九章
 * 「通用交互组件与规范」：状态标签色、时间线、Diff 对比、筛选器、表单校验、
 * 二次确认。各业务模块（qc-center-events.js / qc-center-knowledge.js /
 * qc-center-versions.js）只注册路由与渲染函数，组件与数据层一律走这里，
 * 避免各模块各写一套导致交互不一致。
 *
 * 约定：
 *   · 样式前缀 qcc-，不覆盖 app.html 既有类
 *   · 数据存 localStorage（jx.qcc.db.v1），原型阶段无后端
 *   · 页面 id 全部以 qcc- 开头；隐藏详情页用 qcc-event|<id> 这种竖线形式，
 *     与 cq-case|<id>、qc-pf-case 的既有约定一致
 *   · 本文件必须先于三个业务模块加载
 * ========================================================================== */
(function () {
  'use strict';
  if (window.QCC && window.QCC.__shell) return;

  var QCC = window.QCC = {};
  QCC.__shell = true;
  QCC.BUILD = 'qcc-shell@20261205';

  /* ---------------- 常量与字典 ---------------- */
  var LS_DB = 'jx.qcc.db.v1';
  var LS_ROLE = 'jx.qcc.role.v1';
  var LS_OWNER = 'jx.qcc.events.owner.v1';   /* 原型阶段「当前责任人」的本地记忆 */

  QCC.ROLES = {
    reporter: { key: 'reporter', label: '发现人 / 录入人', short: '发现人' },
    owner:    { key: 'owner',    label: '责任人（科室 / 医生）', short: '责任人' },
    reviewer: { key: 'reviewer', label: '审核人 / 质控员', short: '审核人' },
    admin:    { key: 'admin',    label: '管理员 / 质控负责人', short: '管理员' }
  };

  /* 状态机（方案 2.3）：待分配 → 处理中 → 已修正 → 已验证 → 关闭；
     超时由定时任务置为「已升级」，验证不通过退回「处理中」。 */
  QCC.STATUS_META = {
    '待分配': { cls: 'badge-neutral', order: 10 },
    '处理中': { cls: 'badge-info',    order: 20 },
    '已升级': { cls: 'badge-danger',  order: 30, icon: '⚠' },
    '已修正': { cls: 'badge-orange',  order: 40 },
    '已验证': { cls: 'badge-success', order: 50 },
    '关闭':   { cls: 'badge-muted',   order: 60 }
  };
  QCC.STATUSES = ['待分配', '处理中', '已升级', '已修正', '已验证', '关闭'];

  QCC.SEVERITY_META = {
    '一般': { cls: 'badge-neutral', sla: 72, order: 1 },
    '重要': { cls: 'badge-orange',  sla: 48, order: 2 },
    '严重': { cls: 'badge-danger',  sla: 24, order: 3 }
  };
  QCC.SEVERITIES = ['一般', '重要', '严重'];

  /* 角色 → 可执行动作。方案 1.3：同一页面按角色显隐按钮，不另做一套页面。 */
  QCC.PERMS = {
    reporter: ['event.create', 'event.viewOwn', 'kb.view'],
    owner:    ['event.viewAssigned', 'event.submitFix', 'kb.view', 'kb.create'],
    reviewer: ['event.viewAll', 'event.assign', 'event.escalate', 'event.verify',
               'event.submitFix', 'kb.view', 'kb.create', 'version.review'],
    admin:    ['*']
  };

  /* 「随访组」必须出现在科室字典里：画像的随访与结局字段按来源派给随访组，
     字典里没有它，列表筛选就选不到这个科室，新建事件也没法选。 */
  QCC.DEPTS = ['肿瘤内科', '放疗科', '外科', '病理科', '影像科', '病案室', '随访组', '登记处'];
  /* 人员目录 = 责任人候选。title 用于选人时辨认岗位；duty 标注在岗状态，
     缺省为在岗，'leave' 表示休假 / 外出——休假的人不能接单，否则事件派过去只能等到超时。 */
  QCC.STAFF = [
    { id: 'S001', name: '王建国', dept: '肿瘤内科', hospital: '江西省肿瘤医院',   title: '主任医师' },
    { id: 'S002', name: '李慧敏', dept: '肿瘤内科', hospital: '江西省肿瘤医院',   title: '主治医师' },
    { id: 'S003', name: '张启明', dept: '放疗科',   hospital: '江西省肿瘤医院',   title: '副主任医师' },
    { id: 'S004', name: '刘芳',   dept: '放疗科',   hospital: '南昌市第一医院',   title: '主治医师', duty: 'leave' },
    { id: 'S005', name: '陈志远', dept: '外科',     hospital: '江西省肿瘤医院',   title: '主任医师' },
    { id: 'S006', name: '周晓东', dept: '外科',     hospital: '南昌市第一医院',   title: '主治医师' },
    { id: 'S007', name: '吴丽华', dept: '病理科',   hospital: '江西省肿瘤医院',   title: '副主任医师' },
    { id: 'S008', name: '郑海涛', dept: '影像科',   hospital: '江西省肿瘤医院',   title: '主治医师' },
    { id: 'S009', name: '孙玉梅', dept: '病案室',   hospital: '江西省肿瘤医院',   title: '编码员' },
    { id: 'S010', name: '黄文斌', dept: '登记处',   hospital: '江西省肿瘤登记中心', title: '质控员' },
    { id: 'S011', name: '徐静',   dept: '肿瘤内科', hospital: '赣州市人民医院',   title: '主治医师' },
    { id: 'S012', name: '何建军', dept: '外科',     hospital: '九江市第一人民医院', title: '副主任医师' },
    { id: 'S013', name: '林小燕', dept: '随访组',   hospital: '江西省肿瘤医院',   title: '随访护士长' },
    { id: 'S014', name: '罗国强', dept: '随访组',   hospital: '江西省肿瘤医院',   title: '随访专员' },
    { id: 'S015', name: '欧阳清', dept: '登记处',   hospital: '江西省肿瘤登记中心', title: '登记员' }
  ];
  /* 审核人（质控员）的信箱：待验证 / 督办 / 转派申请类通知都发给这位。
     与种子时间线里的「质控员 · 黄文斌」是同一个人。 */
  QCC.REVIEWER_ID = 'S010';

  /* ---------------- 在岗状态 ----------------
     目录里写死的 duty 是默认值；界面上改过的（标记休假 / 恢复在岗）只把差异存进存档，
     加载与重置时再套回目录。人会不会休假是会变的，不能只认代码里的那一份。 */
  QCC.STAFF_DEFAULT_DUTY = {};
  (QCC.STAFF || []).forEach(function (s) { if (s.duty) QCC.STAFF_DEFAULT_DUTY[s.id] = s.duty; });
  QCC.applyDuty = function () {
    var saved = (QCC.db && QCC.db.staffDuty) || {};
    (QCC.STAFF || []).forEach(function (s) {
      s.duty = Object.prototype.hasOwnProperty.call(saved, s.id) ? saved[s.id] : (QCC.STAFF_DEFAULT_DUTY[s.id] || '');
    });
  };
  /* 标记在岗 / 休假。'leave' 为休假，其余一律视为在岗。
     until 是休假时可选的预计返岗日期（YYYY-MM-DD）：到期仍未恢复在岗会被提醒确认。
     返回是否真的变了 */
  QCC.setDuty = function (staffId, duty, until) {
    var s = QCC.staffOf(staffId);
    if (!s) return false;
    var next = duty === 'leave' ? 'leave' : '';
    if (s.duty === next) return false;
    s.duty = next;
    QCC.db.staffDuty = QCC.db.staffDuty || {};
    if (next === (QCC.STAFF_DEFAULT_DUTY[staffId] || '')) delete QCC.db.staffDuty[staffId];
    else QCC.db.staffDuty[staffId] = next;
    QCC.db.staffLeave = QCC.db.staffLeave || {};
    if (next === 'leave' && until) {
      QCC.db.staffLeave[staffId] = { until: until, at: QCC.nowStr(), by: QCC.currentUserLabel() };
    } else if (next !== 'leave') {
      delete QCC.db.staffLeave[staffId];
    }
    QCC.save();
    return true;
  };
  /* 休假已到期的人：填了预计返岗日期、日期已过、还没恢复在岗。
     不会自动恢复在岗（是否真的返岗要人确认），只负责提醒——否则人在系统里「永远休假」。 */
  QCC.leaveDue = function () {
    var today = QCC.today(), saved = (QCC.db && QCC.db.staffLeave) || {};
    return (QCC.STAFF || []).filter(function (s) {
      return !QCC.isOnDuty(s) && saved[s.id] && saved[s.id].until && saved[s.id].until < today;
    }).map(function (s) { return { staff: s, until: saved[s.id].until }; });
  };
  /* 延期申请：同一事件最多申请的次数；可申请的延长时长（小时） */
  QCC.EXTEND_MAX = 2;
  QCC.EXTEND_HOURS = [24, 48, 72];
  /* 审核侧时限（小时）：责任人交上来之后，审核人 / 管理员这一侧也有时限。
     只有责任人一侧有时限，验证与审批可以无限期压着——事件停在「已修正」一样是停摆。 */
  QCC.STAGE_SLA = { verify: 24, close: 24, transfer: 4, extend: 4 };
  /* 事件现在停在哪个环节、该谁动、时限到哪。没有审核侧环节的返回 null。
     kind：assign 待指派 / verify 待验证 / close 待关闭 / transfer 转派申请 / extend 延期申请。
     同时挂着的（如转派申请与延期申请）取最早到期的那个。 */
  QCC.stageOf = function (e) {
    if (!e) return null;
    var list = [];
    var lastAt = function (type) {
      var hit = null;
      (e.timeline || []).forEach(function (n) { if (n.type === type) hit = n; });
      return hit ? parseTime(hit.t) : null;
    };
    var add = function (kind, label, actor, at, hours, dueAt) {
      if (!at && !dueAt) return;
      list.push({
        kind: kind, label: label, actor: actor, at: at ? fmt(at) : '',
        dueAt: dueAt || fmt(new Date(at.getTime() + hours * 3600000)), hours: hours
      });
    };
    if (!e.ownerId && (e.status === '待分配' || e.status === '已升级')) {
      add('assign', '指派', '审核人 / 管理员', parseTime(e.createdAt), null, e.dueAt);
    }
    if (e.status === '已修正') add('verify', '验证', '审核人', lastAt('提交修正'), QCC.STAGE_SLA.verify);
    if (e.status === '已验证') add('close', '关闭', '管理员', lastAt('验证通过'), QCC.STAGE_SLA.close);
    if (e.transfer && e.transfer.status === 'pending') {
      add('transfer', '转派申请处理', '审核人', parseTime(e.transfer.at), QCC.STAGE_SLA.transfer);
    }
    if (e.extension && e.extension.status === 'pending') {
      add('extend', '延期审批', '审核人', parseTime(e.extension.at), QCC.STAGE_SLA.extend);
    }
    if (!list.length) return null;
    list.sort(function (a, b) { return a.dueAt < b.dueAt ? -1 : 1; });
    return list[0];
  };
  /* 当前身份能不能处理这个环节（待办与详情提示据此显隐） */
  QCC.canHandleStage = function (st) {
    if (!st) return false;
    if (st.kind === 'verify' || st.kind === 'extend') return QCC.can('event.verify');
    if (st.kind === 'close') return QCC.can('event.close');
    return QCC.can('event.assign');
  };

  /* ---------------- 派单：人员查询 / 负载 / 推荐 ----------------
     派单原则（与 qc-center-sources.js 的「谁产生这条数据谁负责修正」配套）：
       1. 责任科室优先，其次代管科室，最后才允许人工跨科室指派；
       2. 同机构优先——事件发生在哪家医院，就先派该院的人；
       3. 在岗 + 在办最少——只取科室第一个人会把整科室的活都压给同一个人；
       4. 审核人兜底——审核人要负责验证，不优先承接本科室事件，免得系统自己造出「自己提交、自己验证」。 */
  QCC.LOAD_WARN = 8;    /* 在办超过这个数提示负荷偏高 */
  QCC.LOAD_MAX = 12;    /* 在办超过这个数提示超负荷，不宜再派 */
  /* 责任科室整体无人（都没注册或都在休假）时的代管顺序 */
  QCC.DEPT_FALLBACK = {
    '随访组': ['肿瘤内科', '病案室'],
    '影像科': ['外科', '肿瘤内科'],
    '放疗科': ['肿瘤内科'],
    '病理科': ['病案室', '外科'],
    '病案室': ['登记处', '病理科'],
    '外科': ['肿瘤内科'],
    '肿瘤内科': ['外科'],
    '登记处': ['病案室']
  };

  QCC.staffOf = function (id) {
    return (QCC.STAFF || []).filter(function (s) { return s.id === id; })[0] || null;
  };
  QCC.isOnDuty = function (staff) {
    return !!staff && staff.duty !== 'leave';
  };
  /* 在办量 = 处理中 + 已升级。已升级单列：同样是在办，带升级态的人手上的活更紧 */
  QCC.loadOf = function (staffId) {
    var open = 0, esc = 0;
    ((QCC.db && QCC.db.events) || []).forEach(function (e) {
      if (e.ownerId !== staffId) return;
      if (e.status === '已升级') { esc++; open++; }
      else if (e.status === '处理中') open++;
    });
    return { open: open, escalated: esc };
  };
  QCC.loadLevel = function (open) {
    if (open > QCC.LOAD_MAX) return { key: 'max', label: '超负荷' };
    if (open >= QCC.LOAD_WARN) return { key: 'warn', label: '负荷偏高' };
    return { key: 'ok', label: '' };
  };

  /* 推荐责任人。返回 { staff, crossDept, reason, byReviewer }，没有可用人员时返回 null。
     byReviewer 为真表示这次是审核人兜底承接（见下方规则）。
     opts.bump 是「本批已经派给某人的条数」——批量派单时逐条选人，
     不把本次已派的计入负载，整批会全部落在同一个人身上。 */
  QCC.recommendOwner = function (opts) {
    opts = opts || {};
    var bump = opts.bump || {};
    var duty = QCC.STAFF.filter(function (s) { return QCC.isOnDuty(s) && s.id !== opts.excludeId; });
    if (!duty.length) return null;
    var dept = opts.dept || '';
    var pool = duty.filter(function (s) { return s.dept === dept; });
    var cross = false, viaDept = '', reason = '';
    if (!pool.length) {
      var fbs = QCC.DEPT_FALLBACK[dept] || [];
      for (var i = 0; i < fbs.length && !pool.length; i++) {
        pool = duty.filter(function (s) { return s.dept === fbs[i]; });
        if (pool.length) viaDept = fbs[i];
      }
      if (!pool.length) return null;
      cross = true;
    }
    var same = pool.filter(function (s) { return opts.hospital && s.hospital === opts.hospital; });
    var final = same.length ? same : pool;
    /* 只在严格更小时才换人：并列时保持人员目录顺序，同样输入每次推荐结果一致 */
    var best = null, bestScore = 0, bestEsc = 0;
    var pickFrom = function (list) {
      best = null;
      list.forEach(function (s) {
        var l = QCC.loadOf(s.id);
        var score = l.open + (bump[s.id] || 0);
        if (best && (score > bestScore || (score === bestScore && l.escalated >= bestEsc))) return;
        best = s; bestScore = score; bestEsc = l.escalated;
      });
    };
    /* 审核人兜底：审核人负责验证，自己承接的事件到验证环节就成了「提交人 = 验证人」。
       同科室其他人在岗、负荷又没到预警线时，不派给审核人；
       其他人都到了预警线而审核人更空，或本科室只剩审核人在岗，才由审核人承接。 */
    var plain = final.filter(function (s) { return s.id !== QCC.REVIEWER_ID; });
    pickFrom(plain.length ? plain : final);
    var plainScore = bestScore;
    var byReviewer = !plain.length;
    if (plain.length && final.length > plain.length) {
      pickFrom(final.filter(function (s) { return s.id === QCC.REVIEWER_ID; }));
      if (!(plainScore >= QCC.LOAD_WARN && bestScore < plainScore)) pickFrom(plain);
      else byReviewer = true;
    }
    if (cross) {
      reason = '责任科室「' + dept + '」无在岗人员，按代管科室「' + viaDept + '」推荐';
    } else {
      reason = '责任科室「' + dept + '」' + (same.length ? '同机构人员中' : '人员中') + '在办最少';
    }
    if (byReviewer) {
      reason += plain.length ? '；同科室其他人员' + QCC.loadLevel(plainScore).label + '，由审核人承接，验证时需他人复核'
                             : '；本科室仅审核人在岗，由审核人承接，验证时需他人复核';
    } else if (bestScore >= QCC.LOAD_WARN) {
      /* 候选人都到了预警线：仍派给最空的那个，但要把过载说出来，由派单的人决定要不要分流 */
      reason += '；' + (cross ? '代管科室' : '本科室') + '人员均已' + QCC.loadLevel(bestScore).label +
        '（本批派完后在办 ' + bestScore + '），可考虑跨科室分流或申请延期';
    }
    return { staff: best, crossDept: cross, reason: reason, byReviewer: byReviewer };
  };
  /* 过载科室：责任科室的在岗人员全都到了负荷预警线。只提示、不自动跨科室——
     谁产生这条数据谁负责修正，换科室要由派单的人决定。 */
  QCC.overloadedDepts = function (events) {
    var list = events || [], seen = {}, out = [];
    list.forEach(function (e) {
      var dept = e.dept || '';
      if (!dept || seen[dept]) return;
      seen[dept] = true;
      var staff = QCC.STAFF.filter(function (s) { return s.dept === dept && QCC.isOnDuty(s); });
      if (!staff.length) return;
      var min = Math.min.apply(null, staff.map(function (s) { return QCC.loadOf(s.id).open; }));
      if (min < QCC.LOAD_WARN) return;
      out.push({ dept: dept, minLoad: min, count: list.filter(function (x) { return x.dept === dept; }).length });
    });
    return out;
  };

  /* 批量自动派单的预览：每条事件将派给谁、为什么。只算不改，确认后才执行。 */
  QCC.autoAssignPlan = function (events) {
    var bump = {};
    return (events || []).map(function (e) {
      var pick = QCC.recommendOwner({ dept: e.dept, hospital: e.hospital, bump: bump });
      if (pick) bump[pick.staff.id] = (bump[pick.staff.id] || 0) + 1;
      return {
        event: e, staff: pick ? pick.staff : null,
        crossDept: !!(pick && pick.crossDept),
        byReviewer: !!(pick && pick.byReviewer),
        reason: pick ? pick.reason : '责任科室及其代管科室均无在岗人员，需人工指定'
      };
    });
  };
  /* 执行自动派单；匹配不到人的保持待分配，不强行派给无关科室。
     单条失败不拖垮整批（与画像同步建单同一口径）。
     整批放在 batchNotify 里：派给同一个人的多条通知合并成一条摘要。 */
  QCC.runAutoAssign = function (events, note) {
    var plan = QCC.autoAssignPlan(events);
    return QCC.batchNotify(function () {
      var done = 0, skipped = [];
      var failed = [];
      plan.forEach(function (p) {
        if (!p.staff) { skipped.push(p.event); return; }
        /* 推荐依据写进时间线：事后能查到「为什么是他」 */
        var r = QCC.transition(p.event.id, 'assign', { ownerId: p.staff.id, note: note || '', reason: p.reason });
        if (r.ok) done++; else failed.push({ event: p.event, msg: r.msg });
      });
      return { plan: plan, done: done, skipped: skipped, failed: failed };
    });
  };
  /* 批量指派给同一个人（人工统一指定），通知同样合并成摘要 */
  QCC.assignMany = function (ids, ownerId, opts) {
    opts = opts || {};
    return QCC.batchNotify(function () {
      var done = 0, failed = [];
      (ids || []).forEach(function (id) {
        var r = QCC.transition(id, 'assign', { ownerId: ownerId, note: opts.note || '' });
        if (r.ok) done++; else failed.push({ id: id, msg: r.msg });
      });
      return { done: done, failed: failed };
    });
  };

  /* ---------------- 休假交接 ----------------
     人休假了，名下的在办事件不能跟着一起「休」：原先只能等它超时升级，再由审核人一条条转派。
     交接走标准转派，整批放进 batchNotify：接收人的通知合并成一条摘要。 */
  QCC.openEventsOf = function (staffId) {
    return (QCC.db.events || []).filter(function (e) {
      return e.ownerId === staffId && (e.status === '处理中' || e.status === '已升级');
    });
  };
  /* 交接预案：逐条给出建议接收人——本人以外、责任科室优先、同机构优先、在办最少，
     本批已交接的计入负载。本科室没人接的按代管科室跨科室；都接不了的留在原处，由派单的人另行指定。 */
  QCC.handoverPlan = function (staffId) {
    var bump = {};
    return QCC.openEventsOf(staffId).map(function (e) {
      var pick = QCC.recommendOwner({ dept: e.dept, hospital: e.hospital, excludeId: staffId, bump: bump });
      if (pick) bump[pick.staff.id] = (bump[pick.staff.id] || 0) + 1;
      return {
        event: e, staff: pick ? pick.staff : null, crossDept: !!(pick && pick.crossDept),
        reason: pick ? pick.reason : '本科室及其代管科室均无在岗人员，需人工指定'
      };
    });
  };
  /* 执行交接。moves：[{ eventId, toId }]，没有 toId 的（或转派失败的）留在原责任人名下。
     markLeave 为真时交接完把这个标为休假，until 为可选的预计返岗日期。时间线类型记为「休假交接」。 */
  QCC.runHandover = function (staffId, moves, markLeave, until) {
    return QCC.batchNotify(function () {
      var s = QCC.staffOf(staffId);
      var done = 0, failed = [], kept = 0;
      (moves || []).forEach(function (m) {
        if (!m || !m.toId) { kept++; return; }
        var r = QCC.transition(m.eventId, 'reassign', {
          ownerId: m.toId, reason: s.name + ' 休假，工作交接', type: '休假交接'
        });
        if (r.ok) done++; else { failed.push({ id: m.eventId, msg: r.msg }); kept++; }
      });
      if (markLeave) QCC.setDuty(staffId, 'leave', until || '');
      return { done: done, failed: failed, kept: kept };
    });
  };

  /* 负载再平衡建议：同一「科室 + 机构」内有多人在岗时，把在办最多的人手上的事件
     分给最闲的人，分到任意两人相差不超过 1 条为止。
     只动「处理中且无待处理转派申请」的事件——已升级的事件责任人已有上下文，挪走反而更慢；
     也不跨机构挪，跨院转派在业务上不成立。只算不改。 */
  QCC.rebalancePlan = function () {
    var moves = [];
    var groups = {};
    (QCC.db.events || []).forEach(function (e) {
      if (e.status !== '处理中' || !e.ownerId) return;
      if (e.transfer && e.transfer.status === 'pending') return;
      var s = QCC.staffOf(e.ownerId);
      if (!s) return;
      var k = s.dept + '|' + s.hospital;
      (groups[k] = groups[k] || []).push(e);
    });
    Object.keys(groups).forEach(function (k) {
      var dept = k.split('|')[0], hosp = k.split('|')[1];
      var staff = QCC.STAFF.filter(function (s) { return QCC.isOnDuty(s) && s.dept === dept && s.hospital === hosp; });
      if (staff.length < 2) return;
      var pools = {};
      staff.forEach(function (s) { pools[s.id] = []; });
      groups[k].forEach(function (e) { if (pools[e.ownerId]) pools[e.ownerId].push(e); });
      /* 最不紧的先转：剩余时间最多的事件换人代价最小 */
      Object.keys(pools).forEach(function (id) {
        pools[id].sort(function (a, b) { return String(a.dueAt || '') < String(b.dueAt || '') ? 1 : -1; });
      });
      for (var guard = 0; guard < 200; guard++) {
        var giver = null, receiver = null;
        staff.forEach(function (s) {
          if (!giver || pools[s.id].length > pools[giver.id].length) giver = s;
          if (!receiver || pools[s.id].length < pools[receiver.id].length) receiver = s;
        });
        if (pools[giver.id].length - pools[receiver.id].length <= 1) break;
        var ev = pools[giver.id].shift();
        pools[receiver.id].push(ev);
        moves.push({ event: ev, from: giver, to: receiver, dept: dept, hospital: hosp });
      }
    });
    return moves;
  };
  /* 执行再平衡：走标准转派，但不重算时限、保留原状态——这是系统内部的负载调整，
     不是「换个人从头再做」，责任人的处理时限不应因此被拉长。 */
  QCC.runRebalance = function (moves) {
    return QCC.batchNotify(function () {
      var done = 0, failed = [];
      (moves || []).forEach(function (m) {
        var r = QCC.transition(m.event.id, 'reassign', {
          ownerId: m.to.id, keepDue: true, keepEscalated: true, reason: '负载再平衡'
        });
        if (r.ok) done++; else failed.push({ id: m.event.id, msg: r.msg });
      });
      return { done: done, failed: failed };
    });
  };

  /* ---------------- 基础工具 ---------------- */
  function E(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  QCC.E = E;
  QCC.esc = E;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(d, kind) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    var y = d.getFullYear(), m = pad(d.getMonth() + 1), dd = pad(d.getDate());
    if (kind === 'date') return y + '-' + m + '-' + dd;
    if (kind === 'time') return pad(d.getHours()) + ':' + pad(d.getMinutes());
    return y + '-' + m + '-' + dd + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  QCC.fmt = fmt;
  QCC.fmtDate = function (d) { return fmt(d, 'date'); };
  QCC.nowStr = function () { return fmt(new Date()); };
  QCC.today = function () { return fmt(new Date(), 'date'); };

  function parseTime(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), 0, 0);
  }
  QCC.parseTime = parseTime;

  QCC.toast = function (msg, type) {
    if (typeof window.toast === 'function') { try { window.toast(msg, type || 'success'); return; } catch (e) {} }
    if (window.console) console.log('[qcc] ' + msg);
  };

  QCC.store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  QCC.uid = function (prefix) {
    QCC.db.seq = QCC.db.seq || {};
    var n = (QCC.db.seq[prefix] || 0) + 1;
    QCC.db.seq[prefix] = n;
    return prefix + '-' + new Date().getFullYear() + '-' + String(n).padStart(4, '0');
  };

  /* ---------------- 种子数据 ---------------- */
  function shift(days, h, mi) {
    var d = new Date();
    d.setDate(d.getDate() + (days || 0));
    if (h != null) d.setHours(h);
    if (mi != null) d.setMinutes(mi, 0, 0);
    return d;
  }
  function stamp(days, h, mi) { return fmt(shift(days, h, mi)); }

  function seed() {
    function ev(id, summary, ref, dept, doctor, hospital, severity, status, ownerId, createdDays, createdH, tl, extra) {
      var createdAt = stamp(createdDays, createdH, 0);
      var sla = QCC.SEVERITY_META[severity].sla;
      var created = parseTime(createdAt);
      var due = new Date(created.getTime() + sla * 3600000);
      var e = {
        id: id, summary: summary, recordRef: ref,
        dept: dept, doctor: doctor, hospital: hospital,
        severity: severity, status: status,
        ownerId: ownerId || '', ownerName: '',
        createdAt: createdAt, createdBy: '登记处 · 县级',
        dueAt: fmt(due),
        description: extra && extra.description || summary,
        source: extra && extra.source || '登记报告卡',
        timeline: tl || [{ t: createdAt, type: '创建', by: '登记处 · 县级', note: '录入偏差事件' }]
      };
      var st = QCC.STAFF.filter(function (s) { return s.id === e.ownerId; })[0];
      if (st) e.ownerName = st.name;
      return e;
    }

    var events = [
      ev('DX-2026-0001', '病理分级「中分化」与病理报告原文「低分化」不一致',
        { patient: '陈建国', cardNo: 'JX-2026-000318', recordId: 'TE001' },
        '病理科', '吴丽华', '江西省肿瘤医院', '严重', '已升级', 'S007', -3, 9,
        [{ t: stamp(-3, 9, 0), type: '创建', by: '登记处 · 县级', note: '影像与病理比对发现分级不符' },
         { t: stamp(-3, 9, 30), type: '分配', by: '质控员 · 黄文斌', note: '指定责任科室：病理科' },
         { t: stamp(-2, 9, 30), type: '升级', by: '系统定时任务', note: '超过 24 小时处理时限，自动升级' }],
        { description: '登记卡病理分级为「中分化」，病理报告原文为「低分化腺癌」。分级直接影响分期与预后判断，需核对原始报告后修正。' }),
      ev('DX-2026-0002', '死亡日期早于末次随访日期',
        { patient: '赵德顺', cardNo: 'JX-2026-000781', recordId: 'TE003' },
        '肿瘤内科', '王建国', '江西省肿瘤医院', '严重', '处理中', 'S001', -1, 14,
        [{ t: stamp(-1, 14, 0), type: '创建', by: '登记处 · 县级', note: '死亡登记与随访记录时间倒挂' },
         { t: stamp(-1, 15, 10), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：王建国' }],
        { description: '死亡登记日期 2026-08-26，随访记录末次联系时间 2026-10-20，二者矛盾。' }),
      ev('DX-2026-0003', 'ICD-10 编码 C34 与病理类型「小细胞癌」不匹配',
        { patient: '李志强', cardNo: 'JX-2026-000488', recordId: 'TE005' },
        '病案室', '孙玉梅', '江西省肿瘤医院', '重要', '已修正', 'S009', -6, 11,
        [{ t: stamp(-6, 11, 0), type: '创建', by: '登记处 · 县级', note: '编码校验规则命中' },
         { t: stamp(-6, 13, 0), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：孙玉梅' },
         { t: stamp(-4, 10, 20), type: '提交修正', by: '孙玉梅', note: '核对病案首页后按病理报告修正形态码' }],
        { description: '部位码 C34.9 无误，形态码与小细胞癌不符，需修正为 8041/3。' }),
      ev('DX-2026-0004', '同一患者两份报告卡身份证号不一致',
        { patient: '刘雅琴', cardNo: 'JX-2026-000356', recordId: 'TE002' },
        '登记处', '黄文斌', '江西省肿瘤登记中心', '重要', '已验证', 'S010', -9, 10,
        [{ t: stamp(-9, 10, 0), type: '创建', by: '登记处 · 县级', note: '跨系统身份匹配冲突' },
         { t: stamp(-9, 10, 40), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：黄文斌' },
         { t: stamp(-8, 15, 0), type: '提交修正', by: '黄文斌', note: '以身份证原件为准统一为 360702197808152345' },
         { t: stamp(-7, 9, 20), type: '验证通过', by: '质控员 · 黄文斌', note: '已核对原件' }],
        { description: '报告卡 A 末四位 2345，报告卡 B 末四位 2354，疑为录入错位。' }),
      ev('DX-2026-0005', '治疗方式「靶向」但无分子病理检测记录',
        { patient: '王秀兰', cardNo: 'JX-2026-000342', recordId: 'TE004' },
        '肿瘤内科', '李慧敏', '江西省肿瘤医院', '一般', '待分配', '', -0.2, 8,
        [{ t: stamp(0, 8, 0), type: '创建', by: '登记处 · 县级', note: '治疗与检测记录不匹配' }],
        { description: '登记靶向治疗，但分子病理检测结果为空，需确认是否漏填检测记录。' }),
      ev('DX-2026-0006', '分期 IV 期但远处转移记录为「无」',
        { patient: '赵德顺', cardNo: 'JX-2026-000781', recordId: 'TE003' },
        '影像科', '郑海涛', '江西省肿瘤医院', '重要', '处理中', 'S008', -2, 16,
        [{ t: stamp(-2, 16, 0), type: '创建', by: '质控员 · 黄文斌', note: '分期与转移字段矛盾' },
         { t: stamp(-2, 16, 30), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：郑海涛' }],
        { description: '分期判定 IV 期，但远处转移字段填「无远处转移」，二者不能同时成立。' }),
      ev('DX-2026-0007', '报告卡编号重复但患者信息不同',
        { patient: '李志强', cardNo: 'JX-2026-000488', recordId: 'TE005' },
        '登记处', '黄文斌', '江西省肿瘤登记中心', '严重', '关闭', 'S010', -14, 9,
        [{ t: stamp(-14, 9, 0), type: '创建', by: '登记处 · 县级', note: '查重规则命中' },
         { t: stamp(-14, 9, 30), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：黄文斌' },
         { t: stamp(-13, 11, 0), type: '提交修正', by: '黄文斌', note: '确认为录入串号，已作废重复卡' },
         { t: stamp(-12, 10, 0), type: '验证通过', by: '质控员 · 黄文斌', note: '重复卡已作废' },
         { t: stamp(-12, 10, 30), type: '关闭', by: '管理员 · 系统治理', note: '闭环归档' }],
        { description: '两条记录共用同一报告卡编号，姓名与身份证号不同，判定为串号。' }),
      ev('DX-2026-0008', '首次治疗日期早于确诊日期',
        { patient: '刘雅琴', cardNo: 'JX-2026-000356', recordId: 'TE002' },
        '外科', '陈志远', '江西省肿瘤医院', '重要', '已升级', 'S005', -2, 10,
        [{ t: stamp(-2, 10, 0), type: '创建', by: '登记处 · 县级', note: '诊疗时序异常' },
         { t: stamp(-2, 10, 30), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：陈志远' },
         { t: stamp(-1, 10, 30), type: '升级', by: '系统定时任务', note: '超过 48 小时处理时限，自动升级' }],
        { description: '手术日期 2026-04-08，确诊日期 2026-03-27，治疗记录中存在更早的操作日期 2026-03-18。' }),
      ev('DX-2026-0009', '随访状态「失访」但最近一次随访为 7 天内',
        { patient: '周文君', cardNo: 'JX-2026-000912', recordId: '' },
        '肿瘤内科', '徐静', '赣州市人民医院', '一般', '处理中', 'S011', -4, 15,
        [{ t: stamp(-4, 15, 0), type: '创建', by: '登记处 · 县级', note: '随访状态与随访时间矛盾' },
         { t: stamp(-4, 15, 20), type: '分配', by: '质控员 · 黄文斌', note: '指定责任人：徐静' }],
        { description: '随访状态标记失访，但末次随访日期距今日仅 6 天，需确认状态是否误标。' }),
      ev('DX-2026-0010', '病理报告缺失但 TNM 分期已填写',
        { patient: '何伟东', cardNo: 'JX-2026-001103', recordId: '' },
        '病理科', '吴丽华', '江西省肿瘤医院', '一般', '待分配', '', -0.8, 9,
        [{ t: stamp(0, 9, 0), type: '创建', by: '质控员 · 黄文斌', note: '分期依据不足' }],
        { description: 'TNM 分期为 pT2N0M0，但病理报告未归档，分期缺少病理依据。' })
    ];

    var corrections = [
      { id: 'CX-2026-0001', eventId: 'DX-2026-0003', before: '形态码 8140/3（腺癌）', after: '形态码 8041/3（小细胞癌）',
        reason: '核对病理报告原文，病理类型为小细胞癌，形态码按 ICD-O-3 修正', result: '通过',
        verifier: '黄文斌', verifiedAt: stamp(-4, 16, 0), by: '孙玉梅', at: stamp(-4, 10, 20),
        attachment: '病理报告.pdf' },
      { id: 'CX-2026-0002', eventId: 'DX-2026-0004', before: '360702197808152354', after: '360702197808152345',
        reason: '以身份证原件为准，末四位录入错位', result: '通过',
        verifier: '黄文斌', verifiedAt: stamp(-7, 9, 20), by: '黄文斌', at: stamp(-8, 15, 0),
        attachment: '身份证复印件.jpg' },
      { id: 'CX-2026-0003', eventId: 'DX-2026-0007', before: '报告卡编号 JX-2026-000488（重复）', after: '作废重复卡，保留 JX-2026-000488 唯一记录',
        reason: '确认为录入串号，重复卡作废', result: '通过',
        verifier: '黄文斌', verifiedAt: stamp(-12, 10, 0), by: '黄文斌', at: stamp(-13, 11, 0),
        attachment: '' },
      { id: 'CX-2026-0004', eventId: 'DX-2026-0004', before: '姓名「刘雅琴」', after: '姓名「刘雅琴」',
        reason: '姓名无误，仅身份证号修正，本次不涉及姓名变更', result: '不通过',
        verifier: '黄文斌', verifiedAt: stamp(-7, 9, 30), by: '黄文斌', at: stamp(-8, 16, 0),
        attachment: '', rejectReason: '修正前后值一致，无实际变更内容' },
      { id: 'CX-2026-0005', eventId: 'DX-2026-0001', before: '分级「中分化」', after: '分级「低分化」',
        reason: '病理报告原文为低分化腺癌', result: '待验证',
        verifier: '', verifiedAt: '', by: '吴丽华', at: stamp(-1, 10, 0),
        attachment: '病理报告扫描件.pdf' }
    ];

    var kb = [
      { id: 'KB-2026-0001', title: '病理分级与报告原文不一致的处理口径', tags: ['病理', '分级', '编码'],
        problem: '登记卡填写的病理分级与病理报告原文不一致时，以哪一方为准？',
        solution: '以病理报告原文为准。登记卡分级由报告医师填写，人工转录易出错；修正时须上传病理报告扫描件作为依据，并同步更新形态码。',
        sourceEventId: 'DX-2026-0001', createdAt: stamp(-20, 10, 0), by: '黄文斌' },
      { id: 'KB-2026-0002', title: '跨系统身份匹配：身份证号末四位错位的判定', tags: ['身份整合', 'EMPI', '查重'],
        problem: '同一患者两份报告卡身份证号仅末四位不同，如何判定是否为同一人？',
        solution: '先比对姓名、出生日期、户籍地址三项；三项一致且身份证号仅在末四位存在错位时，判为同人串号。以身份证原件为准统一，并留痕。',
        sourceEventId: 'DX-2026-0004', createdAt: stamp(-18, 14, 0), by: '黄文斌' },
      { id: 'KB-2026-0003', title: '报告卡编号重复的处置流程', tags: ['查重', '报告卡', '登记'],
        problem: '两条记录共用同一报告卡编号但患者信息不同，应如何处置？',
        solution: '先确认哪条为原始卡；重复卡不物理删除，标记作废并保留追溯。若无法判定，提交质控员复核后再作废。',
        sourceEventId: 'DX-2026-0007', createdAt: stamp(-16, 9, 30), by: '黄文斌' },
      { id: 'KB-2026-0004', title: 'TNM 分期缺少病理依据时的处理', tags: ['分期', '病理', 'TNM'],
        problem: '已填写 TNM 分期但病理报告未归档，分期是否有效？',
        solution: 'p 前缀分期必须有病理报告支撑。缺病理时改填 c 前缀临床分期，或补传病理报告后再确认分期。',
        sourceEventId: '', createdAt: stamp(-12, 11, 0), by: '吴丽华' },
      { id: 'KB-2026-0005', title: '随访状态「失访」的判定标准', tags: ['随访', '失访'],
        problem: '多久未联系可判定为失访？',
        solution: '按随访规范，连续 3 次随访尝试（间隔不少于 1 个月）均未联系成功，方可标记失访。7 天内有随访记录不得标记失访。',
        sourceEventId: 'DX-2026-0009', createdAt: stamp(-8, 15, 0), by: '徐静' },
      { id: 'KB-2026-0006', title: '死亡日期与随访记录时间倒挂的核对顺序', tags: ['死亡', '随访', '一致性'],
        problem: '死亡登记日期早于末次随访日期，先核哪一方？',
        solution: '先核死亡证明或死亡医学证明书的签发日期，再核随访记录的实际联系时间。若随访记录为补录，以补录前的原始记录时间为准。',
        sourceEventId: 'DX-2026-0002', createdAt: stamp(-6, 10, 0), by: '王建国' }
    ];

    return {
      version: 2,
      seq: { 'DX': 10, 'CX': 5, 'KB': 6, 'QC': 8, 'AL': 6 },
      events: events,
      corrections: corrections,
      kb: kb,
      versions: {},
      terminal: seedTerminal(),   /* P13 终末期数据，按患者 idNo 存 */
      rounds: seedRounds(),       /* P14 多轮质控任务 */
      alerts: seedAlerts(),       /* P15 预警中心 */
      rules: seedRules(),         /* P16/P17 质控规则库与版本历史 */
      archives: seedArchives(),   /* P19/P20/P21 终末画像归档 */
      reports: [],                /* P16 回溯验证报告（按需生成） */
      /* 通知：派发 / 转派 / 升级产生的站内消息。
         未读按「接收人 + 未读」判断，来源事件 id 便于点击直达处理页。 */
      notifications: [],
      /* 在岗状态的差异（界面上标记过的休假），缺省按人员目录 */
      staffDuty: {},
      /* 休假的预计返岗日期（按人），到期未恢复在岗时提醒 */
      staffLeave: {}
    };
  }

  /* ---------------- 模块五种子：终末期数据 / 多轮质控 / 预警 ---------------- */
  /* 终末数据 P13：按患者身份证号存一份，字段来自方案 6.2。
     生存状态选「死亡」后，死亡相关字段才展开——展开逻辑在视图层，这里只存全量字段。 */
  function seedTerminal() {
    var out = {};
    function put(idNo, d) { out[idNo] = d; }
    put('360102196305121234', {           /* 陈建国：存活，随访中 */
      vitalStatus: '存活', ecog: 1, ecogDate: stamp(-30, 9, 0),
      deathDate: '', deathCause: '', deathCauseCode: '', deathTumorRel: '',
      treatmentEffect: { best: 'SD', last: 'SD', evalDate: stamp(-30, 9, 0) },
      followUps: [
        { date: stamp(-30, 9, 0), text: '术后辅助化疗第 3 周期，耐受可，ECOG 1' },
        { date: stamp(-75, 10, 0), text: '复查 CT 未见复发征象，继续辅助化疗' }
      ],
      updatedAt: stamp(-30, 9, 0), updatedBy: '王建国'
    });
    put('360402195502283456', {           /* 赵德顺：死亡，IV 期胃癌 */
      vitalStatus: '死亡', ecog: 3, ecogDate: stamp(-110, 10, 0),
      deathDate: stamp(-95, 14, 0), deathCause: '胃恶性肿瘤', deathCauseCode: 'C16.9',
      deathTumorRel: '肿瘤相关', deathPlace: '医院',
      treatmentEffect: { best: 'PD', last: 'PD', evalDate: stamp(-120, 10, 0) },
      followUps: [
        { date: stamp(-110, 10, 0), text: '姑息一线化疗后出现腹膜转移进展，ECOG 3' },
        { date: stamp(-100, 9, 0), text: '转入安宁疗护，对症支持' }
      ],
      updatedAt: stamp(-95, 14, 0), updatedBy: '王建国'
    });
    put('360702197808152345', {           /* 刘雅琴：存活，内分泌维持 */
      vitalStatus: '存活', ecog: 0, ecogDate: stamp(-20, 9, 0),
      deathDate: '', deathCause: '', deathCauseCode: '', deathTumorRel: '',
      treatmentEffect: { best: 'CR', last: 'CR', evalDate: stamp(-20, 9, 0) },
      followUps: [{ date: stamp(-20, 9, 0), text: '内分泌维持治疗中，无不适，ECOG 0' }],
      updatedAt: stamp(-20, 9, 0), updatedBy: '李慧敏'
    });
    put('361100198006125871', {           /* 王秀兰：存活，术后随访 */
      vitalStatus: '存活', ecog: 0, ecogDate: stamp(-40, 9, 0),
      deathDate: '', deathCause: '', deathCauseCode: '', deathTumorRel: '',
      treatmentEffect: { best: 'CR', last: 'CR', evalDate: stamp(-40, 9, 0) },
      followUps: [{ date: stamp(-40, 9, 0), text: 'TACE 后复查 CR，继续随访' }],
      updatedAt: stamp(-40, 9, 0), updatedBy: '王建国'
    });
    return out;
  }

  /* 多轮质控 P14：同一患者可被多轮质控，round 递增；
     任务详情复用事件详情结构，这里存质控专属字段（round / risk / 关联事件）。 */
  function seedRounds() {
    function r(id, patient, idNo, tumorId, round, risk, status, dept, doctor, createdDays, eventId, note) {
      return {
        id: id, patient: patient, patientIdNo: idNo, tumorId: tumorId || '',
        round: round, risk: risk, status: status,
        dept: dept, doctor: doctor,
        createdAt: stamp(createdDays, 10, 0),
        eventId: eventId || '', note: note || '',
        timeline: [{ t: stamp(createdDays, 10, 0), type: '创建', by: '质控员 · 黄文斌', note: '第 ' + round + ' 轮质控发起' }]
      };
    }
    return [
      r('QC-2026-0001', '赵德顺', '360402195502283456', 'TE003', 2, '高', '关闭', '肿瘤内科', '王建国', -30, 'DX-2026-0002', '第 2 轮复核死亡一致性'),
      r('QC-2026-0002', '赵德顺', '360402195502283456', 'TE003', 3, '高', '处理中', '肿瘤内科', '王建国', -6, 'DX-2026-0006', '第 3 轮：分期与转移字段矛盾'),
      r('QC-2026-0003', '陈建国', '360102196305121234', 'TE001', 1, '中', '已修正', '病理科', '吴丽华', -12, 'DX-2026-0001', '第 1 轮：病理分级核对'),
      r('QC-2026-0004', '陈建国', '360102196305121234', 'TE001', 2, '中', '处理中', '病案室', '孙玉梅', -4, '', '第 2 轮：编码与首页一致性'),
      r('QC-2026-0005', '刘雅琴', '360702197808152345', 'TE002', 1, '低', '已验证', '外科', '陈志远', -18, 'DX-2026-0008', '第 1 轮：诊疗时序核对'),
      r('QC-2026-0006', '王秀兰', '361100198006125871', 'TE004', 1, '低', '关闭', '肿瘤内科', '李慧敏', -25, '', '第 1 轮：治疗与检测匹配'),
      r('QC-2026-0007', '李志强', '361000196011152330', 'TE005', 1, '高', '待分配', '外科', '陈志远', -1, '', '第 1 轮：病理与编码不符'),
      r('QC-2026-0008', '陈建国', '360102196305121234', 'TE001B', 1, '中', '待分配', '病案室', '孙玉梅', -0.5, '', '第 1 轮：第二原发瘤例入组核对')
    ];
  }

  /* 预警中心 P15：触发规则 + 关联患者 / 任务 + 处理状态 */
  function seedAlerts() {
    function a(id, content, rule, patient, tumorId, eventId, taskId, days, status, level) {
      return {
        id: id, content: content, rule: rule,
        patient: patient, tumorId: tumorId || '',
        eventId: eventId || '', taskId: taskId || '',
        createdAt: stamp(days, 9, 0),
        status: status || '待处理',
        level: level || '中',
        handledAt: status === '已处理' ? stamp(days + 1, 10, 0) : '',
        handledBy: status === '已处理' ? '黄文斌' : ''
      };
    }
    return [
      a('AL-2026-0001', '生存状态为存活但已登记死亡日期，二者不能同时成立', '生存与死亡结局一致性', '赵德顺', 'TE003', 'DX-2026-0002', 'QC-2026-0002', -2, '待处理', '高'),
      a('AL-2026-0002', '分期为 IV 期，但远处转移字段填写「无远处转移」', '分期与转移字段匹配', '赵德顺', 'TE003', 'DX-2026-0006', 'QC-2026-0002', -2, '待处理', '高'),
      a('AL-2026-0003', '病理分级与病理报告原文不一致，已升级超过 24 小时未处理', '处理时限超时', '陈建国', 'TE001', 'DX-2026-0001', 'QC-2026-0003', -1, '待处理', '高'),
      a('AL-2026-0004', '死亡原因编码缺失，终末数据不完整', '终末数据完整度', '赵德顺', 'TE003', '', '', -5, '已处理', '中'),
      a('AL-2026-0005', '末次随访日期距统计截止日超过 180 天，可能已失访', '随访时效', '王秀兰', 'TE004', '', '', -8, '已处理', '低'),
      a('AL-2026-0006', '同一患者存在两份报告卡，身份证号不一致', '跨系统身份匹配冲突', '刘雅琴', 'TE002', 'DX-2026-0004', 'QC-2026-0005', -10, '已处理', '中')
    ];
  }

  /* ---------------- 模块六种子：质控规则库 ---------------- */
  /* 规则表达式沿用「字段 运算符 值」的可读形式，与壳的 SP_QC 校验口径一致，
     不引入脚本求值：原型阶段只做展示与版本比对，不真跑表达式。 */
  function seedRules() {
    function rule(id, name, expr, scenes, tpl, versions, enabled, days) {
      return {
        id: id, name: name, expr: expr, scenes: scenes, tpl: tpl,
        enabled: enabled !== false,
        effectiveAt: stamp(days, 0, 0).slice(0, 10),
        lastModifiedBy: '黄文斌',
        versions: versions
      };
    }
    function v(no, expr, note, by, days) {
      return { no: no, expr: expr, note: note, by: by || '黄文斌', at: stamp(days, 10, 0) };
    }
    return [
      rule('RULE-01', '首次治疗早于确诊日期', 'firstTreatDate < diagDate',
        ['诊疗过程', '肿瘤内科', '外科'], '采集核验模板 A',
        [v(1, 'firstTreatDate < diagDate', '初始版本', '黄文斌', -90),
         v(2, 'firstTreatDate < diagDate OR firstTreatDate IS NULL', '补充空值分支', '黄文斌', -30)], true, -30),
      rule('RULE-02', '死亡日期早于确诊日期', 'deathDate < diagDate',
        ['随访与结局'], '终末数据模板', [v(1, 'deathDate < diagDate', '初始版本', '黄文斌', -80)], true, -80),
      rule('RULE-03', '生存状态存活但存在死亡日期', 'vitalStatus LIKE "存活%" AND deathDate IS NOT NULL',
        ['随访与结局'], '终末数据模板',
        [v(1, 'vitalStatus = "存活" AND deathDate IS NOT NULL', '初始版本', '黄文斌', -75),
         v(2, 'vitalStatus LIKE "存活%" AND deathDate IS NOT NULL', '存活（带瘤）纳入判定', '王建国', -20)], true, -20),
      rule('RULE-04', '分期 IV 期但远处转移为无', 'stage = "IV期" AND metastasis LIKE "无%"',
        ['肿瘤特征', '影像科'], '采集核验模板 A', [v(1, 'stage = "IV期" AND metastasis LIKE "无%"', '初始版本', '黄文斌', -70)], true, -70),
      rule('RULE-05', '病理分级与报告原文不一致', 'gradeCard <> gradeReport',
        ['肿瘤特征', '病理科'], '病理核对模板', [v(1, 'gradeCard <> gradeReport', '初始版本', '吴丽华', -60)], true, -60),
      rule('RULE-06', 'ICD-10 编码与部位不符', 'icd10 NOT LIKE topoCodePrefix + "%"',
        ['肿瘤特征', '病案室'], '编码一致性模板', [v(1, 'icd10 <> topoCodePrefix', '初始版本', '孙玉梅', -55)], false, -55),
      rule('RULE-07', '末次随访早于确诊日期', 'lastFu < diagDate',
        ['随访与结局', '肿瘤内科'], '随访时效模板', [v(1, 'lastFu < diagDate', '初始版本', '黄文斌', -50)], true, -50),
      /* 版本说明必须与表达式方向一致：v1 用 OR 把「随访日期为空」也并入本规则，
         导致与「终末数据完整度」规则重复报错、错误率虚高；v2 只保留 30 天窗口，
         空值交回完整度规则单独判定。若写成「放宽」，P18 就会出现「说优化、错误率反升」。 */
      rule('RULE-08', '失访状态但 30 天内有随访', 'followStatus = "失访" AND lastFu > cutoff - 30',
        ['随访与结局'], '随访时效模板',
        [v(1, 'followStatus = "失访" AND (lastFu > cutoff - 90 OR lastFu IS NULL)', '初始版本（含空值分支，与完整度规则重复报错）', '徐静', -40),
         v(2, 'followStatus = "失访" AND lastFu > cutoff - 30', '移除空值分支并收紧到 30 天，降低重复报错', '徐静', -10)], true, -10)
    ];
  }

  /* ---------------- 模块七种子：终末画像归档 ---------------- */
  /* 每个待归档患者带三个数据源的同一组字段，供 P20 多栏比对；
     差异是刻意造的（分级、死亡日期、身份证末位），归档流程才有内容可确认。 */
  function seedArchives() {
    function src(name, values) { return { source: name, values: values }; }
    function arc(id, patient, idNo, dept, tumorId, status, snapDays, sources, archived) {
      return {
        id: id, patient: patient, patientIdNo: idNo, dept: dept, tumorId: tumorId,
        status: status,                       /* 待归档 | 已归档 */
        snapshotAt: snapDays != null ? stamp(snapDays, 9, 0) : '',
        sources: sources,
        archivedAt: archived ? archived.at : '',
        archivedBy: archived ? archived.by : '',
        access: archived ? archived.access : '',
        /* 操作留痕（P21）：只追加，不修改 */
        logs: archived ? archived.logs : []
      };
    }
    function log(t, type, by, note) { return { t: t, type: type, by: by, note: note || '' }; }
    return [
      arc('AR-2026-0001', '陈建国', '360102196305121234', '肿瘤内科', 'TE001', '待归档', -2, [
        src('登记报告卡', { grade: '中分化', stage: 'III期', diagDate: '2026-02-02', deathDate: '', vitalStatus: '存活' }),
        src('病理系统', { grade: '低分化', stage: 'III期', diagDate: '2026-02-02', deathDate: '', vitalStatus: '存活' }),
        src('随访系统', { grade: '中分化', stage: 'III期', diagDate: '2026-02-05', deathDate: '', vitalStatus: '存活' })
      ]),
      arc('AR-2026-0002', '赵德顺', '360402195502283456', '肿瘤内科', 'TE003', '待归档', -3, [
        src('登记报告卡', { stage: 'IV期', metastasis: '腹膜转移', deathDate: '', vitalStatus: '存活（带瘤）' }),
        src('病理系统', { stage: 'IV期', metastasis: '腹膜转移', deathDate: '', vitalStatus: '存活' }),
        src('随访系统', { stage: 'IV期', metastasis: '腹膜转移', deathDate: '2026-08-28', vitalStatus: '死亡' })
      ]),
      arc('AR-2026-0003', '刘雅琴', '360702197808152345', '外科', 'TE002', '已归档', -12, [
        src('登记报告卡', { stage: 'II期', path: '浸润性导管癌', diagDate: '2026-03-27', vitalStatus: '存活' }),
        src('病理系统', { stage: 'II期', path: '浸润性导管癌', diagDate: '2026-03-27', vitalStatus: '存活' }),
        src('随访系统', { stage: 'II期', path: '浸润性导管癌', diagDate: '2026-03-27', vitalStatus: '存活' })
      ], {
        at: stamp(-11, 15, 0), by: '黄文斌', access: '全院可见',
        logs: [
          log(stamp(-12, 9, 0), '生成快照', '黄文斌', '含 12 个字段 × 3 个数据源'),
          log(stamp(-12, 9, 30), '一致性校验', '黄文斌', '共校验 12 个字段，无差异'),
          log(stamp(-11, 15, 0), '归档', '黄文斌', '访问权限：全院可见')
        ]
      }),
      arc('AR-2026-0004', '王秀兰', '361100198006125871', '肿瘤内科', 'TE004', '待归档', -5, [
        src('登记报告卡', { stage: 'III期', path: '肝细胞癌', diagDate: '2026-02-20', vitalStatus: '存活' }),
        src('病理系统', { stage: 'III期', path: '肝细胞癌', diagDate: '2026-02-20', vitalStatus: '存活' }),
        src('随访系统', { stage: 'III期', path: '肝细胞癌', diagDate: '2026-02-20', vitalStatus: '存活' })
      ]),
      arc('AR-2026-0005', '李志强', '361000196011152330', '外科', 'TE005', '已归档', -20, [
        src('登记报告卡', { stage: 'III期', path: '鳞状细胞癌', diagDate: '2026-04-18', vitalStatus: '存活' }),
        src('病理系统', { stage: 'III期', path: '鳞状细胞癌', diagDate: '2026-04-18', vitalStatus: '存活' }),
        src('随访系统', { stage: 'III期', path: '鳞状细胞癌', diagDate: '2026-04-18', vitalStatus: '存活' })
      ], {
        at: stamp(-19, 11, 0), by: '黄文斌', access: '仅本科室可见',
        logs: [
          log(stamp(-20, 9, 0), '生成快照', '黄文斌', '含 12 个字段 × 3 个数据源'),
          log(stamp(-20, 9, 20), '一致性校验', '黄文斌', '共校验 12 个字段，无差异'),
          log(stamp(-19, 11, 0), '归档', '黄文斌', '访问权限：仅本科室可见'),
          log(stamp(-18, 14, 0), '导出', '陈志远', '导出归档 PDF')
        ]
      })
    ];
  }

  /* ---------------- 数据层 ---------------- */
  QCC.db = {
    events: [], corrections: [], kb: [], versions: {}, terminal: {}, rounds: [], alerts: [],
    rules: [], archives: [], reports: [], notifications: [], seq: {}
  };

  /* ---------------- 通知 ----------------
     派发 / 转派 / 升级会产生一条站内通知，接收人按 ownerId（或信箱）路由。
     通知只描述「你被指派 / 该事件升级了」，不包含业务动作——点击回到事件处理页。
     未读状态按通知 id 存储，切人、刷新都不丢。

     批量摘要：画像同步、批量派单、超时扫描一次会给同一个人产生几十条同类通知，
     逐条推过去只会把铃铛刷满，真正该看的那一条反而被淹没。这些场景用
     QCC.batchNotify 包起来，期间产生的通知先攒着，结束后按「类型 + 接收人」合并成
     一条摘要（eventIds 列出涵盖的事件）；只有一条时不合并，仍是单条通知。 */
  QCC.NOTIFY_KIND = {
    assign: '派发', reassign: '转派', reassignAway: '转出', escalate: '升级', verifyFail: '验证驳回',
    /* 闭环补全：修正提交 → 审核人；验证结果 → 责任人；转派申请 → 审核人 / 责任人；办理回执 → 发现人 */
    submit: '待验证', verifyPass: '验证通过', transferReq: '转派申请', transferReject: '申请驳回',
    receipt: '办理回执',
    /* 延期申请链路：申请 → 审核人；批准 / 驳回 → 责任人 */
    extReq: '延期申请', extApprove: '延期批准', extReject: '延期驳回',
    /* 审核侧：待指派 → 审核人；环节超时催办 → 审核人 */
    pendingAssign: '待指派', remind: '催办'
  };
  /* 发现人的回执信箱。发现人不是责任人候选（不在 STAFF 里），用固定信箱 id 收回执 */
  QCC.REPORTER_INBOX = 'REPORTER';
  /* 管理员本人的信箱：待关闭催办、环节超时上报。管理员不是责任人候选，同样用固定 id */
  QCC.ADMIN_INBOX = 'ADMIN';

  var notifyBuf = null;   /* 非空表示处于批量静默期 */

  /* 事件是否由发现人 / 录入人手工上报：这类事件在指派、办结时要给上报人回执 */
  function isReporterCreated(e) {
    var head = String((e && e.createdBy) || '').split('·')[0].trim();
    return head === '发现人' || head === '录入人';
  }
  QCC.isReporterCreated = isReporterCreated;

  function pushNotice(it) {
    var e = QCC.findEvent(it.eventId);
    if (!e) return null;
    var n = {
      id: QCC.uid('NT'),
      /* 产生序号：时间戳只到分钟，同一分钟内的通知靠它保持先后 */
      seq: QCC.db.seq.NT,
      kind: it.kind,
      eventId: it.eventId,
      to: it.to,
      title: (QCC.NOTIFY_KIND[it.kind] || it.kind) + '：' + e.summary,
      summary: (e.recordRef && e.recordRef.patient ? e.recordRef.patient + ' ｜ ' : '') +
        (e.recordRef && e.recordRef.cardNo ? e.recordRef.cardNo : ''),
      at: QCC.nowStr(),
      by: QCC.currentUserLabel(),
      note: it.extra.note || '',
      read: false
    };
    QCC.db.notifications = QCC.db.notifications || [];
    QCC.db.notifications.push(n);
    /* 通知自己落盘：createEvent 等调用方是「先 save 再 notify」，
       不在这里存，刷新后通知就没了，铃铛与待办的红点随之对不上。 */
    QCC.save();
    return n;
  }

  /* 摘要通知：涵盖多条事件。readIds 记录其中已被逐条看过的，全部看过才算已读 */
  function pushDigest(kind, list) {
    var depts = {}, earliest = '';
    list.forEach(function (it) {
      var e = QCC.findEvent(it.eventId);
      if (!e) return;
      var k = e.dept || '—';
      depts[k] = (depts[k] || 0) + 1;
      if (e.dueAt && (!earliest || e.dueAt < earliest)) earliest = e.dueAt;
    });
    var first = list[0];
    var note = first.extra.note || '';
    if (kind === 'assign' && earliest) {
      note = '处理时限：最早一条至 ' + earliest;
    } else if (kind === 'escalate' && earliest) {
      /* 升级通知的写法是「催办口径：事件摘要」，冒号前是催办口径（待指派 / 待督办），
         合并后事件摘要不再逐条列，但口径要留着 */
      var brief = note.split('：')[0];
      note = (brief ? brief + '；' : '') + '最早一条的处理时限 ' + earliest;
    } else if (kind === 'remind') {
      /* 催办合并后按环节计数：待验证超时 2、待关闭超时 1 */
      var cnt = {};
      list.forEach(function (it) { var b = it.extra.brief || '超时'; cnt[b] = (cnt[b] || 0) + 1; });
      note = Object.keys(cnt).map(function (k) { return k + ' ' + cnt[k]; }).join('、');
    }
    var n = {
      id: QCC.uid('NT'),
      seq: QCC.db.seq.NT,
      kind: kind,
      to: first.to,
      eventIds: list.map(function (x) { return x.eventId; }),
      readIds: [],
      title: (QCC.NOTIFY_KIND[kind] || kind) + '：' + list.length + ' 条事件',
      summary: Object.keys(depts).map(function (k) { return k + ' ' + depts[k]; }).join('、'),
      at: QCC.nowStr(),
      by: QCC.currentUserLabel(),
      note: note,
      read: false
    };
    QCC.db.notifications = QCC.db.notifications || [];
    QCC.db.notifications.push(n);
    QCC.save();
    return n;
  }

  /* 批量落盘前校验通知是否仍然成立：同一批量里事件已经流转走的通知不再发。
     例如建单后当场指派，「待指派」就没有意义了。只对「指向某个环节」的通知做校验。 */
  function noticeStillTrue(it) {
    var e = it.eventId ? QCC.findEvent(it.eventId) : null;
    if (!e) return true;
    switch (it.kind) {
      case 'pendingAssign': return !e.ownerId && (e.status === '待分配' || e.status === '已升级');
      case 'submit': return e.status === '已修正';
      case 'transferReq': return !!(e.transfer && e.transfer.status === 'pending');
      case 'extReq': return !!(e.extension && e.extension.status === 'pending');
      default: return true;
    }
  }
  function flushNotice(buf) {
    buf = buf.filter(noticeStillTrue);
    var groups = {}, order = [];
    buf.forEach(function (it) {
      var k = it.kind + '|' + it.to;
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(it);
    });
    order.forEach(function (k) {
      var list = groups[k];
      if (list.length === 1) pushNotice(list[0]);
      else pushDigest(list[0].kind, list);
    });
  }

  QCC.notify = function (kind, eventId, toOwnerId, extra) {
    var e = QCC.findEvent(eventId);
    if (!e) return null;
    var item = { kind: kind, eventId: eventId, to: toOwnerId || e.ownerId || '', extra: extra || {} };
    if (notifyBuf) { notifyBuf.push(item); return null; }
    return pushNotice(item);
  };
  /* 批量静默期：fn 里产生的通知在结束后合并。嵌套调用并入外层，不会提前刷出 */
  QCC.batchNotify = function (fn) {
    if (notifyBuf) return fn();
    notifyBuf = [];
    var out;
    try { out = fn(); } finally {
      var buf = notifyBuf;
      notifyBuf = null;
      flushNotice(buf);
    }
    return out;
  };

  /* ownerId 可以是单个信箱，也可以是信箱数组（管理员同时看两个）；空值表示不限 */
  QCC.notificationsFor = function (ownerId) {
    var ids = Array.isArray(ownerId) ? ownerId : (ownerId ? [ownerId] : []);
    return (QCC.db.notifications || [])
      .filter(function (n) { return !ownerId || ids.indexOf(n.to) >= 0; })
      /* 时间倒序；时间戳只到分钟，同一分钟内按产生序号倒序，新产生的才排在前 */
      .sort(function (a, b) {
        if (a.at !== b.at) return a.at < b.at ? 1 : -1;
        return (Number(b.seq) || 0) - (Number(a.seq) || 0);
      });
  };
  QCC.unreadCount = function (ownerId) {
    return QCC.notificationsFor(ownerId).filter(function (n) { return !n.read; }).length;
  };
  /* 一条通知是否涉及某个事件（单条通知看 eventId，摘要看 eventIds） */
  QCC.noticeCovers = function (n, eventId) {
    if (!n) return false;
    if (n.eventId === eventId) return true;
    return !!(n.eventIds && n.eventIds.indexOf(eventId) >= 0);
  };
  QCC.noticesFor = function (eventId, ownerId) {
    return QCC.notificationsFor(ownerId).filter(function (n) { return QCC.noticeCovers(n, eventId); });
  };
  /* 列表里类型已有标签，正文去掉重复的「类型：」前缀（完整标题仍在 n.title） */
  QCC.noticeBody = function (n) {
    var kind = (n && (QCC.NOTIFY_KIND[n.kind] || n.kind)) || '';
    var title = (n && n.title) || '';
    return kind && title.indexOf(kind + '：') === 0 ? title.slice(kind.length + 1) : title;
  };
  /* 事件维度未读：待办行上的红点（来源通知尚未点开）。
     摘要通知要逐条判：其中一条事件看过了，只消掉这一条的红点。 */
  QCC.hasUnread = function (eventId, ownerId) {
    return QCC.noticesFor(eventId, ownerId).some(function (n) {
      if (n.read) return false;
      return !(n.readIds && n.readIds.indexOf(eventId) >= 0);
    });
  };
  QCC.markRead = function (ids) {
    var set = {};
    (ids || []).forEach(function (id) { set[id] = true; });
    var changed = 0;
    (QCC.db.notifications || []).forEach(function (n) {
      if (!n.read && set[n.id]) { n.read = true; changed++; }
    });
    if (changed) QCC.save();
    return changed;
  };
  /* 「点开看过就算读」：单条通知整条已读；摘要通知只记下这一条，
     涵盖的事件全部看过之后整条才转为已读，铃铛未读数才会消掉。 */
  QCC.markEventRead = function (eventId, ownerId) {
    var changed = 0, dirty = false;
    QCC.noticesFor(eventId, ownerId).forEach(function (n) {
      if (n.read) return;
      if (!n.eventIds) { n.read = true; changed++; dirty = true; return; }
      n.readIds = n.readIds || [];
      if (n.readIds.indexOf(eventId) < 0) { n.readIds.push(eventId); dirty = true; }
      var allSeen = n.eventIds.every(function (id) { return n.readIds.indexOf(id) >= 0; });
      if (allSeen) { n.read = true; changed++; }
    });
    if (dirty) QCC.save();
    return changed;
  };
  QCC.markAllRead = function (ownerId) {
    return QCC.markRead(QCC.notificationsFor(ownerId).filter(function (n) { return !n.read; }).map(function (n) { return n.id; }));
  };

  QCC.save = function () {
    return QCC.store.set(LS_DB, JSON.stringify(QCC.db));
  };
  QCC.reload = function () {
    var raw = QCC.store.get(LS_DB);
    if (raw) {
      try {
        var d = JSON.parse(raw);
        if (d && d.events) {
          QCC.db = {
            version: 2,
            seq: d.seq || {},
            events: d.events || [],
            corrections: d.corrections || [],
            kb: d.kb || [],
            versions: d.versions || {},
            /* 模块五的数据在已存的旧库（version 1）里不存在，按空值回填，
               由 seedTerminal / seedRounds / seedAlerts 的兜底补齐，避免老存档一片空白 */
            terminal: d.terminal || {},
            rounds: d.rounds || [],
            alerts: d.alerts || [],
            /* 模块六~七同样按空值回填，老存档不会因为缺键而白屏 */
            rules: d.rules || [],
            archives: d.archives || [],
            reports: d.reports || [],
            /* 通知与未读是后加的数据，老存档按空数组回填 */
            notifications: d.notifications || [],
            /* 在岗状态的差异同理；老存档没有，按目录默认 */
            staffDuty: d.staffDuty || {},
            staffLeave: d.staffLeave || {}
          };
          QCC.applyDuty();
          return QCC.db;
        }
      } catch (e) { /* 损坏则重种 */ }
    }
    QCC.db = seed();
    QCC.applyDuty();
    QCC.save();
    return QCC.db;
  };
  QCC.reset = function () {
    QCC.db = seed();
    QCC.applyDuty();
    QCC.save();
    return QCC.db;
  };

  QCC.findEvent = function (id) {
    return QCC.db.events.filter(function (e) { return e.id === id; })[0] || null;
  };
  QCC.eventCorrections = function (id) {
    return QCC.db.corrections.filter(function (c) { return c.eventId === id; })
      .sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  };
  QCC.findKb = function (id) {
    return QCC.db.kb.filter(function (k) { return k.id === id; })[0] || null;
  };

  /* 转派的公共实现：管理员手动转派 / 转派申请通过 / 负载再平衡 都走这里，
     三者的差别只有时限是否重算、升级态是否保留、时间线怎么写。
     返回空字符串表示成功，否则返回失败原因。 */
  function reassignTo(e, ns, opts, ctx) {
    if (!ns) return '请选择新的责任人';
    if (ns.id === e.ownerId) return '新责任人与当前责任人相同';
    if (!QCC.isOnDuty(ns)) return ns.name + '休假中，暂不能接单；可指定其他人员';
    var old = { id: e.ownerId, name: e.ownerName || e.ownerId || '（未指定）', status: e.status };
    e.ownerId = ns.id;
    e.ownerName = ns.name;
    e.doctor = ns.name;                              /* 责任医生跟随责任人，绩效按人统计才准 */
    e.dept = opts.dept || ns.dept || e.dept;
    if (!e.hospital) e.hospital = ns.hospital;
    /* 重算截止时间：从现在起按该严重程度的处理时限总量，不按剩余时间——
       若只顺延剩余时间，一条已超时事件转派后立刻又会超时。 */
    if (!opts.keepDue) e.dueAt = fmt(new Date(Date.now() + QCC.SEVERITY_META[e.severity].sla * 3600000));
    e.status = (opts.keepDue && opts.keepEscalated && old.status === '已升级') ? '已升级' : '处理中';
    var note = '责任人 ' + old.name + ' → ' + ns.name + '（' + ns.dept + '）；' +
      (opts.keepDue ? '处理时限不变（至 ' + e.dueAt + '）' : '处理时限重算至 ' + e.dueAt) +
      (old.status === '已升级' && e.status !== '已升级' ? '；升级态解除' : '');
    /* 转派原因必须进时间线：通知只有当事人看得到，事后查流转记录要能看到为什么换人 */
    var why = opts.note ? opts.note : (opts.reason ? '转派原因：' + opts.reason : '');
    if (why) note += '；' + why;
    (e.timeline = e.timeline || []).push({ t: ctx.now, type: opts.type || '转派', by: ctx.by, note: note });
    QCC.notify('reassign', e.id, ns.id, {
      note: '由 ' + old.name + ' 转派；处理时限至 ' + e.dueAt + (opts.reason ? '；原因：' + opts.reason : '')
    });
    /* 原责任人也要知道：这条已经不归他处理，待办里消失不是系统出错 */
    if (old.id) {
      QCC.notify('reassignAway', e.id, old.id, {
        note: '已转派给 ' + ns.name + '（' + ns.dept + '）' + (opts.reason ? '；原因：' + opts.reason : '')
      });
    }
    /* 已被别人转走，之前挂着的转派申请就不必再处理 */
    if (e.transfer && e.transfer.status === 'pending') {
      e.transfer.status = 'superseded';
      e.transfer.resolvedAt = ctx.now;
      e.transfer.resolvedBy = ctx.by;
    }
    /* 延期申请同理：换人了，新责任人若需要可以重新申请 */
    if (e.extension && e.extension.status === 'pending') {
      e.extension.status = 'superseded';
      e.extension.resolvedAt = ctx.now;
      e.extension.resolvedBy = ctx.by;
    }
    return '';
  }

  /* 状态流转：唯一入口，所有页面调用同一个函数，避免各模块各写一套规则 */
  QCC.transition = function (eventId, action, payload) {
    var e = QCC.findEvent(eventId);
    if (!e) return { ok: false, msg: '事件不存在' };
    payload = payload || {};
    var now = QCC.nowStr();
    var by = QCC.currentUserLabel();

    if (action === 'assign') {
      /* 可指派的有两种形态：「待分配」，以及「已升级 + 无责任人」——后者是待分配超时
         后的样子。早先只认「待分配」，超时升级的事件反而指派不了，只能借「转派」绕过去。 */
      if (e.status !== '待分配' && !(!e.ownerId && e.status === '已升级')) {
        return { ok: false, msg: '仅「待分配」事件可指定责任人，已有责任人的事件请用转派' };
      }
      var st = QCC.staffOf(payload.ownerId);
      if (!st) return { ok: false, msg: '请选择责任人' };
      if (!QCC.isOnDuty(st)) return { ok: false, msg: st.name + '休假中，暂不能接单；可指定其他人员' };
      var wasEsc = e.status === '已升级';
      var oldDept = e.dept;
      e.ownerId = st.id;
      e.ownerName = st.name;
      e.doctor = st.name;                            /* 责任医生与责任人同步 */
      if (!e.hospital) e.hospital = st.hospital;
      /* 责任科室跟随责任人：谁负责就归谁的科室，绩效与筛选都按责任科室算。
         转派一直是这么做的，指派却不改，同一个动作两种结果。 */
      if (st.dept && st.dept !== e.dept) e.dept = st.dept;
      e.status = '处理中';
      /* 处理时限自接单起算：等待指派的时间不是责任人造成的，
         不能让他一接手就背着一个已经扣掉大半的时限。 */
      e.dueAt = fmt(new Date(Date.now() + QCC.SEVERITY_META[e.severity].sla * 3600000));
      var an = '指定责任人：' + st.name + '（' + st.dept + '）；处理时限自接单起算，至 ' + e.dueAt;
      if (st.dept && st.dept !== oldDept) {
        /* 事件原本没填科室（发现人上报常见）：这是补登，不是「跨科室」 */
        an += oldDept ? '；责任科室 ' + oldDept + ' → ' + st.dept + '（跨科室指派）' : '；责任科室登记为 ' + st.dept;
      }
      if (wasEsc) an += '；升级态解除';
      if (payload.note) an += '；派单说明：' + payload.note;
      if (payload.reason) an += '；派单依据：' + payload.reason;
      (e.timeline = e.timeline || []).push({ t: now, type: '分配', by: by, note: an });
      /* 派发通知：新责任人要在待办/铃铛里看到这条任务 */
      QCC.notify('assign', e.id, st.id, { note: '处理时限至 ' + e.dueAt + (payload.note ? '；' + payload.note : '') });
      /* 上报人回执：发现人上报的问题有了责任人，要让他知道是谁在处理 */
      if (isReporterCreated(e)) {
        QCC.notify('receipt', e.id, QCC.REPORTER_INBOX, { note: '已指派责任人：' + st.name + '（' + st.dept + '），处理时限至 ' + e.dueAt });
      }
    } else if (action === 'reassign') {
      /* 转派：责任人休假 / 调岗 / 分错科室时必须能换人，否则只能等超时升级。 */
      if (e.status !== '处理中' && e.status !== '已升级') {
        return { ok: false, msg: '仅「处理中 / 已升级」事件可转派' };
      }
      var err = reassignTo(e, QCC.staffOf(payload.ownerId), {
        keepDue: !!payload.keepDue, keepEscalated: !!payload.keepEscalated,
        dept: payload.dept, note: payload.note, reason: payload.reason,
        type: payload.type            /* 休假交接走这里，时间线记为「休假交接」 */
      }, { now: now, by: by });
      if (err) return { ok: false, msg: err };
    } else if (action === 'extendRequest') {
      /* 延期申请：时限内确实办不完（等原始资料、需随访核实…），责任人要有正规出口，
         否则只能看着它超时升级。批不批由审核人定；同一事件最多申请 EXTEND_MAX 次。 */
      if (!e.ownerId) return { ok: false, msg: '事件尚未指定责任人，无需申请延期' };
      if (e.status !== '处理中' && e.status !== '已升级') return { ok: false, msg: '仅「处理中 / 已升级」事件可申请延期' };
      if (e.extension && e.extension.status === 'pending') return { ok: false, msg: '已有待审批的延期申请，请等待审核人处理' };
      if ((e.extensionCount || 0) >= QCC.EXTEND_MAX) return { ok: false, msg: '同一事件最多申请延期 ' + QCC.EXTEND_MAX + ' 次' };
      var xHours = Number(payload.hours);
      if (QCC.EXTEND_HOURS.indexOf(xHours) < 0) return { ok: false, msg: '请选择需要延长的时间' };
      var xReason = String(payload.reason || '').trim();
      if (!xReason) return { ok: false, msg: '请填写申请延期的原因' };
      e.extensionCount = (e.extensionCount || 0) + 1;
      e.extension = {
        id: QCC.uid('EX'), hours: xHours, until: '',
        category: payload.category || '', reason: xReason,
        at: now, by: by, status: 'pending'
      };
      e.timeline.push({
        t: now, type: '申请延期', by: by,
        note: '申请延长 ' + xHours + ' 小时；' + (payload.category ? payload.category + '：' : '') + xReason
      });
      QCC.notify('extReq', e.id, QCC.REVIEWER_ID, { note: e.ownerName + ' 申请延长 ' + xHours + ' 小时：' + xReason });
    } else if (action === 'extendCancel') {
      if (!e.extension || e.extension.status !== 'pending') return { ok: false, msg: '没有待审批的延期申请' };
      e.extension.status = 'cancelled';
      e.extension.resolvedAt = now;
      e.extension.resolvedBy = by;
      e.timeline.push({ t: now, type: '延期申请撤回', by: by, note: payload.note || '申请人主动撤回' });
    } else if (action === 'extendResolve') {
      if (!e.extension || e.extension.status !== 'pending') return { ok: false, msg: '没有待审批的延期申请' };
      if (payload.approve) {
        /* 新时限从批准时刻起算：申请到批准之间过去的时间不该算在责任人头上。
           已超时的「已升级」随之解除——批了延期，它就不再是一条超时事件。 */
        var xWasEsc = e.status === '已升级';
        e.dueAt = fmt(new Date(Date.now() + e.extension.hours * 3600000));
        e.status = '处理中';
        e.extension.status = 'approved';
        e.extension.until = e.dueAt;
        e.extension.resolvedAt = now;
        e.extension.resolvedBy = by;
        e.timeline.push({
          t: now, type: '延期批准', by: by,
          note: '处理时限延至 ' + e.dueAt + '（延长 ' + e.extension.hours + ' 小时）' +
            (xWasEsc ? '；升级态解除' : '') + (payload.note ? '；审批意见：' + payload.note : '')
        });
        QCC.notify('extApprove', e.id, e.ownerId, { note: '处理时限延至 ' + e.dueAt + (payload.note ? '；' + payload.note : '') });
      } else {
        var xReject = String(payload.note || '').trim();
        if (!xReject) return { ok: false, msg: '驳回延期申请须填写原因' };
        e.extension.status = 'rejected';
        e.extension.resolvedAt = now;
        e.extension.resolvedBy = by;
        e.extension.rejectNote = xReject;
        e.timeline.push({ t: now, type: '延期驳回', by: by, note: xReject });
        /* 驳回后若已超过原时限，下一次超时扫描会照常升级（申请期间的豁免到此为止） */
        QCC.notify('extReject', e.id, e.ownerId, { note: '驳回原因：' + xReject });
      }
    } else if (action === 'transferRequest') {
      /* 责任人申请转派：事件分给了不该处理的人（休假 / 非本专业）时，
         责任人自己走不了「转派」（那是审核人的权限），又不能不管——必须有一条申请路径。 */
      if (!e.ownerId) return { ok: false, msg: '事件尚未指定责任人，无需申请转派' };
      if (e.status !== '处理中' && e.status !== '已升级') return { ok: false, msg: '仅「处理中 / 已升级」事件可申请转派' };
      if (e.transfer && e.transfer.status === 'pending') return { ok: false, msg: '已有待处理的转派申请，请等待审核人处理' };
      var reason = String(payload.reason || '').trim();
      if (!reason) return { ok: false, msg: '请填写申请转派的原因' };
      var to = payload.toId ? QCC.staffOf(payload.toId) : null;
      if (payload.toId && !to) return { ok: false, msg: '期望接收人不存在' };
      if (to && to.id === e.ownerId) return { ok: false, msg: '期望接收人不能是本人' };
      e.transfer = {
        id: QCC.uid('TR'), toId: to ? to.id : '', toName: to ? to.name : '',
        category: payload.category || '', reason: reason,
        at: now, by: by, status: 'pending'
      };
      e.timeline.push({
        t: now, type: '申请转派', by: by,
        note: (to ? '申请转给 ' + to.name + '（' + to.dept + '）' : '未指定接收人，由审核人安排') +
          '；' + (payload.category ? payload.category + '：' : '') + reason
      });
      QCC.notify('transferReq', e.id, QCC.REVIEWER_ID, { note: e.ownerName + ' 申请转派：' + reason });
    } else if (action === 'transferCancel') {
      if (!e.transfer || e.transfer.status !== 'pending') return { ok: false, msg: '没有待处理的转派申请' };
      e.transfer.status = 'cancelled';
      e.transfer.resolvedAt = now;
      e.transfer.resolvedBy = by;
      e.timeline.push({ t: now, type: '转派申请撤回', by: by, note: payload.note || '申请人主动撤回' });
    } else if (action === 'transferResolve') {
      if (!e.transfer || e.transfer.status !== 'pending') return { ok: false, msg: '没有待处理的转派申请' };
      if (payload.approve) {
        var target = QCC.staffOf(payload.ownerId || e.transfer.toId);
        if (!target) return { ok: false, msg: '请选择接收人' };
        /* 通过 = 一次转派：时限沿用原截止时间（整体处理时限不因换人拉长），升级态解除 */
        var terr = reassignTo(e, target, {
          keepDue: true, note: '转派申请通过；申请理由：' + e.transfer.reason + (payload.note ? '；审批意见：' + payload.note : ''),
          type: '转派申请通过'
        }, { now: now, by: by });
        if (terr) return { ok: false, msg: terr };
        e.transfer.status = 'approved';
        e.transfer.finalToId = target.id;
        e.transfer.finalToName = target.name;
        e.transfer.resolvedAt = now;
        e.transfer.resolvedBy = by;
      } else {
        var rn = String(payload.note || '').trim();
        if (!rn) return { ok: false, msg: '驳回转派申请须填写原因' };
        e.transfer.status = 'rejected';
        e.transfer.resolvedAt = now;
        e.transfer.resolvedBy = by;
        e.transfer.rejectNote = rn;
        e.timeline.push({ t: now, type: '转派申请驳回', by: by, note: rn });
        QCC.notify('transferReject', e.id, e.ownerId, { note: '驳回原因：' + rn });
      }
    } else if (action === 'escalate') {
      if (e.status !== '处理中') return { ok: false, msg: '仅「处理中」事件可手动升级' };
      e.status = '已升级';
      e.timeline.push({ t: now, type: '升级', by: by, note: payload.note || '人工升级，触发上级通知' });
      /* 升级通知：发给原责任人（处理人）与全部管理员（演示按 S010 登记处负责人代收） */
      QCC.notify('escalate', e.id, e.ownerId, { note: payload.note || '超过处理时限或人工升级，请尽快处理' });
      QCC.notify('escalate', e.id, QCC.REVIEWER_ID, { note: '升级待关注：' + (payload.note || '请跟进督办') });
    } else if (action === 'verify') {
      if (e.status !== '已修正') return { ok: false, msg: '仅「已修正」事件可验证' };
      var cur = QCC.eventCorrections(e.id)[0];
      if (payload.pass) {
        e.status = '已验证';
        if (cur) { cur.result = '通过'; cur.verifier = by; cur.verifiedAt = now; }
        e.timeline.push({ t: now, type: '验证通过', by: by, note: payload.note || '' });
        /* 验证结果要回执给责任人：他才知道这次修正是被认可的，而不是石沉大海 */
        QCC.notify('verifyPass', e.id, e.ownerId, { note: '修正已验证通过，事件待管理员关闭' });
      } else {
        if (!payload.rejectReason) return { ok: false, msg: '验证不通过须填写驳回原因' };
        e.status = '处理中';
        if (cur) { cur.result = '不通过'; cur.verifier = by; cur.verifiedAt = now; cur.rejectReason = payload.rejectReason; }
        e.timeline.push({ t: now, type: '验证不通过', by: by, note: payload.rejectReason });
        /* 驳回要回到责任人手上，否则他不知道验证没过 */
        QCC.notify('verifyFail', e.id, e.ownerId, { note: '驳回原因：' + payload.rejectReason });
      }
    } else if (action === 'close') {
      if (e.status !== '已验证') return { ok: false, msg: '仅「已验证」事件可关闭' };
      e.status = '关闭';
      e.timeline.push({ t: now, type: '关闭', by: by, note: payload.note || '闭环归档' });
      /* 事件关闭时，由它触发的预警一并结案。
         否则事件已闭环、预警中心还挂着「待处理」，两处口径对不上。 */
      (QCC.db.alerts || []).forEach(function (a) {
        if (a.eventId !== e.id || a.status !== '待处理') return;
        a.status = '已处理';
        a.handledAt = now;
        a.handledBy = by;
        a.handleNote = '关联偏差事件 ' + e.id + ' 已关闭，自动结案';
      });
      /* 办结回执：发现人上报的问题到此有了结果，这是「发现 → 办结」的最后一环 */
      if (isReporterCreated(e)) {
        QCC.notify('receipt', e.id, QCC.REPORTER_INBOX, { note: '已办结关闭，处理过程可在事件详情的时间线查看' });
      }
    } else if (action === 'create') {
      return { ok: false, msg: '新建走 QCC.createEvent' };
    } else {
      return { ok: false, msg: '未知操作：' + action };
    }
    /* 审核侧环节办结（指派 / 验证 / 关闭 / 审批 / 撤回）后，审核人名下指向这个环节的未读通知一并清掉：
       待指派、催办、待验证这类通知只在事件还停在该环节时才有意义，办完了还挂着未读就是噪声。 */
    if (REVIEWER_SETTLE[action] && QCC.markEventRead) {
      QCC.markEventRead(e.id, QCC.REVIEWER_ID);
      /* 关闭环节的催办发给的是管理员本人 */
      if (action === 'close') QCC.markEventRead(e.id, QCC.ADMIN_INBOX);
    }
    QCC.save();
    return { ok: true, event: e };
  };
  var REVIEWER_SETTLE = {
    assign: 1, verify: 1, close: 1,
    transferResolve: 1, transferCancel: 1, extendResolve: 1, extendCancel: 1
  };

  /* 超时自动升级：方案 2.5 第 4 步。页面渲染时跑一次，原型阶段无需真定时任务。
     整轮扫描放在 batchNotify 里：一次扫出多条超时，通知按接收人合并成摘要。
     除了责任人一侧的升级，审核侧环节超时也在这里催办（每个环节只催一次）。 */
  QCC.sweepOverdue = function () {
    return QCC.batchNotify(function () {
      var now = new Date();
      var changed = 0, reminded = 0;
      var REMIND = {
        verify: function (e, st, waited) {
          return '修正已提交 ' + waited + ' 小时未验证（时限 ' + QCC.STAGE_SLA.verify + ' 小时）：' + e.summary;
        },
        close: function (e, st, waited) {
          return '事件已验证 ' + waited + ' 小时未关闭（时限 ' + QCC.STAGE_SLA.close + ' 小时）：' + e.summary;
        },
        transfer: function (e, st, waited) {
          return '转派申请已等待 ' + waited + ' 小时未处理：' + e.ownerName + ' 申请转派，' + e.transfer.reason;
        },
        extend: function (e, st, waited) {
          return '延期申请已 ' + waited + ' 小时未审批：' + e.ownerName + ' 申请延长 ' + e.extension.hours + ' 小时';
        }
      };
      /* 两倍超时：上报管理员督办 */
      var REPORT_2X = {
        verify: function (e, st, waited) {
          return '验证已超时 ' + waited + ' 小时（时限 ' + QCC.STAGE_SLA.verify + ' 小时的两倍）：' +
            (e.ownerName || '责任人') + ' 提交的修正仍无人验证，请督办：' + e.summary;
        },
        close: function (e, st, waited) {
          return '事件已验证 ' + waited + ' 小时仍未关闭（时限 ' + QCC.STAGE_SLA.close + ' 小时的两倍）：' + e.summary;
        },
        transfer: function (e, st, waited) {
          return '转派申请已等待 ' + waited + ' 小时未处理（时限 ' + QCC.STAGE_SLA.transfer + ' 小时的两倍）：' +
            e.ownerName + ' 申请转派，请督办';
        },
        extend: function (e, st, waited) {
          return '延期申请已 ' + waited + ' 小时未审批（时限 ' + QCC.STAGE_SLA.extend + ' 小时的两倍）：' +
            e.ownerName + ' 申请延长 ' + e.extension.hours + ' 小时，请督办';
        }
      };
      QCC.db.events.forEach(function (e) {
        /* 延期申请在审批时限内暂不升级：责任人已经说明了办不完的原因，等审核人定。
           过了审批时限还没批，豁免到此为止——否则申请一压着，超时就无人过问。 */
        var ext = e.extension && e.extension.status === 'pending' ? e.extension : null;
        var extAt = ext ? parseTime(ext.at) : null;
        var extShield = !!(ext && extAt && (now.getTime() - extAt.getTime()) < QCC.STAGE_SLA.extend * 3600000);
        if ((e.status === '处理中' || e.status === '待分配') && !extShield) {
          var due = parseTime(e.dueAt);
          if (due && due < now) {
            /* 无人认领超时与处理超时要分开说：前者催的是「快指派」，后者催的是「快处理」 */
            var noOwner = !e.ownerId;
            var expired = !noOwner && ext;
            e.status = '已升级';
            e.timeline = e.timeline || [];
            e.timeline.push({
              t: fmt(now), type: '升级', by: '系统定时任务',
              note: noOwner ? '超过 ' + e.dueAt + ' 仍未指派责任人，升级催办'
                : expired ? '超过处理时限，自动升级；延期申请已超过审批时限仍未批准，不再豁免'
                : '超过处理时限，自动升级'
            });
            /* 自动升级同样要通知：责任人 + 督办人 */
            if (!noOwner) {
              QCC.notify('escalate', e.id, e.ownerId, {
                note: '超过处理时限 ' + e.dueAt + '，系统自动升级' + (expired ? '；延期申请尚未批准' : '')
              });
            }
            QCC.notify('escalate', e.id, QCC.REVIEWER_ID, {
              note: (noOwner ? '待指派超时，请尽快指定责任人：'
                : expired ? '延期申请超时未批，事件已自动升级，请督办并审批：'
                : '系统自动升级，请督办：') + e.summary
            });
            changed++;
          }
        }
        /* 审核侧环节超时：催办。待指派超时已由上面的升级催办覆盖，不重复。
           分两档：刚超时催处理人；超时达到时限的两倍，上报管理员督办。每档只发一次。
           存量数据第一次扫描就已两倍超时的：处理人那档照发一次（他可能一直没看到），管理员那档同时发。 */
        var st = QCC.stageOf(e);
        if (!st || st.kind === 'assign' || !(st.dueAt && parseTime(st.dueAt) < now)) return;
        var began = parseTime(st.at) || now;
        var waited = Math.max(1, Math.floor((now.getTime() - began.getTime()) / 3600000));
        var level = (now.getTime() - began.getTime()) >= st.hours * 2 * 3600000 ? 2 : 1;
        e.stageReminded = e.stageReminded || {};
        var rk = st.kind + '@' + (st.at || st.dueAt);
        var seen = e.stageReminded[rk] || 0;
        if (seen >= level) return;
        e.stageReminded[rk] = level;
        /* 关闭环节的处理人就是管理员：两倍超时那一档发给管理员本人，处理人那档不重复发 */
        var handler = st.kind === 'close' ? QCC.ADMIN_INBOX : QCC.REVIEWER_ID;
        if (seen < 1 && !(level === 2 && st.kind === 'close')) {
          QCC.notify('remind', e.id, handler, {
            note: REMIND[st.kind](e, st, waited),
            brief: { verify: '待验证超时', close: '待关闭超时', transfer: '转派申请超时', extend: '延期申请超时' }[st.kind]
          });
        }
        if (level === 2) {
          QCC.notify('remind', e.id, QCC.ADMIN_INBOX, {
            note: REPORT_2X[st.kind](e, st, waited),
            brief: { verify: '待验证超时已翻倍', close: '待关闭超时已翻倍', transfer: '转派申请超时已翻倍', extend: '延期申请超时已翻倍' }[st.kind]
          });
        }
        reminded++;
      });
      if (changed || reminded) QCC.save();
      return changed;
    });
  };

  QCC.createEvent = function (data) {
    var severity = data.severity || '一般';
    var sla = QCC.SEVERITY_META[severity].sla;
    var now = new Date();
    var due = new Date(now.getTime() + sla * 3600000);
    var st = QCC.STAFF.filter(function (s) { return s.id === data.ownerId; })[0];
    var e = {
      id: QCC.uid('DX'),
      summary: data.summary || '',
      recordRef: data.recordRef || { patient: '', cardNo: '', recordId: '' },
      /* 建单即指派时，责任科室与责任医生跟随责任人——与「指定责任人」动作同一口径 */
      dept: (st && st.dept) || data.dept || '',
      doctor: data.doctor || (st ? st.name : ''),
      hospital: data.hospital || (st ? st.hospital : ''),
      severity: severity,
      status: st ? '处理中' : '待分配',
      ownerId: st ? st.id : '',
      ownerName: st ? st.name : '',
      createdAt: fmt(now),
      createdBy: QCC.currentUserLabel(),
      dueAt: fmt(due),
      description: data.description || '',
      source: data.source || '登记报告卡',
      timeline: [{ t: fmt(now), type: '创建', by: QCC.currentUserLabel(), note: '录入偏差事件' }]
    };
    if (st) {
      e.timeline.push({ t: fmt(now), type: '分配', by: QCC.currentUserLabel(), note: '创建时指定责任人：' + st.name });
    }
    QCC.db.events.unshift(e);
    QCC.save();
    /* 建单即指派：走同一条派发通知，责任人不必等下一次刷新才知道 */
    if (st) {
      QCC.notify('assign', e.id, st.id, { note: '创建时指定；处理时限至 ' + e.dueAt });
    } else {
      /* 没有责任人的事件要有人来指派：以前只有等到待分配超时才通知审核人，
         新报上来的事件在此之前对审核人完全不可见，只能靠他自己去列表里看。 */
      QCC.notify('pendingAssign', e.id, QCC.REVIEWER_ID, {
        note: '新事件待指派：责任科室 ' + (e.dept || '—') + '；创建人 ' + e.createdBy
      });
    }
    /* 受理回执：发现人上报后立刻知道「已受理、由谁处理」，或「等待指派」 */
    if (isReporterCreated(e)) {
      QCC.notify('receipt', e.id, QCC.REPORTER_INBOX, {
        note: st ? '已受理，责任人 ' + st.name + '（' + st.dept + '）' : '已受理，等待审核人指派责任人'
      });
    }
    return e;
  };

  QCC.submitCorrection = function (eventId, data) {
    var e = QCC.findEvent(eventId);
    if (!e) return { ok: false, msg: '事件不存在' };
    if (e.status !== '处理中' && e.status !== '已升级') {
      return { ok: false, msg: '仅「处理中 / 已升级」事件可提交修正' };
    }
    if (!data.after || !String(data.after).trim()) return { ok: false, msg: '修正后数据必填' };
    if (!data.reason || !String(data.reason).trim()) return { ok: false, msg: '修正原因说明必填' };
    var c = {
      id: QCC.uid('CX'),
      eventId: eventId,
      before: data.before || '',
      after: data.after,
      reason: data.reason,
      result: '待验证',
      verifier: '', verifiedAt: '',
      by: QCC.currentUserLabel(),
      at: QCC.nowStr(),
      attachment: data.attachment || ''
    };
    QCC.db.corrections.unshift(c);
    e.status = '已修正';
    e.timeline = e.timeline || [];
    e.timeline.push({ t: c.at, type: '提交修正', by: c.by, note: data.reason });
    /* 已经交了修正，之前挂着的转派申请就没有必要再处理 */
    if (e.transfer && e.transfer.status === 'pending') {
      e.transfer.status = 'superseded';
      e.transfer.resolvedAt = c.at;
      e.transfer.resolvedBy = c.by;
    }
    /* 延期申请同理：活已经交了，批不批都没有意义 */
    if (e.extension && e.extension.status === 'pending') {
      e.extension.status = 'superseded';
      e.extension.resolvedAt = c.at;
      e.extension.resolvedBy = c.by;
    }
    QCC.save();
    /* 通知审核人来验证。不发这条，「已修正」只是一个状态字：
       审核人不主动去列表里筛，事件就一直停在「已修正」没人验。 */
    QCC.notify('submit', e.id, QCC.REVIEWER_ID, { note: '提交人 ' + (e.ownerName || c.by) + '；请回查画像后验证' });
    return { ok: true, correction: c };
  };

  /* ---------------- 模块五：终末数据 / 多轮质控 / 预警 ---------------- */

  /* 死因字典：口径与死亡信息列表的「标准化死因编码」一致——编码只能从字典选，
     不允许自由手填（方案 6.2「死亡原因编码只读，自动带出」）。 */
  QCC.DEATH_CAUSES = [
    { code: 'C34.9', name: '肺恶性肿瘤', cat: '肿瘤' },
    { code: 'C50.9', name: '乳腺恶性肿瘤', cat: '肿瘤' },
    { code: 'C16.9', name: '胃恶性肿瘤', cat: '肿瘤' },
    { code: 'C22.0', name: '肝细胞癌', cat: '肿瘤' },
    { code: 'C18.9', name: '结肠恶性肿瘤', cat: '肿瘤' },
    { code: 'C15.9', name: '食管恶性肿瘤', cat: '肿瘤' },
    { code: 'C53.9', name: '宫颈恶性肿瘤', cat: '肿瘤' },
    { code: 'C61',   name: '前列腺恶性肿瘤', cat: '肿瘤' },
    { code: 'C25.9', name: '胰腺恶性肿瘤', cat: '肿瘤' },
    { code: 'C56',   name: '卵巢恶性肿瘤', cat: '肿瘤' },
    { code: 'C71.9', name: '脑恶性肿瘤', cat: '肿瘤' },
    { code: 'C81.9', name: '淋巴瘤', cat: '肿瘤' },
    { code: 'I21.9', name: '急性心肌梗死', cat: '心脑血管疾病' },
    { code: 'I63.9', name: '脑梗死', cat: '心脑血管疾病' },
    { code: 'I50.9', name: '心力衰竭', cat: '心脑血管疾病' },
    { code: 'J18.9', name: '肺炎', cat: '呼吸系统疾病' },
    { code: 'J44.9', name: '慢性阻塞性肺疾病', cat: '呼吸系统疾病' },
    { code: 'J96.9', name: '呼吸衰竭', cat: '呼吸系统疾病' },
    { code: 'E11.9', name: '2型糖尿病', cat: '其他' },
    { code: 'N18.5', name: '慢性肾衰竭', cat: '其他' },
    { code: 'K72.9', name: '肝衰竭', cat: '其他' },
    { code: 'A41.9', name: '脓毒症', cat: '其他' },
    { code: '', name: '死因不详', cat: '死因不详' }
  ];
  QCC.deathCauseOf = function (name) {
    if (!name) return null;
    return QCC.DEATH_CAUSES.filter(function (c) { return c.name === name; })[0] || null;
  };

  /* ECOG 释义：录入时逐项展示，避免只记分值不记含义（方案 6.2） */
  QCC.ECOG_LEVELS = [
    { v: 0, text: '活动能力完全正常，与患病前无差异' },
    { v: 1, text: '能自由走动及从事轻体力活动，包括一般家务或办公室工作' },
    { v: 2, text: '能自由走动及生活自理，但已丧失工作能力，日间不少于一半时间可起床活动' },
    { v: 3, text: '生活仅能部分自理，日间一半以上时间卧床或坐轮椅' },
    { v: 4, text: '卧床不起，生活不能自理' },
    { v: 5, text: '死亡' }
  ];

  QCC.patientKeyOf = function (rec) {
    return String(rec && (rec.idNo || rec.id) || '');
  };
  QCC.terminalOf = function (idNo) {
    return QCC.db.terminal[String(idNo || '')] || null;
  };
  QCC.saveTerminal = function (idNo, data) {
    if (!idNo) return { ok: false, msg: '缺少患者标识' };
    var key = String(idNo);
    var prev = QCC.db.terminal[key] || {};
    var next = Object.assign({}, prev, data);
    if (next.vitalStatus === '死亡') {
      if (!next.deathDate) return { ok: false, msg: '生存状态为死亡时必须填写死亡日期' };
      if (!next.deathCause) return { ok: false, msg: '生存状态为死亡时必须选择死亡原因' };
      /* 编码只认字典：即便调用方没带 code，也按名称回填，杜绝「有死因无编码」的脏数据 */
      var dict = QCC.deathCauseOf(next.deathCause);
      next.deathCauseCode = dict ? dict.code : '';
    } else {
      /* 存活时不保留死亡字段，避免「存活 + 有死亡日期」的自相矛盾 */
      next.deathDate = ''; next.deathCause = ''; next.deathCauseCode = '';
      next.deathTumorRel = ''; next.deathPlace = '';
    }
    next.updatedAt = QCC.nowStr();
    next.updatedBy = QCC.currentUserLabel();
    QCC.db.terminal[key] = next;
    QCC.save();
    return { ok: true, data: next };
  };

  /* 多轮质控：已关闭的任务可再发起下一轮（方案 6.3），round_no + 1 关联同一患者 */
  QCC.findRound = function (id) {
    return QCC.db.rounds.filter(function (r) { return r.id === id; })[0] || null;
  };
  QCC.roundsOf = function (idNo) {
    return QCC.db.rounds.filter(function (r) { return r.patientIdNo === idNo; })
      .sort(function (a, b) { return a.round - b.round; });
  };
  QCC.startNextRound = function (taskId) {
    var t = QCC.findRound(taskId);
    if (!t) return { ok: false, msg: '任务不存在' };
    if (t.status !== '关闭' && t.status !== '已验证') {
      return { ok: false, msg: '仅「已验证 / 关闭」的任务可发起新一轮' };
    }
    var same = QCC.roundsOf(t.patientIdNo);
    var maxRound = same.reduce(function (m, r) { return Math.max(m, r.round || 0); }, 0);
    var now = QCC.nowStr();
    var nt = {
      id: QCC.uid('QC'),
      patient: t.patient, patientIdNo: t.patientIdNo, tumorId: t.tumorId,
      round: maxRound + 1, risk: t.risk, status: '待分配',
      dept: t.dept, doctor: t.doctor,
      createdAt: now, eventId: '', note: '由第 ' + t.round + ' 轮发起',
      timeline: [{ t: now, type: '创建', by: QCC.currentUserLabel(), note: '发起第 ' + (maxRound + 1) + ' 轮质控' }]
    };
    QCC.db.rounds.unshift(nt);
    QCC.save();
    return { ok: true, task: nt };
  };

  /* 预警中心：标记已处理不跳页（方案 6.4） */
  QCC.findAlert = function (id) {
    return QCC.db.alerts.filter(function (a) { return a.id === id; })[0] || null;
  };
  QCC.markAlertHandled = function (id, note) {
    var a = QCC.findAlert(id);
    if (!a) return { ok: false, msg: '预警不存在' };
    if (a.status === '已处理') return { ok: false, msg: '该预警已处理' };
    a.status = '已处理';
    a.handledAt = QCC.nowStr();
    a.handledBy = QCC.currentUserLabel();
    if (note) a.handleNote = note;
    QCC.save();
    return { ok: true, alert: a };
  };
  QCC.openAlertCount = function () {
    return QCC.db.alerts.filter(function (a) { return a.status === '待处理'; }).length;
  };

  QCC.createKb = function (data) {
    var k = {
      id: QCC.uid('KB'),
      title: String(data.title || '').trim(),
      tags: data.tags || [],
      problem: data.problem || '',
      solution: data.solution || '',
      sourceEventId: data.sourceEventId || '',
      createdAt: QCC.nowStr(),
      by: QCC.currentUserLabel()
    };
    if (!k.title) return null;
    QCC.db.kb.unshift(k);
    QCC.save();
    return k;
  };

  /* ---------------- 模块六：质控规则库（P16 / P17 / P18） ---------------- */

  QCC.findRule = function (id) {
    return QCC.db.rules.filter(function (r) { return r.id === id; })[0] || null;
  };
  QCC.ruleCurrent = function (rule) {
    if (!rule || !rule.versions || !rule.versions.length) return null;
    return rule.versions[rule.versions.length - 1];
  };
  QCC.ruleVersion = function (rule, no) {
    if (!rule) return null;
    return rule.versions.filter(function (v) { return v.no === Number(no); })[0] || null;
  };

  /* 保存规则：版本号自增、历史版本一律保留（方案 7.3「不覆盖历史版本」）。
     生效日期可设未来，但启用状态单独控制，两者互不替代。 */
  QCC.saveRule = function (id, data) {
    var rule = id ? QCC.findRule(id) : null;
    if (!data.name || !String(data.name).trim()) return { ok: false, msg: '规则名称必填' };
    if (!data.expr || !String(data.expr).trim()) return { ok: false, msg: '规则表达式必填' };
    var now = QCC.nowStr();
    if (!rule) {
      rule = {
        id: QCC.uid('RULE'), name: '', expr: '', scenes: [], tpl: '',
        enabled: true, effectiveAt: data.effectiveAt || QCC.today(),
        lastModifiedBy: QCC.currentUserLabel(),
        versions: []
      };
      QCC.db.rules.unshift(rule);
    } else {
      rule.lastModifiedBy = QCC.currentUserLabel();
      rule.effectiveAt = data.effectiveAt || rule.effectiveAt;
    }
    rule.name = String(data.name).trim();
    rule.expr = String(data.expr).trim();
    rule.scenes = data.scenes || [];
    rule.tpl = data.tpl || '';
    var nextNo = (rule.versions || []).reduce(function (m, v) { return Math.max(m, v.no || 0); }, 0) + 1;
    rule.versions = (rule.versions || []).concat([{
      no: nextNo, expr: rule.expr, note: data.note || (id ? '表达式调整' : '初始版本'),
      by: QCC.currentUserLabel(), at: now
    }]);
    QCC.save();
    return { ok: true, rule: rule, versionNo: nextNo };
  };

  QCC.toggleRule = function (id) {
    var rule = QCC.findRule(id);
    if (!rule) return { ok: false, msg: '规则不存在' };
    rule.enabled = !rule.enabled;
    QCC.save();
    return { ok: true, rule: rule };
  };

  /* 回溯验证：按规则范围与时间范围取事件，用规则表达式里的「字段」做一次粗判。
     原型不真解析表达式，而是复用事件自身已有的质控信号（状态 / 终末字段 / 时间关系），
     保证「命中偏差」与系统里看得到的事实一致，不凭空造数。 */
  QCC.RETRO_FIELD = {
    'RULE-01': '首次治疗日期', 'RULE-02': '死亡日期', 'RULE-03': '生存状态',
    'RULE-04': '远处转移', 'RULE-05': '病理分级', 'RULE-06': 'ICD-10 编码',
    'RULE-07': '末次随访日期', 'RULE-08': '随访状态'
  };
  QCC.runRetro = function (opts) {
    opts = opts || {};
    var from = QCC.parseTime(opts.from || '2000-01-01');
    var to = QCC.parseTime(opts.to || QCC.today());
    var ruleIds = opts.ruleIds && opts.ruleIds.length ? opts.ruleIds : QCC.db.rules.map(function (r) { return r.id; });
    var hits = [];
    QCC.db.events.forEach(function (e) {
      var t = QCC.parseTime(e.createdAt);
      if (from && t && t < from) return;
      if (to && t && t > new Date(to.getTime() + 86400000)) return;
      hit: ruleIds.forEach(function (rid) {
        var rule = QCC.findRule(rid);
        if (!rule) return;
        if (!rule.enabled) return;
        /* 命中口径：事件涉及的科室 / 字段与该规则适用范围或字段对得上 */
        var field = QCC.RETRO_FIELD[rid] || '';
        var deptHit = e.dept && rule.scenes && rule.scenes.some(function (s) {
          return s === e.dept;
        });
        var sevHit = (rid === 'RULE-01' && e.status === '已升级')
          || (rid === 'RULE-02' && /死亡|升级/.test(e.status))
          || (rid === 'RULE-05' && /病理|分级/.test(e.summary))
          || (rid === 'RULE-04' && /分期|转移/.test(e.summary))
          || (/编码|ICD/.test(e.summary) && rid === 'RULE-06')
          || (/随访/.test(e.summary) && (rid === 'RULE-07' || rid === 'RULE-08'));
        if (!field) return;
        if (!deptHit && !sevHit) return;
        hits.push({
          ruleId: rid, ruleName: rule.name, field: field,
          eventId: e.id, patient: (e.recordRef || {}).patient || '',
          dept: e.dept, summary: e.summary, severity: e.severity,
          status: e.status, createdAt: e.createdAt
        });
      });
    });
    /* 同一事件命中同一规则只保留一条 */
    var seen = {}, uniq = [];
    hits.forEach(function (h) {
      var k = h.eventId + '|' + h.ruleId;
      if (!seen[k]) { seen[k] = 1; uniq.push(h); }
    });
    var report = {
      id: QCC.uid('RR'),
      from: opts.from || '', to: opts.to || QCC.today(),
      ruleIds: ruleIds, hits: uniq,
      total: uniq.length,
      createdAt: QCC.nowStr(), by: QCC.currentUserLabel()
    };
    QCC.db.reports.unshift(report);
    QCC.save();
    return report;
  };
  QCC.findReport = function (id) {
    return QCC.db.reports.filter(function (r) { return r.id === id; })[0] || null;
  };
  /* 字段分布：报告页的条形图数据 */
  QCC.retroFieldDist = function (report) {
    var map = {};
    (report.hits || []).forEach(function (h) {
      map[h.field] = (map[h.field] || 0) + 1;
    });
    return Object.keys(map).map(function (k) { return { field: k, count: map[k] }; })
      .sort(function (a, b) { return b.count - a.count; });
  };

  /* ---------------- 模块七：终末画像归档（P19 / P20 / P21） ---------------- */

  QCC.findArchive = function (id) {
    return QCC.db.archives.filter(function (a) { return a.id === id; })[0] || null;
  };
  /* 一致性校验：逐字段比对三个数据源，返回差异清单。P20 的表格与归档门槛都读它。 */
  QCC.checkConsistency = function (archiveId) {
    var a = QCC.findArchive(archiveId);
    if (!a) return null;
    var sources = a.sources || [];
    if (!sources.length) return { fields: 0, diffs: [], ok: true };
    var keys = [];
    sources.forEach(function (s) {
      Object.keys(s.values || {}).forEach(function (k) {
        if (keys.indexOf(k) < 0) keys.push(k);
      });
    });
    var diffs = [];
    keys.forEach(function (k) {
      var vals = sources.map(function (s) { return { source: s.source, value: (s.values || {})[k] }; });
      var uniq = {};
      vals.forEach(function (x) { uniq[String(x.value == null ? '' : x.value)] = 1; });
      if (Object.keys(uniq).length > 1) diffs.push({ key: k, values: vals });
    });
    return { fields: keys.length, diffs: diffs, ok: diffs.length === 0 };
  };
  QCC.FIELD_LABEL = {
    grade: '病理分级', stage: '分期', diagDate: '确诊日期', deathDate: '死亡日期',
    vitalStatus: '生存状态', metastasis: '远处转移', path: '病理类型'
  };
  QCC.fieldLabel = function (k) { return QCC.FIELD_LABEL[k] || k; };

  QCC.archiveLog = function (archiveId, type, note) {
    var a = QCC.findArchive(archiveId);
    if (!a) return null;
    a.logs = a.logs || [];
    a.logs.push({ t: QCC.nowStr(), type: type, by: QCC.currentUserLabel(), note: note || '' });
    QCC.save();
    return a;
  };

  /* 归档：必须先过一致性校验。存在差异时必须把每个差异字段的取值选定（resolved），
     否则拒绝——方案 8.3「确认后才能继续归档」，不能靠人工口头确认。 */
  QCC.doArchive = function (archiveId, opts) {
    var a = QCC.findArchive(archiveId);
    if (!a) return { ok: false, msg: '归档记录不存在' };
    if (a.status === '已归档') return { ok: false, msg: '该记录已归档' };
    opts = opts || {};
    var chk = QCC.checkConsistency(archiveId);
    if (!chk.ok) {
      var resolved = opts.resolved || {};
      var missing = chk.diffs.filter(function (d) {
        return resolved[d.key] == null || resolved[d.key] === '';
      });
      if (missing.length) {
        return { ok: false, msg: '仍有 ' + missing.length + ' 处差异未选定取值，不能归档' };
      }
      /* 选定值回写到全部数据源，形成一份可用于归档的统一口径 */
      chk.diffs.forEach(function (d) {
        var pick = resolved[d.key];
        (a.sources || []).forEach(function (s) {
          if (s.values && Object.prototype.hasOwnProperty.call(s.values, d.key)) s.values[d.key] = pick;
        });
      });
    }
    if (!a.snapshotAt) a.snapshotAt = QCC.nowStr();
    a.status = '已归档';
    a.archivedAt = QCC.nowStr();
    a.archivedBy = QCC.currentUserLabel();
    a.access = opts.access || '仅本科室可见';
    a.logs = a.logs || [];
    a.logs.push({ t: QCC.nowStr(), type: '生成快照', by: QCC.currentUserLabel(), note: '含 ' + chk.fields + ' 个字段 × ' + (a.sources || []).length + ' 个数据源' });
    a.logs.push({ t: QCC.nowStr(), type: '一致性校验', by: QCC.currentUserLabel(), note: chk.ok ? '共校验 ' + chk.fields + ' 个字段，无差异' : '共校验 ' + chk.fields + ' 个字段，' + chk.diffs.length + ' 处差异已人工选定' });
    a.logs.push({ t: QCC.nowStr(), type: '归档', by: QCC.currentUserLabel(), note: '访问权限：' + a.access });
    QCC.save();
    return { ok: true, archive: a };
  };

  QCC.ACCESS_OPTIONS = ['仅本科室可见', '全院可见', '自定义人员'];

  /* ---------------- 角色与权限 ---------------- */
  function roleFromWb() {
    try {
      if (typeof wbRoleDef === 'function') {
        var d = wbRoleDef();
        if (d.key === 'admin') return 'admin';
        if (d.role === 'hospital') return 'owner';
        if (d.level === 'county') return 'reporter';
        return 'reviewer';
      }
    } catch (e) {}
    return 'admin';
  }
  QCC.role = function () {
    var override = QCC.store.get(LS_ROLE);
    if (override && QCC.ROLES[override]) return override;
    return roleFromWb();
  };
  QCC.setRole = function (k) {
    if (!QCC.ROLES[k]) return false;
    QCC.store.set(LS_ROLE, k);
    return true;
  };
  QCC.can = function (action) {
    var perms = QCC.PERMS[QCC.role()] || [];
    if (perms.indexOf('*') >= 0) return true;
    if (perms.indexOf(action) >= 0) return true;
    /* viewOwn / viewAssigned 统一收敛到 viewAll 判断 */
    if ((action === 'event.viewOwn' || action === 'event.viewAssigned') && perms.indexOf('event.viewAll') >= 0) return true;
    return false;
  };
  QCC.currentUser = function () {
    try {
      if (typeof wbRoleDef === 'function') return wbRoleDef();
    } catch (e) {}
    return { label: '系统管理员', org: '系统治理', account: 'admin' };
  };
  QCC.currentUserLabel = function () {
    var r = QCC.role();
    /* 责任人角色下必须落到具体的人。留痕里只写「责任人 · 某机构」，
       事后查不出是谁改的——同一科室有多人，机构名定位不到人。 */
    if (r === 'owner') {
      var s = QCC.staffOf(QCC.currentOwnerId()) || QCC.STAFF[0];
      return '责任人 · ' + s.name + '（' + s.dept + '）';
    }
    /* 审核人的信箱与督办通知都归质控员，留痕与之同一个人，与种子时间线口径一致 */
    if (r === 'reviewer') {
      var rv = QCC.staffOf(QCC.REVIEWER_ID);
      if (rv) return '质控员 · ' + rv.name;
    }
    var u = QCC.currentUser();
    var name = (QCC.ROLES[r] || {}).short || '系统管理员';
    return name + ' · ' + (u.org || '系统治理');
  };

  /* 当前责任人：原型阶段用本地记录 + 页面下拉切换，默认第一位；真实环境应取登录账号。
     壳层统一定义，事件页 / 待办页 / 铃铛共用同一份，不再各读一遍 localStorage。 */
  QCC.currentOwnerId = function () {
    var saved = QCC.store.get(LS_OWNER);
    if (saved && QCC.staffOf(saved)) return saved;
    return QCC.STAFF[0].id;
  };
  QCC.setCurrentOwnerId = function (id) {
    if (QCC.staffOf(id)) QCC.store.set(LS_OWNER, id);
  };
  /* 通知收件箱归属：责任人看自己的；审核人的通知（待验证 / 督办 / 转派申请）
     统一进质控员信箱——否则切到审核人角色，铃铛里显示的还是默认责任人的通知。
     发现人收的是办理回执（上报的问题由谁处理、是否办结），进单独的回执信箱。
     管理员有两个信箱：当前责任人的，加上发给管理员本人的（待关闭催办、环节超时上报）。
     返回值是字符串或字符串数组，取通知的函数（notificationsFor 等）两种都认。 */
  QCC.inboxOwner = function () {
    var r = QCC.role();
    if (r === 'reviewer') return QCC.REVIEWER_ID;
    if (r === 'reporter') return QCC.REPORTER_INBOX;
    if (r === 'admin') return [QCC.currentOwnerId(), QCC.ADMIN_INBOX];
    return QCC.currentOwnerId();
  };

  /* ---------------- 通用组件 ---------------- */
  QCC.badge = function (text, cls) {
    return '<span class="badge ' + (cls || 'badge-neutral') + '">' + E(text) + '</span>';
  };
  QCC.statusBadge = function (status) {
    var m = QCC.STATUS_META[status] || { cls: 'badge-neutral' };
    var icon = m.icon ? '<span aria-hidden="true">' + m.icon + '</span>' : '';
    return '<span class="badge ' + m.cls + ' qcc-status-badge">' + icon + E(status) + '</span>';
  };
  QCC.sevBadge = function (sev) {
    var m = QCC.SEVERITY_META[sev] || { cls: 'badge-neutral' };
    return '<span class="badge ' + m.cls + '">' + E(sev) + '</span>';
  };

  /* 处理时限倒计时：剩余 < 2 小时标黄，超时标红（方案 2.2） */
  QCC.countdown = function (dueAt) {
    var due = parseTime(dueAt);
    if (!due) return { text: '—', cls: '' };
    var ms = due.getTime() - Date.now();
    var abs = Math.abs(ms);
    var h = Math.floor(abs / 3600000), mi = Math.floor((abs % 3600000) / 60000);
    var text = ms < 0 ? ('已超时 ' + h + ' 小时') : (h > 0 ? ('剩余 ' + h + ' 小时 ' + mi + ' 分') : ('剩余 ' + mi + ' 分'));
    var cls = ms < 0 ? 'qcc-cd-over' : (ms <= 7200000 ? 'qcc-cd-warn' : '');
    return { text: text, cls: cls };
  };

  QCC.panel = function (title, body, extra) {
    return '<div class="panel"><div class="panel-header"><span>' + E(title) + '</span>' +
      (extra || '') + '</div><div class="panel-body">' + body + '</div></div>';
  };

  QCC.empty = function (text) {
    return '<div class="qcc-empty">' + E(text || '暂无数据') + '</div>';
  };

  QCC.alert = function (text, kind) {
    return '<div class="qcc-alert' + (kind ? ' qcc-alert-' + kind : '') + '">' + E(text) + '</div>';
  };

  /* 状态色图例（9.1）：只在这里定义一次 */
  QCC.legend = function () {
    var items = [
      ['待处理 / 待分配 / 待审', 'badge-neutral'],
      ['进行中 / 处理中', 'badge-info'],
      ['已升级 / 高风险 / 预警', 'badge-danger'],
      ['重要 / 中风险', 'badge-orange'],
      ['已完成 / 已通过 / 已归档', 'badge-success']
    ];
    return '<div class="qcc-legend">' + items.map(function (it) {
      return '<span>' + QCC.badge(it[0], it[1]) + '</span>';
    }).join('') + '</div>';
  };

  /* 竖向时间线（9.2）：最新在上，节点图标按类型区分 */
  QCC.TL_ICON = {
    '创建': '●', '分配': '◐', '转派': '⇄', '升级': '▲', '提交修正': '✎',
    '验证通过': '✓', '验证不通过': '✕', '关闭': '■', '恢复': '↺',
    /* 来源同步与转派申请链路 */
    '源数据已修复': '✓', '重新打开': '↺',
    '申请转派': '⇄', '转派申请通过': '✓', '转派申请驳回': '✕', '转派申请撤回': '↺',
    /* 延期申请与休假交接 */
    '申请延期': '⏱', '延期批准': '✓', '延期驳回': '✕', '延期申请撤回': '↺', '休假交接': '⇄'
  };
  QCC.timeline = function (nodes) {
    if (!nodes || !nodes.length) return QCC.empty('暂无流转记录');
    var list = nodes.slice().sort(function (a, b) { return a.t < b.t ? 1 : -1; });
    return '<div class="qcc-timeline">' + list.map(function (n, i) {
      var icon = QCC.TL_ICON[n.type] || '•';
      var tone = n.type === '升级' || n.type === '验证不通过' || n.type === '转派申请驳回' || n.type === '重新打开' || n.type === '延期驳回' ? ' danger'
        : n.type === '验证通过' || n.type === '源数据已修复' || n.type === '转派申请通过' || n.type === '延期批准' ? ' success'
        : n.type === '分配' || n.type === '转派' || n.type === '申请转派' || n.type === '休假交接' ? ' info' : '';
      return '<div class="qcc-tl-item' + (i === 0 ? ' is-latest' : '') + '">' +
        '<span class="qcc-tl-dot' + tone + '">' + icon + '</span>' +
        '<div class="qcc-tl-body">' +
          '<div class="qcc-tl-head"><b>' + E(n.type) + '</b><span class="qcc-tl-time">' + E(n.t) + '</span></div>' +
          (n.note ? '<div class="qcc-tl-note">' + E(n.note) + '</div>' : '') +
          '<div class="qcc-tl-meta">操作人：' + E(n.by || '—') + '</div>' +
        '</div></div>';
    }).join('') + '</div>';
  };

  /* Diff 对比（9.3）：结构化字段用双栏，单值字段用删除线 */
  QCC.diffValue = function (before, after) {
    var same = String(before == null ? '' : before) === String(after == null ? '' : after);
    if (same) return '<span class="qcc-diff-same">' + E(before) + '</span>';
    return '<span class="qcc-diff-old">' + E(before) + '</span>' +
      '<span class="qcc-diff-arrow">→</span>' +
      '<span class="qcc-diff-new">' + E(after) + '</span>';
  };
  QCC.diffRows = function (rows) {
    /* rows: [{label, before, after}] */
    return '<table class="qcc-diff-table"><thead><tr><th>字段</th><th>修正前</th><th>修正后</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var changed = String(r.before == null ? '' : r.before) !== String(r.after == null ? '' : r.after);
        return '<tr' + (changed ? ' class="is-changed"' : '') + '>' +
          '<td>' + E(r.label) + '</td>' +
          '<td>' + (changed ? '<del>' + E(r.before) + '</del>' : E(r.before)) + '</td>' +
          '<td>' + (changed ? '<ins>' + E(r.after) + '</ins>' : E(r.after)) + '</td></tr>';
      }).join('') + '</tbody></table>';
  };
  /* 双栏并排对比（画像版本 P10 用），差异行整行高亮 */
  QCC.diffColumns = function (leftTitle, rightTitle, rows) {
    return '<div class="qcc-diff-cols"><table class="qcc-diff-table"><thead><tr>' +
      '<th class="qcc-diff-label">字段</th><th>' + E(leftTitle) + '</th><th>' + E(rightTitle) + '</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var changed = String(r.left == null ? '' : r.left) !== String(r.right == null ? '' : r.right);
        return '<tr' + (changed ? ' class="is-changed"' : '') + '>' +
          '<td class="qcc-diff-label">' + E(r.label) + '</td>' +
          '<td>' + E(r.left) + '</td><td>' + E(r.right) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  };

  /* 表单行：必填统一加红星（9.6） */
  QCC.field = function (opts) {
    var id = opts.id, label = opts.label, type = opts.type || 'text';
    var val = opts.value == null ? '' : opts.value;
    var req = opts.required ? '<span class="qcc-req">*</span>' : '';
    var hint = opts.hint ? '<div class="qcc-hint">' + E(opts.hint) + '</div>' : '';
    var ctl;
    if (type === 'select') {
      ctl = '<select id="' + E(id) + '"' + (opts.onchange ? ' onchange="' + opts.onchange + '"' : '') + '>' +
        (opts.placeholder ? '<option value="">' + E(opts.placeholder) + '</option>' : '') +
        (opts.options || []).map(function (o) {
          var v = typeof o === 'object' ? o.value : o;
          var t = typeof o === 'object' ? o.label : o;
          return '<option value="' + E(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + E(t) + '</option>';
        }).join('') + '</select>';
    } else if (type === 'textarea') {
      ctl = '<textarea id="' + E(id) + '" placeholder="' + E(opts.placeholder || '') + '"' +
        (opts.oninput ? ' oninput="' + opts.oninput + '"' : '') + '>' + E(val) + '</textarea>';
    } else if (type === 'radio') {
      ctl = '<div class="qcc-radio-group">' + (opts.options || []).map(function (o) {
        var v = typeof o === 'object' ? o.value : o;
        var t = typeof o === 'object' ? o.label : o;
        return '<label class="qcc-radio"><input type="radio" name="' + E(id) + '" value="' + E(v) + '"' +
          (String(v) === String(val) ? ' checked' : '') +
          (opts.onchange ? ' onchange="' + opts.onchange + '"' : '') + '>' + E(t) + '</label>';
      }).join('') + '</div>';
    } else {
      ctl = '<input id="' + E(id) + '" type="' + E(type) + '" value="' + E(val) + '" placeholder="' + E(opts.placeholder || '') + '"' +
        (opts.oninput ? ' oninput="' + opts.oninput + '"' : '') + '>';
    }
    return '<div class="form-group qcc-field' + (opts.wide ? ' qcc-field-wide' : '') + '" data-field="' + E(id) + '">' +
      '<label for="' + E(id) + '">' + req + E(label) + '</label>' + ctl + hint +
      '<div class="field-error"></div></div>';
  };

  /* 多选下拉（状态/严重程度等筛选，9.5）：用 details/summary，免弹层管理 */
  QCC.multiSelect = function (id, label, options, selected, onchange) {
    selected = selected || [];
    var txt = selected.length ? (selected.length === options.length ? '全部' : selected.join('、')) : '全部';
    return '<details class="qcc-ms" id="' + E(id) + '"><summary><span>' + E(label) + '：' + E(txt) + '</span></summary>' +
      '<div class="qcc-ms-pop">' +
      '<label class="qcc-ms-all"><input type="checkbox" value="__all__"' + (selected.length === 0 || selected.length === options.length ? ' checked' : '') + ' onchange="' + onchange + '">全部</label>' +
      options.map(function (o) {
        return '<label class="qcc-ms-item"><input type="checkbox" value="' + E(o) + '"' +
          (selected.indexOf(o) >= 0 ? ' checked' : '') + ' onchange="' + onchange + '">' + E(o) + '</label>';
      }).join('') + '</div></details>';
  };
  /* 读取多选值：__all__ 被勾选时返回 []（=全部） */
  QCC.multiValue = function (id) {
    var box = document.getElementById(id);
    if (!box) return [];
    var all = box.querySelector('input[value="__all__"]');
    if (all && all.checked) return [];
    var vals = [];
    box.querySelectorAll('.qcc-ms-item input:checked').forEach(function (c) { vals.push(c.value); });
    return vals;
  };
  QCC.multiSync = function (id, onchange) {
    var box = document.getElementById(id);
    if (!box) return;
    var all = box.querySelector('input[value="__all__"]');
    var items = Array.prototype.slice.call(box.querySelectorAll('.qcc-ms-item input'));
    var checked = items.filter(function (i) { return i.checked; });
    if (all) all.checked = checked.length === 0 || checked.length === items.length;
    var txt = checked.length === 0 || checked.length === items.length ? '全部' : checked.map(function (i) { return i.value; }).join('、');
    var span = box.querySelector('summary span');
    if (span) span.innerHTML = E(span.getAttribute('data-label') || span.textContent.split('：')[0]) + '：' + E(txt);
    if (onchange) onchange();
  };

  /* 筛选器条（9.5）：横向排列，超过 5 项收起 */
  QCC.filterBar = function (fields, opts) {
    opts = opts || {};
    var visible = fields.filter(function (f) { return !f.hidden; });
    var primary = visible.slice(0, 5);
    var more = visible.slice(5);
    function cell(f) {
      return '<div class="form-group' + (f.wide ? ' wide' : '') + '">' +
        (f.type === 'multi' ? QCC.multiSelect(f.id, f.label, f.options, f.value, f.onchange)
          : '<label>' + E(f.label) + '</label>' + (f.type === 'select'
            ? '<select id="' + E(f.id) + '" onchange="' + (f.onchange || '') + '">' +
              '<option value="">全部</option>' +
              (f.options || []).map(function (o) {
                var v = typeof o === 'object' ? o.value : o;
                var t = typeof o === 'object' ? o.label : o;
                return '<option value="' + E(v) + '"' + (String(v) === String(f.value) ? ' selected' : '') + '>' + E(t) + '</option>';
              }).join('') + '</select>'
            : '<input id="' + E(f.id) + '" type="' + E(f.type || 'text') + '" value="' + E(f.value || '') + '"' +
              (f.placeholder ? ' placeholder="' + E(f.placeholder) + '"' : '') +
              (f.onchange ? ' onchange="' + f.onchange + '"' : '') + '>')) + '</div>';
    }
    var html = primary.map(cell).join('');
    if (more.length) {
      html += '<details class="qcc-more-filter"><summary>更多筛选</summary><div class="qcc-more-pop">' +
        more.map(cell).join('') + '</div></details>';
    }
    if (opts.actions) html += '<div class="sp-filter-actions">' + opts.actions + '</div>';
    return '<div class="filter-bar qcc-filter">' + html + '</div>';
  };

  /* 页内页签（详情页里的 修正记录/流转时间线 等） */
  QCC.tabs = function (items, active, handler) {
    return '<div class="qcc-tabs">' + items.map(function (it) {
      return '<button type="button" class="qcc-tab' + (it.key === active ? ' active' : '') +
        '" data-qcc="' + E(handler) + '" data-arg="' + E(it.key) + '">' + E(it.label) +
        (it.count != null ? '<span class="qcc-tab-count">' + it.count + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  };

  /* ---------------- 弹窗 / 确认 ---------------- */
  QCC.modal = function (opts) {
    var mask = document.createElement('div');
    mask.className = 'qcc-mask';
    var box = document.createElement('div');
    box.className = 'qcc-modal' + (opts.wide ? ' is-wide' : '');
    box.setAttribute('role', 'dialog');
    box.innerHTML =
      '<div class="qcc-modal-head"><div class="qcc-modal-title">' + E(opts.title || '') + '</div>' +
      '<button type="button" class="qcc-modal-x" data-qcc-close aria-label="关闭">×</button></div>' +
      '<div class="qcc-modal-body">' + (opts.body || '') + '</div>' +
      (opts.foot ? '<div class="qcc-modal-foot">' + opts.foot + '</div>' : '');
    mask.appendChild(box);
    mask.addEventListener('click', function (e) {
      if (e.target === mask || (e.target.closest && e.target.closest('[data-qcc-close]'))) close();
    });
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    function close() {
      document.removeEventListener('keydown', onKey);
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      if (opts.onClose) opts.onClose();
    }
    (document.getElementById('pageContainer') || document.body).appendChild(mask);
    if (opts.onMount) opts.onMount(box, close);
    return { el: box, close: close };
  };

  QCC.confirm = function (opts) {
    var foot = '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
      '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-qcc="__confirm__">' +
      E(opts.okText || '确认') + '</button>';
    var m = QCC.modal({ title: opts.title || '确认操作', body: '<div class="qcc-confirm-body">' + (opts.body || '') + '</div>', foot: foot });
    m.el.querySelector('[data-qcc="__confirm__"]').addEventListener('click', function () {
      var keep = opts.onOk ? opts.onOk() : null;
      if (keep === false) return;
      m.close();
    });
    return m;
  };

  /* 抽屉（详情页修正记录等，避免与主弹窗叠层） */
  QCC.drawer = function (opts) {
    var mask = document.createElement('div');
    mask.className = 'qcc-mask qcc-mask-right';
    var box = document.createElement('div');
    box.className = 'qcc-drawer';
    box.innerHTML = '<div class="qcc-modal-head"><div class="qcc-modal-title">' + E(opts.title || '') + '</div>' +
      '<button type="button" class="qcc-modal-x" data-qcc-close aria-label="关闭">×</button></div>' +
      '<div class="qcc-drawer-body">' + (opts.body || '') + '</div>' +
      (opts.foot ? '<div class="qcc-modal-foot">' + opts.foot + '</div>' : '');
    mask.appendChild(box);
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); if (opts.onClose) opts.onClose(); }
    mask.addEventListener('click', function (e) {
      if (e.target === mask || (e.target.closest && e.target.closest('[data-qcc-close]'))) close();
    });
    (document.getElementById('pageContainer') || document.body).appendChild(mask);
    if (opts.onMount) opts.onMount(box, close);
    return { el: box, close: close };
  };

  /* ---------------- 页面外壳 ---------------- */
  QCC.page = function (opts) {
    var roleSel = '<select class="qcc-rolebar" id="qccRoleSwitch" onchange="QCC.onRoleChange(this.value)" title="原型演示：切换角色查看按钮与数据范围">' +
      Object.keys(QCC.ROLES).map(function (k) {
        return '<option value="' + k + '"' + (QCC.role() === k ? ' selected' : '') + '>' +
          E(QCC.ROLES[k].label) + '</option>';
      }).join('') + '</select>';
    return '<div class="qcc-page" data-page="' + E(opts.id || '') + '">' +
      '<div class="qcc-head"><div class="qcc-head-main">' +
      '<div class="qcc-head-title">' + E(opts.title || '') + '</div>' +
      (opts.sub ? '<div class="qcc-head-sub">' + E(opts.sub) + '</div>' : '') +
      '</div><div class="qcc-head-actions">' + (opts.actions || '') + roleSel + '</div></div>' +
      (opts.tabs || '') +
      '<div class="qcc-body">' + (opts.body || '') + '</div></div>';
  };

  QCC.onRoleChange = function (k) {
    QCC.setRole(k);
    QCC.toast('已切换为「' + QCC.ROLES[k].label + '」（演示）');
    QCC.rerender();
  };

  /* ---------------- 路由 ---------------- */
  QCC.routes = {};
  QCC.prefixRoutes = [];
  window.qccPageIds = [];
  window.qccPagePrefixes = [];

  QCC.register = function (id, fn) {
    QCC.routes[id] = fn;
    if (window.qccPageIds.indexOf(id) < 0) window.qccPageIds.push(id);
  };
  QCC.registerPrefix = function (prefix, fn) {
    QCC.prefixRoutes.push({ prefix: prefix, fn: fn });
    if (window.qccPagePrefixes.indexOf(prefix) < 0) window.qccPagePrefixes.push(prefix);
  };

  QCC.renderPage = function (id) {
    QCC.reload();
    QCC.sweepOverdue();
    if (QCC.routes[id]) return QCC.routes[id]();
    for (var i = 0; i < QCC.prefixRoutes.length; i++) {
      if (String(id).indexOf(QCC.prefixRoutes[i].prefix) === 0) return QCC.prefixRoutes[i].fn(id);
    }
    return QCC.page({ id: id, title: '数据质控中心', body: QCC.empty('页面开发中') });
  };

  /* 重新渲染当前页（筛选/状态变更后由各模块调用） */
  QCC.rerender = function () {
    var id = QCC.currentPageId;
    if (!id) return;
    var host = document.getElementById('pageContainer');
    if (!host) return;
    host.innerHTML = QCC.renderPage(id);
    var mc = document.getElementById('mainContent');
    if (mc) mc.scrollTop = 0;
    QCC.syncBell();
  };

  /* ---------------- 顶栏铃铛 ----------------
     未读数来自通知数据层。铃铛只在质控中心的页面出现——
     登记 / 随访等模块没有这套通知，显示一个恒为 0 的铃铛是噪声。 */
  /* 铃铛与待办共用一个「当前责任人」：切换责任人后未读数与面板都跟着变 */
  QCC.bellOwner = function () {
    return QCC.inboxOwner();
  };

  QCC.syncBell = function () {
    var bell = document.getElementById('qccBell');
    if (!bell) return;
    /* 判定依据：侧栏 active 菜单。navigateTo 不写 hash，currentPageId 只在质控页更新，
       两者都会在离开后保留旧值；active 菜单是 setActiveMenu 每次都刷的，最可靠。
       注意只读不写 currentPageId——隐藏详情页（qcc-event|id）的菜单高亮在父级，
       写回会把 rerender 的目标页顶掉。 */
    var act = document.querySelector('.menu-item.active');
    var id = act ? String(act.getAttribute('data-id') || '') : String(QCC.currentPageId || '');
    var inQcc = id.indexOf('qcc-') === 0;
    /* 显式 inline-flex / none：置空会退回到 .qcc-bell 的 CSS 规则，隐藏不生效 */
    bell.style.display = inQcc ? 'inline-flex' : 'none';
    if (!inQcc) { var panel0 = document.getElementById('qccBellPanel'); if (panel0) panel0.style.display = 'none'; return; }
    var n = QCC.unreadCount(QCC.bellOwner ? QCC.bellOwner() : '');
    var badge = document.getElementById('qccBellBadge');
    if (badge) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.style.display = n ? '' : 'none';
    }
  };

  window.qccBellToggle = function () {
    var panel = document.getElementById('qccBellPanel');
    if (!panel) return;
    var open = panel.style.display !== 'none';
    if (open) { panel.style.display = 'none'; return; }
    var owner = QCC.bellOwner ? QCC.bellOwner() : '';
    var list = QCC.notificationsFor(owner).slice(0, 8);
    panel.innerHTML =
      '<div class="qcc-bell-hd"><b>质控通知</b>' +
        (QCC.unreadCount(owner) ? '<button type="button" class="qcc-bell-readall" onclick="qccBellReadAll()">全部已读</button>' : '') +
      '</div>' +
      (list.length ? list.map(function (n) {
        /* 摘要通知带涵盖的事件分布，放在标题后面；完整内容放在悬停提示里 */
        var digest = n.eventIds ? '（' + n.summary + '）' : '';
        return '<div class="qcc-bell-item' + (n.read ? '' : ' is-unread') + '" title="' +
            QCC.E(n.title + digest + (n.note ? ' ｜ ' + n.note : '')) + '" onclick="qccBellOpen(\'' + n.id + '\')">' +
          '<span class="qcc-bell-kind">' + QCC.E(QCC.NOTIFY_KIND[n.kind] || n.kind) + '</span>' +
          '<span class="qcc-bell-t">' + QCC.E(QCC.noticeBody(n) + digest) + '</span>' +
          '<span class="qcc-bell-time">' + QCC.E(n.at) + '</span>' +
        '</div>';
      }).join('') : '<div class="qcc-bell-empty">暂无未读通知</div>') +
      '<div class="qcc-bell-ft" onclick="qccBellGoTodo()">查看我的待办 ›</div>';
    panel.style.display = '';
  };
  window.qccBellReadAll = function () {
    QCC.markAllRead(QCC.bellOwner ? QCC.bellOwner() : '');
    QCC.syncBell();
    document.getElementById('qccBellPanel').style.display = 'none';
    QCC.toast('已全部标为已读');
    QCC.rerender();
  };
  window.qccBellOpen = function (id) {
    var n = (QCC.db.notifications || []).filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    QCC.markRead([n.id]);
    document.getElementById('qccBellPanel').style.display = 'none';
    if (n.eventId && typeof window.navigateTo === 'function') window.navigateTo('qcc-event|' + n.eventId);
    /* 摘要通知涵盖多条事件，没有单一去向：回到待办，由那边筛出这一类 */
    else if (n.eventIds && typeof window.navigateTo === 'function') window.navigateTo('qcc-todo');
    else QCC.rerender();
  };
  window.qccBellGoTodo = function () {
    document.getElementById('qccBellPanel').style.display = 'none';
    if (typeof window.navigateTo === 'function') window.navigateTo('qcc-todo');
  };
  document.addEventListener('click', function (ev) {
    var host = document.getElementById('qccBell');
    var panel = document.getElementById('qccBellPanel');
    if (!host || !panel || panel.style.display === 'none') return;
    if (!host.contains(ev.target)) panel.style.display = 'none';
  });

  /* 隐藏页的面包屑 / 菜单高亮映射 */
  QCC.CRUMB = {
    'qcc-event|': { menuId: 'qcc-events', label: '偏差事件详情' },
    'qcc-kb|': { menuId: 'qcc-logs', label: '知识条目详情' },
    'qcc-version|': { menuId: 'qcc-versions', label: '画像版本详情' },
    /* 模块六~七的隐藏页：不占菜单，面包屑挂在各自的父级菜单下。
       注意 P17 的「版本历史」是弹窗、不是页面，因此没有 qcc-rule| 前缀。 */
    'qcc-compare|': { menuId: 'qcc-rules', label: '量化分析对比' },
    'qcc-archived|': { menuId: 'qcc-archives', label: '归档详情' }
  };
  QCC.crumbOf = function (id) {
    for (var p in QCC.CRUMB) {
      if (String(id).indexOf(p) === 0) return QCC.CRUMB[p];
    }
    return null;
  };

  /* ---------------- 全局委托 ---------------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-qcc]') : null;
    if (!el) return;
    var action = el.getAttribute('data-qcc');
    if (!action || action === '__confirm__') return;
    var arg = el.getAttribute('data-arg') || '';
    var handler = QCC.actions && QCC.actions[action];
    if (typeof handler === 'function') {
      ev.preventDefault();
      handler(arg, el, ev);
    }
  }, false);

  QCC.actions = {};

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '.qcc-page{display:flex;flex-direction:column;gap:0}',
    '.qcc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:16px}',
    '.qcc-head-main{min-width:0}',
    '.qcc-head-title{font-size:18px;font-weight:600;color:var(--color-text-title);line-height:1.3}',
    '.qcc-head-sub{font-size:12.5px;color:var(--color-text-muted);margin-top:5px;line-height:1.6;max-width:820px}',
    '.qcc-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto;flex-wrap:wrap;justify-content:flex-end}',
    '.qcc-rolebar{height:32px;padding:0 8px;border:1px solid var(--border);border-radius:4px;background:#fff;color:#475569;font-size:12.5px}',
    /* 页签 */
    '.qcc-tabs{display:flex;gap:2px;border-bottom:2px solid var(--border);margin-bottom:16px;overflow-x:auto}',
    '.qcc-tab{height:38px;padding:0 14px;border:0;background:none;color:#64748b;font-size:13.5px;font-weight:500;cursor:pointer;position:relative;white-space:nowrap}',
    '.qcc-tab:hover{color:var(--primary)}',
    '.qcc-tab.active{color:var(--primary);font-weight:600}',
    '.qcc-tab.active:after{content:"";position:absolute;left:10px;right:10px;bottom:-2px;height:2px;background:var(--primary)}',
    '.qcc-tab-count{display:inline-block;margin-left:6px;min-width:18px;height:18px;line-height:18px;padding:0 5px;border-radius:9px;background:#eef2f7;color:#64748b;font-size:11px;font-weight:600;text-align:center}',
    '.qcc-tab.active .qcc-tab-count{background:var(--primary-soft);color:var(--primary)}',
    /* 筛选器 */
    '.qcc-filter .form-group{width:180px}',
    '.qcc-filter .form-group.wide{width:240px}',
    '.qcc-ms{position:relative;min-width:160px}',
    '.qcc-ms>summary{list-style:none;height:36px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 10px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:13px;color:#1f2937;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.qcc-ms>summary::-webkit-details-marker{display:none}',
    '.qcc-ms>summary:after{content:"▾";color:#94a3b8;font-size:11px}',
    '.qcc-ms[open]>summary{border-color:var(--primary)}',
    '.qcc-ms-pop{position:absolute;z-index:45;top:calc(100% + 4px);left:0;min-width:100%;max-height:260px;overflow:auto;background:#fff;border:1px solid var(--border);border-radius:6px;box-shadow:0 8px 24px rgba(15,23,42,.16);padding:6px}',
    '.qcc-ms-all,.qcc-ms-item{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:4px;font-size:13px;color:#334155;cursor:pointer;white-space:nowrap}',
    '.qcc-ms-all:hover,.qcc-ms-item:hover{background:var(--primary-soft)}',
    '.qcc-ms-all{border-bottom:1px solid var(--border);margin-bottom:4px;padding-bottom:8px;font-weight:600}',
    '.qcc-more-filter{position:relative}',
    '.qcc-more-filter>summary{list-style:none;height:36px;display:flex;align-items:center;gap:6px;padding:0 12px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:13px;color:#475569;cursor:pointer}',
    '.qcc-more-filter>summary::-webkit-details-marker{display:none}',
    '.qcc-more-pop{position:absolute;z-index:44;top:calc(100% + 4px);right:0;min-width:420px;background:#fff;border:1px solid var(--border);border-radius:6px;box-shadow:0 8px 24px rgba(15,23,42,.16);padding:12px;display:flex;flex-wrap:wrap;gap:12px}',
    /* 状态 / 倒计时 */
    '.qcc-status-badge{gap:4px}',
    '.qcc-cd-warn{color:#8a6100;font-weight:600}',
    '.qcc-cd-over{color:#b42335;font-weight:600}',
    /* 空态 / 提示条 */
    '.qcc-empty{padding:34px 0;text-align:center;color:var(--color-text-muted);font-size:13px}',
    '.qcc-alert{padding:10px 14px;border:1px solid #f2cf73;border-left:4px solid #f4b400;border-radius:6px;background:#fff8e6;color:#594414;font-size:13px;line-height:1.7;margin-bottom:14px}',
    '.qcc-alert-danger{border-color:#f3b4bd;border-left-color:#dc3545;background:#fde7ea;color:#842029}',
    '.qcc-alert-info{border-color:#b6d4fe;border-left-color:#3b82f6;background:#eff6ff;color:#1e3a8a}',
    '.qcc-legend{display:flex;flex-wrap:wrap;gap:8px 14px;padding:10px 0 0;font-size:12px}',
    /* 时间线 */
    '.qcc-timeline{position:relative;padding-left:4px}',
    '.qcc-tl-item{position:relative;display:flex;gap:12px;padding-bottom:18px}',
    '.qcc-tl-item:not(:last-child):before{content:"";position:absolute;left:11px;top:24px;bottom:0;width:1px;background:var(--border)}',
    '.qcc-tl-dot{flex:0 0 24px;width:24px;height:24px;border-radius:50%;background:#eef2f7;color:#64748b;display:flex;align-items:center;justify-content:center;font-size:11px;z-index:1}',
    '.qcc-tl-dot.info{background:#e8f1ff;color:#2563eb}',
    '.qcc-tl-dot.success{background:#e8f5e9;color:#2e7d32}',
    '.qcc-tl-dot.danger{background:#fde7ea;color:#b42335}',
    '.qcc-tl-item.is-latest .qcc-tl-dot{box-shadow:0 0 0 3px rgba(61,90,128,.14)}',
    '.qcc-tl-body{min-width:0;flex:1;padding-top:1px}',
    '.qcc-tl-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}',
    '.qcc-tl-head b{font-size:13.5px;color:var(--color-text-title)}',
    '.qcc-tl-time{font-size:12px;color:var(--color-text-muted);font-family:var(--font-num,monospace)}',
    '.qcc-tl-note{font-size:13px;color:var(--color-text-body);margin-top:3px;line-height:1.6;white-space:pre-wrap}',
    '.qcc-tl-meta{font-size:12px;color:var(--color-text-muted);margin-top:3px}',
    /* Diff */
    '.qcc-diff-table{width:100%;border-collapse:collapse;font-size:13px}',
    '.qcc-diff-table th{height:38px;text-align:left;padding:0 12px;background:#f8fafc;color:#5b6673;border-bottom:1px solid var(--border);font-weight:600;white-space:nowrap}',
    '.qcc-diff-table td{height:38px;padding:6px 12px;border-bottom:1px solid var(--border);vertical-align:top;line-height:1.5}',
    '.qcc-diff-table tr.is-changed td{background:#fffbeb}',
    '.qcc-diff-table del{color:#b42335;text-decoration:line-through;text-decoration-color:#e08e99}',
    '.qcc-diff-table ins{color:#2e7d32;text-decoration:none;font-weight:600}',
    '.qcc-diff-old{color:#b42335}',
    '.qcc-diff-new{color:#2e7d32;font-weight:600}',
    '.qcc-diff-arrow{color:#94a3b8;margin:0 8px}',
    '.qcc-diff-same{color:var(--color-text-body)}',
    '.qcc-diff-cols{overflow:auto;border:1px solid var(--border);border-radius:6px}',
    '.qcc-diff-cols .qcc-diff-label{position:sticky;left:0;background:#fff;z-index:1;min-width:120px;color:#64748b}',
    '.qcc-diff-cols tr.is-changed .qcc-diff-label{background:#fff7dd}',
    /* 表单 */
    '.qcc-field-wide{grid-column:1/-1}',
    '.qcc-req{color:var(--danger);margin-right:2px}',
    '.qcc-hint{font-size:11.5px;color:var(--color-text-muted);margin-top:2px}',
    '.qcc-radio-group{display:flex;gap:16px;flex-wrap:wrap;padding-top:8px}',
    '.qcc-radio{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#334155;cursor:pointer}',
    '.qcc-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}',
    '.qcc-form-grid .qcc-field-wide{grid-column:1/-1}',
    '.qcc-form-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}',
    /* 弹窗 */
    '.qcc-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px}',
    '.qcc-mask-right{align-items:stretch;justify-content:flex-end;padding:0}',
    '.qcc-modal{background:var(--surface);border-radius:12px;width:min(720px,100%);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(15,23,42,.3)}',
    '.qcc-modal.is-wide{width:min(1040px,100%)}',
    '.qcc-modal-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--border);flex:0 0 auto}',
    '.qcc-modal-title{font-size:16px;font-weight:700;color:var(--color-text-title)}',
    '.qcc-modal-x{width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted);cursor:pointer;font-size:20px;line-height:1}',
    '.qcc-modal-x:hover{background:#f1f5f9}',
    '.qcc-modal-body{padding:16px 18px;overflow:auto;flex:1 1 auto}',
    '.qcc-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border);flex:0 0 auto}',
    '.qcc-confirm-body{font-size:13.5px;line-height:1.8;color:var(--color-text-body)}',
    '.qcc-drawer{background:var(--surface);width:min(640px,100%);height:100%;display:flex;flex-direction:column;box-shadow:-16px 0 40px rgba(15,23,42,.2)}',
    '.qcc-drawer-body{padding:16px 18px;overflow:auto;flex:1 1 auto}',
    /* 卡片列表（知识库） */
    '.qcc-card-list{display:flex;flex-direction:column;gap:10px}',
    '.qcc-card{border:1px solid var(--border);border-radius:8px;background:#fff;padding:14px 16px;cursor:pointer;transition:border-color var(--dur-fast) var(--ease-in-out),box-shadow var(--dur-fast)}',
    '.qcc-card:hover{border-color:var(--primary);box-shadow:0 2px 10px rgba(61,90,128,.1)}',
    '.qcc-card-title{font-size:14px;font-weight:600;color:var(--color-text-title)}',
    '.qcc-card-meta{font-size:12px;color:var(--color-text-muted);margin-top:4px;display:flex;gap:12px;flex-wrap:wrap}',
    '.qcc-card-sum{font-size:13px;color:var(--color-text-body);margin-top:8px;line-height:1.7;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
    '.qcc-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:11px;background:#eef2f7;color:#475569;font-size:11.5px;margin-right:6px}',
    '.qcc-tag.is-active{background:var(--primary-soft);color:var(--primary-strong);font-weight:600}',
    '.qcc-tagbar{display:flex;flex-wrap:wrap;gap:6px;padding:10px 0 14px}',
    '.qcc-tagbar .qcc-tag{cursor:pointer;margin-right:0}',
    /* 指标卡（克制版，不做彩色大数字） */
    '.qcc-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}',
    '.qcc-kpi{border:1px solid var(--border);border-radius:8px;background:#fff;padding:14px 16px}',
    '.qcc-kpi-label{font-size:12.5px;color:#64748b}',
    '.qcc-kpi-value{font-size:22px;font-weight:700;color:var(--color-text-title);margin-top:4px;font-family:var(--font-num,inherit)}',
    '.qcc-kpi-sub{font-size:11.5px;color:var(--color-text-muted);margin-top:3px}',
    /* 列表内的严重程度行标记 */
    '.qcc-row-high td:first-child{box-shadow:inset 3px 0 0 #dc3545}',
    '.qcc-unread-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#dc3545;margin-right:6px;vertical-align:middle}',
    /* 顶栏铃铛：仅在质控中心页面显示 */
    '.qcc-bell{position:relative;display:inline-flex;align-items:center}',
    '.qcc-bell-btn{position:relative;background:transparent;border:0;cursor:pointer;font-size:17px;padding:4px 6px;color:#fff;line-height:1}',
    '.qcc-bell-badge{position:absolute;top:-2px;right:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;' +
      'background:#dc3545;color:#fff;font-size:10.5px;font-weight:600;line-height:16px;text-align:center}',
    '.qcc-bell-panel{position:absolute;right:0;top:34px;width:420px;max-height:440px;overflow:auto;' +
      'background:#fff;border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(15,23,42,.15);z-index:100}',
    '.qcc-bell-hd{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;' +
      'border-bottom:1px solid var(--border);color:var(--color-text-title);font-size:13px}',
    '.qcc-bell-readall{background:none;border:0;color:var(--primary);cursor:pointer;font-size:12px}',
    '.qcc-bell-item{display:flex;align-items:center;gap:8px;padding:9px 14px;border-bottom:1px solid #f1f4f8;' +
      'cursor:pointer;font-size:12.5px;color:var(--color-text-body)}',
    '.qcc-bell-item:hover{background:#f6f9fd}',
    '.qcc-bell-item.is-unread{background:#fffaf5}',
    '.qcc-bell-item.is-unread .qcc-bell-t{font-weight:600;color:var(--color-text-title)}',
    '.qcc-bell-kind{flex:0 0 auto;padding:1px 6px;border-radius:8px;background:var(--primary-soft);color:var(--primary);font-size:11px}',
    '.qcc-bell-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qcc-bell-time{flex:0 0 auto;font-size:11px;color:var(--color-text-muted);font-family:var(--font-num,monospace)}',
    '.qcc-bell-empty{padding:20px;text-align:center;color:var(--color-text-muted);font-size:12.5px}',
    '.qcc-bell-ft{padding:10px;text-align:center;border-top:1px solid var(--border);color:var(--primary);' +
      'cursor:pointer;font-size:12.5px}',

    '.qcc-op-link{color:var(--primary);cursor:pointer;text-decoration:none;font-weight:500}',
    '.qcc-op-link:hover{text-decoration:underline}',
    '.qcc-muted{color:var(--color-text-muted)}',
    '.qcc-nowrap{white-space:nowrap}',
    '.qcc-mono{font-family:var(--font-num,monospace)}',
    '@media(max-width:1100px){.qcc-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.qcc-form-grid{grid-template-columns:1fr}.qcc-head{flex-direction:column}.qcc-head-actions{justify-content:flex-start}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qcc-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ---------------- 面包屑 / 菜单高亮 包装 ---------------- */
  if (typeof window.updateBreadcrumb === 'function') {
    var origCrumb = window.updateBreadcrumb;
    window.updateBreadcrumb = function (id, extra) {
      var c = QCC.crumbOf(id);
      if (c) return origCrumb(c.menuId, extra || c.label);
      return origCrumb(id, extra);
    };
  }
  if (typeof window.setActiveMenu === 'function') {
    var origActive = window.setActiveMenu;
    window.setActiveMenu = function (id) {
      var c = QCC.crumbOf(id);
      return origActive(c ? c.menuId : id);
    };
  }

  /* ---------------- 初始化 ---------------- */
  QCC.reload();

  window.renderQCCPage = function (id) {
    QCC.currentPageId = id;
    var html = QCC.renderPage(id);
    /* 渲染后同步一次铃铛未读数（直接 navigateTo 不经过 rerender 的路径） */
    if (typeof QCC.syncBell === 'function') setTimeout(QCC.syncBell, 0);
    return html;
  };
  /* 非 qcc 页不经过 renderQCCPage：监听一次全局渲染，离开质控中心时把铃铛收起来。
     判定用侧栏 active 菜单的 data-id——navigateTo 不写 hash，地址栏不可靠。 */
  (function () {
    var host = document.getElementById('pageContainer');
    if (!host || typeof MutationObserver === 'undefined') return;
    var tid = null;
    new MutationObserver(function () {
      if (tid) return;
      tid = setTimeout(function () {
        tid = null;
        if (typeof QCC.syncBell === 'function') QCC.syncBell();
      }, 50);
    }).observe(host, { childList: true });
  })();
  window.QCC = QCC;

  if (typeof console !== 'undefined') console.log('[qc-center] ' + QCC.BUILD + ' loaded');
})();
