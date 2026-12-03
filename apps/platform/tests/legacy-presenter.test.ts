import { describe, expect, it } from 'vitest'
import { resolveRoutineDemo } from '../src/features/demo/demoPresenter'
import { LEGACY_MODEL_SRC, withLegacyModel } from '../src/features/demo/legacyPresenter'
import { getRoutineProgram } from '../src/features/routines/programs'

const program = getRoutineProgram('baduanjin')
const missing = resolveRoutineDemo(program, 'digital-human')
describe('user-selected legacy rig', () => {
  it('uses the old model only after the local final catalog is absent or lacks this routine', () => {
    for (const status of ['missing', 'ready'] as const) {
      expect(withLegacyModel(program, missing, status, new Set())).toMatchObject({
        presenter: 'digital-human', renderer: 'legacy-model', src: LEGACY_MODEL_SRC,
        poseTrackSrc: program.video.poseTrackSrc,
      })
    }
    for (const status of [undefined, 'invalid', 'unavailable'] as const) {
      expect(withLegacyModel(program, missing, status, new Set())).toBe(missing)
    }
  })
  it('preserves explicit real selection, official media and chapter/error fallback', () => {
    const real = resolveRoutineDemo(program, 'real')
    expect(withLegacyModel(program, real, 'missing', new Set())).toBe(real)
    for (const fallback of ['chapter_unavailable', 'not_aligned', 'transparency_missing', 'media_error'] as const) {
      const result = { ...missing, fallback }
      expect(withLegacyModel(program, result, 'ready', new Set())).toBe(result)
    }
    const official = { ...missing, fallback: undefined, presenter: 'digital-human' as const }
    expect(withLegacyModel(program, official, 'ready', new Set())).toBe(official)
  })
  it('returns a real fallback after the legacy model fails, without a retry loop', () => {
    const failed = withLegacyModel(program, missing, 'missing', new Set([LEGACY_MODEL_SRC]))
    expect(failed).toMatchObject({ presenter: 'real', src: program.video.src, fallback: 'media_error' })
    expect(failed.renderer).toBeUndefined()
  })
})
