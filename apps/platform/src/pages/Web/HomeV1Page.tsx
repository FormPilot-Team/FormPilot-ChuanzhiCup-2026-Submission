import { Pause, Play } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { COACH_PATH, GAMES_PATH, HISTORY_PATH, ROUTINES_PATH, SMART_TRAINING_PATH, TRAINING_CENTER_PATH } from '../../app/routes'
import { AirUiControl } from '../../components/airUi/AirUiControl'
import { FamilyDoor } from '../../components/family/FamilyDoor'
import { StatusPill, WebEmpty, WebShell } from '../../components/web/WebShell'
import { useAirUi } from '../../features/airUi/airUiContextCore'
import { familyActivities, movedToday } from '../../features/family/activity'
import { useFamily } from '../../features/family/useFamily'
import { ISLAND_GAMES } from '../../features/island/session'
import {
  entryDurationMs, entryReportPath, entryRetrainPath, formatDuration, formatEntryDate, historyEntryHeadline, historyEntryTitle,
  loadWebHistory, type WebHistoryRepositories,
} from '../../features/web/webHistory'
import { HistoryRow } from './webParts'
import '../../styles/home-issue79.css'

const ParticleOrbCanvas = lazy(() => import('../../components/airUi/ParticleOrbCanvas'))

interface HomeV1PageProps {
  repositories?: WebHistoryRepositories
  now?: number
}

/**
 * 首页 of Web V1: keep the centered product introduction and local training summaries below the hero.
 */
export function HomeV1Page({ repositories, now }: HomeV1PageProps) {
  return (
    <WebShell active="home" bare testId="web-home">
      <HomeV1Content repositories={repositories} now={now} />
    </WebShell>
  )
}

