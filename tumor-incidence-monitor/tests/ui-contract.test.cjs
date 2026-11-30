const TumorModel = require('../src/model.js');
const TumorUI = require('../src/ui.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let ASSERTIONS = 0;
function ok(cond, msg) { ASSERTIONS++; assert.ok(cond, msg); }
function eq(a, b, msg) { ASSERTIONS++; assert.strictEqual(a, b, msg); }

const ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function mkStorage() {
  const m = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); }
  };
}
function dp(state, action, payload) { return TumorUI.dispatch(state, action, payload); }

const PAGES = ['P1', 'P2', 'P3', 'P4', 'P5'];
const TABLES = ['intake', 'cubes', 'views', 'rules', 'events', 'tickets'];
const RS = [];
for (let i = 1; i <= 25; i++) RS.push('R-' + String(i).padStart(2, '0'));

// CONTRACT.md §8 —— UI 硬约束禁止项（DOM 与源码）
const UI_BAN = [
  '副标题', 'eyebrow', '说明条', '图例', 'KPI', '统计磁贴', '指标概览',
  '辅助标签', '引导长句', '常驻提示条', '按钮分组标题',
  'placeholder=', 'tim-hint', 'tim-desc', 'tim-subtitle', 'tim-legend',
  'tim-kpi', 'tim-guide', 'tim-banner', 'tim-tooltip', 'tim-notice'
];

// CONTRACT.md §9 —— 静态扫描 FORBIDDEN
const FORBIDDEN = [
  '副标题', 'eyebrow', '说明条', '图例', 'KPI', '统计磁贴', '指标概览', '辅助标签', '引导长句',
  'placeholder=', 'tim-hint', 'tim-desc', 'tim-subtitle', 'tim-legend', 'tim-kpi', 'tim-guide',
  'tim-banner', 'tim-tooltip', 'tim-notice', '工作台', '仪表盘', '首页', '待办', '权限矩阵',
  '角色矩阵', '登录态', '匿名访问', '软删', '回收站', '级联', '分页', '批量操作', '缓存中间件',
  '新鲜度', '定时调度', '消息通知', '误报', '报告周期', 'echarts', 'chart.js', '<script src=',
  'https://', 'http://', 'cdn.', 'import ', 'require(', "from '", 'node_modules', 'app.html',
  'tumor-config.js', 'monitor-module.js', 'jx.tumor-config.workspace.v1'
];

// CONTRACT.md §6.2 —— action 表（27 项）
const ACTIONS = [
  'nav', 'filter', 'chartFilter', 'selectView', 'selectEvent',
  'newIntake', 'editIntake', 'logIntake', 'deleteIntake',
  'newCube', 'editCube', 'exportCube',
  'newView', 'editView', 'deleteView', 'refreshView',
  'newRule', 'editRule', 'toggleRule',
  'newTicket', 'editTicket', 'closeTicket',
  'exportEventsTickets', 'buildReport',
  'submit', 'confirmDelete', 'closeDrawer'
];

// ── 采集 render(state) 产物：5 页数据态 / 抽屉态 / 5 页空态 ──────────────────
const dataHtml = {};
const s = TumorModel.load(mkStorage());
TumorModel.scan(s);
PAGES.forEach(p => { dp(s, 'nav', { page: p }); dataHtml[p] = TumorUI.render(s); });

const drawerHtml = {};
dp(s, 'nav', { page: 'P1' });
dp(s, 'newIntake'); drawerHtml.newIntake = TumorUI.render(s); dp(s, 'closeDrawer');
dp(s, 'logIntake', { 接入ID: 'IN-002' }); drawerHtml.log = TumorUI.render(s); dp(s, 'closeDrawer');
dp(s, 'nav', { page: 'P2' });
dp(s, 'newCube'); drawerHtml.newCube = TumorUI.render(s); dp(s, 'closeDrawer');
if (s.data.events.length) {
  dp(s, 'nav', { page: 'P5' });
  dp(s, 'selectEvent', { 事件ID: s.data.events[0].事件ID });
  drawerHtml.eventDetail = TumorUI.render(s);
}

