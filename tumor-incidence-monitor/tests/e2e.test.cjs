const TumorModel = require('../src/model.js');
const TumorUI = require('../src/ui.js');
const assert = require('assert');

let ASSERTIONS = 0;
let CUR = 'SETUP';
function ok(cond, msg) { ASSERTIONS++; assert.ok(cond, `[${CUR}] ${msg}`); }
function eq(a, b, msg) { ASSERTIONS++; assert.strictEqual(a, b, `[${CUR}] ${msg}`); }

function mkStorage() {
  const m = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); }
  };
}
function fresh(storage) { return TumorModel.load(storage || mkStorage()); }
function d(state, action, payload) {
  const r = TumorUI.dispatch(state, action, payload);
  ok(r && typeof r === 'object', `dispatch(${action}) 返回对象`);
  return r;
}
function dlOf(r, state) {
  return (r && r.download) || (r && r.state && r.state.ui && r.state.ui.download) || (state && state.ui && state.ui.download);
}
function anyEvent(state) {
  if (!state.data.events.length) TumorModel.scan(state);
  ok(state.data.events.length > 0, 'load/scan 后应存在至少一条预警事件');
  return state.data.events[0];
}
function addCube(state, payload) {
  const fn = TumorModel.configureCube || TumorModel.saveCube;
  ok(typeof fn === 'function', '应存在立方体配置 API configureCube/saveCube');
  return fn(state, payload);
}
const TABLES = ['intake', 'cubes', 'views', 'rules', 'events', 'tickets'];
function idsOf(state, table) {
  const key = TumorModel.TABLES[table].key;
  return state.data[table].map(r => r[key]);
}

// ── §5.1 十二步端到端主线（单个 state 累积写入） ────────────────────────────
const storage = mkStorage();
const s = fresh(storage);

step(1, '创建接入任务（R-01）', () => {
  d(s, 'nav', { page: 'P1' });
  d(s, 'newIntake');
  const r = d(s, 'submit', { 接入ID: 'IN-E2E', 病例ID: 'C-E2E', 上报机构编码: 'ORG-E2E', 上报时间: '2026-02-01', 数据版本号: 'v1' });
  ok(r.ok !== false, '创建提交成功');
  ok(TumorModel.query(s, 'intake', { 接入ID: 'IN-E2E' }).length === 1, '任务落库');
  const rec = TumorModel.query(s, 'intake', { 接入ID: 'IN-E2E' })[0];
  ['接入ID', '病例ID', '上报机构编码', '上报时间', '数据版本号'].forEach(k => ok(k in rec, `字段 ${k} 存在`));
  ok(TumorUI.render(s).includes('IN-E2E'), '列表展示新任务');
});

step(2, '按接入ID／病例ID／上报机构查询（R-04）', () => {
  ok(TumorModel.query(s, 'intake', { 接入ID: 'IN-E2E' }).length === 1, '按接入ID 命中');
  ok(TumorModel.query(s, 'intake', { 病例ID: 'C-E2E' }).length === 1, '按病例ID 命中');
  ok(TumorModel.query(s, 'intake', { 上报机构编码: 'ORG-E2E' }).length === 1, '按上报机构命中');
  d(s, 'filter', { table: 'intake', field: '病例ID', value: 'C-002' });
  ok(TumorModel.query(s, 'intake', { 接入ID: 'IN-002', 病例ID: 'C-002', 上报机构编码: 'ORG-002' }).length === 1, '组合筛选结果集一致');
  ok(TumorUI.render(s).includes('IN-002'), '当前筛选下展示命中记录');
  d(s, 'filter', { table: 'intake', field: '病例ID', value: '' });
});

step(3, '查看错误日志／同步状态／最后处理时间（R-05）', () => {
  d(s, 'logIntake', { 接入ID: 'IN-002' });
  const h = TumorUI.render(s);
  ['错误日志', '同步状态', '最后处理时间', '字段缺失'].forEach(k => ok(h.includes(k), `日志抽屉含 ${k}`));
  const lg = TumorModel.intakeLog(s, 'IN-002');
  ok(lg && '错误日志' in lg && '同步状态' in lg && '最后处理时间' in lg, 'intakeLog 返回三项');
  d(s, 'closeDrawer');
});

