import { getRoutineProgram } from '../routines/programs'
import type { RoutineId } from '../routines/types'
import { detectCoachMode, type CoachMode } from './digitalHuman/coachMode'
import type { PresenterAsset } from './demoPresenter'

/** The tracked manifest of the digital-human films; the films themselves are too large for Git and stay outside. */
export const DIGITAL_HUMAN_MANIFEST_PATH = '/assets/routines/digital-human/digital-human-manifest.json'

export type DigitalHumanAssetMap = Partial<Record<RoutineId, readonly PresenterAsset[]>>

export interface DigitalHumanAssetsResult {
  assets: DigitalHumanAssetMap
  status: 'ready' | 'missing' | 'invalid' | 'unavailable'
}

const ROUTINES: readonly RoutineId[] = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing']
const MEDIA_ROOT = '/assets/routines/digital-human'
const SHA256 = /^[a-f0-9]{64}$/i

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validLocalPath(value: unknown, id: RoutineId, expectedName: string): value is string {
  return typeof value === 'string'
    && value === `${MEDIA_ROOT}/${id}/${expectedName}`
    && !value.includes('..') && !value.includes('%') && !value.includes('?') && !value.includes('#')
}

interface MediaFile {
  src: string
  bytes: number
  sha256: string
  width: number
  height: number
  durationSeconds: number
  mime: string
}

function mediaFile(value: unknown, id: RoutineId, name: string, mimePrefix: string): MediaFile | null {
  if (!object(value) || !validLocalPath(value.src, id, name) || !positiveInteger(value.bytes)
    || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)
    || !positiveInteger(value.width) || !positiveInteger(value.height)
    || !finite(value.durationSeconds) || value.durationSeconds <= 0
    || typeof value.mime !== 'string' || !value.mime.startsWith(mimePrefix)) return null
  return {
    src: value.src,
    bytes: value.bytes,
    sha256: value.sha256.toLowerCase(),
    width: value.width,
    height: value.height,
    durationSeconds: value.durationSeconds,
    mime: value.mime,
  }
}

function routineAssets(raw: unknown, id: RoutineId, stage: { canvasWidth: number; canvasHeight: number }, mode: CoachMode): PresenterAsset[] | null {
  if (!object(raw)) return null
  const program = getRoutineProgram(id)
  if (raw.routineId !== id || raw.timeline !== 'reference' || raw.alignedTo !== program.video.src
    || !finite(raw.duration) || Math.abs(raw.duration - program.video.durationSeconds) > 0.001
    || raw.width !== stage.canvasWidth || raw.height !== stage.canvasHeight
    || !Array.isArray(raw.chapterTimeline) || raw.chapterTimeline.length !== program.chapters.length
    || !Array.isArray(raw.chapterStartSeconds) || raw.chapterStartSeconds.length !== program.chapters.length
    || !object(raw.transparentVideo) || !object(raw.transparentVideo.web)
    || !object(raw.packedAlphaVideo) || !object(raw.fallbackVideo)
    || !object(raw.poster) || !object(raw.coverage) || !Array.isArray(raw.coverage.gaps)
    || !Array.isArray(raw.knownIssues) || !object(raw.fallbackPlan)
    || !Array.isArray(raw.fallbackPlan.chapterIds) || !Array.isArray(raw.fallbackPlan.ranges)) return null

  for (const [index, chapter] of program.chapters.entries()) {
    const mapped = raw.chapterTimeline[index]
    const start = raw.chapterStartSeconds[index]
    if (!object(mapped) || mapped.id !== chapter.id || !finite(mapped.start) || !finite(mapped.end)
      || Math.abs(mapped.start - chapter.startSeconds) > 0.001
      || Math.abs(mapped.end - chapter.endSeconds) > 0.001
      || !finite(start) || Math.abs(start - chapter.startSeconds) > 0.001) return null
  }

  const web = mediaFile(raw.transparentVideo.web, id, `${id}_dh_alpha_web.webm`, 'video/webm')
  const packed = mediaFile(raw.packedAlphaVideo, id, `${id}_dh_packed_alpha.mp4`, 'video/mp4')
  const opaque = mediaFile(raw.fallbackVideo, id, `${id}_dh_fallback.mp4`, 'video/mp4')
  if (!web || !packed || !opaque) return null
  const contentAspect = stage.canvasWidth / stage.canvasHeight
  if (Math.abs(web.width / web.height - contentAspect) > 0.001
    || Math.abs(opaque.width / opaque.height - contentAspect) > 0.001
    || Math.abs(packed.width / (packed.height / 2) - contentAspect) > 0.001
    || [web, packed, opaque].some((file) => Math.abs(file.durationSeconds - program.video.durationSeconds) > 0.05)) return null

  if (typeof raw.poster.src !== 'string' || !validLocalPath(raw.poster.src, id, `${id}_dh_poster.png`)
    || typeof raw.poster.sha256 !== 'string' || !SHA256.test(raw.poster.sha256)) return null

  const validChapterIds = new Set(program.chapters.map((chapter) => chapter.id))
  if (raw.fallbackPlan.chapterIds.some((chapterId: unknown) => typeof chapterId !== 'string' || !validChapterIds.has(chapterId as string))) return null
  if (raw.fallbackPlan.ranges.some((range: unknown) => !object(range) || !finite(range.start) || !finite(range.end)
    || range.start < 0 || range.end <= range.start || range.end > program.video.durationSeconds
    || typeof range.reason !== 'string' || !range.reason.trim())) return null
  if (raw.coverage.gaps.some((gap: unknown) => !Array.isArray(gap) || gap.length !== 2
    || !finite(gap[0]) || !finite(gap[1]) || gap[0] < 0 || gap[1] <= gap[0] || gap[1] > program.video.durationSeconds)) return null

  const variants = [
    { file: web, mode: 'webm-alpha' },
    { file: packed, mode: 'stacked-alpha' },
    { file: opaque, mode: 'opaque' },
  ] as const
  const start = mode === 'webm' ? 0 : mode === 'packed' ? 1 : 2
  const posterSrc = raw.poster.src
  return variants.slice(start).map(({ file, mode: transparencyMode }) => ({
    presenter: 'digital-human',
    src: file.src,
    posterSrc,
    width: file.width,
    height: file.height,
    contentAspect,
    durationSeconds: program.video.durationSeconds,
    alignedTo: program.video.src,
    chapterStartSeconds: program.chapters.map((chapter) => chapter.startSeconds),
    transparency: { mode: transparencyMode },
    mediaDurationToleranceSeconds: 0.08,
  }))
}

