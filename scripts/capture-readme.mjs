import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const base = 'http://127.0.0.1:5174'
const out = 'docs/screenshots'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function freshPage(context) {
  const page = await context.newPage()
  await page.goto(`${base}/`)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByText('Seu mês em uma página.').waitFor()
  await page.waitForTimeout(700)
  return page
}

const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await freshPage(desktop)
await page.screenshot({ path: `${out}/dashboard.png` })

const year = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
}).format(new Date()))

await page.goto(`${base}/panorama?ano=${year}`)
await page.getByRole('heading', { name: 'Panorama', exact: true }).waitFor()
await page.waitForTimeout(500)
await page.screenshot({ path: `${out}/panorama.png` })

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
const mobilePage = await freshPage(mobile)
await mobilePage.screenshot({ path: `${out}/mobile.png` })

await browser.close()
