import type { RoutineId, RoutineProgram } from '../routines/types'

/**
 * The routine stage is digital-human only. The original instructor video remains a hidden synchronized clock for
 * scoring and timing; it is not exposed as a visual fallback when the avatar is unavailable.
 */

export type DemoPresenter = 'real' | 'digital-human' | 'cartoon'

export const DEMO_PRESENTER_LABEL: Readonly<Record<DemoPresenter, string>> = Object.freeze({
  real: '真人',
  'digital-human': '数字人',
  cartoon: '卡通',
})

/** A delivered alternative demonstration for one routine. */
export interface PresenterAsset {
  presenter: Exclude<DemoPresenter, 'real'>
  src: string
  posterSrc: string
  width: number
  height: number
  contentAspect: number
  durationSeconds: number
  /** The real-person video this asset was produced against; must equal the program's own video. */
  alignedTo: string
  /** Chapter start times measured in the delivered asset, in the program's chapter order. */
  chapterStartSeconds: ReadonlyArray<number>
  /** A transparent delivered picture; never infer transparency from a filename. */
  transparency?: {
    mode: 'webm-alpha' | 'split-alpha' | 'stacked-alpha' | 'opaque'
    alphaSide?: 'left' | 'right'
    invertAlpha?: boolean
  }
  /** Small container/audio framing differences are allowed only when the delivery explicitly records them. */
  mediaDurationToleranceSeconds?: number
  /** Exact reference-timeline intervals that must use the real instructor video. */
  fallbackRanges?: ReadonlyArray<{ startSeconds: number; endSeconds: number; reason: string }>
  /** Supplied by the approved delivery's anomaly list; minor issues remain playable. */
  chapterIssues?: ReadonlyArray<{
    chapterId: string
    severity: 'minor' | 'severe' | 'missing'
    reason: string
  }>
}

/** Legacy static registry retained for resolver compatibility; #75 supplies assets through its local manifest. */
export const ROUTINE_PRESENTER_ASSETS: Readonly<Partial<Record<RoutineId, ReadonlyArray<PresenterAsset>>>> = Object.freeze({})

/** One frame at 25 fps: the alignment tolerance from the C5 asset spec (≤ 1 frame). */
export const ALIGNMENT_TOLERANCE_SECONDS = 0.04

export type PresenterFallbackReason = 'asset_missing' | 'not_aligned' | 'transparency_missing' | 'chapter_unavailable' | 'media_error'

export const PRESENTER_FALLBACK_TEXT: Readonly<Record<PresenterFallbackReason, string>> = Object.freeze({
  asset_missing: '本套功法的数字人素材尚未提供。',
  not_aligned: '数字人示范与课程时间不一致。',
  transparency_missing: '数字人素材未配置透明展示方式。',
  chapter_unavailable: '本章数字人示范暂不可用。',
  media_error: '数字人示范暂时无法播放。',
})

export interface ResolvedDemo {
  presenter: DemoPresenter
  requested: DemoPresenter
  /** Old rigged-model preview retained for historical tests; no longer selected by the routine UI. */
  renderer?: 'legacy-model'
  poseTrackSrc?: string
  worldTrackSrc?: string
  fallback?: PresenterFallbackReason
  src: string
  posterSrc: string
  width: number
  height: number
  contentAspect: number
  transparency?: PresenterAsset['transparency']
  mediaDurationToleranceSeconds?: number
  fallbackDetail?: string
}

export function presenterAligned(program: RoutineProgram, asset: PresenterAsset): boolean {
  if (![asset.durationSeconds, asset.width, asset.height, asset.contentAspect].every((value) => Number.isFinite(value) && value > 0)) return false
  if (asset.mediaDurationToleranceSeconds !== undefined
    && (!Number.isFinite(asset.mediaDurationToleranceSeconds) || asset.mediaDurationToleranceSeconds < 0 || asset.mediaDurationToleranceSeconds > 0.1)) return false
  if (asset.alignedTo !== program.video.src) return false
  if (Math.abs(asset.durationSeconds - program.video.durationSeconds) > ALIGNMENT_TOLERANCE_SECONDS) return false
  if (asset.chapterStartSeconds.length !== program.chapters.length) return false
  return program.chapters.every((chapter, index) => Number.isFinite(asset.chapterStartSeconds[index]) && Math.abs(asset.chapterStartSeconds[index] - chapter.startSeconds) <= ALIGNMENT_TOLERANCE_SECONDS)
}

export function resolveRoutineDemo(
  program: RoutineProgram,
  requested: DemoPresenter,
  assets: Readonly<Partial<Record<RoutineId, ReadonlyArray<PresenterAsset>>>> = ROUTINE_PRESENTER_ASSETS,
  chapterId?: string,
  failedSources: ReadonlySet<string> = new Set(),
  stageTimeSeconds?: number,
  allowFlaggedPreview = false,
): ResolvedDemo {
  const real: ResolvedDemo = {
    presenter: 'real',
    requested,
    src: program.video.src,
    posterSrc: program.video.posterSrc,
    width: program.video.width,
    height: program.video.height,
    contentAspect: program.video.contentAspect,
  }
  if (requested === 'real') return real
  const asset = assets[program.id]?.find((item) => item.presenter === requested)
  if (!asset) return { ...real, fallback: 'asset_missing' }
  if (!presenterAligned(program, asset)) return { ...real, fallback: 'not_aligned' }
  if (requested === 'digital-human' && !asset.transparency) return { ...real, fallback: 'transparency_missing' }
  const issue = asset.chapterIssues?.find((item) => item.chapterId === chapterId && item.severity !== 'minor')
  const range = Number.isFinite(stageTimeSeconds)
    ? asset.fallbackRanges?.find((item) => stageTimeSeconds! >= item.startSeconds && stageTimeSeconds! < item.endSeconds)
    : undefined
  const missingPictureReason = [issue?.reason, range?.reason].find((reason) => reason && /无数字人|没有数字人画面|素材缺失/.test(reason))
  if (missingPictureReason) return { ...real, fallback: 'chapter_unavailable', fallbackDetail: missingPictureReason }
  const previewWarning = issue?.reason ?? range?.reason
  if (previewWarning && !allowFlaggedPreview) return { ...real, fallback: 'chapter_unavailable', fallbackDetail: previewWarning }
  if (failedSources.has(asset.src)) return { ...real, fallback: 'media_error' }
  return {
    presenter: asset.presenter,
    requested,
    src: asset.src,
    posterSrc: asset.posterSrc,
    width: asset.width,
    height: asset.height,
    contentAspect: asset.contentAspect,
    transparency: asset.transparency,
    mediaDurationToleranceSeconds: asset.mediaDurationToleranceSeconds,
  }
}

/** The routine product UI always requests the #75 digital-human assets. */
export function configuredPresenter(
  _env: { DEV?: boolean; VITE_DEMO_PRESENTER?: string } = import.meta.env as { DEV?: boolean; VITE_DEMO_PRESENTER?: string },
  _search = typeof window === 'undefined' ? '' : window.location.search,
): DemoPresenter {
  void _env
  void _search
  return 'digital-human'
}
