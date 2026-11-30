/* 报告卡管理 ▸ 死亡—发病一致性核验：浏览器任务流程验证
 * 运行：node tests/death-incidence-consistency.browser.test.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'D:\\npm-global\\node_modules\\@playwright\\cli\\node_modules\\playwright');
const CHROME = process.env.PLAYWRIGHT_CHROMIUM || 'C:\\Users\\admin\\AppData\\Local\\ms-playwright\\chromium-1255\\chrome-win64\\chrome.exe';
const BASE = process.env.APP_URL || 'http://127.0.0.1:8017/app.html';
const OUT = path.join(__dirname, 'death-incidence-consistency-output');
fs.mkdirSync(OUT, { recursive: true });
let count = 0;
const check = (condition, name) => { assert.ok(condition, name); count++; console.log('PASS ' + name); };
(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, locale: 'zh-CN', acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(15000);
  try {
    await page.goto(BASE + '#dic-log', { waitUntil: 'domcontentloaded' });
    await page.locator('.dic-wrap').waitFor();
    check((await page.locator('.qc-head').innerText()).includes('死亡—发病一致性核验'), '深链进入报告卡管理核验工作台');
    check(await page.locator('.menu-item[data-id="dic-log"]').count() === 1, '菜单注入幂等且位于报告卡管理');
    check(await page.locator('.dic-q').count() === 0 && await page.locator('.dic-qi').count() === 0, '待处理队列已合并进单一核验日志清单');
    check((await page.locator('.dic-wrap').innerText()).includes('已排在最前'), '待处理记录以排序和提示保留待办上下文');

    const firstPending = await page.locator('[data-qc^="dic:open:"]').first().getAttribute('data-qc');
    const checkId = firstPending.replace('dic:open:', '');
    await page.locator('[data-qc="dic:open:' + checkId + '"]').first().click();
    check((await page.locator('.dic-wrap').innerText()).includes('一致性证据对照'), '打开记录聚合死亡、发病、随访证据');
    check((await page.locator('.dic-wrap').innerText()).includes('保存时自动关联死亡事件主记录'), '自动关联说明可见，无人工关联入口');
    await page.locator('[data-dic-input="reason"]').fill('已核对死亡证明、发病报告卡与末次随访记录并完成状态同步');
    await page.getByRole('button', { name: '保存并下一条', exact: true }).click();
    const updated = await page.evaluate(id => {
      const db = JSON.parse(localStorage.getItem('jx.death-incidence-check.v1'));
      return db.logs.find(l => l.checkId === id);
    }, checkId);
    check(updated.handlingStatus === 'resolved' && updated.handledAt && updated.operator === '张明' && updated.handleReason, '手动处置写入状态、处理人、时间和原因');

    await page.locator('[data-qc="dic:back"]').last().click();
    await page.getByRole('button', { name: '冲突统计', exact: true }).click();
    check((await page.locator('.dic-wrap').innerText()).includes('冲突发生率'), '进入冲突分析视图');
    await page.locator('[data-dic-filter="dim"]').selectOption('region');
    check((await page.locator('.dic-brow').first().innerText()).includes('%'), '地区维度冲突率展示');
    await page.locator('.dic-brow button').first().click();
    check((await page.locator('.dic-wrap').innerText()).includes('按筛选条件过滤') || (await page.locator('.dic-chip').count()) > 0, '统计下钻携带分组条件回到清单');

    const [listDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-qc="dic:export:list:all"]').click()
    ]);
    const listPath = path.join(OUT, 'list.csv');
    await listDownload.saveAs(listPath);
    const listContent = fs.readFileSync(listPath, 'utf8');
    check(listDownload.suggestedFilename().startsWith('死亡发病一致性核验日志清单_全部_') && listContent.includes('核验ID,死亡ID,关联发病ID'), '导出权限范围内全部核验日志清单');

    const [reportDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-qc="dic:export:report"]').click()
    ]);
    const reportPath = path.join(OUT, 'report.json');
    await reportDownload.saveAs(reportPath);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    check(report.code === 0 && Array.isArray(report.data.list), '导出结构化报表');

    await page.locator('[data-qc="dic:view:config"]').click();
    await page.locator('[data-qc="dic:config:api"]').click();
    check((await page.locator('.dic-wrap').innerText()).includes('/api/death-incidence-check/logs') && (await page.locator('.dic-wrap').innerText()).includes('无真实网关'), 'API 契约与未部署边界如实标注');
    await page.locator('[data-qc="dic:config:perm"]').click();
    check((await page.locator('.dic-wrap').innerText()).includes('沿用现有角色体系'), '权限配置沿用现有角色');
    await page.locator('[data-qc="dic:config:dict"]').click();
    check((await page.locator('.dic-wrap').innerText()).includes('核验规则') && (await page.locator('.dic-wrap').innerText()).includes('逻辑矛盾类型'), '规则字典含类型、状态和核验规则');

    await page.locator('[data-qc="dic:back"]').last().click();
    await page.screenshot({ path: path.join(OUT, 'workbench.png'), fullPage: true });
    const errorsOfThisModule = errors.filter(e => /DIC|dic-|death-incidence/i.test(e));
    check(errorsOfThisModule.length === 0, '全流程无本模块 pageerror：' + JSON.stringify(errorsOfThisModule));
    const result = { passed: count, failed: 0, modulePageErrors: errorsOfThisModule, allPageErrors: errors, screenshots: ['workbench.png'], files: ['list.csv', 'report.json'] };
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2));
    console.log('@@DIC_BROWSER_RESULT@@' + JSON.stringify(result));
  } finally { await context.close(); await browser.close(); }
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
