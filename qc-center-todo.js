/* ============================================================================
 * qc-center-todo.js — 数据质控中心 · 统一待办中心
 *
 * 解决的问题：四类待办分在四个页面，各自有归属口径与状态词，用户在四个地方
 * 反复切页才能知道「今天要处理什么」。本模块把它们归一到一张清单：
 *
 *   A 偏差事件      QCC.db.events    处理中 / 已升级 且 ownerId = 当前责任人
 *   B 画像核验      画像采集核验规则命中，且尚未在画像里核对
 *   C 多轮质控任务  QCC.db.rounds    待分配 / 处理中 / 已升级
 *   D 预警          QCC.db.alerts    待处理
 *
 * 归一的关键是三个字段：来源(source) / 归属(owner) / 是否高优先(urgent)。
 * 各源的状态词互不通用（「待分配 / 处理中 / 已升级」「待处理」「命中」），
 * 因此统一映射到 PENDING 一档，原状态原样展示，不改各模块自己的状态机。
 *
 * 不侵入原则：不覆盖 qc-center-events.js 的 qcc-todo 路由，而是在它注册之后
 * 重新注册同名路由（同一 QCC.routes 表，后注册覆盖先注册），原实现保留在文件里
 * 作为「只看偏差事件」的降级视图。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-todo] 未找到 QCC 共享壳');
    return;
  }
  var QCC = window.QCC;
  var E = QCC.E;

  var LS_OWNER = 'jx.qcc.events.owner.v1';   /* 与 event 模块共用同一责任人记忆 */
  var FILTER = { source: '', urgentOnly: false };   /* 页内筛选 */
  var SORT = { key: 'urgency', dir: 'desc' };

  /* ---------------- 来源定义 ---------------- */
  var SOURCES = {
    event:  { key: 'event',  label: '偏差事件',   route: 'qcc-event|',  cls: 'badge-info' },
    verify: { key: 'verify', label: '画像核验',   route: 'sp-patients', cls: 'badge-accent' },
    round:  { key: 'round',  label: '多轮质控',   route: 'qcc-round|',  cls: 'badge-orange' },
    alert:  { key: 'alert',  label: '预警',       route: 'qcc-alerts',  cls: 'badge-danger' }
  };
  var SOURCE_ORDER = ['event', 'verify', 'round', 'alert'];

  /* 紧急度：数字越大越靠前。用于跨来源排序——预警与已升级事件必须先于普通核验。 */
  var URGENCY = {
    alertHigh: 100, eventEscalated: 90, roundHigh: 80, overdue: 70, normal: 10
    /* 审核侧环节的紧急度见 STAGE_TEXT：未超时按环节定（30–62），超时按「超时」（70）排 */
  };

  function staffById(id) {
    return (QCC.STAFF || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function currentOwnerId() {
    var saved = QCC.store.get(LS_OWNER);
    if (saved && staffById(saved)) return saved;
    return QCC.STAFF[0].id;
  }
  /* 通知收件箱：责任人看自己的，审核人的待验证 / 转派申请通知进质控员信箱（口径在壳层） */
  function inboxOwner() {
    return QCC.inboxOwner ? QCC.inboxOwner() : currentOwnerId();
  }
  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  /* ---------------- 归一：四类源 → 统一待办项 ----------------
     统一项结构：
       { id, source, title, summary, status, statusText, meta,
         owner, ownerName, urgency, dueAt, route, extra }
     route 为空表示「就地处理」，extra 携带各源自己的处理动作。 */
  /* 审核侧环节在待办里的写法。base 是未超时时的紧急度；超时的统一按「超时」（70）排。
     这些任务显示的是「本环节自己的时限」，不是责任人的处理时限——
     对一条「待验证」显示「处理已超时 87 小时」没有意义，它早就不在责任人手里了。 */
  var STAGE_TEXT = {
    assign:   { pre: '待指派：',   status: '待指派',   action: '指派',     due: '指派时限', base: 55 },
    verify:   { pre: '',           status: '待验证',   action: '验证',     due: '验证时限', base: 50 },
    close:    { pre: '待关闭：',   status: '待关闭',   action: '关闭',     due: '关闭时限', base: 30 },
    transfer: { pre: '转派申请：', status: '转派申请', action: '处理申请', due: '审批时限', base: 60 },
    extend:   { pre: '延期申请：', status: '延期申请', action: '处理申请', due: '审批时限', base: 62 }
  };

  /* kind 为空 = 责任人自己的在办事件；其余为审核侧环节，取值同 QCC.stageOf().kind
     （assign 待指派 / verify 待验证 / close 待关闭 / transfer 转派申请 / extend 延期申请） */
  function fromEvent(e, kind) {
    var cd = QCC.countdown(e.dueAt);
    var overdue = cd.cls === 'qcc-cd-over';
    var escalated = e.status === '已升级';
    var extPending = !!(e.extension && e.extension.status === 'pending');
    var item = {
      id: e.id, source: 'event',
      title: e.summary,
      summary: (e.recordRef && e.recordRef.patient ? e.recordRef.patient + ' ｜ ' : '') +
        (e.recordRef && e.recordRef.cardNo ? e.recordRef.cardNo : ''),
      status: e.status,
      /* 自己申请的延期还在审批：状态词要体现出来，责任人一眼看得出这条暂时不会被升级 */
      statusText: extPending ? '延期待审' : e.status,
      meta: (e.dept || '—') + ' / ' + (e.doctor || '—') + ' · 创建于 ' + e.createdAt +
        (extPending ? ' · 已申请延长 ' + e.extension.hours + ' 小时，审批时限内超时暂不升级' : ''),
      owner: e.ownerId, ownerName: e.ownerName || '',
      urgency: escalated ? URGENCY.eventEscalated : (overdue ? URGENCY.overdue : URGENCY.normal),
      dueAt: e.dueAt, overdue: overdue,
      route: 'qcc-event|' + e.id,
      actionLabel: '处理',
      _eventId: e.id
    };
    if (kind) {
      var st = QCC.stageOf(e), tx = STAGE_TEXT[kind] || STAGE_TEXT.verify;
      var scd = st ? QCC.countdown(st.dueAt) : null;
      item.stage = kind;
      item.title = tx.pre + e.summary;
      item.statusText = scd && scd.cls === 'qcc-cd-over' ? tx.status + ' · 已超时' : tx.status;
      item.actionLabel = tx.action;
      item.dueAt = st ? st.dueAt : '';
      item.dueLabel = tx.due;
      item.overdue = !!(scd && scd.cls === 'qcc-cd-over');
      item.urgency = item.overdue ? URGENCY.overdue : tx.base;
      if (kind === 'verify') {
        item.meta = '提交人 ' + (e.ownerName || '—') + ' · 责任科室 ' + (e.dept || '—') +
          (st ? ' · 提交于 ' + st.at : '');
      } else if (kind === 'transfer') {
        item.summary = (e.ownerName || '—') + ' 申请转给 ' + (e.transfer.toName || '由审核人安排') +
          ' ｜ ' + (e.transfer.category || '');
        item.meta = '申请于 ' + e.transfer.at + ' · 责任科室 ' + (e.dept || '—') +
          '；申请期间事件仍由 ' + (e.ownerName || '责任人') + ' 负责';
      } else if (kind === 'extend') {
        item.summary = (e.ownerName || '—') + ' 申请延长 ' + e.extension.hours + ' 小时 ｜ ' + (e.extension.category || '');
        item.meta = '申请于 ' + e.extension.at + ' · 原处理时限至 ' + e.dueAt + ' · 责任科室 ' + (e.dept || '—');
      } else if (kind === 'assign') {
        item.summary = '责任科室 ' + (e.dept || '—') + ' ｜ 创建人 ' + (e.createdBy || '—');
        item.meta = '创建于 ' + e.createdAt + '；指定责任人后，处理时限从接单时刻重新起算';
      } else if (kind === 'close') {
        item.summary = '责任人 ' + (e.ownerName || '—') + ' ｜ 验证于 ' + (st ? st.at : '—');
        item.meta = '关闭后事件只读，由它触发的预警一并结案' + (item.overdue ? '；已超过关闭时限' : '');
      }
    }
    return item;
  }

  /* B 画像核验：画像侧每个「采集核验规则命中 + 未核对」的瘤例算一条待办。
     归属按命中问题的来源科室（与 qc-center-sources 同口径），
     这样同一个人在同一处能看到「我负责的瘤例有哪些核验没过」。 */
  function verifyItems(ownerStaff) {
    var api = window.SP_QC_API;
    if (!api || typeof api.listIssues !== 'function') return [];
    var out = [];
    var issues = api.listIssues();
    issues.forEach(function (it) {
      if (!it.verify || !it.verify.length) return;
      var dept = deptOfVerify(it);
      /* 画像核验本身没有「责任人」概念，规则命中的瘤例谁都可以查。
         早期按科室过滤，结果是：当前责任人（肿瘤内科）与规则归属（病案室）
         不一致，17 条命中全被挡掉，页面显示 0 条 —— 这不是「都合规」。
         现改为全部纳入，科室只用于展示与后续派单。 */
      var severe = it.verify.filter(function (v) { return v.level === '严重'; }).length;
      var names = it.verify.slice(0, 2).map(function (v) { return v.ruleName; }).join('、');
      out.push({
        id: 'VERIFY|' + it.eventId,
        source: 'verify',
        title: '画像采集核验未通过：' + names + (it.verify.length > 2 ? ' 等 ' + it.verify.length + ' 项' : ''),
        summary: it.patient + ' ｜ ' + it.reportCardNo + ' ｜ ' + dept,
        status: '待核验', statusText: '待核验',
        meta: (it.hospital || '—') + ' · 命中 ' + it.verify.length + ' 项' + (severe ? '（严重 ' + severe + '）' : ''),
        owner: '', ownerName: dept,
        urgency: severe ? URGENCY.roundHigh : URGENCY.normal,
        dueAt: '', overdue: false,
        route: 'sp-patients',
        actionLabel: '去核验',
        /* 就地动作：跳到该瘤例的质检抽屉 */
        openOrigin: function () {
          if (QCC.sources && QCC.sources.openOrigin) {
            /* 构造一个与画像接入层同构的临时事件对象，复用它的跳转 */
            return QCC.sources.openOriginFor && QCC.sources.openOriginFor(it.eventId);
          }
          return false;
        },
        _eventId: it.eventId
      });
    });
    return out;
  }

  /* 核验问题的科室：取第一条命中规则的来源科室，与接入层 RULE_DEPT 同口径 */
  function deptOfVerify(it) {
    var map = (QCC.sources && QCC.sources.RULE_DEPT) || {};
    var v = it.verify && it.verify[0];
    if (v && map[v.ruleId]) return map[v.ruleId];
    return '病案室';
  }

  function fromRound(t) {
    var urgent = t.risk === '高';
    return {
      id: t.id, source: 'round',
      title: '第 ' + t.round + ' 轮质控：' + (t.note || t.patient),
      summary: t.patient + ' ｜ ' + (t.tumorId || '—') + ' ｜ ' + (t.dept || '—') + ' / ' + (t.doctor || '—'),
      status: t.status, statusText: t.status,
      meta: '风险 ' + (t.risk || '—') + ' · 创建于 ' + t.createdAt,
      owner: '', ownerName: t.doctor || '',
      urgency: urgent ? URGENCY.roundHigh : URGENCY.normal,
      dueAt: '', overdue: false,
      route: 'qcc-round|' + t.id,
      actionLabel: '处理'
    };
  }

  function fromAlert(a) {
    var high = a.level === '高';
    return {
      id: a.id, source: 'alert',
      title: a.content,
      summary: a.patient + (a.tumorId ? ' ｜ ' + a.tumorId : '') + ' ｜ 触发规则：' + a.rule,
      status: a.status, statusText: a.status,
      meta: '触发于 ' + a.createdAt + (a.taskId ? ' · 关联任务 ' + a.taskId : ''),
      owner: '', ownerName: '',
      urgency: high ? URGENCY.alertHigh : URGENCY.normal,
      dueAt: '', overdue: false,
      route: '',
      actionLabel: '标记已处理',
      _alertId: a.id
    };
  }

  /* ---------------- 汇总 ---------------- */
  function collect() {
    var ownerId = currentOwnerId();
    var staff = staffById(ownerId);
    var items = [];

    /* A 偏差事件：只看分配给自己的，与 event 模块的「我的待办」同口径。
       挂着申请的事件对能审批的人改由下面 A2 呈现，这里不重复列。
       审核人身份是固定的（见 identityBar），没有「当前责任人」，其待办只有 A2；
       否则审核人一进来看到的全是默认责任人的在办事件。 */
    if (QCC.role() !== 'reviewer') {
      (QCC.db.events || []).forEach(function (e) {
        if (e.ownerId !== ownerId) return;
        if (e.status !== '处理中' && e.status !== '已升级') return;
        /* 挂着申请的事件，对能审批的人改由下面 A2 的「申请」项呈现，这里不重复列 */
        var st0 = QCC.stageOf(e);
        if (st0 && QCC.canHandleStage(st0)) return;
        items.push(fromEvent(e));
      });
    }

    /* A2 审核侧待办：事件停在审核人 / 管理员手里的每个环节都要出现在待办里，并带该环节自己的时限——
       待指派、待验证、待关闭、待处理的转派申请、待审批的延期申请。谁能办谁看到。
       以前这里只有待验证与转派申请：新报上来的待分配事件、验证完等关闭的事件都不在任何人的待办里，
       只能自己去列表里筛。 */
    (QCC.db.events || []).forEach(function (e) {
      var st = QCC.stageOf(e);
      if (st && QCC.canHandleStage(st)) items.push(fromEvent(e, st.kind));
    });

    /* B 画像核验：按当前责任人的科室收敛 */
    items = items.concat(verifyItems(staff));

    /* C 多轮质控：待分配 / 处理中 / 已升级 */
    (QCC.db.rounds || []).forEach(function (t) {
      if (t.status !== '待分配' && t.status !== '处理中' && t.status !== '已升级') return;
      items.push(fromRound(t));
    });

    /* D 预警：待处理 */
    (QCC.db.alerts || []).forEach(function (a) {
      if (a.status !== '待处理') return;
      items.push(fromAlert(a));
    });

    return items;
  }

  function applyFilter(items) {
    var out = items;
    if (FILTER.source) out = out.filter(function (x) { return x.source === FILTER.source; });
    if (FILTER.urgentOnly) out = out.filter(function (x) { return x.urgency >= URGENCY.overdue; });
    return out;
  }

  function sortItems(items) {
    var key = SORT.key, dir = SORT.dir === 'asc' ? 1 : -1;
    return items.slice().sort(function (a, b) {
      var va, vb;
      if (key === 'urgency') { va = a.urgency; vb = b.urgency; }
      else if (key === 'source') { va = SOURCE_ORDER.indexOf(a.source); vb = SOURCE_ORDER.indexOf(b.source); }
      else if (key === 'status') { va = a.statusText; vb = b.statusText; }
      else { va = a.title; vb = b.title; }
      if (va === vb) {
        /* 同紧急度时：超时的排前面 */
        return (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0);
      }
      return va > vb ? dir : -dir;
    });
  }

  /* ---------------- 渲染 ---------------- */
  function ownerPicker() {
    return '<select class="qcc-rolebar" onchange="QCC.todoOwnerSwitch(this.value)" title="原型演示：切换当前责任人">' +
      QCC.STAFF.map(function (s) {
        return '<option value="' + E(s.id) + '"' + (s.id === currentOwnerId() ? ' selected' : '') + '>' +
          E(s.name + '（' + s.dept + '）') + '</option>';
      }).join('') + '</select>';
  }

  function rowHtml(x) {
    var src = SOURCES[x.source];
    var cd = x.dueAt ? QCC.countdown(x.dueAt) : null;
    var warn = (cd && (cd.cls === 'qcc-cd-warn' || cd.cls === 'qcc-cd-over')) || x.urgency >= URGENCY.eventEscalated;
    /* 未读红点：来源事件有未读通知才算——之前红点只看紧急度，
       紧急但早已看过的事项也一直亮着，等于没有信号。 */
    var unread = x._eventId ? QCC.hasUnread(x._eventId, inboxOwner()) : false;
    return '<div class="qctd-item' + (warn ? ' is-warn' : '') + '">' +
      '<div class="qctd-src">' + QCC.badge(src.label, src.cls) + '</div>' +
      '<div class="qctd-main">' +
        '<div class="qctd-title">' +
          (unread ? '<span class="qcc-unread-dot" title="有未读通知"></span>' : '') +
          E(x.title) +
        '</div>' +
        '<div class="qctd-sub">' + E(x.summary) + '</div>' +
        '<div class="qctd-meta">' + E(x.meta) + '</div>' +
      '</div>' +
      '<div class="qctd-side">' +
        QCC.badge(x.statusText, statusCls(x)) +
        (cd ? '<div class="' + cd.cls + ' qctd-cd">' + (x.dueLabel ? E(x.dueLabel) + '：' : '') + E(cd.text) + '</div>' : '') +
        '<div class="qctd-ops">' +
          /* 预警没有独立详情页：就地「标记已处理」是主动作，另给「查看」跳预警中心 */
          (x._alertId
            ? '<button type="button" class="btn btn-primary btn-xs" data-qcc="todoAlertDone" data-arg="' + E(x._alertId) + '">标记已处理</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="todoGo" data-arg="qcc-alerts">查看</button>'
            : '') +
          /* 待指派：直接打开选人弹窗，不必先进详情页再点「指定责任人」 */
          (x.stage === 'assign'
            ? '<button type="button" class="btn btn-primary btn-xs" data-qcc="todoAssign" data-arg="' + E(x.id) + '">指派</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="todoGo" data-arg="' + E(x.route) + '">查看</button>'
            : '') +
          /* 画像核验：主视图是画像抽屉。用 source 判断而不是 _eventId——
             事件行也带 _eventId（用于未读判定），按它分支会把事件的主按钮换成「打开画像」。 */
          (x.source === 'verify' && x._eventId
            ? '<button type="button" class="btn btn-primary btn-xs" data-qcc="todoVerifyOpen" data-arg="' + E(x._eventId) + '">打开画像</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-qcc="todoGo" data-arg="sp-patients">患者列表</button>'
            : '') +
          /* 责任人发现这条不该自己处理：在待办里直接申请转派，不必进详情页再找按钮 */
          (x.source === 'event' && canRequestTransfer(x)
            ? '<button type="button" class="btn btn-ghost btn-xs" data-qcc="todoTransfer" data-arg="' + E(x.id) + '">申请转派</button>'
            : '') +
          /* 事件 / 质控任务：各自有详情页（待指派的主按钮是上面的「指派」） */
          (x.route && !x._alertId && x.source !== 'verify' && x.stage !== 'assign'
            ? '<button type="button" class="btn btn-primary btn-xs" data-qcc="todoGo" data-arg="' + E(x.route) + '">' + E(x.actionLabel) + '</button>'
            : '') +
        '</div>' +
      '</div></div>';
  }

  /* 能申请转派的只有「责任人本人名下的在办事件」，且当前没有挂着的申请。
     看真实状态（x.status）而不是状态词——挂着延期申请时状态词是「延期待审」，仍然可以申请转派。 */
  function canRequestTransfer(x) {
    if (x.status !== '处理中' && x.status !== '已升级') return false;
    if (QCC.role() !== 'owner' || x.owner !== currentOwnerId()) return false;
    var e = QCC.findEvent(x.id);
    return !!e && !(e.transfer && e.transfer.status === 'pending');
  }

  /* 四类源的状态词不统一，颜色按「是否需要注意」而非逐词映射 */
  function statusCls(x) {
    var t = String(x.statusText || '');
    if (x.source === 'alert') return 'badge-danger';
    if (x.stage) {
      /* 审核侧环节：超时的红，其余按环节——申请类橙色（等人批），待指派 / 待验证 / 待关闭中性 */
      if (x.overdue) return 'badge-danger';
      return (x.stage === 'transfer' || x.stage === 'extend') ? 'badge-orange' : 'badge-neutral';
    }
    if (x.status === '已升级') return 'badge-danger';
    if (t === '延期待审') return 'badge-orange';
    if (x.status === '待分配' || t === '待核验' || t === '待验证') return 'badge-neutral';
    if (x.status === '处理中') return 'badge-info';
    return 'badge-neutral';
  }

  function countBy(items) {
    var c = { event: 0, verify: 0, round: 0, alert: 0 };
    items.forEach(function (x) { c[x.source]++; });
    return c;
  }

  function filterBar(items) {
    var c = countBy(items);
    var chips = SOURCE_ORDER.map(function (k) {
      var active = FILTER.source === k;
      return '<button type="button" class="qctd-chip' + (active ? ' is-active' : '') +
        '" data-qcc="todoSource" data-arg="' + k + '">' +
        E(SOURCES[k].label) + '<b>' + c[k] + '</b></button>';
    }).join('');
    chips = '<button type="button" class="qctd-chip' + (FILTER.source ? '' : ' is-active') +
      '" data-qcc="todoSource" data-arg="">全部<b>' + items.length + '</b></button>' + chips;
    return '<div class="qctd-filter">' + chips +
      '<label class="qctd-urgent"><input type="checkbox"' + (FILTER.urgentOnly ? ' checked' : '') +
        ' onchange="QCC.todoUrgent(this.checked)">只看紧急（已升级 / 超时 / 高风险 / 高预警）</label>' +
      '</div>';
  }

  /* ---------------- 通知面板 ----------------
     展示当前责任人的最近 N 条通知，未读加粗 + 红点，点击跳到事件详情并标已读。
     默认折叠，避免待办列表被通知块挤到屏幕下面。 */
  var NOTIFY_OPEN = true;
  function notifyPanel() {
    var list = QCC.notificationsFor(inboxOwner());
    if (!list.length) return '';
    var unread = list.filter(function (n) { return !n.read; });
    var show = list.slice(0, 6);
    var rows = show.map(function (n) {
      return '<div class="qctd-notice' + (n.read ? '' : ' is-unread') + '" data-qcc="todoNotice" data-arg="' + E(n.id) + '">' +
        '<span class="qctd-notice-dot"></span>' +
        '<span class="qctd-notice-kind">' + E(QCC.NOTIFY_KIND[n.kind] || n.kind) + '</span>' +
        '<span class="qctd-notice-title">' + E(QCC.noticeBody ? QCC.noticeBody(n) : n.title) + '</span>' +
        /* 摘要通知：标题是「N 条事件」，科室分布写在说明里 */
        ((n.eventIds || n.note) ? '<span class="qctd-notice-note">' +
          E((n.eventIds ? n.summary + ' ｜ ' : '') + (n.note || '')) + '</span>' : '') +
        '<span class="qctd-notice-time">' + E(n.at) + '</span>' +
      '</div>';
    }).join('');
    return '<div class="qctd-notices">' +
      '<div class="qctd-notices-hd">' +
        '<b>我的通知</b><span class="qcc-muted">未读 ' + unread.length + ' / 共 ' + list.length + ' 条</span>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-qcc="todoNoticeToggle">' +
          (NOTIFY_OPEN ? '收起' : '展开') + '</button>' +
      '</div>' +
      (NOTIFY_OPEN ? '<div class="qctd-notices-body">' + rows + '</div>' : '') +
    '</div>';
  }

  QCC.actions.todoNoticeToggle = function () { NOTIFY_OPEN = !NOTIFY_OPEN; QCC.rerender(); };
  QCC.actions.todoNotice = function (id) {
    var n = (QCC.db.notifications || []).filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    QCC.markRead([n.id]);
    if (n.eventId) go('qcc-event|' + n.eventId);
    /* 摘要通知涵盖多条事件：没有单一去向，就地把清单筛到偏差事件 */
    else if (n.eventIds) { FILTER.source = 'event'; QCC.rerender(); }
    else QCC.rerender();
  };
  QCC.actions.todoReadAll = function () {
    var c = QCC.markAllRead(inboxOwner());
    QCC.toast('已标记 ' + c + ' 条通知为已读');
    QCC.rerender();
  };

  /* 顶部身份：责任人角色给切换器；审核人身份固定为质控员，待办范围也随之不同 */
  function identityBar() {
    if (QCC.role() === 'reviewer') {
      var rv = staffById(QCC.REVIEWER_ID);
      return '<span class="qce-todo-label">当前身份</span>' +
        '<span class="badge badge-info">' + E('审核人 · ' + (rv ? rv.name : '质控员')) + '</span>' +
        '<span class="qcc-muted">待办含：待指派的事件、待验证的修正、待处理的转派申请、待审批的延期申请</span>';
    }
    var extra = '';
    /* 管理员：除了当前责任人的在办事件，审核侧的环节（指派 / 验证 / 关闭）也算他的待办 */
    if (QCC.can('event.assign') || QCC.can('event.close')) {
      extra = '<span class="qcc-muted">管理员另有：待指派、待验证、待关闭，以及待处理的申请</span>';
    }
    return '<label class="qce-todo-label">当前责任人</label>' + ownerPicker() + extra;
  }

  function renderTodo() {
    QCC.reload();
    var all = collect();
    var list = sortItems(applyFilter(all));
    var c = countBy(all);
    var urgent = all.filter(function (x) { return x.urgency >= URGENCY.overdue; }).length;
    var toVerify = all.filter(function (x) { return String(x.statusText).indexOf('待验证') === 0; }).length;
    var transferReq = all.filter(function (x) { return String(x.statusText).indexOf('转派申请') === 0; }).length;
    var extReq = all.filter(function (x) { return String(x.statusText).indexOf('延期申请') === 0; }).length;
    var toAssign = all.filter(function (x) { return String(x.statusText).indexOf('待指派') === 0; }).length;
    var toClose = all.filter(function (x) { return String(x.statusText).indexOf('待关闭') === 0; }).length;
    /* 画像核验为 0 有两种情况：规则没配、或队列全部合规。后者是正常结果，
       页面要说清楚，否则用户会以为这一类待办坏了。 */
    var verifyNote = '';
    if (!c.verify) {
      var ruleCount = 0;
      try { ruleCount = (window.SP_QC_API && window.SP_QC_API.verifyRuleCount) ? window.SP_QC_API.verifyRuleCount() : 0; } catch (e) { ruleCount = 0; }
      verifyNote = ruleCount
        ? '画像核验无待办：当前 ' + ruleCount + ' 条采集核验规则在队列中均未命中（属正常结果）。'
        : '画像核验无待办：尚未配置采集核验规则，可在「专科画像 ▸ 画像配置 ▸ 采集核验」中添加。';
    }

    var body =
      '<div class="qce-todo-bar">' +
        identityBar() +
        '<span class="qcc-muted">' + all.length + ' 件待办' +
          (urgent ? '，其中紧急 ' + urgent + ' 件' : '') +
          '（偏差事件 ' + c.event + ' · 画像核验 ' + c.verify + ' · 多轮质控 ' + c.round + ' · 预警 ' + c.alert + '）' +
          ((toAssign || toVerify || transferReq || extReq || toClose)
            ? '；偏差事件中待指派 ' + toAssign + ' · 待验证 ' + toVerify + ' · 转派申请 ' + transferReq +
              ' · 延期申请 ' + extReq + ' · 待关闭 ' + toClose : '') +
        '</span>' +
        (QCC.unreadCount(inboxOwner())
          ? '<span class="qctd-unread-pill">未读通知 ' + QCC.unreadCount(inboxOwner()) + ' 条</span>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-qcc="todoReadAll">全部标为已读</button>'
          : '') +
      '</div>' +
      notifyPanel() +
      (verifyNote ? QCC.alert(verifyNote, 'info') : '') +
      filterBar(all) +
      (list.length
        ? '<div class="qctd-list">' + list.map(rowHtml).join('') + '</div>'
        : QCC.empty('当前筛选条件下没有待办'));

    return QCC.page({
      id: 'qcc-todo',
      title: '我的待办',
      sub: '偏差事件、画像核验、多轮质控、预警四类待办统一汇总；按紧急度排序，紧急项带红点与黄色底。' +
        '来源页签可只看某一类，处理动作会跳回各自的办理页面。' +
        '派发 / 转派 / 升级 / 驳回会产生通知：未读在顶部面板与顶栏铃铛提示，点开处理即标为已读。',
      body: body
    });
  }

  /* ---------------- 交互 ---------------- */
  QCC.todoOwnerSwitch = function (id) {
    if (!staffById(id)) return;
    QCC.store.set(LS_OWNER, id);
    QCC.rerender();
  };
  QCC.todoSource = function (key) {
    FILTER.source = key || '';
    QCC.rerender();
  };
  QCC.todoUrgent = function (on) {
    FILTER.urgentOnly = !!on;
    QCC.rerender();
  };

  QCC.actions.todoGo = function (route) {
    /* 点开处理页前把这条事件的通知标为已读：
       「点进去看过」就算读过，不必再单独点一次已读按钮。 */
    if (route && route.indexOf('qcc-event|') === 0) {
      QCC.markEventRead(route.slice('qcc-event|'.length), inboxOwner());
    }
    if (route) go(route);
  };
  /* 申请转派：弹窗与详情页共用同一个（qc-center-events.js 定义，先于本文件加载） */
  QCC.actions.todoTransfer = function (id) {
    if (QCC.evTransferNew) QCC.evTransferNew(id);
  };
  /* 待指派：直接打开选人弹窗（与列表页的「快速分配」同一个），派完回到待办 */
  QCC.actions.todoAssign = function (id) {
    if (!id || !QCC.can('event.assign')) return;
    QCC.markEventRead(id, inboxOwner());
    if (QCC.evQuickAssign) QCC.evQuickAssign(id);
    else go('qcc-event|' + id);
  };
  QCC.actions.todoSource = function (key) { QCC.todoSource(key); };
  QCC.actions.todoAlertDone = function (id) {
    var r = QCC.markAlertHandled(id);
    if (!r.ok) { QCC.toast(r.msg, 'error'); return; }
    QCC.toast('预警已标记处理');
    QCC.rerender();
  };
  QCC.actions.todoVerifyOpen = function (eventId) {
    var ok = false;
    if (QCC.sources && QCC.sources.openOriginFor) ok = QCC.sources.openOriginFor(eventId);
    else if (window.SP_QC_API) ok = window.SP_QC_API.openDrawer(eventId);
    if (!ok) QCC.toast('无法定位该瘤例，请从专科画像进入', 'error');
  };

  /* 覆盖 qc-center-events.js 注册的 qcc-todo：后注册生效。
     原实现的「只看偏差事件」视图不再可达，但它依赖的 evOwnerSwitch 等接口
     仍保留，其它页面不受影响。 */
  QCC.register('qcc-todo', renderTodo);

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '.qctd-filter{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}',
    /* 通知面板：待办页顶部，未读加粗 + 红点，点击直达事件 */
    '.qctd-unread-pill{margin-left:auto;padding:2px 10px;border-radius:11px;background:#fff0f0;color:#c0392b;' +
      'border:1px solid #f5c2c2;font-size:12px;font-weight:600}',
    '.qctd-notices{border:1px solid var(--border);border-radius:8px;margin-bottom:12px;background:#fff;overflow:hidden}',
    '.qctd-notices-hd{display:flex;align-items:center;gap:10px;padding:8px 14px;background:#f7f9fc;border-bottom:1px solid var(--border);font-size:13px}',
    '.qctd-notices-hd b{font-size:13px;color:var(--color-text-title)}',
    '.qctd-notices-hd .btn{margin-left:auto}',
    '.qctd-notices-body{max-height:280px;overflow:auto}',
    '.qctd-notice{display:flex;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid #f1f4f8;' +
      'cursor:pointer;font-size:12.5px;color:var(--color-text-body)}',
    '.qctd-notice:last-child{border-bottom:0}',
    '.qctd-notice:hover{background:#f6f9fd}',
    '.qctd-notice-dot{flex:0 0 6px;width:6px;height:6px;border-radius:50%;background:transparent}',
    '.qctd-notice.is-unread .qctd-notice-dot{background:#dc3545}',
    '.qctd-notice.is-unread .qctd-notice-title{font-weight:600;color:var(--color-text-title)}',
    '.qctd-notice-kind{flex:0 0 auto;padding:1px 7px;border-radius:9px;background:var(--primary-soft);color:var(--primary);font-size:11.5px;font-weight:600}',
    '.qctd-notice-title{flex:0 1 auto;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qctd-notice-note{flex:1;min-width:0;color:var(--color-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qctd-notice-time{flex:0 0 auto;font-size:11.5px;color:var(--color-text-muted);font-family:var(--font-num,monospace)}',
    '.qctd-chip{height:30px;padding:0 12px;border:1px solid var(--border);border-radius:15px;background:#fff;' +
      'color:#475569;font-size:12.5px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}',
    '.qctd-chip:hover{border-color:var(--primary);color:var(--primary)}',
    '.qctd-chip.is-active{background:var(--primary-soft);border-color:var(--primary);color:var(--primary);font-weight:600}',
    '.qctd-chip b{font-family:var(--font-num,monospace);font-size:12px}',
    '.qctd-urgent{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#64748b;cursor:pointer}',
    '.qctd-list{display:flex;flex-direction:column;gap:8px}',
    '.qctd-item{display:flex;gap:14px;align-items:flex-start;padding:12px 14px;border:1px solid var(--border);' +
      'border-radius:8px;background:#fff}',
    '.qctd-item.is-warn{background:#fffdf5;border-color:#f2cf73}',
    '.qctd-src{flex:0 0 auto;padding-top:2px}',
    '.qctd-main{flex:1;min-width:0}',
    '.qctd-title{font-size:13.5px;font-weight:600;color:var(--color-text-title);line-height:1.5}',
    '.qctd-sub{font-size:12.5px;color:var(--color-text-body);margin-top:3px}',
    '.qctd-meta{font-size:12px;color:var(--color-text-muted);margin-top:3px}',
    '.qctd-side{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:6px;min-width:130px}',
    '.qctd-cd{font-size:12px}',
    '.qctd-ops{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}',
    '@media(max-width:1000px){.qctd-item{flex-direction:column}.qctd-side{flex-direction:row;align-items:center;width:100%}}'
  ].join('\n');
  var styleEl = document.createElement('style');
  styleEl.id = 'qctd-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  if (typeof console !== 'undefined') console.log('[qc-center] todo center loaded');
})();