/* 患者专科画像 · 生成画像快照弹窗：「生成最终快照」勾选 的浏览器回归。
   覆盖两点：① 快照阶段标注（终末最终 / 事中）在弹窗、历史列表、详情一致；
   ② 勾选生成会同步登记到 数据质控中心 ▸ 终末画像归档 ▸ 终末质控与画像归档，且可在该模块完成质控归档。
   运行前先起本地静态服务（默认 http://127.0.0.1:8017/app.html），
   可用 SP_TEST_URL 覆盖；playwright 通过 NODE_PATH 指向已有安装。 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.env.SP_BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let checks = 0;
  const check = async (name, run) => { await run(); checks++; console.log('PASS ' + name); };
  const openGen = async () => {
    await page.locator('.sp-patient-strip button', { hasText: '生成画像快照' }).click();
    await page.waitForSelector('#spSnapFinalRow');
  };
  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { navigateTo('sp-patients'); window._spOpenDetail('TE001'); });
    await page.waitForSelector('.sp-patient-strip');

    await check('弹窗内出现「生成最终快照」勾选项，默认不勾选且默认名为画像快照', async () => {
      await openGen();
      assert.equal(await page.locator('#spSnapFinal').isChecked(), false);
      assert.ok((await page.locator('#spSnapFinalRow').textContent()).includes('生成最终快照'));
      const name = await page.locator('#spSnapName').inputValue();
      assert.ok(name.includes('画像快照 V') && !name.includes('最终'), name);
    });

    await check('勾选后默认名切为「最终画像快照」，取消勾选还原', async () => {
      await page.locator('#spSnapFinal').check();
      assert.ok((await page.locator('#spSnapName').inputValue()).includes('最终画像快照'));
      assert.ok(await page.locator('#spSnapFinalRow.on').count());
      await page.locator('#spSnapFinal').uncheck();
      assert.ok(!(await page.locator('#spSnapName').inputValue()).includes('最终'));
    });

    await check('勾选生成：记为终末最终并同步到终末画像归档（同瘤例既有记录补齐）', async () => {
      await page.evaluate(() => { if (window.QCC) window.QCC.reset(); });
      await page.locator('#spSnapFinal').check();
      await page.locator('[data-snap-ok]').click();
      await page.waitForSelector('#spSnapFinalRow', { state: 'detached' });
      const snap = await page.evaluate(() => window._spSnapshots[window._spSnapshots.length - 1]);
      assert.equal(snap.stage, '终末最终');
      assert.equal(snap.isFinal, true);
      assert.equal(snap.archiveId, 'AR-2026-0001');

      /* 未勾选生成：仍为事中，不写入 archiveId */
      await openGen();
      await page.locator('[data-snap-ok]').click();
      await page.waitForSelector('#spSnapFinalRow', { state: 'detached' });
      const snap2 = await page.evaluate(() => window._spSnapshots[window._spSnapshots.length - 1]);
      assert.equal(snap2.stage, '事中');
      assert.equal(snap2.archiveId, undefined);
    });

    await check('历史快照弹窗：表头含阶段，行内标签区分终末最终与事中', async () => {
      await page.locator('.sp-patient-strip button', { hasText: '历史快照' }).click();
      await page.waitForSelector('.sp-snap-list-table');
      const heads = await page.evaluate(() => Array.from(document.querySelectorAll('.sp-snap-list-table thead th')).map(t => t.textContent.trim()));
      assert.ok(heads.some(h => h.includes('阶段')), heads.join('|'));
      const tags = await page.evaluate(() => Array.from(document.querySelectorAll('.sp-snap-list-table .sp-snap-stage')).map(t => t.textContent.trim()));
      assert.ok(tags.includes('终末最终') && tags.includes('事中'), tags.join('|'));
    });

    await check('快照详情：chips 标出阶段，导出按同一阶段口径', async () => {
      const finalRow = page.locator('.sp-snap-list-table tbody tr', { hasText: '终末最终' }).first();
      await finalRow.locator('button', { hasText: '查看' }).click();
      await page.waitForSelector('.sp-patient-chips');
      const chips = await page.evaluate(() => document.querySelector('.sp-patient-chips').textContent.replace(/\s+/g, ''));
      assert.ok(chips.includes('阶段终末最终'), chips);
      const stage = await page.evaluate(() => {
        const s = window._spSnapshots.filter(x => x.isFinal)[0];
        return s ? s.stage : null;
      });
      assert.equal(stage, '终末最终');
    });

    await check('勾选生成（不在归档种子中的患者）：新建待归档记录，在终末质控与画像归档可见并可质控归档', async () => {
      const targetId = await page.evaluate(() => {
        const usedIds = new Set((window.QCC.db.archives || []).map(a => a.tumorId));
        const usedIdNos = new Set((window.QCC.db.archives || []).map(a => a.patientIdNo));
        const hit = (window.tumorEvents || []).find(t => t && !usedIds.has(t.id) && !usedIdNos.has(t.idNo));
        return hit ? hit.id : null;
      });
      assert.ok(targetId, '应存在不在归档种子中的肿瘤事件');
      await page.evaluate(id => { window._spOpenDetail(id); }, targetId);
      await page.waitForSelector('.sp-patient-strip');
      await openGen();
      await page.locator('#spSnapFinal').check();
      await page.locator('[data-snap-ok]').click();
      await page.waitForSelector('#spSnapFinalRow', { state: 'detached' });

      const newSnap = await page.evaluate(() => window._spSnapshots[window._spSnapshots.length - 1]);
      assert.ok(/^AR-\d{4}-\d{4}$/.test(newSnap.archiveId), newSnap.archiveId);

      /* 进入 数据质控中心 ▸ 终末画像归档 ▸ 终末质控与画像归档 */
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      const rowText = await page.locator('.qca-table tbody tr', { hasText: newSnap.archiveId }).textContent();
      assert.ok(rowText.includes('最终快照'), rowText);
      assert.ok(rowText.includes('质控') && rowText.includes('归档'), rowText);

      /* 点「归档」走完一致性校验与归档确认，记录转为已归档 */
      await page.locator('.qca-table tbody tr', { hasText: newSnap.archiveId }).locator('button', { hasText: '归档' }).click();
      await page.waitForSelector('.qcc-modal');
      await page.locator('.qcc-modal button', { hasText: '确认归档' }).click();
      await page.waitForSelector('.qcc-modal', { state: 'detached' });
      const archived = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        return a ? { status: a.status, snap: a.portraitSnapId || '', sources: (a.sources || []).length } : null;
      }, newSnap.archiveId);
      assert.equal(archived.status, '已归档');
      assert.equal(archived.snap, newSnap.id);
      assert.ok(archived.sources >= 1, '画像侧应带入至少一个数据源');
    });

    await check('已归档记录：操作列只剩「查看」+「留痕」，质控/归档/导出入口一律拒绝', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      const doneRow = page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' });
      /* 只比按钮文案：患者副标题里的「第 1 轮质控」不是操作入口 */
      const btns = await doneRow.locator('td:last-child button').allTextContents();
      const labels = btns.map(t => t.trim());
      assert.equal(labels.length, 2, labels.join('|'));
      assert.ok(labels.includes('查看') && labels.includes('留痕'), labels.join('|'));
      assert.ok(!labels.includes('质控') && !labels.includes('归档') && !labels.includes('导出'), labels.join('|'));

      const refused = await page.evaluate(() => {
        const before = JSON.stringify(window.QCC.findArchive('AR-2026-0003'));
        window.QCC.actions.arcSnapshot('AR-2026-0003');
        window.QCC.actions.arcArchiveRow('AR-2026-0003');
        const r = window.QCC.doArchive('AR-2026-0003', { access: '全院可见' });
        return { same: before === JSON.stringify(window.QCC.findArchive('AR-2026-0003')), ok: r.ok, msg: r.msg };
      });
      assert.equal(refused.ok, false, '已归档记录不应允许再次归档');
      assert.match(refused.msg, /已归档/);
      assert.equal(refused.same, true, '被拒绝的归档不应改动任何字段');
    });

    await check('操作列「留痕」：弹窗按 查看/质控/归档 三栏展示本记录的操作记录', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      /* 先点一次「查看」进详情，产生一条查看留痕，再回列表看留痕弹窗 */
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' }).locator('button', { hasText: '查看' }).click();
      await page.waitForSelector('.qcc-page#qcc-archived, .qca-kvgrid', { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => { window.QCC.actions.arcBack(); });
      await page.waitForSelector('.qca-table');
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' }).locator('button', { hasText: '留痕' }).click();
      await page.waitForSelector('.qcc-modal');

      const heads = await page.evaluate(() => Array.from(document.querySelectorAll('.qcc-modal .qca-log-sec-head')).map(n => n.textContent.replace(/\s+/g, '')));
      assert.equal(heads.length, 3, heads.join('|'));
      assert.ok(heads[0].startsWith('查看记录') && heads[1].startsWith('质控记录') && heads[2].startsWith('归档记录'), heads.join('|'));

      /* 已归档记录的查看/归档栏必须有内容，质控栏至少含生成快照与一致性校验 */
      const secs = await page.evaluate(() => Array.from(document.querySelectorAll('.qcc-modal .qca-log-sec')).map(sec => ({
        head: sec.querySelector('.qca-log-sec-head').textContent.replace(/\s+/g, ''),
        types: Array.from(sec.querySelectorAll('tbody .badge')).map(b => b.textContent.trim())
      })));
      assert.ok(secs[0].types.includes('查看'), JSON.stringify(secs[0]));
      assert.ok(secs[2].types.includes('归档'), JSON.stringify(secs[2]));
      assert.ok(secs[1].types.includes('生成快照') && secs[1].types.includes('一致性校验'), JSON.stringify(secs[1]));

      /* 只读：弹窗内没有任何编辑/删除/补录入口 */
      const editable = await page.evaluate(() => {
        const m = document.querySelector('.qcc-modal');
        return m.querySelectorAll('input,select,textarea,[data-qcc="arcLogDel"]').length;
      });
      assert.equal(editable, 0, '留痕弹窗应为只读');

      await page.locator('.qcc-modal button', { hasText: '关闭' }).click();
      await page.waitForSelector('.qcc-modal', { state: 'detached' });
    });

    await check('质控弹窗：标题与正文标出第几轮质控，已归档记录显示归档时轮次', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');

      /* 列表行患者副标题带轮次标记 */
      const rowText = await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0004' }).textContent();
      assert.ok(rowText.includes('第 1 轮质控'), rowText);

      /* 待归档无差异记录：点「质控」直接弹归档确认框，标题带轮次 */
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0004' }).locator('button', { hasText: '质控' }).click();
      await page.waitForSelector('.qcc-modal');
      const modal = await page.evaluate(() => {
        const m = document.querySelector('.qcc-modal');
        const squeeze = s => String(s || '').replace(/\s+/g, '');
        return {
          title: squeeze((m.querySelector('.qcc-modal-title') || m).textContent),
          chip: squeeze((m.querySelector('.qca-round-chip') || {}).textContent),
          line: squeeze((m.querySelector('.qca-round-line') || {}).textContent)
        };
      });
      assert.ok(modal.title.includes('第1轮质控'), modal.title);
      assert.equal(modal.chip, '第1轮质控');
      assert.ok(modal.line.includes('首次质控'), modal.line);
      await page.locator('.qcc-modal button', { hasText: '取消' }).click();
      await page.waitForSelector('.qcc-modal', { state: 'detached' });

      /* 已归档记录（种子 0005 完成 2 轮）：详情页轮次行与留痕表轮次列一致 */
      await page.evaluate(() => { navigateTo('qcc-archived|AR-2026-0005'); });
      await page.waitForSelector('.qca-kvgrid');
      const detail = await page.evaluate(() => ({
        line: (document.querySelector('.qca-round-line') || {}).textContent.replace(/\s+/g, ''),
        kv: Array.from(document.querySelectorAll('.qca-kv')).map(n => n.textContent.replace(/\s+/g, '')).find(t => t.includes('质控轮次')) || ''
      }));
      assert.ok(detail.line.includes('第2轮质控'), detail.line);
      assert.ok(detail.kv.includes('第2轮质控'), detail.kv);

      await page.evaluate(() => { window.QCC.actions.arcBack(); });
      await page.waitForSelector('.qca-table');
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0005' }).locator('button', { hasText: '留痕' }).click();
      await page.waitForSelector('.qcc-modal');
      const logRounds = await page.evaluate(() => {
        const sec = document.querySelectorAll('.qcc-modal .qca-log-sec')[1];
        const heads = Array.from(sec.querySelectorAll('thead th')).map(n => n.textContent.trim());
        const cells = Array.from(sec.querySelectorAll('tbody tr')).map(tr =>
          tr.children[3].textContent.replace(/\s+/g, ''));
        return { heads, cells };
      });
      assert.ok(logRounds.heads.includes('质控轮次'), logRounds.heads.join('|'));
      assert.ok(logRounds.cells.some(c => c === '第2轮'), logRounds.cells.join('|'));
      assert.ok(logRounds.cells.some(c => c === '第1轮'), logRounds.cells.join('|'));
      await page.locator('.qcc-modal button', { hasText: '关闭' }).click();
      await page.waitForSelector('.qcc-modal', { state: 'detached' });
    });

    assert.deepEqual(errors, []);
    console.log('ALL_PASS ' + checks + ' checks');
    await browser.close();
  } catch (e) {
    console.error('FAIL ' + e.message);
    if (errors.length) console.error('pageerrors: ' + errors.join(' | '));
    await browser.close();
    process.exit(1);
  }
})();
