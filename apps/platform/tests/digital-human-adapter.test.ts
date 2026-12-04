import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectCoachMode, type CoachModeProbe } from '../src/features/demo/digitalHuman/coachMode'
import {
  DIGITAL_HUMAN_MANIFEST_PATH, loadDigitalHumanAssets, parseDigitalHumanAssets,
} from '../src/features/demo/digitalHumanManifest'
import { resolveRoutineDemo } from '../src/features/demo/demoPresenter'
import { getRoutineProgram, ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import type { RoutineId } from '../src/features/routines/types'

const manifest = JSON.parse(readFileSync('public/assets/routines/digital-human/digital-human-manifest.json', 'utf8')) as Record<string, unknown>
const external = JSON.parse(readFileSync('../../assets-manifest/platform.json', 'utf8')) as { files: Array<{ path: string; size: number; sha256: string; runtime: boolean; class: string }> }
const externalByPath = new Map(external.files.map((entry) => [entry.path, entry]))
const ROUTINES: readonly RoutineId[] = ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing']

function cloneManifest() { return JSON.parse(JSON.stringify(manifest)) as Record<string, unknown> }
function probe(userAgent: string, webm: boolean, webgl: boolean): CoachModeProbe {
  return { userAgent, canPlayType: (type) => type.startsWith('video/webm') ? (webm ? 'probably' : '') : 'probably', hasWebGL: () => webgl }
}

afterEach(() => vi.unstubAllGlobals())

describe('#75 dh-1.0.0 development digital-human manifest', () => {
  it('maps every delivered routine to the original program timeline and shared sole-aligned stage', () => {
    const assets = parseDigitalHumanAssets(manifest, 'webm')
    expect(assets).not.toBeNull()
    expect(Object.keys(assets!).sort()).toEqual([...ROUTINES].sort())
    for (const program of ROUTINE_PROGRAMS) {
      const asset = assets![program.id]![0]
      expect(asset).toMatchObject({
        presenter: 'digital-human', alignedTo: program.video.src,
        contentAspect: 1200 / 1080, durationSeconds: program.video.durationSeconds,
        transparency: { mode: 'webm-alpha' },
      })
      expect(asset.chapterStartSeconds).toEqual(program.chapters.map((chapter) => chapter.startSeconds))
      expect(asset.src).toMatch(new RegExp(`/${program.id}/${program.id}_dh_alpha_web\\.webm$`))
    }
  })

  it.each([
    ['webm', 'webm-alpha', '_dh_alpha_web.webm', 720, 648],
    ['packed', 'stacked-alpha', '_dh_packed_alpha.mp4', 720, 1296],
    ['mp4', 'opaque', '_dh_fallback.mp4', 720, 648],
  ] as const)('selects the %s rendition with its correct alpha layout', (mode, transparency, suffix, width, height) => {
    const assets = parseDigitalHumanAssets(manifest, mode)
    for (const id of ROUTINES) {
      expect(assets?.[id]?.[0]).toMatchObject({
        src: expect.stringMatching(new RegExp(`${id}${suffix.replaceAll('.', '\\.')}$`)),
        width, height, transparency: { mode: transparency },
      })
    }
  })

  it('registers all 16 license-unconfirmed media outside Git and outside the public runtime asset class', () => {
    const parsed = manifest as { routines: Array<Record<string, unknown>>; mediaRoot: string }
    for (const routine of parsed.routines) {
      const id = routine.routineId as string
      const files = [
        (routine.transparentVideo as { web: Record<string, unknown> }).web,
        routine.packedAlphaVideo as Record<string, unknown>,
        routine.fallbackVideo as Record<string, unknown>,
        routine.poster as Record<string, unknown>,
      ]
      for (const file of files) {
        const src = file.src as string
        expect(src.startsWith(`${parsed.mediaRoot}/${id}/`)).toBe(true)
        const entry = externalByPath.get(`public${src}`)
        expect(entry, src).toBeDefined()
        expect(entry!.sha256).toBe(file.sha256)
        expect(entry!.runtime).toBe(false)
        expect(entry!.class).toBe('licence-unconfirmed')
        if ('bytes' in file) expect(entry!.size).toBe(file.bytes)
      }
    }
  })

  it('keeps serious chapters and exact issue/gap ranges unavailable in training mode', () => {
    const assets = parseDigitalHumanAssets(manifest, 'webm')!
    const cases: Array<[RoutineId, string, number]> = [
      ['baduanjin', 'bdj-7', 620],
      ['taijiquan', 'tjq-2', 36],
      ['taijiquan', 'tjq-6', 114],
      ['wuqinxi', 'wqx-4', 300],
      ['wuqinxi', 'wqx-close', 800],
      ['yijinjing', 'yjj-4', 105],
      ['yijinjing', 'yjj-close', 764],
    ]
    for (const [id, chapterId, time] of cases) {
      const program = getRoutineProgram(id)
      const result = resolveRoutineDemo(program, 'digital-human', assets, chapterId, new Set(), time)
      expect(result.presenter, `${id}/${chapterId} at ${time}s`).toBe('real')
      expect(result.fallback).toBe('chapter_unavailable')
      expect(result.fallbackDetail).toContain('#75')
    }
    const safe = resolveRoutineDemo(getRoutineProgram('baduanjin'), 'digital-human', assets, 'bdj-6', new Set(), 500)
    expect(safe.presenter).toBe('digital-human')
    const withinExactRange = resolveRoutineDemo(getRoutineProgram('taijiquan'), 'digital-human', assets, 'tjq-1', new Set(), 36)
    expect(withinExactRange.presenter).toBe('real')
    expect(withinExactRange.fallbackDetail).toContain('硬切')
    const outsideRange = resolveRoutineDemo(getRoutineProgram('taijiquan'), 'digital-human', assets, 'tjq-1', new Set(), 10)
    expect(outsideRange.presenter).toBe('digital-human')
  })

  it('allows a warned detail preview for flagged motion footage but leaves missing-picture gaps for the local rig', () => {
    const assets = parseDigitalHumanAssets(manifest, 'webm')!
    const baduanjin = resolveRoutineDemo(getRoutineProgram('baduanjin'), 'digital-human', assets, 'bdj-7', new Set(), 638, true)
    expect(baduanjin).toMatchObject({ presenter: 'digital-human' })
    const wuqinxiGap = resolveRoutineDemo(getRoutineProgram('wuqinxi'), 'digital-human', assets, 'wqx-close', new Set(), 800, true)
    expect(wuqinxiGap).toMatchObject({ presenter: 'real', fallback: 'chapter_unavailable', fallbackDetail: expect.stringContaining('无数字人') })
    const wuqinxiClosingChapter = resolveRoutineDemo(getRoutineProgram('wuqinxi'), 'digital-human', assets, 'wqx-close', new Set(), 783.6, true)
    expect(wuqinxiClosingChapter).toMatchObject({ presenter: 'real', fallback: 'chapter_unavailable', fallbackDetail: expect.stringContaining('无数字人') })
    const wuqinxiClosingStart = resolveRoutineDemo(getRoutineProgram('wuqinxi'), 'digital-human', assets, 'wqx-close', new Set(), 0, true)
    expect(wuqinxiClosingStart).toMatchObject({ presenter: 'real', fallback: 'chapter_unavailable', fallbackDetail: expect.stringContaining('无数字人') })
  })

  it('loads the local manifest for the fixed digital-human-only training mode', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(manifest), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const loaded = await loadDigitalHumanAssets()
    expect(loaded.status).toBe('ready')
    expect(resolveRoutineDemo(getRoutineProgram('baduanjin'), 'digital-human', loaded.assets).presenter).toBe('digital-human')
    expect(fetcher).toHaveBeenCalledWith(DIGITAL_HUMAN_MANIFEST_PATH, {
      signal: undefined, cache: 'no-store', redirect: 'error', mode: 'same-origin', credentials: 'omit',
    })
  })

  it.each([
    ['wrong schema', { schema: 'other' }],
    ['wrong license state', { licence: 'licensed and public' }],
    ['bad stage', { stage: { canvasWidth: 1920, canvasHeight: 1080, bodyHeight: 720, floorY: 1000 } }],
    ['missing routine', { routines: (manifest.routines as unknown[]).slice(0, 3) }],
    ['duplicate routine', { routines: [...manifest.routines as unknown[], (manifest.routines as unknown[])[0]] }],
  ])('rejects a %s configuration atomically', (_name, override) => {
    const modified = { ...cloneManifest(), ...override }
    expect(parseDigitalHumanAssets(modified, 'webm')).toBeNull()
  })

  it('rejects external paths, path traversal, misalignment and unregistered fallback chapters', () => {
    const testCases: Array<(value: Record<string, unknown>) => void> = [
      (value) => { const routine = (value.routines as Array<Record<string, unknown>>)[0]; (routine.transparentVideo as { web: Record<string, unknown> }).web.src = 'https://example.org/avatar.webm' },
      (value) => { const routine = (value.routines as Array<Record<string, unknown>>)[0]; (routine.fallbackVideo as Record<string, unknown>).src = '/assets/routines/digital-human/../secret.mp4' },
      (value) => { (value.routines as Array<Record<string, unknown>>)[0].alignedTo = '/assets/routines/taijiquan-standard.mp4' },
      (value) => { const routine = (value.routines as Array<Record<string, unknown>>)[0]; (routine.fallbackPlan as { chapterIds: string[] }).chapterIds = ['unknown-chapter'] },
    ]
    for (const mutate of testCases) {
      const modified = cloneManifest()
      mutate(modified)
      expect(parseDigitalHumanAssets(modified, 'webm')).toBeNull()
    }
  })

  it('distinguishes missing, network failure and malformed JSON without remote media fetches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'missing' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>SPA fallback</html>', { status: 200 })))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'invalid' })
  })
})

describe('#75 browser media mode selection', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'
  const edge = `${chrome} Edg/158.0.4370.33`
  const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'

  it('uses native WebM alpha on Chromium and WebGL packed alpha on WebKit', () => {
    expect(detectCoachMode(probe(chrome, true, true))).toBe('webm')
    expect(detectCoachMode(probe(edge, true, false))).toBe('webm')
    expect(detectCoachMode(probe(safari, true, true))).toBe('packed')
  })

  it('uses opaque MP4 when VP9/WebGL is unavailable and in non-browser tests', () => {
    expect(detectCoachMode(probe(safari, false, false))).toBe('mp4')
    expect(detectCoachMode(undefined)).toBe('mp4')
  })
})
