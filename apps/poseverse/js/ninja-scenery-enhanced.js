// 忍者章节武道风格增强场景元素
import * as THREE from 'three';

/**
 * 创建道场竹墙
 */
export function createDojoBambooWalls(scene) {
  const walls = [];
  const wallCount = 10;

  for (let i = 0; i < wallCount; i++) {
    const wallGeo = new THREE.PlaneGeometry(1.5, 3);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x3a2810,
      roughness: 0.9,
      metalness: 0.1,
      transparent: true,
      opacity: 0.8
    });

    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.position.set(-5, 1.5, -i * 10);
    leftWall.rotation.y = Math.PI / 2;

    const rightWall = new THREE.Mesh(wallGeo, wallMat.clone());
    rightWall.position.set(5, 1.5, -i * 10);
    rightWall.rotation.y = -Math.PI / 2;

    scene.add(leftWall);
    scene.add(rightWall);

    walls.push(leftWall, rightWall);
  }

  return walls;
}

/**
 * 创建榻榻米地板
 */
export function createTatamiFloor(scene) {
  const floorGeo = new THREE.PlaneGeometry(12, 100);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x2a1810,
    roughness: 0.9,
    metalness: 0.1
  });

  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  floor.receiveShadow = true;

  scene.add(floor);
  return floor;
}

/**
 * 创建火焰粒子系统
 */
export function createFlameParticles(scene, position) {
  const particleCount = 50;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  const velocities = new Float32Array(particleCount * 3);
  const lifetimes = new Float32Array(particleCount);
  const sizes = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 0.3;
    positions[i * 3 + 1] = Math.random() * 0.5;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 0.3;

    velocities[i * 3] = (Math.random() - 0.5) * 0.2;
    velocities[i * 3 + 1] = 0.5 + Math.random() * 1.0;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.2;

    lifetimes[i] = Math.random();
    sizes[i] = 0.1 + Math.random() * 0.2;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
  geometry.setAttribute('lifetime', new THREE.BufferAttribute(lifetimes, 1));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

  // 创建火焰渐变纹理
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,220,100,1)');
  gradient.addColorStop(0.4, 'rgba(255,150,60,0.8)');
  gradient.addColorStop(0.7, 'rgba(255,80,40,0.4)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);

  const material = new THREE.PointsMaterial({
    size: 0.3,
    color: 0xFB923C,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    map: texture,
    sizeAttenuation: true
  });

  const flame = new THREE.Points(geometry, material);
  flame.position.copy(position);

  scene.add(flame);
  return flame;
}

/**
 * 更新火焰粒子动画
 */
export function updateFlameParticles(flame, deltaTime) {
  if (!flame) return;

  const geometry = flame.geometry;
  const pos = geometry.attributes.position.array;
  const vel = geometry.attributes.velocity.array;
  const life = geometry.attributes.lifetime.array;
  const count = pos.length / 3;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;

    // 更新生命周期
    life[i] += deltaTime * 0.5;
    if (life[i] > 1) {
      life[i] = 0;
      pos[i3] = (Math.random() - 0.5) * 0.3;
      pos[i3 + 1] = 0;
      pos[i3 + 2] = (Math.random() - 0.5) * 0.3;
    }

    // 移动粒子
    pos[i3] += vel[i3] * deltaTime;
    pos[i3 + 1] += vel[i3 + 1] * deltaTime;
    pos[i3 + 2] += vel[i3 + 2] * deltaTime;

    // 风向扰动
    vel[i3] += (Math.random() - 0.5) * 0.05;
    vel[i3 + 2] += (Math.random() - 0.5) * 0.05;
  }

  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.lifetime.needsUpdate = true;
}

/**
 * 创建火焰边界（两侧火炬）
 */
export function createFlameBoundaries(scene) {
  const flames = [];
  const flameCount = 20;

  for (let i = 0; i < flameCount; i++) {
    const leftFlame = createFlameParticles(scene, new THREE.Vector3(-6, 0.5, -i * 5));
    const rightFlame = createFlameParticles(scene, new THREE.Vector3(6, 0.5, -i * 5));

    // 添加点光源
    const leftLight = new THREE.PointLight(0xFB923C, 1, 3);
    leftLight.position.set(-6, 0.5, -i * 5);
    const rightLight = new THREE.PointLight(0xFB923C, 1, 3);
    rightLight.position.set(6, 0.5, -i * 5);

    scene.add(leftLight);
    scene.add(rightLight);

    flames.push({
      left: leftFlame,
      right: rightFlame,
      leftLight: leftLight,
      rightLight: rightLight,
      phase: Math.random() * Math.PI * 2
    });
  }

  return flames;
}

