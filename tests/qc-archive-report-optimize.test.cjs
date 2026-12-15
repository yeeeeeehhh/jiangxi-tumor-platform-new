/* 终末质控与画像归档 ▸ 画像归档 页签头部「质控规则与模板优化配置」报告的浏览器回归。
   报告五段：①优化质控规则的表达式 ②优化规则的适用场景 ③配置优化后的质控模板
   ④质控能力的迭代升级 ⑤查询用于反哺优化的质控规则与配置模板（含关键词/模板/已优化筛选）。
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
    await page.waitForSelector('.qcc-modal .qca-opt-table');
  };
  const closeReport = async () => {
    await page.locator('.qcc-modal button', { hasText: '关闭' }).click();
    await page.waitForSelector('.qcc-modal', { state: 'detached' });
  };

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.sq = s => String(s || '').replace(/\s+/g, ''); });
    await page.evaluate(() => { window.QCC.reset(); navigateTo('qcc-archives'); });
    await page.waitForSelector('.qca-table');

    await check('画像归档页头部出现「质控规则与模板优化配置」按钮，与另两个报告按钮同排', async () => {
      const btns = await page.locator('.qcc-page-actions button, .page-actions button, [data-qcc="arcReportRetro"]').count();
      assert.ok(btns > 0);
      assert.equal(await page.locator('[data-qcc="arcReportOptimize"]').count(), 1);
      assert.equal(await page.locator('[data-qcc="arcReportOptimize"]').textContent(), '质控规则与模板优化配置');
      /* 三个报告按钮都挂在同一按钮组里（顺序：回溯 → 反哺 → 优化配置） */
      const order = await page.evaluate(() => {
        const a = document.querySelector('[data-qcc="arcReportRetro"]');
        const b = document.querySelector('[data-qcc="arcReportFeedback"]');
        const c = document.querySelector('[data-qcc="arcReportOptimize"]');
        if (!a || !b || !c) return null;
        return a.parentNode === b.parentNode && b.parentNode === c.parentNode;
      });
      assert.equal(order, true);
    });

    await check('报告标题、四张 KPI 与五段小标题齐备', async () => {
      await openReport();
      const got = await page.evaluate(() => ({
        title: sq((document.querySelector('.qcc-modal-title') || {}).textContent),
        kpis: Array.from(document.querySelectorAll('.qcc-modal .qcc-kpi-label')).map(n => sq(n.textContent)),
        panels: Array.from(document.querySelectorAll('.qcc-modal .panel-header span'))
          .map(n => sq(n.textContent))
      }));
      assert.equal(got.title, '质控规则与模板优化配置');
      assert.deepEqual(got.kpis, ['质控规则', '已优化规则', '质控模板', '版本迭代']);
      const need = ['一、优化质控规则的表达式', '二、优化规则的适用场景', '三、配置优化后的质控模板',
        '质控能力迭代升级', '五、查询用于反哺优化的质控规则与配置模板'];
      need.forEach(t => assert.ok(got.panels.includes(t), t + ' 缺失：' + got.panels.join('|')));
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

    await check('三、模板配置段：5 个模板各带校验时机/必填项/处置动作与关联规则表', async () => {
      const cards = await page.evaluate(() => Array.from(document.querySelectorAll('.qcc-modal .qca-opt-card')).map(c => ({
        name: sq((c.querySelector('.qca-opt-card-head b') || {}).textContent),
        cfg: Array.from(c.querySelectorAll('.qca-opt-cfg>div')).map(d => sq(d.textContent)),
        rules: Array.from(c.querySelectorAll('tbody tr')).map(tr => sq(tr.children[0].textContent))
      })));
      assert.equal(cards.length, 5);
      const names = cards.map(c => c.name);
      ['采集核验模板A', '终末数据模板', '病理核对模板', '编码一致性模板', '随访时效模板']
        .forEach(n => assert.ok(names.includes(n), n + ' 缺失：' + names.join('|')));
      const zhong = cards.find(c => c.name === '终末数据模板');
      assert.ok(zhong.cfg.some(t => t.startsWith('校验时机') && t.includes('终末结局登记时')), zhong.cfg.join('|'));
      assert.ok(zhong.cfg.some(t => t.startsWith('必填项') && t.includes('生存状态')), zhong.cfg.join('|'));
      assert.deepEqual(zhong.rules.sort(), ['RULE-02', 'RULE-03']);
      const bian = cards.find(c => c.name === '编码一致性模板');
      assert.ok(bian.cfg.some(t => t.includes('不阻断归档')), bian.cfg.join('|'));
    });

    await check('四、迭代升级段：链条 + 版本时间线按时间倒序 + 四条升级方向', async () => {
      const got = await page.evaluate(() => ({
        chain: sq((document.querySelector('.qcc-modal .qca-optimize-chain') || {}).textContent),
        items: Array.from(document.querySelectorAll('.qcc-modal .qca-iter-list>li')).map(li => ({
          head: sq((li.querySelector('.qca-iter-head') || {}).textContent),
          expr: sq((li.querySelector('.qca-expr') || {}).textContent)
        })),
        advice: Array.from(document.querySelectorAll('.qcc-modal .qca-advice-list li')).map(n => sq(n.textContent).slice(0, 6))
      }));
      assert.ok(got.chain.includes('回溯命中') && got.chain.includes('下一轮能力升级'), got.chain);
      /* RULE-01/03/08 各有一个 v2，共 3 次迭代；按 at 倒序 → RULE-08(-10d) 在最前 */
      assert.equal(got.items.length, 3);
      assert.ok(got.items[0].head.includes('RULE-08'), got.items[0].head);
      assert.ok(got.items[0].head.includes('第2版'), got.items[0].head);
      assert.ok(got.items[0].expr.includes('cutoff-30'), got.items[0].expr);
      assert.ok(got.advice.length >= 4, '升级方向 ' + got.advice.length);
    });

    await check('五、查询段：关键词 / 模板 / 仅看已优化 三重筛选，计数实时更新', async () => {
      const total = await page.locator('#qcaOptTable tbody tr').count();
      assert.equal(total, 8);
      assert.equal(await page.locator('#qcaOptCount').textContent(), '共 8 条');

      const visible = async () => page.evaluate(() => Array.from(document.querySelectorAll('#qcaOptTable tbody tr'))
        .filter(tr => tr.style.display !== 'none').map(tr => tr.children[0].textContent.trim()));

      /* 关键词命中规则编号 */
      await page.fill('#qcaOptKw', 'RULE-08');
      assert.deepEqual(await visible(), ['RULE-08']);
      assert.equal(await page.locator('#qcaOptCount').textContent(), '共 1 条');

      /* 关键词命中表达式片段（不区分大小写） */
      await page.fill('#qcaOptKw', 'deathdate');
      const byExpr = await visible();
      assert.deepEqual(byExpr, ['RULE-02', 'RULE-03']);

      /* 清空关键词 + 模板筛选 */
      await page.fill('#qcaOptKw', '');
      await page.selectOption('#qcaOptTpl', '随访时效模板');
      assert.deepEqual(await visible(), ['RULE-07', 'RULE-08']);

      /* 叠加「仅看已优化」 */
      await page.check('#qcaOptOnly');
      assert.deepEqual(await visible(), ['RULE-08']);
      assert.equal(await page.locator('#qcaOptCount').textContent(), '共 1 条');

      /* 无匹配时显示空提示 */
      await page.selectOption('#qcaOptTpl', '病理核对模板');
      assert.deepEqual(await visible(), []);
      assert.equal(await page.locator('#qcaOptCount').textContent(), '共 0 条');
      assert.equal(await page.locator('#qcaOptEmpty').isVisible(), true);

      /* 复位后全量恢复 */
      await page.uncheck('#qcaOptOnly');
      await page.selectOption('#qcaOptTpl', '');
      assert.equal((await visible()).length, 8);
      assert.equal(await page.locator('#qcaOptEmpty').isVisible(), false);
    });

    await check('导出表格：文件名与内容覆盖五段（不落盘，拦截下载读 CSV 文本）', async () => {
      const csv = await page.evaluate(() => new Promise(resolve => {
        const orig = window.URL.createObjectURL;
        window.URL.createObjectURL = function (blob) {
          blob.text().then(t => { window.URL.createObjectURL = orig; resolve(t); });
          return orig.call(window.URL, blob);
        };
        document.querySelector('.qcc-modal [data-qcc="arcReportCsv"]').click();
      }));
      const text = csv.replace(/^\uFEFF/, '');
      ['质控规则与模板优化配置', '一、优化质控规则的表达式', '二、优化规则的适用场景',
        '三、配置优化后的质控模板', '四、质控能力的迭代升级', '五、查询用于反哺优化的质控规则与配置模板']
        .forEach(t => assert.ok(text.includes(t), t + ' 未写入 CSV'));
      assert.ok(text.includes('firstTreatDate < diagDate OR firstTreatDate IS NULL'), '优化后表达式未写入 CSV');
      assert.ok(text.includes('终末数据模板'), '模板名未写入 CSV');
      assert.ok(text.includes('第 2 版'), '版本迭代未写入 CSV');
    });

    await check('关闭报告后页面与归档列表不受影响（未产生新归档记录）', async () => {
      await closeReport();
      await page.waitForSelector('.qca-table');
      const n = await page.evaluate(() => window.QCC.db.archives.length);
      assert.equal(n, 5);
      assert.equal(await page.locator('.qcc-modal').count(), 0);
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


