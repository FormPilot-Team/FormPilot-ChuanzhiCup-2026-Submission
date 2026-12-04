import { expect, test, type Page } from '@playwright/test'
import { getRoutineProgram } from '../../src/features/routines/programs'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import { markOnboardingSeen } from './support/onboarding'

test.skip(true, 'Superseded in the Web UI by the #75 alpha-video digital-human renderer.')

// Real PR #63 GLB + display reference tracks (Taijiquan uses single-view world inference).
// The fixture=synthetic input tests integration only, not human training or measured motion capture.
const MODEL_PATH = '/assets/digital-human/formpilot-instructor.glb'
const ROUTINES = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'] as const
const stage = (page: Page) => page.getByTestId('routine-stage')
const master = (page: Page) => page.getByTestId('routine-stage-video')
const canvas = (page: Page) => page.getByTestId('routine-legacy-canvas')
const time = (page: Page) => master(page).evaluate((video: HTMLVideoElement) => video.currentTime)
const records = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; programId: string; source: string }[], ROUTINE_SESSION_STORAGE_KEY)

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
  await page.route('**/assets/digital-human/manifest.json', (route) => route.fulfill({ status: 404 }))
})

async function openLegacy(page: Page, id = 'baduanjin', query = '') {
  await page.goto(`/routines/${id}/train${query}`)
  await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
  // Taijiquan's real reference track explicitly has no detection at t=0.
  // Use the actual chapter navigation to reach a measured frame rather than inventing a pose.
  if (id === 'taijiquan' && query === '') await page.getByTestId('routine-step-tjq-2').click()
  await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 30_000 })
  await expect(stage(page)).toHaveAttribute('data-renderer', 'legacy-model')
  await expect(canvas(page)).toHaveAttribute('data-pose-valid', 'true', { timeout: 15_000 })
}

/** Read the rendered WebGL frame before paint, rather than treating a canvas element as proof of visible pixels. */
async function renderedPixels(page: Page) {
  return canvas(page).evaluate((element: HTMLCanvasElement) => new Promise<{ visible: number; total: number; transparent: number; hash: number }>((resolve, reject) => {
    requestAnimationFrame(() => {
      try {
        const gl = element.getContext('webgl2') ?? element.getContext('webgl')
        if (!gl) { reject(new Error('Legacy renderer did not create WebGL')); return }
        const width = element.width, height = element.height
        const rgba = new Uint8Array(width * height * 4)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
        let visible = 0, transparent = 0, hash = 2166136261
        for (let index = 0; index < rgba.length; index += 4) {
          if (rgba[index + 3] > 20) visible += 1
          if (rgba[index + 3] < 5) transparent += 1
          if (index % 64 === 0) {
            hash = Math.imul(hash ^ rgba[index], 16777619)
            hash = Math.imul(hash ^ rgba[index + 1], 16777619)
            hash = Math.imul(hash ^ rgba[index + 2], 16777619)
            hash = Math.imul(hash ^ rgba[index + 3], 16777619)
          }
        }
        resolve({ visible, total: width * height, transparent, hash: hash >>> 0 })
      } catch (error) { reject(error) }
    })
  }))
}

test('legacy: all four routines render the authorized old GLB with a transparent background and honest source notice', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  for (const id of ROUTINES) {
    await openLegacy(page, id)
    await expect(page.getByTestId('routine-presenter-note')).not.toContainText('旧版')
    await expect(page.getByTestId('routine-presenter-note')).toContainText('动作预览')
    await expect(page.getByTestId('routine-presenter-note')).toContainText('真人示范核对')
    await expect(master(page)).toHaveAttribute('src', getRoutineProgram(id).video.src)
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    await expect(page.getByTestId('routine-digital-video')).toHaveCount(0)
    const pixels = await renderedPixels(page)
    expect(pixels.visible, `${id}: model has actual rendered pixels`).toBeGreaterThan(100)
    expect(pixels.transparent / pixels.total, `${id}: transparent scene, not a video background`).toBeGreaterThan(0.2)
    await page.screenshot({ path: `test-results/legacy-digital-human-72-${id}-${testInfo.project.name}.png`, fullPage: true })
  }
})

