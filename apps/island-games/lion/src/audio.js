/** 原创音频加载、Web Audio 合成及节拍调度。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.startBGM = function startBGM() {
    if ($game.BGM.paused && !$game.G.paused && !$game.G.lost) $game.BGM.play().catch(() => {});
  };

  $game.ensureAudio = function ensureAudio() {
    if (!$game.AC) {
      $game.AC = new (window.AudioContext || window.webkitAudioContext)();
      const comp = $game.AC.createDynamicsCompressor();
      comp.threshold.value = -15;
      comp.knee.value = 18;
      comp.ratio.value = 4.6;
      comp.attack.value = 0.002;
      comp.release.value = 0.16;
      $game.master = $game.AC.createGain();
      $game.master.gain.value = 0.84;
      // The downbeat bus stays forward in the mix; the compressor below keeps
      // the louder drum transients from clipping the melody and hitsounds.
      $game.drumMix = $game.AC.createGain();
      $game.drumMix.gain.value = 1.92;
      $game.musicMix = $game.AC.createGain();
      $game.musicMix.gain.value = 0.66;
      $game.fxMix = $game.AC.createGain();
      $game.fxMix.gain.value = 0.82;
      $game.analyser = $game.AC.createAnalyser();
      $game.analyser.fftSize = 256;
      $game.analyser.smoothingTimeConstant = 0.72;
      $game.analyserData = new Uint8Array($game.analyser.frequencyBinCount);
      $game.drumMix.connect($game.master);
      $game.musicMix.connect($game.master);
      $game.fxMix.connect($game.master);
      $game.master.connect($game.analyser);
      $game.analyser.connect(comp);
      comp.connect($game.AC.destination);
      $game.noiseBuf = $game.AC.createBuffer(1, $game.AC.sampleRate, $game.AC.sampleRate);
      const d = $game.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if ($game.AC.state === 'suspended' && !$game.G.paused && !$game.G.lost) $game.AC.resume();
  };

  $game.clockNow = function clockNow() {
    return $game.AC ? $game.AC.currentTime : performance.now() / 1000;
  };

  $game.songT = function songT() {
    return $game.AC && $game.G.P
      ? $game.AC.currentTime - $game.G.songStart + $game.G.videoOffset
      : 0;
  };

  $game.audioClockT = function audioClockT(st) {
    return $game.G.songStart + st + $game.G.audioOffset;
  };

  $game.updateAudioEnergy = function updateAudioEnergy() {
    if (!$game.analyser || !$game.analyserData) return;
    $game.analyser.getByteFrequencyData($game.analyserData);
    let sum = 0;
    for (let i = 0; i < Math.min(18, $game.analyserData.length); i++) sum += $game.analyserData[i];
    const e = sum / (Math.min(18, $game.analyserData.length) * 255);
    $game.G.beatEnergy += (e - $game.G.beatEnergy) * 0.22;
  };

  $game.env = function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  };

  $game.noiseHit = function noiseHit(t, v, f, type, dec, q, bus) {
    const s = $game.AC.createBufferSource();
    s.buffer = $game.noiseBuf;
    const fl = $game.AC.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q || 1;
    const g = $game.AC.createGain();
    $game.env(g, t, 0.002, v, dec);
    s.connect(fl);
    fl.connect(g);
    g.connect(bus || $game.drumMix || $game.master);
    s.start(t, Math.random() * 0.4);
    s.stop(t + dec + 0.05);
  };

  $game.kick = function kick(t, v) {
    // 大鼓
    const o = $game.AC.createOscillator(),
      g = $game.AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    $game.env(g, t, 0.004, v, 0.42);
    o.connect(g);
    g.connect($game.drumMix || $game.master);
    o.start(t);
    o.stop(t + 0.5);
    $game.noiseHit(t, v * 0.22, 900, 'lowpass', 0.05, 1);
  };

  $game.rim = function rim(t, v) {
    $game.noiseHit(t, v * 0.55, 2300, 'bandpass', 0.07, 2.5);
  };

  $game.tom = function tom(t, v, f) {
    // 通鼓
    f = f || 160;
    const o = $game.AC.createOscillator(),
      g = $game.AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.22);
    $game.env(g, t, 0.004, v * 0.8, 0.3);
    o.connect(g);
    g.connect($game.drumMix || $game.master);
    o.start(t);
    o.stop(t + 0.4);
  };

  $game.cymbal = function cymbal(t, v, d) {
    // 钹
    d = d || 0.9;
    $game.noiseHit(t, v * 0.45, 7200, 'highpass', d, 0.7);
    const hp = $game.AC.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4800;
    const g = $game.AC.createGain();
    $game.env(g, t, 0.002, v * 0.07, d * 0.6);
    hp.connect(g);
    g.connect($game.drumMix || $game.master);
    [1, 1.34, 1.79, 2.41].forEach((r) => {
      const o = $game.AC.createOscillator();
      o.type = 'square';
      o.frequency.value = 430 * r;
      o.connect(hp);
      o.start(t);
      o.stop(t + d);
    });
  };

  $game.gong = function gong(t, v) {
    // 锣
    [1, 1.5, 2.02, 2.74, 3.3].forEach((r, i) => {
      const o = $game.AC.createOscillator(),
        g = $game.AC.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(98 * r * 1.01, t);
      o.frequency.exponentialRampToValueAtTime(98 * r * 0.985, t + 3);
      $game.env(g, t, 0.02, (v * 0.22) / (i * 0.6 + 1), 3.4 - i * 0.4);
      o.connect(g);
      g.connect($game.drumMix || $game.master);
      o.start(t);
      o.stop(t + 3.6);
    });
  };

  $game.bell = function bell(t, v) {
    // 铃铛
    [1, 2.76].forEach((r, i) => {
      const o = $game.AC.createOscillator(),
        g = $game.AC.createGain();
      o.type = 'sine';
      o.frequency.value = 1850 * r;
      $game.env(g, t, 0.002, v * (i ? 0.05 : 0.12), 0.5);
      o.connect(g);
      g.connect($game.fxMix || $game.master);
      o.start(t);
      o.stop(t + 0.6);
    });
  };

  $game.sfx = function sfx(kind) {
    if (!$game.AC) return;
    const t = $game.AC.currentTime + 0.01;
    if (kind === 'PERFECT') {
      $game.bell(t, 0.6);
      $game.bell(t + 0.08, 0.4);
    } else if (kind === 'GOOD') {
      $game.bell(t, 0.35);
    } else if (kind === 'MISS') {
      $game.tom(t, 0.5, 90);
    } else if (kind === 'ok') {
      $game.bell(t, 0.5);
      $game.bell(t + 0.1, 0.5);
    }
  };

  $game.musicBpmAt = function musicBpmAt(st) {
    return $game.lerp(
      $game.MUSIC_BPM_MIN,
      $game.MUSIC_BPM_MAX,
      $game.clamp(st / $game.SONG_LEN, 0, 1),
    );
  };

  $game.musicBeatIntervalAt = function musicBeatIntervalAt(st) {
    return 60 / $game.musicBpmAt(st);
  };

  $game.musicEnv = function musicEnv(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };

  $game.musicPluck = function musicPluck(t, f, peak, dur, kind) {
    if (!$game.AC || !$game.musicMix) return;
    const o = $game.AC.createOscillator(),
      o2 = $game.AC.createOscillator(),
      g = $game.AC.createGain(),
      fl = $game.AC.createBiquadFilter();
    o.type = kind === 'pipa' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * (kind === 'guzheng' ? 0.985 : 0.996), t + dur);
    o2.type = 'sine';
    o2.frequency.setValueAtTime(f * 2.01, t);
    o2.detune.value = kind === 'pipa' ? 4 : -3;
    fl.type = 'lowpass';
    fl.frequency.setValueAtTime(kind === 'guzheng' ? 3300 : kind === 'pipa' ? 2500 : 1800, t);
    fl.Q.value = 0.65;
    $game.musicEnv(g, t, peak, 0.004, dur);
    o.connect(fl);
    o2.connect(fl);
    fl.connect(g);
    g.connect($game.musicMix);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.03);
    o2.stop(t + dur + 0.03);
  };

  $game.musicDizi = function musicDizi(t, f, peak, dur) {
    if (!$game.AC || !$game.musicMix) return;
    const o = $game.AC.createOscillator(),
      g = $game.AC.createGain(),
      fl = $game.AC.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f, t);
    o.detune.setValueAtTime(-5, t);
    const vib = $game.AC.createOscillator(),
      vg = $game.AC.createGain();
    vib.frequency.value = 5.2;
    vg.gain.value = 7;
    vib.connect(vg);
    vg.connect(o.detune);
    fl.type = 'bandpass';
    fl.frequency.value = Math.min(4200, f * 3.2);
    fl.Q.value = 0.7;
    $game.musicEnv(g, t, peak, 0.025, dur);
    o.connect(fl);
    fl.connect(g);
    g.connect($game.musicMix);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.04);
    vib.stop(t + dur + 0.04);
  };

  $game.musicErhu = function musicErhu(t, f, peak, dur) {
    if (!$game.AC || !$game.musicMix) return;
    const o = $game.AC.createOscillator(),
      g = $game.AC.createGain(),
      fl = $game.AC.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    o.detune.setValueAtTime(-8, t);
    fl.type = 'lowpass';
    fl.frequency.value = 1500;
    fl.Q.value = 0.8;
    $game.musicEnv(g, t, peak, 0.035, dur);
    o.connect(fl);
    fl.connect(g);
    g.connect($game.musicMix);
    o.start(t);
    o.stop(t + dur + 0.04);
  };

  $game.musicWood = function musicWood(t, peak) {
    if (!$game.AC || !$game.musicMix || !$game.noiseBuf) return;
    const s = $game.AC.createBufferSource(),
      fl = $game.AC.createBiquadFilter(),
      g = $game.AC.createGain();
    s.buffer = $game.noiseBuf;
    fl.type = 'bandpass';
    fl.frequency.value = 1800;
    fl.Q.value = 3.2;
    $game.musicEnv(g, t, peak, 0.001, 0.065);
    s.connect(fl);
    fl.connect(g);
    g.connect($game.musicMix);
    s.start(t, Math.random() * 0.2);
    s.stop(t + 0.09);
  };

  $game.musicTom = function musicTom(t, v, f) {
    if (!$game.AC || !$game.musicMix) return;
    f = f || 150;
    const o = $game.AC.createOscillator(),
      g = $game.AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.18);
    $game.musicEnv(g, t, Math.max(0.0002, v), 0.004, 0.24);
    o.connect(g);
    g.connect($game.musicMix);
    o.start(t);
    o.stop(t + 0.36);
  };

  $game.playMusicStep = function playMusicStep(n, at, st) {
    if ($game.BGM_FILE_ON) return;
    if (!$game.AC || !$game.musicMix) return;
    const i = n % 96,
      b = i % 16,
      stage = $game.difficultyAt(st).stage;
    if (b === 0) $game.musicWood(at, 0.25);
    else if (b === 4 || b === 8 || b === 12) $game.musicWood(at, 0.13);
    if (b === 0) $game.musicTom(at, 0.25 + stage * 0.02, stage >= 3 ? 105 : 118);
    if (b === 8 && stage < 4) $game.musicTom(at, 0.14 + stage * 0.014, 132);
    const degree = $game.MUSIC_MELODY[b];
    if (degree >= 0 && (stage < 4 || b % 2 === 0)) {
      const f = $game.MUSIC_PENTA[degree] * (stage >= 3 && b % 8 === 4 ? 2 : 1);
      if (b === 0 || b === 8)
        $game.musicDizi(at, f, 0.085, Math.min(0.32, $game.musicBeatIntervalAt(st) * 0.72));
      else if (b % 4 === 2)
        $game.musicPluck(
          at,
          f,
          0.072,
          Math.min(0.28, $game.musicBeatIntervalAt(st) * 0.62),
          'pipa',
        );
      else
        $game.musicPluck(
          at,
          f,
          0.058,
          Math.min(0.24, $game.musicBeatIntervalAt(st) * 0.54),
          'guzheng',
        );
    }
    if (i % 32 === 24)
      $game.musicErhu(
        at,
        $game.MUSIC_PENTA[2] * (stage >= 3 ? 2 : 1),
        0.05,
        Math.min(0.42, $game.musicBeatIntervalAt(st) * 0.9),
      );
  };

  $game.startScheduler = function startScheduler() {
    $game.stopScheduler();
    $game.sched.n = 0;
    $game.sched.st = 0;
    $game.sched.musicN = 0;
    $game.sched.musicSt = 0;
    $game.sched.flags = {};
    $game.sched.timer = setInterval($game.schedTick, 25);
  };

  $game.stopScheduler = function stopScheduler() {
    if ($game.sched.timer) {
      clearInterval($game.sched.timer);
      $game.sched.timer = null;
    }
  };

  $game.schedTick = function schedTick() {
    if (!$game.AC || $game.G.flow !== 'PERFORMANCE' || $game.AC.state !== 'running') return;
    if ($game.drumMix) {
      const p = $game.difficultyAt(Math.max(0, $game.songT())).pressure;
      $game.drumMix.gain.setTargetAtTime(1.92 + p * 0.62, $game.AC.currentTime, 0.045);
    }
    while (true) {
      const st = $game.sched.st,
        at = $game.audioClockT(st);
      if (at > $game.AC.currentTime + 0.12) break;
      if (at >= $game.AC.currentTime - 0.12 && st < $game.SONG_LEN - 1)
        $game.playStep($game.sched.n, at, st);
      $game.sched.st += $game.beatIntervalAt(st);
      $game.sched.n++;
    }
    while (true) {
      const st = $game.sched.musicSt,
        at = $game.audioClockT(st);
      if (at > $game.AC.currentTime + 0.12) break;
      if (at >= $game.AC.currentTime - 0.12 && st < $game.SONG_LEN - 1)
        $game.playMusicStep($game.sched.musicN, at, st);
      $game.sched.musicSt += $game.musicBeatIntervalAt(st);
      $game.sched.musicN++;
    }
  };

  $game.markHit = function markHit(kind, at) {
    $game.G.hitQ.push({ kind, t: at });
  };

  $game.playStep = function playStep(n, at, st) {
    const s = n % 16,
      bar = Math.floor(n / 16),
      P = $game.G.P,
      seg = $game.segAt(st).id;
    const K = (v) => {
        $game.kick(at, v);
        $game.markHit('drum', at);
      },
      R = (v) => $game.rim(at, v),
      C = (v, d) => {
        $game.cymbal(at, v, d);
        $game.markHit('cym', at);
      },
      T = (v, f) => {
        $game.tom(at, v, f);
        $game.markHit('drum', at);
      };
    if (s % 4 === 0) $game.markHit('beat', at);
    if (!$game.sched.flags.g64 && st >= 64.8) {
      $game.sched.flags.g64 = true;
      $game.gong(at, 0.6);
    }
    if (!$game.sched.flags.g82 && st >= 82.8) {
      $game.sched.flags.g82 = true;
      $game.gong(at, 0.55);
    }
    if (!$game.sched.flags.g84 && st >= 84.0) {
      $game.sched.flags.g84 = true;
      $game.gong(at, 0.55);
    }
    if (!$game.sched.flags.g96 && st >= 96.0) {
      $game.sched.flags.g96 = true;
      $game.gong(at, 1);
      C(0.9, 1.8);
    }
    if (!$game.sched.flags.g99 && st >= 99.0) {
      $game.sched.flags.g99 = true;
      $game.gong(at, 1);
      K(1);
      C(0.9, 2.2);
      return;
    }
    switch (seg) {
      case 'QISHI':
        if (st < 4.8) {
          if (s === 0 || s === 8) K(0.95);
          if (s >= 12 && s <= 14) R(0.5);
        } else {
          if (s % 4 === 0) K(s === 0 ? 1 : 0.7);
          if (s === 14 || s === 15) R(0.6);
          if (s === 0 && bar % 2 === 0) C(0.4, 0.8);
        }
        break;
      case 'XINGZHEN':
        if (s % 4 === 0) K(s === 0 ? 0.9 : 0.7);
        if (s % 4 === 2) R(0.45);
        if (s === 0 && bar % 2 === 0) C(0.35, 0.9);
        break;
      case 'FORK1':
      case 'FORK2':
        if (s % 4 === 0) K(0.8);
        if (s === 0 || s === 8) C(0.6, 1.0);
        if (s >= 12) R(0.3 + 0.1 * (s - 12));
        break;
      case 'BIANZHEN':
        if (P.route === 'L') {
          // 长蛇道：鼓点更密
          if (s % 4 === 0) K(0.85);
          if (s % 2 === 1) R(0.38);
          if (s === 6 || s === 14) T(0.6, 190);
          if (s === 0) C(0.45, 0.6);
        } else if (P.route === 'R') {
          // 蝶翼道：鼓点更缓
          if (s === 0 || s === 8) K(0.8);
          if (s === 4 || s === 12) T(0.5, 140);
          if (s === 0 && bar % 2 === 0) C(0.4, 1.8);
        } else {
          if (s % 4 === 0) K(0.8);
        }
        break;
      case 'GUOMEN':
        if (s === 0 || s === 6 || s === 8) K(0.8);
        if (s >= 12) R(0.25 + 0.12 * (s - 12));
        break;
      case 'XUSHI': {
        const p = $game.clamp((st - 74.4) / 9.6, 0, 1),
          every = p < 0.34 ? 4 : p < 0.67 ? 2 : 1;
        const kickEvery = p < 0.3 ? 8 : p < 0.58 ? 6 : p < 0.82 ? 4 : 2;
        if (s % every === 0) T(0.3 + 0.5 * p, 110 + 80 * p);
        if (s % kickEvery === 0) K(0.48 + 0.28 * p);
        if (p > 0.55 && s % 4 === 2) R(0.22 + 0.2 * p);
        break;
      }
      case 'HEZHEN': {
        const build = $game.clamp((st - 96) / 3, 0, 1),
          kickEvery = build < 0.4 ? 4 : build < 0.78 ? 3 : 2;
        if (P.ending === 'HIGH') {
          if (s % kickEvery === 0) K(0.62 + 0.12 * build);
          if (s === 0 || s === 8) C(0.5, 1.2);
          if (s === 4 || s === 12) $game.bell(at, 0.45);
        } else if (P.ending) {
          if (s % kickEvery === 0) K(0.72 + 0.15 * build);
          if (s === 4 || s === 12) C(0.75, 0.35);
          if (build > 0.65 && s % 4 === 2) R(0.32);
        } else if (s % kickEvery === 0) K(0.65 + 0.12 * build);
        break;
      }
      case 'OUTRO':
        if (st < 99 && (s === 0 || s === 4)) K(0.6);
        break;
    }
  };

  $game.segAt = function segAt(st) {
    for (const s of $game.SEGS) if (st < s.to) return s;
    return $game.SEGS[$game.SEGS.length - 1];
  };
}

export function initialize() {
  $game.BGM = new Audio('assets/audio/bgm.ogg');

  $game.BGM.loop = true;

  $game.BGM.volume = 0.7;

  $game.BGM.preload = 'auto';

  addEventListener('pointerdown', $game.startBGM);

  addEventListener('keydown', $game.startBGM);

  $game.AC = null;

  $game.master = null;

  $game.drumMix = null;

  $game.musicMix = null;

  $game.fxMix = null;

  $game.noiseBuf = null;

  $game.analyser = null;

  $game.analyserData = null;

  $game.MUSIC_PENTA = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];

  $game.MUSIC_MELODY = [0, 2, 3, 2, 0, 2, 4, 3, 2, 3, 5, 4, 3, 2, 0, -1];

  $game.MUSIC_BPM_MIN = 112;

  $game.MUSIC_BPM_MAX = 126;

  $game.BGM_FILE_ON = true;

  $game.sched = { timer: null, n: 0, st: 0, musicN: 0, musicSt: 0, flags: {} };
}
