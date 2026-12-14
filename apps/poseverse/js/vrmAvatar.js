// 加载 glTF/VRM 人物模型，并用 Kalidokit 把 MediaPipe 姿态解算为骨骼旋转来驱动
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import * as Kalidokit from 'kalidokit';

// 可靠 CDN 上的 VRM 人物模型（带标准 humanoid 骨架）
const MODEL_URL = 'https://cdn.jsdelivr.net/gh/pixiv/three-vrm@v2.0.7/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';

// 模型朝向摄像头（不同模型可能需要 0 或 Math.PI）
const FACE_CAMERA_Y = Math.PI;
const FOOT_Y = 0;       // 脚底贴地
const MODEL_SCALE = 1.15;

export class VrmAvatar {
  constructor() {
    this.vrm = null;
    this.ready = false;
    this._euler = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._tmp = new THREE.Vector3();
    this.wristL = this.wristR = null;
    this.bodyPoints = [];
    this.rootX = 0;
  }

  async load(scene) {
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(MODEL_URL);
      const vrm = gltf.userData.vrm;
      if (!vrm) throw new Error('VRM 解析失败');

      try { VRMUtils.removeUnnecessaryVertices(gltf.scene); } catch (e) {}
      try { VRMUtils.combineSkeletons(gltf.scene); } catch (e) {}

      vrm.scene.traverse((o) => { o.frustumCulled = false; });
      vrm.scene.rotation.y = FACE_CAMERA_Y;
      vrm.scene.position.set(0, FOOT_Y, 0);
      vrm.scene.scale.setScalar(MODEL_SCALE);
      scene.add(vrm.scene);

      this.vrm = vrm;
      this.ready = true;
      return true;
    } catch (e) {
      console.warn('[VrmAvatar] 加载失败，回退到程序化角色：', e);
      this.ready = false;
      return false;
    }
  }

  _rig(boneName, rot, damp, lerp) {
    if (!rot) return;
    const node = this.vrm.humanoid.getNormalizedBoneNode(boneName);
    if (!node) return;
    this._euler.set((rot.x || 0) * damp, (rot.y || 0) * damp, (rot.z || 0) * damp, 'XYZ');
    this._q.setFromEuler(this._euler);
    node.quaternion.slerp(this._q, lerp);
  }

  update(world, image, root, dt) {
    if (!this.ready || !this.vrm) return false;
    const rx = root ? root.x : 0;
    const ry = root ? root.y : 0;
    this.rootX = rx;
    this.vrm.scene.position.set(rx, FOOT_Y + ry, 0);

    if (world && image) {
      let rig = null;
      try {
        rig = Kalidokit.Pose.solve(world, image, { runtime: 'mediapipe', enableLegs: true });
      } catch (e) { rig = null; }
      if (rig) {
        this._rig('hips', rig.Hips && rig.Hips.rotation, 0.7, 0.3);
        this._rig('spine', rig.Spine, 0.45, 0.3);
        this._rig('chest', rig.Spine, 0.25, 0.3);
        this._rig('rightUpperArm', rig.RightUpperArm, 1, 0.4);
        this._rig('rightLowerArm', rig.RightLowerArm, 1, 0.4);
        this._rig('leftUpperArm', rig.LeftUpperArm, 1, 0.4);
        this._rig('leftLowerArm', rig.LeftLowerArm, 1, 0.4);
        this._rig('rightUpperLeg', rig.RightUpperLeg, 1, 0.3);
        this._rig('rightLowerLeg', rig.RightLowerLeg, 1, 0.3);
        this._rig('leftUpperLeg', rig.LeftUpperLeg, 1, 0.3);
        this._rig('leftLowerLeg', rig.LeftLowerLeg, 1, 0.3);
      }
    }

    this.vrm.update(dt || 0.016);
    this._readPoints();
    return true;
  }

  _bonePos(name, out) {
    const node = this.vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) return null;
    node.getWorldPosition(out);
    return out;
  }

  _readPoints() {
    const lh = this._bonePos('leftHand', new THREE.Vector3());
    const rh = this._bonePos('rightHand', new THREE.Vector3());
    // 模型朝向摄像头时，模型的左手出现在画面右侧；为与镜像直觉一致，按世界 x 归类
    this.wristL = lh ? lh.clone() : null;
    this.wristR = rh ? rh.clone() : null;

    const pts = [];
    for (const n of ['head', 'neck', 'chest', 'spine', 'hips']) {
      const p = this._bonePos(n, new THREE.Vector3());
      if (p) pts.push(p.clone());
    }
    this.bodyPoints = pts;
  }

  getWrists() { return { left: this.wristL, right: this.wristR, body: this.bodyPoints }; }
}
