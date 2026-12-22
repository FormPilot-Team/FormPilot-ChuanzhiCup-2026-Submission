import CLIPS from './clips.json'
import LINES from './lines.json'

/**
 * The recorded companion voice. Every line is a short clip in public/assets/voice, made ahead of time on our own machine
 * (scripts/voice/companion), so it plays offline and sounds the same on every computer.
 *
 * `text` is what the training logic asks for; `say` is what the clip says, and what a caption should show.
 */
export interface CompanionLine {
  id: string
  text: string
  say?: string
  /** What the synthesiser was given, when a character needed another spelling to be read correctly. */
  rec?: string
  group?: string
}

export interface CompanionClip {
  id: string
  url: string
  say: string
  seconds: number
}

const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/voice/companion/`
const PREFERENCE_KEY = 'formpilot.voice.companion'

export const COMPANION_LINES: ReadonlyArray<CompanionLine> = LINES
const SECONDS: Readonly<Record<string, number>> = CLIPS

const plain = (text: string) => text.replace(/[\s，。！？、；：,.!?;:…—“”"'·]/gu, '')

const BY_ID = new Map(COMPANION_LINES.map((line) => [line.id, line]))
const BY_TEXT = new Map<string, CompanionLine>()
for (const line of COMPANION_LINES) {
  const key = plain(line.text)
  if (SECONDS[line.id] && !BY_TEXT.has(key)) BY_TEXT.set(key, line)
}
const KEYS = [...BY_TEXT.keys()].sort((left, right) => right.length - left.length)
const resolved = new Map<string, CompanionClip[] | null>()

function clip(line: CompanionLine): CompanionClip {
  return { id: line.id, url: `${BASE}${line.id}.mp3`, say: line.say ?? line.text, seconds: SECONDS[line.id] }
}

function split(rest: string): CompanionLine[] | null {
  if (!rest) return []
  for (const key of KEYS) {
    if (!rest.startsWith(key)) continue
    const tail = split(rest.slice(key.length))
    if (tail) return [BY_TEXT.get(key) as CompanionLine, ...tail]
  }
  return null
}

/** The clips that together say `message`, or null when any part of it was never recorded. */
export function companionClips(message: string): CompanionClip[] | null {
  const key = plain(message)
  if (!key) return null
  if (!resolved.has(key)) resolved.set(key, split(key)?.map(clip) ?? null)
  return resolved.get(key) ?? null
}

/** Several recorded lines as one message, e.g. greeting + programme + where to stand. */
export function say(...ids: Array<string | undefined>): string {
  return ids.filter((id): id is string => Boolean(id)).map((id) => {
    const line = BY_ID.get(id)
    if (!line) throw new Error(`Unknown companion line: ${id}`)
    return /[。！？]$/u.test(line.text) ? line.text : `${line.text}。`
  }).join('')
}

/** The first visit gets an introduction, later ones a familiar hello. */
export function companionGreeting(visit: number): string {
  return visit <= 0 ? 'hi_1' : visit % 2 ? 'hi_2' : 'hi_3'
}

export function hasCompanionLine(id: string): boolean {
  return BY_ID.has(id)
}

/** Roughly how long a message takes to say; exact when it is recorded. */
export function spokenSeconds(message: string): number {
  const clips = companionClips(message)
  return clips ? clips.reduce((sum, item) => sum + item.seconds, 0) : plain(message).length / 4
}

export function isCompanionVoiceEnabled(): boolean {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return false
  try { return window.localStorage.getItem(PREFERENCE_KEY) !== 'off' } catch { return true }
}
