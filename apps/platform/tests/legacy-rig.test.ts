import { readFileSync } from 'node:fs'
import { Bone, Object3D, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createLegacyRig, LEGACY_HEAD_MAX_SWING_RADIANS } from '../src/features/demo/legacyRig'
import type { LegacyBone, LegacyDirection, LegacyPoseTargets } from '../src/features/demo/legacyPose'

function addBone(parent: Object3D, name: string, position: [number, number, number], rotation: [number, number, number]) {
  const bone = new Bone()
  bone.name = name
  bone.position.set(...position)
  bone.rotation.set(...rotation)
  parent.add(bone)
  return bone
}

/** A deliberately non-trivial authored rest hierarchy, including the GLB's export Root conversion. */
function makeModel() {
  const model = new Object3D()
  model.name = 'FormPilot_Instructor_Rig'
  model.position.set(0.2, -0.05, 0.1)
  const root = addBone(model, 'Root', [0, 0, 0], [-Math.PI / 2, 0, 0])
  const pelvis = addBone(root, 'pelvis', [0, 0, 0.78], [1, 0, 0])
  const spine = addBone(pelvis, 'spine_01', [0, 0.08, 0], [0.9, 0, 0])
  const spine2 = addBone(spine, 'spine_02', [0, 0.06, 0], [-0.2, 0, 0])
  const spine3 = addBone(spine2, 'spine_03', [0, 0.085, 0], [-0.14, 0, 0])
  const neck = addBone(spine3, 'neck_01', [0, 0.28, -0.01], [0.4, 0, 0])
  addBone(neck, 'head', [0, 0.11, 0], [-0.43, 0, 0])
  for (const [side, sign] of [['l', 1], ['r', -1]] as const) {
    const clavicle = addBone(spine3, `clavicle_${side}`, [sign * 0.02, 0.21, 0.008], [-0.02, sign * 0.03, sign * -1.7])
    const upperArm = addBone(clavicle, `upperarm_${side}`, [0, 0.125, 0], [-0.02, sign * 0.01, sign * -0.7])
    const forearm = addBone(upperArm, `lowerarm_${side}`, [0, 0.22, 0], [0.68, sign * -0.06, sign * -0.04])
    const hand = addBone(forearm, `hand_${side}`, [0, 0.2, 0], [0.23, sign * 0.8, sign * -0.04])
    const finger = addBone(hand, `index_01_${side}`, [sign * -0.01, 0.08, 0.009], [0.2, sign * 1, 0])
    addBone(finger, `index_02_${side}`, [0, 0.02, 0], [0.2, 0, sign * 0.03])
    const thigh = addBone(pelvis, `thigh_${side}`, [sign * 0.09, -0.007, -0.01], [-2.7, sign * -0.1, sign * 0.4])
    const shin = addBone(thigh, `calf_${side}`, [0, 0.35, 0], [0.13, sign * 0.45, 0])
    const foot = addBone(shin, `foot_${side}`, [0, 0.36, 0], [-1.13, sign * 0.05, 0])
    addBone(foot, `ball_${side}`, [0, 0.115, 0], [-0.5, sign * 0.9, 0])
  }
  model.updateWorldMatrix(true, true)
  return model
}

function segmentDirection(model: Object3D, parentName: string, childName: string) {
  return model.getObjectByName(childName)!.getWorldPosition(new Vector3())
    .sub(model.getObjectByName(parentName)!.getWorldPosition(new Vector3())).normalize()
}

function expectQuaternion(actual: Quaternion, expected: Quaternion) {
  expect(actual.clone().normalize().angleTo(expected.clone().normalize())).toBeLessThan(1e-6)
}

function turnPose(bodyYaw: number, spineYaw = 0): LegacyPoseTargets {
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), bodyYaw)
  const directions: LegacyPoseTargets['directions'] = {
    spine: { x: 0, y: 1, z: 0 },
    upperArmL: { x: 0.7, y: -0.2, z: 0.3 }, forearmL: { x: 0.1, y: 0.2, z: 1 },
    upperArmR: { x: -0.6, y: -0.3, z: 0.5 }, forearmR: { x: -0.2, y: 0.3, z: 1 },
    thighL: { x: 0.2, y: -1, z: 0.4 }, shinL: { x: -0.1, y: -1, z: -0.3 },
    thighR: { x: -0.2, y: -0.7, z: -0.5 }, shinR: { x: 0.1, y: -1, z: 0.2 },
  }
  for (const key of Object.keys(directions) as LegacyBone[]) {
    const direction = directions[key]!
    const world = new Vector3(direction.x, direction.y, direction.z).applyQuaternion(rotation)
    directions[key] = { x: world.x, y: world.y, z: world.z }
  }
  return { bodyYaw, spineYaw, directions }
}

