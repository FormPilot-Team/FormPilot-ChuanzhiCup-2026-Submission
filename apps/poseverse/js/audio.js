// 轻量音效：Web Audio 合成柔和音效 + 可选环境音垫
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambient = null;
    this.engine = null;
    this.enabled = true;
  }

  // 需在用户手势中调用以解锁音频
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  _blip(freq, dur, type = 'sine', gain = 0.25, when = 0) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  collect() {
    this._blip(660, 0.18, 'sine', 0.22);
    this._blip(990, 0.16, 'sine', 0.16, 0.04);
  }
  bubble() { this._blip(520, 0.14, 'triangle', 0.18); }
  star() {
    [523, 659, 784, 1047].forEach((f, i) => this._blip(f, 0.22, 'sine', 0.18, i * 0.07));
  }
  chime() {
    [880, 1175, 1568].forEach((f, i) => this._blip(f, 0.5, 'sine', 0.14, i * 0.05));
  }
  warn() {
    this._blip(180, 0.25, 'sawtooth', 0.18);
    this._blip(140, 0.3, 'sawtooth', 0.12, 0.03);
  }
  countTick() { this._blip(740, 0.1, 'sine', 0.14); }
  raceStart() {
    this._blip(620, 0.16, 'square', 0.16);
    this._blip(980, 0.28, 'sine', 0.2, 0.05);
  }
  gearShift() {
    this._blip(118, 0.09, 'sawtooth', 0.08);
    this._blip(210, 0.08, 'triangle', 0.05, 0.035);
  }
  finish() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this._blip(f, 0.4, 'sine', 0.16, i * 0.1));
  }

  // 基于转速与负载实时合成动力总成声浪。频率使用四冲程六缸
  // 每转三次点火的基频，并叠加机械谐波与低通滤波。
  startEngine() {
    if (!this.enabled || !this.ctx || this.engine) return;
    const output = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    output.gain.value = 0.0001;
    filter.connect(output).connect(this.master);
    const harmonics = [
      { multiplier: 0.5, type: 'triangle', gain: 0.36 },
      { multiplier: 1, type: 'sawtooth', gain: 0.18 },
      { multiplier: 2, type: 'triangle', gain: 0.09 },
    ].map((spec) => {
      const oscillator = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      oscillator.type = spec.type;
      oscillator.frequency.value = 55 * spec.multiplier;
      gain.gain.value = spec.gain;
      oscillator.connect(gain).connect(filter);
      oscillator.start();
      return { ...spec, oscillator, gain };
    });
    this.engine = { output, filter, harmonics };
  }

  updateEngine({ rpm = 900, throttle = 0, speedMps = 0, engineLoad = 0, wheelSlip = 0 } = {}) {
    if (!this.enabled || !this.ctx) return;
    if (!this.engine) this.startEngine();
    if (!this.engine) return;
    const now = this.ctx.currentTime;
    const safeRpm = Math.max(700, Math.min(9000, Number(rpm) || 900));
    const safeThrottle = Math.max(0, Math.min(1, Number(throttle) || 0));
    const load = Math.max(0, Math.min(1.4, Number(engineLoad) || 0));
    const slip = Math.max(0, Math.min(1, Number(wheelSlip) || 0));
    const firingFrequency = safeRpm / 60 * 3;
    this.engine.harmonics.forEach(({ oscillator, multiplier }) => {
      oscillator.frequency.setTargetAtTime(firingFrequency * multiplier * (1 + slip * 0.035), now, 0.035);
    });
    this.engine.filter.frequency.setTargetAtTime(
      700 + safeRpm * 0.2 + safeThrottle * 850,
      now,
      0.06,
    );
    const wind = Math.max(0, Math.min(1, (Number(speedMps) || 0) / 60));
    const volume = 0.018 + safeThrottle * 0.045 + load * 0.024 + wind * 0.012 + slip * 0.018;
    this.engine.output.gain.setTargetAtTime(volume, now, 0.045);
  }

  stopEngine() {
    if (!this.engine) return;
    try {
      const now = this.ctx.currentTime;
      this.engine.output.gain.setTargetAtTime(0.0001, now, 0.08);
      this.engine.harmonics.forEach(({ oscillator }) => oscillator.stop(now + 0.45));
    } catch (e) { /* ignore */ }
    this.engine = null;
  }

  // 柔和的环境垫音
  startAmbient() {
    if (!this.enabled || !this.ctx || this.ambient) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.06;
    g.connect(this.master);
    const freqs = [196, 294, 392];
    const oscs = freqs.map((f) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.07 + Math.random() * 0.08;
      lfoGain.gain.value = 2;
      lfo.connect(lfoGain).connect(o.frequency);
      o.connect(g);
      o.start();
      lfo.start();
      return o;
    });
    this.ambient = { g, oscs };
  }

  stopAmbient() {
    if (!this.ambient) return;
    try {
      this.ambient.g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.6);
      this.ambient.oscs.forEach((o) => o.stop(this.ctx.currentTime + 0.7));
    } catch (e) { /* ignore */ }
    this.ambient = null;
  }
}
