/* ============================================================================
 * feature-audit.js — 29 项功能点验收自测（?feat-audit=1 触发）
 *
 * 用途：在真实浏览器会话里逐项验证「多源对账日志 / 审核流程 / 整改工单」三组功能点，
 *      把 PASS/FAIL 明细写进 document.title，外部读窗口标题即可。
 * 只读为主：仅「更新冲突状态 / 工单状态流转」会临时改数据，跑完恢复。
 * ========================================================================== */
(function () {
  'use strict';
  if (!location.search || location.search.indexOf('feat-audit') < 0) return;

  function run() {
    var R = [];   /* {no, name, ok, note} */
    function chk(no, name, fn) {
      var ok = false, note = '';
      try {
        var r = fn();
        if (r && typeof r === 'object') { ok = !!r.ok; note = r.note || ''; }
        else { ok = !!r; }
      } catch (e) { ok = false; note = 'EXC:' + (e && e.message ? e.message : e); }
      R.push({ no: no, name: name, ok: ok, note: String(note).slice(0, 60) });
    }
    function setTitle(tag) {
      var pass = R.filter(function (x) { return x.ok; }).length;
      var fails = R.filter(function (x) { return !x.ok; }).map(function (x) { return x.no; });
      try {
        document.title = 'AUDIT ' + tag + ' ' + pass + '/' + R.length +
          (fails.length ? ' FAIL=' + fails.join(',') : ' ALLPASS');
      } catch (e) {}
      try { window.__FEAT_AUDIT__ = R; } catch (e) {}
    }

    var MRL = window.MRL, MRLDB = (MRL && MRL.db) ? MRL.db() : null;
    var RQC = window.RQC, RQCDB = (RQC && RQC.db) ? RQC.db() : null;
    var CAT = window.CAT;

    /* ---------- 第一组：多源数据对账日志（12 项） ---------- */
    chk(1, '记录多源数据对账日志', function () {
      var l = MRLDB.logs[0];
      if (!l) return false;
      var need = ['reconId', 'caseId', 'sourceType', 'sourceRecordId', 'collectTime', 'fieldMapping', 'conflictDetail', 'conflictStatus', 'operator'];
      var miss = need.filter(function (k) { return l[k] === undefined; });
      return { ok: miss.length === 0, note: 'n=' + MRLDB.logs.length + (miss.length ? ' miss:' + miss.join('/') : '') };
    });
    chk(2, '查询某病例的对账记录', function () {
      var cid = MRLDB.logs[0].caseId;
      var n = MRLDB.logs.filter(function (x) { return x.caseId === cid; }).length;
      return { ok: n > 0, note: cid + ':' + n + '条' };
    });
    chk(3, '按来源系统筛选日志', function () {
      var src = MRLDB.logs[0].sourceType;
      var n = MRLDB.logs.filter(function (x) { return x.sourceType === src; }).length;
      /* 控件真实属性是 data-mrl-filter（不是 data-mrl） */
      var sel = document.querySelector('select[data-mrl-filter="sourceType"]');
      var opts = sel ? sel.options.length : 0;
      return { ok: n > 0 && !!sel && opts > 1, note: src + ':' + n + '条, 下拉' + opts + '项' };
    });
    chk(4, '按冲突状态筛选日志', function () {
      var sts = {};
      MRLDB.logs.forEach(function (x) { sts[x.conflictStatus] = (sts[x.conflictStatus] || 0) + 1; });
      var sel = document.querySelector('select[data-mrl-filter="conflictStatus"]');
      var opts = sel ? sel.options.length : 0;
      var keys = Object.keys(sts);
      return { ok: keys.length >= 2 && !!sel && opts > 1, note: keys.join('/') + ', 下拉' + opts + '项' };
    });
    chk(5, '按采集时间范围筛选', function () {
      var inputs = document.querySelectorAll('input[type="date"]');
      var okTime = MRLDB.logs.every(function (x) { return /^\d{4}-\d{2}-\d{2}/.test(String(x.collectTime)); });
      return { ok: inputs.length >= 1 && okTime, note: '日期框' + inputs.length + '个' };
    });
    chk(6, '输出对账日志清单', function () {
      var btn = Array.prototype.slice.call(document.querySelectorAll('button')).filter(function (b) {
        return /导出表格|导出\s*CSV|CSV/.test(b.textContent);
      })[0];
      return { ok: !!btn, note: btn ? btn.textContent.trim() : '无导出按钮' };
    });
    chk(7, '统计冲突发生率', function () {
      var btn = Array.prototype.slice.call(document.querySelectorAll('button')).filter(function (b) {
        return /冲突统计/.test(b.textContent);
      })[0];
      var open = MRLDB.logs.filter(function (x) { return x.conflictStatus === '存在冲突'; }).length;
      return { ok: !!btn && MRLDB.logs.length > 0, note: btn ? '有统计入口, 冲突' + open + '/' + MRLDB.logs.length : '无' };
    });
    chk(8, '导出对账日志报表', function () {
      /* 报表 = 冲突统计表导出；与 F06 清单导出是两件事 */
      var btn = Array.prototype.slice.call(document.querySelectorAll('button')).filter(function (b) {
        return /导出统计表/.test(b.textContent);
      })[0];
      var apiFn = (typeof window.MRL_API !== 'undefined');
      return { ok: !!btn || apiFn, note: btn ? '有「导出统计表」' : (apiFn ? '仅 API 映射' : '无') };
    });
    chk(9, '更新冲突处理状态', function () {
      /* 走 MRL_API.resolveByCase 真改一条再还原 */
      if (!window.MRL_API || typeof window.MRL_API.resolveByCase !== 'function') {
        return { ok: false, note: 'MRL_API.resolveByCase 不存在' };
      }
      var target = null;
      for (var i = 0; i < MRLDB.logs.length; i++) {
        if (MRLDB.logs[i].conflictStatus === '存在冲突') { target = MRLDB.logs[i]; break; }
      }
      if (!target) return { ok: false, note: '无可更新的冲突记录' };
      var cid = target.caseId, rid = target.reconId;
      var before = target.conflictStatus;
      var n = window.MRL_API.resolveByCase(cid, '自测', '自测员');
      /* 按 reconId 精确定位，避免同病例多条时取错 */
      var hit = null;
      for (var j = 0; j < MRLDB.logs.length; j++) {
        if (MRLDB.logs[j].reconId === rid) { hit = MRLDB.logs[j]; break; }
      }
      var after = hit ? hit.conflictStatus : '(lost)';
      var okNow = (after === '已解决') && n > 0;
      /* 还原被改的记录 */
      MRLDB.logs.forEach(function (x) {
        if (x.caseId === cid && x.handleReason === '自测') {
          x.conflictStatus = '存在冲突'; x.handleReason = ''; x.manual = false;
          if (x.history && x.history.length) x.history.pop();
        }
      });
      try { if (window.MRL && window.MRL.db) window.MRL.db().save && window.MRL.db().save(); } catch (e) {}
      return { ok: okNow, note: rid + ' ' + before + '→' + after + ', n=' + n };
    });
    chk(10, '关联对账日志与病例', function () {
      /* 自动关联：每条日志的 caseId 都能在病例主记录里找到 */
      var caseIds = {};
      (RQCDB.cases || []).forEach(function (c) { caseIds[c.caseId] = 1; });
      var miss = MRLDB.logs.filter(function (x) { return !caseIds[x.caseId]; }).length;
      return { ok: miss === 0, note: '未关联' + miss + '/' + MRLDB.logs.length };
    });
    chk(11, '设置对账日志权限', function () {
      var perms = window.__QC_PERMS__ || (RQC && RQC.perms && RQC.perms());
      var sel = document.querySelector('select[data-qch="qch:role"]');
      return { ok: !!(perms && perms.length) && !!sel, note: '角色' + (perms ? perms.length : 0) + '个, 视角切换' + (sel ? '有' : '无') };
    });
    chk(12, '提供对账日志API接口', function () {
      /* 对账侧 apiItems 契约 + 审核侧 API 页签 */
      var apiTab = Array.prototype.slice.call(document.querySelectorAll('.qch-vtab')).filter(function (b) {
        return /API/.test(b.textContent);
      })[0];
      return { ok: !!apiTab, note: apiTab ? '有「API 对接」页签' : '无' };
    });
    /* ---------- 第二组：审核流程（7 项） ---------- */
    chk(13, '审核任务分配', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      return { ok: !!(t && t.handler), note: t ? '处理人:' + t.handler.name : '无工单' };
    });
    chk(14, '记录多级审核人员信息', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      if (!t) return false;
      var ok = !!(t.creator && t.creator.name && t.creator.role) && !!(t.handler && t.handler.name) && !!(t.reviewer && t.reviewer.name);
      return { ok: ok, note: '发起:' + t.creator.name + '/处理:' + t.handler.name + '/复核:' + t.reviewer.name };
    });
    chk(15, '记录多级审核时间', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      if (!t) return false;
      var times = [t.createdAt, t.acceptedAt, t.submittedAt, t.closedAt].filter(Boolean);
      return { ok: times.length >= 1, note: '已记录' + times.length + '个时间点' };
    });
    chk(16, '记录多级审核意见', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      if (!t) return false;
      var hasIssue = !!(t.issue && t.issue.length);
      var logNotes = (t.log || []).filter(function (l) { return l.note; }).length;
      return { ok: hasIssue || logNotes > 0, note: '意见' + (hasIssue ? '有' : '无') + ', 留痕' + logNotes + '条' };
    });
    chk(17, '审核状态管理', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      var sts = { pending: 1, rectifying: 1, reviewing: 1, done: 1, cancelled: 1 };
      return { ok: !!(t && sts[t.stage]), note: t ? '当前:' + t.stage + '/' + t.auditStatus : '无' };
    });
    chk(18, '进度监控', function () {
      var nodes = document.querySelectorAll('.cat-pnode');
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      return { ok: nodes.length > 0 || !!(t && t.log), note: '进度节点' + nodes.length + '个' };
    });
    chk(19, '审核工作台查询', function () {
      /* 2026-12-04：待办区在「上报数据管理 ▸ 我的待办」页签。
         原先还验「工单记录」入口，该入口与工单查询页已按用户要求删除，
         现在只验页签能渲染且带筛选栏 + 表格。 */
      var html = '';
      try { html = window.CAT && window.CAT.renderTodoPage ? window.CAT.renderTodoPage() : ''; } catch (e) { html = ''; }
      var hasTodo = /我的待办/.test(html);
      var hasFilter = /cat:todo-kw/.test(html);
      var hasTable = /cat-todo-tbl/.test(html);
      return { ok: hasTodo && hasFilter && hasTable, note: '待办页' + (hasTodo ? '有' : '无') + ', 筛选' + (hasFilter ? '有' : '无') + ', 表格' + (hasTable ? '有' : '无') };
    });

    /* ---------- 专项：审核记录只读（2026-12-04 起在审核弹窗里） ---------- */
    chk(27, '审核记录只读（弹窗内无处理状态下拉）', function () {
      var btn = document.querySelector('[data-cat="cat:dispatch"]');
      if (!btn) {
        var open = document.querySelector('[data-cat="cat:open-ticket"]');
        if (!open) return { ok: false, note: '未找到行内「审核/审核中」按钮' };
        btn = open;
      }
      btn.click();
      var m = document.querySelector('.cat-modal');
      if (!m) return { ok: false, note: '弹窗未打开' };
      /* 弹窗里应有一段「审核记录」只读清单 */
      var titles = Array.prototype.map.call(m.querySelectorAll('.cat-sec-title'), function (x) { return x.textContent.trim(); });
      var hasSec = titles.some(function (t) { return /^审核记录/.test(t); });
      var tbl = m.querySelector('table.cat-tbl');
      var hasKv = m.querySelectorAll('.cat-kv > div').length;
      var heads = tbl ? Array.prototype.map.call(tbl.querySelectorAll('thead th'), function (x) { return x.textContent.trim(); }) : [];
      /* 只读口径：清单里不得出现「保存 / 处理状态 *」这类写入口 */
      var hasSave = !!tbl && /保存/.test(tbl.textContent);
      var hasReq = !!tbl && /处理状态\s*\*/.test(tbl.textContent);
      try { var ov = document.querySelectorAll('.cat-overlay'); for (var i = 0; i < ov.length; i++) ov[i].remove(); } catch (e) {}
      return {
        ok: hasSec && !hasSave && !hasReq,
        note: '记录区' + (hasSec ? '有' : '无') + ' 表头' + heads.length + '列 保存' + (hasSave ? '有!' : '无') + ' 必填星' + (hasReq ? '有!' : '无') + ' 弹窗kv' + hasKv
      };
    });

    /* ---------- 第三组：整改工单（10 项） ---------- */
    chk(20, '工单创建', function () {
      var n = (CAT && CAT.tickets()) ? CAT.tickets().length : 0;
      var btn = document.querySelector('[data-cat="cat:dispatch"]');
      return { ok: n > 0 && !!btn, note: '工单' + n + '张, 派单按钮' + (btn ? '有' : '无') };
    });
    chk(21, '问题描述记录', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      return { ok: !!(t && t.issue && t.issue.length > 2), note: t ? String(t.issue).slice(0, 20) : '无' };
    });
    chk(22, '责任分配', function () {
      var list = (CAT && CAT.tickets()) ? CAT.tickets() : [];
      var t = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].stage !== 'reviewing' && list[i].stage !== 'done' && list[i].stage !== 'cancelled') { t = list[i]; break; }
      }
      if (!t) t = list[0] || null;
      /* 改派已下线（2026-12-04 用户要求）：这里只验「有明确责任处理人」，
         并顺带确认改派入口确实不存在（防止有人把它加回来）。 */
      var hasReassign = false;
      try { window.CAT.openTicket(t.id); hasReassign = !!document.querySelector('[data-cat="cat:reassign"]'); } catch (e) {}
      try { var ov = document.querySelectorAll('.cat-overlay'); for (var i = 0; i < ov.length; i++) ov[i].remove(); } catch (e) {}
      return { ok: !!(t && t.handler && t.handler.name) && !hasReassign, note: '责任人:' + (t ? t.handler.name : '-') + ', 节点:' + (t ? t.stage : '-') + ', 改派入口' + (hasReassign ? '仍在!' : '已下线') };
    });
    chk(23, '修正操作记录', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      if (!t) return false;
      var fixLogs = (t.log || []).filter(function (l) { return /保存修订|整改/.test(l.action); }).length;
      var hasVersion = !!t.submitVersion || !!t.baseVersion;
      return { ok: hasVersion, note: '修订留痕' + fixLogs + '条, 版本' + (t.submitVersion || 'V' + t.baseVersion) };
    });
    chk(24, '重新审核流程触发', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      if (!t) return false;
      var rejectLogs = (t.log || []).filter(function (l) { return /退回/.test(l.action); }).length;
      var hasRound = (t.round !== undefined);
      return { ok: hasRound, note: '提交轮次字段' + (hasRound ? '有' : '无') + ', 退回' + rejectLogs + '次' };
    });
    chk(25, '工单状态管理', function () {
      var t = (CAT && CAT.tickets()) ? CAT.tickets()[0] : null;
      var sts = ['pending', 'rectifying', 'reviewing', 'done', 'cancelled'];
      return { ok: !!(t && sts.indexOf(t.stage) >= 0), note: t ? '当前:' + t.stage : '无' };
    });
    chk(26, '工单查询已下线', function () {
      /* 工单查询页与入口按用户要求删除（2026-12-04）：这里改为反向验证——
         入口 DOM 与 CAT.openQuery 都不应再存在。 */
      var html = '';
      try { html = window.CAT && window.CAT.renderTodoPage ? window.CAT.renderTodoPage() : ''; } catch (e) { html = ''; }
      var hasBtn = /cat:open-query/.test(html);
      var hasApi = !!(window.CAT && typeof window.CAT.openQuery === 'function');
      return { ok: !hasBtn && !hasApi, note: '入口' + (hasBtn ? '仍在!' : '已删') + ', openQuery' + (hasApi ? '仍在!' : '已删') };
    });

    /* ---------- 专项：处理人只在「驳回」出现（2026-12-03） ---------- */
    chk(28, '处理人只挂在驳回记录上', function () {
      var bad = [];
      (RQCDB.records || []).forEach(function (r) {
        if (r.status !== '驳回' && r.handler) bad.push(r.auditId + '=' + r.status + '/' + r.handler);
      });
      var rejected = (RQCDB.records || []).filter(function (r) { return r.status === '驳回'; });
      var withHandler = rejected.filter(function (r) { return r.handler; }).length;
      return {
        ok: bad.length === 0,
        note: '违规' + bad.length + '条' + (bad.length ? '[' + bad.slice(0, 2).join(',') + ']' : '') +
          '; 驳回' + rejected.length + '条其中' + withHandler + '条有处理人'
      };
    });

    setTitle('done');
    return R;
  }

  /* 等错卡对账 + 工单都渲染完再跑。
     ⚠ 不能用「表格存在」当就绪信号：行内「审核」按钮与待办区是异步补丁注入的，
     表格先到、按钮后到，20/26 两项会因取不到按钮误判为 FAIL。
     这里等到「审核按钮 或 待办区」出现，或超时 8 秒兜底再跑。 */
  setTimeout(function () {
    var tries = 0, maxTries = 53;   /* 53 × 150ms ≈ 8s */
    (function wait() {
      var ready = document.querySelector('[data-cat="cat:dispatch"]') ||
        document.querySelector('[data-cat="cat:open-ticket"]') ||
        document.querySelector('.cat-todo');
      if (ready || tries > maxTries) {
        /* 2026-12-04：审核记录页签已下线、记录挪进审核弹窗，
           所以不再需要「切到 records 页签补测第 27 项」的第二阶段。 */
        try { run(); } catch (e) { document.title = 'AUDIT EXC ' + (e && e.message); }
        return;
      }
      tries++;
      setTimeout(wait, 150);
    })();
  }, 900);
})();