step(4, '修改上报时间／数据版本号／同步状态（R-02）；删除任务（R-03）', () => {
  d(s, 'editIntake', { 接入ID: 'IN-002' });
  const r = d(s, 'submit', { 接入ID: 'IN-002', 病例ID: 'C-002', 上报机构编码: 'ORG-002', 上报时间: '2026-03-03', 数据版本号: 'v9', 同步状态: '成功', 错误日志: '字段缺失', 最后处理时间: '2026-01-11 10:30' });
  ok(r.ok !== false, '编辑提交成功');
  const rec = TumorModel.get(s, 'intake', 'IN-002');
  ok(rec.上报时间 === '2026-03-03' && rec.数据版本号 === 'v9' && rec.同步状态 === '成功', '三个字段修改生效');
  d(s, 'deleteIntake', { 接入ID: 'IN-001' });
  ok(TumorUI.render(s).includes('删除接入任务'), '二次确认抽屉');
  const del = d(s, 'confirmDelete');
  ok(del.ok !== false, '确认删除成功');
  ok(TumorModel.query(s, 'intake', { 接入ID: 'IN-001' }).length === 0, '删除后不再出现在查询结果');
});

step(5, '配置立方体（R-06）／查询（R-07）／导出快照（R-08）', () => {
  d(s, 'nav', { page: 'P2' });
  d(s, 'newCube');
  const before = TumorModel.query(s, 'cubes', {}).length;
  const r = d(s, 'submit', { 指标ID: 'M-E2E', 统计维度组合: '时间=2099Q4|地区=赣州市|癌种=肺', 新发病例数: 50, 辖区人口数: 100000, 发病率: 0.0005 });
  ok(r.ok !== false, '立方体配置提交成功');
  ok(TumorModel.query(s, 'cubes', {}).length > before, '立方体数量相对增加');
  ok(TumorModel.query(s, 'cubes', { 指标ID: 'M-E2E' }).length === 1, '按指标ID 筛选生效');
  ok(TumorModel.query(s, 'cubes', { 统计维度组合: '赣州市' }).length >= 1, '按维度组合筛选生效');
  d(s, 'filter', { table: 'cubes', field: '指标ID', value: 'M-E2E' });
  const ex = d(s, 'exportCube');
  const dl = dlOf(ex, s);
  ok(!!dl && typeof dl.content === 'string', '导出产出 download');
  const exportContent = String(dl.content);
  ok(exportContent.charCodeAt(0) === 0xFEFF, 'download.content 以 BOM 开头');
  ok(exportContent.includes('M-E2E'), '导出内容含当前筛选行');
  ok(!exportContent.includes('M-001'), '导出内容不含未选中筛选行');
  d(s, 'filter', { table: 'cubes', field: '指标ID', value: '' });
});

step(6, '创建视图（R-09）／查询（R-12）／编辑（R-10）／删除（R-11）', () => {
  d(s, 'nav', { page: 'P3' });
  d(s, 'newView');
  const r = d(s, 'submit', { 视图ID: 'V-E2E', 图表类型: '柱状图', 维度组合: '时间|癌种', 时间范围: '2025Q4-2026Q1', 是否公开: '不公开' });
  ok(r.ok !== false, '创建视图提交成功');
  ok(TumorModel.query(s, 'views', { 视图ID: 'V-E2E' }).length === 1, '按视图ID 筛选生效');
  ok(TumorModel.query(s, 'views', { 图表类型: '柱状图' }).length >= 1, '按图表类型筛选生效');
  d(s, 'editView', { 视图ID: 'V-001' });
  const er = d(s, 'submit', { 视图ID: 'V-001', 图表类型: '折线图', 维度组合: '时间|地区|癌种', 时间范围: '2025Q4-2026Q1', 是否公开: '公开' });
  ok(er.ok !== false, '编辑配置提交成功');
  ok(TumorModel.get(s, 'views', 'V-001').维度组合 === '时间|地区|癌种', '编辑生效');
  d(s, 'deleteView', { 视图ID: 'V-002' });
  ok(TumorUI.render(s).includes('删除视图'), '删除确认抽屉');
  const dr = d(s, 'confirmDelete');
  ok(dr.ok !== false, '确认删除视图成功');
  ok(TumorModel.query(s, 'views', { 视图ID: 'V-002' }).length === 0, '删除后不再出现在 R-12 查询结果');
});

