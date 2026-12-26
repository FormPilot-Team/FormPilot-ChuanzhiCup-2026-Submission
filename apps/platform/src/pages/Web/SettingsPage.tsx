import { useEffect, useState } from 'react'
import { ME_PATH } from '../../app/routes'
import { resolveCoachDecisionMode } from '../../app/coachDecisionConfig'
import { productName, productVersion } from '../../app/product'
import { StatusPill, WebShell } from '../../components/web/WebShell'
import { disableDemoData, enableDemoData, isDemoDataEnabled, subscribeDemoData } from '../../features/demoData/demoData'
import { OfflineTransferPanel } from '../../components/settings/OfflineTransferPanel'
import { isCompanionVoiceEnabled } from '../../features/voice/companion/pack'
import { isFutureSelfPreferred, setFutureSelfPreferred, subscribeFutureSelfPreference } from '../../features/worldModel/preferences'

type Permission = 'granted' | 'denied' | 'prompt' | 'unknown' | 'checking'

const PERMISSION_TEXT: Readonly<Record<Permission, string>> = {
  checking: '正在查询…',
  granted: '浏览器已允许',
  prompt: '尚未授权（训练准备页才会请求）',
  denied: '已拒绝（请在浏览器网站设置中允许）',
  unknown: '浏览器不提供状态',
}

function usePermission(name: string): Permission {
  const [state, setState] = useState<Permission>('checking')
  useEffect(() => {
    let alive = true
    const query = navigator.permissions?.query
    if (!query) { setState('unknown'); return }
    navigator.permissions.query({ name: name as PermissionName })
      .then((status) => { if (alive) setState(status.state === 'granted' || status.state === 'denied' || status.state === 'prompt' ? status.state : 'unknown') })
      .catch(() => { if (alive) setState('unknown') })
    return () => { alive = false }
  }, [name])
  return state
}