test('legacy: reference poses move the actual model across chapters without loading the other routines tracks', async ({ page }) => {
  test.setTimeout(90_000)
  const tracks: string[] = []
  page.on('request', (request) => { if (request.url().includes('-standard.pose.json')) tracks.push(new URL(request.url()).pathname) })
  await openLegacy(page, 'baduanjin', '?fixture=synthetic')
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
  await page.getByRole('button', { name: '暂停训练', exact: true }).click()
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'PAUSED')
  const chapterPixels: number[] = []
  for (const chapter of ['bdj-1', 'bdj-2', 'bdj-4']) {
    const target = getRoutineProgram('baduanjin').chapters.find((item) => item.id === chapter)!
    await page.getByTestId(`routine-step-${chapter}`).click()
    await expect(stage(page)).toHaveAttribute('data-stage-chapter', chapter)
    await expect.poll(async () => Number(await canvas(page).getAttribute('data-pose-time'))).toBeGreaterThanOrEqual(target.startSeconds - 0.1)
    await expect.poll(async () => Math.abs(Number(await canvas(page).getAttribute('data-pose-time')) - await time(page))).toBeLessThan(0.3)
    const pixels = await renderedPixels(page)
    expect(pixels.visible).toBeGreaterThan(100)
    chapterPixels.push(pixels.hash)
  }
  expect(new Set(chapterPixels).size, 'actual rendered pose changes at chapter positions').toBeGreaterThan(1)
  expect(tracks.filter((path) => !path.includes('/baduanjin-'))).toEqual([])
})

test('legacy: active and paused switches preserve canonical video, progress, synthetic session and scoring', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openLegacy(page, 'baduanjin', '?fixture=synthetic')
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
  await expect(page.getByTestId('routine-similarity')).toHaveAttribute('data-match-status', 'in_sync', { timeout: 15_000 })
  const [record] = await records(page)
  expect(record).toMatchObject({ programId: 'baduanjin', source: 'synthetic' })
  const videoHandle = await master(page).elementHandle()
  const before = await time(page)
  await page.getByTestId('routine-presenter-real').click()
  await expect(stage(page)).toHaveAttribute('data-presenter', 'real')
  await expect(canvas(page)).toHaveCount(0)
  await page.getByTestId('routine-presenter-digital-human').click()
  await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 30_000 })
  expect(await master(page).evaluate((video, previous) => video === previous, videoHandle)).toBe(true)
  expect(await time(page)).toBeGreaterThanOrEqual(before)
  await page.getByRole('button', { name: '暂停训练', exact: true }).click()
  const pausedAt = await time(page)
  for (const presenter of ['real', 'digital-human']) await page.getByTestId(`routine-presenter-${presenter}`).click()
  await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 30_000 })
  await expect(canvas(page)).toHaveAttribute('data-pose-valid', 'true')
  expect(await time(page)).toBeCloseTo(pausedAt, 1)
  expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  expect(await master(page).evaluate((video, previous) => video === previous, videoHandle)).toBe(true)
  expect((await records(page)).map((item) => item.id)).toEqual([record.id])
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Space')
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE')
  await expect.poll(() => time(page)).toBeGreaterThan(pausedAt + 0.4)
  expect(errors).toEqual([])
})

for (const failure of ['model-missing', 'webgl-unavailable'] as const) {
  test(`legacy: ${failure} falls back to real while training continues`, async ({ page }) => {
    test.setTimeout(60_000)
    if (failure === 'model-missing') {
      await page.route(`**${MODEL_PATH}`, (route) => route.fulfill({ status: 404 }))
    } else {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: function(this: HTMLCanvasElement, kind: string, ...options: unknown[]) {
          if (kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') return null
          return Reflect.apply(getContext, this, [kind, ...options])
        } })
      })
    }
    await page.goto('/routines/baduanjin/train?fixture=synthetic')
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter-fallback', 'media_error', { timeout: 30_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter', 'real')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
    const before = await time(page)
    await expect.poll(() => time(page)).toBeGreaterThan(before + 0.5)
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('1')
  })
}