function HomeV1Content({ repositories, now }: HomeV1PageProps) {
  const [openedAt] = useState(() => Date.now())
  const clock = now ?? openedAt
  const { members } = useFamily()
  const moved = useMemo(() => movedToday(familyActivities(members, clock), clock), [members, clock])
  const history = useMemo(() => loadWebHistory(repositories, clock), [repositories, clock])
  const { summary, finished } = history
  const latest = finished[0]
  const latestDuration = latest ? entryDurationMs(latest) : null
  const [orbPlaying, setOrbPlaying] = useState(false)
  const orbVideo = useRef<HTMLVideoElement>(null)
  const [metricsExpanded, setMetricsExpanded] = useState(false)
  const [webglFailed, setWebglFailed] = useState(false)
  const airUi = useAirUi()

  const showParticles = airUi?.status === 'active' && !airUi.reducedMotion && !webglFailed

  const handleWebGlError = useCallback(() => {
    setWebglFailed(true)
  }, [])

  useEffect(() => {
    const video = orbVideo.current
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const applyPreference = () => {
      if (motion.matches || showParticles) video?.pause()
      else void video?.play().catch(() => undefined)
    }
    applyPreference()
    motion.addEventListener('change', applyPreference)
    return () => motion.removeEventListener('change', applyPreference)
  }, [showParticles])

  const toggleOrb = () => {
    const video = orbVideo.current
    if (video?.paused) void video.play().catch(() => undefined)
    else video?.pause()
  }

  return (
    <>
      <div className={`fh-home fh-page fh-landing${showParticles ? ' is-air-particles' : ''}`} id="fh-landing" data-orb-mode={showParticles ? 'particles' : 'video'}>
        <video
          ref={orbVideo}
          className="fh-orb-video"
          style={showParticles ? { opacity: 0 } : undefined}
          loop
          muted
          playsInline
          preload="none"
          onPlay={() => setOrbPlaying(true)}
          onPause={() => setOrbPlaying(false)}
          aria-hidden="true"
          data-testid="home-orb-animation"
        >
          <source src="/web-v1/powder-blue-orb-loop.mp4" type="video/mp4" />
        </video>
        {showParticles ? (
          <Suspense fallback={null}>
            <ParticleOrbCanvas variant="home" className="fp-air-orb-home" testId="home-particle-orb" onWebGlError={handleWebGlError} />
          </Suspense>
        ) : null}
        <div className="fh-line-ornament" aria-hidden="true" data-testid="home-line-ornament" />
        <section className="fh-hero" aria-label="FormPilot 首页">
          <div className="fh-hero-copy">
            <div className="fh-eyebrow">居家运动训练</div>
            <h1>
              <img className="fh-wordmark" src="/web-v1/formpilot-wordmark.png" alt="FormPilot" width="3130" height="470" fetchPriority="high" />
              <span className="fh-subline"><em>智能动作教练</em></span>
            </h1>
            <p>跟练热身与传统功法，通过摄像头获得实时动作反馈，练完可查看训练报告。</p>
            <a className="fh-primary" href={TRAINING_CENTER_PATH} data-testid="home-get-started" data-air-target="home-start">开始训练 <span aria-hidden="true">→</span></a>
            <div>
              <AirUiControl placement="home" />
            </div>
            <FamilyDoor movedToday={moved} />
          </div>
          <div className="fh-trust" data-testid="home-trust">{summary.finishedCount > 0 ? <>本机已完成 <b>{summary.finishedCount} 次训练</b> · 每天坚持一点，身体就会回应</> : <>完成第一次训练后，这里会出现你的变化 · 每天坚持一点，身体就会回应</>}</div>
        </section>
        {!showParticles ? (
          <button className="fh-animation-toggle" type="button" onClick={toggleOrb} aria-label={orbPlaying ? '暂停背景动画' : '播放背景动画'}>
            {orbPlaying ? <Pause aria-hidden="true" size={16} /> : <Play aria-hidden="true" size={16} />}
          </button>
        ) : null}
      </div>

      <div className="page fpw-home-below">
        <div className="section-head"><div><h2>今天练什么</h2><p>从四个板块里选一个开始。</p></div></div>
        <section className="quick-grid" aria-label="快捷入口">
          <a className="quick-card glass card accent-blue" href={TRAINING_CENTER_PATH} data-testid="home-quick-training" data-air-target="home-quick-training"><div className="mini-icon" aria-hidden="true">✦</div><h3>训练中心</h3><p>智能训练、自由训练和<span data-testid="home-card-actions">我的动作</span>。</p><span className="arrow" aria-hidden="true">→</span></a>
          <a className="quick-card glass card accent-violet" href={ROUTINES_PATH} data-testid="home-quick-routines" data-air-target="home-quick-routines"><div className="mini-icon" aria-hidden="true">◒</div><h3>功法训练</h3><p>八段锦、太极拳、五禽戏、易筋经。</p><span className="arrow" aria-hidden="true">→</span></a>
          <a className="quick-card glass card accent-coral" href={GAMES_PATH} data-testid="home-quick-games" data-air-target="home-quick-games"><div className="mini-icon" aria-hidden="true">◈</div><h3>游戏中心</h3><p>一座小岛，{ISLAND_GAMES.length} 个地点，全身都能玩。</p><span className="arrow" aria-hidden="true">→</span></a>
          <a className="quick-card glass card accent-lime" href={COACH_PATH} data-testid="home-quick-coach" data-air-target="home-quick-coach"><div className="mini-icon" aria-hidden="true">✧</div><h3>智能教练</h3><p>填写画像，获得功法、章节和游戏建议。</p><span className="arrow" aria-hidden="true">→</span></a>
        </section>

        <div className="section-head"><div data-testid="home-card-today"><h2>今日训练摘要</h2><p>只统计本机已完成的训练。</p></div>{history.unavailable ? <StatusPill tone="coral">部分记录读取失败</StatusPill> : null}</div>
        <section className={`metrics${metricsExpanded ? ' is-expanded' : ' is-collapsed'}`} aria-label="今日训练摘要" data-testid="home-metrics">
          <button
            className="metric metric-toggle glass card"
            type="button"
            aria-expanded={metricsExpanded}
            aria-controls={metricsExpanded ? 'home-metrics-additional' : undefined}
            aria-label={`${metricsExpanded ? '收起' : '展开'}训练摘要。${latest ? `本周训练 ${summary.weekCount} 次` : '还没有训练记录'}`}
            data-testid="home-metric-toggle"
            data-air-target="home-metric-toggle"
            onClick={() => setMetricsExpanded((expanded) => !expanded)}
          >
            <div className="metric-top"><span>本周训练次数</span><span className="metric-icon" aria-hidden="true">{metricsExpanded ? '−' : '+'}</span></div>
            <div className={latest ? 'metric-value' : 'metric-empty'} data-testid="home-card-week">{latest ? summary.weekCount : '还没有训练记录'}</div>
          </button>
          {metricsExpanded ? (
            <div className="metrics-additional" id="home-metrics-additional" data-testid="home-metrics-additional" role="group" aria-label="更多训练摘要">
              <div className="metric glass card" data-testid="home-card-streak"><div className="metric-top"><span>连续训练天数</span><span className="metric-icon" aria-hidden="true">◷</span></div><div className="metric-value">{latest ? history.streakDays : '—'}</div></div>
              <div className="metric glass card" data-testid="home-card-total"><div className="metric-top"><span>累计完成</span><span className="metric-icon" aria-hidden="true">◒</span></div><div className="metric-value">{latest ? summary.finishedCount : '—'}</div></div>
              <div className="metric glass card" data-testid="home-card-latest"><div className="metric-top"><span>最近一次时长</span><span className="metric-icon" aria-hidden="true">⌁</span></div><div className="metric-value metric-duration">{latest ? formatDuration(latestDuration) : '—'}</div></div>
            </div>
          ) : null}
        </section>

        <section className="two-col" style={{ marginTop: 15 }}>
          <div className="continue-card glass card" data-testid="home-continue">
            <div className="panel-title" style={{ marginBottom: 0 }}><div><h3>继续训练</h3><p>{latest ? '带着上次的重点再练一次。' : '完成第一次训练后，这里会出现你的变化。'}</p></div>{latest ? <StatusPill tone="mint">可继续</StatusPill> : null}</div>
            {latest ? (
              <>
                <div className="continue-inner"><div className="continue-copy" data-testid="home-card-report"><h3>{historyEntryTitle(latest)}</h3><p className="tiny">{formatEntryDate(latest.startedAt)} · {formatDuration(latestDuration)} · {historyEntryHeadline(latest)}</p></div></div>
                <div className="report-actions"><a className="btn btn-primary" href={entryRetrainPath(latest)} data-testid="home-continue-retrain" data-air-target="home-continue-retrain">带着重点再练一次</a><a className="btn btn-secondary" href={entryReportPath(latest)} data-testid="home-continue-report" data-air-target="home-continue-report">查看报告</a></div>
              </>
            ) : (
              <div className="report-actions"><a className="btn btn-primary" href={SMART_TRAINING_PATH} data-testid="home-first-training" data-air-target="home-first-training">开始智能训练</a><a className="btn btn-secondary" href={ROUTINES_PATH} data-air-target="home-browse-routines">浏览功法</a></div>
            )}
          </div>
          <div className="tip-card glass card" data-testid="home-recommend">
            <div className="tip-mark" aria-hidden="true">✧</div>
            <strong>今日推荐</strong>
            <p>{latest ? `上次完成「${historyEntryTitle(latest)}」。在智能教练填写画像，获取下一步的功法章节与游戏建议。` : '还没有训练记录。在智能教练填写目标与关注部位，先获得一份规则推荐。'}</p>
            <a className="btn btn-dark" style={{ marginTop: 16 }} href={COACH_PATH} data-testid="home-recommend-coach" data-air-target="home-recommend-coach">打开智能教练 →</a>
            <div className="tip-source"><span className="pulse-dot" aria-hidden="true" />依据：{latest ? '本机最近一次训练记录 · 画像需在智能教练中填写' : '尚无训练记录，仅可按画像推荐'}</div>
          </div>
        </section>

        <div className="section-head"><div><h2>最近训练记录</h2><p>按时间倒序，点击查看报告。</p></div><a className="btn btn-ghost" href={HISTORY_PATH} data-testid="home-history-all">查看全部 →</a></div>
        <section className="panel glass card" data-testid="home-recent">
          {history.entries.length ? (
            <div className="history-list">{history.entries.slice(0, 3).map((entry) => <HistoryRow key={entry.id} entry={entry} />)}</div>
          ) : (
            <WebEmpty mark="◒" title="还没有训练记录" testId="home-recent-empty" action={<a className="btn btn-primary" href={TRAINING_CENTER_PATH} data-air-target="home-empty-training">去训练中心</a>}>完成第一次训练后，这里会出现你的报告与变化。FormPilot 不会显示演示趋势。</WebEmpty>
          )}
        </section>
      </div>
    </>
  )
}
