import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BrowserSpeechAdapter } from '../../adapters/speech/BrowserSpeechAdapter'
import { chime, type ChimeId } from './chime'
import { hasCompanionLine, say } from './companion/pack'

export interface CoachVoice {
  enabled: boolean
  speaking: boolean
  toggle: () => void
  /** Speaks recorded lines one after the other. A line that does not interrupt waits for the one before it. */
  tell: (ids: string | ReadonlyArray<string>, interrupt?: boolean) => void
  note: (id: ChimeId, step?: number) => void
  hush: () => void
}

const MUTED_KEY = 'formpilot.voice.muted'
function readMuted(): boolean { try { return localStorage.getItem(MUTED_KEY) === '1' } catch { return false } }
function writeMuted(muted: boolean): void { try { if (muted) localStorage.setItem(MUTED_KEY, '1'); else localStorage.removeItem(MUTED_KEY) } catch { /* only for this page then */ } }

/** The companion voice for pages without the training runtime's voice policy: the check, the short lesson, today's cards. */
export function useCoachVoice(): CoachVoice {
  const adapterRef = useRef<BrowserSpeechAdapter | null>(null)
  const [enabled, setEnabled] = useState(() => !readMuted())
  const enabledRef = useRef(enabled)
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    const adapter = new BrowserSpeechAdapter()
    adapterRef.current = adapter
    const stop = adapter.onPlaybackStateChange((state) => setSpeaking(state.isSpeaking))
    return () => { stop(); adapter.dispose(); adapterRef.current = null }
  }, [])
  const tell = useCallback((ids: string | ReadonlyArray<string>, interrupt = false) => {
    if (!enabledRef.current) return
    const text = say(...(typeof ids === 'string' ? [ids] : ids).filter(hasCompanionLine))
    if (text) adapterRef.current?.speak(text, 2, interrupt, 'guide')
  }, [])
  const note = useCallback((id: ChimeId, step?: number) => { if (enabledRef.current) chime(id, step) }, [])
  const hush = useCallback(() => adapterRef.current?.cancel(), [])
  const toggle = useCallback(() => {
    const next = !enabledRef.current
    enabledRef.current = next
    writeMuted(!next)
    if (!next) adapterRef.current?.cancel()
    setEnabled(next)
  }, [])
  return useMemo(() => ({ enabled, speaking, toggle, tell, note, hush }), [enabled, speaking, toggle, tell, note, hush])
}