const childNames: Record<LegacyBone, string> = {
  spine: 'spine_02', head: 'head',
  upperArmL: 'lowerarm_l', forearmL: 'hand_l', upperArmR: 'lowerarm_r', forearmR: 'hand_r',
  thighL: 'calf_l', shinL: 'foot_l', thighR: 'calf_r', shinR: 'foot_r',
}

const pose: LegacyPoseTargets = { directions: {
  spine: { x: 0.3, y: 0.95, z: 0 },
  upperArmL: { x: 1, y: 0.2, z: 0 }, forearmL: { x: 0.1, y: 1, z: 0 },
  upperArmR: { x: -0.7, y: 0.5, z: 0 }, forearmR: { x: -0.1, y: -1, z: 0 },
  thighL: { x: 0.2, y: -1, z: 0 }, shinL: { x: 0.1, y: -1, z: 0 },
  thighR: { x: -0.3, y: -1, z: 0 }, shinR: { x: 0.15, y: -1, z: 0 },
} }

describe('legacy GLB bind-axis retargeting', () => {
  it('accepts the shipped GLB hierarchy and aligns its actual rest axes without loading textures', () => {
    const bytes = readFileSync(new URL('../public/assets/digital-human/formpilot-instructor.glb', import.meta.url))
    const data = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as {
      nodes: { name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[]
      scenes: { nodes: number[] }[]
    }
    const nodes = data.nodes.map((source) => {
      const node = new Object3D()
      node.name = source.name
      if (source.translation) node.position.fromArray(source.translation)
      if (source.rotation) node.quaternion.fromArray(source.rotation)
      if (source.scale) node.scale.fromArray(source.scale)
      return node
    })
    data.nodes.forEach((source, index) => source.children?.forEach((child) => nodes[index].add(nodes[child])))
    const model = new Object3D()
    data.scenes[0].nodes.forEach((index) => model.add(nodes[index]))
    const originalRoot = model.getObjectByName('Root')!.quaternion.clone()
    const rig = createLegacyRig(model)

    for (const targets of [pose, turnPose(0), turnPose(Math.PI), turnPose(Math.PI / 2), turnPose(-Math.PI / 2)]) {
      rig.apply(targets)

      expect(model.getObjectByName('Root')!.quaternion.toArray()).toEqual(originalRoot.toArray())
      for (const key of Object.keys(targets.directions) as LegacyBone[]) {
        const target = targets.directions[key]!
        const actual = segmentDirection(model, rig.bones[key].name, childNames[key])
        expect(actual.dot(new Vector3(target.x, target.y, target.z).normalize()), key).toBeGreaterThan(0.999999)
      }
    }
  })

  it('aligns every provided limb in world space despite rotated parents and bent rest elbows', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)

    rig.apply(pose)

    for (const key of Object.keys(pose.directions) as LegacyBone[]) {
      const direction = pose.directions[key]!
      const actual = segmentDirection(model, rig.bones[key].name, childNames[key])
      expect(actual.dot(new Vector3(direction.x, direction.y, 0).normalize()), key).toBeGreaterThan(0.999999)
    }
  })

  it('retains the authored roll through a bind-world swing instead of replacing the bind quaternion', () => {
    const model = makeModel()
    const arm = model.getObjectByName('upperarm_l')!
    const bindWorld = arm.getWorldQuaternion(new Quaternion())
    const bindDirection = segmentDirection(model, 'upperarm_l', 'lowerarm_l')
    const target = new Vector3(0.3, 0.7, 0).normalize()
    const expected = new Quaternion().setFromUnitVectors(bindDirection, target).multiply(bindWorld)
    const rig = createLegacyRig(model)

    rig.apply({ directions: { upperArmL: { x: target.x, y: target.y, z: 0 }, spine: { x: -0.4, y: 1, z: 0 } } })

    expectQuaternion(arm.getWorldQuaternion(new Quaternion()), expected)
  })

  it('never edits Root, translations, bone lengths, scales, fingers or the remaining spine rotations', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)
    const before = new Map<Object3D, { p: Vector3; q: Quaternion; s: Vector3 }>()
    model.traverse((node) => before.set(node, { p: node.position.clone(), q: node.quaternion.clone(), s: node.scale.clone() }))
    const driven = new Set(Object.values(rig.bones))

    rig.apply(pose)

    model.traverse((node) => {
      const original = before.get(node)!
      expect(node.position.toArray(), `${node.name} position`).toEqual(original.p.toArray())
      expect(node.scale.toArray(), `${node.name} scale`).toEqual(original.s.toArray())
      if (!driven.has(node)) expectQuaternion(node.quaternion, original.q)
    })
  })

  it('rebuilds poses deterministically when seeking backwards and restores missing limbs to local bind', () => {
    const model = makeModel()
    const bindArm = model.getObjectByName('upperarm_l')!.quaternion.clone()
    const rig = createLegacyRig(model)
    rig.apply(pose)
    const first = Object.fromEntries(Object.entries(rig.bones).map(([key, bone]) => [key, bone.quaternion.clone()]))

    rig.apply({ directions: { spine: { x: -0.6, y: 0.8, z: 0 }, forearmR: { x: 1, y: 0, z: 0 } } })
    expectQuaternion(rig.bones.upperArmL.quaternion, bindArm)
    rig.apply(pose)

    for (const key of Object.keys(rig.bones) as LegacyBone[]) expectQuaternion(rig.bones[key].quaternion, first[key])
  })

  it('restores the complete authored pose when no segments are supplied', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)
    const original = Object.fromEntries(Object.entries(rig.bones).map(([key, bone]) => [key, bone.quaternion.clone()]))
    rig.apply(pose)

    rig.apply({ directions: {} })

    for (const key of Object.keys(rig.bones) as LegacyBone[]) expectQuaternion(rig.bones[key].quaternion, original[key])
  })

  it.each([
    { x: NaN, y: 1, z: 0 },
    { x: 1, y: Infinity, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: Infinity },
    { x: Number.MAX_VALUE, y: 1, z: 0 },
  ])('does not animate an invalid direction %j', (direction) => {
    const model = makeModel()
    const rig = createLegacyRig(model)
    const original = rig.bones.upperArmL.quaternion.clone()
    rig.apply(pose)

    rig.apply({ directions: { upperArmL: direction as LegacyDirection } })

    expectQuaternion(rig.bones.upperArmL.quaternion, original)
    expect(rig.bones.upperArmL.quaternion.toArray().every(Number.isFinite)).toBe(true)
  })

  it('limits neck swing while preserving the head pivot and its local bind rotation', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)
    const neckBind = rig.bones.head.getWorldQuaternion(new Quaternion())
    const head = model.getObjectByName('head')!
    const headBind = head.quaternion.clone()

    rig.apply({ directions: { head: { x: 0, y: -1, z: 0 } } })

    expect(rig.bones.head.name).toBe('neck_01')
    expect(neckBind.angleTo(rig.bones.head.getWorldQuaternion(new Quaternion()))).toBeCloseTo(LEGACY_HEAD_MAX_SWING_RADIANS, 6)
    expectQuaternion(head.quaternion, headBind)
  })

  it('compensates for a newly rotated parent without rewriting the parent itself', () => {
    const model = makeModel()
    const parent = new Object3D()
    parent.add(model)
    const rig = createLegacyRig(model)
    parent.rotation.set(0.1, 0.8, -0.2)
    const externalRotation = parent.quaternion.clone()

    rig.apply(pose)

    expectQuaternion(parent.quaternion, externalRotation)
    expect(segmentDirection(model, 'lowerarm_l', 'hand_l').dot(new Vector3(0.1, 1, 0).normalize())).toBeGreaterThan(0.999999)
  })

  it.each([0, Math.PI, Math.PI / 2, -Math.PI / 2])('preserves measured body yaw %s and real depth while aligning all limb directions', (yaw) => {
    const model = makeModel()
    const rootBone = model.getObjectByName('Root')!
    const exportRotation = rootBone.quaternion.toArray()
    const rig = createLegacyRig(model)
    const targets = turnPose(yaw)

    rig.apply(targets)

    expectQuaternion(model.quaternion, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw))
    expect(rootBone.quaternion.toArray()).toEqual(exportRotation)
    for (const key of Object.keys(targets.directions) as LegacyBone[]) {
      const direction = targets.directions[key]!
      const actual = segmentDirection(model, rig.bones[key].name, childNames[key])
      expect(actual.dot(new Vector3(direction.x, direction.y, direction.z).normalize()), key).toBeGreaterThan(0.999999)
    }
    const across = segmentDirection(model, 'upperarm_r', 'upperarm_l')
    const forward = across.cross(new Vector3(0, 1, 0)).normalize()
    const expectedForward = new Vector3(0, 0, 1).applyAxisAngle(new Vector3(0, 1, 0), yaw)
    expect(forward.dot(expectedForward)).toBeGreaterThan(0.999999)
  })

  it('keeps shoulder yaw relative to the pelvis while the spine direction stays upright', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)
    const bodyYaw = Math.PI / 2
    const spineYaw = -Math.PI / 3

    rig.apply(turnPose(bodyYaw, spineYaw))

    expect(segmentDirection(model, 'spine_01', 'spine_02').dot(new Vector3(0, 1, 0))).toBeGreaterThan(0.999999)
    const across = segmentDirection(model, 'upperarm_r', 'upperarm_l')
    const forward = across.cross(new Vector3(0, 1, 0)).normalize()
    const expectedForward = new Vector3(0, 0, 1).applyAxisAngle(new Vector3(0, 1, 0), bodyYaw + spineYaw)
    expect(forward.dot(expectedForward)).toBeGreaterThan(0.999999)
    expectQuaternion(model.quaternion, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), bodyYaw))
  })

  it('does not accumulate model or shoulder turns across repeated frames and backward seeks', () => {
    const model = makeModel()
    model.rotation.set(0.1, -0.05, 0.03)
    const authoredModel = model.quaternion.clone()
    const rig = createLegacyRig(model)
    const target = turnPose(-Math.PI / 2, 0.35)
    rig.apply(target)
    const firstModel = model.quaternion.clone()
    const firstBones = Object.fromEntries(Object.entries(rig.bones).map(([key, bone]) => [key, bone.quaternion.clone()]))

    for (let count = 0; count < 10; count += 1) rig.apply(target)
    rig.apply(turnPose(Math.PI, -0.2))
    rig.apply(target)

    expectQuaternion(model.quaternion, firstModel)
    for (const key of Object.keys(rig.bones) as LegacyBone[]) expectQuaternion(rig.bones[key].quaternion, firstBones[key])
    rig.apply({ directions: {} })
    expectQuaternion(model.quaternion, authoredModel)
    expectQuaternion(rig.bind.modelLocalQuaternion, authoredModel)
  })

  it('ignores non-finite yaw and accepts a segment pointing directly toward the camera', () => {
    const model = makeModel()
    const rig = createLegacyRig(model)

    rig.apply({ bodyYaw: NaN, spineYaw: Infinity, directions: { forearmL: { x: 0, y: 0, z: 1 } } })

    expectQuaternion(model.quaternion, rig.bind.modelLocalQuaternion)
    expect(segmentDirection(model, 'lowerarm_l', 'hand_l').dot(new Vector3(0, 0, 1))).toBeGreaterThan(0.999999)
  })

  it('rejects an incompatible skeleton before it can show an incorrect pose', () => {
    const model = makeModel()
    const missing = model.getObjectByName('hand_l')!
    missing.removeFromParent()

    expect(() => createLegacyRig(model)).toThrow('lowerarm_l → hand_l')
  })

  it('rejects a zero-length bind segment', () => {
    const model = makeModel()
    model.getObjectByName('lowerarm_l')!.position.set(0, 0, 0)

    expect(() => createLegacyRig(model)).toThrow('invalid bind segment upperarm_l → lowerarm_l')
  })
})
