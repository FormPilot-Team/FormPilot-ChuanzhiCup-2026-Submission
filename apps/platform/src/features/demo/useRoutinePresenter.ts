import { useCallback, useEffect, useState } from 'react'
import type { RoutineProgram } from '../routines/types'
import { loadDigitalHumanAssets } from './digitalHumanManifest'

export const DIGITAL_HUMAN_ASPECT = 1200 / 1080

export function routineDigitalPoster(id: RoutineProgram['id']): string {
  return `/assets/routines/digital-human/${id}/${id}_dh_poster.png`
}

/** The attempts are confined to the browser's supported formats of this routine's digital human. */
export function useRoutinePresenter(program: RoutineProgram) {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof loadDigitalHumanAssets>>>()
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (catalog) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      setCatalog({ assets: {}, status: 'unavailable' })
      controller.abort()
    }, 6000)
    void loadDigitalHumanAssets(controller.signal).then((result) => {
      if (!controller.signal.aborted) setCatalog(result)
    }).catch(() => {
      if (!controller.signal.aborted) setCatalog({ assets: {}, status: 'unavailable' })
    }).finally(() => window.clearTimeout(timeout))
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [attempt, catalog])

  const assets = catalog?.assets[program.id]
  const media = assets?.find((asset) => !failedSources.has(asset.src))
  const onMediaFailure = useCallback((src: string) => {
    setFailedSources((current) => new Set([...current, src]))
  }, [])
  const reload = useCallback(() => {
    if (catalog?.status !== 'ready') setCatalog(undefined)
    setFailedSources(new Set())
    setAttempt((value) => value + 1)
  }, [catalog?.status])

  return {
    media,
    lastFormat: assets?.at(-1),
    digitalPosterSrc: assets?.[0]?.posterSrc,
    onMediaFailure,
    reload,
    attempt,
    status: catalog === undefined ? 'loading' as const : media ? 'ready' as const : 'error' as const,
  }
}
