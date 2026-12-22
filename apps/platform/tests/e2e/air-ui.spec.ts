import { expect, test, type Page } from '@playwright/test'
import { AIR_UI_ENABLED_KEY, AIR_UI_GUIDE_SEEN_KEY } from '../../src/features/airUi/airUiStorage'
import { markOnboardingSeen } from './support/onboarding'

type AirTestWindow = Window & {
  __airUiTestHand?: {
    present?: boolean
    gesture?: 'none' | 'open' | 'fist' | 'pinch' | 'point'
    x?: number
    y?: number
  } | null
  __cameraCalls?: number
  __stoppedTracks?: number
}

async function installMockCamera(page: Page, mode: 'ok' | 'deny' = 'ok') {
  await page.addInitScript(({ cameraMode }) => {
    const win = window as AirTestWindow
    win.__cameraCalls = 0
    win.__stoppedTracks = 0
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        win.__cameraCalls = (win.__cameraCalls ?? 0) + 1
        if (cameraMode === 'deny') {
          throw new DOMException('Permission denied', 'NotAllowedError')
        }
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 480
        canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height)
        const stream = canvas.captureStream(15)
        for (const track of stream.getTracks()) {
          const origStop = track.stop.bind(track)
          track.stop = () => {
            win.__stoppedTracks = (win.__stoppedTracks ?? 0) + 1
            origStop()
          }
        }
        return stream
      },
    })
  }, { cameraMode: mode })
}

async function setTestHand(
  page: Page,
  hand: AirTestWindow['__airUiTestHand'],
) {
  await page.evaluate((next) => {
    ;(window as AirTestWindow).__airUiTestHand = next
  }, hand)
}

function collectRuntimeErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) {
      errors.push(msg.text())
    }
  })
  return errors
}

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
})

test('Air UI 1: no camera requested on load; denied permission falls back silently without errors', async ({ page }) => {
  const errors = collectRuntimeErrors(page)
  await installMockCamera(page, 'deny')

  await page.goto('/')
  await expect(page.getByTestId('web-home')).toBeVisible()
  await expect(page.locator('#fh-landing')).toHaveAttribute('data-orb-mode', 'video')
  await expect(page.getByTestId('air-ui-toggle')).toContainText('开启体感互动')
  await expect(page.getByTestId('air-ui-privacy')).toContainText('画面只在本机处理，不上传')
  expect(await page.evaluate(() => (window as AirTestWindow).__cameraCalls ?? 0)).toBe(0)

  // Clicking opt-in when permission is denied must fall back silently to original orb.
  await page.getByTestId('air-ui-toggle').click()
  await expect.poll(() => page.evaluate(() => (window as AirTestWindow).__cameraCalls ?? 0)).toBe(1)
  await expect(page.locator('#fh-landing')).toHaveAttribute('data-orb-mode', 'video')
  await expect(page.getByTestId('home-particle-orb')).toHaveCount(0)
  await expect(page.getByTestId('web-toast')).toHaveText('')

  // Mouse interaction remains 100% usable.
  await page.getByTestId('home-metric-toggle').click()
  await expect(page.getByTestId('home-metric-toggle')).toHaveAttribute('aria-expanded', 'true')

  // AI Coach intro behaves identically with zero auto camera request.
  await page.goto('/coach')
  await expect(page.getByTestId('coach-orb-stage')).toBeVisible()
  await expect(page.getByTestId('coach-particle-orb')).toHaveCount(0)
  expect(await page.evaluate(() => (window as AirTestWindow).__cameraCalls ?? 0)).toBe(0)
  expect(errors).toEqual([])
})

