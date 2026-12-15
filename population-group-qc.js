/* ==========================================================================
 * 人群纳管与分组质控（population-group-qc.js）——渲染层
 *
 * 结构按「质控员的一天」组织，不按三张表组织：
 *
 *   ① 工作台 pg-workbench
 *        · 环节漏斗：纳管 → 建档 → 分组 → 干预，每环节给出 已闭环/待处置/缺陷 与
 *          卡在该环节的患者数（点环节进入该环节的处理台）
 *        · 待办队列：把三环节未闭环事项聚合成「一个对象 + 一件事 + 影响 + 下一步」，
 *          按 阻塞/高/常规 排序，可直接推进
 *   ② 环节处理台 pg-stage|enroll|archive|group
 *        三个环节各自的质控清单（原三张主表），只从漏斗/待办进入，
 *        顶部显示「本环节在整条链路中的作用 + 上游传入的筛选」并提供返回
 *   ③ 患者链路详情 pg-case|patient|<患者ID>
 *        同一患者的 纳管/建档/分组/干预 四环节状态 + 逐步可操作入口，
 *        这是「换块」的唯一通道，避免用户在三个页签间盲跳
 *   ④ 记录详情 pg-case|enroll|…  pg-case|archive|…  pg-case|group|…
 *        单条记录的质控判定、意见提交、操作日志；顶部带「患者链路位置」
 *
 * 所有数据与判定来自 population-group-qc-data.js（window.PGCD）。
 * 链路规则、待办聚合、环节漏斗见该文件 chainOf / pendingList / flowStats。
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.PGCD, U = window.qcUI;
  if (!D || !U) return;
  var E = D.esc;

  var HOME = 'pg-workbench';
  var STAGE = 'pg-stage|';
  var CASE = 'pg-case|';

  /* ==================== 样式 ==================== */
  var CSS = [
    '#pageContainer .pg-page{min-width:0}',
    /* 环节漏斗 */
    '#pageContainer .pg-flow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:16px}',
    '#pageContainer .pg-node{border:1px solid var(--border);border-radius:8px;background:#fff;padding:12px 14px;cursor:pointer;transition:border-color .12s,box-shadow .12s;position:relative}',
    '#pageContainer .pg-node:hover{border-color:#9aa8b6;box-shadow:0 1px 4px rgba(15,23,42,.08)}',
    '#pageContainer .pg-node .st{font-size:13px;font-weight:600;color:#244765;display:flex;align-items:center;gap:6px}',
    '#pageContainer .pg-node .st .ix{width:18px;height:18px;border-radius:50%;background:#244765;color:#fff;font-size:11px;display:inline-flex;align-items:center;justify-content:center;font-weight:600}',
    '#pageContainer .pg-node .big{font-size:22px;font-weight:700;color:#0f172a;line-height:1.3;margin-top:6px}',
    '#pageContainer .pg-node .big small{font-size:12px;font-weight:400;color:#94a3b8;margin-left:4px}',
    '#pageContainer .pg-node .sub{font-size:12px;color:#64748b;margin-top:4px}',
    '#pageContainer .pg-node .sub b{font-weight:600}',
    '#pageContainer .pg-node .sub .warn{color:#b45309}',
    '#pageContainer .pg-node .sub .bad{color:#b91c1c}',
    '#pageContainer .pg-node .sub .ok{color:#2e7d32}',
    '#pageContainer .pg-node .go{position:absolute;right:10px;top:10px;font-size:12px;color:#94a3b8}',
    '#pageContainer .pg-node .bar{height:4px;border-radius:2px;background:#eef2f6;margin-top:8px;overflow:hidden;display:flex}',
    '#pageContainer .pg-node .bar i{display:block;height:100%}',
    /* 待办队列 */
    '#pageContainer .pg-todo{border:1px solid var(--border);border-radius:8px;background:#fff;overflow:hidden}',
    '#pageContainer .pg-todo-hd{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:#f8fafc;border-bottom:1px solid var(--border)}',
    '#pageContainer .pg-todo-hd .tt{font-size:14px;font-weight:600;color:#0f172a}',
    '#pageContainer .pg-todo-hd .ct{font-size:12px;color:#64748b}',
    '#pageContainer .pg-seg{display:flex;gap:4px;flex-wrap:wrap}',
    '#pageContainer .pg-seg button{padding:4px 10px;border:1px solid var(--border);background:#fff;border-radius:5px;font-size:12px;color:#475569;cursor:pointer}',
    '#pageContainer .pg-seg button.on{background:#244765;border-color:#244765;color:#fff}',
    '#pageContainer .pg-item{display:grid;grid-template-columns:58px 58px 158px minmax(0,1fr) 104px;gap:12px;align-items:start;padding:11px 14px;border-bottom:1px solid #eef2f6}',
    '#pageContainer .pg-item:last-child{border-bottom:0}',
    '#pageContainer .pg-item:hover{background:#fafcfe}',
    '#pageContainer .pg-item .obj{font-size:12px;line-height:1.5}',
    '#pageContainer .pg-item .obj b{display:block;color:#0f172a;font-size:13px;font-weight:600}',
    '#pageContainer .pg-item .obj span{color:#94a3b8}',
    '#pageContainer .pg-item .what{min-width:0}',
    '#pageContainer .pg-item .what .t{font-size:13px;color:#0f172a;line-height:1.5}',
    '#pageContainer .pg-item .what .im{font-size:12px;color:#94a3b8;margin-top:2px;line-height:1.45}',
    '#pageContainer .pg-item .next{font-size:12px;display:flex;flex-direction:column;gap:5px;align-items:flex-end}' + '\n' +
    '#pageContainer .pg-item .next .lnk{display:flex;gap:8px;justify-content:flex-end}',
    '#pageContainer .pg-pri{display:inline-block;font-size:11px;padding:1px 7px;border-radius:10px;font-weight:600;white-space:nowrap}',
    '#pageContainer .pg-pri.blocker{background:#fdeaea;color:#b91c1c}',
    '#pageContainer .pg-pri.high{background:#fff4e5;color:#b45309}',
    '#pageContainer .pg-pri.normal{background:#eef4fb;color:#3a6491}',
    '#pageContainer .pg-stage-tag{font-size:11px;color:#64748b;background:#f1f5f9;border-radius:4px;padding:1px 6px;display:inline-block;text-align:center}',
    /* 环节处理台 */
    '#pageContainer .pg-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}',
    '#pageContainer .pg-tab{padding:7px 14px;border:1px solid var(--border);border-radius:6px;background:#fff;cursor:pointer;font-size:13px;color:#475569}',
    '#pageContainer .pg-tab:hover{border-color:#9aa8b6}',
    '#pageContainer .pg-tab.on{background:#244765;border-color:#244765;color:#fff;font-weight:600}',
    '#pageContainer .pg-tab .n{opacity:.7;margin-left:6px;font-size:12px}',
    '#pageContainer .pg-role{border:1px solid var(--border);border-left:3px solid #244765;border-radius:6px;background:#f8fafc;padding:10px 14px;margin-bottom:12px;font-size:13px;color:#334155;line-height:1.6}',
    '#pageContainer .pg-role b{color:#0f172a}',
    '#pageContainer .pg-role .ln{margin-top:4px;color:#64748b;font-size:12px}',
    '#pageContainer .pg-carry{display:flex;flex-wrap:wrap;align-items:center;gap:8px;background:#fffaf0;border:1px solid #f0d9b5;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#7a4a00}',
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
    '#pageContainer .pg-cond{font-family:ui-monospace,Consolas,monospace;font-size:12px;background:#f1f5f9;padding:2px 6px;border-radius:4px;color:#334155}',
    /* 患者链路四条 */
    '#pageContainer .pg-chain{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border:1px solid var(--border);border-radius:8px;background:#fff;overflow:hidden;margin-bottom:14px}',
    '#pageContainer .pg-step{padding:12px 14px;border-right:1px solid #eef2f6;position:relative;min-width:0}',
    '#pageContainer .pg-step:last-child{border-right:0}',
    '#pageContainer .pg-step .h{font-size:12px;color:#94a3b8;display:flex;align-items:center;gap:5px;margin-bottom:5px}',
    '#pageContainer .pg-step .h .d{width:16px;height:16px;border-radius:50%;font-size:10px;display:inline-flex;align-items:center;justify-content:center;background:#e2e8f0;color:#64748b;font-weight:600}',
    '#pageContainer .pg-step.done .h .d{background:#2e7d32;color:#fff}',
    '#pageContainer .pg-step.now .h .d{background:#d98b2b;color:#fff}',
    '#pageContainer .pg-step.block .h .d{background:#b91c1c;color:#fff}',
    '#pageContainer .pg-step .v{font-size:13px;font-weight:600;color:#0f172a;line-height:1.45;word-break:break-all}',
    '#pageContainer .pg-step .v.id{font-family:ui-monospace,Consolas,monospace;font-size:12px;font-weight:500;color:#3a6491}',
    '#pageContainer .pg-step .x{font-size:12px;color:#94a3b8;margin-top:3px;line-height:1.45}',
    '#pageContainer .pg-step .a{margin-top:6px}',
    '#pageContainer .pg-step.dim{background:#fbfcfd}',
    '#pageContainer .pg-step.dim .v{color:#94a3b8;font-weight:500}',
    '#pageContainer .pg-crumb{font-size:12px;color:#64748b;margin-bottom:10px}',
    '#pageContainer .pg-crumb a{color:#3a6491;cursor:pointer;text-decoration:none}',
    '#pageContainer .pg-crumb a:hover{text-decoration:underline}',
    '#pageContainer .pg-crumb i{font-style:normal;color:#cbd5e1;margin:0 6px}'
  ];
  (function () {
    var s = document.createElement('style');
    s.textContent = CSS.join('\n');
    document.head.appendChild(s);
  })();

  /* ==================== 功能点对照（保留需求原编号 1-8 / 2-8 / 3-8） ==================== */
  var FP_MAP = {
    '1 高危人群纳管主记录': [
      ['1-1', '加载高危人群纳管记录', '环节处理台「从来源系统加载」→ PGCD.reloadEnrolls；工作台漏斗「纳管」入口进入'],
      ['1-2', '校验纳管依据合规性', '列表「依据合规」列实时判定（家族史须 ≥2 名一级亲属确诊）+ 待办队列「纳管存在严重缺陷」直接承接'],
      ['1-3', '验证纳管时间及时性', '列表「时限(h)」列实时显示（确诊后 72 小时，超时标红）+ 记录详情「纳管时限及时性判定」'],
      ['1-4', '输出纳管超时预警清单', '处理台「导出超时清单」+ 待办队列按超时天数计入「整改超期」优先级'],
      ['1-5', '查询某患者的纳管质控状态', '患者链路详情 pg-case|patient|<患者ID> 的「纳管」环节；记录详情 pg-case|enroll|<纳管ID>'],
      ['1-6', '提交纳管质控意见', '记录详情意见表单 / 列表「质控意见」→ PGCD.submitOpinion，结论写回状态并落日志'],
      ['1-7', '导出纳管质控结果报表', '处理台「导出报表」→ PGCD.exportEnrollReport（统计 + 问题分布 + 依据分布 + 明细）'],
      ['1-8', '标记需整改的纳管记录', '记录详情/列表「标记整改」→ PGCD.markRectify（责任人 + 限期）；严重缺陷记录由待办队列逐条推进']
    ],
    '2 患者标准化健康档案': [
      ['2-1', '加载患者健康档案数据', '处理台顶部「数据来源 / 最近同步 / 同步方式」标注；待办队列「纳管已通过但未建档」定位应建档未建档'],
      ['2-2', '校验档案结构完整性', '处理台「结构完整性校验」→ PGCD.runArchiveChecks；列表「完整性/缺失」列 + 记录详情「标准结构完整性明细」'],
      ['2-3', '验证关键字段准确性', '处理台「关键字段核对」；记录详情「关键字段准确性核对」逐项比对患者主数据'],
      ['2-4', '输出档案更新滞后预警', '处理台「更新滞后预警」→ PGCD.staleArchiveList；待办队列「档案已 N 天未更新」'],
      ['2-5', '查询某患者的档案质控状态', '患者链路详情「建档」环节 → 记录详情 pg-case|archive|<档案ID>'],
      ['2-6', '提交档案质控修正意见', '记录详情意见表单 / 列表「修正意见」→ PGCD.submitOpinion(\'archive\',…)'],
      ['2-7', '导出档案质控汇总表', '处理台「导出汇总表」→ PGCD.exportArchiveReport'],
      ['2-8', '标记低质量档案', '记录详情/列表「标记低质量」→ PGCD.markLowQuality（通知科室）；待办队列「档案低质量」为阻塞项']
    ],
    '3 患者分组与干预策略': [
      ['3-1', '加载患者分组与干预记录', '处理台顶部「数据来源 / 同步方式」标注（分组引擎按条件计算）；记录详情「按条件同步成员」按规则重算'],
      ['3-2', '校验分组逻辑合理性', '处理台「分组逻辑校验」→ PGCD.runGroupChecks（高危组须含 III 期及以上或风险=高）'],
      ['3-3', '验证成员归属准确性', '处理台「成员归属核验」→ PGCD.memberAudit；待办队列「成员归属偏差」按组承接'],
      ['3-4', '输出分组冲突预警清单', '处理台「分组冲突清单」→ PGCD.groupConflicts；待办队列「分组矛盾 / 重复纳组」为阻塞项'],
      ['3-5', '查询某分组的质控状态', '患者链路详情「分组」环节 → 记录详情 pg-case|group|<分组ID>'],
      ['3-6', '提交分组质控意见', '记录详情意见表单 / 列表「质控意见」→ PGCD.submitOpinion(\'group\',…)，结论=通过/需调整'],
      ['3-7', '导出分组质控分析报表', '处理台「导出分析报表」→ PGCD.exportGroupReport（合规率 + 成员准确率 + 策略匹配度）'],
      ['3-8', '标记高风险分组', '记录详情/列表「标记高风险」→ PGCD.markHighRisk（触发紧急审查）；待办队列「分组被标记高风险」为阻塞项']
    ]
  };

  function fpListModal() {
    var total = 0, body =
      '<div class="pg-hint" style="margin-bottom:10px">需求原始 24 个功能点 → 本模块实现位置。' +
      '功能点与页面不是一一对应：一个功能点可能落在「工作台待办 / 环节处理台 / 记录详情 / 患者链路」多处，' +
      '以实现闭环为归属依据。</div>';
    Object.keys(FP_MAP).forEach(function (k) {
      total += FP_MAP[k].length;
      body += '<div style="font-weight:600;margin:12px 0 6px">' + E(k) + '（' + FP_MAP[k].length + ' 项）</div>' +
        '<table class="data-table" style="width:100%;font-size:13px"><thead><tr><th style="width:52px">编号</th><th style="width:230px">功能点</th><th>实现入口</th></tr></thead><tbody>' +
        FP_MAP[k].map(function (r) {
          return '<tr><td>' + r[0] + '</td><td>' + E(r[1]) + '</td><td style="color:#475569">' + E(r[2]) + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
    U.modal('功能点 → 实现位置对照（共 ' + total + ' 项）', body,
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  /* ==================== 工作台：环节漏斗 ==================== */
  /* 漏斗不是统计图，是导航：点哪个环节就进哪个环节的处理台。
     「卡住」= 因本环节未闭环而无法往下走的患者数，直接由 chainOf 聚合。 */
  function flowNodes() {
    var f = D.flowStats();
    var nodes = [
      {
        stage: 'enroll', ix: '1', title: '纳管', obj: f.enroll,
        big: f.enroll.total, unit: '条纳管记录',
        sub: '已通过 <b>' + f.enroll.pass + '</b> · 待质控 <b class="warn">' + f.enroll.wait + '</b> · 需整改 <b class="bad">' + f.enroll.bad + '</b>',
        stuck: f.break.enroll, why: '卡在纳管：' + f.break.enroll + ' 人'
      },
      {
        stage: 'archive', ix: '2', title: '建档', obj: f.archive,
        big: f.archive.total, unit: '份健康档案',
        sub: '已通过 <b>' + f.archive.pass + '</b> · 待质控 <b class="warn">' + f.archive.wait + '</b> · 低质量 <b class="bad">' + f.archive.bad + '</b>',
        stuck: f.break.archive, why: '卡在建档：' + f.break.archive + ' 人'
      },
      {
        stage: 'group', ix: '3', title: '分组', obj: f.group,
        big: f.group.total, unit: '个分组',
        sub: '已通过 <b>' + f.group.pass + '</b> · 待质控 <b class="warn">' + f.group.wait + '</b> · 高风险 <b class="bad">' + f.group.bad + '</b>',
        stuck: f.break.group, why: '卡在分组：' + f.break.group + ' 人'
      },
      {
        stage: 'intervene', ix: '4', title: '干预', obj: f.intervene,
        big: f.intervene.ready, unit: '/ ' + f.intervene.total + ' 组已落地',
        sub: '随访计划与策略齐备 <b class="ok">' + f.intervene.ready + '</b> · 缺要素 <b class="warn">' + f.intervene.gap + '</b>',
        stuck: f.break.intervene, why: '卡在干预：' + f.break.intervene + ' 人'
      }
    ];
    return nodes;
  }

  function nodeHtml(n) {
    var o = n.obj, done = o.pass || 0, bad = o.bad || 0, wait = o.wait || 0;
    var tot = (done + bad + wait) || 1;
    var w1 = Math.round(100 * done / tot), w2 = Math.round(100 * bad / tot);
    var clickable = n.stage !== 'intervene';
    return '<div class="pg-node" ' + (clickable ? 'data-qc="pg:stage:' + n.stage + '"' : 'data-qc="pg:todo:filter:intervene"') + '>' +
      '<div class="go">' + (clickable ? '进入 →' : '看待办 →') + '</div>' +
      '<div class="st"><span class="ix">' + n.ix + '</span>' + E(n.title) + '</div>' +
      '<div class="big">' + n.big + '<small>' + E(n.unit) + '</small></div>' +
      '<div class="sub">' + n.sub + '</div>' +
      '<div class="sub" style="color:#b45309">' + E(n.why) + '</div>' +
      '<div class="bar"><i style="width:' + w1 + '%;background:#2e7d32"></i>' +
      '<i style="width:' + w2 + '%;background:#b91c1c"></i></div>' +
      '</div>';
  }

  /* ==================== 工作台：待办队列 ==================== */
  function filteredTodo() {
    var f = ST.filter.todo, list = D.pendingList();
    return list.filter(function (o) {
      if (f.stage && o.stage !== f.stage) return false;
      if (f.priority && o.priority !== f.priority) return false;
      if (f.scope === 'patient' && o.scope === 'group') return false;
      if (f.scope === 'group' && o.scope !== 'group') return false;
      return true;
    });
  }

  function todoRow(o) {
    var objBlock = o.scope === 'group'
      ? '<div class="obj"><b>' + E(o.name) + '</b><span>分组对象</span></div>'
      : '<div class="obj"><b>' + E(o.name || '—') + '</b><span>' + E(o.patientId) + '</span></div>';
    var target = o.target;
    var viewAct = target.kind === 'group' ? 'pg:detail:group:' + target.id :
      'pg:detail:' + target.kind + ':' + target.id;
    var chainAct = o.patientId ? 'pg:chain:' + o.patientId : '';
    var next = '<div class="next"><div class="lnk">' +
      '<button class="qc-link" data-qc="' + viewAct + '">看记录</button>' +
      (chainAct ? '<button class="qc-link" data-qc="' + chainAct + '">看链路</button>' : '') +
      '</div></div>';
    return '<div class="pg-item">' +
      '<div>' + priBadge(o.priority) + '</div>' +
      '<div><span class="pg-stage-tag">' + E(o.stage) + '</span></div>' +
      objBlock +
      '<div class="what"><div class="t">' + E(o.title) + '</div><div class="im">' + E(o.impact) + '</div></div>' +
      next + '</div>';
  }

  function renderTodo() {
    var all = D.pendingList(), list = filteredTodo(), sl = U.slice(list, ST.page.todo, PER_TODO);
    var f = ST.filter.todo;
    var cnt = { blocker: 0, high: 0, normal: 0 };
    all.forEach(function (o) { cnt[o.priority] = (cnt[o.priority] || 0) + 1; });

    var segs = [['', '全部 ' + all.length], ['blocker', '阻塞 ' + cnt.blocker], ['high', '高 ' + cnt.high], ['normal', '常规 ' + cnt.normal]];
    var segHtml = '<div class="pg-seg">' + segs.map(function (s) {
      return '<button class="' + (f.priority === s[0] ? 'on' : '') + '" data-qc="pg:todo:pri:' + s[0] + '">' + E(s[1]) + '</button>';
    }).join('') + '</div>';

    var stageSegs = [['', '全部环节'], ['纳管', '纳管'], ['建档', '建档'], ['分组', '分组'], ['干预', '干预']];
    var stageHtml = '<div class="pg-seg">' + stageSegs.map(function (s) {
      return '<button class="' + (f.stage === s[0] ? 'on' : '') + '" data-qc="pg:todo:stage:' + s[0] + '">' + E(s[1]) + '</button>';
    }).join('') + '</div>';

    return '<div class="pg-todo">' +
      '<div class="pg-todo-hd">' +
      '<span class="tt">待办队列</span>' +
      '<span class="ct">按「环节 → 优先级」排序，共 ' + list.length + ' 项（全量 ' + all.length + '）</span>' +
      '<span style="margin-left:auto"></span>' +
      segHtml +
      '</div>' +
      '<div class="pg-todo-hd" style="border-top:1px solid #eef2f6;padding-top:8px;padding-bottom:8px">' +
      '<span class="ct">按环节过滤</span>' + stageHtml +
      '<span class="ct" style="margin-left:auto">每页 ' + PER_TODO + ' 项</span>' +
      '</div>' +
      (sl.rows.length ? sl.rows.map(todoRow).join('')
        : '<div style="padding:28px;text-align:center;color:#94a3b8;font-size:13px">当前筛选下没有待办事项</div>') +
      U.pager(list.length, sl.page, PER_TODO, 'pgt') +
      '</div>';
  }

  /* ==================== 工作台：闭环说明 ==================== */
  function flowNote() {
    var f = D.flowStats();
    return U.note('本模块质控对象是<b>「一个患者从被纳入高危、到建档、到分组、到干预能否一路走完」</b>，' +
      '不是三张互不相干的表。链路规则：纳管未通过 → 建档结论不采信；档案低质量 → 分组字段不可信；' +
      '分组高风险 → 该组干预暂停。当前 ' + f.patients + ' 名患者中，' +
      '<b>' + f.break.enroll + '</b> 人卡在纳管、<b>' + f.break.archive + '</b> 人卡在建档、' +
      '<b>' + f.break.group + '</b> 人卡在分组、<b>' + f.break.intervene + '</b> 人卡在干预，' +
      '四环节全通的 <b>' + f.closed + '</b> 人。待办队列里的每一项都指向这条链上的一个断点。');
  }

  function renderHome() {
    var nodes = flowNodes();
    return '<div class="pg-page">' + head('') +
      '<div class="pg-flow">' + nodes.map(nodeHtml).join('') + '</div>' +
      '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:stage:enroll">开始处理纳管（' + D.flowStats().break.enroll + ' 人待推进）</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:stage:archive">处理建档</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="pg:stage:group">处理分组</button>' +
      '</div><div class="pg-hint">三个环节处理台不是三个独立菜单，是同一批患者在三道关口上的三个视图</div></div>' +
      renderTodo() +
      flowNote() +
      '</div>';
  }

  var STAGE_LIST = ['enroll', 'archive', 'group'];
  var STAGE_CN = { enroll: '纳管', archive: '建档', group: '分组' };
  var STAGE_TASK = {
    enroll: '确认这条纳管该不该立、立得及不及时',
    archive: '确认这个患者的健康数据是否完整可信',
    group: '确认这个患者被分到了对的分组、挂了对的策略'
  };
  var ST = {
    view: 'home',            /* home | stage | chain | record */
    stage: 'enroll',
    page: { enroll: 1, archive: 1, group: 1, todo: 1 },
    filter: {
      enroll: { state: '', basis: '', check: '', kw: '' },
      archive: { state: '', code: '', kw: '' },
      group: { kind: '', state: '', kw: '' },
      todo: { stage: '', priority: '', scope: '' }
    },
    carry: null,             /* 从待办/链路带进处理台的上下文筛选 */
    chain: { pid: '', from: 'home' },
    detail: { kind: '', id: '' }
  };
  var PER = 10, PER_TODO = 8;

  function curId() {
    if (ST.view === 'stage') return STAGE + ST.stage;
    if (ST.view === 'chain') return CASE + 'patient|' + ST.chain.pid;
    if (ST.view === 'record') return CASE + ST.detail.kind + '|' + ST.detail.id;
    return HOME;
  }
  function refresh() { window.renderPage(curId()); }

  /* ==================== 小工具 ==================== */
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  function sel(id, opts, v) {
    var h = '<select id="' + id + '">';
    (opts || []).forEach(function (o) {
      var vv = typeof o === 'object' ? o.v : o, ll = typeof o === 'object' ? o.l : o;
      h += '<option value="' + E(vv) + '"' + (String(v) === String(vv) ? ' selected' : '') + '>' + E(ll) + '</option>';
    });
    return h + '</select>';
  }
  function formRow(label, inner, hint) {
    return '<div class="fi"><label>' + E(label) + '</label>' + inner + (hint ? '<div class="hintx">' + E(hint) + '</div>' : '') + '</div>';
  }
  function optAll(list, placeholder) {
    return [{ v: '', l: placeholder || '全部' }].concat(list.map(function (x) { return { v: x, l: x }; }));
  }
  function filterBar(fields, key) {
    var n = Math.min(fields.length, 4);
    var h = '<div class="pg-filter" style="--pg-fcols:' + n + '">';
    fields.forEach(function (f) {
      var inner = String(f.inner).replace(/<(select|input)\s/, '<$1 data-pgf="' + f.key + '" ');
      h += '<div><label>' + E(f.label) + '</label>' + inner + '</div>';
    });
    return h + '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:filter:reset:' + key + '">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pg:filter:apply:' + key + '">应用筛选</button>' +
      '</div></div>';
  }
  function readFilter() {
    var out = {};
    document.querySelectorAll('[data-pgf]').forEach(function (el) {
      out[el.getAttribute('data-pgf')] = String(el.value || '').trim();
    });
    return out;
  }
  function stBadge(s, kind) {
    var tone = s === '已通过' ? 'success' : s === '需整改' || s === '低质量' || s === '高风险' ? 'danger' : 'caution';
    return '<span class="badge badge-' + tone + '">' + E(s) + '</span>';
  }
  function lvBadge(lv) { return '<span class="badge badge-' + (lv === '严重' ? 'danger' : 'caution') + '">' + E(lv) + '</span>'; }
  function okBadge(ok) { return '<span class="badge badge-' + (ok ? 'success' : 'danger') + '">' + (ok ? '通过' : '不通过') + '</span>'; }
  function scoreCell(v) {
    var tone = v >= 85 ? 'success' : v >= 70 ? 'caution' : 'danger';
    return '<span class="badge badge-' + tone + '">' + v + ' 分</span>';
  }
  function pct(n) { return String(n) + '%'; }
  function codeList(issues) {
    if (!issues || !issues.length) return '<span style="color:#2e7d32">无</span>';
    var seen = {}, out = [];
    issues.forEach(function (x) { if (!seen[x.code]) { seen[x.code] = 1; out.push(x.code); } });
    return out.map(function (c) {
      return '<span class="badge badge-' + (/缺失|不足|非法|异常|超时|不存在/.test(c) ? 'danger' : 'caution') + '">' + E(c) + '</span>';
    }).join(' ');
  }
  function priBadge(p) {
    var cn = { blocker: '阻塞', high: '高', normal: '常规' }[p] || p;
    return '<span class="pg-pri ' + E(p) + '">' + cn + '</span>';
  }

  /* ==================== 页头 ==================== */
  function head(sub, extraActs) {
    return U.head('人群纳管与分组质控', sub, '', false,
      (extraActs || '') +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:fp">功能点对照</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:reset">重置演示数据</button>');
  }

  /* 数据来源标注（接口自动同步，不做成按钮） */
  function srcBar(kind) {
    var si = D.syncInfo();
    var src = kind === 'enroll' ? si.enrollSources.join(' / ') :
      kind === 'archive' ? si.archiveSource : si.groupSource;
    var what = kind === 'enroll' ? '纳管记录' : kind === 'archive' ? '健康档案' : '分组与干预策略';
    return '<div class="pg-src">' +
      '<span class="k">数据来源</span><span class="v">' + E(src) + '</span>' +
      '<span class="k">·</span><span class="k">最近同步</span><span class="v">' + E(si.at) + '</span>' +
      '<span class="k">·</span><span class="k">同步方式</span><span>接口自动同步（' + E(what) + '）</span>' +
      '</div>';
  }

  /* 面包屑：让用户始终知道自己站在链条哪一层 */
  function crumb(parts) {
    return '<div class="pg-crumb">' + parts.map(function (p, i) {
      var node = p.a
        ? '<a data-qc="' + p.a + '">' + E(p.t) + '</a>'
        : '<span>' + E(p.t) + '</span>';
      return (i ? '<i>/</i>' : '') + node;
    }).join('') + '</div>';
  }

  /* 数据来源标注（接口自动同步，不做成按钮） */
  /* ==================== 环节处理台 ==================== */
  /* 处理台 = 原「三张主表」的质控清单，但入口只从漏斗/待办进来，
     顶部必须交代「本环节在整条链路中的作用」与「上游带进来的筛选」。 */
  function stageTabs(cur) {
    var s = D.enrollStats(), a = D.archiveStats(), g = D.groupStats();
    var cnt = { enroll: s.total, archive: a.total, group: g.total };
    return '<div class="pg-tabs">' + STAGE_LIST.map(function (k) {
      return '<button class="pg-tab' + (cur === k ? ' on' : '') + '" data-qc="pg:stage:' + k + '">' +
        STAGE_CN[k] + '<span class="n">' + cnt[k] + '</span></button>';
    }).join('') + '</div>';
  }

  function carryBar(kind) {
    var c = ST.carry;
    if (!c || c.kind !== kind) return '';
    return '<div class="pg-carry">' +
      '<span>▸ 从「' + E(c.from) + '」带进来的筛选：' + E(c.label) + '</span>' +
      '<span style="margin-left:auto"><button class="qc-link" data-qc="pg:carry:clear">清除该筛选</button></span>' +
      '</div>';
  }

  function roleBar(kind, upstreamNote) {
    var f = D.flowStats();
    var stuck = f.break[kind];
    var stepNo = kind === 'enroll' ? '1' : kind === 'archive' ? '2' : '3';
    return '<div class="pg-role">' +
      '<b>环节 ' + stepNo + ' / 4 · ' + STAGE_CN[kind] + '：</b>' + E(STAGE_TASK[kind]) + '。' +
      '<b>上游：</b>' + E(upstreamNote) + '。' +
      '<b>后果：</b>' + (kind === 'enroll' ? '本环节未通过，该患者的建档结论按规则不采信，分组不推进'
        : kind === 'archive' ? '本环节未通过（低质量），分组规则读取的字段不可信，成员归属需重算'
          : '本环节未通过（高风险），该组全部成员的干预策略暂停执行') + '。' +
      '<div class="ln">当前有 <b style="color:#b45309">' + stuck + '</b> 名患者卡在本环节；' +
      '处理完一条可点「看链路」确认这名患者能否进入下一环节。</div>' +
      '</div>';
  }

  /* ---------- 环节 1：纳管 ---------- */
  function filteredEnrolls() {
    var f = ST.filter.enroll, kw = f.kw.toLowerCase();
    return D.enrolls().filter(function (e) {
      var p = D.patientOf(e.patientId) || {};
      if (f.state && e.state !== f.state) return false;
      if (f.basis && e.basis !== f.basis) return false;
      if (f.check) {
        var _t = D.checkTimeliness(e), _b = D.checkBasis(e);
        if (f.check === '依据不合规' && _b.ok) return false;
        if (f.check === '时限超时' && _t.ok) return false;
        if (f.check === '全部通过' && !(_b.ok && _t.ok)) return false;
      }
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
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:lateexport">导出超时清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:enroll:export">导出报表</button>' +
      '</div><div class="pg-hint">判定口径：家族史须 ≥2 名一级亲属确诊；确诊后 ' + D.TIMELINESS_HOURS + ' 小时内完成纳管</div></div>';

    var fields = [
      { key: 'state', label: '质控状态', inner: sel('pgf-e-state', optAll(D.ENROLL_ST), ST.filter.enroll.state) },
      { key: 'basis', label: '纳管依据', inner: sel('pgf-e-basis', optAll(D.BASIS), ST.filter.enroll.basis) },
      { key: 'check', label: '校验结论', inner: '<select id="pgf-e-check">' + ['', '依据不合规', '时限超时', '全部通过'].map(function (v) { return '<option value="' + E(v) + '"' + (ST.filter.enroll.check === v ? ' selected' : '') + '>' + (v || '全部') + '</option>'; }).join('') + '</select>' },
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
            h: '<button class="qc-link" data-qc="pg:chain:' + e.patientId + '">看链路</button>' +
              '<button class="qc-link" data-qc="pg:detail:enroll:' + e.id + '">质控</button>' +
              '<button class="qc-link" data-qc="pg:rect:' + e.id + '">标记整改</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 1 纳管' }]) +
      stageTabs('enroll') +
      roleBar('enroll', '无（纳管是链条起点，来源为筛查/门诊系统推送）') +
      carryBar('enroll') +
      kpi + srcBar('enroll') + bar + filterBar(fields, 'enroll') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的纳管记录' }) +
        U.pager(list.length, sl.page, PER, 'pge'), '', '', true) +
      U.note('本环节质控对象是「纳管行为是否合规、是否及时」，不替代临床诊断。' +
        '问题项由「依据合规 + 时限及时」两类规则实时计算；任一严重缺陷即应标记需整改，' +
        '该患者的建档与分组在纳管通过前不推进。') +
      '</div>';
  }

  /* ---------- 环节 2：建档 ---------- */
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
            h: '<button class="qc-link" data-qc="pg:chain:' + a.patientId + '">看链路</button>' +
              '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">质控</button>' +
              '<button class="qc-link" data-qc="pg:low:' + a.id + '">标记低质量</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 2 建档' }]) +
      stageTabs('archive') +
      roleBar('archive', '纳管已通过的患者才应出现健康档案；纳管未通过的档案，本环节结论暂缓采信') +
      carryBar('archive') +
      kpi + srcBar('archive') + bar + filterBar(fields, 'archive') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的档案' }) +
        U.pager(list.length, sl.page, PER, 'pga'), '', '', true) +
      U.note('档案为标准健康数据 JSON（basic / tumor / treatment / followup / contact 五段）。' +
        '「结构完整性」按 11 个标准字段加权评分（必填权重 2、选填 1）；「关键字段准确性」把档案值与患者主数据逐项比对，不一致即记数据漂移。' +
        '低质量档案在链条上等同断点：分组规则读取的字段不可信，需重算成员归属。') +
      '</div>';
  }

  /* ---------- 环节 3：分组 ---------- */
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
            h: '<button class="qc-link" data-qc="pg:detail:group:' + g.id + '">质控</button>' +
              '<button class="qc-link" data-qc="pg:high:' + g.id + '">标记高风险</button>', raw: true
          }
        ]
      };
    });

    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 3 分组' }]) +
      stageTabs('group') +
      roleBar('group', '纳管与档案均已通过的患者，才应稳定落在某个分组内；上游未闭环时本环节成员归属需重算') +
      carryBar('group') +
      kpi + srcBar('group') + bar + filterBar(fields, 'group') +
      U.card('', U.table(headers, rows, { compact: true, fit: true, empty: '没有符合条件的分组' }) +
        U.pager(list.length, sl.page, PER, 'pgg'), '', '', true) +
      U.note('分组条件是结构化规则（字段 / 运算符 / 阈值，AND·OR 组合），成员归属由规则反算，不靠人工维护名单：' +
        '在组却不满足条件 → 误纳入；满足条件却不在组 → 漏纳入；同一患者落在互斥分组 → 分组矛盾。' +
        '分组通过后仍需挂随访计划与干预策略，闭环才算走到干预环节。') +
      '</div>';
  }

  function getPath(o, p) {
    var a = String(p).split('.'), c = o, i;
    for (i = 0; i < a.length; i++) { if (c == null) return undefined; c = c[a[i]]; }
    return c;
  }

  /* ==================== 患者链路详情 ==================== */
  /* 这个页面回答唯一一个问题：这名患者卡在哪，下一步该做什么。
     四个环节一格一格排开，每格给出「对象ID / 状态 / 卡点原因 / 可执行动作」。 */
  function stepClass(n, key) {
    if (n.stage === key) return n.state === '需整改' || n.state === '低质量' || n.state === '高风险' ? 'block' : 'now';
    var order = { '纳管': 0, '建档': 1, '分组': 2, '干预': 3, '完成': 4 };
    return (order[key] == null ? 9 : order[key]) < (order[n.stage] || 0) ? 'done' : 'dim';
  }

  function chainSteps(c) {
    var e = c.enroll, a = c.archive, gs = c.groups || [], n = c.node;
    var g = gs[0] || null;
    var steps = [];

    /* 1 纳管 */
    steps.push({
      key: '纳管', cls: stepClass(n, '纳管'),
      head: '纳管',
      id: e ? e.id : '—',
      v: e ? e.basis + ' · ' + e.state : '未纳入高危人群',
      x: e ? ('确诊 ' + e.diagDate + ' → 纳管 ' + e.enrollAt) : '无纳管记录',
      act: e ? '<button class="qc-link" data-qc="pg:detail:enroll:' + e.id + '">质控</button>'
        : '<button class="qc-link" data-qc="pg:stage:enroll">去纳管台看看</button>'
    });

    /* 2 建档 */
    steps.push({
      key: '建档', cls: stepClass(n, '建档'),
      head: '建档',
      id: a ? a.id : '—',
      v: a ? ('完整性 ' + (a.completeness || 0) + ' 分 · ' + a.state) : '未建档',
      x: a ? ('最后更新 ' + a.updatedAt) : '上游纳管通过后应自动带出档案',
      act: a ? '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">质控</button>'
        : '<button class="qc-link" data-qc="pg:stage:archive">去建档台看看</button>'
    });

    /* 3 分组 */
    steps.push({
      key: '分组', cls: stepClass(n, '分组'),
      head: '分组',
      id: gs.length ? gs.map(function (x) { return x.id; }).join(' / ') : '—',
      v: gs.length ? gs.map(function (x) { return x.name + '（' + x.state + '）'; }).join('；') : '未进入任何分组',
      x: gs.length > 1 ? '同时属于 ' + gs.length + ' 个分组，需确认唯一归属' : (gs.length ? '分组条件：' + condText(gs[0].condition) : '纳管与建档通过后应由分组引擎纳入'),
      act: gs.map(function (x) {
        return '<button class="qc-link" data-qc="pg:detail:group:' + x.id + '">' + x.id + '</button>';
      }).join(' ')
    });

    /* 4 干预 */
    var gap = gs.filter(function (x) { return !x.followupPlanId || !x.strategy; });
    var ready = gs.length && !gap.length && gs.every(function (x) { return x.state === '已通过'; });
    steps.push({
      key: '干预', cls: ready ? 'done' : (gs.length ? 'now' : 'dim'),
      head: '干预',
      id: gs.length ? (gs[0].followupPlanId || '未挂随访计划') : '—',
      v: ready ? '干预已落地' : (gs.length ? (gs.every(function (x) { return x.state === '已通过'; }) ? '干预要素未齐备' : '分组未通过，干预暂不可执行') : '尚不具备干预条件'),
      x: gs.length
        ? ('随访计划 ' + (gs[0].followupPlanId || '未挂') + ' · 策略 ' + (gs[0].strategy ? '已填' : '未填'))
        : '需先完成纳管、建档与分组',
      act: gs.length ? '<button class="qc-link" data-qc="pg:detail:group:' + gs[0].id + '">看策略</button>' : ''
    });

    return steps;
  }

  function renderPatientChain(pid) {
    var c = D.chainOf(pid);
    if (!c.patient) {
      return '<div class="pg-page">' + head('') +
        crumb([{ t: '质控工作台', a: 'pg:home' }]) +
        U.note('患者ID「' + E(pid) + '」在主数据中不存在，无法展示链路。请核对患者ID 或先同步患者主数据。', true) + '</div>';
    }
    var p = c.patient, n = c.node;
    var steps = chainSteps(c);
    var blockers = D.pendingList().filter(function (o) { return o.patientId === pid; });

    var stepHtml = steps.map(function (s) {
      return '<div class="pg-step ' + s.cls + '">' +
        '<div class="h"><span class="d">' + (s.cls === 'done' ? '✓' : (steps.indexOf(s) + 1)) + '</span>' + E(s.head) + '</div>' +
        '<div class="v id">' + E(s.id) + '</div>' +
        '<div class="v" style="font-weight:500;font-size:12px;margin-top:4px">' + E(s.v) + '</div>' +
        '<div class="x">' + E(s.x) + '</div>' +
        '<div class="a">' + (s.act || '') + '</div>' +
        '</div>';
    }).join('');

    var todoRows = blockers.map(function (o, i) {
      return [{ h: String(i + 1) }, { h: priBadge(o.priority), raw: true }, { h: E(o.stage) },
      { h: E(o.title) }, { h: E(o.impact) },
      {
        h: '<button class="qc-link" data-qc="pg:detail:' + o.target.kind + ':' + o.target.id + '">去处理</button>', raw: true
      }];
    });

    return '<div class="pg-page">' + head('') +
      crumb([
        { t: '质控工作台', a: 'pg:home' },
        { t: '患者链路' }
      ]) +
      U.kpis([
        { l: '患者', v: p.name + ' / ' + p.id, m: p.sex + ' · ' + p.age + ' 岁' },
        { l: '肿瘤 / 分期', v: (p.tumor || '—') + ' / ' + (p.stage || '—'), m: '风险 ' + (p.risk || '—') },
        { l: '链条卡点', v: n.stage === '完成' ? '已闭环' : n.stage, m: n.state, tone: n.done ? 'up' : (n.stage === '纳管' ? 'bad' : 'warn') },
        { l: '待办事项', v: blockers.length, m: '项', tone: blockers.length ? 'warn' : 'up' }
      ], 4) +
      (n.done ? '<div class="pg-ok">✓ 该患者四环节（纳管 → 建档 → 分组 → 干预）均已通过，干预已可执行。</div>'
        : '<div class="pg-warn">▸ 当前卡在 <b>' + E(n.stage) + '</b>：' + E(n.hint) + '。处理完这一步后下游才会推进。</div>') +
      '<div class="pg-chain">' + stepHtml + '</div>' +
      (blockers.length
        ? U.card('该患者的待办事项（' + blockers.length + '）',
          U.table(['#', '优先级', '环节', '事项', '影响'], todoRows, { compact: true }))
        : '') +
      U.card('患者主数据',
        U.kv([
          ['患者ID', p.id], ['姓名', p.name], ['性别', p.sex], ['年龄', p.age + ' 岁'],
          ['肿瘤类型', p.tumor], ['临床分期', p.stage], ['TNM', p.tnm], ['风险分级', p.risk],
          ['确诊日期', p.diagDate], ['来源系统', p.source]
        ], 3)) +
      U.note('链路规则（本模块约定）：纳管未通过 → 建档结论不采信；档案低质量 → 分组字段不可信、成员归属需重算；' +
        '分组高风险 → 该组干预暂停。因此下游处理前应先把上游断点补上，避免在错误数据上做质控结论。') +
      '</div>';
  }



  /* ==================== 记录详情 ==================== */
  /* 单条记录的质控详情：顶部固定交代「这是谁、在链条哪一环」，避免从清单点进来后失去上下文。 */
  function recordBar(kind, id) {
    var stageCn = STAGE_CN[kind] || '';
    var rec = kind === 'enroll' ? D.findEnroll(id) : kind === 'archive' ? D.findArchive(id) : D.findGroup(id);
    var pid = kind === 'group' ? '' : (rec && rec.patientId ? rec.patientId : '');
    return '<div class="pg-bar"><div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:' + kind + '">← 返回' + E(stageCn) + '处理台</button>' +
      (pid ? '<button class="btn btn-outline btn-sm" data-qc="pg:chain:' + pid + '">查看该患者全链路</button>' : '') +
      '</div><div class="pg-hint">链条位置：' + E(stageCn) + '环节 · 修改结论会同步影响下游环节的采信状态</div></div>';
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

  /* 上游结论卡：下游在不可信数据上做结论是本模块最需要防止的错误 */
  function upstreamCard(pid, kind) {
    var es = D.enrollsOf(pid), a = D.archiveOf(pid), rows = [];
    rows.push([{ h: '纳管' },
    { h: es.length ? '<b>' + E(es[0].id) + '</b> ' + stBadge(es[0].state, 'enroll') : '<span style="color:#94a3b8">未纳管</span>', raw: true },
    {
      h: es.length ? (es[0].state === '已通过' ? '<span style="color:#2e7d32">已闭环，本环节结论可采信</span>'
        : '<span style="color:#b45309">未闭环（' + E(es[0].state) + '），本环节结论暂缓采信</span>') : '<span style="color:#b91c1c">缺上游依据</span>', raw: true
    },
    { h: es.length ? '<button class="qc-link" data-qc="pg:detail:enroll:' + es[0].id + '">查看</button>' : '', raw: true }]);
    if (kind !== 'archive') {
      rows.push([{ h: '建档' },
      { h: a ? '<b>' + E(a.id) + '</b> ' + stBadge(a.state, 'archive') : '<span style="color:#94a3b8">未建档</span>', raw: true },
      {
        h: a ? (a.state === '已通过' ? '<span style="color:#2e7d32">已闭环，分组字段可信</span>'
          : '<span style="color:#b45309">档案' + E(a.state) + '，分组字段不可信</span>') : '<span style="color:#b45309">缺档案，分组规则无依据</span>', raw: true
      },
      { h: a ? '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">查看</button>' : '', raw: true }]);
    }
    return U.card('上游环节结论（决定本环节能否下结论）',
      U.table(['环节', '记录', '对本环节的影响', '操作'], rows, { compact: true }));
  }

  function renderEnrollDetail(e) {
    var t = D.checkTimeliness(e), b = D.checkBasis(e);
    var relRows = (e.relatives || []).map(function (r, i) {
      return [{ h: String(i + 1) }, { h: E(r.relation) }, { h: E(r.tumor) }, { h: r.confirmed ? '<span class="badge badge-success">已确诊</span>' : '<span class="badge badge-danger">未确诊/待补</span>', raw: true }];
    });
    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 1 纳管', a: 'pg:stage:enroll' }, { t: e.id }]) +
      recordBar('enroll', e.id) +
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
      upstreamCard(e.patientId, 'enroll') +
      opinionCard('enroll', e.id) +
      logCard(e.logs) +
      '</div>';
  }

  function renderArchiveDetail(a) {
    var r = D.checkArchive(a), p = D.patientOf(a.patientId) || {};
    var schemaRows = D.ARCHIVE_SCHEMA.map(function (f, i) {
      var v = getPath(a.data, f.path);
      var empty = (v === undefined || v === null || String(v).trim() === '');
      return [{ h: String(i + 1) },
      { h: E(f.label) + '<div style="font-size:12px;color:#94a3b8">' + E(f.path) + '</div>', raw: true },
      { h: f.required ? '<span class="badge badge-danger">必填</span>' : '<span class="badge badge-neutral">选填</span>', raw: true },
      { h: empty ? '<span class="badge badge-danger">缺失</span>' : E(v), raw: !empty },
      { h: empty ? '<span style="color:#b91c1c">需补充</span>' : '<span style="color:#2e7d32">已具备</span>', raw: true }];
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
        return [{ h: String(i + 1) }, { h: E(x[0]) }, { h: E(x[1]) }, { h: E(x[2]) },
        { h: x[3] ? '<span class="badge badge-success">一致</span>' : '<span class="badge badge-danger">漂移</span>', raw: true }];
      });
    }

    var stale = r.days != null && r.days > D.ARCHIVE_STALE_DAYS;
    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 2 建档', a: 'pg:stage:archive' }, { t: a.id }]) +
      recordBar('archive', a.id) +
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
      upstreamCard(a.patientId, 'archive') +
      opinionCard('archive', a.id) +
      logCard(a.logs) +
      '</div>';
  }

  function renderGroupDetail(g) {
    var a = D.memberAudit(g), f = D.strategyFit(g), c = D.checkGroup(g);
    var memberRows = (g.members || []).map(function (pid, i) {
      var p = D.patientOf(pid) || {};
      var ok = p.id && D.evalRules(p, g.condition);
      return [{ h: String(i + 1) },
      { h: '<button class="qc-link" data-qc="pg:chain:' + pid + '">' + E(pid) + '</button>', raw: true },
      { h: E(p.name || '—') }, { h: E((p.tumor || '—') + ' / ' + (p.stage || '—')) }, { h: E(p.risk || '—') },
      { h: ok ? '<span class="badge badge-success">满足条件</span>' : '<span class="badge badge-danger">误纳入</span>', raw: true }];
    });
    var missRows = (a.missing || []).slice(0, 30).map(function (pid, i) {
      var p = D.patientOf(pid) || {};
      return [{ h: String(i + 1) },
      { h: '<button class="qc-link" data-qc="pg:chain:' + pid + '">' + E(pid) + '</button>', raw: true },
      { h: E(p.name || '—') }, { h: E((p.tumor || '—') + ' / ' + (p.stage || '—')) }, { h: E(p.risk || '—') }];
    });
    var ruleRows = ((g.condition && g.condition.rules) || []).map(function (r, i) {
      return [{ h: String(i + 1) }, { h: E(D.FIELD_CN[r.field] || r.field) }, { h: E(r.op) }, { h: E(Array.isArray(r.value) ? r.value.join(' / ') : r.value) }];
    });

    return '<div class="pg-page">' + head('') +
      crumb([{ t: '质控工作台', a: 'pg:home' }, { t: '环节 3 分组', a: 'pg:stage:group' }, { t: g.id }]) +
      recordBar('group', g.id) +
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

  /* ==================== 分发 ==================== */
  function renderPageId(id) {
    if (id === HOME) return renderHome();
    if (id.indexOf(STAGE) === 0) {
      var k = id.slice(STAGE.length);
      if (k === 'enroll') return renderEnroll();
      if (k === 'archive') return renderArchive();
      if (k === 'group') return renderGroup();
      return U.head('未知环节', k, '', false);
    }
    if (id.indexOf(CASE) !== 0) return '';
    var rest = id.slice(CASE.length), i = rest.indexOf('|');
    var kind = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
    if (kind === 'patient') {
      ST.chain.pid = rid;
      return renderPatientChain(rid);
    }
    if (kind === 'enroll') {
      var e = D.findEnroll(rid);
      return e ? renderEnrollDetail(e) : U.head('纳管记录不存在', '纳管ID：' + rid, '', false) +
        '<div class="pg-page">' + U.note('该纳管记录已被删除或ID有误。', true) +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:enroll">← 返回纳管处理台</button></div>';
    }
    if (kind === 'archive') {
      var a = D.findArchive(rid);
      return a ? renderArchiveDetail(a) : U.head('档案不存在', '档案ID：' + rid, '', false) +
        '<div class="pg-page">' + U.note('该档案已被删除或ID有误。', true) +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:archive">← 返回建档处理台</button></div>';
    }
    if (kind === 'group') {
      var g = D.findGroup(rid);
      return g ? renderGroupDetail(g) : U.head('分组不存在', '分组ID：' + rid, '', false) +
        '<div class="pg-page">' + U.note('该分组已被删除或ID有误。', true) +
        '<button class="btn btn-ghost btn-sm" data-qc="pg:stage:group">← 返回分组处理台</button></div>';
    }
    return U.head('未知详情页', id, '', false);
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
      '</div>' +
      '<div class="pg-warn">标记后该患者链条卡点在「纳管」，建档与分组不再推进，直到重新质控通过。</div>' +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:rect:do:' + e.id + '">确认标记</button>');
  }

  function lowModal(a) {
    var r = D.checkArchive(a);
    modal('标记低质量档案 · ' + a.id,
      '<div class="pg-warn">完整性 ' + r.score + ' 分，缺失 ' + r.missing.length + ' 项，漂移 ' + r.drift + ' 项。' +
      '标记后系统将通知科室限期改进；该患者的链条卡点转移到「建档」，分组字段不可信需重算成员归属。</div>' +
      '<div class="pg-form">' +
      formRow('问题说明', '<textarea id="pgf-lq-reason">' + E((a.issues || []).filter(function (x) { return x.level === '严重'; }).map(function (x) { return x.reason; }).join('；') || '存在严重缺失或数据错误') + '</textarea>') +
      formRow('通知科室', sel('pgf-lq-dept', D.DEPTS, a.notifyDept || D.DEPTS[0])) +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:low:do:' + a.id + '">确认标记并通知</button>');
  }

  function highModal(g) {
    var a = D.memberAudit(g);
    modal('标记高风险分组 · ' + g.name,
      '<div class="pg-warn">成员准确率 ' + a.accuracy + '%，误纳入 ' + a.wrong.length + ' 人。' +
      '标记后触发紧急审查，该组 ' + a.members + ' 名成员的干预策略暂停执行。</div>' +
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
    var effect = kind === 'enroll' ? '结论=通过 → 该患者进入建档环节；需整改 → 链条卡在本环节'
      : kind === 'archive' ? '结论=通过 → 该患者进入分组环节；需整改 → 分组字段仍不可信'
        : '结论=通过 → 该组成员可生成干预任务；需调整 → 干预暂停';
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
      '</div>' +
      '<div class="pg-hint" style="margin:4px 0 0">结论对链路的影响：' + E(effect) + '</div>' +
      '</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button><button class="btn btn-primary btn-sm" data-qc="pg:op:do:' + kind + ':' + id + '">提交</button>');
  }

  function staleModal() {
    var list = D.staleArchiveList();
    var rows = list.map(function (a, i) {
      var p = D.patientOf(a.patientId) || {};
      var d = D.dayDiff(a.updatedAt, D.today());
      return [{ h: E(String(i + 1)) }, { h: E(a.id) }, { h: E(a.patientId) }, { h: E(p.name || '—') },
      { h: E(a.updatedAt) }, { h: String(d), cls: 'danger' }, { h: String(d - D.ARCHIVE_STALE_DAYS), cls: 'danger' },
      { h: E(a.state) },
      {
        h: '<button class="qc-link" data-qc="pg:detail:archive:' + a.id + '">质控</button>' +
          (a.patientId ? '<button class="qc-link" data-qc="pg:chain:' + a.patientId + '">看链路</button>' : ''), raw: true
      }];
    });
    modal('档案更新滞后预警（' + list.length + ' 份）',
      (list.length
        ? '<div class="pg-warn">以下档案超过 ' + D.ARCHIVE_STALE_DAYS + ' 天未更新，需补充最近一次随访、治疗与复查信息。' +
          '档案滞后不阻断分组，但会进入待办队列提醒补录。</div>' +
        U.table(['#', '档案ID', '患者ID', '患者', '最后更新', '#距今天数', '#超期天数', '状态', '操作'], rows, { fit: true })
        : '<div class="pg-ok">✓ 当前无更新滞后档案。</div>'),
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
  }

  function conflictModal() {
    var list = D.groupConflicts();
    var rows = list.map(function (x, i) {
      var p = D.patientOf(x.patientId) || {};
      return [{ h: E(String(i + 1)) },
      { h: '<span class="badge badge-' + (x.type === '分组矛盾' ? 'danger' : 'caution') + '">' + E(x.type) + '</span>', raw: true },
      { h: E(x.patientId) }, { h: E(p.name || '—') },
      { h: E(x.a.name) }, { h: E(x.b.name) }, { h: E(x.reason) },
      {
        h: '<button class="qc-link" data-qc="pg:detail:group:' + x.a.id + '">' + E(x.a.id) + '</button>' +
          '<button class="qc-link" data-qc="pg:chain:' + x.patientId + '">看链路</button>', raw: true
      }];
    });
    modal('分组冲突预警清单（' + list.length + ' 人次）',
      (list.length
        ? '<div class="pg-warn">同一患者落在互斥分组（高危 ⇄ 常规）判「分组矛盾」；落在两个同类分组判「重复纳组」。' +
        '冲突患者在链条上卡在「分组」环节，干预不执行，需先确定唯一归属。</div>' +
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
      '<div class="pg-hint" style="margin-top:8px">结果已写回记录，环节处理台与待办队列已按新结论重算。</div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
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
    if (a.indexOf('pg:') !== 0 && !/^(pge|pga|pgg|pgt):page:/.test(a)) return;
    ev.preventDefault();

    var arg = function (pre) { return a.indexOf(pre) === 0 ? a.slice(pre.length) : null; };
    var has = function (pre) { return a.indexOf(pre) === 0; };
    function goHome() {
      ST.view = 'home'; ST.detail = { kind: '', id: '' };
      try { history.replaceState(null, '', '#' + HOME); } catch (e) {}
      refresh();
    }

    /* ---- 导航：工作台 / 环节 / 患者链路 ---- */
    if (a === 'pg:home') { goHome(); return; }

    /* 兼容入口：pg:back 等价于返回到当前记录所属环节（PGQ.back / 外部调用） */
    if (a === 'pg:back') {
      if (ST.view === 'record' && ST.detail.kind) { ST.view = 'stage'; ST.stage = ST.detail.kind; ST.detail = { kind: '', id: '' }; refresh(); return; }
      if (ST.view === 'chain') { goHome(); return; }
      goHome(); return;
    }

    if (has('pg:stage:')) {
      var sk = arg('pg:stage:');
      /* 从记录详情返回时把「刚处理的那条」的定位条件带回处理台，避免重新翻页找 */
      if (ST.view === 'record' && ST.detail.kind === sk && ST.detail.id) {
        var keepId = ST.detail.id;
        if (sk === 'enroll') { ST.filter.enroll = { state: '', basis: '', check: '', kw: keepId }; }
        if (sk === 'archive') { ST.filter.archive = { state: '', code: '', kw: keepId }; }
        if (sk === 'group') { ST.filter.group = { kind: '', state: '', kw: keepId }; }
        ST.carry = { kind: sk, from: '刚处理的记录', label: '关键词 = ' + keepId };
      }
      ST.view = 'stage'; ST.stage = sk; ST.detail = { kind: '', id: '' };
      try { history.replaceState(null, '', '#' + STAGE + sk); } catch (e) {}
      refresh(); return;
    }

    if (has('pg:chain:')) {
      var pid = arg('pg:chain:');
      ST.view = 'chain'; ST.chain = { pid: pid, from: ST.view };
      ST.detail = { kind: '', id: '' };
      try { history.replaceState(null, '', '#' + CASE + 'patient|' + pid); } catch (e) {}
      refresh(); return;
    }

    if (has('pg:todo:pri:')) {
      ST.filter.todo.priority = arg('pg:todo:pri:'); ST.page.todo = 1; refresh(); return;
    }
    if (has('pg:todo:stage:')) {
      ST.filter.todo.stage = arg('pg:todo:stage:'); ST.page.todo = 1; refresh(); return;
    }
    if (has('pg:todo:filter:')) {
      var w = arg('pg:todo:filter:');
      if (w === 'blocker') ST.filter.todo.priority = 'blocker';
      else if (w === 'intervene') ST.filter.todo.stage = '干预';
      ST.page.todo = 1; refresh(); return;
    }
    if (a === 'pg:carry:clear') {
      var ck = ST.carry && ST.carry.kind;
      if (ck === 'enroll') ST.filter.enroll = { state: '', basis: '', check: '', kw: '' };
      if (ck === 'archive') ST.filter.archive = { state: '', code: '', kw: '' };
      if (ck === 'group') ST.filter.group = { kind: '', state: '', kw: '' };
      ST.carry = null; refresh(); return;
    }

    if (a === 'pg:fp') { fpListModal(); return; }
    if (a === 'pg:reset') {
      var doReset = function () {
        D.reset();
        ST.page = { enroll: 1, archive: 1, group: 1, todo: 1 };
        ST.filter = {
          enroll: { state: '', basis: '', check: '', kw: '' },
          archive: { state: '', code: '', kw: '' },
          group: { kind: '', state: '', kw: '' },
          todo: { stage: '', priority: '', scope: '' }
        };
        ST.carry = null; ST.detail = { kind: '', id: '' };
        ST.view = 'home';
        refresh(); U.toast('演示数据已重置');
      };
      if (typeof window.showConfirm === 'function') {
        window.showConfirm('重置演示数据',
          '将清空本模块的纳管 / 档案 / 分组数据并按初始规则重新播种，待办队列与链路状态同步重算。确定继续吗？', doReset);
      } else { doReset(); }
      return;
    }

    /* ---- 筛选与分页 ---- */
    if (has('pg:filter:apply:')) {
      var fk = arg('pg:filter:apply:');
      var got = readFilter(), next = {};
      Object.keys(ST.filter[fk] || {}).forEach(function (k) { next[k] = got[k] !== undefined ? got[k] : ST.filter[k][k]; });
      Object.keys(got).forEach(function (k) { next[k] = got[k]; });
      ST.filter[fk] = next;
      ST.page[fk] = 1; ST.carry = null;
      refresh(); return;
    }
    if (has('pg:filter:reset:')) {
      var k2 = arg('pg:filter:reset:');
      if (k2 === 'enroll') ST.filter.enroll = { state: '', basis: '', check: '', kw: '' };
      if (k2 === 'archive') ST.filter.archive = { state: '', code: '', kw: '' };
      if (k2 === 'group') ST.filter.group = { kind: '', state: '', kw: '' };
      ST.page[k2] = 1; ST.carry = null;
      refresh(); return;
    }

    var mp = /^(pge|pga|pgg|pgt):page:(\d+)$/.exec(a);
    if (mp) {
      var key = mp[1] === 'pge' ? 'enroll' : mp[1] === 'pga' ? 'archive' : mp[1] === 'pgg' ? 'group' : 'todo';
      ST.page[key] = parseInt(mp[2], 10);
      refresh(); return;
    }

    /* ---- KPI 快捷筛选 ---- */
    if (has('pg:kpi:')) {
      var seg = a.slice(7).split(':'), kk = seg[0], vv = seg[1];
      ST.view = 'stage'; ST.stage = kk;
      if (kk === 'enroll') {
        ST.filter.enroll = { state: '', basis: '', check: '', kw: '' };
        if (vv === 'pass') ST.filter.enroll.state = '已通过';
        if (vv === 'rectify') ST.filter.enroll.state = '需整改';
        if (vv === 'wait') ST.filter.enroll.state = '待质控';
        if (vv === 'late') ST.filter.enroll.check = '时限超时';
      } else if (kk === 'archive') {
        ST.filter.archive = { state: '', code: '', kw: '' };
        if (vv === 'pass') ST.filter.archive.state = '已通过';
        if (vv === 'low') ST.filter.archive.state = '低质量';
        if (vv === 'stale') staleModal();
      } else if (kk === 'group') {
        ST.filter.group = { kind: '', state: '', kw: '' };
        if (vv === 'pass') ST.filter.group.state = '已通过';
        if (vv === 'high') ST.filter.group.state = '高风险';
      }
      ST.page[kk] = 1; ST.carry = null;
      refresh(); return;
    }

    /* ---- 记录详情 ---- */
    if (has('pg:detail:')) {
      var r2 = a.slice(10), i2 = r2.indexOf(':');
      var kind2 = i2 < 0 ? r2 : r2.slice(0, i2), id2 = i2 < 0 ? '' : r2.slice(i2 + 1);
      ST.view = 'record'; ST.detail = { kind: kind2, id: id2 };
      try { history.replaceState(null, '', '#' + CASE + kind2 + '|' + id2); } catch (e) {}
      refresh(); return;
    }

    /* ---- 意见提交 ---- */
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
      U.toast(res.msg + '（待办队列已同步重算）');
      refresh(); return;
    }
    if (has('pg:op:')) {
      var r3 = a.slice(6), j3 = r3.indexOf(':');
      opModal(j3 < 0 ? r3 : r3.slice(0, j3), j3 < 0 ? '' : r3.slice(j3 + 1));
      return;
    }

    /* ---- 纳管环节动作 ---- */
    if (a === 'pg:enroll:load') {
      var rr2 = D.reloadEnrolls('筛查系统');
      U.toast(rr2.added ? '已从筛查系统加载 ' + rr2.added + ' 条新纳管记录（已进入待办队列）' : '没有新的待纳管患者');
      refresh(); return;
    }
    if (a === 'pg:enroll:lateexport') { exportLate(); return; }
    if (a === 'pg:enroll:export') {
      var se = D.exportEnrollReport();
      U.toast('纳管质控结果报表已导出（' + se.total + ' 条，通过率 ' + se.passRate + '%）'); return;
    }
    if (has('pg:rect:do:')) {
      var idr = a.slice(11);
      var mres = D.markRectify(idr, { owner: val('pgf-rc-owner'), due: val('pgf-rc-due'), reason: val('pgf-rc-reason'), actor: '王丽' });
      U.closeModal(); U.toast(mres.msg); refresh(); return;
    }
    if (has('pg:rect:')) { var e2 = D.findEnroll(a.slice(8)); if (e2) rectifyModal(e2); return; }

    /* ---- 建档环节动作 ---- */
    if (a === 'pg:archive:struct') {
      var st1 = D.runArchiveChecks();
      checkResultModal('档案结构完整性校验', { total: st1.total, serious: st1.low, byCode: st1.byCode },
        '<div class="pg-warn">平均完整性 ' + st1.avgScore + ' 分；低于 80 分或必填缺失 ≥2 项判为低质量，共 ' + st1.low + ' 份。' +
        '低质量档案会使对应患者卡在「建档」，分组字段不可信。</div>');
      refresh(); return;
    }
    if (a === 'pg:archive:field') {
      var drift = [], okn = 0;
      D.archives().forEach(function (x) { var r = D.checkArchive(x); if (r.drift) drift.push({ a: x, r: r }); else okn++; });
      modal('关键字段准确性核对（漂移 ' + drift.length + ' 份 / 一致 ' + okn + ' 份）',
        '<div class="' + (drift.length ? 'pg-warn' : 'pg-ok') + '">核对范围：年龄、性别、肿瘤类型、临床分期。与来源系统（患者主数据）不一致即记「数据漂移」。</div>' +
        U.table(['#', '档案ID', '患者ID', '漂移项', '问题项'],
          drift.map(function (x, i) {
            return [{ h: E(String(i + 1)) }, { h: E(x.a.id) }, { h: E(x.a.patientId) }, { h: String(x.r.drift), cls: 'danger' },
            { h: E(x.r.issues.filter(function (y) { return y.code === '数据漂移'; }).map(function (y) { return y.reason; }).join('；')) }];
          }), { fit: true, empty: '所有档案关键字段与来源系统一致' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    if (a === 'pg:archive:stale') { staleModal(); return; }
    if (a === 'pg:archive:export') {
      var sa2 = D.exportArchiveReport();
      U.toast('档案质控汇总表已导出（' + sa2.total + ' 份，平均 ' + sa2.avgScore + ' 分）'); return;
    }
    if (has('pg:low:do:')) {
      var idl = a.slice(10);
      var lres = D.markLowQuality(idl, { dept: val('pgf-lq-dept'), reason: val('pgf-lq-reason'), actor: '王丽' });
      U.closeModal(); U.toast(lres.msg); refresh(); return;
    }
    if (has('pg:low:')) { var a2 = D.findArchive(a.slice(7)); if (a2) lowModal(a2); return; }

    /* ---- 分组环节动作 ---- */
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
        '<div class="pg-warn">误纳入 = 在组但不满足分组条件；漏纳入 = 满足条件但不在组。两类都会导致随访与干预策略错配，并进入待办队列。</div>' +
        U.table(['分组ID', '分组名称', '#成员', '#误纳入', '#漏纳入', '准确率', '误纳入名单', '漏纳入名单（前8）'], rows2, { fit: true, empty: '所有分组成员归属均准确' }),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    if (a === 'pg:group:conflict') { conflictModal(); return; }
    if (a === 'pg:group:export') {
      var sgg = D.exportGroupReport();
      U.toast('分组质控分析报表已导出（' + sgg.total + ' 组，平均准确率 ' + sgg.avgAccuracy + '%）'); return;
    }
    if (has('pg:group:sync:')) {
      var gs2 = D.syncGroupMembers(a.slice(14));
      U.toast(gs2.msg); refresh(); return;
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
    var mine = id === HOME || id.indexOf(STAGE) === 0 || id.indexOf(CASE) === 0;
    if (mine) {
      var box = document.getElementById('pageContainer');
      if (id === HOME) {
        ST.view = 'home'; ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + HOME); } catch (e3) {}
      } else if (id.indexOf(STAGE) === 0) {
        ST.view = 'stage'; ST.stage = id.slice(STAGE.length); ST.detail = { kind: '', id: '' };
        try { history.replaceState(null, '', '#' + id); } catch (e4) {}
      } else if (id.indexOf(CASE) === 0) {
        var rest = id.slice(CASE.length), i = rest.indexOf('|');
        var kd = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
        if (kd === 'patient') { ST.view = 'chain'; ST.chain.pid = rid; }
        else { ST.view = 'record'; ST.detail = { kind: kd, id: rid }; }
        try { history.replaceState(null, '', '#' + id); } catch (e5) {}
      }
      var html = renderPageId(id);
      if (box && html != null) box.innerHTML = html;
      if (window.setActiveMenu) window.setActiveMenu(HOME);
      if (window.updateBreadcrumb) {
        var sub = ST.view === 'stage' ? ('环节 ' + (['enroll', 'archive', 'group'].indexOf(ST.stage) + 1) + ' · ' + STAGE_CN[ST.stage]) :
          ST.view === 'chain' ? '患者链路' :
            ST.view === 'record' ? ('记录质控 · ' + ST.detail.id) : '';
        window.updateBreadcrumb(HOME, sub);
      }
      try { if (window.autoSizeSelects) window.autoSizeSelects(); } catch (e) {}
      try { var mc = document.getElementById('mainContent'); if (mc) mc.scrollTop = 0; } catch (e2) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* hash 直达兜底：支持 #pg-workbench / #pg-stage|enroll / #pg-case|patient|P1001 / #pg-case|enroll|EN2026001 */
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
      if (!h) return;
      if (h === HOME || h.indexOf(STAGE) === 0) { window.renderPage(h); return; }
      if (h.indexOf(CASE) === 0) {
        var rest = h.slice(CASE.length), i = rest.indexOf('|');
        var kd = i < 0 ? rest : rest.slice(0, i), rid = i < 0 ? '' : rest.slice(i + 1);
        if (kd && rid) window.renderPage(h);
      }
    } catch (e) { /* 忽略 */ }
  });

  window.PGQ = {
    state: ST,
    pageIds: [HOME],
    renderPageId: renderPageId,
    FP_MAP: FP_MAP,
    refresh: refresh,
    /* 外部（菜单/其他模块）跳转入口：open(kind, id) 打开记录；openChain(pid) 打开患者链路 */
    open: function (kind, id) {
      ST.view = 'record'; ST.detail = { kind: kind, id: id };
      window.renderPage(CASE + kind + '|' + id);
    },
    openChain: function (pid) {
      ST.view = 'chain'; ST.chain = { pid: pid };
      window.renderPage(CASE + 'patient|' + pid);
    },
    openStage: function (kind) {
      ST.view = 'stage'; ST.stage = kind;
      window.renderPage(STAGE + kind);
    },
    back: function () {
      ST.view = 'home'; ST.detail = { kind: '', id: '' };
      if (window.navigateTo) window.navigateTo(HOME); else refresh();
    }
  };
})();
