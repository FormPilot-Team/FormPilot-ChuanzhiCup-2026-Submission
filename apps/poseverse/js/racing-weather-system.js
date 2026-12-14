const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));
const lerp = (a, b, t) => a + (b - a) * t;

export const RACING_WEATHER_MODES = Object.freeze({
  dynamic: 'dynamic',
  clear: 'clear',
  overcast: 'overcast',
  rain: 'rain',
  fog: 'fog',
});

export const RACING_WEATHER_PRESETS = Object.freeze({
  clear: Object.freeze({ label: '晴夜', fogColor: 0x0a0d12, fogNear: 28, fogFar: 150, exposure: 0.96, keyLight: 0.82, hemiLight: 0.56, rain: 0, wetness: 0.08, cloud: 0.12, visibility: 1, grip: 1 }),
  overcast: Object.freeze({ label: '阴天', fogColor: 0x1b2632, fogNear: 18, fogFar: 92, exposure: 0.78, keyLight: 0.58, hemiLight: 0.46, rain: 0.05, wetness: 0.32, cloud: 0.78, visibility: 0.86, grip: 0.96 }),
  rain: Object.freeze({ label: '暴雨', fogColor: 0x111c29, fogNear: 12, fogFar: 70, exposure: 0.69, keyLight: 0.42, hemiLight: 0.38, rain: 1, wetness: 0.92, cloud: 1, visibility: 0.72, grip: 0.82 }),
  fog: Object.freeze({ label: '浓雾', fogColor: 0x64717b, fogNear: 5, fogFar: 38, exposure: 0.76, keyLight: 0.48, hemiLight: 0.62, rain: 0.02, wetness: 0.38, cloud: 0.9, visibility: 0.48, grip: 0.91 }),
});

export const DYNAMIC_WEATHER_SEQUENCE = Object.freeze(['clear', 'overcast', 'rain', 'overcast', 'fog']);

function colorChannels(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function lerpColor(a, b, t) {
  const ca = colorChannels(a);
  const cb = colorChannels(b);
  return ((Math.round(lerp(ca[0], cb[0], t)) << 16)
    | (Math.round(lerp(ca[1], cb[1], t)) << 8)
    | Math.round(lerp(ca[2], cb[2], t)));
}

function blendPreset(fromKey, toKey, alpha) {
  const from = RACING_WEATHER_PRESETS[fromKey];
  const to = RACING_WEATHER_PRESETS[toKey];
  const t = clamp01(alpha);
  return {
    key: t < 0.5 ? fromKey : toKey,
    label: t < 0.5 ? from.label : to.label,
    from: fromKey,
    to: toKey,
    transition: t,
    fogColor: lerpColor(from.fogColor, to.fogColor, t),
    fogNear: lerp(from.fogNear, to.fogNear, t),
    fogFar: lerp(from.fogFar, to.fogFar, t),
    exposure: lerp(from.exposure, to.exposure, t),
    keyLight: lerp(from.keyLight, to.keyLight, t),
    hemiLight: lerp(from.hemiLight, to.hemiLight, t),
    rain: lerp(from.rain, to.rain, t),
    wetness: lerp(from.wetness, to.wetness, t),
    cloud: lerp(from.cloud, to.cloud, t),
    visibility: lerp(from.visibility, to.visibility, t),
    grip: lerp(from.grip, to.grip, t),
  };
}

export class RacingWeatherSystem {
  constructor({ mode = RACING_WEATHER_MODES.dynamic, stageSeconds = 13, transitionSeconds = 4 } = {}) {
    this.stageSeconds = Math.max(6, stageSeconds);
    this.transitionSeconds = Math.max(1, Math.min(this.stageSeconds * 0.45, transitionSeconds));
    this.setMode(mode);
  }

  setMode(mode) {
    this.mode = Object.values(RACING_WEATHER_MODES).includes(mode) ? mode : RACING_WEATHER_MODES.dynamic;
    this.elapsed = 0;
    this.state = this._stateAt(0);
    return this.snapshot();
  }

  update(dt = 0) {
    this.elapsed += Math.max(0, Number(dt) || 0);
    this.state = this._stateAt(this.elapsed);
    return this.snapshot();
  }

  _stateAt(elapsed) {
    if (this.mode !== RACING_WEATHER_MODES.dynamic) {
      return { ...blendPreset(this.mode, this.mode, 1), mode: this.mode, dynamic: false };
    }
    const stage = Math.floor(elapsed / this.stageSeconds);
    const local = elapsed % this.stageSeconds;
    const from = DYNAMIC_WEATHER_SEQUENCE[stage % DYNAMIC_WEATHER_SEQUENCE.length];
    const to = DYNAMIC_WEATHER_SEQUENCE[(stage + 1) % DYNAMIC_WEATHER_SEQUENCE.length];
    const transitionStart = this.stageSeconds - this.transitionSeconds;
    const alpha = local <= transitionStart ? 0 : (local - transitionStart) / this.transitionSeconds;
    return { ...blendPreset(from, to, alpha), mode: this.mode, dynamic: true };
  }

  snapshot() {
    return { ...this.state, elapsed: this.elapsed };
  }
}
