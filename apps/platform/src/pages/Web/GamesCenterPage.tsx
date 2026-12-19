import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, MapPin, Sparkles, Star } from 'lucide-react'
import { LivingIslandCanvas } from '../../components/island/LivingIslandCanvas'
import { WebShell } from '../../components/web/WebShell'
import { releaseAllAirUiCameras } from '../../features/airUi/airHandTracker'
import { useAirUi } from '../../features/airUi/airUiContextCore'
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

/** Still of the screen a player first sees after entering the game from this map (captured from the packaged game). */
function islandPreviewSrc(gameId: string): string {
  return '/web-v1/game/previews/' + gameId + '.webp'
}

/** Open the preview on the side of the label that has room: below for places near the top, above otherwise, and inward near the edges. */
function previewPlacement(game: IslandGame): string {
  const vertical = game.y < 45 ? 'is-below' : 'is-above'
  const horizontal = game.x < 26 ? 'is-start' : game.x > 74 ? 'is-end' : 'is-center'
  return vertical + ' ' + horizontal
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

type Workshop = typeof import('../../features/island/workshop')
type PlayerWindow = Window & { island?: { release(): void; control?: ReturnType<Workshop['workshopController']> } }

export function GamesCenterPage() {
  const [launch, setLaunch] = useState<GameLaunch>()
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState(recent)
  const [workshop, setWorkshop] = useState<Workshop>()
  const [actions, setActions] = useState<ReturnType<Workshop['playableActions']>>([])
  const [actionId, setActionId] = useState('')
  const [neon, setNeon] = useState(true)
  const [selected, select] = useState(() => typeof window === 'undefined' ? undefined : islandGame(new URLSearchParams(location.search).get('game')))
  const player = useRef<HTMLIFrameElement>(null)

  const leave = useCallback(() => {
    const child = player.current?.contentWindow as PlayerWindow | null
    child?.island?.release()
    if (location.search) window.history.replaceState(null, '', '/games')
    setActionId('')
    setLaunch(undefined)
    select(undefined)
  }, [])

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
  }, [launch, leave])

  useEffect(() => {
    if (selected?.id !== 'boating' && selected?.id !== 'archery') return
    let active = true
    void import('../../features/island/workshop').then(module => {
      if (active) {
        setWorkshop(module)
        setActions(module.playableActions())
      }
    }).catch(() => { if (active) setNotice('工坊暂不可用，仍可使用原版动作。') })
    return () => { active = false }
  }, [selected])

  const action = actions.find(item => item.id === actionId)
  function connectAction() {
    if (!workshop || !action || !launch?.binding) return
    const child = player.current?.contentWindow as PlayerWindow | null
    if (child?.island) child.island.control = workshop.workshopController(action, launch.gameId)
  }

  function start(game: IslandGame) {
    // Release site-wide Air UI camera synchronously BEFORE launching the game iframe.
    releaseAllAirUiCameras()
    setNotice('')
    setLaunch({ gameId: game.id, mode: 'play', profileId: LOCAL_PROFILE, returnUrl: '/games', binding: workshop?.gameBinding(game.id, actionId) })
  }

  const playing = islandGame(launch?.gameId)
  if (launch && playing) return (
    <main className="flex h-dvh flex-col bg-slate-950 text-white" data-testid="game-running">
      <header className="flex items-center gap-4 px-4 py-2">
        <button className="flex items-center gap-2 rounded-full bg-white px-4 py-2 font-bold text-slate-900" onClick={leave} data-testid="game-return"><ArrowLeft size={18}/>返回地图</button>
        <span role="status" className="truncate text-sm tabular-nums">{notice || (action ? playing.title + ' · 工坊动作「' + action.name + '」' : playing.title)}</span>
      </header>
      <iframe className="min-h-0 w-full flex-1 border-0" ref={player} onLoad={connectAction} title={playing.title} allow="camera; fullscreen"
        data-launch={JSON.stringify(launch)} data-action={playing.action} src={'/island/' + playing.id + '/index.html' + (neon && playing.id === 'racing' ? '?skin=neon' : '')} />
    </main>
  )

  return (
    <WebShell active="games" bare testId="web-games">
      <GamesMapView
        history={history}
        notice={notice}
        selected={selected}
        select={select}
        leave={leave}
        start={start}
        workshop={workshop}
        actions={actions}
        actionId={actionId}
        setActionId={setActionId}
        action={action}
        neon={neon}
        setNeon={setNeon}
      />
    </WebShell>
  )
}

interface GamesMapViewProps {
  history: GameResult[]
  notice: string
  selected: IslandGame | undefined
  select: (game: IslandGame | undefined) => void
  leave: () => void
  start: (game: IslandGame) => void
  workshop: Workshop | undefined
  actions: ReturnType<Workshop['playableActions']>
  actionId: string
  setActionId: (id: string) => void
  action: ReturnType<Workshop['playableActions']>[number] | undefined
  neon: boolean
  setNeon: (v: boolean) => void
}

