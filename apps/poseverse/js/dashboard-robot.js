import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DASHBOARD_ROBOT_FRAMING, getDashboardRobotScale } from './dashboard-robot-framing.js';

export const DASHBOARD_ROBOT_ACTIONS = Object.freeze({
  wave: { duration: 1.85, message: '你好，我已经准备好陪你训练了。' },
  celebrate: { duration: 2.2, message: '太棒了！今天的训练目标又向前一步。' },
  stretch: { duration: 2.4, message: '跟我一起展开双臂，保持肩部放松。' },
  guide: { duration: 2.1, message: '从“开始今日训练”进入状态校验，我会全程陪伴。' },
  listen: { duration: 2.3, message: '我在听。点击身体状态，可以告诉我今天的感受。' },
  surprised: { duration: 1.7, message: '发现新的元境反馈，去看看身体图谱吧。' },
});

function material(color, options = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: options.roughness ?? 0.28,
    metalness: options.metalness ?? 0.08,
    clearcoat: options.clearcoat ?? 0.72,
    clearcoatRoughness: 0.18,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
  });
}

function roundedMesh(width, height, depth, radius, mat) {
  return new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 5, radius), mat);
}

function setShadow(object) {
  object.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
  });
}

export class DashboardRobotView {
  constructor(canvas, fallback) {
    this.canvas = canvas;
    this.fallback = fallback;
    this.pointer = new THREE.Vector2();
    this.targetPointer = new THREE.Vector2();
    this.clock = new THREE.Clock();
    this.action = 'idle';
    this.actionStarted = 0;
    this.actionUntil = 0;
    this.actionSequence = Object.keys(DASHBOARD_ROBOT_ACTIONS);
    this.actionIndex = -1;
    this.visible = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: false });
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.35;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    } catch (error) {
      this.canvas.hidden = true;
      this.fallback?.classList.add('is-visible');
      return;
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
    this.camera.position.set(0, 0.76, 6.45);
    this.camera.lookAt(0, 0.55, 0);
    this.baseY = -0.18;
    this.usingGLB = false;
    this.robot = this._buildRobot();
    this.robot.rotation.y = -0.12;
    this.scene.add(this.robot);
    this._captureRigRestPose();
    this._buildLights();
    this._bindInteraction();
    this._loadGLB();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.visibilityObserver = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }, { threshold: 0.02 });
    this.visibilityObserver.observe(canvas);
    this.resize();
    this.canvas.dataset.ready = 'true';
  }

  _buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xf0f5ff, 0x59488d, 2.8));
    const key = new THREE.DirectionalLight(0xffffff, 4.6);
    key.position.set(-3, 6, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    this.scene.add(key);
    const cyan = new THREE.PointLight(0x64eaff, 12, 8);
    cyan.position.set(2.6, 1.4, 3.2);
    this.scene.add(cyan);
    const violet = new THREE.PointLight(0xa979ff, 9, 7);
    violet.position.set(-2.4, -0.8, 2.2);
    this.scene.add(violet);
  }

  _buildRobot() {
    const root = new THREE.Group();
    const white = material(0xf4f5ff);
    const softWhite = material(0xdfe7ff, { roughness: 0.35 });
    const lavender = material(0x9a8cff, { roughness: 0.24, metalness: 0.16 });
    const cyan = material(0x8ff5ff, { emissive: 0x41cfff, emissiveIntensity: 1.9, roughness: 0.12 });
    const visor = material(0x06142f, { roughness: 0.08, metalness: 0.42, clearcoat: 1 });
    const dark = material(0x303b70, { roughness: 0.3, metalness: 0.18 });

    const body = roundedMesh(1.04, 0.84, 0.72, 0.3, white);
    body.position.y = 0.04;
    root.add(body);

    const chest = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 10, 36), cyan);
    chest.position.set(0, 0.08, 0.39);
    chest.rotation.x = Math.PI / 2;
    root.add(chest);
    const chestCore = new THREE.Mesh(new THREE.SphereGeometry(0.08, 18, 12), cyan);
    chestCore.position.set(0, 0.08, 0.43);
    root.add(chestCore);

    this.head = new THREE.Group();
    const headShell = roundedMesh(1.58, 1.06, 0.84, 0.38, softWhite);
    this.head.add(headShell);
    const face = roundedMesh(1.3, 0.69, 0.07, 0.28, visor);
    face.position.set(0, -0.01, 0.43);
    this.head.add(face);
    this.leftEye = roundedMesh(0.14, 0.2, 0.035, 0.06, cyan);
    this.rightEye = this.leftEye.clone();
    this.leftEye.position.set(-0.29, -0.01, 0.48);
    this.rightEye.position.set(0.29, -0.01, 0.48);
    this.head.add(this.leftEye, this.rightEye);
    const cheekMaterial = new THREE.MeshBasicMaterial({ color: 0xc694ff, transparent: true, opacity: 0.55 });
    [-0.43, 0.43].forEach((x) => {
      const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.07, 18), cheekMaterial);
      cheek.position.set(x, -0.18, 0.48);
      this.head.add(cheek);
    });
    this.head.position.y = 1.08;
    root.add(this.head);

    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 24), lavender);
      ear.position.set(side * 0.87, 1.08, 0);
      ear.rotation.z = Math.PI / 2;
      root.add(ear);
    });

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 12), lavender);
    antenna.position.set(0, 1.77, 0);
    root.add(antenna);
    const antennaLight = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), cyan);
    antennaLight.position.set(0, 1.97, 0);
    root.add(antennaLight);

    this.arms = [];
    [-1, 1].forEach((side) => {
      const arm = new THREE.Group();
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 14), lavender);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.38, 6, 14), white);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 14), softWhite);
      upper.position.y = -0.3;
      hand.position.y = -0.66;
      arm.add(shoulder, upper, hand);
      arm.position.set(side * 0.68, 0.42, 0);
      arm.rotation.z = side * -0.25;
      root.add(arm);
      this.arms.push(arm);
    });

    [-1, 1].forEach((side) => {
      const leg = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.22, 6, 14), dark);
      upper.position.y = -0.17;
      const foot = roundedMesh(0.43, 0.24, 0.62, 0.12, white);
      foot.position.set(side * 0.03, -0.48, 0.11);
      const sole = roundedMesh(0.45, 0.08, 0.64, 0.035, lavender);
      sole.position.set(side * 0.03, -0.61, 0.11);
      leg.add(upper, foot, sole);
      leg.position.set(side * 0.29, -0.42, 0);
      root.add(leg);
    });

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.86, 48),
      new THREE.MeshBasicMaterial({ color: 0x4b5ddd, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    shadow.position.set(0, -1.18, -0.25);
    shadow.scale.set(1, 0.25, 1);
    root.add(shadow);
    setShadow(root);
    root.scale.setScalar(1.02);
    root.position.y = -0.18;
    return root;
  }

  // 尝试加载 Blender 建的高保真 GLB 机器人（命名节点仍由 JS 驱动动作）；失败则保留程序化模型
  async _loadGLB() {
    try {
      const url = new URL('../assets/models/poseverse-robot.glb', import.meta.url).href;
      const gltf = await new GLTFLoader().loadAsync(url);
      const model = gltf.scene;
      const find = (name) => model.getObjectByName(name);
      const head = find('Head_PIVOT');
      const eyeL = find('EyeL');
      const eyeR = find('EyeR');
      const armL = find('Arm_L_PIVOT');
      const armR = find('Arm_R_PIVOT');
      if (!head || !armL || !armR) throw new Error('GLB 缺少头部或手臂动作骨骼');
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      // 归一化：缩放到与程序化模型相近高度，并居中到包裹组
      const wrapper = new THREE.Group();
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model, true);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -center.y, -center.z);
      wrapper.add(model);
      wrapper.scale.setScalar(getDashboardRobotScale(size.y));
      // 替换程序化模型并重映射动作节点
      this.scene.remove(this.robot);
      this.robot = wrapper;
      this.robot.rotation.y = -0.12;
      this.head = head;
      this.leftEye = eyeL || new THREE.Object3D();
      this.rightEye = eyeR || new THREE.Object3D();
      this.arms = [armL, armR];
      this.usingGLB = true;
      this.baseY = DASHBOARD_ROBOT_FRAMING.baseY;
      this.robot.position.y = this.baseY;
      this._captureRigRestPose();
      this.canvas.dataset.robotModel = 'meshy-v3';
      this.scene.add(wrapper);
    } catch (e) {
      console.warn('[DashboardRobot] GLB 加载失败，保留程序化模型', e);
    }
  }

  _captureRigRestPose() {
    this.headRestRotation = this.head?.rotation.clone() || new THREE.Euler();
    this.armRestRotations = (this.arms || []).map((arm) => arm?.rotation.clone() || new THREE.Euler());
    this.eyeRestScales = [this.leftEye, this.rightEye].map((eye) => eye?.scale.clone() || new THREE.Vector3(1, 1, 1));
  }

  _bindInteraction() {
    const update = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      this.targetPointer.set(
        THREE.MathUtils.clamp(((event.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1),
        THREE.MathUtils.clamp(((event.clientY - rect.top) / rect.height - 0.5) * 2, -1, 1),
      );
    };
    this.canvas.addEventListener('pointermove', update);
    this.canvas.addEventListener('pointerenter', update);
    this.canvas.addEventListener('pointerleave', () => this.targetPointer.set(0, 0));
    this.canvas.addEventListener('click', () => this.nextAction());
    this.canvas.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.nextAction();
    });
    this.actionButtons = [...document.querySelectorAll('[data-robot-action]')];
    this.actionButtonHandlers = this.actionButtons.map((button) => {
      const handler = () => this.perform(button.dataset.robotAction);
      button.addEventListener('click', handler);
      return handler;
    });
  }

  wave() {
    this.perform('wave');
  }

  nextAction() {
    this.actionIndex = (this.actionIndex + 1) % this.actionSequence.length;
    this.perform(this.actionSequence[this.actionIndex]);
  }

  perform(action = 'wave') {
    const config = DASHBOARD_ROBOT_ACTIONS[action];
    if (!config) return;
    const now = this.clock.getElapsedTime();
    this.action = action;
    this.actionStarted = now;
    this.actionUntil = now + config.duration;
    this.actionButtons?.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.robotAction === action));
    });
    window.dispatchEvent(new CustomEvent('poseverse:robot-message', {
      detail: { action, message: config.message },
    }));
  }

  resize() {
    if (!this.renderer) return;
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (!this.renderer || this.running) return;
    this.running = true;
    const render = () => {
      if (!this.running) return;
      const time = this.clock.getElapsedTime();
      if (this.visible) {
        this.pointer.lerp(this.targetPointer, 0.08);
        const actionActive = time < this.actionUntil;
        const actionTime = Math.max(0, time - this.actionStarted);
        let leftZ = 0;
        let rightZ = 0;
        let leftX = 0;
        let rightX = 0;
        let headX = this.pointer.y * 0.12;
        let headY = this.pointer.x * 0.22;
        let headZ = 0;
        let eyeScale = 1;
        let actionLift = 0;

        if (actionActive) {
          if (this.action === 'wave') {
            rightZ = -1.47 + Math.sin(actionTime * 10) * 0.28;
            rightX = -0.15;
            headZ = 0.08;
          } else if (this.action === 'celebrate') {
            leftZ = 1.33 + Math.sin(actionTime * 8) * 0.12;
            rightZ = -1.33 - Math.sin(actionTime * 8) * 0.12;
            actionLift = Math.abs(Math.sin(actionTime * 6)) * 0.13;
            eyeScale = 1.12;
          } else if (this.action === 'stretch') {
            leftZ = 1.17;
            rightZ = -1.17;
            leftX = Math.sin(actionTime * 2.8) * 0.18;
            rightX = -leftX;
            headY = Math.sin(actionTime * 1.8) * 0.12;
          } else if (this.action === 'guide') {
            leftZ = 0.37;
            rightZ = -0.87;
            rightX = -0.46;
            headY = -0.16;
          } else if (this.action === 'listen') {
            leftZ = 0.65;
            rightZ = -0.3;
            leftX = -0.35;
            headZ = 0.2;
            headY = 0.12;
          } else if (this.action === 'surprised') {
            leftZ = 0.77;
            rightZ = -0.77;
            headX = -0.1;
            eyeScale = 1.34;
            actionLift = Math.sin(Math.min(1, actionTime * 3.5) * Math.PI) * 0.12;
          }
        } else if (this.action !== 'idle') {
          this.action = 'idle';
          this.actionButtons?.forEach((button) => button.setAttribute('aria-pressed', 'false'));
        }

        const headRest = this.headRestRotation || new THREE.Euler();
        this.head.rotation.y += (headRest.y + headY - this.head.rotation.y) * 0.08;
        this.head.rotation.x += (headRest.x + headX - this.head.rotation.x) * 0.08;
        this.head.rotation.z += (headRest.z + headZ - this.head.rotation.z) * 0.1;
        const blink = Math.sin(time * 0.92) > 0.985 ? 0.12 : eyeScale;
        this.leftEye.scale.y += (this.eyeRestScales[0].y * blink - this.leftEye.scale.y) * 0.55;
        this.rightEye.scale.y += (this.eyeRestScales[1].y * blink - this.rightEye.scale.y) * 0.55;
        this.leftEye.scale.x += (this.eyeRestScales[0].x * eyeScale - this.leftEye.scale.x) * 0.28;
        this.rightEye.scale.x += (this.eyeRestScales[1].x * eyeScale - this.rightEye.scale.x) * 0.28;

        if (!this.reducedMotion) {
          this.robot.position.y = this.baseY + Math.sin(time * 1.5) * 0.06 + actionLift;
          this.robot.rotation.z = Math.sin(time * 0.82) * 0.025;
        }
        if (this.arms[0]) {
          const rest = this.armRestRotations[0] || new THREE.Euler();
          this.arms[0].rotation.z += (rest.z + leftZ - this.arms[0].rotation.z) * 0.14;
          this.arms[0].rotation.x += (rest.x + leftX - this.arms[0].rotation.x) * 0.14;
        }
        if (this.arms[1]) {
          const rest = this.armRestRotations[1] || new THREE.Euler();
          this.arms[1].rotation.z += (rest.z + rightZ - this.arms[1].rotation.z) * 0.14;
          this.arms[1].rotation.x += (rest.x + rightX - this.arms[1].rotation.x) * 0.14;
        }
        this.renderer.render(this.scene, this.camera);
      }
      requestAnimationFrame(render);
    };
    render();
  }

  dispose() {
    this.running = false;
    this.resizeObserver?.disconnect();
    this.visibilityObserver?.disconnect();
    this.actionButtons?.forEach((button, index) => button.removeEventListener('click', this.actionButtonHandlers?.[index]));
    this.renderer?.dispose();
  }
}
