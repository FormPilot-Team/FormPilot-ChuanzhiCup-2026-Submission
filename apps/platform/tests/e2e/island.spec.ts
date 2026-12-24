import { islandAction } from '../helpers/islandAction'
import { fixtureFrame } from '../../src/features/workshop/fixture'
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'

for (const id of ['color-match', 'english-touch']) {
  test(id + ' uses local hand assets and reports the upstream summary (synthetic input)', async ({ page, request, baseURL }) => {
    test.setTimeout(90000)
    test.skip(!existsSync('public/island/' + id + '/index.html'), 'Build requires ISLEWARD_ROOT')
    const external: string[] = []
    page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== baseURL) external.push(r.url()) })
    await page.route('https://**', route => route.abort())
    for (const path of ['/island/hands/hand.task', '/island/hands/vision.mjs', '/wasm/vision_wasm_internal.wasm']) {
      const res = await request.get(path)
      expect(res.ok()).toBe(true)
      const body = await res.body()
      expect(body.byteLength).toBeGreaterThan(100000)
      expect(body.equals(readFileSync('public' + path))).toBe(true)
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

for (const id of ['apple', 'boating', 'archery']) {
  test(id + ' runs the packaged Isleward game with its synthetic source', async ({ page }) => {
    test.setTimeout(90000)
    test.skip(!existsSync('public/island/' + id + '/index.html'), 'Build requires ISLEWARD_ROOT')
    const failures: string[] = []
    page.on('pageerror', err => failures.push(err.message))
    page.on('response', r => { if (r.status() >= 400) failures.push(r.url()) })
    // Enable the upstream simulator only in this ephemeral browser context.
    await page.addInitScript(() => {
      if (window !== parent) history.replaceState(null, '', '?source=synthetic&duration=8&seed=7')
    })
    await page.goto('/games')
    await page.getByTestId('game-start-' + id).click()
    await page.getByTestId('game-launch').click()
    const game = page.frameLocator('iframe')
    await game.getByTestId('title-start').click({ timeout: 20000 })
    await game.getByText('下一步', { exact: true }).click({ timeout: 20000 })
    await game.getByText('打开摄像头', { exact: true }).click()
    await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 58000 })
    await expect(game.getByText('再玩一次', { exact: true })).toBeVisible()
    if (process.env.ISLAND_EVIDENCE) await page.screenshot({ path: process.env.ISLAND_EVIDENCE + '/03-map-' + id + '.png' })
    await game.getByText('返回游戏选择', { exact: true }).click()
    await expect(page.getByTestId('game-start-' + id)).toBeVisible()
    const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ gameId: id, durationMs: 8000 })
    expect(rows[0].score).toBeGreaterThan(0)
    expect(rows[0].stability).toBeGreaterThan(0)
    expect(failures).toEqual([])
  })
}

test('racing starts the original keyboard scene, finishes a shortened round and returns', async ({ page }) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('https://**', route => route.abort())
  await page.addInitScript(() => {
    if (window !== parent) history.replaceState(null, '', '?debugScene=1&control=keyboard')
  })
  await page.goto('/games?game=racing')
  await expect(page.getByTestId('game-dialog')).toContainText('海边赛车道')
  const skin = page.getByTestId('game-dialog').locator('select')
  await expect(skin).toHaveValue('neon')
  await skin.selectOption('original')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await game.getByTestId('title-start').click({ timeout: 20000 })
  // The island race opens on the action test; keyboard is the hidden no-camera fallback.
  await game.locator('#preflight-calibrate').click({ timeout: 20000 })
  const child = page.frames().find(f => f.url().includes('/racing/'))!
  await child.waitForFunction('window.__racingDebug?.game.running', null, { timeout: 45000 })
  expect(await child.evaluate('window.__racingDebug.game.scene.getVehicleDebugState().activeVehicleType')).toBe('glb')
  await child.evaluate('window.__racingDebug.game.totalSeconds = 2')
  await page.keyboard.down('w')
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 155000 })
  await page.keyboard.up('w')
  await page.getByTestId('game-return').click()
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  expect(rows[0]).toMatchObject({ gameId: 'racing', actionType: 'racing' })
  expect(rows[0].durationMs).toBeGreaterThanOrEqual(2000)
  expect(errors).toEqual([])
})

