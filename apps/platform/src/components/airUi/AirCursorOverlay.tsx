import { useEffect, useRef } from 'react'
import { useAirUi } from '../../features/airUi/airUiContextCore'

const RING_RADIUS = 24
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

/**
 * Large, high-visibility, senior/family-friendly floating air pointer.
 * - Updates imperatively via subscription (zero React re-renders per frame).
 * - Immediately hides when Air UI is off or no hand is detected.
 * - Displays circular dwell progress (~0.8 s) and pinch confirmation pulse over `[data-air-target]` elements.
 */
export function AirCursorOverlay() {
  const airUi = useAirUi()
  const rootRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef<SVGCircleElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root || !airUi || airUi.status !== 'active') {
      if (root) {
        root.dataset.visible = 'false'
        root.style.opacity = '0'
      }
      return
    }

    const updateFromFrame = (frame: ReturnType<typeof airUi.getLatestFrame>) => {
      const { click, gesture, lastConfirmedAt, now } = frame
      if (!click.visible || !click.pointer) {
        root.dataset.visible = 'false'
        root.dataset.hovered = 'false'
        root.dataset.gesture = 'none'
        root.dataset.confirmed = 'false'
        root.style.opacity = '0'
        return
      }

      const px = click.pointer.x * window.innerWidth
      const py = click.pointer.y * window.innerHeight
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

  if (!airUi || airUi.status !== 'active') return null

  return (
    <div
      ref={rootRef}
      className="fp-air-cursor"
      aria-hidden="true"
      data-testid="air-cursor"
      data-visible="false"
      data-hovered="false"
      data-gesture="none"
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
        <circle className="fp-air-cursor-dot" cx="30" cy="30" r="7" />
      </svg>
      <span ref={labelRef} className="fp-air-cursor-label" />
    </div>
  )
}
