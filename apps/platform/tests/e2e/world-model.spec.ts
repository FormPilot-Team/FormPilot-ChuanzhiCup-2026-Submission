import { expect, test, type Page } from '@playwright/test'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import type { RoutineSessionRecord } from '../../src/features/routines/session/types'
import { markOnboardingSeen } from './support/onboarding'

// 世界模型 v1：示范等你（视频倍速跟随用户，默认开）与未来的我（约 1 秒后的身影，默认关，在设置里打开）。
// synthetic 测试的“用户”绑在视频时间上，所以这两项在 synthetic 下只用 ?pace=1 / ?future=1 打开。

type TestWindow = Window & { __gestureTestPose?: 'start' | 'none'; __fakeCamera?: HTMLVideoElement }

const routineState = (page: Page) => page.getByTestId('routine-state')
const playback = (page: Page) => page.getByTestId('routine-stage-playback')
const futureOverlay = (page: Page) => page.getByTestId('future-self-overlay')

async function expectActive(page: Page) {
  await expect(routineState(page)).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
}

async function videoRate(page: Page): Promise<number> {
  return page.getByTestId('routine-stage-video').evaluate((video: HTMLVideoElement) => video.playbackRate)
}

async function videoTime(page: Page): Promise<number> {
  return page.getByTestId('routine-stage-video').evaluate((video: HTMLVideoElement) => video.currentTime)
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
})

test('World model A: the demonstration slows down for a follower who falls behind, and never stops', async ({ page }) => {
  const errors = collectPageErrors(page)
  await page.goto('/routines/baduanjin/train?fixture=synthetic&pace=1&lag=2.5')
  await expectActive(page)
  await page.getByTestId('routine-step-bdj-1').click()
  await expect(playback(page)).toHaveAttribute('data-pace', 'waiting', { timeout: 25_000 })
  await expect(playback(page)).toContainText('示范在等你')
  await expect.poll(() => videoRate(page), { timeout: 10_000 }).toBeLessThan(0.92)
  expect(await videoRate(page)).toBeGreaterThanOrEqual(0.5)
  const before = await videoTime(page)
  await page.waitForTimeout(1500)
  // 放慢但不暂停：比对只在视频前进时进行
  expect(await videoTime(page)).toBeGreaterThan(before + 0.5)
  await page.waitForTimeout(2000)

  // 报告里写明示范放慢过几次、共几秒
  await page.getByRole('button', { name: '结束训练' }).click()
  await page.getByRole('button', { name: '结束并保存' }).click()
  const record = await page.evaluate((key) => {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]') as RoutineSessionRecord[]
    return list[list.length - 1]
  }, ROUTINE_SESSION_STORAGE_KEY)
  expect(record?.pacing?.slowdowns).toBeGreaterThanOrEqual(1)
  expect(record?.pacing?.slowedMs).toBeGreaterThan(2000)
  await page.getByRole('button', { name: '查看跟练报告' }).click()
  const pacing = page.getByTestId('routine-report-pacing')
  await expect(pacing).toContainText(/示范放慢过 \d+ 次，共 \d+ 秒等你跟上/)
  expect(Number(await pacing.getAttribute('data-slowdowns'))).toBe(record!.pacing!.slowdowns)
  await page.getByTestId('routine-report-notes').locator('summary').click()
  await expect(page.getByTestId('routine-report-notes')).toContainText('示范等你')
  expect(errors).toEqual([])
})

test('World model B: the future self is drawn while following, and only when enabled', async ({ page }) => {
  const errors = collectPageErrors(page)
  await page.goto('/routines/baduanjin/train?fixture=synthetic&future=1')
  await expectActive(page)
  await expect(futureOverlay(page)).toHaveAttribute('data-future', 'shown', { timeout: 20_000 })
  // 比对和评分照常只用观测帧：忠实的跟随者仍是同步
  await expect(page.getByTestId('routine-hud')).toHaveAttribute('data-match-status', 'in_sync', { timeout: 15_000 })
  await page.getByRole('button', { name: '暂停训练' }).click()
  await expect(futureOverlay(page)).toHaveAttribute('data-future', 'none', { timeout: 5_000 })

  await page.goto('/routines/baduanjin/train?fixture=synthetic')
  await expectActive(page)
  await page.waitForTimeout(3000)
  await expect(futureOverlay(page)).toHaveAttribute('data-future', 'none')
  await expect(playback(page)).toHaveAttribute('data-pace', 'steady')
  expect(await videoRate(page)).toBe(1)
  expect(errors).toEqual([])
})

test('World model C: 未来的我 is off by default and turned on in settings', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/me/settings')
  const toggle = page.getByTestId('settings-future-self-toggle')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('settings-future-self')).toContainText('已关闭')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByTestId('settings-future-self-toggle')).toHaveAttribute('aria-pressed', 'true')

  // 真实识别管线：用标准视频充当摄像头（视频不随仓库分发时跳过）
  const standard = await page.request.get('/assets/routines/baduanjin-standard.mp4')
  test.skip(!(standard.headers()['content-type'] ?? '').startsWith('video/'), 'baduanjin-standard.mp4 is not present in this checkout')
  const errors = collectPageErrors(page)
  await page.addInitScript((source) => {
    const fake = async () => {
      const video = document.createElement('video')
      video.src = source
      video.muted = true
      video.playsInline = true
      video.loop = true
      await video.play().catch(() => undefined)
      ;(window as TestWindow).__fakeCamera = video
      return (video as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream()
    }
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: fake })
  }, '/assets/routines/baduanjin-standard.mp4')
  await page.goto('/routines/baduanjin/train')
  await expect(page.getByTestId('routine-stage')).toHaveAttribute('data-stage-status', 'ready', { timeout: 20_000 })
  await page.getByRole('button', { name: '启用摄像头' }).click()
  await expect(page.locator('[data-camera-status]')).toHaveAttribute('data-camera-status', 'live', { timeout: 30_000 })
  await page.evaluate(() => { (window as TestWindow).__gestureTestPose = 'start' })
  await expectActive(page)
  await page.evaluate(() => {
    const test = window as TestWindow
    test.__gestureTestPose = undefined
    const stage = document.querySelector<HTMLVideoElement>('[data-testid="routine-stage-video"]')
    if (test.__fakeCamera && stage) test.__fakeCamera.currentTime = stage.currentTime
  })
  await expect(futureOverlay(page)).toHaveAttribute('data-future', 'shown', { timeout: 30_000 })
  expect(errors).toEqual([])
})
