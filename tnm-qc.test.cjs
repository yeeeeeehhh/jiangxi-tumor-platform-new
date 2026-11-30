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

/* ================= 8. 批量操作（变更前基准） ================= */
section('批量操作（N1/N5/N2 工具栏数据面）');
var bl = D.batchLogicCheck();
ok(bl.errCount === 3 && bl.total === 14, '批量逻辑校验：错误 3 条（L1×2+L2×1），实际 ' + bl.errCount + '/' + bl.total);
var bc = D.batchComboCheck();
ok(bc.invalid === 2, '批量组合码校验：无效 2 条（T7/缺M）');
var sb = D.scoreBatch();
ok(sb.rows.length === 14 && sb.avg > 0, '批量评分 14 条，均分 ' + sb.avg);
var rep = D.tplLogReport();
ok(rep.length >= 8 && rep.some(function (x) { return x.templateId === 'TQT-01'; }), '模板执行日志报表 ≥8 行且含 TQT-01');

/* ================= 9. 导出行构造器（N4/Z8/M8 数据面） ================= */
section('导出行构造器（N4/Z8/M8）');
var pr = D.pendingRows();
ok(pr.length === 12 && pr[0].length === 15, '待质控导出：12 行 × 15 列，实际 ' + pr.length + '×' + (pr[0] || []).length);
var er = D.evidenceRows();
ok(er.length === 18 && er[0].length === 12, '佐证索引导出：18 行 × 12 列');
var tr = D.templateRows();
ok(tr.length === 8 && tr[0].length === 16, '模板清单导出：8 行 × 16 列');
var st = D.stats();
ok(st.total === 14 && st.wait === 9 && st.reaudit === 3 && st.passed === 2, 'stats：14/9/3/2 状态分布');
ok(st.evTotal === 18 && st.evOutWindow === 2 && st.evNoSummary === 1 && st.evMissing === 3, 'stats：佐证 18/超窗2/缺摘要1/缺佐证3');
ok(st.tplTotal === 8 && st.tplOn === 6, 'stats：模板 8 个 / 启用 6');

