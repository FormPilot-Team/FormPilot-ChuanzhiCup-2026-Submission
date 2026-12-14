import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { growthVisualState } from './metaverse-growth.js';
import { profileForMetaverseState } from './metaverse-state.js';

const ASSET_ROOT = '../assets/mirror_lake/';
const STAGE_NAMES = ['初生元境', '微光浮岛', '绿意新境', '共鸣城邦', '云霞之境', '极光元境'];

function seeded(index, salt = 0) {
  const value = Math.sin(index * 9283.31 + salt * 77.17) * 43758.5453;
  return value - Math.floor(value);
}

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((item) => item.dispose?.());
    else child.material?.dispose?.();
  });
}

function createGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.2, 'rgba(170,244,255,.9)');
  gradient.addColorStop(0.52, 'rgba(113,173,255,.28)');
  gradient.addColorStop(1, 'rgba(113,173,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 96, 96);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFlowingWaterMaterial(source) {
  const foam = source.name.toLowerCase().includes('foam');
  const color = source.color?.clone?.() || new THREE.Color(0x49bfff);
  const material = new THREE.ShaderMaterial({
    name: source.name,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color },
      uHighlight: { value: new THREE.Color(foam ? 0xe8fbff : 0xa8efff) },
      uOpacity: { value: foam ? 0.92 : 0.82 },
      uFoam: { value: foam ? 1 : 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vLocalPosition;
      varying vec3 vLocalNormal;
      varying float vWave;
      void main() {
        vec3 animated = position;
        float horizontal = smoothstep(0.55, 0.9, abs(normal.y));
        float verticalWave = sin(position.y * 11.0 - uTime * 4.8 + position.x * 7.0);
        float surfaceWave = sin(position.z * 13.0 + uTime * 3.6 + position.x * 5.0);
        float wave = mix(verticalWave, surfaceWave, horizontal);
        animated += normal * wave * 0.008;
        vLocalPosition = position;
        vLocalNormal = normal;
        vWave = wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(animated, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uHighlight;
      uniform float uOpacity;
      uniform float uFoam;
      varying vec3 vLocalPosition;
      varying vec3 vLocalNormal;
      varying float vWave;
      void main() {
        float horizontal = smoothstep(0.55, 0.9, abs(vLocalNormal.y));
        float falling = sin(vLocalPosition.y * 17.0 - uTime * 6.2 + vLocalPosition.x * 7.0);
        float channel = sin(vLocalPosition.z * 15.0 + uTime * 4.4 + vLocalPosition.x * 4.0);
        float crossFlow = sin(vLocalPosition.x * 19.0 + vLocalPosition.z * 11.0 + uTime * 1.7);
        float primary = mix(falling, channel, horizontal);
        float streak = smoothstep(0.18, 0.92, primary * 0.64 + crossFlow * 0.22 + vWave * 0.2);
        float shimmer = 0.12 + streak * 0.68 + uFoam * 0.18;
        vec3 finalColor = mix(uColor, uHighlight, clamp(shimmer, 0.0, 0.92));
        float alpha = uOpacity * mix(0.68, 0.98, clamp(streak + uFoam * 0.25, 0.0, 1.0));
        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
  });
  material.color = material.uniforms.uColor.value;
  material.userData.goodColor = color.getHex();
  return material;
}

export class MetaverseIslandView {
  constructor(canvas) {
    this.canvas = canvas;
    this.viewport = canvas.parentElement;
    this.heroImages = [...(this.viewport?.querySelectorAll('.metaverse-hero-image') || [])];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40);
    this.camera.position.set(0, 0.15, 9.9);
    this.clock = new THREE.Clock();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(2, 2);
    this.motion = new THREE.Vector2();
    this.drag = { active: false, moved: false, startX: 0, startY: 0, x: 0, y: 0 };
    // 拖动旋转视角的持久状态（含惯性速度）
    this.spin = { x: 0, y: 0, vx: 0, vy: 0 };
    this._assetPromises = new Map();
    this._stateModelPromises = new Map();
    this.stateModels = new Map();
    this.activeStateModel = null;
    this._islandMats = { grass: [], rock: [], foliage: [], bark: [], water: [], flowers: [], road: [] };
    this.waterMeshes = [];
    this.waterShaders = [];
    this.modelReady = false;
    this.hotspots = [];
    this.glints = [];
    this.waterParticles = null;
    this.waterPositions = null;
    this.weatherParticles = null;
    this.weatherPhases = [];
    this.stateKey = 'good';
    this.stateVisual = profileForMetaverseState('good');
    this.visible = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this._buildLights();
    this._buildDepthScene();
    this._buildIsland();
    this.setVisualState('good');
    this._bindInteraction();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.viewport);
    this.visibilityObserver = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }, { threshold: 0.02 });
    this.visibilityObserver.observe(this.viewport);
    this.resize();
  }

  _buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xdaf6ff, 0x5d4b96, 2.1));
    const key = new THREE.DirectionalLight(0xfff0d8, 3.4);
    key.position.set(-3, 5, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 24;
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    this.scene.add(key);
    const rim = new THREE.PointLight(0x72e8ff, 16, 16);
    rim.position.set(3.2, 1.8, 4.2);
    this.scene.add(rim);
  }

  _buildDepthScene() {
    const glowTexture = createGlowTexture();
    this.glowTexture = glowTexture;
    this._buildWaterfall(glowTexture);
    this._buildGlints(glowTexture);
    this._buildWeatherParticles(glowTexture);
    this._buildHotspots();
  }

  _buildWaterfall(texture) {
    const count = 58;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (seeded(i, 4) - 0.5) * 0.92;
      positions[i * 3 + 1] = seeded(i, 5) * 0.28;
      positions[i * 3 + 2] = (seeded(i, 6) - 0.5) * 0.38;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xb9f8ff,
      map: texture,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      size: 0.095,
      sizeAttenuation: true,
    });
    this.waterParticles = new THREE.Points(geometry, material);
    this.waterParticles.position.set(0.58, -0.18, 1.34);
    this.waterPositions = positions;
    this.root.add(this.waterParticles);
  }

  _buildGlints(texture) {
    for (let i = 0; i < 22; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: texture,
        color: i % 3 === 0 ? 0xc29cff : 0x9ef7ff,
        transparent: true,
        opacity: 0.2 + seeded(i, 9) * 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set((seeded(i, 10) - 0.5) * 6.5, (seeded(i, 11) - 0.5) * 3.8, -0.4 + seeded(i, 12));
      const size = 0.08 + seeded(i, 13) * 0.2;
      sprite.scale.setScalar(size);
      sprite.userData = { baseY: sprite.position.y, phase: seeded(i, 14) * Math.PI * 2, size };
      this.root.add(sprite);
      this.glints.push(sprite);
    }
  }

  _buildWeatherParticles(texture) {
    const count = 58;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (seeded(i, 20) - 0.5) * 6.8;
      positions[i * 3 + 1] = (seeded(i, 21) - 0.5) * 4.2;
      positions[i * 3 + 2] = 0.25 + seeded(i, 22) * 1.2;
      this.weatherPhases.push(seeded(i, 23) * Math.PI * 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xaaf7ff,
      map: texture,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      size: 0.085,
      sizeAttenuation: true,
    }));
    this.weatherParticles = points;
    this.root.add(points);
  }

  _buildHotspots() {
    const points = [
      { key: 'shoulder', label: '肩颈活力 76', color: 0xb58cff, position: [-1.72, 0.72, 1.25] },
      { key: 'core', label: '核心稳定 68', color: 0xffd37b, position: [1.5, 0.18, 1.2] },
      { key: 'balance', label: '左右平衡 72', color: 0x78ead6, position: [1.5, -1.12, 1.15] },
      { key: 'growth', label: '元境活力持续成长', color: 0x7eeeff, position: [-1.28, -1.12, 1.1] },
    ];
    points.forEach((item) => {
      const group = new THREE.Group();
      const material = new THREE.MeshBasicMaterial({ color: item.color, transparent: true, opacity: 0.82, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 8, 40), material);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), material.clone());
      const hitArea = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 12, 8),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      group.add(ring, core, hitArea);
      group.position.set(...item.position);
      group.userData = { ...item, ring, core, hitArea };
      hitArea.userData.hotspot = group;
      this.root.add(group);
      this.hotspots.push(group);
    });
  }

  async _loadModel(path) {
    if (!this._assetPromises.has(path)) {
      const url = new URL(`${ASSET_ROOT}${path}`, import.meta.url).href;
      const loader = new GLTFLoader();
      this._assetPromises.set(path, loader.loadAsync(url).then((gltf) => gltf.scene));
    }
    return this._assetPromises.get(path);
  }

  // 加载 GLB 并按包围盒归一化到目标高度，底部中心对齐到 holder 原点（尺寸可预期，避免猜 scale）
  async _placeAssetSized(parent, path, options = {}) {
    try {
      const source = await this._loadModel(path);
      const model = source.clone(true);
      model.traverse((object) => {
        if (!object.isMesh || !object.material) return;
        object.castShadow = true;
        object.receiveShadow = true;
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        const cloned = mats.map((m) => {
          const c = m.clone();
          if (c.color && options.tint) c.color.lerp(new THREE.Color(options.tint), options.tintAmount ?? 0.2);
          if ('roughness' in c) c.roughness = options.roughness ?? Math.max(0.6, c.roughness ?? 0.8);
          return c;
        });
        object.material = Array.isArray(object.material) ? cloned : cloned[0];
        if (options.collect) this._islandMats[options.collect].push(...cloned.filter((c) => c.color));
      });
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3(); box.getSize(size);
      const center = new THREE.Vector3(); box.getCenter(center);
      const s = (options.targetHeight ?? 1) / (size.y || 1);
      model.scale.setScalar(s);
      model.position.set(-center.x * s, -box.min.y * s, -center.z * s);
      const holder = new THREE.Group();
      const [x = 0, y = 0, z = 0] = options.position ?? [];
      holder.position.set(x, y, z);
      if (options.rotationY) holder.rotation.y = options.rotationY;
      holder.add(model);
      parent.add(holder);
      return holder;
    } catch (err) {
      console.warn('[MetaverseIsland] 资源加载失败', path, err);
      return null;
    }
  }

  // 程序化迷你浮岛（岩石倒锥 + 草盘），作为卫星小岛
  _buildMiniIsland(scale) {
    const g = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d6ba0, flatShading: true, roughness: 0.95 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.15, 6), rockMat);
    cone.rotation.x = Math.PI;
    cone.position.y = -0.55;
    g.add(cone);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x66c97a, flatShading: true, roughness: 0.85 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.57, 0.2, 7), grassMat);
    disc.position.y = 0.1;
    g.add(disc);
    this._islandMats.rock.push(rockMat);
    this._islandMats.grass.push(grassMat);
    g.scale.setScalar(scale);
    return g;
  }

  // Load the Blender-authored island while the state artwork acts as a loading fallback.
  _buildIsland() {
    const island = new THREE.Group();
    island.name = 'MetaverseDisplay';
    this.island = island;
    this.root.add(island);
    this.viewport.classList.add('has-3d-island');
    void this._activateStateModel(this.stateKey);
  }

  async _loadStateModel(key) {
    const state = profileForMetaverseState(key);
    if (!this._stateModelPromises.has(state.key)) {
      const loadPromise = (async () => {
        const url = new URL(state.modelUrl, import.meta.url).href;
        const gltf = await new GLTFLoader().loadAsync(url);
        const model = gltf.scene;
        if (!model.getObjectByName('MetaverseStateRoot')) {
          throw new Error(`MetaverseStateRoot is missing from ${state.key}`);
        }

        const materialCache = new Map();
        model.traverse((object) => {
          if (!object.isMesh) return;
          object.castShadow = true;
          object.receiveShadow = true;
          const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
          const materials = sourceMaterials.map((source) => {
            if (!materialCache.has(source.uuid)) materialCache.set(source.uuid, source.clone());
            return materialCache.get(source.uuid);
          });
          object.material = Array.isArray(object.material) ? materials : materials[0];
        });

        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const scale = 4.96 / Math.max(size.y, 0.001);
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, -center.y * scale - 0.08, -center.z * scale);
        model.rotation.y = -0.04;
        model.name = `MetaverseState_${state.key}`;
        model.visible = false;
        this.island.add(model);
        model.updateMatrixWorld(true);
        this.stateModels.set(state.key, model);
        return model;
      })().catch((error) => {
        this._stateModelPromises.delete(state.key);
        throw error;
      });
      this._stateModelPromises.set(state.key, loadPromise);
    }
    return this._stateModelPromises.get(state.key);
  }

  async _activateStateModel(key) {
    const state = profileForMetaverseState(key);
    this.canvas.dataset.loadingState = state.key;
    try {
      const model = await this._loadStateModel(state.key);
      if (this.stateKey !== state.key) return;
      this.stateModels.forEach((candidate, candidateKey) => {
        candidate.visible = candidateKey === state.key;
      });
      this.activeStateModel = model;
      this.modelReady = true;
      this.canvas.dataset.ready = 'true';
      this.canvas.dataset.modelState = state.key;
      delete this.canvas.dataset.loadingState;
      this.viewport.classList.add('island-model-ready');
      this.viewport.classList.remove('island-model-error');
    } catch (error) {
      if (!this.activeStateModel) {
        this.canvas.dataset.ready = 'fallback';
        this.viewport.classList.remove('island-model-ready');
      }
      delete this.canvas.dataset.loadingState;
      this.viewport.classList.add('island-model-error');
      console.warn(`[MetaverseIsland] ${state.key} model failed to load`, error);
    }
  }

  _bindInteraction() {
    const updatePointer = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.motion.set(this.pointer.x, this.pointer.y);
    };

    this.canvas.addEventListener('pointerdown', (event) => {
      updatePointer(event);
      this.drag = { active: true, moved: false, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture?.(event.pointerId);
      this.canvas.classList.add('is-dragging');
      this.viewport.classList.add('has-dragged');
    });

    this.canvas.addEventListener('pointermove', (event) => {
      updatePointer(event);
      if (this.drag.active) {
        const dx = event.clientX - this.drag.x;
        const dy = event.clientY - this.drag.y;
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
        this.drag.moved ||= Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY) > 5;
        // 拖动即真正旋转 3D 元境（累积目标角 + 记录惯性速度）
        this.spin.vy = dx * 0.0052;
        this.spin.vx = dy * 0.0034;
        this.spin.y = THREE.MathUtils.clamp(this.spin.y + this.spin.vy, -2.8, 2.8);
        this.spin.x = THREE.MathUtils.clamp(this.spin.x + this.spin.vx, -0.6, 0.6);
      }
      this._updateCursor();
    });

    const finishPointer = (event) => {
      if (!this.drag.active) return;
      if (!this.drag.moved) this._activateHotspot();
      this.drag.active = false;
      this.canvas.releasePointerCapture?.(event.pointerId);
      this.canvas.classList.remove('is-dragging');
    };
    this.canvas.addEventListener('pointerup', finishPointer);
    this.canvas.addEventListener('pointercancel', finishPointer);
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.drag.active) this.motion.set(0, 0);
      this.pointer.set(2, 2);
      this.canvas.style.cursor = 'grab';
    });
    this.canvas.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const hotspot = this.hotspots[0];
      this._emitHotspot(hotspot);
    });
    window.addEventListener('poseverse:home-state', (event) => this.setVisualState(event.detail?.key));
  }

  _intersectHotspot() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.hotspots.map((item) => item.userData.hitArea), false)[0];
    return hit?.object?.userData?.hotspot || null;
  }

  _updateCursor() {
    if (this.drag.active) return;
    this.canvas.style.cursor = this._intersectHotspot() ? 'pointer' : 'grab';
  }

  _activateHotspot() {
    const hotspot = this._intersectHotspot();
    if (hotspot) this._emitHotspot(hotspot);
  }

  _emitHotspot(hotspot) {
    hotspot.userData.pulseAt = this.clock.getElapsedTime();
    window.dispatchEvent(new CustomEvent('poseverse:island-hotspot', { detail: hotspot.userData }));
  }

  setVisualState(key = 'good') {
    const state = profileForMetaverseState(key);
    this.stateKey = state.key;
    this.stateVisual = state;
    this.viewport.dataset.worldState = state.key;
    void this._activateStateModel(state.key);
    const accent = new THREE.Color(this.stateVisual.accent);
    this.waterParticles.material.color.copy(accent);
    this.waterParticles.material.opacity = state.waterOpacity;
    this.weatherParticles.material.color.setHex(state.secondary);
    this.weatherParticles.material.opacity = state.particleOpacity * 0.48;
    this.renderer.toneMappingExposure = state.exposure;
    const palettes = {
      tired: { grass: 0xb79c43, rock: 0x76533f, foliage: 0xa98236, bark: 0x5b3728, water: 0x628ca8, flowers: 0xc18482, road: 0x58443a, roadCurb: 0xb38b61, roadMark: 0xf2dfb4 },
      rest: { grass: 0x4f6551, rock: 0x474253, foliage: 0x405946, bark: 0x302b39, water: 0x556f9c, flowers: 0x735d86, road: 0x35303d, roadCurb: 0x756978, roadMark: 0xbec8d8 },
    };
    const palette = palettes[this.stateKey];
    Object.entries(this._islandMats).forEach(([category, materials]) => {
      materials.forEach((mat) => {
        if (!mat.color || mat.userData.goodColor == null) return;
        mat.color.setHex(mat.userData.goodColor);
        let target = palette?.[category];
        if (category === 'road' && palette) {
          const materialName = mat.name.toLowerCase();
          if (materialName.includes('mark')) target = palette.roadMark;
          else if (materialName.includes('curb')) target = palette.roadCurb;
        }
        if (target != null) mat.color.lerp(new THREE.Color(target), 0.7);
      });
    });
    this._islandMats.water.forEach((mat) => {
      mat.transparent = true;
      const opacity = this.stateKey === 'good' ? 0.88 : this.stateKey === 'tired' ? 0.66 : 0.48;
      mat.opacity = opacity;
      if (mat.uniforms?.uOpacity) mat.uniforms.uOpacity.value = opacity;
    });
    this.glints.forEach((glint, index) => {
      glint.material.color.setHex(index % 3 === 0 ? state.secondary : state.accent);
    });
    this.hotspots.forEach((hotspot) => {
      hotspot.userData.ring.material.opacity = 0.5 + state.particleOpacity * 0.32;
      const labels = {
        shoulder: `肩颈活力 ${state.metrics.shoulder}`,
        core: `核心稳定 ${state.metrics.core}`,
        balance: `左右平衡 ${state.metrics.balance}`,
      };
      if (labels[hotspot.userData.key]) hotspot.userData.label = labels[hotspot.userData.key];
    });
  }

  resize() {
    const width = Math.max(1, this.viewport.clientWidth);
    const height = Math.max(1, this.viewport.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = width < 430 ? 34 : 28;
    this.camera.updateProjectionMatrix();
  }

  setGrowth(growth) {
    this.growth = growth;
    this.visual = growthVisualState(growth);
    const stage = document.getElementById('growth-stage-label');
    const vitality = document.getElementById('growth-vitality-label');
    if (stage) stage.textContent = STAGE_NAMES[this.visual.stage];
    if (vitality) vitality.textContent = `${Math.round(growth.vitality)} 元境活力`;
    const growthScale = 0.92 + Math.min(0.16, this.visual.stage * 0.025);
    this.root.scale.setScalar(growthScale);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const render = () => {
      if (!this.running) return;
      const time = this.clock.getElapsedTime();
      if (this.visible) {
        // 松手后的惯性旋转（真 3D 模型绕自身轨道旋转，不回弹）
        if (!this.drag.active) {
          this.spin.y = THREE.MathUtils.clamp(this.spin.y + this.spin.vy, -2.8, 2.8);
          this.spin.x = THREE.MathUtils.clamp(this.spin.x + this.spin.vx, -0.6, 0.6);
          this.spin.vy *= 0.95;
          this.spin.vx *= 0.95;
        }
        const damping = this.drag.active ? 0.2 : 0.09;
        const targetY = this.spin.y + this.motion.x * 0.08;
        const targetX = this.spin.x + this.motion.y * 0.05;
        this.root.rotation.y += (targetY - this.root.rotation.y) * damping;
        this.root.rotation.x += (targetX - this.root.rotation.x) * damping;

        if (!this.reducedMotion && !this.modelReady) {
          const panX = THREE.MathUtils.clamp(this.root.rotation.y * 8, -13, 13);
          const panY = THREE.MathUtils.clamp(this.root.rotation.x * 7, -7, 7);
          this.heroImages.forEach((image) => {
            image.style.transform = `scale(1.055) translate3d(${panX}px, ${panY}px, 0)`;
          });
        }

        if (!this.reducedMotion) {
          this.waterShaders.forEach((material) => {
            material.uniforms.uTime.value = time * this.stateVisual.motionSpeed;
          });
          this._islandMats.water.forEach((material, index) => {
            if ('emissiveIntensity' in material) material.emissiveIntensity = 1.1 + Math.sin(time * 2.4 + index) * 0.22;
          });
          this.glints.forEach((glint) => {
            glint.position.y = glint.userData.baseY + Math.sin(time * 1.15 * this.stateVisual.motionSpeed + glint.userData.phase) * 0.08;
            glint.material.opacity = (0.22 + Math.sin(time * 1.8 + glint.userData.phase) * 0.14) * this.stateVisual.particleOpacity;
          });
          const position = this.waterParticles.geometry.attributes.position;
          for (let i = 0; i < position.count; i += 1) {
            let y = position.getY(i) + 0.0035 * this.stateVisual.motionSpeed;
            if (y > 0.34) y = 0.01;
            position.setY(i, y);
          }
          position.needsUpdate = true;

          const weather = this.weatherParticles.geometry.attributes.position;
          for (let i = 0; i < weather.count; i += 1) {
            const phase = this.weatherPhases[i];
            let x = weather.getX(i);
            let y = weather.getY(i);
            if (this.stateVisual.particleMode === 'rise') {
              y += 0.0028 * this.stateVisual.motionSpeed;
              x += Math.sin(time * 0.7 + phase) * 0.0009;
              if (y > 2.1) y = -2.1;
            } else if (this.stateVisual.particleMode === 'fall') {
              y -= 0.0022 * this.stateVisual.motionSpeed;
              x += Math.sin(time * 0.9 + phase) * 0.0014;
              if (y < -2.1) y = 2.1;
            } else {
              x += Math.sin(time * 0.28 + phase) * 0.00045;
              y += Math.cos(time * 0.24 + phase) * 0.00022;
            }
            weather.setXY(i, x, y);
          }
          weather.needsUpdate = true;
        }

        this.hotspots.forEach((hotspot, index) => {
          const pulseAge = time - (hotspot.userData.pulseAt ?? -10);
          const selectedPulse = pulseAge < 0.7 ? Math.sin((pulseAge / 0.7) * Math.PI) * 0.55 : 0;
          const pulse = 1 + Math.sin(time * 2.1 + index) * 0.1 + selectedPulse;
          hotspot.userData.ring.scale.setScalar(pulse);
          hotspot.userData.ring.rotation.z = time * (index % 2 ? -0.28 : 0.28);
          hotspot.userData.core.material.opacity = (0.58 + Math.sin(time * 2.8 + index) * 0.25) * this.stateVisual.particleOpacity;
        });

        this.renderer.render(this.scene, this.camera);
      }
      requestAnimationFrame(render);
    };
    render();
  }

  dispose() {
    this.running = false;
    this.resizeObserver.disconnect();
    this.visibilityObserver.disconnect();
    disposeObject(this.root);
    this._stateModelPromises.clear();
    this.stateModels.clear();
    this.activeStateModel = null;
    this.glowTexture?.dispose();
    this.renderer.dispose();
  }
}