/**
 * 更新火焰边界动画
 */
export function updateFlameBoundaries(flames, deltaTime, time) {
  if (!flames) return;

  flames.forEach((flame, i) => {
    updateFlameParticles(flame.left, deltaTime);
    updateFlameParticles(flame.right, deltaTime);

    // 火光闪烁
    const flicker = Math.sin(time * 5 + flame.phase) * 0.3 + 0.7;
    flame.leftLight.intensity = 0.8 + flicker * 0.4;
    flame.rightLight.intensity = 0.8 + flicker * 0.4;
  });
}

/**
 * 创建纸灯笼
 */
export function createPaperLanterns(scene) {
  const lanterns = [];
  const lanternCount = 15;

  for (let i = 0; i < lanternCount; i++) {
    // 灯笼主体
    const lanternGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.4, 8);
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xFF4500,
      emissive: 0xFF4500,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.9
    });

    const lantern = new THREE.Mesh(lanternGeo, lanternMat);
    const side = i % 2 === 0 ? 1 : -1;
    lantern.position.set(
      side * 4.5,
      2 + Math.random() * 0.5,
      -5 - i * 6
    );

    // 添加点光源
    const light = new THREE.PointLight(0xFF4500, 0.8, 4);
    light.position.copy(lantern.position);

    scene.add(lantern);
    scene.add(light);

    lanterns.push({
      mesh: lantern,
      light: light,
      initialY: lantern.position.y,
      phase: Math.random() * Math.PI * 2
    });
  }

  return lanterns;
}

/**
 * 更新纸灯笼动画
 */
export function updatePaperLanterns(lanterns, time) {
  if (!lanterns) return;

  lanterns.forEach((lantern) => {
    // 轻微摇摆
    lantern.mesh.position.y = lantern.initialY + Math.sin(time * 1.2 + lantern.phase) * 0.08;
    lantern.mesh.rotation.z = Math.sin(time * 0.8 + lantern.phase) * 0.05;
    lantern.light.position.copy(lantern.mesh.position);

    // 发光脉冲
    const pulse = Math.sin(time * 2 + lantern.phase) * 0.5 + 0.5;
    lantern.mesh.material.emissiveIntensity = 0.4 + pulse * 0.3;
    lantern.light.intensity = 0.6 + pulse * 0.3;
  });
}

/**
 * 创建忍者刀影特效
 */
export function createKatanaSlashEffect(scene, position, direction) {
  const slashGeo = new THREE.PlaneGeometry(0.1, 2);
  const slashMat = new THREE.MeshBasicMaterial({
    color: 0xEF4444,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });

  const slash = new THREE.Mesh(slashGeo, slashMat);
  slash.position.copy(position);

  // 根据方向旋转
  const angle = Math.atan2(direction.y, direction.x);
  slash.rotation.z = angle;

  scene.add(slash);

  // 动画并自动销毁
  const startTime = Date.now();
  const animate = () => {
    const elapsed = (Date.now() - startTime) / 1000;
    if (elapsed > 0.5) {
      scene.remove(slash);
      slash.geometry.dispose();
      slash.material.dispose();
      return;
    }

    slash.material.opacity = 0.8 * (1 - elapsed / 0.5);
    slash.scale.y = 1 + elapsed * 2;
    slash.scale.x = 1 - elapsed * 0.5;

    requestAnimationFrame(animate);
  };

  animate();
  return slash;
}

/**
 * 创建忍术印记特效
 */
export function createNinjutsuSeal(scene, position) {
  const sealGeo = new THREE.RingGeometry(0.3, 0.5, 6);
  const sealMat = new THREE.MeshBasicMaterial({
    color: 0xF97316,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });

  const seal = new THREE.Mesh(sealGeo, sealMat);
  seal.position.copy(position);
  seal.rotation.x = -Math.PI / 2;

  scene.add(seal);

  // 动画并自动销毁
  const startTime = Date.now();
  const animate = () => {
    const elapsed = (Date.now() - startTime) / 1000;
    if (elapsed > 1.0) {
      scene.remove(seal);
      seal.geometry.dispose();
      seal.material.dispose();
      return;
    }

    seal.material.opacity = 0.8 * (1 - elapsed);
    seal.scale.setScalar(1 + elapsed * 2);
    seal.rotation.z += 0.05;

    requestAnimationFrame(animate);
  };

  animate();
  return seal;
}
