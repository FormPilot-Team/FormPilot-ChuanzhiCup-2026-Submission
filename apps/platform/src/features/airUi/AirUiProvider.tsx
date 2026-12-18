import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { COACH_PATH, HOME_PATH } from '../../app/routes'
import { AirClickController, classifyHandLandmarks } from './airGestureEngine'
import { releaseAllAirUiCameras, startAirHandTracker, type AirHandTrackerHandle } from './airHandTracker'
import {
  AirUiContext,
  IDLE_LIVE_FRAME,
  type AirUiContextValue,
  type AirUiLiveFrame,
  type AirUiStatus,
} from './airUiContextCore'
import { hasSeenAirUiGuide, markAirUiGuideSeen, readAirUiPreference, writeAirUiPreference } from './airUiStorage'

const GUIDE_DURATION_MS = 3200
const MIN_TARGET_DIMENSION_PX = 56

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function isAirUiEligibleHref(href: string): boolean {
  try {
    const url = new URL(href, window.location.origin)
    if (url.origin !== window.location.origin) return false
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
    return path === HOME_PATH || path === '/index.html' || path === COACH_PATH
  } catch {
    return false
  }
}

function isInteractiveAirTarget(el: HTMLElement): boolean {
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'FORM') return false
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  if (Math.max(rect.width, rect.height) < MIN_TARGET_DIMENSION_PX) return false
  return true
}

function hitTestAirTarget(clientX: number, clientY: number): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return null
  const stack = document.elementsFromPoint(clientX, clientY)
  for (const node of stack) {
    if (!(node instanceof HTMLElement)) continue
    const candidate = node.closest<HTMLElement>('[data-air-target]')
    if (candidate && isInteractiveAirTarget(candidate)) {
      return candidate
    }
  }
  return null
}

function targetIdOf(el: HTMLElement, fallbackCounter: { next: number }): string {
  const explicit = el.getAttribute('data-air-target')
  if (explicit && explicit !== 'true' && explicit.trim().length > 0) return explicit.trim()
  const testId = el.getAttribute('data-testid')
  if (testId) return testId
  const assigned = el.dataset.airTargetUid
  if (assigned) return assigned
  const created = `air-target-${fallbackCounter.next++}`
  el.dataset.airTargetUid = created
  return created
}

