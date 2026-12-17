import { USER_STATE_PARAMS, estimatePersonalShares, personalOnsetPrior, type PersonalEpisode, type PersonalEvidence, type PersonalShares, type UserStateParams } from './userStateModel.ts'
import { PERSONAL_COUNT_REFERENCE } from './personalReference.ts'

/**
 * 因人而异：这台设备上的“个人问题画像”。
 *
 * 只保存最近 PERSONAL_MAX_EPISODES 段问题各自的 4 个数（三类问题对这段经历的相对似然、不是疲劳的权重），
 * 不保存画面、关键点、分数、动作名或时间。每次训练结束时把本次的记录加进来；下次训练开始时，
 * 引擎用它调整“问题刚出现时更像哪一类”的先验。没有记录时与决策引擎 v2 完全相同。
 * 只在本机 localStorage，可在训练面板里清除。
 */
export interface PersonalProfile {
  version: 1
  episodes: PersonalEpisode[]
  /** 参与累计的训练次数 */
  sessions: number
  updatedAt: string
}

export const PERSONAL_PROFILE_STORAGE_KEY = 'formpilot.adaptive.personalProfile.v1'
/** 只留最近这么多段：太久以前的记录自然淘汰，画像能跟着人变化 */
export const PERSONAL_MAX_EPISODES = 200
export { PERSONAL_COUNT_REFERENCE }

const round = (n: number) => Math.round(n * 1000) / 1000

export function mergeEvidence(profile: PersonalProfile | null, evidence: Readonly<PersonalEvidence> | null, now = new Date()): PersonalProfile | null {
  if (!evidence?.episodes.length) return profile
  const episodes = [...(profile?.episodes ?? []), ...evidence.episodes.map((e) => [round(e[0]), round(e[1]), round(e[2]), round(e[3])] as const)]
  return { version: 1, episodes: episodes.slice(-PERSONAL_MAX_EPISODES), sessions: (profile?.sessions ?? 0) + 1, updatedAt: now.toISOString() }
}

/** 记录的段数（按“不是疲劳”的权重计） */
export function profileEpisodes(profile: PersonalProfile | null): number {
  return profile ? profile.episodes.reduce((a, e) => a + e[3], 0) : 0
}

/**
 * 用个人画像调整后的用户状态模型参数。strength = 典型比例相当于多少段“虚拟问题段”；
 * reference = 典型的人被计成三类的比例（personalReference.ts，用来抵消计数偏差）。
 */
export function personalParams(
  profile: PersonalProfile | null, strength: number, population: Readonly<UserStateParams> = USER_STATE_PARAMS,
  reference: Readonly<PersonalShares> = PERSONAL_COUNT_REFERENCE,
): UserStateParams {
  return { ...population, onsetPrior: personalOnsetPrior(population.onsetPrior, profile?.episodes ?? [], strength, reference) }
}

/** 面板显示用：这个人三类问题的先验比例（已与全体先验合并） */
export function personalShares(profile: PersonalProfile | null, strength: number): PersonalShares {
  const prior = personalParams(profile, strength).onsetPrior
  const total = prior.TRANSIENT + prior.CUE + prior.SKILL
  return { TRANSIENT: prior.TRANSIENT / total, CUE: prior.CUE / total, SKILL: prior.SKILL / total }
}

export { estimatePersonalShares }

/** 引擎也在 Node 脚本里编译（没有 DOM 类型），所以只用 localStorage 的这三个方法 */
interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
function store(): KeyValueStore | undefined {
  try {
    return (globalThis as { localStorage?: KeyValueStore }).localStorage
  } catch {
    return undefined
  }
}

function isProfile(value: unknown): value is PersonalProfile {
  const v = value as PersonalProfile
  const unit = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
  return !!v && v.version === 1 && Array.isArray(v.episodes) && v.episodes.length <= PERSONAL_MAX_EPISODES
    && v.episodes.every((e) => Array.isArray(e) && e.length === 4 && e.every(unit))
    && typeof v.sessions === 'number' && Number.isFinite(v.sessions) && typeof v.updatedAt === 'string'
}

export function loadPersonalProfile(): PersonalProfile | null {
  try {
    const raw = store()?.getItem(PERSONAL_PROFILE_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isProfile(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function savePersonalProfile(profile: PersonalProfile): void {
  try {
    store()?.setItem(PERSONAL_PROFILE_STORAGE_KEY, JSON.stringify(profile))
  } catch {
    // 存储不可用：本次训练照常进行，只是不记住
  }
}

export function clearPersonalProfile(): void {
  try {
    store()?.removeItem(PERSONAL_PROFILE_STORAGE_KEY)
  } catch {
    // 同上
  }
}
