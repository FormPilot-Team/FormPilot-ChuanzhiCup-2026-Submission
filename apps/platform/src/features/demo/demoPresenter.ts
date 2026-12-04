import type { RoutineProgram } from '../routines/types'

/** One format of a local digital human, aligned to the source course time axis. */
export interface PresenterAsset {
  presenter: 'digital-human'
  src: string
  posterSrc: string
  width: number
  height: number
  contentAspect: number
  durationSeconds: number
  alignedTo: string
  chapterStartSeconds: ReadonlyArray<number>
  transparency?: { mode: 'webm-alpha' | 'stacked-alpha' | 'opaque' }
  mediaDurationToleranceSeconds?: number
}

const ALIGNMENT_TOLERANCE_SECONDS = 0.04

export function presenterAligned(program: RoutineProgram, asset: PresenterAsset): boolean {
  if (![asset.durationSeconds, asset.width, asset.height, asset.contentAspect].every((value) => Number.isFinite(value) && value > 0)) return false
  if (asset.mediaDurationToleranceSeconds !== undefined
    && (!Number.isFinite(asset.mediaDurationToleranceSeconds) || asset.mediaDurationToleranceSeconds < 0 || asset.mediaDurationToleranceSeconds > 0.1)) return false
  if (asset.alignedTo !== program.video.src) return false
  if (Math.abs(asset.durationSeconds - program.video.durationSeconds) > ALIGNMENT_TOLERANCE_SECONDS) return false
  if (asset.chapterStartSeconds.length !== program.chapters.length) return false
  return program.chapters.every((chapter, index) => Number.isFinite(asset.chapterStartSeconds[index]) && Math.abs(asset.chapterStartSeconds[index] - chapter.startSeconds) <= ALIGNMENT_TOLERANCE_SECONDS)
}
