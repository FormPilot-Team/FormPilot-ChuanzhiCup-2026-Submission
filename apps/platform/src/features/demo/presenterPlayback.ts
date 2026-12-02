/** A separate display media follows the canonical training video. The master is never sought or paused here. */
export function followPresenterClock(master: HTMLVideoElement, display: HTMLVideoElement, forceSeek = false, onFailure?: () => void): void {
  display.muted = true
  display.playbackRate = master.playbackRate
  if (display.readyState < 1) return
  const drift = Math.abs(display.currentTime - master.currentTime)
  if (forceSeek || drift > 0.18) display.currentTime = master.currentTime
  if (master.paused || master.ended || master.seeking) {
    display.pause()
  } else if (display.paused) {
    // A rejected play is reported by the caller; it must not pause the user's training.
    void display.play().catch(() => onFailure?.())
  }
}

/** Decode a side-by-side RGB/greyscale alpha frame into a transparent output. */
export function applySplitAlpha(rgba: Uint8ClampedArray, mask: Uint8ClampedArray, invert = false): void {
  if (rgba.length !== mask.length || rgba.length % 4 !== 0) throw new Error('Mismatched alpha frame dimensions')
  for (let index = 0; index < rgba.length; index += 4) {
    const alpha = Math.round((mask[index] + mask[index + 1] + mask[index + 2]) / 3)
    rgba[index + 3] = invert ? 255 - alpha : alpha
  }
}
