import { expect, test, type Page } from '@playwright/test'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import { markOnboardingSeen } from './support/onboarding'
import { DIGITAL_FIXTURE_ROUTINES, installSyntheticDigitalMedia, makeSyntheticDigitalMedia, type SyntheticDigitalMedia } from './support/digitalHumanFixture'

// These cases use a synthetic pose track and generated geometric RGB+mask media.
// They verify playback/UI integration, not human motion quality or delivered digital-human videos.
test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })

const stage = (page: Page) => page.getByTestId('routine-stage')
const master = (page: Page) => page.getByTestId('routine-stage-video')
const readTime = (page: Page) => master(page).evaluate((video: HTMLVideoElement) => video.currentTime)
const records = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; source: string; programId: string; outcome: string }[], ROUTINE_SESSION_STORAGE_KEY)

async function openReady(page: Page, query = '') {
  await page.goto(`/routines/baduanjin/train${query}`)
  await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
}

test('72: all four routines show an honest digital-only empty state when media and legacy model are unavailable', async ({ page }) => {
  test.setTimeout(90_000)
  await page.route('**/assets/routines/digital-human/digital-human-manifest.json', (route) => route.fulfill({ status: 404 }))
  await page.route('**/assets/digital-human/formpilot-instructor.glb', (route) => route.fulfill({ status: 404 }))
  for (const id of DIGITAL_FIXTURE_ROUTINES) {
    await page.goto(`/routines/${id}/train`)
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter-requested', 'digital-human')
    await expect(stage(page)).toHaveAttribute('data-presenter', 'unavailable')
    await expect(stage(page)).toHaveAttribute('data-presenter-fallback', 'asset_missing')
    await expect(page.getByTestId('routine-digital-unavailable')).toContainText('不显示真人示范')
    await expect(master(page)).toHaveAttribute('src', `/assets/routines/${id}-standard.mp4`)
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    await expect(page.getByTestId('routine-digital-video')).toHaveCount(0)
    await page.screenshot({ path: `test-results/digital-human-72-${id}-digital-unavailable.png`, fullPage: true })
  }
})

test('72: a legacy real-presenter URL cannot enable a real demonstration', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => { if (request.url().includes('/assets/routines/digital-human/')) requests.push(request.url()) })
  await openReady(page, '?presenter=real')
  await expect(stage(page)).toHaveAttribute('data-presenter-requested', 'digital-human')
  await expect(page.getByTestId('routine-presenter-real')).toHaveCount(0)
  await expect(page.getByTestId('routine-presenter-digital-human')).toHaveText('数字人示范')
  expect(requests.some((path) => path.endsWith('/digital-human-manifest.json'))).toBe(true)
})

