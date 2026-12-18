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
  const panel = page.getByTestId('adaptive-decision')
  await expect(panel).toHaveAttribute('data-engine', 'select', { timeout: 15000 })
  const confused = panel.getByTestId('decision-feedback-confused')
  const tired = panel.getByTestId('decision-feedback-tired')
  await expect(confused).toBeEnabled({ timeout: 15000 })

  await confused.click()
  // 有已确认的问题时引擎换指导；没有时先显示这个动作的步骤
  await expect(panel.getByText(/你点了“没看懂”|没关系，先按这几步来/).first()).toBeVisible()
  await panel.screenshot({ path: 'test-results/feedback/feedback-confused.png' })

  await expect(tired).toBeEnabled()
  await tired.click()
  await expect(panel.getByTestId('decision-feedback-ack')).toContainText('已暂停')
  await expect(page.getByRole('button', { name: '继续训练' })).toBeVisible()
  await expect(tired).toBeDisabled()
  await panel.screenshot({ path: 'test-results/feedback/feedback-tired.png' })
})
