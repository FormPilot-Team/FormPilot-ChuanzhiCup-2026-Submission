import { createContext, useContext } from 'react'
import type { AirClickSnapshot, AirGestureKind, AirPoint } from './airGestureEngine'

export type AirUiStatus = 'off' | 'starting' | 'active' | 'fallback'

export interface AirUiLiveFrame {
  now: number
  present: boolean
  gesture: AirGestureKind
  rawDispersion: number
  handCenter: AirPoint
  click: AirClickSnapshot
  /** Timestamp of the most recent confirmed click (for brief visual pulse). */
  lastConfirmedAt: number
  lastConfirmedBy: 'pinch' | 'dwell' | null
}

export interface AirUiContextValue {
  enabled: boolean
  status: AirUiStatus
  reducedMotion: boolean
  guideVisible: boolean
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
  lastConfirmedAt: -Infinity,
  lastConfirmedBy: null,
}

export const AirUiContext = createContext<AirUiContextValue | null>(null)

export function useAirUi(): AirUiContextValue | null {
  return useContext(AirUiContext)
}