for (const id of ['boating', 'archery']) {
  test(id + ' uses a saved workshop action on the existing input stream', async ({ page }) => {
    test.setTimeout(90000)
    test.skip(!existsSync('public/island/' + id + '/index.html'), 'Build requires ISLEWARD_ROOT')
    await page.addInitScript(action => {
      if (window === parent) localStorage.setItem('formpilot.custom-actions:v1', JSON.stringify({ schemaVersion: 1, actions: [action] }))
      else history.replaceState(null, '', '?source=synthetic&duration=8&seed=7')
    }, islandAction)
    await page.goto('/games?game=' + id)
    await page.getByTestId('island-action').selectOption(islandAction.id)
    await page.getByTestId('game-launch').click()
    const game = page.frameLocator('iframe')
    await game.getByTestId('title-start').click({ timeout: 20000 })
    await game.getByText('下一步', { exact: true }).click()
    const child = page.frames().find(f => f.url().includes('/island/' + id))!
    await child.waitForFunction('!!window.island?.control')
    // Substitute only raw observations. Keep the workshop recognizer, native scoring and replay unchanged.
    await child.evaluate(cycle => {
      const { control } = (window as unknown as { island: { control: { update: (sample: object, options: object) => object[] } } }).island
      const update = control.update
      let tick = 0
      control.update = (_, options) => {
        const frame = cycle[tick % cycle.length]
        return update({ frameTime: tick++ * 100, imageWidth: 1280, imageHeight: 720, landmarks: frame }, options)
      }
    }, Array.from({ length: 30 }, (_, i) => fixtureFrame('cycle', i * 100)!.landmarks))
    await game.getByText('打开摄像头', { exact: true }).click()
    await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 58000 })
    if (process.env.ISLAND_EVIDENCE) await page.screenshot({ path: process.env.ISLAND_EVIDENCE + '/05-' + id + '.png' })
    const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
    expect(rows[0]).toMatchObject({ gameId: id, actionType: 'workshop' })
    expect(rows[0].score).toBeGreaterThan(0)
    await page.getByTestId('game-return').click()
  })
}

