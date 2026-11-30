/* 检查检验记录：筛选 + 可信度 + 质量评分 的浏览器回归。运行本地服务后执行。 */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.env.SP_BROWSER_CHANNEL || 'chrome', headless: true });
  const output = path.join(__dirname, 'portrait-exam-qa');
  fs.mkdirSync(output, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let checks = 0;
  const check = async (name, run) => { await run(); checks++; console.log('PASS ' + name); };
  const pid = 'TE001';
  const vis = () => page.locator('#spExamBody_' + pid + ' tr:visible').count();
  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => navigateTo('sp-patients'));
    await page.evaluate(() => window._spOpenDetail('TE001'));

    await check('表头新增可信度与质量评分两列', async () => {
      const th = await page.evaluate(p => {
        const tb = document.getElementById('spExamBody_' + p);
        return Array.from(tb.parentNode.querySelectorAll('thead th')).map(t => t.textContent.trim());
      }, pid);
      assert.deepEqual(th, ['时间', '类型', '项目', '结果（结论）', '可信度', '质量评分', '操作']);
    });

    await check('6 条记录各有可信度徽标与评分条，汇总行给出平均分与可信度分布', async () => {
      assert.equal(await page.locator('#spExamBody_' + pid + ' tr').count(), 6);
      assert.equal(await page.locator('#spExamBody_' + pid + ' .sp-conf').count(), 6);
      assert.equal(await page.locator('#spExamBody_' + pid + ' .sp-qscore').count(), 6);
      const sum = await page.locator('.sp-exam-sum').first().textContent();
      assert.ok(/平均质量评分 \d+ 分/.test(sum), sum);
      assert.ok(sum.includes('可信度：高'));
    });

    await check('类型筛选：只剩检查 3 条，计数同步', async () => {
      await page.selectOption('#spExam_K_' + pid, '检查');
      assert.equal(await vis(), 3);
      assert.ok((await page.textContent('#spExamCount_' + pid)).includes('3 / 6'));
      await page.click('text=重置');
      assert.equal(await vis(), 6);
    });

    await check('可信度筛选：TE001 无低可信度记录时筛出 0 条且计数正确', async () => {
      await page.selectOption('#spExam_C_' + pid, '低');
      assert.equal(await vis(), 0);
      assert.ok((await page.textContent('#spExamCount_' + pid)).includes('0 / 6'));
      await page.click('text=重置');
      await page.selectOption('#spExam_C_' + pid, '中');
      const n = await vis();
      assert.ok(n > 0, '中可信度应有记录');
      const levels = await page.locator('#spExamBody_' + pid + ' tr:visible').evaluateAll(rs => rs.map(r => r.dataset.conf));
      levels.forEach(l => assert.equal(l, '中'));
      await page.click('text=重置');
    });

    await check('外省转档记录被判为低可信度（TE013）', async () => {
      await page.evaluate(() => window._spOpenDetail('TE013'));
      await page.selectOption('#spExam_C_TE013', '低');
      assert.equal(await page.locator('#spExamBody_TE013 tr:visible').count(), 1);
      const tr = page.locator('#spExamBody_TE013 tr:visible').first();
      assert.ok((await tr.textContent()).includes('浙江大学医学院附属第一医院'));
      const tip = await tr.locator('.sp-conf').getAttribute('title');
      assert.ok(tip.includes('外院/转档'), tip);
      await page.evaluate(() => window._spOpenDetail('TE001'));
    });

    await check('质量评分档 + 关键字叠加筛选', async () => {
      await page.selectOption('#spExam_Q_' + pid, 'A');
      const n = await vis();
      assert.ok(n > 0 && n < 6, 'A 档条数 ' + n);
      const scores = await page.locator('#spExamBody_' + pid + ' tr:visible').evaluateAll(rs => rs.map(r => Number(r.dataset.score)));
      scores.forEach(s => assert.ok(s >= 90));
      await page.fill('#spExam_Q2_' + pid, '标志物');
      assert.equal(await vis(), 1);
      assert.ok((await page.locator('#spExamBody_' + pid + ' tr:visible').textContent()).includes('肿瘤标志物'));
      await page.click('text=重置');
    });

    await check('日期区间筛选', async () => {
      await page.fill('#spExam_From_' + pid, '2026-06-01');
      await page.dispatchEvent('#spExam_From_' + pid, 'change');
      assert.equal(await vis(), 2);
      await page.click('text=重置');
      assert.equal(await vis(), 6);
    });

    await check('筛掉部分后点「查看结果」，弹窗仍是该行自己的报告', async () => {
      await page.fill('#spExam_Q2_' + pid, '血常规');
      const row = page.locator('#spExamBody_' + pid + ' tr:visible').first();
      assert.equal(await row.getAttribute('data-d'), '2026-08-20');
      await row.locator('button').click();
      const mask = page.locator('.spvw-mask');
      await mask.waitFor();
      const txt = await mask.textContent();
      assert.ok(txt.includes('血常规+生化（化疗第3周期前）'), txt.slice(0, 200));
      assert.ok(txt.includes('数据质量与可信度'));
      assert.ok(txt.includes('完整性') && txt.includes('结构化') && txt.includes('规范性') && txt.includes('可追溯'));
      assert.ok(txt.includes('可信度判定依据'));
      await mask.locator('.spvw-x').click();
    });

    await check('弹窗内评分与表格一致', async () => {
      await page.click('text=重置');
      const score = await page.locator('#spExamBody_' + pid + ' tr[data-d="2026-01-19"]').getAttribute('data-score');
      await page.locator('#spExamBody_' + pid + ' tr[data-d="2026-01-19"] button').click();
      const mask = page.locator('.spvw-mask');
      await mask.waitFor();
      assert.ok((await mask.textContent()).includes(score + ' 分'), score);
      await mask.locator('.spvw-x').click();
    });

    await check('无 pageerror', async () => { assert.deepEqual(errors, []); });
    await page.evaluate(() => window._spExamReset('TE001'));
    const clip = await page.locator('#spExamBody_TE001').evaluate(el => {
      const r = el.closest('.panel').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 640) };
    });
    await page.screenshot({ path: path.join(output, 'exam-qc.png'), clip });
    console.log('ALL_PASS ' + checks);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });

