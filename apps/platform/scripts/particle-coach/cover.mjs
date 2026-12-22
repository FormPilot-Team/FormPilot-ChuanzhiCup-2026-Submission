// Draws the cover of the three-minute neck and shoulder lesson with the particle coach itself.
// node scripts/particle-coach/cover.mjs   (needs Microsoft Edge; writes public/web-v1/lessons/neck-shoulder.webp)
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(path.join(root, 'package.json'))
const esbuild = createRequire(require.resolve('vite'))('esbuild')
const { chromium } = require('@playwright/test')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-cover-'))

const source = `
import { createRoot } from 'react-dom/client'
import { ParticleCoach } from './src/components/particleCoach/ParticleCoach'
const pose = () => ({ turn: 24, tilt: 5, breath: 0.6 })
function Cover() {
  return (
    <div id="cover" style={{ position: 'relative', width: 720, height: 560, overflow: 'hidden', background: 'radial-gradient(circle at 50% 42%, #35508c 0%, #1b2947 48%, #0f1728 100%)' }}>
      <svg viewBox="0 0 720 560" style={{ position: 'absolute', inset: 0 }}>
        <defs><radialGradient id="g"><stop offset=".72" stopColor="#8fd3ff" stopOpacity="0" /><stop offset=".86" stopColor="#8fd3ff" stopOpacity=".35" /><stop offset="1" stopColor="#8fd3ff" stopOpacity="0" /></radialGradient>
          <linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stopColor="#fff" /><stop offset=".66" stopColor="#000" /></linearGradient><mask id="m"><rect width="720" height="560" fill="url(#f)" /></mask></defs>
        <g mask="url(#m)">
          <circle cx="360" cy="228" r="236" fill="url(#g)" />
          <circle cx="360" cy="228" r="200" fill="none" stroke="#bfe6ff" strokeOpacity=".85" strokeWidth="5" />
          <circle cx="360" cy="228" r="222" fill="none" stroke="#bfe6ff" strokeOpacity=".28" strokeWidth="2.5" />
        </g>
      </svg>
      <div style={{ position: 'absolute', inset: '6px 40px -34px' }}><ParticleCoach kind="bust" pose={pose} tone="blue" label="" className="full" /></div>
    </div>
  )
}
createRoot(document.getElementById('root')).render(<Cover />)`

try {
  const bundle = path.join(scratch, 'cover.js')
  await esbuild.build({ stdin: { contents: source, resolveDir: root, loader: 'tsx' }, bundle: true, format: 'iife', outfile: bundle, jsx: 'automatic', logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' } })
  const browser = await chromium.launch({ channel: 'msedge', args: ['--ignore-gpu-blocklist'] })
  const page = await browser.newPage({ viewport: { width: 720, height: 560 }, deviceScaleFactor: 2 })
  await page.setContent('<style>.full{width:100%;height:100%}.size-full{width:100%;height:100%;display:block}</style><body style="margin:0"><div id="root"></div>')
  await page.addScriptTag({ path: bundle })
  await page.waitForSelector('[data-ready=true]')
  await page.waitForTimeout(2600)
  const png = path.join(scratch, 'cover.png')
  await page.locator('#cover').screenshot({ path: png })
  // The browser itself turns the picture into WebP.
  const data = await page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 747 })
    canvas.getContext('2d').drawImage(image, 0, 0, 960, 747)
    return canvas.toDataURL('image/webp', 0.86).split(',')[1]
  }, fs.readFileSync(png).toString('base64'))
  const out = path.join(root, 'public/web-v1/lessons/neck-shoulder.webp')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.from(data, 'base64'))
  console.log(`${out} ${Math.round(fs.statSync(out).size / 1024)} KB`)
  await browser.close()
} finally {
  fs.rmSync(scratch, { recursive: true, force: true })
}
