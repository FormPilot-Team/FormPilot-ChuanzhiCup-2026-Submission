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
    ...(program.id === 'taijiquan' ? { worldTrackSrc: '/assets/digital-human/taijiquan-world.json' } : {}),
    posterSrc: '', width: program.video.width, height: program.video.height,
    contentAspect: program.video.contentAspect,
  }
}

/** Fill an interval with no #75 avatar frames using the local rigged model and the aligned pose track. */
export function withLegacyModelForCoverageGap(
  program: RoutineProgram,
  demo: ResolvedDemo,
  catalogStatus: DigitalHumanAssetsResult['status'] | undefined,
  failedSources: ReadonlySet<string>,
): ResolvedDemo {
  if (demo.requested !== 'digital-human' || demo.fallback !== 'chapter_unavailable'
    || !demo.fallbackDetail || !/无数字人|没有数字人画面|素材缺失/.test(demo.fallbackDetail)
    || catalogStatus !== 'ready') return demo
  if (failedSources.has(LEGACY_MODEL_SRC)) return { ...demo, fallback: 'media_error' }
  return {
    presenter: 'digital-human',
    requested: demo.requested,
    renderer: 'legacy-model',
    src: LEGACY_MODEL_SRC,
    poseTrackSrc: program.video.poseTrackSrc,
    ...(program.id === 'taijiquan' ? { worldTrackSrc: '/assets/digital-human/taijiquan-world.json' } : {}),
    posterSrc: '',
    width: program.video.width,
    height: program.video.height,
    contentAspect: program.video.contentAspect,
    fallbackDetail: demo.fallbackDetail,
  }
}
