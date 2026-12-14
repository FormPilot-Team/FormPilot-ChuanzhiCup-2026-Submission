// 城市章节赛博风格增强场景元素
import * as THREE from 'three';

/**
 * 创建赛博城市建筑群
 */
export function createCyberCityBuildings(scene) {
  const buildingGroup = new THREE.Group();
  const buildingCount = 40;

  // 建筑材质池
  const materials = [];
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1a1a2e,
      emissive: 0x38BDF8,
      emissiveIntensity: 0.1 + Math.random() * 0.2,
      roughness: 0.8,
      metalness: 0.4
    });
    materials.push(mat);
  }

  for (let i = 0; i < buildingCount; i++) {
    const w = 0.5 + Math.random() * 1.5;
    const h = 3 + Math.random() * 8;
    const d = 0.5 + Math.random();

    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = materials[Math.floor(Math.random() * materials.length)];
    const building = new THREE.Mesh(geo, mat);

    // 两侧分布
    const side = Math.random() > 0.5 ? 1 : -1;
    building.position.set(
      side * (8 + Math.random() * 12),
      h / 2,
      -10 - Math.random() * 80
    );

    buildingGroup.add(building);

    // 窗户灯光
    if (Math.random() > 0.3) {
      const lightIntensity = 0.3 + Math.random() * 0.3;
      const light = new THREE.PointLight(0x38BDF8, lightIntensity, 3);
      light.position.copy(building.position);
      light.position.y += h * (0.2 + Math.random() * 0.6);
      buildingGroup.add(light);
    }

    // 顶部霓虹标识
    if (Math.random() > 0.7 && h > 6) {
      const signGeo = new THREE.PlaneGeometry(w * 0.8, 0.3);
      const signMat = new THREE.MeshBasicMaterial({
        color: 0x38BDF8,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide
      });
      const sign = new THREE.Mesh(signGeo, signMat);
      sign.position.copy(building.position);
      sign.position.y = h - 0.3;
      sign.position.x += side * (w / 2 + 0.2);
      sign.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      buildingGroup.add(sign);
    }
  }

  scene.add(buildingGroup);
  return buildingGroup;
}

/**
 * 创建地面霓虹光线网格
 */
export function createNeonFloorGrid(scene) {
  const gridSize = 50;
  const gridDivisions = 25;
  const gridColor1 = 0x38BDF8;
  const gridColor2 = 0x0A0D12;

  const gridHelper = new THREE.GridHelper(gridSize, gridDivisions, gridColor1, gridColor2);
  gridHelper.material.transparent = true;
  gridHelper.material.opacity = 0.15;
  gridHelper.position.y = 0.01;
  gridHelper.position.z = -25;

  scene.add(gridHelper);
  return gridHelper;
}

/**
 * 创建飘浮的全息广告牌
 */
export function createHologramBillboards(scene) {
  const billboards = [];
  const count = 8;

  for (let i = 0; i < count; i++) {
    const geo = new THREE.PlaneGeometry(2, 1.2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38BDF8,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });

    const billboard = new THREE.Mesh(geo, mat);
    const side = i % 2 === 0 ? 1 : -1;
    billboard.position.set(
      side * (6 + Math.random() * 4),
      2 + Math.random() * 2,
      -15 - i * 10
    );
    billboard.rotation.y = side > 0 ? -Math.PI / 6 : Math.PI / 6;

    scene.add(billboard);
    billboards.push({
      mesh: billboard,
      initialY: billboard.position.y,
      phase: Math.random() * Math.PI * 2
    });
  }

  return billboards;
}

/**
 * 更新城市场景动画
 */
export function updateCityScenery(buildingGroup, billboards, time) {
  // 建筑物窗户闪烁
  if (buildingGroup) {
    buildingGroup.children.forEach((child, i) => {
      if (child.isPointLight) {
        const flicker = Math.sin(time * 3 + i) * 0.5 + 0.5;
        child.intensity = 0.3 + flicker * 0.2;
      }
    });
  }

  // 全息广告牌漂浮动画
  if (billboards) {
    billboards.forEach((billboard, i) => {
      billboard.mesh.position.y = billboard.initialY + Math.sin(time * 0.8 + billboard.phase) * 0.15;
      billboard.mesh.material.opacity = 0.25 + Math.sin(time * 2 + i) * 0.1;
    });
  }
}

/**
 * 创建速度隧道效果（高速时的边缘光带）
 */
export function createSpeedTunnel(scene) {
  const segments = 20;
  const tunnelGroup = new THREE.Group();

  for (let i = 0; i < segments; i++) {
    const ringGeo = new THREE.RingGeometry(4.5, 4.7, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38BDF8,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.z = -i * 3;
    ring.rotation.x = Math.PI / 2;
    tunnelGroup.add(ring);
  }

  tunnelGroup.visible = false;
  scene.add(tunnelGroup);
  return tunnelGroup;
}

/**
 * 更新速度隧道（根据速度显示/隐藏）
 */
export function updateSpeedTunnel(tunnelGroup, speed, boost, time) {
  if (!tunnelGroup) return;

  const threshold = 0.7;
  const shouldShow = speed > threshold || boost > 0.3;
  tunnelGroup.visible = shouldShow;

  if (shouldShow) {
    const intensity = Math.min(1, (speed - threshold) / (1 - threshold) + boost * 0.5);
    tunnelGroup.children.forEach((ring, i) => {
      ring.material.opacity = intensity * 0.3 * (1 - i / tunnelGroup.children.length);
      ring.position.z = (-i * 3 + time * 20 * (1 + speed + boost)) % -60;
    });
  }
}
