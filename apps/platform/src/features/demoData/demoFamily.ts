import { FAMILY_KEY, memberKey } from '../family/memberScope'
import type { FamilyMember } from '../family/familyStore'
import { historyKey, type GameResult } from '../island/session'
import { LESSON_SESSION_KEY, type LessonSessionRecord } from '../lessons/session'
import { VITALITY_STORAGE_KEY, type VitalityRecord } from '../vitality/store'

/**
 * SYNTHETIC family for the demo data switch: 妈妈 owns the records of demoRecords.ts, 爷爷 and 小宇 bring a few of their
 * own. Together they moved on six different days, none of them today: the next session lights the seventh lantern.
 */
const DAY = 86_400_000
export const DEMO_GRANDPA_ID = 'demo-grandpa'
export const DEMO_BOY_ID = 'demo-boy'

const MEMBERS: FamilyMember[] = [
  { id: DEMO_GRANDPA_ID, name: '爷爷', role: 'grandpa', createdAt: 1 },
  { id: 'local', name: '妈妈', role: 'mum', createdAt: 0 },
  { id: DEMO_BOY_ID, name: '小宇', role: 'boy', createdAt: 2 },
]

export function buildDemoFamily(now: number): Record<string, unknown> {
  const lesson = (days: number, turn: number, tilt: number): LessonSessionRecord => {
    const startedAt = now - days * DAY + 260_000
    return {
      version: 1, id: `lesson-demo-${days}`, lessonId: 'neck-shoulder', title: '三分钟颈肩课', startedAt, endedAt: startedAt + 184_000, activeMs: 178_000, outcome: 'completed',
      steps: [{ id: 'breathe', done: 3, target: 3 }, { id: 'turn', done: 4, target: 4 }, { id: 'tilt', done: 4, target: 4 }, { id: 'shrug', done: 4, target: 4 }, { id: 'look-down', done: 2, target: 2 }, { id: 'settle', done: 3, target: 3 }],
      range: { turnLeft: turn, turnRight: turn - 4, tiltLeft: tilt, tiltRight: tilt - 2 },
    }
  }
  const check = (days: number, reach: [number, number], reps: number, balance: [number, number]): VitalityRecord => {
    const startedAt = now - days * DAY
    return {
      version: 1, id: `check-demo-${days}`, startedAt, endedAt: startedAt + 96_000, level: 'steady',
      measures: { reach: { left: reach[0], right: reach[1] }, squat: { reps, depth: 0.3, evenness: 0.78 }, balance: { left: balance[0], right: balance[1], stance: 'one-leg' } },
    }
  }
  const game = (days: number, gameId: string, actionType: string, score: number, durationMs: number): GameResult => ({
    sessionId: `demo-${gameId}-${days}`, gameId, actionType, durationMs, score, accuracy: null, stability: null, playedAt: new Date(now - days * DAY + 600_000).toISOString(),
  })
  return {
    [FAMILY_KEY]: { version: 1, activeId: 'local', members: MEMBERS },
    [memberKey(VITALITY_STORAGE_KEY, DEMO_GRANDPA_ID)]: [check(3, [158, 152], 7, [8.4, 6.1]), check(5, [154, 149], 6, [6.6, 5.2])],
    [memberKey(LESSON_SESSION_KEY, DEMO_GRANDPA_ID)]: [lesson(1, 52, 28), lesson(5, 47, 25)],
    [memberKey(historyKey(), DEMO_GRANDPA_ID)]: [game(3, 'apple', 'reach', 18, 60_000)],
    [memberKey(historyKey(), DEMO_BOY_ID)]: [game(4, 'apple', 'reach', 26, 60_000), game(5, 'racing', 'racing', 1240, 92_000)],
  }
}
