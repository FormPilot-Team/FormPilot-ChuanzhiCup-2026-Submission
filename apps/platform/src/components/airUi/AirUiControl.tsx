import { Hand, Sparkles, X } from 'lucide-react'
import { useAirUi } from '../../features/airUi/airUiContextCore'

export interface AirUiControlProps {
  /** `home`: centered pill under/beside the Home hero orb; `coach`: pill beside AI Coach stage orb; `sidebar`: compact toggle inside AI Coach workspace. */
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
    ? '正在开启体感…'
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
            <strong>体感互动已开启</strong>
            <span>张开手掌试试 · 捏一下手指 = 点击</span>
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
