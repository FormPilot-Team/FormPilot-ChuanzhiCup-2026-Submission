import { expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'

for (const id of ['color-match', 'english-touch']) {
  test(id + ' uses local hand assets and reports the upstream summary (synthetic input)', async ({ page, request }) => {
    test.skip(!existsSync('public/island/' + id + '/index.html'), 'Build requires ISLEWARD_ROOT')
    const external: string[] = []
    page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4173/')) external.push(r.url()) })
    await page.route('https://**', route => route.abort())
    for (const path of ['/island/hands/hand.task', '/island/hands/vision.mjs', '/wasm/vision_wasm_internal.wasm']) {
      const res = await request.get(path)
      expect((await res.body()).byteLength).toBeGreaterThan(100000)
    }
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        const stream = canvas.captureStream(5)
        canvas.getContext('2d')?.fillRect(0, 0, 100, 100)
        return stream
      }
    })
    await page.route('**/island/hands/vision.mjs', route => route.fulfill({ contentType: 'text/javascript', body: `
      export const FilesetResolver = { forVisionTasks: path => path }
      export const HandLandmarker = { createFromOptions: (wasm, options) => ({
        detectForVideo() {
          document.body.dataset.assets = wasm + ' ' + options.baseOptions.modelAssetPath
          return {landmarks:[]}
        }, close() {}
      }) }
    ` }))
    await page.goto('/games?game=' + id)
    await page.getByTestId('game-launch').click()
    const game = page.frameLocator('iframe')
    const color = id === 'color-match'
    await game.locator(color ? '#start' : '#preview').click()
    if (!color) await game.getByText('开始练习', { exact: true }).click()
    await expect(game.locator('body')).toHaveAttribute('data-assets', '/wasm /island/hands/hand.task', { timeout: 10000 })
    const frame = page.frames().find(f => f.url().includes('/island/' + id))!
    // Only seed game-native input rows. Scoring, result views and storage use the original game functions.
    await frame.evaluate(color
      ? 'mode="timed"; results.push({score:10,ms:400},{score:-5,ms:300,word:"green"}); summary()'
      : 'session.rows.push({correct:true,ms:400},{correct:false,ms:300}); settle()')
    await expect(page.getByTestId('game-running')).toContainText('已保存')
    if (process.env.ISLAND_EVIDENCE) await page.screenshot({ path: process.env.ISLAND_EVIDENCE + '/02-' + id + '.png' })
    await page.getByTestId('game-return').click()
    const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ gameId: id, score: color ? 5 : 10, accuracy: 0.5, stability: null })
    expect(external).toEqual([])
  })
}
