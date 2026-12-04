import type { RoutineProgram } from './types'

// The source manifest and reference poses retain their original time axes.
// These endpoints were checked against the final non-transparent frames in dh-1.0.0.
export const YIJINJING_PLAYBACK_END = 763.13
export const WUQINXI_RELAXATION_START = 783.6
export const WUQINXI_RELAXATION_CUE = '两掌引气下落于腹前，搓手、浴面，调匀呼吸，放松收势。'

export function demonstrationEnd(program: RoutineProgram): number {
  if (program.id === 'yijinjing') return YIJINJING_PLAYBACK_END
  if (program.id === 'wuqinxi') return WUQINXI_RELAXATION_START
  return program.video.durationSeconds
}

export function routinePlaybackEnd(program: RoutineProgram): number {
  return program.id === 'yijinjing' ? YIJINJING_PLAYBACK_END : program.video.durationSeconds
}

export function inRoutineRelaxation(program: RoutineProgram, seconds: number): boolean {
  return program.id === 'wuqinxi' && seconds >= WUQINXI_RELAXATION_START
}

interface PlaybackTick {
  now: number
  playing: boolean
  rate: number
  mediaSeconds?: number
  mediaEnded?: boolean
}

export class RoutinePlaybackClock {
  private lastTick?: number
  seconds: number

  constructor(private readonly start: number, private readonly end: number, private readonly mediaEnd: number) {
    this.seconds = start
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return
    this.seconds = Math.min(this.end, Math.max(this.start, seconds))
    this.lastTick = undefined
  }

  advance({ now, playing, rate, mediaSeconds, mediaEnded }: PlaybackTick) {
    const from = this.seconds
    const elapsed = this.lastTick === undefined ? 0 : now - this.lastTick
    this.lastTick = playing ? now : undefined
    if (!playing) return { from, mediaMs: 0, relaxationMs: 0 }

    // The relaxation timer ignores gaps caused by background tabs or a suspended renderer.
    if (from >= this.mediaEnd && this.mediaEnd < this.end) {
      if (elapsed > 0 && elapsed <= 250) this.seconds = Math.min(this.end, from + elapsed * rate / 1000)
      return { from, mediaMs: 0, relaxationMs: (this.seconds - from) * 1000 / rate }
    }

    if (mediaSeconds === undefined || !Number.isFinite(mediaSeconds)) return { from, mediaMs: 0, relaxationMs: 0 }
    const boundary = Math.min(this.end, this.mediaEnd)
    const to = mediaEnded && Math.abs(mediaSeconds - boundary) <= 0.12 ? boundary : Math.min(mediaSeconds, boundary)
    // The current time can be a fraction behind after a new decoder seeks to the preserved position.
    this.seconds = Math.max(from, to)
    const delta = this.seconds - from
    const continuous = delta <= Math.max(0.15, Math.min(elapsed, 250) * rate / 1000 + 0.12)
    return { from, mediaMs: continuous ? delta * 1000 / rate : 0, relaxationMs: 0 }
  }
}
