import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, MapPin, Star } from 'lucide-react'
import { WebShell } from '../../components/web/WebShell'
import { recordReader, recordStorage } from '../../features/demoData/recordStorage'
import { ISLAND_GAMES, LOCAL_PROFILE, islandGame, readGames, saveGame, validResult, type GameLaunch, type GameResult, type IslandGame } from '../../features/island/session'
import '../../styles/island.css'

async function packages(): Promise<string[]> {
  const response = await fetch('/island/games.json', { cache: 'no-store' })
  if (!response.ok) throw new Error()
  const ids = await response.json()
  return Array.isArray(ids) ? ids.filter(islandGame) : []
}

function recent() {
  try { return readGames(recordReader, Date.now()) } catch { return [] }
}

type PlayerWindow = Window & { island?: { release(): void } }
export function GamesCenterPage() {
  const [games, setGames] = useState<string[] | null>(null)
  const [selected, select] = useState(() => typeof window === 'undefined' ? undefined : islandGame(new URLSearchParams(location.search).get('game')))
  const [launch, setLaunch] = useState<GameLaunch>()
  const [history, setHistory] = useState(recent)
  const [neonReady, setNeonReady] = useState(false)
  const [neon, setNeon] = useState(false)
  const [notice, setNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const player = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    let active = true
    fetch('/island/racing/neon.json', { cache: 'no-store' }).then(r => r.json()).then(files => {
      if (active && Array.isArray(files)) setNeonReady(files.length > 0)
    }).catch(() => {})
    packages().catch(() => []).then(ids => { if (active) setGames(ids) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (selected && !launch) dialog.current?.showModal()
    else dialog.current?.close()
  }, [selected, launch])

  useEffect(() => {
    if (!launch) return
    function receive(event: MessageEvent) {
      if (!launch || event.origin !== location.origin || event.source !== player.current?.contentWindow) return
      if (event.data?.type === 'island:back') return leave()
      if (event.data?.type !== 'island:result') return
      const result: GameResult = event.data.result
      const now = Date.now()
      if (!validResult(result, now) || result.gameId !== launch.gameId) return
      try {
        const storage = recordStorage()
        if (!storage) throw new Error()
        if (saveGame(storage, launch, result, now)) {
          setHistory(recent())
          setNotice(islandGame(result.gameId)?.title + ' · ' + result.score + ' 分，已保存')
        }
      } catch { setNotice('无法保存战绩，请检查浏览器存储空间。') }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [launch])

  function start(game: IslandGame) {
    setNotice('')
    setLaunch({ gameId: game.id, mode: 'play', profileId: LOCAL_PROFILE, returnUrl: '/games' })
  }
  function leave() {
    const child = player.current?.contentWindow as PlayerWindow | null
    child?.island?.release()
    if (location.search) window.history.replaceState(null, '', '/games')
    setLaunch(undefined)
    select(undefined)
  }
  const playing = islandGame(launch?.gameId)
  if (launch && playing) return (
    <main className="flex h-dvh flex-col bg-slate-950 text-white" data-testid="game-running">
      <header className="flex items-center gap-4 px-4 py-2">
        <button className="flex items-center gap-2 rounded-full bg-white px-4 py-2 font-bold text-slate-900" onClick={leave} data-testid="game-return"><ArrowLeft size={18}/>返回地图</button>
        <span role="status" className="truncate text-sm tabular-nums">{notice || playing.title}</span>
      </header>
      <iframe className="min-h-0 w-full flex-1 border-0" ref={player} title={playing.title} allow="camera; fullscreen"
        data-launch={JSON.stringify(launch)} data-action={playing.action} src={'/island/' + playing.id + '/index.html' + (neon && playing.id === 'racing' ? '?skin=neon' : '')} />
    </main>
  )
  const visited = new Set(history.map(r => r.gameId))
  const last = history[0]
  return (
    <WebShell active="games" pageClassName="games-page" testId="web-games">
      <div className="fpw-gc">
        <div className="island-wrap">
          <header className="flex flex-wrap items-center justify-between gap-2 py-3">
            <h1 className="text-balance text-2xl font-bold">海岛游戏</h1>
            <span role="status" data-testid="games-service" className="text-sm tabular-nums">{notice || (games === null ? '正在检查体感游戏服务…' : games.length ? '已点亮 ' + games.filter(id => visited.has(id)).length + ' / ' + games.length + ' 个地点' : '本机未安装海岛游戏包')}</span>
          </header>
          <section className="island-map" aria-label="选择岛上的地点">
            <div className="relative col-span-full">
              <img src="/web-v1/game/island.png" alt="海岛地图" width="3840" height="2160"/>
              <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox="0 0 3840 2160">
                {ISLAND_GAMES.map(game => <polygon key={game.id} points={game.points} fill="transparent" className="cursor-pointer" onClick={() => select(game)} />)}
              </svg>
            </div>
            {ISLAND_GAMES.map(game => (
              <button key={game.id} type="button" className="island-place" style={{ left: game.x + '%', top: game.y + '%' }}
                onClick={() => select(game)} data-testid={'game-start-' + game.id}>
                {visited.has(game.id) ? <Star size={18} fill="currentColor" aria-label="已点亮"/> : <MapPin size={18}/>}
                <span data-testid={'game-card-' + game.id}>{game.title}</span>
              </button>
            ))}
          </section>
          <footer className="flex flex-wrap justify-between gap-2 py-3 text-sm tabular-nums">
            <span>{last ? '最近一局 · ' + islandGame(last.gameId)?.title + '  ' + last.score + ' 分 · ' + Math.round(last.durationMs / 1000) + ' 秒' : '选择一个地点，完成一局点亮它。'}</span>
            <span>战绩保存在本机，不计入训练评分。</span>
          </footer>
        </div>
        <dialog ref={dialog} className="gc-dialog" aria-labelledby="game-dialog-title" onCancel={leave} data-testid="game-dialog">
          {selected && <div className="gc-dialog-inner">
            <div className="gc-dialog-head"><div><p className="gc-dialog-kicker">{selected.place}</p><h2 className="gc-dialog-title" id="game-dialog-title">{selected.title}</h2></div>
              <button className="gc-dialog-close" aria-label="关闭" onClick={leave}>×</button></div>
            <p className="gc-dialog-copy">请留出活动空间，量力而行。摄像头画面仅在本机处理。</p>
            {selected.id === 'racing' && <label className="my-3 flex items-center gap-3 text-sm">
              赛车画风
              <select className="rounded-lg border p-2" value={neon ? 'neon' : 'original'} onChange={event => setNeon(event.target.value === 'neon')}>
                <option value="original">原版</option>
                <option value="neon" disabled={!neonReady}>{neonReady ? 'Neon' : 'Neon（未安装）'}</option>
              </select>
            </label>}
            {games?.includes(selected.id) ? <button className="gc-start-button gc-dialog-action" onClick={() => start(selected)} data-testid="game-launch">开始游戏</button>
              : <p role="status" className="gc-dialog-status" data-testid="game-unavailable">{games ? '本机缺少此游戏包，请安装后刷新地图。' : '正在检查游戏包…'}</p>}
            <button className="gc-secondary" onClick={leave} data-testid="game-return">返回地图</button>
          </div>}
        </dialog>
      </div>
    </WebShell>
  )
}
