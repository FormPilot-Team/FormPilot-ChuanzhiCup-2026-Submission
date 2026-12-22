import type { VitalityLevel, VitalityMeasures, VitalityRecord } from './store'

/** Today compared with oneself: the last five checks when there are any, everyday ranges the first time. */
export type PartTone = 'up' | 'same' | 'down' | 'first'
export interface VitalityPart {
  id: 'reach' | 'squat' | 'balance'
  title: string
  /** The number as people say it. */
  value: string
  line: string
  tone: PartTone
  /** 0–1 for the bar; `before` marks the usual level. */
  share: number
  before: number | null
}
export interface VitalityView { level: VitalityLevel; headline: string; detail: string; parts: VitalityPart[] }

export const LEVEL_TEXT: Readonly<Record<VitalityLevel, string>> = { great: '今天状态很好', steady: '今天很平稳', gentle: '今天轻一点' }
const HISTORY = 5

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
const round1 = (value: number) => Math.round(value * 10) / 10
const share = (value: number, from: number, to: number) => Math.max(0.06, Math.min(1, (value - from) / (to - from)))

export function reachOf(measures: VitalityMeasures): number | null { return measures.reach ? (measures.reach.left + measures.reach.right) / 2 : null }
export function balanceOf(measures: VitalityMeasures): number | null {
  const values = [measures.balance?.left, measures.balance?.right].filter((value): value is number => typeof value === 'number')
  return values.length ? mean(values) : null
}

interface Rule { up: number; down: number; good: number; fair: number }
const RULES = {
  reach: { up: 5, down: -8, good: 165, fair: 140 },
  squat: { up: 2, down: -2, good: 8, fair: 5 },
  balance: { up: 1.5, down: -2, good: 8.5, fair: 4 },
} satisfies Record<VitalityPart['id'], Rule>

function judge(value: number, before: number | null, rule: Rule): { score: number; tone: PartTone } {
  if (before === null) return { score: value >= rule.good ? 1 : value >= rule.fair ? 0 : -1, tone: 'first' }
  const change = value - before
  if (change >= rule.up) return { score: 1, tone: 'up' }
  if (change <= rule.down) return { score: -1, tone: 'down' }
  // As usual, and already at the top of the range: a good day.
  return { score: value >= rule.good ? 1 : 0, tone: 'same' }
}

export function assessVitality(measures: VitalityMeasures, history: readonly VitalityRecord[], rested = false): VitalityView {
  const past = history.filter((record) => !record.rested)
  const usual = (read: (measures: VitalityMeasures) => number | null) => {
    const values = past.map((record) => read(record.measures)).filter((value): value is number => value !== null).slice(0, HISTORY)
    return values.length ? mean(values) : null
  }
  const parts: VitalityPart[] = []
  const scores: number[] = []
  const compare = (tone: PartTone, up: string, down: string, same: string) => tone === 'up' ? up : tone === 'down' ? down : tone === 'same' ? same : '记下了，下次和今天比'

  const reach = reachOf(measures)
  if (reach !== null && measures.reach) {
    const before = usual(reachOf)
    const { score, tone } = judge(reach, before, RULES.reach)
    const uneven = Math.abs(measures.reach.left - measures.reach.right) >= 12 ? (measures.reach.left < measures.reach.right ? '，左手低一些' : '，右手低一些') : ''
    const change = before === null ? 0 : Math.abs(Math.round(reach - before))
    scores.push(score)
    parts.push({ id: 'reach', title: '举手', value: `${Math.round(reach)}°`, tone, share: share(reach, 60, 180), before: before === null ? null : share(before, 60, 180), line: compare(tone, `比平时高 ${change}°`, `比平时低 ${change}°`, '和平时一样高') + uneven })
  }
  if (measures.squat) {
    const before = usual((item) => item.squat?.reps ?? null)
    const { score, tone } = judge(measures.squat.reps, before, RULES.squat)
    const change = before === null ? 0 : Math.max(1, Math.abs(Math.round(measures.squat.reps - before)))
    scores.push(score)
    parts.push({ id: 'squat', title: '下蹲', value: `${measures.squat.reps} 次`, tone, share: share(measures.squat.reps, 0, 12), before: before === null ? null : share(before, 0, 12), line: compare(tone, `比平时多 ${change} 次`, `比平时少 ${change} 次`, '和平时一样') })
  }
  const balance = balanceOf(measures)
  if (balance !== null) {
    const before = usual(balanceOf)
    const judged = judge(balance, before, RULES.balance)
    const twoFeet = measures.balance?.stance === 'two-feet'
    const change = before === null ? 0 : round1(Math.abs(balance - before))
    scores.push(twoFeet ? Math.min(0, judged.score) : judged.score)
    parts.push({ id: 'balance', title: twoFeet ? '双脚站稳' : '单脚站稳', value: `${round1(balance)} 秒`, tone: judged.tone, share: share(balance, 0, 10), before: before === null ? null : share(before, 0, 10), line: compare(judged.tone, `比平时多 ${change} 秒`, `比平时少 ${change} 秒`, '和平时一样稳') })
  }

  const total = scores.reduce((sum, score) => sum + score, 0)
  const level: VitalityLevel = rested || (scores.length > 0 && total <= -2) || (scores.length === 1 && total < 0) ? 'gentle' : total >= 2 ? 'great' : 'steady'
  return { level, headline: LEVEL_TEXT[level], detail: detailOf(level, parts, rested), parts }
}

function detailOf(level: VitalityLevel, parts: readonly VitalityPart[], rested: boolean): string {
  if (rested) return '先歇一歇，喝口水。想动的时候，跟着呼吸光环坐着做三分钟就好。'
  if (!parts.length) return '这次没有测到，换个亮一点、能看见全身的位置再试一次。'
  const best = parts.find((part) => part.tone === 'up')
  const lower = parts.find((part) => part.tone === 'down')
  if (parts.every((part) => part.tone === 'first')) return level === 'gentle' ? '第一次的成绩记下了。今天从轻的开始，示范会放慢等你。' : '第一次的成绩记下了，明天就能和自己比。'
  if (level === 'great') return best ? `${best.title}${best.line}，今天可以多练一点。` : '每一项都稳稳的，今天可以多练一点。'
  if (level === 'gentle') return lower ? `${lower.title}${lower.line}，今天练轻一点，示范会放慢等你。` : '今天练轻一点，示范会放慢等你。'
  return best ? `${best.title}${best.line}，其他和平时差不多。` : lower ? `${lower.title}${lower.line}，其他和平时差不多。` : '和平时差不多，按自己的节奏来。'
}
