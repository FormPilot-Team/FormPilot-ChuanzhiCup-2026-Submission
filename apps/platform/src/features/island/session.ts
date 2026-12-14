import type { RecordStorage } from '../demoData/recordStorage'

export interface WorkshopControlSignal {
  actionId: string
  analog: number | null
  pulse: boolean
  holding: boolean
  holdMs: number
}

export interface GameBinding {
  gameId: string
  slots: Record<string, { actionId: string; signal: 'analog' | 'pulse' | 'holding' }>
}

export interface GameLaunch {
  gameId: string
  mode: 'play' | 'island-tour'
  profileId: string
  returnUrl: string
  binding?: GameBinding
}

export interface GameResult {
  sessionId: string
  gameId: string
  actionType: string
  durationMs: number
  score: number
  accuracy: number | null
  stability: number | null
  playedAt: string
  islandItems?: Record<string, number>
}

export const ISLAND_GAMES = [
  { id: 'english-touch', title: '指尖单词探险', place: '海风绘本屋', action: 'word-touch', x: 25, y: 25 },
  { id: 'color-match', title: '同色出击', place: '色彩集市', action: 'color-touch', x: 56, y: 28 },
  { id: 'racing', title: '城市赛车', place: '环岛公路', action: 'racing', x: 43, y: 61 },
  { id: 'apple', title: '摘苹果', place: '山麓果园', action: 'reach', x: 36, y: 38 },
  { id: 'boating', title: '林间划船', place: '西岸芦苇湾', action: 'row', x: 15, y: 52 },
  { id: 'archery', title: '林间射箭', place: '东岸广场', action: 'aim', x: 81, y: 53 },
]

export type IslandGame = typeof ISLAND_GAMES[number]
export const islandGame = (id: unknown) => ISLAND_GAMES.find(g => g.id === id)
export const LOCAL_PROFILE = 'local'
export const historyKey = (profileId = LOCAL_PROFILE) => 'formpilot.island:v1:' + encodeURIComponent(profileId)

const ratio = (v: unknown) => v === null || (typeof v === 'number' && v >= 0 && v <= 1)
export function validResult(value: unknown, now: number): value is GameResult {
  if (!value || typeof value !== 'object') return false
  const r = value as GameResult
  const game = islandGame(r.gameId)
  return !!game && (r.actionType === game.action || r.actionType === 'workshop')
    && typeof r.sessionId === 'string' && /^[\w-]{1,100}$/.test(r.sessionId)
    && Number.isSafeInteger(r.durationMs) && r.durationMs >= 0 && r.durationMs <= 86400000
    && Number.isFinite(r.score) && Math.abs(r.score) <= 1e9 && ratio(r.accuracy) && ratio(r.stability)
    && typeof r.playedAt === 'string' && Date.parse(r.playedAt) <= now && Date.parse(r.playedAt) > 0
    && (r.islandItems === undefined || (!!r.islandItems && typeof r.islandItems === 'object'
      && !Array.isArray(r.islandItems) && Object.entries(r.islandItems).every(([k, n]) =>
        /^[a-z][a-z0-9-]{0,30}$/.test(k) && Number.isSafeInteger(n) && n >= 0)))
}

export function readGames(storage: Pick<Storage, 'getItem'>, now: number, profileId = LOCAL_PROFILE): GameResult[] {
  const raw = storage.getItem(historyKey(profileId))
  if (raw === null) return []
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows)) throw new Error('游戏记录格式异常')
  const seen = new Set<string>()
  return rows.filter((r): r is GameResult => {
    if (!validResult(r, now) || seen.has(r.sessionId)) return false
    seen.add(r.sessionId)
    return true
  }).sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt)).slice(0, 100)
}

export function saveGame(storage: RecordStorage, launch: GameLaunch, result: GameResult, now: number) {
  if (!validResult(result, now) || result.gameId !== launch.gameId) return false
  const rows = readGames(storage, now, launch.profileId)
  if (rows.some(row => row.sessionId === result.sessionId)) return false
  storage.setItem(historyKey(launch.profileId), JSON.stringify([result, ...rows].slice(0, 100)))
  return true
}
