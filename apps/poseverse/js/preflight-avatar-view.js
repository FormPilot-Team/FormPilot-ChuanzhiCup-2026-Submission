import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  PREFLIGHT_AVATAR_MODEL_URL,
  PREFLIGHT_AVATAR_RUN_URL,
  PREFLIGHT_AVATAR_WALK_URL,
  PREFLIGHT_BOXING_MODEL_URL,
} from './preflight-avatar-assets.js?v=20260812-action-demo';
import {
  getArmsCrossPose,
  getArmsOpenPose,
  getHandGesturePose,
  getHandsUpPose,
  getNaturalStandingPose,
  getReachSidePose,
  getTorsoLeanPose,
} from './preflight-avatar-motion.js?v=20260817-arm-cross-15';

const MOTIONS = Object.freeze({
  'palm-open': { clip: 'Idle', motion: 'palm-open', cue: '手掌状态：五指张开' },
  'palm-steer': { clip: 'Idle', motion: 'palm-steer', cue: '张开的手掌保持朝向镜头并水平移动' },
  'palm-fist': { clip: 'Idle', motion: 'palm-fist', cue: '手掌状态：完整握拳' },
  march: { clip: 'Walk', motion: 'march', cue: '左右膝交替抬起 · 躯干保持直立' },
  'torso-lean': { clip: 'Idle', motion: 'torso-lean', cue: '肩线相对髋部侧倾 · 动作后回中' },
  'upper-shift': { clip: 'Idle', motion: 'upper-shift', cue: '肩线保持水平 · 上身整体横移' },
  'hands-up': { clip: 'Idle', motion: 'hands-up', cue: '两只手腕同时高于肩线' },
  'neutral-center': { clip: 'Idle', motion: 'neutral-center', cue: '肩髋回到画面中线并稳定保持' },
  crouch: { clip: 'Idle', motion: 'crouch', cue: '屈膝降低肩部高度 · 膝盖朝向脚尖' },
  'arms-cross': { clip: 'Idle', motion: 'arms-cross', cue: '双腕越过中线 · 双臂在胸前交叉成 X' },
  'arms-open': { clip: 'Idle', motion: 'arms-open', cue: '双臂横向展开 · 手腕保持在髋部以上' },
  'reach-side': { clip: 'Idle', motion: 'reach-side', cue: '一侧手腕伸向左上或右上目标' },
  guard: { clip: 'Guard', motion: 'guard', cue: '双拳位于面部两侧 · 肘部自然下沉' },
  punch: { clip: 'LeftPunch', motion: 'punch', cue: '直拳向前伸出后立即收回护架' },
  dodge: { clip: 'Guard', motion: 'dodge', cue: '头肩侧倾 · 髋部保持稳定' },
});

export function describePreflightMotion(action, index = 0) {
  const id = String(action?.demoId || action?.id || action || 'neutral-center');
  const configured = MOTIONS[id] || MOTIONS['neutral-center'];
  return {
    ...configured,
    id,
    clip: id === 'punch' && index % 2 ? 'RightPunch' : configured.clip,
    direction: index % 2 ? -1 : 1,
    cue: action?.cue || configured.cue,
  };
}

