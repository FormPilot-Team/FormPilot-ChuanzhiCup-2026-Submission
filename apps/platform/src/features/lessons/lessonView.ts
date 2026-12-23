import type { HintCode, MoveId } from '@formpilot/motion-core'
import { checkLesson, type Lesson, type LessonState } from '@formpilot/motion-core/lesson-runner'
import neckShoulder from '@formpilot/motion-core/lessons/neck-shoulder-3min.json'
import type { GuidePainter } from '../../components/pose/PoseOverlay'
import { atEase, ease, pulse, type CoachPose, type HeadMove } from '../coach/pose'
import { LANDMARK_INDEX as L, type PoseFrame } from '../pose/types'
import { createLessonSessionId, type LessonSessionRecord } from './session'

/** What a short lesson says, shows and draws on a web page. The lesson itself and its rules live in packages/motion-core. */
export const LESSONS: Readonly<Record<string, Lesson>> = { 'neck-shoulder': checkLesson(neckShoulder) }

export interface LessonWords { word: string; line: string; tone: 'info' | 'success' | 'warning' }

const HINT_WORDS: Readonly<Record<HintCode, readonly [string, string]>> = {
  NO_PERSON: ['坐到镜头前面', '把头放进光环里'],
  FACE_HIDDEN: ['把脸露出来', '头发和口罩别挡住'],
  SHOULDERS_HIDDEN: ['再往后一点', '让两边肩膀都进画面'],
  TOO_CLOSE: ['再往后一点', '让两边肩膀都进画面'],
  TOO_FAR: ['靠近一点', '头和肩膀看清楚就行'],
  ARMS_NEED_ROOM: ['再往后一点', '给手臂留点地方'],
  FACE_CAMERA: ['正对镜头', '两边肩膀一样宽'],
  ARMS_DOWN: ['手放下来', '放在腿上就好'],
  HOLD_STILL: ['坐正，别动', '认一下你的样子'],
}
const CORRECTION_LINES: Readonly<Record<string, string>> = {
  trunkTurn: '只动头，身体留在原地', trunkLean: '头倒过去，身体坐正', shrug: '肩膀沉下来，别帮忙', headTurn: '鼻子朝前，耳朵往下', headDown: '下巴抬一点，看前面',
}

export function lessonWords(state: LessonState): LessonWords {
  if (state.phase === 'done') return { word: '做完了', line: '', tone: 'success' }
  if (state.phase === 'place' || state.waiting) {
    const [word, line] = HINT_WORDS[state.hint?.code ?? 'NO_PERSON']
    return { word, line, tone: state.hint?.code === 'HOLD_STILL' ? 'info' : 'warning' }
  }
  if (state.correction) return { word: state.correction.text, line: CORRECTION_LINES[state.correction.id] ?? '', tone: 'warning' }
  const word = state.move === 'shrug' && state.movePhase === 'returning' ? '放下来' : state.word
  return { word, line: state.line, tone: state.movePhase === 'holding' || state.phase === 'rest' ? 'success' : 'info' }
}

const COACH: Readonly<Partial<Record<MoveId, CoachPose>>> = {
  turnLeft: { turn: -44 }, turnRight: { turn: 44 }, tiltLeft: { tilt: -25 }, tiltRight: { tilt: 25 }, lookDown: { nod: -28 }, shrug: { shrug: 1 },
}
/** The coach's movements in the order of the lesson. */
export const LESSON_MOVES: readonly HeadMove[] = ['left', 'right', 'tiltLeft', 'tiltRight', 'shrug', 'down']

/** Shows the movement until the person does it, stays while they hold, comes back with them. */
export function lessonDemo(state: LessonState, time: number): CoachPose {
  const rest = atEase(time)
  // Out with closed eyes and a smile, in with a look at the person.
  if (state.breath) return { breath: state.breath.size, calm: state.breath.inhale ? 0 : 1 }
  const pose = state.move && COACH[state.move]
  if (!pose || state.phase === 'rest' || state.phase === 'place') return state.phase === 'done' ? { ...rest, calm: 1 } : { ...rest, turn: 6 * Math.sin(time / 1500) }
  const share = state.movePhase === 'holding' ? 1 : state.movePhase === 'returning' ? 0 : pulse(time, state.move === 'shrug' ? 2600 : 4200, 0.36, 0.2, 0.32)
  return { ...rest, ...Object.fromEntries(Object.entries(pose).map(([key, value]) => [key, value * share])) }
}

const BLUE = '143, 211, 255'
const MINT = '145, 230, 210'
const TAU = Math.PI * 2
/** Points 7 and 8 of the 33-point pose model. */
const EARS = [7, 8] as const

