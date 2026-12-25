/* 终末画像归档页两个报告按钮的内容差异回归。
   「回溯性验证与偏差分析报告」与「反哺成效评估与优化策略」曾共用同一套正文
   （同样的 KPI、同样的偏差事件表、同样的建议清单），打开看不出区别。
   本测试锁住两者各自的功能点段落，防止再被合并回一套。
   运行前先起本地静态服务（默认 http://127.0.0.1:8017/app.html），可用 SP_TEST_URL 覆盖；
   playwright 通过 NODE_PATH 指向已有安装。 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const sq = s => String(s || '').replace(/\s+/g, '');

/* 用户给的功能点 → 期望在对应弹窗里出现的段落标题 */
const RETRO_SECTIONS = ['回溯性验证报告生成', '偏差识别支持', '改进建议生成', '数据治理优化支持'];
const FEEDBACK_SECTIONS = ['错误率量化分析', '完整率量化分析', '实际成效评估', '可复制优化策略形成', '质控体系改进支持'];

(async () => {
  const browser = await chromium.launch({ channel: process.env.SP_BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let checks = 0;
  const check = async (name, run) => { await run(); checks++; console.log('PASS ' + name); };

  /* 两个报告都是纸面文档形态（.qca-doc），章节标题用 h2，不再是指标卡 + panel 卡片 */
  const openReport = async action => {
    await page.locator('[data-qcc="' + action + '"]').click();
    await page.waitForSelector('.qcc-modal .qca-doc');
    return page.locator('.qcc-modal .qcc-modal-body');
  };
  const closeReport = async () => {
    await page.locator('.qcc-modal .qcc-modal-x').click();
    await page.waitForSelector('.qcc-modal', { state: 'detached' });
  };
  const panelTitles = async () => page.evaluate(() => Array.from(
    document.querySelectorAll('.qcc-modal .qca-doc h2')
  ).map(n => n.textContent.trim()));

  try {
    await page.goto(process.env.SP_TEST_URL || 'http://127.0.0.1:8017/app.html');
    await page.evaluate(() => { window.QCC.reset(); navigateTo('qcc-archives'); });
    await page.waitForSelector('.qca-table');

    let retroBody = '';
    let retroTitles = [];
    await check('回溯报告：四个功能点段落齐备', async () => {
      await openReport('arcReportRetro');
      const body = await page.locator('.qcc-modal').textContent();
      retroBody = sq(body);
      retroTitles = await panelTitles();
      RETRO_SECTIONS.forEach(t => {
        assert.ok(retroTitles.some(x => sq(x).indexOf(sq(t)) >= 0), '缺少段落「' + t + '」，实得：' + retroTitles.join(' / '));
      });
      assert.ok(retroBody.indexOf(sq('回溯时间范围')) >= 0, '缺少回溯时间范围');
      assert.ok(retroBody.indexOf(sq('规则版本')) >= 0, '缺少规则版本');
      assert.ok(retroBody.indexOf(sq('数据来源')) >= 0, '缺少数据来源');
    });

    await check('回溯报告：有导出表格 / PDF 页脚（R11）', async () => {
      assert.equal(await page.locator('.qcc-modal .qcc-modal-foot [data-qcc="arcReportCsv"]').count(), 1);
      assert.equal(await page.locator('.qcc-modal .qcc-modal-foot [data-qcc="arcReportPdf"]').count(), 1);
    });

    await check('回溯报告：偏差清单按规则聚合，无命中时明说未识别到偏差', async () => {
      const hasBias = await page.locator('.qcc-modal [data-qcc="arcGoEvent"]').count();
      if (hasBias === 0) {
        assert.ok(retroBody.indexOf(sq('未识别到偏差')) >= 0, '无命中时应显示「未识别到偏差」');
      } else {
        assert.ok(retroBody.indexOf(sq('涉及字段')) >= 0, '偏差清单缺「涉及字段」列');
        assert.ok(retroBody.indexOf(sq('来源事件')) >= 0, '偏差清单缺「来源事件」列');
      }
    });

    await check('回溯报告：改进建议逐条挂在字段上，并标注样例推导', async () => {
      /* 建议已由卡片列表改为「涉及字段 / 命中 / 关联规则 / 涉及科室 / 改进建议」表格 */
      assert.ok(retroBody.indexOf(sq('改进建议')) >= 0, '缺改进建议列');
      assert.ok(retroBody.indexOf(sq('关联规则')) >= 0, '缺关联规则列');
      assert.ok(retroBody.indexOf(sq('由命中字段与场景推导')) >= 0, '未标注建议来源口径');
    });

    await closeReport();

    let fbBody = '';
    let fbTitles = [];
    await check('反哺报告：五个功能点段落齐备', async () => {
      await openReport('arcReportFeedback');
      fbBody = sq(await page.locator('.qcc-modal').textContent());
      fbTitles = await panelTitles();
      FEEDBACK_SECTIONS.forEach(t => {
        assert.ok(fbTitles.some(x => sq(x).indexOf(sq(t)) >= 0), '缺少段落「' + t + '」，实得：' + fbTitles.join(' / '));
      });
    });

    await check('反哺报告：错误率 / 完整率都给出分子分母与来源', async () => {
      assert.ok(fbBody.indexOf(sq('优化前错误率')) >= 0, '错误率段缺「优化前错误率」列');
      assert.ok(fbBody.indexOf(sq('优化后错误率')) >= 0, '错误率段缺「优化后错误率」列');
      assert.ok(fbBody.indexOf(sq('优化前完整率')) >= 0, '完整率段缺「优化前完整率」列');
      assert.ok(fbBody.indexOf(sq('分子 / 分母')) >= 0, '缺分子分母列');
      assert.ok(fbBody.indexOf(sq('样例推导')) >= 0, '未标注样例推导口径');
    });

    await check('反哺报告：实际成效不造综合得分，只引用错误率 / 完整率 / 证据范围', async () => {
      assert.ok(fbBody.indexOf(sq('不引入综合得分')) >= 0, '成效段未声明不引入综合得分');
      assert.ok(fbBody.indexOf(sq('证据范围')) >= 0, '成效段缺证据范围');
      assert.ok(fbBody.indexOf(sq('结论边界')) >= 0, '成效段缺结论边界');
    });

    await check('反哺报告：策略段含版本 / 模板 / 来源，并声明不自动套用', async () => {
      assert.ok(fbBody.indexOf(sq('所属模板')) >= 0, '策略段缺所属模板列');
      assert.ok(fbBody.indexOf(sq('来源条目')) >= 0, '策略段缺来源条目列');
      assert.ok(fbBody.indexOf(sq('不自动套用')) >= 0, '未声明不自动套用');
    });

    await check('反哺报告：体系改进段有版本链与重跑入口，无导出页脚', async () => {
      assert.ok(await page.locator('.qcc-modal .qca-ver-chip').count() > 0, '缺版本链徽标');
      assert.equal(await page.locator('.qcc-modal [data-qcc="arcRerunRetro"]').count(), 1);
      assert.equal(await page.locator('.qcc-modal .qcc-modal-foot [data-qcc="arcReportCsv"]').count(), 0);
    });

    await check('两个弹窗内容确实不同：段落标题无交集，正文重合度低', async () => {
      const inter = retroTitles.filter(a => fbTitles.some(b => sq(b) === sq(a)));
      assert.deepEqual(inter, [], '两报告仍有相同段落：' + inter.join(' / '));
      /* 旧实现两者正文几乎一致；现在至少要有明显的段落差 */
      assert.notEqual(retroBody, fbBody);
      const same = retroTitles.filter(a => fbTitles.indexOf(a) >= 0).length;
      assert.equal(same, 0);
    });

    await closeReport();

    await check('导出表格：两个报告各自的 CSV 首行标题不同', async () => {
      /* 拦 URL.createObjectURL 读 blob 文本，不依赖 download 事件 */
      const grab = async action => {
        await page.locator('[data-qcc="' + action + '"]').click();
        await page.waitForSelector('.qcc-modal .qca-doc');
        const text = await page.evaluate(() => new Promise(resolve => {
          const orig = window.URL.createObjectURL;
          window.URL.createObjectURL = function (blob) {
            blob.text().then(t => { window.URL.createObjectURL = orig; resolve(t); });
            return orig.call(window.URL, blob);
          };
          window.QCC.actions.arcReportCsv();
        }));
        return text.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
      };
      const a = await grab('arcReportRetro');
      await closeReport();
      assert.ok(a.indexOf('回溯性验证与偏差分析报告') >= 0, '回溯 CSV 标题不对：' + a);
      const b = await grab('arcReportFeedback');
      await closeReport();
      assert.ok(b.indexOf('反哺成效评估与优化策略') >= 0, '反哺 CSV 标题不对：' + b);
      assert.notEqual(a, b);
    });

    await check('页面无 JS 报错', async () => {
      assert.deepEqual(errors, []);
    });

    console.log('ALL_PASS ' + checks + ' checks');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL ' + (e && e.message || e)); process.exit(1); });