/** Parse the tracked #75 manifest as an all-or-nothing, same-origin local asset set. */
export function parseDigitalHumanAssets(raw: unknown, mode: CoachMode = detectCoachMode()): DigitalHumanAssetMap | null {
  if (!object(raw) || raw.schema !== 'formpilot-digital-human-manifest/1'
    || raw.status !== 'development-integration' || typeof raw.licence !== 'string'
    || !raw.licence.includes('媒体文件不随仓库提供') || raw.mediaRoot !== MEDIA_ROOT
    || !object(raw.stage) || raw.stage.canvasWidth !== 1200 || raw.stage.canvasHeight !== 1080
    || raw.stage.bodyHeight !== 720 || raw.stage.floorY !== 1000 || !Array.isArray(raw.routines)) return null

  const expected = new Set(ROUTINES)
  const result: DigitalHumanAssetMap = {}
  for (const entry of raw.routines) {
    if (!object(entry) || typeof entry.routineId !== 'string' || !expected.has(entry.routineId as RoutineId)
      || result[entry.routineId as RoutineId]) return null
    const id = entry.routineId as RoutineId
    const variants = routineAssets(entry, id, raw.stage as { canvasWidth: number; canvasHeight: number }, mode)
    if (!variants) return null
    result[id] = variants
  }
  return expected.size === Object.keys(result).length ? result : null
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** Fetch the local-only #75 manifest. */
export async function loadDigitalHumanAssets(signal?: AbortSignal): Promise<DigitalHumanAssetsResult> {
  abortIfNeeded(signal)
  let response: Response
  try {
    response = await fetch(DIGITAL_HUMAN_MANIFEST_PATH, {
      signal,
      cache: 'no-store',
      redirect: 'error',
      mode: 'same-origin',
      credentials: 'omit',
    })
  } catch (error) {
    abortIfNeeded(signal)
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return { assets: {}, status: 'unavailable' }
  }
  abortIfNeeded(signal)
  if (response.status === 404) return { assets: {}, status: 'missing' }
  if (!response.ok) return { assets: {}, status: 'unavailable' }
  let json: unknown
  try {
    json = await response.json()
  } catch (error) {
    abortIfNeeded(signal)
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return { assets: {}, status: 'invalid' }
  }
  abortIfNeeded(signal)
  const assets = parseDigitalHumanAssets(json)
  return assets === null ? { assets: {}, status: 'invalid' } : { assets, status: 'ready' }
}
