import type { GuidePainter } from '../../components/pose/PoseOverlay'
import { atEase, pulse, type CoachPose } from '../particleCoach/pose'
import { LANDMARK_INDEX as L, type PoseFrame } from '../pose/types'
import { BALANCE, REACH, SQUAT } from './measure'
import type { CheckEvent, CheckSnapshot, CheckStage } from './protocol'

/** What the check says, shows and draws at each moment. The measuring itself is in protocol.ts. */
export const STAGE_TITLES: Readonly<Record<CheckStage, string>> = { reach: '举手', squat: '下蹲', balance: '站稳' }

/** Recorded lines per event; the ones that interrupt are what the person has to act on now. */
export const CHECK_VOICE: Readonly<Partial<Record<CheckEvent, { lines: readonly string[]; interrupt?: boolean }>>> = {
  'intro-reach': { lines: ['chk_reach'], interrupt: true },
  'intro-squat': { lines: ['chk_squat'] },
  'intro-balance': { lines: ['chk_balance'] },
  'squat-go': { lines: ['start'], interrupt: true },
  'squat-half': { lines: ['chk_half'] },
  'squat-last': { lines: ['chk_last'] },
  'balance-on': { lines: ['chk_hold'], interrupt: true },
  'balance-half': { lines: ['chk_more'] },
  'balance-lost': { lines: ['chk_again'], interrupt: true },
  'balance-swap': { lines: ['chk_swap'], interrupt: true },
  'balance-two-feet': { lines: ['chk_two_feet'], interrupt: true },
  lost: { lines: ['lost'], interrupt: true },
  back: { lines: ['chk_back'], interrupt: true },
  done: { lines: ['chk_done'], interrupt: true },
}
export const CHECK_WELCOME = ['chk_place'] as const

export interface CheckWords { word: string; line: string; tone: 'info' | 'success' | 'warning' }

/** One big word and one line, readable from the other end of the room. */
export function checkWords(state: CheckSnapshot): CheckWords {
  if (state.phase === 'done') return { word: '测完了', line: '看看今天的牌', tone: 'success' }
  if (state.phase === 'place' || !state.visible) {
    if (state.framing === 'none') return { word: '站到画面里', line: '退到能看见全身的地方', tone: 'warning' }
    if (state.framing === 'upper') return { word: '再退一点', line: '让我看到你的全身', tone: 'warning' }
    return { word: '站直不动', line: '马上开始', tone: 'info' }
  }
  if (state.phase === 'intro') {
    return {
      reach: { word: '举手', line: '双手慢慢举到最高，做三次', tone: 'info' as const },
      squat: { word: '下蹲', line: '二十秒，能做几个做几个', tone: 'info' as const },
      balance: { word: '站稳', line: state.twoFeet ? '双脚站直，十秒' : '抬起一只脚，站十秒，可以扶椅子', tone: 'info' as const },
    }[state.stage]
  }
  if (state.phase === 'swap') return { word: '换另一只脚', line: '再站十秒', tone: 'info' }
  if (state.stage === 'reach') return Math.min(state.arms.left, state.arms.right) >= REACH.sure ? { word: '到顶了', line: '慢慢放下来', tone: 'success' } : { word: '举高', line: '能举多高举多高', tone: 'info' }
  if (state.stage === 'squat') return state.drop >= SQUAT.down ? { word: '站起来', line: `还有 ${state.secondsLeft} 秒`, tone: 'success' } : { word: '蹲下去', line: `还有 ${state.secondsLeft} 秒`, tone: 'info' }
  if (state.holding) return { word: '稳住', line: '看着前面一个点', tone: 'success' }
  return { word: state.twoFeet ? '双脚站直' : '抬起一只脚', line: '可以扶着椅子', tone: 'info' }
}

/** The particle coach does each movement at an unhurried pace, a beat ahead of the person. */
export function checkDemo(state: CheckSnapshot, time: number): CoachPose {
  const rest = atEase(time)
  if (state.phase === 'done') return { ...rest, armLeft: 150, armRight: 150 }
  // Hello while the person finds the place.
  if (state.phase === 'place') return { ...rest, armRight: 128 + 16 * Math.sin(time / 190) }
  if (state.stage === 'reach') { const up = 176 * pulse(time, 3400, 0.36, 0.16, 0.34); return { ...rest, armLeft: Math.max(4, up), armRight: Math.max(4, up) } }
  if (state.stage === 'squat') { const down = pulse(time, 2500, 0.38, 0.08, 0.36); return { ...rest, squat: down * 0.92, reach: down * 78, yaw: 46 } }
  if (state.twoFeet) return { ...rest, armLeft: 6, armRight: 6 }
  const lift = state.phase === 'swap' ? 0 : 1
  return { ...rest, armLeft: 32 * lift + 4, armRight: 32 * lift + 4, ...(state.side === 1 ? { liftRight: lift } : { liftLeft: lift }) }
}