test('Air UI 2: simulated hand drives Home particle orb scatter/gather/move and completes pinch air-click', async ({ page }) => {
  const errors = collectRuntimeErrors(page)
  await page.goto('/')

  // Seed DEV simulated hand hook before toggling Air UI on.
  await setTestHand(page, { present: true, gesture: 'fist', x: 0.5, y: 0.5 })
  await page.getByTestId('air-ui-toggle').click()

  // First-time senior-friendly guide appears briefly.
  await expect(page.getByTestId('air-ui-guide')).toBeVisible()
  await expect(page.getByTestId('air-ui-guide')).toContainText('张开手掌试试')
  await expect(page.getByTestId('air-ui-guide')).toContainText('捏一下手指 = 点击')

  const orb = page.getByTestId('home-particle-orb')
  await expect(orb).toBeVisible()
  await expect(page.locator('#fh-landing')).toHaveAttribute('data-orb-mode', 'particles')

  // Open palm + move hand right -> particles scatter and shift right.
  await setTestHand(page, { present: true, gesture: 'open', x: 0.82, y: 0.45 })
  await expect.poll(async () => Number(await orb.getAttribute('data-dispersion')), { timeout: 5000 }).toBeGreaterThan(0.75)
  await expect.poll(async () => Number(await orb.getAttribute('data-hand-x')), { timeout: 5000 }).toBeGreaterThan(0.65)

  // Closed fist + move hand left -> particles converge back into orb and shift left.
  await setTestHand(page, { present: true, gesture: 'fist', x: 0.2, y: 0.5 })
  await expect.poll(async () => Number(await orb.getAttribute('data-dispersion')), { timeout: 5000 }).toBeLessThan(0.22)
  await expect.poll(async () => Number(await orb.getAttribute('data-hand-x')), { timeout: 5000 }).toBeLessThan(0.38)

  // Air-click a large opt-in target on Home using pinch hold.
  const metricToggle = page.getByTestId('home-metric-toggle')
  await metricToggle.scrollIntoViewIfNeeded()
  const box = await metricToggle.boundingBox()
  expect(box).not.toBeNull()
  const viewport = page.viewportSize()!
  const targetX = (box!.x + box!.width / 2) / viewport.width
  const targetY = (box!.y + box!.height / 2) / viewport.height

  // Point at target -> cursor appears and target highlights.
  await setTestHand(page, { present: true, gesture: 'point', x: targetX, y: targetY })
  await expect(page.getByTestId('air-cursor')).toHaveAttribute('data-visible', 'true')
  await expect(metricToggle).toHaveAttribute('data-air-hovered', 'true')

  // Pinch over target -> confirms click and expands summary card.
  await setTestHand(page, { present: true, gesture: 'pinch', x: targetX, y: targetY })
  await expect(metricToggle).toHaveAttribute('aria-expanded', 'true', { timeout: 4000 })

  // Hand leaves frame -> cursor hides promptly.
  await setTestHand(page, { present: false, gesture: 'none' })
  await expect(page.getByTestId('air-cursor')).toHaveAttribute('data-visible', 'false', { timeout: 3000 })

  // Preference persisted locally and can be toggled off anytime.
  expect(await page.evaluate((k) => localStorage.getItem(k), AIR_UI_ENABLED_KEY)).toBe('1')
  expect(await page.evaluate((k) => localStorage.getItem(k), AIR_UI_GUIDE_SEEN_KEY)).toBe('1')
  await page.getByTestId('air-ui-toggle').click()
  await expect(page.getByTestId('home-particle-orb')).toHaveCount(0)
  expect(await page.evaluate((k) => localStorage.getItem(k), AIR_UI_ENABLED_KEY)).toBe('0')
  expect(errors).toEqual([])
})

