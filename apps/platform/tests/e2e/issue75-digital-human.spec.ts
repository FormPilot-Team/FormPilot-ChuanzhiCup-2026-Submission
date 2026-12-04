import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { getRoutineProgram } from '../../src/features/routines/programs'
import { markOnboardingSeen } from './support/onboarding'

// Private dh-1.0.0 assets are licence-unconfirmed, intentionally git-ignored, and tested only on this local checkout.
const ROUTINES = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'] as const
const stage = (page: Page) => page.getByTestId('routine-stage')
const master = (page: Page) => page.getByTestId('routine-stage-video')
const display = (page: Page) => page.getByTestId('routine-digital-video')
const localWebm = (id: string) => resolve(`public/assets/routines/digital-human/${id}/${id}_dh_alpha_web.webm`)
const missingAssets = ROUTINES.filter((id) => !existsSync(localWebm(id)))

test.skip(missingAssets.length > 0, `Restore private #75 assets from the dh-1.0.0 release: ${missingAssets.join(', ')}`)
test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })

test('Issue #75 WebM alpha shows the matching avatar on its normalized stage while the standard video remains the clock', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  for (const id of ROUTINES) {
    await page.goto(`/routines/${id}/train`)
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 30_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter-requested', 'digital-human')
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    await expect(page.getByTestId('routine-digital-layer')).toHaveAttribute('data-digital-mode', 'webm-alpha')
    await expect(page.getByTestId('routine-presenter-real')).toHaveCount(0)
    await expect(master(page)).toHaveAttribute('src', `/assets/routines/${id}-standard.mp4`)
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    await expect(display(page)).toHaveAttribute('src', new RegExp(`${id}_dh_alpha_web\\.webm$`))
    const geometry = await display(page).evaluate((video: HTMLVideoElement) => ({
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
    }))
    expect(geometry.width).toBe(720)
    expect(geometry.height).toBe(648)
    expect(Math.abs(geometry.duration - getRoutineProgram(id).video.durationSeconds)).toBeLessThan(0.05)
    const box = await page.getByTestId('routine-stage-media').evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width / rect.height
    })
    expect(box).toBeCloseTo(1200 / 1080, 2)

    // The production asset has transparent pixels around the performer, rather than an opaque black frame.
    const alpha = await display(page).evaluate(async (video: HTMLVideoElement) => {
      const master = document.querySelector<HTMLVideoElement>('[data-testid="routine-stage-video"]')!
      master.pause()
      const target = Math.min(9, master.duration - 1)
      const seeked = new Promise<void>((resolve) => master.addEventListener('seeked', () => resolve(), { once: true }))
      master.currentTime = target
      await seeked
      await new Promise<void>((resolve) => {
        const check = () => Math.abs(video.currentTime - master.currentTime) < 0.08 ? resolve() : requestAnimationFrame(check)
        check()
      })
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(video, 0, 0)
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
      let transparent = 0, opaque = 0
      for (let index = 3; index < rgba.length; index += 16) {
        if (rgba[index] < 8) transparent += 1
        if (rgba[index] > 240) opaque += 1
      }
      return { transparent, opaque }
    })
    expect(alpha.transparent).toBeGreaterThan(1000)
    expect(alpha.opaque).toBeGreaterThan(1000)
    expect(await master(page).evaluate((video: HTMLVideoElement) => video.src)).toContain(`/assets/routines/${id}-standard.mp4`)
    await page.screenshot({ path: `test-results/issue75-${id}-${testInfo.project.name}.png`, fullPage: true })
  }
})

test('known issue chapters show digital-human previews without warning overlays or real video', async ({ page }) => {
  const cases = [
    { id: 'baduanjin', fallback: ['bdj-7'], safe: 'bdj-6' },
    { id: 'taijiquan', fallback: ['tjq-2', 'tjq-6', 'tjq-7', 'tjq-18'], safe: 'tjq-1' },
    { id: 'wuqinxi', fallback: ['wqx-2', 'wqx-4', 'wqx-close'], safe: 'wqx-1' },
    { id: 'yijinjing', fallback: ['yjj-4', 'yjj-8', 'yjj-close'], safe: 'yjj-1' },
  ] as const
  for (const item of cases) {
    await page.goto(`/routines/${item.id}/train`)
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 30_000 })
    for (const chapter of item.fallback) {
      await page.getByTestId(`routine-step-${chapter}`).click()
      await expect(stage(page)).toHaveAttribute('data-stage-chapter', chapter)
      await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
      if (item.id === 'wuqinxi' && chapter === 'wqx-close') {
        await expect(stage(page)).toHaveAttribute('data-renderer', 'legacy-model')
      }
      await expect(page.getByTestId('routine-stage-quality-warning')).toHaveCount(0)
      await expect(page.getByTestId('routine-stage-coverage-note')).toHaveCount(0)
      expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
    }
    await page.getByTestId(`routine-step-${item.safe}`).click()
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
  }
})

