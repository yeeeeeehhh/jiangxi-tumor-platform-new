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

    await check('历史快照弹窗：独立列展示且无阶段列、操作收进下拉', async () => {
      await page.locator('.sp-patient-strip button', { hasText: '历史快照' }).click();
      await page.waitForSelector('.sp-snap-list-table');
      const heads = await page.evaluate(() => Array.from(document.querySelectorAll('.sp-snap-list-table thead th')).map(t => t.textContent.trim()));
      assert.deepEqual(heads, ['选', '快照编号', '版本', '名称', '备注', '审核状态', '生成时间', '创建方式', '用途', '完整性评分', '操作']);
      assert.ok(!heads.includes('阶段'), '历史列表不显示阶段列');
      assert.ok(!(await page.locator('.sp-snap-list-table .sp-snap-stage').count()), '历史列表不显示阶段标签');
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.sp-snap-list-table tbody tr')).map(r => r.innerText));
      assert.ok(rows.every(t => !t.includes('%') && !t.includes('13/13') && !t.includes('瘤例')), rows.join(' // '));
      assert.ok(await page.locator('.sp-snap-list-table .sp-snap-id-link').count() > 0, '快照编号应是详情入口');
    });

    await check('快照详情：点快照编号进入，chips 标出阶段，操作抽屉含回溯与导出', async () => {
      const finalId = await page.evaluate(() => (window._spSnapshots.filter(x => x.isFinal)[0] || {}).id || '');
      assert.ok(finalId, '应有终末最终快照');
      const finalRow = page.locator('.sp-snap-list-table tbody tr[data-snap-id="' + finalId + '"]');
      await finalRow.locator('.sp-snap-ops').click();
      const menu = finalRow.locator('.sp-snap-menu.open .sp-snap-menu-list');
      await menu.waitFor();
      const labels = (await menu.locator('button').allTextContents()).map(t => t.replace(/\s+/g, ''));
      assert.deepEqual(labels, ['查看详情', '↺回溯', '导出CSV表格', '导出PDF文档']);
      await finalRow.locator('.sp-snap-id-link').click();
      await page.waitForSelector('.sp-patient-chips');
      const chips = await page.evaluate(() => document.querySelector('.sp-patient-chips').textContent.replace(/\s+/g, ''));
      assert.ok(chips.includes('阶段终末最终'), chips);
      assert.ok(chips.includes('评分100') && !chips.includes('100%'), chips);
      assert.ok(!(await page.locator('body').innerText()).includes('身份整合'), '详情不显示身份整合');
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

      /* 进入 数据质控中心 ▸ 终末画像归档 */
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      const row = page.locator('.qca-table tbody tr', { hasText: newSnap.archiveId });
      const rowText = await row.textContent();
      assert.ok(rowText.includes('待归档'), rowText);
      assert.ok(rowText.includes('待质控'), rowText);

      /* 待归档记录的操作入口是「查看」+「质控」+「操作明细」：点「质控」开抽屉，判定通过即自动归档，不再单给归档按钮 */
      const pendingBtns = (await row.locator('td:last-child button').allTextContents()).map(t => t.trim());
      assert.deepEqual(pendingBtns, ['查看', '质控', '操作明细'], pendingBtns.join('|'));
      await row.locator('button', { hasText: '质控' }).click();
      await page.waitForSelector('.qca-table');
      await page.waitForSelector('.qcc-drawer');
      const drawerHead = await page.evaluate(() => ({
        title: document.querySelector('.qcc-drawer .qcc-modal-title')?.textContent || '',
        sections: Array.from(document.querySelectorAll('.qcc-drawer .qca-d-sec-hd')).map(n => n.textContent),
        page: window.QCC.currentPageId,
        results: Array.from(document.querySelectorAll('.qcc-drawer [data-qcc="arcQcSubmit"]')).map(n => n.getAttribute('data-result')),
        noSourcePicker: !document.querySelector('.qcc-drawer #arcQcDiffs, .qcc-drawer input[name^="qcaPick_"]')
      }));
      assert.ok(drawerHead.title.includes('终末画像质控'), drawerHead.title);
      assert.equal(drawerHead.page, 'qcc-archives', '点质控应留在列表，只打开右侧抽屉');
      assert.deepEqual(drawerHead.results, ['退回整改', '通过']);
      assert.ok(drawerHead.noSourcePicker, '质控抽屉不展示多源口径选择');
      assert.ok(drawerHead.sections.some(t => t.includes('预警记录')), JSON.stringify(drawerHead));
      assert.ok(drawerHead.sections.some(t => t.includes('审核记录')), JSON.stringify(drawerHead));

      /* 新记录无跨源差异，可直接在抽屉里点「通过质控并归档」 */
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="通过"]').click();
      await page.waitForSelector('.qcc-drawer', { state: 'detached' });

      const archived = await page.evaluate(id => {
        const a = window.QCC.findArchive(id);
        const types = (a.logs || []).map(l => l.type);
        return {
          status: a.status, result: a.qcResult, round: a.qcRound,
          snap: a.portraitSnapId || '', sources: (a.sources || []).length,
          access: a.access || '', types: types,
          stillDrawer: !!document.querySelector('.qcc-drawer'),
          listBehind: !!document.querySelector('.qca-table')
        };
      }, newSnap.archiveId);
      assert.equal(archived.status, '已归档', '质控判定通过即自动归档');
      assert.equal(archived.result, '通过');
      assert.equal(archived.round, 1);
      assert.equal(archived.snap, newSnap.id);
      assert.ok(archived.sources >= 1, '画像侧应带入至少一个数据源');
      assert.equal(archived.access, '仅本科室可见', '自动归档用默认访问权限');
      assert.ok(archived.types.includes('归档') && archived.types.includes('权限设置'), archived.types.join('|'));
      assert.equal(archived.stillDrawer, false, '归档后收起质控抽屉');
      assert.ok(archived.listBehind, '回到列表并刷新');
    });

    await check('已归档记录：操作列「查看」+「导出」+「操作明细」，质控/归档等改写入口一律拒绝', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      const doneRow = page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' });
      /* 只比按钮文案：患者副标题里的「第 1 轮质控」不是操作入口 */
      const btns = await doneRow.locator('td:last-child button').allTextContents();
      const labels = btns.map(t => t.trim());
      assert.equal(labels.length, 3, labels.join('|'));
      assert.ok(labels.includes('查看') && labels.includes('操作明细'), labels.join('|'));
      /* R29：导出只读不改数据，必须保留入口；质控/归档是改写操作，已归档后拒绝 */
      assert.ok(labels.includes('导出'), '已归档记录须保留导出入口（R29）：' + labels.join('|'));
      assert.ok(!labels.includes('质控') && !labels.includes('归档'), labels.join('|'));

      const refused = await page.evaluate(() => {
        const before = JSON.stringify(window.QCC.findArchive('AR-2026-0003'));
        window.QCC.actions.arcSnapshot('AR-2026-0003');
        const r = window.QCC.doArchive('AR-2026-0003', { access: '全院可见' });
        return { same: before === JSON.stringify(window.QCC.findArchive('AR-2026-0003')), ok: r.ok, msg: r.msg };
      });
      assert.equal(refused.ok, false, '已归档记录不应允许再次归档');
      assert.match(refused.msg, /已归档/);
      assert.equal(refused.same, true, '被拒绝的归档不应改动任何字段');
    });

    await check('操作列「操作明细」：弹窗按 查看/质控/归档 三栏展示本记录的操作记录', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      /* 先点一次「查看」进详情，产生一条查看留痕，再回列表看操作明细弹窗 */
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' }).locator('button', { hasText: '查看' }).click();
      await page.waitForSelector('.qcc-page#qcc-archived, .qca-kvgrid', { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => { window.QCC.actions.arcBack(); });
      await page.waitForSelector('.qca-table');
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0003' }).locator('button', { hasText: '操作明细' }).click();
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
      assert.equal(editable, 0, '操作明细弹窗应为只读');

      await page.locator('.qcc-modal button', { hasText: '关闭' }).click();
      await page.waitForSelector('.qcc-modal', { state: 'detached' });
    });

    await check('质控抽屉：展示预警记录/质控意见/审核记录，提交后回显轮次与结果；已归档记录仍只读', async () => {
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');

      /* 列表行患者副标题带轮次与质控状态 */
      const rowText = await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0004' }).textContent();
      assert.ok(rowText.includes('第 1 轮质控'), rowText);
      assert.ok(rowText.includes('待质控'), rowText);

      /* 待归档记录点「质控」：不离开列表，右侧抽屉按「预警记录—质控意见—审核记录」展示 */
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0004' }).locator('button', { hasText: '质控' }).click();
      await page.waitForSelector('.qcc-drawer #arcQcNote');
      const qc = await page.evaluate(() => {
        const squeeze = s => String(s || '').replace(/\s+/g, '');
        const drawer = document.querySelector('.qcc-drawer');
        return {
          title: squeeze(drawer.querySelector('.qcc-modal-title')?.textContent),
          sections: Array.from(drawer.querySelectorAll('.qca-d-sec-hd')).map(n => squeeze(n.childNodes[0]?.textContent)),
          emptyWarning: squeeze(Array.from(drawer.querySelectorAll('.qca-d-sec'))
            .find(s => squeeze(s.querySelector('.qca-d-sec-hd')?.childNodes[0]?.textContent) === '预警记录')
            ?.querySelector('.qca-d-desc')?.textContent),
          hasNote: !!drawer.querySelector('#arcQcNote'),
          hasReject: !!drawer.querySelector('[data-qcc="arcQcSubmit"][data-result="退回整改"]'),
          hasPass: !!drawer.querySelector('[data-qcc="arcQcSubmit"][data-result="通过"]'),
          page: window.QCC.currentPageId,
          listBehind: !!document.querySelector('.qca-table')
        };
      });
      assert.ok(qc.title.includes('终末画像质控') && qc.title.includes('AR-2026-0004'), qc.title);
      assert.deepEqual(qc.sections, ['跨源一致性校验', '预警记录', '审核记录']);
      assert.ok(qc.emptyWarning.includes('暂无预警记录'), qc.emptyWarning);
      assert.ok(qc.hasNote && qc.hasReject && qc.hasPass, JSON.stringify(qc));
      assert.ok(qc.page === 'qcc-archives' && qc.listBehind, '质控抽屉应叠在列表上，不跳页');

      /* 无差异记录直接点「通过」：判定通过即自动归档，抽屉收起、列表同步刷新 */
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="通过"]').click();
      await page.waitForSelector('.qcc-drawer', { state: 'detached' });
      const qcState = await page.evaluate(() => {
        const a = window.QCC.findArchive('AR-2026-0004');
        return {
          result: a.qcResult, round: a.qcRound, status: a.status,
          records: (a.logs || []).filter(l => l.type === '质控通过').length,
          page: window.QCC.currentPageId
        };
      });
      assert.equal(qcState.result, '通过');
      assert.equal(qcState.round, 1);
      assert.equal(qcState.status, '已归档');
      assert.equal(qcState.records, 1);
      assert.equal(qcState.page, 'qcc-archives');
    });

    await check('质控抽屉：仅展示预警记录/质控意见/审核记录；退回必填，差异口径统一仍走完整质控页', async () => {
      /* 切页会重绘列表并移除旧抽屉，重新打开时不能继续写进已脱离文档的旧节点 */
      await page.evaluate(() => { navigateTo('qcc-archives'); });
      await page.waitForSelector('.qca-table');
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0001' }).locator('button', { hasText: '质控' }).click();
      await page.waitForSelector('.qcc-drawer #arcQcNote');

      /* 退回整改不填意见：拦截、聚焦输入框，不产生日志或预警 */
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="退回整改"]').click();
      await page.waitForTimeout(100);
      const blocked = await page.evaluate(() => ({
        active: document.activeElement.id,
        records: document.querySelectorAll('.qcc-drawer .qca-d-record').length,
        alerts: window.QCC.archiveAlerts('AR-2026-0001').length
      }));
      assert.equal(blocked.active, 'arcQcNote');
      assert.equal(blocked.records, 0);
      assert.equal(blocked.alerts, 0);

      const note1 = '病理分级与病理报告原件不一致，请核对后修正。';
      await page.locator('.qcc-drawer #arcQcNote').fill(note1);
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="退回整改"]').click();
      await page.waitForSelector('.qcc-drawer .qca-d-record');
      const rejected = await page.evaluate(() => {
        const a = window.QCC.findArchive('AR-2026-0001');
        const drawer = document.querySelector('.qcc-drawer');
        return {
          result: a.qcResult,
          diffCount: window.QCC.checkConsistency(a.id).diffs.length,
          alerts: window.QCC.archiveAlerts(a.id).length,
          warnCount: drawer.querySelectorAll('.qca-d-warn').length,
          warnTexts: Array.from(drawer.querySelectorAll('.qca-d-warn')).map(n => n.textContent.replace(/\s+/g, '')),
          records: Array.from(drawer.querySelectorAll('.qca-d-record')).map(n => n.textContent.replace(/\s+/g, '')),
          noteNow: drawer.querySelector('#arcQcNote')?.value,
          stillDrawer: !!drawer,
          listBehind: !!document.querySelector('.qca-table')
        };
      });
      assert.equal(rejected.result, '退回整改');
      assert.ok(rejected.diffCount > 0);
      assert.equal(rejected.alerts, rejected.diffCount, '每处未统一的差异登记一条预警');
      assert.equal(rejected.warnCount, rejected.diffCount);
      assert.ok(rejected.warnTexts.every(t => t.includes('终末画像质控退回整改') && t.includes(note1) && !t.includes('第1轮第1轮')), rejected.warnTexts.join('|'));
      assert.equal(rejected.records.length, 1);
      assert.ok(rejected.records[0].includes('第1轮') && rejected.records[0].includes('退回整改') && rejected.records[0].includes(note1), rejected.records[0]);
      assert.equal(rejected.noteNow, '', '退回后重绘表单，不应保留上一轮已提交的意见');
      assert.ok(rejected.stillDrawer && rejected.listBehind, '退回后仍留在抽屉并刷新背后列表');

      /* 有差异直接点通过：抽屉里没有口径选项，拦截并提示回完整质控页处理；轮次不能前进 */
      await page.locator('.qcc-drawer [data-qcc="arcQcSubmit"][data-result="通过"]').click();
      await page.waitForTimeout(100);
      const gate = await page.evaluate(() => ({
        result: window.QCC.findArchive('AR-2026-0001').qcResult,
        round: window.QCC.qcRoundDone(window.QCC.findArchive('AR-2026-0001')),
        hasPicker: !!document.querySelector('.qcc-drawer #arcQcDiffs, .qcc-drawer input[name^="qcaPick_"]'),
        pickerOnPage: Array.from(document.querySelectorAll('input[name^="qcaPick_"]')).some(n => n.closest('.qcc-drawer'))
      }));
      assert.equal(gate.hasPicker, false);
      assert.equal(gate.pickerOnPage, false, '多源口径选择不应出现在质控抽屉');
      assert.equal(gate.result, '退回整改');
      assert.equal(gate.round, 1);

      /* 抽屉里能看见校验结论与差异证据（R24：字段数 / 各源取值 / 差异数可见），
         但不给口径单选，只给跳完整质控页的入口 */
      const evidence = await page.evaluate(() => {
        const d = document.querySelector('.qcc-drawer');
        const c = window.QCC.checkConsistency('AR-2026-0001');
        return {
          secHead: (d.querySelector('.qca-d-sec-hd') || {}).textContent || '',
          blocks: d.querySelectorAll('.qca-d-diff').length,
          srcs: d.querySelectorAll('.qca-d-src').length,
          goBtn: !!d.querySelector('[data-qcc="arcOpen"]'),
          expectDiffs: c.diffs.length,
          expectSrcs: c.diffs.reduce((n, x) => n + (x.values || []).length, 0)
        };
      });
      assert.ok(evidence.secHead.includes('跨源一致性校验'), evidence.secHead);
      assert.ok(evidence.secHead.includes('处差异'), evidence.secHead);
      assert.equal(evidence.blocks, evidence.expectDiffs, '每处差异都应列出');
      assert.equal(evidence.srcs, evidence.expectSrcs, '每处差异应列全各数据源取值');
      assert.equal(evidence.goBtn, false, '抽屉不再提供「进入完整质控页统一口径」按钮');

      /* 多源口径统一仍在完整质控页完成：关闭抽屉，点画像编号进入；通过后轮次进入第 2 轮 */
      await page.locator('.qcc-drawer [data-qcc-close]').click();
      await page.waitForSelector('.qcc-drawer', { state: 'detached' });
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0001' }).locator('td:first-child [data-qcc="arcOpen"]').click();
      await page.waitForSelector('.qca-qc-form');
      const diffKeys = await page.evaluate(() => window.QCC.checkConsistency('AR-2026-0001').diffs.map(d => d.key));
      assert.ok(diffKeys.length > 0);
      for (const key of diffKeys) {
        await page.locator(`input[name="qcaPick_${key}"]:not([disabled])`).first().check();
      }
      /* R24：选值后必须重新校验，差异归零才允许判定通过 */
      await page.locator('[data-qcc="arcRecheckNow"]').click();
      await page.waitForTimeout(200);
      await page.locator('input[name="arcQcResult"][value="通过"]').check();
      const note2 = '复核病理报告原件，按选定口径统一。';
      await page.locator('#arcQcNote').fill(note2);
      await page.locator('[data-qcc="arcQcSubmit"]').click();
      await page.waitForSelector('.qca-kvgrid');
      const passed = await page.evaluate(() => {
        const a = window.QCC.findArchive('AR-2026-0001');
        const verdicts = (a.logs || []).filter(l => l.type === '质控通过' || l.type === '退回整改')
          .map(l => ({ round: l.round, type: l.type, note: String(l.note || '') }));
        return { result: a.qcResult, round: a.qcRound, status: a.status, verdicts: verdicts };
      });
      assert.equal(passed.result, '通过');
      assert.equal(passed.round, 2);
      assert.equal(passed.status, '已归档', '完整质控页判定通过后同样自动归档');
      assert.equal(passed.verdicts.length, 2);
      assert.equal(passed.verdicts[0].type, '退回整改');
      assert.ok(passed.verdicts[0].note.includes(note1), passed.verdicts[0].note);
      assert.equal(passed.verdicts[1].type, '质控通过');
      assert.ok(passed.verdicts[1].note.includes(note2), passed.verdicts[1].note);

      /* 归档后列表行转为「已归档」：入口只剩查看/导出/操作明细，质控入口被拒绝 */
      await page.evaluate(() => { window.QCC.actions.arcBack(); });
      await page.waitForSelector('.qca-table');
      const doneRow = await page.evaluate(() => {
        const tr = Array.from(document.querySelectorAll('.qca-table tbody tr'))
          .find(r => r.textContent.includes('AR-2026-0001'));
        return tr ? {
          text: tr.textContent.replace(/\s+/g, ''),
          btns: Array.from(tr.querySelectorAll('td:last-child button')).map(b => b.textContent.trim())
        } : null;
      });
      assert.ok(doneRow.text.includes('已归档'), doneRow.text);
      assert.deepEqual(doneRow.btns, ['查看', '导出', '操作明细'], doneRow.btns.join('|'));
      const refusedQc = await page.evaluate(() => {
        window.QCC.actions.arcSnapshot('AR-2026-0001');
        return !!document.querySelector('.qcc-drawer');
      });
      assert.equal(refusedQc, false, '已归档记录不再打开质控抽屉');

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
      await page.locator('.qca-table tbody tr', { hasText: 'AR-2026-0005' }).locator('button', { hasText: '操作明细' }).click();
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
