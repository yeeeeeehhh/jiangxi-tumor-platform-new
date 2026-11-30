const TumorModel = require('../src/model.js');
const TumorUI = require('../src/ui.js');
const assert = require('assert');

let ASSERTIONS = 0;
const HITS = new Set();

function assertR(rid, cond, msg) {
  ASSERTIONS++;
  HITS.add(rid);
  assert.ok(cond, `[${rid}] ${msg}`);
}
function eqR(rid, actual, expected, msg) {
  ASSERTIONS++;
  HITS.add(rid);
  assert.strictEqual(actual, expected, `[${rid}] ${msg}`);
}

function mkStorage() {
  const m = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); }
  };
}
function fresh() { return TumorModel.load(mkStorage()); }
function d(state, action, payload) {
  const r = TumorUI.dispatch(state, action, payload);
  assert.ok(r && typeof r === 'object', `[UI] dispatch(${action}) 未返回对象`);
  return r;
}
function render(state) { return TumorUI.render(state); }
function nav(state, page) { d(state, 'nav', { page }); }
function hasR(html, rid) {
  return new RegExp("data-r\\s*=\\s*[\"'][^\"']*" + rid + "[^\"']*[\"']").test(html);
}
function csvCells(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else q = false;
      } else cur += c;
    } else {
      if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
  }
  out.push(cur);
  return out;
}
function csvHead(content) {
  let s = String(content);
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  return csvCells(s.split(/\r?\n/)[0]);
}
function keySnapshot(state) {
  const top = Object.keys(state).sort().join(',');
  const tables = Object.keys(state.data).sort().join(',');
  const ui = Object.keys(state.ui).sort().join(',');
  const recs = Object.keys(state.data).sort().map(t =>
    t + '=' + state.data[t].map(r => Object.keys(r).sort().join('|')).join(';')
  ).join('#');
  return [top, tables, ui, recs].join('##');
}
function anyEvent(state) {
  if (!state.data.events.length) TumorModel.scan(state);
  assert.ok(state.data.events.length > 0, '[SETUP] load/scan 后应存在至少一条预警事件');
  return state.data.events[0];
}
function seedTicket(state) {
  const ev = anyEvent(state);
  const cr = TumorModel.createTicket(state, ev.事件ID, { 核查人: '核查员A', 处理结果摘要: '初稿' });
  assert.ok(cr.ok === true, '[SETUP] createTicket 应成功');
  const t = state.data.tickets[state.data.tickets.length - 1];
  assert.ok(t && t.eventId === ev.事件ID, '[SETUP] 工单应通过 eventId 关联事件');
  return { ev, t };
}

