import { useCallback, useEffect, useMemo, useState } from 'react'
import type { RoutineProgram } from '../routines/types'
import { configuredPresenter, resolveRoutineDemo, type DemoPresenter } from './demoPresenter'
import { loadDigitalHumanAssets } from './digitalHumanManifest'
import { withLegacyModel } from './legacyPresenter'

/** Presenter state is independent of the training/camera/session runtime. */
export function useRoutinePresenter(program: RoutineProgram, chapterId: string) {
  const [requested, setRequested] = useState<DemoPresenter>(() => configuredPresenter())
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof loadDigitalHumanAssets>>>()
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    if (requested === 'real' || catalog) return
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
  }, [catalog, requested])

  const demo = useMemo(() => withLegacyModel(program,
    resolveRoutineDemo(program, requested, catalog?.assets ?? {}, chapterId, failedSources),
    catalog?.status, failedSources), [program, requested, catalog, chapterId, failedSources])
  const onMediaFailure = useCallback((src: string) => {
    setFailedSources((current) => new Set([...current, src]))
  }, [])
  return { demo, requested, selectPresenter: setRequested, onMediaFailure, catalogStatus: catalog?.status ?? 'loading' }
}
