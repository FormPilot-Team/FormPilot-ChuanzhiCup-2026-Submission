import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { markOnboardingSeen } from '../e2e/support/onboarding'

// The family line from the UNZIPPED package without the internet: a new face, the check and the short lesson open, our
// coach moves, the pose model runs and the recorded voice is there. The browser's own test picture stands in for a camera.
const OUT = process.env.FP_EVIDENCE_DIR ?? 'test-results-package-smoke/evidence'
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

test('今日, the check and the short lesson work from the package, offline', async ({ page }) => {
  const outside: string[] = []
  const missing: string[] = []
  await page.route('**/*', (route) => {
    const { hostname, href } = new URL(route.request().url())
    if (hostname === 'localhost' || hostname === '127.0.0.1') return route.continue()
    outside.push(href)
    return route.abort()
  })
  page.on('response', (response) => { if (response.status() >= 400) missing.push(new URL(response.url()).pathname) })
  await page.addInitScript(() => {
    const state = window as typeof window & { __clips: string[] }
    state.__clips = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      const id = /voice\/companion\/([\w-]+)\.mp3/.exec(this.currentSrc || this.src)?.[1]
      if (id) this.addEventListener('playing', () => state.__clips.push(id), { once: true })
      return play.call(this)
    }
  })
  const heard = async () => (await page.evaluate(() => (window as typeof window & { __clips: string[] }).__clips)).join(' ')
  await markOnboardingSeen(page)
  mkdirSync(OUT, { recursive: true })

  await page.goto('/today')
  await page.getByTestId('family-switcher').click()
  await page.getByTestId('family-add').click()
  await page.getByTestId('family-dialog').getByText('奶奶', { exact: true }).click()
  await page.getByTestId('family-save').click()
  await page.getByTestId('family-switcher').click()
  await page.locator('[data-testid^=family-member-m-]').click()
  await expect(page.getByTestId('today-page').getByRole('heading', { level: 1 })).toContainText('奶奶')
  await expect.poll(heard, { timeout: 15_000 }).toMatch(/day_\w+_grandma/)
  await page.screenshot({ path: join(OUT, 'today.png') })

  await page.getByTestId('vitality-start').click()
  await expect(page.getByTestId('vitality-check')).toBeVisible()
  await expect.poll(() => page.getByTestId('vitality-coach').locator('video').first().evaluate((film: HTMLVideoElement) => film.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.3)
  await expect.poll(heard, { timeout: 30_000 }).toContain('chk_place')
  await page.screenshot({ path: join(OUT, 'check.png') })

  await page.goto('/lessons/neck-shoulder?go=1')
  await expect(page.getByTestId('lesson-coach')).toHaveAttribute('data-mode', 'moving', { timeout: 20_000 })
  await expect.poll(heard, { timeout: 30_000 }).toContain('les_intro')
  await expect(page.getByTestId('lesson-word')).toContainText('坐到镜头前面')
  // Style files arrive in another order than on the dev server: the six steps still stand in one row.
  const rows = await page.locator('.les-steps li').evaluateAll((steps) => steps.map((step) => Math.round(step.getBoundingClientRect().top)))
  expect(rows).toHaveLength(6)
  expect(new Set(rows).size).toBe(1)
  await page.screenshot({ path: join(OUT, 'lesson.png') })

  expect(outside).toEqual([])
  expect(missing).toEqual([])
})
