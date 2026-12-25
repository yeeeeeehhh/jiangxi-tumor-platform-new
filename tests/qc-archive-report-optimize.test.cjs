/* 「质控规则与模板优化配置」报告的浏览器回归。入口在
   专科画像 ▸ 画像配置 ▸ 事中核验规则库 的面板头部（原在终末画像归档页头，已迁走）。
   报告两段：①优化质控规则的表达式 ②优化规则的适用场景。
   原③配置优化后的质控模板、④质控能力的迭代升级、⑤查询用于反哺优化的质控规则与配置模板已按需求整体移除，
   报告到「二」为止（CSV 导出同步只到二）。
   表达式卡片右上角「配置到规则列表」把规则登记进事中核验规则库（带 srcId 去重、
   localStorage 持久化、弹窗内就地替换为「已配置 VR-xxx」徽标）。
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

  const openReport = async () => {
    await page.locator('[data-qcc="arcReportOptimize"]').click();
    await page.waitForSelector('.qcc-modal .qca-expr-card');
  };
  const closeReport = async () => {
    await page.locator('.qcc-modal .qcc-modal-x').click();
    await page.waitForSelector('.qcc-modal', { state: 'detached' });
  };

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    /* 从干净的核验规则库开始（上一次运行的配置可能留在浏览器 profile 里） */
    await page.evaluate(() => localStorage.removeItem('jx.sp.meta.v1'));
    await page.reload();
    await page.evaluate(() => { window.sq = s => String(s || '').replace(/\s+/g, ''); });
    await page.evaluate(() => { window.QCC.reset(); navigateTo('qcc-archives'); });
    await page.waitForSelector('.qca-table');

    await check('入口已迁出归档页：归档页头只剩回溯与反哺两个报告按钮', async () => {
      assert.equal(await page.locator('[data-qcc="arcReportOptimize"]').count(), 0);
      assert.equal(await page.locator('[data-qcc="arcReportRetro"]').count(), 1);
      assert.equal(await page.locator('[data-qcc="arcReportFeedback"]').count(), 1);
    });

    await check('入口在「专科画像 ▸ 画像配置 ▸ 事中核验规则库」面板头部，排在时限设置之后、试运行之前', async () => {
      await page.evaluate(() => navigateTo('sp-config-check'));
      await page.waitForSelector('[data-qcc="arcReportOptimize"]');
      assert.equal(await page.locator('[data-qcc="arcReportOptimize"]').count(), 1);
      assert.equal(await page.locator('[data-qcc="arcReportOptimize"]').textContent(), '质控规则与模板优化配置');
      const pos = await page.evaluate(() => {
        const c = document.querySelector('[data-qcc="arcReportOptimize"]');
        const head = c && c.closest('.panel-header');
        const labels = head ? Array.from(head.querySelectorAll('button')).map(b => b.textContent.trim()) : [];
        return { inHeader: !!head, labels: labels };
      });
      assert.equal(pos.inHeader, true);
      assert.deepEqual(pos.labels, ['时限与升级设置', '质控规则与模板优化配置', '试运行', '新增规则']);
    });

    await check('报告标题、四张 KPI 与一~二段小标题齐备，三/四/五段已移除', async () => {
      await openReport();
      const got = await page.evaluate(() => ({
        title: sq((document.querySelector('.qcc-modal-title') || {}).textContent),
        kpis: Array.from(document.querySelectorAll('.qcc-modal .qcc-kpi-label')).map(n => sq(n.textContent)),
        panels: Array.from(document.querySelectorAll('.qcc-modal .panel-header span'))
          .map(n => sq(n.textContent)),
        body: sq((document.querySelector('.qcc-modal-body') || document.querySelector('.qcc-modal')).textContent)
      }));
      assert.equal(got.title, '质控规则与模板优化配置');
      assert.equal(await page.locator('.qcc-modal .qcc-modal-foot').count(), 0, '报告弹窗不渲染页脚按钮');
      assert.deepEqual(got.kpis, ['质控规则', '已优化规则', '质控模板', '版本迭代']);
      const need = ['优化配置总览', '一、优化质控规则的表达式', '二、优化规则的适用场景'];
      assert.deepEqual(got.panels, need, '报告应只有总览+两段：' + got.panels.join('|'));
      ['三、配置优化后的质控模板', '四、质控能力的迭代升级', '五、查询用于反哺优化的质控规则与配置模板', '迭代升级']
        .forEach(t => assert.ok(!got.panels.some(x => x.includes(t)), t + ' 已移除但仍出现'));
      assert.ok(!got.body.includes('回溯命中'), '迭代链条应随四段移除');
      assert.equal(await page.locator('.qcc-modal #qcaOptTable, .qcc-modal #qcaOptKw, .qcc-modal .qca-iter-list').count(), 0,
        '查询段与迭代时间线的 DOM 不应再出现');
    });

    await check('一、表达式段：8 条规则都有优化前后表达式，已优化的给出 v1→v2 差异', async () => {
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.qcc-modal .qca-expr-card')).map(c => {
        const ex = c.querySelectorAll('.qca-expr');
        return {
          id: sq((c.querySelector('.qca-expr-id') || {}).textContent),
          name: sq((c.querySelector('.qca-expr-head b') || {}).textContent),
          from: sq(ex[0] && ex[0].textContent),
          to: sq(ex[1] && ex[1].textContent),
          note: sq((c.querySelector('.qca-expr-note span') || {}).textContent),
          opt: c.classList.contains('is-opt')
        };
      }));
      assert.equal(rows.length, 8);
      assert.deepEqual(rows.map(r => r.id), ['RULE-01', 'RULE-02', 'RULE-03', 'RULE-04', 'RULE-05', 'RULE-06', 'RULE-07', 'RULE-08']);
      const r1 = rows[0];
      assert.equal(r1.from, 'firstTreatDate<diagDate');
      assert.equal(r1.to, 'firstTreatDate<diagDateORfirstTreatDateISNULL');
      assert.ok(r1.note.includes('补充空值分支'), r1.note);
      assert.equal(r1.opt, true);
      const r8 = rows[7];
      assert.ok(r8.from.includes('ISNULL'), r8.from);
      assert.ok(!r8.to.includes('ISNULL'), r8.to);
      assert.ok(r8.note.includes('30天'), r8.note);
      /* 未优化的规则前后一致、不标 is-opt，且说明写「初始版本」 */
      assert.equal(rows[1].from, rows[1].to);
      assert.equal(rows[1].opt, false);
      assert.ok(rows[1].note.includes('初始版本'), rows[1].note);
      /* 8 条里恰好 3 条标为已优化 */
      assert.equal(rows.filter(r => r.opt).length, 3);
    });

    await check('二、适用场景段：按场景归并规则，已优化场景写明口径调整', async () => {
      const rows = await page.evaluate(() => {
        const tables = Array.from(document.querySelectorAll('.qcc-modal table'));
        const t = tables.find(x => sq(x.querySelector('thead').textContent).includes('适用场景') && sq(x.querySelector('thead').textContent).includes('覆盖规则'));
        return Array.from(t.querySelectorAll('tbody tr')).map(tr => ({
          scene: sq(tr.children[0].textContent),
          rules: sq(tr.children[1].textContent),
          n: sq(tr.children[2].textContent),
          note: sq(tr.children[3].textContent)
        }));
      });
      assert.ok(rows.length >= 6, '场景数 ' + rows.length);
      const fu = rows.find(r => r.scene === '随访与结局');
      assert.ok(fu, '缺少随访与结局场景');
      ['RULE-02', 'RULE-03', 'RULE-07', 'RULE-08'].forEach(id => assert.ok(fu.rules.includes(id), id + ' 未归入随访与结局'));
      assert.ok(fu.note.includes('已按回溯结果调整判定边界'), fu.note);
      const fei = rows.find(r => r.scene === '肿瘤特征');
      assert.ok(fei.note.includes('RULE-06') === false, '说明不应重复罗列编号');
      assert.ok(fei.note.includes('停用'), fei.note);
    });

    await check('配置到规则列表：点击写入事中核验规则库并持久化，入口就地换成已配置徽标', async () => {
      /* 初始 8 张卡片都有配置按钮 */
      assert.equal(await page.locator('.qcc-modal [data-qcc="arcOptApply"]').count(), 8);
      await page.locator('.qcc-modal [data-qcc="arcOptApply"][data-arg="RULE-01"]').click();
      await page.waitForSelector('.qcc-modal .qca-expr-applied');
      assert.equal(await page.locator('.qcc-modal .qca-expr-card').first().locator('.qca-expr-applied').textContent(), '已配置 VR-003');
      /* RULE-01 的按钮被徽标替换，其余 7 个保留 */
      assert.equal(await page.locator('.qcc-modal [data-qcc="arcOptApply"]').count(), 7);
      /* 规则出现在事中核验规则库列表，表达式原样带入 */
      const row = await page.evaluate(() => Array.from(document.querySelectorAll('#spMainContent table tbody tr'))
        .map(tr => tr.innerText.replace(/\s+/g, ' ').trim()).find(r => r.includes('VR-003')) || '');
      assert.ok(row.includes('首次治疗早于确诊日期'), row);
      assert.ok(row.includes('firstTreatDate < diagDate OR firstTreatDate IS NULL'), row);
      assert.ok(row.includes('启用'), row);
      /* 刷新后仍在：配置写入 localStorage 持久化，弹窗徽标状态一致 */
      await page.reload();
      await page.evaluate(() => navigateTo('sp-config-check'));
      await page.waitForSelector('[data-qcc="arcReportOptimize"]');
      const rowAfter = await page.evaluate(() => Array.from(document.querySelectorAll('#spMainContent table tbody tr'))
        .map(tr => tr.innerText.replace(/\s+/g, ' ').trim()).find(r => r.includes('VR-003')) || '');
      assert.ok(rowAfter.includes('VR-003'), rowAfter);
      await openReport();
      assert.equal(await page.locator('.qcc-modal .qca-expr-card').first().locator('.qca-expr-applied').textContent(), '已配置 VR-003');
      assert.equal(await page.locator('.qcc-modal [data-qcc="arcOptApply"]').count(), 7);
    });

    await check('导出表格：页脚按钮已移除，CSV 仍只到第二段，三/四/五段不再导出（不落盘，拦截下载读 CSV 文本）', async () => {
      assert.equal(await page.locator('.qcc-modal .qcc-modal-foot').count(), 0, '报告弹窗不再有页脚按钮组');
      assert.equal(await page.locator('.qcc-modal [data-qcc="arcReportCsv"], .qcc-modal [data-qcc="arcReportPdf"]').count(), 0);
      const csv = await page.evaluate(() => new Promise(resolve => {
        const orig = window.URL.createObjectURL;
        window.URL.createObjectURL = function (blob) {
          blob.text().then(t => { window.URL.createObjectURL = orig; resolve(t); });
          return orig.call(window.URL, blob);
        };
        window.QCC.actions.arcReportCsv();
      }));
      const text = csv.replace(/^\uFEFF/, '');
      ['质控规则与模板优化配置', '一、优化质控规则的表达式', '二、优化规则的适用场景']
        .forEach(t => assert.ok(text.includes(t), t + ' 未写入 CSV'));
      assert.ok(text.includes('firstTreatDate < diagDate OR firstTreatDate IS NULL'), '优化后表达式未写入 CSV');
      ['三、配置优化后的质控模板', '模板名称', '处置动作', '四、质控能力的迭代升级', '五、查询用于反哺优化的质控规则与配置模板', '第 2 版']
        .forEach(t => assert.ok(!text.includes(t), t + ' 已移除但仍在 CSV 中'));
    });

    await check('关闭报告后回到归档列表不受影响（未产生新归档记录）', async () => {
      await closeReport();
      /* 报告从画像配置页打开，关掉后仍在画像配置；回到归档页确认数据没被动过 */
      assert.equal(await page.locator('.qcc-modal').count(), 0);
      await page.evaluate(() => navigateTo('qcc-archives'));
      await page.waitForSelector('.qca-table');
      const n = await page.evaluate(() => window.QCC.db.archives.length);
      assert.equal(n, 5);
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


