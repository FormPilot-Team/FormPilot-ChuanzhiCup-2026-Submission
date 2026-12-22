/**
 * Small notes for moments that need no words: a counted repetition, a finished part, a card turning over, a lit lantern.
 * Made on the spot with Web Audio (a soft struck bar), so there is no file to load. Silent when the browser has no audio.
 */
export type ChimeId = 'rep' | 'stage' | 'card' | 'lantern' | 'grow' | 'done'

/** A pentatonic scale from C5: any order of notes sounds friendly. */
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98]
/** [scale step, start in ms, loudness] */
const TUNES: Readonly<Record<Exclude<ChimeId, 'rep'>, ReadonlyArray<readonly [number, number, number]>>> = {
  stage: [[2, 0, 0.9], [4, 110, 0.9], [5, 230, 1]],
  card: [[3, 0, 0.7], [5, 70, 0.8]],
  lantern: [[4, 0, 0.8], [6, 120, 0.8], [8, 260, 0.7]],
  grow: [[0, 0, 0.7], [2, 120, 0.75], [3, 240, 0.8], [5, 380, 0.9]],
  done: [[0, 0, 0.8], [2, 130, 0.85], [4, 260, 0.9], [5, 400, 1], [7, 560, 0.7]],
}

let context: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null
  try { context ??= new AudioContext() } catch { return null }
  if (context.state === 'suspended') void context.resume().catch(() => {})
  return context
}

function strike(ctx: AudioContext, frequency: number, at: number, loudness: number): void {
  const out = ctx.createGain()
  out.gain.setValueAtTime(0.0001, at)
  out.gain.exponentialRampToValueAtTime(0.13 * loudness, at + 0.008)
  out.gain.exponentialRampToValueAtTime(0.0001, at + 1.1)
  out.connect(ctx.destination)
  // A struck bar: the tone, a quiet octave, and a short high ring.
  for (const [ratio, level, length] of [[1, 1, 1.1], [2, 0.22, 0.6], [3.93, 0.12, 0.18]] as const) {
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency * ratio
    gain.gain.setValueAtTime(level, at)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
    oscillator.connect(gain).connect(out)
    oscillator.start(at)
    oscillator.stop(at + length + 0.05)
  }
}

/** `step` climbs the scale for counted repetitions. */
export function chime(id: ChimeId, step = 0): void {
  const ctx = audio()
  if (!ctx) return
  const notes = id === 'rep' ? [[Math.min(step, SCALE.length - 1), 0, 0.8] as const] : TUNES[id]
  try { for (const [note, delay, loudness] of notes) strike(ctx, SCALE[note], ctx.currentTime + 0.01 + delay / 1000, loudness) } catch { /* no sound is fine */ }
}
