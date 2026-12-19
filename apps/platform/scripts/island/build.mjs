import { buildRace } from './racing.mjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const platform = resolve(import.meta.dirname, '../..')
const output = join(platform, 'public/island')
const isleward = process.env.ISLEWARD_ROOT || [resolve(platform, '../../../../Isleward'), resolve(platform, '../../../Isleward')]
  .find(dir => existsSync(join(dir, '.git')))
const games = []

function extract(revision, folder, dest, paths = []) {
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

mkdirSync(output, { recursive: true })
if (isleward) {
  handGames()
  trio()
  lion()
} else {
  console.warn('Isleward checkout unavailable, set ISLEWARD_ROOT to include the island games.')
}
buildRace()
bridge('racing')
patch(join(output, 'racing', 'index.html'), '</head>',
  '<script>if(new URLSearchParams(location.search).get("skin")==="neon"){const l=document.createElement("link");l.rel="stylesheet";l.href="./css/island-racing.css";document.head.appendChild(l);}</script></head>')
titles()
writeFileSync(join(output, 'games.json'), JSON.stringify(games))
console.log('Island games:', games.join(', '))
