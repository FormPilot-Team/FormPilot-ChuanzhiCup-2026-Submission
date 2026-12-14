// Adapter for the two upstream Hands clients. The platform ships Tasks Vision and its WASM.
window.Hands = class LocalHands {
  setOptions(options) { this.options = options }
  onResults(callback) { this.callback = callback }

  async open() {
    const { HandLandmarker, FilesetResolver } = await import('/island/hands/vision.mjs')
    const vision = await FilesetResolver.forVisionTasks('/wasm')
    const { maxNumHands, minDetectionConfidence, minTrackingConfidence } = this.options
    return HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: '/island/hands/hand.task' },
      runningMode: 'VIDEO', numHands: maxNumHands, minHandDetectionConfidence: minDetectionConfidence, minTrackingConfidence,
    })
  }

  async send({ image }) {
    if (this.closed) return
    this.ready ??= this.open()
    const detector = await this.ready
    if (this.closed || this.last === image.currentTime) return
    this.last = image.currentTime
    const result = detector.detectForVideo(image, performance.now())
    this.callback({ multiHandLandmarks: result.landmarks })
  }

  async close() {
    this.closed = true
    const detector = await this.ready
    detector?.close()
  }
}
