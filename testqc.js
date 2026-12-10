let chromium
try { ({ chromium } = require('playwright')) } catch (e) { ({ chromium } = require('D:/npm-global/node_modules/@playwright/cli/node_modules/playwright')) }
const CHROME = 'C:\\Users\\admin\\AppData\\Local\\ms-playwright\\chromium-1255\\chrome-win64\\chrome.exe'
;(async () => {
  const b = await chromium.launch({ executablePath: CHROME, headless: true })
  const ctx = await b.newContext({ viewport: { width: 1640, height: 950 } })
  await ctx.addInitScript(() => { try { localStorage.clear() } catch (e) {} })
  const p = await ctx.newPage(); const errs = []
  p.on('pageerror', e => errs.push(e.message))
  await p.goto('http://localhost:8017/app.html', { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(1300)
  // 通过 API 把一个病例置为「通过」，验证列与筛选联动
  const setup = await p.evaluate(() => {
    const M = window.qcMdt
    const row = M.mixCases({ limit: 1 }).rows[0]
    const key = row.r.key
    M.submitOpinion(key, { note: '资料齐全，判定通过', needsRectification: false })
    M.confirmExpert(key, { note: '专家确认', consistencyNote: '' })
    M.submitRectification(key, { evidence: '已补全年限' })
    const rv = M.reviewOf(key)
    return { key, status: rv && rv.status, qc: M.qcStateOf(M.byKey(key)) }
  })
  await p.evaluate(() => window.qcRender('qc-mdt-detail'))
  await p.waitForTimeout(600)
  const after = await p.evaluate(() => {
    const sel = document.querySelector('[data-qcmdt-scope="qc"]')
    const badges = [...document.querySelectorAll('.qc-card table tbody tr')].slice(0,5).map(tr => {
      const tds = tr.querySelectorAll('td'); return tds[8] ? tds[8].textContent.trim() : ''
    })
    return { qcOpts: sel ? [...sel.options].map(o=>o.textContent) : null, badges }
  })
  console.log(JSON.stringify({ setup, after, errs }, null, 1))
  await b.close()
})().catch(e => { console.log('ERR ' + e.stack); process.exit(1) })
