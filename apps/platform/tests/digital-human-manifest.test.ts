import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectCoachMode, coachMediaSource, type CoachModeProbe } from '../src/features/demo/digitalHuman/coachMode'
import {
  chapterFallsBack, digitalHumanRoutine, inCoverageGap, inFallbackRange, issuesBetween, parseDigitalHumanManifest,
  type DigitalHumanManifest,
} from '../src/features/demo/digitalHuman/manifest'
import { presenterAligned, resolveRoutineDemo, type PresenterAsset } from '../src/features/demo/demoPresenter'
import { getRoutineProgram, ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import type { RoutineId } from '../src/features/routines/types'

const manifest = parseDigitalHumanManifest(JSON.parse(readFileSync('public/assets/routines/digital-human/digital-human-manifest.json', 'utf8'))) as DigitalHumanManifest
const external = JSON.parse(readFileSync('../../assets-manifest/platform.json', 'utf8')) as { files: Array<{ path: string; size: number; sha256: string; runtime: boolean; class: string }> }
const externalByPath = new Map(external.files.map((entry) => [entry.path, entry]))

describe('digital-human manifest (dh-1.0.0 development assets)', () => {
  it('parses and covers all four routines on the shared stage canvas', () => {
    expect(manifest).toBeDefined()
    expect(manifest.status).toBe('development-integration')
    expect(manifest.routines.map((r) => r.routineId).sort()).toEqual(ROUTINE_PROGRAMS.map((p) => p.id).sort())
    expect(manifest.stage).toEqual({ canvasWidth: 1200, canvasHeight: 1080, bodyHeight: 720, floorY: 1000, rule: expect.any(String) })
  })

  it.each(ROUTINE_PROGRAMS.map((p) => p.id))('%s keeps the original timeline: duration, chapters and alignment target', (id) => {
    const program = getRoutineProgram(id)
    const routine = digitalHumanRoutine(manifest, id)!
    expect(routine.alignedTo).toBe(program.video.src)
    expect(routine.duration).toBe(program.video.durationSeconds)
    expect(routine.chapterTimeline.map((c) => [c.id, c.start, c.end])).toEqual(program.chapters.map((c) => [c.id, c.startSeconds, c.endSeconds]))
    expect(routine.chapterStartSeconds).toEqual(program.chapters.map((c) => c.startSeconds))
    // the encoded media are within 0.05 s of the program (Opus framing adds up to 44 ms on 太极拳)
    for (const file of [routine.transparentVideo.web, routine.packedAlphaVideo, routine.fallbackVideo]) {
      expect(Math.abs(file.durationSeconds - program.video.durationSeconds)).toBeLessThan(0.05)
    }
  })

  it.each(ROUTINE_PROGRAMS.map((p) => p.id))('%s presenter asset passes demoPresenter alignment unchanged', (id) => {
    const program = getRoutineProgram(id)
    const asset = manifest.demoPresenterAssets[id] as PresenterAsset
    expect(presenterAligned(program, asset)).toBe(true)
    const assets: Partial<Record<RoutineId, PresenterAsset[]>> = { [id]: [asset] }
    const resolved = resolveRoutineDemo(program, 'digital-human', assets)
    expect(resolved.presenter).toBe('real')
    expect(resolved.fallback).toBe('transparency_missing')
    // the real-person presenter is untouched
    expect(resolveRoutineDemo(program, 'real', assets).src).toBe(program.video.src)
  })

  it('lists every media file in assets-manifest with the same hash, outside git and outside the runtime set', () => {
    for (const routine of manifest.routines) {
      const files = [routine.transparentVideo.web, routine.packedAlphaVideo, routine.fallbackVideo, routine.poster]
      for (const file of files) {
        expect(file.src.startsWith(`${manifest.mediaRoot}/${routine.routineId}/`)).toBe(true)
        const entry = externalByPath.get(`public${file.src}`)
        expect(entry, file.src).toBeDefined()
        expect(entry!.sha256).toBe(file.sha256)
        expect(entry!.runtime).toBe(false)
        expect(entry!.class).toBe('licence-unconfirmed')
        if ('bytes' in file) expect(entry!.size).toBe(file.bytes)
      }
      expect(JSON.stringify(routine)).not.toMatch(/_dh_alpha_hd\./)
    }
  })

  it('falls back to the real-person video for every major issue and every coverage gap', () => {
    for (const routine of manifest.routines) {
      const ids = new Set(routine.chapterTimeline.map((c) => c.id))
      expect(routine.fallbackPlan.chapterIds.every((id) => ids.has(id))).toBe(true)
      for (const issue of routine.knownIssues.filter((i) => i.severity === 'major')) {
        expect(inFallbackRange(routine, (issue.start + issue.end) / 2)).toBe(true)
        const touched = routine.chapterTimeline.filter((c) => c.start < issue.end && c.end > issue.start)
        expect(touched.every((c) => chapterFallsBack(routine, c.id))).toBe(true)
      }
      for (const [start, end] of routine.coverage.gaps) {
        expect(inCoverageGap(routine, (start + end) / 2)).toBe(true)
        expect(inFallbackRange(routine, (start + end) / 2)).toBe(true)
      }
    }
    const wuqinxi = digitalHumanRoutine(manifest, 'wuqinxi')!
    expect(wuqinxi.coverage.gaps).toEqual([[783.6, 822.5]])
    expect(chapterFallsBack(wuqinxi, 'wqx-close')).toBe(true)
    expect(chapterFallsBack(wuqinxi, 'wqx-1')).toBe(false)
    expect(issuesBetween(wuqinxi, 280.5, 354)[0].severity).toBe('major')
  })
})

describe('digital-human coach mode', () => {
  const probe = (userAgent: string, webm: boolean, webgl: boolean): CoachModeProbe => ({
    userAgent,
    canPlayType: (type) => (type.startsWith('video/webm') ? (webm ? 'probably' : '') : 'probably'),
    hasWebGL: () => webgl,
  })
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'
  const edge = `${chrome} Edg/158.0.4370.33`
  const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'

  it('uses WebM alpha on Chromium browsers', () => {
    expect(detectCoachMode(probe(chrome, true, true))).toBe('webm')
    expect(detectCoachMode(probe(edge, true, false))).toBe('webm')
  })

  it('uses the packed WebGL path on Safari even when it reports VP9, and the opaque MP4 without WebGL', () => {
    expect(detectCoachMode(probe(safari, true, true))).toBe('packed')
    expect(detectCoachMode(probe(safari, false, false))).toBe('mp4')
    expect(detectCoachMode(undefined)).toBe('mp4')
  })

  it('maps each mode to its file', () => {
    const routine = digitalHumanRoutine(manifest, 'baduanjin')!
    expect(coachMediaSource(routine, 'webm')).toMatch(/_dh_alpha_web\.webm$/)
    expect(coachMediaSource(routine, 'packed')).toMatch(/_dh_packed_alpha\.mp4$/)
    expect(coachMediaSource(routine, 'mp4')).toMatch(/_dh_fallback\.mp4$/)
  })
})
