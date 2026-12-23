import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react'
import { PageBoundary } from '../components/web/PageBoundary'
import { isDemoDataEnabled, subscribeDemoData } from '../features/demoData/demoData'
import { recordReader } from '../features/demoData/recordStorage'
import { reloadFamily } from '../features/family/familyStore'
import { FAMILY_KEY } from '../features/family/memberScope'
import { useFamily } from '../features/family/useFamily'
import { HomeV1Page } from '../pages/Web/HomeV1Page'
import { COACH_PATH, GAMES_PATH, HISTORY_PATH, ME_PATH, ME_SETTINGS_PATH, SMART_TRAINING_PATH, TODAY_CHECK_PATH, TODAY_PATH, TRAINING_CENTER_PATH, isDarkRoute, isTrainingRoute, parseRoutineRoute, parseWorkshopRoute } from './routes'

/** Every page but the home page is its own file, loaded when it is opened. */
const TrainingCenterPage = lazy(() => import('../pages/Web/TrainingCenterPage').then((module) => ({ default: module.TrainingCenterPage })))
const GamesCenterPage = lazy(() => import('../pages/Web/GamesCenterPage').then((module) => ({ default: module.GamesCenterPage })))
const MePage = lazy(() => import('../pages/Web/MePage').then((module) => ({ default: module.MePage })))
const SettingsPage = lazy(() => import('../pages/Web/SettingsPage').then((module) => ({ default: module.SettingsPage })))
const SmartTrainingPage = lazy(() => import('../pages/SmartTraining/SmartTrainingPage').then((module) => ({ default: module.SmartTrainingPage })))
const TrainingPage = lazy(() => import('../pages/Training/TrainingPage').then((module) => ({ default: module.TrainingPage })))
const TrainingReportPage = lazy(() => import('../pages/Report/TrainingReportPage').then((module) => ({ default: module.TrainingReportPage })))
const TrainingHistoryPage = lazy(() => import('../pages/History/TrainingHistoryPage').then((module) => ({ default: module.TrainingHistoryPage })))
const WorkshopRoutePage = lazy(() => import('../pages/Workshop/WorkshopRoutePage').then((module) => ({ default: module.WorkshopRoutePage })))
const CoachPage = lazy(() => import('../pages/Web/CoachPage').then((module) => ({ default: module.CoachPage })))
const TodayPage = lazy(() => import('../pages/Today/TodayPage').then((module) => ({ default: module.TodayPage })))
const VitalityCheckPage = lazy(() => import('../pages/Today/VitalityCheckPage').then((module) => ({ default: module.VitalityCheckPage })))
const RoutineRoutePage = lazy(() => import('../pages/Routines/RoutineRoutePage').then((module) => ({ default: module.RoutineRoutePage })))
const FpIdLabPage = lazy(() => import('../pages/FpId/FpIdLabPage').then((module) => ({ default: module.FpIdLabPage })))

/**
 * Public AI Coach demo (`pnpm demo:build` only). The import sits inside the build-time constant check so every other
 * build drops the chunk entirely (a top-level lazy() would still emit it).
 */
const PublicDemoApp = import.meta.env.VITE_COACH_AGENT_MODE === 'public-demo' ? lazy(() => import('../publicDemo/PublicDemoApp')) : null

/** Loading placeholder in the colours of the page being opened, so switching pages never flashes white. The words appear only when it takes a while. */
function WebLoading({ text }: { text: string }) {
  const dark = isDarkRoute(window.location.pathname, window.location.search)
  return <div className={`grid min-h-dvh place-items-center px-4 text-sm font-semibold ${dark ? 'bg-[#0f1520] text-slate-300' : 'bg-[#f6f9fc] text-slate-600'}`} role="status"><span className="fp-page-loading">{text}</span></div>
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
      <PageBoundary dark={isDarkRoute(window.location.pathname, window.location.search)}>
        <RoutedPage key={`${demo ? 'demo' : 'real'}:${activeId}`} />
      </PageBoundary>
      {demo ? <div role="note" data-testid="demo-data-note" className="fp-demo-note">演示模式 · 历史记录为合成示例，非真人数据</div> : null}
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
    return <Suspense fallback={<WebLoading text="正在打开训练中心…" />}><TrainingCenterPage /></Suspense>
  }
  if (pathname === GAMES_PATH) {
    document.title = 'FormPilot · 游戏中心'
    return <Suspense fallback={<WebLoading text="正在打开游戏中心…" />}><GamesCenterPage /></Suspense>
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
  if (pathname === ME_PATH) {
    document.title = 'FormPilot · 我的'
    return <Suspense fallback={<WebLoading text="正在打开我的…" />}><MePage /></Suspense>
  }
  if (pathname === ME_SETTINGS_PATH) {
    document.title = 'FormPilot · 设备与设置'
    return <Suspense fallback={<WebLoading text="正在打开设备与设置…" />}><SettingsPage /></Suspense>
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
    return <Suspense fallback={<WebLoading text="正在准备训练…" />}><TrainingPage /></Suspense>
  }

  if (pathname === SMART_TRAINING_PATH) {
    document.title = 'FormPilot · 热身训练'
    return <Suspense fallback={<WebLoading text="正在打开热身训练…" />}><SmartTrainingPage /></Suspense>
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
