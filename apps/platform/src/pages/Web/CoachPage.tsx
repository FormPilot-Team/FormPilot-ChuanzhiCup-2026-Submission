import { useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from 'react'
import { ArrowRight, ChevronRight, History, ListChecks, MessageSquare, Sparkles, UserRound } from 'lucide-react'
import { GAMES_PATH, HISTORY_PATH, ROUTINES_PATH } from '../../app/routes'
import { resolveCoachDecisionRuntime, type CoachDecisionRuntime, type WebCoachDecisionMode } from '../../app/coachDecisionConfig'
import { AirUiControl } from '../../components/airUi/AirUiControl'
import { CoachAgentChat, type FixedPromptItem } from '../../components/web/CoachAgentChat'
import { useCoachAgentChat } from '../../components/web/useCoachAgentChat'
import { CoachOrb } from '../../components/web/CoachOrb'
import { DigitalHumanPoseFrame } from '../../components/web/DigitalHumanPoseFrame'
import { XrayDecision } from '../../components/web/XrayPanels'
import { useXrayMode } from '../../app/xrayMode'
import { StatusPill, WebEmpty, WebShell } from '../../components/web/WebShell'
import {
  describeCoachDecisionModel, type CoachDecisionExplanation, type CoachDecisionFallbackReason, type CoachDecisionResponse,
} from '../../features/coachAgent/decisionModel/engine'
import { runCoachDecision, type CoachDataScope as DataScope, type CoachRun } from '../../features/coachAgent/runDecision'
import { COACH_DECISION_SHADOW_LOG_KEY, COACH_DECISION_SHADOW_LOG_MAX, toShadowLogEntry } from '../../features/coachAgent/decisionModel/engine/shadow'
import { FOCUS_LABELS, recommendationFocus } from '../../features/coachAgent/recommendation/engine'
import { gameLineUp } from '../../features/coachAgent/recommendation/games'
import type { CoachProfile, CoachQuestion, CoachRecommendation } from '../../features/coachAgent/recommendation/types'
import { loadCoachProfile, saveCoachProfile } from '../../features/coachLlm/profileStore'
import { parseCoachReportLink } from '../../features/coachLlm/reportLink'
import type { AgentToolContext } from '../../features/coachLlm/tools'
import { routineDigitalPoster } from '../../features/demo/useRoutinePresenter'
import type { RoutineId } from '../../features/routines/types'
import { ISLAND_HOW_TO_PLAY } from '../../features/island/howToPlay'
import { islandGame } from '../../features/island/session'

/** Option wording reused from the existing AI Coach profile form (CoachProfile v1, coachAgent/sprint). */
const GOALS = [['mobility', '肩颈活动练习'], ['upper_limb', '上肢动作练习'], ['daily', '日常锻炼'], ['rehab_support', '康复辅助']] as const
const DIFFICULTIES = [['stiffness', '肩部僵硬'], ['reach_difficulty', '抬手困难'], ['soreness', '酸痛'], ['sedentary', '久坐肩颈不适'], ['none', '暂无不适']] as const
const REGIONS = [['shoulders', '肩部'], ['neck', '颈部'], ['arms', '上肢'], ['trunk', '躯干'], ['legs', '下肢']] as const
const RISKS = [['none', '未报告以下风险'], ['acute_pain', '当前有急性或明显疼痛'], ['dizziness', '当前眩晕或站立不稳'], ['recent_injury', '近期受伤或术后']] as const

/** Exact routine poster gradients matching RoutinesV1Page.tsx */
const ROUTINE_GRADIENTS: Readonly<Record<RoutineId, { a: string; b: string; label: string }>> = {
  baduanjin: { a: '#d3e9ff', b: '#e7dcff', label: '八段锦' },
  taijiquan: { a: '#d4f1e4', b: '#d6e9ff', label: '太极拳' },
  wuqinxi: { a: '#ffe5d8', b: '#ffeec9', label: '五禽戏' },
  yijinjing: { a: '#e8dcff', b: '#d7e1ff', label: '易筋经' },
}

const GAME_GRADIENT = { a: '#d8f4ea', b: '#dcebff', label: '体感游戏' }

/** Fixed five questions (first 3 shown directly in Q&A, remaining 2 inside 「更多问题」). */
export const COACH_FIXED_QUESTIONS: ReadonlyArray<[CoachQuestion, string]> = [
  ['suitable', '我适合练什么？'],
  ['recent_issues', '最近主要问题是什么？'],
  ['next_focus', '下一阶段练什么？'],
  ['first_game', '先玩哪个游戏？'],
  ['why', '为什么这样推荐？'],
]

const INITIAL_PROFILE: CoachProfile = { version: 1, goals: [], difficulties: [], regions: [], preference: 'mixed', risk: 'none', acknowledged: false }
/** Model identity wording (matches the engine's tier label; the project owner reviewed the AI labels on 2026-11-09). */
export const EXPERIMENTAL_LABEL = '实验性模型：AI 标注训练，项目负责人已审阅标签，尚未进行独立人工或专家标注'
const SUITABILITY_NOTE = '适配度 = 校准后“标注者认为适合”的概率，只在本次候选内比较，不是医学概率或疗效判断。'

/** Why the page shows the rule recommendation instead of the model's, in user words. */
const FALLBACK_TEXT: Partial<Record<CoachDecisionFallbackReason, string>> = {
  MODEL_ABSTAINED: '模型对这种情况把握不足，已弃权并使用规则推荐。',
  INPUT_INVALID: '输入数据未通过校验，模型未运行，已使用规则推荐。',
  INVALID_AVAILABILITY: '可用内容清单未通过校验，已使用规则推荐。',
  MODEL_ERROR: '模型运行异常，已使用规则推荐。',
  OUTPUT_GUARD_REJECTED: '模型输出未通过独立安全检查，已使用规则推荐。',
  NO_CANDIDATES: '安全筛选后没有模型候选，已使用规则推荐。',
  MODEL_MISSING: '模型文件缺失，已使用规则推荐。',
  WEIGHTS_INVALID: '模型权重校验失败，已使用规则推荐。',
  MODEL_VERSION_MISMATCH: '模型版本不一致，已使用规则推荐。',
  CATALOGUE_MISMATCH: '内容目录指纹不一致，已使用规则推荐。',
  CONTENT_FEATURES_MISMATCH: '内容特征表指纹不一致，已使用规则推荐。',
  LABELS_NOT_ACCEPTED: '模型标签未被接受，已使用规则推荐。',
  MODEL_NOT_TRAINED: '模型尚未训练，已使用规则推荐。',
  EXPERIMENTAL_MODEL_NOT_APPROVED: '本构建未批准实验性模型，已使用规则推荐。',
}

type CoachView = 'profile' | 'result' | 'questions' | 'plan'

function toggle<T>(items: readonly T[], item: T): T[] { return items.includes(item) ? items.filter((value) => value !== item) : [...items, item] }

function appendShadowLog(res: CoachDecisionResponse, elapsedMs: number): void {
  try {
    const raw = window.localStorage.getItem(COACH_DECISION_SHADOW_LOG_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    const log = Array.isArray(parsed) ? parsed : []
    log.push(toShadowLogEntry(res, { at: Date.now(), elapsedMs }))
    window.localStorage.setItem(COACH_DECISION_SHADOW_LOG_KEY, JSON.stringify(log.slice(-COACH_DECISION_SHADOW_LOG_MAX)))
  } catch { /* storage unavailable: SHADOW logging is best effort and never blocks the recommendation */ }
}

export { runCoachDecision, type CoachRun } from '../../features/coachAgent/runDecision'

function itemHref(item: CoachRecommendation): { href: string | null; note?: string } {
  if (item.entry.kind === 'game') {
    const game = islandGame(item.entry.id)
    return game ? { href: `${GAMES_PATH}?game=${game.id}` } : { href: null, note: '尚未接入游戏中心' }
  }
  if (item.entry.href) return { href: item.entry.href }
  if (item.entry.kind === 'routine' && item.entry.programId) return { href: `${ROUTINES_PATH}/${item.entry.programId}` }
  return { href: null }
}

function itemVisual(item: CoachRecommendation): { kind: 'game' | 'routine'; src: string; alt: string; cover?: boolean; a: string; b: string; tag: string; programId?: RoutineId; chapterId?: string | null } | null {
  if (item.entry.kind === 'game') {
    const game = islandGame(item.entry.id)
    return game ? { kind: 'game', src: `/web-v1/game/cards/${game.id}.webp`, alt: game.title, cover: true, a: GAME_GRADIENT.a, b: GAME_GRADIENT.b, tag: '体感游戏' } : null
  }
  const programId = (item.entry.programId ?? (item.entry.kind === 'routine' ? item.entry.id : null)) as RoutineId | null
  if (programId && programId in ROUTINE_GRADIENTS) {
    const grad = ROUTINE_GRADIENTS[programId]
    const chapterId = item.entry.kind === 'chapter' ? item.entry.id : null
    return {
      kind: 'routine',
      src: routineDigitalPoster(programId),
      alt: chapterId ? `${item.entry.title}动作示意` : `${grad.label}人物图`,
      a: grad.a,
      b: grad.b,
      tag: item.entry.kind === 'chapter' ? `${grad.label} · 单式跟练` : `${grad.label} · 整套功法`,
      programId,
      chapterId,
    }
  }
  return null
}

function basisText(item: CoachRecommendation, origin: CoachDecisionResponse['decisionOrigin']): string {
  const data = item.basis === 'live_and_rules' ? '授权本机记录' : item.basis === 'synthetic_and_rules' ? '合成样例' : '自述画像'
  return origin === 'model' ? `${data} + 训练模型排序` : `${data} + 项目规则`
}

function actionLabel(item: CoachRecommendation): string {
  return item.entry.kind === 'game' ? '去玩' : item.entry.kind === 'chapter' ? '开始跟练' : '查看功法'
}

/** Signed contribution bars of the model's top features for one item. */
function ExplanationBars({ items }: { items: readonly CoachDecisionExplanation[] }) {
  const peak = Math.max(0.01, ...items.map((x) => Math.abs(x.points)))
  return (
    <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
      {items.map((x) => (
        <li key={x.feature} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) 1fr auto', gap: 10, alignItems: 'center', fontSize: 13 }}>
          <span>{x.label} <span style={{ color: 'var(--ink-soft)' }}>· {x.groupLabel}</span></span>
          <span className="fpw-explain-bar"><span style={{ left: x.points >= 0 ? '50%' : `${50 - (Math.abs(x.points) / peak) * 50}%`, width: `${(Math.abs(x.points) / peak) * 50}%`, background: x.points >= 0 ? '#16a34a' : '#e11d48' }} /></span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{x.points >= 0 ? '+' : ''}{x.points.toFixed(2)}</span>
        </li>
      ))}
    </ul>
  )
}

function RecArtwork({ item, variant }: { item: CoachRecommendation; variant: 'hero' | 'sub' }) {
  const [failed, setFailed] = useState(false)
  const vis = itemVisual(item)
  if (!vis || failed) return null
  const content = vis.kind === 'routine' && vis.programId ? (
    <DigitalHumanPoseFrame programId={vis.programId} chapterId={vis.chapterId} formLabel={item.entry.title} />
  ) : (
    <img src={vis.src} alt={vis.alt} onError={() => setFailed(true)} />
  )
  if (variant === 'hero') {
    return (
      <div className={`fpc-rec-hero-art${vis.cover ? ' is-cover' : ''}`}>
        {content}
      </div>
    )
  }
  return (
    <div className={`fpc-subrec-thumb${vis.cover ? ' is-cover' : ''}`} style={{ '--card-a': vis.a, '--card-b': vis.b } as CSSProperties}>
      {content}
    </div>
  )
}

function ShadowPanel({ response, elapsedMs }: { response: CoachDecisionResponse; elapsedMs: number }) {
  const card = useMemo(() => describeCoachDecisionModel(), [])
  const [cleared, setCleared] = useState(false)
  const exportLog = () => {
    try {
      const raw = window.localStorage.getItem(COACH_DECISION_SHADOW_LOG_KEY) ?? '[]'
      const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `coach-decision-shadow-log-${Date.now()}.json`
      link.click()
      URL.revokeObjectURL(url)
    } catch { /* nothing to export */ }
  }
  return (
    <section className="fpc-glass-card fpw-dev-panel" aria-label="SHADOW 开发面板" data-testid="coach-shadow-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div><h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>SHADOW 开发面板</h3><p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ink-soft)' }}>仅开发 / 验收构建可见。用户看到的仍是规则推荐。</p></div>
        <StatusPill tone="coral">{EXPERIMENTAL_LABEL}</StatusPill>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)' }} data-testid="coach-shadow-meta">mode {response.mode} · execution {response.execution} · fallback {response.fallbackReason ?? 'null'} · abstain {response.abstainReason ?? '—'} · confidence {response.confidence === null ? '—' : response.confidence.toFixed(2)} · {elapsedMs.toFixed(1)} ms · release {card.release} · bundle {String(card.bundleStatus)}</p>
      {response.outOfDistributionFeatures.length ? <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink-soft)' }}>分布外特征：{response.outOfDistributionFeatures.join('、')}</p> : null}
      <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
        {response.ranking.slice(0, 6).map((item) => (
          <details key={item.id} className="fpc-basis-item">
            <summary style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}><span>#{item.rank} {item.title}</span><span style={{ color: 'var(--ink-soft)' }}>适配度 {Math.round(item.suitability * 100)}%{item.inSlate ? ' · 模型组合内' : ''}</span></summary>
            <ExplanationBars items={item.explanation} />
          </details>
        ))}
        {!response.ranking.length ? <p style={{ fontSize: 13, color: 'var(--ink-soft)' }}>模型本次未运行或未产生排序（{response.execution}）。</p> : null}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <button type="button" className="fpc-btn fpc-btn-glass" onClick={exportLog}>导出 SHADOW 日志</button>
        <button type="button" className="fpc-btn fpc-btn-glass" onClick={() => { try { window.localStorage.removeItem(COACH_DECISION_SHADOW_LOG_KEY); setCleared(true) } catch { /* ignore */ } }}>{cleared ? '已清空' : '清空日志'}</button>
      </div>
    </section>
  )
}

