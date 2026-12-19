import { Hand, Sparkles, X } from 'lucide-react'
import { useAirUi } from '../../features/airUi/airUiContextCore'

export interface AirUiControlProps {
  /** `home`: centered pill under Home CTA; `coach`: pill below AI Coach stage orb; `sidebar`: compact toggle inside AI Coach workspace. */
  placement: 'home' | 'coach' | 'sidebar'
}

/**
 * Explicit opt-in toggle for camera-based hand interaction.
 * - Never triggers camera automatically on first load.
 * - Always displays the local-only privacy promise ("画面只在本机处理，不上传").
 * - Shows a 3-second gentle guide the first time the user turns it on.
 */
export function AirUiControl({ placement }: AirUiControlProps) {
  const airUi = useAirUi()
  if (!airUi) return null

  const isOn = airUi.enabled && (airUi.status === 'active' || airUi.status === 'starting')
  const isStarting = airUi.enabled && airUi.status === 'starting'

  const label = isStarting
    ? '正在连接体感…'
    : isOn
      ? '关闭体感互动'
      : '开启体感互动'

  return (
    <div
      className={`fp-air-control fp-air-control--${placement}${isOn ? ' is-active' : ''}`}
      data-testid={`air-ui-control-${placement}`}
      data-air-status={airUi.status}
    >
      <button
        type="button"
        className={`fp-air-toggle${isOn ? ' is-active' : ''}`}
        onClick={airUi.toggle}
        aria-pressed={isOn}
        data-testid="air-ui-toggle"
        data-air-target={`air-ui-toggle-${placement}`}
      >
        <span className="fp-air-toggle-icon" aria-hidden="true">
          {isOn ? <Sparkles size={16} strokeWidth={2} /> : <Hand size={16} strokeWidth={1.9} />}
        </span>
        <span className="fp-air-toggle-text">{label}</span>
        {isOn ? <span className="fp-air-live-dot" aria-hidden="true" /> : null}
      </button>

      <p className="fp-air-privacy" data-testid="air-ui-privacy">
        画面只在本机处理，不上传
      </p>

      {airUi.guideVisible && placement !== 'sidebar' ? (
        <div
          className="fp-air-guide"
          role="status"
          aria-live="polite"
          data-testid="air-ui-guide"
        >
          <div className="fp-air-guide-body">
            <strong>体感互动已开启 · 画面只在本机处理</strong>
            <span>张开手掌试试 · 捏一下手指 = 点击 · 掌心移到上下边缘可滚动</span>
          </div>
          <button
            type="button"
            className="fp-air-guide-close"
            onClick={airUi.dismissGuide}
            aria-label="关闭引导提示"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** Compact topbar icon toggle so Air UI can be turned on or off from any browsing page. */
export function AirTopbarToggle() {
  const airUi = useAirUi()
  if (!airUi) return null

  const isOn = airUi.enabled && (airUi.status === 'active' || airUi.status === 'starting')
  const title = isOn
    ? '关闭体感互动（画面只在本机处理，不上传）'
    : '开启体感互动（画面只在本机处理，不上传）'

  return (
    <button
      type="button"
      className={`icon-btn fp-air-topbar-btn${isOn ? ' is-active' : ''}`}
      onClick={airUi.toggle}
      aria-pressed={isOn}
      aria-label={isOn ? '关闭体感互动' : '开启体感互动'}
      title={title}
      data-testid="web-air-toggle"
      data-air-status={airUi.status}
    >
      {isOn ? <Sparkles size={17} strokeWidth={1.9} aria-hidden="true" /> : <Hand size={17} strokeWidth={1.8} aria-hidden="true" />}
      {isOn ? <span className="fp-air-topbar-dot" aria-hidden="true" /> : null}
    </button>
  )
}
