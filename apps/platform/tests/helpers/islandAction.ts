import { createDraftAction } from '../../src/features/workshop/definition'
import { FIXTURE_ASPECT, standingPose } from '../../src/features/workshop/fixture'

function capture(angle: number) {
  return { landmarks: standingPose(angle), aspect: FIXTURE_ASPECT, frames: 10, capturedAt: '2026-12-15T00:00:00.000Z' }
}

export const islandAction = {
  ...createDraftAction(new Date('2026-12-15T00:00:00Z'), 'island-test'), name: '自创侧平举',
  startPose: { description: '放下', capture: capture(8) },
  finishPose: { description: '抬起', capture: capture(90) },
}
