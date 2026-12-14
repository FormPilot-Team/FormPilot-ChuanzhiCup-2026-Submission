// 赛车赛道自定义Shader - 流动能量纹理
import * as THREE from 'three';

/**
 * 创建赛道Shader材质
 * @param {Object} theme - 主题色配置 {primary, glow, particle}
 */
export function createRacingTrackMaterial(theme = {}) {
  const primaryColor = new THREE.Color(theme.primary || 0x38BDF8);
  const glowColor = new THREE.Color(theme.glow || 0x0EA5E9);

  return new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      speed: { value: 0 },
      lanePosition: { value: 0 },
      energyColor: { value: primaryColor },
      glowColor: { value: glowColor },
      glowIntensity: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vPosition;

      void main() {
        vUv = uv;
        vPosition = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform float speed;
      uniform float lanePosition;
      uniform vec3 energyColor;
      uniform vec3 glowColor;
      uniform float glowIntensity;

      varying vec2 vUv;
      varying vec3 vPosition;

      // 程序化网格纹理
      float grid(vec2 uv, float scale) {
        vec2 grid = abs(fract(uv * scale - 0.5) - 0.5) / fwidth(uv * scale);
        float line = min(grid.x, grid.y);
        return 1.0 - min(line, 1.0);
      }

      // 流动速度线
      float flowLines(vec2 uv, float t, float spd) {
        float flow = sin((vUv.y * 20.0 - t * spd * 2.0)) * 0.5 + 0.5;
        return smoothstep(0.98, 1.0, flow);
      }

      // 车道指示光带
      float laneGlow(float x, float lanePos) {
        float dist = abs(x - lanePos);
        return exp(-dist * 3.0) * 0.6;
      }

      void main() {
        // 网格底纹
        float gridPattern = grid(vUv, 10.0);
        gridPattern = smoothstep(0.0, 0.5, gridPattern);

        // 流动速度线
        float flowLine = flowLines(vUv, time, speed);

        // 车道光带
        float laneLight = laneGlow(vPosition.x, lanePosition);

        // 边缘渐隐
        float edgeFade = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);

        // 组合颜色
        vec3 baseColor = energyColor * gridPattern * 0.3;
        vec3 flowColor = glowColor * flowLine * 0.5;
        vec3 laneColor = energyColor * laneLight;

        vec3 finalColor = (baseColor + flowColor + laneColor) * glowIntensity * edgeFade;

        float alpha = (gridPattern * 0.6 + flowLine + laneLight * 0.8) * edgeFade;

        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

/**
 * 更新赛道Shader的uniforms
 */
export function updateTrackMaterial(material, deltaTime, motion) {
  if (!material || !material.uniforms) return;

  material.uniforms.time.value += deltaTime;
  material.uniforms.speed.value = motion.speed || 0;
  material.uniforms.lanePosition.value = motion.lanePosition || 0;
}
