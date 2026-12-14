// 速度粒子系统 - 根据玩家动作动态生成
import * as THREE from 'three';

/**
 * 创建速度粒子系统
 */
export class SpeedParticleSystem {
  constructor(scene, theme = {}) {
    this.scene = scene;
    this.theme = theme;
    this.particleCount = 240;
    this.particles = null;
    this.material = null;
    this.enabled = true;

    this.init();
  }

  init() {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(this.particleCount * 3);
    const velocities = new Float32Array(this.particleCount * 3);
    const lifetimes = new Float32Array(this.particleCount);
    const sizes = new Float32Array(this.particleCount);

    for (let i = 0; i < this.particleCount; i++) {
      const i3 = i * 3;

      // 初始位置 - 散布在玩家周围
      positions[i3] = (Math.random() - 0.5) * 8;      // x
      positions[i3 + 1] = Math.random() * 3;          // y
      positions[i3 + 2] = Math.random() * 10 - 5;     // z

      // 速度 - 向后飞
      velocities[i3] = (Math.random() - 0.5) * 0.5;
      velocities[i3 + 1] = (Math.random() - 0.5) * 0.3;
      velocities[i3 + 2] = -2 - Math.random() * 3;    // 主要向后

      lifetimes[i] = Math.random();
      sizes[i] = 0.35 + Math.random() * 0.75;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
    geometry.setAttribute('lifetime', new THREE.BufferAttribute(lifetimes, 1));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    const themeColor = new THREE.Color(this.theme.primary || 0x38BDF8);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        speedMultiplier: { value: 0 },
        color: { value: themeColor },
        opacity: { value: 0.32 }
      },
      vertexShader: `
        attribute vec3 velocity;
        attribute float lifetime;
        attribute float size;

        uniform float time;
        uniform float speedMultiplier;

        varying float vLife;
        varying float vSize;

        void main() {
          vLife = fract(lifetime + time * speedMultiplier * 0.5);
          vSize = size;

          // 粒子运动
          vec3 pos = position + velocity * vLife * 5.0;

          // 循环粒子位置
          if (pos.z < -8.0) {
            pos.z += 16.0;
          }

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

          // 粒子大小随生命周期和距离变化
          float lifeFade = 1.0 - vLife;
          float depth = max(1.0, -mvPosition.z);
          gl_PointSize = clamp(
            size * lifeFade * (42.0 / depth) * (0.4 + speedMultiplier),
            0.0,
            8.0
          );

          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 color;
        uniform float opacity;

        varying float vLife;
        varying float vSize;

        void main() {
          // 圆形粒子
          vec2 center = gl_PointCoord - vec2(0.5);
          float dist = length(center);

          if (dist > 0.5) discard;

          // 软边缘
          float edge = 1.0 - smoothstep(0.3, 0.5, dist);

          // 生命周期渐隐
          float lifeFade = 1.0 - vLife;
          float alpha = lifeFade * edge * opacity;

          // 核心发光
          float glow = exp(-dist * 4.0) * 0.5;

          gl_FragColor = vec4(color * (1.0 + glow), alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    this.particles = new THREE.Points(geometry, this.material);
    this.scene.add(this.particles);
  }

  /**
   * 更新粒子系统
   * @param {number} deltaTime - 帧间隔时间
   * @param {number} speed - 玩家速度 (0-1)
   */
  update(deltaTime, speed = 0) {
    if (!this.enabled || !this.material) return;

    // 根据速度调整粒子流动速度
    const intensity = Math.max(0, Math.min(1, (speed - 0.58) / 0.9));
    const speedMult = 0.2 + speed * 0.8;
    this.material.uniforms.time.value += deltaTime;
    this.material.uniforms.speedMultiplier.value = speedMult;
    this.material.uniforms.opacity.value = intensity * 0.22;
    if (this.particles) this.particles.visible = this.enabled && intensity > 0.015;
  }

  /**
   * 设置主题色
   */
  setTheme(theme) {
    if (!this.material) return;
    this.theme = theme;
    const color = new THREE.Color(theme.primary || 0x38BDF8);
    this.material.uniforms.color.value = color;
  }

  /**
   * 启用/禁用粒子系统
   */
  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.particles) {
      this.particles.visible = enabled;
    }
  }

  /**
   * 清理资源
   */
  dispose() {
    if (this.particles) {
      this.scene.remove(this.particles);
      if (this.particles.geometry) this.particles.geometry.dispose();
      if (this.material) this.material.dispose();
    }
  }
}
