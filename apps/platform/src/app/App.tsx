import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react'
import { isDemoDataEnabled, subscribeDemoData } from '../features/demoData/demoData'
import { recordReader } from '../features/demoData/recordStorage'
import { reloadFamily } from '../features/family/familyStore'
import { FAMILY_KEY } from '../features/family/memberScope'
import { useFamily } from '../features/family/useFamily'
import { HomeV1Page } from '../pages/Web/HomeV1Page'
import { TrainingCenterPage } from '../pages/Web/TrainingCenterPage'
import { MePage } from '../pages/Web/MePage'
import { SettingsPage } from '../pages/Web/SettingsPage'
import { GamesCenterPage } from '../pages/Web/GamesCenterPage'
import { SmartTrainingPage } from '../pages/SmartTraining/SmartTrainingPage'
import { TrainingPage } from '../pages/Training/TrainingPage'
import { COACH_PATH, GAMES_PATH, HISTORY_PATH, ME_PATH, ME_SETTINGS_PATH, SMART_TRAINING_PATH, TODAY_CHECK_PATH, TODAY_PATH, TRAINING_CENTER_PATH, isDarkRoute, isTrainingRoute, parseLessonRoute, parseRoutineRoute, parseWorkshopRoute } from './routes'

const TrainingReportPage = lazy(async () => {
  const module = await import('../pages/Report/TrainingReportPage')
  return { default: module.TrainingReportPage }
})

const TrainingHistoryPage = lazy(async () => {
  const module = await import('../pages/History/TrainingHistoryPage')
  return { default: module.TrainingHistoryPage }
})

/** 动作工坊 and custom-action training load their own chunk, detector and recognizer only on these routes. */
const WorkshopRoutePage = lazy(async () => {
  const module = await import('../pages/Workshop/WorkshopRoutePage')
  return { default: module.WorkshopRoutePage }
})

/** AI Coach loads the decision engine (rules + fp-cdm weights) in its own chunk. */
const CoachPage = lazy(async () => {
  const module = await import('../pages/Web/CoachPage')
  return { default: module.CoachPage }
})

/** 今日 deals its cards with the decision engine, and the check brings the camera and the particle coach: own chunks. */
const TodayPage = lazy(async () => {
  const module = await import('../pages/Today/TodayPage')
  return { default: module.TodayPage }
})
const LessonRoute = lazy(async () => {
  const module = await import('../pages/Lessons/LessonPage')
  return { default: module.LessonRoute }
})
const VitalityCheckPage = lazy(async () => {
  const module = await import('../pages/Today/VitalityCheckPage')
  return { default: module.VitalityCheckPage }
})

const RoutineRoutePage = lazy(async () => {
  const module = await import('../pages/Routines/RoutineRoutePage')
  return { default: module.RoutineRoutePage }
})

const FpIdLabPage = lazy(async () => {
  const module = await import('../pages/FpId/FpIdLabPage')
  return { default: module.FpIdLabPage }
})

/**
 * Public AI Coach demo (`pnpm demo:build` only). The import sits inside the build-time constant check so every other
 * build drops the chunk entirely (a top-level lazy() would still emit it).
 */
const PublicDemoApp = import.meta.env.VITE_COACH_AGENT_MODE === 'public-demo' ? lazy(() => import('../publicDemo/PublicDemoApp')) : null

/** Loading placeholder in the colours of the page being opened, so switching pages never flashes white. */
function WebLoading({ text }: { text: string }) {
  const dark = isDarkRoute(window.location.pathname, window.location.search)
  return <div className={`grid min-h-dvh place-items-center px-4 text-sm font-semibold ${dark ? 'bg-[#0f1520] text-slate-300' : 'bg-[#f6f9fc] text-slate-600'}`} role="status">{text}</div>
}

export default function App() {
  if (PublicDemoApp) {
    return <Suspense fallback={<WebLoading text="正在打开 AI 教练在线演示…" />}><PublicDemoApp /></Suspense>
  }
  return <ProductApp />
}

/** Turning demo data on or off, or switching to another person, remounts the page, so it reads the other records. */
function ProductApp() {
  const demo = useSyncExternalStore(subscribeDemoData, isDemoDataEnabled, () => false)
  const { activeId } = useFamily()
  useEffect(() => {
    // Someone else was chosen in another tab. A camera page keeps the person who started it.
    if (isDarkRoute(window.location.pathname, window.location.search)) return
    const changed = (event: StorageEvent) => { if (event.key === FAMILY_KEY) reloadFamily() }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  return (
    <>
      <RoutedPage key={`${demo ? 'demo' : 'real'}:${activeId}`} />
      {demo ? <div role="note" data-testid="demo-data-note" style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 9999, pointerEvents: 'none', padding: '6px 12px', borderRadius: 999, background: '#7c2d12', color: '#fff', fontSize: 12, fontWeight: 600 }}>演示模式 · 历史记录为合成示例，非真人数据</div> : null}
    </>
  )
}