export function AirUiProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState<boolean>(() => readAirUiPreference())
  const [status, setStatus] = useState<AirUiStatus>(() => (readAirUiPreference() ? 'starting' : 'off'))
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotion)
  const [guideVisible, setGuideVisible] = useState<boolean>(false)

  const listenersRef = useRef<Set<(frame: AirUiLiveFrame) => void>>(new Set())
  const latestFrameRef = useRef<AirUiLiveFrame>(IDLE_LIVE_FRAME)
  const trackerRef = useRef<AirHandTrackerHandle | null>(null)
  const clickControllerRef = useRef<AirClickController>(new AirClickController())
  const hoveredElRef = useRef<HTMLElement | null>(null)
  const wasPinchingRef = useRef<boolean>(false)
  const uidCounterRef = useRef<{ next: number }>({ next: 1 })
  const guideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const emitFrame = useCallback((frame: AirUiLiveFrame) => {
    latestFrameRef.current = frame
    for (const listener of listenersRef.current) {
      listener(frame)
    }
  }, [])

  const clearHover = useCallback(() => {
    if (hoveredElRef.current) {
      hoveredElRef.current.removeAttribute('data-air-hovered')
      hoveredElRef.current = null
    }
  }, [])

  const stopTracker = useCallback(() => {
    trackerRef.current?.stop()
    trackerRef.current = null
    clickControllerRef.current.reset()
    wasPinchingRef.current = false
    clearHover()
    emitFrame(IDLE_LIVE_FRAME)
  }, [clearHover, emitFrame])

  const dismissGuide = useCallback(() => {
    setGuideVisible(false)
    if (guideTimerRef.current) {
      clearTimeout(guideTimerRef.current)
      guideTimerRef.current = null
    }
  }, [])

  // Track prefers-reduced-motion reactively.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReducedMotion(query.matches)
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [])

  // Synchronously release camera BEFORE navigating away from Home or AI Coach (e.g. Training, Routines, Games).
  useEffect(() => {
    const onCaptureClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest<HTMLAnchorElement>('a[href]')
      if (!anchor) return
      if (!isAirUiEligibleHref(anchor.href)) {
        releaseAllAirUiCameras()
        stopTracker()
      }
    }
    const onPageHide = () => {
      releaseAllAirUiCameras()
      stopTracker()
    }
    document.addEventListener('click', onCaptureClick, true)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onPageHide)
    return () => {
      document.removeEventListener('click', onCaptureClick, true)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onPageHide)
    }
  }, [stopTracker])

  // Start/stop local hand tracking according to `enabled` and page visibility.
  useEffect(() => {
    if (!enabled) {
      stopTracker()
      setStatus('off')
      dismissGuide()
      return
    }

    let cancelled = false

    const startIfVisible = () => {
      if (cancelled || document.hidden) return
      stopTracker()
      setStatus('starting')
      trackerRef.current = startAirHandTracker({
        onReady: () => {
          if (cancelled) return
          setStatus('active')
          if (!hasSeenAirUiGuide()) {
            markAirUiGuideSeen()
            setGuideVisible(true)
            if (guideTimerRef.current) clearTimeout(guideTimerRef.current)
            guideTimerRef.current = setTimeout(() => {
              setGuideVisible(false)
              guideTimerRef.current = null
            }, GUIDE_DURATION_MS)
          }
        },
        onFallback: () => {
          if (cancelled) return
          // Quietly fall back to the original orb without error dialogs or toasts.
          stopTracker()
          setStatus('fallback')
          setEnabled(false)
          writeAirUiPreference(false)
          dismissGuide()
        },
        onFrame: ({ now, landmarks }) => {
          if (cancelled) return
          const classified = classifyHandLandmarks(landmarks, wasPinchingRef.current)
          wasPinchingRef.current = classified.valid && classified.gesture === 'pinch'

          const smoothed = clickControllerRef.current.smoothPointer(
            now,
            classified.valid,
            classified.valid ? classified.pointerRaw : null,
          )

          let hoveredEl: HTMLElement | null = null
          let hoveredId: string | null = null
          if (classified.valid && smoothed) {
            const clientX = smoothed.x * window.innerWidth
            const clientY = smoothed.y * window.innerHeight
            hoveredEl = hitTestAirTarget(clientX, clientY)
            if (hoveredEl) {
              hoveredId = targetIdOf(hoveredEl, uidCounterRef.current)
            }
          }

          if (hoveredEl !== hoveredElRef.current) {
            hoveredElRef.current?.removeAttribute('data-air-hovered')
            hoveredEl?.setAttribute('data-air-hovered', 'true')
            hoveredElRef.current = hoveredEl
          }

          const click = clickControllerRef.current.step({
            now,
            present: classified.valid,
            gesture: classified.gesture,
            pointerRaw: classified.valid ? classified.pointerRaw : null,
            hoveredTargetId: hoveredId,
          })

          let lastConfirmedAt = latestFrameRef.current.lastConfirmedAt
          let lastConfirmedBy = latestFrameRef.current.lastConfirmedBy

          if (click.confirmedTargetId && hoveredEl) {
            lastConfirmedAt = now
            lastConfirmedBy = click.confirmedBy
            const anchor = hoveredEl.closest<HTMLAnchorElement>('a[href]')
            if (anchor && !isAirUiEligibleHref(anchor.href)) {
              releaseAllAirUiCameras()
              stopTracker()
            }
            hoveredEl.click()
          }

          emitFrame({
            now,
            present: classified.valid,
            gesture: classified.gesture,
            rawDispersion: classified.rawDispersion,
            handCenter: classified.palmCenter,
            click,
            lastConfirmedAt,
            lastConfirmedBy,
          })
        },
      })
    }

    const onVisibility = () => {
      if (document.hidden) {
        stopTracker()
        setStatus('off')
      } else {
        startIfVisible()
      }
    }

    startIfVisible()
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      stopTracker()
      dismissGuide()
    }
  }, [dismissGuide, emitFrame, enabled, stopTracker])

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev
      writeAirUiPreference(next)
      return next
    })
  }, [])

  const disable = useCallback(() => {
    writeAirUiPreference(false)
    setEnabled(false)
  }, [])

  const subscribeFrame = useCallback((listener: (frame: AirUiLiveFrame) => void) => {
    listenersRef.current.add(listener)
    return () => {
      listenersRef.current.delete(listener)
    }
  }, [])

  const getLatestFrame = useCallback(() => latestFrameRef.current, [])

  const value = useMemo<AirUiContextValue>(
    () => ({
      enabled,
      status,
      reducedMotion,
      guideVisible,
      dismissGuide,
      toggle,
      disable,
      subscribeFrame,
      getLatestFrame,
    }),
    [disable, dismissGuide, enabled, getLatestFrame, guideVisible, reducedMotion, status, subscribeFrame, toggle],
  )

  return <AirUiContext.Provider value={value}>{children}</AirUiContext.Provider>
}
