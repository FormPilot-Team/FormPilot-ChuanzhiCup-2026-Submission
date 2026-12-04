import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Page, Route } from '@playwright/test'

const ROOT = '/assets/routines/digital-human/'
const DURATION = 728.3
export const digitalMediaRoute = '**/assets/routines/digital-human/**'

export function makeSyntheticDigitalMedia(ffmpeg: string, output: string) {
  mkdirSync(output, { recursive: true })
  const directory = mkdtempSync(join(output, 'alpha-fixture-'))
  const files: string[] = []
  const encode = (name: string, duration: number, packed: boolean) => {
    const path = join(directory, name)
    files.push(path)
    const inputs = ['-f', 'lavfi', '-i', 'color=c=red:s=160x144:r=10']
    if (packed) {
      inputs.push('-f', 'lavfi', '-i', 'color=c=black:s=160x144:r=10')
      inputs.push('-filter_complex', '[1:v]drawbox=x=48:y=30:w=64:h=84:color=white:t=fill[mask];[0:v][mask]vstack=inputs=2[out]', '-map', '[out]')
    }
    const result = spawnSync(ffmpeg, ['-v', 'error', '-nostdin', ...inputs, '-t', String(duration),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 })
    if (result.status !== 0) throw new Error('Fixture encoding failed: ' + (result.error?.message ?? result.stderr))
    return readFileSync(path)
  }
  const dispose = () => {
    files.forEach((path) => rmSync(path, { force: true }))
    rmdirSync(directory)
  }
  try {
    return { packed: encode('packed.mp4', DURATION, true), short: encode('short.mp4', 5, true), opaque: encode('opaque.mp4', DURATION, false), dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

async function serveMedia(route: Route, body: Buffer) {
  const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/)
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
  const headers: Record<string, string> = { 'accept-ranges': 'bytes' }
  if (start >= body.length) {
    await route.fulfill({ status: 416, headers: { 'content-range': 'bytes */' + body.length } })
    return
  }
  if (range) headers['content-range'] = 'bytes ' + start + '-' + end + '/' + body.length
  await route.fulfill({ status: range ? 206 : 200, contentType: 'video/mp4', body: body.subarray(start, end + 1), headers })
}

type Fault = 'missing' | 'short' | 'hang' | 'ok'
export async function installSyntheticDigitalMedia(
  page: Page, media: ReturnType<typeof makeSyntheticDigitalMedia>,
  faults: { native?: boolean; packed?: Fault; opaque?: 'missing' | 'ok'; packedFirst?: boolean } = {},
) {
  const value = JSON.parse(readFileSync('public' + ROOT + 'digital-human-manifest.json', 'utf8'))
  const routine = value.routines.find((entry: { routineId: string }) => entry.routineId === 'baduanjin')
  Object.assign(routine.packedAlphaVideo, { width: 160, height: 288 })
  Object.assign(routine.fallbackVideo, { width: 160, height: 144 })
  if (faults.packedFirst) await page.addInitScript(() => {
    const canPlayType = HTMLMediaElement.prototype.canPlayType
    HTMLMediaElement.prototype.canPlayType = function supports(type) {
      if (type.startsWith('video/webm')) return ''
      return canPlayType.call(this, type)
    }
  })
  const requests: string[] = []
  await page.route(digitalMediaRoute, async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path.endsWith('/digital-human-manifest.json')) await route.fulfill({ json: value })
    else if (path.endsWith('_dh_alpha_web.webm') && !faults.native) await route.fulfill({ status: 404 })
    else if (path.endsWith('_dh_packed_alpha.mp4')) {
      if (faults.packed === 'hang') return
      if (faults.packed === 'missing') await route.fulfill({ status: 404 })
      else await serveMedia(route, faults.packed === 'short' ? media.short : media.packed)
    } else if (path.endsWith('_dh_fallback.mp4')) {
      if (faults.opaque === 'missing') await route.fulfill({ status: 404 })
      else await serveMedia(route, media.opaque)
    } else await route.continue()
  })
  return requests
}
