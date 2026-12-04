import { useCallback, useEffect, useMemo, useState } from 'react'
import type { RoutineProgram } from '../routines/types'
import { configuredPresenter, resolveRoutineDemo, type DemoPresenter } from './demoPresenter'
import { loadDigitalHumanAssets } from './digitalHumanManifest'
import { withLegacyModelForCoverageGap } from './legacyPresenter'

/** Presenter state is independent of the training/camera/session runtime. */
export function useRoutinePresenter(program: RoutineProgram, chapterId: string, stageTimeSeconds: number, allowFlaggedPreview = false) {
  const requested: DemoPresenter = configuredPresenter()
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof loadDigitalHumanAssets>>>()
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set())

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
  }, [catalog])

  const resolvedDemo = useMemo(
    () => resolveRoutineDemo(program, requested, catalog?.assets ?? {}, chapterId, failedSources, stageTimeSeconds, allowFlaggedPreview),
    [program, requested, catalog, chapterId, stageTimeSeconds, failedSources, allowFlaggedPreview],
  )
  const demo = useMemo(
    () => withLegacyModelForCoverageGap(program, resolvedDemo, catalog?.status, failedSources),
    [program, resolvedDemo, catalog?.status, failedSources],
  )
  const digitalPosterSrc = catalog?.assets[program.id]?.find((asset) => asset.presenter === 'digital-human')?.posterSrc
  const onMediaFailure = useCallback((src: string) => {
    setFailedSources((current) => new Set([...current, src]))
  }, [])
  return { demo, requested, digitalPosterSrc, onMediaFailure, catalogStatus: catalog?.status ?? 'loading' }
}
