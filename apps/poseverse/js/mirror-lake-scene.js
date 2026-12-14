// 镜像湖：低多边形自然场景、五段修复路线与本地 CC0 地标。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STAGES } from './mirror-lake-stages.js';

const C = {
  lake: 0x1f9c9a,
  lakeDeep: 0x0a5f67,
  limestone: 0xc8d0b7,
  moss: 0x4f8964,
  leaf: 0x62a878,
  coral: 0xe58f87,
  rose: 0xf2b2a8,
  gold: 0xf2c66d,
  goldDeep: 0xb88332,
  mirror: 0xbfecea,
  ink: 0x153c43,
  storm: 0x163f52,
};

const STAGE_ORDER = [STAGES.WIND, STAGES.VINE, STAGES.BRIDGE, STAGES.STONES, STAGES.GUARDIAN];
const ASSET_ROOT = '../assets/mirror_lake/';

function colorLerp(a, b, t) {
  return new THREE.Color(a).lerp(new THREE.Color(b), t);
}

function standardMaterial(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.72,
    metalness: options.metalness ?? 0.05,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.opacity != null && options.opacity < 1,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
  });
}

export class MirrorLakeScene {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'mirror-lake-world';
    this.root.visible = false;
    scene.add(this.root);

    this._stormIntensity = 1;
    this._windRouteProgress = 0;
    this._bridgeL = 0;
    this._bridgeR = 0;
    this._guardianMerge = 0;
    this._currentStageIndex = 0;
    this._completedStages = new Array(STAGE_ORDER.length).fill(false);
    this._activeRipples = [];
    this._assetPromises = new Map();

