/* ============================================================================
 * wv2-model-data.js — 模型智能预警 · 数据层（window.MWD）
 *
 * 对照《模型智能预警最小可用方案设计》v1.1（6 组 29 功能点 → 三层流水线）：
 *   页签① 特征数据   Feature  {id,region,group,window,type,name,value,unit,source,updatedAt}
 *   页签② 模型资产   Model    {id,name,cancer,target,horizon,algo,trainRange,creator,status,createdAt}
 *               Job    {id,modelId,start,end,scale,split,hyper,folds,artifact,auc,acc,sens,status,createdAt}
 *               Report {id,modelId,period,obsTotal,predTotal,mae,sens,spec,acc,pass,advice,reviewer,status,createdAt}
 *   页签③ 预警执行   Snapshot {id,modelId,region,group,window,prob,level,ciLow,ciHigh,triggered,observed,createdAt}
 *               Ticket {id,predId,modelId,level,region,cancer,advice,pushTo,status,feedback,createdAt}
 *
 * 校验 V1~V10（§3）、四台状态机（§4.1）、闭环引擎 G1~G4（§4.2）逐条落地：
 *   G1 runPrediction        仅已上线模型；(region,group) 网格每 type 取最新 window 特征，
 *                           %÷100、/10万与1/10万 min(v/50,1)、其余 min(v/1000,1) 取均值；
 *                           prob=clamp(0.25+0.55×score,0.05,0.95) 保留2位；≥0.70 高危 / ≥0.40 中危；
 *                           triggered=高危；ci=[prob±0.08] 截断[0,1]；observed=prob≥0.55?1:0。
 *   G2 ticketFromSnapshot   触发预警的快照一键预填工单（modelId/level/region/cancer 带出）。
 *   G3 genReport            周期快照汇总（TP/FN/FP/TN→sens/spec/acc/mae）+ 达标判定 + advice 模板。
 *   G4 reviewReport         待审核→已审核（reviewer 必填）。
 *
 * 纯前端原型：localStorage（jx.mw.*.v1），SCHEMA 不符整组重播种（同 tnm-qc-data 模式）；
 * 每个写操作成功后自动追加日志（logs：time/actor/action/detail）。不依赖 qc-ui 与 DOM，
 * node 下 vm 注入 global.window=global + localStorage 桩即可直载测试（同 tnm-qc-data.js）。
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具（自带，不依赖 qc-ui） ==================== */
  function pad(n) { return String(n).padStart(2, '0'); }
  function now() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayCompact() { return today().replace(/-/g, ''); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toStr(v) { return v == null ? '' : String(v); }
  function toNum(v) {
    if (v === '' || v == null || typeof v === 'boolean' || typeof v === 'object') return NaN;
    return Number(v);
  }
  function r2(x) { return Math.round(x * 100) / 100; }
  function r4(x) { return Math.round(x * 10000) / 10000; }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  /* 时间比较 a≥b：可解析为日期则按时间比较，否则按字符串比较（'YYYY-MM-DD HH:mm' 字典序即时间序） */
  function timeGte(a, b) {
    var da = new Date(String(a).replace(/-/g, '/')), db = new Date(String(b).replace(/-/g, '/'));
    if (!isNaN(da.getTime()) && !isNaN(db.getTime())) return da.getTime() >= db.getTime();
    return String(a) >= String(b);
  }
  function findById(list, id) { for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; } return null; }
  /* 有效值：编辑时未提供的字段沿用旧值（有 id 且存在即编辑，§8 约定） */
  function eff(r, old, key) { return r && r[key] !== undefined ? r[key] : (old ? old[key] : undefined); }

  /* ==================== 常量与枚举（§0/§2） ==================== */
  var SCHEMA = 1;
  var ACTOR = '预警模型管理员（演示账号）';
  var K = {
    meta: 'jx.mw.meta.v1', features: 'jx.mw.features.v1', models: 'jx.mw.models.v1',
    jobs: 'jx.mw.jobs.v1', snapshots: 'jx.mw.snapshots.v1', reports: 'jx.mw.reports.v1',
    tickets: 'jx.mw.tickets.v1', logs: 'jx.mw.logs.v1'
  };
  var GROUPS = ['全人群', '男性', '女性', '老年(60+)', '中青年(18-59)'];
  var FTYPES = ['发病率', '死亡率', '筛查率', '随访率', '环境暴露', '生活方式'];
  var CANCERS = ['肺', '乳腺', '结直肠', '胃', '肝', '宫颈'];
  var TARGETS = ['发病风险', '死亡风险', '复发风险'];
  var HORIZONS = ['1年', '3年', '5年'];
  var ALGOS = ['逻辑回归', '随机森林', 'XGBoost', 'Cox比例风险', '深度神经网络'];
  var SPLITS = ['随机划分', '时序划分', '分层抽样'];
  var MODEL_STATES = ['已注册', '已上线', '已停用'];
  var JOB_STATES = ['待训练', '训练中', '已完成', '失败'];
  var LEVELS = ['低危', '中危', '高危'];
  var REP_STATES = ['待审核', '已审核'];
  var WO_STATES = ['待处理', '处理中', '已处理', '已关闭'];
  var REGION_RE = /^\d{6}$/;
  var WIN_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  var RANGE_RE = /^(\d{4})~(\d{4})$/;

  /* ==================== localStorage ==================== */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默降级内存态 */ } }

  /* ==================== 种子：多源特征数据（12 条，§7） ====================
   * 5 区域 × 5 人群 × 6 类型网格；故意混入 2026-09 旧窗口（检验 G1 只取最新窗口：
   * FT-2026-0001 与 2026-10 同格同类被取代、FT-2026-0008 是其格内该类型最新）；
   * 单位覆盖 1/10万、%、μg/m³、人。 */
  function mkFeature(r) {
    return {
      id: r.id, region: r.region, group: r.group, window: r.window, type: r.type,
      name: r.name, value: r.value, unit: r.unit, source: r.source, updatedAt: r.updatedAt
    };
  }
  var seedFeatures = [
    { id: 'FT-2026-0001', region: '360102', group: '全人群', window: '2026-09', type: '发病率', name: '肺癌发病率（上月基线，检验最新窗口）', value: 286.4, unit: '1/10万', source: '肿瘤登记系统', updatedAt: '2026-10-09 10:00' },
    { id: 'FT-2026-0002', region: '360102', group: '全人群', window: '2026-10', type: '发病率', name: '肺癌发病率', value: 312.6, unit: '1/10万', source: '肿瘤登记系统', updatedAt: '2026-11-05 10:00' },
    { id: 'FT-2026-0003', region: '360102', group: '全人群', window: '2026-10', type: '死亡率', name: '肺癌死亡率', value: 128.5, unit: '1/10万', source: '死因监测系统', updatedAt: '2026-11-05 10:05' },
    { id: 'FT-2026-0004', region: '360102', group: '全人群', window: '2026-10', type: '筛查率', name: '低剂量CT筛查率', value: 42.8, unit: '%', source: '慢病管理系统', updatedAt: '2026-11-05 10:10' },
    { id: 'FT-2026-0005', region: '360102', group: '全人群', window: '2026-10', type: '环境暴露', name: 'PM2.5年均浓度', value: 78.3, unit: 'μg/m³', source: '环境监测平台', updatedAt: '2026-11-05 10:15' },
    { id: 'FT-2026-0006', region: '360102', group: '全人群', window: '2026-10', type: '生活方式', name: '现在吸烟率', value: 35.2, unit: '%', source: '行为危险因素监测', updatedAt: '2026-11-05 10:20' },
    { id: 'FT-2026-0007', region: '360104', group: '男性', window: '2026-10', type: '发病率', name: '肺癌发病率（男性）', value: 345.2, unit: '1/10万', source: '肿瘤登记系统', updatedAt: '2026-11-06 09:00' },
    { id: 'FT-2026-0008', region: '360104', group: '男性', window: '2026-09', type: '环境暴露', name: 'PM2.5浓度（2026-09，格内最新）', value: 95.7, unit: 'μg/m³', source: '环境监测平台', updatedAt: '2026-10-09 09:00' },
    { id: 'FT-2026-0009', region: '360111', group: '老年(60+)', window: '2026-10', type: '发病率', name: '肺癌发病率（老年）', value: 486.5, unit: '1/10万', source: '肿瘤登记系统', updatedAt: '2026-11-06 09:30' },
    { id: 'FT-2026-0010', region: '360111', group: '老年(60+)', window: '2026-10', type: '死亡率', name: '肺癌死亡率（老年）', value: 312.8, unit: '1/10万', source: '死因监测系统', updatedAt: '2026-11-06 09:35' },
    { id: 'FT-2026-0011', region: '360121', group: '女性', window: '2026-10', type: '生活方式', name: '高危生活方式人群规模', value: 320, unit: '人', source: '行为危险因素监测', updatedAt: '2026-11-06 10:00' },
    { id: 'FT-2026-0012', region: '360123', group: '中青年(18-59)', window: '2026-10', type: '随访率', name: '规范随访率', value: 56.4, unit: '%', source: '随访管理系统', updatedAt: '2026-11-07 14:00' }
  ];

  /* ==================== 种子：预警模型（4 个，§7） ==================== */
  function mkModel(r) {
    return {
      id: r.id, name: r.name, cancer: r.cancer, target: r.target, horizon: r.horizon,
      algo: r.algo, trainRange: r.trainRange, creator: r.creator, status: r.status, createdAt: r.createdAt
    };
  }
  var seedModels = [
    { id: 'MD-001', name: '肺癌五年发病风险预警模型', cancer: '肺', target: '发病风险', horizon: '5年', algo: 'XGBoost', trainRange: '2018~2025', creator: '省肿瘤防办·模型工程组', status: '已上线', createdAt: '2026-09-15' },
    { id: 'MD-002', name: '乳腺癌三年复发风险评估模型', cancer: '乳腺', target: '复发风险', horizon: '3年', algo: '逻辑回归', trainRange: '2019~2025', creator: '省肿瘤防办·模型工程组', status: '已注册', createdAt: '2026-10-08' },
    { id: 'MD-003', name: '结直肠癌一年发病风险筛查分流模型', cancer: '结直肠', target: '发病风险', horizon: '1年', algo: '随机森林', trainRange: '2017~2024', creator: '省疾控中心慢病所', status: '已上线', createdAt: '2026-08-20' },
    { id: 'MD-004', name: '胃癌三年死亡风险预测模型', cancer: '胃', target: '死亡风险', horizon: '3年', algo: 'Cox比例风险', trainRange: '2016~2023', creator: '省疾控中心慢病所', status: '已停用', createdAt: '2026-06-30' }
  ];

  /* ==================== 种子：训练任务（4 条，四状态各一，§7） ==================== */
  function mkJob(r) {
    return {
      id: r.id, modelId: r.modelId, start: r.start, end: r.end, scale: r.scale, split: r.split,
      hyper: r.hyper, folds: r.folds, artifact: r.artifact == null ? '' : r.artifact,
      auc: r.auc == null ? null : r.auc, acc: r.acc == null ? null : r.acc, sens: r.sens == null ? null : r.sens,
      status: r.status, createdAt: r.createdAt
    };
  }
  /* §7 内联列表（TR-…-03 标「已完成, auc .72/acc .68/sens .61」）与同句「四状态各一」互相矛盾，二者不可兼得；
     此处按「四状态各一」执行——MD-003 评估不达标（EV-20261101-01）后已启动迭代训练，任务置「训练中」，
     故不携带 V8 指标（训练中任务无登记结果）；MD-001 保留已完成任务（auc .84）作为其已上线的因果记录。 */
  var seedJobs = [
    { id: 'TR-20261104-01', modelId: 'MD-003', start: '2026-11-04 09:00', end: '2026-11-14 18:00', scale: 9800, split: '时序划分', hyper: '{"n_estimators":600,"max_features":"sqrt","min_samples_leaf":3}', folds: 5, status: '训练中', createdAt: '2026-11-03' },
    { id: 'TR-20260916-01', modelId: 'MD-001', start: '2026-09-16 09:30', end: '2026-09-18 17:20', scale: 12000, split: '随机划分', hyper: '{"max_depth":6,"eta":0.05,"subsample":0.8,"eval_metric":"auc"}', folds: 5, artifact: '/models/md001_v3_xgb.pkl', auc: 0.84, acc: 0.81, sens: 0.79, status: '已完成', createdAt: '2026-09-15' },
    { id: 'TR-20260922-01', modelId: 'MD-001', start: '2026-09-22 10:00', end: '2026-09-23 08:40', scale: 11500, split: '时序划分', hyper: '{"max_depth":8,"eta":0.1,"subsample":0.9}', folds: 5, status: '失败', createdAt: '2026-09-21' },
    { id: 'TR-20261009-01', modelId: 'MD-002', start: '2026-10-09 10:00', end: '2026-10-12 18:00', scale: 8600, split: '分层抽样', hyper: '{"penalty":"l2","C":1.0,"solver":"lbfgs"}', folds: 10, status: '待训练', createdAt: '2026-10-08' }
  ];

  /* ==================== 种子：预测快照（10 条，window 全部 2026-10，§7） ====================
   * MD-001×6：prob .82/.72/.78/.31/.74/.22 → triggered 1,1,1,0,1,0；observed 1,1,1,0,0,0
   *   → TP3 FN0 FP1 TN2：sens=1.0、acc=5/6≈0.8333 → 报告达标（正例）
   * MD-003×4：prob .81/.66/.45/.29 → triggered 1,0,0,0；observed 0,1,0,1
   *   → TP0 FN2 FP1 TN1：sens=0、acc=1/4=0.25 → 报告不达标（反例）
   *   （注：§7 摘要「acc=.5」与 §4.2 公式 acc=(TP+TN)/n=0.25 不一致，实现以 §4.2 公式为准，
   *     两口径下 pass 判定均为「不达标」，不影响结论。）
   * MD-002 无快照（演示 genReport 报错口径）。 */
  function mkSnapshot(r) {
    return {
      id: r.id, modelId: r.modelId, region: r.region, group: r.group, window: r.window,
      prob: r.prob, level: r.level, ciLow: r.ciLow, ciHigh: r.ciHigh,
      triggered: !!r.triggered, observed: r.observed, createdAt: r.createdAt
    };
  }
  var seedSnapshots = [
    { id: 'PR-20261024-01', modelId: 'MD-001', region: '360102', group: '全人群', window: '2026-10', prob: 0.82, level: '高危', ciLow: 0.74, ciHigh: 0.90, triggered: true, observed: 1, createdAt: '2026-10-24 09:30' },
    { id: 'PR-20261024-02', modelId: 'MD-001', region: '360111', group: '老年(60+)', window: '2026-10', prob: 0.72, level: '高危', ciLow: 0.64, ciHigh: 0.80, triggered: true, observed: 1, createdAt: '2026-10-24 09:31' },
    { id: 'PR-20261025-01', modelId: 'MD-001', region: '360104', group: '男性', window: '2026-10', prob: 0.78, level: '高危', ciLow: 0.70, ciHigh: 0.86, triggered: true, observed: 1, createdAt: '2026-10-25 10:02' },
    { id: 'PR-20261026-01', modelId: 'MD-001', region: '360121', group: '女性', window: '2026-10', prob: 0.31, level: '低危', ciLow: 0.23, ciHigh: 0.39, triggered: false, observed: 0, createdAt: '2026-10-26 10:15' },
    { id: 'PR-20261027-01', modelId: 'MD-001', region: '360123', group: '中青年(18-59)', window: '2026-10', prob: 0.74, level: '高危', ciLow: 0.66, ciHigh: 0.82, triggered: true, observed: 0, createdAt: '2026-10-27 11:00' },
    { id: 'PR-20261028-01', modelId: 'MD-001', region: '360102', group: '女性', window: '2026-10', prob: 0.22, level: '低危', ciLow: 0.14, ciHigh: 0.30, triggered: false, observed: 0, createdAt: '2026-10-28 09:40' },
    { id: 'PR-20261029-01', modelId: 'MD-003', region: '360102', group: '全人群', window: '2026-10', prob: 0.81, level: '高危', ciLow: 0.73, ciHigh: 0.89, triggered: true, observed: 0, createdAt: '2026-10-29 14:10' },
    { id: 'PR-20261029-02', modelId: 'MD-003', region: '360104', group: '男性', window: '2026-10', prob: 0.66, level: '中危', ciLow: 0.58, ciHigh: 0.74, triggered: false, observed: 1, createdAt: '2026-10-29 14:11' },
    { id: 'PR-20261030-01', modelId: 'MD-003', region: '360121', group: '女性', window: '2026-10', prob: 0.45, level: '中危', ciLow: 0.37, ciHigh: 0.53, triggered: false, observed: 0, createdAt: '2026-10-30 15:00' },
    { id: 'PR-20261030-02', modelId: 'MD-003', region: '360123', group: '中青年(18-59)', window: '2026-10', prob: 0.29, level: '低危', ciLow: 0.21, ciHigh: 0.37, triggered: false, observed: 1, createdAt: '2026-10-30 15:01' }
  ];

  /* ==================== 种子：评估报告（2 份，§7） ==================== */
  function mkReport(r) {
    return {
      id: r.id, modelId: r.modelId, period: r.period, obsTotal: r.obsTotal, predTotal: r.predTotal,
      mae: r.mae, sens: r.sens, spec: r.spec, acc: r.acc, pass: !!r.pass, advice: r.advice,
      reviewer: r.reviewer || '', status: r.status, createdAt: r.createdAt
    };
  }
  var seedReports = [
    { id: 'EV-20261031-01', modelId: 'MD-001', period: '2026-10', obsTotal: 3, predTotal: 4, mae: 0.325, sens: 1, spec: 0.6667, acc: 0.8333, pass: true, advice: '模型在该周期表现稳定，建议维持当前版本并继续周期性复评。', reviewer: '省肿瘤防办·评审组', status: '已审核', createdAt: '2026-10-31 10:05' },
    { id: 'EV-20261101-01', modelId: 'MD-003', period: '2026-10', obsTotal: 2, predTotal: 1, mae: 0.5775, sens: 0, spec: 0.5, acc: 0.25, pass: false, advice: '灵敏度/准确率未达演示阈值，建议扩充阳性样本特征覆盖或调整风险分级阈值后重新训练。', reviewer: '', status: '待审核', createdAt: '2026-11-01 15:30' }
  ];

  /* ==================== 种子：预警工单（4 条，四状态各一，predId 指向已触发快照，§7） ==================== */
  function mkTicket(r) {
    return {
      id: r.id, predId: r.predId, modelId: r.modelId, level: r.level, region: r.region,
      cancer: r.cancer, advice: r.advice, pushTo: r.pushTo, status: r.status,
      feedback: r.feedback || '', createdAt: r.createdAt
    };
  }
  var seedTickets = [
    { id: 'WO-20261024-01', predId: 'PR-20261024-01', modelId: 'MD-001', level: '高危', region: '360102', cancer: '肺', advice: '启动高危人群筛查绿色通道：低剂量CT联合肿瘤标志物检查', pushTo: '东湖区疾控中心慢病科', status: '待处理', createdAt: '2026-10-24' },
    { id: 'WO-20261025-01', predId: 'PR-20261025-01', modelId: 'MD-001', level: '高危', region: '360111', cancer: '肺', advice: '联合社区卫生服务中心开展老年高危人群入户筛查动员', pushTo: '红谷滩区社区卫生服务中心', status: '处理中', createdAt: '2026-10-25' },
    { id: 'WO-20261027-01', predId: 'PR-20261027-01', modelId: 'MD-001', level: '高危', region: '360123', cancer: '肺', advice: '开展职业人群控烟与职业暴露防护专项干预', pushTo: '安义县爱卫办', status: '已处理', feedback: '已组织社区干预 2 场，覆盖 240 人；新增筛查 58 人，检出疑似 3 例并转诊', createdAt: '2026-10-27' },
    { id: 'WO-20261029-01', predId: 'PR-20261029-01', modelId: 'MD-003', level: '高危', region: '360102', cancer: '结直肠', advice: '下发结直肠癌高危人群肠镜筛查建议名单', pushTo: '东湖区人民医院体检中心', status: '已关闭', feedback: '已完成 41 人肠镜筛查，检出腺瘤 6 例、早癌 1 例，均已进入随访流程', createdAt: '2026-10-29' }
  ];

  /* ==================== 种子：操作日志（历史留痕样例，最新在前） ==================== */
  var seedLogs = [
    { time: '2026-08-20 10:00', actor: ACTOR, action: '注册模型', detail: 'MD-003 · 结直肠癌一年发病风险筛查分流模型（随机森林）' },
    { time: '2026-11-04 09:05', actor: ACTOR, action: '启动训练', detail: 'TR-20261104-01 · MD-003 · 评估不达标后启动迭代训练' },
    { time: '2026-09-15 11:00', actor: ACTOR, action: '注册模型', detail: 'MD-001 · 肺癌五年发病风险预警模型（XGBoost）' },
    { time: '2026-09-18 17:25', actor: ACTOR, action: '登记训练结果', detail: 'TR-20260916-01 · MD-001 · AUC 0.84，模型自动上线' },
    { time: '2026-09-21 09:10', actor: ACTOR, action: '创建训练任务', detail: 'TR-20260922-01 · MD-001 · 时序划分 · 11500 样本' },
    { time: '2026-09-23 08:45', actor: ACTOR, action: '标记训练失败', detail: 'TR-20260922-01 · 训练节点失联中断' },
    { time: '2026-10-08 10:30', actor: ACTOR, action: '注册模型', detail: 'MD-002 · 乳腺癌三年复发风险评估模型（逻辑回归）' },
    { time: '2026-10-09 10:05', actor: ACTOR, action: '创建训练任务', detail: 'TR-20261009-01 · MD-002 · 分层抽样 · 8600 样本' },
    { time: '2026-10-24 09:32', actor: ACTOR, action: '执行预测', detail: 'MD-001 · 生成 2 条快照（高危 2 条触发预警）' },
    { time: '2026-10-24 10:30', actor: ACTOR, action: '创建预警工单', detail: 'WO-20261024-01 · PR-20261024-01 · 高危 · 360102' },
    { time: '2026-10-25 10:05', actor: ACTOR, action: '创建预警工单', detail: 'WO-20261025-01 · PR-20261025-01 · 高危 · 360111' },
    { time: '2026-10-28 14:20', actor: ACTOR, action: '执行预测', detail: 'MD-003 · 生成 4 条快照（高危 1 条触发预警）' },
    { time: '2026-10-31 10:05', actor: ACTOR, action: '生成评估报告', detail: 'EV-20261031-01 · MD-001 · 2026-10 · 达标（sens=1，acc≈0.8333）' },
    { time: '2026-10-31 16:40', actor: ACTOR, action: '审核评估报告', detail: 'EV-20261031-01 · 审核人：省肿瘤防办·评审组' },
    { time: '2026-11-01 15:30', actor: ACTOR, action: '生成评估报告', detail: 'EV-20261101-01 · MD-003 · 2026-10 · 不达标（sens=0）' },
    { time: '2026-11-05 10:00', actor: ACTOR, action: '保存特征', detail: 'FT-2026-0002 · 360102 全人群 2026-10 发病率 312.6（1/10万）' }
  ];

  /* ==================== 存储装载（SCHEMA 不符整组重播种） ==================== */
  var MEM = { features: null, models: null, jobs: null, snapshots: null, reports: null, tickets: null, logs: null };
  function metaOk() { var m = lsGet(K.meta, null); return !!(m && m.schema === SCHEMA); }
  function resetAll() {
    Object.keys(MEM).forEach(function (k) { MEM[k] = null; });
    try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {}
  }
  function seedAll() {
    MEM.features = seedFeatures.map(mkFeature);
    MEM.models = seedModels.map(mkModel);
    MEM.jobs = seedJobs.map(mkJob);
    MEM.snapshots = seedSnapshots.map(mkSnapshot);
    MEM.reports = seedReports.map(mkReport);
    MEM.tickets = seedTickets.map(mkTicket);
    var l = clone(seedLogs);
    l.sort(function (a, b) { return a.time < b.time ? 1 : -1; });
    MEM.logs = l;
    Object.keys(K).forEach(function (k) { if (k !== 'meta') lsSet(K[k], MEM[k]); });
    try { localStorage.setItem(K.meta, JSON.stringify({ schema: SCHEMA, seededAt: now() })); } catch (e) {}
  }
  function boot() {
    if (!metaOk()) { resetAll(); seedAll(); return; }
    Object.keys(MEM).forEach(function (k) { MEM[k] = lsGet(K[k], null); });
    if (MEM.features == null || MEM.models == null || MEM.jobs == null || MEM.snapshots == null
      || MEM.reports == null || MEM.tickets == null || MEM.logs == null) { resetAll(); seedAll(); }
  }
  boot();
  function coll(name) { if (MEM[name] == null) MEM[name] = lsGet(K[name], []); return MEM[name]; }
  function setColl(name, v) { MEM[name] = v; lsSet(K[name], v); }

  /* ==================== 日志（每个写操作成功后追加） ==================== */
  function opLog(action, detail) {
    var list = coll('logs');
    list.unshift({ time: now(), actor: ACTOR, action: action, detail: detail || '' });
    setColl('logs', list);
  }

  /* ==================== 读取器 ==================== */
  function features() { return coll('features'); }
  function models() { return coll('models'); }
  function jobs() { return coll('jobs'); }
  function snapshots() { return coll('snapshots'); }
  function reports() { return coll('reports'); }
  function tickets() { return coll('tickets'); }
  function logs() { return coll('logs'); }
  function featureById(id) { return findById(coll('features'), id); }
  function modelById(id) { return findById(coll('models'), id); }
  function jobById(id) { return findById(coll('jobs'), id); }
  function snapshotById(id) { return findById(coll('snapshots'), id); }
  function reportById(id) { return findById(coll('reports'), id); }
  function ticketById(id) { return findById(coll('tickets'), id); }

  /* 按日序号生成 ID：PR-YYYYMMDD-NN / EV-YYYYMMDD-NN / WO-YYYYMMDD-NN（§2） */
  function nextDatedId(prefix, list) {
    var head = prefix + todayCompact() + '-';
    var seq = 0;
    list.forEach(function (x) {
      if (String(x.id).indexOf(head) === 0) {
        var n = parseInt(String(x.id).slice(head.length), 10);
        if (!isNaN(n) && n > seq) seq = n;
      }
    });
    return head + String(seq + 1).padStart(2, '0');
  }

  /* ==================== 特征 F1（V1/V2/V3/V4） ==================== */
  function saveFeature(rec) {
    var r = rec || {};
    var errors = [];
    var id = toStr(r.id).trim();
    if (!id) errors.push('ID不能为空');                                  /* V1 */
    var list = coll('features');
    var old = id ? findById(list, id) : null;   /* 有 id 且存在即编辑（§8） */
    var region = toStr(eff(r, old, 'region')).trim();
    if (!REGION_RE.test(region)) errors.push('区域编码须为6位数字');      /* V2 */
    var value = toNum(eff(r, old, 'value'));
    if (!isFinite(value)) errors.push('特征值必须为数值');                /* V3 */
    var win = toStr(eff(r, old, 'window')).trim();
    if (!WIN_RE.test(win)) errors.push('时间窗口格式须为 YYYY-MM');       /* V4 */
    if (errors.length) return { ok: false, errors: errors, msg: errors.join('；') };
    var f = old || { id: id };
    if (!old) list.push(f);
    f.id = id;
    f.region = region;
    f.group = toStr(eff(r, old, 'group')).trim();
    f.window = win;
    f.type = toStr(eff(r, old, 'type')).trim();
    f.name = toStr(eff(r, old, 'name')).trim();
    f.value = value;
    f.unit = toStr(eff(r, old, 'unit')).trim();
    f.source = toStr(eff(r, old, 'source')).trim();
    f.updatedAt = now();                       /* updatedAt 保存时自动刷新（§2.1） */
    setColl('features', list);
    opLog('保存特征', id + ' · ' + region + ' ' + (f.group || '—') + ' ' + win + ' ' + f.type + ' ' + value + (f.unit ? '（' + f.unit + '）' : '') + (old ? '（更新）' : '（新增）'));
    return { ok: true, errors: [], msg: old ? '特征已更新（' + id + '）' : '特征已新增（' + id + '）' };
  }
  function removeFeature(id) {
    var list = coll('features');
    var f = findById(list, id);
    if (!f) return { ok: false, msg: '特征不存在' };
    list.splice(list.indexOf(f), 1);
    setColl('features', list);
    opLog('删除特征', id + ' · ' + (f.name || '') + '（' + f.region + ' ' + f.window + ' ' + f.type + '）；下一次预测将不再使用该特征');
    return { ok: true, msg: '特征已删除（' + id + '）' };
  }
  function featureRows(list) {
    var src = Array.isArray(list) ? list : coll('features');
    var rows = [['特征ID', '区域编码', '人群分组', '时间窗口', '特征类型', '特征名', '特征值', '单位', '数据来源', '更新时间']];
    src.forEach(function (f) {
      rows.push([f.id, f.region, f.group, f.window, f.type, f.name, f.value, f.unit, f.source, f.updatedAt]);
    });
    return rows;
  }

  /* ==================== 模型 F2 + 状态机（V1/V5/V6/V10） ==================== */
  function saveModel(rec) {
    var r = rec || {};
    var errors = [];
    var id = toStr(r.id).trim();
    if (!id) errors.push('ID不能为空');                                  /* V1 */
    var list = coll('models');
    var old = id ? findById(list, id) : null;
    var name = toStr(eff(r, old, 'name')).trim();
    if (!name) errors.push('模型名称不能为空');                          /* V5：name 必填 */
    var cancer = toStr(eff(r, old, 'cancer')).trim();
    if (CANCERS.indexOf(cancer) < 0) errors.push('目标癌种不在可选范围');        /* V5 */
    var target = toStr(eff(r, old, 'target')).trim();
    if (TARGETS.indexOf(target) < 0) errors.push('预测目标不在可选范围');        /* V5 */
    var horizon = toStr(eff(r, old, 'horizon')).trim();
    if (HORIZONS.indexOf(horizon) < 0) errors.push('预测时间窗不在可选范围');    /* V5 */
    var algo = toStr(eff(r, old, 'algo')).trim();
    if (ALGOS.indexOf(algo) < 0) errors.push('算法类型不在可选范围');            /* V5 */
    var trainRange = toStr(eff(r, old, 'trainRange')).trim();
    var rm = RANGE_RE.exec(trainRange);
    if (!rm || Number(rm[2]) < Number(rm[1])) errors.push('训练数据时间范围格式须为 YYYY~YYYY 且末年≥首年');  /* V6 */
    if (errors.length) return { ok: false, errors: errors, msg: errors.join('；') };
    var mo = old || { id: id, status: '已注册', creator: toStr(r.creator).trim() || ACTOR, createdAt: today() };
    if (!old) list.push(mo);
    mo.id = id; mo.name = name; mo.cancer = cancer; mo.target = target;
    mo.horizon = horizon; mo.algo = algo; mo.trainRange = trainRange;
    /* 模型编辑不重置状态（§4.1）；状态仅经 finishJob / toggleModel 流转 */
    setColl('models', list);
    opLog(old ? '编辑模型' : '注册模型', id + ' · ' + name + '（' + cancer + ' / ' + target + ' / ' + horizon + ' / ' + algo + '）');
    return { ok: true, errors: [], msg: old ? '模型已保存（' + id + '）' : '模型已注册（' + id + '，状态：已注册）' };
  }
  /* V10 引用统计：训练任务 / 快照 / 评估报告 / 工单 任一引用即拒绝删除 */
  function modelRefs(id) {
    var jc = coll('jobs').filter(function (x) { return x.modelId === id; }).length;
    var sc = coll('snapshots').filter(function (x) { return x.modelId === id; }).length;
    var rc = coll('reports').filter(function (x) { return x.modelId === id; }).length;
    var wc = coll('tickets').filter(function (x) { return x.modelId === id; }).length;
    var count = jc + sc + rc + wc;
    var detail = count
      ? ('训练任务 ' + jc + ' 条；快照 ' + sc + ' 条；评估报告 ' + rc + ' 条；工单 ' + wc + ' 条')
      : '无引用';
    return { count: count, detail: detail };
  }
  function removeModel(id) {
    var list = coll('models');
    var mo = findById(list, id);
    if (!mo) return { ok: false, msg: '模型不存在' };
    var refs = modelRefs(id);
    if (refs.count > 0) {
      return { ok: false, msg: '该模型已被 ' + refs.count + '条 训练任务/快照/评估报告/工单 引用，不能删除' };  /* V10 */
    }
    list.splice(list.indexOf(mo), 1);
    setColl('models', list);
    opLog('删除模型', id + ' · ' + mo.name + '（无引用，允许删除）');
    return { ok: true, msg: '模型已删除（' + id + '）' };
  }
  /* 已上线↔已停用（§4.1：已注册模型需经训练任务登记结果上线，不能直接停用/启用） */
  function toggleModel(id) {
    var list = coll('models');
    var mo = findById(list, id);
    if (!mo) return { ok: false, msg: '模型不存在' };
    if (mo.status === '已上线') {
      mo.status = '已停用';
      setColl('models', list);
      opLog('停用模型', id + ' · ' + mo.name);
      return { ok: true, msg: '模型已停用（' + id + '）' };
    }
    if (mo.status === '已停用') {
      mo.status = '已上线';
      setColl('models', list);
      opLog('启用模型', id + ' · ' + mo.name + '（重新上线，可执行预测）');
      return { ok: true, msg: '模型已启用（' + id + '，已上线）' };
    }
    return { ok: false, msg: '已注册模型需通过训练任务登记结果上线，不能直接停用/启用' };
  }

  /* ==================== 训练任务 F3 + 状态机（V1/V7/V8） ==================== */
  function saveJob(rec) {
    var r = rec || {};
    var errors = [];
    var id = toStr(r.id).trim();
    if (!id) errors.push('ID不能为空');                                  /* V1 */
    var list = coll('jobs');
    var old = id ? findById(list, id) : null;
    var modelId = toStr(eff(r, old, 'modelId')).trim();
    if (!modelId || !modelById(modelId)) errors.push('所选模型不存在');  /* V7 */
    var scale = toNum(eff(r, old, 'scale'));
    if (!(isFinite(scale) && scale > 0 && Math.floor(scale) === scale)) errors.push('训练集规模须为正整数');      /* V7 */
    var folds = toNum(eff(r, old, 'folds'));
    if (!(isFinite(folds) && folds >= 2 && folds <= 10 && Math.floor(folds) === folds)) errors.push('交叉验证折数须为2~10的整数');  /* V7 */
    var start = toStr(eff(r, old, 'start')).trim();
    var end = toStr(eff(r, old, 'end')).trim();
    if (start && end && !timeGte(end, start)) errors.push('结束时间不能早于开始时间');  /* V7 */
    if (errors.length) return { ok: false, errors: errors, msg: errors.join('；') };
    var j = old || { id: id, status: '待训练', createdAt: today(), artifact: '', auc: null, acc: null, sens: null };
    if (!old) list.push(j);
    j.id = id; j.modelId = modelId; j.start = start; j.end = end; j.scale = scale;
    j.split = toStr(eff(r, old, 'split')).trim();
    j.hyper = eff(r, old, 'hyper') == null ? '' : String(eff(r, old, 'hyper'));
    j.folds = folds;
    /* 训练结果（auc/acc/sens/artifact）只能经 finishJob 登记（V8 状态机口径） */
    setColl('jobs', list);
    opLog(old ? '编辑训练任务' : '创建训练任务', id + ' · ' + modelId + ' · ' + (j.split || '—') + ' · 规模 ' + scale + ' · ' + folds + ' 折');
    return { ok: true, errors: [], msg: old ? '训练任务已保存（' + id + '）' : '训练任务已创建（' + id + '，待训练）' };
  }
  function removeJob(id) {
    var list = coll('jobs');
    var j = findById(list, id);
    if (!j) return { ok: false, msg: '训练任务不存在' };
    list.splice(list.indexOf(j), 1);
    setColl('jobs', list);
    opLog('删除训练任务', id + ' · ' + j.modelId + '（' + j.status + '）');
    return { ok: true, msg: '训练任务已删除（' + id + '）' };
  }
  /* 待训练 →(启动训练)→ 训练中（§4.1） */
  function startJob(id) {
    var list = coll('jobs');
    var j = findById(list, id);
    if (!j) return { ok: false, msg: '训练任务不存在' };
    if (j.status !== '待训练') return { ok: false, msg: '仅待训练状态的任务可启动训练' };
    j.status = '训练中';
    setColl('jobs', list);
    opLog('启动训练', id + ' · ' + j.modelId + ' · 规模 ' + j.scale);
    return { ok: true, msg: '训练已启动（' + id + '，训练中）' };
  }
  /* 训练中 →(登记结果)→ 已完成；成功后所属模型自动置「已上线」（§4.1，V8） */
  function finishJob(id, m) {
    var list = coll('jobs');
    var j = findById(list, id);
    if (!j) return { ok: false, errors: [], msg: '训练任务不存在' };
    if (j.status !== '训练中') return { ok: false, errors: [], msg: '仅训练中状态的任务可登记训练结果' };
    m = m || {};
    var errors = [];
    var auc = toNum(m.auc), acc = toNum(m.acc), sens = toNum(m.sens);
    var aucOk = isFinite(auc) && auc >= 0 && auc <= 1;
    var accOk = isFinite(acc) && acc >= 0 && acc <= 1;
    var sensOk = isFinite(sens) && sens >= 0 && sens <= 1;
    if (!aucOk || !accOk || !sensOk) errors.push('AUC/准确率/灵敏度须为0~1的数值');   /* V8 */
    var artifact = toStr(m.artifact).trim();
    if (!artifact) errors.push('模型文件存储路径不能为空');                           /* V8 */
    if (errors.length) return { ok: false, errors: errors, msg: errors.join('；') };
    j.status = '已完成';
    j.auc = auc; j.acc = acc; j.sens = sens; j.artifact = artifact;
    setColl('jobs', list);
    var autoMsg = '';
    var mlist = coll('models');
    var mo = findById(mlist, j.modelId);
    if (mo && mo.status !== '已上线') {
      mo.status = '已上线';   /* 未上线/停用皆可被此动作唤醒（§4.1） */
      setColl('models', mlist);
      autoMsg = '；所属模型 ' + j.modelId + ' 已自动置为「已上线」';
    }
    opLog('登记训练结果', id + ' · ' + j.modelId + ' · AUC ' + auc + ' / acc ' + acc + ' / sens ' + sens + '；模型自动上线');
    return { ok: true, errors: [], msg: '训练结果已登记（' + id + '，AUC ' + auc + '）' + autoMsg };
  }
  /* 训练中 →(标记失败)→ 失败（§4.1） */
  function failJob(id) {
    var list = coll('jobs');
    var j = findById(list, id);
    if (!j) return { ok: false, msg: '训练任务不存在' };
    if (j.status !== '训练中') return { ok: false, msg: '仅训练中状态的任务可标记失败' };
    j.status = '失败';
    setColl('jobs', list);
    opLog('标记训练失败', id + ' · ' + j.modelId);
    return { ok: true, msg: '任务已标记失败（' + id + '）' };
  }

  /* ==================== 快照 F4 + 闭环引擎 G1（§4.2） ==================== */
  /* 逐格归一打分：% 单位 v/100；/10万 与 1/10万 单位 min(v/50,1)；其余 min(v/1000,1) */
  function normScore(f) {
    var v = toNum(f.value);
    if (!isFinite(v)) return 0;
    var u = toStr(f.unit).trim();
    if (u === '%') return v / 100;
    if (u === '/10万' || u === '1/10万') return Math.min(v / 50, 1);
    return Math.min(v / 1000, 1);
  }
  function runPrediction(modelId) {
    var m = modelById(modelId);
    if (!m) return { ok: false, msg: '模型不存在' };
    if (m.status !== '已上线') return { ok: false, msg: '模型未上线，不能执行预测（请先完成训练并登记结果）' };  /* G1：仅已上线模型 */
    /* (region, group) 网格聚合；每 type 取最新 window 的特征（§4.2 G1） */
    var cells = {};
    coll('features').forEach(function (f) {
      var key = f.region + '|' + f.group;
      var cell = cells[key];
      if (!cell) cell = cells[key] = { region: f.region, group: f.group, byType: {} };
      var cur = cell.byType[f.type];
      if (!cur || String(f.window) >= String(cur.window)) cell.byType[f.type] = f;
    });
    var snaps = coll('snapshots');
    var made = 0, trig = 0;
    Object.keys(cells).forEach(function (key) {
      var cell = cells[key];
      var types = Object.keys(cell.byType);
      if (!types.length) return;   /* 无特征的 (region,group) 格子跳过不生成快照 */
      var sum = 0, maxWin = '';
      types.forEach(function (t) {
        var f = cell.byType[t];
        sum += normScore(f);
        if (String(f.window) > maxWin) maxWin = String(f.window);
      });
      var score = sum / types.length;   /* type 覆盖不全时按现存 type 取均值 */
      var prob = r2(clamp(0.25 + 0.55 * score, 0.05, 0.95));
      var level = prob >= 0.70 ? '高危' : prob >= 0.40 ? '中危' : '低危';
      var s = {
        id: nextDatedId('PR-', snaps),
        modelId: String(modelId), region: cell.region, group: cell.group, window: maxWin,
        prob: prob, level: level,
        ciLow: r2(Math.max(0, prob - 0.08)), ciHigh: r2(Math.min(1, prob + 0.08)),
        triggered: level === '高危',
        observed: prob >= 0.55 ? 1 : 0,
        createdAt: now()
      };
      snaps.push(s);
      made++; if (s.triggered) trig++;
    });
    if (made) setColl('snapshots', snaps);
    opLog('执行预测', String(modelId) + ' · ' + m.name + ' · 生成 ' + made + ' 条快照（高危 ' + trig + ' 条触发预警）');
    return {
      ok: true, count: made,
      msg: made ? '已生成 ' + made + ' 条预测快照（高危 ' + trig + ' 条触发预警）' : '未生成预测快照（当前无可用特征格子）'
    };
  }
  function snapshotRows(list) {
    var src = Array.isArray(list) ? list : coll('snapshots');
    var rows = [['预测ID', '模型ID', '区域编码', '人群分组', '统计窗口', '预测概率', '风险等级', '置信区间下界', '置信区间上界', '是否触发预警', '实际观测标记', '生成时间']];
    src.forEach(function (s) {
      rows.push([s.id, s.modelId, s.region, s.group, s.window, s.prob, s.level, s.ciLow, s.ciHigh, s.triggered ? '是' : '否', s.observed, s.createdAt]);
    });
    return rows;
  }

  /* ==================== 评估报告 F5 + G3/G4（§4.2） ==================== */
  /* 纯计算，不落库：以 triggered 为预测、observed 为真值（§2.5 注） */
  function evalMetrics(modelId, period) {
    var p = toStr(period).trim();
    var list = coll('snapshots').filter(function (s) { return s.modelId === modelId && s.window === p; });
    if (!list.length) return null;
    var n = list.length, obsTotal = 0, predTotal = 0, tp = 0, fn = 0, fp = 0, tn = 0, maeSum = 0;
    list.forEach(function (s) {
      var pr = !!s.triggered, ob = Number(s.observed) === 1;
      if (ob) obsTotal++;
      if (pr) predTotal++;
      if (pr && ob) tp++;          /* TP = triggered ∧ observed */
      else if (!pr && ob) fn++;    /* FN = ¬triggered ∧ observed */
      else if (pr && !ob) fp++;    /* FP = triggered ∧ ¬observed */
      else tn++;                   /* TN = 其余 */
      maeSum += Math.abs(toNum(s.prob) - (ob ? 1 : 0));
    });
    return {
      n: n, obsTotal: obsTotal, predTotal: predTotal,
      mae: r4(maeSum / n),
      sens: (tp + fn) > 0 ? r4(tp / (tp + fn)) : 0,   /* 分母0记0 */
      spec: (tn + fp) > 0 ? r4(tn / (tn + fp)) : 0,
      acc: r4((tp + tn) / n)
    };
  }
  function genReport(modelId, period) {
    var errors = [];
    var periodStr = toStr(period).trim();
    if (!WIN_RE.test(periodStr)) { errors.push('时间窗口格式须为 YYYY-MM'); return { ok: false, errors: errors, msg: errors.join('；'), report: null }; }  /* V4（period） */
    var met = evalMetrics(modelId, periodStr);
    if (!met) return { ok: false, errors: ['该模型在选定周期内无预测快照'], msg: '该模型在选定周期内无预测快照', report: null };  /* G3：周期无快照 */
    var pass = met.sens >= 0.75 && met.acc >= 0.70;   /* G3：达标判定 */
    var advice = pass
      ? '模型在该周期表现稳定，建议维持当前版本并继续周期性复评。'
      : '灵敏度/准确率未达演示阈值，建议扩充阳性样本特征覆盖或调整风险分级阈值后重新训练。';
    var list = coll('reports');
    var rep = {
      id: nextDatedId('EV-', list), modelId: String(modelId), period: periodStr,
      obsTotal: met.obsTotal, predTotal: met.predTotal,
      mae: met.mae, sens: met.sens, spec: met.spec, acc: met.acc,
      pass: pass, advice: advice, reviewer: '', status: '待审核', createdAt: now()
    };
    list.push(rep);
    setColl('reports', list);
    opLog('生成评估报告', rep.id + ' · ' + modelId + ' · ' + periodStr + ' · n=' + met.n + ' · ' + (pass ? '达标（sens=' + met.sens + '，acc=' + met.acc + '）' : '不达标（sens=' + met.sens + '，acc=' + met.acc + '）'));
    return { ok: true, errors: [], msg: '评估报告已生成（' + rep.id + '，' + (pass ? '达标' : '不达标') + '）', report: rep };
  }
  /* G4：待审核 →(审核，填审核人)→ 已审核 */
  function reviewReport(id, reviewer) {
    var list = coll('reports');
    var rep = findById(list, id);
    if (!rep) return { ok: false, msg: '评估报告不存在' };
    if (!toStr(reviewer).trim()) return { ok: false, msg: '审核人不能为空' };
    if (rep.status !== '待审核') return { ok: false, msg: '该报告已审核，不能重复审核' };
    rep.reviewer = toStr(reviewer).trim();
    rep.status = '已审核';
    setColl('reports', list);
    opLog('审核评估报告', id + ' · ' + rep.modelId + ' · ' + rep.period + ' · 审核人：' + rep.reviewer);
    return { ok: true, msg: '评估报告已审核（' + id + '，审核人：' + rep.reviewer + '）' };
  }
  /* F5d：Word 兼容 HTML（.doc 导出内容；MIME 由渲染层处理） */
  function reportDoc(r) {
    if (!r) return '';
    var m = modelById(r.modelId);
    var num = function (v) { return (v == null || v === '') ? '—' : String(v); };
    var rows = [
      ['评估ID', r.id],
      ['模型ID', r.modelId],
      ['模型名称', m ? m.name : ''],
      ['目标癌种', m ? m.cancer : ''],
      ['评估周期', r.period],
      ['实际观测值（observed=1 快照数）', r.obsTotal],
      ['预测值（triggered=1 快照数）', r.predTotal],
      ['平均绝对误差（MAE）', num(r.mae)],
      ['灵敏度（sens）', num(r.sens)],
      ['特异度（spec）', num(r.spec)],
      ['准确率（acc）', num(r.acc)],
      ['是否达标', r.pass ? '达标（sens≥0.75 且 acc≥0.70）' : '不达标'],
      ['审核人', r.reviewer ? r.reviewer : '（待审核）'],
      ['状态', r.status],
      ['生成时间', r.createdAt]
    ];
    var h = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>模型验证与评估报告</title>'
      + '<style>body{font-family:"宋体",SimSun,serif;font-size:12pt;color:#222;margin:24px}h1{font-size:16pt;text-align:center;margin:12px 0 20px}'
      + 'table{border-collapse:collapse;width:100%;margin:8px 0 16px}th,td{border:1px solid #999;padding:6px 10px;font-size:11pt;vertical-align:top}'
      + 'th{background:#f2f2f2;width:220px;text-align:left;font-weight:bold}p{line-height:1.7;font-size:11pt}</style></head><body>';
    h += '<h1>模型验证与评估报告</h1>';
    h += '<table>';
    rows.forEach(function (x) { h += '<tr><th>' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>'; });
    h += '</table>';
    h += '<p><b>评估结论：</b>' + (r.pass ? '达标' : '不达标') + '</p>';
    h += '<p><b>改进建议：</b>' + esc(r.advice || '') + '</p>';
    h += '<p style="color:#888;font-size:9pt">本报告由模型智能预警系统生成（演示原型）：以 triggered 为预测、observed 为真值计算分类指标。</p>';
    h += '</body></html>';
    return h;
  }

  /* ==================== 工单 F6 + G2 + 状态机（V1/V9） ==================== */
  /* G2：从（触发预警的）快照一键预填工单，modelId/level/region/cancer 随快照与模型带出 */
  function ticketFromSnapshot(predId) {
    var s = snapshotById(predId);
    if (!s) return null;
    var m = modelById(s.modelId);
    return {
      id: nextDatedId('WO-', coll('tickets')),
      predId: s.id, modelId: s.modelId, level: s.level, region: s.region,
      cancer: m ? m.cancer : '',
      advice: '', pushTo: '', status: '待处理', feedback: '', createdAt: ''
    };
  }
  function saveTicket(rec) {
    var r = rec || {};
    var errors = [];
    var id = toStr(r.id).trim();
    if (!id) errors.push('ID不能为空');                                  /* V1 */
    var list = coll('tickets');
    var old = id ? findById(list, id) : null;
    var predId = toStr(eff(r, old, 'predId')).trim();
    var snap = predId ? snapshotById(predId) : null;
    if (!snap) errors.push('预测ID不存在');                              /* V9 */
    var advice = toStr(eff(r, old, 'advice')).trim();
    if (!advice) errors.push('建议措施不能为空');                        /* V9 */
    var pushTo = toStr(eff(r, old, 'pushTo')).trim();
    if (!pushTo) errors.push('推送对象不能为空');                        /* V9 */
    if (errors.length) return { ok: false, errors: errors, msg: errors.join('；') };
    var model = modelById(snap.modelId);
    var t = old || { id: id, status: '待处理', createdAt: today(), feedback: '' };
    if (!old) list.push(t);
    t.id = id;
    t.predId = predId;
    /* modelId/level/region 随快照带出、cancer 随模型带出（§2.6，保证外键不悬挂） */
    t.modelId = snap.modelId;
    t.level = snap.level;
    t.region = snap.region;
    t.cancer = model ? model.cancer : '';
    t.advice = advice;
    t.pushTo = pushTo;
    if (r.feedback !== undefined) t.feedback = toStr(r.feedback).trim();
    setColl('tickets', list);
    /* G2：已在工单中的 predId 重复转单给出提示但仍允许（同快照多渠道干预是合法业务） */
    var dup = list.filter(function (x) { return x.predId === predId && x.id !== id; }).length;
    opLog(old ? '编辑预警工单' : '创建预警工单', id + ' · ' + predId + ' · ' + t.level + ' · ' + t.region + ' · 推送 ' + pushTo);
    return {
      ok: true, errors: [],
      msg: (old ? '工单已保存（' : '工单已创建（') + id + '）' + (dup ? '；提示：该预测快照已存在 ' + dup + ' 张工单（同快照多渠道干预是合法业务）' : '')
    };
  }
  function removeTicket(id) {
    var list = coll('tickets');
    var t = findById(list, id);
    if (!t) return { ok: false, msg: '工单不存在' };
    list.splice(list.indexOf(t), 1);
    setColl('tickets', list);
    opLog('删除工单', id + ' · ' + t.predId + '（' + t.status + '）');
    return { ok: true, msg: '工单已删除（' + id + '）' };
  }
  /* 按序推进：待处理→处理中→已处理→已关闭；处理中→已处理 要求 feedback 非空（§4.1） */
  function advanceTicket(id) {
    var list = coll('tickets');
    var t = findById(list, id);
    if (!t) return { ok: false, msg: '工单不存在' };
    var i = WO_STATES.indexOf(t.status);
    if (i === WO_STATES.length - 1) return { ok: false, msg: '工单已关闭，不能继续推进' };
    if (i < 0) return { ok: false, msg: '工单状态异常，无法推进' };
    if (t.status === '处理中' && !toStr(t.feedback).trim()) {
      return { ok: false, msg: '完成处理前必须填写处理反馈摘要' };   /* 闭环动作必须有反馈留痕 */
    }
    var prev = t.status;
    t.status = WO_STATES[i + 1];
    setColl('tickets', list);
    opLog('推进工单', id + ' · ' + prev + ' → ' + t.status);
    return { ok: true, msg: '工单已推进为「' + t.status + '」（' + id + '）' };
  }

  /* ==================== 对外出口（§8 契约） ==================== */
  window.MWD = {
    /* 常量与工具 */
    SCHEMA: SCHEMA, ACTOR: ACTOR,
    ENUMS: {
      GROUPS: GROUPS, FTYPES: FTYPES, CANCERS: CANCERS, TARGETS: TARGETS,
      HORIZONS: HORIZONS, ALGOS: ALGOS, SPLITS: SPLITS,
      MODEL_STATES: MODEL_STATES, JOB_STATES: JOB_STATES, LEVELS: LEVELS,
      REP_STATES: REP_STATES, WO_STATES: WO_STATES
    },
    esc: esc, now: now, today: today, clone: clone,
    /* 特征 F1 */
    features: features, featureById: featureById,
    saveFeature: saveFeature, removeFeature: removeFeature, featureRows: featureRows,
    /* 模型 F2 + 状态机 */
    models: models, modelById: modelById,
    saveModel: saveModel, removeModel: removeModel, toggleModel: toggleModel, modelRefs: modelRefs,
    /* 训练任务 F3 + 状态机 */
    jobs: jobs, jobById: jobById,
    saveJob: saveJob, removeJob: removeJob, startJob: startJob, finishJob: finishJob, failJob: failJob,
    /* 快照 F4 + 闭环引擎 G1 */
    snapshots: snapshots, snapshotById: snapshotById,
    runPrediction: runPrediction, snapshotRows: snapshotRows,
    /* 评估报告 F5 + G3/G4 */
    reports: reports, reportById: reportById,
    evalMetrics: evalMetrics, genReport: genReport, reviewReport: reviewReport, reportDoc: reportDoc,
    /* 工单 F6 + G2 + 状态机 */
    tickets: tickets, ticketById: ticketById,
    ticketFromSnapshot: ticketFromSnapshot, saveTicket: saveTicket, removeTicket: removeTicket, advanceTicket: advanceTicket,
    /* 日志 */
    logs: logs,
    /* 范式沿袭（tnm-qc-data 同款）：重置并重播种，供测试/演示复位 */
    reset: function () { resetAll(); seedAll(); }
  };
})();