test('Air UI 3: AI Coach stage particle orb reacts to gestures and dwell (~0.8 s) clicks into AI Coach', async ({ page }) => {
  const errors = collectRuntimeErrors(page)
  await page.goto('/coach')

  // Over the orb itself: a hand resting on one of the question buttons would click it.
  await setTestHand(page, { present: true, gesture: 'open', x: 0.5, y: 0.3 })
  await page.getByTestId('air-ui-toggle').click()

  const coachOrb = page.getByTestId('coach-particle-orb')
  await expect(coachOrb).toBeVisible()
  await expect(page.getByTestId('coach-orb-stage')).toHaveAttribute('data-orb-state', 'particles')
  await expect.poll(async () => Number(await coachOrb.getAttribute('data-dispersion')), { timeout: 5000 }).toBeGreaterThan(0.75)

  // Close fist -> particles gather tightly.
  await setTestHand(page, { present: true, gesture: 'fist', x: 0.35, y: 0.5 })
  await expect.poll(async () => Number(await coachOrb.getAttribute('data-dispersion')), { timeout: 5000 }).toBeLessThan(0.22)

  // Dwell (~0.8 s) on the large "开始画像 →" button to enter AI Coach without mouse.
  const enterBtn = page.getByTestId('coach-enter')
  const box = await enterBtn.boundingBox()
  expect(box).not.toBeNull()
  const viewport = page.viewportSize()!
  const targetX = (box!.x + box!.width / 2) / viewport.width
  const targetY = (box!.y + box!.height / 2) / viewport.height

  await setTestHand(page, { present: true, gesture: 'point', x: targetX, y: targetY })
  await expect(enterBtn).toHaveAttribute('data-air-hovered', 'true', { timeout: 3000 })
  await expect(page.getByTestId('coach-profile')).toBeVisible({ timeout: 4000 })

  // Verify form controls (inputs, selects, submit) never opt into data-air-target.
  expect(await page.locator('input[data-air-target], select[data-air-target], textarea[data-air-target], [data-testid="coach-submit"][data-air-target]').count()).toBe(0)
  expect(errors).toEqual([])
})

