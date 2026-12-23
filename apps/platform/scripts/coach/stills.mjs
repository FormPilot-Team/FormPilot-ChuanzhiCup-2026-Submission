// Still pictures of the coach's portrait, drawn by the same code as on the page:
//   public/assets/coach/portrait/poster.webp        shown where the page cannot draw the moving portrait
//   public/web-v1/lessons/neck-shoulder.webp        cover of the three-minute neck and shoulder lesson
// node scripts/coach/stills.mjs   (needs Microsoft Edge; run after portrait.py)
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

const root = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(path.join(root, 'package.json'))
const esbuild = createRequire(require.resolve('vite'))('esbuild')
const { chromium } = require('@playwright/test')

const code = await esbuild.build({
  stdin: { contents: "import { PortraitStage } from './src/features/coach/portraitStage'; window.PortraitStage = PortraitStage", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'iife', logLevel: 'error',
})
const browser = await chromium.launch({ channel: 'msedge', args: ['--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage()
  await page.route('http://coach.test/**', (route) => {
    const file = new URL(route.request().url()).pathname
    return file === '/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>stills</title>' }) : route.fulfill({ path: path.join(root, 'public', file) })
  })
  await page.goto('http://coach.test/')
  await page.addScriptTag({ content: code.outputFiles[0].text })
  const { poster, cover } = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    const stage = new window.PortraitStage(canvas, '/assets/coach/portrait/')
    await stage.load()
    const portrait = (moment, width, height) => {
      stage.draw({ breath: 0.5, calm: 0, ...moment }, width, height)
      const copy = Object.assign(document.createElement('canvas'), { width, height })
      copy.getContext('2d').drawImage(canvas, 0, 0)
      return copy
    }
    const webp = (picture, quality) => picture.toDataURL('image/webp', quality).split(',')[1]

    const W = 960, H = 747, picture = Object.assign(document.createElement('canvas'), { width: W, height: H })
    const c = picture.getContext('2d')
    const sky = c.createLinearGradient(0, 0, 0, H)
    sky.addColorStop(0, '#5f9cf7'); sky.addColorStop(0.55, '#a9cdfb'); sky.addColorStop(1, '#ffe7d3')
    c.fillStyle = sky
    c.fillRect(0, 0, W, H)
    const x = W / 2, y = 322
    // The ring of light of the lesson, behind the head.
    const light = c.createRadialGradient(x, y, 90, x, y, 400)
    light.addColorStop(0, 'rgba(255,255,255,.75)'); light.addColorStop(0.62, 'rgba(255,255,255,.34)'); light.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = light
    c.fillRect(0, 0, W, H)
    // A touch of grain, so the sky does not fall into bands.
    const sheet = c.getImageData(0, 0, W, H)
    for (let i = 0; i < sheet.data.length; i += 4) { const grain = (Math.random() - 0.5) * 5; for (let k = 0; k < 3; k += 1) sheet.data[i + k] += grain }
    c.putImageData(sheet, 0, 0)
    for (const [r, width, strength] of [[286, 7, 0.95], [318, 3, 0.45], [346, 2, 0.22]]) {
      c.strokeStyle = `rgba(255,255,255,${strength})`
      c.lineWidth = width
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke()
    }
    const wide = 1040, high = 800
    c.drawImage(portrait({ move: 'tiltRight', share: 0.13, calm: 1 }, wide, high), (W - wide) / 2, H - high + 78)
    return { poster: webp(portrait({ move: 'left', share: 0 }, 848, 826), 0.88), cover: webp(picture, 0.92) }
  })
  for (const [file, data] of [['public/assets/coach/portrait/poster.webp', poster], ['public/web-v1/lessons/neck-shoulder.webp', cover]]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), Buffer.from(data, 'base64'))
    console.log(file, Math.round(fs.statSync(path.join(root, file)).size / 1024), 'KB')
  }
} finally {
  await browser.close()
}
