import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { ROUTINE_SESSION_STORAGE_KEY } from '../../src/features/routines/session/RoutineSessionRepository'
import { markOnboardingSeen } from './support/onboarding'

// These checks compare final rendered bones with single-view model-inferred world geometry.
// They establish retargeting/playback behavior, not motion-capture accuracy or live human training.
type Point = [number, number, number]
type StoredPoint = [number, number, number, number]
interface StoredFrame { t: number; world: StoredPoint[]; image: StoredPoint[] }
interface StoredTrack { frames: StoredFrame[]; [key: string]: unknown }
interface BoneSnapshot { time: number; valid: boolean; source: string; yaw: number | null; joints: Record<string, Point>; presenter: string }
const sourcePath = '/assets/digital-human/taijiquan-world.json'
const localTrack = resolve('public/assets/digital-human/taijiquan-world.json')
const source = existsSync(localTrack) ? JSON.parse(readFileSync(localTrack, 'utf8')) as StoredTrack : { frames: [] }
test.skip(true, 'Superseded in the Web UI by the #75 alpha-video digital-human renderer.')
const stage = (page: Page) => page.getByTestId('routine-stage')
const canvas = (page: Page) => page.getByTestId('routine-legacy-canvas')
const master = (page: Page) => page.getByTestId('routine-stage-video')
const records = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; source: string }[], ROUTINE_SESSION_STORAGE_KEY)
const difference = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const direction = (v: Point): Point => { const length = Math.hypot(...v); return v.map((value) => value / length) as Point }
const dot = (a: Point, b: Point) => a.reduce((sum, value, index) => sum + value * b[index], 0)
const wrap = (radians: number) => Math.atan2(Math.sin(radians), Math.cos(radians))
const core = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
const headingJumpRadians = Math.PI / 2
const segments = [
  [11, 13, 'upperarm_l', 'lowerarm_l'], [13, 15, 'lowerarm_l', 'hand_l'],
  [12, 14, 'upperarm_r', 'lowerarm_r'], [14, 16, 'lowerarm_r', 'hand_r'],
  [23, 25, 'thigh_l', 'calf_l'], [25, 27, 'calf_l', 'foot_l'],
  [24, 26, 'thigh_r', 'calf_r'], [26, 28, 'calf_r', 'foot_r'],
] as const

function sourceAt(seconds: number): Point[] | null {
  const index = source.frames.findIndex((frame) => frame.t >= seconds - 0.00001)
  if (index < 0) return null
  const right = source.frames[index]
  const left = Math.abs(right.t - seconds) < 0.00001 ? right : source.frames[index - 1]
  const usable = (frame: StoredFrame | undefined) => frame?.world.length === 33 && frame.image.length === 33
    && core.every((index) => frame.world[index][3] >= 0.5)
  const heading = (frame: StoredFrame, a: number, b: number) => Math.atan2(frame.world[a][2] - frame.world[b][2], frame.world[a][0] - frame.world[b][0])
  const reliable = (at: number) => {
    const frame = source.frames[at]
    if (!usable(frame)) return false
    for (const neighbourIndex of [at - 1, at + 1]) {
      const neighbour = source.frames[neighbourIndex]
      if (!usable(neighbour) || Math.abs(neighbour.t - frame.t) > 0.250001) continue
      for (const [a, b] of [[23, 24], [11, 12]]) {
        if (Math.abs(wrap(heading(frame, a, b) - heading(neighbour, a, b))) > headingJumpRadians + 1e-7) return false
      }
    }
    return true
  }
  const leftIndex = Math.abs(left.t - seconds) < 0.00001 ? index : index - 1
  const rightIndex = Math.abs(right.t - seconds) < 0.00001 ? index : index
  if (!usable(left) || !usable(right) || !reliable(leftIndex) || !reliable(rightIndex) || right.t - left.t > 0.250001) return null
  const fraction = right.t === left.t ? 0 : (seconds - left.t) / (right.t - left.t)
  return left.world.map((point, index) => [0, 1, 2].map((axis) => {
    const value = point[axis] + (right.world[index][axis] - point[axis]) * fraction
    return axis === 0 ? value : -value
  }) as Point)
}

async function snapshot(page: Page): Promise<BoneSnapshot> {
  return canvas(page).evaluate((element: HTMLCanvasElement) => {
    const valid = element.dataset.poseValid === 'true'
    return {
      time: Number(element.dataset.poseTime), valid, source: element.dataset.poseSource ?? '',
      // Renderer diagnostic values are retained from the last good frame after fallback;
      // never report them as the current pose on an invalid detection.
      yaw: valid && Number.isFinite(Number(element.dataset.bodyYaw)) ? Number(element.dataset.bodyYaw) : null,
      joints: valid ? JSON.parse(element.dataset.joints ?? '{}') as Record<string, Point> : {},
      presenter: document.querySelector('[data-testid="routine-stage"]')?.getAttribute('data-presenter') ?? '',
    }
  })
}

