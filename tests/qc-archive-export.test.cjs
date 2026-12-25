/* 终末画像归档「导出」入口与导出原因回归（方案 8.4 / R29）。
   背景：QCC.actions.arcExport 一直存在，但列表与详情页都没有按钮指向它，
   已归档快照实际导不出来。本测试锁住三件事：
   1. 已归档与待归档记录在列表行与详情页都有导出入口，列表行按钮顺序固定；
   2. 导出原因必填：不填被拦且弹窗不关，填了才写入留痕；
   3. 导出的 CSV 表头带导出原因 / 导出人 / 导出时间，可追溯到这次导出。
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

  const ARCHIVED = 'AR-2026-0003';   /* 种子已归档记录 */
  const PENDING = 'AR-2026-0001';    /* 种子待归档记录 */

  const openExport = async id => {
    await page.evaluate(archiveId => { window.QCC.actions.arcExport(archiveId); }, id);
    await page.waitForSelector('.qcc-modal #arcExportReason');
    return page.locator('.qcc-modal');
  };

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.QCC.reset(); navigateTo('qcc-archives'); });
    await page.waitForSelector('.qca-table');

    await check('列表：每行都有「导出」，待归档保留「质控」，已归档不再有「质控」', async () => {
      const rows = await page.evaluate(() => {
        const pick = id => {
          const tr = Array.from(document.querySelectorAll('.qca-table tbody tr'))
            .find(r => r.textContent.includes(id));
          return tr ? Array.from(tr.querySelectorAll('td:last-child button')).map(b => b.textContent.trim()) : null;
        };
        return { done: pick('AR-2026-0003'), todo: pick('AR-2026-0001') };
      });
      assert.deepEqual(rows.done, ['查看', '导出'], '已归档行操作按钮不符：' + JSON.stringify(rows.done));
      assert.deepEqual(rows.todo, ['查看', '质控', '导出'], '待归档行操作按钮不符：' + JSON.stringify(rows.todo));
    });

    await check('详情页：已归档与待归档记录都有「导出快照」按钮', async () => {
      for (const id of [ARCHIVED, PENDING]) {
        await page.evaluate(archiveId => { navigateTo('qcc-archived|' + archiveId); }, id);
        await page.waitForSelector('.qcc-page[data-page^="qcc-archived"]');
        const hasBtn = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.qcc-page[data-page^="qcc-archived"] .qcc-head-actions button'))
            .some(b => b.textContent.trim() === '导出快照'));
        assert.equal(hasBtn, true, id + ' 详情页应有「导出快照」按钮');
      }
      await page.evaluate(() => { window.QCC.actions.arcBack(); });
      await page.waitForSelector('.qca-table');
    });

    await check('导出弹窗：标题、说明、两种格式与必填原因齐备', async () => {
      const modal = await openExport(ARCHIVED);
      const text = sq(await modal.textContent());
      assert.ok(text.indexOf(sq('导出终末患者画像快照')) >= 0, '弹窗标题不对');
      assert.ok(text.indexOf(sq('导出原因')) >= 0, '缺少导出原因字段');
      assert.ok(text.indexOf(sq('快照详情')) >= 0, '缺少导出范围说明');
      assert.equal(await page.locator('.qcc-modal input[name="arcFmt"]').count(), 2, '应有 PDF / Excel 两个格式');
      /* 快捷标签至少给几个常用事由 */
      const chips = await page.locator('.qcc-modal .qca-reason-chip').count();
      assert.ok(chips >= 4, '快捷原因标签过少：' + chips);
    });

    await check('导出原因必填：留空被拦，弹窗不关闭，且不写留痕', async () => {
      const logsBefore = await page.evaluate(id => window.QCC.findArchive(id).logs.length, ARCHIVED);
      await page.locator('.qcc-modal [data-qcc="arcExportOk"]').click();
      await page.waitForTimeout(150);
      assert.equal(await page.locator('.qcc-modal').count(), 1, '留空原因不应关闭弹窗');
      const logsAfter = await page.evaluate(id => window.QCC.findArchive(id).logs.length, ARCHIVED);
      assert.equal(logsAfter, logsBefore, '被拦的导出不应写留痕');
    });

    await check('快捷标签：点击后追加进文本框，重复点击不叠加', async () => {
      const chip = page.locator('.qcc-modal .qca-reason-chip').first();
      const label = (await chip.textContent()).trim();
      await chip.click();
      let v = await page.locator('.qcc-modal #arcExportReason').inputValue();
      assert.ok(v.indexOf(label) >= 0, '点击标签未填入原因：' + v);
      await chip.click();
      v = await page.locator('.qcc-modal #arcExportReason').inputValue();
      assert.equal(v.split(label).length - 1, 1, '重复点击不应重复追加：' + v);
    });

    await check('填原因后导出 CSV：表头带导出原因/导出人/导出时间，并写留痕', async () => {
      const reason = '市级质控抽查';
      await page.locator('.qcc-modal #arcExportReason').fill(reason);
      await page.locator('.qcc-modal input[name="arcFmt"][value="csv"]').check();

      const logsBefore = await page.evaluate(id => window.QCC.findArchive(id).logs.length, ARCHIVED);
      /* 拦 createObjectURL 读 blob 文本，不依赖 download 事件 */
      const text = await page.evaluate(() => new Promise(resolve => {
        const orig = window.URL.createObjectURL;
        window.URL.createObjectURL = function (blob) {
          blob.text().then(t => { window.URL.createObjectURL = orig; resolve(t); });
          return orig.call(window.URL, blob);
        };
        document.querySelector('.qcc-modal [data-qcc="arcExportOk"]').click();
      }));

      assert.equal(await page.locator('.qcc-modal').count(), 0, '导出后弹窗应关闭');
      const csv = text.replace(/^\uFEFF/, '');
      assert.ok(csv.indexOf(reason) >= 0, 'CSV 未写入导出原因');
      assert.ok(csv.indexOf('导出原因') >= 0, 'CSV 缺少「导出原因」行');
      assert.ok(csv.indexOf('导出人') >= 0, 'CSV 缺少「导出人」行');
      assert.ok(csv.indexOf('导出时间') >= 0, 'CSV 缺少「导出时间」行');
      assert.ok(csv.indexOf(ARCHIVED) >= 0, 'CSV 未带归档编号');

      const logs = await page.evaluate(id => window.QCC.findArchive(id).logs, ARCHIVED);
      assert.equal(logs.length, logsBefore + 1, '导出应追加一条留痕');
      const last = logs[logs.length - 1];
      assert.equal(last.type, '导出');
      assert.ok(last.note.indexOf(reason) >= 0, '留痕应记下导出原因：' + last.note);
    });

    await check('待归档记录可导出：弹窗打开、CSV 正常生成、写留痕且不改变归档状态', async () => {
      const before = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return { status: a.status, logs: a.logs.filter(l => l.type === '导出').length };
      }, PENDING);
      const modal = await openExport(PENDING);
      const modalText = sq(await modal.textContent());
      assert.ok(modalText.indexOf(sq('待归档')) >= 0, '待归档导出弹窗应提示当前为待归档');
      await page.locator('.qcc-modal input[name="arcFmt"][value="csv"]').check();
      await page.locator('.qcc-modal [data-qcc="arcExportOk"]').click();
      await page.waitForTimeout(150);
      assert.equal(await page.locator('.qcc-modal').count(), 1, '未填原因时弹窗不应关闭');
      const reason = '待归档病例讨论';
      await page.locator('.qcc-modal #arcExportReason').fill(reason);
      await page.locator('.qcc-modal input[name="arcFmt"][value="csv"]').check();
      const text = await page.evaluate(() => new Promise(resolve => {
        const orig = window.URL.createObjectURL;
        window.URL.createObjectURL = function (blob) {
          blob.text().then(t => { window.URL.createObjectURL = orig; resolve(t); });
          return orig.call(window.URL, blob);
        };
        document.querySelector('.qcc-modal [data-qcc="arcExportOk"]').click();
      }));
      assert.equal(await page.locator('.qcc-modal').count(), 0, '导出后弹窗应关闭');
      const csv = text.replace(/^\uFEFF/, '');
      assert.ok(csv.indexOf(reason) >= 0, '待归档 CSV 未写入导出原因');
      assert.ok(csv.indexOf(PENDING) >= 0, '待归档 CSV 未带归档编号');
      assert.ok(csv.indexOf(sq('待归档')) >= 0 || csv.indexOf('待质控') >= 0 || csv.indexOf('退回整改') >= 0, '待归档 CSV 应如实写出当前状态');
      const after = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return { status: a.status, logs: a.logs.filter(l => l.type === '导出').length };
      }, PENDING);
      assert.equal(after.status, before.status, '导出不应改变归档状态');
      assert.equal(after.logs, before.logs + 1, '待归档导出应追加一条导出留痕');
    });

    await check('页面无 JS 报错', async () => {
      assert.deepEqual(errors, []);
    });

    console.log('ALL_PASS ' + checks + ' checks');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + (e && e.message || e)); process.exit(1); });
