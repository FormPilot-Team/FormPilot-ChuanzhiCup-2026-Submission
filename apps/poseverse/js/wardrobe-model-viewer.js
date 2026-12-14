import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const WARDROBE_MODEL_FRAME = Object.freeze({
  verticalOccupancy: 0.8,
  horizontalOccupancy: 0.82,
  minDimension: 0.001,
});

export class WardrobeModelViewer {
  constructor(canvas) {
    if (!canvas) throw new TypeError('WardrobeModelViewer requires a canvas');
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
    this.camera.position.set(0, 0.08, 3.35);
    this.camera.lookAt(0, 0.06, 0);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.setClearColor(0x000000, 0);
    this.clock = new THREE.Clock();
    this.modelRoot = new THREE.Group();
    this.scene.add(this.modelRoot);
    this.cache = new Map();
    this.currentUrl = '';
    this.loadToken = 0;
    this.running = false;
    this.frameId = 0;
    this.dragging = false;
    this.pointerX = 0;
    this.spin = 0;
    this.targetSpin = 0;
    this.model = null;
    this.modelBounds = null;
    this._addLights();
    this._bindPointer();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
  }

  _addLights() {
    this.scene.add(new THREE.HemisphereLight(0xdff7ff, 0x10142c, 2.7));
    const key = new THREE.DirectionalLight(0xffffff, 4.6);
    key.position.set(-2.5, 3.8, 4.6);
    this.scene.add(key);
    const cyan = new THREE.PointLight(0x67d7ff, 22, 8, 2);
    cyan.position.set(2.6, 1.1, 2.2);
    this.scene.add(cyan);
    const violet = new THREE.PointLight(0x8b68ee, 20, 8, 2);
    violet.position.set(-2.4, -0.8, 1.4);
    this.scene.add(violet);
  }

  _bindPointer() {
    this.canvas.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      this.pointerX = event.clientX;
      this.canvas.setPointerCapture?.(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const delta = event.clientX - this.pointerX;
      this.pointerX = event.clientX;
      this.targetSpin += delta * 0.012;
    });
    const release = (event) => {
      this.dragging = false;
      this.canvas.releasePointerCapture?.(event.pointerId);
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }

  async setModel(url) {
    if (!url) return;
    if (url === this.currentUrl && this.modelRoot.children.length) return;
    const token = ++this.loadToken;
    const source = this.cache.get(url) || await new GLTFLoader().loadAsync(url).then((gltf) => {
      this.cache.set(url, gltf.scene);
      return gltf.scene;
    });
    if (token !== this.loadToken) return;
    this.currentUrl = url;
    this.modelRoot.clear();
    const model = source.clone(true);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.frustumCulled = false;
      if (Array.isArray(object.material)) object.material = object.material.map((material) => material.clone());
      else if (object.material) object.material = object.material.clone();
    });
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    model.rotation.y = 0;
    this.modelRoot.add(model);
    this.model = model;
    this.modelBounds = { size, center };
    this.spin = 0;
    this.targetSpin = 0;
    this.resize();
    this._fitModel();
    this.start();
  }

  _fitModel() {
    if (!this.model || !this.modelBounds) return;
    const { size, center } = this.modelBounds;
    const cameraDistance = this.camera.position.distanceTo(new THREE.Vector3(0, 0.06, 0));
    const visibleHeight = 2 * cameraDistance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const visibleWidth = visibleHeight * this.camera.aspect;
    const turntableWidth = Math.hypot(size.x, size.z);
    const heightScale = (visibleHeight * WARDROBE_MODEL_FRAME.verticalOccupancy)
      / Math.max(WARDROBE_MODEL_FRAME.minDimension, size.y);
    const widthScale = (visibleWidth * WARDROBE_MODEL_FRAME.horizontalOccupancy)
      / Math.max(WARDROBE_MODEL_FRAME.minDimension, turntableWidth);
    const scale = Math.min(heightScale, widthScale);
    this.model.scale.setScalar(scale);
    this.model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const frame = () => {
      if (!this.running) return;
      const delta = Math.min(0.05, this.clock.getDelta() || 1 / 60);
      if (!this.dragging) this.targetSpin += delta * 0.035;
      this.spin = THREE.MathUtils.lerp(this.spin, this.targetSpin, 0.12);
      this.modelRoot.rotation.y = this.spin;
      this.modelRoot.position.y = Math.sin(performance.now() * 0.0012) * 0.012;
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

  resize() {
    const width = Math.max(1, this.canvas.clientWidth || 1);
    const height = Math.max(1, this.canvas.clientHeight || 1);
    const ratio = Math.min(1.6, window.devicePixelRatio || 1);
    const targetWidth = Math.round(width * ratio);
    const targetHeight = Math.round(height * ratio);
    if (this.canvas.width === targetWidth && this.canvas.height === targetHeight) return;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = this.camera.aspect < 0.8 ? 38 : 32;
    this.camera.updateProjectionMatrix();
    this._fitModel();
  }
}