test('island skin uses 2.5D steering views and recolors only the paint on all three rivals', async ({ page }) => {
  test.setTimeout(180000)
  // Tiny pixel fixtures live only in this context, never in the distributed game.
  const layers = [
    'player_rear_center', 'player_rear_left', 'player_rear_right', 'rival_base_structure',
    'rival_body_paint_layer', 'rival_left_base', 'rival_left_paint', 'rival_right_base', 'rival_right_paint',
  ].map(name => 'vehicles/car_' + name + '.png')
  const pixels = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4
    canvas.height = 1
    const ctx = canvas.getContext('2d')!
    return [11, 12, 13, 14, 15, 16, 17, 18, 19].map((red, index) => {
      ctx.clearRect(0, 0, 4, 1)
      if ([4, 6, 8].includes(index)) {
        ctx.fillStyle = 'white'
        ctx.fillRect(1, 0, 1, 1)
        ctx.fillStyle = '#808080'
        ctx.fillRect(2, 0, 1, 1)
      } else {
        ctx.fillStyle = 'rgb(' + red + ', 20, 30)'
        ctx.fillRect(0, 0, 1, 1)
      }
      return canvas.toDataURL().split(',')[1]
    })
  })
  const vehicles: string[] = []
  page.on('request', r => {
    if (/\/models\/.*(?:racecar|car).*\.glb/i.test(r.url())) vehicles.push(r.url())
  })
  await page.route('**/racing/neon.json', route => route.fulfill({ json: layers }))
  await page.route('**/racing/neon/vehicles/*.png', route => {
    const index = layers.indexOf(route.request().url().split('/neon/')[1])
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(pixels[index], 'base64') })
  })
  await page.addInitScript(() => {
    if (window !== parent) history.replaceState(null, '', location.search + '&debugScene=1&control=keyboard')
  })
  await page.goto('/games?game=racing')
  await page.getByTestId('game-dialog').locator('select').selectOption('neon')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await game.getByTestId('title-start').click({ timeout: 20000 })
  // The island race opens on the action test; keyboard is the hidden no-camera fallback.
  await game.locator('#preflight-calibrate').click({ timeout: 30000 })
  const child = page.frames().find(frame => frame.url().includes('/racing/'))!
  await child.waitForFunction('window.__racingDebug?.game.running', null, { timeout: 60000 })
  const state = await child.evaluate<{ hidden: boolean; player: string[][]; rivals: number[][][] }>(`(() => {
    const scene = window.__racingDebug.game.scene
    const sample = sprite => [0, -0.15, 0.15, 0].map(angle => {
      sprite.userData.steer(angle)
      return [sprite.userData.view, sprite.material.map.image.src.split('/').pop()]
    })
    return {
      hidden: !scene.glbVehicleRoot.visible && !scene.fallbackVehicleRoot.visible,
      player: sample(scene.islandCar),
      rivals: scene.racingRivalCars.map(car => {
        const sprite = car.userData.lowVisual
        return [0, -0.15, 0.15].map(angle => {
          sprite.userData.steer(angle)
          return [...sprite.material.map.image.getContext('2d').getImageData(0, 0, 4, 1).data]
        })
      }),
    }
  })()`)
  expect(state.hidden).toBe(true)
  expect(state.player).toEqual(['rear', 'left', 'right', 'rear'].map((view, i) => [view, layers[i % 3].split('/')[1]]))
  expect(state.rivals).toEqual([[85, 178, 168], [238, 184, 72], [92, 148, 206]].map(paint =>
    [14, 16, 18].map(red => [
      red, 20, 30, 255, ...paint, 255, ...paint.map(channel => Math.round(channel * 128 / 255)), 255, 0, 0, 0, 0,
    ])))
  expect(vehicles).toEqual([])
  await page.getByTestId('game-return').click()
})

test('lion formation runs locally from the map and reports its native result', async ({ page, request, baseURL }) => {
  test.setTimeout(90000)
  test.skip(!existsSync('public/island/lion/index.html'), 'Build requires ISLEWARD_ROOT')
  const external: string[] = []
  const failures: string[] = []
  page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== baseURL) external.push(r.url()) })
  page.on('pageerror', err => failures.push(err.message))
  await page.route('https://**', route => route.abort())
  // Recognition ships with the platform: the same Tasks Vision bundle and lite pose model, no CDN.
  for (const [path, source] of [
    ['/island/lion/vendor/mediapipe/vision_bundle.mjs', 'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'],
    ['/island/lion/vendor/mediapipe/wasm/vision_wasm_internal.wasm', 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm'],
    ['/island/lion/models/pose_landmarker_lite.task', 'public/models/pose_landmarker_lite.task'],
  ]) {
    const res = await request.get(path)
    expect(res.ok()).toBe(true)
    expect((await res.body()).equals(readFileSync(source))).toBe(true)
  }
  const config = await (await request.get('/island/lion/src/config.js')).text()
  expect(config).not.toMatch(/https?:\/\//)
  await page.goto('/games?game=lion')
  await expect(page.getByTestId('game-dialog')).toContainText('体感狮阵')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await game.locator('#opening-skip').click({ timeout: 20000 })
  await expect(game.locator('#btnStart')).toBeVisible({ timeout: 15000 })
  const frame = page.frames().find(f => f.url().includes('/island/lion/'))!
  // Drive the game's own performance and scoring functions; only the song length is shortened.
  await frame.evaluate(`(async () => {
    const { runtime: game } = await import('./src/runtime.js')
    for (let i = 0; i < 100 && !game.ASSETS_READY; i++) await new Promise(r => setTimeout(r, 100))
    game.startPerformance()
    game.G.P.points = 400
    game.G.P.stats = { perfect: 6, good: 2, miss: 2 }
    game.finishPerf()
  })()`)
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 20000 })
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  expect(rows[0]).toMatchObject({ gameId: 'lion', actionType: 'lion-dance', accuracy: 0.8 })
  expect(rows[0].score).toBeGreaterThan(400)
  await page.getByTestId('game-return').click()
  expect(external).toEqual([])
  expect(failures).toEqual([])
})