const MINT = 'rgba(145, 230, 210, .95)'
const BLUE = 'rgba(148, 205, 255, .95)'
const SOFT = 'rgba(255, 255, 255, .22)'

/** The measurement drawn on the person: the arc of the arms, how deep the hips go, the time on one foot. */
export function paintCheck(state: CheckSnapshot, frame: PoseFrame | null): GuidePainter | null {
  if (!frame || state.phase === 'place' || state.phase === 'done') return null
  const points = frame.landmarks
  const seen = (index: number) => (points[index]?.visibility ?? 0) >= 0.5
  return (context, at, unit) => {
    const spot = (index: number) => at(points[index])
    const between = (a: number, b: number) => { const p = spot(a), q = spot(b); return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } }
    if (!seen(L.leftShoulder) || !seen(L.rightShoulder)) return
    const left = spot(L.leftShoulder), right = spot(L.rightShoulder)
    const width = Math.hypot(left.x - right.x, left.y - right.y)
    context.lineCap = 'round'
    if (state.stage === 'reach') {
      const radius = width * 1.25
      for (const [from, angle] of [[left, state.arms.left], [right, state.arms.right]] as const) {
        const outward = from.x > (left.x + right.x) / 2 ? -1 : 1
        const turn = (degrees: number) => Math.PI / 2 + outward * ((degrees * Math.PI) / 180)
        const arc = (degrees: number, color: string, thickness: number) => {
          context.strokeStyle = color
          context.lineWidth = thickness * unit
          context.beginPath()
          context.arc(from.x, from.y, radius, turn(0), turn(Math.max(1, degrees)), outward < 0)
          context.stroke()
        }
        arc(180, SOFT, 5)
        arc(angle, angle >= REACH.sure ? MINT : BLUE, 9)
        const end = turn(Math.max(1, angle))
        context.fillStyle = '#fff'
        context.beginPath()
        context.arc(from.x + Math.cos(end) * radius, from.y + Math.sin(end) * radius, 8 * unit, 0, Math.PI * 2)
        context.fill()
      }
      return
    }
    if (!seen(L.leftHip) || !seen(L.rightHip)) return
    const hip = between(L.leftHip, L.rightHip)
    if (state.stage === 'squat') {
      const height = width * 1.7
      const x = Math.max(left.x, right.x) + width * 0.95
      const top = hip.y - height * (state.drop / (SQUAT.down * 1.9))
      const share = Math.min(1, state.drop / SQUAT.down)
      context.lineWidth = 14 * unit
      context.strokeStyle = SOFT
      context.beginPath(); context.moveTo(x, top); context.lineTo(x, top + height * 0.55); context.stroke()
      context.strokeStyle = share >= 1 ? MINT : BLUE
      context.beginPath(); context.moveTo(x, top); context.lineTo(x, top + height * 0.55 * Math.max(0.02, share)); context.stroke()
      context.fillStyle = '#fff'
      context.beginPath(); context.arc(x, top + height * 0.55 * share, 10 * unit, 0, Math.PI * 2); context.fill()
      return
    }
    if (state.phase !== 'run') return
    // A ring on the floor under the standing foot fills up with the seconds.
    const foot = state.twoFeet || !state.stance ? between(L.leftAnkle, L.rightAnkle) : spot(state.stance === 'left' ? L.leftAnkle : L.rightAnkle)
    if (!Number.isFinite(foot.x)) return
    const radius = width * 0.75
    const draw = (share: number, color: string, thickness: number) => {
      context.strokeStyle = color
      context.lineWidth = thickness * unit
      context.beginPath()
      context.ellipse(foot.x, foot.y + width * 0.12, radius, radius * 0.3, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share)
      context.stroke()
    }
    draw(1, SOFT, 6)
    if (state.progress > 0) draw(Math.min(0.9999, state.progress), state.holding ? MINT : BLUE, 11)
    if (state.holding) {
      const drift = Math.max(-1, Math.min(1, state.sway / BALANCE.twoFeetSway))
      context.fillStyle = Math.abs(drift) > 0.75 ? '#ffca73' : '#fff'
      context.beginPath(); context.arc(hip.x, hip.y, 9 * unit, 0, Math.PI * 2); context.fill()
      context.strokeStyle = 'rgba(255, 255, 255, .5)'
      context.lineWidth = 2.5 * unit
      context.setLineDash([7 * unit, 9 * unit])
      context.beginPath(); context.moveTo(hip.x, hip.y + 12 * unit); context.lineTo(foot.x, foot.y); context.stroke()
    }
  }
}
