import { expect, test, type Page } from '@playwright/test'

/** 点头像进门 → 两分钟快筛 → 三张牌 → 三分钟颈肩课 → 岛上点灯: the family line from beginning to end, with a stand-in in front of the camera. */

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

async function demoFamily(page: Page, member: string) {
  await page.goto('/me')
  await page.evaluate(async (id) => {
    const demo = await import(/* @vite-ignore */ '/src/features/demoData/demoData.ts' as string)
    await demo.enableDemoData()
    const family = await import(/* @vite-ignore */ '/src/features/family/familyStore.ts' as string)
    family.switchMember(id)
  }, member)
}

test('a face, the check, three cards, the short lesson and a lantern on the island', async ({ page }) => {
  test.setTimeout(180_000)
  await listen(page)
  await demoFamily(page, 'local')

  // Somebody else walks in: one tap on the face and the page greets by name.
  await page.goto('/today')
  await page.getByTestId('family-switcher').click()
  await page.getByTestId('family-member-demo-grandpa').click()
  await expect(page.getByTestId('today-page').getByRole('heading', { level: 1 })).toContainText('爷爷')
  await expect.poll(async () => (await clips(page)).join(' '), { timeout: 15_000 }).toMatch(/day_(morning|noon|afternoon|evening|night)_grandpa/)
  const litBefore = Number(await page.getByTestId('lantern-row').getAttribute('data-lit'))
  await expect(page.getByTestId('today-card-train')).toHaveAttribute('data-face', 'down')

  // The check moves on by itself and lands on the cards, face up.
  await page.goto('/today/check?fixture=synthetic&speed=4')
  await expect(page.getByTestId('vitality-check')).toBeVisible()
  await expect(page.getByTestId('today-cards')).toBeVisible({ timeout: 60_000 })
  for (const card of ['train', 'play', 'together']) await expect(page.getByTestId(`today-card-${card}`)).toHaveAttribute('data-face', 'up')
  await expect(page.getByTestId('vitality-card')).toBeVisible()
  await expect.poll(async () => (await clips(page)).join(' '), { timeout: 15_000 }).toMatch(/level_(great|steady|gentle)/)

  // Every card leads somewhere that exists.
  const targets = await page.getByTestId('today-cards').locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''))
  expect(targets).toHaveLength(3)
  expect(targets[1]).toMatch(/^\/games\?game=/)
  expect(targets[2]).toMatch(/relay=/)

  await page.goto('/lessons/neck-shoulder?fixture=synthetic&speed=5')
  await expect(page.getByTestId('lesson-done')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('lesson-ranges')).toContainText('°')
  expect(await clips(page)).toContain('les_done')
  await page.getByTestId('lesson-home').click()

  // The lesson counted: today's lantern is lit and the lesson is in this person's records.
  await expect(page).toHaveURL(/\/today$/)
  await expect(page.getByTestId('lantern-row')).toHaveAttribute('data-lit', String(Math.min(7, litBefore + 1)))
  expect(await browserVoice(page)).toEqual([])
  await page.goto('/me')
  await expect(page.locator('body')).toContainText('三分钟颈肩课')
})

test('everybody keeps their own records, and a new face starts with none', async ({ page }) => {
  await demoFamily(page, 'demo-grandpa')
  await page.goto('/today')
  await page.getByTestId('family-switcher').click()
  await page.getByTestId('family-add').click()
  await page.getByTestId('family-dialog').getByText('奶奶', { exact: true }).click()
  await expect(page.getByTestId('family-role-grandma')).toBeChecked()
  await page.getByTestId('family-name').fill('奶奶')
  await page.getByTestId('family-save').click()
  await expect(page.locator('[data-testid=family-dialog][open]')).toHaveCount(0)
  const members = await page.evaluate(async () => {
    const family = await import(/* @vite-ignore */ '/src/features/family/familyStore.ts' as string)
    const check = await import(/* @vite-ignore */ '/src/features/vitality/store.ts' as string)
    return (family.getFamily().members as Array<{ id: string; name: string }>).map(({ id, name }) => ({ name, checks: check.vitalityRecords.list(id).length as number }))
  })
  expect(members.map((member) => member.name)).toEqual(expect.arrayContaining(['爷爷', '奶奶', '小宇']))
  expect(members.find((member) => member.name === '奶奶')?.checks).toBe(0)
})
