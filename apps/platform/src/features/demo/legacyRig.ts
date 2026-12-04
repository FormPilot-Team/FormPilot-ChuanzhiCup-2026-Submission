import { Object3D, Quaternion, Vector3 } from 'three'
import type { LegacyBone, LegacyDirection, LegacyPoseTargets } from './legacyPose'

/** Only a modest neck swing is inferred from the image's shoulder-to-nose direction. */
export const LEGACY_HEAD_MAX_SWING_RADIANS = Math.PI / 6

const MIN_DIRECTION_LENGTH_SQUARED = 1e-12
const SEGMENTS: readonly (readonly [LegacyBone, string, string])[] = [
  ['spine', 'spine_01', 'spine_02'],
  ['head', 'neck_01', 'head'],
  ['upperArmL', 'upperarm_l', 'lowerarm_l'],
  ['forearmL', 'lowerarm_l', 'hand_l'],
  ['upperArmR', 'upperarm_r', 'lowerarm_r'],
  ['forearmR', 'lowerarm_r', 'hand_r'],
  ['thighL', 'thigh_l', 'calf_l'],
  ['shinL', 'calf_l', 'foot_l'],
  ['thighR', 'thigh_r', 'calf_r'],
  ['shinR', 'calf_r', 'foot_r'],
]

interface BindSegment {
  key: LegacyBone
  bone: Object3D
  localQuaternion: Quaternion
  modelQuaternion: Quaternion
  modelDirection: Vector3
}

export interface LegacyRig {
  /** These are the driven nodes; `head` is neck_01, whose real child is the head pivot. */
  bones: Readonly<Record<LegacyBone, Object3D>>
  /** Authored model transforms, before any pose yaw; returned values do not alias the rig's cache. */
  bind: { modelLocalQuaternion: Quaternion; modelWorldQuaternion: Quaternion }
  /** Stateless retargeting: missing/invalid directions restore that node's local bind rotation. */
  apply: (targets: LegacyPoseTargets) => void
}

function usableDirection(direction: LegacyDirection | undefined): direction is LegacyDirection {
  if (!direction || ![direction.x, direction.y, direction.z].every(Number.isFinite)) return false
  const lengthSquared = direction.x * direction.x + direction.y * direction.y + direction.z * direction.z
  return Number.isFinite(lengthSquared) && lengthSquared > MIN_DIRECTION_LENGTH_SQUARED
}

/**
 * Retarget the legacy model's actual rest axes, not an assumed T pose or global bone axis.
 * Positions, scales, mesh geometry, the bone named Root and all un-driven local rotations
 * stay untouched. An inferred body yaw rotates the outer model, preserving Root's authored
 * Blender export conversion. Directions are in the camera's Three.js world coordinates.
 */
export function createLegacyRig(root: Object3D): LegacyRig {
  root.updateWorldMatrix(true, true)
  const bindModelLocalQuaternion = root.quaternion.clone()
  const bindModelWorldQuaternion = root.getWorldQuaternion(new Quaternion())
  const inverseBindModelWorld = bindModelWorldQuaternion.clone().invert()
  const origin = new Vector3()
  const endpoint = new Vector3()
  const segments: BindSegment[] = SEGMENTS.map(([key, boneName, childName]) => {
    const bone = root.getObjectByName(boneName)
    const child = root.getObjectByName(childName)
    if (!bone || !child || child.parent !== bone) {
      throw new Error(`Legacy model is missing the bone segment ${boneName} → ${childName}`)
    }
    bone.getWorldPosition(origin)
    child.getWorldPosition(endpoint)
    const worldDirection = endpoint.clone().sub(origin)
    if (!Number.isFinite(worldDirection.lengthSq()) || worldDirection.lengthSq() <= MIN_DIRECTION_LENGTH_SQUARED) {
      throw new Error(`Legacy model has an invalid bind segment ${boneName} → ${childName}`)
    }
    return {
      key, bone,
      localQuaternion: bone.quaternion.clone(),
      modelQuaternion: inverseBindModelWorld.clone().multiply(bone.getWorldQuaternion(new Quaternion())),
      modelDirection: worldDirection.normalize().applyQuaternion(inverseBindModelWorld),
    }
  })
  const bones = Object.freeze(Object.fromEntries(segments.map(({ key, bone }) => [key, bone]))) as LegacyRig['bones']
  const desiredDirection = new Vector3()
  const bindDirection = new Vector3()
  const delta = new Quaternion()
  const desiredWorld = new Quaternion()
  const bindWorld = new Quaternion()
  const parentWorld = new Quaternion()
  const modelWorld = new Quaternion()
  const upperBodyWorld = new Quaternion()
  const spineTwist = new Quaternion()
  const modelYaw = new Quaternion()
  const up = new Vector3(0, 1, 0)
  const identity = new Quaternion()

  return {
    bones,
    bind: { modelLocalQuaternion: bindModelLocalQuaternion.clone(), modelWorldQuaternion: bindModelWorldQuaternion.clone() },
    apply(targets) {
      // Rebuild each pose from the authored bind state so pauses, seeks and missing joints
      // cannot retain a movement from the previously displayed frame.
      for (const segment of segments) segment.bone.quaternion.copy(segment.localQuaternion)
      const bodyYaw = Number.isFinite(targets.bodyYaw) ? targets.bodyYaw! : 0
      modelYaw.setFromAxisAngle(up, bodyYaw)
      root.quaternion.multiplyQuaternions(modelYaw, bindModelLocalQuaternion)
      root.updateWorldMatrix(true, true)
      root.getWorldQuaternion(modelWorld)
      upperBodyWorld.copy(modelWorld)
      // Parents precede their children. Only spine_01 is tilted; the remaining authored
      // spine rotations follow it rather than applying the same trunk tilt three times.
      for (const segment of segments) {
        const direction = targets.directions[segment.key]
        if (!usableDirection(direction)) continue
        const upperBody = segment.key === 'head' || segment.key.startsWith('upperArm') || segment.key.startsWith('forearm')
        const referenceWorld = upperBody ? upperBodyWorld : modelWorld
        bindDirection.copy(segment.modelDirection).applyQuaternion(referenceWorld).normalize()
        bindWorld.multiplyQuaternions(referenceWorld, segment.modelQuaternion)
        desiredDirection.set(direction.x, direction.y, direction.z).normalize()
        delta.setFromUnitVectors(bindDirection, desiredDirection)
        if (segment.key === 'head') {
          const angle = identity.angleTo(delta)
          if (angle > LEGACY_HEAD_MAX_SWING_RADIANS) {
            delta.slerp(identity, 1 - LEGACY_HEAD_MAX_SWING_RADIANS / angle)
          }
        }
        desiredWorld.multiplyQuaternions(delta, bindWorld)
        if (segment.key === 'spine' && Number.isFinite(targets.spineYaw)) {
          // Twist around the already aligned trunk, so a forward bend is not undone by
          // a second global-Y swing. For an upright trunk this is precisely a Y rotation.
          spineTwist.setFromAxisAngle(desiredDirection, targets.spineYaw!)
          desiredWorld.premultiply(spineTwist)
          upperBodyWorld.multiplyQuaternions(spineTwist, modelWorld)
        }
        if (segment.bone.parent) segment.bone.parent.getWorldQuaternion(parentWorld)
        else parentWorld.identity()
        segment.bone.quaternion.multiplyQuaternions(parentWorld.invert(), desiredWorld).normalize()
        segment.bone.updateWorldMatrix(false, true)
      }
    },
  }
}
