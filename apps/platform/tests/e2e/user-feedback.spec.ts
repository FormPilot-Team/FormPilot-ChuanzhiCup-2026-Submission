import { expect, test } from '@playwright/test'
import { markOnboardingSeen } from './support/onboarding'

const training = '/train?demo=1&course=1&fixture=synthetic&exercise=squat'

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname.startsWith('/api/')) await route.abort('internetdisconnected')
    else await route.continue()
  })
})

test('没看懂 answers at once, 累了 pauses the training', async ({ page }) => {
  await page.goto(training)
  const panel = page.getByTestId('quick-feedback')
  await expect(page.getByTestId('adaptive-decision')).toHaveAttribute('data-engine', 'select', { timeout: 15000 })
  const confused = panel.getByTestId('decision-feedback-confused')
  const tired = panel.getByTestId('decision-feedback-tired')
  await expect(confused).toBeEnabled({ timeout: 15000 })

  await confused.click()
  // 有已确认的问题时引擎换指导；没有时先显示这个动作的步骤
  await expect(panel.getByTestId('decision-feedback-ack')).toBeVisible()
  await panel.screenshot({ path: 'test-results/feedback/feedback-confused.png' })

  await expect(tired).toBeEnabled()
  await tired.click()
  await expect(panel.getByTestId('decision-feedback-ack')).toContainText('已暂停')
  await expect(page.getByRole('button', { name: '继续训练' })).toBeVisible()
  await expect(tired).toBeDisabled()
  await panel.screenshot({ path: 'test-results/feedback/feedback-tired.png' })
})

test('far from the screen: raise a hand = 没看懂, hands on hips = 累了', async ({ page }) => {
  const pose = (next: 'none' | 'confused' | 'tired') => page.evaluate(value => {
    (window as typeof window & { __gestureTestPose?: string }).__gestureTestPose = value
  }, next)
  await page.goto(training)
  const panel = page.getByTestId('quick-feedback')
  await expect(panel.getByTestId('decision-feedback-gestures')).toContainText('举起一只手')
  await expect(panel.getByTestId('decision-feedback-confused')).toBeEnabled({ timeout: 15000 })

  await pose('confused')
  await expect(page.getByText('举手站定保持，告诉教练“没看懂”')).toBeVisible()
  await page.screenshot({ path: 'test-results/feedback/gesture-hold.png' })
  await expect(panel.getByTestId('decision-feedback-ack')).toBeVisible({ timeout: 5000 })
  await panel.screenshot({ path: 'test-results/feedback/gesture-confused.png' })

  await pose('none')
  await pose('tired')
  await expect(panel.getByTestId('decision-feedback-ack')).toContainText('已暂停', { timeout: 6000 })
  await expect(page.getByRole('button', { name: '继续训练' })).toBeVisible()
  await pose('none')
  await panel.screenshot({ path: 'test-results/feedback/gesture-tired.png' })
})