// Both pages show their first button before their scripts have run: seconds when the package is read from a USB stick.
for (const [id, button, script] of [['wanwu', '#enter-game', 'game.js'], ['lion', '#opening-skip', 'src/main.js']] as const) {
  test(id + ': a press made while the game is still loading is kept, not lost', async ({ page }) => {
    test.skip(!existsSync('public/island/' + id + '/index.html'), 'Build requires ISLEWARD_ROOT')
    let release = () => {}
    const loaded = new Promise<void>(resolve => { release = resolve })
    await page.route('**/island/' + id + '/' + script, async route => { await loaded; await route.continue() })
    await page.goto('/games?game=' + id)
    await page.getByTestId('game-launch').click()
    const first = page.frameLocator('iframe').locator(button)
    await first.click()
    await expect(first).toBeVisible()
    release()
    await expect(first).toBeHidden({ timeout: 15000 })
  })
}

/** Every request must stay on this machine, and the page must not throw. */
function watch(page: import('@playwright/test').Page, baseURL?: string) {
  const external: string[] = []
  const failures: string[] = []
  page.on('request', r => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== baseURL) external.push(r.url()) })
  page.on('pageerror', err => failures.push(err.message))
  return () => { expect(external).toEqual([]); expect(failures).toEqual([]) }
}

