import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'

const base = process.env.TOKRIII_VERIFY_BASE_URL || 'http://127.0.0.1:3467'
const out = process.env.TOKRIII_VERIFY_OUTPUT || '/tmp/tokri-mobile-verification'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const results = []
const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
async function context(width = 390, mobile = true) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile })
  // Never submit an order, OTP, payment, address or authenticated-cart mutation.
  await ctx.route('**/api/**', (route) => {
    const req = route.request()
    if (['GET', 'HEAD'].includes(req.method()) || (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/checkout/quote')) return route.continue()
    throw new Error(`Unexpected API mutation: ${req.method()} ${new URL(req.url()).pathname}`)
  })
  const page = await ctx.newPage()
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable')
  await cdp.send('Network.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 180000, uploadThroughput: 90000 })
  const errors = [], requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), time: Date.now() }))
  return { ctx, page, cdp, errors, requests }
}
async function open(page, route) {
  const response = await page.goto(`${base}${route}`, { waitUntil: 'networkidle', timeout: 90000 })
  assert.equal(response.status(), 200)
  const reject = page.getByRole('button', { name: 'Reject', exact: true })
  if (await reject.isVisible()) await reject.click()
}
async function state(page) {
  return page.evaluate(() => {
    const root = document.querySelector('main .overflow-y-auto')
    const images = [...document.querySelectorAll('article img')]
    return { url: location.href, title: document.title, canonical: document.querySelector('link[rel="canonical"]')?.href, cards: document.querySelectorAll('article[role="link"]').length, firstProduct: document.querySelector('article[role="link"] h3')?.innerText, elements: document.querySelectorAll('*').length, top: root?.scrollTop, height: root?.scrollHeight, viewport: root?.clientHeight, images: images.map((i) => ({ src: i.currentSrc, width: i.naturalWidth, height: i.naturalHeight, displayWidth: i.clientWidth, ready: i.complete, originalRetried: i.dataset.originalRetried })) }
  })
}
async function run(name, fn) {
  if (process.env.TOKRIII_VERIFY_CASES && !new RegExp(process.env.TOKRIII_VERIFY_CASES).test(name)) return
  try { const data = await fn(); results.push({ name, passed: true, data }); console.log('PASS', name) }
  catch (e) { results.push({ name, passed: false, error: e.stack }); console.error('FAIL', name, e.message); throw e }
  finally { fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify(results, null, 2)) }
}
try {
  for (let repeat = 1; repeat <= 3; repeat++) await run(`mobile-scroll-${repeat}`, async () => {
    const t = await context()
    try {
      const { page, cdp, requests, errors } = t
      await open(page, '/shop?category=exotic')
      const initial = await state(page)
      assert.ok(initial.cards > 0)
      assert.ok(initial.images.some((i) => i.src.includes('/_next/image?') && i.ready && !i.originalRetried), 'Optimized images must really load')
      const a = await metrics(cdp)
      await page.waitForTimeout(2500)
      const b = await metrics(cdp)
      assert.ok(b.LayoutCount - a.LayoutCount <= 2, 'Festive animations must not continuously lay out the page')
      assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.animationName?.includes('flameFlicker')).every((a) => a.playState === 'running')), true)
      const start = Date.now()
      await page.mouse.move(280, 450)
      await page.mouse.wheel(0, 1900)
      await page.waitForTimeout(8000)
      const first = await state(page)
      assert.ok(first.cards > initial.cards, 'Automatic pagination must still work')
      assert.ok(first.cards <= initial.cards + 24, 'One scroll must not load the entire catalog')
      assert.ok(first.top <= 1910, 'Content append must not move the shopper down the page')
      const rsc = requests.filter((r) => r.time >= start && r.url.includes('_rsc'))
      assert.equal(rsc.filter((r) => new URL(r.url).pathname === '/shop').length, 0, 'Scroll tracking must not render a new Shop route')
      const slug = new URL(first.url).searchParams.get('category')
      assert.ok(first.canonical.endsWith(`/shop?category=${slug}`), 'Canonical must track the displayed category')
      // A later deliberate scroll must load another page/category, not stall.
      await page.mouse.wheel(0, 1800)
      await page.waitForTimeout(2500)
      const second = await state(page)
      assert.ok(second.cards > first.cards, 'Subsequent scrolling must continue loading')
      assert.deepEqual(errors, [])
      await page.screenshot({ path: path.join(out, `mobile-scroll-${repeat}.png`) })
      return { initial, first, second, idleLayouts: b.LayoutCount - a.LayoutCount, idleTaskMs: 1000 * (b.TaskDuration - a.TaskDuration), requests: requests.filter((r) => r.time >= start), errors }
    } finally { await t.ctx.close() }
  })
  await run('category-product-back-search-cart', async () => {
    const t = await context()
    try {
      const { page, errors } = t
      await open(page, '/shop?category=exotic')
      await page.getByRole('button', { name: 'Fresh Fruits', exact: true }).tap()
      await page.waitForTimeout(2500)
      assert.equal(new URL(page.url()).searchParams.get('category'), 'fresh-fruits')
      const category = await state(page)
      assert.match(category.title, /Fresh Fruits/)
      await page.locator('article[role="link"]').first().tap()
      await page.waitForTimeout(2200)
      assert.match(new URL(page.url()).pathname, /^\/product\//)
      const product = await state(page)
      await page.goBack({ waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(2200)
      assert.equal(new URL(page.url()).searchParams.get('category'), 'fresh-fruits')
      const restored = await state(page)
      assert.equal(restored.firstProduct, category.firstProduct)
      assert.match(restored.title, /Fresh Fruits/)
      await page.locator('#mobile-search').fill('apple')
      await page.waitForTimeout(2000)
      assert.ok(await page.getByRole('link').filter({ hasText: /apple/i }).count(), 'Search must render product results')
      await page.locator('#mobile-search').fill('')
      for (let i = 0; i < 3; i++) {
        await page.locator('article[role="link"]').first().getByRole('button', { name: 'ADD', exact: true }).tap()
        await page.waitForTimeout(700)
        await page.locator('article[role="link"]').first().getByRole('button', { name: 'Decrease quantity', exact: true }).tap()
        await page.waitForTimeout(700)
      }
      await page.locator('article[role="link"]').first().getByRole('button', { name: 'ADD', exact: true }).tap()
      await page.waitForTimeout(1000)
      await open(page, '/cart')
      await page.getByText('My Cart', { exact: true }).waitFor({ state: 'visible' })
      assert.doesNotMatch(await page.locator('body').innerText(), /your cart is empty/i)
      assert.ok((await page.locator('body').innerText()).includes(category.firstProduct))
      await open(page, '/checkout')
      assert.ok((await page.locator('main').innerText()).length > 20)
      assert.deepEqual(errors, [])
      return { category, product, checkout: await state(page), errors }
    } finally { await t.ctx.close() }
  })
  await run('optimized-image-fallback', async () => {
    const t = await context()
    try {
      await t.ctx.route('**/_next/image?**', (route) => route.fulfill({ status: 503, body: 'Simulated optimizer outage' }))
      await open(t.page, '/shop?category=exotic')
      const first = t.page.locator('article[role="link"] img').first()
      await first.evaluate((i) => i.decode())
      const image = await first.evaluate((i) => ({ src: i.currentSrc, ready: i.complete && i.naturalWidth > 0, srcset: i.getAttribute('srcset'), retried: i.dataset.originalRetried }))
      assert.ok(image.ready && image.retried)
      assert.ok(!image.src.includes('/_next/image?'))
      assert.ok(/^https?:\/\//.test(image.src) && image.src.includes('/uploads/'), 'Fallback must show the original photograph, not a placeholder')
      assert.equal(image.srcset, null)
      assert.deepEqual(t.errors, [])
      return image
    } finally { await t.ctx.close() }
  })
  await run('reverse-pagination-preserves-position', async () => {
    const t = await context()
    let anchor
    try {
      await open(t.page, '/shop?category=imported')
      const initial = await state(t.page)
      anchor = await t.page.locator('article[role="link"]').first().elementHandle()
      await t.page.locator('main .overflow-y-auto').first().evaluate((root) => { root.scrollTop = 100 })
      const expected = await anchor.boundingBox()
      await t.page.waitForTimeout(3000)
      const after = await state(t.page)
      const position = await anchor.boundingBox()
      assert.ok(after.cards > initial.cards, 'Scrolling near the top must still load earlier products')
      assert.ok(position && Math.abs(position.y - expected.y) < 3, `Prepending must preserve the visible product position: ${JSON.stringify({ expected, position, initialCards: initial.cards, afterCards: after.cards })}`)
      assert.deepEqual(t.errors, [])
      return { initial, after, expected, position }
    } finally { await anchor?.dispose(); await t.ctx.close() }
  })
  await run('public-pages-and-deep-links', async () => {
    const t = await context()
    try {
      const pages = []
      for (const route of ['/', '/category/imported', '/shop?category=premium', '/account', '/profile', '/login', '/about', '/blog', '/help-faqs', '/returns-policy', '/privacy-policy', '/terms-and-conditions', '/support-center', '/careers']) {
        await open(t.page, route)
        const entry = await state(t.page)
        assert.ok((await t.page.locator('main').innerText()).length > 10)
        if (route === '/blog') {
          const cover = t.page.locator('main a[href^="/blog/"] img').first()
          await cover.evaluate((image) => image.decode())
          assert.ok((await cover.evaluate((image) => image.currentSrc)).includes('/_next/image?'), 'Blog covers must load responsive thumbnails')
          await t.page.screenshot({ path: path.join(out, 'blog.png') })
        }
        pages.push({ route, ...entry })
      }
      assert.deepEqual(t.errors, [])
      return { pages, errors: t.errors }
    } finally { await t.ctx.close() }
  })
  await run('desktop-shop', async () => {
    const t = await context(1440, false)
    try {
      await open(t.page, '/shop?category=exotic')
      await t.page.getByRole('button', { name: 'Premium', exact: true }).click()
      await t.page.waitForTimeout(2000)
      assert.equal(new URL(t.page.url()).searchParams.get('category'), 'premium')
      const response = await t.page.request.get(`${base}/api/v1/products?category=premium&page=1&limit=24`)
      const catalogue = await response.json()
      await t.page.locator('main section.overflow-y-auto').evaluate((root) => { root.scrollTop = root.scrollHeight })
      await t.page.waitForTimeout(2000)
      if (catalogue.hasMore) assert.ok((await state(t.page)).cards > catalogue.products.length, 'Desktop pagination must continue after a category change')
      const a = await metrics(t.cdp)
      await t.page.waitForTimeout(2500)
      const b = await metrics(t.cdp)
      // Desktop sparkles are SVG animations too; capture their separate cost.
      assert.deepEqual(t.errors, [])
      await t.page.screenshot({ path: path.join(out, 'desktop-shop.png') })
      return { state: await state(t.page), idleLayouts: b.LayoutCount - a.LayoutCount, errors: t.errors }
    } finally { await t.ctx.close() }
  })
} finally { await browser.close() }
