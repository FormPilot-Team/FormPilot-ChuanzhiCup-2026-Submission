import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react'
import { coachMediaSource, detectCoachMode, type CoachMode } from '../../features/demo/digitalHuman/coachMode'
import type { DigitalHumanRoutine, DigitalHumanStage } from '../../features/demo/digitalHuman/manifest'
import { createPackedAlphaCompositor } from '../../features/demo/digitalHuman/packedAlphaCompositor'

interface DigitalCoachMediaProps {
  routine: DigitalHumanRoutine
  stage: DigitalHumanStage
  /**
   * The runtime's stage video ref (useRoutineRuntime().stageRef). The <video> rendered here IS that element in every
   * mode, so play / pause / currentTime / chapter seeks / scoring time work exactly as with the real-person video.
   */
  videoRef: RefObject<HTMLVideoElement | null>
  /** Omit to pick per browser: WebM alpha → packed WebGL → opaque MP4. */
  mode?: CoachMode
  className?: string
  style?: CSSProperties
  onLoadedMetadata?: () => void
  onError?: () => void
}

/**
 * Transparent digital-human coach (reference component for the routine stage, dh-1.0.0 development assets).
 *
 * Not mounted anywhere yet: the product integration (DemoStage, presenter switch, fallback chapters) belongs to the
 * Web integration task. Layout contract: the element keeps the stage aspect (1200:1080) and must be positioned by its
 * sole line (stage.floorY / stage.canvasHeight of its height) — never re-centred per frame, never cropped.
 */
export function DigitalCoachMedia({ routine, stage, videoRef, mode, className, style, onLoadedMetadata, onError }: DigitalCoachMediaProps) {
  const resolved = useMemo(() => mode ?? detectCoachMode(), [mode])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const src = coachMediaSource(routine, resolved)

  useEffect(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (resolved !== 'packed' || !video || !canvas) return
    const compositor = createPackedAlphaCompositor(video, canvas)
    return () => compositor?.dispose()
  }, [resolved, src, videoRef])

  return (
    <div
      className={className}
      style={{ position: 'relative', aspectRatio: `${stage.canvasWidth} / ${stage.canvasHeight}`, ...style }}
      data-testid="digital-coach-media"
      data-coach-mode={resolved}
      data-asset-version={routine.assetVersion}
    >
      <video
        ref={videoRef}
        src={src}
        poster={resolved === 'mp4' ? undefined : routine.poster.src}
        playsInline
        preload="auto"
        onLoadedMetadata={onLoadedMetadata}
        onLoadedData={onLoadedMetadata}
        onCanPlay={onLoadedMetadata}
        onError={onError}
        aria-label={`${routine.title}数字人示范`}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: resolved === 'packed' ? 0 : 1 }}
      />
      {resolved === 'packed' ? (
        <canvas
          ref={canvasRef}
          width={routine.packedAlphaVideo.width}
          height={routine.packedAlphaVideo.height / 2}
          aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        />
      ) : null}
    </div>
  )
}