test('live routine training fills avatar coverage gaps with the pose-driven digital human', async ({ page }) => {
  test.setTimeout(90_000)
  for (const item of [
    { id: 'wuqinxi', chapter: 'wqx-close', time: 800 },
    { id: 'yijinjing', chapter: 'yjj-close', time: 764 },
  ] as const) {
    await page.goto(`/routines/${item.id}/train?fixture=synthetic`)
    await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
    await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 30_000 })
    await page.getByTestId(`routine-step-${item.chapter}`).click()
    await master(page).evaluate((video: HTMLVideoElement, time) => { video.pause(); video.currentTime = time }, item.time)
    await expect.poll(() => master(page).evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThanOrEqual(item.time)
    await expect(stage(page)).toHaveAttribute('data-renderer', 'legacy-model', { timeout: 20_000 })
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    await expect(page.getByTestId('routine-stage-coverage-note')).toHaveCount(0)
    await expect(page.getByTestId('routine-legacy-canvas')).toHaveAttribute('data-pose-valid', 'true', { timeout: 25_000 })
    expect(await master(page).evaluate((video) => getComputedStyle(video).opacity)).toBe('0')
  }
})

test('routine detail pages play full sets and flagged chapters without warning overlays', async ({ page }) => {
  test.setTimeout(180_000)
  const cases = [
    { id: 'baduanjin', safe: 'bdj-1', unavailable: 'bdj-7' },
    { id: 'taijiquan', safe: 'tjq-1', unavailable: 'tjq-2' },
    { id: 'wuqinxi', safe: 'wqx-1', unavailable: 'wqx-2' },
    { id: 'yijinjing', safe: 'yjj-1', unavailable: 'yjj-4' },
  ] as const

  for (const item of cases) {
    await page.goto(`/routines/${item.id}`)
    const demo = page.getByTestId('routine-demo')
    const clock = page.getByTestId('routine-demo-video')
    await page.getByTestId('routine-demo-play').click()
    await expect(demo).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    await expect(page.getByTestId('routine-digital-layer')).toHaveAttribute('data-digital-mode', 'webm-alpha')
    await expect(clock).toHaveAttribute('src', `/assets/routines/${item.id}-standard.mp4`)
    expect(await clock.evaluate((element) => getComputedStyle(element).opacity)).toBe('0')

    if (item.id === 'baduanjin') {
      await clock.evaluate((element: HTMLVideoElement) => { element.currentTime = 638 })
      await expect.poll(() => clock.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThanOrEqual(638)
      await expect(page.getByTestId('routine-chapter-bdj-7')).toHaveAttribute('aria-pressed', 'true')
      await expect(demo).toHaveAttribute('data-presenter', 'digital-human')
      await expect(page.getByTestId('routine-demo-quality-warning')).toHaveCount(0)
    }

    await page.getByTestId(`routine-demo-${item.safe}`).click()
    await expect(demo).toHaveAttribute('data-chapter', item.safe)
    await expect(demo).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    const chapterStart = getRoutineProgram(item.id).chapters.find((chapter) => chapter.id === item.safe)!.startSeconds
    await expect.poll(() => clock.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThanOrEqual(chapterStart)

    await page.getByTestId(`routine-demo-${item.unavailable}`).click()
    await expect(demo).toHaveAttribute('data-chapter', item.unavailable)
    await expect(demo).toHaveAttribute('data-presenter', 'digital-human', { timeout: 25_000 })
    await expect(page.getByTestId('routine-demo-quality-warning')).toHaveCount(0)
    await expect(page.getByTestId('routine-demo-coverage-note')).toHaveCount(0)
    expect(await clock.evaluate((element) => getComputedStyle(element).opacity)).toBe('0')
  }
})

test('routine detail pages fill genuine #75 coverage gaps with the local pose-driven digital human', async ({ page }) => {
  test.setTimeout(120_000)
  for (const item of [
    { id: 'wuqinxi', time: 800, chapter: 'wqx-close' },
    { id: 'yijinjing', time: 764, chapter: 'yjj-close' },
  ] as const) {
    await page.goto(`/routines/${item.id}`)
    const demo = page.getByTestId('routine-demo')
    const clock = page.getByTestId('routine-demo-video')
    await page.getByTestId('routine-demo-play').click()
    await expect(demo).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    await clock.evaluate((video: HTMLVideoElement, time) => {
      video.pause()
      video.currentTime = time
    }, item.time)
    await expect.poll(() => clock.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThanOrEqual(item.time)
    await expect(demo).toHaveAttribute('data-chapter', item.chapter)
    await expect(demo).toHaveAttribute('data-renderer', 'legacy-model', { timeout: 20_000 })
    await expect(demo).toHaveAttribute('data-presenter', 'digital-human', { timeout: 20_000 })
    await expect(page.getByTestId('routine-demo-coverage-note')).toHaveCount(0)
    await expect(page.getByTestId('routine-legacy-canvas')).toHaveAttribute('data-pose-valid', 'true', { timeout: 25_000 })
  }
})
