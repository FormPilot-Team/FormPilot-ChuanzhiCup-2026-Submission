// 3D 场景：Three.js 环境 + 卡通角色（世界关键点驱动）+ 水晶宝石 + Bloom 辉光
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { LM, WORLD, TARGET_RADIUS, TARGET_COLORS, RENDER } from './config.js';
const islandRace = globalThis.island?.launch?.gameId === 'racing';
const neon = islandRace && new URLSearchParams(location.search).get('skin') === 'neon'
  ? await fetch('./neon.json').then(response => response.json()).catch(() => []) : [];
// Only the island skin requests the 2.5D layers. The original keeps its GLB loader.
const makeIslandCar = neon.length ? await import('./island-car-sprites.js').then(async module => {
  if (!module.carLayers.every(path => neon.includes(path))) return null;
  return module.loadCarSprites(THREE);
}).catch(error => {
  console.warn('手绘车辆资源不可用，使用原版车辆', error);
  return null;
}) : null;
function racingArt(root, path) {
  return neon.includes(path) ? './neon/' + path : root + '/' + path;
}
const islandArt = makeIslandCar && neon.includes('ui/ui_hud_card_frame.png')
  ? await import('./island-racing.js').then(module => module.loadIslandArt(neon)) : null;
const VrmAvatar = islandRace ? null : (await import('./vrmAvatar.js')).VrmAvatar;
import { applyVehicleRepresentation } from './vehicle-representation.js';
import {
  RACING_RIVAL_PALETTES,
  classifyRacingRivalMaterial,
  getRacingRivalLod,
} from './racing-rival-visuals.js';
import { createRacingTrackMaterial, updateTrackMaterial } from './racing-track-shader.js';
import { SpeedParticleSystem } from './speed-particles.js';
import { ActionBurstEffect } from './action-feedback-effects.js';
import * as CityScenery from './city-scenery-enhanced.js';
import * as FantasyScenery from './fantasy-scenery-enhanced.js';
import * as NinjaScenery from './ninja-scenery-enhanced.js';
import { TempleRunnerScene } from './temple-runner-scene.js';
import {
  advanceCriticallyDampedSpring,
  canonicalMiloBoneName,
  chooseFantasyHeroAsset,
  getMiloRunnerPose,
  getMiloRunnerRootMotion,
  isCollisionProxyName,
  smoothMiloRunnerPose,
} from './milo-runner-animation.js';
import {
  TEMPLE_RUNNER_ASSETS,
  createTempleRunnerSlideClip,
  getTempleRunnerActionPlayback,
  getTempleRunnerRenderState,
  stripTempleRunnerRootMotion,
} from './temple-runner-assets.js';
import { RACING_TRACK_LENGTH, sampleRacingTrack } from './racing-track-path.js';
import {
  getRacingSceneProfile,
  getRacingVehicleCandidates,
  getRacingVehicleModelYaw,
  normalizeRacingSceneMode,
} from './racing-scene-mode.js';
import { BASIC_RACING_LANE_CENTERS } from './racing-basic-lane-control.js';
import {
  RACING_START_GRID,
  applyRacingMarkingPolicy,
} from './racing-marking-layout.js';
import {
  RACING_LANE_CENTERS,
  chooseRacingCameraClearanceMode,
  getRacingChaseFrame,
  getRacingRelativeDistance,
  getRacingRoadTargetVisualYaw,
  getRacingSuspensionPose,
  getRacingTargetProfile,
  getRacingTrackObjectTransform,
  getRacingWheelDepthScale,
  getRacingVehicleRideRootY,
  getRacingVehicleVisualYaw,
  getRacingVehicleTransform,
  isRacingCameraOccluderName,
  RACING_VEHICLE_EULER_ORDER,
} from './racing-world-motion.js';

const { W, H } = RENDER;
const HIP = WORLD.hipHeight;
const VIS = 0.25;
const RACING_TYRE_CLEARANCE = 0.008;

function w2s(p) { return new THREE.Vector3(-p.x, -p.y + HIP, -p.z); }

const LEFT_ANKLE = 27;
const RIGHT_ANKLE = 28;

const JOINTS = [
  LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
  LM.LEFT_ELBOW, LM.RIGHT_ELBOW,
  LM.LEFT_WRIST, LM.RIGHT_WRIST,
  LM.LEFT_HIP, LM.RIGHT_HIP,
  LM.LEFT_KNEE, LM.RIGHT_KNEE,
  LEFT_ANKLE, RIGHT_ANKLE,
];

const SECOND_POSE_BONES = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.LEFT_KNEE, LEFT_ANKLE],
  [LM.RIGHT_KNEE, RIGHT_ANKLE],
];

const _up = new THREE.Vector3(0, 1, 0);
let _tid = 0;

function makeStarShape(outer, inner, points = 5) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / points) * i - Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  return shape;
}

function gradientMap(steps = 4) {
  const d = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i++) {
    const v = Math.round(70 + (i / (steps - 1)) * 185);
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, steps, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

function cloneMaterials(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    obj.material = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : obj.material.clone();
  });
}

function prepareLoadedModel(root, { roughness = 0.82, metalness = 0.12, emissiveIntensity = 0 } = {}) {
  cloneMaterials(root);
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    materials.forEach((mat) => {
      if (!mat) return;
      if ('roughness' in mat) mat.roughness = Math.min(1, mat.roughness ?? roughness);
      if ('metalness' in mat) mat.metalness = Math.max(mat.metalness ?? 0, metalness);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, emissiveIntensity);
    });
  });
}

function fitModelToSize(root, targetSize) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  if (!maxDim) return;
  root.scale.multiplyScalar(targetSize / maxDim);
  root.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(root);
  const center = fitted.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= fitted.min.y;
}