/**
 * 光环: a ring of light around the person's own head. It breathes in the breathing parts; in a movement the part on that
 * side lights up as far as the head has gone, and the ring closes while the position is held.
 */
export class Halo {
  private centre: { x: number; y: number; r: number } | null = null

  paint(state: LessonState, frame: PoseFrame | null, now: number): GuidePainter | null {
    if (state.phase === 'done') return null
    return (context, at, unit) => {
      const top = at({ x: 0.5, y: 0 }), bottom = at({ x: 0.5, y: 1 })
      const height = bottom.y - top.y
      const points = frame?.landmarks
      const seen = (index: number) => (points?.[index]?.visibility ?? 0) >= 0.5
      let leftSide = Math.PI
      if (points && seen(L.nose) && seen(L.leftShoulder) && seen(L.rightShoulder)) {
        const left = at(points[L.leftShoulder]), right = at(points[L.rightShoulder])
        const ears = EARS.map((index) => at(points[index]))
        const nose = at(points[L.nose])
        const target = { x: (ears[0].x + ears[1].x + nose.x) / 3, y: (ears[0].y + ears[1].y) / 2, r: Math.hypot(left.x - right.x, left.y - right.y) * 0.62 }
        const old = this.centre
        this.centre = old ? { x: old.x + (target.x - old.x) * 0.25, y: old.y + (target.y - old.y) * 0.25, r: old.r + (target.r - old.r) * 0.08 } : target
        if (left.x > right.x) leftSide = 0
      } else if (state.phase === 'place') this.centre = null
      const waiting = state.phase === 'place' || state.waiting
      const { x, y, r } = !waiting && this.centre ? this.centre : this.centre ?? { x: top.x, y: top.y + height * 0.4, r: height * 0.24 }
      const ring = (radius: number, from: number, to: number, color: string, width: number, glow = 0) => {
        if (to - from <= 0.001) return
        context.strokeStyle = color
        context.lineWidth = width * unit
        context.shadowColor = glow ? color : 'transparent'
        context.shadowBlur = glow * unit
        context.beginPath()
        context.arc(x, y, radius, from, to)
        context.stroke()
        context.shadowBlur = 0
      }
      context.lineCap = 'round'
      if (waiting) {
        // The ring waits in the middle of the picture; it fills while the person sits still.
        context.setLineDash([10 * unit, 14 * unit])
        ring(r * (1 + 0.02 * Math.sin(now / 400)), 0, TAU, 'rgba(255, 255, 255, .55)', 3.5)
        context.setLineDash([])
        ring(r, -Math.PI / 2, -Math.PI / 2 + TAU * state.calibration, `rgba(${MINT}, .95)`, 9, 18)
        return
      }
      if (state.breath || state.step.kind === 'breath') {
        const size = state.breath?.size ?? 0
        const color = state.breath && !state.breath.inhale ? MINT : BLUE
        const radius = r * (1.02 + 0.44 * size)
        const light = context.createRadialGradient(x, y, r * 0.7, x, y, radius * 1.16)
        light.addColorStop(0, `rgba(${color}, 0)`)
        light.addColorStop(0.78, `rgba(${color}, ${0.1 + 0.16 * size})`)
        light.addColorStop(1, `rgba(${color}, 0)`)
        context.fillStyle = light
        context.beginPath(); context.arc(x, y, radius * 1.16, 0, TAU); context.fill()
        ring(radius, 0, TAU, `rgba(${color}, .96)`, 7, 26)
        ring(radius + 16 * unit * (0.4 + size), 0, TAU, `rgba(${color}, .3)`, 2.5)
        return
      }
      ring(r, 0, TAU, 'rgba(255, 255, 255, .24)', 4)
      if (state.phase === 'rest') { ring(r, 0, TAU, `rgba(${MINT}, .9)`, 8, 22); return }
      if (!state.move) return
      const reached = Math.min(1, (state.progress ?? 0) / 0.8)
      const holding = state.movePhase === 'holding' || state.movePhase === 'returning'
      const color = `rgba(${holding ? MINT : BLUE}, .98)`
      const hold = state.movePhase === 'returning' ? 1 : state.hold
      const toLeft = leftSide === Math.PI ? -1 : 1
      if (state.move === 'shrug') {
        // Both sides climb from the shoulders and meet over the head.
        for (const side of [-1, 1]) {
          const start = side < 0 ? Math.PI * 0.82 : Math.PI * 0.18
          const length = Math.PI * (0.36 * reached + 0.32 * hold)
          if (side < 0) ring(r, start, start + length, color, 9, 20)
          else ring(r, start - length, start, color, 9, 20)
        }
        return
      }
      const side = state.side === 'left' ? toLeft : state.side === 'right' ? -toLeft : 0
      const angle = side === 0 ? Math.PI / 2 : state.move.startsWith('tilt') ? (side < 0 ? Math.PI * 0.8 : Math.PI * 0.2) : side < 0 ? Math.PI : 0
      // Where to: small marks at both ends of the arc, and arrows that run outwards until the person moves.
      for (const end of [-1, 1]) ring(r, angle + end * Math.PI / 4 - 0.02, angle + end * Math.PI / 4 + 0.02, 'rgba(255, 255, 255, .85)', 9)
      const span = Math.PI / 2 * reached + (TAU - Math.PI / 2) * ease(hold)
      ring(r, angle - span / 2, angle + span / 2, color, 10, 22)
      if (!holding && reached < 0.75) {
        for (let i = 0; i < 3; i += 1) {
          const phase = (now / 900 + i / 3) % 1
          const distance = r * (1.16 + 0.34 * phase)
          context.save()
          context.translate(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance)
          context.rotate(angle)
          context.strokeStyle = `rgba(255, 255, 255, ${0.9 * Math.sin(Math.PI * phase)})`
          context.lineWidth = 5 * unit
          context.lineJoin = 'round'
          const size = 11 * unit
          context.beginPath(); context.moveTo(-size * 0.5, -size); context.lineTo(size * 0.5, 0); context.lineTo(-size * 0.5, size); context.stroke()
          context.restore()
        }
      }
    }
  }
}

