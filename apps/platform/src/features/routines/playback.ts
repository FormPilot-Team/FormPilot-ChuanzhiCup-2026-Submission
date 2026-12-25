import type { RoutineProgram } from './types'

// 五禽戏 ends with rubbing the hands and the face. The digital human shows it, but hands in front of the face
// cannot be compared reliably, so this part is guided and timed without being scored.
export const WUQINXI_RELAXATION_START = 783.6
export const WUQINXI_RELAXATION_CUE = '搓热两手，轻轻浴面，调匀呼吸，放松收势'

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

  constructor(private readonly start: number, private readonly end: number) {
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
    if (!playing) return { from, mediaMs: 0 }
    if (mediaSeconds === undefined || !Number.isFinite(mediaSeconds)) return { from, mediaMs: 0 }
    const to = mediaEnded && Math.abs(mediaSeconds - this.end) <= 0.12 ? this.end : Math.min(mediaSeconds, this.end)
    // The current time can be a fraction behind after a new decoder seeks to the preserved position.
    this.seconds = Math.max(from, to)
    const delta = this.seconds - from
    const continuous = delta <= Math.max(0.15, Math.min(elapsed, 250) * rate / 1000 + 0.12)
    return { from, mediaMs: continuous ? delta * 1000 / rate : 0 }
  }
}
