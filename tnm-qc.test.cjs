/* tnm-qc.test.cjs — TNM分期质控 回归测试（node 直跑，无需浏览器）
 * 覆盖：FP_MAP 22 项 / 三校验正反样例 / 评分边界 / 状态机降级链 / 写操作闭环 / 渲染冒烟 / 路由透传
 * v2 病例中心架构：两页签（主记录工作台 / 模板配置）+ 病例详情页，佐证操作全部在详情页就地
 * 运行：node tnm-qc.test.cjs   —— 全绿输出 ALL PASS */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var DIR = __dirname;
var PASS = 0, FAIL = 0;
function ok(c, m) { if (c) { PASS++; } else { FAIL++; console.log('  ✗ ' + m); } }
function section(t) { console.log('— ' + t); }

/* ---------- 假 DOM ---------- */
function el(tag) {
  return {
    tag: tag || '', children: [], style: {}, attrs: {}, value: '', innerHTML: '', textContent: '', className: '',
    appendChild: function (c) { this.children.push(c); return c; },
    removeChild: function () {}, remove: function () {},
    setAttribute: function (k, v) { this.attrs[k] = v; }, getAttribute: function (k) { return this.attrs[k] === undefined ? '' : this.attrs[k]; },
    querySelectorAll: function () { return []; }, classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    addEventListener: function () {}, closest: function () { return null; }, click: function () {}
  };
}
var handlers = {};
var elCache = {};
var PC = el('div#pageContainer');
var filterStub = []; /* readFilter 查询结果 */
PC.querySelectorAll = function (q) { if (q === '[data-tqf]') return filterStub.slice(); return []; };

