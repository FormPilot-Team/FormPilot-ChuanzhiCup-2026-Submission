import { companionClips, isCompanionVoiceEnabled, say, type CompanionClip } from '../../features/voice/companion/pack'
import type { VoiceGuideEventKind, VoicePriority } from '../../features/voice/VoiceGuidePolicy'

export interface VoicePlaybackState {
  isSpeaking: boolean
  currentMessage?: string
  currentEvent?: VoiceGuideEventKind
  priority?: VoicePriority
  utteranceId?: number
  startedAt?: number
}

export interface SpeechAdapter {
  speak(message: string, priority: VoicePriority, interrupt: boolean, event: VoiceGuideEventKind): void
  cancel(): void
  setMuted(muted: boolean): void
  isAvailable(): boolean
  currentPriority(): VoicePriority | undefined
  currentEvent(): VoiceGuideEventKind | undefined
  onAvailabilityChange(listener: (available: boolean) => void): () => void
  onPlaybackStateChange(listener: (state: VoicePlaybackState) => void): () => void
  dispose(): void
}

/** Neural voices the browser may offer (Edge: "Microsoft Xiaoxiao Online (Natural)"); far less robotic than Huihui/Yaoyao. */
const NATURAL_VOICE_RE = /natural|neural/iu
const PREFERRED_NATURAL_RE = /xiaoxiao|晓晓|xiaoyi|晓伊/iu

export function selectChineseVoice(voices: ReadonlyArray<SpeechSynthesisVoice>): SpeechSynthesisVoice | undefined {
  const chinese = voices.filter((voice) => voice.lang.toLowerCase().startsWith('zh'))
  return [...chinese].sort((left, right) => {
    const score = (voice: SpeechSynthesisVoice) => {
      const lang = voice.lang.toLowerCase()
      const natural = NATURAL_VOICE_RE.test(voice.name) ? 20 + (PREFERRED_NATURAL_RE.test(voice.name) ? 5 : 0) : 0
      return natural + (voice.localService ? 4 : 0) + (lang === 'zh-cn' ? 3 : 0) + (lang.includes('hans') ? 2 : 0) + (voice.default ? 1 : 0)
    }
    return score(right) - score(left)
  })[0]
}

/**
 * Optional local neural voice service (scripts/voice/tts-server.py, loopback only). It turns a coaching line into speech
 * with a natural voice and caches it. When it is not running, the browser's own speech synthesis is used as before.
 * Off by default; a build points at it with VITE_LOCAL_TTS_URL, e.g. http://127.0.0.1:4323 ("off" disables it).
 */
export function localTtsUrl(env: { VITE_LOCAL_TTS_URL?: string } = import.meta.env as { VITE_LOCAL_TTS_URL?: string }): string | null {
  const url = env.VITE_LOCAL_TTS_URL?.trim() ?? ''
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+$/u.test(url) ? url : null
}

/** Lines that must start the instant they are asked for; loaded before the first countdown. */
const PRIMED = ['count_3', 'count_2', 'count_1', 'start', 'start_follow', 'start_reps', 'start_hold', 'pause', 'pause_course', 'lost']
/** A breath between two recorded lines of one message. */
const CLIP_GAP_MS = 260

interface AudioLine {
  url: string
  caption: string
  release: () => void
}

/**
 * Speaks a coaching line: first with the recorded companion voice, then with the optional local neural voice, and only
 * for text neither of them knows with the browser's own synthesis.
 */
export class BrowserSpeechAdapter implements SpeechAdapter {
  private pending?: number
  private neuralUrl: string | null
  private neuralState: 'unknown' | 'up' | 'down' = 'down'
  private activeAudio?: HTMLAudioElement
  private pendingNeuralId?: number
  private queuedAudio?: { release: () => void; run: () => void }
  private gapTimer?: number
  private primed?: HTMLAudioElement[]
  private activePriority?: VoicePriority
  private activeEvent?: VoiceGuideEventKind
  private activeUtterance?: SpeechSynthesisUtterance
  private muted = false
  private runtimeUnavailable = false
  private voicesLoaded = false
  private voice?: SpeechSynthesisVoice
  private availabilityListeners = new Set<(available: boolean) => void>()
  private playbackListeners = new Set<(state: VoicePlaybackState) => void>()
  private playbackState: VoicePlaybackState = { isSpeaking: false }
  private nextUtteranceId = 1
  private readonly onVoicesChanged = () => this.refreshVoices()

  constructor(
    neuralUrl: string | null = typeof window === 'undefined' || typeof Audio === 'undefined' ? null : localTtsUrl(),
    private readonly clipsFor: ((message: string) => CompanionClip[] | null) | null = isCompanionVoiceEnabled() ? companionClips : null,
  ) {
    this.neuralUrl = neuralUrl
    if (this.hasSynthesis()) this.refreshVoices()
    if (this.neuralUrl) this.probeNeural()
  }