/* ================= 10. 渲染冒烟（变更前） ================= */
section('渲染冒烟');
PC.innerHTML = '';
window.renderPage('tq-workbench');
var html = PC.innerHTML;
ok(html.indexOf('TNM分期质控') >= 0, '工作台标题');
ok(html.indexOf('一致性校验') >= 0 && html.indexOf('组合码校验') >= 0 && html.indexOf('批量质量评分') >= 0 && html.indexOf('导出待质控数据') >= 0, '工作台工具栏·核心四按钮');
ok(html.indexOf('时间合理性校验') >= 0 && html.indexOf('缺失预警') >= 0 && html.indexOf('导出佐证索引') >= 0, '工作台工具栏·佐证跨病例三按钮（Z4/Z5/Z8）');
ok(html.indexOf('[kpi:') < 0, '工作台不恢复已撤销的KPI卡片');
ok(html.indexOf('data-qc="tq:missing"') >= 0 && html.indexOf('data-qc="tq:check:time"') >= 0 && html.indexOf('data-qc="tq:nosum"') >= 0, '工作台佐证清单按钮保留（Z5/Z4/Z3）');
ok(html.indexOf('分期ID') >= 0 && html.indexOf('患者ID') >= 0 && html.indexOf('TNM组合码') >= 0, '工作台表格表头');
ok(html.indexOf('TNM-20260928-01') >= 0, '工作台数据行渲染');
ok(html.indexOf('分期佐证材料索引') < 0, '佐证材料已无独立页签（病例中心架构）');
/* 切模板页签 */
click('tq:tab:TNM分期模板配置');
html = PC.innerHTML;
ok(html.indexOf('新建模板') >= 0 && html.indexOf('执行日志') >= 0 && html.indexOf('导出配置清单') >= 0, '模板页签工具栏');
ok(html.indexOf('TQT-01') >= 0 && html.indexOf('TQT-07') >= 0, '模板页签数据行');
/* 详情页聚合卡 */
window.renderPage('tq-case|TNM-20261015-01');
html = PC.innerHTML;
ok(html.indexOf('TNM-20260928-01') < 0 && html.indexOf('复校并更新状态') >= 0 && html.indexOf('标记需重新审核') >= 0, '详情页操作按钮');
ok(html.indexOf('评分构成明细') >= 0 || html.indexOf('[score:') >= 0, '详情页评分卡');
ok(html.indexOf('校验问题清单') >= 0, '详情页问题清单卡');
ok(html.indexOf('全部佐证材料') >= 0, '详情页佐证卡');
ok(html.indexOf('tq:ev:view:') >= 0, '详情页佐证每份可查看（Z6）');
ok(html.indexOf('绑定影像报告') >= 0 && html.indexOf('绑定病理报告') >= 0, '详情页佐证卡绑定按钮（Z1/Z2 就地）');
ok(html.indexOf('分期判定规则参照') >= 0, '详情页模板规则卡');
ok(html.indexOf('操作日志') >= 0, '详情页操作日志卡');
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
click('tq:kpi:qc:需重新审核');
ok(TQ.state.filter.qc === '需重新审核' && TQ.state.tab === 'TNM分期主记录', 'KPI 点击 → 状态筛选');
html = PC.innerHTML;
ok(html.indexOf('TNM-20261015-01') >= 0, '需重新审核列表含 TNM-20261015-01');
click('tq:filter:reset:rec');
/* 工具栏弹窗 */
click('tq:check:logic');
ok(lastModal && lastModal.t.indexOf('N1') >= 0, '逻辑一致性校验弹窗（N1）');
click('tq:check:combo');
ok(lastModal && lastModal.t.indexOf('N5') >= 0, '组合码校验弹窗（N5）');
click('tq:check:time');
ok(lastModal && lastModal.t.indexOf('Z4') >= 0, '时间合理性校验弹窗（Z4）');
click('tq:missing');
ok(lastModal && lastModal.t.indexOf('Z5') >= 0, '缺失预警弹窗（Z5）');
click('tq:kpi:invalid');
ok(lastModal && lastModal.t.indexOf('N5') >= 0, '无效组合码 KPI → 弹窗');
click('tq:kpi:outwin');
ok(lastModal && lastModal.t.indexOf('Z4') >= 0, 'KPI 时间超窗 → Z4 弹窗（不切页签）');
click('tq:kpi:nosum');
ok(lastModal && lastModal.t.indexOf('Z3') >= 0, 'KPI 摘要缺失 → Z3 弹窗（不切页签）');
click('tq:kpi:miss');
ok(lastModal && lastModal.t.indexOf('Z5') >= 0, 'KPI 缺佐证病例 → Z5 弹窗（不切页签）');
click('tq:tpl:logs');
ok(lastModal && lastModal.t.indexOf('M6') >= 0, '模板执行日志弹窗（M6）');
click('tq:score:all');
ok(lastToast.indexOf('批量质量评分完成') >= 0, '批量评分 toast');
/* 三个导出 */
click('tq:export:pending');
ok(lastToast.indexOf('导出待质控TNM分期数据') >= 0, '导出待质控（N4）toast');
click('tq:export:ev');
ok(lastToast.indexOf('佐证材料索引清单') >= 0, '导出佐证索引（Z8）toast · 工作台直达');
click('tq:export:tpl');
ok(lastToast.indexOf('TNM模板配置清单') >= 0, '导出模板清单（M8）toast');
/* 详情导出报告 */
click('tq:detail:export:TNM-20260928-01');
ok(lastToast.indexOf('TNM质控报告') >= 0, '导出病例质控报告 toast');
/* 路由透传：非本模块 id 走 baseRender */
baseCalls = [];
window.renderPage('workbench');
ok(baseCalls.indexOf('workbench') >= 0, '非 tq 路由透传 baseRender');
window.renderPage('tq-workbench');
ok(baseCalls.indexOf('tq-workbench') < 0, 'tq-workbench 不透传（本模块接管）');