    this._buildLake();
    this._buildWindCorridor();
    this._buildVineGarden();
    this._buildMirrorBridge();
    this._buildStoneArray();
    this._buildGuardian();
    this._loadArtAssets();
  }

  _buildLake() {
    this._distantIslands = [];
    this._waterRings = [];
    this._mirrorShards = [];
    this._routeNodes = [];
    this._restorationPatches = [];

    const lake = new THREE.Mesh(
      new THREE.CircleGeometry(16, 80),
      new THREE.MeshPhysicalMaterial({
        color: C.lakeDeep,
        emissive: 0x083c45,
        emissiveIntensity: 0.15,
        transparent: true,
        opacity: 0.9,
        roughness: 0.2,
        metalness: 0.08,
        clearcoat: 0.55,
        clearcoatRoughness: 0.22,
        side: THREE.DoubleSide,
      })
    );
    lake.rotation.x = -Math.PI / 2;
    lake.position.y = -0.24;
    this.root.add(lake);
    this._lakeMat = lake.material;

    const reflection = new THREE.Mesh(
      new THREE.CircleGeometry(12.5, 72),
      new THREE.MeshBasicMaterial({
        color: C.mirror,
        transparent: true,
        opacity: 0.09,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.set(1.15, -0.225, -1.2);
    this.root.add(reflection);
    this._reflection = reflection;

    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.3 + i * 1.75, 1.34 + i * 1.75, 72),
        new THREE.MeshBasicMaterial({
          color: i % 2 ? C.gold : C.mirror,
          transparent: true,
          opacity: 0.17 - i * 0.025,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, -0.205, -3.4);
      this.root.add(ring);
      this._waterRings.push(ring);
    }

    const island = new THREE.Group();
    const islandRock = new THREE.Mesh(
      new THREE.CylinderGeometry(3.05, 3.48, 0.55, 9),
      standardMaterial(0x73806e, { roughness: 0.94 })
    );
    islandRock.position.y = -0.07;
    const islandTop = new THREE.Mesh(
      new THREE.CylinderGeometry(2.98, 3.08, 0.14, 9),
      standardMaterial(C.moss, { roughness: 0.88 })
    );
    islandTop.position.y = 0.24;
    island.add(islandRock, islandTop);
    this.root.add(island);
    this._playerIslandFallback = island;

    this._buildGoldenRoute();
    this._buildDistantDepth();
    this._buildMist();
    this._buildRestorationPatches();

    const storm = new THREE.Mesh(
      new THREE.SphereGeometry(14, 32, 20),
      new THREE.MeshBasicMaterial({
        color: C.storm,
        transparent: true,
        opacity: 0.18,
        side: THREE.BackSide,
        depthWrite: false,
      })
    );
    storm.position.set(0, 1.5, -2);
    this.root.add(storm);
    this._stormMesh = storm;

    const warmLight = new THREE.PointLight(C.gold, 1.15, 14, 2);
    warmLight.position.set(-4, 4.2, -4.5);
    const lakeLight = new THREE.PointLight(C.mirror, 0.85, 13, 2);
    lakeLight.position.set(4.5, 2.8, -5.8);
    this.root.add(warmLight, lakeLight);
    this._restorationLight = warmLight;
  }

  _buildGoldenRoute() {
    const points = [
      new THREE.Vector3(0, 0.29, 0.45),
      new THREE.Vector3(-0.9, 0.3, -1.5),
      new THREE.Vector3(0.75, 0.3, -3.05),
      new THREE.Vector3(-0.6, 0.3, -4.7),
      new THREE.Vector3(0.35, 0.34, -6.25),
      new THREE.Vector3(0, 0.48, -8.15),
    ];
    const route = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 70, 0.025, 6, false),
      new THREE.MeshBasicMaterial({
        color: C.gold,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.root.add(route);
    this._route = route;

    const nodePositions = points.slice(1);
    nodePositions.forEach((position, index) => {
      const group = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.11, 1),
        standardMaterial(0x8ba9a1, { emissive: C.goldDeep, emissiveIntensity: 0.08, metalness: 0.3, roughness: 0.28 })
      );
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.018, 6, 24),
        new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0.2, depthWrite: false })
      );
      halo.rotation.x = Math.PI / 2;
      group.position.copy(position);
      group.add(core, halo);
      this.root.add(group);
      this._routeNodes.push({ group, core, halo, targetScale: index === 0 ? 1.35 : 1 });
    });
    this._syncRouteState();
  }

  _buildDistantDepth() {
    const defs = [
      [-7.2, 1.15, -8.2, 1.8], [6.8, 1.75, -9.2, 1.45],
      [-3.8, 2.7, -12.2, 1.15], [3.5, 3.1, -13.5, 1.35],
    ];
    defs.forEach(([x, y, z, scale], index) => {
      const group = new THREE.Group();
      const rock = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 0.45, 1.7, 7),
        standardMaterial(index % 2 ? 0x77857b : 0x687d73, { roughness: 0.95 })
      );
      rock.position.y = -0.62;
      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(1.17, 1.08, 0.24, 7),
        standardMaterial(index % 2 ? C.leaf : C.moss, { roughness: 0.9 })
      );
      crown.position.y = 0.25;
      group.add(rock, crown);
      group.position.set(x, y, z);
      group.scale.setScalar(scale);
      group.rotation.y = index * 0.7;
      this.root.add(group);
      this._distantIslands.push({ group, baseY: y, phase: index * 1.4 });
    });

    for (let i = 0; i < 9; i++) {
      const shard = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.17 + (i % 3) * 0.05),
        new THREE.MeshPhysicalMaterial({
          color: i % 3 === 0 ? C.rose : C.mirror,
          emissive: i % 3 === 0 ? C.coral : C.lake,
          emissiveIntensity: 0.16,
          transparent: true,
          opacity: 0.55,
          roughness: 0.12,
          metalness: 0.2,
        })
      );
      const side = i % 2 ? 1 : -1;
      shard.position.set(side * (3.5 + (i % 4) * 0.65), 0.75 + (i % 3) * 0.55, -2.1 - i * 0.72);
      shard.rotation.set(i * 0.4, i * 0.7, i * 0.2);
      this.root.add(shard);
      this._mirrorShards.push({ mesh: shard, baseY: shard.position.y, phase: i * 0.75 });
    }
  }

  _buildMist() {
    const count = 52;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 21;
      positions[i * 3 + 1] = Math.random() * 1.1 - 0.05;
      positions[i * 3 + 2] = -1.2 - Math.random() * 12;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mist = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0xd9efdf,
        size: 0.32,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.root.add(mist);
    this._mist = mist;
  }

  _buildRestorationPatches() {
    const positions = [[-3.4, -0.2], [3.45, -1.9], [-3.8, -3.7], [3.6, -5.1], [-2.8, -6.5]];
    positions.forEach(([x, z], index) => {
      const group = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const leaf = new THREE.Mesh(
          new THREE.ConeGeometry(0.16 + i * 0.03, 0.55 + i * 0.12, 5),
          standardMaterial(i === 2 ? C.coral : C.leaf, {
            emissive: i === 2 ? C.coral : C.moss,
            emissiveIntensity: 0.1,
          })
        );
        leaf.position.set((i - 1) * 0.22, 0.25 + i * 0.05, (i % 2) * 0.13);
        leaf.rotation.z = (i - 1) * -0.26;
        group.add(leaf);
      }
      group.position.set(x, 0.12, z);
      group.scale.setScalar(0.01);
      this.root.add(group);
      this._restorationPatches.push({ group, restored: false, phase: index });
    });
  }

  _buildWindCorridor() {
    const group = this._createStageGroup('wind-corridor');
    this._windGroup = group;

    const makePath = (x) => {
      const half = new THREE.Group();
      half.position.set(x, 0, 0);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.15, 4.1),
        standardMaterial(C.limestone, { roughness: 0.86 })
      );
      slab.position.set(0, 0.4, -3.55);
      half.add(slab);
      group.add(half);
      return { group: half, fallback: slab };
    };
    const left = makePath(-1.38);
    const right = makePath(1.38);
    this._windPathL = left.group;
    this._windPathR = right.group;

    this._windChimes = [];
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 3; i++) {
        const chime = new THREE.Group();
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.055, 0.5, 7),
          standardMaterial(C.gold, { emissive: C.gold, emissiveIntensity: 0.22, metalness: 0.35 })
        );
        chime.add(stem);
        chime.position.set(side * (2.2 + i * 0.42), 1.6 + i * 0.16, -2.2 - i * 0.65);
        group.add(chime);
        this._windChimes.push({ group: chime, phase: i + side });
      }
    }
    this._windParticles = this._makeWindParticles();
    group.add(this._windParticles);
  }

  _makeWindParticles() {
    const count = 110;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 7;
      positions[i * 3 + 1] = 0.3 + Math.random() * 2.8;
      positions[i * 3 + 2] = 1 - Math.random() * 9;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.065,
        color: C.gold,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
  }

  _buildVineGarden() {
    const group = this._createStageGroup('vine-garden');
    this._vineGroup = group;

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.1, 8, 30, Math.PI),
      standardMaterial(C.leaf, { emissive: C.moss, emissiveIntensity: 0.08, roughness: 0.82 })
    );
    arch.position.set(0, 0.48, -3.4);
    arch.rotation.z = Math.PI;
    group.add(arch);
    this._vineArch = arch;

    const flowerDefs = [
      { key: 'moonflower', pos: [-1.75, 0.25, -2.65], color: C.rose },
      { key: 'dawnflower', pos: [1.75, 0.25, -2.65], color: C.gold },
      { key: 'mirrorflower', pos: [0, 0.25, -3.75], color: C.mirror },
    ];
    this._flowers = {};
    flowerDefs.forEach((definition) => {
      const flower = new THREE.Group();
      const fallback = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.28, 1),
        standardMaterial(definition.color, { emissive: definition.color, emissiveIntensity: 0.12 })
      );
      flower.add(fallback);
      flower.position.set(...definition.pos);
      flower.scale.set(0.8, 0.32, 0.8);
      group.add(flower);
      this._flowers[definition.key] = { group: flower, fallback, bloom: 0, color: definition.color };
    });
  }

  _buildMirrorBridge() {
    const group = this._createStageGroup('mirror-bridge');
    this._bridgeGroup = group;

    const makeHalf = (color, x) => {
      const half = new THREE.Group();
      const fallbacks = [];
      for (let i = 0; i < 6; i++) {
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(1.02, 0.1, 0.62),
          standardMaterial(color, { emissive: color, emissiveIntensity: 0.07, opacity: 0.82, roughness: 0.38 })
        );
        plank.position.set(0, 0.4, -1.55 - i * 0.67);
        half.add(plank);
        fallbacks.push(plank);
      }
      half.position.x = x;
      group.add(half);
      return { group: half, fallbacks };
    };
    const left = makeHalf(C.mirror, -1.8);
    const right = makeHalf(C.rose, 1.8);
    this._bridgeHalfL = left.group;
    this._bridgeHalfR = right.group;
    this._bridgeFallbacks = [...left.fallbacks, ...right.fallbacks];

    const indicator = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 5.5),
      new THREE.MeshBasicMaterial({
        color: C.mirror,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    indicator.rotation.x = -Math.PI / 2;
    indicator.position.set(0, -0.15, -3.15);
    group.add(indicator);
    this._bridgeIndicator = indicator;
  }

  _buildStoneArray() {
    const group = this._createStageGroup('echo-stones');
    this._stoneGroup = group;
    this._stones = [];
    const positions = [[-2, 0.45, -3], [0, 0.45, -4.15], [2, 0.45, -3]];
    positions.forEach((position, index) => {
      const pivot = new THREE.Group();
      pivot.position.set(...position);
      const fallback = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.53),
        standardMaterial(C.mirror, { emissive: C.lake, emissiveIntensity: 0.1, metalness: 0.42, roughness: 0.2, opacity: 0.9 })
      );
      pivot.add(fallback);
      group.add(pivot);
      const beamMaterial = new THREE.MeshBasicMaterial({
        color: C.gold,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.1, 3.2, 7), beamMaterial);
      beam.position.set(position[0], 2.15, position[2]);
      group.add(beam);
      this._stones.push({ pivot, fallback, beam: beamMaterial, aligned: false, index });
    });
  }

  _buildGuardian() {
    const group = this._createStageGroup('lake-guardian');
    this._guardianGroup = group;
    const makeSpirit = (color, x) => {
      const spirit = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.55, 1),
        standardMaterial(color, { emissive: color, emissiveIntensity: 0.58, opacity: 0.82, metalness: 0.16, roughness: 0.22 })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.82, 0.04, 8, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 3;
      spirit.add(core, ring);
      spirit.position.set(x, 1.55, -3.1);
      group.add(spirit);
      return { group: spirit, core, ring, material: core.material };
    };
    this._spiritL = makeSpirit(C.mirror, -1.6);
    this._spiritR = makeSpirit(C.coral, 1.6);

    const altar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.1, 0.22, 10),
      standardMaterial(C.limestone, { roughness: 0.82 })
    );
    altar.position.set(0, 0.12, -3.1);
    group.add(altar);
    this._altar = altar;

    const light = new THREE.PointLight(C.gold, 0, 5.5, 2);
    light.position.set(0, 1.2, -3.1);
    group.add(light);
    this._guardianLight = light;
  }

  _createStageGroup(name) {
    const group = new THREE.Group();
    group.name = name;
    group.visible = false;
    this.root.add(group);
    return group;
  }

  async _loadModel(path) {
    if (!this._assetPromises.has(path)) {
      const url = new URL(`${ASSET_ROOT}${path}`, import.meta.url).href;
      const loader = new GLTFLoader();
      this._assetPromises.set(path, loader.loadAsync(url).then((gltf) => gltf.scene));
    }
    return this._assetPromises.get(path);
  }

  async _placeAsset(parent, path, options = {}) {
    const source = await this._loadModel(path);
    const model = source.clone(true);
    model.traverse((object) => {
      if (!object.isMesh || !object.material) return;
      object.castShadow = true;
      object.receiveShadow = true;
      const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const materials = sourceMaterials.map((material) => {
        const cloned = material.clone();
        if (cloned.color && options.tint) cloned.color.lerp(new THREE.Color(options.tint), options.tintAmount ?? 0.3);
        if (cloned.emissive && options.emissive) cloned.emissive.setHex(options.emissive);
        if ('emissiveIntensity' in cloned) cloned.emissiveIntensity = options.emissiveIntensity ?? 0.04;
        if ('roughness' in cloned) cloned.roughness = options.roughness ?? Math.max(0.55, cloned.roughness ?? 0.7);
        return cloned;
      });
      object.material = Array.isArray(object.material) ? materials : materials[0];
    });
    const [x = 0, y = 0, z = 0] = options.position ?? [];
    const [rx = 0, ry = 0, rz = 0] = options.rotation ?? [];
    model.position.set(x, y, z);
    model.rotation.set(rx, ry, rz);
    if (Array.isArray(options.scale)) model.scale.set(...options.scale);
    else model.scale.setScalar(options.scale ?? 1);
    parent.add(model);
    return model;
  }

  async _loadArtAssets() {
    const tasks = [
      this._placeAsset(this.root, 'nature/platform_grass.glb', { position: [0, 0.16, 0.05], scale: 2.7, tint: C.moss, tintAmount: 0.2 }).then(() => { this._playerIslandFallback.visible = false; }),
      this._placeAsset(this.root, 'nature/tree_oak.glb', { position: [-4.4, -0.1, -4.8], scale: 1.7, rotation: [0, 0.5, 0], tint: C.coral, tintAmount: 0.18 }),
      this._placeAsset(this.root, 'nature/tree_default.glb', { position: [4.25, -0.1, -5.5], scale: 1.65, rotation: [0, -0.4, 0], tint: C.leaf, tintAmount: 0.18 }),
      this._placeAsset(this.root, 'nature/tree_small.glb', { position: [-3.45, 0.05, -7.2], scale: 1.35, tint: C.rose, tintAmount: 0.15 }),
      this._placeAsset(this.root, 'nature/rock_largeA.glb', { position: [-4.7, -0.18, -2.2], scale: 1.8, rotation: [0, 0.7, 0], tint: C.limestone, tintAmount: 0.38 }),
      this._placeAsset(this.root, 'nature/rock_tallA.glb', { position: [4.65, -0.15, -3.1], scale: 1.55, rotation: [0, -0.55, 0], tint: C.limestone, tintAmount: 0.38 }),
      this._placeAsset(this._windGroup, 'architecture/wall-arch.glb', { position: [0, 0.28, -5.65], scale: 1.45, rotation: [0, Math.PI, 0], tint: C.limestone, tintAmount: 0.36 }),
      ...this._windChimes.slice(0, 4).map((chime) => this._placeAsset(chime.group, 'architecture/lantern.glb', { position: [0, -0.25, 0], scale: 0.42, tint: C.gold, tintAmount: 0.38, emissive: C.gold, emissiveIntensity: 0.1 }).then(() => { chime.group.children[0].visible = false; })),
      this._placeAsset(this._vineGroup, 'nature/plant_bushDetailed.glb', { position: [-2.75, 0.18, -3.85], scale: 1.35, tint: C.leaf, tintAmount: 0.2 }),
      this._placeAsset(this._vineGroup, 'nature/plant_bushDetailed.glb', { position: [2.75, 0.18, -3.85], scale: 1.35, rotation: [0, Math.PI, 0], tint: C.leaf, tintAmount: 0.2 }),
      this._placeAsset(this._vineGroup, 'architecture/fountain-round-detail.glb', { position: [0, 0.2, -4.65], scale: 1.1, tint: C.limestone, tintAmount: 0.36 }),
      this._placeAsset(this._bridgeHalfL, 'nature/bridge_stone.glb', { position: [0, 0.33, -3.28], scale: 1.25, tint: C.mirror, tintAmount: 0.32, emissive: C.lake, emissiveIntensity: 0.05 }),
      this._placeAsset(this._bridgeHalfR, 'nature/bridge_stone.glb', { position: [0, 0.33, -3.28], scale: 1.25, tint: C.rose, tintAmount: 0.32, emissive: C.coral, emissiveIntensity: 0.05 }),
      ...this._stones.map((stone) => this._placeAsset(stone.pivot, 'nature/statue_obelisk.glb', { position: [0, -0.48, 0], scale: 1.2, tint: C.mirror, tintAmount: 0.28, emissive: C.lake, emissiveIntensity: 0.06 }).then(() => { stone.fallback.visible = false; })),
      this._placeAsset(this._guardianGroup, 'nature/statue_ring.glb', { position: [0, 0.2, -3.1], scale: 1.3, tint: C.gold, tintAmount: 0.32, emissive: C.goldDeep, emissiveIntensity: 0.07 }),
      this._placeAsset(this._guardianGroup, 'architecture/pillar-stone.glb', { position: [-2.65, 0.18, -4], scale: 0.78, tint: C.limestone, tintAmount: 0.32 }),
      this._placeAsset(this._guardianGroup, 'architecture/pillar-stone.glb', { position: [2.65, 0.18, -4], scale: 0.78, tint: C.limestone, tintAmount: 0.32 }),
    ];

    const flowerAssets = {
      moonflower: 'nature/flower_redA.glb',
      dawnflower: 'nature/flower_yellowA.glb',
      mirrorflower: 'nature/flower_purpleA.glb',
    };
    Object.entries(this._flowers).forEach(([key, flower]) => {
      tasks.push(this._placeAsset(flower.group, flowerAssets[key], { position: [0, -0.1, 0], scale: 1.25, tint: flower.color, tintAmount: 0.25, emissive: flower.color, emissiveIntensity: 0.04 }).then(() => { flower.fallback.visible = false; }));
    });

    const results = await Promise.allSettled(tasks);
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed) console.warn(`[MirrorLake] ${failed} local art assets failed; procedural fallbacks remain active.`);
  }

  setVisible(visible) {
    this.root.visible = visible;
  }

  setStage(key) {
    this._currentStageIndex = Math.max(0, STAGE_ORDER.indexOf(key));
    this._windGroup.visible = key === STAGES.WIND;
    this._vineGroup.visible = key === STAGES.VINE;
    this._bridgeGroup.visible = key === STAGES.BRIDGE;
    this._stoneGroup.visible = key === STAGES.STONES;
    this._guardianGroup.visible = key === STAGES.GUARDIAN;
    this._syncRouteState();
  }

  _markStageRestored(index) {
    if (index < 0 || index >= this._completedStages.length) return;
    this._completedStages[index] = true;
    this._restorationPatches[index].restored = true;
    this._syncRouteState();
  }

  _syncRouteState() {
    this._routeNodes.forEach((node, index) => {
      const done = this._completedStages[index];
      const current = index === this._currentStageIndex && !done;
      node.core.material.color.setHex(done ? C.coral : current ? C.gold : 0x6f948e);
      node.core.material.emissive.setHex(done ? C.coral : C.goldDeep);
      node.core.material.emissiveIntensity = done ? 0.55 : current ? 0.42 : 0.07;
      node.halo.material.color.setHex(done ? C.rose : C.gold);
      node.halo.material.opacity = done ? 0.52 : current ? 0.7 : 0.16;
      node.targetScale = done ? 1.15 : current ? 1.55 : 1;
    });
  }

  applyEvent(event) {
    switch (event.type) {
      case 'windFlow':
        this._stormIntensity = Math.max(0, this._stormIntensity - 0.12);
        this._windRouteProgress = Math.min(0.82, this._windRouteProgress + 0.14);
        break;
      case 'windComplete':
        this._stormIntensity = Math.max(0, this._stormIntensity - 0.22);
        this._windRouteProgress = 1;
        this._markStageRestored(0);
        break;
      case 'vineAwaken':
        if (this._flowers[event.flower]) this._flowers[event.flower].bloom = 1;
        break;
      case 'vineComplete':
        this._stormIntensity = Math.max(0, this._stormIntensity - 0.2);
        this._markStageRestored(1);
        break;
      case 'bridgeMove':
        if (event.side === 'left') this._bridgeL = Math.min(1, event.progress);
        if (event.side === 'right') this._bridgeR = Math.min(1, event.progress);
        break;
      case 'bridgeComplete':
        this._bridgeL = this._bridgeR = 1;
        this._stormIntensity = Math.max(0, this._stormIntensity - 0.2);
        this._reflection.position.x = 0;
        this._markStageRestored(2);
        break;
      case 'stoneAligned':
        if (this._stones[event.stoneIndex]) {
          this._stones[event.stoneIndex].aligned = true;
          this._stones[event.stoneIndex].beam.opacity = 0.68;
        }
        break;
      case 'stonesComplete':
        this._stormIntensity = Math.max(0, this._stormIntensity - 0.2);
        this._markStageRestored(3);
        break;
      case 'waveActionHit':
        this._spawnRipple();
        break;
      case 'guardianMerged':
        this._guardianMerge = 1;
        this._stormIntensity = 0;
        this._markStageRestored(4);
        break;
      case 'trackingLost':
        this._lakeMat.emissiveIntensity = 0.26;
        break;
      case 'allComplete':
        this._stormIntensity = 0;
        this._reflection.position.x = 0;
        this._reflection.material.opacity = 0.28;
        this._completedStages.forEach((_, index) => this._markStageRestored(index));
        break;
    }
  }

  _spawnRipple() {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.18, 24),
      new THREE.MeshBasicMaterial({
        color: C.gold,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set((Math.random() - 0.5) * 2, 0.3, -3.1);
    this._guardianGroup.add(ring);
    this._activeRipples.push({ mesh: ring, age: 0, life: 1.2 });
  }

  update(dt) {
    if (!this.root.visible) return;
    const time = performance.now() * 0.001;
    const restored = this._completedStages.filter(Boolean).length;

    this._stormMesh.material.color.copy(colorLerp(C.storm, C.lakeDeep, restored / 5));
    this._stormMesh.material.opacity = 0.045 + this._stormIntensity * 0.14;
    this._lakeMat.color.copy(colorLerp(C.lakeDeep, C.lake, restored / 5));
    this._lakeMat.emissiveIntensity = THREE.MathUtils.lerp(this._lakeMat.emissiveIntensity, 0.12 + restored * 0.025, dt * 1.5);
    this._reflection.material.opacity = 0.08 + restored * 0.027 + Math.sin(time * 0.6) * 0.012;
    this._restorationLight.intensity = 0.9 + restored * 0.18;

    this._waterRings.forEach((ring, index) => {
      const wave = (time * 0.08 + index * 0.16) % 1;
      ring.scale.setScalar(0.92 + wave * 0.14);
      ring.material.opacity = (0.15 - index * 0.02) * (0.7 + Math.sin(time * 0.7 + index) * 0.25);
    });
    this._route.material.opacity = 0.42 + Math.sin(time * 1.6) * 0.09 + restored * 0.025;
    this._routeNodes.forEach((node, index) => {
      const scale = node.group.scale.x;
      node.group.scale.setScalar(THREE.MathUtils.lerp(scale, node.targetScale, dt * 4));
      node.halo.rotation.z = time * (index % 2 ? -0.5 : 0.5);
    });
    this._restorationPatches.forEach((patch) => {
      const target = patch.restored ? 1 : 0.01;
      const scale = THREE.MathUtils.lerp(patch.group.scale.x, target, dt * 2.2);
      patch.group.scale.setScalar(scale);
      patch.group.rotation.y = Math.sin(time * 0.45 + patch.phase) * 0.08;
    });
    this._distantIslands.forEach((island) => {
      island.group.position.y = island.baseY + Math.sin(time * 0.35 + island.phase) * 0.09;
    });
    this._mirrorShards.forEach((shard) => {
      shard.mesh.position.y = shard.baseY + Math.sin(time * 0.9 + shard.phase) * 0.12;
      shard.mesh.rotation.y += dt * 0.18;
    });
    if (this._mist) this._mist.rotation.y = Math.sin(time * 0.08) * 0.035;

    if (this._windGroup.visible && this._windParticles) {
      const positions = this._windParticles.geometry.attributes.position.array;
      for (let i = 0; i < positions.length; i += 3) {
        positions[i + 2] += dt * 2.15;
        if (positions[i + 2] > 1.5) positions[i + 2] -= 9.5;
      }
      this._windParticles.geometry.attributes.position.needsUpdate = true;
      const pathX = 1.38 * (1 - this._windRouteProgress);
      this._windPathL.position.x = THREE.MathUtils.lerp(this._windPathL.position.x, -pathX, dt * 0.7);
      this._windPathR.position.x = THREE.MathUtils.lerp(this._windPathR.position.x, pathX, dt * 0.7);
      this._windChimes.forEach((chime) => { chime.group.rotation.z = Math.sin(time * 1.7 + chime.phase) * 0.09; });
    }

    Object.values(this._flowers).forEach((flower) => {
      if (!flower.bloom) return;
      flower.group.scale.x = THREE.MathUtils.lerp(flower.group.scale.x, 1.2, dt * 1.7);
      flower.group.scale.y = THREE.MathUtils.lerp(flower.group.scale.y, 1.2, dt * 1.7);
      flower.group.scale.z = THREE.MathUtils.lerp(flower.group.scale.z, 1.2, dt * 1.7);
      flower.group.rotation.y += dt * 0.22;
    });
    const allBloom = Object.values(this._flowers).every((flower) => flower.bloom);
    this._vineArch.position.y = THREE.MathUtils.lerp(this._vineArch.position.y, allBloom ? 1.5 : 0.48, dt * 0.8);

    this._bridgeHalfL.position.x = THREE.MathUtils.lerp(this._bridgeHalfL.position.x, -1.8 + this._bridgeL * 1.8, dt * 1.2);
    this._bridgeHalfR.position.x = THREE.MathUtils.lerp(this._bridgeHalfR.position.x, 1.8 - this._bridgeR * 1.8, dt * 1.2);
    this._bridgeIndicator.material.opacity = 0.04 + (2 - this._bridgeL - this._bridgeR) * 0.035;

    if (this._stoneGroup.visible) {
      this._stones.forEach((stone, index) => {
        stone.pivot.rotation.y += dt * (stone.aligned ? 0.22 : 0.68 + index * 0.15);
      });
    }

    if (this._guardianGroup.visible) {
      const merged = this._guardianMerge > 0.5;
      this._spiritL.group.position.x = THREE.MathUtils.lerp(this._spiritL.group.position.x, merged ? 0 : -1.6, dt * 2);
      this._spiritR.group.position.x = THREE.MathUtils.lerp(this._spiritR.group.position.x, merged ? 0 : 1.6, dt * 2);
      this._spiritL.group.rotation.y = time * 0.75;
      this._spiritR.group.rotation.y = -time * 0.75;
      this._spiritL.ring.rotation.z = time;
      this._spiritR.ring.rotation.z = -time;
      if (merged) {
        this._spiritL.material.color.lerp(new THREE.Color(C.gold), dt * 1.4);
        this._spiritR.material.color.lerp(new THREE.Color(C.gold), dt * 1.4);
        this._guardianLight.intensity = Math.min(2.2, this._guardianLight.intensity + dt * 1.5);
      }
      this._activeRipples = this._activeRipples.filter((ripple) => {
        ripple.age += dt;
        const progress = ripple.age / ripple.life;
        ripple.mesh.scale.setScalar(1 + progress * 5);
        ripple.mesh.material.opacity = 0.75 * (1 - progress);
        if (progress >= 1) {
          this._guardianGroup.remove(ripple.mesh);
          ripple.mesh.geometry.dispose();
          ripple.mesh.material.dispose();
          return false;
        }
        return true;
      });
    }
  }
}
