import { existsSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { getRoutineProgram, ROUTINE_PROGRAMS } from '../../src/features/routines/programs'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import type { RoutineSessionRecord } from '../../src/features/routines/session/types'
import { markOnboardingSeen } from './support/onboarding'

const video = (page: Page) => page.getByTestId('routine-stage-video')
const stage = (page: Page) => page.getByTestId('routine-stage')
const state = (page: Page) => page.getByTestId('routine-state')
const slider = (page: Page) => page.getByTestId('routine-progress-seek')
const close = (page: Page) => page.getByTestId('routine-complete-dialog')
const digitalPath = (id: string) => '/assets/routines/digital-human/' + id + '/' + id + '_dh_alpha_web.webm'
const missing = ROUTINE_PROGRAMS.filter(({ id }) => !existsSync('public' + digitalPath(id))).map(({ id }) => id)
test.skip(missing.length > 0, 'Restore the digital-human assets: ' + missing.join(', '))

async function seek(page: Page, seconds: number) {
  await slider(page).evaluate((input: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, seconds)
}

const startFixture = async (page: Page, id: string, chapter?: string) => {
  await page.goto('/routines/' + id + '/train?fixture=synthetic&fast=1' + (chapter ? '&form=' + chapter : ''))
  await expect(state(page)).toHaveAttribute('data-course-state', 'ACTIVE')
}

const records = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as RoutineSessionRecord[], ROUTINE_SESSION_STORAGE_KEY)

test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })

for (const { id, video: config } of ROUTINE_PROGRAMS) {
  test(id + ': real digital human plays on the detail and training pages with the reference duration', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(new URL(request.url()).pathname))
    await page.goto('/routines/' + id)
    await page.getByTestId('routine-demo-play').click()
    await expect(page.getByTestId('routine-demo')).toHaveAttribute('data-presenter', 'digital-human')
    const demo = page.getByTestId('routine-demo-video')
    await expect(demo).toHaveAttribute('src', digitalPath(id))
    await expect.poll(() => demo.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeGreaterThan(0.2)
    await page.getByTestId('routine-demo-toggle').click()
    await expect.poll(() => demo.evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
    const geometry = await demo.evaluate((media: HTMLVideoElement) => ({ width: media.videoWidth, height: media.videoHeight, duration: media.duration }))
    expect(geometry.width / geometry.height).toBeCloseTo(1200 / 1080)
    expect(Math.abs(geometry.duration - config.durationSeconds)).toBeLessThan(0.06)

    await page.getByTestId('routine-start-full').click()
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human')
    await expect(video(page)).toHaveAttribute('src', digitalPath(id))
    await expect(page.getByTestId('routine-training-layout').locator('[data-layout-region="demonstration"]')).toBeVisible()
    expect(requests.filter((path) => /\/assets\/routines\/[^/]+-(standard\.mp4|poster\.jpg)|\.glb$|-world\.json$/.test(path))).toEqual([])
  })
}

test('Yijinjing closing exercise plays to the last frame and saves the scoped report', async ({ page }) => {
  const { chapters, video: film } = getRoutineProgram('yijinjing')
  const start = chapters.at(-1)!.startSeconds
  await startFixture(page, 'yijinjing', 'yjj-close')
  await expect.poll(() => slider(page).evaluate((element: HTMLInputElement) => Number(element.max))).toBeCloseTo(film.durationSeconds - start)
  await seek(page, film.durationSeconds - 0.6 - start)
  await expect(close(page)).toHaveAttribute('data-outcome', 'completed')
  const [record] = await records(page)
  expect(record.scope).toEqual({ kind: 'form', chapterId: 'yjj-close' })
  expect(record.outcome).toBe('completed')
  expect(record.activity?.relaxationMs).toBe(0)
  await close(page).getByRole('button', { name: '查看跟练报告' }).click()
  await page.getByTestId('routine-report-notes').locator('summary').click()
  await expect(page.getByTestId('routine-report-activity')).toBeVisible()
})