const RANGE_MOVES = ['turnLeft', 'turnRight', 'tiltLeft', 'tiltRight'] as const

export function lessonRecord(lesson: Lesson, state: LessonState, startedAt: number, now: number): LessonSessionRecord {
  const range = Object.fromEntries(RANGE_MOVES.map((move) => [move, state.best[move] === undefined ? null : Math.round(state.best[move])])) as unknown as LessonSessionRecord['range']
  return {
    version: 1, id: createLessonSessionId(now), lessonId: lesson.id, title: lesson.title, startedAt, endedAt: now, activeMs: Math.round(state.activeMs),
    // Watching the whole lesson without moving is not a finished lesson.
    outcome: state.phase === 'done' && state.results.some((row, index) => lesson.steps[index].kind === 'moves' && row.done > 0) ? 'completed' : 'incomplete',
    steps: state.results.map(({ id, done, target }) => ({ id, done, target })), range,
  }
}

export interface RangeRow { id: typeof RANGE_MOVES[number]; title: string; degrees: number; before: number | null; share: number; beforeShare: number | null }
const RANGE_TITLES = { turnLeft: '向左转', turnRight: '向右转', tiltLeft: '向左倒', tiltRight: '向右倒' } as const
const RANGE_FULL = { turnLeft: 75, turnRight: 75, tiltLeft: 42, tiltRight: 42 } as const

/** Today's angles next to those of the last lesson that measured them. */
export function rangeRows(record: LessonSessionRecord, earlier: readonly LessonSessionRecord[]): RangeRow[] {
  return RANGE_MOVES.flatMap((id) => {
    const degrees = record.range[id]
    if (degrees === null) return []
    const before = [...earlier].sort((a, b) => b.startedAt - a.startedAt).find((row) => row.range[id] !== null)?.range[id] ?? null
    const share = (value: number) => Math.min(1, value / RANGE_FULL[id])
    return [{ id, title: RANGE_TITLES[id], degrees, before, share: share(degrees), beforeShare: before === null ? null : share(before) }]
  })
}

/** One sentence about this lesson, only compared with the person's own earlier ones. */
export function rangeLine(rows: readonly RangeRow[]): string {
  const gain = rows.flatMap((row) => (row.before === null ? [] : [{ row, more: row.degrees - row.before }])).sort((a, b) => b.more - a.more)[0]
  if (gain && gain.more >= 4) return `${gain.row.title}比上次多了 ${gain.more}°`
  const [left, right] = (['turnLeft', 'turnRight'] as const).map((id) => rows.find((row) => row.id === id)?.degrees)
  if (left !== undefined && right !== undefined && Math.abs(left - right) >= 10) return `${left < right ? '左' : '右'}边还紧一点，下次多转转这一边`
  if (gain) return '和上次差不多，稳稳的'
  return rows.length ? '第一次的角度记下了，下次和自己比' : '跟着做就很好'
}
