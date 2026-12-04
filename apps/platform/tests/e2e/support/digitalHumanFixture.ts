import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page, Route } from '@playwright/test'
import type { PresenterAsset } from '../../../src/features/demo/demoPresenter'
import { getRoutineProgram } from '../../../src/features/routines/programs'
import type { RoutineId } from '../../../src/features/routines/types'

export const DIGITAL_FIXTURE_ROOT = '/assets/routines/digital-human/'
export const DIGITAL_FIXTURE_ROUTINES: readonly RoutineId[] = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing']

interface FixtureChapter { id: string; start: number; end: number }
interface FixtureRoutine {
  routineId: string
  packedAlphaVideo: { src: string; width: number; height: number; durationSeconds: number }
  chapterTimeline: FixtureChapter[]
  knownIssues: Array<{ start: number; end: number; severity: string; title: string; description: string; evidence: string[] }>
  fallbackPlan: { chapterIds: string[]; ranges: Array<{ start: number; end: number; reason: string; kind: string }> }
}

/** Generated geometric media is a browser integration fixture, never a delivered digital human or live pose. */
export function syntheticManifest(issues: PresenterAsset['chapterIssues'] = []) {
  const value = JSON.parse(readFileSync('public/assets/routines/digital-human/digital-human-manifest.json', 'utf8')) as {
    routines: FixtureRoutine[]
  }
  const routine = value.routines.find((entry) => entry.routineId === 'baduanjin')!
  routine.packedAlphaVideo.src = `${DIGITAL_FIXTURE_ROOT}baduanjin/baduanjin_dh_packed_alpha.mp4`
  routine.packedAlphaVideo.width = 160
  routine.packedAlphaVideo.height = 288
  routine.packedAlphaVideo.durationSeconds = getRoutineProgram('baduanjin').video.durationSeconds
  routine.fallbackPlan.chapterIds = issues.filter((issue) => issue.severity !== 'minor').map((issue) => issue.chapterId)
  routine.fallbackPlan.ranges = []
  routine.knownIssues = [
    ...routine.knownIssues.filter((issue: { severity: string }) => issue.severity !== 'major'),
    ...issues.filter((issue) => issue.severity !== 'minor').map((issue) => {
      const chapter = routine.chapterTimeline.find((entry: { id: string }) => entry.id === issue.chapterId)
      if (!chapter) throw new Error(`Synthetic issue refers to unknown chapter ${issue.chapterId}`)
      return { start: chapter.start, end: chapter.end, severity: 'major', title: issue.reason, description: issue.reason, evidence: [] }
    }),
  ]
  return value
}

export interface SyntheticDigitalMedia {
  full: Buffer
  short: Buffer
  dispose: () => void
}

export function makeSyntheticDigitalMedia(ffmpeg: string): SyntheticDigitalMedia {
  const directory = mkdtempSync(join(tmpdir(), 'formpilot-digital-human-test-'))
  const encode = (name: string, duration: number) => {
    const file = join(directory, name)
    // Top = premultiplied red RGB; bottom = greyscale alpha with a white central rectangle.
    const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=red:s=160x144:r=10',
      '-f', 'lavfi', '-i', 'color=c=black:s=160x144:r=10',
      '-filter_complex', '[1:v]drawbox=x=48:y=30:w=64:h=84:color=white:t=fill[mask];[0:v][mask]vstack=inputs=2[out]',
      '-map', '[out]', '-t', String(duration), '-c:v', 'libx264', '-preset', 'ultrafast',
      '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file],
    { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    if (result.status !== 0) throw new Error(`Synthetic media encoding failed: ${result.error?.message ?? result.stderr}`)
    return readFileSync(file)
  }
  try {
    return { full: encode('synthetic-full.mp4', getRoutineProgram('baduanjin').video.durationSeconds), short: encode('synthetic-short.mp4', 5), dispose: () => rmSync(directory, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

async function fulfillMedia(route: Route, body: Buffer): Promise<void> {
  const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/)
  if (!range) { await route.fulfill({ status: 200, contentType: 'video/mp4', body, headers: { 'accept-ranges': 'bytes' } }); return }
  const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
  if (start >= body.length) { await route.fulfill({ status: 416, headers: { 'content-range': `bytes */${body.length}` } }); return }
  await route.fulfill({ status: 206, contentType: 'video/mp4', body: body.subarray(start, end + 1), headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${body.length}` } })
}

export async function installSyntheticDigitalMedia(page: Page, media: SyntheticDigitalMedia, options: { issues?: PresenterAsset['chapterIssues']; failure?: 'missing-media' | 'wrong-duration' } = {}): Promise<string[]> {
  const requests: string[] = []
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
    const nativeCanPlayType = HTMLMediaElement.prototype.canPlayType
    HTMLMediaElement.prototype.canPlayType = function canPlayType(type: string) {
      if (type.includes('avc1.640020')) return 'probably'
      return nativeCanPlayType.call(this, type)
    }
  })
  await page.route('**/assets/routines/digital-human/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path.endsWith('/digital-human-manifest.json')) {
      await route.fulfill({ json: syntheticManifest(options.issues) })
    } else if (path.endsWith('/baduanjin_dh_packed_alpha.mp4')) {
      if (options.failure === 'missing-media') await route.fulfill({ status: 404 })
      else await fulfillMedia(route, options.failure === 'wrong-duration' ? media.short : media.full)
    } else {
      await route.fulfill({ status: 404 })
    }
  })
  return requests
}
