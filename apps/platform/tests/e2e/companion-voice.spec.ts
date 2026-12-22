import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const lines = JSON.parse(readFileSync('src/features/voice/companion/lines.json', 'utf8')) as Array<{ id: string }>

/** Notes each recorded clip as it starts, and any line the browser voice was asked to say instead. */
async function listen(page: Page) {
  await page.addInitScript(() => {
    const state = window as typeof window & { __clips: string[]; __browserVoice: string[] }
    state.__clips = []
    state.__browserVoice = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      const id = /voice\/companion\/([\w-]+)\.mp3/.exec(this.currentSrc || this.src)?.[1]
      if (id) state.__clips.push(id)
      return play.call(this)
    }
    const speak = window.speechSynthesis.speak.bind(window.speechSynthesis)
    window.speechSynthesis.speak = (utterance) => { state.__browserVoice.push(utterance.text); speak(utterance) }
  })
}

const clips = (page: Page) => page.evaluate(() => (window as typeof window & { __clips: string[] }).__clips)
const browserVoice = (page: Page) => page.evaluate(() => (window as typeof window & { __browserVoice: string[] }).__browserVoice)

test('every recorded line is served as audio', async ({ request }) => {
  const missing: string[] = []
  await Promise.all(lines.map(async ({ id }) => {
    const response = await request.get(`/assets/voice/companion/${id}.mp3`)
    if (!response.ok() || !/audio/.test(response.headers()['content-type'] ?? '')) missing.push(id)
  }))
  expect(missing).toEqual([])
})

test('a warm-up is accompanied from the greeting to the closing in the recorded voice', async ({ page }) => {
  test.setTimeout(90_000)
  await listen(page)
  await page.goto('/?demo=1&course=1&fast=1&fixture=synthetic&voice=1')
  await expect.poll(async () => (await clips(page))[0], { timeout: 15_000 }).toMatch(/^hi_/)
  await expect.poll(async () => (await clips(page)).join(' '), { timeout: 75_000 }).toContain('done_course cool')
  const heard = await clips(page)
  expect(heard).toContain('start')
  for (const next of ['overhead_raise', 'lateral_raise', 'step_jack', 'squat', 'knee_raise']) expect(heard).toContain(`next_${next}`)
  expect(await browserVoice(page)).toEqual([])
})

test('a routine is accompanied while the person follows, and says so when they stop', async ({ page }) => {
  test.setTimeout(90_000)
  await listen(page)
  await page.goto('/routines/baduanjin/train?fixture=synthetic&form=bdj-1&voice=1')
  await expect.poll(async () => (await clips(page))[0], { timeout: 15_000 }).toMatch(/^hi_/)
  await expect.poll(async () => (await clips(page)).some((id) => id.startsWith('bdj-1')), { timeout: 60_000 }).toBe(true)
  await page.getByRole('button', { name: /暂停/ }).first().click()
  await expect.poll(async () => (await clips(page)).at(-1), { timeout: 5_000 }).toBe('pause')
  expect(await browserVoice(page)).toEqual([])
})
