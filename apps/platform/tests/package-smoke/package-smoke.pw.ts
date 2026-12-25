import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { markOnboardingSeen } from '../e2e/support/onboarding'

// Runs against the finished program (see playwright.package-smoke.config.ts).
const OUT = process.env.FP_EVIDENCE_DIR ?? 'test-results-package-smoke/evidence'
const ROUTINES = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'] as const
const results: Record<string, unknown> = {}

test.beforeEach(async ({ page }) => { await markOnboardingSeen(page) })
test.afterAll(() => {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'package-smoke.json'), `${JSON.stringify({ at: new Date().toISOString(), results }, null, 2)}\n`)
})

for (const id of ROUTINES) {
  test('packaged ' + id + ' displays and plays the silent digital human offline', async ({ page }) => {
    const requests: string[] = []
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      requests.push(url.pathname)
      return url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort()
    })
    await page.goto('/routines/' + id)
    await page.getByTestId('routine-demo-play').click()
    await expect(page.getByTestId('routine-demo')).toHaveAttribute('data-presenter', 'digital-human')
    const element = page.getByTestId('routine-demo-video')
    await expect.poll(() => element.evaluate((media: HTMLVideoElement) => media.currentTime)).toBeGreaterThan(0.3)
    const actual = await element.evaluate((media: HTMLVideoElement) => ({
      src: new URL(media.currentSrc).pathname, duration: media.duration, width: media.videoWidth, height: media.videoHeight,
    }))
    expect(actual.src).toContain('/digital-human/' + id + '/')
    expect(actual.width / actual.height).toBeCloseTo(1200 / 1080)
    results['routine-' + id] = actual
    mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: join(OUT, 'detail-' + id + '.png') })
    await page.getByTestId('routine-start-full').click()
    await expect(page.getByTestId('routine-stage')).toHaveAttribute('data-presenter', 'digital-human')
    await page.screenshot({ path: join(OUT, 'training-' + id + '.png') })
    expect(requests.filter((path) => /\/assets\/routines\/[^/]+-(standard\.mp4|poster\.jpg)|\.glb$|-world\.json$/.test(path))).toEqual([])
  })
}

test('games: island packages include each browser runtime', async ({ page, request }) => {
  const games = await request.get('/island/games.json')
  expect(games.status()).toBe(200)
  const ids: string[] = await games.json()
  expect(ids).toEqual(expect.arrayContaining(['apple', 'boating', 'archery', 'color-match', 'english-touch', 'lion', 'racing', 'wanwu', 'rhythm', 'star-defense']))
  await page.goto('/games')
  await expect(page.getByTestId('games-service')).toContainText('已点亮')
  for (const id of ids) {
    await expect(page.getByTestId('game-card-' + id)).toBeVisible()
    expect(await (await request.get('/island/' + id + '/index.html')).text()).toContain('island-bridge.js')
  }
  results.games = { status: games.status(), ids }
  await page.screenshot({ path: join(OUT, 'games.png') })
})

test('six boards, training center, workshop and history open from the package', async ({ page }) => {
  const opened: Record<string, string> = {}
  for (const [path, testId] of [['/', 'web-topbar'], ['/training', 'web-topbar'], ['/routines', 'web-topbar'], ['/games', 'web-topbar'], ['/coach', 'web-topbar'], ['/me', 'web-topbar'], ['/workshop', null], ['/history', null]] as const) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(200)
    if (testId) await expect(page.getByTestId(testId)).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Bad Request')
    opened[path] = await page.title()
  }
  results.pages = opened
})

const MODEL = Boolean(process.env.FP_PACKAGE_MODEL)

test('AI Coach with the local model: the program connects it and the answer comes from it', async ({ page }) => {
  test.skip(!MODEL, 'started with --no-model')
  await page.goto('/coach?view=questions')
  await expect(page.getByTestId('coach-agent-status')).toHaveAttribute('data-status', 'ready', { timeout: 90_000 })
  await page.getByTestId('coach-agent-input').fill('八段锦第二式左右开弓的要领是什么？')
  await page.getByTestId('coach-agent-send').click()
  const answer = page.getByTestId('coach-agent-answer').last()
  await expect(answer).toHaveAttribute('data-source', 'llm', { timeout: 90_000 })
  results.coachWithModel = await answer.getByTestId('coach-agent-text').textContent()
  await page.screenshot({ path: join(OUT, 'coach-model.png') })
})

test('AI Coach without a model service: a free question is still answered, by rules and the knowledge base, and says so', async ({ page }) => {
  test.skip(MODEL, 'started with the local model')
  await page.goto('/coach?view=questions')
  const status = page.getByTestId('coach-agent-status')
  await expect(status).toHaveAttribute('data-status', 'rules', { timeout: 20_000 })
  await page.getByTestId('coach-agent-input').fill('八段锦第一下托天，手举起来的时候是不是得憋住气才有劲？')
  await page.getByTestId('coach-agent-send').click()
  const answer = page.getByTestId('coach-agent-answer').last()
  await expect(answer).toHaveAttribute('data-source', 'rules_fallback', { timeout: 20_000 })
  await expect(answer.getByTestId('coach-agent-text')).toContainText('任何动作都不憋气')
  await expect(page.getByTestId('coach-agent-source')).toHaveText('规则与知识库回答')
  results.coachWithoutModel = { status: await status.getAttribute('data-status'), text: await status.textContent(), answer: await answer.getByTestId('coach-agent-text').textContent() }
  await page.screenshot({ path: join(OUT, 'coach-no-model.png') })
  // An island game: how to play it, and a button that opens its place on the island.
  await page.getByTestId('coach-agent-input').fill('节奏同行怎么玩？')
  await page.getByTestId('coach-agent-send').click()
  await expect(page.getByTestId('coach-agent-answer').last()).toContainText('抬起同一侧的脚', { timeout: 20_000 })
  await page.screenshot({ path: join(OUT, 'coach-game.png') })
  await page.getByTestId('coach-action-rhythm').click()
  await expect(page).toHaveURL(/\/games\?game=rhythm$/u)
  await expect(page.getByRole('dialog')).toContainText('节奏同行')
  await page.screenshot({ path: join(OUT, 'coach-game-opened.png') })
})