export class PreflightAvatarView {
  constructor(canvas, { modelUrl = PREFLIGHT_AVATAR_MODEL_URL, boxingModelUrl = PREFLIGHT_BOXING_MODEL_URL } = {}) {
    if (!canvas) throw new TypeError('PreflightAvatarView requires a canvas');
    this.canvas = canvas;
    this.modelUrl = modelUrl;
    this.boxingModelUrl = boxingModelUrl;
    this.variant = '';
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030712);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    this.camera.position.set(-0.42, 1.5, 4.55);
    this.camera.lookAt(-0.42, 0.96, 0);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.clock = new THREE.Clock();
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.actions = new Map();
    this.bones = new Map();
    this.proceduralBoneBases = new Map();
    this.proceduralBonePoses = new Map();
    this.activeAction = null;
    this.motion = describePreflightMotion({ id: 'neutral-center' }, 0);
    this.ready = false;
    this.running = false;
    this.frameId = 0;
    this.nextOneShotAt = 0;
    this.motionStartedAt = 0;
    this._addStage();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
  }

  _addStage() {
    this.scene.add(new THREE.HemisphereLight(0xa9ddff, 0x06091a, 2.25));
    const key = new THREE.DirectionalLight(0xddeaff, 4.2);
    key.position.set(-2.5, 5.5, 4.2);
    key.castShadow = true;
    this.scene.add(key);
    const rim = new THREE.PointLight(0x8b5cff, 28, 9, 2);
    rim.position.set(2.8, 2.8, -2.2);
    this.scene.add(rim);
    const cyan = new THREE.PointLight(0x67d7ff, 18, 8, 2);
    cyan.position.set(-2.6, 1.7, 1.4);
    this.scene.add(cyan);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.15, 64),
      new THREE.MeshStandardMaterial({ color: 0x0b1730, roughness: 0.72, metalness: 0.18 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.54, 64),
      new THREE.MeshBasicMaterial({ color: 0x67d7ff, transparent: true, opacity: 0.58, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    this.scene.add(ring);
  }

  async init(variant = 'standard') {
    const nextVariant = variant === 'boxing' ? 'boxing' : 'standard';
    if (this.ready && this.variant === nextVariant) return this;
    if (this.ready) this._clearModel();
    this.variant = nextVariant;
    const loader = new GLTFLoader();
    const modelUrl = nextVariant === 'boxing' ? this.boxingModelUrl : this.modelUrl;
    const gltf = await loader.loadAsync(modelUrl);
    const authoredPlayer = gltf.scene.getObjectByName('PlayerRoot');
    this.model = authoredPlayer || gltf.scene;
    if (authoredPlayer) authoredPlayer.removeFromParent();
    this.model.name = 'PreflightDemonstrationAvatar';
    this.model.traverse((object) => {
      if (object.isBone || /^(Hips|Spine|Neck|Head|Left|Right)/.test(object.name || '')) {
        this.bones.set(object.name, object);
      }
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    this.proceduralBoneBases = new Map([...this.bones].map(([name, bone]) => [name, bone.rotation.clone()]));
    this.model.scale.setScalar(nextVariant === 'boxing' ? 0.78 : 1);
    this.model.rotation.y = nextVariant === 'boxing' ? Math.PI : 0;
    this.model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(this.model);
    const center = bounds.getCenter(new THREE.Vector3());
    if (nextVariant !== 'boxing') {
      const height = Math.max(0.001, bounds.max.y - bounds.min.y);
      this.model.scale.multiplyScalar(1.88 / height);
      this.model.updateMatrixWorld(true);
      bounds.setFromObject(this.model);
      bounds.getCenter(center);
    }
    this.model.position.set(-center.x, -bounds.min.y, -center.z);
    this.pivot.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    const clips = [...(gltf.animations || [])];
    if (nextVariant === 'standard') {
      const [walking, running] = await Promise.all([
        loader.loadAsync(PREFLIGHT_AVATAR_WALK_URL),
        loader.loadAsync(PREFLIGHT_AVATAR_RUN_URL),
      ]);
      const walkClip = this._makeInPlaceClip(walking.animations?.[0], 'Walk');
      const runClip = this._makeInPlaceClip(running.animations?.[0], 'Run');
      if (walkClip) clips.push(walkClip);
      if (runClip) clips.push(runClip);
    }
    for (const clip of clips) {
      const clipName = nextVariant === 'standard' && clip.name === 'Armature|clip0|baselayer' ? 'Idle' : clip.name;
      clip.name = clipName;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      this.actions.set(clipName, action);
    }
    this.mixer.addEventListener('finished', () => this._playLoop(nextVariant === 'boxing' ? 'Guard' : 'Idle', 0.12));
    this.ready = true;
    this.canvas.dataset.avatarVariant = nextVariant;
    this._playLoop('Idle', 0);
    this.resize();
    this.start();
    return this;
  }

  setAction(action, index = 0) {
    this.motion = describePreflightMotion(action, index);
    this.nextOneShotAt = 0;
    this.motionStartedAt = performance.now() * 0.001;
    if (!this.ready) return;
    if (this.variant === 'boxing' && (this.motion.clip === 'LeftPunch' || this.motion.clip === 'RightPunch')) this._playOnce(this.motion.clip);
    else this._playLoop(this.motion.clip || (this.variant === 'boxing' ? 'Guard' : 'Idle'));
  }

  _playLoop(name, fadeSeconds = 0.16) {
    this._play(name, false, fadeSeconds);
  }

  _playOnce(name, fadeSeconds = 0.12) {
    this._play(name, true, fadeSeconds);
  }

  _play(name, once, fadeSeconds) {
    const next = this.actions.get(name) || this.actions.get(this.variant === 'boxing' ? 'Guard' : 'Idle') || this.actions.values().next().value;
    if (!next) return;
    const previous = this.activeAction;
    next.reset();
    next.enabled = true;
    next.clampWhenFinished = once;
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(once ? 0.82 : 0.72);
    next.fadeIn(fadeSeconds);
    next.play();
    if (previous && previous !== next) previous.fadeOut(fadeSeconds);
    this.activeAction = next;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const frame = (now) => {
      if (!this.running) return;
      const delta = Math.min(0.05, this.clock.getDelta() || 1 / 60);
      this._restoreProceduralPose();
      this.mixer?.update(delta);
      this._applyMotion(now * 0.001);
      this.resize();
      this.renderer.render(this.scene, this.camera);
      this.frameId = requestAnimationFrame(frame);
    };
    this.frameId = requestAnimationFrame(frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }

  _clearModel() {
    this._restoreProceduralPose();
    this.mixer?.stopAllAction();
    this.pivot.clear();
    this.actions.clear();
    this.bones.clear();
    this.proceduralBoneBases.clear();
    this.model = null;
    this.mixer = null;
    this.activeAction = null;
    this.ready = false;
  }

  _makeInPlaceClip(source, name) {
    if (!source) return null;
    const clip = source.clone();
    clip.name = name;
    for (const track of clip.tracks) {
      if (!/(?:Hips|Armature)\.position$/i.test(track.name) || track.values.length % 3 !== 0) continue;
      const values = track.values;
      const originX = values[0] || 0;
      const originZ = values[2] || 0;
      for (let index = 0; index < values.length; index += 3) {
        values[index] = originX;
        values[index + 2] = originZ;
      }
    }
    return clip;
  }

  _applyMotion(seconds) {
    const motion = this.motion.motion;
    const motionSeconds = Math.max(0, seconds - this.motionStartedAt);
    const slow = Math.sin(motionSeconds * 1.45);
    const fast = Math.sin(motionSeconds * 5.6);
    const sidePhase = Math.sin(motionSeconds * 1.25);
    let x = 0;
    let y = 0;
    let zRotation = 0;
    let yRotation = 0;
    if (motion === 'palm-steer' || motion === 'palm-open' || motion === 'palm-fist') {
      const pose = getHandGesturePose(motion);
      this._rotateBone('LeftArm', pose.leftArmX, 0, 0);
      this._rotateBone('RightArm', pose.rightArmX, 0, 0);
      this._rotateBone('LeftForeArm', pose.leftForeArmX, 0, 0);
      this._rotateBone('RightForeArm', pose.rightForeArmX, 0, 0);
      if (motion === 'palm-steer') x = sidePhase * 0.32;
      if (motion === 'palm-fist') y = -0.035 * (0.5 + slow * 0.5);
    } else if (motion === 'torso-lean' || motion === 'dodge') {
      const pose = getTorsoLeanPose(motionSeconds, { dodge: motion === 'dodge' });
      x = pose.x;
      zRotation = pose.pivotZ;
      if (motion === 'torso-lean') {
        const standing = getNaturalStandingPose();
        this._rotateBone('LeftArm', standing.leftArmX, 0, standing.leftArmZ);
        this._rotateBone('RightArm', standing.rightArmX, 0, standing.rightArmZ);
      }
      this._rotateBone('Spine', 0, 0, pose.spineZ);
      this._rotateBone('Spine01', 0, 0, pose.chestZ);
      this._rotateBone('Head', 0, 0, pose.headZ);
    } else if (motion === 'upper-shift') {
      const standing = getNaturalStandingPose();
      x = sidePhase * 0.28;
      this._rotateBone('LeftArm', standing.leftArmX, 0, standing.leftArmZ);
      this._rotateBone('RightArm', standing.rightArmX, 0, standing.rightArmZ);
      this._rotateBone('Spine', 0, 0, -sidePhase * 0.045);
      this._rotateBone('Spine01', 0, 0, sidePhase * 0.045);
    } else if (motion === 'march') {
      x = fast * 0.035;
      y = Math.abs(fast) * 0.045;
      this._rotateBone('LeftUpLeg', fast * 0.48, 0, 0);
      this._rotateBone('RightUpLeg', -fast * 0.48, 0, 0);
      this._rotateBone('LeftLeg', Math.max(0, -fast) * 0.58, 0, 0);
      this._rotateBone('RightLeg', Math.max(0, fast) * 0.58, 0, 0);
    } else if (motion === 'hands-up') {
      const pose = getHandsUpPose(motionSeconds);
      this._rotateBone('LeftShoulder', 0, 0, -pose.shoulderZ);
      this._rotateBone('RightShoulder', 0, 0, pose.shoulderZ);
      this._rotateBone('LeftArm', pose.leftArmX, 0, pose.leftArmZ);
      this._rotateBone('RightArm', pose.rightArmX, 0, pose.rightArmZ);
    } else if (motion === 'arms-open') {
      const pose = getArmsOpenPose();
      this._rotateBone('LeftArm', pose.leftArmX, 0, 0);
      this._rotateBone('RightArm', pose.rightArmX, 0, 0);
      this._rotateBone('LeftForeArm', pose.leftForeArmX, 0, 0);
      this._rotateBone('RightForeArm', pose.rightForeArmX, 0, 0);
    } else if (motion === 'arms-cross') {
      const pose = getArmsCrossPose();
      this._rotateBone('LeftArm', pose.leftArmX, pose.leftArmY, pose.leftArmZ);
      this._rotateBone('RightArm', pose.rightArmX, pose.rightArmY, pose.rightArmZ);
      this._rotateBone('LeftForeArm', pose.leftForeArmX, pose.leftForeArmY, pose.leftForeArmZ);
      this._rotateBone('RightForeArm', pose.rightForeArmX, pose.rightForeArmY, pose.rightForeArmZ);
      this._rotateBone('Spine01', 0.035 + slow * 0.008, 0, 0);
    } else if (motion === 'reach-side') {
      const left = sidePhase >= 0;
      const pose = getReachSidePose(left);
      this._rotateBone('LeftArm', pose.leftArmX, 0, 0);
      this._rotateBone('RightArm', pose.rightArmX, 0, 0);
      this._rotateBone('LeftForeArm', pose.leftForeArmX, 0, 0);
      this._rotateBone('RightForeArm', pose.rightForeArmX, 0, 0);
      this._rotateBone('Spine01', 0, 0, left ? -0.05 : 0.05);
    } else if (motion === 'crouch') {
      const standing = getNaturalStandingPose();
      const depth = 0.5 + slow * 0.5;
      y = -0.24 * depth;
      this._rotateBone('LeftArm', standing.leftArmX, 0, standing.leftArmZ);
      this._rotateBone('RightArm', standing.rightArmX, 0, standing.rightArmZ);
      this._rotateBone('LeftUpLeg', -0.38 * depth, 0, 0.08);
      this._rotateBone('RightUpLeg', -0.38 * depth, 0, -0.08);
      this._rotateBone('LeftLeg', 0.72 * depth, 0, 0);
      this._rotateBone('RightLeg', 0.72 * depth, 0, 0);
      this._rotateBone('Spine', 0.18 * depth, 0, 0);
    } else if (motion === 'neutral-center') {
      const standing = getNaturalStandingPose();
      y = slow * 0.008;
      this._rotateBone('LeftArm', standing.leftArmX, 0, standing.leftArmZ);
      this._rotateBone('RightArm', standing.rightArmX, 0, standing.rightArmZ);
    } else if (motion === 'guard') {
      this._rotateBone('LeftArm', -0.55, 0.12, -0.62);
      this._rotateBone('RightArm', -0.55, -0.12, 0.62);
      this._rotateBone('LeftForeArm', -1.28, 0, -0.2);
      this._rotateBone('RightForeArm', -1.28, 0, 0.2);
    } else if (motion === 'punch') {
      const side = this.motion.direction >= 0 ? 'Left' : 'Right';
      const other = side === 'Left' ? 'Right' : 'Left';
      const extension = 0.5 + 0.5 * Math.sin(seconds * 3.1);
      this._rotateBone(`${side}Arm`, -0.95 * extension, 0, side === 'Left' ? -0.35 : 0.35);
      this._rotateBone(`${side}ForeArm`, -0.2 * extension, 0, 0);
      this._rotateBone(`${other}Arm`, -0.5, 0, other === 'Left' ? -0.55 : 0.55);
      this._rotateBone(`${other}ForeArm`, -1.15, 0, other === 'Left' ? -0.18 : 0.18);
    }
    this.pivot.position.x = THREE.MathUtils.lerp(this.pivot.position.x, x, 0.1);
    this.pivot.position.y = THREE.MathUtils.lerp(this.pivot.position.y, y, 0.1);
    this.pivot.rotation.z = THREE.MathUtils.lerp(this.pivot.rotation.z, zRotation, 0.1);
    this.pivot.rotation.y = THREE.MathUtils.lerp(this.pivot.rotation.y, yRotation, 0.1);
    if (this.variant === 'boxing' && motion === 'punch' && seconds * 1000 >= this.nextOneShotAt) {
      this._playOnce(this.motion.clip);
      this.nextOneShotAt = seconds * 1000 + 2400;
    }
  }

  _rotateBone(name, x = 0, y = 0, z = 0) {
    const bone = this.bones.get(name);
    if (!bone) return;
    if (!this.proceduralBonePoses.has(name)) {
      this.proceduralBonePoses.set(name, bone.quaternion.clone());
    }
    const absoluteMotion = this.variant === 'standard' && this.motion.motion !== 'march';
    const base = this.proceduralBoneBases.get(name);
    if (absoluteMotion && base) {
      bone.rotation.set(base.x + x, base.y + y, base.z + z);
      return;
    }
    bone.rotation.x += x;
    bone.rotation.y += y;
    bone.rotation.z += z;
  }

  _restoreProceduralPose() {
    for (const [name, quaternion] of this.proceduralBonePoses) {
      this.bones.get(name)?.quaternion.copy(quaternion);
    }
    this.proceduralBonePoses.clear();
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    const targetWidth = Math.round(width * pixelRatio);
    const targetHeight = Math.round(height * pixelRatio);
    if (this.canvas.width === targetWidth && this.canvas.height === targetHeight) return;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const landscape = this.camera.aspect >= 0.9;
    const cameraX = landscape ? -0.42 : 0;
    const boxing = this.variant === 'boxing';
    const cameraTargetY = boxing ? 1.34 : 0.96;
    const cameraY = boxing ? 1.76 : (landscape ? 1.5 : 1.46);
    const cameraZ = boxing ? (landscape ? 5.25 : 5.45) : (landscape ? 4.55 : 4.8);
    this.camera.position.set(cameraX, cameraY, cameraZ);
    this.camera.lookAt(cameraX, cameraTargetY, 0);
    this.camera.fov = this.camera.aspect < 0.85 ? 38 : 34;
    this.camera.updateProjectionMatrix();
  }
}
