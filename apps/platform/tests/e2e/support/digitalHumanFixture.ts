import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page, Route } from '@playwright/test'
import type { PresenterAsset } from '../../../src/features/demo/demoPresenter'
import { getRoutineProgram } from '../../../src/features/routines/programs'
import type { RoutineId } from '../../../src/features/routines/types'

export const DIGITAL_FIXTURE_ROOT = '/assets/digital-human/'
export const DIGITAL_FIXTURE_ROUTINES: readonly RoutineId[] = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing']

/** Generated geometric media is a browser integration fixture, never a delivered digital human or live pose. */
export function syntheticManifest(issues: PresenterAsset['chapterIssues'] = []) {
  return {
    schemaVersion: 1,
    routines: Object.fromEntries(DIGITAL_FIXTURE_ROUTINES.map((id) => {
      const program = getRoutineProgram(id)
      return [id, { asset: {
        presenter: 'digital-human', src: `${DIGITAL_FIXTURE_ROOT}${id}-synthetic.mp4`,
        posterSrc: `${DIGITAL_FIXTURE_ROOT}synthetic.png`,
        width: 320, height: 180, contentAspect: 160 / 180,
        durationSeconds: program.video.durationSeconds,
        alignedTo: program.video.src,
        chapterStartSeconds: program.chapters.map((chapter) => chapter.startSeconds),
        transparency: { mode: 'split-alpha', alphaSide: 'right' },
        chapterIssues: id === 'baduanjin' ? issues : [],
      } }]
    })),
  }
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
    // Left = red RGB panel; right = black alpha with a white central rectangle.
    const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=red:s=160x180:r=10',
      '-f', 'lavfi', '-i', 'color=c=black:s=160x180:r=10',
      '-filter_complex', '[1:v]drawbox=x=48:y=36:w=64:h=108:color=white:t=fill[mask];[0:v][mask]hstack=inputs=2[out]',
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
  await page.route('**/assets/digital-human/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path.endsWith('/manifest.json')) {
      await route.fulfill({ json: syntheticManifest(options.issues) })
    } else if (path.endsWith('/baduanjin-synthetic.mp4')) {
      if (options.failure === 'missing-media') await route.fulfill({ status: 404 })
      else await fulfillMedia(route, options.failure === 'wrong-duration' ? media.short : media.full)
    } else {
      await route.fulfill({ status: 404 })
    }
  })
  return requests
}
