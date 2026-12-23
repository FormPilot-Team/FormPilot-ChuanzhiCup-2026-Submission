/** Whole-body films of our digital human coach (scripts/coach/clips.py). `hold`: from here on the film repeats while a position is held. */
export type CoachClipName = 'stand' | 'reach' | 'squat' | 'balance'
export const COACH_CLIPS: Readonly<Record<CoachClipName, { hold?: number }>> = { stand: {}, reach: {}, squat: {}, balance: { hold: 1.7 } }

/** `mirrored`: the other side, for movements that have one. */
export interface CoachShow { clip: CoachClipName; mirrored?: boolean }
