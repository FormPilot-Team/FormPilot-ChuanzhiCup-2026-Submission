import { presenterAligned, type PresenterAsset } from './demoPresenter'
import { getRoutineProgram } from '../routines/programs'
import type { RoutineId } from '../routines/types'

/**
 * Local integration proposal v1 for #72. This is not the unavailable final
 * delivery package's asserted schema; its adapter must be aligned once received.
 * Runtime media stays outside Git and is never requested from a remote host.
 */
export const DIGITAL_HUMAN_MANIFEST_PATH = '/assets/digital-human/manifest.json'

export type DigitalHumanAssetMap = Partial<Record<RoutineId, readonly PresenterAsset[]>>

export interface DigitalHumanAssetsResult {
  assets: DigitalHumanAssetMap
  status: 'ready' | 'missing' | 'invalid' | 'unavailable'
}

type Transparency = {
  mode: 'webm-alpha' | 'split-alpha'
  alphaSide?: 'left' | 'right'
  invertAlpha?: boolean
}

type ChapterIssue = {
  chapterId: string
  severity: 'minor' | 'severe' | 'missing'
  reason: string
}

type DigitalHumanAsset = PresenterAsset & {
  presenter: 'digital-human'
  transparency: Transparency
  chapterIssues?: readonly ChapterIssue[]
}

const ROUTINES = new Set<RoutineId>(['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'])
const ASSET_FIELDS = new Set([
  'presenter', 'src', 'posterSrc', 'width', 'height', 'contentAspect',
  'durationSeconds', 'alignedTo', 'chapterStartSeconds', 'transparency', 'chapterIssues',
])

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function knownFields(value: Record<string, unknown>, fields: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => fields.has(key))
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** Restrict the proposal to literal, relative-to-origin asset paths. */
function localAssetPath(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\/assets\/digital-human\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value)) return false
  const parts = value.slice('/assets/digital-human/'.length).split('/')
  return parts.every((part) => part !== '' && part !== '.' && part !== '..')
}

function transparency(value: unknown): Transparency | null {
  if (!object(value) || !knownFields(value, new Set(['mode', 'alphaSide', 'invertAlpha']))) return null
  if (value.mode !== 'webm-alpha' && value.mode !== 'split-alpha') return null
  if (value.alphaSide !== undefined && value.alphaSide !== 'left' && value.alphaSide !== 'right') return null
  if (value.invertAlpha !== undefined && typeof value.invertAlpha !== 'boolean') return null
  if (value.mode === 'webm-alpha' && (value.alphaSide !== undefined || value.invertAlpha !== undefined)) return null
  return {
    mode: value.mode,
    ...(value.alphaSide === undefined ? {} : { alphaSide: value.alphaSide }),
    ...(value.invertAlpha === undefined ? {} : { invertAlpha: value.invertAlpha }),
  }
}

function chapterIssues(value: unknown, routineId: RoutineId): readonly ChapterIssue[] | null {
  if (!Array.isArray(value)) return null
  const program = getRoutineProgram(routineId)
  const seen = new Set<string>()
  const result: ChapterIssue[] = []
  for (const issue of value) {
    if (!object(issue) || !knownFields(issue, new Set(['chapterId', 'severity', 'reason']))) return null
    if (typeof issue.chapterId !== 'string' || !program.chapters.some((chapter) => chapter.id === issue.chapterId)) return null
    if (seen.has(issue.chapterId)) return null
    if (issue.severity !== 'minor' && issue.severity !== 'severe' && issue.severity !== 'missing') return null
    if (typeof issue.reason !== 'string' || issue.reason.trim() === '') return null
    seen.add(issue.chapterId)
    result.push({ chapterId: issue.chapterId, severity: issue.severity, reason: issue.reason.trim() })
  }
  return result
}

function asset(value: unknown, routineId: RoutineId): DigitalHumanAsset | null {
  if (!object(value) || !knownFields(value, ASSET_FIELDS) || value.presenter !== 'digital-human') return null
  if (!localAssetPath(value.src) || !localAssetPath(value.posterSrc)) return null
  if (!/\.(?:png|jpe?g|webp|avif)$/i.test(value.posterSrc)) return null
  if (!positive(value.width) || !Number.isSafeInteger(value.width) || !positive(value.height) || !Number.isSafeInteger(value.height)) return null
  if (!positive(value.contentAspect) || !positive(value.durationSeconds)) return null
  const alpha = transparency(value.transparency)
  if (!alpha) return null
  if (alpha.mode === 'webm-alpha' && !/\.webm$/i.test(value.src)) return null
  if (alpha.mode === 'split-alpha') {
    if (!/\.(?:mp4|webm)$/i.test(value.src) || value.width % 2 !== 0) return null
    const decodedAspect = value.width / 2 / value.height
    if (Math.abs(value.contentAspect - decodedAspect) > 0.001) return null
  }
  const program = getRoutineProgram(routineId)
  if (typeof value.alignedTo !== 'string' || value.alignedTo !== program.video.src) return null
  if (!Array.isArray(value.chapterStartSeconds) || value.chapterStartSeconds.length !== program.chapters.length) return null
  const durationSeconds = value.durationSeconds
  if (!value.chapterStartSeconds.every((time: unknown, index: number, times: unknown[]): time is number => (
    typeof time === 'number' && Number.isFinite(time) && time >= 0
    && (index === 0 || time > Number(times[index - 1])) && time < durationSeconds
  ))) return null
  const issues = value.chapterIssues === undefined ? undefined : chapterIssues(value.chapterIssues, routineId)
  if (issues === null) return null
  const parsed: DigitalHumanAsset = {
    presenter: 'digital-human',
    src: value.src,
    posterSrc: value.posterSrc,
    width: value.width,
    height: value.height,
    contentAspect: value.contentAspect,
    durationSeconds: value.durationSeconds,
    alignedTo: value.alignedTo,
    chapterStartSeconds: [...value.chapterStartSeconds],
    transparency: alpha,
    ...(issues === undefined ? {} : { chapterIssues: issues }),
  }
  return presenterAligned(program, parsed) ? parsed : null
}

function parseManifest(value: unknown): DigitalHumanAssetMap | null {
  if (!object(value) || !knownFields(value, new Set(['schemaVersion', 'routines'])) || value.schemaVersion !== 1 || !object(value.routines)) return null
  const result: DigitalHumanAssetMap = {}
  for (const [id, entry] of Object.entries(value.routines)) {
    if (!ROUTINES.has(id as RoutineId) || !object(entry) || !knownFields(entry, new Set(['asset']))) return null
    const parsed = asset(entry.asset, id as RoutineId)
    if (!parsed) return null
    result[id as RoutineId] = [parsed]
  }
  return result
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** Load a single local, uncached configuration; invalid packages fail atomically. */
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
  const assets = parseManifest(json)
  return assets === null ? { assets: {}, status: 'invalid' } : { assets, status: 'ready' }
}