/** Public demo only (src/publicDemo): synthetic records + a fictional user's profile, recommendation precomputed. */
export interface CoachDemoSetup { datasetNote: string; profile: CoachProfile }

export interface CoachPageProps {
  mode?: WebCoachDecisionMode
  runtime?: CoachDecisionRuntime
  storage?: Pick<Storage, 'getItem'> | null
  startInside?: boolean
  demo?: CoachDemoSetup
}

export function CoachPage({ mode, runtime: runtimeProp, storage = typeof window === 'undefined' ? null : window.localStorage, startInside = false, demo }: CoachPageProps) {
  const [runtime] = useState<CoachDecisionRuntime>(() => runtimeProp ?? (mode ? { mode, allowExperimentalModel: false, source: 'default' } : resolveCoachDecisionRuntime()))
  const [report] = useState(() => (typeof window === 'undefined' ? null : parseCoachReportLink(window.location.search)))
  const [saved] = useState(() => (demo ? null : loadCoachProfile()))
  const [intro, setIntro] = useState(() => !startInside && !saved && !(typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('view')))
  const [view, setView] = useState<CoachView>(() => {
    const requested = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view')
    if (requested === 'questions' || requested === 'result' || requested === 'plan') return requested
    return demo ? 'questions' : saved ? 'result' : 'profile'
  })
  const [askDraft] = useState(() => report?.question ?? (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('ask') ?? '').slice(0, 300)))
  const [agentRecordsConsent, setAgentRecordsConsent] = useState(false)
  const [draft, setDraft] = useState<CoachProfile>(() => demo ? { ...demo.profile } : saved ?? INITIAL_PROFILE)
  const [scope, setScope] = useState<DataScope>('profile_only')
  const [consent, setConsent] = useState(false)
  const [run, setRun] = useState<CoachRun | null>(() => demo ? runCoachDecision({ ...demo.profile }, 'profile_only', runtime, storage) : saved ? runCoachDecision(saved, 'profile_only', runtime, storage) : null)
  const [asked, setAsked] = useState<Array<{ question: CoachQuestion; at: number }>>([])
  const order = useRef(0)
  const nextOrder = () => { order.current += 1; return order.current }
  const modelCard = useMemo(() => describeCoachDecisionModel(), [])
  const xray = useXrayMode()

  const agentChat = useCoachAgentChat((): AgentToolContext => ({
    storage, now: () => Date.now(),
    recordsConsent: agentRecordsConsent,
    recommend: () => run?.response ?? null,
    decisionInput: () => (run?.response && run.response.status !== 'profile_required' ? run.input ?? null : null),
    gamesAvailable: null,
    ...(demo ? { datasetNote: demo.datasetNote } : {}),
  }), nextOrder)

  const response = run?.response ?? null
  const display = response?.display ?? null
  const result = display?.result ?? null
  const ready = response?.status === 'ready' && result !== null
  const firstChapter = ready ? result.chapters[0] : undefined
  const firstGame = ready ? result.games[0] : undefined
  const showModel = runtime.mode === 'active'
  const rankOf = (item: CoachRecommendation) => (showModel || runtime.mode === 'shadow') ? response?.ranking.find((x) => x.id === item.entry.id) : undefined

  const edit = (patch: Partial<CoachProfile>) => setDraft((value) => ({ ...value, ...patch }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!demo && draft.acknowledged) saveCoachProfile({ ...draft })
    const effectiveScope: DataScope = scope === 'local_records' && consent ? 'local_records' : 'profile_only'
    const next = runCoachDecision({ ...draft }, effectiveScope, runtime, storage)
    if (runtime.mode === 'shadow' && next.response) appendShadowLog(next.response, next.elapsedMs)
    setRun(next)
    setAsked([])
    setView('result')
  }
  const enter = (target: CoachView = 'profile') => { setIntro(false); setView(target); window.scrollTo?.({ top: 0 }) }

  if (intro) {
    return (
      <WebShell active="coach" bare testId="web-coach">
        <div className="signals-landing" data-testid="coach-intro">
          <div className="signals-wash" />
          <section className="signals-copy">
            <h1><span>FormPilot</span><span>专属智能教练</span></h1>
            <p className="signals-intro">先告诉我你的目标、困难和关注部位，再决定是否授权读取本机训练记录。我会推荐功法章节和体感游戏，并说明依据。</p>
            <button className="btn btn-dark signals-cta" type="button" onClick={() => enter('profile')} data-testid="coach-enter" data-air-target="coach-enter">开始画像 →</button>
          </section>
          <div className="signals-orb-col">
            <CoachOrb variant="stage" testId="coach-orb-stage" />
            <AirUiControl placement="coach" />
          </div>
          <aside className="signals-findings" aria-label="可以问 AI Coach 的问题">
            <div className="signals-findings-head"><h2>常见问题</h2><small>完成画像后回答</small></div>
            <div className="signals-chat-list">
              {([['suitable', '根据你的目标、部位和风险，说明适合的功法章节与体感游戏。'], ['next_focus', '结合本次推荐和已授权的本机记录，说明下一阶段的练习重点。']] as const).map(([id, preview]) => (
                <button key={id} className="signals-chat-item" type="button" onClick={() => enter('profile')} aria-label={`开始话题：${COACH_FIXED_QUESTIONS.find(([q]) => q === id)?.[1]}`} data-testid={`coach-intro-topic-${id}`} data-air-target={`coach-intro-topic-${id}`}>
                  <span className="signals-chat-subject"><strong>{COACH_FIXED_QUESTIONS.find(([q]) => q === id)?.[1]}</strong><ChevronRight size={16} strokeWidth={1.7} aria-hidden="true" /></span>
                  <span className="signals-chat-preview">{preview}</span>
                </button>
              ))}
            </div>
            <button className="btn btn-secondary" style={{ width: '100%', marginTop: 12 }} type="button" onClick={() => enter('profile')} data-air-target="coach-intro-open">进入 AI Coach →</button>
          </aside>
        </div>
      </WebShell>
    )
  }

  const fallbackText = response && response.decisionOrigin === 'rules' && response.fallbackReason ? FALLBACK_TEXT[response.fallbackReason] : undefined
  const originBadge = response
    ? response.decisionOrigin === 'model'
      ? <span className="fpc-pill fpc-pill-blue" data-testid="coach-origin">训练模型推荐</span>
      : <span className="fpc-pill fpc-pill-glass" data-testid="coach-origin">{showModel && fallbackText ? '规则推荐 · 模型已回退' : '规则推荐'}</span>
    : null

  // Ordered deduplicated recommendations: #1 Hero, #2 & #3 side-by-side image sub-cards, three games, the rest folded.
  const slate: CoachRecommendation[] = ready
    ? [...result.chapters, ...result.routines, ...result.games].filter((item, idx, arr) => arr.findIndex((x) => x.entry.id === item.entry.id) === idx)
    : []
  const profileUsed = run?.input?.profile
  const heroRec = (profileUsed?.preference === 'game' ? firstGame : undefined) ?? firstChapter ?? slate[0]
  const otherRecs = slate.filter((item) => item.entry.id !== heroRec?.entry.id && item.entry.kind !== 'game')
  const subRecs = otherRecs.slice(0, 2)
  const restRecs = otherRecs.slice(2)
  const gameRecs = ready && profileUsed && response ? gameLineUp(profileUsed, response).filter((item) => item.entry.id !== heroRec?.entry.id).slice(0, 3) : []
  const allRecs = [...slate, ...gameRecs.filter((item) => !slate.some((x) => x.entry.id === item.entry.id))]
  // Only known when the person let the coach read the records of this browser.
  const playedGames = new Set(run?.input?.gameHistory?.games.map((item) => item.gameId))
  const usedModel = response?.decisionOrigin === 'model'
  const activeModel = response?.model ?? modelCard.model
  const heroVisual = heroRec ? itemVisual(heroRec) : null

  const profilePanel = (
    <div className="fpc-pane" data-testid="coach-profile">
      <header className="fpc-pane-head">
        <div className="fpc-pane-head-left">
          <h2>画像</h2>
          <span className="fpc-pill fpc-pill-glass">个性化训练基础</span>
        </div>
        <div className="fpc-pane-head-right"><span className="tiny">本标签页保留，授权每次确认</span></div>
      </header>
      <div className="fpc-scroll">
        <form onSubmit={submit} className="fpc-profile-stack">
          <div className="fpc-profile-grid">
            <div className="fpc-glass-card">
              <fieldset className="fpc-fieldset">
                <legend><span className="fpc-step-num">01</span>训练目标<small>可多选</small></legend>
                <div className="fpc-chip-group">{GOALS.map(([value, label]) => <label key={value} className="check-chip"><input type="checkbox" checked={draft.goals.includes(value)} onChange={() => edit({ goals: toggle(draft.goals, value) })} />{label}</label>)}</div>
              </fieldset>
              <fieldset className="fpc-fieldset">
                <legend><span className="fpc-step-num">02</span>目前的困难<small>“暂无不适”不与其他项同选</small></legend>
                <div className="fpc-chip-group">{DIFFICULTIES.map(([value, label]) => <label key={value} className="check-chip"><input type="checkbox" checked={draft.difficulties.includes(value)} onChange={() => edit({ difficulties: value === 'none' ? (draft.difficulties.includes('none') ? [] : ['none']) : toggle(draft.difficulties.filter((item) => item !== 'none'), value) })} />{label}</label>)}</div>
              </fieldset>
              <fieldset className="fpc-fieldset">
                <legend><span className="fpc-step-num">03</span>关注部位<small>可多选</small></legend>
                <div className="fpc-chip-group">{REGIONS.map(([value, label]) => <label key={value} className="check-chip"><input type="checkbox" checked={draft.regions.includes(value)} onChange={() => edit({ regions: toggle(draft.regions, value) })} />{label}</label>)}</div>
              </fieldset>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="fpc-glass-card">
                <div className="fpc-step-head"><span className="fpc-step-num">04</span><strong style={{ fontSize: 14 }}>偏好方式与风险确认</strong></div>
                <div className="form-grid" style={{ marginTop: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
                  <div className="field"><label htmlFor="coach-preference">偏好方式</label><select id="coach-preference" value={draft.preference} onChange={(event) => edit({ preference: event.target.value as CoachProfile['preference'] })}><option value="mixed">功法与游戏结合</option><option value="routine">功法优先</option><option value="game">游戏优先</option></select></div>
                  <div className="field"><label htmlFor="coach-risk">当前风险情况</label><select id="coach-risk" value={draft.risk} onChange={(event) => edit({ risk: event.target.value as CoachProfile['risk'] })}>{RISKS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
                </div>
                <div className="notice" style={{ marginTop: 14 }}>如有疼痛加重、眩晕、近期受伤或术后情况，请停止训练并咨询专业人员。康复辅助内容需要医生或治疗师确认；传统章节名称不代表医学疗效。</div>
                <label className="check-chip" style={{ marginTop: 12, borderRadius: 14 }}>
                  <input type="checkbox" checked={draft.acknowledged} onChange={(event) => edit({ acknowledged: event.target.checked })} data-testid="coach-ack" />
                  我已了解：这是运动建议，不是诊断或治疗方案。
                </label>
              </div>

              <div className="fpc-glass-card">
                <fieldset className="fpc-fieldset" style={{ marginBottom: 0 }}>
                  <legend><span className="fpc-step-num">05</span>数据读取授权</legend>
                  <div className="fpc-chip-group">
                    <label className="check-chip"><input type="radio" name="coach-scope" checked={scope === 'profile_only'} onChange={() => { setScope('profile_only'); setConsent(false) }} />仅按画像</label>
                    <label className="check-chip"><input type="radio" name="coach-scope" checked={scope === 'local_records'} onChange={() => setScope('local_records')} data-testid="coach-scope-local" />使用本机功法和游戏记录（需授权）</label>
                  </div>
                  {scope === 'local_records' ? (
                    <label className="check-chip" style={{ marginTop: 12, borderRadius: 14 }}>
                      <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} data-testid="coach-consent" />
                      {demo ? '允许读取本演示内置的合成示例功法记录（虚构用户）。只读、不修改。' : '允许读取此浏览器中的功法跟练记录、最近报告分项与最近 100 局海岛战绩。战绩只在本机读取，不上传。'}
                    </label>
                  ) : null}
                </fieldset>
              </div>
            </div>
          </div>

          <div className="fpc-profile-footer">
            <span className="tiny">修改画像后请重新生成推荐</span>
            <button className="fpc-btn fpc-btn-dark" type="submit" data-testid="coach-submit">
              <span>{run ? '更新我的推荐' : '生成推荐'}</span>
              <ArrowRight size={15} strokeWidth={2} style={{ color: '#d9f54a' }} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </div>
  )

  const resultPanel = (
    <div className="fpc-pane" data-testid="coach-result">
      <header className="fpc-pane-head">
        <div className="fpc-pane-head-left">
          <h2>推荐</h2>
          {originBadge}
        </div>
        <div className="fpc-pane-head-right">
          <button type="button" className="fpc-btn fpc-btn-ghost" onClick={() => setView('questions')}>去问答调整 →</button>
        </div>
      </header>
      <div className="fpc-scroll">
        <div className="fpc-rec-stack">
          {xray && response && response.status !== 'error' && response.status !== 'profile_required' ? <XrayDecision response={response} elapsedMs={run?.elapsedMs ?? 0} /> : null}
          {run?.failed || !response ? (
            <div className="fpc-glass-card" role="alert" data-testid="coach-error">
              <p style={{ margin: 0, fontSize: 15 }}>尚未生成推荐，或上次生成未完成。请先完善画像。</p>
              <button type="button" className="fpc-btn fpc-btn-dark" style={{ marginTop: 16 }} onClick={() => setView('profile')}>前往填写画像</button>
            </div>
          ) : response.status === 'safety_hold' ? (
            <>
              <div className="fpc-glass-card" style={{ borderColor: 'rgba(255, 115, 92, 0.35)', background: 'linear-gradient(145deg, #fff5f2, #ffffff)' }} role="alert" data-testid="coach-safety-hold">
                <span className="fpc-pill fpc-pill-coral">暂停推荐</span>
                <p style={{ margin: '12px 0 0', fontSize: 16, fontWeight: 600, lineHeight: 1.6 }}>{display?.result.message}</p>
                <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink-soft)' }}>本次不展示任何功法、章节或游戏。请先停止训练，必要时咨询医生或康复治疗师。</p>
                <button type="button" className="fpc-btn fpc-btn-glass" style={{ marginTop: 16 }} onClick={() => setView('profile')}>修改画像</button>
              </div>
              {showModel ? (
                <details className="fpc-inline-fold" data-testid="coach-basis-fold">
                  <summary>
                    <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>推荐依据 · 安全护栏已生效</span>
                  </summary>
                  <div className="fpc-fold-sheet">
                    <section aria-label="决策模型" data-testid="coach-model-panel">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ fontSize: 15 }}>决策模型</strong>
                        <span className="fpc-pill fpc-pill-glass" data-testid="coach-model-state">规则回退</span>
                      </div>
                      <div className="fpc-basis-row"><span>模型版本</span><span data-testid="coach-model-id">{activeModel ? `${activeModel.id} v${activeModel.version} · 发布 ${activeModel.release}` : '未加载'}</span></div>
                      <div className="fpc-basis-row"><span>状态说明</span><span>当前画像触发安全暂停，决策模型未运行。</span></div>
                    </section>
                  </div>
                </details>
              ) : null}
            </>
          ) : response.status === 'profile_required' ? (
            <div className="fpc-glass-card" role="alert" data-testid="coach-profile-required">
              <p style={{ margin: 0, fontSize: 15 }}>{display?.result.message}</p>
              <button type="button" className="fpc-btn fpc-btn-dark" style={{ marginTop: 16 }} onClick={() => setView('profile')}>完善画像</button>
            </div>
          ) : response.status === 'error' ? (
            <div className="fpc-glass-card" role="alert" data-testid="coach-error">{response.error?.message ?? '请求无效'}</div>
          ) : response.status === 'empty' || !result || !heroRec ? (
            <WebEmpty title="当前筛选下没有可用内容" testId="coach-empty">{display?.result.message ?? '不会补造或强行替换推荐。'}</WebEmpty>
          ) : (
            <>
              {fallbackText && (showModel || response.fallbackReason === 'MODEL_ABSTAINED') ? (
                <div className="fpc-pill fpc-pill-amber" style={{ alignSelf: 'flex-start' }} data-testid={response.fallbackReason === 'MODEL_ABSTAINED' ? 'coach-abstained' : 'coach-fallback'}>
                  {fallbackText}
                </div>
              ) : null}

              {/* Hero Card (~360px): routine gradient backdrop, >=42% right full-body artwork */}
              <article
                className={`fpc-rec-hero fpw-rec${heroVisual ? '' : ' no-art'}`}
                style={heroVisual ? ({ '--hero-a': heroVisual.a, '--hero-b': heroVisual.b } as CSSProperties) : undefined}
                data-testid="coach-next-step"
              >
                <div className="fpc-rec-hero-copy" data-testid={`coach-rec-${heroRec.entry.id}`}>
                  <div className="fpc-rec-hero-tags">
                    <span className="fpc-pill fpc-pill-glass" style={{ color: '#162033' }}>
                      <Sparkles size={13} strokeWidth={1.8} style={{ color: '#4f8fdf' }} aria-hidden="true" />
                      {heroRec.entry.kind === 'game' ? '先玩这个' : '下一步练什么'}
                    </span>
                    {heroVisual ? <span className="fpc-pill fpc-pill-glass">{heroVisual.tag}</span> : null}
                  </div>
                  <h3 className="fpc-rec-hero-title">{heroRec.entry.title}</h3>
                  <p className="fpc-rec-hero-reason">{heroRec.reasons[0]?.replace(/^画像规则：/u, '') ?? heroRec.entry.movement}</p>
                  {heroRec.reasons[0] && heroRec.entry.movement ? (
                    <p className="fpc-rec-hero-cue">动作要点：{heroRec.entry.movement}</p>
                  ) : null}
                  <div className="fpc-rec-hero-cta">
                    {itemHref(heroRec).href ? (
                      <a className="fpc-btn fpc-btn-dark" href={itemHref(heroRec).href ?? undefined} data-testid="coach-start-first" data-air-target="coach-start-first">
                        <span>{actionLabel(heroRec)}</span>
                        <ArrowRight size={15} strokeWidth={2} style={{ color: '#d9f54a' }} aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="tiny">{itemHref(heroRec).note ?? '从章节进入'}</span>
                    )}
                    <button type="button" className="fpc-btn fpc-btn-glass" onClick={() => setView('profile')} data-air-target="coach-adjust-profile">调整画像</button>
                  </div>
                </div>
                <RecArtwork item={heroRec} variant="hero" />
              </article>

              <p className="fpc-rec-footnote">实验性推荐，非医学建议</p>

              {/* 2nd & 3rd recommendations: side-by-side image cards */}
              {subRecs.length ? (
                <div className="fpc-subrec-grid" aria-label="备选推荐">
                  {subRecs.map((item, idx) => {
                    const target = itemHref(item)
                    const vis = itemVisual(item)
                    return (
                      <article key={item.entry.id} className={`fpc-subrec-card fpw-rec${vis ? '' : ' no-art'}`} data-testid={`coach-rec-${item.entry.id}`}>
                        <RecArtwork item={item} variant="sub" />
                        <div className="fpc-subrec-body">
                          <div>
                            <span className="fpc-subrec-rank">{idx === 0 ? '第二推荐' : '第三推荐'}{vis ? ` · ${vis.tag}` : ''}</span>
                            <h3>{item.entry.title}</h3>
                            <p className="fpc-subrec-desc">{item.entry.movement}</p>
                          </div>
                          <div className="fpc-subrec-foot">
                            {target.href ? (
                              <a className="fpc-subrec-link" href={target.href} data-testid={`coach-go-${item.entry.id}`} data-air-target={`coach-go-${item.entry.id}`}>
                                <span>{actionLabel(item)}</span>
                                <ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="tiny">{target.note ?? '从章节进入'}</span>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : null}

              {gameRecs.length ? (
                <section className="fpc-play" aria-labelledby="coach-games-title" data-testid="coach-games">
                  <h2 id="coach-games-title">边玩边动</h2>
                  <div className="fpc-play-row">
                    {gameRecs.map((item) => (
                      <article key={item.entry.id} className="fpc-play-card fpw-rec" data-testid={`coach-rec-${item.entry.id}`}>
                        <a href={itemHref(item).href ?? GAMES_PATH} data-testid={`coach-go-${item.entry.id}`} data-air-target={`coach-go-${item.entry.id}`}>
                          <span className="fpc-play-art">
                            <img src={`/web-v1/game/cards/${item.entry.id}.webp`} alt="" decoding="async" />
                            {playedGames.size && !playedGames.has(item.entry.id) ? <em>没玩过</em> : null}
                          </span>
                          <span className="fpc-play-text">
                            <h3>{item.entry.title}</h3>
                            <span>{ISLAND_HOW_TO_PLAY[item.entry.id]?.line}</span>
                          </span>
                          <i aria-hidden="true"><ArrowRight size={18} /></i>
                        </a>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Remaining recommendations folded quietly while preserving .fpw-rec h3 DOM contract */}
              {restRecs.length ? (
                <details className="fpc-inline-fold" data-testid="coach-more-recs">
                  <summary>
                    <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>展开其余 {restRecs.length} 项可练内容</span>
                  </summary>
                  <div className="fpc-fold-sheet">
                    <div className="fpc-more-mini-grid">
                      {restRecs.map((item) => {
                        const t = itemHref(item)
                        return (
                          <article key={item.entry.id} className="fpc-more-mini-card fpw-rec" data-testid={`coach-rec-${item.entry.id}`}>
                            <div style={{ minWidth: 0 }}>
                              <h3>{item.entry.title}</h3>
                              <p>{item.entry.movement}</p>
                            </div>
                            {t.href ? (
                              <a className="fpc-subrec-link" href={t.href} data-testid={`coach-go-${item.entry.id}`}>{actionLabel(item)}</a>
                            ) : (
                              <span className="tiny">{t.note ?? '从章节进入'}</span>
                            )}
                          </article>
                        )
                      })}
                    </div>
                  </div>
                </details>
              ) : null}

              {/* 「推荐依据」 at the very bottom: understated single-line disclosure */}
              <details className="fpc-inline-fold" data-testid="coach-basis-fold">
                <summary>
                  <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>推荐依据 · {usedModel ? '模型排序与安全筛选（展开查看版本、适配度与特征贡献）' : '规则与画像依据'}</span>
                </summary>
                <div className="fpc-fold-sheet">
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }} data-testid="coach-basis-data-summary">
                    数据：画像（自述）· 训练历史 {response.dataSources.trainingHistory === 'live_local_records' ? '已授权读取本机记录' : '未读取'} · 报告 {response.dataSources.latestReport === 'live_local_records' ? '已授权读取' : '未读取'} · 游戏历史 {run?.recentGames?.length ? '已读取' : '无可用记录'}
                  </p>
                  <p style={{ margin: 0, color: 'var(--ink-soft)', lineHeight: 1.6 }}>
                    {result.message} 下一阶段关注：{recommendationFocus(result).map((focus) => FOCUS_LABELS[focus]).join('、') || '完善画像后生成'}。
                  </p>

                  {run?.recentGames?.map(g => (
                    <p key={g.sessionId} className="tabular-nums">
                      {islandGame(g.gameId)?.title} · {g.score} 分 · {Math.round(g.durationMs / 1000)} 秒
                      {g.accuracy !== null && ' · 正确率 ' + Math.round(g.accuracy * 100) + '%'}
                      {g.stability !== null && ' · 稳定度 ' + Math.round(g.stability * 100) + '%'}
                    </p>
                  ))}
                  {showModel ? (
                    <section aria-label="决策模型" data-testid="coach-model-panel">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ fontSize: 15 }}>决策模型</strong>
                        <span className={`fpc-pill ${usedModel ? 'fpc-pill-blue' : 'fpc-pill-glass'}`} data-testid="coach-model-state">{usedModel ? '模型推荐' : '规则回退'}</span>
                      </div>
                      <div className="fpc-basis-row"><span>模型版本</span><span data-testid="coach-model-id">{activeModel ? `${activeModel.id} v${activeModel.version} · 发布 ${activeModel.release}` : '未加载'}</span></div>
                      <div className="fpc-basis-row"><span>模型身份</span><span>{activeModel?.tierLabel ?? EXPERIMENTAL_LABEL}</span></div>
                      <div className="fpc-basis-row"><span>完整性</span><span>{String(modelCard.bundleStatus) === 'ok' ? '权重、内容表与目录指纹校验通过' : `校验失败：${String(modelCard.bundleStatus)}`}</span></div>
                      <div className="fpc-basis-row"><span>首选把握</span><span>{response.confidence === null ? '—' : `首选胜过第二名的校准概率 ${Math.round(response.confidence * 100)}%`}</span></div>
                      <div className="fpc-basis-row"><span>弃权状态</span><span data-testid="coach-model-abstain">{response.abstained ? `已弃权（${response.abstainReason === 'OUT_OF_DISTRIBUTION' ? '输入超出训练范围' : response.abstainReason === 'LOW_SUITABILITY' ? '合适候选不足' : '没有候选'}）` : '未弃权'}</span></div>
                      <div className="fpc-basis-row"><span>数据来源</span><span>画像（自述）· 训练历史 {response.dataSources.trainingHistory === 'live_local_records' ? '已授权本机记录' : '未读取'} · 最近报告 {response.dataSources.latestReport === 'live_local_records' ? '已授权' : '未读取'} · 游戏历史 {run?.recentGames?.length ? '已读取' : '无可用记录'}</span></div>
                      <div className="fpc-basis-row"><span>计算耗时</span><span>{(run?.elapsedMs ?? 0).toFixed(1)} ms · 浏览器本地运行</span></div>
                      <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--ink-soft)', lineHeight: 1.6 }}>{SUITABILITY_NOTE} 模型与规则在冻结测试集上的差异置信区间跨 0，不能视为显著优于规则。</p>
                    </section>
                  ) : null}

                  {allRecs.map((item) => {
                    const rank = rankOf(item)
                    return (
                      <div key={item.entry.id} className="fpc-basis-item">
                        <h4>{item.entry.title}</h4>
                        {showModel && usedModel && rank ? (
                          <p data-testid={`coach-suitability-${item.entry.id}`}>适配度 {Math.round(rank.suitability * 100)}% · 模型排名第 {rank.rank} 位</p>
                        ) : null}
                        <p>理由：{item.reasons.join('；')}</p>
                        <p>依据：{basisText(item, response.decisionOrigin)} · 知识来源：{item.entry.sources.join('、')}</p>
                        {showModel && usedModel && rank && rank.explanation.length ? (
                          <details style={{ marginTop: 8 }} data-testid={`coach-explain-${item.entry.id}`}>
                            <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--blue-deep)' }}>模型依据（特征贡献）</summary>
                            <ExplanationBars items={rank.explanation} />
                            <p>{SUITABILITY_NOTE}</p>
                          </details>
                        ) : null}
                      </div>
                    )
                  })}

                  <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-soft)', lineHeight: 1.6 }}>
                    {[...new Set([...response.limitations, ...result.limitations, `决策模型：${runtime.mode === 'active' ? 'ACTIVE（竞赛构建，已批准实验性模型）' : runtime.mode === 'shadow' ? 'SHADOW（开发验收，仅后台运行）' : '默认关闭'} · ${EXPERIMENTAL_LABEL}`])].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              </details>

              {runtime.mode === 'shadow' && response ? <ShadowPanel response={response} elapsedMs={run?.elapsedMs ?? 0} /> : null}
            </>
          )}
        </div>
      </div>
    </div>
  )

  const fixedTimeline = display ? asked.map(({ question, at }, index) => ({
    at,
    key: `${question}-${index}`,
    node: (
      <div className="fpc-msg-group">
        <div className="fpc-msg-user">{COACH_FIXED_QUESTIONS.find(([id]) => id === question)?.[1]}</div>
        <div className="fpc-msg-coach-row">
          <CoachOrb variant="avatar" size="sm" animate={false} />
          <div className="fpc-msg-coach" data-testid={`coach-answer-${question}`}>
            <span>{display.answers[question]}</span>
            {(question === 'suitable' || question === 'next_focus') && firstChapter && itemHref(firstChapter).href ? (
              <div className="fpc-action-list">
                <div className="fpc-action-card">
                  <span className="fpc-action-title">{firstChapter.entry.title}</span>
                  <a className="fpc-action-cta" href={itemHref(firstChapter).href ?? undefined}>开始训练 →</a>
                </div>
              </div>
            ) : null}
            {question === 'first_game' && firstGame && itemHref(firstGame).href ? (
              <div className="fpc-action-list">
                <div className="fpc-action-card">
                  <span className="fpc-action-title">{firstGame.entry.title}</span>
                  <a className="fpc-action-cta" href={itemHref(firstGame).href ?? undefined}>去玩 →</a>
                </div>
              </div>
            ) : null}
            <div className="fpc-msg-meta">
              <span className="fpc-source-pill">
                {response?.decisionOrigin === 'model' ? '训练模型排序 + 规则安全筛选' : '自述画像 + 项目规则'}{response?.dataSources.trainingHistory === 'live_local_records' ? ' + 授权本机记录' : ''}
              </span>
            </div>
          </div>
        </div>
      </div>
    ),
  })) : []

  const fixedPromptItems: FixedPromptItem[] = COACH_FIXED_QUESTIONS.map(([id, label]) => ({
    id,
    label,
    disabled: !display,
    onSelect: () => setAsked((items) => [...items, { question: id, at: nextOrder() }]),
  }))

  const questionsPanel = (
    <div className="fpc-pane" data-testid="coach-questions">
      <CoachAgentChat
        chat={agentChat}
        initialDraft={askDraft}
        fromReport={Boolean(report)}
        hasProfile={Boolean(display)}
        recordsConsent={agentRecordsConsent}
        onRecordsConsent={setAgentRecordsConsent}
        timeline={fixedTimeline}
        fixedPrompts={fixedPromptItems}
      />
    </div>
  )

  const planItems = ready ? [...result.chapters, ...result.games].slice(0, 5) : []
  const planFocusText = result ? recommendationFocus(result).map((focus) => FOCUS_LABELS[focus]).join('、') : ''
  const planPanel = (
    <div className="fpc-pane" data-testid="coach-plan">
      <header className="fpc-pane-head">
        <div className="fpc-pane-head-left">
          <h2>计划</h2>
          {originBadge}
        </div>
        <div className="fpc-pane-head-right">
          <button type="button" className="fpc-btn fpc-btn-ghost" onClick={() => setView('questions')}>去问答微调计划 →</button>
        </div>
      </header>
      <div className="fpc-scroll">
        <div className="fpc-rec-stack">
          {planItems.length ? (
            <>
              <div className="fpc-plan-banner">
                <div>
                  <span className="fpc-pill fpc-pill-glass" style={{ color: 'var(--ink)' }}>
                    <ListChecks size={13} strokeWidth={1.8} style={{ color: '#4f8fdf' }} aria-hidden="true" />
                    共 {planItems.length} 项执行顺序
                  </span>
                  <h3 style={{ margin: '10px 0 0', fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                    本次推荐训练计划{planFocusText ? ` · 聚焦${planFocusText}` : ''}
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ink-soft)' }}>
                    建议从第 1 项开始，结束后查看报告再回来动态调整后续顺序。
                  </p>
                </div>
                {itemHref(planItems[0]).href ? (
                  <a className="fpc-btn fpc-btn-dark" href={itemHref(planItems[0]).href ?? undefined} data-air-target="coach-plan-first">
                    <span>立即开始第 1 项</span>
                    <ArrowRight size={15} strokeWidth={2} style={{ color: '#d9f54a' }} aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              <div className="fpc-plan-list">
                {planItems.map((item, index) => {
                  const target = itemHref(item)
                  const vis = itemVisual(item)
                  return (
                    <article key={item.entry.id} className={`fpc-plan-card plan-item${index === 0 ? ' is-first' : ''}`}>
                      <span className="fpc-plan-step">{String(index + 1).padStart(2, '0')}</span>
                      {vis ? (
                        <div className={`fpc-plan-thumb${vis.cover ? ' is-cover' : ''}`} style={{ '--card-a': vis.a, '--card-b': vis.b } as CSSProperties}>
                          {vis.kind === 'routine' && vis.programId ? (
                            <DigitalHumanPoseFrame programId={vis.programId} chapterId={vis.chapterId} formLabel={item.entry.title} />
                          ) : (
                            <img src={vis.src} alt={vis.alt} />
                          )}
                        </div>
                      ) : <div className="fpc-plan-thumb" />}
                      <div className="fpc-plan-copy">
                        <span className="fpc-pill fpc-pill-blue" style={{ padding: '2px 9px', fontSize: 11 }}>{vis?.tag ?? (item.entry.kind === 'game' ? '体感游戏' : '功法训练')}</span>
                        <h3>{item.entry.title}</h3>
                        <p title={item.reasons[0] ?? item.entry.movement}>{item.reasons[0] ?? item.entry.movement}</p>
                      </div>
                      {target.href ? (
                        <a className={`fpc-btn ${index === 0 ? 'fpc-btn-dark' : 'fpc-btn-glass'}`} href={target.href}>
                          <span>{index === 0 ? '开始训练' : actionLabel(item)}</span>
                          <ArrowRight size={14} strokeWidth={2} style={index === 0 ? { color: '#d9f54a' } : undefined} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="tiny">{target.note ?? '—'}</span>
                      )}
                    </article>
                  )
                })}
              </div>
            </>
          ) : <WebEmpty title="还没有计划" testId="coach-plan-empty">生成推荐后，这里会按顺序列出可以直接开始的章节和游戏。</WebEmpty>}
          <p className="fpc-rec-footnote">完成训练后可在「最近报告」查看记录，再回到这里重新生成计划。</p>
        </div>
      </div>
    </div>
  )

  const panels: Record<CoachView, ReactElement> = { profile: profilePanel, result: resultPanel, questions: questionsPanel, plan: planPanel }
  const sidebarLinks: ReadonlyArray<{ id: CoachView; label: string; icon: typeof UserRound }> = [
    { id: 'profile', label: '画像', icon: UserRound },
    { id: 'result', label: '推荐', icon: Sparkles },
    { id: 'questions', label: '问答', icon: MessageSquare },
    { id: 'plan', label: '计划', icon: ListChecks },
  ]

  return (
    <WebShell active="coach" bare testId="web-coach">
      <div className="fpc-shell">
        <div className="fpc-window">
          <aside className="fpc-sidebar" aria-label="AI Coach 导航">
            <div className="fpc-sidebar-brand">
              <CoachOrb variant="avatar" size="sm" animate={false} testId="coach-orb-avatar" />
              <div className="fpc-sidebar-brand-copy">
                <strong>AI Coach</strong>
                <small>智能运动顾问</small>
              </div>
            </div>
            {sidebarLinks.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`fpc-nav-item${view === id ? ' active' : ''}`}
                onClick={() => setView(id)}
                data-testid={`coach-link-${id}`}
                data-air-target={`coach-link-${id}`}
              >
                <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
            <div className="fpc-sidebar-sep" aria-hidden="true" />
            <a className="fpc-nav-item" href={HISTORY_PATH} data-air-target="coach-link-history">
              <History size={17} strokeWidth={1.7} aria-hidden="true" />
              <span>最近报告</span>
            </a>
            <AirUiControl placement="sidebar" />
          </aside>
          {panels[view]}
        </div>
      </div>
    </WebShell>
  )
}