test('Air UI 4: reduced-motion disables particle animation; real tracker uses local hand assets and releases camera on leave', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await setTestHand(page, { present: true, gesture: 'open', x: 0.5, y: 0.5 })
  await page.getByTestId('air-ui-toggle').click()
  await expect(page.getByTestId('air-ui-toggle')).toContainText('关闭体感互动')
  await expect(page.getByTestId('home-particle-orb')).toHaveCount(0)

  // Verify real camera path loads only local /island/hands assets with zero external egress and releases tracks on navigation.
  const external: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && baseURL && new URL(req.url()).origin !== baseURL) {
      external.push(req.url())
    }
  })
  await page.route('**/island/hands/vision.mjs', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        export const FilesetResolver = { forVisionTasks: async (wasm) => wasm }
        export const HandLandmarker = {
          createFromOptions: async (wasm, options) => {
            document.documentElement.dataset.airHandAssets = wasm + ' ' + options.baseOptions.modelAssetPath
            return { detectForVideo: () => ({ landmarks: [] }), close: () => {} }
          }
        }
      `,
    }),
  )

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await installMockCamera(page, 'ok')
  await page.addInitScript(() => {
    ;(window as AirTestWindow).__airUiTestHand = null
    localStorage.setItem('formpilot.air-ui.enabled:v1', '0')
  })
  await page.goto('/')
  await page.getByTestId('air-ui-toggle').click()
  await expect.poll(() => page.evaluate(() => (window as AirTestWindow).__cameraCalls ?? 0), { timeout: 10000 }).toBe(1)
  await expect(page.locator('html')).toHaveAttribute('data-air-hand-assets', '/wasm /island/hands/hand.task', { timeout: 10000 })
  expect(external).toEqual([])

  // Navigating to a training page (/smart-training) stops camera track synchronously before leaving Home.
  const stoppedBeforeNav = await page.evaluate(() => {
    const startLink = document.querySelector<HTMLAnchorElement>('[data-testid="home-first-training"]')
    if (!startLink) return -1
    const before = (window as AirTestWindow).__stoppedTracks ?? 0
    const onNav = (e: MouseEvent) => e.preventDefault()
    startLink.addEventListener('click', onNav, false)
    startLink.click()
    return ((window as AirTestWindow).__stoppedTracks ?? 0) - before
  })
  expect(stoppedBeforeNav).toBeGreaterThanOrEqual(1)
})

test('Air UI 5: AI Coach orb has zero occlusion across 1920x1080, 1440x900, 1280x720 and cursor stays inside viewport edges', async ({ page }) => {
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]

  for (const vp of viewports) {
    await page.setViewportSize(vp)
    await page.goto('/coach')
    await setTestHand(page, { present: true, gesture: 'open', x: 0.5, y: 0.5 })
    const toggle = page.getByTestId('air-ui-toggle')
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') {
      await toggle.click()
    }
    const orbStage = page.getByTestId('coach-orb-stage')
    await expect(orbStage).toHaveAttribute('data-orb-state', 'particles', { timeout: 5000 })
    const particleOrb = page.getByTestId('coach-particle-orb')
    await expect.poll(async () => Number(await particleOrb.getAttribute('data-dispersion')), { timeout: 5000 }).toBeGreaterThan(0.7)

    const [stageBox, copyBox, findingsBox, btnBox] = await Promise.all([
      orbStage.boundingBox(),
      page.locator('.signals-copy').boundingBox(),
      page.locator('.signals-findings').boundingBox(),
      toggle.boundingBox(),
    ])
    expect(stageBox && copyBox && findingsBox && btnBox, `${vp.width}x${vp.height}`).toBeTruthy()
    // Orb stage sits strictly between left copy and right card, and strictly above the toggle button.
    expect(stageBox!.x, `${vp.width} left clearance`).toBeGreaterThanOrEqual(copyBox!.x + copyBox!.width - 2)
    expect(stageBox!.x + stageBox!.width, `${vp.width} right clearance`).toBeLessThanOrEqual(findingsBox!.x + 2)
    expect(stageBox!.y + stageBox!.height, `${vp.width} button clearance`).toBeLessThanOrEqual(btnBox!.y + 2)

    // Bottom-edge cursor clamping: pointing to y = 0.99 keeps the entire cursor ring inside the viewport and flips label above.
    await setTestHand(page, { present: true, gesture: 'point', x: 0.5, y: 0.99 })
    const cursor = page.getByTestId('air-cursor')
    await expect(cursor).toHaveAttribute('data-visible', 'true')
    await expect(cursor).toHaveAttribute('data-label-pos', 'top')
    const cursorBox = await cursor.boundingBox()
    expect(cursorBox).not.toBeNull()
    expect(cursorBox!.y + cursorBox!.height).toBeLessThanOrEqual(vp.height + 1)
    expect(cursorBox!.y).toBeGreaterThanOrEqual(0)
  }
})

test('Air UI 6: Routines page supports air scrolling, silhouette card hover, air-click entry, and camera release before training', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('formpilot.air-ui.enabled:v1', '1')
    localStorage.setItem('formpilot.air-ui.guide-seen:v1', '1')
    ;(window as AirTestWindow).__airUiTestHand = { present: true, gesture: 'point', x: 0.5, y: 0.5 }
  })
  await page.goto('/routines')
  await expect(page.getByTestId('air-particle-stage')).toBeVisible()

  // Center deadzone must NOT scroll.
  await setTestHand(page, { present: true, gesture: 'open', x: 0.5, y: 0.5 })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  // Holding open palm near bottom edge engages smooth downward air scrolling.
  await setTestHand(page, { present: true, gesture: 'open', x: 0.5, y: 0.95 })
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 4000 }).toBeGreaterThan(60)

  // Return to top, hover a routine card, verify silhouette particle activation, and air-click into routine.
  await page.evaluate(() => window.scrollTo(0, 0))
  const openBtn = page.getByTestId('routine-open-baduanjin')
  const box = await openBtn.boundingBox()
  expect(box).not.toBeNull()
  const tx = (box!.x + box!.width / 2) / 1440
  const ty = (box!.y + box!.height / 2) / 900
  await setTestHand(page, { present: true, gesture: 'point', x: tx, y: ty })
  await expect(page.getByTestId('routine-card-baduanjin')).toHaveAttribute('data-air-card-active', 'true', { timeout: 3000 })
  await setTestHand(page, { present: true, gesture: 'pinch', x: tx, y: ty })
  await expect(page).toHaveURL(/\/routines\/baduanjin$/, { timeout: 5000 })

  // Verify real camera tracks are synchronously released when clicking 智能跟练 → from /routines.
  await installMockCamera(page, 'ok')
  await page.route('**/island/hands/vision.mjs', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        export const FilesetResolver = { forVisionTasks: async (wasm) => wasm }
        export const HandLandmarker = {
          createFromOptions: async () => ({ detectForVideo: () => ({ landmarks: [] }), close: () => {} })
        }
      `,
    }),
  )
  await page.addInitScript(() => {
    ;(window as AirTestWindow).__airUiTestHand = null
    localStorage.setItem('formpilot.air-ui.enabled:v1', '1')
  })
  await page.goto('/routines')
  await expect.poll(() => page.evaluate(() => (window as AirTestWindow).__cameraCalls ?? 0), { timeout: 10000 }).toBeGreaterThanOrEqual(1)
  await expect(page.getByTestId('web-air-toggle')).toHaveAttribute('data-air-status', 'active', { timeout: 10000 })

  const stoppedOnRoutineEnter = await page.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>('[data-testid="routine-open-baduanjin"]')
    if (!link) return -1
    const before = (window as AirTestWindow).__stoppedTracks ?? 0
    link.addEventListener('click', (e) => e.preventDefault(), false)
    link.click()
    return ((window as AirTestWindow).__stoppedTracks ?? 0) - before
  })
  expect(stoppedOnRoutineEnter).toBeGreaterThanOrEqual(1)
})

