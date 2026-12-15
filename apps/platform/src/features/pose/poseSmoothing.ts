import { DEFAULT_ONE_EURO_CONFIG, GESTURE_ONE_EURO_CONFIG, OneEuroPoseFilter } from './OneEuroFilter'
import { PoseFilter } from './PoseFilter'
import type { PoseFrame } from './types'

export interface PoseSmoother {
  push(frame: PoseFrame): PoseFrame
  reset(): void
}

/** v2 = 1€ 滤波（默认）；v1 = 旧的中值 5 帧 + EMA，仅用于对比和回退 */
export type PoseEngineVersion = 'v1' | 'v2'
export type PoseSmootherRole = 'exercise' | 'gesture'

export const POSE_ENGINE_STORAGE_KEY = 'formpilot.poseEngine'

/** `?poseEngine=v1` 或 localStorage `formpilot.poseEngine=v1` 切回旧平滑；其余情况都用 v2 */
export function resolvePoseEngineVersion(search?: string, stored?: string | null): PoseEngineVersion {
  const requested = new URLSearchParams(search ?? '').get('poseEngine') ?? stored ?? null
  return requested === 'v1' ? 'v1' : 'v2'
}

function currentPoseEngineVersion(): PoseEngineVersion {
  if (typeof window === 'undefined') return 'v2'
  let stored: string | null = null
  try {
    stored = window.localStorage.getItem(POSE_ENGINE_STORAGE_KEY)
  } catch {
    stored = null
  }
  return resolvePoseEngineVersion(window.location.search, stored)
}

export function createPoseSmoother(role: PoseSmootherRole = 'exercise', version: PoseEngineVersion = currentPoseEngineVersion()): PoseSmoother {
  if (version === 'v1') {
    // 旧平滑不认识三维坐标，输出里不带 worldLandmarks，与改动前完全一致
    return role === 'gesture' ? new PoseFilter({ medianWindow: 3, emaAlpha: 0.5 }) : new PoseFilter()
  }
  return new OneEuroPoseFilter(role === 'gesture' ? GESTURE_ONE_EURO_CONFIG : DEFAULT_ONE_EURO_CONFIG)
}
