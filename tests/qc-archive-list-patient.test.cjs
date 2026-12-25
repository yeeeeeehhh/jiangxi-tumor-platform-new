/* 终末画像归档列表：新增「患者姓名」「脱敏身份证号」两列回归。
   锁住：九列表头与顺序；每行姓名、脱敏身份证号与归档记录一致；脱敏身份证号列不含完整号码；
   取不到画像侧快照摘要时，按归档记录降级仍能正确显示两列。
   注：快照编号本身沿用 SNAP-<患者主键>-V<版本> 规则，不属于身份证号列，本测试不对其脱敏。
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
  const EXPECT_HEADS = ['快照编号', '患者姓名', '脱敏身份证号', '名称', '备注', '审核状态\\问题登记', '生成时间', '完整性评分', '操作'];

  const readTable = () => page.evaluate(() => {
    const table = document.querySelector('.qca-table');
    const wrap = table.parentElement;
    return {
      heads: Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim()),
      viewport: { client: wrap.clientWidth, scroll: wrap.scrollWidth },
      rows: Array.from(table.querySelectorAll('tbody tr')).map(tr => ({
        id: tr.getAttribute('data-archive-id'),
        name: tr.querySelector('.qca-patient-name') ? tr.querySelector('.qca-patient-name').innerText.trim() : '',
        maskedId: tr.querySelector('.qca-masked-id') ? tr.querySelector('.qca-masked-id').innerText.trim() : '',
        cells: Array.from(tr.children).map(td => td.innerText.trim())
      })),
      archives: (window.QCC.db.archives || []).map(a => ({ id: a.id, patient: a.patient, idNo: a.patientIdNo }))
    };
  });

  const maskId = v => {
    const s = String(v || '').trim();
    return s.length >= 10 ? s.slice(0, 6) + '********' + s.slice(-4) : s.replace(/./g, '*');
  };

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.QCC.reset(); });
    await page.evaluate(() => { navigateTo('qcc-archives'); });
    await page.waitForSelector('.qca-table');
    await page.waitForTimeout(200);

    await check('归档列表为九列，新增患者姓名、脱敏身份证号且顺序固定', async () => {
      const t = await readTable();
      assert.deepEqual(t.heads, EXPECT_HEADS, '表头应与约定九列一致：' + JSON.stringify(t.heads));
      assert.ok(t.rows.length >= 5, '种子归档记录应全部渲染');
      assert.ok(t.viewport.scroll <= t.viewport.client + 1, '1600 视口下九列应完整可见，不应被裁切');
    });

    await check('每行患者姓名、脱敏身份证号与归档记录一致，脱敏列不含完整号码', async () => {
      const t = await readTable();
      assert.equal(t.rows.length, t.archives.length, '每一条归档记录对应一行');
      for (const a of t.archives) {
        const row = t.rows.find(r => r.id === a.id);
        assert.ok(row, '找不到归档行 ' + a.id);
        assert.equal(sq(row.name), sq(a.patient), a.id + ' 患者姓名应取自同一归档记录');
        const masked = maskId(a.idNo);
        assert.equal(row.maskedId, masked, a.id + ' 脱敏身份证号格式不符：' + row.maskedId);
        assert.match(row.maskedId, /^\d{6}\*{8}[\dXx]{4}$/, a.id + ' 应为前 6 位 + 8 个星号 + 后 4 位');
        assert.equal(row.cells.length, 9, a.id + ' 应渲染九个单元格');
        assert.ok(row.cells[0].indexOf('SNAP-') === 0, a.id + ' 快照编号列应保留');
      }
      const maskedHtml = await page.evaluate(() => Array.from(document.querySelectorAll('.qca-table .qca-masked-id')).map(td => td.outerHTML).join(''));
      for (const a of t.archives) {
        assert.ok(!maskedHtml.includes(a.idNo), '脱敏身份证号列不应出现完整身份证号：' + a.id);
      }
    });

    await check('画像快照摘要不可用时按归档记录降级，两列仍有值且已脱敏', async () => {
      await page.evaluate(() => {
        window.__qcaOrigSnapInfo = window._spArchiveSnapInfo;
        window._spArchiveSnapInfo = function () { return null; };
        window.QCC.rerender();
      });
      await page.waitForSelector('.qca-table');
      await page.waitForTimeout(150);
      const t = await readTable();
      assert.equal(t.rows.length, t.archives.length, '降级后仍应渲染全部归档记录');
      for (const a of t.archives) {
        const row = t.rows.find(r => r.id === a.id);
        assert.ok(row, '降级后找不到归档行 ' + a.id);
        assert.equal(sq(row.name), sq(a.patient), '降级后患者姓名应取归档记录：' + a.id);
        assert.equal(row.maskedId, maskId(a.idNo), '降级后脱敏身份证号应与归档记录一致：' + a.id);
      }
      const maskedHtml = await page.evaluate(() => Array.from(document.querySelectorAll('.qca-table .qca-masked-id')).map(td => td.outerHTML).join(''));
      for (const a of t.archives) {
        assert.ok(!maskedHtml.includes(a.idNo), '降级后脱敏身份证号列不应出现完整身份证号：' + a.id);
      }
      assert.ok(t.rows.every(r => r.cells[3].indexOf(sq(r.name)) >= 0), '降级后的快照名称应基于患者姓名');
      await page.evaluate(() => {
        window._spArchiveSnapInfo = window.__qcaOrigSnapInfo;
        delete window.__qcaOrigSnapInfo;
        window.QCC.rerender();
      });
    });

    await check('全程无页面脚本错误', async () => {
      assert.deepEqual(errors, [], '页面出现脚本错误：' + JSON.stringify(errors));
    });

    console.log('ALL PASS (' + checks + ' checks)');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
