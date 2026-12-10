import { expect, test, type Page } from '@playwright/test'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import { markOnboardingSeen } from './support/onboarding'

// Camera permission is mocked; pose-driven cases use the existing synthetic fixture.
// These are browser integration tests and do not establish live camera/human training quality.
type StartTestWindow = Window & {
  __routineCameraCalls?: number
  __rejectRoutineCamera?: () => void
  __forceNoPose?: boolean
}

const primary = (page: Page) => page.getByTestId('routine-primary-control')
const state = (page: Page) => page.getByTestId('routine-state')
const master = (page: Page) => page.getByTestId('routine-stage-video')
const currentTime = (page: Page) => master(page).evaluate((video: HTMLVideoElement) => video.currentTime)
const records = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; source: string; programId: string }[], ROUTINE_SESSION_STORAGE_KEY)
const cameraCalls = (page: Page) => page.evaluate(() => (window as StartTestWindow).__routineCameraCalls ?? 0)

test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })

async function openTraining(page: Page, query = '') {
  await page.goto(`/routines/baduanjin/train?presenter=real&form=bdj-1${query}`)
  await expect(page.getByTestId('routine-stage')).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
  await expect(primary(page)).toBeVisible()
}

test('start control: idle footer requests camera once, disables during permission and permits retry after rejection', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    const testWindow = window as StartTestWindow
    testWindow.__routineCameraCalls = 0
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: () => {
      testWindow.__routineCameraCalls! += 1
      return new Promise<MediaStream>((_resolve, reject) => {
        testWindow.__rejectRoutineCamera = () => reject(new DOMException('Test permission rejection', 'NotAllowedError'))
      })
    } })
  })
  await openTraining(page)
  await expect(primary(page)).toHaveAccessibleName('开始训练')
  await expect(primary(page)).toBeEnabled()
  expect(await records(page)).toEqual([])
  await primary(page).click()
  await expect.poll(() => cameraCalls(page)).toBe(1)
  await expect(primary(page)).toBeDisabled()
  await expect(primary(page)).toHaveAccessibleName(/等待.*授权/)
  // Native activation of a disabled button must not open duplicate permission requests.
  await primary(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  expect(await cameraCalls(page)).toBe(1)
  expect(await records(page)).toEqual([])
  expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  await page.screenshot({ path: `test-results/routine-start-permission-${testInfo.project.name}.png`, fullPage: true })
  await page.evaluate(() => (window as StartTestWindow).__rejectRoutineCamera?.())
  await expect(primary(page)).toBeEnabled({ timeout: 10_000 })
  await expect(primary(page)).toHaveAccessibleName(/开始训练|重试|重新/)
  await expect(page.getByText('暂时无法开始识别', { exact: true })).toBeVisible()
  expect(await records(page)).toEqual([])
  await primary(page).click()
  await expect.poll(() => cameraCalls(page)).toBe(2)
  await expect(primary(page)).toBeDisabled()
  await page.evaluate(() => (window as StartTestWindow).__rejectRoutineCamera?.())
  await expect(primary(page)).toBeEnabled()
})

test('start control: manual confirmation enters countdown, creates a synthetic record only when active and supports pause/resume', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  await openTraining(page, '&fixture=synthetic&gesture=manual')
  await expect(state(page)).toHaveAttribute('data-course-state', 'PREPARING')
  await expect(primary(page)).toHaveAccessibleName('开始训练')
  await expect(primary(page)).toBeEnabled({ timeout: 15_000 })
  expect(await records(page)).toEqual([])
  const preview = page.getByTestId('routine-preparation-preview')
  const initialCursor = await currentTime(page)
  const initialPreview = await preview.evaluate((video: HTMLVideoElement) => video.currentTime)
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(initialPreview + 0.4)
  expect(await currentTime(page)).toBeCloseTo(initialCursor, 2)
  expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  await primary(page).click()
  await expect(state(page)).toHaveAttribute('data-course-state', 'COUNTDOWN', { timeout: 10_000 })
  await expect(preview).toHaveCount(0)
  await expect(primary(page)).toBeDisabled()
  expect(await records(page)).toEqual([])
  await expect(state(page)).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 15_000 })
  await expect(primary(page)).toHaveAccessibleName('暂停训练')
  await expect(primary(page)).toBeEnabled()
  const [record] = await records(page)
  expect(record).toMatchObject({ programId: 'baduanjin', source: 'synthetic' })
  expect(await records(page)).toHaveLength(1)
  const startedAt = await currentTime(page)
  await expect.poll(() => currentTime(page)).toBeGreaterThan(startedAt + 0.4)
  await primary(page).click()
  await expect(state(page)).toHaveAttribute('data-course-state', 'PAUSED')
  await expect(primary(page)).toHaveAccessibleName('继续训练')
  const pausedAt = await currentTime(page)
  await page.waitForTimeout(600)
  expect(await currentTime(page)).toBeCloseTo(pausedAt, 1)
  await primary(page).click()
  await expect(state(page)).toHaveAttribute('data-course-state', 'ACTIVE')
  await expect(primary(page)).toHaveAccessibleName('暂停训练')
  await expect.poll(() => currentTime(page)).toBeGreaterThan(pausedAt + 0.4)
  expect((await records(page)).map((item) => item.id)).toEqual([record.id])
  await page.screenshot({ path: `test-results/routine-start-active-${testInfo.project.name}.png`, fullPage: true })
})

test('start control: absent body blocks manual start and restoring pose never starts or records training by itself', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => { (window as StartTestWindow).__forceNoPose = true })
  await openTraining(page, '&fixture=synthetic&gesture=manual')
  await expect(state(page)).toHaveAttribute('data-course-state', 'PREPARING')
  await expect(primary(page)).toBeDisabled()
  await primary(page).evaluate((button: HTMLButtonElement) => button.click())
  await page.waitForTimeout(1200)
  await expect(state(page)).toHaveAttribute('data-course-state', 'PREPARING')
  expect(await records(page)).toEqual([])
  await page.evaluate(() => { (window as StartTestWindow).__forceNoPose = false })
  await expect(primary(page)).toBeEnabled({ timeout: 15_000 })
  // A valid body only enables confirmation; it must not count as the user's start instruction.
  await page.waitForTimeout(1200)
  await expect(state(page)).toHaveAttribute('data-course-state', 'PREPARING')
  expect(await records(page)).toEqual([])
  await page.evaluate(() => { (window as StartTestWindow).__forceNoPose = true })
  await expect(primary(page)).toBeDisabled({ timeout: 5000 })
  await expect(state(page)).toHaveAttribute('data-course-state', 'PREPARING')
  expect(await records(page)).toEqual([])
  expect(await master(page).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  await page.screenshot({ path: `test-results/routine-start-no-body-${testInfo.project.name}.png`, fullPage: true })
})
