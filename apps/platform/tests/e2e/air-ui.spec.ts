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

  await setTestHand(page, { present: true, gesture: 'open', x: 0.72, y: 0.48 })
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

  // Navigating away stops camera track synchronously before entering Training Center.
  const stoppedBeforeNav = await page.evaluate(() => {
    const startLink = document.querySelector<HTMLAnchorElement>('[data-testid="home-get-started"]')
    if (!startLink) return -1
    const onNav = (e: MouseEvent) => e.preventDefault()
    startLink.addEventListener('click', onNav, false)
    startLink.click()
    return (window as AirTestWindow).__stoppedTracks ?? 0
  })
  expect(stoppedBeforeNav).toBeGreaterThanOrEqual(1)
})
