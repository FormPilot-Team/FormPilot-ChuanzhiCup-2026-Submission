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
