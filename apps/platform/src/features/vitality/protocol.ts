import type { PoseFrame } from '../pose/types'
import { BALANCE, BalanceMeter, REACH, ReachMeter, SQUAT, SquatMeter, StandingGauge, bodyOf, framingOf, type Framing, type Stance } from './measure'
import type { VitalityMeasures } from './store'

/** 举手三次 → 下蹲二十秒 → 左右脚各站十秒. Hands free: it moves on by itself and waits whenever the person leaves the picture. */
export const CHECK_STAGES = ['reach', 'squat', 'balance'] as const
export type CheckStage = typeof CHECK_STAGES[number]
export type CheckPhase = 'place' | 'intro' | 'run' | 'swap' | 'done'
export type CheckEvent =
  | 'intro-reach' | 'intro-squat' | 'intro-balance' | 'rep' | 'squat-go' | 'squat-half' | 'squat-last' | 'stage-done'
  | 'balance-on' | 'balance-half' | 'balance-lost' | 'balance-swap' | 'balance-two-feet' | 'lost' | 'back' | 'done'

/** Only the squats run against the clock: their introduction is as long as the sentence that explains them. */
export const CHECK_TIMING = Object.freeze({
  placeMs: 900, feetWaitMs: 6000, introMs: { reach: 2200, squat: 5600, balance: 4600 }, reachLimitMs: 24_000, swapMs: 3000, balanceLimitMs: 19_000, noLiftMs: 8500, lostMs: 900,
})

export interface CheckSnapshot {
  stage: CheckStage
  phase: CheckPhase
  framing: Framing
  visible: boolean
  /** The one number: repetitions or seconds, and where it is going. */
  count: number
  target: number
  unit: '次' | '秒'
  /** 0–1 around the ring. */
  progress: number
  /** Seconds left while squatting. */
  secondsLeft: number
  arms: { left: number; right: number }
  drop: number
  sway: number
  holding: boolean
  stance: Stance | null
  twoFeet: boolean
  side: 1 | 2
  introMs: number
}

const MAX_STEP_MS = 200

export class VitalityCheck {
  private stage: CheckStage = 'reach'
  private phase: CheckPhase = 'place'
  /** Time in the current phase while the person was in the picture. */
  private clock = 0
  private placed = 0
  private missing = 0
  private visible = false
  private framing: Framing = 'none'
  private last?: number
  private standing = new StandingGauge()
  private reach = new ReachMeter()
  private squat?: SquatMeter
  private balance?: BalanceMeter
  private side: 1 | 2 = 1
  private held: Array<{ stance: Stance | null; seconds: number }> = []
  private twoFeet = false
  private lifted = false
  private readonly measures: VitalityMeasures = { reach: null, squat: null, balance: null }
  private events: CheckEvent[] = []

  result(): VitalityMeasures { return this.measures }
  get done(): boolean { return this.phase === 'done' }

  /** `stay`: the opening words are still being spoken, so the first movement waits. */
  push(frame: PoseFrame | null, aspect: number, now: number, stay = false): CheckEvent[] {
    this.events = []
    const dt = this.last === undefined ? 0 : Math.max(0, Math.min(MAX_STEP_MS, now - this.last))
    this.last = now
    if (this.phase === 'done') return this.events
    const body = frame ? bodyOf(frame, aspect) : null
    this.framing = body ? framingOf(body) : 'none'
    const needed = this.stage === 'reach' && this.phase !== 'place' ? this.framing !== 'none' : this.framing === 'full' || this.framing === 'knees'
    if (!body || !needed) {
      this.missing += dt
      this.placed = 0
      if (this.visible && this.missing >= CHECK_TIMING.lostMs) { this.visible = false; if (this.phase !== 'place') this.events.push('lost') }
      return this.events
    }
    this.missing = 0
    if (!this.visible) { this.visible = true; if (this.phase !== 'place') this.events.push('back') }
    this.clock += dt

    if (this.phase === 'place') {
      this.standing.push(body)
      this.placed += dt
      if (!stay && this.placed >= CHECK_TIMING.placeMs && (this.framing === 'full' || this.clock >= CHECK_TIMING.feetWaitMs)) this.intro('reach')
    } else if (this.phase === 'intro') {
      if (this.stage !== 'reach') this.standing.push(body)
      if (this.clock >= CHECK_TIMING.introMs[this.stage]) this.run()
    } else if (this.phase === 'swap') {
      if (this.clock >= CHECK_TIMING.swapMs) this.startBalance(2)
    } else if (this.stage === 'reach') {
      if (this.reach.push(body, now)) this.events.push('rep')
      // After the last one, wait for the arms to come down (or a moment) so its highest point is complete.
      const finished = this.reach.count >= REACH.target && Math.min(this.reach.live.left, this.reach.live.right) < REACH.up
      if (finished || this.clock >= CHECK_TIMING.reachLimitMs) {
        this.measures.reach = this.reach.result()
        this.next('squat')
      }
    } else if (this.stage === 'squat') {
      const before = this.clock - dt
      if (this.squat?.push(body, now)) this.events.push('rep')
      const passed = (seconds: number) => before < seconds * 1000 && this.clock >= seconds * 1000
      if (passed(SQUAT.seconds / 2)) this.events.push('squat-half')
      if (passed(SQUAT.seconds - 5)) this.events.push('squat-last')
      if (this.clock >= SQUAT.seconds * 1000) {
        this.measures.squat = this.squat?.result() ?? null
        this.next('balance')
      }
    } else this.runBalance(body, dt)
    return this.events
  }

