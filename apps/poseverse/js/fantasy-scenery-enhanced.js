// 奇幻章节魔法风格增强场景元素
import * as THREE from 'three';

/**
 * 创建魔法雾气粒子系统
 */
export function createFantasyFog(scene) {
  const fogCount = 100;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(fogCount * 3);
  const velocities = new Float32Array(fogCount * 3);
  const scales = new Float32Array(fogCount);

  for (let i = 0; i < fogCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 20;
    positions[i * 3 + 1] = Math.random() * 5;
    positions[i * 3 + 2] = -Math.random() * 100;

    velocities[i * 3] = (Math.random() - 0.5) * 0.1;
    velocities[i * 3 + 1] = Math.random() * 0.05;
    velocities[i * 3 + 2] = 0.1 + Math.random() * 0.1;

    scales[i] = 0.3 + Math.random() * 0.4;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
  geometry.setAttribute('scale', new THREE.BufferAttribute(scales, 1));

  // 创建发光纹理
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(167,139,250,1)');
  gradient.addColorStop(0.5, 'rgba(167,139,250,0.5)');
  gradient.addColorStop(1, 'rgba(167,139,250,0)');

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);

  const material = new THREE.PointsMaterial({
    size: 0.8,
    color: 0xA78BFA,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    map: texture,
    sizeAttenuation: true
  });

  const fogParticles = new THREE.Points(geometry, material);
  scene.add(fogParticles);

  return fogParticles;
}

/**
 * 更新魔法雾气动画
 */
export function updateFantasyFog(fogParticles, deltaTime, gameSpeed = 1) {
  if (!fogParticles) return;

  const geometry = fogParticles.geometry;
  const pos = geometry.attributes.position.array;
  const vel = geometry.attributes.velocity.array;
  const count = pos.length / 3;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;

    pos[i3] += vel[i3] * deltaTime * 60;
    pos[i3 + 1] += vel[i3 + 1] * deltaTime * 60;
    pos[i3 + 2] += vel[i3 + 2] * deltaTime * 60 * gameSpeed;

    // 循环重置
    if (pos[i3 + 2] > 10) {
      pos[i3 + 2] = -100;
      pos[i3] = (Math.random() - 0.5) * 20;
      pos[i3 + 1] = Math.random() * 5;
    }

    // 水平边界
    if (Math.abs(pos[i3]) > 10) {
      pos[i3] = (Math.random() - 0.5) * 20;
    }
  }

  geometry.attributes.position.needsUpdate = true;
}

/**
 * 创建漂浮魔法水晶
 */
export function createFloatingCrystals(scene) {
  const crystals = [];
  const count = 6;

  for (let i = 0; i < count; i++) {
    const geo = new THREE.OctahedronGeometry(0.3 + Math.random() * 0.2, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xA78BFA,
      emissive: 0xA78BFA,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.7,
      roughness: 0.2,
      metalness: 0.8
    });

    const crystal = new THREE.Mesh(geo, mat);
    const side = i % 2 === 0 ? 1 : -1;
    crystal.position.set(
      side * (3 + Math.random() * 4),
      1 + Math.random() * 2,
      -10 - i * 8
    );

    scene.add(crystal);

    crystals.push({
      mesh: crystal,
      light: null,
      initialY: crystal.position.y,
      rotationSpeed: (Math.random() - 0.5) * 2,
      phase: Math.random() * Math.PI * 2
    });
  }

  return crystals;
}

/**
 * 更新漂浮水晶动画
 */
export function updateFloatingCrystals(crystals, time) {
  if (!crystals) return;

  crystals.forEach((crystal) => {
    // 上下漂浮
    crystal.mesh.position.y = crystal.initialY + Math.sin(time * 0.8 + crystal.phase) * 0.3;
    if (crystal.light) crystal.light.position.y = crystal.mesh.position.y;

    // 自转
    crystal.mesh.rotation.y += crystal.rotationSpeed * 0.01;
    crystal.mesh.rotation.x += crystal.rotationSpeed * 0.005;

    // 发光脉冲
    const pulse = Math.sin(time * 2 + crystal.phase) * 0.5 + 0.5;
    crystal.mesh.material.emissiveIntensity = 0.3 + pulse * 0.4;
    if (crystal.light) crystal.light.intensity = 0.4 + pulse * 0.3;
  });
}

/**
 * 创建魔法能量流
 */
export function createMagicEnergyStreams(scene) {
  const streams = [];
  const streamCount = 3;

  for (let i = 0; i < streamCount; i++) {
    const points = [];
    const segments = 30;

    for (let j = 0; j < segments; j++) {
      const t = j / segments;
      const x = Math.sin(t * Math.PI * 2 + i) * 2;
      const y = t * 4;
      const z = -10 - i * 15;
      points.push(new THREE.Vector3(x, y, z));
    }

    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, 30, 0.05, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0xEC4899,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending
    });

    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    scene.add(tube);

    streams.push({
      mesh: tube,
      curve: curve,
      phase: i * Math.PI / 3
    });
  }

  return streams;
}

/**
 * 更新魔法能量流动画
 */
export function updateMagicStreams(streams, time) {
  if (!streams) return;

  streams.forEach((stream) => {
    const mat = stream.mesh.material;
    mat.opacity = 0.4 + Math.sin(time * 2 + stream.phase) * 0.2;
  });
}

/**
 * 创建魔法传送门特效
 */
export function createMagicPortal(scene, position) {
  const portalGroup = new THREE.Group();

  // 外圈旋转环
  const ringGeo = new THREE.TorusGeometry(1.2, 0.08, 16, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xA78BFA,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending
  });
  const outerRing = new THREE.Mesh(ringGeo, ringMat);
  portalGroup.add(outerRing);

  // 内圈旋转环
  const innerRingGeo = new THREE.TorusGeometry(0.9, 0.06, 16, 32);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xEC4899,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  portalGroup.add(innerRing);

  // 中心光盘
  const discGeo = new THREE.CircleGeometry(0.8, 32);
  const discMat = new THREE.MeshBasicMaterial({
    color: 0x8B5CF6,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  portalGroup.add(disc);

  portalGroup.position.copy(position);
  scene.add(portalGroup);

  return {
    group: portalGroup,
    outerRing: outerRing,
    innerRing: innerRing,
    disc: disc
  };
}

/**
 * 更新魔法传送门动画
 */
export function updateMagicPortal(portal, time) {
  if (!portal) return;

  portal.outerRing.rotation.z = time * 0.5;
  portal.innerRing.rotation.z = -time * 0.8;

  const pulse = Math.sin(time * 3) * 0.5 + 0.5;
  portal.disc.material.opacity = 0.3 + pulse * 0.3;
  portal.disc.scale.setScalar(0.95 + pulse * 0.1);
}
