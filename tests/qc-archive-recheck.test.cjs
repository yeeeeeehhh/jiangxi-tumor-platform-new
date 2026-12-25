/* R24「差异逐项选值并重新校验」回归。
   方案原文（终末质控与画像归档_产品方案.md:239 / :334）：
   「逐字段列出各数据源取值和差异，差异不自动修复，由用户在证据区选定归档取值并重新校验」。
   此前详情页只有「选值 → 按钮置灰」，选完直接归档，**没有重新校验这一步**。
   本测试锁住四件事：
   1. 有差异时详情页出现「重新校验」按钮，初始结论区说明尚未复校；
   2. 只选一部分口径复校：判定未通过，并点明还剩哪几处、为什么；
   3. 全部选齐复校：判定通过、差异归零；
   4. 复校后仍可正常归档，且「重新校验」本身不写入归档、不改状态。
   运行前先起本地静态服务（默认 http://127.0.0.1:8017/app.html），可用 SP_TEST_URL 覆盖。 */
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

  const ID = 'AR-2026-0001';   /* 种子待归档记录，含 2 处跨源差异 */

  const openDetail = async () => {
    await page.evaluate(() => navigateTo('qcc-archives'));
    await page.waitForSelector('.qca-table');
    await page.evaluate(id => { window.QCC.actions.arcOpen(id); }, ID);
    await page.waitForSelector('.qca-qc-form');
    return page.evaluate(id => window.QCC.checkConsistency(id).diffs.map(d => d.key), ID);
  };

  const recheckBox = () => page.evaluate(() =>
    String((document.querySelector('#qcaRecheckBox') || {}).textContent || '').replace(/\s+/g, ''));

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.QCC.reset(); });

    let keys;
    await check('有差异时出现「重新校验」，初始结论提示尚未复校', async () => {
      keys = await openDetail();
      assert.ok(keys.length > 0, '种子记录应有跨源差异');
      assert.equal(await page.locator('[data-qcc="arcRecheckNow"]').count(), 1, '缺少「重新校验」按钮');
      const t = await recheckBox();
      assert.ok(t.indexOf('尚未重新校验') >= 0, t);
      assert.ok(t.indexOf(keys.length + '处差异') >= 0, '初始结论应点明差异数：' + t);
    });

    await check('只选部分口径复校：判定未通过并点明剩余项', async () => {
      await page.locator(`input[name="qcaPick_${keys[0]}"]:not([disabled])`).first().check();
      await page.locator('[data-qcc="arcRecheckNow"]').click();
      await page.waitForTimeout(250);
      const t = await recheckBox();
      assert.ok(t.indexOf('重新校验未通过') >= 0, t);
      assert.ok(t.indexOf('已选定') >= 0 && t.indexOf('待处理') >= 0, t);
      const label = await page.evaluate(k => window.QCC.fieldLabel(k), keys[1]);
      assert.ok(t.indexOf(sq(label)) >= 0, '未点明剩余字段「' + label + '」：' + t);
      assert.ok(t.indexOf('未选定取值') >= 0, '未说明剩余原因：' + t);
    });

    await check('复校不写归档、不改状态', async () => {
      const s = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return { status: a.status, qcResult: a.qcResult, logs: (a.logs || []).length };
      }, ID);
      assert.equal(s.status, '待归档', '复校不应改变归档状态');
      assert.notEqual(s.qcResult, '通过', '复校不应写入质控结果');
    });

    await check('全部选齐后复校通过：差异归零', async () => {
      for (const k of keys.slice(1)) {
        await page.locator(`input[name="qcaPick_${k}"]:not([disabled])`).first().check();
      }
      await page.locator('[data-qcc="arcRecheckNow"]').click();
      await page.waitForTimeout(250);
      const t = await recheckBox();
      assert.ok(t.indexOf('重新校验通过') >= 0, t);
      assert.ok(t.indexOf('差异0处') >= 0 || t.indexOf('差异 0 处') >= 0, '应点明差异归零：' + t);
      const cls = await page.evaluate(() => (document.querySelector('#qcaRecheckBox') || {}).className || '');
      assert.ok(cls.indexOf('qcc-alert-info') >= 0, '通过后结论区应为 info 样式：' + cls);
    });

    await check('复校通过后可正常归档', async () => {
      await page.locator('input[name="arcQcResult"][value="通过"]').check();
      await page.locator('#arcQcNote').fill('按选定口径统一后复校通过。');
      await page.locator('[data-qcc="arcQcSubmit"]').click();
      await page.waitForSelector('.qca-kvgrid');
      const done = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return { qcResult: a.qcResult, status: a.status, logs: (a.logs || []).map(l => l.type) };
      }, ID);
      assert.equal(done.qcResult, '通过');
      assert.equal(done.status, '已归档');
      assert.ok(done.logs.includes('差异选值'), '应留下「差异选值」留痕');
    });

    await check('改选口径后旧复校结论失效，需重新校验', async () => {
      /* AR-2026-0002：选齐 → 复校通过 → 再改选一项，结论应回落到「需重新校验」 */
      await page.evaluate(() => navigateTo('qcc-archives'));
      await page.waitForSelector('.qca-table');
      await page.evaluate(() => window.QCC.actions.arcOpen('AR-2026-0002'));
      await page.waitForSelector('.qca-qc-form');
      const keys3 = await page.evaluate(() => window.QCC.checkConsistency('AR-2026-0002').diffs.map(d => d.key));
      assert.ok(keys3.length > 0, 'AR-2026-0002 应有差异');
      for (const k of keys3) {
        await page.locator(`input[name="qcaPick_${k}"]:not([disabled])`).first().check();
      }
      await page.locator('[data-qcc="arcRecheckNow"]').click();
      await page.waitForTimeout(250);
      assert.ok((await recheckBox()).indexOf('重新校验通过') >= 0, '应先复校通过');

      /* 找一个真正有多个不同取值的字段来改选（有的差异字段只有空值+唯一值，选不了别的） */
      const target = await page.evaluate(() => {
        const c = window.QCC.checkConsistency('AR-2026-0002');
        for (const d of c.diffs) {
          const uniq = new Set((d.values || []).map(x => String(x.value == null ? '' : x.value)).filter(v => v !== ''));
          if (uniq.size > 1) return d.key;
        }
        return null;
      });
      assert.ok(target, '该记录应有含多个可选值的差异字段');
      const other = page.locator(`input[name="qcaPick_${target}"]:not([disabled]):not(:checked)`);
      assert.ok(await other.count() > 0, '该字段应有多个可选值以测试改选');
      await other.first().check();
      await page.waitForTimeout(250);
      const t = await recheckBox();
      assert.ok(t.indexOf('口径已变更') >= 0, '改选后旧结论应失效：' + t);
      assert.ok(t.indexOf('重新校验') >= 0, t);
    });

    await check('未复校直接判定通过会被拦（复校不是可选装饰）', async () => {
      /* 用一条尚未动过的待归档记录；AR-2026-0002 已在上一用例归档 */
      const fresh = await page.evaluate(() => {
        const a = (window.QCC.db.archives || []).find(x =>
          x.status === '待归档' && (window.QCC.checkConsistency(x.id) || {}).diffs
          && window.QCC.checkConsistency(x.id).diffs.length > 0);
        return a ? a.id : null;
      });
      assert.ok(fresh, '应还有带差异的待归档记录');
      /* 清掉模块级复校缓存：本用例要验证「没点过重新校验」的情形，
         缓存若来自前序用例会让判定被放行 */
      await page.evaluate(() => { try { window.QCC.__clearRecheck && window.QCC.__clearRecheck(); } catch (e) {} });
      await page.evaluate(() => navigateTo('qcc-archives'));
      await page.waitForSelector('.qca-table');
      await page.evaluate(id => window.QCC.actions.arcOpen(id), fresh);
      await page.waitForSelector('.qca-qc-form');
      const keys2 = await page.evaluate(id => window.QCC.checkConsistency(id).diffs.map(d => d.key), fresh);
      assert.ok(keys2.length > 0, fresh + ' 应有差异');
      for (const k of keys2) {
        await page.locator(`input[name="qcaPick_${k}"]:not([disabled])`).first().check();
      }
      await page.evaluate(() => {
        window.__toasts = [];
        const orig = window.toast;
        window.toast = function (msg, type) { window.__toasts.push(String(msg)); return orig && orig(msg, type); };
      });
      await page.locator('input[name="arcQcResult"][value="通过"]').check();
      await page.locator('#arcQcNote').fill('未复校就提交。');
      await page.locator('[data-qcc="arcQcSubmit"]').click();
      await page.waitForTimeout(400);
      const s = await page.evaluate(id => ({
        status: window.QCC.findArchive(id).status,
        qcResult: window.QCC.findArchive(id).qcResult,
        toasts: window.__toasts || [],
        box: String((document.querySelector('#qcaRecheckBox') || {}).textContent || '').replace(/\s+/g, '')
      }), fresh);
      assert.notEqual(s.status, '已归档', '未复校不应归档');
      assert.notEqual(s.qcResult, '通过', '未复校不应判定通过');
      assert.ok(s.toasts.some(t => t.indexOf('重新校验') >= 0), '应提示先做重新校验：' + JSON.stringify(s.toasts));
      assert.ok(s.box.indexOf('尚未通过重新校验') >= 0, '结论区应转为未复校：' + s.box);
    });

    await check('无差异记录不出现「重新校验」按钮', async () => {
      /* AR-2026-0004 种子为无跨源差异记录 */
      await page.evaluate(() => navigateTo('qcc-archives'));
      await page.waitForSelector('.qca-table');
      await page.evaluate(() => window.QCC.actions.arcOpen('AR-2026-0004'));
      await page.waitForSelector('.qca-qc-form');
      const n = await page.evaluate(() => ({
        diffs: window.QCC.checkConsistency('AR-2026-0004').diffs.length,
        btn: document.querySelectorAll('[data-qcc="arcRecheckNow"]').length
      }));
      assert.equal(n.diffs, 0, '该种子记录应无差异');
      assert.equal(n.btn, 0, '无差异时不应出现「重新校验」');
    });

    await check('页面无 JS 报错', async () => {
      assert.deepEqual(errors, []);
    });

    console.log('ALL_PASS ' + checks + ' checks');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + (e && e.message || e)); process.exit(1); });