// CONTRACT.md §3 / 设计文档 附录 A —— 25 条逐字原文基准
const SPEC = [
  { id: 'R-01', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务创建', acceptance: '管理员创建新的数据接入任务，填写接入ID、病例ID、上报机构编码、上报时间、数据版本号等信息，并提交' },
  { id: 'R-02', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务编辑', acceptance: '修改肿瘤发病已有数据接入任务的信息，如上报时间、数据版本号、同步状态等' },
  { id: 'R-03', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务删除', acceptance: '删除不再使用的肿瘤发病数据接入任务' },
  { id: 'R-04', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入记录查询', acceptance: '根据接入ID、病例ID、上报机构等条件查询数据接入记录' },
  { id: 'R-05', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入日志查看', acceptance: '查看肿瘤发病某条数据接入任务的错误日志、同步状态、最后处理时间等详细信息' },
  { id: 'R-06', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体配置', acceptance: '配置多维发病统计指标立方体，包括指标ID、统计维度组合、新发病例数、辖区人口数、发病率等' },
  { id: 'R-07', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体查询', acceptance: '查询肿瘤发病已配置的统计指标立方体信息，按指标ID、维度组合筛选' },
  { id: 'R-08', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体数据快照导出', acceptance: '将当前肿瘤发病统计指标立方体的数据快照导出为 表格 或 CSV 文件，用于备份或分析' },
  { id: 'R-09', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置创建', acceptance: '创建新的肿瘤发病可视化视图，设置图表类型、维度组合、时间范围、是否公开等参数' },
  { id: 'R-10', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置编辑', acceptance: '修改已有肿瘤发病可视化的配置信息，如时间范围、维度组合等' },
  { id: 'R-11', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置删除', acceptance: '删除不再使用的肿瘤发病可视化配置' },
  { id: 'R-12', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置查询', acceptance: '查询所有肿瘤发病可视化配置，按视图ID、图表类型筛选' },
  { id: 'R-13', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置缓存刷新', acceptance: '手动触发缓存刷新，更新肿瘤发病可视化数据' },
  { id: 'R-14', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化图表展示', acceptance: '展示发病趋势的图表（折线图、柱状图等），交互式筛选' },
  { id: 'R-15', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置创建', acceptance: '创建新的异常监测规则，设置规则名称、监测对象、基准周期、波动阈值、预警等级等' },
  { id: 'R-16', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置编辑', acceptance: '修改已有预警规则的参数，如阈值、基准周期等' },
  { id: 'R-17', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置启用/停用', acceptance: '启用或停用某个预警规则' },
  { id: 'R-18', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置查询', acceptance: '查询所有预警规则，按规则名称、监测对象筛选' },
  { id: 'R-19', group: '肿瘤发病预警规则管理', name: '异常预警事件列表查询', acceptance: '查询所有异常预警事件，按触发时间、规则ID、状态筛选' },
  { id: 'R-20', group: '肿瘤发病预警规则管理', name: '异常预警事件详情查看', acceptance: '查看某条预警事件的详细信息，包括实际值、基准值、偏差百分比、关联维度、预警状态等' },
  { id: 'R-21', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单创建', acceptance: '针对预警事件创建核查工单，填写核查人、处理结果摘要等' },
  { id: 'R-22', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单编辑', acceptance: '修改核查工单的处理结果、备注等信息' },
  { id: 'R-23', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单关闭', acceptance: '关闭已完成的核查工单，填写关闭时间' },
  { id: 'R-24', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单导出', acceptance: '将预警事件及核查工单导出为 表格 或 PDF 文件，用于上报或归档' },
  { id: 'R-25', group: '肿瘤发病预警规则管理', name: '异常预警事件综合报告生成', acceptance: '生成包含预警数量、趋势、处理率等指标的综合报告（PDF/Word）' }
];

function R01() {
  const s = fresh(); nav(s, 'P1');
  d(s, 'newIntake');
  let h = render(s);
  assertR('R-01', hasR(h, 'R-01'), 'render 应含 data-r="R-01"');
  assertR('R-01', ['接入ID', '病例ID', '上报机构编码', '上报时间', '数据版本号', '创建接入任务'].every(k => h.includes(k)), '创建表单含五个原文字段与动作名');
  const r = d(s, 'submit', { 接入ID: 'IN-T01', 病例ID: 'C-T01', 上报机构编码: 'ORG-T01', 上报时间: '2026-02-01', 数据版本号: 'v2' });
  assertR('R-01', r.ok === true, '提交创建接入任务应 ok:true');
  assertR('R-01', TumorModel.query(s, 'intake', { 接入ID: 'IN-T01' }).length === 1, '新建任务落库并出现在列表');
  h = render(s);
  assertR('R-01', h.includes('IN-T01'), '列表展示新建任务');
}

function R02() {
  const s = fresh(); nav(s, 'P1');
  d(s, 'editIntake', { 接入ID: 'IN-002' });
  const h = render(s);
  assertR('R-02', hasR(h, 'R-02'), 'render 应含 data-r="R-02"');
  assertR('R-02', ['上报时间', '数据版本号', '同步状态', '编辑接入任务'].every(k => h.includes(k)), '编辑表单含三个可改字段与动作名');
  const r = d(s, 'submit', { 接入ID: 'IN-002', 病例ID: 'C-002', 上报机构编码: 'ORG-002', 上报时间: '2026-03-03', 数据版本号: 'v3', 同步状态: '成功', 错误日志: '字段缺失', 最后处理时间: '2026-01-11 10:30' });
  assertR('R-02', r.ok === true, '编辑提交应 ok:true');
  const rec = TumorModel.get(s, 'intake', 'IN-002');
  assertR('R-02', rec && rec.上报时间 === '2026-03-03' && rec.数据版本号 === 'v3' && rec.同步状态 === '成功', '上报时间/数据版本号/同步状态均可修改生效');
}

function R03() {
  const s = fresh(); nav(s, 'P1');
  d(s, 'deleteIntake', { 接入ID: 'IN-001' });
  const h = render(s);
  assertR('R-03', hasR(h, 'R-03'), 'render 应含 data-r="R-03"');
  assertR('R-03', h.includes('删除接入任务'), '二次确认抽屉标题即动作名');
  assertR('R-03', h.includes('删除') && h.includes('取消'), '二次确认只有 删除/取消 两个动作');
  const r = d(s, 'confirmDelete');
  assertR('R-03', r.ok === true, '确认删除应 ok:true');
  assertR('R-03', TumorModel.query(s, 'intake', { 接入ID: 'IN-001' }).length === 0, '删除后不再出现在 R-04 查询结果');
}

function R04() {
  const s = fresh(); nav(s, 'P1');
  d(s, 'filter', { table: 'intake', field: '病例ID', value: 'C-002' });
  const h = render(s);
  assertR('R-04', hasR(h, 'R-04'), 'render 应含 data-r="R-04"');
  assertR('R-04', ['接入ID', '病例ID', '上报机构编码'].every(k => h.includes(k)), '筛选条含三个原文筛选字段');
  assertR('R-04', h.includes('IN-002'), '筛选结果命中 IN-002');
  assertR('R-04', TumorModel.query(s, 'intake', { 病例ID: 'C-002' }).length === 1, '按病例ID 查询结果集一致');
  assertR('R-04', TumorModel.query(s, 'intake', { 接入ID: 'IN-002', 病例ID: 'C-002', 上报机构编码: 'ORG-002' }).length === 1, '三条件组合筛选结果集一致');
  assertR('R-04', !TumorModel.query(s, 'intake', { 病例ID: 'C-002' }).some(r => r.接入ID === 'IN-001'), '筛选应排除不匹配记录');
}

function R05() {
  const s = fresh(); nav(s, 'P1');
  d(s, 'logIntake', { 接入ID: 'IN-002' });
  const h = render(s);
  assertR('R-05', hasR(h, 'R-05'), 'render 应含 data-r="R-05"');
  assertR('R-05', ['错误日志', '同步状态', '最后处理时间'].every(k => h.includes(k)), '日志抽屉同时出现 错误日志/同步状态/最后处理时间');
  assertR('R-05', h.includes('字段缺失'), '日志抽屉展示该任务的错误日志值');
  const lg = TumorModel.intakeLog(s, 'IN-002');
  assertR('R-05', lg && '错误日志' in lg && '同步状态' in lg && '最后处理时间' in lg, 'intakeLog 返回三项详细信息');
}

function R06() {
  const s = fresh(); nav(s, 'P2');
  d(s, 'newCube');
  const h = render(s);
  assertR('R-06', hasR(h, 'R-06'), 'render 应含 data-r="R-06"');
  assertR('R-06', ['指标ID', '统计维度组合', '新发病例数', '辖区人口数', '发病率', '新建立方体'].every(k => h.includes(k)), '立方体配置表单含五个原文字段与动作名');
  const r = d(s, 'submit', { 指标ID: 'M-T01', 统计维度组合: '时间=2026Q2|地区=南昌市|癌种=肺', 新发病例数: 120, 辖区人口数: 100000, 发病率: 0.0012 });
  assertR('R-06', r.ok === true, '配置提交应 ok:true');
  assertR('R-06', TumorModel.query(s, 'cubes', { 指标ID: 'M-T01' }).length === 1, '五字段均可配置并保存');
}

function R07() {
  const s = fresh(); nav(s, 'P2');
  d(s, 'filter', { table: 'cubes', field: '指标ID', value: 'M-002' });
  const h = render(s);
  assertR('R-07', hasR(h, 'R-07'), 'render 应含 data-r="R-07"');
  assertR('R-07', h.includes('指标ID') && h.includes('统计维度组合'), '列表列头即原文字段名');
  assertR('R-07', TumorModel.query(s, 'cubes', { 指标ID: 'M-002' }).length === 1, '按指标ID 筛选生效');
  assertR('R-07', TumorModel.query(s, 'cubes', { 统计维度组合: '九江市' }).length >= 1, '按维度组合筛选生效');
}

function R08() {
  const s = fresh(); nav(s, 'P2');
  d(s, 'filter', { table: 'cubes', field: '指标ID', value: 'M-001' });
  const r = d(s, 'exportCube');
  const dl = r.download || (r.state && r.state.ui && r.state.ui.download) || s.ui.download;
  assertR('R-08', !!dl && typeof dl.content === 'string', 'exportCube 应产出 download');
  assertR('R-08', String(dl.content).charCodeAt(0) === 0xFEFF, 'download.content 应以 UTF-8 BOM (\\uFEFF) 开头');
  assertR('R-08', JSON.stringify(csvHead(dl.content)) === JSON.stringify(TumorModel.TABLES.cubes.fields), 'CSV 表头与 TABLES.cubes.fields 逐字相等');
  assertR('R-08', dl.content.includes('M-001'), '内容含当前筛选行');
  const h = render(s);
  assertR('R-08', hasR(h, 'R-08'), 'render 应含 data-r="R-08"');
  assertR('R-08', h.includes('导出当前快照'), '列表级动作原文词可见');
}

function R09() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'newView');
  const h = render(s);
  assertR('R-09', hasR(h, 'R-09'), 'render 应含 data-r="R-09"');
  assertR('R-09', ['图表类型', '维度组合', '时间范围', '是否公开', '新建视图'].every(k => h.includes(k)), '视图配置含五个原文参数与动作名');
  const r = d(s, 'submit', { 视图ID: 'V-T01', 图表类型: '折线图', 维度组合: '时间|地区', 时间范围: '2025Q4-2026Q1', 是否公开: '公开' });
  assertR('R-09', r.ok === true, '创建视图提交应 ok:true');
  assertR('R-09', TumorModel.query(s, 'views', { 视图ID: 'V-T01' }).length === 1, '五参数均可设置并保存');
}

function R10() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'editView', { 视图ID: 'V-001' });
  const h = render(s);
  assertR('R-10', hasR(h, 'R-10'), 'render 应含 data-r="R-10"');
  assertR('R-10', h.includes('编辑配置') && h.includes('时间范围') && h.includes('维度组合'), '配置抽屉含可改原文参数');
  const r = d(s, 'submit', { 视图ID: 'V-001', 图表类型: '柱状图', 维度组合: '时间|癌种', 时间范围: '2025Q4-2026Q1', 是否公开: '不公开' });
  assertR('R-10', r.ok === true, '编辑配置提交应 ok:true');
  const v = TumorModel.get(s, 'views', 'V-001');
  assertR('R-10', v && v.图表类型 === '柱状图' && v.维度组合 === '时间|癌种', '修改后配置生效');
  d(s, 'selectView', { 视图ID: 'V-001' });
  const h2 = render(s);
  assertR('R-10', hasR(h2, 'R-10') && h2.includes('page-P3'), '修改后图表仍按新配置在 P3 渲染，无需离开看板');
}

function R11() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'deleteView', { 视图ID: 'V-002' });
  const h = render(s);
  assertR('R-11', hasR(h, 'R-11'), 'render 应含 data-r="R-11"');
  assertR('R-11', h.includes('删除视图'), '删除确认抽屉标题即动作名');
  const r = d(s, 'confirmDelete');
  assertR('R-11', r.ok === true, '确认删除视图应 ok:true');
  assertR('R-11', TumorModel.query(s, 'views', { 视图ID: 'V-002' }).length === 0, '删除后不再出现在 R-12 查询结果');
}

function R12() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'filter', { table: 'views', field: '图表类型', value: '柱状图' });
  const h = render(s);
  assertR('R-12', hasR(h, 'R-12'), 'render 应含 data-r="R-12"');
  assertR('R-12', h.includes('视图ID') && h.includes('图表类型'), '筛选条含 视图ID/图表类型');
  assertR('R-12', TumorModel.query(s, 'views', { 图表类型: '柱状图' }).length === 1, '按图表类型筛选生效');
  assertR('R-12', TumorModel.query(s, 'views', { 视图ID: 'V-002' }).length === 1, '按视图ID 筛选生效');
}

function R13() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'selectView', { 视图ID: 'V-001' });
  const before = keySnapshot(s);
  const rr = TumorModel.refreshView(s, 'V-001');
  assertR('R-13', rr && rr.ok === true, 'refreshView 应返回 ok');
  assertR('R-13', Array.isArray(rr.data), 'refreshView 应按当前立方体重算 chartData');
  assertR('R-13', keySnapshot(s) === before, 'refreshView 不新增任何字段（不存缓存字段）');
  for (const t of Object.keys(TumorModel.TABLES)) {
    assertR('R-13', s.data[t].every(rec => Object.keys(rec).every(k => TumorModel.TABLES[t].fields.includes(k))), `refreshView 后 ${t} 记录不得新增字段`);
  }
  const r = d(s, 'refreshView', { 视图ID: 'V-001' });
  assertR('R-13', r.ok !== false, '手动触发缓存刷新动作可用');
  const h = render(s);
  assertR('R-13', hasR(h, 'R-13'), 'render 应含 data-r="R-13"');
  assertR('R-13', h.includes('缓存刷新'), '刷新入口原文词可见');
}

function R14() {
  const s = fresh(); nav(s, 'P3');
  d(s, 'selectView', { 视图ID: 'V-001' });
  let h = render(s);
  assertR('R-14', hasR(h, 'R-14'), 'render 应含 data-r="R-14"');
  assertR('R-14', /<svg\b/.test(h) && h.includes('chart-svg'), '图表主区应渲染内联 SVG');
  assertR('R-14', /<polyline\b|<rect\b/.test(h), '折线图/柱状图应产出图形元素');
  assertR('R-14', h.includes('折线图') || h.includes('柱状图'), '原文图表类型词可见');
  const all = TumorModel.chartData(s, 'V-001', '');
  assertR('R-14', Array.isArray(all) && all.length >= 1, 'chartData 应返回数据点');
  const r = d(s, 'chartFilter', { value: '九江市' });
  assertR('R-14', r.ok !== false, '交互式筛选动作可用');
  const filtered = TumorModel.chartData(s, 'V-001', '九江市');
  assertR('R-14', filtered.length <= all.length && JSON.stringify(filtered) !== JSON.stringify(all), '交互式筛选改变结果');
  h = render(s);
  assertR('R-14', hasR(h, 'R-14') && h.includes('chart-filter'), '筛选后图表区仍带 R-14');
}

function R15() {
  const s = fresh(); nav(s, 'P4');
  d(s, 'newRule');
  const h = render(s);
  assertR('R-15', hasR(h, 'R-15'), 'render 应含 data-r="R-15"');
  assertR('R-15', ['规则名称', '监测对象', '基准周期', '波动阈值', '预警等级', '新建规则'].every(k => h.includes(k)), '规则表单含五个原文参数与动作名');
  const r = d(s, 'submit', { 规则ID: 'RU-T01', 规则名称: '测试规则', 监测对象: '南昌市', 基准周期: '2099Q4', 波动阈值: 999, 预警等级: '低' });
  assertR('R-15', r.ok === true, '创建规则提交应 ok:true');
  assertR('R-15', TumorModel.query(s, 'rules', { 规则ID: 'RU-T01' }).length === 1, '规则参数均可设置并保存');
}

function R16() {
  const s = fresh(); nav(s, 'P4');
  d(s, 'editRule', { 规则ID: 'RU-001' });
  const h = render(s);
  assertR('R-16', hasR(h, 'R-16'), 'render 应含 data-r="R-16"');
  assertR('R-16', h.includes('编辑规则') && h.includes('波动阈值') && h.includes('基准周期'), '规则编辑表单含可改原文参数');
  const r = d(s, 'submit', { 规则ID: 'RU-001', 规则名称: '南昌市肺癌发病波动', 监测对象: '南昌市', 基准周期: '2025Q4', 波动阈值: 5, 预警等级: '高', 启用状态: '启用' });
  assertR('R-16', r.ok === true, '编辑规则提交应 ok:true');
  const ru = TumorModel.get(s, 'rules', 'RU-001');
  assertR('R-16', ru && ru.波动阈值 === 5 && ru.基准周期 === '2025Q4', '阈值/基准周期修改生效，后续扫描按新参数判定');
}

function R17() {
  const s = fresh(); nav(s, 'P4');
  const before = TumorModel.get(s, 'rules', 'RU-001').启用状态;
  const r = d(s, 'toggleRule', { 规则ID: 'RU-001' });
  const after = TumorModel.get(s, 'rules', 'RU-001').启用状态;
  assertR('R-17', before !== after && ['启用', '停用'].includes(after), '启用/停用可切换');
  assertR('R-17', r.ok !== false, 'toggleRule 动作返回 ok');
  const h = render(s);
  assertR('R-17', hasR(h, 'R-17'), 'render 应含 data-r="R-17"');
  assertR('R-17', h.includes('启用') || h.includes('停用'), '行内开关原文词可见');
}

function R18() {
  const s = fresh(); nav(s, 'P4');
  d(s, 'filter', { table: 'rules', field: '规则名称', value: '九江市' });
  const h = render(s);
  assertR('R-18', hasR(h, 'R-18'), 'render 应含 data-r="R-18"');
  assertR('R-18', h.includes('规则名称') && h.includes('监测对象'), '筛选条含 规则名称/监测对象');
  assertR('R-18', TumorModel.query(s, 'rules', { 规则名称: '九江市' }).length >= 1, '按规则名称筛选生效');
  assertR('R-18', TumorModel.query(s, 'rules', { 监测对象: '九江市' }).length >= 1, '按监测对象筛选生效');
}

function R19() {
  const s = fresh(); nav(s, 'P5');
  const ev = anyEvent(s);
  d(s, 'filter', { table: 'events', field: '规则ID', value: ev.规则ID });
  const h = render(s);
  assertR('R-19', hasR(h, 'R-19'), 'render 应含 data-r="R-19"');
  assertR('R-19', ['触发时间', '规则ID', '状态'].every(k => h.includes(k)), '筛选条含 触发时间/规则ID/状态');
  assertR('R-19', TumorModel.query(s, 'events', { 规则ID: ev.规则ID }).length >= 1, '按规则ID 筛选生效');
  assertR('R-19', TumorModel.query(s, 'events', { 状态: '待核查' }).length >= 1, '按状态筛选生效');
  assertR('R-19', h.includes(ev.事件ID), '事件列表展示当前筛选行');
}

function R20() {
  const s = fresh(); nav(s, 'P5');
  const ev = anyEvent(s);
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  const h = render(s);
  assertR('R-20', hasR(h, 'R-20'), 'render 应含 data-r="R-20"');
  ['实际值', '基准值', '偏差百分比', '关联维度', '预警状态'].forEach(k =>
    assertR('R-20', h.includes(k), `详情应同时出现 ${k}`));
  const det = TumorModel.eventDetail(s, ev.事件ID);
  assertR('R-20', det && det.事件ID === ev.事件ID, 'eventDetail 返回该事件');
  assertR('R-20', h.includes('event-detail'), '详情区存在');
}

function R21() {
  const s = fresh(); nav(s, 'P5');
  const ev = anyEvent(s);
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  d(s, 'newTicket', { 事件ID: ev.事件ID });
  const h = render(s);
  assertR('R-21', hasR(h, 'R-21'), 'render 应含 data-r="R-21"');
  assertR('R-21', ['创建核查工单', '核查人', '处理结果摘要'].every(k => h.includes(k)), '工单表单带出事件上下文、只需填两项');
  const n0 = s.data.tickets.length;
  const r = d(s, 'submit', { 核查人: '核查员A', 处理结果摘要: '已核对无误' });
  assertR('R-21', r.ok === true, '创建工单提交应 ok:true');
  assertR('R-21', s.data.tickets.length === n0 + 1, '工单被创建');
  const t = s.data.tickets[s.data.tickets.length - 1];
  assertR('R-21', t && t.eventId === ev.事件ID, '工单与事件关联，事件信息不重复录入');
}

function R22() {
  const s = fresh(); nav(s, 'P5');
  const { t } = seedTicket(s);
  d(s, 'editTicket', { 工单ID: t.工单ID });
  const h = render(s);
  assertR('R-22', hasR(h, 'R-22'), 'render 应含 data-r="R-22"');
  assertR('R-22', h.includes('编辑工单') && h.includes('处理结果摘要') && h.includes('备注'), '工单编辑表单含可改原文项');
  const r = d(s, 'submit', { 工单ID: t.工单ID, eventId: t.eventId, 核查人: '核查员A', 处理结果摘要: '复核完成', 备注: '已电话确认', 关闭时间: '', 关闭状态: '未关闭' });
  assertR('R-22', r.ok === true, '编辑工单提交应 ok:true');
  const t2 = TumorModel.get(s, 'tickets', t.工单ID);
  assertR('R-22', t2 && t2.处理结果摘要 === '复核完成' && t2.备注 === '已电话确认', '处理结果/备注可改');
}

function R23() {
  // 负例：未填 处理结果摘要
  const neg = fresh();
  const evn = anyEvent(neg);
  const crn = TumorModel.createTicket(neg, evn.事件ID, { 核查人: '乙', 处理结果摘要: '有摘要' });
  assert.ok(crn.ok === true, '[SETUP] 负例工单创建应成功');
  const nt = neg.data.tickets[neg.data.tickets.length - 1];
  nt.处理结果摘要 = '';
  const bad = TumorModel.closeTicket(neg, nt.工单ID, { 关闭时间: '2026-02-02 09:00' });
  assertR('R-23', bad.ok === false, '未填 处理结果摘要 时 closeTicket 应 ok:false');
  // 正例
  const s = fresh(); nav(s, 'P5');
  const { ev, t } = seedTicket(s);
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  d(s, 'closeTicket', { 工单ID: t.工单ID });
  const h = render(s);
  assertR('R-23', hasR(h, 'R-23'), 'render 应含 data-r="R-23"');
  assertR('R-23', h.includes('关闭工单') && h.includes('关闭时间'), '关闭抽屉含 关闭时间 原文词');
  const r = d(s, 'submit', { 关闭时间: '2026-02-02 09:00' });
  assertR('R-23', r.ok === true, '关闭工单提交应 ok:true');
  const t3 = TumorModel.get(s, 'tickets', t.工单ID);
  assertR('R-23', t3 && t3.关闭状态 === '已关闭', "关闭状态='已关闭'");
  assertR('R-23', t3 && String(t3.关闭时间 || '').length > 0, '关闭时间被记录');
}

function R24() {
  const s = fresh(); nav(s, 'P5');
  const { ev, t } = seedTicket(s);
  d(s, 'selectEvent', { 事件ID: ev.事件ID });
  d(s, 'filter', { table: 'events', field: '规则ID', value: ev.规则ID });
  const r = d(s, 'exportEventsTickets');
  const dl = r.download || (r.state && r.state.ui && r.state.ui.download) || s.ui.download;
  assertR('R-24', !!dl && typeof dl.content === 'string', 'exportEventsTickets 应产出 download');
  assertR('R-24', String(dl.content).charCodeAt(0) === 0xFEFF, 'download.content 应以 UTF-8 BOM (\\uFEFF) 开头');
  const expected = TumorModel.TABLES.events.fields.concat(['核查人', '处理结果摘要', '备注', '关闭时间', '关闭状态']);
  assertR('R-24', JSON.stringify(csvHead(dl.content)) === JSON.stringify(expected), 'CSV 表头逐字（事件 8 字段 + 工单 5 字段）');
  assertR('R-24', dl.content.includes(ev.事件ID), '内容含当前筛选行');
  assertR('R-24', dl.content.includes(t.核查人) || dl.content.includes(t.处理结果摘要), '内容含该工单');
  const h = render(s);
  assertR('R-24', hasR(h, 'R-24'), 'render 应含 data-r="R-24"');
  assertR('R-24', h.includes('导出事件及工单'), '导出动作原文词可见');
}

function R25() {
  const s = fresh(); nav(s, 'P5');
  const { t } = seedTicket(s);
  TumorModel.closeTicket(s, t.工单ID, { 关闭时间: '2026-02-02 09:00' });
  const rep = TumorModel.buildReport(s, s.ui.filters.events);
  assertR('R-25', rep && rep.metrics && ['预警数量', '趋势', '处理率'].every(k => k in rep.metrics), 'metrics 含 预警数量/趋势/处理率');
  assertR('R-25', ['预警数量', '趋势', '处理率'].every(k => String(rep.content).includes(k)), 'content 含 预警数量/趋势/处理率 三段文字');
  assertR('R-25', !String(rep.content).includes('http://') && !String(rep.content).includes('https://'), '报告 content 不含 http:// / 外部链接');
  assertR('R-25', !/<script\b/i.test(String(rep.content)), '报告 content 不含脚本');
  const rate = rep.metrics.处理率;
  assertR('R-25', Number(rate) > 0 || (typeof rate === 'string' && parseFloat(rate) > 0), '关闭工单后处理率 > 0');
  const r = d(s, 'buildReport');
  const dl = r.download || (r.state && r.state.ui && r.state.ui.download) || s.ui.download;
  assertR('R-25', !!dl && ['预警数量', '趋势', '处理率'].every(k => String(dl.content).includes(k)), 'buildReport 动作产出报告 download');
  assertR('R-25', !String(dl.content).includes('http://'), 'download.content 不含 http://');
  const h = render(s);
  assertR('R-25', hasR(h, 'R-25'), 'render 应含 data-r="R-25"');
  assertR('R-25', h.includes('生成综合报告'), '报告动作原文词可见');
}

[R01, R02, R03, R04, R05, R06, R07, R08, R09, R10, R11, R12, R13, R14, R15, R16, R17, R18, R19, R20, R21, R22, R23, R24, R25].forEach(fn => fn());

// 原文逐字核对：CONTRACT.md §3 表格 / 设计文档 附录 A
ASSERTIONS++;
assert.ok(Array.isArray(TumorModel.REQUIREMENTS), '[REQ] REQUIREMENTS 应为数组');
eqR('R-00-BASE', TumorModel.REQUIREMENTS.length, 25, 'REQUIREMENTS 应有 25 条（占位编号，不计入 25/25）');
assert.ok(true, '[REQ] 长度核对完成');
SPEC.forEach(row => {
  const r = TumorModel.REQUIREMENTS.find(x => x && x.id === row.id);
  eqR(row.id, !!r, true, `REQUIREMENTS 缺少 ${row.id}`);
  eqR(row.id, r.group, row.group, 'group 逐字相等');
  eqR(row.id, r.name, row.name, 'name 逐字相等（CONTRACT §3 / 附录 A）');
  eqR(row.id, r.acceptance, row.acceptance, 'acceptance 逐字相等（CONTRACT §3 / 附录 A）');
});
ASSERTIONS++;
assert.strictEqual(new Set(TumorModel.REQUIREMENTS.map(x => x.id)).size, 25, '[REQ] 25 个编号唯一');

// 覆盖检查
HITS.delete('R-00-BASE');
const missing = [];
for (let i = 1; i <= 25; i++) {
  const rid = 'R-' + String(i).padStart(2, '0');
  if (!HITS.has(rid)) missing.push(rid);
}
assert.strictEqual(missing.length, 0, `[ACCEPTANCE] 以下编号缺正向断言: ${missing.join(',')}`);
console.log(`ACCEPTANCE_PASS: 25/25 需求逐项断言 + 25 条原文逐字核对，共 ${ASSERTIONS} 条断言`);
