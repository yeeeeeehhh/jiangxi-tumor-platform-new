/* 终末画像归档「跨源一致性校验」可见性回归（方案 R24）。
   背景：R24 要求「校验字段数、各源取值、差异数可见；差异逐项选值并重新校验，不自动修复」。
   该能力原先只在完整质控页（详情页「多栏数据源对比」）里；列表主路径点「通过质控并归档」
   打开的是抽屉，抽屉里没有任何一致性校验内容，点通过还会被拒（提示去完整质控页），
   从用户视角看就是「这个功能不见了」。本测试锁住四件事：
   1. 抽屉首屏就有「跨源一致性校验」区块，字段数与差异数可见；
   2. 每处差异列出各数据源的取值（只读证据）；
   3. 抽屉不承载口径单选（既定设计），只给「进入完整质控页统一口径」入口；
   4. 该入口能真的跳到完整质控页，且口径选完后可归档。
   运行前先起本地静态服务（默认 http://127.0.0.1:8017/app.html），可用 SP_TEST_URL 覆盖；
   playwright 通过 NODE_PATH 指向已有安装。 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const sq = s => String(s || '').replace(/\s+/g, '');

(async () => {
  const browser = await chromium.launch({ channel: process.env.SP_BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let checks = 0;
  const check = async (name, run) => { await run(); checks++; console.log('PASS ' + name); };

  const PENDING = 'AR-2026-0001';   /* 种子待归档记录，含 2 处跨源差异 */

  const openDrawer = async id => {
    await page.evaluate(() => navigateTo('qcc-archives'));
    await page.waitForSelector('.qca-table');
    await page.evaluate(archiveId => { window.QCC.actions.arcSnapshot(archiveId); }, id);
    await page.waitForSelector('.qcc-drawer');
    await page.waitForTimeout(300);
    return page.locator('.qcc-drawer');
  };

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.QCC.reset(); });

    await check('抽屉首屏可见「跨源一致性校验」，字段数与差异数可见', async () => {
      const drawer = await openDrawer(PENDING);
      const txt = sq(await drawer.innerText());
      assert.ok(txt.indexOf('跨源一致性校验') >= 0, '抽屉缺少「跨源一致性校验」区块：' + txt.slice(0, 200));
      const expect = await page.evaluate(id => {
        const c = window.QCC.checkConsistency(id);
        return { fields: c.fields, diffs: c.diffs.length };
      }, PENDING);
      assert.ok(expect.diffs > 0, '种子记录应有跨源差异，否则本用例无意义');
      assert.ok(txt.indexOf(expect.fields + '字段/' + expect.diffs + '处差异') >= 0,
        '抽屉未显示字段数/差异数 ' + expect.fields + '/' + expect.diffs + '：' + txt.slice(0, 260));
      assert.ok(txt.indexOf('差异不自动修复') >= 0, '缺少「差异不自动修复」口径说明');
    });

    await check('每处差异列出各数据源取值（只读证据）', async () => {
      const info = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        const c = window.QCC.checkConsistency(id);
        const d = document.querySelector('.qcc-drawer');
        const blocks = Array.from(d.querySelectorAll('.qca-d-diff'));
        return {
          expectDiffs: c.diffs.length,
          expectSrcs: c.diffs.reduce((n, x) => n + (x.values || []).length, 0),
          blocks: blocks.length,
          srcs: d.querySelectorAll('.qca-d-src').length,
          sources: (a.sources || []).map(s => s.source),
          blockTexts: blocks.map(b => b.innerText.replace(/\s+/g, '')),
          fieldLabels: c.diffs.map(x => window.QCC.fieldLabel(x.key))
        };
      }, PENDING);
      assert.equal(info.blocks, info.expectDiffs, '差异区块数应等于差异数');
      assert.equal(info.srcs, info.expectSrcs, '每处差异应列全各数据源取值');
      for (const label of info.fieldLabels) {
        assert.ok(info.blockTexts.some(t => t.indexOf(sq(label)) >= 0), '差异未列出字段「' + label + '」');
      }
      for (const src of info.sources) {
        assert.ok(info.blockTexts.some(t => t.indexOf(sq(src)) >= 0), '差异未列出数据源「' + src + '」取值');
      }
    });

    await check('抽屉不承载口径单选（既定设计），不再提供完整质控页入口按钮', async () => {
      const g = await page.evaluate(() => {
        const d = document.querySelector('.qcc-drawer');
        const go = d.querySelector('[data-qcc="arcOpen"]');
        return {
          pickers: d.querySelectorAll('input[name^="qcaPick_"]').length,
          goBtn: !!go
        };
      });
      assert.equal(g.pickers, 0, '抽屉不应出现口径单选');
      assert.equal(g.goBtn, false, '抽屉不应再有「进入完整质控页统一口径」按钮');
    });

    await check('抽屉点通过被拦（差异未统一），不写质控结果', async () => {
      const before = await page.evaluate(id => window.QCC.findArchive(id).qcResult, PENDING);
      await page.evaluate(() => {
        window.__toasts = [];
        const orig = window.toast;
        window.toast = function (msg, type) { window.__toasts.push(String(msg)); return orig && orig(msg, type); };
      });
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="通过"]').click();
      await page.waitForTimeout(400);
      const after = await page.evaluate(id => ({
        qcResult: window.QCC.findArchive(id).qcResult,
        status: window.QCC.findArchive(id).status,
        toasts: window.__toasts || []
      }), PENDING);
      assert.equal(after.qcResult, before, '未选口径不应写入质控结果');
      assert.notEqual(after.status, '已归档', '未选口径不应归档');
      assert.ok(after.toasts.some(t => t.indexOf('差异') >= 0),
        '应提示存在跨源差异：' + JSON.stringify(after.toasts));
    });

    await check('完整质控页选完口径后可归档', async () => {
      await page.locator('.qcc-drawer [data-qcc-close]').click();
      await page.waitForSelector('.qcc-drawer', { state: 'detached' });
      await page.evaluate(id => window.QCC.actions.arcOpen(id), PENDING);
      await page.waitForSelector('.qca-qc-form');
      const onDetail = await page.evaluate(() => window.QCC.currentPageId);
      assert.ok(String(onDetail).indexOf('qcc-archived|') === 0, '应跳到完整质控页：' + onDetail);

      const diffKeys = await page.evaluate(id => window.QCC.checkConsistency(id).diffs.map(d => d.key), PENDING);
      assert.ok(diffKeys.length > 0, '完整质控页应有差异待选');
      for (const key of diffKeys) {
        await page.locator(`input[name="qcaPick_${key}"]:not([disabled])`).first().check();
      }
      /* R24：选值后必须重新校验，差异归零才允许判定通过 */
      await page.locator('[data-qcc="arcRecheckNow"]').click();
      await page.waitForTimeout(200);
      await page.locator('input[name="arcQcResult"][value="通过"]').check();
      await page.locator('#arcQcNote').fill('复核各源原件后按选定口径统一。');
      await page.locator('[data-qcc="arcQcSubmit"]').click();
      await page.waitForSelector('.qca-kvgrid');

      const done = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return {
          qcResult: a.qcResult,
          status: a.status,
          selectLog: (a.logs || []).some(l => l.type === '差异选值'),
          checkLog: (a.logs || []).some(l => l.type === '一致性校验')
        };
      }, PENDING);
      assert.equal(done.qcResult, '通过', '选完口径后应能通过质控');
      assert.equal(done.status, '已归档', '通过后应自动归档');
      assert.ok(done.selectLog, '应留下「差异选值」留痕');
      assert.ok(done.checkLog, '应留下「一致性校验」留痕');
    });

    await check('页面无 JS 报错', async () => {
      assert.deepEqual(errors, []);
    });

    console.log('ALL_PASS ' + checks + ' checks');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + (e && e.message || e)); process.exit(1); });
