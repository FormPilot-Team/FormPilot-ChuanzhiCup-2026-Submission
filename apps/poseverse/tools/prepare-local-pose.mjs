import { copyFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Keep the body detector on the platform's local, non-reporting Tasks Vision distribution.
// Always pair the JS bundle with the exact WASM files from the same dependency.
export function prepareLocalPose(destination) {
  const platform = resolve(import.meta.dirname, '../../platform')
  const vision = join(platform, 'node_modules/@mediapipe/tasks-vision')
  const assets = join(destination, 'assets')
  const runtime = join(assets, 'mediapipe/body')
  mkdirSync(join(assets, 'models'), { recursive: true })
  mkdirSync(join(runtime, 'wasm'), { recursive: true })
  const model = 'pose_landmarker_lite.task'
  copyFileSync(join(platform, 'public/models', model), join(assets, 'models', model))
  copyFileSync(join(vision, 'vision_bundle.mjs'), join(runtime, 'vision_bundle.mjs'))
  for (const variant of ['vision_wasm_internal', 'vision_wasm_nosimd_internal', 'vision_wasm_module_internal']) {
    for (const ext of ['js', 'wasm']) {
      const path = 'wasm/' + variant + '.' + ext
      copyFileSync(join(vision, path), join(runtime, path))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepareLocalPose(resolve(import.meta.dirname, '..'))
}