test.describe('72: generated transparent media with synthetic pose integration', () => {
  const ffmpeg = process.env.FORMPILOT_TEST_FFMPEG
  let media: SyntheticDigitalMedia
  test.skip(!ffmpeg, 'Set FORMPILOT_TEST_FFMPEG to a local ffmpeg with libx264 to generate test-only media.')
  test.beforeAll(() => { if (ffmpeg) media = makeSyntheticDigitalMedia(ffmpeg) })
  test.afterAll(() => { media?.dispose() })

  test('digital-only playback preserves the master, active/paused progress, session and scoring while alpha is rendered', async ({ page }) => {
    test.setTimeout(90_000)
    const requests = await installSyntheticDigitalMedia(page, media)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openReady(page, '?fixture=synthetic')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
    const videoHandle = await master(page).elementHandle()
    const [record] = await records(page)
    expect(record).toMatchObject({ programId: 'baduanjin', source: 'synthetic' })
    await expect(page.getByTestId('routine-similarity')).toHaveAttribute('data-match-status', 'in_sync', { timeout: 15_000 })
    const pixels = await page.getByTestId('routine-digital-canvas').evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext('webgl')!
      const sample = (x: number, y: number) => {
        const pixel = new Uint8Array(4)
        gl.readPixels(x, canvas.height - y - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        return [...pixel]
      }
      return { width: canvas.width, height: canvas.height, corner: sample(10, 10), center: sample(80, 72) }
    })
    expect(pixels.width).toBe(160)
    expect(pixels.height).toBe(144)
    expect(pixels.corner[3]).toBeLessThan(10)
    expect(pixels.center[0]).toBeGreaterThan(200)
    expect(pixels.center[3]).toBeGreaterThan(245)
    const beforeSwitch = await readTime(page)
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human')
    expect(await master(page).evaluate((video, prior) => video === prior, videoHandle)).toBe(true)
    expect(await readTime(page)).toBeGreaterThanOrEqual(beforeSwitch)
    expect(await master(page).evaluate((video, prior) => video === prior, videoHandle)).toBe(true)
    await page.getByRole('button', { name: '暂停训练', exact: true }).click()
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'PAUSED')
    const pausedAt = await readTime(page)
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
    expect(await readTime(page)).toBeCloseTo(pausedAt, 1)
    expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
    await page.getByTestId('routine-step-bdj-1').click()
    await expect(stage(page)).toHaveAttribute('data-stage-chapter', 'bdj-1')
    await expect.poll(() => readTime(page)).toBeGreaterThanOrEqual(42)
    await expect.poll(() => page.getByTestId('routine-digital-video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThanOrEqual(42)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Space')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE')
    await expect.poll(() => page.evaluate(() => {
      const primary = document.querySelector<HTMLVideoElement>('[data-testid="routine-stage-video"]')!
      const display = document.querySelector<HTMLVideoElement>('[data-testid="routine-digital-video"]')!
      return Math.abs(primary.currentTime - display.currentTime)
    })).toBeLessThan(0.25)
    expect((await records(page)).map((item) => item.id)).toEqual([record.id])
    expect(requests.filter((path) => /(?:taijiquan|wuqinxi|yijinjing).*\.mp4$/.test(path))).toEqual([])
    expect(errors).toEqual([])
    await page.screenshot({ path: 'test-results/digital-human-72-synthetic-transparent-switch.png', fullPage: true })
    await page.getByRole('button', { name: '结束训练', exact: true }).click()
    await page.getByRole('button', { name: '结束并保存', exact: true }).click()
    await expect(page.getByTestId('routine-complete-dialog')).toHaveAttribute('data-outcome', 'incomplete')
    expect(await records(page)).toMatchObject([{ id: record.id, outcome: 'incomplete', source: 'synthetic' }])
    await page.getByRole('button', { name: '查看跟练报告', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/report/${record.id}$`))
    await expect(page.getByTestId('report-summary')).toHaveAttribute('data-report-kind', 'routine')
    await page.getByTestId('routine-report-notes').locator('summary').click()
    await expect(page.getByTestId('routine-report-notes')).toContainText('测试模式')
    await page.goto('/history')
    // Existing product policy intentionally excludes synthetic/fast sessions from user history.
    await expect(page.getByTestId('history-empty')).toBeVisible()
    expect((await records(page)).map((item) => item.id)).toEqual([record.id])
  })

  test('local playback works with external network blocked and no presenter switch is exposed', async ({ page }) => {
    test.setTimeout(60_000)
    const external: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') await route.continue()
      else { external.push(url.origin); await route.abort('internetdisconnected') }
    })
    await installSyntheticDigitalMedia(page, media)
    await openReady(page)
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
    const videoHandle = await master(page).elementHandle()
    const pausedAt = await readTime(page)
    await expect(page.getByTestId('routine-presenter-digital-human')).toHaveText('数字人示范')
    await expect(page.getByRole('button', { name: '真人示范' })).toHaveCount(0)
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
    expect(await master(page).evaluate((video, prior) => video === prior, videoHandle)).toBe(true)
    expect(await readTime(page)).toBeCloseTo(pausedAt, 1)
    expect(external).toEqual([])
  })

  test('a stalled display decoder remains hidden while the master clock keeps advancing', async ({ page }) => {
    test.setTimeout(60_000)
    await installSyntheticDigitalMedia(page, media)
    await openReady(page, '?fixture=synthetic')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
    const before = await readTime(page)
    await page.getByTestId('routine-digital-video').evaluate((display: HTMLVideoElement) => {
      display.pause()
      const frozenTime = display.currentTime
      Object.defineProperty(display, 'currentTime', { configurable: true, get: () => frozenTime, set: () => undefined })
      Object.defineProperty(display, 'play', { configurable: true, value: () => Promise.resolve() })
    })
    await expect(stage(page)).toHaveAttribute('data-presenter', 'unavailable', { timeout: 3000 })
    await expect(stage(page)).toHaveAttribute('data-presenter-fallback', 'media_error', { timeout: 7000 })
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE')
    expect(await readTime(page)).toBeGreaterThan(before + 3)
    expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false)
  })

  test('flagged motion chapters play without warning overlays while missing chapters stay marked for preview', async ({ page }) => {
    test.setTimeout(90_000)
    await installSyntheticDigitalMedia(page, media, { issues: [
      { chapterId: 'bdj-1', severity: 'minor', reason: '合成测试：轻微抖动' },
      { chapterId: 'bdj-2', severity: 'severe', reason: '合成测试：严重偏差' },
      { chapterId: 'bdj-3', severity: 'missing', reason: '合成测试：章节缺失' },
    ] })
    await openReady(page, '?fixture=synthetic')
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
    const [record] = await records(page)
    for (const chapter of ['bdj-1', 'bdj-2', 'bdj-3', 'bdj-4']) {
      await page.getByTestId(`routine-step-${chapter}`).click()
      await expect(stage(page)).toHaveAttribute('data-stage-chapter', chapter)
      await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 15_000 })
      await expect(page.getByTestId('routine-stage-quality-warning')).toHaveCount(0)
      await expect(page.getByTestId('routine-stage-coverage-note')).toHaveCount(0)
    }
    expect((await records(page)).map((item) => item.id)).toEqual([record.id])
  })

  for (const failure of ['missing-media', 'wrong-duration'] as const) {
    test(`media ${failure} falls back without interrupting the active course`, async ({ page }) => {
      test.setTimeout(60_000)
      await installSyntheticDigitalMedia(page, media, { failure })
      await openReady(page, '?fixture=synthetic')
      await expect(stage(page)).toHaveAttribute('data-presenter-fallback', 'media_error', { timeout: 15_000 })
      await expect(stage(page)).toHaveAttribute('data-presenter', 'unavailable')
      await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
      const before = await readTime(page)
      await expect.poll(() => readTime(page)).toBeGreaterThan(before + 0.5)
      await expect(master(page)).toHaveAttribute('src', '/assets/routines/baduanjin-standard.mp4')
      expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    })
  }
})