const empty = TumorModel.load(mkStorage());
TABLES.forEach(t => { empty.data[t] = []; });
empty.ui.selectedViewId = '';
empty.ui.selectedEventId = '';
empty.ui.chartFilter = '';
empty.ui.errors = [];
empty.ui.drawer = null;
empty.ui.msg = '';
empty.ui.download = null;
const emptyHtml = {};
PAGES.forEach(p => { empty.ui.page = p; emptyHtml[p] = TumorUI.render(empty); });

const allHtml = [];
PAGES.forEach(p => allHtml.push(['data-' + p, dataHtml[p]]));
Object.keys(drawerHtml).forEach(k => allHtml.push(['drawer-' + k, drawerHtml[k]]));
PAGES.forEach(p => allHtml.push(['empty-' + p, emptyHtml[p]]));

// ── §8：render 产物无禁止项 ────────────────────────────────────────────────
allHtml.forEach(([label, h]) => {
  ok(typeof h === 'string' && h.length > 0, `[UI-BAN] ${label} render 应返回非空 HTML 字符串`);
  UI_BAN.forEach(w => ok(!h.includes(w), `[UI-BAN] ${label} 渲染产物出现 §8 禁止项 ${w}`));
});

// ── §7.1：筛选在上、列表居中、操作在行内 ───────────────────────────────────
allHtml.forEach(([label, h]) => {
  const fi = h.indexOf('tim-filters');
  const ti = h.indexOf('tim-table');
  ok(fi >= 0, `[ORDER] ${label} 缺少 tim-filters`);
  ok(ti >= 0, `[ORDER] ${label} 缺少 tim-table`);
  ok(fi < ti, `[ORDER] ${label} tim-filters 必须出现在 tim-table 之前`);
});

function rowActCount(html, label) {
  const trs = [];
  const trRe = /<tr\b[^>]*>[\s\S]*?<\/tr>/g;
  let m;
  while ((m = trRe.exec(html))) trs.push([m.index, m.index + m[0].length]);
  let found = 0;
  const tbRe = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g;
  let t;
  while ((t = tbRe.exec(html))) {
    const offset = t.index + t[0].indexOf(t[1]);
    const actRe = /data-act\s*=/g;
    let a;
    while ((a = actRe.exec(t[1]))) {
      found++;
      const pos = offset + a.index;
      ok(trs.some(([x, y]) => pos >= x && pos < y), `[ROW-ACT] ${label} 行内 data-act 不在 <tr> 内`);
    }
  }
  return found;
}
PAGES.forEach(p => ok(rowActCount(dataHtml[p], 'data-' + p) > 0, `[ROW-ACT] data-${p} 表格内应有行内 data-act`));

// ── §7.1：空态只有一个可点动作 ─────────────────────────────────────────────
PAGES.forEach(p => {
  const h = emptyHtml[p];
  const tb = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/.exec(h);
  ok(!!tb, `[EMPTY] ${p} 空态应有 tbody`);
  eq((tb[1].match(/<button\b/g) || []).length, 1, `[EMPTY] ${p} 空态只应有一个 <button>`);
});