function compareFinalBones(frame: BoneSnapshot) {
  expect(frame.source).toBe('world-3d')
  expect(frame.valid).toBe(true)
  expect(frame.yaw).not.toBeNull()
  const expected = sourceAt(frame.time)
  expect(expected, `${frame.time}: reliable source is required`).not.toBeNull()
  const positions = expected!
  const desiredSide = difference(positions[23], positions[24])
  const desiredYaw = Math.atan2(-desiredSide[2], desiredSide[0])
  const actualSide = difference(frame.joints.thigh_l, frame.joints.thigh_r)
  const actualYaw = Math.atan2(-actualSide[2], actualSide[0])
  expect(Math.abs(wrap(actualYaw - desiredYaw)), `${frame.time}: actual hip facing`).toBeLessThan(0.05)
  expect(Math.abs(wrap(frame.yaw! - desiredYaw))).toBeLessThan(0.01)
  for (const [from, to, bone, child] of segments) {
    const desired = direction(difference(positions[to], positions[from]))
    const actual = direction(difference(frame.joints[child], frame.joints[bone]))
    expect(dot(desired, actual), `${frame.time}: ${bone} retains xyz direction`).toBeGreaterThan(0.98)
  }
  return desiredYaw
}

async function openWorld(page: Page, query = '') {
  await page.goto(`/routines/taijiquan/train?${query}`)
  await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
  await expect(canvas(page)).toHaveAttribute('data-pose-source', 'world-3d', { timeout: 30_000 })
}

async function seekFrame(page: Page, seconds: number) {
  // Fixed-time display verification uses the unchanged canonical media clock, not fabricated pose data.
  await master(page).evaluate((video: HTMLVideoElement, target) => { video.pause(); video.currentTime = target }, seconds)
  await expect.poll(async () => Math.abs((await snapshot(page)).time - seconds)).toBeLessThan(0.01)
  await expect(canvas(page)).toHaveAttribute('data-pose-valid', 'true')
  await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human')
  return snapshot(page)
}

test.beforeEach(async ({ page }) => {
  await markOnboardingSeen(page)
  await page.route('**/assets/digital-human/manifest.json', (route) => route.fulfill({ status: 404 }))
})

test('world: Taijiquan back turn, legs, left-facing and closing hands retain actual xyz bone geometry', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  await openWorld(page)
  const evidence: { chapter: string; samples: BoneSnapshot[] }[] = []
  for (const [chapter, times] of [
    ['tjq-15', [237.5, 238, 238.5]], ['tjq-19', [290.5, 290.7, 291]],
    ['tjq-20', [298.5, 299, 299.5]], ['tjq-24', [337.5, 338, 338.5, 339.5]],
  ] as const) {
    const samples: BoneSnapshot[] = []
    await page.getByTestId(`routine-step-${chapter}`).click()
    for (const seconds of times) {
      const frame = await seekFrame(page, seconds)
      const yaw = compareFinalBones(frame)
      if (chapter === 'tjq-15') expect(Math.cos(yaw), 'back faces the viewer, not the face').toBeLessThan(-0.8)
      if (chapter === 'tjq-20') expect(Math.sin(yaw), 'anatomical facing goes to screen left').toBeLessThan(-0.7)
      if (chapter === 'tjq-19') {
        expect(Math.abs(frame.joints.foot_l[2] - frame.joints.foot_r[2]), 'feet retain fore/aft separation').toBeGreaterThan(0.05)
      }
      if (chapter === 'tjq-24') {
        const forward: Point = [Math.sin(yaw), 0, Math.cos(yaw)]
        for (const side of ['l', 'r']) {
          expect(dot(difference(frame.joints[`hand_${side}`], frame.joints[`upperarm_${side}`]), forward), 'closing hands extend in front of shoulders').toBeGreaterThan(0.1)
        }
      }
      samples.push(frame)
    }
    evidence.push({ chapter, samples })
    // The comparison screenshots show the user's exact reported chapter start, not the last sampled frame.
    await seekFrame(page, times[0])
    await expect(page.getByTestId('routine-presenter-note')).not.toContainText('旧版')
    await expect(page.getByTestId('routine-presenter-note')).toContainText('预览')
    await page.screenshot({ path: `test-results/taiji-world-${chapter}-${testInfo.project.name}-digital.png`, fullPage: true })
    const at = await master(page).evaluate((video: HTMLVideoElement) => video.currentTime)
    await page.getByTestId('routine-presenter-real').click()
    await page.screenshot({ path: `test-results/taiji-world-${chapter}-${testInfo.project.name}-real.png`, fullPage: true })
    await page.getByTestId('routine-presenter-digital-human').click()
    await expect(stage(page)).toHaveAttribute('data-presenter', 'digital-human', { timeout: 30_000 })
    expect(await master(page).evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(at, 2)
  }
  // Current 242.5 s world detection is weak; preserve its honest real-person fallback.
  await page.getByTestId('routine-step-tjq-15').click()
  await master(page).evaluate((video: HTMLVideoElement) => { video.pause(); video.currentTime = 242.5 })
  await expect.poll(async () => Math.abs((await snapshot(page)).time - 242.5)).toBeLessThan(0.01)
  await expect(canvas(page)).toHaveAttribute('data-pose-valid', 'false')
  await expect(stage(page)).toHaveAttribute('data-presenter', 'real')
  await page.screenshot({ path: `test-results/taiji-world-242.5-${testInfo.project.name}-weak-fallback.png`, fullPage: true })
  evidence.push({ chapter: 'tjq-15-weak-242.5', samples: [await snapshot(page)] })
  // Independently flagged high-confidence front/back flips also stay on the honest real video.
  for (const [seconds, shouldFallback] of [
    [186.7, true], [186.8, true], [186.9, true],
    [190.3, true], [190.4, true], [190.5, true],
    [269.5, true], [269.6, true], [269.7, false],
  ] as const) {
    await master(page).evaluate((video: HTMLVideoElement, target) => { video.pause(); video.currentTime = target }, seconds)
    await expect.poll(async () => Math.abs((await snapshot(page)).time - seconds)).toBeLessThan(0.01)
    const frame = await snapshot(page)
    expect(frame.valid, `${seconds}: actual discontinuity policy`).toBe(!shouldFallback)
    expect(frame.presenter).toBe(shouldFallback ? 'real' : 'digital-human')
    if (shouldFallback) expect(sourceAt(seconds), `${seconds}: source-aware guard mirrors a real fallback frame`).toBeNull()
    else { expect(sourceAt(seconds)).not.toBeNull(); compareFinalBones(frame) }
    evidence.push({ chapter: `yaw-flip-${seconds}`, samples: [frame] })
    if (seconds === 186.8) await page.screenshot({ path: `test-results/taiji-world-yaw-flip-${testInfo.project.name}-fallback.png`, fullPage: true })
  }
  const recovered = await seekFrame(page, 337.5)
  compareFinalBones(recovered)
  const later = await seekFrame(page, 339.5)
  compareFinalBones(later)
  await page.screenshot({ path: `test-results/taiji-world-339.5-${testInfo.project.name}-digital.png`, fullPage: true })
  const evidencePath = testInfo.outputPath('actual-rig-world-coordinate-evidence.json')
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2))
  await testInfo.attach('actual-rig-world-coordinate-evidence', { path: evidencePath, contentType: 'application/json' })
})