test('wanwu loads local recognition, sorts ten things by touch and saves the first-try score', async ({ page, baseURL }) => {
  test.setTimeout(90000)
  test.skip(!existsSync('public/island/wanwu/index.html'), 'Build requires ISLEWARD_ROOT')
  const quiet = watch(page, baseURL)
  await page.route('**/island/hands/vision.mjs*', route => route.fulfill({ contentType: 'text/javascript', body: `
    export const FilesetResolver = { forVisionTasks: async path => path }
    const make = async (wasm, options) => {
      document.body.dataset.assets = (document.body.dataset.assets ?? '') + ' ' + wasm + ' ' + options.baseOptions.modelAssetPath
      return { detectForVideo: () => ({ landmarks: [] }), close() {} }
    }
    export const HandLandmarker = { createFromOptions: make }
    export const PoseLandmarker = { createFromOptions: make }
  ` }))
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      const stream = canvas.captureStream(5)
      canvas.getContext('2d')?.fillRect(0, 0, 100, 100)
      return stream
    }
  })
  await page.goto('/games?game=wanwu')
  await expect(page.getByTestId('game-dialog')).toContainText('万物归匣')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await game.locator('#enter-game').click()
  await expect(game.locator('body')).toHaveAttribute('data-assets', / \/wasm \/island\/hands\/hand\.task \/wasm \/models\/pose_landmarker_lite\.task/, { timeout: 10000 })
  await game.locator('#skip-camera').click()
  const frame = page.frames().find(f => f.url().includes('/island/wanwu/'))!
  // The game's own rules decide; the test only names the box each thing goes to. One thing goes wrong once.
  await frame.evaluate(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms))
    const put = async bin => {
      const item = slots.find(Boolean)
      selectItem(item.id)
      await deposit(bin === 'wrong' ? bins.find(b => b.id !== item.bin).id : item.bin)
    }
    await put(); while (tutorialActive || !canInteract()) await wait(50)
    await put('wrong')
    while (done.size < items.length) { await put(); await wait(30) }
  })()`)
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 20000 })
  await expect(game.locator('.score-grid')).toContainText('90')
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  expect(rows[0]).toMatchObject({ gameId: 'wanwu', actionType: 'sort', score: 90 })
  expect(rows[0].accuracy).toBeCloseTo(10 / 11)
  quiet()
})

test('star-defense runs on local recognition: calibration, lessons, a wave flown and shot by one hand, and the next one', async ({ page, baseURL }) => {
  test.setTimeout(150000)
  test.skip(!existsSync('public/island/star-defense/index.html'), 'Build requires ISLEWARD_ROOT')
  const quiet = watch(page, baseURL)
  await page.route('**/island/hands/vision.mjs*', route => route.fulfill({ contentType: 'text/javascript', body: `
    export const FilesetResolver = { forVisionTasks: async path => path }
    // One hand: where the palm is, and which finger is up. The game's own rules turn it into flying, firing and reloading.
    window.hand = { x: 0.5, index: false, pinky: false }
    export const HandLandmarker = { createFromOptions: async (wasm, options) => {
      document.body.dataset.assets = wasm + ' ' + options.baseOptions.modelAssetPath
      return { close() {}, detectForVideo() {
        const { x, index, pinky } = window.hand
        const hand = Array.from({ length: 21 }, () => ({ x: 1 - x, y: 0.6, z: 0 }))
        hand[0].y = 0.75; hand[9].y = hand[5].y = hand[17].y = 0.5
        hand[5].x -= 0.04; hand[17].x += 0.04
        hand[6].y = 0.42; hand[8].y = index ? 0.3 : 0.46
        hand[18].y = 0.44; hand[20].y = pinky ? 0.33 : 0.47
        return { landmarks: [hand], handednesses: [[{ score: 0.95 }]] }
      } }
    } }
  ` }))
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      const paint = canvas.getContext('2d')!
      setInterval(() => paint.fillRect(0, 0, 100, 100), 30)
      return canvas.captureStream(30)
    }
  })
  await page.goto('/games?game=star-defense')
  await expect(page.getByTestId('game-dialog')).toContainText('指尖星防')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await game.locator('#startBtn').click()
  await expect(game.locator('body')).toHaveAttribute('data-assets', '/wasm /island/hands/hand.task', { timeout: 10000 })
  const frame = page.frames().find(f => f.url().includes('/island/star-defense/'))!
  // Sweeps and shoots like a player who does not aim; follows the step on the screen until the wave is over.
  const play = `(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms))
    const lift = async (...fingers) => { for (const f of fingers) hand[f] = true; await wait(fingers.length > 1 ? 500 : 110); for (const f of fingers) hand[f] = false; await wait(110) }
    const shown = id => !document.getElementById(id).hidden
    let way = 0.035
    while (!shown('resultPanel')) {
      const step = shown('guidePanel') ? document.getElementById('guideStep').textContent : ''
      hand.x += way
      if (hand.x > 0.84 || hand.x < 0.16) way = -way
      if (step.includes('4/')) await lift('index', 'pinky')
      else if (step.includes('3/') || document.getElementById('playGuideText').textContent.includes('装填')) await lift('pinky')
      else await lift('index')
    }
  })()`
  await frame.evaluate(play)
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 20000 })
  await expect(game.locator('#resultBody')).toContainText('440 分')
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  // 30 ships, 2 rocks and a clear sky.
  expect(rows[0]).toMatchObject({ gameId: 'star-defense', actionType: 'finger-shoot', score: 440 })
  expect(rows[0].accuracy).toBeGreaterThan(0.2)
  // A lifted finger goes on without the mouse; the lessons do not come back.
  await page.waitForTimeout(1700)
  await frame.evaluate('(async () => { hand.index = true; await new Promise(r => setTimeout(r, 300)); hand.index = false })()')
  await expect(game.locator('#resultPanel')).toBeHidden()
  await expect(game.locator('#playGuide')).toBeVisible()
  await game.locator('#homeBtn').click()
  await game.locator('#startBtn').click()
  await expect(game.locator('#playGuide')).toBeVisible({ timeout: 10000 })
  await expect(game.locator('#guidePanel')).toBeHidden()
  quiet()
})

test('rhythm runs framing, warm-up and play on local recognition, and saves the result of a marching stand-in', async ({ page, baseURL }) => {
  test.setTimeout(120000)
  test.skip(!existsSync('public/island/rhythm/index.html'), 'Build requires ISLEWARD_ROOT')
  const quiet = watch(page, baseURL)
  await page.route('**/island/hands/vision.mjs*', route => route.fulfill({ contentType: 'text/javascript', body: `
    export const FilesetResolver = { forVisionTasks: async path => path }
    // Like a person: stands still, lifts the foot the screen asks for and puts it down again, then marches with the song.
    let foot = -1, step = -1
    function pose() {
      const beat = performance.now() / 750
      const playing = document.body.dataset.v2Stage === 'play'
      if (Math.floor(beat) !== step) {
        step = Math.floor(beat)
        const asked = document.querySelector('.v2-guide-copy h3')?.textContent
        foot = playing ? step % 2 : step % 2 ? -1 : ['抬起左脚', '抬起右脚'].indexOf(asked)
      }
      const points = Array.from({ length: 33 }, () => ({ x: .5, y: .3, z: 0, visibility: .99, presence: .99 }))
      const set = (i, x, y) => Object.assign(points[i], { x, y })
      const lift = [0, 1].map(side => side === foot ? Math.sin(Math.PI * (beat % 1)) * .09 : 0)
      set(11, .56, .32); set(12, .44, .32); set(23, .535, .55); set(24, .465, .55)
      for (const [side, x] of [[0, .54], [1, .46]]) {
        set(25 + side, x, .7 - lift[side] * .8); set(27 + side, x, .86 - lift[side])
        set(29 + side, x, .88 - lift[side]); set(31 + side, x + (side ? -.01 : .01), .9 - lift[side])
      }
      return points
    }
    export const PoseLandmarker = { createFromOptions: async () => ({ detectForVideo: () => ({ landmarks: [pose()] }), close() {} }) }
    export const HandLandmarker = { createFromOptions: async () => ({ detectForVideo: () => ({ landmarks: [] }), close() {} }) }
  ` }))
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
      const context = canvas.getContext('2d')!
      let frame = 0
      setInterval(() => { context.fillStyle = frame++ % 2 ? '#345' : '#346'; context.fillRect(0, 0, 640, 480) }, 33)
      return canvas.captureStream(30)
    }
  })
  await page.goto('/games?game=rhythm')
  await expect(page.getByTestId('game-dialog')).toContainText('节奏同行')
  await page.getByTestId('game-launch').click()
  const game = page.frameLocator('iframe')
  await expect(game.locator('body')).toContainText('识别只在这台电脑上进行', { timeout: 20000 })
  await game.locator('.v2-entry.step').click()
  await game.locator('#start').click()
  await expect(game.locator('body')).toHaveAttribute('data-v2-stage', 'play', { timeout: 40000 })
  await expect(game.locator('#scoreFeedback')).toContainText('连击 3', { timeout: 30000 })
  // Only the song is cut short; the settle that follows is the game's own.
  const frame = page.frames().find(f => f.url().includes('/island/rhythm/index.html'))!
  await frame.evaluate(() => { const music = document.querySelector('audio')!; music.currentTime = music.duration - 0.5 })
  await expect(page.getByTestId('game-running')).toContainText('已保存', { timeout: 20000 })
  const rows = await page.evaluate(() => JSON.parse(localStorage['formpilot.island:v1:local']))
  expect(rows[0]).toMatchObject({ gameId: 'rhythm', actionType: 'step-beat' })
  expect(rows[0].score).toBeGreaterThan(0)
  quiet()
})
