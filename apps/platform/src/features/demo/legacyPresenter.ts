import type { RoutineProgram } from '../routines/types'
import type { ResolvedDemo } from './demoPresenter'
import type { DigitalHumanAssetsResult } from './digitalHumanManifest'

export const LEGACY_MODEL_SRC = '/assets/digital-human/formpilot-instructor.glb'

/** The user explicitly selected the old rigged model; it is not the missing final video delivery. */
export function withLegacyModel(
  program: RoutineProgram,
  demo: ResolvedDemo,
  catalogStatus: DigitalHumanAssetsResult['status'] | undefined,
  failedSources: ReadonlySet<string>,
): ResolvedDemo {
  if (demo.requested !== 'digital-human' || demo.fallback !== 'asset_missing'
    || catalogStatus !== 'missing' && catalogStatus !== 'ready') return demo
  if (failedSources.has(LEGACY_MODEL_SRC)) return { ...demo, fallback: 'media_error' }
  return {
    presenter: 'digital-human', requested: demo.requested, renderer: 'legacy-model',
    src: LEGACY_MODEL_SRC, poseTrackSrc: program.video.poseTrackSrc,
    posterSrc: '', width: program.video.width, height: program.video.height,
    contentAspect: program.video.contentAspect,
  }
}