function GamesMapView({
  history,
  notice,
  selected,
  select,
  leave,
  start,
  workshop,
  actions,
  actionId,
  setActionId,
  action,
  neon,
  setNeon,
}: GamesMapViewProps) {
  const [games, setGames] = useState<string[] | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [airHoveredId, setAirHoveredId] = useState<string | null>(null)
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotion)
  const dialog = useRef<HTMLDialogElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const rigRef = useRef<HTMLDivElement>(null)
  const mapImgRef = useRef<HTMLImageElement>(null)
  const airUi = useAirUi()

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReducedMotion(query.matches)
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    let active = true
    packages().catch(() => []).then(ids => { if (active) setGames(ids) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (selected) dialog.current?.showModal()
    else dialog.current?.close()
  }, [selected])

  // Subscribe to Air UI hover + gentle parallax follow (zero React re-renders for parallax movement).
  useEffect(() => {
    if (!airUi || airUi.status !== 'active') {
      setAirHoveredId(null)
      return
    }
    let lastMatch: string | null = null
    return airUi.subscribeFrame((frame) => {
      const target = frame.click.hoveredTargetId ?? ''
      let matched: string | null = null
      if (target.startsWith('island-place-')) {
        matched = target.slice('island-place-'.length)
      }
      if (matched !== lastMatch) {
        lastMatch = matched
        setAirHoveredId(matched)
      }
      if (!reducedMotion && frame.present && frame.click.pointer && rigRef.current) {
        const px = (frame.click.pointer.x - 0.5) * -18
        const py = (frame.click.pointer.y - 0.5) * -12
        rigRef.current.style.setProperty('--map-pan-x', `${px.toFixed(1)}px`)
        rigRef.current.style.setProperty('--map-pan-y', `${py.toFixed(1)}px`)
      }
    })
  }, [airUi, reducedMotion])

  // Warm the six small start-screen previews once the map is up, so the first hover shows at once.
  useEffect(() => {
    for (const game of ISLAND_GAMES) {
      const image = new Image()
      image.src = islandPreviewSrc(game.id)
    }
  }, [])

  const activeHoverId = hoveredId ?? airHoveredId
  const focusGame = selected ?? ISLAND_GAMES.find(g => g.id === activeHoverId)
  const previewGame = selected ? undefined : ISLAND_GAMES.find(g => g.id === activeHoverId)
  const visited = new Set(history.map(r => r.gameId))
  const visitedIds = [...visited]
  const last = history[0]

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || !rigRef.current || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    const nx = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5
    const ny = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5
    rigRef.current.style.setProperty('--map-pan-x', `${(-nx * 16).toFixed(1)}px`)
    rigRef.current.style.setProperty('--map-pan-y', `${(-ny * 10).toFixed(1)}px`)
  }

  const onPointerLeave = () => {
    setHoveredId(null)
    if (rigRef.current) {
      rigRef.current.style.setProperty('--map-pan-x', '0px')
      rigRef.current.style.setProperty('--map-pan-y', '0px')
    }
  }

  const cameraStyle: CSSProperties = focusGame && !reducedMotion
    ? {
        '--map-origin-x': `${focusGame.x}%`,
        '--map-origin-y': `${focusGame.y}%`,
        '--map-zoom': selected ? '1.11' : '1.045',
      } as CSSProperties
    : {
        '--map-origin-x': '50%',
        '--map-origin-y': '50%',
        '--map-zoom': '1',
      } as CSSProperties

  return (
    <div
      ref={stageRef}
      className={`island-living-stage${reducedMotion ? ' is-reduced-motion' : ''}`}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      data-testid="island-living-stage"
    >
      {/* Floating top lightweight HUD */}
      <header className="island-hud-top">
        <div className="island-hud-pill island-hud-title">
          <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
          <h1>海岛游戏</h1>
        </div>
        <div className="island-hud-pill island-hud-status">
          <span role="status" data-testid="games-service" className="tabular-nums">
            {notice || (games === null ? '正在检查体感游戏服务…' : games.length ? '已点亮 ' + games.filter(id => visited.has(id)).length + ' / ' + games.length + ' 个地点' : '本机未安装海岛游戏包')}
          </span>
        </div>
      </header>

      {/* Full-bleed living map viewport */}
      <section className="island-map" aria-label="选择岛上的地点">
        <div
          ref={rigRef}
          className={`island-camera-rig${focusGame ? ' is-focusing' : ''}`}
          style={cameraStyle}
        >
          <div className="island-canvas-frame">
            <img
              ref={mapImgRef}
              className="island-base-img"
              src="/web-v1/game/island.png"
              alt="海岛地图"
              width="3840"
              height="2160"
            />
            <LivingIslandCanvas
              imageRef={mapImgRef}
              visitedIds={visitedIds}
              hoveredGameId={activeHoverId}
              reducedMotion={reducedMotion}
            />
            <svg aria-hidden="true" className="island-polygon-layer" viewBox="0 0 3840 2160">
              <defs>
                <filter id="island-zone-soft" x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur stdDeviation="34" />
                </filter>
              </defs>
              {ISLAND_GAMES.map(game => {
                const isLit = visited.has(game.id)
                const isHov = activeHoverId === game.id || selected?.id === game.id
                return (
                  <polygon
                    key={game.id}
                    points={game.points}
                    className={`island-zone${isLit ? ' is-lit' : ' is-unlit'}${isHov ? ' is-hovered' : ''}`}
                    onMouseEnter={() => setHoveredId(game.id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === game.id ? null : prev))}
                    onClick={() => select(game)}
                  />
                )
              })}
            </svg>
            <div className="island-sea-blend" aria-hidden="true" />

            {ISLAND_GAMES.map(game => {
              const isLit = visited.has(game.id)
              const isHov = activeHoverId === game.id || selected?.id === game.id
              return (
                <button
                  key={game.id}
                  type="button"
                  className={`island-place${isLit ? ' is-lit' : ' is-unlit'}${isHov ? ' is-hovered' : ''}`}
                  style={{ left: game.x + '%', top: game.y + '%' }}
                  onMouseEnter={() => setHoveredId(game.id)}
                  onMouseLeave={() => setHoveredId((prev) => (prev === game.id ? null : prev))}
                  onFocus={() => setHoveredId(game.id)}
                  onBlur={() => setHoveredId((prev) => (prev === game.id ? null : prev))}
                  onClick={() => select(game)}
                  data-testid={'game-start-' + game.id}
                  data-air-target={'island-place-' + game.id}
                >
                  {isLit ? <Star size={18} fill="currentColor" aria-label="已点亮" /> : <MapPin size={18} />}
                  <span data-testid={'game-card-' + game.id}>{game.title}</span>
                </button>
              )
            })}

            {previewGame ? (
              <div
                key={previewGame.id}
                className={`island-preview ${previewPlacement(previewGame)}`}
                style={{ left: previewGame.x + '%', top: previewGame.y + '%' }}
                aria-hidden="true"
                data-testid="island-preview"
                data-game={previewGame.id}
              >
                <div className="island-preview-card">
                  <div className="island-preview-shot">
                    <img src={islandPreviewSrc(previewGame.id)} alt="" width="960" height="542" decoding="async" />
                  </div>
                  <div className="island-preview-caption">
                    <strong>{previewGame.title}</strong>
                    <span>{visited.has(previewGame.id) ? '已点亮 · 再玩一局' : (previewGame.place === previewGame.title ? '' : previewGame.place + ' · ') + '点击进入'}</span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Floating bottom lightweight HUD */}
      <footer className="island-hud-bottom">
        <div className="island-hud-pill island-hud-footer tabular-nums">
          <span>{last ? '最近一局 · ' + islandGame(last.gameId)?.title + '  ' + last.score + ' 分 · ' + Math.round(last.durationMs / 1000) + ' 秒' : '选择一个地点，完成一局点亮它。'}</span>
          <span className="island-hud-sep" aria-hidden="true">·</span>
          <span>战绩保存在本机，不计入训练评分。</span>
        </div>
      </footer>

      <dialog ref={dialog} className="gc-dialog" aria-labelledby="game-dialog-title" onCancel={leave} data-testid="game-dialog">
        {selected && <div className="gc-dialog-inner">
          <div className="gc-dialog-head">
            <div><p className="gc-dialog-kicker">{selected.place}</p><h2 className="gc-dialog-title" id="game-dialog-title">{selected.title}</h2></div>
            <button className="gc-dialog-close" aria-label="关闭" onClick={leave}>×</button>
          </div>
          <p className="gc-dialog-copy">请留出活动空间，量力而行。摄像头画面仅在本机处理。</p>
          {(selected.id === 'boating' || selected.id === 'archery') && workshop && (
            actions.length ? <div className="my-3">
              <label className="flex items-center gap-2 text-sm">操控动作
                <select data-testid="island-action" className="min-w-0 flex-1 rounded-lg border p-2" value={actionId} onChange={event => setActionId(event.target.value)}>
                  <option value="">原版动作</option>
                  {actions.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              {action && <p className="gc-dialog-copy">按原提示完成校准。开局后，每完成一次合格的「{action.name}」{selected.id === 'boating' ? '交替划一桨。' : '触发一次游戏发射。'}</p>}
            </div> : <a className="text-sm underline" href="/workshop">去动作工坊创建操控动作</a>
          )}
          {selected.id === 'racing' && <label className="my-3 flex items-center gap-3 text-sm">
            赛车画风
            <select className="rounded-lg border p-2" value={neon ? 'neon' : 'original'} onChange={event => setNeon(event.target.value === 'neon')}>
              <option value="neon">海岛手绘</option>
              <option value="original">原版</option>
            </select>
          </label>}
          {games?.includes(selected.id) ? <button className="gc-start-button gc-dialog-action" onClick={() => start(selected)} data-testid="game-launch" data-air-target="game-launch">开始游戏</button>
            : <p role="status" className="gc-dialog-status" data-testid="game-unavailable">{games ? '本机缺少此游戏包，请安装后刷新地图。' : '正在检查游戏包…'}</p>}
          <button className="gc-secondary" onClick={leave} data-testid="game-return" data-air-target="game-return">返回地图</button>
        </div>}
      </dialog>
    </div>
  )
}
