import { useEffect, useRef, useState } from 'react'
import { routineDigitalPoster } from '../../features/demo/useRoutinePresenter'
import { getRoutineProgram } from '../../features/routines/programs'
import type { RoutineId } from '../../features/routines/types'

/** Midpoint sampling ratio overrides if 50% falls on a transition pose. */
const POSE_RATIO_OVERRIDE: Readonly<Partial<Record<string, number>>> = {
  'yjj-1': 0.72,
}

function canPlayVp9Webm(): boolean {
  try {
    return typeof document !== 'undefined' && document.createElement('video').canPlayType('video/webm; codecs="vp9"') !== ''
  } catch {
    return false
  }
}

/**
 * Displays a paused representative frame from the existing routine digital-human video when `chapterId`
 * matches a real form chapter, falling back cleanly to the routine poster (`${program.title}人物图`)
 * when showing a full routine or if VP9 WebM decoding fails. No new assets are downloaded or created.
 */
export function DigitalHumanPoseFrame({ programId, chapterId, formLabel, className }: {
  programId: RoutineId
  chapterId?: string | null
  formLabel?: string
  className?: string
}) {
  const program = getRoutineProgram(programId)
  const chapter = chapterId ? program.chapters.find((c) => c.id === chapterId) : undefined
  const ratio = (chapterId ? POSE_RATIO_OVERRIDE[chapterId] : undefined) ?? 0.5
  const midpoint = chapter ? Number((chapter.startSeconds + (chapter.endSeconds - chapter.startSeconds) * ratio).toFixed(2)) : null

  const [useVideo] = useState(() => Boolean(midpoint !== null && canPlayVp9Webm()))
  const [inView, setInView] = useState(false)
  const [frameReady, setFrameReady] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const posterRef = useRef<HTMLImageElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (!useVideo || midpoint === null || inView) return
    const target = posterRef.current
    if (!target) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin: '80px 0px', threshold: 0.01 },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [useVideo, midpoint, inView])

  useEffect(() => {
    setFrameReady(false)
    setVideoFailed(false)
    const video = videoRef.current
    if (!inView || !video || !useVideo || midpoint === null) return

    let active = true
    let seekIssued = false
    const targetTime = Math.max(0.05, midpoint)
    const syncFrame = () => {
      if (!active) return
      video.pause()
      if (video.readyState >= 1 && (!seekIssued || Math.abs(video.currentTime - targetTime) > 0.35) && !video.seeking) {
        seekIssued = true
        video.currentTime = targetTime
        return
      }
      if (video.readyState >= 2 && !video.seeking && video.videoWidth > 0 && Math.abs(video.currentTime - targetTime) <= 0.6) {
        setFrameReady(true)
      }
    }
    const onError = () => {
      if (!active) return
      setVideoFailed(true)
      setFrameReady(false)
    }

    video.addEventListener('loadedmetadata', syncFrame)
    video.addEventListener('loadeddata', syncFrame)
    video.addEventListener('canplay', syncFrame)
    video.addEventListener('seeked', syncFrame)
    video.addEventListener('error', onError)
    // Browser may have already loaded metadata before effect ran.
    syncFrame()

    return () => {
      active = false
      video.removeEventListener('loadedmetadata', syncFrame)
      video.removeEventListener('loadeddata', syncFrame)
      video.removeEventListener('canplay', syncFrame)
      video.removeEventListener('seeked', syncFrame)
      video.removeEventListener('error', onError)
    }
  }, [programId, chapterId, midpoint, useVideo, inView])

  const posterSrc = routineDigitalPoster(programId)
  const fallbackAlt = `${program.title}人物图`

  if (!useVideo || videoFailed || midpoint === null) {
    return <img src={posterSrc} alt={fallbackAlt} className={className} />
  }

  const videoSrc = `/assets/routines/digital-human/${programId}/${programId}_dh_alpha_web.webm`

  return (
    <>
      {!frameReady ? <img ref={posterRef} src={posterSrc} alt={fallbackAlt} className={className} /> : null}
      {inView ? (
        <video
          ref={videoRef}
          src={videoSrc}
          muted
          playsInline
          preload="metadata"
          aria-label={formLabel ? `${formLabel}动作示意` : fallbackAlt}
          className={className}
          data-pose-frame={frameReady ? 'ready' : 'loading'}
          style={frameReady ? undefined : { position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none' }}
        />
      ) : null}
    </>
  )
}