function alignModelToRoad(root, roadY = 0, safetyOffset = 0.035) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;
  root.position.y += roadY + safetyOffset - box.min.y;
  root.updateMatrixWorld(true);
}

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.theme = 'fantasy';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(W, H, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.environment = null;
    this.scene.fog = new THREE.Fog(0xe6eeff, 22, 50);

    this.assetRoot = 'assets/racing';
    this.secondGameAssetRoot = 'assets/second_game';
    this.gltfLoader = new GLTFLoader();
    this.textureLoader = new THREE.TextureLoader();
    this.motion = { speed: 0, boost: 0, drift: 0, shake: 0, trail: 0 };
    const debugParams = new URLSearchParams(globalThis.location?.search || '');
    this.debugSceneEnabled = debugParams.get('debugScene') === '1' || debugParams.get('debugPose') === '1';
    this.raceCarLoadStatus = 'idle';
    this.raceCarAssetSettled = false;
    this.raceCircuitLoadStatus = 'idle';
    this.raceCircuitReady = false;
    this.raceCircuitCollisionStatus = 'idle';
    this.raceCircuitCollisionReady = false;
    this.raceCircuitRoadMaterials = [];
    this.racingSceneMode = 'basic';
    this.raceCarMode = null;
    this._raceCarLoadToken = 0;
    this.secondGame = { envReady: false, heroReady: false, propsReady: false, sceneApplied: false, texturesReady: false };
    this.secondHeroIsRunner = false;
    this.runnerLaneMotion = { position: 0, velocity: 0 };
    this.secondHeroAnimationLoadPromise = null;

    this.camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 600);
    this.camera.position.set(0, 1.55, 4.7);
    this.camera.lookAt(0, 1.05, 0);

    this.gradMap = gradientMap(4);
    this.targets = [];
    this.cityTargets = [];
    this.fantasyTargets = [];
    this.ninjaTargets = [];
    this.ninjaStage = 0;
    this.ninjaPulse = 0;
    this.fantasyStage = 0;
    this.fantasyProgress = 0;
    this.wristL = this.wristR = null;
    this.cityShake = 0;
    this.citySpeed = 0;
    this.cityLane = 1;
    this.cityEnergy = 0;
    this.cityDistance = 0;
    this.cityPasses = 0;
    this.cityRoadOffset = 0;
    this.cityLaneOffset = 0;
    this.cityLaneVelocity = 0;
    this.cityTrackCurveOffset = 0;
    this.cityTrackCurveYaw = 0;
    this.carVisualRoll = 0;
    this.carVisualYaw = 0;
    this.carVisualPitch = 0;
    this.carWheelSpin = 0;
    this.carFrontWheels = [];
    this.cityCameraX = 0;
    this.cityCameraZ = 3.15;
    this.cityCameraFov = 52;
    this.cityCameraCollisionDistance = null;
    this.cityCameraWorldPosition = null;
    this.cityCameraWorldFocus = null;
    this.racingWorldTransform = null;
    this.fantasyCameraX = 0;
    this.fantasyCameraY = 2.2;
    this.fantasyCameraZ = 5.45;
    this.fantasyCameraFov = 55;
    this.bodyPoints = [];

    this._buildLights();
    this._buildSky();
    this._buildBackdrop();
    this._buildGround();
    this._buildCityScenery();
    this._buildRacingWeather();
    this._buildSecondGame();
    this._buildFantasy();
    this._buildNinja();
    this._buildAvatar();
    this._buildRaceCar();
    this._buildRacingRivals();
    this._buildComposer();
    this._initSpeedParticles();
    // 镜像湖独立场景（奇幻章节新版）
    this.mirrorLake = new TempleRunnerScene(this.scene);
    this.fantasyRunnerState = null;

    // 尝试加载高质量人物模型（失败则用程序化角色）
    this.vrmAvatar = VrmAvatar ? new VrmAvatar() : null;
    this._loadEnvironmentAssets();
    this._loadCitySceneryModels();
    this._kenneyRacingLoadPromise = this._loadKenneyRacingAssets();
    if (!islandRace) this._loadSecondGameAssets();
    this.vrmReady = false;
    this.vrmAvatar?.load(this.scene).then((ok) => { this.vrmReady = ok; this._applyAvatarTheme(); });
  }

  _initSpeedParticles() {
    // 初始化速度粒子系统
    const themeColors = {
      city: { primary: 0x38BDF8, glow: 0x0EA5E9, particle: 0x6EE7B7 },
      fantasy: { primary: 0x1F9C9A, glow: 0xF2C66D, particle: 0xE58F87 },
      ninja: { primary: 0xFB923C, glow: 0xF97316, particle: 0xEF4444 }
    };
    this.speedParticles = new SpeedParticleSystem(this.scene, themeColors[this.theme] || themeColors.city);
    this.speedParticles.setEnabled(false); // 默认关闭，游戏开始时启用

    // 初始化动作反馈效果系统
    this.actionBurstEffect = new ActionBurstEffect(this.scene);
  }

  _buildComposer() {
    this.composer = null;
    this.bloomPass = null;
  }

  _upgradeLoadedAssetQuality(root, { castShadow = false, receiveShadow = true } = {}) {
    const anisotropy = Math.min(16, this.renderer?.capabilities?.getMaxAnisotropy?.() || 4);
    const textureKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
    root?.traverse?.((object) => {
      if (!object.isMesh) return;
      object.castShadow = castShadow;
      object.receiveShadow = receiveShadow;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (!material) return;
        textureKeys.forEach((key) => {
          const texture = material[key];
          if (!texture) return;
          texture.anisotropy = anisotropy;
          texture.magFilter = THREE.LinearFilter;
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.needsUpdate = true;
        });
      });
    });
  }

  _loadRaceCarModel() {
    const mode = normalizeRacingSceneMode(this.racingSceneMode);
    if (this._raceCarLoadPromise && this._raceCarLoadingMode === mode) return this._raceCarLoadPromise;
    const token = ++this._raceCarLoadToken;
    this._raceCarLoadingMode = mode;
    this._raceCarLoadPromise = this._loadRaceCarModelOnce(mode, token);
    return this._raceCarLoadPromise;
  }

  setRacingSceneMode(value = 'basic') {
    const mode = normalizeRacingSceneMode(value);
    const changed = mode !== this.racingSceneMode;
    this.racingSceneMode = mode;
    this.raceCircuitPose = null;
    this.cityCameraWorldPosition = null;
    this.cityCameraWorldFocus = null;
    this.cityCameraCollisionDistance = null;
    if (changed && this.raceCarMode !== mode) {
      this._raceCarLoadToken += 1;
      this._raceCarLoadPromise = null;
      this._raceCarLoadingMode = null;
      this.raceCarAssetSettled = false;
      this.raceCarLoadStatus = 'idle';
      this.glbVehicleRoot?.clear?.();
      this.glbVehicleModel = null;
      this.raceCarMode = null;
      this.carModelExternal = false;
      if (this.fallbackVehicleRoot) this.fallbackVehicleRoot.visible = false;
      if (this.glbVehicleRoot) this.glbVehicleRoot.visible = false;
      this._rebuildRacingRivals();
    }
    this._applyCityTrackVisibility();
    return getRacingSceneProfile(mode);
  }

  isRacingCircuitActive() {
    return this.racingSceneMode === 'hard' && this.raceCircuitReady === true;
  }

  async prepareRacingScene(value = this.racingSceneMode) {
    const profile = this.setRacingSceneMode(value);
    const circuitTask = profile.circuit ? this._loadRaceCircuitModel() : Promise.resolve(false);
    const collisionTask = profile.circuit ? this._loadRaceCircuitCollisionModel() : Promise.resolve(false);
    const legacyTrackTask = profile.circuit
      ? Promise.resolve(false)
      : (this._kenneyRacingLoadPromise || (this._kenneyRacingLoadPromise = this._loadKenneyRacingAssets()));
    const [car, circuit, collision, legacyTrack] = await Promise.allSettled([
      this._loadRaceCarModel(),
      circuitTask,
      collisionTask,
      legacyTrackTask,
    ]);
    this._applyCityTrackVisibility();
    return {
      mode: profile.id,
      car: car.status === 'fulfilled' && car.value === true,
      circuit: circuit.status === 'fulfilled' && circuit.value === true,
      collision: collision.status === 'fulfilled' && collision.value === true,
      legacyTrack: this.cityTrackReady === true || (legacyTrack.status === 'fulfilled' && legacyTrack.value === true),
      carStatus: this.raceCarLoadStatus,
      circuitStatus: this.raceCircuitLoadStatus,
      collisionStatus: this.raceCircuitCollisionStatus,
    };
  }

  async _loadRaceCarModelOnce(mode, token) {
    this.raceCarLoadStatus = 'loading';
    this.raceCarAssetSettled = false;
    if (this.fallbackVehicleRoot) this.fallbackVehicleRoot.visible = false;
    if (this.glbVehicleRoot) this.glbVehicleRoot.visible = false;
    const root = this.assetRoot || 'assets/racing';
    if (this.islandCar) {
      this.carModel = this.islandCar;
      this.carBaseY = 0;
      this.carWheels = [];
      this.carModelExternal = true;
      this.raceCarMode = mode;
      this.raceCarLoadStatus = 'sprite';
      this.raceCarAssetSettled = true;
      return true;
    }
    const candidates = getRacingVehicleCandidates(mode, root);

    for (const url of candidates) {
      try {
        const gltf = await this.gltfLoader.loadAsync(url);
        if (token !== this._raceCarLoadToken || mode !== this.racingSceneMode) return false;
        const model = gltf.scene || gltf.scenes?.[0];
        if (!model) continue;
        let modelMeshCount = 0;
        model.traverse((obj) => { if (obj.isMesh && obj.geometry) modelMeshCount += 1; });
        if (modelMeshCount === 0) {
          this.raceCarLoadStatus = 'invalid-model';
          continue;
        }
        const isEclipse = /eclipse-racecar/i.test(url);
        if (isEclipse) {
          const unwanted = [];
          model.traverse((obj) => { if (/studiofloor/i.test(obj.name || '')) unwanted.push(obj); });
          unwanted.forEach((obj) => obj.parent?.remove(obj));
        }
        prepareLoadedModel(model, { roughness: 0.68, metalness: 0.22, emissiveIntensity: 0.02 });
        this._upgradeLoadedAssetQuality(model, { castShadow: true, receiveShadow: true });
        const kenney = url.includes('/kenney/');
        if (kenney) this._styleKenneyRacecar(model);
        model.rotation.y = getRacingVehicleModelYaw({
          mode,
          isEclipse,
          isKenney: kenney,
          isBlender: url.includes('blender_racecar'),
        });
        fitModelToSize(model, isEclipse ? 2.45 : kenney ? 2.2 : url.includes('blender_racecar') ? 1.9 : 2.45);
        alignModelToRoad(model);
        const alignedBox = new THREE.Box3().setFromObject(model);
        if (alignedBox.isEmpty()) {
          this.raceCarLoadStatus = 'invalid-bounds';
          continue;
        }

        this.glbVehicleRoot.clear();
        this.glbVehicleRoot.add(model);
        this.glbVehicleModel = model;
        this._attachCarEffects(this.vehicleEffectsRoot, { neon: false });
        if (kenney) {
          if (this.carGlow?.material?.color) this.carGlow.material.color.setHex(0x1aa6be);
          if (this.carGlow?.material?.emissive) this.carGlow.material.emissive.setHex(0x0b6d7f);
          if (this.carGlow?.material) this.carGlow.material.emissiveIntensity = 0.24;
          if (this.carUnderGlow?.material?.color) this.carUnderGlow.material.color.setHex(0x10aeb5);
        }

        applyVehicleRepresentation(this, true);
        this.raceCarAssetSettled = true;
        this.raceCarMode = mode;
        this.carBaseY = 0;
        this.carModelExternal = true;
        this._groupExternalCarWheels(model);
        if (mode === 'hard') this._upgradeRacingRivalsFromPlayerModel(model);
        this.carModel = this.glbVehicleRoot;
        this.raceCarLoadStatus = 'loaded';
        if (this.debugSceneEnabled) console.info('[debugScene] racing vehicle loaded', this.getVehicleDebugState());
        return true;
      } catch {
        // 继续尝试下一个候选资源；全部失败时保留程序化降级车辆。
      }
    }
    if (token !== this._raceCarLoadToken || mode !== this.racingSceneMode) return false;
    applyVehicleRepresentation(this, false);
    this.raceCarAssetSettled = true;
    this.raceCarMode = mode;
    this.carBaseY = 0.1;
    this.carModelExternal = false;
    this.carWheels = this.fallbackCarWheels;
    this.raceCarLoadStatus = 'fallback';
    if (this.debugSceneEnabled) console.info('[debugScene] racing vehicle fallback', this.getVehicleDebugState());
    return false;
  }

  _attachCarEffects(car, { neon = true } = {}) {
    const effects = neon
      ? [this.carGlow, this.carUnderGlow, this.speedTrail, this.tailFlame]
      : [this.speedTrail, this.tailFlame];
    for (const effect of effects) {
      if (effect) car.add(effect);
    }
    if (neon && this.carGlow) this.carGlow.position.y = 0.36;
    if (neon && this.carUnderGlow) this.carUnderGlow.position.y = 0.08;
    if (this.tailFlame) this.tailFlame.position.set(0, 0.24, -1.18);
  }

  _applyAvatarTheme() {
    const city = this.theme === 'city';
    const secondHeroActive = this.theme === 'fantasy' && !!this.secondHeroModel;
    if (this.vrmAvatar?.vrm?.scene) this.vrmAvatar.vrm.scene.visible = !city && !secondHeroActive;
    if (this.avatar && (city || secondHeroActive)) this.avatar.visible = false;
    if (this.shadow) this.shadow.visible = !city;
  }

  // ---------------- 环境 ----------------
  _buildLights() {
    this.hemisphereLight = new THREE.HemisphereLight(0xfff0e6, 0x9fc788, 1.05);
    this.scene.add(this.hemisphereLight);
    const dir = new THREE.DirectionalLight(0xfff1dd, 1.2);   // 暖阳主光
    dir.position.set(-5, 8, 4);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.left = -18;
    dir.shadow.camera.right = 18;
    dir.shadow.camera.top = 18;
    dir.shadow.camera.bottom = -18;
    dir.shadow.camera.near = 0.5;
    dir.shadow.camera.far = 55;
    dir.shadow.bias = -0.00035;
    this.scene.add(dir);
    this.scene.add(dir.target);
    const rim = new THREE.DirectionalLight(0xbcd8ff, 0.55);  // 冷色轮廓光
    rim.position.set(5, 4, -4);
    this.scene.add(rim);
    this.keyLight = dir;
    this.rimLight = rim;
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(70, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x6fb0ff) },     // 柔和天蓝
        mid: { value: new THREE.Color(0xcfe4ff) },     // 浅蓝
        bottom: { value: new THREE.Color(0xffe3cf) },  // 暖粉橘地平线
      },
      vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;
        void main(){ float h=normalize(vP).y;
          vec3 c = h>0.0 ? mix(mid,top,smoothstep(0.0,0.7,h)) : mix(mid,bottom,smoothstep(0.0,0.5,-h));
          gl_FragColor=vec4(c,1.0); }`,
    });
    this.skyFallbackMaterial = mat;
    this.skyDome = new THREE.Mesh(geo, mat);
    this.scene.add(this.skyDome);

    const cloudTex = this._cloudTexture();
    this.cloudSprites = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.9, depthWrite: false }));
      const ang = Math.random() * Math.PI * 2;
      const rad = 26 + Math.random() * 16;
      s.position.set(Math.cos(ang) * rad, 9 + Math.random() * 8, -Math.abs(Math.sin(ang)) * rad - 8);
      const sc = 7 + Math.random() * 7;
      s.scale.set(sc, sc * 0.58, 1);
      this.scene.add(s);
      this.cloudSprites.push(s);
    }
  }

  _loadEnvironmentAssets() {
    this.skyNightMaterial = new THREE.MeshBasicMaterial({
      map: this._citySkyTexture(),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this._loadCitySkyAccent();
    this._applySkyTheme();

    new RGBELoader().load(racingArt(this.assetRoot, 'env/sky_night.hdr'), (texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      this.nightEnvironment = texture;
      this._applySkyTheme();
    });
  }

  _applySkyTheme() {
    const city = this.theme === 'city';
    const fantasy = this.theme === 'fantasy';
    if (this.skyFallbackMaterial?.uniforms) {
      const colors = fantasy
        ? { top: 0x233b38, mid: 0x71856c, bottom: 0xc98250 }
        : { top: 0x6fb0ff, mid: 0xcfe4ff, bottom: 0xffe3cf };
      this.skyFallbackMaterial.uniforms.top.value.setHex(colors.top);
      this.skyFallbackMaterial.uniforms.mid.value.setHex(colors.mid);
      this.skyFallbackMaterial.uniforms.bottom.value.setHex(colors.bottom);
    }
    if (this.skyDome && this.skyNightMaterial && this.skyFallbackMaterial) {
      const next = city ? this.skyNightMaterial : this.skyFallbackMaterial;
      if (this.skyDome.material !== next) this.skyDome.material = next;
    }
    if (this.cloudSprites) this.cloudSprites.forEach((s) => { s.visible = !city && !fantasy; });
    if (this.backdrop) this.backdrop.visible = !city && !fantasy;
    if (this.scene) {
      if (city) this.scene.environment = this.nightEnvironment || null;
      else if (fantasy) this.scene.environment = null;
      else this.scene.environment = null;
    }
  }

  _getSecondSkyMaterial() {
    const texture = this._settledValue(this.secondGameAssets?.citySky) || this.secondGameBackdrop;
    if (!texture) return null;
    if (!this.secondSkyMaterial || this.secondSkyMaterial.map !== texture) {
      this.secondSkyMaterial = new THREE.MeshBasicMaterial({
        map: texture,
        color: 0xb6d7ff,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
    }
    return this.secondSkyMaterial;
  }

  _citySkyTexture() {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
    const x = c.getContext('2d');
    const sky = x.createLinearGradient(0, 0, 0, c.height);
    sky.addColorStop(0, '#071225');
    sky.addColorStop(0.42, '#182a46');
    sky.addColorStop(0.72, '#28384a');
    sky.addColorStop(1, '#111820');
    x.fillStyle = sky;
    x.fillRect(0, 0, c.width, c.height);

    const glow = x.createRadialGradient(1260, 310, 20, 1260, 310, 760);
    glow.addColorStop(0, 'rgba(86,158,255,0.26)');
    glow.addColorStop(0.48, 'rgba(111,88,190,0.14)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = glow;
    x.fillRect(0, 0, c.width, c.height);

    x.fillStyle = 'rgba(255,255,255,0.72)';
    for (let i = 0; i < 120; i++) {
      const px = Math.random() * c.width;
      const py = 24 + Math.random() * 360;
      const s = Math.random() < 0.82 ? 1.2 : 2.1;
      x.globalAlpha = 0.22 + Math.random() * 0.62;
      x.fillRect(px, py, s, s);
    }
    x.globalAlpha = 1;

    const drawSkyline = (baseY, alpha, scale, color) => {
      x.fillStyle = color;
      x.globalAlpha = alpha;
      for (let px = 0; px < c.width; px += 28 * scale) {
        const w = (16 + Math.random() * 28) * scale;
        const h = (48 + Math.random() * 150) * scale;
        x.fillRect(px, baseY - h, w, h);
        if (Math.random() > 0.62) x.fillRect(px + w * 0.3, baseY - h - 18 * scale, w * 0.32, 18 * scale);
      }
    };
    drawSkyline(712, 0.28, 1.35, '#0b1420');
    drawSkyline(760, 0.55, 1, '#09111c');

    for (let i = 0; i < 260; i++) {
      const px = Math.random() * c.width;
      const py = 560 + Math.random() * 170;
      const warm = Math.random() > 0.35;
      x.fillStyle = warm ? 'rgba(255,202,112,0.55)' : 'rgba(108,190,255,0.42)';
      x.fillRect(px, py, 2 + Math.random() * 4, 2 + Math.random() * 7);
    }

    const haze = x.createLinearGradient(0, 620, 0, 870);
    haze.addColorStop(0, 'rgba(139,196,255,0.16)');
    haze.addColorStop(0.55, 'rgba(255,186,118,0.10)');
    haze.addColorStop(1, 'rgba(6,10,18,0.42)');
    x.fillStyle = haze;
    x.fillRect(0, 620, c.width, 250);

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    this.citySkyCanvas = c;
    this.citySkyContext = x;
    this.citySkyTexture = t;
    return t;
  }

  _loadCitySkyAccent() {
    if (!this.citySkyCanvas || !this.citySkyContext || !this.citySkyTexture) return;
    const img = new Image();
    img.onload = () => {
      const c = this.citySkyCanvas;
      const x = this.citySkyContext;
      x.save();
      x.globalAlpha = 0.16;
      x.globalCompositeOperation = 'screen';
      x.drawImage(img, 0, img.height * 0.18, img.width, img.height * 0.28, 0, 470, c.width, 240);
      x.restore();
      this.citySkyTexture.needsUpdate = true;
    };
    img.src = racingArt(this.assetRoot, 'textures/sky_city.jpg');
  }

  _cloudTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 160;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 90, 8, 128, 90, 120);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    for (const [cx, cy, r] of [[90, 100, 55], [150, 95, 60], [120, 78, 66], [182, 110, 46], [58, 110, 40]]) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  // 远处起伏山丘背景板（顶部透明露出天空），营造自然纵深
  _buildBackdrop() {
    const tex = this._backdropTexture();
    const geo = new THREE.CylinderGeometry(40, 40, 24, 64, 1, true);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: true });
    const m = new THREE.Mesh(geo, mat);
    m.position.y = 9;
    this.backdrop = m;
    this.scene.add(m);
  }

  _backdropTexture() {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
    const x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height); // 顶部透明，露出天空

    const hills = (baseY, amp, freq, seed, color, alpha) => {
      x.globalAlpha = alpha; x.fillStyle = color;
      x.beginPath(); x.moveTo(0, c.height);
      for (let px = 0; px <= c.width; px += 6) {
        const y = baseY + Math.sin(px * freq + seed) * amp + Math.sin(px * freq * 2.7 + seed) * amp * 0.35;
        x.lineTo(px, y);
      }
      x.lineTo(c.width, c.height); x.closePath(); x.fill();
    };

    // 由远及近：远山偏蓝灰雾感，近山更绿
    hills(250, 34, 0.0035, 1.3, '#bcd6df', 0.6);
    hills(290, 40, 0.0052, 4.1, '#a7d2bd', 0.8);
    hills(330, 52, 0.0072, 2.6, '#7fc488', 0.95);
    hills(380, 60, 0.0098, 5.5, '#5fb06a', 1.0);

    // 近处山丘上点缀小树
    x.globalAlpha = 1;
    for (let i = 0; i < 90; i++) {
      const px = Math.random() * c.width;
      const py = 392 + Math.random() * 70;
      const s = 5 + Math.random() * 7;
      x.fillStyle = '#3f8f4e';
      x.beginPath(); x.arc(px, py, s, 0, Math.PI * 2); x.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  _buildGround() {
    const tex = this._meadowTexture();
    const geo = new THREE.PlaneGeometry(80, 80);
    this.groundMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    this.ground = new THREE.Mesh(geo, this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);

    this.roadTexture = this._roadTexture();
    this.roadMat = new THREE.MeshStandardMaterial({
      color: 0x1f2633,
      map: this.roadTexture,
      roughness: 0.78,
      metalness: 0.18,
      envMapIntensity: 0.65,
    });
    this.road = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 92), this.roadMat);
    this.road.rotation.x = -Math.PI / 2;
    this.road.position.set(0, 0.02, -8);
    this.road.visible = false;
    this.scene.add(this.road);

    const laneMat = new THREE.MeshStandardMaterial({
      color: 0xcfd8dd,
      roughness: 0.52,
      metalness: 0.04,
      emissive: 0x9bb0b8,
      emissiveIntensity: 0.04,
      transparent: true,
      opacity: 0.38,
    });
    this.laneLines = [];
    for (const x of [-1.35, 1.35]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 92), laneMat.clone());
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.031, -8);
      line.visible = false;
      this.scene.add(line);
      this.laneLines.push(line);
    }
    this.centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 92), laneMat.clone());
    this.centerLine.rotation.x = -Math.PI / 2;
    this.centerLine.position.set(0, 0.032, -8);
    this.centerLine.visible = false;
    this.centerLine.material.opacity = 0.0;
    this.scene.add(this.centerLine);

    this.shoulderLeft = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 92), new THREE.MeshStandardMaterial({ color: 0x3f6b3f, map: tex, roughness: 1 }));
    this.shoulderLeft.rotation.x = -Math.PI / 2;
    this.shoulderLeft.position.set(-5.6, 0.016, -8);
    this.shoulderLeft.visible = false;
    this.scene.add(this.shoulderLeft);

    this.shoulderRight = this.shoulderLeft.clone();
    this.shoulderRight.position.x = 5.6;
    this.scene.add(this.shoulderRight);

    this.rumbleL = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 92), new THREE.MeshStandardMaterial({ color: 0xc84a4a, roughness: 0.85, metalness: 0.05 }));
    this.rumbleL.rotation.x = -Math.PI / 2;
    this.rumbleL.position.set(-4.45, 0.034, -8);
    this.rumbleL.visible = false;
    this.scene.add(this.rumbleL);
    this.rumbleR = this.rumbleL.clone();
    this.rumbleR.position.x = 4.45;
    this.scene.add(this.rumbleR);

    const shTex = this._shadowTexture();
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05),
      new THREE.MeshBasicMaterial({ map: shTex, transparent: true, opacity: 0.5, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(0, 0.01, 0);
    this.scene.add(this.shadow);
  }

  // 柔和草甸：中心明亮渐暗 + 草色噪点 + 散落小花
  _meadowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(512, 512, 120, 512, 512, 760);
    g.addColorStop(0, '#a6e08a');
    g.addColorStop(0.55, '#82cf6e');
    g.addColorStop(1, '#5fb35a');
    x.fillStyle = g; x.fillRect(0, 0, 1024, 1024);

    // 草色噪点
    for (let i = 0; i < 9000; i++) {
      const px = Math.random() * 1024, py = Math.random() * 1024;
      x.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(40,110,40,0.12)';
      x.fillRect(px, py, 2, Math.random() < 0.5 ? 2 : 5);
    }
    // 散落小花
    const flowers = ['#fff4b0', '#ffd1e6', '#ffffff', '#cfe0ff'];
    for (let i = 0; i < 220; i++) {
      const px = Math.random() * 1024, py = Math.random() * 1024;
      x.fillStyle = flowers[Math.floor(Math.random() * flowers.length)];
      x.beginPath(); x.arc(px, py, 2.5 + Math.random() * 2.5, 0, Math.PI * 2); x.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  _shadowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  _roadTexture() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
    const x = c.getContext('2d');
    x.fillStyle = '#1f2530';
    x.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 22000; i++) {
      const px = Math.random() * c.width;
      const py = Math.random() * c.height;
      const v = 30 + Math.random() * 45;
      x.fillStyle = `rgba(${v},${v},${v + 10},${0.04 + Math.random() * 0.08})`;
      x.fillRect(px, py, 2 + Math.random() * 4, 1 + Math.random() * 2);
    }
    const grad = x.createLinearGradient(0, 0, c.width, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.12)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    grad.addColorStop(1, 'rgba(255,255,255,0.12)');
    x.fillStyle = grad;
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = 'rgba(222,235,235,0.58)';
    for (let y = 0; y < c.height; y += 140) {
      x.fillRect(495, y + 16, 34, 72);
    }
    for (let y = 0; y < c.height; y += 96) {
      x.fillStyle = 'rgba(222,235,235,0.18)';
      x.fillRect(214, y + 8, 14, 44);
      x.fillRect(796, y + 8, 14, 44);
    }
    x.fillStyle = 'rgba(255,201,112,0.46)';
    for (let y = 0; y < c.height; y += 210) {
      x.fillRect(510, y + 32, 4, 54);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 6);
    t.anisotropy = 8;
    return t;
  }

  _buildCityScenery() {
    const root = new THREE.Group();
    root.visible = false;
    this.citySceneryRoot = root;
    this.roadsideDecor = [];
    this.scene.add(root);

    this.cityTrackRoot = new THREE.Group();
    this.cityTrackRoot.name = 'blender-racing-track';
    this.cityTrackRoot.visible = false;
    this.cityTrackSegments = [];
    this.cityTrackGantries = [];
    this.cityFallbackMeshes = [];
    root.add(this.cityTrackRoot);

    // 赛道：3条车道，带发光边缘线
    const roadWidth = 4.5;
    const roadLength = 120;
    const roadGeo = this._createCityTrackGeometry(roadWidth, roadLength);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e28,
      roughness: 0.85,
      metalness: 0.1,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.y = 0.02;
    root.add(road);
    this.cityRoad = road;
    this.cityFallbackMeshes.push(road);

    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: 0x152435,
      emissive: 0x00aee8,
      emissiveIntensity: 0.42,
      roughness: 0.6,
      metalness: 0.24,
    });
    this.cityTrackEdges = [-1, 1].map((side) => {
      const sideOffset = side * (roadWidth / 2 + 0.14);
      const edge = new THREE.Mesh(
        this._createCityTrackGeometry(0.16, roadLength, 120, sideOffset),
        edgeMaterial.clone(),
      );
      edge.position.y = 0.045;
      edge.userData.trackSideOffset = sideOffset;
      root.add(edge);
      this.cityFallbackMeshes.push(edge);
      return edge;
    });

    this.cityGuardRails = this._buildCityGuardRails(root, roadLength, roadWidth);

    // 车道分隔线（霓虹发光），与道路的上下坡和弯曲中心线同步。
    const laneLineGeo = this._createCityTrackGeometry(0.08, roadLength);
    laneLineGeo.translate(0, 0.012, 0);
    const laneLineMat = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      emissive: 0x00a8ff,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.9
    });

    for (let i = -1; i <= 1; i += 2) {
      const laneLine = new THREE.Mesh(
        this._createCityTrackGeometry(0.08, roadLength, 120, i * 0.75),
        laneLineMat.clone(),
      );
      laneLine.position.set(0, 0.03, 0);
      root.add(laneLine);
      this.cityFallbackMeshes.push(laneLine);
    }

    // ===== 增强城市场景元素 =====
    // 赛博建筑群
    this.cyberBuildings = CityScenery.createCyberCityBuildings(this.scene);

    // 霓虹地面网格
    this.neonFloorGrid = CityScenery.createNeonFloorGrid(this.scene);

    // 全息广告牌
    this.hologramBillboards = CityScenery.createHologramBillboards(this.scene);

    // 速度隧道
    this.speedTunnel = CityScenery.createSpeedTunnel(this.scene);

    // 路边霓虹建筑群
    for (let i = 0; i < 30; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const type = i % 5 === 0 ? 'sign' : i % 3 === 0 ? 'building' : 'light';
      const group = new THREE.Group();

      const baseX = side * (5.5 + Math.random() * 1.5);
      const baseZ = -10 - i * 4;
      group.position.set(baseX, 0, baseZ);

      if (type === 'building') {
        group.add(this._makeNeonBuilding(i));
      } else if (type === 'sign') {
        group.add(this._makeNeonSign(i));
      } else {
        group.add(this._makeStreetLight(i));
      }

      root.add(group);
      this.roadsideDecor.push({ type, group, baseX, baseZ, side, seed: i * 0.73 });
    }
  }

  _buildRacingWeather() {
    const count = 720;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      positions[offset] = ((index * 73) % 241) / 10 - 12;
      positions[offset + 1] = ((index * 47) % 110) / 10 + 0.2;
      positions[offset + 2] = -2 - ((index * 97) % 300) / 10;
      speeds[index] = 11 + (index % 13) * 0.7;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('fallSpeed', new THREE.BufferAttribute(speeds, 1));
    const material = new THREE.PointsMaterial({
      color: 0xa9ddff,
      size: 0.045,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.racingRain = new THREE.Points(geometry, material);
    this.racingRain.name = 'racing-weather-rain';
    this.racingRain.visible = false;
    this.racingRain.frustumCulled = false;
    this.scene.add(this.racingRain);
    this.racingWeatherState = null;
  }

  _buildRacingUnderpass() {
    const root = new THREE.Group();
    root.name = 'racing-underpass-runtime';
    root.visible = false;
    this.racingUnderpassRoot = root;
    this.racingUnderpassModules = [];
    this.scene.add(root);

    this.racingUnderpassRoadTexture = this._roadTexture();
    this.racingUnderpassRoadTexture.repeat.set(1, 7.5);
    const asphalt = new THREE.MeshStandardMaterial({
      color: 0x20252c,
      map: this.racingUnderpassRoadTexture,
      roughness: 0.74,
      metalness: 0.12,
      envMapIntensity: 0.55,
    });
    const concrete = new THREE.MeshStandardMaterial({
      color: 0x34383d,
      roughness: 0.92,
      metalness: 0.04,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x111820,
      roughness: 0.48,
      metalness: 0.62,
    });
    const white = new THREE.MeshStandardMaterial({
      color: 0xe7edf0,
      roughness: 0.5,
      metalness: 0.05,
      emissive: 0xbdd8e5,
      emissiveIntensity: 0.06,
    });
    const redLed = new THREE.MeshStandardMaterial({
      color: 0xff3048,
      emissive: 0xff1838,
      emissiveIntensity: 2.4,
      roughness: 0.32,
      metalness: 0.18,
    });
    const ceilingLight = new THREE.MeshStandardMaterial({
      color: 0xdff6ff,
      emissive: 0xb8e9ff,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 88), asphalt);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.025, -13);
    floor.receiveShadow = true;
    root.add(floor);

    for (const x of [-4.25, 4.25]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 88), white);
      edge.position.set(x, 0.055, -13);
      root.add(edge);
      const walkway = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 88), concrete);
      walkway.position.set(x * 1.08, 0.1, -13);
      root.add(walkway);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.75, 88), concrete);
      wall.position.set(x * 1.14, 2.4, -13);
      wall.receiveShadow = true;
      root.add(wall);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 88), redLed);
      led.position.set(x * 1.085, 1.12, -13);
      root.add(led);
    }

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.36, 88), concrete);
    ceiling.position.set(0, 4.75, -13);
    ceiling.receiveShadow = true;
    root.add(ceiling);

    for (let index = 0; index < 14; index += 1) {
      const module = new THREE.Group();
      module.userData.baseZ = -40 + index * 7;
      for (const x of [-4.62, 4.62]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.65, 0.32), darkMetal);
        rib.position.set(x, 2.35, 0);
        module.add(rib);
      }
      const roofRib = new THREE.Mesh(new THREE.BoxGeometry(9.45, 0.2, 0.32), darkMetal);
      roofRib.position.set(0, 4.55, 0);
      module.add(roofRib);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.07, 0.34), ceilingLight);
      lamp.position.set(0, 4.49, -0.02);
      module.add(lamp);
      root.add(module);
      this.racingUnderpassModules.push(module);
    }

    for (const laneX of [-1.35, 1.35]) {
      for (let index = 0; index < 18; index += 1) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.025, 2.1), white);
        dash.position.set(laneX, 0.062, -39 + index * 4.3);
        root.add(dash);
      }
    }
    this.raceCircuitUnderpassHidden = [];
    this.racingUnderpassActive = false;
  }

  _updateRacingUnderpass(distance = 0) {
    if (!this.racingUnderpassRoot) return;
    const active = this.theme === 'city' && distance >= 110 && distance <= 350;
    const visibilityChanged = active !== this.racingUnderpassActive;
    this.racingUnderpassActive = active;
    this.racingUnderpassRoot.visible = active;
    if (visibilityChanged) {
      for (const object of this.raceCircuitUnderpassHidden || []) {
        object.visible = active ? false : object.userData.racingUnderpassVisible !== false;
      }
    }
    if (!active) return;
    const travel = distance % 7;
    for (const module of this.racingUnderpassModules || []) {
      let z = module.userData.baseZ + travel;
      while (z > 12) z -= 98;
      module.position.z = z;
    }
    if (this.racingUnderpassRoadTexture) {
      this.racingUnderpassRoadTexture.offset.y = -(distance * 0.018) % 1;
    }
  }

  _createRacingContactShadow(name = 'racing-contact-shadow') {
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 2.12),
      new THREE.MeshBasicMaterial({
        color: 0x020307,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      }),
    );
    shadow.name = name;
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 3;
    shadow.castShadow = false;
    shadow.receiveShadow = false;
    return shadow;
  }

  _placeRacingContactShadow(shadow, tyreLowestLocalY = this.carWheelLowestLocalY) {
    if (!shadow) return;
    const tyreLowest = Number.isFinite(tyreLowestLocalY) ? tyreLowestLocalY : -0.03;
    shadow.position.set(0, tyreLowest - RACING_TYRE_CLEARANCE + 0.003, -0.035);
  }

  _buildRacingRivals() {
    const root = new THREE.Group();
    root.name = 'racing-rivals-root';
    root.visible = false;
    this.racingRivalsRoot = root;
    this.racingRivalCars = [];
    this.scene.add(root);
    this._rebuildRacingRivals();
  }

  _createProceduralRacingRivalVisual(spec) {
    const visual = new THREE.Group();
    visual.name = `rival-${spec.id}-low-lod`;
    visual.userData.rivalOwnedGeometries = [];
    const rememberGeometry = (geometry) => {
      visual.userData.rivalOwnedGeometries.push(geometry);
      return geometry;
    };
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: spec.paint,
      metalness: 0.62,
      roughness: 0.3,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x10131a, metalness: 0.48, roughness: 0.42 });
    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0x17273a,
      metalness: 0.35,
      roughness: 0.14,
    });
    const lightMaterial = new THREE.MeshStandardMaterial({
      color: spec.accent,
      emissive: spec.accent,
      emissiveIntensity: 1.1,
    });
    const tailMaterial = new THREE.MeshStandardMaterial({
      color: 0xff3048,
      emissive: 0xff1028,
      emissiveIntensity: 1.4,
    });
    visual.userData.rivalOwnedMaterials = [bodyMaterial, darkMaterial, glassMaterial, lightMaterial, tailMaterial];

    const body = new THREE.Mesh(rememberGeometry(new THREE.BoxGeometry(1.05, 0.3, 1.65)), bodyMaterial);
    body.position.y = 0.34;
    visual.add(body);
    const nose = new THREE.Mesh(rememberGeometry(new THREE.BoxGeometry(0.78, 0.18, 0.72)), bodyMaterial);
    nose.position.set(0, 0.32, -1.02);
    visual.add(nose);
    const cockpit = new THREE.Mesh(rememberGeometry(new THREE.BoxGeometry(0.66, 0.3, 0.7)), glassMaterial);
    cockpit.position.set(0, 0.58, 0.08);
    visual.add(cockpit);
    const wing = new THREE.Mesh(rememberGeometry(new THREE.BoxGeometry(1.22, 0.08, 0.22)), darkMaterial);
    wing.position.set(0, 0.66, 0.9);
    visual.add(wing);
    const tireGeometry = rememberGeometry(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 12));
    for (const [x, z] of [[-0.58, -0.62], [0.58, -0.62], [-0.58, 0.64], [0.58, 0.64]]) {
      const tire = new THREE.Mesh(tireGeometry, darkMaterial);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(x, 0.22, z);
      visual.add(tire);
    }
    const lampGeometry = rememberGeometry(new THREE.BoxGeometry(0.17, 0.08, 0.03));
    for (const x of [-0.3, 0.3]) {
      const lamp = new THREE.Mesh(lampGeometry, lightMaterial);
      lamp.position.set(x, 0.39, -1.39);
      visual.add(lamp);
    }
    const tailGeometry = rememberGeometry(new THREE.BoxGeometry(0.22, 0.07, 0.035));
    for (const x of [-0.32, 0.32]) {
      const tail = new THREE.Mesh(tailGeometry, tailMaterial);
      tail.position.set(x, 0.4, 0.84);
      visual.add(tail);
    }
    const diffuser = new THREE.Mesh(rememberGeometry(new THREE.BoxGeometry(0.86, 0.12, 0.12)), darkMaterial);
    diffuser.position.set(0, 0.19, 0.9);
    visual.add(diffuser);
    visual.scale.setScalar(0.88);
    visual.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = true;
    });
    return visual;
  }

  _createHighDetailRacingRivalVisual(sourceModel, spec) {
    if (!sourceModel) return null;
    const visual = sourceModel.clone(true);
    visual.name = `rival-${spec.id}-player-model`;
    const materialVariants = new Map();
    const ownedMaterials = new Set();
    const recolorMaterial = (sourceMaterial, meshName) => {
      if (!sourceMaterial) return sourceMaterial;
      const role = classifyRacingRivalMaterial({
        materialName: sourceMaterial.name,
        meshName,
        color: sourceMaterial.color,
      });
      let variants = materialVariants.get(sourceMaterial);
      if (!variants) {
        variants = new Map();
        materialVariants.set(sourceMaterial, variants);
      }
      if (variants.has(role)) return variants.get(role);
      const material = sourceMaterial.clone();
      if (role === 'paint' && material.color) material.color.setHex(spec.paint);
      if (role === 'trim' && material.color) material.color.setHex(spec.trim);
      if (role !== 'preserve') {
        if ('metalness' in material) material.metalness = Math.max(0.72, material.metalness ?? 0);
        if ('roughness' in material) material.roughness = Math.min(0.2, material.roughness ?? 0.2);
        if ('clearcoat' in material) material.clearcoat = Math.max(0.9, material.clearcoat ?? 0);
        if ('clearcoatRoughness' in material) material.clearcoatRoughness = Math.min(0.13, material.clearcoatRoughness ?? 0.13);
      }
      material.name = `${sourceMaterial.name || 'Vehicle Material'} · ${spec.id}`;
      material.userData = { ...material.userData, rivalId: spec.id, rivalPaintRole: role };
      material.needsUpdate = true;
      variants.set(role, material);
      ownedMaterials.add(material);
      return material;
    };

    const wheels = [];
    const frontWheels = [];
    visual.traverse((object) => {
      if (object.isMesh) {
        object.material = Array.isArray(object.material)
          ? object.material.map((material) => recolorMaterial(material, object.name))
          : recolorMaterial(object.material, object.name);
        object.castShadow = false;
        object.receiveShadow = true;
      }
      if (typeof object.userData?.frontWheel === 'boolean') {
        wheels.push(object);
        if (object.userData.frontWheel) frontWheels.push(object);
      }
    });
    visual.userData.rivalOwnedMaterials = [...ownedMaterials];
    visual.userData.rivalWheels = wheels;
    visual.userData.rivalFrontWheels = frontWheels;
    return visual;
  }

  _disposeRacingRivalCar(car) {
    for (const visual of [car?.userData?.highVisual, car?.userData?.lowVisual]) {
      for (const material of visual?.userData?.rivalOwnedMaterials || []) material?.dispose?.();
      for (const geometry of visual?.userData?.rivalOwnedGeometries || []) geometry?.dispose?.();
    }
    car?.userData?.contactShadow?.geometry?.dispose?.();
    car?.userData?.contactShadow?.material?.dispose?.();
    car?.removeFromParent?.();
  }

  _rebuildRacingRivals(sourceModel = null) {
    if (!this.racingRivalsRoot) return;
    for (const car of this.racingRivalCars || []) this._disposeRacingRivalCar(car);
    this.racingRivalCars = [];

    for (const spec of RACING_RIVAL_PALETTES) {
      const car = new THREE.Group();
      car.name = `rival-${spec.id}`;
      // Yaw must be applied before local pitch/roll. With Three.js' default
      // XYZ order, bank and grade are rotated onto the wrong axes in bends,
      // which makes tyres visibly float or cut through the road.
      car.rotation.order = RACING_VEHICLE_EULER_ORDER;
      car.userData.rivalId = spec.id;
      car.userData.palette = spec.label;
      car.userData.wheelSpin = 0;
      const lowVisual = makeIslandCar ? makeIslandCar(spec) : this._createProceduralRacingRivalVisual(spec);
      const highVisual = makeIslandCar ? null : this._createHighDetailRacingRivalVisual(sourceModel, spec);
      lowVisual.visible = !highVisual;
      car.add(lowVisual);
      if (highVisual) car.add(highVisual);
      const contactShadow = this._createRacingContactShadow(`rival-${spec.id}-contact-shadow`);
      contactShadow.material.opacity = 0.24;
      this._placeRacingContactShadow(contactShadow, this.carWheelLowestLocalY);
      car.add(contactShadow);
      car.userData.lowVisual = lowVisual;
      car.userData.highVisual = highVisual;
      car.userData.contactShadow = contactShadow;
      car.userData.noseAlongNegativeZ = !highVisual;
      this.racingRivalsRoot.add(car);
      this.racingRivalCars.push(car);
    }
  }

  _upgradeRacingRivalsFromPlayerModel(sourceModel) {
    if (!sourceModel || !this.racingRivalsRoot) return;
    this._rebuildRacingRivals(sourceModel);
    this._updateRacingRivals(this.cityState || {});
  }

  async _loadRaceCircuitModel() {
    if (this._raceCircuitLoadPromise) return this._raceCircuitLoadPromise;
    this.raceCircuitLoadStatus = 'loading';
    this._raceCircuitLoadPromise = (async () => {
      try {
        const gltf = await this.gltfLoader.loadAsync(`${this.assetRoot}/circuit/eclipse-circuit-v5.glb`);
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) throw new Error('Eclipse Circuit GLB 中没有场景');
        root.name = 'eclipse-circuit-v5-runtime';
        root.visible = false;
        root.rotation.order = 'YXZ';
        this.racingMarkingStats = applyRacingMarkingPolicy(root);
        this._createCleanRacingStartGrid(root);
        this.raceCircuitRoadMaterials = [];
        const materialSet = new Set();
        root.traverse((obj) => {
          if (/racecar_eclipse_07/i.test(obj.name || '')) obj.visible = false;
          if (!obj.isMesh) return;
          obj.castShadow = false;
          obj.receiveShadow = true;
          const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          materials.forEach((material) => {
            if (!material || materialSet.has(material)) return;
            materialSet.add(material);
            const name = `${material.name || ''} ${obj.name || ''}`.toLowerCase();
            if (/asphalt|track|curb|road|concrete|runoff/.test(name)) {
              material.userData.dryRoughness = Number.isFinite(material.roughness) ? material.roughness : 0.72;
              material.userData.dryMetalness = Number.isFinite(material.metalness) ? material.metalness : 0.08;
              this.raceCircuitRoadMaterials.push(material);
            }
          });
        });
        this._upgradeLoadedAssetQuality(root, { castShadow: false, receiveShadow: true });
        this._installRacingSafetySystem(root);
        this.raceCircuitRoot = root;
        if (this.racingRivalsRoot) root.add(this.racingRivalsRoot);
        this.scene.add(root);
        this.raceCircuitReady = true;
        this.raceCircuitLoadStatus = 'loaded';
        this._applyCityTrackVisibility();
        return true;
      } catch (error) {
        this.raceCircuitLoadStatus = 'fallback';
        if (this.debugSceneEnabled) console.warn('[debugScene] V5 circuit fallback', error);
        return false;
      }
    })();
    return this._raceCircuitLoadPromise;
  }

  _loadRacingPbrTexture(url, {
    color = false,
    repeatX = 1,
    repeatY = 1,
    rotation = 0,
  } = {}) {
    const texture = this.textureLoader.load(url);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.center.set(0.5, 0.5);
    texture.rotation = rotation;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
    if (color) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  _createTracksideRibbon({
    name,
    sideSign,
    lateralOffset,
    profiles,
    material,
    sampleSpacing = 2,
    uvMeters = 2,
  }) {
    const segmentCount = Math.ceil(RACING_TRACK_LENGTH / sampleSpacing);
    const positions = [];
    const uvs = [];
    const indices = [];
    const profileCount = profiles.length;
    for (let segment = 0; segment <= segmentCount; segment += 1) {
      const distance = Math.min(segment * sampleSpacing, RACING_TRACK_LENGTH);
      const pose = sampleRacingTrack(distance);
      const horizontalLength = Math.max(0.0001, Math.hypot(pose.tangent.x, pose.tangent.z));
      const side = {
        x: -pose.tangent.z / horizontalLength,
        z: pose.tangent.x / horizontalLength,
      };
      for (let profileIndex = 0; profileIndex < profileCount; profileIndex += 1) {
        const profile = profiles[profileIndex];
        const lane = sideSign * (lateralOffset - (profile.inset || 0));
        positions.push(
          pose.position.x + side.x * lane,
          pose.position.y - Math.tan(pose.bankRadians) * lane + profile.height,
          pose.position.z + side.z * lane,
        );
        uvs.push(distance / uvMeters, profileIndex / Math.max(1, profileCount - 1));
      }
    }
    for (let segment = 0; segment < segmentCount; segment += 1) {
      const start = segment * profileCount;
      const next = (segment + 1) * profileCount;
      for (let profile = 0; profile < profileCount - 1; profile += 1) {
        const a = start + profile;
        const b = next + profile;
        const c = next + profile + 1;
        const d = start + profile + 1;
        if (sideSign > 0) indices.push(a, b, d, b, c, d);
        else indices.push(a, d, b, b, d, c);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  }

  _createDebrisFenceTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, 96, 96);
    context.strokeStyle = 'rgba(214,222,226,0.78)';
    context.lineWidth = 1.2;
    for (let offset = -96; offset <= 192; offset += 24) {
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset + 96, 96);
      context.stroke();
      context.beginPath();
      context.moveTo(offset, 96);
      context.lineTo(offset + 96, 0);
      context.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
    return texture;
  }

  _installRacingSafetySystem(circuitRoot) {
    if (!circuitRoot || this.racingSafetySystemRoot) return null;
    const root = new THREE.Group();
    root.name = 'runtime-fia-safety-system';
    const pbrRoot = 'assets/pbr/polyhaven/corrugated_iron_03';
    const steelMap = this._loadRacingPbrTexture(
      `${pbrRoot}/corrugated_iron_03_diff_1k.jpg`,
      { color: true, repeatX: 0.5, repeatY: 1.6, rotation: Math.PI / 2 },
    );
    const steelNormal = this._loadRacingPbrTexture(
      `${pbrRoot}/corrugated_iron_03_nor_gl_1k.jpg`,
      { repeatX: 0.5, repeatY: 1.6, rotation: Math.PI / 2 },
    );
    const steelRoughness = this._loadRacingPbrTexture(
      `${pbrRoot}/corrugated_iron_03_rough_1k.jpg`,
      { repeatX: 0.5, repeatY: 1.6, rotation: Math.PI / 2 },
    );
    const steelMaterial = new THREE.MeshStandardMaterial({
      name: 'Runtime Galvanized W-Beam PBR',
      color: 0xb9c3c7,
      map: steelMap,
      normalMap: steelNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: steelRoughness,
      roughness: 0.48,
      metalness: 0.82,
      envMapIntensity: 0.82,
      side: THREE.DoubleSide,
    });
    const postMaterial = new THREE.MeshStandardMaterial({
      name: 'Runtime Guardrail Posts',
      color: 0x87949a,
      roughness: 0.46,
      metalness: 0.86,
      envMapIntensity: 0.75,
    });
    const concreteRoot = 'assets/pbr/polyhaven/concrete';
    const concreteMaterial = new THREE.MeshStandardMaterial({
      name: 'Runtime Safety Barrier Concrete PBR',
      color: 0x9aa0a2,
      map: this._loadRacingPbrTexture(
        `${concreteRoot}/concrete_diff_2k.jpg`,
        { color: true, repeatX: 14, repeatY: 1.2 },
      ),
      normalMap: this._loadRacingPbrTexture(
        `${concreteRoot}/concrete_nor_gl_2k.jpg`,
        { repeatX: 14, repeatY: 1.2 },
      ),
      roughnessMap: this._loadRacingPbrTexture(
        `${concreteRoot}/concrete_rough_2k.jpg`,
        { repeatX: 14, repeatY: 1.2 },
      ),
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.44,
    });
    const beamProfiles = [
      { height: 0.31, inset: 0.015 },
      { height: 0.39, inset: 0.115 },
      { height: 0.50, inset: -0.025 },
      { height: 0.62, inset: 0.12 },
      { height: 0.74, inset: -0.018 },
      { height: 0.805, inset: 0.02 },
    ];
    for (const sideSign of [-1, 1]) {
      root.add(this._createTracksideRibbon({
        name: `RuntimeWBeam_${sideSign < 0 ? 'Left' : 'Right'}`,
        sideSign,
        lateralOffset: 8.18,
        profiles: beamProfiles,
        material: steelMaterial,
        sampleSpacing: 1.75,
        uvMeters: 2,
      }));
    }

    const postSpacing = 1.905;
    const perSide = Math.ceil(RACING_TRACK_LENGTH / postSpacing);
    const postGeometry = new THREE.BoxGeometry(0.16, 1.2, 0.24);
    const boltGeometry = new THREE.SphereGeometry(0.055, 8, 6);
    const posts = new THREE.InstancedMesh(postGeometry, postMaterial, perSide * 2);
    posts.name = 'RuntimeWBeam_Posts_1905mm';
    const bolts = new THREE.InstancedMesh(boltGeometry, postMaterial, perSide * 2);
    bolts.name = 'RuntimeWBeam_Bolts';
    const transform = new THREE.Object3D();
    let instance = 0;
    for (const sideSign of [-1, 1]) {
      for (let index = 0; index < perSide; index += 1) {
        const distance = index * postSpacing;
        const pose = sampleRacingTrack(distance);
        const horizontalLength = Math.max(0.0001, Math.hypot(pose.tangent.x, pose.tangent.z));
        const sideX = -pose.tangent.z / horizontalLength;
        const sideZ = pose.tangent.x / horizontalLength;
        const lane = sideSign * 8.42;
        const groundY = pose.position.y - Math.tan(pose.bankRadians) * lane;
        transform.position.set(
          pose.position.x + sideX * lane,
          groundY + 0.58,
          pose.position.z + sideZ * lane,
        );
        transform.rotation.set(0, pose.heading, pose.bankRadians);
        transform.updateMatrix();
        posts.setMatrixAt(instance, transform.matrix);
        const boltLane = sideSign * 8.12;
        transform.position.set(
          pose.position.x + sideX * boltLane,
          pose.position.y - Math.tan(pose.bankRadians) * boltLane + 0.58,
          pose.position.z + sideZ * boltLane,
        );
        transform.scale.set(1, 1, 0.55);
        transform.updateMatrix();
        bolts.setMatrixAt(instance, transform.matrix);
        transform.scale.set(1, 1, 1);
        instance += 1;
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    bolts.instanceMatrix.needsUpdate = true;
    root.add(posts, bolts);

    const fenceTexture = this._createDebrisFenceTexture();
    const fenceMaterial = new THREE.MeshStandardMaterial({
      name: 'Runtime FIA Debris Fence',
      color: 0x4b555b,
      alphaMap: fenceTexture,
      transparent: true,
      alphaTest: 0.28,
      opacity: 0.62,
      depthWrite: false,
      roughness: 0.5,
      metalness: 0.76,
      side: THREE.DoubleSide,
    });
    const fenceProfiles = [
      { height: 0.94, inset: 0 },
      { height: 2.64, inset: 0 },
    ];
    for (const sideSign of [-1, 1]) {
      root.add(this._createTracksideRibbon({
        name: `RuntimeDebrisFence_${sideSign < 0 ? 'Left' : 'Right'}`,
        sideSign,
        lateralOffset: 8.58,
        profiles: fenceProfiles,
        material: fenceMaterial,
        sampleSpacing: 2.5,
        uvMeters: 1.6,
      }));
    }

    const fencePostSpacing = 7.62;
    const fencePerSide = Math.ceil(RACING_TRACK_LENGTH / fencePostSpacing);
    const fencePostGeometry = new THREE.CylinderGeometry(0.055, 0.075, 2.82, 8);
    const fencePosts = new THREE.InstancedMesh(
      fencePostGeometry,
      postMaterial,
      fencePerSide * 2,
    );
    fencePosts.name = 'RuntimeDebrisFence_Posts';
    instance = 0;
    for (const sideSign of [-1, 1]) {
      for (let index = 0; index < fencePerSide; index += 1) {
        const distance = index * fencePostSpacing;
        const pose = sampleRacingTrack(distance);
        const horizontalLength = Math.max(0.0001, Math.hypot(pose.tangent.x, pose.tangent.z));
        const sideX = -pose.tangent.z / horizontalLength;
        const sideZ = pose.tangent.x / horizontalLength;
        const lane = sideSign * 8.62;
        transform.position.set(
          pose.position.x + sideX * lane,
          pose.position.y - Math.tan(pose.bankRadians) * lane + 1.39,
          pose.position.z + sideZ * lane,
        );
        transform.rotation.set(0, pose.heading, pose.bankRadians);
        transform.updateMatrix();
        fencePosts.setMatrixAt(instance, transform.matrix);
        instance += 1;
      }
    }
    fencePosts.instanceMatrix.needsUpdate = true;
    root.add(fencePosts);

    circuitRoot.traverse((object) => {
      const name = object.name || '';
      if (/^FenceRail(Lower|Upper)_/i.test(name) || /^FencePost_/i.test(name)) {
        object.visible = false;
      }
      if (object.isMesh && /^SafetyBarrier_(Left|Right)$/i.test(name)) {
        object.material = concreteMaterial;
        object.receiveShadow = true;
      }
    });
    circuitRoot.add(root);
    this.racingSafetySystemRoot = root;
    this.racingSafetyStats = {
      wBeamTopHeight: 0.805,
      postSpacing,
      postCount: perSide * 2,
      debrisFenceHeight: 2.64,
      debrisFencePostCount: fencePerSide * 2,
    };
    return root;
  }

  _createCleanRacingStartGrid(circuitRoot) {
    if (!circuitRoot) return null;
    const root = new THREE.Group();
    root.name = 'runtime-start-grid-clean';
    const material = new THREE.MeshStandardMaterial({
      name: 'Runtime Start Grid White',
      color: 0xe9edf0,
      roughness: 0.74,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const sideGeometry = new THREE.BoxGeometry(0.12, 0.024, 5);
    const endGeometry = new THREE.BoxGeometry(2.12, 0.024, 0.12);

    for (const slot of RACING_START_GRID) {
      // Starting boxes belong behind the start/finish stripe in the direction
      // of travel. Placing them after distance zero crosses the pit-exit merge.
      const trackDistance = RACING_TRACK_LENGTH - slot.distanceBehindFinish;
      const transform = getRacingVehicleTransform(trackDistance, slot.lateralOffset);
      const box = new THREE.Group();
      box.name = `RuntimeStartGrid_${slot.id}`;
      box.position.set(
        transform.position.x,
        transform.position.y + 0.092,
        transform.position.z,
      );
      box.rotation.set(0, transform.heading, transform.bankRadians);
      for (const side of [-1, 1]) {
        const line = new THREE.Mesh(sideGeometry, material);
        line.name = `RuntimeStartGrid_${slot.id}_Side_${side}`;
        line.position.x = side * 1.06;
        line.receiveShadow = true;
        box.add(line);
      }
      for (const end of [-1, 1]) {
        const line = new THREE.Mesh(endGeometry, material);
        line.name = `RuntimeStartGrid_${slot.id}_End_${end}`;
        line.position.z = end * 2.5;
        line.receiveShadow = true;
        box.add(line);
      }
      root.add(box);
    }
    circuitRoot.add(root);
    this.racingStartGridRoot = root;
    return root;
  }

  async _loadRaceCircuitCollisionModel() {
    if (this._raceCircuitCollisionLoadPromise) return this._raceCircuitCollisionLoadPromise;
    this.raceCircuitCollisionStatus = 'loading';
    this._raceCircuitCollisionLoadPromise = (async () => {
      try {
        const gltf = await this.gltfLoader.loadAsync(`${this.assetRoot}/circuit/eclipse-circuit-v5-collision.glb`);
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) throw new Error('Eclipse Circuit collision GLB has no scene');
        root.name = 'eclipse-circuit-v5-collision-runtime';
        root.rotation.order = 'YXZ';
        root.visible = false;
        const hiddenMaterial = new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          colorWrite: false,
          side: THREE.DoubleSide,
        });
        root.traverse((object) => {
          if (!object.isMesh) return;
          object.material = hiddenMaterial;
          object.castShadow = false;
          object.receiveShadow = false;
        });
        this.raceCircuitCollisionRoot = root;
        this.scene.add(root);
        this.raceCircuitCollisionReady = true;
        this.raceCircuitCollisionStatus = 'loaded';
        this._applyCityTrackVisibility();
        return true;
      } catch (error) {
        this.raceCircuitCollisionStatus = 'fallback';
        if (this.debugSceneEnabled) console.warn('[debugScene] circuit collision fallback', error);
        return false;
      }
    })();
    return this._raceCircuitCollisionLoadPromise;
  }

  setRacingWeather(state = null) {
    if (!state || this.theme !== 'city') return;
    this.racingWeatherState = { ...state };
    if (this.scene.fog) {
      this.scene.fog.color.setHex(state.fogColor);
      this.scene.fog.near = state.fogNear;
      this.scene.fog.far = state.fogFar;
    }
    if (this.renderer) this.renderer.toneMappingExposure = state.exposure;
    if (this.keyLight) this.keyLight.intensity = state.keyLight;
    if (this.hemisphereLight) this.hemisphereLight.intensity = state.hemiLight;
    if (this.rimLight) this.rimLight.intensity = 0.58 + state.wetness * 0.32;
    if (this.racingRain) {
      this.racingRain.visible = state.rain > 0.12;
      this.racingRain.material.opacity = Math.min(0.68, state.rain * 0.55);
      this.racingRain.material.size = 0.018 + state.rain * 0.025;
    }
    for (const material of this.raceCircuitRoadMaterials || []) {
      const dryRoughness = material.userData.dryRoughness ?? 0.72;
      const dryMetalness = material.userData.dryMetalness ?? 0.08;
      material.roughness = THREE.MathUtils.lerp(dryRoughness, 0.2, state.wetness);
      material.metalness = THREE.MathUtils.lerp(dryMetalness, Math.min(0.34, dryMetalness + 0.2), state.wetness);
      material.envMapIntensity = 0.18 + state.wetness * 0.72;
      material.needsUpdate = true;
    }
    if (this.skyNightMaterial?.color) {
      const shade = THREE.MathUtils.lerp(1, 0.48, state.cloud);
      this.skyNightMaterial.color.setRGB(shade * 0.86, shade * 0.94, shade);
    }
  }

  _updateRacingWeather(dt = 1 / 60) {
    if (!this.racingRain?.visible) return;
    const positions = this.racingRain.geometry.attributes.position.array;
    const speeds = this.racingRain.geometry.attributes.fallSpeed.array;
    const intensity = this.racingWeatherState?.rain || 0;
    for (let index = 0; index < speeds.length; index += 1) {
      const offset = index * 3;
      positions[offset] -= dt * (1.6 + intensity * 3.2);
      positions[offset + 1] -= dt * speeds[index] * (0.55 + intensity * 0.75);
      if (positions[offset + 1] < -0.2) {
        positions[offset + 1] += 11.2;
        positions[offset] += ((index % 7) - 3) * 0.09;
      }
      if (positions[offset] < -12) positions[offset] += 24;
    }
    this.racingRain.geometry.attributes.position.needsUpdate = true;
  }

  _cityTrackPoint(distance) {
    const d = Math.max(0, distance);
    return {
      x: Math.sin(d * 0.045) * 1.35 + Math.sin(d * 0.018) * 0.75,
      y: Math.sin(d * 0.032) * 0.55 + Math.sin(d * 0.012) * 0.28,
      z: -d,
    };
  }

  _createCityTrackGeometry(width, length, segments = 120, lateralOffset = 0) {
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let index = 0; index <= segments; index += 1) {
      const distance = length * index / segments;
      const point = this._cityTrackPoint(distance);
      const next = this._cityTrackPoint(Math.min(length, distance + 0.2));
      const tangentX = next.x - point.x;
      const tangentZ = next.z - point.z;
      const tangentLength = Math.max(0.001, Math.hypot(tangentX, tangentZ));
      const sideX = -tangentZ / tangentLength;
      const sideZ = tangentX / tangentLength;
      for (const side of [-0.5, 0.5]) {
        const offset = lateralOffset + width * side;
        positions.push(point.x + sideX * offset, point.y, point.z + sideZ * offset);
        uvs.push(side + 0.5, distance / 8);
      }
      if (index < segments) {
        const offset = index * 2;
        indices.push(offset, offset + 2, offset + 1, offset + 1, offset + 2, offset + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  _buildCityGuardRails(root, length, roadWidth) {
    const rails = [];
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x8ca4b8,
      emissive: 0x113b55,
      emissiveIntensity: 0.18,
      roughness: 0.38,
      metalness: 0.72,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x263849, roughness: 0.55, metalness: 0.62 });
    for (const side of [-1, 1]) {
      for (let distance = 2; distance < length; distance += 3) {
        const point = this._cityTrackPoint(distance);
        const next = this._cityTrackPoint(distance + 0.2);
        const tx = next.x - point.x; const tz = next.z - point.z;
        const magnitude = Math.max(0.001, Math.hypot(tx, tz));
        const sx = -tz / magnitude; const sz = tx / magnitude;
        const offset = side * (roadWidth / 2 + 0.5);
        const group = new THREE.Group();
        group.position.set(point.x + sx * offset, point.y + 0.3, point.z + sz * offset);
        group.rotation.y = Math.atan2(tx, tz);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), postMat);
        post.position.y = -0.03;
        group.add(post);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 3.15), railMat);
        rail.position.set(-side * 0.02, 0.17, -1.45);
        group.add(rail);
        root.add(group);
        rails.push(group);
      }
    }
    return rails;
  }

  _buildSecondGame() {
    const root = new THREE.Group();
    root.visible = false;
    this.scene.add(root);

    const base = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0x071124, roughness: 0.98, metalness: 0 }));
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.01;
    root.add(base);

    this.posterBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), new THREE.MeshBasicMaterial({ color: 0x07152f, transparent: true, opacity: 0.96, side: THREE.DoubleSide }));
    this.posterBackdrop.position.set(0, 3.6, -7.5);
    root.add(this.posterBackdrop);

    this.posterSkylines = [];
    const skylineSpecs = [
      { mesh: 'skyline1', x: -4.7, y: 0, z: -6.4, s: 0.95 },
      { mesh: 'skyline2', x: 4.6, y: 0, z: -6.2, s: 0.92 },
      { mesh: 'skyline3', x: 0.0, y: 0, z: -9.6, s: 1.18 },
    ];
    skylineSpecs.forEach((spec) => {
      const placeholder = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x111c35, emissive: 0x0d1d38, emissiveIntensity: 0.12, roughness: 0.95 }));
      placeholder.position.set(spec.x, 0.2, spec.z);
      placeholder.scale.set(spec.s * 1.6, spec.s * 3.5, spec.s * 1.6);
      root.add(placeholder);
      this.posterSkylines.push(placeholder);
    });

    const portalRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.1, 16, 128), new THREE.MeshStandardMaterial({ color: 0x6ed6ff, emissive: 0x3ab8ff, emissiveIntensity: 0.72, roughness: 0.22, metalness: 0.32, transparent: true, opacity: 0.44 }));
    portalRing.rotation.x = Math.PI / 2;
    portalRing.position.set(0, 1.6, -5.35);
    portalRing.scale.setScalar(0.48);
    root.add(portalRing);
    this.secondPortalRing = portalRing;

    this.secondGameRibbons = [];
    for (let i = 0; i < 6; i++) {
      const ribbon = new THREE.Mesh(new THREE.TorusGeometry(1.15 + i * 0.17, 0.02 + i * 0.002, 8, 96), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x8fe4ff : 0x6aa6ff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
      ribbon.rotation.x = Math.PI / 2;
      ribbon.position.set(0, 1.28 + i * 0.04, -0.8 - i * 0.12);
      root.add(ribbon);
      this.secondGameRibbons.push(ribbon);
    }

    this.secondGameLights = [];
    for (let i = 0; i < 10; i++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), new THREE.MeshStandardMaterial({ color: 0x9be7ff, emissive: 0x64d6ff, emissiveIntensity: 1.9, transparent: true, opacity: 0.98 }));
      orb.position.set(Math.sin(i) * 1.8, 1.0 + (i % 3) * 0.22, -1.1 - i * 0.22);
      root.add(orb);
      this.secondGameLights.push(orb);
    }

    this.secondHeroHalo = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.12, 16, 96), new THREE.MeshStandardMaterial({ color: 0xaadfff, emissive: 0x4ecbff, emissiveIntensity: 0.72, transparent: true, opacity: 0.36 }));
    this.secondHeroHalo.rotation.x = Math.PI / 2;
    this.secondHeroHalo.position.set(0, 1.1, 0);
    this.secondHeroHalo.scale.setScalar(0.48);
    root.add(this.secondHeroHalo);

    const route = new THREE.Group();
    const routeMaterial = new THREE.MeshBasicMaterial({ color: 0x35d9ff, transparent: true, opacity: 0.72, depthWrite: false });
    for (let i = 0; i < 9; i++) {
      const marker = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.34), routeMaterial.clone());
      marker.rotation.x = -Math.PI / 2;
      marker.position.set(0, 0.045, -0.65 - i * 0.58);
      marker.material.opacity = 0.72 - i * 0.035;
      route.add(marker);
    }
    const finish = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: 0x72ffb2, transparent: true, opacity: 0.9 }));
    finish.rotation.x = Math.PI / 2;
    finish.position.set(0, 0.08, -5.45);
    route.add(finish);
    root.add(route);
    this.secondRouteGuide = route;

    const hero = new THREE.Group();
    const heroBodyMat = new THREE.MeshStandardMaterial({ color: 0x3aa9ff, emissive: 0x073c78, emissiveIntensity: 0.35, roughness: 0.55 });
    const heroAccentMat = new THREE.MeshBasicMaterial({ color: 0xbff5ff });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.48, 4, 10), heroBodyMat);
    torso.position.y = 0.72;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), heroAccentMat);
    head.position.y = 1.25;
    hero.add(torso, head);
    [-1, 1].forEach((side) => {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 3, 8), heroAccentMat);
      arm.position.set(side * 0.31, 0.78, 0);
      arm.rotation.z = side * -0.18;
      hero.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.42, 3, 8), heroBodyMat);
      leg.position.set(side * 0.12, 0.25, 0);
      hero.add(leg);
    });
    hero.position.set(0, 0.04, -0.05);
    root.add(hero);
    this.secondFallbackHero = hero;

    const poseMat = new THREE.MeshBasicMaterial({ color: 0xaaf3ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
    const boneMat = new THREE.MeshBasicMaterial({ color: 0x6ed6ff, transparent: true, opacity: 0.46, blending: THREE.AdditiveBlending, depthWrite: false });
    this.secondPoseOverlay = new THREE.Group();
    this.secondPoseOverlay.visible = false;
    this.secondPosePoints = {};
    for (const idx of JOINTS) {
      const isWrist = idx === LM.LEFT_WRIST || idx === LM.RIGHT_WRIST;
      const point = new THREE.Mesh(new THREE.SphereGeometry(isWrist ? 0.065 : 0.044, 14, 14), poseMat.clone());
      point.visible = false;
      this.secondPoseOverlay.add(point);
      this.secondPosePoints[idx] = point;
    }
    this.secondPoseBones = SECOND_POSE_BONES.map(() => {
      const bone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), boneMat.clone());
      bone.visible = false;
      this.secondPoseOverlay.add(bone);
      return bone;
    });
    root.add(this.secondPoseOverlay);

    this.secondGameRootGroup = root;
    this.secondGameCore = { root, base, stage: this.secondStage, backdrop: this.posterBackdrop, skylines: this.posterSkylines, portalRing: this.secondPortalRing, ribbons: this.secondGameRibbons, lights: this.secondGameLights, halo: this.secondHeroHalo, poseOverlay: this.secondPoseOverlay };
  }

  _makeNeonBuilding(seed) {
    const g = new THREE.Group();
    const height = 3 + (seed % 4) * 1.5;
    const width = 0.8 + (seed % 3) * 0.4;

    // 建筑主体
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0x0f1520,
      roughness: 0.9,
      metalness: 0.1
    });
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), buildingMat);
    building.position.y = height / 2;
    g.add(building);

    // 霓虹窗户
    const neonColors = [0xff00ff, 0x00ffff, 0xff0099, 0x00ff99];
    const windowColor = neonColors[seed % neonColors.length];
    const windowCount = Math.floor(height / 0.5);

    for (let i = 0; i < windowCount; i++) {
      const window = new THREE.Mesh(
        new THREE.PlaneGeometry(width * 0.7, 0.3),
        new THREE.MeshStandardMaterial({
          color: windowColor,
          emissive: windowColor,
          emissiveIntensity: 0.6 + Math.random() * 0.4,
          transparent: true,
          opacity: 0.8
        })
      );
      window.position.set(0, 0.5 + i * 0.5, width / 2 + 0.01);
      g.add(window);
    }

    return g;
  }

  _makeNeonSign(seed) {
    const g = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x2a2e38,
      roughness: 0.7,
      metalness: 0.3
    });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.5, 8), postMat);
    post.position.y = 0.75;
    g.add(post);

    // 霓虹广告牌
    const signColors = [0xff0080, 0x00ffff, 0xffff00, 0xff6600];
    const signColor = signColors[seed % signColors.length];
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.6, 0.1),
      new THREE.MeshStandardMaterial({
        color: signColor,
        emissive: signColor,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.85
      })
    );
    board.position.y = 1.8;
    g.add(board);

    // 额外的霓虹边框
    const borderGeo = new THREE.TorusGeometry(0.3, 0.02, 8, 16);
    const border = new THREE.Mesh(
      borderGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 1.2
      })
    );
    border.position.set(0, 1.8, 0.06);
    g.add(border);

    return g;
  }

  _makeStreetLight(seed) {
    const g = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x3a3e48,
      roughness: 0.6,
      metalness: 0.4
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2, 8), poleMat);
    pole.position.y = 1;
    g.add(pole);

    // 霓虹灯光
    const lightColor = seed % 2 === 0 ? 0x00ffff : 0xff00ff;
    const light = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 12, 12),
      new THREE.MeshStandardMaterial({
        color: lightColor,
        emissive: lightColor,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.9
      })
    );
    light.position.y = 2.1;
    g.add(light);

    return g;
  }

  _makeRoadsideTreeFallback() {
    return this._makeStreetLight(Math.random() * 100);
  }

  _makeRoadsideSignFallback() {
    return this._makeNeonSign(Math.random() * 100);
  }

  async _loadSecondGameAssets() {
    const root = this.secondGameAssetRoot;
    const runnerPath = TEMPLE_RUNNER_ASSETS.character.primary.path;
    const miloPath = 'assets/mirror_lake/characters/milo-spark/milo-spark.glb';
    const heroPath = `${root}/characters/hero.glb`;
    const heroAltPath = `${root}/characters/hero_alt.glb`;
    const corridorPath = `${root}/scene/corridor_wide.glb`;
    const platformPath = `${root}/scene/platform.glb`;
    const gatePath = `${root}/scene/gate.glb`;
    const gateLaserPath = `${root}/scene/gate_lasers.glb`;
    const stairsPath = `${root}/scene/stairs.glb`;
    const skylineA = `${root}/scene/skyscraper_a.glb`;
    const skylineC = `${root}/scene/skyscraper_c.glb`;
    const skylineWide = `${root}/scene/building_silhouette_wide.glb`;
    const envPath = `${root}/env/sky_night.hdr`;
    const skyRef = `${root}/env/sky_city.jpg`;

    const [runner, milo, hero, heroAlt, corridor, platform, gate, gateLasers, stairs, sky, citySky, skyline1, skyline2, skyline3, glow, magic, light, trace, spark, portal1, portal2] = await Promise.allSettled([
      this._loadAnimatedAsset(runnerPath, TEMPLE_RUNNER_ASSETS.character.primary.targetSize, { roughness: 0.78, metalness: 0.02, emissiveIntensity: 0 }),
      this._loadAnimatedAsset(miloPath, 1.496, { roughness: 0.82, metalness: 0.02, emissiveIntensity: 0 }),
      this._loadAnimatedAsset(heroPath, 1.24, { roughness: 0.78, metalness: 0.04, emissiveIntensity: 0.03 }),
      this._loadAnimatedAsset(heroAltPath, 1.22, { roughness: 0.78, metalness: 0.04, emissiveIntensity: 0.03 }),
      this._loadPropAsset(corridorPath, 10, { roughness: 0.9, metalness: 0.18, emissiveIntensity: 0.03 }),
      this._loadPropAsset(platformPath, 7, { roughness: 0.88, metalness: 0.12, emissiveIntensity: 0.03 }),
      this._loadPropAsset(gatePath, 4.2, { roughness: 0.58, metalness: 0.28, emissiveIntensity: 0.28 }),
      this._loadPropAsset(gateLaserPath, 4.2, { roughness: 0.5, metalness: 0.28, emissiveIntensity: 0.45 }),
      this._loadPropAsset(stairsPath, 4.8, { roughness: 0.82, metalness: 0.18, emissiveIntensity: 0.06 }),
      this._loadEnvironmentTexture(envPath, skyRef),
      this._loadTextureAsset(skyRef, { repeat: false }),
      this._loadPropAsset(skylineA, 6, { roughness: 0.95, metalness: 0.08, emissiveIntensity: 0.02 }),
      this._loadPropAsset(skylineC, 6, { roughness: 0.95, metalness: 0.08, emissiveIntensity: 0.02 }),
      this._loadPropAsset(skylineWide, 8, { roughness: 0.95, metalness: 0.08, emissiveIntensity: 0.02 }),
      this._loadTextureAsset(`${root}/effects/glow_circle.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/particle_magic.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/particle_light.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/trail_trace.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/spark.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/portal_rings_1.png`, { repeat: false }),
      this._loadTextureAsset(`${root}/effects/portal_rings_2.png`, { repeat: false }),
    ]);

    this.secondGameAssets = { runner, milo, hero, heroAlt, corridor, platform, gate, gateLasers, stairs, sky, citySky, skyline1, skyline2, skyline3 };
    this.secondGameTextures = { glow, magic, light, trace, spark, portal1, portal2 };
    this.secondGame.envReady = sky.status === 'fulfilled';
    this.secondGame.heroReady = runner.status === 'fulfilled' || milo.status === 'fulfilled' || hero.status === 'fulfilled' || heroAlt.status === 'fulfilled';
    this.secondGame.propsReady = corridor.status === 'fulfilled' || platform.status === 'fulfilled' || gate.status === 'fulfilled';
    this.secondGame.texturesReady = [glow, magic, light, trace, spark, portal1].some((t) => t.status === 'fulfilled');
    this._applySecondGameAssets();
  }

  async _loadEnvironmentTexture(hdrPath, fallbackSkyRef) {
    try {
      const hdr = await new RGBELoader().loadAsync(hdrPath);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.secondGameEnvironment = hdr;
      return hdr;
    } catch {
      return new Promise((resolve, reject) => {
        this.textureLoader.load(fallbackSkyRef, (texture) => {
          texture.colorSpace = THREE.SRGBColorSpace;
          this.secondGameBackdrop = texture;
          resolve(texture);
        }, undefined, reject);
      });
    }
  }

  _applySecondGameAssets() {
    const active = this.theme === 'fantasy';
    if (this.secondGameAssets && !this.secondGame.sceneApplied) this._installSecondGameModels();
    if (this.fantasyRoot) this.fantasyRoot.visible = active && !this.secondGame.sceneApplied;
    this._applyMirrorLakeCompanionVisibility(active);
    this._applySkyTheme();
  }

  _applyMirrorLakeCompanionVisibility(active) {
    if (!this.secondGameRootGroup) return;
    this.secondGameRootGroup.visible = active;

    const rootKeep = new Set([
      this.secondGameModelLayer,
      this.secondHeroHalo,
      this.secondPoseOverlay,
      this.secondFallbackHero,
    ].filter(Boolean));
    this.secondGameRootGroup.children.forEach((object) => {
      object.visible = active && rootKeep.has(object);
    });

    if (this.secondGameModelLayer) {
      const modelKeep = new Set([this.secondHeroModel, this.secondHeroGroundGlow].filter(Boolean));
      this.secondGameModelLayer.children.forEach((object) => {
        object.visible = active && modelKeep.has(object);
      });
    }
    if (this.secondHeroModel) this.secondHeroModel.visible = active;
    if (this.secondHeroGroundGlow) {
      this.secondHeroGroundGlow.visible = active;
      this.secondHeroGroundGlow.material.color.setHex(0xf0ad45);
      this.secondHeroGroundGlow.material.opacity = 0.16;
      this.secondHeroGroundGlow.scale.set(1.65, 1.2, 1);
    }
    if (this.secondHeroHalo) this.secondHeroHalo.visible = false;
    if (this.secondPoseOverlay) this.secondPoseOverlay.visible = false;
    if (this.secondFallbackHero) this.secondFallbackHero.visible = active && !this.secondHeroModel;
  }

  _settledValue(result) {
    return result?.status === 'fulfilled' ? result.value : null;
  }

  _textureValue(name) {
    return this._settledValue(this.secondGameTextures?.[name]);
  }

  _tintModel(root, { color, emissive, emissiveIntensity = 0.08, opacity = 1, envMapIntensity = 0.25 } = {}) {
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        if (color && mat.color) mat.color.lerp(new THREE.Color(color), 0.55);
        if (emissive && mat.emissive) mat.emissive.setHex(emissive);
        if ('emissiveIntensity' in mat) mat.emissiveIntensity = emissiveIntensity;
        if ('envMapIntensity' in mat) mat.envMapIntensity = envMapIntensity;
        if (opacity < 1) {
          mat.transparent = true;
          mat.opacity = opacity;
          mat.depthWrite = false;
        }
      });
    });
  }

  _cloneModelInstance(asset) {
    const clone = asset.clone(true);
    clone.traverse((obj) => {
      if (!obj.isMesh) return;
      if (obj.geometry) obj.geometry = obj.geometry.clone();
      if (obj.material) obj.material = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : obj.material.clone();
    });
    return clone;
  }

  _installSecondGameModels() {
    if (!this.secondGameRootGroup || !this.secondGameAssets || this.secondGame.sceneApplied) return;
    const root = this.secondGameRootGroup;
    const models = new THREE.Group();
    models.name = 'second-game-asset-layer';
    root.add(models);
    this.secondGameModelLayer = models;

    const platform = this._settledValue(this.secondGameAssets.platform);
    if (platform) {
      platform.position.set(0, 0.025, 0.25);
      platform.scale.multiplyScalar(1.18);
      this._tintModel(platform, { color: 0x1e2b44, emissive: 0x061b2f, emissiveIntensity: 0.08, envMapIntensity: 0.42 });
      models.add(platform);
    }

    const corridor = this._settledValue(this.secondGameAssets.corridor);
    if (corridor) {
      corridor.position.set(0, 0.03, -6.25);
      corridor.scale.multiplyScalar(0.68);
      this._tintModel(corridor, { color: 0x263855, emissive: 0x0a2644, emissiveIntensity: 0.12, envMapIntensity: 0.48 });
      models.add(corridor);
    }

    const gate = this._settledValue(this.secondGameAssets.gate);
    if (gate) {
      gate.position.set(0, 0.03, -5.85);
      gate.scale.multiplyScalar(0.36);
      this._tintModel(gate, { color: 0x5e86a8, emissive: 0x0a79bd, emissiveIntensity: 0.32, envMapIntensity: 0.55 });
      models.add(gate);
      this.secondGateAsset = gate;
    }

    const gateLasers = this._settledValue(this.secondGameAssets.gateLasers);
    if (gateLasers) {
      gateLasers.position.set(0, 0.03, -5.84);
      gateLasers.scale.multiplyScalar(0.36);
      this._tintModel(gateLasers, { color: 0x78dfff, emissive: 0x38c8ff, emissiveIntensity: 0.16, opacity: 0.24, envMapIntensity: 0.42 });
      models.add(gateLasers);
      this.secondGateLaserAsset = gateLasers;
    }

    const stairs = this._settledValue(this.secondGameAssets.stairs);
    if (stairs) {
      stairs.position.set(0, 0.02, -3.05);
      stairs.rotation.y = Math.PI;
      stairs.scale.multiplyScalar(0.16);
      this._tintModel(stairs, { color: 0x2f415c, emissive: 0x082341, emissiveIntensity: 0.12, envMapIntensity: 0.46 });
      models.add(stairs);
      this.secondStairsAsset = stairs;
    }

    const citySky = this._settledValue(this.secondGameAssets.citySky);
    if (citySky && this.posterBackdrop?.material) {
      this.posterBackdrop.material.map = citySky;
      this.posterBackdrop.material.color.setHex(0xffffff);
      this.posterBackdrop.material.opacity = 0.32;
      this.posterBackdrop.material.needsUpdate = true;
    }

    this.secondSkylineModels = [];
    const skylineItems = [
      { asset: this._settledValue(this.secondGameAssets.skyline1), x: -5.2, z: -7.4, s: 0.92 },
      { asset: this._settledValue(this.secondGameAssets.skyline2), x: 5.1, z: -7.7, s: 0.86 },
      { asset: this._settledValue(this.secondGameAssets.skyline3), x: 0, z: -9.7, s: 1.25 },
    ];
    skylineItems.forEach((item, i) => {
      if (!item.asset) return;
      const m = item.asset;
      m.position.set(item.x, 0.02, item.z);
      m.rotation.y = i === 1 ? -0.18 : i === 0 ? 0.18 : 0;
      m.scale.multiplyScalar(item.s);
      this._tintModel(m, { color: 0x0b1428, emissive: 0x07264b, emissiveIntensity: 0.16, opacity: 0.72, envMapIntensity: 0.2 });
      models.add(m);
      this.secondSkylineModels.push(m);
    });
    if (this.secondSkylineModels.length && this.posterSkylines) this.posterSkylines.forEach((o) => { o.visible = false; });

    const runnerAsset = this._settledValue(this.secondGameAssets.runner);
    const miloAsset = this._settledValue(this.secondGameAssets.milo);
    const heroAsset = runnerAsset || chooseFantasyHeroAsset({
      milo: miloAsset,
      hero: this._settledValue(this.secondGameAssets.hero),
      heroAlt: this._settledValue(this.secondGameAssets.heroAlt),
    });
    if (heroAsset?.root) {
      const hero = heroAsset.root;
      this.secondHeroIsRunner = heroAsset === runnerAsset;
      this.secondHeroIsMilo = heroAsset === miloAsset;
      hero.name = this.secondHeroIsRunner ? 'temple-runner-player' : this.secondHeroIsMilo ? 'milo-spark-player' : 'second-game-local-hero';
      hero.userData.characterId = this.secondHeroIsRunner ? 'temple-runner' : this.secondHeroIsMilo ? 'milo-spark' : 'fallback-hero';
      if (this.secondHeroIsMilo) {
        hero.traverse((object) => {
          if (object.isMesh && isCollisionProxyName(object.name)) {
            object.visible = false;
            object.userData.collisionProxy = true;
          }
        });
      }
      hero.position.set(0, 0.035, -0.1);
      hero.rotation.y = Math.PI;
      if (this.secondHeroIsMilo) {
        this._tintModel(hero, { emissiveIntensity: 0, envMapIntensity: 0.48 });
      } else if (!this.secondHeroIsRunner) {
        this._tintModel(hero, { color: 0xdce8ff, emissive: 0x1a4b7a, emissiveIntensity: 0.05, envMapIntensity: 0.55 });
      }
      models.add(hero);
      this.secondHeroModel = hero;
      this.secondHeroMotionTime = 0;
      this.runnerLaneMotion = { position: 0, velocity: 0 };
      this._indexMiloRig(hero);
      if (this.secondFallbackHero) this.secondFallbackHero.visible = false;
      this.secondHeroMixer = new THREE.AnimationMixer(hero);
      this.secondHeroActions = {};
      if (this.secondHeroIsRunner) {
        const primaryClip = stripTempleRunnerRootMotion(heroAsset.animations?.[0]);
        if (primaryClip) {
          this.secondHeroRunClip = primaryClip;
          const runAction = this.secondHeroMixer.clipAction(primaryClip);
          this.secondHeroActions.run = runAction;
          this.secondHeroActions.idle = runAction;
        }
      } else {
        for (const clip of heroAsset.animations || []) {
          this.secondHeroActions[clip.name] = this.secondHeroMixer.clipAction(clip);
        }
      }
      this._playSecondHeroAction('idle');
      if (this.secondHeroIsRunner) this._loadRunnerAnimationClips();
    }

    const glow = this._textureValue('glow');
    if (glow) {
      const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x78dcff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
      aura.position.set(0, 0.05, 0.12);
      aura.scale.set(2.6, 2.6, 1);
      aura.rotation.z = 0.2;
      models.add(aura);
      this.secondHeroGroundGlow = aura;
    }

    const portal = this._textureValue('portal1') || this._textureValue('magic');
    if (portal) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: portal, color: 0x8fe7ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.position.set(0, 1.36, -5.62);
      sprite.scale.set(1.2, 1.65, 1);
      models.add(sprite);
      this.secondPortalSprite = sprite;
    }

    this.secondGame.sceneApplied = true;
    this._applyAvatarTheme();
  }

  _playSecondHeroAction(name) {
    if (!this.secondHeroActions) return;
    const key = String(name || '').toLowerCase();
    const fuzzy = Object.entries(this.secondHeroActions).find(([clipName]) => clipName.toLowerCase().includes(key))?.[1];
    const next = this.secondHeroActions[name] || fuzzy || this.secondHeroActions.idle || Object.values(this.secondHeroActions)[0];
    if (!next) return;
    const playback = getTempleRunnerActionPlayback(name);
    next.setLoop?.(playback.loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, playback.loopOnce ? 1 : Infinity);
    next.clampWhenFinished = playback.clampWhenFinished;
    next.enabled = true;
    next.timeScale = playback.timeScale;
    if (this.secondHeroCurrentAction === next) return;
    next.reset().fadeIn(playback.fadeSeconds).play();
    if (this.secondHeroCurrentAction) this.secondHeroCurrentAction.fadeOut(playback.fadeSeconds);
    this.secondHeroCurrentAction = next;
  }

  async _loadRunnerAnimationClips() {
    if (!this.secondHeroIsRunner || !this.secondHeroMixer || this.secondHeroAnimationLoadPromise) {
      return this.secondHeroAnimationLoadPromise;
    }
    this.secondHeroAnimationLoadPromise = (async () => {
      for (const asset of TEMPLE_RUNNER_ASSETS.character.animations) {
        try {
          const gltf = await this.gltfLoader.loadAsync(asset.path);
          const sourceClip = gltf.animations?.[0];
          const clip = asset.state === 'slide'
            ? createTempleRunnerSlideClip(THREE, sourceClip)
            : stripTempleRunnerRootMotion(sourceClip);
          if (clip && !this.secondHeroActions[asset.state]) {
            this.secondHeroActions[asset.state] = this.secondHeroMixer.clipAction(clip);
          }
          this._disposeAnimatedSource(gltf.scene || gltf.scenes?.[0]);
        } catch (error) {
          console.warn(`[Scene3D] Runner ${asset.state} animation unavailable; using run fallback.`, error);
        }
      }
    })();
    return this.secondHeroAnimationLoadPromise;
  }

  _disposeAnimatedSource(root) {
    root?.traverse?.((object) => {
      if (!object.isMesh) return;
      object.geometry?.dispose?.();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => {
        if (!item) return;
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((key) => item[key]?.dispose?.());
        item.dispose?.();
      });
    });
  }

  _indexMiloRig(root) {
    this.miloRig = {};
    this.miloRigReady = false;
    if (!this.secondHeroIsMilo || !root) return;
    root.traverse((object) => {
      if (!object.isBone || !object.name) return;
      const canonicalName = canonicalMiloBoneName(object.name);
      this.miloRig[canonicalName] = {
        bone: object,
        baseQuaternion: object.quaternion.clone(),
      };
    });
    this.miloRigReady = ['root', 'hips', 'spine', 'chest', 'head'].every((name) => this.miloRig[name]);
    this._miloPoseEuler = new THREE.Euler();
    this._miloPoseQuaternion = new THREE.Quaternion();
    this.miloPoseState = getMiloRunnerPose({ speed: 0 }, 0, 0);
    this.miloLaneMotion = { position: root.position.x || 0, velocity: 0 };
    this.miloVisualSlide = 0;
    this.miloLandingImpulse = 0;
    this.miloLastJumpY = 0;
  }

  _applyMiloRunnerPose(runner, dt, laneLean = 0) {
    if (!this.secondHeroIsMilo || !this.miloRigReady) return null;
    const delta = THREE.MathUtils.clamp(Number(dt) || 0, 0, 0.1);
    this.secondHeroMotionTime = (this.secondHeroMotionTime || 0) + delta;
    const jumpY = Math.max(0, Number(runner?.jumpY) || 0);
    if (this.miloLastJumpY > 0.045 && jumpY <= 0.005) this.miloLandingImpulse = 1;
    else this.miloLandingImpulse *= Math.exp(-11 * delta);
    this.miloLastJumpY = jumpY;
    const targetPose = getMiloRunnerPose({
      ...runner,
      landing: this.miloLandingImpulse,
    }, this.secondHeroMotionTime, laneLean);
    const pose = smoothMiloRunnerPose(this.miloPoseState, targetPose, delta, 16);
    this.miloPoseState = pose;
    Object.entries(pose.bones).forEach(([name, rotation]) => {
      const rigBone = this.miloRig[name];
      if (!rigBone) return;
      this._miloPoseEuler.set(rotation[0], rotation[1], rotation[2], 'XYZ');
      this._miloPoseQuaternion.setFromEuler(this._miloPoseEuler);
      rigBone.bone.quaternion.copy(rigBone.baseQuaternion).multiply(this._miloPoseQuaternion);
    });
    return pose;
  }

  _hideSecondPoseOverlay() {
    if (this.secondPoseOverlay) this.secondPoseOverlay.visible = false;
    if (this.secondPosePoints) Object.values(this.secondPosePoints).forEach((p) => { p.visible = false; });
    if (this.secondPoseBones) this.secondPoseBones.forEach((b) => { b.visible = false; });
  }

  _updateSecondPoseOverlay(pos, rootVec) {
    if (!this.secondPoseOverlay || !this.secondPosePoints || !this.secondPoseBones) return;
    const active = this.theme === 'fantasy';
    this.secondPoseOverlay.visible = active;
    const worldPos = {};
    for (const idx of JOINTS) {
      const p = this.secondPosePoints[idx];
      if (!p) continue;
      if (pos[idx]) {
        worldPos[idx] = pos[idx].clone().add(rootVec);
        p.position.copy(worldPos[idx]);
        p.visible = true;
        const isWrist = idx === LM.LEFT_WRIST || idx === LM.RIGHT_WRIST;
        const glow = isWrist ? 2.4 : 1.7;
        p.scale.setScalar(glow);
      } else {
        p.visible = false;
      }
    }
    SECOND_POSE_BONES.forEach(([a, b], i) => {
      const bone = this.secondPoseBones[i];
      if (worldPos[a] && worldPos[b]) {
        this._orientBone(bone, worldPos[a], worldPos[b], 0.026);
        bone.material.opacity = 0.82;
        bone.scale.x = 0.026;
        bone.scale.z = 0.026;
      } else bone.visible = false;
    });
  }

  _updateSecondGameHero(world, root, dt = 1 / 60) {
    const active = this.theme === 'fantasy';
    const rx = root ? root.x : 0;
    const ry = root ? root.y : 0;
    if (this.avatar) this.avatar.visible = false;
    if (this.vrmAvatar?.vrm?.scene) this.vrmAvatar.vrm.scene.visible = false;

    const runner = this.fantasyRunnerState;
    const runnerLaneX = [-1.45, 0, 1.45];
    const runnerTargetX = runner ? runnerLaneX[Math.max(0, Math.min(2, runner.lane ?? 1))] : 0;
    const usesRunnerRootMotion = this.secondHeroIsMilo || this.secondHeroIsRunner;
    if (runner && usesRunnerRootMotion) {
      this.runnerLaneMotion = advanceCriticallyDampedSpring(
        this.runnerLaneMotion,
        runnerTargetX,
        dt,
        10.5,
      );
    }
    const heroX = runner
      ? (usesRunnerRootMotion
        ? this.runnerLaneMotion.position
        : THREE.MathUtils.lerp(this.secondHeroModel?.position.x || 0, runnerTargetX, 0.22))
      : THREE.MathUtils.clamp(rx * 0.42, -0.36, 0.36);
    const runnerRenderState = runner ? getTempleRunnerRenderState(runner) : { action: 'run', slideBlend: 0 };
    const slideTarget = runnerRenderState.slideBlend;
    const slideAlpha = 1 - Math.exp(-11 * THREE.MathUtils.clamp(Number(dt) || 0, 0, 0.1));
    this.miloVisualSlide = THREE.MathUtils.lerp(this.miloVisualSlide || 0, slideTarget, slideAlpha);
    const laneVelocity = usesRunnerRootMotion ? (this.runnerLaneMotion?.velocity || 0) : 0;
    const rootMotion = getMiloRunnerRootMotion(runner || {}, laneVelocity);
    const heroY = runner
      ? (usesRunnerRootMotion
        ? rootMotion.height
        : 0.04 + THREE.MathUtils.clamp(
          (runner.jumpY || 0) * 0.72 - (runner.slide || 0) * 0.19,
          -0.16,
          1.05,
        ))
      : 0.04 + THREE.MathUtils.clamp(ry * 0.08, -0.03, 0.05);
    if (this.secondHeroModel) {
      this.secondHeroModel.visible = active;
      this.secondHeroModel.position.set(heroX, heroY, -0.12);
      if (this.secondHeroMixer) this.secondHeroMixer.update(dt);
      if (runner) {
        const sliding = (runner.slide || 0) > 0.05;
        const stumble = (runner.stumble || 0) > 0.02;
        const laneLean = usesRunnerRootMotion
          ? rootMotion.lean
          : THREE.MathUtils.clamp((runnerTargetX - heroX) * -0.18, -0.18, 0.18);
        const miloPose = this._applyMiloRunnerPose(runner, dt, laneLean);
        if (this.secondHeroIsMilo) {
          this.secondHeroModel.scale.set(1, miloPose?.squashY || 1, 1 + this.miloVisualSlide * 0.085);
          this.secondHeroModel.position.y += miloPose?.bob || 0;
        } else if (this.secondHeroIsRunner) {
          this.secondHeroModel.scale.set(1, 1, 1);
        } else {
          this.secondHeroModel.scale.set(1.08, sliding ? 0.84 : 1.36, sliding ? 1.24 : 1.18);
        }
        const stumbleLean = stumble ? Math.sin(performance.now() * 0.028) * 0.12 : 0;
        const modelLean = (laneLean + stumbleLean) * (this.secondHeroIsMilo ? 0.46 : 1);
        const rotationAlpha = 1 - Math.exp(-12 * THREE.MathUtils.clamp(Number(dt) || 0, 0, 0.1));
        this.secondHeroModel.rotation.z = THREE.MathUtils.lerp(this.secondHeroModel.rotation.z, modelLean, rotationAlpha);
        const yawOffset = usesRunnerRootMotion ? rootMotion.yaw : 0;
        const currentYawOffset = Number.isFinite(this.secondHeroModel.rotation.y)
          ? this.secondHeroModel.rotation.y - Math.PI : 0;
        this.secondHeroModel.rotation.y = Math.PI
          + THREE.MathUtils.lerp(currentYawOffset, yawOffset, rotationAlpha);
        const slideTilt = this.secondHeroIsRunner ? 0 : this.miloVisualSlide * 0.105;
        this.secondHeroModel.rotation.x = THREE.MathUtils.lerp(
          this.secondHeroModel.rotation.x,
          -0.018 - slideTilt,
          rotationAlpha,
        );
      } else {
        const miloPose = this._applyMiloRunnerPose({ speed: 0 }, dt, 0);
        this.secondHeroModel.scale.setScalar(this.secondHeroIsMilo ? (miloPose?.squashY || 1) : this.secondHeroIsRunner ? 1 : 1.05);
        this.secondHeroModel.rotation.z = THREE.MathUtils.lerp(this.secondHeroModel.rotation.z, 0, slideAlpha);
        this.secondHeroModel.rotation.y = Math.PI + THREE.MathUtils.lerp(
          this.secondHeroModel.rotation.y - Math.PI,
          0,
          slideAlpha,
        );
        this.secondHeroModel.rotation.x = THREE.MathUtils.lerp(this.secondHeroModel.rotation.x, 0, slideAlpha);
      }
      if (this.shadow) {
        this.shadow.position.set(heroX, 0.012, -0.1);
        const shadowScale = runner && usesRunnerRootMotion ? rootMotion.shadowScale : 1;
        this.shadow.scale.set(shadowScale, shadowScale, 1);
        if (this.shadow.material) this.shadow.material.opacity = runner && usesRunnerRootMotion
          ? rootMotion.shadowOpacity : 0.3;
      }
      if (this.secondHeroHalo) this.secondHeroHalo.position.set(heroX, 1.0 + heroY, -0.1);
      if (this.secondHeroGroundGlow) this.secondHeroGroundGlow.position.set(heroX, 0.055, -0.08);
      if (runner) {
        const actionState = runnerRenderState.action;
        this._playSecondHeroAction(actionState);
        this._hideSecondPoseOverlay();
        this.wristL = this.wristR = null;
        this.bodyPoints = [];
        this.secondHeroOverlayHint = '';
        return !!world;
      }
      if (!world) {
        this._playSecondHeroAction('idle');
        this._hideSecondPoseOverlay();
        this.wristL = this.wristR = null;
        this.bodyPoints = [];
        this.secondHeroOverlayHint = '扫描中';
        return false;
      }
    }

    const rootVec = new THREE.Vector3(heroX, heroY, 0);
    const pos = {};
    const get = (idx) => {
      const p = world[idx];
      return (!p || p.visibility < VIS) ? null : w2s(p);
    };
    for (const idx of JOINTS) pos[idx] = get(idx);
    const nose = get(LM.NOSE);
    const ls = pos[LM.LEFT_SHOULDER], rs = pos[LM.RIGHT_SHOULDER];
    const lh = pos[LM.LEFT_HIP], rh = pos[LM.RIGHT_HIP];
    const lw = pos[LM.LEFT_WRIST], rw = pos[LM.RIGHT_WRIST];
    const shoulderMid = (ls && rs) ? new THREE.Vector3().addVectors(ls, rs).multiplyScalar(0.5) : null;
    const hipMid = (lh && rh) ? new THREE.Vector3().addVectors(lh, rh).multiplyScalar(0.5) : null;
    const shoulderW = (ls && rs) ? ls.distanceTo(rs) : 0.38;
    const toWorld = (p) => (p ? p.clone().add(rootVec) : null);

    this.wristL = toWorld(lw);
    this.wristR = toWorld(rw);
    this.bodyPoints = [nose, ls, rs, shoulderMid, hipMid, lh, rh].filter(Boolean).map(toWorld);
    if (hipMid && this.shadow) {
      const p = toWorld(hipMid);
      this.shadow.position.set(p.x, 0.012, p.z);
    }

    const handsHigh = lw && rw && ls && rs && lw.y > ls.y + 0.14 && rw.y > rs.y + 0.14;
    const armsWide = lw && rw && shoulderW > 0 && lw.distanceTo(rw) > shoulderW * 2.25;
    const lateralSpeed = Math.abs((this.secondHeroLastActionX ?? rx) - rx) / Math.max(dt, 1 / 60);
    this.secondHeroLastActionX = rx;
    if (handsHigh) this._playSecondHeroAction('jump');
    else if (armsWide) this._playSecondHeroAction('interact');
    else if (lateralSpeed > 0.9) this._playSecondHeroAction('sprint');
    else if (lateralSpeed > 0.22) this._playSecondHeroAction('walk');
    else this._playSecondHeroAction('idle');

    this._updateSecondPoseOverlay(pos, rootVec);
    this.secondHeroOverlayHint = '扫描骨架已锁定';
    return true;
  }

  async _loadKenneyRacingAssets() {
    const root = `${this.assetRoot}/models/kenney`;
    const [road, fence, light, grandstand, flag, overhead, barrier] = await Promise.allSettled([
      this._loadRawAsset(`${root}/road_straight_long.glb`, { roughness: 0.76, metalness: 0.04, emissiveIntensity: 0 }),
      this._loadRawAsset(`${root}/fence_straight.glb`, { roughness: 0.7, metalness: 0.18, emissiveIntensity: 0.04 }),
      this._loadRawAsset(`${root}/light_post.glb`, { roughness: 0.52, metalness: 0.25, emissiveIntensity: 0.12 }),
      this._loadRawAsset(`${root}/grandstand.glb`, { roughness: 0.82, metalness: 0.08, emissiveIntensity: 0.02 }),
      this._loadRawAsset(`${root}/checkered_flag.glb`, { roughness: 0.68, metalness: 0.08, emissiveIntensity: 0.03 }),
      this._loadRawAsset(`${root}/overhead_lights.glb`, { roughness: 0.5, metalness: 0.22, emissiveIntensity: 0.12 }),
      this._loadRawAsset(`${root}/barrier_red.glb`, { roughness: 0.72, metalness: 0.08, emissiveIntensity: 0.03 }),
    ]);
    if (road.status !== 'fulfilled') return;
    this.kenneyRacingAssets = { road, fence, light, grandstand, flag, overhead, barrier };
    this._installKenneyRacingAssets();
  }

  _settledAsset(name) {
    return this._settledValue(this.kenneyRacingAssets?.[name]);
  }

  _makeGroundedAsset(asset, scale, rotationY = 0) {
    const instance = asset.clone(true);
    instance.scale.setScalar(scale);
    instance.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(instance);
    const center = box.getCenter(new THREE.Vector3());
    instance.position.x -= center.x;
    instance.position.z -= center.z;
    instance.position.y -= box.min.y;
    const wrapper = new THREE.Group();
    wrapper.rotation.y = rotationY;
    wrapper.add(instance);
    return wrapper;
  }

  _installKenneyRacingAssets() {
    if (!this.cityTrackRoot) return;
    const roadAsset = this._settledAsset('road');
    if (!roadAsset) return;

    this.cityTrackRoot.clear();
    this.cityTrackSegments = [];
    this.cityTrackGantries = [];
    this.cityTrackStyle = 'kenney';
    this.cityTrackSegmentLength = 16.8;
    const segmentCount = 8;
    this.cityTrackSpan = this.cityTrackSegmentLength * segmentCount;

    const fenceAsset = this._settledAsset('fence');
    const lightAsset = this._settledAsset('light');
    const grandstandAsset = this._settledAsset('grandstand');
    const flagAsset = this._settledAsset('flag');
    const overheadAsset = this._settledAsset('overhead');

    this._styleKenneyAsset(roadAsset, 'road');
    this._styleKenneyAsset(fenceAsset, 'fence');
    this._styleKenneyAsset(lightAsset, 'light');
    this._styleKenneyAsset(grandstandAsset, 'grandstand');
    this._styleKenneyAsset(flagAsset, 'flag');
    this._styleKenneyAsset(overheadAsset, 'overhead');

    const guideGeometry = new THREE.PlaneGeometry(0.09, 1.6);
    const guideMaterial = new THREE.MeshStandardMaterial({
      color: 0xa9bdc9,
      emissive: 0x244c62,
      emissiveIntensity: 0.16,
      roughness: 0.62,
      metalness: 0.18,
    });

    for (let i = 0; i < segmentCount; i++) {
      const segment = new THREE.Group();
      segment.name = `kenney-track-segment-${i}`;
      segment.position.set(0, 0.035, 5 - i * this.cityTrackSegmentLength);
      segment.userData.baseZ = segment.position.z;
      segment.userData.fixedRotationY = 0;
      segment.add(this._makeGroundedAsset(roadAsset, 8.4));

      for (const x of [-1.4, 1.4]) {
        for (const z of [-6.2, -2.1, 2.0, 6.1]) {
          const guide = new THREE.Mesh(guideGeometry, guideMaterial);
          guide.rotation.x = -Math.PI / 2;
          guide.position.set(x, 0.085, z);
          segment.add(guide);
        }
      }

      if (fenceAsset) {
        for (const side of [-1, 1]) {
          for (const z of [-4.15, 4.15]) {
            const fence = this._makeGroundedAsset(fenceAsset, 8.25, Math.PI / 2);
            fence.scale.y = 0.76;
            fence.position.set(side * 4.82, 0.02, z);
            segment.add(fence);
          }
        }
      }

      if (lightAsset) {
        for (const side of [-1, 1]) {
          const light = this._makeGroundedAsset(lightAsset, 4.65, side < 0 ? 0 : Math.PI);
          light.position.set(side * 5.45, 0.02, side < 0 ? -4.8 : 4.8);
          segment.add(light);
        }
      }

      if (grandstandAsset && i % 2 === 0) {
        const stand = this._makeGroundedAsset(grandstandAsset, 2.6, i % 4 === 0 ? Math.PI / 2 : -Math.PI / 2);
        stand.position.set(i % 4 === 0 ? -7.2 : 7.2, 0.02, -1.7);
        segment.add(stand);
      }

      if (flagAsset && i % 3 === 1) {
        for (const side of [-1, 1]) {
          const flag = this._makeGroundedAsset(flagAsset, 3.1, side < 0 ? 0 : Math.PI);
          flag.position.set(side * 5.15, 0.02, 6.2);
          segment.add(flag);
        }
      }

      if (overheadAsset && i % 3 === 0) {
        const overhead = this._makeGroundedAsset(overheadAsset, 6.6);
        overhead.position.set(0, 0.02, -2.6);
        segment.add(overhead);
      }

      this.cityTrackRoot.add(segment);
      this.cityTrackSegments.push(segment);
    }

    this.cityTrackReady = true;
    this._applyCityTrackVisibility();
  }

  async _loadBlenderRacingAssets() {
    const [track, gantry] = await Promise.allSettled([
      this._loadRawAsset(`${this.assetRoot}/models/blender_track_segment.glb`, { roughness: 0.72, metalness: 0.18, emissiveIntensity: 0.08 }),
      this._loadRawAsset(`${this.assetRoot}/models/blender_track_gantry.glb`, { roughness: 0.48, metalness: 0.42, emissiveIntensity: 0.18 }),
    ]);
    if (track.status !== 'fulfilled') return;
    this.blenderTrackAsset = track.value;
    this.blenderGantryAsset = gantry.status === 'fulfilled' ? gantry.value : null;
    this._installBlenderRacingAssets();
  }

  async _loadRawAsset(url, materialOptions) {
    const gltf = await this.gltfLoader.loadAsync(url);
    const root = gltf.scene || gltf.scenes?.[0];
    if (!root) throw new Error(`Missing scene in ${url}`);
    prepareLoadedModel(root, materialOptions);
    const model = new THREE.Group();
    model.name = url.split('/').pop()?.replace(/\.[^.]+$/, '') || 'raw-asset';
    model.add(root);
    return model;
  }

  _styleKenneyAsset(asset, type) {
    if (!asset) return;
    const palettes = {
      road: { base: 0x19212d, metalness: 0.08, roughness: 0.82, env: 0.08 },
      fence: { base: 0x3a465a, metalness: 0.34, roughness: 0.58, env: 0.16 },
      light: { base: 0x303a49, metalness: 0.42, roughness: 0.48, env: 0.18 },
      grandstand: { base: 0x273242, metalness: 0.2, roughness: 0.72, env: 0.13 },
      flag: { base: 0x677386, metalness: 0.12, roughness: 0.68, env: 0.12 },
      overhead: { base: 0x354052, metalness: 0.4, roughness: 0.5, env: 0.18 },
      barrier: { base: 0xd94d48, metalness: 0.08, roughness: 0.72, env: 0.12 },
    };
    const palette = palettes[type] || palettes.grandstand;

    asset.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        const name = `${mat.name || ''} ${obj.name || ''}`.toLowerCase();
        let color = palette.base;
        let emissive = 0x000000;
        let emissiveIntensity = 0;

        if (type === 'road') {
          if (name.includes('grass')) color = 0x142b32;
          else if (name.includes('grey') || name.includes('white')) color = 0x657184;
          else color = 0x19212d;
        } else if (type === 'fence') {
          color = name.includes('net') ? 0x253147 : 0x3a465a;
        } else if (type === 'flag') {
          if (name.includes('black')) color = 0x111722;
          else if (name.includes('white')) color = 0x9aa5b5;
          else if (name.includes('red')) color = 0xa9233c;
        } else if (type === 'light' || type === 'overhead') {
          if (name.includes('light') || name.includes('lamp') || name.includes('default')) {
            color = 0x80d8e8;
            emissive = 0x2bb8d4;
            emissiveIntensity = 0.42;
          }
        } else if (type === 'barrier') {
          color = 0xd94d48;
          emissive = 0x2b0707;
          emissiveIntensity = 0.04;
        } else if (type === 'grandstand') {
          if (name.includes('red')) color = 0x7d2034;
          else if (name.includes('blue')) color = 0x284d68;
          else if (name.includes('white') || name.includes('grey')) color = 0x4a5668;
        }

        if (mat.color) mat.color.setHex(color);
        if (mat.emissive) mat.emissive.setHex(emissive);
        if ('emissiveIntensity' in mat) mat.emissiveIntensity = emissiveIntensity;
        if ('metalness' in mat) mat.metalness = palette.metalness;
        if ('roughness' in mat) mat.roughness = palette.roughness;
        if ('envMapIntensity' in mat) mat.envMapIntensity = palette.env;
        mat.needsUpdate = true;
      });
    });
  }

  _styleKenneyRacecar(model) {
    model.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        const name = `${mat.name || ''} ${obj.name || ''}`.toLowerCase();
        let color = 0x3d4654;
        let metalness = 0.32;
        let roughness = 0.46;

        if (name.includes('red')) {
          color = 0xd83a4d;
          metalness = 0.48;
          roughness = 0.3;
        } else if (name.includes('tire') || name.includes('wheel')) {
          color = 0x13171e;
          metalness = 0.06;
          roughness = 0.88;
        } else if (name.includes('glass')) {
          color = 0x285b7d;
          metalness = 0.28;
          roughness = 0.22;
        } else if (name.includes('light')) {
          color = 0x9eeaf2;
          if (mat.emissive) mat.emissive.setHex(0x52cbdc);
          if ('emissiveIntensity' in mat) mat.emissiveIntensity = 0.32;
        }

        if (mat.color) mat.color.setHex(color);
        if (!name.includes('light') && mat.emissive) mat.emissive.setHex(0x000000);
        if (!name.includes('light') && 'emissiveIntensity' in mat) mat.emissiveIntensity = 0;
        if ('metalness' in mat) mat.metalness = metalness;
        if ('roughness' in mat) mat.roughness = roughness;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.3;
        mat.needsUpdate = true;
      });
    });
  }

  _installBlenderRacingAssets() {
    if (!this.cityTrackRoot || !this.blenderTrackAsset) return;
    this.cityTrackRoot.clear();
    this.cityTrackSegments = [];
    this.cityTrackGantries = [];
    this.cityTrackSegmentLength = 24;
    const segmentCount = 6;
    this.cityTrackSpan = this.cityTrackSegmentLength * segmentCount;

    for (let i = 0; i < segmentCount; i++) {
      const segment = this.blenderTrackAsset.clone(true);
      segment.name = `track-segment-${i}`;
      segment.position.set(0, 0.045, 4 - i * this.cityTrackSegmentLength);
      segment.rotation.y = i % 2 ? Math.PI : 0;
      segment.userData.baseZ = segment.position.z;
      segment.userData.fixedRotationY = segment.rotation.y;
      this.cityTrackRoot.add(segment);
      this.cityTrackSegments.push(segment);
    }

    if (this.blenderGantryAsset) {
      for (let i = 0; i < 3; i++) {
        const gantry = this.blenderGantryAsset.clone(true);
        gantry.name = `track-gantry-${i}`;
        gantry.position.set(0, 0.055, -26 - i * 52);
        gantry.userData.baseZ = gantry.position.z;
        this.cityTrackRoot.add(gantry);
        this.cityTrackGantries.push(gantry);
      }
    }

    this.cityTrackReady = true;
    this._applyCityTrackVisibility();
  }

  _applyCityTrackVisibility() {
    const city = this.theme === 'city';
    const highQualityCircuit = city && this.isRacingCircuitActive();
    const customTrack = city && !highQualityCircuit && !!this.cityTrackReady;
    if (this.raceCircuitRoot) this.raceCircuitRoot.visible = highQualityCircuit;
    if (this.raceCircuitCollisionRoot) this.raceCircuitCollisionRoot.visible = highQualityCircuit;
    if (this.racingRivalsRoot) this.racingRivalsRoot.visible = highQualityCircuit;
    if (this.cityTrackRoot) this.cityTrackRoot.visible = customTrack;
    const fallback = city && !customTrack && !highQualityCircuit;
    if (this.roadsideDecor) this.roadsideDecor.forEach((item) => { item.group.visible = fallback; });
    if (this.cityFallbackMeshes) this.cityFallbackMeshes.forEach((mesh) => { mesh.visible = fallback; });
    if (this.cityGuardRails) this.cityGuardRails.forEach((rail) => { rail.visible = fallback; });
    if (this.road) this.road.visible = fallback;
    if (this.centerLine) this.centerLine.visible = fallback;
    if (this.laneLines) this.laneLines.forEach((line) => { line.visible = fallback; });
    if (this.rumbleL) this.rumbleL.visible = fallback;
    if (this.rumbleR) this.rumbleR.visible = fallback;
    if (this.shoulderLeft) this.shoulderLeft.visible = fallback;
    if (this.shoulderRight) this.shoulderRight.visible = fallback;
    if (this.cyberBuildings) this.cyberBuildings.visible = city && !highQualityCircuit;
    if (this.neonFloorGrid) this.neonFloorGrid.visible = city && !highQualityCircuit;
    if (this.hologramBillboards) this.hologramBillboards.forEach((item) => { item.mesh.visible = city && !highQualityCircuit; });
  }

  _groupExternalCarWheels(model) {
    this.glbWheelMeshCount = 0;
    this.carWheels = [];
    this.carFrontWheels = [];
    if (!model) return;
    const wheelParts = new Map([
      ['FL', []], ['FR', []], ['RL', []], ['RR', []],
    ]);
    model.traverse((object) => {
      if (!object.isMesh) return;
      const match = /^Wheel_(FL|FR|RL|RR)_/i.exec(object.name || '');
      if (!match) return;
      wheelParts.get(match[1].toUpperCase())?.push(object);
      this.glbWheelMeshCount += 1;
    });

    for (const [corner, parts] of wheelParts) {
      if (!parts.length) continue;
      const anchor = parts.find((part) => new RegExp(`^Wheel_${corner}_Tire$`, 'i').test(part.name))
        || parts[0];
      const parent = anchor.parent;
      if (!parent || parts.some((part) => part.parent !== parent)) continue;
      const group = new THREE.Group();
      group.name = `RuntimeWheel_${corner}`;
      group.rotation.order = 'YXZ';
      group.position.copy(anchor.position);
      parent.add(group);
      parent.updateMatrixWorld(true);
      for (const part of parts) group.attach(part);
      parent.updateMatrixWorld(true);
      const tire = parts.find((part) => /_Tire$/i.test(part.name || '') && part.geometry);
      if (tire) {
        tire.geometry.computeBoundingBox();
        if (tire.geometry.boundingBox) {
          const groupInverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
          const relativeMatrix = new THREE.Matrix4().multiplyMatrices(groupInverse, tire.matrixWorld);
          const bounds = tire.geometry.boundingBox.clone().applyMatrix4(relativeMatrix);
          const radialScale = getRacingWheelDepthScale(
            bounds.max.y - bounds.min.y,
            bounds.max.z - bounds.min.z,
          );
          group.scale.z *= radialScale;
          group.userData.radialDepthScale = radialScale;
          parent.updateMatrixWorld(true);
        }
      }
      group.userData.frontWheel = corner.startsWith('F');
      group.userData.racingCorner = corner;
      group.userData.suspensionBaseY = group.position.y;
      this.carWheels.push(group);
      if (group.userData.frontWheel) this.carFrontWheels.push(group);
    }
    this._measureExternalCarWheelGeometry();
  }

  _measureExternalCarWheelGeometry() {
    if (!this.car || !this.carWheels?.length) return;
    this.car.updateMatrixWorld(true);
    const rootInverse = new THREE.Matrix4().copy(this.car.matrixWorld).invert();
    const rootScale = this.car.getWorldScale(new THREE.Vector3());
    const centers = new Map();
    let tyreLowest = Number.POSITIVE_INFINITY;
    for (const wheel of this.carWheels) {
      const corner = wheel.userData.racingCorner;
      const center = wheel.getWorldPosition(new THREE.Vector3());
      this.car.worldToLocal(center);
      if (corner) centers.set(corner, center);
      const wheelScale = wheel.getWorldScale(new THREE.Vector3());
      wheel.userData.suspensionScaleY = Math.max(0.001, wheelScale.y / Math.max(0.001, rootScale.y));
      wheel.traverse((object) => {
        if (!object.isMesh || !/_Tire$/i.test(object.name || '') || !object.geometry) return;
        object.geometry.computeBoundingBox();
        if (!object.geometry.boundingBox) return;
        const relativeMatrix = new THREE.Matrix4().multiplyMatrices(rootInverse, object.matrixWorld);
        const bounds = object.geometry.boundingBox.clone().applyMatrix4(relativeMatrix);
        tyreLowest = Math.min(tyreLowest, bounds.min.y);
      });
    }
    const average = (corners, axis) => {
      const values = corners.map((corner) => centers.get(corner)?.[axis]).filter(Number.isFinite);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    };
    const frontZ = average(['FL', 'FR'], 'z');
    const rearZ = average(['RL', 'RR'], 'z');
    const leftX = average(['FL', 'RL'], 'x');
    const rightX = average(['FR', 'RR'], 'x');
    if (Number.isFinite(tyreLowest)) this.carWheelLowestLocalY = tyreLowest;
    this.carSuspensionGeometry = {
      wheelbase: Math.max(0.8, Math.abs(frontZ - rearZ)),
      trackWidth: Math.max(0.55, Math.abs(leftX - rightX)),
    };
    this._placeRacingContactShadow(this.carContactShadow, this.carWheelLowestLocalY);
  }

  _updateBlenderTrack(s) {
    if (this.isRacingCircuitActive() && this.raceCircuitRoot) {
      this._updateRaceCircuit(s);
      return;
    }
    if (!this.cityTrackReady || !this.cityTrackRoot) return;
    const travelled = (s.distance || 0) * 1.18;
    for (const segment of this.cityTrackSegments) {
      let z = segment.userData.baseZ + travelled;
      while (z > 20) z -= this.cityTrackSpan;
      while (z <= 20 - this.cityTrackSpan) z += this.cityTrackSpan;
      segment.position.set(0, 0.035, z);
      segment.rotation.set(0, segment.userData.fixedRotationY || 0, 0);
    }
    const gantrySpan = 156;
    for (const gantry of this.cityTrackGantries) {
      let z = gantry.userData.baseZ + travelled;
      while (z > 14) z -= gantrySpan;
      while (z <= 14 - gantrySpan) z += gantrySpan;
      gantry.position.set(0, 0.055, z);
      gantry.rotation.set(0, 0, 0);
    }
  }

  _updateRaceCircuit(s) {
    const pose = sampleRacingTrack(s.trackDistance ?? s.distance ?? 0);
    const root = this.raceCircuitRoot;
    // The circuit is a real, stationary world.  Only vehicles and their chase
    // cameras move along the sampled racing line.
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);
    if (this.raceCircuitCollisionRoot) {
      this.raceCircuitCollisionRoot.position.set(0, 0, 0);
      this.raceCircuitCollisionRoot.rotation.set(0, 0, 0);
      this.raceCircuitCollisionRoot.scale.set(1, 1, 1);
      this.raceCircuitCollisionRoot.updateMatrixWorld(true);
    }
    this.cityTrackCurveOffset = 0;
    this.cityTrackCurveYaw = 0;
    this.raceCircuitPose = pose;
    this._updateRacingRivals(s);
  }

  _updateRacingRivals(state = {}) {
    if (!this.racingRivalsRoot || !this.isRacingCircuitActive()) return;
    const rivals = Array.isArray(state.rivals) ? state.rivals : [];
    const byId = new Map(rivals.map((rival) => [rival.id, rival]));
    for (const car of this.racingRivalCars || []) {
      const rival = byId.get(car.userData.rivalId);
      car.visible = !!rival;
      if (!rival) continue;
      const lane = Math.max(0, Math.min(2, Math.trunc(rival.lane ?? 1)));
      const lateral = Number.isFinite(rival.lateralOffset)
        ? rival.lateralOffset
        : RACING_LANE_CENTERS[lane];
      const transform = getRacingVehicleTransform(rival.distance || 0, lateral);
      const suspension = getRacingSuspensionPose(
        rival.distance || 0,
        lateral,
        this.carSuspensionGeometry,
      );
      const steering = THREE.MathUtils.clamp(rival.steeringAngle || 0, -0.36, 0.36);
      const relativeDistance = getRacingRelativeDistance(
        rival.distance || 0,
        state.trackDistance ?? state.distance ?? 0,
        RACING_TRACK_LENGTH,
      );
      const highVisual = car.userData.highVisual;
      const lowVisual = car.userData.lowVisual;
      lowVisual?.userData.steer?.(steering);
      const useHighDetail = !!highVisual && getRacingRivalLod(relativeDistance) === 'high';
      if (highVisual) highVisual.visible = useHighDetail;
      if (lowVisual) lowVisual.visible = !useHighDetail;
      car.userData.noseAlongNegativeZ = !useHighDetail;
      const tyreLowest = (makeIslandCar || useHighDetail) ? this.carWheelLowestLocalY : -0.018;
      car.position.set(
        transform.position.x,
        getRacingVehicleRideRootY(suspension.roadY, tyreLowest, RACING_TYRE_CLEARANCE),
        transform.position.z,
      );
      car.rotation.set(
        car.userData.noseAlongNegativeZ ? -suspension.modelPitch : suspension.modelPitch,
        getRacingVehicleVisualYaw(transform.heading, steering, car.userData.noseAlongNegativeZ),
        suspension.modelRoll - steering * 0.12,
      );
      if (useHighDetail) {
        car.userData.wheelSpin -= Math.max(0, rival.speed || 0) * 0.016 / 0.34;
        for (const wheel of highVisual.userData.rivalWheels || []) {
          const corner = wheel.userData.racingCorner;
          const baseY = Number.isFinite(wheel.userData.suspensionBaseY)
            ? wheel.userData.suspensionBaseY : wheel.position.y;
          const scaleY = Math.max(0.001, wheel.userData.suspensionScaleY || 1);
          wheel.position.y = baseY + (suspension.wheelOffsets[corner] || 0) / scaleY;
          wheel.rotation.x = car.userData.wheelSpin;
          wheel.rotation.y = wheel.userData.frontWheel ? -steering * 0.72 : 0;
        }
      }
    }
  }

  _resolveRacingCameraOcclusion(desired, focus, lowClearanceDesired = null) {
    const collisionRoot = this.raceCircuitCollisionReady
      ? this.raceCircuitCollisionRoot
      : this.raceCircuitRoot;
    if (!collisionRoot) return desired;
    this.cityCameraCollisionFrame = (this.cityCameraCollisionFrame || 0) + 1;
    const detailedCheck = !Number.isFinite(this.cityCameraCollisionDistance)
      || this.cityCameraCollisionFrame % 3 === 0;
    const rayDistance = (root, candidate) => {
      if (!root) return Number.POSITIVE_INFINITY;
      const offset = candidate.clone().sub(focus);
      const distance = offset.length();
      if (distance < 0.1) return Number.POSITIVE_INFINITY;
      const raycaster = new THREE.Raycaster(focus, offset.normalize(), 0.08, distance);
      const hit = raycaster.intersectObject(root, true).find((entry) => {
        if (!isRacingCameraOccluderName(entry.object?.name || '')) return false;
        let current = entry.object;
        while (current) {
          if (current === this.racingRivalsRoot) return false;
          current = current.parent;
        }
        return true;
      });
      return hit?.distance ?? Number.POSITIVE_INFINITY;
    };

    const lowCandidate = lowClearanceDesired || desired;
    if (detailedCheck) {
      const normalHitDistance = Math.min(
        rayDistance(collisionRoot, desired),
        rayDistance(this.raceCircuitRoot, desired),
      );
      const lowClearanceHitDistance = Math.min(
        rayDistance(collisionRoot, lowCandidate),
        rayDistance(this.raceCircuitRoot, lowCandidate),
      );
      const normalDistance = desired.clone().sub(focus).length();
      const choice = chooseRacingCameraClearanceMode({
        desiredDistance: normalDistance,
        normalHitDistance,
        lowClearanceHitDistance,
      });
      const wasLowClearance = this.cityCameraClearanceMode === 'low-clearance';
      this.cityCameraClearanceMode = choice.mode;
      this.cityCameraUseCockpit = choice.mode === 'low-clearance';
      this.cityCameraUseOverhead = false;
      this.cityCameraNormalHitDistance = normalHitDistance;
      this.cityCameraLowHitDistance = lowClearanceHitDistance;
      if (wasLowClearance !== this.cityCameraUseCockpit) {
        this.cityCameraCollisionDistance = null;
      }
    }
    const lowClearanceActive = this.cityCameraClearanceMode === 'low-clearance';
    const targetBlend = lowClearanceActive ? 1 : 0;
    if (!Number.isFinite(this.cityCameraLowClearanceBlend)) {
      this.cityCameraLowClearanceBlend = targetBlend;
    } else if (targetBlend > this.cityCameraLowClearanceBlend) {
      // Enter low-clearance mode immediately so the camera never crosses the
      // overpass deck. Return to the regular chase height progressively.
      this.cityCameraLowClearanceBlend = 1;
    } else {
      this.cityCameraLowClearanceBlend = THREE.MathUtils.lerp(
        this.cityCameraLowClearanceBlend,
        targetBlend,
        0.1,
      );
      if (this.cityCameraLowClearanceBlend < 0.002) this.cityCameraLowClearanceBlend = 0;
    }
    const candidate = desired.clone().lerp(lowCandidate, this.cityCameraLowClearanceBlend);
    const offset = candidate.clone().sub(focus);
    const desiredDistance = offset.length();
    if (desiredDistance < 0.1) return candidate;
    const collisionDistance = rayDistance(collisionRoot, candidate);
    let visualDistance = this.cityCameraVisualHitDistance;
    if (detailedCheck || !Number.isFinite(visualDistance)) {
      visualDistance = rayDistance(this.raceCircuitRoot, candidate);
      this.cityCameraVisualHitDistance = visualDistance;
    }
    const nearestHit = Math.min(collisionDistance, visualDistance);
    const targetDistance = Number.isFinite(nearestHit)
      ? Math.max(0.42, nearestHit - 0.2)
      : desiredDistance;
    if (!Number.isFinite(this.cityCameraCollisionDistance)) {
      this.cityCameraCollisionDistance = targetDistance;
    } else {
      const response = targetDistance < this.cityCameraCollisionDistance ? 1 : 0.08;
      this.cityCameraCollisionDistance = THREE.MathUtils.lerp(
        this.cityCameraCollisionDistance,
        targetDistance,
        response,
      );
    }
    const safeDistance = Math.min(desiredDistance, this.cityCameraCollisionDistance);
    return focus.clone().add(offset.normalize().multiplyScalar(safeDistance));
  }

  async _loadCitySceneryModels() {
    const loadTree = this._loadPropAsset(`${this.assetRoot}/models/tree_lowpoly.glb`, 1.45, { roughness: 0.95, metalness: 0 });
    const loadSign = this._loadPropAsset(`${this.assetRoot}/models/road_sign.glb`, 1.65, { roughness: 0.72, metalness: 0.16, emissiveIntensity: 0.04 });
    const [tree, sign] = await Promise.allSettled([loadTree, loadSign]);
    if (tree.status === 'fulfilled') {
      this.treeAsset = tree.value;
      this._replaceDecorModels('tree', this.treeAsset);
    }
    if (sign.status === 'fulfilled') {
      this.roadSignAsset = sign.value;
      this._replaceDecorModels('sign', this.roadSignAsset);
    }
  }

  async _loadPropAsset(url, targetSize, materialOptions) {
    const gltf = await this.gltfLoader.loadAsync(url);
    const root = gltf.scene || gltf.scenes?.[0];
    if (!root) throw new Error(`Missing scene in ${url}`);
    prepareLoadedModel(root, materialOptions);
    fitModelToSize(root, targetSize);
    const model = new THREE.Group();
    model.name = url.split('/').pop()?.replace(/\.[^.]+$/, '') || 'prop-asset';
    model.add(root);
    return model;
  }

  async _loadAnimatedAsset(url, targetSize, materialOptions) {
    const gltf = await this.gltfLoader.loadAsync(url);
    const root = gltf.scene || gltf.scenes?.[0];
    if (!root) throw new Error(`Missing scene in ${url}`);
    prepareLoadedModel(root, materialOptions);
    fitModelToSize(root, targetSize);
    const model = new THREE.Group();
    model.name = url.split('/').pop()?.replace(/\.[^.]+$/, '') || 'animated-asset';
    model.add(root);
    return { root: model, animations: gltf.animations?.map((clip) => stripTempleRunnerRootMotion(clip)) || [] };
  }

  _loadTextureAsset(url, { repeat = false } = {}) {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(url, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        resolve(texture);
      }, undefined, reject);
    });
  }

  _replaceDecorModels(type, asset) {
    if (!this.roadsideDecor) return;
    for (const item of this.roadsideDecor) {
      if (item.type !== type) continue;
      item.group.clear();
      const clone = asset.clone(true);
      item.group.add(clone);
    }
  }

  _updateCityScenery(s) {
    if (!this.roadsideDecor) return;
    if (this.cityTrackReady) {
      this.roadsideDecor.forEach((item) => { item.group.visible = false; });
      return;
    }
    const distance = (s.distance || 0) * 1.08;
    const span = 72;
    for (const item of this.roadsideDecor) {
      const looped = (item.baseZ + distance + span * 1000) % span;
      const z = -66 + looped;
      item.group.position.z = z;
      item.group.position.x = item.baseX + Math.sin((s.distance || 0) * 0.04 + item.seed) * 0.08;
      item.group.visible = z > -68 && z < 7;
    }

    // 更新增强城市场景元素
    const time = performance.now() * 0.001;
    CityScenery.updateCityScenery(this.cyberBuildings, this.hologramBillboards, time);
    CityScenery.updateSpeedTunnel(this.speedTunnel, s.speed || 0, s.boost || 0, time);
  }

  _buildRaceCar() {
    const vehicleRoot = new THREE.Group();
    vehicleRoot.name = 'vehicleRoot';
    // The imported car points along local +Z, so use yaw -> pitch -> roll.
    // This keeps the four suspension contact patches aligned after turning.
    vehicleRoot.rotation.order = RACING_VEHICLE_EULER_ORDER;
    vehicleRoot.visible = false;
    this.vehicleRoot = vehicleRoot;
    this.car = vehicleRoot;
    this.scene.add(vehicleRoot);

    const car = new THREE.Group();
    car.name = 'fallbackVehicleRoot';
    this.fallbackVehicleRoot = car;
    vehicleRoot.add(car);

    const glbVehicleRoot = new THREE.Group();
    glbVehicleRoot.name = 'glbVehicleRoot';
    this.glbVehicleRoot = glbVehicleRoot;
    vehicleRoot.add(glbVehicleRoot);

    const vehicleEffectsRoot = new THREE.Group();
    vehicleEffectsRoot.name = 'vehicleEffectsRoot';
    this.vehicleEffectsRoot = vehicleEffectsRoot;
    vehicleRoot.add(vehicleEffectsRoot);

    const collisionProxy = new THREE.Group();
    collisionProxy.name = 'collisionProxy';
    collisionProxy.visible = false;
    this.collisionProxy = collisionProxy;
    vehicleRoot.add(collisionProxy);

    if (makeIslandCar) {
      this.islandArt = islandArt;
      this.islandCar = makeIslandCar();
      this.islandCar.position.y = 0.14;
      vehicleRoot.add(this.islandCar);
    }
    this.carWheelLowestLocalY = makeIslandCar ? 0 : -0.14;
    this.carSuspensionGeometry = { wheelbase: 1.64, trackWidth: 1.24 };
    const contactShadow = this._createRacingContactShadow('player-racing-contact-shadow');
    this.carContactShadow = contactShadow;
    this._placeRacingContactShadow(contactShadow, this.carWheelLowestLocalY);
    vehicleRoot.add(contactShadow);

    // 赛博朋克风格材质
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xff0080,
      emissive: 0xff0080,
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.6
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x00ffff,
      emissive: 0x00ffff,
      emissiveIntensity: 0.4,
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.8
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x0a0e14,
      roughness: 0.8,
      metalness: 0.4
    });
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x00ffff,
      emissiveIntensity: 1.2
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.34, 2.2), bodyMat);
    chassis.position.y = 0.46;
    car.add(chassis);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.24, 0.86), bodyMat);
    nose.position.set(0, 0.46, 1.08);
    car.add(nose);

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.34, 0.86), glassMat);
    cockpit.position.set(0, 0.74, 0.18);
    car.add(cockpit);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 0.9), bodyMat);
    hood.position.set(0, 0.62, 1.0);
    car.add(hood);

    const spoilerBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.16), bodyMat);
    spoilerBase.position.set(0, 0.92, -1.02);
    car.add(spoilerBase);
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.08), bodyMat);
    spoiler.position.set(0, 1.08, -1.02);
    car.add(spoiler);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.24), darkMat);
    bumper.position.set(0, 0.36, 1.12);
    car.add(bumper);

    const headL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.1), lightMat);
    const headR = headL.clone();
    headL.position.set(-0.34, 0.56, 1.17);
    headR.position.set(0.34, 0.56, 1.17);
    car.add(headL); car.add(headR);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.95 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcfd5e0, roughness: 0.4, metalness: 0.2 });
    const positions = [
      ['FL', -0.62, 0.2, 0.82], ['FR', 0.62, 0.2, 0.82],
      ['RL', -0.62, 0.2, -0.82], ['RR', 0.62, 0.2, -0.82],
    ];
    this.carWheels = [];
    this.carFrontWheels = [];
    positions.forEach(([corner, x, y, z]) => {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.name = `FallbackWheel_${corner}`;
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, y, z);
      wheel.userData.racingCorner = corner;
      wheel.userData.frontWheel = corner.startsWith('F');
      wheel.userData.suspensionBaseY = y;
      wheel.userData.suspensionScaleY = 1;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 14), rimMat);
      rim.rotation.z = Math.PI / 2;
      wheel.add(rim);
      car.add(wheel);
      this.carWheels.push(wheel);
      if (wheel.userData.frontWheel) this.carFrontWheels.push(wheel);
    });
    this.fallbackCarWheels = this.carWheels;

    // 增强霓虹侧边光晕
    const sideGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.12, 2.3),
      new THREE.MeshStandardMaterial({
        color: 0xff00ff,
        emissive: 0xff00ff,
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0.4
      })
    );
    sideGlow.position.y = 0.48;
    car.add(sideGlow);
    this.carGlow = sideGlow;

    // 增强车底霓虹光效
    const underGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.9, 0.12, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    underGlow.rotation.z = Math.PI / 2;
    underGlow.position.y = 0.1;
    car.add(underGlow);
    this.carUnderGlow = underGlow;

    // 添加额外的霓虹轮廓线
    const outlineGeo = new THREE.BoxGeometry(1.3, 0.38, 2.25);
    const outlineMat = new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide
    });
    const outline = new THREE.Mesh(outlineGeo, outlineMat);
    outline.position.y = 0.48;
    outline.scale.set(1.05, 1.05, 1.05);
    car.add(outline);
    this.carOutline = outline;

    this.speedTrail = new THREE.Group();
    this.speedTrail.visible = false;
    for (let i = 0; i < 10; i++) {
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(0.04 + i * 0.008, 0.55 + i * 0.06),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0x7ed7ff : 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      );
      streak.position.set((i % 2 ? -1 : 1) * (0.28 + i * 0.065), 0.18 + (i % 3) * 0.035, 0.48 + i * 0.18);
      streak.rotation.x = -Math.PI / 2;
      this.speedTrail.add(streak);
    }
    car.add(this.speedTrail);

    this.tailFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.6, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.tailFlame.rotation.x = -Math.PI / 2;
    this.tailFlame.position.set(0, 0.24, 1.18);
    car.add(this.tailFlame);

    vehicleRoot.position.set(0, 0.1, 0);
    this.carBaseY = 0.1;
    this.carBaseZ = -1.0;
    this.carModelExternal = false;
    car.visible = false;
    glbVehicleRoot.visible = false;
  }

  _buildNinja() {
    const root = new THREE.Group();
    root.visible = false;
    this.ninjaRoot = root;
    this.scene.add(root);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(8.4, 48), new THREE.MeshStandardMaterial({ color: 0x232733, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01;
    root.add(floor);

    const tatami = new THREE.Mesh(new THREE.RingGeometry(1.25, 2.0, 48), new THREE.MeshStandardMaterial({ color: 0x7cb7a2, emissive: 0x214f45, emissiveIntensity: 0.22 }));
    tatami.rotation.x = -Math.PI / 2;
    tatami.position.y = 0.02;
    root.add(tatami);

    const mat = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.MeshStandardMaterial({ color: 0x1b1f29, roughness: 0.95 }));
    mat.rotation.x = -Math.PI / 2;
    mat.position.y = 0.025;
    root.add(mat);

    this.dojos = [];
    for (let i = 0; i < 8; i++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x7a553a }));
      const a = (Math.PI * 2 / 8) * i;
      post.position.set(Math.cos(a) * 6.2, 0.76, Math.sin(a) * 6.2);
      root.add(post);
      this.dojos.push(post);
    }

    this.wallBeams = [];
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.12, 0.12), new THREE.MeshStandardMaterial({ color: 0x5b3f2d }));
      beam.rotation.y = (Math.PI / 4) * i;
      beam.position.y = 1.45 + (i % 2) * 0.15;
      root.add(beam);
      this.wallBeams.push(beam);
    }

    this.lanterns = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 10), new THREE.MeshStandardMaterial({ color: 0xff7a6a, emissive: 0xff3a28, emissiveIntensity: 0.85 }));
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), new THREE.MeshStandardMaterial({ color: 0xb8a48d }));
      bar.position.y = 0.55;
      g.add(bar); g.add(bulb);
      const a = (Math.PI * 2 / 8) * i;
      g.position.set(Math.cos(a) * 4.3, 1.9 + (i % 2) * 0.24, Math.sin(a) * 4.3);
      root.add(g);
      this.lanterns.push(g);
    }

    const bannerGeo = new THREE.PlaneGeometry(1.8, 0.6);
    const bannerMat = new THREE.MeshBasicMaterial({ color: 0xffefe3, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    this.centerBanner = new THREE.Mesh(bannerGeo, bannerMat);
    this.centerBanner.position.set(0, 2.2, -5.2);
    root.add(this.centerBanner);

    this.shieldAura = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.1, 14, 64), new THREE.MeshStandardMaterial({ color: 0x9de7ff, emissive: 0x43b7ff, emissiveIntensity: 1.1, transparent: true, opacity: 0.0 }));
    this.shieldAura.rotation.x = Math.PI / 2;
    this.shieldAura.position.set(0, 1.22, 0);
    root.add(this.shieldAura);

    this.ninjaWave = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.55, 0.3, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.2, transparent: true, opacity: 0.0 }));
    this.ninjaWave.rotation.z = Math.PI / 2;
    this.ninjaWave.position.set(0, 1.18, -0.6);
    root.add(this.ninjaWave);

    this.ninjaBacklights = [];
    for (let i = 0; i < 6; i++) {
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xc6f4ff, emissiveIntensity: 0.9, transparent: true, opacity: 0.45 }));
      const a = (Math.PI * 2 / 6) * i + 0.3;
      light.position.set(Math.cos(a) * 5.0, 2.3, Math.sin(a) * 5.0);
      root.add(light);
      this.ninjaBacklights.push(light);
    }

    // ===== 增强忍者场景元素 =====
    // 榻榻米地板
    this.tatamiFloor = NinjaScenery.createTatamiFloor(this.scene);

    // 竹墙
    this.bambooWalls = NinjaScenery.createDojoBambooWalls(this.scene);

    // 火焰边界
    this.flameBoundaries = NinjaScenery.createFlameBoundaries(this.scene);

    // 纸灯笼
    this.paperLanterns = NinjaScenery.createPaperLanterns(this.scene);
  }

  _buildFantasy() {
    const root = new THREE.Group();
    root.visible = false;
    this.fantasyRoot = root;
    this.scene.add(root);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: 0x9ade8a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.01;
    root.add(ground);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.09, 12, 48), new THREE.MeshStandardMaterial({ color: 0x8f6bff, emissive: 0x5c32ff, emissiveIntensity: 0.55 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.08, 0);
    root.add(ring);
    this.magicRing = ring;

    this.magicSpikes = [];
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.2, 6), new THREE.MeshStandardMaterial({ color: 0xffd45c, emissive: 0xffb347, emissiveIntensity: 0.35 }));
      const a = (Math.PI * 2 / 6) * i;
      p.position.set(Math.cos(a) * 3.2, 0.6, Math.sin(a) * 3.2);
      p.rotation.z = Math.PI;
      p.lookAt(0, 0.6, 0);
      root.add(p);
      this.magicSpikes.push(p);
    }

    this.crystalPillars = [];
    for (let i = 0; i < 8; i++) {
      const col = i % 2 ? 0x8be7ff : 0xb78cff;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.42 + (i % 3) * 0.08), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, flatShading: true }));
      const a = (Math.PI * 2 / 8) * i + 0.3;
      m.position.set(Math.cos(a) * 5.5, 0.5 + (i % 2) * 0.3, Math.sin(a) * 5.5);
      m.rotation.x = 0.2;
      root.add(m);
      this.crystalPillars.push(m);
    }

    this.forestTrees = [];
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 6), new THREE.MeshStandardMaterial({ color: 0x8d6747 }));
      trunk.position.y = 0.6;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0x3eb16e, emissive: 0x1f7a41, emissiveIntensity: 0.15 }));
      crown.position.y = 1.5;
      g.add(trunk); g.add(crown);
      const a = (Math.PI * 2 / 14) * i;
      g.position.set(Math.cos(a) * 6.2, 0, Math.sin(a) * 6.2);
      root.add(g);
      this.forestTrees.push(g);
    }

    // ===== 增强奇幻场景元素 =====
    // 魔法雾气
    this.fantasyFog = FantasyScenery.createFantasyFog(this.scene);

    // 漂浮魔法水晶
    this.floatingCrystals = FantasyScenery.createFloatingCrystals(this.scene);

    // 魔法能量流
    this.magicStreams = FantasyScenery.createMagicEnergyStreams(this.scene);
  }

  // ---------------- 卡通角色 ----------------
  _buildAvatar() {
    this.avatar = new THREE.Group();
    this.avatar.visible = false;
    this.scene.add(this.avatar);

    const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: this.gradMap });
    this.matSkin = toon(0xffd6ad);
    this.matJersey = toon(0x9b2d4f);
    this.matShorts = toon(0x27407a);
    this.matHair = toon(0x5a3d2b);
    this.matHand = new THREE.MeshStandardMaterial({ color: 0xfff3cf, emissive: 0xffc663, emissiveIntensity: 0.55, roughness: 0.45 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x33283a });

    // 关节球（半径略大于相邻肢体，衔接更顺滑）
    this.joints = {};
    for (const idx of JOINTS) {
      const isWrist = idx === LM.LEFT_WRIST || idx === LM.RIGHT_WRIST;
      const r = isWrist ? 0.085 : 0.072;
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 20), isWrist ? this.matHand : this.matSkin);
      m.visible = false; this.avatar.add(m); this.joints[idx] = m;
    }

    // 头（含头发与眼睛）
    this.head = new THREE.Group();
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 28, 28), this.matSkin);
    this.head.add(headMesh);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.142, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), this.matHair);
    hair.position.y = 0.012;
    this.head.add(hair);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 12), eyeMat);
      eye.position.set(sx * 0.046, 0.012, 0.122);
      this.head.add(eye);
    }
    // 微笑
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 16, Math.PI), eyeMat);
    smile.position.set(0, -0.035, 0.118);
    smile.rotation.x = Math.PI;
    this.head.add(smile);
    this.head.visible = false;
    this.avatar.add(this.head);

    // 躯干（球衣，锥形圆柱）
    this.torso = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.78, 1, 16), this.matJersey);
    this.torso.visible = false;
    this.avatar.add(this.torso);

    // 肢体定义：[a, b, 材质, 半径]
    this.boneDefs = [
      [LM.LEFT_SHOULDER, LM.LEFT_ELBOW, this.matJersey, 0.062],
      [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, this.matJersey, 0.062],
      [LM.LEFT_ELBOW, LM.LEFT_WRIST, this.matSkin, 0.052],
      [LM.RIGHT_ELBOW, LM.RIGHT_WRIST, this.matSkin, 0.052],
      [LM.LEFT_HIP, LM.RIGHT_HIP, this.matShorts, 0.075],
      [LM.LEFT_HIP, LM.LEFT_KNEE, this.matShorts, 0.075],
      [LM.RIGHT_HIP, LM.RIGHT_KNEE, this.matShorts, 0.075],
      [LM.LEFT_KNEE, LEFT_ANKLE, this.matSkin, 0.058],
      [LM.RIGHT_KNEE, RIGHT_ANKLE, this.matSkin, 0.058],
    ];
    this.bones = this.boneDefs.map(([, , mat]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12), mat);
      m.visible = false; this.avatar.add(m); return m;
    });
    this.neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 12), this.matSkin);
    this.neck.visible = false; this.avatar.add(this.neck);
  }

  _orientBone(mesh, a, b, radius) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) { mesh.visible = false; return; }
    mesh.visible = true;
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.scale.set(radius, len, radius);
    mesh.quaternion.setFromUnitVectors(_up, dir.clone().normalize());
  }

  updateAvatar(world, image, root, dt) {
    if (this.theme === 'city') {
      if (this.avatar) this.avatar.visible = false;
      if (this.vrmAvatar?.vrm?.scene) this.vrmAvatar.vrm.scene.visible = false;
      if (this.shadow) this.shadow.visible = false;
      this.wristL = this.wristR = null;
      this.bodyPoints = [];
      return false;
    }
    if (this.theme === 'fantasy' && this.secondHeroModel) {
      return this._updateSecondGameHero(world, root, dt);
    }

    // 优先使用 VRM 高质量模型
    if (this.vrmReady) {
      this.avatar.visible = false;
      this.vrmAvatar.update(world, image, root, dt);
      this._applyAvatarTheme();
      const w = this.vrmAvatar.getWrists();
      this.wristL = w.left; this.wristR = w.right; this.bodyPoints = w.body;
      this.shadow.position.set(this.vrmAvatar.rootX || 0, 0.01, 0);
      return true;
    }

    // 回退：程序化骨架角色
    if (!world) { this.avatar.visible = false; this.wristL = this.wristR = null; this.bodyPoints = []; return false; }
    this.avatar.visible = true;
    const rx = root ? root.x : 0, ry = root ? root.y : 0;
    this.avatar.position.set(rx, ry, 0);
    if (this.theme === 'city') this.avatar.position.z = -0.2;
    const rootVec = new THREE.Vector3(rx, ry, 0);

    const pos = {};
    const get = (idx) => { const p = world[idx]; return (!p || p.visibility < VIS) ? null : w2s(p); };
    for (const idx of JOINTS) pos[idx] = get(idx);
    const nose = get(LM.NOSE);

    for (const idx of JOINTS) {
      const m = this.joints[idx];
      if (pos[idx]) { m.visible = true; m.position.copy(pos[idx]); } else m.visible = false;
    }

    this.boneDefs.forEach(([a, b, , r], i) => {
      if (pos[a] && pos[b]) this._orientBone(this.bones[i], pos[a], pos[b], r);
      else this.bones[i].visible = false;
    });

    const ls = pos[LM.LEFT_SHOULDER], rs = pos[LM.RIGHT_SHOULDER];
    const lh = pos[LM.LEFT_HIP], rh = pos[LM.RIGHT_HIP];
    let shoulderMid = (ls && rs) ? new THREE.Vector3().addVectors(ls, rs).multiplyScalar(0.5) : null;
    let hipMid = (lh && rh) ? new THREE.Vector3().addVectors(lh, rh).multiplyScalar(0.5) : null;
    const shoulderW = (ls && rs) ? ls.distanceTo(rs) : 0.38;

    // 躯干
    if (shoulderMid && hipMid) {
      this.torso.visible = true;
      this._orientBone(this.torso, hipMid, shoulderMid, 1);
      this.torso.scale.set(shoulderW * 0.62, hipMid.distanceTo(shoulderMid), shoulderW * 0.5);
    } else this.torso.visible = false;

    // 颈 + 头
    if (shoulderMid && nose) {
      const neckTop = nose.clone().add(new THREE.Vector3(0, -0.1, 0));
      this._orientBone(this.neck, shoulderMid, neckTop, 0.05);
      this.head.visible = true;
      this.head.position.copy(nose).add(new THREE.Vector3(0, 0.06, 0));
    } else { this.head.visible = false; this.neck.visible = false; }

    const toWorld = (p) => (p ? p.clone().add(rootVec) : null);
    this.wristL = toWorld(pos[LM.LEFT_WRIST]);
    this.wristR = toWorld(pos[LM.RIGHT_WRIST]);
    this.bodyPoints = [nose, ls, rs, shoulderMid, hipMid, lh, rh].filter(Boolean).map(toWorld);
    if (hipMid) this.shadow.position.set(hipMid.x + rx, 0.01, hipMid.z);
    return true;
  }

  getWrists() { return { left: this.wristL, right: this.wristR, body: this.bodyPoints }; }

  spawnNinjaTarget(spec) {
    const group = new THREE.Group();
    let mesh;
    if (spec.type === 'shuriken') {
      mesh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.26, 0), new THREE.MeshStandardMaterial({ color: 0xa7b2c7, emissive: 0x56637f, emissiveIntensity: 0.55, flatShading: true }));
    } else if (spec.type === 'slash') {
      mesh = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 18, Math.PI), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4b0, emissiveIntensity: 1, transparent: true, opacity: 0.95 }));
      mesh.rotation.z = Math.PI / 2;
    } else if (spec.type === 'attack') {
      mesh = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.7, 8), new THREE.MeshStandardMaterial({ color: 0xff5577, emissive: 0xb01f40, emissiveIntensity: 0.5 }));
      mesh.rotation.x = Math.PI;
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x7b5a43 }));
    }
    group.add(mesh);
    group.position.set(spec.x || 0, spec.y || 1.5, spec.z || -2.4);
    this.scene.add(group);
    const t = { type: spec.type, x: spec.x || 0, y: spec.y || 1.5, z: spec.z || -2.4, mesh: group, dead: false, progress: 0, action: spec.action || null, prompt: spec.prompt || '', side: spec.side || 'left', hit: false };
    this.ninjaTargets.push(t);
    return t;
  }

  spawnFantasyTarget(spec) {
    const group = new THREE.Group();
    const makeSprite = (textureName, color, opacity, sx, sy, rotation = 0) => {
      const texture = this._textureValue(textureName);
      if (!texture) return null;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture,
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      sprite.scale.set(sx, sy, 1);
      sprite.material.rotation = rotation;
      return sprite;
    };
    let mesh;
    if (spec.type === 'magic') {
      mesh = makeSprite('magic', 0xffd45c, 0.95, 0.82, 0.82) || makeSprite('light', 0xffd45c, 0.9, 0.62, 0.62);
      const trace = makeSprite('trace', 0xffe08a, 0.5, 1.15, 0.48, 0.4);
      const core = makeSprite('light', 0xffffff, 0.78, 0.34, 0.34);
      if (trace) group.add(trace);
      if (mesh) group.add(mesh);
      if (core) group.add(core);
    } else if (spec.type === 'crystal') {
      mesh = makeSprite('spark', 0x8fe7ff, 0.88, 0.72, 0.72) || makeSprite('light', 0x8fe7ff, 0.86, 0.58, 0.58);
      const glow = makeSprite('glow', 0x4bd8ff, 0.34, 1.1, 1.1);
      const core = makeSprite('light', 0xffffff, 0.55, 0.3, 0.3);
      if (glow) group.add(glow);
      if (mesh) group.add(mesh);
      if (core) group.add(core);
    } else if (spec.type === 'sigil') {
      mesh = makeSprite('portal2', 0xb78cff, 0.9, 0.92, 0.92) || makeSprite('portal1', 0xb78cff, 0.85, 0.82, 0.82);
      const trace = makeSprite('trace', 0x8fe7ff, 0.38, 1.18, 0.38, -0.35);
      if (mesh) group.add(mesh);
      if (trace) group.add(trace);
    } else if (spec.type === 'finishGate') {
      const gateSource = this.secondGateAsset || this._settledValue(this.secondGameAssets?.gate);
      const laserSource = this.secondGateLaserAsset || this._settledValue(this.secondGameAssets?.gateLasers);
      if (gateSource) {
        const gate = this._cloneModelInstance(gateSource);
        gate.position.set(0, -0.52, 0);
        gate.scale.setScalar(0.17);
        group.add(gate);
        mesh = gate;
      }
      if (laserSource) {
        const lasers = this._cloneModelInstance(laserSource);
        lasers.position.set(0, -0.52, 0.01);
        lasers.scale.setScalar(0.17);
        group.add(lasers);
      }
      const portal = makeSprite('portal1', 0x9be7ff, 0.78, 1.7, 2.15) || makeSprite('magic', 0x9be7ff, 0.68, 1.4, 1.4);
      if (portal) {
        portal.position.set(0, 0.05, 0.12);
        portal.scale.set(0.78, 1.0, 1);
        group.add(portal);
        mesh = mesh || portal;
      }
    } else {
      mesh = makeSprite('glow', 0x8fe7ff, 0.75, 0.7, 0.7);
      if (mesh) group.add(mesh);
    }
    if (!mesh) {
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0x8fe7ff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      group.add(mesh);
    }
    group.position.set(spec.x || 0, spec.y || 1.5, spec.z || -2);
    this.scene.add(group);
    const t = { type: spec.type, stage: spec.stage || 0, x: spec.x || 0, y: spec.y || 1.5, z: spec.z || -2, mesh: group, dead: false, progress: 0, required: spec.required || null, action: spec.action || null, prompt: spec.prompt || '', hit: false, scale: 0.1, gate: spec.type === 'finishGate' };
    this.fantasyTargets.push(t);
    return t;
  }

  setCityState(state = {}) {
    const lane = Number.isInteger(state.lane) ? state.lane : 1;
    const distance = Number.isFinite(state.distance) ? state.distance : 0;
    this.cityState = {
      secondsLeft: state.secondsLeft,
      lane,
      lateralOffset: Number.isFinite(state.lateralOffset)
        ? state.lateralOffset : (RACING_LANE_CENTERS[lane] ?? 0),
      lateralVelocity: Number.isFinite(state.lateralVelocity) ? state.lateralVelocity : 0,
      steeringAngle: Number.isFinite(state.steeringAngle) ? state.steeringAngle : 0,
      vehicleHeading: Number.isFinite(state.vehicleHeading) ? state.vehicleHeading : null,
      headingError: Number.isFinite(state.headingError) ? state.headingError : 0,
      yawRate: Number.isFinite(state.yawRate) ? state.yawRate : 0,
      slipAngle: Number.isFinite(state.slipAngle) ? state.slipAngle : 0,
      forwardPace: Number.isFinite(state.forwardPace) ? state.forwardPace : 0,
      longitudinalAcceleration: Number.isFinite(state.longitudinalAcceleration)
        ? state.longitudinalAcceleration : 0,
      steeringAssist: Number.isFinite(state.steeringAssist) ? state.steeringAssist : 0,
      assistedSteer: Number.isFinite(state.assistedSteer) ? state.assistedSteer : 0,
      curveSeverity: Number.isFinite(state.curveSeverity) ? state.curveSeverity : 0,
      assistedControl: state.assistedControl === true,
      sharedAssistWeight: Number.isFinite(state.sharedAssistWeight) ? state.sharedAssistWeight : 0,
      sharedCollisionRisk: Number.isFinite(state.sharedCollisionRisk) ? state.sharedCollisionRisk : 0,
      sharedSafetyActive: state.sharedSafetyActive === true,
      sharedPlayerSkill: Number.isFinite(state.sharedPlayerSkill) ? state.sharedPlayerSkill : 0,
      bodyDifficulty: ['simple', 'hard', 'super-hard'].includes(state.bodyDifficulty)
        ? state.bodyDifficulty : null,
      bodyActionProgress: Number.isFinite(state.bodyActionProgress)
        ? Math.max(0, Math.min(1, state.bodyActionProgress)) : 0,
      engineRpm: Number.isFinite(state.engineRpm) ? Math.max(0, state.engineRpm) : 900,
      gear: Number.isFinite(state.gear) ? Math.max(1, Math.trunc(state.gear)) : 1,
      throttle: Number.isFinite(state.throttle) ? Math.max(0, Math.min(1, state.throttle)) : 0,
      brake: Number.isFinite(state.brake) ? Math.max(0, Math.min(1, state.brake)) : 0,
      engineLoad: Number.isFinite(state.engineLoad) ? Math.max(0, Math.min(1.5, state.engineLoad)) : 0,
      wheelSlip: Number.isFinite(state.wheelSlip) ? Math.max(0, Math.min(1, state.wheelSlip)) : 0,
      shiftKick: Number.isFinite(state.shiftKick) ? Math.max(0, Math.min(1, state.shiftKick)) : 0,
      targetLateralOffset: Number.isFinite(state.targetLateralOffset) ? state.targetLateralOffset : 0,
      speed: Number.isFinite(state.speed) ? state.speed : 0,
      boost: Number.isFinite(state.boost) ? state.boost : 0,
      energy: Number.isFinite(state.energy) ? state.energy : 0,
      distance,
      trackDistance: Number.isFinite(state.trackDistance) ? state.trackDistance : distance,
      lap: Number.isFinite(state.lap) ? state.lap : 0,
      lapProgress: Number.isFinite(state.lapProgress) ? state.lapProgress : 0,
      shake: Number.isFinite(state.shake) ? state.shake : 0,
      position: Number.isFinite(state.position) ? state.position : 1,
      totalCars: Number.isFinite(state.totalCars) ? state.totalCars : 1,
      rivals: Array.isArray(state.rivals) ? state.rivals : [],
    };
    this.cityLane = lane;
    this.citySpeed = this.cityState.speed;
    this.cityEnergy = this.cityState.energy;
    this.cityDistance = distance;
    this.cityShake = this.cityState.shake;
    this.cityBoost = this.cityState.boost;
  }

  setFantasyRunnerState(state = {}) {
    this.fantasyRunnerState = { ...(this.fantasyRunnerState || {}), ...state };
    this.mirrorLake?.setState(this.fantasyRunnerState);
  }

  advanceFantasyRunner(dt = 1 / 60) {
    return this.mirrorLake?.advance(dt, this.fantasyRunnerState) || [];
  }

  getVehicleDebugState() {
    const vector = (value) => value?.toArray?.().map((n) => Number(n.toFixed(4))) || null;
    const countMeshes = (root, effectiveOnly = false) => {
      let count = 0;
      root?.traverse?.((node) => {
        if (!node.isMesh) return;
        if (!effectiveOnly) { count += 1; return; }
        let current = node;
        let visible = true;
        while (current) { visible = visible && current.visible !== false; current = current.parent; }
        if (visible) count += 1;
      });
      return count;
    };
    this.vehicleRoot?.updateMatrixWorld?.(true);
    this.camera?.updateMatrixWorld?.(true);
    const box = new THREE.Box3();
    if (this.glbVehicleRoot) box.setFromObject(this.glbVehicleRoot);
    const empty = box.isEmpty();
    const center = empty ? null : box.getCenter(new THREE.Vector3());
    const cameraPosition = this.camera?.getWorldPosition?.(new THREE.Vector3());
    return {
      glbLoadStatus: this.raceCarLoadStatus,
      activeVehicleType: this.islandCar ? 'sprite' : this.glbVehicleRoot?.visible ? 'glb' : 'fallback',
      visibleVehicleMeshCount: countMeshes(this.vehicleRoot, true),
      glbMeshCount: countMeshes(this.glbVehicleRoot),
      vehicleRootWorldPosition: vector(this.vehicleRoot?.getWorldPosition?.(new THREE.Vector3())),
      glbLocalPosition: vector(this.glbVehicleRoot?.position),
      glbScale: vector(this.glbVehicleRoot?.scale),
      boundingBoxMin: empty ? null : vector(box.min),
      boundingBoxMax: empty ? null : vector(box.max),
      boundingBoxSize: empty ? null : vector(box.getSize(new THREE.Vector3())),
      boundingBoxCenter: center ? vector(center) : null,
      cameraDistance: center && cameraPosition ? Number(cameraPosition.distanceTo(center).toFixed(4)) : null,
      cameraNear: this.camera?.near ?? null,
      cameraFar: this.camera?.far ?? null,
    };
  }

  getRacingWorldDebugState() {
    const vector = (value) => value?.toArray?.().map((number) => Number(number.toFixed(4))) || null;
    const carPosition = this.car?.getWorldPosition?.(new THREE.Vector3());
    const circuitPosition = this.raceCircuitRoot?.getWorldPosition?.(new THREE.Vector3());
    const collisionPosition = this.raceCircuitCollisionRoot?.getWorldPosition?.(new THREE.Vector3());
    return {
      mode: this.isRacingCircuitActive() ? 'world-space' : 'fallback-moving-road',
      racingSceneMode: this.racingSceneMode,
      trackDistance: Number((this.cityState?.trackDistance || 0).toFixed(3)),
      laneOffset: Number((this.cityLaneOffset || 0).toFixed(3)),
      vehicleHeading: Number.isFinite(this.cityState?.vehicleHeading)
        ? Number(this.cityState.vehicleHeading.toFixed(4)) : null,
      headingError: Number((this.cityState?.headingError || 0).toFixed(4)),
      yawRate: Number((this.cityState?.yawRate || 0).toFixed(4)),
      slipAngle: Number((this.cityState?.slipAngle || 0).toFixed(4)),
      steeringAssist: Number((this.cityState?.steeringAssist || 0).toFixed(3)),
      assistedSteer: Number((this.cityState?.assistedSteer || 0).toFixed(3)),
      curveSeverity: Number((this.cityState?.curveSeverity || 0).toFixed(3)),
      assistedControl: this.cityState?.assistedControl === true,
      sharedAssistWeight: Number((this.cityState?.sharedAssistWeight || 0).toFixed(3)),
      sharedCollisionRisk: Number((this.cityState?.sharedCollisionRisk || 0).toFixed(3)),
      sharedSafetyActive: this.cityState?.sharedSafetyActive === true,
      sharedPlayerSkill: Number((this.cityState?.sharedPlayerSkill || 0).toFixed(3)),
      bodyDifficulty: this.cityState?.bodyDifficulty || null,
      bodyActionProgress: Number((this.cityState?.bodyActionProgress || 0).toFixed(3)),
      powertrain: {
        rpm: Math.round(this.cityState?.engineRpm || 900),
        gear: this.cityState?.gear || 1,
        throttle: Number((this.cityState?.throttle || 0).toFixed(3)),
        brake: Number((this.cityState?.brake || 0).toFixed(3)),
        engineLoad: Number((this.cityState?.engineLoad || 0).toFixed(3)),
        wheelSlip: Number((this.cityState?.wheelSlip || 0).toFixed(3)),
      },
      targetLateralOffset: Number((this.cityState?.targetLateralOffset || 0).toFixed(3)),
      carWorldPosition: vector(carPosition),
      cameraWorldPosition: vector(this.camera?.getWorldPosition?.(new THREE.Vector3())),
      cameraClearanceMode: this.cityCameraClearanceMode || 'chase',
      cameraCollisionDistance: Number.isFinite(this.cityCameraCollisionDistance)
        ? Number(this.cityCameraCollisionDistance.toFixed(3))
        : null,
      cameraVisualHitDistance: Number.isFinite(this.cityCameraVisualHitDistance)
        ? Number(this.cityCameraVisualHitDistance.toFixed(3))
        : null,
      circuitWorldPosition: vector(circuitPosition),
      circuitWorldRotation: this.raceCircuitRoot
        ? [this.raceCircuitRoot.rotation.x, this.raceCircuitRoot.rotation.y, this.raceCircuitRoot.rotation.z]
          .map((number) => Number(number.toFixed(4)))
        : null,
      collisionWorldPosition: vector(collisionPosition),
      fallbackGuardRailCount: this.cityGuardRails?.filter((rail) => rail.visible).length || 0,
      safetySystem: this.racingSafetyStats || null,
      markings: {
        ...(this.racingMarkingStats || {}),
        runtimeGridSlots: this.racingStartGridRoot?.children?.length || 0,
      },
      renderer: {
        pixelRatio: this.renderer?.getPixelRatio?.() || 1,
        antialias: this.renderer?.getContextAttributes?.().antialias === true,
        drawingBuffer: [this.renderer?.domElement?.width || 0, this.renderer?.domElement?.height || 0],
        displaySize: [this.renderer?.domElement?.clientWidth || 0, this.renderer?.domElement?.clientHeight || 0],
      },
    };
  }

  getRacingOcclusionDebug() {
    if (!this.raceCircuitRoot || !this.car || !this.camera) return [];
    const camera = this.camera.getWorldPosition(new THREE.Vector3());
    const target = this.car.getWorldPosition(new THREE.Vector3());
    target.y += 0.42;
    const direction = target.clone().sub(camera);
    const targetDistance = direction.length();
    if (targetDistance <= 0.001) return [];
    const raycaster = new THREE.Raycaster(camera, direction.normalize(), 0.05, targetDistance - 0.05);
    return raycaster.intersectObject(this.raceCircuitRoot, true).slice(0, 12).map((hit) => ({
      name: hit.object?.name || '(unnamed)',
      distance: Number(hit.distance.toFixed(3)),
      point: hit.point.toArray().map((value) => Number(value.toFixed(3))),
    }));
  }

  getRacingNearbyGeometryDebug(radius = 4) {
    if (!this.raceCircuitRoot || !this.car) return [];
    const point = this.car.getWorldPosition(new THREE.Vector3());
    point.y += 0.45;
    const nearby = [];
    this.raceCircuitRoot.traverse((object) => {
      if (!object.isMesh || !object.visible) return;
      let current = object;
      while (current) {
        if (current === this.racingRivalsRoot) return;
        current = current.parent;
      }
      const box = new THREE.Box3().setFromObject(object);
      const distance = box.distanceToPoint(point);
      if (distance <= radius) {
        nearby.push({
          name: object.name || '(unnamed)',
          distance: Number(distance.toFixed(3)),
          min: box.min.toArray().map((value) => Number(value.toFixed(2))),
          max: box.max.toArray().map((value) => Number(value.toFixed(2))),
        });
      }
    });
    nearby.sort((a, b) => a.distance - b.distance);
    return nearby.slice(0, 40);
  }

  // ---------------- 水晶宝石 ----------------
  spawnCityTarget(spec) {
    const group = new THREE.Group();
    const laneIndex = Math.max(0, Math.min(2, Math.trunc((spec.lane ?? 0) + 1)));
    const aheadDistance = Math.max(8, Math.abs(spec.z || -12));
    const trackDistance = (this.cityState?.trackDistance || 0) + aheadDistance;
    const profile = getRacingTargetProfile(spec.type, spec.kind);
    let mesh;
    const prop = this.islandArt?.target(spec.type, spec.kind);
    if (prop) {
      group.add(prop);
    } else if (spec.type === 'coin') {
      mesh = this._cityCoin();
      group.add(mesh);
    } else if (spec.type === 'boost') {
      mesh = this._cityBoost();
      group.add(mesh);
    } else if (spec.type === 'sign') {
      mesh = this._citySign();
      group.add(mesh);
    } else if (spec.type === 'curve') {
      mesh = this._cityCurve();
      group.add(mesh);
    } else {
      mesh = this._cityObstacle(spec.kind);
      group.add(mesh);
    }
    this.scene.add(group);
    const t = {
      type: spec.type,
      kind: spec.kind || spec.type,
      lane: spec.lane ?? 0,
      laneIndex,
      z: spec.z || -12,
      relativeDistance: aheadDistance,
      trackDistance,
      lateralOffset: RACING_LANE_CENTERS[laneIndex],
      height: profile.height,
      halfLength: profile.halfLength,
      halfWidth: profile.halfWidth,
      speed: spec.speed || 1.8,
      mesh: group,
      dead: false,
      hit: false,
      spin: Math.random() * 1.8 + 0.6,
    };
    if (this.isRacingCircuitActive()) this._placeCityTargetOnTrack(t);
    else group.position.set(BASIC_RACING_LANE_CENTERS[laneIndex], t.height, spec.z || -12);
    this.cityTargets.push(t);
    return t;
  }

  _placeCityTargetOnTrack(target) {
    if (!target?.mesh) return;
    const transform = getRacingTrackObjectTransform(
      target.trackDistance || 0,
      target.laneIndex ?? 1,
      target.height || 0,
    );
    target.mesh.position.set(transform.position.x, transform.position.y, transform.position.z);
    target.mesh.rotation.set(0, transform.heading, transform.bankRadians);
  }

  _cityCoin() {
    const g = new THREE.Group();
    const coinMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd34f,
      emissive: 0xc87912,
      emissiveIntensity: 0.48,
      metalness: 0.72,
      roughness: 0.24,
    });
    const coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.1, 24),
      coinMaterial,
    );
    coin.rotation.x = Math.PI / 2;
    const mark = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.032, 10, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
    );
    mark.position.z = 0.056;
    g.add(coin, mark);
    return g;
  }

  _cityBoost() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.03, 1.15),
      new THREE.MeshStandardMaterial({ color: 0x102b39, emissive: 0x1db7e7, emissiveIntensity: 0.55, metalness: 0.28, roughness: 0.48 }),
    );
    g.add(base);
    const arrowMaterial = new THREE.MeshBasicMaterial({ color: 0x9deaff });
    for (let index = 0; index < 2; index += 1) {
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.46, 3), arrowMaterial);
      arrow.rotation.set(Math.PI / 2, 0, 0);
      arrow.position.set(0, 0.035, -0.25 + index * 0.42);
      g.add(arrow);
    }
    return g;
  }

  _citySign() {
    if (this.roadSignAsset) {
      const g = new THREE.Group();
      const sign = this._cloneModelInstance(this.roadSignAsset);
      sign.scale.setScalar(0.62);
      sign.rotation.y = Math.PI;
      g.add(sign);
      return g;
    }
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x8f9bb4, roughness: 0.8 }));
    post.position.y = -0.15;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.08), new THREE.MeshStandardMaterial({ color: 0x2c9fff, emissive: 0x154c8f, emissiveIntensity: 0.2 }));
    board.position.y = 0.35;
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    stripe.position.z = 0.05;
    stripe.position.y = 0.35;
    g.add(post); g.add(board); g.add(stripe);
    return g;
  }

  _cityCurve() {
    const g = new THREE.Group();
    const line = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.06, 8, 18, Math.PI), new THREE.MeshStandardMaterial({ color: 0xffc14d, emissive: 0xff9a2e, emissiveIntensity: 0.5 }));
    line.rotation.x = Math.PI / 2;
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    arrow.position.x = 0.38;
    arrow.rotation.z = -Math.PI / 2;
    g.add(line); g.add(arrow);
    return g;
  }

  _cityObstacle(kind = 'cone') {
    const g = new THREE.Group();
    if (kind === 'barrier') {
      const barrierAsset = this._settledAsset('barrier');
      if (barrierAsset) {
        this._styleKenneyAsset(barrierAsset, 'barrier');
        return this._makeGroundedAsset(barrierAsset, 4.0);
      }
    } else if (kind === 'sign') {
      return this._citySign();
    }
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 8), new THREE.MeshStandardMaterial({ color: 0xff8d3a, emissive: 0xa44b12, emissiveIntensity: 0.2 }));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    cap.position.y = 0.25;
    g.add(cone); g.add(cap);
    return g;
  }

  spawnTarget(spec) {
    const type = spec.type;
    const radius = TARGET_RADIUS[type] || 0.26;
    const col = TARGET_COLORS[type] || TARGET_COLORS.cloud;
    let mesh, geo;

    if (type === 'star') {
      const shape = makeStarShape(radius, radius * 0.46, 5);
      geo = new THREE.ExtrudeGeometry(shape, { depth: radius * 0.45, bevelEnabled: true, bevelThickness: radius * 0.1, bevelSize: radius * 0.1, bevelSegments: 2 });
      geo.center();
      mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col.color, emissive: col.emissive, emissiveIntensity: 0.55, metalness: 0.35, roughness: 0.28, transparent: true, opacity: 1 }));
    } else if (type === 'bubble') {
      geo = new THREE.SphereGeometry(radius, 26, 26);
      mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col.color, emissive: col.emissive, emissiveIntensity: 0.4, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.55 }));
    } else {
      geo = type === 'dark' ? new THREE.IcosahedronGeometry(radius, 0) : new THREE.DodecahedronGeometry(radius, 0);
      mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: col.color, emissive: col.emissive, emissiveIntensity: type === 'dark' ? 0.18 : 0.55,
        metalness: 0.25, roughness: type === 'dark' ? 0.65 : 0.18, flatShading: true,
        transparent: true, opacity: type === 'dark' ? 1 : 0.95,
      }));
    }

    // 仅给水晶宝石加淡淡的切面线（星星/气泡不加，避免杂乱）
    if (type !== 'bubble' && type !== 'star') {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 1),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: type === 'dark' ? 0.18 : 0.3 })
      );
      mesh.add(edges);
    }

    const base = new THREE.Vector3(spec.pos.x, spec.pos.y, spec.pos.z);
    mesh.position.copy(base);
    this.scene.add(mesh);

    const t = {
      id: _tid++, type, action: spec.action || null, prompt: spec.prompt || '',
      mesh, base, vel: new THREE.Vector3(spec.vel?.x || 0, spec.vel?.y || 0, spec.vel?.z || 0),
      radius, age: 0, life: spec.life || 10,
      lit: false, collected: false, progress: 0, dead: false, fade: 1, flash: 0,
      spin: (Math.random() * 2 - 1) * 1.4, bobAmp: 0.04 + Math.random() * 0.05, bobPhase: Math.random() * Math.PI * 2,
      scaleIn: 0,
    };
    this.targets.push(t);
    return t;
  }

  removeTarget(t) { t.dead = true; }

  updateTargets(dt) {
    for (const t of this.fantasyTargets) {
      if (t.dead) continue;
      t.progress += dt * 0.45;
      t.mesh.position.y = t.y + Math.sin(t.progress * 2.3) * 0.08;
      if (t.gate) t.mesh.rotation.y = Math.sin(t.progress * 1.4) * 0.035;
      else t.mesh.rotation.y += dt * 1.3;
      t.mesh.traverse((o) => {
        if (o.isSprite && o.material) o.material.rotation += dt * (t.gate ? 0.45 : 0.9);
      });
      t.mesh.scale.setScalar(t.gate ? 0.95 + Math.sin(t.progress * 2) * 0.025 : 0.85 + Math.sin(t.progress * 3) * 0.05);
      if (t.progress > 8) t.dead = true;
    }
    this.fantasyTargets = this.fantasyTargets.filter((t) => {
      if (t.dead) { this.scene.remove(t.mesh); return false; }
      return true;
    });

    for (const t of this.ninjaTargets) {
      if (t.dead) continue;
      t.progress += dt;
      t.mesh.rotation.z += dt * 1.8;
      t.mesh.position.y = t.y + Math.sin(t.progress * 3) * 0.05;
      if (t.type === 'attack') t.mesh.position.z += dt * 1.8;
      if (t.progress > 7) t.dead = true;
    }
    this.ninjaTargets = this.ninjaTargets.filter((t) => {
      if (t.dead) { this.scene.remove(t.mesh); return false; }
      return true;
    });

    for (const t of this.cityTargets) {
      if (t.dead) continue;
      if (this.isRacingCircuitActive()) {
        t.relativeDistance = getRacingRelativeDistance(
          t.trackDistance,
          this.cityState?.trackDistance || 0,
        );
        this._placeCityTargetOnTrack(t);
        const visual = t.mesh.children[0];
        if (visual && (t.type === 'coin' || t.type === 'boost')) {
          visual.rotation.y = getRacingRoadTargetVisualYaw(
            t.type,
            visual.rotation.y,
            dt,
            t.spin,
          );
        }
        if (t.relativeDistance < -12 || t.relativeDistance > 60) t.dead = true;
      } else {
        t.mesh.position.z += t.speed * dt * 4;
        if (t.type === 'coin') {
          t.mesh.rotation.y += dt * (2.8 + t.spin);
          t.mesh.position.y = t.height + Math.sin(performance.now() * 0.004 + t.trackDistance) * 0.08;
        }
        if (t.type !== 'coin' && t.type !== 'boost' && t.kind !== 'barrier') {
          t.mesh.rotation.y += dt * 2;
          t.mesh.rotation.x += dt * 0.4;
        }
        if (t.mesh.position.z > 4) t.dead = true;
      }
    }
    this.cityTargets = this.cityTargets.filter((t) => {
      if (t.dead) { this.scene.remove(t.mesh); return false; }
      return true;
    });

    for (const t of this.targets) {
      t.age += dt;
      t.base.addScaledVector(t.vel, dt);
      t.scaleIn = Math.min(1, t.scaleIn + dt * 3.5);
      const bob = Math.sin(t.age * 1.4 + t.bobPhase) * t.bobAmp;
      t.mesh.position.set(t.base.x, t.base.y + bob, t.base.z);
      t.mesh.rotation.y += t.spin * dt;
      t.mesh.rotation.x += t.spin * 0.4 * dt;

      let s = t.scaleIn;
      if (t.lit || t.collected) {
        t.fade -= dt * 1.8; s *= 1 + (1 - t.fade) * 0.6;
        t.mesh.material.opacity = Math.max(0, t.fade);
        if (t.fade <= 0) t.dead = true;
      } else if (t.age > t.life) {
        t.fade -= dt * 1.2;
        t.mesh.material.opacity = Math.max(0, t.fade) * (t.type === 'dark' ? 1 : 0.92);
        if (t.fade <= 0) t.dead = true;
      }
      if (t.flash > 0) { t.flash -= dt * 3; t.mesh.material.emissiveIntensity = 0.2 + Math.max(0, t.flash) * 1.4; }
      t.mesh.scale.setScalar(s);
      if (Math.abs(t.base.x) > 6 || t.base.y < -1 || t.base.y > 6 || Math.abs(t.base.z) > 6) t.dead = true;
    }
    const keep = [];
    for (const t of this.targets) {
      if (t.dead) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); }
      else keep.push(t);
    }
    this.targets = keep;
  }

  count(type) { return this.targets.filter((t) => t.type === type && !t.dead && !t.lit && !t.collected).length; }
  clearType(type) { for (const t of this.targets) if (t.type === type) t.dead = true; }
  reset() {
    for (const t of this.targets) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); }
    for (const t of this.cityTargets) { this.scene.remove(t.mesh); t.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    for (const t of this.fantasyTargets) { this.scene.remove(t.mesh); t.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    for (const t of this.ninjaTargets) { this.scene.remove(t.mesh); t.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    this.targets = [];
    this.cityTargets = [];
    this.fantasyTargets = [];
    this.ninjaTargets = [];
    this.cityCameraWorldPosition = null;
    this.cityCameraWorldFocus = null;
    this.cityCameraCollisionDistance = null;
    this.racingWorldTransform = null;
    this.fantasyRunnerState = null;
    this.mirrorLake?.reset?.();
  }

  project(vec3) {
    const v = vec3?.isVector3
      ? vec3.clone()
      : new THREE.Vector3(vec3?.x || 0, vec3?.y || 0, vec3?.z || 0);
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, behind: v.z > 1 };
  }

  setTheme(theme) {
    this.theme = theme;
    const city = theme === 'city';
    const fantasy = theme === 'fantasy';
    const ninja = theme === 'ninja';

    // 更新速度粒子系统主题
    if (this.speedParticles) {
      const themeColors = {
        city: { primary: 0x38BDF8, glow: 0x0EA5E9, particle: 0x6EE7B7 },
        fantasy: { primary: 0x1F9C9A, glow: 0xF2C66D, particle: 0xE58F87 },
        ninja: { primary: 0xFB923C, glow: 0xF97316, particle: 0xEF4444 }
      };
      this.speedParticles.setTheme(themeColors[theme] || themeColors.city);
      this.speedParticles.setEnabled(city);
    }

    if (this.ground) this.ground.visible = !city && !fantasy && !ninja;
    if (this.car) this.car.visible = city;
    if (city) {
      if (this.raceCarAssetSettled && !this.islandCar) applyVehicleRepresentation(this, this.carModelExternal === true);
      else {
        if (this.fallbackVehicleRoot) this.fallbackVehicleRoot.visible = false;
        if (this.glbVehicleRoot) this.glbVehicleRoot.visible = false;
      }
    }
    if (this.carGlow) this.carGlow.visible = city && this.raceCarAssetSettled;
    if (this.carWheels) this.carWheels.forEach((w) => { w.visible = city; });
    if (this.shoulderLeft) this.shoulderLeft.visible = city;
    if (this.shoulderRight) this.shoulderRight.visible = city;
    if (this.rumbleL) this.rumbleL.visible = city;
    if (this.rumbleR) this.rumbleR.visible = city;
    if (this.citySceneryRoot) this.citySceneryRoot.visible = city;
    if (this.fantasyRoot) this.fantasyRoot.visible = fantasy && !this.secondGame.sceneApplied;
    // 镜像湖场景与旧奇幻场景互斥
    if (this.mirrorLake) this.mirrorLake.setVisible(fantasy);
    if (this.secondGameRootGroup) this.secondGameRootGroup.visible = fantasy;
    if (this.ninjaRoot) this.ninjaRoot.visible = ninja;
    // 这些增强元素由旧实现直接挂在 scene 上，必须随主题显式切换。
    if (this.cyberBuildings) this.cyberBuildings.visible = city;
    if (this.neonFloorGrid) this.neonFloorGrid.visible = city;
    if (this.hologramBillboards) this.hologramBillboards.forEach((item) => { item.mesh.visible = city; });
    if (this.speedTunnel && !city) this.speedTunnel.visible = false;
    if (this.fantasyFog) this.fantasyFog.visible = false;
    if (this.floatingCrystals) this.floatingCrystals.forEach((item) => { item.mesh.visible = false; });
    if (this.magicStreams) this.magicStreams.forEach((item) => { item.mesh.visible = false; });
    if (this.tatamiFloor) this.tatamiFloor.visible = ninja;
    if (this.bambooWalls) this.bambooWalls.forEach((wall) => { wall.visible = ninja; });
    if (this.flameBoundaries) this.flameBoundaries.forEach((item) => {
      item.left.visible = ninja;
      item.right.visible = ninja;
      item.leftLight.visible = ninja;
      item.rightLight.visible = ninja;
    });
    if (this.paperLanterns) this.paperLanterns.forEach((item) => {
      item.mesh.visible = ninja;
      item.light.visible = ninja;
    });
    if (this.secondGameRootGroup) {
      if (this.secondPortalRing) this.secondPortalRing.visible = false;
      if (this.secondHeroHalo) this.secondHeroHalo.visible = fantasy;
      if (this.secondGameLights) this.secondGameLights.forEach((l) => { l.visible = false; });
    }
    if (this.shieldAura) this.shieldAura.material.opacity = ninja ? 0.0 : 0.0;
    if (this.ninjaWave) this.ninjaWave.material.opacity = ninja ? 0.0 : 0.0;
    if (this.centerBanner) this.centerBanner.visible = ninja;
    if (this.wallBeams) this.wallBeams.forEach((b) => { b.visible = ninja; });
    if (this.ninjaBacklights) this.ninjaBacklights.forEach((l) => { l.visible = ninja; });
    if (this.dojos) this.dojos.forEach((d) => { d.visible = ninja; });
    if (this.lanterns) this.lanterns.forEach((l) => { l.visible = ninja; });
    this._applyCityTrackVisibility();
    if (this.groundMat) {
      const c = theme === 'city' ? 0x05070C : theme === 'ninja' ? 0x0A0D12 : 0x0F131C;
      this.groundMat.color.setHex(c);
    }
    if (this.roadMat) {
      this.roadMat.color.setHex(theme === 'city' ? 0x161D2B : 0x1E2636);
      this.roadMat.roughness = city ? 0.92 : 0.78;
      this.roadMat.metalness = city ? 0.04 : 0.18;
      this.roadMat.envMapIntensity = city ? 0.18 : 0.65;
    }
    if (this.scene && this.scene.fog) {
      const fog = theme === 'city' ? 0x0A0D12 : theme === 'fantasy' ? 0x536B5B : theme === 'ninja' ? 0x161D2B : 0xe6eeff;
      this.scene.fog.color.setHex(fog);
      this.scene.fog.near = city ? 10 : fantasy ? 9 : 22;
      this.scene.fog.far = city ? 34 : fantasy ? 58 : 50;
    }
    if (this.bloomPass) {
      this.bloomPass.strength = city ? 0.42 : fantasy ? 0.38 : 0.5;
      this.bloomPass.radius = city ? 0.38 : fantasy ? 0.34 : 0.4;
      this.bloomPass.threshold = city ? 0.9 : fantasy ? 0.88 : 0.86;
    }
    if (this.renderer) {
      this.renderer.toneMappingExposure = city ? 0.88 : fantasy ? 0.94 : 1.15;
    }
    if (this.hemisphereLight) this.hemisphereLight.intensity = city ? 0.48 : fantasy ? 0.82 : 1.05;
    if (this.keyLight) this.keyLight.intensity = city ? 0.7 : fantasy ? 1.32 : 1.2;
    if (this.rimLight) this.rimLight.intensity = city ? 0.72 : fantasy ? 0.68 : 0.55;
    this._applySkyTheme();
    this._applyAvatarTheme();
    this._applySecondGameAssets();
    this._applySkyTheme();
    this._applyAvatarTheme();
  }

  render() {
    // 更新速度粒子系统
    if (this.speedParticles && this.theme === 'city' && this.cityState) {
      const deltaTime = 0.016; // 约60fps
      const normalizedSpeed = (this.cityState.speed || 0) * 0.5 + (this.cityState.boost || 0) * 0.5;
      this.speedParticles.update(deltaTime, normalizedSpeed);
      this._updateRacingWeather(deltaTime);
    }

    if (this.theme === 'city' && this.road) {
      const s = this.cityState || { lane: 0, speed: 0, boost: 0, energy: 0, shake: 0, distance: 0 };
      const now = performance.now();
      const roadSpeed = 0.012 * (1 + s.speed * 0.06 + s.boost * 0.08);
      const roadZ = -8;
      this.road.position.z = roadZ;
      this.centerLine.position.z = roadZ;
      this.laneLines.forEach((l) => { l.position.z = roadZ; l.material.opacity = 0.26 + s.boost * 0.16; });
      if (this.rumbleL) this.rumbleL.position.z = roadZ;
      if (this.rumbleR) this.rumbleR.position.z = roadZ;
      if (this.shoulderLeft) this.shoulderLeft.position.z = roadZ;
      if (this.shoulderRight) this.shoulderRight.position.z = roadZ;
      this._updateBlenderTrack(s);
      this._updateCityScenery(s);
      const laneIndex = Math.max(0, Math.min(2, Math.trunc(s.lane ?? 1)));
      const targetLaneOffset = Number.isFinite(s.lateralOffset)
        ? s.lateralOffset
        : RACING_LANE_CENTERS[laneIndex];
      this.cityLaneOffset = targetLaneOffset;
      this.cityLaneVelocity = Number.isFinite(s.lateralVelocity) ? s.lateralVelocity : 0;
      const laneOffset = this.cityLaneOffset;
      this.avatar.position.x = laneOffset;
      this.avatar.position.z = -0.35;
      if (this.car) {
        const speedScale = 1 + Math.min(1.5, s.speed * 0.26 + s.boost * 0.4);
        const paceRatio = THREE.MathUtils.clamp((s.forwardPace || 0) / 52, 0, 1);
        const roadRumble = (
          Math.sin((s.trackDistance || 0) * 2.7) * 0.0042
          + Math.sin((s.trackDistance || 0) * 9.4) * 0.0018
        ) * (0.22 + paceRatio * 0.78);
        const suspensionAmount = 0.003 + Math.min(0.004, s.speed * 0.0011);
        const shiftJolt = Math.sin(now * 0.032) * (s.shiftKick || 0) * 0.006;
        const bob = (Math.sin(now * 0.005) * suspensionAmount + roadRumble + shiftJolt) * 0.18;
        const worldDriving = !!(this.isRacingCircuitActive() && this.raceCircuitPose);
        const worldTransform = worldDriving
          ? getRacingVehicleTransform(s.trackDistance ?? s.distance ?? 0, laneOffset)
          : null;
        const suspension = worldTransform
          ? getRacingSuspensionPose(
            s.trackDistance ?? s.distance ?? 0,
            laneOffset,
            this.carSuspensionGeometry,
          )
          : null;
        const vehicleHeading = Number.isFinite(s.vehicleHeading)
          ? s.vehicleHeading
          : worldTransform?.heading;
        const roadPitch = suspension?.modelPitch || 0;
        const horizontalForward = Math.cos(roadPitch);
        const drivingTransform = worldTransform && Number.isFinite(vehicleHeading)
          ? {
            ...worldTransform,
            heading: vehicleHeading,
            tangent: {
              x: Math.sin(vehicleHeading) * horizontalForward,
              y: worldTransform.tangent.y,
              z: Math.cos(vehicleHeading) * horizontalForward,
            },
          }
          : worldTransform;
        this.racingWorldTransform = worldTransform;
        this.car.visible = true;
        if (worldTransform) {
          this.car.position.set(
            worldTransform.position.x,
            getRacingVehicleRideRootY(
              suspension.roadY,
              this.carWheelLowestLocalY,
              RACING_TYRE_CLEARANCE,
            ) + bob,
            worldTransform.position.z,
          );
        } else {
          this.car.position.set(laneOffset, this.carBaseY + bob, this.carBaseZ);
        }
        const steering = THREE.MathUtils.clamp(
          Number.isFinite(s.steeringAngle) ? s.steeringAngle : this.cityLaneVelocity * 0.06,
          -0.4,
          0.4,
        );
        this.islandCar?.userData.steer(steering);
        const cornerLoad = THREE.MathUtils.clamp(
          (s.yawRate || 0) * (0.038 + paceRatio * 0.055) - (s.slipAngle || 0) * 0.08,
          -0.14,
          0.14,
        );
        const targetRoll = worldTransform
          ? suspension.modelRoll + cornerLoad + (s.shake || 0) * 0.012
          : -steering * 0.18 + (s.shake || 0) * 0.012;
        const targetYaw = worldTransform
          ? getRacingVehicleVisualYaw(vehicleHeading, 0, !this.carModelExternal)
          : steering + this.cityTrackCurveYaw * 0.35;
        const targetPitch = worldTransform
          ? roadPitch
            - THREE.MathUtils.clamp((s.longitudinalAcceleration || 0) * 0.0038, -0.065, 0.065)
            + roadRumble * 0.55
            + (s.shiftKick || 0) * 0.012
            - s.boost * 0.006
          : -0.01 - s.boost * 0.006;
        this.carVisualRoll = THREE.MathUtils.lerp(this.carVisualRoll, targetRoll, 0.12);
        this.carVisualYaw = worldTransform ? targetYaw : THREE.MathUtils.lerp(this.carVisualYaw, targetYaw, 0.12);
        this.carVisualPitch = THREE.MathUtils.lerp(this.carVisualPitch, targetPitch, 0.1);
        this.car.rotation.set(this.carVisualPitch, this.carVisualYaw, this.carVisualRoll);
        const scale = 1 + s.boost * 0.04;
        this.car.scale.setScalar(scale);
        if (this.carGlow && !this.carModelExternal) {
          const baseGlow = 0.18;
          const boostGlow = 0.48;
          this.carGlow.material.opacity = baseGlow + s.boost * boostGlow;
        }
        if (this.carUnderGlow && !this.carModelExternal) this.carUnderGlow.material.opacity = 0.12 + s.boost * 0.28;
        if (this.tailFlame) {
          this.tailFlame.material.opacity = Math.max(0, (s.boost - 0.18) * 0.75);
          this.tailFlame.scale.set(0.7 + s.boost * 0.25, 0.75 + s.boost * 0.35, 0.7 + s.boost * 0.25);
        }
        if (this.speedTrail) {
          this.speedTrail.visible = s.speed > 0.95 || s.boost > 0.22;
          this.speedTrail.children.forEach((streak, i) => {
            const a = Math.max(0, (s.speed - 0.75) * 0.075 + s.boost * 0.1 - i * 0.012);
            streak.material.opacity = a;
          });
        }
        if (this.carWheels?.length) {
          this.carWheelSpin -= Math.max(0, s.forwardPace || 0) * 0.016 / 0.34;
          this.carWheels.forEach((wheel) => {
            const corner = wheel.userData.racingCorner;
            const baseY = Number.isFinite(wheel.userData.suspensionBaseY)
              ? wheel.userData.suspensionBaseY : wheel.position.y;
            const scaleY = Math.max(0.001, wheel.userData.suspensionScaleY || 1);
            const contactOffset = suspension?.wheelOffsets?.[corner] || 0;
            wheel.position.y = baseY + (contactOffset - bob) / scaleY;
            wheel.rotation.x = this.carWheelSpin;
            wheel.rotation.y = wheel.userData.frontWheel ? -steering * 0.72 : 0;
          });
        }
        if (this.bloomPass) this.bloomPass.strength = 0.5 + s.boost * 0.3;
        const targetCameraFov = 52 + paceRatio * 10 + s.boost * 2;
        this.cityCameraFov = THREE.MathUtils.lerp(this.cityCameraFov, targetCameraFov, 0.06);
        if (worldTransform) {
          const chase = getRacingChaseFrame(drivingTransform, {
            chaseDistance: 3.78 + paceRatio * 0.2 + s.boost * 0.1,
            cameraHeight: 1.52 + s.boost * 0.04 + roadRumble * 0.16,
            lookAhead: 5.8 + paceRatio * 1.2,
            focusHeight: 0.64,
          });
          const lowClearanceChase = getRacingChaseFrame(drivingTransform, {
            chaseDistance: 3.78 + paceRatio * 0.2 + s.boost * 0.1,
            cameraHeight: 1.03,
            lookAhead: 5.8 + paceRatio * 1.2,
            focusHeight: 0.58,
          });
          const desired = new THREE.Vector3(chase.position.x, chase.position.y, chase.position.z);
          const lowClearanceDesired = new THREE.Vector3(
            lowClearanceChase.position.x,
            lowClearanceChase.position.y,
            lowClearanceChase.position.z,
          );
          const desiredFocus = new THREE.Vector3(chase.focus.x, chase.focus.y, chase.focus.z);
          if (!this.cityCameraWorldPosition || this.cityCameraWorldPosition.distanceTo(desired) > 28) {
            this.cityCameraWorldPosition = desired.clone();
            this.cityCameraWorldFocus = desiredFocus.clone();
            this.cityCameraCollisionDistance = null;
          } else {
            // The camera target moves roughly half a metre every rendered
            // frame at race pace. A slow cinematic lerp accumulated several
            // metres of trailing error and made the player's car look tiny.
            // Follow the moving reference frame promptly while keeping enough
            // damping to avoid transmitting pose jitter to the camera.
            this.cityCameraWorldPosition.lerp(desired, 0.52);
            this.cityCameraWorldFocus.lerp(desiredFocus, 0.42);
          }
          // Occlusion must retract toward the car, never toward the look-ahead
          // target (which sits several metres in front and could put the
          // camera ahead of the vehicle inside tunnels).
          const cameraCollisionAnchor = new THREE.Vector3(
            worldTransform.position.x,
            worldTransform.position.y + 0.76,
            worldTransform.position.z,
          );
          this.camera.position.copy(this._resolveRacingCameraOcclusion(
            this.cityCameraWorldPosition.clone(),
            cameraCollisionAnchor,
            lowClearanceDesired,
          ));
          this.camera.fov = this.cityCameraFov;
          this.camera.up.set(0, 1, 0);
          this.camera.lookAt(this.cityCameraWorldFocus);
          this.camera.rotateZ(-cornerLoad * 0.055);
          if (this.keyLight) {
            this.keyLight.position.set(
              worldTransform.position.x - 8,
              worldTransform.position.y + 12,
              worldTransform.position.z + 8,
            );
            this.keyLight.target.position.set(
              worldTransform.position.x,
              worldTransform.position.y,
              worldTransform.position.z,
            );
            this.keyLight.target.updateMatrixWorld(true);
          }
          if (this.skyDome) this.skyDome.position.copy(this.camera.position);
          if (this.racingRain) this.racingRain.position.copy(worldTransform.position);
          if (this.speedParticles?.particles) {
            this.speedParticles.particles.position.copy(worldTransform.position);
            this.speedParticles.particles.rotation.y = vehicleHeading;
          }
        } else {
          const targetCameraX = laneOffset + this.cityTrackCurveOffset * 0.12;
          const targetCameraZ = 3.15 - s.speed * 0.12 - s.boost * 0.1;
          this.cityCameraX = THREE.MathUtils.lerp(this.cityCameraX, targetCameraX, 0.055);
          this.cityCameraZ = THREE.MathUtils.lerp(this.cityCameraZ, targetCameraZ, 0.065);
          this.camera.position.set(this.cityCameraX, 1.92 + s.boost * 0.035, this.cityCameraZ);
          this.camera.lookAt(laneOffset + this.cityTrackCurveOffset * 0.2, 0.72, -4.35);
          this.camera.fov = this.cityCameraFov;
        }
        this.camera.updateProjectionMatrix();
        if (this.roadTexture) this.roadTexture.offset.y = (this.roadTexture.offset.y - 0.0045 * speedScale) % 1;
      }
      if (this.shadow) this.shadow.position.x = laneOffset;
      this._updateCityRoadCurve(s);
    } else {
      const fantasy = this.theme === 'fantasy';
      if (fantasy) {
        const runner = this.fantasyRunnerState || {};
        const speedRatio = THREE.MathUtils.clamp(((runner.speed || 8.2) - 8.2) / 5.4, 0, 1);
        const laneX = [-1.45, 0, 1.45][Math.max(0, Math.min(2, runner.lane ?? 1))] || 0;
        const distance = runner.distance || 0;
        const danger = THREE.MathUtils.clamp(runner.danger || 0, 0, 1);
        const stumble = runner.stumble || 0;
        const targetX = laneX * 0.065 + Math.sin(distance * 0.022) * 0.08;
        this.fantasyCameraX = THREE.MathUtils.lerp(this.fantasyCameraX, targetX, 0.07);
        this.fantasyCameraY = THREE.MathUtils.lerp(this.fantasyCameraY, 2.2 + speedRatio * 0.08, 0.05);
        this.fantasyCameraZ = THREE.MathUtils.lerp(this.fantasyCameraZ, 5.45 - speedRatio * 0.28, 0.05);
        this.fantasyCameraFov = THREE.MathUtils.lerp(this.fantasyCameraFov, 55 + speedRatio * 5 + danger * 1.5, 0.06);
        this.camera.fov = this.fantasyCameraFov;
        this.camera.position.set(
          this.fantasyCameraX + (stumble ? Math.sin(performance.now() * 0.04) * stumble * 0.045 : 0),
          this.fantasyCameraY,
          this.fantasyCameraZ
        );
        this.camera.lookAt(laneX * 0.045, 0.82, -7.2);
        this.camera.rotation.z += Math.sin(distance * 0.022) * 0.012;
      } else {
        this.camera.fov = 40;
        this.camera.position.set(0, 1.55, 4.7);
        this.camera.lookAt(0, 1.05, 0);
      }
      this.camera.updateProjectionMatrix();
    }
    if (this.theme === 'fantasy') this._renderFantasy();
    if (this.theme === 'ninja') this._renderNinja();
    if (this.islandArt && this.theme === 'city') this.islandArt.update(this, this.cityState || {});
    this.renderer.render(this.scene, this.camera);
  }

  _updateCityRoadCurve(s) {
    if (!this.road || !this.scene) return;
    if (this.isRacingCircuitActive()) return;
    if (this.racingSceneMode === 'basic') {
      this.cityTrackCurveOffset = THREE.MathUtils.lerp(this.cityTrackCurveOffset, 0, 0.22);
      this.cityTrackCurveYaw = THREE.MathUtils.lerp(this.cityTrackCurveYaw, 0, 0.22);
      if (this.cityTrackRoot) {
        this.cityTrackRoot.position.x = this.cityTrackCurveOffset;
        this.cityTrackRoot.rotation.y = this.cityTrackCurveYaw;
      }
      this.cityRoadOffset = this.cityTrackCurveOffset;
      return;
    }
    const curve = Math.sin((s.distance || 0) * 0.03) * 0.55;
    const tilt = curve * 0.08 + (s.boost || 0) * 0.015;
    if (this.cityTrackReady && this.cityTrackRoot) {
      const targetOffset = curve * 0.28;
      const targetYaw = curve * 0.006;
      this.cityTrackCurveOffset = THREE.MathUtils.lerp(this.cityTrackCurveOffset, targetOffset, 0.035);
      this.cityTrackCurveYaw = THREE.MathUtils.lerp(this.cityTrackCurveYaw, targetYaw, 0.035);
      this.cityTrackRoot.position.set(this.cityTrackCurveOffset, 0, 0);
      this.cityTrackRoot.rotation.set(0, this.cityTrackCurveYaw, 0);
      this.cityRoadOffset = this.cityTrackCurveOffset;
      return;
    }
    this.road.rotation.z = tilt;
    this.centerLine.rotation.z = tilt;
    this.laneLines.forEach((l) => { l.rotation.z = tilt; });
    if (this.rumbleL) this.rumbleL.rotation.z = tilt;
    if (this.rumbleR) this.rumbleR.rotation.z = tilt;
    this.cityRoadOffset = curve;
  }

  _renderFantasy() {
    if (!this.fantasyRoot) return;
    const t = performance.now() * 0.0003;
    this.fantasyRoot.rotation.y = Math.sin(t * 0.35) * 0.03;
    this.fantasyRoot.position.y = Math.sin(t * 1.6) * 0.04;
    if (this.secondPortalRing) this.secondPortalRing.rotation.z = t * 0.65;
    if (this.secondHeroHalo) this.secondHeroHalo.rotation.z = -t * 0.45;
    if (this.secondRouteGuide) {
      this.secondRouteGuide.children.forEach((marker, i) => {
        if (marker.material) marker.material.opacity = 0.42 + Math.sin(t * 8 - i * 0.7) * 0.25;
      });
    }
    if (this.secondFallbackHero?.visible) {
      this.secondFallbackHero.position.y = 0.04 + Math.sin(t * 5) * 0.025;
      this.secondFallbackHero.rotation.y = Math.sin(t * 2) * 0.08;
    }
    if (this.secondGameLights) this.secondGameLights.forEach((l, i) => { l.position.y = 1.02 + Math.sin(t * 4 + i) * 0.08; });
    if (this.secondGameRibbons) this.secondGameRibbons.forEach((r, i) => { r.rotation.z = t * (0.35 + i * 0.04); });
    if (this.posterBackdrop) this.posterBackdrop.material.opacity = this.secondGame.sceneApplied ? 0.12 : 0.88;
    if (this.posterSkylines) this.posterSkylines.forEach((b, i) => { b.position.y = Math.sin(t * 2 + i) * 0.04; });
    if (this.secondSkylineModels) this.secondSkylineModels.forEach((b, i) => { b.position.y = 0.02 + Math.sin(t * 1.6 + i) * 0.025; });
    if (this.secondPortalSprite?.material) this.secondPortalSprite.material.rotation = t * 0.82;
    if (this.secondHeroGroundGlow?.material) {
      const pulse = 0.28 + Math.sin(t * 5.5) * 0.05;
      this.secondHeroGroundGlow.material.opacity = pulse;
      this.secondHeroGroundGlow.scale.set(2.4 + pulse, 2.4 + pulse, 1);
    }

    // 更新增强奇幻场景元素
    FantasyScenery.updateFantasyFog(this.fantasyFog, 0.016, 1.0);
    FantasyScenery.updateFloatingCrystals(this.floatingCrystals, t * 1000);
    FantasyScenery.updateMagicStreams(this.magicStreams, t * 1000);
  }

  _renderNinja() {
    if (!this.ninjaRoot) return;
    const t = performance.now() * 0.0004;
    this.ninjaRoot.rotation.y = Math.sin(t * 0.6) * 0.05;
    this.ninjaRoot.position.y = Math.sin(t * 2.5) * 0.05;
    if (this.shieldAura) {
      const pulse = this.ninjaPulse || 0;
      this.shieldAura.scale.setScalar(1 + pulse * 0.45);
      this.shieldAura.material.opacity = Math.min(1, 0.18 + pulse * 0.72);
      this.shieldAura.material.emissiveIntensity = 1 + pulse * 1.4;
    }
    if (this.ninjaWave) {
      const wave = this.ninjaPulse || 0;
      this.ninjaWave.scale.setScalar(1 + wave * 0.7);
      this.ninjaWave.material.opacity = Math.max(0, wave * 0.85);
    }
    if (this.centerBanner) this.centerBanner.rotation.z = Math.sin(t * 1.3) * 0.02;
    if (this.ninjaBacklights) this.ninjaBacklights.forEach((l, i) => { l.material.opacity = 0.18 + Math.sin(t * 3 + i) * 0.08 + (this.ninjaPulse || 0) * 0.35; });

    // 更新增强忍者场景元素
    NinjaScenery.updateFlameBoundaries(this.flameBoundaries, 0.016, t * 1000);
    NinjaScenery.updatePaperLanterns(this.paperLanterns, t * 1000);
  }

  /**
   * 触发动作爆发特效
   * @param {string} actionType - 动作类型 (punch, kick, jump等)
   * @param {Object} position2D - 2D屏幕位置 {x, y} (可选)
   */
  triggerActionBurst(actionType, position2D = null) {
    if (!this.actionBurstEffect) return;

    // 获取主题色
    const themeColors = {
      city: { primary: 0x38BDF8, glow: 0x0EA5E9, particle: 0x6EE7B7 },
      fantasy: { primary: 0x1F9C9A, glow: 0xF2C66D, particle: 0xE58F87 },
      ninja: { primary: 0xFB923C, glow: 0xF97316, particle: 0xEF4444 }
    };
    const theme = themeColors[this.theme] || themeColors.city;

    // 确定3D位置
    let position3D;
    if (position2D && this.avatar) {
      // 使用Avatar位置加上偏移
      position3D = new THREE.Vector3(
        this.avatar.position.x,
        this.avatar.position.y + 1.2,
        this.avatar.position.z
      );
    } else if (this.avatar) {
      // 默认使用Avatar中心位置
      position3D = new THREE.Vector3(
        this.avatar.position.x,
        this.avatar.position.y + 1.0,
        this.avatar.position.z
      );
    } else {
      // 后备位置
      position3D = new THREE.Vector3(0, 1, 0);
    }

    // 触发粒子爆发
    this.actionBurstEffect.trigger(actionType, position3D, theme);
  }
}