/* ================= 11. 变更闭环（N6 修复→复校→降级） ================= */
section('写操作闭环（N6 自动降级链）');
/* 11.1 修复 L1：补淋巴结数 */
var fix = D.saveRecord('TNM-20261015-01', { lymphNodes: '3' });
ok(fix.ok, 'saveRecord 修正 lymphNodes=3');
ok(!hasCode(D.logicCheck(recOf('TNM-20261015-01')), 'L1'), 'L1 修复后消失');
/* 11.2 复校 → 校验通过 */
var v1 = D.validateRecord('TNM-20261015-01');
ok(v1.ok && recOf('TNM-20261015-01').status === '校验通过', '复校无错误级 → 状态更新为校验通过');
/* 11.3 绑定新佐证 → 自动降级（N6 自动化） */
var nb = D.bindEvidence({ tnmId: 'TNM-20261015-01', type: '影像', reportNo: 'YX-TEST-0001', reportType: 'CT', uploadAt: '2026-10-10', summary: '' });
ok(nb.ok && nb.ev && nb.ev.summarySource === '系统同步', '绑定新影像佐证成功');
ok(recOf('TNM-20261015-01').status === '需重新审核', '写操作后自动降级为需重新审核（N6）');
/* 11.4 同号重复绑定 → 拒绝 */
var dup = D.bindEvidence({ tnmId: 'TNM-20261015-01', type: '影像', reportNo: 'YX-TEST-0001', reportType: 'CT', uploadAt: '2026-10-10', summary: '' });
ok(!dup.ok, '同 tnmId 同报告号重复绑定被拒绝');
/* 11.5 表单流：修正记录弹窗 → 保存 */
click('tq:detail:TNM-20261015-01');
click('tq:rec:edit:TNM-20261015-01');
ok(lastModal && lastModal.t.indexOf('修正TNM分期记录') >= 0, '修正记录弹窗打开');
setVal('tqf-r-cancer', '乳腺'); setVal('tqf-r-code', 'pT2N1M0'); setVal('tqf-r-ajcc', '第8版');
setVal('tqf-r-basis', '影像+病理'); setVal('tqf-r-lymph', '3'); setVal('tqf-r-meta', '');
setVal('tqf-r-diag', '2026-10-02'); setVal('tqf-r-assess', '2026-10-15'); setVal('tqf-r-asser', '张医生');
click('tq:rec:save:TNM-20261015-01');
/* 11.6 表单流：绑定影像（Z1，v2 真实入口=详情佐证卡固定分期） */
click('tq:bind:影像:TNM-20261015-01');
ok(lastModal && lastModal.t.indexOf('Z1') >= 0, '绑定影像弹窗（Z1 · 病例详情就地）');
setVal('tqf-e-tnm', 'TNM-20261015-01'); setVal('tqf-e-no', 'YX-TEST-0002'); setVal('tqf-e-rt', 'MRI');
setVal('tqf-e-at', '2026-10-05'); setVal('tqf-e-sum', '');
click('tq:ev:save:影像');
ok(D.evidences().some(function (e) { return e.reportNo === 'YX-TEST-0002'; }), '影像佐证经表单绑定落库');
/* 11.7 表单流：补录摘要（Z3） */
click('tq:ev:sum:EV-0016');
ok(lastModal && lastModal.t.indexOf('Z3') >= 0, '补录摘要弹窗（Z3）');
setVal('tqf-sum-txt', 'CT示右上肺占位2.1cm，未见淋巴结肿大。');
click('tq:ev:sumdo:EV-0016');
var ev16 = D.evidenceById('EV-0016');
ok(ev16.summary.indexOf('右上肺') >= 0 && ev16.summarySource === '人工补录', '摘要补录入库且来源=人工补录（Z3 可追溯）');
/* 11.8 表单流：删除重复佐证（Z7）—— EV-0013 与 EV-0011 同号 */
ok(D.evidencesOf('TNM-20261025-01').length === 3, '重复佐证现场：3 份佐证（含 1 份重复同号）');
click('tq:ev:del:EV-0013');
ok(lastModal && lastModal.t.indexOf('Z7') >= 0, '删除佐证弹窗（Z7）');
setVal('tqf-del-reason', '误操作重复上传');
click('tq:ev:del:do:EV-0013');
ok(!D.evidenceById('EV-0013') && D.evidencesOf('TNM-20261025-01').length === 2, '重复佐证删除后剩 2 份有效佐证（Z7）');
ok(D.logs().some(function (l) { return l.action === '删除佐证链接' && l.tnmId === 'TNM-20261025-01'; }), '删除留痕于操作日志');
/* 11.9 标记重审（N6 人工） */
click('tq:reaudit:TNM-20260928-01');
ok(lastModal && lastModal.t.indexOf('N6') >= 0, '标记重审弹窗（N6）');
setVal('tqf-rr-who', '测试主任'); setVal('tqf-rr-reason', '分期依据变更'); setVal('tqf-rr-note', '影像复核');
click('tq:reaudit:do:TNM-20260928-01');
var rr928 = recOf('TNM-20260928-01');
ok(rr928.status === '需重新审核' && rr928.responsible === '测试主任', '标记重审生效且责任人入档');
/* 11.10 模板：新建（M1-M4） */
click('tq:tpl:add');
ok(lastModal && lastModal.t.indexOf('M1') >= 0, '新建模板弹窗（M1）');
setVal('tqf-t-name', '肺癌TNM模板（测试）'); setVal('tqf-t-cancer', '肺'); setVal('tqf-t-ver', '9');
setVal('tqf-t-ajcc', '第8版'); setVal('tqf-t-win', '21');
setVal('tqf-t-tr', 'T1|肿瘤≤3cm\nT2|肿瘤>3cm且≤5cm'); setVal('tqf-t-nr', 'N0|无区域淋巴结转移\nN1|同侧肺门淋巴结'); setVal('tqf-t-mr', 'M0|无远处转移');
setVal('tqf-t-desc', '测试模板');
click('tq:tpl:save:add');
var t09 = D.templates().filter(function (t) { return t.name === '肺癌TNM模板（测试）'; })[0];
ok(t09 && t09.id === 'TQT-09' && t09.state === '停用' && t09.tRules.length === 2, '新建模板 TQT-09：默认停用、规则行解析正确（M2-M4）');
/* 11.11 模板校验：规则空/编码前缀错 → 拒绝 */
var badT = D.saveTemplate({ name: '坏模板', cancerType: '肺', version: 1, ajccVersion: '第8版', evidenceWindowDays: 30, tRules: [{ code: 'N1', desc: '错前缀' }], nRules: [{ code: 'N0', desc: 'x' }], mRules: [{ code: 'M0', desc: 'x' }] });
ok(!badT.ok, 'T 规则段出现 N 编码 → 保存被拒（M2 分段校验）');
/* 11.12 启停（M5）：change 委托 */
changeTq('TQT-09');
ok(D.templateById('TQT-09').state === '启用', 'change 事件启用 TQT-09');
ok(D.templateById('TQT-01').state === '停用', '同癌种旧模板 TQT-01 自动停用（M5 互斥）');
changeTq('TQT-01');
ok(D.templateById('TQT-01').state === '启用' && D.templateById('TQT-09').state === '停用', '切回 TQT-01，恢复种子状态');
/* 11.13 模板详情（M7） */
click('tq:tpl:detail:TQT-02');
ok(lastModal && lastModal.t.indexOf('M7') >= 0, '模板详情弹窗（M7）');
/* 11.14 复制新版本（M5 辅助） */
click('tq:tpl:copy:TQT-03');
ok(D.templates().some(function (t) { return t.fromId === 'TQT-03' && t.state === '停用'; }), '复制模板：版本+1 默认停用');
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