step(7, '折线/柱状图 + 交互式筛选（R-14）；手动缓存刷新（R-13）', () => {
  d(s, 'selectView', { 视图ID: 'V-001' });
  ok(/<polyline\b/.test(TumorUI.render(s)), '折线图渲染 polyline');
  d(s, 'selectView', { 视图ID: 'V-E2E' });
  ok(/<rect\b/.test(TumorUI.render(s)), '柱状图渲染 rect');
  const all = TumorModel.chartData(s, 'V-E2E', '');
  const filtered = TumorModel.chartData(s, 'V-E2E', '九江市');
  ok(Array.isArray(all) && all.length >= 1, 'chartData 返回数据点');
  ok(filtered.length <= all.length, '筛选后数据点相对不增');
  ok(JSON.stringify(filtered) !== JSON.stringify(all), '交互式筛选改变结果');
  const keysBefore = JSON.stringify(Object.keys(s.ui).sort());
  const rr = TumorModel.refreshView(s, 'V-001');
  ok(rr && rr.ok === true, 'refreshView 返回 ok');
  ok(Array.isArray(rr.data), 'refreshView 按当前立方体重算 chartData');
  eq(JSON.stringify(Object.keys(s.ui).sort()), keysBefore, 'refreshView 不新增任何字段');
  d(s, 'selectView', { 视图ID: 'V-001' });
  const rf = d(s, 'refreshView', { 视图ID: 'V-001' });
  ok(rf.ok !== false, '手动触发缓存刷新动作可用');
});

step(8, '自动扫描机制（G-02，非功能点）', () => {
  const before = s.data.events.length;
  const res = TumorModel.scan(s);
  ok(res && Array.isArray(res.created), 'scan 返回 {created, skipped}');
  ok(before >= 1, 'load 已由启用态规则产生事件');
  eq(s.data.events.length, before, '重复 scan 幂等，事件总数不增长');
  ok(!TumorUI.ACTIONS.includes('scan'), 'scan 不得暴露为 UI action');
});

step(9, '创建规则（R-15）／编辑阈值·基准周期（R-16）／启用停用（R-17）／查询（R-18）', () => {
  d(s, 'nav', { page: 'P4' });
  d(s, 'newRule');
  const r = d(s, 'submit', { 规则ID: 'RU-E2E', 规则名称: '赣州市肺癌波动', 监测对象: '赣州市', 基准周期: '2099Q4', 波动阈值: 999, 预警等级: '低' });
  ok(r.ok !== false, '创建规则提交成功');
  ok(TumorModel.query(s, 'rules', { 规则ID: 'RU-E2E' }).length === 1, '规则保存');
  d(s, 'editRule', { 规则ID: 'RU-001' });
  const er = d(s, 'submit', { 规则ID: 'RU-001', 规则名称: '南昌市肺癌发病波动', 监测对象: '南昌市', 基准周期: '2025Q4', 波动阈值: 40, 预警等级: '高', 启用状态: '启用' });
  ok(er.ok !== false, '编辑规则提交成功');
  ok(Number(TumorModel.get(s, 'rules', 'RU-001').波动阈值) === 40, '阈值修改生效');
  const b = TumorModel.get(s, 'rules', 'RU-002').启用状态;
  d(s, 'toggleRule', { 规则ID: 'RU-002' });
  const a = TumorModel.get(s, 'rules', 'RU-002').启用状态;
  ok(a !== b && ['启用', '停用'].includes(a), '启用/停用可切换');
  ok(TumorModel.query(s, 'rules', { 规则名称: '九江市' }).length >= 1, '按规则名称筛选生效');
  ok(TumorModel.query(s, 'rules', { 监测对象: '南昌市' }).length >= 1, '按监测对象筛选生效');
});

step(10, '按触发时间／规则ID／状态查询事件（R-19）；详情五项（R-20）', () => {
  d(s, 'nav', { page: 'P5' });
  const ev = anyEvent(s);
  ok(TumorModel.query(s, 'events', { 规则ID: ev.规则ID }).length >= 1, '按规则ID 筛选生效');
  ok(TumorModel.query(s, 'events', { 状态: '待核查' }).length >= 1, '按状态筛选生效');
  ok(TumorModel.query(s, 'events', { 触发时间: String(ev.触发时间).slice(0, 10) }).length >= 1, '按触发时间筛选生效');
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  const h = TumorUI.render(s);
  ['实际值', '基准值', '偏差百分比', '关联维度', '预警状态'].forEach(k => ok(h.includes(k), `详情含 ${k}`));
  ok(TumorModel.eventDetail(s, ev.事件ID), 'eventDetail 返回该事件');
});

