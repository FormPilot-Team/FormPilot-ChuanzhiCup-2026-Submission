import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { IdentityTracker } from '../../features/fpId/IdentityTracker'
import type { MultiPoseFrame, PoseCandidate, TrackingSnapshot } from '../../features/fpId/types'
import type { PoseLandmark } from '../../features/pose/types'

type InputMode = 'camera' | 'video' | 'synthetic'
const EDGES: ReadonlyArray<[number, number]> = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]]

function candidateOf(raw: ReadonlyArray<{ x: number; y: number; z: number; visibility?: number; presence?: number }>, id: string): PoseCandidate {
  const landmarks: PoseLandmark[] = raw.map((point) => ({ x: point.x, y: point.y, z: point.z, visibility: point.visibility ?? 0, presence: point.presence }))
  const valid = landmarks.filter((point) => point.visibility >= 0.45 && Number.isFinite(point.x) && Number.isFinite(point.y))
  const bounds = valid.length >= 2 ? {
    xMin: Math.min(...valid.map((point) => point.x)), yMin: Math.min(...valid.map((point) => point.y)),
    xMax: Math.max(...valid.map((point) => point.x)), yMax: Math.max(...valid.map((point) => point.y)),
  } : null
  return { candidateId: id, landmarks, confidence: landmarks.reduce((sum, point) => sum + point.visibility, 0) / (landmarks.length || 1), bounds }
}

function syntheticPerson(x: number, id: string): PoseCandidate {
  const p: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x, y: 0.5, z: 0, visibility: 0, presence: 0 }))
  for (const [index, dx, y] of [[0, 0, 0.18], [11, -0.06, 0.32], [12, 0.06, 0.32], [13, -0.08, 0.46], [14, 0.08, 0.46], [15, -0.09, 0.6], [16, 0.09, 0.6], [23, -0.045, 0.57], [24, 0.045, 0.57], [25, -0.05, 0.72], [26, 0.05, 0.72], [27, -0.05, 0.89], [28, 0.05, 0.89]] as const) p[index] = { x: x + dx, y, z: 0, visibility: 1, presence: 1 }
  return candidateOf(p, id)
}

function paint(canvas: HTMLCanvasElement, video: HTMLVideoElement | null, snapshot: TrackingSnapshot, showVideo: boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const width = canvas.width
  const height = canvas.height
  ctx.clearRect(0, 0, width, height)
  if (!showVideo) { ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, width, height) }
  if (showVideo && video && video.readyState >= 2) ctx.drawImage(video, 0, 0, width, height)
  for (const track of snapshot.tracks) {
    const candidate = track.candidate
    if (!candidate) continue
    const color = track.isLockedTarget ? '#22c55e' : track.state === 'ambiguous' ? '#fbbf24' : '#38bdf8'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 3
    for (const [a, b] of EDGES) {
      const first = candidate.landmarks[a]
      const second = candidate.landmarks[b]
      if (!first || !second || first.visibility < 0.45 || second.visibility < 0.45) continue
      ctx.beginPath(); ctx.moveTo(first.x * width, first.y * height); ctx.lineTo(second.x * width, second.y * height); ctx.stroke()
    }
    for (const point of candidate.landmarks) {
      if (point.visibility < 0.45) continue
      ctx.beginPath(); ctx.arc(point.x * width, point.y * height, 3, 0, Math.PI * 2); ctx.fill()
    }
    ctx.font = 'bold 20px sans-serif'
    ctx.fillText(`${track.trackId}${track.isLockedTarget ? ' · 当前训练者' : ''}`, track.center.x * width - 45, Math.max(25, track.center.y * height - 130))
  }
}

