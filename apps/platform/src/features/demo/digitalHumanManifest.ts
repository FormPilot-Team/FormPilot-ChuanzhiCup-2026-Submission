import { getRoutineProgram } from '../routines/programs'
import type { RoutineId } from '../routines/types'
import { detectCoachMode, type CoachMode } from './digitalHuman/coachMode'
import type { PresenterAsset } from './demoPresenter'

/** The tracked dh-1.0.0 manifest from #75; its large media stay outside Git. */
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

function issueReason(routine: Record<string, unknown>, chapterId: string): string {
  const chapters = Array.isArray(routine.chapterTimeline) ? routine.chapterTimeline.filter(object) : []
  const chapter = chapters.find((item) => item.id === chapterId)
  const knownIssues = Array.isArray(routine.knownIssues) ? routine.knownIssues.filter(object) : []
  const severe = chapter && knownIssues.find((item) => item.severity === 'major'
    && finite(item.start) && finite(item.end) && item.start < Number(chapter.end) && item.end > Number(chapter.start))
  if (severe) return `#75 标注本章有严重动作问题：${severe.title}`
  const gaps = object(routine.coverage) && Array.isArray(routine.coverage.gaps) ? routine.coverage.gaps : []
  const gap = chapter && gaps.find((item: unknown) => Array.isArray(item) && finite(item[0]) && finite(item[1])
    && item[0] < Number(chapter.end) && item[1] > Number(chapter.start)) as [number, number] | undefined
  if (gap) return `#75 标注本章有缺少数字人画面的时段（${gap[0]}–${gap[1]} 秒）`
  return '#75 标注本章数字人画面暂不可用'
}

function routineAsset(raw: unknown, id: RoutineId, stage: { canvasWidth: number; canvasHeight: number }, mode: CoachMode): PresenterAsset | null {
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

  const selected = mode === 'webm' ? web : mode === 'packed' ? packed : opaque
  const transparency: NonNullable<PresenterAsset['transparency']> = mode === 'webm'
    ? { mode: 'webm-alpha' }
    : mode === 'packed' ? { mode: 'stacked-alpha' } : { mode: 'opaque' }
  const chapterIssues = raw.fallbackPlan.chapterIds.map((chapterId: string) => ({
    chapterId,
    severity: 'severe' as const,
    reason: issueReason(raw, chapterId),
  }))
  const fallbackRanges = [
    ...raw.fallbackPlan.ranges.map((range: { start: number; end: number; reason: string }) => ({
      startSeconds: range.start,
      endSeconds: range.end,
      reason: `#75 ${range.reason}`,
    })),
    ...raw.coverage.gaps.map(([start, end]: [number, number]) => ({
      startSeconds: start,
      endSeconds: end,
      reason: `#75 该时段没有数字人画面：${start}–${end} 秒，暂不显示示范画面`,
    })),
  ]

  return {
    presenter: 'digital-human',
    src: selected.src,
    posterSrc: raw.poster.src,
    width: selected.width,
    height: selected.height,
    contentAspect,
    durationSeconds: program.video.durationSeconds,
    alignedTo: program.video.src,
    chapterStartSeconds: program.chapters.map((chapter) => chapter.startSeconds),
    transparency,
    mediaDurationToleranceSeconds: 0.05,
    chapterIssues,
    fallbackRanges,
  }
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
    const asset = routineAsset(entry, id, raw.stage as { canvasWidth: number; canvasHeight: number }, mode)
    if (!asset) return null
    result[id] = [asset]
  }
  return expected.size === Object.keys(result).length ? result : null
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** Fetch the local-only #75 manifest. Failure keeps the existing local fallback behavior. */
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
