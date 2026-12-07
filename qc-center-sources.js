/* ============================================================================
 * qc-center-sources.js — 数据质控中心 · 偏差事件来源接入（闭环入口）
 *
 * 解决的问题：偏差事件列表 / 我的待办此前只有种子数据，看不出「这些事件从哪来」。
 * 本文件把专科画像的质控结果接成事件来源，形成闭环：
 *
 *   画像发现问题（缺字段 / 异常规则 / 采集核验规则）
 *      → 生成偏差事件（按规则类型定严重程度、按问题定责任科室、按时限定处理时限）
 *      → 责任人在「我的待办」看到并提交修正（修正回到画像或标注核对）
 *      → 审核人验证；验证通过后回查画像，确认问题已消失才允许关闭
 *      → 归档 / 预警 / 回溯 / 绩效都从同一批事件派生，不再各造数据
 *
 * 设计约束：
 *   1. 数据源只有专科画像。不读登记质控、死亡一致性、多源对账等模块——
 *      那些模块有自己的数据层与口径，混进来会造成同一问题两套编号。
 *   2. 不覆盖 qc-center-events.js 的路由，只在它注册之前？——不行，脚本顺序固定，
 *      所以采用「渲染前补齐」的方式（见 patch）。事件仍然由 events 模块渲染，
 *      本文件只负责在渲染前把画像问题同步成事件。
 *   3. 幂等：同一条瘤例的同一个问题只生成一条事件，用 sourceKey 去重，刷新不会重复建单。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-sources] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }
  var QCC = window.QCC;
  var E = QCC.E;

  /* ---------------- 来源规则映射 ----------------
     每个来源问题类型 → 严重程度 / 责任科室 / 处理时限 / 修正去向。
     「修正去向」决定提交修正时是回写画像（补录 / 核对）还是只记录说明。 */
  var SOURCE_RULES = {
    /* 缺失字段：按字段所属分区派科室——谁产生这条数据谁负责补 */
    /* 责任科室的判定原则：**谁产生这条数据，谁负责修正**。
       缺失字段按画像字段的 source（数据来源）派，而不是按分区派——
       「肿瘤特征」分区里的确诊日期来自登记报告卡，派给病理科没人能改；
       「诊疗过程」分区里的首次治疗日期来自治疗执行记录，派给肿瘤内科才对。
       这一点由 item.derived（派生字段）与下面 FIELD_SOURCE_DEPT 共同决定。 */
    missing: {
      defaultDept: '病案室',
      dimDept: {
        '患者基础': '登记处',
        '肿瘤特征': '登记处',
        '诊疗过程': '肿瘤内科',
        '随访与结局': '随访组'
      },
      severity: '重要',
      /* 派生字段（由推算 / 映射得到）不能直接补录，必须回源字段修，严重程度上调 */
      derivedSeverity: '严重',
      fixAction: 'supplement'
    },
    /* 内置异常规则：编码 / 分级 / 日期逻辑，属数据质量问题，普遍严重 */
    abnormal: {
      defaultDept: '病案室',
      severity: '严重',
      fixAction: 'review'
    },
    /* 采集核验规则：可配置的校验，严重程度取规则自身的 level */
    verify: {
      defaultDept: '病案室',
      severity: '重要',
      fixAction: 'review'
    }
  };

  /* 编码类规则归病案室，病理类归病理科，随访类归随访组——与画像字段的 source 同源 */
  var RULE_DEPT = {
    'QC-01': '病案室', 'QC-02': '随访组', 'QC-03': '随访组', 'QC-04': '随访组',
    'QC-05': '随访组', 'QC-06': '影像科', 'QC-07': '病案室', 'QC-08': '病理科',
    'QC-09': '随访组', 'QC-10': '随访组', 'QC-12': '病案室', 'QC-13': '登记处',
    /* 肿瘤相关死亡判定与失访确认：数据来自随访与死亡登记，归随访组 */
    'QC-14': '随访组', 'QC-15': '随访组'
  };

  /* 按字段的取值来源派单：与 SP_PROFILE_FIELDS 的 source 口径一一对应。
     派生字段（item.derived）不在这里列——它们要先回源字段修，源字段各自有自己的科室。 */
  var FIELD_SOURCE_DEPT = {
    age: '登记处', region: '登记处', insurance: '登记处', hospital: '登记处',
    screenorg: '登记处', screentype: '登记处', screendate: '登记处',
    screenresult: '登记处', screenadvice: '登记处',
    site: '病理科', path: '病理科', grade: '病理科', diag_basis: '病理科',
    tnm: '登记处', stage: '登记处', diagdate: '登记处',
    __modes: '肿瘤内科', mdt: '肿瘤内科',
    vital: '随访组', followstate: '随访组', lastfu: '随访组',
    death: '随访组', deathdate: '随访组', deathcausetype: '随访组', deathtumorrel: '随访组'
  };

  /* ---------------- 状态与去重 ---------------- */
  var LS_SYNC = 'jx.qcc.sources.sync.v1';   /* 最近一次同步时间 */
  var SYNCING = false;

  function api() { return window.SP_QC_API; }
  function ready() { return !!(api() && typeof api().listIssues === 'function'); }

  function sourceKeyOf(issue, lane, key) {
    return 'SP|' + issue.eventId + '|' + lane + '|' + key;
  }
  function findExisting(sourceKey) {
    return QCC.db.events.filter(function (e) { return e.sourceKey === sourceKey; })[0] || null;
  }

  /* 责任科室：先按规则 id 查表，再按字段分区查表，最后取默认 */
  function deptOf(issue, lane, item) {
    if (lane === 'abnormal' && RULE_DEPT[item.ruleId]) return RULE_DEPT[item.ruleId];
    if (lane === 'missing') {
      /* 优先按字段的取值来源派；来源表里没有的再退回分区默认 */
      if (FIELD_SOURCE_DEPT[item.key]) return FIELD_SOURCE_DEPT[item.key];
      var cfg = SOURCE_RULES.missing.dimDept;
      return cfg[item.dim] || SOURCE_RULES.missing.defaultDept;
    }
    if (lane === 'verify') {
      /* 核验规则比较两个画像字段（objA/objB），派给第一个字段的责任科室——
         写死病案室会把病理类问题派给没人能修的科室。 */
      var fk = item.objA || item.numField || '';
      if (fk && FIELD_SOURCE_DEPT[fk]) return FIELD_SOURCE_DEPT[fk];
      return SOURCE_RULES.verify.defaultDept;
    }
    return SOURCE_RULES.abnormal.defaultDept;
  }

  /* 画像侧的等级是「严重 / 警告 / 提示」，质控中心用的是「严重 / 重要 / 一般」。
     不做映射直接把「警告」塞进 severity 会让 QCC.createEvent 找不到处理时限而抛错，
     整个同步会被一条记录打断——这是接入时必须显式处理的边界。 */
  var LEVEL_MAP = { '严重': '严重', '警告': '重要', '提示': '一般', '重要': '重要', '一般': '一般' };

  function severityOf(lane, item) {
    if (lane === 'missing') return item.derived ? SOURCE_RULES.missing.derivedSeverity : SOURCE_RULES.missing.severity;
    var lv = LEVEL_MAP[item.level];
    if (lv) return lv;
    return lane === 'verify' ? SOURCE_RULES.verify.severity : SOURCE_RULES.abnormal.severity;
  }

  function summaryOf(issue, lane, item) {
    if (lane === 'missing') return '画像字段缺失：' + item.label + '（' + issue.patient + '）';
    if (lane === 'abnormal') return item.name + '（' + issue.patient + '）';
    return item.ruleName + '（' + issue.patient + '）';
  }

  function detailOf(issue, lane, item) {
    if (lane === 'missing') {
      return '画像「' + item.dim + '」分区的 ' + item.label + ' 未记录。' + (item.hint || '') +
        (item.derived ? '\n该字段为派生值，需回到源字段修正后重新校验。' : '');
    }
    if (lane === 'abnormal') return '规则「' + item.name + '」命中：' + item.current + '。\n建议：' + (item.suggest || '');
    return '采集核验规则「' + item.ruleName + '」命中：' + (item.current || '') + '。\n' + (item.message || '');
  }

  /* 责任人：走壳层推荐（责任科室优先 → 同机构优先 → 在岗且在办最少），找不到就留空（待分配）。
     早先直接取科室第一个人：实测 20 条肿瘤内科事件全压给王建国，同科室的李慧敏一条没有；
     也不看机构，赣州市人民医院的事件派给了省肿瘤医院的人。
     同步是逐条建单的，每建一条负载随即 +1，一批事件自然分摊开。
     返回整条推荐结果（含说明）：留痕要用派单当时的那一次，建完单再算一遍负载已经变了。 */
  function pickOwner(dept, hospital) {
    return QCC.recommendOwner ? QCC.recommendOwner({ dept: dept, hospital: hospital || '' }) : null;
  }

  /* ---------------- 同步：画像问题 → 偏差事件 ---------------- */
  function syncFromPortrait() {
    if (SYNCING || !ready()) return { created: 0, skipped: 0, reopened: 0, failed: 0, autoFixed: 0 };
    SYNCING = true;
    var created = 0, skipped = 0, closed = 0, failed = 0, fixedCount = 0;
    try {
      var issues = api().listIssues();
      /* 「治疗方式（六类）」只在六类治疗**全部**未记录时由画像合并成一条缺失项，
         但每个瘤例的治疗记录本就不同，所以仍按瘤例逐条建单。
         （早先误按患者合并，会把 18 个不同瘤例的问题压成 17 条，丢掉真实差异。）
         整批建单放在 batchNotify 里：一次同步给同一个人派几十条，通知合并成一条摘要。 */
      var runSync = function () {
        issues.forEach(function (issue) {
          var lanes = [
            { lane: 'missing', items: issue.missing },
            { lane: 'abnormal', items: issue.abnormal },
            { lane: 'verify', items: issue.verify }
          ];
          lanes.forEach(function (grp) {
            grp.items.forEach(function (item) {
              var key = grp.lane === 'missing' ? item.key : item.ruleId;
              var sourceKey = sourceKeyOf(issue, grp.lane, key);
              var exist = findExisting(sourceKey);
              if (exist) {
                /* 已存在的事件不再在这里判「是否已修复」：问题一旦消失就不再出现在
                   issues 列表里，这个分支根本走不到。统一交给末尾的反向回查。 */
                skipped++;
                return;
              }
              var dept = deptOf(issue, grp.lane, item);
              var severity = severityOf(grp.lane, item);
              var pick = pickOwner(dept, issue.hospital || '');
              var ownerId = pick ? pick.staff.id : '';
              /* 单条建单失败不能拖垮整批同步：记下失败原因、继续处理下一条，
                 最后把失败数一并返回，页面据此提示「N 条未能接入」。 */
              var ev;
              try {
                ev = QCC.createEvent({
                  summary: summaryOf(issue, grp.lane, item),
                  description: detailOf(issue, grp.lane, item),
                  dept: dept, doctor: '', hospital: issue.hospital || '',
                  severity: severity, ownerId: ownerId,
                  source: '专科画像 · ' + (grp.lane === 'missing' ? '字段缺失校验'
                    : grp.lane === 'abnormal' ? '内置异常规则' : '采集核验规则'),
                  recordRef: { patient: issue.patient, cardNo: issue.reportCardNo, recordId: issue.eventId }
                });
              } catch (err) {
                failed++;
                console.warn('[qcc-sources] 建单失败 ' + issue.eventId + '/' + key, err);
                return;
              }
              /* 接入层的来源信息：原模块能据此跳回、更新据此判重。
                 createEvent 不接受这些字段，建单后补写，避免改壳的签名。 */
              ev.sourceKey = sourceKey;
              ev.sourceModule = 'specialty-portrait';
              ev.sourceLane = grp.lane;
              ev.sourceRule = key;
              ev.sourceFixed = false;
              /* 建单人与指派人都是系统，不是当时触发同步的账号——留痕要如实。
                 否则同一条画像问题，谁先打开页面，创建人就成了谁。 */
              ev.createdBy = '系统同步 · 专科画像';
              ev.timeline[0].by = '系统同步 · 专科画像';
              ev.timeline[0].note = '画像质控命中，自动建单';
              if (ev.timeline[1] && ev.timeline[1].type === '分配') {
                ev.timeline[1].by = '系统自动派单';
                ev.timeline[1].note = '按责任科室、机构与在办量自动指派：' + ev.ownerName + '（' + ev.dept + '）' +
                  (pick && pick.byReviewer ? '；' + String(pick.reason || '').split('；')[1] : '');
              }
              created++;
            });
          });
        });
      };
      if (QCC.batchNotify) QCC.batchNotify(runSync); else runSync();

      /* 反向回查：逐条已有事件去问画像「这个问题还在吗」。
         不能只靠上面遍历 issues 的循环——问题一旦在画像里消失，它就不再出现在
         issues 列表里，那条事件永远得不到「已修复」的判定，只能一直挂着。
        这一步同时承担两件事：
           · 处理中/已升级/待分配 + 问题已消失 → 推进到「已修正」，等审核
           · 已关闭 + 问题又出现（源数据回退）   → 重新打开 */
      QCC.db.events.forEach(function (e) {
        if (e.sourceModule !== 'specialty-portrait') return;
        var evId = (e.recordRef || {}).recordId;
        if (!evId) return;
        var still = api().hasIssue(evId, e.sourceLane, e.sourceRule);

        if (e.status === '关闭') {
          if (still) {
            e.status = '处理中';
            e.timeline = e.timeline || [];
            e.timeline.push({ t: QCC.nowStr(), type: '重新打开', by: '系统定时任务', note: '源数据校验再次命中该问题，重新进入待办' });
            closed++;
          }
          return;
        }

        if (!still && (e.status === '处理中' || e.status === '已升级' || e.status === '待分配')) {
          e.sourceFixed = true;
          if (e.status === '待分配') {
            e.ownerId = e.ownerId || 'S010';
            e.ownerName = e.ownerName || '黄文斌';
          }
          e.status = '已修正';
          e.timeline = e.timeline || [];
          e.timeline.push({
            t: QCC.nowStr(), type: '源数据已修复', by: '系统同步',
            note: '画像侧该问题已消失（补录 / 核对），自动进入待验证'
          });
          fixedCount++;
        }
      });

      if (created || closed || fixedCount) QCC.save();
      /* 同步时间每次都要写：页面上的「最近同步」用来判断接入层有没有跑起来，
         只在有新增时写会让人误以为同步没执行。 */
      QCC.store.set(LS_SYNC, QCC.nowStr());
    } catch (err) {
      console.warn('[qcc-sources] 同步失败', err);
    } finally {
      SYNCING = false;
    }
    return { created: created, skipped: skipped, reopened: closed, failed: failed, autoFixed: fixedCount };
  }

  /* ---------------- 渲染前挂钩 ----------------
     events 模块负责渲染，本文件只在其渲染前补事件。用包装 QCC.renderPage，
     任何入口（菜单、详情返回、刷新）都会经过这里。 */
  var origRenderPage = QCC.renderPage;
  QCC.renderPage = function (id) {
    var pageId = String(id || '');
    /* 只在这些页面触发同步，避免每次切页都扫全队列 */
    if (pageId === 'qcc-events' || pageId === 'qcc-todo' || pageId.indexOf('qcc-event|') === 0) {
      syncFromPortrait();
    }
    return origRenderPage.apply(this, arguments);
  };

  /* ---------------- 修正回写 ----------------
     events 模块的「提交修正」最终调 QCC.submitCorrection。
     这里包一层：提交后把修正落到画像（标已核对 / 记录补录佐证），
     让「质控中心 → 画像」这条回路真正闭合。 */
  var origSubmitCorrection = QCC.submitCorrection;
  QCC.submitCorrection = function (eventId, data) {
    var res = origSubmitCorrection.apply(this, arguments);
    if (!res || !res.ok) return res;

    var e = QCC.findEvent(eventId);
    if (!e || e.sourceModule !== 'specialty-portrait' || !ready()) return res;

    var evId = (e.recordRef || {}).recordId;
    if (!evId) return res;

    /* 只对「核对类」问题回写已核对标记；缺失字段由补录动作本身解决，
       这里不替责任人做补录，避免质控中心凭空改画像数据。 */
    if (e.sourceLane === 'abnormal' || e.sourceLane === 'verify') {
      var r = api().confirmReviewed(evId, e.sourceLane, e.sourceRule);
      if (r && r.ok) {
        e.sourceReviewed = true;
        QCC.save();
      }
    }
    return res;
  };

  /* ---------------- 验证前回查 ----------------
     审核人点「验证通过」时，先看画像里该问题是否真的没了。
     还在 → 提示不能通过；已消失 → 放行。这是闭环里最容易流于形式的一步。 */
  var origTransition = QCC.transition;
  QCC.transition = function (eventId, action, payload) {
    if (action === 'verify' && payload && payload.pass && ready()) {
      var e = QCC.findEvent(eventId);
      if (e && e.sourceModule === 'specialty-portrait') {
        var evId = (e.recordRef || {}).recordId;
        if (evId && api().hasIssue(evId, e.sourceLane, e.sourceRule)) {
          return {
            ok: false,
            msg: '画像侧该问题仍存在，不能验证通过。请先回到原始数据修正，或由责任人补充说明后再提交。',
            blockedBySource: true
          };
        }
      }
    }
    if (action === 'verify' && payload && !payload.pass && ready()) {
      /* 驳回：把画像侧的修正痕迹撤回，问题重新进入质检清单。
         · 核对类   → 撤回「已核对」标记
         · 缺失字段 → 撤销补录值（否则错误的值留在画像里，问题「消失」了但数据是错的） */
      var e2 = QCC.findEvent(eventId);
      if (e2 && e2.sourceModule === 'specialty-portrait') {
        var ev2 = (e2.recordRef || {}).recordId;
        if (ev2) {
          if (e2.sourceLane === 'missing') api().unsupplement(ev2, e2.sourceRule);
          else api().reopen(ev2, e2.sourceLane, e2.sourceRule);
        }
      }
    }
    return origTransition.apply(this, arguments);
  };

  /* ---------------- 对外接口 ---------------- */
  QCC.sources = {
    sync: syncFromPortrait,
    lastSync: function () { return QCC.store.get(LS_SYNC) || ''; },
    /* 打开画像原始数据：质控中心详情页的「查看原始数据」用 */
    openOrigin: function (eventId) {
      var e = QCC.findEvent(eventId);
      if (!e || !ready()) return false;
      var evId = (e.recordRef || {}).recordId;
      if (!evId) return false;
      return QCC.sources.openOriginFor(evId);
    },
    /* 直接按瘤例 id 打开（统一待办里的「画像核验」没有偏差事件，只有瘤例 id） */
    openOriginFor: function (tumorEventId) {
      if (!ready() || !tumorEventId) return false;
      if (typeof window.navigateTo === 'function') window.navigateTo('sp-patients');
      /* 画像需先渲染出工作台，再开抽屉，否则 host 节点还不存在 */
      setTimeout(function () { api().openDrawer(tumorEventId); }, 150);
      return true;
    },
    /* 事件是否来自画像（详情页据此显示「来源」区块与原始数据入口） */
    isPortraitEvent: function (e) {
      return !!(e && e.sourceModule === 'specialty-portrait');
    },
    /* 源问题当前是否仍存在：详情页「源数据状态」标签用 */
    sourceState: function (e) {
      if (!e || e.sourceModule !== 'specialty-portrait' || !ready()) return null;
      var evId = (e.recordRef || {}).recordId;
      if (!evId) return null;
      var still = api().hasIssue(evId, e.sourceLane, e.sourceRule);
      return { stillThere: still, fixed: !still };
    },
    RULE_DEPT: RULE_DEPT,
    SOURCE_RULES: SOURCE_RULES
  };

  if (typeof console !== 'undefined') console.log('[qc-center] sources bridge loaded');
})();