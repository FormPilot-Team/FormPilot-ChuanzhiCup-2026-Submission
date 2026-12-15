import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const out = process.env.ISLAND_EVIDENCE
const neon = process.env.ISLAND_SKIN !== 'original'
const capture = process.env.ISLAND_RECORD === '1' && out
const frames = []
if (capture) mkdirSync(join(out, 'frames'), { recursive: true })
if (out) mkdirSync(out, { recursive: true })
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 4291, strictPort: true } })
const base = 'http://127.0.0.1:4291'
const external = [], failed = [], requests = new Map(), errors = []
const samples = []
let browser, page, record
const screenshot = async name => {
  if (out) await page.screenshot({ path: join(out, '07-' + name + '.png'), timeout: 20000 })
}

try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ deviceScaleFactor: capture ? 1 : 0.5, serviceWorkers: 'block',
    viewport: capture ? { width: 1152, height: 704 } : { width: 1120, height: 800 } })
  // Block AND fail on any attempted egress, even if the app handles the network error.
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === base || ['data:', 'blob:'].includes(url.protocol)) return route.continue()
    console.log('external', url.origin, url.pathname)
    external.push(url.origin + url.pathname)
    return route.abort()
  })
  await context.routeWebSocket(/.*/, ws => { external.push(ws.url()); ws.close() })
  context.on('response', res => {
    const u = new URL(res.url())
    if (u.origin === base) requests.set(u.pathname, res.status())
    else if (/^https?:/.test(u.protocol)) external.push(u.href)
    if (res.status() >= 400) failed.push(res.url())
  })
  page = await context.newPage()
  page.on('pageerror', err => { errors.push(err.message); console.log('pageerror', err.message) })
  page.on('console', msg => { if (msg.type() === 'error') console.log(msg.text().slice(0, 160)) })
  await page.addInitScript(() => {
    if (window === parent || !location.pathname.includes('/island/racing/')) return
    history.replaceState(null, '', location.search ? location.search + '&debugScene=1' : '?debugScene=1')
    // Replay only the checked-in demo. Shift its framing for the steering calibration.
    navigator.mediaDevices.getUserMedia = async () => {
      const source = document.createElement('video')
      source.src = '/assets/demos/step-jack.mp4'
      source.playbackRate = 0.55
      source.loop = source.muted = source.playsInline = true
      await source.play()
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')
      const stream = canvas.captureStream(15)
      const start = performance.now()
      const paint = () => {
        if (!stream.active) { source.pause(); return }
        const t = (performance.now() - start) / 1000 % 12
        const shift = t < 2 || t >= 8 ? 0 : t < 5 ? 68 : -68
        ctx.fillStyle = '#eee'
        ctx.fillRect(0, 0, 640, 480)
        ctx.drawImage(source, 80 + shift, 0, 480, 480)
        requestAnimationFrame(paint)
      }
      paint()
      return stream
    }
  })
  await page.goto(base + '/games?game=racing')
  const skin = page.getByTestId('game-dialog').locator('select')
  await expect(skin).toHaveValue('neon')
  if (!neon) await skin.selectOption('original')
  await page.getByTestId('game-launch').click()
  const f = page.frameLocator('iframe')
  for (const sel of ['#preflight-stage1-next','[data-control="upper-body"]','#preflight-stage2-next','#preflight-calibrate']) {
    await f.locator(sel).click({ timeout: 30000 })
  }
  const child = page.frames().find(frame => frame.url().includes('/island/racing/'))
  let passed = false
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(2000)
    const status = await child.evaluate(() => ['#preflight-camera-status','#preflight-test-count','#preflight-live-hint'].map(id => document.querySelector(id)?.textContent))
    console.log(...status)
    if (status[1]?.includes('3 / 3')) { passed = true; break }
  }
  expect(passed).toBe(true)
  await screenshot('preflight')
  await f.locator('#preflight-calibrate').click()
  const cdp = capture ? await context.newCDPSession(page) : null
  if (cdp) {
    cdp.on('Page.screencastFrame', ({data, metadata, sessionId}) => {
      const file = String(frames.length).padStart(6, '0') + '.jpg'
      writeFileSync(join(out, 'frames', file), Buffer.from(data, 'base64'))
      frames.push({ file, ms: metadata.timestamp * 1000 })
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 91, everyNthFrame: 1 })
  }
  await f.locator('#preflight-launch').click()
  await child.waitForFunction('window.__racingDebug?.game.running', null, { timeout: 60000 })
  const started = Date.now()
  let captured = false
  while (Date.now() - started < 900000) {
    const sample = await child.evaluate(() => {
      const g = window.__racingDebug.game
      return { ms: Date.now(), view: g.scene.islandCar?.userData.view, elapsed: g.elapsed, total: g.totalSeconds, control: g.controlMode, scene: g.scene.raceCarMode,
        status: g.scene.raceCarLoadStatus, tracking: g.currentControls?.tracking, points: g.pose.getImage()?.length,
        distance: g.city?.distance, running: g.running, paused: g.paused, input: g.pose.inputState,
        camera: g.pose.inputSource, error: g.pose.lastError?.message, time: g.pose.videoEl.currentTime,
        reason: g.currentControls?.warning, countdown: g.raceStartSequence?.elapsed }
    })
    samples.push(sample)
    console.log(JSON.stringify(sample))
    if (sample.paused) throw new Error('Tracking paused')
    if (!sample.running) break
    if (!captured && sample.elapsed > 5) { await screenshot('body'); captured = true }
    await page.waitForTimeout(capture ? 800 : 3500)
  }
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 15000 })
  await expect(f.locator('#report-grid .m-value').first()).toContainText('1 分 0 秒')
  await page.waitForTimeout(1100)
  await expect(f.locator('#report-title')).toHaveText('海边赛车道')
  if (neon) {
    await f.locator('.report-card').evaluate(async card => {
      const url = getComputedStyle(card).backgroundImage.match(/url\("([^"]+)"\)/)?.[1]
      if (!url) throw new Error('Missing island result artwork')
      const image = new Image()
      image.src = url
      await image.decode()
    })
  }
  await screenshot('result')
  if (cdp) {
    await cdp.send('Page.stopScreencast')
    writeFileSync(join(out, 'frames.json'), JSON.stringify(frames))
    expect(frames.length).toBeGreaterThan(60)
  }
  await page.getByTestId('game-return').click()
  await expect(page.getByTestId('game-start-racing')).toBeVisible()
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  expect(rows).toHaveLength(1)
  record = rows[0]
  expect(samples[0]).toMatchObject({ control: 'upper-body', total: 60, scene: 'basic' })
  expect(samples.some(s => s.points === 33 && s.tracking && s.distance > 0)).toBe(true)
  if (neon) expect(samples[0].status).toBe('sprite')
  expect(record.gameId).toBe('racing')
  expect(record.durationMs).toBeGreaterThanOrEqual(60000)
  for (const pattern of [/pose_landmarker_lite\.task$/, /vision_bundle\.mjs$/, /vision_wasm.*\.wasm$/]) {
    expect([...requests].some(([path, code]) => pattern.test(path) && code === 200)).toBe(true)
  }
  expect(external).toEqual([])
  expect(failed).toEqual([])
  expect(errors).toEqual([])
  console.log('PASS', record, 'external attempts', external.length)
} catch (error) {
  if (page) await screenshot('failure').catch(() => {})
  throw error
} finally {
  await browser?.close()
  server.httpServer.close()
  if (out) writeFileSync(join(out, '07-network.json'), JSON.stringify({ record, external, failed, errors, samples, responses: Object.fromEntries(requests) }, null, 2))
}
