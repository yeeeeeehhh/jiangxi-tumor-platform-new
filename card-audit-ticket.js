/* ============================================================================
 * card-audit-ticket.js — 整改工单闭环（window.CAT），融合在「登记质控对账 ▸ 错卡对账」
 *
 * 落地《报告卡列表-审核与整改工单闭环方案.md》：
 *   ① 错卡对账每行「整改工单」列：无单可发起审核，有单显示状态徽标 + 查看
 *   ② 顶部「我的待办 / 待我复核」，按登录账号隔离；派单、接单、整改、复核都在这里
 *   ③ 工单流转：待处理 →（处理人填结果提交）→ 待复核 → 已完成（可退回、可撤销），不设接单环节
 *   ④ 报告卡列表仅保留只读状态徽标（需核实修改 / 已核实），不再有派单/接单入口
 *
 * 不侵入原则：不改宿主业务代码，只做渲染后徽标补丁与
 *   window.appendCardRevision / window.exitCardEdit 的留痕包装。
 * 数据存 localStorage，按账号（account）隔离待办。
 * ========================================================================== */
(function () {
  'use strict';

  var LS_KEY = 'card-audit-ticket-v1';
  var PAGE = 'datamgmt-card';
  var SEQ_KEY = 'card-audit-ticket-seq-v1';
  /* 一次性清理标记：见 retireLegacyTickets() */
  var RETIRE_KEY = 'card-audit-ticket-retire-legacy-v1';
  /* 2026-12-21：错卡池的 8 张卡全部由演示态管理，交互产生的状态不跨刷新保留。 
     必须早于底部 mixDemoData() 的加载期调用完成初始化。 */
  var DEMO_CARDS = ['JX-2026-000091', 'JX-2026-000133', 'JX-2026-000093', 'JX-2026-000118', 'JX-2026-000141', 'JX-2026-000145', 'JX-2026-000152', 'JX-2026-000158'];

  /* ---------------- 通用工具 ---------------- */
  function E(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function toast(msg, type) {
    if (typeof window.toast === 'function') { try { window.toast(msg, type || 'success'); return; } catch (e) {} }
    console.log('[cat] ' + msg);
  }
  function plain(s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, '').trim(); }

  /* app.html 里 regionData / hospitalData / userData 都是顶层 let/const，不挂 window。
     间接 eval 在全局作用域执行，可读到这些顶层词法绑定；取不到就返回空数组。 */
  function G(name) {
    try { return (0, eval)(name); } catch (e) { return undefined; }
  }
  function listOf(name) {
    var v = G(name);
    return (v && v.length) ? v : [];
  }

  /* ---------------- 数据层 ---------------- */
  var DB = { tickets: [] };

  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.tickets && d.tickets.length !== undefined) {
          /* 处理结果一律还原成「待处理」，见 stripProcessing。
             演示工单不在这里删：交给 mixDemoData 按 PLAN 幂等对齐，
             否则每刷新一次就会换一批工单号。 */
          DB.tickets = d.tickets.map(stripProcessing);
          return;
        }
      }
    } catch (e) { /* 损坏则重建 */ }
    DB.tickets = [];
  }

  /* 处理结果不落盘（2026-12-04 用户要求）：每次刷新把【真实派单】的工单还原成「派单完成、尚未处理」。
     保留的是派单基础数据（谁派的、派给谁、审核意见、审核状态），清掉的是处理结果：
       · fixResult / fixNote / submittedAt / submitVersion / submitCheck / rectifications
       · stage：处理中 / 待复核 → 待处理（没有处理结果就不该停在那些节点）
       · log 里对应的「提交处理结果」条目一并删掉，避免流转记录与状态自相矛盾
     处理人（handler）不清：那是派单时指定的，属于派单基础数据，也是「我的待办」的数据源。
     演示单（isDemoTicket）豁免：它们由 mixDemoData 按 PLAN 全权管理，
     使命就是让列表同时呈现四种状态，不能被冲掉。 */
  function stripProcessing(t) {
    if (isDemoTicket(t)) return JSON.parse(JSON.stringify(t));
    var c = JSON.parse(JSON.stringify(t));
    c.fixResult = '';
    c.fixNote = '';
    c.submittedAt = '';
    c.submitVersion = '';
    c.submitCheck = '';
    c.rectifications = [];
    if (c.stage === 'rectifying' || c.stage === 'reviewing') c.stage = 'pending';
    if (c.log && c.log.length) {
      c.log = c.log.filter(function (l) { return l && l.action !== '提交处理结果'; });
    }
    return c;
  }
  /* 保存到 localStorage。失败分两种情况分别处理，不再一律说「存储已满」：
     · 序列化失败 = 数据里有异常对象，属于程序问题；
     · 写入失败 = 浏览器配额不够，此时先清理本模块的重复数据再重试一次；
       再按白名单回收可再生成的缓存；仍失败才提示占用排行与清理入口。
     注意：storageDoctor() 内部也会调用 save()，这里必须用重入标记挡住，
     否则 save → doctor → save → doctor 无限递归（表现为同一条报错刷屏）。 */
  var saving = false;
  function save() {
    if (saving) return false;
    var raw;
    /* 处理结果不落盘（2026-12-04 用户要求）：只写派单基础数据，处理结果按会话内存态保留，
       刷新后由 load() 的 stripProcessing 一并还原成「待处理」。见 stripProcessing。 */
    try { raw = JSON.stringify({ tickets: DB.tickets.map(stripProcessing) }); }
    catch (e) { toast('工单数据序列化失败：' + (e && e.message ? e.message : e), 'error'); return false; }
    saving = true;
    try {
      try { localStorage.setItem(LS_KEY, raw); return true; }
      catch (e) {
        /* 配额不足：先清理本模块的垃圾数据再试一次（doctor 内部不会再回调 save） */
        try { storageDoctor({ persist: false }); } catch (e2) {}
        try { localStorage.setItem(LS_KEY, raw); return true; } catch (e3) { }
        /* 仍不足：按白名单回收可再生成的缓存（快照/日志/导出任务/演示数据），再试一次 */
        try { reclaimRegenerable(); } catch (e5) {}
        try { localStorage.setItem(LS_KEY, raw); return true; } catch (e6) { }
        /* 还是不行：把工单压到最小（日志只留最近 10 条），再试。
           只压缩落盘内容，不改内存里的 DB——否则本页正在办的处理结果会被顺手丢掉。 */
        try {
          var lite = { tickets: DB.tickets.map(function (t) {
            var c = stripProcessing(t);
            if (c.log && c.log.length > 10) c.log = c.log.slice(-10);
            return c;
          }) };
          localStorage.setItem(LS_KEY, JSON.stringify(lite));
          return true;
        } catch (e4) { }
        var needKB = Math.round(raw.length / 10) / 100;
        var info = storageInfo();
        var top = info.items.filter(function (x) { return x.key !== LS_KEY; }).slice(0, 3)
          .map(function (x) { return x.key + ' ' + x.kb + 'KB'; }).join('、');
        toast('本地存储已满，工单这次没写进去（需要 ' + needKB + 'KB）。当前站点共占用 ' + info.totalKB + 'KB，占用最大的是：' + (top || '（读不到）') + '。工单还留在本页；别用浏览器「清除站点数据」，那会连审核记录一起清掉——打开工单记录里的「存储诊断」，点「清理可回收缓存」就行。', 'error');
        return false;
      }
    } finally { saving = false; }
  }
  function nextSeq() {
    var n = 0;
    try { n = parseInt(localStorage.getItem(SEQ_KEY) || '0', 10) || 0; } catch (e) { n = 0; }
    n += 1;
    try { localStorage.setItem(SEQ_KEY, String(n)); } catch (e) {}
    return n;
  }
  function newTicketId() {
    var d = new Date();
    return 'WO-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + String(nextSeq()).padStart(4, '0');
  }

  /* ---------------- 当前登录身份 ---------------- */
  function currentUser() {
    var u = window.__currentUser || null;
    var account = (u && (u.account || u.id)) ? String(u.account || u.id) : '';
    var def = null;
    try { def = (typeof window.wbRoleDef === 'function') ? window.wbRoleDef() : null; } catch (e) { def = null; }
    if (!account && def && def.account) account = def.account;
    if (!account) account = 'admin';
    var list = listOf('userData');
    var hit = null;
    for (var i = 0; i < list.length; i++) { if (String(list[i].account) === account) { hit = list[i]; break; } }
    var roleKey = hit ? hit.role : (def ? def.role : '');
    return {
      account: account,
      name: hit ? hit.name : (def ? def.org : account),
      role: hit ? (hit.roleName || hit.role) : (def ? def.label : ''),
      roleKey: roleKey,
      org: hit ? hit.org : (def ? def.org : ''),
      region: hit ? hit.region : ''
    };
  }
  /* 可发起审核：登记处（REGISTRY）/ 超级权限（ALL）/ admin；医院用户不可派单。
     2026-12-04：优先服从页头「权限视角」（需求 12：切换角色后本页按钮即时生效）——
     视角角色在共用权限矩阵里有 update 才能派单；矩阵里没有该角色时才退回登录身份判断。
     否则切到「个人审核员 / 医院质控员」仍然能点「审核」，与需求不符。 */
  function permOfRole(role) {
    var list = [];
    try { list = window.__QC_PERMS__ || []; } catch (e) { list = []; }
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].role === role) return list[i];
    return null;
  }
  function viewRole() {
    try { if (window.QC_HUB && window.QC_HUB.state && window.QC_HUB.state.role) return String(window.QC_HUB.state.role); } catch (e) {}
    return '';
  }
  function canDispatch() {
    var p = permOfRole(viewRole());
    if (p) return !!p.update;
    var cu = currentUser();
    var k = String(cu.roleKey || '').toUpperCase();
    if (k === 'ALL' || k === 'ADMIN') return true;
    if (k === 'REGISTRY') return true;
    if (k === 'HOSPITAL') return false;
    try {
      var d = (typeof window.wbRoleDef === 'function') ? window.wbRoleDef() : null;
      if (d && (d.role === 'registry' || d.role === 'admin')) return true;
    } catch (e) {}
    return false;
  }
  /* 主管（撤销）：先看权限视角的 update，再看登录身份 */
  function canSupervise() {
    var p = permOfRole(viewRole());
    if (p) return !!p.update;
    var cu = currentUser();
    var k = String(cu.roleKey || '').toUpperCase();
    return k === 'ALL' || k === 'ADMIN' || k === 'REGISTRY';
  }

  /* ---------------- 地区 / 机构 / 人员 ---------------- */
  function provinces() {
    var r = listOf('regionData');
    return (r && r.length) ? r : [];
  }
  function citiesOf(p) {
    for (var i = 0; i < provinces().length; i++) {
      if (provinces()[i].label === p) return provinces()[i].children || [];
    }
    return [];
  }
  function districtsOf(p, c) {
    var cs = citiesOf(p);
    for (var i = 0; i < cs.length; i++) { if (cs[i].label === c) return cs[i].children || []; }
    return [];
  }
  /* 街道/乡镇：regionData 的第四级（区县 › 街道 › 社区）。卡片区划通常只到区县，
     所以街道默认空，由派单人按需选到最细一级。 */
  function streetsOf(p, c, d) {
    var ds = districtsOf(p, c);
    for (var i = 0; i < ds.length; i++) { if (ds[i].label === d) return ds[i].children || []; }
    return [];
  }
  /* 地区用**一个**下拉框选到最细一级（省 › 市 › 区县 › 街道），不再并排 4 个框。
     value 是整条路径（江西省/南昌市/东湖区/董家窑街道），选中即定位到该层级。 */
  function regionOptionsHtml(d) {
    var cur = [d.province, d.city, d.district, d.street].filter(function (x) { return !!x; }).join('/');
    var html = '<option value="">请选择地区</option>';
    (function walk(nodes, path, depth) {
      (nodes || []).forEach(function (n) {
        var p = path.concat([n.label]);
        var val = p.join('/');
        /* 只到街道（depth 3），社区太细，选人用不上 */
        html += '<option value="' + E(val) + '"' + (val === cur ? ' selected' : '') + '>' +
          new Array(depth + 1).join('　') + E(n.label) + '</option>';
        if (n.children && n.children.length && depth < 3) walk(n.children, p, depth + 1);
      });
    })(provinces(), [], 0);
    return html;
  }
  /* 审核状态取自字典（登记质控 › 字典维护 › 处理状态），取不到时用内置同源项兜底 */
  function auditStatusOptions() {
    var names = [];
    try {
      var db = (window.RQC && window.RQC.db) ? window.RQC.db() : null;
      if (db && db.dict && db.dict.statuses) {
        names = db.dict.statuses.map(function (s) { return s.name; }).filter(Boolean);
      }
    } catch (e) { names = []; }
    if (!names.length) names = ['待定', '驳回', '通过'];
    return names;
  }
  function orgsOf(p, c, d) {
    var list = listOf('hospitalData');
    return list.filter(function (h) {
      var rp = h.regionPath || [];
      if (p && rp[0] !== p) return false;
      if (c && rp[1] !== c) return false;
      /* 机构目录只登记到市级时（rp 无第三级），不因选了区县而被过滤掉 */
      if (d && rp[2] && rp[2] !== d) return false;
      if (h.status && h.status !== 'enabled') return false;
      return true;
    });
  }
  /* 人员：先按机构成员，机构无账号则退到同区划，仍无则空。
     多个候选时按「审核状态 = 需复核 / 未核对」优先，其次最近有修订的账号优先，
     默认选中第一个可派的人（省一次点选）。 */
  function usersOfOrg(orgName, city) {
    var list = listOf('userData');
    var en = list.filter(function (u) { return u.status === 'enabled'; });
    var byOrg = en.filter(function (u) { return u.org === orgName; });
    if (byOrg.length) return { list: byOrg, fallback: false };
    var byRegion = city ? en.filter(function (u) { return String(u.region || '').indexOf(city) >= 0; }) : [];
    if (byRegion.length) return { list: byRegion, fallback: true };
    return { list: [], fallback: false };
  }
  function cityOfCard(card) {
    var r = plain(card && card.region);
    var m = /([^市]+市)/.exec(r);
    return m ? m[1] : '';
  }
  function districtOfCard(card) {
    var r = plain(card && card.region);
    var m = /市(.+?)(区|县|市)$/.exec(r);
    return m ? m[1] + m[2] : '';
  }

  /* ---------------- 工单基础查询 ---------------- */
  function inFlight(t) { return t.stage === 'pending' || t.stage === 'rectifying' || t.stage === 'reviewing'; }
  function byId(id) {
    for (var i = 0; i < DB.tickets.length; i++) if (DB.tickets[i].id === id) return DB.tickets[i];
    return null;
  }
  function ticketOfCard(cardId) {
    var best = null;
    DB.tickets.forEach(function (t) {
      if (String(t.cardId) !== String(cardId)) return;
      if (!inFlight(t)) return;
      if (!best || String(t.createdAt) > String(best.createdAt)) best = t;
    });
    return best;
  }
  function lastClosedOfCard(cardId) {
    var best = null;
    DB.tickets.forEach(function (t) {
      if (String(t.cardId) !== String(cardId)) return;
      if (t.stage !== 'done') return;
      if (!best || String(t.updatedAt) > String(best.updatedAt)) best = t;
    });
    return best;
  }
  function pendingOf(account) {
    return DB.tickets.filter(function (t) {
      return inFlight(t) && t.stage !== 'reviewing' && t.handler && String(t.handler && t.handler.account) === String(account);
    });
  }
  function reviewingOf(account) {
    return DB.tickets.filter(function (t) {
      return t.stage === 'reviewing' && t.reviewer && String(t.reviewer.account) === String(account);
    });
  }
  /* 我审核过的 = 我发起的派单（creator = 派单时的审核人）。
     处理人是别人时这些单原来不在「我的待办」里：派完就看不见了，
     只能靠「工单记录」翻。2026-12-04 按需求把「我审核过的」全部并入待办区。 */
  function auditedBy(account) {
    return DB.tickets.filter(function (t) {
      return t.creator && String(t.creator.account) === String(account);
    });
  }

  /* ---------------- 卡片与版本 ---------------- */
  /* window.reportCardListData 只有渲染过「报告卡列表」后才赋值（cardRows 在该函数内部）。
     直接进「错卡对账」点审核时用 reportCardsData() 按需初始化；再不行退 QC_POOL 错卡池镜像。 */
  function cardList() {
    var l = null;
    try { l = (typeof window.reportCardsData === 'function') ? window.reportCardsData() : window.reportCardListData; } catch (e) { l = null; }
    if (!l || !l.length) {
      try {
        if (window.QC_POOL && window.QC_POOL.badCards) {
          l = window.QC_POOL.badCards().map(function (c) {
            return {
              id: c.reportCardId, name: c.name, sex: c.gender, birth: c.birth, idNo: c.idNo,
              site: c.site, icd10: c.icd10, diagnosisDate: c.diagnosisDate,
              reportUnit: c.org, region: c.region,
              checkStatus: c.cardStatus, auditStatus: c.auditStatus, cardType: ''
            };
          });
        }
      } catch (e) { l = null; }
    }
    return l || [];
  }
  function cardOf(cardId) {
    var list = cardList();
    for (var i = 0; i < list.length; i++) if (list[i].id === cardId) return list[i];
    return null;
  }
  function cardVersion(cardId) {
    try {
      if (typeof window.getCardRevisions === 'function') {
        var r = window.getCardRevisions(cardId);
        return (r && r.length) ? r.length : 1;
      }
    } catch (e) {}
    return 1;
  }

  /* ---------------- 状态文案 ---------------- */
  var STAGE_TEXT = { pending: '待处理', rectifying: '处理中', reviewing: '处理中', done: '已完成', cancelled: '已撤销' };
  var PROGRESS_TEXT = { pending: '待处理', rectifying: '待处理', reviewing: '已处理', done: '已完成', cancelled: '已撤销' };
  var STAGE_BADGE = { pending: 'badge-warning', rectifying: 'badge-info', reviewing: 'badge-warning', done: 'badge-success', cancelled: 'badge-muted' };
  /* 进度三节点（2026-12-04）：待处理 → 已处理 → 待复核。
     处理人提交处理结果前 = 待处理；提交后进到待复核，前两节点点亮——
     审核人一打开工单就能看出「处理人已经处理过了」，不用再去翻审核记录。
     已撤销时三节点全部置灰。 */
  var PROGRESS_NODES = ['待处理', '已处理', '待复核'];
  function progressHtml(t) {
    var cur = 0;
    if (t.stage === 'reviewing') cur = 2;
    else if (t.stage === 'done') cur = 3;
    var html = '<div class="cat-progress">';
    for (var i = 0; i < PROGRESS_NODES.length; i++) {
      var cls = 'cat-pnode';
      if (t.stage === 'cancelled') cls += ' cat-pnode-off';
      else if (i < cur) cls += ' cat-pnode-done';
      else if (i === cur) cls += ' cat-pnode-cur';
      html += '<span class="' + cls + '">' + PROGRESS_NODES[i] + '</span>';
      if (i < PROGRESS_NODES.length - 1) {
        html += '<i class="cat-pline' + (i < cur && t.stage !== 'cancelled' ? ' cat-pline-done' : '') + '"></i>';
      }
    }
    return html + '</div>';
  }

  load();
  /* 先撤销 12-03 遗留的测试工单，再铺演示态——顺序不能反：
     否则 4 张卡都被旧工单占着，mixDemoData 找不到能落的卡。 */
  retireLegacyTickets();
  mixDemoData();

  /* 演示工单已移除：真实派单从错卡对账行内「审核」发起，不再预置占位单。 */

  /* 存储体检与修复：本地存储被撑爆时，先压缩本模块相关的冗余数据。
     背景：早期版本给旧工单补审核记录时，审核库写入失败是静默的，导致工单上的
     auditId 存不下来 → 每次刷新都再补一条同样内容的记录，无限累积直到撑爆配额。

     压缩规则（尽量保留有价值的数据）：
       ① 带 woId 的记录（工单产生的）：同一工单只留最后一条；
       ② history 为空的记录（从未被审核过的种子记录）：全部保留；
       ③ 其余有审核历史的记录：只保留最近 N 条（其余是重复补出来的僵尸）。
     不碰其它模块的 storage key。 */
  function compactRecords(recs, keepHistory) {
    var keep = [], seen = {}, noHistory = [], withHistory = [];
    recs.forEach(function (r) {
      if (!r.woId) { (r.history && r.history.length ? withHistory : noHistory).push(r); return; }
      var prev = seen[r.woId];
      if (prev) { keep[keep.indexOf(prev)] = r; seen[r.woId] = r; return; }
      seen[r.woId] = r; keep.push(r);
    });
    if (withHistory.length > keepHistory) withHistory = withHistory.slice(-keepHistory);
    return keep.concat(noHistory, withHistory);
  }

  function storageDoctor(opts) {
    opts = opts || {};
    var report = { dupRemoved: 0, orphanRemoved: 0, ticketsTrimmed: 0, rqcKbBefore: 0, rqcKbAfter: 0, freed: false };
    try {
      var db = window.RQC && window.RQC.db ? window.RQC.db() : null;
      if (db && db.records) {
        report.rqcKbBefore = Math.round(JSON.stringify(db.records).length / 1024);
        var alive = {};
        DB.tickets.forEach(function (t) { alive[t.id] = 1; });
        /* 工单已不存在的关联记录算僵尸 */
        var pre = db.records.filter(function (r) { return !(r.woId && !alive[r.woId]); });
        report.orphanRemoved = db.records.length - pre.length;
        /* 审核库过大时才压缩历史，正常的量级不动 */
        var keepHistory = report.rqcKbBefore > 400 ? 30 : 200;
        var compacted = compactRecords(pre, keepHistory);
        report.dupRemoved = pre.length - compacted.length;
        db.records = compacted;
        report.rqcKbAfter = Math.round(JSON.stringify(db.records).length / 1024);
      }
      /* 已撤销/已完成的工单只保留最近 30 张 */
      var closed = DB.tickets.filter(function (t) { return t.stage === 'cancelled' || t.stage === 'done'; });
      if (closed.length > 30) {
        closed.sort(function (a, b) { return String(a.updatedAt) < String(b.updatedAt) ? 1 : -1; });
        var dropIds = {};
        closed.slice(30).forEach(function (t) { dropIds[t.id] = 1; report.ticketsTrimmed++; });
        DB.tickets = DB.tickets.filter(function (t) { return !dropIds[t.id]; });
      }
      if (opts.persist !== false) {
        /* 直接落盘，不再回调 save()（save 里有重入保护，这里也要避免相互触发） */
        try { if (window.RQC.save) window.RQC.save(); } catch (e) {}
        try { localStorage.setItem(LS_KEY, JSON.stringify({ tickets: DB.tickets.map(stripProcessing) })); } catch (e2) {}
      }
      report.freed = report.dupRemoved > 0 || report.orphanRemoved > 0 || report.ticketsTrimmed > 0;
      return report;
    } catch (e) { return report; }
  }


  /* 本地存储占用统计：定位「空间不足」到底被谁占了 */
  function storageInfo() {
    var items = [], total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        var v = localStorage.getItem(k) || '';
        var kb = Math.round((k.length + v.length) / 1024);
        total += kb;
        items.push({ key: k, kb: kb });
      }
    } catch (e) { return { items: [], totalKB: 0, error: String(e && e.message || e) }; }
    items.sort(function (a, b) { return b.kb - a.kb; });
    return { items: items, totalKB: total };
  }

  /* ========== 配额不足时的一次性回收 ==========
     只清「可再生成」的键，白名单显式列出，不按大小猜、不按时间猜。
     审核工单、审核记录、随访、报告卡、指标字典这些业务数据一律不在名单内，
     即使它们也很大、即使看起来像缓存。 */
  var RECLAIM_PATTERNS = [
    'jx.sh.',                            /* 数据共享演示数据：模块自带 _reset 会整片清掉 */
    'jx.analysis.snapshots.v1',          /* 分析快照，可由当前数据重算 */
    'jx.analysis.indicator.snapshot.v1', /* 指标分析快照，同上 */
    'jx.analysis.opLogs.',               /* 分析操作日志 */
    'jx.analysis.exportTasks.v1',        /* 导出任务记录 */
    'jx.qcc.perf.eventsPreset.v1',       /* 下钻预设筛选，一次性 */
    'jx.qcc.retro.feedback.v1',          /* 规则库回填预设，一次性 */
    'jx_ocr_history_v1',                 /* OCR 识别历史 */
    'hd-theme'                           /* 首页主题 */
  ];
  /* 兜底保护：这些前缀下的键即使命中白名单也不删 */
  var PROTECTED_PATTERNS = ['card-audit-ticket', 'rqc-db', 'registration-qc', 'msrl-db',
    'dcl-db', 'jx.fu.', 'fa-store', 'jx.sp.', 'jx.death-stats', 'jx.mrqc', 'jx.link-analysis'];

  function reclaimRegenerable() {
    var removed = [], freed = 0;
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      keys.forEach(function (k) {
        if (!k) return;
        var hit = false;
        for (var j = 0; j < RECLAIM_PATTERNS.length; j++) {
          var p = RECLAIM_PATTERNS[j];
          if (k === p || k.indexOf(p) === 0) { hit = true; break; }
        }
        if (!hit) return;
        for (var m = 0; m < PROTECTED_PATTERNS.length; m++) {
          if (k.indexOf(PROTECTED_PATTERNS[m]) === 0) return;
        }
        var v = localStorage.getItem(k) || '';
        try { localStorage.removeItem(k); removed.push(k); freed += k.length + v.length; } catch (e) {}
      });
    } catch (e) {}
    return { removed: removed, freedKB: Math.round(freed / 1024) };
  }

  /* 旧工单补齐审核记录关联：老版本派单没写 auditId，导致这些单在「审核记录」里查不到。
     幂等：先按工单号（记录上的 woId）找回已有记录，找到就只把 auditId 写回工单，不再新建。
     之前的实现在保存失败时会每次刷新都重复补一条，把本地存储撑爆——这里按 woId 去重。 */
  function migrateAuditLinks() {
    if (!window.RQC_API || !window.RQC_API.createRecord) return 0;
    var recs = [];
    try { recs = (window.RQC && window.RQC.db) ? (window.RQC.db().records || []) : []; } catch (e) { return 0; }
    var byWo = {};
    recs.forEach(function (r) { if (r.woId) byWo[r.woId] = r; });
    var n = 0;
    DB.tickets.forEach(function (t) {
      if (t.auditId) return;
      var exist = byWo[t.id];
      if (exist) { t.auditId = exist.auditId; t.auditSynced = exist.status; n++; return; }
      try {
        var id = window.RQC_API.createRecord(caseIdOfCard(t.cardId), toRqcStatus(t.auditStatus || '待定'),
          t.issue, t.creator ? t.creator.name : '', '编码错误', t.id, {
            handler: t.handler ? t.handler.name : '',
            machineStatus: t.machineStatus || ''
          });
        if (id) { t.auditId = id; t.auditSynced = t.auditStatus || '待定'; n++; }
      } catch (e) { /* 单条失败不影响其它 */ }
    });
    if (n) save();
    return n;
  }
  /* 清理迁移/派单可能造成的重复审核记录：同一 woId 只保留最后一条，其余移除。
     只动带 woId 的记录（工单产生的），不碰 RQC 自带的种子记录。
     storageDoctor() 已覆盖这个场景，这里保留为兼容入口。 */
  function dedupeAuditRecords() {
    return storageDoctor({ persist: true }).dupRemoved;
  }



  /* ---------------- 对外出口（供调试/其它模块） ---------------- */
  window.CAT = {
    /* 构建号：改版后用它在控制台自查浏览器加载的是哪一版（CAT.build） */
    build: '2026-12-04T11:31 layout-v5',
    pageId: PAGE,
    db: function () { return DB; },
    tickets: function () { return DB.tickets.slice(); },
    currentUser: currentUser,
    ticketOfCard: ticketOfCard,
    openDispatch: function (cardId) { openDispatch(cardId); },
    openTicket: function (ticketId) { openTicket(ticketId); },
    refresh: function () { refreshList(); },
    /* 错卡对账融合接口：顶部待办区 + 行内「审核」按钮 */
    renderTodoBlock: renderTodoBlock,
    rowActionHtml: rowActionHtml,
    /* 错卡对账列表「审核状态 / 处理状态 / 审核时间」三列：按卡+病例派生 */
    cardAuditStatus: cardAuditStatus,
    cardHandleStatus: cardHandleStatus,
    cardAuditTime: cardAuditTime,
    /* 「上报数据管理 ▸ 我的待办」页签：整页渲染 + 待办条数（供页签徽标用） */
    renderTodoPage: todoPageHtml,
    todoCount: function () { return todoItems(currentUser().account).items.length; },
    /* openQuery 已随工单查询页删除（2026-12-04） */
    /* 存储诊断与清理（工单记录弹窗里的「存储诊断」按钮同款接口） */
    storageInfo: storageInfo,
    storageDoctor: storageDoctor,
    reclaimStorage: reclaimRegenerable,
    openStorageDialog: openStorageDialog,
    reset: function () { DB.tickets = []; save(); toast('审核工单已清空'); }
  };

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .cat-todo{margin-bottom:12px;border:1px solid #dfe7f1;border-radius:8px;background:#fff;box-shadow:0 1px 3px rgba(16,40,70,.06)}',
    '#pageContainer .cat-todo-head{display:flex;align-items:center;gap:8px;padding:9px 14px;border-bottom:1px solid #eef2f7;font-size:13px;font-weight:600;color:#1b2432}',
    '#pageContainer .cat-todo-head .n{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;padding:0 6px;border-radius:9px;background:#e8f1fb;color:#2f6fd0;font-size:12px}',
    '#pageContainer .cat-todo-head .sp{margin-left:auto;font-weight:400;font-size:12px;color:#94a3b8}',
    '#pageContainer .cat-todo-list{max-height:300px;overflow:auto}',
    '#pageContainer .cat-todo-item{display:flex;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid #f3f6fa;font-size:12.5px}',
    '#pageContainer .cat-todo-item:last-child{border-bottom:0}',
    '#pageContainer .cat-todo-item .cid{font-family:Consolas,monospace;color:#2f6fd0;cursor:pointer;font-weight:600}',
    '#pageContainer .cat-todo-item .txt{flex:1;min-width:0;color:#475467;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#pageContainer .cat-todo-item .tm{color:#94a3b8;font-size:12px;white-space:nowrap}',
    '#pageContainer .cat-todo-empty{padding:14px;color:#94a3b8;font-size:12.5px;text-align:center}',
    '#pageContainer .cat-todo-tbl td{padding:8px 10px}',
    '#pageContainer .cat-todo-tbl td.cat-tbl-issue{max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    /* 进度与徽标在弹窗里也会用到（弹窗挂在 body 上），所以不加 #pageContainer 前缀 */
    '.cat-progress{display:flex;align-items:center;gap:0;font-size:12px;flex-wrap:wrap;row-gap:6px}',
    '.cat-pnode{padding:2px 10px;border-radius:10px;background:#f2f5f9;color:#98a2b3;white-space:nowrap;line-height:1.6}',
    '.cat-pnode-done{background:#e8f5ee;color:#0f8a4a}',
    '.cat-pnode-cur{background:#e8f1fb;color:#2f6fd0;font-weight:600}',
    '.cat-pnode-off{background:#f2f5f9;color:#c0c8d2;text-decoration:line-through}',
    '.cat-pline{display:inline-block;width:22px;height:2px;background:#e4e9f0;margin:0 6px;vertical-align:middle}',
    '.cat-pline-done{background:#7fc7a0}',
    '.cat-badge{display:inline-block;margin-left:4px;padding:1px 6px;border-radius:9px;font-size:11px;white-space:nowrap}',
    '.cat-badge-wait{background:#fff4e5;color:#b54708;border:1px solid #fed7a8}',
    '.cat-badge-ok{background:#e8f5ee;color:#0f8a4a;border:1px solid #b7e4c9}',
    '.cat-badge-rev{background:#eef2ff;color:#3b4fd0;border:1px solid #c7d0ff}',
    '.cat-overlay{position:fixed;inset:0;background:rgba(16,30,50,.45);z-index:1200;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto}',
    '.cat-modal{width:100%;max-width:760px;background:#fff;border-radius:10px;box-shadow:0 18px 48px rgba(9,26,48,.28);overflow:hidden}',
    '.cat-modal.cat-modal-wide{max-width:920px}',
    '.cat-modal.cat-modal-xl{max-width:1180px}',
    '.cat-tbl td,.cat-tbl th{white-space:nowrap;padding:7px 8px}',
    '.cat-tbl td.cat-tbl-issue{max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cat-tbl .badge{white-space:nowrap}',
    '.cat-tbl .cat-progress{flex-wrap:nowrap;font-size:11px}',
    '.cat-tbl .cat-pnode{padding:1px 6px}',
    '.cat-tbl .cat-pline{width:8px;margin:0 2px}',
    '.cat-modal-head{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid #eef2f7;font-size:15px;font-weight:600;color:#1b2432}',
    '.cat-modal-head .x{margin-left:auto;border:0;background:none;font-size:18px;color:#98a2b3;cursor:pointer;line-height:1}',
    '.cat-modal-body{padding:16px 18px;max-height:calc(100vh - 220px);overflow:auto}',
    '.cat-modal-foot{display:flex;gap:8px;justify-content:flex-end;padding:12px 18px;border-top:1px solid #eef2f7;background:#fafcfe}',
    '.cat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    '.cat-grid .full{grid-column:1/-1}',
    '.cat-field label{display:block;font-size:12px;color:#667085;margin-bottom:5px}',
    '.cat-field select,.cat-field input,.cat-field textarea{width:100%;height:34px;border:1px solid #d1d8e0;border-radius:5px;padding:0 9px;font-size:13px;color:#1b2432;background:#fff}',
    '.cat-field input[type=checkbox]{width:auto;height:auto;min-height:0;padding:0;margin:0 6px 0 0;vertical-align:-2px}',
    '.cat-field label.cat-check{display:flex;align-items:center;gap:2px;font-size:13px;color:#1b2432;cursor:pointer}',
    '.cat-field textarea{height:auto;padding:8px 9px;resize:vertical;line-height:1.6}',
    '.cat-field select:disabled,.cat-field input:disabled{background:#f5f7fa;color:#98a2b3}',
    '.cat-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 14px;padding:12px 14px;background:#f8fafc;border:1px solid #eef2f7;border-radius:6px;font-size:12.5px}',
    '.cat-kv .k{color:#94a3b8;margin-right:6px}',
    '.cat-kv .v{color:#1b2432}',
    '.cat-sec{margin-top:14px}',
    '.cat-sec-title{font-size:13px;font-weight:600;color:#344054;margin-bottom:8px;display:flex;align-items:center;gap:8px}',
    '.cat-timeline{border-left:2px solid #eef2f7;margin-left:6px;padding-left:14px}',
    '.cat-tl-item{position:relative;padding-bottom:12px;font-size:12.5px}',
    '.cat-tl-item:last-child{padding-bottom:0}',
    '.cat-tl-item::before{content:"";position:absolute;left:-20px;top:4px;width:7px;height:7px;border-radius:50%;background:#c7d2e0}',
    '.cat-tl-item.on::before{background:#2f6fd0}',
    '.cat-tl-item .act{color:#1b2432;font-weight:600}',
    '.cat-tl-item .meta{color:#94a3b8;font-size:12px;margin-top:2px}',
    '.cat-tl-item .note{color:#475467;margin-top:4px;white-space:pre-wrap;line-height:1.6}',
    '.cat-hint{padding:10px 12px;background:#f0f7ff;border:1px solid #d6e6fb;border-radius:6px;font-size:12.5px;color:#3a5a80;line-height:1.65}',
    '.cat-warn{padding:10px 12px;background:#fff8ec;border:1px solid #fde3b8;border-radius:6px;font-size:12.5px;color:#8a5a12;line-height:1.65}',
    '.cat-err{color:#b42335;font-size:12px;margin-top:4px;display:none}',
    '.cat-err.on{display:block}',
    /* 报错信息（需求 9.1）：与报告卡详情页的红框同构 */
    '.cat-errbox{background:#fee2e2;border:1px solid #fca5a5;border-radius:6px;padding:10px 12px;font-size:12px;line-height:1.9;color:#7f1d1d}',
    '.cat-errbox-hd{color:#b91c1c;font-weight:600;font-size:12.5px;margin-bottom:4px}',
    '.cat-errline{padding:3px 0}',
    '.cat-errline .btn-link{font-size:12px;padding:0 4px;vertical-align:baseline}',
    /* 处理人的三步流程条（修改元数据 → 填报状态 → 提交复核） */
    '.cat-steps{display:flex;flex-direction:column;gap:8px}',
    '.cat-step{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid #eef2f7;border-radius:6px;background:#fafcfe}',
    '.cat-step i{flex:0 0 20px;height:20px;border-radius:50%;background:#e2e8f0;color:#667085;font-style:normal;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}',
    '.cat-step b{display:block;font-size:13px;color:#1b2432;margin-bottom:2px}',
    '.cat-step span{font-size:12px;color:#667085;line-height:1.6}',
    '.cat-step.cur{border-color:#bcd3f5;background:#f2f7ff}',
    '.cat-step.cur i{background:#2f6fd0;color:#fff}',
    '.cat-step.done i{background:#0f8a4a;color:#fff}',
    '.cat-tbl{width:100%;border-collapse:collapse;font-size:12.5px}',
    '.cat-tbl th,.cat-tbl td{border:1px solid #eef2f7;padding:7px 9px;text-align:left;vertical-align:top}',
    '.cat-tbl th{background:#f8fafc;color:#667085;font-weight:600;white-space:nowrap}',
    '.cat-diff{font-family:Consolas,monospace;font-size:12px;color:#475467}',
    '.cat-diff .old{color:#b42335;text-decoration:line-through;margin-right:6px}',
    '.cat-diff .new{color:#0f8a4a}',
    '.cat-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('cat-style')) return;
    var s = document.createElement('style');
    s.id = 'cat-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  injectCss();

  /* ==================== 弹窗框架 ==================== */
  function closeModals() {
    var list = document.querySelectorAll('.cat-overlay');
    for (var i = 0; i < list.length; i++) list[i].parentNode.removeChild(list[i]);
  }
  function openModal(title, bodyHtml, footHtml, wide) {
    closeModals();
    var mask = document.createElement('div');
    mask.className = 'cat-overlay';
    var cls = 'cat-modal';
    if (wide === 'xl') cls += ' cat-modal-xl';
    else if (wide) cls += ' cat-modal-wide';
    mask.innerHTML = '<div class="' + cls + '">' +
      '<div class="cat-modal-head"><span>' + E(title) + '</span><button class="x" data-cat="cat:close">×</button></div>' +
      '<div class="cat-modal-body">' + bodyHtml + '</div>' +
      '<div class="cat-modal-foot">' + footHtml + '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeModals(); });
    return mask;
  }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function setErr(root, id, msg) {
    var el = q('#' + id, root);
    if (!el) return;
    if (msg) { el.textContent = msg; el.classList.add('on'); }
    else { el.textContent = ''; el.classList.remove('on'); }
  }

  /* ==================== 发起审核弹窗 ==================== */
  var dispatchDraft = null;

  function openDispatch(cardId) {
    var card = cardOf(cardId);
    if (!card) { toast('未找到该报告卡', 'error'); return; }
    if (!canDispatch()) { toast('当前账号没有审核派单权限', 'error'); return; }
    var exist = ticketOfCard(cardId);
    if (exist) { openTicket(exist.id); return; }
    /* 不因「已核对 / 合并卡」拦派单：人工发现问题也要能发起审核（方案 1 节允许）。
       卡片是否可编辑交给处理人改卡时的既有规则判断。 */
    var cu = currentUser();
    var city = cityOfCard(card);
    var dist = districtOfCard(card);
    var prov = '江西省';
    var orgName = plain(card.reportUnit);
    var orgHit = null;
    var orgs = orgsOf(prov, city, dist);
    for (var i = 0; i < orgs.length; i++) if (orgs[i].name === orgName) { orgHit = orgs[i]; break; }
    if (!orgHit) {
      var all = orgsOf('', '', '');
      for (var j = 0; j < all.length; j++) if (all[j].name === orgName) { orgHit = all[j]; break; }
    }
    /* 机构目录里没有该报告机构（目录只维护了部分单位）时，退到同区划/同市的第一家启用机构作默认，
       审核人可在弹窗里改选；不臆造不存在的机构。 */
    if (!orgHit) {
      var cand = orgsOf(prov, city, dist);
      if (!cand.length) cand = orgsOf(prov, city, '');
      if (!cand.length) cand = orgsOf(prov, '', '');
      if (cand.length) orgHit = cand[0];
    }
    dispatchDraft = {
      cardId: cardId,
      province: prov,
      city: city,
      district: dist,
      street: '',
      orgId: orgHit ? String(orgHit.id) : '',
      userId: '',
      userTouched: false,
      opinion: '',
      verdict: '需核实修改',
      auditStatus: auditStatusOptions()[0] || '待定'
    };
    renderDispatch();
  }

  function orgOptionsHtml(d) {
    var list = orgsOf(d.province, d.city, d.district);
    /* 该区划下没有机构（例如卡片区划细到街道、机构目录只到市）时，退回市级范围，
       避免「请先选择机构」把流程卡死 */
    if (!list.length && d.district) list = orgsOf(d.province, d.city, '');
    if (!list.length && d.city) list = orgsOf(d.province, '', '');
    var html = '<option value="">请选择机构</option>';
    list.forEach(function (h) {
      html += '<option value="' + E(h.id) + '"' + (String(h.id) === String(d.orgId) ? ' selected' : '') + '>' + E(h.name) + '</option>';
    });
    return html;
  }
  /* 当前机构下的候选处理人（按姓名排序，顺序稳定） */
  function userOptionsList(d) {
    var orgName = '';
    var list = orgsOf('', '', '');
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(d.orgId)) { orgName = list[i].name; break; }
    if (!orgName) return [];
    var res = usersOfOrg(orgName, d.city);
    return res.list.slice().sort(function (a, b) { return String(a.name) < String(b.name) ? -1 : 1; });
  }
  function userOptionsHtml(d) {
    var sorted = userOptionsList(d);
    if (!sorted.length) {
      var hasOrg = String(d.orgId || '') !== '';
      return {
        html: '<option value="">' + (hasOrg ? '该机构暂无可用账号' : '请先选择机构') + '</option>',
        fallback: false, empty: hasOrg
      };
    }
    /* 首次打开默认选中第一个候选（省一次点选）；用户手动选了「不指定」后不再回填 */
    if (!d.userId && !d.userTouched) d.userId = String(sorted[0].account);
    var html = '<option value="">不指定处理人</option>';
    sorted.forEach(function (u) {
      html += '<option value="' + E(u.account) + '"' + (String(u.account) === String(d.userId) ? ' selected' : '') + '>' +
        E(u.name) + '（' + E(u.account) + '·' + E(u.roleName || u.role || '') + '）</option>';
    });
    return { html: html, fallback: false, empty: false };
  }

  /* 该卡的冲突数量：取多源对账日志里同一病例「存在冲突」的条数（MRL 的库）。
     取不到（对账模块未加载 / 该卡不在错卡池）时返回 0，界面显示「无」。 */
  function conflictCountOf(cardId) {
    try {
      var db = (window.MRL && window.MRL.db) ? window.MRL.db() : null;
      var logs = db && db.logs ? db.logs : [];
      var caseId = '';
      try { caseId = window.QC_POOL ? window.QC_POOL.caseIdOf(cardId) : ''; } catch (e) { caseId = ''; }
      if (!caseId) return 0;
      return logs.filter(function (l) {
        return String(l.caseId) === String(caseId) && l.conflictStatus === '存在冲突';
      }).length;
    } catch (e) { return 0; }
  }

  /* 报错信息（需求 9.1）：审核弹窗里必须先看到「这张卡到底错在哪」。
     数据优先级与报告卡详情页一致：卡上的校验错误（card.errors）优先，
     没有才用该病例的对账冲突兜底，版式照抄详情页——红框、一行一条、可立即定位。 */
  function errLinesOf(cardId, card) {
    var errs = (card && card.errors) || [];
    if (errs.length) {
      return errs.map(function (e) {
        var step = e.step === 0 ? '发病人口信息' : (e.step === 1 ? '肿瘤报告信息' : '随访报告信息');
        var field = e.field || '系统校验';
        return { tag: step, field: field, msg: e.msg || '', jump: field !== '系统校验' };
      });
    }
    /* 卡上没有校验错误：把该病例的对账冲突写成同构的一行 */
    var caseId = caseIdOfCard(cardId);
    var logs = [];
    try {
      var db = (window.MRL && window.MRL.db) ? window.MRL.db() : null;
      logs = (db && db.logs ? db.logs : []).filter(function (l) {
        return String(l.caseId) === String(caseId) && l.conflictStatus !== '无冲突';
      });
    } catch (e) { logs = []; }
    return logs.map(function (l) {
      var src = String(l.srcValue == null ? '' : l.srcValue);
      var cv = String(l.caseValue == null ? '' : l.caseValue);
      var msg = src === ''
        ? '来源值为空，主记录为「' + (cv || '—') + '」'
        : ('来源值「' + src + '」≠ 主记录「' + cv + '」');
      return { tag: l.sourceType || '对账', field: l.fieldType || '—', msg: msg, jump: true };
    });
  }
  function errBlockHtml(cardId, card) {
    var lines = errLinesOf(cardId, card);
    var head = '<div class="cat-sec-title">报错信息' +
      '<span style="font-weight:400;font-size:12px;color:#94a3b8">' +
        (lines.length ? '共 ' + lines.length + ' 项 · 来源与报告卡详情页一致' : '该卡暂无校验错误，也没有对账冲突') +
      '</span></div>';
    if (!lines.length) return '<div class="cat-sec">' + head + '</div>';
    var rows = lines.map(function (x) {
      return '<div class="cat-errline">' +
        '<b>[' + E(x.tag) + '] ' + E(x.field) + '：</b>' + E(x.msg) +
        '</div>';
    }).join('');
    return '<div class="cat-sec">' + head +
      '<div class="cat-errbox">' +
        '<div class="cat-errbox-hd">⚠ 校验错误：' + E(cardId) + (card && card.name ? ' - ' + E(plain(card.name)) : '') + '</div>' +
        rows +
      '</div></div>';
  }

  function renderDispatch() {
    var d = dispatchDraft;
    var card = cardOf(d.cardId);
    var cu = currentUser();
    var us = userOptionsHtml(d);
    var statusOpts = auditStatusOptions().map(function (v) {
      return '<option' + (v === d.auditStatus ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
    /* 表头只留 姓名 / 报告机构 / 冲突数量（其余信息在报告卡详情里看） */
    var cf = conflictCountOf(d.cardId);
    /* 只有「驳回」才需要整改责任人，才显示指派处理人；
       通过 / 待定 不指派，状态先选、指派区跟着显隐（2026-12-03） */
    var needHandler = (d.auditStatus === '驳回');
    var handlerSec = needHandler
      ? '<div class="cat-sec"><div class="cat-sec-title">指派处理人' +
          '<span style="font-weight:400;font-size:12px;color:#94a3b8">选地区自动带出机构与人员</span></div>' +
          '<div class="cat-grid">' +
            '<div class="cat-field full"><label>地区（省 › 市 › 区县 › 街道）</label>' +
              '<select data-cat="cat:region">' + regionOptionsHtml(d) + '</select></div>' +
            '<div class="cat-field"><label>机构</label><select data-cat="cat:org">' + orgOptionsHtml(d) + '</select></div>' +
            '<div class="cat-field"><label>处理人</label><select data-cat="cat:user">' + us.html + '</select>' +
              '<div class="cat-err" id="catErrUser"></div></div>' +
          '</div>' +
          (us.fallback ? '<div class="cat-warn" style="margin-top:8px">该机构暂无可用账号，已列出同市可选人员；如需精确到机构，请先在「系统管理 › 用户管理」维护成员。</div>' : '') +
        '</div>'
      : '';
    var body =
      '<div class="cat-kv">' +
        '<div><span class="k">姓名</span><span class="v">' + E(card.name) + '</span></div>' +
        '<div><span class="k">报告机构</span><span class="v">' + E(plain(card.reportUnit) || '—') + '</span></div>' +
        '<div><span class="k">冲突数量</span><span class="v">' + (cf ? '<b style="color:#b42335">' + cf + '</b> 条' : '无') + '</span></div>' +
      '</div>' +
      /* 报错信息（需求 9.1）：审核要先看清「这张卡到底错在哪」再定结论，
         数据与报告卡详情页同一份（card.errors），没有校验错误时用对账冲突兜底。 */
      errBlockHtml(d.cardId, card) +
      /* 审核状态放最上面：先定结论，再决定要不要指派 */
      '<div class="cat-sec"><div class="cat-sec-title">审核状态 <span style="color:#b42335">*</span></div>' +
        '<div class="cat-field"><select data-cat="cat:audit-status">' + statusOpts + '</select></div>' +
      '</div>' +
      handlerSec +
      '<div class="cat-sec"><div class="cat-sec-title">审核意见</div>' +
        '<div class="cat-field"><textarea data-cat="cat:opinion" rows="4" placeholder="说明发现的问题与整改要求，例：诊断编码与病理报告不一致，请核对并更正 ICD-10，补充核对依据。">' + E(d.opinion) + '</textarea>' +
        '<div class="cat-err" id="catErrOpinion"></div></div>' +
      '</div>' +
      /* 审核记录直接放进审核弹窗（2026-12-04）：不再单独占一个页签/入口，
         派单前就能看到这张卡历史上被谁审过、结论和意见是什么。 */
      recordsSectionHtml(d.cardId) +
      '<div class="cat-sec"><div class="cat-kv">' +
        '<div><span class="k">审核人</span><span class="v">' + E(cu.name) + '</span></div>' +
        '<div><span class="k">审核时间</span><span class="v">' + E(nowStr()) + '</span></div>' +
      '</div></div>';

    var foot = '<button class="btn btn-ghost" data-cat="cat:close">取消</button>' +
      '<button class="btn btn-primary" data-cat="cat:dispatch-ok">确定并派单</button>';
    openModal('发起审核 · ' + d.cardId, body, foot, true);
  }

  /* 重新渲染时保留已填内容 */
  function syncDraftFromDom() {
    var d = dispatchDraft;
    if (!d) return;
    var op = q('[data-cat="cat:opinion"]');
    var st = q('[data-cat="cat:audit-status"]');
    if (op) d.opinion = op.value;
    if (st) d.auditStatus = st.value;
  }

  function doDispatch() {
    var d = dispatchDraft;
    if (!d) return;
    syncDraftFromDom();
    /* 只有「驳回」需要整改责任人；通过 / 待定 不指派、不兜底选人 */
    var needHandler = (toRqcStatus(d.auditStatus || '待定') === '驳回');
    var userSel = q('[data-cat="cat:user"]');
    var account = (needHandler && userSel) ? userSel.value : '';
    /* 处理人不强制填写：未选时按当前机构第一个启用账号兜底，仍没有就记为「待指派」。
       用户显式选了「不指定」则不加兜底。改派功能已删除，派给谁就是谁。 */
    if (needHandler && !account && !d.userTouched) {
      var cand = userOptionsList(d);
      if (cand.length) account = String(cand[0].account);
    }
    setErr(document, 'catErrUser', '');
    if (!String(d.opinion || '').trim()) { setErr(document, 'catErrOpinion', '请填写审核意见'); return; }
    setErr(document, 'catErrOpinion', '');
    var card = cardOf(d.cardId);
    if (!card) { toast('报告卡已不存在', 'error'); return; }
    if (ticketOfCard(d.cardId)) { toast('该报告卡已有在途工单', 'error'); closeModals(); refreshList(); return; }

    var list = listOf('userData');
    var u = null;
    for (var i = 0; i < list.length; i++) if (String(list[i].account) === String(account)) { u = list[i]; break; }
    if (account && !u) { setErr(document, 'catErrUser', '处理人账号不存在'); return; }
    if (u && u.status !== 'enabled') { setErr(document, 'catErrUser', '该账号已停用'); return; }

    var orgName = '';
    var all = orgsOf('', '', '');
    for (var j = 0; j < all.length; j++) if (String(all[j].id) === String(d.orgId)) { orgName = all[j].name; break; }

    var cu = currentUser();
    var now = nowStr();
    var t = {
      id: newTicketId(),
      cardId: d.cardId,
      cardName: plain(card.name),
      cardOrg: plain(card.reportUnit),
      cardRegion: plain(card.region),
      issue: String(d.opinion).trim(),
      verdict: d.verdict || '需核实修改',
      auditStatus: toRqcStatus(d.auditStatus || '待定'),
      machineStatus: plain(card.checkStatus),
      stage: 'pending',
      creator: { account: cu.account, name: cu.name, role: cu.role, org: cu.org },
      handler: (needHandler && u)
        ? { account: u.account, name: u.name, role: u.roleName || u.role || '', org: u.org || orgName, region: u.region || '', dept: u.dept || '', phone: u.phone || '' }
        : { account: '', name: needHandler ? '待指派' : '—', role: '', org: orgName || '', region: '', dept: '', phone: '' },
      reviewer: { account: cu.account, name: cu.name, role: cu.role, org: cu.org },
      createdAt: now,
      updatedAt: now,
      acceptedAt: '',
      submittedAt: '',
      closedAt: '',
      round: 0,
      baseVersion: cardVersion(d.cardId),
      /* 派单时的上报源数据版本（基数）：处理人改元数据后版本号会涨，
         「有没有真的改过」靠 current > baseSourceVersion 判断。 */
      baseSourceVersion: (function () {
        try {
          var s = sourceRecordOfCard(d.cardId);
          return s ? Number(s.version) || 1 : 0;
        } catch (e) { return 0; }
      })(),
      submitVersion: '',
      submitCheck: '',
      fixNote: '',
      noFix: false,
      log: [{
        action: '派单', by: cu.name, role: cu.role, org: cu.org, time: now,
        note: (DEMO_CARDS.indexOf(String(d.cardId)) >= 0 ? '演示：' : '') + ((needHandler && u) ? '指派给 ' + u.name + '（' + u.account + '·' + (u.org || orgName) + '）'
          : (needHandler ? '未指定处理人' : '无需指派（审核状态为' + toRqcStatus(d.auditStatus || '待定') + '）'))
      }]
    };
    DB.tickets.unshift(t);
    save();
    /* 派单同时新增一条审核记录，审核状态取派单时选的字典项 */
    newAuditRecord(t);
    closeModals();
    dispatchDraft = null;
    toast('已派单：' + t.id + ' → ' + (u ? u.name : '待指派'));
    refreshList();
  }

  /* ==================== 工单详情弹窗 ==================== */
  /* 审核状态（业务口径，与报告卡的核对状态区分开）：
     派单即「需核实修改」→ 提交复核「待复核」→ 通过「已核实」/ 退回「需核实修改」/ 撤销「已撤销」。 */
  function auditStatusText(t) {
    if (!t) return '未审核';
    if (t.stage === 'cancelled') return '已撤销';
    if (t.stage === 'done') return '已核实';
    if (t.stage === 'reviewing') return '待复核';
    return '需核实修改';
  }
  /* 审核状态徽标配色：按字典项名判定，未知项走中性色 */
  function auditStatusBadge(t) {
    var s = (t && t.auditStatus) || auditStatusText(t);
    if (/通过|已核实|完成/.test(s)) return 'badge-success';
    if (/驳回|退回|需核实|待整改/.test(s)) return 'badge-danger';
    if (/待定|待复核|待处理/.test(s)) return 'badge-warning';
    return 'badge-muted';
  }

  /* 错卡对账列表用的审核状态（与工单详情同口径）：
     ① 有在途工单 → 工单审核状态（派单即「待定」，驳回「驳回」）；
     ② 已结单 → 结单时的审核状态（「通过」）；
     ③ 无工单 → 该病例最新一条审核记录状态（旧数据 / 其它入口产生的记录）；
     ④ 都没有 → 待定。 */
  function cardAuditStatus(cardId, caseId) {
    if (cardId) {
      var t = ticketOfCard(cardId);
      if (t && t.auditStatus) return t.auditStatus;
      var c = lastClosedOfCard(cardId);
      if (c && c.auditStatus) return c.auditStatus;
    }
    try {
      if (caseId && window.RQC_API && window.RQC_API.latestStatusOf) {
        var s = window.RQC_API.latestStatusOf(caseId);
        if (s) return s;
      }
    } catch (e) {}
    return '待定';
  }

  /* 处理状态（走工单节点，与「审核状态」是两件事）：
     待处理 / 待复核 / 已完成 / 已撤销；没有工单的行返回 ''，由调用方显示「—」。
     口径与工单详情里「当前状态」一致，不另造一套文案。 */
  function cardHandleStatus(cardId) {
    if (!cardId) return '';
    var t = ticketOfCard(cardId);
    if (!t) {
      var c = lastClosedOfCard(cardId);
      t = c || null;
    }
    if (!t) return '';
    return PROGRESS_TEXT[t.stage] || STAGE_TEXT[t.stage] || '';
  }

  /* 最新审核时间：取该病例最近一次审核动作的时间（yyyy-MM-dd HH:mm）。
     未审核过（无审核记录，或记录没有审核时间）返回 ''，由调用方显示「-」。 */
  function cardAuditTime(cardId, caseId) {
    var cid = caseId || '';
    if (!cid && cardId) {
      try { cid = (window.QC_POOL && window.QC_POOL.caseIdOf) ? (window.QC_POOL.caseIdOf(cardId) || '') : ''; } catch (e) { cid = ''; }
    }
    if (!cid) return '';
    try {
      if (window.RQC_API && window.RQC_API.latestAuditTimeOf) {
        var t = window.RQC_API.latestAuditTimeOf(cid);
        return t ? String(t).slice(0, 16) : '';
      }
    } catch (e) { /* 审核模块未加载 */ }
    return '';
  }

  /* 该病例的审核记录（只读）：审核记录页签已于 2026-12-04 并入本弹窗，
     不再单独占一个入口。数据由 RQC_API.recordsOfCase 提供，本模块不另存一份。 */
  function auditRowsOf(cardId) {
    try {
      var caseId = caseIdOfCard(cardId);
      if (!caseId || !window.RQC_API || !window.RQC_API.recordsOfCase) return [];
      return window.RQC_API.recordsOfCase(caseId) || [];
    } catch (e) { return []; }
  }
  /* 审核状态徽标（按字典项名判色，与审核记录页同色系） */
  function statusBadgeHtml(s) {
    var cls = 'badge-muted';
    if (/通过|已核实|完成/.test(s)) cls = 'badge-success';
    else if (/驳回|退回|需核实/.test(s)) cls = 'badge-danger';
    else if (/待定|待复核|待处理/.test(s)) cls = 'badge-warning';
    return '<span class="badge ' + cls + '">' + E(s || '—') + '</span>';
  }
  /* 「审核记录」区：只读清单，字段与原来的审核记录页一致
     （审核状态 / 问题类型 / 处理人 / 审核人 / 审核时间 / 审核意见），
     处理人只在「驳回」出现；底部导出复用审核模块的单病例导出。 */
  /* 审核耗时（2026-12-03）：从提交到该次审核完成。
     取数顺序：① 记录同时带提交时间与审核时间 → 按实际间隔算到分；
               ② 否则用记录里已有的 durationH（小时，与审核记录页/统计口径同源）折算；
               ③ 两者都没有 → 「耗时未知」，不外推、不补数据。 */
  function durTextOf(r) {
    var st = r && (r.submitTime || r.submittedAt);
    var at = r && r.auditTime;
    var t1 = st ? new Date(String(st).replace(/-/g, '/')).getTime() : NaN;
    var t2 = at ? new Date(String(at).replace(/-/g, '/')).getTime() : NaN;
    if (isFinite(t1) && isFinite(t2) && t2 >= t1) return minsText(Math.round((t2 - t1) / 60000));
    var h = Number(r && r.durationH);
    if (h > 0) return minsText(Math.round(h * 60));
    return '耗时未知';
  }
  function minsText(m) {
    if (!isFinite(m) || m < 0) return '耗时未知';
    var h = Math.floor(m / 60), mi = Math.round(m % 60);
    if (h > 0) return '耗时 ' + h + ' 小时' + (mi ? ' ' + mi + ' 分' : '');
    return '耗时 ' + mi + ' 分';
  }
  function recordsSectionHtml(cardId) {
    var rows = auditRowsOf(cardId);
    var caseId = caseIdOfCard(cardId);
    var head = '<div class="cat-sec-title">审核记录' +
      '<span style="font-weight:400;font-size:12px;color:#94a3b8">' +
        (caseId ? '病例 ' + E(caseId) + ' · ' : '') + '共 ' + rows.length + ' 条 · 只读</span>' +
      '<span style="margin-left:auto;display:flex;align-items:center;gap:6px">' +
        /* 「审核耗时统计」按钮已于 2026-12-15 按用户要求移走：
           该统计是全局口径（按当前筛选范围），不属于单卡审核记录区块，
           现与「生成审核报告」并排放在错卡对账筛选条上（multi-source-recon-log.js）。 */
        (rows.length && caseId
          ? '<button class="btn btn-outline btn-xs" data-rqc="rqc:exportCase:' + E(caseId) + '">导出该病例审核记录</button>'
          : '') +
      '</span>' +
      '</div>';
    if (!rows.length) {
      return '<div class="cat-sec">' + head +
        '<div class="cat-hint">该病例暂无审核记录' +
        (caseId ? '，本次提交将生成第 1 条' : '（该报告卡未关联病例，无法写审核流水）') + '。</div></div>';
    }
    var body = rows.map(function (r) {
      /* 处理状态 = 这条记录处理到哪一步（与「审核状态」是两件事：
         审核状态说结论「待定 / 驳回 / 通过」，处理状态说进度「待处理 / 待复核 / 已完成」）。
         有关联工单的直接取工单当前节点；早年直接写入、没有工单的历史记录按审核结论折算，
         避免整列空着看不出东西。 */
      var tk = r.woId ? byId(r.woId) : null;
      var stageCell;
      if (tk) {
        stageCell = '<span class="badge ' + STAGE_BADGE[tk.stage] + '">' + E(PROGRESS_TEXT[tk.stage] || tk.stage) + '</span>';
      } else {
        var derived = r.status === '通过' ? '已完成' : (r.status === '驳回' ? '待整改' : '待处理');
        var dCls = r.status === '通过' ? 'badge-success' : (r.status === '驳回' ? 'badge-warning' : 'badge-muted');
        stageCell = '<span class="badge ' + dCls + '" title="该记录没有关联整改工单，按审核结论折算">' + E(derived) + '</span>';
      }
      return '<tr>' +
        '<td>' + statusBadgeHtml(r.status) + '</td>' +
        '<td>' + stageCell + '</td>' +
        '<td>' + E(r.problemType || '—') + '</td>' +
        '<td>' + E(r.handler || '—') + '</td>' +
        '<td>' + E(r.auditor || '—') + '</td>' +
        '<td class="mono" style="white-space:nowrap">' + E(r.auditTime ? String(r.auditTime).slice(0, 16) : '—') + '</td>' +
        '<td class="mono" style="white-space:nowrap">' + E(durTextOf(r)) + '</td>' +
        '<td class="cat-tbl-issue" title="' + E(r.opinion || '') + '">' + E(r.opinion || '—') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="cat-sec">' + head +
      '<div class="table-wrap" style="max-height:220px;overflow:auto">' +
        '<table class="cat-tbl"><thead><tr>' +
          '<th style="width:76px">审核状态</th><th style="width:72px">处理状态</th><th style="width:80px">问题类型</th>' +
          '<th style="width:72px">处理人</th><th style="width:64px">审核人</th>' +
          '<th style="width:112px">审核时间</th><th style="width:88px">审核耗时</th><th>审核意见</th>' +
        '</tr></thead><tbody>' + body + '</tbody></table>' +
      '</div></div>';
  }

  /* 报告卡 → 上报数据（元数据）记录：处理人改的就是这条源数据。
     匹配顺序与错卡对账页一致：① linkedCards 命中 → ② 按身份证号兜底。 */
  function sourceRecordOfCard(cardId) {
    try {
      var list = window.sourceDataRecords || [];
      var card = cardOf(cardId) || {};
      var i, hits = [];
      for (i = 0; i < list.length; i++) {
        var lc = list[i] && list[i].linkedCards;
        if (lc && lc.indexOf(cardId) >= 0) hits.push(list[i]);
      }
      if (hits.length) return hits[0];
      var idNo = card.idNo || '';
      if (idNo) {
        for (i = 0; i < list.length; i++) if (list[i] && list[i].idNo === idNo) return list[i];
      }
    } catch (e) { /* 上报数据模块未加载 */ }
    return null;
  }

  /* ==================== 处理人「处理任务」弹窗（与审核人的工单详情分开） ====================
     需求（2026-12-04）：待办点开不应该是审核人那套只读+复核界面。
     处理人要走的是一条完整流程：
       ① 看清派单人要求（审核意见 + 报告卡 + 冲突）
       ② 「去修改元数据」→ 跳到上报数据管理的修订页，改完保存回来自动回到本弹窗
       ③ 填报本次修改状态（改了哪些字段 / 处理说明）
       ④ 提交复核 → 审核端待办出现「待我复核」，审核人再更新状态
     弹窗里只给处理人该做的动作，审核/撤销这些审核端动作不出现。 */
  function revisionSummaryOf(cardId) {
    /* 本次修订产生的字段变化：取报告卡修订记录里最新一条，改的是什么一目了然 */
    try {
      if (typeof window.getCardRevisions === 'function') {
        var r = window.getCardRevisions(cardId);
        if (r && r.length) return r[r.length - 1];
      }
    } catch (e) {}
    return null;
  }
  /* 处理结果取值：与审核端看到的是同一份（复核弹窗、待办、审核记录都读它）。
     处理人只选结论，细节写在说明里，不在两边各造一套文案。 */
  var FIX_RESULTS = ['已更正', '已补录', '核实无误（无需修改）', '无法更正，已说明原因'];
  function fixResultOf(t) {
    var v = String((t && t.fixResult) || '');
    return v || '';
  }

  function openHandleTask(ticketId) {
    var t = byId(ticketId);
    if (!t) { toast('工单不存在', 'error'); return; }
    var cu = currentUser();
    if (!(t.handler && String(t.handler.account) === String(cu.account))) {
      toast('只有当前处理人可以办理本单', 'error'); return;
    }
    var card = cardOf(t.cardId) || {};

    /* 极简处理页（2026-12-04）：不设接单环节。两件事——
       ① 去改数据（跳转与「上报数据管理」列表的编辑一致）
       ② 选处理结果 + 填说明，提交即转「待复核」，审核端据此更新状态。 */
    var opts = FIX_RESULTS.map(function (v) {
      return '<option value="' + E(v) + '"' + (fixResultOf(t) === v ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
    var body =
      '<div class="cat-kv">' +
        '<div><span class="k">患者</span><span class="v">' + E(plain(card.name) || t.cardName || '—') + '</span></div>' +
        '<div><span class="k">报告卡</span><span class="v">' + E(t.cardId) + '</span></div>' +
        '<div><span class="k">报告机构</span><span class="v">' + E(plain(card.reportUnit) || t.cardOrg || '—') + '</span></div>' +
        '<div><span class="k">派单人</span><span class="v">' + E(t.creator.name) + '</span></div>' +
        '<div><span class="k">派单时间</span><span class="v">' + E(t.createdAt) + '</span></div>' +
      '</div>' +
      '<div class="cat-sec"><div class="cat-sec-title">需要处理的问题</div>' +
        '<div class="cat-hint" style="white-space:pre-wrap">' + E(t.issue) + '</div>' +
      '</div>' +
      '<div class="cat-sec"><div class="cat-sec-title">处理结果 <span style="color:#b42335">*</span></div>' +
        '<div class="cat-field"><select data-cat="cat:fixResult"><option value="">请选择处理结果</option>' + opts + '</select>' +
        '<div class="cat-err" id="catErrResult"></div></div>' +
        '<div class="cat-field" style="margin-top:10px"><label>处理说明</label>' +
        '<textarea data-cat="cat:fixNote" rows="3" placeholder="补充说明，例：已按病理报告将 ICD-10 更正为 C34.1">' + E(t.fixNote || '') + '</textarea></div>' +
      '</div>';

    var foot = '<button class="btn btn-ghost" data-cat="cat:close">取消</button>' +
      '<button class="btn btn-outline" data-cat="cat:edit-source" data-id="' + E(t.cardId) + '">去修改数据</button>' +
      '<button class="btn btn-primary" data-cat="cat:submit" data-id="' + E(t.id) + '">提交处理结果</button>';
    openModal('处理任务 · ' + t.id, body, foot, true);
  }

  /* 「整改记录」区：本次整改期间对数据的每一次修改 + 处理人填的处理结果。
     数据来源两处：t.rectifications（appendCardRevision 包装写入的修订明细）、
     t.fixResult / t.fixNote / t.submittedAt（提交处理结果时写入）。
     没有整改动作时给一句说明，不留空表。 */
  function rectificationSectionHtml(t) {
    var rows = (t.rectifications || []).slice();
    rows.sort(function (a, b) { return String(a.at) < String(b.at) ? 1 : -1; });
    var hasResult = !!(t.fixResult || t.fixNote);
    var head = '<div class="cat-sec-title">整改记录' +
      '<span style="font-weight:400;font-size:12px;color:#94a3b8">' +
        (rows.length ? '数据修改 ' + rows.length + ' 次' : '暂无数据修改') +
        (hasResult ? ' · 已提交处理结果' : '') + '</span></div>';

    if (!rows.length && !hasResult) {
      return '<div class="cat-sec">' + head +
        '<div class="cat-hint">处理人还没有修改数据，也没有提交处理结果。</div></div>';
    }

    var html = '<div class="cat-sec">' + head;
    if (rows.length) {
      html += '<div class="table-wrap" style="max-height:200px;overflow:auto">' +
        '<table class="cat-tbl"><thead><tr>' +
          '<th style="width:64px">版本</th><th style="width:118px">修改时间</th>' +
          '<th style="width:80px">操作人</th><th>修改内容</th>' +
        '</tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr>' +
            '<td class="mono">' + E(r.ver) + '</td>' +
            '<td class="mono" style="white-space:nowrap">' + E(String(r.at || '').slice(0, 16)) + '</td>' +
            '<td>' + E(r.by || '—') + '</td>' +
            '<td class="cat-tbl-issue" title="' + E(r.reason || '') + '">' + E(r.reason || '—') + '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }
    if (hasResult) {
      /* 2026-12-04 用户要求：删掉「处理结果 / 提交时间 / 处理人」这个框——
         处理结果已经在「处理人」区的处理状态与提交时间里体现，
         整改记录表里那一行「提交处理结果：已更正」也记着，不重复铺。 */
    }
    return html + '</div>';
  }

  /* 按身份分流打开：处理人看「处理任务」，审核端看「整改工单」详情 */
  function openByRole(ticketId) {
    var t = byId(ticketId);
    if (!t) { toast('工单不存在', 'error'); return; }
    var cu = currentUser();
    var isHandler = t.handler && String(t.handler.account) === String(cu.account);
    if (isHandler && t.stage === 'pending') {
      openHandleTask(ticketId);
      return;
    }
    openTicket(ticketId);
  }

  function openTicket(ticketId) {
    var t = byId(ticketId);
    if (!t) { toast('工单不存在', 'error'); return; }
    var cu = currentUser();
    var isReviewer = t.reviewer && String(t.reviewer.account) === String(cu.account);
    var sup = canSupervise();
    var card = cardOf(t.cardId) || {};
    var cf = conflictCountOf(t.cardId);

    /* 版式（2026-12-04 用户指定）：
       卡片信息 → 报错信息 → 进度 → 审核状态（含审核意见）→ 整改记录 → 审核记录。
       要点：进度置顶；审核意见并进审核状态一块；整改记录与审核记录压到最后；
       复核只读摘要、流转记录、审核人/审核时间、处理人块、改派均已删除；
       复核两个动作按钮在弹窗页脚「关闭」旁边。 */
    var body =
      '<div class="cat-kv">' +
        '<div><span class="k">姓名</span><span class="v">' + E(plain(card.name) || t.cardName || '—') + '</span></div>' +
        '<div><span class="k">报告机构</span><span class="v">' + E(plain(card.reportUnit) || t.cardOrg || '—') + '</span></div>' +
        '<div><span class="k">冲突数量</span><span class="v">' + (cf ? '<b style="color:#b42335">' + cf + '</b> 条' : '无') + '</span></div>' +
      '</div>' +
      /* 报错信息：与发起审核同一份数据、同一版式 */
      errBlockHtml(t.cardId, card) +
      /* 进度（工单特有）：置顶，最该先看到的信息 */
      '<div class="cat-sec"><div class="cat-sec-title">进度</div>' + progressHtml(t) + '</div>' +
      /* 审核状态 + 审核意见：同一块。
         审核人 / 审核时间（2026-12-04 用户要求删除）与「处理人」整块也已删除，
         这些信息在列表的「审核时间 / 处理状态」列与报错信息里已有，弹窗不再重复铺。 */
      '<div class="cat-sec"><div class="cat-sec-title">审核状态' +
        '<span style="font-weight:400;font-size:12px;color:#94a3b8">工单号 ' + E(t.id) + ' · 结论由复核更新</span></div>' +
        '<div class="cat-kv"><div><span class="k">审核状态</span><span class="v">' +
          '<span class="badge ' + auditStatusBadge(t) + '">' + E(t.auditStatus || auditStatusText(t)) + '</span></span></div>' +
        '</div>' +
        '<div style="margin-top:10px"><span style="font-size:12px;color:#94a3b8">审核意见</span></div>' +
        '<div class="cat-hint" style="white-space:pre-wrap">' + E(t.issue) + '</div>' +
        '</div>';

    /* 改派功能已整体删除（2026-12-04 用户要求，不需要改派）：
       工单派给谁就一直是谁，没有「换处理人」这条路。整个 cat-sec 不再渲染，
       actReassign 与事件分支一并移除。 */

    /* 整改记录（工单特有）：处理人对数据的实际修改 */
    body += rectificationSectionHtml(t);

    /* 复核意见：只留输入框；复核的只读摘要（处理结果 / 处理说明 / 提交版本）按用户要求删除，
       两个动作按钮改由页脚提供。 */
    if (isReviewer && t.stage === 'reviewing') {
      body += '<div class="cat-sec"><div class="cat-field"><label>复核意见（退回必填）</label>' +
        '<textarea data-cat="cat:reviewNote" rows="3" placeholder="通过可不填；退回请说明还需补充或更正的内容"></textarea>' +
        '<div class="cat-err" id="catErrReview"></div></div></div>';
    }

    /* 审核记录：与发起审核同一个只读区块（压到最后） */
    body += recordsSectionHtml(t.cardId);

    /* 流转记录整块已删除（2026-12-04 用户要求）：
       时间线与上面的进度 / 处理人 / 整改记录信息重复。t.log 仍照常记录，
       供工单记录、CSV 导出等其它入口使用，只是工单详情不再渲染。 */

    /* 撤销工单已移到页脚（2026-12-04 用户要求）：与退回处理 / 复核通过并结单 / 关闭 同一排 */

    /* 页脚按钮（2026-12-04 用户指定）：退回处理 → 复核通过并结单 → 撤销工单 → 关闭。
       前两个只在「我是复核人 + 待复核」时出现；撤销工单在「有撤销权限 + 在途单」时出现。 */
    var foot =
      (isReviewer && t.stage === 'reviewing'
        ? '<button class="btn btn-outline" data-cat="cat:reject" data-id="' + E(t.id) + '">退回处理</button>' +
          '<button class="btn btn-primary" data-cat="cat:approve" data-id="' + E(t.id) + '">复核通过并结单</button>'
        : '') +
      (sup && inFlight(t)
        ? '<button class="btn btn-ghost" data-cat="cat:cancel" data-id="' + E(t.id) + '">撤销工单</button>'
        : '') +
      '<button class="btn btn-ghost" data-cat="cat:close">关闭</button>';
    openModal('整改工单 · ' + t.id, body, foot, true);
  }

  /* ==================== 工单动作 ==================== */
  /* 字典里没有对应项时用标准名兜底，保证徽标文案与审核记录一致 */
  function pickDictStatus(want) {
    var names = auditStatusOptions();
    for (var i = 0; i < names.length; i++) if (names[i] === want) return want;
    return want;
  }
  /* 工单流转同步写「审核记录」（registration-qc.js 的 RQC_API）：
     派单 → **新增**一条审核记录（列表多一行，审核人=派单人，状态=所选字典项）；
     复核通过 → 该记录置「通过」；复核退回 → 置「驳回」。
     这样「审核记录」页签看到的就是同一套审核流水，不另起一份状态。 */
  function caseIdOfCard(cardId) {
    try { return window.QC_POOL && window.QC_POOL.caseIdOf ? window.QC_POOL.caseIdOf(cardId) : ''; } catch (e) { return ''; }
  }
  /* RQC 只认这三个结论；字典里若配了别的名字（如「需核实修改」）映射到最接近的一个。
     反向：工单详情显示的审核状态也用这三个标准名，保证工单与审核记录显示同一套文案。 */
  function toRqcStatus(status) {
    if (status === '待定' || status === '通过' || status === '驳回') return status;
    if (/通过|核实无误/.test(status)) return '通过';
    if (/驳回|退回|核实修改/.test(status)) return '驳回';
    return '待定';
  }
  /* 派单：新增审核记录，并记住审计ID，后续复核改这一条 */
  function newAuditRecord(t) {
    if (!window.RQC_API || !window.RQC_API.createRecord) return;
    try {
      var caseId = caseIdOfCard(t.cardId);
      if (!caseId) return;
      /* 处理人只在「驳回」（需整改）时才有意义；待定 / 通过不写责任人 */
      var st = toRqcStatus(t.auditStatus || '待定');
      var id = window.RQC_API.createRecord(caseId, st,
        t.issue, t.creator ? t.creator.name : '', '编码错误', t.id, {
          handler: (st === '驳回' && t.handler) ? t.handler.name : '',
          handlerAccount: (st === '驳回' && t.handler) ? t.handler.account : '',
          machineStatus: t.machineStatus || ''
        });
      if (id) { t.auditId = id; t.auditSynced = t.auditStatus; t.auditSyncedAt = nowStr(); }
    } catch (e) { /* 审核记录写入失败不阻断派单 */ }
  }
  /* 复核：改写本单对应的那条审核记录 */
  function syncAuditRecord(t, status, opinion) {
    if (!window.RQC_API || !window.RQC_API.audit) return;
    var st = toRqcStatus(status);
    try {
      var caseId = caseIdOfCard(t.cardId);
      if (!caseId) return;
      var r = window.RQC_API.audit(caseId, st, opinion || '', t.creator ? t.creator.name : '');
      if (r && r.ok) {
        t.auditSynced = st; t.auditSyncedAt = nowStr();
        /* 状态变了处理人的有无也要跟着变：只有驳回保留、其余清空 */
        if (window.RQC_API.setHandler) {
          window.RQC_API.setHandler(caseId,
            (st === '驳回' && t.handler) ? t.handler.name : '');
        }
      }
    } catch (e) { /* 审核记录写入失败不阻断工单流转 */ }
  }
  function log(t, action, note) {
    var cu = currentUser();
    t.log = t.log || [];
    t.log.push({ action: action, by: cu.name, role: cu.role, org: cu.org, time: nowStr(), note: note || '' });
    t.updatedAt = nowStr();
  }

  /* 提交处理结果（处理人唯一动作）：填完结果即完成，不等接单、不校验有没有改版本。
     工单直接转「待复核」，审核端待办出现该单，由审核人更新状态。 */
  function actSubmit(id) {
    var t = byId(id); if (!t) return;
    var cu = currentUser();
    if (String(t.handler && t.handler.account) !== String(cu.account)) { toast('只有当前处理人可以提交', 'error'); return; }
    if (t.stage === 'done' || t.stage === 'cancelled') { toast('该工单已结束', 'error'); return; }
    var resEl = q('[data-cat="cat:fixResult"]');
    var result = resEl ? String(resEl.value || '').trim() : '';
    if (!result) { setErr(document, 'catErrResult', '请选择处理结果'); return; }
    setErr(document, 'catErrResult', '');
    var noteEl = q('[data-cat="cat:fixNote"]');
    var note = noteEl ? String(noteEl.value || '').trim() : '';
    t.round = (t.round || 0) + 1;
    t.fixResult = result;      /* 处理结果：审核端复核弹窗 / 待办 / 审核记录读同一字段 */
    t.fixNote = note;
    t.submitVersion = 'V' + cardVersion(t.cardId);
    t.stage = 'reviewing';
    t.submittedAt = nowStr();
    if (!t.acceptedAt) t.acceptedAt = t.submittedAt;
    log(t, '提交处理结果', result + (note ? '：' + note : ''));
    /* 处理结果单独留一条，整改记录区按时间倒序就能把「改了什么 + 结论」连起来看 */
    t.rectifications = t.rectifications || [];
    t.rectifications.push({
      ver: 'V' + cardVersion(t.cardId), at: nowStr(), by: cu.name, account: cu.account,
      reason: '提交处理结果：' + result + (note ? '（' + note + '）' : ''),
      ticketBase: 'V' + (t.baseVersion || 0)
    });
    /* 审核端状态同步：审核记录回「待定」，审核人待办出现「待我复核」 */
    syncAuditRecord(t, '待定', result + (note ? '：' + note : ''));
    save();
    closeModals();
    toast('已提交，等待定人处理');
    refreshList();
  }

  function actApprove(id) {
    var t = byId(id); if (!t) return;
    var cu = currentUser();
    if (!t.reviewer || String(t.reviewer.account) !== String(cu.account)) { toast('只有指定复核人可以结单', 'error'); return; }
    if (t.stage !== 'reviewing') { toast('当前状态不可复核', 'error'); return; }
    if (String(t.handler && t.handler.account) === String(cu.account)) { toast('处理人不能复核自己提交的工单', 'error'); return; }
    var cur = cardVersion(t.cardId);
    if (String(t.submitVersion) !== 'V' + cur) {
      setErr(document, 'catErrReview', '报告卡在提交后已被修改（当前 V' + cur + '，提交 V' + String(t.submitVersion).replace('V', '') + '），请退回处理人重新核对');
      return;
    }
    var noteEl = q('[data-cat="cat:reviewNote"]');
    var note = noteEl ? String(noteEl.value || '').trim() : '';
    t.stage = 'done';
    t.auditStatus = pickDictStatus('通过');
    t.closedAt = nowStr();
    t.reviewer = { account: cu.account, name: cu.name, role: cu.role, org: cu.org };
    log(t, '复核通过并结单', note || '问题已核实');
    syncAuditRecord(t, '通过', note || '审核通过，以主记录为准');
    save(); closeModals(); toast('已结单，卡片标记为已核实'); refreshList();
  }

  function actReject(id) {
    var t = byId(id); if (!t) return;
    var cu = currentUser();
    if (!t.reviewer || String(t.reviewer.account) !== String(cu.account)) { toast('只有指定复核人可以退回', 'error'); return; }
    if (t.stage !== 'reviewing') { toast('当前状态不可退回', 'error'); return; }
    var noteEl = q('[data-cat="cat:reviewNote"]');
    var note = noteEl ? String(noteEl.value || '').trim() : '';
    if (!note) { setErr(document, 'catErrReview', '退回需填写复核意见'); return; }
    t.stage = 'rectifying';
    t.auditStatus = pickDictStatus('驳回');
    t.submittedAt = '';
    log(t, '复核退回', note);
    syncAuditRecord(t, '驳回', note);
    save(); closeModals(); toast('已退回处理人'); refreshList();
  }

  /* 改派动作已删除（2026-12-04 用户要求）：派单后处理人固定，不再有换人入口。 */

  function actCancel(id) {
    var t = byId(id); if (!t) return;
    if (!canSupervise()) { toast('无撤销权限', 'error'); return; }
    if (!inFlight(t)) { toast('该工单已结束', 'error'); return; }
    /* 宿主 showConfirm 的 z-index 是 100，比工单弹窗（1200）低，会被盖住；
       这里先关掉工单弹窗再弹确认框，确认后刷新列表。 */
    closeModals();
    if (typeof window.showConfirm === 'function') {
      window.showConfirm('撤销工单', '确定撤销 ' + E(t.id) + '？撤销后处理人待办清除，历史保留，不计为已完成。', function () {
        t.stage = 'cancelled';
        t.closedAt = nowStr();
        log(t, '撤销工单', '主管撤销');
        save(); toast('工单已撤销'); refreshList();
      });
    }
  }

  /* 工单记录查询（renderQuery / queryList / queryDraft）已整体删除（2026-12-04 用户要求）：
     「我的待办」页头上的「工单查询」按钮与它弹出的工单记录页一并下线。
     工单数据本身仍在 DB.tickets 里，「我的待办」列表已能看到全部工单。 */

  /* 存储诊断弹窗：列出各模块占用的本地存储，并提供一键清理本模块垃圾数据 */
  function openStorageDialog() {
    var info = storageInfo();
    var rows = info.items.slice(0, 15).map(function (i) {
      return '<tr><td>' + E(i.key) + '</td><td class="mono">' + i.kb + ' KB</td></tr>';
    }).join('');
    var body =
      '<div class="cat-hint">浏览器本地存储总占用约 <b>' + info.totalKB + ' KB</b>（单个站点上限约 5MB）。' +
      '下方按占用从大到小列出各模块的数据。清理只处理「审核工单 / 审核记录」里由本模块产生的重复与孤儿数据，' +
      '不会动其它模块的业务数据。</div>' +
      '<div class="cat-sec"><table class="cat-tbl"><thead><tr><th>存储键</th><th>占用</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<div class="cat-sec"><div class="cat-sec-title">清理操作</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn btn-outline btn-sm" data-cat="cat:storage-clean">清理重复/孤儿审核记录</button>' +
          '<button class="btn btn-outline btn-sm" data-cat="cat:storage-reclaim">清理可回收缓存</button>' +
          '<button class="btn btn-ghost btn-sm" data-cat="cat:storage-reset-audit">重置审核记录库</button>' +
          '<button class="btn btn-ghost btn-sm" data-cat="cat:storage-reset-tickets">清空全部工单</button>' +
        '</div>' +
        '<div style="margin-top:8px;font-size:12px;color:#94a3b8">「重置审核记录库」会清空登记质控的审核记录（含历史与字典自定义），' +
        '「清空全部工单」会删除本模块的全部整改工单。这两个操作不可撤销。</div>' +
      '</div>';
    openModal('本地存储诊断', body, '<button class="btn btn-ghost" data-cat="cat:close">关闭</button>', true);
  }
  /* 工单记录查询页已整体删除（2026-12-04 用户要求）：见文件头说明。 */

  /* ==================== 事件委托 ==================== */
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-cat]') : null;
    if (!el) return;
    var act = el.getAttribute('data-cat') || '';
    var id = el.getAttribute('data-id') || '';
    if (act === 'cat:close') { closeModals(); return; }
    if (act === 'cat:dispatch-ok') { e.preventDefault(); doDispatch(); return; }
    if (act === 'cat:submit') { actSubmit(id); return; }
    if (act === 'cat:approve') { actApprove(id); return; }
    if (act === 'cat:reject') { actReject(id); return; }
    if (act === 'cat:cancel') { actCancel(id); return; }
    /* cat:open-query（工单查询）已删除，2026-12-04 */
    if (act === 'cat:storage') { openStorageDialog(); return; }
    if (act === 'cat:todo-trend') { openTrend(); return; }
    if (act === 'cat:todo-log') { openHandleLog(); return; }
    if (act === 'cat:log-export') { exportHandleLog(); return; }
    if (act === 'cat:storage-reclaim') {
      var rc = reclaimRegenerable();
      toast('已清理 ' + rc.removed.length + ' 个可回收键，释放约 ' + rc.freedKB + 'KB' +
        (rc.removed.length ? '：' + rc.removed.join('、') : ''));
      openStorageDialog();
      return;
    }
    if (act === 'cat:storage-clean') {
      var rep = storageDoctor();
      toast('已清理：重复审核记录 ' + rep.dupRemoved + ' 条，孤儿记录 ' + rep.orphanRemoved + ' 条，' +
        '旧工单 ' + rep.ticketsTrimmed + ' 张。审核记录占用 ' + rep.rqcKbBefore + 'KB → ' + rep.rqcKbAfter + 'KB');
      openStorageDialog();
      return;
    }
    if (act === 'cat:storage-reset-audit') {
      try {
        var db = window.RQC && window.RQC.db ? window.RQC.db() : null;
        if (db) { db.records = []; if (window.RQC.save) window.RQC.save(); }
      } catch (e) {}
      toast('审核记录库已重置');
      openStorageDialog();
      return;
    }
    if (act === 'cat:storage-reset-tickets') {
      DB.tickets = []; save();
      toast('全部整改工单已清空');
      openStorageDialog();
      return;
    }
    if (act === 'cat:q-reset') {
      /* 工单查询页已删除，此分支保留为防御性空操作（旧 DOM 若残留也不会报错） */
      return;
    }
    /* 打开工单：按身份分流。
       我是处理人且单子在办（待处理）→ 走「处理任务」弹窗（改数据 + 填处理结果）；
       其它情况（审核人 / 复核人 / 已结单查看）→ 走原来的工单详情（只读 + 复核 / 撤销）。 */
    if (act === 'cat:open-ticket') { openByRole(id); return; }
    /* 错卡对账操作列专用：一律打开整改工单详情，不做身份分流。
       「审核中」点进去应该是看进度 / 复核 / 撤销，不是处理人的填写窗口。 */
    if (act === 'cat:open-detail') {
      var tkd = byId(id);
      if (!tkd) { toast('工单不存在', 'error'); return; }
      openTicket(id);
      return;
    }
    /* 处理人第 1 步：跳到上报数据管理的「新建修订版本」页改元数据。
       改完（或取消）自动回到「我的待办」并重开处理任务弹窗，见 resumeTodo。 */
    /* 「去修改数据」：跳转与「上报数据管理」列表里那个「编辑」完全一致
       —— 都是 cardListEdit(报告卡号) 进报告卡编辑页，不再自己拼源数据修订页
       （那条路要先进 source-detail 再开修订态，和列表的编辑不是同一个落点）。 */
    if (act === 'cat:edit-source') {
      closeModals();
      var tk0 = ticketOfCard(id);
      window.__catReturnTicket = tk0 ? tk0.id : null;
      if (typeof window.cardListEdit === 'function') { window.cardListEdit(id); return; }
      toast('报告卡编辑页未加载', 'error');
      return;
    }
    if (act === 'cat:edit-card') {
      closeModals();
      /* 记的是工单号（不是卡号）：返回列表后按工单号重开本单 */
      var ct = ticketOfCard(id);
      window.__catReturnTicket = ct ? ct.id : null;
      if (typeof window.cardListEdit === 'function') window.cardListEdit(id);
      return;
    }
    if (act === 'cat:open-card') {
      if (typeof window.cardListDetail === 'function') window.cardListDetail(id);
      return;
    }
  }, false);

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var act = el.getAttribute('data-cat') || '';
    if (!dispatchDraft) return;
    if (act === 'cat:region') {
      syncDraftFromDom();
      var seg = String(el.value || '').split('/');
      dispatchDraft.province = seg[0] || '江西省';
      dispatchDraft.city = seg[1] || '';
      dispatchDraft.district = seg[2] || '';
      dispatchDraft.street = seg[3] || '';
      dispatchDraft.orgId = '';
      dispatchDraft.userId = '';
      renderDispatch();
    }
    else if (act === 'cat:org') { syncDraftFromDom(); dispatchDraft.orgId = el.value; dispatchDraft.userId = ''; renderDispatch(); }
    else if (act === 'cat:user') { syncDraftFromDom(); dispatchDraft.userId = el.value; dispatchDraft.userTouched = true; renderDispatch(); }
    else if (act === 'cat:audit-status') {
      syncDraftFromDom();
      dispatchDraft.auditStatus = el.value;
      /* 状态决定「指派处理人」区块显隐，切换后立刻重绘弹窗（保留已填内容） */
      renderDispatch();
    }
  }, false);

  /* 工单记录筛选已删除（2026-12-04）：原 cat:q-* 控件随之移除。
     监听器保留空壳——派单弹窗的「审核状态」切换仍靠 change 事件重绘。 */
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var act = el.getAttribute('data-cat') || '';
  }, false);

  /* 我的待办筛选栏：输入即过滤，清空即恢复全量 */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if ((el.getAttribute('data-cat') || '') !== 'cat:todo-kw') return;
    todoFilter.kw = el.value;
    renderTodoTable();
  }, false);
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if ((el.getAttribute('data-cat') || '') !== 'cat:todo-result') return;
    todoFilter.result = el.value;
    renderTodoTable();
  }, false);
  /* 处理日志：动作筛选只重绘表体（下拉不重建，选中态不丢） */
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if ((el.getAttribute('data-cat') || '') !== 'cat:log-kind') return;
    logFilter.kind = el.value;
    renderLogTable();
    var cnt = document.querySelector('.cat-modal-body .cat-toolbar span');
    if (cnt) {
      var all = logEntries();
      var n = logFilter.kind ? all.filter(function (x) { return x.kind === logFilter.kind; }).length : all.length;
      cnt.textContent = '共 ' + all.length + ' 条' + (logFilter.kind ? '，当前筛选 ' + n + ' 条' : '');
    }
  }, false);
  /* 只重绘「我的待办」页签本身（保持输入焦点所在的页签不动） */
  function renderTodoView() {
    try {
      if (window.reportDataState && window.reportDataState.view === 'todo' && typeof window.renderPage === 'function') {
        window.renderPage('datamgmt-source');
        return;
      }
    } catch (e) {}
    refreshList();
  }

  /* ==================== 渲染 ==================== */
  /* 流程已整体搬进「登记质控对账」：刷新走 QC_HUB，未加载时退回宿主 renderPage */
  function refreshList() {
    /* 「上报数据管理 ▸ 我的待办」页签里接单 / 复核后要重绘本页，
       不能走 QC_HUB.refresh（那会把用户从上报数据管理踢回错卡对账）。 */
    try {
      if (window.__rqcTodoView && typeof window.__rqcTodoView === 'function') {
        if (window.__rqcTodoView()) return;
      }
    } catch (e) {}
    if (window.QC_HUB && typeof window.QC_HUB.refresh === 'function') {
      try { window.QC_HUB.refresh(); return; } catch (e) {}
    }
    if (typeof window.renderPage === 'function') { try { window.renderPage(PAGE); return; } catch (e) {} }
    if (typeof window.renderReportCardList === 'function') {
      var host = document.getElementById('pageContainer');
      if (host) host.innerHTML = window.renderReportCardList();
    }
  }
  /* 后台刷新：弹窗正开着时用，只更新弹窗背后的列表，不把弹窗冲掉。
     切到别的页面（如改元数据）时列表下一页自然是最新的，这里只兜一层。 */
  function refreshListSilent() {
    if (document.querySelector('.cat-overlay')) return;
    refreshList();
  }

  /* 待办事项合并（2026-12-04）：处理人=我 / 复核人=我 / 发起人=我 三类合并去重。
     归属优先级：处理人 > 复核人 > 发起人。错卡对账顶部待办条与
     「上报数据管理 ▸ 我的待办」页签共用这一份数据，不各算一套。 */
  function todoItems(account) {
    var acct = String(account);
    var mine = pendingOf(acct);        /* 处理人是我、还没结单 */
    var rev = reviewingOf(acct);       /* 待我复核 */
    var audited = auditedBy(acct);     /* 我审核（派单）过的全部 */
    var seen = {}, items = [];
    function push(t, kind) {
      if (!t || seen[t.id]) return;
      seen[t.id] = 1;
      items.push({ t: t, kind: kind });
    }
    mine.forEach(function (t) { push(t, 'mine'); });
    rev.forEach(function (t) { push(t, 'review'); });
    audited.forEach(function (t) { push(t, 'audit'); });
    /* 在途优先（按派单时间倒序），已结单 / 已撤销沉到后面（按更新时间倒序） */
    function inflight(t) { return t.stage === 'pending' || t.stage === 'rectifying' || t.stage === 'reviewing'; }
    items.sort(function (a, b) {
      var ai = inflight(a.t) ? 1 : 0, bi = inflight(b.t) ? 1 : 0;
      if (ai !== bi) return bi - ai;
      var ak = ai ? String(a.t.createdAt) : String(a.t.updatedAt || a.t.createdAt);
      var bk = bi ? String(b.t.createdAt) : String(b.t.updatedAt || b.t.createdAt);
      return ak < bk ? 1 : ak > bk ? -1 : 0;
    });
    return { items: items, mine: mine, rev: rev, audited: audited, inflight: inflight };
  }
  /* 待办条目徽标 / 文案（两处视图共用，避免口径分叉） */
  function todoBadgeOf(t, kind) {
    /* 处理人视角：只有「待我处理」和「已提交」，不再有「接单 / 整改中」这两档 */
    if (kind === 'mine') {
      return t.stage === 'reviewing'
        ? { text: '待定', cls: 'badge-info' }
        : { text: '待处理', cls: 'badge-warning' };
    }
    if (kind === 'review') return { text: '待复核', cls: 'badge-info' };
    /* 发起人视角：按工单真实状态给，别把「待定 / 通过」说成待处理 */
    if (t.stage === 'done') return { text: '已核实', cls: 'badge-success' };
    if (t.stage === 'cancelled') return { text: '已撤销', cls: 'badge-muted' };
    if (t.stage === 'reviewing') return { text: '待复核', cls: 'badge-info' };
    if (t.auditStatus === '驳回') return { text: '待整改', cls: 'badge-warning' };
    if (t.auditStatus === '通过') return { text: '通过', cls: 'badge-success' };
    return { text: '待定', cls: 'badge-warning' };
  }
  /* 待办操作按钮：只有「我该动手」的才给主按钮。
     处理人那条一律进「处理任务」弹窗（openByRole 会分流），不是只读详情。 */
  function todoActsOf(t, kind) {
    if (kind === 'mine') {
      return '<button class="btn btn-primary btn-xs" data-cat="cat:open-ticket" data-id="' + E(t.id) + '">去处理</button>';
    }
    if (kind === 'review') {
      return '<button class="btn btn-primary btn-xs" data-cat="cat:open-ticket" data-id="' + E(t.id) + '">去复核</button>';
    }
    return '';
  }

  function todoHtml() {
    var cu = currentUser();
    var acct = String(cu.account);
    var g = todoItems(acct);
    var mine = g.mine, rev = g.rev, audited = g.audited, items = g.items;

    var total = items.length;
    var html = '<div class="cat-todo"><div class="cat-todo-head">' +
      '<span>我的待办</span><span class="n">' + total + '</span>' +
      '<span class="sp">待处理 ' + mine.length + ' · 待我复核 ' + rev.length +
        ' · 我审核的 ' + audited.length + ' · 当前账号 ' + E(cu.name) + '（' + E(acct) + '）</span>' +
      '</div><div class="cat-todo-list">';
    if (!total) {
      html += '<div class="cat-todo-empty">暂无待办任务</div>';
    } else {
      items.forEach(function (it) {
        var t = it.t;
        var bd = todoBadgeOf(t, it.kind);
        var text;
        if (it.kind === 'mine') text = t.issue;
        else if (it.kind === 'review') text = (t.handler ? t.handler.name : '—') + ' 已提交：' + (fixResultOf(t) || t.fixNote || '');
        else {
          var who = (t.handler && t.handler.account) ? t.handler.name
            : (t.auditStatus === '驳回' ? '待指派' : '无需指派');
          text = '我派单 · 处理人 ' + who + ' · ' + t.issue;
        }
        var at = it.kind === 'audit'
          ? String(t.updatedAt || t.createdAt || '').slice(5, 16)
          : String(it.kind === 'review' ? (t.submittedAt || t.createdAt) : t.createdAt).slice(5, 16);
        html += '<div class="cat-todo-item">' +
          '<span class="badge ' + bd.cls + '">' + bd.text + '</span>' +
          '<span class="cid" data-cat="cat:open-ticket" data-id="' + E(t.id) + '">' + E(t.cardId) + '</span>' +
          '<span class="txt" title="' + E(text) + '">' + E(text) + '</span>' +
          '<span class="tm">' + E(at) + '</span>' +
          (todoActsOf(t, it.kind) || '<button class="btn btn-ghost btn-xs" data-cat="cat:open-ticket" data-id="' + E(t.id) + '">详情</button>') +
          '</div>';
      });
    }
    return html + '</div></div>';
  }

  /* ==================== 「上报数据管理 ▸ 我的待办」整页视图 ====================
     需求（2026-12-04）：上报数据管理加一个「我的待办」页签，指派给我的任务都进这里。
     与错卡对账顶部的待办条同源（todoItems），只是铺成整页表格，字段给全，
     处理人可以直接在这一页接单 / 去整改 / 去复核。 */
  /* 我的待办筛选草稿（只在本页生效，不落库） */
  var todoFilter = { kw: '', result: '' };
  /* 单行是否命中当前筛选：关键词同时匹配工单号 / 报告卡号 / 患者姓名 / 处理人 */
  function todoMatch(it) {
    var t = it.t;
    var kw = String(todoFilter.kw || '').trim().toLowerCase();
    if (kw) {
      var hay = [t.id, t.cardId, t.cardName, (t.handler && t.handler.name) || ''].join(' ').toLowerCase();
      if (hay.indexOf(kw) < 0) return false;
    }
    if (todoFilter.result && fixResultOf(t) !== todoFilter.result) return false;
    return true;
  }
  /* 表格行（筛选只重绘这一块，输入框保持焦点，不跳页、不重新拉数据） */
  function todoBodyHtml(items) {
    var rows = items.map(function (it) {
      var t = it.t;
      var bd = todoBadgeOf(t, it.kind);
      var who = (t.handler && t.handler.account) ? t.handler.name : '—';
      return '<tr>' +
        '<td class="mono">' + E(t.id) + '</td>' +
        '<td class="mono">' + E(t.cardId) + '</td>' +
        '<td>' + E(t.cardName || '—') + '</td>' +
        '<td class="cat-tbl-issue" title="' + E(t.issue) + '">' + E(String(t.issue || '').slice(0, 24)) + (String(t.issue || '').length > 24 ? '…' : '') + '</td>' +
        '<td>' + E(t.cardOrg || '—') + '</td>' +
        '<td><span class="badge ' + bd.cls + '">' + bd.text + '</span></td>' +
        '<td>' + (fixResultOf(t) ? E(fixResultOf(t)) : '<span style="color:#98a2b3">—</span>') + '</td>' +
        '<td>' + E(who) + '</td>' +
        '<td>' + E(t.creator ? t.creator.name : '—') + '</td>' +
        '<td class="mono" style="white-space:nowrap">' + E(String(t.createdAt || '').slice(0, 16)) + '</td>' +
        '<td style="white-space:nowrap">' + (todoActsOf(t, it.kind) || '<button class="btn btn-ghost btn-xs" data-cat="cat:open-ticket" data-id="' + E(t.id) + '">详情</button>') + '</td>' +
        '</tr>';
    }).join('');
    if (rows) return rows;
    /* 空态：没筛选时是没任务，有筛选时是没命中 */
    var filtered = !!(String(todoFilter.kw || '').trim() || todoFilter.result);
    return '<tr><td colspan="11"><div class="cat-todo-empty">' + (filtered ? '没有符合筛选条件的工单' : '暂无待办任务：目前没有指派给你的整改任务，也没有待你复核或由你发起的工单') + '</div></td></tr>';
  }
  /* ==================== 我的待办 ▸ 处理量趋势（极简） ====================
     需求（2026-12-10）：待办页加一个「生成趋势图」按钮，看自己处理了多少任务。
     口径：工单流水（ticket.log）里 by = 当前账号、action = 提交处理结果 / 复核通过并结单，
     按天聚合成最近 7 天。不额外落库、不引第三方图表库，直接手绘 SVG 柱状图。 */
  var TREND_DAYS = 7;
  function trendDays() {
    var cu = currentUser();
    var myName = String(cu.name || '');
    var end = new Date(); end.setHours(0, 0, 0, 0);
    var list = [], byKey = {};
    for (var i = TREND_DAYS - 1; i >= 0; i--) {
      var d = new Date(end.getTime() - i * 86400000);
      var key = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      var b = { key: key, label: (d.getMonth() + 1) + '/' + d.getDate(), handle: 0, review: 0, total: 0 };
      list.push(b); byKey[key] = b;
    }
    if (myName) {
      DB.tickets.forEach(function (t) {
        (t.log || []).forEach(function (l) {
          if (!l || String(l.by || '') !== myName) return;
          var b = byKey[String(l.time || '').slice(0, 10)];
          if (!b) return;
          if (l.action === '提交处理结果') b.handle++;
          else if (l.action === '复核通过并结单') b.review++;
          else return;
          b.total++;
        });
      });
    }
    return list;
  }
  function trendSvgHtml(list) {
    var W = 560, H = 160, pl = 26, pr = 10, pt = 14, pb = 24;
    var iw = W - pl - pr, ih = H - pt - pb;
    var max = 1;
    list.forEach(function (b) { if (b.total > max) max = b.total; });
    /* 纵轴刻度必须是整数且不重复：量级小（≤4）时一格 1，量级大时抬到整十/整百再分 4 格。
       直接拿 max 四等分会算出 0.33 取整成 1、1、0、0 这种重复刻度。 */
    var top = max, segs = max;
    if (max > 4) {
      var ex = Math.pow(10, Math.floor(Math.log(max) / Math.LN10));
      var m = max / ex;
      top = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * ex;
      if (top < max) top = max;
      segs = 4;
    }
    var step = iw / list.length, bw = Math.min(30, step * 0.55);
    var g = [];
    for (var k = 0; k <= segs; k++) {
      var y = pt + ih - ih * k / segs;
      g.push('<line x1="' + pl + '" y1="' + y + '" x2="' + (W - pr) + '" y2="' + y + '" stroke="' + (k ? '#f1f5f9' : '#cbd5e1') + '"/>');
      g.push('<text x="' + (pl - 5) + '" y="' + (y + 3) + '" text-anchor="end" font-size="9" fill="#94a3b8">' +
        (String(Math.round(top * k / segs * 10) / 10)) + '</text>');
    }
    list.forEach(function (b, i) {
      var cx = pl + step * i + step / 2;
      var h = b.total ? ih * b.total / top : 0;
      var y = pt + ih - h;
      var tip = b.key + ' 处理 ' + b.handle + ' 件 · 复核结单 ' + b.review + ' 件';
      g.push('<rect x="' + (cx - bw / 2) + '" y="' + y + '" width="' + bw + '" height="' + (h || 1) +
        '" rx="2" fill="' + (b.total ? '#2f6fd0' : '#e4e9f0') + '"><title>' + E(tip) + '</title></rect>');
      if (b.total) g.push('<text x="' + cx + '" y="' + (y - 4) + '" text-anchor="middle" font-size="10" fill="#475467">' + b.total + '</text>');
      g.push('<text x="' + cx + '" y="' + (H - 7) + '" text-anchor="middle" font-size="9.5" fill="#94a3b8">' + E(b.label) + '</text>');
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" role="img" aria-label="近 7 天处理量趋势">' + g.join('') + '</svg>';
  }
  function openTrend() {
    var list = trendDays();
    var total = 0, handle = 0, review = 0, active = 0;
    list.forEach(function (b) { total += b.total; handle += b.handle; review += b.review; if (b.total) active++; });
    var body =
      '<div class="cat-hint" style="margin-bottom:12px">最近 ' + TREND_DAYS +
        ' 天你在工单流水里的动作（提交处理结果 / 复核通过并结单），按天汇总。</div>' +
      trendSvgHtml(list) +
      '<div style="display:flex;gap:22px;flex-wrap:wrap;margin-top:14px;font-size:12.5px;color:#475467">' +
        '<span>合计 <b style="color:#1b2432;font-size:15px">' + total + '</b> 件</span>' +
        '<span>处理 <b style="color:#2f6fd0">' + handle + '</b> 件</span>' +
        '<span>复核结单 <b style="color:#0f8a4a">' + review + '</b> 件</span>' +
        '<span>有动作 <b>' + active + '</b> 天</span>' +
      '</div>';
    openModal('处理量趋势', body, '<button class="btn btn-ghost" data-cat="cat:close">关闭</button>', true);
  }

  /* ==================== 我的待办 ▸ 处理日志 ====================
     需求（2026-12-10）：待办页加「处理日志」，看自己在这张工单体系里做过什么。
     数据同源工单流水（ticket.log），取 by = 当前账号的全部动作，按时间倒序。
     与趋势图的关系：趋势图只统计「处理 / 复核结单」两类并按天汇总，
     这里是逐条明细（含派单、退回、撤销、保存修订等），不受 7 天限制。 */
  /* 动作归类：日志筛选与徽标共用，避免两处文案分叉 */
  var LOG_KINDS = [
    { key: '', name: '全部动作', cls: '' },
    { key: 'handle', name: '提交处理结果', cls: 'badge-warning' },
    { key: 'review', name: '复核通过并结单', cls: 'badge-success' },
    { key: 'dispatch', name: '派单', cls: 'badge-info' },
    { key: 'reject', name: '复核退回', cls: 'badge-warning' },
    { key: 'cancel', name: '撤销工单', cls: 'badge-muted' },
    { key: 'other', name: '其它动作', cls: 'badge-muted' }
  ];
  var logFilter = { kind: '' };
  function logKindOf(action) {
    if (action === '提交处理结果') return 'handle';
    if (action === '复核通过并结单') return 'review';
    if (action === '派单') return 'dispatch';
    if (action === '复核退回') return 'reject';
    if (action === '撤销工单') return 'cancel';
    return 'other';
  }
  function logKindDef(kind) {
    for (var i = 0; i < LOG_KINDS.length; i++) if (LOG_KINDS[i].key === kind) return LOG_KINDS[i];
    return LOG_KINDS[LOG_KINDS.length - 1];
  }
  /* 当前账号的全部动作明细（时间倒序） */
  function logEntries() {
    var cu = currentUser();
    var myName = String(cu.name || '');
    var out = [];
    if (!myName) return out;
    DB.tickets.forEach(function (t) {
      (t.log || []).forEach(function (l) {
        if (!l || String(l.by || '') !== myName) return;
        out.push({
          time: String(l.time || ''),
          action: String(l.action || ''),
          kind: logKindOf(String(l.action || '')),
          note: String(l.note || ''),
          role: String(l.role || ''),
          ticketId: t.id,
          cardId: t.cardId,
          cardName: t.cardName || '',
          cardOrg: t.cardOrg || ''
        });
      });
    });
    out.sort(function (a, b) { return a.time < b.time ? 1 : a.time > b.time ? -1 : 0; });
    return out;
  }
  /* 处理日志导出（2026-12-10）：按当前筛选结果导出 CSV，与页面看到的行一一对应。
     说明列导出全文，不按 40 字截断；带 BOM，Excel 直接打开不乱码。 */
  function logCsvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function logDownload(name, content) {
    try {
      var blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 400);
      return true;
    } catch (e) { return false; }
  }
  function exportHandleLog() {
    var all = logEntries();
    var list = logFilter.kind ? all.filter(function (e) { return e.kind === logFilter.kind; }) : all;
    if (!list.length) { toast('没有可导出的处理记录', 'error'); return; }
    var headers = ['时间', '动作', '工单号', '报告卡', '患者', '说明'];
    var rows = list.map(function (e) {
      return [e.time, e.action, e.ticketId, e.cardId, e.cardName, e.note];
    });
    var body = [headers].concat(rows).map(function (r) {
      return r.map(logCsvCell).join(',');
    }).join('\r\n');
    var cu = currentUser();
    var d = new Date();
    var stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    var kindName = logFilter.kind ? logKindDef(logFilter.kind).name : '全部动作';
    var name = '处理日志_' + String(cu.name || cu.account) + '_' + kindName + '_' + stamp + '.csv';
    if (!logDownload(name, '\ufeff' + body)) { toast('导出失败，浏览器未允许下载', 'error'); return; }
    toast('已导出 ' + list.length + ' 条处理记录');
  }

  function logRowsHtml(list) {
    if (!list.length) {
      var filtered = !!logFilter.kind;
      return '<tr><td colspan="6"><div class="cat-todo-empty">' +
        (filtered ? '没有符合筛选条件的处理记录' : '暂无处理日志：你在整改工单上还没有任何操作记录') +
        '</div></td></tr>';
    }
    return list.map(function (e) {
      var def = logKindDef(e.kind);
      return '<tr>' +
        '<td class="mono" style="white-space:nowrap">' + E(e.time || '—') + '</td>' +
        '<td><span class="badge ' + def.cls + '">' + E(e.action || '—') + '</span></td>' +
        '<td class="mono">' + E(e.ticketId || '—') + '</td>' +
        '<td class="mono">' + E(e.cardId || '—') + '</td>' +
        '<td>' + E(e.cardName || '—') + '</td>' +
        '<td class="cat-tbl-issue" title="' + E(e.note) + '">' + E(String(e.note || '').slice(0, 40)) +
          (String(e.note || '').length > 40 ? '…' : '') + '</td>' +
        '</tr>';
    }).join('');
  }
  function logCounts(list) {
    var c = { total: list.length };
    list.forEach(function (e) { c[e.kind] = (c[e.kind] || 0) + 1; });
    return c;
  }
  /* 弹窗正文（筛选切换时只重绘这一块） */
  function logBodyHtml() {
    var all = logEntries();
    var list = logFilter.kind ? all.filter(function (e) { return e.kind === logFilter.kind; }) : all;
    var c = logCounts(all);
    var opts = LOG_KINDS.map(function (k) {
      var n = k.key ? (c[k.key] || 0) : c.total;
      return '<option value="' + E(k.key) + '"' + (logFilter.kind === k.key ? ' selected' : '') + '>' +
        E(k.name) + '（' + n + '）</option>';
    }).join('');
    return '<div class="cat-hint" style="margin-bottom:12px">你在整改工单上的全部操作记录，按时间倒序；不限时间范围。</div>' +
      '<div class="cat-toolbar" style="margin-bottom:0">' +
        '<select data-cat="cat:log-kind" style="height:32px;border:1px solid #d1d8e0;border-radius:5px;padding:0 8px;font-size:13px">' + opts + '</select>' +
        '<span style="font-size:12.5px;color:#94a3b8">共 ' + all.length + ' 条' +
          (logFilter.kind ? '，当前筛选 ' + list.length + ' 条' : '') + '</span>' +
        '<button class="btn btn-outline btn-sm" data-cat="cat:log-export" style="margin-left:auto" title="导出当前筛选结果 ' + list.length + ' 条">导出 CSV</button>' +
      '</div>' +
      '<div class="table-wrap" style="margin-top:12px"><table class="cat-tbl" style="width:100%">' +
        '<thead><tr><th>时间</th><th>动作</th><th>工单号</th><th>报告卡</th><th>患者</th><th>说明</th></tr></thead>' +
        '<tbody id="catLogTbody">' + logRowsHtml(list) + '</tbody></table></div>';
  }
  function renderLogTable() {
    var tb = document.getElementById('catLogTbody');
    if (!tb) return;
    var all = logEntries();
    var list = logFilter.kind ? all.filter(function (e) { return e.kind === logFilter.kind; }) : all;
    tb.innerHTML = logRowsHtml(list);
    /* 导出按钮的条数提示跟着筛选走，避免「提示 7 条实际导出 2 条」 */
    var btn = document.querySelector('.cat-modal [data-cat="cat:log-export"]');
    if (btn) btn.setAttribute('title', '导出当前筛选结果 ' + list.length + ' 条');
  }
  function openHandleLog() {
    logFilter.kind = '';
    openModal('处理日志', logBodyHtml(), '<button class="btn btn-ghost" data-cat="cat:close">关闭</button>', 'xl');
  }

  function todoPageHtml() {
    var cu = currentUser();
    var acct = String(cu.account);
    var g = todoItems(acct);
    var items = g.items;

    /* 处理结果下拉：固定四项（与处理任务弹窗同源 FIX_RESULTS），只加「全部」 */
    if (todoFilter.result && FIX_RESULTS.indexOf(todoFilter.result) < 0) todoFilter.result = '';
    var resultOpts = '<option value="">全部</option>' +
      FIX_RESULTS.map(function (v) {
        return '<option value="' + E(v) + '"' + (todoFilter.result === v ? ' selected' : '') + '>' + E(v) + '</option>';
      }).join('');

    var rows = todoBodyHtml(items.filter(todoMatch));

    return '<div class="panel"><div class="panel-header"><span>我的待办</span>' +
        '<span style="margin-left:auto;display:flex;gap:8px">' +
          '<button class="btn btn-ghost btn-xs" data-cat="cat:todo-log">处理日志</button>' +
          '<button class="btn btn-ghost btn-xs" data-cat="cat:todo-trend">生成趋势图</button>' +
        '</span>' +
      '</div>' +
      '<div class="panel-body">' +
        /* 筛选栏：样式沿用页面已有的 .cat-toolbar 与表单控件（与工单记录同一套） */
        '<div class="cat-toolbar" style="margin-top:12px;margin-bottom:0">' +
          '<input data-cat="cat:todo-kw" value="' + E(todoFilter.kw) + '" placeholder="工单号 / 报告卡号 / 患者姓名 / 处理人" style="height:32px;border:1px solid #d1d8e0;border-radius:5px;padding:0 8px;font-size:13px;min-width:280px">' +
          '<select data-cat="cat:todo-result" style="height:32px;border:1px solid #d1d8e0;border-radius:5px;padding:0 8px;font-size:13px">' + resultOpts + '</select>' +
        '</div>' +
        '<div class="table-wrap" style="margin-top:12px"><table class="data-table cat-todo-tbl" style="min-width:1400px">' +
          '<thead><tr><th>工单号</th><th>报告卡</th><th>患者</th><th>问题</th><th>报告机构</th>' +
          '<th>处理状态</th><th>处理结果</th><th>处理人</th><th>审核人</th><th>派单时间</th><th>操作</th></tr></thead>' +
          '<tbody id="catTodoTbody">' + rows + '</tbody></table></div></div></div>';
  }
  /* 我的待办：搜索 / 处理结果筛选只重绘表体（输入框不重建，焦点与光标不丢） */
  function renderTodoTable() {
    var tb = document.getElementById('catTodoTbody');
    if (!tb) return;
    var cu = currentUser();
    tb.innerHTML = todoBodyHtml(todoItems(String(cu.account)).items.filter(todoMatch));
  }
  /* 报告卡列表只保留只读徽标：需核实修改 / 已核实；不再注入派单、接单按钮与待办区 */  function decorateRows() {
    var host = document.getElementById('pageContainer');
    if (!host) return;
    var table = host.querySelector('table.data-table');
    if (!table) return;
    var rows = table.querySelectorAll('tbody tr');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.getAttribute('data-cat-row')) continue;
      var link = row.querySelector('td a[onclick*="cardListDetail"]');
      if (!link) continue;
      var m = /cardListDetail\('([^']+)'\)/.exec(link.getAttribute('onclick') || '');
      var cardId = m ? m[1] : '';
      if (!cardId) continue;
      row.setAttribute('data-cat-row', cardId);
      var t = ticketOfCard(cardId);
      var closed = lastClosedOfCard(cardId);
      var cur = cardVersion(cardId);
      var badgeHtml = '';
      if (t) {
        var label = t.stage === 'reviewing' ? '需核实修改（待复核）' : '需核实修改';
        badgeHtml = '<span class="cat-badge cat-badge-wait" title="审核中 · ' + E(t.id) + '">' + label + '</span>';
      } else if (closed && String(closed.submitVersion) === 'V' + cur) {
        badgeHtml = '<span class="cat-badge cat-badge-ok" title="已核实 · ' + E(closed.id) + '">已核实</span>';
      } else if (closed) {
        badgeHtml = '<span class="cat-badge cat-badge-rev" title="结单后报告卡又有修改，需重新核实 · ' + E(closed.id) + '">待重新核实</span>';
      }
      /* 校验状态单元格补业务徽标 */
      if (badgeHtml) {
        var cells = row.querySelectorAll('td');
        for (var c = 0; c < cells.length; c++) {
          if (cells[c].querySelector('.badge') && /通过|警告|错误/.test(cells[c].textContent) && !cells[c].querySelector('.cat-badge')) {
            cells[c].insertAdjacentHTML('beforeend', badgeHtml);
            break;
          }
        }
      }
    }
  }

  /* ==================== 错卡对账融合接口 ==================== */
  /* 错卡对账顶部待办区（我的待办 / 待我复核），由 MRL.renderBody 调用。
     派单入口就是错卡对账行内的「审核」按钮，不再设独立的「发起新审核」。 */
  function renderTodoBlock() {
    return ''; /* 2026-12-03 移除整块「我的待办」卡片：只去顶部展示，工单记录入口与待办统计逻辑保留 */
  }
  /* 错卡对账行内「审核」按钮：与报告卡列表原行为一致——
     无单 → 「审核」（点开派单弹窗）；有在途单 → 「审核中」（看进度/办理）；结单 → 「已核实」。 */
  /* 错卡对账行内「操作」按钮三态（需求 §2.5）：
       无在途工单 → 「审核」，点开派单弹窗（发起审核）
       有在途工单 → 「审核中」，点开整改工单详情（只读进度 + 复核 / 撤销）
       已结单     → 「已核实」，同样点开整改工单详情
     2026-12-04 修正：审核中【不再】按登录身份分流到「处理任务」窗口——
     那一屏是处理人改数据、填处理结果的入口，审核端在错卡对账里点开它属于串台。
     处理任务仍从「上报数据管理 ▸ 我的待办」的「去处理」进入（openByRole 保留给那边）。 */
  function rowActionHtml(cardId) {
    if (!cardId) return '—';
    var t = ticketOfCard(cardId);
    if (t) {
      return '<button class="btn btn-outline btn-xs" data-cat="cat:open-detail" data-id="' + E(t.id) + '">审核中</button>';
    }
    /* 已结单：ticketOfCard 只返回在途单，必须单独查最近一张已完成单，
       否则「已核实」这一态永远走不到（旧缺陷，2026-12-04 修）。 */
    var done = lastClosedOfCard(cardId);
    if (done) {
      return '<button class="btn btn-ghost btn-xs" data-cat="cat:open-detail" data-id="' + E(done.id) + '">已核实</button>';
    }
    var ok = canDispatch();
    return '<button class="btn btn-outline btn-xs" ' +
      (ok ? 'data-cat="cat:dispatch" data-id="' + E(cardId) + '"' :
        'disabled title="当前账号没有审核权限"') +
      '>审核</button>';
  }

  /* 2026-12-03：操作列只保留「审核 / 审核中」两态（无在途工单 = 审核 可点，有在途工单 = 审核中）。
     为了让列表里两种状态都能看到，首次加载做一次数据整理（只跑一次，cat-audit-mix-v1）：
     ① 清掉上一版误加的演示工单（demo:true）；
     ② 若卡上仍挂着在途工单，撤销最早创建的 3 张卡的在途工单，让这几行回到「审核」可点，
        撤销记录在「工单记录」里仍是「已撤销」，可追溯。 */
  /* 演示工单（2026-12-04 用户要求）：错卡对账第一页要同时看到
     「审核」（无工单）／「审核中·待处理」／「审核中·已处理」三种组合。
     每次加载都做幂等对齐：只碰这三张卡上「演示来源」的工单（派单备注以「演示：」开头），
     真实派单产生的工单原样保留。 */
  /* DEMO_CARDS：全部错卡均为演示数据，定义见模块顶部 */
  function isDemoTicket(t) {
    var l0 = (t && t.log && t.log[0]) || {};
    return String(l0.note || '').indexOf('演示：') === 0;
  }

  /* 旧库文案迁移：早前字典是 待审核 / 已驳回 / 已通过，工单上存的也是旧值 */
  function migrateTicketStatus() {
    var RENAME = { '待审核': '待定', '已驳回': '驳回', '已通过': '通过' };
    var changed = 0;
    (DB.tickets || []).forEach(function (t) {
      if (RENAME[t.auditStatus]) { t.auditStatus = RENAME[t.auditStatus]; changed++; }
    });
    if (changed) save();
    return changed;
  }

  /* 一次性清理存量测试工单（2026-12-04）：
     12-03 联调时在错卡池的 4 张卡上真实派过单，那些工单没有「演示：」标记，
     mixDemoData 不会接管它们 → 4 张卡全挂着在途单，列表整片「审核中」，
     演示数据铺不进任何一张卡。这里把这些**早期测试工单**标记为已撤销（不删除，
     保留在「工单记录」里可追溯），让对应卡回到「审核」可派单态。
     只处理错卡池这 4 张卡上、且创建早于本次改版的工单；本次之后真实派单不受影响。
     只跑一次，标记写 localStorage；要重跑就删掉这个 key。 */
  function retireLegacyTickets() {
    try {
      if (localStorage.getItem(RETIRE_KEY)) return 0;
      var cards = {};
      ['JX-2026-000091', 'JX-2026-000093', 'JX-2026-000118', 'JX-2026-000133'].forEach(function (c) { cards[c] = 1; });
      var now = nowStr();
      var n = 0;
      DB.tickets.forEach(function (t) {
        if (!cards[t.cardId]) return;
        if (isDemoTicket(t)) return;                       /* 演示单交给 mixDemoData 管 */
        if (t.stage !== 'pending' && t.stage !== 'rectifying' && t.stage !== 'reviewing') return;
        t.stage = 'cancelled';
        t.updatedAt = now;
        t.cancelReason = '历史测试工单，2026-12-04 演示数据重置时撤销';
        t.log = t.log || [];
        t.log.push({ action: '撤销工单', by: '系统', role: '', org: '', time: now, note: t.cancelReason });
        n++;
      });
      if (n) save();
      try { localStorage.setItem(RETIRE_KEY, now); } catch (e) {}
      return n;
    } catch (e) { return 0; }
  }

  function mixDemoData() {
    try {
      migrateTicketStatus();

      var cu = currentUser();
      var me = { account: cu.account, name: cu.name, role: cu.role, org: cu.org };
      function userOf(account) {
        var list = listOf('userData');
        for (var k = 0; k < list.length; k++) {
          if (String(list[k].account) === String(account)) {
            var u = list[k];
            return { account: u.account, name: u.name, role: u.roleName || u.role || '', org: u.org || '', region: u.region || '' };
          }
        }
        return null;
      }
      var other = userOf('jxzlyy') || { account: 'jxzlyy', name: '刘芳', role: '登记处 · 省级', org: '江西省肿瘤医院' };
      var now = nowStr();
      var DEMO_SET = {};
      DEMO_CARDS.forEach(function (c) { DEMO_SET[c] = 1; });
      /* 2026-12-21：错卡池里的工单全部只保留演示态。旧版点在「审核」候选卡上
         生成的普通工单也属于演示操作，不保留真实状态；加载时统一撤销并留痕，
         不删除历史。已撤销的旧单不重复处理，随后仍按 PLAN 铺演示态。 */
      var stale = DB.tickets.filter(function (t) {
        return DEMO_SET[t.cardId] && !isDemoTicket(t) && t.stage !== 'cancelled';
      });
      stale.forEach(function (t) {
        t.stage = 'cancelled';
        t.updatedAt = now;
        t.cancelReason = '演示态重置：错卡对账不保留真实审核状态';
        t.log = t.log || [];
        t.log.push({ action: '撤销工单', by: '系统', role: '', org: '', time: now, note: t.cancelReason });
      });
      var dropped = stale.length;

      /* 目标状态（2026-12-04 三改；2026-12-21 错卡池扩到 8 张）：列表与弹窗里能同时看到
         「审核 / 审核中·待处理 / 审核中·已处理 / 已核实」四种。
           JX-2026-000091 → 无工单              操作列「审核」     处理状态「—」
           JX-2026-000133 → 待处理 pending       操作列「审核中」   处理状态「待处理」
           JX-2026-000093 → 待复核 reviewing     操作列「审核中」   处理状态「已处理」
           JX-2026-000118 → 已结单 done          操作列「已核实」   处理状态「已完成」
           2026-12-21 新增：JX-2026-000145 / 000152 / 000158 → 无工单（操作列「审核」）
                            JX-2026-000141 → 已结单 done（操作列「已核实」）
         演示单由本函数全权管理：不参与 stripProcessing（见 isDemoTicket），
         每次加载按 PLAN 幂等对齐，用户在演示单上的操作刷新后回到这里定义的状态。
         真实派单的工单不受影响，处理结果仍然按「不落盘」规则每刷新还原。 */
      var PLAN = [
        { card: 'JX-2026-000091', stage: '', audit: '' },

        {
          card: 'JX-2026-000133', stage: 'pending', audit: '驳回',
          issue: '详细诊断结果为空（合并卡未补），请补充来源卡诊断信息。',
          handler: me, reviewer: other
        },

        {
          /* 待复核按需求 §8 规则 2「处理人提交处理结果后置为待定」，不是驳回 */
          card: 'JX-2026-000093', stage: 'reviewing', audit: '待定',
          issue: '发病日期晚于报告日期，请核对首次就诊记录后更正。',
          handler: other, reviewer: me,
          fixResult: '已更正', fixNote: '已按首次就诊记录将发病日期更正为 2024-05-18。'
        },

        {
          card: 'JX-2026-000118', stage: 'done', audit: '通过',
          issue: 'ICD-10 编码与病理报告不一致，请核对后更正并补充核对依据。',
          handler: other, reviewer: me,
          fixResult: '已更正', fixNote: '已按病理报告将 ICD-10 更正为 C16.9。'
        },

        /* 2026-12-21 扩充演示数据：新增 3 张无工单错卡（操作列「审核」）和 1 张已结单错卡（「已核实」），
           让错卡对账第一页同时有足够的「审核」态可派单行，并保留「审核中」「已核实」三态；
           新卡无历史工单，不受存量真实单影响。 */
        {
          /* 已结单（审核通过）：其未解决冲突按业务流程随审核闭环置为已解决 */
          card: 'JX-2026-000141', stage: 'done', audit: '通过',
          issue: '户籍详细地址未填写，请补充户籍地址及联系人信息后更正。',
          handler: other, reviewer: me,
          fixResult: '已更正', fixNote: '已补充户籍详细地址与联系人信息，并经随访核实。'
        },
        { card: 'JX-2026-000145', stage: '', audit: '' },
        { card: 'JX-2026-000152', stage: '', audit: '' },
        { card: 'JX-2026-000158', stage: '', audit: '' }
      ];

      /* 把一张演示单对齐到 PLAN 目标态（幂等：重复调用结果一致，不会重复写日志） */
      function applyDemoState(t, p) {
        t.stage = p.stage;
        t.auditStatus = p.audit;
        t.handler = p.handler;
        t.reviewer = p.reviewer;
        t.issue = p.issue || t.issue || '';
        t.updatedAt = now;
        if (p.stage === 'reviewing' || p.stage === 'done') {
          t.fixResult = p.fixResult || '';
          t.fixNote = p.fixNote || '';
          t.submittedAt = t.submittedAt || now;
          /* 提交版本必须等于报告卡当前版本：actApprove 会校验这一点，
             写成 cardVersion+1 会让「复核通过并结单」永远报「报告卡在提交后已被修改」。 */
          t.submitVersion = 'V' + cardVersion(p.card);
          t.rectifications = [{
            ver: t.submitVersion, at: t.submittedAt, by: p.handler.name, account: p.handler.account,
            reason: '提交处理结果：' + t.fixResult + '（' + t.fixNote + '）',
            ticketBase: 'V' + cardVersion(p.card)
          }];
          t.log = t.log || [];
          if (!t.log.some(function (l) { return l.action === '提交处理结果'; })) {
            t.log.push({ action: '提交处理结果', by: p.handler.name, role: p.handler.role, org: p.handler.org, time: t.submittedAt, note: t.fixResult });
          }
          if (p.stage === 'done') {
            t.closedAt = t.closedAt || now;
            if (!t.log.some(function (l) { return l.action === '复核通过并结单'; })) {
              t.log.push({ action: '复核通过并结单', by: p.reviewer.name, role: p.reviewer.role, org: p.reviewer.org, time: t.closedAt, note: '问题已核实' });
            }
          } else {
            t.closedAt = '';
          }
        } else {
          t.fixResult = '';
          t.fixNote = '';
          t.submittedAt = '';
          t.submitVersion = '';
          t.submitCheck = '';
          t.rectifications = [];
          t.closedAt = '';
          t.log = (t.log || []).filter(function (l) {
            return l.action !== '提交处理结果' && l.action !== '复核通过并结单';
          });
        }
      }

      var made = 0, fixed = 0;
      PLAN.forEach(function (p) {
        var exist = null;
        DB.tickets.forEach(function (t) {
          if (String(t.cardId) === String(p.card) && isDemoTicket(t)) exist = t;
        });

        /* ① 目标是无工单：清掉演示单（真实单不动） */
        if (!p.stage) {
          if (exist) {
            DB.tickets = DB.tickets.filter(function (t) { return t !== exist; });
            if (window.RQC_API && window.RQC_API.removeByWo) {
              try { window.RQC_API.removeByWo(exist.id); } catch (e) {}
            }
            dropped++;
          }
          return;
        }

        /* ② 已有演示单：无条件对齐到目标态（不做 stage 变化判断——
           否则 stripProcessing 把 reviewing 落盘成 pending 后，这里会以为「状态没变」而跳过修复） */
        if (exist) {
          applyDemoState(exist, p);
          fixed++;
          return;
        }

        /* ③ 没有演示单：新建 */
        var card = cardOf(p.card);
        if (!card) return;
        var base = cardVersion(p.card);
        var nowTag = p.stage === 'pending' ? '待处理' : (p.stage === 'done' ? '已结单' : '已处理待复核');
        var t = {
          id: newTicketId(),
          cardId: p.card,
          cardName: plain(card.name),
          cardOrg: plain(card.reportUnit),
          cardRegion: plain(card.region),
          issue: p.issue,
          verdict: '需核实修改',
          auditStatus: p.audit,
          machineStatus: plain(card.checkStatus),
          stage: p.stage,
          creator: other,
          handler: p.handler,
          reviewer: p.reviewer,
          createdAt: now,
          updatedAt: now,
          acceptedAt: '',
          submittedAt: '',
          closedAt: '',
          round: 0,
          baseVersion: base,
          baseSourceVersion: 1,
          submitVersion: '',
          submitCheck: '',
          fixResult: '',
          fixNote: '',
          rectifications: [],
          log: [{ action: '派单', by: other.name, role: other.role, org: other.org, time: now, note: '演示：' + nowTag }]
        };
        applyDemoState(t, p);
        DB.tickets.push(t);
        try {
          newAuditRecord(t);
          if (t.stage === 'reviewing' || t.stage === 'done') syncAuditRecord(t, p.audit, t.issue);
        } catch (e) {}
        made++;
      });

      /* 审核记录与对账日志也只还原到演示基线：审核 / 复核 / 通过产生的
         状态改写、联动结案均不跨刷新保留。RQC 先重置，再按当前演示单补回基线审核记录。 */
      var demoIds = DEMO_CARDS.map(function (c) { return caseIdOfCard(c); }).filter(Boolean);
      if (window.RQC_API && window.RQC_API.resetDemoCases) {
        try {
          window.RQC_API.resetDemoCases(demoIds);
          DB.tickets.forEach(function (t) {
            if (DEMO_SET[t.cardId] && isDemoTicket(t)) newAuditRecord(t);
          });
        } catch (e1) {}
      }
      if (window.MRL_API && window.MRL_API.resetDemoCases) {
        try { window.MRL_API.resetDemoCases(demoIds); } catch (e2) {}
      }
      if (made || fixed || dropped) save();
      return { made: made, fixed: fixed, dropped: dropped };
    } catch (e) { return null; }
  }

  /* 报告卡列表只打只读徽标补丁 */
  var baseRenderPage = window.renderPage;
  window.renderPage = function (id) {
    var ret = baseRenderPage.apply(this, arguments);
    if (id === PAGE) {
      try {
        var host = document.getElementById('pageContainer');
        if (host && !host.querySelector('.card-detail-page')) decorateRows();
      } catch (e) { /* 补丁失败不影响宿主 */ }
    }
    return ret;
  };

  /* 包装 cardListDetail：详情页返回列表后补丁仍生效 */
  var baseDetail = window.cardListDetail;
  if (typeof baseDetail === 'function') {
    window.cardListDetail = function (id) {
      var ret = baseDetail.apply(this, arguments);
      return ret;
    };
  }

  /* 包装 saveSourceRevision：处理人从待办点「去修改元数据」改完保存后，
     自动回到「我的待办」并重开处理任务弹窗（此时能看到新版本已生成，可以接着填说明提交）。
     不改变原保存逻辑，只在保存成功后补一步跳回。 */
  var baseSaveRevision = window.saveSourceRevision;
  if (typeof baseSaveRevision === 'function') {
    window.saveSourceRevision = function () {
      var tid = window.__catReturnTicket;
      var before = 0;
      try {
        var rec = (window.sourceDataRecords || []).filter(function (r) {
          return window.reportDataState && r.id === window.reportDataState.selectedSourceId;
        })[0];
        before = rec ? rec.version : 0;
      } catch (e0) {}
      var ret = baseSaveRevision.apply(this, arguments);
      if (!tid) return ret;
      var after = 0;
      try {
        var rec2 = (window.sourceDataRecords || []).filter(function (r) {
          return window.reportDataState && r.id === window.reportDataState.selectedSourceId;
        })[0];
        after = rec2 ? rec2.version : 0;
      } catch (e1) {}
      /* 只在真的存成功（版本号变了）时才跳回，校验失败要留在原页面改 */
      if (after <= before) return ret;
      window.__catReturnTicket = null;
      var t = byId(tid);
      if (t) {
        log(t, '修改元数据', '上报源数据已保存为 V' + after);
        save();
      }
      setTimeout(function () { returnToTodo(tid); }, 120);
      return ret;
    };
  }
  /* 回到「上报数据管理 ▸ 我的待办」并重开处理任务 */
  function returnToTodo(tid) {
    try {
      if (typeof window.navigateTo === 'function') window.navigateTo('datamgmt-source');
    } catch (e) {}
    setTimeout(function () {
      try {
        if (window.reportDataState) window.reportDataState.view = 'todo';
        if (typeof window.renderPage === 'function') window.renderPage('datamgmt-source');
      } catch (e2) {}
      setTimeout(function () {
        var t = byId(tid);
        if (t && (t.stage === 'pending' || t.stage === 'rectifying')) openHandleTask(tid);
      }, 160);
    }, 160);
  }

  /* 从待办进「修改元数据」后点「取消修订」：也要回到待办并重开处理任务，
     否则 __catReturnTicket 挂着不消费，下次保存别的记录会莫名跳回。 */
  document.addEventListener('click', function (e) {
    if (!window.__catReturnTicket) return;
    var el = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!el || !/取消修订|取消修改/.test(el.textContent || '')) return;
    var tid = window.__catReturnTicket;
    window.__catReturnTicket = null;
    setTimeout(function () { returnToTodo(tid); }, 160);
  }, false);

  /* 包装 exitCardEdit：从工单进入修改页后，保存/取消回到错卡对账重开本单 */
  var baseExit = window.exitCardEdit;
  if (typeof baseExit === 'function') {
    window.exitCardEdit = function (fromHis) {
      var ret = baseExit.apply(this, arguments);
      var tid = window.__catReturnTicket;
      if (tid) {
        window.__catReturnTicket = null;
        setTimeout(function () {
          var t = byId(tid);
          if (!t || !inFlight(t)) return;
          /* 回到「我的待办」并续上「处理任务」，处理人不用自己找单 */
          returnToTodo(tid);
        }, 120);
      }
      return ret;
    };
  }

  /* 包装 appendCardRevision：从工单进入的修改，记到工单流水上 */
  var baseAppend = window.appendCardRevision;
  if (typeof baseAppend === 'function') {
    window.appendCardRevision = function (cardId, reason) {
      var rec = baseAppend.apply(this, arguments);
      try {
        var t = ticketOfCard(cardId);
        var cu = currentUser();
        /* 只要这张卡有我负责的在途工单（待处理 / 待复核前）就留痕：
           接单环节已取消，处理人改数据时工单仍是 pending，不能再按 rectifying 判。 */
        if (t && inFlight(t) && t.handler && String(t.handler.account) === String(cu.account)) {
          var ver = 'V' + cardVersion(cardId);
          var txt = reason || '修改数据';
          t.rectifications = t.rectifications || [];
          t.rectifications.push({
            ver: ver,
            at: nowStr(),
            by: cu.name,
            account: cu.account,
            reason: txt,
            /* 与工单基线版本对比：能看出这条修订是本次整改内产生的 */
            ticketBase: 'V' + (t.baseVersion || 0)
          });
          log(t, '保存修订', txt + '（' + ver + '）');
          save();
        }
      } catch (e) { /* 留痕失败不阻断保存 */ }
      return rec;
    };
  }

  /* 派单入口挂到 window，供 hub 与内联 onclick 使用 */
  window.catDispatch = openDispatch;
  window.catOpenTicket = openTicket;

  /* 事件委托：行内「审核」按钮（错卡对账 / 兼容旧入口）→ 打开派单弹窗 */
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-cat="cat:dispatch"]') : null;
    if (!el) return;
    e.preventDefault();
    openDispatch(el.getAttribute('data-id') || '');
  }, false);

  /* 首次进入已渲染列表时补一次徽标（脚本可能在 renderPage 之后加载）。
     启动先做存储体检：清理本模块制造的重复/孤儿审核记录（历史上每次刷新重复补记录，
     曾把浏览器配额撑爆），再补旧工单的关联。顺序不能反。 */
  function bootRepair() {
    var rep = storageDoctor();
    migrateAuditLinks();
    return rep;
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(function () {
      bootRepair();
      var host = document.getElementById('pageContainer');
      if (host && host.querySelector('table.data-table') && !host.querySelector('.card-detail-page')) decorateRows();
    }, 60);
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(function () {
        bootRepair();
        var host = document.getElementById('pageContainer');
        if (host && host.querySelector('table.data-table') && !host.querySelector('.card-detail-page')) decorateRows();
      }, 60);
    });
  }

  /* 供后续分段追加 */
  window.__CAT_INTERNAL__ = {
    E: E, nowStr: nowStr, toast: toast, plain: plain,
    DB: DB, save: save, load: load, newTicketId: newTicketId,
    currentUser: currentUser, canDispatch: canDispatch, canSupervise: canSupervise,
    provinces: provinces, citiesOf: citiesOf, districtsOf: districtsOf,
    orgsOf: orgsOf, usersOfOrg: usersOfOrg, cityOfCard: cityOfCard, districtOfCard: districtOfCard,
    inFlight: inFlight, byId: byId, ticketOfCard: ticketOfCard, lastClosedOfCard: lastClosedOfCard,
    pendingOf: pendingOf, reviewingOf: reviewingOf,
    cardOf: cardOf, cardVersion: cardVersion,
    STAGE_TEXT: STAGE_TEXT, PROGRESS_TEXT: PROGRESS_TEXT, STAGE_BADGE: STAGE_BADGE,
    progressHtml: progressHtml, openTicket: openTicket, openDispatch: openDispatch,
    renderTodoBlock: renderTodoBlock, rowActionHtml: rowActionHtml
  };

  /* ==================== 自测钩子（?cat-selftest=1） ====================
     在真实浏览器会话里跑一遍完整派单流程，把结果写进 document.title，
     便于外部用窗口标题直接确认是否成功（不用抢前台焦点、不用人工点击）。
     仅在 URL 带该参数时启用，正常使用完全不受影响。 */
  function runSelfTest() {
    var out = [];
    function say(s) { out.push(s); try { document.title = 'SELFTEST ' + out.join(' | '); } catch (e) {} }
    say('start');
    try {
      var btns = document.querySelectorAll('[data-cat="cat:dispatch"]');
      say('dispatchBtns=' + btns.length);
      if (!btns.length) { say('FAIL-no-dispatch-btn'); return; }
      btns[0].click();
      var waited = 0;
      while (!document.querySelector('[data-cat="cat:dispatch-ok"]') && waited < 40) { waited++; }
      var okBtn = document.querySelector('[data-cat="cat:dispatch-ok"]');
      say('modal=' + (okBtn ? 'yes' : 'no'));
      if (!okBtn) { say('FAIL-no-modal'); return; }
      var ta = document.querySelector('[data-cat="cat:opinion"]');
      if (ta) { ta.value = '自测派单 ' + new Date().toTimeString().slice(0, 8); ta.dispatchEvent(new Event('input', { bubbles: true })); }
      say('opinionFilled=' + (ta && ta.value ? 'yes' : 'no'));
      var before = DB.tickets.length;
      okBtn.click();
      var w2 = 0;
      while (DB.tickets.length === before && w2 < 60) { w2++; }
      var t = DB.tickets[0];
      say('tickets=' + DB.tickets.length);
      if (t) {
        say('id=' + t.id);
        say('stage=' + t.stage);
        say('handler=' + (t.handler ? t.handler.name : '?'));
        say('auditId=' + (t.auditId || 'none'));
        /* 落盘校验：重新读 localStorage，确认真的写进去了 */
        var raw = localStorage.getItem(LS_KEY);
        say('persisted=' + (raw && raw.indexOf(t.id) >= 0 ? 'yes' : 'NO'));
        var recs = (window.RQC && window.RQC.db) ? window.RQC.db().records.length : -1;
        say('rqcRecords=' + recs);
        var lsKB = 0;
        for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); lsKB += k.length + (localStorage.getItem(k) || '').length; }
        say('lsKB=' + Math.round(lsKB / 1024));
      }
      say(DB.tickets.length > 0 ? 'PASS' : 'FAIL-no-ticket');
    } catch (e) {
      say('EXCEPTION:' + (e && e.message ? e.message : e));
    }
    try { window.__SELFTEST_RESULT__ = out.join(' | '); } catch (e) {}
  }

  /* ?cat-selftest=records：验证「审核记录」区（2026-12-04 起在审核 / 工单弹窗里）
     能看到工单产生的审核记录 */
  function runRecordsSelfTest() {
    var out = [];
    function say(s) { out.push(s); try { document.title = 'RECORDS ' + out.join(' | '); } catch (e) {} }
    try {
      var t = DB.tickets[0];
      if (!t) { say('FAIL-no-ticket'); return; }
      openTicket(t.id);
      var m = document.querySelector('.cat-modal');
      if (!m) { say('FAIL-no-modal'); return; }
      var titles = Array.prototype.map.call(m.querySelectorAll('.cat-sec-title'), function (x) { return x.textContent.trim(); });
      var hasSec = titles.some(function (x) { return /^审核记录/.test(x); });
      say('recordsSec=' + (hasSec ? 'yes' : 'NO'));
      var tbl = m.querySelector('table.cat-tbl');
      var rows = tbl ? tbl.querySelectorAll('tbody tr') : [];
      say('rows=' + rows.length);
      var sample = rows.length ? (rows[0].textContent || '').replace(/\s+/g, ' ').slice(0, 90) : '';
      say('sample=' + sample);
      say(hasSec && rows.length > 0 ? 'PASS' : 'FAIL-no-audit-row');
      closeModals();
    } catch (e) {
      say('EXCEPTION:' + (e && e.message ? e.message : e));
    }
    try { window.__SELFTEST_RESULT__ = out.join(' | '); } catch (e) {}
  }

  /* ?cat-selftest=align：逐字段比对「工单详情」与「审核记录」显示的内容是否一致 */
  function runAlignSelfTest() {
    var out = [];
    function say(s) { out.push(s); try { document.title = 'ALIGN ' + out.join(' | '); } catch (e) {} }
    try {
      var t = DB.tickets[0];
      if (!t) { say('FAIL-no-ticket'); return; }
      say('ticket=' + t.id);
      var rec = null;
      var recs = (window.RQC && window.RQC.db) ? (window.RQC.db().records || []) : [];
      recs.forEach(function (r) { if (r.woId === t.id) rec = r; });
      if (!rec) { say('FAIL-no-record'); return; }
      say('auditId=' + rec.auditId);
      /* 逐项比对 */
      var pairs = [
        ['审核状态', t.auditStatus, rec.status],
        ['审核人', t.creator.name, rec.auditor],
        ['审核时间', String(t.createdAt).slice(0, 16), String(rec.auditTime).slice(0, 16)],
        ['审核意见', t.issue, rec.opinion],
        ['处理人', t.handler ? t.handler.name : '', rec.handler || ''],
        ['机校结果', t.machineStatus || '', rec.machineStatus || '']
      ];
      /* 报告卡 ↔ 病例ID 是两个不同标识（卡号 JX-... 与病例号 JX-C...），
         这里校验的是「审核记录里的病例号能由本工单的卡号换算出来」，不是字符串相等。 */
      var expectCase = caseIdOfCard(t.cardId);
      var cardOk = String(rec.caseId) === String(expectCase);
      say('报告卡→病例ID=' + (cardOk ? 'SAME' : 'DIFF[' + expectCase + '|' + rec.caseId + ']'));
      if (!cardOk) diff.push('报告卡');
      var diff = [];
      var expectCase = '', cardOk = false;
      pairs.forEach(function (p) {
        var ok = String(p[1]) === String(p[2]);
        say(p[0] + '=' + (ok ? 'SAME' : 'DIFF[' + p[1] + '|' + p[2] + ']'));
        if (!ok) diff.push(p[0]);
      });
      say('diffCount=' + diff.length);
      say(diff.length === 0 ? 'PASS' : 'FAIL-diff:' + diff.join(','));
    } catch (e) {
      say('EXCEPTION:' + (e && e.message ? e.message : e));
    }
    try { window.__SELFTEST_RESULT__ = out.join(' | '); } catch (e) {}
  }

  try {
    if (location.search && location.search.indexOf('cat-selftest=align') >= 0) {
      setTimeout(function () {
        var tries = 0;
        (function wait() {
          if (DB.tickets.length || tries > 40) { runAlignSelfTest(); return; }
          tries++;
          setTimeout(wait, 150);
        })();
      }, 700);
    } else if (location.search && location.search.indexOf('cat-selftest=records') >= 0) {
      setTimeout(function () {
        var tries = 0;
        (function wait() {
          if (document.querySelector('#pageContainer table') || tries > 40) { runRecordsSelfTest(); return; }
          tries++;
          setTimeout(wait, 150);
        })();
      }, 700);
    } else if (location.search && location.search.indexOf('cat-selftest=1') >= 0) {
      setTimeout(function () {
        /* 等错卡对账渲染完再跑 */
        var tries = 0;
        (function wait() {
          if (document.querySelector('[data-cat="cat:dispatch"]') || tries > 40) { runSelfTest(); return; }
          tries++;
          setTimeout(wait, 150);
        })();
      }, 600);
    }
  } catch (e) {}
})();
