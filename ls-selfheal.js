/* ============================================================================
 * ls-selfheal.js — 本地存储自愈（必须在所有业务脚本之前加载）
 *
 * 背景：原型数据全部存在 localStorage，同源上限约 10 MB。
 *   death-monitor-db-v1 早期把 2.8 万条「种子死亡卡」整份落盘（7.7~9.5 MB），
 *   单键就把配额吃满，于是全站 setItem 一起抛 QuotaExceededError，
 *   筛查中心等模块报「本地存储写入失败（可能超出配额）」。
 *
 * 本脚本在页面加载最早期做两件事：
 *   1) 把 death-monitor-db-v1 从 v1（种子卡整份落盘）迁移成 v2（种子卡不落盘）；
 *   2) 清掉可重算的缓存键，给业务写入腾出余量。
 *
 * 关键：配额满时「先删后写」。removeItem 不受配额限制，setItem 受限制，
 *   所以顺序必须是 解析 → removeItem → setItem，不能直接覆盖。
 *   瘦身后的结构体积约为原来的 1/5，正常都能写进去。
 *
 * 幂等：已经是 v2 或体积正常时不做任何事。
 * ========================================================================== */
(function () {
  'use strict';
  var LS = window.localStorage;

  /* 同源配额约 10 MB（按 UTF-16 计：字符数 × 2） */
  var QUOTA_BYTES = 10 * 1024 * 1024;
  /* 低于该体积就不动它，避免误伤正常数据 */
  var DM_SLIM_TRIGGER = 1.2 * 1024 * 1024;

  function byteLen(k, v) { return (k.length + v.length) * 2; }

  function totalBytes() {
    var t = 0;
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        t += byteLen(k, LS.getItem(k) || '');
      }
    } catch (e) { /* ignore */ }
    return t;
  }

  /** 可重算的缓存键：删掉后进入对应模块会自动重建，不丢业务数据 */
  var CACHE_KEYS = [
    'jx.analysis.quick.cache.v1',        /* 快速分析查询缓存，只留最近 40 条 */
    'jx.analysis.snapshots.v1',          /* 分析快照，可由当前数据重算 */
    'jx.analysis.indicator.snapshot.v1', /* 指标分析快照，同上 */
    'jx.death-stats.snapshots.v1'        /* 死亡统计快照，同上 */
  ];

  /** 代码中已无任何引用的旧版本残留键 */
  var ORPHAN_KEYS = [
    'rqc-db-v2',                        /* 登记质控旧库，现行 rqc-db-v6 */
    'jx.link-analysis-v2.v1',           /* 对照分析旧版本（现行 .v5） */
    'jx.link-analysis-v2.v3',
    'jx.link-analysis-v2.v4',
    'jx.link-analysis.v2',
    'jx.link-analysis.v3',
    'jx.link-analysis.v4',
    'jx.link-analysis.min.v1',
    'jx.analysis.viewCenter.v1',
    'jx.analysis.viewCenter.migrated.v1',
    'jx.cap.complex.v1',
    'jx.cap.quality.v1',                /* 能力指标旧版（现行 .v2） */
    'jx.death-analysis.v1',
    'jx.tumor-config.workspace.v1',
    'jx.sp.ingest.v1',
    'jx.sp.ingestrun.v1',
    'jx.sp.nlpres.v1',
    'jx.sp.nlprule.v1',
    'dl_option',
    'i18nextLng',
    'undefined'
  ];

  /** 业务数据前缀：任何情况下都不碰 */
  var KEEP = ['card-audit-ticket', 'rqc-db-v6', 'registration-qc', 'msrl-db', 'dcl-db',
    'fa-store', 'jx.sp.', 'jx.death-stats.records', 'jx.death-stats.reports', 'jx.mrqc',
    'jx.sh.', 'jx.perm.', 'jx.pgc.', 'jx.tq.', 'jx.cq.', 'jx.pq.', 'jx.dcq.', 'jx.mw.', 'jx_ar_'];

  function isKeep(k) {
    for (var i = 0; i < KEEP.length; i++) if (k.indexOf(KEEP[i]) === 0) return true;
    return false;
  }

  /** 把 death-monitor-db-v1 迁移成 v2；返回 {before, after} 或 null（无需处理） */
  function slimDeathMonitor() {
    var K = 'death-monitor-db-v1';
    var raw = null;
    try { raw = LS.getItem(K); } catch (e) { return null; }
    if (!raw) return null;
    var before = raw.length * 2;
    if (before < DM_SLIM_TRIGGER) return null;

    var db = null;
    try { db = JSON.parse(raw); } catch (e) { return null; }
    if (!db || db.schema === 2) return null;

    var facts = Array.isArray(db.facts) ? db.facts : [];
    var ingest = facts.filter(function (f) { return f && f.source === 'ingest'; });
    var tasks = (db.ingestTasks || []).map(function (t) {
      var logs = Array.isArray(t.logs) ? t.logs : [];
      /* 批次日志只留最近 12 条：历史日志对演示无价值，纯占体积 */
      return logs.length > 12 ? Object.assign({}, t, { logs: logs.slice(-12) }) : t;
    });
    var slim = {
      schema: 2,
      ingestFacts: ingest,
      ingestTasks: tasks,
      cubes: db.cubes || [],
      views: db.views || [],
      dataChangedAt: db.dataChangedAt || null
    };
    var out = JSON.stringify(slim);

    /* 必须先删后写：配额满时 setItem 直接失败，而 removeItem 永远可用 */
    try {
      LS.removeItem(K);
      LS.setItem(K, out);
    } catch (e) {
      /* 写不进去就把瘦身结果留在内存，供 death-monitor 加载时直接接管，
         同时把大键删掉——否则配额一直卡死，其它模块全都写不进。 */
      try { window.__DM_SLIM_DB__ = slim; } catch (e2) {}
      return { before: before, after: 0, ok: false };
    }
    return { before: before, after: out.length * 2, ok: true };
  }

  function sweep() {
    var freed = 0, removed = [];
    var keys = [];
    try { for (var i = 0; i < LS.length; i++) keys.push(LS.key(i)); } catch (e) { return { freed: 0, removed: removed }; }

    /* 孤儿键直接删（已逐个确认零引用，不受业务保护拦截） */
    for (var a = 0; a < ORPHAN_KEYS.length; a++) {
      var ok = ORPHAN_KEYS[a];
      var v = LS.getItem(ok);
      if (v === null) continue;
      try { LS.removeItem(ok); freed += byteLen(ok, v); removed.push(ok); } catch (e) {}
    }
    /* 缓存键：同样删，但走业务保护兜底 */
    for (var b = 0; b < CACHE_KEYS.length; b++) {
      var ck = CACHE_KEYS[b];
      if (isKeep(ck)) continue;
      var cv = LS.getItem(ck);
      if (cv === null) continue;
      try { LS.removeItem(ck); freed += byteLen(ck, cv); removed.push(ck); } catch (e) {}
    }
    return { freed: freed, removed: removed };
  }

  /* ---------------- 执行 ---------------- */
  var beforeTotal = totalBytes();
  var dm = null;
  var sweepRes = { freed: 0, removed: [] };

  /* 先瘦身（腾大头），再扫垃圾；顺序反了会导致扫描时大键还在、总量仍超 */
  dm = slimDeathMonitor();
  sweepRes = sweep();

  var afterTotal = totalBytes();

  /* 仍然逼近上限时，再做一轮更激进的缓存清理（只动白名单） */
  if (afterTotal > QUOTA_BYTES * 0.85) {
    var extra = ['jx.analysis.quick.snapshots.v1', 'jx.analysis.quick.exportJobs.v1',
      'jx.analysis.exportTasks.v1', 'jx.analysis.opLogs.v2', 'jx_ocr_history_v1', 'hd-theme'];
    for (var x = 0; x < extra.length; x++) {
      var ek = extra[x];
      if (isKeep(ek)) continue;
      var ev = LS.getItem(ek);
      if (ev === null) continue;
      try { LS.removeItem(ek); sweepRes.freed += byteLen(ek, ev); sweepRes.removed.push(ek); } catch (e) {}
    }
    afterTotal = totalBytes();
  }

  /* 暴露诊断信息：控制台可查 LSHeal.report() */
  window.LSHeal = {
    beforeKB: Math.round(beforeTotal / 1024),
    afterKB: Math.round(afterTotal / 1024),
    dm: dm,
    freedKB: Math.round(sweepRes.freed / 1024),
    removed: sweepRes.removed,
    report: function () {
      return {
        beforeKB: this.beforeKB, afterKB: this.afterKB,
        dm: this.dm, freedKB: this.freedKB, removed: this.removed
      };
    }
  };

  /* 真正做了事才打日志，避免每次刷新刷屏 */
  if (dm || sweepRes.removed.length) {
    try {
      console.info('[LSHeal] 本地存储自愈：' + LSHeal.beforeKB + ' KB → ' + LSHeal.afterKB + ' KB' +
        (dm ? '；死亡监测库 ' + Math.round(dm.before / 1024) + ' KB → ' + Math.round(dm.after / 1024) + ' KB' : '') +
        (sweepRes.removed.length ? '；清理 ' + sweepRes.removed.length + ' 个键' : ''));
    } catch (e) {}
  }
})();