  speak(message: string, priority: VoicePriority, interrupt: boolean, event: VoiceGuideEventKind): void {
    if (this.muted || !this.isAvailable()) return
    if (interrupt) this.cancel()
    if (this.pending !== undefined) window.clearTimeout(this.pending)
    this.activePriority = priority
    this.activeEvent = event
    this.pending = window.setTimeout(() => {
      this.pending = undefined
      const clips = this.clipsFor?.(message)
      if (clips && !this.muted) {
        this.prime()
        const lines = clips.map((clip) => ({ url: clip.url, caption: clip.say, release: () => {} }))
        this.playAudio(lines, message, priority, event, this.nextUtteranceId++)
        return
      }
      if (this.neuralState === 'up' && !this.muted) { this.speakNeural(message, priority, event); return }
      this.speakBrowser(message, priority, event)
    }, 0)
  }

  /**
   * Cached lines play in the neural voice at once. A line the service has not generated yet is spoken by the browser
   * this time while the service generates it in the background (a slow network must never delay a training cue).
   */
  private speakNeural(message: string, priority: VoicePriority, event: VoiceGuideEventKind): void {
    const utteranceId = this.nextUtteranceId++
    this.pendingNeuralId = utteranceId
    fetch(`${this.neuralUrl}/v1/tts?wait=0&text=${encodeURIComponent(message)}`)
      .then(async (response) => {
        if (this.pendingNeuralId !== utteranceId) return
        if (response.status !== 200) { this.speakBrowser(message, priority, event); return }
        const url = URL.createObjectURL(await response.blob())
        if (this.pendingNeuralId !== utteranceId) { URL.revokeObjectURL(url); return }
        this.playAudio([{ url, caption: message, release: () => URL.revokeObjectURL(url) }], message, priority, event, utteranceId)
      })
      .catch(() => {
        if (this.pendingNeuralId !== utteranceId) return
        this.neuralState = 'down'
        this.speakBrowser(message, priority, event)
      })
  }

  private prime(): void {
    if (this.primed) return
    this.primed = PRIMED.flatMap((id) => this.clipsFor?.(say(id)) ?? []).map((clip) => {
      const audio = new Audio(clip.url)
      audio.preload = 'auto'
      return audio
    })
  }

  private playAudio(lines: ReadonlyArray<AudioLine>, message: string, priority: VoicePriority, event: VoiceGuideEventKind, utteranceId: number): void {
    // Like speechSynthesis, a line that does not interrupt waits for the current one (only the latest waiting line is kept).
    if ((this.activeAudio && !this.activeAudio.ended) || this.gapTimer !== undefined) {
      this.queuedAudio?.release()
      this.queuedAudio = {
        release: () => lines.forEach((line) => line.release()),
        run: () => this.playAudio(lines, message, priority, event, utteranceId),
      }
      return
    }
    const [line, ...rest] = lines
    const audio = new Audio(line.url)
    const release = () => { audio.onplaying = null; audio.onended = null; audio.onerror = null; line.release() }
    this.activePriority = priority
    this.activeEvent = event
    audio.onplaying = () => {
      if (this.activeAudio !== audio) return
      this.setPlaybackState({ isSpeaking: true, currentMessage: line.caption, currentEvent: event, priority, utteranceId, startedAt: performance.now() })
    }
    audio.onended = () => {
      release()
      if (this.activeAudio !== audio) return
      this.activeAudio = undefined
      if (rest.length || this.queuedAudio) {
        this.gapTimer = window.setTimeout(() => {
          this.gapTimer = undefined
          if (rest.length) { this.playAudio(rest, message, priority, event, utteranceId); return }
          // Read it now: a newer line may have taken the place of the waiting one during the breath.
          const next = this.queuedAudio
          this.queuedAudio = undefined
          next?.run()
        }, CLIP_GAP_MS)
        return
      }
      this.settle()
    }
    audio.onerror = () => {
      release()
      if (this.activeAudio !== audio) return
      this.activeAudio = undefined
      if (!this.canSynthesize()) { this.settle(); return }
      this.speakBrowser(lines.length > 1 ? lines.map((item) => item.caption).join('') : message, priority, event)
    }
    this.activeAudio = audio
    void audio.play().catch((reason: { name?: string } | undefined) => {
      if (this.activeAudio !== audio) return
      if (reason?.name !== 'NotAllowedError') { audio.onerror?.(new Event('error')); return }
      // The browser waits for a first click on the page. The system voice would sound like somebody else: stay quiet.
      release()
      this.activeAudio = undefined
      this.queuedAudio?.release()
      this.queuedAudio = undefined
      this.settle()
    })
  }

  private probeNeural(): void {
    this.neuralState = 'unknown'
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    const timer = window.setTimeout(() => controller?.abort(), 1500)
    fetch(`${this.neuralUrl}/health`, { signal: controller?.signal })
      .then((response) => { this.neuralState = response.ok ? 'up' : 'down' })
      .catch(() => { this.neuralState = 'down' })
      .finally(() => { window.clearTimeout(timer); this.notifyAvailability() })
  }