test('Wuqinxi full course keeps the coach on screen through the unscored hand and face rubbing', async ({ page }) => {
  await startFixture(page, 'wuqinxi')
  await page.getByTestId('routine-step-wqx-close').click()
  await expect(stage(page)).toHaveAttribute('data-stage-chapter', 'wqx-close')
  await expect.poll(() => video(page).evaluate((media: HTMLVideoElement) => media.currentTime)).toBeGreaterThanOrEqual(697)
  await expect(stage(page)).not.toHaveAttribute('data-relaxation', 'true')
  await seek(page, 783.3)
  await expect(stage(page)).toHaveAttribute('data-relaxation', 'true')
  await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human')
  await expect(video(page)).toBeVisible()
  await expect(page.getByTestId('routine-stage-caption')).toContainText('浴面')
  await expect.poll(() => video(page).evaluate((media: HTMLVideoElement) => media.currentTime)).toBeGreaterThan(790)
  await expect(close(page)).toHaveAttribute('data-outcome', 'completed', { timeout: 14_000 })
  const [record] = await records(page)
  expect(record.scope).toEqual({ kind: 'full' })
  expect(record.activity?.relaxationMs).toBeGreaterThan(3000)
  expect(record.activity?.assessmentMs).toBeLessThanOrEqual(record.activity!.demonstrationMs)
  expect(await records(page)).toHaveLength(1)
  await close(page).getByRole('button', { name: '查看跟练报告' }).click()
  await page.getByTestId('routine-report-notes').locator('summary').click()
  const activity = page.getByTestId('routine-report-activity')
  await expect(activity).toContainText('自主收势放松')
  await expect(activity).toContainText('有效动作评估')
})

test('Wuqinxi single closing chapter supports seeking into the relaxation, pause, resume and an incomplete report', async ({ page }) => {
  const position = () => video(page).evaluate((media: HTMLVideoElement) => media.currentTime)
  await startFixture(page, 'wuqinxi', 'wqx-close')
  await seek(page, 790 - 697)
  await expect(stage(page)).toHaveAttribute('data-relaxation', 'true')
  await expect.poll(position).toBeGreaterThan(790.2)
  await page.getByTestId('routine-primary-control').click()
  await expect.poll(() => video(page).evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
  const held = await position()
  await page.waitForTimeout(400)
  expect(await position()).toBe(held)
  await page.getByTestId('routine-primary-control').click()
  await expect.poll(position).toBeGreaterThan(held)
  await page.getByRole('button', { name: '结束训练' }).click()
  await page.getByRole('button', { name: '结束并保存' }).click()
  await expect(close(page)).toHaveAttribute('data-outcome', 'incomplete')
  const [record] = await records(page)
  expect(record.scope).toEqual({ kind: 'form', chapterId: 'wqx-close' })
  expect(record.activity?.relaxationMs).toBeGreaterThan(0)
  expect(await records(page)).toHaveLength(1)
})

test('explicit pause and resume gestures and automatic pose loss pause all control the same player', async ({ page }) => {
  await startFixture(page, 'baduanjin')
  await page.evaluate(() => Object.assign(window, { __gestureTestPose: 'pause' }))
  await expect(state(page)).toHaveAttribute('data-session-status', 'paused')
  await expect.poll(() => video(page).evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
  await page.evaluate(() => Object.assign(window, { __gestureTestPose: 'start' }))
  await expect(state(page)).toHaveAttribute('data-session-status', 'active')
  await page.evaluate(() => Object.assign(window, { __gestureTestPose: 'none', __forceNoPose: true }))
  await expect(state(page)).toHaveAttribute('data-course-state', 'PAUSED', { timeout: 10_000 })
  await expect.poll(() => video(page).evaluate((media: HTMLVideoElement) => media.paused)).toBe(true)
  await page.evaluate(() => Object.assign(window, { __forceNoPose: false }))
  await expect(state(page)).toHaveAttribute('data-course-state', 'ACTIVE')
})
