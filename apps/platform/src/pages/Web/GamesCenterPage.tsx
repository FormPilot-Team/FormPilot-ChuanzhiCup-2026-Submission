import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, MapPin, Sparkles, Star } from 'lucide-react'
import { RelayOverlay, RelayPair } from '../../components/family/RelayOverlay'
import { FestivalLights, IslandDusk } from '../../components/island/FestivalLights'
import { IslandCaption, IslandFamilyBar, IslandGrowthLayers } from '../../components/island/IslandGrowth'
import { LivingIslandCanvas } from '../../components/island/LivingIslandCanvas'
import { WebShell } from '../../components/web/WebShell'
import { releaseAllAirUiCameras } from '../../features/airUi/airHandTracker'
import { useAirUi } from '../../features/airUi/airUiContextCore'
import { recordReader, recordStorage } from '../../features/demoData/recordStorage'
import { bestRelay, keepBestRelay, relayFromSearch, relayTotal, withScore, type Relay } from '../../features/family/relay'
import { ISLAND_GAMES, LOCAL_PROFILE, islandGame, readGames, saveGame, validResult, type GameLaunch, type GameResult, type IslandGame } from '../../features/island/session'
import { useIslandLife } from '../../features/island/useIslandLife'
import { useCoachVoice } from '../../features/voice/useCoachVoice'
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