/** 我的 → 设备与设置: real device / data status + isolated demo data and offline history transfer. */
export function SettingsPage() {
  const camera = usePermission('camera')
  const companion = isCompanionVoiceEnabled()
  const speech = typeof window !== 'undefined' && 'speechSynthesis' in window
  const mode = resolveCoachDecisionMode()
  const [demoOn, setDemoOn] = useState(isDemoDataEnabled)
  const [demoBusy, setDemoBusy] = useState(false)
  const [demoError, setDemoError] = useState<string | null>(null)

  useEffect(() => subscribeDemoData(() => setDemoOn(isDemoDataEnabled())), [])

  const [futureOn, setFutureOn] = useState(isFutureSelfPreferred)
  useEffect(() => subscribeFutureSelfPreference(() => setFutureOn(isFutureSelfPreferred())), [])

  const toggleDemo = async () => {
    if (demoBusy) return
    setDemoError(null)
    if (demoOn) {
      disableDemoData()
      return
    }
    setDemoBusy(true)
    try {
      const ok = await enableDemoData()
      if (!ok) setDemoError('无法开启演示数据，请检查浏览器会话存储权限。')
    } finally {
      setDemoBusy(false)
    }
  }

  return (
    <WebShell active="me" testId="web-settings">
      <div className="page-head"><div><div className="eyebrow">SETTINGS</div><h1 style={{ marginTop: 10 }}>设备与设置</h1><p>摄像头、语音、数据隐私与演示模式。</p></div><a className="btn btn-secondary" href={ME_PATH}>返回我的 →</a></div>
      <section className="me-grid">
        <div className="panel glass card" id="camera">
          <div className="panel-title"><div><h3>摄像头与语音</h3><p>只在训练准备页开启摄像头</p></div></div>
          <div className="fpw-setting-row" data-testid="settings-camera">摄像头权限<span>{PERMISSION_TEXT[camera]}</span></div>
          <div className="fpw-setting-row">姿态识别<span>MediaPipe Pose Landmarker · 浏览器本地运行</span></div>
          <div className="fpw-setting-row" data-testid="settings-voice">教练声音<span>{companion ? '全程陪练 · 声音随应用自带，断网也能用 · 在训练页开关' : speech ? '浏览器语音合成 · 在训练页开关' : '此浏览器不支持语音'}</span></div>
          <div className="fpw-setting-row">站位建议<span>距屏幕 2.5–3 米，头到脚完整入镜，光线充足</span></div>
        </div>
        <div className="panel glass card" id="privacy">
          <div className="panel-title"><div><h3>数据与隐私</h3><p>训练数据只保存在此浏览器</p></div><StatusPill tone="mint">不上传</StatusPill></div>
          <div className="fpw-setting-row">训练记录<span>浏览器本地存储（localStorage），不上传、不同步</span></div>
          <div className="fpw-setting-row">摄像头画面<span>只用于本次实时识别，不录制、不上传</span></div>
          <div className="fpw-setting-row">AI Coach 画像<span>保存在当前标签页会话中，关闭即清除；授权勾选不保存</span></div>
          <div className="fpw-setting-row" data-testid="settings-model">AI Coach 决策模型<span>{mode === 'active' ? 'ACTIVE（竞赛构建：训练模型推荐，异常或弃权时回退规则）' : mode === 'shadow' ? 'SHADOW（开发验收：后台运行，界面仍为规则推荐）' : '关闭（规则推荐）'} · 实验性模型：合成场景分级标签训练，项目负责人已审阅标签，尚未进行独立人工或专家验证</span></div>
          <div className="fpw-setting-row">体感游戏<span>海岛战绩保存在本机 · 成绩不写入训练记录</span></div>
        </div>
      </section>

      <section className="panel glass card" id="follow-assist" style={{ marginTop: 18 }} data-testid="settings-follow-assist">
        <div className="panel-title" style={{ marginBottom: 12 }}>
          <div>
            <h3>跟练辅助</h3>
            <p>功法跟练时的两项实验功能，只改变画面，不参与计次和评分。</p>
          </div>
        </div>
        <div className="fpw-setting-row">示范等你<span>已开启 · 跟不上时示范自动放慢（最慢 0.5×），报告里会写明放慢了几次、共几秒</span></div>
        <div className="fpw-setting-row" data-testid="settings-future-self">
          未来的我
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span>{futureOn ? '已开启' : '已关闭'} · 跟练时画面里的淡影，就是约 1 秒后的你；哪里快对不上会提前标出来（实验功能）</span>
            <button
              type="button"
              className={futureOn ? 'btn btn-secondary' : 'btn btn-dark'}
              aria-pressed={futureOn}
              onClick={() => setFutureSelfPreferred(!futureOn)}
              data-testid="settings-future-self-toggle"
            >
              {futureOn ? '关闭' : '开启'}
            </button>
          </span>
        </div>
      </section>

      <section className="panel glass card fpw-demo-card" id="demo-data" style={{ marginTop: 18 }} data-testid="settings-demo-card">
        <div className="panel-title" style={{ marginBottom: 12 }}>
          <div>
            <h3>演示数据模式</h3>
            <p>快速体验多维报告、历史趋势与 AI Coach 复盘调计划，不影响真实训练记录。</p>
          </div>
          <StatusPill tone={demoOn ? 'coral' : 'mint'} testId="settings-demo-status">{demoOn ? '已开启 · 合成示例' : '已关闭'}</StatusPill>
        </div>
        <div className="fpw-demo-body">
          <p className="tiny" style={{ lineHeight: 1.7 }}>
            开启后将载入 2 次热身、3 次八段锦（1 次整套、2 次左右开弓）合成示例记录；期间新完成的训练也只保存在演示区，关闭后一并删除。<strong>请勿在训练进行中切换。</strong>
          </p>
          <div className="fpw-demo-actions">
            <button
              type="button"
              className={demoOn ? 'btn btn-secondary' : 'btn btn-dark'}
              disabled={demoBusy}
              aria-pressed={demoOn}
              onClick={() => { void toggleDemo() }}
              data-testid="settings-demo-toggle"
            >
              {demoBusy ? '正在准备示例数据…' : demoOn ? '关闭并清除演示数据' : '开启演示数据'}
            </button>
          </div>
        </div>
        {demoError ? <div className="fpw-alert" role="alert" style={{ marginTop: 12 }}>{demoError}</div> : null}
      </section>

      <OfflineTransferPanel />
      <div className="notice" style={{ marginTop: 20 }}>FormPilot 提供运动练习建议，不做诊断，不替代医生或康复治疗师。出现疼痛、眩晕等不适请立即停止训练。</div>
      <p className="tiny" style={{ marginTop: 12 }} data-testid="product-version">{productName} {productVersion}</p>
    </WebShell>
  )
}
