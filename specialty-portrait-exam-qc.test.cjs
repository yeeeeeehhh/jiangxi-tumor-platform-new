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
      assert.deepEqual(th, ['时间', '类型', '项目', '来源', '结果（结论）', '可信度', '质量评分', '操作']);
    });

    await check('6 条记录各有可信度徽标与评分条，汇总行给出平均分与可信度分布', async () => {
      assert.equal(await page.locator('#spExamBody_' + pid + ' tr').count(), 6);
      assert.equal(await page.locator('#spExamBody_' + pid + ' .sp-conf').count(), 6);
      assert.equal(await page.locator('#spExamBody_' + pid + ' .sp-qscore').count(), 6);
      const sum = await page.locator('.sp-exam-sum').first().textContent();
      assert.ok(/平均质量评分 99 分/.test(sum), sum);
      assert.ok(sum.includes('可信度：高'));
    });

    await check('质量评分只看必填字段齐全度：检查齐全 100 分 A 档，缺逐项明细的检验 92 分 B 档', async () => {
      const rows = await page.locator('#spExamBody_' + pid + ' tr').evaluateAll(rs => rs.map(r => ({ score: r.dataset.score, title: r.querySelector('.sp-qscore').getAttribute('title'), cls: r.querySelector('.sp-qscore').className })));
      assert.deepEqual(rows.map(r => r.score), ['100', '100', '92', '100', '100', '100']);
      assert.ok(rows[0].title.includes('A 档：必填字段已填 13 / 13 项，字段齐全'), rows[0].title);
      assert.equal(rows[0].cls, 'sp-qscore high');
      assert.ok(rows[2].title.includes('B 档：必填字段已填 11 / 12 项，缺：检验逐项明细'), rows[2].title);
      assert.equal(rows[2].cls, 'sp-qscore mid');
    });

    await check('筛选条只保留 类型 / 质量评分 / 开始日期 / 结束日期 / 关键字', async () => {
      const ids = await page.evaluate(p => {
        const bar = document.querySelector('#spExamBody_' + p).closest('.panel').querySelector('.sp-exam-bar');
        return Array.from(bar.querySelectorAll('select,input')).map(el => el.id);
      }, pid);
      assert.deepEqual(ids, ['spExam_K_' + pid, 'spExam_Q_' + pid, 'spExam_From_' + pid, 'spExam_To_' + pid, 'spExam_Q2_' + pid]);
    });

    await check('类型筛选：只剩检查 3 条，计数同步', async () => {
      await page.selectOption('#spExam_K_' + pid, '检查');
      assert.equal(await vis(), 3);
      assert.ok((await page.textContent('#spExamCount_' + pid)).includes('3 / 6'));
      await page.click('text=重置');
      assert.equal(await vis(), 6);
    });

    await check('质量评分档筛选：A 档均为字段齐全的 100 分，B 档仅有缺项记录，可与关键字叠加', async () => {
      await page.selectOption('#spExam_Q_' + pid, 'A');
      assert.equal(await vis(), 5);
      const scores = await page.locator('#spExamBody_' + pid + ' tr:visible').evaluateAll(rs => rs.map(r => Number(r.dataset.score)));
      scores.forEach(s => assert.equal(s, 100));
      await page.fill('#spExam_Q2_' + pid, '标志物');
      assert.equal(await vis(), 1);
      assert.ok((await page.locator('#spExamBody_' + pid + ' tr:visible').textContent()).includes('肿瘤标志物'));
      await page.click('text=重置');
      await page.selectOption('#spExam_Q_' + pid, 'B');
      assert.equal(await vis(), 1);
      assert.ok((await page.locator('#spExamBody_' + pid + ' tr:visible').textContent()).includes('病理'));
      assert.equal(await page.locator('#spExamBody_' + pid + ' tr:visible').getAttribute('data-score'), '92');
      await page.selectOption('#spExam_Q_' + pid, 'C');
      assert.equal(await vis(), 0);
      assert.ok((await page.textContent('#spExamCount_' + pid)).includes('0 / 6'));
      await page.click('text=重置');
    });

    await check('外省转档记录被判为低可信度（TE013）', async () => {
      await page.evaluate(() => window._spOpenDetail('TE013'));
      const tr = page.locator('#spExamBody_TE013 tr').filter({ hasText: '外省术后病理' });
      assert.equal(await tr.count(), 1);
      const tip = await tr.locator('.sp-conf').getAttribute('title');
      assert.ok((await tr.textContent()).includes('浙江大学医学院附属第一医院'));
      assert.ok(tip.includes('外院/转档'), tip);
      await page.evaluate(() => window._spOpenDetail('TE001'));
    });

    await check('关键字筛选', async () => {
      await page.fill('#spExam_Q2_' + pid, '标志物');
      assert.equal(await vis(), 1);
      assert.ok((await page.locator('#spExamBody_' + pid + ' tr:visible').textContent()).includes('肿瘤标志物'));
      assert.ok((await page.textContent('#spExamCount_' + pid)).includes('1 / 6'));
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
      assert.ok(txt.includes('结论小结'));
      assert.ok(!txt.includes('数据质量与可信度'));
      await mask.locator('.spvw-x').click();
    });

    await check('缺必填字段按比例扣分并归入 C 档；abn=false 算已填，可信度仍独立判定', async () => {
      await page.evaluate(() => {
        window.SP_EXAMS.TE001.push({ d: '2026-12-01', k: '检验', n: '缺项测试', org: '测试医院', r: '结果摘要', y: '结论', rid: 'TEST-001', abn: false, review: '', tech: '', sno: '', items: [] });
        window._spOpenDetail('TE001');
      });
      const row = page.locator('#spExamBody_TE001 tr').filter({ hasText: '缺项测试' });
      assert.equal(await row.getAttribute('data-score'), '67');
      assert.equal(await row.locator('.sp-qscore').getAttribute('class'), 'sp-qscore low');
      const tip = await row.locator('.sp-qscore').getAttribute('title');
      assert.ok(tip.includes('C 档：必填字段已填 8 / 12 项'), tip);
      ['审核医师', '技师签名', '样本号', '检验逐项明细'].forEach(label => assert.ok(tip.includes(label), tip));
      assert.equal((await row.locator('.sp-conf').textContent()).trim(), '中');
      await page.evaluate(() => { window.SP_EXAMS.TE001.pop(); window._spOpenDetail('TE001'); window._spExamReset('TE001'); });
      assert.equal(await page.locator('#spExamBody_TE001 tr').count(), 6);
    });

    await check('无 pageerror', async () => { assert.deepEqual(errors, []); });
    await page.evaluate(() => window._spExamReset('TE001'));
    await page.locator('#spExamBody_TE001').evaluate(el => el.closest('.panel').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(output, 'exam-qc.png') });
    console.log('ALL_PASS ' + checks);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });

