import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  TEMPLE_RUNNER_ASSETS,
  TEMPLE_RUNNER_MAP_LAYOUT,
  TEMPLE_RUNNER_PROP_LAYOUT,
} from './temple-runner-assets.js';

const ASSET_ROOT = '../assets/mirror_lake/';
const LANDMARK_PATHS = Object.freeze(Object.fromEntries(
  TEMPLE_RUNNER_ASSETS.landmarks.map((asset) => [asset.key, asset.path]),
));
const RUNNER_PROP_PATHS = Object.freeze(Object.fromEntries(
  TEMPLE_RUNNER_ASSETS.props.map((asset) => [asset.key, asset.path]),
));
const OBSTACLE_PROP_KEYS = Object.freeze(Object.fromEntries(
  TEMPLE_RUNNER_ASSETS.props
    .filter((asset) => asset.kind)
    .map((asset) => [asset.kind, asset.key]),
));
const LANE_X = [-1.45, 0, 1.45];
const SEGMENT_COUNT = 20;
const SEGMENT_LENGTH = 7.5;
const ROW_COUNT = 14;
const ROW_LENGTH = 9.5;
const TRACK_CYCLE = SEGMENT_COUNT * SEGMENT_LENGTH;
const ROW_CYCLE = ROW_COUNT * ROW_LENGTH;
const MAP_CYCLE = TEMPLE_RUNNER_MAP_LAYOUT.worldMap.cycle;

const C = Object.freeze({
  stone: 0x46514a,
  stoneDark: 0x252f2b,
  stoneLight: 0x788275,
  moss: 0x315b3d,
  mossLight: 0x5e8a52,
  gold: 0xe5a83f,
  goldGlow: 0xffd46a,
  ember: 0xd96932,
  danger: 0xb83d32,
  water: 0x132b2b,
  abyss: 0x0a1514,
});

const ZONES = Object.freeze([
  { key: 'canopy', fog: 0x6f8876, path: 0xd2d1bd, moss: 0x8fa871, edge: 0xb88a46 },
  { key: 'fire', fog: 0x897066, path: 0xd3c5ad, moss: 0x8d9d70, edge: 0xd58a48 },
  { key: 'moon', fog: 0x627b7e, path: 0xc6d1cd, moss: 0x7fa391, edge: 0x82b59a },
]);

const PATTERNS = Object.freeze([
  { obstacles: [], route: [1, 1, 1, 1, 1], heights: [0.72, 0.76, 0.8, 0.76, 0.72] },
  { obstacles: [['wall', 0], ['wall', 2]], route: [1, 1, 1, 1, 1] },
  { obstacles: [['low', 1]], route: [1, 1, 1, 1, 1], heights: [0.72, 0.92, 1.16, 0.92, 0.72] },
  { obstacles: [['wall', 0], ['overhead', 2]], route: [1, 1, 1, 1, 1] },
  { obstacles: [['wall', 1]], route: [0, 0, 0, 1, 2] },
  { obstacles: [['low', 0], ['wall', 1]], route: [2, 2, 2, 2, 2] },
  { obstacles: [['overhead', 1]], route: [1, 1, 1, 1, 1], heights: [0.5, 0.48, 0.46, 0.48, 0.5] },
  { obstacles: [['wall', 1], ['wall', 2]], route: [0, 0, 0, 0, 0] },
  { obstacles: [['overhead', 0], ['low', 2]], route: [1, 1, 1, 1, 1] },
  { obstacles: [['wall', 2]], route: [2, 2, 1, 0, 0] },
  { obstacles: [['low', 0], ['overhead', 1]], route: [2, 2, 2, 2, 2] },
  { obstacles: [['wall', 0], ['wall', 1]], route: [2, 2, 2, 2, 2] },
  { obstacles: [], route: [0, 1, 2, 1, 0] },
  { obstacles: [['overhead', 2]], route: [2, 2, 2, 2, 2], heights: [0.5, 0.48, 0.46, 0.48, 0.5] },
]);

function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.86,
    metalness: options.metalness ?? 0.03,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.opacity != null && options.opacity < 1,
    opacity: options.opacity ?? 1,
    depthWrite: options.depthWrite ?? true,
    side: options.side ?? THREE.FrontSide,
    map: options.map ?? null,
    normalMap: options.normalMap ?? null,
    roughnessMap: options.roughnessMap ?? null,
    bumpMap: options.bumpMap ?? null,
    bumpScale: options.bumpScale ?? 0.08,
  });
}

function createStoneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#46514a';
  ctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      const offset = row % 2 ? 64 : 0;
      const x = column * 128 - offset;
      const y = row * 104;
      ctx.fillStyle = (row + column) % 3 === 0 ? '#515c52' : '#48534b';
      ctx.fillRect(x + 3, y + 3, 122, 98);
      ctx.strokeStyle = 'rgba(21,31,27,0.72)';
      ctx.lineWidth = 5;
      ctx.strokeRect(x + 2, y + 2, 124, 100);
      ctx.strokeStyle = 'rgba(116,135,112,0.2)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 28 + ((row * 17 + column * 11) % 35), y + 18);
      ctx.lineTo(x + 54, y + 46);
      ctx.lineTo(x + 42 + ((row + column) % 3) * 18, y + 83);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(48,91,61,0.42)';
  for (let index = 0; index < 34; index += 1) {
    const x = (index * 83) % 512;
    const y = (index * 149) % 512;
    ctx.fillRect(x, y, 8 + (index % 5) * 5, 4 + (index % 3) * 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.4, 2.2);
  return texture;
}

function makeRune(size, color = C.goldGlow) {
  const rune = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(size, size * 0.075, 6, 20),
    material(color, { emissive: color, emissiveIntensity: 0.8, roughness: 0.32 })
  );
  const diamond = new THREE.Mesh(
    new THREE.BoxGeometry(size * 0.72, size * 0.72, size * 0.08),
    material(color, { emissive: color, emissiveIntensity: 0.5, roughness: 0.36 })
  );
  diamond.rotation.z = Math.PI / 4;
  rune.add(ring, diamond);
  return rune;
}

export class TempleRunnerScene {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'temple-runner-world';
    this.root.visible = false;
    scene.add(this.root);

    this.state = {
      lane: 1, jumpY: 0, slide: 0, speed: 8.2, distance: 0, coins: 0, score: 0,
      collisions: 0, laneSwitches: 0, combo: 0, multiplier: 1, danger: 0.14, stumble: 0, zone: 0,
    };
    this.rows = [];
    this.segments = [];
    this.flames = [];
    this.guardianArms = [];
    this.decorItems = [];
    this.mapItems = [];
    this.mapRoot = new THREE.Group();
    this.mapRoot.name = 'temple-runner-authored-map';
    this.root.add(this.mapRoot);
    this.signatureRoadTiles = [];
    this.signatureMapChunks = [];
    this.mistBands = [];
    this._assetPromises = new Map();
    this.runnerPropTemplates = new Map();
    this.signatureLandmarks = new Map();
    this._signatureLoadStarted = false;
    this._runnerPropLoadStarted = false;
    this._decorLoadStarted = false;
    this._pbrLoadStarted = false;
    this._lastEvents = [];
    this._time = 0;
    this._activeZone = 0;
    this._stoneTexture = createStoneTexture();
    this._pbrSets = null;
    this._buildAtmosphere();
    this._buildTrack();
    this._buildGuardian();
    this._buildTempleGate();
    this._buildRows();
  }

  _buildAtmosphere() {
    const abyss = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.7, 180),
      material(C.abyss, { roughness: 1, metalness: 0 })
    );
    abyss.position.set(0, -1.55, -62);
    this.root.add(abyss);

    const river = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 170),
      material(C.water, { roughness: 0.3, metalness: 0.28, opacity: 0.9, side: THREE.DoubleSide })
    );
    river.rotation.x = -Math.PI / 2;
    river.position.set(0, -1.16, -58);
    this.root.add(river);
    this.river = river;

    const horizon = new THREE.Group();
    horizon.name = 'temple-runner-horizon';
    horizon.position.z = -44;
    const silhouette = material(0x1b2a25, { roughness: 1, metalness: 0 });
    const distantStone = material(0x34463c, { roughness: 1, metalness: 0 });
    for (const side of [-1, 1]) {
      for (let index = 0; index < 4; index += 1) {
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.1 + index * 0.35, 7 + index * 1.3, 5), silhouette);
        spire.position.set(side * (6.2 + index * 3.4), 2.1 + index * 0.45, -index * 2.5);
        spire.rotation.z = side * (0.04 + index * 0.018);
        horizon.add(spire);
      }
    }
    for (let tier = 0; tier < 4; tier += 1) {
      const templeTier = new THREE.Mesh(
        new THREE.BoxGeometry(9.4 - tier * 1.7, 0.85, 2.8 - tier * 0.35),
        tier % 2 ? silhouette : distantStone
      );
      templeTier.position.set(0, 0.15 + tier * 0.78, -tier * 0.28);
      horizon.add(templeTier);
    }
    const sanctum = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.7, 2), silhouette);
    sanctum.position.set(0, 4.25, -0.8);
    horizon.add(sanctum);
    const beacon = makeRune(0.3, C.goldGlow);
    beacon.position.set(0, 4.35, 0.25);
    horizon.add(beacon);
    this.root.add(horizon);
    this.horizon = horizon;

    const mistMaterial = new THREE.MeshBasicMaterial({
      color: 0xb8c6ad,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let index = 0; index < 7; index += 1) {
      const mist = new THREE.Mesh(new THREE.PlaneGeometry(12 + (index % 3) * 5, 1.8), mistMaterial.clone());
      mist.position.set(index % 2 ? -2.8 : 2.3, 0.65 + (index % 3) * 0.25, -14 - index * 17);
      mist.rotation.y = (index % 2 ? -1 : 1) * 0.08;
      mist.userData.startZ = mist.position.z;
      this.root.add(mist);
      this.mistBands.push(mist);
    }

    const positions = [];
    for (let index = 0; index < 72; index += 1) {
      positions.push(((index * 37) % 150) / 10 - 7.5, 0.35 + ((index * 19) % 36) / 18, -4 - ((index * 71) % 118));
    }
    const fireflyGeometry = new THREE.BufferGeometry();
    fireflyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const fireflyMaterial = new THREE.PointsMaterial({
      color: C.goldGlow,
      size: 0.055,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial);
    this.root.add(this.fireflies);
  }

  _makeTorch(side, localZ) {
    const torch = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 1.45, 7), material(0x302922, { roughness: 0.9 }));
    pole.position.y = 0.72;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.16, 8), material(0x6a4b2d, { metalness: 0.26, roughness: 0.58 }));
    bowl.position.y = 1.48;
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.4, 8),
      material(C.goldGlow, { emissive: C.ember, emissiveIntensity: 1.9, roughness: 0.2 })
    );
    flame.position.y = 1.76;
    flame.userData.flame = true;
    flame.userData.flamePhase = this.flames.length;
    this.flames.push(flame);
    torch.add(pole, bowl, flame);
    torch.position.set(side * 3.22, 0, localZ);
    return torch;
  }

  _buildTrack() {
    const track = new THREE.Group();
    track.name = 'runner-track';
    this.root.add(track);
    this.track = track;
    this.floorMaterial = material(C.stone, { roughness: 0.96, metalness: 0.01, map: this._stoneTexture });
    this.edgeMaterial = material(0x8e7441, { emissive: 0x5b421f, emissiveIntensity: 0.18, roughness: 0.75 });
    this.curbMaterial = material(C.stoneLight, { roughness: 0.96, metalness: 0.01 });
    this.mossMaterial = material(C.moss, { roughness: 1, metalness: 0 });
    const seamMaterial = material(C.stoneDark, { roughness: 1, opacity: 0.7 });
    this.cliffMaterial = material(0x38433c, { roughness: 1, metalness: 0 });
    this.ruinMaterial = material(0x667066, { roughness: 0.98, metalness: 0.01, map: this._stoneTexture });

    for (let index = 0; index < SEGMENT_COUNT; index += 1) {
      const segment = new THREE.Group();
      segment.position.z = 5 - index * SEGMENT_LENGTH;
      segment.userData.index = index;
      const floor = new THREE.Mesh(new THREE.BoxGeometry(5.72, 0.3, SEGMENT_LENGTH + 0.08), this.floorMaterial);
      floor.position.y = -0.18;
      segment.add(floor);

      for (const x of [-0.72, 0.72]) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.018, SEGMENT_LENGTH), seamMaterial);
        seam.position.set(x, -0.012, 0);
        segment.add(seam);
      }
      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, SEGMENT_LENGTH), this.curbMaterial);
        curb.position.set(side * 2.95, -0.05, 0);
        segment.add(curb);
        if (index % 2 === 0) {
          const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.08, 1.5), this.edgeMaterial);
          inlay.position.set(side * 2.8, 0.075, index % 4 ? -1.6 : 1.6);
          segment.add(inlay);
        }
        const moss = new THREE.Mesh(new THREE.BoxGeometry(0.42 + (index % 3) * 0.12, 0.08, SEGMENT_LENGTH * 0.82), this.mossMaterial);
        moss.position.set(side * (2.72 + (index % 2) * 0.1), 0.035, (index % 3 - 1) * 0.4);
        segment.add(moss);
        const cliff = new THREE.Mesh(new THREE.BoxGeometry(3.7, 1.35 + (index % 3) * 0.25, SEGMENT_LENGTH + 0.25), this.cliffMaterial);
        cliff.position.set(side * 5.02, -0.78, 0);
        cliff.rotation.z = side * (0.03 + (index % 2) * 0.025);
        segment.add(cliff);
      }

      if (index % 2 === 0) {
        segment.add(this._makeTorch(-1, -1.8 + (index % 3) * 0.45));
        if (index % 4 === 0) segment.add(this._makeTorch(1, 1.6));
      }
      if (index % 3 === 1) {
        const brokenWall = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.1 + (index % 2) * 0.5, 0.48), this.ruinMaterial);
        brokenWall.position.set((index % 2 ? -1 : 1) * 3.65, 0.45, -1.1);
        brokenWall.rotation.z = (index % 2 ? -1 : 1) * 0.12;
        segment.add(brokenWall);
      }
      track.add(segment);
      this.segments.push(segment);
    }
  }

  _buildGuardian() {
    const guardian = new THREE.Group();
    guardian.name = 'pursuing-stone-guardian';
    const stone = material(0x202824, { roughness: 0.98 });
    const moss = material(0x315239, { roughness: 1 });
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), stone);
    body.scale.set(1.3, 1.38, 0.92);
    body.position.y = 0.68;
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), stone);
    head.scale.set(1.1, 0.86, 0.95);
    head.position.y = 1.52;
    guardian.add(body, head);
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), moss);
      shoulder.position.set(side * 0.62, 1.05, 0);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.78, 4, 7), stone);
      arm.position.set(side * 0.78, 0.55, 0.06);
      arm.rotation.z = side * -0.34;
      arm.userData.guardianArm = side;
      this.guardianArms.push(arm);
      guardian.add(shoulder, arm);
    }
    const eyeMaterial = material(C.goldGlow, { emissive: C.ember, emissiveIntensity: 2.4, roughness: 0.1 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.045, 0.035), eyeMaterial);
      eye.position.set(side * 0.13, 1.56, 0.33);
      guardian.add(eye);
    }
    guardian.position.set(0, -0.35, 1.75);
    guardian.visible = false;
    this.root.add(guardian);
    this.guardian = guardian;
  }

  _buildTempleGate() {
    const gate = new THREE.Group();
    gate.name = 'temple-gate';
    gate.position.set(0, 0, -62);
    const stone = material(C.stoneDark, { roughness: 0.98 });
    const lightStone = material(C.stoneLight, { roughness: 0.94 });
    const fallback = new THREE.Group();
    fallback.name = 'monumental-gate-fallback';
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.08, 4.7, 1.35), stone);
      tower.position.set(side * 3.05, 2.1, 0);
      tower.rotation.z = side * -0.035;
      fallback.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.05, 4), lightStone);
      cap.position.set(side * 3.05, 4.82, 0);
      cap.rotation.y = Math.PI / 4;
      fallback.add(cap);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.78, 1.25), stone);
    lintel.position.y = 3.8;
    fallback.add(lintel);
    const crest = makeRune(0.52);
    crest.position.set(0, 4.25, 0.7);
    fallback.add(crest);
    gate.add(fallback);
    gate.add(this._makeTorch(-1, 0), this._makeTorch(1, 0));
    gate.children[1].position.x = -2.15;
    gate.children[2].position.x = 2.15;
    this.root.add(gate);
    this.gateFallback = fallback;
    this.gate = gate;
  }

  _makeObstacle(kind, lane) {
    const group = new THREE.Group();
    group.position.x = LANE_X[lane];
    group.userData.kind = kind;
    const fallback = new THREE.Group();
    fallback.name = `temple-runner-${kind}-fallback`;
    group.add(fallback);
    group.userData.fallback = fallback;
    if (kind === 'low') {
      const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 1.35, 8), this.ruinMaterial);
      fallen.rotation.z = Math.PI / 2;
      fallen.position.y = 0.35;
      fallback.add(fallen);
      for (const side of [-1, 1]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 6, 12), this.edgeMaterial);
        band.rotation.y = Math.PI / 2;
        band.position.set(side * 0.42, 0.35, 0);
        fallback.add(band);
      }
      const warningRune = makeRune(0.18, C.ember);
      warningRune.position.set(0, 0.36, 0.37);
      fallback.add(warningRune);
    } else if (kind === 'overhead') {
      const postMaterial = this.ruinMaterial;
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.05, 0.42), postMaterial);
        post.position.set(side * 0.61, 1.02, 0);
        post.rotation.z = side * 0.025;
        fallback.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 0.5), material(0x5a3c28, { roughness: 0.94 }));
      beam.position.y = 1.62;
      fallback.add(beam);
      for (let index = -1; index <= 1; index += 1) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.38, 6), material(C.ember, { emissive: 0x5c1f13, emissiveIntensity: 0.35 }));
        spike.position.set(index * 0.34, 1.3 - Math.abs(index) * 0.06, 0.02);
        spike.rotation.z = Math.PI;
        fallback.add(spike);
      }
    } else {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.38, 0.78), this.ruinMaterial);
      base.position.y = 0.18;
      fallback.add(base);
      const idol = new THREE.Mesh(new THREE.DodecahedronGeometry(0.64, 0), this.ruinMaterial);
      idol.scale.set(0.92, 1.42, 0.72);
      idol.position.y = 0.94;
      fallback.add(idol);
      const rune = makeRune(0.28, C.danger);
      rune.position.set(0, 0.95, 0.5);
      fallback.add(rune);
      for (const side of [-1, 1]) {
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.7, 5), this.ruinMaterial);
        shard.position.set(side * 0.48, 1.3, -0.02);
        shard.rotation.z = side * -0.28;
        fallback.add(shard);
      }
    }
    return group;
  }

  _makeCoin(lane, offset, height = 0.78) {
    const coin = new THREE.Group();
    const faceMaterial = material(C.goldGlow, { emissive: C.gold, emissiveIntensity: 0.9, metalness: 0.55, roughness: 0.24 });
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 12), faceMaterial);
    face.rotation.x = Math.PI / 2;
    const mark = makeRune(0.09, 0xffed9b);
    mark.position.z = 0.035;
    coin.add(face, mark);
    coin.position.set(LANE_X[lane], height, offset);
    return coin;
  }

  _buildRows() {
    PATTERNS.forEach((pattern, index) => {
      const group = new THREE.Group();
      group.position.z = -16 - index * ROW_LENGTH;
      const obstacles = pattern.obstacles.map(([kind, lane]) => {
        const mesh = this._makeObstacle(kind, lane);
        group.add(mesh);
        return { kind, lane, baseLane: lane, mesh };
      });
      const offsets = [-3.1, -1.6, 0, 1.6, 3.1];
      const coins = offsets.map((offset, coinIndex) => {
        const lane = pattern.route[coinIndex] ?? pattern.route[0] ?? 1;
        const height = pattern.heights?.[coinIndex] ?? 0.78;
        const mesh = this._makeCoin(lane, offset, height);
        group.add(mesh);
        return { mesh, lane, baseLane: lane, height, collected: false };
      });
      this.root.add(group);
      this.rows.push({ group, obstacles, coins, passed: false, recycleCount: 0, index });
    });
  }

  _textureUrl(path) {
    return new URL(`${ASSET_ROOT}environments/floating-ruins/textures/polyhaven/${path}`, import.meta.url).href;
  }

  async _loadTexture(path, { color = false, repeat = [1, 1] } = {}) {
    const texture = await new THREE.TextureLoader().loadAsync(this._textureUrl(path));
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
    texture.anisotropy = 4;
    return texture;
  }

  async _loadPBRSet(folder, stem, repeat) {
    const [map, normalMap, roughnessMap, bumpMap] = await Promise.all([
      this._loadTexture(`${folder}/${stem}_diff_2k.jpg`, { color: true, repeat }),
      this._loadTexture(`${folder}/${stem}_nor_gl_2k.jpg`, { repeat }),
      this._loadTexture(`${folder}/${stem}_rough_2k.jpg`, { repeat }),
      this._loadTexture(`${folder}/${stem}_disp_2k.jpg`, { repeat }),
    ]);
    return { map, normalMap, roughnessMap, bumpMap };
  }

  _applyPBRSet(target, set, tint = 0xffffff, bumpScale = 0.035) {
    if (!target || !set) return;
    target.map = set.map;
    target.normalMap = set.normalMap;
    target.roughnessMap = set.roughnessMap;
    target.bumpMap = set.bumpMap;
    target.bumpScale = bumpScale;
    target.normalScale?.set(0.52, 0.52);
    target.color.setHex(tint);
    target.roughness = 0.94;
    target.metalness = 0.01;
    target.needsUpdate = true;
  }

  async _loadPBRTextures() {
    const [path, wall, ground] = await Promise.all([
      this._loadPBRSet('stone_pathway_02', 'stone_pathway_02', [1.35, 2.1]),
      this._loadPBRSet('mossy_stone_wall', 'mossy_stone_wall', [1.6, 1.6]),
      this._loadPBRSet('forrest_ground_01', 'forrest_ground_01', [1.25, 2]),
    ]);
    this._pbrSets = { path, wall, ground };
    this._applyPBRSet(this.floorMaterial, path, ZONES[this._activeZone].path, 0.024);
    this._applyPBRSet(this.curbMaterial, path, 0xb8b8a5, 0.026);
    this._applyPBRSet(this.ruinMaterial, wall, 0xb6b39a, 0.04);
    this._applyPBRSet(this.cliffMaterial, wall, 0x8d9482, 0.055);
    this._applyPBRSet(this.mossMaterial, ground, ZONES[this._activeZone].moss, 0.028);
    this.decorRoot?.traverse((object) => {
      if (!object.isMesh || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => this._styleImportedMaterial(item));
    });
    this.gate?.traverse((object) => {
      if (!object.isMesh || !object.material || object.userData.flame || object.userData.signatureAsset) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => this._styleImportedMaterial(item));
    });
    this._stoneTexture?.dispose();
    this._stoneTexture = null;
  }

  _styleImportedMaterial(item) {
    if (!item) return;
    const name = (item.name || '').toLowerCase();
    item.roughness = Math.max(0.82, item.roughness ?? 0.9);
    item.metalness = Math.min(0.08, item.metalness ?? 0);
    if (name.includes('leaf') || name.includes('grass')) {
      item.color.setHex(name.includes('leaf') ? 0x3f7438 : 0x568d43);
      item.map = null;
      item.normalMap = null;
      item.roughnessMap = null;
      item.bumpMap = null;
    } else if (name.includes('wood') || name.includes('bark')) {
      item.color.setHex(0x573824);
    } else if (name.includes('dirt')) {
      item.color.setHex(0x655d49);
    } else if (name.includes('purple')) {
      item.color.setHex(0x926ab5);
    } else if (name.includes('red')) {
      item.color.setHex(0xc14e3e);
    } else if (name.includes('stone') || name.includes('rock') || name.includes('wall') || name.includes('default')) {
      if (this._pbrSets?.wall) this._applyPBRSet(item, this._pbrSets.wall, 0xb3b098, 0.036);
      else item.color.setHex(0x777b6d);
    }
    item.needsUpdate = true;
  }

  async _loadAsset(path) {
    if (!this._assetPromises.has(path)) {
      const loader = new GLTFLoader();
      const url = new URL(`${ASSET_ROOT}${path}`, import.meta.url).href;
      this._assetPromises.set(path, loader.loadAsync(url).then((result) => result.scene));
    }
    return this._assetPromises.get(path);
  }

  _runnerAssetUrl(path) {
    return new URL(`../${path}`, import.meta.url).href;
  }

  _prepareRunnerProp(root, key) {
    const layout = TEMPLE_RUNNER_PROP_LAYOUT[key];
    if (!layout) throw new Error(`Missing runner prop layout: ${key}`);
    const wrapper = new THREE.Group();
    wrapper.name = `temple-runner-prop-${key}`;
    root.rotation.y = layout.rotationY || 0;
    wrapper.add(root);
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = true;
      object.frustumCulled = true;
      object.userData.runnerProp = key;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => {
        if (!item) return;
        if ('envMapIntensity' in item) item.envMapIntensity = Math.min(0.72, item.envMapIntensity ?? 0.62);
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'].forEach((textureKey) => {
          const texture = item[textureKey];
          if (!texture) return;
          texture.anisotropy = Math.min(4, Math.max(1, texture.anisotropy || 1));
          texture.needsUpdate = true;
        });
      });
    });
    wrapper.updateMatrixWorld(true);
    const initialBounds = new THREE.Box3().setFromObject(wrapper);
    const size = initialBounds.getSize(new THREE.Vector3());
    const axisSize = size[layout.fitAxis] || Math.max(size.x, size.y, size.z);
    if (axisSize > 0) root.scale.multiplyScalar(layout.targetSize / axisSize);
    if (layout.scaleX) root.scale.x *= layout.scaleX;
    if (layout.scaleY) root.scale.y *= layout.scaleY;
    if (layout.scaleZ) root.scale.z *= layout.scaleZ;
    wrapper.updateMatrixWorld(true);
    const fittedBounds = new THREE.Box3().setFromObject(wrapper);
    const center = fittedBounds.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y += layout.groundY - fittedBounds.min.y;
    wrapper.updateMatrixWorld(true);
    return wrapper;
  }

  async _loadRunnerProp(key) {
    const path = RUNNER_PROP_PATHS[key];
    if (!path) throw new Error(`Unknown runner prop: ${key}`);
    const loader = new GLTFLoader();
    const result = await loader.loadAsync(this._runnerAssetUrl(path));
    const root = result.scene || result.scenes?.[0];
    if (!root) throw new Error(`Missing scene in runner prop ${key}`);
    return this._prepareRunnerProp(root, key);
  }

  _cloneRunnerProp(template, key) {
    const clone = template.clone(true);
    clone.name = `temple-runner-prop-${key}-instance`;
    return clone;
  }

  async _loadRunnerProps() {
    if (this._runnerPropLoadStarted) return this._runnerPropLoadPromise;
    this._runnerPropLoadStarted = true;
    this._runnerPropLoadPromise = (async () => {
      const entries = await Promise.allSettled(
        TEMPLE_RUNNER_ASSETS.props.map((asset) => this._loadRunnerProp(asset.key)),
      );
      entries.forEach((entry, index) => {
        const asset = TEMPLE_RUNNER_ASSETS.props[index];
        if (entry.status === 'fulfilled') this.runnerPropTemplates.set(asset.key, entry.value);
        else console.warn(`[TempleRunner] ${asset.key} prop unavailable; keeping fallback.`, entry.reason);
      });
      this.rows.forEach((row) => {
        row.obstacles.forEach((obstacle) => {
          const key = OBSTACLE_PROP_KEYS[obstacle.kind];
          const template = this.runnerPropTemplates.get(key);
          if (!template || obstacle.mesh.userData.runnerPropInstalled) return;
          obstacle.mesh.add(this._cloneRunnerProp(template, key));
          obstacle.mesh.userData.runnerPropInstalled = true;
          obstacle.mesh.userData.fallback.visible = false;
        });
      });
      return this.runnerPropTemplates;
    })();
    return this._runnerPropLoadPromise;
  }

  _signatureUrl(key) {
    const path = LANDMARK_PATHS[key];
    if (!path) throw new Error(`Unknown temple runner landmark: ${key}`);
    return new URL(`../${path}`, import.meta.url).href;
  }

  _prepareSignatureModel(root, key, targetSize) {
    const wrapper = new THREE.Group();
    wrapper.name = `temple-runner-signature-${key}`;
    wrapper.add(root);
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
      object.frustumCulled = true;
      object.userData.signatureAsset = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => {
        if (!item) return;
        if ('envMapIntensity' in item) item.envMapIntensity = Math.min(0.58, item.envMapIntensity ?? 0.42);
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((textureKey) => {
          const texture = item[textureKey];
          if (!texture) return;
          texture.anisotropy = Math.min(2, Math.max(1, texture.anisotropy || 1));
          texture.needsUpdate = true;
        });
      });
    });
    wrapper.updateMatrixWorld(true);
    const initialBounds = new THREE.Box3().setFromObject(wrapper);
    const size = initialBounds.getSize(new THREE.Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z);
    if (maxDimension > 0) root.scale.multiplyScalar(targetSize / maxDimension);
    wrapper.updateMatrixWorld(true);
    const fittedBounds = new THREE.Box3().setFromObject(wrapper);
    const center = fittedBounds.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= fittedBounds.min.y;
    wrapper.updateMatrixWorld(true);
    return wrapper;
  }

  async _loadSignatureModel(key, targetSize) {
    const loader = new GLTFLoader();
    const result = await loader.loadAsync(this._signatureUrl(key));
    const root = result.scene || result.scenes?.[0];
    if (!root) throw new Error(`Missing scene in landmark ${key}`);
    return this._prepareSignatureModel(root, key, targetSize);
  }

  _registerMovingLandmark(model, { z, sideOffset = 0, rotationY = 0 } = {}) {
    model.position.set(sideOffset, 0, z);
    model.rotation.y = rotationY;
    model.userData.runnerStartZ = z;
    model.userData.sideOffset = sideOffset;
    this.root.add(model);
    this.decorItems.push(model);
  }

  _registerMapChunk(model, { x, y, z, rotationY = 0 } = {}) {
    model.position.set(x, y, z);
    model.rotation.y = rotationY;
    model.userData.runnerStartZ = z;
    model.userData.sideOffset = x;
    model.userData.mapCoordinate = { x, y, z, rotationY };
    this.mapRoot.add(model);
    this.mapItems.push(model);
    this.signatureMapChunks.push(model);
  }

  _cloneSignatureModel(model, key, index) {
    const clone = model.clone(true);
    clone.name = `temple-runner-signature-${key}-${index}`;
    clone.traverse((object) => {
      if (object.isMesh) object.userData.signatureAsset = true;
    });
    return clone;
  }

  async _installSignatureLandmark(key) {
    if (this.signatureLandmarks.has(key)) return this.signatureLandmarks.get(key);
    if (key === 'road' && TEMPLE_RUNNER_MAP_LAYOUT.road.renderTiles !== true) return null;
    const targetSizes = Object.fromEntries(Object.entries(TEMPLE_RUNNER_MAP_LAYOUT)
      .map(([name, config]) => [name, config.targetSize]));
    const model = await this._loadSignatureModel(key, targetSizes[key]);
    if (key === 'road') {
      const layout = TEMPLE_RUNNER_MAP_LAYOUT.road;
      this.segments.forEach((segment, index) => {
        const tile = index === 0 ? model : this._cloneSignatureModel(model, key, index);
        tile.position.set(0, layout.y, 0);
        tile.rotation.y = layout.rotationY;
        tile.userData.mapCoordinate = { segmentIndex: index, x: 0, y: layout.y, z: 0 };
        segment.add(tile);
        this.signatureRoadTiles.push(tile);
      });
    } else if (key === 'gate') {
      const layout = TEMPLE_RUNNER_MAP_LAYOUT.gate;
      this.gate.position.z = layout.z;
      model.position.set(layout.x, layout.y, 0);
      model.rotation.y = layout.rotationY;
      model.userData.mapCoordinate = { ...layout };
      this.gate.add(model);
      this.gateFallback.visible = false;
      if (this.decorGateAsset) this.decorGateAsset.visible = false;
    } else if (key === 'checkpoint') {
      const layout = TEMPLE_RUNNER_MAP_LAYOUT.checkpoint;
      this._registerMovingLandmark(model, { z: layout.z, sideOffset: layout.x, rotationY: layout.rotationY });
      model.position.y = layout.y;
      model.userData.mapCoordinate = { ...layout };
    } else if (key === 'treePortal') {
      const layout = TEMPLE_RUNNER_MAP_LAYOUT.treePortal;
      this._registerMovingLandmark(model, { z: layout.z, sideOffset: layout.x, rotationY: layout.rotationY });
      model.position.y = layout.y;
      model.userData.mapCoordinate = { ...layout };
    } else {
      const layout = TEMPLE_RUNNER_MAP_LAYOUT.worldMap;
      layout.chunks.forEach((coordinate, index) => {
        const chunk = index === 0 ? model : this._cloneSignatureModel(model, key, index);
        this._registerMapChunk(chunk, coordinate);
      });
      this.signatureVista = model;
    }
    this.signatureLandmarks.set(key, model);
    return model;
  }

  async _loadSignatureLandmarks() {
    if (this._signatureLoadStarted) return this._signatureLoadPromise;
    this._signatureLoadStarted = true;
    this._signatureLoadPromise = (async () => {
      const essentialKeys = [
        ...(TEMPLE_RUNNER_MAP_LAYOUT.road.renderTiles === true ? ['road'] : []),
        'gate',
      ];
      const essential = await Promise.allSettled(essentialKeys.map((key) => this._installSignatureLandmark(key)));
      essential.forEach((result, index) => {
        if (result.status === 'rejected') console.warn(`[TempleRunner] ${essentialKeys[index]} landmark unavailable; keeping fallback.`, result.reason);
      });
      for (const key of ['checkpoint', 'treePortal', 'worldMap']) {
        try {
          await this._installSignatureLandmark(key);
        } catch (error) {
          console.warn(`[TempleRunner] ${key} landmark unavailable; keeping procedural scene.`, error);
        }
      }
    })();
    return this._signatureLoadPromise;
  }

  _groundAsset(root, scale, sideOffset, z, rotationY = 0) {
    const model = root.clone(true);
    model.scale.setScalar(scale);
    model.rotation.y = rotationY;
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    model.position.set(sideOffset, -bounds.min.y, z);
    model.userData.runnerStartZ = z;
    model.userData.sideOffset = sideOffset;
    model.traverse((object) => {
      if (!object.isMesh || !object.material) return;
      object.material = Array.isArray(object.material) ? object.material.map((item) => item.clone()) : object.material.clone();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((item) => {
        this._styleImportedMaterial(item);
      });
    });
    return model;
  }

  async _loadDecorations() {
    await this._loadRunnerProps();
    const decor = new THREE.Group();
    decor.name = 'temple-runner-decor';
    this.root.add(decor);
    this.decorRoot = decor;
    const add = (model) => {
      model.userData.distanceCulled = true;
      decor.add(model);
      this.decorItems.push(model);
    };
    const entries = await Promise.allSettled([
      this._loadAsset('architecture/pillar-stone.glb'),
      this._loadAsset('nature/rock_largeA.glb'),
      this._loadAsset('architecture/wall-arch.glb'),
      this._loadAsset('architecture/wall-broken.glb'),
      this._loadAsset('nature/statue_obelisk.glb'),
      this._loadAsset('nature/plant_bushDetailed.glb'),
      this._loadAsset('nature/grass_large.glb'),
      this._loadAsset('nature/mushroom_redGroup.glb'),
      this._loadAsset('nature/flower_purpleA.glb'),
    ]);
    const [pillar, rock, arch, wall, obelisk, bush, grass, mushroom, flower] = entries.map((entry) => entry.status === 'fulfilled' ? entry.value : null);
    const lantern = this.runnerPropTemplates.get('magicLamp');
    const tree = this.runnerPropTemplates.get('ruinTree');
    for (let index = 0; index < 12; index += 1) {
      const z = -7 - index * 11.2;
      const side = index % 2 ? -1 : 1;
      if (tree) {
        add(this._groundAsset(tree, 1.25 + (index % 3) * 0.13, side * 4.45, z - 2.5, side * -0.18));
        if (index % 3 === 0) add(this._groundAsset(tree, 0.92, -side * 5.2, z - 7.5, side * 0.26));
      }
      if (pillar && index % 2 === 0) add(this._groundAsset(pillar, 0.78, -side * 3.5, z, side * 0.1));
      if (rock && index % 3 !== 0) add(this._groundAsset(rock, 0.72, side * 3.75, z - 4.2, index * 0.4));
      if (wall && index % 3 === 1) add(this._groundAsset(wall, 0.95, -side * 4.05, z - 5.4, side * Math.PI / 2));
      if (obelisk && index % 4 === 2) add(this._groundAsset(obelisk, 0.82, side * 4.25, z - 1, side * 0.12));
      if (lantern && index % 3 === 2) add(this._groundAsset(lantern, 0.9, -side * 3.18, z - 2.2));
      if (bush) {
        add(this._groundAsset(bush, 1.05 + (index % 3) * 0.12, side * 3.62, z - 0.6, index * 0.41));
        add(this._groundAsset(bush, 0.82, -side * 4.75, z - 6.3, -index * 0.29));
      }
      if (grass) add(this._groundAsset(grass, 1.35, -side * 3.48, z - 3.7, index * 0.53));
      if (mushroom && index % 3 === 0) add(this._groundAsset(mushroom, 0.92, side * 3.72, z - 6.8, index * 0.37));
      if (flower && index % 2 === 1) add(this._groundAsset(flower, 1.08, -side * 3.6, z - 5.1, -index * 0.44));
    }
    if (arch) {
      const templeArch = this._groundAsset(arch, 1.72, 0, 0, Math.PI);
      templeArch.userData.sideOffset = 0;
      templeArch.visible = !this.signatureLandmarks.has('gate');
      this.gate.add(templeArch);
      this.decorGateAsset = templeArch;
      if (!this.signatureLandmarks.has('gate')) this.gateFallback.visible = false;
    }
  }

  _curveAt(z, distance = 0) {
    const a = distance * 0.022;
    const b = distance * 0.009;
    return (Math.sin(a - z * 0.022) - Math.sin(a)) * 0.62
      + (Math.sin(b - z * 0.009) - Math.sin(b)) * 0.34;
  }

  _applyLaneShift(row, shift) {
    row.obstacles.forEach((obstacle) => {
      obstacle.lane = (obstacle.baseLane + shift) % 3;
      obstacle.mesh.position.x = LANE_X[obstacle.lane];
      obstacle.mesh.visible = true;
    });
    row.coins.forEach((coin) => {
      coin.lane = (coin.baseLane + shift) % 3;
      coin.mesh.position.x = LANE_X[coin.lane];
      coin.mesh.position.y = coin.height;
      coin.mesh.visible = true;
      coin.collected = false;
    });
  }

  _setZone(zoneIndex) {
    this._activeZone = zoneIndex % ZONES.length;
    const zone = ZONES[this._activeZone];
    this.floorMaterial.color.setHex(zone.path);
    this.mossMaterial.color.setHex(zone.moss);
    this.edgeMaterial.color.setHex(zone.edge);
    this.edgeMaterial.emissive.setHex(zone.edge);
    if (this.scene.fog) this.scene.fog.color.setHex(zone.fog);
  }

  setVisible(visible) {
    this.root.visible = visible;
    if (visible) {
      this._setZone(this.state.zone || 0);
      this._loadSignatureLandmarks();
      if (!this._decorLoadStarted) {
        this._decorLoadStarted = true;
        this._loadDecorations().catch((error) => {
          console.warn('[TempleRunner] Decoration assets unavailable; keeping procedural fallback.', error);
        });
      }
      if (!this._pbrLoadStarted) {
        this._pbrLoadStarted = true;
        this._loadPBRTextures().catch((error) => {
          console.warn('[TempleRunner] CC0 PBR textures unavailable; keeping procedural fallback.', error);
        });
      }
    }
  }

  setStage() {}
  applyEvent() {}

  setState(state = {}) {
    this.state = { ...this.state, ...state };
  }

  advance(dt = 1 / 60, state = null) {
    if (state) this.setState(state);
    this.update(dt);
    return this.consumeEvents();
  }

  update(dt = 0) {
    if (!this.root.visible) return;
    const delta = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const speed = Math.max(0, this.state.speed || 0);
    const distance = this.state.distance || 0;
    this._time += delta;
    this._lastEvents = [];

    const zone = Math.max(0, Math.trunc(this.state.zone || 0)) % ZONES.length;
    if (zone !== this._activeZone) {
      this._setZone(zone);
      this._lastEvents.push({ type: 'section', zone: ZONES[zone].key });
    }
    const sectionProgress = ((distance % 110) + 110) % 110 / 110;
    const checkpointLandmark = this.signatureLandmarks.get('checkpoint');
    const treePortalLandmark = this.signatureLandmarks.get('treePortal');
    const gateLandmark = this.signatureLandmarks.get('gate');
    if (this.signatureMapChunks.length) this.signatureMapChunks.forEach((chunk) => { chunk.visible = true; });
    if (checkpointLandmark) checkpointLandmark.visible = zone === 0 && sectionProgress >= 0.2;
    if (treePortalLandmark) treePortalLandmark.visible = zone === 1 && treePortalLandmark.position.z < -12;
    if (gateLandmark) gateLandmark.visible = zone === 2;

    this.segments.forEach((segment) => {
      segment.position.z += speed * delta;
      if (segment.position.z > 12) segment.position.z -= TRACK_CYCLE;
      const curve = this._curveAt(segment.position.z, distance);
      const nextCurve = this._curveAt(segment.position.z - 1, distance);
      segment.position.x = curve;
      segment.rotation.y = Math.atan2(nextCurve - curve, 1);
    });
    this.flames.forEach((flame) => {
      const phase = flame.userData.flamePhase || 0;
      flame.scale.y = 0.82 + Math.sin(this._time * 11 + phase) * 0.18;
      flame.rotation.z = Math.sin(this._time * 7 + phase) * 0.08;
    });

    this.decorItems.forEach((item) => {
      item.position.z += speed * delta;
      if (item.position.z > 14) item.position.z -= ROW_CYCLE;
      item.position.x = (item.userData.sideOffset || 0) + this._curveAt(item.position.z, distance);
      if (item.userData.distanceCulled) item.visible = item.position.z > -58 && item.position.z < 16;
    });

    this.mapItems.forEach((item) => {
      item.position.z += speed * delta;
      if (item.position.z > 18) item.position.z -= MAP_CYCLE;
      item.position.x = (item.userData.sideOffset || 0) + this._curveAt(item.position.z, distance) * 0.55;
    });

    this.rows.forEach((row) => {
      row.group.position.z += speed * delta;
      row.group.position.x = this._curveAt(row.group.position.z, distance);
      row.group.rotation.y = Math.atan2(this._curveAt(row.group.position.z - 1, distance) - row.group.position.x, 1);
      const obstacleVisible = row.group.position.z > -58 && row.group.position.z <= 0.55;
      row.obstacles.forEach((obstacle) => { obstacle.mesh.visible = obstacleVisible; });
      if (row.group.position.z > -0.06 && !row.passed) {
        row.passed = true;
        if (row.obstacles.length) {
          this._lastEvents.push({
            type: 'challenge',
            obstacles: row.obstacles.map(({ kind, lane }) => ({ kind, lane })),
          });
        }
      }
      row.coins.forEach((coin, coinIndex) => {
        const worldZ = row.group.position.z + coin.mesh.position.z;
        coin.mesh.visible = !coin.collected && worldZ > -52 && worldZ < 5;
        if (coin.collected || !coin.mesh.visible) return;
        if (worldZ > -0.34 && worldZ < 0.52) {
          coin.collected = true;
          coin.mesh.visible = false;
          if (coin.lane === this.state.lane) {
            this._lastEvents.push({ type: 'coin', lane: coin.lane });
          }
        }
        coin.mesh.rotation.y += delta * (4.4 + coinIndex * 0.12);
        coin.mesh.position.y = coin.height + Math.sin(this._time * 5 + coinIndex) * 0.045;
      });
      if (row.group.position.z > 0.55) row.obstacles.forEach((obstacle) => { obstacle.mesh.visible = false; });
      if (row.group.position.z > 10) {
        row.group.position.z -= ROW_CYCLE;
        row.passed = false;
        row.recycleCount += 1;
        this._applyLaneShift(row, (row.recycleCount + row.index * 2) % 3);
      }
    });

    this.gate.position.z += speed * delta;
    if (this.gate.position.z > 13) this.gate.position.z -= ROW_CYCLE;
    this.gate.position.x = this._curveAt(this.gate.position.z, distance);
    this.gate.rotation.y = Math.atan2(this._curveAt(this.gate.position.z - 1, distance) - this.gate.position.x, 1);

    const danger = Math.max(0, Math.min(1, this.state.danger || 0));
    this.guardian.visible = danger > 0.24;
    if (this.guardian.visible) {
      const scale = 0.42 + danger * 0.25;
      this.guardian.scale.setScalar(scale);
      this.guardian.position.x += ((LANE_X[this.state.lane] || 0) * 0.34 - this.guardian.position.x) * 0.06;
      this.guardian.position.y = -0.96 + Math.sin(this._time * 8) * 0.035;
      this.guardian.position.z = 1.25 - danger * 0.3;
      this.guardianArms.forEach((arm) => {
        arm.rotation.x = Math.sin(this._time * 8 + arm.userData.guardianArm) * 0.42;
      });
    }

    this.mistBands.forEach((mist, index) => {
      mist.position.z += speed * delta * 0.62;
      if (mist.position.z > 5) mist.position.z -= 118;
      mist.position.x = this._curveAt(mist.position.z, distance) + Math.sin(this._time * 0.35 + index) * 2.2;
    });
    if (this.fireflies) {
      this.fireflies.rotation.y = Math.sin(this._time * 0.12) * 0.05;
      this.fireflies.material.opacity = 0.58 + Math.sin(this._time * 2.2) * 0.12;
    }
    if (this.river?.material) this.river.material.color.offsetHSL(0, 0, Math.sin(this._time * 0.4) * 0.0001);
  }

  consumeEvents() {
    const events = this._lastEvents;
    this._lastEvents = [];
    return events;
  }

  collectCoin(lane) {
    for (const row of this.rows) {
      for (const coin of row.coins) {
        const worldZ = row.group.position.z + coin.mesh.position.z;
        if (!coin.collected && coin.lane === lane && worldZ > -0.65 && worldZ < 0.7) {
          coin.collected = true;
          coin.mesh.visible = false;
          return true;
        }
      }
    }
    return false;
  }

  reset() {
    this.state = {
      lane: 1, jumpY: 0, slide: 0, speed: 8.2, distance: 0, coins: 0, score: 0,
      collisions: 0, laneSwitches: 0, combo: 0, multiplier: 1, danger: 0.14, stumble: 0, zone: 0,
    };
    this._time = 0;
    this._setZone(0);
    this.segments.forEach((segment, index) => {
      segment.position.set(0, 0, 5 - index * SEGMENT_LENGTH);
      segment.rotation.y = 0;
    });
    this.rows.forEach((row, index) => {
      row.group.position.set(0, 0, -16 - index * ROW_LENGTH);
      row.group.rotation.y = 0;
      row.passed = false;
      row.recycleCount = 0;
      this._applyLaneShift(row, 0);
    });
    this.decorItems.forEach((item) => {
      if (Number.isFinite(item.userData.runnerStartZ)) item.position.z = item.userData.runnerStartZ;
      item.position.x = item.userData.sideOffset || 0;
    });
    this.mapItems.forEach((item) => {
      if (Number.isFinite(item.userData.runnerStartZ)) item.position.z = item.userData.runnerStartZ;
      item.position.x = item.userData.sideOffset || 0;
    });
    this.mistBands.forEach((mist) => { mist.position.z = mist.userData.startZ; });
    this.gate.position.set(0, 0, TEMPLE_RUNNER_MAP_LAYOUT.gate.z);
    this.gate.rotation.y = 0;
    this.guardian.visible = false;
    this._lastEvents = [];
  }
}
