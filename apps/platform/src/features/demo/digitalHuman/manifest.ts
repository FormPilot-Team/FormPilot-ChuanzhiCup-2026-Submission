import type { RoutineId } from '../../routines/types'
import type { PresenterAsset } from '../demoPresenter'

/**
 * Digital-human (数字人) coach media for the four routines — development-integration assets dh-1.0.0.
 *
 * The media are transparent re-renders of the delivered digital-human videos, cut out of their studio background,
 * normalised to one stage canvas and RETIMED onto the original standard-video timeline: duration and chapter starts
 * equal `programs.ts`, so the scoring reference (`*-standard.pose.json`) and all training logic stay unchanged.
 *
 * The media files are NOT in git (465 MB, soundtrack not published): they are listed in assets-manifest/platform.json
 * and restored from the asset pack with scripts/submission/restore_media.py. Only this manifest is tracked:
 * public/assets/routines/digital-human/digital-human-manifest.json.
 */

export const DIGITAL_HUMAN_MANIFEST_URL = '/assets/routines/digital-human/digital-human-manifest.json'
export const DIGITAL_HUMAN_MANIFEST_SCHEMA = 'formpilot-digital-human-manifest/1'

export interface DigitalHumanMediaFile {
  src: string
  bytes: number
  sha256: string
  width: number
  height: number
  durationSeconds: number
  mime?: string
}

export interface DigitalHumanChapter {
  id: string
  kind: 'opening' | 'form' | 'closing'
  label: string
  name: string
  start: number
  end: number
  cue: string
}

export type DigitalHumanIssueSeverity = 'major' | 'moderate' | 'minor' | 'info'

export interface DigitalHumanKnownIssue {
  start: number
  end: number
  severity: DigitalHumanIssueSeverity
  status: string
  type: string
  title: string
  description: string
  recommendation?: string
  action?: string
  evidence: string[]
}

export interface DigitalHumanFallbackRange {
  start: number
  end: number
  reason: string
  kind: string
}

export interface DigitalHumanRoutine {
  routineId: RoutineId
  title: string
  assetVersion: string
  /** 'reference': aligned to the standard video's timeline (`alignedTo`). */
  timeline: 'reference'
  alignedTo: string
  duration: number
  /** Stage canvas the picture is drawn on (1200 x 1080 for every routine). */
  width: number
  height: number
  fps: number
  transparentVideo: { web: DigitalHumanMediaFile }
  packedAlphaVideo: DigitalHumanMediaFile & { layout: string }
  fallbackVideo: DigitalHumanMediaFile & { background: string }
  poster: { src: string; sha256: string }
  chapterTimeline: DigitalHumanChapter[]
  chapterStartSeconds: number[]
  coverage: { coveredSeconds: number; gaps: Array<[number, number]>; note: string }
  knownIssues: DigitalHumanKnownIssue[]
  /** Chapters / ranges that should play the real-person video instead (major issues and missing material). */
  fallbackPlan: { rule: string; chapterIds: string[]; ranges: DigitalHumanFallbackRange[] }
  integrityHash: string
}

export interface DigitalHumanStage {
  canvasWidth: number
  canvasHeight: number
  /** Standing height (head top to sole) in canvas pixels. */
  bodyHeight: number
  /** Sole line in canvas pixels from the top: place the media by this line, never re-centre per frame. */
  floorY: number
}

export interface DigitalHumanManifest {
  schema: string
  assetVersion: string
  status: 'development-integration'
  statusNote: string
  licence: string
  mediaRoot: string
  stage: DigitalHumanStage
  routines: DigitalHumanRoutine[]
  /** Ready-made entries for demoPresenter's ROUTINE_PRESENTER_ASSETS (they point at the opaque fallback MP4). */
  demoPresenterAssets: Partial<Record<RoutineId, PresenterAsset>>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Shape check of the tracked manifest; returns undefined for anything that is not a dh manifest. */
export function parseDigitalHumanManifest(raw: unknown): DigitalHumanManifest | undefined {
  if (!isObject(raw) || raw.schema !== DIGITAL_HUMAN_MANIFEST_SCHEMA || !Array.isArray(raw.routines) || !isObject(raw.stage)) return undefined
  const valid = raw.routines.every((r) => isObject(r)
    && typeof r.routineId === 'string'
    && Number.isFinite(r.duration)
    && isObject(r.transparentVideo) && isObject(r.transparentVideo.web)
    && isObject(r.packedAlphaVideo) && isObject(r.fallbackVideo)
    && Array.isArray(r.chapterTimeline) && isObject(r.coverage) && isObject(r.fallbackPlan))
  return valid ? (raw as unknown as DigitalHumanManifest) : undefined
}

let manifestRequest: Promise<DigitalHumanManifest | undefined> | undefined

/** Loads and caches the manifest; any failure resolves to undefined (callers keep the real-person video). */
export function loadDigitalHumanManifest(fetcher: typeof fetch = fetch, url = DIGITAL_HUMAN_MANIFEST_URL): Promise<DigitalHumanManifest | undefined> {
  manifestRequest ??= fetcher(url)
    .then((response) => (response.ok ? response.json() : undefined))
    .then(parseDigitalHumanManifest)
    .catch(() => undefined)
  const pending = manifestRequest
  void pending.then((value) => { if (!value && manifestRequest === pending) manifestRequest = undefined })
  return pending
}

export function digitalHumanRoutine(manifest: DigitalHumanManifest, id: RoutineId): DigitalHumanRoutine | undefined {
  return manifest.routines.find((routine) => routine.routineId === id)
}

/** True when the digital human has no picture at time t (the media is fully transparent there). */
export function inCoverageGap(routine: DigitalHumanRoutine, t: number): boolean {
  return routine.coverage.gaps.some(([start, end]) => t >= start && t < end)
}

/** True when t falls in a range of the fallback plan (major issue or missing material). */
export function inFallbackRange(routine: DigitalHumanRoutine, t: number): boolean {
  return routine.fallbackPlan.ranges.some((range) => t >= range.start && t < range.end)
}

/** True when the whole chapter is configured to play the real-person video. */
export function chapterFallsBack(routine: DigitalHumanRoutine, chapterId: string): boolean {
  return routine.fallbackPlan.chapterIds.includes(chapterId)
}

/** Issues that overlap [start, end), most severe first. */
export function issuesBetween(routine: DigitalHumanRoutine, start: number, end: number): DigitalHumanKnownIssue[] {
  const order: Record<DigitalHumanIssueSeverity, number> = { major: 0, moderate: 1, minor: 2, info: 3 }
  return routine.knownIssues
    .filter((issue) => issue.start < end && issue.end > start)
    .sort((a, b) => order[a.severity] - order[b.severity] || a.start - b.start)
}
