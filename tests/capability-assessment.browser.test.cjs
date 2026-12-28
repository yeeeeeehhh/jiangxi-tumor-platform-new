'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'D:\\npm-global\\node_modules\\@playwright\\cli\\node_modules\\playwright');
const CHROME = process.env.PLAYWRIGHT_CHROMIUM || 'C:\\Users\\admin\\AppData\\Local\\ms-playwright\\chromium-1255\\chrome-win64\\chrome.exe';
const BASE = process.env.APP_URL || 'http://127.0.0.1:8017/app.html';
const OUT = path.join(__dirname, 'capability-assessment-output');
fs.mkdirSync(OUT, { recursive: true });
let count = 0;
const check = (condition, name) => { assert.ok(condition, name); count++; console.log('PASS ' + name); };

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', acceptDownloads: true
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const reports = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('jx.caw.db.v1')))).reports;
  const dialog = () => page.locator('.cpa-dialog');
  const pageText = async () => page.locator('.cpa-page').innerText();
  const row = (name, period) => page.locator('tr[data-cpa-report]').filter({ has: page.locator('.cpa-org-name', { hasText: name }) }).filter({ hasText: period || '' }).first();
  const detailOf = (name, period) => row(name, period).getByRole('button', { name: '详情', exact: true });
  try {
    await page.goto(BASE + '#cap-assessment', { waitUntil: 'domcontentloaded' });
    await page.locator('.cpa-page').waitFor();
    check(await page.locator('.filter-toolbar').count() === 1, '顶部为一行筛选栏');
    check(await page.locator('#cpa-filter-org').count() === 1 && await page.locator('#cpa-filter-period').count() === 1, '仅提供机构与统计周期筛选');
    check(await page.locator('#cpa-filter-status').count() === 0, '无额外状态筛选');
    check(await page.locator('tr[data-cpa-report]').count() === 2, '报告以标准列表展示');
    const heads = await page.locator('table.cpa-table thead').innerText();
    ['机构名称','统计周期','总评分','同周期排名','对标标杆机构','生成时间','操作'].forEach(t => check(heads.includes(t), '列头包含' + t));
    check(!heads.includes('审核状态'), '列表不含审核状态列');
    check(await page.locator('table.cpa-table').getByRole('button', { name: '审核', exact: true }).count() === 0, '列表无审核入口');
    check(!heads.includes('版本'), '列表不含版本列');
    check(await page.locator('.cpa-latest').count() === 0, '列表不含最新版本标记');
    check(await row('省肿瘤医院', '2026Q1').getByRole('button', { name: '导出 Word', exact: true }).count() === 1, '行内提供 Word 导出');
    check(await row('省肿瘤医院', '2026Q1').getByRole('button', { name: '导出 PDF', exact: true }).count() === 1, '行内提供 PDF 导出');
    check(await page.getByRole('button', { name: /重新生成|生成新版本/ }).count() === 0, '页面无重新生成或新版本入口');

    await detailOf('省肿瘤医院', '2026Q1').click();
    await dialog().waitFor();
    let text = await dialog().innerText();
    ['报告信息','各维度得分','对比图表','总评分','同周期排名','对标标杆机构','生成时间'].forEach(t => check(text.includes(t), '详情包含' + t));
    check(!text.includes('审核') && await dialog().getByRole('button', { name: '审核', exact: true }).count() === 0, '详情不含审核信息与审核入口');
    check(text.includes('技术能力') && text.includes('医疗质量') && text.includes('收治难度'), '详情展示三项维度得分');
    check(await dialog().locator('svg.cpa-compare-chart').count() === 1, '详情仅展示一个对比图表');
    check(await dialog().locator('svg.cpa-radar,.cpa-rank-item,.cpa-dims,details.cpa-fold').count() === 0, '详情无雷达图、排名条、维度卡与折叠明细');
    check(!text.includes('证据快照') && !text.includes('评分构成') && !text.includes('历史版本'), '详情不含额外明细');
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'hidden' });

    await page.locator('#cpa-filter-org').selectOption('JX-A02');
    check(await page.locator('tr[data-cpa-report]').count() === 1 && (await row('市第一人民医院', '2026Q1').innerText()).includes('70.8'), '按机构筛选生效');
    await page.locator('#cpa-filter-period').selectOption('2025Q3');
    check(await page.locator('tr[data-cpa-report]').count() === 0 && (await pageText()).includes('暂无符合条件的评估报告'), '按周期筛选生效并显示空态');
    await page.locator('.cpa-filterbar').getByRole('button', { name: '重置', exact: true }).click();
    check(await page.locator('tr[data-cpa-report]').count() === 2, '重置恢复全部报告');

    await page.locator('.cpa-filterbar').getByRole('button', { name: '生成评估报告', exact: true }).click();
    await dialog().waitFor();
    check(await page.locator('#cpa-gen-check').count() === 0 && await dialog().getByRole('button', { name: '前置校验', exact: true }).count() === 0, '生成弹窗只有机构、周期与生成按钮');
    await page.locator('#cpa-gen-org').selectOption('JX-A03');
    await page.locator('#cpa-gen-period').selectOption('2026Q1');
    await dialog().locator('button[form="cpa-generation"]').click();
    await dialog().waitFor({ state: 'hidden' });
    const created = (await reports()).find(r => r.orgCode === 'JX-A03' && r.period === '2026Q1');
    check(created && created.totalScore === 50 && created.rank === 3 && created.benchmarkOrg === 'JX-A01', '生成报告包含得分、排名与标杆');

    const beforeBad = (await reports()).length;
    await page.locator('#cpa-filter-org').selectOption('JX-A01');
    await page.locator('#cpa-filter-period').selectOption('2025Q3');
    await page.locator('.cpa-filterbar').getByRole('button', { name: '生成评估报告', exact: true }).click();
    await dialog().waitFor();
    await dialog().locator('button[form="cpa-generation"]').click();
    await page.locator('#cpa-form-error').waitFor({ state: 'visible' });
    check((await page.locator('#cpa-form-error').innerText()).includes('技术开展') && (await reports()).length === beforeBad, '缺数据时提示原因且不生成报告');
    await dialog().getByRole('button', { name: '取消', exact: true }).click();

    await page.locator('#cpa-filter-org').selectOption('JX-A02');
    await page.locator('#cpa-filter-period').selectOption('2026Q1');
    await page.waitForFunction(() => document.querySelectorAll('tr[data-cpa-report]').length === 1 && !!document.querySelector('tr[data-cpa-report] .cpa-org-name') && document.querySelector('tr[data-cpa-report] .cpa-org-name').innerText.includes('市第一人民医院'));
    check(await page.locator('tr[data-cpa-report]').getByRole('button', { name: '审核', exact: true }).count() === 0, '报告列表无审核入口');

    await page.locator('.cpa-filterbar').getByRole('button', { name: '生成评估报告', exact: true }).click();
    await page.locator('#cpa-gen-org').selectOption('JX-A02');
    await page.locator('#cpa-gen-period').selectOption('2026Q1');
    await dialog().locator('button[form="cpa-generation"]').click();
    await dialog().waitFor({ state: 'hidden' });
    const latest = (await reports()).filter(r => r.orgCode === 'JX-A02' && r.period === '2026Q1').sort((a,b) => String(b.generatedAt).localeCompare(String(a.generatedAt)))[0];
    check(!!latest, '同机构同周期可再次生成报告');
    const latestRow = page.locator('tr[data-cpa-report="' + latest.reportId + '"]');
    const [download] = await Promise.all([page.waitForEvent('download'), latestRow.getByRole('button', { name: '导出 Word', exact: true }).click()]);
    check(download.suggestedFilename().endsWith('_JX-A02_2026Q1_' + latest.version + '.doc'), 'Word 导出文件名含版本号');
    const docPath = path.join(OUT, 'report-score.doc');
    await download.saveAs(docPath);
    const document = fs.readFileSync(docPath, 'utf8');
    check(['专科能力综合评分与对标报告','总评分','排名','对标标杆机构'].every(s => document.includes(s)), 'Word 包含评分、排名与对标');
    check(!document.includes('审核状态') && !document.includes('审核结论') && !document.includes('审核意见'), 'Word 不含审核状态与审核结论');
    check(document.includes('评分口径') && document.includes('同周期机构对标（') && document.includes('证据快照'),
      'Word 保留评分依据、对标和证据快照');

    await page.evaluate(() => {
      window.__pdf = { html: '', printed: 0 };
      window.open = () => ({ document: { write(h) { window.__pdf.html += h; }, close() {} }, focus() {}, print() { window.__pdf.printed += 1; } });
    });
    await latestRow.getByRole('button', { name: '导出 PDF', exact: true }).click();
    await page.waitForFunction(() => window.__pdf && window.__pdf.printed === 1);
    check((await page.evaluate(() => window.__pdf.html)).includes('@page{size:A4'), 'PDF 导出打开 A4 打印预览');
    check(!(await page.evaluate(() => window.__pdf.html)).includes('审核状态'), 'PDF 不含审核状态');

    await page.locator('#cpa-filter-org').selectOption('');
    await page.locator('#cpa-filter-period').selectOption('');
    await page.locator('.cpa-page').waitFor();
    await page.screenshot({ path: path.join(OUT, 'page-desktop.png'), fullPage: true });
    await detailOf('市第一人民医院', '2026Q1').click();
    await dialog().waitFor();
    await page.screenshot({ path: path.join(OUT, 'page-detail.png') });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(OUT, 'page-mobile.png'), fullPage: true });
    const overflow = await page.evaluate(() => ({ body: document.documentElement.scrollWidth, viewport: innerWidth }));
    check(overflow.body <= overflow.viewport + 1, '窄屏无页面级横向溢出');
    check(errors.length === 0, '全流程无 pageerror：' + JSON.stringify(errors));
    const result = { passed: count, failed: 0, pageErrors: errors, url: BASE + '#cap-assessment', screenshots: ['page-desktop.png','page-detail.png','page-mobile.png'], downloadedReport: 'report-score.doc' };
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2));
    console.log('@@DSH_RESULT@@' + JSON.stringify(result));
  } finally {
    await context.close();
    await browser.close();
  }
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