/** The game shows its own result first; then the relay takes over. */
const RELAY_PAUSE_MS = 2600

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
  const [relay, setRelay] = useState<Relay | undefined>(() => typeof window === 'undefined' ? undefined : relayFromSearch(location.search))
  const [relayStop, setRelayStop] = useState<{ best: boolean }>()
  const relayTimer = useRef(0)
  const { tell, note, hush } = useCoachVoice()

  const leave = useCallback(() => {
    window.clearTimeout(relayTimer.current)
    setRelayStop(undefined)
    setRelay(undefined)
    hush()
    const child = player.current?.contentWindow as PlayerWindow | null
    child?.island?.release()
    if (location.search) window.history.replaceState(null, '', '/games')
    setActionId('')
    setLaunch(undefined)
    select(undefined)
  }, [hush])
  useEffect(() => () => window.clearTimeout(relayTimer.current), [])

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
        // In a relay the round belongs to whoever is in front of the camera.
        const playing = relay?.players[relay.turn]
        const storage = recordStorage(playing?.id)
        if (!storage) throw new Error()
        if (saveGame(storage, launch, result, now)) {
          setHistory(recent())
          setNotice((playing ? playing.name + ' · ' : '') + islandGame(result.gameId)?.title + ' · ' + result.score + ' 分，已保存')
        }
      } catch { setNotice('无法保存战绩，请检查浏览器存储空间。') }
      if (relay && relay.scores[relay.turn] === null) {
        const next = withScore(relay, result.score)
        setRelay(next)
        relayTimer.current = window.setTimeout(() => {
          setRelayStop({ best: next.turn === 1 && keepBestRelay(next.gameId, relayTotal(next)) })
          note(next.turn === 1 ? 'done' : 'stage')
          tell(next.turn === 1 ? 'relay_sum' : 'relay_next', true)
        }, RELAY_PAUSE_MS)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [launch, leave, note, relay, tell])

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

  /** Same game, next person: the finished round lets go of the camera before the new one starts. */
  function nextRound(state: Relay) {
    (player.current?.contentWindow as PlayerWindow | null)?.island?.release()
    setRelayStop(undefined)
    setNotice('')
    setRelay(state)
    setLaunch((before) => before && { ...before })
  }

  const playing = islandGame(launch?.gameId)
  if (launch && playing) return (
    <main className="relative flex h-dvh flex-col bg-slate-950 text-white" data-testid="game-running">
      <header className="flex items-center gap-4 px-4 py-2">
        <button className="flex items-center gap-2 rounded-full bg-white px-4 py-2 font-bold text-slate-900" onClick={leave} data-testid="game-return"><ArrowLeft size={18}/>返回地图</button>
        {relay ? <RelayPair players={relay.players} active={relay.turn} /> : null}
        <span role="status" className="truncate text-sm tabular-nums">{notice || (action ? playing.title + ' · 工坊动作「' + action.name + '」' : playing.title)}</span>
      </header>
      <iframe key={relay ? 'round-' + relay.turn : 'round'} className="min-h-0 w-full flex-1 border-0" ref={player} onLoad={connectAction} title={playing.title} allow="camera; fullscreen"
        data-launch={JSON.stringify(launch)} data-action={playing.action} src={'/island/' + playing.id + (['apple', 'boating', 'archery', 'racing'].includes(playing.id) ? '/title/index.html' : '/index.html') + (neon && playing.id === 'racing' ? '?skin=neon' : '')} />
      {relay && relayStop ? (
        <RelayOverlay relay={relay} best={relayStop.best} onLeave={leave}
          onNext={() => nextRound({ ...relay, turn: 1 })} onAgain={() => nextRound({ ...relay, turn: 0, scores: [null, null] })} />
      ) : null}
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
        relay={relay}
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
  relay: Relay | undefined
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
  relay,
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

  // Subscribe to Air UI hover. The map itself never follows the pointer: only its own elements move.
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
    })
  }, [airUi])

  // Warm the six small start-screen previews once the map is up, so the first hover shows at once.
  useEffect(() => {
    for (const game of ISLAND_GAMES) {
      const image = new Image()
      image.src = islandPreviewSrc(game.id)
    }
  }, [])

  const life = useIslandLife(history.length, reducedMotion)
  const activeHoverId = hoveredId ?? airHoveredId
  const previewGame = selected ? undefined : ISLAND_GAMES.find(g => g.id === activeHoverId)
  const visited = new Set(history.map(r => r.gameId))
  const visitedIds = [...visited]
  const last = history[0]

  const onPointerLeave = () => setHoveredId(null)

  // Only a chosen place (dialog open) gets a gentle push-in; hovering or moving the pointer never moves the map.
  const cameraStyle: CSSProperties = selected && !reducedMotion
    ? {
        '--map-origin-x': `${selected.x}%`,
        '--map-origin-y': `${selected.y}%`,
        '--map-zoom': '1.06',
      } as CSSProperties
    : {
        '--map-origin-x': '50%',
        '--map-origin-y': '50%',
        '--map-zoom': '1',
      } as CSSProperties

  return (
    <div
      ref={stageRef}
      className={`island-living-stage${reducedMotion ? ' is-reduced-motion' : ''}${life.festival ? ' is-festival' : ''}`}
      onPointerLeave={onPointerLeave}
      data-testid="island-living-stage"
    >
      {/* Floating top lightweight HUD */}
      <header className="island-hud-top">
        <div className="island-hud-pill island-hud-title">
          <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
          <h1>海岛游戏</h1>
        </div>
        <IslandFamilyBar life={life} />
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
          className={`island-camera-rig${selected ? ' is-focusing' : ''}`}
          style={cameraStyle}
        >
          <div className="island-canvas-frame">
            <div className="island-painting">
              <img
                ref={mapImgRef}
                className="island-base-img"
                src="/web-v1/game/island.png"
                alt="海岛地图"
                width="3840"
                height="2160"
              />
              <IslandGrowthLayers life={life} />
              {life.festival ? <IslandDusk /> : null}
            </div>
            <LivingIslandCanvas
              orchard={life.shown.orchard}
              lighthouse={life.shown.lighthouse}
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
            {life.festival ? <FestivalLights still={reducedMotion} lighthouse={life.shown.lighthouse} /> : null}
            <IslandCaption life={life} />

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
          {relay ? <div className="rly-invite" data-testid="relay-invite"><RelayPair players={relay.players} /><p>一人一局，分数加在一起{bestRelay(relay.gameId) === null ? '' : `。你们的最好成绩 ${bestRelay(relay.gameId)} 分`}</p></div> : null}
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
          {games?.includes(selected.id) ? <button className="gc-start-button gc-dialog-action" onClick={() => start(selected)} data-testid="game-launch" data-air-target="game-launch">{relay ? `${relay.players[0].name}先来` : '开始游戏'}</button>
            : <p role="status" className="gc-dialog-status" data-testid="game-unavailable">{games ? '本机缺少此游戏包，请安装后刷新地图。' : '正在检查游戏包…'}</p>}
          <button className="gc-secondary" onClick={leave} data-testid="game-return" data-air-target="game-return">返回地图</button>
        </div>}
      </dialog>
    </div>
  )
}
