import { expect, test } from '@playwright/test'

/** A page whose file cannot be fetched must say so and offer a way on, never a white screen. */
test('a page that cannot be loaded reloads once, then offers a way back', async ({ page }) => {
  let asked = 0
  let broken = true
  await page.route('**/pages/Web/GamesCenterPage.tsx*', (route) => { asked += 1; return broken ? route.abort() : route.continue() })
  await page.goto('/games')
  await expect(page.getByTestId('page-error')).toContainText('训练记录都还在')
  await expect.poll(() => asked).toBe(2)

  broken = false
  await page.getByRole('button', { name: '重新打开' }).click()
  await expect(page.getByTestId('page-error')).toHaveCount(0)
  await expect(page.locator('h1').first()).toBeVisible()

  broken = true
  await page.goto('/games')
  await page.getByTestId('page-error').getByRole('link', { name: '回首页' }).click()
  await expect(page).toHaveURL(/\/$/u)
  await expect(page.getByTestId('page-error')).toHaveCount(0)
})
