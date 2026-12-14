import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { resolveBoxingAnimationEvent } from './boxing-animation-events.js';

const damp = (current, target, speed, delta) => THREE.MathUtils.lerp(current, target, 1 - Math.exp(-speed * delta));

export class BoxingScene {
  constructor(canvas) {
    if (!canvas) throw new TypeError('BoxingScene requires a canvas');
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030819);
    this.scene.fog = new THREE.FogExp2(0x050a20, 0.045);
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 60);
    this.camera.position.set(-3.75, 3.1, -3.65);
    this._cameraBaseX = -3.75;
    this._cameraTarget = new THREE.Vector3(-0.2, 1.8, 0.34);
    this.camera.lookAt(this._cameraTarget);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.72;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.clock = new THREE.Clock();
    this.ready = false;
    this.nodes = {};
    this._baseOpponentY = 0;
    this._basePlayerY = 0;
    this._basePlayerZ = 0;
    this._usesPbrPlayer = false;
    this.playerMixer = null;
    this.playerActions = new Map();
    this._activePlayerAction = null;
    this._basePlayerActionName = 'Idle';
    this._lastPlayerEventId = 0;
    this._addLights();
    this._addCrowdLights();
  }

  async init() {
    if (this.ready) return this;
    const gltf = await new GLTFLoader().loadAsync('assets/boxing/poseverse-boxing-arena.glb');
    this.model = gltf.scene;
    this.model.name = 'PoseVerseBoxingArena';
    this.model.traverse((object) => {
      if (object.name) this.nodes[object.name] = object;
      if (!object.isMesh) return;
      object.castShadow = !object.name.includes('RingRope');
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      if (materials.some((material) => /PlayerPBR/.test(material?.name || ''))) {
        this._usesPbrPlayer = true;
      }
      materials.filter(Boolean).forEach((mat) => {
        if (/PlayerGloveRed/.test(mat.name)) {
          mat.color.set(0xe32932);
          mat.roughness = 0.27;
        } else if (/PlayerGloveCuff/.test(mat.name)) {
          mat.color.set(0x3a0712);
        } else if (/PlayerSkinWarm/.test(mat.name)) {
          mat.color.set(0xf3aa80);
        } else if (/PlayerSkin/.test(mat.name)) {
          mat.color.set(0xe29a70);
        } else if (/PlayerShirtWhite/.test(mat.name)) {
          mat.color.set(0xf2f4ff);
        } else if (/PlayerShirtBlue/.test(mat.name)) {
          mat.color.set(0x137ed2);
        } else if (/PlayerHairHighlight/.test(mat.name)) {
          mat.color.set(0x151a27);
        } else if (/PlayerHair/.test(mat.name)) {
          mat.color.set(0x05070f);
        } else if (/PlayerEyeWhite/.test(mat.name)) {
          mat.color.set(0xffffff);
          mat.roughness = 0.38;
        } else if (/PlayerIris/.test(mat.name)) {
          mat.color.set(0x6d2509);
          mat.roughness = 0.28;
        } else if (/PlayerPupil/.test(mat.name)) {
          mat.color.set(0x07040a);
        } else if (/PlayerMouth/.test(mat.name)) {
          mat.color.set(0x7a1f2d);
        } else if (/PlayerShorts/.test(mat.name)) {
          mat.color.set(0x071c43);
        }
        if (/HologramInnerFrame/.test(mat.name)) {
          mat.color.set(0x061a34);
          mat.emissive?.set(0x00436f);
          mat.emissiveIntensity = 0.72;
        } else if (/Hologram/.test(mat.name)) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.opacity = /Glove/.test(mat.name) ? 0.9 : 0.82;
          mat.blending = THREE.NormalBlending;
          mat.color.set(0x076fb2);
          mat.emissive?.set(0x00b9ff);
          mat.emissiveIntensity = /Glove/.test(mat.name) ? 1.5 : 1.2;
        } else if (/CyanEmission|VioletEmission/.test(mat.name)) {
          mat.transparent = false;
          mat.depthWrite = true;
          mat.blending = THREE.NormalBlending;
          mat.emissiveIntensity = 0.34;
        }
      });
    });
    this.scene.add(this.model);
    this._setupPlayerAnimations(gltf.animations || []);
    if (this.nodes.PlayerRoot) {
      this.nodes.PlayerRoot.position.x = -1.45;
      this.nodes.PlayerRoot.scale.setScalar(1.03);
    }
    if (this.nodes.OpponentRoot) this.nodes.OpponentRoot.position.x = 0.4;
    this._baseOpponentY = this.nodes.OpponentRoot?.position.y || 0;
    this._basePlayerY = this.nodes.PlayerRoot?.position.y || 0;
    this._basePlayerZ = this.nodes.PlayerRoot?.position.z || 0;
    this.ready = true;
    this.resize();
    return this;
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const portrait = this.camera.aspect < 0.72;
    this.camera.fov = portrait ? 94 : 58;
    this._cameraBaseX = -3.75;
    this.camera.position.set(this._cameraBaseX, portrait ? 3.28 : 3.1, -3.65);
    this._cameraTarget.set(portrait ? -0.02 : -0.2, portrait ? 1.84 : 1.8, 0.34);
    this.camera.updateProjectionMatrix();
  }

  render(time, roundState = {}, input = {}) {
    if (!this.ready) return;
    const delta = Math.min(0.05, this.clock.getDelta() || 1 / 60);
    const seconds = time * 0.001;
    const cue = roundState.cue?.id || 'guard';
    const result = roundState.lastResult;
    const resultAge = result ? time - result.at : Infinity;
    const hitPulse = result?.type === 'hit' && resultAge < 280 ? 1 - resultAge / 280 : 0;
    const missPulse = result?.type === 'miss' && resultAge < 420 ? 1 - resultAge / 420 : 0;

    const opponent = this.nodes.OpponentRoot;
    if (opponent) {
      opponent.position.y = this._baseOpponentY + Math.sin(seconds * 2.6) * 0.035 + hitPulse * 0.12;
      opponent.rotation.z = damp(opponent.rotation.z, hitPulse * -0.12, 10, delta);
      opponent.scale.setScalar(damp(opponent.scale.x, 1 - hitPulse * 0.045, 12, delta));
    }

    const player = this.nodes.PlayerRoot;
    if (player) {
      const punchExtension = Math.max(input.leftExtension || 0, input.rightExtension || 0);
      const usesAuthoredActions = Boolean(this.playerMixer && this.playerActions.size);
      const proceduralPunchExtension = usesAuthoredActions ? 0 : punchExtension;
      player.position.y = this._basePlayerY + Math.sin(seconds * 2.2) * 0.018;
      player.position.z = damp(
        player.position.z,
        this._basePlayerZ - (this._usesPbrPlayer ? proceduralPunchExtension * 0.09 : 0),
        10,
        delta,
      );
      player.rotation.y = damp(
        player.rotation.y,
        this._usesPbrPlayer && !usesAuthoredActions
          ? ((input.rightExtension || 0) - (input.leftExtension || 0)) * 0.035
          : 0,
        8,
        delta,
      );
      player.rotation.z = damp(player.rotation.z, -(input.lean || 0) * 0.16, 8, delta);
    }

    if (this.playerMixer && this.playerActions.size) {
      this._updatePlayerAnimation(input);
      this.playerMixer.update(delta);
    } else {
      this._poseArm('PlayerLeftArm', input.leftExtension || 0, false, delta);
      this._poseArm('PlayerRightArm', input.rightExtension || 0, true, delta);
    }
    this._poseOpponentArm('OpponentLeftShoulder', cue === 'dodge-right' || cue === 'guard', -1, missPulse, delta);
    this._poseOpponentArm('OpponentRightShoulder', cue === 'dodge-left' || cue === 'guard', 1, missPulse, delta);

    const guardScale = 0.9 + (roundState.opponentGuard || 0) / 100 * 0.1;
    const shell = this.nodes.OpponentHologramShell;
    if (shell) shell.scale.setScalar(damp(shell.scale.x, guardScale, 4, delta));
    const telegraph = this.nodes.OpponentTelegraphArc;
    if (telegraph) {
      telegraph.rotation.y = Math.sin(seconds * 1.4) * 0.035;
      telegraph.scale.setScalar(0.98 + Math.sin(seconds * 3.1) * 0.018);
    }

    const orbit = Math.sin(seconds * 0.34) * 0.065;
    this.camera.position.x = this._cameraBaseX + orbit;
    this.camera.lookAt(this._cameraTarget);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.playerMixer?.stopAllAction();
    if (this.playerMixer && this.model) this.playerMixer.uncacheRoot(this.model);
    this.model?.traverse((object) => {
      object.geometry?.dispose?.();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.filter(Boolean).forEach((mat) => mat.dispose?.());
    });
    this.renderer.dispose();
    this.playerMixer = null;
    this.playerActions.clear();
    this.ready = false;
  }

  _setupPlayerAnimations(clips) {
    const required = ['Idle', 'Guard', 'LeftPunch', 'RightPunch'];
    const available = new Map(clips.map((clip) => [clip.name, clip]));
    if (!required.every((name) => available.has(name))) return;
    this.playerMixer = new THREE.AnimationMixer(this.model);
    required.forEach((name) => {
      const action = this.playerMixer.clipAction(available.get(name));
      action.enabled = true;
      this.playerActions.set(name, action);
    });
    this.playerMixer.addEventListener('finished', ({ action }) => {
      if (action !== this.playerActions.get('LeftPunch') && action !== this.playerActions.get('RightPunch')) return;
      this._playPlayerAction(this._basePlayerActionName, false, 0.1);
    });
    this._playPlayerAction('Idle', false, 0);
  }

  _playPlayerAction(name, once = false, fadeSeconds = 0.08) {
    const next = this.playerActions.get(name);
    if (!next) return;
    const previous = this._activePlayerAction;
    if (previous === next && next.isRunning()) return;
    next.reset();
    next.enabled = true;
    next.clampWhenFinished = once;
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    if (fadeSeconds > 0) next.fadeIn(fadeSeconds);
    next.play();
    if (previous && previous !== next) {
      if (fadeSeconds > 0) previous.fadeOut(fadeSeconds);
      else previous.stop();
    }
    this._activePlayerAction = next;
  }

  _updatePlayerAnimation(input) {
    const event = resolveBoxingAnimationEvent(input, this._lastPlayerEventId);
    this._lastPlayerEventId = event.eventId;
    if (event.actionName === 'LeftPunch') {
      this._basePlayerActionName = 'Guard';
      this._playPlayerAction('LeftPunch', true);
    } else if (event.actionName === 'RightPunch') {
      this._basePlayerActionName = 'Guard';
      this._playPlayerAction('RightPunch', true);
    } else if (event.actionName === 'Guard') {
      this._basePlayerActionName = 'Guard';
      this._playPlayerAction('Guard');
    }
  }

  _poseArm(name, extension, right, delta) {
    const arm = this.nodes[name];
    if (!arm) return;
    const signed = right ? 1 : -1;
    if (this._usesPbrPlayer) {
      arm.rotation.x = damp(arm.rotation.x, -signed * (0.35 + extension * 0.7), 13, delta);
      arm.rotation.z = damp(arm.rotation.z, signed * (0.16 - extension * 0.06), 10, delta);
      const pbrForearm = this.nodes[name.replace('Arm', 'Forearm')];
      if (pbrForearm) {
        pbrForearm.rotation.z = damp(
          pbrForearm.rotation.z,
          -signed * (2.356 - extension * 2.147),
          13,
          delta,
        );
      }
      return;
    }
    arm.rotation.x = damp(arm.rotation.x, -(0.18 + extension * 0.92), 13, delta);
    arm.rotation.z = damp(arm.rotation.z, signed * (0.04 + extension * 0.08), 10, delta);
    const forearm = this.nodes[name.replace('Arm', 'Forearm')];
    if (forearm) {
      forearm.rotation.z = damp(forearm.rotation.z, -signed * (2.65 - extension * 2.28), 13, delta);
    }
  }

  _poseOpponentArm(name, active, side, impact, delta) {
    const arm = this.nodes[name];
    if (!arm) return;
    arm.rotation.x = damp(arm.rotation.x, active ? 0.86 + impact * 0.28 : 0.16, 7, delta);
    arm.rotation.z = damp(arm.rotation.z, side * (active ? 0.13 : 0.04), 7, delta);
  }

  _addLights() {
    this.scene.add(new THREE.HemisphereLight(0x84bfff, 0x050717, 0.66));
    const key = new THREE.SpotLight(0x55c9ff, 24, 28, Math.PI / 5, 0.45, 1.4);
    key.position.set(-4, 8, 2);
    key.target.position.set(0, 1.5, 0);
    key.castShadow = true;
    this.scene.add(key, key.target);
    const rim = new THREE.SpotLight(0xa05cff, 31, 30, Math.PI / 4, 0.55, 1.5);
    rim.position.set(6, 6, -4);
    rim.target.position.set(0, 1.7, 0);
    this.scene.add(rim, rim.target);
    const front = new THREE.PointLight(0xffe4d0, 22, 20, 2);
    front.position.set(-2.2, 4.05, -4.8);
    this.scene.add(front);
  }

  _addCrowdLights() {
    const positions = [];
    const colors = [];
    const cyan = new THREE.Color(0x43cbff);
    const violet = new THREE.Color(0xa05cff);
    for (let index = 0; index < 180; index += 1) {
      const angle = index / 180 * Math.PI * 2;
      const radius = 8.5 + (index % 9) * 0.16;
      positions.push(Math.cos(angle) * radius, 1.8 + (index % 5) * 0.32, Math.sin(angle) * radius);
      const color = index % 3 ? cyan : violet;
      colors.push(color.r, color.g, color.b);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, opacity: 0.72 }));
    points.name = 'ArenaCrowdLights';
    this.scene.add(points);
  }
}
