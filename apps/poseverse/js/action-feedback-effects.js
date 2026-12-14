// 动作反馈视觉效果增强系统
import * as THREE from 'three';

/**
 * 动作触发粒子爆发效果
 */
export class ActionBurstEffect {
  constructor(scene) {
    this.scene = scene;
    this.activeBursts = [];
  }

  /**
   * 触发粒子爆发
   * @param {string} type - 动作类型 (punch, kick, jump等)
   * @param {THREE.Vector3} position - 3D位置
   * @param {Object} theme - 主题色 {primary, glow, particle}
   */
  trigger(type, position, theme = {}) {
    const burstCount = 30;
    const geometry = new THREE.BufferGeometry();
    const positions = [];
    const colors = [];
    const velocities = [];
    const sizes = [];

    const themeColor = new THREE.Color(theme.particle || 0x6EE7B7);

    for (let i = 0; i < burstCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const speed = 0.5 + Math.random() * 1.5;

      positions.push(position.x, position.y, position.z);
      colors.push(themeColor.r, themeColor.g, themeColor.b);

      // 径向爆发速度
      velocities.push(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
        Math.cos(phi) * speed
      );

      sizes.push(0.08 + Math.random() * 0.12);
    }

    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('velocity', new THREE.Float32BufferAttribute(velocities, 3));
    geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));

    const material = new THREE.PointsMaterial({
      size: 0.15,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    });

    const burst = new THREE.Points(geometry, material);
    this.scene.add(burst);

    const burstData = {
      points: burst,
      startTime: Date.now(),
      lifetime: 1.5
    };

    this.activeBursts.push(burstData);

    // 动画并自动销毁
    this._animateBurst(burstData);
  }

  _animateBurst(burstData) {
    const animate = () => {
      const elapsed = (Date.now() - burstData.startTime) / 1000;

      if (elapsed > burstData.lifetime) {
        this.scene.remove(burstData.points);
        if (burstData.points.geometry) burstData.points.geometry.dispose();
        if (burstData.points.material) burstData.points.material.dispose();

        const index = this.activeBursts.indexOf(burstData);
        if (index > -1) this.activeBursts.splice(index, 1);
        return;
      }

      const geometry = burstData.points.geometry;
      const pos = geometry.attributes.position.array;
      const vel = geometry.attributes.velocity.array;
      const count = pos.length / 3;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        pos[i3] += vel[i3] * 0.016;
        pos[i3 + 1] += vel[i3 + 1] * 0.016 - 0.016 * elapsed; // 重力
        pos[i3 + 2] += vel[i3 + 2] * 0.016;
      }

      geometry.attributes.position.needsUpdate = true;
      burstData.points.material.opacity = 1 - elapsed / burstData.lifetime;

      requestAnimationFrame(animate);
    };

    animate();
  }

  /**
   * 清理所有效果
   */
  dispose() {
    this.activeBursts.forEach(burst => {
      this.scene.remove(burst.points);
      if (burst.points.geometry) burst.points.geometry.dispose();
      if (burst.points.material) burst.points.material.dispose();
    });
    this.activeBursts = [];
  }
}

/**
 * 2D Canvas骨骼增强渲染
 */
export class EnhancedSkeletonRenderer {
  constructor(theme = {}) {
    this.theme = theme;
    this.pulsePhase = 0;
  }

  /**
   * 设置主题色
   */
  setTheme(theme) {
    this.theme = theme;
  }

  /**
   * 绘制增强骨骼
   * @param {CanvasRenderingContext2D} ctx - Canvas上下文
   * @param {Array} landmarks - MediaPipe关键点数组
   * @param {Array} connections - 连接关系 [[indexA, indexB], ...]
   */
  drawEnhancedSkeleton(ctx, landmarks, connections) {
    if (!landmarks || landmarks.length === 0) return;

    const primaryColor = this._hexToRgb(this.theme.primary || 0x38BDF8);
    const glowColor = this._hexToRgb(this.theme.glow || 0x0EA5E9);
    const particleColor = this._hexToRgb(this.theme.particle || 0x6EE7B7);

    // 更新脉冲动画
    this.pulsePhase += 0.003;
    const pulse = Math.sin(this.pulsePhase) * 0.3 + 0.7;

    // 绘制连接线（骨骼）
    connections.forEach(([aIdx, bIdx]) => {
      const pA = landmarks[aIdx];
      const pB = landmarks[bIdx];
      if (!pA || !pB || pA.visibility < 0.5 || pB.visibility < 0.5) return;

      // 渐变发光线条
      const gradient = ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y);
      gradient.addColorStop(0, `rgba(${primaryColor.join(',')}, 0.8)`);
      gradient.addColorStop(0.5, `rgba(${glowColor.join(',')}, 1)`);
      gradient.addColorStop(1, `rgba(${primaryColor.join(',')}, 0.8)`);

      // 外发光
      ctx.save();
      ctx.shadowBlur = 20 * pulse;
      ctx.shadowColor = `rgba(${glowColor.join(',')}, 0.8)`;
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
      ctx.restore();
    });

    // 绘制关节点
    const jointIndices = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

    jointIndices.forEach(idx => {
      const p = landmarks[idx];
      if (!p || p.visibility < 0.5) return;

      const jointPulse = pulse;

      ctx.save();
      ctx.shadowBlur = 15 * jointPulse;
      ctx.shadowColor = `rgba(${particleColor.join(',')}, ${jointPulse})`;
      ctx.fillStyle = `rgba(${particleColor.join(',')}, 0.9)`;

      ctx.beginPath();
      ctx.arc(p.x, p.y, 8 * jointPulse, 0, Math.PI * 2);
      ctx.fill();

      // 内核高光
      ctx.fillStyle = `rgba(255, 255, 255, ${0.6 * jointPulse})`;
      ctx.beginPath();
      ctx.arc(p.x - 2, p.y - 2, 3 * jointPulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });

    ctx.shadowBlur = 0;
  }

  /**
   * 绘制动作质量反馈光环
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} centerPoint - 中心点 {x, y}
   * @param {number} quality - 质量评分 0-1
   */
  drawQualityRing(ctx, centerPoint, quality) {
    if (!centerPoint) return;

    const radius = 60 + quality * 20;
    const primaryColor = this._hexToRgb(this.theme.primary || 0x38BDF8);
    const glowColor = this._hexToRgb(this.theme.glow || 0x0EA5E9);

    ctx.save();

    // 外圈辉光
    ctx.shadowBlur = 30;
    ctx.shadowColor = `rgba(${glowColor.join(',')}, ${quality * 0.8})`;

    // 渐变环
    const gradient = ctx.createRadialGradient(
      centerPoint.x, centerPoint.y, radius - 10,
      centerPoint.x, centerPoint.y, radius + 10
    );
    gradient.addColorStop(0, `rgba(${primaryColor.join(',')}, 0)`);
    gradient.addColorStop(0.5, `rgba(${primaryColor.join(',')}, ${quality * 0.8})`);
    gradient.addColorStop(1, `rgba(${primaryColor.join(',')}, 0)`);

    ctx.strokeStyle = gradient;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.arc(centerPoint.x, centerPoint.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  _hexToRgb(hex) {
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    return [r, g, b];
  }
}
