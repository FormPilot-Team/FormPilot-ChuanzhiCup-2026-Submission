import { useEffect, useState } from 'react'

/**
 * 技术透视模式 (X-ray): an opt-in overlay that shows how the AI Coach reached a result: the on-device decision pipeline
 * and the steps the coach flow took. It is for demos and judges; ordinary users never see it unless they turn it on. It only re-displays data the page already has; it never changes a recommendation or an answer.
 *
 * On: `?xray=1` (kept for this tab in sessionStorage) or Ctrl+Shift+X. Off: `?xray=0` or Ctrl+Shift+X again.
 */
export const XRAY_STORAGE_KEY = 'formpilot.xray'
const EVENT = 'formpilot:xray'

function readInitial(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const param = new URLSearchParams(window.location.search).get('xray')
    if (param === '1') { window.sessionStorage.setItem(XRAY_STORAGE_KEY, '1'); return true }
    if (param === '0') { window.sessionStorage.removeItem(XRAY_STORAGE_KEY); return false }
    return window.sessionStorage.getItem(XRAY_STORAGE_KEY) === '1'
  } catch { return false }
}

export function setXrayMode(on: boolean): void {
  try {
    if (on) window.sessionStorage.setItem(XRAY_STORAGE_KEY, '1')
    else window.sessionStorage.removeItem(XRAY_STORAGE_KEY)
  } catch { /* storage unavailable: the toggle still works for this page */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }))
}

export function useXrayMode(): boolean {
  const [on, setOn] = useState(readInitial)
  useEffect(() => {
    const onToggle = (event: Event) => setOn(Boolean((event as CustomEvent<boolean>).detail))
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && (event.key === 'X' || event.key === 'x')) {
        event.preventDefault()
        setXrayMode(!(window.sessionStorage.getItem(XRAY_STORAGE_KEY) === '1'))
      }
    }
    window.addEventListener(EVENT, onToggle)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener(EVENT, onToggle); window.removeEventListener('keydown', onKey) }
  }, [])
  return on
}
