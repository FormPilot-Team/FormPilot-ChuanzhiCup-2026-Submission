import { hasCompanionLine, say, spokenSeconds } from './pack'

/** When the coach speaks up on its own during a follow-along, and when it leaves the person in peace. */
export const COMPANION_CONFIG = Object.freeze({
  /** A breath between two lines. */
  gapMs: 400,
  /** A movement cue may cut off a line that is still being said after waiting this long. */
  cueWaitMs: 6000,
  /** Quiet this long before a praise (only while the person really keeps up). */
  praiseQuietMs: 14_000,
  /** Quiet this long before a reminder to breathe, relax or rest. */
  careQuietMs: 24_000,
  inSyncMs: 6000,
  /** After the first cue, before pointing out something on the screen. */
  hintQuietMs: 3000,
  /** Leave the end of a movement free for the next cue. */
  clearSeconds: 1.5,
  /** Half-way and nearly-done are only worth saying in a long session. */
  milestoneMinSeconds: 180,
})

const PRAISE = ['praise_4', 'praise_1', 'praise_6', 'praise_5', 'praise_2', 'praise_3'] as const
const CARE = ['care_2', 'care_1', 'care_3', 'care_4', 'care_6', 'care_5'] as const

export interface CompanionMoment {
  now: number
  /** Position in the demonstration and how fast it plays. */
  seconds: number
  rate: number
  following: boolean
  /** The latest comparison says the person keeps up with the demonstration. */
  inSync: boolean
  /** Something is being said right now. */
  speaking: boolean
}

export interface CompanionPrompt {
  kind: 'guide' | 'encouragement'
  text: string
  id: string
}

export interface CompanionSpan {
  startSeconds: number
  endSeconds: number
}

/**
 * Decides what to say between the corrections: the cue at the start of each movement, praise that is earned, and care.
 * Reads the session, never changes it.
 */
export class CompanionDirector {
  private cue?: { id: string; since?: number }
  private chapterEnd = 0
  private quietSince?: number
  private inSyncSince?: number
  private praised: number
  private cared: number
  private last?: 'praise' | 'care'
  private cued = false
  private readonly said = new Set<string>()
  private sequence = 0

  /** `visit` varies the wording from one session to the next; `hint` is said once, early on. */
  constructor(private readonly span: CompanionSpan, visit = 0, private hint?: string) {
    this.praised = visit
    this.cared = visit
  }

  enter(chapter: { id: string; endSeconds: number }): void {
    this.chapterEnd = chapter.endSeconds
    this.inSyncSince = undefined
    this.cue = hasCompanionLine(chapter.id) ? { id: chapter.id } : undefined
  }

  update(moment: CompanionMoment): CompanionPrompt | null {
    const { now, following, speaking } = moment
    if (!following) {
      this.quietSince = undefined
      this.inSyncSince = undefined
      return null
    }
    if (speaking) this.quietSince = undefined
    else this.quietSince ??= now
    if (moment.inSync) this.inSyncSince ??= now
    else this.inSyncSince = undefined
    const quiet = this.quietSince === undefined ? 0 : now - this.quietSince
    const left = (this.chapterEnd - moment.seconds) / Math.max(0.1, moment.rate)

    if (this.cue) {
      this.cue.since ??= now
      const text = say(this.cue.id)
      if (left < spokenSeconds(text)) { this.cue = undefined; return null }
      if (quiet < COMPANION_CONFIG.gapMs && now - this.cue.since < COMPANION_CONFIG.cueWaitMs) return null
      this.cue = undefined
      this.cued = true
      return this.prompt('guide', text)
    }
    if (speaking) return null

    const hint = this.hint
    if (hint && this.cued && quiet >= COMPANION_CONFIG.hintQuietMs) return this.offer(say(hint), left, () => { this.hint = undefined })
    const milestone = this.milestone(moment)
    if (milestone && quiet >= COMPANION_CONFIG.gapMs * 5) return this.offer(say(milestone), left, () => { this.said.add(milestone) })

    const earned = this.inSyncSince !== undefined && now - this.inSyncSince >= COMPANION_CONFIG.inSyncMs
    if (earned && this.last !== 'praise' && quiet >= COMPANION_CONFIG.praiseQuietMs) {
      return this.offer(say(PRAISE[this.praised % PRAISE.length]), left, () => { this.praised += 1; this.last = 'praise' })
    }
    if (quiet >= (earned ? COMPANION_CONFIG.praiseQuietMs : COMPANION_CONFIG.careQuietMs)) {
      return this.offer(say(CARE[this.cared % CARE.length]), left, () => { this.cared += 1; this.last = 'care' })
    }
    return null
  }

  private milestone({ seconds, rate }: CompanionMoment): string | undefined {
    const total = this.span.endSeconds - this.span.startSeconds
    if (total < COMPANION_CONFIG.milestoneMinSeconds) return undefined
    const share = (seconds - this.span.startSeconds) / total
    const left = (this.span.endSeconds - seconds) / Math.max(0.1, rate)
    if (left <= 70 && left >= 25 && !this.said.has('almost')) return 'almost'
    if (share >= 0.5 && share < 0.65 && !this.said.has('half')) return 'half'
    return undefined
  }

  private offer(text: string, left: number, accept: () => void): CompanionPrompt | null {
    if (left < spokenSeconds(text) + COMPANION_CONFIG.clearSeconds) return null
    accept()
    return this.prompt('encouragement', text)
  }

  private prompt(kind: CompanionPrompt['kind'], text: string): CompanionPrompt {
    this.quietSince = undefined
    this.sequence += 1
    return { kind, text, id: `companion-${this.sequence}` }
  }
}
