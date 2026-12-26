import { buildRace } from './racing.mjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'

const platform = resolve(import.meta.dirname, '../..')
const output = join(platform, 'public/island')
/** The games' sources travel with this repository; ISLEWARD_ROOT builds from the team's games repository instead. */
const bundled = resolve(platform, '../island-games')
const isleward = process.env.ISLEWARD_ROOT
const games = []

function extract(revision, folder, dest, paths) {
  if (!isleward) {
    for (const path of paths) {
      const source = join(bundled, basename(dest), path)
      if (existsSync(source)) cpSync(source, join(dest, path), { recursive: true })
    }
    return
  }
  const archive = execFileSync('git', ['-C', isleward, 'archive', '--format=tar', revision + ':' + folder, ...paths],
    { maxBuffer: 512 * 1024 * 1024 })
  mkdirSync(dest, { recursive: true })
  execFileSync('tar', ['-xf', '-', '-C', dest], { input: archive })
}

// Fail visibly if the pinned upstream no longer matches an integration hook.
function patch(path, before, after) {
  const source = readFileSync(path, 'utf8')
  if (source.split(before).length !== 2) throw new Error('Expected one hook in ' + path + ': ' + before)
  writeFileSync(path, source.replace(before, () => after))
}

/** Replaces everything from one marker up to, not including, the next one. */
function patchBetween(path, from, to, after) {
  const source = readFileSync(path, 'utf8')
  const start = source.indexOf(from)
  const end = source.indexOf(to, start)
  if (start < 0 || end < 0 || source.indexOf(from, start + 1) >= 0) throw new Error('Expected one passage in ' + path + ': ' + from)
  writeFileSync(path, source.slice(0, start) + after + source.slice(end))
}

function bridge(id) {
  patch(join(output, id, 'index.html'), '<head>', '<head><script src="/island-bridge.js"></script>')
  games.push(id)
}

