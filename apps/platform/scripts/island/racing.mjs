import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { carLayers } from '../../../poseverse/js/island-car-sprites.js'
import { prepareLocalPose } from '../../../poseverse/tools/prepare-local-pose.mjs'
import { dirname, join, resolve } from 'node:path'

const platform = resolve(import.meta.dirname, '../..')
const poseverse = resolve(platform, '../poseverse')
const vendor = join(platform, 'node_modules')
const race = join(platform, 'public/island/racing')

function copy(source, dest) {
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(source, dest, {
    recursive: true, preserveTimestamps: true,
    filter(path, target) {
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
  if (!root) return files
  const missing = carLayers.filter(path => !existsSync(join(root, path)))
  if (missing.length) throw new Error('Incomplete island car layers: ' + missing.join(', '))
  for (const path of [...carLayers, 'textures/sky_city.jpg', 'env/sky_night.hdr']) {
    const source = join(root, path)
    if (!existsSync(source)) continue
    copy(source, join(race, 'neon', path))
    files.push(path)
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
  const addons = 'three/examples/jsm/'
  for (const path of ['three/build/three.module.js', 'three/LICENSE', 'lucide/dist/umd/lucide.js', 'lucide/LICENSE',
    ...['loaders/GLTFLoader.js', 'loaders/RGBELoader.js', 'geometries/RoundedBoxGeometry.js',
      'utils/BufferGeometryUtils.js'].map(p => addons + p)]) {
    copy(join(vendor, path), join(race, 'vendor', path))
  }
  const files = approvedSkin(process.env.ISLAND_NEON_ROOT)
  writeFileSync(join(race, 'neon.json'), JSON.stringify(files))
  const html = readFileSync(join(poseverse, 'index.html'), 'utf8')
    .replace('https://unpkg.com/lucide@0.468.0/', './vendor/lucide/')
    .replaceAll('https://cdn.jsdelivr.net/npm/three@0.160.0/', './vendor/three/')
  writeFileSync(join(race, 'index.html'), html)
}
