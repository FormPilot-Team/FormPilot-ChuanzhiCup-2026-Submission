import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { carLayers } from '../../../poseverse/js/island-car-sprites.js'
import { prepareLocalPose } from '../../../poseverse/tools/prepare-local-pose.mjs'
import { dirname, join, resolve } from 'node:path'

const platform = resolve(import.meta.dirname, '../..')
const poseverse = resolve(platform, '../poseverse')
const vendor = join(platform, 'node_modules')
const race = join(platform, 'public/island/racing')
const skin = join(poseverse, 'assets/racing/island')

function copy(source, dest) {
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(source, dest, {
    recursive: true, preserveTimestamps: true,
    filter(path, target) {
      if (path === skin) return false // Pack the manifest entries once, under neon/.
      const from = statSync(path)
      if (from.isDirectory() || !existsSync(target)) return true
      const to = statSync(target)
      return from.size !== to.size || Math.abs(from.mtimeMs - to.mtimeMs) > 1
    },
  })
}

// Never enable the skin for a partial car set or a multi-view concept sheet.
function approvedSkin(root) {
  const files = []
  const missing = carLayers.filter(path => !existsSync(join(root, path)))
  if (missing.length) throw new Error('Incomplete island car layers: ' + missing.join(', '))
  const manifest = JSON.parse(readFileSync(join(root, 'racing_assets_manifest.json'), 'utf8'))
  for (const entry of manifest.completed_assets) {
    const path = entry.path
    if (!/^(vehicles|track|env|ui|props)\/[a-z0-9_]+\.(png|webp)$/.test(path)) throw new Error('Invalid racing asset ' + path)
    const source = join(root, path)
    if (!existsSync(source)) throw new Error('Missing racing asset ' + path)
    copy(source, join(race, 'neon', path))
    files.push(path)
  }
  if (manifest.status !== 'complete' || !carLayers.every(path => files.includes(path))) {
    throw new Error('Incomplete island racing manifest')
  }
  return files
}

export function buildRace() {
  for (const path of ['js', 'css', 'assets/racing', 'assets/mediapipe/tasks-vision', 'assets/models/hand_landmarker_full.task',
    'assets/models/action-demo', 'assets/models/licenses', 'assets/pbr/polyhaven/concrete',
    'assets/pbr/polyhaven/corrugated_iron_03', 'assets/pbr/polyhaven/LICENSES.md',
    'assets/img/poseverse-robot-v3.png', 'assets/img/metaverse-island-hero-v2.png',
    'assets/img/metaverse-island-rest-v1.png', 'assets/img/metaverse-island-tired-v1.png']) {
    const source = join(poseverse, path)
    if (existsSync(source)) copy(source, join(race, path))
  }
  prepareLocalPose(race)
  // Keep Hand Landmarker on the same non-reporting local Tasks Vision bundle and paired WASM.
  const vision = join(vendor, '@mediapipe/tasks-vision')
  copy(join(vision, 'vision_bundle.mjs'), join(race, 'js/vendor/mediapipe/tasks-vision/vision_bundle.mjs'))
  for (const variant of ['vision_wasm_internal', 'vision_wasm_nosimd_internal', 'vision_wasm_module_internal']) {
    for (const ext of ['js', 'wasm']) {
      const wasmPath = 'wasm/' + variant + '.' + ext
      copy(join(vision, wasmPath), join(race, 'assets/mediapipe/tasks-vision/' + wasmPath))
    }
  }
  const addons = 'three/examples/jsm/'
  for (const path of ['three/build/three.module.js', 'three/LICENSE', 'lucide/dist/umd/lucide.js', 'lucide/LICENSE',
    ...['loaders/GLTFLoader.js', 'loaders/RGBELoader.js', 'geometries/RoundedBoxGeometry.js',
      'utils/BufferGeometryUtils.js'].map(p => addons + p)]) {
    copy(join(vendor, path), join(race, 'vendor', path))
  }
  const files = approvedSkin(skin)
  writeFileSync(join(race, 'neon.json'), JSON.stringify(files))
  const html = readFileSync(join(poseverse, 'index.html'), 'utf8')
    .replaceAll('城市赛车', '海边赛车道')
    .replace('https://unpkg.com/lucide@0.468.0/', './vendor/lucide/')
    .replaceAll('https://cdn.jsdelivr.net/npm/three@0.160.0/', './vendor/three/')
    // Until the action test is up, show only a plain background in the skin's colour: never the PoseVerse
    // dashboard that the page marks as its default screen. The preflight reveals the page; 8 s is a fallback.
    .replace('<head>', '<head>\n  <style>html.island-boot,html.island-boot body{background:#fff1cf}' +
      'html.island-boot.skin-original,html.island-boot.skin-original body{background:#050816}' +
      'html.island-boot #app{visibility:hidden}</style>\n' +
      '  <script>{const h=document.documentElement;h.classList.add("island-boot");' +
      'if(new URLSearchParams(location.search).get("skin")!=="neon")h.classList.add("skin-original");' +
      'setTimeout(()=>h.classList.remove("island-boot"),8000)}</script>')
  writeFileSync(join(race, 'index.html'), html)
}