step(11, '创建工单（R-21）／编辑处理结果·备注（R-22）／关闭并填关闭时间（R-23）', () => {
  const ev = anyEvent(s);
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  d(s, 'newTicket', { 事件ID: ev.事件ID });
  const n0 = s.data.tickets.length;
  const cr = d(s, 'submit', { 核查人: '核查员E', 处理结果摘要: '初核完成' });
  ok(cr.ok !== false, '创建工单提交成功');
  ok(s.data.tickets.length > n0, '工单数量相对增加');
  const t = s.data.tickets[s.data.tickets.length - 1];
  ok(t.eventId === ev.事件ID, '工单与事件关联');
  d(s, 'editTicket', { 工单ID: t.工单ID });
  const er = d(s, 'submit', { 工单ID: t.工单ID, eventId: t.eventId, 核查人: '核查员E', 处理结果摘要: '复核完成', 备注: '已电话确认', 关闭时间: '', 关闭状态: '未关闭' });
  ok(er.ok !== false, '编辑工单提交成功');
  ok(TumorModel.get(s, 'tickets', t.工单ID).备注 === '已电话确认', '备注可改');
  d(s, 'closeTicket', { 工单ID: t.工单ID });
  const clr = d(s, 'submit', { 关闭时间: '2026-02-02 09:00' });
  ok(clr.ok !== false, '关闭工单提交成功');
  const t2 = TumorModel.get(s, 'tickets', t.工单ID);
  eq(t2.关闭状态, '已关闭', "关闭状态='已关闭'");
  ok(String(t2.关闭时间 || '').length > 0, '关闭时间被记录');
});

step(12, '导出事件及工单（R-24）；生成综合报告（R-25）', () => {
  const ticket = s.data.tickets[s.data.tickets.length - 1];
  const ex = d(s, 'exportEventsTickets');
  const dl = dlOf(ex, s);
  ok(!!dl && typeof dl.content === 'string', '导出产出 download');
  const exportContent = String(dl.content);
  ok(exportContent.charCodeAt(0) === 0xFEFF, 'download.content 以 BOM 开头');
  ok(exportContent.includes(ticket.工单ID) || exportContent.includes(ticket.处理结果摘要), '导出内容含该工单');
  const rp = d(s, 'buildReport');
  const rdl = dlOf(rp, s);
  const reportContent = String(rdl && rdl.content || '');
  ['预警数量', '趋势', '处理率'].forEach(k => ok(reportContent.includes(k), `报告含 ${k}`));
  ok(!reportContent.includes('http://') && !reportContent.includes('https://'), '报告不含外部链接');
  const metrics = TumorModel.buildReport(s, s.ui.filters.events).metrics;
  ok(Number(metrics.处理率) > 0 || parseFloat(metrics.处理率) > 0, '关闭工单后处理率 > 0');
});

// ── 三条链路 ─────────────────────────────────────────────────────────────
CUR = 'CHAIN-1 编辑阈值→重扫→事件变化';
{
  const c1 = fresh();
  const ru = TumorModel.get(c1, 'rules', 'RU-002');
  ok(ru && Number(ru.波动阈值) === 50, 'RU-002 初始阈值 50');
  ok(!c1.data.events.some(e => e.规则ID === 'RU-002'), '初始无 RU-002 事件');
  const before = c1.data.events.filter(e => e.规则ID === 'RU-002').length;
  const er = TumorModel.editRule(c1, 'RU-002', { 规则ID: 'RU-002', 规则名称: ru.规则名称, 监测对象: ru.监测对象, 基准周期: ru.基准周期, 波动阈值: 5, 预警等级: ru.预警等级, 启用状态: ru.启用状态 });
  ok(er && er.ok !== false, '编辑阈值 50→5 成功');
  ok(Number(TumorModel.get(c1, 'rules', 'RU-002').波动阈值) === 5, '阈值修改生效');
  TumorModel.scan(c1);
  const after = c1.data.events.filter(e => e.规则ID === 'RU-002').length;
  ok(after > before, '出现 规则ID=RU-002 的新事件');
  ok(c1.data.events.some(e => e.规则ID === 'RU-002' && e.关联维度.includes('2026Q1')), '事件关联维度为当期立方体');
}

CUR = 'CHAIN-2 停用后不再产生新事件';
{
  const c2 = fresh();
  const beforeIds = c2.data.events.filter(e => e.规则ID === 'RU-001').map(e => e.事件ID);
  ok(beforeIds.length >= 1, '已有 RU-001 事件');
  const tg = TumorModel.toggleRule(c2, 'RU-001');
  ok(tg && tg.ok !== false, '停用 RU-001 成功');
  eq(TumorModel.get(c2, 'rules', 'RU-001').启用状态, '停用', 'RU-001 处于停用态');
  const ar = addCube(c2, { 指标ID: 'M-C2', 统计维度组合: '时间=2026Q2|地区=南昌市|癌种=肺', 新发病例数: 300, 辖区人口数: 100000, 发病率: 0.003 });
  ok(ar && ar.ok !== false, '新增立方体成功');
  ok(TumorModel.query(c2, 'cubes', { 指标ID: 'M-C2' }).length === 1, '新立方体已入库');
  TumorModel.scan(c2);
  const afterIds = c2.data.events.filter(e => e.规则ID === 'RU-001').map(e => e.事件ID);
  eq(afterIds.length, beforeIds.length, '停用后无 RU-001 新事件');
  ok(beforeIds.every(id => afterIds.includes(id)), '已有事件仍在');
}

