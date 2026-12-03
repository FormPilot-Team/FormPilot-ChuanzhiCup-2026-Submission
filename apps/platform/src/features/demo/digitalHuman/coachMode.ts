import type { DigitalHumanRoutine } from './manifest'

/**
 * How the digital-human coach is drawn:
 *   'webm'   — the <video> shows the VP9 + alpha WebM directly (Chrome / Edge / Firefox; verified on Edge 158 and
 *              Chrome for Testing 153, Windows 11)
 *   'packed' — the <video> plays the packed H.264 (premultiplied colour on top, alpha below) and a WebGL canvas
 *              composites it every frame (Safari / iOS, which cannot decode WebM alpha; not yet tested on a device)
 *   'mp4'    — the opaque H.264 on the clean stage background #EEF2F6 (any browser, no transparency)
 * In every mode the same <video> element is the clock, so play / pause / currentTime / seek behave identically.
 */
export type CoachMode = 'webm' | 'packed' | 'mp4'

export interface CoachModeProbe {
  userAgent: string
  canPlayType: (type: string) => string
  hasWebGL: () => boolean
}

function browserProbe(): CoachModeProbe | undefined {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return undefined
  const video = document.createElement('video')
  return {
    userAgent: navigator.userAgent,
    canPlayType: (type) => video.canPlayType(type),
    hasWebGL: () => Boolean(document.createElement('canvas').getContext('webgl')),
  }
}

export function detectCoachMode(probe: CoachModeProbe | undefined = browserProbe()): CoachMode {
  if (!probe) return 'mp4'
  // Safari / iOS WebKit report VP9 for plain WebM but drop the alpha channel; route them to the packed path.
  const appleWebKit = /AppleWebKit/.test(probe.userAgent) && !/Chrome|Chromium|Edg\//.test(probe.userAgent)
  if (!appleWebKit && probe.canPlayType('video/webm; codecs="vp9, opus"')) return 'webm'
  if (probe.hasWebGL() && probe.canPlayType('video/mp4; codecs="avc1.640020, mp4a.40.2"')) return 'packed'
  return 'mp4'
}

export function coachMediaSource(routine: DigitalHumanRoutine, mode: CoachMode): string {
  if (mode === 'webm') return routine.transparentVideo.web.src
  if (mode === 'packed') return routine.packedAlphaVideo.src
  return routine.fallbackVideo.src
}
