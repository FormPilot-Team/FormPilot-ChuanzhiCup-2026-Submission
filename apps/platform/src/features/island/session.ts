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

// Hit areas from island map 2026-12-15 v2 in the original 3840 × 2160 space. Labels sit above the landmarks.
export const ISLAND_GAMES = [
  { id: 'english-touch', title: '指尖单词探险', place: '海风绘本屋', action: 'word-touch', x: 23.91, y: 18, points: '695,330 1140,330 1140,705 695,705' },
  { id: 'color-match', title: '同色出击', place: '色彩集市', action: 'color-touch', x: 56.38, y: 28, points: '1740,455 2590,455 2590,740 1740,740' },
  { id: 'racing', title: '海边赛车道', place: '海边赛车道', action: 'racing', x: 60.29, y: 13, points: '1760,350 2020,215 2480,165 2755,315 2765,520 2620,585 2505,445 1890,445' },
  { id: 'apple', title: '摘苹果', place: '果园', action: 'reach', x: 34.69, y: 44, points: '1155,535 1565,555 1620,745 1310,920 1045,775 1055,620' },
  { id: 'boating', title: '林间划船', place: '划船码头', action: 'row', x: 53.33, y: 86, points: '1935,1605 2145,1615 2330,1860 2295,2065 1955,2110 1855,2020 1765,1825' },
  { id: 'archery', title: '林间射箭', place: '射箭场', action: 'aim', x: 14.06, y: 32, points: '390,570 560,520 695,525 695,745 385,755' },
  { id: 'lion', title: '体感狮阵', place: '狮阵戏台', action: 'lion-dance', x: 80.2, y: 46.5, points: '2650,1150 2900,980 3500,1000 3560,1250 3200,1420 2950,1380 2650,1280' },
  { id: 'wanwu', title: '万物归匣', place: '匠人工坊', action: 'sort', x: 38, y: 61.5, points: '1212,1512 1272,1440 1572,1344 1680,1440 1704,1656 1536,1776 1224,1692' },
  { id: 'rhythm', title: '节奏同行', place: '听琴亭', action: 'step-beat', x: 77.3, y: 68, points: '2796,1632 2969,1500 3144,1632 3228,1848 3096,1992 2832,1992 2652,1860' },
  { id: 'star-defense', title: '指尖星防', place: '观星台', action: 'finger-shoot', x: 40, y: 19, points: '1400,200 1470,130 1570,110 1680,150 1670,470 1560,500 1420,460' },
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
