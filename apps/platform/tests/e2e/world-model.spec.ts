import { expect, test, type Page } from '@playwright/test'
import { markOnboardingSeen } from './support/onboarding'

// 世界模型 v1：示范等你（视频倍速跟随用户）与未来的我（约 1 秒后的身影）。
// synthetic 测试的“用户”绑在视频时间上，所以这两项默认关闭，用 ?pace=1 / ?future=1 打开。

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