  private intro(stage: CheckStage) {
    this.stage = stage
    this.phase = 'intro'
    this.clock = 0
    if (stage !== 'reach') this.standing = new StandingGauge()
    this.events.push(`intro-${stage}`)
  }

  private next(stage: CheckStage) {
    this.events.push('stage-done')
    this.intro(stage)
  }

  private run() {
    this.phase = 'run'
    this.clock = 0
    const base = this.standing.read()
    if (this.stage === 'squat') {
      if (!base) return this.next('balance')
      this.squat = new SquatMeter(base)
      this.events.push('squat-go')
    }
    if (this.stage === 'balance') {
      if (!base) return this.finish()
      this.startBalance(1)
    }
  }

  private startBalance(side: 1 | 2) {
    this.phase = 'run'
    this.clock = 0
    this.side = side
    this.lifted = false
    this.balance = new BalanceMeter(this.standing.read()!, this.twoFeet)
  }

  private runBalance(body: ReturnType<typeof bodyOf>, dt: number) {
    const meter = this.balance!
    const before = meter.seconds
    const was = meter.holding
    meter.push(body, dt)
    if (!was && meter.holding) { this.lifted = true; this.events.push('balance-on') }
    if (was && !meter.holding) this.events.push('balance-lost')
    if (meter.holding && before < BALANCE.seconds / 2 && meter.seconds >= BALANCE.seconds / 2) this.events.push('balance-half')
    if (!this.twoFeet && !this.lifted && this.clock >= CHECK_TIMING.noLiftMs) {
      if (this.side === 2) return this.finish()
      this.twoFeet = true
      this.events.push('balance-two-feet')
      return this.startBalance(1)
    }
    // A good hold is not cut off by the limit; a finished or tired one moves on.
    if (meter.seconds < BALANCE.seconds && (this.clock < CHECK_TIMING.balanceLimitMs || meter.holding)) return
    this.held.push({ stance: meter.stance, seconds: meter.best })
    if (this.twoFeet || this.side === 2) return this.finish()
    this.phase = 'swap'
    this.clock = 0
    this.events.push('balance-swap')
  }

  private finish() {
    if (this.stage === 'balance' && this.held.length) {
      const seconds = (value: number) => Math.round(value * 10) / 10
      const [first, second] = this.held
      if (this.twoFeet) this.measures.balance = { left: seconds(first.seconds), right: seconds(first.seconds), stance: 'two-feet' }
      else {
        const other: Stance = first.stance === 'left' ? 'right' : 'left'
        // The second hold counts for the other foot, even when the same one was used twice.
        this.measures.balance = { left: null, right: null, stance: 'one-leg', [first.stance ?? 'left']: seconds(first.seconds), ...(second ? { [other]: seconds(second.seconds) } : {}) } as VitalityMeasures['balance']
      }
    }
    this.phase = 'done'
    this.events.push('stage-done', 'done')
  }

  snapshot(): CheckSnapshot {
    const balance = this.balance
    const running = this.phase === 'run'
    const count = this.stage === 'reach' ? this.reach.count : this.stage === 'squat' ? this.squat?.reps ?? 0 : Math.floor(running ? balance?.seconds ?? 0 : 0)
    const progress = this.stage === 'reach' ? this.reach.count / REACH.target
      : this.stage === 'squat' ? (running ? this.clock / (SQUAT.seconds * 1000) : 0)
        : running ? (balance?.seconds ?? 0) / BALANCE.seconds : 0
    return {
      stage: this.stage, phase: this.phase, framing: this.framing, visible: this.visible, count, unit: this.stage === 'balance' ? '秒' : '次',
      target: this.stage === 'reach' ? REACH.target : this.stage === 'squat' ? SQUAT.seconds : BALANCE.seconds, progress: Math.min(1, progress),
      secondsLeft: this.stage === 'squat' && running ? Math.max(0, Math.ceil(SQUAT.seconds - this.clock / 1000)) : SQUAT.seconds,
      arms: this.reach.live, drop: this.squat?.drop ?? 0, sway: balance?.sway ?? 0, holding: running && Boolean(balance?.holding), stance: balance?.stance ?? null,
      twoFeet: this.twoFeet, side: this.side, introMs: this.phase === 'intro' ? this.clock : 0,
    }
  }
}
