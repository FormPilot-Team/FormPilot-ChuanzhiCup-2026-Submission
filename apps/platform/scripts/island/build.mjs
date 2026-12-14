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
    bridge(id)
  }
}

mkdirSync(output, { recursive: true })
if (isleward) {
  handGames()
  trio()
} else {
  console.warn('Isleward checkout unavailable, set ISLEWARD_ROOT to include the island games.')
}
buildRace()
bridge('racing')
writeFileSync(join(output, 'games.json'), JSON.stringify(games))
console.log('Island games:', games.join(', '))
