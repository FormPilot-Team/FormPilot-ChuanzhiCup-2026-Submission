// Loaded before the packaged game. Standalone pages keep their native lifecycle.
(() => {
  const data = window.frameElement?.dataset
  if (!data?.launch) return
  const launch = JSON.parse(data.launch)
  const tracks = new Set()
  let closed = false
  function release() {
    closed = true
    for (const track of tracks) track.stop()
    tracks.clear()
    window.speechSynthesis?.cancel()
  }
  addEventListener('pagehide', release, { once: true })
  const media = navigator.mediaDevices
  if (media?.getUserMedia) {
    const get = media.getUserMedia.bind(media)
    media.getUserMedia = async constraints => {
      if (closed) throw new DOMException('Already returned', 'AbortError')
      const stream = await get(constraints)
      for (const track of stream.getTracks()) tracks.add(track)
      if (closed) {
        release()
        throw new DOMException('Already returned', 'AbortError')
      }
      return stream
    }
  }
  // A page can show its buttons before its scripts have run: seconds when the package is read from a USB stick. Hold a
  // press made in that gap, show that it was received, and deliver it once the game can answer.
  let held = null
  const hold = event => {
    const button = event.target.closest('button')
    if (!button) return
    event.preventDefault()
    event.stopImmediatePropagation()
    held?.pulse.cancel()
    held = { button, pulse: button.animate({ opacity: [1, 0.5] }, { duration: 500, iterations: Infinity, direction: 'alternate' }) }
  }
  addEventListener('click', hold, true)
  // The timeout lets the page's own DOMContentLoaded handlers go first.
  document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
    removeEventListener('click', hold, true)
    held?.pulse.cancel()
    if (held?.button.checkVisibility()) held.button.click()
  }), { once: true })
  let round = null
  window.island = {
    launch, release,
    back() {
      release()
      parent.postMessage({ type: 'island:back' }, location.origin)
    },
    begin() {
      round = { id: crypto.randomUUID(), start: performance.now() }
    },
    finish({ score, durationMs, accuracy = null, stability = null, islandItems }) {
      if (closed || !round) return
      const result = {
        gameId: launch.gameId, sessionId: round.id, actionType: launch.binding ? 'workshop' : data.action,
        durationMs: Math.round(durationMs ?? performance.now() - round.start),
        score, accuracy, stability, islandItems, playedAt: new Date().toISOString()
      }
      round = null
      parent.postMessage({ type: 'island:result', result }, location.origin)
    }
  }
})()