function RoutedPage() {
  const { search } = window.location
  // Trailing slashes (e.g. /games/) open the same board.
  const pathname = window.location.pathname.length > 1 ? window.location.pathname.replace(/\/+$/, '') : window.location.pathname
  if (pathname === '/lab/fp-id') {
    document.title = 'FormPilot · FP-ID 身份锁定实验'
    return <Suspense fallback={<WebLoading text="正在打开身份锁定实验…" />}><FpIdLabPage /></Suspense>
  }
  if (pathname === TRAINING_CENTER_PATH) {
    document.title = 'FormPilot · 训练中心'
    return <TrainingCenterPage />
  }
  if (pathname === GAMES_PATH) {
    document.title = 'FormPilot · 游戏中心'
    return <GamesCenterPage />
  }
  if (pathname === COACH_PATH) {
    document.title = 'FormPilot · AI Coach'
    return <Suspense fallback={<WebLoading text="正在打开 AI Coach…" />}><CoachPage storage={recordReader} /></Suspense>
  }
  if (pathname === TODAY_PATH) {
    document.title = 'FormPilot · 今日'
    return <Suspense fallback={<WebLoading text="正在打开今日…" />}><TodayPage /></Suspense>
  }
  if (pathname === TODAY_CHECK_PATH) {
    document.title = 'FormPilot · 活力快筛'
    return <Suspense fallback={<WebLoading text="正在打开活力快筛…" />}><VitalityCheckPage /></Suspense>
  }
  const lessonId = parseLessonRoute(pathname)
  if (lessonId) {
    document.title = 'FormPilot · 短课'
    return <Suspense fallback={<WebLoading text="正在打开短课…" />}><LessonRoute lessonId={lessonId} /></Suspense>
  }
  if (pathname === ME_PATH) {
    document.title = 'FormPilot · 我的'
    return <MePage />
  }
  if (pathname === ME_SETTINGS_PATH) {
    document.title = 'FormPilot · 设备与设置'
    return <SettingsPage />
  }
  const reportMatch = pathname.match(/^\/report\/([^/]+)$/)
  if (reportMatch) {
    document.title = 'FormPilot · 训练报告'
    return (
      <Suspense fallback={<WebLoading text="正在读取训练报告…" />}>
        <TrainingReportPage sessionId={decodeURIComponent(reportMatch[1])} />
      </Suspense>
    )
  }

  if (pathname === HISTORY_PATH) {
    document.title = 'FormPilot · 我的训练'
    return (
      <Suspense fallback={<WebLoading text="正在读取我的训练…" />}>
        <TrainingHistoryPage />
      </Suspense>
    )
  }

  const workshopRoute = parseWorkshopRoute(pathname)
  if (workshopRoute) {
    document.title = workshopRoute.kind === 'train' ? 'FormPilot · 我的动作训练' : 'FormPilot · 动作工坊'
    return (
      <Suspense fallback={<WebLoading text="正在打开动作工坊…" />}>
        <WorkshopRoutePage route={workshopRoute} />
      </Suspense>
    )
  }

  const routineRoute = parseRoutineRoute(pathname)
  if (routineRoute) {
    document.title = 'FormPilot · 跟练课程'
    return (
      <Suspense fallback={<WebLoading text="正在打开跟练课程…" />}>
        <RoutineRoutePage route={routineRoute} />
      </Suspense>
    )
  }

  if (isTrainingRoute(pathname, search)) {
    document.title = 'FormPilot · 训练'
    return <TrainingPage />
  }

  if (pathname === SMART_TRAINING_PATH) {
    document.title = 'FormPilot · 热身训练'
    return <SmartTrainingPage />
  }

  if (pathname === '/' || pathname === '' || pathname === '/index.html') {
    document.title = 'FormPilot · AI 动作训练'
    return <HomeV1Page />
  }

  document.title = 'FormPilot · 页面不存在'
  return <NotFound />
}

function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center bg-[#f7fafc] px-4 text-center" data-testid="not-found">
      <div><p className="text-lg font-bold text-slate-900">没有找到这个页面</p><p className="mt-2 text-sm text-slate-600">链接可能已失效。</p><a className="mt-4 inline-block rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white" href="/">返回首页</a></div>
    </div>
  )
}
