import { afterEach, describe, expect, it, vi } from 'vitest'
import { DIGITAL_HUMAN_MANIFEST_PATH, loadDigitalHumanAssets } from '../src/features/demo/digitalHumanManifest'
import { getRoutineProgram } from '../src/features/routines/programs'
import type { RoutineId } from '../src/features/routines/types'

function delivered(id: RoutineId = 'baduanjin', overrides: Record<string, unknown> = {}) {
  const program = getRoutineProgram(id)
  return {
    presenter: 'digital-human',
    src: `/assets/digital-human/${id}-split.mp4`,
    posterSrc: `/assets/digital-human/${id}-poster.png`,
    width: 1280,
    height: 360,
    contentAspect: 16 / 9,
    durationSeconds: program.video.durationSeconds,
    alignedTo: program.video.src,
    chapterStartSeconds: program.chapters.map((chapter) => chapter.startSeconds),
    transparency: { mode: 'split-alpha', alphaSide: 'right', invertAlpha: false },
    ...overrides,
  }
}

function fetchJson(value: unknown, status = 200) {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(value), { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

function manifest(asset = delivered()) {
  return { schemaVersion: 1, routines: { baduanjin: { asset } } }
}

afterEach(() => vi.unstubAllGlobals())

describe('proposed #72 local digital-human manifest adapter', () => {
  it('loads all four routines using one local request and preserves chapter/fallback metadata', async () => {
    const routines = Object.fromEntries((['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'] as const).map((id) => [id, { asset: delivered(id) }]))
    routines.baduanjin.asset = delivered('baduanjin', {
      chapterIssues: [
        { chapterId: 'bdj-1', severity: 'severe', reason: '  测试夹具：手臂方向错误  ' },
        { chapterId: 'bdj-2', severity: 'missing', reason: '测试夹具：该章节素材缺失' },
        { chapterId: 'bdj-3', severity: 'minor', reason: '测试夹具：轻微拼接痕迹' },
      ],
    })
    const fetcher = fetchJson({ schemaVersion: 1, routines })
    const result = await loadDigitalHumanAssets()
    expect(result.status).toBe('ready')
    expect(Object.keys(result.assets)).toEqual(['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'])
    expect(result.assets.baduanjin?.[0]).toMatchObject({
      transparency: { mode: 'split-alpha', alphaSide: 'right', invertAlpha: false },
      chapterIssues: [{ chapterId: 'bdj-1', severity: 'severe', reason: '测试夹具：手臂方向错误' }, { severity: 'missing' }, { severity: 'minor' }],
    })
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(DIGITAL_HUMAN_MANIFEST_PATH, {
      signal: undefined, cache: 'no-store', redirect: 'error', mode: 'same-origin', credentials: 'omit',
    })
  })

  it('accepts empty and partial packages without inventing videos for absent routines', async () => {
    fetchJson({ schemaVersion: 1, routines: {} })
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'ready' })
    fetchJson(manifest())
    const loaded = await loadDigitalHumanAssets()
    expect(Object.keys(loaded.assets)).toEqual(['baduanjin'])
  })

  it('accepts explicit WebM alpha without split-channel settings', async () => {
    fetchJson(manifest(delivered('baduanjin', { src: '/assets/digital-human/baduanjin-alpha.webm', width: 640, transparency: { mode: 'webm-alpha' } })))
    expect((await loadDigitalHumanAssets()).status).toBe('ready')
  })

  it.each([
    'https://example.org/a.mp4', '//example.org/a.mp4', 'javascript:alert(1)', 'data:video/mp4;base64,AA',
    'blob:https://example.org/id', '/assets/routines/a.mp4', '/assets/digital-human/../a.mp4',
    '/assets/digital-human/./a.mp4', '/assets/digital-human/a//b.mp4', '/assets/digital-human/%2e%2e/a.mp4',
    '/assets/digital-human/a%2fb.mp4', '/assets/digital-human/a.mp4?remote=https://example.org',
    '/assets/digital-human/a.mp4#x', '/assets/digital-human/a\\b.mp4', '/assets/digital-human/a.mp4\n',
  ])('rejects external, ambiguous or traversing media path %s', async (src) => {
    fetchJson(manifest(delivered('baduanjin', { src })))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'invalid' })
  })

  it('validates poster paths as strictly as video paths', async () => {
    fetchJson(manifest(delivered('baduanjin', { posterSrc: 'https://example.org/poster.png' })))
    expect((await loadDigitalHumanAssets()).status).toBe('invalid')
  })

  it.each([
    { width: 0 }, { height: -2 }, { width: 1281 }, { width: 1280.5 }, { contentAspect: 0 },
    { durationSeconds: 0 }, { durationSeconds: '728.3' }, { contentAspect: 1280 / 360 },
    { transparency: { mode: 'opaque' } }, { transparency: { mode: 'split-alpha', alphaSide: 'top' } },
    { transparency: { mode: 'split-alpha', invertAlpha: 'false' } }, { transparency: undefined },
    { src: '/assets/digital-human/not-alpha.mp4', transparency: { mode: 'webm-alpha' } },
    { src: '/assets/digital-human/alpha.webm', transparency: { mode: 'webm-alpha', alphaSide: 'right' } },
    { presenter: 'cartoon' }, { extraField: 'unsupported' },
  ])('rejects invalid geometry/transparency or non-digital configuration %j', async (overrides) => {
    fetchJson(manifest(delivered('baduanjin', overrides)))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'invalid' })
  })

  it('rejects non-finite values even when a non-JSON transport mock returns them', async () => {
    for (const overrides of [{ width: Infinity }, { height: NaN }, { contentAspect: NaN }, { durationSeconds: Infinity }, { chapterStartSeconds: [NaN, ...delivered().chapterStartSeconds.slice(1)] }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => manifest(delivered('baduanjin', overrides)) }))
      expect((await loadDigitalHumanAssets()).status).toBe('invalid')
    }
  })

  it('requires the full original timeline and keeps the existing alignment gate', async () => {
    const starts = delivered().chapterStartSeconds
    for (const overrides of [
      { alignedTo: '/assets/routines/taijiquan-standard.mp4' },
      { durationSeconds: getRoutineProgram('baduanjin').video.durationSeconds + 0.1 },
      { chapterStartSeconds: starts.slice(1) },
      { chapterStartSeconds: starts.map((time, index) => index === 3 ? time + 0.1 : time) },
      { chapterStartSeconds: starts.map((time, index) => index === 1 ? 0 : time) },
      { chapterStartSeconds: starts.map((time, index) => index === 0 ? -0.01 : time) },
    ]) {
      fetchJson(manifest(delivered('baduanjin', overrides)))
      expect((await loadDigitalHumanAssets()).status).toBe('invalid')
    }
  })

  it.each([
    { issues: [{ chapterId: 'unknown', severity: 'severe', reason: 'invalid chapter' }] },
    { issues: [{ chapterId: 'bdj-1', severity: 'severe', reason: '   ' }] },
    { issues: [{ chapterId: 'bdj-1', severity: 'critical', reason: 'unsupported severity' }] },
    { issues: [{ chapterId: 'bdj-1', severity: 'minor', reason: 'a' }, { chapterId: 'bdj-1', severity: 'severe', reason: 'b' }] },
    { issues: [{ chapterId: 'bdj-1', severity: 'severe', reason: 'a', url: 'https://example.org' }] },
  ])('rejects invalid or contradictory chapter issues %j', async ({ issues }) => {
    fetchJson(manifest(delivered('baduanjin', { chapterIssues: issues })))
    expect((await loadDigitalHumanAssets()).status).toBe('invalid')
  })

  it('rejects the whole package if a later routine is invalid rather than publishing partial assets', async () => {
    fetchJson({ schemaVersion: 1, routines: { baduanjin: { asset: delivered() }, taijiquan: { asset: delivered('taijiquan', { src: 'https://example.org/taiji.mp4' }) } } })
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'invalid' })
  })

  it.each([
    null, [], { schemaVersion: 2, routines: {} }, { schemaVersion: '1', routines: {} },
    { schemaVersion: 1, routines: [] }, { schemaVersion: 1, routines: { other: { asset: delivered() } } },
    { schemaVersion: 1, routines: { baduanjin: {} } }, { schemaVersion: 1, routines: {}, remoteBase: 'https://example.org' },
  ])('rejects unsupported manifest structure %j', async (value) => {
    fetchJson(value)
    expect((await loadDigitalHumanAssets()).status).toBe('invalid')
  })

  it('distinguishes missing media configuration, HTTP failure, network failure, and invalid JSON', async () => {
    fetchJson({}, 404)
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'missing' })
    fetchJson({}, 503)
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network unavailable')))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>SPA fallback</html>', { status: 200 })))
    expect(await loadDigitalHumanAssets()).toEqual({ assets: {}, status: 'invalid' })
  })

  it('does not start a request for an already-aborted load', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetcher = fetchJson(manifest())
    await expect(loadDigitalHumanAssets(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('never returns assets from a cancelled response even if the transport ignores cancellation', async () => {
    const controller = new AbortController()
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve })))
    const loading = loadDigitalHumanAssets(controller.signal)
    controller.abort()
    finish(new Response(JSON.stringify(manifest())))
    await expect(loading).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not convert cancellation while JSON is loading into an invalid-package result', async () => {
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => { controller.abort(); return manifest() } }))
    await expect(loadDigitalHumanAssets(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
