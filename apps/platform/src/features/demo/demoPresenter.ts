import type { RoutineId, RoutineProgram } from '../routines/types'

/**
 * DemoStage presenter configuration (Web V1.1, C5).
 *
 * The standard demonstration can be shown by the real-person video (current), a future AI digital human, or the
 * project's cartoon coach. Only the picture changes: the scoring reference (`program.video.poseTrackSrc`, extracted
 * from the real-person video), the chapter times, playback, pause and seek stay exactly as they are. An alternative
 * presenter is used only when its asset is delivered AND aligned to the original timeline; otherwise the stage falls
 * back to the real-person video and says why (in data attributes, never as fake content).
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
    mode: 'webm-alpha' | 'split-alpha'
    alphaSide?: 'left' | 'right'
    invertAlpha?: boolean
  }
  /** Supplied by the approved delivery's anomaly list; minor issues remain playable. */
  chapterIssues?: ReadonlyArray<{
    chapterId: string
    severity: 'minor' | 'severe' | 'missing'
    reason: string
  }>
}

/**
 * Legacy static registry, kept empty until authorized assets are delivered. The Web now loads the local
 * /assets/digital-human/manifest.json lazily; no placeholders are bundled in place of the delivery.
 */
export const ROUTINE_PRESENTER_ASSETS: Readonly<Partial<Record<RoutineId, ReadonlyArray<PresenterAsset>>>> = Object.freeze({})

/** One frame at 25 fps: the alignment tolerance from the C5 asset spec (≤ 1 frame). */
export const ALIGNMENT_TOLERANCE_SECONDS = 0.04

export type PresenterFallbackReason = 'asset_missing' | 'not_aligned' | 'transparency_missing' | 'chapter_unavailable' | 'media_error'

export const PRESENTER_FALLBACK_TEXT: Readonly<Record<PresenterFallbackReason, string>> = Object.freeze({
  asset_missing: '本套功法的数字人素材尚未提供，当前使用真人示范。',
  not_aligned: '数字人示范与课程时间不一致，已使用真人示范。',
  transparency_missing: '数字人素材未配置透明展示方式，已使用真人示范。',
  chapter_unavailable: '本章数字人示范暂不可用，已使用真人示范。',
  media_error: '数字人示范暂时无法播放，已使用真人示范。',
})

export interface ResolvedDemo {
  presenter: DemoPresenter
  requested: DemoPresenter
  /** Old rigged-model preview is explicitly separate from delivered transparent videos. */
  renderer?: 'legacy-model'
  poseTrackSrc?: string
  fallback?: PresenterFallbackReason
  src: string
  posterSrc: string
  width: number
  height: number
  contentAspect: number
  transparency?: PresenterAsset['transparency']
  fallbackDetail?: string
}

export function presenterAligned(program: RoutineProgram, asset: PresenterAsset): boolean {
  if (![asset.durationSeconds, asset.width, asset.height, asset.contentAspect].every((value) => Number.isFinite(value) && value > 0)) return false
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
  if (issue) return { ...real, fallback: 'chapter_unavailable', fallbackDetail: issue.reason }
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
  }
}

function isPresenter(value: unknown): value is DemoPresenter {
  return value === 'real' || value === 'digital-human' || value === 'cartoon'
}

/**
 * The configured presenter: `VITE_DEMO_PRESENTER` at build time; in DEV only, `?presenter=` for checking the fallback.
 */
export function configuredPresenter(
  env: { DEV?: boolean; VITE_DEMO_PRESENTER?: string } = import.meta.env as { DEV?: boolean; VITE_DEMO_PRESENTER?: string },
  search = typeof window === 'undefined' ? '' : window.location.search,
): DemoPresenter {
  if (env.DEV) {
    const fromQuery = new URLSearchParams(search).get('presenter')
    if (isPresenter(fromQuery)) return fromQuery
  }
  return isPresenter(env.VITE_DEMO_PRESENTER) ? env.VITE_DEMO_PRESENTER : 'digital-human'
}