export function FpIdLabPage() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const trackerRef = useRef(new IdentityTracker())
  const landmarkerRef = useRef<import('@mediapipe/tasks-vision').PoseLandmarker | null>(null)
  const delegateRef = useRef<'GPU' | 'CPU' | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const objectUrlRef = useRef<string | null>(null)
  const animationRef = useRef<number | null>(null)
  const sourceRef = useRef(0)
  const frameRef = useRef(0)
  const previousRef = useRef(0)
  const inputRef = useRef<InputMode>('synthetic')
  const [snapshot, setSnapshot] = useState<TrackingSnapshot | null>(null)
  const [mode, setMode] = useState<InputMode>('synthetic')
  const [message, setMessage] = useState('选择输入并开始实验。模拟输入可直接验证界面；摄像头结果须实机确认。')
  const [fps, setFps] = useState(0)
  const [inferenceMs, setInferenceMs] = useState<number | null>(null)

  const stop = useCallback(() => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current)
    animationRef.current = null
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = null
    landmarkerRef.current?.close()
    landmarkerRef.current = null
    delegateRef.current = null
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; videoRef.current.removeAttribute('src') }
    sourceRef.current += 1
  }, [])

  useEffect(() => () => stop(), [stop])

  const consume = useCallback((frame: MultiPoseFrame) => {
    const next = trackerRef.current.update(frame)
    setSnapshot(next)
    if (canvasRef.current) paint(canvasRef.current, videoRef.current, next, frame.source !== 'synthetic')
    setInferenceMs(frame.inferenceMs)
    if (previousRef.current > 0) setFps(Math.round(1000 / Math.max(1, frame.timestampMs - previousRef.current)))
    previousRef.current = frame.timestampMs
  }, [])

  const loop = useCallback((source: HTMLVideoElement | null, activeMode: InputMode) => {
    const step = (now: number) => {
      if (activeMode !== inputRef.current) return
      if (activeMode === 'synthetic') {
        if (previousRef.current > 0 && now - previousRef.current < 32) { animationRef.current = requestAnimationFrame(step); return }
        const phase = (now / 2500) % 2
        const crossing = phase < 1 ? phase : 2 - phase
        const first = syntheticPerson(0.22 + crossing * 0.56, `c-${frameRef.current}-a`)
        const second = syntheticPerson(0.78 - crossing * 0.56, `c-${frameRef.current}-b`)
        const candidates = frameRef.current % 2 ? [first, second] : [second, first]
        consume({ schemaVersion: 1, sourceId: `synthetic-${sourceRef.current}`, frameId: ++frameRef.current, timestampMs: now, source: 'synthetic', imageSize: { width: 960, height: 540 }, topology: 'mediapipe-33', coordinateSpace: 'source-normalized', mirrored: false, detectorStatus: 'ready', inferenceMs: 0, delegate: null, candidates })
      } else if (source && source.readyState >= 2 && landmarkerRef.current) {
        const started = performance.now()
        const result = landmarkerRef.current.detectForVideo(source, now)
        const elapsed = performance.now() - started
        const candidates = result.landmarks.map((raw, index) => candidateOf(raw, `c-${frameRef.current}-${index}`))
        consume({ schemaVersion: 1, sourceId: `${activeMode}-${sourceRef.current}`, frameId: ++frameRef.current, timestampMs: now, source: activeMode, imageSize: { width: source.videoWidth, height: source.videoHeight }, topology: 'mediapipe-33', coordinateSpace: 'source-normalized', mirrored: false, detectorStatus: 'ready', inferenceMs: elapsed, delegate: delegateRef.current, candidates })
      }
      animationRef.current = requestAnimationFrame(step)
    }
    animationRef.current = requestAnimationFrame(step)
  }, [consume])

  const start = useCallback(async (nextMode: InputMode, file?: File) => {
    stop()
    trackerRef.current.reset()
    frameRef.current = 0
    previousRef.current = 0
    inputRef.current = nextMode
    setMode(nextMode)
    setSnapshot(null)
    setMessage('正在准备输入…')
    if (nextMode === 'synthetic') { setMessage('模拟输入运行中：点击一个人选为训练者。此模式不代表摄像头实测。'); loop(null, nextMode); return }
    const video = videoRef.current
    if (!video) return
    try {
      if (nextMode === 'camera') {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } }, audio: false })
        streamRef.current = stream
        video.srcObject = stream
      } else {
        if (!file) throw new Error('请选择视频文件')
        objectUrlRef.current = URL.createObjectURL(file)
        video.src = objectUrlRef.current
      }
      await video.play()
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
      const vision = await FilesetResolver.forVisionTasks('/wasm')
      const bytes = new Uint8Array(await (await fetch('/models/pose_landmarker_lite.task')).arrayBuffer())
      const options = (delegate: 'GPU' | 'CPU') => ({ baseOptions: { modelAssetBuffer: bytes, delegate }, runningMode: 'VIDEO' as const, numPoses: 4 })
      try { landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, options('GPU')); delegateRef.current = 'GPU' }
      catch { landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, options('CPU')); delegateRef.current = 'CPU' }
      setMessage(`${nextMode === 'camera' ? '摄像头' : '本地视频'}运行中：点击骨骼选择训练者。`)
      loop(video, nextMode)
    } catch (error) { stop(); setMessage(`启动失败：${error instanceof Error ? error.message : String(error)}`) }
  }, [loop, stop])

  const selectAt = (event: MouseEvent<HTMLCanvasElement>) => {
    if (!snapshot) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    const nearest = snapshot.tracks.filter((track) => track.candidate).sort((a, b) => Math.hypot(a.center.x - x, a.center.y - y) - Math.hypot(b.center.x - x, b.center.y - y))[0]
    if (!nearest || Math.hypot(nearest.center.x - x, nearest.center.y - y) > 0.23) return
    if (trackerRef.current.select(nearest.trackId)) setMessage(`已选择 ${nearest.trackId}。身份不确定时暂停有效计分。`)
  }

  return <main className="min-h-dvh bg-slate-950 px-4 py-8 text-slate-100">
    <div className="mx-auto max-w-6xl">
      <a href="/" className="text-sm text-sky-300">← 返回首页</a>
      <h1 className="mt-4 text-3xl font-bold">FP-ID 单摄像头身份锁定实验</h1>
      <p className="mt-2 text-sm text-slate-300">独立原型 · 不会修改正式训练评分或历史记录。绿色为当前训练者；黄色表示身份关联不确定。</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button className="rounded-lg bg-sky-600 px-4 py-2 font-semibold" onClick={() => void start('camera')}>启动摄像头</button>
        <label className="cursor-pointer rounded-lg bg-slate-700 px-4 py-2 font-semibold">加载本地视频<input type="file" accept="video/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void start('video', file) }} /></label>
        <button className="rounded-lg bg-slate-700 px-4 py-2 font-semibold" onClick={() => void start('synthetic')}>播放模拟交叉</button>
        <button className="rounded-lg bg-slate-700 px-4 py-2 font-semibold" onClick={() => { trackerRef.current.unlock(); setSnapshot(null); setMessage('已解除锁定，请点击画面中的训练者。') }}>解除锁定</button>
        <button className="rounded-lg bg-slate-700 px-4 py-2 font-semibold" onClick={() => { trackerRef.current.reset(); setSnapshot(null); setMessage('已清空追踪历史，请重新选择训练者。') }}>重新开始</button>
        <button className="rounded-lg bg-slate-700 px-4 py-2 font-semibold" onClick={() => { stop(); trackerRef.current.reset(); setSnapshot(null); setFps(0); setInferenceMs(null); setMessage('输入已停止。') }}>停止</button>
      </div>
      <p role="status" className="mt-4 rounded-lg bg-slate-800 p-3">{message}</p>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
          <video ref={videoRef} className="hidden" muted playsInline onSeeking={() => {
            trackerRef.current.reset()
            sourceRef.current += 1
            setSnapshot(null)
            setMessage('视频位置已变化，请重新选择训练者。')
          }} />
          <canvas ref={canvasRef} width={960} height={540} onClick={selectAt} aria-label="点击画面中的人物选择训练者" className="h-full w-full cursor-crosshair" />
        </div>
        <aside className="space-y-3 rounded-xl bg-slate-900 p-4 text-sm">
          <p>输入：<strong>{mode === 'synthetic' ? '模拟骨骼' : mode === 'camera' ? '实时摄像头' : '本地视频'}</strong></p>
          <p>身份状态：<strong>{snapshot?.identityState ?? '等待开始'}</strong></p>
          <p>锁定对象：<strong>{snapshot?.targetTrackId ?? '未选择'}</strong></p>
          <p>当前轨迹：<strong>{snapshot?.tracks.length ?? 0}</strong></p>
          <p>画面 FPS：<strong>{fps}</strong></p>
          <p>推理耗时：<strong>{inferenceMs === null ? '—' : `${inferenceMs.toFixed(1)} ms`}</strong></p>
          <p>评分门控：<strong>{snapshot?.scoringPose ? '允许（仅目标）' : '暂停'}</strong></p>
          <p className="text-slate-400">预测及短时匹配仅为原型；真实摄像头效果需记录设备、遮挡和错误案例。</p>
        </aside>
      </div>
    </div>
  </main>
}