// ── §9：零冗余结构扫描 ─────────────────────────────────────────────────────
allHtml.forEach(([label, h]) => {
  ok(!/<div\b[^>]*class\s*=\s*["'][^"']*tim-kpi/.test(h), `[ZERO] ${label} 不得出现 tim-kpi 卡`);
  ok(!h.includes('tim-legend'), `[ZERO] ${label} 不得出现 tim-legend`);
  eq((h.match(/<h1\b/g) || []).length, 1, `[ZERO] ${label} 只应有一个 <h1>`);
  const navM = /<nav\b[^>]*class\s*=\s*["'][^"']*tim-nav[^"']*["'][^>]*>([\s\S]*?)<\/nav>/.exec(h);
  ok(!!navM, `[ZERO] ${label} 应有 tim-nav`);
  eq((navM[1].match(/data-act\s*=\s*["']nav["']/g) || []).length, 5, `[ZERO] ${label} 导航不得超过 5 项`);
  const dM = /data-testid\s*=\s*["']drawer["']/.exec(h);
  const dpos = dM ? dM.index : -1;
  const h2s = [];
  const h2Re = /<h2\b/g;
  let hm;
  while ((hm = h2Re.exec(h))) h2s.push(hm.index);
  if (dpos >= 0) h2s.forEach(pos => ok(pos > dpos, `[ZERO] ${label} <h2> 只允许出现在抽屉内`));
  else eq(h2s.length, 0, `[ZERO] ${label} 无抽屉时不得出现 <h2>`);
});

// ── §8.1：esc() 统一转义 ───────────────────────────────────────────────────
{
  const raw = '<script>alert("x") & y</script>';
  const out = TumorUI.esc(raw);
  ok(typeof out === 'string', '[ESC] esc 应返回字符串');
  ok(!out.includes('<script>'), '[ESC] <script> 必须被转义');
  ok(!out.includes('"'), '[ESC] 双引号必须被转义');
  ok(out.includes('&lt;') || out.includes('&#60;'), '[ESC] < 必须被转义为实体');
  ok(out.includes('&amp;'), '[ESC] & 必须被转义为 &amp;');
  ok(TumorUI.esc('A&B').includes('&amp;'), '[ESC] 独立 & 必须被转义');
  ok(!String(TumorUI.esc('"')).includes('"'), '[ESC] 单独双引号必须被转义');
  ok(!String(TumorUI.esc('<script>')).includes('<script>'), '[ESC] 单独 <script> 必须被转义');
}

// ── §7.1：src/ui.js 含全部 25 个 R-xx 字面量；§6.2 ACTIONS 覆盖 ─────────────
const uiSrc = read('src/ui.js');
RS.forEach(rid => ok(uiSrc.includes(rid), `[R-LITERAL] src/ui.js 缺少 ${rid} 字面量`));
ok(Array.isArray(TumorUI.ACTIONS), '[ACTIONS] TumorUI.ACTIONS 应为数组');
ACTIONS.forEach(a => ok(TumorUI.ACTIONS.includes(a), `[ACTIONS] 缺少 §6.2 action ${a}`));
ok(!TumorUI.ACTIONS.includes('scan'), '[ACTIONS] G-02 自动扫描不得暴露为 UI action');

// ── §9.3：原文逐字核对（CONTRACT §3 / 附录 A 在 model.js 源码中逐字存在）──────
const modelSrc = read('src/model.js');
ok(Array.isArray(TumorModel.REQUIREMENTS) && TumorModel.REQUIREMENTS.length === 25, '[VERBATIM] REQUIREMENTS 应有 25 条');
TumorModel.REQUIREMENTS.forEach(r => {
  ok(modelSrc.includes(r.name), `[VERBATIM] src/model.js 缺少 ${r.id} 功能点名称逐字原文`);
  ok(modelSrc.includes(r.acceptance), `[VERBATIM] src/model.js 缺少 ${r.id} 验收描述逐字原文`);
});

// ── §9：FORBIDDEN 静态扫描（仅四个文件；两条例外）────────────────────────────
function forbiddenBody(rel, skipReq) {
  const text = read(rel);
  let body = text;
  if (skipReq) {
    const B = '// REQUIREMENTS-BEGIN';
    const E = '// REQUIREMENTS-END';
    const b = body.indexOf(B);
    const e = body.indexOf(E);
    if (b >= 0 && e > b) body = body.slice(0, b) + body.slice(e + E.length);
  }
  return { text, body };
}
[
  ['src/model.js', true, false],    // 跳过 REQUIREMENTS 区块
  ['src/ui.js', false, false],
  ['src/styles.css', false, false],
  ['index.html', false, true]       // 允许且只允许两条 script src
].forEach(([rel, skipReq, allowScriptSrc]) => {
  const { body } = forbiddenBody(rel, skipReq);
  FORBIDDEN.forEach(w => {
    if (allowScriptSrc && w === '<script src=') return;
    ok(!body.includes(w), `[FORBIDDEN] ${rel} 出现 §9 禁用项 ${w}`);
  });
});

// ── §9 例外：index.html 只引三个本地资源，无外部资源 ─────────────────────────
{
  const html = read('index.html');
  const scripts = [];
  const scRe = /<script\b[^>]*\bsrc\s*=\s*(["'])([^"']+)\1[^>]*>/gi;
  let m;
  while ((m = scRe.exec(html))) scripts.push(m[2]);
  eq(JSON.stringify(scripts), JSON.stringify(['src/model.js', 'src/ui.js']), '[INDEX] index.html 只允许且必须按顺序引 src/model.js 与 src/ui.js');

  const links = [];
  const lkRe = /<link\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1[^>]*>/gi;
  while ((m = lkRe.exec(html))) links.push(m[2]);
  eq(JSON.stringify(links), JSON.stringify(['src/styles.css']), '[INDEX] index.html 只引 src/styles.css');

  ok(!/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(html), '[INDEX] 不得引用外部资源');
  ok(/id=["']tim-root["']/.test(html), '[INDEX] 应提供 #tim-root 容器');
  ok(/TumorUI\.mount\s*\(/.test(html), '[INDEX] 应调用 TumorUI.mount');
  ok(/<!doctype html>/i.test(html), '[INDEX] 应自带 doctype');
  ok(/<meta\s+charset=["']utf-8["']/i.test(html), '[INDEX] 应声明 utf-8');
}

// ── §8：错误提示只在出错时出现、且只在抽屉内 ─────────────────────────────────
{
  const SENT = '__UI_ERR_SENTINEL__';
  const st = TumorModel.load(mkStorage());
  st.ui.page = 'P1';
  st.ui.errors = [];
  st.ui.drawer = null;
  st.ui.msg = '';
  ok(!TumorUI.render(st).includes(SENT), '[ERROR] 无错误时不得出现错误文案');
  ok(!/class="[^"]*tim-errors?[^"]*"/.test(TumorUI.render(st)), '[ERROR] 无错误时不得渲染错误区');
  st.ui.errors = [SENT];
  ok(!TumorUI.render(st).includes(SENT), '[ERROR] 错误块只在抽屉内，无抽屉时不得常驻提示条');
  st.ui.drawer = { kind: 'intake', mode: 'create' };
  ok(TumorUI.render(st).includes(SENT), '[ERROR] 抽屉内应渲染错误提示');
  st.ui.errors = [];
  ok(!TumorUI.render(st).includes(SENT), '[ERROR] 清空错误后不得再渲染错误区');
}

// ── 集成回归：P3 图表容器与 CSS 着色作用域必须闭合（R-14） ──────────────────
{
  const h = dataHtml.P3;
  const css = read('src/styles.css');
  ok(/<div class="tim-chart">[\s\S]*?<svg\b[^>]*chart-svg[\s\S]*?<\/svg><\/div>/.test(h),
    '[CHART] render 的 chart-svg 必须被 .tim-chart 容器包裹');
  ok(/\.tim-chart\s+svg\s*\{/.test(css), '[CHART] styles.css 应定义 .tim-chart svg 布局');
  ok(/\.tim-chart\s+svg\s+polyline/.test(css), '[CHART] styles.css 应定义 .tim-chart svg polyline 着色');
  ok(/\.tim-chart\s+svg\s+rect/.test(css), '[CHART] styles.css 应定义 .tim-chart svg rect 着色');
}

console.log(`UI_CONTRACT_PASS: §8 UI 约束 + §9 静态扫描 + 零冗余结构 + esc + ACTIONS + 原文核对 + index.html 资源，共 ${ASSERTIONS} 条断言`);