global.document = {
  createElement: function (t) { return el(t); },
  head: el('head'), body: el('body'),
  getElementById: function (id) {
    if (id === 'pageContainer') return PC;
    if (id === 'mainContent') { var mc = el('mainContent'); mc.scrollTop = 0; return mc; }
    if (!elCache[id]) elCache[id] = el('#' + id);
    return elCache[id];
  },
  addEventListener: function (kind, fn) { handlers[kind] = fn; },
  querySelectorAll: function () { return []; }
};
global.window = global;
/* localStorage 内存版 */
var store = {};
global.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
/* 宿主全局桩 */
global.setActiveMenu = function () {};
global.updateBreadcrumb = function () {};
global.autoSizeSelects = function () {};
global.navigateTo = function () {};
global.history = { replaceState: function () {} };
var lastToast = '';
var lastModal = null;
global.toast = function (m) { lastToast = m; };
global.showConfirm = function (t, m, fn) { fn(); return true; }; /* 直通确认 */
global.Blob = function (parts) { this.parts = parts; };
global.URL = { createObjectURL: function () { return 'blob:test'; }, revokeObjectURL: function () {} };
var realSetTimeout = setTimeout;
global.setTimeout = function (fn) { try { fn(); } catch (e) {} return 0; }; /* download 立即收尾 */
var baseCalls = [];
global.renderPage = function (id) { baseCalls.push(id); }; /* 预置 baseRender 桩（接管前） */
/* mini qcUI 桩 */
global.qcUI = {
  badge: function (t, tone) { return '[b:' + t + '/' + tone + ']'; },
  link: function (l, a) { return '<a data-qc="' + a + '">' + l + '</a>'; },
  head: function (t, s, x, f, right) { return '<h1>' + t + '</h1><p>' + (s || '') + '</p>' + (right || ''); },
  kpis: function (arr) { return arr.map(function (x) { return '[kpi:' + x.l + '=' + x.v + (x.action ? '@' + x.action : '') + ']'; }).join(''); },
  card: function (t, b) { return '<card t="' + t + '">' + b + '</card>'; },
  table: function (hs, rows, opts) {
    return '<table><tr>' + (hs || []).map(function (h) { return '<th>' + String(h).replace(/^#/, '') + '</th>'; }).join('') + '</tr>' +
      (rows || []).map(function (r) { return '<tr>' + (r.cells || r).map(function (c) { return '<td>' + (c.h !== undefined ? c.h : c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  },
  pager: function (total, page, pages, pre) { return '[pager:' + pre + ']'; },
  slice: function (list, page, per) { return { rows: list.slice((page - 1) * per, page * per), page: page, pages: Math.max(1, Math.ceil(list.length / per)) }; },
  kv: function (pairs, cols) { return pairs.map(function (p) { return p[0] + '=' + p[1]; }).join(';'); },
  note: function (t) { return '<note>' + t + '</note>'; },
  scoreCard: function (t, g, ls) { return '[score:' + t + '/' + g + ']'; },
  grid13: function (a, b) { return a + b; },
  modal: function (t, b, f) { lastModal = { t: t, b: b, f: f }; return ''; },
  closeModal: function () {},
  toast: function (m, type) { lastToast = m; }
};

/* ---------- 载入数据层 + 渲染层 ---------- */
vm.runInThisContext(fs.readFileSync(path.join(DIR, 'tnm-qc-data.js'), 'utf8'), { filename: 'tnm-qc-data.js' });
vm.runInThisContext(fs.readFileSync(path.join(DIR, 'tnm-qc.js'), 'utf8'), { filename: 'tnm-qc.js' });
var D = global.TQD, TQ = global.TQ, U = global.qcUI;

function click(action) {
  if (!handlers.click) { ok(false, 'click 委托未注册'); return; }
  handlers.click({ target: { closest: function () { return { getAttribute: function () { return action; } }; } } });
}
function changeTq(tplId) {
  handlers.change({ target: { getAttribute: function (k) { return k === 'data-tqtpl' ? tplId : null; }, value: '' } });
}
function setVal(id, v) { elCache[id] = el('#' + id); elCache[id].value = v; }

/* ================= 1. FP_MAP 22 项（需求 6+8+8） ================= */
section('FP_MAP 功能点覆盖（22 项）');
ok(TQ && TQ.FP_MAP, 'window.TQ.FP_MAP 存在');
var fpAll = [];
Object.keys(TQ.FP_MAP).forEach(function (k) { fpAll = fpAll.concat(TQ.FP_MAP[k].map(function (r) { return r[0]; })); });
ok(fpAll.length === 22, '功能点总数=22（6+8+8），实际 ' + fpAll.length);
ok(TQ.FP_MAP['TNM分期主记录'].length === 6, '信息表① 主记录 6 项（N1-N6）');
ok(TQ.FP_MAP['分期佐证材料索引'].length === 8, '信息表② 佐证 8 项（Z1-Z8，实现收敛进病例详情+工作台工具栏）');
ok(TQ.FP_MAP['TNM分期模板配置'].length === 8, '信息表③ 模板 8 项（M1-M8）');
['N1','N2','N3','N4','N5','N6','Z1','Z2','Z3','Z4','Z5','Z6','Z7','Z8','M1','M2','M3','M4','M5','M6','M7','M8'].forEach(function (c) {
  ok(fpAll.indexOf(c) >= 0, '编号 ' + c + ' 在 FP_MAP');
});
click('tq:fp');
ok(lastModal && /功能点覆盖对照.*22/.test(lastModal.t), '功能点覆盖对照弹窗（含 22 项计数）');

/* ================= 2. parseTnm 正反例（N5 结构闸） ================= */
section('parseTnm 正反例');
var p1 = D.parseTnm('cT1bN0M0');
ok(p1.ok && p1.prefix === 'c' && p1.t === '1b' && p1.n === '0' && p1.m === '0', 'cT1bN0M0 解析正确');
var p2 = D.parseTnm('pT2aN2aM1');
ok(p2.ok && p2.prefix === 'p' && p2.n === '2a' && p2.mNo === 1, 'pT2aN2aM1 解析正确（含子码）');
var p3 = D.parseTnm('CT1BN0M0');
ok(p3.ok && p3.code === 'cT1bN0M0', '大小写宽容并规范化输出');
var p4 = D.parseTnm('cT7N1M0');
ok(!p4.ok, 'cT7N1M0（T7 不存在）结构无效');
ok(!D.parseTnm('cT2N0').ok, 'cT2N0（缺 M 分项）结构无效');
ok(!D.parseTnm('').ok, '空码结构无效');
ok(D.parseTnm('cTisN0M0').ok, 'cTisN0M0（原位癌 T is）合法');

/* ================= 3. logicCheck 埋点（N1） ================= */
section('logicCheck 逻辑一致性（N1）');
function recOf(id) { return D.recordById(id); }
function hasCode(iss, code) { return iss.some(function (x) { return x.code === code; }); }
var r0115 = recOf('TNM-20261015-01');
ok(hasCode(D.logicCheck(r0115), 'L1') && D.logicCheck(r0115)[0].level === '错误', 'N1 阳性无淋巴结数 → L1 错误（点名的矛盾项）');
var r0118 = recOf('TNM-20261018-01');
var i18 = D.logicCheck(r0118);
ok(hasCode(i18, 'L2') && i18.some(function (x) { return x.code === 'L2' && x.level === '错误'; }), 'M1 无转移部位 → L2 错误');
ok(hasCode(i18, 'L5'), '临床依据无影像佐证 → L5 提示');
var i06 = D.logicCheck(recOf('TNM-20261006-01'));
ok(hasCode(i06, 'L6') && i06.some(function (x) { return x.code === 'L6' && x.level === '警告'; }), '评估早于诊断 → L6 警告');
ok(hasCode(D.logicCheck(recOf('TNM-20261030-01')), 'L4'), '病理依据无病理佐证 → L4 警告');
ok(D.logicCheck(recOf('TNM-20260928-01')).length === 0, '干净种子记录 → 无逻辑问题');

/* ================= 4. comboCheck 三道闸（N5） ================= */
section('comboCheck 组合码有效性（N5）');
var c02 = D.comboCheck(recOf('TNM-20260902-01'));
ok(!c02.ok && c02.items.some(function (x) { return x.rule === '结构' && x.level === '错误'; }), 'cT7 → 结构闸错误');
var c15 = D.comboCheck(recOf('TNM-20260915-01'));
ok(c15.items.some(function (x) { return x.rule === 'AJCC版本' && x.level === '警告'; }), '第7版模板 → AJCC 版本闸警告');
ok(D.comboCheck(recOf('TNM-20260928-01')).ok, 'cT1bN0M0（肺 v2 白名单全中）→ 通过');
var c05 = D.comboCheck(recOf('TNM-20261105-01'));
ok(!c05.ok, '缺 M 分项 → 无效组合码');

/* ================= 5. 佐证时间合理性（Z4） ================= */
section('evidenceTimeCheck 时间合理性（Z4）');
var ev06 = D.evidenceById('EV-0006');
var tc06 = D.evidenceTimeCheck(ev06, recOf('TNM-20260915-01'));
ok(tc06.level === '预警' && tc06.detail.indexOf('时间倒置') >= 0, 'EV-0006 早于诊断超窗 → 预警+时间倒置');
var tc01 = D.evidenceTimeCheck(D.evidenceById('EV-0001'), recOf('TNM-20260928-01'));
ok(tc01.level === '通过', 'EV-0001 时间窗内 → 通过');

/* ================= 6. 评分边界（N2） ================= */
section('scoreOf 质量评分（N2）');
var sClean = D.scoreOf(recOf('TNM-20260928-01'));
ok(sClean.total === 100 && sClean.grade === '优', '干净记录 100/优，实际 ' + sClean.total + '/' + sClean.grade);
var sL1 = D.scoreOf(recOf('TNM-20261015-01'));
ok(sL1.total === 86 && sL1.grade === '良', 'L1 错误记录 86/良（36+30+30−10），实际 ' + sL1.total + '/' + sL1.grade);
var sInv = D.scoreOf(recOf('TNM-20260902-01'));
ok(sInv.total === 70 && sInv.grade === '中', '无效码记录 70/中（结构闸扣 30），实际 ' + sInv.total + '/' + sInv.grade);
var s18 = D.scoreOf(recOf('TNM-20261018-01'));
ok(s18.total === 56 && s18.grade === '差', '多重问题记录 56/差，实际 ' + s18.total + '/' + s18.grade);
ok(sClean.items.length === 3 && sClean.penalty.points === 0, '评分三维度 + 零扣分明细结构');

/* ================= 7. 查询（N3/Z6/M7 数据面） ================= */
section('findRecords 查询（N3）');
ok(D.findRecords('P-31001').length === 2, '按患者ID P-31001 → 2 条');
ok(D.findRecords('V-31001-02').length === 1, '按就诊事件ID V-31001-02 → 1 条');
ok(D.findRecords('TNM-20260928-01').length === 1, '按分期ID 精确 → 1 条');
ok(D.findRecords('p-31002').length === 2, '小写患者ID 宽容 → 2 条');

/* ================= 8. 批量校验入口已移除（校验随数据自动执行） ================= */
section('批量校验入口已移除（22 点闭环口径）');
ok(!D.batchLogicCheck && !D.batchComboCheck && !D.scoreBatch, '数据层不再暴露批量校验/批量评分函数（UI 无入口，属死代码）');
var rep = D.tplLogReport();
ok(rep.length >= 8 && rep.some(function (x) { return x.templateId === 'TQT-01'; }), '模板执行日志报表 ≥8 行且含 TQT-01');

/* ================= 9. 导出行构造器（N4/Z8/M8 数据面） ================= */
section('导出行构造器（N4/Z8/M8）');
var pr = D.pendingRows();
ok(pr.length === 5 && pr[0].length === 15, '待质控导出：5 行 × 15 列，实际 ' + pr.length + '×' + (pr[0] || []).length);
var er = D.evidenceRows();
ok(er.length === 18 && er[0].length === 13, '佐证索引导出：18 行 × 13 列（末列为原件）');
var tr = D.templateRows();
ok(tr.length === 8 && tr[0].length === 15, '模板清单导出：8 行 × 15 列');
var st = D.stats();
ok(st.total === 14 && st.wait === 3 && st.reaudit === 2 && st.passed === 9, 'stats：14/3/2/9 状态分布（状态由自动校验结果决定）');
ok(st.evTotal === 18 && st.evOutWindow === 2 && st.evNoSummary === 1 && st.evMissing === 3, 'stats：佐证 18/超窗2/缺摘要1/缺佐证3');
ok(st.tplTotal === 8 && st.tplOn === 6, 'stats：模板 8 个 / 启用 6');

/* ================= 10. 渲染冒烟（变更前） ================= */
section('渲染冒烟');
PC.innerHTML = '';
window.renderPage('tq-workbench');
var html = PC.innerHTML;
ok(html.indexOf('TNM分期质控') >= 0, '工作台标题');
/* v4：校验是后台自动完成的，不再提供「点一下才校验」的按钮 */
ok(html.indexOf('data-qc="tq:check:logic"') < 0 && html.indexOf('data-qc="tq:check:combo"') < 0 &&
   html.indexOf('data-qc="tq:score:all"') < 0 && html.indexOf('data-qc="tq:check:time"') < 0 &&
   html.indexOf('data-qc="tq:missing"') < 0 && html.indexOf('data-qc="tq:nosum"') < 0,
  '工作台不再有六个校验按钮（校验随数据自动执行）');
ok(html.indexOf('导出待质控数据') >= 0 && html.indexOf('导出佐证索引') < 0, '台账工具栏只留待质控导出（佐证导出移到佐证索引页）');
ok(html.indexOf('校验结论') >= 0, '列表新增「校验结论」列，直接呈现 N1/N5/Z4/Z5/Z3 结果');
ok(html.indexOf('有错误') >= 0 && html.indexOf('缺佐证') >= 0 && html.indexOf('佐证超窗') >= 0 && html.indexOf('摘要缺失') >= 0, '筛选条提供校验结论筛选（替代原清单按钮）');
ok(html.indexOf('分期ID') < 0 && html.indexOf('患者ID') >= 0 && html.indexOf('就诊事件ID') >= 0 && html.indexOf('TNM组合码') >= 0, '工作台表格表头（分期ID 列已移除）');
ok(html.indexOf('TNM-20260928-01') >= 0, '工作台数据行渲染');
ok(html.indexOf('data-qc="tq:tab:佐证材料索引"') < 0, '佐证材料已无独立页签（2026-12-08 收敛进病例详情）');
/* 切模板页签 */
click('tq:tab:TNM分期模板配置');
html = PC.innerHTML;
ok(html.indexOf('新建模板') >= 0 && html.indexOf('执行日志') >= 0 && html.indexOf('导出配置清单') >= 0, '模板页签工具栏');
ok(html.indexOf('TQT-01') >= 0 && html.indexOf('TQT-07') >= 0, '模板页签数据行');
ok(html.indexOf('覆盖癌种') < 0 && html.indexOf('模板总数') < 0, '模板页签不挂 KPI 卡片行（表格已有启停状态与执行列）');
/* 详情页聚合卡 */
window.renderPage('tq-case|TNM-20261015-01');
html = PC.innerHTML;
ok(html.indexOf('TNM-20260928-01') < 0 && html.indexOf('复校并更新状态') < 0 && html.indexOf('修正分期记录') < 0 && html.indexOf('标记需重新审核') < 0, '详情页无手动状态按钮（校验与状态全自动）');
ok(html.indexOf('TNM分期质量评分') >= 0 && html.indexOf('tq-scorehead') >= 0, '详情页评分条（总分+等级+口径）');
ok(html.indexOf('评分构成明细') < 0 && html.indexOf('分期完整性') < 0, '评分不再铺构成明细行（明细由问题清单承载）');
ok(html.indexOf('TNM分期质量评分') < html.indexOf('TNM分期主记录'), '评分条排在主记录卡之前（页面顶部）');
ok(html.indexOf('校验问题清单') >= 0, '详情页问题清单卡');
ok(html.indexOf('全部佐证材料') >= 0, '详情页佐证卡');
ok(html.indexOf('tq:ev:view:') < 0, '佐证不再有独立「查看」弹窗（Z6 信息已在卡片就地全展示）');
ok(html.indexOf('（系统同步）') >= 0 || html.indexOf('（人工补录）') >= 0, '佐证卡展示摘要来源（Z3 可追溯）');
ok(html.indexOf('绑定影像报告') >= 0 && html.indexOf('绑定病理报告') >= 0, '详情页佐证卡绑定按钮（Z1/Z2 就地）');
ok(html.indexOf('导出全部佐证索引') >= 0 && html.indexOf('tq:ev:file:') >= 0, '详情页佐证卡内含「导出全部佐证索引」与「原件」入口');
click('tq:export:ev');
ok(lastToast.indexOf('佐证材料索引清单') >= 0, '佐证索引导出（戳提示）');
ok(html.indexOf('分期判定规则参照') < 0, '详情页不再重复展示模板规则（模板页签有完整定义）');
ok(html.indexOf('操作日志') >= 0, '详情页操作日志卡');
/* 主记录卡只留必要字段 */
ok(html.indexOf('分期ID') < 0 && html.indexOf('评估人') < 0, '主记录卡已去掉非必要字段（分期ID / 评估人）');
['患者ID', '就诊事件ID', '癌种', 'TNM组合码', 'AJCC版本', '分期依据', '淋巴结转移数', '远处转移部位', '诊断日期', '评估日期', '质控状态', '责任人'].forEach(function (k) {
  ok(html.indexOf(k) >= 0, '主记录卡保留必要字段：' + k);
});
/* 返回 */
click('tq:back');
ok(TQ.state.tab === 'TNM分期主记录', 'tq:back 返回台账');
/* 筛选：patientId 查询 */
click('tq:tab:TNM分期主记录');
filterStub = [
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '全部' },
  { getAttribute: function () { return 'kw'; }, value: 'P-31001' }
];
click('tq:filter:apply:rec');
ok(TQ.state.filter.kw === 'P-31001', '筛选条读取患者ID');
html = PC.innerHTML;
ok(html.indexOf('TNM-20261022-01') >= 0 && html.indexOf('TNM-20260928-01') >= 0, '筛选结果含 P-31001 两条记录');
ok(html.indexOf('TNM-20261015-01') < 0, '筛选过滤掉其它患者（P-31002）记录');
click('tq:filter:reset:rec');
ok(TQ.state.filter.kw === '', '筛选重置');
/* 分页 */
click('tqrec:page:2');
ok(TQ.state.page.rec === 2, '分页翻页到第 2 页');
/* KPI 快捷入口 */
/* 状态筛选已并入筛选条（质控状态下拉），不再有 KPI 快捷入口 */
filterStub = [
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '需重新审核' },
  { getAttribute: function () { return 'issue'; }, value: '全部' },
  { getAttribute: function () { return 'kw'; }, value: '' }
];
click('tq:filter:apply:rec');
ok(TQ.state.filter.qc === '需重新审核', '筛选条按质控状态筛选');
html = PC.innerHTML;
ok(html.indexOf('TNM-20261015-01') >= 0, '需重新审核列表含 TNM-20261015-01');
click('tq:filter:reset:rec');
/* 校验结论筛选：原本靠弹窗清单，现由筛选条承载 */
filterStub = [
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '全部' },
  { getAttribute: function () { return 'issue'; }, value: '有错误' },
  { getAttribute: function () { return 'kw'; }, value: '' }
];
click('tq:filter:apply:rec');
ok(TQ.state.filter.issue === '有错误', '筛选条读取校验结论');
html = PC.innerHTML;
ok(html.indexOf('TNM-20261015-01') >= 0, '筛「有错误」命中 L1 矛盾记录');
filterStub = [
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '全部' },
  { getAttribute: function () { return 'issue'; }, value: '缺佐证' },
  { getAttribute: function () { return 'kw'; }, value: '' }
];
click('tq:filter:apply:rec');
ok(TQ.state.filter.issue === '缺佐证', '筛「缺佐证」切换生效');
html = PC.innerHTML;
ok(html.indexOf('TNM-20261018-01') >= 0 && html.indexOf('TNM-20261030-01') >= 0, '筛「缺佐证」命中缺影像/缺病理记录');
filterStub = [
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '全部' },
  { getAttribute: function () { return 'issue'; }, value: '无问题' },
  { getAttribute: function () { return 'kw'; }, value: '' }
];
click('tq:filter:apply:rec');
html = PC.innerHTML;
ok(html.indexOf('TNM-20260928-01') >= 0, '筛「无问题」命中干净记录');
click('tq:filter:reset:rec');
/* 三个导出 */
click('tq:export:pending');
ok(lastToast.indexOf('导出待质控TNM分期数据') >= 0, '导出待质控（N4）toast');
click('tq:export:ev');
ok(lastToast.indexOf('佐证材料索引清单') >= 0, '导出佐证索引（Z8）toast · 工作台直达');
click('tq:export:tpl');
ok(lastToast.indexOf('TNM模板配置清单') >= 0, '导出模板清单（M8）toast');
/* 单条质控报告导出已删除（22 点只要求 N4 批量导出与 Z8/M8 清单导出，单条 JSON 属超范围） */
window.renderPage('tq-case|TNM-20260928-01');
ok(PC.innerHTML.indexOf('导出质控报告') < 0 && PC.innerHTML.indexOf('tq:detail:export') < 0, '详情页不再提供单条质控报告导出');
window.renderPage('tq-workbench');
/* 路由透传：非本模块 id 走 baseRender */
baseCalls = [];
window.renderPage('workbench');
ok(baseCalls.indexOf('workbench') >= 0, '非 tq 路由透传 baseRender');
window.renderPage('tq-workbench');
ok(baseCalls.indexOf('tq-workbench') < 0, 'tq-workbench 不透传（本模块接管）');

/* ============ 10.5 佐证并入病例详情（2026-12-08 取消独立页签，数据仍为从属子表） ============ */
section('佐证并入病例详情');
window.renderPage('tq-workbench');
html = PC.innerHTML;
ok(html.indexOf('data-qc="tq:tab:佐证材料索引"') < 0, '佐证材料索引页签已移除');
ok(html.indexOf('data-qc="tq:tab:TNM分期主记录"') >= 0 && html.indexOf('data-qc="tq:tab:TNM分期模板配置"') >= 0, '只剩分期主记录 / 模板配置两个页签');
ok(html.indexOf('患者ID / 就诊事件ID / 报告号') >= 0, '工作台关键字支持按报告号检索');
ok(D.evidences().length > 0, '佐证数据仍保留（DB-AZSC-0043 仍为分期从属子表）');
/* 一条分期挂多份佐证：详情页就地展示（影像 CT + 病理切片） */
window.renderPage('tq-case|TNM-20260928-01');
html = PC.innerHTML;
ok(html.indexOf('该病例的全部佐证材料') >= 0, '详情页承载佐证（唯一维护入口）');
ok(html.indexOf('YX-20260925-0001') >= 0 && html.indexOf('BL-20260930-0031') >= 0, '同一分期同时挂影像与病理两份佐证（故不能塞进主记录单字段）');
ok(html.indexOf('tq:ev:file:EV-0001') >= 0 && html.indexOf('tq:ev:file:EV-0002') >= 0, '每份佐证带「原件」入口');
ok(html.indexOf('tq:ev:sum:EV-0001') >= 0 && html.indexOf('tq:ev:del:EV-0001') >= 0, '补录摘要 / 删除就地可操作（Z3/Z7）');
ok(D.evidences()[0].file.indexOf('data:image/svg') === 0, '种子前 4 条带示例原件');
/* 报告号反查：能力并入工作台关键字，跨病例不留缺口 */
filterStub = [
  { getAttribute: function () { return 'kw'; }, value: 'BL-20260930' },
  { getAttribute: function () { return 'cancer'; }, value: '全部' },
  { getAttribute: function () { return 'qc'; }, value: '全部' },
  { getAttribute: function () { return 'issue'; }, value: '全部' }
];
click('tq:filter:apply:rec');
ok(PC.innerHTML.indexOf('TNM-20260928-01') >= 0, '按报告号从工作台反查所属分期（Z6 不留缺口）');
filterStub = [];
click('tq:filter:reset:rec');
/* 原件弹窗：入口移到详情页，能力不变 */
window.renderPage('tq-case|TNM-20260928-01');
click('tq:ev:file:EV-0001');
ok(lastModal && lastModal.b.indexOf('tq-orig') >= 0 && lastModal.b.indexOf('<img') >= 0, '有原件 → 弹窗内嵌图片预览');
window.renderPage('tq-case|TNM-20260902-01');
click('tq:ev:file:EV-0005');
ok(lastModal && lastModal.b.indexOf('尚未关联报告原件') >= 0, '无原件 → 提示并可补录地址');
setVal('tqf-file', 'https://pacs.example.com/YX-20260822-0071.pdf');
click('tq:ev:filesave:EV-0005');
ok(D.evidenceById('EV-0005').file.indexOf('pacs.example.com') > 0, '保存原件地址生效');
click('tq:ev:file:EV-0005');
ok(lastModal && lastModal.b.indexOf('<iframe') >= 0, 'PDF 原件 → iframe 预览');
click('tq:ev:file:EV-0005');
setVal('tqf-file', 'notaurl');
click('tq:ev:filesave:EV-0005');
ok(lastToast.indexOf('原件地址须为') >= 0, '非法原件地址被拒绝');
/* 已移除的 ev 筛选不再有状态：点击不抛错、不复活页签 */
click('tq:filter:apply:ev');
ok(!TQ.state.evFilter, 'ev 筛选状态已随页签移除');
ok(!TQ.state.page.ev, 'ev 分页状态已随页签移除');
window.renderPage('tq-workbench');

/* ================= 11. 变更闭环（N6 修复→复校→降级） ================= */
section('写操作闭环（N6 自动降级链）');
/* 11.1 修复 L1：补淋巴结数 */
var fix = D.saveRecord('TNM-20261015-01', { lymphNodes: '3' });
ok(fix.ok, 'saveRecord 修正 lymphNodes=3');
ok(!hasCode(D.logicCheck(recOf('TNM-20261015-01')), 'L1'), 'L1 修复后消失');
/* 11.2 系统自动判定（无复校按钮） */
ok(recOf('TNM-20261015-01').status === '校验通过', '修复后系统自动判定为校验通过');
ok(!D.validateRecord && PC.innerHTML.indexOf('tq:validate:') < 0, '不再提供手动复校入口');
/* 11.3 绑定新佐证（N6：依据变更后重新自动校验，无错误级则维持通过） */
var nb = D.bindEvidence({ tnmId: 'TNM-20261015-01', type: '影像', reportNo: 'YX-TEST-0001', reportType: 'CT', uploadAt: '2026-10-10', summary: '' });
ok(nb.ok && nb.ev && nb.ev.summarySource === '系统同步', '绑定新影像佐证成功');
ok(recOf('TNM-20261015-01').status === '校验通过', '绑定后重新校验，无错误级 → 维持校验通过');
/* 11.4 同号重复绑定 → 拒绝 */
var dup = D.bindEvidence({ tnmId: 'TNM-20261015-01', type: '影像', reportNo: 'YX-TEST-0001', reportType: 'CT', uploadAt: '2026-10-10', summary: '' });
ok(!dup.ok, '同 tnmId 同报告号重复绑定被拒绝');
/* 11.6 表单流：绑定影像（Z1，v2 真实入口=详情佐证卡固定分期） */
click('tq:bind:影像:TNM-20261015-01');
ok(lastModal && lastModal.t.indexOf('绑定影像报告') >= 0, '绑定影像弹窗（病例详情就地）');
setVal('tqf-e-tnm', 'TNM-20261015-01'); setVal('tqf-e-no', 'YX-TEST-0002'); setVal('tqf-e-rt', 'MRI');
setVal('tqf-e-at', '2026-10-05'); setVal('tqf-e-sum', '');
click('tq:ev:save:影像');
ok(D.evidences().some(function (e) { return e.reportNo === 'YX-TEST-0002'; }), '影像佐证经表单绑定落库');
/* 11.7 表单流：补录摘要（Z3） */
click('tq:ev:sum:EV-0016');
ok(lastModal && lastModal.t.indexOf('补录佐证材料摘要') >= 0, '补录摘要弹窗');
setVal('tqf-sum-txt', 'CT示右上肺占位2.1cm，未见淋巴结肿大。');
click('tq:ev:sumdo:EV-0016');
var ev16 = D.evidenceById('EV-0016');
ok(ev16.summary.indexOf('右上肺') >= 0 && ev16.summarySource === '人工补录', '摘要补录入库且来源=人工补录（Z3 可追溯）');
/* 11.8 表单流：删除重复佐证（Z7）—— EV-0013 与 EV-0011 同号 */
ok(D.evidencesOf('TNM-20261025-01').length === 3, '重复佐证现场：3 份佐证（含 1 份重复同号）');
click('tq:ev:del:EV-0013');
ok(lastModal && lastModal.t.indexOf('删除佐证链接') >= 0, '删除佐证弹窗');
setVal('tqf-del-reason', '误操作重复上传');
click('tq:ev:del:do:EV-0013');
ok(!D.evidenceById('EV-0013') && D.evidencesOf('TNM-20261025-01').length === 2, '重复佐证删除后剩 2 份有效佐证（Z7）');
ok(D.logs().some(function (l) { return l.action === '删除佐证链接' && l.tnmId === 'TNM-20261025-01'; }), '删除留痕于操作日志');
/* 11.9 需重新审核：系统自动标记 + 通知留痕（无手动按钮） */
ok(!D.markReaudit, '数据层不再提供手动标记接口');
ok(PC.innerHTML.indexOf('tq:reaudit:') < 0, '页面不再有「标记重审」入口');
var r928 = recOf('TNM-20261020-01');
ok(r928.status === '校验通过', '目标记录初始为校验通过');
ok(D.saveRecord('TNM-20261020-01', { tnmCode: 'cT9N0M0' }).ok === true, '上游回写错误编码（模拟 HIS 修正错误）');
ok(recOf('TNM-20261020-01').status === '需重新审核', '编码被改成错误值 → 自动置为需重新审核');
ok(D.logs().some(function (l) { return l.action === '自动标记需重新审核' && l.tnmId === 'TNM-20261020-01' && l.note.indexOf('已通知责任人') >= 0; }), '自动标记写入通知责任人留痕');
D.saveRecord('TNM-20261020-01', { tnmCode: 'cT2bN1M0' });
ok(recOf('TNM-20261020-01').status === '校验通过', '修正后系统自动回到校验通过');
ok(D.syncStatus() === 0, '状态对账对无错误数据无副作用');
/* 11.10 模板：新建（M1-M4） */
click('tq:tpl:add');
ok(lastModal && lastModal.t.indexOf('癌种TNM模板') >= 0, '新建模板弹窗');
setVal('tqf-t-name', '肺癌TNM模板（测试）'); setVal('tqf-t-cancer', '肺'); setVal('tqf-t-ver', '9');
setVal('tqf-t-ajcc', '第8版');
setVal('tqf-t-tr', 'T1|肿瘤≤3cm\nT2|肿瘤>3cm且≤5cm'); setVal('tqf-t-nr', 'N0|无区域淋巴结转移\nN1|同侧肺门淋巴结'); setVal('tqf-t-mr', 'M0|无远处转移');
setVal('tqf-t-desc', '测试模板');
click('tq:tpl:save:add');
var t09 = D.templates().filter(function (t) { return t.name === '肺癌TNM模板（测试）'; })[0];
ok(t09 && t09.id === 'TQT-09' && t09.state === '停用' && t09.tRules.length === 2, '新建模板 TQT-09：默认停用、规则行解析正确（M2-M4）');
/* 11.11 模板校验：规则空/编码前缀错 → 拒绝 */
var badT = D.saveTemplate({ name: '坏模板', cancerType: '肺', version: 1, ajccVersion: '第8版', tRules: [{ code: 'N1', desc: '错前缀' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!badT.ok, 'T 规则段出现 N 编码 → 保存被拒（M2 分段校验）');
/* 11.11b 模板冲突校验：重复码 / 非法码 / 版本撞号 */
var dupCode = D.saveTemplate({ name: '重复码', cancerType: '肺', version: 7, ajccVersion: '第8版', tRules: [{ code: 'T1a', desc: 'a' }, { code: 'T1a', desc: 'b' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!dupCode.ok && dupCode.msg.indexOf('重复') >= 0, '同段重复编码被拒绝');
var badCode = D.saveTemplate({ name: '非法码', cancerType: '肺', version: 7, ajccVersion: '第8版', tRules: [{ code: 'T9', desc: 'a' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!badCode.ok && badCode.msg.indexOf('不合规范') >= 0, '非法 T 编码（T9）被拒绝');
var badN = D.saveTemplate({ name: '非法码2', cancerType: '肺', version: 7, ajccVersion: '第8版', tRules: [{ code: 'T1a', desc: 'a' }], nRules: [{ code: 'N4', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!badN.ok && badN.msg.indexOf('不合规范') >= 0, '非法 N 编码（N4）被拒绝');
var verClash = D.saveTemplate({ name: '版本撞号', cancerType: '肺', version: 2, ajccVersion: '第8版', tRules: [{ code: 'T1a', desc: 'a' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!verClash.ok && verClash.msg.indexOf('v2') >= 0, '同癌种同版本号被拒绝');
var subTpl = D.saveTemplate({ name: '子码模板', cancerType: '肝', version: 5, ajccVersion: '第8版', tRules: [{ code: 'T1a', desc: 'a' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(subTpl.ok && D.templates().filter(function (t) { return t.name === '子码模板'; })[0].tRules[0].code === 'T1a', '规则编码保留原大小写（白名单比对大小写敏感）');
/* 11.11c 启停影响面：启用窄白名单模板 → 受影响记录自动转需重新审核 */
var narrow = D.saveTemplate({ name: '窄白名单模板', cancerType: '肺', version: 6, ajccVersion: '第8版', tRules: [{ code: 'T1b', desc: '仅保留 T1b' }], nRules: [{ code: 'N0', desc: '无区域淋巴结转移' }], mRules: [{ code: 'M0', desc: '无远处转移' }] });
ok(narrow.ok, '窄白名单模板创建成功');
var narrowTpl = D.templates().filter(function (t) { return t.name === '窄白名单模板'; })[0];
var sw = D.toggleTemplate(narrowTpl.id);
ok(sw.ok && sw.impact > 0, '启用窄白名单模板 → 影响历史记录 ' + (sw.impact || 0) + ' 条');
ok(D.records().some(function (r) { return r.cancerType === '肺' && D.comboCheck(r).items.some(function (x) { return x.rule === '白名单' && x.level === '警告'; }); }), '受影响记录被标为不规范编码（白名单警告）');
D.toggleTemplate('TQT-01');
ok(D.templateById('TQT-01').state === '启用' && D.templates().filter(function (t) { return t.name === '窄白名单模板'; })[0].state === '停用', '切回 TQT-01 自动停用窄白名单模板');
/* 11.12 启停（M5）：change 委托 */
changeTq('TQT-09');
ok(D.templateById('TQT-09').state === '启用', 'change 事件启用 TQT-09');
ok(D.templateById('TQT-01').state === '停用', '同癌种旧模板 TQT-01 自动停用（M5 互斥）');
changeTq('TQT-01');
ok(D.templateById('TQT-01').state === '启用' && D.templateById('TQT-09').state === '停用', '切回 TQT-01，恢复种子状态');
/* 11.13 模板详情（M7） */
click('tq:tpl:detail:TQT-02');
ok(lastModal && lastModal.t.indexOf('模板详细配置') >= 0, '模板详情弹窗');
/* 11.14 复制新版本入口已移除（M5 只要求版本启停与过渡，建新版走「+ 新建模板」手填版本号） */
ok(!D.copyTemplate, '数据层不再暴露 copyTemplate');
var tplCnt = D.templates().length;
click('tq:tpl:copy:TQT-03');
ok(D.templates().length === tplCnt, '复制新版本入口已删，点击不再生成模板');
ok(PC.innerHTML.indexOf('复制新版本') < 0 && PC.innerHTML.indexOf('复制来源') < 0, '模板列表/详情不再出现复制相关入口与字段');
/* 11.15 白名单闸生效依赖启用模板：把 TQT-09 切停再校验一条 */
ok(D.templateEnabledOf('肺').id === 'TQT-01', '当前肺启用模板为 TQT-01');

/* ================= 12. 重置演示数据 ================= */
section('重置演示数据');
click('tq:reset');
ok(D.records().length === 14 && D.evidences().length === 18 && D.templates().length === 8, '重置后恢复 14/18/8 种子');
ok(recOf('TNM-20260928-01').status === '待质控' && recOf('TNM-20260928-01').responsible === '', '重置后干净记录回到待质控、责任人清空');
ok(recOf('TNM-20261015-01').lymphNodes === '' && recOf('TNM-20261015-01').status === '需重新审核', '重置后 L1 埋点数据复原');
ok(TQ.state.tab === 'TNM分期主记录' && TQ.state.filter.qc === '全部', '重置后状态复位');

/* ================= 13. 收尾 ================= */
console.log('\n结果：' + PASS + ' 通过 / ' + FAIL + ' 失败');
if (FAIL === 0) { console.log('ALL PASS'); process.exit(0); }
process.exit(1);
