import { describe, expect, it } from 'vitest'
import { routinePrimaryControl } from '../src/features/routines/primaryControl'

const ready = {
  cameraMode: 'live' as const, courseState: 'PREPARING' as const, sessionStatus: 'active' as const,
  stageStatus: 'ready' as const, framingValid: true, poseUnavailable: false, countdown: 3,
}

describe('routine primary control follows training readiness', () => {
  it('provides a working camera-start entry instead of a disabled pause in the idle state', () => {
    expect(routinePrimaryControl({ ...ready, cameraMode: 'idle', sessionStatus: 'ready' }))
      .toMatchObject({ action: 'camera', label: '开始训练', disabled: false })
    expect(routinePrimaryControl({ ...ready, cameraMode: 'error' }))
      .toMatchObject({ action: 'camera', label: '重试摄像头', disabled: false })
  })
  it('blocks repeated camera requests and confirms model loading explicitly', () => {
    for (const cameraMode of ['requesting_permission', 'model_loading'] as const) {
      expect(routinePrimaryControl({ ...ready, cameraMode })).toMatchObject({ action: 'none', disabled: true, pending: true })
    }
  })
  it('offers start only when the active camera, full body and demonstration are ready', () => {
    expect(routinePrimaryControl(ready)).toMatchObject({ action: 'start', disabled: false })
    for (const update of [{ framingValid: false }, { poseUnavailable: true }, { stageStatus: 'loading' as const }, { stageStatus: 'error' as const }]) {
      expect(routinePrimaryControl({ ...ready, ...update })).toMatchObject({ action: 'none', disabled: true })
    }
  })
  it('does not display pause before the countdown starts even though the camera loop is active', () => {
    expect(routinePrimaryControl(ready).action).toBe('start')
    expect(routinePrimaryControl({ ...ready, courseState: 'COUNTDOWN' })).toMatchObject({ disabled: true, label: '准备开始 3 秒' })
    expect(routinePrimaryControl({ ...ready, courseState: 'ACTIVE' })).toMatchObject({ action: 'pause', disabled: false })
  })
  it('distinguishes manual pause, automatic pose loss and completion', () => {
    expect(routinePrimaryControl({ ...ready, courseState: 'PAUSED', sessionStatus: 'paused' })).toMatchObject({ action: 'resume', disabled: false })
    expect(routinePrimaryControl({ ...ready, courseState: 'PAUSED' })).toMatchObject({ action: 'none', disabled: true })
    expect(routinePrimaryControl({ ...ready, sessionStatus: 'completed', cameraMode: 'idle' })).toMatchObject({ action: 'none', disabled: true })
  })
})
