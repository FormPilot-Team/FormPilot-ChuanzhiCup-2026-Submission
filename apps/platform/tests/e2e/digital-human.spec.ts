import { expect, test, type Page } from '@playwright/test'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import { digitalMediaRoute, installSyntheticDigitalMedia, makeSyntheticDigitalMedia } from './support/digitalHumanFixture'
import { markOnboardingSeen } from './support/onboarding'

const video = (page: Page) => page.getByTestId('routine-stage-video')
const stage = (page: Page) => page.getByTestId('routine-stage')
const layer = (page: Page) => page.getByTestId('routine-digital-layer')
const position = (page: Page) => page.getByTestId('routine-progress-seek').evaluate((input: HTMLInputElement) => input.valueAsNumber)
const active = (page: Page) => expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE')
const training = '/routines/baduanjin/train?fixture=synthetic&fast=1'

test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })

test.describe('FFmpeg digital human composition and recovery', () => {
  const ffmpeg = process.env.FORMPILOT_TEST_FFMPEG
  let fixtures: ReturnType<typeof makeSyntheticDigitalMedia>
  test.skip(!ffmpeg, 'Set FORMPILOT_TEST_FFMPEG to an available FFmpeg with libx264.')
  test.beforeAll(({ browserName }, info) => {
    void browserName
    if (ffmpeg) fixtures = makeSyntheticDigitalMedia(ffmpeg, info.project.outputDir)
  })
  test.afterAll(() => fixtures?.dispose())

  test('unavailable WebM falls through to a visible Packed Alpha canvas', async ({ page }) => {
    const requests = await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'stacked-alpha')
    await expect(page.getByTestId('routine-digital-canvas')).toBeVisible()
    expect(requests.some((path) => path.endsWith('.webm'))).toBe(true)
    expect(requests.some((path) => path.endsWith('_dh_fallback.mp4'))).toBe(false)
  })

  test('browser preference can start directly in Packed Alpha', async ({ page }) => {
    const requests = await installSyntheticDigitalMedia(page, fixtures, { packedFirst: true })
    await page.goto(training)
    await active(page)
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'stacked-alpha')
    expect(requests.some((path) => path.endsWith('.webm'))).toBe(false)
  })

  test('Packed Alpha canvas preserves transparent corners and the colored subject', async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      const readable = function (this: HTMLCanvasElement, type: string, attributes?: WebGLContextAttributes) {
        if (type === 'webgl' && this.dataset.testid === 'routine-digital-canvas') {
          return Reflect.apply(getContext, this, [type, { ...attributes, preserveDrawingBuffer: true }])
        }
        return Reflect.apply(getContext, this, [type, attributes])
      }
      HTMLCanvasElement.prototype.getContext = readable as typeof getContext
    })
    await installSyntheticDigitalMedia(page, fixtures, { packedFirst: true })
    await page.goto(training)
    const canvas = page.getByTestId('routine-digital-canvas')
    await expect(canvas).toBeVisible()
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => {
      const readback = document.createElement('canvas')
      readback.width = element.width
      readback.height = element.height
      const ctx = readback.getContext('2d')!
      ctx.drawImage(element, 0, 0)
      const center = ctx.getImageData(80, 72, 1, 1).data
      return center[0] > 175 && center[3] > 200 && ctx.getImageData(10, 10, 1, 1).data[3] < 12
    })).toBe(true)
  })

  test('Packed Alpha pause and resume use the same course cursor', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await expect.poll(() => position(page)).toBeGreaterThan(0)
    await page.getByTestId('routine-primary-control').click()
    await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true)
    const pausedAt = await position(page)
    await page.waitForTimeout(250)
    expect(await position(page)).toBeCloseTo(pausedAt, 1)
    await page.getByTestId('routine-primary-control').click()
    await expect.poll(() => position(page)).toBeGreaterThan(pausedAt)
  })

  for (const packed of ['missing', 'short'] as const) {
    test('Packed Alpha ' + packed + ' uses the ordinary digital human MP4', async ({ page }) => {
      await installSyntheticDigitalMedia(page, fixtures, { packed })
      await page.goto(training)
      await active(page)
      await expect(layer(page)).toHaveAttribute('data-digital-mode', 'opaque')
      await expect(video(page)).toHaveAttribute('src', /_dh_fallback\.mp4$/)
    })
  }

  test('WebGL initialization failure advances to the ordinary MP4', async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      const patched = function (this: HTMLCanvasElement, type: string, attributes?: unknown) {
        if (type === 'webgl' && this.dataset.testid === 'routine-digital-canvas') return null
        return Reflect.apply(getContext, this, [type, attributes])
      }
      HTMLCanvasElement.prototype.getContext = patched as typeof getContext
    })
    await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'opaque')
  })

  test('WebGL context loss preserves an active record and its course position', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await expect.poll(() => position(page)).toBeGreaterThan(0.5)
    const before = await position(page)
    await page.getByTestId('routine-digital-canvas').evaluate((element: HTMLCanvasElement) => {
      element.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
    })
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'opaque')
    await expect.poll(() => position(page)).toBeGreaterThan(before)
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length, ROUTINE_SESSION_STORAGE_KEY)).toBe(1)
  })

  test('a lost decoder stops progress during fallback loading', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await expect.poll(() => position(page)).toBeGreaterThan(0.5)
    let allowFallback = false
    await page.route('**/*_dh_fallback.mp4', async (route) => {
      while (!allowFallback && !page.isClosed()) await new Promise((resolve) => setTimeout(resolve, 45))
      if (!page.isClosed()) await route.fallback()
    })
    try {
      await video(page).dispatchEvent('error')
      await expect(stage(page)).toHaveAttribute('data-stage-status', 'loading')
      const held = await position(page)
      await page.waitForTimeout(450)
      expect(await position(page)).toBeCloseTo(held, 1)
      allowFallback = true
      await expect.poll(() => position(page)).toBeGreaterThan(held)
    } finally { allowFallback = true }
  })

  test('a stalled source gets replaced without running the clock during the stall', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures)
    await page.goto(training)
    await active(page)
    await video(page).evaluate((element: HTMLVideoElement) => {
      element.pause()
      element.play = async () => undefined
    })
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'loading', { timeout: 5000 })
    const held = await position(page)
    await page.waitForTimeout(350)
    expect(await position(page)).toBeCloseTo(held, 1)
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'opaque', { timeout: 12_000 })
    await expect.poll(() => position(page)).toBeGreaterThan(held)
  })

  test('all three failures stop and the reload control retries from the preserved state', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures, { packed: 'missing', opaque: 'missing' })
    await page.goto(training)
    await expect(page.getByTestId('routine-stage-error')).toBeVisible()
    expect(await position(page)).toBe(0)
    await page.unroute(digitalMediaRoute)
    await page.getByRole('button', { name: '重新加载' }).click()
    await active(page)
    await expect.poll(() => position(page)).toBeGreaterThan(0)
  })

  test('detail playback composites Packed Alpha with the camera unopened', async ({ page }) => {
    await installSyntheticDigitalMedia(page, fixtures, { packedFirst: true })
    await page.goto('/routines/baduanjin')
    await page.getByTestId('routine-demo-play').click()
    await expect(page.getByTestId('routine-demo')).toHaveAttribute('data-presenter', 'digital-human')
    await expect(layer(page)).toHaveAttribute('data-digital-mode', 'stacked-alpha')
    await expect(page.locator('video')).toHaveCount(1)
    await expect.poll(() => page.getByTestId('routine-demo-video').evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0)
  })
})
