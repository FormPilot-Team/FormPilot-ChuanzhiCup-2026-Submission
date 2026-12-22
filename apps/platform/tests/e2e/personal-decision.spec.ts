import { expect, test } from '@playwright/test'
import { markOnboardingSeen } from './support/onboarding'
import { PERSONAL_PROFILE_STORAGE_KEY } from '../../src/features/adaptiveTraining/personalProfile'

const training = '/train?demo=1&course=1&fixture=synthetic&exercise=squat'
const skillHeavy = { version: 1, episodes: Array.from({ length: 40 }, () => [0.05, 0.15, 0.8, 1]), sessions: 5, updatedAt: '2026-12-17T00:00:00.000Z' }

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname.startsWith('/api/')) await route.abort('internetdisconnected')
    else await route.continue()
  })
})

async function openDetails(page: import('@playwright/test').Page) {
  const panel = page.getByTestId('adaptive-decision')
  await expect(panel).toHaveAttribute('data-engine', 'select', { timeout: 15000 })
  await page.getByTestId('details-toggle').click()
  await panel.getByText('查看决策依据与策略分').click()
  return panel
}

test('without records the panel says it judges like most people and will remember', async ({ page }) => {
  await page.goto(training)
  const panel = await openDetails(page)
  await expect(panel.getByTestId('decision-personal')).toContainText('还没有你的记录')
  await expect(panel.getByTestId('decision-personal')).toContainText('不保存画面或动作数据')
  await expect(panel.getByTestId('decision-personal-clear')).toHaveCount(0)
})

test('with records the panel shows the personal prior, and the records can be cleared', async ({ page }) => {
  await page.addInitScript(({ key, profile }) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(key, JSON.stringify(profile)); sessionStorage.setItem('seeded', '1') } },
    { key: PERSONAL_PROFILE_STORAGE_KEY, profile: skillHeavy })
  await page.goto(training)
  const panel = await openDetails(page)
  const personal = panel.getByTestId('decision-personal')
  await expect(personal).toContainText('约 40 段纠错记录')
  await expect(personal).toContainText('需要分解练')
  await panel.screenshot({ path: 'test-results/personal/personal-panel.png' })
  await panel.getByTestId('decision-personal-clear').click()
  await expect(personal).toContainText('个人记录已清除')
  expect(await page.evaluate(key => localStorage.getItem(key), PERSONAL_PROFILE_STORAGE_KEY)).toBeNull()
})