function handGames() {
  const revision = '0d7f601da5d11fa16a07cd0a55cd2168b38c6144'
  const hands = join(output, 'hands')
  mkdirSync(hands, { recursive: true })
  copyFileSync(join(platform, '../poseverse/assets/models/hand_landmarker_full.task'), join(hands, 'hand.task'))
  copyFileSync(join(platform, 'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'), join(hands, 'vision.mjs'))
  copyFileSync(join(import.meta.dirname, 'hands.js'), join(hands, 'hands.js'))
  for (const id of ['color-match', 'english-touch']) {
    const dest = join(output, id)
    const color = id === 'color-match'
    extract(revision, 'h5/games/' + id, dest, ['src', 'index.html', 'LICENSES', 'THIRD_PARTY.md', ...color ? [] : ['FLITE-COPYRIGHT.txt']])
    const game = join(dest, 'src/game.js')
    const camera = join(dest, 'src/camera.js')
    patch(color ? game : camera, 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/', '/island/hands/')
    patch(camera, '，请保持联网', '（本机）')
    patch(camera, color ? '请检查网络和 CDN 连接后重试。' : '请检查网络和识别组件连接。', '请检查本地手部模型和识别组件。')
    if (color) {
      patch(camera, '请检查网络，手部识别组件加载失败', '本地手部识别组件加载失败')
      patch(join(dest, 'src/modes.js'), 'results.length = 0;', 'results.length = 0; window.island?.begin();')
      patch(join(dest, 'src/stats.js'), 'if (final && !revisit) saved = record(st);',
        'if (final && !revisit) { saved = record(st); window.island?.finish({score:st.score,accuracy:results.length ? st.good/results.length : null}); }')
    } else {
      patch(game, 'mouse = simulation;', 'mouse = simulation; window.island?.begin();')
      patch(game, 'recordSession(score, accuracy, mean);',
        'recordSession(score, accuracy, mean); window.island?.finish({score,accuracy:n/s.rows.length});')
    }
    bridge(id)
  }
}

function trio() {
  const revision = '2f6694a77b88a443c4a7481cefc2b021e5f3de96'
  for (const [id, dir] of Object.entries({ apple: 'apple-orchard', boating: 'rowing', archery: 'festival-archery' })) {
    const dest = join(output, id)
    const base = '/island/' + id
    extract(revision, 'deliverables/island-game-trio/' + dir + '/运行文件', dest,
      ['index.html', 'assets', 'art', 'models', 'wasm'])
    if (!isleward) {
      mkdirSync(join(dest, 'models'), { recursive: true })
      copyFileSync(join(platform, 'public/models/pose_landmarker_lite.task'), join(dest, 'models/pose_landmarker_lite.task'))
      for (const kind of ['', '_module', '_nosimd']) {
        const wasm = 'wasm/vision_wasm' + kind + '_internal.wasm'
        copyFileSync(join(platform, 'public', wasm), join(dest, wasm))
      }
    }
    const page = join(dest, 'index.html')
    const main = join(dest, 'assets/index-D4Rz1gGZ.js')
    writeFileSync(page, readFileSync(page, 'utf8').replaceAll('"/assets/', '"./assets/'))
    patch(main, '"/assets/', '"' + base + '/assets/')
    patch(main, '"/models/', '"' + base + '/models/')
    patch(main, '"/wasm"', '"' + base + '/wasm"')
    if (id === 'apple') patch(main, 'http://127.0.0.1:18967/art/orchard.js', '../art/orchard.js')
    // The package normally opens its own hub. Keep the native intro, calibration, game, result and replay.
    patch(main, 'W.useState(he.game)', 'W.useState(window.island?.launch.gameId ?? he.game)')
    patch(main, 'onHub:()=>l(null)', 'onHub:()=>window.island ? window.island.back() : l(null)')
    if (id !== 'apple') {
      const detector = id === 'boating' ? 'strokes' : 'draw'
      const getter = id === 'boating' ? 'strokeState' : 'drawState'
      const native = 'this.' + detector
      // Keep calibration, tracking-loss pauses and the native game's scoring. Only substitute bound input events.
      patch(main, native + '.update(r)', '(window.island?.launch.binding ? (window.island.control?.update(l,' +
        native + '.options) ?? []) : ' + native + '.update(r))')
      patch(main, getter + '(){return ' + native + '.state()}', getter + '(){const state=' + native +
        '.state();return window.island?.control?.display(state) ?? state}')
      patch(main, 'setDetectionActive(l){', 'setDetectionActive(l){if(!l)window.island?.control?.reset();')
    }
    patch(main, 'this.round.start(l)', 'window.island?.begin(),this.round.start(l)')
    patch(main, 'this.emit({type:"end",result:l})',
      'window.island?.finish({score:l.score,durationMs:l.activeMs,accuracy:l.successRate,stability:l.motionQuality,' +
      'islandItems:l.gameId==="apple"?{apple:l.completed}:l.gameId==="boating"?{lantern:l.completed}:undefined}),' +
      'this.emit({type:"end",result:l})')
    copyFileSync(join(import.meta.dirname, 'trio-skin.css'), join(dest, 'trio-skin.css'))
    patch(page, '</head>', '<link rel="stylesheet" href="./trio-skin.css"></head>')
    bridge(id)
  }
}

function titles() {
  const root = join(import.meta.dirname, 'titles')
  const css = join(root, 'title.css')
  for (const id of ['apple', 'boating', 'archery', 'racing']) {
    const src = join(root, id)
    if (!existsSync(src)) continue
    const dest = join(output, id, 'title')
    mkdirSync(dest, { recursive: true })
    copyFileSync(css, join(dest, 'title.css'))
    for (const file of ['index.html', 'bg.webp']) {
      if (existsSync(join(src, file))) copyFileSync(join(src, file), join(dest, file))
    }
  }
}

// 体感狮阵 (Isleward #77). Native ES modules with its own opening, tutorial, stage select and result.
function lion() {
  const revision = '83e7c109857b9e9e96f9ef30e41735bd47cadabd'
  const id = 'lion'
  const dest = join(output, id)
  extract(revision, 'h5/games/lion-formation', dest, ['index.html', 'opening.css', 'src', 'assets', 'LICENSES', 'THIRD_PARTY.md'])
  // Recognition stays on this machine: the platform's own Tasks Vision bundle, its paired WASM and the lite pose model.
  const vision = join(platform, 'node_modules/@mediapipe/tasks-vision')
  const runtime = join(dest, 'vendor/mediapipe')
  mkdirSync(join(runtime, 'wasm'), { recursive: true })
  copyFileSync(join(vision, 'vision_bundle.mjs'), join(runtime, 'vision_bundle.mjs'))
  for (const variant of ['vision_wasm_internal', 'vision_wasm_nosimd_internal', 'vision_wasm_module_internal']) {
    for (const ext of ['js', 'wasm']) {
      const source = join(vision, 'wasm', variant + '.' + ext)
      if (existsSync(source)) copyFileSync(source, join(runtime, 'wasm', variant + '.' + ext))
    }
  }
  mkdirSync(join(dest, 'models'), { recursive: true })
  copyFileSync(join(platform, 'public/models/pose_landmarker_lite.task'), join(dest, 'models/pose_landmarker_lite.task'))
  const config = join(dest, 'src/config.js')
  patch(config, "'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + $game.MP_VER", "new URL('vendor/mediapipe', location.href).href")
  patch(config, "'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'",
    "'models/pose_landmarker_lite.task'")
  patch(join(dest, 'src/camera.js'), "'https://unpkg.com/@mediapipe/tasks-vision@' + $game.MP_VER", '$game.MP_LOCAL_BASE')
  patch(join(dest, 'src/ui.js'), '；首次连接可能需要下载识别组件', '；识别组件已在本机')
  patch(join(dest, 'src/flow.js'), "$game.setFlow('PERFORMANCE');", "window.island?.begin(); $game.setFlow('PERFORMANCE');")
  patch(join(dest, 'src/scoring.js'), 'P.grade = g;', 'P.grade = g; window.island?.finish({ score: P.score, accuracy: P.rate });')
  bridge(id)
}

// 万物归匣 (Isleward #80). Two scenes of ten things to sort by hand; a camera or a finger both work.
function wanwu() {
  const id = 'wanwu'
  const dest = join(output, id)
  extract('de7ce43ae14284e094c518823057292f82abb374', 'h5/games/wanwu', dest,
    ['index.html', 'style.css', 'content.js', 'hand-motion.js', 'camera.js', 'game.js', 'licenses', 'THIRD_PARTY.md',
      'assets/audio', 'assets/tools', 'assets/wardrobe', 'assets/wardrobe-bg.png', 'assets/workshop-bg.png'])
  const camera = join(dest, 'camera.js')
  // Its own order is a local mirror first, then the internet. Here there is one source: the files of this site.
  patch(camera, '"./vendor/mediapipe/tasks-vision@1.2.2"', '"/wasm"')
  patch(camera, '"https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2"', '""')
  patch(camera, '"https://storage.googleapis.com/mediapipe-models"', '""')
  patch(camera, 'of candidates)', 'of candidates.slice(0, 1))')
  patch(camera, 'import(`${candidate.root}/+esm`)', 'import("/island/hands/vision.mjs")')
  patch(camera, 'forVisionTasks(candidate.wasm)', 'forVisionTasks(candidate.root)')
  patch(camera, '`${localRoot}/models/hand_landmarker.task`', '"/island/hands/hand.task"')
  patch(camera, '`${localRoot}/models/pose_landmarker_lite.task`', '"/models/pose_landmarker_lite.task"')
  patch(camera, '正在加载识别模型（本地镜像优先，在线回退）…', '正在准备手部识别…')
  patch(camera, 'Pose + Hand Landmarker 已就绪', '手部识别已就绪')
  // The game counts no points of its own: ten for every thing that went into the right box at the first try.
  const game = join(dest, 'game.js')
  patch(game, 'let sceneKey = "workshop",', 'const missed = new Set();\nlet misses = 0;\nlet sceneKey = "workshop",')
  patch(game, 'if (item.bin !== bin) {', 'if (item.bin !== bin) {\n    if (!tutorialActive) { missed.add(item.id); misses++; }')
  for (const round of ['function startMission() {', 'function restartRound() {']) {
    patch(game, round, round + '\n  missed.clear();\n  misses = 0;\n  window.island?.begin();')
  }
  patch(game, 'function settlement() {', 'function settlement() {\n  const score = 10 * (items.length - missed.size);\n' +
    '  window.island?.finish({ score, accuracy: items.length / (items.length + misses) });')
  patch(game, '<b>3</b><span>分类类别</span>', '<b>${score}</b><span>得分</span>')
  copyFileSync(join(import.meta.dirname, 'wanwu-skin.css'), join(dest, 'wanwu-skin.css'))
  patch(join(dest, 'index.html'), '</head>', '<link rel="stylesheet" href="wanwu-skin.css" /><link rel="prefetch" as="image" href="assets/wardrobe-bg.png" /></head>')
  bridge(id)
}

// 节奏同行 (Isleward #76). Steps or hands on the beat, with its own framing check, warm-up, play and result.
function rhythm() {
  const revision = '8d0bb52dc9307b97af699601db4fde316ea3ee26'
  const folder = 'h5/games/rhythm-companions'
  const id = 'rhythm'
  const dest = join(output, id)
  const unused = /^(tests|evidence)\/|^audio\/minzheng-|^build-delivery|^serve-rhythm|\.bat$|\.gitignore$|^(README|TESTING|MOVES|MOBILE-STEP-FIX|REAL-DEVICE-TEST-VIDEOS)\.md$/
  // Its 35 songs come under a separate music agreement and are not in this repository (apps/island-games/README.md).
  if (!isleward && !existsSync(join(bundled, id, 'audio/level-1.mp3'))) {
    console.warn('节奏同行：没有找到乐曲（apps/island-games/rhythm/audio），这次构建不包含这款游戏。')
    return
  }
  const files = (isleward
    ? execFileSync('git', ['-C', isleward, '-c', 'core.quotepath=off', 'ls-tree', '-r', '--name-only', revision + ':' + folder], { encoding: 'utf8' }).split('\n')
    : readdirSync(join(bundled, id), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
      .map(entry => relative(join(bundled, id), join(entry.parentPath, entry.name)).replaceAll('\\', '/')))
    .filter(file => file && !unused.test(file))
  extract(revision, folder, dest, files)
  const vision = join(dest, 'vision-runtime.js')
  patch(vision, "'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35'", "''")
  patch(vision, "'https://storage.googleapis.com/mediapipe-models/'", "''")
  patch(vision, "new URL('./vision/', document.baseURI)", "new URL('/wasm/', document.baseURI)")
  patch(vision, "dir + 'vision_bundle.js'", "'/island/hands/vision.mjs'")
  patch(vision, "dir + kind + '.bin'", "(kind === 'hand' ? '/island/hands/hand.task' : '/models/pose_landmarker_lite.task')")
  patch(vision, 'for (const remote of [false, true])', 'for (const remote of [false])')
  patch(vision, 'if (signal?.aborted || remote) throw error;\n      onFallback?.();', 'throw error;')
  patch(join(dest, 'v2-flow.js'), '需要摄像头；首次加载识别模型时请保持联网', '需要摄像头，识别只在这台电脑上进行')
  patch(join(dest, 'hand-camera.js'), '请检查网络或游戏文件，点击', '请点击')
  const game = join(dest, 'game.js')
  patch(game, '请检查网络或游戏文件，点击', '请点击')
  patch(game, '  started = true;\n  paused = true;', '  started = true;\n  window.island?.begin();\n  paused = true;')
  patch(game, '  resultOpen = true;\n  document.dispatchEvent',
    '  resultOpen = true;\n  window.island?.finish({ score, durationMs: elapsedMs, accuracy: lastResult.completion / 100 });\n  document.dispatchEvent')
  copyFileSync(join(import.meta.dirname, 'rhythm-skin.css'), join(dest, 'rhythm-skin.css'))
  patch(join(dest, 'index.html'), '<link rel="stylesheet" href="./island.css" />',
    '<link rel="stylesheet" href="./island.css" /><link rel="stylesheet" href="./rhythm-skin.css" />')
  bridge(id)
}

// 指尖星防 (Isleward #56). One hand flies and shoots; calibration, six short lessons, waves and result are the game's own.
function starDefense() {
  const id = 'star-defense'
  const dest = join(output, id)
  extract('740f375596f34694d189a407423b203660bfbb81', 'h5/games/finger-star-defense', dest, ['index.html', 'js', 'assets', 'THIRD_PARTY.md'])
  copyFileSync(join(import.meta.dirname, 'star-defense-island.js'), join(dest, 'js/island.js'))
  copyFileSync(join(import.meta.dirname, 'star-defense-skin.css'), join(dest, 'skin.css'))
  patch(join(dest, 'index.html'), '</head>', '<link rel="stylesheet" href="./skin.css"></head>')
  const main = join(dest, 'js/main.js')
  writeFileSync(main, readFileSync(main, 'utf8').replaceAll('\r\n', '\n'))
  patch(main, 'import { CONFIG } from "./config.js";',
    'import { CONFIG } from "./config.js";\nimport { accuracyOf, drawHud, fit, inRelay, pointsOf, shipAt, sky, taught } from "./island.js";')
  // One size of everything in every window.
  patchBetween(main, '    W = window.innerWidth;', '    canvas.style.width', '    ({ W, H } = fit(canvas));\n')
  patchBetween(main, '    const halfW = CONFIG.SHIP_HALF_W;', '    const sy = H * CONFIG.SHIP_Y_RATIO;', '    const sx = shipAt(gameState.shipX, W);\n')
  patchBetween(main, '    const hudX = Math.max(8', '    // 暂停状态改由',
    '    drawHud(ctx, { left: world.entities.length, wave: run.wave, level: difficultyLabel(run.wave), run, lives: resources.lives });\n')
  patch(main, 'ctx.drawImage(bg, 0, 0, W, H);', 'sky(ctx, bg, W, H);')
  // The start button says that it is working; an error is not hidden behind the menu.
  patch(main, '    mainMenu.hidden = true;\n    shopPanel.hidden = true;', '    startBtn.disabled = true;\n    startBtn.textContent = "正在准备摄像头…";\n    shopPanel.hidden = true;')
  patch(main, '        starting = false;\n', '        starting = false;\n        startBtn.disabled = false;\n        startBtn.textContent = CONFIG.TEXT_START_GAME;\n')
  patch(main, 'function showFatal(e) {', 'function showFatal(e) {\n    mainMenu.hidden = true;')
  patch(main, 'function exitGame() {', 'function exitGame() {\n    if (window.island) { window.island.back(); return; }')
  // The lessons are for the first time; the pause panel offers them again.
  patch(main, 'function enterTutorial() {', 'function enterTutorial() {\n    if (taught()) { finishGuide(); return; }')
  patch(main, 'function finishGuide() {', 'function finishGuide() {\n    taught(true);')
  patch(main, '    resetGuide();                  //', '    taught(false);\n    resetGuide();                  //')
  patchBetween(main, '            guideStatusText = "移动幅度：', '            if (moved >=', '            guideStatusText = "再移大一点";\n')
  // One wave is one round for the map. Points: ten a ship, twenty a rock, a hundred for a clear sky.
  for (const round of ['function restartRound() {', 'function advanceWave() {']) patch(main, round, round + '\n    resources.ammo = CONFIG.INITIAL_AMMO;\n    window.island?.begin();')
  patch(main, 'function handleBattleEvents(events) {\n    for (const evt of events) {',
    'function handleBattleEvents(events) {\n    for (const evt of events) {\n        if (/^(enemyKilled|rock)/.test(evt.type)) run.hits = (run.hits || 0) + 1;\n        if (evt.type === "rockKilled") run.rocks = (run.rocks || 0) + 1;')
  patch(main, 'saveResources(resources);\n                    spawnBullet(', 'run.shots = (run.shots || 0) + 1;\n                    spawnBullet(')
  patch(main, '    resultAt = now;\n    overlay = "result";',
    '    resultInfo.score = pointsOf(run, world.status);\n    resultInfo.accuracy = accuracyOf(run);\n' +
    '    window.island?.finish({ score: resultInfo.score, accuracy: resultInfo.accuracy });\n    resultAt = now;\n    overlay = "result";')
  patchBetween(main, '    const parts = [CONFIG.TEXT_WAVE', '    // “再来一局”',
    '    resultBody.textContent = resultInfo.score + " 分\\n第 " + resultInfo.wave + " 波   击落 " + resultInfo.kills + "   命中 " + Math.round(resultInfo.accuracy * 100) + "%";\n\n')
  patch(main, 'resultAction.textContent = CONFIG.TEXT_PLAY_AGAIN;', 'resultAction.textContent = win ? "下一波" : "再来一次";')
  patchBetween(main, '    const remainMs =', '}\n\nfunction finishResult()', '    resultCountdown.textContent = inRelay() ? "" : "抬起食指，" + (win ? "进入下一波" : "再来一次");\n')
  // The player stands two metres away: a lifted finger goes on, no walk to the mouse. In a relay the page says who is next.
  patch(main, '        } else {\n            eventQueue.length = 0;\n        }',
    '        } else {\n            const goOn = resultInfo && !inRelay() && now - resultAt > 1500 && eventQueue.some(evt => evt.type === "fire");\n' +
    '            eventQueue.length = 0;\n            if (goOn) finishResult();\n        }')
  patch(main, '    const symbol = "#gesture-" + mode;',
    '    if (!hand.valid) text = CONFIG.TEXT_HAND_LOST;\n    else if (run.reloading) { mode = "reload"; text = CONFIG.PLAY_GUIDE_RELOAD; }\n' +
    '    else if (run.quotaLeft <= 0) { mode = "reload"; text = "打完了，抬起小指装填"; }\n    const symbol = "#gesture-" + mode;')
  bridge(id)
}

mkdirSync(output, { recursive: true })
handGames()
trio()
lion()
wanwu()
rhythm()
starDefense()
buildRace()
bridge('racing')
patch(join(output, 'racing', 'index.html'), '</head>',
  '<script>if(new URLSearchParams(location.search).get("skin")==="neon"){const l=document.createElement("link");l.rel="stylesheet";l.href="./css/island-racing.css";document.head.appendChild(l);}</script></head>')
titles()
writeFileSync(join(output, 'games.json'), JSON.stringify(games))
console.log('Island games:', games.join(', '))
