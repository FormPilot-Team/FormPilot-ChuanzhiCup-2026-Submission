import { createContext, useContext } from 'react'
import type { AirClickSnapshot, AirGestureKind, AirPoint, AirScrollZone } from './airGestureEngine'

export type AirUiStatus = 'off' | 'starting' | 'active' | 'fallback'

export interface AirTargetRect {
  left: number
  top: number
  width: number
  height: number
  radius: number
}

export interface AirUiLiveFrame {
  now: number
  present: boolean
  gesture: AirGestureKind
  rawDispersion: number
  handCenter: AirPoint
  click: AirClickSnapshot
  /** Bounding rect of the currently hovered `[data-air-target]` in viewport coordinates. */
  hoveredRect: AirTargetRect | null
  /** Whether the air pointer is near the top navigation bar (enables magnified hit area). */
  navNear: boolean
  /** Active open-palm edge scroll zone and engagement state. */
  scrollZone: AirScrollZone
  scrollActive: boolean
  scrollHoldProgress: number
  /** Timestamp & geometry of the most recent confirmed click (for burst particle effect). */
  lastConfirmedAt: number
  lastConfirmedBy: 'pinch' | 'dwell' | null
  lastConfirmedRect: AirTargetRect | null
  lastConfirmedPoint: AirPoint | null
}

export interface AirUiContextValue {
  enabled: boolean
  status: AirUiStatus
  reducedMotion: boolean
  guideVisible: boolean
  /** True while auto-resuming camera after full-page navigation between browsing pages. */
  reconnecting: boolean
  dismissGuide: () => void
  toggle: () => void
  disable: () => void
  /** Subscribe to high-frequency hand/cursor updates without causing React re-renders. */
  subscribeFrame: (listener: (frame: AirUiLiveFrame) => void) => () => void
  /** Read latest live frame snapshot imperatively. */
  getLatestFrame: () => AirUiLiveFrame
}

export const IDLE_CLICK_SNAPSHOT: AirClickSnapshot = {
  visible: false,
  pointer: null,
  hoveredTargetId: null,
  dwellProgress: 0,
  pinchProgress: 0,
  cooldownActive: false,
  confirmedTargetId: null,
  confirmedBy: null,
}

export const IDLE_LIVE_FRAME: AirUiLiveFrame = {
  now: 0,
  present: false,
  gesture: 'none',
  rawDispersion: 0,
  handCenter: { x: 0.5, y: 0.5 },
  click: IDLE_CLICK_SNAPSHOT,
  hoveredRect: null,
  navNear: false,
  scrollZone: 'none',
  scrollActive: false,
  scrollHoldProgress: 0,
  lastConfirmedAt: -Infinity,
  lastConfirmedBy: null,
  lastConfirmedRect: null,
  lastConfirmedPoint: null,
}

export const AirUiContext = createContext<AirUiContextValue | null>(null)

export function useAirUi(): AirUiContextValue | null {
  return useContext(AirUiContext)
}