test('world: continuous short segments follow the master, show real on weak frames, and preserve the same synthetic session', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  await openWorld(page, 'fixture=synthetic')
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
  await page.getByTestId('routine-primary-control').click()
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'PAUSED')
  const videoHandle = await master(page).elementHandle()
  const [record] = await records(page)
  expect(record.source).toBe('synthetic')
  const clips: { start: number; samples: BoneSnapshot[] }[] = []
  // This is a display seek within an existing synthetic session; recognition/scoring references stay unchanged.
  for (const start of [237.5, 242.5, 290.5, 298.5, 337.5]) {
    await master(page).evaluate(async (video: HTMLVideoElement, seconds) => { video.currentTime = seconds; await video.play() }, start)
    const samples: BoneSnapshot[] = []
    for (let index = 0; index < 5; index += 1) {
      await page.waitForTimeout(200)
      const frame = await snapshot(page)
      if (frame.valid) compareFinalBones(frame)
      else expect(frame.presenter).toBe('real')
      samples.push(frame)
    }
    if (start === 242.5) expect(samples.every((item) => !item.valid && item.presenter === 'real')).toBe(true)
    else expect(samples.some((item) => item.valid)).toBe(true)
    clips.push({ start, samples })
  }
  expect(await master(page).evaluate((video, prior) => video === prior, videoHandle)).toBe(true)
  await master(page).evaluate((video: HTMLVideoElement) => video.pause())
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'PAUSED')
  expect((await records(page)).map((item) => item.id)).toEqual([record.id])
  const evidencePath = testInfo.outputPath('continuous-rig-samples.json')
  writeFileSync(evidencePath, JSON.stringify(clips, null, 2))
  await testInfo.attach('continuous-rig-samples', { path: evidencePath, contentType: 'application/json' })
})

test('world: missing 3D track falls back to real and never substitutes flat 2D display', async ({ page }) => {
  test.setTimeout(60_000)
  await page.route(`**${sourcePath}`, (route) => route.fulfill({ status: 404 }))
  await page.goto('/routines/taijiquan/train?fixture=synthetic&form=tjq-15')
  await expect(stage(page)).toHaveAttribute('data-stage-status', 'ready', { timeout: 25_000 })
  await expect(stage(page)).toHaveAttribute('data-presenter-fallback', 'media_error', { timeout: 30_000 })
  await expect(stage(page)).toHaveAttribute('data-presenter', 'real')
  await expect(canvas(page)).toHaveCount(0)
  await expect(page.getByTestId('routine-state')).toHaveAttribute('data-course-state', 'ACTIVE', { timeout: 30_000 })
  const before = await master(page).evaluate((video: HTMLVideoElement) => video.currentTime)
  await expect.poll(() => master(page).evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(before + 0.5)
  await expect(master(page)).toHaveAttribute('src', '/assets/routines/taijiquan-standard.mp4')
})
