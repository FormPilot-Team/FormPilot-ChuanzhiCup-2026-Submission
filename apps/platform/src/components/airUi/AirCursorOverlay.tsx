import { useEffect, useRef } from 'react'
import { useAirUi } from '../../features/airUi/airUiContextCore'

const RING_RADIUS = 24
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const CURSOR_EDGE_PAD = 36

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/**
 * High-visibility, senior/family-friendly Air Pointer overlay.
 * - Viewport-clamped so neither the ring nor its pill label is ever clipped at any screen edge.
 * - Pairs with `AirParticleStage` (particles + comet tail + target perimeter glow) when motion is enabled,
 *   and serves as a clean static high-contrast cursor under `prefers-reduced-motion: reduce`.
 * - Also renders a quiet non-blocking "正在连接体感…" pill while auto-resuming across page navigations,
 *   and a subtle edge scroll indicator when open-palm scrolling is engaged.
 */
export function AirCursorOverlay() {
  const airUi = useAirUi()
  const rootRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef<SVGCircleElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const scrollPillRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root || !airUi || airUi.status !== 'active') {
      if (root) {
        root.dataset.visible = 'false'
        root.style.opacity = '0'
      }
      if (scrollPillRef.current) {
        scrollPillRef.current.dataset.zone = 'none'
      }
      return
    }

    const updateFromFrame = (frame: ReturnType<typeof airUi.getLatestFrame>) => {
      const { click, gesture, lastConfirmedAt, now, scrollZone, scrollActive } = frame

      if (scrollPillRef.current) {
        scrollPillRef.current.dataset.zone = scrollZone
        scrollPillRef.current.dataset.active = scrollActive ? 'true' : 'false'
        scrollPillRef.current.textContent =
          scrollZone === 'up'
            ? scrollActive
              ? '▲ 正在向上滚动'
              : '▲ 保持张开手掌向上滚'
            : scrollZone === 'down'
              ? scrollActive
                ? '▼ 正在向下滚动'
                : '▼ 保持张开手掌向下滚'
              : ''
      }

      if (!click.visible || !click.pointer) {
        root.dataset.visible = 'false'
        root.dataset.hovered = 'false'
        root.dataset.gesture = 'none'
        root.dataset.confirmed = 'false'
        root.style.opacity = '0'
        return
      }

      const vw = window.innerWidth
      const vh = window.innerHeight
      const px = clamp(click.pointer.x * vw, CURSOR_EDGE_PAD, Math.max(CURSOR_EDGE_PAD, vw - CURSOR_EDGE_PAD))
      const py = clamp(click.pointer.y * vh, CURSOR_EDGE_PAD, Math.max(CURSOR_EDGE_PAD, vh - CURSOR_EDGE_PAD))
      const isHovered = Boolean(click.hoveredTargetId)
      const isPinching = gesture === 'pinch'
      const recentlyConfirmed = now - lastConfirmedAt < 380
      const progress = Math.max(click.dwellProgress, click.pinchProgress)

      root.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`
      root.style.opacity = '1'
      root.dataset.visible = 'true'
      root.dataset.hovered = isHovered ? 'true' : 'false'
      root.dataset.gesture = gesture
      root.dataset.pinching = isPinching ? 'true' : 'false'
      root.dataset.confirmed = recentlyConfirmed ? 'true' : 'false'
      root.dataset.dwell = click.dwellProgress.toFixed(2)
      root.dataset.target = click.hoveredTargetId ?? ''
      root.dataset.labelPos = py > vh - 96 ? 'top' : 'bottom'

      if (progressRef.current) {
        const dashOffset = RING_CIRCUMFERENCE * (1 - progress)
        progressRef.current.style.strokeDashoffset = dashOffset.toFixed(2)
      }

      if (labelRef.current) {
        if (recentlyConfirmed) {
          labelRef.current.textContent = '已点击'
        } else if (isHovered) {
          labelRef.current.textContent = isPinching ? '确认点击' : '捏合或停住'
        } else {
          labelRef.current.textContent = ''
        }
      }
    }

    updateFromFrame(airUi.getLatestFrame())
    return airUi.subscribeFrame(updateFromFrame)
  }, [airUi])

  if (!airUi) return null

  const showReconnecting = airUi.enabled && airUi.status === 'starting' && airUi.reconnecting

  return (
    <>
      {showReconnecting ? (
        <div className="fp-air-reconnecting" role="status" aria-live="polite" data-testid="air-reconnecting">
          <span className="fp-air-reconnecting-dot" aria-hidden="true" />
          正在连接体感…
        </div>
      ) : null}

      {airUi.status === 'active' ? (
        <>
          <div
            ref={scrollPillRef}
            className="fp-air-scroll-hint"
            aria-hidden="true"
            data-testid="air-scroll-hint"
            data-zone="none"
            data-active="false"
          />
          <div
            ref={rootRef}
            className={`fp-air-cursor${airUi.reducedMotion ? ' is-reduced-motion' : ''}`}
            aria-hidden="true"
            data-testid="air-cursor"
            data-visible="false"
            data-hovered="false"
            data-gesture="none"
            data-label-pos="bottom"
          >
            <svg className="fp-air-cursor-svg" viewBox="0 0 60 60" width="60" height="60">
              <circle className="fp-air-cursor-halo" cx="30" cy="30" r={RING_RADIUS} />
              <circle className="fp-air-cursor-track" cx="30" cy="30" r={RING_RADIUS} />
              <circle
                ref={progressRef}
                className="fp-air-cursor-progress"
                cx="30"
                cy="30"
                r={RING_RADIUS}
                strokeDasharray={RING_CIRCUMFERENCE.toFixed(2)}
                strokeDashoffset={RING_CIRCUMFERENCE.toFixed(2)}
              />
              <circle className="fp-air-cursor-dot" cx="30" cy="30" r="6.5" />
            </svg>
            <span ref={labelRef} className="fp-air-cursor-label" />
          </div>
        </>
      ) : null}
    </>
  )
}