  private speakBrowser(message: string, priority: VoicePriority, event: VoiceGuideEventKind): void {
    {
      try {
        if (this.muted || !this.canSynthesize()) { this.settle(); return }
        const utterance = new SpeechSynthesisUtterance(message)
        const utteranceId = this.nextUtteranceId++
        utterance.lang = 'zh-CN'
        utterance.rate = 1.05
        if (this.voice) utterance.voice = this.voice
        utterance.onstart = () => {
          if (this.activeUtterance !== utterance) return
          this.setPlaybackState({
            isSpeaking: true,
            currentMessage: message,
            currentEvent: event,
            priority,
            utteranceId,
            startedAt: performance.now(),
          })
        }
        utterance.onend = () => this.finishUtterance(utterance)
        utterance.onerror = () => {
          if (this.activeUtterance !== utterance) return
          this.runtimeUnavailable = true
          this.finishUtterance(utterance)
          this.notifyAvailability()
        }
        this.activeUtterance = utterance
        window.speechSynthesis.speak(utterance)
      } catch {
        this.runtimeUnavailable = true
        this.activeUtterance = undefined
        this.settle()
        this.notifyAvailability()
      }
    }
  }

  cancel(): void {
    if (this.pending !== undefined) {
      window.clearTimeout(this.pending)
      this.pending = undefined
    }
    if (this.gapTimer !== undefined) { window.clearTimeout(this.gapTimer); this.gapTimer = undefined }
    this.activePriority = undefined
    this.activeEvent = undefined
    this.activeUtterance = undefined
    this.pendingNeuralId = undefined
    this.queuedAudio?.release()
    this.queuedAudio = undefined
    if (this.activeAudio) {
      const audio = this.activeAudio
      this.activeAudio = undefined
      audio.onplaying = null; audio.onended = null; audio.onerror = null
      try { audio.pause() } catch { /* ignore */ }
    }
    this.setPlaybackState({ isSpeaking: false })
    if (this.hasSynthesis()) {
      try { window.speechSynthesis.cancel() } catch { this.runtimeUnavailable = true }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) this.cancel()
  }

  isAvailable(): boolean {
    return this.clipsFor !== null || this.neuralState === 'up' || this.canSynthesize()
  }

  private canSynthesize(): boolean {
    if (this.runtimeUnavailable || !this.hasSynthesis() || typeof SpeechSynthesisUtterance === 'undefined') return false
    return !this.voicesLoaded || Boolean(this.voice)
  }

  currentPriority(): VoicePriority | undefined {
    return this.activePriority
  }

  currentEvent(): VoiceGuideEventKind | undefined {
    return this.activeEvent
  }

  onAvailabilityChange(listener: (available: boolean) => void): () => void {
    if (this.availabilityListeners.size === 0 && this.hasSynthesis()) {
      window.speechSynthesis.addEventListener?.('voiceschanged', this.onVoicesChanged)
    }
    this.availabilityListeners.add(listener)
    listener(this.isAvailable())
    return () => {
      this.availabilityListeners.delete(listener)
      if (this.availabilityListeners.size === 0 && this.hasSynthesis()) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', this.onVoicesChanged)
      }
    }
  }

  onPlaybackStateChange(listener: (state: VoicePlaybackState) => void): () => void {
    this.playbackListeners.add(listener)
    listener(this.playbackState)
    return () => this.playbackListeners.delete(listener)
  }

  dispose(): void {
    this.cancel()
    if (this.hasSynthesis()) window.speechSynthesis.removeEventListener?.('voiceschanged', this.onVoicesChanged)
    this.availabilityListeners.clear()
    this.playbackListeners.clear()
  }

  private hasSynthesis(): boolean {
    return typeof window !== 'undefined' && typeof window.speechSynthesis?.speak === 'function'
  }

  private refreshVoices(): void {
    try {
      const voices = window.speechSynthesis.getVoices()
      this.voicesLoaded = voices.length > 0
      this.voice = selectChineseVoice(voices)
    } catch {
      this.runtimeUnavailable = true
    }
    this.notifyAvailability()
  }

  private finishUtterance(utterance: SpeechSynthesisUtterance): void {
    if (this.activeUtterance !== utterance) return
    this.activeUtterance = undefined
    this.settle()
  }

  private settle(): void {
    this.activePriority = undefined
    this.activeEvent = undefined
    this.setPlaybackState({ isSpeaking: false })
  }

  private setPlaybackState(state: VoicePlaybackState): void {
    if (!state.isSpeaking && !this.playbackState.isSpeaking) return
    this.playbackState = state
    for (const listener of this.playbackListeners) listener(state)
  }

  private notifyAvailability(): void {
    const available = this.isAvailable()
    for (const listener of this.availabilityListeners) listener(available)
  }
}