test('Air UI 7: Living Island Map supports topbar toggle, nav proximity magnification, and air-click opening a landmark dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/island/games.json', (route) => route.fulfill({ json: ['apple', 'boating', 'archery', 'racing', 'color-match', 'english-touch'] }))
  await page.addInitScript(() => {
    localStorage.setItem('formpilot.air-ui.enabled:v1', '1')
    localStorage.setItem('formpilot.air-ui.guide-seen:v1', '1')
    ;(window as AirTestWindow).__airUiTestHand = { present: true, gesture: 'point', x: 0.5, y: 0.04 }
  })
  await page.goto('/games')
  await expect(page.getByTestId('island-living-stage')).toBeVisible()
  await expect(page.getByTestId('island-ambient-canvas')).toBeVisible()
  await expect(page.getByTestId('web-air-toggle')).toHaveAttribute('aria-pressed', 'true')

  // Pointer near topbar activates nav proximity magnification.
  await expect(page.locator('html')).toHaveAttribute('data-air-nav-near', 'true', { timeout: 3000 })

  // Air-click the Apple Orchard landmark to open the game launch dialog.
  const applePin = page.getByTestId('game-start-apple')
  const box = await applePin.boundingBox()
  expect(box).not.toBeNull()
  const ax = (box!.x + box!.width / 2) / 1440
  const ay = (box!.y + box!.height / 2) / 900
  await setTestHand(page, { present: true, gesture: 'point', x: ax, y: ay })
  await expect(applePin).toHaveAttribute('data-air-hovered', 'true', { timeout: 3000 })
  await setTestHand(page, { present: true, gesture: 'pinch', x: ax, y: ay })
  await expect(page.getByTestId('game-dialog')).toHaveAttribute('open', '', { timeout: 4000 })
  await expect(page.locator('#game-dialog-title')).toHaveText('摘苹果')

  // Topbar toggle disables Air UI cleanly.
  await page.getByTestId('game-return').click()
  await page.getByTestId('web-air-toggle').click()
  await expect(page.getByTestId('web-air-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('air-particle-stage')).toHaveCount(0)
})