CUR = 'CHAIN-3 事件→工单→导出/报告';
{
  const c3 = fresh();
  d(c3, 'nav', { page: 'P5' });
  const ev = anyEvent(c3);
  d(c3, 'selectEvent', { 事件ID: ev.事件ID });
  d(c3, 'newTicket', { 事件ID: ev.事件ID });
  const r1 = d(c3, 'submit', { 核查人: '核查员C', 处理结果摘要: '初核' });
  ok(r1.ok !== false, 'newTicket 提交成功');
  const t = c3.data.tickets[c3.data.tickets.length - 1];
  ok(!!t && t.eventId === ev.事件ID, '工单关联事件');
  d(c3, 'editTicket', { 工单ID: t.工单ID });
  const r2 = d(c3, 'submit', { 工单ID: t.工单ID, eventId: t.eventId, 核查人: '核查员C', 处理结果摘要: '复核完成', 备注: '已归档', 关闭时间: '', 关闭状态: '未关闭' });
  ok(r2.ok !== false, 'editTicket 提交成功');
  d(c3, 'closeTicket', { 工单ID: t.工单ID });
  const r3 = d(c3, 'submit', { 关闭时间: '2026-02-02 09:00' });
  ok(r3.ok !== false, 'closeTicket 提交成功');
  eq(TumorModel.get(c3, 'tickets', t.工单ID).关闭状态, '已关闭', '工单已关闭');
  const ex = d(c3, 'exportEventsTickets');
  const exportContent = String(dlOf(ex, c3).content);
  ok(exportContent.includes(t.工单ID) || exportContent.includes('复核完成') || exportContent.includes('核查员C'), '导出内容含该工单');
  const rp = d(c3, 'buildReport');
  const reportContent = String(dlOf(rp, c3).content);
  ['预警数量', '趋势', '处理率'].forEach(k => ok(reportContent.includes(k), `报告含 ${k}`));
  const metrics = TumorModel.buildReport(c3, c3.ui.filters.events).metrics;
  ok(Number(metrics.处理率) > 0 || parseFloat(metrics.处理率) > 0, 'metrics.处理率 > 0');
}

// ── 刷新持久化 ───────────────────────────────────────────────────────────
CUR = 'PERSIST 刷新持久化';
{
  TumorModel.scan(s);
  const evBefore = s.data.events.length;
  const idsBefore = {};
  TABLES.forEach(t => { idsBefore[t] = idsOf(s, t); });
  const pr = TumorModel.persist(s, storage);
  ok(pr && pr.ok !== false, 'persist 成功');
  ok(typeof storage.getItem(TumorModel.STORAGE_KEY) === 'string' && storage.getItem(TumorModel.STORAGE_KEY).length > 0, 'storage 已写入');
  const s2 = fresh(storage);
  ok(s2 !== s, '新 load 返回独立 state');
  TABLES.forEach(t => {
    ok(TumorModel.TABLES[t] && Array.isArray(s2.data[t]), `${t} 表恢复`);
    idsBefore[t].forEach(id => {
      const key = TumorModel.TABLES[t].key;
      ok(s2.data[t].some(r => r[key] === id), `${t} 记录 ${id} 恢复`);
    });
  });
  eq(s2.data.events.length, evBefore, '事件总数不因重复 scan 增长');
  TumorModel.scan(s2);
  eq(s2.data.events.length, evBefore, '再次显式 scan 幂等');
  ok(s2.data.tickets.some(t => t.关闭状态 === '已关闭' && String(t.关闭时间 || '').length > 0), '关闭状态/关闭时间持久化恢复');
  ok(s2.data.intake.some(r => r.接入ID === 'IN-E2E') && s2.data.cubes.some(r => r.指标ID === 'M-E2E') && s2.data.views.some(r => r.视图ID === 'V-E2E') && s2.data.rules.some(r => r.规则ID === 'RU-E2E'), '主线新建对象均恢复');
}

function step(n, label, fn) { CUR = `STEP-${String(n).padStart(2, '0')} ${label}`; fn(); }
console.log(`E2E_PASS: §5.1 十二步 + 三条链路 + 刷新持久化，共 ${ASSERTIONS} 条断言`);