test('Air UI 8: hovering a landmark (mouse or air pointer) previews that game\'s first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/island/games.json', (route) => route.fulfill({ json: ['apple', 'boating', 'archery', 'racing', 'color-match', 'english-touch'] }))
  await page.goto('/games')
  const preview = page.getByTestId('island-preview')
  await expect(preview).toHaveCount(0)

  // Mouse hover: the preview opens for that game, with its still loaded, and closes when the pointer leaves.
  await page.getByTestId('game-start-color-match').hover()
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('data-game', 'color-match')
  await expect(preview).toContainText('同色出击')
  await expect.poll(() => preview.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(960)
  await expect(preview).toHaveCSS('pointer-events', 'none')
  await page.mouse.move(5, 895)
  await expect(preview).toHaveCount(0)

  // Air pointer hover shows the same preview; opening the dialog hides it.
  await page.addInitScript(() => {
    localStorage.setItem('formpilot.air-ui.enabled:v1', '1')
    localStorage.setItem('formpilot.air-ui.guide-seen:v1', '1')
    ;(window as AirTestWindow).__airUiTestHand = { present: false }
  })
  await page.reload()
  const boat = page.getByTestId('game-start-boating')
  const box = await boat.boundingBox()
  expect(box).not.toBeNull()
  await setTestHand(page, { present: true, gesture: 'point', x: (box!.x + box!.width / 2) / 1440, y: (box!.y + box!.height / 2) / 900 })
  await expect(preview).toHaveAttribute('data-game', 'boating', { timeout: 3000 })
  await setTestHand(page, { present: true, gesture: 'pinch', x: (box!.x + box!.width / 2) / 1440, y: (box!.y + box!.height / 2) / 900 })
  await expect(page.getByTestId('game-dialog')).toHaveAttribute('open', '', { timeout: 4000 })
  await expect(preview).toHaveCount(0)
})

test('Air UI 9: Home CTA buttons meet >=64px target size with air hover, and 4 island title pages load & return', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('formpilot.air-ui.enabled:v1', '1')
    localStorage.setItem('formpilot.air-ui.guide-seen:v1', '1')
    ;(window as AirTestWindow).__airUiTestHand = { present: false }
  })
  await page.goto('/')
  const startBtn = page.getByTestId('home-get-started')
  const airBtn = page.getByTestId('air-ui-toggle')
  await expect(startBtn).toBeVisible()
  await expect(airBtn).toBeVisible()

  const startBox = await startBtn.boundingBox()
  const airBox = await airBtn.boundingBox()
  expect(startBox).not.toBeNull()
  expect(airBox).not.toBeNull()
  expect(startBox!.height).toBeGreaterThanOrEqual(64)
  expect(airBox!.height).toBeGreaterThanOrEqual(64)

  // Air hover works on both primary CTA and secondary Air UI toggle.
  await setTestHand(page, { present: true, gesture: 'point', x: (startBox!.x + startBox!.width / 2) / 1440, y: (startBox!.y + startBox!.height / 2) / 900 })
  await expect(startBtn).toHaveAttribute('data-air-hovered', 'true', { timeout: 3000 })
  await setTestHand(page, { present: true, gesture: 'point', x: (airBox!.x + airBox!.width / 2) / 1440, y: (airBox!.y + airBox!.height / 2) / 900 })
  await expect(airBtn).toHaveAttribute('data-air-hovered', 'true', { timeout: 3000 })

  // Each of the 4 island games opens its watercolor title page first and returns cleanly to the map.
  for (const id of ['apple', 'boating', 'archery', 'racing']) {
    await page.goto('/games?game=' + id)
    await page.getByTestId('game-launch').click()
    const frame = page.frameLocator('iframe')
    const titleStart = frame.getByTestId('title-start')
    const titleBack = frame.getByTestId('title-back')
    await expect(titleStart).toBeVisible({ timeout: 10000 })
    const btnBox = await titleStart.boundingBox()
    expect(btnBox).not.toBeNull()
    expect(btnBox!.height).toBeGreaterThanOrEqual(64)
    await titleBack.click()
    await expect(page.getByTestId('game-start-' + id)).toBeVisible({ timeout: 8000 })
  }
})
